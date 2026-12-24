// Supabase Edge Function: stock-quotes (Finnhub-powered + live US market status)
// Project ref: ngfirkcsgpitfgfimitj
//
// 1. Link project:   supabase link --project-ref ngfirkcsgpitfgfimitj
// 2. Store secret:   supabase secrets set FINNHUB_API_KEY="YOUR_FINNHUB_KEY"
// 3. Deploy:         supabase functions deploy stock-quotes --no-verify-jwt
// Optional fallbacks: FMP_API_KEY or ALPHAVANTAGE_API_KEY

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
};

interface QuoteItem {
  price: number;
  prevClose?: number;
  change?: number;
  changePct?: number;
  high?: number;
  low?: number;
}

interface MarketStatusInfo {
  exchange: string;
  isOpen: boolean;
  session: string | null;
  holiday: string | null;
  timezone: string;
}

// Short-lived isolate memory caches to protect Finnhub free-tier limits (60 req/min)
const CACHE_TTL_MS = 30_000;
const MARKET_STATUS_TTL_MS = 60_000;
const quoteCache = new Map<string, { data: QuoteItem; expiresAt: number }>();
let marketStatusCache: { data: MarketStatusInfo; expiresAt: number } | null = null;

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...CORS_HEADERS,
      'Content-Type': 'application/json',
    },
  });
}

async function fetchWithTimeout(url: string, timeoutMs = 8000): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

// Provider 1: Finnhub (/api/v1/quote)
async function fetchFromFinnhub(
  ticker: string,
  apiKey: string
): Promise<{ item: QuoteItem | null; status: number }> {
  try {
    const url = `https://finnhub.io/api/v1/quote?symbol=${encodeURIComponent(ticker)}&token=${encodeURIComponent(apiKey)}`;
    const res = await fetchWithTimeout(url);
    if (!res.ok) return { item: null, status: res.status };
    const data = await res.json();
    // Finnhub returns { c: current, d: change, dp: percent change, h: high, l: low, o: open, pc: prev close }
    if (typeof data?.c === 'number' && data.c > 0) {
      return {
        status: 200,
        item: {
          price: Number(data.c),
          prevClose: typeof data.pc === 'number' ? Number(data.pc) : undefined,
          change: typeof data.d === 'number' ? Number(data.d) : undefined,
          changePct: typeof data.dp === 'number' ? Number(data.dp) : undefined,
          high: typeof data.h === 'number' ? Number(data.h) : undefined,
          low: typeof data.l === 'number' ? Number(data.l) : undefined,
        },
      };
    }
    return { item: null, status: 200 };
  } catch {
    return { item: null, status: 0 };
  }
}

// Finnhub live US market session status (/api/v1/stock/market-status)
async function fetchFinnhubMarketStatus(apiKey: string): Promise<MarketStatusInfo | null> {
  const now = Date.now();
  if (marketStatusCache && marketStatusCache.expiresAt > now) {
    return marketStatusCache.data;
  }
  try {
    const url = `https://finnhub.io/api/v1/stock/market-status?exchange=US&token=${encodeURIComponent(apiKey)}`;
    const res = await fetchWithTimeout(url);
    if (!res.ok) return null;
    const data = await res.json();
    const info: MarketStatusInfo = {
      exchange: String(data?.exchange || 'US'),
      isOpen: Boolean(data?.isOpen),
      session: data?.session ? String(data.session) : null,
      holiday: data?.holiday ? String(data.holiday) : null,
      timezone: String(data?.timezone || 'America/New_York'),
    };
    marketStatusCache = { data: info, expiresAt: now + MARKET_STATUS_TTL_MS };
    return info;
  } catch {
    return null;
  }
}

// Provider 2: Financial Modeling Prep (/stable/quote)
async function fetchFromFMP(ticker: string, apiKey: string): Promise<QuoteItem | null> {
  try {
    const url = `https://financialmodelingprep.com/stable/quote?symbol=${encodeURIComponent(ticker)}&apikey=${encodeURIComponent(apiKey)}`;
    const res = await fetchWithTimeout(url);
    if (!res.ok) return null;
    const arr = await res.json();
    const row = Array.isArray(arr) ? arr[0] : null;
    if (row && typeof row.price === 'number' && row.price > 0) {
      return {
        price: Number(row.price),
        prevClose: typeof row.previousClose === 'number' ? Number(row.previousClose) : undefined,
        changePct: typeof row.changesPercentage === 'number' ? Number(row.changesPercentage) : undefined,
        high: typeof row.dayHigh === 'number' ? Number(row.dayHigh) : undefined,
        low: typeof row.dayLow === 'number' ? Number(row.dayLow) : undefined,
      };
    }
    return null;
  } catch {
    return null;
  }
}

