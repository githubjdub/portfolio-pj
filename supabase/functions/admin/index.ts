// Supabase Edge Function: admin
// Account tools for Folio admins (profiles.is_admin = true): find users, look at and fix their saved
// portfolio, change their plan, export newsletter subscribers, and delete accounts.
// Every change is written to public.admin_actions.
//
// Deploy: supabase functions deploy admin
// Uses SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY (provided) and STRIPE_SECRET_KEY (already set).
//
// Request: POST { action, ... } with Authorization: Bearer <an admin's access token>
//   list            { q?: string, page?: number }
//   get             { userId, portfolioId? }   portfolioId picks one of their saved portfolios (default: last changed)
//   save_portfolio  { userId, portfolioId?, transactions: Transaction[], note?: string }
//   set_plan        { userId, plan: 'free' | 'pro', interval?: 'month' | 'year', note?: string }
//   delete_user     { userId, confirmEmail }
//   subscribers     {}
//   audit           { page?: number, admin?: 'all' | 'me' | <admin id>, kind?: string, q?: string }
//   set_username    { userId, username }   (free for admins; for support or a name that breaks the rules)
//   moderate        { userId, clear: ('display_name' | 'bio' | 'links')[], makePrivate?: boolean, note?: string }
//   flagged         {}   profiles whose username, display name, bio or social links fail today's checks
//   grant_promo     { userId, days?: number, until?: 'YYYY-MM-DD', note? }   Pro free until then; emails them
//   promo_codes     {}   list codes
//   create_promo_code { code?, days, maxUses?, expiresAt?: 'YYYY-MM-DD', note? }
//   set_promo_code  { code, active: boolean }
//
// `note` is a short message the user sees in their Alerts alongside the change.

import { json, CORS_HEADERS, signedInUser, db, serviceHeaders, stripeClient, Stripe } from '../_shared/server.ts';
import { promoEmail } from './promo-email.ts';

const PAGE_SIZE = 25;
const AUDIT_PAGE_SIZE = 50;
const AUDIT_KINDS = new Set(['view_account', 'edit_portfolio', 'set_plan', 'grant_promo', 'set_username', 'moderate_profile', 'delete_user', 'export_subscribers', 'send_newsletter', 'create_promo_code', 'give_coins', 'take_back_gift', 'remove_comment', 'stop_messages', 'allow_messages', 'close_syndicate', 'open_syndicate', 'self_delete']);
const DAY_MS = 86_400_000;
const VIEW_LOG_GAP_MS = 30 * 60 * 1000; // log repeat views of the same account at most every 30 minutes
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ACTIVE_SUBSCRIPTION = new Set(['active', 'trialing', 'past_due', 'unpaid', 'incomplete']);
const LIST_FIELDS = 'id,email,username,display_name,plan,plan_interval,subscription_status,marketing_opt_in,is_admin,created_at';

type Json = Record<string, unknown>;

async function rows(path: string, init: RequestInit = {}): Promise<Json[]> {
  const res = await db(path, init);
  if (!res.ok) throw new Error(`${path.split('?')[0]}: ${res.status} ${await res.text()}`);
  const text = await res.text();
  return text ? JSON.parse(text) : [];
}

function authAdmin(path: string, init: RequestInit = {}): Promise<Response> {
  return fetch(`${Deno.env.get('SUPABASE_URL')}/auth/v1/admin/${path}`, {
    ...init, headers: { ...serviceHeaders(), 'Content-Type': 'application/json', ...(init.headers || {}) },
  });
}

type Admin = { id: string; email?: string | null };

async function logAction(admin: Admin, target: Json, action: string, detail: Json = {}) {
  const entry: Json = { admin_id: admin.id, admin_email: admin.email ?? null, target_user_id: target.id ?? null, target_email: target.email ?? null, action, detail };
  const res = await db('admin_actions', { method: 'POST', body: JSON.stringify(entry) });
  if (res.ok) return;
  const text = await res.text();
  // Before the audit-log migration there is no admin_email column; still record the action.
  if (!text.includes('admin_email')) throw new Error(`admin_actions: ${res.status} ${text}`);
  delete entry.admin_email;
  await rows('admin_actions', { method: 'POST', body: JSON.stringify(entry) });
}

