// Supabase Edge Function: market-data
// Deploy with: supabase functions deploy market-data --no-verify-jwt
// Optional secret: supabase secrets set FINNHUB_API_KEY=your_key

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, apikey, x-client-info, x-finnhub-key'
};

const DEFAULT_HEADERS: Record<string, string> = {
  'User-Agent': 'Mozilla/5.0 (compatible; FolioAnalyzer/1.1; +https://folioanalyzer.com)',
  'Accept': 'application/json, text/plain, */*'
};

const CACHE_TTL_MS = {
  quote: 30_000,
  history: 900_000,
  meta: 86_400_000,
  search: 600_000,
  treasury: 21_600_000
};

const VALID_RANGES = new Set(['1d', '5d', '1mo', '3mo', '6mo', '1y', '2y', '5y', '10y', 'ytd', 'max']);
const VALID_INTERVALS = new Set(['1d', '5d', '1wk', '1mo', '3mo']);

const SECTOR_ALIASES: Record<string, string> = {
  'financial services': 'Financial',
  'financials': 'Financial',
  'technology': 'Technology',
  'information technology': 'Technology',
  'communication services': 'Communication Services',
  'telecommunications': 'Communication Services',
  'real estate': 'Real Estate',
  'basic materials': 'Basic Materials',
  'materials': 'Basic Materials',
  'industrials': 'Industrials',
  'healthcare': 'Healthcare',
  'health care': 'Healthcare',
  'consumer defensive': 'Consumer Defensive',
  'consumer staples': 'Consumer Defensive',
  'consumer cyclical': 'Consumer Cyclical',
  'consumer discretionary': 'Consumer Cyclical',
  'energy': 'Energy',
  'utilities': 'Utilities',
  'etf': 'Funds / ETFs',
  'mutualfund': 'Funds / ETFs'
};

const cache = new Map<string, { value: unknown; expiresAt: number }>();
const inflight = new Map<string, Promise<unknown>>();

function normalizeSector(rawSector: string | null | undefined, quoteType = ''): string | null {
  if (quoteType && ['ETF', 'MUTUALFUND'].includes(quoteType.toUpperCase())) {
    return 'Funds / ETFs';
  }
  if (!rawSector) return null;
  const key = rawSector.trim().toLowerCase();
  return SECTOR_ALIASES[key] ?? rawSector.trim();
}

function normalizeSymbol(raw: unknown): string {
  return String(raw ?? '').trim().toUpperCase().replace(/[^A-Z0-9.\-^=]/g, '');
}

function toYahooSymbol(symbol: string): string {
  return /^[A-Z]{1,5}\.[A-Z]$/.test(symbol) ? symbol.replace('.', '-') : symbol;
}

function toStooqSymbol(symbol: string): string | null {
  if (symbol.startsWith('^') || symbol.includes('-USD')) return null;
  const clean = symbol.toLowerCase().replace('.', '-');
  return clean.includes('.') ? clean : `${clean}.us`;
}

async function coalesce<T>(key: string, ttlMs: number, loader: () => Promise<T>): Promise<T> {
  const existing = cache.get(key);
  if (existing && Date.now() <= existing.expiresAt) {
    return existing.value as T;
  }
  cache.delete(key);
  if (inflight.has(key)) return inflight.get(key) as Promise<T>;

  const p = (async () => {
    try {
      const val = await loader();
      if (val !== null && val !== undefined) {
        if (cache.size > 1000) {
          const oldest = cache.keys().next().value;
          if (oldest) cache.delete(oldest);
        }
        cache.set(key, { value: val, expiresAt: Date.now() + ttlMs });
      }
      return val;
    } finally {
      inflight.delete(key);
    }
  })();
  inflight.set(key, p);
  return p;
}

