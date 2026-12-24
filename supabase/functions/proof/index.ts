// Supabase Edge Function: proof
// Works out the figures a member shares from their saved trades and real closing prices, instead of trusting their
// browser. Prices come from the market-data function; the arithmetic is in _shared/record.mjs.
// No secrets of its own. Deploy: supabase functions deploy proof
//
// Requests (POST, Authorization: Bearer <the signed-in user's access token>):
//   { action: "preview", pid, bench, perf, holdings, values }        -> { snap }  figures for the card, nothing saved
//   { action: "card", ...the same, range }                           -> { code, card }  keeps a copy under a code
//        range is one the site shows, a calendar year "2026", a month "2026-03" or a week by its Monday "2026-03-02"
//        (also in a preview); year: "2026" when the card is a year card
//   { action: "check" }                                              -> { checked }  recalculates what the member's
//        profile shows, and updates still waiting out their delay

import { json, CORS_HEADERS, signedInUser, db } from '../_shared/server.ts';
import { check, cardOf, cleanTrades, periodOf, symbolsFor } from '../_shared/record.mjs';

const BATCH = 25;               // symbols market-data accepts at once
const ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ'; // no 0/O or 1/I to misread

class Refusal extends Error { constructor(message: string, public status = 400) { super(message); } }

async function rpc(fn: string, args: Record<string, unknown>): Promise<any> {
  const res = await db(`rpc/${fn}`, { method: 'POST', body: JSON.stringify(args) });
  const body = await res.json().catch(() => null);
  if (!res.ok) {
    if (body?.message === 'card_limit') throw new Refusal(body.hint, 429);
    throw new Error(`${fn}: ${res.status} ${JSON.stringify(body)?.slice(0, 300)}`);
  }
  return body;
}

async function prices(symbols: string[]): Promise<Record<string, any>> {
  const key = Deno.env.get('SUPABASE_ANON_KEY') || '';
  const groups: string[][] = [];
  for (let i = 0; i < symbols.length; i += BATCH) groups.push(symbols.slice(i, i + BATCH));
  const parts = await Promise.all(groups.map(async (list) => {
    const res = await fetch(`${Deno.env.get('SUPABASE_URL')}/functions/v1/market-data`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: key, ...(key.startsWith('sb_') ? {} : { Authorization: `Bearer ${key}` }) },
      body: JSON.stringify({ action: 'history', symbols: list, range: '5y', interval: '1d' }),
    });
    return res.ok ? (await res.json().catch(() => null))?.series || {} : {};
  }));
  return Object.assign({}, ...parts);
}

const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/New_York' });
const newCode = () => Array.from(crypto.getRandomValues(new Uint8Array(8)), (n) => ALPHABET[n % ALPHABET.length]).join('');

// The figures as of now for the member's own choices. Nothing numeric is taken from the request.
async function current(userId: string, body: any) {
  const facts = await rpc('share_facts', { p_user: userId, p_local: String(body.pid || '').slice(0, 64) });
  if (!facts) throw new Refusal('This portfolio isn’t saved to your account yet.', 404);
  const asOf = today(), bench = String(body.bench || '');
  const series = await prices(symbolsFor(cleanTrades(facts.transactions, asOf), facts.log, bench));
  if (!series.SPY) throw new Refusal('Price history isn’t available right now. Try again in a minute.', 503);
  const ask = {
    v: 1, asOf, portfolio: facts.name, bench,
    ...(body.perf !== false ? { returns: {}, period: String(body.range || '') } : {}),
    ...(body.holdings === 'none' ? {} : { holdings: [], ...(body.holdings === 'all' ? { all: true } : {}) }),
    ...(body.values === true ? { value: 0 } : {}),
  };
  return { facts, snap: check(ask, facts, series, asOf) as any };
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS_HEADERS });
  try {
    const user = await signedInUser(req);
    if (!user) return json({ error: 'Sign in first.' }, 401);
    const body = await req.json().catch(() => ({}));

    if (body.action === 'preview') return json({ snap: (await current(user.id, body)).snap });

    if (body.action === 'card') {
      const { facts, snap } = await current(user.id, body), range = String(body.range || '1Y');
      if (periodOf(range) && !snap.returns?.[range]) throw new Refusal('Your saved trades don’t cover that period yet.', 404);
      const card = cardOf(snap, range, facts, String(body.year || ''));
      return json({ code: await rpc('mint_share_card', { p_user: user.id, p_code: newCode(), p_card: card }), card });
    }

    if (body.action === 'check') {
      const facts = await rpc('share_facts', { p_user: user.id });
      const updates = facts?.updates || [];
      if (!updates.length) return json({ checked: 0 });
      const trades = cleanTrades(facts.transactions, today());
      const benches = [...new Set(updates.map((u: any) => String(u.snapshot.bench || '')))] as string[];
      const series = await prices([...new Set(benches.flatMap((b) => symbolsFor(trades, facts.log, b)))]);
      if (!series.SPY) throw new Refusal('Price history isn’t available right now. Try again in a minute.', 503);
      let done = 0;
      for (const u of updates) {
        const asOf = /^\d{4}-\d{2}-\d{2}$/.test(u.snapshot.asOf || '') && u.snapshot.asOf < today() ? u.snapshot.asOf : today();
        if (await rpc('apply_return_check', { p_user: user.id, p_id: u.id, p_seen: u.seen, p_snapshot: check(u.snapshot, facts, series, asOf) })) done++;
      }
      return json({ checked: done });
    }
    return json({ error: 'Unknown action.' }, 400);
  } catch (err) {
    if (err instanceof Refusal) return json({ error: err.message }, err.status);
    console.error('proof', err instanceof Error ? err.message : err);
    return json({ error: 'Couldn’t check these figures. Try again in a minute.' }, 500);
  }
});
