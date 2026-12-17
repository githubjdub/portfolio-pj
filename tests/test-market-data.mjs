import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { stripTypeScriptTypes } from 'node:module';
import { fileURLToPath } from 'node:url';
import {
  createMarketDataService,
  normalizeSector,
  normalizeSymbol
} from '../server/market-data-core.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');

function mockResponse({ ok = true, status = 200, jsonData = null, textData = '' }) {
  return {
    ok,
    status,
    async json() {
      return jsonData;
    },
    async text() {
      return textData;
    }
  };
}

test('normalizeSymbol and normalizeSector normalize inputs consistently', () => {
  assert.equal(normalizeSymbol('  aapl '), 'AAPL');
  assert.equal(normalizeSymbol('brk.b!@#'), 'BRK.B');
  assert.equal(normalizeSymbol('^irx'), '^IRX');

  assert.equal(normalizeSector('Financial Services'), 'Financial');
  assert.equal(normalizeSector('Information Technology'), 'Technology');
  assert.equal(normalizeSector('Technology', 'ETF'), 'Funds / ETFs');
  assert.equal(normalizeSector(null, 'MUTUALFUND'), 'Funds / ETFs');
  assert.equal(normalizeSector(null, 'EQUITY'), null);
});

test('health endpoint reports service status and provider flags', async () => {
  const svc = createMarketDataService({
    fetchImpl: async () => {
      throw new Error('should not fetch on health');
    }
  });

  const res1 = await svc.handleRequest({ action: 'health' });
  assert.equal(res1.status, 200);
  assert.equal(res1.data.ok, true);
  assert.equal(res1.data.providers.yahoo, true);
  assert.equal(res1.data.providers.stooq, true);
  assert.equal(res1.data.providers.finnhub, false);

  const res2 = await svc.handleRequest({
    action: 'health',
    headers: { 'x-finnhub-key': 'demo-key' }
  });
  assert.equal(res2.data.providers.finnhub, true);
});

test('quotes endpoint fetches Yahoo chart + search metadata, computes TTM dividends, and caches', async () => {
  const calls = [];
  const nowSec = Math.floor(Date.now() / 1000);
  const recentDivSec = nowSec - 60 * 86400;
  const oldDivSec = nowSec - 420 * 86400;

  const svc = createMarketDataService({
    fetchImpl: async (url) => {
      calls.push(url);
      if (url.includes('/v8/finance/chart/AAPL')) {
        return mockResponse({
          jsonData: {
            chart: {
              result: [
                {
                  meta: {
                    regularMarketPrice: 245.5,
                    chartPreviousClose: 240.0,
                    currency: 'USD',
                    longName: 'Apple Inc.',
                    exchangeName: 'NMS',
                    instrumentType: 'EQUITY',
                    regularMarketTime: nowSec
                  },
                  timestamp: [nowSec - 86400, nowSec],
                  indicators: {
                    quote: [{ open: [239, 241], high: [242, 246], low: [238, 240], close: [240, 245.5], volume: [100, 200] }],
                    adjclose: [{ adjclose: [240, 245.5] }]
                  },
                  events: {
                    dividends: {
                      d1: { date: oldDivSec, amount: 0.24 },
                      d2: { date: recentDivSec, amount: 0.25 }
                    }
                  }
                }
              ]
            }
          }
        });
      }
      if (url.includes('/v1/finance/search?q=AAPL')) {
        return mockResponse({
          jsonData: {
            quotes: [
              { symbol: 'AAPL', longname: 'Apple Inc.', sectorDisp: 'Technology', industryDisp: 'Consumer Electronics', exchDisp: 'NASDAQ', quoteType: 'EQUITY' }
            ]
          }
        });
      }
      throw new Error(`Unexpected URL: ${url}`);
    }
  });

  const res = await svc.handleRequest({ action: 'quotes', params: { symbols: 'aapl,AAPL' } });
  assert.equal(res.status, 200);
  const q = res.data.quotes.AAPL;
  assert.equal(q.symbol, 'AAPL');
  assert.equal(q.price, 245.5);
  assert.equal(q.prevClose, 240.0);
  assert.equal(q.sector, 'Technology');
  assert.equal(q.annualDiv, 0.25);
  assert.equal(q.source, 'yahoo');

  const countBeforeCache = calls.length;
  const cachedRes = await svc.handleRequest({ action: 'quotes', params: { symbols: 'AAPL' } });
  assert.equal(cachedRes.status, 200);
  assert.equal(calls.length, countBeforeCache, 'Cached quote should not trigger new fetches');
});

