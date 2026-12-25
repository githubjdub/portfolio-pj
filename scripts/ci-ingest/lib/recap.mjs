// Foo's weekly recap for members who turned it on (20270315000000_weekly_recap.sql). From Saturday morning where they are, it works
// out the week with the page's own math, sends the notifications, and has the weekly-recap function send the emails. Runs with every
// scheduled run and stops at once when nobody is due.
import { weekOf, fridayOff, lineOf, signPct, plus } from '../../../supabase/functions/_shared/recap.mjs';
import { pushToMembers } from './push.mjs';

const DAY = 864e5, PAGE = 200;
const symbol = (t) => String(t?.ticker || '').toUpperCase().trim();

/** What the notification says. Percentages only: it can show on a locked screen. */
export const noteOf = (week, monday) => ({ title: lineOf(week), body: `You ${signPct(week.p, 2)}, S&P 500 ${signPct(week.b, 2)}. See how each day went.`, url: '/#/top-holdings?from=recap', tag: `week-${monday}` });

/** Asks the weekly-recap function to send what's waiting: { ready, sent, failed, left, error }, or null when it isn't there. */
export function mailer({ url, key }) {
  return async () => {
    const r = await fetch(`${url.replace(/\/$/, '')}/functions/v1/weekly-recap`, { method: 'POST', headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' }, body: '{"action":"send"}' });
    if (r.status === 404) return null;
    const body = await r.text();
    if (!r.ok) throw new Error(`weekly-recap ${r.status}: ${body.slice(0, 200)}`);
    return JSON.parse(body);
  };
}

/**
 * db: see db.mjs. prices: a loader made with { full: true, range: '1y' }. send: from pushSender(), or null without its keys.
 * mail: from mailer(). Returns { made, waiting, phones, sent, left }.
 */
export async function runRecap({ db, prices: load, send, mail, now = new Date(), log = () => {} }) {
  const total = { made: 0, waiting: 0, phones: 0, sent: 0, left: 0 };
  for (let after = null; ;) {
    const due = await db.rpc('recaps_due', { p_after: after, p_limit: PAGE, p_now: now.toISOString() });
    if (!due.length) break;
    const series = { SPY: await load('SPY') };
    if (!series.SPY) throw new Error('No S&P 500 prices, so the recap waits for the next run.');
    for (const t of new Set(due.flatMap(m => m.transactions.map(symbol)))) if (t) { const s = await load(t); if (s) series[t] = s; }

    const rows = [], notes = new Map();
    for (const m of due) {
      // For a day it waits for a price that didn't arrive. After that the recap goes out with what's there.
      const friday = plus(m.week, 4), closed = fridayOff(friday) || series.SPY.bars.some(b => b.date === friday);
      if ((!closed || m.transactions.some(t => load.failed.has(symbol(t)))) && now - Date.parse(m.due) < DAY) { total.waiting++; continue; }
      const week = weekOf(m.transactions, series, m.week);   // null: the trades don't cover it, so there's nothing to send
      rows.push({ user_id: m.user_id, week: m.week, email: week && m.by_email ? 'waiting' : null, data: week && m.by_email ? { ...week, name: m.name, ...m.facts } : null, phones: week && m.by_push ? 0 : null });
      if (week && m.by_push) notes.set(m.user_id, noteOf(week, m.week));
    }
    // Only what wasn't there yet: a run that overlaps with this one can't send anything twice.
    const made = await db.insertNew('weekly_recaps', rows, 'user_id,week');
    total.made += made.filter(r => r.email || r.phones != null).length;
    const reached = await pushToMembers({ db, send, recap: true, messages: made.filter(r => notes.has(r.user_id)).map(r => ({ user: r.user_id, payload: notes.get(r.user_id) })), ttl: 24 * 3600 });
    for (const r of made) if (reached.get(r.user_id)) { total.phones++; await db.update('weekly_recaps', `user_id=eq.${r.user_id}&week=eq.${r.week}`, { phones: reached.get(r.user_id) }); }
    if (due.length < PAGE) break;
    after = due.at(-1).user_id;
  }

  // The emails, also those an earlier run couldn't get out. This keeps the choice on the site honest, too: it's only there while the sender is ready.
  for (let round = 0; round < 40; round++) {
    const res = await mail();
    if (!res) { await db.upsert('public_config', [{ key: 'recap_email', value: 'off', updated_at: now.toISOString() }], 'key'); await db.rpc('recap_mail', { p_limit: 0 }); break; }   // 0: only clears out what's too old
    total.sent += res.sent || 0; total.left = res.left || 0;
    if (res.error) { log(`::warning::recap: ${res.error}`); total.error = res.error; }
    if (!res.left || !(res.sent || res.failed)) break;
  }
  if (total.made || total.waiting || total.sent || total.left) log(`recap: ${total.made} worked out, ${total.phones} on phones, ${total.sent} emails sent${total.left ? `, ${total.left} emails still waiting` : ''}${total.waiting ? `, ${total.waiting} members wait for a price` : ''}`);
  return total;
}
