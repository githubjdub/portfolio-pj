// Supabase Edge Function: weekly-recap
// Sends Foo's weekly recap by email to the members who turned it on. The scheduled job works each week out, saves it, and asks this
// to send what's waiting (scripts/ci-ingest/lib/recap.mjs). Studio > Emails shows whether it's ready and can send an example.
//
//   POST { action: 'send' }      with the service key: sends what's waiting, answers { ready, sent, failed, left, error }
//   POST { action: 'status' }    with an admin's access token: { ready, problems, to }
//   POST { action: 'example' }   with an admin's access token: one email with made-up numbers, to that admin
//   POST ?u=…&t=…                turns the email off for the member the signed link was made for: from the site, or from a mail app's
//                                own unsubscribe button (RFC 8058)
//   GET  ?u=…&t=…                the same link opened in a browser: on to the site, which then turns it off. Opening a link changes
//                                nothing by itself, so a mail scanner that opens every link can't turn it off for anyone.
//
// Needs the same secrets as Studio's emails (_shared/mail.ts).
// Deploy: supabase functions deploy weekly-recap --no-verify-jwt
//         (the links are used signed out; every other call is checked here or by the database)

import { json, CORS_HEADERS, signedInUser, db, keyHeaders } from '../_shared/server.ts';
import { recapOffLinks, verifyRecapOff } from '../_shared/email-links.ts';
import { MAIL_BATCH, mailSettings, mailProblems, resend, sleep } from '../_shared/mail.ts';
import { recapEmail, EXAMPLE, type Recap } from './template.ts';

const TIME_BUDGET_MS = 45_000;   // then the job asks again, well inside the function time limit
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface Due { user_id: string; week: string; address: string; data: Recap }

async function rpc(name: string, args: unknown, headers: Record<string, string> = {}): Promise<unknown> {
  const res = await db(`rpc/${name}`, { method: 'POST', body: JSON.stringify(args), headers });
  const text = await res.text();
  if (!res.ok) throw new Error(`${name}: ${res.status} ${text}`);
  return text ? JSON.parse(text) : null;
}

