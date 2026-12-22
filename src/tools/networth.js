// --- NET WORTH: what you own minus what you owe, with a snapshot each month ---
const NW_SECTIONS = [
  { key: 'cash', title: 'Cash & savings', hint: 'Checking, savings, money market, CDs.', add: 'Add an account', fields: [['name', 'Account', 'text', 'High-yield savings'], ['amount', 'Balance', 'money']] },
  { key: 'investments', title: 'Other investments', hint: 'Accounts not tracked in Folio: a 401(k) at work, crypto, an old brokerage.', add: 'Add an account', fields: [['name', 'Account', 'text', 'Work 401(k)'], ['amount', 'Value', 'money']] },
  { key: 'realEstate', title: 'Real estate', hint: 'Your home, a rental or land. Enter what it would sell for and what is left on the mortgage.', add: 'Add a property', fields: [['name', 'Property', 'text', 'Home'], ['value', 'Value', 'money'], ['mortgage', 'Mortgage left', 'money']] },
  { key: 'other', title: 'Other assets', hint: 'Cars, a business, valuables. Use what they would sell for today.', add: 'Add an asset', fields: [['name', 'Asset', 'text', 'Car'], ['amount', 'Value', 'money']] },
  { key: 'debts', title: 'Debts', hint: 'Credit cards, car and student loans, other loans. Mortgages go with the property above.', add: 'Add a debt', fields: [['name', 'Debt', 'text', 'Car loan'], ['amount', 'Balance', 'money']] }
];
// Series order is fixed (never re-ordered by size), validated colorblind-safe for stacked bars.
const NW_SERIES = [
  { key: 'cash', label: 'Cash', light: '#257de0', dark: '#338ced' },
  { key: 'investments', label: 'Investments', light: '#f47230', dark: '#e76624' },
  { key: 'realEstate', label: 'Real estate', light: '#00b894', dark: '#00a888' },
  { key: 'other', label: 'Other assets', light: '#f2a600', dark: '#d28e05' },
  { key: 'debts', label: 'Debts', light: '#ee7fac', dark: '#e24d8b' }
];
let nwView = { range: 0, table: false };
const nwId = () => `nw_${Math.random().toString(36).slice(2, 10)}`;
const money = (v) => { const n = Number(v); return Number.isFinite(n) && n > 0 ? n : 0; };
const monthKey = (d = TODAY_STR) => d.slice(0, 7);
const fmtMonth = (key, long = false) => new Date(`${key}-15T12:00:00Z`).toLocaleDateString('en-US', { month: long ? 'long' : 'short', year: 'numeric', timeZone: 'UTC' });
const fmtUSD0 = (v) => privacyOn() ? `$${MASK}` : (v < 0 ? '-' : '') + '$' + Math.round(Math.abs(v)).toLocaleString('en-US');

function netWorthState() {
  if (!state.netWorth || typeof state.netWorth !== 'object') state.netWorth = {};
  const nw = state.netWorth;
  NW_SECTIONS.forEach(sec => { if (!Array.isArray(nw[sec.key])) nw[sec.key] = []; });
  if (typeof nw.includePortfolio !== 'boolean') nw.includePortfolio = true;
  if (!nw.history || typeof nw.history !== 'object') nw.history = {};
  return nw;
}

// Market value of every open holding in every Folio account (not just the current account view).
function folioPortfolioValue() {
  const pData = computePortfolio(null, 'all');
  return pData.openHoldings.reduce((s, h) => s + (Number.isFinite(h.marketValue) ? h.marketValue : 0), 0);
}

function netWorthTotals(nw = netWorthState()) {
  const sum = (list, k) => list.reduce((s, r) => s + money(r[k]), 0);
  const folio = nw.includePortfolio ? folioPortfolioValue() : 0;
  const realEstate = sum(nw.realEstate, 'value');
  const mortgages = sum(nw.realEstate, 'mortgage');
  const t = {
    cash: sum(nw.cash, 'amount'),
    investments: folio + sum(nw.investments, 'amount'),
    realEstate,
    other: sum(nw.other, 'amount'),
    debts: mortgages + sum(nw.debts, 'amount')
  };
  t.assets = t.cash + t.investments + t.realEstate + t.other;
  t.net = t.assets - t.debts;
  return { ...t, folio, mortgages, equity: realEstate - mortgages };
}

