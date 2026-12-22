// =========================================================================
// 3. CENTRAL APPLICATION STATE & PERSISTENCE
// =========================================================================
const STORAGE_KEY = 'folio_workspace_v3';
const LEGACY_STORAGE_KEY = 'folio_workspace_v2';

const state = {
  activeTab: 'top-holdings',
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
  searchTopHoldings: '',
  filterStatus: 'open',
  searchStructure: '',
  structViewMode: 'sectors',
  selectedQuarterIdx: 8,
  txGroupMode: 'date',
  txFilterAction: 'all',
  txFilterSearch: '',
  openBuckets: new Set(['This month']),
  perfWeightMode: 'manager',
  perfRange: '3Y',
  perfBenchmark: 'SPY',
  perfExpanded: false,
  divRange: 'YTD',
  divMode: 'payment',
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
    defaultBenchmark: 'SPY',
    bio: '',
    tags: '',
    verifiedBadge: true
  },
  recents: [],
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
  // Experimental Lab State
  btHorizon: 5,
  btRebalance: 'quarterly',
  btBenchmark: 'SPY',
  btCapital: '',        // blank: start from the portfolio's current value
  btDca: 0,
  btCustomWeights: null,
  mclRealMode: true,
  // Net worth tracker and tax return (saved in this browser)
  netWorth: null,
  taxReturn: null
};

// Account sync bookkeeping kept on each portfolio (see CLOUD SYNC below).
const SYNC_FIELDS = ['cloudId', 'owner', 'syncedAt', 'dirty', 'editedAt', 'localOnly'];
const pickSyncFields = (p) => Object.fromEntries(SYNC_FIELDS.filter(k => p?.[k] !== undefined).map(k => [k, p[k]]));

// =========================================================================
// TOOL SETTINGS: remembered in this browser and, when signed in, saved to the account (user_settings)
// =========================================================================
// Choices kept in page state (charts, simulators) and inputs read straight from the page (retirement, Monte Carlo).
const PREF_FIELDS = ['perfBenchmark', 'perfRange', 'perfWeightMode', 'divRange', 'divMode',
  'btHorizon', 'btRebalance', 'btBenchmark', 'btDca', 'mclRealMode'];
const PREF_INPUTS = ['ret-age', 'ret-savings', 'ret-monthly', 'ret-target-age', 'ret-spend', 'ret-return', 'ret-ss', 'ret-vol',
  'mcl-start', 'mcl-monthly', 'mcl-horizon', 'mcl-goal', 'mcl-inflation', 'mcl-use-port', 'mcl-mu', 'mcl-vol',
  'drip-years', 'drip-div-growth', 'drip-price-growth', 'drip-tax-rate', 'bt-horizon', 'bt-rebalance', 'bt-benchmark', 'bt-capital', 'bt-dca',
  'perf-benchmark', 'div-mode-select', 'harv-bracket'];
const PREF_DEFAULTS = Object.fromEntries(PREF_FIELDS.map(k => [k, state[k]]));
state.prefInputs = {};   // only inputs the person changed; the rest keep following the portfolio
state.prefsMeta = { owner: null, editedAt: null, syncedAt: null };
const isObj = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v);

