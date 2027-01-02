// Members' own data must come through every update of the site unchanged. The publish workflow runs this file on its own
// (no packages needed) and stops when it fails, so a page that would lose or change saved data never goes online.
//   node --test tests/member-data.test.mjs
// When the way something is saved changes: ADD a sample of the new shape below, and never remove or edit an old one.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..'), read = (f) => readFileSync(path.join(ROOT, f), 'utf8');
const copy = (x) => JSON.parse(JSON.stringify(x));

// Folio's real saving code, with a pretend browser and a pretend account around it.
function visit({ store = {}, rows = [], settings = null, me = null, chips = [] } = {}) {
  const kept = new Map(Object.entries(store)), db = { rows: copy(rows), settings: copy(settings), refuse: '' };
  const localStorage = { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, String(v)), removeItem: (k) => kept.delete(k) };
  const now = () => new Date(Date.UTC(2027, 0, 1) + (db.tick = (db.tick || 0) + 1) * 1000).toISOString();
  const from = (table) => {
    const answer = async (one, wrote) => ({ data: db.refuse && wrote ? null : one, error: db.refuse && wrote ? { code: 'P0001', message: db.refuse } : null });
    if (table === 'user_settings') return {
      select: () => ({ eq: () => ({ maybeSingle: () => answer(copy(db.settings)) }) }),
      upsert: (r) => { if (!db.refuse) db.settings = { data: copy(r.data), updated_at: now() }; return { select: () => ({ maybeSingle: () => answer(db.settings, true) }) }; }
    };
    return {
      select: () => ({ order: () => answer(copy(db.rows)) }),
      upsert: (r) => {
        let row = db.rows.find(x => x.local_id === r.local_id);
        if (!db.refuse) { if (!row) db.rows.push(row = { id: `row-${r.local_id}`, local_id: r.local_id, created_at: now() }); Object.assign(row, { name: r.name, data: copy(r.data), updated_at: now() }); }
        return { select: () => ({ single: () => answer(copy(row), true) }) };
      },
      delete: () => ({ eq: async (_, id) => { db.rows = db.rows.filter(x => x.id !== id); return { error: null }; } })
    };
  };
  const cloud = read('src/app/25-cloud.js'), ref = read('src/app/03-reference.js');
  const window = { addEventListener() {}, getTrackedTickers: () => [], openAuthModal() {}, folioFirsts: { auth() {}, did() {} } }, document = { addEventListener() {}, getElementById: () => null, querySelectorAll: (q) => q === '[data-local-save]' ? chips : [], visibilityState: 'visible' };
  const run = new Function('window', 'document', 'localStorage', 'supabaseClient', 'accountPlan', `
    const setPressed = () => {}, typedValue = new Set(), escapeHtml = String, fmtCount = String, LAST_PRICES_KEY = 'p';
    const updateAll = () => {}, syncHeaderWithState = () => {}, populatePortfolioSelect = () => {}, fetchLiveStockPrices = () => {}, isPro = () => true, _folioNotify = () => {}, isRealSeries = () => false, shiftDate = () => '', getMeta = () => ({});
    const TODAY_STR = '2026-12-28', console = { warn() {} };
    ${ref.slice(ref.indexOf('const ACCOUNT_TYPES'))}
    ${read('src/app/04-state.js')}
    ${cloud.slice(cloud.indexOf('const CLOUD_LIMITS'), cloud.indexOf('window.markPortfolioUnsaved'))}
    return { state, StorageEngine, accountPrefs, applyAccountPrefs, PREF_FIELDS, PREF_INPUTS, DATA_VERSION, cloudSync: window.cloudSync, prefSync: window.prefSync };`);
  window.folioGifts = { step() {} };
  const page = run(window, document, localStorage, { from }, { user: me ? { id: me } : null, status: 'ready' });
  return { ...page, db, kept, opened: page.StorageEngine.load(), saved: () => JSON.parse(kept.get('folio_workspace_v3')) };
}
const settle = () => new Promise(r => setTimeout(r, 30));