// Keep this month's snapshot current; earlier months stay as they were recorded.
function recordNetWorthSnapshot(t) {
  const nw = netWorthState();
  if (!t.assets && !t.debts) return;
  const key = monthKey();
  const snap = { cash: t.cash, investments: t.investments, realEstate: t.realEstate, other: t.other, debts: t.debts };
  const prev = nw.history[key];
  if (prev && !prev.manual && NW_SERIES.every(s => Math.round(prev[s.key]) === Math.round(snap[s.key]))) return;
  nw.history[key] = snap;
  StorageEngine.save();
}

function netWorthPoints() {
  const nw = netWorthState();
  return Object.keys(nw.history).filter(k => /^\d{4}-\d{2}$/.test(k)).sort().map(k => {
    const h = nw.history[k];
    const p = { key: k, manual: Boolean(h.manual) };
    NW_SERIES.forEach(s => { p[s.key] = money(h[s.key]); });
    p.assets = p.cash + p.investments + p.realEstate + p.other;
    p.net = p.assets - p.debts;
    return p;
  });
}

// First visit: a short questionnaire fills the sections, then the full layout appears.
const nwIntro = { manual: false, running: false };
const nwIsEmpty = (nw) => NW_SECTIONS.every(sec => !nw[sec.key].length) && !Object.keys(nw.history).length;
function drawNetWorthIntro() {
  const host = document.getElementById('nw-intro');
  host.classList.remove('hidden');
  document.getElementById('nw-main').classList.add('hidden');
  if (nwIntro.running) return;
  nwIntro.running = true;
  const folio = folioPortfolioValue();
  const close = (apply, a) => {
    const nw = netWorthState();
    if (apply) {
      const add = (key, row) => { nw[key].push({ id: nwId(), ...row }); };
      // Re-answering replaces what the questions wrote; rows typed by hand stay.
      NW_SECTIONS.forEach(sec => { nw[sec.key] = nw[sec.key].filter(r => !r.fromIntro); });
      if (a.cash > 0) add('cash', { name: 'Cash & savings', amount: a.cash, fromIntro: true });
      if (a.invest > 0) add('investments', { name: 'Outside Folio', amount: a.invest, fromIntro: true });
      if (a.home === 'yes' && (a.homeValue > 0 || a.mortgage > 0)) add('realEstate', { name: 'Home', value: a.homeValue || 0, mortgage: a.mortgage || 0, fromIntro: true });
      if (a.other > 0) add('other', { name: 'Other assets', amount: a.other, fromIntro: true });
      if (a.debts > 0) add('debts', { name: 'Other debts', amount: a.debts, fromIntro: true });
      markLocalEdit();
    }
    state.settings = { ...state.settings, nwIntroDone: true };
    StorageEngine.save();
    Object.assign(nwIntro, { manual: false, running: false });
    host.classList.add('hidden'); host.innerHTML = '';
    document.getElementById('nw-main').classList.remove('hidden');
    renderNetWorth();
    if (apply) window.showToast('Here’s your net worth. Change any amount below; a snapshot is saved each month.');
  };
  window.stepFlow(host, {
    intro: 'A few quick questions', skipLabel: 'Skip, show me the full page', doneLabel: 'See my net worth',
    onSkip: () => close(false), onDone: (a) => close(true, a),
    steps: [
      { id: 'cash', type: 'money', q: 'How much do you have in cash and savings?', hint: 'Checking, savings, money market and CDs, all together. A round number is fine.' },
      { id: 'invest', type: 'money', q: 'Anything invested outside Folio?',
        hint: folio > 0 ? `Your Folio portfolio (${fmtUSD0(folio)}) is already counted. Add a 401(k) at work, crypto or an old account. Leave blank if none.` : 'A 401(k) at work, IRAs, crypto, an old brokerage account. Leave blank if none.' },
      { id: 'home', type: 'choice', q: 'Do you own a home or other property?', opts: [['yes', 'Yes', 'A home, a rental or land'], ['no', 'No', 'Skip the property questions']] },
      { id: 'homeValue', type: 'money', when: a => a.home === 'yes', q: 'About what would it sell for today?', hint: 'A recent estimate from a home-value site is fine. Add more properties later.' },
      { id: 'mortgage', type: 'money', when: a => a.home === 'yes', q: 'How much is left on the mortgage?', hint: 'Leave blank if it’s paid off.' },
      { id: 'other', type: 'money', q: 'Anything else worth a lot?', hint: 'Cars, a business, valuables. What they would sell for today. Leave blank if none.' },
      { id: 'debts', type: 'money', q: 'Any other debts?', hint: 'Credit cards, car loans, student loans. Leave blank if none.' }
    ]
  });
}
function renderNetWorth() {
  const nw0 = netWorthState();
  if (nwIntro.manual || (!state.settings.nwIntroDone && nwIsEmpty(nw0))) return drawNetWorthIntro();
  const nw = netWorthState();
  const t = netWorthTotals(nw);
  recordNetWorthSnapshot(t);
  renderNetWorthSummary(t);
  if (!document.getElementById('nw-sections').contains(document.activeElement)) renderNetWorthSections(t);
  renderNetWorthChart();
}

