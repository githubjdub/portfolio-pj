// Works out a portfolio's published figures from its saved trades and real daily prices. Used by the `proof` edge
// function, so what a member shares is Folio's arithmetic, not whatever their browser sent, and by the job that works out
// the Returns leaderboard (scripts/ci-ingest/lib/board.mjs). Plain JavaScript with no imports, so the tests can run it
// against the page's own maths (buildRealPerformance in src/app/05-market.js).
//
// Series come from the market-data function: { SYM: { bars: [{date, close, adjClose, low, high}], splits: [{date, ratio}] } }.
// Trades: { ticker, action: 'Buy' | 'Sell', shares, price, date }. Trades take effect at the close of their date.

export const BENCHMARKS = {
  'S&P 500 (SPY)': [['SPY', 1]],
  'Nasdaq-100 (QQQ)': [['QQQ', 1]],
  '60/40 Balanced': [['SPY', 0.6], ['BND', 0.4]],
};
const DEFAULT_BENCH = 'S&P 500 (SPY)';
const RANGES = ['1M', '3M', 'YTD', '1Y', 'ALL'];
const RANGE_DAYS = { '1M': 30, '3M': 91, '1Y': 365 };
const RISK_FREE = 4;            // percent a year, the page's default
const PRICE_SLACK = 0.03;       // typed prices may miss the day's range by this much (fees, rounding)
const DAY = 864e5;
const r1 = (n) => Math.round(n * 10) / 10, r2 = (n) => Math.round(n * 100) / 100;
const at = (d) => Date.parse(`${d}T12:00:00Z`);
const sym = (t) => String(t || '').toUpperCase().trim();
const usable = (s) => Array.isArray(s?.bars) && s.bars.length > 2;

export function cleanTrades(list, asOf) {
  return (Array.isArray(list) ? list : [])
    .map(t => ({ ticker: sym(t?.ticker), sell: t?.action === 'Sell', shares: Number(t?.shares), price: Number(t?.price), date: String(t?.date || '').slice(0, 10) }))
    .filter(t => t.ticker && t.shares > 0 && /^\d{4}-\d{2}-\d{2}$/.test(t.date) && t.date <= asOf)
    .sort((a, b) => a.date.localeCompare(b.date));
}

/** Every symbol needed to check these trades, benchmark included. */
export function symbolsFor(trades, log, bench) {
  const mix = BENCHMARKS[bench] || BENCHMARKS[DEFAULT_BENCH];
  return [...new Set([...mix.map(m => m[0]), ...trades.map(t => t.ticker), ...(log || []).flatMap(([, held]) => Object.keys(held || {}))])];
}

export function closeOn(bars, date) {
  let lo = 0, hi = bars.length - 1, ans = null;
  while (lo <= hi) { const mid = (lo + hi) >> 1; if (bars[mid].date <= date) { ans = bars[mid].close; lo = mid + 1; } else hi = mid - 1; }
  return ans;
}

/** Time-weighted daily index of the portfolio and its benchmark: [[date, portfolio, benchmark]], both starting at 100. */
export function dailyIndex(trades, series, bench, asOf) {
  const mix = BENCHMARKS[bench] || BENCHMARKS[DEFAULT_BENCH];
  const used = trades.filter(t => usable(series[t.ticker]));
  if (!used.length || mix.some(([s]) => !usable(series[s]))) return [];
  const calendar = series[mix[0][0]].bars.map(b => b.date).filter(d => d >= used[0].date && d <= asOf);
  if (calendar.length < 2) return [];
  const held = {};
  let next = 0;
  return walk(calendar, series, mix, [...new Set(used.map(t => t.ticker))], (day) => {
    while (next < used.length && used[next].date <= day) {
      const t = used[next++];
      held[t.ticker] = Math.max(0, (held[t.ticker] || 0) + (t.sell ? -t.shares : t.shares));
    }
    return held;
  });
}

