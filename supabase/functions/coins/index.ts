// Supabase Edge Function: coins
// Stripe Connect for Coins: sets up a member's Stripe Express account for payouts and cashes out earned Coins.
// The rules (Pro, account age, Cred bar, minimum, fee) live in the database: see coin_cashout_begin.
//
// Secrets: STRIPE_SECRET_KEY (the same key as billing), SITE_URL (optional, defaults to https://folioanalyzer.com)
// Stripe:  Connect must be switched on for the account (Dashboard > Connect), with Express accounts.
// Deploy:  supabase functions deploy coins
//
// Request (POST, Authorization: Bearer <the signed-in member's access token>):
//   { action: "onboard" }               -> { url }  Stripe's form to set up (or finish) payouts
//   { action: "status" }                -> { payouts_enabled, details_submitted, country }  re-read from Stripe
//   { action: "dashboard" }             -> { url }  the member's Stripe Express dashboard
//   { action: "cashout", coins?: n }    -> { id, status, coins, net_cents }  needs two-step confirmation

import { json, CORS_HEADERS, signedInUser, sessionVerified, stripeClient, Stripe, db } from '../_shared/server.ts';

interface ConnectRow { stripe_account_id: string; payouts_enabled: boolean; details_submitted: boolean; country: string | null }

async function connectRow(userId: string): Promise<ConnectRow | null> {
  const res = await db(`connect_accounts?user_id=eq.${encodeURIComponent(userId)}&select=stripe_account_id,payouts_enabled,details_submitted,country`);
  if (!res.ok) throw new Error(`connect lookup failed: ${res.status} ${await res.text()}`);
  return (await res.json())?.[0] ?? null;
}

async function rpc<T = unknown>(name: string, args: Record<string, unknown>): Promise<T> {
  const res = await db(`rpc/${name}`, { method: 'POST', body: JSON.stringify(args) });
  const out = await res.json().catch(() => null);
  if (!res.ok) {
    // Rule failures come back as P0001 with a readable hint.
    const err = new Error(out?.hint || out?.message || `${name} failed`) as Error & { code?: string; friendly?: boolean };
    err.code = out?.message;
    err.friendly = out?.code === 'P0001' && Boolean(out?.hint);
    throw err;
  }
  return out as T;
}

async function syncAccount(stripe: Stripe, userId: string, accountId: string): Promise<ConnectRow> {
  const a = await stripe.accounts.retrieve(accountId);
  const row = { stripe_account_id: a.id, payouts_enabled: Boolean(a.payouts_enabled), details_submitted: Boolean(a.details_submitted), country: a.country ?? null };
  await rpc('coin_connect_save', { p_user: userId, p_account: a.id, p_payouts: row.payouts_enabled, p_details: row.details_submitted, p_country: row.country });
  return row;
}