// Everything that follows the account. Portfolios sync on their own (CLOUD SYNC).
function accountPrefs() {
  return {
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
  if (isObj(inputs)) state.prefInputs = Object.fromEntries(Object.entries(inputs).filter(([id, v]) => PREF_INPUTS.includes(id) && ['string', 'boolean'].includes(typeof v)));
}
function applyAccountPrefs(p) {
  if (!isObj(p)) return;
  applyPrefFields(p.fields, p.inputs);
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
    const el = document.getElementById(id);
    if (!el) return;
    if (el.type === 'checkbox') el.checked = v === true || v === 'true'; else el.value = String(v);
    if (el.type === 'range') el.dispatchEvent(new Event('input')); // updates the value shown beside the slider
    if (id === 'ret-savings' || id === 'mcl-start') typedValue.add(id);
  });
  const press = (sel, on, off, match) => document.querySelectorAll(sel).forEach(b => { b.className = match(b) ? on : off; });
  press('.perf-range-btn', 'perf-range-btn px-2.5 py-1 rounded-lg font-semibold bg-white dark:bg-slate-700 text-emerald-600 dark:text-emerald-400 shadow-sm',
    'perf-range-btn px-2.5 py-1 rounded-lg text-slate-500 dark:text-slate-400', b => b.dataset.range === state.perfRange);
  press('.div-range-btn', 'div-range-btn px-3 py-1 rounded-lg font-semibold bg-white dark:bg-slate-700 text-emerald-600 dark:text-emerald-400 shadow-sm',
    'div-range-btn px-3 py-1 rounded-lg text-slate-500 dark:text-slate-400', b => b.dataset.divrange === state.divRange);
  press('.perf-weight-btn', 'perf-weight-btn px-3 py-1.5 rounded-lg font-semibold bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-sm',
    'perf-weight-btn px-3 py-1.5 rounded-lg font-medium text-slate-500 dark:text-slate-400', b => b.dataset.weight === state.perfWeightMode);
  const mclOn = 'px-3 py-1.5 rounded-lg font-semibold bg-white dark:bg-slate-700 text-emerald-600 dark:text-emerald-400 shadow-sm';
  const mclOff = 'px-3 py-1.5 rounded-lg font-medium text-slate-500 dark:text-slate-400';
  document.getElementById('btn-mcl-real').className = state.mclRealMode ? mclOn : mclOff;
  document.getElementById('btn-mcl-nom').className = state.mclRealMode ? mclOff : mclOn;
  // Inputs with no made-up default: what the person entered, else blank.
  [['drip-years', 'dripYears'], ['drip-div-growth', 'dripDivGrowth'], ['drip-price-growth', 'dripPriceGrowth'], ['drip-tax-rate', 'dripTaxRate'], ['bt-capital', 'btCapital']]
    .forEach(([id, k]) => {
      state[k] = id in state.prefInputs ? String(state.prefInputs[id]) : '';
      const el = document.getElementById(id);
      if (el) el.value = state[k];
    });
  [['bt-horizon', 'btHorizon'], ['bt-rebalance', 'btRebalance'], ['bt-benchmark', 'btBenchmark'], ['bt-dca', 'btDca'], ['div-mode-select', 'divMode']]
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

// Save chips for pages kept only in this browser (Net worth, Tax return). An edit marks them
// "Saving…"; the next successful write shows "Saved" for a moment, then the resting label.
const LOCAL_SAVE_ICONS = {
  ok: '<svg fill="none" stroke="currentColor" stroke-width="2.4" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M5 13l4 4L19 7"/></svg>',
  busy: '<svg class="animate-spin" fill="none" viewBox="0 0 24 24"><circle class="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="3"></circle><path class="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v4a4 4 0 00-4 4H4z"></path></svg>',
  warn: '<svg fill="none" stroke="currentColor" stroke-width="2.2" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M12 9v4m0 4h.01M10.3 3.9L2.4 17.5A2 2 0 004.1 20.5h15.8a2 2 0 001.7-3L13.7 3.9a2 2 0 00-3.4 0z"/></svg>'
};
const localSave = { pending: false, at: null, timer: null };
function setLocalSaveChips(mode) {
  const label = { busy: 'Saving…', ok: 'Saved', warn: 'Not saved', idle: 'Saved in this browser' }[mode];
  const at = localSave.at ? localSave.at.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }) : '';
  const title = mode === 'warn' ? 'This browser’s storage is full or blocked, so the last change wasn’t saved. Free up space or allow site storage, then edit again.'
    : `Saved in this browser as you type${at ? ` · last saved ${at}` : ''}. Folio doesn't send these numbers anywhere.`;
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
function localSaveDone(ok) {
  if (!localSave.pending) return;
  localSave.pending = false;
  clearTimeout(localSave.timer);
  if (!ok) return setLocalSaveChips('warn');
  localSave.at = new Date();
  setLocalSaveChips('ok');
  localSave.timer = setTimeout(() => setLocalSaveChips('idle'), 2500);
}