test('quotes endpoint enriches with Finnhub when key is supplied and falls back to Stooq on Yahoo failure', async () => {
  const svc = createMarketDataService({
    fetchImpl: async (url) => {
      if (url.includes('/v8/finance/chart/MSFT')) {
        return mockResponse({
          jsonData: {
            chart: {
              result: [
                {
                  meta: { regularMarketPrice: 410, chartPreviousClose: 405, longName: 'Microsoft', instrumentType: 'EQUITY' },
                  timestamp: [1700000000],
                  indicators: { quote: [{ close: [410] }] }
                }
              ]
            }
          }
        });
      }
      if (url.includes('/v1/finance/search?q=MSFT')) {
        return mockResponse({ jsonData: { quotes: [{ symbol: 'MSFT', sector: 'Technology', quoteType: 'EQUITY' }] } });
      }
      if (url.includes('finnhub.io/api/v1/quote?symbol=MSFT')) {
        return mockResponse({ jsonData: { c: 412.25, pc: 405.0, d: 7.25, dp: 1.79, h: 413, l: 404, t: 1700000100 } });
      }
      if (url.includes('finnhub.io/api/v1/stock/profile2?symbol=MSFT')) {
        return mockResponse({ jsonData: { name: 'Microsoft Corp', finnhubIndustry: 'Technology', currency: 'USD' } });
      }
      if (url.includes('query1.finance.yahoo.com') && url.includes('IBM')) {
        return mockResponse({ ok: false, status: 503 });
      }
      if (url.includes('stooq.com/q/l/?s=ibm.us')) {
        return mockResponse({
          textData: 'Symbol,Date,Time,Open,High,Low,Close,Volume\nIBM.US,2026-12-15,16:00:00,220.0,223.5,219.0,222.4,123456\n'
        });
      }
      throw new Error(`Unexpected URL: ${url}`);
    }
  });

  const fhRes = await svc.handleRequest({
    action: 'quotes',
    params: { symbols: 'MSFT' },
    headers: { 'x-finnhub-key': 'test-token' }
  });
  assert.equal(fhRes.status, 200);
  assert.equal(fhRes.data.quotes.MSFT.price, 412.25);
  assert.equal(fhRes.data.quotes.MSFT.source, 'finnhub+yahoo');

  const stooqRes = await svc.handleRequest({ action: 'quotes', params: { symbols: 'IBM' } });
  assert.equal(stooqRes.status, 200);
  assert.equal(stooqRes.data.quotes.IBM.price, 222.4);
  assert.equal(stooqRes.data.quotes.IBM.source, 'stooq');
});

test('history, search, treasury, and validation error paths work as expected', async () => {
  const svc = createMarketDataService({
    fetchImpl: async (url) => {
      if (url.includes('/v8/finance/chart/SPY')) {
        return mockResponse({
          jsonData: {
            chart: {
              result: [
                {
                  meta: { regularMarketPrice: 590, chartPreviousClose: 585 },
                  timestamp: [1735689600, 1738368000],
                  indicators: {
                    quote: [{ close: [580, 590] }],
                    adjclose: [{ adjclose: [579, 590] }]
                  }
                }
              ]
            }
          }
        });
      }
      if (url.includes('/v8/finance/chart/%5EIRX')) {
        return mockResponse({
          jsonData: {
            chart: {
              result: [{ meta: { regularMarketPrice: 4.35 }, timestamp: [1738368000], indicators: { quote: [{ close: [4.35] }] } }]
            }
          }
        });
      }
      if (url.includes('/v1/finance/search?q=VOO')) {
        return mockResponse({
          jsonData: {
            quotes: [
              { symbol: 'VOO', longname: 'Vanguard S&P 500 ETF', quoteType: 'ETF', exchDisp: 'NYSEArca' },
              { symbol: 'VOO261218C00500000', quoteType: 'OPTION' }
            ]
          }
        });
      }
      throw new Error('Provider down');
    }
  });

  const missingSyms = await svc.handleRequest({ action: 'quotes', params: {} });
  assert.equal(missingSyms.status, 400);

  const missingQ = await svc.handleRequest({ action: 'search', params: {} });
  assert.equal(missingQ.status, 400);

  const histRes = await svc.handleRequest({ action: 'history', params: { symbols: 'SPY', range: '5y', interval: '1mo' } });
  assert.equal(histRes.status, 200);
  assert.equal(histRes.data.series.SPY.bars.length, 2);
  assert.equal(histRes.data.series.SPY.source, 'yahoo');

  const searchRes = await svc.handleRequest({ action: 'search', params: { q: 'VOO' } });
  assert.equal(searchRes.status, 200);
  assert.equal(searchRes.data.results.length, 1);
  assert.equal(searchRes.data.results[0].sector, 'Funds / ETFs');

  const treasRes = await svc.handleRequest({ action: 'treasury' });
  assert.equal(treasRes.status, 200);
  assert.equal(treasRes.data.riskFreeRate, 0.0435);
  assert.equal(treasRes.data.source, 'yahoo');

  // Unknown action returns 400
  const badAct = await svc.handleRequest({ action: 'unknown' });
  assert.equal(badAct.status, 400);
});