function renderNetWorthSummary(t = netWorthTotals()) {
  const pts = netWorthPoints();
  document.getElementById('nw-asof').textContent = `As of ${fmtShortDate(TODAY_STR)}`;
  const totalEl = document.getElementById('nw-total');
  totalEl.textContent = fmtUSD0(t.net);
  totalEl.classList.toggle('text-rose-600', t.net < 0);
  const prev = [...pts].reverse().find(p => p.key < monthKey());
  const ch = document.getElementById('nw-change');
  if (prev) {
    const diff = t.net - prev.net;
    const pct = prev.net !== 0 ? diff / Math.abs(prev.net) : null;
    ch.innerHTML = `<span class="${diff >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}">${diff >= 0 ? '▲' : '▼'} ${fmtUSD0(Math.abs(diff))}${pct != null ? ` (${(Math.abs(pct) * 100).toFixed(1)}%)` : ''}</span> since ${escapeHtml(fmtMonth(prev.key))}`;
  } else {
    ch.textContent = t.assets || t.debts ? 'First month recorded. Come back next month to see the change.' : 'Add what you own and owe below.';
  }
  document.getElementById('nw-assets').textContent = fmtUSD0(t.assets);
  document.getElementById('nw-assets-sub').textContent = t.folio ? `${fmtUSD0(t.folio)} from your Folio portfolio` : `${fmtUSD0(t.cash)} in cash`;
  document.getElementById('nw-debts').textContent = fmtUSD0(t.debts);
  document.getElementById('nw-debts-sub').textContent = t.assets > 0 ? `${(t.debts / t.assets * 100).toFixed(0)}% of what you own` : t.debts ? 'More than you own' : 'Nothing owed';
  document.getElementById('nw-equity').textContent = fmtUSD0(t.equity);
  document.getElementById('nw-equity-sub').textContent = t.realEstate ? `${(t.equity / t.realEstate * 100).toFixed(0)}% of ${fmtUSD0(t.realEstate)} paid off` : 'No property added';
}

