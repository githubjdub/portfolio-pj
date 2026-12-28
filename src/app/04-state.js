// =========================================================================
// 3. CENTRAL APPLICATION STATE & PERSISTENCE
// =========================================================================
const STORAGE_KEY = 'folio_workspace_v3';
const LEGACY_STORAGE_KEY = 'folio_workspace_v2';
const UNREAD_STORAGE_KEY = 'folio_workspace_unread';   // a saved copy this page couldn't open, kept as it was
// The shape of a saved portfolio. Raise it only when an older page would damage what this one writes: the account then
// refuses saves from pages still open from before. tests/member-data.test.mjs has a sample of every shape so far.
const DATA_VERSION = 4;

const state = {
  activeTab: 'home',
  thQuarter: QUARTER_LABELS[8],
  activePortfolioId: 'main',
  portfolios: { main: blankPortfolio('main', DEFAULT_NAME) },
  accounts: defaultAccounts(),
  accountView: 'all',
  lastAccount: '',
  transactions: [],
  nextTxId: 1,
  selectedTickers: new Set(),
  customSectors: {},
  targetWeights: {},
  sortKey: 'weight',
  sortDir: 'desc',
  thShow: 'day', // on a phone, the number under each holding's value: day, gain or weight
  searchTopHoldings: '',
  filterStatus: 'open',
  searchStructure: '',
  structViewMode: 'sectors',
  selectedQuarterIdx: 8,
  txGroupMode: 'date',
  txFilterAction: 'all',
  txFilterSearch: '',
  openBuckets: new Set(),
  perfWeightMode: 'manager',
  perfRange: '3Y',
  boardGroup: false, // the leaderboard shows only you and the members you follow
  boardArea: null, // the region or state you last opened on the local boards, until you pick a home state
  perfFrom: '', perfTo: '', // the dates behind "Custom"; no last day means up to today
  perfBenchmark: 'SPY',
  perfExpanded: false,
  divRange: 'YTD',
  // Watchlist & Stock Research State
  watchlist: [],
  wlCompareTickers: ['SPY', 'QQQ'],
  wlCompareRange: '1y',
  wlCompareInterval: null,
  stockModalInterval: null,
  stockModalTicker: 'AAPL',
  stockModalTf: '1y',
  historyCache: {},
  // Analysis Settings & Profile
  settings: {
    includeDividends: true,
    useProvisional: true,
    accountingMethod: 'FIFO',
    rfRate: 4.0,
    advanced: false
  },
  profile: {
    displayName: '',
    handle: '',
    defaultBenchmark: 'SPY'
  },
  recents: [],
  recentPeople: [],   // members whose page they opened, newest first: { u, name }
  notes: {},
  readAlerts: new Set(),
  alertSeen: {},          // alert id -> when it first showed up (for alerts about an ongoing condition)
  alertReadAt: {},        // alert id -> when it was read (read alerts clear 2 weeks later)
  dismissedAlerts: {},    // alert id -> when the member removed it
  harvestSelected: new Set(),
  // Anvil Ported Modules State
  selectedHfId: 'berkshire',
  hfSubView: 'holdings',
  dripYears: '',        // blank until the person picks; the simulator waits for them
  dripDivGrowth: '',
  dripPriceGrowth: '',
  dripTaxRate: '',
  retroFilter: 'all',
  retroMore: false,
  // Experimental Lab State
  btHorizon: 5,
  btRebalance: 'quarterly',
  btBenchmark: 'SPY',
  btCapital: '',        // blank: start from the portfolio's current value
  btDca: 0,
  btCustomWeights: null,
  mclRealMode: true,
  // Net worth tracker and tax return (kept like the settings below: in the account too, for members)
  netWorth: null,
  taxReturn: null
};

// =========================================================================
// TOOL SETTINGS: remembered in this browser and, when signed in, saved to the account (user_settings)
// =========================================================================
// Choices kept in page state (charts, simulators) and inputs read straight from the page (retirement, Monte Carlo).
const PREF_FIELDS = ['perfBenchmark', 'perfRange', 'perfFrom', 'perfTo', 'perfWeightMode', 'boardGroup', 'boardArea', 'divRange',
  'btHorizon', 'btRebalance', 'btBenchmark', 'btDca', 'mclRealMode'];