// Stripe errors where the transfer surely did not happen, so the Coins can go back.
function definitelyFailed(err: unknown): boolean {
  const type = (err as { type?: string })?.type || '';
  return ['StripeInvalidRequestError', 'StripeCardError', 'StripePermissionError', 'StripeAuthenticationError'].includes(type);
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS_HEADERS });
  if (req.method !== 'POST') return json({ error: 'Use POST.' }, 405);
  if (!Deno.env.get('STRIPE_SECRET_KEY') || !Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')) {
    return json({ error: 'Payouts are not set up on the server yet.', code: 'not_configured' }, 503);
  }
  const user = await signedInUser(req);
  if (!user) return json({ error: 'Sign in first.', code: 'sign_in' }, 401);
  const body = await req.json().catch(() => ({}));
  const action = String(body?.action || '');
  const site = (Deno.env.get('SITE_URL') || 'https://folioanalyzer.com').replace(/\/$/, '');
  const stripe = stripeClient();

  try {
    let row = await connectRow(user.id);

    if (action === 'onboard') {
      if (!row) {
        // Express: Stripe collects and checks identity and bank details, and pays out to the member.
        const account = await stripe.accounts.create({
          type: 'express',
          country: 'US',
          email: user.email || undefined,
          business_type: 'individual',
          capabilities: { transfers: { requested: true } },
          business_profile: { product_description: 'Payouts of Coins awarded on Folio', mcc: '7399' },
          metadata: { user_id: user.id },
        }, { idempotencyKey: `folio-connect-${user.id}` });
        await rpc('coin_connect_save', { p_user: user.id, p_account: account.id, p_payouts: false, p_details: false, p_country: account.country ?? 'US' });
        row = { stripe_account_id: account.id, payouts_enabled: false, details_submitted: false, country: account.country ?? 'US' };
      }
      const link = await stripe.accountLinks.create({
        account: row.stripe_account_id,
        type: 'account_onboarding',
        refresh_url: `${site}/?payouts=retry#/profile`,
        return_url: `${site}/?payouts=done#/profile`,
      });
      return json({ url: link.url });
    }

    if (action === 'status') {
      if (!row) return json({ payouts_enabled: false, details_submitted: false, country: null, connected: false });
      const fresh = await syncAccount(stripe, user.id, row.stripe_account_id);
      return json({ ...fresh, stripe_account_id: undefined, connected: true });
    }

    if (action === 'dashboard') {
      if (!row) return json({ error: 'Set up payouts first.', code: 'no_account' }, 404);
      if (!row.details_submitted) {
        const link = await stripe.accountLinks.create({ account: row.stripe_account_id, type: 'account_onboarding', refresh_url: `${site}/?payouts=retry#/profile`, return_url: `${site}/?payouts=done#/profile` });
        return json({ url: link.url });
      }
      const login = await stripe.accounts.createLoginLink(row.stripe_account_id);
      return json({ url: login.url });
    }

    if (action === 'cashout') {
      if (!(await sessionVerified(req, user.id))) return json({ error: 'Confirm it’s you first.', code: 'two_step' }, 403);
      if (!row) return json({ error: 'Set up payouts first.', code: 'no_account' }, 409);
      // Stripe has the last word on whether the account can receive money right now.
      row = await syncAccount(stripe, user.id, row.stripe_account_id);
      const coins = body?.coins == null ? null : Math.floor(Number(body.coins));
      if (coins != null && !(coins > 0)) return json({ error: 'Enter a number of Coins.', code: 'amount' }, 400);
      const c = await rpc<{ id: number; coins: number; net_cents: number; fee_cents: number; account: string }>('coin_cashout_begin', { p_user: user.id, p_coins: coins });
      try {
        const transfer = await stripe.transfers.create({
          amount: c.net_cents,
          currency: 'usd',
          destination: c.account,
          description: `Folio Coins cash-out #${c.id}`,
          transfer_group: `cashout_${c.id}`,
          metadata: { cashout_id: String(c.id), user_id: user.id, coins: String(c.coins) },
        }, { idempotencyKey: `folio-cashout-${c.id}` });
        const done = await rpc('coin_cashout_finish', { p_id: c.id, p_transfer: transfer.id, p_error: null });
        return json(done);
      } catch (err) {
        if (definitelyFailed(err)) {
          console.warn('Cash-out transfer refused', c.id, (err as Error).message);
          await rpc('coin_cashout_finish', { p_id: c.id, p_transfer: null, p_error: (err as Error).message });
          const low = /insufficient/i.test((err as Error).message);
          return json({ error: low ? 'Folio can’t pay out right now. Your Coins are back in your wallet; try again later.' : 'Stripe couldn’t send this payout. Your Coins are back in your wallet.', code: 'transfer_failed' }, 502);
        }
        // Unknown outcome (e.g. a timeout): keep it pending. The transfer.created webhook marks it paid if it went through.
        console.error('Cash-out transfer outcome unknown', c.id, err);
        return json({ id: c.id, status: 'pending', coins: c.coins, net_cents: c.net_cents });
      }
    }

    return json({ error: 'Unknown action.' }, 400);
  } catch (err) {
    const e = err as Error & { friendly?: boolean; code?: string };
    if (e.friendly) return json({ error: e.message, code: e.code }, 409);
    console.error('coins failed', action, err);
    return json({ error: 'Something went wrong with payouts. Try again.' }, 500);
  }
});
