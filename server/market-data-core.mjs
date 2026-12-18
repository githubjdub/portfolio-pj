/**
 * Folio Market Data Engine (Zero-dependency ESM)
 * Fetches real-time quotes, historical OHLCV bars, dividends, ticker metadata,
 * symbol search results, and US Treasury risk-free rates from external providers
 * with TTL caching, request coalescing, and multi-provider fallback.
 */

const DEFAULT_HEADERS = {
  'User-Agent': 'Mozilla/5.0 (compatible; FolioAnalyzer/1.1; +https://folioanalyzer.com)',
  'Accept': 'application/json, text/plain, */*'
};

const CACHE_TTL_MS = {
  quote: 30 * 1000,         // 30s for live quotes
  history: 15 * 60 * 1000,  // 15m for historical bars
  meta: 24 * 60 * 60 * 1000,// 24h for company name / sector
  search: 10 * 60 * 1000,   // 10m for autocomplete
  treasury: 6 * 60 * 60 * 1000 // 6h for risk-free rate
};

const VALID_RANGES = new Set(['1d', '5d', '1mo', '3mo', '6mo', '1y', '2y', '5y', '10y', 'ytd', 'max']);
const VALID_INTERVALS = new Set(['1d', '5d', '1wk', '1mo', '3mo']);

const SECTOR_ALIASES = {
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

export function normalizeSector(rawSector, quoteType = '') {
  if (quoteType && ['ETF', 'MUTUALFUND'].includes(String(quoteType).toUpperCase())) {
    return 'Funds / ETFs';
  }
  if (!rawSector) return null;
  const key = String(rawSector).trim().toLowerCase();
  if (SECTOR_ALIASES[key]) return SECTOR_ALIASES[key];
  return String(rawSector).trim();
}

export function normalizeSymbol(raw) {
  return String(raw || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9.\-^=]/g, '');
}

function toYahooSymbol(symbol) {
  // Yahoo uses BRK-B instead of BRK.B for US class shares
  if (/^[A-Z]{1,5}\.[A-Z]$/.test(symbol)) {
    return symbol.replace('.', '-');
  }
  return symbol;
}

function toStooqSymbol(symbol) {
  if (symbol.startsWith('^') || symbol.includes('-USD')) return null;
  const clean = symbol.toLowerCase().replace('.', '-');
  return clean.includes('.') ? clean : `${clean}.us`;
}