const PREF_INPUTS = ['ret-age', 'ret-savings', 'ret-monthly', 'ret-target-age', 'ret-spend', 'ret-return', 'ret-ss', 'ret-vol',
  'mcl-start', 'mcl-monthly', 'mcl-horizon', 'mcl-goal', 'mcl-inflation', 'mcl-use-port', 'mcl-mu', 'mcl-vol',
  'drip-years', 'drip-div-growth', 'drip-price-growth', 'drip-tax-rate', 'bt-horizon', 'bt-rebalance', 'bt-benchmark', 'bt-capital', 'bt-dca',
  'perf-benchmark', 'harv-bracket'];
const PREF_DEFAULTS = Object.fromEntries(PREF_FIELDS.map(k => [k, state[k]]));
state.prefInputs = {};   // only inputs the person changed; the rest keep following the portfolio
state.prefsMore = {};    // settings in the account that this page doesn't know, handed back untouched
state.prefsMeta = { owner: null, editedAt: null, syncedAt: null };
const isObj = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v);

// Everything that follows the account. Portfolios sync on their own (CLOUD SYNC).
function accountPrefs() {
  return {
    ...state.prefsMore,
    version: 1,
    fields: Object.fromEntries(PREF_FIELDS.map(k => [k, state[k]])),
    inputs: state.prefInputs,
    settings: state.settings,
    defaultBenchmark: state.profile.defaultBenchmark,
    watchlist: state.watchlist, wlCompareTickers: state.wlCompareTickers,
    notes: state.notes, netWorth: state.netWorth, taxReturn: state.taxReturn
  };
}

// Takes saved values, keeping only ones of the expected kind.
function applyPrefFields(fields, inputs) {
  if (isObj(fields)) PREF_FIELDS.forEach(k => { if (k in fields && typeof fields[k] === typeof PREF_DEFAULTS[k]) state[k] = fields[k]; });
  if (isObj(inputs)) state.prefInputs = Object.fromEntries(Object.entries(inputs).filter(([, v]) => ['string', 'boolean'].includes(typeof v)));
}
function applyAccountPrefs(p) {
  if (!isObj(p)) return;
  const { version, fields, inputs, settings, defaultBenchmark, watchlist, wlCompareTickers, notes, netWorth, taxReturn, ...more } = p;
  state.prefsMore = more;
  applyPrefFields(fields, inputs);
  if (isObj(p.settings)) state.settings = { ...state.settings, ...p.settings };
  if (typeof p.defaultBenchmark === 'string') state.profile.defaultBenchmark = p.defaultBenchmark;
  if (Array.isArray(p.watchlist)) state.watchlist = p.watchlist.filter(isObj);
  if (Array.isArray(p.wlCompareTickers) && p.wlCompareTickers.length) state.wlCompareTickers = p.wlCompareTickers.filter(t => typeof t === 'string');
  if (isObj(p.notes)) state.notes = p.notes;
  state.netWorth = isObj(p.netWorth) ? p.netWorth : null;
  state.taxReturn = isObj(p.taxReturn) ? p.taxReturn : null;
}

// Puts saved choices back on the page: input values and the pressed buttons.
function restorePrefsOnPage() {
  Object.entries(state.prefInputs).forEach(([id, v]) => {
    const el = PREF_INPUTS.includes(id) && document.getElementById(id);
    if (!el) return;
    if (el.type === 'checkbox') el.checked = v === true || v === 'true'; else el.value = String(v);
    if (el.type === 'range') el.dispatchEvent(new Event('input')); // updates the value shown beside the slider
    if (id === 'ret-savings' || id === 'mcl-start') typedValue.add(id);
  });
  setPressed('.perf-range-btn', b => b.dataset.range === state.perfRange);
  setPressed('.div-range-btn', b => b.dataset.divrange === state.divRange);
  setPressed('.perf-weight-btn', b => b.dataset.weight === state.perfWeightMode);
  setPressed('#btn-mcl-real, #btn-mcl-nom', b => (b.id === 'btn-mcl-real') === state.mclRealMode);
  // Inputs with no made-up default: what the person entered, else blank.
  [['drip-years', 'dripYears'], ['drip-div-growth', 'dripDivGrowth'], ['drip-price-growth', 'dripPriceGrowth'], ['drip-tax-rate', 'dripTaxRate'], ['bt-capital', 'btCapital']]
    .forEach(([id, k]) => {
      state[k] = id in state.prefInputs ? String(state.prefInputs[id]) : '';
      const el = document.getElementById(id);
      if (el) el.value = state[k];
    });
  [['bt-horizon', 'btHorizon'], ['bt-rebalance', 'btRebalance'], ['bt-benchmark', 'btBenchmark'], ['bt-dca', 'btDca']]
    .forEach(([id, k]) => { const el = document.getElementById(id); if (el && !(id in state.prefInputs)) el.value = String(state[k]); });
}