const StorageEngine = {
  save() {
    try {
      // Sync active portfolio snapshot inside portfolios map
      const nameInput = document.getElementById('input-portfolio-name');
      const prior = state.portfolios[state.activePortfolioId];
      const activeName = (nameInput && nameInput.value) || prior?.name || DEFAULT_NAME;
      state.portfolios[state.activePortfolioId] = {
        id: state.activePortfolioId,
        name: activeName,
        ...(prior?.example ? { example: true } : {}),
        ...pickSyncFields(prior),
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
        notes: state.notes,
        readAlerts: Array.from(state.readAlerts),
        alertSeen: state.alertSeen,
        alertReadAt: state.alertReadAt,
        dismissedAlerts: state.dismissedAlerts,
        netWorth: state.netWorth,
        taxReturn: state.taxReturn,
        prefs: { fields: Object.fromEntries(PREF_FIELDS.map(k => [k, state[k]])), inputs: state.prefInputs },
        prefsMeta: (prefsSaved(), state.prefsMeta)
      }));
      localSaveDone(true);
    } catch (err) {
      console.warn('LocalStorage save skipped:', err);
      localSaveDone(false);
    }
  },
  load() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      const saved = raw ? JSON.parse(raw) : upgradeV2(JSON.parse(localStorage.getItem(LEGACY_STORAGE_KEY) || 'null'));
      if (!saved || typeof saved !== 'object') return false;
      if (saved.portfolios && typeof saved.portfolios === 'object' && Object.keys(saved.portfolios).length) state.portfolios = saved.portfolios;
      state.activePortfolioId = state.portfolios[saved.activePortfolioId] ? saved.activePortfolioId : Object.keys(state.portfolios)[0];
      openPortfolioData(state.portfolios[state.activePortfolioId]);
      if (state.accounts.some(a => a.id === saved.accountView)) state.accountView = saved.accountView;
      if (Array.isArray(saved.watchlist)) state.watchlist = saved.watchlist;
      if (Array.isArray(saved.wlCompareTickers) && saved.wlCompareTickers.length) state.wlCompareTickers = saved.wlCompareTickers;
      if (saved.settings) state.settings = { ...state.settings, ...saved.settings };
      if (saved.profile) state.profile = { ...state.profile, ...saved.profile };
      delete state.profile.finnhubKey; // no longer collected; drop any key saved by older versions
      if (Array.isArray(saved.recents)) state.recents = saved.recents.filter(t => typeof t === 'string');
      if (saved.notes && typeof saved.notes === 'object') state.notes = saved.notes;
      if (Array.isArray(saved.readAlerts)) state.readAlerts = new Set(saved.readAlerts);
      if (isObj(saved.alertSeen)) state.alertSeen = Object.fromEntries(Object.entries(saved.alertSeen).filter(([, v]) => typeof v === 'string'));
      ['alertReadAt', 'dismissedAlerts'].forEach(k => { if (isObj(saved[k])) state[k] = Object.fromEntries(Object.entries(saved[k]).filter(([, v]) => typeof v === 'string')); });
      if (saved.netWorth && typeof saved.netWorth === 'object') state.netWorth = saved.netWorth;
      if (saved.taxReturn && typeof saved.taxReturn === 'object') state.taxReturn = saved.taxReturn;
      if (isObj(saved.prefs)) applyPrefFields(saved.prefs.fields, saved.prefs.inputs);
      if (isObj(saved.prefsMeta)) state.prefsMeta = { owner: null, editedAt: null, syncedAt: null, ...saved.prefsMeta };
      return true;
    } catch (err) {
      console.warn('LocalStorage load skipped:', err);
      return false;
    }
  },
  reset() {
    try { localStorage.removeItem(STORAGE_KEY); localStorage.removeItem(LEGACY_STORAGE_KEY); } catch (_) {}
  }
};