// Steps through the calendar: each day's return is what was held at the previous close. `each` gets that close's holdings as
// [[symbol, value, price]], with their total and its date.
function walk(calendar, series, mix, tickers, heldAt, sharesOf = (_, n) => n, each = null) {
  const lookup = {}, prev = {};
  [...new Set([...tickers, ...mix.map(m => m[0])])].forEach(s => { if (usable(series[s])) lookup[s] = new Map(series[s].bars.map(b => [b.date, b])); });
  Object.keys(lookup).forEach(s => { prev[s] = lookup[s].get(calendar[0]) || null; });
  let held = heldAt(calendar[0]), port = 100, base = 100;
  const out = [[calendar[0], 100, 100]];
  for (let i = 1; i < calendar.length; i++) {
    const day = calendar[i], parts = [];
    let w = 0, r = 0;
    for (const [s, n] of Object.entries(held)) {
      if (!(n > 1e-9) || !prev[s]) continue;
      const b = lookup[s].get(day), size = sharesOf(s, n) * prev[s].close;
      w += size; parts.push([s, size, prev[s].close]);
      if (b && prev[s].adjClose > 0) r += size * (b.adjClose / prev[s].adjClose - 1);
    }
    each?.(parts, w, calendar[i - 1]);
    if (w > 0) port *= 1 + r / w;
    base *= 1 + mix.reduce((sum, [s, part]) => { const a = prev[s], b = lookup[s].get(day); return sum + (a && b ? part * (b.adjClose / a.adjClose - 1) : 0); }, 0);
    for (const s of Object.keys(lookup)) { const b = lookup[s].get(day); if (b) prev[s] = b; }
    held = heldAt(day);
    out.push([day, port, base]);
  }
  return out;
}

const splitsAfter = (s, date) => (s?.splits || []).filter(x => x.date > date).reduce((f, x) => f * (Number(x.ratio) || 1), 1);

/** Return since Folio first saved this portfolio, from what it held each day as saved. Trade dates play no part. */
export function liveRecord(log, series, bench, asOf) {
  const mix = BENCHMARKS[bench] || BENCHMARKS[DEFAULT_BENCH];
  const rows = (Array.isArray(log) ? log : []).filter(([d, held]) => d && held && typeof held === 'object');
  if (!rows.length || mix.some(([s]) => !usable(series[s]))) return null;
  const calendar = series[mix[0][0]].bars.map(b => b.date).filter(d => d >= rows[0][0] && d <= asOf);
  if (calendar.length < 2) return null;
  let i = -1;
  const step = (day) => { while (i + 1 < rows.length && rows[i + 1][0] <= day) i++; return i < 0 ? {} : rows[i][1]; };
  // Shares were counted before any later split; prices are already adjusted for it.
  const pts = walk(calendar, series, mix, [...new Set(rows.flatMap(([, h]) => Object.keys(h)))], step, (s, n) => n * splitsAfter(series[s], rows[Math.max(0, i)][0]));
  const last = pts[pts.length - 1];
  return { since: calendar[0], days: pts.length - 1, p: r2(last[1] - 100), b: r2(last[2] - 100) };
}

// ---- The Returns leaderboard ----
const yearsBack = (d, n) => { const x = new Date(at(d)); x.setUTCFullYear(x.getUTCFullYear() - n); return x.toISOString().slice(0, 10); };
export const BOARD_SLACK = 5;   // market days a member's record may miss at most (board_why() in the database)
/**
 * A member's return for each leaderboard period up to one market close, from what Folio recorded day by day. Trade dates play
 * no part. kinds: { SYM: { fund, geared } } as the price source describes it; a symbol it doesn't know counts toward no limit.
 * Each row: { period, as_of, ret, since, idle, big, big_in, risky } (see board_perf in 20270303000000_fair_leaderboard.sql).
 * quarter: also the quarter so far, and for every period the S&P 500 over the same days as `bench` (20270331000000_syndicates.sql).
 */