// Fills an input for the person (a button they pressed) and remembers it like a typed value.
function rememberInput(id, value) {
  const el = document.getElementById(id);
  if (!el) return;
  el.value = String(value);
  if (PREF_INPUTS.includes(id)) {
    state.prefInputs = { ...state.prefInputs, [id]: el.value };
    StorageEngine.save();
  }
}

// Saves after the page's own handlers have run (listeners on document fire last).
function bindPrefTracking() {
  const remember = (e) => {
    const el = e.target;
    if (!e.isTrusted || !el?.id || !PREF_INPUTS.includes(el.id)) return;
    state.prefInputs = { ...state.prefInputs, [el.id]: el.type === 'checkbox' ? el.checked : el.value,
      ...(el.id === 'mcl-mu' || el.id === 'mcl-vol' ? { 'mcl-use-port': false } : {}) };
    StorageEngine.save();
  };
  document.addEventListener('change', remember);
  document.addEventListener('click', (e) => {
    if (e.target.closest?.('.perf-range-btn, .div-range-btn, .perf-weight-btn, #btn-mcl-real, #btn-mcl-nom')) setTimeout(() => StorageEngine.save(), 0);
    // "Sync to portfolio" buttons: those inputs follow the portfolio again.
    const sync = e.target.closest?.('#btn-mcl-sync');
    if (sync) setTimeout(() => {
      const drop = ['mcl-start', 'mcl-use-port'];
      state.prefInputs = Object.fromEntries(Object.entries(state.prefInputs).filter(([id]) => !drop.includes(id)));
      typedValue.delete(drop[0]);
      StorageEngine.save();
    }, 0);
  });
}

let lastPrefsJson = null;
// Called from every save: notes when the account part changed and queues it for the account.
function prefsSaved() {
  const json = JSON.stringify(accountPrefs());
  if (lastPrefsJson === null) { lastPrefsJson = json; return false; }
  if (json === lastPrefsJson) return false;
  lastPrefsJson = json;
  state.prefsMeta = { ...state.prefsMeta, editedAt: new Date().toISOString() };
  window.prefSync?.changed();
  return true;
}

// Save chips on Net worth and the tax page. An edit marks them "Saving…"; the next successful write shows "Saved" for a moment,
// then where it's kept: in this browser, or in the account too once the account has it.
const LOCAL_SAVE_ICONS = {
  ok: '<svg fill="none" stroke="currentColor" stroke-width="2.4" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M5 13l4 4L19 7"/></svg>',
  busy: '<svg class="animate-spin" fill="none" viewBox="0 0 24 24"><circle class="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="3"></circle><path class="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v4a4 4 0 00-4 4H4z"></path></svg>',
  warn: '<svg fill="none" stroke="currentColor" stroke-width="2.2" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M12 9v4m0 4h.01M10.3 3.9L2.4 17.5A2 2 0 004.1 20.5h15.8a2 2 0 001.7-3L13.7 3.9a2 2 0 00-3.4 0z"/></svg>'
};
const localSave = { pending: false, failed: false, at: null, timer: null };
function setLocalSaveChips(mode) {
  const kept = window.prefSync?.kept() || 'browser';
  const label = { busy: 'Saving…', ok: 'Saved', warn: 'Not saved', idle: kept === 'account' ? 'Saved to your account' : 'Saved in this browser' }[mode];
  const at = localSave.at ? localSave.at.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }) : '';
  const title = mode === 'warn' ? 'This browser’s storage is full or blocked, so the last change wasn’t saved. Free up space or allow site storage, then edit again.'
    : `Saved ${kept === 'account' ? 'to your account' : 'in this browser'} as you type${at ? ` · last saved ${at}` : ''}. ${{ browser: 'Folio doesn’t send these numbers anywhere.', waiting: 'Your account gets them as soon as it can be reached.', account: 'They’re there on your other devices too. Other members can’t see them.' }[kept]}`;
  document.querySelectorAll('[data-local-save]').forEach(chip => {
    chip.dataset.saveTone = mode === 'busy' ? 'busy' : mode === 'warn' ? 'warn' : 'ok';
    chip.querySelector('.save-chip-icon').innerHTML = LOCAL_SAVE_ICONS[mode === 'idle' ? 'ok' : mode];
    chip.querySelector('.save-chip-label').textContent = label;
    chip.title = title;
    if (mode === 'ok') { chip.classList.remove('save-chip-pop'); void chip.offsetWidth; chip.classList.add('save-chip-pop'); }
  });
}
function markLocalEdit() {
  localSave.pending = true;
  clearTimeout(localSave.timer);
  setLocalSaveChips('busy');
}
// Someone logged in or out, or the account has the last change now.
function refreshSaveChips() { if (!localSave.pending && !localSave.timer && !localSave.failed) setLocalSaveChips('idle'); }
function localSaveDone(ok) {
  if (!localSave.pending) return;
  localSave.pending = false; localSave.failed = !ok;
  clearTimeout(localSave.timer); localSave.timer = null;
  if (!ok) return setLocalSaveChips('warn');
  localSave.at = new Date();
  setLocalSaveChips('ok');
  localSave.timer = setTimeout(() => { localSave.timer = null; setLocalSaveChips('idle'); }, 2500);
}