// Provider 3: Alpha Vantage (GLOBAL_QUOTE)
async function fetchFromAlphaVantage(ticker: string, apiKey: string): Promise<QuoteItem | null> {
  try {
    const url = `https://www.alphavantage.co/query?function=GLOBAL_QUOTE&symbol=${encodeURIComponent(ticker)}&apikey=${encodeURIComponent(apiKey)}`;
    const res = await fetchWithTimeout(url);
    if (!res.ok) return null;
    const data = await res.json();
    const gq = data?.['Global Quote'];
    const price = gq ? parseFloat(gq['05. price']) : NaN;
    if (Number.isFinite(price) && price > 0) {
      const prevClose = parseFloat(gq['08. previous close']);
      const pctStr = (gq['10. change percent'] || '').replace('%', '');
      const changePct = parseFloat(pctStr);
      return {
        price,
        prevClose: Number.isFinite(prevClose) ? prevClose : undefined,
        changePct: Number.isFinite(changePct) ? changePct : undefined,
      };
    }
    return null;
  } catch {
    return null;
  }
}

Deno.serve(async (req: Request): Promise<Response> => {
  // Handle CORS preflight requests from GitHub Pages / browser clients
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: CORS_HEADERS });
  }

  try {
    // Extract tickers from POST JSON body or GET ?tickers=AAPL,MSFT query string
    let rawTickers: string[] = [];
    if (req.method === 'POST') {
      const payload = await req.json().catch(() => ({}));
      if (Array.isArray(payload?.tickers)) {
        rawTickers = payload.tickers.map((t: unknown) => String(t));
      }
    } else if (req.method === 'GET') {
      const url = new URL(req.url);
      const param = url.searchParams.get('tickers') || '';
      rawTickers = param.split(',');
    } else {
      return jsonResponse({ error: 'Method not allowed. Use GET or POST.' }, 405);
    }

    // Sanitize, uppercase, deduplicate, and cap at 40 symbols per request
    const tickers = Array.from(
      new Set(
        rawTickers
          .map((t) => t.trim().toUpperCase().replace(/[^A-Z0-9.\-]/g, ''))
          .filter((t) => t.length > 0 && t.length <= 12)
      )
    ).slice(0, 40);

    if (tickers.length === 0) {
      return jsonResponse({ error: 'No valid tickers supplied.' }, 400);
    }

    const finnhubKey = Deno.env.get('FINNHUB_API_KEY') || '';
    const fmpKey = Deno.env.get('FMP_API_KEY') || '';
    const alphaKey = Deno.env.get('ALPHAVANTAGE_API_KEY') || '';

    if (!finnhubKey && !fmpKey && !alphaKey) {
      console.error('No price key is set. Add FINNHUB_API_KEY to the secrets.');
      return jsonResponse({ error: 'Prices aren’t available right now.' }, 500);
    }

    const provider = finnhubKey ? 'finnhub' : fmpKey ? 'fmp' : 'alphavantage';
    const now = Date.now();
    const quotes: Record<string, QuoteItem> = {};
    const failed: string[] = [];
    let rateLimited = false;
    let authRejected = false;

    // Process in chunks of 6 to avoid bursting Finnhub's per-second limit
    const CHUNK_SIZE = 6;
    for (let i = 0; i < tickers.length; i += CHUNK_SIZE) {
      const chunk = tickers.slice(i, i + CHUNK_SIZE);
      await Promise.all(
        chunk.map(async (ticker) => {
          const cached = quoteCache.get(ticker);
          if (cached && cached.expiresAt > now) {
            quotes[ticker] = cached.data;
            return;
          }

          let item: QuoteItem | null = null;
          if (finnhubKey) {
            const result = await fetchFromFinnhub(ticker, finnhubKey);
            if (result.status === 429) rateLimited = true;
            if (result.status === 401 || result.status === 403) authRejected = true;
            item = result.item;
          }
          if (!item && fmpKey) {
            item = await fetchFromFMP(ticker, fmpKey);
          }
          if (!item && alphaKey) {
            item = await fetchFromAlphaVantage(ticker, alphaKey);
          }

          if (item) {
            if (quoteCache.size >= 500) {
              const oldest = quoteCache.keys().next().value;
              if (oldest) quoteCache.delete(oldest);
            }
            quoteCache.set(ticker, { data: item, expiresAt: now + CACHE_TTL_MS });
            quotes[ticker] = item;
          } else {
            failed.push(ticker);
          }
        })
      );
    }

    if (authRejected && Object.keys(quotes).length === 0) {
      console.error('The price service refused the key. Check FINNHUB_API_KEY.');
      return jsonResponse({ error: 'Prices aren’t available right now.' }, 502);
    }

    const marketStatus = finnhubKey ? await fetchFinnhubMarketStatus(finnhubKey) : null;

    return jsonResponse({
      quotes,
      marketStatus,
      provider,
      count: Object.keys(quotes).length,
      failed,
      rateLimited,
      updatedAt: new Date().toISOString(),
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unexpected edge function error';
    return jsonResponse({ error: message }, 500);
  }
});

export {};