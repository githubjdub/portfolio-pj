// Supabase Edge Function: welcome-email
// Sends the welcome email once a new member has confirmed their address (sent through Resend).
// Triggered by a Supabase Database Webhook on public.profiles (Insert and Update).
//
// Secrets (supabase secrets set NAME=value):
//   RESEND_API_KEY          from resend.com, after verifying the folioanalyzer.com domain
//   WELCOME_WEBHOOK_SECRET  any long random string; also added as the x-webhook-secret header on the webhook
//   EMAIL_LINK_SECRET       any long random string; signs the opt-in and unsubscribe links
//   EMAIL_FROM              optional, defaults to "Folio Team <hello@folioanalyzer.com>"
//   EMAIL_REPLY_TO          optional inbox that receives replies
//   COMPANY_POSTAL_ADDRESS  optional; required by law (CAN-SPAM) before sending newsletters
//   SITE_URL                optional, defaults to https://folioanalyzer.com
// Deploy: supabase functions deploy welcome-email --no-verify-jwt

import { json, db } from '../_shared/server.ts';
import { preferenceLink } from '../_shared/email-links.ts';
import { welcomeEmail } from './template.ts';

interface ProfileRecord {
  id: string;
  email: string | null;
  display_name: string | null;
  marketing_opt_in: boolean;
  email_confirmed_at: string | null;
  welcome_sent_at: string | null;
}

function sameSecret(a: string, b: string): boolean {
  if (!a || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

// What the first steps are worth right now, as set in Studio. The email goes out without them if this can't be read.
async function stepCoins(): Promise<Record<string, number>> {
  try {
    const res = await db('rpc/first_steps', { method: 'POST', body: '{}' });
    const steps: { id: string; coins: number }[] = res.ok ? await res.json() : [];
    return Object.fromEntries(steps.map(s => [s.id, s.coins]));
  } catch { return {}; }
}

Deno.serve(async (req: Request) => {
  if (req.method !== 'POST') return json({ error: 'Use POST.' }, 405);
  const secret = Deno.env.get('WELCOME_WEBHOOK_SECRET') || '';
  if (!sameSecret(req.headers.get('x-webhook-secret') || '', secret)) return json({ error: 'Not allowed.' }, 401);
  const apiKey = Deno.env.get('RESEND_API_KEY');
  if (!apiKey) return json({ error: 'RESEND_API_KEY is not set.' }, 503);

  const payload = await req.json().catch(() => null);
  const record = payload?.record as ProfileRecord | undefined;
  if (payload?.table !== 'profiles' || !record?.id) return json({ skipped: 'not a profile change' });
  if (!record.email || !record.email_confirmed_at || record.welcome_sent_at) return json({ skipped: 'not ready or already welcomed' });

  // Claim the send first, so two webhook calls can never send two emails.
  const claim = await db(`profiles?id=eq.${record.id}&welcome_sent_at=is.null`, {
    method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ welcome_sent_at: new Date().toISOString() }),
  });
  const claimed = claim.ok ? await claim.json() : [];
  if (!claimed.length) return json({ skipped: 'already welcomed' });

  const site = (Deno.env.get('SITE_URL') || 'https://folioanalyzer.com').replace(/\/$/, '');
  const replyTo = Deno.env.get('EMAIL_REPLY_TO') || '';
  try {
    const [optInUrl, optOutUrl, coins] = await Promise.all([preferenceLink(record.id, 'in'), preferenceLink(record.id, 'out'), stepCoins()]);
    const mail = welcomeEmail({
      name: record.display_name, email: record.email, optedIn: Boolean(record.marketing_opt_in), siteUrl: site,
      optInUrl, optOutUrl, canReply: Boolean(replyTo), postalAddress: Deno.env.get('COMPANY_POSTAL_ADDRESS') || null, coins,
    });
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        from: Deno.env.get('EMAIL_FROM') || 'Folio Team <hello@folioanalyzer.com>',
        to: [record.email],
        ...(replyTo ? { reply_to: replyTo } : {}),
        subject: mail.subject, html: mail.html, text: mail.text,
        headers: { 'List-Unsubscribe': `<${optOutUrl}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' },
        tags: [{ name: 'type', value: 'welcome' }],
      }),
    });
    if (!res.ok) throw new Error(`Resend ${res.status}: ${await res.text()}`);
    return json({ sent: true });
  } catch (err) {
    // Release the claim so the next profile change can try again.
    await db(`profiles?id=eq.${record.id}`, { method: 'PATCH', body: JSON.stringify({ welcome_sent_at: null }) });
    console.error('welcome email failed', err);
    return json({ error: 'Send failed.' }, 502);
  }
});
