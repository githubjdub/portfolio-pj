// =========================================================================
// SHOWCASE & SHARE — a percent-first snapshot of one portfolio, for public profiles,
// invite links and share images. Dollar amounts are only included when the owner turns
// them on; otherwise they never leave this browser (the database trims them as well).
// =========================================================================
const SHOW_RANGES = [['1M', '1M'], ['3M', '3M'], ['YTD', 'YTD'], ['1Y', '1Y'], ['ALL', 'All']];
const SHOW_DAYS = { '1M': 30, '3M': 91, '1Y': 365 };
const SHOW_RANGE_WORDS = { '1M': 'past month', '3M': 'past 3 months', 'YTD': 'this year', '1Y': 'past year', 'ALL': 'since the start' };
// A card can also show a calendar year ('2026'), a month ('2026-03') or a week by its Monday ('2026-03-02').
const periodDays = (key) => key.length === 4 ? [`${key - 1}-12-31`, `${key}-12-31`] : key.length === 7 ? [shiftDate(`${key}-01`, { days: -1 }), shiftDate(shiftDate(`${key}-01`, { months: 1 }), { days: -1 })] : [shiftDate(key, { days: -1 }), shiftDate(key, { days: 6 })];
const isPeriod = (key) => /^20\d\d(-\d\d){0,2}$/.test(key);
const rangeWords = (key) => SHOW_RANGE_WORDS[key] || (key.length > 7 ? `week of ${fullDate(key)}` : `in ${key.length > 4 ? `${fullMonth(key)} ` : ''}${key.slice(0, 4)}`);
const r1 = (n) => Math.round(n * 10) / 10, r2 = (n) => Math.round(n * 100) / 100;
const signPct = (n, d = 1) => { const t = Math.abs(n).toFixed(d); return `${Number(t) === 0 ? '' : n > 0 ? '+' : '−'}${t}%`; };   // no sign on 0.0%

// One range of a showcase series ([date, portfolio index, benchmark index]), rebased to 0%.
// With `exact` (the returns worked out from every day) the line takes its start from them: older months only have one point a week,
// so the nearest point can be days off and the line would end at another number than the one above it.
function showcaseRange(series, key, exact = null) {
  if (!Array.isArray(series)) return [];
  const pts = series.map(x => ({ date: new Date(`${x?.[0]}T12:00:00Z`), p: Number(x?.[1]), b: Number(x?.[2]) }))
    .filter(x => Number.isFinite(x.p) && x.p > 0 && !Number.isNaN(x.date.getTime()));
  if (pts.length < 2) return [];
  const last = pts[pts.length - 1].date, days = isPeriod(key) && periodDays(key).map(d => new Date(`${d}T23:00:00Z`));
  const from = days ? days[0] : key === 'YTD' ? new Date(Date.UTC(last.getUTCFullYear() - 1, 11, 31, 23))
    : SHOW_DAYS[key] ? new Date(last.getTime() - SHOW_DAYS[key] * 86400000) : new Date(0);
  let i = pts.findIndex(x => x.date > from);
  if (i < 0) return [];
  const slice = pts.slice(Math.max(0, i - 1)).filter(x => !days || x.date <= days[1]); // the last point before the range is its base
  if (slice.length < 2) return [];
  const z = slice[slice.length - 1], start = (k) => { const g = 1 + Number(exact?.[k] ?? NaN) / 100; return g > 0 ? z[k] / g : slice[0][k]; };
  const p0 = start('p'), b0 = start('b');
  const line = slice.map(x => ({ date: x.date, p: (x.p / p0 - 1) * 100, b: Number.isFinite(x.b) && b0 > 0 ? (x.b / b0 - 1) * 100 : null }));
  if (exact) line[0] = { date: new Date(Math.max(slice[0].date, from)), p: 0, b: line[0].b == null ? null : 0 };
  return line;
}

// From one trading day to a later one, by their places in the line: { key, p, b, pts }.
const stretch = (daily, key, from, to) => { const a = daily[from], z = daily[to]; return { key, p: r2((z[1] / a[1] - 1) * 100), b: a[2] > 0 && z[2] > 0 ? r2((z[2] / a[2] - 1) * 100) : null, pts: daily.slice(from, to + 1) }; };
// One finished week or month by its key, null when the line doesn't cover it.
function stretchOf(daily, key) {
  const [before, last] = periodDays(key), from = daily.findLastIndex(x => x[0] <= before), to = daily.findLastIndex(x => x[0] <= last);
  return from >= 0 && to > from ? stretch(daily, key, from, to) : null;
}
// The best finished month between two days, or the best finished week when no month was up: { key, p, b, pts }, null when
// nothing was. Only whole ones count, measured from the close before them. daily: [[date, you, benchmark], …], every trading day.
function bestStretch(daily, from, to) {
  const start = daily.findLast(x => x[0] <= from)?.[0] || '';
  for (const keyOf of [(d) => d.slice(0, 7), (d) => shiftDate(d, { days: -((new Date(`${d}T12:00:00Z`).getUTCDay() + 6) % 7) })]) {
    let best = null, from = -1;   // from: the last close before the stretch being read
    daily.forEach((x, i) => {
      const key = keyOf(x[0]), next = daily[i + 1], base = daily[from]; if (next && keyOf(next[0]) === key) return;
      const p = base && (x[1] / base[1] - 1) * 100;
      if (p && r1(p) > (best ? r1(best.p) : 0) && base[0] >= start && x[0] <= to && (next || periodDays(key)[1] < TODAY_STR)) best = stretch(daily, key, from, i);
      from = i;
    });
    if (best) return best;
  }
  return null;
}
// The period a card opens on: the past year or, when that's down, the first one that isn't. BEST is their best month or week.
const upRange = (returns, best) => ['1Y', 'ALL', 'YTD', '3M', '1M'].find(k => returns?.[k] && r1(returns[k].p) >= 0) || (best ? 'BEST' : '');

// Yearly rate (CAGR) over the last `yrs` years of a [date, p, b] series, or null when the series is
// shorter than that (a week of slack). b is the benchmark's rate over the same span.
function showcaseCagr(series, yrs = 3) {
  if (!Array.isArray(series)) return null;
  const pts = series.map(x => ({ date: new Date(`${x?.[0]}T12:00:00Z`), p: Number(x?.[1]), b: Number(x?.[2]) }))
    .filter(x => Number.isFinite(x.p) && x.p > 0 && !Number.isNaN(x.date.getTime()));
  if (pts.length < 2) return null;
  const end = pts[pts.length - 1], from = end.date.getTime() - yrs * 365.25 * 86400000;
  if (pts[0].date.getTime() > from + 7 * 86400000) return null;
  let base = pts[0];
  for (const x of pts) { if (x.date.getTime() <= from) base = x; else break; }
  const span = (end.date - base.date) / (365.25 * 86400000);
  if (!(span > 0)) return null;
  const rate = (a, b) => (Math.pow(b / a, 1 / span) - 1) * 100;
  return { p: rate(base.p, end.p), b: base.b > 0 && end.b > 0 ? rate(base.b, end.b) : null, since: base.date };
}