const StorageEngine = {
  save() {
    try {
      // Sync active portfolio snapshot inside portfolios map
      const nameInput = document.getElementById('input-portfolio-name');
      const prior = state.portfolios[state.activePortfolioId];
      const activeName = (nameInput && nameInput.value) || prior?.name || DEFAULT_NAME;
      state.portfolios[state.activePortfolioId] = {
        ...prior,   // whatever else it carries: account bookkeeping, and anything a newer Folio added
        id: state.activePortfolioId,
        name: activeName,
        accounts: state.accounts,
        transactions: state.transactions,
        selectedTickers: Array.from(state.selectedTickers),
        customSectors: state.customSectors,
        targetWeights: state.targetWeights,
        updatedAt: new Date().toISOString()
      };
      localStorage.setItem(STORAGE_KEY, JSON.stringify({
        activePortfolioId: state.activePortfolioId,
        accountView: state.accountView,
        portfolios: state.portfolios,
        watchlist: state.watchlist,
        wlCompareTickers: state.wlCompareTickers,
        settings: state.settings,
        profile: state.profile,
        recents: state.recents,
        recentPeople: state.recentPeople,
        notes: state.notes,
        readAlerts: Array.from(state.readAlerts),
        alertSeen: state.alertSeen,
        alertReadAt: state.alertReadAt,
        dismissedAlerts: state.dismissedAlerts,
        netWorth: state.netWorth,
        taxReturn: state.taxReturn,
        prefs: { fields: Object.fromEntries(PREF_FIELDS.map(k => [k, state[k]])), inputs: state.prefInputs, more: state.prefsMore },
        prefsMeta: (prefsSaved(), state.prefsMeta)
      }));
      localSaveDone(true);
    } catch (err) {
      console.warn('LocalStorage save skipped:', err);
      localSaveDone(false);
    }
  },
  load() {
    let raw = null;
    try {
      raw = localStorage.getItem(STORAGE_KEY);
      const saved = raw ? JSON.parse(raw) : upgradeV2(JSON.parse(localStorage.getItem(LEGACY_STORAGE_KEY) || 'null'));
      if (!saved || typeof saved !== 'object') return false;
      if (saved.portfolios && typeof saved.portfolios === 'object' && Object.keys(saved.portfolios).length) state.portfolios = saved.portfolios;
      // Start on a real portfolio without discarding edits to a previously saved example.
      const active = state.portfolios[saved.activePortfolioId];
      const mine = active && !active.example ? active : Object.values(state.portfolios).find(p => !p.example);
      if (!mine) state.portfolios.main = blankPortfolio('main', DEFAULT_NAME);
      state.activePortfolioId = mine?.id || 'main';
      openPortfolioData(state.portfolios[state.activePortfolioId]);
      if (state.accounts.some(a => a.id === saved.accountView)) state.accountView = saved.accountView;
      if (Array.isArray(saved.watchlist)) state.watchlist = saved.watchlist;
      if (Array.isArray(saved.wlCompareTickers) && saved.wlCompareTickers.length) state.wlCompareTickers = saved.wlCompareTickers;
      if (saved.settings) state.settings = { ...state.settings, ...saved.settings };
      if (saved.profile) state.profile = { ...state.profile, ...saved.profile };
      delete state.profile.finnhubKey; // no longer collected; drop any key saved by older versions
      if (Array.isArray(saved.recents)) state.recents = saved.recents.filter(t => typeof t === 'string');
      if (Array.isArray(saved.recentPeople)) state.recentPeople = saved.recentPeople.filter(p => typeof p?.u === 'string' && typeof p.name === 'string').slice(0, 5);
      if (saved.notes && typeof saved.notes === 'object') state.notes = saved.notes;
      if (Array.isArray(saved.readAlerts)) state.readAlerts = new Set(saved.readAlerts);
      if (isObj(saved.alertSeen)) state.alertSeen = Object.fromEntries(Object.entries(saved.alertSeen).filter(([, v]) => typeof v === 'string'));
      ['alertReadAt', 'dismissedAlerts'].forEach(k => { if (isObj(saved[k])) state[k] = Object.fromEntries(Object.entries(saved[k]).filter(([, v]) => typeof v === 'string')); });
      if (saved.netWorth && typeof saved.netWorth === 'object') state.netWorth = saved.netWorth;
      if (saved.taxReturn && typeof saved.taxReturn === 'object') state.taxReturn = saved.taxReturn;
      if (isObj(saved.prefs)) { applyPrefFields(saved.prefs.fields, saved.prefs.inputs); if (isObj(saved.prefs.more)) state.prefsMore = saved.prefs.more; }
      if (isObj(saved.prefsMeta)) state.prefsMeta = { owner: null, editedAt: null, syncedAt: null, ...saved.prefsMeta };
      return true;
    } catch (err) {
      console.warn('LocalStorage load skipped:', err);
      // The next save would write over it, so it's set aside first.
      try { if (raw) localStorage.setItem(UNREAD_STORAGE_KEY, raw); } catch { /* storage is off or full */ }
      return false;
    }
  },
  reset() {
    try { localStorage.removeItem(STORAGE_KEY); localStorage.removeItem(LEGACY_STORAGE_KEY); localStorage.removeItem(UNREAD_STORAGE_KEY); localStorage.removeItem(LAST_PRICES_KEY); } catch (_) {}
  }
};