test('local HTTP server serves index.html, API health, and blocks invalid paths', async () => {
  const port = 34567;
  const child = spawn(process.execPath, ['server/index.mjs'], {
    cwd: ROOT_DIR,
    env: { ...process.env, PORT: String(port), HOST: '127.0.0.1' },
    stdio: ['ignore', 'pipe', 'pipe']
  });

  try {
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Server startup timed out')), 4000);
      child.stdout.on('data', (chunk) => {
        if (String(chunk).includes(`http://localhost:${port}`)) {
          clearTimeout(timer);
          resolve();
        }
      });
      child.on('exit', (code) => {
        clearTimeout(timer);
        reject(new Error(`Server exited early with code ${code}`));
      });
    });

    const homeResp = await fetch(`http://127.0.0.1:${port}/`);
    assert.equal(homeResp.status, 200);
    const homeHtml = await homeResp.text();
    assert.ok(homeHtml.includes('Folio'));

    const healthResp = await fetch(`http://127.0.0.1:${port}/api/health`);
    assert.equal(healthResp.status, 200);
    const healthJson = await healthResp.json();
    assert.equal(healthJson.ok, true);

    const badQuotes = await fetch(`http://127.0.0.1:${port}/api/quotes`);
    assert.equal(badQuotes.status, 400);

    const disallowedExt = await fetch(`http://127.0.0.1:${port}/supabase/functions/market-data/index.ts`);
    assert.equal(disallowedExt.status, 404);
    const missingResp = await fetch(`http://127.0.0.1:${port}/does-not-exist.html`);
    assert.equal(missingResp.status, 404);
  } finally {
    child.kill('SIGTERM');
  }
});

test('index.html inline scripts parse cleanly and reference valid DOM IDs', async () => {
  const html = await fs.readFile(path.join(ROOT_DIR, 'index.html'), 'utf8');
  const scripts = [...html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/gi)];
  assert.ok(scripts.length >= 2);
  for (const match of scripts) {
    const code = match[1].trim();
    if (!code) continue;
    assert.doesNotThrow(() => new Function(code));
  }

  const bodyStart = html.indexOf('<body');
  const mainScriptStart = html.indexOf('<script>', bodyStart);
  const htmlPart = html.slice(0, mainScriptStart);
  const scriptPart = html.slice(mainScriptStart);

  const htmlIds = new Set([...htmlPart.matchAll(/\bid=['"]([^'"]+)['"]/g)].map(m => m[1]));
  const jsIds = [...new Set([...scriptPart.matchAll(/getElementById\(['"]([^'"]+)['"]\)/g)].map(m => m[1]))];
  const templateIds = new Set([...scriptPart.matchAll(/\bid=['"]([^'"\$]+)['"]/g)].map(m => m[1]));
  const missing = jsIds.filter(id => !htmlIds.has(id) && !templateIds.has(id));
  assert.deepEqual(missing, []);
});