export function boardResults(log, series, asOf, kinds = {}, quarter = false) {
  const rows = (Array.isArray(log) ? log : []).filter(([d, held]) => d && held && typeof held === 'object');
  const cal = usable(series.SPY) ? series.SPY.bars.map(b => b.date).filter(d => d <= asOf) : [], since = rows[0]?.[0] ?? null;
  const tickers = [...new Set(rows.flatMap(([, h]) => Object.keys(h)))];
  // Each period runs from the last close on or before this day.
  const first = String(Math.floor((asOf.slice(5, 7) - 1) / 3) * 3 + 1).padStart(2, '0');
  const bases = { M: `${asOf.slice(0, 7)}-00`, ...(quarter && { Q: `${asOf.slice(0, 5)}${first}-00` }), YTD: `${asOf.slice(0, 4)}-00`, '1Y': yearsBack(asOf, 1), '3Y': yearsBack(asOf, 3) };
  return Object.entries(bases).map(([period, base]) => {
    const none = { period, as_of: asOf, ret: null, since, idle: 9999, big: null, big_in: null, risky: null, ...(quarter && { bench: null }) };
    const a = cal.findLastIndex(d => d <= base), days = cal.slice(a);
    // Not enough on record, so there's nothing to work out.
    if (a < 0 || days.length < 2 || !since || days.filter(d => d < since).length > BOARD_SLACK) return none;
    let i = -1, idle = 0, risky = 0;
    const share = {};
    const heldAt = (day) => { while (i + 1 < rows.length && rows[i + 1][0] <= day) i++; return i < 0 ? {} : rows[i][1]; };
    // Shares were counted before any later split; prices are already adjusted for it.
    const pts = walk(days, series, [['SPY', 1]], tickers, heldAt, (s, n) => n * splitsAfter(series[s], rows[Math.max(0, i)][0]), (parts, w, day) => {
      if (!(w > 0)) { idle++; return; }
      for (const [s, size, price] of parts) {
        const k = kinds[s]; if (!k) continue;
        if (!k.fund) share[s] = (share[s] || 0) + size / w;
        if (k.geared || (!k.fund && price * splitsAfter(series[s], day) < 5)) risky += size / w;
      }
    });
    const held = days.length - 1 - idle; if (!held) return { ...none, idle };
    const [big_in, big] = Object.entries(share).sort((x, y) => y[1] - x[1])[0] || [null, 0], [, mine, market] = pts.at(-1);
    const years = (at(asOf) - at(days[0])) / (365.25 * DAY), rate = (now) => r2(((period === '3Y' ? (now / 100) ** (1 / years) : now / 100) - 1) * 100);
    return { period, as_of: asOf, ret: rate(mine), since, idle, big: r2(big / held * 100), big_in, risky: r2(risky / held * 100), ...(quarter && { bench: rate(market) }) };
  });
}

/** What each holding is of the whole portfolio at one close, for a syndicate: [[symbol, percent], ...], the largest first. A symbol without
 *  a price from the last ten days is left out. */
export function mixOf({ day, shares }, series, asOf) {
  const worth = Object.entries(shares || {}).map(([s, n]) => {
    const b = usable(series[s]) ? series[s].bars.findLast(x => x.date <= asOf) : null;
    return [s, b && at(asOf) - at(b.date) <= 10 * DAY ? n * splitsAfter(series[s], day) * b.close : 0];
  }).filter(([, v]) => v > 0).sort((x, y) => y[1] - x[1]), all = worth.reduce((sum, [, v]) => sum + v, 0);
  return worth.slice(0, 100).map(([s, v]) => [s, Math.round(v / all * 1000) / 10]);
}

// A calendar year ('2026'), a month ('2026-03') or a week by its Monday ('2026-03-02'), as [the evening before it, its last evening].
const isYear = (key) => /^20\d\d$/.test(key);
export function periodOf(key) {
  const [, y, m, d] = /^(20\d\d)(?:-(0[1-9]|1[0-2])(?:-(\d\d))?)?$/.exec(key) || [];
  if (!y) return null;
  if (d) { const t = Date.UTC(y, m - 1, d); return new Date(t).getUTCDay() === 1 && new Date(t).toISOString().startsWith(key) ? [t - 36e5, t - 36e5 + 7 * DAY] : null; }
  return m ? [Date.UTC(y, m - 1, 0, 23), Date.UTC(y, m, 0, 23)] : [Date.UTC(y - 1, 11, 31, 23), Date.UTC(y, 11, 31, 23)];
}
// key: one of RANGES or a period, from the last close before it to the last one in it. A year can start late, on the first
// day there is; a month or a week can't.
function rangeOf(daily, key) {
  if (daily.length < 2) return null;
  const last = daily[daily.length - 1], end = at(last[0]), period = periodOf(key === 'YTD' ? last[0].slice(0, 4) : key);
  const from = period ? period[0] : RANGE_DAYS[key] ? end - RANGE_DAYS[key] * DAY : 0;
  const i = daily.findIndex(x => at(x[0]) > from);
  if (i < 0 || (i === 0 && period && key.length > 4)) return null;
  const slice = daily.slice(Math.max(0, i - 1)).filter(x => !period || at(x[0]) <= period[1]);
  return slice.length > 1 ? slice : null;
}