// An optional message for the user, shown with the change in their Alerts.
function noteFrom(body: Json): Json {
  const note = String(body.note ?? '').replace(/\s+/g, ' ').trim().slice(0, 200);
  return note ? { note } : {};
}

// Checks and tidies trades an admin edited, keeping any other fields the app stores on them.
function cleanTransactions(input: unknown): Json[] | string {
  if (!Array.isArray(input)) return 'Transactions must be a list.';
  if (input.length > 5000) return 'Too many transactions.';
  const out: Json[] = [];
  for (const [i, raw] of input.entries()) {
    if (!raw || typeof raw !== 'object') return `Row ${i + 1} is not a trade.`;
    const t = raw as Json;
    const ticker = String(t.ticker ?? '').trim().toUpperCase();
    const shares = Number(t.shares), price = Number(t.price ?? 0), date = String(t.date ?? '');
    if (!/^[A-Z0-9.\-^=]{1,15}$/.test(ticker)) return `Row ${i + 1}: "${ticker || 'blank'}" is not a valid symbol.`;
    if (t.action !== 'Buy' && t.action !== 'Sell') return `Row ${i + 1}: action must be Buy or Sell.`;
    if (!Number.isFinite(shares) || shares <= 0) return `Row ${i + 1}: shares must be more than zero.`;
    if (!Number.isFinite(price) || price < 0) return `Row ${i + 1}: price can't be negative.`;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return `Row ${i + 1}: date must look like 2025-01-31.`;
    out.push({ ...t, ticker, action: t.action, shares, price, date });
  }
  return out;
}

