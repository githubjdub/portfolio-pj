// Supabase Edge Function: newsletter
// Lets Folio admins write one email and send it to everyone subscribed to updates (profiles.marketing_opt_in).
// Every email carries the reader's own one-click unsubscribe link. Sending goes through Resend's batch API,
// 100 emails per call; long lists are sent over a few calls (the page keeps calling "continue" until done),
// and each person is recorded in email_deliveries, so nobody gets the same campaign twice.
//
// Request: POST { action, ... } with Authorization: Bearer <an admin's access token>
//   status    {}                                  audience size, setup checks and recent campaigns
//   preview   { subject, preheader, body, ctaLabel, ctaUrl }   the email as the admin will see it
//   test      { ...content }                      sends one copy to the signed-in admin, marked [Test]
//   send      { ...content, confirm: number }     starts a campaign; confirm must equal the audience size shown
//   continue  { campaignId }                      sends the next part of a campaign that is still going
//
// Secrets: RESEND_API_KEY, EMAIL_LINK_SECRET, COMPANY_POSTAL_ADDRESS (required to send to subscribers),
//          optional EMAIL_FROM, EMAIL_REPLY_TO, SITE_URL. Same ones the welcome email uses.
// Deploy: supabase functions deploy newsletter

import { json, CORS_HEADERS, signedInUser, db } from '../_shared/server.ts';
import { preferenceLink } from '../_shared/email-links.ts';
import { newsletterEmail, cleanContent, type NewsletterContent } from './template.ts';

const BATCH = 100;               // Resend's limit per batch call
const TIME_BUDGET_MS = 45_000;   // stop and let the page call "continue", well inside the function time limit
const LOCK_MS = 120_000;         // one sender per campaign at a time
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CAMPAIGN_FIELDS = 'id,subject,status,recipients,sent_count,failed_count,sent_by_email,created_at,finished_at,last_error';

type Json = Record<string, unknown>;
interface Subscriber { id: string; email: string; display_name: string | null }

async function rows(path: string, init: RequestInit = {}): Promise<Json[]> {
  const res = await db(path, init);
  if (!res.ok) throw new Error(`${path.split('?')[0]}: ${res.status} ${await res.text()}`);
  const text = await res.text();
  return text ? JSON.parse(text) : [];
}

const AUDIENCE = 'marketing_opt_in=is.true&email=not.is.null&email_confirmed_at=not.is.null';

async function count(path: string): Promise<number> {
  const res = await db(`${path}&select=*&limit=1`, { headers: { Prefer: 'count=exact' } });
  if (!res.ok) throw new Error(`${path.split('?')[0]}: ${res.status} ${await res.text()}`);
  await res.body?.cancel();
  return Number(res.headers.get('content-range')?.split('/')[1]) || 0;
}

const audienceSize = () => count(`profiles?${AUDIENCE}`);

// Subscribers who haven't had this campaign yet (database function, so long lists stay out of the URL).
async function pending(campaignId: string, limit: number): Promise<Subscriber[]> {
  return await rows('rpc/newsletter_pending', { method: 'POST', body: JSON.stringify({ p_campaign: campaignId, p_limit: limit }) }) as unknown as Subscriber[];
}

function site() {
  const replyTo = Deno.env.get('EMAIL_REPLY_TO') || '';
  return {
    siteUrl: (Deno.env.get('SITE_URL') || 'https://folioanalyzer.com').replace(/\/$/, ''),
    postalAddress: Deno.env.get('COMPANY_POSTAL_ADDRESS') || null,
    canReply: Boolean(replyTo),
    replyTo,
    from: Deno.env.get('EMAIL_FROM') || 'Folio Team <hello@folioanalyzer.com>',
  };
}

// What still has to be set up before emails can go out, in words an admin can act on.
function setupProblems(forSubscribers: boolean): string[] {
  const out: string[] = [];
  if (!Deno.env.get('RESEND_API_KEY')) out.push('RESEND_API_KEY is not set, so no email can be sent.');
  if ((Deno.env.get('EMAIL_LINK_SECRET') || '').length < 16) out.push('EMAIL_LINK_SECRET is missing, so unsubscribe links cannot be made.');
  if (forSubscribers && !Deno.env.get('COMPANY_POSTAL_ADDRESS')) out.push('COMPANY_POSTAL_ADDRESS is not set. US law (CAN-SPAM) requires a postal address in every newsletter.');
  return out;
}

