// The Returns leaderboard: after each market day, everyone's return for the same days from the same closing prices, worked out
// from what Folio recorded of their holdings (20270303000000_fair_leaderboard.sql). A month closes, and its Coins go out, once
// everyone's result is in up to the month's last close. Runs with every scheduled run and stops at once when nothing is due.
// Syndicates (20270331000000_syndicates.sql) use the same results, plus the quarter so far and what those who show it own.
import { boardResults, mixOf } from '../../../supabase/functions/_shared/record.mjs';

/** Is it a fund, and does that fund borrow to multiply its moves? Null when the price source doesn't say what it is. */
export function kindOf({ type = '', name = '' } = {}) {
  if (!type) return null;
  const fund = /^(ETF|MUTUALFUND|MONEYMARKET)$/i.test(type);
  // "Ultra Short Duration" bond funds are the opposite of a bet, and a plain 1x inverse fund isn't borrowing.
  return { fund, geared: fund && /\b([2-9]|1\.\d+)x\b|\bultrapro\b|\bultrashort\b|\bultra (?!short)|\bleveraged\b/i.test(name) };
}

/** Market days that are over: today counts an hour after the close, when its closing prices are in. */
export function daysSoFar(bars, now = new Date()) {
  const [day, time] = now.toLocaleString('sv-SE', { timeZone: 'America/New_York' }).split(' ');
  return bars.map(b => b.date).filter(d => d < day || (d === day && time >= '17:00'));
}
/** The last market day of a month ('2027-01-01'), or null while a later one could still come. */
export const lastDayOf = (days, month) => days.findLast(d => d.slice(0, 7) === month.slice(0, 7)) || null;

/**
 * db: rpc() and upsert(). prices(range): a loader made with { full: true }. Returns { day, done, waiting, closed }: the close it
 * worked up to, how many members got a result, how many are waiting for a price that didn't arrive, and who gets Coins.
 */
export async function runLeaderboard({ db, prices, now = new Date(), log = () => {} }) {
  const job = await db.rpc('board_job', {}), quarter = !!job.quarter;   // the database knows about syndicates
  let load = prices('1y'), wide = false;
  const spy = await load('SPY');
  if (!spy) throw new Error('No S&P 500 prices, so the leaderboard waits for the next run.');
  const days = daysSoFar(spy.bars, now), today = days.at(-1);

  // Works out every member who still needs a result for one close. `again`: also those who have one from before this run,
  // because some funds publish their closing price hours after the market.
  async function upTo(month, day, again) {
    let done = 0, waiting = 0, after = null;
    for (;;) {
      const members = await db.rpc('board_facts', { p_month: month, p_day: day, p_after: after, p_before: again ? now.toISOString() : null, ...(quarter && !again && { p_all: true }) });
      if (!members.length) break;
      // A record of a year or more needs prices from before that.
      const first = members.map(m => m.log[0]?.[0]).filter(Boolean).sort()[0];
      if (!wide && first && Date.parse(day) - Date.parse(first) > 340 * 864e5) { load = prices('5y'); wide = true; }
      const series = { SPY: await load('SPY') }, kinds = {}, rows = [], mixes = [], late = (held) => Object.keys(held).some(t => load.failed.has(t));
      for (const t of new Set(members.flatMap(m => [...m.log.map(([, held]) => held), m.own?.shares || {}].flatMap(Object.keys)))) {
        const s = await load(t); if (!s) continue;
        series[t] = s; const k = kindOf(s); if (k) kinds[t] = k;
      }
      for (const m of members) {
        const updated_at = new Date().toISOString();
        if (m.own && !late(m.own.shares)) mixes.push({ user_id: m.user_id, portfolio_id: m.own.pf, as_of: day, mix: mixOf(m.own, series, day), updated_at });
        if (m.log.some(([, held]) => late(held)) || (m.own && late(m.own.shares))) waiting++;
        if (m.counts === false || m.log.some(([, held]) => late(held))) continue;
        rows.push(...boardResults(m.log, series, day, kinds, quarter).map(r => ({ user_id: m.user_id, ...r, src: m.broker ? 'broker' : 'live', updated_at })));
        done++;
      }
      for (let i = 0; i < rows.length; i += 500) await db.upsert('board_perf', rows.slice(i, i + 500), 'user_id,period');
      if (mixes.length) await db.upsert('board_mix', mixes, 'user_id');
      if (members.length < 200) break;
      after = members.at(-1).user_id;
    }
    return { done, waiting };
  }

  let closed = null;
  const end = job.close && lastDayOf(days, job.close);
  if (end) {
    const { done, waiting } = await upTo(job.close, end, true);
    // Better a few days late than wrong. After that it closes with what's there.
    if (waiting && now - Date.parse(end) < 5 * 864e5) { log(`leaderboard: ${waiting} members wait for a price, so ${job.close.slice(0, 7)} closes on a later run`); return { day: end, done, waiting, closed }; }
    closed = await db.rpc('board_close', { p_month: job.close });
    log(`leaderboard: ${job.close.slice(0, 7)} is closed, ${closed} member${closed === 1 ? ' gets' : 's get'} Coins`);
  }
  // Until a new month's first close, the old month stays as it ended.
  const month = `${today.slice(0, 7)}-01`, res = month < job.month ? { done: 0, waiting: 0 } : await upTo(month, today, false);
  if (res.done || res.waiting) log(`leaderboard: ${res.done} results up to ${today}${res.waiting ? `, ${res.waiting} waiting for a price` : ''}`);
  return { day: today, ...res, closed };
}