export function returnsOf(daily, period = '') {
  const out = {};
  for (const k of periodOf(period) ? [...RANGES, period] : RANGES) {
    const s = rangeOf(daily, k);
    if (s) { const a = s[0], b = s[s.length - 1]; out[k] = { p: r2((b[1] / a[1] - 1) * 100), b: r2((b[2] / a[2] - 1) * 100) }; }
  }
  // Three years as a yearly rate, for the Arena.
  const YEAR = 365.25 * DAY, end = daily[daily.length - 1], from = end ? at(end[0]) - 3 * YEAR : 0;
  if (end && at(daily[0][0]) <= from + 7 * DAY) {
    let base = daily[0];
    for (const x of daily) { if (at(x[0]) <= from) base = x; else break; }
    const span = (at(end[0]) - at(base[0])) / YEAR;
    if (span > 0) out['3Y'] = { p: r2(((end[1] / base[1]) ** (1 / span) - 1) * 100), b: r2(((end[2] / base[2]) ** (1 / span) - 1) * 100) };
  }
  return out;
}

/** Chart points small enough to store: daily for four months and for the month or week asked for, weekly before that. */
export function thin(daily, period = '') {
  const n = daily.length - 1;
  if (n < 1) return [];
  const recent = at(daily[n][0]) - 122 * DAY, week = (d) => Math.floor((at(d) / DAY + 3) / 7), keep = new Set(periodOf(period) && period.length > 4 ? rangeOf(daily, period) : null);
  return daily.filter((x, i) => i === 0 || i === n || at(x[0]) >= recent || keep.has(x) || week(x[0]) !== week(daily[i + 1][0])).map(([d, p, b]) => [d, r2(p), r2(b)]);
}

/** The four traits that come from performance, scored like the page does (traits() in src/arena/arena.js). */
export function traitsOf(daily) {
  if (daily.length <= 20) return {};
  const end = at(daily[daily.length - 1][0]);
  const win = daily.filter(x => at(x[0]) >= end - 365 * DAY);
  if (win.length <= 40) return {};
  const band = (v, cuts) => 1 + cuts.filter(c => v >= c).length;
  const first = win[0], last = win[win.length - 1], out = {};
  const ex = (last[1] / first[1] - last[2] / first[2]) * 100;
  out.ret = { l: band(ex, [-10, -2, 2, 10]), b: 3, v: `${ex >= 0 ? '+' : '−'}${Math.abs(ex).toFixed(1)} pts vs S&P` };
  const sharpe = (k) => {
    const r = win.slice(1).map((x, i) => x[k] / win[i][k] - 1), m = r.reduce((s, v) => s + v, 0) / r.length;
    const sd = Math.sqrt(r.reduce((s, v) => s + (v - m) ** 2, 0) / Math.max(1, r.length - 1)) * Math.sqrt(252);
    return sd > 1e-12 ? (m * 252 - RISK_FREE / 100) / sd : null;
  };
  const sp = sharpe(1), sb = sharpe(2);
  if (sp != null) out.risk = { l: band(sp, [0, 0.5, 1, 1.5]), ...(sb == null ? {} : { b: band(sb, [0, 0.5, 1, 1.5]) }), v: `Sharpe ${sp.toFixed(2)}` };
  const drop = (k) => { let peak = 0, worst = 0; for (const x of win) { peak = Math.max(peak, x[k]); worst = Math.min(worst, x[k] / peak - 1); } return worst; };
  const dp = drop(1), fall = Math.abs(dp) / Math.max(0.005, Math.abs(drop(2)));
  out.def = { l: 6 - band(fall, [0.6, 0.85, 1.15, 1.4]), b: 3, v: `Worst drop ${dp < 0 ? '−' : ''}${Math.abs(dp * 100).toFixed(1)}%` };
  const ends = win.filter((x, i) => i === win.length - 1 || win[i + 1][0].slice(0, 7) !== x[0].slice(0, 7));
  const months = ends.slice(1).map((x, i) => x[1] / ends[i][1] - x[2] / ends[i][2]);
  if (months.length >= 3) {
    const w = months.filter(x => x > 0).length;
    out.con = { l: band(w / months.length, [0.3, 0.45, 0.6, 0.75]), b: 3, v: `Beat the S&P in ${w} of ${months.length} months` };
  }
  return out;
}

