// Supabase Edge Function: delete-account
// Deletes the signed-in member's own account for good, once they type their password again. (Admins do the same
// for someone else in Studio: see delete_user in the admin function.)
//
// The order matters: whatever can say no comes first, then billing stops, then the account goes. A problem along
// the way can't leave behind a deleted account that is still being charged.
//
// Removing the login removes every row linked to it. Comments keep their place, without the name or the text, so
// other people's replies still make sense. Stripe keeps its record of past payments.
// Before cash-outs open: also stop here while one is on its way (coin_cashouts goes with the account).
//
// Secrets: STRIPE_SECRET_KEY (already set for billing).
// Deploy: supabase functions deploy delete-account --no-verify-jwt
//
// Request: POST { password } with Authorization: Bearer <the signed-in user's access token>
//   -> { ok: true, proCanceled }
//   -> { error, code } where code is sign_in, admin, brokerage, password, wait, billing or failed

import { json, CORS_HEADERS, db, serviceHeaders, signedInUser, stripeClient } from '../_shared/server.ts';

type Row = Record<string, unknown>;

const auth = (path: string, init: RequestInit): Promise<Response> => fetch(`${Deno.env.get('SUPABASE_URL')}/auth/v1/${path}`, init);

async function rows(path: string): Promise<Row[]> {
  const res = await db(path);
  if (res.ok) return await res.json();
  const text = await res.text();
  if (text.includes('PGRST205')) return []; // that table isn't in this database yet
  throw new Error(`${path.split('?')[0]}: ${res.status} ${text}`);
}

// Signs in with the password to see whether it is right, then ends that extra sign-in again.
async function checkPassword(user: { id: string; email: string }, password: string): Promise<'right' | 'wrong' | 'wait' | 'unknown'> {
  const headers = { apikey: Deno.env.get('SUPABASE_ANON_KEY') || '', 'Content-Type': 'application/json' };
  const res = await auth('token?grant_type=password', { method: 'POST', headers, body: JSON.stringify({ email: user.email, password }) });
  const out = await res.json().catch(() => null);
  if (res.ok && out?.access_token) {
    await auth('logout?scope=local', { method: 'POST', headers: { ...headers, Authorization: `Bearer ${out.access_token}` } }).catch(() => {});
    return out.user?.id === user.id ? 'right' : 'unknown';
  }
  if (res.status === 429) return 'wait';
  if (out?.error_code === 'invalid_credentials' || out?.error === 'invalid_grant') return 'wrong';
  console.error('password check:', res.status, out?.error_code || out?.error || '');
  return 'unknown';
}

// Ends every subscription that could still charge this customer, not only the one on their profile.
async function stopBilling(customer: string | null, recorded: string | null): Promise<boolean> {
  const stripe = stripeClient();
  const over = new Set(['canceled', 'incomplete_expired']);
  // Stripe has never heard of it, or it has already ended: nothing left to charge.
  const unlessMissing = (e: unknown) => { if ((e as { code?: string })?.code !== 'resource_missing') throw e; return null; };
  const running = new Set<string>();
  if (customer) {
    const list = await stripe.subscriptions.list({ customer, status: 'all', limit: 100 }).catch(unlessMissing);
    list?.data.filter((s) => !over.has(s.status)).forEach((s) => running.add(s.id));
  }
  if (recorded && !running.has(recorded)) {
    const sub = await stripe.subscriptions.retrieve(recorded).catch(unlessMissing);
    if (sub && !over.has(sub.status)) running.add(sub.id);
  }
  for (const id of running) await stripe.subscriptions.cancel(id).catch(unlessMissing);
  return running.size > 0;
}

async function removeAccount(userId: string): Promise<void> {
  // These two aren't linked to the login: the list of emails sent, and the single-save table from before accounts could hold several portfolios.
  const mail = await db(`email_deliveries?user_id=eq.${userId}`, { method: 'PATCH', body: JSON.stringify({ email: '' }) });
  if (!mail.ok) console.error('email_deliveries:', mail.status, await mail.text());
  await db(`portfolios?user_id=eq.${userId}`, { method: 'DELETE' });
  const res = await auth(`admin/users/${userId}`, { method: 'DELETE', headers: { ...serviceHeaders(), 'Content-Type': 'application/json' } });
  if (!res.ok && res.status !== 404) throw new Error(`delete user: ${res.status} ${await res.text()}`);
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS_HEADERS });
  if (req.method !== 'POST') return json({ error: 'Use POST.' }, 405);
  let proCanceled = false;
  try {
    const user = await signedInUser(req);
    if (!user) return json({ error: 'Your sign-in has ended. Log in again, then come back here.', code: 'sign_in' }, 401);
    const body = await req.json().catch(() => null);
    const password = typeof body?.password === 'string' ? body.password : '';
    if (!password) return json({ error: 'Type your password first.', code: 'password' }, 400);

    const [profile] = await rows(`profiles?id=eq.${user.id}&select=is_admin,stripe_customer_id,stripe_subscription_id`);
    if (profile?.is_admin) return json({ error: 'This account runs Studio, so it can’t be deleted here.', code: 'admin' }, 403);
    if ((await rows(`plaid_items?user_id=eq.${user.id}&select=id&limit=1`)).length) {
      return json({ error: 'Unlink your brokerage first (Profile, then Sharing), so nothing stays connected.', code: 'brokerage' }, 409);
    }

    const answer = await checkPassword(user, password);
    if (answer === 'wrong') return json({ error: 'That password isn’t right.', code: 'password' }, 403);
    if (answer === 'wait') return json({ error: 'Too many tries. Wait a few minutes, then try again.', code: 'wait' }, 429);
    if (answer === 'unknown') return json({ error: 'We couldn’t check your password just now. Nothing was deleted. Try again in a few minutes.', code: 'failed' }, 502);

    const customer = (profile?.stripe_customer_id as string) || null, recorded = (profile?.stripe_subscription_id as string) || null;
    if (customer || recorded) {
      try { proCanceled = await stopBilling(customer, recorded); }
      catch (e) {
        console.error('stop billing:', e);
        return json({ error: 'We couldn’t cancel your Pro plan just now, so nothing was deleted. Try again in a few minutes.', code: 'billing' }, 502);
      }
    }

    await removeAccount(user.id);
    // Studio's log says that someone left and whether Pro ended with it, not who.
    await db('admin_actions', { method: 'POST', body: JSON.stringify({ action: 'self_delete', detail: { subscription_canceled: proCanceled } }) }).catch((e) => console.error('log:', e));
    return json({ ok: true, proCanceled });
  } catch (e) {
    console.error('delete-account:', e);
    return json({ error: `${proCanceled ? 'Your Pro plan is canceled, but your account is still here.' : 'Something went wrong on our side, and your account is still here.'} Please try again.`, code: 'failed' }, 500);
  }
});