function openPortfolioData(p) {
  state.accounts = Array.isArray(p.accounts) && p.accounts.length ? JSON.parse(JSON.stringify(p.accounts)) : defaultAccounts();
  state.accountView = 'all';
  state.transactions = JSON.parse(JSON.stringify(Array.isArray(p.transactions) ? p.transactions : [])).map(t => ({ ...t, collapsed: true }));   // a form left open last time starts closed
  state.selectedTickers = new Set(Array.isArray(p.selectedTickers) ? p.selectedTickers : []);
  state.customSectors = JSON.parse(JSON.stringify(p.customSectors || {}));
  state.targetWeights = JSON.parse(JSON.stringify(p.targetWeights || {}));
  state.nextTxId = state.transactions.reduce((m, t) => Math.max(m, Number(t.id) || 0), 0) + 1;
}

// Earlier versions opened with built-in demo trades. Drop those if untouched and keep
// anything the visitor entered. The old copy is left in place as a backup.
const tradeFingerprint = (tx) => {
  const text = (tx || []).map(t => [t.ticker, t.date, t.action, Number(t.shares), Number(t.price)].join('|')).sort().join(';');
  let h = 5381;
  for (let i = 0; i < text.length; i++) h = ((h * 33) ^ text.charCodeAt(i)) >>> 0;
  return h;
};
const DEMO_FINGERPRINTS = { main: 3835180413, sample: 2104674163, growth: 2475679627 };
function upgradeV2(old) {
  if (!old || typeof old !== 'object') return null;
  const portfolios = {};
  Object.values(old.portfolios || {}).forEach(p => {
    if (p?.id && p.transactions?.length && tradeFingerprint(p.transactions) !== DEMO_FINGERPRINTS[p.id]) portfolios[p.id] = p;
  });
  const kept = Object.keys(portfolios).length > 0;
  const isDemoList = (old.watchlist || []).map(w => `${w.ticker}${w.targetPrice}`).join() === 'NVDA140,MSFT430,SCHD28,VOO540';
  const profile = { ...(old.profile || {}) };
  if (!kept && profile.displayName === 'Shirojo') ['displayName', 'handle', 'bio', 'tags'].forEach(k => { profile[k] = ''; });
  return {
    ...old,
    portfolios: kept ? portfolios : { main: blankPortfolio('main', DEFAULT_NAME) },
    watchlist: isDemoList ? [] : old.watchlist,
    wlCompareTickers: (old.wlCompareTickers || []).join() === 'MRP,DELL,AAPL,SPY' ? ['SPY', 'QQQ'] : old.wlCompareTickers,
    settings: { ...(old.settings || {}), advanced: kept },
    profile
  };
}