test('US market clock in index.html handles sessions, holidays, early closes, and DST', async () => {
  const html = await fs.readFile(path.join(ROOT_DIR, 'index.html'), 'utf8');
  const start = html.indexOf('let edgeMarketOverride = null;');
  const end = html.indexOf('function renderMarketStatusPill()', start);
  assert.ok(start > 0 && end > start, 'Expected US market clock functions in index.html');

  const clockSnippet = html.slice(start, end);
  const buildClock = new Function(`${clockSnippet}\nreturn { computeUSMarketStatus, setOverride: (v) => { edgeMarketOverride = v; } };`);
  const { computeUSMarketStatus, setOverride } = buildClock();

  // Wed Dec 16, 2026 7:51 PM EST (2026-12-17T00:51:00Z) -> After-hours
  const afterHours = computeUSMarketStatus(new Date('2026-12-17T00:51:00Z'));
  assert.equal(afterHours.state, 'extended');
  assert.equal(afterHours.label, 'US markets closed');
  assert.match(afterHours.sub, /^After-hours · 7:51 PM EST$/);

  // Wed Dec 16, 2026 8:00 PM EST (2026-12-17T01:00:00Z) -> Overnight closed
  const overnight = computeUSMarketStatus(new Date('2026-12-17T01:00:00Z'));
  assert.equal(overnight.state, 'closed');
  assert.equal(overnight.sub, 'Opens Thu 9:30 AM EST');

  // Thu Dec 17, 2026 8:00 AM EST (13:00Z) -> Pre-market
  const preMarket = computeUSMarketStatus(new Date('2026-12-17T13:00:00Z'));
  assert.equal(preMarket.state, 'extended');
  assert.equal(preMarket.label, 'Pre-market');
  assert.match(preMarket.sub, /^Opens in 1h 30m/);

  // Thu Dec 17, 2026 10:30 AM EST (15:30Z) -> Regular live
  const live = computeUSMarketStatus(new Date('2026-12-17T15:30:00Z'));
  assert.equal(live.state, 'live');
  assert.equal(live.label, 'US markets live');
  assert.equal(live.sub, 'Regular · Closes in 5h 30m');

  // Thu Dec 24, 2026 12:00 PM EST (17:00Z) -> Early close at 1:00 PM EST
  const earlyClose = computeUSMarketStatus(new Date('2026-12-24T17:00:00Z'));
  assert.equal(earlyClose.state, 'live');
  assert.equal(earlyClose.sub, 'Early close · Closes in 1h');

  // Fri Dec 25, 2026 12:00 PM EST (17:00Z) -> Christmas Day holiday -> Mon 9:30 AM EST
  const christmas = computeUSMarketStatus(new Date('2026-12-25T17:00:00Z'));
  assert.equal(christmas.state, 'closed');
  assert.equal(christmas.sub, 'Christmas Day · Reopens Mon 9:30 AM EST');

  // Fri Jul 3, 2026 12:00 PM EDT (16:00Z) -> Observed Independence Day holiday
  const july4Obs = computeUSMarketStatus(new Date('2026-07-03T16:00:00Z'));
  assert.equal(july4Obs.state, 'closed');
  assert.match(july4Obs.sub, /^Independence Day · Reopens Mon 9:30 AM EDT$/);

  // Fri Mar 6, 2026 8:30 PM EST (Sat 01:30Z) -> crosses DST spring-forward to Mon Mar 9 EDT
  const dstTransition = computeUSMarketStatus(new Date('2026-03-07T01:30:00Z'));
  assert.equal(dstTransition.state, 'closed');
  assert.equal(dstTransition.sub, 'Opens Mon 9:30 AM EDT');

  // Finnhub override applies on matching ET date when closed without active session, but not after midnight
  const testInstant = new Date('2026-12-17T16:00:00Z');
  setOverride({
    status: { exchange: 'US', isOpen: false, session: null, holiday: 'National Day of Mourning', timezone: 'America/New_York' },
    fetchedAt: testInstant.getTime() - 60_000,
    etDateKey: '2026-12-17'
  });
  const overridden = computeUSMarketStatus(testInstant);
  assert.equal(overridden.state, 'closed');
  assert.match(overridden.sub, /^National Day of Mourning · Reopens Fri 9:30 AM EST$/);

  setOverride({
    status: { exchange: 'US', isOpen: false, session: null, holiday: 'Stale Holiday', timezone: 'America/New_York' },
    fetchedAt: testInstant.getTime() - 60_000,
    etDateKey: '2026-12-16'
  });
  const staleDate = computeUSMarketStatus(testInstant);
  assert.equal(staleDate.state, 'live');
});

test('Supabase Edge Functions parse cleanly without TypeScript syntax errors', async () => {
  const edgeFiles = [
    path.join(ROOT_DIR, 'supabase/functions/stock-quotes/index.ts'),
    path.join(ROOT_DIR, 'supabase/functions/market-data/index.ts')
  ];
  for (const file of edgeFiles) {
    const source = await fs.readFile(file, 'utf8');
    const stripped = stripTypeScriptTypes(source, { mode: 'strip' });
    assert.ok(stripped.length > 0, `Expected non-empty output for ${file}`);
  }
});