// ---- One sample of every shape saved so far. Add new ones; never change these. ----
const TRADES = [
  { id: 1, account: 'acct_main', ticker: 'AAPL', date: '2024-02-12', action: 'Buy', shares: 45.125, price: 128.3333, collapsed: true },
  { id: 2, account: 'acct_roth', ticker: 'KO', date: '2026-12-28', action: 'Buy', shares: 60, price: 0, collapsed: true, dateUnknown: true, priceUnknown: true },
  { id: 3, account: 'acct_main', ticker: 'BRK-B', date: '2026-10-05', action: 'Sell', shares: 5, price: 415, collapsed: true, somethingNew: { a: 1 } }
];
const BOOK = { accounts: [{ id: 'acct_main', name: 'Brokerage', type: 'brokerage' }, { id: 'acct_roth', name: 'My Roth', type: 'roth' }], transactions: TRADES, selectedTickers: ['AAPL', 'KO', 'BRK-B'], customSectors: { AAPL: 'Technology' }, targetWeights: { AAPL: 40.5, KO: 59.5 } };
const SETTINGS = { version: 1, fields: { perfRange: '1Y', divRange: 'ALL', btHorizon: 7, mclRealMode: false }, inputs: { 'ret-age': '41', 'mcl-goal': '900000', 'mcl-use-port': false }, settings: { includeDividends: false, useProvisional: true, accountingMethod: 'LIFO', rfRate: 3.5, advanced: true },
  defaultBenchmark: 'QQQ', watchlist: [{ ticker: 'COST', targetPrice: 800, alertAbove: 1000 }], wlCompareTickers: ['SPY', 'COST'], notes: { AAPL: 'Hold for the dividend' }, netWorth: { assets: [{ n: 'House', v: 1 }] }, taxReturn: { status: 'single', wages: 5 } };
// Which tours they've seen and which pages have asked their first questions, inside settings (December 2026).
const SEEN = { tours: { on: true, seen: { home: 'done', you: 'skip' }, skips: 1, fresh: true, asks: 2, asked: '2026-12-28', back: '2026-12-28' }, asked: { retirement: true, screener: true } };
const SEEN2 = { tours: { ...SEEN.tours, away: '2026-11-20' }, checklist: { hidden: true } };   // from 2026-12-29: the day they were last here, and Foo's checklist put away
const V3 = { activePortfolioId: 'main', accountView: 'all', portfolios: { main: { id: 'main', name: 'Mine', ...BOOK, updatedAt: '2026-12-20T00:00:00.000Z' }, second: { id: 'second', name: 'Second', ...BOOK } },
  ...Object.fromEntries(['watchlist', 'wlCompareTickers', 'settings', 'notes', 'netWorth', 'taxReturn'].map(k => [k, SETTINGS[k]])), profile: { displayName: 'Jo', handle: 'jo', defaultBenchmark: 'QQQ' },
  recents: ['KO'], recentPeople: [{ u: 'pat', name: 'Pat' }], readAlerts: ['a1'], alertSeen: { a1: '2026-12-01' }, alertReadAt: { a1: '2026-12-02' }, dismissedAlerts: { a2: '2026-12-03' }, prefs: { fields: SETTINGS.fields, inputs: SETTINGS.inputs }, prefsMeta: { owner: null, editedAt: null, syncedAt: null } };
const V2 = { activePortfolioId: 'main', portfolios: { main: { id: 'main', name: 'Mine', ...BOOK } }, watchlist: SETTINGS.watchlist, notes: SETTINGS.notes, settings: { rfRate: 3.5 } };
const book = (p) => Object.fromEntries(Object.keys(BOOK).map(k => [k, copy(p[k])]));
const ROW = { id: 'row-main', local_id: 'main', name: 'Mine', created_at: '2026-12-01T00:00:00.000Z', updated_at: '2026-12-20T00:00:00.000Z' };

test('Saved in the browser: everything comes back the same, however often it is opened and saved', () => {
  for (const [shape, key, value] of [['v3', 'folio_workspace_v3', V3], ['v2', 'folio_workspace_v2', V2]]) {
    let store = { [key]: JSON.stringify(value) };
    for (let i = 0; i < 3; i++) {
      const v = visit({ store });
      assert.equal(v.opened, true, `${shape} opens`);
      v.StorageEngine.save();
      const got = v.saved();
      for (const id of Object.keys(value.portfolios)) assert.deepEqual(book(got.portfolios[id]), BOOK, `${shape}: portfolio ${id}`);
      for (const k of Object.keys(value)) if (!['portfolios', 'prefs', 'prefsMeta', 'settings'].includes(k)) assert.deepEqual(got[k], value[k], `${shape}: ${k}`);
      assert.equal(got.settings.rfRate, 3.5);
      if (value.prefs) { for (const [k, x] of Object.entries(SETTINGS.fields)) assert.equal(got.prefs.fields[k], x, k); assert.deepEqual(got.prefs.inputs, SETTINGS.inputs); }
      store = Object.fromEntries(v.kept);
    }
  }
});