// The first day everyone's return counts from in a period, and whether a record that starts on `from` covers all of it
// (a week of slack). `end` is the newest day there are prices for.
const periodStart = (period, end = TODAY_STR) => period === 'YTD' ? `${end.slice(0, 4)}-01-01` : shiftDate(end, period === '3M' ? { months: -3 } : { years: period === '3Y' ? -3 : -1 });
const coversPeriod = (from, period, end) => from <= shiftDate(periodStart(period, end), { days: 7 });
// The longest of some periods a record covers, if any.
const longestPeriod = ({ from, end }, periods) => periods.filter(p => coversPeriod(from, p, end)).sort((a, b) => periodStart(a, end).localeCompare(periodStart(b, end)))[0];
// When a record that's too short will cover a period: a day, or January for "This year", which everyone starts together.
const joinsOn = ({ from, end }, period) => period === 'YTD' ? `${Number(end.slice(0, 4)) + 1}-01-01` : shiftDate(shiftDate(from, period === '3M' ? { months: 3 } : { years: period === '3Y' ? 3 : 1 }), { days: -7 });
const joinWords = (rec, period) => period === 'YTD' ? 'in January' : `on ${nearDay(joinsOn(rec, period))}`;

// Your own return for a period (3Y is per year), or why there isn't one. Only a record that covers the whole period gets one,
// so everyone ranked is ranked over the same dates; a shorter one is 'late', with your return since your first trade in `own`.
// The Arena and the leaderboard's Congress board use it, where nobody's dividends are counted, so yours aren't either (your
// Performance page has them). Prices load on the first call, and the page redraws when they're in.
function myReturn(period) {
  if (!state.transactions.length) return { v: null, why: 'none' };
  const pts = getFairPerformance()?.pts || [];
  if (pts.length < 3 || !(pts[0].portIdx > 0)) {
    const first = viewTransactions().reduce((m, t) => t.date && (!m || t.date < m) ? t.date : m, '');
    return { v: null, why: realPerformancePending() ? 'loading' : !first ? 'nodates' : first > shiftDate(TODAY_STR, { days: -7 }) ? 'new' : 'noprice' };
  }
  const series = pts.map(d => [d.date.toISOString().slice(0, 10), d.portIdx / pts[0].portIdx * 100, null]), from = series[0][0], [end, last] = series[series.length - 1];
  if (!coversPeriod(from, period, end)) return { v: null, why: 'late', from, end, own: last - 100 };
  if (period === '3Y') { const c = showcaseCagr(series, 3); return c ? { v: c.p, since: c.since } : { v: null, why: 'short' }; }
  const s = showcaseRange(series, period);
  return s.length > 1 ? { v: s[s.length - 1].p, since: s[0].date } : { v: null, why: 'short' };
}

// How much history a series has: its first day and the years since. Null without one.
function showcaseSpan(series) {
  const a = series?.[0]?.[0], b = series?.[series.length - 1]?.[0], years = (Date.parse(b) - Date.parse(a)) / (365.25 * 86400000);
  return years > 0 ? { from: a, to: b, years } : null;
}
const FULL_YEAR = 0.98; // a week of slack
// The ranges a profile can show. Under a year of history, "1Y" would only repeat "All" under the wrong name.
function showcaseRanges(sc) {
  const span = showcaseSpan(sc?.series);
  return SHOW_RANGES.filter(([k]) => sc?.returns?.[k] && !(k === '1Y' && sc.returns.ALL && span && span.years < FULL_YEAR));
}

// Builds the snapshot of the open portfolio with only what the owner chose to show.
// Dollar ranges members of Congress use to report trades; posts can show these instead of exact amounts.
const TRADE_RANGES = [[1000, 'Up to $1,000'], [15000, '$1,001 – $15,000'], [50000, '$15,001 – $50,000'], [100000, '$50,001 – $100,000'], [250000, '$100,001 – $250,000'],
  [500000, '$250,001 – $500,000'], [1e6, '$500,001 – $1,000,000'], [5e6, '$1,000,001 – $5,000,000'], [25e6, '$5,000,001 – $25,000,000'], [50e6, '$25,000,001 – $50,000,000'], [Infinity, 'Over $50,000,000']];
const tradeRange = (usd) => TRADE_RANGES.find(([hi]) => usd <= hi)[1];
// Recent trades (last 60 days) for activity posts: ticker, buy or sell, how much the position changed,
// and a dollar range. The database keeps only what the member chose to show.
// The first trade date visitors may see for a window choice, as days in New York (the database applies the same rule).
function activitySince(win, started = showcase.row?.activity_started_at) {
  if (win === 'all') return '1900-01-01';
  if (['30', '90', '365'].includes(win)) return shiftDate(TODAY_STR, { days: -win });
  return started ? new Date(started).toLocaleDateString('en-CA', { timeZone: 'America/New_York' }) : TODAY_STR;
}
function recentTrades(win = 'start') {
  const since = activitySince(win);
  const txs = state.transactions.filter(t => t.date && !t.dateUnknown && Number(t.shares) > 0)
    .slice().sort((a, b) => a.date.localeCompare(b.date) || a.id - b.id);
  const held = new Map(), out = [];
  for (const t of txs) {
    const before = held.get(t.ticker) || 0, sh = Number(t.shares), sell = t.action === 'Sell';
    const after = Math.max(0, before + (sell ? -sh : sh));
    held.set(t.ticker, after);
    if (t.date < since) continue;
    out.push({ k: String(t.id), t: t.ticker, s: sell ? 'sell' : 'buy', d: t.date,
      ...(!sell && before < 1e-9 ? { new: true } : {}), ...(sell && after < 1e-6 ? { all: true } : {}),
      chg: before > 1e-9 ? Math.round((sell ? -sh : sh) / before * 100) : (sell ? 0 : 100),
      rng: costUnknown(t) ? null : tradeRange(sh * (Number(t.price) || 0)) });
  }
  return out.reverse().slice(0, 1000);
}