function renderNetWorthSections(t) {
  const nw = netWorthState();
  const field = (sec, row, [k, label, type, ph]) => type === 'money'
    ? `<label class="block"><span class="sr-only">${escapeHtml(label)}</span><div class="relative"><span class="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400">$</span><input data-nw-sec="${sec.key}" data-nw-row="${escapeHtml(row.id)}" data-nw-field="${k}" type="number" min="0" step="any" inputmode="decimal" value="${money(row[k]) || ''}" placeholder="0" aria-label="${escapeHtml(label)}" class="w-full pl-6 pr-2 py-2 rounded-xl font-mono text-right bg-slate-50 dark:bg-folio-darkSurface border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white" /></div></label>`
    : `<label class="block"><span class="sr-only">${escapeHtml(label)}</span><input data-nw-sec="${sec.key}" data-nw-row="${escapeHtml(row.id)}" data-nw-field="${k}" maxlength="60" value="${escapeHtml(row[k] || '')}" placeholder="${escapeHtml(ph || '')}" aria-label="${escapeHtml(label)}" class="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-folio-darkSurface border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white" /></label>`;
  const sectionTotal = (sec) => sec.key === 'realEstate' ? t.equity : sec.key === 'debts' ? t.debts - t.mortgages : t[sec.key];
  const colsFor = (sec) => sec.fields.length === 3 ? 'grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_minmax(0,1fr)_28px]' : 'grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)_28px]';
  const color = (key) => { const s = NW_SERIES.find(x => x.key === key); return s ? (isDarkTheme() ? s.dark : s.light) : '#94a3b8'; };
  document.getElementById('nw-sections').innerHTML = NW_SECTIONS.map(sec => {
    const rows = nw[sec.key];
    const folioRow = sec.key === 'investments' ? `
      <div class="flex items-center justify-between gap-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-white/5 px-3 py-2.5">
        <label class="flex items-center gap-2 min-w-0 cursor-pointer"><input id="nw-include-folio" type="checkbox" ${nw.includePortfolio ? 'checked' : ''} class="rounded accent-slate-900 dark:accent-slate-300" /><span class="truncate"><span class="font-semibold text-slate-800 dark:text-slate-100">Folio portfolio</span> <span class="fx-muted">· all accounts, live prices</span></span></label>
        <span class="font-mono font-semibold text-slate-900 dark:text-white">${fmtUSD0(nw.includePortfolio ? t.folio : folioPortfolioValue())}</span>
      </div>` : '';
    const equityNote = (row) => sec.key === 'realEstate' ? `<div class="col-span-full -mt-1 text-[11px] fx-muted text-right" data-nw-equity="${escapeHtml(row.id)}">${equityText(row)}</div>` : '';
    return `<div class="fx-card p-5 space-y-3 text-xs" data-nw-card="${sec.key}">
      <div class="flex items-start justify-between gap-3">
        <div><h3 class="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2"><span class="w-2.5 h-2.5 rounded-sm" style="background:${color(sec.key === 'realEstate' ? 'realEstate' : sec.key)}"></span>${escapeHtml(sec.title)}</h3><p class="fx-muted mt-0.5">${escapeHtml(sec.hint)}</p></div>
        <div class="text-right shrink-0"><div class="font-mono font-bold text-base text-slate-900 dark:text-white" data-nw-total="${sec.key}">${fmtUSD0(sectionTotal(sec))}</div>${sec.key === 'realEstate' ? '<div class="fx-muted">equity</div>' : sec.key === 'debts' && t.mortgages ? `<div class="fx-muted" data-nw-mortgage-note>+ ${fmtUSD0(t.mortgages)} mortgage</div>` : ''}</div>
      </div>
      ${folioRow}
      ${rows.length ? `<div class="grid ${colsFor(sec)} gap-2 items-center text-[11px] fx-muted px-0.5">${sec.fields.map(f => `<span class="${f[2] === 'money' ? 'text-right' : ''}">${escapeHtml(f[1])}</span>`).join('')}<span></span></div>` : ''}
      ${rows.map(row => `<div class="grid ${colsFor(sec)} gap-2 items-center">${sec.fields.map(f => field(sec, row, f)).join('')}<button type="button" data-nw-del="${sec.key}" data-nw-row="${escapeHtml(row.id)}" class="h-8 w-7 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-500/10" aria-label="Remove ${escapeHtml(row.name || 'row')}">✕</button>${equityNote(row)}</div>`).join('')}
      <button type="button" data-nw-add="${sec.key}" class="fx-chip">+ ${escapeHtml(sec.add)}</button>
    </div>`;
  }).join('');
}

