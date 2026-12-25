// Works out the figures on members' profiles that nobody has checked yet, from their saved trades and real closing prices.
// The site asks for this whenever a member opens it (supabase/functions/proof); this does the same for everyone else, so the
// leaderboard, the first page and the label on a profile never wait for a visit. Same arithmetic, same way of saving.
// Runs with every scheduled run and stops at once when nothing is due (returns_due() in 20270318000000_first_page.sql).
import { check, cleanTrades, symbolsFor } from '../../../supabase/functions/_shared/record.mjs';

const nyDay = (now) => now.toLocaleDateString('en-CA', { timeZone: 'America/New_York' });

/**
 * db: rpc(). load: a price loader made with { full: true, range: '5y' }. Returns { done, waiting, failed }: members whose
 * figures are settled, members waiting for a price that didn't arrive, and members whose data couldn't be worked out.
 */
export async function checkReturns({ db, load, now = new Date(), log = () => {} }) {
  const today = nyDay(now), out = { done: 0, waiting: 0, failed: 0 };
  for (let after = null; ;) {
    const due = await db.rpc('returns_due', { p_after: after });
    if (!due.length) break;
    const spy = await load('SPY');
    if (!spy) throw new Error('No S&P 500 prices, so checking returns waits for the next run.');
    for (const { user_id } of due) {
      try {
        const facts = await db.rpc('share_facts', { p_user: user_id }), updates = facts?.updates || [];
        const trades = cleanTrades(facts?.transactions, today), series = {};
        const needed = [...new Set(updates.flatMap(u => symbolsFor(trades, facts.log, String(u.snapshot.bench || ''))))];
        for (const s of needed) { const got = await load(s); if (got) series[s] = got; }
        // A symbol nobody knows is left out and counted; one that got no answer this time may well answer on the next run.
        if (needed.some(s => load.failed.has(s))) { out.waiting++; continue; }
        for (const u of updates) {
          const asOf = /^\d{4}-\d{2}-\d{2}$/.test(u.snapshot.asOf || '') && u.snapshot.asOf < today ? u.snapshot.asOf : today;
          await db.rpc('apply_return_check', { p_user: user_id, p_id: u.id, p_seen: u.seen, p_snapshot: check(u.snapshot, facts, series, asOf, now.toISOString()) });
        }
        out.done++;
      } catch (e) {
        if (/PGRST202| 404 /.test(e.message)) throw e;   // the database update hasn't run yet
        out.failed++;
        log(`returns: one member's figures weren't checked (${e.message.split('{')[0].trim().slice(0, 80)})`);   // the log is public: never who, nor what the database quotes back
      }
    }
    if (due.length < 200) break;
    after = due.at(-1).user_id;
  }
  if (out.done || out.waiting || out.failed) log(`returns: checked ${out.done}${out.waiting ? `, ${out.waiting} waiting for a price` : ''}${out.failed ? `, ${out.failed} not worked out` : ''}`);
  return out;
}
