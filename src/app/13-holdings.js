// --- Add a holding ---
const hd = (id) => document.getElementById(`hd-${id}`);
let hdTicker = '';
async function pickHolding(sym) {
  hdTicker = sym;
  hd('ticker').value = sym;
  const label = () => { const m = getMeta(sym); return `${m.name && m.name !== sym ? `${m.name.replace(/\.$/, '')}. ` : ''}${m.live ? `Price now ${fmtPx(m.price)}` : ''}`; };
  hd('picked').textContent = label() || 'Looking up the price…';
  if (!getMeta(sym).live) await MarketClient.fetchQuotes([sym], { silent: true });
  if (hdTicker !== sym) return;
  hd('picked').textContent = getMeta(sym).live ? label() : `No price found for ${sym}. Check the symbol, or enter the price you paid to add it anyway.`;
}
// Buy-date estimate: find the stretches when the stock traded near the price paid.
// Yahoo prices are split-adjusted, so with split events we also check the price as it
// was at the time (what people remember), and keep both readings apart.
function guessBuySpans(bars, splits, price, today) {
  const sp = (splits || []).filter(x => x && x.date && x.ratio > 0 && x.ratio !== 1);
  const factorAt = (d) => sp.reduce((f, x) => (x.date > d ? f * x.ratio : f), 1);
  const ok = (bars || []).filter(b => b && b.date <= today && Number.isFinite(b.close) && b.close > 0);
  const scan = (raw) => {
    const hits = [];
    ok.forEach((b, i) => {
      const f = raw ? factorAt(b.date) : 1;
      const lo = (b.low > 0 ? b.low : b.close) * f, hi = (b.high > 0 ? b.high : b.close) * f;
      // A little slack: an average price can sit just outside any one week's range.
      if (price >= lo * 0.97 && price <= hi * 1.03) hits.push({ i, b, px: b.close * f });
    });
    const groups = [];
    hits.forEach(h => { const g = groups[groups.length - 1]; if (g && h.i - g[g.length - 1].i <= 3) g.push(h); else groups.push([h]); });
    return groups.map(g => {
      const best = g.reduce((a, h) => (Math.abs(h.px - price) < Math.abs(a.px - price) ? h : a));
      const pxs = g.map(h => h.px);
      return { from: g[0].b.date, to: g[g.length - 1].b.date, weeks: g.length, pick: best.b.date > today ? today : best.b.date, low: Math.min(...pxs), high: Math.max(...pxs), raw };
    });
  };
  const adj = scan(false);
  const raw = sp.length ? scan(true).filter(r => !adj.some(a => a.from === r.from && a.to === r.to)) : [];
  const all = [...raw, ...adj];
  const top = [...all].sort((a, b) => b.weeks - a.weeks).slice(0, 4).sort((a, b) => (a.from < b.from ? 1 : -1));
  const closes = ok.map(b => b.close);
  return { spans: top, more: all.length - top.length, splits: sp, first: ok[0]?.date || null, maxAdj: closes.length ? Math.max(...ok.map(b => (b.high > 0 ? b.high : b.close))) : null, minAdj: closes.length ? Math.min(...ok.map(b => (b.low > 0 ? b.low : b.close))) : null };
}
const monthLabel = (d) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' });
const dayLabel = (d) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
let hdGuessSeq = 0;
async function guessBuyDate() {
  const box = hd('guess');
  const ticker = (hdTicker || hd('ticker').value).trim().toUpperCase().replace(/[^A-Z0-9.\-]/g, '');
  const price = parseFloat(hd('price').value);
  const show = (html) => { box.innerHTML = html; box.classList.remove('hidden'); };
  if (!ticker) { show('<p class="fx-muted">Choose the stock first.</p>'); hd('ticker').focus(); return; }
  if (!(price > 0)) { show('<p class="fx-muted">Enter your average price paid first. We use it to find when the stock traded at that price.</p>'); hd('price').focus(); return; }
  const seq = ++hdGuessSeq;
  show(`<p class="fx-muted">Looking through ${escapeHtml(ticker)}'s price history…</p>`);
  const ser = (await MarketClient.fetchHistory([ticker], 'max', '1wk'))[ticker];
  if (seq !== hdGuessSeq) return;
  if (!isRealSeries(ser)) { show(`<p class="fx-muted">We couldn't load ${escapeHtml(ticker)}'s price history right now. Try again in a moment, or leave the date blank.</p>`); return; }
  const g = guessBuySpans(ser.bars, ser.splits, price, TODAY_STR);
  const splitNote = g.splits.length ? `<p class="mt-2 fx-muted">${escapeHtml(ticker)} has split ${g.splits.length === 1 ? 'once' : `${g.splits.length} times`} (${g.splits.map(x => `${x.ratio >= 1 ? `${+x.ratio.toFixed(2)}-for-1` : `1-for-${+(1 / x.ratio).toFixed(2)}`} in ${x.date.slice(0, 4)}`).join(', ')}). Brokers usually show your price after splits; periods marked "before split" match the price as it was back then.</p>` : '';
  if (!g.spans.length) {
    const why = g.maxAdj && price > g.maxAdj * 1.03 && !g.splits.length ? `${fmtPx(price)} is above any price ${escapeHtml(ticker)} has traded at since ${monthLabel(g.first)}.`
      : g.minAdj && price < g.minAdj * 0.97 && !g.splits.length ? `${fmtPx(price)} is below any price ${escapeHtml(ticker)} has traded at since ${monthLabel(g.first)}.`
      : `${escapeHtml(ticker)} never traded near ${fmtPx(price)} in the history we have.`;
    show(`<p class="fx-muted">${why} Check the price is per share, not the total you paid. If the stock split since you bought, use the price your broker shows today.</p>${splitNote}`);
    return;
  }
  const stretchWord = g.spans.length === 1 ? 'one stretch' : `${g.spans.length} stretches`;
  show(`<p class="font-semibold text-slate-800 dark:text-slate-100">${escapeHtml(ticker)} traded near ${fmtPx(price)} in ${stretchWord}${g.more > 0 ? ` (plus ${g.more} shorter)` : ''}. Pick the one that sounds right:</p>
    <div class="mt-2 grid gap-1.5">${g.spans.map(x => `<button type="button" data-hd-pick="${x.pick}" class="w-full text-left px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:border-slate-400 dark:hover:border-slate-500 flex items-center justify-between gap-3"><span><span class="font-semibold text-slate-900 dark:text-white">${x.from.slice(0, 7) === x.to.slice(0, 7) ? monthLabel(x.from) : `${monthLabel(x.from)} – ${monthLabel(x.to)}`}</span>${x.raw ? ' <span class="text-[11px] px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-700 dark:text-amber-300 font-semibold">before split</span>' : ''}<span class="block fx-muted">${x.weeks} week${x.weeks === 1 ? '' : 's'} · traded ${fmtPx(x.low)}–${fmtPx(x.high)}</span></span><span class="font-mono fx-muted whitespace-nowrap">${dayLabel(x.pick)}</span></button>`).join('')}</div>
    <p class="mt-2 fx-muted">If you bought in several rounds, pick when you bought the most.</p>${splitNote}`);
}
// Steps: 1 stock (+account), 2 shares, 3 date, 4 price. "Show all fields" switches to the classic form.
const hdStep = { on: true, i: 1 };
function hdShowStep(i) {
  const f = document.getElementById('holding-form');
  hdStep.on = state.settings.holdingSteps !== false;
  hdStep.i = Math.min(4, Math.max(1, i));
  f.classList.toggle('hd-steps', hdStep.on);
  f.classList.toggle('hd-first', hdStep.i === 1);
  f.classList.toggle('hd-last', hdStep.i === 4);
  f.querySelectorAll('[data-hd-step]').forEach(el => el.classList.toggle('hd-on', Number(el.dataset.hdStep) === hdStep.i));
  document.getElementById('hd-step-label').textContent = `Step ${hdStep.i} of 4`;
  document.getElementById('hd-step-bar').style.width = `${hdStep.i * 25}%`;
  hd('save').textContent = hdStep.on ? 'Save holding' : 'Save';
  hd('err').classList.add('hidden');
  if (hdStep.on) setTimeout(() => hd(['ticker', 'shares', 'date', 'price'][hdStep.i - 1]).focus(), 20);
}
function hdNext() {
  const fail = (msg, at) => { hd('err').textContent = msg; hd('err').classList.remove('hidden'); hd(at).focus(); };
  if (hdStep.i === 1) {
    const t = hd('ticker').value.trim();
    if (!t || /\s/.test(t)) return fail('Choose a stock or fund from the list, or type its symbol.', 'ticker');
    if (!hdTicker || hdTicker !== t.toUpperCase()) pickHolding(t.toUpperCase().replace(/[^A-Z0-9.\-]/g, ''));
  }
  if (hdStep.i === 2 && !(parseFloat(hd('shares').value) > 0)) return fail('Enter how many shares you own.', 'shares');
  if (hdStep.i === 3 && hd('date').value > TODAY_STR) return fail('The date bought can\'t be in the future.', 'date');
  hdShowStep(hdStep.i + 1);
}
window.openHoldingModal = function openHoldingModal(sym = '') {
  hdGuessSeq++;
  hd('guess').classList.add('hidden'); hd('guess').innerHTML = '';
  ['ticker', 'shares', 'price', 'date'].forEach(k => { hd(k).value = ''; });
  hdTicker = '';
  hd('price-hint').textContent = 'Optional. Leave it blank and Folio uses the closing price on the day you bought, or today\'s price.';
  hd('picked').textContent = '';
  hd('err').classList.add('hidden');
  hd('date').max = TODAY_STR;
  hd('account').innerHTML = accountOptions(defaultAccountId());
  document.getElementById('hd-account-wrap').classList.toggle('hidden', state.accounts.length < 2 && state.settings.holdingSteps !== false);
  document.getElementById('holding-modal').classList.remove('hidden');
  if (sym) pickHolding(sym);
  hdShowStep(sym ? 2 : 1);
  if (state.settings.holdingSteps === false) setTimeout(() => hd(sym ? 'shares' : 'ticker').focus(), 30);
};
let hdBusy = false;
async function submitHolding(again) {
  if (hdBusy) return;
  const ticker = hd('ticker').value.trim().toUpperCase().replace(/[^A-Z0-9.\-]/g, '');
  const shares = parseFloat(hd('shares').value), typed = parseFloat(hd('price').value), date = hd('date').value;
  const fail = (msg, at) => { if (hdStep.on) hdShowStep({ ticker: 1, shares: 2, date: 3, price: 4 }[at]); hd('err').textContent = msg; hd('err').classList.remove('hidden'); hd(at).focus(); };
  if (!ticker || /\s/.test(hd('ticker').value.trim())) return fail('Choose a stock or fund from the list, or type its symbol.', 'ticker');
  if (!(shares > 0)) return fail('Enter how many shares you own.', 'shares');
  if (hd('price').value && !(typed > 0)) return fail('Enter a price above zero, or leave it blank.', 'price');
  if (date && date > TODAY_STR) return fail('The date bought can\'t be in the future.', 'date');
  hd('err').classList.add('hidden');
  hdBusy = true;
  const saveBtn = hd('save'), saveLabel = saveBtn.textContent;
  saveBtn.disabled = true; saveBtn.textContent = 'Saving…';
  let price = typed, note = '';
  try {
    if (!getMeta(ticker).live) await MarketClient.fetchQuotes([ticker], { silent: true });
    if (!(price > 0)) {
      if (date) {
        const ser = (await MarketClient.fetchHistory([ticker], date >= shiftDate(TODAY_STR, { years: -2, days: 3 }) ? '2y' : '5y', '1d'))[ticker];
        const bar = isRealSeries(ser) && ser.bars[0].date <= date ? ser.bars.filter(b => b.date <= date).pop() : null;
        if (bar) { price = bar.close; note = ` Used the closing price on ${fullDate(bar.date)}, ${fmtPx(price)}, as what you paid.`; }
      } else if (getMeta(ticker).live) { price = getMeta(ticker).price; note = ` Used today's price, ${fmtPx(price)}, as what you paid.`; }
    }
  } finally { hdBusy = false; saveBtn.disabled = false; saveBtn.textContent = saveLabel; }
  if (!(price > 0)) return fail('We couldn\'t find a price. Enter what you paid per share.', 'price');
  state.lastAccount = hd('account').value;
  logTrade({ ticker, action: 'Buy', shares, price: Number(price.toFixed(4)), date: date || TODAY_STR, dateUnknown: !date, account: hd('account').value, message: `Added ${fmtNum(shares)} ${ticker}.${note}` });
  fetchLiveStockPrices([ticker], { silent: true });
  if (again) { const acct = hd('account').value; window.openHoldingModal(); hd('account').value = acct; }
  else { document.getElementById('holding-modal').classList.add('hidden'); window.switchTab('top-holdings'); }
}