const equityText = (row) => money(row.value) || money(row.mortgage) ? `Equity ${fmtUSD0(money(row.value) - money(row.mortgage))}` : '';
// Typing updates totals and the chart without rebuilding the inputs (so focus stays put).
let nwSaveTimer = 0;
function onNetWorthInput(el) {
  const nw = netWorthState();
  const row = nw[el.dataset.nwSec]?.find(r => r.id === el.dataset.nwRow);
  if (!row) return;
  row[el.dataset.nwField] = el.type === 'number' ? (el.value === '' ? '' : Math.max(0, Number(el.value) || 0)) : el.value.slice(0, 60);
  markLocalEdit();
  const t = netWorthTotals(nw);
  clearTimeout(nwSaveTimer);
  nwSaveTimer = setTimeout(() => { recordNetWorthSnapshot(t); StorageEngine.save(); renderNetWorthChart(); }, 400);
  renderNetWorthSummary(t);
  const mNote = document.querySelector('[data-nw-mortgage-note]');
  if (mNote) mNote.textContent = `+ ${fmtUSD0(t.mortgages)} mortgage`;
  const eq = document.querySelector(`[data-nw-equity="${CSS.escape(row.id)}"]`);
  if (eq) eq.textContent = equityText(row);
  NW_SECTIONS.forEach(sec => {
    const el2 = document.querySelector(`[data-nw-total="${sec.key}"]`);
    if (el2) el2.textContent = fmtUSD0(sec.key === 'realEstate' ? t.equity : sec.key === 'debts' ? t.debts - t.mortgages : t[sec.key]);
  });
}