// Quarterly sharing works like a hedge fund's 13F: the portfolio as of the newest quarter end that is
// at least 45 days old (the database checks the same date). On Dec 21 that's Sep 30.
function showcaseReportDate(today = TODAY_STR) {
  const d = new Date(`${today}T00:00:00Z`); d.setUTCDate(d.getUTCDate() - 44);
  const qStart = new Date(Date.UTC(d.getUTCFullYear(), Math.floor(d.getUTCMonth() / 3) * 3, 1));
  return new Date(qStart - 864e5).toISOString().slice(0, 10);
}
// When the next quarter becomes reportable, for the owner's note.
function showcaseNextReport(today = TODAY_STR) {
  const cur = showcaseReportDate(today), [y, m] = cur.split('-').map(Number);
  const end = new Date(Date.UTC(y, m + 3, 0)); // next quarter's last day
  return { end: end.toISOString().slice(0, 10), at: new Date(+end + 45 * 864e5).toISOString().slice(0, 10) };
}
const quarterLabel = (d) => { const [y, m] = String(d).split('-').map(Number); return `Q${Math.ceil(m / 3)} ${y}`; };
// A cached daily close on or before a date, from any history range already loaded; null when none is.
function cachedCloseOn(sym, date) {
  let best = null;
  Object.entries(state.historyCache || {}).forEach(([k, c]) => {
    if (!k.startsWith(`${sym}:`) || !k.endsWith(':1d') || !Array.isArray(c?.data?.bars)) return;
    if (c.data.bars[0]?.date > date) return;
    const px = closeOnOrBefore(c.data.bars, date);
    if (px > 0 && (!best || c.data.bars.length > best.n)) best = { px, n: c.data.bars.length };
  });
  return best?.px ?? null;
}
let closesAsked = '', closesAskedAt = 0;
// Asks for the closes still needed for a date, and again five minutes later if they didn't come. Returns those missing.
function askCloses(tickers, date) {
  const missing = tickers.filter(t => cachedCloseOn(t, date) == null), key = missing.join();
  if (missing.length && (closesAsked !== key || Date.now() - closesAskedAt > 300_000)) {
    closesAsked = key; closesAskedAt = Date.now();
    MarketClient.fetchHistory(missing, '2y', '1d').catch(() => {});
  }
  return missing;
}
// Portfolio size as a range, for members who'd rather not show an exact amount.
const SIZE_STEPS = [1e4, 2.5e4, 5e4, 1e5, 2.5e5, 5e5, 1e6, 2.5e6, 5e6, 1e7];
const sizeK = (v) => v >= 1e6 ? `$${v / 1e6}M` : `$${v / 1e3}K`;
function sizeRange(v) {
  if (!(v > 0)) return null;
  const i = SIZE_STEPS.findIndex(x => v < x);
  return i === 0 ? `Under ${sizeK(SIZE_STEPS[0])}` : i < 0 ? `${sizeK(SIZE_STEPS[SIZE_STEPS.length - 1])}+` : `${sizeK(SIZE_STEPS[i - 1])}–${sizeK(SIZE_STEPS[i])}`;
}
function buildShowcase({ perf = true, holdings = 'top', values = false, activity = false, delay = 0, size = false, window: win = 'start', asOf = null } = {}) {
  const qEnd = asOf || (Number(delay) === 90 ? showcaseReportDate() : null);
  const pData = computePortfolio(qEnd, 'all');
  const p = state.portfolios[state.activePortfolioId];
  // Quarterly: value each position at its quarter-end close, so weights are as of that day.
  let open = pData.selectedOpen;
  if (qEnd) {
    askCloses(open.map(h => h.ticker), qEnd);
    open = open.map(h => { const px = cachedCloseOn(h.ticker, qEnd) ?? h.price, mv = h.shares * px, kv = h.knownShares * px; return { ...h, marketValue: mv, priceReturn: h.costBasis > 0 ? kv / h.costBasis - 1 : 0, unrealizedPnL: kv - h.costBasis }; });
    const tot = open.reduce((s, h) => s + h.marketValue, 0);
    open.forEach(h => { h.weight = tot > 0 ? h.marketValue / tot * 100 : 0; });
  }
  const snap = { v: 1, asOf: qEnd || TODAY_STR, ...(qEnd && !asOf ? { quarter: quarterLabel(qEnd) } : {}), pid: state.activePortfolioId, portfolio: String(p?.name || DEFAULT_NAME).slice(0, 80), positions: open.length };
  if (perf) {
    if (!pData.noCost.length) snap.total = r2((pData.totalReturnPct || 0) * 100);
    const pts = (getRealPerformance(true)?.pts || []).filter(d => !qEnd || d.date.toISOString().slice(0, 10) <= qEnd);
    if (qEnd && pts.length > 1 && pts[0].portIdx > 0) snap.total = r2((pts[pts.length - 1].portIdx / pts[0].portIdx - 1) * 100);
    if (pts.length > 2 && pts[0].portIdx > 0) {
      const key = state.perfBenchmark || 'SPY';
      snap.bench = (BENCHMARK_PROFILES[key] || BENCHMARK_PROFILES.SPY).name;
      const p0 = pts[0].portIdx, b0 = pts[0].spIdx || 1;
      const daily = pts.map(d => [d.date.toISOString().slice(0, 10), d.portIdx / p0 * 100, d.spIdx / b0 * 100]);
      // Traits of the portfolio as published (quarter end for quarterly), with levels kept in radar for the Arena.
      const tc = window.folioArena?.compact(qEnd);
      if (tc) { snap.traits = tc; snap.radar = Object.fromEntries(Object.entries(tc).map(([k, x]) => [k, x.l])); }
      snap.returns = {};
      SHOW_RANGES.forEach(([k]) => { const s = showcaseRange(daily, k); if (s.length > 1) { const e = s[s.length - 1]; snap.returns[k] = { p: r2(e.p), b: e.b == null ? null : r2(e.b) }; } });
      // 3 years as a yearly rate, for the Arena (not one of the card's ranges).
      const c3 = showcaseCagr(daily, 3);
      if (c3) snap.returns['3Y'] = { p: r2(c3.p), b: c3.b == null ? null : r2(c3.b) };
      // Daily points for the last 4 months, weekly before that: plenty for a chart, small to store.
      const week = (d) => Math.floor((d.date.getTime() / 86400000 + 3) / 7);
      const recent = pts[pts.length - 1].date.getTime() - 122 * 86400000;
      snap.series = daily.filter((_, i) => i === 0 || i === pts.length - 1 || pts[i].date.getTime() >= recent || week(pts[i]) !== week(pts[i + 1]))
        .map(([d, a, b]) => [d, r2(a), r2(b)]);
    }
  }
  if (holdings !== 'none') {
    const hide = window.folioBroker?.hidden || new Set();
    const list = [...open].filter(h => !hide.has(String(h.ticker).toUpperCase())).sort((a, b) => b.weight - a.weight).slice(0, holdings === 'all' ? 50 : 5);
    snap.holdings = list.map(h => ({ t: h.ticker, w: r1(h.weight), ...(h.noCost || h.partCost ? {} : { r: r1((h.priceReturn || 0) * 100) }), ...(h.sector ? { s: String(h.sector).slice(0, 40) } : {}), ...(values ? { v: Math.round(h.marketValue) } : {}) }));
  }
  if (size && !values) { const r = sizeRange(open.reduce((t, h) => t + h.marketValue, 0)); if (r) snap.size = r; }
  if (values) { snap.value = Math.round(open.reduce((t, h) => t + h.marketValue, 0)); if (!pData.noCost.length) snap.gain = Math.round(open.reduce((t, h) => t + h.unrealizedPnL, 0)); }
  if (activity) { const hide = window.folioBroker?.hidden || new Set(); snap.trades = recentTrades(win).filter(x => !hide.has(String(x.t).toUpperCase()) && (!qEnd || x.d <= qEnd)); }
  return snap;
}