// --- Portfolios, examples and backups ---
window.isExamplePortfolio = () => Boolean(state.portfolios[state.activePortfolioId]?.example);
function openExample(key) {
  StorageEngine.save();
  state.portfolios[`example_${key}`] = { ...JSON.parse(JSON.stringify(PORTFOLIO_PRESETS[key])), id: `example_${key}` };
  switchPortfolio(`example_${key}`);
  window.switchTab('top-holdings');
}
function leaveExample() {
  const id = state.activePortfolioId;
  let mine = Object.values(state.portfolios).find(p => !p.example);
  if (!mine) mine = state.portfolios.main = blankPortfolio('main', DEFAULT_NAME);
  switchPortfolio(mine.id);
  delete state.portfolios[id];
  StorageEngine.save();
  populatePortfolioSelect();
  updateAll();
}
function downloadBackup() {
  StorageEngine.save();
  const profile = state.profile;
  const portfolios = Object.values(state.portfolios).filter(p => !p.example);
  const blob = new Blob([JSON.stringify({ app: 'folio', version: 1, exportedAt: new Date().toISOString(), profile, portfolios, watchlist: state.watchlist, notes: state.notes }, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `folio-backup-${TODAY_STR}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
// Backup files can come from anywhere, so every field is rebuilt rather than trusted.
function readBackup(text) {
  const data = JSON.parse(text);
  const sym = (s) => String(s || '').toUpperCase().replace(/[^A-Z0-9.\-]/g, '').slice(0, 12);
  const str = (s, n) => typeof s === 'string' ? s.slice(0, n) : '';
  const list = (Array.isArray(data?.portfolios) ? data.portfolios : []).map((p, i) => {
    const ids = {};
    const accounts = (Array.isArray(p?.accounts) ? p.accounts : []).map((a, n) => {
      ids[a?.id] = `acct_r${n}`;
      return { id: `acct_r${n}`, name: str(a?.name, 40) || 'Account', type: Object.hasOwn(ACCOUNT_TYPES, a?.type) ? a.type : 'other' };
    });
    const transactions = (Array.isArray(p?.transactions) ? p.transactions : []).map((t, n) => ({
      id: n + 1, ticker: sym(t?.ticker), date: parseTradeDate(t?.date) || TODAY_STR, ...(t?.dateUnknown || !parseTradeDate(t?.date) ? { dateUnknown: true } : {}),
      action: t?.action === 'Sell' ? 'Sell' : 'Buy', shares: Number(t?.shares), price: Number(t?.price), account: ids[t?.account] || 'acct_r0', collapsed: true
    })).filter(t => t.ticker && t.shares > 0 && Number.isFinite(t.shares) && t.price >= 0 && Number.isFinite(t.price));
    const held = new Set(transactions.map(t => t.ticker));
    const picked = Array.isArray(p?.selectedTickers) ? p.selectedTickers.map(sym).filter(s => held.has(s)) : [];
    return {
      id: `restored_${Date.now().toString(36)}_${i}`, name: str(p?.name, 60) || 'Restored portfolio',
      accounts: accounts.length ? accounts : [{ ...defaultAccounts()[0], id: 'acct_r0' }], transactions,
      selectedTickers: picked.length ? picked : [...held],
      customSectors: Object.fromEntries(Object.entries(p?.customSectors || {}).filter(([k, v]) => held.has(sym(k)) && SECTOR_LIST.includes(v))),
      targetWeights: Object.fromEntries(Object.entries(p?.targetWeights || {}).filter(([k, v]) => held.has(sym(k)) && Number.isFinite(v)))
    };
  });
  if (!list.length) throw new Error('no portfolios');
  return {
    portfolios: list,
    watchlist: (Array.isArray(data.watchlist) ? data.watchlist : []).map(w => ({ ticker: sym(w?.ticker), targetPrice: Number(w?.targetPrice) || 0, ...(Number(w?.alertAbove) > 0 ? { alertAbove: Number(w.alertAbove) } : {}) })).filter(w => w.ticker),
    notes: Object.fromEntries(Object.entries(data.notes || {}).filter(([k, v]) => sym(k) === k && typeof v === 'string')),
    profile: Object.fromEntries([['displayName', 60], ['handle', 40], ['bio', 400], ['tags', 200]].map(([k, n]) => [k, str(data.profile?.[k], n)]))
  };
}
function restoreBackup(text) {
  let b;
  try { b = readBackup(text); } catch { window.showToast('That file isn\'t a Folio backup.', 'error'); return; }
  StorageEngine.save();
  b.portfolios.forEach(p => { state.portfolios[p.id] = p; });
  b.watchlist.forEach(w => { if (!state.watchlist.some(x => x.ticker === w.ticker)) state.watchlist.push(w); });
  state.notes = { ...b.notes, ...state.notes };
  Object.entries(b.profile).forEach(([k, v]) => { if (!state.profile[k]) state.profile[k] = v; });
  // An untouched starter portfolio would only be clutter next to the restored ones.
  const from = state.portfolios[state.activePortfolioId];
  switchPortfolio(b.portfolios[0].id);
  if (!from.example && !from.transactions.length) { delete state.portfolios[from.id]; StorageEngine.save(); populatePortfolioSelect(); updateAll(); }
  window.cloudSync.queue(b.portfolios.map(p => p.id));
  window.switchTab('top-holdings');
  window.showToast(`Restored ${b.portfolios.length === 1 ? `"${b.portfolios[0].name}"` : `${b.portfolios.length} portfolios`}.`);
}

function bindAccounts() {
  const on = (id, ev, fn) => document.getElementById(id).addEventListener(ev, fn);
  document.getElementById('ac-type').innerHTML = Object.entries(ACCOUNT_TYPES).map(([k, t]) => `<option value="${k}">${t.label}</option>`).join('');
  document.getElementById('th-quarter-select').innerHTML = [8, 7, 6, 5, 4].map(i => `<option value="${QUARTER_LABELS[i]}">${i === 8 ? 'Today' : `End of ${QUARTER_LABELS[i]}`}</option>`).join('');
  document.getElementById('struct-quarter-select').innerHTML = [8, 7, 6, 5, 4].map(i => `<option value="${i}">${QUARTER_LABELS[i]}${i === 8 ? ' · latest' : ''}</option>`).join('');

  document.addEventListener('click', (e) => {
    if (e.target.closest('[data-open-accounts]')) return openAccountsModal();
    if (e.target.closest('[data-open-shot]')) return window.openImportModal({ screenshot: true });
    const close = e.target.closest('[data-close-modal]');
    if (close) close.closest('[role="dialog"]').classList.add('hidden');
    if (['holding-modal', 'accounts-modal'].includes(e.target.id)) e.target.classList.add('hidden');
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') ['holding-modal', 'accounts-modal'].forEach(id => document.getElementById(id).classList.add('hidden')); });
  ['account-chips', 'ov-accounts'].forEach(id => on(id, 'click', (e) => { const b = e.target.closest('[data-account]'); if (b) setAccountView(b.dataset.account); }));
  ['ov-holdings', 'th-table-body'].forEach(id => on(id, 'click', (e) => { const b = e.target.closest('[data-sym]'); if (b) window.openStock(b.dataset.sym); }));
  // Share-history breakdown: one floating panel, placed above the hovered or focused bars.
  const qhTip = document.createElement('div');
  qhTip.className = 'folio-chart-tip !fixed !text-[11px] !px-3 !py-2.5 !rounded-lg space-y-1';
  qhTip.style.opacity = '0';
  qhTip.setAttribute('role', 'tooltip');
  document.body.appendChild(qhTip);
  const showQh = (el) => {
    const html = el && qhTips.get(el.dataset.qh);
    if (!html) return;
    qhTip.innerHTML = html;
    const r = el.getBoundingClientRect(), t = qhTip.getBoundingClientRect();
    const left = Math.min(window.innerWidth - t.width - 8, Math.max(8, r.left + r.width / 2 - t.width / 2));
    const top = r.top - t.height - 8 < 8 ? r.bottom + 8 : r.top - t.height - 8;
    qhTip.style.left = `${left}px`;
    qhTip.style.top = `${top}px`;
    qhTip.style.opacity = '1';
  };
  const hideQh = () => { qhTip.style.opacity = '0'; };
  const body = document.getElementById('th-table-body');
  body.addEventListener('mouseover', (e) => { const el = e.target.closest('[data-qh]'); el ? showQh(el) : hideQh(); });
  body.addEventListener('mouseleave', hideQh);
  body.addEventListener('focusin', (e) => showQh(e.target.closest('[data-qh]')));
  body.addEventListener('focusout', hideQh);
  window.addEventListener('scroll', hideQh, { passive: true });
  on('th-head', 'click', (e) => {
    const k = e.target.closest('[data-sort]')?.dataset.sort;
    if (!k) return;
    if (state.sortKey === k) state.sortDir = state.sortDir === 'desc' ? 'asc' : 'desc';
    else { state.sortKey = k; state.sortDir = k === 'ticker' ? 'asc' : 'desc'; }
    updateAll();
    document.querySelector(`#th-head [data-sort="${k}"]`).focus();
  });

  on('gs-accounts', 'click', (e) => {
    const type = e.target.closest('[data-type]')?.dataset.type;
    if (!type) return;
    const has = state.accounts.filter(a => a.type === type);
    if (!has.length) addAccount(type);
    else if (state.accounts.length > has.length) state.accounts = state.accounts.filter(a => a.type !== type);
    else { window.showToast('Keep at least one account.'); return; }
    window.markPortfolioUnsaved();
    updateAll();
    document.querySelector(`#gs-accounts [data-type="${type}"]`).focus();
  });
  ['gs-add', 'ea-add', 'btn-add-holding'].forEach(id => on(id, 'click', () => window.openHoldingModal()));
  on('gs-import', 'click', () => window.openImportModal());
  on('gs-shot', 'click', () => window.openImportModal({ screenshot: true }));
  on('ea-all', 'click', () => setAccountView('all'));
  document.querySelectorAll('[data-example]').forEach(b => b.addEventListener('click', () => { openExample(b.dataset.example); if (b.dataset.exampleTab) window.switchTab(b.dataset.exampleTab); window.scrollTo(0, 0); }));
  on('wl-start', 'click', () => { setupFlow.started = true; updateAll(); window.scrollTo(0, 0); });
  document.querySelectorAll('[data-wl-tab]').forEach(b => b.addEventListener('click', () => { window.switchTab(b.dataset.wlTab); window.scrollTo(0, 0); }));
  on('btn-leave-example', 'click', leaveExample);

  ['gs-restore', 'btn-restore-backup'].forEach(id => on(id, 'click', () => document.getElementById('backup-file').click()));
  on('btn-download-backup', 'click', downloadBackup);
  on('backup-file', 'change', async (e) => {
    const f = e.target.files[0];
    e.target.value = '';
    if (!f) return;
    restoreBackup(await f.text());
  });

  on('accounts-list', 'change', (e) => {
    const id = e.target.closest('[data-acct]')?.dataset.acct, f = e.target.dataset.f, a = state.accounts.find(x => x.id === id);
    if (!a || !f) return;
    if (f === 'merge') { if (e.target.value) removeAccount(id, e.target.value); return; }
    if (f === 'name') a.name = e.target.value.trim() || ACCOUNT_TYPES[a.type].label;
    if (f === 'type') { if (a.name === ACCOUNT_TYPES[a.type].label) a.name = ACCOUNT_TYPES[e.target.value].label; a.type = e.target.value; }
    accountsChanged();
  });
  on('accounts-list', 'click', (e) => { if (e.target.dataset.f === 'remove') removeAccount(e.target.closest('[data-acct]').dataset.acct); });
  on('accounts-add', 'submit', (e) => {
    e.preventDefault();
    addAccount(document.getElementById('ac-type').value, document.getElementById('ac-name').value);
    document.getElementById('ac-name').value = '';
    accountsChanged();
  });

  bindStockAutocomplete({ inputEl: hd('ticker'), dropdownEl: hd('dropdown'), onSelect: (s) => {
    pickHolding(s);
    // With one account there's nothing else on step 1, so move straight on.
    if (hdStep.on && hdStep.i === 1 && state.accounts.length < 2) hdShowStep(2); else hd('shares').focus();
  } });
  on('hd-next', 'click', hdNext);
  on('hd-back', 'click', () => hdShowStep(hdStep.i - 1));
  on('hd-nodate', 'click', () => { hd('date').value = ''; hdShowStep(4); hd('price-hint').textContent = 'Enter roughly what you paid, then tap the link below to estimate when you bought it.'; });
  on('hd-classic', 'click', () => {
    state.settings = { ...state.settings, holdingSteps: false };
    StorageEngine.save();
    document.getElementById('hd-account-wrap').classList.remove('hidden');
    hdShowStep(1); hd('ticker').focus();
  });
  hd('account').closest('form').addEventListener('input', () => hd('err').classList.add('hidden'));
  hd('ticker').addEventListener('input', () => { hdTicker = ''; hd('picked').textContent = ''; });
  on('hd-guess-btn', 'click', guessBuyDate);
  ['ticker', 'price'].forEach(k => hd(k).addEventListener('input', () => { if (!hd('guess').classList.contains('hidden') && hd('guess').querySelector('[data-hd-pick]')) { hdGuessSeq++; hd('guess').classList.add('hidden'); } }));
  hd('guess').addEventListener('click', (e) => {
    const b = e.target.closest('[data-hd-pick]'); if (!b) return;
    hd('date').value = b.dataset.hdPick;
    hd('guess').querySelectorAll('[data-hd-pick]').forEach(x => ['!border-slate-900', 'dark:!border-white'].forEach(c => x.classList.toggle(c, x === b)));
    let n = hd('guess').querySelector('[data-hd-note]');
    if (!n) { n = document.createElement('p'); n.dataset.hdNote = ''; n.className = 'mt-2 font-medium text-slate-900 dark:text-white'; hd('guess').appendChild(n); }
    n.textContent = `Date set to ${dayLabel(b.dataset.hdPick)}, an estimate. You can change it any time in Transactions.`;
  });
  on('holding-form', 'submit', (e) => {
    e.preventDefault();
    // Enter on an earlier step means "Continue", not "Save".
    if (hdStep.on && hdStep.i < 4) return hdNext();
    submitHolding(e.submitter?.value === 'another');
  });

  on('btn-advanced', 'click', () => {
    state.settings.advanced = !state.settings.advanced;
    StorageEngine.save();
    renderNavGroups();
    if (!state.settings.advanced && ADVANCED_TABS.has(state.activeTab)) window.switchTab('top-holdings'); else syncNavigation(state.activeTab);
  });
}

function bindResearchAndNav() {
  const on = (id, ev, fn) => document.getElementById(id).addEventListener(ev, fn);

  document.querySelectorAll('.tab-btn').forEach(b => {
    b.dataset.label = [...b.childNodes].filter(n => n.nodeType === 3).map(n => n.textContent.trim()).join(' ').trim();
  });
  renderNavGroups();
  on('gs-guided', 'click', () => { state.settings = { ...state.settings, setupSteps: true, setupDone: false }; StorageEngine.save(); updateAll(); });
  on('nav-groups', 'click', (e) => {
    const b = e.target.closest('[data-group]');
    if (b && b.getAttribute('aria-pressed') !== 'true') window.switchTab(NAV_GROUPS[b.dataset.group][0]);
  });
  // The section menu on phones and tablets
  const pick = document.getElementById('nav-pick'), pickMenu = document.getElementById('nav-pick-menu');
  const showPick = (open) => { pickMenu.classList.toggle('hidden', !open); pick.setAttribute('aria-expanded', String(open)); if (open) (pickMenu.querySelector('[aria-checked="true"]') || pickMenu.firstElementChild).focus({ preventScroll: true }); };
  pick.addEventListener('click', (e) => { e.stopPropagation(); showPick(pickMenu.classList.contains('hidden')); });
  document.addEventListener('click', (e) => {
    if (pickMenu.classList.contains('hidden')) return;
    const b = e.target.closest('#nav-pick-menu button');
    if (!b && pickMenu.contains(e.target)) return;
    showPick(false);
    if (b?.dataset.group) { if (b.getAttribute('aria-checked') !== 'true') window.switchTab(NAV_GROUPS[b.dataset.group][0]); }
    else if (b) document.getElementById(b.dataset.navAct === 'more' ? 'btn-advanced' : 'btn-toggle-settings').click();
  });
  pick.parentElement.addEventListener('keydown', (e) => {
    if (pickMenu.classList.contains('hidden')) return;
    if (e.key === 'Escape') { e.stopPropagation(); showPick(false); pick.focus(); return; }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    const items = [...pickMenu.querySelectorAll('button')].filter(b => b.offsetParent), i = items.indexOf(document.activeElement);
    items[(i + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length]?.focus();
  });
  window.addEventListener('popstate', applyRoute);

  // Any element carrying data-sym inside these areas opens the research page.
  ['mk-indices', 'mk-sectors', 'rs-recents', 'rs-peers', 'sc-body'].forEach(id => on(id, 'click', (e) => {
    const star = e.target.closest('[data-watch]');
    if (star) {
      const s = star.dataset.watch;
      if (state.watchlist.some(w => w.ticker === s)) window.removeWatchlistTicker(s); else window.addWatchlistTicker(s);
      return;
    }
    const b = e.target.closest('[data-sym]');
    if (b) window.openStock(b.dataset.sym);
  }));
  on('mk-sector-range', 'click', (e) => { const b = e.target.closest('[data-v]'); if (!b) return; mkSectorKey = b.dataset.v; pressGroup(e.currentTarget, mkSectorKey); drawMarketOverview(); });

  // Screener
  document.getElementById('sc-sector').innerHTML = '<option value="">All sectors</option>' + SECTOR_LIST.map(s => `<option>${escapeHtml(s)}</option>`).join('');
  on('sc-presets', 'click', (e) => { const b = e.target.closest('[data-v]'); if (b) { SC.preset = b.dataset.v; drawScreener(); } });
  on('sc-head', 'click', (e) => {
    const b = e.target.closest('[data-sort]'); if (!b) return;
    const k = b.dataset.sort;
    if (SC.sort === k) SC.dir *= -1; else { SC.sort = k; SC.dir = k === 'symbol' ? 1 : -1; }
    drawScreener();
    document.querySelector(`#sc-head [data-sort="${k}"]`).focus();
  });
  on('sc-text', 'input', (e) => { SC.text = e.target.value.trim(); drawScreener(); });
  on('sc-sector', 'change', (e) => { SC.sector = e.target.value; drawScreener(); });
  on('sc-minret', 'input', (e) => { const v = parseFloat(e.target.value); SC.minRet = Number.isFinite(v) ? v : null; drawScreener(); });
  on('sc-reset', 'click', () => {
    Object.assign(SC, { preset: 'all', text: '', sector: '', minRet: null, sort: 'y1', dir: -1 });
    SC.failed.clear();
    ['sc-text', 'sc-sector', 'sc-minret'].forEach(id => { document.getElementById(id).value = ''; });
    renderScreener();
  });
  on('sc-csv', 'click', () => {
    const pct = (v) => v == null ? '' : (v * 100).toFixed(2);
    downloadCsv('folio_screener.csv', ['Ticker', 'Name', 'Sector', 'Price', 'Day %', '1M %', 'YTD %', '1Y %', 'Yield %', 'Volatility %'],
      screenerRows().map(r => [r.symbol, getMeta(r.symbol).name, getMeta(r.symbol).sector, r.price.toFixed(2), pct(r.d1), pct(r.m1), pct(r.ytd), pct(r.y1), pct(r.yield), pct(r.vol)]));
  });

  // Research
  bindStockAutocomplete({ inputEl: rsEl('search'), dropdownEl: rsEl('search-dropdown'), onSelect: (s) => { rsEl('search').value = ''; window.openStock(s); } });
  bindStockAutocomplete({
    inputEl: rsEl('compare-input'), dropdownEl: rsEl('compare-dropdown'),
    onSelect: (s) => {
      rsEl('compare-input').value = '';
      if (s === RS.sym || RS.compare.includes(s)) return;
      if (RS.compare.length >= 3) { window.showToast('Compare up to three tickers at once.', 'error'); return; }
      RS.compare.push(s);
      drawRsChart();
    }
  });
  on('rs-legend', 'click', (e) => { const b = e.target.closest('[data-uncompare]'); if (b) { RS.compare = RS.compare.filter(s => s !== b.dataset.uncompare); drawRsChart(); } });
  ['range', 'type', 'pane'].forEach(k => on('rs-' + k, 'click', (e) => {
    const b = e.target.closest('[data-v]'); if (!b) return;
    RS[k] = b.dataset.v;
    pressGroup(rsEl(k), RS[k]);
    if (k !== 'range') return drawRsChart();
    // Five years needs its own fetch; every other range is a window on the two-year daily history.
    if ((RS.range === '5y') !== (RS.rawSpan === '5y')) return renderResearch();
    rsRollUp(); drawRsChart();
  }));
  on('rs-interval', 'click', (e) => {
    const b = e.target.closest('[data-v]'); if (!b || b.disabled) return;
    RS.interval = b.dataset.v;
    if (RS.raw?.length) { rsRollUp(); drawRsChart(); }
  });
  const syncOv = () => rsEl('overlays').querySelectorAll('[data-ov]').forEach(b => b.setAttribute('aria-pressed', String(RS.ov[b.dataset.ov])));
  syncOv();
  on('rs-overlays', 'click', (e) => { const b = e.target.closest('[data-ov]'); if (!b) return; RS.ov[b.dataset.ov] = !RS.ov[b.dataset.ov]; syncOv(); drawRsChart(); });
  on('rs-chart', 'keydown', (e) => {
    if (!RS.view || !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
    e.preventDefault();
    const n = RS.view.n, at = RS.cursor == null ? n - 1 : Math.min(RS.cursor, n - 1);
    RS.view.moveTo(e.key === 'Home' ? 0 : e.key === 'End' ? n - 1 : Math.max(0, Math.min(n - 1, at + (e.key === 'ArrowLeft' ? -1 : 1))));
  });
  on('rs-chart', 'focus', () => rsEl('readout').setAttribute('aria-live', 'polite'));
  on('rs-chart', 'blur', () => rsEl('readout').setAttribute('aria-live', 'off'));
  on('rs-more', 'click', (e) => e.currentTarget.setAttribute('aria-expanded', String(document.getElementById('rs-tools').classList.toggle('is-open'))));
  on('rs-table-btn', 'click', () => { RS.table = !RS.table; drawRsTable(); });
  on('rs-csv', 'click', () => { if (RS.view) downloadCsv(`${RS.sym}_${RS.range}_${RS.barsInterval || '1d'}${RS.chartReal ? '' : '_simulated'}.csv`, ['Date', 'Open', 'High', 'Low', 'Close', 'Volume'], RS.view.rows.map(b => [b.date, b.open, b.high, b.low, b.close, b.volume])); });
  on('rs-watch', 'click', () => { if (state.watchlist.some(w => w.ticker === RS.sym)) window.removeWatchlistTicker(RS.sym); else window.addWatchlistTicker(RS.sym); });
  on('rs-add-bt', 'click', () => { window.switchTab('backtester'); window.addBtTicker(RS.sym); });
  on('rs-link', 'click', async () => {
    const url = `${location.origin}${location.pathname}${routeFor('research')}`;
    try { await navigator.clipboard.writeText(url); window.showToast(`Link to ${RS.sym} copied.`); } catch { window.showToast(url); }
  });
  const reload = () => { Object.keys(state.historyCache).filter(k => k.startsWith(`${RS.sym}:`)).forEach(k => delete state.historyCache[k]); renderResearch(true); };
  on('rs-refresh', 'click', reload);
  on('rs-retry', 'click', reload);
  on('rs-al-low', 'change', (e) => setResearchAlert('targetPrice', e.target.value));
  on('rs-al-high', 'change', (e) => setResearchAlert('alertAbove', e.target.value));
  on('rs-notes', 'input', (e) => {
    const v = e.target.value;
    if (v.trim()) state.notes[RS.sym] = v; else delete state.notes[RS.sym];
    StorageEngine.save();
    rsEl('notes-status').textContent = 'Saved in this browser';
  });

  // Ticket
  const clearErr = () => { rsEl('ticket-err').classList.add('hidden'); drawRsTicket(); };
  on('rs-side', 'click', (e) => { const b = e.target.closest('[data-v]'); if (b) { RS.side = b.dataset.v; clearErr(); } });
  on('rs-qty-mode', 'click', () => { RS.dollars = !RS.dollars; rsEl('qty').value = ''; clearErr(); rsEl('qty').focus(); });
  ['rs-qty', 'rs-px', 'rs-date'].forEach(id => on(id, 'input', clearErr));
  on('rs-acct', 'change', clearErr);
  on('rs-quick', 'click', (e) => {
    const b = e.target.closest('[data-q]'); if (!b) return;
    const q = Number(b.dataset.q);
    if (RS.side === 'Sell') { RS.dollars = false; rsEl('qty').value = Number((readTicket().held * q).toFixed(4)); } else rsEl('qty').value = q;
    clearErr();
  });
  on('rs-ticket', 'submit', (e) => {
    e.preventDefault();
    const t = readTicket();
    rsEl('ticket-err').textContent = t.error;
    rsEl('ticket-err').classList.toggle('hidden', !t.error);
    if (t.error) return;
    rsEl('qty').value = '';
    logTrade({ ticker: RS.sym, action: RS.side, shares: t.shares, price: t.price, date: t.date, account: t.account });
    drawRsChart();
  });

  // Mobile navigation
  if (matchMedia('(max-width: 639px)').matches) document.getElementById('global-stock-search').placeholder = 'Search'; // the full hint is cut off in the narrow bar
  document.querySelectorAll('[data-mnav]').forEach(b => b.addEventListener('click', () => {
    const to = b.dataset.mnav;
    if (to === 'search') window.openCmdk();
    else if (to === 'menu') document.getElementById('menu-modal').classList.remove('hidden');
    else { window.switchTab(to); window.scrollTo({ top: to === 'top-holdings' || to === 'feed' ? 0 : document.getElementById('workspace-tabs').getBoundingClientRect().top + window.scrollY - 80 }); }
  }));
  on('menu-modal', 'click', (e) => {
    const to = e.target.closest('[data-menu]')?.dataset.menu;
    if (!to && e.target.id !== 'menu-modal') return;
    document.getElementById('menu-modal').classList.add('hidden');
    ({ profile: window.openProfileModal, avatar: () => window.switchTab('avatar'), alerts: window.openNotificationsModal, workspace: window.openMembershipModal, membership: () => window.switchTab('membership'), leaderboard: () => window.switchTab('leaderboard'), activity: openActivity, studio: () => window.switchTab('studio'), import: window.openImportModal, accounts: openAccountsModal, advanced: () => document.getElementById('btn-advanced').click() })[to]?.();
  });

  // Shortcuts
  on('btn-close-shortcuts', 'click', () => document.getElementById('shortcuts-modal').classList.add('hidden'));
  on('btn-open-shortcuts', 'click', () => document.getElementById('shortcuts-modal').classList.remove('hidden'));
  on('btn-stock-full', 'click', () => window.openStock(state.stockModalTicker));
  const dialogs = [...document.querySelectorAll('[role="dialog"]')];
  const openDialog = () => dialogs.find(d => !d.classList.contains('hidden'));
  document.addEventListener('keydown', (e) => {
    const dlg = openDialog();
    if (e.key === 'Escape') { ['menu-modal', 'shortcuts-modal'].forEach(id => document.getElementById(id).classList.add('hidden')); return; }
    if (e.key === 'Tab' && dlg) {
      const f = [...dlg.querySelectorAll('button, input, select, textarea, a[href]')].filter(x => !x.disabled && x.offsetParent !== null);
      if (!f.length) return;
      const first = f[0], last = f[f.length - 1];
      if (!dlg.contains(document.activeElement)) { e.preventDefault(); first.focus(); }
      else if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
      return;
    }
    if (dlg || e.ctrlKey || e.metaKey || e.altKey || /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName || '')) return;
    if (e.key === '?') document.getElementById('shortcuts-modal').classList.remove('hidden');
    else if (e.key === 'n' || e.key === 'N') { e.preventDefault(); window.openHoldingModal(); }
    else if (e.key === 'm') window.switchTab('watchlist');
    else if (e.key === 'p') window.switchTab('top-holdings');
    else if (e.key === 'h' || e.key === 'H') window.togglePrivacy();
  });
  // Move focus into a window when it opens and back to its opener when it closes.
  let opener = null;
  dialogs.forEach(d => {
    let wasOpen = !d.classList.contains('hidden');
    new MutationObserver(() => {
      const isOpen = !d.classList.contains('hidden');
      if (isOpen === wasOpen) return;
      wasOpen = isOpen;
      if (isOpen) {
        if (!dialogs.some(x => x.contains(document.activeElement))) opener = document.activeElement;
        if (!d.contains(document.activeElement)) d.querySelector('input:not([type=checkbox]):not([type=file]), button')?.focus();
      } else if (!openDialog() && opener?.isConnected && (document.activeElement === document.body || d.contains(document.activeElement))) opener.focus({ preventScroll: true });
    }).observe(d, { attributes: true, attributeFilter: ['class'] });
  });
}