function renderNetWorthChart() {
  const container = document.getElementById('nw-chart');
  const tableEl = document.getElementById('nw-table');
  const dark = isDarkTheme();
  const all = netWorthPoints();
  const pts = nwView.range ? all.slice(-nwView.range) : all;
  document.querySelectorAll('[data-nw-range]').forEach(b => b.setAttribute('aria-pressed', String(Number(b.dataset.nwRange) === nwView.range)));
  document.getElementById('btn-nw-table').setAttribute('aria-pressed', String(nwView.table));
  const ink = dark ? '#e2e8f0' : '#0f172a';
  const col = (s) => dark ? s.dark : s.light;
  document.getElementById('nw-legend').innerHTML = NW_SERIES.map(s => `<span class="inline-flex items-center gap-1.5"><span class="w-2.5 h-2.5 rounded-sm" style="background:${col(s)}"></span>${escapeHtml(s.label)}</span>`).join('')
    + `<span class="inline-flex items-center gap-1.5"><svg width="16" height="8" aria-hidden="true"><line x1="0" y1="4" x2="16" y2="4" stroke="${ink}" stroke-width="2"/><circle cx="8" cy="4" r="3" fill="${ink}"/></svg>Net worth</span>`;

  // Table view: every recorded month, newest first; past months you added can be removed.
  tableEl.classList.toggle('hidden', !nwView.table);
  container.classList.toggle('hidden', nwView.table);
  if (nwView.table) {
    tableEl.innerHTML = !all.length ? '<p class="py-6 text-center text-xs fx-muted">No months recorded yet.</p>' : `<table class="w-full min-w-[640px] text-xs"><thead><tr class="text-left fx-muted text-[11px]"><th scope="col" class="pb-2 font-medium">Month</th>${NW_SERIES.map(s => `<th scope="col" class="pb-2 font-medium text-right">${escapeHtml(s.label)}</th>`).join('')}<th scope="col" class="pb-2 font-medium text-right">Net worth</th><th></th></tr></thead><tbody>
      ${[...all].reverse().map(p => `<tr class="border-t border-slate-100 dark:border-slate-800/80"><td class="py-2 pr-3 text-slate-800 dark:text-slate-100 whitespace-nowrap">${escapeHtml(fmtMonth(p.key))}${p.manual ? ' <span class="fx-muted">· added</span>' : ''}</td>${NW_SERIES.map(s => `<td class="py-2 pr-3 font-mono text-right">${s.key === 'debts' && p.debts ? '-' : ''}${fmtUSD0(p[s.key])}</td>`).join('')}<td class="py-2 pr-3 font-mono text-right font-semibold text-slate-900 dark:text-white">${fmtUSD0(p.net)}</td><td class="py-2 text-right">${p.key !== monthKey() ? `<button type="button" data-nw-del-month="${p.key}" class="text-slate-400 hover:text-rose-600" aria-label="Remove ${escapeHtml(fmtMonth(p.key))}">✕</button>` : ''}</td></tr>`).join('')}</tbody></table>`;
    return;
  }

  container.innerHTML = '';
  if (!pts.length) {
    container.innerHTML = '<div class="h-full flex items-center justify-center text-xs fx-muted text-center px-6">Your chart starts once you add something you own or owe below. Have older statements? Use “Add a past month”.</div>';
    return;
  }
  const width = container.clientWidth || 640, height = container.clientHeight || 300;
  const m = { t: 12, r: 8, b: 24, l: 56 };
  const x = d3.scaleBand().domain(pts.map(p => p.key)).range([m.l, width - m.r]).paddingInner(pts.length > 24 ? 0.2 : 0.35).paddingOuter(0.1);
  const bw = Math.min(x.bandwidth(), 56), off = (x.bandwidth() - bw) / 2;
  const maxUp = d3.max(pts, p => Math.max(p.assets, p.net)) || 1;
  const maxDown = d3.max(pts, p => Math.max(p.debts, -p.net)) || 0;
  const y = d3.scaleLinear().domain([-maxDown, maxUp]).nice(5).range([height - m.b, m.t]);
  const svg = d3.select(container).append('svg').attr('width', width).attr('height', height).attr('class', 'block')
    .attr('role', 'img').attr('aria-label', `Net worth by month: ${fmtUSD0(pts[pts.length - 1].net)} in ${fmtMonth(pts[pts.length - 1].key, true)}`);
  const grid = dark ? '#1e293b' : '#eef2f6', axisInk = dark ? '#64748b' : '#94a3b8';
  svg.append('g').selectAll('line').data(y.ticks(5)).enter().append('line')
    .attr('x1', m.l).attr('x2', width - m.r).attr('y1', d => y(d)).attr('y2', d => y(d)).attr('stroke', d => d === 0 ? (dark ? '#475569' : '#cbd5e1') : grid);
  const short = (v) => { if (privacyOn()) return '•••'; const a = Math.abs(v); const s = a >= 1e6 ? `${+(a / 1e6).toFixed(a >= 1e7 ? 0 : 1)}M` : a >= 1e3 ? `${Math.round(a / 1e3)}K` : `${Math.round(a)}`; return `${v < 0 ? '-' : ''}$${s}`; };
  svg.append('g').selectAll('text').data(y.ticks(5)).enter().append('text')
    .attr('x', m.l - 8).attr('y', d => y(d)).attr('dy', '0.32em').attr('text-anchor', 'end').attr('font-size', 10).attr('fill', axisInk).text(short);
  const n = pts.length, k = Math.min(n, width < 480 ? 4 : 8);
  const ticks = [...new Set(d3.range(k).map(i => Math.round(i * (n - 1) / Math.max(1, k - 1))))];
  svg.append('g').selectAll('text').data(ticks).enter().append('text')
    .attr('x', i => x(pts[i].key) + x.bandwidth() / 2).attr('y', height - 6).attr('text-anchor', 'middle').attr('font-size', 10).attr('fill', axisInk).text(i => fmtMonth(pts[i].key));

  // Stacked columns: assets up from zero in fixed order, debts down. 2px surface gaps between segments;
  // only the outer end of each column is rounded.
  const surface = dark ? '#0f1621' : '#ffffff';
  const gap = 2, r = Math.min(4, bw / 2);
  const segs = [];
  pts.forEach(p => {
    let base = 0;
    const ups = NW_SERIES.filter(s => s.key !== 'debts' && p[s.key] > 0);
    ups.forEach((s, i) => { segs.push({ p, s, y0: base, y1: base + p[s.key], top: i === ups.length - 1 }); base += p[s.key]; });
    if (p.debts > 0) segs.push({ p, s: NW_SERIES[4], y0: 0, y1: -p.debts, top: true });
  });
  const seg = (d) => {
    const x0 = x(d.p.key) + off, x1 = x0 + bw;
    const a = y(d.y0), b = y(d.y1);
    const up = b < a;
    let top = Math.min(a, b), bot = Math.max(a, b);
    if (d.y0 !== 0) { if (up) bot -= gap / 2; else top += gap / 2; }
    if (!d.top) { if (up) top += gap / 2; else bot -= gap / 2; }
    const h = bot - top;
    if (h <= 0.5) return '';
    const rr = d.top ? Math.min(r, h) : 0;
    return up
      ? `M${x0},${bot}V${top + rr}Q${x0},${top} ${x0 + rr},${top}H${x1 - rr}Q${x1},${top} ${x1},${top + rr}V${bot}Z`
      : `M${x0},${top}V${bot - rr}Q${x0},${bot} ${x0 + rr},${bot}H${x1 - rr}Q${x1},${bot} ${x1},${bot - rr}V${top}Z`;
  };
  svg.append('g').selectAll('path').data(segs).enter().append('path').attr('d', seg).attr('fill', d => col(d.s));

  // Net worth line with markers ringed in the surface color so they read over the bars.
  const cx = (p) => x(p.key) + x.bandwidth() / 2;
  if (n > 1) svg.append('path').datum(pts).attr('fill', 'none').attr('stroke', ink).attr('stroke-width', 2).attr('stroke-linejoin', 'round').attr('stroke-linecap', 'round')
    .attr('d', d3.line().x(cx).y(p => y(p.net)));
  svg.append('g').selectAll('circle').data(pts).enter().append('circle').attr('cx', cx).attr('cy', p => y(p.net)).attr('r', n > 36 ? 2.5 : 4)
    .attr('fill', ink).attr('stroke', surface).attr('stroke-width', 2);
  // Label the latest net worth directly.
  const last = pts[n - 1];
  const lbl = svg.append('text').attr('x', Math.min(cx(last), width - m.r - 2)).attr('y', y(last.net) - 10).attr('text-anchor', cx(last) > width - 70 ? 'end' : 'middle')
    .attr('font-size', 11).attr('font-weight', 700).attr('fill', ink).text(short(last.net));
  lbl.attr('paint-order', 'stroke').attr('stroke', surface).attr('stroke-width', 3);

  const tip = d3.select(container).append('div').attr('class', 'folio-chart-tip').style('opacity', 0);
  const hover = svg.append('line').attr('y1', m.t).attr('y2', height - m.b).attr('stroke', axisInk).attr('stroke-dasharray', '3 3').style('opacity', 0);
  svg.append('g').selectAll('rect').data(pts).enter().append('rect')
    .attr('x', p => x(p.key) - x.step() * x.paddingInner() / 2).attr('width', x.step()).attr('y', m.t).attr('height', height - m.t - m.b).attr('fill', 'transparent')
    .on('mousemove', (event, p) => {
      const [mx, my] = d3.pointer(event, container);
      hover.attr('x1', cx(p)).attr('x2', cx(p)).style('opacity', 1);
      const row = (s) => `<div class="flex justify-between gap-4"><span class="inline-flex items-center gap-1.5"><span class="w-2 h-2 rounded-sm" style="background:${col(s)}"></span>${escapeHtml(s.label)}</span><span class="font-mono">${s.key === 'debts' && p.debts ? '-' : ''}${fmtUSD0(p[s.key])}</span></div>`;
      tip.style('opacity', 1).style('left', `${mx > width - 210 ? mx - 200 : mx + 14}px`).style('top', `${Math.max(0, Math.min(my - 60, height - 170))}px`)
        .html(`<div class="font-semibold mb-1">${escapeHtml(fmtMonth(p.key, true))}${p.manual ? ' <span class="opacity-60 font-normal">· added by you</span>' : ''}</div>${NW_SERIES.map(row).join('')}<div class="flex justify-between gap-4 border-t border-white/20 mt-1 pt-1 font-semibold"><span>Net worth</span><span class="font-mono">${fmtUSD0(p.net)}</span></div>`);
    })
    .on('mouseleave', () => { tip.style('opacity', 0); hover.style('opacity', 0); });
}