test('index.html portfolio accounting (FIFO/LIFO/AVG), search catalog, history synthesis, and risk engine work accurately', async () => {
  const html = await fs.readFile(path.join(ROOT_DIR, 'index.html'), 'utf8');
  const start = html.indexOf('const fmtUSD = (n) =>');
  const end = html.indexOf('function renderKPIs(pData)', start);
  assert.ok(start > 0 && end > start, 'Expected core financial engine in index.html');

  const engineSnippet = html.slice(start, end);
  const buildEngine = new Function(
    'window',
    'document',
    'localStorage',
    'fetch',
    'd3',
    'MARKET_DATA_FUNCTION_URL',
    'STOCK_QUOTES_FUNCTION_URL',
    'SUPABASE_KEY',
    `${engineSnippet}
    return {
      SECURITY_META,
      PORTFOLIO_PRESETS,
      state,
      MarketClient,
      computePortfolio,
      computePortfolioRiskStats,
      computeNotifications
    };`
  );

  const mockWindow = { showToast: () => {} };
  const mockDoc = { getElementById: () => null };
  const mockStorage = new Map();
  const mockLocalStorage = {
    getItem: (k) => mockStorage.get(k) ?? null,
    setItem: (k, v) => mockStorage.set(k, String(v)),
    removeItem: (k) => mockStorage.delete(k)
  };
  const noop = async () => ({ ok: false });

  const eng = buildEngine(
    mockWindow,
    mockDoc,
    mockLocalStorage,
    noop,
    {},
    'https://example.supabase.co/functions/v1/market-data',
    'https://example.supabase.co/functions/v1/stock-quotes',
    'anon-key'
  );

  // 1. Catalog search prioritizes exact symbol & matches by company name
  const exactNvda = eng.MarketClient.searchLocal('nvda');
  assert.equal(exactNvda[0].symbol, 'NVDA');
  const byName = eng.MarketClient.searchLocal('Microsoft');
  assert.ok(byName.some(x => x.symbol === 'MSFT'));

  // 2. Synthesized OHLCV history + quarterly dividends are anchored to current quote price
  const synth = eng.MarketClient.synthesizeAnchoredHistory('AAPL', '1y');
  assert.ok(synth.bars.length >= 200);
  assert.equal(synth.bars[synth.bars.length - 1].close, eng.SECURITY_META.AAPL.price);
  assert.ok(synth.dividends.length >= 3);

  // 3. Multi-method accounting (FIFO vs LIFO vs AVG) on mixed buy/sell lots
  eng.state.transactions = [
    { id: 1, ticker: 'MOS', date: '2026-01-10', action: 'Buy', shares: 100, price: 20.00 },
    { id: 2, ticker: 'MOS', date: '2026-06-10', action: 'Buy', shares: 100, price: 30.00 },
    { id: 3, ticker: 'MOS', date: '2026-10-10', action: 'Sell', shares: 100, price: 25.00 }
  ];
  eng.state.selectedTickers = new Set(['MOS']);

  eng.state.settings.accountingMethod = 'FIFO';
  const fifo = eng.computePortfolio();
  assert.equal(fifo.openHoldings[0].shares, 100);
  assert.equal(fifo.openHoldings[0].costBasis, 3000); // $30 lot remains under FIFO
  assert.equal(fifo.ytdStRealized, 500); // Sold $20 lot @ $25 -> +$500

  eng.state.settings.accountingMethod = 'LIFO';
  const lifo = eng.computePortfolio();
  assert.equal(lifo.openHoldings[0].shares, 100);
  assert.equal(lifo.openHoldings[0].costBasis, 2000); // $20 lot remains under LIFO
  assert.equal(lifo.ytdStRealized, -500); // Sold $30 lot @ $25 -> -$500

  eng.state.settings.accountingMethod = 'AVG';
  const avg = eng.computePortfolio();
  assert.equal(avg.openHoldings[0].shares, 100);
  assert.equal(avg.openHoldings[0].costBasis, 2500); // Avg cost $25 remains
  assert.equal(avg.ytdStRealized, 0); // Sold @ $25 avg -> $0

  // 4. Quarter-end snapshot filter excludes later trades
  const q1Snap = eng.computePortfolio('2026-03-31');
  assert.equal(q1Snap.openHoldings[0].shares, 100);
  assert.equal(q1Snap.openHoldings[0].costBasis, 2000);

  // 5. Risk & correlation matrix exposes covariance & positive metrics across presets
  eng.state.transactions = JSON.parse(JSON.stringify(eng.PORTFOLIO_PRESETS.growth.transactions));
  eng.state.selectedTickers = new Set(eng.PORTFOLIO_PRESETS.growth.selectedTickers);
  const growthPort = eng.computePortfolio();
  const risk = eng.computePortfolioRiskStats(growthPort.selectedOpen);
  assert.equal(risk.tickers.length, 6);
  assert.equal(risk.covMat.length, 6);
  assert.ok(risk.annVol > 0 && risk.effBets > 1);

  // 6. Notifications compute trigger & dividend alerts dynamically
  eng.state.watchlist = [{ ticker: 'NVDA', targetPrice: 9999 }];
  const alerts = eng.computeNotifications(growthPort);
  assert.ok(alerts.some(a => a.id === 'wl-hit-NVDA'));
});