// ---- Reports: whoever shares their holdings gets a dated copy of them, 10 Cred each. One for every month end (public three weeks
// later, or after their own wait when that's longer), or one a quarter for a quarterly profile. Server: 20270317000000_share_and_earn.sql.
// How often: 'month', 'quarter', or '' when there are none. Given settings, what those would bring, by the rule of report_pace() in
// the database. A database from before that rule only knows monthly ones.
function reportPace(set) {
  const d = monthly.data; if (!d) return '';
  const none = set && (set.holdings === 'none' || set.holdingsFor === 'followers');   // a report is for everyone
  if (!('pace' in d)) return d.enabled && !none ? 'month' : '';
  if (!set) return d.pace || '';
  return none ? '' : set.delay === 90 ? (d.chosen ? 'month' : 'quarter') : d.chosen === false ? '' : 'month';
}
// "+10 Cred a month", next to what earns it.
const credTag = (words) => ` <span class="vis-cred">${words}</span>`;
async function loadMonthly(force = false) {
  const uid = accountPlan.user?.id || null;
  if (!uid || !supabaseClient || monthly.missing) return null;
  if (!force && monthly.uid === uid && monthly.status !== 'idle') return monthly.data;
  Object.assign(monthly, { uid, status: 'loading' });
  const { data, error } = await supabaseClient.rpc('my_monthly_reports');
  if (monthly.uid !== uid) return null;
  if (error) { if (/my_monthly_reports|function|schema cache/i.test(error.message || '')) monthly.missing = true; monthly.status = 'error'; return null; }
  Object.assign(monthly, { status: 'ready', data });
  return data;
}
async function setMonthly(on) {
  const { data, error } = await supabaseClient.rpc('set_monthly_reports', { on_off: on });
  if (error) throw error;
  monthly.data = data;
  if (on) { monthly.triedAt = 0; maybeFileMonthly().catch(() => {}); }
}
// After a change to what's shared. A first quarterly report files itself with the change, so its Cred is worth a word.
async function refreshReports() {
  const had = new Set((monthly.data?.filed || []).map(f => f.period)), d = await loadMonthly(true); if (!d) return;
  const f = reportPace() === 'quarter' && (d.filed || []).find(x => !had.has(x.period) && x.on_time && Date.now() - Date.parse(x.filed_at) < 120e3);
  if (f) { window.showToast(`Your ${quarterLabel(f.period)} report is filed: +10 Cred.`, 'success'); refreshCred(true); }
  monthly.triedAt = 0; maybeFileMonthly().catch(() => {});
}
// Files the newest month end that's still open and not filed yet, from the portfolio shown on the profile.
async function maybeFileMonthly() {
  const d = monthly.data, r = showcase.row;
  if (!d?.enabled || monthly.filing || !r?.enabled || r.holdings === 'none' || !accountPlan.user) return;
  if (!sharedHere() || window.isExamplePortfolio()) return;
  if (Date.now() - monthly.triedAt < 60_000) return;
  const filed = new Set((d.filed || []).map(f => f.period));
  const period = (d.open || []).find(p => !filed.has(p));
  if (!period) return;
  monthly.triedAt = Date.now();
  const set = showcaseSettings(r);
  const snap = buildShowcase({ ...set, perf: false, values: false, activity: false, asOf: period });
  // Weights use month-end closes; wait until price history for every holding has loaded.
  if (!snap.holdings?.length || snap.holdings.some(h => cachedCloseOn(h.t, period) == null)) return;
  snap.month = reportMonth(period);
  monthly.filing = true;
  try {
    const { data, error } = await supabaseClient.rpc('file_monthly_report', { p_snapshot: snap });
    if (error) { console.warn('Monthly report not filed:', error.message); return; }
    monthly.data = data;
    const f = (data.filed || []).find(x => x.period === period);
    window.showToast(`Your ${reportMonth(period)} report is filed${f?.on_time ? ': +10 Cred' : ''}. ${(f?.public_at || period) > TODAY_STR ? `Visitors see it from ${fmtShortDate(`${f.public_at}T12:00:00`)}.` : 'It’s on your profile now.'}`, 'success');
    refreshCred(true);
    renderProfileVisibility();
    if (memberView.name === accountPlan.username) memberView.status = 'stale';
  } finally { monthly.filing = false; }
}
// Member page: the latest month-end reports.
function memberMonthlyHtml(list, ownerView) {
  const today = TODAY_STR; list = (list || []).filter(m => m.snapshot?.holdings?.length && (ownerView || m.public_at <= today));
  if (!list.length) return '';
  const wait = Math.round((Date.parse(list[0].public_at) - Date.parse(list[0].period)) / 864e5);
  const row = (m) => {
    const hs = Array.isArray(m.snapshot?.holdings) ? m.snapshot.holdings : [];
    const pending = m.public_at > today;
    return `<li class="py-3 flex flex-wrap items-start justify-between gap-3">
      <div class="min-w-0"><div class="font-semibold text-slate-900 dark:text-white">${escapeHtml(reportMonth(m.period))}${pending ? ` <span class="ml-1 px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-[11px] font-semibold align-middle">Public ${escapeHtml(fmtShortDate(`${m.public_at}T12:00:00`))}</span>` : ''}</div>
        <div class="fx-muted mt-0.5">Holdings on ${escapeHtml(fmtShortDate(`${m.period}T12:00:00`))} · filed ${escapeHtml(fmtShortDate(m.filed_at))}${m.amended_at ? ' · corrected' : ''}</div></div>
      <div class="flex flex-wrap gap-1.5 justify-end">${hs.slice(0, 6).map(h => `<span class="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 font-ticker text-[11px] text-slate-700 dark:text-slate-200">${escapeHtml(h.t)} <span class="fx-muted">${Number(h.w).toFixed(1)}%</span></span>`).join('')}${hs.length > 6 ? `<span class="fx-muted text-[11px] self-center">+${hs.length - 6} more</span>` : ''}</div></li>`;
  };
  return `<div class="fx-card p-5 text-xs mt-4">${audHead('Monthly reports', 'everyone')}
    <p class="fx-muted mt-0.5">Holdings at each month end, made public ${wait > 21 ? `${wait} days` : 'three weeks'} later.${ownerView ? ' Only you can see reports that aren’t public yet.' : ''}</p>
    <ul class="mt-2 divide-y divide-slate-100 dark:divide-slate-800">${list.slice(0, 6).map(row).join('')}</ul></div>`;
}