// Lowest and highest the stock traded within three days of a date (a typed date may be the settlement date),
// in both today's shares and the shares of that time.
function traded(s, date) {
  if (!usable(s)) return null;
  const near = s.bars.filter(b => Math.abs(at(b.date) - at(date)) <= 3.5 * DAY);
  if (!near.length) return null;
  const f = splitsAfter(s, date), lo = Math.min(...near.map(b => b.low ?? b.close)), hi = Math.max(...near.map(b => b.high ?? b.close));
  return { min: Math.min(lo, lo * f), max: Math.max(hi, hi * f) };
}

/** What was held on asOf, and the range of cost each holding could honestly have. */
export function positionsOf(trades, series, asOf) {
  const by = new Map();
  let odd = 0;
  for (const t of trades) {
    const p = by.get(t.ticker) || by.set(t.ticker, { t: t.ticker, n: 0, lo: Infinity, hi: 0 }).get(t.ticker);
    const day = traded(series[t.ticker], t.date);
    // Only prices that flatter the result count: bought below, or sold above, anything the stock traded at.
    if (day && t.price > 0 && (t.sell ? t.price > day.max * (1 + PRICE_SLACK) : t.price < day.min * (1 - PRICE_SLACK))) odd++;
    if (t.sell) { p.n = Math.max(0, p.n - t.shares); if (p.n < 1e-6) by.delete(t.ticker); continue; }
    p.n += t.shares;
    const paid = Math.max(t.price > 0 ? t.price : 0, day ? day.min * (1 - PRICE_SLACK) : 0);
    p.lo = Math.min(p.lo, paid); p.hi = Math.max(p.hi, paid);
  }
  const open = [...by.values()].filter(p => p.n > 1e-6).map(p => ({ ...p, px: usable(series[p.t]) ? closeOn(series[p.t].bars, asOf) : null }));
  const miss = open.filter(p => !(p.px > 0)).map(p => p.t);
  const total = open.reduce((s, p) => s + (p.px > 0 ? p.n * p.px : 0), 0);
  open.forEach(p => { p.value = p.px > 0 ? p.n * p.px : 0; p.w = total > 0 ? p.value / total * 100 : 0; });
  return { open: open.sort((a, b) => b.value - a.value), miss, total, odd };
}

const SIZES = [1e4, 2.5e4, 5e4, 1e5, 2.5e5, 5e5, 1e6, 2.5e6, 5e6, 1e7];
const sizeK = (v) => v >= 1e6 ? `$${v / 1e6}M` : `$${v / 1e3}K`;
export function sizeRange(v) {
  if (!(v > 0)) return null;
  const i = SIZES.findIndex(x => v < x);
  return i === 0 ? `Under ${sizeK(SIZES[0])}` : i < 0 ? `${sizeK(SIZES[SIZES.length - 1])}+` : `${sizeK(SIZES[i - 1])}–${sizeK(SIZES[i])}`;
}

/**
 * The checked version of a snapshot. `snap` is what the page published (or, for a card, just the choices): its
 * settings, sector names and per-holding returns are kept where they're possible, every other figure is replaced.
 */