test('index.html applyLiveQuotes normalizes decimal vs percent-point changes and 52W ranges', async () => {
  const html = await fs.readFile(path.join(ROOT_DIR, 'index.html'), 'utf8');
  assert.ok(html.includes('id="cmdk-modal"'));
  assert.ok(html.includes('id="stock-modal"'));
  assert.ok(html.includes('id="panel-watchlist"'));
  assert.ok(html.includes('id="tx-quick-form"'));
  assert.ok(html.includes('id="reb-table-body"'));
  assert.ok(html.includes('id="rc-opt-grid"'));

  const start = html.indexOf('window.getTrackedTickers = function getTrackedTickers()');
  const end = html.indexOf('function parseBrokerCsvText(text)', start);
  assert.ok(start > 0 && end > start, 'Expected applyLiveQuotes block in index.html');

  const quoteSnippet = html.slice(start, end);
  const SECURITY_META = { AAPL: { name: 'Apple Inc.', sector: 'Technology', price: 242.5, annualDiv: 1.0, qHistory: [0, 0, 0, 0, 0] } };
  const state = {
    transactions: [{ ticker: 'AAPL' }],
    watchlist: [{ ticker: 'NVDA' }],
    customSectors: {}
  };
  let refreshedText = '';
  let updatedCount = 0;
  const mockDoc = {
    getElementById: (id) => id === 'last-refreshed-label'
      ? { set textContent(v) { refreshedText = v; } }
      : null
  };

  const runQuotes = new Function(
    'window',
    'document',
    'SECURITY_META',
    'state',
    'getEasternDateParts',
    'ymdKey',
    'renderMarketStatusPill',
    'updateAll',
    quoteSnippet
  );
  const mockWin = {};
  runQuotes(
    mockWin,
    mockDoc,
    SECURITY_META,
    state,
    () => ({ year: 2026, month: 12, day: 17 }),
    () => '2026-12-17',
    () => {},
    () => { updatedCount += 1; }
  );

  assert.deepEqual(mockWin.getTrackedTickers(), ['AAPL', 'NVDA']);

  // Decimal changePct from /api/quotes + fiftyTwoWeekHigh/Low
  mockWin.applyLiveQuotes({
    AAPL: { price: 250.0, prevClose: 240.0, changePct: 0.041667, fiftyTwoWeekHigh: 260, fiftyTwoWeekLow: 180 },
    NVDA: { price: 155.0, changePct: 0.025, name: 'NVIDIA Corp.', fiftyTwoWeekHigh: 165, fiftyTwoWeekLow: 90 }
  }, 'local-proxy');

  assert.equal(SECURITY_META.AAPL.price, 250);
  assert.ok(Math.abs(SECURITY_META.AAPL.dayChangePct - ((250 - 240) / 240) * 100) < 1e-6);
  assert.equal(SECURITY_META.AAPL.fiftyTwoWeekHigh, 260);
  assert.ok(Math.abs(SECURITY_META.NVDA.dayChangePct - 2.5) < 1e-6);

  // Percentage-point changePct from Finnhub edge stock-quotes
  mockWin.applyLiveQuotes({ TSLA: { price: 390.0, changePct: 3.25 } }, 'finnhub');
  assert.equal(SECURITY_META.TSLA.dayChangePct, 3.25);
  assert.ok(refreshedText.includes('Live (finnhub)'));
  assert.equal(updatedCount, 2);
});