// ---- The owner's published showcase (one per account) ----
const showcase = { uid: null, row: null, unavailable: false, lastSent: '', lastPast: '', lastAt: 0, sending: false, delayInfo: undefined };
// Whether the open portfolio is the one the profile shows, or will show once its first update has waited. True when nothing was shared yet.
function sharedHere() { const pid = showcase.delayInfo?.pid || showcase.row?.snapshot?.pid; return !pid || pid === state.activePortfolioId; }
// Columns depend on which database updates have run (delays, then activity posting, then what's for followers only).
const showcaseCols = () => `enabled, show_performance, holdings, show_values, snapshot, updated_at${showcase.noDelay ? '' : ', delay_days, released_at'}${showcase.noActivity ? '' : ', post_activity'}${showcase.noDetail ? '' : ', activity_detail'}${showcase.noSize ? '' : ', show_size'}${showcase.noWindow ? '' : ', activity_window, activity_started_at'}${showcase.noTradeDelay ? '' : ', trade_delay_days'}${showcase.noFollowers ? '' : ', followers_perf, followers_holdings, followers'}`;
// A missing column means an older database: note what's missing so the next try leaves it out.
const showcaseMissing = (error) => {
  if (error?.code !== '42703' && !/delay_days|released_at|post_activity|activity_detail|show_size|activity_window|activity_started_at|followers/.test(error?.message || '')) return false;
  if (/followers/.test(error.message || '') && !showcase.noFollowers) showcase.noFollowers = true;
  else if (/trade_delay_days/.test(error.message || '') && !showcase.noTradeDelay) showcase.noTradeDelay = true;
  else if (/activity_window|activity_started_at/.test(error.message || '') && !showcase.noWindow) showcase.noWindow = true;
  else if (/show_size/.test(error.message || '') && !showcase.noSize) showcase.noSize = true;
  else if (/activity_detail/.test(error.message || '') && !showcase.noDetail) showcase.noDetail = showcase.noSize = true;
  else if (/post_activity/.test(error.message || '') && !showcase.noActivity) showcase.noActivity = showcase.noDetail = showcase.noSize = true;
  else { showcase.noFollowers = showcase.noDelay = showcase.noTradeDelay = true; showcase.noActivity = true; showcase.noDetail = true; showcase.noSize = true; }
  return true;
};
// Everything the owner shares: what everyone sees, with the part that's for followers only.
const showcaseWhole = (r) => ({ ...r?.snapshot, ...r?.followers });
const followersLevel = () => showcase.uid != null && !showcase.noFollowers && !showcase.unavailable;   // the database knows "Followers only"
// perf and holdings are the most that anyone besides the owner sees; perfFor and holdingsFor say who: 'everyone' or 'followers'.
const showcaseSettings = (r) => ({ perf: r?.show_performance !== false || r?.followers_perf === true, perfFor: r?.followers_perf ? 'followers' : 'everyone',
  holdings: r?.holdings === 'none' ? r.followers_holdings || 'none' : r?.holdings || 'top', holdingsFor: r?.holdings === 'none' && (r.followers_holdings || 'none') !== 'none' ? 'followers' : 'everyone', values: r?.show_values === true, delay: r?.delay_days ?? 7, activity: r?.post_activity === true, detail: r?.activity_detail === 'range' ? 'range' : 'percent', size: r?.show_size === true, window: ['start', '30', '90', '365', 'all'].includes(r?.activity_window) ? r.activity_window : 'start', tradeDelay: Number(r?.trade_delay_days) || 0 });
// Trades follow the portfolio, or wait longer on their own. The longer wait wins; quarterly trades come with the report.
const tradeWait = (delay, wait) => { const d = Number(delay) || 0, w = Number(wait) || 0; return d === 90 || w <= d ? d : w; };
const DELAY_WORDS = { 0: 'no delay', 1: '1 day', 7: '1 week', 30: '30 days', 45: '45 days', 90: 'quarterly' };
// What the database says about the owner's wait: when the next update shows, and whether waits count from a trade's own date (by_date).
async function loadShowcaseDelay() {
  const uid = accountPlan.user?.id || null;
  if (!uid || !supabaseClient) return null;
  const { data, error } = await supabaseClient.rpc('my_showcase_delay');
  if (showcase.uid === uid) showcase.delayInfo = error ? null : data;
  return showcase.delayInfo;
}
// The day visitors should see, for a wait of 1 to 45 days: the portfolio as it was that long ago. Null for live and quarterly profiles,
// and with a database that still counts from the moment an update arrived.
const showcasePast = (delay) => showcase.delayInfo?.by_date && delay >= 1 && delay <= 45 ? shiftDate(TODAY_STR, { days: -delay }) : null;
// When the next update shows, for the owner. With waits by date the profile always shows the same number of days ago, so only a first one is news.
function nextUpdateText(row = showcase.row) {
  const next = showcase.delayInfo; if (!next?.next_at || (next.by_date && row?.snapshot?.asOf)) return '';
  return next.by_date ? `Your first update shows by ${fmtShortDate(`${next.next_day}T12:00:00`)}.` : `Your ${row?.released_at ? 'next' : 'first'} update shows around ${whenText(next.next_at)}.`;
}

async function loadShowcase() {
  const uid = accountPlan.user?.id || null;
  if (uid === showcase.uid) return showcase.row;
  Object.assign(showcase, { uid, row: null, unavailable: false, lastSent: '', lastPast: '', lastAt: 0, delayInfo: undefined });
  if (!uid || !supabaseClient) return null;
  let data, error;
  for (let i = 0; i < 8; i++) {
    ({ data, error } = await supabaseClient.from('profile_showcase').select(showcaseCols()).eq('user_id', uid).maybeSingle());
    if (!showcaseMissing(error)) break;
  }
  if (showcase.uid !== uid) return null;
  if (error) { showcase.unavailable = ['PGRST205', '42P01'].includes(error.code); if (!showcase.unavailable) console.warn('Showcase not loaded:', error.message); return null; }
  showcase.row = data || null;
  showcase.lastSent = data ? JSON.stringify(showcaseWhole(data)) : '';
  loadShowcaseDelay().catch(() => {});
  return showcase.row;
}
// The row once more, after the database changed it by itself. If it can't be read, the next look loads everything again.
async function refreshShowcase() {
  const uid = accountPlan.user?.id || null; if (!uid || showcase.uid !== uid) return void await loadShowcase();
  const { data, error } = await supabaseClient.from('profile_showcase').select(showcaseCols()).eq('user_id', uid).maybeSingle().then(r => r, (err) => ({ error: err }));
  if (showcase.uid === uid) Object.assign(showcase, error ? { uid: null } : { row: data || null, lastSent: data ? JSON.stringify(showcaseWhole(data)) : '' });
}