test('Saved in the account: a new browser shows it, and an edit sends back everything it did not touch', async () => {
  for (const [shape, data] of [['v4', { version: 4, ...BOOK }], ['no version, from an admin fix', BOOK], ['with parts this page doesn’t know', { version: 4, ...BOOK, goals: [{ name: 'House' }] }]]) {
    const v = visit({ rows: [{ ...ROW, data }], me: 'u1' });
    await v.cloudSync.pull({ id: 'u1' });
    assert.deepEqual(book(v.state.portfolios.main), BOOK, `${shape}: shown`);
    v.state.transactions.push({ id: 9, ticker: 'VOO', date: '2026-12-28', action: 'Buy', shares: 1, price: 500, account: 'acct_main' });
    v.cloudSync.edited(); await v.cloudSync.flush();
    const sent = v.db.rows[0].data;
    assert.deepEqual(sent.transactions.slice(0, 3), TRADES, `${shape}: the old trades`); assert.equal(sent.transactions.length, 4);
    for (const k of Object.keys(data)) if (k !== 'transactions') assert.deepEqual(sent[k], data[k], `${shape}: ${k}`);
    assert.equal(sent.version, v.DATA_VERSION);
    assert.equal(v.state.portfolios.main.cloudCreatedAt, ROW.created_at, 'its age is kept, which the note about changing past trades needs');
  }
  // A list of trades by itself, the oldest shape of all.
  const old = visit({ rows: [{ ...ROW, data: TRADES }], me: 'u1' }); await old.cloudSync.pull({ id: 'u1' });
  assert.deepEqual(copy(old.state.portfolios.main.transactions), TRADES);
});

test('Settings in the account: watchlist, notes and planning numbers survive, known to this page or not', async () => {
  const data = { ...SETTINGS, future: { x: 1 }, inputs: { ...SETTINGS.inputs, 'a-later-input': '7' } }, v = visit({ settings: { data, updated_at: '2026-12-20T00:00:00.000Z' }, me: 'u1' });
  v.prefSync.setUser({ id: 'u1' }); await settle();
  v.StorageEngine.save();
  const again = visit({ store: Object.fromEntries(v.kept) });
  for (const page of [v, again]) {
    const got = copy(page.accountPrefs());
    for (const k of Object.keys(data)) if (k !== 'fields') assert.deepEqual(got[k], data[k], k);
    for (const [k, x] of Object.entries(data.fields)) assert.equal(got.fields[k], x, k);
  }
});

test('Tours seen and questions answered stay that way, in the browser and in the account', async () => {
  for (const saw of [SEEN, SEEN2]) {
    const settings = { ...SETTINGS.settings, ...saw }, here = visit({ store: { folio_workspace_v3: JSON.stringify({ ...V3, settings }) } }); here.StorageEngine.save();
    const there = visit({ settings: { data: { ...SETTINGS, settings }, updated_at: '2026-12-28T00:00:00.000Z' }, me: 'u1' }); there.prefSync.setUser({ id: 'u1' }); await settle(); there.StorageEngine.save();
    for (const [k, x] of Object.entries(saw)) { assert.deepEqual(here.saved().settings[k], x, `browser: ${k}`); assert.deepEqual(copy(there.accountPrefs()).settings[k], x, `account: ${k}`); }
  }
});

