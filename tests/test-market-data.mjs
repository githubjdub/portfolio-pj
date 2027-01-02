import test from 'node:test';
import { PORTFOLIO_PRESETS } from './legacy-portfolios.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { stripTypeScriptTypes } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { sourceFiles, sourceHash } from '../scripts/web-sources.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
// The page and all its code as one text: index.html, then src/ in the order it is built.
const scriptFiles = (dir = '') => sourceFiles(ROOT_DIR).filter(f => f.startsWith(`src/${dir}`) && f.endsWith('.js'));
const pageSource = () => ['index.html', ...scriptFiles()].map(f => readFileSync(path.join(ROOT_DIR, f), 'utf8')).join('\n');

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

// The price function the site asks, run here as it is, with a stand-in for the internet.
const priceService = ({ fetchImpl }) => {
  let answer;
  const code = stripTypeScriptTypes(readFileSync(path.join(ROOT_DIR, 'supabase/functions/market-data/index.ts'), 'utf8'), { mode: 'strip' }).replace(/^export \{\};/m, 'return { normalizeSector, normalizeSymbol };');
  const inside = new Function('Deno', 'fetch', code)({ serve: (fn) => { answer = fn; }, env: { get: () => undefined } }, fetchImpl);
  const handleRequest = async ({ action, params = {}, headers = {} }) => { const r = await answer(new Request(`https://prices.test/?${new URLSearchParams({ action, ...params })}`, { headers })); return { status: r.status, data: await r.json() }; };
  return { ...inside, handleRequest };
};

// An on-demand file runs from top to bottom, often when Folio already knows who the member is. If a line that runs right away needs
// something further down, the file stops there and its page stays blank. Here every name from outside the file answers with something.
test('On-demand files load to the end when Folio already knows everything', () => {
  const plain = new Set(vm.runInNewContext('Object.getOwnPropertyNames(globalThis)'));   // JavaScript's own names, without the browser's
  const anything = new Proxy(function () {}, {
    get: (_, key) => key === Symbol.toPrimitive ? () => 1 : key === Symbol.iterator ? () => [].values() : anything,
    apply: () => anything, construct: () => anything, set: () => true
  });
  for (const name of ['tools', 'arena', 'member', 'studio', 'gifts', 'month', 'talk', 'tour']) {
    const after = [], known = new Proxy({}, {
      has: (_, key) => !plain.has(key), set: () => true,
      get: (_, key) => key === Symbol.unscopables ? undefined : key === 'queueMicrotask' ? (draw) => after.push(draw) : anything
    });
    const code = readFileSync(path.join(ROOT_DIR, `app/${name}.js`), 'utf8');
    assert.doesNotThrow(() => { new Function('known', `with (known) { ${code}\n}`)(known); after.forEach(draw => draw()); }, `app/${name}.js stopped halfway`);
  }
});

test('normalizeSymbol and normalizeSector normalize inputs consistently', () => {
  const { normalizeSector, normalizeSymbol } = priceService({});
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
  const svc = priceService({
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

  const svc = priceService({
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
  const svc = priceService({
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
  const svc = priceService({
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

test('The page: every element the code looks up exists, and the built files match the source', async () => {
  const html = readFileSync(path.join(ROOT_DIR, 'index.html'), 'utf8'), js = scriptFiles().map(f => readFileSync(path.join(ROOT_DIR, f), 'utf8')).join('\n');
  for (const [, code] of html.matchAll(/<script>([\s\S]*?)<\/script>/g)) assert.doesNotThrow(() => new Function(code));
  const ids = new Set([...(html + js).matchAll(/\bid=['"]([^'"$]+)['"]/g)].map(m => m[1]));
  assert.deepEqual([...new Set([...js.matchAll(/getElementById\(['"]([^'"]+)['"]\)/g)].map(m => m[1]))].filter(id => !ids.has(id)), []);

  const built = JSON.parse(readFileSync(path.join(ROOT_DIR, 'app/build.json'), 'utf8'));
  assert.equal(built.source, sourceHash(ROOT_DIR), 'The source changed since the last build. Run: npm run build');
  const core = readFileSync(path.join(ROOT_DIR, 'app/core.js'), 'utf8');
  for (const [name, v] of Object.entries(built.versions)) {
    if (['core', 'vendor', 'app'].includes(name)) assert.ok(html.includes(`app/${name}.${name === 'app' ? 'css' : 'js'}?v=${v}"`), `index.html asks for the current ${name}`);
    else { assert.ok(core.includes(v), `core.js asks for the current ${name}.js`); assert.ok(readFileSync(path.join(ROOT_DIR, `app/${name}.js`), 'utf8').startsWith(`if(!folioFile("${name}","${v}"))`)); }
  }
  assert.ok(!/<script[^>]+src="https?:/.test(html), 'the page loads no scripts from other sites');
});

test('Pages loaded on demand: the first page never calls into a file that may not be there yet', () => {
  // These draw or bind a page that has already loaded, behind waitForPage() or needPage().
  const allowed = new Set(['src/app/10a-tours.js', 'src/app/14-actions.js', 'src/app/17c-gifts.js', 'src/app/17e-month.js', 'src/app/17g-friends.js', 'src/app/22-feed.js', 'src/app/22e-compare.js', 'src/app/22f-stock-talk.js', 'src/app/29-share.js']);
  const core = scriptFiles('app/').filter(f => !allowed.has(f)).map(f => [f, readFileSync(path.join(ROOT_DIR, f), 'utf8')]);
  assert.equal(scriptFiles('arena/').at(-1), 'src/arena/arena.js', 'arena.js draws as soon as it is read, so the files it draws with come before it');
  for (const dir of ['tools/', 'arena/', 'member/', 'studio/', 'gifts/', 'month/', 'talk/', 'tour/']) for (const f of scriptFiles(dir)) {
    for (const [, name] of readFileSync(path.join(ROOT_DIR, f), 'utf8').matchAll(/^(?:async )?(?:function|const|let) (\w+)/gm)) {
      // (a local name that happens to match is fine)
      for (const [where, text] of core) if (!new RegExp(`(?:function |[(,{] ?|const |let )${name}\\b(?! ?\\()|${name} = `).test(text)) assert.ok(!new RegExp(`(?<![\\w.$'"-])${name}\\(`).test(text), `${where} calls ${name}(), which lives in ${f}`);
    }
  }
  // Any two of them can end up on the same visit, next to the first page's own code. A name declared twice stops the second file from starting.
  const seen = new Map(); for (const f of scriptFiles()) for (const [, name] of readFileSync(path.join(ROOT_DIR, f), 'utf8').matchAll(/^(?:async )?(?:function\*?|const|let|class) (\w+)/gm)) { assert.ok(!seen.has(name), `${name} is in ${seen.get(name)} and in ${f}`); seen.set(name, f); }
});

// What a file's code reaches for by name without asking whether it's there. One that's missing stops everything after it.
const reachesFor = (text) => [...text.matchAll(/getElementById\('([\w-]+)'\)\./g)].map(m => m[1])
  .concat([...text.matchAll(/\bon\('([\w-]+)', '\w+'/g)].map(m => m[1]), [...text.matchAll(/\[((?:'[\w-]+',? ?)+)\]\.forEach\(\(?id\b/g)].flatMap(m => m[1].match(/[\w-]+/g)));
test('Nothing listens to a part of the page that’s gone, and no function takes the place of another by having its name', () => {
  const files = scriptFiles().map(f => [f, readFileSync(path.join(ROOT_DIR, f), 'utf8')]), all = files.map(f => f[1]).join('\n');
  const there = new Set([...`${readFileSync(path.join(ROOT_DIR, 'index.html'), 'utf8')}\n${all}`.matchAll(/\bid="([\w-]+)"/g)].map(m => m[1]).concat([...all.matchAll(/\.id = '([\w-]+)'/g)].map(m => m[1]))); let n = 0;
  for (const [f, text] of files) for (const id of reachesFor(text)) { n++; assert.ok(there.has(id), `${f} uses #${id}, which isn’t on any page`); }
  assert.ok(n > 500, `${n} looked at`); assert.deepEqual(reachesFor("getElementById('a-b').value; on('c', 'click', f); ['d', 'e-f'].forEach(id => on(id, 'input', f)); getElementById('g')?.x;"), ['a-b', 'c', 'd', 'e-f']);
  // Two functions with one name in the same part of a file: the second quietly replaces the first.
  for (const [f, text] of files) for (const part of text.split(/^\}.*$/m)) { const seen = new Set(); for (const [, deep, name] of part.matchAll(/^( {0,2})(?:async )?function\*? (\w+)\(/gm)) { assert.ok(!seen.has(deep + name), `${name}() is in ${f} twice`); seen.add(deep + name); } }
});

test('US market clock handles sessions, holidays, early closes, and DST', async () => {
  const html = pageSource();
  const start = html.indexOf('let edgeMarketOverride = null;');
  const end = html.indexOf('function renderMarketStatusPill()', start);
  assert.ok(start > 0 && end > start, 'Expected US market clock functions in index.html');

  const clockSnippet = html.slice(start, end);
  const buildClock = new Function(`${clockSnippet}\nreturn { computeUSMarketStatus, setOverride: (v) => { edgeMarketOverride = v; } };`);
  const { computeUSMarketStatus, setOverride } = buildClock();

  // Wed Dec 16, 2026 7:51 PM EST (2026-12-17T00:51:00Z) -> After-hours
  const afterHours = computeUSMarketStatus(new Date('2026-12-17T00:51:00Z'));
  assert.equal(afterHours.state, 'extended');
  assert.equal(afterHours.next, 'Opens Thu 9:30 AM EST');
  assert.equal(afterHours.label, 'US market closed');
  assert.match(afterHours.sub, /^After-hours · 7:51 PM EST$/);

  // Wed Dec 16, 2026 8:00 PM EST (2026-12-17T01:00:00Z) -> Overnight closed
  const overnight = computeUSMarketStatus(new Date('2026-12-17T01:00:00Z'));
  assert.equal(overnight.state, 'closed');
  assert.equal(overnight.sub, 'Opens Thu 9:30 AM EST');

  // Thu Dec 17, 2026 8:00 AM EST (13:00Z) -> Pre-market
  const preMarket = computeUSMarketStatus(new Date('2026-12-17T13:00:00Z'));
  assert.equal(preMarket.state, 'extended');
  assert.equal(preMarket.label, 'US market closed');
  assert.match(preMarket.sub, /^Opens in 1h 30m/);
  assert.equal(preMarket.next, 'Opens 9:30 AM EST');
  assert.equal(computeUSMarketStatus(new Date('2026-12-17T14:29:59Z')).state, 'extended');
  assert.equal(computeUSMarketStatus(new Date('2026-12-17T14:30:00Z')).next, 'Closes 4:00 PM EST');
  assert.equal(computeUSMarketStatus(new Date('2026-12-17T21:00:00Z')).state, 'extended');

  // Thu Dec 17, 2026 10:30 AM EST (15:30Z) -> Regular live
  const live = computeUSMarketStatus(new Date('2026-12-17T15:30:00Z'));
  assert.equal(live.state, 'live');
  assert.equal(live.label, 'US market open');
  assert.equal(live.sub, 'Regular · Closes in 5h 30m');

  // Thu Dec 24, 2026 12:00 PM EST (17:00Z) -> Early close at 1:00 PM EST
  const earlyClose = computeUSMarketStatus(new Date('2026-12-24T17:00:00Z'));
  assert.equal(earlyClose.state, 'live');
  assert.equal(earlyClose.next, 'Early close 1:00 PM EST');
  assert.equal(computeUSMarketStatus(new Date('2026-12-24T18:00:00Z')).next, 'Opens Mon 9:30 AM EST');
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
  const schedule = new Function(clockSnippet + '\nconst escapeHtml = String;\n' + cut('app/25-cloud.js', 'marketScheduleHtml') + '\nreturn marketScheduleHtml;')();
  const week = schedule(new Date('2026-12-24T18:00:00Z'));
  assert.equal(week.match(/<li>/g).length, 5);
  assert.match(week, /Dec 24.*1 PM.*Early close.*Dec 25.*Closed.*Christmas Day.*Dec 28/);
  assert.doesNotMatch(week, /Sat,|Sun,/);
  assert.match(schedule(new Date('2026-12-31T13:00:00Z')), /New Year's Day/);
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

test('Portfolio accounting (FIFO/LIFO/AVG), search catalog, price history, and risk engine work accurately', async () => {
  const html = pageSource();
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
    'location',
    `${engineSnippet}
    return {
      SECURITY_META,
      state,
      MarketClient, exchangeName,
      computePortfolio,
      heldLong,
      computePortfolioRiskStats,
      pastReturns,
      computeNotifications,
      getMeta,
      keepLastPrices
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
  let asked = 0, local = 0;
  const noop = async (url) => { if (/history/.test(url)) asked++; if (/^\/api\//.test(url)) local++; return { ok: false }; };
  const address = { hostname: 'folioanalyzer.com' };

  const eng = buildEngine(
    mockWindow,
    mockDoc,
    mockLocalStorage,
    noop,
    {},
    'https://example.supabase.co/functions/v1/market-data',
    'https://example.supabase.co/functions/v1/stock-quotes',
    'anon-key',
    address
  );

  // 1. Catalog search prioritizes exact symbol & matches by company name
  const exactNvda = eng.MarketClient.searchLocal('nvda');
  assert.equal(exactNvda[0].symbol, 'NVDA');
  const co = eng.MarketClient.searchLocal('co').map(x => x.symbol);
  assert.ok(co.indexOf('KO') < co.indexOf('AMT') || !co.includes('AMT'), 'Coca-Cola comes before every "… Corporation"');
  // What the online search found goes above names that only contain the text, and an exact symbol goes to the top.
  const online = ['COIN', 'COP', 'KO'].map(symbol => ({ symbol })), order = (q, remote, max = 10) => eng.MarketClient.orderMatches(q, eng.MarketClient.searchLocal(q), remote, max).map(x => x.symbol);
  const early = order('co', null), late = order('co', online);
  assert.ok(early.includes('KO') && !early.includes('AMZN') && !early.includes('AMT'), 'only sure matches show before the online results are in');
  assert.deepEqual(late.slice(0, early.length), early, 'rows already on screen stay where they are');
  assert.deepEqual(late.slice(early.length, early.length + 2), ['COIN', 'COP']);
  assert.equal(new Set(late).size, late.length, 'no stock is listed twice');
  assert.equal(order('cop', online)[0], 'COP');
  assert.deepEqual(order('zzzz', []), []);
  assert.deepEqual([eng.getMeta('ZZZZQ').name, eng.getMeta('ZZZZQ').exchange, eng.getMeta('ZZZZQ').placeholder], ['', '', true], 'a symbol we know nothing about gets no made-up name');
  assert.deepEqual(['NMS', 'NasdaqGS', 'NYSEArca', 'NYQ', 'NYSE American', 'OTC Markets OTCQB', 'CRYPTO', '', null, 'Toronto'].map(eng.exchangeName), ['Nasdaq', 'Nasdaq', 'NYSE Arca', 'NYSE', 'NYSE American', 'OTC', 'Crypto', '', '', 'Toronto']);
  const byName = eng.MarketClient.searchLocal('Microsoft');
  assert.ok(byName.some(x => x.symbol === 'MSFT'));

  // 2. Price history is only ever what the feed sent: nothing when it has nothing, the last real prices when a refresh
  // fails, and no asking again straight away.
  assert.deepEqual(await eng.MarketClient.fetchHistory(['AAPL'], '1y'), {});
  const lastYear = { source: 'yahoo', bars: [1, 2, 3].map(close => ({ close })) };
  eng.state.historyCache['KO:1y:1d'] = { data: lastYear, fetchedAt: Date.now() - 11 * 60_000 };
  assert.deepEqual(await eng.MarketClient.fetchHistory(['KO', 'AAPL'], '1y'), { KO: lastYear });
  assert.deepEqual(await eng.MarketClient.fetchHistory(['KO'], '1y'), { KO: lastYear });
  assert.equal(asked, 2, 'a miss is remembered for 30 seconds');
  eng.MarketClient.expireHistory('AAPL');
  await eng.MarketClient.fetchHistory(['KO', 'AAPL'], '1y');
  assert.equal(asked, 3, 'unless someone presses Try again');
  assert.equal(local, 0, 'visitors never ask for the price server that only runs on a developer’s machine');
  address.hostname = 'localhost'; eng.MarketClient.hasLocalApi = null; await eng.MarketClient.detectLocalApi(); assert.equal(local, 1);

  const Y = new Date().toLocaleDateString('en-CA', { timeZone: 'America/New_York' }).slice(0, 4);
  // 3. Multi-method accounting (FIFO vs LIFO vs AVG) on mixed buy/sell lots
  eng.state.transactions = [
    { id: 1, ticker: 'MOS', date: `${Y}-01-10`, action: 'Buy', shares: 100, price: 20.00 },
    { id: 2, ticker: 'MOS', date: `${Y}-06-10`, action: 'Buy', shares: 100, price: 30.00 },
    { id: 3, ticker: 'MOS', date: `${Y}-10-10`, action: 'Sell', shares: 100, price: 25.00 }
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
  assert.deepEqual(lifo.sales.map(x => [x.bought, x.sold, x.proceeds, x.basis, x.gain, x.long]), [[`${Y}-06-10`, `${Y}-10-10`, 2500, 3000, -500, false]]);

  eng.state.settings.accountingMethod = 'AVG';
  const avg = eng.computePortfolio();
  assert.equal(avg.openHoldings[0].shares, 100);
  assert.equal(avg.openHoldings[0].costBasis, 2500); // Avg cost $25 remains
  assert.equal(avg.ytdStRealized, 0); // Sold @ $25 avg -> $0

  // Long-term is more than a year, and a year to the day isn't. Selling more than was ever bought is marked, with no made-up gain.
  assert.deepEqual([['2025-01-10', '2026-01-10'], ['2025-01-10', '2026-01-11'], ['2024-02-29', '2025-03-01']].map(([from, to]) => eng.heldLong(from, to)), [false, true, true]);
  const kept = eng.state.transactions;
  eng.state.settings.accountingMethod = 'FIFO';
  eng.state.transactions = [{ id: 1, ticker: 'MOS', date: `${Y}-01-10`, action: 'Buy', shares: 4, price: 20 }, { id: 2, ticker: 'MOS', date: `${Y}-02-10`, action: 'Sell', shares: 10, price: 25 }];
  assert.deepEqual(eng.computePortfolio().sales.map(x => [x.shares, x.basis, x.gain, Boolean(x.missing)]), [[4, 80, 20, false], [6, null, 0, true]]);
  // Without a price paid there's no gain, no loss and no tax to count, whatever price was saved with the trade. What it's worth still counts.
  for (const [blind, method] of [[{ price: 0 }, 'FIFO'], [{ price: 25, priceUnknown: true }, 'FIFO'], [{ price: 25, priceUnknown: true }, 'AVG']]) {
    eng.state.settings.accountingMethod = method;
    eng.state.transactions = [{ id: 1, ticker: 'MOS', date: `${Y}-01-10`, action: 'Buy', shares: 10, ...blind }];
    let p = eng.computePortfolio(), h = p.openHoldings[0];
    assert.deepEqual([h.noCost, h.partCost, h.costBasis, h.unrealizedPnL, h.priceReturn, p.totalBuyCapital, p.investmentProfit - p.totalDivEarned, p.noCost], [true, false, 0, 0, 0, 0, 0, ['MOS']], 'nothing made, nothing lost');
    assert.ok((h.marketValue > 0 || !blind.price) && p.totalSelectedMV === h.marketValue && p.totalKnownMV === 0);
    assert.deepEqual(p.taxLots.map(l => [l.noCost, l.basis, l.pnl]), [[true, null, 0]]);
    eng.state.transactions.push({ id: 2, ticker: 'MOS', date: `${Y}-02-10`, action: 'Buy', shares: 10, price: 20 }, { id: 3, ticker: 'MOS', date: `${Y}-03-10`, action: 'Sell', shares: 5, price: 30 });
    p = eng.computePortfolio(); h = p.openHoldings[0];
    assert.deepEqual([h.noCost, h.partCost, h.shares, h.knownShares, h.costBasis, h.avgBuy], [false, true, 15, 10, 200, 20], `${method}: only the purchase with a price has a cost`);
    assert.ok(Math.abs(h.unrealizedPnL - (10 * h.price - 200)) < 1e-9);
    assert.deepEqual(p.sales.map(x => [x.shares, x.basis, x.gain, x.noCost]), [[5, null, 0, true]], 'a sale of shares without a cost has no gain');
    assert.equal(p.ytdStRealized, 0);
    assert.ok(Math.abs(p.investmentProfit - p.totalDivEarned - h.unrealizedPnL) < 1e-9, 'the total made is the sum of what is known');
  }
  eng.state.transactions = kept; eng.state.settings.accountingMethod = 'AVG';

  // 4. Quarter-end snapshot filter excludes later trades
  const q1Snap = eng.computePortfolio(`${Y}-03-31`);
  assert.equal(q1Snap.openHoldings[0].shares, 100);
  assert.equal(q1Snap.openHoldings[0].costBasis, 2000);

  // 5. Risk figures come from real monthly returns only, and say so when there are none
  eng.state.transactions = JSON.parse(JSON.stringify(PORTFOLIO_PRESETS.growth.transactions));
  eng.state.selectedTickers = new Set(PORTFOLIO_PRESETS.growth.selectedTickers);
  const growthPort = eng.computePortfolio(), held = growthPort.selectedOpen;
  assert.equal(held.length, 6);
  const none = eng.computePortfolioRiskStats(held);
  assert.equal(none.months, 0);
  assert.equal(none.leftOut.length, 6);
  // The market goes up 4% and down 2% in turn. The first stock moves twice as much, the rest exactly with it.
  const market = (n) => Array.from({ length: n }, (_, i) => i % 2 ? -0.02 : 0.04);
  eng.pastReturns.set('SPY', { rets: market(118) });
  held.forEach((h, i) => eng.pastReturns.set(h.ticker, { rets: market(118).map(r => i ? r : r * 2) }));
  eng.pastReturns.set(held[5].ticker, { rets: market(10) });
  const risk = eng.computePortfolioRiskStats(held), first = held[0].weight / (growthPort.selectedOpen.reduce((s, h) => s + h.weight, 0) - held[5].weight);
  assert.equal(risk.months, 60);
  assert.deepEqual(risk.leftOut, [held[5].ticker]);
  assert.equal(risk.tickers.length, 5);
  assert.ok(Math.abs(risk.beta - (1 + first)) < 1e-9, 'twice the market for that share of the money');
  assert.ok(Math.abs(risk.avgCorr - 1) < 1e-9 && Math.abs(risk.divRatio - 1) < 1e-9, 'everything moves as one, so spreading out does nothing');
  assert.ok(Math.abs(risk.spyRet - ((1.04 * 0.98) ** 6 - 1)) < 1e-9, 'returns are compounded');
  assert.ok(Math.abs(risk.assets.reduce((s, a) => s + a.riskContribPct, 0) - 100) < 1e-6);

  // 6. A price alert needs a live price. A missing or remembered one never sets it off.
  eng.state.watchlist = [{ ticker: 'NVDA', targetPrice: 9999 }];
  const hit = () => eng.computeNotifications(growthPort).some(a => a.id === 'wl-hit-NVDA');
  assert.equal(hit(), false);
  Object.assign(eng.SECURITY_META.NVDA, { price: 180, live: true });
  assert.equal(hit(), true);

  // 7. Until a live price arrives: the last real one seen on this device, else the last trade, else nothing
  eng.state.transactions = [{ id: 1, ticker: 'KO', date: `${Y}-01-05`, action: 'Buy', shares: 1, price: 60 }];
  assert.equal(eng.getMeta('KO').price, 60);
  assert.equal(eng.getMeta('AMD').price, 0);
  Object.assign(eng.SECURITY_META.KO, { price: 71.5, live: true });
  Object.assign(eng.SECURITY_META.MSFT, { price: 500, live: true });
  eng.keepLastPrices();
  assert.deepEqual(JSON.parse(mockStorage.get('folio_last_prices')), { KO: 71.5, NVDA: 180 }, 'only what someone owns or watches');
  const nextVisit = buildEngine(mockWindow, mockDoc, mockLocalStorage, noop, {}, '', '', '');
  assert.equal(nextVisit.getMeta('KO').price, 71.5);
  assert.ok(!nextVisit.getMeta('KO').live);
});

test('Monthly returns: one price per calendar month, dividends included, never past a gap or into this month', () => {
  const html = pageSource();
  const helpers = new Function('TODAY_STR', `${html.slice(html.indexOf('function shiftDate('), html.indexOf('function computeSeriesMetrics('))}
    ${html.slice(html.indexOf('function sampleMean('), html.indexOf('// =====', html.indexOf('function sampleCov(')))}
    ${html.slice(html.indexOf('const RISK_MONTHS'), html.indexOf('// How the holdings moved'))}
    return { monthReturns, monthEnds, monthName, yearlyGrowth, yearlySwing, pastReturns, nameList };`);
  const at = (today) => helpers(today), page = at('2026-12-22');
  const bar = (iso, adjClose, close = adjClose) => ({ ts: Date.parse(iso), date: iso.slice(0, 10), close, adjClose });
  const near = (got, want) => { assert.equal(got?.length, want.length); got.forEach((v, i) => assert.ok(Math.abs(v - want[i]) < 1e-9, `${got} vs ${want}`)); };
  // New York bars, with a second one for the month in progress. The dividend-adjusted price counts, not the plain one.
  const ny = [bar('2026-08-01T04:00:00Z', 100, 103), bar('2026-09-01T04:00:00Z', 110, 112), bar('2026-10-01T04:00:00Z', 99, 100), bar('2026-11-01T04:00:00Z', 108.9), bar('2026-12-01T05:00:00Z', 500), bar('2026-12-22T21:00:00Z', 900)];
  near(page.monthReturns(ny), [0.1, -0.1, 0.1]);
  // Exchanges ahead of UTC stamp the 1st on the evening before.
  near(page.monthReturns([bar('2026-08-31T15:00:00Z', 100), bar('2026-09-30T15:00:00Z', 105), bar('2026-10-31T15:00:00Z', 84), bar('2026-11-30T15:00:00Z', 1)]), [0.05, -0.2]);
  // A missing month cuts the history there; prices that stopped before last month give nothing.
  near(page.monthReturns([bar('2026-06-01T04:00:00Z', 50), bar('2026-07-01T04:00:00Z', 60), bar('2026-09-01T04:00:00Z', 110), bar('2026-10-01T04:00:00Z', 99), bar('2026-11-01T04:00:00Z', 108.9)]), [-0.1, 0.1]);
  assert.equal(page.monthReturns(ny.slice(0, 3)), null);
  assert.equal(page.monthReturns([]), null);
  // On January 1 the last full month is December of the year before.
  near(at('2027-01-01').monthReturns([bar('2026-11-01T04:00:00Z', 100), bar('2026-12-01T05:00:00Z', 120), bar('2026-12-31T21:00:00Z', 120)]), [0.2]);
  assert.deepEqual(page.monthEnds(2).map(page.monthName), ['Sep 2026', 'Oct 2026', 'Nov 2026']);
  assert.deepEqual(at('2027-01-01').monthEnds(1).map(page.monthName), ['Nov 2026', 'Dec 2026']);
  // Down by half and then doubled is back where it started, not up.
  assert.ok(Math.abs(page.yearlyGrowth([-0.5, 1])) < 1e-12);
  page.pastReturns.set('NEW', { rets: Array(11).fill(0.01) });
  assert.equal(page.yearlySwing('NEW'), null);
  assert.equal(page.nameList(['A']), 'A');
  assert.equal(page.nameList(['A', 'B', 'C', 'D', 'E', 'F']), 'A, B, C, and 3 more');
});

test('Accounts, dividends from real holdings, and upgrade from the old demo data', async () => {
  const html = pageSource();
  const snippet = html.slice(html.indexOf('const fmtUSD = (n) =>'), html.indexOf('function renderKPIs(pData)'));
  const store = new Map();
  const ls = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: (k) => store.delete(k) };
  const boot = () => new Function('window', 'document', 'localStorage', 'fetch', 'd3', 'MARKET_DATA_FUNCTION_URL', 'STOCK_QUOTES_FUNCTION_URL', 'SUPABASE_KEY',
    `${snippet}\nreturn { state, computePortfolio, StorageEngine, shiftDate, TODAY_STR, SECURITY_META };`)({}, { getElementById: () => null }, ls, async () => ({ ok: false }), {}, '', '', '');

  const e = boot();
  // A newcomer starts with nothing.
  assert.equal(e.StorageEngine.load(), false);
  assert.equal(e.state.transactions.length + e.state.watchlist.length, 0);
  assert.equal(e.computePortfolio().totalSelectedMV, 0);

  // Selling in one account must not use up cheaper shares held in another.
  const ago = (years) => e.shiftDate(e.TODAY_STR, { years: -years });
  e.state.accounts = [{ id: 'b', name: 'Brokerage', type: 'brokerage' }, { id: 'r', name: 'Roth IRA', type: 'roth' }];
  e.state.transactions = [
    { id: 1, account: 'b', ticker: 'MOS', date: ago(3), action: 'Buy', shares: 100, price: 10 },
    { id: 2, account: 'r', ticker: 'MOS', date: ago(2), action: 'Buy', shares: 100, price: 30 },
    { id: 3, account: 'r', ticker: 'MOS', date: e.TODAY_STR, action: 'Sell', shares: 60, price: 35 }
  ];
  e.state.selectedTickers = new Set(['MOS']);
  for (const method of ['FIFO', 'LIFO', 'AVG']) {
    e.state.settings.accountingMethod = method;
    const all = e.computePortfolio();
    assert.equal(all.openHoldings[0].shares, 140);
    assert.equal(all.openHoldings[0].costBasis, 100 * 10 + 40 * 30, method);
    assert.equal(all.openHoldings[0].realizedPnL, 60 * 5, method);
    assert.equal(all.ytdLtRealized + all.ytdStRealized, 0, 'Roth sales are not taxable gains');
    const parts = ['b', 'r'].map(id => e.computePortfolio(null, id));
    assert.equal(parts[0].openHoldings[0].shares, 100);
    assert.equal(parts[1].openHoldings[0].shares, 40);
    assert.ok(Math.abs(parts[0].totalSelectedMV + parts[1].totalSelectedMV - all.totalSelectedMV) < 1e-9);
    assert.ok(Math.abs(parts[0].investmentProfit + parts[1].investmentProfit - all.investmentProfit) < 1e-6);
  }

  // Dividends need shares owned before the ex-date, and only taxable accounts count for tax.
  const d1 = ago(1), bars = Array.from({ length: 30 }, (_, i) => ({ date: e.shiftDate(e.TODAY_STR, { days: i - 29 }), ts: i, close: 35, adjClose: 35 }));
  e.state.historyCache['MOS:5y:1d'] = { data: { source: 'yahoo', bars, dividends: [{ date: ago(3), amount: 9 }, { date: d1, amount: 0.5 }] } };
  const divs = e.computePortfolio().dividendEvents;
  assert.deepEqual(divs.map(d => [d.exDate, d.shares, d.amount, d.taxable]), [[d1, 200, 100, 50]]);

  // Yearly rate is withheld for short or undated histories.
  e.state.transactions = [{ id: 1, ticker: 'MOS', date: e.TODAY_STR, dateUnknown: true, action: 'Buy', shares: 1, price: 10 }];
  assert.equal(e.computePortfolio().annualizedReturnPct, null);

  // Upgrading: untouched demo trades go, edited ones stay.
  const old = (...list) => JSON.stringify({ activePortfolioId: list[0].id, portfolios: Object.fromEntries(list.map(({ id, name, transactions }) => [id, { id, name, transactions }])), profile: { displayName: 'Shirojo' }, watchlist: [] });
  store.set('folio_workspace_v2', old(PORTFOLIO_PRESETS.growth, PORTFOLIO_PRESETS.sample));
  const fresh = boot();
  fresh.StorageEngine.load();
  assert.deepEqual(Object.keys(fresh.state.portfolios), ['main']);
  assert.equal(fresh.state.transactions.length, 0);
  assert.equal(fresh.state.profile.displayName, '');
  store.set('folio_workspace_v2', old({ ...PORTFOLIO_PRESETS.growth, transactions: [...PORTFOLIO_PRESETS.growth.transactions, { id: 207, ticker: 'VOO', date: '2026-12-01', action: 'Buy', shares: 2, price: 600 }] }, PORTFOLIO_PRESETS.sample));
  const kept = boot();
  kept.StorageEngine.load();
  assert.deepEqual([Object.keys(kept.state.portfolios), kept.state.transactions.length], [['growth'], 7]);
  assert.equal(kept.state.profile.displayName, 'Shirojo');
});

test('Taxes: losses cancel gains, then $3,000 of income, and the rest waits; the year stays put on January 1', () => {
  const read = (f) => readFileSync(path.join(ROOT_DIR, f), 'utf8');
  const engine = (today, sales, dividendEvents = []) => new Function('TODAY_STR', 'state', 'computePortfolio', 'viewTransactions', 'getUSMarketHolidays', 'US_STATES',
    `${read('src/tools/tax.js')}\n${read('src/tools/taxes-page.js')}
    return { TAX_YEAR, TAX_DATES, computeReturn, lossSaving, folioTaxFacts, taxReturnState, readAmount, isMinus, amountText, lastMarketDay, boughtAround };`)(
    today, { taxReturn: null }, () => ({ sales, dividendEvents, taxLots: [], openLots: [] }), () => [], () => new Map(), {});
  const sale = (sold, gain, long) => ({ ticker: 'AAA', account: 'a', sold, gain, long });
  const T = engine('2026-12-24', [sale('2026-11-03', 340, true), sale('2025-06-02', 999, false)], [{ taxable: 448.6, payDate: '2026-05-15' }, { taxable: 70, payDate: '2025-05-15' }]);
  const facts = T.folioTaxFacts(), me = { status: 'single', wages: 35000, state: 'TX', ordDiv: null, stGain: null, ltGain: null };
  assert.deepEqual([facts.ordDiv, facts.stGain, facts.ltGain], [448.6, 0, 340], 'only this tax year counts');
  // A member's own example: $35,000 of pay, then a $35,000 short-term loss.
  assert.equal(Math.round(T.computeReturn(me, facts).result), -2020);
  const lost = T.computeReturn({ ...me, stGain: -35000 }, facts);
  assert.equal(Math.round(lost.result), -1660);
  assert.deepEqual(lost.loss, { total: 35000, cancels: 340, income: 3000, next: 31660, limit: 3000 });
  assert.equal(Math.round(T.lossSaving({ ...me, stGain: -35000 }, facts)), 360);
  // Nothing taxed for it to come off yet: none of the loss is used up (IRS Capital Loss Carryover Worksheet).
  assert.deepEqual(T.computeReturn({ ...me, wages: '', stGain: -35000 }, facts).loss, { total: 35000, cancels: 340, income: 0, next: 34660, limit: 3000 });
  assert.equal(T.computeReturn({ ...me, status: 'mfs', stGain: -5000 }, facts).loss.income, 1500);
  // Last year's leftover loss works the same way, and gains bigger than the losses leave nothing over.
  assert.deepEqual(T.computeReturn({ ...me, lossCarry: 100 }, facts).loss, { total: 100, cancels: 100, income: 0, next: 0, limit: 3000 });
  assert.equal(T.computeReturn({ ...me, lossCarry: 100 }, facts).capital, 240);
  // People file in the months after the year ends: in January it's still that year's return.
  const later = engine('2027-01-09', [sale('2026-11-03', 340, true), sale('2027-01-05', -80, false)]);
  assert.deepEqual([later.TAX_YEAR, later.folioTaxFacts().ltGain, later.folioTaxFacts().stGain], [2026, 340, 0]);
  // The page's own words name the same year as the figures.
  const html = read('index.html');
  assert.ok(html.includes(`>Your ${T.TAX_YEAR} taxes</h2>`) && read('src/app/12-research.js').includes(`'${T.TAX_YEAR} taxes'`), 'the year on the page matches TAX_YEAR');
  assert.ok(T.TAX_DATES.file.startsWith(`${T.TAX_YEAR + 1}-04-`));
  // Amounts can be typed the way people write them.
  assert.deepEqual(['35,000', '$35,000.50', '-35000', '(35,000)', ''].map(T.readAmount), [35000, 35000.5, 35000, 35000, null]);
  assert.deepEqual(['35,000', '-35000', '−35000', '(35,000)', '$-20'].map(T.isMinus), [false, true, true, true, true]);
  assert.deepEqual([448.6, -35000, 0, ''].map(T.amountText), ['448.60', '35,000', '0', '']);
  // December 31, 2028 is a Sunday.
  assert.deepEqual([T.lastMarketDay(2026), T.lastMarketDay(2028)], ['2026-12-31', '2028-12-29']);
  // More of the same stock within 30 days of a loss is pointed out.
  assert.equal(T.boughtAround({ ticker: 'AAA', sold: '2026-11-03' }, [{ ticker: 'AAA', date: '2026-11-20' }], []), '2026-11-20');
  assert.equal(T.boughtAround({ ticker: 'AAA', sold: '2026-11-03' }, [{ ticker: 'AAA', date: '2026-12-20' }], [{ ticker: 'AAA', date: '2026-08-01' }]), null);
});

test('Broker file reader handles trades, positions and messy rows', async () => {
  const html = pageSource();
  const parse = new Function('TODAY_STR', `${html.slice(html.indexOf('function parseDelimited(text, delim)') - 0, html.indexOf('let pendingImportTrades = [];'))}\nreturn parseBrokerCsvText;`)('2026-12-17');
  const brief = (rows) => rows.map(r => [r.ticker, r.dateUnknown ? null : r.date, r.action, r.shares, r.price]);

  assert.deepEqual(brief(parse('Ticker,Date,Action,Shares,Price\nAAPL,2026-08-14,Buy,15,228.50')), [['AAPL', '2026-08-14', 'Buy', 15, 228.5]]);
  assert.deepEqual(brief(parse('VOO,2026-09-02,Sell,8,512.00')), [['VOO', '2026-09-02', 'Sell', 8, 512]]);

  // Positions list: uses average cost, never the last price, and skips cash and footers.
  const positions = parse('\uFEFFAccount Number,Account Name,Symbol,Description,Quantity,Last Price,Current Value,Cost Basis Total,Average Cost Basis,Type\n' +
    'X1,ROTH IRA,VOO,"VANGUARD, S&P 500","1,200.5",$600.00,"$720,300.00","$480,200.00",$400.00,Cash,\n' +
    'X1,ROTH IRA,SPAXX**,MONEY MARKET,500,$1.00,$500.00,,,Cash,\nX1,ROTH IRA,Pending Activity,,,,$12.00,,,,\n"Date downloaded 12/17/2026"');
  assert.deepEqual(brief(positions), [['VOO', null, 'Buy', 1200.5, 400]]);
  assert.equal(positions[0].accountName, 'ROTH IRA');

  // Trade history with lines above the header, US dates, dividends and share classes.
  const history = parse('Brokerage history\n\nRun Date,Action,Symbol,Description,Quantity,Price ($),Amount ($)\n' +
    '03/05/2025,YOU BOUGHT BERKSHIRE,BRK.B,BERKSHIRE,10,500.00,-5000.00\n12/01/2025,YOU SOLD APPLE,AAPL,APPLE,-4,"1,250.00",5000.00\n11/01/2025,DIVIDEND RECEIVED APPLE,AAPL,APPLE,0,,12.00');
  assert.deepEqual(brief(history), [['BRK-B', '2025-03-05', 'Buy', 10, 500], ['AAPL', '2025-12-01', 'Sell', 4, 1250]]);
  assert.equal(history.skipped, 1);

  // Nothing is invented when the cost is missing, and quoted line breaks don't split a row.
  assert.deepEqual(brief(parse('Symbol,Quantity,Last Price,Note\nKO,5,70.00,"two\nlines"')), [['KO', null, 'Buy', 5, 0]]);
});

test('applyLiveQuotes normalizes decimal vs percent-point changes and 52W ranges', async () => {
  const html = pageSource();
  assert.ok(html.includes('id="global-search-dropdown"'));
  assert.ok(html.includes('id="stock-modal"'));
  assert.ok(html.includes('id="panel-watchlist"'));
  assert.ok(html.includes('id="tx-quick-form"'));
  assert.ok(html.includes('id="reb-table-body"'));

  const start = html.indexOf('window.getTrackedTickers = function getTrackedTickers()');
  const end = html.indexOf('function parseBrokerCsvText(text)', start);
  assert.ok(start > 0 && end > start, 'Expected applyLiveQuotes block in index.html');

  const quoteSnippet = html.slice(start, end);
  const SECURITY_META = { AAPL: { name: 'Apple Inc.', sector: 'Technology', annualDiv: 1.0 } };
  const state = {
    transactions: [{ ticker: 'AAPL' }],
    watchlist: [{ ticker: 'NVDA' }],
    customSectors: {}
  };
  let refreshedText = '';
  let updatedCount = 0, kept = 0;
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
    'keepLastPrices',
    'sectorOr',
    quoteSnippet
  );
  const sectorOr = new Function(`${html.match(/const sectorOr = .+;/)[0]} return sectorOr;`)();
  const mockWin = {};
  runQuotes(
    mockWin,
    mockDoc,
    SECURITY_META,
    state,
    () => ({ year: 2026, month: 12, day: 17 }),
    () => '2026-12-17',
    () => {},
    () => { updatedCount += 1; },
    () => { kept += 1; },
    sectorOr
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
  mockWin.applyLiveQuotes({ TSLA: { price: 390.0, changePct: 3.25 }, 'ETH-USD': { price: 3000 }, DUK: { price: 120, sector: 'Utilities' } }, 'finnhub');
  assert.equal(SECURITY_META.TSLA.dayChangePct, 3.25);
  assert.match(refreshedText, /^Prices updated \d/, 'The line names no price service');
  // A sector nobody gave is "Other", never a guess.
  assert.deepEqual(['TSLA', 'ETH-USD', 'DUK'].map(t => SECURITY_META[t].sector), ['Other', 'Crypto', 'Utilities']);
  assert.equal(updatedCount, 2);
  assert.equal(kept, 2);
});

test('Price analytics: daily change, trailing returns and ledger-based performance', async () => {
  const html = pageSource();
  const start = html.indexOf('const isRealSeries = (ser) =>');
  const end = html.indexOf('function sharesHeldOn(', start);
  assert.ok(start > 0 && end > start, 'Expected price analytics block in index.html');
  const at = (today) => new Function('TODAY_STR', 'monthLabel', `${html.slice(start, end)}
    return { previousClose, shiftDate, computeSeriesMetrics, buildRealPerformance, perfSlice, perfQuickDates };`)(today, d => d.slice(0, 7));
  const eng = at('2026-12-17');

  const bar = (date, close, adjClose = close) => ({ date, ts: Date.parse(date), open: close, high: close, low: close, close, adjClose, volume: 1 });
  const series = (bars) => ({ bars, dividends: [], source: 'yahoo' });

  // Today's bar present: compare with yesterday. Newest bar is yesterday and price has moved: compare with it.
  assert.equal(eng.previousClose([bar('2026-12-16', 100), bar('2026-12-17', 110)], 110), 100);
  assert.equal(eng.previousClose([bar('2026-12-15', 90), bar('2026-12-16', 100)], 105), 100);
  // Market has not opened: price still equals the last close, so show that session's move.
  assert.equal(eng.previousClose([bar('2026-12-15', 90), bar('2026-12-16', 100)], 100), 90);

  assert.equal(eng.shiftDate('2026-03-31', { months: -1 }), '2026-02-28');
  assert.equal(eng.shiftDate('2024-02-29', { years: -1 }), '2023-02-28');

  // A recently listed stock has no one-year or YTD figure rather than a misleading one.
  const young = eng.computeSeriesMetrics(series([bar('2026-12-01', 50), bar('2026-12-16', 55), bar('2026-12-17', 60)]));
  assert.equal(young.y1, null);
  assert.equal(young.ytd, null);
  assert.ok(Math.abs(young.d1 - (60 / 55 - 1)) < 1e-12);

  // Adding cash mid-period must not count as a gain (time-weighted): +10% then -10%.
  const days = ['2026-12-14', '2026-12-15', '2026-12-16'];
  const map = {
    AAA: series([bar(days[0], 100), bar(days[1], 110), bar(days[2], 99)]),
    SPY: series([bar(days[0], 200), bar(days[1], 202), bar(days[2], 204)])
  };
  const ledger = [
    { ticker: 'AAA', date: days[0], action: 'Buy', shares: 1, price: 100 },
    { ticker: 'AAA', date: days[1], action: 'Buy', shares: 50, price: 110 },
    { ticker: 'NOPX', date: days[0], action: 'Buy', shares: 5, price: 1 }
  ];
  const perf = eng.buildRealPerformance(ledger, new Set(['AAA', 'NOPX']), map, [['SPY', 1]]);
  assert.ok(Math.abs(perf.pts.at(-1).portIdx - 99) < 1e-9);
  assert.ok(Math.abs(perf.pts.at(-1).spIdx - 102) < 1e-9);
  assert.deepEqual(perf.missing, ['NOPX'], 'a stock without prices is named, never guessed at');
  assert.equal(eng.buildRealPerformance(ledger, new Set(['AAA']), { AAA: map.AAA }, [['SPY', 1]]), null);

  // The chart's dates: picked ones and YTD count from the close before their first day, so a year is the whole year.
  const full = [['2025-12-30', 90], ['2025-12-31', 100], ['2026-01-02', 110], ['2026-12-16', 121], ['2026-12-17', 120]].map(([d, v]) => ({ date: new Date(`${d}T12:00:00Z`), portIdx: v }));
  const cut = (e, ...a) => e.perfSlice(full, ...a).map(d => d.portIdx);
  assert.deepEqual(cut(eng, 'YTD'), [100, 110, 121, 120]);
  assert.deepEqual(cut(eng, 'CUSTOM', '2026-01-01', '2026-12-16'), [100, 110, 121]);
  assert.deepEqual(cut(eng, 'CUSTOM', '2026-12-17', ''), [121, 120], 'one day is enough');
  assert.deepEqual(cut(eng, 'CUSTOM', '2020-01-01', '2025-12-31'), [90, 100], 'a start before the history begins with it');
  assert.equal(cut(eng, 'CUSTOM', '2026-01-03', '2026-01-04').length, 1, 'a weekend has nothing to show');
  assert.deepEqual([cut(eng, 'CUSTOM', '', '2025-01-01'), cut(eng, 'CUSTOM', '2026-12-18', '')], [[], []]);
  assert.deepEqual([cut(eng, '1M').length, cut(eng, 'ALL').length], [5, 5], 'too little for a month: everything there is');
  assert.deepEqual(cut(at('2027-01-01'), 'YTD'), [], 'nothing to show on January 1, rather than last year');
  assert.deepEqual(eng.perfQuickDates(), [['2026-11', '2026-11-01', '2026-11-30'], ['Q3 2026', '2026-07-01', '2026-09-30'], ['2025', '2025-01-01', '2025-12-31'], ['2024', '2024-01-01', '2024-12-31'], ['2023', '2023-01-01', '2023-12-31']]);
  assert.deepEqual(at('2027-01-05').perfQuickDates().slice(0, 3), [['2026-12', '2026-12-01', '2026-12-31'], ['Q4 2026', '2026-10-01', '2026-12-31'], ['2026', '2026-01-01', '2026-12-31']]);
});

test('Avatar catalogue, engine and database agree', async () => {
  const { STORIES } = await import('../avatar/src/stories.js'), { LIST: every } = await import('../avatar/src/catalog.js');
  assert.deepEqual(every.filter(i => !(STORIES[i.id]?.length > 10)).map(i => i.id), [], 'every wardrobe item has a description');
  assert.deepEqual(Object.keys(STORIES).filter(id => !every.some(i => i.id === id)), [], 'no description without an item');
  const cat = await import('../avatar/src/catalog.js');
  const { itemsSql } = await import('../scripts/build-avatar-sql.mjs');
  const eng = await import('../avatar/avatar3d.js'); // the built file the site loads
  assert.equal(new Set(cat.LIST.map(i => `${i.slot}:${i.id}`)).size, cat.LIST.length, 'item ids are unique');
  assert.deepEqual(eng.LIST.map(i => i.id), cat.LIST.map(i => i.id), 'run avatar/build.mjs after changing the catalogue');
  for (const i of cat.LIST) assert.ok(eng.MAKERS[i.slot]?.[i.s], `${i.slot}:${i.id} has a shape`);
  for (const [kind, ids] of Object.entries(cat.FACE_OPTIONS)) for (const id of ids) if (id !== 'none') assert.ok(eng.FACE[kind][id], `${kind}:${id} has a shape`);
  const std = cat.DEFAULT_AVATAR;
  for (const s of cat.SLOTS) if (std[s.id]) assert.equal(cat.ITEMS[s.id][std[s.id]].unlock.type, 'free', 'everything the standard Foo wears is free');
  const sql = readFileSync(new URL('../supabase/migrations/20270206000000_avatars.sql', import.meta.url), 'utf8');
  assert.ok(sql.includes(itemsSql()), 'run npm run build:avatars after changing the catalogue');
  for (const s of cat.SLOTS) assert.ok(existsSync(new URL(`../avatar/items/${s.id}.webp`, import.meta.url)), `${s.id} pictures exist`);
  assert.deepEqual(readdirSync(new URL('../avatar/items/one/', import.meta.url)).sort(), cat.LIST.map(i => `${i.slot}-${i.id}.webp`).sort(), 'run node avatar/build.mjs pictures one after changing the catalogue');
  // Every avatar link in the page carries the same version, so a browser never mixes old and new pictures.
  const page = pageSource(), v = page.match(/const V = '(\d+)', BASE = 'avatar\/'/)[1];
  for (const m of page.matchAll(/avatar\/[\w./-]+\?v=(\d+)/g)) assert.equal(m[1], v, m[0]);
  // The page decides from a short list of ids whether a member's banner moves, so it doesn't fetch the engine to find out.
  const moving = page.match(/const MOVING = new Set\('([^']+)'\.split/)[1].split(' '), live = cat.LIST.filter(i => i.live);
  assert.deepEqual([...moving].sort(), live.filter(i => i.slot !== 'scene').map(i => i.id).sort(), 'the ids in src/app/17-avatars.js match what moves in the catalogue');
  assert.deepEqual(live.filter(i => i.slot === 'scene' && i.id.startsWith('plain')), []); assert.deepEqual(Object.values(cat.ITEMS.scene).filter(i => !i.live && !i.id.startsWith('plain')), []);
  assert.ok(cat.isLively({ scene: 'snow' }) && cat.isLively({ hand: 'plant', hand2: 'torch' }) && !cat.isLively({}) && !cat.isLively({ scene: 'plain_sky' }));
  // Saved outfits: the page, the Membership table and the database agree on how many slots each plan gets.
  const outfits = readFileSync(new URL('../supabase/migrations/20270208000000_outfits.sql', import.meta.url), 'utf8'), studio = readFileSync(new URL('../avatar/studio.js', import.meta.url), 'utf8');
  const [, pro, free] = outfits.match(/then (\d+) else (\d+) end;/);
  assert.ok(studio.includes(`OUTFITS = { free: ${free}, pro: ${pro} }`)); assert.ok(page.includes(`['Saved outfits', '${free}', '${pro}']`));
  assert.ok(!/LIST\.length/.test(studio), 'the page never tells people how many items there are');
  // every item has a place: a part with shelves lists each of its shapes on exactly one
  const { SHELVES, TAB_PICTURES, shelve } = await import('../avatar/src/shelves.js');
  for (const [slot, shelves] of Object.entries(SHELVES)) {
    const placed = Object.values(shelves).flatMap(s => s.split(' ')); assert.equal(new Set(placed).size, placed.length, `${slot}: a shape is on two shelves`);
    assert.deepEqual([...new Set(Object.values(cat.ITEMS[slot]).map(i => i.s))].filter(s => !placed.includes(s)), [], `${slot}: shapes without a shelf`);
  }
  for (const slot of cat.SLOTS) { const all = Object.values(cat.ITEMS[slot.id]), rows = shelve(slot.id, all, i => i.unlock.type === 'free'); assert.equal(rows.flatMap(r => r.items).length, all.length, slot.id); assert.ok(!rows.some(r => r.name === 'More')); assert.ok(TAB_PICTURES.includes(slot.id)); }
});

test('Seasonal and collected items', async () => {
  const { LIST, SEASONS, GRIPS, ITEMS, DEFAULT_AVATAR, seasonOpen, isAway, canWear, owns, isReady, gripOf, normalize, wornItems, avatarKey } = await import('../avatar/src/catalog.js');
  const at = (d) => seasonOpen('winter', new Date(d));
  assert.deepEqual(['2026-12-01T04:59:00Z', '2026-12-01T05:00:00Z', '2026-12-31T23:00:00Z', '2027-03-01T04:59:00Z', '2027-03-01T05:00:00Z', '2027-07-01T12:00:00Z'].map(at), [false, true, true, true, false, false], 'New York days, across New Year');
  const on = (id, d) => seasonOpen(id, new Date(`${d}T17:00:00Z`));
  assert.deepEqual(['2027-02-06', '2028-01-26', '2029-02-13', '2030-02-03', '2031-01-23', '2033-01-31', '2034-02-19'].map(d => on('lunar', d)), Array(7).fill(true), 'Lunar New Year falls inside its season every year'); assert.ok(!on('lunar', '2027-01-09') && on('lunar', '2027-01-10') && on('lunar', '2027-02-20') && !on('lunar', '2027-02-21') && on('spring', '2027-03-01') && on('spring', '2027-05-31') && !on('spring', '2027-06-01'));
  for (const i of LIST.filter(x => x.unlock.type === 'season')) assert.ok(SEASONS[i.unlock.season], i.id);
  // A celebration's things stay out of sight until its first day in New York, for admins too. Whoever has one always sees it. The four long seasons never hide.
  const away = (d, me = null) => LIST.filter(i => isAway(i, me, new Date(d))).map(i => i.id), lunar = ['red_envelope', 'pet_sheep', 'lantern_night'], secret = LIST.filter(i => SEASONS[i.unlock.season]?.secret);
  const lunarSeen = (d) => lunar.filter(id => !away(d).includes(id)).length; assert.deepEqual(['2026-12-24T12:00:00Z', '2027-01-10T04:59:00Z', '2027-01-10T05:00:00Z', '2027-02-06T12:00:00Z', '2027-02-21T04:59:00Z', '2027-02-21T05:00:00Z', '2027-07-01T12:00:00Z'].map(lunarSeen), [0, 0, 3, 3, 3, 0, 0]);
  assert.deepEqual(away('2026-12-24T12:00:00Z'), secret.map(i => i.id)); assert.deepEqual(Object.keys(SEASONS).filter(s => !SEASONS[s].secret), ['winter', 'spring', 'summer', 'fall']);
  assert.deepEqual(away('2026-12-24T12:00:00Z', { admin: true, owned: new Set(['pet:pet_sheep']) }).filter(id => lunar.includes(id)), ['red_envelope', 'lantern_night']);
  // The Coins guide says "Prices start at 100 Coins, and half of everything is 400 or less."
  const prices = LIST.filter(i => i.unlock.type === 'coins').map(i => i.unlock.need).sort((a, b) => a - b), said = readFileSync(path.join(ROOT_DIR, 'src/member/coins-guide.js'), 'utf8').match(/start at (\d+) Coins, and half of everything is (\d+) or less/);
  assert.equal(prices[0], Number(said[1])); assert.ok(prices.filter(p => p <= Number(said[2])).length * 2 >= prices.length);
  const cocoa = ITEMS.hand.cocoa, teddy = ITEMS.hand.teddy, ufo = ITEMS.hat.ufo, me = { cred: 10, badges: {}, pro: false, owned: new Set(), ready: [{ slot: 'hand', id: 'teddy' }] };
  assert.ok(!canWear(teddy, me) && isReady(teddy, me), 'reached, not collected yet'); assert.ok(canWear(teddy, { ...me, owned: new Set(['hand:teddy']), cred: 0 }), 'collected stays');
  assert.ok(canWear(teddy, { ...me, ready: undefined }), 'a database without collecting works as before'); assert.ok(canWear(cocoa, { ...me, ready: undefined, look: { hand: 'cocoa' } }) && canWear(ITEMS.hat.halo_gold, { ...me, cred: 0, ready: undefined, look: { hat: 'halo_gold' } }) && !canWear(cocoa, { ...me, ready: undefined })); assert.ok(!canWear(cocoa, null) && !canWear(ufo, me) && canWear(ufo, { ...me, pro: true }));
  const pair = normalize({ hand: 'kitten_cream', hand2: 'boba', grip: 'one' }); assert.deepEqual([pair.hand, pair.hand2, pair.grip, gripOf(pair)], ['kitten_cream', 'boba', null, null], 'two things, one hand each');
  assert.deepEqual([normalize({ hand2: 'boba' }), normalize({ hand: 'boba', hand2: 'boba' }), normalize({ hand: 'boba', hand2: 'earmuffs' })].map(x => [x.hand, x.hand2]), [['boba', null], ['boba', null], ['boba', null]]);
  assert.deepEqual(wornItems(pair).filter(x => x.i.slot === 'hand').map(x => [x.at, x.i.id]), [['hand', 'kitten_cream'], ['hand2', 'boba']]); assert.notEqual(avatarKey(pair), avatarKey({ hand: 'kitten_cream' }));
  const boss = { ...me, admin: true }; assert.ok(canWear(teddy, boss) && !owns(teddy, boss) && !owns(ufo, boss) && isReady(teddy, boss), 'an admin can wear everything but still collects'); assert.ok(owns(teddy, { ...boss, owned: new Set(['hand:teddy']) }) && owns(ufo, { ...me, pro: true }) && !owns(teddy, null) && owns(ITEMS.top[DEFAULT_AVATAR.top], null));
  const shapes = new Set(Object.values(ITEMS.hand).map(i => i.s)); for (const s in GRIPS) assert.ok(shapes.has(s), s);
  assert.equal(gripOf({ hand: 'coffee_to_go' }), 'one'); assert.equal(gripOf({ hand: 'coffee_to_go', grip: 'both' }), 'both'); assert.equal(gripOf({ hand: 'phone', grip: 'both' }), null);
  assert.equal(normalize({ ...DEFAULT_AVATAR, hand: 'coffee_to_go', grip: 'both' }).grip, 'both'); assert.equal(normalize({ hand: 'coffee_to_go', grip: 'one' }).grip, null, 'the usual way isn’t stored'); assert.equal(normalize({ hand: 'phone', grip: 'both' }).grip, null);
});

test('Celebrations: dates, things, names, colors, boxes and words are there for every one, on the site and in the database', async () => {
  const { LIST, SEASONS, seasonWindow, seasonOpen } = await import('../avatar/src/catalog.js'), read = (f) => readFileSync(path.join(ROOT_DIR, f), 'utf8'), ids = Object.keys(SEASONS), long = ['winter', 'spring', 'summer', 'fall'];
  const sql = read('supabase/migrations/20270308000000_celebrations.sql'), older = readdirSync(path.join(ROOT_DIR, 'supabase/migrations')).filter(f => f < '20270308' && f !== '20270206000000_avatars.sql').map(f => read(`supabase/migrations/${f}`)).join('\n'), q = (t) => t.replace(/'/g, "''"), md = ([m, d]) => m * 100 + d;
  // Dates. The database keeps them as numbers, 214 for February 14.
  for (const [id, x] of Object.entries(SEASONS)) {
    const years = x.years ? `'${JSON.stringify(Object.fromEntries(Object.entries(x.years).map(([y, w]) => [y, w.map(md)])))}'` : 'null', row = `('${id}', '${q(x.name)}', ${md(x.from)}, ${md(x.to)}, ${x.day ? md(x.day) : 'null'}, ${years})`;
    if (['winter', 'spring'].includes(id)) assert.ok(older.includes(`'${id}'`), id); else assert.ok(sql.includes(row), `${id}: the database needs ${row}`);
    if (!long.includes(id)) assert.ok(x.day || x.years?.[2027]?.[2], `${id} has its day in 2027`);
  }
  // The day itself is always inside. Thanksgiving is the fourth Thursday of November.
  const on = (id, y, m, d) => seasonOpen(id, new Date(Date.UTC(y, m - 1, d, 17))), thursday = (y) => 22 + (11 - new Date(Date.UTC(y, 10, 22)).getUTCDay()) % 7;
  for (let y = 2027; y < 2041; y++) { for (const [id, x] of Object.entries(SEASONS)) if (x.day) assert.ok(on(id, y, ...x.day), `${id} ${y}`); assert.ok(on('thanks', y, 11, thursday(y)), `Thanksgiving ${y}`); }
  assert.equal(thursday(2027), 25); for (const [id, d] of [['lunar', [2027, 2, 6]], ['moon', [2027, 9, 15]], ['moon', [2028, 10, 3]], ['diwali', [2027, 10, 29]]]) assert.ok(on(id, ...d), `${id} ${d}`);
  assert.deepEqual(seasonWindow('newyear', new Date('2026-12-24T12:00:00Z')).from, [2026, 12, 28]);
  // What each one gives: three things of its own, or more, all in the database, with a picture for the gift window.
  const gifts = Object.fromEntries([...`${older}\n${sql}`.matchAll(/\('(\w+)',\s+(?:\d+, )?'\{([\w:,]+)\}'\)/g)].map(([, id, items]) => [id, items.split(',')])); gifts.spring = sql.match(/set items = '\{([\w:,]+)\}' where season = 'spring'/)[1].split(',');
  for (const id of ids) {
    const own = LIST.filter(i => i.unlock.season === id); assert.ok(own.length >= 3, `${id} has three things`); assert.ok(gifts[id]?.length >= 3, `${id} has a gift`);
    for (const g of gifts[id]) assert.ok(own.some(i => `${i.slot}:${i.id}` === g), `${id}: ${g}`);
    for (const i of own) { assert.ok(['winter', 'lunar'].includes(id) || i.id === 'blossoms' || sql.includes(`('${i.slot}', '${i.id}', '${q(i.name)}', 'season', 0, null, '${id}')`), `${i.id} is in the database`); // the others came with the wardrobe itself
      assert.ok(existsSync(path.join(ROOT_DIR, `avatar/gifts/item-${i.slot}-${i.id}.webp`)), `${i.id}: run npm run build:avatars -- pictures gifts`); }
    for (const part of ['', '-s', '-open', '-front', '-lid']) assert.ok(existsSync(path.join(ROOT_DIR, `avatar/gifts/${id}${part}.webp`)), `the ${id} box`);
  }
  // Every place that has something to say or show about a season has it for all of them.
  const keys = (file, start) => { const s = read(file), i = s.indexOf(start); assert.ok(i >= 0, start); return new Set([...s.slice(i + start.length, s.indexOf('\n}', i)).matchAll(/(?:^|[,\n]) *(\w+): (?=[['{])/g)].map(m => m[1])); };
  const css = read('src/styles.css'), about = keys('src/studio/celebrations.js', 'const CEL_ABOUT = {'), names = keys('src/app/02-helpers.js', 'const SEASON_NAMES = {'), looks = keys('src/gifts/gifts.js', 'const GIFT_LOOKS = {'), papers = keys('avatar/src/gifts.js', 'export const PAPERS = {');
  for (const id of ids) { for (const [where, set] of Object.entries({ about, names, looks, papers })) assert.ok(set.has(id), `${where}: ${id}`); assert.ok(css.includes(`[data-theme="${id}"]`), `colors: ${id}`); }
  assert.deepEqual([...names].filter(id => !SEASONS[id]), []);
});

test('Celebration gifts: made for whoever logs in while it’s on, and then they wait', () => {
  const dir = path.join(ROOT_DIR, 'supabase/migrations'), newest = (name) => { const all = readdirSync(dir).sort().map(f => readFileSync(path.join(dir, f), 'utf8')).filter(s => s.includes(`replace function public.${name}(`)).at(-1), i = all.lastIndexOf(`replace function public.${name}(`); return all.slice(i, all.indexOf('end $$;', i)); };
  const launch = newest('founding_grant'), season = newest('season_grant');
  assert.match(launch, /now\(\) < s\.promo_ends or \(u\.created_at >= s\.promo_ends - interval '3 days'/, 'no Grand Opening gift for a first log-in after it');
  assert.match(season, /w\.first_day <= today/); assert.match(season, /gift_make\(uid, 'season', g\.season, g\.campaign, parts\);/, 'no last day to open it');
  // Members, visitors and admins read the same rule.
  const says = (f, text) => assert.ok(srcOf(f).includes(text), `${f}: ${text}`);
  says('member/coins-guide.js', 'For every member who logs in at least once'); says('app/17e-month.js', 'Log in at least once from'); says('app/17-avatars.js', 'Log in to Folio at least once before January 1, 2027.'); says('studio/celebrations.js', 'by logging in at least once while it’s on'); says('studio/mail-editor.js', 'Log in at least once by ${by}');
});

test('The next gift: named and counted in days on every day of the year, and Lunar New Year stays a surprise until it opens', async () => {
  const { SEASONS, seasonWindow } = await import('../avatar/src/catalog.js'), read = (f) => readFileSync(path.join(ROOT_DIR, f), 'utf8');
  const cut = (s, a, b) => { const i = s.indexOf(a), j = s.indexOf(b, i); assert.ok(i >= 0 && j > i, a); return s.slice(i, j); }, help = read('src/app/02-helpers.js');
  const ahead = (gift) => new Function('S', `const fmtCount = String;\n${cut(help, 'const SEASON_NAMES = {', 'const seasonCalled')}${cut(help, 'const giftBox =', '// Months are')}${cut(help, 'const monthDay =', 'const topPart')}${cut(read('src/app/17e-month.js'), 'function ahead() {', '// ---- Foo')}return ahead();`)({ data: { gift } });
  const iso = ([y, m, d]) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`, gap = (a, b) => (Date.parse(b) - Date.parse(a)) / 864e5, told = new Set();
  // The first one that isn't on yet, like next_gift() in the database.
  const upcoming = (now) => Object.keys(SEASONS).map(id => ({ id, w: seasonWindow(id, now) })).filter(x => !x.w.open).map(({ id, w }) => ({ id, from: iso(w.from), to: iso(w.to), coins: 100 })).sort((a, b) => a.from.localeCompare(b.from) || a.id.localeCompare(b.id))[0];
  for (let t = Date.UTC(2026, 11, 24, 17); t < Date.UTC(2029, 0, 1); t += 864e5) {
    const today = new Date(t).toISOString().slice(0, 10), x = upcoming(new Date(t)), days = gap(today, x.from), g = ahead({ ...x, days }), text = JSON.stringify(g);
    assert.ok(days >= 1 && days <= 65, `${today}: ${x.id} in ${days} days`); assert.doesNotMatch(text, /lunar|undefined|NaN|Invalid/i, today); assert.ok(existsSync(path.join(ROOT_DIR, `avatar/gifts/${g.box}.webp`)), g.box);
    assert.equal(g.when, days === 1 ? 'tomorrow' : `in ${days} days`); if (x.id === 'lunar') assert.deepEqual([g.name, g.box, g.day], ['Surprise gift', 'team-s', 'January 10']); told.add(x.id);
  }
  assert.deepEqual([...told].sort(), Object.keys(SEASONS).sort(), 'every one gets its turn');
  assert.deepEqual(ahead({ id: 'newyear', from: '2026-12-28', to: '2027-01-05', days: 4, coins: 100 }), { name: 'New Year gift', box: 'newyear-s', day: 'December 28', until: 'January 5', when: 'in 4 days', coins: 100 });
  assert.equal(ahead(undefined), null, 'nothing shows until the database has the update'); assert.equal(ahead(null), null);
  const sql = read('supabase/migrations/20270309000000_next_gift.sql'); assert.match(sql, /where g\.enabled and w\.first_day > p_day/); assert.match(sql, /revoke execute on function public\.next_gift\(date\) from public, anon, authenticated/); assert.match(sql, /'gift', public\.next_gift\(\)/);
});

test('Social links: a pasted address becomes a network and a handle, and only accounts on the list get through', () => {
  const read = (f) => readFileSync(path.join(ROOT_DIR, f), 'utf8');
  const { SOCIAL, socialFrom, socialRow } = new Function('escapeHtml', `${read('src/app/21b-social.js')}\nreturn { SOCIAL, socialFrom, socialRow };`)((s) => String(s).replace(/[&<>"]/g, '?'));
  const got = (text, picked = 'instagram') => { const r = socialFrom(text, picked); return r.problem ? 'no' : `${r.net.id}:${r.handle}`; };
  for (const [text, want] of Object.entries({
    '@Jane.Doe': 'instagram:jane.doe', ' jane_doe ': 'instagram:jane_doe', 'https://www.instagram.com/Jane.Doe/?igsh=abc123': 'instagram:jane.doe', 'instagram.com/jane': 'instagram:jane',
    'https://twitter.com/JaneTrades/status/1234567890': 'x:janetrades', 'x.com/janetrades?s=21': 'x:janetrades', 'https://www.tiktok.com/@jane.t/video/99?lang=en': 'tiktok:jane.t', 'm.youtube.com/@JaneInvests/videos': 'youtube:janeinvests',
    'https://www.linkedin.com/in/jane-doe-1a2b3c/': 'linkedin:jane-doe-1a2b3c', 'https://www.threads.net/@jane.doe': 'threads:jane.doe', 'https://m.facebook.com/profile.php?id=100012345678901&sk=about': 'facebook:100012345678901', 'facebook.com/jane.doe.5': 'facebook:jane.doe.5',
    'https://stocktwits.com/JaneTrades': 'stocktwits:JaneTrades'
  })) assert.equal(got(text), want, text);
  // Anything else is turned away: other sites and lookalikes, pages that aren't profiles, short links, and scripts.
  for (const text of ['', '   ', 'https://onlyfans.com/jane', 'https://linktr.ee/jane', 'bit.ly/jane', 'https://instagram.com.evil.example/jane', 'https://instagram.com@evil.example/jane', 'https://evil.example/?u=instagram.com/jane', 'javascript:alert(1)//instagram.com',
    'https://www.instagram.com/', 'https://www.instagram.com/p/Cxyz/', 'https://www.instagram.com/reel/Cxyz/', 'https://vm.tiktok.com/ZM123/', 'https://www.youtube.com/watch?v=abc', 'https://www.youtube.com/channel/UCabc', 'https://www.linkedin.com/company/acme', 'https://www.facebook.com/groups/acme', 'https://x.com/i/lists/1',
    'https://stocktwits.com/symbol/AAPL', 'jane doe', 'jane@example.com', '..', '<b>jane</b>', 'https://']) assert.equal(got(text), 'no', text);
  assert.equal(got('@jane', 'nothing'), 'no');
  assert.match(socialFrom('https://onlyfans.com/jane').problem, /^Only accounts on Instagram, .+ and Stocktwits can be linked\.$/);
  // Folio writes each address itself, to the network's own site, and every one goes through the leaving notice.
  const row = socialRow({ instagram: 'jane', tiktok: 'jane.t', onlyfans: 'jane', x: 'not a handle', youtube: 5 });
  assert.deepEqual([...row.matchAll(/href="([^"]+)"/g)].map(m => m[1]), ['https://instagram.com/jane', 'https://tiktok.com/@jane.t']);
  assert.equal(row.match(/data-outbound="social" target="_blank" rel="nofollow noopener noreferrer ugc"/g).length, 2);
  assert.deepEqual([socialRow(null), socialRow({}), socialRow({ onlyfans: 'jane' })], ['', '', '']);
  // The database checks the same networks and the same patterns.
  const files = readdirSync(path.join(ROOT_DIR, 'supabase/migrations')).sort().filter(f => read(`supabase/migrations/${f}`).includes('function public.social_links_problem('));
  const sql = Object.fromEntries([...read(`supabase/migrations/${files.at(-1)}`).matchAll(/when '(\w+)'\s+then '(\^[^']+\$)'/g)].map(m => [m[1], m[2]]));
  assert.deepEqual(sql, Object.fromEntries(SOCIAL.map(n => [n.id, n.handle.source])));
  for (const n of SOCIAL) { assert.ok(n.hosts.includes(n.at.split('/')[0]), n.id); assert.match(n.icon, /^[Mm][\d\sA-Za-z.,-]+$/); }
});

test('Database files can be pasted again: an older list of allowed values knows the ones added later', () => {
  const dir = path.join(ROOT_DIR, 'supabase/migrations'), rules = {};
  for (const file of readdirSync(dir).sort()) {
    for (const [, name, list] of readFileSync(path.join(dir, file), 'utf8').matchAll(/^alter table \S+ add constraint (\w+) check \(\w+ in \(([^)]*)\)\)/gm)) (rules[name] ??= []).push({ file, values: list.split(',').map(v => v.trim()) });
  }
  assert.ok(rules.gifts_kind_check?.length >= 2);
  for (const [name, uses] of Object.entries(rules)) {
    const newest = uses.at(-1);
    for (const { file, values } of uses) assert.deepEqual(newest.values.filter(v => !values.includes(v)), [], `${name} in ${file} refuses what ${newest.file} allows`);
  }
});

test('Bring a friend: the code is noted, leaves the address, and goes only on a member’s own links', async () => {
  const js = readFileSync(path.join(ROOT_DIR, 'src/app/17g-friends.js'), 'utf8'), code = 'abcd2345', wait = () => new Promise(done => setTimeout(done, 5));
  const start = (href, { kept = {}, rpc = {}, step = false, offer = null } = {}) => {
    const at = new URL(href), store = { ...kept }, asked = [], shown = { card: false, setup: false, menu: false }, accountPlan = { user: null };
    const el = (k, off = 'hidden') => ({ dataset: {}, classList: { toggle: (c, on) => { assert.equal(c, off); shown[k] = !on; } }, innerHTML: '' }), els = { card: el('card'), setup: el('setup'), show: el('menu', '!hidden'), coins: { classList: { toggle() {} } } };
    const env = { window: { folioGifts: { steps: () => [{ id: 'holding', done: step }] }, folioFounding: { mode() {}, load: () => Promise.resolve(), friend: () => offer } }, accountPlan, renderProfileBadges() {}, renderProfileCoins() {}, fmtCount: String, coinIcon: () => '<svg/>',
      location: { get search() { return at.search; }, get pathname() { return at.pathname; }, get hash() { return at.hash; } }, history: { replaceState: (a, b, to) => { at.href = new URL(to, at).href; } },
      localStorage: { getItem: (k) => store[k] ?? null, setItem: (k, v) => { store[k] = v; }, removeItem: (k) => { delete store[k]; } },
      document: { addEventListener() {}, getElementById: () => els.setup, querySelectorAll: (q) => [els[/friend-(\w+)/.exec(q)[1]]] },
      supabaseClient: { rpc: (name, args) => { asked.push(args ? `${name} ${args.p_code}` : name); return Promise.resolve(rpc[name] !== undefined ? { data: rpc[name], error: null } : { data: null, error: { code: 'PGRST202' } }); } } };
    new Function(...Object.keys(env), js)(...Object.values(env));
    return { F: env.window.folioFriends, at, store, asked, shown, els, sign: (user) => { accountPlan.user = user; env.window.folioFriends.auth(user); return wait(); } };
  };
  // Someone opens a friend's link: upper case or lower, with anything else in the address left alone.
  const a = start('https://folioanalyzer.com/?x=1&friend=ABCD2345#/u/ana', { rpc: { invite_ok: true } });
  assert.equal(a.at.href, 'https://folioanalyzer.com/?x=1#/u/ana'); assert.equal(JSON.parse(a.store.folio_friend).code, code); assert.equal(a.F.code(), code);
  assert.deepEqual([a.shown.card, a.F.invited()], [false, false], 'nothing is said before the database knows the code');
  await a.sign(null); assert.deepEqual([a.asked, a.shown, a.F.invited()], [[`invite_ok ${code}`], { card: true, setup: true, menu: false }, true]);
  // Once they have an account the code has done its work, and the database says whether the gift is still ahead.
  Object.assign(a, start('https://folioanalyzer.com/', { kept: a.store, rpc: { bring_a_friend: { code: 'zyxw9876', joined: 2, done: 1, invited: true } } }));
  await a.sign({ id: 'm1' }); assert.deepEqual([a.F.code(), a.store.folio_friend, a.shown], ['', undefined, { card: false, setup: true, menu: true }]);
  assert.deepEqual(['https://folioanalyzer.com', 'https://folioanalyzer.com/u/ana', 'http://localhost:8765/#/u/ana'].map(a.F.on), ['https://folioanalyzer.com/?friend=zyxw9876', 'https://folioanalyzer.com/u/ana?friend=zyxw9876', 'http://localhost:8765/?friend=zyxw9876#/u/ana']);
  await a.F.load(); assert.equal(a.asked.length, 1, 'the link never changes, so it’s asked for once');
  await a.sign(null); assert.deepEqual([a.F.on('https://folioanalyzer.com/u/ana'), a.shown.menu], ['https://folioanalyzer.com/u/ana', false]);
  await a.sign({ id: 'm2' }); assert.equal(a.asked.length, 2, 'another member on the same device gets their own');
  // The next visit has it at once, and a done first holding ends the reminder.
  const b = start('https://folioanalyzer.com/', { kept: a.store, step: true }); await b.sign({ id: 'm2' }); assert.deepEqual([b.asked, b.shown], [[], { card: false, setup: false, menu: true }]);
  // A made-up code, an old one, and a database that hasn't been updated.
  assert.equal(start('https://folioanalyzer.com/?friend=%3Cscript%3E').store.folio_friend, undefined); assert.equal(start('https://folioanalyzer.com/?friend=%3Cscript%3E').at.search, '');
  assert.equal(start('https://folioanalyzer.com/', { kept: { folio_friend: JSON.stringify({ code, at: Date.now() - 31 * 864e5 }) } }).F.code(), '');
  assert.equal(start('https://folioanalyzer.com/', { kept: { folio_friend: '{"code":"<b>","at":9999999999999}' } }).F.code(), '');
  const c = start(`https://folioanalyzer.com/?friend=${code}`, { rpc: { invite_ok: false } }); await c.sign(null); assert.deepEqual([c.F.code(), c.shown.card], ['', false]);
  const d = start(`https://folioanalyzer.com/?friend=${code}`); await d.sign(null); assert.deepEqual([d.F.code(), d.shown.card], [code, false], 'kept for the sign-up, and nothing is promised');
  await d.sign({ id: 'm3' }); assert.deepEqual([d.F.ready(), d.shown.menu, d.F.on('https://folioanalyzer.com')], [false, false, 'https://folioanalyzer.com']);
  // What both sides get: the Coins once the database says how many, and the phone alone until then or when the Coins are off.
  const words = (el) => el.innerHTML.replace(/<img[^>]*>/, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  assert.match(words(a.els.setup), /^Your first one also gets you and your friend a tin-can phone each\.$/);
  for (const [offer, gets] of [[{ coins: 100 }, '100 Coins and a tin-can phone'], [{ coins: 0 }, 'a tin-can phone'], [null, 'a tin-can phone']]) {
    const x = start(`https://folioanalyzer.com/?friend=${code}`, { rpc: { invite_ok: true }, offer }); await x.sign(null);
    assert.equal(words(x.els.card), `A friend invited you Add your first stock and you both get ${gets} for your Foos.`); assert.equal(words(x.els.setup), `Your first one also gets you and your friend ${gets} each, with a free account.`); assert.equal(words(x.els.coins), offer?.coins ? '+100 Coins' : '');
  }
  const e = start('https://folioanalyzer.com/', { rpc: { bring_a_friend: { code: 'zyxw9876', joined: 2, done: 1, invited: true, coins: 100, most: 10, earned: 100, week: 1, month: 1, per: 'week' } }, offer: { coins: 5 } }); await e.sign({ id: 'm4' });
  assert.deepEqual([words(e.els.coins), words(e.els.setup)], ['+100 Coins', 'Your first one also gets you and your friend 100 Coins and a tin-can phone each.'], 'members hear their own amount');
  // The limit starts over every week, and a database that hasn't been updated still says a month.
  assert.deepEqual([e.F.per(), e.F.most(), (await e.F.load(true)).used], ['week', 10, 1]);
  const f = start('https://folioanalyzer.com/', { rpc: { bring_a_friend: { code: 'zyxw9876', joined: 9, done: 9, coins: 100, most: 10, earned: 900, month: 9 } } }); await f.sign({ id: 'm5' });
  assert.deepEqual([f.F.per(), (await f.F.load(true)).used], ['month', 9]);
  // The page accepts exactly the codes the database makes.
  const sql = readFileSync(path.join(ROOT_DIR, 'supabase/migrations/20270310000000_bring_a_friend.sql'), 'utf8'), letters = sql.match(/substr\('([a-z0-9]+)'/)[1], rule = js.match(/CODE = \/\^(\[[^\]]+\])\{8\}\$\//)[1];
  assert.ok(sql.includes(`'^${rule}{8}$'`)); assert.equal('abcdefghijklmnopqrstuvwxyz0123456789'.replace(new RegExp(`[^${rule.slice(1, -1)}]`, 'g'), ''), letters);
});

// Functions cut out of the page's own files, to run without a browser.
const srcOf = (f) => readFileSync(path.join(ROOT_DIR, 'src', f), 'utf8');
const cut = (f, ...names) => names.map(name => { const s = srcOf(f), i = s.indexOf(`function ${name}(`); assert.ok(i >= 0, `${name} in ${f}`); return s.slice(i, s.indexOf('\n}', i) + 2); }).join('\n');
const lines = (f, ...starts) => starts.map(x => { const l = srcOf(f).split('\n').find(l => l.startsWith(x)); assert.ok(l, `${x} in ${f}`); return l; }).join('\n');
const plain = (html) => html.replace(/<[^>]+>/g, ' ').replace(/&nbsp;|\u00a0/g, ' ').replace(/&amp;/g, '&').replace(/&middot;/g, '·').replace(/&times;/g, '×').replace(/\s+/g, ' ').replace(/ ([.,)])/g, '$1').trim();

test('First page: what members are building shows real results and things members did, and nobody by name', async () => {
  const dom = {}, rpc = [], el = () => ({ html: '', classList: { add() {}, remove() { dom.shown = true; }, toggle: (c, on) => { dom[c] = on; } }, set innerHTML(v) { dom.html = v; }, querySelector: (q) => (dom.html || '').includes(`class="${q.slice(1)}`) ? { addEventListener() {}, append() {} } : null });
  const answers = {}, env = { document: { addEventListener() {}, getElementById: el, createElement: () => ({}) }, window: {}, supabaseClient: { rpc: async (fn) => { rpc.push(fn); return fn in answers ? { data: answers[fn] } : { error: { code: 'PGRST202' } }; } }, FOUNDING: 'founding_xxvi',
    BADGE_BY_ID: { founding_xxvi: { name: 'Founding 2026' }, diamond: { name: 'Diamond Hands' } }, badgeArt: (id) => `[${id}]`, coinIcon: () => '[coin]', VIS_ICONS: { lock: 'M0 0' }, SHOW_RANKS: false, timeAgo: () => '2h ago', escapeHtml: (x) => String(x).replace(/&/g, '&amp;').replace(/</g, '&lt;') };
  const page = () => new Function(...Object.keys(env), `${lines('app/28-showcase.js', 'const r1 =', 'const signPct =', 'const quarterLabel =')}\n${cut('app/28-showcase.js', 'sparkPath')}\n${lines('app/02-helpers.js', 'const fmtPoints =', 'const fmtCount =')}\n${srcOf('app/17d-spotlight.js')}\nreturn { membersNowHtml, loadMembersNow, LATELY };`)(...Object.values(env));
  const at = new Date().toISOString(), now = at.slice(0, 10), T = (kind, ret, who, as_of = now) => ({ kind, ret, who, as_of }), did = (kind, what, n = 1, pro = false) => ({ kind, what, n, pro, at });
  const year = (p, b) => ({ line: [[365, 0, b == null ? null : 0], [180, p / 2, b == null ? null : b / 2], [0, p, b]], sp: b, from: now, to: now }), html = (got) => page().membersNowHtml({ tops: [], ...got }), words = (got) => plain(html(got));
  const list = [did('trade', { t: 'NVDA', s: 'buy' }, 1, true), did('trade', { t: 'KO', s: 'sell' }, 2), did('badge', { id: 'founding_xxvi' }), did('badge', { id: 'diamond' }, 3, true), did('item', { slot: 'hand', id: 'boba', name: 'Bubble tea' }), did('report', { p: '2026-11-30', q: false }, 1, true), did('report', { p: '2026-09-30', q: true }, 2)];
  // Each kind the database sends has its words, and the other way around.
  const sql = readFileSync(path.join(ROOT_DIR, 'supabase/migrations/20270318000000_first_page.sql'), 'utf8'), kinds = [...sql.slice(sql.indexOf('with things as'), sql.indexOf('shown as')).matchAll(/'(trade|report|badge|item|\w+)'(?: as kind)?, jsonb_build_object\(/g)].map(m => m[1]);
  assert.deepEqual(kinds.sort(), Object.keys(page().LATELY).sort());
  const said = words({ lately: list });
  for (const x of ['A Pro member bought NVDA', '2 members sold KO', 'A new member got the Founding 2026 badge', '3 Pro members earned the Diamond Hands badge', 'A member got their Foo something new: Bubble tea', 'A Pro member’s November report is out', '2 members’ Q3 2026 reports are out']) assert.ok(said.includes(x), `${x} in ${said}`);
  // Too little to show, or things this version doesn't know: nothing, not a half-empty list.
  assert.equal(html({ lately: list.slice(0, 2) }), ''); assert.equal(html({ lately: [...list.slice(0, 2), did('later', {}), did('badge', { id: 'unknown' }), did('item', { slot: '../x', id: 'y', name: 'Z' })] }), ''); assert.equal(html({}), ''); assert.equal(page().membersNowHtml(null), '');
  assert.ok(!html({ lately: [did('trade', { t: '<img src=x>', s: 'buy' }), ...list.slice(0, 2)] }).includes('<img src=x'));
  assert.match(words({ lately: list, coins: { month: '2026-12-01', winners: 5, coins: 100 }, pro_only: 1, joined: 40 }), /5 members got 100 Coins each for December’s leaderboard 1 more trade that only Pro members can see 40 investors joined in the past 30 days/);
  // The result: one member, everyone, or the top 25%, next to the S&P 500 only when it's theirs to compare with.
  assert.match(words({ tops: [T('pro', 41.26, 'one')], year: year(41.3, 17.2) }), /A Pro member’s past year \+41\.3% 24\.1 points ahead of the S&P 500 S&P 500 \+17\.2%/);
  assert.match(words({ tops: [T('pro', 28, 'all'), T('free', 12, 'all'), T('fund', 31.4, 'top')], year: year(28, 17.2) }), /Pro members’ past year On average \+28\.0%.*Free members, on average \+12\.0% Top hedge funds we track ≈\+31\.4%/);
  assert.match(words({ tops: [T('pro', 58, 'top'), T('free', 22, 'top')], year: year(58, 17.2) }), /Top Pro players’ past year Average of the top 25%.*Top free members \+22\.0%/);
  const behind = words({ tops: [T('pro', 9.8, 'one'), T('free', 12, 'one')], year: year(9.8, 17.2) }); assert.ok(behind.includes('+9.8% over the same days S&P 500 +17.2%') && !/ahead|behind|free/i.test(behind), behind);
  const alone = html({ tops: [T('pro', 41.3, 'one')], year: year(41.3, null) }); assert.ok(!alone.includes('S&amp;P') && alone.includes('yr-line') && !alone.includes('yr-index'));
  assert.ok(html({ tops: [T('pro', 41.3, 'one')], year: null }).includes('+41.3%'), 'the number stands on its own'); assert.equal(html({ tops: [T('pro', -4, 'one')], year: year(-4, 17) }), ''); assert.equal(html({ tops: [T('fund', 31.4, 'top')] }), '');
  assert.match(words({ tops: [T('pro', 41.3, 'one', '2026-09-30')], year: { ...year(41.3, 17.2), to: '2026-09-30' } }), /Sep 2025 Sep 2026.*up to their last report/);
  assert.ok(words({ tops: [T('pro', 5, 'one')], year: year(5, 1) }).includes('Past returns don’t predict future ones.'));
  // Fund estimates leave out dividends and members' results count them, so the small print says so whenever both are shown.
  assert.match(words({ tops: [T('pro', 5, 'one'), T('fund', 31.4, 'top')], year: year(5, 1) }), /dividends included\. Funds are the average of the top 25%, estimated from public filings, without dividends\./); assert.ok(!/Funds are/.test(words({ tops: [T('pro', 5, 'one')], year: year(5, 1) })));
  // A database without first_page() still shows the number, asked for once; no answer at all leaves the page as it was.
  answers.group_tops = [T('pro', 41.3, 'one')]; const old = page(); await old.loadMembersNow(); await old.loadMembersNow(); assert.deepEqual(rpc, ['first_page', 'group_tops']); assert.ok(dom.shown && dom['is-one'] && dom.html.includes('+41.3%'));
  delete answers.group_tops; delete dom.shown; await page().loadMembersNow(); assert.equal(dom.shown, undefined);
  answers.first_page = { tops: [T('pro', 41.3, 'one')], year: year(41.3, 17.2), lately: list }; await page().loadMembersNow(); assert.ok(dom.shown && dom['is-one'] === false);
  // Studio has a sentence for each reason the database gives for a hidden result.
  const reasons = sql.slice(sql.indexOf('function public.admin_first_page')), why = new Function(`${srcOf('studio/first-page.js')}\nreturn FIRST_WHY;`)(); assert.deepEqual([...reasons.matchAll(/then '(\w+)'/g)].map(m => m[1]).sort(), Object.keys(why).sort());
});

// Weekday bars of an index that pays dividends, so its two lines differ.
const indexBars = (from, to) => { const all = []; for (let t = Date.parse(`${from}T12:00:00Z`), i = 0; t <= Date.parse(`${to}T12:00:00Z`); t += 864e5) { const d = new Date(t); if (d.getUTCDay() % 6 === 0) continue; const close = 400 * Math.exp(i * 3e-4 + .06 * Math.sin(i / 19)); all.push({ date: d.toISOString().slice(0, 10), close, i: i++ }); } return all.map(b => ({ ...b, adjClose: b.close * (.9 + .1 * b.i / all.length) })); };
const aheadOf = (bars, env = {}) => {
  const window = { location: {} }, asked = [], MarketClient = { fetchHistory: async (symbols, range) => { asked.push(range); return { SPY: { bars: bars.filter(b => b.date >= `${Number(bars.at(-1).date.slice(0, 4)) - parseInt(range, 10)}${bars.at(-1).date.slice(4)}`) } }; } };
  const all = { window, document: { addEventListener() {}, getElementById: () => null }, MarketClient, supabaseClient: null, ...env };
  new Function(...Object.keys(all), `${lines('app/28-showcase.js', 'const r1 =', 'const signPct =')}\n${lines('app/02-helpers.js', 'const fmtPoints =', 'const fmtCount =')}\nconst escapeHtml = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');\n${srcOf('app/17h-ahead.js')}`)(...Object.values(all));
  return { ...window.folioAhead, asked };
};
test('The S&P 500 next to funds, Congress and members covers the same days as their results', async () => {
  const { periodStart, idxOnOrBefore, asReported } = await import('../scripts/ci-ingest/lib/arena.mjs'), { boardResults } = await import('../supabase/functions/_shared/record.mjs');
  const bars = indexBars('2022-06-01', '2028-12-29'), r1 = (n) => Math.round(n * 10) / 10;
  for (const year of [2026, 2027, 2028]) {
    const seen = bars.filter(b => b.date <= `${year}-12-31`), cal = seen.map(b => b.date), { indexTo } = aheadOf(seen), days = seen.filter(b => b.date >= `${year}-01-01`);
    for (const b of days) for (const period of ['3M', 'YTD', '1Y', '3Y']) {   // funds and Congress: prices only
      const a = seen[idxOnOrBefore(cal, periodStart(b.date, period))];
      assert.equal(await indexTo(b.date, period), r1(asReported(period, (b.close / a.close - 1) * 100, a.date, b.date)), `${period} to ${b.date}`);
    }
    for (const b of days.filter((x, i) => i % 9 === 0 || days[i + 1]?.date.slice(0, 7) !== x.date.slice(0, 7))) for (const row of boardResults([[bars[0].date, { SPY: 10 }]], { SPY: { bars: seen } }, b.date)) {   // members: someone who only ever held the index
      const line = await indexTo(b.date, row.period, true); assert.ok(Math.abs(line - row.ret) <= .0551, `${row.period} to ${b.date}: a member with only the index has ${row.ret}, the line says ${line}`);
    }
  }
  const { indexTo, asked } = aheadOf(bars);
  assert.deepEqual([await indexTo('2028-12-30'), await indexTo('2029-01-02', 'M'), await indexTo('2020-05-04', '3Y')], [null, null, null], 'no number without that day’s close or a start');
  assert.ok(asked.includes('5y') && asked.includes('2y')); assert.notEqual(await indexTo('2028-12-29', '1Y', true), await indexTo('2028-12-29'), 'with dividends and without are different numbers');
});

test('Who’s beating the market: best first, with the S&P 500 where it belongs', async () => {
  const { listHtml, load } = aheadOf(indexBars('2024-01-01', '2026-12-23')), fund = (name, est, more) => ({ key: `k-${name}`, name, est, low: est - 1, high: est + 1, ...more });
  const order = (html) => [...html.matchAll(/<li( class="beat-line")?>.*?<b>([^<]*)/g)].map(m => m[1] ? 'S&P 500' : m[2]), green = (html) => (html.match(/is-ahead/g) || []).length;
  const rows = [fund('A', 38.2), fund('B', 21.4), fund('C', 14.3), fund('D', 8.9)], mid = listHtml({ rows, index: 17.2 });
  assert.deepEqual([order(mid), green(mid)], [['A', 'B', 'S&P 500', 'C', 'D'], 2]); assert.match(plain(mid), /A 21\.0 points ahead ≈\+38\.2%.*S&P 500 \+17\.2% C 2\.9 points behind/);
  assert.deepEqual([order(listHtml({ rows, index: 40 })), order(listHtml({ rows, index: 1 }))], [['S&P 500', 'A', 'B', 'C', 'D'], ['A', 'B', 'C', 'D', 'S&P 500']]);
  const tie = listHtml({ rows, index: 21.4 }); assert.deepEqual([order(tie), green(tie)], [['A', 'S&P 500', 'B', 'C', 'D'], 1]); assert.match(plain(tie), /B Level with it/);
  const down = listHtml({ rows: [fund('A', -3), fund('B', -12.5)], index: -9.4 }); assert.deepEqual([order(down), green(down), down.match(/--w:[\d.-]+/g)], [['A', 'S&P 500', 'B'], 1, ['--w:0.000', '--w:0.000']]);
  const none = listHtml({ rows: [fund('A', 5, { meta: { manager: 'Jo <b>' } })], index: null }); assert.deepEqual([order(none), green(none)], [['A'], 0]); assert.match(none, /<small>Jo &lt;b><\/small>/);
  assert.match(plain(listHtml({ rows: [fund('A', 12)], index: 10 }, '3Y')), /A 2\.0 points a year ahead ≈\+12\.0% \/yr S&P 500 \+10\.0% \/yr/);
  assert.equal(await load('known'), null, 'nothing to show without the database');
  const db = (rows) => aheadOf(indexBars('2024-01-01', '2026-12-23'), { supabaseClient: { rpc: async () => ({ data: rows }) } });
  const got = await db([fund('B', '7.04', { as_of: '2026-12-22' }), fund('A', '9.96', { as_of: '2026-12-23' }), fund('C', 'x', {})]).load('known');
  assert.deepEqual([got.rows.map(r => [r.name, r.est]), typeof got.index], [[['A', 10], ['B', 7]], 'number']); assert.equal((await db([fund('A', 3, { as_of: '2026-12-26' })]).load('known')).index, null, 'results up to a day without a close stand alone');
});

test('Hedge funds ranks every fund for Pro: the ten best, all of them, or one style. Everyone else sees the well-known five', async () => {
  const on = {}, asks = [], box = { dataset: {}, innerHTML: '', classList: { remove() {}, toggle() {} }, scrollIntoView() { box.back = true; } }; let pro = true;
  const all = Array.from({ length: 27 }, (_, i) => ({ key: `f${i}`, name: `Fund ${i}`, est: 60 - i * 2.5, low: 59 - i * 2.5, high: 61 - i * 2.5, as_of: '2026-12-23', meta: { style: ['value', 'quant', 'macro'][i % 3], cub: i % 9 === 0 } }));
  const table = new Proxy({}, { get: (t, k) => k === 'then' ? (ok) => ok({ data: [...all].reverse() }) : (...a) => { asks.push([k, ...a].join(' ')); return table; } });
  const { funds } = aheadOf(indexBars('2022-06-01', '2026-12-23'), { ...new Function(`${lines('app/11-funds.js', 'const FUND_STYLES =', 'const isStyle =')} return { FUND_STYLES, isStyle };`)(), document: { addEventListener: (ev, f) => { on[ev] = f; }, getElementById: (id) => id === 'hf-top' ? box : null },
    supabaseClient: { from: () => table, rpc: async (fn) => { asks.push(fn); return { data: all.slice(0, 5) }; } }, state: { activeTab: 'hedge-funds' }, isPro: () => pro, hf: { list: all }, keepFocus: (draw) => draw(), skeletonHtml: () => '' });
  const shown = () => [...box.innerHTML.matchAll(/<b>Fund (\d+)/g)].map(m => Number(m[1])), text = () => plain(box.innerHTML), upTo = (n) => Array.from({ length: n }, (_, i) => i), press = () => on.click({ target: { closest: (q) => q === '[data-beat-all]' ? {} : null } });
  await funds('1Y'); assert.deepEqual(shown(), upTo(10)); assert.match(text(), /^Who’s beating the market The best of the funds we track, by the past year\..*S&P 500 \+.* Show all 27 funds Estimates from public filings/); assert.ok(!box.innerHTML.includes('data-beat-style'));
  assert.ok(asks.includes('gte meta->coverage 50'), 'only funds Folio can estimate well enough');
  await press(); assert.deepEqual(shown(), upTo(27)); assert.match(text(), /Every fund we can estimate, by the past year\. All styles \(27\) Value \(9\) Quant \(9\) Macro \(9\) Tiger cubs \(3\) /); assert.match(text(), /Show only the top 10/);
  const pick = async (value) => { on.change({ target: { matches: (q) => q === '[data-beat-style]', value } }); await new Promise(r => setTimeout(r)); };
  await pick('cub'); assert.deepEqual(shown(), [0, 9, 18]); assert.match(box.innerHTML, /<option value="cub" selected>/); await pick('quant'); assert.deepEqual(shown(), all.map((f, i) => i).filter(i => i % 3 === 1));
  await funds('3Y'); assert.equal(shown().length, 9, 'another period keeps the style'); assert.match(text(), /by the past three years, per year\./); await pick(''); assert.equal(shown().length, 27);
  await press(); assert.deepEqual([shown(), box.back], [upTo(10), true]);
  // Without Pro: the five well-known ones, and the database is never asked for the rest.
  pro = false; asks.length = 0; await funds('1Y'); assert.deepEqual([shown(), asks], [upTo(5), ['arena_benchmarks']]); assert.match(text(), /All five of these well-known funds are ahead of the S&P 500 over the past year\..*Rank all 27 funds with Pro$/); assert.ok(!/data-beat-(all|style)/.test(box.innerHTML));
});

test('The leaderboard says how many are ahead of the S&P 500, and draws its line in the right place', () => {
  const at = (period) => new Function('window', 'lbPeriod', `${lines('app/28-showcase.js', 'const r1 =', 'const signPct =')}\n${lines('app/02-helpers.js', 'const fmtCount =')}\nconst capital = (s) => s[0].toUpperCase() + s.slice(1);\n${lines('member/leaderboard.js', 'const lbAhead =', 'const lbIndexLine =')}\n${cut('member/leaderboard.js', 'lbVersus')}\nreturn { lbVersus, lbIndexLine };`)({ folioAhead: { lineHtml: () => 'LINE' } }, () => period);
  const { lbVersus, lbIndexLine } = at('M'), rows = [6.8, 5.8, 4.7, 3.6, 2.6, 1.6, .5].map(value => ({ value })), say = (sp, total = 9) => plain(lbVersus('returns', { rows, total }, sp)), where = (sp) => rows.concat(null).map((r, i) => lbIndexLine(rows, i, sp) ? i : 0).filter(Boolean);
  assert.deepEqual([2.1, 9, .3, 6.7, 6.8, null].map(sp => say(sp)), ['5 of 9 are ahead of the S&P 500 (+2.1%).', 'The S&P 500 (+9.0%) is ahead of everyone.', 'Everyone listed is ahead of the S&P 500 (+0.3%).', '1 of 9 is ahead of the S&P 500 (+6.7%).', 'The S&P 500 (+6.8%) is ahead of everyone.', '']);
  assert.equal(say(.3, 7), 'All 7 are ahead of the S&P 500 (+0.3%).'); assert.deepEqual([2.1, 9, .3, 4.7, 4.6, null].map(where), [[5], [], [7], [], [3], []], 'never inside the podium');
  assert.equal(plain(at('3Y').lbVersus('congress', { rows: [{ value: 9, con: true }, { value: 8 }, { value: 2, con: true }] }, 4)), '1 of 2 members of Congress is ahead of the S&P 500 (+4.0% a year).', 'you aren’t counted as a member of Congress');
});

test('Your return on the Overview: the same days as the Performance tab, and no period the trades don’t cover', () => {
  const window = { addEventListener() {} }, state = { perfRange: '1Y' }, today = '2026-12-23', day = (n) => new Date(Date.parse(`${today}T12:00:00Z`) - n * 864e5), line = (days) => [...Array(days)].map((_, i) => ({ date: day(days - 1 - i), portIdx: 100 * (1 + i * .001), spIdx: 100 * (1 + i * .0005) }));
  new Function('window', 'state', 'document', `const TODAY_STR = '${today}';\n${lines('app/28-showcase.js', 'const r1 =', 'const signPct =')}\n${lines('app/02-helpers.js', 'const fullDate =', 'const nearDay =')}\n${lines('app/05-market.js', 'const PERF_DAYS =', 'const ptDay =')}\n${cut('app/05-market.js', 'shiftDate', 'perfSlice')}\nwindow.slice = perfSlice;\n${srcOf('app/07a-your-return.js')}`)(window, state, { addEventListener() {} });
  const R = window.folioReturn, full = line(400), all = R.spansOf(full), r2 = (n) => Math.round(n * 100) / 100;
  assert.deepEqual(Object.keys(all), ['1M', '3M', '6M', 'YTD', '1Y', 'ALL'], 'three years would only repeat everything under the wrong name'); assert.deepEqual(Object.keys(R.spansOf(line(20))), ['ALL']); assert.deepEqual(R.spansOf([]), {});
  for (const k of Object.keys(all)) { const s = window.slice(full, k), a = s[0], z = s.at(-1); assert.deepEqual([all[k].p, all[k].b, all[k].to], [r2((z.portIdx / a.portIdx - 1) * 100), r2((z.spIdx / a.spIdx - 1) * 100), today], k); assert.ok(all[k].line.length <= 92 && all[k].line.at(-1)[1] === all[k].p, `${k} is drawn up to its last day`); }
  assert.equal(R.pick({ all }).k, '1Y'); state.perfRange = '3Y'; assert.equal(R.pick({ all }).k, 'ALL'); Object.assign(state, { perfRange: 'CUSTOM', perfFrom: '2026-07-01', perfTo: '2026-09-30' }); assert.equal(R.pick({ all }), null, 'picked dates wait for the prices');
  const own = R.pick({ all, pts: full }); assert.deepEqual([own.k, own.from, own.to, plain(R.when(own))], ['CUSTOM', '2026-06-30', '2026-09-30', 'Jul 1 to Sep 30']);
  assert.deepEqual([R.when({ k: '1Y' }), plain(R.when(all.ALL.from ? { ...all.ALL, k: 'ALL' } : {}, all.ALL.from)), plain(R.when({ k: 'ALL', from: '2026-03-02' }, '2025-01-05'))], ['past year', `since your first trade, ${new Date(`${all.ALL.from}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' })}`, 'since Mar 2, 2026']);
});

test('Member portfolios: what a member doesn’t share stays blank, never 0.0% or $0.00', () => {
  const box = { innerHTML: '' }, member = (more) => ({ username: 'ana', display_name: 'Ana', top: [], positions: 4, followers: 0, as_of: '2026-12-23', ret_1y: null, since: null, value: null, size: null, ...more });
  const show = (m) => { new Function('document', 'hfMembers', `const TODAY_STR = '2026-12-23', DELAY_WORDS = {}, avatarImg = () => '', trustTag = () => '', credIcon = () => '', credTierChip = () => '', fmtUSD = (n) => '$' + n.toFixed(2), escapeHtml = String;\n${lines('app/28-showcase.js', 'const signPct =')}\n${lines('app/02-helpers.js', 'const fmtCount =')}\n${cut('app/05-market.js', 'shiftDate')}\n${cut('app/14-actions.js', 'renderHfMembers')}\nrenderHfMembers();`)({ getElementById: () => box }, { sort: 'return', data: { total: 1, members: [member(m)] } }); return plain(box.innerHTML); };
  assert.doesNotMatch(show({}), /%|\$|1 year/); assert.match(show({ ret_1y: 0, since: '2025-11-03' }), / 0\.0% 1 year /); assert.match(show({ ret_1y: 24.13, since: '2026-08-03', value: 1200 }), /\+24\.1% since Aug 2026 .*\$1200\.00/);
  assert.match(show({ size: '$10k to $50k' }), /\$10k to \$50k/);
});

test('Reports of holdings: how often they come follows what’s shared, by the same rule as the database', () => {
  const pace = new Function('data', 'set', `const monthly = { data };\n${cut('app/28-showcase.js', 'reportPace')}\nreturn reportPace(set);`), at = (delay, holdings = 'top') => ({ delay, holdings }), chose = (chosen) => ({ pace: null, chosen });
  // report_pace() in 20270317000000_share_and_earn.sql: quarterly profiles report each quarter unless they asked for monthly, the others each month unless they turned it off
  assert.deepEqual([null, true, false].map(c => [0, 1, 7, 30, 45, 90].map(d => pace(chose(c), at(d)))), [
    ['month', 'month', 'month', 'month', 'month', 'quarter'], ['month', 'month', 'month', 'month', 'month', 'month'], ['', '', '', '', '', 'quarter']]);
  assert.deepEqual([0, 90].map(d => pace(chose(true), at(d, 'none'))), ['', ''], 'hidden holdings are never reported');
  assert.deepEqual([pace(null), pace({ pace: 'quarter', chosen: null }), pace({ pace: null, chosen: null })], ['', 'quarter', ''], 'without settings, what the database says');
  assert.deepEqual([pace({ enabled: true }, at(90)), pace({ enabled: false }, at(90)), pace({ enabled: true }, at(0, 'none'))], ['month', '', ''], 'an older database promises nothing for quarters');
  const post = new Function(`const escapeHtml = String, pctTxt = String, fmtShortDate = String;\n${lines('app/02-helpers.js', 'const reportMonth =')}\n${lines('app/02-helpers.js', 'const fmtCount =')}\n${lines('app/28-showcase.js', 'const quarterLabel =')}\n${cut('app/22-feed.js', 'reportItemHtml')}\nreturn reportItemHtml;`)();
  assert.match(plain(post({ p: '2026-09-30', q: true, n: 9, top: [{ t: 'AAPL', w: 20 }] })), /^Q3 2026 report ?Top 1 of 9 holdings/); assert.match(plain(post({ p: '2026-11-30', n: 1, top: [{ t: 'AAPL', w: 20 }] })), /^November 2026 report/);
});

test('Studio’s Retention page: shares, weeks and groups say what the numbers say', () => {
  const { shareOf, stayWeeks, stayGroups, stayPath } = new Function(`${lines('app/02-helpers.js', 'const fmtCount =')}\n${lines('studio/retention.js', 'const shareOf =', 'const countOf =')}
    const studioDate = (d) => new Date(d + 'T12:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
    ${cut('studio/retention.js', 'stayPath', 'stayGroups', 'stayWeeks')}\nreturn { shareOf, stayWeeks, stayGroups, stayPath };`)();
  assert.deepEqual([[0, 0], [3, 0], [3, 3], [1000, 999], [1000, 1], [8, 5]].map(shareOf), ['—', '0%', '100%', '99%', '1%', '63%'], 'never all while someone is missing, never none while someone came back');

  const none = [...Array(8)].map(() => null), some = (...pairs) => pairs.concat(none).slice(0, 8);
  const table = stayWeeks({ members: 1200, everyone: some([10, 5], null), joined: [{ week: '2026-11-30', members: 4, weeks: some([4, 4]) }, { week: '2026-12-21', members: 1, weeks: none }] });
  const rows = table.match(/<tr.*?<\/tr>/gs).map(r => plain(r));
  assert.deepEqual(rows, ['Joined Members Week 1 Week 2 Week 3 Week 4', 'Everyone 1,200 50% Not known yet Not known yet Not known yet', 'Nov 30 – Dec 6 4 100% Not known yet Not known yet Not known yet',
    'Dec 21 – 27 1 Not known yet Not known yet Not known yet Not known yet'], 'a week that is not known stays blank, never 0%');
  assert.match(table, /title="5 of 10 members came back in week 1"/);
  assert.equal((stayWeeks({ members: 9, everyone: some([9, 1], [9, 1], [9, 1], [9, 1], [9, 1], [9, 0]), joined: [] }).match(/scope="col">Week/g) || []).length, 6, 'as many weeks as there are numbers for');

  const groups = (stock, none, friend, own) => plain(stayGroups({ groups: { stock, none, friend, own } }));
  assert.equal(groups([4, 3], [6, 1], [0, 0], [10, 4]), 'Who comes back Added a stock 3 of 4 75% No stock yet 1 of 6 17%', 'nobody to compare with: that pair isn’t there');
  assert.equal(groups([0, 0], [6, 1], [0, 0], [6, 1]), '');
  assert.equal(plain(stayPath({ path: { joined: 8, confirmed: 7, stock: 4, back: 3, recent: 0 } })), 'Joined 8 100% Confirmed their email 7 88% Added a stock 4 50% Came back another day 3 38% Back in the past 7 days 0 0%');
});

test('Retention: what stands out is more than chance, and every line has a name', () => {
  const src = srcOf('studio/retention.js');
  const at = (d, extra = '') => new Function('d', `const pageName = (p) => 'Page ' + p, escapeHtml = (x) => x, studioDate = (x) => x, d3 = { sum: (a, f = Number) => a.reduce((t, x) => t + f(x), 0) };
    ${readFileSync(path.join(ROOT_DIR, 'src/app/02-helpers.js'), 'utf8').split('\n').filter(l => l.startsWith('const fmtCount =')).join('')}
    ${src.slice(src.indexOf('const shareOf ='), src.indexOf('async function loadStudioStay'))}\n${src.slice(src.indexOf('// ---- What brings them back'), src.indexOf('function renderStudioStay()'))}\n${extra}`)(d);
  const read = (name) => readFileSync(path.join(ROOT_DIR, `supabase/migrations/${name}.sql`), 'utf8'), names = at(null, 'return { CAME_BY, FIRST_DID, WHY_LEFT };'), sql = read('20270315000000_weekly_recap');
  const listed = (after, sql = read('20270314000000_what_keeps_members')) => sql.slice(sql.indexOf(after)).match(/ in \(([^)]*)\)/)[1].match(/'([a-z]+)'/g).map(x => x.slice(1, -1)).sort();
  assert.deepEqual(Object.keys(names.CAME_BY).sort(), listed('add constraint page_views_came_from', sql)); assert.deepEqual(Object.keys(names.WHY_LEFT).sort(), listed('create table if not exists public.leaving'));
  const kinds = [...sql.slice(sql.indexOf('compared as ('), sql.indexOf('select jsonb_build_object(\n')).matchAll(/unnest\(array\[([^\]]*)\]\)|union all select '([a-z]+)', \(/g)].flatMap(m => (m[1] || m[2]).match(/[a-z]+/g)), more = ['20270328000000_tours', '20270330000000_daily_checkins', '20270331000000_syndicates'].flatMap(f => [...read(f).matchAll(/union all select ''([a-z]+)'', \(/g)].map(m => m[1])).filter(k => !kinds.includes(k)); assert.deepEqual(Object.keys(names.FIRST_DID).sort(), [...kinds, ...more].sort());

  // [what, did, of them back, didn't, of them back]
  const far = (...n) => at([['x', ...n]], 'return farApart(d[0]);');
  assert.equal(far(40, 30, 60, 20), true); assert.equal(far(60, 20, 40, 30), true, 'the other way around stands out too'); assert.equal(far(40, 20, 60, 28), false, 'close'); assert.equal(far(4, 4, 80, 10), false, 'too few did'); assert.equal(far(80, 70, 4, 0), false, 'or didn’t'); assert.equal(far(10, 10, 20, 20), false, 'all the same');
  const first = { members: 100, stayed: 50, next: null, did: [['arena', 20, 10, 80, 40], ['push', 40, 30, 60, 20], ['five', 50, 40, 50, 10], ['unknown', 50, 40, 50, 10]] };
  const html = at({ first }, 'return stayFirst(d);'), rows = [...html.matchAll(/<th scope="row">([^<]*)</g)].map(m => m[1]);
  assert.deepEqual(rows, ['Added 5 or more stocks', 'Turned on notifications'], 'largest gap first'); assert.match(html, /<b>50%<\/b> opened Folio in their second week/); assert.match(html, /Too close to call:<\/b> went to the Arena\./); assert.ok(!html.includes('unknown'));
  assert.match(html, /--a:0\.800;--b:0\.200/); assert.match(html, /doesn’t prove/);
  const early = at({ first: { members: 3, stayed: 3, next: '2027-01-09', did: [['five', 3, 3, 0, 0]] } }, 'return stayFirst(d);'); assert.ok(!early.includes('%')); assert.match(early, /So far: 3\. The next one counts on 2027-01-09\./);
  assert.match(at({ first: { ...first, did: [first.did[0]] } }, 'return stayFirst(d);'), /No first step stands out yet/);

  // The other parts, and the page in words: totals, and nothing that isn't known.
  const d = { today: '2027-01-20', counted: '2026-12-17', members: 30, new_today: 0, path: { joined: 30, confirmed: 20, stock: 15, back: 12, recent: 6 }, groups: { stock: [15, 9], none: [15, 3], friend: [0, 0], own: [30, 12] }, active: { today: 1, week: 6, week_before: null, month: 14, month_before: null, days: null },
    everyone: [[20, 8], null], joined: [{ week: '2026-12-14', members: 30, weeks: [[20, 8], null] }], by_week: [{ day: '2027-01-11', members: 9, visitors: 4, new: 2, back: 3, quiet: 1 }, { day: '2027-01-18', members: 6, visitors: 2, new: 1, back: 1, quiet: null }],
    came: { since: '2027-01-02', by: [['alert', 6, 3], ['direct', 2, 2]] }, reach: { mail: 5, push: 1 }, use: { members: 4, pages: [['top-holdings', 4, 9], ['stock', 2, 3], ['feed', 1, 1]] }, first, left: { all: 3, why: [['missing', 2], [null, 1]], stayed: { week: 1, longer: 2 } } };
  assert.equal(at(d, 'return lastWeek(d);'), ' The week of 2027-01-11: 2 new, 4 active again from the week before and 3 back after a break. 1 who were active the week before didn’t open Folio.'.replace('1 who were', '1 who was'));
  const why = at(d, 'return stayReasons(d);'); assert.match(why, /A notification<\/b><\/span><strong><i>6 visits<\/i> 75%/); assert.match(why, /Noted since 2027-01-02/); assert.ok(!why.includes('top-holdings')); assert.match(why, /Stock pages<\/b><\/span><strong><i>2 members<\/i> 50%/); assert.match(why, /reach 5 members, a notification 1\./);
  assert.match(at(d, 'return stayLeft(d);'), /3 people have deleted[^]*Something they need is missing<\/span><i><\/i><b>2[^]*Didn’t say<\/span><i><\/i><b>1[^]*A week or less<\/span><i><\/i><b>1[^]*Longer<\/span><i><\/i><b>2/); assert.equal(at({ left: { all: 0 } }, 'return stayLeft(d);'), '');
  const words = at(d, 'return stayWords(d);'); assert.match(words, /2027-01-11: 9, 4, 2, 3, 1; 2027-01-18: 6, 2, 1, 1, -/); assert.match(words, /Turned on notifications 30 of 40, 20 of 60/); assert.ok(!/undefined|null|NaN|\[object/.test(words + why), words);
  // Foo's tours: how many of those that began were finished. One that began before the first day shown never makes it more than all of them.
  const tours = { since: '2027-01-02', by: [['home', 10, 6, 3], ['ask:retirement', 4, 1, 3], ['you', 2, 3, 0], ['offer:back', 2, 2, 0]] }, shown = at({ ...d, tours }, 'return stayTours(d);');
  assert.match(shown, /<b>69%<\/b> of tours are finished/); assert.match(shown, /Started 13 times, finished 9, skipped 3\.[^]*Since 2027-01-02/); assert.match(shown, /Page home<\/b><\/span><strong><i>6 of 10<\/i> 60%/); assert.match(shown, /3 of 3<\/i> 100%/); assert.match(shown, /first questions<\/h3><ul><li><span>Page retirement<\/span><i>1 of 4<\/i><b>25%/); assert.match(shown, /Back after 30 days or more<\/span><i>2 of 2/);
  assert.match(at({ ...d, tours }, 'return stayWords(d);'), /Page home 10, 6, 3; Questions on Page retirement 4, 1, 3/); assert.equal(at(d, 'return stayTours(d);'), '', 'before the database counts them'); assert.match(at({ ...d, tours: { since: null, by: [] } }, 'return stayTours(d);'), /The first ones show up here/);
  // Where a tour loses people, and how short it could be. A last step with a button to press stays the last one.
  const steps = (n, act) => Array.from({ length: n }, (_, i) => ({ n: i + 1, say: [`Title ${i + 1}`], ...(act && i === n - 1 ? { act } : {}) })), tour = (stops, more = {}) => ({ name: 'home', steps: null, since: '2027-01-02', began: 60, done: 30, skipped: 28, stops, ...more }), where = (t, all = steps(5)) => { const c = at({ t, all }, 'return tourCut(d.t, d.all);'); return c && [c.at, c.n, c.of, c.keep, c.title]; };
  assert.deepEqual(where(tour({ 4: 22, 2: 4, 5: 2 })), [4, 22, 28, 3, 'Title 4']); assert.deepEqual(where(tour({ 4: 22, 2: 4, 5: 2 }), steps(5, 'x')), [4, 22, 28, 4, 'Title 4'], 'three steps and the button'); assert.deepEqual(where(tour({ 1: 25, 2: 4 })), [1, 25, 29, 2, 'Title 1'], 'two steps at least');
  for (const [why, t, all] of [['too few to say', tour({ 2: 19 })], ['most stop at the end', tour({ 5: 25, 2: 4 })], ['shortened already', tour({ 2: 40 }, { steps: 3 })], ['a tour of two', tour({ 1: 40 }), steps(2)], ['steps that aren’t there anymore', tour({ 7: 40 })], ['nothing yet', tour({})]]) assert.equal(where(t, all), null, why);
  assert.deepEqual(where(tour({ 1: 25 }, { name: 'start' }), steps(3)), [1, 25, 25, 0, 'Title 1'], 'said, but never shortened');
  const cutsOf = (...cuts) => at({ cuts, steps: steps(5) }, 'const tourStops = () => d.steps; return stayCuts(d.cuts);'); assert.match(cutsOf(tour({ 4: 22, 2: 6 })), /<b>Page home<\/b>22 of 28 skips are at step 4 of 5, “Title 4”\.<\/span><button type="button" data-tour-cut="home" data-steps="3"[^>]*>Shorten to 3 steps/);
  assert.match(cutsOf(tour({}, { steps: 3, since: '2027-01-20', began: 9, done: 6, skipped: 2 })), /Shortened to 3 of 5 steps on 2027-01-20\. Since then, 67% finish it \(6 of 9\)\.<\/span><button[^>]*data-steps=""[^>]*>Full tour/); assert.match(cutsOf(tour({}, { steps: 3, began: 0, done: 0, skipped: 0 })), /The new numbers start the day after/); assert.match(cutsOf(tour({ 2: 3 }), tour({ 1: 4, 3: 3 }, { name: 'you' }), tour({}, { name: 'inbox' })), /skipped 20 times[^]*Closest so far: Page you, 7 skips\./); assert.match(cutsOf(tour({})), /lets you shorten it\.<\/p>/, 'no skips at all');
  assert.match(cutsOf(tour({ 5: 25, 2: 4 })), /<b>Page home<\/b>Skipped 29 times, but ending it sooner wouldn’t help\.<\/span><\/li>/, 'most stop at the last step: said, without a button'); assert.equal(at({}, 'return stayCuts(undefined);'), '', 'before the database counts them');
  // The day's Coins: how many of those who were here collected them, and how often one member does.
  const daily = { coins: 10, week: { from: '2027-01-14', here: 8, took: 3 }, days: [['2027-01-19', 5, 2], ['2027-01-20', 4, 1]], often: [2, 1, 0] }, coins = at({ ...d, daily }, 'return stayDaily(d);');
  assert.match(coins, /10 a day · <button[^>]*data-studio-area="rewards"/); assert.match(coins, /<b>38%<\/b> of active members collected\.[^]*3 of the 8 members who opened Folio in the past 7 days\. Today so far: 1 of 4\./); assert.match(coins, /<span>Once<\/span><i>2 members<\/i><b>67%<\/b>[^]*2 to 6 times<\/span><i>1 member<\/i><b>33%<\/b>[^]*7 times or more<\/span><i>0 members<\/i><b>0%/);
  assert.match(at({ ...d, daily: { ...daily, week: { from: '2027-01-19', here: 5, took: 2 } } }, 'return stayDaily(d);'), /who opened Folio since 2027-01-19\./, 'the first days don’t claim a whole week'); assert.match(at({ ...d, daily: { ...daily, often: [0, 0, 0] } }, 'return stayDaily(d);'), /Nobody has collected any yet/);
  const off = at({ ...d, daily: { ...daily, coins: 0 } }, 'return stayDaily(d);'); assert.match(off, /Switched off · [^]*Nobody can collect while they’re off/); assert.ok(!/% ?<\/b> of active/.test(off)); for (const none of [null, undefined]) assert.equal(at({ ...d, daily: none }, 'return stayDaily(d);'), '', 'before the database counts them');
  assert.match(at({ ...d, daily }, 'return stayWords(d);'), /Daily Coins \(10 a day\): 3 of the 8 members here in the past 7 days collected them\. How often one member did: once 2, 2 to 6 times 1, 7 times or more 0\. By day \(members here, collected\): 2027-01-19: 5, 2; 2027-01-20: 4, 1\./);
  const { came, reach, use, first: f, left, ...before } = d; assert.ok(!/undefined|What brings/.test(at({ ...before, by_week: [{ day: '2027-01-18', members: 6, visitors: 2 }] }, 'return stayWords(d) + lastWeek(d);')), 'before the database has the new part');
});
// The visit counter on its own, with a browser that can be steered: the clock, the address, what the tab shows and what the database says.
function visitCounter({ stored = {}, account = { user: null }, ref = '', url = '/', nav = 'navigate', home = false, shown = 'visible', dnt = null, refuse = () => null } = {}) {
  const sent = [], on = {}, waits = [], [, search, hash] = url.match(/^\/([^#]*)(.*)$/), env = { sent, waits, away: [], now: Date.UTC(2027, 0, 5, 15), accountPlan: { status: 'ready', ...account }, store: { folio_vid: 'browser-1', ...stored },
    state: { activeTab: 'arena' }, location: { protocol: 'https:', hostname: 'folioanalyzer.com', pathname: '/', search, hash }, document: { visibilityState: shown, referrer: ref, addEventListener: (name, f) => { on[name] = f; } },
    listen: (name, f) => { on[name] = f; }, navigator: { doNotTrack: dnt }, window: { matchMedia: () => ({ matches: home }), folioTours: { back: (ms) => { env.away.push(Math.round(ms / 864e5)); } } }, performance: { getEntriesByType: () => [{ type: nav }] }, refuse };
  const src = srcOf('app/24-visits.js'), upTo = src.slice(0, src.indexOf('// Country and US state'));
  const page = new Function('env', `const { accountPlan, sent, store, state, location, document, navigator, window, performance } = env, localStorage = { getItem: (k) => store[k] ?? null, setItem: (k, v) => { store[k] = String(v); } };
    const Date = class extends globalThis.Date { constructor(...a) { super(...(a.length ? a : [env.now])); } static now() { return env.now; } }, openedAt = { search: location.search, hash: location.hash };
    const addEventListener = env.listen, setTimeout = (f, ms) => { env.waits.push([f, ms]); }, settleProPage = () => {}, routeFor = (tab) => '#/' + tab;
    const history = { replaceState: (a, b, to) => { const [, q, h] = to.match(/^\\/([^#]*)(.*)$/); location.search = q; location.hash = h; } };
    const SUPABASE_URL = '', SUPABASE_KEY = 'public', fetch = () => ({ catch() {} }), visitorCountry = () => null, visitorGeo = () => ({ then(f) { f({}); return { then() {} }; } });
    const supabaseClient = { rpc: (name, x) => { sent.push([name, x]); return Promise.resolve({}); },
      from: () => ({ insert: (r) => { const error = env.refuse(r); sent.push([error ? 'refused' : 'visit', r.path, r.user_id, r.came_from]); return Promise.resolve({ error }); } }) };
    ${upTo}\nreturn { track: trackPageView, flush: flushPageViews, noteFrom, noteAction, noteTour, known: () => { trackAuthKnown = true; } };`)(env);
  return Object.assign(env, page, { names: () => sent.map(x => x[0]), visits: () => sent.filter(x => x[0] === 'visit').map(x => x.slice(1).map(v => v ?? '-').join(' ')),
    later: (minutes) => { env.now += minutes * 60e3; }, look: (how) => { env.document.visibilityState = how; on.visibilitychange(); }, press: () => on.pointerdown(),
    settle: () => { waits.splice(0).filter(([, ms]) => ms === 2000).forEach(([f]) => f()); } });
}
test('Visits: logging in on a page makes it the member’s visit once, and an admin’s browser is never counted', () => {
  const at = (stored, account) => visitCounter({ stored, account });
  const v = at({}, { user: null }); v.track('/arena'); assert.deepEqual(v.sent, [], 'waits until it knows who is signed in'); v.known(); v.flush(); assert.deepEqual(v.sent, [['visit', '/arena', null, 'direct']]);
  v.accountPlan.user = { id: 'me' }; v.flush(); v.flush(); assert.deepEqual(v.names(), ['visit', 'record_view_time'], 'logging in claims the page once'); assert.equal(v.sent[1][1].p_visitor, 'browser-1');
  v.track('/history'); assert.deepEqual(v.sent[2], ['visit', '/history', 'me', undefined]); v.flush(); assert.equal(v.sent.length, 3, 'a visit that is already the member’s isn’t claimed again');

  const admin = at({}, { user: { id: 'boss' }, isAdmin: true }); admin.track('/studio'); admin.known(); admin.flush(); assert.deepEqual(admin.names(), ['mark_staff_visitor']);
  const late = at({}, { user: null }); late.known(); late.track('/arena'); late.accountPlan.user = { id: 'boss' }; late.accountPlan.isAdmin = true; late.flush(); assert.deepEqual(late.names(), ['visit', 'mark_staff_visitor'], 'an admin who logs in claims nothing');
  const out = at({ folio_staff: '1', folio_staff_marked: 'browser-1' }, { user: null }); out.known(); out.track('/arena'); assert.deepEqual(out.sent, [], 'an admin’s browser, logged out');
  const own = at({ folio_staff: '1', folio_staff_marked: 'browser-1' }, { user: { id: 'test' } }); own.known(); own.track('/arena'); assert.deepEqual(own.visits(), ['/arena test direct'], 'noted, so Studio knows whose account it is');
  const unmarked = at({ folio_staff: '1' }, { user: { id: 'test' } }); unmarked.known(); unmarked.track('/arena'); assert.deepEqual(unmarked.sent, [], 'not until the database knows this browser');
});
test('Visits: coming back to an open tab counts, and the first page of a visit says what brought it', async () => {
  const me = { user: { id: 'me' } }, open = (o = {}) => { const v = visitCounter({ account: me, ...o }); v.known(); return v; };
  const from = (o) => { const v = open(o); v.noteFrom(); v.track('/arena'); return v.sent[0][3]; };
  const site = 'https://folioanalyzer.com', was = (minutes) => ({ folio_here: String(Date.UTC(2027, 0, 5, 15) - minutes * 60e3) });
  for (const [what, o] of [['direct', {}], ['home', { home: true }], ['search', { ref: 'https://www.google.com/' }], ['search', { ref: 'https://search.brave.com/' }], ['site', { ref: 'https://www.reddit.com/r/stocks' }], ['email', { ref: 'https://mail.google.com/' }],
    ['friend', { url: '/?friend=abcd2345#/u/ana', ref: 'https://t.co/x' }], ['share', { url: '/#/u/ana', ref: `${site}/u/ana` }], ['share', { url: '/#/v/ABCD-2345' }], ['share', { url: '/#/p/12' }], ['direct', { url: '/#/stock/NVDA', ref: `${site}/` }],
    ['email', { url: '/#/reset/KEY' }], ['email', { url: '/#/avatar?from=email', ref: 'https://www.google.com/' }], ['email', { url: '/?from=email' }], ['alert', { url: '/#/feed?from=alert', home: true }], ['alert', { url: '/#/feed?from=alert', stored: was(3) }],
    ['tab', { nav: 'reload', ref: 'https://www.google.com/' }], ['home', { nav: 'reload', home: true }], [undefined, { nav: 'reload', stored: was(5) }], [undefined, { ref: 'https://www.google.com/', stored: was(29) }], ['search', { ref: 'https://www.google.com/', stored: was(31) }]])
    assert.equal(from(o), what, JSON.stringify(o));

  // The ending goes out of the address again, and nothing else does.
  for (const [url, left] of [['/#/feed?from=alert', '#/feed'], ['/#/congress-insiders?t=NVDA&from=alert', '#/congress-insiders?t=NVDA'], ['/#/congress-insiders?from=alert&t=NVDA', '#/congress-insiders?t=NVDA'], ['/?from=email', ''], ['/?x=1&from=email#/u/ana', '?x=1#/u/ana'],
    ['/#/feed?from=elsewhere', '#/feed?from=elsewhere'], ['/#/stock/FROM', '#/stock/FROM']]) { const v = open({ url }); v.noteFrom(); assert.equal(v.location.search + v.location.hash, left); }

  // A tab left open: the same page counts again after half an hour away, not after a few minutes, and not for a glance.
  const v = open(); v.track('/arena'); v.look('hidden'); v.later(10); v.look('visible'); v.settle(); assert.deepEqual(v.visits(), ['/arena me direct'], 'back after ten minutes');
  v.look('hidden'); v.later(600); v.look('visible'); v.look('hidden'); v.settle(); assert.equal(v.visits().length, 1, 'a glance'); v.later(1); v.look('visible'); v.settle(); assert.deepEqual(v.visits(), ['/arena me direct', '/arena me tab'], 'then really back');
  v.settle(); v.press(); v.settle(); assert.equal(v.visits().length, 2, 'once'); v.track('/history'); assert.equal(v.visits()[2], '/history me -', 'the next page of the same visit');
  // Left on screen overnight, then used again without ever being hidden.
  v.later(500); v.press(); v.settle(); assert.equal(v.visits()[3], '/arena me tab'); v.later(5); v.press(); v.settle(); assert.equal(v.visits().length, 4);
  // Another tab was in use meanwhile: that isn't time away.
  v.later(45); v.store.folio_here = String(v.now - 60e3); v.look('visible'); v.settle(); assert.equal(v.visits().length, 4);
  // The tours hear how long it was: someone back after a month is asked if they'd like to be shown around again.
  const long = open(); long.track('/arena'); long.look('hidden'); long.later(35 * 1440); long.look('visible'); assert.deepEqual(long.away, [35]);

  // A notification brings an open tab to the front and then to a page: one visit, also when it's the page they were on.
  const a = open(); a.track('/arena'); a.look('hidden'); a.later(90); a.look('visible'); a.location.hash = '#/arena?from=alert'; a.noteFrom(); a.track('/arena'); a.settle(); assert.deepEqual(a.visits(), ['/arena me direct', '/arena me alert']);
  // A page that loads where nobody can see it counts once it's looked at.
  const b = open({ shown: 'hidden' }); b.track('/arena'); b.flush(); assert.deepEqual(b.sent, []); b.look('visible'); b.settle(); assert.deepEqual(b.visits(), ['/arena me direct']);
  const d = open({ dnt: '1' }); d.track('/arena'); d.noteAction('share'); assert.deepEqual(d.sent, [], 'asked not to be tracked');

  // A database without the newest column: counted all the same.
  const old = open({ refuse: (r) => 'came_from' in r ? { message: "Could not find the 'came_from' column of 'page_views' in the schema cache" } : null }); old.track('/arena'); await new Promise(setImmediate); assert.deepEqual(old.visits(), ['/arena me -']);

  // What members do: once a day each, never for an admin or nobody.
  const n = open(); n.noteAction('share'); n.noteAction('share'); n.noteAction('stock'); n.later(24 * 60); n.noteAction('share'); assert.deepEqual(n.sent.map(x => x[1].p_kind), ['share', 'stock', 'share']);
  for (const o of [{ account: { user: null } }, { account: { user: { id: 'boss' }, isAdmin: true } }, { stored: { folio_staff: '1' } }]) { const x = open(o); x.noteAction('share'); assert.deepEqual(x.sent, []); }
  // Tours are only counted, so a visitor's count too. An admin's don't, nor those of someone who asked not to be tracked.
  const t = open({ account: { user: null } }); t.noteTour('home', 'began'); t.noteTour('home', 'done'); assert.deepEqual(t.sent, [['note_tour', { p_name: 'home', p_how: 'began' }], ['note_tour', { p_name: 'home', p_how: 'done' }]]);
  for (const o of [{ account: { user: { id: 'boss' }, isAdmin: true } }, { stored: { folio_staff: '1' } }, { dnt: '1' }]) { const x = open(o); x.noteTour('home', 'began'); assert.deepEqual(x.sent, []); }
});
test('What brought someone: notifications and emails mark their links, and every value sent is one the database takes', async () => {
  const sql = readFileSync(path.join(ROOT_DIR, 'supabase/migrations/20270314000000_what_keeps_members.sql'), 'utf8'), listed = (after) => sql.slice(sql.indexOf(after)).match(/ in \(([^)]*)\)/)[1].match(/'([a-z]+)'/g).map(x => x.slice(1, -1)).sort();
  const visits = srcOf('app/24-visits.js'), brought = visits.slice(visits.indexOf('function broughtBy'), visits.indexOf('function noteFrom'));
  assert.deepEqual([...new Set([...[...brought.matchAll(/(?:return|\?|:) '([a-z]+)'/g)].map(m => m[1]), 'alert', 'email'])].sort(), listed('page_views_came_from'));
  const kinds = [...new Set(scriptFiles().flatMap(f => [...readFileSync(path.join(ROOT_DIR, f), 'utf8').matchAll(/noteAction\('([a-z]+)'\)/g)].map(m => m[1])))].sort(); const tours = readFileSync(path.join(ROOT_DIR, 'supabase/migrations/20270328000000_tours.sql'), 'utf8'); assert.deepEqual(kinds, tours.slice(tours.indexOf('member_actions_kind_check\n')).match(/kind in \(([^)]*)\)/)[1].match(/[a-z]+/g).sort());
  const leave = Function(`${srcOf('member/delete-account.js').match(/const LEAVE_WHY = \{[^]*?\};/)[0]} return Object.keys(LEAVE_WHY);`)(); assert.deepEqual([...leave].sort(), listed('create table if not exists public.leaving'));

  // Notifications, wherever they lead.
  const sw = readFileSync(path.join(ROOT_DIR, 'sw.js'), 'utf8'), on = {}, went = [];
  const self = { addEventListener: (name, f) => { on[name] = f; }, location: { origin: 'https://folioanalyzer.com' }, clients: { matchAll: async () => [], openWindow: async (to) => { went.push(to); } } }; Function('self', 'caches', sw)(self, {});
  for (const url of ['/#/feed', '/#/congress-insiders?t=NVDA', undefined]) { let done; on.notificationclick({ notification: { close() {}, data: { url } }, waitUntil: (p) => { done = p; } }); await done; }
  assert.deepEqual(went, ['/#/feed?from=alert', '/#/congress-insiders?t=NVDA&from=alert', '/#/alerts?from=alert'].map(x => `https://folioanalyzer.com${x}`));
  // Emails from Studio: only Folio's own links, only on the way out.
  const { mailOut } = Function('SHARE_SITE', `${srcOf('studio/mail.js').match(/function fromMail[^]*?const mailOut = [^\n]*/)[0]} return { mailOut };`)('folioanalyzer.com');
  assert.deepEqual(mailOut({ subject: 'Hi', body: 'See [your Foo](https://folioanalyzer.com/#/avatar), [the site](https://folioanalyzer.com), [a page](https://www.folioanalyzer.com/?x=1#/u/ana) or [news](https://example.com/#/avatar). Plain https://folioanalyzer.com stays.', ctaUrl: 'https://folioanalyzer.com/#/top-holdings' }),
    { subject: 'Hi', body: 'See [your Foo](https://folioanalyzer.com/#/avatar?from=email), [the site](https://folioanalyzer.com/?from=email), [a page](https://www.folioanalyzer.com/?x=1#/u/ana?from=email) or [news](https://example.com/#/avatar). Plain https://folioanalyzer.com stays.', ctaUrl: 'https://folioanalyzer.com/#/top-holdings?from=email' });
  assert.equal(mailOut({ body: '', ctaUrl: '' }).ctaUrl, ''); assert.equal(mailOut({ body: '', ctaUrl: 'mailto:hi@folioanalyzer.com' }).ctaUrl, 'mailto:hi@folioanalyzer.com');
});
test('Foo’s weekly recap: the week by day, a new high, a first dividend and a year with a stock', () => {
  const read = (f) => readFileSync(path.join(ROOT_DIR, 'src/app', f), 'utf8'), fn = (f, name) => { const s = read(f), i = s.indexOf(`function ${name}(`); assert.ok(i >= 0, name); return s.slice(i, s.indexOf('\n}', i) + 2); }, window = {};
  new Function('window', `const TODAY_STR = '2026-12-19', r2 = (n) => Math.round(n * 100) / 100;\n${['shiftDate', 'closeOnOrBefore'].map(n => fn('05-market.js', n)).join('\n')}\n${fn('04-state.js', 'heldBefore')}\n${fn('25-cloud.js', 'getUSMarketHolidays')}\n${read('17f-week.js')}`)(window);
  const W = window.folioWeek, buy = (ticker, date, shares = 10) => ({ ticker, date, shares, action: 'Buy' }), sell = (ticker, date, shares = 10) => ({ ticker, date, shares, action: 'Sell' });
  // Saturday to Wednesday look back on the week that ended; Thursday and Friday have none.
  assert.deepEqual(['2026-12-19', '2026-12-20', '2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24', '2026-12-25', '2026-12-26'].map(d => W.due(d)), ['2026-12-14', '2026-12-14', '2026-12-14', '2026-12-14', '2026-12-14', '', '', '2026-12-21']);
  for (let i = 0; i < 14; i++) { const d = new Date(Date.UTC(2026, 11, 19 + i)).toISOString().slice(0, 10), m = W.last(d), end = (Date.parse(d) - Date.parse(m)) / 864e5; assert.ok(new Date(m).getUTCDay() === 1 && end >= 5 && end <= 11, `${d}: the last finished week`); }

  const pts = [['2026-12-10', 98, 99], ['2026-12-11', 100, 100], ['2026-12-14', 101, 100.5], ['2026-12-15', 100, 101], ['2026-12-16', 102, 101], ['2026-12-17', 103, 100], ['2026-12-18', 104, 102]], bars = (...c) => ({ bars: ['2026-12-11', '2026-12-16', '2026-12-18'].map((date, i) => ({ date, close: c[i] })) });
  const prices = { AAA: bars(10, 9, 11), BBB: bars(20, 21, 20.4), OUT: bars(5, 9, 9), NEW: bars(1, 1, 9) };
  const mine = W.byTicker([buy('AAA', '2026-01-05'), buy('BBB', '2026-01-05'), buy('OUT', '2026-01-05'), sell('OUT', '2026-12-16'), buy('NEW', '2026-12-16')]);
  const w = W.weekOf({ pts, prices }, mine, '2026-12-14');
  assert.deepEqual([w.whole, w.from, w.p, w.b, w.best], [true, '2026-12-14', 4, 2, { t: 'AAA', p: 10 }], 'only what was owned all week can be the best holding');
  assert.deepEqual(w.days.map(x => x.p), [1, -0.99, 2, 0.98, 0.97]); assert.deepEqual(w.days.map(x => x.d), ['2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18']);
  const first = W.weekOf({ pts: pts.slice(4), prices }, mine, '2026-12-14');
  assert.deepEqual([first.whole, first.from, first.p, first.days.map(x => x.p ?? null)], [false, '2026-12-16', 1.96, [null, null, null, 0.98, 0.97]], 'a first week counts from its first trade');
  assert.equal(W.weekOf({ pts: pts.slice(-1), prices }, mine, '2026-12-14'), null, 'one close can’t show a week'); assert.equal(W.weekOf({ pts: pts.slice(0, 2), prices }, mine, '2026-12-14'), null, 'no prices for it yet');
  assert.deepEqual(W.weekOf({ pts, prices, missing: ['ODD', 'GONE'] }, W.byTicker([buy('AAA', '2026-01-05'), buy('ODD', '2026-01-05'), buy('GONE', '2026-01-05'), sell('GONE', '2026-02-02')]), '2026-12-14').without, ['ODD'], 'a holding without prices is named, one sold long ago isn’t');
  const short = W.weekOf({ pts: pts.slice(0, -1), prices }, mine, '2026-12-14'); assert.deepEqual([short.p, short.days[4]], [3, { d: '2026-12-18' }], 'a day the market was closed has no bar');

  // A new high: only after a month or more without one, and never in the first three months.
  const line = (from, high) => [[from, 90, 1], [high, 110, 1], ['2026-12-11', 100, 1], ['2026-12-15', 109, 1], ['2026-12-16', 112, 1], ['2026-12-18', 111, 1]];
  assert.deepEqual(W.highOf(line('2026-01-05', '2026-10-30'), '2026-12-14'), { at: '2026-12-16', last: '2026-10-30' });
  assert.equal(W.highOf(line('2026-01-05', '2026-12-04'), '2026-12-14'), null, 'the last one was days ago'); assert.equal(W.highOf(line('2026-10-01', '2026-10-30'), '2026-12-14'), null, 'too new'); assert.equal(W.highOf(line('2026-01-05', '2026-10-30').slice(0, 4), '2026-12-14'), null, 'not passed');

  // A first dividend: the first ever, and only when no earlier one could be missing.
  const year = [['2026-01-05', 1, 1], ...pts], pay = (...dates) => ({ AAA: { ...prices.AAA, dividends: dates.map(date => ({ date, amount: 0.51 })) }, BBB: prices.BBB }), own = W.byTicker([buy('AAA', '2026-01-05', 30), buy('BBB', '2026-01-05')]);
  assert.deepEqual(W.dividendOf({ pts: year, prices: pay('2025-12-15', '2026-12-15'), missing: [] }, own, '2026-12-14'), { at: '2026-12-15', t: 'AAA', usd: 15.3 }, 'one paid before it was owned doesn’t count');
  assert.equal(W.dividendOf({ pts: year, prices: pay('2026-09-15', '2026-12-15'), missing: [] }, own, '2026-12-14'), null, 'not the first'); assert.equal(W.dividendOf({ pts: year, prices: pay('2026-12-15'), missing: ['BBB'] }, own, '2026-12-14'), null, 'an earlier one could be missing'); assert.equal(W.dividendOf({ pts, prices: pay('2026-12-15'), missing: [] }, own, '2026-12-14'), null, 'prices don’t go back far enough');

  // Years with a stock: owned without a break, reached in the last two weeks, those reached together in one.
  const years = (...tx) => W.yearsOf(tx, '2026-12-19');
  assert.deepEqual(years(buy('KO', '2025-12-12'), buy('ko ', '2026-05-01'), sell('KO', '2026-06-01', 5)), [{ n: 1, at: '2026-12-12', since: '2025-12-12', names: ['KO'] }], 'selling part of it is fine');
  assert.deepEqual(years(buy('KO', '2025-12-12'), sell('KO', '2026-03-02'), buy('KO', '2026-04-01')), [], 'sold and bought again starts over'); assert.deepEqual(years(buy('KO', '2025-12-12'), sell('KO', '2026-12-15')), [], 'gone'); assert.deepEqual(years(buy('KO', '2025-12-01')), [], 'too long ago'); assert.deepEqual(years(buy('KO', '2025-12-22')), [], 'not yet');
  assert.deepEqual(years(buy('KO', '2025-12-12'), { ticker: 'KO', shares: 4, action: 'Buy' }), [], 'a trade without a date leaves a doubt');
  assert.deepEqual(years(buy('KO', '2025-12-12'), buy('PEP', '2025-12-15'), buy('IBM', '2021-12-14')), [{ n: 5, at: '2026-12-14', since: '2021-12-14', names: ['IBM'] }, { n: 1, at: '2026-12-15', since: '', names: ['PEP', 'KO'] }]);
});

test('The weekly recap by email and phone says what the Overview says', async () => {
  const R = await import('../supabase/functions/_shared/recap.mjs'), html = pageSource(), window = { folioRecap: { strip: () => '' } };
  const cut = (a, b) => { const i = html.indexOf(a), j = html.indexOf(b, i); assert.ok(i >= 0 && j > i, `Expected ${a}`); return html.slice(i, j); }, fn = (name) => `${cut(`function ${name}(`, '\n}')}\n}`;
  const page = new Function('window', `const accountPlan = { user: null }, TODAY_STR = '2026-12-19', r2 = (n) => Math.round(n * 100) / 100;
    ${['const isRealSeries = ', 'const nearDay = ', 'const weekSpan = ', 'const fmtPoints = ', 'const signPct = '].map(a => cut(a, '\n')).join('\n')}\n${cut('const escapeHtml = (s)', '// ---- Links in member bios')}
    ${['shiftDate', 'closeOnOrBefore', 'buildRealPerformance', 'heldBefore', 'observedFixedHoliday', 'ymdKey', 'nthWeekdayOfMonth', 'lastWeekdayOfMonth', 'getEasterSundayUTC', 'getUSMarketHolidays'].map(fn).join('\n')}
    ${readFileSync(path.join(ROOT_DIR, 'src/app/17f-week.js'), 'utf8')}\nreturn { buildRealPerformance, getUSMarketHolidays };`)(window), W = window.folioWeek;

  // Fridays the market takes off, for years to come.
  for (let t = Date.UTC(2024, 0, 5); t < Date.UTC(2040, 0, 1); t += 7 * 864e5) { const d = new Date(t).toISOString().slice(0, 10); assert.equal(R.fridayOff(d), page.getUSMarketHolidays(Number(d.slice(0, 4))).has(d), d); }

  // Made-up prices with gaps: a stock that doesn't trade every day, a new one, one that's gone and one nobody has prices for.
  let seed = 7; const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648, any = (l) => l[Math.floor(rnd() * l.length)];
  const days = []; for (let t = Date.UTC(2024, 11, 2); t <= Date.UTC(2026, 11, 18); t += 864e5) { const d = new Date(t).toISOString().slice(0, 10); if (new Date(t).getUTCDay() % 6 && !page.getUSMarketHolidays(Number(d.slice(0, 4))).has(d)) days.push(d); }
  const make = (keep = () => true) => { let c = 20 + rnd() * 200; return { bars: days.filter(keep).map((date, i) => { c *= 1 + (rnd() - .49) * .04; return { date, close: c, adjClose: c * (.95 + .05 * i / days.length) }; }) }; };
  const prices = { SPY: make(), AAA: make(), BBB: make(), CCC: make(), THIN: make((_, i) => i % 3), NEW: make(d => d >= '2026-11-11'), GONE: make(d => d < '2026-12-02') }, year = Object.fromEntries(Object.entries(prices).map(([t, s]) => [t, { bars: s.bars.filter(b => b.date >= '2025-12-19') }]));
  const mondays = ['2026-09-07', '2026-10-05', '2026-11-09', '2026-11-23', '2026-11-30', '2026-12-07', '2026-12-14'], seen = { none: 0, first: 0, whole: 0, best: 0, without: 0 };
  for (let n = 0; n < 400; n++) {
    const tx = Array.from({ length: 1 + Math.floor(rnd() * 7) }, () => ({ ticker: any(['AAA', 'BBB', 'ccc ', 'THIN', 'NEW', 'GONE', 'ODD', '']), action: rnd() < .25 ? 'Sell' : 'Buy', shares: any([1, 2.5, 10, '4', 0]), price: 10, date: rnd() < .05 ? '' : new Date(Date.UTC(2026, 11, 19) - Math.floor(rnd() ** 2 * 520) * 864e5).toISOString().slice(0, 10) }));
    const made = page.buildRealPerformance(tx, new Set(tx.map(t => t.ticker.toUpperCase().trim()).filter(Boolean)), prices, [['SPY', 1]]);
    for (const monday of mondays) {
      const own = made && W.weekOf({ pts: made.pts.map(d => [d.date.toISOString().slice(0, 10), d.portIdx, d.spIdx]), missing: made.missing, prices }, W.byTicker(tx), monday), _ = own && delete own.worst, sent = R.weekOf(tx, year, monday), say = JSON.stringify({ tx, monday });
      if (!own) { assert.equal(sent, null, say); seen.none++; continue; }
      assert.ok(sent, say); assert.deepEqual({ ...sent, days: sent.days.map(({ off, ...x }) => x), without: [...sent.without].sort() }, { ...own, without: [...own.without].sort() }, say);
      for (const x of sent.days) assert.equal(Boolean(x.off), page.getUSMarketHolidays(2026).has(x.d), x.d);
      // The same words: "Dec 14–18", "0.5 points ahead", "You −0.02%, S&P 500 −0.48%".
      const [, small, title, both] = W.card(own, [], '').replaceAll('&amp;', '&').match(/<small>(.*?)<\/small><b>(.*?)<\/b><span>(.*?)<\/span><\/div>/);
      assert.deepEqual([small, title, both.replace(/<[^>]+>/g, '')], [`${sent.whole ? 'Your week' : 'Your first week'}, ${R.spanOf(sent.from, R.plus(monday, 4))}`, R.says(sent).title, `You ${R.signPct(sent.p, 2)}, S&P 500 ${R.signPct(sent.b, 2)}`]);
      seen[own.whole ? 'whole' : 'first']++; if (own.best) seen.best++; if (own.without.length) seen.without++;
    }
  }
  assert.ok(Object.values(seen).every(n => n > 30), JSON.stringify(seen));
});

test('The weekly recap email: only what there is to say, no money, and safe with odd names', async () => {
  const ts = stripTypeScriptTypes(await fs.readFile(path.join(ROOT_DIR, 'supabase/functions/weekly-recap/template.ts'), 'utf8'), { mode: 'strip' }).replace("'../_shared/recap.mjs'", JSON.stringify(pathToFileURL(path.join(ROOT_DIR, 'supabase/functions/_shared/recap.mjs')).href));
  const { recapEmail, EXAMPLE } = await import(`data:text/javascript;base64,${Buffer.from(ts).toString('base64')}`), reader = { email: 'a&b@example.com', offUrl: 'https://folioanalyzer.com/?recap-off=x.y#/profile' }, site = { siteUrl: 'https://folioanalyzer.com', postalAddress: '1 Main St', canReply: false };
  const week = (more) => ({ whole: true, from: '2026-12-14', p: 1.2, b: .7, days: [[.5, .1], [-.3, .2], [.6, .1], [0, 0], null].map((x, i) => ({ d: `2026-12-${14 + i}`, ...(x ? { p: x[0], b: x[1] } : { off: true }) })), best: null, without: [], ...more }), lines = (w, o) => recapEmail(w, reader, site, o).text.split('\n');
  assert.deepEqual(lines(week()).slice(0, 11), ['Your week, Dec 14–18', '0.5 points ahead', 'You +1.20%, S&P 500 +0.70%', '', 'Monday: +0.50%', 'Tuesday: −0.30%', 'Wednesday: +0.60%', 'Thursday: 0.00%', 'Friday: Closed', '', 'See your week: https://folioanalyzer.com/#/top-holdings?from=recap']);
  const full = week({ p: -2.6, b: -1, best: { t: 'KO', p: -.3 }, without: ['AA', 'BB', 'CC', 'DD'], month: '2026-12', place: 1200, total: 2400, stocks: 3, follows: 1, followers: 2, check_in: 25, name: 'Play "money" <script>' }), all = recapEmail(full, reader, site), text = all.text.split('\n');
  assert.deepEqual(text.slice(0, 3), ['Your week in Play "money" <script>, Dec 14–18', 'Down 2.6%', 'You −2.60%, S&P 500 −1.00%']); assert.equal(all.subject, 'Your week: down 2.6%');
  assert.deepEqual(text.slice(10, 23), ['One week says very little. The longer view says more.', '', 'Held up best: KO −0.3%', 'Left out, no prices: AA, BB and 2 more', 'December leaderboard: #1,200 of 2,400', 'New trades in your stocks: 3', 'New from those you follow: 1', 'New followers: 2', 'December check-in: 25 Coins waiting', '', 'See the longer view: https://folioanalyzer.com/#/performance?from=recap', 'See your week: https://folioanalyzer.com/#/top-holdings?from=recap', '']);
  assert.ok(all.html.includes('Play &quot;money&quot; &lt;script&gt;') && !all.html.includes('<script') && all.html.includes('a&amp;b@example.com')); assert.match(all.html, /recap-down\.png/); assert.ok(!all.html.includes('undefined') && !/\$|NaN/.test(all.html + all.text));
  assert.match(recapEmail(week({ whole: false, from: '2026-12-16' }), reader, site).text, /^Your first week, Dec 16–18\n/); assert.match(recapEmail(week({ p: .1, b: .1 }), reader, site).text, /A quiet week\n[^]*that’s a fine week too/);
  // Every link goes to a real page and says where it came from; every picture is there.
  const html = pageSource(), pages = [...all.html.matchAll(/folioanalyzer\.com\/#\/([a-z-]+)([^"]*)"/g)]; assert.ok(pages.length >= 7);
  for (const [, page, rest] of pages) { assert.equal(rest, '?from=recap'); assert.ok(html.includes(`panel-${movedTabs()[page] || page}"`), page); } for (const mood of ['ahead', 'up', 'quiet', 'down']) await fs.access(path.join(ROOT_DIR, `avatar/poses/recap-${mood}.png`));
  const example = recapEmail(EXAMPLE('2026-12-14'), reader, site, { example: true }); assert.ok(example.subject.startsWith('[Example] ') && example.html.includes('made-up numbers'));
});

test('The weekly recap’s switches: offered until it’s on or they say no, and the right next Saturday', async () => {
  const src = readFileSync(path.join(ROOT_DIR, 'src/app/17i-recap.js'), 'utf8'), wait = () => new Promise(ok => setTimeout(ok, 5));
  // A page around it: what's on screen isn't needed, only what it says and what it asks the database for.
  const at = (mine, { blocked = '', store = {} } = {}) => {
    const asked = [], on = {}, window = { folioMonth: { draw() {} }, folioWeek: { due: () => '2026-12-14', wanted: () => false }, folioPush: { forRecap: async () => { if (!blocked) mine.phones = 1; return blocked; } }, showToast: (t) => asked.push(['toast', t]) };
    const rpc = async (name, args) => { asked.push([name, args]); if (!mine) return { error: { code: 'PGRST202' } }; if (args?.p_email != null) mine.email = args.p_email; if (args?.p_push != null) mine.push = args.p_push; return { data: { ...mine } }; };
    new Function('window', 'document', 'localStorage', 'accountPlan', 'supabaseClient', `const SUPABASE_URL = '', state = {}, escapeHtml = (s) => s, capital = (s) => s[0].toUpperCase() + s.slice(1), viewTransactions = () => [{ date: '2026-01-02' }];\n${src}`)(
      window, { activeElement: null, getElementById: () => null, querySelector: () => null, querySelectorAll: () => [], addEventListener: (what, run) => { on[what] = run; } }, { getItem: (k) => store[k] || null, setItem: (k, v) => { store[k] = v; } }, { user: { id: 'me' } }, { rpc });
    const said = () => { const html = window.folioRecap.strip(); return html && [...html.matchAll(/<b>(.*?)<\/b>|role="status">(.*?)<|data-recap="\w+" class="btn[^>]*>(.*?)</g)].map(m => m[1] || m[2] || m[3]); };
    return { R: window.folioRecap, asked, store, said, press: async (how) => { on.click({ target: { closest: () => ({ dataset: { recap: how } }) } }); await wait(); return said(); } };
  };
  const off = () => ({ email: false, push: false, phones: 0, tz: Intl.DateTimeFormat().resolvedOptions().timeZone, can_email: true, can_push: true }), ready = async (...x) => { const p = at(...x); p.said(); await wait(); return p; };
  let p = await ready(off()); assert.deepEqual(p.said(), ['Get your week every Saturday', 'By email or as a notification. One a week, nothing else.', 'Email me', 'Notify me']);
  let now = await p.press('email'); assert.deepEqual([now[0], now[2], now[3]], ['Your week comes every Saturday', 'Notify me too', 'Change']); assert.match(now[1], /^By email\. The next one is (today|Saturday, \w+ \d+)\.$/); assert.deepEqual(p.asked.at(-1), ['set_my_recap', { p_email: true, p_tz: off().tz }]);
  now = await p.press('push'); assert.match(now[1], /^By email and as a notification\./); assert.deepEqual(now.slice(2), ['Change']); assert.equal(await p.press('no'), '', 'closed'); assert.deepEqual(p.store, {}, 'closing it once it’s on isn’t a no');
  p = await ready(off()); assert.equal(await p.press('no'), ''); assert.deepEqual(p.store, { folio_recap_no: '1' }); assert.equal(await (async () => { const q = await ready(off(), { store: p.store }); return q.said(); })(), '', 'not asked again');
  p = await ready(off(), { blocked: 'Blocked here.' }); assert.deepEqual((await p.press('push')).slice(0, 2), ['Get your week every Saturday', 'Blocked here.']); assert.ok(!p.asked.some(([n]) => n === 'set_my_recap'), 'nothing is turned on that can’t arrive');
  assert.equal((await ready({ ...off(), push: true, phones: 1 })).said(), '', 'on already'); assert.equal((await ready(null)).said(), '', 'an older database'); assert.deepEqual((await ready({ ...off(), can_email: false })).said().slice(1), ['As a notification. One a week, nothing else.', 'Notify me']);
  assert.equal((await ready({ ...off(), can_email: false, can_push: false })).said(), ''); p = await ready({ ...off(), email: true, tz: 'Asia/Tokyo' }); assert.deepEqual(p.asked.at(-1), ['set_my_recap', { p_tz: off().tz }], 'they moved');

  // The next one, in the member's own time: Saturday from 9, and never before Friday's closing prices.
  const was = process.env.TZ, next = (zone, when) => { process.env.TZ = zone; return p.R.next(new Date(when)); };
  try {
    for (const [zone, when, want] of [['America/Chicago', '2026-12-25T18:00:00Z', 'Saturday, December 26'], ['America/Chicago', '2026-12-26T14:59:00Z', 'today'], ['America/Chicago', '2026-12-26T15:00:00Z', 'Saturday, January 2'], ['America/Chicago', '2026-12-28T05:00:00Z', 'Saturday, January 2'], ['Pacific/Auckland', '2026-12-25T22:00:00Z', 'today'], ['Pacific/Auckland', '2026-12-26T01:30:00Z', 'Saturday, January 2'], ['Pacific/Honolulu', '2026-12-27T09:30:00Z', 'Saturday, January 2']]) assert.equal(next(zone, when), want, `${zone} ${when}`);
  } finally { if (was === undefined) delete process.env.TZ; else process.env.TZ = was; }
});

test('Published figures: the server works them out like the page does, and spots impossible ones', async () => {
  const R = await import('../supabase/functions/_shared/record.mjs');
  const html = pageSource();
  const cut = (a, b) => { const i = html.indexOf(a), j = html.indexOf(b, i); assert.ok(i > 0 && j > i, `Expected ${a}`); return html.slice(i, j); };
  const page = new Function('TODAY_STR', `${cut('const isRealSeries = (ser) =>', 'function sharesHeldOn(')}
    const SHOW_DAYS = { '1M': 30, '3M': 91, '1Y': 365 }, SHOW_RANGE_WORDS = {};
    ${cut('function shiftDate(dateStr', 'function computeSeriesMetrics(')}
    ${cut('const periodDays = (key) =>', '// Builds the snapshot of the open portfolio')}
    ${cut('function computeRiskMetrics(series, rfPct', 'function renderRiskScorecard(')}
    return { buildRealPerformance, showcaseRange, showcaseCagr, computeRiskMetrics, bestStretch, stretchOf, upRange };`);
  // Four years of made-up daily prices; AAA pays a dividend and splits 2 for 1.
  const days = [];
  for (let t = Date.UTC(2022, 11, 1); t <= Date.UTC(2026, 11, 18); t += 864e5) { const d = new Date(t); if (d.getUTCDay() % 6) days.push(d.toISOString().slice(0, 10)); }
  const asOf = days.at(-1);
  const make = (seed, drift) => { let c = 50 + seed, x = seed * 7919; return days.map((date, i) => { x = (x * 1103515245 + 12345) % 2147483648; c *= 1 + drift + (x / 2147483648 - 0.5) * 0.03; return { date, close: c, adjClose: c * (0.96 + 0.04 * i / days.length), low: c * 0.99, high: c * 1.01 }; }); };
  const series = { SPY: { bars: make(3, 0.0004) }, BND: { bars: make(5, 0.0001) }, AAA: { bars: make(7, 0.0009), splits: [{ date: '2024-06-10', ratio: 2 }] }, BBB: { bars: make(11, -0.0003) } };
  const at = (s, d) => series[s].bars.find(b => b.date >= d);
  const tx = [['AAA', '2023-02-01', 'Buy', 20], ['BBB', '2023-08-01', 'Buy', 30], ['AAA', '2025-03-03', 'Sell', 5], ['BBB', '2026-05-04', 'Buy', 10]]
    .map(([ticker, date, action, shares]) => ({ ticker, date: at(ticker, date).date, action, shares, price: at(ticker, date).close }));

  // Same trades, same prices, same answer as the page, for every range and the yearly rate.
  const eng = page(asOf), pts = eng.buildRealPerformance(tx, new Set(['AAA', 'BBB']), series, [['SPY', 1]]).pts;
  const mine = pts.map(d => [d.date.toISOString().slice(0, 10), d.portIdx, d.spIdx]);
  const facts = { transactions: tx, hidden: ['BBB'], broker: false, log: [] };
  const daily = R.dailyIndex(R.cleanTrades(tx, asOf), series, 'S&P 500 (SPY)', asOf), ret = R.returnsOf(daily);
  for (const k of ['1M', '3M', 'YTD', '1Y', 'ALL']) { const s = eng.showcaseRange(mine, k).at(-1); assert.ok(Math.abs(ret[k].p - s.p) < 0.006 && Math.abs(ret[k].b - s.b) < 0.006, `${k} differs`); }
  assert.ok(Math.abs(ret['3Y'].p - eng.showcaseCagr(mine).p) < 0.006);
  const m = eng.computeRiskMetrics(pts.filter(p => p.date.getTime() >= pts.at(-1).date.getTime() - 365 * 864e5), 4);
  assert.equal(R.traitsOf(daily).risk.v, `Sharpe ${m.port.sharpe.toFixed(2)}`);

  // Forged figures are replaced, a hidden stock stays hidden, and holdings nobody owns are dropped.
  const forged = { pid: 'p', asOf, bench: 'S&P 500 (SPY)', returns: { '1Y': { p: 900, b: 1 } }, total: 900, positions: 40, holdings: [{ t: 'ZZZ', w: 90, r: 500 }, { t: 'AAA', w: 10, r: 9999 }], traits: { ret: { l: 5 }, div: { l: 2 } }, radar: { ret: 5, div: 2 } };
  const c = R.check(forged, facts, series, asOf);
  assert.deepEqual(c.returns, ret); assert.equal(c.total, ret.ALL.p); assert.equal(c.positions, 2);
  assert.deepEqual(c.holdings.map(h => h.t), ['AAA']); assert.equal(c.holdings[0].r, undefined, 'An impossible return on cost is dropped');
  assert.equal(c.radar.div, 2); assert.equal(c.radar.ret, R.traitsOf(daily).ret.l);
  assert.equal(c.checked.src, 'typed'); assert.equal(c.checked.odd, undefined);
  // An honest pre-split price is fine; buying at a tenth of the market price is flagged.
  const pre = { ...tx[0], price: tx[0].price * 2 }, cheap = { ...tx[1], price: tx[1].price / 10 };
  assert.equal(R.positionsOf(R.cleanTrades([pre], asOf), series, asOf).odd, 0);
  assert.equal(R.positionsOf(R.cleanTrades([cheap], asOf), series, asOf).odd, 1);
  // With returns kept private, nothing about performance leaks through the check.
  assert.equal(R.check({ asOf, holdings: [] }, { ...facts, log: [['2026-01-05', { AAA: 1 }]] }, series, asOf).checked.live, undefined);

  // The daily record ignores typed dates: a big winner added today, dated years ago, changes nothing before today.
  const steady = [['2026-06-01', { BBB: 10 }]], cheat = [['2026-06-01', { BBB: 10 }], [asOf, { BBB: 10, AAA: 1e6 }]];
  assert.deepEqual(R.liveRecord(steady, series, '', asOf), R.liveRecord(cheat, series, '', asOf));
  const only = R.liveRecord(steady, series, '', asOf), b0 = at('BBB', '2026-06-01'), b1 = series.BBB.bars.at(-1);
  assert.ok(Math.abs(only.p - (b1.adjClose / b0.adjClose - 1) * 100) < 0.01); assert.equal(only.since, '2026-06-01');
  // A split while held isn't a loss.
  const whole = R.liveRecord([['2024-06-03', { AAA: 10, BBB: 10 }]], series, '', '2024-06-28'), after = R.liveRecord([['2024-06-03', { AAA: 10, BBB: 10 }], ['2024-06-10', { AAA: 20, BBB: 10 }]], series, '', '2024-06-28');
  assert.deepEqual(whole, after);

  // A card keeps only the range it shows and never more than four holdings.
  const card = R.cardOf(c, '3M', { username: 'ana' });
  assert.deepEqual(Object.keys(card.snap.returns), ['3M']); assert.equal(card.who, '@ana'); assert.equal(card.snap.pid, undefined);
  assert.ok(card.snap.series.length < c.series.length);

  // A calendar year, for the year card: this one so far is the same as YTD, a finished one ends at its last close.
  const y26 = R.check({ asOf, bench: '', returns: {}, period: '2026' }, facts, series, asOf); assert.deepEqual(y26.returns['2026'], ret.YTD); assert.equal(y26.period, undefined);
  const y25 = R.check({ asOf, bench: '', returns: {}, period: '2025' }, facts, series, asOf).returns['2025'], cut25 = mine.filter(x => x[0] <= '2025-12-31'), a25 = cut25.filter(x => x[0] <= '2024-12-31').at(-1), b25 = cut25.at(-1);
  assert.ok(Math.abs(y25.p - (b25[1] / a25[1] - 1) * 100) < 0.006 && Math.abs(y25.b - (b25[2] / a25[2] - 1) * 100) < 0.006);
  assert.equal(R.check({ asOf, bench: '', returns: {}, period: '2019' }, facts, series, asOf).returns['2019'], undefined);
  const yc = R.cardOf(y26, '2026', { username: 'ana' }, '2026'); assert.equal(yc.range, '2026'); assert.equal(yc.snap.portfolio, '2026 in Folio'); assert.equal(yc.snap.positions, undefined); assert.ok(yc.snap.series.every(x => x[0] > '2025-12-20'));

  // The best month and week a card can lead with: whole finished ones only, and the server gets the same number as the page.
  const span = (from, to) => mine.filter(x => x[0] >= from && x[0] <= to), month = eng.bestStretch(mine, '2025-12-31', '2026-12-31'), week = eng.bestStretch(span('2026-03-06', '2026-03-31'), '2026-03-06', '2026-03-31');
  const ups = Array.from({ length: 11 }, (_, i) => { const k = `2026-${String(i + 1).padStart(2, '0')}`, s = eng.showcaseRange(mine, k); return [k, s.at(-1).p]; }).sort((a, b) => b[1] - a[1]);
  assert.equal(month.key, ups[0][0]); assert.ok(Math.abs(month.p - ups[0][1]) < 0.006, 'December isn’t over, so it isn’t in the running');
  for (const x of [month, week].filter(Boolean)) {
    const r = R.check({ asOf, bench: 'S&P 500 (SPY)', returns: {}, period: x.key }, facts, series, asOf), [from, to] = R.periodOf(x.key);
    assert.deepEqual(r.returns[x.key], { p: x.p, b: x.b }, `${x.key} differs`); assert.deepEqual(eng.showcaseRange(r.series, x.key).at(-1).p.toFixed(1), x.p.toFixed(1), 'the picture’s line has every day of it');
    const c = R.cardOf(r, x.key, { username: 'ana' }, '2026'); assert.deepEqual([c.range, Object.keys(c.snap.returns), c.snap.year, c.snap.portfolio], [x.key, [x.key], '2026', '2026 in Folio']);
    assert.ok(c.snap.series.slice(1).every(p => Date.parse(p[0]) >= from && Date.parse(p[0]) <= to), 'and nothing outside it');
  }
  // The weekly recap shares one finished week, up or down, and the server gets the same number again.
  for (const key of ['2026-12-07', '2026-11-23', '2026-10-05', '2026-06-15']) { const x = eng.stretchOf(mine, key), r = R.check({ asOf, bench: 'S&P 500 (SPY)', returns: {}, period: key }, facts, series, asOf); assert.deepEqual(r.returns[key], { p: x.p, b: x.b }, `${key} differs`); }
  assert.equal(eng.stretchOf(mine, '2019-03-04'), null, 'before the first trade');
  const flat = (drift) => span('2026-01-01', '2026-06-30').map(([d], i) => [d, 100 * (1 + drift) ** i, 100]);
  assert.equal(eng.bestStretch(flat(-0.001), '2025-12-31', '2026-06-30'), null, 'nothing was up'); assert.match(eng.bestStretch(flat(0.001), '2025-12-31', '2026-06-30').key, /^2026-0[2-6]$/);
  const dip = flat(-0.002).map(([d, p, b]) => [d, d >= '2026-04-13' && d <= '2026-04-17' ? p * 1.015 : p, b]); assert.equal(eng.bestStretch(dip, '2025-12-31', '2026-06-30').key, '2026-04-13', 'no month up: the best week, by its Monday');
  assert.equal(R.check({ asOf, bench: '', returns: {}, period: '2019-03' }, facts, series, asOf).returns['2019-03'], undefined); for (const odd of ['1Y', '2026-13', '2026-00', '2026-02-30', '2026-03-03', '2026-3', null, undefined]) assert.equal(R.periodOf(odd), null, `${odd} isn’t a period`);
  assert.equal(R.cardOf(R.check({ asOf, bench: '', returns: {}, period: month.key }, facts, series, asOf), month.key, { username: 'ana' }, '2025').snap.year, undefined, 'a month of 2026 can’t go out as 2025’s card');
  // What a card opens on: the past year, then the first range that isn't down, then the best month, then no return at all.
  const down = { p: -5 }, up = { p: 5 };
  assert.equal(eng.upRange({ '1Y': up, ALL: up }), '1Y'); assert.equal(eng.upRange({ '1M': up, '3M': down, '1Y': down, ALL: up }), 'ALL'); assert.equal(eng.upRange({ '1Y': down, ALL: down }, month), 'BEST'); assert.equal(eng.upRange({ '1Y': down }, null), '');
});

test('The Arena opens with you next to hedge funds, Congress and the S&P 500, and the words match the columns', () => {
  const at = { nearDay: (d) => d, joinWords: (me, p) => p === 'YTD' ? 'in January' : 'on Mar 4', avatarImg: () => '[foo]', SHOW_RANKS: false };
  const R = new Function(...Object.keys(at), `${lines('app/28-showcase.js', 'const r1 =', 'const signPct =')}\n${lines('app/02-helpers.js', 'const fmtCount =', 'const fmtPoints =')}\n${srcOf('arena/01-race.js')}\nreturn { raceWords, raceHtml };`)(...Object.values(at));
  const say = (...a) => { const w = R.raceWords(...a); return `${w.title}. ${w.text}`; };
  assert.equal(say(19.2, 16.1, 15.2, '1Y'), 'You’re ahead of both. Over the past year you made 3.1 points more than the average hedge fund and 4.0 points more than the average member of Congress.');
  assert.equal(say(-2, 4.1, 3.2, '3M'), 'They’re both ahead for now. Over the past 3 months you made 6.1 points less than the average hedge fund and 5.2 points less than the average member of Congress.');
  assert.equal(say(15.6, 16.1, 15.2, 'YTD'), 'You’re ahead of Washington, behind Wall Street. So far this year you made 0.4 points more than the average member of Congress and 0.5 points less than the average hedge fund.');
  assert.equal(say(16.14, 16.06, 15.1, '3Y'), 'You’re ahead of Washington, level with Wall Street. Over the past 3 years you made 1.0 point a year more than the average member of Congress and the same as the average hedge fund.', 'gaps come from the numbers people see');
  assert.equal(say(5, 5, 5, '1Y').split('. ')[0], 'You’re level with both');
  const avg = (average, middle, n) => ({ average, middle, n }), race = (o) => R.raceHtml({ period: '1Y', me: { v: 19.2 }, fund: avg(16.1, 13.7, 94), congress: avg(15.2, 13.3, 97), spy: 13.5, ...o }), order = (html) => [...html.matchAll(/data-race="(\w+)"/g)].map(m => m[1]), zero = (html) => Number(html.match(/--zero:([\d.]+)/)[1]);
  assert.deepEqual(order(race()), ['you', 'fund', 'congress', 'spy']); assert.deepEqual(order(race({ me: { v: 15.9 } })), ['fund', 'you', 'congress', 'spy']); assert.deepEqual(order(race({ me: { v: 16.12 } }))[0], 'you', 'level with the best is still first');
  assert.match(plain(race()), /\[foo\] You \+19\.2% no dividends Hedge funds ≈\+16\.1% average of 94 Congress ≈\+15\.2% average of 97 S&P 500 \+13\.5% the market/); assert.deepEqual([zero(race()), zero(race({ me: { v: -19.2 } })), zero(race({ me: { v: -1 }, fund: avg(-2, -3, 94), congress: avg(-4, -3, 97), spy: -5 }))], [0, 0.5439, 1]);
  // No number for you yet: an empty spot that says what to do or when you join, and nothing that looks like a result.
  const spot = (me, o) => race({ me: { v: null, ...me }, ...o }), late = plain(spot({ why: 'late', from: '2026-12-11', own: 2.5 }, { period: 'YTD' })), none = spot({ why: 'none' });
  assert.match(late, /Your spot is waiting You’re at \+2\.5% since your first trade on 2026-12-11\. Everyone here is measured over the whole period, so you join in January\./); assert.match(late, /\[foo\] You \? your portfolio Hedge funds/);
  assert.ok(none.includes('openHoldingModal') && spot({ why: 'nodates' }).includes('data-page="transactions"')); for (const why of ['loading', 'nodates', 'late', 'new', 'short', 'noprice', 'none']) assert.equal(order(spot({ why, from: '2026-12-11', own: 0 }))[0], 'you', why);
  assert.deepEqual(order(race({ spy: null })), ['you', 'fund', 'congress'], 'an index without prices is left out');
  // Congress may never be used to sell Pro, and everyone is counted the same way.
  for (const html of [race(), none]) { assert.ok(!/\bPro\b|membership/i.test(html)); assert.match(plain(html), /Everyone here is counted without dividends\. Past returns don’t predict future ones\./); }
});

const perfLines = () => `${lines('app/12-research.js', 'const realPerf =', 'const BENCH_MIX =', 'const perfAsk =')}\n${cut('app/12-research.js', 'realPerfKey', 'realPerfMade')}\n${lines('app/12-research.js', 'const getRealPerformance =', 'const realPerformancePending =', 'const getFairPerformance =')}`;
test('Next to funds and Congress your return leaves dividends out like theirs, and still counts by value', async () => {
  const bar = (date, close, adjClose) => ({ date, close, adjClose }), series = (...b) => ({ bars: b, source: 'yahoo' }), days = ['2026-12-14', '2026-12-15', '2026-12-16'];
  const map = { AAA: series(bar(days[0], 100, 98), bar(days[1], 100, 99), bar(days[2], 110, 110)), BBB: series(bar(days[0], 10, 10), bar(days[1], 10, 10), bar(days[2], 5, 5)), SPY: series(bar(days[0], 200, 196), bar(days[1], 201, 199), bar(days[2], 204, 204)) };
  const run = async (over) => {
    const state = { perfWeightMode: 'mv', perfBenchmark: 'SPY', settings: { includeDividends: true }, selectedTickers: new Set(['AAA', 'BBB']), activeTab: 'arena', ...over }; let made = 0;
    const env = { state, TODAY_STR: '2026-12-17', viewTransactions: () => [{ ticker: 'AAA', date: days[0], action: 'Buy', shares: 9 }, { ticker: 'BBB', date: days[0], action: 'Buy', shares: 10 }], MarketClient: { fetchHistory: async () => map }, updateAll() {}, renderKPIs() {}, computePortfolio() {}, isRealSeries: (s) => Boolean(s?.bars?.length), shiftDate: (d) => d };
    const { page, build } = new Function(...Object.keys(env), `${cut('app/05-market.js', 'buildRealPerformance')}\nconst real = buildRealPerformance; let n = 0; buildRealPerformance = (...a) => { n++; return real(...a); };\n${perfLines()}\nreturn { page: { getRealPerformance, getFairPerformance }, build: () => n };`)(...Object.values(env));
    assert.equal(page.getFairPerformance(), null, 'prices are still loading'); await new Promise(r => setTimeout(r, 0)); const end = (p) => Math.round(p.pts.at(-1).portIdx * 100) / 100;
    made = [end(page.getRealPerformance()), end(page.getFairPerformance()), end(page.getFairPerformance()), build()]; return made;
  };
  assert.deepEqual(await run(), [105.96, 104, 104, 2], 'by value: 90% up a tenth, 10% down by half; worked out once');
  assert.deepEqual(await run({ perfWeightMode: 'equal' }), [80.97, 104, 104, 2], 'equal weights are only a view on the Performance page');
  assert.deepEqual(await run({ settings: { includeDividends: false } }), [104, 104, 104, 1], 'the same record isn’t worked out twice');
  assert.ok(cut('app/28-showcase.js', 'myReturn').includes('getFairPerformance()'));
});

test('A public profile counts every account, whichever one is open', async () => {
  const bar = (date, close) => ({ date, close, adjClose: close }), days = ['2026-12-14', '2026-12-15'], series = (a, b) => ({ bars: [bar(days[0], a), bar(days[1], b)], source: 'yahoo' });
  const all = [{ ticker: 'AAA', date: days[0], action: 'Buy', shares: 1, account: 'Roth' }, { ticker: 'BBB', date: days[0], action: 'Buy', shares: 1, account: 'Main' }], load = { n: 0, drawn: 0 };
  const state = { accountView: 'Roth', perfWeightMode: 'manager', perfBenchmark: 'SPY', settings: { includeDividends: true }, selectedTickers: new Set(['AAA', 'BBB']), activeTab: 'feed' };
  const env = { state, TODAY_STR: '2026-12-16', viewTransactions: (account = state.accountView) => account === 'all' ? all : all.filter(t => t.account === account), MarketClient: { fetchHistory: async (t) => { load.n++; load.last = t; return { AAA: series(100, 110), BBB: series(100, 90), SPY: series(100, 101) }; } }, updateAll() { load.drawn++; }, renderKPIs() {}, computePortfolio() {}, isRealSeries: (s) => Boolean(s?.bars?.length), shiftDate: (d) => d };
  const P = new Function(...Object.keys(env), `${cut('app/05-market.js', 'buildRealPerformance')}\n${perfLines()}\nreturn { getRealPerformance, realPerformancePending };`)(...Object.values(env)), tick = () => new Promise(r => setTimeout(r, 0)), end = (p) => Math.round(p.pts.at(-1).portIdx * 10) / 10;
  assert.equal(P.getRealPerformance(true), null); assert.ok(P.realPerformancePending(true) && !P.realPerformancePending(), 'one loads, the other hasn’t been asked for'); assert.deepEqual([...load.last].sort(), ['AAA', 'BBB', 'SPY']);
  P.getRealPerformance(true); await tick(); assert.deepEqual([load.n, load.drawn, end(P.getRealPerformance(true))], [1, 0, 100], 'asked twice, loaded once; the page on screen doesn’t need it, so nothing is drawn again');
  P.getRealPerformance(); await tick(); assert.deepEqual([load.n, load.drawn, end(P.getRealPerformance()), end(P.getRealPerformance(true))], [2, 1, 110, 100], 'the open account and the whole portfolio side by side');
  state.accountView = 'all'; assert.equal(end(P.getRealPerformance()), 100); assert.equal(load.n, 2, 'with every account open it’s the same record');
  // Nothing in the profile's copy or the share window depends on the account that's open.
  for (const fn of ['buildShowcase', 'showcaseCopies', 'maybeFileMonthly']) assert.doesNotMatch(cut('app/28-showcase.js', fn), /accountView|getRealPerformance\(\)/, fn);
  for (const fn of ['shareOwn']) if (srcOf('app/29-share.js').includes(`function ${fn}(`)) assert.doesNotMatch(cut('app/29-share.js', fn), /accountView/, fn);
});

const SETTINGS_CODE = srcOf('app/28-showcase.js').match(/const showcaseSettings = [^]*? \}\);\n/)[0];
test('A profile that waits shows the portfolio as it was then, and a change of settings never leaves it empty', async () => {
  const today = '2027-01-01', sent = [], DB = { by: true, pid: null, row: null, calls: [] };
  const run = ({ row = null, trades, by = true, perf = { pts: [1] }, pending = false, closes = false, active = 'p1', pid } = {}) => {
    sent.length = 0; DB.calls.length = 0; DB.row = row && { enabled: true, show_performance: true, holdings: 'top', show_values: false, post_activity: true, activity_window: 'all', trade_delay_days: 0, snapshot: {}, ...row };
    const query = (kind, v) => { const q = { eq: () => q, select: () => q, maybeSingle: async () => ({ data: DB.row }), single: async () => { if (kind === 'update' && !DB.row) return { data: null, error: { code: 'PGRST116', message: 'no rows' } }; DB.calls.push(kind); sent.push(v.snapshot.asOf); const waits = (v.delay_days ?? DB.row?.delay_days) > 0 && v.snapshot.asOf === today; DB.row = { ...DB.row, ...v, snapshot: waits ? DB.row?.snapshot || {} : v.snapshot }; return { data: DB.row }; } }; return q; };
    const env = {
      accountPlan: { user: { id: 'u1' }, status: 'ready' }, state: { activePortfolioId: active, transactions: trades, activeTab: 'profile' }, renderProfileVisibility: () => DB.calls.push('page'), TODAY_STR: today, getRealPerformance: (whole) => { assert.equal(whole, true); return perf; }, realPerformancePending: () => pending,
      supabaseClient: { from: () => ({ update: (v) => query('update', v), upsert: (v) => query('upsert', v), select: () => query('read') }), rpc: async () => ({ data: by ? { by_date: true, pid: pid || DB.row?.snapshot?.pid } : { delay_days: 1 } }) },
      needPage: async () => {}, maybeDefaultShowcase: async () => false, checkPublished: (now) => DB.calls.push(now ? 'check now' : 'check'), refreshReports: async () => {}, notePosted: async () => DB.calls.push('posted'), loadMonthly: async () => {}, showcasePricesPending: (d, asOf) => closes && Boolean(asOf), setTimeout, clearTimeout,
      window: { cloudSync: { flush: async () => DB.calls.push('saved') }, isExamplePortfolio: () => false, folioGifts: { step() {} } }, buildShowcase: ({ asOf = null }) => ({ pid: active, asOf: asOf || today, unchecked: true, trades: trades.filter(t => t.date <= (asOf || today)).map(t => ({ k: t.id })) })
    };
    const page = new Function(...Object.keys(env), `${SHOWCASE_CODE()}\nreturn { showcase, loadShowcase, saveShowcase, maybePublishShowcase };`)(...Object.values(env));
    return page;
  };
  const old = { id: 'a', date: '2026-07-01' }, fresh = { id: 'b', date: today }, late = { id: 'c', date: '2026-12-28' }, shown = { pid: 'p1', asOf: '2026-12-30', trades: [{ k: 'a' }], series: [1] };
  // The choice that lost a member's trades: a live profile, a new trade, then "1 day".
  let P = run({ row: { delay_days: 0, snapshot: { ...shown, asOf: today } }, trades: [old, late, fresh] }); await P.loadShowcase(); await P.saveShowcase({ enabled: true, perf: true, holdings: 'top', values: false, delay: 1, activity: true, window: 'all' });
  assert.deepEqual(sent, [today, '2026-12-31'], 'the choice with today’s copy, which waits, then the portfolio as it was a day ago'); assert.ok(!DB.calls.includes('upsert'), 'a profile that’s there is changed, never added again');
  assert.deepEqual([DB.row.snapshot.asOf, DB.row.snapshot.trades.map(t => t.k)], ['2026-12-31', ['a', 'c']], 'the trade from Monday shows at once, today’s waits'); assert.ok(DB.calls.indexOf('saved') < DB.calls.lastIndexOf('update') && DB.calls.includes('posted') && DB.calls.includes('check now'));
  await P.maybePublishShowcase(); P.showcase.lastAt = 0; DB.calls.length = 0; await P.maybePublishShowcase(); assert.deepEqual(DB.calls, ['check'], 'nothing new: nothing is sent again');
  // A first profile, and one removed in the meantime.
  P = run({ trades: [old] }); await P.loadShowcase(); await P.saveShowcase({ enabled: true, perf: true, holdings: 'top', values: false, delay: 7, activity: true, window: 'all' }); assert.deepEqual([DB.calls.filter(c => c.startsWith('up')), sent], [['upsert', 'update'], [today, '2026-12-25']]);
  P = run({ row: { delay_days: 0, snapshot: shown }, trades: [old] }); await P.loadShowcase(); DB.row = null; await P.saveShowcase({ enabled: true, perf: true, holdings: 'top', values: false, delay: 0, activity: true, window: 'all' }); assert.deepEqual(DB.calls.filter(c => c.startsWith('up')), ['upsert']);
  // What waits for what: nothing bought by then, closes or returns still loading, another portfolio open, a database that counts from arrival.
  const sends = async (o) => { const page = run({ row: { delay_days: 1, snapshot: shown }, trades: [old, late], ...o }); await page.loadShowcase(); await page.maybePublishShowcase(); return [...sent]; };
  assert.deepEqual(await sends(), ['2026-12-31', today]); assert.deepEqual(await sends({ trades: [fresh] }), [today], 'nothing was owned yet a day ago');
  assert.deepEqual(await sends({ closes: true }), []); assert.deepEqual(await sends({ perf: null, pending: true }), [], 'a profile with a chart never loses it while prices load'); assert.deepEqual(await sends({ active: 'p2' }), []); assert.deepEqual(await sends({ active: 'p2', pid: 'p2' }), ['2026-12-31', today], 'the portfolio chosen last, while its first update waits');
  assert.deepEqual(await sends({ by: false }), [today]); assert.deepEqual(await sends({ row: { delay_days: 90, snapshot: shown } }), [today]); assert.deepEqual(await sends({ row: { delay_days: 0, snapshot: shown } }), [today]);
  assert.deepEqual(await sends({ row: { delay_days: 0, snapshot: shown }, perf: null, pending: true }), [today], 'a live profile sends a new trade while prices load');
});

test('The profile page says where the newest trade is', () => {
  const today = '2027-01-01', all = { set: {}, trades: [], hidden: [], row: {}, here: true, by: true };
  const say = (o) => { const a = { ...all, ...o }, set = { delay: 1, tradeDelay: 0, window: 'start', ...a.set }, list = a.trades.map(([t, d], i) => ({ id: i + 1, ticker: t, date: d, shares: 1, ...(d ? {} : { dateUnknown: true }) }));
    return new Function('state', 'window', 'showcase', 'sharedHere', 'recentTrades', 'showcaseNextReport', 'showcaseReportDate', `const TODAY_STR = '${today}', fmtCount = String;\n${lines('app/28-showcase.js', 'const tradeWait =')}\n${cut('app/28-showcase.js', 'activitySince')}\n${cut('app/05-market.js', 'shiftDate')}\n${lines('app/21-profile.js', 'const visDay =', 'const visAddDays =')}\n${cut('app/21-profile.js', 'visWaiting', 'visNewest')}\nreturn visNewest;`)(
      { transactions: list }, { isExamplePortfolio: () => false, folioBroker: { hidden: new Set(a.hidden) } }, { row: { activity_started_at: '2026-12-21T02:30:00Z' }, delayInfo: { by_date: a.by } }, () => a.here,
      (win) => list.filter(t => !t.dateUnknown && (win === 'all' || t.date >= (win === 'start' ? '2026-12-20' : '2026-12-02'))).sort((x, y) => y.date.localeCompare(x.date)).map(t => ({ k: String(t.id), t: t.ticker, d: t.date })), () => ({ end: '2026-12-31', at: '2027-02-14' }), () => '2026-09-30')(set, { snapshot: { trades: a.row.shown || [] } }); };
  assert.equal(say({ trades: [['AAPL', '2026-07-01'], ['NKE', today]] }), 'Waiting: NKE, shows Jan 2.'); assert.equal(say({ trades: [['NKE', today], ['KO', today]] }), '2 trades are waiting. Next is NKE on Jan 2.');
  assert.equal(say({ trades: [['NKE', '2026-12-29']], row: { shown: [{ k: '1' }] } }), 'Newest one showing: NKE on Dec 29.'); assert.equal(say({ trades: [['NKE', '2026-12-29']] }), 'NKE on Dec 29 shows with your next update, in a minute or two.'); assert.equal(say({ trades: [['NKE', '2026-12-29']], by: false }), 'NKE on Dec 29 shows with your next update.');
  assert.equal(say({ trades: [['NKE', '2026-12-19']] }), 'Not showing: NKE on Dec 19, because you started sharing on Dec 20. Pick a longer time under How far back.', 'an evening in New York counts as that day'); assert.match(say({ trades: [['NKE', '2026-11-19']], set: { window: '30' } }), /^Not showing: NKE on Nov 19, because it’s older than that\./);
  assert.equal(say({ trades: [['NKE', '2026-12-29']], hidden: ['NKE'] }), 'Not showing: NKE on Dec 29, because you hide NKE.'); assert.equal(say({ trades: [['AAPL', '2026-12-29'], ['NKE', null]] }), 'Not showing: NKE, because it has no date. Add one in Transactions.');
  assert.equal(say({ trades: [['NKE', '2026-12-29']], set: { delay: 90 } }), 'NKE on Dec 29 comes out on Feb 14.'); assert.deepEqual([say({ trades: [] }), say({ trades: [['NKE', today]], here: false })], ['', '']);
});

test('The database counts a wait from the trade’s own day', () => {
  const sql = readFileSync(path.join(ROOT_DIR, 'supabase/migrations/20270401000000_profile_updates.sql'), 'utf8'), fn = (name) => { const i = sql.indexOf(`create or replace function public.${name}(`); assert.ok(i >= 0, name); return sql.slice(i, sql.indexOf('$$;', i) < 0 ? sql.length : Math.min(...['$$;', 'end $$;'].map(e => sql.indexOf(e, i)).filter(x => x > 0)) + 7); };
  const trim = fn('profile_showcase_trim'), checked = fn('profile_showcase_checked'), release = fn('showcase_release');
  assert.match(trim, /tg_op = 'INSERT' and exists[^]*?then return new; end if;/, '“insert or update” runs the rules once'); assert.match(trim, /about \+ new\.delay_days <= today/); assert.match(trim, /elsif incoming <> '\{\}'::jsonb then/, 'an empty copy never waits');
  assert.match(checked, /'asOf' is not distinct from snap ->> 'asOf' and c\.past = new\.past/, 'checked figures stay with their own day and trades'); assert.match(release, /skip locked/); assert.match(fn('my_showcase_delay'), /"by_date": true/); assert.match(fn('activity_since'), /America\/New_York/);
  for (const name of ['showcase_day(jsonb, timestamptz)', 'showcase_past(uuid, text, date)', 'showcase_release()', 'showcase_settled(public.profile_showcase)', 'returns_due(uuid)']) assert.ok(sql.includes(`revoke execute on function public.${name} from public, anon, authenticated;`), name);
});

test('A chart’s note is placed against its own chart', () => {
  const d3 = { select: () => ({ append: () => { const t = { attr: () => t, style: () => t }; return t; } }) };
  const put = (position) => { const box = { style: {} }; new Function('getComputedStyle', 'd3', `${cut('app/05-market.js', 'chartTip')}\nreturn chartTip;`)(() => ({ position }), d3)(box); return box.style.position; };
  assert.deepEqual([put('static'), put('relative'), put('absolute')], ['relative', undefined, undefined]);
  // Added by hand, a note can land far above its chart: every page asks chartTip() for one.
  for (const dir of ['app', 'tools', 'arena', 'member', 'studio', 'month', 'talk', 'tour']) for (const f of readdirSync(path.join(ROOT_DIR, 'src', dir)).filter(f => f.endsWith('.js'))) assert.equal(srcOf(`${dir}/${f}`).split(".attr('class', 'folio-chart-tip')").length - 1, f === '05-market.js' ? 1 : 0, f);
});

test('The emailed code: one email per log-in, and its box comes back after the phone reloads the page', () => {
  const kept = new Map(), localStorage = { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v) }, token = (id) => ({ access_token: `x.${btoa(JSON.stringify({ session_id: id }))}.y`, user: { id: 'u' } });
  const load = (store = localStorage) => { const s = srcOf('app/20-broker.js'), a = s.indexOf('const CODE_LIFE ='), b = s.indexOf('const maskedEmail ='); return new Function('localStorage', `${s.slice(a, b)}\nreturn { codeNote, codeStep };`)(store); };
  const now = 1_800_000_000_000, min = 60_000; let { codeNote, codeStep } = load(), note = codeNote.open(token('one'));
  assert.equal(codeStep(note, true, now), 'send'); codeNote.set({ at: now, to: 'a•••@x.com' });
  ({ codeNote, codeStep } = load()); note = codeNote.open(token('one')); assert.equal(note.to, 'a•••@x.com');
  assert.deepEqual([codeStep(note, true, now + 2 * min), codeStep(note, true, now + 11 * min), codeStep(note, false, now + 11 * min)], ['box', 'button', 'send'], 'the box, then a button, and an email only when they ask');
  // "Not now" holds for this log-in, unless they open the window themselves. The next log-in starts over.
  codeNote.set({ off: true }); note = load().codeNote.open(token('one')); assert.deepEqual([codeStep(note, true, now + min), codeStep(note, false, now + min)], ['skip', 'box']);
  note = load().codeNote.open(token('two')); assert.deepEqual([note, codeStep(note, true, now + min)], [{ id: 'two' }, 'send']);
  // Without storage, or with an odd token, it still works for the page that's open.
  const off = load({ getItem() { throw new Error('off'); }, setItem() { throw new Error('off'); } }); off.codeNote.open({ access_token: 'odd', user: { id: 'u' } }); off.codeNote.set({ at: now }); assert.deepEqual([off.codeNote.all, off.codeStep(off.codeNote.all, true, now + min)], [{ id: 'u', at: now }, 'box']);
});

test('Studio emails: the writer shows what the server sends, and every ready-made one is complete', async () => {
  const ts = stripTypeScriptTypes(await fs.readFile(path.join(ROOT_DIR, 'supabase/functions/newsletter/template.ts'), 'utf8'), { mode: 'strip' });
  const T = await import(`data:text/javascript;base64,${Buffer.from(ts).toString('base64')}`);
  const html = pageSource(), cut = (a, b) => { const i = html.indexOf(a), j = html.indexOf(b, i); assert.ok(i > 0 && j > i, `Expected ${a}`); return html.slice(i, j); };
  const page = (gifts, year) => new Function('window', 'studioGifts', 'TODAY_STR', `${cut('const escapeHtml = (s)', '// ---- Links in member bios')}
    ${['const fmtCount = ', 'const fullMonth = ', 'const topPart = ', 'const boardPart = ', 'const seasonName = ', 'const seasonCalled = ', 'const monthDay = ', 'const SHARE_SITE = '].map(a => cut(a, '\n')).join('\n')} ${cut('const SEASON_NAMES = {', 'const seasonName = ')} ${cut('function seasonDates(s) {', 'const studioYear = ')}
    ${cut('const MAIL_PAGES = [', "// The editor's content, or something pasted")} ${cut('// The gray line after the subject', '// ---- typing and the buttons above it')} ${cut('function mailTopics() {', 'function paintMailStarts() {')}
    return { mailHtml, mailTeaser, mailStarts, mailUrl, mailPage, MAIL_NAME };`)({ folioMonth: { yearNow: () => year } }, { data: gifts }, '2026-12-24');
  // The server's email tables, written as the plain tags the writer uses.
  const sent = (body) => T.newsletterEmail({ subject: 'S', preheader: '', body, ctaLabel: '', ctaUrl: '' }, { name: 'Ana Lee', email: 'a@example.com', unsubscribeUrl: 'https://x.example' }, { siteUrl: 'https://folioanalyzer.com', postalAddress: null, canReply: false }).html
    .match(/<\/h1>([^]*?)<p style="margin:26px 0 0;/)[1].replace(/>\s*\n\s*</g, '><').trim().replace(/ (style|role|width|cellpadding|cellspacing|valign)="[^"]*"/g, '').replace(/<(\/?)strong>/g, '<$1b>').replace(/<(\/?)em>/g, '<$1i>')
    .replace(/<table>((?:<tr><td>(?:&#8226;|\d+\.)<\/td><td>.*?<\/td><\/tr>)+)<\/table>/g, (all, rows) => { const tag = rows.includes('<td>&#8226;') ? 'ul' : 'ol'; return `<${tag}>${rows.replace(/<tr><td>(?:&#8226;|\d+\.)<\/td><td>(.*?)<\/td><\/tr>/g, '<li>$1</li>')}</${tag}>`; })
    .replace(/<table><tr><td>(.*?)<\/td><\/tr><\/table>/g, '<blockquote>$1</blockquote>').replaceAll('<div></div>', '<hr>');
  const P = page({}, null), same = (body) => assert.equal(P.mailHtml(body).replaceAll(P.MAIL_NAME, 'Ana'), sent(body), body);
  for (const body of ['One line', 'Hi {{first_name}},\n\nTwo\nlines  \n\n\n\nafter a gap', '## Head\n\n### Small\ntext under it', '- a\n- **b** c\n* d', '1. a\n2) b *c*', '> note\n> goes on', '---', '***', 'a\r\n\r\nb', '- a\nnot a list', '**b** *i* _i_ **b *i* b** a*b*c x_y_z 2 * 3 * 4',
    '[site](https://folioanalyzer.com/#/arena?a=1&b=2) and [mail](mailto:me@example.com)', '[bad](javascript:alert(1)) <b onclick="x()">&amp; "quotes" \'too\'</b>', '**[x](https://a.example)** {{ FIRST_NAME }}', '#nospace', '-nospace', '']) if (body) same(body);
  // Addresses as people type them.
  assert.deepEqual(['folioanalyzer.com', 'me@example.com', ' https://a.example/x_(y) ', 'javascript:alert(1)', 'data:text/html,x', 'two words.com', 'hello', ''].map(P.mailUrl), ['https://folioanalyzer.com', 'mailto:me@example.com', 'https://a.example/x_%28y%29', '', '', '', '', '']);
  // The preview line: the first words after hello, without marks, ending at a word.
  assert.equal(P.mailTeaser('Hi {{first_name}},\n\n## Head\n\n**Bold** [link](https://a.example) text'), 'Bold link text'); assert.equal(P.mailTeaser('Hi there,'), 'Hi there,'); assert.ok(P.mailTeaser('word '.repeat(60)).length <= 141 && P.mailTeaser('word '.repeat(60)).endsWith('word…'));
  // Ready-made emails quote today's settings, skip what's off, and pass the server's own check.
  const season = (id, starts, ends, open = true) => ({ id, starts, ends, open, enabled: true, coins: 200 });
  const all = { launch: { coins: 300, ends: new Date(Date.now() + 9e8).toISOString() }, seasons: [season('winter', 1201, 228), { ...season('lunar', 110, 220), items: ['Red envelope', 'Little sheep', 'Lantern night'].map(name => ({ name })) }, season('spring', 301, 531, false)], monthly: { board: { enabled: true, coins: 150, share: 25 }, checkin: { enabled: true, coins: 40 } } };
  const on = page(all, { year: 2026, done: true }), starts = on.mailStarts(); assert.deepEqual(starts.map(s => s.id), ['news', 'launch', 'year', 'board', 'check', 'winter', 'lunar', 'blank']);
  for (const s of starts.slice(0, -1)) {
    const c = T.cleanContent({ subject: s.subject, preheader: on.mailTeaser(s.body), body: s.body, ctaLabel: s.cta[0], ctaUrl: on.mailPage(s.cta[1]) });
    assert.equal(typeof c, 'object', `${s.id}: ${c}`); same(s.body); assert.doesNotMatch(`${s.subject} ${s.body}`, /undefined|null|NaN|Invalid|congress|cash|\$/i, s.id);
  }
  const text = (id) => starts.find(s => s.id === id).body; assert.match(text('board'), /top quarter.*\*\*150 Coins\*\*/); assert.match(text('news'), /40 Coins/); assert.match(text('launch'), /\*\*300 Coins\*\*/); assert.match(text('winter'), /Log in at least once by February 28 and it’s yours\. There are \*\*200 Coins\*\* inside\./); assert.match(text('lunar'), /Log in at least once by February 20.*like Red envelope, Little sheep and Lantern night\./); assert.equal(starts.find(s => s.id === 'lunar').subject, 'Your Lunar New Year gift is waiting');
  assert.match(page({ ...all, seasons: [{ ...season('winter', 1201, 228), enabled: false }] }, null).mailStarts().find(s => s.id === 'winter').subject, /winter set.*February 28/, 'with its gift switched off');
  // Before the first month that pays, the email says which one it is; with linked brokerages only, it says to link one.
  const board = (b) => page({ monthly: { board: { enabled: true, coins: 100, share: 50, ...b } } }, null).mailStarts().find(s => s.id === 'board').body;
  assert.match(board({ since: '2027-01', broker_only: true }), /The first month is January\. Finish it in the top half .*\n\n[^]*\n3\. Link a brokerage\..*\n4\. Be in the top half/); assert.match(board({ since: '2026-12' }), /\n\nFinish the month in the top half [^]*\n3\. Be in the top half/); assert.doesNotMatch(board({ since: '2026-12' }), /brokerage|undefined/);
  const off = { launch: { coins: 300, ends: '2026-01-01T08:00:00Z' }, seasons: [season('winter', 1201, 228, false)], monthly: { board: { enabled: false, coins: 100, share: 50 }, checkin: { enabled: true, coins: 0 } } };
  assert.deepEqual(page(off, null).mailStarts().map(s => s.id), ['blank']); assert.deepEqual(page({}, null).mailStarts().map(s => s.id), ['blank']); assert.deepEqual(page(null, { year: 2026, done: false }).mailStarts().map(s => s.id), ['year', 'blank'], 'nothing to sum up with only one thing on');
});

// Home's feed and the Inbox (22-feed.js, 30-congress.js, 30a-activity.js, 30b-tell.js and the notices in 07-overview.js) with a small page and database around them.
// news: what market_feed() has, or null when that part of the database isn't there yet. year: their return over a year, in percent. pays: the dividends of a stock.
// dm: what dm_list() has, or null when that part isn't there yet. syn: the same for my_syndicate(), asks: for my_follow_requests(), and here: the address they opened Folio with.
function activityPage({ user = { id: 'me', created_at: '2027-01-02T00:00:00Z' }, pro = false, holdings = ['KO', 'NVDA'], alerts = [], watch = [], events = [], posts = false, news = null, next = {}, year = null, cash = 0, pays = {}, dm = null, syn = null, asks = null, here = '', compare = null, others = null, feed = null, alike = [], saved = [], stored = {} } = {}) {
  const els = new Map(), asked = [], toasts = [], timers = [], store = { ...stored }, moves = [], NOW = Date.parse('2026-12-24T12:00:00Z');
  const box = (id) => els.get(id) || els.set(id, { id, innerHTML: '', textContent: '', dataset: {}, classList: { toggle() {}, add() {}, remove() {}, contains: () => false }, querySelector: () => null, addEventListener() {}, removeAttribute() {} }).get(id);
  const table = (name) => { const q = { name, op: 'select', eq: {} }, run = () => {
    const hit = (r) => Object.entries(q.eq).every(([k, v]) => k === 'user_id' || r[k] === v) && (!q.ids || q.ids.includes(r.id)), rows = name === 'ci_alerts' ? alerts : name === 'ci_watch' ? watch : [];
    if (q.op !== 'select') asked.push(`${q.op} ${name}`); if (q.op === 'insert') rows.unshift(...q.values.map(r => ({ sides: 'both', sources: 'both', min_value: 0, ...r }))); if (q.op === 'update') rows.filter(hit).forEach(r => Object.assign(r, q.values)); if (q.op === 'delete') rows.splice(0, rows.length, ...rows.filter(r => !hit(r)));
    return { data: rows.map(r => ({ ...r })), error: null }; };
    const chain = new Proxy({}, { get: (_, k) => k === 'then' ? (ok, no) => Promise.resolve().then(run).then(ok, no) : (...a) => { if (['insert', 'update', 'delete'].includes(k)) { q.op = k; q.values = a[0]; } if (k === 'eq') q.eq[a[0]] = a[1]; if (k === 'in') q.ids = a[1]; return chain; } }); return chain; };
  const rpc = async (name, x) => { asked.push(`${name} ${x?.p_tickers?.length ?? ''}${x?.p_before ? ` before ${x.p_before}` : ''}`.trim()); 
    if (name === 'market_feed') { if (!news) return { data: null, error: { code: 'PGRST202', message: 'no such function' } }; if (news.down) return { data: null, error: news.down === 'empty' ? null : { message: 'down' } }; const T = x.p_tickers.map(t => t.replace('.', '-'));
      return { data: { rows: news.filter(n => (n.kind !== 'company' || n.tickers.some(t => T.includes(t)) || (x.p_view === 'all' && n.big)) && (!x.p_before || n.at_ < x.p_before || (n.at_ === x.p_before && n.id < x.p_before_id))).slice(0, x.p_lim), now: Object.fromEntries(news.filter(n => n.kind !== 'company').sort((a, b) => a.at_.localeCompare(b.at_)).map(({ kind, at_, url, data }) => [kind, { at_, url, data }])), next, open: news.length > 0 }, error: null }; }
    if (name === 'dm_list') return !dm ? { data: null, error: { code: 'PGRST202', message: 'no such function' } } : dm.down ? { data: null, error: { message: 'down' } } : { data: structuredClone({ chats: [], blocked: [], who: 'follows', ready: 'ok', ...dm }), error: null };
    if (name === 'compare_with') return compare ? { data: compare, error: null } : { data: null, error: { code: 'PGRST202', message: 'no such function' } };
    if (name === 'stock_posts') return others ? { data: others, error: null } : { data: null, error: { code: 'PGRST202', message: 'no such function' } };
    if (name === 'my_feed' && feed) return { data: x.before_id ? [] : feed, error: null };
    if (name === 'saved_posts') return compare ? { data: saved, error: null } : { data: null, error: { code: 'PGRST202', message: 'no such function' } };
    if (name === 'people_like_you') return compare ? { data: alike, error: null } : { data: null, error: { code: 'PGRST202', message: 'no such function' } };
    if (name === 'my_syndicate') return syn ? { data: structuredClone(syn), error: null } : { data: null, error: { code: 'PGRST202', message: 'no such function' } };
    if (name === 'my_follow_requests') return asks ? { data: structuredClone(asks), error: null } : { data: null, error: { code: 'PGRST202', message: 'no such function' } };
    if (name === 'answer_follow') { moves.push([name, x]); const p = asks.waiting.find(w => w.u === x.p_name) || asks.was; if (!p) return { data: null, error: { message: 'gone', hint: 'They took their request back.' } };
      asks.was = p; asks.waiting = x.p_answer === 'wait' ? [p, ...asks.waiting] : asks.waiting.filter(w => w !== p); return { data: structuredClone(asks), error: null }; }
    if (/^(dm|syndicate)_/.test(name)) { moves.push([name, x]); return { data: null, error: null }; }
    if (name !== 'stock_events') return { data: [], error: null };
    return { data: events.filter(e => x.p_tickers.includes(e.ticker) && (!x.p_before || e.at_ < x.p_before)).slice(0, x.p_lim), error: null }; };
  const window = { addEventListener() {}, matchMedia: () => ({ matches: false, addEventListener() {} }), isExamplePortfolio: () => false, showToast: (msg, tone, act) => toasts.push({ msg, run: act?.run }), folioPush: { offer: () => null, draw() {} }, folioRecap: { row() {} }, folioFriends: { ready: () => false, on: (address) => `${address}&friend=palpal22` }, folioReturn: { now: () => year === null ? null : { s: { p: year } } }, switchTab: (tab, o) => moves.push([tab, o]), openAuthModal() {},
    folioFollowers: { names: () => [], notices: () => [], load() {}, changed() {}, gone() {} } };
  const location = { search: here, hash: '', pathname: '/' }, history = { replaceState: (a, b, to) => { location.now = to; } };
  const page = { window, store, location, history, openedAt: { search: here }, maybeSignedIn: () => false, drawSide() {}, renderMembership() {}, writeRoute() {}, cachedDaily: (t) => pays[t] ? { dividends: pays[t] } : null, state: { activeTab: 'home', accounts: [{ id: 'a' }], settings: {}, transactions: holdings.map(ticker => ({ ticker })), watchlist: [], readAlerts: new Set(), alertReadAt: {}, alertSeen: {}, dismissedAlerts: {}, sync: {} }, accountPlan: { user, isAdmin: false }, supabaseClient: { rpc, from: table },
    visit: { seen: NOW }, needPage: () => new Promise(() => {}), memberView: {}, followPop: { changed() {}, buttons() {} }, renderProfileIdentity() {}, renderFollowing() {}, loadFollowers() {}, setInterval: () => 0, loadFollowing: async () => {}, renderMember() {}, renderProfileVisibility() {},
    document: { activeElement: null, documentElement: { classList: { toggle() {}, contains: () => false } }, body: { dataset: {} }, getElementById: box, querySelector: () => null, querySelectorAll: () => [], addEventListener() {} }, localStorage: { getItem: (k) => store[k] ?? null, setItem: (k, v) => { store[k] = v; }, removeItem: (k) => { delete store[k]; } }, isPro: () => pro, planPending: () => false, postState: { missing: !posts },
    computePortfolio: () => ({ cash: { total: cash }, selectedOpen: holdings.map(ticker => ({ ticker, shares: 10, weight: 5, sector: 'Technology' })), openHoldings: holdings.map(ticker => ({ ticker, weight: 5 })), taxLots: [], dividendEvents: [] }), getMeta: (t) => ({ name: { KO: 'The Coca-Cola Company' }[t] || '', sector: t === 'VOO' ? 'Funds / ETFs' : 'Technology' }),
    StorageEngine: { save() {} }, backers: { listeners: new Set(), data: null }, updateAll() {}, blankHtml: (o) => `[${o.title}]`, skeletonHtml: () => '[loading]', LINK_ONLY_TABS: new Set(), loadHealth() {}, SHOW_RANKS: false,
    loadBackers() {}, loadCommentPrefs: async () => {}, tipAttrs: () => '', hydrateCredVotes() {}, following: { count: 0 }, showcase: {}, lineIcon: () => '', avatarImg: () => '[foo]', trustTag: () => '', postActionsHtml: () => '', giftPic: () => '', giftBox: () => '', shiftDate: (d) => d, TODAY_STR: '2026-12-24',
    setTimeout: (f, ms) => { timers.push({ f, ms }); return timers.length; }, clearTimeout: (n) => { if (timers[n - 1]) timers[n - 1].f = null; }, Date: class extends Date { constructor(...a) { super(...(a.length ? a : [NOW])); } static now() { return NOW; } } };
  const over = srcOf('app/07-overview.js'), listing = over.slice(over.indexOf('let accountActivity ='), over.indexOf('function renderKPIs('));
  const CI = new Function(...Object.keys(page), `${lines('app/02-helpers.js', 'const fmtCount =', 'const keepDates =', 'const outTitle =')}\n${srcOf('app/02-helpers.js').match(/const escapeHtml = [^]*?\n\}\[c\]\)\);/)[0]}\n${cut('app/02-helpers.js', 'keepFocus')}\n${lines('app/03-reference.js', 'const hasInsiders =')}\n${listing}
    let homeView = 'you'; const RS = {}, itemView = {}, threadView = {}, cardCheck = {}, studioArea = 'overview', ACCOUNT_PAGES = { inbox: 'Inbox' }, TAB_NAMES = {};
    ${srcOf('app/02-helpers.js').match(/const fmtPx = [^]*?\n};/)[0]}\n${lines('app/02-helpers.js', 'const MASK =', 'const fmtUSD =', 'const fmtUSD0 =', 'const privacyOn =', 'const nearDay =', 'const fullMonth =')}\n${cut('app/05-market.js', 'shiftDate')}\n${cut('app/04-state.js', 'yearOfPay')}\n${cut('app/06-accounting.js', 'payByMonth', 'dividendsAhead')}\n${lines('app/28-showcase.js', 'const signPct =')}
    ${lines('app/12-research.js', 'const titleOf =', 'const HOME_VIEWS =')}\n${srcOf('app/12-research.js').match(/const routeFor = [^;]*;/)[0]}\n${lines('app/24-visits.js', 'const visitPath =')}\n${srcOf('app/22c-you.js').match(/const putHtml = [^\n]*/)[0]}
    ${srcOf('app/21c-follow-asks.js')}\n${srcOf('app/22e-compare.js')}\n${srcOf('app/22-feed.js')}\n${srcOf('app/22b-news.js')}\n${srcOf('app/22g-my-news.js')}\n${srcOf('app/22d-messages.js')}\n${srcOf('app/22j-syndicate.js')}\n${srcOf('app/30-congress.js')}\n${srcOf('app/30a-activity.js')}\n${srcOf('app/30b-tell.js')}
    return { view: () => homeView, computeNotifications, inInbox, inboxRows, renderInbox, feedRows, feedView, renderFeed, alertRead, alertInbox, setAlertsRead, renderNotifBadge, unread: () => ({ ...unreadNow }), noticesChanged, show: (v) => { homeView = v; }, talk: (u) => { talkWith = u; }, routeFor, visitPath, titleOf };`)(...Object.values(page));
  const wait = async () => { for (let i = 0; i < 300; i++) await Promise.resolve(); };
  return Object.assign(CI, page, { ci: window.folioCI, tell: window.folioTell, DM: window.folioDM, moves, asked, toasts, alerts, watch, wait, html: (id) => box(id).innerHTML,
    open: async () => { window.folioCI.userChanged(); window.folioCI.render('home'); CI.renderFeed(); await wait(); CI.renderFeed(); await wait(); }, rows: (only) => CI.feedRows(Boolean(only)).rows.map(r => r.key),
    list: () => { const known = new Map([...CI.computeNotifications(page.computePortfolio()), ...window.folioCI.history(new Set())].map(a => [a.id, a])); return CI.feedRows(false).rows.map(r => known.get(r.key)).map(a => `${a.past ? 'past' : CI.alertRead(a) ? 'read' : 'new'} ${a.title}`); }, later: async () => { const due = timers.splice(0); due.forEach(t => t.f?.()); await wait(); } });
}
const eventOf = (n, ticker, side, ref, more = {}) => ({ src: 'insider', id: `${ref}-${ticker}-${side}`, ref, ticker, at_: `2026-12-${String(24 - n).padStart(2, '0')}T14:00:00+00:00`, side, title: `${ticker}: A. Person ${side === 'buy' ? 'bought $200K' : 'sold $5M'}`, body: `A director ${side === 'buy' ? 'bought' : 'sold'} 100 shares on Dec ${23 - n}.`, value: 2e5, trade_date: `2026-12-${String(23 - n).padStart(2, '0')}`, ...more });
const alertOf = (id, trade_id, ticker, more = {}) => ({ id, source: 'insider', trade_id, ticker, title: `${ticker}: an alert`, body: 'What happened.', created_at: `2026-12-23T1${id % 10}:00:00+00:00`, read_at: null, ...more });

test('Compare with mine: a post shows both shares, a report says what changed, and nothing changes before its database part is there', async () => {
  const feed = [{ id: 1, username: 'lee', display_name: 'Lee', created_at: '2026-12-22T10:00:00Z', items: [{ k: 'report', q: true, p: '2026-09-30', scope: 'all', n: 3, top: [{ t: 'NVDA', w: 18, was: 17.8 }, { t: 'KO', w: 14, was: 12 }, { t: 'COST', w: 4 }] }] },
    { id: 2, username: 'lee', display_name: 'Lee', created_at: '2026-12-21T10:00:00Z', items: [{ k: 'buy', t: 'KO', d: '2026-12-20', to: 14 }] }];
  const compare = { lee: { top: false, as_of: '2026-12-22', list: [{ t: 'KO', w: 14 }, { t: 'NVDA', w: 18 }, { t: 'COST', w: 4 }] } };
  const p = activityPage({ feed, compare, saved: [feed[0]] }); await p.open(); const html = p.html('feed-body'), C = p.window.folioCompare;
  assert.match(html, />KO<\/button> grew from 12% to 14% of <button[^>]*>Lee<\/button>’s portfolio/, 'the biggest change is the headline');
  assert.match(html, /You share NVDA and KO with Lee\./); assert.match(html, /You also share NVDA with Lee\./);
  // The report's own list already has both people's bars, so it gets one line. A trade gets the two bars, and doesn't say how much you own a second time.
  assert.match(html, /<div class="cp-line"><p>You share NVDA and KO/); assert.equal(html.match(/<div class="cp"/g).length, 1); assert.equal(html.match(/class="cp-two"/g).length, 1);
  assert.match(plain(html), /You own it too Lee 14% You 5% You also share/); assert.match(html, /data-compare="lee"/);
  const x = C.withUser('lee'); assert.deepEqual([x.both.map(h => h.t), x.theirs.map(h => h.t), x.mine, x.same], [['NVDA', 'KO'], ['COST'], [], 10], 'the smaller share of each counts as the same');
  assert.deepEqual(C.sides([], [{ t: 'KO', w: 5 }]).same, 0);
  assert.equal(p.asked.filter(a => a.startsWith('compare_with')).length, 1, 'asked once, however often the feed is drawn');
  assert.match(C.whyMeet({ kind: 'like', shared: ['KO', 'MSFT', 'COST'], shared_n: 5, overlap: 40.2, ret: null }).why, /KO, MSFT, COST and 2 more\. 40% of your two portfolios is the same\.$/);
  const old = activityPage({ feed }); await old.open(); const was = old.html('feed-body');
  assert.ok(!/data-compare|data-post-save|data-feed-saved/.test(was)); assert.match(was, /Lee<\/button>’s portfolio/);
  const out = activityPage({ user: null, feed, compare }); await out.open(); assert.ok(!out.asked.some(a => /^(compare_with|people_like_you|saved_posts)/.test(a)), 'a visitor’s browser asks for none of it');
});

test('Stock talk: a reply opens the stock’s page, and no answer of the discussion is asked for twice', async () => {
  const p = activityPage({ alerts: [alertOf(1, 'cmt-7-BRK-B', null, { source: 'comment', title: 'Lee replied to you about BRK-B' }), alertOf(2, 'cmt-8-301', null, { source: 'comment', title: 'Lee commented on your post' })] }); await p.open();
  const list = p.ci.history ? p.computeNotifications(p.computePortfolio()) : [], of = (id) => list.find(a => a.id === id);
  assert.deepEqual([of('ci-1').talk, of('ci-1').post, of('ci-2').talk], ['BRK-B', 0, '']);
  assert.match(srcOf('app/14-actions.js'), /if \(a\?\.talk\) return window\.folioStockTalk\.open\(a\.talk\)/);
  const sql = readFileSync(path.join(ROOT_DIR, 'supabase/migrations/20270325000000_compare_review_talk.sql'), 'utf8');
  for (const fn of ['compare_with', 'people_like_you', 'post_save', 'saved_posts', 'week_review', 'stock_talk', 'stock_talk_add']) assert.match(sql, new RegExp(`create or replace function public\\.${fn}\\(`));
});

test('Home: a trade in your stocks shows once, and one that is removed doesn’t come back as an older one', async () => {
  const events = [eventOf(1, 'NVDA', 'sell', 'acc-1'), eventOf(2, 'KO', 'buy', 'acc-2'), eventOf(3, 'NVDA', 'sell', 'acc-3'), eventOf(4, 'KO', 'sell', 'acc-4')];
  const p = activityPage({ events, alerts: [alertOf(1, 'acc-1-NVDA-sell', 'NVDA'), alertOf(2, 'acc-2-n1', 'KO'), alertOf(3, 'acc-2-n2', 'KO')] }); await p.open();
  // Alerts from before the new wording were one per row of a report ("acc-2-n1"): the same trade in the list of older ones stays out.
  assert.deepEqual(p.list(), ['new KO: an alert', 'new KO: an alert', 'new NVDA: an alert', 'past NVDA: A. Person sold $5M', 'past KO: A. Person sold $5M']); assert.deepEqual(p.unread(), { inbox: 0, home: 3 });
  assert.match(plain(p.html('feed-body')), /NVDA: an alert .*What happened\. You own it: 5% of your portfolio/); assert.match(p.html('feed-body'), /on Dec\u00a020\./, 'a date never breaks over two lines');
  assert.match(plain(p.html('feed-body')), /A\. Person sold \$5M of KO/, 'the picture has the ticker, so the title is a sentence');

  p.window.removeAlerts(['ci-1']); assert.deepEqual(p.list().filter(x => /NVDA/.test(x)), ['past NVDA: A. Person sold $5M'], 'gone at once, and its trade doesn’t show up instead'); assert.equal(p.unread().home, 2);
  p.toasts.at(-1).run(); assert.equal(p.list().filter(x => /NVDA/.test(x)).length, 2, 'undo'); assert.ok(!p.asked.includes('delete ci_alerts'));
  p.window.removeAlerts(['ci-1', 'ev-acc-4-KO-sell']); await p.later(); assert.ok(p.asked.includes('delete ci_alerts')); assert.deepEqual(p.alerts.map(a => a.id), [2, 3]);
  assert.deepEqual(p.list(), ['new KO: an alert', 'new KO: an alert', 'past NVDA: A. Person sold $5M']); assert.ok(p.state.dismissedAlerts['ev-acc-1-NVDA-sell'] && p.state.dismissedAlerts['ev-acc-4-KO-sell']);
  await p.ci.loadNews(); assert.equal(p.list().length, 3, 'still gone after loading again');

  // Read here is read on every device, and can be taken back.
  const undo = p.setAlertsRead(['ci-2'], true); await p.wait(); assert.ok(p.alerts[0].read_at); assert.deepEqual([p.unread().home, p.list()[1]], [1, 'read KO: an alert']); undo(); await p.wait(); assert.equal(p.alerts[0].read_at, null); assert.equal(p.unread().home, 2);
  // On the screen for a moment counts as read, but its dot stays until they leave Home. In a tab nobody is looking at, nothing is read.
  await p.later(); assert.equal(p.unread().home, 2); p.document.visibilityState = 'visible'; p.renderFeed(); await p.later(); assert.equal(p.unread().home, 0); p.renderFeed(); assert.equal((p.html('feed-body').match(/class="fd-new"/g) || []).length, 2);
});

test('Home and Inbox: what’s addressed to you is in the Inbox, the rest is news on Home, and nothing is in both', async () => {
  const alerts = [alertOf(1, 'a-KO-buy', 'KO'), alertOf(2, 'd-NVDA-buy', 'NVDA', { source: 'congress' }), alertOf(3, 'm-K000001-doc9', null, { source: 'congress', title: 'Rep. Lane Keene reported 31 trades' }), alertOf(4, 'd-DIS-sell', 'DIS', { source: 'congress' }), alertOf(5, 'act-77', null, { source: 'member', title: 'Sorrel bought COST' }), alertOf(6, 'cmt-5-88', null, { source: 'comment', title: 'Juniper replied to you' }), alertOf(7, 'f-9', null, { source: 'fund' })];
  const own = (key) => ({ kind: 'ticker', key, label: 'From my portfolio', sides: 'both', sources: 'both', min_value: 0 }), p = activityPage({ alerts, posts: true, watch: [own('KO'), own('NVDA'), { kind: 'member', key: 'K000001', label: 'Lane Keene' }] }); p.window.folioWeek = { notices: () => [{ id: 'week-1', title: 'Your week', at: '2026-12-19', actionTab: 'you' }] };
  await p.open(); const kinds = Object.fromEntries(p.computeNotifications(p.computePortfolio()).map(a => [a.id, a.kind]));
  assert.deepEqual(kinds, { 'ci-1': 'stocks', 'ci-2': 'stocks', 'ci-3': 'people', 'ci-4': 'people', 'ci-5': 'people', 'ci-6': 'people', 'ci-7': 'people', 'week-1': 'you' }, 'DIS isn’t theirs: that came from the person they follow');
  const inbox = p.inboxRows().map(a => a.id), home = p.rows(); assert.deepEqual(inbox.sort(), ['ci-6', 'week-1']); assert.deepEqual([...home, ...inbox].sort(), Object.keys(kinds).sort(), 'every notice has one place'); p.renderNotifBadge(); assert.deepEqual(p.unread(), { inbox: 2, home: 6 });
  assert.deepEqual(p.rows(true).sort(), ['ci-3', 'ci-4', 'ci-5', 'ci-7'], 'Following has only the people and funds they follow');
  p.renderInbox(); assert.match(plain(p.html('notif-list')), /Juniper replied to you .*Your week/); assert.ok(!plain(p.html('notif-list')).includes('Sorrel')); assert.match(plain(p.html('notif-bar')), /All Unread 2 .*Mark all read/);
  p.alertInbox.view = 'unread'; p.setAlertsRead(inbox, true); p.renderInbox(); assert.match(p.html('notif-list'), /\[All caught up\]/); assert.deepEqual(p.unread(), { inbox: 0, home: 6 });
  assert.deepEqual([p.ci.itemOf('ci-5').post, p.ci.itemOf('ci-6').post, p.ci.itemOf('ci-1').ticker, p.ci.itemOf('ci-3')], [77, 88, 'KO', { post: 0, ticker: null, member: 'K000001', who: 'Lane Keene' }], 'each one opens what it is about');
  // Every row says why it's there, and a post that's in the list anyway only gets its alert's dot.
  const why = plain(p.html('feed-body')); for (const x of ['You own it: 5% of your portfolio', 'You own it too: 5% of your portfolio', 'You follow Lane Keene', 'You follow this fund']) assert.ok(why.includes(x), `${x} in ${why}`);
  p.feedView.posts = [{ id: 77, username: 'sorrel', display_name: 'Sorrel', created_at: '2026-12-23T15:00:00Z', items: [{ k: 'buy', t: 'KO', d: '2026-12-23', new: true }] }]; assert.deepEqual(p.rows().filter(k => /5|77/.test(k)), ['p-77']); p.renderFeed();
  assert.match(plain(p.html('feed-body')), /Sorrel bought KO .*Opened a new position\. You own it too: 5% of your portfolio/); assert.match(p.html('feed-body'), /Sorrel<\/button> bought[^]{0,160}fd-new/);
});

test('Home: a muted stock is left out, and older trades load page by page without gaps or doubles', async () => {
  const own = (key, min_value = 0) => ({ kind: 'ticker', key, label: 'From my portfolio', sides: 'both', sources: 'both', min_value });
  const p = activityPage({ holdings: ['KO', 'NVDA', 'VOO'], watch: [own('KO', 1e12), own('NVDA'), own('VOO'), { ...own('TSLA'), label: 'TSLA' }], events: [eventOf(1, 'KO', 'buy', 'a'), eventOf(2, 'TSLA', 'buy', 'b'), eventOf(3, 'NVDA', 'sell', 'c')] }); await p.open();
  assert.deepEqual(p.ci.newsTickers(), ['NVDA', 'VOO', 'TSLA']); assert.deepEqual(p.list(), ['past TSLA: A. Person bought $200K', 'past NVDA: A. Person sold $5M'], 'watched stocks count too');
  p.state.activeTab = 'alert-settings'; p.ci.render('alert-settings'); await p.wait(); assert.match(plain(p.html('ci-auto')), /1 muted/);

  // 150 trades, a dozen at each moment: a page never ends in the middle of one.
  const many = Array.from({ length: 150 }, (_, i) => eventOf(0, i % 2 ? 'KO' : 'NVDA', 'buy', `r${i}`, { at_: new Date(Date.UTC(2026, 11, 20) - Math.floor(i / 12) * 36e5).toISOString() })), q = activityPage({ events: many }); await q.open();
  assert.equal(q.list().length, 48); assert.ok(q.ci.moreNews()); let n = 0; while (q.ci.moreNews() && n++ < 9) await q.ci.loadNews(true);
  const ids = q.rows(); assert.deepEqual([ids.length, new Set(ids).size, q.asked.filter(x => x.startsWith('stock_events')).length], [150, 150, 3]);

  // A stock added while the list is loading: it loads once more, with that stock in it.
  const held = ['KO'], v = activityPage({ user: null, holdings: held, events: [eventOf(1, 'NVDA', 'sell', 'a'), eventOf(2, 'KO', 'buy', 'b')] }); v.ci.render('home'); held.push('NVDA'); await v.wait(); assert.equal(v.list().length, 2);
});

// ---- Messages ----
const DM_SQL = () => readFileSync(path.join(ROOT_DIR, 'supabase/migrations/20270324000000_messages.sql'), 'utf8');
const SYN_SQL = () => readFileSync(path.join(ROOT_DIR, 'supabase/migrations/20270331000000_syndicates.sql'), 'utf8');
// What an open conversation asks the database: for two people (PAIR in talk.js) or a syndicate (GROUP in group.js), each with its own names.
const talkAsks = (file) => { const [, calls, to] = srcOf(file).match(/calls: \{([^}]+)\}, to: \(\w*\) => \(\{([^}]*)\}\)/), names = (x) => [...x.matchAll(/\b(p_\w+):/g)].map(m => m[1]);
  return [...calls.matchAll(/(\w+): '(\w+)'/g)].map(([, way, name]) => { const line = srcOf('talk/talk.js').split('\n').find(l => l.includes(`t.way.calls.${way}, {`)); return [name, [...names(line), ...(line.includes('...t.way.to(t)') ? names(to) : [])], file]; }); };
// Every question the site asks is one the database answers, with the names it expects. Returns which ones were asked.
function asksFit(sql, own, asks) {
  const has = new Map([...sql.matchAll(/create or replace function public\.(\w+)\(([^)]*)\)/g)].map(m => [m[1], new Set([...m[2].matchAll(/(?:^|, )(\w+) /g)].map(x => x[1]))]));
  for (const f of ['app/', 'talk/', 'studio/', 'syndicate/'].flatMap(d => scriptFiles(d))) for (const [, name, args = ''] of readFileSync(path.join(ROOT_DIR, f), 'utf8').matchAll(/\b(?:rpc|act)\('(\w+)'(?:, \{([^;]*?)\})?[),]/g)) if (own.test(name)) asks.push([name, [...args.matchAll(/\b(p_\w+):/g)].map(m => m[1]), f]);
  for (const [name, args, f] of asks) { assert.ok(has.has(name), `${f} asks ${name}`); for (const a of args) assert.ok(has.get(name).has(a), `${name}(${a}) in ${f}`); }
  return asks.map(a => a[0]);
}
const chatOf = (u, name, id, at, text, more = {}) => ({ u, name, new: 0, last: { id, me: false, at: `2026-12-${at}:00+00:00`, text, ...more.last }, ...more, ...(more.last ? { last: { id, me: false, at: `2026-12-${at}:00+00:00`, text, ...more.last } } : {}) });

const askOf = (u, name, hours, more = {}) => ({ u, name, public: Boolean(name), pro: false, back: false, at: new Date(Date.parse('2026-12-24T12:00:00Z') - hours * 36e5).toISOString(), ...more });
test('Follow requests: on top of the Inbox, counted once each, answered there, and nothing before their database part', async () => {
  const at = async (asks, more = {}) => { const p = activityPage({ asks, ...more }); await p.open(); p.state.activeTab = 'inbox'; await p.window.folioAsks.load(); await p.wait(); p.renderInbox(); return p; }, box = (p) => p.html('notif-asks');
  const old = await at(null); assert.deepEqual([box(old), old.window.folioAsks.ready(), old.window.folioAsks.on(), old.unread().inbox], ['', false, false, 0]); for (let i = 0; i < 3; i++) await old.window.folioAsks.load(true); assert.equal(old.asked.filter(x => x === 'my_follow_requests').length, 1);
  const out = await at({ approve: true, waiting: [askOf('lee', 'Lee', 1)], asked: [], yes: [] }, { user: null }); assert.ok(!out.asked.includes('my_follow_requests') && !box(out), 'a visitor asks nothing');

  const asks = { approve: true, waiting: [askOf('lee', 'Lee <i>M</i>', 2), askOf('hollis', null, 7), askOf('wren', 'Wren', 30, { back: true }), askOf('ardo', 'Ardo', 50)], asked: [askOf('theo', 'Theo', 3)], yes: [askOf('juniper', 'Juniper', 4)] }, p = await at(asks), A = p.window.folioAsks;
  assert.match(plain(box(p)), /^4 people want to follow you .*Lee &lt;i&gt;M&lt;\/i&gt; wants to follow you 2h .*Approve Follow back Decline .*@hollis wants to follow you .*Their profile is private\. Approve Decline .*Wren wants to follow you back .*Approve Decline See all 4$/); assert.ok(!box(p).includes('<i>M'));
  // They come before everything else and count by person. Whoever said yes is one line in the list below.
  assert.equal(p.unread().inbox, 5); assert.match(plain(p.html('notif-list')), /Juniper said yes .*You follow them now/); assert.match(p.html('notif-list'), /data-alert-open="yes-juniper-2026-12-24"/); assert.match(plain(p.html('notif-bar')), /^All Unread 5 /);
  assert.deepEqual([A.asked('theo'), A.asked('lee'), A.waits('lee'), A.on(), A.mine().length], [true, false, true, true, 1]);
  await A.answer('lee', 'yes'); assert.deepEqual(p.moves.at(-1), ['answer_follow', { p_name: 'lee', p_answer: 'yes' }]); assert.ok(!/Lee/.test(box(p))); assert.equal(p.toasts.at(-1).msg, 'Lee <i>M</i> follows you now.'); assert.ok(p.state.readAlerts.has('fol-lee'), 'not news a second time');
  await A.answer('hollis', 'no'); assert.match(p.toasts.at(-1).msg, /^Declined\. @hollis isn’t told\.$/); assert.ok(!/hollis/.test(box(p))); p.toasts.at(-1).run(); await p.wait(); assert.match(box(p), /hollis/, 'undo'); assert.equal(p.unread().inbox, 4);
  // Read isn't answered: "Mark all read" leaves them there, and in Messages they don't show.
  const ids = A.fresh(); assert.deepEqual(ids, ['ask-hollis-2026-12-24', 'ask-wren-2026-12-23', 'ask-ardo-2026-12-22']); p.setAlertsRead(ids, true); p.renderInbox(); assert.equal(A.fresh().length, 0); assert.match(plain(box(p)), /^3 people want to follow you/); p.alertInbox.view = 'unread'; p.renderInbox(); assert.equal(box(p), '');
  p.alertInbox.view = 'messages'; p.renderInbox(); assert.equal(box(p), ''); p.alertInbox.view = 'all';
  // Taken back meanwhile: said so, and the list is read again.
  asks.waiting = []; asks.was = null; await A.answer('wren', 'yes'); await p.wait(); assert.equal(p.toasts.at(-1).msg, 'They took their request back.'); assert.equal(box(p), '');
  // Someone else logs in on this device: nothing of the first one stays.
  p.accountPlan.user = { id: 'other', created_at: '2026-01-01T00:00:00Z' }; asks.yes = []; const going = A.load(); assert.deepEqual([A.ready(), A.mine()], [false, []], 'at once'); await going;
});

test('Approving followers: the window says what changes, what’s public goes along only when it’s ticked, and going back says who gets in', async () => {
  const page = ({ perf = 'everyone', holdings = 'everyone', trades = 'everyone', isPublic = true, followers = 2, asks = {}, tick = null, sure = true, pace = '' } = {}) => { const sent = [], asked = [], said = []; let onInput = null;
    const env = { state: { readAlerts: new Set(), activeTab: 'profile' }, accountPlan: { user: { id: 'me' }, isPublic, username: 'me' }, memberView: { name: 'me', status: 'ready' }, following: { followers }, showcase: { uid: 'me', row: { enabled: true } }, commentPrefs: { uid: 'me', audience: trades }, boardPref: {}, followPop: { buttons() {} }, StorageEngine: { save() {} },
      showcaseSettings: () => ({ perf: perf !== 'nobody', perfFor: perf, holdings: holdings === 'nobody' ? 'none' : 'all', holdingsFor: holdings, activity: trades !== 'nobody' }), reportPace: () => pace, fmtCount: String, escapeHtml: String, document: { hidden: false, addEventListener: (k, f) => { if (k === 'input') onInput = f; }, removeEventListener: (k) => { if (k === 'input') onInput = null; } },
      ...Object.fromEntries(['noticesChanged', 'renderProfileIdentity', 'renderFollowing', 'loadFollowers', 'markAlertRead', 'renderMember', 'renderInbox', 'keepFocus', 'followMember', 'rowHtml', 'pics'].map(k => [k, () => {}])), ...Object.fromEntries(['loadFollowing', 'refreshShowcase', 'loadCommentPrefs', 'loadBoardPref', 'loadAccountPlan'].map(k => [k, async () => { said.push(k); }])),
      supabaseClient: { rpc: async (n, x) => { if (n !== 'my_follow_requests') sent.push([n, x]); return { data: { approve: x ? x.p_on : false, waiting: [], asked: [], yes: [], ...(x ? {} : asks) } }; } } };
    const window = { folioFollowers: { load() {} }, showToast: (m) => said.push(m), folioAsk: async (o) => { asked.push(o); if (tick !== null) onInput({ target: { name: 'fa-keep', checked: tick } }); return sure; } };
    new Function('window', ...Object.keys(env), `${cut('app/02-helpers.js', 'andMore')}\n${srcOf('app/21c-follow-asks.js')}`)(window, ...Object.values(env)); return { A: window.folioAsks, sent, asked, said, going: () => said.push('going'), listens: () => Boolean(onInput), env }; };
  const on = async (o) => { const p = page(o); await p.A.load(); await p.A.approve(p.going); return p; }, body = (p) => plain(p.asked[0].body);
  let p = await on(); assert.match(body(p), /Following someone back counts as a yes\. The 2 people who follow you stay\. .*still show to everyone\. Keep my returns, holdings and trades for followers Everyone sees them today\. Your returns leave the Arena and the Returns board\.$/);
  assert.deepEqual(p.sent, [['set_follow_approval', { p_on: true, p_keep: true, p_public: false }]]); assert.ok(p.A.on() && !p.listens()); assert.deepEqual(p.said, ['going', 'refreshShowcase', 'loadCommentPrefs', 'loadBoardPref', 'You approve your followers now. Requests come to your Inbox.'], 'what the database moved is read again before anything else is saved'); assert.equal(p.env.memberView.status, 'stale');
  p = await on({ tick: false }); assert.deepEqual(p.sent[0][1], { p_on: true, p_keep: false, p_public: false }); assert.ok(!p.said.includes('refreshShowcase'));
  p = await on({ sure: false }); assert.deepEqual([p.sent, p.said, p.listens()], [[], [], false], 'nothing happens when they change their mind');
  p = await on({ perf: 'followers', holdings: 'nobody', trades: 'followers', followers: 0 }); assert.doesNotMatch(body(p), /Keep my|who follow/); assert.equal(p.sent[0][1].p_keep, false);
  p = await on({ perf: 'followers', trades: 'pro', pace: 'quarter', followers: 1 }); assert.match(body(p), /The person who follows you stays\. .*Keep my holdings for followers Everyone sees them today\. Your dated reports are hidden/);
  p = await on({ isPublic: false }); assert.match(body(p), /Your profile is visible again: .*Otherwise everyone sees them\./); assert.equal(p.sent[0][1].p_public, true); assert.ok(p.said.includes('loadAccountPlan'));
  const off = async (o) => { const p = page({ ...o, asks: { approve: true, ...o?.asks } }); await p.A.load(); await p.A.letAnyone(p.going); return p; };
  p = await off({ perf: 'followers', asks: { waiting: [askOf('lee', 'Lee', 1), askOf('bea', 'Bea', 2)] } }); assert.match(body(p), /The 2 people who are waiting follow you right away\. What you keep for followers stays that way, so anyone who follows you sees it\./); assert.deepEqual(p.sent, [['set_follow_approval', { p_on: false, p_keep: false, p_public: false }]]); assert.ok(!p.A.on());
  p = await off(); assert.equal(body(p), 'People won’t have to ask anymore.');
});

test('Messages: before their database part is there, Folio looks as it did and asks only once', async () => {
  const p = activityPage({ stored: { folio_messages: '2' }, alerts: [alertOf(6, 'cmt-5-88', null, { source: 'comment', title: 'Juniper replied to you' })], posts: true }); await p.open();
  p.state.activeTab = 'inbox'; p.DM.load(); assert.ok(p.DM.on(), 'what this device remembers, until the database answers'); await p.wait();
  assert.deepEqual([p.DM.on(), p.store.folio_messages, p.DM.chats(), p.DM.fresh()], [false, undefined, [], 0]); p.renderInbox(); assert.match(plain(p.html('notif-bar')), /^All Unread 1 /); assert.ok(!plain(p.html('notif-bar')).includes('Messages')); assert.equal(p.html('talk'), '');
  for (let i = 0; i < 3; i++) { p.DM.load(true); await p.wait(); } assert.equal(p.asked.filter(x => x === 'dm_list').length, 1);
  // A link to a conversation opens the Inbox.
  p.moves.length = 0; p.DM.route('sorrel'); assert.deepEqual(p.moves, [['inbox', { push: false, talk: '', view: '' }]]);
  // Signed out: nothing is asked, and nothing shows.
  const out = activityPage({ user: null, dm: {} }); await out.open(); out.DM.load(true); await out.wait(); out.state.activeTab = 'inbox'; out.renderInbox(); assert.ok(!out.asked.includes('dm_list') && !out.DM.on()); assert.match(out.html('notif-list'), /\[Your inbox comes with an account\]/);
});

test('Messages: in the Inbox by time, each conversation counts once, and “Mark all read” can be undone', async () => {
  const dm = { chats: [chatOf('sorrel', 'Sorrel <i>F</i>', 90, '24T11:00', '<img src=x onerror=alert(1)> hi', { new: 3 }), chatOf('hollis', null, 80, '22T09:00', '', { new: 1, last: { share: { k: 'trade', t: 'KO', s: 'sell', d: '2026-12-01' } } }), chatOf('juniper', 'Juniper Lake', 70, '20T09:00', 'See you', { last: { me: true } })] };
  const p = activityPage({ dm, posts: true, alerts: [alertOf(6, 'cmt-5-88', null, { source: 'comment', title: 'Theo replied to you' })] }); await p.open(); p.state.activeTab = 'inbox'; await p.DM.load(); p.renderInbox();
  const list = () => [...p.html('notif-list').matchAll(/data-(?:talk|alert-open)="([^"]+)"/g)].map(m => m[1]);
  assert.deepEqual(list(), ['sorrel', 'ci-6', 'hollis', 'juniper']); assert.equal(p.unread().inbox, 3, 'two conversations and a reply, not five'); assert.match(plain(p.html('notif-bar')), /^All Unread 3 Messages /); assert.equal(p.store.folio_messages, '2');
  const html = p.html('notif-list'); assert.ok(!html.includes('<img src=x') && !html.includes('<i>F')); assert.match(plain(html), /@hollis .*Shared a trade: sold KO .*Juniper Lake .*You: See you/);
  p.alertInbox.view = 'unread'; p.renderInbox(); assert.deepEqual(list(), ['sorrel', 'ci-6', 'hollis']); p.talk('juniper'); p.renderInbox(); assert.ok(list().includes('juniper'), 'the open one stays in the list'); p.talk('');
  p.alertInbox.view = 'messages'; p.renderInbox(); assert.deepEqual(list(), ['sorrel', 'hollis', 'juniper']); assert.match(plain(p.html('notif-list')), /New message Only people who follow each other can message\. You can block or report anyone\./);
  // Marked as read here at once. The database hears about it when there's no way back any more.
  let undo = p.DM.seeAll(); assert.equal(p.DM.fresh(), 0); await p.DM.load(true); assert.equal(p.DM.fresh(), 0, 'asking again meanwhile brings nothing back'); undo(); assert.equal(p.DM.fresh(), 2); await p.later(); assert.deepEqual(p.moves.filter(m => m[0] === 'dm_seen'), []);
  p.DM.seeAll(); dm.chats.unshift(chatOf('theo', 'Theo', 99, '24T11:30', 'New', { new: 1 })); await p.DM.load(true); assert.equal(p.DM.fresh(), 1, 'what came in after it stays new'); await p.later(); assert.deepEqual(p.moves.filter(m => m[0] === 'dm_seen'), [['dm_seen', { p_upto: 90 }]]);
  // Someone else logs in on the same device, then logs out.
  p.accountPlan.user = { id: 'other', created_at: '2026-01-01T00:00:00Z' }; dm.chats = []; const loading = p.DM.load(); assert.deepEqual(p.DM.chats(), [], 'at once, not when their own have arrived'); await loading; assert.deepEqual([p.store.folio_messages, p.alertInbox.view], ['1', 'all']); p.alertInbox.view = 'messages'; p.renderInbox(); assert.match(p.html('notif-list'), /\[No messages yet\]/);
  dm.chats = [chatOf('theo', 'Theo', 99, '24T11:30', 'For your eyes only')]; await p.DM.load(true); p.renderInbox(); assert.match(p.html('notif-list'), /For your eyes only/); p.state.activeTab = 'home';
  p.accountPlan.user = null; p.DM.load(); assert.deepEqual([p.DM.on(), p.store.folio_messages], [false, undefined]); assert.deepEqual([p.html('notif-list'), p.html('talk')], ['', ''], 'nothing of theirs stays in the page, not even hidden');
  // A list that doesn't load says so, and only under Messages.
  const q = activityPage({ dm: { down: true }, stored: { folio_messages: '1' } }); await q.open(); q.state.activeTab = 'inbox'; q.alertInbox.view = 'messages'; await q.DM.load(true); q.renderInbox(); assert.match(plain(q.html('notif-list')), /Your messages didn’t load\. Check your connection\. Try again/);
});

test('Messages: every reason the database gives has words and a way on, and no address or visit record names the other person', async () => {
  const sql = DM_SQL(), kinds = new Set([...sql.slice(sql.indexOf('function public.dm_ready'), sql.indexOf('revoke execute on function public.is_blocked')).matchAll(/then '(\w+)'/g)].map(m => m[1]).filter(k => k !== 'ok')), p = activityPage({ dm: {} }); await p.open();
  assert.deepEqual([...kinds].sort(), [...Function(`${lines('talk/talk.js', 'const TALK_GATES =')} return TALK_GATES;`)()].sort());
  for (const k of kinds) { const says = plain(p.DM.gateHtml(k, 'sorrel', 'Sorrel')); assert.match(says, /^[A-Z].*\.( [A-Z][\w ]+)?$/, k); assert.ok(!p.DM.gateHtml(k, 'sorrel', '<i>x').includes('<i>'), k); }
  assert.equal(p.DM.gateHtml('ok'), '');
  p.talk('sorrel'); assert.deepEqual([p.routeFor('inbox'), p.visitPath('inbox'), p.titleOf('inbox')], ['#/messages/sorrel', '/messages', 'Messages · Folio']); p.talk(''); p.alertInbox.view = 'messages'; assert.deepEqual([p.routeFor('inbox'), p.visitPath('inbox')], ['#/messages', '/messages']); p.alertInbox.view = 'all'; assert.equal(p.routeFor('inbox'), '#/inbox');
  for (const [at, talk] of [['Sorrel', 'sorrel'], ['%3Cb%3E', ''], ['%', ''], ['a', ''], [undefined, '']]) { p.moves.length = 0; p.DM.route(at); assert.deepEqual(p.moves, [['inbox', { push: false, talk, view: talk ? '' : 'messages' }]], String(at)); }
  assert.ok(asksFit(sql, /^(dm|admin_dm|member_block|stocks_shown)/, talkAsks('talk/talk.js')).length >= 14);
  const asks = [...srcOf('talk/windows.js').matchAll(/opt\('(\w+)'/g)].map(m => m[1]); assert.deepEqual(asks, ['spam', 'abuse', 'scam', 'other']); for (const k of asks) assert.ok(sql.includes(`'${k}'`), k);
});

// An open conversation (src/talk/talk.js) without its drawing: what it keeps, sends and says.
// finish: what opening it waits for, when it's one they have just deleted.
function talkPage(send, own = ['KO'], finish = () => null) {
  const src = srcOf('talk/talk.js'), sent = [], said = [], page = { talkWith: 'sorrel', state: { activeTab: 'inbox' }, escapeHtml: (x) => String(x ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]), richText: (x) => String(x).replace(/</g, '&lt;'), lineIcon: () => '', avatarImg: () => '[foo]', nearDay: (d) => `on ${d}`, andMore: (l) => l.join(' and '),
    computePortfolio: () => ({ openHoldings: own.map(ticker => ({ ticker })) }), getMeta: (t) => ({ name: t === 'KO' ? 'The Coca-Cola Company' : t }), bioLinkProblem: (t) => /bit\.ly/.test(t) ? 'Bios can’t have short links.' : '', setTimeout: () => 0, clearTimeout() {}, document: { hidden: false, addEventListener() {} },
    window: { matchMedia: () => ({ matches: true }), folioDM: { finish, chats: () => [], bothOwn: () => ['KO'], said: (...a) => said.push(a), seen() {}, why: () => 'That didn’t work.', rpc: async (name, x) => { sent.push([name, x]); return send(name, x, sent.length); } } } };
  const T = new Function(...Object.keys(page), `${src.slice(0, src.indexOf('// ---- Drawing it ----'))}\nlet drawn = 0; const drawTalk = () => { drawn++; }, talkAtEnd = () => true, talkSay = () => {}; return { talkOf, takeTalk, askTalk, sendTalk, flyTalk, talkTime, talkRowsHtml, talkIntro, talkExtra, TALK_CAREFUL };`)(...Object.values(page));
  return { ...T, sent, said, t: T.talkOf('sorrel') };
}
const msg = (id, me, text, at = '2026-12-24T10:00:00Z', more = {}) => ({ id, me, text, at, ...more });
test('A conversation: what’s sent arrives once and in order, and words that are refused come back', async () => {
  let down = true, answers = 100; const p = talkPage((name, x) => down ? { error: { message: 'Failed to fetch' } } : x.p_body === 'spam' ? { error: { code: 'P0001', message: 'slow', hint: 'That’s a lot at once. Give it a minute.' } } : x.p_body === 'more' ? { error: { code: 'P0001', message: 'wait', hint: '…' } } : { data: { name: 'Sorrel Finch', gate: 'ok', rows: [msg(++answers, true, x.p_body)], more: false } }), { t } = p;
  const write = async (text, share = null) => { t.draft = text; t.share = share; p.sendTalk(t); for (let i = 0; i < 20; i++) await Promise.resolve(); };
  await write('  '); await write('see bit.ly/x'); assert.deepEqual([p.sent.length, t.say, t.draft], [0, 'Messages can’t have short links.', 'see bit.ly/x']);
  await write('one'); assert.deepEqual([t.draft, t.sending.map(m => m.state)], ['', ['failed']]); assert.match(plain(p.talkRowsHtml(t)), /one/, 'also as the first one, with nothing above it'); down = false; await write('two', { k: 'stock', t: 'KO' });
  assert.deepEqual(t.rows.map(r => r.text), ['two']); assert.deepEqual(t.sending.map(m => m.text), ['one']); t.sending[0].state = 'going'; await p.flyTalk(t);
  const [first, second, again] = p.sent.map(x => x[1]); assert.equal(first.p_key, again.p_key, 'the same message keeps its key, so the database takes it once'); assert.notEqual(first.p_key, second.p_key); assert.match(first.p_key, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/); assert.deepEqual([second.p_share, again.p_after], [{ k: 'stock', t: 'KO' }, 101]);
  assert.deepEqual([t.sending, t.rows.map(r => r.text)], [[], ['two', 'one']]); assert.deepEqual(p.said.at(-1), ['sorrel', 'Sorrel Finch', { id: 102, me: true, at: '2026-12-24T10:00:00Z', text: 'one', share: undefined, gone: undefined }]);
  await write('spam'); assert.deepEqual([t.draft, t.say, t.gate, t.sending], ['spam', 'That’s a lot at once. Give it a minute.', 'ok', []]); await write('more'); assert.deepEqual([t.draft, t.say, t.gate], ['more', '', 'wait'], 'what they can do about it takes the field’s place');
});

test('A conversation: what it shows, when it was, and a reminder where scams start', async () => {
  const p = talkPage(async (name, x) => x.p_before ? { data: { name: 'Sorrel Finch', gate: 'ok', more: false, rows: [msg(1, false, 'first', '2026-12-01T10:00:00Z')] } } : { data: { name: 'Sorrel <Finch>', gate: 'ok', more: true, rows: [msg(5, false, '<b>hi</b>'), msg(6, true, '', '2026-12-24T10:01:00Z', { share: { k: 'trade', t: 'KO', s: 'sell', d: '2026-12-01' } }), msg(7, false, '', '2026-12-24T10:02:00Z', { share: { k: 'stock', t: 'KO' } })] } }), { t } = p;
  await p.askTalk(t); assert.deepEqual([t.status, t.more, t.rows.length], ['ready', true, 3]); await p.askTalk(t, true); assert.deepEqual([t.more, t.rows.map(r => r.id), p.sent[1][1].p_before], [false, [1, 5, 6, 7], 5]);
  p.takeTalk(t, { name: 'Sorrel <Finch>', gate: 'ok', rows: [], gone: [6] }); const html = p.talkRowsHtml(t), says = plain(html); assert.ok(!html.includes('<b>hi') && !html.includes('<Finch>'));
  assert.match(says, /You: Message deleted/); assert.match(says, /KO The Coca-Cola Company · You own it too\./); assert.equal((html.match(/tk-time/g) || []).length, 2, 'a time where a new stretch starts'); assert.match(plain(p.talkIntro(t)), /You follow each other\. You both own KO\. .*Never send money to someone you only know online\./);
  for (const x of ['Hey! Add me on WhatsApp, I have a group', 'join my telegram', 'text me on Signal', 't.me/coolpicks', 'send me $50 and I’ll', 'can you wire us the money', 'Guaranteed returns every week', 'double your money', 'what is your login code', 'give me your seed phrase', 'you can invest with us']) assert.ok(p.TALK_CAREFUL.test(x), x);
  for (const x of ['I sold PayPal in October', 'The buy signal was wrong', 'Meta owns WhatsApp, so I kept it', 'They return money to shareholders', 'Did you invest more after the report?', 'I doubled my position', 'Cash App is why I own Block', 'send me your list of stocks', 'no returns are guaranteed']) assert.ok(!p.TALK_CAREFUL.test(x), x);
  const ago = (d, h = 14) => { const x = new Date(); x.setDate(x.getDate() - d); x.setHours(h, 5, 0, 0); return x.toISOString(); }; assert.equal(p.talkTime(ago(0, 0)), '12:05 AM'); assert.equal(p.talkTime(ago(1)), 'Yesterday, 2:05 PM'); assert.match(p.talkTime(ago(3)), /^[A-Z][a-z]+day, 2:05 PM$/); assert.match(p.talkTime(ago(20)), /^[A-Z][a-z]{2} \d+(, \d{4})?, 2:05 PM$/);
});

test('A conversation they have just deleted: nothing is asked or sent in it until the old one is gone', async () => {
  let gone; const old = new Promise(done => { gone = done; }), tick = async () => { for (let i = 0; i < 30; i++) await Promise.resolve(); }, p = talkPage(async (name) => ({ data: { name: 'Sorrel Finch', gate: 'ok', rows: name === 'dm_open' ? [] : [msg(9, true, 'Hi again')] } }), ['KO'], () => old), t = p.t;
  p.askTalk(t); t.draft = 'Hi again'; p.sendTalk(t); await tick(); assert.deepEqual([p.sent.length, t.sending.map(m => m.state)], [0, ['going']]);
  gone(); await tick(); assert.deepEqual(p.sent.map(x => x[0]), ['dm_open', 'dm_send']); assert.deepEqual([t.sending, t.rows.map(r => r.text)], [[], ['Hi again']]);
});

test('Inbox: deleted conversations have one Undo, wait for it, and nobody deletes what they haven’t seen', async () => {
  const chats = () => [chatOf('sorrel', 'Sorrel', 90, '24T11:00', 'Hi', { new: 1 }), chatOf('hollis', 'Hollis', 80, '22T09:00', 'Ok'), chatOf('juniper', 'Juniper', 70, '20T09:00', 'See you')], dm = { chats: chats() }, all = ['@sorrel', 'ci-6', '@hollis', '@juniper'];
  const p = activityPage({ dm, posts: true, alerts: [alertOf(6, 'cmt-5-88', null, { source: 'comment', title: 'Theo replied to you' })] }); await p.open(); p.state.activeTab = 'inbox'; await p.DM.load(true);
  const list = (q = p) => { q.renderInbox(); return [...q.html('notif-list').matchAll(/data-alert-row="([^"]+)"/g)].map(m => m[1]); }, forgot = (q = p) => q.moves.filter(m => m[0] === 'dm_forget').map(m => m[1].p_name), kept = (q = p) => JSON.parse(q.store.folio_conversations || 'null');
  assert.deepEqual(list(), all); for (const k of ['@sorrel', 'ci-6', '@hollis']) p.window.removeAlerts([k]);
  assert.deepEqual([list(), p.unread().inbox], [['@juniper'], 0]); assert.deepEqual(p.toasts.slice(-3).map(t => t.msg), ['Conversation deleted for you.', '2 deleted.', '3 deleted.']);
  p.toasts.at(-1).run(); assert.deepEqual([list(), p.unread().inbox, kept(), p.state.dismissedAlerts], [all, 2, null, {}]); await p.later(); assert.deepEqual([forgot(), p.alerts.length], [[], 1], 'the database heard nothing');
  // Sorrel writes while the Undo is there: that conversation is back, and only the other one goes.
  p.window.removeAlerts(['@sorrel', '@hollis']); dm.chats[0] = chatOf('sorrel', 'Sorrel', 95, '24T11:59', 'One more thing', { new: 1 }); await p.DM.load(true); assert.deepEqual([list(), forgot()], [['@sorrel', 'ci-6', '@juniper'], []]);
  await p.later(); assert.deepEqual([list(), forgot()], [['@sorrel', 'ci-6', '@juniper'], ['hollis']]); assert.deepEqual(kept().gone, [['hollis', 80]], 'remembered until the list comes without it'); dm.chats.splice(1, 1); await p.DM.load(true); assert.equal(kept(), null);
  // Opening one right after deleting it: the old one goes first, once. Any other has nothing to wait for.
  p.window.removeAlerts(['@juniper']); const first = p.DM.finish('juniper'); assert.equal(p.DM.finish('juniper'), first); await first; assert.deepEqual([forgot(), p.DM.finish('sorrel')], [['hollis', 'juniper'], null]);
  // Folio was closed before the Undo was over: done on the next visit, by the same member only.
  for (const [who, went, isNew] of [['me', ['juniper'], 2], ['other', [], 1]]) {
    const q = activityPage({ dm: { chats: chats() }, stored: { folio_messages: '2', folio_conversations: JSON.stringify({ who, gone: [['juniper', 70]], unread: ['hollis'] }) } }); await q.open(); q.state.activeTab = 'inbox'; await q.DM.load(true);
    assert.deepEqual([forgot(q), q.DM.fresh(), list(q).includes('@juniper')], [went, isNew, !went.length], who);
  }
});

test('Inbox: a conversation can be marked read or unread, and stays that way', async () => {
  const dm = { chats: [chatOf('sorrel', 'Sorrel', 90, '24T11:00', 'Hi', { new: 2 }), chatOf('hollis', 'Hollis', 80, '22T09:00', 'Ok')] }, p = activityPage({ dm }); await p.open(); p.state.activeTab = 'inbox'; await p.DM.load(true); assert.equal(p.DM.fresh(), 1);
  const undo = p.setAlertsRead(['@sorrel'], true); assert.equal(p.DM.fresh(), 0); assert.deepEqual(p.moves.filter(m => m[0] === 'dm_open'), [['dm_open', { p_name: 'sorrel', p_after: 89 }]]); dm.chats[0].new = 0;
  undo(); assert.equal(p.DM.fresh(), 1); await p.DM.load(true); assert.equal(p.DM.fresh(), 1, 'though the database knows it has been read');
  p.setAlertsRead(['@hollis'], false); await p.DM.load(true); assert.equal(p.DM.fresh(), 2); p.DM.seen('hollis'); await p.DM.load(true); assert.equal(p.DM.fresh(), 1, 'opening it ends that');
  p.DM.seeAll(); await p.DM.load(true); assert.deepEqual([p.DM.fresh(), p.store.folio_conversations], [0, undefined]);
});

// Swiping a row (src/app/30b-swipe.js) with a list of two rows around it, and no gliding.
function swipePage({ off = () => false } = {}) {
  const on = {}, hears = (where) => ({ addEventListener: (type, f) => { on[`${where} ${type}`] = f; } }), did = [], timers = []; let now = 1e6;
  const rowOf = (name) => { const row = { name, offsetWidth: 390, offsetHeight: 80, isConnected: true, style: {}, button: null, classList: { add() {}, remove() {} }, querySelector: () => row.button, getBoundingClientRect() {}, removeAttribute() { row.style = {}; }, closest: (s) => s === '.sw' ? null : row, get lastElementChild() { return row.button; },
    insertAdjacentHTML(_, html) { const b = row.button = { html, firstChild: { style: {} }, style: {}, matches: (s) => html.includes(s.slice(1)), remove() { if (row.button === b) row.button = null; }, closest: (s) => s === '.sw' ? b : row }; } }; return row; };
  const a = rowOf('a'), b = rowOf('b'), list = { ...hears('list'), contains: (x) => [a, b, a.button, b.button].includes(x), querySelectorAll: () => [a, b] };
  const S = new Function('document', 'window', 'Date', 'setTimeout', 'clearTimeout', `${srcOf('app/30b-swipe.js')} return swipeRows;`)(hears('doc'), { ...hears('win'), matchMedia: () => ({ matches: true }) }, { now: () => now }, (f, ms) => timers.push({ f, at: now + (ms || 0) }), (n) => { if (timers[n - 1]) timers[n - 1].f = null; })(list, {
    rows: 'li', nameOf: (r) => r.name, off, held: (r) => did.push(`held ${r.name}`), offers: (r) => ({ left: { label: 'Delete', icon: '', cls: 'is-delete', leaves: true, run: () => did.push(`delete ${r.name}`) }, right: r === a ? { label: 'Read', icon: '', cls: 'is-mark', leaves: false, run: () => did.push(`read ${r.name}`) } : null }) });
  const tick = async () => { for (let i = 0; i < 9; i++) await Promise.resolve(); }, pass = (ms) => { now += ms; timers.forEach(t => { if (t.f && t.at <= now) { const f = t.f; t.f = null; f(); } }); }, at = (r) => Number(r.style.transform?.match(/-?[\d.]+/)?.[0] || 0);
  const say = (type, target, x, y, kind = 'touch') => on[`doc ${type}`]({ type, target, clientX: x, clientY: y, pointerId: 1, pointerType: kind, isPrimary: true, timeStamp: now });
  // Whether a click that follows gets through to the page.
  const click = (target) => { let through = true; on['win click']({ target, detail: 1, preventDefault() {}, stopPropagation() { through = false; } }); return through; };
  const drag = async (r, dx, { dy = 0, from = 200, ms = 100, kind, end = 'pointerup' } = {}) => { say('pointerdown', r, from, 300, kind); for (let i = 1; i <= 5; i++) { pass(ms); say('pointermove', r, from + dx * i / 5, 300 + dy * i / 5, kind); } if (end) say(end, r, from + dx, 300 + dy, kind); await tick(); };
  return { a, b, S, did, pass, at, say, click, drag, tap: async (x) => { say('pointerdown', x, 200, 300); pass(40); say('pointerup', x, 200, 300); const through = click(x); await tick(); return through; } };
}
test('Inbox: a short swipe leaves a button open, a long one presses it, and nothing else a finger does counts as one', async () => {
  let p = swipePage(); await p.drag(p.a, -110); assert.deepEqual([p.at(p.a), p.did], [-84, []]); assert.match(p.a.button.html, /is-after is-delete.*Delete/); assert.equal(p.click(p.a), false, 'the click at its end isn’t for the row');
  p.pass(900); assert.equal(await p.tap(p.b), false, 'a press elsewhere only closes it'); assert.deepEqual([p.at(p.a), p.a.button, p.did], [0, null, []]); p.pass(900); assert.equal(await p.tap(p.b), true, 'the next one counts');
  await p.drag(p.a, 110); assert.deepEqual([p.at(p.a), p.did], [84, []]); p.pass(900); await p.tap(p.a.button); assert.deepEqual([p.at(p.a), p.did], [0, ['read a']]);
  p = swipePage(); await p.drag(p.a, -300); assert.deepEqual(p.did, ['delete a']); await p.drag(p.b, -30); assert.deepEqual([p.at(p.b), p.did.length], [0, 1], 'too short'); await p.drag(p.b, -50, { ms: 12 }); assert.equal(p.at(p.b), -84, 'short but quick'); await p.drag(p.b, 60); assert.equal(p.at(p.b), 0, 'pushed back');
  for (const [dx, how] of [[20, { dy: 200 }], [-300, { kind: 'mouse' }], [300, { from: 8 }], [-300, { end: 'pointercancel' }]]) { p = swipePage(); await p.drag(p.a, dx, how); assert.deepEqual([p.at(p.a), p.did], [0, []], JSON.stringify(how)); }
  p = swipePage(); await p.drag(p.b, 300); assert.deepEqual([p.at(p.b), p.did], [0, []], 'nothing that way'); p = swipePage({ off: () => true }); await p.drag(p.a, -300); assert.deepEqual(p.did, [], 'not while picking');
  // Holding one. Then the list is drawn anew at once, but never under a finger that swipes.
  p = swipePage(); p.say('pointerdown', p.a, 200, 300); p.pass(600); assert.deepEqual([p.did, p.S.holds(() => {})], [['held a'], false]); p.say('pointerup', p.a, 200, 300); assert.equal(p.click(p.a), false); assert.deepEqual(p.did, ['held a']);
  let drawn = 0; p = swipePage(); await p.drag(p.a, -60, { end: '' }); assert.equal(p.S.holds(() => { drawn++; }), true); p.pass(300); assert.equal(drawn, 0); p.say('pointerup', p.a, 140, 300); p.pass(60); assert.equal(drawn, 1);
});

// ---- Syndicates ----
// The page (src/syndicate), its chat (src/talk/group.js) and what the rest of Folio shows of it (src/app/22j-syndicate.js), without a browser.
// mine: what my_syndicate() answers. here: the address' search part, with an invite on it. answers: what the other questions get.
const MATES = [{ u: 'jordan', name: 'Jordan Lee', role: 'founder', joined: '2026-12-01T10:00:00Z' }, { u: 'wren_k', name: 'Wren <K>', role: 'lead', joined: '2026-12-02T10:00:00Z', pro: true }, { u: 'sorrel', role: 'member', joined: '2026-12-03T10:00:00Z', me: true, own: true }];
const TABLE = { ready: 'ok', stamp: 's1', name: 'Kitchen <b>Table', bio: 'Old friends. <img src=x>', symbol: 'mug', shape: 'shield', color: 'emerald', entry: 'link', code: 'abcdefghjk', made: '2026-12-01T10:00:00Z', room: 5, role: 'member', joined: '2026-12-03T10:00:00Z', share: {}, new: 0, people: MATES };
async function synPage({ mine = null, user = { id: 'me' }, username = 'sorrel', here = '', part = 'chat', answers = {}, own = ['KO'] } = {}) {
  const els = new Map(), asked = [], store = {}, said = [], page = {}; let open = null;
  const box = (id) => els.get(id) || els.set(id, { id, innerHTML: '', dataset: {}, classList: { toggle() {}, contains: () => false }, addEventListener(on, f) { this[`on${on}`] = f; }, querySelectorAll: () => [], querySelector: () => null, setAttribute() {} }).get(id);
  const rpc = async (name, x) => { asked.push([name, x]); return name === 'my_syndicate' ? (mine ? { data: structuredClone(mine) } : { error: { code: 'PGRST202' } }) : name in answers ? answers[name] : { data: null }; };
  Object.assign(page, { escapeHtml: (x) => String(x ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]), lineIcon: () => '', avatarImg: (u) => `[foo ${u}]`, fooPic: () => '', skeletonHtml: () => '[loading]', tickHtml: (t) => `[${t}]`, badgeArt: () => '', BADGES: [{ id: 'first', name: 'First one', earned: 'For a first.' }],
    fmtCount: String, signPct: (n) => `${n < 0 ? '−' : '+'}${Math.abs(n).toFixed(1)}%`, fmtPoints: (n) => `${Math.abs(n)} points`, r1: (n) => Math.round(n * 10) / 10, nearDay: (d) => `[${d}]`, fullMonth: (m) => `[${m}]`, TODAY_STR: '2027-01-05', SHARE_SITE: 'folioanalyzer.com', UNDO_MS: 8000, pics: { icon: () => '' }, capital: (s) => s[0].toUpperCase() + s.slice(1),
    talkPut: (el, html) => { el.innerHTML = html; }, putHtml: (id, html) => Object.assign(box(id), { innerHTML: html }), talkIn() {}, talkAtEnd: () => page.atEnd !== false, talkOwns: (t) => own.includes(t), keepFocus: (f) => f(), rowHtml: (o) => `{${o.title.replace(/<[^>]+>/g, '')}|${o.text}|${o.title.match(/data-[\w-]+="[^"]*"/)[0]}}`, getMeta: () => ({ name: '' }), growBox() {}, hf: {}, hfLoadList() {}, isPro: () => false,
    computePortfolio: () => ({ openHoldings: own.map(ticker => ({ ticker, marketValue: 1 })) }), folioDialog: (label, html) => { open = html; return { querySelector: () => ({ addEventListener() {}, querySelector: () => null, focus() {} }), querySelectorAll: () => [], addEventListener() {}, close() {}, isConnected: true }; }, noteAction() {}, alertInbox: { view: 'all' }, noticesChanged() {}, renderNotifBadge() {}, drawSide() {}, renderMembership() {}, updateAll() {}, planPending: () => false, maybeSignedIn: () => false,
    accountPlan: { user, username }, supabaseClient: { auth: { updateUser: async () => ({}) } }, state: { activeTab: 'syndicate', transactions: [{}] }, visit: { seen: Date.now() }, openedAt: { search: here }, location: { search: here, hash: '', pathname: '/' }, history: { state: null, replaceState: (a, b, to) => { page.now = to; } }, localStorage: { getItem: (k) => store[k] ?? null, setItem: (k, v) => { store[k] = v; }, removeItem: (k) => { delete store[k]; } },
    document: { hidden: false, documentElement: { dataset: {} }, addEventListener() {}, removeEventListener() {}, getElementById: box, querySelector: () => null }, setInterval: () => 0, setTimeout: () => 0, clearTimeout() {}, requestAnimationFrame() {}, matchMedia: () => ({ matches: false }),
    window: { matchMedia: () => ({ matches: false, addEventListener() {} }), addEventListener() {}, scrollTo() {}, switchTab: (...a) => said.push(a), openAuthModal: (m) => said.push(m), showToast: (m) => said.push(m), isExamplePortfolio: () => false, folioDM: { rpc, why: (e) => e?.hint || 'That didn’t work.', gateHtml: (k) => k && k !== 'ok' ? `<p>[gate ${k}]</p>` : '', on: () => true }, folioFriends: { on: (a) => `${a}&friend=palpal22`, coins: () => 100 }, folioTalk: { drop() {}, rest() {}, draw() {} } } });
  const S = new Function(...Object.keys(page), `${cut('app/02-helpers.js', 'andMore')}\n${srcOf('app/22j-syndicate.js')}\n${srcOf('talk/group.js')}\n${['board', 'invite', 'page', 'people', 'settings', 'start', 'watchlist'].map(f => srcOf(`syndicate/${f}.js`)).join('\n')}
    return { part: (p) => { synPart = p; }, draw: renderSyndicate, SYN, GROUP, POOL_WORDS, SYN_DOES, SYN_PARTS, CREST, SYN_PLEDGE, synHead, synPeopleHtml, synBoardHtml, synBoard, synPinsHtml, synJoinHtml, synFields, synLook, synAsked, synIntro, synSettingsHtml, synOfferHtml, alsoOwn };`)(...Object.values(page));
  S.part(part); await S.SYN.load(true); for (let i = 0; i < 30; i++) await Promise.resolve(); asked.length = 0;
  return Object.assign(S, { page, asked, said, store, html: (id) => box(id).innerHTML, dialog: () => open, settle: async () => { for (let i = 0; i < 30; i++) await Promise.resolve(); } });
}
const NO_POOLING = /We never pool money\. Everyone invests on their own, in their own account\./;

test('Syndicates: “We never pool money” is the fine print after every description others read, never a warning, and nobody can write it away', async () => {
  const p = await synPage({ mine: TABLE }), s = p.SYN.get(), peek = { state: 'ok', name: s.name, bio: s.bio, entry: 'link', people: 3, room: 5, by: { u: 'jordan', name: 'Jordan Lee' }, ready: 'ok' }, out = await synPage({ mine: null, user: null, username: null });
  assert.match(p.SYN_PLEDGE, NO_POOLING); const fine = (html) => [...html.matchAll(/<(small|p class="sy-fine[^>]*)>([^<]*)/g)].filter(m => NO_POOLING.test(m[2])).length, loud = /<(b|strong|h\d)\b[^>]*>[^<]*pool money/;
  for (const bio of [s.bio, '', 'x'.repeat(140)]) {
    const look = { name: 'Kitchen', bio, symbol: 'mug', shape: 'tile', color: 'navy' }; s.bio = bio;
    for (const [where, html] of Object.entries({ 'the start of the chat': p.GROUP.intro({ u: '#' }), 'the top of the page on a computer': p.synHead(s, true), 'People on a phone': p.synPeopleHtml(s, false), 'an invite, as a member': p.synJoinHtml({ ...peek, bio }), 'an invite, as a visitor': out.synJoinHtml({ ...peek, bio }), 'under the field it’s written in': p.synFields(look), 'what a syndicate is': p.synIntro() })) {
      assert.equal(fine(html), 1, `once, in fine print: ${where}`); assert.ok(!html.includes('<img') && !html.includes('<b>Table'), where); }
    assert.doesNotMatch(p.synLook(look), /pool money/, 'the preview has the fine print right under it');
    for (const html of [p.synFields(look), p.synLook(look), p.synIntro(), p.synHead(s, true), p.synPeopleHtml(s, false), p.GROUP.intro({ u: '#' })]) assert.doesNotMatch(html, loud);
  }
  // No other way to show one: a description is only ever printed by synAbout(), or while it's being written (the field and the preview over it).
  for (const f of ['app/22j-syndicate.js', 'talk/group.js', ...['board', 'invite', 'page', 'people', 'settings', 'start', 'watchlist'].map(x => `syndicate/${x}.js`)]) assert.deepEqual([...srcOf(f).matchAll(/escapeHtml\([\w.]*\.?bio\b/g)].map(m => m[0]), f === 'syndicate/settings.js' ? ['escapeHtml(v.bio', 'escapeHtml(v.bio'] : f === 'app/22j-syndicate.js' ? ['escapeHtml(bio'] : [], f);
  // It's on what leaves Folio too: the page behind every invite link, and the picture.
  const join = readFileSync(path.join(ROOT_DIR, 'join/index.html'), 'utf8'); for (const tag of ['name="description"', 'property="og:description"']) assert.match(join.split('\n').find(l => l.includes(tag)), /We never pool money: everyone invests on their own, in their own account\./);
  const invite = srcOf('syndicate/invite.js'); assert.match(invite.slice(invite.indexOf('function synPicture')), /text\(SYN_PLEDGE, /);
  // Everyone agrees to the house rules when they start or join one. Starting one links to them in its fine print.
  const start = srcOf('syndicate/start.js'); assert.match(start, /By starting one, you agree to the <button type="button" data-syn="rules"/); assert.match(start, /p_agree: true/); assert.ok(p.SYN_DOES.rules && !/pool money/i.test(start));
  const sql = SYN_SQL(); for (const f of ['syndicate_start', 'syndicate_join']) assert.match(sql.slice(sql.indexOf(`function public.${f}(`)).split('\nend $$')[0], /not coalesce\(p_agree, false\)|p_agree is not true/, f);
});

test('Syndicates: in the chat, words about pooling money bring up the rule, and others don’t', async () => {
  const p = await synPage({ mine: TABLE });
  for (const x of ['let’s pool our money', 'We could pool the cash', 'Should we pool it together?', 'let’s chip in and buy one', 'we can all chip in', 'everyone puts in $50', 'each of us sends me $20', 'we all throw in together', 'open a joint account', 'let’s set up a shared pot', 'I can invest your money', 'I’ll trade for you']) assert.match(p.GROUP.care({ text: x }), NO_POOLING, x);
  for (const x of ['My joint account with my wife is at 4%', 'I bought a pool company, POOL', 'Chips are up again', 'I put $50 into KO', 'They pooled feedback from users', 'Carpool stocks?', 'We all watch the same stock', 'I invest every month', 'everyone is talking about it', 'I share your worry about cash']) assert.equal(p.GROUP.care({ text: x }), '', x);
  assert.equal(p.GROUP.care({}), '');
});

test('Syndicates: what Folio notes in the chat, and who deleted a message', async () => {
  const p = await synPage({ mine: TABLE }), t = { u: '#', own: {}, rows: [{ id: 5, me: true, gone: true }, { id: 6, u: 'wren_k', gone: true }] }, note = (n, more = {}) => p.GROUP.note(t, { id: 9, u: 'wren_k', note: n, ...more }), trade = (x, s = 'buy') => ({ i: 1, t: x, s, d: '2026-12-23' });
  p.GROUP.took(t, { gone_by: { 5: 'jordan' }, own: { KO: ['jordan', 'wren_k'] } }); assert.deepEqual(t.rows.map(m => p.GROUP.goneText(t, m)), ['Deleted by Jordan Lee', 'Message deleted']); t.rows[1].by = 'sorrel'; assert.equal(p.GROUP.goneText(t, t.rows[1]), 'Deleted by you');
  for (const [n, words, more] of [[{ k: 'made' }, 'Wren &lt;K&gt; started the syndicate'], [{ k: 'joined' }, 'You joined', { me: true }], [{ k: 'lead' }, 'You lead the syndicate now', { me: true }]]) assert.equal(plain(note(n, more)), words);
  assert.equal(plain(note({ k: 'trades', list: [trade('KO')] })), '[KO] Wren &lt;K&gt; bought KO [2026-12-23] · You and Jordan Lee own it too.'); assert.match(plain(note({ k: 'trades', list: [trade('O', 'sell'), trade('KO')] })), /^Wren &lt;K&gt; shared 2 trades \[O\] Sold O \[2026-12-23\] \[KO\] Bought KO /);
  // Undone trades disappear, and a badge this page doesn't know isn't drawn. Never how much.
  for (const n of [{ k: 'trades', list: [] }, { k: 'trades' }, { k: 'badges', list: [{ b: 'from later' }] }]) assert.equal(note(n), ''); assert.match(plain(note({ k: 'badges', list: [{ b: 'first', l: 1 }] })), /^Wren &lt;K&gt; earned First one For a first\.$/);
  const sql = SYN_SQL(), made = sql.slice(sql.indexOf('function public.syndicate_trades')).split('\nend $$')[0]; assert.ok(made.length > 200); for (const x of ['shares', 'price', 'amount']) assert.ok(!new RegExp(`jsonb_build_object\\([^)]*${x}`).test(made), x);
});

test('Syndicates: new messages push the oldest ones out, on the page too, and the chat says how many it keeps', async () => {
  const p = await synPage({ mine: TABLE }), t = { u: '#', own: {}, more: true, rows: [1, 2, 3, 4, 5].map(id => ({ id, u: 'wren_k', text: `m${id}` })) }, now = () => [t.rows.map(r => r.id).join(''), t.more], says = () => plain(p.GROUP.intro(t));
  // A database without the limit: nothing goes, and nothing is promised.
  p.GROUP.took(t, {}); assert.deepEqual(now(), ['12345', true]); assert.doesNotMatch(says(), /keeps its newest/); assert.match(says(), /You joined on \[2026-12-03\]\. What was written before that isn’t shown\./);
  // Further up, someone may be reading the ones that just went. Back at the end, they leave the screen. There's nothing earlier to ask for either way.
  p.page.atEnd = false; p.GROUP.took(t, { keep: 100, from: 3 }); assert.deepEqual(now(), ['12345', false]); p.page.atEnd = true; p.GROUP.took(t, { keep: 100, from: 3 }); assert.deepEqual(now(), ['345', false]);
  assert.match(says(), /The chat keeps its newest 100 messages\./); assert.doesNotMatch(says(), /What was written before/, 'that is gone for everyone');
  Object.assign(t, { more: true }); p.GROUP.took(t, { keep: 100, from: 2 }); assert.deepEqual(now(), ['345', true], 'there is an earlier one'); assert.match(says(), /What was written before that isn’t shown\..*keeps its newest 100/);
  t.rows = []; p.GROUP.took(t, { keep: 100 }); assert.deepEqual(now(), ['', true]);
  // The number on the page is the one the database goes by, and only syndicates have one: messages between two people stay.
  const sql = readFileSync(path.join(ROOT_DIR, 'supabase/migrations/20270403000000_chat_limit.sql'), 'utf8'), trim = sql.slice(sql.indexOf('function public.syn_trim(')).split('\nend $$')[0];
  assert.deepEqual([...trim.matchAll(/offset (\d+) limit 1/g)].map(m => Number(m[1]) + 1), [100, 100]); assert.deepEqual([...sql.matchAll(/'keep', (\d+)/g)].map(m => m[1]), ['100']);
  assert.deepEqual([...new Set([...sql.replace(/^ *--.*$/gm, '').matchAll(/delete from (?:public\.)?(\w*messages)\b/g)].map(m => m[1]))], ['syndicate_messages', ...(/delete from (public\.)?dm_messages/.test(SYN_SQL()) ? ['dm_messages'] : [])]);
});

test('Syndicates: every button leads somewhere, and every question is one the database answers', async () => {
  const p = await synPage({ mine: TABLE }), files = [...scriptFiles('syndicate/'), 'src/talk/group.js', 'src/app/22j-syndicate.js'], code = files.map(f => readFileSync(path.join(ROOT_DIR, f), 'utf8')).join('\n'), sql = SYN_SQL(); let n = 0;
  for (const [, act] of code.matchAll(/data-syn="([\w-]+)"/g)) { n++; assert.equal(typeof p.SYN_DOES[act], 'function', `data-syn="${act}"`); } assert.ok(n > 30, `${n} buttons looked at`);
  for (const [, part] of code.matchAll(/data-syn-part="([\w-]+)"/g)) assert.ok(part in p.SYN_PARTS || ['start', 'join'].includes(part), part);
  // This one is only connected where the account windows are, so a visitor's button to sign up has to be one of the page's own.
  assert.ok(!code.includes('data-acct-action'));
  // What's asked, and nothing in the database that nobody asks.
  const asked = new Set(asksFit(sql, /^(my_syndicate|syndicate_|admin_syndicate)/, talkAsks('talk/group.js'))), granted = [...sql.slice(sql.indexOf("foreach f in array array['syndicate_start")).split(']')[0].matchAll(/'(\w+)\(/g)].map(m => m[1]);
  assert.ok(granted.length > 20); assert.deepEqual(granted.filter(f => !asked.has(f)), [], 'nobody uses these');
  // Every reason something can't be done comes with words for it, and the room is the same in the database and on the page.
  const why = [...sql.matchAll(/raise exception '(\w+)'([^;]*);/g)]; assert.ok(why.length > 40); why.forEach(([, k, rest]) => assert.match(rest, /hint = /, k));
  assert.match(sql.slice(sql.indexOf('function public.syn_room(')).split('$$;')[0], /then 50 else 5 end/); assert.match(plain(p.synIntro()), /Free, with room for 5 people\. With Pro there’s room for 50\./);
  for (const ids of Object.values(p.CREST)) for (const id of Object.keys(ids)) assert.match(id, /^[a-z]{2,12}$/);
});

test('Syndicates: who sees which buttons, and a member’s own rights are the ones in the database', async () => {
  const as = async (role, more = {}) => synPage({ mine: { ...TABLE, role, people: MATES.map(m => ({ ...m, role: m.me ? role : m.role })), asks: ['founder', 'lead'].includes(role) ? [{ u: 'hollis', name: 'Hollis <i>', at: '2026-12-20T10:00:00Z' }] : undefined, ...more } });
  for (const role of ['member', 'scout', 'lead']) {
    const p = await as(role), s = p.SYN.get(), people = p.synPeopleHtml(s, false), set = plain(p.synSettingsHtml(s)); assert.ok(!people.includes('<i>"') && !people.includes('Hollis <i>'));
    assert.equal(people.includes('data-syn="let-in"'), role === 'lead'); assert.equal(set.includes('Make a new link'), role === 'lead'); assert.ok(!set.includes('Hand the syndicate over'), 'only the founder can');
    assert.deepEqual([p.GROUP.mayDelete({}, { u: 'wren_k' }), p.GROUP.mayDelete({}, { u: 'jordan' }), p.GROUP.mayDelete({}, { u: 'sorrel', me: true })], [role === 'lead', false, true]);
  }
  const f = await as('founder'); assert.match(plain(f.synSettingsHtml(f.SYN.get())), /Hand the syndicate over/);
  // Full: letting someone in waits for room, and the founder can make some. Nothing else changes.
  const full = { room: 5, people: [...MATES, { u: 'a1', role: 'member', joined: '2026-12-04T10:00:00Z' }, { u: 'a2', role: 'member', joined: '2026-12-04T10:00:00Z' }] }, boss = await as('founder', { ...full, people: full.people.map(m => ({ ...m, role: m.me ? 'founder' : m.role === 'founder' ? 'member' : m.role })) });
  assert.match(plain(boss.synPeopleHtml(boss.SYN.get(), false)), /It’s full\. With Pro there’s room for 50\. Make room with Pro Not now/); assert.ok(!boss.synPeopleHtml(boss.SYN.get(), false).includes('data-syn="let-in"'));
  // A co-lead with Pro can offer to lead once it's full, and not before. Without an offer and without a username yet, the page still draws.
  const lead = async (more) => { const p = await as('lead', { pro: true, asks: undefined, ...more }); return p.synOfferHtml(p.SYN.get()); }; assert.match(plain(await lead({ ...full, people: full.people.map(m => ({ ...m, role: m.me ? 'lead' : m.role })) })), /Room for 50, if you lead You have Pro\. Jordan Lee decides, and stays as a co-lead\. Offer to lead/); assert.equal(await lead({}), '');
  const early = await synPage({ mine: TABLE, username: null }); assert.match(plain(early.synPeopleHtml(early.SYN.get(), true)), /3 of 5 people/);
});

test('Syndicates: the board compares like with like, and says what’s missing', async () => {
  const p = await synPage({ mine: TABLE }), s = p.SYN.get(), show = (q, more = {}) => { p.synBoard.data = { on: true, max_one: 25, off: 0, as_of: '2026-12-31', periods: { Q: q }, ...more }; return p.synBoardHtml(s); };
  const three = show({ rows: [{ u: 'jordan', ret: 8 }, { u: 'sorrel', ret: 3.1 }, { u: 'wren_k', ret: -2 }], avg: 3, bench: 3.1 }), says = plain(three);
  assert.match(says, /Together you’re at \+3\.0%, 0\.1 points behind the S&P 500\./); assert.deepEqual([...three.matchAll(/<li class="(is-\w+)"|data-syn-person="(\w+)"/g)].map(m => m[1] || m[2]), ['jordan', 'is-me', 'sorrel', 'is-spx', 'wren_k'], 'level with the S&P 500 comes before it'); assert.ok(!three.includes('<K>')); assert.match(says, /Past returns don’t predict future ones\./);
  const two = plain(show({ rows: [{ u: 'jordan', ret: 8 }, { u: 'sorrel', ret: 3.1 }], bench: 3.1 }, { off: 1 })); assert.match(two, /Your average shows here once three people share their return\./); assert.match(two, /One person keeps their return private\./); assert.ok(!/Wren/.test(two), 'not who');
  assert.match(plain(show({ rows: [] }, { on: false, off: 3 })), /Nobody shows their return yet\..*Your return isn’t on the board\. Only you decide\. Show mine/);
  for (const [why, words] of [['soon', /after the next market close/], ['new', /since \[2026-12-20\]/], ['broker', /linked brokerage/], ['big', /KO was 61% of your portfolio, on average\. The limit is 25%/], ['risky', /High-risk positions/], ['something new', /doesn’t count for this one/]]) assert.match(plain(show({ rows: [{ u: 'jordan', ret: 8 }], why }, { mine: { since: '2026-12-20', big: 61, big_in: 'KO' } })), words, why);
  assert.ok(!/\$\s?\d/.test(plain(show({ rows: [{ u: 'jordan', ret: 8 }] }))), 'never dollars');
});

test('Syndicates: the row in the Inbox, what’s new, and an invite link that isn’t passed on', async () => {
  const at = async (syn, more = {}) => { const p = activityPage({ dm: {}, syn, ...more }); p.accountPlan.username = 'sorrel'; await p.open(); p.state.activeTab = 'inbox'; await p.DM.load(); await p.window.folioSyndicate.load(true); await p.wait(); p.renderInbox(); return p; }, row = (p) => plain(p.html('notif-syndicate'));
  // Before its database part is there, for a visitor, and for whoever isn't in one.
  assert.equal(row(await at(null)), ''); assert.equal(row(await at({ ready: 'ok' })), 'Start a syndicate Compare notes with friends.'); assert.equal(row(await at({ ready: 'ok' }, { stored: { folio_syndicate_offer: '1' } })), '');
  const last = { id: 9, u: 'jordan', name: 'Jordan Lee', at: '2026-12-24T11:00:00Z', text: 'Hi <b>all' }, p = await at({ ...TABLE, last, new: 4 }), S = p.window.folioSyndicate;
  assert.match(p.html('notif-syndicate'), /data-nav="syndicate"/); assert.match(row(p), /^Kitchen &lt;b&gt;Table .*Jordan Lee: Hi &lt;b&gt;all$/); assert.equal(p.unread().inbox, 1, 'once, however many messages');
  // Read, and back: the database hears about it when there's no way back any more.
  const undo = S.seeAll(); assert.equal(S.fresh(), 0); undo(); assert.equal(S.fresh(), 1);
  const late = S.seeAll(); await S.load(true); assert.equal(S.fresh(), 0, 'asking again meanwhile brings nothing back'); late(); await p.wait(); assert.equal(S.fresh(), 1, 'also when there was something else new'); S.seeAll(); await p.later(); assert.deepEqual(p.moves.filter(m => m[0] === 'syndicate_seen'), [['syndicate_seen', { p_upto: 9 }]]);
  for (const [note, words] of [[{ k: 'made' }, 'Jordan Lee started the syndicate'], [{ k: 'joined' }, 'Jordan Lee joined'], [{ k: 'lead' }, 'Jordan Lee leads the syndicate now'], [{ k: 'trades', list: [{}, {}] }, 'Jordan Lee shared 2 trades'], [{ k: 'badges', list: [{}] }, 'Jordan Lee earned a badge']]) assert.equal(S.lastSaid({ ...last, note }), words);
  // Someone who asks to join is new until the people part was on the screen.
  const q = await at({ ...TABLE, role: 'founder', asks: [{ u: 'hollis', at: '2026-12-24T10:00:00Z' }] }); assert.match(q.html('notif-syndicate'), /data-syn-part="people"/); assert.match(row(q), /@hollis asks to join/); q.window.folioSyndicate.sawAsks(); assert.equal(q.window.folioSyndicate.fresh(), 0);
  // An invite: noted on this device, gone from the address, and only a real one.
  const r = await at({ ready: 'ok' }, { here: '?syndicate=ABCDEFGHJK&friend=pa2pa2pa' }); assert.match(r.html('notif-syndicate'), /data-syn-part="join"/); assert.equal(r.location.now, '/?friend=pa2pa2pa#/syndicate/join'); assert.deepEqual(r.window.folioSyndicate.link() && [r.window.folioSyndicate.link().code, r.window.folioSyndicate.link().friend], ['abcdefghjk', 'pa2pa2pa']);
  for (const bad of ['?syndicate=', '?syndicate=%3Cb%3E', '?syndicate=abcdefghj1', '?syndicate=abcdefghjkk']) assert.equal((await at({ ready: 'ok' }, { here: bad })).window.folioSyndicate.link(), null, bad);
  // Someone else logs in on the same device: nothing of the first one's stays.
  p.accountPlan.user = { id: 'other' }; const loading = S.load(); assert.equal(S.get(), null); await loading;
  assert.equal(S.came('https://folioanalyzer.com/join/?syndicate=abcdefghjk&friend=palpal22'), true); assert.equal(S.came('https://folioanalyzer.com/u/jordan'), false);
});

test('Syndicates: the page behind an invite link passes on both codes and nothing else, and gives no name away', () => {
  const html = readFileSync(path.join(ROOT_DIR, 'join/index.html'), 'utf8'), run = (search, userAgent = 'Mozilla/5.0') => { let to = null; new Function('location', 'navigator', html.match(/<script>([^]*?)<\/script>/)[1])({ search, replace: (x) => { to = x; } }, { userAgent }); return to; };
  for (const [from, to] of [['?syndicate=abcdefghjk&friend=palpal22', '/?syndicate=abcdefghjk&friend=palpal22#/syndicate/join'], ['?friend=palpal22&syndicate=ABCDEFGHJK', '/?syndicate=ABCDEFGHJK&friend=palpal22#/syndicate/join'], ['?syndicate=abcdefghjk', '/?syndicate=abcdefghjk#/syndicate/join'], ['', '/#/syndicate/join'], ['?syndicate=javascript:1&friend=<b>', '/#/syndicate/join'], ['?syndicate=abcdefghjkl', '/#/syndicate/join']]) assert.equal(run(from), to, from);
  for (const bot of ['facebookexternalhit/1.1', 'Twitterbot/1.0', 'Discordbot/2.0']) assert.equal(run('?syndicate=abcdefghjk', bot), null, `${bot} reads the preview`);
  assert.match(html, /<meta name="robots" content="noindex">/); assert.ok(existsSync(path.join(ROOT_DIR, 'join/og.jpg'))); assert.match(html, /og:image" content="https:\/\/folioanalyzer\.com\/join\/og\.jpg/);
});

test('Reported messages in Studio: only for admins, only what was reported, and the right things to do', async () => {
  const els = {}, asked = [], el = (id) => els[id] ||= { dataset: {}, hidden: null, innerHTML: '', classList: { toggle(c, on) { this.off = on; } }, addEventListener(on, f) { this.press = f; } }, plan = { isAdmin: false };
  const said = (text, share) => ({ id: 1, at: '2026-12-20T10:00:00Z', text, share }), report = (id, more) => ({ id, u: `m${id}`, here: true, by: 'jordan', reason: 'scam', note: null, messages: [said('<img src=x>')], at: '2026-12-20T12:00:00Z', stopped: false, others: 0, ...more });
  let answer = { week: 9, people: 2, stopped: [{ u: 'm2', at: '2026-12-21T00:00:00Z' }], list: [report(1, { note: '<i>help', others: 1 }), report(2, { stopped: true, messages: [said(undefined, { k: 'trade', t: 'KO', s: 'sell', d: '2026-12-01' })] }), report(3, { here: false, by: null })] };
  const page = { document: { getElementById: el }, accountPlan: plan, renderStudioTodo() {}, studioAudit: { list: [1] }, timeAgo: () => '1d ago', fmtWhen: () => 'Dec 20', nearDay: () => 'Dec 21', fmtCount: String, escapeHtml: (x) => String(x ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]),
    window: { showToast: (m) => asked.push(m), folioAsk: async () => page.sure, folioDM: { why: () => 'That didn’t work.', rpc: async (n, x) => { asked.push([n, x]); return answer ? { data: answer } : { error: { code: 'PGRST202' } }; } } } };
  const S = new Function(...Object.keys(page), `${srcOf('studio/messages.js')} return { renderStudioDms, loadStudioDms, studioDms };`)(...Object.values(page)), card = el('studio-dms'), wait = async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); };
  S.renderStudioDms(); assert.deepEqual([asked, card.classList.off], [[], true]); plan.isAdmin = true; S.renderStudioDms(); await wait(); assert.deepEqual([asked, card.classList.off], [[['admin_dm_reports', undefined]], false]);
  const rows = card.innerHTML.split('<li class="py-3'), says = rows.map(plain); assert.ok(!card.innerHTML.includes('<img') && !card.innerHTML.includes('<i>help')); assert.match(says[1], /@m1 .* a scam · reported by @jordan · 1 other person reported them too .*No problem Turn off their messages/); assert.match(says[2], /Shared a trade: sold KO .*Messages already off Done/); assert.match(says[3], /reported by @deleted .*Account deleted Done/);
  assert.deepEqual(rows.slice(1).map(r => r.includes('data-dms="stop"')), [true, false, false]); assert.match(plain(card.innerHTML), /Messages are off for 1 member @m2 · since Dec 21 Turn back on/);
  // Turning someone's messages off asks first. Closing a report doesn't touch them.
  const press = async (dms, more) => { asked.length = 0; await card.press({ target: { closest: () => ({ dataset: { dms, ...more } }) } }); await wait(); return asked.filter(Array.isArray); };
  page.sure = false; assert.deepEqual(await press('stop', { r: '1', u: 'm1' }), []); page.window.folioAsk = async () => true; assert.deepEqual(await press('stop', { r: '1', u: 'm1' }), [['admin_dm_decide', { p_id: 1, p_stop: true }]]); assert.equal(page.studioAudit.list, null, 'the log has something new');
  assert.deepEqual(await press('ok', { r: '3' }), [['admin_dm_decide', { p_id: 3, p_stop: false }]]); assert.deepEqual(await press('allow', { u: 'm2' }), [['admin_dm_allow', { p_name: 'm2' }]]);
  answer = null; await S.loadStudioDms(true); assert.equal(S.studioDms.missing, true); asked.length = 0; S.renderStudioDms(); assert.deepEqual(asked, [], 'asks again only with Refresh');
});

test('Reported syndicates in Studio: what was reported, totals for the rest, and nothing closes without asking', async () => {
  const els = {}, asked = [], el = (id) => els[id] ||= { dataset: {}, innerHTML: '', classList: { toggle(c, on) { this.off = on; } }, addEventListener(on, f) { this.press = f; } }, plan = { isAdmin: false }, talk = Array.from({ length: 3 }, (_, i) => ({ id: i, u: 'wren', at: '2026-12-20T10:00:00Z', text: `<img src=x> ${i}` }));
  const table = { name: 'Kitchen <b>', bio: 'We pool <i>', people: 5 }, report = (id, more) => ({ id, reason: 'money', at: '2026-12-20T12:00:00Z', by: 'juniper', here: false, about: table, messages: [], open: true, now: { name: table.name, people: 4 }, others: 0, ...more });
  let answer = { total: 12, people: 47, active: 9, week: 310, list: 4, closed: [{ id: 7, name: 'Old <b>', at: '2026-12-21T00:00:00Z', people: 3 }], reports: [report(1, { note: '<i>help', messages: talk, others: 2 }), report(2, { u: 'lee', here: true, reason: 'scam', messages: [talk[0]], open: false, now: { name: 'New name', people: 4 } }), report(3, { now: undefined, open: false }), report(4, { u: 'gone', messages: [talk[1]] })] };
  const page = { document: { getElementById: el }, accountPlan: plan, renderStudioTodo() {}, studioAudit: { list: [1] }, loadStudioDms: (f) => asked.push(`dms ${f}`), timeAgo: () => '1d ago', fmtWhen: () => 'Dec 20', nearDay: () => 'Dec 21', fmtCount: String, countOf: (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`, DM_WHY: { money: 'pools money', scam: 'a scam' }, dmShared: () => '', escapeHtml: (x) => String(x ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]),
    window: { showToast: (m) => asked.push(m), folioAsk: async () => page.sure, folioDM: { why: () => 'That didn’t work.', rpc: async (n, x) => { asked.push([n, x]); return answer ? { data: answer } : { error: { code: 'PGRST202' } }; } } } };
  const S = new Function(...Object.keys(page), `${srcOf('studio/syndicates.js')} return { renderStudioSyns, renderStudioSynList, loadStudioSyns, studioSyns };`)(...Object.values(page)), card = el('studio-syns'), all = el('studio-syn-list'), wait = async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); };
  S.renderStudioSyns(); S.renderStudioSynList(); assert.deepEqual([asked, card.classList.off, all.classList.off], [[], true, true], 'nothing for anyone who isn’t an admin');
  plan.isAdmin = true; S.renderStudioSyns(); await wait(); assert.deepEqual([asked, card.classList.off, all.classList.off], [[['admin_syndicates', undefined]], false, false]);
  const rows = card.innerHTML.split('<li class="py-3').slice(1), says = rows.map(plain); assert.ok(!/<img|<i>|Kitchen <b>/.test(card.innerHTML)); assert.match(says[0], /5 people|4 people/); assert.match(says[0], /pools money · reported by @juniper · 2 others reported this syndicate too .*The last 3 messages .*@wren · Dec 20/); assert.match(says[1], /@lee in Kitchen &lt;b&gt; · now called New name .*Already closed/); assert.match(says[2], /It doesn’t exist anymore/); assert.match(says[3], /@gone in .*Account deleted/);
  assert.deepEqual(rows.map(r => [...r.matchAll(/data-syns="(\w+)"/g)].map(m => m[1])), [['none', 'close'], ['none', 'stop'], ['none'], ['none', 'close']]); assert.match(plain(all.innerHTML), /12 syndicates with 47 people\. 9 were active in the past 7 days, with 310 messages\. 4 of them would like to be on a public list\./); assert.ok(!/wren|juniper/.test(all.innerHTML), 'totals, never who');
  const press = async (syns, more) => { asked.length = 0; await card.press({ target: { closest: () => ({ dataset: { syns, ...more } }) } }); await wait(); return asked.filter(Array.isArray); };
  page.sure = false; for (const act of ['close', 'stop']) assert.deepEqual(await press(act, { r: '1', u: 'lee', name: 'Kitchen' }), [], `${act} asks first`);
  page.window.folioAsk = async (o) => { assert.match(o.body, /without saying who reported/); return true; }; for (const act of ['close', 'stop']) assert.deepEqual(await press(act, { r: '1', u: 'lee', name: 'Kitchen' }), [['admin_syndicate_decide', { p_id: 1, p_decision: act }]]); assert.ok(asked.includes('dms true'), 'who can’t write anymore is in the card about messages'); assert.equal(page.studioAudit.list, null);
  assert.deepEqual(await press('none', { r: '2' }), [['admin_syndicate_decide', { p_id: 2, p_decision: 'none' }]]); assert.deepEqual(await press('open', { s: '7', name: 'Old' }), [['admin_syndicate_reopen', { p_id: 7 }]]);
  answer = null; await S.loadStudioSyns(true); assert.equal(S.studioSyns.missing, true); asked.length = 0; S.renderStudioSyns(); assert.deepEqual(asked, [], 'asks again only with Refresh');
  // The admin log has words for everything the team does, and its filter knows all of it.
  const words = Object.keys(new Function(`${lines('studio/log.js', 'const AUDIT_LABELS =')} return AUDIT_LABELS;`)()), known = [...readFileSync(path.join(ROOT_DIR, 'supabase/functions/admin/index.ts'), 'utf8').match(/const AUDIT_KINDS = new Set\(\[([^\]]+)\]/)[1].matchAll(/'(\w+)'/g)].map(m => m[1]); assert.deepEqual([...known].sort(), [...words].sort());
});

// Market news, as market_feed() hands it out.
const newsOf = (id, kind, day, more = {}) => ({ id, kind, tickers: [], company: null, title: id, body: null, url: `https://www.sec.gov/${id}`, at_: `${day}T13:30:00+00:00`, data: null, ...more });
const FED = newsOf('rates-2026-12-09', 'rates', '2026-12-09', { title: 'The Fed raised interest rates', body: 'To a range of 4.00% to 4.25%.', data: { move: 'raise', low: 4, high: 4.25 } }), CPI = newsOf('prices-2026-11', 'prices', '2026-12-10', { title: 'Prices rose 3.7% in a year', data: { month: '2026-11', year: 3.7, step: -.1 } });

test('Market news: their own companies on Home with the reason, everything under Market news, and what a report means for them', async () => {
  const news = [newsOf('n1', 'company', '2026-12-22', { tickers: ['GOOGL', 'GOOG'], title: 'Alphabet <b>news</b>', body: 'It opened on Dec 22.' }), newsOf('n2', 'company', '2026-12-21', { tickers: ['BRK-B', 'BRK-A'], title: 'Berkshire news' }), newsOf('n3', 'company', '2026-12-20', { tickers: ['TSLA'], title: 'Tesla news', big: true }), newsOf('n4', 'company', '2026-12-19', { tickers: ['ENPH'], title: 'Enphase news' }), CPI, FED,
    newsOf('prices-2026-10', 'prices', '2026-11-13', { title: 'Prices rose 3.9% in a year', data: { year: 3.9 } }), newsOf('jobs-2026-11', 'jobs', '2026-12-04', { title: 'Employers added 119,000 jobs', data: { month: '2026-11', added: 119000, rate: 4 } })].sort((a, b) => b.at_.localeCompare(a.at_));
  const p = activityPage({ holdings: ['GOOG', 'BRK.B'], news, next: { rates: '2027-01-27', prices: '2027-01-13', jobs: '2026-12-25' }, year: 19.8, cash: 3170.4 }); await p.open();
  assert.deepEqual(p.rows(), ['n1', 'n2', 'prices-2026-11', 'rates-2026-12-09', 'jobs-2026-11', 'prices-2026-10'], 'not Tesla or Enphase, which they don’t own'); assert.deepEqual(p.rows(true), [], 'Following is only about people and funds');
  const html = p.html('feed-body'), says = plain(html); assert.match(html, /Alphabet <span[^>]*>&lt;b&gt;news&lt;\/b&gt;<\/span>/, 'the arrow stays with the last word'); assert.ok(!html.includes('<b>news')); assert.match(html, /on Dec\u00a022/); assert.match(html, /href="https:\/\/www\.sec\.gov\/n1" target="_blank" rel="noopener"/);
  assert.match(html, /fd-tick"[^>]*>GOOG</, 'the symbol they own, not the company’s first one'); for (const x of ['You own it: 5% of your portfolio', 'Your past year after inflation: +15.5%', 'You hold ≈ $3,170 in cash, which may now earn more', 'What your money has to beat', 'The Fed watches jobs']) assert.ok(says.includes(x), `${x} in ${says}`);
  p.document.documentElement = { classList: { contains: () => true } }; p.renderFeed(); assert.match(plain(p.html('feed-body')), /The cash you hold may now earn more/); assert.ok(!p.html('feed-body').includes('3,170'), 'no amounts while they’re hidden'); p.document.documentElement = null;

  const coming = plain(p.html('home-side')); assert.match(coming, /Coming up .*Next jobs report Tomorrow .*Next inflation report Jan.13 .*Next Fed decision Jan.27/); assert.ok(!html.includes('nw-now'), 'For you starts with their own stocks');
  // Without a stock of their own: everything about the largest companies.
  const v = activityPage({ holdings: [], news, next: { rates: '2027-01-27', prices: '2027-01-13', jobs: '2026-12-25' }, year: 19.8 }); v.show('news'); await v.open(); const all = plain(v.html('feed-body')); assert.ok(all.includes('Tesla news') && !all.includes('Enphase') && !all.includes('Berkshire news')); assert.match(all, /companies’ own words, from their filings with the SEC/);
  // The latest of each and the next dates come first, however old those reports are. The card beside the list doesn't repeat them.
  assert.match(all, /^Interest rates ?4\.00–4\.25% ?Raised Dec.9 ?Next: Jan.27 .*?Inflation ?3\.7% ?November ?Next: Jan.13 .*?Unemployment ?4\.0% ?November ?Next: tomorrow .*?Your past year after inflation ?\+15\.5%/); assert.ok(!v.html('home-side').includes('Coming up'));
  assert.match(v.html('feed-body'), /<li><a href="https:\/\/www\.sec\.gov\/rates-2026-12-09" target="_blank" rel="noopener">/);
  const odd = activityPage({ news: [newsOf('rates-y', 'rates', '2026-12-24', { data: { move: 'keep', low: 4, high: 4.25 } }), newsOf('prices-y', 'prices', '2026-12-10', { data: { month: '2026-10', year: null, step: .4 } })], next: { rates: '2026-01-02' } }); odd.show('news'); await odd.open();
  assert.match(plain(odd.html('feed-body')), /Interest rates ?4\.00–4\.25% ?Unchanged today \(opens/, 'today, without a date that has passed'); assert.ok(!plain(odd.html('feed-body')).includes('Inflation '), 'and nothing without a figure');

  // Little cash, a year with nothing to compare, and rates that went the other way.
  const q = activityPage({ news: [newsOf('rates-x', 'rates', '2026-12-09', { data: { move: 'cut' } }), newsOf('prices-x', 'prices', '2026-12-08', { data: { year: 3 } })], cash: 12 }); await q.open(); assert.match(plain(q.html('feed-body')), /Savings may earn less, loans may cost less .*What your money has to beat/);
  // A report without a figure for the whole year (nothing was collected a year earlier): no result is made up.
  const w = activityPage({ news: [newsOf('prices-y', 'prices', '2026-12-10', { data: { year: null, step: 0.4 } })], year: 10 }); await w.open(); assert.match(plain(w.html('feed-body')), /What your money has to beat/); assert.doesNotMatch(w.html('feed-body'), /after inflation/);
});

test('Market news: nothing shows before its database part is there, a failure can be tried again, and pages don’t skip or repeat', async () => {
  const off = activityPage({ events: [eventOf(1, 'KO', 'buy', 'a')] }); off.show('news'); await off.open(); assert.deepEqual([off.window.folioNews.on(), off.view(), off.rows()], [false, 'you', ['ev-a-KO-buy']], 'their own feed, as before'); assert.ok(!off.html('home-side').includes('Coming up'));
  await off.open(); assert.equal(off.asked.filter(x => x.startsWith('market_feed')).length, 1, 'and it doesn’t keep asking');
  const none = activityPage({ news: [] }); await none.open(); assert.equal(none.window.folioNews.on(), false, 'set up, but nothing has been read yet');
  const news = [], bad = activityPage({ news }); news.push(FED); news.down = true; bad.show('news'); await bad.open(); assert.match(bad.html('feed-body'), /didn’t load[^]*data-feed-act="retry-news"/); news.down = 'empty'; bad.window.folioNews.retry('all'); await bad.wait(); assert.match(bad.html('feed-body'), /didn’t load/, 'an answer with nothing in it'); news.down = false; bad.window.folioNews.retry('all'); await bad.wait(); assert.match(bad.html('feed-body'), /nw-now/);
  assert.equal(bad.store.folio_market_news, '1', 'remembered, so the button is there at once next time');

  const many = Array.from({ length: 47 }, (_, i) => newsOf(`k${String(99 - i)}`, 'company', '2026-12-10', { tickers: ['KO'], big: true, at_: new Date(Date.UTC(2026, 11, 20) - Math.floor(i / 3) * 36e5).toISOString() })), p = activityPage({ news: many, events: [eventOf(3, 'KO', 'buy', 'new'), eventOf(23, 'KO', 'sell', 'old')] }); await p.open();
  assert.ok(!plain(p.html('feed-body')).includes('sold $5M'), 'an older trade waits until the announcements in between are there'); p.feedView.limit = 99; p.renderFeed(); assert.match(p.html('feed-body'), /data-of="mine"/); assert.ok(!plain(p.html('feed-body')).includes('sold $5M'));
  let n = 0; while (p.window.folioNews.more('mine') && n++ < 9) { p.window.folioNews.load('mine', true); await p.wait(); } assert.deepEqual([n, new Set(p.rows()).size, p.rows().length], [2, 49, 49]);
  assert.match(plain(p.html('feed-body')), /sold \$5M/);
  // A brand-new member: a few headlines under the card that asks what they own.
  const fresh = activityPage({ holdings: [], news: many }); await fresh.open(); assert.equal((fresh.html('feed-body').match(/<article/g) || []).length, 5); assert.match(fresh.html('feed-body'), /data-home="news"/); assert.ok(!fresh.html('feed-body').includes('nw-now'), 'no reports yet, so no empty card');
});

test('My news: the last 24 hours by stock, with what companies, insiders and members did, and nothing older', async () => {
  const at = (h) => new Date(Date.parse('2026-12-24T12:00:00Z') - h * 36e5).toISOString(), co = (id, h, tickers, title, more) => newsOf(id, 'company', '2026-12-24', { tickers, title, at_: at(h), ...more });
  const news = [co('a', 2, ['KO'], 'Coca-Cola declares its dividend'), co('b', 5, ['KO'], 'The Coca-Cola Company reported its quarter and raised its guidance', { body: 'Sales grew 5%.' }), co('c', 30, ['NVDA'], 'NVIDIA old news'), co('d', 3, ['AMD'], 'AMD reported its quarter', { big: true }), co('e', 4, ['INTC'], 'Intel names a new board member', { big: true }),
    newsOf('rates-n', 'rates', '2026-12-24', { at_: at(6), title: 'The Fed cut interest rates', data: { move: 'cut', low: 3.75, high: 4 } })];
  const post = (id, u, h, items) => ({ id, username: u, display_name: u, created_at: at(h), items }), buy = (t) => ({ k: 'buy', t, d: '2026-12-23', new: true });
  const p = activityPage({ holdings: ['NVDA', 'KO', 'VOO'], news, feed: [post(1, 'lee', 1, [buy('KO'), buy('TSLA')]), post(2, 'kim', 2, [buy('TSLA')])], others: [post(1, 'lee', 1, [buy('KO')]), post(3, 'zoe', 3, [buy('NVDA')]), post(4, 'old', 40, [buy('KO')])], events: [eventOf(0, 'KO', 'sell', 'x', { at_: at(8) })] });
  p.following.count = 2; p.show('news'); await p.open(); p.renderFeed(); const html = p.html('feed-body'), says = plain(html), i = (x) => { const n = says.indexOf(x); assert.ok(n >= 0, `${x} in ${says}`); return n; };
  assert.match(says, /^Your last 24 hours ?News on 2 of your 3 stocks/); assert.ok(i('raised its guidance') < i('declares its dividend'), 'results and guidance first'); assert.match(says, /Guidance raised ?Tailwind/);
  assert.match(says, /1 more.*A\. Person sold \$5M of KO|A\. Person sold \$5M of KO/); assert.match(says, /You follow[^]*?lee bought KO/); assert.match(says, /Folio member[^]*?zoe bought NVDA/); assert.equal((says.match(/lee bought KO/g) || []).length, 1, 'once, also when both lists have it');
  assert.match(says, /Nothing new: VOO/); assert.match(says, /Related companies.*AMD reported its quarter.*Same sector as your NVDA and KO/); assert.ok(!says.includes('Intel'), 'only results, guidance and deals of others'); assert.match(says, /Interest rates ?Tailwind.*The Fed cut/); assert.match(says, /People and funds you follow.*kim/);
  for (const x of ['NVIDIA old news', 'old bought']) assert.ok(!says.includes(x), `${x} is older`);
  const quiet = activityPage({ holdings: ['NVDA'], news: [news[2]] }); quiet.show('news'); await quiet.open(); assert.match(plain(quiet.html('feed-body')), /Nothing new on your 1 stock .*In the past week.*NVIDIA old news/);
  await quiet.open(); assert.equal(quiet.asked.filter(x => x.startsWith('stock_posts')).length, 1, 'before its database part is there it asks once');
  const tag = (title) => p.window.folioMyNews.kindOf({ title }).join(' '); for (const [title, want] of [['X lowers its outlook for the year', 'Guidance lowered down'], ['X Raises Full Year Outlook', 'Guidance raised up'], ['X reported its quarter and kept its guidance', 'Earnings '], ['X raises quarterly dividend by 4%', 'Dividend raised up'], ['X suspends its dividend', 'Dividend cut down'], ['X to acquire Y', 'Deal '], ['X opens a factory', 'Company news'], ['X announces a new share repurchase program', 'Buyback up']]) assert.equal(tag(title), want.trim() === want ? want : want, title);
});

test('Coming up: dividends from what was really paid, this month or in the next one that brings any', async () => {
  const day = (...ds) => ds.map(([date, amount]) => ({ date, amount })), monthly = Array.from({ length: 12 }, (_, i) => ({ date: `${i < 1 ? 2025 : 2026}-${String(i < 1 ? 12 : i).padStart(2, '0')}-30`, amount: .27 }));
  const says = async (pays, holdings) => { const p = activityPage({ holdings, pays, news: [FED], next: { rates: '2027-01-27' } }); await p.open(); return plain(p.html('home-side')); };
  assert.match(await says({ O: monthly }, ['O', 'KO']), /Dividends ≈ \$3 This month .*Next Fed decision/, '10 shares times 27 cents, and December’s is still to come');
  const quarterly = day(['2025-12-01', .51], ['2026-03-13', .53], ['2026-06-12', .53], ['2026-09-15', .53], ['2026-12-01', .53]); assert.match(await says({ KO: quarterly }, ['KO']), /Next Fed decision Jan.27 .*Dividends ≈ \$5 In March/, 'December’s was already paid, so the next one is in March, after the Fed');
  assert.match(await says({ X: day(['2026-01-05', 1], ['2026-04-05', 1], ['2026-07-05', 1], ['2026-10-05', 9]) }, ['X']), /Dividends ≈ \$10 In January/, 'an extra payment last time doesn’t count'); assert.ok(!/Dividends/.test(await says({ X: day(['2026-01-05', .001]) }, ['X'])), 'less than a dollar'); assert.ok(!/Dividends/.test(await says({}, ['KO'])));
});

test('Telling people about insider alerts: real trades by insiders only, in stocks people know, and one notice for earlier members', async () => {
  const p = activityPage({ holdings: ['NVDA'] }), row = (n, ticker, side, value, more) => eventOf(n, ticker, side, `r${n}`, { value, title: `${ticker}: A. Person ${side === 'buy' ? 'bought' : 'sold'} $${value / 1e3}K`, ...more }), short = (rows) => p.tell.pick(rows).map(e => `${e.ticker} ${e.side}`);
  const rows = [row(1, 'NVDA', 'sell', 5e6), row(2, 'NVDA', 'buy', 9e6), row(3, 'AAPL', 'sell', 2e6), row(4, 'COST', 'sell', 3e6), row(5, 'KO', 'buy', 2e5), row(6, 'JNJ', 'buy', 9e3), row(7, 'ABCD', 'buy', 9e6), row(8, 'DIS', 'buy', 5e5), row(1, 'MSFT', 'buy', 5e5, { src: 'congress' }), row(1, 'TSLA', 'buy', 5e5, { title: undefined })];
  assert.deepEqual(short(rows), ['AAPL sell', 'NVDA buy', 'KO buy', 'COST sell'].sort((a, b) => rows.findIndex(r => `${r.ticker} ${r.side}` === a) - rows.findIndex(r => `${r.ticker} ${r.side}` === b)), 'two purchases and two sales, one per company, newest first');
  assert.deepEqual(short(rows.filter(r => r.side === 'sell' && r.ticker !== 'COST')), ['NVDA sell', 'AAPL sell']); assert.deepEqual(short(null), []);
  // Reports by members of Congress may not be used to advertise: the list never has one, however few there are.
  assert.deepEqual(short([row(1, 'MSFT', 'buy', 5e5, { src: 'congress' }), row(2, 'AAPL', 'buy', 5e5, { src: 'congress' })]), []);
  const html = p.tell.listHtml([row(1, 'NVDA', 'sell', 5e6, { body: '<img src=x onerror=alert(1)> on Dec 22.' })]); assert.ok(!html.includes('<img')); assert.match(plain(html), /NVIDIA .*on Dec 22\. Sold \$5000K Real trades, from reports filed with the SEC\. .*isn’t advice\./);

  // The card after a first stock: only for stocks that have insiders.
  assert.match(p.tell.forVisitor(), /tells you when insiders trade NVDA\./); assert.match(plain(p.tell.forMember()), /Folio now watches NVDA for you/); assert.match(plain(activityPage({ holdings: ['KO', 'NVDA', 'VOO'] }).tell.forMember()), /watches your 2 stocks/);
  const fund = activityPage({ holdings: ['VOO'] }); assert.equal(fund.tell.forMember(), ''); assert.ok(!/insiders/.test(fund.tell.forVisitor()));

  // The notice: free members from before 2027, once the database has the new wording.
  const told = async (o, events = [eventOf(1, 'AAPL', 'buy', 'z')]) => { const x = activityPage({ events, user: { id: 'me', created_at: '2026-06-01T00:00:00Z' }, ...o }); x.tell.notices(); await x.wait(); return x.tell.notices().map(a => a.id).join(); };
  assert.equal(await told({}), 'news-insiders'); assert.equal(await told({ pro: true }), ''); assert.equal(await told({ user: null }), ''); assert.equal(await told({ user: { id: 'new', created_at: '2027-01-02T00:00:00Z' } }), ''); assert.equal(await told({}, [eventOf(1, 'AAPL', 'buy', 'z', { title: undefined })]), '', 'the older database');
});

const places = () => { const src = srcOf('app/03-reference.js'); return src.slice(src.indexOf('const US_STATES ='), src.indexOf('\n', src.indexOf('const homeOptions ='))); };
// The Local board without its page: the areas, the place shown and the words around it. `you` is your own result, as lbYou() has it.
function localPage({ you = { v: null, why: 'none' }, user = { id: 'me' }, period = '1Y', area = null, today = '2027-01-14' } = {}) {
  const env = { lbView: { area, uid: user?.id || null, data: new Map() }, state: { boardArea: null }, accountPlan: { user, username: 'you' }, lbPeriod: () => period, lbYou: () => you, avatarImg: () => '[foo]', escapeHtml: String, Date: class extends Date { static now() { return Date.parse(`${today}T12:00:00Z`); } },
    lbListHtml: (rows) => `<ol>${rows.map(r => `<li>#${r.place} ${r.is_me ? 'You' : r.name || r.username}</li>`).join('')}</ol>`, lbValue: () => '', window: { folioAhead: { lineHtml: () => '' } } };
  return new Function(...Object.keys(env), `${places()}\n${lines('app/28-showcase.js', 'const r1 =', 'const signPct =')}
    ${lines('app/02-helpers.js', 'const fmtCount =', 'const fmtPoints =', 'const fullMonth =', 'const monthDay =', 'const capital =', 'const giftPic =', 'const nearDay =').replace('TODAY_STR', `'${today}'`)}\n${cut('app/02-helpers.js', 'timeLeft')}
    ${lines('member/leaderboard.js', 'const lbPlural =', 'const lbLine =', 'const lbAhead =', 'const lbIndexLine =')}\n${cut('member/leaderboard.js', 'lbField', 'lbNoPlace')}
    ${lines('member/local.js', 'const LOCAL_MAP =', 'const localRace =', 'const localScore =', 'const localMore =')}\n${cut('member/local.js', 'localAreas', 'localAt', 'localRaceHtml', 'localMapHtml', 'localRibbonHtml', 'localYouHtml', 'localHtml')}
    return { US_STATES, HOME_AREAS, homeArea, homeName, LOCAL_MAP, localAreas, localAt, localRace, localHtml };`)(...Object.values(env));
}

test('Local boards: the site and the database put every state in the same region, and each has one square on the map', () => {
  const page = localPage(), sql = readFileSync(path.join(ROOT_DIR, 'supabase/migrations/20270321000000_local_boards.sql'), 'utf8').match(/function public\.home_area\(p_state text\)[^]*?\$\$;/)[0], there = {};
  for (const [, states, area] of sql.matchAll(/any \('\{([A-Z,]+)\}'\) then '(\w+)'/g)) states.split(',').forEach(st => { assert.ok(!there[st], `${st} twice`); there[st] = area; });
  const [, other, rest] = sql.match(/p_state = '(ZZ)' then '(\w+)'/); there[other] = rest;
  assert.deepEqual(Object.keys(there).sort(), [...Object.keys(page.US_STATES), 'ZZ'].sort()); for (const [st, area] of Object.entries(there)) { assert.equal(page.homeArea(st), area, st); assert.ok(page.homeName(st) && page.HOME_AREAS[area], st); }
  assert.deepEqual(page.LOCAL_MAP.filter(Boolean).sort(), Object.keys(page.US_STATES).sort()); assert.equal(page.LOCAL_MAP.length % 11, 0, 'full rows of eleven');
});

test('Local boards: a state opens with three people, members of Congress included, and shows its region until then', () => {
  const con = (state, value, name = `${state}${value}`) => ({ con: true, state, value, name }), mem = (state, value, username) => ({ state, value, username }), d = (rows, more = {}) => ({ open_at: 3, rows, counts: rows.filter(r => !r.con).reduce((c, r) => ({ ...c, [r.state]: (c[r.state] || 0) + 1 }), {}), home: null, ...more });
  const two = [con('IA', 12), con('IA', 8), con('OH', 30), con('TX', 5), con('TX', 4), con('TX', -3)], page = localPage(), at = (data, p = page) => { const a = p.localAreas(data); return p.localAt(data, a, p.localRace(a)); };
  const a = page.localAreas(d(two)); assert.deepEqual([a.IA.open, a.TX.open, a.midwest.score, a.south.score, a.TX.est], [false, true, 16.7, 2, true], 'an area’s score is the average of its three best');
  assert.deepEqual(at(d(two, { home: 'IA' })), { want: 'IA', at: 'midwest' }); assert.deepEqual(at(d(two)), { want: 'midwest', at: 'midwest' }, 'without a home state, the region in the lead'); assert.deepEqual(at(d([])), { want: 'northeast', at: 'northeast' });
  const three = d([...two, mem('IA', 40, 'ana')], { home: 'IA' }); assert.deepEqual(at(three), { want: 'IA', at: 'IA' }, 'a third person opens it'); assert.equal(page.localAreas({ ...three, counts: { IA: 90 } }).IA.n, 92, 'everyone counts, not only the ones listed');
  assert.deepEqual(at(d([con('ZZ', 4)], { home: 'ZZ' })), { want: 'else', at: 'else' }); assert.deepEqual(at(d(two, { home: 'IA' }), localPage({ area: 'TX' })), { want: 'TX', at: 'TX' }, 'a place picked by hand comes first');
  const say = (data, o) => plain(localPage(o).localHtml(data, 10));
  assert.match(say(d(two, { home: 'IA' }), { you: { v: 9 } }), /Iowa opens with 1 more person, so this is the whole Midwest for now\. 3 members of Congress\./);
  assert.match(say(d([con('IA', 1)], { home: 'IA' })), /Iowa opens with 2 more people/); assert.match(say(three, { you: { v: 9 } }), /1 Folio member and 2 members of Congress\..* You’d be #3 of 4 in Iowa Ahead of 1 of 2 members of Congress here\. Only you see this until your profile is public/);
  assert.match(say(d(two), { you: { v: 50 } }), /You’d be #1 of 4 in the Midwest Pick your home state to compete there and in its region\. It shows next to your name on these boards/);
  assert.match(say(d(two), { user: null, you: { v: 50 } }), /You’d be #1 of 4 in the Midwest Only you see this\. Create a free account, pick your home state and compete in it\./);
  // Free for everyone: no selling of Pro next to members of Congress, and nothing about where someone is that they didn't pick.
  for (const o of [{}, { user: null }, { you: { v: 9 } }]) for (const data of [d(two), three, d([])]) { const html = localPage(o).localHtml(data, 10); assert.ok(!/\bPro\b|membership|Coins|location/i.test(html)); }
});

test('The blue ribbon: what the race says from before it starts to who won last month', () => {
  const rows = [{ con: true, state: 'IA', value: 1, name: 'a' }, { con: true, state: 'IA', value: 2, name: 'b' }, { con: true, state: 'IA', value: 3, name: 'c' }], say = (ribbon, home = 'IA', o = {}) => plain(localPage(o).localHtml({ open_at: 3, rows, counts: {}, home, ribbon: { month: '2027-01', ends: '2027-02-01T05:00:00Z', open_at: 3, ...ribbon } }, null)).match(/January’s blue ribbon.*/)[0];
  assert.match(say({ starts: '2027-01-01', ends: null }, null), /It starts January 1\. Pick your state by then and you’re in from day one\./); assert.doesNotMatch(say({ starts: '2027-01-01' }), /Pick your state|left/);
  assert.match(say({ areas: { IA: { n: 1 } } }), /wins it, for Foo to wear\. 17 days left\. It starts once 3 members in Iowa have a confirmed result, and 1 does so far\./); assert.match(say({ areas: {} }), /have a confirmed result\./);
  assert.match(say({ mine: 'IA', areas: { IA: { n: 4, lead: { username: 'ana', value: '8.42' }, place: 2 } } }), /@ana is in the lead with \+8\.4%\. You’re #2\./);
  assert.match(say({ month: '2027-01', mine: 'OH', areas: {}, last: { month: '2026-12', areas: { IA: { display_name: 'Ana', username: 'ana', value: '6.1' } } } }), /You compete for Ohio until this month ends\. December: won by Ana, \+6\.1%\./); assert.match(say({ areas: {}, last: { month: '2026-12', areas: { IA: {} } } }), /December: won by a member who isn’t listed\./);
  const { giftRibbon, giftTitle, giftHello } = new Function(`${places()}\n${lines('app/02-helpers.js', 'const fullMonth =')}\n${lines('gifts/gifts.js', 'const giftRibbon =', 'const giftTitle =', 'const giftHello =')}\nreturn { giftRibbon, giftTitle, giftHello };`)(), won = { theme: 'ribbon', kind: 'board', month: '2027-01', areas: ['midwest', 'OH'] };
  assert.deepEqual([giftHello(won), giftTitle(won), giftRibbon(won), giftRibbon({ ...won, areas: ['ZZ'] })], ['You won the blue ribbon', 'January’s blue ribbon', 'The best return of January in the Midwest and in Ohio.', 'The best return of January among everyone else.']);
});

test('What the winners own: names are for Pro, and everyone else gets true counts and the names of their own stocks', async () => {
  const el = { dataset: {}, innerHTML: '', classList: { hidden: false, toggle(c, on) { this[c] = on; }, remove(c) { this[c] = false; } }, addEventListener() {}, querySelector: () => null }, asked = [], hold = (...t) => ({ selectedOpen: t.map(ticker => ({ ticker, sector: /^(VOO|SCHD)$/.test(ticker) ? 'Funds / ETFs' : ticker === 'CASH' ? 'Cash' : 'Technology' })) });
  const who = (...n) => n.map(name => ({ k: name, name })), most = [['GOOG', 8, true], ['TSM', 7], ['META', 6]].map(([t, n, mine]) => ({ t, n, name: `${t} HLDG CORP`, ...(mine ? { mine } : {}) })), open = { period: '1Y', winners: 10, low: 22.4, high: 59.5, as_of: '2026-12-23', quarter: '2026-09-30', yours: [{ t: 'GOOG', n: 8 }, { t: 'KO', n: 1 }], more: 54, lost: 1 };
  const free = { ...open, pro: false, most: most.map(({ t, name, ...x }) => x.mine ? { t, name, ...x } : x) }, pro = { ...open, pro: true, most, list: [{ t: 'TSM', name: 'TAIWAN SEMICONDUCTOR MFG LTD', n: 7, w: 4.2, fresh: 2, who: who('A', 'B', 'C', 'D', 'E', 'F', 'G') }, { t: 'META', name: 'META PLATFORMS INC', n: 6, w: 3, fresh: 0, who: who('A', 'B') }], gone: [{ t: 'GOOG', name: 'ALPHABET INC', mine: true, who: who('H') }], funds: who('A', 'B') };
  const show = async (answer, held, { isPro = Boolean(answer?.pro), following = false } = {}) => { const window = { folioAhead: { funds: (p) => asked.push(p), indexTo: async () => 17.9 }, folioCI: { isFollowing: () => following } }, env = { window, document: { getElementById: () => el }, state: { activeTab: 'hedge-funds' }, isPro: () => isPro, planPending: () => false, computePortfolio: () => held, getMeta: () => ({ name: '' }), escapeHtml: String, skeletonHtml: () => 'WAIT', keepFocus: (run) => run(), whenNear: (_, run) => run(), rowTip() {},
      supabaseClient: { rpc: async (fn, a) => { asked.push([fn, a.p_tickers.join(), a.p_period]); return answer ? { data: answer } : { error: { code: 'PGRST202' } }; } } };
    new Function(...Object.keys(env), `const TODAY_STR = '2026-12-24';\n${lines('app/28-showcase.js', 'const signPct =')}\n${lines('app/02-helpers.js', 'const fmtCount =', 'const nearDay =')}\n${filingNames()}\n${cut('app/02-helpers.js', 'andMore')}\n${srcOf('app/17j-winners.js')}`)(...Object.values(env));
    el.innerHTML = ''; asked.length = 0; await window.folioWinners.draw(held); const got = { html: el.innerHTML, text: plain(el.innerHTML), hidden: el.classList.hidden, asked: [...asked] };
    window.folioWinners.near({ dataset: {} }, held.selectedOpen, () => {}); await new Promise(r => setTimeout(r, 0)); return { ...got, line: plain(window.folioWinners.line(held.selectedOpen)) }; };
  const mine = hold('GOOG', 'KO', 'VOO', 'CASH'), seen = await show(free, mine);
  assert.deepEqual(seen.asked, ['1Y', ['winners_own', 'GOOG,KO,VOO', '1Y']], 'cash isn’t a stock, and the ranking under it follows the same period');
  assert.match(seen.text, /^What the winners own that you don’t The 10 hedge funds with the best past year made ≈\+22\.4% to ≈\+59\.5%, next to \+17\.9% for the S&P 500\. 1 year 3 years 1 of their 3 most-held stocks is in your portfolio\. They also own your KO\. GOOG 8 of 10 7 of 10 6 of 10 54 stocks that two or more of them own aren’t in your portfolio\. 1 of your stocks was dropped by one of them last quarter\. See which ones with Pro/);
  assert.ok(!/TSM|META|Taiwan/.test(seen.html)); assert.match(seen.text, /What they held on Sep 30, .* The next ones are due by mid-February\..* Stocks inside your own funds aren’t counted\. Past returns don’t predict future ones, and this isn’t advice\.$/);
  const paid = await show(pro, mine); assert.match(paid.text, /Not in your portfolio TSM Taiwan Semiconductor Manufacturing Ltd New for 2 · A, B and 5 more 7 of 10 META Meta Platforms Inc A and B 6 of 10 Dropped last quarter Sold, or no longer among a fund’s 60 largest positions\. GOOG Alphabet Inc H You own it Get an alert when one of the 10 files a new report/);
  assert.ok(!/membership/.test(paid.html) && !/TSM/.test(paid.text.split('Dropped last quarter')[1])); assert.match((await show(pro, mine, { following: true })).text, /You follow all of them/);
  const none = await show({ ...free, most: free.most.map(x => ({ n: x.n })), yours: [], lost: 0 }, hold()); assert.match(none.text, /^What the winners own The 10 .* Their 3 most-held stocks\. Add yours to see which ones you share\. .* Two or more of them own the same 54 stocks\. See which/); assert.equal(none.line, '');
  const etfs = await show({ ...free, most: free.most.map(x => ({ n: x.n })), yours: [{ t: 'KO', n: 1 }], lost: 0 }, hold('VOO', 'SCHD')); assert.match(etfs.text, /None of their 3 most-held stocks are in your portfolio directly\. Your funds may hold some of them\. They do own your KO\./); assert.equal(etfs.line, '', 'a portfolio of funds may hold them all');
  assert.equal(seen.line, 'You own 1 of the 3 stocks the past year’s best hedge funds hold most. See the other 2'); assert.match((await show({ ...free, most: most.map(x => ({ ...x, mine: true })) }, mine)).line, /^You own all 3 stocks/);
  const old = await show(null, mine); assert.deepEqual([old.hidden, old.line], [true, ''], 'without the function the block leaves the page');
  // The same rule for a winner in the database and in the ranking under it, and the number of positions the job keeps.
  const sql = readFileSync(path.join(ROOT_DIR, 'supabase/migrations/20270322000000_winners_own.sql'), 'utf8'); assert.equal(sql.match(/'coverage'\)::numeric, 0\) >= (\d+)/)[1], srcOf('app/17h-ahead.js').match(/gte\('meta->coverage', (\d+)\)/)[1]);
  assert.match(readFileSync(path.join(ROOT_DIR, 'scripts/ci-ingest/lib/arena.mjs'), 'utf8'), /weightsFrom\(holdings, tickerOf, hasPrice, max = 60\)/);
});

const filingNames = () => { const src = srcOf('app/02-helpers.js'), i = src.indexOf('const FILING_WORDS ='); return src.slice(i, src.indexOf('// "KO", "KO and PG"', i)); };
test('Company names in filings read like names', () => {
  const { filingName, andMore } = new Function(`${filingNames()}\n${cut('app/02-helpers.js', 'andMore')}\nreturn { filingName, andMore };`)();
  for (const [a, b] of [['ALPHABET INC', 'Alphabet Inc'], ['AMAZON COM INC', 'Amazon.com Inc'], ['NU HLDGS LTD DEL', 'Nu Holdings Ltd'], ['CENTENE CORP DEL', 'Centene Corp'], ['COMCAST CORP NEW', 'Comcast Corp'], ['ASML HLDG NV', 'ASML Holding NV'], ['PETROLEO BRASILEIRO S A', 'Petroleo Brasileiro SA'], ['INTERACTIVE BROKERS GROUP IN', 'Interactive Brokers Group'], ['BOOZ ALLEN HAMILTON HLDG COR', 'Booz Allen Hamilton Holding'],
    ['MID-AMER APT CMNTYS INC', 'Mid-America Apartment Communities Inc'], ['KKR & CO INC', 'KKR & Co Inc'], ['JOHNSON & JOHNSON', 'Johnson & Johnson'], ['BANK OF AMER CORP', 'Bank of America Corp'], ['Moonlake Immunotherapeutics', 'Moonlake Immunotherapeutics'], ['', ''], [null, '']]) assert.equal(filingName(a), b);
  assert.deepEqual([[], ['A'], ['A', 'B'], ['A', 'B', 'C'], ['A', 'B', 'C', 'D']].map(l => andMore(l)), ['', 'A', 'A and B', 'A, B and C', 'A, B and 2 more']); assert.equal(andMore(['A', 'B', 'C', 'D', 'E'], 5), 'A, B, C, D and E');
});

// Where the pages from before the three tabs are now.
const movedTabs = () => Function(`${srcOf('app/12-research.js').match(/const MOVED_TABS = \{[^}]*\};/)[0]} return MOVED_TABS;`)();
test('Every button that opens a page opens one that exists, and old addresses still lead somewhere', () => {
  const html = readFileSync(path.join(ROOT_DIR, 'index.html'), 'utf8'), pages = new Set([...html.matchAll(/id="panel-([\w-]+)"/g)].map(m => m[1])), moved = movedTabs();
  const code = [['index.html', html], ...['app', 'tools', 'arena', 'member', 'studio', 'gifts', 'month', 'talk', 'tour', 'syndicate'].flatMap(d => readdirSync(path.join(ROOT_DIR, 'src', d)).filter(f => f.endsWith('.js')).map(f => [`${d}/${f}`, srcOf(`${d}/${f}`)]))]; let n = 0;
  for (const [f, text] of code) for (const m of text.matchAll(/data-(?:page|nav)="([\w-]+)"|switchTab\(\\?'([\w-]+)\\?'|actionTab: '([\w-]+)'/g)) { n++; const to = m[1] || m[2] || m[3]; assert.ok(to === 'feed' || to === 'news' || pages.has(to), `${f} opens “${to}”, which isn’t a page`); }   // feed and news: Home's other two views
  assert.ok(n > 150, `${n} links looked at`); for (const [from, to] of Object.entries(moved)) assert.ok(!pages.has(from) && pages.has(to), from);
  // Folio's icon on a phone's home screen opens Home, also one from before the three tabs. In a note or an email the old overview's address leads to You.
  assert.equal(JSON.parse(readFileSync(path.join(ROOT_DIR, 'manifest.webmanifest'), 'utf8')).start_url, '/#/home'); const start = srcOf('app/99-start.js').match(/if \(openedAt[^\n]*/)[0];
  for (const [hash, icon, to] of [['#/top-holdings', true, '#/home'], ['#/top-holdings', false, null], ['#/top-holdings?from=recap', true, null], ['#/feed', true, null]]) { let went = null; new Function('openedAt', 'onHomeScreen', 'history', start)({ hash }, () => icon, { replaceState: (a, b, c) => { went = c; } }); assert.equal(went, to, `${hash} ${icon}`); }
  // Links in notifications and emails that are already out there, and every page Folio had before the three tabs.
  for (const at of ['alerts', 'feed', 'ci-watch', 'activity', 'top-holdings', 'transactions', 'structure', 'performance', 'arena', 'dividends', 'passive-income', 'tax-estimator', 'tax-harvester', 'net-worth', 'retirement', 'drip-sim', 'retrospective', 'backtester', 'risk-corr', 'mc-lab',
    'news', 'alert-settings', 'congress-insiders', 'ci-insiders', 'ci-congress', 'watchlist', 'research', 'screener', 'hedge-funds', 'profile', 'membership', 'studio', 'leaderboard', 'avatar', 'item', 'member', 'post', 'verify', 'cred-guide', 'coins-guide']) assert.ok(pages.has(moved[at] || at), at);
  assert.match(srcOf('app/12-research.js'), /\(\?:alerts\|congress-insiders\)\\\?t=/);
  // Pages that became part of another one in January 2027 open at their new place.
  assert.deepEqual(['screener', 'congress-insiders', 'tax-harvester', 'passive-income', 'drip-sim', 'retirement', 'mc-lab', 'backtester'].map(at => moved[at]), ['search', 'ci-insiders', 'gains', 'dividends', 'dividends', 'net-worth', 'net-worth', 'performance']);
  const opens = new Function(`return ${srcOf('app/14-actions.js').match(/openAt = at \|\| (\{[^}]*\})\[tabId\]/)[1]};`)(); assert.deepEqual(opens, { 'tax-harvester': 'gl-loss', 'passive-income': 'div-ahead', 'drip-sim': 'div-ahead', 'congress-insiders': 'strong' });
  // So do links to a part of a page: the part is on that page, and the page goes there once it's drawn.
  const all = code.map(x => x[1]).join('\n'), parts = [...all.matchAll(/data-page="([\w-]+)" data-at="([\w-]+)"/g)].map(m => [m[1], m[2]]); assert.ok(parts.length >= 2); assert.ok(srcOf('app/30-congress.js').includes("openAt === 'strong'"));
  for (const [page, part] of [...parts, ...Object.entries(opens).filter(([, x]) => x !== 'strong').map(([from, x]) => [moved[from], x])]) { const at = html.indexOf(`id="panel-${page}"`), on = html.slice(at, html.indexOf('<section id="panel-', at + 20)); assert.ok(on.includes(`id="${part}"`) && all.includes(`showPart('${part}')`), `${page}: ${part}`); }
});

test('Insider trades shows every trade or the strongest activity, and the old Insider activity address opens the second', () => {
  const src = srcOf('app/30-congress.js'), part = (name) => { const i = src.indexOf(`  function ${name}(`); assert.ok(i > 0, name); return src.slice(i, src.indexOf('\n  }', i) + 4); };
  const open = (openAt, { insView = 'trades', pro = true } = {}) => {
    const off = {}, did = [], CI = { insView }, job = (name) => () => { did.push(name); }, $ = (id) => ({ id, classList: { toggle: (c, on) => { off[id] = on; } } });
    const env = { $, CI, LINK_ONLY_TABS: new Set(['ci-insiders']), pro: () => pro, userId: () => null, pressGroup: (el, v) => { did.press = `${el.id} ${v}`; }, loadStatus() {}, drawDetail() {}, drawStatus() {}, drawKpis() {}, loadHold() {}, loadInsiders: job('trades'), drawSignals: job('ranking'), loadSignals: job('signals') };
    const left = new Function(...Object.keys(env), `let openAt = '${openAt}';\n${part('render')}\n${part('openInsiders')}\nrender('ci-insiders'); return openAt;`)(...Object.values(env)); return { off, did, left, view: CI.insView };
  };
  const list = open(''); assert.deepEqual([list.off, [...list.did], list.did.press], [{ 'ci-ins-trades': false, 'ci-ins-strong': true }, ['trades'], 'ci-ins-view trades']);
  for (const best of [open('strong'), open('', { insView: 'strong' })]) assert.deepEqual([best.off, [...best.did], best.did.press, best.view, best.left], [{ 'ci-ins-trades': true, 'ci-ins-strong': false }, ['ranking', 'signals'], 'ci-ins-view strong', 'strong', '']);
  assert.deepEqual([open('div-ahead').view, open('div-ahead').left], ['trades', 'div-ahead'], 'an address meant for another page is left alone'); assert.deepEqual([...open('strong', { pro: false }).did], [], 'part of Pro, both of them');
  const html = readFileSync(path.join(ROOT_DIR, 'index.html'), 'utf8'), page = html.slice(html.indexOf('id="panel-ci-insiders"'), html.indexOf('id="panel-ci-congress"')); for (const id of ['ci-ins-view', 'ci-ins-trades', 'ci-ins-strong', 'ci-ins-body', 'ci-sig-body', 'ci-kpis', 'ci-status', 'ci-detail']) assert.equal(page.split(`id="${id}"`).length, 2, id);
});

test('Three tabs: every page has a way in and a way back, and rankings are off the menus', () => {
  const src = srcOf('app/12-research.js'), html = readFileSync(path.join(ROOT_DIR, 'index.html'), 'utf8'), pages = [...html.matchAll(/id="panel-([\w-]+)"/g)].map(m => m[1]);
  const N = new Function('isPro', 'accountPlan', `let memberView = { name: 'sorrel' };\n${src.slice(src.indexOf('const NAV_GROUPS ='), src.indexOf('let homeView ='))}\n${lines('app/12-research.js', 'const groupOf =', 'const LINK_ONLY_TABS =', 'const offMenu =', 'const ACCOUNT_PAGES =', 'const isAccountPage =', 'const FROM_YOU =', 'const backOf =')}\n${src.slice(src.indexOf('const navOf ='), src.indexOf('// On a narrow screen the row of tabs scrolls'))}
    return { NAV_GROUPS, TAB_NAMES, groupOf, isAccountPage, backOf, navOf, ACCOUNT_PAGES, own: () => { memberView.name = 'me'; } };`)(() => false, { username: 'me' });
  // The same three on a computer and on a phone, in the same order.
  const tabs = (from, to) => [...html.slice(html.indexOf(from), html.indexOf(to, html.indexOf(from))).matchAll(/data-nav="([\w-]+)"/g)].map(m => m[1]), bar = tabs('class="tabbar', '</nav>');
  assert.deepEqual(tabs('class="hdr-nav"', '</nav>'), ['home', 'inbox', 'you']); assert.deepEqual(bar.filter(x => x !== 'search'), ['home', 'inbox', 'you']);
  // Every page is a tab, a tool with a name in one group, or a page of the account; every tool leads back to You or to Search.
  const tools = Object.values(N.NAV_GROUPS).flat(); assert.equal(new Set(tools).size, tools.length); assert.deepEqual(tools.sort(), Object.keys(N.TAB_NAMES).sort());
  for (const p of pages) { assert.ok(N.groupOf(p) ? !N.isAccountPage(p) : N.isAccountPage(p), p); assert.ok(['', 'home', 'inbox', 'you'].includes(N.navOf(p)), p); }
  for (const p of tools) { assert.ok(pages.includes(p), p); assert.equal(N.backOf(p), N.NAV_GROUPS.Markets.includes(p) ? 'search' : 'you'); }
  assert.deepEqual(['home', 'holdings', 'gains', 'hedge-funds', 'alert-settings', 'member', 'post', 'avatar', 'search'].map(N.navOf), ['home', 'you', 'you', '', 'inbox', 'home', 'home', 'you', '']); N.own(); assert.equal(N.navOf('member'), 'you', 'your own page is part of You');
  // One card for each group of tools on You, and a row on Search for each page about the market.
  const cards = [...srcOf('app/22c-you.js').match(/const YOU_CARDS = (.*);/)[1].matchAll(/\['([\w-]+)',/g)].map(m => m[1]), groups = Object.keys(N.NAV_GROUPS).filter(g => g !== 'Markets'); assert.deepEqual([...new Set(cards.map(N.groupOf))].sort(), groups.sort());
  const search = html.slice(html.indexOf('id="panel-search"'), html.indexOf('id="panel-holdings"')), gone = Object.keys(movedTabs()); for (const p of N.NAV_GROUPS.Markets) assert.ok(search.includes(`data-page="${p}"`), `${p} is on Search`);
  for (const p of gone) assert.ok(!N.groupOf(p) && !html.includes(`data-page="${p}"`), `no menu, card or row leads to ${p}`);
  // Rankings: their address works, but no menu, card or row leads there.
  assert.match(srcOf('app/14a-pages.js'), /^const SHOW_RANKS = false;/m); assert.ok(pages.includes('leaderboard')); assert.ok(!html.includes('data-page="leaderboard"') && !/openBoard\('/.test(html.slice(0, html.indexOf('id="panel-leaderboard"'))));
});

test('Search: every tool is found by its name and by what people call it, and only a whole word of a name comes before the stocks', () => {
  const nav = srcOf('app/12-research.js'), you = srcOf('app/22c-you.js'), html = readFileSync(path.join(ROOT_DIR, 'index.html'), 'utf8'), went = [];
  // The rows on You and Search, read from the page as the browser would.
  const rowsOf = (sel) => { const page = sel.match(/#panel-(\w+) /)[1], from = html.indexOf(`id="panel-${page}"`), part = html.slice(from, html.indexOf('</section>', html.indexOf('class="rows', from)));
    return [...part.slice(part.indexOf('class="rows')).matchAll(/<button ([^>]*)>([^]*?)<\/button>/g)].filter(m => m[2].includes('<b')).map(([, attrs, inner]) => { const b = inner.match(/<b[^>]*>([^]*?)<\/b>/)[1], cls = (attrs.match(/class="([^"]*)"/) || ['', ''])[1].split(' ');
      return { matches: (s) => s.split(', ').some(x => cls.includes(x.startsWith('.') ? x.slice(1) : '!hidden')), children: [], dataset: { says: (attrs.match(/data-says="([^"]*)"/) || [])[1] }, click: () => went.push((attrs.match(/data-page="([^"]*)"/) || [, b])[1]),
        querySelector: (x) => x === 'b' ? { innerHTML: b, firstChild: { textContent: b.split('<')[0] } } : inner.includes('<small>') ? { textContent: inner.match(/<small>([^<]*)/)[1] } : null }; }); };
  let news = false, messages = false, checklist = false, syndicate = false; const user = { user: null }, S = new Function('document', 'window', 'accountPlan', 'lineIcon', 'escapeHtml', `${nav.slice(nav.indexOf('const NAV_GROUPS ='), nav.indexOf('// Pages that became part of another one'))}\n${lines('app/12-research.js', 'const groupOf =')}\n${lines('app/22c-you.js', 'const YOU_CARDS =')}\n${you.slice(you.indexOf('const TOOL_SAYS ='), you.indexOf('function renderSearch()'))}
    return { findPlaces, TOOL_SAYS, NAV_GROUPS, TAB_NAMES };`)({ querySelectorAll: rowsOf }, { switchTab: (t, o) => went.push(o?.view || t), folioNews: { on: () => news }, folioDM: { on: () => messages }, folioFirsts: { ready: () => checklist, open: () => went.push('checklist') }, folioSyndicate: { there: () => syndicate, open: () => true, get: () => ({ name: 'Kitchen Table' }) } }, user, () => '', (x) => x);
  const names = (q) => S.findPlaces(q).map(x => x.title), top = (q) => { const [x] = S.findPlaces(q); assert.ok(x, q); went.length = 0; x.run(); return went[0]; };
  assert.deepEqual(names(''), ['Watchlist', 'Hedge funds', 'Trades by Congress', 'Insider trades', 'Research']); assert.deepEqual(names('ta'), []);
  const tools = Object.values(S.NAV_GROUPS).flat().filter(t => !S.NAV_GROUPS.Markets.includes(t)); assert.deepEqual(Object.keys(S.TOOL_SAYS).sort(), [...tools].sort()); for (const t of tools) assert.equal(top(S.TAB_NAMES[t]), t);
  for (const [q, page] of [['tax', 'tax-estimator'], ['dividend', 'dividends'], ['wash-sale', 'gains'], ['tax losses', 'gains'], ['rebalance', 'structure'], ['next 12 months', 'dividends'], ['debt', 'net-worth'], ['hedge', 'hedge-funds'], ['congress', 'ci-congress'], ['password', 'profile'], ['badges', 'profile'], ['membership', 'membership'], ['capital gains', 'gains'], ['long-term', 'gains'], ['gains and losses', 'gains'], ['notif', 'alert-settings'], ['avatar', 'avatar'], ['coins', 'coins-guide']]) assert.equal(top(q), page, q);
  assert.ok(S.findPlaces('tax')[0].sure); assert.ok(S.findPlaces('perf')[0].title === 'Performance' && !S.findPlaces('perf')[0].sure); assert.deepEqual(names('401(k)'), ['Edit accounts']); assert.deepEqual(names('***'), []); assert.deepEqual(names('home'), [], 'Home Depot, not a tab that is always in view');
  assert.ok(!names('log out').includes('Log out')); user.user = { id: 'me' }; assert.ok(names('log out').includes('Log out')); assert.ok(!names('studio').length, 'only once the row is shown');
  assert.ok(!names('fed').includes('Market news'), 'no news yet'); news = true; for (const q of ['fed', 'inflation', 'news', 'company announcements']) assert.equal(top(q), 'news', q);
  assert.deepEqual(names('checklist'), [], 'only while there’s one to finish'); checklist = true; for (const q of ['checklist', 'headlamp']) assert.equal(top(q), 'checklist', q);
  assert.ok(!names('messages').includes('Messages'), 'not before their database part is there'); messages = true; for (const q of ['messages', 'message', 'chat', 'private']) assert.equal(top(q), 'messages', q);
  assert.deepEqual(names('syndicate'), []); syndicate = true; for (const q of ['syndicate', 'kitchen']) assert.equal(top(q), 'syndicate', q);
});

test('Hide amounts: a member’s own money is covered on the cards on You too', () => {
  let hidden = false; const p = { dividendEvents: [{ ticker: 'KO', payDate: '2026-04-01', amount: 700.4, estimated: false }, { ticker: 'KO', payDate: '2026-11-01', amount: 3 }, { ticker: 'KO', payDate: '2025-11-01', amount: 900 }, { ticker: 'PG', payDate: '2026-05-01', amount: 50 }] };
  const you = srcOf('app/22c-you.js'), says = new Function('state', 'TODAY_STR', 'document', `${lines('app/02-helpers.js', 'const fmtUSD =', 'const MASK =', 'const privacyOn =')}\n${srcOf('app/02-helpers.js').match(/const fmtPx = [^]*?\n\};/)[0]}\n${you.slice(you.indexOf('const YOU_SAYS ='), you.indexOf('const putHtml ='))} return YOU_SAYS;`)({ selectedTickers: new Set(['KO']) }, '2026-12-24', { documentElement: { classList: { contains: () => hidden } } });
  assert.equal(says.dividends(p), '$703 in dividends this year'); hidden = true; assert.equal(says.dividends(p), '$••••• in dividends this year');
});

test('Insider alerts: the site says the rule the database follows, and nothing about Congress sells Pro', () => {
  const sql = readFileSync(path.join(ROOT_DIR, 'supabase/migrations/20270320000000_free_insider_alerts.sql'), 'utf8'), [, buy, sell] = sql.match(/case t\.code when 'P' then (\d+) else (\d+) end/), usd = (n) => `$${Number(n).toLocaleString('en-US')}`;
  assert.deepEqual([usd(buy), usd(sell)], ['$1,000', '$100,000']); const settings = plain(srcOf('app/30-congress.js').match(/Trades in the stocks I own<\/span>[^]*?<\/span><\/span>/)[0]);
  assert.ok(settings.includes(`their sales over ${usd(sell)} that weren’t planned ahead`), settings);
  const about = srcOf('app/16-account.js'), { cards, rows } = Function(`${about.slice(about.indexOf('const PLAN_CARDS ='), about.indexOf('// The plan alone decides Pro'))} return { cards: PLAN_CARDS, rows: PLAN_DIFFERENCES };`)();
  assert.ok(cards.free.some(c => /insider/.test(c.join()) && /Congress/.test(c.join())), 'free says both'); for (const x of [...cards.pro, ...rows]) assert.ok(!/Congress|politician/i.test(x.join()), x.join());
  assert.ok(!/Congress|politician/i.test(srcOf('app/30a-activity.js').match(/const proNoteHtml = [^\n]*/)[0]));
  const mail = readFileSync(path.join(ROOT_DIR, 'supabase/functions/admin/promo-email.ts'), 'utf8'); assert.ok(!/Congress|politician/i.test(mail));
});

test('The published site has every file the pages load, and none of the working files', () => {
  const read = (f) => readFileSync(path.join(ROOT_DIR, f), 'utf8'), listed = read('.github/workflows/site.yml').match(/SITE_FILES: (.+)/)[1].trim().split(/\s+/);
  listed.forEach(f => assert.ok(existsSync(path.join(ROOT_DIR, f)), `${f} is on the list but isn’t here`));
  ['index.html', '404.html', 'CNAME'].forEach(f => assert.ok(listed.includes(f), `${f} has to be published`)); // no page names these
  const built = readdirSync(path.join(ROOT_DIR, 'app')).filter(f => /\.(js|css)$/.test(f) && f !== 'vendor.js').map(f => `app/${f}`), text = ['index.html', '404.html', 'sw.js', 'manifest.webmanifest', ...built].map(read).join('\n').replace(/<!--[^]*?-->/g, '');
  // Anything at the top of the repository that a page names as a file or a folder has to be on the list.
  const named = (e) => { const name = e.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), folder = e.isDirectory(); return new RegExp('["\'(`=](https://folioanalyzer\\.com)?' + (folder || e.name.includes('.') ? '\\.?/?' : '\\.?/') + name + (folder ? '/' : '["\')`?#]')).test(text); };
  const missing = readdirSync(ROOT_DIR, { withFileTypes: true }).filter(e => !listed.includes(e.name) && e.name !== 'src' && named(e)).map(e => e.name); // the src/ in the pages is avatar/src/
  assert.deepEqual(missing, [], 'add these to SITE_FILES in .github/workflows/site.yml');
  ['supabase', 'scripts', 'src', 'tests', 'server', 'profiles', 'package.json'].forEach(f => assert.ok(!listed.includes(f), f));
});

test('Loading: files are kept only when they are the version they claim, and a lost file is retried', async () => {
  const read = (f) => readFileSync(path.join(ROOT_DIR, f), 'utf8'), page = read('index.html');
  for (const f of ['vendor.js', 'core.js', 'app.css']) {
    const tag = page.split('\n').find(l => l.includes(`app/${f}?v=`)), v = tag.match(/\?v=(\w+)/)[1];
    assert.ok(tag.includes('onerror="folioRetry()"'), `${f} is retried when it doesn’t arrive`);
    assert.ok(read(`app/${f}`).slice(0, 400).includes(v), `${f} says its version near the top, which sw.js looks for`);
  }
  for (const [, f, v] of read('app/core.js').slice(0, 600).matchAll(/(\w+):"(\w{10})"/g)) assert.ok(read(`app/${f}.js`).slice(0, 400).includes(v), f);
  // The worker itself, with a small stand-in for the browser's storage and the network.
  const box = new Map(), on = {}, net = new Map(); let down = false, asked = [];
  const href = (r) => new URL(r.url || r, 'https://x.test').href, reply = (text) => new Response(text, { headers: { date: new Date().toUTCString() } });
  const cache = { put: async (r, res) => { box.set(href(r), res); }, delete: async (r) => box.delete(href(r)), keys: async () => [...box.keys()].map(url => ({ url })), match: async (r) => box.get(href(r))?.clone() };
  const self = { location: { origin: 'https://x.test' }, addEventListener: (n, f) => { on[n] = f; }, registration: {}, clients: {}, skipWaiting() {} };
  new Function('self', 'caches', 'fetch', read('sw.js'))(self, { open: async () => cache, match: cache.match, keys: async () => [] }, async (r) => { asked.push(href(r)); if (down || !net.has(href(r))) throw new TypeError('offline'); return reply(net.get(href(r))); });
  const get = async (u, mode = 'no-cors', method = 'GET') => { let out, wait = []; on.fetch({ request: { url: href(u), mode, method }, respondWith: (p) => { out = p; }, waitUntil: (p) => wait.push(p) }); const text = out && await (await out).text(); await Promise.all(wait); return text; };
  net.set(href('/'), 'page 1'); ['a1', 'a2', 'a3'].forEach(v => net.set(href(`/app/core.js?v=${v}`), `/* ${v} */`)); net.set(href('/app/core.js?v=zz'), '/* a1 */');
  assert.equal(await get('/', 'navigate'), 'page 1'); assert.equal(await get('/app/core.js?v=a1'), '/* a1 */');
  down = true; assert.equal(await get('/', 'navigate'), 'page 1', 'opens without a connection'); assert.equal(await get('/app/core.js?v=a1'), '/* a1 */'); down = false;
  net.set(href('/'), 'page 2'); assert.equal(await get('/', 'navigate'), 'page 2', 'the newest page always comes first');
  assert.equal(await get('/app/core.js?v=zz'), '/* a1 */'); assert.ok(!box.has(href('/app/core.js?v=zz')), 'old code under a new address is not kept');
  await get('/app/core.js?v=a2'); await get('/app/core.js?v=a3'); assert.deepEqual([...box.keys()].filter(k => /core/.test(k)), ['a2', 'a3'].map(v => href(`/app/core.js?v=${v}`)), 'the newest two stay');
  asked = []; await get('/app/core.js?v=a3'); assert.deepEqual(asked, [], 'a kept file isn’t downloaded again');
  assert.equal(await get('https://data.test/rest/v1/profiles'), undefined, 'members’ data is left alone'); assert.equal(await get('/app/core.js?v=a3', 'cors', 'POST'), undefined);
});

test('link previews: safe text, no page for odd names, nothing about dollars', async () => {
  const { describe, leadOf, pageHtml, NAME } = await import('../scripts/link-previews/build.mjs');
  const m = { username: 'ana_1', name: '"><script>alert(1)</script>', returns: { '1Y': { p: 13.21, b: 10 } }, bench: 'S&P 500', top: [{ t: 'AAPL', w: 20 }], trust: { step: 2 } };
  assert.equal(describe(m), '+13.2% past year (S&P 500 +10.0%). Top holdings: AAPL. Calculated by Folio.');
  // A link never opens on a loss: the first range that's up, or the holdings alone.
  const bad = { '1Y': { p: -3.21, b: 10 }, ALL: { p: -1, b: 2 }, '3M': { p: -2, b: 1 }, '1M': { p: 2, b: -1 } };
  assert.equal(describe({ ...m, returns: bad }), '+2.0% past month (S&P 500 −1.0%). Top holdings: AAPL. Calculated by Folio.');
  assert.equal(describe({ ...m, returns: { '1Y': bad['1Y'] }, total: 4 }), 'Top holdings: AAPL. Calculated by Folio.'); assert.equal(leadOf({ total: -4 }), null); assert.equal(leadOf({ total: 4 }).words, 'total return');
  assert.equal(leadOf({ returns: { '1Y': { p: 4 }, ALL: { p: 4 } }, series: [['2026-06-01', 100], ['2026-12-01', 104]] }).key, 'ALL', 'six months isn’t a past year');
  assert.equal(describe({ username: 'ana_1' }), 'See this member’s profile on Folio.');
  const html = pageHtml(m, 'x.jpg');
  assert.equal(html.match(/<script>/g).length, 1);
  assert.match(html, /og:image" content="https:\/\/folioanalyzer\.com\/u\/ana_1\/x\.jpg"/);
  // The page sends people on to the profile, and a friend's invite code goes with them. The same goes for new names, through 404.html.
  const goes = (page, pathname, search, userAgent = 'Safari') => { let to = ''; new Function('location', 'navigator', page.match(/<script>([\s\S]*?)<\/script>/)[1])({ pathname, search, replace: (u) => { to = u; } }, { userAgent }); return to; };
  const lost = readFileSync(path.join(ROOT_DIR, '404.html'), 'utf8');
  for (const [page, at] of [[html, '/u/ana_1/'], [lost, '/u/ana_1']]) {
    assert.equal(goes(page, at, ''), '/#/u/ana_1');
    for (const q of ['?friend=abcd2345', '?x=1&friend=abcd2345', '?friend=abcd2345&x=1']) assert.equal(goes(page, at, q), '/?friend=abcd2345#/u/ana_1');
    for (const q of ['?friend=', '?friend=<b>', '?friend=abcd23456', '?afriend=abcd2345']) assert.equal(goes(page, at, q), '/#/u/ana_1');
  }
  assert.equal(goes(html, '/u/ana_1/', '', 'Discordbot/2.0'), '', 'a link checker stays for the picture');
  assert.deepEqual([goes(lost, '/v/ABCD-2345', ''), goes(lost, '/nope', ''), goes(lost, '/nope', '?friend=abcd2345')], ['/#/v/ABCD-2345', '/', '/?friend=abcd2345']);
  assert.match(html, /og:url" content="https:\/\/folioanalyzer\.com\/u\/ana_1\/"/); // the address Pages answers at, or Messenger loops
  const stays = new RegExp(html.match(/if \(!\/(.+?)\/i\.test/)[1], 'i');
  for (const ua of ['facebookexternalhit/1.1 Facebot Twitterbot/1.0', 'Mozilla/5.0 (compatible; Discordbot/2.0)']) assert.ok(stays.test(ua));
  for (const ua of ['Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) Safari/604.1 [FBAN/FBIOS]', 'Mozilla/5.0 (Windows NT 10.0) Chrome/143.0 Safari/537.36']) assert.ok(!stays.test(ua));
  for (const bad of ['../x', 'a/b', "a'b", '', 'A']) assert.equal(NAME.test(bad), false);
  const sql = readFileSync(path.join(ROOT_DIR, 'supabase/migrations/20270211000000_trust_and_owners.sql'), 'utf8');
  assert.match(sql, /revoke all on function public\.link_previews\(int, int\) from public, anon, authenticated/);
});

test('Discovery uses shared holdings and reports, with no example portfolio in the site', () => {
  const rank = new Function(cut('app/22h-discovery.js', 'matchPortfolios') + '\nreturn matchPortfolios;')();
  const mine = [{ ticker: 'AAA', weight: 35, annualDiv: 1 }, { ticker: 'BBB', weight: 65, annualDiv: 0 }];
  const ranked = rank([
    { username: 'private', top: [] },
    { username: 'outside', ret_1y: 900, top: [{ t: 'CCC', w: 99 }] },
    { username: 'shared', top: [{ t: 'BBB', w: 35 }] },
    { username: 'dividends', top: [{ t: 'AAA', w: 11 }] },
    { username: 'both', top: [{ t: 'BBB', w: 25 }, { t: 'AAA', w: 45 }] }
  ], mine, true);
  assert.deepEqual(ranked.map(x => x.m.username), ['both', 'dividends', 'shared', 'outside']);
  assert.equal(ranked[0].overlap, 60);
  assert.doesNotMatch(pageSource(), /data-example=|const PORTFOLIO_PRESETS|function openExample\(/);
  assert.match(srcOf('app/22h-discovery.js'), /rpc\('member_activity'/);
});

test('What-if changes scale with the holding, and discussion starter headings are never comments on their own', () => {
  const impact = new Function(cut('member/compare.js', 'positionImpact') + '\nreturn positionImpact;')();
  assert.equal(impact(10.7, -10), -1.07);
  assert.equal(impact(4, 30), 1.2);
  assert.equal(impact(0, 30), 0);
  const s = srcOf('member/thread.js');
  const check = new Function(s.slice(s.indexOf('const discussionPrompts'), s.indexOf('function threadComposer')) + '\nreturn hasDiscussionBody;')();
  assert.ok(!check('Portfolio update —  '));
  assert.ok(check('Portfolio update — A new filing changed my mind.'));
  assert.ok(check('What would change your mind?'));
});

test('Side menu: the same three tabs, one row marked, and your own page is never "recent"', () => {
  const html = readFileSync(path.join(ROOT_DIR, 'index.html'), 'utf8'), menu = html.slice(html.indexOf('id="side-menu"'), html.indexOf('id="side-recent"'));
  assert.deepEqual([...menu.matchAll(/data-nav="(\w+)"/g)].map(m => m[1]), ['home', 'inbox', 'syndicate', 'you']); assert.match(menu, /id="side-syndicate" data-nav="syndicate" class="hidden"/, 'only for who is in one');
  const tools = [...menu.matchAll(/data-page="([\w-]+)"/g)].map(m => m[1]); assert.deepEqual(tools, ['holdings', 'performance', 'dividends', 'tax-estimator', 'net-worth'], 'no rankings here');
  const button = (dataset) => ({ dataset, cur: 'false', setAttribute(k, v) { if (k === 'aria-current') this.cur = v; } }), navs = ['home', 'inbox', 'you'].map(nav => button({ nav })), pages = tools.map(page => button({ page }));
  const recent = { innerHTML: '', dataset: {}, contains: () => false, addEventListener() {}, querySelector() { return /aria-current="page"/.test(this.innerHTML) ? {} : null; }, querySelectorAll: () => [] };
  const els = { 'side-recent': recent, 'side-menu': { querySelectorAll: (s) => s.includes('page') ? pages : navs }, 'side-fold': { setAttribute() {}, addEventListener() {} } };
  const state = { activeTab: 'home', recents: ['KO', 'NVDA', 'AAPL', 'JNJ', 'O'], recentPeople: [{ u: 'jordan', name: 'Jordan' }, { u: 'lee', name: 'Lee <b>' }] }, RS = {}, memberView = {}; let saves = 0;
  const { drawSide, rememberMember } = new Function('document', 'window', 'state', 'RS', 'memberView', 'accountPlan', 'groupOf', 'escapeHtml', 'avatarImg', 'StorageEngine', `${srcOf('app/22i-side-menu.js')}\nreturn { drawSide, rememberMember };`)(
    { getElementById: (id) => els[id], activeElement: null, documentElement: { dataset: {} } }, { matchMedia: () => ({ matches: true, addEventListener() {} }) }, state, RS, memberView, { username: 'jordan' },
    (t) => ({ transactions: 'holdings', member: 'home' }[t] || (tools.includes(t) ? t : null)), (s) => String(s).replace(/</g, '&lt;'), () => '', { save: () => saves++ });
  drawSide('transactions'); assert.deepEqual(pages.filter(b => b.cur === 'page').map(b => b.dataset.page), ['holdings'], 'a page inside a tool marks the tool');
  assert.ok(!/jordan/.test(recent.innerHTML)); assert.match(recent.innerHTML, /Lee &lt;b>/); assert.equal(recent.innerHTML.match(/data-side-stock/g).length, 4);
  memberView.name = 'lee'; drawSide('member'); assert.match(recent.innerHTML, /data-side-member="lee" aria-current="page"/); assert.ok(pages.every(b => b.cur === 'false'));
  rememberMember('wren', { username: 'wren', display_name: '' }); assert.deepEqual(state.recentPeople.map(p => [p.u, p.name])[0], ['wren', '@wren']); rememberMember('lee', null); assert.ok(!state.recentPeople.some(p => p.u === 'lee')); assert.equal(saves, 2);
});

test('Your own page: tabs only for what works, and lists that say what each row is about', async () => {
  const make = async (answer, savedState = 'ready') => {
    const memberView = { name: 'jordan', main: 'comments', mine: {} }, asked = [], plain = (s) => String(s ?? '').replace(/</g, '&lt;');
    const api = new Function('memberView', 'window', 'supabaseClient', 'state', 'accountPlan', 'escapeHtml', 'fmtCount', 'quarterLabel', 'rowHtml', 'pics', 'blankHtml', 'skeletonHtml', 'visIcon', 'VIS_ICONS', 'feedPostHtml', 'renderMember', 'memberActivityHtml', `${srcOf('member/mine.js')}\nreturn { myPageHtml, myPageAsk };`)(
      memberView, { showToast() {}, folioCompare: { savedState: () => savedState, saved: () => [], loadSaved() {} } }, { rpc: async (fn, a) => { asked.push([fn, a.p_what, a.p_before]); return answer(fn, a); } }, { activeTab: 'member' }, { username: 'jordan' }, plain, String, () => 'Q3 2026',
      (r) => `{${r.title}|${plain(r.text)}|${r.why?.[0] || ''}}`, { face: () => '', stock: () => '', icon: () => '' }, (o) => `[${o.title}]`, () => '[loading]', () => '', {}, (p) => `<${p.username}>`, () => {}, () => '');
    const data = { username: 'jordan', display_name: 'Jordan' }; api.myPageHtml(data); await new Promise(r => setTimeout(r, 5));
    return { memberView, asked, html: () => api.myPageHtml(data), tabs: () => [...api.myPageHtml(data).tabs.matchAll(/data-my-page="(\w*)"/g)].map(m => m[1]) };
  };
  const post = { id: 9, username: 'lee', display_name: 'Lee', items: [{ k: 'sell', t: 'KO' }] };
  const ok = await make(() => ({ data: { rows: [{ id: 1, at: '2026-12-01', body: '<i>hi', votes: 2, replies: 1, post }, { id: 2, at: '2026-12-01', body: 'gone', votes: 0, replies: 0 }], next: null }, error: null }));
  assert.deepEqual(ok.tabs(), ['', 'posts', 'comments', 'saved', 'hidden', 'upvoted']); const html = ok.html().html;
  assert.match(html, /Only you see this/); assert.match(html, /Lee’s KO sale/); assert.match(html, /&lt;i>hi\|2 upvotes · 1 reply/); assert.match(html, /shared anymore/);
  ok.memberView.main = ''; assert.equal(ok.html().html, null, 'the overview is the page itself');
  const old = await make(() => ({ data: null, error: { code: 'PGRST202' } }), 'missing'); assert.deepEqual(old.tabs(), ['', 'posts', 'hidden'], 'before the database part is there'); assert.equal(old.html().html, null);
  const down = await make(() => ({ data: null, error: { message: 'down' } })); assert.match(down.html().html, /didn’t load/);
});

test('People to follow: at most three, the ones most like you first, each with a reason, and Congress amounts in short', async () => {
  const like = (username, n) => ({ username, display_name: username, kind: 'like', shared: ['KO', 'NVDA'], shared_n: n, overlap: 30, ret: 12 }), owns = (username) => ({ username, display_name: username, kind: 'owns', shared: ['KO'], shared_n: 1, overlap: 8, ret: null });
  const p = activityPage({ feed: [], compare: {}, alike: [like('ann', 4), like('bea', 3), like('cy', 2), owns('dee')] }); await p.open(); const side = p.html('home-side'), said = plain(side);
  assert.deepEqual([...side.matchAll(/data-feed-follow="(\w+)"/g)].map(m => m[1]), ['ann', 'bea', 'dee']);
  assert.match(said, /People to follow \[foo\] ann You share 4 investments .*dee Also owns KO .*Why these people\?.*ann You both hold KO, NVDA and 2 more\. 30% of your two portfolios is the same\./);
  const amount = (text) => plain(new Function('esc', 'money', `${srcOf('app/30-congress.js').match(/  const amount = \(t\) => [^]*?\n[^\n]*\};/)[0]}\nreturn amount;`)(String, (n) => n >= 1e6 ? `$${(n / 1e6).toFixed(1)}M` : `$${Math.round(n / 1e3)}K`)({ amount_text: text }));
  assert.deepEqual(['$1,001 - $15,000', '$1,000,001 - $5,000,000', 'Over $50,000,000', '', null].map(amount), ['$1K–$15K', '$1M–$5M', 'Over $50,000,000', '—', '—']);
  // A headline keeps its arrow next to its last word, and stays safe with odd ones.
  const title = new Function('escapeHtml', 'lineIcon', `${lines('app/02-helpers.js', 'const outTitle =')}\nreturn outTitle;`)((x) => x.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;'), () => '[arrow]');
  assert.match(title('https://a.b/?x="1"', 'Raises its <b>outlook</b> '), /^<a href="https:\/\/a\.b\/\?x=&quot;1&quot;"[^>]*>Raises its <span class="whitespace-nowrap">&lt;b>outlook&lt;\/b>\[arrow\]<\/span>/);
});

// ---- Dividends, what each stock made, and the watchlist, worked out from made-up trades on a fixed day ----
// trades: [ticker, date, shares, price, more]. paid: a stock's dividends as [date, amount], or null when its history isn't loading.
// more: code of another page that needs the same numbers, and the names to get back from it.
function moneyPage({ today = '2026-12-24', trades = [], paid = {}, prices = {}, out = [], range = 'YTD', hidden = false, more = { code: '', names: '' } } = {}) {
  const els = new Map(), toasts = [], box = (id) => els.get(id) || els.set(id, { id, textContent: '', innerHTML: '', dataset: {}, off: false, classList: { toggle(c, on) { if (c === 'hidden') box(id).off = on; } } }).get(id);
  const document = { getElementById: box, querySelectorAll: () => [], documentElement: { classList: { contains: () => hidden } } }, window = { showToast: (...a) => toasts.push(a), folioReturn: { now: () => null } };
  const sum = (list, f) => [...list].reduce((t, x) => t + (f ? f(x) : x), 0), group = (list, f) => { const m = new Map(); for (const x of list) m.set(f(x), [...(m.get(f(x)) || []), x]); return m; };
  const source = pageSource(), engine = source.slice(source.indexOf('const fmtUSD = (n) =>'), source.indexOf('function renderKPIs(pData)')).replace(/const TODAY_STR = [^\n]*/, `const TODAY_STR = '${today}';`);
  const page = new Function('window', 'document', 'localStorage', 'fetch', 'd3', 'MARKET_DATA_FUNCTION_URL', 'STOCK_QUOTES_FUNCTION_URL', 'SUPABASE_KEY', 'location', 'incomeBars', 'updateAll', 'fetchLiveStockPrices', 'signPct', `${engine}
    blankNote = (_, note) => { blank = note?.title || ''; };
    const setPressed = () => {}; let blank = '', divBy = 'stock';\nconst showPart = (id) => { shown.push(id); }, shown = [];\n${cut('app/09-income.js', 'dividendRows', 'renderDividends', 'drawDividendsAhead')}\n${cut('app/08-portfolio.js', 'renderAttribution', 'getDateBucket', 'renderTransactions', 'planRebalance', 'renderRebalancer')}\n${lines('app/08-portfolio.js', 'const targetOf =')}
    ${lines('app/09-income.js', 'const NO_DIVIDENDS =')}\n${lines('app/07-overview.js', 'const addCostHtml =')}\nconst txStatusPill = () => '';
    ${['scaleRebalanceTargets', 'updateRebalanceTarget', 'toggleBucket'].map(n => srcOf('app/14-actions.js').match(new RegExp(`window\\.${n} = [^]*?\\n};`))[0]).join('\n')}
    ${srcOf('app/22c-you.js').match(/const YOU_SAYS = [^]*?\n};/)[0]}\n${lines('app/22c-you.js', 'const putHtml =')}
    ${srcOf('app/14-actions.js').match(/window\.addWatchlistTicker = [^]*?\n};/)[0]}\n${srcOf('app/14-actions.js').match(/window\.loadWatchlistPack = [^]*?\n};/)[0]}
    ${more.code}
    return { state, SECURITY_META, computePortfolio, computeNotifications, dividendsAhead, justMissed, dividendRows, renderDividends, renderAttribution, renderTransactions, renderRebalancer, YOU_SAYS, shown, by: (v) => { divBy = v; }, blank: () => blank, ${more.names} };`)(
    window, document, { getItem: () => null, setItem() {}, removeItem() {} }, async () => ({ ok: false }), { sum, group, max: (list, f) => Math.max(...list.map(f)) }, '', '', '', { hostname: 'folioanalyzer.com' }, () => {}, () => {}, () => {}, (n) => `${n}%`);
  page.state.transactions = trades.map(([ticker, date, shares, price = 50, more = {}], i) => ({ id: i + 1, ticker, date, action: shares < 0 ? 'Sell' : 'Buy', shares: Math.abs(shares), price, ...more }));
  page.state.selectedTickers = new Set(trades.map(t => t[0]).filter(t => !out.includes(t))); page.state.divRange = range;
  for (const [t, list] of Object.entries(paid)) if (list) page.state.historyCache[`${t}:5y:1d`] = { data: { bars: ['2026-12-21', '2026-12-22', '2026-12-23'].map(date => ({ date, close: 50 })), dividends: list.map(([date, amount]) => ({ date, amount })) } };
  for (const t of new Set(trades.map(x => x[0]))) page.SECURITY_META[t] = { ...page.SECURITY_META[t], price: prices[t] ?? 50, live: true };
  return Object.assign(page, { window, toasts, box, text: (id) => plain(box(id).innerHTML || box(id).textContent), draw: () => { const port = page.computePortfolio(); page.renderDividends(port); return port; } });
}
const KO_2026 = [['2025-12-01', .5], ['2026-03-13', .5], ['2026-06-12', .5], ['2026-09-15', .5], ['2026-12-01', .5]];

test('Dividends: shares count when they were owned before the cut-off day, and a near miss says what it missed', () => {
  const rows = (o) => { const p = moneyPage(o), port = p.computePortfolio(); return Object.fromEntries(p.dividendRows(port, '2026-01-01').map(r => [r.t, r])); };
  // Bought the day before the cut-off day it counts; on that day, or up to three days later, it says what was missed; after that it's just a later purchase.
  const on = (date) => rows({ trades: [['KO', date, 100]], paid: { KO: KO_2026 } }).KO;
  assert.deepEqual([on('2026-11-30').kind, on('2026-11-30').usd, on('2026-11-30').ask], ['paid', 50, null]);
  assert.match(plain(on('2026-12-01').ask.say), /^The 100 shares bought on Dec 1, the cut-off day, just missed \$50\.00\. Bought earlier\?$/); assert.match(on('2026-12-01').ask.act, /data-fix-date="1".*Fix the date/);
  assert.match(plain(on('2026-12-04').ask.say), /bought on Dec 4, after the cut-off day, Dec 1, just missed \$50\.00/);
  const late = on('2026-12-05'); assert.equal(late.ask, null); assert.match(plain(late.say), /^You bought it on Dec 5, after its last cut-off day, Dec 1\. Next: ≈ \$50\.00 in March\.$/);
  // A stock that did pay only mentions a miss that makes a difference: a tenth of what it paid, and at least $10.
  const more = (n) => rows({ trades: [['KO', '2025-01-02', 100], ['KO', '2026-12-01', n]], paid: { KO: KO_2026 } }).KO; assert.equal(more(30).ask, null, '$15 next to $200'); assert.equal(more(60).ask.usd, 30); assert.equal(more(60).usd, 200);
  // No purchase date: it counts from the day it was added, and asks for the date. Left out: says how much isn't counted. No dividends at all: one line.
  const x = rows({ trades: [['O', '2026-12-20', 10, 50, { dateUnknown: true }], ['KO', '2025-01-02', 100], ['BRK-B', '2025-01-02', 1], ['PEP', '2026-02-02', 5]], paid: { O: [['2026-10-30', .27], ['2026-11-28', .27]], KO: KO_2026, 'BRK-B': [], PEP: null }, out: ['KO'] });
  assert.match(plain(x.O.ask.say), /^There’s no purchase date, so Folio counts from the day you added it, Dec 20\.$/); assert.match(x.O.ask.act, /Add the date/);
  assert.deepEqual([x.KO.kind, x.KO.usd, x.KO.ask.usd], ['out', 200, 200]); assert.match(x.KO.ask.act, /data-div-count="KO"/);
  assert.equal(x['BRK-B'].never, true); assert.equal(x['BRK-B'].ask, null);
  assert.equal(moneyPage({ trades: [['KO', '2026-12-01', 100]], paid: { KO: KO_2026 } }).justMissed('KO', [{ id: 1, date: '2026-12-01', shares: 1, dateUnknown: true }], '2026-01-01').length, 0, 'a date we made up ourselves is no near miss');
});

test('Dividends: the page, the card on You and the list under it say the same, and hidden amounts stay hidden', () => {
  const trades = [['KO', '2025-01-02', 100], ['O', '2026-12-01', 100]], paid = { KO: KO_2026, O: [['2026-10-30', .27], ['2026-12-01', .27]] };
  const p = moneyPage({ trades, paid }), port = p.draw();
  assert.equal(p.text('div-kpi-cash'), '$200.00'); assert.equal(p.text('div-kpi-when'), 'This year so far, 4 payments'); assert.equal(p.YOU_SAYS.dividends(port), '$200 in dividends this year');
  assert.match(p.text('div-check'), /^O may be missing \$27\.00 here\. See why$/); assert.ok(!p.box('div-check').off);
  assert.match(p.text('div-payments-list'), /KO 4 payments \$200\.00 .*O \$0\.00 The 100 shares bought on Dec 1, the cut-off day, just missed \$27\.00\. Bought earlier\? Fix the date/);
  p.by('month'); p.draw(); assert.match(p.text('div-payments-list'), /^December 2026 1 payment \$50\.00 KO .*September 2026/);
  // Nothing missing: no note. Nothing paid yet: the list says why, and the card says what's next.
  const fine = moneyPage({ trades: trades.slice(0, 1), paid }); fine.draw(); assert.ok(fine.box('div-check').off);
  const fresh = moneyPage({ trades: [['KO', '2026-12-10', 100]], paid }), early = fresh.draw(); assert.equal(fresh.YOU_SAYS.dividends(early), '≈ $50 in March'); assert.equal(fresh.blank(), 'Nothing growing here yet'); assert.equal(fresh.text('div-list-title'), 'Why nothing yet'); assert.ok(!fresh.box('div-ledger').off);
  // Yearly rates stand in while the real history isn't loading, and every total says so.
  const guess = moneyPage({ trades: trades.slice(0, 1), paid: { KO: null } }); guess.SECURITY_META.KO.annualDiv = 2; const about = guess.draw(); assert.match(guess.text('div-kpi-cash'), /^≈ \$200\.00$/); assert.match(guess.YOU_SAYS.dividends(about), /^≈ \$200 in dividends/); assert.match(guess.text('div-source'), /estimated from yearly rates/);
  const covered = moneyPage({ trades, paid, hidden: true }); covered.draw(); for (const id of ['div-kpi-cash', 'div-kpi-avg', 'div-kpi-next', 'div-check', 'div-payments-list']) assert.doesNotMatch(covered.text(id), /\$(200|50|27|16)\b/, id);
});

test('What drove your return adds up to the total on Holdings, sold stocks and dividends included', () => {
  const trades = [['KO', '2025-01-02', 100, 40], ['PEP', '2025-01-02', 10, 100], ['PEP', '2026-03-02', -10, 130], ['O', '2025-01-02', 20, 60]], paid = { KO: KO_2026, PEP: [], O: [] };
  const points = (p) => [...p.box('perf-attribution-list').innerHTML.matchAll(/([+-]?[\d.]+) pts/g)].reduce((sum, m) => sum + Number(m[1]), 0);
  for (const withDividends of [true, false]) {
    const p = moneyPage({ trades, paid, prices: { KO: 50, O: 55 } }); p.state.settings.includeDividends = withDividends;
    const port = p.computePortfolio(); p.renderAttribution(port);
    // 100 KO up $10, 10 PEP sold $30 higher, 20 O down $5, and five dividends of 50 cents on 100 KO, for $6,200 paid.
    const made = 1000 + 300 - 100 + (withDividends ? 250 : 0); assert.ok(Math.abs(port.investmentProfit - made) < 1e-6, `${port.investmentProfit}`);
    assert.ok(Math.abs(points(p) - made / 6200 * 100) < .02, `${points(p)}`); assert.equal(p.text('perf-attr-total'), `+${(made / 6200 * 100).toFixed(2)}% on what you paid`);
    assert.match(p.text('perf-attribution-list'), /PEP Sold \+\$300\.00/); assert.match(p.text('perf-attr-sub'), withDividends ? /dividends included/ : /without dividends/);
    assert.equal(p.YOU_SAYS.holdings(port), `+$${made.toLocaleString('en-US')} in all`, 'and the card on You says that total');
  }
});

test('Watchlist: a new stock has no buy price until its owner picks one, and a ready-made list has what its button says', () => {
  const p = moneyPage(); p.window.addWatchlistTicker('ko'); for (const b of readFileSync(path.join(ROOT_DIR, 'index.html'), 'utf8').matchAll(/loadWatchlistPack\('(\w+)'\)"[^>]*>[^:<]*: ([^<]+)</g)) {
    p.window.loadWatchlistPack(b[1]); for (const t of b[2].split(', ')) assert.ok(p.state.watchlist.some(w => w.ticker === t), `${t} is on the button but not in the list`);
  }
  assert.ok(p.state.watchlist.length > 12); assert.ok(p.state.watchlist.every(w => w.targetPrice === 0)); assert.equal(new Set(p.state.watchlist.map(w => w.ticker)).size, p.state.watchlist.length);
  // So an alert about a buy price is always about a price they set themselves.
  for (const w of p.state.watchlist) p.SECURITY_META[w.ticker] = { ...p.SECURITY_META[w.ticker], price: 60, live: true };
  const hits = () => p.computeNotifications(p.computePortfolio()).filter(a => a.id.startsWith('wl-hit')); assert.equal(hits().length, 0);
  p.state.watchlist.find(w => w.ticker === 'KO').targetPrice = 65; assert.deepEqual(hits().map(a => a.title), ['KO is at your buy price ($65.00)']); assert.match(hits()[0].desc, /It’s \$60\.00 now\. The buy price on your watchlist is \$65\.00\./);
});

test('Rebalance planner: it suggests and saves nothing until someone asks, and a plan adds up', () => {
  const p = moneyPage({ trades: [['KO', '2025-01-02', 60], ['PEP', '2025-01-02', 20], ['O', '2025-01-02', 20]] }), port = p.computePortfolio(), plan = () => { p.renderRebalancer(port); return [p.text('reb-status'), p.text('reb-table-body'), p.text('reb-footer')]; };
  p.box('reb-cash-input').value = ''; p.box('reb-no-sell').checked = false;
  let [status, rows, footer] = plan(); assert.equal(status, ''); assert.equal(footer, ''); assert.doesNotMatch(rows, /Buy|Sell/); assert.equal(rows.match(/On target/g).length, 3); assert.deepEqual(p.state.targetWeights, {}, 'opening it saves nothing');
  // New money at today's mix: each gets its share of it, nothing is sold.
  p.box('reb-cash-input').value = '1000'; [status, rows, footer] = plan(); assert.match(status, /^100% Targets add up to 100% of \$6,000\.00 \(holdings plus \$1,000\.00/); assert.match(footer, /^Buy \$1,000\.00 · Sell \$0\.00 · Cash left \$0\.00/);
  p.box('reb-cash-input').value = '';
  // One target typed: the others keep today's share, so it's over until it's scaled. An emptied box goes back to today's share.
  p.window.updateRebalanceTarget('PEP', '40'); assert.deepEqual(p.state.targetWeights, { PEP: 40 }); [status, rows, footer] = plan(); assert.match(status, /^120\.0% Your targets add up to 120\.0%, 20\.0 points more/); assert.doesNotMatch(rows, /Buy|Sell/); assert.equal(footer, '');
  p.window.scaleRebalanceTargets(); [status, rows, footer] = plan(); assert.ok(Math.abs(Object.values(p.state.targetWeights).reduce((a, b) => a + b, 0) - 100) < 1e-9); assert.match(footer, /^Buy \$666\.67 · Sell \$666\.67/);
  for (const t of ['KO', 'PEP', 'O']) p.window.updateRebalanceTarget(t, ''); assert.deepEqual(p.state.targetWeights, {}); assert.equal(plan()[2], '');
});

test('Transactions: the newest trades show without a click, and each group opens and closes on its own', () => {
  const p = moneyPage({ trades: [['KO', '2026-12-03', 1], ['PEP', '2026-11-03', 20], ['PEP', '2026-11-20', -5], ['O', '2024-01-02', 20]] }), say = () => { p.renderTransactions(); return p.text('tx-groups-container'); };
  Object.assign(p.state, { txFilterSearch: '', txFilterAction: 'all', txGroupMode: 'date' }); p.state.transactions.forEach(t => { t.collapsed = true; });
  let text = say(); assert.match(text, /This month 1 buy in 1 stock · Dec 3, 2026 KO · Buy · 1 share Dec 3, 2026/); assert.match(text, /Last month 1 buy, 1 sell in 1 stock · Nov 3, 2026 – Nov 20, 2026/); assert.doesNotMatch(text, /PEP · /); assert.equal(p.box('btn-tx-toggle-all').textContent, 'Close all');
  p.window.toggleBucket('Last month'); text = say(); assert.match(text, /PEP · Buy · 20 shares .*each · \$1,000\.00 in all/); assert.match(text, /KO · Buy/);
  p.window.toggleBucket('This month'); p.window.toggleBucket('Last month'); text = say(); assert.doesNotMatch(text, /KO · Buy|PEP · Buy/, 'closed stays closed'); assert.equal(p.box('btn-tx-toggle-all').textContent, 'Open all');
  p.state.txFilterSearch = 'zzz'; assert.equal(say(), 'No trades match these filters.');
});

test('The next 12 months: a month brings what it brought in the past year, and the total is the one on Holdings', () => {
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'], monthly = Array.from({ length: 13 }, (_, i) => [`${i < 1 ? 2025 : 2026}-${String(i || 12).padStart(2, '0')}-28`, .27]);
  // The tiles in order, as [month, year or '', amount, who pays].
  const tiles = (p) => [...p.box('div-ahead').innerHTML.matchAll(/<li[^>]*><span>(\w+)(?: <small>(\d+)<\/small>)?<\/span><b>([^<]*)<\/b>.*?<small title="[^"]*">([^<]*)<\/small><\/li>/gs)].map(m => [m[1], m[2] || '', m[3], m[4]]);
  const p = moneyPage({ trades: [['KO', '2025-01-02', 100, 40], ['O', '2025-01-02', 100, 50], ['BRK-B', '2025-01-02', 1, 50]], paid: { KO: KO_2026, O: monthly.slice(0, 12), 'BRK-B': [] } }), port = p.draw(), t = tiles(p);
  assert.deepEqual(t.map(x => x[0]), MONTHS, 'twelve full months from the next one on'); assert.deepEqual(t.map(x => x[1]), ['2027', ...Array(11).fill('')]);
  assert.deepEqual(t.map(x => x[2]), MONTHS.map(m => ['Mar', 'Jun', 'Sep', 'Dec'].includes(m) ? '$77' : '$27')); assert.deepEqual([t[2][3], t[3][3]], ['KO and O', 'O'], 'the biggest payer first');
  const year = port.selectedOpen.reduce((n, h) => n + h.shares * h.annualDiv, 0); assert.ok(Math.abs(year - 524) < 1e-9); assert.match(p.text('div-ahead'), /^The next 12 months ≈ \$524\.00 from January on, if everything you own pays what it paid in the past year\. That’s 5\.79% a year on what you paid\. Jan 2027 \$27/);
  // “Next, estimated” at the top is the same number as its month here.
  const ko = moneyPage({ trades: [['KO', '2025-01-02', 100]], paid: { KO: KO_2026 } }); ko.draw(); assert.deepEqual([ko.text('div-kpi-next'), ko.text('div-kpi-ahead')], ['≈ $50.00', 'In March']); assert.deepEqual(tiles(ko)[2], ['Mar', '', '$50', 'KO']); assert.deepEqual(tiles(ko)[0], ['Jan', '2027', '–', 'No payments']);
  const june = moneyPage({ today: '2026-06-10', trades: [['KO', '2025-01-02', 100]], paid: { KO: KO_2026 } }); june.draw(); assert.deepEqual(tiles(june).map(x => x[0]), [...MONTHS.slice(6), ...MONTHS.slice(0, 6)]); assert.deepEqual(tiles(june).map(x => x[1]).filter(Boolean), ['2026', '2027'], 'the year on the first one and on January');
  // A payment that comes some days earlier or later than a year ago is never counted twice or missed, whatever day it is. Nor are those that pay every month or every week.
  const perYear = (today, list) => { const x = moneyPage({ today, trades: [['X', '2025-01-02', 1]], paid: { X: list } }); return x.computePortfolio().selectedOpen[0].annualDiv; }, days = Array.from({ length: 40 }, (_, i) => new Date(Date.UTC(2026, 10, 15) + i * 864e5).toISOString().slice(0, 10));
  for (const before of ['2025-11-24', '2025-11-28', '2025-12-05', '2025-12-09']) for (const today of days) assert.equal(perYear(today, [[before, .5], ...KO_2026.slice(1)]), 2, `${before}, seen on ${today}`);
  const every = (step, n) => Array.from({ length: n }, (_, i) => [new Date(Date.UTC(2026, 11, 28) - i * step * 864e5).toISOString().slice(0, 10), 1]).reverse(); for (const today of days) { assert.ok(Math.abs(perYear(today, every(30.4, 30)) - 12) <= 1, today); assert.ok(Math.abs(perYear(today, every(7, 120)) - 52) <= 1, today); }
  assert.equal(perYear('2026-12-24', [['2024-06-01', 1], ['2025-06-01', 1]]), 0, 'it stopped paying'); assert.equal(perYear('2027-06-20', [['2025-06-03', 2], ['2026-06-03', 2]]), 2, 'paid once a year, and a little late this time');
  // Until its history has loaded: the yearly rate, every three months. Nothing that pays: no card. Left out or hidden: as everywhere else.
  const guess = moneyPage({ trades: [['KO', '2025-01-02', 100]], paid: { KO: null } }); guess.SECURITY_META.KO.annualDiv = 2; guess.draw(); assert.deepEqual(tiles(guess).filter(x => x[2] !== '–').map(x => [x[0], x[2]]), [['Feb', '$50'], ['May', '$50'], ['Aug', '$50'], ['Nov', '$50']]);
  const none = moneyPage({ trades: [['BRK-B', '2025-01-02', 1]], paid: { 'BRK-B': [] } }); none.draw(); assert.deepEqual([none.box('div-ahead').off, none.text('div-ahead')], [true, '']); assert.ok(!p.box('div-ahead').off); assert.ok(p.shown.includes('div-ahead') && none.shown.includes('div-ahead'), 'an old link to Income plan lands here');
  const some = moneyPage({ trades: [['KO', '2025-01-02', 100], ['O', '2025-01-02', 100]], paid: { KO: KO_2026, O: monthly }, out: ['O'] }); some.draw(); assert.match(some.text('div-ahead'), /≈ \$200\.00/); const covered = moneyPage({ trades: [['KO', '2025-01-02', 100]], paid: { KO: KO_2026 }, hidden: true }); covered.draw(); assert.doesNotMatch(covered.text('div-ahead'), /\$\d/);
  const gaps = moneyPage({ trades: [['KO', '2025-01-02', 100, 0]], paid: { KO: KO_2026 } }); gaps.draw(); assert.doesNotMatch(gaps.text('div-ahead'), /what you paid/, 'what was paid isn’t known');
});

test('Numbers that round to zero have no sign and no color', () => {
  const { fmtPx, fmtPct, pctText, toneCls } = new Function(`${['fmtPx', 'fmtPct'].map(n => srcOf('app/02-helpers.js').match(new RegExp(`const ${n} = [^]*?\\n};`))[0]).join('\n')}\n${lines('app/12-research.js', 'const pctText =', 'const toneCls =')} return { fmtPx, fmtPct, pctText, toneCls };`)();
  assert.deepEqual([-.001, -.004, -.006, 0, 1234.5].map(fmtPx), ['$0.00', '$0.00', '-$0.01', '$0.00', '$1,234.50']);
  assert.deepEqual([fmtPct(-.00001, true), fmtPct(.00004, true), fmtPct(-.00006, true), fmtPct(.02, true)], ['0.00%', '0.00%', '-0.01%', '+2.00%']);
  assert.deepEqual([pctText(-.0004, 1), pctText(.0004, 1), pctText(-.0006, 1), pctText(.0006, 1)], ['0.0%', '0.0%', '-0.1%', '+0.1%']);
  assert.deepEqual([toneCls(-.0004, 1), toneCls(.0004, 1), toneCls(-.0006, 1), toneCls(.0006, 1), toneCls(-.0004)], ['', '', 'fx-down', 'fx-up', 'fx-down']);
});

// ---- Foo's tours and first questions ----
const tourPages = () => srcOf('app/10a-tours.js').match(/const PAGES = new Set\(\[([^\]]+)\]/)[1].match(/[\w-]+/g);
const allTours = (more = {}, out = 'TOURS') => { const w = { user: null, trades: [], member: 'someone', found: [], ...more }; return new Function('document', 'tourFind', 'accountPlan', 'state', 'memberView', 'window', `const hdTicker = '', hd = () => ({ value: '' }), stockPageCode = () => {};
  ${srcOf('tour/stops.js').replace(/^const topOf = \(s\) => [^,]*,/m, `let below = 0; const topOf = () => ${w.upsideDown ? '--below' : '0'},`)}\nreturn ${out};`)({ querySelector: () => null, getElementById: () => null }, () => w.found, { user: w.user, username: 'me' }, { transactions: w.trades }, { data: { username: w.member } }, {}); };
test('Tours: every page that has one is there, and it talks about things that exist, in a few plain words', () => {
  const html = readFileSync(path.join(ROOT_DIR, 'index.html'), 'utf8'), others = [...scriptFiles().filter(f => !f.startsWith('src/tour/')), 'avatar/studio.js'].map(f => readFileSync(path.join(ROOT_DIR, f), 'utf8')).join('\n'), code = srcOf('tour/stops.js').replace(/^\s*\/\/.*$/gm, '');
  assert.deepEqual(Object.keys(allTours()).filter(k => !['start', 'joined'].includes(k)).sort(), [...tourPages()].sort()); for (const id of tourPages()) assert.ok(html.includes(`id="panel-${id}"`), id);
  // What it lights up. A renamed part would quietly drop out of the tour.
  const made = (kind) => new Set([...(html + others).matchAll(new RegExp(`\\b${kind}=\\\\?["']([^"']+)`, 'g'))].flatMap(m => m[1].split(/[\s$]+/)));
  const ids = made('id'), classes = new Set([...made('class'), ...[...others.matchAll(/className = '([^']+)'/g)].flatMap(m => m[1].split(' '))]), parts = [...code.matchAll(/(?:at|act|tap): (?:\[([^\]]+)\]|'([^']+)')|(?:cardOf|querySelector|tourFind)\('([^']+)'\)|getElementById\('([^']+)'\)|TAB_YOU = '([^']+)'/g)].flatMap(m => m[4] ? [`#${m[4]}`] : m[1] ? m[1].match(/'([^']+)'/g).map(x => x.slice(1, -1)) : [m[2] || m[3] || m[5]]);
  assert.ok(parts.length > 80, `${parts.length} parts looked at`);
  for (const part of parts) {
    for (const [, id] of part.matchAll(/#([\w-]+)/g)) assert.ok(ids.has(id) || new RegExp(`id = '${id}'`).test(others), `${part}: #${id}`);
    for (const [, c] of part.replace(/\[[^\]]*\]/g, '').matchAll(/\.([a-z][\w-]*)/g)) assert.ok(classes.has(c), `${part}: .${c}`);
    for (const [, name, value] of part.matchAll(/\[(data-[\w-]+)(?:="([\w-]+)")?\]/g)) assert.ok((html + others).includes(value ? `${name}="${value}"` : name), `${part}: ${name}`);
  }
  for (const w of [{}, { user: { id: 'me' }, trades: [{}], found: [{}] }, { user: { id: 'me' }, member: 'me' }]) for (const [id, tour] of Object.entries(allTours(w))) for (const how of [{}, { added: true }, { back: true }]) {
    const stops = tour(how); assert.ok(stops.length >= 1 && stops.length <= 6, id);
    for (const { say: [title, text], picks } of stops) { assert.ok(title.length <= 40 && text.length <= 130, `${id}: “${title}” is too long`); assert.ok(/[.?!]$/.test(text) && !/undefined|—/.test(title + text), `${id}: ${text}`); assert.ok(!picks || picks.length <= 3, id); }
  }
});

// The part that decides when a tour starts, with a page, a member and a clock that can be steered. log: what happened, in order.
function tourGuide({ user = null, saved, trades = 1, away = 0, last, asking = [], ends = 'done', yes = true, setup = false } = {}) {
  const env = { log: [], counted: [], few: {}, step: 1, now: Date.UTC(2026, 11, 28, 15), ms: 0, asking: new Set(asking), ends, yes, gift: false, shown: new Set(setup ? ['setup'] : []) }, waits = new Map(); let nth = 0;
  const state = { settings: saved ? { tours: saved } : {}, transactions: Array(trades).fill({}) }, accountPlan = { user };
  const part = (id) => ({ getClientRects: () => ({ length: env.shown.has(id) ? 1 : 0 }), matches: () => false, classList: { toggle() {} } });
  const window = { prefSync: { settled: () => true }, cloudSync: { settled: () => true }, folioGifts: { first: () => env.gift }, isExamplePortfolio: () => false, scrollTo() {}, showToast: () => { env.log.push('note'); }, switchTab: (tab) => { window.folioTours.opened(tab); }, leaveTour() {}, folioFirsts: { draw() { if (window.folioTours.away()) env.log.push('news'); } } };
  new Function('window', 'env', 'state', 'accountPlan', 'document', 'supabaseClient', 'setTimeout', 'clearTimeout', `const Date = class extends globalThis.Date { constructor(...a) { super(...(a.length ? a : [env.now])); } static now() { return env.now; } }, performance = { now: () => env.ms };
    const localStorage = { getItem: () => ${away ? 'String(env.now - ' + away * 864e5 + ')' : 'null'} }, StorageEngine = { save() {} }, planPending = () => false, isTyping = () => false, isAsking = (id) => env.asking.has(id), needPage = async () => {}, noteAction = (k) => { env.counted.push(k); }, noteTour = (n, how, step) => { env.counted.push(n + ' ' + how + (how === 'skipped' && step ? ' at ' + step : '')); };
    const tourStops = (id, how) => { env.next = id + (how.added ? ' added' : '') + (how.back ? ' back' : '') + (how.keep ? ' keep ' + how.keep : ''); return [{ at: 'x' }]; }, tourLit = () => true, runTour = async (stops, onStep) => { onStep(env.step); env.log.push(env.next); return env.ends; };
    const tourOffer = (kind, answer) => { env.log.push('offer ' + kind); if (env.yes !== null) queueMicrotask(() => answer(env.yes)); return { close() {} }; };
    ${srcOf('app/10a-tours.js')}`)(window, env, state, accountPlan, { hidden: false, getElementById: part, querySelector: () => null, querySelectorAll: () => [], addEventListener() {} },
    { rpc: async (name) => name === 'tour_steps' ? { data: env.few, error: null } : last === undefined ? { data: null, error: { code: 'PGRST202' } } : { data: last, error: null } }, (f, ms) => { waits.set(++nth, [env.ms + (ms || 0), f]); return nth; }, (id) => waits.delete(id));
  const settle = async () => { for (let i = 0; i < 40; i++) { await new Promise(setImmediate); const [id, x] = [...waits].sort((a, b) => a[1][0] - b[1][0])[0] || []; if (!x) return; waits.delete(id); env.ms = Math.max(env.ms, x[0]); x[1](); } };
  return Object.assign(env, { state, accountPlan, tours: window.folioTours, settle, open: async (...tabs) => { for (const tab of tabs) { window.folioTours.opened(tab); await settle(); } return env.log.splice(0); }, days: (n) => { env.now += n * 864e5; } });
}
test('Tours: they start by themselves for new people, everyone else is asked, and nobody is asked twice in a day', async () => {
  const day = (n) => new Date(Date.UTC(2026, 11, 28, 15) - n * 864e5).toISOString(), old = { id: 'me', created_at: day(200) }, fresh = { id: 'me', created_at: day(3) };
  // A visitor without a stock: the first stock, then Home, then each page once.
  const v = tourGuide({ trades: 0, setup: true }); assert.deepEqual(await v.open('home'), ['start']); v.shown.delete('setup'); v.state.transactions.push({}); assert.deepEqual(await v.open('home'), ['home added']); assert.deepEqual(await v.open('you', 'home', 'you'), ['you']);
  // They make an account: what's new with it, once.
  v.accountPlan.user = fresh; assert.deepEqual(await v.open('home', 'you', 'home'), ['joined']); assert.deepEqual(v.counted.filter(x => x !== 'tour').slice(0, 2), ['start began', 'start done']);
  assert.deepEqual(await tourGuide({ user: fresh }).open('home', 'you'), ['home', 'you'], 'a new account');
  // Members from before the tours are asked: yes starts them, no is no for that day, three times at most.
  assert.deepEqual(await tourGuide({ user: old, last: day(2) }).open('home', 'you', 'home'), ['offer ask', 'home', 'you']);
  const no = tourGuide({ user: old, last: day(2), yes: false }); assert.deepEqual(await no.open('home', 'you'), ['offer ask']); for (const n of [1, 1, 1, 1]) { no.days(n); no.log.push(`day ${n}`); await no.open('you').then(x => no.log.push(...x)); } assert.equal(no.log.filter(x => x === 'offer ask').length, 2, 'three in all');
  // Two skipped in a row, and no more start by themselves. One that's finished starts the count again.
  const s = tourGuide({ user: fresh, ends: 'skip' }); assert.deepEqual(await s.open('home'), ['home']); s.ends = 'done'; await s.open('you'); s.ends = 'skip'; assert.deepEqual(await s.open('inbox', 'search', 'holdings'), ['inbox', 'search', 'note']); assert.equal(s.state.settings.tours.on, false);
  // The page went somewhere else in the middle: it comes back next time.
  const left = tourGuide({ user: fresh, ends: 'left' }); left.settle = async () => {}; await left.open('home').catch(() => {}); assert.equal(left.state.settings.tours?.seen, undefined);
});
test('Tours: back after 30 days, Home says what’s new and offers them again, and only then', async () => {
  const day = (n) => new Date(Date.UTC(2026, 11, 28, 15) - n * 864e5).toISOString(), old = { id: 'me', created_at: day(200) }, seen = { on: true, seen: { home: 'done', you: 'done' } };
  const b = tourGuide({ saved: seen, away: 31 }); assert.deepEqual(await b.open('you'), [], 'not on another page'); assert.deepEqual(await b.open('home', 'you', 'home'), ['news']); assert.equal(b.tours.away(), day(31).slice(0, 10));
  b.tours.welcomed(true); await b.settle(); assert.deepEqual(b.log.splice(0), ['home back']); assert.deepEqual(await b.open('you', 'home'), ['you'], 'every page shows its tour again'); assert.equal(b.tours.away(), ''); assert.deepEqual(b.counted.filter(x => x.startsWith('offer')), ['offer:back began', 'offer:back done']);
  assert.deepEqual(await tourGuide({ saved: seen, away: 20 }).open('home', 'you'), [], 'not after 20 days'); assert.deepEqual(await tourGuide({ saved: { ...seen, back: day(10).slice(0, 10) }, away: 31 }).open('home'), [], 'nor twice in 30 days');
  // “Got it”: their choice about tours stays as it was, and nothing else asks that day.
  for (const saved of [seen, { on: false, seen: {} }, undefined]) { const g = tourGuide({ user: old, last: day(40), saved }); assert.deepEqual(await g.open('home'), ['news']); g.tours.welcomed(false); await g.settle(); assert.deepEqual(await g.open('home', 'you'), []); assert.equal(g.state.settings.tours.on, saved?.on); assert.equal(g.state.settings.tours.away, undefined); }
  // Left where it is, it stays for a week.
  const w = tourGuide({ saved: seen, away: 31 }); await w.open('home'); w.days(6); assert.ok(w.tours.away()); w.days(2); assert.equal(w.tours.away(), '');
  // Nothing added yet, so nothing to say: the small card asks.
  assert.deepEqual(await tourGuide({ trades: 0, saved: seen, away: 31 }).open('home', 'you', 'home'), ['offer back', 'home back', 'you']);
  assert.deepEqual(await tourGuide({ trades: 0, saved: { on: false, seen: {} }, away: 40 }).open('home'), ['offer back', 'home back'], 'someone who turned them off is asked too');
  const no = tourGuide({ trades: 0, saved: seen, away: 40, yes: false }); assert.deepEqual(await no.open('home', 'inbox', 'search'), ['offer back']); assert.equal(no.state.settings.tours.on, false);
  // A member on a browser that has never seen them: their account knows. Before the database can say, they're asked like anyone else.
  assert.deepEqual(await tourGuide({ user: old, saved: seen, last: day(45) }).open('home'), ['news']); assert.deepEqual(await tourGuide({ user: old, saved: seen, last: day(3) }).open('home'), []); assert.deepEqual(await tourGuide({ user: old }).open('home'), ['offer ask', 'home']);
  // A tab left open for five weeks.
  const tab = tourGuide({ saved: seen }); assert.deepEqual(await tab.open('home'), []); tab.tours.back(35 * 864e5); await tab.settle(); assert.deepEqual(tab.log, ['news']); assert.equal(tab.tours.away(), day(35).slice(0, 10));
});
test('Tours: a skip says at which step, and one made shorter in Studio keeps its first steps and its button', async () => {
  const user = { id: 'me', created_at: new Date(Date.UTC(2026, 11, 27)).toISOString() }, g = tourGuide({ user, ends: 'skip' }); g.few = { home: 4 }; g.step = 3;
  assert.deepEqual(await g.open('home'), ['home keep 4']); g.ends = 'done'; assert.deepEqual(await g.open('you'), ['you']); assert.deepEqual(g.counted.filter(x => x !== 'tour'), ['home began', 'home skipped at 3', 'you began', 'you done']);
  for (const w of [{}, { upsideDown: true }]) {
    const { TOURS, tourStops } = allTours(w, '{ TOURS, tourStops }'), n = (list) => list.map(x => x.n);
    for (const id of Object.keys(TOURS)) {
      const all = tourStops(id), len = all.length, end = all.find(x => x.n === len); assert.deepEqual(n(all).sort((a, b) => a - b), all.map((_, i) => i + 1), `${id}: every step has its own number`);
      for (let keep = 0; keep <= len + 1; keep++) {
        const few = tourStops(id, { keep }); if (id === 'start' || !keep || keep >= len) { assert.deepEqual(n(few), n(all), id); continue; }
        assert.equal(few.length, keep, id); assert.deepEqual(n(few).sort((a, b) => a - b), end.act ? [...Array(keep - 1).keys()].map(i => i + 1).concat(len) : [...Array(keep).keys()].map(i => i + 1), `${id} at ${keep}`); assert.deepEqual(n(few), n(all).filter(x => n(few).includes(x)), `${id}: same order on the page`);
      }
    }
  }
  assert.deepEqual(allTours({}, 'tourStops')('nothing-like-this'), []);
});
test('Tours: they wait for a gift and for a page’s own questions, and leave people alone who came for something', async () => {
  const user = { id: 'me', created_at: new Date(Date.UTC(2026, 11, 27)).toISOString() };
  const g = tourGuide({ user }); g.gift = true; assert.deepEqual(await g.open('home'), [], 'a gift first'); g.gift = false; await g.settle(); assert.deepEqual(g.log, ['home']);
  const q = tourGuide({ user, asking: ['net-worth'] }); assert.deepEqual(await q.open('net-worth'), [], 'the questions first'); q.asking.clear(); assert.deepEqual(await q.open('net-worth'), ['net-worth'], 'then the tour');
  const skipped = tourGuide({ user, asking: ['net-worth'] }); await skipped.open('net-worth'); skipped.asking.clear(); skipped.tours.rest(); await skipped.settle(); assert.deepEqual(skipped.log, [], 'the questions were skipped: no tour right after'); assert.deepEqual(await skipped.open('home', 'net-worth'), ['home', 'net-worth'], 'next time then');
  assert.deepEqual(await tourGuide({ user }).open('member', 'home', 'member'), ['home', 'member'], 'a link to someone’s page shows that page'); assert.deepEqual(await tourGuide({ user }).open('studio', 'membership'), [], 'pages without one');
  // Asked for by hand it starts again, also when they're off.
  const h = tourGuide({ user, saved: { on: false, seen: { home: 'done' } } }); assert.deepEqual(await h.open('home'), []); h.tours.start(); await h.settle(); assert.deepEqual(h.log.splice(0), ['home']); h.tours.again(); await h.settle(); assert.deepEqual(await h.open('you'), ['home', 'you']); assert.equal(h.state.settings.tours.on, true);
});

// ---- Foo's corner on Home: the checklist, the day's Coins and "Welcome back" ----
// The card, with a member, an account and a clock that can be steered. answer: what my_checklist() says. say(): the card in words.
function homeCorner({ user = { id: 'me' }, trades = 1, answer, kept, settings = {}, away = '' } = {}) {
  const env = { log: [], asked: [], now: Date.UTC(2026, 11, 30, 15), answer, away, coins: { data: { got: 10, balance: 130 } }, note: null, hidden: true }, waits = new Map(), store = new Map(kept ? [['folio_firsts', JSON.stringify(kept)]] : []), hears = {}; let nth = 0;
  const el = { dataset: {}, innerHTML: '', classList: { toggle: (c, on) => { env.hidden = on; } }, getBoundingClientRect: () => ({ bottom: 0 }), querySelector: () => null }, state = { activeTab: 'home', settings, transactions: Array(trades).fill({}) }, accountPlan = { user };
  const window = { isExamplePortfolio: () => false, folioGifts: { look: () => { env.log.push('gift'); } }, folioTours: { away: () => env.away, welcomed: (yes) => { env.away = ''; env.log.push(yes ? 'tour' : 'got it'); } }, folioMonth: { ownLine: async () => null }, folioCI: { history: () => [], moreNews: () => false },
    showToast: (msg, tone, act) => { env.log.push(msg); env.note = act; }, switchTab: (tab) => { state.activeTab = tab; env.log.push(`page ${tab}`); if (tab === 'home') window.folioFirsts.home(); }, openHoldingModal: () => { env.log.push('add a stock'); }, scrollTo() {} };
  const added = new Function('window', 'env', 'state', 'accountPlan', 'document', 'supabaseClient', 'localStorage', 'setTimeout', `const Date = class extends globalThis.Date { constructor(...a) { super(...(a.length ? a : [env.now])); } static now() { return env.now; } }, TODAY_STR = '2026-12-30', StorageEngine = { save() {} }, refreshCoins = () => {}, renderProfileCoins = () => {}, renderProfileBadges = () => {}, leaveExample = () => {}, innerHeight = 800; let homeView = 'you', trackAuthKnown = true;
    ${cut('app/02-helpers.js', 'keepFocus').replace(/\{[^]*/, '{ draw(); }')}\n${lines('app/02-helpers.js', 'const fmtCount', 'const lineIcon', 'const giftPic', 'const nearDay', 'const capital')}\n${srcOf('app/02-helpers.js').match(/^const LINE_ICON = \{[^]*?\n\};/m)[0]}\n${lines('app/04-state.js', 'const isObj')}\n${lines('app/16-account.js', 'const grayBar')}\n${lines('app/28-showcase.js', 'const signPct')}
    ${srcOf('app/17k-firsts.js')}\nreturn { list: WHATS_NEW, icons: LINE_ICON };`)(window, env, state, accountPlan, { hidden: false, getElementById: () => el, querySelectorAll: () => [], addEventListener: (type, f) => { hears[type] = f; } },
    { rpc: async (name) => { env.asked.push(name); return name === 'my_checklist' ? env.answer === undefined ? { data: null, error: { code: 'PGRST202' } } : { data: structuredClone(env.answer), error: null } : env.coins; } }, { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => { store.set(k, v); } }, (f, ms) => { waits.set(++nth, [env.now + (ms || 0), f]); return nth; });
  const settle = async (ms = 0) => { const end = env.now + ms; for (let i = 0; i < 60; i++) { await new Promise(setImmediate); const [id, x] = [...waits].sort((a, b) => a[1][0] - b[1][0])[0] || []; if (!x || x[0] > end) break; waits.delete(id); env.now = Math.max(env.now, x[0]); x[1](); } env.now = Math.max(env.now, end); };
  const say = () => env.hidden ? '' : el.innerHTML.replace(/<div id="fc-steps"[^>]* hidden>[^]*?<\/p><\/div>/, '').replace(/<span class="sr-only">[^<]*<\/span>|<span class="fc-wide">[^<]*<\/span>/g, '').replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
  return Object.assign(env, { added, state, accountPlan, store, corner: window.folioFirsts, settle, say, html: () => el.innerHTML, press: async (what) => { hears.click({ target: { closest: () => ({ dataset: { fc: what } }) } }); await settle(); }, start: async () => { window.folioFirsts.auth(accountPlan.user); window.folioFirsts.home(); await settle(); return say(); } });
}
const firsts = (done = 'holding', more = {}) => ({ steps: Object.fromEntries(['holding', 'follow', 'watch', 'look'].map(k => [k, done.split(' ').includes(k)])), gift: null, confirmed: true, daily: { coins: 10, day: '2026-12-30', done: false }, ...more });
const COINS_ROW = '10 free Coins today Spend them on your Foo. Collect';
test('Foo’s checklist: only what’s left to do, ticked at once, and gone once the gift is opened', async () => {
  const c = homeCorner({ answer: firsts() }); assert.equal(await c.start(), `Foo’s checklist Next: follow someone Go ${COINS_ROW}`);
  // Following someone, anywhere: ticked before the database has it, and it's asked again until it does.
  c.corner.did('follow'); assert.match(c.say(), /Next: watch a stock/); await c.settle(1300); assert.deepEqual(c.log.splice(0), ['2 of 4 on Foo’s checklist']); assert.equal(c.note.label, 'Watch a stock'); c.note.run(); assert.deepEqual(c.log.splice(0), ['page watchlist']); c.state.activeTab = 'home';
  c.corner.did('follow'); await c.settle(20000); assert.deepEqual(c.log, [], 'once'); assert.ok(c.asked.length <= 6, `${c.asked.length} questions`); c.answer = firsts('holding follow'); c.corner.load(true); await c.settle(); assert.match(c.say(), /Next: watch a stock/);
  // All of it, on a press.
  await c.press('list'); assert.match(c.say(), /^Foo’s checklist Two more for this headlamp Add a stock you own Done Follow someone Done Watch a stock One you don’t own yet\. Go Dress up your Foo Pick a look and save it\. Go Finish all four to get the headlamp and the Explorer badge\. Put this away/); await c.press('list');
  // The last two: the gift says it, so no note.
  c.corner.did('watch'); await c.settle(1300); c.log.length = 0; c.corner.did('look'); await c.settle(1300); assert.deepEqual(c.log, []); assert.match(c.say(), /^All four done Your gift is on its way\./);
  c.answer = firsts('holding follow watch look', { gift: 'waiting' }); await c.settle(20000); assert.deepEqual(c.log, ['gift'], 'it opens by itself, once'); assert.match(c.say(), /^You did it! Foo’s headlamp is waiting for you\. Open your gift/);
  c.answer = { ...c.answer, gift: 'opened' }; c.corner.load(true); await c.settle(); assert.equal(c.say(), COINS_ROW); assert.equal(c.corner.ready(), false);
  c.answer = { ...c.answer, daily: { ...c.answer.daily, done: true } }; c.corner.load(true); await c.settle(); assert.equal(c.say(), '', 'nothing left: no card');
  assert.match(await homeCorner({ answer: firsts('holding follow watch look', { confirmed: false }) }).start(), /^All four done Confirm your email, and your gift is here\.$/);
});
test('Foo’s checklist: it stays out of the way', async () => {
  assert.equal(await homeCorner({}).start(), '', 'before the database knows it'); assert.equal(await homeCorner({ user: null, answer: { daily: { coins: 10 } } }).start(), '', 'a visitor');
  assert.equal(await homeCorner({ trades: 0, answer: firsts('') }).start(), COINS_ROW, 'before a first stock, the card that asks for one says enough'); const fit = homeCorner({ answer: firsts(), settings: { askFit: true } }); assert.equal(await fit.start(), '', 'nor over the questions after it');
  // Put away: it's gone until they ask for it, on every device. The first stock has its own gift, so no note about it.
  const c = homeCorner({ answer: firsts() }); await c.start(); await c.press('hide'); assert.equal(c.say(), COINS_ROW); assert.deepEqual(c.state.settings.checklist, { hidden: true }); c.note.run(); assert.match(c.say(), /^Foo’s checklist/); assert.equal('checklist' in c.state.settings, false);
  await c.press('hide'); c.log.length = 0; c.corner.did('follow'); await c.settle(1300); assert.deepEqual(c.log, []); c.corner.open(); await c.settle(); assert.match(c.say(), /^Foo’s checklist Two more/);
  const first = homeCorner({ trades: 0, answer: firsts('') }); await first.start(); first.state.transactions.push({}); first.corner.did('holding'); await first.settle(1300); assert.deepEqual(first.log, []); assert.match(first.say(), /Next: follow someone/);
  // Opened from the search or a badge before a first stock: then all of it shows.
  const early = homeCorner({ trades: 0, answer: firsts('') }); await early.start(); early.corner.open(); await early.settle(); assert.match(early.say(), /^Foo’s checklist Four more for this headlamp Add a stock you own/);
  // Somebody else on this browser never sees the last member's answer, not even for a moment.
  const two = homeCorner({ kept: { uid: 'someone', data: firsts('holding follow') } }); two.corner.auth({ id: 'me' }); assert.equal(two.say(), ''); two.accountPlan.user = null; two.corner.auth(null); assert.equal(two.say(), '');
  const back = homeCorner({ kept: { uid: 'me', data: firsts('holding follow') } }); back.corner.auth({ id: 'me' }); assert.match(back.say(), /^Foo’s checklist Next: watch a stock/, 'their own is there at once');
});
test('Daily Coins: one press, once a day, and a plain answer when it doesn’t work', async () => {
  const c = homeCorner({ answer: firsts('holding follow watch look', { gift: 'opened' }) }); assert.equal(await c.start(), COINS_ROW); c.press('daily'); c.press('daily'); await c.settle(); assert.equal(c.asked.filter(x => x === 'collect_daily').length, 1, 'two fast presses');
  assert.equal(c.say(), '+10 Coins You have 130 now. Dress up Foo'); c.answer = { ...c.answer, daily: { ...c.answer.daily, done: true } }; await c.settle(21000); c.corner.home(); await c.settle(); assert.equal(c.say(), '');
  // The next morning, in a tab that stayed open.
  c.answer = { ...c.answer, daily: { coins: 10, day: '2026-12-31', done: false } }; await c.settle(15 * 36e5); c.corner.home(); await c.settle(); assert.equal(c.say(), COINS_ROW);
  // And from this device's own copy: yesterday's doesn't count as today's.
  for (const [day, shows] of [['2026-12-30', ''], ['2026-12-29', COINS_ROW]]) { const k = homeCorner({ kept: { uid: 'me', data: firsts('', { gift: 'opened', daily: { coins: 10, day, done: true } }) } }); k.corner.auth({ id: 'me' }); assert.equal(k.say(), shows, day); }
  const no = homeCorner({ answer: firsts() }); await no.start(); no.coins = { data: null, error: { code: 'P0001', message: 'confirm', hint: 'Confirm your email first, then collect your Coins.' } }; await no.press('daily'); no.coins = { data: null, error: { message: 'fetch failed' } }; await no.press('daily'); no.coins = { data: { got: 0, balance: 130 } }; await no.press('daily');
  assert.deepEqual(no.log, ['Confirm your email first, then collect your Coins.', 'That didn’t go through. Check your connection and try again.', 'You already got today’s Coins. You have 130 now.']); assert.ok(!no.say().includes('Collect'));
  for (const more of [{ daily: { coins: 0, done: false } }, { confirmed: false }]) assert.ok(!(await homeCorner({ answer: firsts('holding', more) }).start()).includes('free Coins'), 'switched off, or an email that isn’t confirmed');
});
test('Welcome back: what Folio added since they left, before anything else in that card', async () => {
  const c = homeCorner({ answer: firsts(), away: '2026-11-20' }), said = await c.start(); assert.match(said, /^Welcome back! Here’s what’s new since Nov.20\. New on Folio /); assert.ok(!/checklist|free Coins/.test(said)); assert.match(said, /Show me around Got it$/);
  const { list, icons } = c.added, names = (text) => list.filter(n => text.includes(n.title)).map(n => n.title); assert.deepEqual(names(said), list.slice(0, 3).map(n => n.title), 'the newest three');
  assert.ok(names(await homeCorner({ user: null, away: '2026-11-20' }).start()).every(t => !list.find(n => n.title === t).member), 'visitors only see what they can use');
  assert.match(await homeCorner({ user: null, away: list[0].d }).start(), /^Welcome back! You were last here on \w{3}.\d+\. Show me around Got it$/, 'nothing new: just hello');
  await c.press('got'); assert.deepEqual(c.log, ['got it']); c.corner.draw(); assert.match(c.say(), /^Foo’s checklist/); assert.equal(await homeCorner({ trades: 0, user: null, away: '2026-11-20' }).start(), '', 'without a stock, the tour’s own card asks');
  // The list itself: newest first, short, and every line goes somewhere.
  assert.deepEqual(list.map(n => n.d), list.map(n => n.d).sort().reverse()); const html = readFileSync(path.join(ROOT_DIR, 'index.html'), 'utf8');
  for (const n of list) { assert.ok(/^20\d\d-\d\d-\d\d$/.test(n.d) && !Number.isNaN(Date.parse(n.d)), n.d); assert.ok(n.title.length <= 30 && n.text.length <= 45 && /\.$/.test(n.text), n.title); assert.ok(icons[n.icon], n.icon); const to = n.go.match(/^data-page="([\w-]+)"$/)[1]; assert.ok(to === 'news' || html.includes(`id="panel-${to}"`), to); }
});
test('The checklist and daily Coins read the same on the site, in Studio and in the database', () => {
  const sql = readFileSync(path.join(ROOT_DIR, 'supabase/migrations/20270329000000_checklist_and_daily_coins.sql'), 'utf8'), src = srcOf('app/17k-firsts.js'), steps = [...src.matchAll(/^    \{ id: '(\w+)', next:/gm)].map(m => m[1]);
  assert.equal(steps.join(), sql.match(/unnest\('\{([\w,]+)\}'::text\[\]\)/)[1]); assert.deepEqual(sql.match(/check \(step in \(([^)]+)\)\)/)[1].match(/\w+/g), steps); for (const id of steps) assert.match(sql, new RegExp(`when '${id}' then`));
  assert.match(sql, /daily between 0 and 100/); assert.match(srcOf('studio/gifts.js'), /const max = id === 'daily' \? 100 : 10000/); for (const f of ['app/19-coins.js', 'gifts/gifts.js']) assert.match(srcOf(f), /step_checklist: /);
  const again = readFileSync(path.join(ROOT_DIR, 'supabase/migrations/20270330000000_daily_checkins.sql'), 'utf8'), collect = (s) => s.slice(s.indexOf('function public.collect_daily()'), s.indexOf('grant execute on function public.collect_daily()')).replace(/\s+/g, ' ');
  assert.equal(collect(again).replace(/ insert into public\.daily_coin_days [^]*?members \+ 1;/, '').replace('(user_id, first_day, day, coins) values (me, today, today, n)', '(user_id, day, coins) values (me, today, n)'), collect(sql), 'collecting works as before, and is only counted on top');
  assert.ok(pageSource().includes("'admin_daily'")); assert.match(again, /'days', \(select jsonb_agg/);
  assert.match(sql, /'promo', 'promo', n, 'daily_' \|\| to_char/); assert.match(srcOf('app/19-coins.js'), /daily_/);   // like every gift: to spend or to give
  for (const name of ['my_checklist', 'collect_daily', 'tour_steps', 'admin_checklist', 'admin_daily_coins', 'admin_tours', 'admin_tour_steps']) { assert.match(sql, new RegExp(`create or replace function public\\.${name}\\(`)); assert.ok(pageSource().includes(`'${name}'`), name); }
});

// Studio's card for the clock that starts Folio's updates (src/studio/clock.js), without a browser. answers: what the database says, one after the other.
async function clockPage(...answers) {
  const els = {}, asked = [], toasts = [], box = (id) => els[id] ||= { dataset: {}, innerHTML: '', hidden: null, classList: { toggle: (c, on) => { els[id].hidden = on; } }, addEventListener: (on, f) => { els[id][on] = f; }, querySelector: () => null, scrollIntoView() {} };
  const page = { escapeHtml: (x) => String(x ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]), timeAgo: () => '4m ago', accountPlan: { isAdmin: true }, renderStudioTodo() {}, renderStudioHealth() {}, matchMedia: () => ({ matches: true }), setTimeout: () => 0, clearTimeout() {},
    document: { getElementById: (id) => id === 'studio-clock' ? box(id) : id === 'studio-clock-key' && /data-clock-form/.test(els['studio-clock'].innerHTML) ? (els.field ||= { value: '', focus() {} }) : null, querySelector: () => box('pane') }, window: { showToast: (m) => toasts.push(m), folioDM: { why: (e) => e?.hint || 'That didn’t work.', rpc: async (name, x) => { asked.push([name, x]); const a = answers.length > 1 ? answers.shift() : answers[0]; return a.data ? { data: { ...a.data, repo: 'someone/their-site' } } : a; } } } };
  const C = new Function(...Object.keys(page), `${srcOf('studio/clock.js')}\nreturn { studioClock, loadStudioClock, clockSays, clockNeeds, clockLine };`)(...Object.values(page)), settle = async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); };
  await C.loadStudioClock(true);
  return { ...C, asked, toasts, field: () => els.field?.value, card: () => els['studio-clock'].hidden ? '' : els['studio-clock'].innerHTML, press: async (act) => { els.pane.click({ target: { closest: () => ({ dataset: { clock: act } }) } }); await settle(); },
    save: async (key) => { const field = { value: key, focus() {} }; els['studio-clock'].submit({ preventDefault() {}, target: { querySelector: () => field } }); await settle(); } };
}
test('Studio: the clock says what there is to do, in every state the database can be in', async () => {
  const until = '2028-01-01T12:00:00Z', base = { key: true, ready: true, waiting: false, status: 204, last: '2027-01-02T10:00:00Z', until }, no = (status, said) => ({ ...base, status, said, problem: 'refused' });
  // [what the database says, title, steps for a new key, a button to try again, whether it waits for an admin]
  for (const [data, title, steps, again, needs] of [[{ key: false, ready: true, waiting: false }, /^Start updates on time$/, true, false, true], [{ key: false, ready: false, waiting: false }, /^The database can’t start updates yet$/, false, false, true], [no(401, 'Bad credentials'), /^Folio needs a new key/, true, false, true],
    [no(403), /^The key can’t start updates$/, true, false, true], [no(404), /^The key can’t start updates$/, true, false, true], [no(422, 'disabled <workflow>'), /^Updates are turned off on GitHub$/, false, true, true], [no(429), /^GitHub didn’t start the updates$/, false, true, true],
    [{ ...base, problem: 'stopped' }, /^The database stopped starting updates$/, false, true, true], [{ ...base, problem: 'soon' }, /^The key from GitHub works until January 1, 2028$/, true, false, true], [{ ...base, problem: 'silent' }, null, false, false, false], [base, null, false, false, false]]) {
    const p = await clockPage({ data }), html = p.card(), what = JSON.stringify(data); assert.equal(p.clockNeeds(), needs, what); assert.doesNotMatch(html, /undefined|NaN|null|\[object/, what);
    if (title) assert.match(html.match(/<h2[^>]*>(.*?)<\/h2>/)[1], title); else { assert.equal(html, '', what); assert.match(plain(p.clockLine()), /^Folio starts these updates itself, every 20 minutes\. Last one 4m ago\..* until January 1, 2028\. Use a new key$/); }
    assert.deepEqual([html.includes('data-clock-form'), html.includes('data-clock="again"')], [steps, again], what); if (data.said) assert.ok(html.includes(data.said.replace('<', '&lt;').replace('>', '&gt;')), what); if (needs) assert.equal(p.clockLine(), '', 'the card says it already');
  }
  // Before its database part is there, and for anyone who isn't an admin: nothing.
  const early = await clockPage({ error: { code: 'PGRST202' } }); assert.deepEqual([early.card(), early.clockNeeds(), early.clockLine(), early.studioClock.missing], ['', false, '', true]);
});
// Supabase refuses a request from the site that changes every row of a table without a "where" (safeupdate). The SQL editor doesn't, so it only shows on the live site.
test('Database: no function changes a whole table without a "where"', () => {
  const sql = readFileSync(new URL('../supabase/setup/all_migrations.sql', import.meta.url), 'utf8'), newest = new Map();
  for (const m of sql.matchAll(/create or replace function\s+(?:public\.)?(\w+)\s*\([\s\S]*?\bas\s+(\$\w*\$)([\s\S]*?)\2/gi)) newest.set(m[1], m[3]);
  const open = (body) => body.replace(/--[^\n]*/g, '').split(';').some(s => { const m = s.match(/\b(?:update\s+[\w.]+(?:\s+(?:as\s+)?\w+)?\s+set\b|delete\s+from\s+[\w.]+)([\s\S]*)/i); return m && !/\bwhere\b/i.test(m[1]); });
  assert.ok(newest.size > 400); assert.ok(open('update job_clock set said = null;')); assert.ok(!open('update job_clock set said = null where job = 1;'));
  assert.deepEqual([...newest].filter(([, body]) => open(body)).map(([name]) => name), []);
});

test('Studio: a key for the clock can only start jobs, goes straight to the database, and is never shown or kept on the page', async () => {
  const KEY = 'github_pat_' + 'A1b2'.repeat(12), none = { data: { key: false, ready: true, waiting: false } }, p = await clockPage(none, { error: { code: 'P0001', hint: 'That isn’t a whole key from GitHub.' } }, { data: { key: true, ready: true, waiting: true } }, { data: { key: true, ready: true, waiting: false, status: 204, last: '2027-01-02T10:00:00Z' } });
  const link = new URL(p.card().match(/href="([^"]+)"/)[1]), asks = Object.fromEntries(link.searchParams); assert.deepEqual([link.host, link.pathname], ['github.com', '/settings/personal-access-tokens/new']); assert.ok(asks.expires_in <= 366);
  assert.deepEqual(Object.keys(asks).filter(k => !['name', 'description', 'target_name', 'expires_in'].includes(k)), ['actions'], 'the one permission it needs'); assert.equal(asks.actions, 'write'); assert.match(p.card(), /type="password" autocomplete="off"/); assert.equal(asks.target_name, 'someone'); assert.match(p.card(), /then <b>their-site<\/b>/); assert.doesNotMatch(srcOf('studio/clock.js'), /githubjdub/, 'whose project it is comes from the database, for admins only');
  await p.save('  '); assert.equal(p.asked.length, 1, 'nothing typed, nothing sent'); await p.save('wrong'); assert.match(p.card(), /role="alert"[^>]*>That isn’t a whole key from GitHub\.</); assert.equal(p.field(), 'wrong', 'what they pasted is still in the field');
  await p.save(` ${KEY} `); assert.deepEqual(p.asked.at(-1), ['admin_clock', { p_key: KEY }]); assert.match(p.card(), /Asking GitHub…/); assert.ok(!p.card().includes('github_pat_A') && !JSON.stringify(p.studioClock).includes(KEY));
  await p.loadStudioClock(true); assert.deepEqual([p.card(), p.toasts], ['', ['Updates start on time from now on.']]); await p.press('open'); assert.match(p.card(), /A new key from GitHub.*Keep the one it has/s); await p.press('close'); assert.equal(p.card(), '');
  // The database gives it to nobody, and only GitHub's own address ever gets it.
  const sql = readFileSync(path.join(ROOT_DIR, 'supabase/migrations/20270402000000_clock.sql'), 'utf8').replace(/^ *--.*$/gm, ''), rights = sql.match(/grant execute on function[^;]+;/g).join(' ');
  assert.ok(/revoke execute on function public\.clock_key\(\)[^;]+from public, anon, authenticated, service_role;/.test(sql) && !rights.includes('clock_key')); assert.match(rights, /clock_on\(text\), public\.clock_state\(\) to service_role; grant execute on function public\.admin_clock\(text, boolean\) to authenticated;$/);
  assert.deepEqual([...new Set([...sql.matchAll(/https?:\/\/[^/'"]+/g)].map(m => m[0]))], ['https://api.github.com']); assert.match(sql.slice(sql.indexOf('function public.admin_clock(')), /begin\s+perform need_admin\(\);/);
});

// The first questions, with the real tax tables around them.
const firstAsks = ({ value = 5000 } = {}) => new Function('document', `const pageAsks = {}, state = { settings: {} }, TODAY_STR = '2026-12-28', fmtUSD0 = (v) => '$' + Math.round(v);
  const markLocalEdit = () => {}, netWorthState = () => ({ cash: [], investments: [], realEstate: [], other: [], debts: [] }), NW_SECTIONS = [], netWorthTotals = () => ({ net: ${value} }), nwIsEmpty = () => true, folioPortfolioValue = () => ${value}, taxReturnState = () => ({});
  ${srcOf('app/03-reference.js').match(/const US_STATES = [^]*?\{\}\);/)[0]} ${srcOf('tools/tax.js').slice(srcOf('tools/tax.js').indexOf('const TAX_YEAR'), srcOf('tools/tax.js').indexOf('\n};', srcOf('tools/tax.js').indexOf('const STATE_TAX_2026')) + 3)} ${srcOf('tools/taxes-page.js').match(/const FILING = \{[^]*?\n\};/)[0]}
  ${srcOf('tools/questions.js')}\nreturn { pageAsks };`)({ getElementById: () => ({ value: '' }), querySelector: () => null });
test('First questions: amounts read the way people type them', () => {
  const amountIn = new Function(`${lines('app/10-steps.js', 'const amountIn')} return amountIn;`)();
  for (const [text, v] of [['250000', 250000], ['$250,000', 250000], ['250k', 250000], ['$1.2M', 1200000], ['.5m', 500000], ['1 500', 1500], ['0', 0]]) assert.equal(amountIn(text), v, text); for (const text of ['', 'abc', '-5', '5kk', '1.2.3', '5e3', '10%']) assert.ok(Number.isNaN(amountIn(text)), text);
});
test('First questions: the count only goes down along the way, and every page can ask them again', () => {
  const { pageAsks } = firstAsks(), html = readFileSync(path.join(ROOT_DIR, 'index.html'), 'utf8'), val = (v, a) => typeof v === 'function' ? v(a) : v; let ways = 0;
  for (const [id, q] of Object.entries(pageAsks)) {
    const left = (a) => q.steps.filter(st => !st.when || st.when(a)), answers = (st, a) => ({ choice: () => val(st.opts, a).map(o => o[0]), select: () => ['', 'TX', 'CA'], money: () => st.need ? [60000] : [0, 60000], num: () => [Math.max(st.min, (a.age || 0) + 1), st.max] })[st.type]();
    const walk = (a, i) => {
      const now = left(a); if (i >= now.length) return void ways++; const st = now[i]; assert.ok(val(st.q, a) && !/undefined|NaN/.test([st.q, st.hint, st.lead].map(x => val(x, a) || '').join(' ')), `${id}: ${st.id}`);
      for (const v of answers(st, a)) { const next = { ...a, [st.id]: v }, then = left(next); assert.ok(then.length <= now.length, `${id}: ${st.id} adds a question`); assert.deepEqual(then.slice(0, i + 1), now.slice(0, i + 1), `${id}: Back still works after ${st.id}`); walk(next, i + 1); }
    }; walk({}, 0);
    assert.ok(html.includes(`id="panel-${id}"`) && q.intro && q.doneLabel && q.known && q.now && q.save, id); for (const part of q.show.split(', ')) assert.ok(new RegExp(`id="${part.match(/#([\w-]+)/)[1]}"`).test(html), `${id}: ${part}`);
  }
  assert.ok(ways >= 200, `${ways} ways through`); assert.deepEqual([...new Set([...pageSource().matchAll(/data-ask-again="([\w-]+)"|askAgain\('([\w-]+)'\)/g)].map(m => m[1] || m[2]))].sort(), Object.keys(pageAsks).sort());   // the tax page's own “Start over” does it there
  // Studio counts them by these names.
  const sql = readFileSync(path.join(ROOT_DIR, 'supabase/migrations/20270328000000_tours.sql'), 'utf8'), fits = new RegExp(sql.match(/name ~ '([^']+)'/)[1]), names = [...tourPages(), 'start', 'joined', 'offer:ask', 'offer:back', ...Object.keys(pageAsks).map(k => `ask:${k}`)]; assert.ok(names.length < 100); for (const n of names) assert.match(n, fits);
});

// ---- The risk and reward scorecard on a member's page ----
// A year of weekdays, or as many as asked: [day, portfolio, index], with older months kept as one point a week, the way profiles store them.
function memberSeries(weeks, { end = '2026-12-31', daily = 90 } = {}) {
  const out = [], last = Date.parse(`${end}T12:00:00Z`), from = last - weeks * 7 * 864e5; let p = 100, b = 100;
  for (let t = from, i = 0; t <= last; t += 864e5) {
    const d = new Date(t); if (!(d.getUTCDay() % 6)) continue; i++;
    p *= 1 + 0.0008 + Math.sin(i * 1.7) * 0.006; b *= 1 + 0.0004 + Math.sin(i * 1.7) * 0.004 + Math.cos(i) * 0.002;
    if (d.getUTCDay() === 5 || last - t <= daily * 864e5 || !out.length) out.push([d.toISOString().slice(0, 10), +p.toFixed(2), +b.toFixed(2)]);
  }
  return out;
}
const riskPage = (memberView = {}) => { const html = pageSource(), part = (a, b) => { const i = html.indexOf(a), j = html.indexOf(b, i); assert.ok(i > 0 && j > i, a); return html.slice(i, j); };
  return new Function('memberView', 'escapeHtml', 'fmtShortDate', 'audHead', 'pageSeenBy', `${part('function computeRiskMetrics(series, rfPct', 'function renderRiskScorecard(')}\n${part('const RISK_CASH =', '// Every shared range at once')}\nreturn { computeRiskMetrics, riskTiles, weeklyCloses, memberRiskHtml, RISK_CASH };`)(
    memberView, (x) => String(x).replace(/&/g, '&amp;'), (d) => nearIso(d), (title, who) => `<h2>${title}</h2>[${who}]`, () => ({ performance: 'followers' })); };
const nearIso = (d) => new Date(d).toISOString().slice(0, 10);

test('Risk scorecard on a member’s page: worked out from weekly returns, for a year at most, with the same cash rate for everyone', () => {
  const R = riskPage(), record = readFileSync(path.join(ROOT_DIR, 'supabase/functions/_shared/record.mjs'), 'utf8'); assert.equal(Number(record.match(/const RISK_FREE = ([\d.]+)/)[1]), R.RISK_CASH, 'the checked traits use the same rate');
  // One close a week, the last of each: also in the months that have every day. A week that isn't over doesn't count.
  const closes = R.weeklyCloses(memberSeries(60)).map(x => nearIso(x.date)); assert.equal(closes.length, 53); assert.ok(closes.slice(0, -1).every(d => new Date(`${d}T12:00:00Z`).getUTCDay() === 5), 'Fridays'); assert.equal(closes.at(-1), '2026-12-25', 'December 31 was a Thursday');
  assert.equal(nearIso(R.weeklyCloses(memberSeries(20, { end: '2026-12-18' })).at(-1).date), '2026-12-18', 'a Friday closes its week');
  assert.deepEqual([R.weeklyCloses(null), R.weeklyCloses([['oops', 1, 1], ['2026-12-18', 0, 5], ['2026-12-18', 5, null]])], [[], []]);
  // By hand: the average return above cash, for a year, over how much it swings in a year.
  const pts = R.weeklyCloses(memberSeries(60)), r = pts.slice(1).map((x, i) => x.portIdx / pts[i].portIdx - 1), mean = r.reduce((a, b) => a + b) / r.length, sd = Math.sqrt(r.reduce((a, b) => a + (b - mean) ** 2, 0) / (r.length - 1));
  const m = R.computeRiskMetrics(pts, R.RISK_CASH, 52), at = (v, hand) => assert.ok(Math.abs(v - hand) < Math.abs(hand) * 0.02, `${v} or ${hand}`); assert.equal(m.days, 52); at(m.port.vol, sd * Math.sqrt(52)); at(m.port.sharpe, (mean * 52 - R.RISK_CASH / 100) / (sd * Math.sqrt(52)));
  let peak = 0, worst = 0; for (const x of pts) { peak = Math.max(peak, x.portIdx); worst = Math.min(worst, x.portIdx / peak - 1); } assert.ok(Math.abs(m.port.maxDD - worst) < 1e-12);
});

test('Risk scorecard on a member’s page: what it says, and when it isn’t there', () => {
  const sc = (weeks) => ({ bench: 'S&P 500 (SPY)', series: memberSeries(weeks) }), view = {}, R = riskPage(view), full = R.memberRiskHtml(sc(60), false), words = plain(full);
  assert.match(words, /^Risk & reward scorecard \[followers\] How much return came with the risk taken, next to the S&P 500\. Past 12 months Sharpe ratio/); assert.match(words, /From 52 weekly returns, with cash at 4% a year, the same for every member\./); assert.ok(!words.includes('(SPY)'));
  assert.equal(full.match(/<div class="rounded-xl/g).length, 4); assert.match(words, /Show all 8 measures/); view.riskAll = true; const all = plain(R.memberRiskHtml(sc(60), false)); assert.match(all, /Up in \d+% of weeks/); assert.match(all, /gains kept in its up weeks/); assert.ok(!/\bdays?\b/.test(all), 'weeks, never days'); assert.match(all, /Show fewer/);
  // A younger page says since when, and that little can be read into it. Under 15 weeks there's nothing to say, and only its owner hears why.
  view.riskAll = false; assert.match(plain(R.memberRiskHtml(sc(24), false)), /Since 2026-07-\d\d .*Only 2[234] weeks so far, so these numbers can still swing a lot\./);
  assert.equal(R.memberRiskHtml(sc(10), false), ''); assert.match(plain(R.memberRiskHtml(sc(10), true)), /once they cover about four months\.$/); assert.deepEqual([R.memberRiskHtml({}, true), R.memberRiskHtml({ series: memberSeries(60) }, false)], ['', ''], 'returns that aren’t shared');
  // Nothing rounds to "-0.00", and what's below zero has a real minus.
  const P = { sharpe: -0.004, sortino: null, vol: 0.05, maxDD: -0.0002, calmar: null, cagr: 0 }, tiles = R.riskTiles({ port: P, bench: { ...P, sharpe: -1.234 }, beta: -0.001, corr: 0, alpha: -0.0001, trackingError: 0.1, infoRatio: NaN, upCapture: null, downCapture: -0.113, upDays: 0.5 }, 'S&P 500');
  const said = tiles.map(t => `${t.value} ${t.sub}`).join(' | '); assert.doesNotMatch(said, /[-−]0(\.0+)?(%|\b(?!\.))/, said); assert.ok(!said.includes('-'), 'no hyphen for a minus'); assert.match(said, /S&P 500: −1\.23/); assert.match(said, /— \/ −11%/); assert.match(said, /^0\.00 /);
});

test('A member’s chart ends at the return above it, also where older months have one point a week', () => {
  const range = new Function('SHOW_DAYS', 'isPeriod', 'periodDays', `${cut('app/28-showcase.js', 'showcaseRange')}\nreturn showcaseRange;`)({ '1M': 30, '3M': 91, '1Y': 365 }, () => false, () => []);
  const series = memberSeries(80), last = (s) => s.at(-1), near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} or ${b}`);
  const line = range(series, '1Y', { p: 23.4, b: -5.1 }); near(last(line).p, 23.4); near(last(line).b, -5.1); assert.deepEqual([line[0].p, line[0].b], [0, 0], 'and starts at zero'); assert.ok(line[0].date <= line[1].date);
  near(last(range(series, '1Y')).p, (series.at(-1)[1] / series.findLast(x => x[0] <= '2025-12-31')[1] - 1) * 100); near(last(range(series, 'ALL', { p: 12 })).p, 12); assert.equal(last(range(series.map(x => x.slice(0, 2)), '1Y', { p: 12, b: null })).b, null);
});

// ---- Gains & losses ----
test('Gains & losses: a year and a day makes it long-term, and every total adds up', () => {
  const E = new Function(`${lines('app/06-accounting.js', 'const longFrom =')}\n${srcOf('app/06-accounting.js').match(/(?:const heldLong = |function heldLong\()[^]*?\n(?=\S)/)[0]}\nconst TAX2026 = { capLossLimit: { mfs: 1500, other: 3000 } }, state = { taxReturn: null };\n${lines('tools/gains.js', 'const lossLimit =')}\n${cut('tools/gains.js', 'gainSums', 'capitalBuckets', 'gainMeaning')}\nconst fmtUSD = (n) => '$' + n.toFixed(2).replace(/\\B(?=(\\d{3})+\\b)/g, ',');\nreturn { longFrom, heldLong, gainSums, gainMeaning };`)();
  // The first long-term day is the day the accounting turns, for every day of a leap year too.
  assert.deepEqual(['2025-01-10', '2024-02-29', '2023-03-01', '2025-12-31'].map(E.longFrom), ['2026-01-11', '2025-03-01', '2024-03-02', '2027-01-01']);
  for (let t = Date.UTC(2023, 11, 1); t < Date.UTC(2025, 2, 5); t += 864e5) { const d = new Date(t).toISOString().slice(0, 10), from = E.longFrom(d), before = new Date(Date.parse(from) - 864e5).toISOString().slice(0, 10); assert.ok(E.heldLong(d, from) && !E.heldLong(d, before), d); }
  const s = E.gainSums([{ sellId: 1, gain: 500, long: false }, { sellId: 1, gain: -200, long: true }, { sellId: 2, gain: -50, long: false }, { sellId: 3, gain: 0, long: false, missing: true }]);
  assert.deepEqual([s.n, s.up, s.down, s.net], [2, 500, -250, 250], 'one sale of two purchases is one sale; an unknown cost counts in nothing'); assert.deepEqual([s.short, s.long], [{ n: 2, up: 500, down: -50, net: 450 }, { n: 1, up: 0, down: -200, net: -200 }]);
  const say = (st, lt) => E.gainMeaning({ short: { net: st }, long: { net: lt } }, '2026');
  assert.equal(say(450, 300), ''); assert.equal(say(0, 0), ''); assert.equal(say(-400, -100), 'Losses cancel gains first. Of the $500.00 left over, all can come off your other income for 2026.');
  assert.equal(say(-9000, 4000), 'Losses cancel gains first. Of the $5,000.00 left over, $3,000.00 can come off your other income for 2026 and $2,000.00 waits for the next year.');
  assert.equal(say(-400, 1000), 'Your short-term loss cancels part of your long-term gain. That leaves $600.00 to be taxed at the long-term rate.'); assert.equal(say(1000, -400), 'Your long-term loss cancels part of your short-term gain. That leaves $600.00 to be taxed like your pay.');
});

test('Gains & losses: the page opens on the newest year with a sale, and what isn’t known says so instead of counting', () => {
  const code = `${['tax', 'taxes-page', 'gains'].map(f => srcOf(`tools/${f}.js`)).join('\n')}\nkeepFocus = (draw) => draw(); const saved = []; downloadCsv = (...a) => saved.push(a);`;
  const draw = (trades, { hidden = false, type = 'brokerage' } = {}) => { const p = moneyPage({ today: '2027-01-02', trades, hidden, prices: { AAA: 130, BBB: 40, CCC: 10 }, more: { code, names: 'GL, renderGains, pressGains, saved' } });
    p.state.accounts = [{ id: 'a', name: 'Brokerage', type }]; p.renderGains(p.computePortfolio()); return Object.assign(p, { press: (k, v) => p.pressGains({ target: { closest: (sel) => sel === `[data-gl-${k}]` ? { getAttribute: () => v } : null } }) }); };
  // AAA: 10 bought in 2024 and 10 in 2026, 15 sold in 2026: 10 long-term, 5 short-term. BBB: a loss in 2025.
  const trades = [['AAA', '2024-01-10', 10, 50], ['AAA', '2026-03-02', 10, 100], ['BBB', '2024-05-01', 10, 60], ['BBB', '2025-02-03', -10, 45], ['AAA', '2026-06-15', -15, 120]], p = draw(trades), sum = () => p.text('gl-sum');
  assert.match(sum(), /^2027 2026 2025 All \+\$800\.00 Made on what you sold in 2026, from 1 sale Short-term Held a year or less \+\$100\.00 Gains \$100\.00 Losses \$0\.00 1 sale\. A gain is taxed like your pay\. Long-term Held longer than a year \+\$700\.00 Gains \$700\.00 Losses \$0\.00 1 sale\. .* 1 sale is in both, because you bought the shares at different times\.$/, 'in January it isn’t an empty 2027, and the counts explain themselves');
  p.press('year', '2025'); assert.doesNotMatch(sum(), /in both/); assert.match(sum(), /−\$150\.00 Lost on what you sold in 2025, from 1 sale .*None sold\. .*can come off your other income for 2025/); p.press('year', '2027'); assert.match(sum(), /You haven’t sold anything in 2027 so far\.$/); assert.ok(p.box('gl-list').off);
  p.press('year', 'all'); assert.match(sum(), /\+\$650\.00 Made on what you sold since 2025, from 2 sales .*Year by year .*2026 \+\$100\.00 \+\$700\.00 \+\$800\.00 2025 −\$150\.00 \$0\.00 −\$150\.00/); p.press('term', 'long'); assert.match(p.text('gl-list'), /AAA 10 on Jun 15, 2026 Jan 10, 2024 \$1,200\.00 \$500\.00 \+\$700\.00 Long-term$/); p.press('term', 'short'); assert.match(p.text('gl-list'), /AAA 5 on Jun 15, 2026 Mar 2, 2026 \$600\.00 \$500\.00 \+\$100\.00 Short-term BBB 10 on Feb 3, 2025 May 1, 2024 \$450\.00 \$600\.00 −\$150\.00 Short-term$/);
  p.press('csv', ''); assert.equal(p.saved[0][0], 'folio-gains-all.csv'); assert.deepEqual(p.saved[0][2].map(r => [r[0], r[1], r[2], r[3], r[6], r[7]]), [['AAA', 10, '2024-01-10', '2026-06-15', '700.00', 'Long-term'], ['AAA', 5, '2026-03-02', '2026-06-15', '100.00', 'Short-term'], ['BBB', 10, '2024-05-01', '2025-02-03', '-150.00', 'Short-term']]);
  // What's still held: 5 AAA bought on March 2, long-term from March 3.
  assert.match(p.text('gl-open'), /^Not sold yet .*Short-term \+\$150\.00 1 purchase Long-term \$0\.00 0 purchases Together \+\$150\.00 1 purchase Next to turn long-term .*AAA 5 shares Mar 2, 2026 Mar 3, 2027 in 60 days \+\$150\.00$/);
  // No cost, no purchase, no date: each says so, with a way to fix it, and only known gains are in the total.
  const gaps = draw([['AAA', '2026-01-05', 10, 0], ['AAA', '2026-06-15', -5, 120], ['BBB', '2026-06-16', -5, 45], ['CCC', '2026-06-01', 10, 5, { dateUnknown: true }], ['CCC', '2026-07-01', -5, 9]]), s = gaps.text('gl-sum');
  assert.match(s, /\+\$20\.00 Made on what you sold in 2026, from 1 sale/); assert.match(s, /AAA isn’t counted, because Folio doesn’t know what you paid\./); assert.match(s, /Some BBB isn’t counted, because its purchase isn’t in Folio\. Add the purchase/); assert.match(s, /CCC counts as short-term until Folio knows when you bought it\. Add the date/); assert.match(gaps.box('gl-sum').innerHTML, /data-fix-date="4"/);
  // Selling inside a retirement account isn't taxed, so there's nothing to split. Nothing sold: says so. Hidden amounts stay hidden.
  const ira = draw(trades, { type: 'roth' }); assert.equal(ira.blank(), 'Nothing to split here'); assert.ok(ira.box('gl-open').off && ira.box('gl-fine').off); assert.equal(draw(trades.slice(0, 1)).blank(), 'Nothing sold yet');
  const covered = draw(trades, { hidden: true }); for (const id of ['gl-sum', 'gl-list', 'gl-open']) assert.doesNotMatch(covered.text(id), /\$\d/, id);
});

test('Losses you could use: what selling would do this year, and the 30-day rule across every account', () => {
  const code = `${['tax', 'taxes-page', 'gains'].map(f => srcOf(`tools/${f}.js`)).join('\n')}\nkeepFocus = (draw) => draw();\n${cut('app/25-cloud.js', 'getEasterSundayUTC', 'nthWeekdayOfMonth', 'lastWeekdayOfMonth', 'observedFixedHoliday', 'ymdKey', 'getUSMarketHolidays')}`;
  const draw = (trades, { today = '2027-01-02', tax = null, view = 'all', hidden = false, prices = { AAA: 130, BBB: 40, CCC: 10 } } = {}) => { const p = moneyPage({ today, trades, hidden, prices, more: { code, names: 'GL, renderGains, pressGains' } });
    p.state.accounts = [{ id: 'a', name: 'Brokerage', type: 'brokerage' }, { id: 'b', name: 'My Roth', type: 'roth' }]; p.state.accountView = view; p.state.taxReturn = tax; p.renderGains(p.computePortfolio()); return Object.assign(p, { say: () => p.text('gl-loss') }); };
  const B = ['BBB', '2026-06-01', 10, 60, { account: 'a' }], C = ['CCC', '2024-01-10', 10, 50, { account: 'a' }], A = ['AAA', '2024-01-10', 10, 50, { account: 'a' }], sold = (usd) => ['AAA', '2027-02-01', -10, 50 + usd / 10, { account: 'a' }];
  // The largest loss first. Without their pay, no saving is worked out.
  const p = draw([A, B, C]); assert.match(p.say(), /^Losses you could use 2 purchases are worth \$600\.00 less than you paid\. Once you sell, a loss cancels gains first, then up to \$3,000 of other income a year\. Sell by December 31, 2027 for it to count for 2027\. Selling all of them now would take \$600\.00 off your other income for 2027\. Fill in your 2026 taxes to see what that could save\. Purchase .* CCC 10 shares Jan 10, 2024 \$500\.00 \$100\.00 −\$400\.00 Long-term BBB 10 shares Jun 1, 2026 \$600\.00 \$400\.00 −\$200\.00 Short-term Nothing you bought in the last 30 days gets in the way of selling these\. After you sell at a loss, don’t buy the same stock or fund again until February 2, 2027, in any account\./);
  assert.ok(p.shown.includes('gl-loss'), 'an old link to Tax losses lands here'); assert.ok(draw([A]).box('gl-loss').off, 'nothing at a loss, no such part'); assert.ok(draw([['CCC', '2024-01-10', 10, 50, { account: 'b' }], A]).box('gl-loss').off, 'a loss inside a retirement account is no use');
  // Gains of this year go first, and what’s too much for one year waits.
  const mar = { today: '2027-03-01' }, pay = { status: 'single', wages: 100000, state: 'TX' };
  assert.match(draw([A, sold(1000), B, C], mar).say(), /would cancel \$600\.00 of your 2027 gains\./); assert.match(draw([A, sold(250), B, C], mar).say(), /would cancel \$250\.00 of your 2027 gains and take \$350\.00 off your other income for 2027\./);
  const big = ['CCC', '2024-01-10', 1000, 19, { account: 'a' }]; assert.match(draw([A, sold(1000), big], mar).say(), /^Losses you could use One purchase is worth \$9,000\.00 less .* Selling it now would cancel \$1,000\.00 of your 2027 gains, take \$3,000\.00 off your other income for 2027, and leave \$5,000\.00 for 2028\./); assert.match(draw([big], { ...mar, tax: { status: 'mfs' } }).say(), /then up to \$1,500 of other income .* take \$1,500\.00 off your other income for 2027 and leave \$7,500\.00 for 2028\./);
  // With their pay: 22% on pay, 15% on long-term gains. In the 12% bracket a long-term gain isn’t taxed anyway.
  assert.match(draw([A, B, C], { ...mar, tax: pay }).say(), /That’s about \$132 less federal tax, at the rates from your 2026 taxes\./); assert.match(draw([A, sold(1000), B, C], { ...mar, tax: pay }).say(), /about \$90 less federal tax/); assert.match(draw([A, sold(1000), B, C], { ...mar, tax: { ...pay, wages: 50000 } }).say(), /That wouldn’t change your federal tax/);
  const full = draw([A, ['BBB', '2026-06-01', 1000, 60, { account: 'a' }], ['BBB', '2027-02-01', -900, 40, { account: 'a' }]], { ...mar, tax: pay }).say(); assert.match(full, /Selling it now would leave \$2,000\.00 for 2028\. Purchase/, 'this year’s limit is used up already');
  // The market’s last day of the year, and the days after it. (December 31, 2028 is a Sunday.)
  assert.match(draw([C], { today: '2028-12-29' }).say(), /Sell by December 29, 2028 for it to count for 2028 \(today\)\./); assert.match(draw([C], { today: '2028-12-01' }).say(), /\(28 days left\)/);
  assert.match(draw([A, ['AAA', '2028-06-01', -10, 90, { account: 'a' }], C], { today: '2028-12-30' }).say(), /The market is done for 2028, so a sale counts for 2029\. Selling it now would take \$400\.00 off your other income for 2029\./, '2028’s gains are out of reach');
  // The same stock, bought 30 days ago or less: in any account, also when only one account is on the page.
  const note = (day, account = 'a', more = {}) => (draw([C, ['CCC', day, 5, 9, { account, ...more }]], { view: 'a' }).say().match(/Long-term (.*?) After you sell/) || [])[1];
  assert.equal(note('2026-12-20'), 'You also bought CCC on Dec 20, 2026. Sell those shares too, or wait until Jan 20, 2027. Otherwise this loss may not count yet.'); assert.match(note('2026-12-03'), /^You also bought CCC on Dec 3, 2026\./); assert.match(note('2026-12-02'), /^Nothing you bought in the last 30 days/, 'a day too long ago');
  assert.equal(note('2026-12-20', 'b'), 'You also bought CCC on Dec 20, 2026 in My Roth. Wait until Jan 20, 2027 to sell this one, or some of its loss may be gone for good.');
  assert.equal(note('2026-12-20', 'a', { dateUnknown: true }), 'Another purchase of CCC has no date. If it was in the last 30 days, this loss may not count yet. Add the date'); assert.match(draw([C, ['CCC', '2026-12-20', 5, 9, { account: 'a', dateUnknown: true }]]).box('gl-loss').innerHTML, /data-fix-date="2"/);
  const own = draw([['CCC', '2026-12-20', 10, 50, { account: 'a' }]]).say(); assert.match(own, /Nothing you bought in the last 30 days gets in the way of selling it\./, 'selling everything of it is fine');
  // Undated, no cost, hidden amounts, and a long list.
  const odd = draw([['CCC', '2026-06-01', 10, 50, { account: 'a', dateUnknown: true }], ['BBB', '2026-06-01', 10, 0, { account: 'a' }]]); assert.match(odd.say(), /^Losses you could use One purchase is .* CCC 10 shares Add the date \$500\.00/); assert.doesNotMatch(odd.say(), /BBB/); assert.doesNotMatch(draw([A, B, C], { hidden: true }).say(), /\$\d/);
  const many = draw(Array.from({ length: 8 }, (_, i) => ['CCC', `2024-0${i + 1}-10`, 10, 20 + i, { account: 'a' }])), rows = () => many.box('gl-loss').innerHTML.match(/class="pl-a"/g).length; assert.equal(rows(), 5); assert.match(many.say(), /Show all 8/); many.pressGains({ target: { closest: (sel) => sel === '[data-gl-more]' ? { getAttribute: () => 'loss' } : null } }); assert.equal(rows(), 8); assert.doesNotMatch(many.say(), /Show all/);
});

test('A page without account buttons counts every account', () => {
  const groups = new Function(`${srcOf('app/12-research.js').match(/const NAV_GROUPS = \{[\s\S]*?\n\};/)[0]} return NAV_GROUPS;`)(), alone = Object.values(groups).filter(tabs => tabs.length === 1).flat();
  assert.deepEqual(alone, ['tax-estimator', 'net-worth']); assert.match(srcOf('app/12-research.js'), /'workspace-nav'\)\.classList\.toggle\('is-alone', tabs\.length === 1\)/); assert.match(srcOf('styles.css'), /#workspace-nav\.is-alone \{ display:none; \}/);
  for (const [file, name] of [['tools/tax.js', 'folioTaxFacts'], ['tools/networth.js', 'folioPortfolioValue']]) assert.match(cut(file, name), /computePortfolio\(null, 'all'\)/, `${name}: every account, whichever one is picked`);
});

// ---- Who sees which part of a member's page ----
const SHOWCASE_CODE = () => `${cut('app/05-market.js', 'shiftDate')}\n${lines('app/28-showcase.js', 'const showcase =', 'function sharedHere(', 'const showcaseCols =', 'const showcaseWhole =', 'const followersLevel =', 'const showcasePast =', 'const PERF_KEYS =', 'const keepReturns =', 'const tradeKeys =')}\n${SETTINGS_CODE}\n${srcOf('app/28-showcase.js').match(/const showcaseMissing = [^]*?\n};/)[0]}
  ${cut('app/28-showcase.js', 'loadShowcaseDelay', 'loadShowcase', 'saveShowcase', 'showcaseTradesOnly', 'showcaseCopies', 'maybePublishShowcase').replace(/^(?=function (loadShowcaseDelay|loadShowcase|saveShowcase|maybePublishShowcase)\()/gm, 'async ')}`;

test('Followers only: a save never makes it public, and choosing who sees the returns never takes them off the page', async () => {
  const save = async (want, { row = null, old = false, ready = true, pid = 'p1' } = {}) => {
    const sent = [], tries = [], fail = { data: null, error: { code: '42703', message: 'column profile_showcase.followers_perf does not exist' } };
    const put = (v) => { const q = { eq: () => q, select: () => q, single: async () => { tries.push(v); if (old && 'followers_perf' in v) return fail; sent.push(v); return { data: { ...row, ...v } }; } }; return q; };
    const env = { accountPlan: { user: { id: 'u1' } }, state: { activePortfolioId: pid }, TODAY_STR: '2027-01-02', needPage: async () => {}, refreshReports: async () => {}, checkPublished() {}, notePosted() {}, setTimeout, clearTimeout, console, window: { folioGifts: { step() {} } },
      supabaseClient: { from: () => ({ update: put, upsert: put, select: (cols) => ({ eq: () => ({ maybeSingle: async () => old && /followers/.test(cols) ? fail : { data: row } }) }) }), rpc: async () => ({ data: { by_date: true } }) },
      buildShowcase: ({ perf, holdings }) => ({ pid, asOf: '2027-01-02', ...(perf && ready ? { total: 9, returns: { ALL: { p: 9 } }, series: [['2026-01-01', 1, 1]] } : {}), ...(holdings === 'none' ? {} : { holdings: [{ t: 'AAA' }] }) }) };
    const page = new Function(...Object.keys(env), `${SHOWCASE_CODE()}\nreturn { showcase, loadShowcase, saveShowcase, showcaseSettings, followersLevel, showcaseWhole };`)(...Object.values(env));
    await page.loadShowcase(); await page.saveShowcase({ enabled: true, values: false, delay: 0, activity: false, ...want }); const v = sent[0], back = page.showcaseSettings(page.showcase.row);
    return { v, tries, level: page.followersLevel(), cols: [v.show_performance, v.holdings, v.followers_perf, v.followers_holdings], back: [back.perf, back.perfFor, back.holdings, back.holdingsFor] };
  };
  const all = { perf: true, perfFor: 'followers', holdings: 'all', holdingsFor: 'followers' };
  let x = await save(all); assert.deepEqual(x.cols, [false, 'none', true, 'all'], 'the public columns say nothing is shared'); assert.deepEqual(x.back, [true, 'followers', 'all', 'followers'], 'and it reads back as it was chosen');
  x = await save({ ...all, perfFor: 'everyone' }); assert.deepEqual(x.cols, [true, 'none', false, 'all']); assert.deepEqual(x.back, [true, 'everyone', 'all', 'followers']);
  x = await save({ perf: true, holdings: 'top' }); assert.deepEqual(x.cols, [true, 'top', false, 'none'], 'everyone, unless it’s asked for'); assert.deepEqual(x.back, [true, 'everyone', 'top', 'everyone']);
  x = await save({ perf: false, perfFor: 'followers', holdings: 'none', holdingsFor: 'followers' }); assert.deepEqual(x.cols, [false, 'none', false, 'none']); assert.deepEqual([x.back[0], x.back[2]], [false, 'none']);
  // A database from before "Followers only": what was asked for everyone is saved, and nothing asks for the new columns.
  x = await save({ perf: true, holdings: 'top' }, { old: true, row: { show_performance: true, holdings: 'top', snapshot: {} } }); assert.deepEqual([x.level, x.tries.length, 'followers_perf' in x.v, x.v.show_performance, x.v.holdings], [false, 1, false, true, 'top']);
  x = await save(all, { old: true }); assert.deepEqual([x.v.show_performance, x.v.holdings, 'followers_perf' in x.v], [false, 'none', false], 'never public instead');
  // Returns still loading: the ones on the page stay. Not those of another portfolio, and not when they're turned off.
  const was = { delay_days: 0, show_performance: true, holdings: 'top', snapshot: { pid: 'p1', holdings: [{ t: 'AAA' }] }, followers: { total: 5, returns: { ALL: { p: 5 } }, series: [['2025-01-01', 1, 1]] } };
  x = await save(all, { row: was, ready: false }); assert.deepEqual([x.v.snapshot.total, x.v.snapshot.series.length], [5, 1]); x = await save(all, { row: was }); assert.equal(x.v.snapshot.total, 9, 'newer ones win');
  x = await save(all, { row: was, ready: false, pid: 'p2' }); assert.equal(x.v.snapshot.series, undefined); x = await save({ ...all, perf: false }, { row: was, ready: false }); assert.equal(x.v.snapshot.series, undefined);
});

test('Public, Followers only, Private: each part of a page says who sees it, and what’s locked is only named', () => {
  const page = ({ me = '', as = false, sc = null, activity = null, follow = null } = {}) => new Function('memberView', 'accountPlan', 'lineIcon', 'escapeHtml', 'fmtCount', `${lines('app/18a-pills.js', 'const pillNote =')}\n${cut('app/02-helpers.js', 'andMore')}\n${cut('app/21-profile.js', 'pageSeenBy', 'audTag', 'postsAsSeen')}\n${lines('app/21-profile.js', 'const AUDIENCE =', 'const audHead =')}\n${cut('member/report.js', 'memberLockedHtml', 'memberPrivateHtml')}\nreturn { pageSeenBy, audTag, audHead, memberLockedHtml, memberPrivateHtml };`)(
    { name: 'marlow', activity, follow, asVisitor: as, data: { display_name: 'Marlow <Hart>' }, showcase: sc }, { user: me ? { id: 'x' } : null, username: me }, (k) => `{${k}}`, (x) => String(x).replace(/</g, '&lt;').replace(/>/g, '&gt;'), String);
  // The database says it. One that doesn't yet: from what shows, so a tag is never kinder than the truth.
  const says = { performance: 'followers', holdings: 'everyone', amounts: 'nobody', trades: 'pro' }; assert.equal(page().pageSeenBy({ seen_by: says, show: {} }), says);
  assert.deepEqual(page({ activity: { posting: true, audience: 'pro' } }).pageSeenBy({ show: { performance: true, holdings: 'top', values: false }, size: '$10K–$25K' }), { performance: 'everyone', holdings: 'everyone', amounts: 'everyone', trades: 'pro' });
  assert.deepEqual(page({ activity: { posting: true, trades: false } }).pageSeenBy({ show: { performance: false, holdings: 'none', values: false } }), { performance: 'nobody', holdings: 'nobody', amounts: 'nobody', trades: 'nobody' }); assert.deepEqual(Object.values(page().pageSeenBy(null)), ['nobody', 'nobody', 'nobody', 'nobody']);
  // The same words everywhere. Visitors can ask what a tag means; on their own page it opens the choices, except while looking as a visitor.
  const tag = (who, o) => page(o).audTag(who); assert.deepEqual(['everyone', 'followers', 'pro', 'nobody', 'something new'].map(w => plain(tag(w)).replace(/^\{\w+\}/, '')), ['Public', 'Followers only', 'Pro members', 'Private', 'Private']);
  assert.match(tag('followers'), /^<span [^>]*data-pill-text="Only people who follow Marlow &lt;Hart&gt; can see this\."/); assert.match(tag('followers', { me: 'sam', follow: { i_follow: true } }), /You’re one of them\./);
  assert.match(tag('everyone', { me: 'marlow' }), /^<button type="button" data-member-share [^>]*title="Change who sees this"/); assert.match(tag('everyone', { me: 'marlow', as: true }), /^<span /); assert.match(page().audHead('Top holdings', 'followers'), /<h2 class="sec-title">Top holdings<\/h2><span class="aud aud-followers"/);
  // One card for everything followers get: its parts, never what's in them, and a way in.
  const some = { performance: 'followers', holdings: 'followers', amounts: 'followers', trades: 'followers' }, card = (seen, o) => plain(page(o).memberLockedHtml(seen, 'Marlow Hart')), three = { posting: true, audience: 'followers', locked: 3, total: {} };
  assert.equal(card(some, { activity: three }), '{key}Followers only Marlow Hart keeps these for followers {trend}Returns and risk scorecard {grid}Holdings {mix}3 trades {coin}Portfolio size Follow to see them With a free account'); assert.doesNotMatch(card(some, { me: 'sam', activity: three }), /free account/);
  assert.equal(card({ holdings: 'followers' }, { me: 'sam' }), '{key}Followers only Marlow Hart keeps this for followers {grid}Holdings Follow to see it'); assert.match(card({}, { activity: { ...three, locked: 1 } }), /\{mix\}1 trade Follow to see it/); assert.equal(card({ performance: 'everyone', holdings: 'nobody', trades: 'pro' }, { activity: { ...three, audience: 'pro' } }), '');
  // What nobody sees is one quiet line at the end, not a page full of locks.
  assert.equal(plain(page().memberPrivateHtml({ performance: 'everyone', holdings: 'nobody', trades: 'nobody', amounts: 'nobody' })), '{lock}Private Holdings, trades and dollar amounts'); assert.equal(page().memberPrivateHtml(some), '');
});

test('Database: what a member keeps for followers is read in few places, and each asks who’s there', () => {
  const sql = readFileSync(path.join(ROOT_DIR, 'supabase/setup/all_migrations.sql'), 'utf8'), newest = new Map(), names = (rx) => [...newest].filter(([, t]) => rx.test(t)).map(([n]) => n).sort();
  for (const m of sql.matchAll(/create or replace function\s+(?:public\.)?(\w+)\s*\([\s\S]*?\bas\s+(\$\w*\$)([\s\S]*?)\2/gi)) newest.set(m[1], m[0].replace(/--[^\n]*/g, ''));
  // A new function on this list hands out what's for followers. It has to ask follows_member() first. (set_follow_approval only moves a member's own parts there.)
  assert.deepEqual(names(/followers_perf|followers_holdings|showcase_whole|\.followers\b/), ['profile_showcase_checked', 'profile_showcase_join', 'profile_showcase_split', 'profile_showcase_trim', 'public_showcase', 'set_follow_approval', 'share_facts', 'showcase_open', 'showcase_view', 'showcase_whole', 'visible_holdings']);
  const users = names(/showcase_view\(/).filter(n => n !== 'showcase_view').map(n => newest.get(n)).join('\n'); assert.equal(users.match(/showcase_view\(/g).length, 3); assert.equal(users.match(/showcase_view\(p\.id, s, (follows_member\(p\.id\)|false)\)/g).length, 3, 'inside only for followers and the owner');
  // Posts with trades: whoever shows them asks can_see_trades, itself or through post_items and post_card. The rest count them, or work on a member's own.
  assert.deepEqual(names(/\bprofile_activity\b/).filter(n => !/can_see_trades\(|post_items\(|post_card\(/.test(newest.get(n))), ['admin_retention', 'comment_remove', 'first_page_make', 'first_step_done', 'leaderboard_values', 'post_recent_trades', 'showcase_activity', 'showcase_release', 'shown_trades', 'sync_trade_posts']);
  assert.match(newest.get('first_page_make'), /c\.trades_for = 'followers'/); assert.match(newest.get('can_see_trades'), /when 'followers' then public\.follows_member\(p_owner\)/); assert.match(newest.get('follows_member'), /is_blocked|blocks|p_owner = auth\.uid\(\)|p_owner is not distinct from auth\.uid\(\)/);
  // Nobody can call the parts that don't ask.
  const mig = readFileSync(path.join(ROOT_DIR, 'supabase/migrations/20270405000000_followers_only.sql'), 'utf8'); for (const f of ['follows_member', 'showcase_whole', 'showcase_open', 'showcase_view', 'profile_showcase_join', 'profile_showcase_split']) assert.match(mig, new RegExp(`revoke execute on function [^;]*public\\.${f}\\([^;]*from public, anon, authenticated;`), f);
  // The site and the database know the same audiences.
  assert.match(mig, /check \(trades_for in \('everyone', 'followers', 'pro'\)\)/); assert.match(srcOf('app/21-profile.js'), /const AUDIENCE = \{ everyone: \['Public', 'globe'\], followers: \['Followers only', 'key'\], pro: \['Pro members', 'star'\], nobody: \['Private', 'lock'\] \};/);
});
