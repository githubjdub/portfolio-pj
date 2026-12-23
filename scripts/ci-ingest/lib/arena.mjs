// Return estimates for the Arena. Both engines work on a shared trading calendar with prices
// aligned to it, and give a central estimate plus a low/high range for each period.
// 3Y is reported per year (CAGR); the shorter periods are plain returns.
export const PERIODS = ['3M', 'YTD', '1Y', '3Y'];

/** First day of a period ending on asOf (YYYY-MM-DD). YTD starts from the last close of the prior year. */
export function periodStart(asOf, period) {
  const d = new Date(`${asOf}T12:00:00Z`);
  if (period === 'YTD') return `${d.getUTCFullYear() - 1}-12-31`;
  if (period === '3M') d.setUTCMonth(d.getUTCMonth() - 3); else d.setUTCFullYear(d.getUTCFullYear() - (period === '3Y' ? 3 : 1));
  return d.toISOString().slice(0, 10);
}

/** A period's total return (percent) as reported: 3Y becomes a yearly rate (CAGR). */
export function asReported(period, pct, from, to) {
  if (period !== '3Y') return pct;
  const yrs = (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / (365.25 * 864e5);
  return yrs > 0 && pct > -100 ? (Math.pow(1 + pct / 100, 1 / yrs) - 1) * 100 : pct;
}

/** Index of the last calendar day on or before a date (-1 if none). */
export function idxOnOrBefore(cal, date) {
  let lo = 0, hi = cal.length - 1, ans = -1;
  while (lo <= hi) { const m = (lo + hi) >> 1; if (cal[m] <= date) { ans = m; lo = m + 1; } else hi = m - 1; }
  return ans;
}
const idxOnOrAfter = (cal, date) => { const i = idxOnOrBefore(cal, date); return i >= 0 && cal[i] === date ? i : i + 1; };

/** Closes aligned to the calendar, carried forward over gaps; NaN before the first price. */
export function align(cal, bars) {
  const out = new Float64Array(cal.length).fill(NaN);
  if (!bars?.length) return out;
  let j = 0, last = NaN;
  for (let t = 0; t < cal.length; t++) {
    while (j < bars.length && bars[j].date <= cal[t]) last = bars[j++].close;
    out[t] = last;
  }
  return out;
}

export function rng(seed) { // mulberry32: same inputs, same estimates
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
export const hashSeed = (s) => [...String(s)].reduce((h, c) => (Math.imul(h, 31) + c.charCodeAt(0)) >>> 0, 7);
// The running month and the three before it, for rivals: from the last close of the month before to the month's last close so far.
export const MONTHS = 4;
export function monthSpans(cal, count = MONTHS) {
  const asOf = cal[cal.length - 1], y = Number(asOf.slice(0, 4)), mo = Number(asOf.slice(5, 7)) - 1, day = (...a) => new Date(Date.UTC(...a)).toISOString().slice(0, 10);
  return Array.from({ length: count }, (_, i) => mo - (count - 1 - i)).map(k => ({ m: day(y, k, 1).slice(0, 7), a: idxOnOrBefore(cal, day(y, k, 0)), b: idxOnOrBefore(cal, day(y, k + 1, 0)) }))
    .filter(s => s.a >= 0 && s.b > s.a);
}
const spanPct = (index, s) => (index[s.b] / index[s.a] - 1) * 100;

const quantile = (sorted, q) => { if (!sorted.length) return NaN; const p = (sorted.length - 1) * q, lo = Math.floor(p), hi = Math.ceil(p); return sorted[lo] + (sorted[hi] - sorted[lo]) * (p - lo); };
const r2 = (x) => Math.round(x * 100) / 100;

/**
 * One "copycat" run of a member's trades: buy the reported dollar amount at that day's close, sell on
 * sales (all of it for a full sale). Returns a daily time-weighted index and whether money was invested.
 * trades: [{ ticker, type, t (calendar index), amount }], px: ticker -> aligned closes.
 */
export function copycat(trades, px, n) {
  const held = new Map();
  const index = new Float64Array(n), invested = new Uint8Array(n);
  const byDay = new Map();
  for (const tr of trades) (byDay.get(tr.t) || byDay.set(tr.t, []).get(tr.t)).push(tr);
  let prevV = 0, idx = 1;
  for (let t = 0; t < n; t++) {
    // Value of yesterday's holdings at today's prices, before today's trades.
    let v = 0;
    for (const [tk, sh] of held) { const p = px.get(tk)[t]; if (p > 0) v += sh * p; }
    if (prevV > 0) { idx *= v / prevV; invested[t] = 1; }
    for (const tr of byDay.get(t) || []) {
      const p = px.get(tr.ticker)?.[t];
      if (!(p > 0)) continue;
      const have = held.get(tr.ticker) || 0;
      if (tr.type === 'purchase') held.set(tr.ticker, have + tr.amount / p);
      else if (have > 0) {
        const left = tr.type === 'sale' ? 0 : Math.max(0, have - tr.amount / p);
        if (left > 1e-9) held.set(tr.ticker, left); else held.delete(tr.ticker);
      }
    }
    prevV = 0;
    for (const [tk, sh] of held) { const p = px.get(tk)[t]; if (p > 0) prevV += sh * p; }
    index[t] = idx;
  }
  return { index, invested };
}

/**
 * A member's estimated returns. trades: [{ ticker, type, trade_date, amount_min, amount_max }].
 * Runs the copycat `sims` times with each amount drawn from its reported range; reports the median
 * and the 10th to 90th percentile. Periods without enough invested days are left out.
 */
export function congressEstimate(trades, prices, cal, { sims = 40, seed = 1, minInvested = 0.5 } = {}) {
  const n = cal.length, asOf = cal[n - 1];
  const px = new Map();
  const usable = [];
  let total = 0, priced = 0;
  for (const tr of trades) {
    if (!tr.ticker || !['purchase', 'sale', 'sale_partial'].includes(tr.type) || !tr.trade_date) continue;
    const lo = Number(tr.amount_min) || 0; if (!(lo > 0)) continue;
    const hi = Number(tr.amount_max) > lo ? Number(tr.amount_max) : lo * 2;
    total += (lo + hi) / 2;
    if (!px.has(tr.ticker)) px.set(tr.ticker, prices.get(tr.ticker) ? align(cal, prices.get(tr.ticker)) : null);
    const t = idxOnOrAfter(cal, tr.trade_date);
    if (!px.get(tr.ticker) || t >= n || !(px.get(tr.ticker)[t] > 0)) continue;
    priced += (lo + hi) / 2;
    usable.push({ ticker: tr.ticker, type: tr.type, t, lo, hi });
  }
  for (const [k, v] of px) if (!v) px.delete(k);
  const coverage = total ? priced / total : 0;
  if (usable.length < 3 || coverage < 0.6) return null;
  const draw = rng(seed);
  const runs = [];
  for (let s = 0; s < sims; s++) runs.push(copycat(usable.map(u => ({ ...u, amount: u.lo + (u.hi - u.lo) * draw() })), px, n));
  const out = {};
  for (const period of PERIODS) {
    const a = idxOnOrBefore(cal, periodStart(asOf, period));
    if (a < 0 || a >= n - 1) continue;
    let inv = 0; for (let t = a + 1; t < n; t++) inv += runs[0].invested[t];
    if (inv / (n - 1 - a) < minInvested) continue;
    const rets = runs.map(r => asReported(period, (r.index[n - 1] / r.index[a] - 1) * 100, cal[a], asOf)).sort((x, y) => x - y);
    out[period] = { est: r2(quantile(rets, 0.5)), low: r2(quantile(rets, 0.1)), high: r2(quantile(rets, 0.9)) };
  }
  const months = monthSpans(cal).filter(s => { let inv = 0; for (let t = s.a + 1; t <= s.b; t++) inv += runs[0].invested[t]; return inv / (s.b - s.a) >= minInvested; }).map(s => {
    const rets = runs.map(r => spanPct(r.index, s)).sort((x, y) => x - y);
    return { m: s.m, to: cal[s.b], est: r2(quantile(rets, 0.5)), low: r2(quantile(rets, 0.1)), high: r2(quantile(rets, 0.9)) };
  });
  return { periods: out, months, trades: usable.length, coverage: r2(coverage * 100) };
}

/**
 * A fund's daily index from its 13F snapshots, rebalancing to each filing's weights on `on`
 * ('period' = the quarter-end the filing reports, 'filed' = the day it became public).
 * filings: [{ period, filed, weights: Map(ticker -> weight) }]. Unpriced weight is held as cash.
 */
export function fundIndex(filings, px, cal, on) {
  const n = cal.length, index = new Float64Array(n).fill(NaN);
  const events = filings.map(f => ({ t: idxOnOrAfter(cal, f[on]), w: f.weights })).filter(e => e.t < n).sort((a, b) => a.t - b.t);
  if (!events.length) return index;
  let k = 0, base = NaN, start = null, w = null;
  for (let t = events[0].t; t < n; t++) {
    if (k < events.length && events[k].t === t) {
      // Value the old book at today's prices, then rebalance into the new weights.
      const cur = w ? value(w, start, t) : 1;
      base = Number.isNaN(base) ? 1 : base * cur;
      while (k < events.length && events[k].t === t) w = events[k++].w;
      start = t;
      index[t] = base;
      continue;
    }
    index[t] = base * value(w, start, t);
  }
  return index;
  function value(weights, s, t) {
    let v = 0;
    for (const [tk, wt] of weights) { const p = px.get(tk); const a = p?.[s], b = p?.[t]; v += a > 0 && b > 0 ? wt * b / a : wt; }
    return v;
  }
}

// Both of a fund's daily indexes: rebalanced at quarter-end, and on the filing date.
function fundLines(filings, prices, cal) {
  const px = new Map();
  for (const f of filings) for (const tk of f.weights.keys()) if (!px.has(tk) && prices.get(tk)) px.set(tk, align(cal, prices.get(tk)));
  return [fundIndex(filings, px, cal, 'period'), fundIndex(filings, px, cal, 'filed')];
}

/** A fund's estimate for each recent month, the same two ways. */
export function fundMonths(filings, prices, cal) {
  const [a, b] = fundLines(filings, prices, cal);
  return monthSpans(cal).map(s => ({ s, r: [spanPct(a, s), spanPct(b, s)] })).filter(x => x.r.every(Number.isFinite))
    .map(({ s, r }) => ({ m: s.m, to: cal[s.b], est: r2((r[0] + r[1]) / 2), low: r2(Math.min(...r)), high: r2(Math.max(...r)) }));
}

/** A fund's estimated returns: between rebalancing at quarter-end and on the filing date. */
export function fundEstimate(filings, prices, cal) {
  const n = cal.length, asOf = cal[n - 1];
  const [a, b] = fundLines(filings, prices, cal);
  const out = {};
  for (const period of PERIODS) {
    const s = idxOnOrBefore(cal, periodStart(asOf, period));
    if (s < 0) continue;
    const ra = asReported(period, (a[n - 1] / a[s] - 1) * 100, cal[s], asOf), rb = asReported(period, (b[n - 1] / b[s] - 1) * 100, cal[s], asOf);
    if (!Number.isFinite(ra) || !Number.isFinite(rb)) continue;
    out[period] = { est: r2((ra + rb) / 2), low: r2(Math.min(ra, rb)), high: r2(Math.max(ra, rb)) };
  }
  return out;
}

/** Weights from a filing's holdings: largest positions first, up to `max`, only those with a ticker and prices. */
export function weightsFrom(holdings, tickerOf, hasPrice, max = 60) {
  const top = holdings.slice(0, max);
  const total = holdings.reduce((s, h) => s + h.value, 0);
  const use = top.map(h => ({ ...h, ticker: tickerOf(h.cusip) })).filter(h => h.ticker && hasPrice(h.ticker));
  const sum = use.reduce((s, h) => s + h.value, 0);
  const weights = new Map();
  for (const h of use) weights.set(h.ticker, (weights.get(h.ticker) || 0) + h.value / sum);
  return { weights, coverage: total ? sum / total : 0, positions: holdings.length };
}
