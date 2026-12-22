// =========================================================================
// CONGRESS & INSIDERS: trades from official filings, signals, watch list and trade alerts.
// A scheduled job (scripts/ci-ingest) loads SEC Form 4 and House/Senate PTR filings into Supabase;
// everything here reads those tables. Browsing is free; alerts and phone notifications are Pro.
// =========================================================================
window.folioCI = (() => {
  const PAGE = 50;
  const CI = {
    days: 90, sigFilter: 'all', signals: null, sigKey: '', hold: null, holdKey: '', status: null, statusAt: 0, setupMissing: false,
    detail: null,
    ins: { type: 'P', ticker: '', min: 0, sort: 'filed', csuite: false, mine: false, noplan: false, rows: [], done: false, loading: false, key: '' },
    con: { type: 'all', chamber: 'all', ticker: '', party: '', mine: false, member: null, rows: [], done: false, loading: false, key: '' },
    traders: null, members: null, watch: null, watchUser: null, alerts: [], alertsUser: null, alertsAt: 0
  };
  const $ = (id) => document.getElementById(id);
  const esc = escapeHtml;
  const missing = (err) => /does not exist|Could not find|schema cache|PGRST20[25]|42P01|42883/i.test(`${err?.message || ''} ${err?.code || ''}`);
  const fail = (err, where) => { if (missing(err)) CI.setupMissing = true; else console.warn(`Congress & Insiders: ${where}`, err?.message || err); };
  const userId = () => accountPlan.user?.id || null;
  const pro = () => isPro();
  const myTickers = () => [...new Set(computePortfolio().selectedOpen.map(h => h.ticker.toUpperCase()))];
  const cleanTicker = (s) => String(s || '').toUpperCase().replace(/[^A-Z0-9.\-]/g, '').slice(0, 12);
  const money = (v) => { const n = Math.abs(Number(v) || 0); const s = n >= 1e9 ? `$${(n / 1e9).toFixed(1)}B` : n >= 1e6 ? `$${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `$${(n / 1e3).toFixed(0)}K` : `$${n.toFixed(0)}`; return (v < 0 ? '-' : '') + s; };
  const shortDate = (d) => { if (!d) return '—'; const t = new Date(String(d).length === 10 ? `${d}T12:00:00` : d); return Number.isNaN(t.getTime()) ? '—' : t.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: t.getFullYear() === new Date().getFullYear() ? undefined : 'numeric' }); };
  const daysBetween = (a, b) => (a && b) ? Math.round((new Date(`${String(b).slice(0, 10)}T12:00:00`) - new Date(`${String(a).slice(0, 10)}T12:00:00`)) / 864e5) : null;
  const partyTag = (p) => { const k = (p || '')[0]; if (!k) return ''; const c = k === 'D' ? 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200' : k === 'R' ? 'bg-rose-500/15 text-rose-700 dark:text-rose-300' : 'bg-slate-500/15 text-slate-600 dark:text-slate-300'; return `<span class="px-1.5 py-0.5 rounded text-[11px] font-bold ${c}" title="${esc(p)}">${esc(k)}</span>`; };
  const sideTag = (buy, label) => `<span class="px-1.5 py-0.5 rounded text-[11px] font-semibold ${buy ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300' : 'bg-rose-500/15 text-rose-700 dark:text-rose-300'}">${esc(label)}</span>`;
  const CODE = { P: 'Buy', S: 'Sell', A: 'Award', M: 'Option exercise', F: 'Tax withholding', G: 'Gift', C: 'Conversion', X: 'Option exercise', D: 'Sold to company', J: 'Other', W: 'Inheritance' };
  const CON_TYPE = { purchase: 'Buy', sale: 'Sell', sale_partial: 'Partial sell', exchange: 'Exchange' };
  const OWNER = { self: '', spouse: 'Spouse', joint: 'Joint', child: 'Child' };
  const tickerBtn = (t, sub = '') => t ? `<button type="button" data-ci-sym="${esc(t)}" class="text-left hover:opacity-80"><span class="block font-bold text-slate-900 dark:text-white">${esc(t)}</span>${sub ? `<span class="block fx-muted truncate max-w-[180px]">${esc(sub)}</span>` : ''}</button>` : `<span class="fx-muted">${esc(sub || '—')}</span>`;
  const emptyRow = (cols, msg) => `<tr><td colspan="${cols}" class="py-8 text-center fx-muted">${msg}</td></tr>`;
  const setupMsg = 'Congress &amp; insider data isn\'t connected yet. Once the database update and the scheduled filing job are set up, trades appear here within the hour.';

  // ---- Activity score: transparent, additive, capped. Positive = buying pressure. ----
  function score(r) {
    const f = [];
    const add = (pts, label, good) => { if (pts) f.push({ pts: Math.round(pts), label, good }); };
    add(Math.min(36, r.insider_buyers * 12), `${r.insider_buyers} insider buyer${r.insider_buyers === 1 ? '' : 's'}`, true);
    if (r.insider_cluster) add(20, 'Cluster buy (3+ insiders in 30 days)', true);
    add(Math.min(20, r.insider_csuite_buys * 10), `${r.insider_csuite_buys} C-suite purchase${r.insider_csuite_buys === 1 ? '' : 's'}`, true);
    if (r.insider_buy_value >= 1e5) add(Math.min(15, Math.log10(r.insider_buy_value / 1e4) * 5), `${money(r.insider_buy_value)} bought by insiders`, true);
    add(Math.min(24, r.congress_buyers * 8), `${r.congress_buyers} member${r.congress_buyers === 1 ? '' : 's'} of Congress bought`, true);
    if (r.congress_bipartisan) add(8, 'Bought by both parties', true);
    const discretionary = Math.max(0, r.insider_sells - r.insider_planned_sells);
    const sellShare = r.insider_sells ? discretionary / r.insider_sells : 0;
    add(-Math.min(24, r.insider_sellers * 6 * sellShare), `${r.insider_sellers} insider seller${r.insider_sellers === 1 ? '' : 's'}${r.insider_planned_sells ? ` (${r.insider_planned_sells} pre-planned)` : ''}`, false);
    add(-Math.min(15, r.congress_sellers * 5), `${r.congress_sellers} member${r.congress_sellers === 1 ? '' : 's'} of Congress sold`, false);
    const total = Math.max(-100, Math.min(100, f.reduce((s, x) => s + x.pts, 0)));
    return { total, factors: f.filter(x => x.pts !== 0) };
  }
  const scoreLabel = (t) => t >= 40 ? ['Strong buying', 'fx-up'] : t >= 15 ? ['Buying', 'fx-up'] : t <= -30 ? ['Heavy selling', 'fx-down'] : t <= -10 ? ['Selling', 'fx-down'] : ['Mixed', 'fx-muted'];
  const scoreCell = (s) => { const [label, cls] = scoreLabel(s.total); const w = Math.abs(s.total) / 2; return `<div class="flex items-center gap-2 min-w-[120px]"><span class="font-mono font-bold ${cls} w-9 text-right">${s.total > 0 ? '+' : ''}${s.total}</span><div class="relative w-14 h-1.5 rounded-full bg-slate-100 dark:bg-slate-800"><div class="absolute top-0 h-full rounded-full ${s.total >= 0 ? 'bg-emerald-500 left-1/2' : 'bg-rose-500 right-1/2'}" style="width:${w}%"></div></div><span class="text-[11px] ${cls}">${label}</span></div>`; };
  const factorChips = (s) => s.factors.map(x => `<span class="inline-block mr-1 mb-1 px-1.5 py-0.5 rounded text-[11px] ${x.good ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300' : 'bg-rose-500/10 text-rose-700 dark:text-rose-300'}">${esc(x.label)} <b>${x.pts > 0 ? '+' : ''}${x.pts}</b></span>`).join('');

  // ---- Data ----
  async function loadStatus() {
    if (!supabaseClient || Date.now() - CI.statusAt < 120_000) return;
    CI.statusAt = Date.now();
    const { data, error } = await supabaseClient.rpc('ci_data_status');
    if (error) return fail(error, 'status');
    CI.status = data || [];
    drawStatus();
  }
  function drawStatus() {
    const el = $('ci-status'); if (!el) return;
    if (CI.setupMissing) { el.innerHTML = `<span class="text-amber-600 dark:text-amber-300">${setupMsg}</span>`; return; }
    const by = Object.fromEntries((CI.status || []).map(s => [s.source, s]));
    const part = (k, name) => by[k]?.last_ok ? `${name} checked ${timeAgo(by[k].last_ok)}` : `${name} not loaded yet`;
    el.textContent = `${part('sec', 'SEC filings')} · ${part('house', 'House')} · ${part('senate', 'Senate')}. Not investment advice.`;
  }
  const timeAgo = (iso) => { const m = Math.round((Date.now() - new Date(iso)) / 60000); return m < 2 ? 'just now' : m < 60 ? `${m} min ago` : m < 48 * 60 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} days ago`; };

  async function loadSignals() {
    if (!supabaseClient) return;
    const key = String(CI.days);
    if (CI.sigKey !== key) {
      CI.sigKey = key; CI.signals = null; drawSignals();
      const { data, error } = await supabaseClient.rpc('ci_signals', { p_tickers: null, p_days: CI.days });
      if (CI.sigKey !== key) return;
      if (error) { fail(error, 'signals'); CI.signals = []; } else CI.signals = (data || []).map(r => ({ ...r, s: score(r) }));
      drawSignals(); drawKpis(); drawStatus();
    }
    const mine = myTickers();
    const hk = `${CI.days}|${mine.join(',')}`;
    if (CI.holdKey !== hk) {
      CI.holdKey = hk; CI.hold = null; drawHoldings();
      if (!mine.length) { CI.hold = []; return drawHoldings(); }
      const { data, error } = await supabaseClient.rpc('ci_signals', { p_tickers: mine, p_days: CI.days });
      if (CI.holdKey !== hk) return;
      if (error) { fail(error, 'holdings'); CI.hold = []; } else CI.hold = (data || []).map(r => ({ ...r, s: score(r) }));
      drawHoldings(); drawKpis();
    }
  }

  function drawKpis() {
    const el = $('ci-kpis'); if (!el) return;
    const rows = CI.signals || [];
    const sum = (k) => rows.reduce((s, r) => s + (Number(r[k]) || 0), 0);
    const card = (label, value, sub, cls = 'text-slate-900 dark:text-white') => `<div class="fx-card p-4"><div class="text-[11px] fx-muted">${label}</div><div class="text-xl font-bold font-mono mt-1 ${cls}">${value}</div><div class="text-[11px] fx-muted mt-0.5">${sub}</div></div>`;
    const clusters = rows.filter(r => r.insider_cluster).length;
    const held = (CI.hold || []).filter(r => r.insider_buys + r.insider_sells + r.congress_buys + r.congress_sells > 0);
    el.innerHTML = CI.signals === null ? '' :
      card('Insider buying', money(sum('insider_buy_value')), `${fmtCount(sum('insider_buys'))} open-market buys, top stocks, ${CI.days} days`, 'fx-up') +
      card('Cluster buys', String(clusters), '3+ insiders buying the same stock', clusters ? 'fx-up' : undefined) +
      card('Congress trades', fmtCount(sum('congress_buys') + sum('congress_sells')), `${fmtCount(sum('congress_buys'))} buys · ${fmtCount(sum('congress_sells'))} sells in top stocks`) +
      card('Your holdings with activity', `${held.length}`, myTickers().length ? `of ${myTickers().length} stocks you own` : 'Add holdings to see overlap');
  }

  function sigRow(r, compact = false) {
    const ins = r.insider_buys + r.insider_sells ? `<div class="font-mono"><span class="fx-up">${r.insider_buys} buy${r.insider_buys === 1 ? '' : 's'}</span> · <span class="fx-down">${r.insider_sells} sell${r.insider_sells === 1 ? '' : 's'}</span></div><div class="fx-muted text-[11px]">${r.insider_buy_value ? `${money(r.insider_buy_value)} bought` : ''}${r.insider_buy_value && r.insider_sell_value ? ' · ' : ''}${r.insider_sell_value ? `${money(r.insider_sell_value)} sold` : ''}</div>` : '<span class="fx-muted">—</span>';
    const con = r.congress_buys + r.congress_sells ? `<div class="font-mono"><span class="fx-up">${r.congress_buys} buy${r.congress_buys === 1 ? '' : 's'}</span> · <span class="fx-down">${r.congress_sells} sell${r.congress_sells === 1 ? '' : 's'}</span></div><div class="fx-muted text-[11px]">${r.congress_buyers + r.congress_sellers} member${r.congress_buyers + r.congress_sellers === 1 ? '' : 's'}</div>` : '<span class="fx-muted">—</span>';
    return `<tr class="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 align-top"><td class="py-2.5 pr-3">${tickerBtn(r.ticker, r.company)}</td><td class="py-2.5 px-3">${scoreCell(r.s)}</td><td class="py-2.5 px-3">${ins}</td><td class="py-2.5 px-3">${con}</td><td class="py-2.5 px-3 ${compact ? 'max-w-[260px]' : 'max-w-[360px]'}">${factorChips(r.s) || '<span class="fx-muted">No strong factors</span>'}</td><td class="py-2.5 pl-3 text-right whitespace-nowrap fx-muted">${shortDate(r.last_activity)}</td></tr>`;
  }

  function drawSignals() {
    const body = $('ci-sig-body'); if (!body) return;
    if (CI.setupMissing) { body.innerHTML = emptyRow(6, setupMsg); return; }
    if (CI.signals === null) { body.innerHTML = emptyRow(6, 'Loading filings…'); return; }
    const f = CI.sigFilter;
    const rows = CI.signals.filter(r => f === 'all' || (f === 'buying' && r.s.total > 0) || (f === 'selling' && r.s.total < 0) || (f === 'cluster' && r.insider_cluster) || (f === 'congress' && r.congress_buys + r.congress_sells > 0))
      .sort((a, b) => f === 'selling' ? a.s.total - b.s.total : Math.abs(b.s.total) - Math.abs(a.s.total) || String(b.last_activity).localeCompare(String(a.last_activity)));
    body.innerHTML = rows.slice(0, 40).map(r => sigRow(r)).join('') || emptyRow(6, 'No trades in this window yet.');
  }

  // Holdings are watched for alerts automatically (on unless turned off). Rows added this way carry
  // AUTO_LABEL, so selling a stock removes only what Folio added, never what the person added.
  const AUTO_LABEL = 'From my portfolio';
  const autoWatchOn = () => state.settings.autoWatchHoldings !== false;
  const holdingTickers = () => window.isExamplePortfolio() ? null
    : [...new Set(computePortfolio(null, 'all').openHoldings.map(h => cleanTicker(h.ticker)).filter(Boolean))];
  function autoWatchHtml() {
    if (!userId()) return '<button type="button" class="fx-chip" data-ci-watch-holdings>Get alerts for my holdings</button>';
    const n = (CI.watch || []).filter(w => w.kind === 'ticker' && w.label === AUTO_LABEL).length;
    return `<label class="flex items-center gap-2 cursor-pointer" title="Adds the stocks you own to your watch list and keeps it in step as you buy and sell.">
      <span class="text-right"><span class="block font-semibold text-slate-700 dark:text-slate-200">Alert me about my holdings</span><span class="block fx-muted">${autoWatchOn() ? (pro() ? 'On · kept in step as you trade' : 'On · alerts need Pro') : 'Off'}</span></span>
      <input type="checkbox" class="fx-switch" data-ci-autowatch ${autoWatchOn() ? 'checked' : ''} aria-label="Alert me about trades in my holdings${n ? ` (${n} stocks)` : ''}" /></label>`;
  }
  async function syncAutoWatch() {
    if (CI.autoSyncing || !userId() || !CI.watch || CI.setupMissing || !supabaseClient) return;
    const held = holdingTickers();
    if (!held) return; // example portfolios don't change your alerts
    const auto = CI.watch.filter(w => w.kind === 'ticker' && w.label === AUTO_LABEL);
    const watched = new Set(CI.watch.filter(w => w.kind === 'ticker').map(w => w.key));
    const add = autoWatchOn() ? held.filter(t => !watched.has(t)).slice(0, Math.max(0, 200 - CI.watch.length)) : [];
    // An empty portfolio is often one still loading, so only "off" clears everything.
    const drop = !autoWatchOn() ? auto.map(w => w.key) : held.length ? auto.filter(w => !held.includes(w.key)).map(w => w.key) : [];
    const sig = `${userId()}|${autoWatchOn()}|${add.join(',')}|${drop.join(',')}`;
    if ((!add.length && !drop.length) || CI.autoSig === sig) return;
    CI.autoSig = sig; CI.autoSyncing = true;
    try {
      if (add.length) {
        const { error } = await supabaseClient.from('ci_watch').insert(add.map(key => ({ user_id: userId(), kind: 'ticker', key, label: AUTO_LABEL })));
        if (error) fail(error, 'auto watch');
      }
      if (drop.length) {
        const { error } = await supabaseClient.from('ci_watch').delete().eq('user_id', userId()).eq('kind', 'ticker').eq('label', AUTO_LABEL).in('key', drop);
        if (error) fail(error, 'auto watch');
      }
    } finally { CI.autoSyncing = false; }
    await loadWatch(true);
  }
  async function setAutoWatch(on) {
    state.settings = { ...state.settings, autoWatchHoldings: on };
    StorageEngine.save();
    CI.autoSig = '';
    if (!CI.watch) await loadWatch(true); else await syncAutoWatch();
    drawHoldings();
    window.showToast(on ? `Watching your holdings for insider and Congress trades.${pro() ? '' : ' Alerts need Pro.'}` : 'Stopped watching your holdings automatically. Stocks you added yourself stay.');
  }

  backers.listeners.add(() => { if (state.activeTab === 'ci-watch') drawHoldings(); });
  function drawHoldings() {
    const el = $('ci-holdings'); if (!el) return;
    const mine = myTickers();
    const head = `<div class="flex flex-wrap items-center justify-between gap-2 mb-3"><div><h3 class="text-sm font-semibold text-slate-900 dark:text-white">Your holdings</h3><p class="fx-muted mt-0.5">Insider and Congress activity in the stocks you own, last ${CI.days} days.</p></div>${autoWatchHtml()}</div>`;
    if (!mine.length) { el.innerHTML = `${head}<p class="fx-muted">Add your holdings in Portfolio to see which ones insiders or members of Congress are trading.</p>`; return; }
    if (CI.setupMissing) { el.innerHTML = `${head}<p class="fx-muted">${setupMsg}</p>`; return; }
    if (CI.hold === null) { el.innerHTML = `${head}<p class="fx-muted">Checking ${mine.length} stocks…</p>`; return; }
    const active = [...CI.hold].sort((a, b) => Math.abs(b.s.total) - Math.abs(a.s.total));
    const quiet = mine.filter(t => !active.some(r => r.ticker === t));
    if (!pro()) {
      const n = (a, b) => (a || 0) + (b || 0);
      el.innerHTML = head + (active.length ? `<div class="overflow-x-auto"><table class="w-full text-left"><thead class="text-[11px] fx-muted"><tr><th class="py-2 pr-3">Stock</th><th class="py-2 px-3">Insiders</th><th class="py-2 px-3">Congress</th><th class="py-2 pl-3 text-right">Last trade</th></tr></thead><tbody class="divide-y divide-slate-100 dark:divide-slate-800">${active.map(r => {
          const ni = n(r.insider_buys, r.insider_sells), nc = n(r.congress_buyers, r.congress_sellers) || n(r.congress_buys, r.congress_sells);
          return `<tr class="align-top"><td class="py-2.5 pr-3">${tickerBtn(r.ticker, r.company)}</td><td class="py-2.5 px-3 font-mono">${ni ? `${ni} trade${ni === 1 ? '' : 's'}` : '<span class="fx-muted">—</span>'}</td><td class="py-2.5 px-3 font-mono">${nc ? `${nc} member${nc === 1 ? '' : 's'}` : '<span class="fx-muted">—</span>'}</td><td class="py-2.5 pl-3 text-right whitespace-nowrap fx-muted">${shortDate(r.last_activity)}</td></tr>`;
        }).join('')}</tbody></table></div><p class="fx-muted mt-2"><button type="button" onclick="window.switchTab('membership')" class="font-semibold text-slate-900 dark:text-white underline decoration-slate-300 dark:decoration-slate-600 underline-offset-4 hover:decoration-current">Pro</button> shows whether they bought or sold, scores each stock, and alerts you when it happens.</p>` : '<p class="fx-muted">No insider or Congress trades in your stocks in this window.</p>')
        + (quiet.length && active.length ? `<p class="fx-muted mt-2">No activity: ${quiet.slice(0, 20).map(esc).join(', ')}${quiet.length > 20 ? '…' : ''}</p>` : '')
        + suggestHtml(mine);
      return;
    }
    el.innerHTML = head + (active.length ? `<div class="overflow-x-auto"><table class="w-full text-left"><thead class="text-[11px] fx-muted"><tr><th class="py-2 pr-3">Stock</th><th class="py-2 px-3">Score</th><th class="py-2 px-3">Insiders</th><th class="py-2 px-3">Congress</th><th class="py-2 px-3">Why</th><th class="py-2 pl-3 text-right">Last trade</th></tr></thead><tbody class="divide-y divide-slate-100 dark:divide-slate-800">${active.map(r => sigRow(r, true)).join('')}</tbody></table></div>` : '<p class="fx-muted">No insider or Congress trades in your stocks in this window.</p>')
      + (quiet.length && active.length ? `<p class="fx-muted mt-2">No activity: ${quiet.slice(0, 20).map(esc).join(', ')}${quiet.length > 20 ? '…' : ''}</p>` : '')
      + suggestHtml(mine);
  }
  // Funds and members of Congress who own or trade the most of your stocks, to follow in one tap.
  function suggestHtml(mine) {
    if (!backers.data) return '';
    const funds = new Map(), members = new Map();
    mine.forEach(t => {
      const b = backerOf(t); if (!b) return;
      (b.funds || []).forEach(f => { const x = funds.get(f.key) || { key: f.key, name: f.name, manager: f.manager, stocks: [] }; x.stocks.push(t); funds.set(f.key, x); });
      (b.congress?.members || []).forEach(m => { if (!m.bioguide) return; const x = members.get(m.bioguide) || { ...m, stocks: [] }; x.stocks.push(t); members.set(m.bioguide, x); });
    });
    const watched = (kind, key) => (CI.watch || []).some(w => w.kind === kind && w.key === key);
    const pick = (map) => [...map.values()].sort((a, b) => b.stocks.length - a.stocks.length).slice(0, 4);
    const f = pick(funds), m = pick(members);
    if (!f.length && !m.length) return '';
    const card = (label, sub, stocks, btn) => `<div class="flex items-center justify-between gap-3 p-3 rounded-xl bg-slate-50 dark:bg-folio-darkSurface border border-slate-200/70 dark:border-slate-800">
        <div class="min-w-0"><div class="font-semibold text-slate-900 dark:text-white truncate">${label}</div><div class="fx-muted truncate">${sub}</div><div class="mt-0.5 text-[11px] text-slate-600 dark:text-slate-300 truncate">Your stocks: <span class="font-mono">${stocks.slice(0, 5).map(esc).join(', ')}${stocks.length > 5 ? '…' : ''}</span></div></div>${btn}</div>`;
    const followBtn = (attr, on) => `<button type="button" ${attr} class="fx-chip shrink-0 ${on ? '' : '!border-slate-400 dark:!border-slate-500 !text-slate-900 dark:!text-white'}">${on ? 'Following' : pro() ? 'Follow' : 'Follow · Pro'}</button>`;
    return `<div class="mt-5 pt-4 border-t border-slate-100 dark:border-slate-800">
      <h4 class="text-sm font-semibold text-slate-900 dark:text-white">Who else is in your stocks</h4>
      <p class="fx-muted mt-0.5 mb-3">Hedge funds with your stocks among their largest positions, and members of Congress who traded them in the last 6 months. Follow them to see their next moves.</p>
      <div class="grid sm:grid-cols-2 gap-2">
        ${f.map(x => card(esc(x.name), esc(x.manager || 'Hedge fund'), x.stocks, followBtn(`data-ci-follow-fund="${esc(x.key)}" data-ci-name="${esc(x.name)}"`, watched('fund', x.key)))).join('')}
        ${m.map(x => card(esc(x.name), `${x.chamber === 'senate' ? 'Senator' : 'Representative'}${x.party ? ` · ${esc(x.party)}` : ''}`, x.stocks, followBtn(`data-ci-watch-member="${esc(x.bioguide)}" data-ci-name="${esc(x.name)}"`, watched('member', x.bioguide)))).join('')}
      </div></div>`;
  }

  // ---- One stock: every trade from both sources, with the price move since ----
  async function openDetail(sym) {
    sym = cleanTicker(sym); if (!sym || !supabaseClient) return;
    if (!['congress-insiders', 'ci-watch'].includes(state.activeTab)) window.switchTab('ci-watch');
    // The stock's trades open under the card that was clicked: your holdings, or the market-wide signals.
    (state.activeTab === 'ci-watch' ? $('ci-holdings') : $('ci-kpis')).after($('ci-detail'));
    CI.detail = { ticker: sym, ins: null, con: null, hist: null };
    drawDetail();
    $('ci-detail').scrollIntoView({ behavior: 'smooth', block: 'start' });
    const since = new Date(Date.now() - 365 * 864e5).toISOString().slice(0, 10);
    const [ins, con, hist] = await Promise.all([
      supabaseClient.from('insider_trades').select('id,insider,title,code,acq_disp,shares,price,value,shares_after,planned,trade_date,filed_at,url,company').eq('ticker', sym).gte('trade_date', since).order('trade_date', { ascending: false }).limit(60),
      supabaseClient.from('congress_trades').select('id,member,bioguide,chamber,party,state,owner,type,trade_date,disclosed,amount_text,amount_min,amount_max,url,asset').eq('ticker', sym).gte('disclosed', since).order('disclosed', { ascending: false }).limit(60),
      MarketClient.fetchHistory([sym], '1y', '1d').catch(() => ({}))
    ]);
    if (CI.detail?.ticker !== sym) return;
    if (ins.error) fail(ins.error, 'detail'); if (con.error) fail(con.error, 'detail');
    CI.detail = { ticker: sym, ins: ins.data || [], con: con.data || [], hist: isRealSeries(hist[sym]) ? hist[sym] : null };
    drawDetail();
    if (CI.detail.ins.length) window.folioBadges?.note('insider', sym);
    if (CI.detail.con.length) window.folioBadges?.note('congress');
  }
  // Price change from the trade date to the latest close (null without real prices).
  function since(date) {
    const bars = CI.detail?.hist?.bars; if (!bars || !date) return null;
    const at = bars.find(b => b.date >= String(date).slice(0, 10)); const last = bars[bars.length - 1];
    return at && at.close > 0 ? (last.close / at.close - 1) * 100 : null;
  }
  const moveCell = (pct, buy) => pct == null ? '<span class="fx-muted">—</span>' : `<span class="font-mono font-semibold ${pct >= 0 ? 'fx-up' : 'fx-down'}" title="${buy ? 'Price change since this buy' : 'Price change since this sale (positive means the stock kept rising after they sold)'}">${pct >= 0 ? '+' : ''}${pct.toFixed(1)}%</span>`;
  function drawDetail() {
    const el = $('ci-detail'); if (!el) return;
    const d = CI.detail;
    el.classList.toggle('hidden', !d);
    if (!d) return;
    const watching = (CI.watch || []).some(w => w.kind === 'ticker' && w.key === d.ticker);
    const head = `<div class="flex flex-wrap items-start justify-between gap-2 mb-3"><div><h3 class="text-base font-bold text-slate-900 dark:text-white">${esc(d.ticker)} <span class="text-xs font-normal fx-muted">${esc(d.ins?.[0]?.company || d.con?.[0]?.asset || '')}</span></h3><p class="fx-muted mt-0.5">Every insider and Congress trade in the last 12 months. "Since" is the price change from the trade date to the latest close.</p></div><div class="flex gap-2"><button type="button" class="fx-chip" data-ci-watch="${esc(d.ticker)}" aria-pressed="${watching}">${watching ? 'Watching' : 'Watch for trades'}</button><button type="button" class="fx-chip" onclick="window.openStock('${esc(d.ticker)}')">Research</button><button type="button" class="fx-chip" data-ci-close>Close</button></div></div>`;
    if (d.ins === null) { el.innerHTML = `${head}<p class="fx-muted">Loading ${esc(d.ticker)} filings…</p>`; return; }
    if (!pro()) {
      const members = new Set(d.con.map(t => t.bioguide || t.member)).size, insiders = new Set(d.ins.map(t => t.insider)).size;
      el.innerHTML = head + `<div class="grid grid-cols-2 gap-2 mb-3">${[['Insiders who traded', insiders], ['Members of Congress who traded', members]].map(([k, v]) => `<div class="p-2.5 rounded-xl bg-slate-50 dark:bg-folio-darkSurface"><div class="text-[11px] fx-muted">${k}</div><div class="font-mono font-bold text-slate-900 dark:text-white">${v}</div></div>`).join('')}</div>
        <p class="fx-muted"><button type="button" onclick="window.switchTab('membership')" class="font-semibold text-slate-900 dark:text-white underline decoration-slate-300 dark:decoration-slate-600 underline-offset-4 hover:decoration-current">Pro</button> shows whether they bought or sold, the size and date of each trade, and how the stock moved since.</p>`;
      return;
    }
    const open = d.ins.filter(t => t.code === 'P' || t.code === 'S');
    const buys = open.filter(t => t.code === 'P').map(t => since(t.trade_date)).filter(v => v != null);
    const avg = buys.length ? buys.reduce((s, v) => s + v, 0) / buys.length : null;
    const summary = `<div class="grid grid-cols-2 sm:grid-cols-4 gap-2 mb-3">${[
      ['Insider buys', open.filter(t => t.code === 'P').length], ['Insider sells', open.filter(t => t.code === 'S').length],
      ['Congress trades', d.con.length], ['Avg. move since insider buys', avg == null ? '—' : `${avg >= 0 ? '+' : ''}${avg.toFixed(1)}%`]
    ].map(([k, v]) => `<div class="p-2.5 rounded-xl bg-slate-50 dark:bg-folio-darkSurface"><div class="text-[11px] fx-muted">${k}</div><div class="font-mono font-bold text-slate-900 dark:text-white">${v}</div></div>`).join('')}</div>`;
    const insRows = d.ins.slice(0, 25).map(t => `<tr class="align-top"><td class="py-2 pr-3 whitespace-nowrap">${shortDate(t.trade_date)}</td><td class="py-2 px-3"><div class="font-semibold text-slate-900 dark:text-white">${esc(t.insider)}</div><div class="fx-muted text-[11px]">${esc(t.title || '')}</div></td><td class="py-2 px-3">${t.code === 'P' || t.code === 'S' ? sideTag(t.code === 'P', CODE[t.code]) : `<span class="fx-muted">${esc(CODE[t.code] || t.code)}</span>`}${t.planned ? ' <span class="text-[11px] fx-muted" title="Pre-planned under Rule 10b5-1">10b5-1</span>' : ''}</td><td class="py-2 px-3 text-right font-mono">${t.value ? money(t.value) : '—'}</td><td class="py-2 pl-3 text-right">${t.code === 'P' || t.code === 'S' ? moveCell(since(t.trade_date), t.code === 'P') : ''}</td></tr>`).join('');
    const conRows = d.con.slice(0, 25).map(t => `<tr class="align-top"><td class="py-2 pr-3 whitespace-nowrap">${shortDate(t.trade_date)}</td><td class="py-2 px-3"><div class="font-semibold text-slate-900 dark:text-white">${esc(t.member)} ${partyTag(t.party)}</div><div class="fx-muted text-[11px]">${t.chamber === 'senate' ? 'Senate' : 'House'}${t.state ? ` · ${esc(t.state)}` : ''}${OWNER[t.owner] ? ` · ${OWNER[t.owner]}` : ''} · reported ${shortDate(t.disclosed)}</div></td><td class="py-2 px-3">${t.type === 'exchange' ? '<span class="fx-muted">Exchange</span>' : sideTag(t.type === 'purchase', CON_TYPE[t.type])}</td><td class="py-2 px-3 text-right font-mono whitespace-nowrap">${esc(t.amount_text || '')}</td><td class="py-2 pl-3 text-right">${t.type === 'exchange' ? '' : moveCell(since(t.trade_date), t.type === 'purchase')}</td></tr>`).join('');
    const table = (title, rows) => `<div><h4 class="font-semibold text-slate-900 dark:text-white mb-1">${title}</h4><div class="overflow-x-auto"><table class="w-full text-left"><thead class="text-[11px] fx-muted"><tr><th class="py-1.5 pr-3">Traded</th><th class="py-1.5 px-3">Who</th><th class="py-1.5 px-3">Trade</th><th class="py-1.5 px-3 text-right">Value</th><th class="py-1.5 pl-3 text-right">Since</th></tr></thead><tbody class="divide-y divide-slate-100 dark:divide-slate-800">${rows || emptyRow(5, 'None in the last 12 months.')}</tbody></table></div></div>`;
    el.innerHTML = head + summary + `<div class="grid grid-cols-1 xl:grid-cols-2 gap-4">${table('Insiders', insRows)}${table('Congress', conRows)}</div>`;
  }

  // ---- Insider feed ----
  async function loadInsiders(reset) {
    const F = CI.ins; if (!supabaseClient || F.loading) return;
    const mine = F.mine ? myTickers() : null;
    const key = JSON.stringify([F.type, F.ticker, F.min, F.sort, F.csuite, F.noplan, mine]);
    if (!reset && F.key === key && (F.rows.length || F.done)) return drawInsiders();
    if (F.key !== key) { F.rows = []; F.done = false; F.key = key; }
    if (F.done) return;
    if (mine && !mine.length) { F.done = true; return drawInsiders(); }
    F.loading = true; drawInsiders();
    let q = supabaseClient.from('insider_trades').select('id,ticker,company,insider,title,code,acq_disp,shares,price,value,shares_after,planned,trade_date,filed_at,url').not('ticker', 'is', null);
    if (F.type === 'P' || F.type === 'S') q = q.eq('code', F.type); else if (F.type === 'PS') q = q.in('code', ['P', 'S']);
    if (F.ticker) q = q.eq('ticker', F.ticker);
    if (mine) q = q.in('ticker', mine.slice(0, 150));
    if (F.min > 0) q = q.gte('value', F.min);
    if (F.csuite) q = q.or('title.ilike.*chief*,title.ilike.*ceo*,title.ilike.*cfo*,title.ilike.*president*,title.ilike.*chair*');
    if (F.noplan) q = q.eq('planned', false);
    q = F.sort === 'value' ? q.gte('trade_date', new Date(Date.now() - 90 * 864e5).toISOString().slice(0, 10)).order('value', { ascending: false, nullsFirst: false }) : q.order('filed_at', { ascending: false }).order('id');
    const { data, error } = await q.range(F.rows.length, F.rows.length + PAGE - 1);
    F.loading = false;
    if (F.key !== key) return;
    if (error) { fail(error, 'insider feed'); F.done = true; } else { F.rows.push(...(data || [])); F.done = (data || []).length < PAGE; }
    drawInsiders();
  }
  function drawInsiders() {
    const body = $('ci-ins-body'); if (!body) return;
    const F = CI.ins;
    $('ci-ins-more').classList.toggle('hidden', F.done || !F.rows.length);
    if (CI.setupMissing) { body.innerHTML = emptyRow(9, setupMsg); return; }
    if (!F.rows.length) { body.innerHTML = emptyRow(9, F.loading ? 'Loading filings…' : F.mine && !myTickers().length ? 'Add holdings in Portfolio first.' : 'No trades match these filters yet.'); return; }
    body.innerHTML = F.rows.map(t => {
      const open = t.code === 'P' || t.code === 'S';
      const before = t.shares_after != null && t.shares ? t.shares_after + (t.acq_disp === 'D' ? t.shares : -t.shares) : null;
      const stake = before > 0 ? ((t.shares_after - before) / before) * 100 : null;
      return `<tr class="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 align-top"><td class="py-2.5 px-4 whitespace-nowrap"><div>${shortDate(t.filed_at)}</div><div class="fx-muted text-[11px]">traded ${shortDate(t.trade_date)}</div></td><td class="py-2.5 px-4">${tickerBtn(t.ticker, t.company)}</td><td class="py-2.5 px-4"><div class="font-semibold text-slate-900 dark:text-white">${esc(t.insider)}</div><div class="fx-muted text-[11px] max-w-[220px] truncate">${esc(t.title || '')}</div></td><td class="py-2.5 px-4 whitespace-nowrap">${open ? sideTag(t.code === 'P', CODE[t.code]) : `<span class="fx-muted">${esc(CODE[t.code] || t.code)}</span>`}${t.planned ? '<div class="text-[11px] fx-muted mt-0.5" title="Scheduled in advance under Rule 10b5-1">10b5-1 plan</div>' : ''}</td><td class="py-2.5 px-4 text-right font-mono">${t.shares != null ? fmtNum(t.shares) : '—'}</td><td class="py-2.5 px-4 text-right font-mono">${t.price ? fmtPx(t.price) : '—'}</td><td class="py-2.5 px-4 text-right font-mono font-semibold">${t.value ? money(t.value) : '—'}</td><td class="py-2.5 px-4 text-right font-mono ${stake == null ? 'fx-muted' : stake >= 0 ? 'fx-up' : 'fx-down'}">${stake == null ? (before === 0 ? 'New' : '—') : `${stake >= 0 ? '+' : ''}${stake.toFixed(stake > -10 && stake < 10 ? 1 : 0)}%`}</td><td class="py-2.5 px-4 text-right">${t.url ? `<a href="${esc(t.url)}" target="_blank" rel="noopener" class="fx-muted hover:text-slate-900 dark:hover:text-white">SEC</a>` : ''}</td></tr>`;
    }).join('');
  }

  // ---- Congress feed, traders, member card ----
  async function loadCongress(reset) {
    const F = CI.con; if (!supabaseClient || F.loading) return;
    const mine = F.mine ? myTickers() : null;
    const key = JSON.stringify([F.type, F.chamber, F.ticker, F.party, F.member?.key, mine]);
    if (!reset && F.key === key && (F.rows.length || F.done)) return drawCongress();
    if (F.key !== key) { F.rows = []; F.done = false; F.key = key; }
    if (F.done) return;
    if (mine && !mine.length) { F.done = true; return drawCongress(); }
    F.loading = true; drawCongress();
    let q = supabaseClient.from('congress_trades').select('id,chamber,member,bioguide,state,district,party,owner,ticker,asset,asset_type,type,trade_date,disclosed,amount_text,url');
    if (F.type === 'purchase') q = q.eq('type', 'purchase'); else if (F.type === 'sale') q = q.in('type', ['sale', 'sale_partial']);
    if (F.chamber !== 'all') q = q.eq('chamber', F.chamber);
    if (F.ticker) q = q.eq('ticker', F.ticker);
    if (mine) q = q.in('ticker', mine.slice(0, 150));
    if (F.party) q = q.eq('party', F.party);
    if (F.member) q = F.member.bioguide ? q.eq('bioguide', F.member.bioguide) : q.eq('member', F.member.name);
    const { data, error } = await q.order('disclosed', { ascending: false }).order('id').range(F.rows.length, F.rows.length + PAGE - 1);
    F.loading = false;
    if (F.key !== key) return;
    if (error) { fail(error, 'congress feed'); F.done = true; } else { F.rows.push(...(data || [])); F.done = (data || []).length < PAGE; }
    drawCongress();
  }
  function drawCongress() {
    const body = $('ci-con-body'); if (!body) return;
    const F = CI.con;
    $('ci-con-more').classList.toggle('hidden', F.done || !F.rows.length);
    $('ci-con-clear').classList.toggle('hidden', !F.member);
    if (CI.setupMissing) { body.innerHTML = emptyRow(7, setupMsg); return; }
    if (!F.rows.length) { body.innerHTML = emptyRow(7, F.loading ? 'Loading reports…' : 'No trades match these filters yet.'); return; }
    body.innerHTML = F.rows.map(t => {
      const lag = daysBetween(t.trade_date, t.disclosed);
      return `<tr class="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 align-top"><td class="py-2.5 px-4 whitespace-nowrap"><div>${shortDate(t.disclosed)}</div><div class="fx-muted text-[11px]">traded ${shortDate(t.trade_date)}</div></td><td class="py-2.5 px-4"><button type="button" data-ci-member="${esc(t.bioguide || '')}" data-ci-name="${esc(t.member)}" class="text-left hover:opacity-80"><div class="font-semibold text-slate-900 dark:text-white">${esc(t.member)} ${partyTag(t.party)}</div><div class="fx-muted text-[11px]">${t.chamber === 'senate' ? 'Senate' : 'House'}${t.state ? ` · ${esc(t.state)}${t.district ? `-${esc(t.district)}` : ''}` : ''}${OWNER[t.owner] ? ` · ${OWNER[t.owner]}` : ''}</div></button></td><td class="py-2.5 px-4">${tickerBtn(t.ticker, t.asset)}</td><td class="py-2.5 px-4 whitespace-nowrap">${t.type === 'exchange' ? '<span class="fx-muted">Exchange</span>' : sideTag(t.type === 'purchase', CON_TYPE[t.type])}</td><td class="py-2.5 px-4 font-mono whitespace-nowrap">${esc(t.amount_text || '—')}</td><td class="py-2.5 px-4 text-right font-mono ${lag > 45 ? 'text-amber-600 dark:text-amber-300' : 'fx-muted'}" ${lag > 45 ? 'title="Reported after the 45-day deadline"' : ''}>${lag == null ? '—' : `${lag} days`}</td><td class="py-2.5 px-4 text-right">${t.url ? `<a href="${esc(t.url)}" target="_blank" rel="noopener" class="fx-muted hover:text-slate-900 dark:hover:text-white">Filing</a>` : ''}</td></tr>`;
    }).join('');
  }
  async function loadTraders() {
    if (!supabaseClient || CI.traders) return drawTraders();
    CI.traders = [];
    const { data, error } = await supabaseClient.rpc('ci_congress_traders', { p_days: 365 });
    if (error) fail(error, 'traders'); else CI.traders = data || [];
    drawTraders();
  }
  function drawTraders() {
    const body = $('ci-traders'); if (!body) return;
    if (CI.setupMissing) { body.innerHTML = emptyRow(4, 'Not connected yet.'); return; }
    body.innerHTML = (CI.traders || []).slice(0, 25).map(t => `<tr class="hover:bg-slate-50/80 dark:hover:bg-slate-800/40"><td class="py-2 pr-2"><button type="button" data-ci-member="${esc(t.bioguide || '')}" data-ci-name="${esc(t.member)}" class="text-left hover:opacity-80"><span class="font-semibold text-slate-900 dark:text-white">${esc(t.member)}</span> ${partyTag(t.party)}<div class="fx-muted text-[11px]">${t.chamber === 'senate' ? 'Senate' : 'House'}${t.state ? ` · ${esc(t.state)}` : ''} · ${t.buys} buys, ${t.sells} sells</div></button></td><td class="py-2 px-2 text-right font-mono">${t.trades}</td><td class="py-2 px-2 text-right font-mono">${money(t.est_volume)}</td><td class="py-2 pl-2 text-right font-mono ${t.late_filings ? 'text-amber-600 dark:text-amber-300' : ''}" title="${t.late_filings} late report${t.late_filings === 1 ? '' : 's'}">${t.avg_lag_days == null ? '—' : `${Math.round(t.avg_lag_days)}d`}${t.late_filings ? ` · ${t.late_filings} late` : ''}</td></tr>`).join('') || emptyRow(4, 'No reports yet.');
  }
  async function openMember(bioguide, name) {
    CI.con.member = { bioguide: bioguide || null, name, key: bioguide || name };
    if (state.activeTab !== 'ci-congress') window.switchTab('ci-congress'); else loadCongress();
    const el = $('ci-member');
    el.classList.remove('hidden');
    const t = (CI.traders || []).find(x => (bioguide && x.bioguide === bioguide) || x.member === name);
    let m = null;
    if (bioguide && supabaseClient) { const r = await supabaseClient.from('congress_members').select('*').eq('bioguide', bioguide).maybeSingle(); m = r.data; }
    if (CI.con.member?.key !== (bioguide || name)) return;
    const watching = (CI.watch || []).some(w => w.kind === 'member' && w.key === bioguide);
    const stat = (k, v) => `<div class="p-2.5 rounded-xl bg-slate-50 dark:bg-folio-darkSurface"><div class="text-[11px] fx-muted">${k}</div><div class="font-mono font-bold text-slate-900 dark:text-white">${v}</div></div>`;
    el.innerHTML = `<div class="flex flex-wrap items-start justify-between gap-2"><div><h3 class="text-base font-bold text-slate-900 dark:text-white">${esc(m?.name || name)} ${partyTag(m?.party || t?.party)}</h3><p class="fx-muted mt-0.5">${m ? `${m.chamber === 'senate' ? 'Senator' : 'Representative'}, ${esc(m.state)}${m.district && m.district !== '0' ? `-${esc(m.district)}` : ''} · ${esc(m.party || '')}` : 'Member of Congress'}</p></div><div class="flex gap-2">${bioguide ? `<button type="button" class="fx-chip" data-ci-watch-member="${esc(bioguide)}" data-ci-name="${esc(m?.name || name)}" aria-pressed="${watching}">${watching ? 'Watching' : 'Watch this member'}</button>` : ''}<button type="button" class="fx-chip" data-ci-member-close>Close</button></div></div>
      ${t ? `<div class="grid grid-cols-2 sm:grid-cols-4 gap-2 mt-3">${stat('Trades, 12 months', t.trades)}${stat('Different stocks', t.tickers)}${stat('Est. volume', money(t.est_volume))}${stat('Avg. days to report', t.avg_lag_days == null ? '—' : Math.round(t.avg_lag_days) + (t.late_filings ? ` (${t.late_filings} late)` : ''))}</div>` : ''}
      ${m?.committees?.length ? `<div class="mt-3"><div class="text-[11px] fx-muted mb-1">Committees</div><div>${m.committees.map(c => `<span class="inline-block mr-1 mb-1 fx-chip !cursor-default">${esc(c)}</span>`).join('')}</div><p class="text-[11px] fx-muted mt-1">Trades in industries these committees oversee deserve a closer look.</p></div>` : ''}`;
  }

  // ---- Watch list (any signed-in user can build it; alerts go out to Pro members) ----
  async function loadWatch(force) {
    const uid = userId();
    if (!uid || !supabaseClient) { CI.watch = null; CI.watchUser = null; return drawWatch(); }
    if (!force && CI.watchUser === uid && CI.watch) return drawWatch();
    CI.watchUser = uid;
    const { data, error } = await supabaseClient.from('ci_watch').select('kind,key,label,sides,sources,min_value,created_at').order('created_at', { ascending: false });
    if (error) { fail(error, 'watch list'); CI.watch = []; } else CI.watch = data || [];
    drawWatch(); drawDetail(); drawHoldings();
    syncAutoWatch();
  }
  async function addWatch(items) {
    if (!userId()) { window.openAuthModal('signup'); return; }
    // Following hedge funds and members of Congress is part of Pro; watching stocks is not.
    if (!pro() && items.some(i => i.kind === 'fund' || i.kind === 'member')) {
      window.showToast('Following hedge funds and members of Congress is part of Pro.', 'info', { label: 'See Pro', run: () => window.switchTab('membership') });
      return;
    }
    const have = new Set((CI.watch || []).map(w => `${w.kind}:${w.key}`));
    const rows = items.filter(i => i.key && !have.has(`${i.kind}:${i.key}`)).map(i => ({ user_id: userId(), kind: i.kind, key: i.key, label: i.label || null }));
    if (!rows.length) { window.showToast(items.length === 1 ? `Already watching ${items[0].label || items[0].key}.` : 'Already watching all of these.'); return; }
    const { error } = await supabaseClient.from('ci_watch').insert(rows);
    if (error) { fail(error, 'add watch'); window.showToast(/limit|200/i.test(error.message) ? 'You can watch up to 200 stocks, members and funds.' : /kind_check|check constraint/i.test(error.message) ? 'Following hedge funds needs the latest database update.' : 'Couldn\'t save that. Try again.', 'error'); return; }
    window.showToast(rows.length === 1 ? `Watching ${rows[0].label || rows[0].key} for new trades.${pro() ? '' : ' Alerts need Pro.'}` : `Watching ${rows.length} more.${pro() ? '' : ' Alerts need Pro.'}`);
    await loadWatch(true);
  }
  async function removeWatch(kind, key) {
    const { error } = await supabaseClient.from('ci_watch').delete().eq('user_id', userId()).eq('kind', kind).eq('key', key);
    if (error) { fail(error, 'remove watch'); return window.showToast('Couldn\'t remove that. Try again.', 'error'); }
    await loadWatch(true);
  }
  async function updateWatch(kind, key, patch) {
    const { error } = await supabaseClient.from('ci_watch').update(patch).eq('user_id', userId()).eq('kind', kind).eq('key', key);
    if (error) { fail(error, 'update watch'); window.showToast('Couldn\'t save that change.', 'error'); }
    const w = (CI.watch || []).find(x => x.kind === kind && x.key === key); if (w) Object.assign(w, patch);
  }
  const toggleTicker = (sym) => { sym = cleanTicker(sym); const on = (CI.watch || []).some(w => w.kind === 'ticker' && w.key === sym); return on ? removeWatch('ticker', sym) : addWatch([{ kind: 'ticker', key: sym, label: sym }]); };

  function drawWatch() {
    const gate = $('ci-watch-gate'); if (!gate) return;
    const uid = userId();
    gate.innerHTML = !uid ? `<div class="fx-card p-4 flex flex-wrap items-center justify-between gap-3"><div><div class="font-semibold text-slate-900 dark:text-white">Sign in to build a watch list</div><div class="fx-muted mt-0.5">Follow stocks, members of Congress and hedge funds, then get an alert when they trade.</div></div><button type="button" class="px-3 py-1.5 rounded-lg font-semibold bg-slate-900 dark:bg-white text-white dark:text-slate-900" onclick="window.openAuthModal('signup')">Create free account</button></div>`
      : !pro() ? `<div class="p-4 rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-white/5 flex flex-wrap items-center justify-between gap-3"><div><div class="font-semibold text-slate-900 dark:text-white">Trade alerts are part of Pro</div><div class="fx-muted mt-0.5">You can build your watch list now. With Pro, every new insider or Congress trade in it, and every new holdings report from a fund you follow, shows up in Alerts and on your phone.</div></div><button type="button" class="px-3 py-1.5 rounded-lg font-semibold bg-slate-900 dark:bg-white text-white dark:text-slate-900" onclick="window.switchTab('membership')">See Pro</button></div>`
      : '';
    const list = $('ci-w-list');
    const W = CI.watch || [];
    $('ci-w-count').textContent = uid && CI.watch ? `${W.length} of 200` : '';
    if (CI.setupMissing) { list.innerHTML = `<p class="fx-muted">${setupMsg}</p>`; }
    else if (!uid) list.innerHTML = '<p class="fx-muted">Sign in to see your watch list.</p>';
    else if (!CI.watch) list.innerHTML = '<p class="fx-muted">Loading…</p>';
    else if (!W.length) list.innerHTML = '<p class="fx-muted">Nothing yet. Add a stock, your holdings, a member of Congress or a hedge fund above.</p>';
    else list.innerHTML = W.map(w => {
      const isT = w.kind === 'ticker', isF = w.kind === 'fund';
      const k = `data-k="${esc(w.kind)}" data-key="${esc(w.key)}"`;
      const tag = isT && w.label === AUTO_LABEL ? ['You own', 'bg-slate-900/[.06] dark:bg-white/10 text-slate-700 dark:text-slate-200'] : isT ? ['Stock', 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200'] : isF ? ['Fund', 'bg-slate-500/15 text-slate-700 dark:text-slate-300'] : ['Member', 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200'];
      const nameBtn = isT ? `<button type="button" data-ci-sym="${esc(w.key)}" class="font-bold text-slate-900 dark:text-white hover:opacity-80">${esc(w.key)}</button>`
        : isF ? `<button type="button" onclick="window.switchTab('arena')" class="font-semibold text-slate-900 dark:text-white hover:opacity-80 truncate" title="See it in the Arena">${esc(w.label || w.key)}</button>`
        : `<button type="button" data-ci-member="${esc(w.key)}" data-ci-name="${esc(w.label || w.key)}" class="font-semibold text-slate-900 dark:text-white hover:opacity-80 truncate">${esc(w.label || w.key)}</button>`;
      return `<div class="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-xl bg-slate-50 dark:bg-folio-darkSurface border border-slate-200/70 dark:border-slate-800"><div class="flex items-center gap-2 min-w-0"><span class="px-1.5 py-0.5 rounded text-[11px] font-semibold ${tag[1]}">${tag[0]}</span>${nameBtn}</div>
        <div class="flex flex-wrap items-center gap-1.5"><select ${k} data-f="sides" class="fx-input !w-auto !py-1" aria-label="Which trades"><option value="both" ${w.sides === 'both' ? 'selected' : ''}>${isF ? 'Buys and sales' : 'Buys and sells'}</option><option value="buy" ${w.sides === 'buy' ? 'selected' : ''}>${isF ? 'New and bigger positions' : 'Buys only'}</option><option value="sell" ${w.sides === 'sell' ? 'selected' : ''}>${isF ? 'Sold and cut positions' : 'Sells only'}</option></select>
        ${isT ? `<select ${k} data-f="sources" class="fx-input !w-auto !py-1" aria-label="From whom"><option value="both" ${w.sources === 'both' ? 'selected' : ''}>Insiders and Congress</option><option value="insider" ${w.sources === 'insider' ? 'selected' : ''}>Insiders only</option><option value="congress" ${w.sources === 'congress' ? 'selected' : ''}>Congress only</option></select>` : ''}
        ${isF ? '' : `<select ${k} data-f="min_value" class="fx-input !w-auto !py-1" aria-label="Minimum size">${[[0, 'Any size'], [15000, '$15K+'], [50000, '$50K+'], [100000, '$100K+'], [1000000, '$1M+']].map(([v, l]) => `<option value="${v}" ${Number(w.min_value) === v ? 'selected' : ''}>${l}</option>`).join('')}</select>`}
        <button type="button" ${k} data-ci-unwatch class="fx-chip" aria-label="Stop watching ${esc(w.label || w.key)}">Remove</button></div></div>`;
    }).join('');
    drawAlertsList();
    window.folioPush?.draw();
  }

  // Hedge funds anyone can follow (names from the Arena job, loaded once).
  async function fundList() {
    if (!CI.funds && supabaseClient) {
      const { data, error } = await supabaseClient.rpc('arena_fund_list');
      if (error) fail(error, 'funds'); CI.funds = (data || []).sort((a, b) => a.name.localeCompare(b.name));
    }
    return CI.funds || [];
  }
  async function fundSearch(q) {
    const drop = $('ci-w-fdrop');
    q = q.trim().toLowerCase();
    if (q.length < 2) { drop.classList.add('hidden'); return; }
    const hits = (await fundList()).filter(f => `${f.name} ${f.manager || ''}`.toLowerCase().includes(q)).slice(0, 8);
    drop.innerHTML = hits.map(f => `<button type="button" data-pick-fund="${esc(f.key)}" data-ci-name="${esc(f.name)}" class="ac-item w-full text-left px-3 py-2 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center justify-between gap-2"><span class="font-semibold text-slate-900 dark:text-white">${esc(f.name)}</span><span class="fx-muted text-[11px]">${esc(f.manager || '')}</span></button>`).join('') || `<div class="px-3 py-2 fx-muted">${CI.funds?.length ? 'No fund matches.' : 'Fund list not ready yet.'}</div>`;
    drop.classList.remove('hidden');
  }
  const isFollowing = (key) => (CI.watch || []).some(w => w.kind === 'fund' && w.key === key);
  async function toggleFund(key, name) {
    if (!userId()) { window.openAuthModal('signup'); return; }
    if (!CI.watch) await loadWatch(true);
    if (isFollowing(key)) await removeWatch('fund', key); else await addWatch([{ kind: 'fund', key, label: name }]);
  }

  // Member search for the watch list (from the members table, loaded once).
  async function memberSearch(q) {
    const drop = $('ci-w-mdrop');
    q = q.trim().toLowerCase();
    if (q.length < 2) { drop.classList.add('hidden'); return; }
    if (!CI.members && supabaseClient) {
      const { data, error } = await supabaseClient.from('congress_members').select('bioguide,name,chamber,state,district,party').order('last_name').limit(1000);
      if (error) fail(error, 'members'); CI.members = data || [];
    }
    const hits = (CI.members || []).filter(m => m.name.toLowerCase().includes(q) || m.state.toLowerCase() === q).slice(0, 8);
    drop.innerHTML = hits.map(m => `<button type="button" data-pick-member="${esc(m.bioguide)}" data-ci-name="${esc(m.name)}" class="ac-item w-full text-left px-3 py-2 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center justify-between gap-2"><span class="font-semibold text-slate-900 dark:text-white">${esc(m.name)}</span><span class="fx-muted text-[11px]">${m.chamber === 'senate' ? 'Sen.' : 'Rep.'} ${esc(m.state)} ${partyTag(m.party)}</span></button>`).join('') || `<div class="px-3 py-2 fx-muted">${CI.setupMissing ? 'Not connected yet.' : 'No member matches.'}</div>`;
    drop.classList.remove('hidden');
  }

  // ---- Server alerts (created by the filing job for Pro watchers) ----
  async function loadAlerts(force) {
    const uid = userId();
    if (!uid || !supabaseClient) { CI.alerts = []; CI.alertsUser = null; return; }
    if (!force && CI.alertsUser === uid && Date.now() - CI.alertsAt < 60_000) return;
    CI.alertsUser = uid; CI.alertsAt = Date.now();
    const { data, error } = await supabaseClient.from('ci_alerts').select('id,source,trade_id,ticker,title,body,created_at,read_at').order('created_at', { ascending: false }).limit(50);
    if (error) { if (!missing(error)) console.warn('Trade alerts:', error.message); return; }
    CI.alerts = data || [];
    // Alerts read on another device count as read here too.
    CI.alerts.forEach(a => { if (a.read_at) markAlertRead(`ci-${a.id}`, a.read_at); });
    renderNotifBadge();
    if (state.activeTab === 'alerts') window.renderNotificationsModal();
    drawAlertsList();
  }
  // Alerts about a post or a comment open that post ('act-<post>', 'cmt-<comment>-<post>').
  const alertPost = (a) => a.source === 'member' || a.source === 'comment' ? Number(String(a.trade_id || '').match(/^(?:act|cmt-\d+)-(\d+)$/)?.[1]) || 0 : 0;
  function notifications() {
    return CI.alerts.map(a => ({ id: `ci-${a.id}`, tone: a.source === 'fund' || a.source === 'member' || a.source === 'comment' ? 'sky' : /sell|sold/i.test(a.title) ? 'amber' : 'emerald', title: a.title, desc: a.body, at: a.created_at, actionTab: a.source === 'fund' ? 'arena' : a.source === 'member' || a.source === 'comment' ? 'feed' : 'ci-watch', ticker: a.ticker || null, ciTicker: a.source === 'member' || a.source === 'comment' ? null : a.ticker || null, post: postState.missing ? 0 : alertPost(a) }));
  }
  async function markRead(ids) {
    const nums = ids.filter(id => String(id).startsWith('ci-')).map(id => Number(String(id).slice(3))).filter(Number.isFinite);
    const unread = nums.filter(n => CI.alerts.some(a => a.id === n && !a.read_at));
    if (!unread.length || !supabaseClient) return;
    const now = new Date().toISOString();
    CI.alerts.forEach(a => { if (unread.includes(a.id)) a.read_at = now; });
    const { error } = await supabaseClient.from('ci_alerts').update({ read_at: now }).in('id', unread);
    if (error) console.warn('Mark alerts read:', error.message);
  }
  async function markUnread(ids) {
    const nums = ids.filter(id => String(id).startsWith('ci-')).map(id => Number(String(id).slice(3))).filter(Number.isFinite);
    const read = nums.filter(n => CI.alerts.some(a => a.id === n && a.read_at));
    if (!read.length || !supabaseClient) return;
    CI.alerts.forEach(a => { if (read.includes(a.id)) a.read_at = null; });
    drawAlertsList();
    const { error } = await supabaseClient.from('ci_alerts').update({ read_at: null }).in('id', read);
    if (error) console.warn('Mark alerts unread:', error.message);
  }
  // Delete trade alerts for good (members may delete their own rows).
  async function removeAlerts(ids) {
    const nums = ids.filter(id => String(id).startsWith('ci-')).map(id => Number(String(id).slice(3))).filter(Number.isFinite);
    if (!nums.length || !supabaseClient) return true;
    const before = CI.alerts;
    CI.alerts = CI.alerts.filter(a => !nums.includes(a.id));
    const { error } = await supabaseClient.from('ci_alerts').delete().in('id', nums);
    if (error) { CI.alerts = before; console.warn('Remove alerts:', error.message); return false; }
    drawAlertsList();
    return true;
  }
  function drawAlertsList() {
    const el = $('ci-w-alerts'); if (!el) return;
    if (!userId()) { el.innerHTML = '<p class="fx-muted">Sign in to see trade alerts.</p>'; return; }
    el.innerHTML = CI.alerts.slice(0, 10).map(a => `<div class="p-2.5 rounded-xl ${a.read_at ? 'bg-slate-50 dark:bg-folio-darkSurface' : 'bg-slate-50 dark:bg-white/5 border border-slate-200 dark:border-slate-700'}"><div class="flex items-center justify-between gap-2"><button type="button" data-ci-sym="${esc(a.ticker || '')}" class="font-semibold text-left text-slate-900 dark:text-white hover:opacity-80">${esc(a.title)}</button><span class="fx-muted text-[11px] whitespace-nowrap">${timeAgo(a.created_at)}</span></div><div class="fx-muted mt-0.5">${esc(a.body)}</div></div>`).join('')
      || `<p class="fx-muted">${pro() ? 'No trade alerts yet. They arrive here as soon as a stock or member you watch shows up in a new filing.' : 'Trade alerts start once you have Pro.'}</p>`;
  }

  // ---- First visit: three plain questions before the full page ----
  const intro = { running: false };
  function introSuggestions() {
    if (!backers.data) return [];
    const out = new Map();
    myTickers().forEach(t => {
      const b = backerOf(t); if (!b) return;
      (b.funds || []).forEach(f => { const k = `fund:${f.key}`; const x = out.get(k) || { kind: 'fund', key: f.key, name: f.name, sub: f.manager || 'Hedge fund', n: 0 }; x.n++; out.set(k, x); });
      (b.congress?.members || []).forEach(m => { if (!m.bioguide) return; const k = `member:${m.bioguide}`; const x = out.get(k) || { kind: 'member', key: m.bioguide, name: m.name, sub: m.chamber === 'senate' ? 'Senator' : 'Representative', n: 0 }; x.n++; out.set(k, x); });
    });
    return [...out.values()].sort((a, b) => b.n - a.n).slice(0, 6);
  }
  function ciIntro() {
    const host = $('ci-intro'), main = $('ci-watch-main');
    const due = !state.settings.ciIntroDone && myTickers().length > 0 && !window.isExamplePortfolio();
    if (!due) { host.classList.add('hidden'); main.classList.remove('hidden'); return false; }
    host.classList.remove('hidden'); main.classList.add('hidden');
    loadBackers(myTickers());
    if (intro.running) return true;
    intro.running = true;
    const close = async (a) => {
      state.settings = { ...state.settings, ciIntroDone: true };
      StorageEngine.save();
      intro.running = false;
      host.classList.add('hidden'); host.innerHTML = '';
      main.classList.remove('hidden');
      render('ci-watch');
      if (!a) return;
      if (a.watch !== 'yes') { state.settings = { ...state.settings, autoWatchHoldings: false }; StorageEngine.save(); }
      else if (!userId()) { state.settings = { ...state.settings, autoWatchHoldings: true }; StorageEngine.save(); window.showToast('Create a free account and Folio starts watching your stocks.'); window.openAuthModal('signup'); return; }
      else await setAutoWatch(true);
      const picks = (a.follow || []).map(k => introSuggestions().find(x => `${x.kind}:${x.key}` === k)).filter(Boolean);
      if (picks.length) await addWatch(picks.map(x => ({ kind: x.kind, key: x.key, label: x.name })));
      if (a.phone === 'yes') window.folioPush?.enable();
    };
    window.stepFlow(host, {
      intro: 'Three quick questions', skipLabel: 'Skip, show me everything', doneLabel: 'Finish',
      onSkip: () => close(null), onDone: close,
      steps: [
        { id: 'watch', type: 'choice', q: 'Want a heads-up when insiders or members of Congress trade a stock you own?',
          hint: 'Company executives and members of Congress have to report their trades. Folio checks those reports every day.',
          opts: [['yes', 'Yes, watch my stocks', `Folio watches your ${myTickers().length} stock${myTickers().length === 1 ? '' : 's'} and keeps up as you buy and sell`], ['no', 'Not now', 'You can turn it on any time on this page']] },
        { id: 'phone', type: 'choice', when: a => a.watch === 'yes', q: 'Should alerts reach your phone too?',
          hint: pro() ? 'Notifications are free and need no phone number.' : 'Trade alerts and phone notifications are part of Pro. You’ll still see the activity here for free.',
          opts: [['yes', 'Yes, send notifications', 'Your browser will ask for permission'], ['no', 'Just show them in Folio', 'Change this any time']] },
        { id: 'follow', type: 'multi', when: () => pro() && introSuggestions().length > 0, q: 'Follow anyone who’s in your stocks?',
          hint: 'Hedge funds that hold your stocks among their largest positions, and members of Congress who traded them recently. Pick any, or none.',
          get opts() { return introSuggestions().map(x => [`${x.kind}:${x.key}`, `${x.name} · ${x.n} of your stocks`]); } }
      ]
    });
    return true;
  }

  // ---- Rendering entry point (called by updateAll for this group's tabs) ----
  function render(tab) {
    loadStatus();
    if (tab === 'congress-insiders') { drawStatus(); drawKpis(); drawSignals(); drawDetail(); loadSignals(); if (userId()) loadWatch(); }
    if (tab === 'ci-insiders') loadInsiders();
    if (tab === 'ci-congress') { loadCongress(); loadTraders(); }
    if (tab === 'ci-watch' && ciIntro()) return;
    if (tab === 'ci-watch') { loadBackers(myTickers()); drawHoldings(); drawDetail(); loadSignals(); loadWatch(); loadAlerts(); drawWatch(); syncAutoWatch(); }
  }

  function bind() {
    const on = (id, ev, fn) => $(id)?.addEventListener(ev, fn);
    const seg = (id, fn) => on(id, 'click', (e) => { const b = e.target.closest('[data-v]'); if (!b) return; pressGroup(e.currentTarget, b.dataset.v); fn(b.dataset.v); });
    seg('ci-days', (v) => { CI.days = Number(v); loadSignals(); });
    seg('ci-sig-filter', (v) => { CI.sigFilter = v; drawSignals(); });
    seg('ci-ins-type', (v) => { CI.ins.type = v; loadInsiders(); });
    seg('ci-con-type', (v) => { CI.con.type = v; loadCongress(); });
    seg('ci-con-chamber', (v) => { CI.con.chamber = v; loadCongress(); });
    let tm = null;
    const debounced = (fn) => { clearTimeout(tm); tm = setTimeout(fn, 350); };
    on('ci-ins-ticker', 'input', (e) => { CI.ins.ticker = cleanTicker(e.target.value); debounced(() => loadInsiders()); });
    on('ci-con-ticker', 'input', (e) => { CI.con.ticker = cleanTicker(e.target.value); debounced(() => loadCongress()); });
    on('ci-ins-min', 'change', (e) => { CI.ins.min = Number(e.target.value) || 0; loadInsiders(); });
    on('ci-ins-sort', 'change', (e) => { CI.ins.sort = e.target.value; loadInsiders(); });
    [['ci-ins-csuite', 'csuite'], ['ci-ins-mine', 'mine'], ['ci-ins-noplan', 'noplan']].forEach(([id, k]) => on(id, 'change', (e) => { CI.ins[k] = e.target.checked; loadInsiders(); }));
    on('ci-con-party', 'change', (e) => { CI.con.party = e.target.value; loadCongress(); });
    on('ci-con-mine', 'change', (e) => { CI.con.mine = e.target.checked; loadCongress(); });
    on('ci-con-clear', 'click', () => { CI.con.member = null; $('ci-member').classList.add('hidden'); loadCongress(); });
    on('ci-ins-more', 'click', () => loadInsiders(true));
    on('ci-con-more', 'click', () => loadCongress(true));
    on('ci-w-holdings', 'click', () => { const t = myTickers(); if (!t.length) return window.showToast('Add holdings in Portfolio first.'); addWatch(t.map(k => ({ kind: 'ticker', key: k, label: k }))); });
    on('ci-w-watchlist', 'click', () => { const t = state.watchlist.map(w => cleanTicker(w.ticker)).filter(Boolean); if (!t.length) return window.showToast('Your Markets watchlist is empty.'); addWatch(t.map(k => ({ kind: 'ticker', key: k, label: k }))); });
    bindStockAutocomplete({ inputEl: $('ci-w-ticker'), dropdownEl: $('ci-w-dropdown'), onSelect: (s) => { $('ci-w-ticker').value = ''; addWatch([{ kind: 'ticker', key: cleanTicker(s), label: cleanTicker(s) }]); } });
    on('ci-w-member', 'input', (e) => debounced(() => memberSearch(e.target.value)));
    on('ci-w-mdrop', 'click', (e) => { const b = e.target.closest('[data-pick-member]'); if (!b) return; $('ci-w-mdrop').classList.add('hidden'); $('ci-w-member').value = ''; addWatch([{ kind: 'member', key: b.dataset.pickMember, label: b.dataset.ciName }]); });
    document.addEventListener('click', (e) => { if (!e.target.closest('#ci-w-member, #ci-w-mdrop')) $('ci-w-mdrop')?.classList.add('hidden'); });
    on('ci-w-fund', 'input', (e) => debounced(() => fundSearch(e.target.value)));
    on('ci-w-fdrop', 'click', (e) => { const b = e.target.closest('[data-pick-fund]'); if (!b) return; $('ci-w-fdrop').classList.add('hidden'); $('ci-w-fund').value = ''; addWatch([{ kind: 'fund', key: b.dataset.pickFund, label: b.dataset.ciName }]); });
    document.addEventListener('click', (e) => { if (!e.target.closest('#ci-w-fund, #ci-w-fdrop')) $('ci-w-fdrop')?.classList.add('hidden'); });
    on('ci-w-list', 'change', (e) => { const s = e.target.closest('select[data-f]'); if (!s) return; const v = s.dataset.f === 'min_value' ? Number(s.value) : s.value; updateWatch(s.dataset.k, s.dataset.key, { [s.dataset.f]: v }); });
    // Shared clicks across the four panels.
    ['panel-congress-insiders', 'panel-ci-insiders', 'panel-ci-congress', 'panel-ci-watch'].forEach(id => on(id, 'click', (e) => {
      const t = e.target;
      const b = (sel) => t.closest(sel);
      if (b('[data-ci-unwatch]')) { const x = b('[data-ci-unwatch]'); return removeWatch(x.dataset.k, x.dataset.key); }
      if (b('[data-ci-watch]')) return toggleTicker(b('[data-ci-watch]').dataset.ciWatch);
      if (b('[data-ci-watch-member]')) { const x = b('[data-ci-watch-member]'); if (!pro()) return addWatch([{ kind: 'member', key: x.dataset.ciWatchMember, label: x.dataset.ciName }]); const on2 = (CI.watch || []).some(w => w.kind === 'member' && w.key === x.dataset.ciWatchMember); return (on2 ? removeWatch('member', x.dataset.ciWatchMember) : addWatch([{ kind: 'member', key: x.dataset.ciWatchMember, label: x.dataset.ciName }])).then(() => openMember(x.dataset.ciWatchMember, x.dataset.ciName)); }
      if (b('[data-ci-watch-holdings]')) return $('ci-w-holdings').click();
      if (b('[data-ci-follow-fund]')) { const x = b('[data-ci-follow-fund]'); return toggleFund(x.dataset.ciFollowFund, x.dataset.ciName).then(drawHoldings); }
      if (b('[data-ci-autowatch]')) return setAutoWatch(b('[data-ci-autowatch]').checked);
      if (b('[data-ci-close]')) { CI.detail = null; return drawDetail(); }
      if (b('[data-ci-member-close]')) return $('ci-con-clear').click();
      if (b('[data-ci-member]')) { const x = b('[data-ci-member]'); return openMember(x.dataset.ciMember, x.dataset.ciName); }
      if (b('[data-ci-sym]')) { const s = b('[data-ci-sym]').dataset.ciSym; if (s) openDetail(s); }
    }));
  }

  let lastUid;
  function userChanged() {
    const uid = userId();
    if (uid === lastUid) { if (state.activeTab === 'ci-watch') drawWatch(); return; } // plan change only
    lastUid = uid;
    CI.watch = null; CI.watchUser = null; CI.alerts = []; CI.alertsUser = null;
    if (userId()) { loadAlerts(true); loadWatch(true); }
    else { renderNotifBadge(); drawWatch(); }
  }

  return { render, bind, openDetail, openMember, notifications, markRead, markUnread, loadAlerts, userChanged, isPro: pro, refreshAlerts: () => loadAlerts(true),
    toggleFund, isFollowing, loadWatch, watchList: () => CI.watch, removeAlerts };
})();