export function check(snap, facts, series, asOf, now = new Date().toISOString()) {
  const bench = BENCHMARKS[snap.bench] ? snap.bench : DEFAULT_BENCH;
  const trades = cleanTrades(facts.transactions, asOf);
  const daily = dailyIndex(trades, series, bench, asOf);
  const pos = positionsOf(trades, series, asOf);
  const hidden = new Set((facts.hidden || []).map(sym));
  const out = { ...snap, positions: pos.open.length };
  delete out.unchecked; delete out.period;

  if (snap.returns || snap.series || Number.isFinite(snap.total)) {
    ['returns', 'series', 'total', 'bench'].forEach(k => delete out[k]);
    if (daily.length > 2) {
      out.bench = bench; out.returns = returnsOf(daily, snap.period); out.series = thin(daily, snap.period);
      out.total = out.returns.ALL?.p ?? null;
      if (out.total == null) delete out.total;
    }
    const traits = traitsOf(daily), keep = (o) => Object.fromEntries(Object.entries(o || {}).filter(([k]) => k === 'inc' || k === 'div'));
    if (snap.traits) out.traits = { ...keep(snap.traits), ...traits };
    if (snap.radar) out.radar = { ...keep(snap.radar), ...Object.fromEntries(Object.entries(traits).map(([k, x]) => [k, x.l])) };
  }

  const said = new Map((snap.holdings || []).map(h => [sym(h.t), h]));
  const possible = (p, r) => p.px > 0 && r <= (p.lo > 0 ? (p.px / p.lo - 1) * 100 + 1 : Infinity) && r >= (p.hi > 0 ? (p.px / p.hi - 1) * 100 - 1 : -Infinity);
  if (Array.isArray(snap.holdings)) {
    const max = snap.holdings.length > 5 || snap.all ? 50 : 5;
    out.holdings = pos.open.filter(p => p.px > 0 && !hidden.has(p.t)).slice(0, max).map(p => {
      const h = said.get(p.t) || {};
      return { t: p.t, w: r1(p.w), ...(Number.isFinite(h.r) && possible(p, h.r) ? { r: h.r } : {}), ...(h.s ? { s: h.s } : {}), ...('value' in snap ? { v: Math.round(p.value) } : {}) };
    });
  }
  delete out.all;
  if ('value' in snap) {
    out.value = Math.round(pos.total);
    const lo = pos.open.reduce((s, p) => s + p.value - p.n * p.hi, 0), hi = pos.open.reduce((s, p) => s + p.value - p.n * p.lo, 0), slack = pos.total * 0.01;
    if (!(Number.isFinite(snap.gain) && snap.gain >= lo - slack && snap.gain <= hi + slack)) delete out.gain;
  }
  if (snap.size) out.size = sizeRange(pos.total);
  if (!out.size) delete out.size;

  // Performance stays private when the member doesn't share it.
  const live = out.returns ? liveRecord(facts.log, series, bench, asOf) : null;
  out.checked = {
    at: now, src: facts.broker ? 'broker' : 'typed',
    ...(pos.odd ? { odd: pos.odd } : {}), ...(pos.miss.length ? { miss: pos.miss.length } : {}),
    ...(Number(facts.edits_90) ? { edits: Number(facts.edits_90) } : {}),
    ...(live ? { live } : {}),
  };
  return out;
}

/** What a shared card stores: only the range and details the image shows. year: set when it's that year's card. */
export function cardOf(snap, range, facts, year = '') {
  const key = snap.returns?.[range] ? range : snap.returns?.ALL ? 'ALL' : null;
  const daily = (snap.series || []);
  const pts = key ? rangeOf(daily, key) || [] : [], y = isYear(key) || (periodOf(key) && key.slice(0, 4) === String(year)) ? key.slice(0, 4) : '';
  const { portfolio, asOf, positions, bench, holdings, value, gain, checked } = snap, named = y ? { portfolio: `${y} in Folio`, year: y } : { portfolio, positions };
  return {
    who: facts.username ? `@${facts.username}` : String(facts.display_name || ''),
    range: key || range,
    snap: JSON.parse(JSON.stringify({ ...named, asOf, bench, ...(key ? { returns: { [key]: snap.returns[key] }, series: pts } : {}),
      ...(holdings ? { holdings: holdings.slice(0, 4).map(({ t, w }) => ({ t, w })) } : {}), value, gain, checked })),
  };
}
