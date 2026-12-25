// Foo's weekly recap as an email and a phone notification: the same sums and the same words as the recap on the Overview
// (src/app/17f-week.js). The scheduled job works a week out with this (scripts/ci-ingest/lib/recap.mjs) and the weekly-recap
// function writes the email with it. Plain JavaScript, so the tests can hold it against the page's own code.
import { cleanTrades, dailyIndex, closeOn } from './record.mjs';

const DAY = 864e5, r2 = (n) => Math.round(n * 100) / 100;
export const plus = (d, n) => new Date(Date.parse(`${d}T12:00:00Z`) + n * DAY).toISOString().slice(0, 10);
const usable = (s) => Array.isArray(s?.bars) && s.bars.length > 2;

/**
 * One finished week, by its Monday, from a member's trades and daily prices ({ SYM: { bars } }, SPY included). Null when the
 * trades don't cover any of it.
 *   p, b      the member's return and the S&P 500's, in percent
 *   whole     false for a first week, which counts from its first trade (`from`)
 *   days      Monday to Friday, without p and b where there's nothing to say (off: the market was closed)
 *   best      the best holding, when two or more were owned all week
 *   without   holdings left out because nobody has prices for them
 */
export function weekOf(transactions, series, monday) {
  const friday = plus(monday, 4), trades = cleanTrades(transactions, friday), pts = dailyIndex(trades, series, 'S&P 500 (SPY)', friday);
  const base = Math.max(0, pts.findLastIndex(x => x[0] < monday)), end = pts.length - 1;
  if (end <= base || pts[end][0] < monday) return null;
  const rate = (a, b, k) => r2((pts[b][k] / pts[a][k] - 1) * 100), whole = pts[base][0] < monday, open = new Set(series.SPY.bars.map(x => x.date));
  const days = [0, 1, 2, 3, 4].map(n => {
    const d = plus(monday, n), i = pts.findIndex(x => x[0] === d);
    return i > base ? { d, p: rate(i - 1, i, 1), b: rate(i - 1, i, 2) } : { d, ...(open.has(d) ? {} : { off: true }) };
  });
  const by = new Map();
  for (const t of trades) by.has(t.ticker) ? by.get(t.ticker).push(t) : by.set(t.ticker, [t]);
  const held = (list, day) => list.reduce((n, t) => t.date <= day ? n + (t.sell ? -t.shares : t.shares) : n, 0) > 1e-9;
  const moves = [...by].filter(([t, list]) => usable(series[t]) && held(list, pts[base][0]) && held(list, friday))
    .map(([t]) => ({ t, p: r2((closeOn(series[t].bars, pts[end][0]) / closeOn(series[t].bars, pts[base][0]) - 1) * 100) }))
    .filter(x => Number.isFinite(x.p)).sort((a, b) => b.p - a.p);
  return { whole, from: whole ? monday : pts[base][0], p: rate(base, end, 1), b: rate(base, end, 2), days, best: moves.length > 1 ? moves[0] : null,
    without: [...by].filter(([t, list]) => !usable(series[t]) && held(list, friday)).map(([t]) => t) };
}

// Easter Sunday (the anonymous Gregorian rule).
function easter(y) {
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, h = (19 * a + b - Math.floor(b / 4) - Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3) + 15) % 30;
  const l = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - h - c % 4) % 7, n = h + l - 7 * Math.floor((a + 11 * h + 22 * l) / 451) + 114;
  return `${y}-${String(Math.floor(n / 31)).padStart(2, '0')}-${String(n % 31 + 1).padStart(2, '0')}`;
}
/** Fridays the US market takes off: Good Friday, and a holiday with a fixed date on that Friday, or (not New Year's Day) on the Saturday after. */
export function fridayOff(friday) {
  const fixed = ['06-19', '07-04', '12-25'];
  return friday.slice(5) === '01-01' || fixed.includes(friday.slice(5)) || fixed.includes(plus(friday, 1).slice(5)) || friday === plus(easter(Number(friday.slice(0, 4))), -2);
}

// ---- in words ----
export const signPct = (n, d = 1) => { const t = Math.abs(n).toFixed(d); return `${Number(t) === 0 ? '' : n > 0 ? '+' : '−'}${t}%`; };   // no sign on 0.0%
const points = (n) => { const t = Math.abs(n).toFixed(1); return `${t} point${t === '1.0' ? '' : 's'}`; };
const day = (d) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }).replace(' ', '\u00a0');
/** "Dec 14–18" or "Dec 28–Jan 1". */
export const spanOf = (from, to) => `${day(from)}–${from.slice(5, 7) === to.slice(5, 7) ? Number(to.slice(8)) : day(to)}`;
/** How the week reads, and Foo's mood in it. A week behind is told kindly, with the number as it was. */
export function says({ p, b }) {
  const gap = p - b;
  if (Math.abs(p) < .25 && Math.abs(gap) < .25) return { mood: 'quiet', title: 'A quiet week' };
  if (gap >= .05) return { mood: 'ahead', title: `${points(gap)} ahead` };
  return p >= .05 ? { mood: 'up', title: `Up ${p.toFixed(1)}%` } : { mood: 'down', title: `Down ${Math.abs(p).toFixed(1)}%` };
}
/** The same in one line: "Your week: 0.5 points ahead of the S&P 500". */
export function lineOf(week) {
  const { mood, title } = says(week);
  return `Your week: ${mood === 'ahead' ? `${title} of the S&P 500` : `${title[0].toLowerCase()}${title.slice(1)}`}`;
}