// --- Accounts ---
const accountOf = (tx) => state.accounts.some(a => a.id === tx.account) ? tx.account : state.accounts[0].id;
const accountById = (id) => state.accounts.find(a => a.id === id) || state.accounts[0];
const isTaxable = (id) => ACCOUNT_TYPES[accountById(id).type]?.taxable !== false;
const viewTransactions = (account = state.accountView) => account === 'all' ? state.transactions : state.transactions.filter(t => accountOf(t) === account);
const defaultAccountId = () => state.accountView !== 'all' ? state.accountView : accountById(state.lastAccount).id;

// Daily closes already downloaded for a ticker, longest range first.
function cachedDaily(ticker) {
  for (const r of ['5y', '2y']) {
    const s = state.historyCache[`${ticker}:${r}:1d`]?.data;
    if (isRealSeries(s)) return s;
  }
  return null;
}
const trailingDividend = (ticker) => {
  const s = cachedDaily(ticker);
  if (!s) return null;
  const from = shiftDate(TODAY_STR, { years: -1 });
  return s.dividends.filter(d => d.date > from && d.date <= TODAY_STR).reduce((sum, d) => sum + d.amount, 0);
};
function heldBefore(list, date, inclusive = false) {
  return Math.max(0, list.reduce((s, t) => (inclusive ? t.date <= date : t.date < date) ? s + (t.action === 'Sell' ? -1 : 1) * (Number(t.shares) || 0) : s, 0));
}
// Each ticker's share of the portfolio, or each sector's, at a past date.
function weightsOn(date, bySector) {
  const value = {};
  const groups = {};
  viewTransactions().forEach(t => { const s = (t.ticker || '').toUpperCase(); if (s && state.selectedTickers.has(s)) (groups[s] = groups[s] || []).push(t); });
  Object.entries(groups).forEach(([s, list]) => {
    const shares = heldBefore(list, date, true);
    if (shares < 1e-9) return;
    const bar = cachedDaily(s)?.bars.filter(b => b.date <= date).pop();
    const paid = list.filter(t => t.date <= date).sort((a, b) => a.date.localeCompare(b.date)).pop();
    const key = bySector ? getMeta(s).sector : s;
    value[key] = (value[key] || 0) + shares * (bar ? bar.close : Number(paid?.price) || 0);
  });
  const total = Object.values(value).reduce((a, b) => a + b, 0);
  return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, total > 0 ? v / total * 100 : 0]));
}

// ---- Benchmarks and small statistics helpers ----
const BENCHMARK_PROFILES = { SPY: { name: 'S&P 500 (SPY)' }, QQQ: { name: 'Nasdaq-100 (QQQ)' }, BAL: { name: '60/40 Balanced' } };

// Repeatable random draws: the same seed always gives the same ones.
function makePrng(seed) {
  let s = seed >>> 0;
  const nextU = () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return Math.max(1e-7, s / 4294967296);
  };
  return () => Math.sqrt(-2 * Math.log(nextU())) * Math.cos(2 * Math.PI * nextU());
}

function sampleMean(arr) {
  return arr.length ? arr.reduce((s, v) => s + v, 0) / arr.length : 0;
}

function sampleCov(a, b) {
  const n = Math.min(a.length, b.length);
  if (n < 2) return 0;
  const ma = sampleMean(a), mb = sampleMean(b);
  let sum = 0;
  for (let i = 0; i < n; i++) sum += (a[i] - ma) * (b[i] - mb);
  return sum / (n - 1);
}
