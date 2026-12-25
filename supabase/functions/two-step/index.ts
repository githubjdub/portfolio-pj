// Supabase Edge Function: two-step
// Emails a 6-digit code to the signed-in member and, when they type it back, marks this sign-in as verified.
// (Authenticator apps don't come through here: Supabase Auth's built-in TOTP handles those in the browser.)
//
// Secrets: RESEND_API_KEY (already set for the welcome email), EMAIL_FROM optional.
// Deploy: supabase functions deploy two-step
//
// Requests (POST, Authorization: Bearer <the signed-in user's access token>):
//   { action: "send" }               -> { sent: true, email: "j•••@gmail.com" }
//   { action: "verify", code: "123456" } -> { verified: true }

import { json, CORS_HEADERS, signedInUser, db, tokenClaims } from '../_shared/server.ts';

const CODE_MINUTES = 10;
const MAX_ATTEMPTS = 5;
const RESEND_SECONDS = 30;
const SENDS_PER_HOUR = 5;

async function hash(userId: string, code: string): Promise<string> {
  const bytes = new TextEncoder().encode(`${userId}:${code}:${Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || ''}`);
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function newCode(): string {
  const n = crypto.getRandomValues(new Uint32Array(1))[0] % 1_000_000;
  return String(n).padStart(6, '0');
}

function maskEmail(email: string): string {
  const [name, domain] = email.split('@');
  return domain ? `${name.slice(0, 1)}•••@${domain}` : email;
}

// Constant-time comparison so response timing doesn't leak how much of a hash matched.
function same(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS_HEADERS });
  if (req.method !== 'POST') return json({ error: 'Use POST.' }, 405);
  if (!Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')) return json({ error: 'Two-step verification isn’t available right now. Please try again later.', code: 'not_configured' }, 503);
  const user = await signedInUser(req);
  if (!user) return json({ error: 'Sign in first.', code: 'sign_in' }, 401);
  const session = tokenClaims(req).session_id;
  if (!session) return json({ error: 'Sign in again, then try once more.', code: 'sign_in' }, 401);
  const body = await req.json().catch(() => ({}));

  try {
    const [row] = await (await db(`mfa_email_codes?user_id=eq.${user.id}&select=*`)).json();

    if (body?.action === 'send') {
      const apiKey = Deno.env.get('RESEND_API_KEY');
      if (!apiKey) return json({ error: 'Email codes aren’t available right now. An authenticator app works too.', code: 'not_configured' }, 503);
      if (!user.email) return json({ error: 'Your account has no email address.' }, 409);
      const now = Date.now();
      if (row && now - Date.parse(row.sent_at) < RESEND_SECONDS * 1000) {
        return json({ error: 'A code was just sent. Wait a few seconds before asking for another.', code: 'wait' }, 429);
      }
      const freshWindow = !row || now - Date.parse(row.window_start) > 3600_000;
      if (!freshWindow && row.sends >= SENDS_PER_HOUR) return json({ error: 'Too many codes this hour. Try again later.', code: 'limit' }, 429);

      const code = newCode();
      const keep = (r: unknown) => db('mfa_email_codes?on_conflict=user_id', { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' }, body: JSON.stringify(r) });
      const up = await keep({
        user_id: user.id, code_hash: await hash(user.id, code), session_id: session,
        expires_at: new Date(now + CODE_MINUTES * 60_000).toISOString(), attempts: 0, sent_at: new Date(now).toISOString(),
        window_start: freshWindow ? new Date(now).toISOString() : row.window_start, sends: freshWindow ? 1 : row.sends + 1,
      });
      if (!up.ok) throw new Error(`db ${up.status} ${await up.text()}`);

      const text = `Your Folio verification code is ${code}\n\nIt expires in ${CODE_MINUTES} minutes. If you didn't try to sign in or link a brokerage, change your Folio password.`;
      const html = `<div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;max-width:440px;margin:0 auto;padding:24px;color:#0f172a">
        <p style="font-size:15px;margin:0 0 16px">Your Folio verification code:</p>
        <p style="font-size:32px;font-weight:700;letter-spacing:8px;font-family:ui-monospace,Menlo,monospace;margin:0 0 16px">${code}</p>
        <p style="font-size:13px;color:#64748b;margin:0">It expires in ${CODE_MINUTES} minutes. If you didn’t try to sign in or link a brokerage, change your Folio password.</p></div>`;
      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          from: Deno.env.get('EMAIL_FROM') || 'Folio Team <hello@folioanalyzer.com>', to: [user.email],
          subject: `${code} is your Folio code`, html, text, tags: [{ name: 'type', value: 'two_step' }],
        }),
      }).catch((e) => new Response(String(e), { status: 599 }));
      if (!res.ok) {
        console.error(`Resend ${res.status}: ${await res.text()}`);
        // Nothing went out, so it doesn't count: not toward the wait, not toward the hour, and an earlier code still works.
        await (row ? keep(row) : db(`mfa_email_codes?user_id=eq.${user.id}`, { method: 'DELETE' }));
        return json({ error: 'The email couldn’t be sent just now. Try again in a few minutes.', code: 'mail' }, 502);
      }
      return json({ sent: true, email: maskEmail(user.email) });
    }

    if (body?.action === 'verify') {
      const code = String(body?.code ?? '').replace(/\D/g, '');
      if (code.length !== 6) return json({ error: 'Enter the 6-digit code.', code: 'invalid' }, 400);
      if (!row || row.session_id !== session) return json({ error: 'Ask for a new code first.', code: 'no_code' }, 409);
      if (Date.parse(row.expires_at) < Date.now()) return json({ error: 'That code has expired. Ask for a new one.', code: 'expired' }, 410);
      if (row.attempts >= MAX_ATTEMPTS) return json({ error: 'Too many tries. Ask for a new code.', code: 'attempts' }, 429);
      if (!same(row.code_hash, await hash(user.id, code))) {
        await db(`mfa_email_codes?user_id=eq.${user.id}`, { method: 'PATCH', body: JSON.stringify({ attempts: row.attempts + 1 }) });
        const left = MAX_ATTEMPTS - row.attempts - 1;
        return json({ error: left > 0 ? `That code isn’t right. ${left} ${left === 1 ? 'try' : 'tries'} left.` : 'Too many tries. Ask for a new code.', code: 'wrong' }, 400);
      }
      await db(`mfa_email_codes?user_id=eq.${user.id}`, { method: 'DELETE' });
      const ok = await db('mfa_sessions?on_conflict=user_id,session_id', {
        method: 'POST',
        headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
        body: JSON.stringify({ user_id: user.id, session_id: session, method: 'email', verified_at: new Date().toISOString() }),
      });
      if (!ok.ok) throw new Error(`db ${ok.status} ${await ok.text()}`);
      return json({ verified: true });
    }

    return json({ error: 'Unknown action.' }, 400);
  } catch (e) {
    console.error(e);
    return json({ error: 'Something went wrong. Try again.' }, 500);
  }
});
