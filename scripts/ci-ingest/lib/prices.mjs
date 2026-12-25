// Daily closing prices for the Arena estimates and the leaderboard. Tries Yahoo's chart API directly, then Folio's own
// market-data edge function (same source, different network), and caches per run.
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

export const yahooSymbol = (t) => String(t || '').toUpperCase().replace(/\./g, '-');

/** Yahoo chart JSON to [{date, close}] (split-adjusted closes, as Yahoo returns them). */
export function parseChart(json) {
  const r = json?.chart?.result?.[0];
  const ts = r?.timestamp || [], close = r?.indicators?.quote?.[0]?.close || [];
  const out = [];
  for (let i = 0; i < ts.length; i++) if (Number.isFinite(close[i]) && close[i] > 0) out.push({ date: new Date(ts[i] * 1000).toISOString().slice(0, 10), close: close[i] });
  return out;
}

/** The same with dividends counted in (adjClose), each day's low and high, splits, and what kind of thing it is: { bars, splits, type, name }. */
export function parseSeries(json) {
  const r = json?.chart?.result?.[0], adj = r?.indicators?.adjclose?.[0]?.adjclose || [], q = r?.indicators?.quote?.[0] || {};
  const day = (t) => new Date(t * 1000).toISOString().slice(0, 10), or = (v, close) => v > 0 ? v : close;
  const bars = (r?.timestamp || []).map((t, i) => { const c = q.close?.[i]; return { date: day(t), close: c, adjClose: or(adj[i], c), low: or(q.low?.[i], c), high: or(q.high?.[i], c) }; }).filter(b => Number.isFinite(b.close) && b.close > 0);
  const splits = Object.values(r?.events?.splits || {}).filter(x => x.date && x.numerator > 0 && x.denominator > 0).map(x => ({ date: day(x.date), ratio: x.numerator / x.denominator }));
  return { bars, splits, type: r?.meta?.instrumentType || '', name: r?.meta?.longName || r?.meta?.shortName || '' };
}

/**
 * full: get() gives what parseSeries() does. range: how far back. get.failed holds symbols that got no answer at all, as
 * opposed to symbols nobody knows.
 */
export function priceLoader({ supabaseUrl, key, log = () => {}, full = false, range = '5y' } = {}) {
  const cache = new Map(), failed = new Set();
  let last = 0, yahooBlocked = 0;
  async function yahoo(sym) {
    const wait = last + 250 - Date.now(); if (wait > 0) await sleep(wait);
    last = Date.now();
    const r = await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(yahooSymbol(sym))}?range=${range}&interval=1d${full ? '&events=div,splits' : ''}`, { headers: { 'User-Agent': 'Mozilla/5.0 (compatible; FolioAnalyzer/1.0)' } });
    if (r.status === 404) return none;
    if (!r.ok) throw new Error(`Yahoo ${r.status}`);
    const json = await r.json();
    return full ? parseSeries(json) : { bars: parseChart(json) };
  }
  async function edge(sym) {
    if (!supabaseUrl) return none;
    const r = await fetch(`${supabaseUrl.replace(/\/$/, '')}/functions/v1/market-data?action=history&symbols=${encodeURIComponent(sym)}&range=${range}&interval=1d`, { headers: { Authorization: `Bearer ${key}`, apikey: key } });
    if (!r.ok) throw new Error(`market-data ${r.status}`);
    const s = (await r.json())?.series?.[sym], bars = (s?.bars || []).filter(b => b.close > 0);
    return full ? { bars: bars.map(b => ({ date: b.date, close: b.close, adjClose: b.adjClose > 0 ? b.adjClose : b.close, low: b.low > 0 ? b.low : b.close, high: b.high > 0 ? b.high : b.close })), splits: s?.splits || [], type: '', name: '' }
      : { bars: bars.map(b => ({ date: b.date, close: b.close })) };
  }
  const none = { bars: [] }, enough = full ? 2 : 20;   // the leaderboard also counts a stock that has just started trading
  /** One ticker's daily closes, oldest first, or null when no prices are found. */
  async function get(sym) {
    sym = String(sym || '').toUpperCase();
    if (cache.has(sym)) return cache.get(sym);
    let got = none, asked = false;
    if (yahooBlocked < 5) {
      try { got = await yahoo(sym); yahooBlocked = 0; asked = true; } catch (e) { yahooBlocked++; if (yahooBlocked === 5) log('prices: Yahoo is refusing requests, using the edge function'); }
    }
    if (!got.bars.length) { try { got = await edge(sym); asked = true; } catch { got = none; } }
    if (!asked) failed.add(sym);
    const series = got.bars.length > enough ? (full ? got : got.bars) : null;
    cache.set(sym, series);
    return series;
  }
  return Object.assign(get, { failed });
}

/** Close on or before a date (prices skip weekends and holidays). Expects bars sorted by date. */
export function closeOn(bars, date) {
  if (!bars?.length || date < bars[0].date) return null;
  let lo = 0, hi = bars.length - 1;
  while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (bars[mid].date <= date) lo = mid; else hi = mid - 1; }
  return bars[lo].close;
}