async function buildEmail(c: NewsletterContent, person: Subscriber, campaignId: string | null, test = false) {
  const s = site();
  const unsubscribeUrl = await preferenceLink(person.id, 'out');
  const mail = newsletterEmail(c, { name: person.display_name, email: person.email, unsubscribeUrl }, s);
  return {
    from: s.from,
    to: [person.email],
    ...(s.replyTo ? { reply_to: s.replyTo } : {}),
    subject: test ? `[Test] ${mail.subject}` : mail.subject,
    html: mail.html,
    text: mail.text,
    headers: { 'List-Unsubscribe': `<${unsubscribeUrl}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' },
    tags: [{ name: 'type', value: test ? 'newsletter_test' : 'newsletter' }, ...(campaignId ? [{ name: 'campaign', value: campaignId }] : [])],
  };
}

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

// POST to Resend, waiting and retrying when it asks us to slow down.
async function resend(path: string, payload: unknown, idempotencyKey?: string): Promise<Response> {
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(`https://api.resend.com/${path}`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${Deno.env.get('RESEND_API_KEY')}`,
        'Content-Type': 'application/json',
        ...(idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {}),
      },
      body: JSON.stringify(payload),
    });
    if ((res.status !== 429 && res.status < 500) || attempt >= 3) return res;
    await res.body?.cancel();
    await sleep(Math.min(8000, (Number(res.headers.get('retry-after')) || 1) * 1000 * (attempt + 1)));
  }
}

async function recordDeliveries(campaignId: string, list: { person: Subscriber; resendId?: string; error?: string }[]) {
  if (!list.length) return;
  await rows('email_deliveries?on_conflict=campaign_id,user_id', {
    method: 'POST',
    headers: { Prefer: 'resolution=ignore-duplicates' },
    body: JSON.stringify(list.map(d => ({
      campaign_id: campaignId, user_id: d.person.id, email: d.person.email,
      status: d.error ? 'failed' : 'sent', resend_id: d.resendId ?? null, error: d.error?.slice(0, 300) ?? null,
    }))),
  });
}

// Sends the campaign to subscribers who haven't had it yet, until the list is done or time runs short.
async function sendSome(campaign: Json): Promise<Json> {
  const id = String(campaign.id);
  const content: NewsletterContent = {
    subject: String(campaign.subject), preheader: String(campaign.preheader ?? ''), body: String(campaign.body),
    ctaLabel: String(campaign.cta_label ?? ''), ctaUrl: String(campaign.cta_url ?? ''),
  };
  const started = Date.now();
  let sent = 0, failed = 0, lastError: string | null = null;

  while (Date.now() - started < TIME_BUDGET_MS) {
    const people = await pending(id, BATCH);
    if (!people.length) break;

    const emails = await Promise.all(people.map(p => buildEmail(content, p, id)));
    const res = await resend('emails/batch', emails, `newsletter-${id}-${people[0].id}-${people.length}`);
    if (res.ok) {
      const data = (await res.json())?.data as { id: string }[] | undefined;
      await recordDeliveries(id, people.map((person, i) => ({ person, resendId: data?.[i]?.id })));
      sent += people.length;
    } else if (res.status === 422 || res.status === 400) {
      // One bad address fails the whole batch: send this group one by one so the rest still go out.
      lastError = `Batch refused (${res.status}): ${(await res.text()).slice(0, 200)}`;
      for (const [i, person] of people.entries()) {
        const one = await resend('emails', emails[i], `newsletter-${id}-${person.id}`);
        if (one.ok) { await recordDeliveries(id, [{ person, resendId: (await one.json())?.id }]); sent++; }
        else { await recordDeliveries(id, [{ person, error: `${one.status} ${await one.text()}` }]); failed++; }
        await sleep(550); // stay under Resend's default 2 requests a second
      }
    } else {
      // Resend is down or the key is wrong: stop, keep what was sent, and let the admin try again.
      lastError = `Resend ${res.status}: ${(await res.text()).slice(0, 300)}`;
      break;
    }
    await sleep(550);
  }

  const [sentCount, failedCount, remaining] = await Promise.all([
    count(`email_deliveries?campaign_id=eq.${id}&status=eq.sent`),
    count(`email_deliveries?campaign_id=eq.${id}&status=eq.failed`),
    pending(id, 1),
  ]);
  const finished = remaining.length === 0;
  const stuck = !finished && sent === 0 && failed === 0 && lastError !== null;
  const [updated] = await rows(`email_campaigns?id=eq.${id}&select=${CAMPAIGN_FIELDS}`, {
    method: 'PATCH',
    headers: { Prefer: 'return=representation' },
    body: JSON.stringify({
      sent_count: sentCount, failed_count: failedCount, locked_until: null,
      status: finished ? 'sent' : stuck ? 'paused' : 'sending',
      ...(finished ? { finished_at: new Date().toISOString() } : {}),
      last_error: lastError,
    }),
  });
  return { campaign: updated, done: finished, stuck };
}

// Only one request sends a given campaign at a time; returns the campaign if this request got it.
async function claim(campaignId: string): Promise<Json | null> {
  const now = new Date();
  const [row] = await rows(`email_campaigns?id=eq.${campaignId}&status=in.(sending,paused)&or=(locked_until.is.null,locked_until.lt.${encodeURIComponent(now.toISOString())})&select=*`, {
    method: 'PATCH',
    headers: { Prefer: 'return=representation' },
    body: JSON.stringify({ locked_until: new Date(now.getTime() + LOCK_MS).toISOString(), status: 'sending' }),
  });
  return row ?? null;
}

