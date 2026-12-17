// Supabase Edge Function: email-preferences
// Handles the "keep me posted" and "unsubscribe" links in Folio emails, then sends the person back to the site.
// Also answers one-click unsubscribe requests from mail apps (RFC 8058).
//
// Deploy: supabase functions deploy email-preferences --no-verify-jwt
//         (people click these links from their inbox, signed out; the link's signature is checked instead)

import { db } from '../_shared/server.ts';
import { verifyPreferenceLink } from '../_shared/email-links.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

Deno.serve(async (req: Request) => {
  const url = new URL(req.url);
  const userId = url.searchParams.get('u') || '';
  const choice = url.searchParams.get('a') || '';
  const token = url.searchParams.get('t') || '';
  const site = (Deno.env.get('SITE_URL') || 'https://folioanalyzer.com').replace(/\/$/, '');
  const back = (result: string) => new Response(null, { status: 303, headers: { Location: `${site}/?email=${result}#/profile` } });

  if (req.method !== 'GET' && req.method !== 'POST') return new Response('Method not allowed', { status: 405 });
  let ok = false;
  try {
    ok = UUID.test(userId) && await verifyPreferenceLink(userId, choice, token);
  } catch (err) {
    console.error('email-preferences not set up', err);
  }
  if (!ok) return req.method === 'POST' ? new Response('Invalid link', { status: 400 }) : back('invalid');

  const res = await db(`profiles?id=eq.${userId}`, { method: 'PATCH', body: JSON.stringify({ marketing_opt_in: choice === 'in' }) });
  if (!res.ok) {
    console.error('preference update failed', res.status, await res.text());
    return req.method === 'POST' ? new Response('Try again later', { status: 500 }) : back('error');
  }
  if (req.method === 'POST') return new Response('Unsubscribed', { status: 200 });
  return back(choice === 'in' ? 'subscribed' : 'unsubscribed');
});