test('Net worth, tax answers and notes: the page says truthfully where they are kept', async () => {
  const chip = () => { const parts = { '.save-chip-icon': {}, '.save-chip-label': {} }; return { dataset: {}, classList: { add() {}, remove() {} }, querySelector: (q) => parts[q], says: () => parts['.save-chip-label'].textContent }; };
  // Without an account nothing leaves the browser, and only then may the page say so.
  const c = chip(), out = visit({ chips: [c] }); out.prefSync.setUser({ id: 'u1' }); out.prefSync.setUser(null); await settle();
  assert.equal(out.prefSync.kept(), 'browser'); assert.equal(c.says(), 'Saved in this browser'); assert.match(c.title, /doesn’t send these numbers anywhere/);
  // A member's are in the account too. Typed something: not there yet, then it is.
  const d = chip(), v = visit({ settings: { data: SETTINGS, updated_at: '2026-12-20T00:00:00.000Z' }, me: 'u1', chips: [d] }); v.prefSync.setUser({ id: 'u1' }); assert.equal(v.prefSync.kept(), 'waiting'); assert.doesNotMatch(d.title, /anywhere/); await settle();
  assert.equal(v.prefSync.kept(), 'account'); assert.equal(d.says(), 'Saved to your account'); assert.doesNotMatch(d.title, /anywhere|this browser/);
  v.state.netWorth = { assets: [{ n: 'Car', v: 2 }] }; v.StorageEngine.save(); assert.equal(v.prefSync.kept(), 'waiting'); v.prefSync.flush(); await settle(); assert.equal(v.prefSync.kept(), 'account'); assert.deepEqual(v.db.settings.data.netWorth, { assets: [{ n: 'Car', v: 2 }] });
  // The account can't be reached: it doesn't claim to be saved there.
  v.db.refuse = 'offline'; v.state.taxReturn = { status: 'mfj' }; v.StorageEngine.save(); v.prefSync.flush(); await settle(); assert.equal(v.prefSync.kept(), 'waiting'); assert.equal(d.says(), 'Saved in this browser'); assert.match(d.title, /Your account gets them/);
  assert.doesNotMatch(read('index.html'), /in this browser only/i);
});

test('A page open since before an update keeps its edits in the browser and says to reload', async () => {
  const v = visit({ rows: [{ ...ROW, data: { version: 4, ...BOOK } }], me: 'u1' }); await v.cloudSync.pull({ id: 'u1' });
  v.db.refuse = 'old_page'; v.state.transactions.pop(); v.cloudSync.edited(); await v.cloudSync.flush();
  assert.equal(v.db.rows[0].data.transactions.length, 3); assert.equal(v.saved().portfolios.main.transactions.length, 2);
  assert.equal(v.state.portfolios.main.localOnly, 'old_page'); assert.equal(v.state.portfolios.main.dirty, true);
  const later = visit({ store: Object.fromEntries(v.kept), rows: v.db.rows, me: 'u1' }); await later.cloudSync.pull({ id: 'u1' }); await later.cloudSync.flush(); await settle();
  assert.equal(later.db.rows[0].data.transactions.length, 2, 'after reloading, the edit reaches the account'); assert.equal(later.state.portfolios.main.localOnly, undefined);
});

test('A copy this page cannot open is set aside, not written over', () => {
  for (const raw of ['{"portfolios":{"main":', JSON.stringify({ ...V3, portfolios: { main: { ...V3.portfolios.main, transactions: 5, customSectors: 1n === 1 ? 0 : {} } }, recents: [], prefs: { fields: {}, inputs: {} }, recentPeople: [null], watchlist: [] }).replace('"recentPeople":[null]', '"recentPeople":[null],"readAlerts":[1')]) {
    const v = visit({ store: { folio_workspace_v3: raw } });
    assert.equal(v.opened, false); v.StorageEngine.save();
    assert.equal(v.kept.get('folio_workspace_unread'), raw);
  }
});

test('Going back to an earlier version replaces the trades, reaches the account and can be undone', async () => {
  const v = visit({ rows: [{ ...ROW, data: { version: 4, ...BOOK, transactions: TRADES.slice(0, 1) } }], me: 'u1' }); await v.cloudSync.pull({ id: 'u1' });
  assert.equal(v.cloudSync.bringBack('main', 'Mine', { version: 4, ...BOOK }), 'main'); await v.cloudSync.flush();
  assert.deepEqual(v.db.rows[0].data.transactions, TRADES); assert.equal(v.db.rows.length, 1);
  v.cloudSync.bringBack('main', 'Mine', { ...BOOK, transactions: TRADES.slice(0, 1) }); await v.cloudSync.flush();
  assert.equal(v.db.rows[0].data.transactions.length, 1);
  const id = v.cloudSync.bringBack('', 'Gone', BOOK); await v.cloudSync.flush();
  assert.notEqual(id, 'main'); assert.equal(v.db.rows.length, 2); assert.deepEqual(book(v.state.portfolios[id]), BOOK);
});