// Tells the member about their free Pro. Best effort: a failed email doesn't undo the change.
async function sendPromoEmail(profile: Json, until: Date, note: string | null): Promise<boolean> {
  const apiKey = Deno.env.get('RESEND_API_KEY');
  if (!apiKey || !profile.email) return false;
  try {
    const site = (Deno.env.get('SITE_URL') || 'https://folioanalyzer.com').replace(/\/$/, '');
    const mail = promoEmail({ name: (profile.display_name as string) || null, until, siteUrl: site, note, monthly: '$20 a month', yearly: '$200 a year' });
    const replyTo = Deno.env.get('EMAIL_REPLY_TO') || '';
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        from: Deno.env.get('EMAIL_FROM') || 'Folio Team <hello@folioanalyzer.com>',
        to: [profile.email], ...(replyTo ? { reply_to: replyTo } : {}),
        subject: mail.subject, html: mail.html, text: mail.text,
        tags: [{ name: 'type', value: 'promo' }],
      }),
    });
    if (!res.ok) { console.error('promo email failed', res.status, await res.text()); return false; }
    return true;
  } catch (err) { console.error('promo email failed', err); return false; }
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS_HEADERS });
  if (req.method !== 'POST') return json({ error: 'Use POST.' }, 405);
  if (!Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')) return json({ error: 'Admin tools are not set up on the server.' }, 503);

  const me = await signedInUser(req);
  if (!me) return json({ error: 'Sign in first.' }, 401);
  let isAdmin = false;
  try {
    const check = await db(`profiles?id=eq.${me.id}&select=is_admin`);
    if (!check.ok) {
      // Whoever is asking isn't known to be an admin yet, so the cause goes to the function's log and not to them.
      const text = await check.text();
      console.error('admin check failed', check.status, text, check.status === 401 || /api key|jwt/i.test(text)
        ? 'The server key was refused: check that legacy API keys are enabled (Project Settings > API Keys), then deploy this function again.'
        : check.status === 403 || /permission denied/i.test(text) ? 'The server role has no access to the tables: run supabase/setup/all_migrations.sql.' : '');
      return json({ error: 'Couldn’t check admin access. The reason is in the server log.' }, 500);
    }
    const [mine] = await check.json() as Json[];
    if (mine?.is_admin !== true) return json({ error: 'Not allowed.' }, 403);
    isAdmin = true;

    const body = await req.json().catch(() => ({})) as Json;
    const action = String(body.action || '');
    const userId = String(body.userId || '');
    if (['get', 'save_portfolio', 'set_plan', 'grant_promo', 'set_username', 'moderate', 'delete_user'].includes(action) && !UUID.test(userId)) return json({ error: 'Pick a user first.' }, 400);

    if (action === 'list') {
      const q = String(body.q || '').trim().replace(/^@/, '').replace(/[%*,()]/g, '').slice(0, 80);
      const page = Math.max(0, Math.min(1000, Number(body.page) || 0));
      const like = encodeURIComponent(q);
      const filter = q ? `&or=(username.ilike.*${like}*,email.ilike.*${like}*,display_name.ilike.*${like}*)` : '';
      const res = await db(`profiles?select=${LIST_FIELDS}${filter}&order=created_at.desc&limit=${PAGE_SIZE}&offset=${page * PAGE_SIZE}`, { headers: { Prefer: 'count=exact' } });
      if (!res.ok) throw new Error(`list: ${res.status} ${await res.text()}`);
      const users = await res.json();
      const total = Number(res.headers.get('content-range')?.split('/')[1]) || users.length;
      const sub = await db('profiles?marketing_opt_in=is.true&select=id', { method: 'HEAD', headers: { Prefer: 'count=exact' } });
      const subscribers = Number(sub.headers.get('content-range')?.split('/')[1]) || 0;
      const ids = users.map((u: Json) => u.id).join(',');
      // Before the saved-portfolios migration, fall back to the older table; neither should block the list.
      let saved: Json[] = [];
      if (ids) {
        saved = await rows(`saved_portfolios?user_id=in.(${ids})&select=user_id`)
          .catch(() => rows(`portfolios?user_id=in.(${ids})&select=user_id`))
          .catch(() => []);
      }
      const hasPortfolio = new Set(saved.map(r => r.user_id));
      return json({ users: users.map((u: Json) => ({ ...u, has_portfolio: hasPortfolio.has(u.id) })), total, page, pageSize: PAGE_SIZE, subscribers });
    }

    if (action === 'get') {
      const [profile] = await rows(`profiles?id=eq.${userId}&select=*`);
      if (!profile) return json({ error: 'That account no longer exists.' }, 404);
      const portfolios = await rows(`saved_portfolios?user_id=eq.${userId}&select=id,local_id,name,data,securities,trades,updated_at&order=updated_at.desc`);
      const portfolio = portfolios.find(p => p.id === body.portfolioId) ?? portfolios[0];
      const authRes = await authAdmin(`users/${userId}`);
      const authUser = authRes.ok ? await authRes.json() : null;
      // Looking at someone's account is logged too, once per half hour per admin.
      const since = new Date(Date.now() - VIEW_LOG_GAP_MS).toISOString();
      const [recentView] = await rows(`admin_actions?admin_id=eq.${me.id}&target_user_id=eq.${userId}&action=eq.view_account&created_at=gte.${encodeURIComponent(since)}&select=id&limit=1`);
      if (!recentView) await logAction(me, profile, 'view_account');
      const history = await rows(`admin_actions?target_user_id=eq.${userId}&select=action,detail,admin_email,created_at&order=created_at.desc&limit=10`);
      return json({
        profile, history,
        holdings: portfolio ? { ...(portfolio.data as Json), savedAt: portfolio.updated_at } : null,
        portfolioId: portfolio?.id ?? null,
        portfolios: portfolios.map(p => ({ id: p.id, name: p.name, securities: p.securities, trades: p.trades, updated_at: p.updated_at })),
        auth: authUser ? { last_sign_in_at: authUser.last_sign_in_at ?? null, email_confirmed_at: authUser.email_confirmed_at ?? null, provider: authUser.app_metadata?.provider ?? 'email' } : null,
      });
    }

    if (action === 'save_portfolio') {
      const tx = cleanTransactions(body.transactions);
      if (typeof tx === 'string') return json({ error: tx }, 400);
      const [profile] = await rows(`profiles?id=eq.${userId}&select=id,email`);
      if (!profile) return json({ error: 'That account no longer exists.' }, 404);
      const list = await rows(`saved_portfolios?user_id=eq.${userId}&select=id,name,data&order=updated_at.desc`);
      const existing = list.find(p => p.id === body.portfolioId) ?? (body.portfolioId ? undefined : list[0]);
      if (body.portfolioId && !existing) return json({ error: 'That portfolio no longer exists. Reload the account.' }, 404);
      const old = (existing?.data ?? null) as Json | null;
      // Keep accounts, settings and everything else the user saved; only the trades change.
      const data: Json = { ...(old ?? { version: 4 }), transactions: tx };
      const before = Array.isArray(old?.transactions) ? (old!.transactions as unknown[]).length : 0;
      // Admin edits go in as the service role, so the member's plan limits don't block a fix.
      const [row] = existing
        ? await rows(`saved_portfolios?id=eq.${existing.id}&select=id,name,data,updated_at`, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ data }) })
        : await rows('saved_portfolios?select=id,name,data,updated_at', { method: 'POST', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ user_id: userId, local_id: 'main', name: 'My portfolio', data }) });
      await logAction(me, profile, 'edit_portfolio', { trades_before: before, trades_after: tx.length, portfolio: row.name, ...noteFrom(body) });
      return json({ ok: true, holdings: { ...(row.data as Json), savedAt: row.updated_at }, portfolioId: row.id });
    }

    if (action === 'set_plan') {
      const plan = body.plan === 'pro' ? 'pro' : 'free';
      const interval = plan === 'pro' ? (body.interval === 'year' ? 'year' : 'month') : null;
      const [profile] = await rows(`profiles?id=eq.${userId}&select=id,email,plan,subscription_status`);
      if (!profile) return json({ error: 'That account no longer exists.' }, 404);
      // Setting a plan by hand replaces any free-Pro end date.
      await rows(`profiles?id=eq.${userId}`, { method: 'PATCH', body: JSON.stringify({ plan, plan_interval: interval, promo_until: null, promo_source: null }) });
      await logAction(me, profile, 'set_plan', { from: profile.plan, to: plan, interval, ...noteFrom(body) });
      // A plan set by hand doesn't touch Stripe; say so if they're still paying.
      const paying = ACTIVE_SUBSCRIPTION.has(String(profile.subscription_status || ''));
      return json({ ok: true, warning: paying && plan === 'free' ? 'They still have an active Stripe subscription. Cancel it in Stripe or it will turn Pro back on at the next renewal.' : null });
    }

    if (action === 'grant_promo') {
      const [profile] = await rows(`profiles?id=eq.${userId}&select=id,email,display_name,plan,subscription_status,promo_until`);
      if (!profile) return json({ error: 'That account no longer exists.' }, 404);
      if (ACTIVE_SUBSCRIPTION.has(String(profile.subscription_status || ''))) return json({ error: 'They already pay for Pro, so there is nothing to give.' }, 409);
      let until: Date;
      if (typeof body.until === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.until)) until = new Date(`${body.until}T23:59:59Z`);
      else until = new Date(Date.now() + Math.round(Number(body.days)) * DAY_MS);
      const days = Math.ceil((until.getTime() - Date.now()) / DAY_MS);
      if (!Number.isFinite(days) || days < 1 || days > 730) return json({ error: 'Pick an end date between tomorrow and two years from now.' }, 400);
      await rows(`profiles?id=eq.${userId}`, { method: 'PATCH', body: JSON.stringify({ plan: 'pro', plan_interval: null, promo_until: until.toISOString(), promo_source: 'admin' }) });
      const note = noteFrom(body);
      await logAction(me, profile, 'grant_promo', { from: profile.plan, until: until.toISOString(), days, ...note });
      const emailed = await sendPromoEmail(profile, until, (note.note as string | undefined) ?? null);
      return json({ ok: true, promo_until: until.toISOString(), emailed });
    }

    if (action === 'promo_codes') {
      const codes = await rows('promo_codes?select=code,days,max_uses,uses,expires_at,active,note,created_at&order=created_at.desc&limit=100');
      return json({ codes });
    }

    if (action === 'create_promo_code') {
      const days = Math.round(Number(body.days));
      if (!(days >= 1 && days <= 730)) return json({ error: 'Free days must be between 1 and 730.' }, 400);
      const code = String(body.code || '').trim().toUpperCase() || `PRO-${crypto.randomUUID().replace(/-/g, '').slice(0, 8).toUpperCase()}`;
      if (!/^[A-Z0-9-]{4,32}$/.test(code)) return json({ error: 'Codes use 4-32 letters, numbers or dashes.' }, 400);
      const maxUses = body.maxUses == null || body.maxUses === '' ? null : Math.round(Number(body.maxUses));
      if (maxUses !== null && !(maxUses >= 1)) return json({ error: 'Max uses must be 1 or more, or blank for no limit.' }, 400);
      const expiresAt = typeof body.expiresAt === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.expiresAt) ? `${body.expiresAt}T23:59:59Z` : null;
      const note = String(body.note ?? '').trim().slice(0, 200) || null;
      const res = await db('promo_codes', { method: 'POST', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ code, days, max_uses: maxUses, expires_at: expiresAt, note, created_by: me.id }) });
      if (res.status === 409) return json({ error: 'That code already exists.' }, 409);
      if (!res.ok) throw new Error(`create_promo_code: ${res.status} ${await res.text()}`);
      const [created] = await res.json();
      await logAction(me, {}, 'create_promo_code', { code, days, max_uses: maxUses, expires_at: expiresAt });
      return json({ ok: true, code: created });
    }

    if (action === 'set_promo_code') {
      const code = String(body.code || '').trim().toUpperCase();
      if (!/^[A-Z0-9-]{4,32}$/.test(code)) return json({ error: 'Pick a code.' }, 400);
      await rows(`promo_codes?code=eq.${encodeURIComponent(code)}`, { method: 'PATCH', body: JSON.stringify({ active: body.active === true }) });
      return json({ ok: true });
    }

    if (action === 'set_username') {
      const wanted = String(body.username || '').trim().toLowerCase().replace(/^@/, '');
      if (!/^[a-z0-9_]{3,20}$/.test(wanted)) return json({ error: 'Use 3-20 lowercase letters, numbers or underscores.' }, 400);
      const [profile] = await rows(`profiles?id=eq.${userId}&select=id,email,username`);
      if (!profile) return json({ error: 'That account no longer exists.' }, 404);
      if (profile.username === wanted) return json({ ok: true });
      // The database refuses a name another member has, and frees one held by a sign-up that was never confirmed.
      const res = await db(`profiles?id=eq.${userId}`, { method: 'PATCH', body: JSON.stringify({ username: wanted, username_changed_at: new Date().toISOString() }) });
      if (!res.ok) {
        const text = await res.text();
        if (res.status === 409 || text.includes('23505')) return json({ error: 'That username is taken.' }, 409);
        throw new Error(`set_username: ${res.status} ${text}`);
      }
      await logAction(me, profile, 'set_username', { from: profile.username ?? null, to: wanted, ...noteFrom(body) });
      return json({ ok: true });
    }

    if (action === 'moderate') {
      const clear = (Array.isArray(body.clear) ? body.clear : []).map(String).filter(f => ['display_name', 'bio', 'links'].includes(f));
      const makePrivate = body.makePrivate === true;
      if (!clear.length && !makePrivate) return json({ error: 'Pick something to change.' }, 400);
      const [profile] = await rows(`profiles?id=eq.${userId}&select=id,email`);
      if (!profile) return json({ error: 'That account no longer exists.' }, 404);
      const patch: Json = {};
      for (const f of clear) patch[f] = null;
      if (makePrivate) patch.is_public = false;
      await rows(`profiles?id=eq.${userId}`, { method: 'PATCH', body: JSON.stringify(patch) });
      await logAction(me, profile, 'moderate_profile', { cleared: clear, made_private: makePrivate, ...noteFrom(body) });
      return json({ ok: true });
    }

    if (action === 'flagged') {
      const res = await db('rpc/flagged_profiles', { method: 'POST', body: '{}' });
      if (!res.ok) {
        const text = await res.text();
        if (res.status === 404 || text.includes('PGRST202')) return json({ error: 'This starts with the next database update.' }, 409);
        throw new Error(`flagged: ${res.status} ${text}`);
      }
      return json({ users: await res.json() });
    }

    if (action === 'delete_user') {
      if (userId === me.id) return json({ error: "You can't delete your own account here." }, 400);
      const [profile] = await rows(`profiles?id=eq.${userId}&select=id,email,is_admin,stripe_subscription_id,subscription_status`);
      if (!profile) return json({ error: 'That account no longer exists.' }, 404);
      if (profile.is_admin) return json({ error: 'Remove their admin access before deleting this account.' }, 400);
      if (String(body.confirmEmail || '').trim().toLowerCase() !== String(profile.email || '').toLowerCase()) {
        return json({ error: 'Type their email exactly to confirm.' }, 400);
      }
      // Stop billing first, so a deleted account is never charged again.
      let canceled = false;
      if (profile.stripe_subscription_id && ACTIVE_SUBSCRIPTION.has(String(profile.subscription_status || ''))) {
        if (!Deno.env.get('STRIPE_SECRET_KEY')) return json({ error: 'They have an active subscription and Stripe is not set up here. Cancel it in Stripe first.' }, 409);
        await stripeClient().subscriptions.cancel(String(profile.stripe_subscription_id));
        canceled = true;
      }
      await rows(`saved_portfolios?user_id=eq.${userId}`, { method: 'DELETE' });
      await db(`portfolios?user_id=eq.${userId}`, { method: 'DELETE' }); // the older single-save table, if it is still there
      const del = await authAdmin(`users/${userId}`, { method: 'DELETE' });
      if (!del.ok) throw new Error(`delete user: ${del.status} ${await del.text()}`);
      await logAction(me, profile, 'delete_user', { subscription_canceled: canceled });
      return json({ ok: true, subscriptionCanceled: canceled });
    }

    if (action === 'subscribers') {
      const list = await rows('profiles?marketing_opt_in=is.true&select=email,display_name,marketing_opt_in_at&order=marketing_opt_in_at.desc');
      await logAction(me, { id: me.id, email: me.email }, 'export_subscribers', { count: list.length });
      return json({ subscribers: list });
    }

    if (action === 'audit') {
      const page = Math.max(0, Math.min(1000, Number(body.page) || 0));
      const who = String(body.admin || 'all');
      const kind = String(body.kind || '');
      const q = String(body.q || '').trim().replace(/[%*,()]/g, '').slice(0, 80);
      let filter = '';
      if (who === 'me') filter += `&admin_id=eq.${me.id}`;
      else if (UUID.test(who)) filter += `&admin_id=eq.${who}`;
      if (AUDIT_KINDS.has(kind)) filter += `&action=eq.${kind}`;
      if (q) filter += `&target_email=ilike.*${encodeURIComponent(q)}*`;
      const res = await db(`admin_actions?select=id,admin_id,admin_email,target_user_id,target_email,action,detail,created_at${filter}&order=created_at.desc&limit=${AUDIT_PAGE_SIZE}&offset=${page * AUDIT_PAGE_SIZE}`, { headers: { Prefer: 'count=exact' } });
      if (!res.ok) throw new Error(`audit: ${res.status} ${await res.text()}`);
      const entries = await res.json() as Json[];
      const total = Number(res.headers.get('content-range')?.split('/')[1]) || entries.length;
      const admins = await rows('profiles?is_admin=is.true&select=id,email,display_name&order=email.asc');
      // Entries from before admin_email was recorded: name the admin from their profile if it still exists.
      const missing = [...new Set(entries.filter(e => !e.admin_email && e.admin_id).map(e => String(e.admin_id)))];
      const names = new Map<string, unknown>(missing.length ? (await rows(`profiles?id=in.(${missing.join(',')})&select=id,email`)).map(p => [String(p.id), p.email]) : []);
      return json({
        entries: entries.map(e => ({ ...e, admin_email: e.admin_email ?? names.get(String(e.admin_id)) ?? null })),
        total, page, pageSize: AUDIT_PAGE_SIZE, admins, me: me.id,
      });
    }

    return json({ error: 'Unknown action.' }, 400);
  } catch (err) {
    if (err instanceof Stripe.errors.StripeError) {
      console.error('Stripe error', err.type, err.message);
      return json({ error: `Stripe: ${err.message}` }, 502);
    }
    console.error('admin failed', err);
    // Admins see what failed, so problems can be fixed without digging through logs.
    const detail = err instanceof Error ? err.message.slice(0, 300) : String(err).slice(0, 300);
    const missing = /saved_portfolios|PGRST205|42P01|does not exist|schema cache/.test(detail)
      ? ' The database is waiting for an update.' : '';
    return json({ error: isAdmin ? `Server error: ${detail}.${missing}` : 'Something went wrong. Please try again.' }, 500);
  }
});