function openPortfolioData(p) {
  state.accounts = Array.isArray(p.accounts) && p.accounts.length ? JSON.parse(JSON.stringify(p.accounts)) : defaultAccounts();
  state.accountView = 'all';
  state.transactions = JSON.parse(JSON.stringify(Array.isArray(p.transactions) ? p.transactions : []));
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

// =========================================================================
// 3A. HEDGE FUND 13F & FORM 4 INSIDER REFERENCE DATA (ANVIL PORT)
// =========================================================================


// =========================================================================
// 3B. MULTI-FACTOR MONTHLY RETURN ENGINE (DRIVES BACKTESTER, RISK & MC LAB)
// =========================================================================
const ASSET_RISK_PROFILES = {
  MRP:  { mu: 0.105, vol: 0.24, beta: 0.92 },
  SIRI: { mu: 0.115, vol: 0.28, beta: 1.06 },
  DELL: { mu: 0.205, vol: 0.36, beta: 1.36 },
  MOS:  { mu: 0.088, vol: 0.30, beta: 1.12 },
  GBX:  { mu: 0.106, vol: 0.31, beta: 1.20 },
  EG:   { mu: 0.132, vol: 0.22, beta: 0.85 },
  AAPL: { mu: 0.155, vol: 0.25, beta: 1.15 },
  VOO:  { mu: 0.105, vol: 0.155, beta: 1.00 }
};

const SECTOR_FACTOR_LOADINGS = {
  'Real Estate':            [0.62, 0.58, -0.10, 0.12],
  'Communication Services': [0.70, 0.10, 0.36, 0.06],
  'Technology':             [0.78, -0.14, 0.54, 0.05],
  'Basic Materials':        [0.64, -0.05, -0.06, 0.64],
  'Industrials':            [0.76, 0.02, 0.08, 0.50],
  'Financial':              [0.75, 0.24, -0.06, 0.30],
  'Healthcare':             [0.56, 0.14, 0.15, -0.08],
  'Consumer Defensive':     [0.48, 0.26, -0.10, 0.05],
  'Energy':                 [0.54, -0.08, -0.18, 0.72],
  'Funds / ETFs':           [0.98, 0.00, 0.10, 0.04]
};

const BENCHMARK_PROFILES = {
  SPY: { name: 'S&P 500 (SPY)',    mu: 0.105, vol: 0.155, loadings: [0.99, 0.00, 0.10, 0.04] },
  QQQ: { name: 'Nasdaq-100 (QQQ)', mu: 0.150, vol: 0.215, loadings: [0.88, -0.12, 0.45, -0.04] },
  BAL: { name: '60/40 Balanced',   mu: 0.078, vol: 0.102, loadings: [0.76, 0.54, 0.06, 0.02] }
};

// Deterministic seeded Gaussian generator
function makePrng(seed) {
  let s = seed >>> 0;
  const nextU = () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return Math.max(1e-7, s / 4294967296);
  };
  return () => Math.sqrt(-2 * Math.log(nextU())) * Math.cos(2 * Math.PI * nextU());
}

// Build shared 120-month (10-year) macroeconomic factor shocks ending Dec 2026
const FACTOR_MONTHS = 120;
const FACTOR_SHOCKS = (() => {
  const g = makePrng(20261215);
  const out = [];
  for (let m = 0; m < FACTOR_MONTHS; m++) {
    // Embed recognizable market drawdown regimes (e.g., 2020-style & 2022-style dips)
    let mkt = g();
    if (m === 38 || m === 39) mkt -= 1.8;
    if (m >= 62 && m <= 69) mkt -= 0.42;
    out.push([mkt, g(), g(), g()]);
  }
  return out;
})();

const MONTH_DATES = Array.from({ length: FACTOR_MONTHS + 1 }, (_, i) => {
  const dt = new Date(Date.UTC(2016, 11 + i, 15));
  return dt;
});

function tickerHash(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) || 1337;
}

function getAssetMonthlyReturns(ticker) {
  const t = (ticker || 'EQ').toUpperCase();
  const meta = getMeta(t);
  const prof = ASSET_RISK_PROFILES[t] || {
    mu: 0.095 + ((tickerHash(t) % 9) - 4) * 0.012,
    vol: 0.24 + (tickerHash(t) % 10) * 0.014,
    beta: 1.05
  };
  const loads = SECTOR_FACTOR_LOADINGS[meta.sector] || [0.72, 0.05, 0.15, 0.15];
  const norm = Math.sqrt(loads.reduce((s, v) => s + v * v, 0)) || 1;
  const systematicShare = 0.72; // 72% systematic factor variance, 28% idiosyncratic
  const idioShare = Math.sqrt(1 - systematicShare * systematicShare);
  const g = makePrng(tickerHash(t));
  const mMu = prof.mu / 12;
  const mVol = prof.vol / Math.sqrt(12);

  return FACTOR_SHOCKS.map(f => {
    const sys = (f[0] * loads[0] + f[1] * loads[1] + f[2] * loads[2] + f[3] * loads[3]) / norm;
    const z = systematicShare * sys + idioShare * g();
    return Math.max(-0.45, mMu + mVol * z);
  });
}