function bindNetWorth() {
  document.getElementById('btn-nw-intro').addEventListener('click', () => { nwIntro.manual = true; nwIntro.running = false; renderNetWorth(); document.getElementById('panel-net-worth').scrollIntoView({ block: 'start', behavior: 'smooth' }); });
  setLocalSaveChips('idle');
  const sections = document.getElementById('nw-sections');
  sections.addEventListener('input', (e) => {
    if (e.target.id === 'nw-include-folio') return;
    if (e.target.dataset.nwField) onNetWorthInput(e.target);
  });
  sections.addEventListener('change', (e) => {
    if (e.target.id === 'nw-include-folio') { netWorthState().includePortfolio = e.target.checked; markLocalEdit(); StorageEngine.save(); renderNetWorth(); }
  });
  sections.addEventListener('click', (e) => {
    const add = e.target.closest('[data-nw-add]')?.dataset.nwAdd;
    const del = e.target.closest('[data-nw-del]');
    const nw = netWorthState();
    if (add) {
      nw[add].push({ id: nwId() });
      markLocalEdit(); StorageEngine.save();
      renderNetWorthSections(netWorthTotals());
      const inputs = document.querySelectorAll(`[data-nw-sec="${add}"][data-nw-field="name"]`);
      inputs[inputs.length - 1]?.focus();
    } else if (del) {
      nw[del.dataset.nwDel] = nw[del.dataset.nwDel].filter(r => r.id !== del.dataset.nwRow);
      markLocalEdit(); StorageEngine.save();
      renderNetWorth();
    }
  });
  document.querySelectorAll('[data-nw-range]').forEach(b => b.addEventListener('click', () => { nwView.range = Number(b.dataset.nwRange); renderNetWorthChart(); }));
  document.getElementById('btn-nw-table').addEventListener('click', () => { nwView.table = !nwView.table; renderNetWorthChart(); });
  document.getElementById('nw-table').addEventListener('click', (e) => {
    const key = e.target.closest('[data-nw-del-month]')?.dataset.nwDelMonth;
    if (!key) return;
    delete netWorthState().history[key];
    markLocalEdit(); StorageEngine.save();
    renderNetWorthSummary(); renderNetWorthChart();
  });
  const form = document.getElementById('nw-backfill');
  document.getElementById('btn-nw-backfill').addEventListener('click', () => {
    form.classList.toggle('hidden');
    const month = document.getElementById('nwb-month');
    const d = new Date(`${TODAY_STR}T12:00:00Z`); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() - 1);
    month.max = d.toISOString().slice(0, 7);
    if (!month.value) month.value = month.max;
    if (!form.classList.contains('hidden')) month.focus();
  });
  document.getElementById('nwb-cancel').addEventListener('click', () => { form.classList.add('hidden'); document.getElementById('nwb-msg').textContent = ''; });
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const key = document.getElementById('nwb-month').value;
    const msg = document.getElementById('nwb-msg');
    if (!/^\d{4}-\d{2}$/.test(key) || key >= monthKey()) { msg.textContent = 'Pick a month before this one.'; return; }
    const snap = { manual: true };
    NW_SERIES.forEach(s => { snap[s.key] = money(document.getElementById(`nwb-${s.key}`).value); });
    if (!NW_SERIES.some(s => snap[s.key])) { msg.textContent = 'Enter at least one amount.'; return; }
    netWorthState().history[key] = snap;
    markLocalEdit(); StorageEngine.save();
    msg.textContent = '';
    NW_SERIES.forEach(s => { document.getElementById(`nwb-${s.key}`).value = ''; });
    form.classList.add('hidden');
    window.showToast(`Added ${fmtMonth(key, true)}.`);
    renderNetWorthSummary(); renderNetWorthChart();
  });
}