async function saveShowcase({ enabled = true, perf, perfFor = 'everyone', holdings, holdingsFor = 'everyone', values, delay = 7, activity = false, detail = 'percent', size = Boolean(showcase.row?.show_size), window: win = showcase.row?.activity_window || 'start', tradeDelay = Number(showcase.row?.trade_delay_days) || 0 }) {
  if (perf) await needPage('arena'); // the snapshot includes portfolio traits
  const snapshot = buildShowcase({ perf, holdings, values, activity: activity && !showcase.noActivity, delay, size, window: win }), was = showcaseWhole(showcase.row);
  if (perf && !snapshot.series && was.pid === snapshot.pid && !delay && !showcase.row.delay_days) keepReturns(snapshot, was);   // still loading: choosing who sees them never takes them off the page
  let data, error;
  for (let i = 0; i < 8; i++) {
    const row = { enabled, show_performance: perf && perfFor !== 'followers', holdings: holdingsFor === 'followers' ? 'none' : holdings, show_values: values, snapshot };   // what's for followers never counts as public
    if (!showcase.noFollowers) Object.assign(row, { followers_perf: perf && perfFor === 'followers', followers_holdings: holdingsFor === 'followers' ? holdings : 'none' });
    if (!showcase.noDelay) row.delay_days = delay;
    if (!showcase.noActivity) row.post_activity = activity;
    if (!showcase.noDetail) row.activity_detail = detail;
    if (!showcase.noSize) row.show_size = Boolean(size);
    if (!showcase.noWindow) row.activity_window = win;
    if (!showcase.noTradeDelay) row.trade_delay_days = tradeDelay;
    // "Insert or update" runs the database's rules twice, which once left an empty update waiting. So a row that's there is changed.
    const table = supabaseClient.from('profile_showcase'), there = showcase.row && showcase.uid === accountPlan.user?.id;
    ({ data, error } = await (there ? table.update(row).eq('user_id', showcase.uid) : table.upsert(row, { onConflict: 'user_id' })).select(showcaseCols()).single());
    if (there && error?.code === 'PGRST116') { showcase.row = null; continue; }   // removed meanwhile
    if (!showcaseMissing(error)) break;
  }
  if (error) throw error;
  // With a delay, the server keeps showing the older snapshot; remember what was sent so it isn't resent.
  Object.assign(showcase, { row: data, lastSent: JSON.stringify(snapshot), lastPast: '', lastAt: Date.now() });
  await loadShowcaseDelay().catch(() => {});
  if (enabled && showcasePast(delay)) { showcase.lastAt = 0; await maybePublishShowcase().catch(() => {}); }   // what visitors see now: the portfolio as it was that long ago
  await refreshReports().catch(() => {});
  if (enabled) checkPublished(Boolean(showcase.row.snapshot?.unchecked));
  if (enabled && activity) window.folioGifts.step('trade');
  return data;
}
// Automatic updates wait while the prices they need are loading, or the feed is down, so old prices never reach a public
// profile. Quarterly ones, and the portfolio as it was some days ago, need closes from that day. A stock the feed doesn't know can't
// hold them up.
function showcasePricesPending(delay, asOf = Number(delay) === 90 ? showcaseReportDate() : null) {
  const held = computePortfolio(asOf, 'all').selectedOpen.map(h => h.ticker);
  const answered = Object.values(state.historyCache).some(h => h.data);
  if (!asOf) return held.length > 0 && !answered && !held.some(t => getMeta(t).live);
  const missing = askCloses(held, asOf);
  return missing.length > 0 && (!answered || missing.some(t => !state.historyCache[`${t}:2y:1d`]));
}
// New public accounts start out sharing something, like a fund's public report: returns and top 5
// holdings as percentages, quarterly (45 days after each quarter ends), no dollar amounts. Accounts
// from before this existed keep whatever they chose. Runs once per account; Profile changes it.
const SHOWCASE_DEFAULT_FROM = '2026-12-21';
async function maybeDefaultShowcase() {
  const u = accountPlan.user;
  if (!u || showcase.row || showcase.unavailable || showcase.uid !== u.id || accountPlan.status !== 'ready') return false;
  if (!accountPlan.isPublic || !accountPlan.username || String(u.created_at || '').slice(0, 10) < SHOWCASE_DEFAULT_FROM) return false;
  if (window.isExamplePortfolio() || !(state.transactions || []).length || showcasePricesPending(90)) return false;
  const key = `folio_sc_default_${u.id}`;
  if (localStorage.getItem(key)) return false;
  localStorage.setItem(key, '1');
  await saveShowcase({ enabled: true, perf: true, holdings: 'top', values: false, delay: 90, activity: false });
  window.showToast('Your public profile now shows your returns and top 5 holdings, as percentages, each quarter. Change it in Profile.', 'success', { label: 'Change it', run: () => window.openProfileCard('profile-visibility-card') });
  return true;
}

// While price history loads, returns can't be worked out. A new trade shouldn't wait for that: send today's holdings and trades with the
// returns already on the profile. Live profiles only, since a delayed one shows returns from another day. Null when the trades haven't
// changed.
const PERF_KEYS = ['total', 'bench', 'traits', 'radar', 'returns', 'series'];
const keepReturns = (snap, was) => { PERF_KEYS.forEach(k => { if (was[k] !== undefined) snap[k] = was[k]; }); return snap; };
const tradeKeys = (snap) => (snap?.trades || []).map(t => t.k).sort().join();
function showcaseTradesOnly(r, set) {
  if (set.delay !== 0 || !set.activity) return null;
  const snap = buildShowcase({ ...set, perf: false }), was = showcaseWhole(r);
  if (tradeKeys(snap) === tradeKeys(was)) return null;
  return keepReturns(snap, was);
}
// After publishing: if that made a post, say so and refresh the pages that show it.
async function notePosted(before) {
  const { data } = await supabaseClient.rpc('member_activity', { name: accountPlan.username, lim: 20 }).then(r => r, () => ({}));
  const fresh = (data?.posts || []).filter(x => !x.quiet && new Date(x.created_at).getTime() >= before), p = fresh[0];
  if (!p) return postsChanged();
  const items = fresh.flatMap(x => x.items || []).filter(i => i.k === 'buy' || i.k === 'sell'), one = items[0];
  if (items.length && accountPlan.isPublic) window.showToast(`Posted to your profile: ${items.length === 1 ? `${itemSold(one) ? 'sold' : 'bought'} ${one.t}` : `${items.length} trades`}.`, 'success', postState.missing ? undefined : { label: 'See it', run: () => items.length > 1 && fresh.length > 1 ? window.openMember(accountPlan.username, { tab: 'changes' }) : window.openPost(p.id) });
  postsChanged();
}