async function logAction(me: { id: string; email: string }, action: string, detail: Json) {
  const res = await db('admin_actions', {
    method: 'POST',
    body: JSON.stringify({ admin_id: me.id, admin_email: me.email || null, target_user_id: null, target_email: null, action, detail }),
  });
  if (!res.ok) console.error('admin_actions insert failed', res.status, await res.text());
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS_HEADERS });
  if (req.method !== 'POST') return json({ error: 'Use POST.' }, 405);
  if (!Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')) return json({ error: 'Email tools are not set up on the server.' }, 503);

  const me = await signedInUser(req);
  if (!me) return json({ error: 'Sign in first.' }, 401);
  try {
    const [mine] = await rows(`profiles?id=eq.${me.id}&select=is_admin`);
    if (mine?.is_admin !== true) return json({ error: 'Not allowed.' }, 403);

    const body = await req.json().catch(() => ({})) as Json;
    const action = String(body.action || '');

    if (action === 'status') {
      const [audience, campaigns] = await Promise.all([
        audienceSize(),
        rows(`email_campaigns?select=${CAMPAIGN_FIELDS}&order=created_at.desc&limit=20`).catch(err => {
          if (String(err).includes('email_campaigns')) return null; // migration not run yet
          throw err;
        }),
      ]);
      const problems = setupProblems(true);
      if (campaigns === null) problems.unshift('The newsletter tables are missing. Run supabase/setup/all_migrations.sql in the SQL editor.');
      return json({ audience, campaigns: campaigns ?? [], problems, from: site().from, testTo: me.email });
    }

    if (action === 'continue') {
      const campaignId = String(body.campaignId || '');
      if (!UUID.test(campaignId)) return json({ error: 'Pick a campaign.' }, 400);
      const problems = setupProblems(true);
      if (problems.length) return json({ error: problems[0] }, 503);
      const campaign = await claim(campaignId);
      if (!campaign) {
        const [current] = await rows(`email_campaigns?id=eq.${campaignId}&select=${CAMPAIGN_FIELDS}`);
        if (!current) return json({ error: 'That campaign no longer exists.' }, 404);
        return json({ campaign: current, done: current.status === 'sent', busy: current.status !== 'sent' });
      }
      return json(await sendSome(campaign));
    }

    const content = cleanContent(body);
    if (typeof content === 'string') return json({ error: content }, 400);

    if (action === 'preview') {
      const [profile] = await rows(`profiles?id=eq.${me.id}&select=display_name`);
      const mail = newsletterEmail(content, { name: (profile?.display_name as string) ?? null, email: me.email || 'you@example.com', unsubscribeUrl: '#unsubscribe' }, site());
      return json({ subject: mail.subject, html: mail.html, text: mail.text });
    }

    if (action === 'test') {
      const problems = setupProblems(false);
      if (problems.length) return json({ error: problems[0] }, 503);
      if (!me.email) return json({ error: 'Your account has no email address.' }, 400);
      const [profile] = await rows(`profiles?id=eq.${me.id}&select=display_name`);
      const email = await buildEmail(content, { id: me.id, email: me.email, display_name: (profile?.display_name as string) ?? null }, null, true);
      const res = await resend('emails', email);
      if (!res.ok) return json({ error: `The email service didn’t accept the test (${res.status}): ${(await res.text()).slice(0, 200)}` }, 502);
      return json({ sentTo: me.email });
    }

    if (action === 'send') {
      const problems = setupProblems(true);
      if (problems.length) return json({ error: problems[0] }, 503);
      const audience = await audienceSize();
      if (!audience) return json({ error: 'Nobody is subscribed yet.' }, 400);
      // The page shows the count and the admin confirms it; refuse if it changed or was never shown.
      if (Number(body.confirm) !== audience) return json({ error: `The subscriber count changed to ${audience}. Check it and send again.`, audience }, 409);
      const going = await rows(`email_campaigns?status=eq.sending&created_at=gt.${encodeURIComponent(new Date(Date.now() - 10 * 60_000).toISOString())}&select=id,subject`);
      if (going.length) return json({ error: `"${going[0].subject}" is still sending. Wait for it to finish first.` }, 409);

      const [campaign] = await rows('email_campaigns', {
        method: 'POST',
        headers: { Prefer: 'return=representation' },
        body: JSON.stringify({
          subject: content.subject, preheader: content.preheader, body: content.body,
          cta_label: content.ctaLabel || null, cta_url: content.ctaUrl || null,
          recipients: audience, sent_by: me.id, sent_by_email: me.email || null,
          status: 'sending', locked_until: new Date(Date.now() + LOCK_MS).toISOString(),
        }),
      });
      await logAction(me, 'send_newsletter', { campaign: campaign.id, subject: content.subject, recipients: audience });
      return json(await sendSome(campaign));
    }

    return json({ error: 'Unknown action.' }, 400);
  } catch (err) {
    console.error('newsletter failed', err);
    return json({ error: 'Something went wrong on the server. Check the function logs.' }, 500);
  }
});
