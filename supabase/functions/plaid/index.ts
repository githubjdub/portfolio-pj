// Supabase Edge Function: plaid
// Links a Pro member's brokerage through Plaid (Investments) and copies its holdings and trade history into
// service-only tables, where the database checks them against the portfolio the member typed in.
// Access tokens stay in the database: the browser only ever sees Plaid's short-lived link_token.
//
// Secrets (supabase secrets set NAME=value):
//   PLAID_CLIENT_ID     from dashboard.plaid.com > Developers > Keys
//   PLAID_SECRET        the secret for the environment below
//   PLAID_ENV           sandbox (default) | production
//   PLAID_REDIRECT_URI  optional; only for OAuth brokerages, must also be listed in the Plaid dashboard
// Deploy: supabase functions deploy plaid
//
// Requests (POST, Authorization: Bearer <the signed-in user's access token>):
//   { action: "status" }                           -> { env, open }   (open: this member may link now)
//   { action: "link_token" }                       -> { link_token }  (add item: <id> to fix a broker's login)
//   { action: "exchange", public_token, institution } -> { ok }        then syncs
//   { action: "sync" }                             -> { ok, synced, errors }
//   { action: "unlink", item }                     -> { ok }
// With sandbox keys only admins may link, sync or exchange (others get 403 sandbox), and sandbox links never
// count toward Verified (plaid_items.env). Every other action needs a sign-in that passed two-step verification (see the two-step function); else 403 two_step.

import { json, CORS_HEADERS, signedInUser, db, sessionVerified } from '../_shared/server.ts';

const HISTORY_DAYS = 730;      // Plaid returns up to 24 months of investment transactions
const MIN_SYNC_HOURS = 1;      // a member can press Sync now at most this often per brokerage
const MAX_ITEMS = 5;

// Anything but "production" means Plaid's sandbox: made-up test banks only.
function plaidEnv(): 'sandbox' | 'production' {
  return Deno.env.get('PLAID_ENV') === 'production' ? 'production' : 'sandbox';
}
function plaidBase(): string {
  return plaidEnv() === 'production' ? 'https://production.plaid.com' : 'https://sandbox.plaid.com';
}

class PlaidError extends Error {
  constructor(public code: string, message: string, public status = 400) { super(message); }
}