// What to send now, oldest first, each with where its text is kept so it isn't sent twice. A profile that waits gets two copies: the
// portfolio as it was that many days ago, which visitors see at once, and today's, which the database shows when its own day has come,
// for members who aren't back by then.
function showcaseCopies(r, set) {
  const ready = !set.perf || getRealPerformance(true) || !(showcaseWhole(r).series || realPerformancePending(true));   // returns still loading never replace the ones there
  const day = showcasePast(set.delay), past = day && ready && state.transactions.some(t => (t.date || '') <= day) ? day : null;
  if (showcasePricesPending(set.delay) || (past && showcasePricesPending(set.delay, past))) return [];
  const now = ready ? buildShowcase(set) : showcaseTradesOnly(r, set);
  return [...(past ? [['lastPast', buildShowcase({ ...set, asOf: past })]] : []), ...(now ? [['lastSent', now]] : [])].map(([kept, snap]) => [kept, snap, JSON.stringify(snap)]);
}
// Keeps the public profile current while the owner has that portfolio open.
async function maybePublishShowcase() {
  if (await maybeDefaultShowcase().catch(() => false)) return;
  const r = showcase.row, set = showcaseSettings(r);
  if (!r?.enabled || showcase.sending || !accountPlan.user || showcase.uid !== accountPlan.user.id) return;
  if (set.perf) await needPage('arena'); // it works out the portfolio traits in the snapshot
  if (set.delay && showcase.delayInfo === undefined) await loadShowcaseDelay();
  if (showcase.sending || showcase.row !== r || !sharedHere() || window.isExamplePortfolio()) return;
  if (Date.now() - showcase.lastAt < 60_000) return;
  const copies = showcaseCopies(r, set), todo = copies.filter(([kept, , text]) => text !== showcase[kept]);
  if (!todo.length) return copies.length ? checkPublished() : undefined;
  showcase.sending = true;
  const uid = showcase.uid, before = Date.now() - 60_000, had = tradeKeys(r.snapshot);
  try {
    await window.cloudSync.flush();   // the saved trades first: Folio checks the figures against them
    for (const [kept, snap, text] of todo) {
      const { data, error } = await supabaseClient.from('profile_showcase').update({ snapshot: snap }).eq('user_id', uid).select(showcaseCols()).single();
      if (showcase.uid !== uid) return;
      if (error || !data) break;
      Object.assign(showcase, { row: data, [kept]: text });
    }
    if (showcase.row === r) return;   // nothing went through
    if (set.delay) loadShowcaseDelay().catch(() => {});
    if (state.activeTab === 'profile') renderProfileVisibility();   // it says where the newest trade is
    checkPublished(Boolean(showcase.row.snapshot?.unchecked));
    if (set.activity) window.folioGifts.step('trade');
    if (set.activity && tradeKeys(showcase.row.snapshot) !== had) notePosted(before).catch(() => {});
  } finally { showcase.sending = false; showcase.lastAt = Date.now(); }
}
setInterval(() => { maybePublishShowcase().catch(() => {}); loadMonthly().then(() => maybeFileMonthly()).catch(() => {}); }, 30_000);
let showcaseEditTimer = null;
// A few seconds after an edit to the portfolio, so a run of edits goes out once.
function showcaseEdited() {
  if (!showcase.row?.enabled) return;
  clearTimeout(showcaseEditTimer);
  showcaseEditTimer = setTimeout(() => { showcase.lastAt = 0; maybePublishShowcase().catch(() => {}); }, 3000);
}
window.folioShowcase = { edited: showcaseEdited, republish: () => { showcase.lastAt = 0; showcase.lastSent = ''; maybePublishShowcase().catch(() => {}); }, userChanged: () => { loadShowcase().then(() => { if (!document.getElementById('share-modal').classList.contains('hidden')) renderShareModal(); }).catch(() => {}); } };

// ---- Card model shared by the preview, the image and the profile page ----
// range '' leaves the return off the card.
function cardModel(snap, range) {
  const pts = range ? showcaseRange(snap.series, range) : [];
  const ret = snap.returns?.[range];
  const name = accountPlan.displayName || state.profile.displayName || '';
  return {
    title: snap.portfolio || DEFAULT_NAME,
    who: accountPlan.username ? `@${accountPlan.username}` : name,
    range, pts,
    ret: ret ? ret.p : pts.length ? pts[pts.length - 1].p : null,
    bench: ret ? ret.b : pts.length ? pts[pts.length - 1].b : null,
    benchName: snap.bench || '',
    total: range && Number.isFinite(snap.total) ? snap.total : null,
    holdings: snap.holdings || [], positions: snap.positions || 0,
    value: Number.isFinite(snap.value) ? snap.value : null,
    src: snap.checked?.src || 'none', code: snap.code || ''
  };
}

// A sparkline path for points in a w×h box.
function sparkPath(pts, w, h, pad = 4) {
  if (pts.length < 2) return { line: '', area: '', zeroY: h / 2 };
  const t0 = pts[0].date.getTime(), t1 = pts[pts.length - 1].date.getTime() || t0 + 1;
  const vals = pts.flatMap(p => [p.p, ...(p.b == null ? [] : [p.b])]).concat(0);
  const lo = Math.min(...vals), hi = Math.max(...vals), span = hi - lo || 1;
  const X = (d) => ((d.getTime() - t0) / (t1 - t0 || 1)) * w, Y = (v) => pad + (1 - (v - lo) / span) * (h - pad * 2);
  const line = pts.map((p, i) => `${i ? 'L' : 'M'}${X(p.date).toFixed(1)},${Y(p.p).toFixed(1)}`).join('');
  const bench = pts.every(p => p.b != null) ? pts.map((p, i) => `${i ? 'L' : 'M'}${X(p.date).toFixed(1)},${Y(p.b).toFixed(1)}`).join('') : '';
  return { line, bench, area: `${line}L${w},${h}L0,${h}Z`, zeroY: Y(0), X, Y };
}

const SHARE_SITE = 'folioanalyzer.com';
// Where a card's numbers come from. src: 'broker' | 'typed' (both worked out by Folio's server) or none.
const CARD_SOURCE = {
  broker: 'Matches brokerage',
  typed: 'Calculated by Folio',
  none: 'Typed in'
};
const cardCodeText = (c) => `${c.slice(0, 4)}-${c.slice(4)}`;
const logoImg = (() => { let p; return () => p || (p = new Promise(res => { const i = new Image(); i.onload = () => res(i); i.onerror = () => res(null); i.src = 'favicon.svg'; })); })();

// Writing on a canvas in the site's font. fit shortens text to a width, so a long name never runs into its neighbor.
const canvasPen = (x) => ({
  font(w, s) { x.font = `${w} ${s}px Inter, ui-sans-serif, system-ui, sans-serif`; },
  fit(t, max) { t = String(t || ''); if (x.measureText(t).width <= max) return t; while (t && x.measureText(`${t}…`).width > max) t = t.slice(0, -1); return `${t.trimEnd()}…`; },
  text(t, px, py, color, align = 'left') { x.textAlign = align; x.fillStyle = color; x.fillText(t, px, py); }
});

// What a card says about its period. One week that wasn't up but beat the market leads with how far ahead it was, the way the
// weekly recap does. The return itself is always there too.
function cardWords(m) {
  if (m.ret == null) return m.total != null ? { head: signPct(m.total), words: 'total return', vs: '', up: r1(m.total) } : { head: `${m.positions}`, words: `position${m.positions === 1 ? '' : 's'}`, vs: '' };
  const vs = m.bench != null && m.benchName ? `${m.benchName} ${signPct(m.bench)}` : '', gap = m.ret - m.bench;
  return m.range.length > 7 && vs && r1(m.ret) <= 0 && r1(gap) > 0 ? { head: fmtPoints(gap), words: `ahead, ${rangeWords(m.range)}`, vs: `Portfolio ${signPct(m.ret)}, ${vs}`, up: 1 }
    : { head: signPct(m.ret), words: rangeWords(m.range), vs, up: r1(m.ret) };
}