async function fetchJson(url: string, timeoutMs = 8000): Promise<any> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const resp = await fetch(url, { headers: DEFAULT_HEADERS, signal: controller.signal });
    if (!resp.ok) throw new Error(`HTTP ${resp.status} from ${url}`);
    return await resp.json();
  } finally {
    clearTimeout(timer);
  }
}

async function fetchText(url: string, timeoutMs = 8000): Promise<string> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const resp = await fetch(url, { headers: DEFAULT_HEADERS, signal: controller.signal });
    if (!resp.ok) throw new Error(`HTTP ${resp.status} from ${url}`);
    return await resp.text();
  } finally {
    clearTimeout(timer);
  }
}

async function fetchYahooSearch(query: string) {
  const q = query.trim();
  if (!q) return [];
  return coalesce(`search:${q.toUpperCase()}`, CACHE_TTL_MS.search, async () => {
    const url = `https://query1.finance.yahoo.com/v1/finance/search?q=${encodeURIComponent(q)}&quotesCount=10&newsCount=0&enableFuzzyQuery=false`;
    const data = await fetchJson(url);
    const quotes = Array.isArray(data?.quotes) ? data.quotes : [];
    return quotes
      .filter((item: any) => item.symbol && item.quoteType !== 'OPTION')
      .map((item: any) => ({
        symbol: String(item.symbol).toUpperCase(),
        name: item.longname || item.shortname || item.symbol,
        sector: normalizeSector(item.sectorDisp || item.sector, item.quoteType),
        industry: item.industryDisp || item.industry || null,
        exchange: item.exchDisp || item.exchange || null,
        type: item.quoteType || 'EQUITY'
      }));
  });
}

async function lookupTickerMetadata(symbol: string) {
  const sym = normalizeSymbol(symbol);
  if (!sym) return null;
  return coalesce(`meta:${sym}`, CACHE_TTL_MS.meta, async () => {
    try {
      const results = await fetchYahooSearch(sym);
      const ySym = toYahooSymbol(sym);
      const exact = results.find((r: any) => r.symbol === sym || r.symbol === ySym) || results[0];
      return exact ? { name: exact.name, sector: exact.sector, industry: exact.industry, exchange: exact.exchange, type: exact.type } : null;
    } catch {
      return null;
    }
  });
}