export function createMarketDataService({ fetchImpl = globalThis.fetch } = {}) {
  const cache = new Map();
  const inflight = new Map();

  function getCached(key) {
    const entry = cache.get(key);
    if (!entry) return null;
    if (Date.now() > entry.expiresAt) {
      cache.delete(key);
      return null;
    }
    return entry.value;
  }

  function setCached(key, value, ttlMs) {
    if (cache.size > 1500) {
      // Evict oldest entries
      const firstKey = cache.keys().next().value;
      if (firstKey) cache.delete(firstKey);
    }
    cache.set(key, { value, expiresAt: Date.now() + ttlMs });
    return value;
  }

  async function coalesce(key, ttlMs, loader) {
    const cached = getCached(key);
    if (cached !== null) return cached;
    if (inflight.has(key)) return inflight.get(key);

    const promise = (async () => {
      try {
        const res = await loader();
        if (res !== null && res !== undefined) {
          setCached(key, res, ttlMs);
        }
        return res;
      } finally {
        inflight.delete(key);
      }
    })();

    inflight.set(key, promise);
    return promise;
  }

  async function fetchJson(url, { timeoutMs = 8000, headers = {} } = {}) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const resp = await fetchImpl(url, {
        headers: { ...DEFAULT_HEADERS, ...headers },
        signal: controller.signal
      });
      if (!resp.ok) {
        const err = new Error(`HTTP ${resp.status} from ${url}`);
        err.status = resp.status;
        throw err;
      }
      return await resp.json();
    } finally {
      clearTimeout(timer);
    }
  }

  async function fetchText(url, { timeoutMs = 8000, headers = {} } = {}) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const resp = await fetchImpl(url, {
        headers: { ...DEFAULT_HEADERS, ...headers },
        signal: controller.signal
      });
      if (!resp.ok) {
        const err = new Error(`HTTP ${resp.status} from ${url}`);
        err.status = resp.status;
        throw err;
      }
      return await resp.text();
    } finally {
      clearTimeout(timer);
    }
  }

  async function fetchYahooSearch(query) {
    const q = String(query || '').trim();
    if (!q) return [];
    const cacheKey = `search:${q.toUpperCase()}`;
    return coalesce(cacheKey, CACHE_TTL_MS.search, async () => {
      const url = `https://query1.finance.yahoo.com/v1/finance/search?q=${encodeURIComponent(q)}&quotesCount=10&newsCount=0&enableFuzzyQuery=false`;
      const data = await fetchJson(url);
      const quotes = Array.isArray(data?.quotes) ? data.quotes : [];
      return quotes
        .filter(item => item.symbol && item.quoteType !== 'OPTION')
        .map(item => ({
          symbol: String(item.symbol).toUpperCase(),
          name: item.longname || item.shortname || item.symbol,
          sector: normalizeSector(item.sectorDisp || item.sector, item.quoteType) || null,
          industry: item.industryDisp || item.industry || null,
          exchange: item.exchDisp || item.exchange || null,
          type: item.quoteType || 'EQUITY'
        }));
    });
  }

  async function lookupTickerMetadata(symbol) {
    const sym = normalizeSymbol(symbol);
    if (!sym) return null;
    const cacheKey = `meta:${sym}`;
    return coalesce(cacheKey, CACHE_TTL_MS.meta, async () => {
      try {
        const results = await fetchYahooSearch(sym);
        const ySym = toYahooSymbol(sym);
        const exact = results.find(r => r.symbol === sym || r.symbol === ySym) || results[0];
        if (!exact) return null;
        return {
          name: exact.name,
          sector: exact.sector,
          industry: exact.industry,
          exchange: exact.exchange,
          type: exact.type
        };
      } catch {
        return null;
      }
    });
  }

  async function fetchYahooChart(symbol, { range = '1y', interval = '1d', includeMeta = false } = {}) {
    const sym = normalizeSymbol(symbol);
    const ySym = toYahooSymbol(sym);
    const safeRange = VALID_RANGES.has(range) ? range : '1y';
    const safeInterval = VALID_INTERVALS.has(interval) ? interval : '1d';
    const cacheKey = `ychart:${sym}:${safeRange}:${safeInterval}`;
    const ttl = safeRange === '5d' || safeRange === '1d' ? CACHE_TTL_MS.quote : CACHE_TTL_MS.history;

    return coalesce(cacheKey, ttl, async () => {
      const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(ySym)}?range=${safeRange}&interval=${safeInterval}&events=div,splits`;
      const data = await fetchJson(url);
      const result = data?.chart?.result?.[0];
      if (!result || !result.meta) {
        throw new Error(`No chart result for ${sym}`);
      }

      const meta = result.meta;
      const timestamps = Array.isArray(result.timestamp) ? result.timestamp : [];
      const quote = result.indicators?.quote?.[0] || {};
      const adjclose = result.indicators?.adjclose?.[0]?.adjclose || [];

      const bars = [];
      for (let i = 0; i < timestamps.length; i++) {
        const close = quote.close?.[i];
        if (close === null || close === undefined || !Number.isFinite(close)) continue;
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
      const dividends = rawDivs
        .filter(d => d && Number.isFinite(d.amount) && d.date)
        .map(d => ({
          date: new Date(d.date * 1000).toISOString().slice(0, 10),
          ts: d.date * 1000,
          amount: Number(d.amount)
        }))
        .sort((a, b) => a.ts - b.ts);

      const rawSplits = result.events?.splits ? Object.values(result.events.splits) : [];
      const splits = rawSplits
        .filter(sp => sp && sp.date && Number(sp.numerator) > 0 && Number(sp.denominator) > 0)
        .map(sp => ({ date: new Date(sp.date * 1000).toISOString().slice(0, 10), ts: sp.date * 1000, ratio: Number(sp.numerator) / Number(sp.denominator) }))
        .sort((a, b) => a.ts - b.ts);

      // Compute trailing 12-month dividends
      const oneYearAgo = Date.now() - 366 * 86400 * 1000;
      const ttmDiv = dividends
        .filter(d => d.ts >= oneYearAgo)
        .reduce((sum, d) => sum + d.amount, 0);

      let extraMeta = null;
      if (includeMeta) {
        extraMeta = await lookupTickerMetadata(sym);
      }

      const price = Number.isFinite(meta.regularMarketPrice)
        ? meta.regularMarketPrice
        : (bars.length ? bars[bars.length - 1].close : null);
      const prevClose = Number.isFinite(meta.chartPreviousClose)
        ? meta.chartPreviousClose
        : (Number.isFinite(meta.previousClose) ? meta.previousClose : (bars.length >= 2 ? bars[bars.length - 2].close : price));

      const change = (price !== null && prevClose !== null) ? price - prevClose : 0;
      const changePct = (prevClose && price !== null) ? (change / prevClose) : 0;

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
          sector: extraMeta?.sector || normalizeSector(null, meta.instrumentType) || null,
          industry: extraMeta?.industry || null,
          exchange: meta.fullExchangeName || meta.exchangeName || extraMeta?.exchange || null,
          instrumentType: meta.instrumentType || extraMeta?.type || 'EQUITY',
          annualDiv: ttmDiv > 0 ? Number(ttmDiv.toFixed(4)) : null,
          divYield: (ttmDiv > 0 && price > 0) ? Number((ttmDiv / price).toFixed(6)) : null,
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

  async function fetchStooqQuote(symbol) {
    const stooqSym = toStooqSymbol(symbol);
    if (!stooqSym) throw new Error(`Unsupported Stooq symbol: ${symbol}`);
    const url = `https://stooq.com/q/l/?s=${encodeURIComponent(stooqSym)}&f=sd2t2ohlcv&h&e=csv`;
    const csv = await fetchText(url);
    const lines = csv.trim().split(/\r?\n/);
    if (lines.length < 2) throw new Error(`Empty Stooq quote CSV for ${symbol}`);
    const cols = lines[1].split(',');
    // Symbol,Date,Time,Open,High,Low,Close,Volume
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
      dayHigh: Number.isFinite(parseFloat(cols[4])) ? parseFloat(cols[4]) : null,
      dayLow: Number.isFinite(parseFloat(cols[5])) ? parseFloat(cols[5]) : null,
      marketState: 'DELAYED',
      timestamp: Date.now(),
      source: 'stooq'
    };
  }

  async function fetchStooqHistory(symbol, range = '5y') {
    const stooqSym = toStooqSymbol(symbol);
    if (!stooqSym) throw new Error(`Unsupported Stooq symbol: ${symbol}`);
    const url = `https://stooq.com/q/d/l/?s=${encodeURIComponent(stooqSym)}&i=d`;
    const csv = await fetchText(url);
    const lines = csv.trim().split(/\r?\n/);
    if (lines.length < 2) throw new Error(`Empty Stooq history CSV for ${symbol}`);
    const yearsMap = { '1mo': 0.1, '3mo': 0.25, '6mo': 0.5, '1y': 1, '2y': 2, '5y': 5, '10y': 10, 'max': 30 };
    const years = yearsMap[range] || 5;
    const cutoff = new Date(Date.now() - years * 365.25 * 86400 * 1000).toISOString().slice(0, 10);

    const bars = [];
    for (let i = 1; i < lines.length; i++) {
      const [date, openS, highS, lowS, closeS, volS] = lines[i].split(',');
      if (!date || date < cutoff) continue;
      const close = parseFloat(closeS);
      if (!Number.isFinite(close)) continue;
      bars.push({
        date,
        ts: Date.parse(`${date}T16:00:00Z`),
        open: parseFloat(openS) || close,
        high: parseFloat(highS) || close,
        low: parseFloat(lowS) || close,
        close,
        adjClose: close,
        volume: parseFloat(volS) || 0
      });
    }
    return { symbol, range, interval: '1d', bars, dividends: [], source: 'stooq' };
  }

  async function fetchFinnhubEnrichment(symbol, apiKey) {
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
        sector: normalizeSector(profData?.finnhubIndustry) || null,
        currency: profData?.currency || 'USD',
        timestamp: qData.t ? qData.t * 1000 : Date.now(),
        source: 'finnhub'
      };
    } catch {
      return null;
    }
  }

  async function getSingleQuote(symbol, { finnhubKey = '' } = {}) {
    const sym = normalizeSymbol(symbol);
    if (!sym) throw new Error('Invalid symbol');
    const cacheKey = `quote:${sym}:${finnhubKey ? 'fh' : 'pub'}`;

    return coalesce(cacheKey, CACHE_TTL_MS.quote, async () => {
      let yahooErr = null;
      let quote = null;

      // Try Yahoo 1y chart (includes trailing 12m dividends + previousClose + live regularMarketPrice)
      try {
        const chart = await fetchYahooChart(sym, { range: '1y', interval: '1wk', includeMeta: true });
        quote = chart.quote;
      } catch (err) {
        yahooErr = err;
      }

      // Optional Finnhub real-time override/enrichment if key is provided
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
                dayHigh: fh.dayHigh ?? quote.dayHigh,
                dayLow: fh.dayLow ?? quote.dayLow,
                name: fh.name || quote.name,
                sector: quote.sector || fh.sector,
                timestamp: fh.timestamp,
                source: 'finnhub+yahoo'
              }
            : fh;
        }
      }

      if (quote && Number.isFinite(quote.price)) return quote;

      // Secondary fallback: Stooq CSV
      try {
        return await fetchStooqQuote(sym);
      } catch (stooqErr) {
        throw new Error(`Failed to fetch quote for ${sym}: ${yahooErr?.message || ''} | ${stooqErr.message}`);
      }
    });
  }

  async function getQuotes(symbols, opts = {}) {
    const clean = [...new Set(symbols.map(normalizeSymbol).filter(Boolean))].slice(0, 40);
    const quotes = {};
    const errors = {};

    await Promise.all(
      clean.map(async (sym) => {
        try {
          quotes[sym] = await getSingleQuote(sym, opts);
        } catch (err) {
          errors[sym] = err.message || 'Quote unavailable';
        }
      })
    );

    return {
      quotes,
      errors,
      fetchedAt: new Date().toISOString()
    };
  }

  async function getHistory(symbols, { range = '5y', interval = '1mo' } = {}) {
    const clean = [...new Set(symbols.map(normalizeSymbol).filter(Boolean))].slice(0, 25);
    const series = {};
    const errors = {};

    await Promise.all(
      clean.map(async (sym) => {
        try {
          const chart = await fetchYahooChart(sym, { range, interval, includeMeta: false });
          series[sym] = {
            symbol: sym,
            range: chart.range,
            interval: chart.interval,
            bars: chart.bars,
            dividends: chart.dividends,
            splits: chart.splits,
            source: 'yahoo'
          };
        } catch (yahooErr) {
          try {
            const stooq = await fetchStooqHistory(sym, range);
            series[sym] = stooq;
          } catch (stooqErr) {
            errors[sym] = `${yahooErr.message}; ${stooqErr.message}`;
          }
        }
      })
    );

    return {
      series,
      errors,
      fetchedAt: new Date().toISOString()
    };
  }

  async function getTreasuryRate() {
    return coalesce('treasury:irx', CACHE_TTL_MS.treasury, async () => {
      try {
        const chart = await fetchYahooChart('^IRX', { range: '5d', interval: '1d', includeMeta: false });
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
      } catch {
        // Fallback below
      }
      return {
        riskFreeRate: 0.04,
        riskFreePct: 4.0,
        symbol: '^IRX',
        name: 'Default Treasury Benchmark',
        fetchedAt: new Date().toISOString(),
        source: 'fallback'
      };
    });
  }

  async function handleRequest({ action, params = {}, body = null, env = {}, headers = {} } = {}) {
    const act = String(action || params.action || 'health').toLowerCase();
    const finnhubKey = headers['x-finnhub-key'] || env.FINNHUB_API_KEY || '';

    if (act === 'health') {
      return {
        status: 200,
        data: {
          ok: true,
          service: 'folio-market-data',
          providers: {
            yahoo: true,
            stooq: true,
            finnhub: Boolean(finnhubKey)
          },
          cacheEntries: cache.size,
          timestamp: new Date().toISOString()
        }
      };
    }

    if (act === 'quotes') {
      const rawSyms = body?.symbols || params.symbols || params.symbol || '';
      const list = Array.isArray(rawSyms) ? rawSyms : String(rawSyms).split(',');
      if (!list.filter(Boolean).length) {
        return { status: 400, data: { error: 'Missing required parameter: symbols' } };
      }
      const data = await getQuotes(list, { finnhubKey });
      return { status: 200, data };
    }

    if (act === 'history') {
      const rawSyms = body?.symbols || params.symbols || params.symbol || '';
      const list = Array.isArray(rawSyms) ? rawSyms : String(rawSyms).split(',');
      if (!list.filter(Boolean).length) {
        return { status: 400, data: { error: 'Missing required parameter: symbols' } };
      }
      const range = body?.range || params.range || '5y';
      const interval = body?.interval || params.interval || '1mo';
      const data = await getHistory(list, { range, interval });
      return { status: 200, data };
    }

    if (act === 'search') {
      const q = body?.q || params.q || params.query || '';
      if (!String(q).trim()) {
        return { status: 400, data: { error: 'Missing required parameter: q' } };
      }
      const results = await fetchYahooSearch(q);
      return { status: 200, data: { query: q, results, fetchedAt: new Date().toISOString() } };
    }

    if (act === 'treasury') {
      const data = await getTreasuryRate();
      return { status: 200, data };
    }

    return { status: 400, data: { error: `Unknown action: ${act}` } };
  }

  return {
    handleRequest,
    getQuotes,
    getHistory,
    fetchYahooSearch,
    getTreasuryRate,
    clearCache: () => cache.clear()
  };
}
