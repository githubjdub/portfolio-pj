// Daily closing prices for the Arena estimates. Tries Yahoo's chart API directly, then Folio's own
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

export function priceLoader({ supabaseUrl, key, log = () => {} } = {}) {
  const cache = new Map();
  let last = 0, yahooBlocked = 0;
  async function yahoo(sym) {
    const wait = last + 250 - Date.now(); if (wait > 0) await sleep(wait);
    last = Date.now();
    const r = await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(yahooSymbol(sym))}?range=2y&interval=1d`, { headers: { 'User-Agent': 'Mozilla/5.0 (compatible; FolioAnalyzer/1.0)' } });
    if (r.status === 404) return [];
    if (!r.ok) throw new Error(`Yahoo ${r.status}`);
    return parseChart(await r.json());
  }
  async function edge(sym) {
    if (!supabaseUrl) return [];
    const r = await fetch(`${supabaseUrl.replace(/\/$/, '')}/functions/v1/market-data?action=history&symbols=${encodeURIComponent(sym)}&range=2y&interval=1d`, { headers: { Authorization: `Bearer ${key}`, apikey: key } });
    if (!r.ok) return [];
    const bars = (await r.json())?.series?.[sym]?.bars || [];
    return bars.filter(b => b.close > 0).map(b => ({ date: b.date, close: b.close }));
  }
  /** Map of date to close for one ticker, or null when no prices are found. */
  return async function get(sym) {
    sym = String(sym || '').toUpperCase();
    if (cache.has(sym)) return cache.get(sym);
    let bars = [];
    if (yahooBlocked < 5) {
      try { bars = await yahoo(sym); yahooBlocked = 0; } catch (e) { yahooBlocked++; if (yahooBlocked === 5) log('prices: Yahoo is refusing requests, using the edge function'); }
    }
    if (!bars.length) { try { bars = await edge(sym); } catch { bars = []; } }
    const series = bars.length > 20 ? bars : null;
    cache.set(sym, series);
    return series;
  };
}

/** Close on or before a date (prices skip weekends and holidays). Expects bars sorted by date. */
export function closeOn(bars, date) {
  if (!bars?.length || date < bars[0].date) return null;
  let lo = 0, hi = bars.length - 1;
  while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (bars[mid].date <= date) lo = mid; else hi = mid - 1; }
  return bars[lo].close;
}