async function fetchYahooChart(symbol: string, range = '1y', interval = '1d', includeMeta = false) {
  const sym = normalizeSymbol(symbol);
  const ySym = toYahooSymbol(sym);
  const safeRange = VALID_RANGES.has(range) ? range : '1y';
  const safeInterval = VALID_INTERVALS.has(interval) ? interval : '1d';
  const ttl = (safeRange === '1d' || safeRange === '5d') ? CACHE_TTL_MS.quote : CACHE_TTL_MS.history;

  return coalesce(`ychart:${sym}:${safeRange}:${safeInterval}`, ttl, async () => {
    const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(ySym)}?range=${safeRange}&interval=${safeInterval}&events=div,splits`;
    const data = await fetchJson(url);
    const result = data?.chart?.result?.[0];
    if (!result?.meta) throw new Error(`No chart result for ${sym}`);

    const meta = result.meta;
    const timestamps: number[] = Array.isArray(result.timestamp) ? result.timestamp : [];
    const quote = result.indicators?.quote?.[0] || {};
    const adjclose = result.indicators?.adjclose?.[0]?.adjclose || [];

    const bars: Array<{
      date: string;
      ts: number;
      open: number;
      high: number;
      low: number;
      close: number;
      adjClose: number;
      volume: number;
    }> = [];
    for (let i = 0; i < timestamps.length; i++) {
      const close = quote.close?.[i];
      if (!Number.isFinite(close)) continue;
      const ts = timestamps[i] * 1000;
      const adj = adjclose[i];
      bars.push({
        date: new Date(ts).toISOString().slice(0, 10),
        ts,
        open: Number.isFinite(quote.open?.[i]) ? quote.open[i] : close,
        high: Number.isFinite(quote.high?.[i]) ? quote.high[i] : close,
        low: Number.isFinite(quote.low?.[i]) ? quote.low[i] : close,
        close,
        adjClose: Number.isFinite(adj) ? adj : close,
        volume: Number.isFinite(quote.volume?.[i]) ? quote.volume[i] : 0
      });
    }

    const rawDivs = result.events?.dividends ? Object.values(result.events.dividends) : [];
    const dividends = (rawDivs as any[])
      .filter(d => d && Number.isFinite(d.amount) && d.date)
      .map(d => ({
        date: new Date(d.date * 1000).toISOString().slice(0, 10),
        ts: d.date * 1000,
        amount: Number(d.amount)
      }))
      .sort((a, b) => a.ts - b.ts);

    // Splits let the client turn Yahoo's split-adjusted prices back into the
    // prices people actually paid at the time (e.g. a buy-date estimate).
    const rawSplits = result.events?.splits ? Object.values(result.events.splits) : [];
    const splits = (rawSplits as any[])
      .filter(sp => sp && sp.date && Number(sp.numerator) > 0 && Number(sp.denominator) > 0)
      .map(sp => ({
        date: new Date(sp.date * 1000).toISOString().slice(0, 10),
        ts: sp.date * 1000,
        ratio: Number(sp.numerator) / Number(sp.denominator)
      }))
      .sort((a, b) => a.ts - b.ts);

    const oneYearAgo = Date.now() - 366 * 86400 * 1000;
    const ttmDiv = dividends.filter(d => d.ts >= oneYearAgo).reduce((s, d) => s + d.amount, 0);
    const extraMeta = includeMeta ? await lookupTickerMetadata(sym) : null;

    const price = Number.isFinite(meta.regularMarketPrice)
      ? meta.regularMarketPrice
      : (bars.length ? bars[bars.length - 1].close : null);
    const prevClose = Number.isFinite(meta.chartPreviousClose)
      ? meta.chartPreviousClose
      : (Number.isFinite(meta.previousClose) ? meta.previousClose : (bars.length >= 2 ? bars[bars.length - 2].close : price));

    const change = (price !== null && prevClose !== null) ? price - prevClose : 0;
    const changePct = (prevClose && price !== null) ? change / prevClose : 0;

    return {
      symbol: sym,
      range: safeRange,
      interval: safeInterval,
      bars,
      dividends,
      splits,
      quote: {
        symbol: sym,
        price,
        prevClose,
        change,
        changePct,
        currency: meta.currency || 'USD',
        name: meta.longName || meta.shortName || extraMeta?.name || sym,
        sector: extraMeta?.sector || normalizeSector(null, meta.instrumentType),
        industry: extraMeta?.industry || null,
        exchange: meta.fullExchangeName || meta.exchangeName || extraMeta?.exchange || null,
        instrumentType: meta.instrumentType || extraMeta?.type || 'EQUITY',
        annualDiv: ttmDiv > 0 ? Number(ttmDiv.toFixed(4)) : null,
        divYield: (ttmDiv > 0 && price !== null && price > 0) ? Number((ttmDiv / price).toFixed(6)) : null,
        dayHigh: meta.regularMarketDayHigh ?? null,
        dayLow: meta.regularMarketDayLow ?? null,
        fiftyTwoWeekHigh: meta.fiftyTwoWeekHigh ?? null,
        fiftyTwoWeekLow: meta.fiftyTwoWeekLow ?? null,
        marketState: meta.marketState || 'REGULAR',
        timestamp: meta.regularMarketTime ? meta.regularMarketTime * 1000 : Date.now(),
        source: 'yahoo'
      }
    };
  });
}

async function fetchStooqQuote(symbol: string) {
  const stooqSym = toStooqSymbol(symbol);
  if (!stooqSym) throw new Error(`Unsupported Stooq symbol: ${symbol}`);
  const csv = await fetchText(`https://stooq.com/q/l/?s=${encodeURIComponent(stooqSym)}&f=sd2t2ohlcv&h&e=csv`);
  const lines = csv.trim().split(/\r?\n/);
  if (lines.length < 2) throw new Error(`Empty Stooq quote CSV for ${symbol}`);
  const cols = lines[1].split(',');
  const close = parseFloat(cols[6]);
  const open = parseFloat(cols[3]);
  if (!Number.isFinite(close)) throw new Error(`Invalid Stooq price for ${symbol}`);
  return {
    symbol,
    price: close,
    prevClose: Number.isFinite(open) ? open : close,
    change: Number.isFinite(open) ? close - open : 0,
    changePct: Number.isFinite(open) && open > 0 ? (close - open) / open : 0,
    currency: 'USD',
    name: symbol,
    sector: null,
    annualDiv: null,
    divYield: null,
    marketState: 'DELAYED',
    timestamp: Date.now(),
    source: 'stooq'
  };
}

async function fetchFinnhubEnrichment(symbol: string, apiKey: string) {
  if (!apiKey) return null;
  const ySym = toYahooSymbol(symbol);
  try {
    const [qData, profData] = await Promise.all([
      fetchJson(`https://finnhub.io/api/v1/quote?symbol=${encodeURIComponent(ySym)}&token=${encodeURIComponent(apiKey)}`),
      coalesce(`fhprof:${ySym}`, CACHE_TTL_MS.meta, () =>
        fetchJson(`https://finnhub.io/api/v1/stock/profile2?symbol=${encodeURIComponent(ySym)}&token=${encodeURIComponent(apiKey)}`)
      ).catch(() => null)
    ]);
    if (!qData || !Number.isFinite(qData.c) || qData.c <= 0) return null;
    return {
      symbol,
      price: qData.c,
      prevClose: Number.isFinite(qData.pc) ? qData.pc : qData.c,
      change: Number.isFinite(qData.d) ? qData.d : (qData.c - (qData.pc || qData.c)),
      changePct: Number.isFinite(qData.dp) ? qData.dp / 100 : 0,
      dayHigh: Number.isFinite(qData.h) ? qData.h : null,
      dayLow: Number.isFinite(qData.l) ? qData.l : null,
      name: profData?.name || null,
      sector: normalizeSector(profData?.finnhubIndustry),
      currency: profData?.currency || 'USD',
      timestamp: qData.t ? qData.t * 1000 : Date.now(),
      source: 'finnhub'
    };
  } catch {
    return null;
  }
}

async function getSingleQuote(symbol: string, finnhubKey: string) {
  const sym = normalizeSymbol(symbol);
  if (!sym) throw new Error('Invalid symbol');
  return coalesce(`quote:${sym}:${finnhubKey ? 'fh' : 'pub'}`, CACHE_TTL_MS.quote, async () => {
    let quote: any = null;
    try {
      const chart = await fetchYahooChart(sym, '1y', '1wk', true);
      quote = chart.quote;
    } catch {
      // Fallback below
    }

    if (finnhubKey) {
      const fh = await fetchFinnhubEnrichment(sym, finnhubKey);
      if (fh) {
        quote = quote
          ? {
              ...quote,
              price: fh.price,
              prevClose: fh.prevClose,
              change: fh.change,
              changePct: fh.changePct,
              name: fh.name || quote.name,
              sector: quote.sector || fh.sector,
              timestamp: fh.timestamp,
              source: 'finnhub+yahoo'
            }
          : fh;
      }
    }

    if (quote && Number.isFinite(quote.price)) return quote;
    return await fetchStooqQuote(sym);
  });
}

function jsonResponse(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', ...CORS_HEADERS }
  });
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }

  try {
    const url = new URL(req.url);
    const body = req.method === 'POST' ? await req.json().catch(() => ({})) : {};
    const action = String(body?.action || url.searchParams.get('action') || 'health').toLowerCase();
    const finnhubKey = req.headers.get('x-finnhub-key') || Deno.env.get('FINNHUB_API_KEY') || '';

    if (action === 'health') {
      return jsonResponse({
        ok: true,
        service: 'folio-market-data-edge',
        providers: { yahoo: true, stooq: true, finnhub: Boolean(finnhubKey) },
        timestamp: new Date().toISOString()
      });
    }

    if (action === 'quotes') {
      const raw = body?.symbols || url.searchParams.get('symbols') || url.searchParams.get('symbol') || '';
      const list = Array.isArray(raw) ? raw : String(raw).split(',');
      const clean = [...new Set(list.map(normalizeSymbol).filter(Boolean))].slice(0, 40);
      if (!clean.length) return jsonResponse({ error: 'Missing required parameter: symbols' }, 400);

      const quotes: Record<string, unknown> = {};
      const errors: Record<string, string> = {};
      await Promise.all(clean.map(async (sym) => {
        try {
          quotes[sym] = await getSingleQuote(sym, finnhubKey);
        } catch (err: any) {
          errors[sym] = err?.message || 'Quote unavailable';
        }
      }));
      return jsonResponse({ quotes, errors, fetchedAt: new Date().toISOString() });
    }

    if (action === 'history') {
      const raw = body?.symbols || url.searchParams.get('symbols') || url.searchParams.get('symbol') || '';
      const list = Array.isArray(raw) ? raw : String(raw).split(',');
      const clean = [...new Set(list.map(normalizeSymbol).filter(Boolean))].slice(0, 25);
      if (!clean.length) return jsonResponse({ error: 'Missing required parameter: symbols' }, 400);

      const range = String(body?.range || url.searchParams.get('range') || '5y');
      const interval = String(body?.interval || url.searchParams.get('interval') || '1mo');
      const series: Record<string, unknown> = {};
      const errors: Record<string, string> = {};
      await Promise.all(clean.map(async (sym) => {
        try {
          const chart = await fetchYahooChart(sym, range, interval, false);
          series[sym] = {
            symbol: sym,
            range: chart.range,
            interval: chart.interval,
            bars: chart.bars,
            dividends: chart.dividends,
            splits: chart.splits,
            source: 'yahoo'
          };
        } catch (err: any) {
          errors[sym] = err?.message || 'History unavailable';
        }
      }));
      return jsonResponse({ series, errors, fetchedAt: new Date().toISOString() });
    }

    if (action === 'search') {
      const q = String(body?.q || url.searchParams.get('q') || '').trim();
      if (!q) return jsonResponse({ error: 'Missing required parameter: q' }, 400);
      const results = await fetchYahooSearch(q);
      return jsonResponse({ query: q, results, fetchedAt: new Date().toISOString() });
    }

    if (action === 'treasury') {
      const data = await coalesce('treasury:irx', CACHE_TTL_MS.treasury, async () => {
        try {
          const chart = await fetchYahooChart('^IRX', '5d', '1d', false);
          const val = chart.quote?.price;
          if (Number.isFinite(val) && val >= 0 && val < 25) {
            return {
              riskFreeRate: Number((val / 100).toFixed(4)),
              riskFreePct: Number(val.toFixed(2)),
              symbol: '^IRX',
              name: '13-Week US Treasury Bill Yield',
              fetchedAt: new Date().toISOString(),
              source: 'yahoo'
            };
          }
        } catch { /* fallback */ }
        return { riskFreeRate: 0.04, riskFreePct: 4.0, symbol: '^IRX', name: 'Default Treasury Benchmark', fetchedAt: new Date().toISOString(), source: 'fallback' };
      });
      return jsonResponse(data);
    }

    return jsonResponse({ error: `Unknown action: ${action}` }, 400);
  } catch (err: any) {
    return jsonResponse({ error: err?.message || 'Internal Server Error' }, 500);
  }
});

export {};