async function plaid(path: string, body: Record<string, unknown>): Promise<any> {
  const res = await fetch(`${plaidBase()}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ client_id: Deno.env.get('PLAID_CLIENT_ID'), secret: Deno.env.get('PLAID_SECRET'), ...body }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new PlaidError(String(data?.error_code || 'PLAID_ERROR'), String(data?.display_message || data?.error_message || 'Plaid request failed'), res.status);
  return data;
}

async function rows(path: string): Promise<any[]> {
  const res = await db(path);
  if (!res.ok) throw new Error(`db ${res.status} ${await res.text()}`);
  return res.json();
}

async function write(path: string, method: string, body?: unknown, prefer = 'return=minimal'): Promise<void> {
  const res = await db(path, { method, body: body === undefined ? undefined : JSON.stringify(body), headers: { Prefer: prefer } });
  if (!res.ok) throw new Error(`db ${method} ${res.status} ${await res.text()}`);
}

async function isAdmin(userId: string): Promise<boolean> {
  const res = await db(`profiles?id=eq.${userId}&select=is_admin`);
  return res.ok && (await res.json())?.[0]?.is_admin === true;
}

async function hasPro(userId: string): Promise<boolean> {
  const res = await db('rpc/user_has_pro', { method: 'POST', body: JSON.stringify({ p_user: userId }) });
  return res.ok && (await res.json()) === true;
}

function day(d: Date): string { return d.toISOString().slice(0, 10); }

function cleanTicker(t: unknown): string | null {
  const s = String(t ?? '').trim().toUpperCase();
  return /^[A-Z0-9.\-]{1,12}$/.test(s) ? s : null;
}

interface Item { id: string; user_id: string; item_id: string; access_token: string; status: string; last_synced_at: string | null }

// Copies one brokerage's accounts, holdings and up to 24 months of trades. Replaces what was there.
async function syncItem(item: Item): Promise<void> {
  const holdings = await plaid('/investments/holdings/get', { access_token: item.access_token });
  const securities = new Map<string, any>((holdings.securities || []).map((s: any) => [s.security_id, s]));

  const end = new Date();
  const start = new Date(end.getTime() - HISTORY_DAYS * 86400000);
  const trades: any[] = [];
  for (let offset = 0; offset < 20000;) {
    const page = await plaid('/investments/transactions/get', {
      access_token: item.access_token, start_date: day(start), end_date: day(end), options: { count: 500, offset },
    });
    for (const s of page.securities || []) securities.set(s.security_id, s);
    trades.push(...(page.investment_transactions || []));
    offset += (page.investment_transactions || []).length;
    if (!page.investment_transactions?.length || offset >= (page.total_investment_transactions || 0)) break;
  }

  const ticker = (id: string) => {
    const s = securities.get(id);
    return s && !s.is_cash_equivalent ? cleanTicker(s.ticker_symbol) : null;
  };
  const q = `item=eq.${item.id}`;
  await write(`broker_accounts?${q}`, 'DELETE');
  await write(`broker_holdings?${q}`, 'DELETE');
  await write(`broker_trades?${q}`, 'DELETE');

  const accounts = (holdings.accounts || []).filter((a: any) => a.type === 'investment' || a.type === 'brokerage');
  if (accounts.length) {
    await write('broker_accounts?on_conflict=account_id', 'POST', accounts.map((a: any) => ({
      account_id: a.account_id, item: item.id, user_id: item.user_id, name: a.name ?? a.official_name ?? null, mask: a.mask ?? null, subtype: a.subtype ?? null,
    })), 'resolution=merge-duplicates,return=minimal');
  }
  const held = (holdings.holdings || []).map((h: any) => {
    const s = securities.get(h.security_id) || {};
    return {
      item: item.id, user_id: item.user_id, account_id: h.account_id, security_id: h.security_id,
      ticker: ticker(h.security_id), name: s.name ?? null, type: s.is_cash_equivalent ? 'cash' : (s.type ?? null),
      quantity: Number(h.quantity) || 0, cost_basis: h.cost_basis ?? null, price: h.institution_price ?? null,
    };
  });
  if (held.length) await write('broker_holdings?on_conflict=account_id,security_id', 'POST', held, 'resolution=merge-duplicates,return=minimal');

  const tx = trades.filter((t) => t.security_id && ticker(t.security_id)).map((t) => ({
    id: t.investment_transaction_id, item: item.id, user_id: item.user_id, account_id: t.account_id,
    ticker: ticker(t.security_id), date: t.date, type: t.type ?? null, subtype: t.subtype ?? null,
    quantity: t.quantity ?? null, price: t.price ?? null, amount: t.amount ?? null,
  }));
  for (let i = 0; i < tx.length; i += 1000) {
    await write('broker_trades?on_conflict=id', 'POST', tx.slice(i, i + 1000), 'resolution=merge-duplicates,return=minimal');
  }

  await write(`plaid_items?id=eq.${item.id}`, 'PATCH', {
    status: 'ok', error: null, history_from: day(start), last_synced_at: new Date().toISOString(),
  });
}

async function markError(item: Item, e: unknown): Promise<string> {
  const code = e instanceof PlaidError ? e.code : 'ERROR';
  const message = e instanceof Error ? e.message : String(e);
  // PRODUCT_NOT_READY: Plaid is still pulling history right after linking; try again shortly, nothing is wrong.
  if (code === 'PRODUCT_NOT_READY') return 'Your brokerage is still sending its history. Try Sync again in a few minutes.';
  const status = code === 'ITEM_LOGIN_REQUIRED' || code === 'PENDING_EXPIRATION' ? 'login_required' : 'error';
  await write(`plaid_items?id=eq.${item.id}`, 'PATCH', { status, error: message.slice(0, 300) }).catch(() => {});
  return status === 'login_required' ? 'Your brokerage needs you to sign in again.' : message;
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS_HEADERS });
  if (req.method !== 'POST') return json({ error: 'Use POST.' }, 405);
  if (!Deno.env.get('PLAID_CLIENT_ID') || !Deno.env.get('PLAID_SECRET') || !Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')) {
    return json({ error: 'Brokerage linking is not set up on the server yet.', code: 'not_configured' }, 503);
  }
  const user = await signedInUser(req);
  if (!user) return json({ error: 'Sign in to link a brokerage.', code: 'sign_in' }, 401);
  const body = await req.json().catch(() => ({}));
  const action = String(body?.action || '');

  try {
    // Sandbox guard: with sandbox keys, only admins link (to test); members see "coming soon". Unlinking stays open.
    const sandbox = plaidEnv() === 'sandbox';
    const admin = sandbox ? await isAdmin(user.id) : false;
    if (action === 'status') return json({ env: plaidEnv(), open: !sandbox || admin });
    if (sandbox && !admin && action !== 'unlink') {
      return json({ error: 'Brokerage linking opens soon.', code: 'sandbox' }, 403);
    }

    // Plaid requires a second step before members link or manage financial accounts.
    if (!(await sessionVerified(req, user.id))) return json({ error: 'Confirm it’s you first.', code: 'two_step' }, 403);
    const items: Item[] = await rows(`plaid_items?user_id=eq.${user.id}&select=id,user_id,item_id,access_token,status,last_synced_at&order=created_at`);

    if (action === 'unlink') {
      // Unlinking is allowed after Pro ends, so members can always take their data back out.
      const item = items.find((i) => i.id === body?.item);
      if (!item) return json({ error: 'That brokerage is not linked.' }, 404);
      await plaid('/item/remove', { access_token: item.access_token }).catch(() => {});
      await write(`plaid_items?id=eq.${item.id}`, 'DELETE');
      return json({ ok: true });
    }

    if (!(sandbox && admin) && !(await hasPro(user.id))) return json({ error: 'Linking a brokerage is part of Folio Pro.', code: 'pro' }, 402);

    if (action === 'link_token') {
      const fix = body?.item ? items.find((i) => i.id === body.item) : null;
      if (body?.item && !fix) return json({ error: 'That brokerage is not linked.' }, 404);
      if (!fix && items.length >= MAX_ITEMS) return json({ error: `You can link up to ${MAX_ITEMS} brokerages.`, code: 'limit' }, 409);
      const redirect = Deno.env.get('PLAID_REDIRECT_URI');
      const res = await plaid('/link/token/create', {
        client_name: 'Folio', language: 'en', country_codes: ['US'],
        user: { client_user_id: user.id },
        ...(fix ? { access_token: fix.access_token } : { products: ['investments'] }),
        ...(redirect ? { redirect_uri: redirect } : {}),
      });
      return json({ link_token: res.link_token });
    }

    if (action === 'exchange') {
      const publicToken = String(body?.public_token || '');
      if (!publicToken) return json({ error: 'Missing public_token.' }, 400);
      if (items.length >= MAX_ITEMS) return json({ error: `You can link up to ${MAX_ITEMS} brokerages.`, code: 'limit' }, 409);
      const ex = await plaid('/item/public_token/exchange', { public_token: publicToken });
      const inst = body?.institution && typeof body.institution === 'object' ? body.institution : {};
      const res = await db('plaid_items?on_conflict=item_id', {
        method: 'POST',
        headers: { Prefer: 'resolution=merge-duplicates,return=representation' },
        body: JSON.stringify({
          user_id: user.id, item_id: ex.item_id, access_token: ex.access_token, status: 'ok', error: null, env: plaidEnv(),
          institution_id: typeof inst.institution_id === 'string' ? inst.institution_id.slice(0, 80) : null,
          institution_name: typeof inst.name === 'string' ? inst.name.slice(0, 80) : null,
        }),
      });
      if (!res.ok) throw new Error(`db ${res.status} ${await res.text()}`);
      const [item] = await res.json();
      let warning: string | null = null;
      try { await syncItem(item); } catch (e) { warning = await markError(item, e); }
      return json({ ok: true, warning });
    }

    if (action === 'sync') {
      const errors: string[] = [];
      let synced = 0;
      for (const item of items) {
        // A brokerage that just had its login fixed syncs right away; healthy ones at most once an hour.
        if (item.status === 'ok' && item.last_synced_at && Date.now() - Date.parse(item.last_synced_at) < MIN_SYNC_HOURS * 3600000) continue;
        try { await syncItem(item); synced++; } catch (e) { errors.push(await markError(item, e)); }
      }
      return json({ ok: true, synced, errors });
    }

    return json({ error: 'Unknown action.' }, 400);
  } catch (e) {
    console.error(e);
    if (e instanceof PlaidError) return json({ error: e.message, code: e.code }, 502);
    return json({ error: 'Something went wrong talking to your brokerage. Try again.' }, 500);
  }
});