// The site offers the email only while it can be sent.
async function noteReady(ready: boolean) {
  const res = await db('public_config?on_conflict=key', { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates' }, body: JSON.stringify([{ key: 'recap_email', value: ready ? 'on' : 'off', updated_at: new Date().toISOString() }]) });
  if (!res.ok) console.error('recap_email not saved', res.status, await res.text());
}

async function build(to: string, userId: string, recap: Recap, example = false) {
  const site = mailSettings(), off = await recapOffLinks(userId, site.siteUrl);
  const mail = recapEmail(recap, { email: to, offUrl: off.page }, site, { example });
  return {
    from: site.from, to: [to], ...(site.replyTo ? { reply_to: site.replyTo } : {}),
    subject: mail.subject, html: mail.html, text: mail.text,
    headers: { 'List-Unsubscribe': `<${off.api}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' },
    tags: [{ name: 'type', value: example ? 'recap_example' : 'recap' }],
  };
}

// The same people and week always get the same key, so asking twice within a day can't send twice.
async function keyFor(people: Due[]): Promise<string> {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(people.map(p => `${p.week} ${p.user_id}`).join('\n')));
  return `recap-${[...new Uint8Array(hash)].map(x => x.toString(16).padStart(2, '0')).join('')}`;
}

// Sends one batch. For each person: true (sent), false (their address was refused) or null (try again later).
async function deliver(people: Due[]): Promise<{ sent: (boolean | null)[]; error: string | null }> {
  const emails = await Promise.all(people.map(p => build(p.address, p.user_id, p.data)));
  const send = async (path: string, payload: unknown, who: Due[]) => {
    const res = await resend(path, payload, await keyFor(who)), text = await res.text();
    return { ok: res.ok || (res.status === 409 && text.includes('invalid_idempotent_request')), status: res.status, text };   // 409: this key already went out
  };
  const all = await send('emails/batch', emails, people);
  if (all.ok) return { sent: people.map(() => true), error: null };
  const error = `The mail service answered ${all.status}: ${all.text.slice(0, 200)}`;
  if (all.status !== 422 && all.status !== 400) return { sent: people.map(() => null), error };
  // One bad address fails the whole batch: one by one, the rest still go out. When none do, it isn't about the addresses.
  const sent: (boolean | null)[] = [];
  for (const [i, person] of people.entries()) {
    await sleep(550);   // Resend's default is 2 requests a second
    const one = await send('emails', emails[i], [person]);
    sent.push(one.ok ? true : one.status === 422 || one.status === 400 ? false : null);
  }
  return sent.includes(true) ? { sent, error: null } : { sent: people.map(() => null), error };
}

async function sendWaiting(req: Request): Promise<Response> {
  // The database decides who may ask for the emails: this call runs with the caller's own key and hands out nothing.
  const key = req.headers.get('apikey') || (req.headers.get('Authorization') || '').replace(/^Bearer /, '');
  const asked = await fetch(`${Deno.env.get('SUPABASE_URL')}/rest/v1/rpc/recap_mail`, { method: 'POST', headers: { ...keyHeaders(key), 'Content-Type': 'application/json' }, body: '{"p_limit":0}' });
  await asked.body?.cancel();
  if (!asked.ok) return json({ error: 'Not allowed.' }, 403);

  const problems = mailProblems(true), started = Date.now();
  await noteReady(!problems.length);
  let sent = 0, failed = 0, error: string | null = problems[0] ?? null;
  while (!error && Date.now() - started < TIME_BUDGET_MS) {
    const people = await rpc('recap_mail', { p_limit: MAIL_BATCH }) as Due[];
    if (!people.length) break;
    const res = await deliver(people);
    await rpc('recap_mailed', { p_rows: people.map((p, i) => ({ user_id: p.user_id, week: p.week, sent: res.sent[i] })) });
    sent += res.sent.filter(x => x === true).length;
    failed += res.sent.filter(x => x === false).length;
    error = res.error;
    await sleep(550);
  }
  const waiting = await db('weekly_recaps?email=eq.waiting&select=week&limit=1', { headers: { Prefer: 'count=exact' } });
  await waiting.body?.cancel();
  const left = Number(waiting.headers.get('content-range')?.split('/')[1]) || 0;
  return json({ ready: !problems.length, sent, failed, left, ...(error && (left || !problems.length) ? { error } : {}) });
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS_HEADERS });
  const url = new URL(req.url), userId = url.searchParams.get('u') || '', token = url.searchParams.get('t') || '';
  try {
    if (req.method === 'GET') return new Response(null, { status: 303, headers: { Location: `${mailSettings().siteUrl}/${UUID.test(userId) ? `?recap-off=${userId}.${encodeURIComponent(token)}` : ''}#/profile` } });
    if (req.method !== 'POST') return json({ error: 'Use POST.' }, 405);

    if (userId || token) {
      if (!UUID.test(userId) || !await verifyRecapOff(userId, token)) return json({ error: 'That link isn’t valid.' }, 400);
      const res = await db(`recap_choices?user_id=eq.${userId}`, { method: 'PATCH', body: '{"email_since":null}' });
      if (!res.ok) throw new Error(`turning off: ${res.status} ${await res.text()}`);
      return json({ off: true });
    }

    const { action } = await req.json().catch(() => ({}));
    if (action === 'send') return await sendWaiting(req);

    const me = await signedInUser(req);
    if (!me) return json({ error: 'Sign in first.' }, 401);
    const mine = await db(`profiles?id=eq.${me.id}&select=is_admin`);
    if (!mine.ok || (await mine.json())[0]?.is_admin !== true) return json({ error: 'Not allowed.' }, 403);

    const problems = mailProblems(true);
    if (action === 'status') { await noteReady(!problems.length); return json({ ready: !problems.length, problems, to: me.email }); }
    if (action === 'example') {
      if (problems.length) return json({ error: problems[0] }, 503);
      if (!me.email) return json({ error: 'Your account has no email address.' }, 400);
      const monday = new Date(Date.now() - ((new Date().getUTCDay() + 1) % 7 + 5) * 864e5).toISOString().slice(0, 10);   // the last finished week
      const res = await resend('emails', await build(me.email, me.id, EXAMPLE(monday), true));
      if (!res.ok) return json({ error: `The email service didn’t accept the example (${res.status}): ${(await res.text()).slice(0, 200)}` }, 502);
      return json({ sentTo: me.email });
    }
    return json({ error: 'Unknown action.' }, 400);
  } catch (err) {
    console.error('weekly-recap failed', err);
    return json({ error: 'Something went wrong on the server. Check the function logs.' }, 500);
  }
});