// Values are saved under these names. A redesign may move or restyle a field, but renaming one would empty it for everyone.
const INPUTS = 'perf-benchmark'.split(' ');
const FIELDS = 'perfBenchmark perfRange perfFrom perfTo perfWeightMode boardGroup boardArea divRange btHorizon btRebalance btBenchmark btDca mclRealMode'.split(' ');
// Answers from pages that are gone (January 2027: Possible futures, Reinvesting, Retirement, Test a mix and Tax losses). Nothing shows them, and they stay saved.
const GONE = { 'mcl-start': '12000', 'mcl-monthly': '450', 'mcl-horizon': '18', 'mcl-inflation': '2.5', 'mcl-use-port': false, 'mcl-mu': '7.5', 'mcl-vol': '16', 'mcl-goal': '900000',
  'ret-age': '41', 'ret-savings': '120000', 'ret-monthly': '1200', 'ret-target-age': '62', 'ret-spend': '62000', 'ret-return': '6.5', 'ret-ss': '2400', 'ret-vol': '15', 'drip-years': '10', 'drip-div-growth': '5', 'drip-price-growth': '6.5', 'drip-tax-rate': '15',
  'bt-horizon': '7', 'bt-rebalance': 'quarterly', 'bt-benchmark': 'QQQ', 'bt-capital': '25000', 'bt-dca': '300', 'harv-bracket': '24' };
test('Answers from a page that’s gone stay in the browser and in the account', async () => {
  const data = { ...SETTINGS, inputs: { ...SETTINGS.inputs, ...GONE } }, v = visit({ settings: { data, updated_at: '2026-12-28T00:00:00.000Z' }, me: 'u1' }); v.prefSync.setUser({ id: 'u1' }); await settle();
  v.state.notes = { AAPL: 'Changed later' }; v.StorageEngine.save(); v.prefSync.flush(); await settle();
  assert.deepEqual(copy(v.saved().prefs.inputs), data.inputs); assert.deepEqual(copy(v.db.settings.data.inputs), data.inputs); assert.deepEqual(v.db.settings.data.notes, { AAPL: 'Changed later' });
  const again = visit({ store: Object.fromEntries(v.kept) }); again.StorageEngine.load(); again.StorageEngine.save(); assert.deepEqual(copy(again.saved().prefs.inputs), data.inputs, 'and after the next visit');
  for (const id of Object.keys(GONE)) assert.ok(!v.PREF_INPUTS.includes(id) && !read('index.html').includes(`id="${id}"`), `${id} is gone from the page`);
});
test('Names that saved values depend on are still there', () => {
  const v = visit(), page = read('index.html');
  for (const id of INPUTS) { assert.ok(v.PREF_INPUTS.includes(id), `${id} is still remembered`); assert.ok(page.includes(`id="${id}"`), `${id} is still on the page`); }
  for (const k of FIELDS) assert.ok(v.PREF_FIELDS.includes(k), k);
  v.StorageEngine.save(); assert.ok(v.kept.has('folio_workspace_v3'), 'the browser copy keeps its name');
});

test('No database update deletes, empties or rewrites what members saved', () => {
  const tables = '(?:public\\.)?(?:saved_portfolios|user_settings|portfolios|safe_copies)\\b';
  // Known and safe: a copy past its 30 days, and marking the copies of a deleted portfolio.
  const fine = { '20270327000000_safe_copies.sql': 3 };
  for (const f of readdirSync(path.join(ROOT, 'supabase/migrations')).filter(n => n.endsWith('.sql'))) {
    const sql = read(`supabase/migrations/${f}`).replace(/--.*$/gm, '');
    const hits = [...sql.matchAll(new RegExp(`(?:delete\\s+from\\s+(?:only\\s+)?|truncate\\s+(?:table\\s+)?|drop\\s+table\\s+(?:if\\s+exists\\s+)?|\\bupdate\\s+(?!of\\b)(?:only\\s+)?)${tables}`, 'gi')), ...sql.matchAll(new RegExp(`alter\\s+table\\s+(?:if\\s+exists\\s+)?${tables}[^;]*\\b(?:drop|rename)\\b[^;]*`, 'gi'))].map(m => m[0]);
    assert.equal(hits.length, fine[f] || 0, `${f}: ${hits.join(' | ')}`);
  }
});