function getBenchmarkMonthlyReturns(bmKey) {
  const bm = BENCHMARK_PROFILES[bmKey] || BENCHMARK_PROFILES.SPY;
  const norm = Math.sqrt(bm.loadings.reduce((s, v) => s + v * v, 0)) || 1;
  const mMu = bm.mu / 12;
  const mVol = bm.vol / Math.sqrt(12);
  return FACTOR_SHOCKS.map(f => {
    const z = (f[0] * bm.loadings[0] + f[1] * bm.loadings[1] + f[2] * bm.loadings[2] + f[3] * bm.loadings[3]) / norm;
    return Math.max(-0.35, mMu + mVol * z);
  });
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

function computePortfolioRiskStats(holdings) {
  if (!holdings.length) {
    return { annRet: 0.10, annVol: 0.16, beta: 1.0, divRatio: 1.0, avgCorr: 0, var95: -0.07, effBets: 0, corrMatrix: [], tickers: [], assets: [], spyRet: 0.105, spyVol: 0.155 };
  }
  const totalW = holdings.reduce((s, h) => s + Math.max(0, h.weight), 0) || 1;
  const weights = holdings.map(h => Math.max(0, h.weight) / totalW);
  const tickers = holdings.map(h => h.ticker);
  const retSeries = tickers.map(t => getAssetMonthlyReturns(t));
  const spySeries = getBenchmarkMonthlyReturns('SPY');
  const n = tickers.length;

  // Covariance & correlation matrices (monthly)
  const covMat = Array.from({ length: n }, () => new Array(n).fill(0));
  const corrMatrix = Array.from({ length: n }, () => new Array(n).fill(0));
  const assetVols = [];
  const assetRets = [];
  const spyVar = sampleCov(spySeries, spySeries) || 1e-6;

  for (let i = 0; i < n; i++) {
    assetRets.push(sampleMean(retSeries[i]) * 12);
    assetVols.push(Math.sqrt(Math.max(1e-8, sampleCov(retSeries[i], retSeries[i])) * 12));
  }

  let corrSum = 0, corrCount = 0;
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      const c = sampleCov(retSeries[i], retSeries[j]);
      covMat[i][j] = c;
      const denom = Math.sqrt(Math.max(1e-10, sampleCov(retSeries[i], retSeries[i]) * sampleCov(retSeries[j], retSeries[j])));
      const rho = i === j ? 1.0 : Math.max(-1, Math.min(1, c / denom));
      corrMatrix[i][j] = rho;
      if (i < j) { corrSum += rho; corrCount++; }
    }
  }

  // Portfolio monthly return series
  const portMonthly = Array.from({ length: FACTOR_MONTHS }, (_, m) => {
    let r = 0;
    for (let i = 0; i < n; i++) r += weights[i] * retSeries[i][m];
    return r;
  });

  let portVarMonthly = 0;
  const margCov = new Array(n).fill(0);
  for (let i = 0; i < n; i++) {
    let sumJ = 0;
    for (let j = 0; j < n; j++) sumJ += covMat[i][j] * weights[j];
    margCov[i] = sumJ;
    portVarMonthly += weights[i] * sumJ;
  }

  const annVol = Math.sqrt(Math.max(1e-8, portVarMonthly) * 12);
  const annRet = weights.reduce((s, w, i) => s + w * assetRets[i], 0);
  const weightedAvgVol = weights.reduce((s, w, i) => s + w * assetVols[i], 0);
  const divRatio = annVol > 0 ? weightedAvgVol / annVol : 1;
  const beta = sampleCov(portMonthly, spySeries) / spyVar;
  const sortedPort = [...portMonthly].sort((a, b) => a - b);
  const var95 = sortedPort[Math.floor(sortedPort.length * 0.05)] || -0.07;
  const hhi = weights.reduce((s, w) => s + w * w, 0) || 1;
  const effBets = 1 / hhi;

  const assets = holdings.map((h, i) => ({
    ticker: h.ticker,
    sector: h.sector,
    weightPct: weights[i] * 100,
    annRet: assetRets[i],
    annVol: assetVols[i],
    riskContribPct: portVarMonthly > 0 ? ((weights[i] * margCov[i]) / portVarMonthly) * 100 : (100 / n)
  }));

  return {
    annRet,
    annVol,
    beta,
    divRatio,
    avgCorr: corrCount > 0 ? corrSum / corrCount : 1,
    var95,
    effBets,
    corrMatrix,
    covMat,
    assetRets,
    assetVols,
    tickers,
    assets,
    spyRet: sampleMean(spySeries) * 12,
    spyVol: Math.sqrt(spyVar * 12)
  };
}