// The card at 1200×630: the preview, the downloaded image and the check page all draw this, so they always match.
async function shareCardCanvas(m) {
  const W = 1200, H = 630, P = 64, c = document.createElement('canvas');
  c.width = W; c.height = H;
  const x = c.getContext('2d');
  const logo = await logoImg();
  await document.fonts?.ready;
  const bg = x.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, '#0b1220'); bg.addColorStop(.55, '#0f1a2b'); bg.addColorStop(1, '#07101c');
  x.fillStyle = bg; x.fillRect(0, 0, W, H);
  const { head: headline, words, vs, up } = cardWords(m), accent = up < 0 ? '#fb7185' : '#34d399';
  const { font, fit, text } = canvasPen(x);
  x.textBaseline = 'alphabetic';

  if (logo) x.drawImage(logo, P, 48, 48, 48);
  font(700, 32); text('Folio', P + 62, 83, '#fff');
  font(500, 27); text(fit(m.who, 640), W - P, 82, '#cbd5e1', 'right');

  font(500, 28); text(fit(m.title, W - P * 2), P, 164, '#94a3b8');
  // A large balance takes the room it needs, and the return shrinks to stay clear of it.
  const money = m.value != null ? fmtUSD(Math.round(m.value)).replace(/\.00$/, '') : '';
  font(700, 40); const right = W - P - (money ? Math.max(x.measureText(money).width, 170) + 28 : 0);
  font(500, 28); const need = Math.max(x.measureText(words).width, 190) + 24;
  let size = 112; font(700, size);
  while (size > 64 && P + x.measureText(headline).width + need > right) font(700, size -= 4);
  text(headline, P - 4, 272, up ? accent : '#fff');
  const hx = P + x.measureText(headline).width + 24;
  font(500, 28); text(fit(words, right - hx), hx, vs ? 232 : 270, '#e2e8f0');
  if (vs) { font(400, 26); text(fit(vs, right - hx), hx, 270, '#94a3b8'); }
  if (money) { font(700, 40); text(money, W - P, 270, '#fff', 'right'); font(400, 24); text('portfolio value', W - P, 226, '#94a3b8', 'right'); }

  // The chart has its own band under the text, so the line never crosses it.
  const top = 306, h = m.holdings.length ? 172 : 226, sp = sparkPath(m.pts, W, h, 8);
  if (sp.line) {
    x.save(); x.translate(0, top);
    const fill = x.createLinearGradient(0, 0, 0, h);
    fill.addColorStop(0, `${accent}40`); fill.addColorStop(1, `${accent}00`);
    x.fillStyle = fill; x.fill(new Path2D(sp.area));
    if (sp.bench) { x.setLineDash([8, 8]); x.strokeStyle = 'rgba(148,163,184,.6)'; x.lineWidth = 2.5; x.stroke(new Path2D(sp.bench)); x.setLineDash([]); }
    x.strokeStyle = accent; x.lineWidth = 4.5; x.lineJoin = 'round'; x.stroke(new Path2D(sp.line));
    x.restore();
  }

  let cx = P;
  font(600, 24);
  m.holdings.slice(0, 4).forEach(hd => {
    const w = x.measureText(hd.t).width, pct = ` ${hd.w}%`, full = w + x.measureText(pct).width + 32;
    if (cx + full > W - P) return;
    x.fillStyle = 'rgba(255,255,255,.08)'; x.beginPath(); x.roundRect(cx, 500, full, 44, 10); x.fill();
    text(hd.t, cx + 16, 531, '#fff'); text(pct, cx + 16 + w, 531, '#94a3b8');
    cx += full + 10;
  });

  // Where the numbers come from, and where to check them.
  const src = CARD_SOURCE[m.src] ? m.src : 'none';
  let sx = P;
  if (src !== 'none') {
    x.strokeStyle = src === 'broker' ? '#34d399' : '#94a3b8'; x.lineWidth = 3; x.lineCap = 'round'; x.beginPath();
    x.moveTo(P + 2, 584); x.lineTo(P + 8, 590); x.lineTo(P + 19, 577); x.stroke(); sx += 30;
  }
  font(500, 22); text(CARD_SOURCE[src], sx, 592, src === 'broker' ? '#a7f3d0' : '#94a3b8');
  text(m.code ? `${SHARE_SITE}/v/${cardCodeText(m.code)}` : SHARE_SITE, W - P, 592, m.code ? '#e2e8f0' : '#94a3b8', 'right');
  return c;
}
const cardAlt = (m) => { const c = cardWords(m); return [m.title, `${c.head} ${c.words}`, c.vs, m.holdings.length ? `Holdings: ${m.holdings.slice(0, 4).map(h => `${h.t} ${h.w}%`).join(', ')}` : '', CARD_SOURCE[m.src] || CARD_SOURCE.none].filter(Boolean).join('. '); };
async function drawCard(el, m) {
  const turn = el.cardTurn = (el.cardTurn || 0) + 1;
  const c = await shareCardCanvas(m);
  if (el.cardTurn !== turn) return; // a newer choice is already being drawn
  c.style.cssText = 'display:block;width:100%;height:auto';
  c.setAttribute('role', 'img'); c.setAttribute('aria-label', cardAlt(m));
  el.replaceChildren(c);
}

// ---- Checked figures: the `proof` function works them out from the saved trades and real closing prices ----
const PROOF_URL = `${SUPABASE_URL}/functions/v1/proof`;
const proof = { off: false, key: '', at: 0, running: false, again: false };
async function callProof(action, extra = {}) {
  const { data: { session } } = await supabaseClient.auth.getSession();
  if (!session) throw new Error('Sign in first.');
  await window.cloudSync.flush();
  const res = await fetch(PROOF_URL, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}`, apikey: SUPABASE_KEY }, body: JSON.stringify({ action, ...extra }) });
  const out = await res.json().catch(() => ({}));
  if (res.ok) return out;
  if (res.status === 404 && !out.error) proof.off = true; // not deployed yet
  throw new Error(out.error || 'Couldn’t check these figures.');
}
const ledgerKey = () => JSON.stringify([state.activePortfolioId, (state.transactions || []).map(t => [t.ticker, t.date, t.action, t.shares, t.price, t.priceUnknown])]);
// After publishing: has Folio recalculate what the profile shows. At most every 15 minutes unless trades changed, or what shows has
// no checked figures yet (now).
async function checkPublished(now = false) {
  if (proof.running) { proof.again ||= now; return; }
  if (proof.off || !supabaseClient || !accountPlan.user) return;
  const key = ledgerKey();
  if (!now && key === proof.key && Date.now() - proof.at < 15 * 60_000) return;
  proof.running = true;
  try {
    const out = await callProof('check');
    Object.assign(proof, { key, at: Date.now() });
    if (out.checked) window.folioTrust.forget(accountPlan.username);
    if (out.checked && memberView.name === accountPlan.username && memberView.status === 'ready') { memberView.status = 'stale'; if (state.activeTab === 'member') renderMember(); }
  } catch (err) { proof.at = Date.now() - 13 * 60_000; proof.key = key; if (!proof.off) console.warn('Figures not checked:', err.message); }
  finally { proof.running = false; if (proof.again) { proof.again = false; checkPublished(true); } }
}
