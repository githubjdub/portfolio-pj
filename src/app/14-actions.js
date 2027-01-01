// =========================================================================
// 6. GLOBAL ACTIONS & TAB SWITCHER (EXPOSED ON WINDOW)
// =========================================================================
function updateAll() {
  try {
    window.folioCI.holdingsChanged();
    const onPage = isAccountPage(state.activeTab);
    document.getElementById('command-header').classList.toggle('hidden', !backOf(state.activeTab));
    document.getElementById('workspace-nav').classList.toggle('hidden', onPage);
    document.documentElement.classList.toggle('is-new', !maybeSignedIn() && (!state.transactions.length || window.isExamplePortfolio()));
    // Home and You are drawn from the portfolio, like the tools.
    if (onPage && !['home', 'you'].includes(state.activeTab)) {
      document.getElementById('empty-state').classList.add('hidden');
      renderNotifBadge();
      if (waitForPage(state.activeTab)) return;
      if (state.activeTab === 'profile') renderProfileAccount();
      if (state.activeTab === 'inbox') { renderInbox(); window.folioCI.render('inbox'); window.folioFollowers.load(); window.folioDM.load(); }
      if (state.activeTab === 'syndicate') renderSyndicate();
      if (state.activeTab === 'search') renderSearch();
      if (state.activeTab === 'membership') renderMembership();
      if (state.activeTab === 'studio') renderStudio();
      if (state.activeTab === 'member') renderMember();
      if (state.activeTab === 'alert-settings') window.folioCI.render(state.activeTab);
      if (state.activeTab === 'cred-guide') renderCredGuide();
      if (state.activeTab === 'coins-guide') renderCoinsGuide();
      if (state.activeTab === 'leaderboard') renderLeaderboard();
      if (state.activeTab === 'post') renderThread();
      return;
    }
    const pData = computePortfolio();
    window.folioBadges?.claim(pData);
    renderKPIs(pData);
    syncAccountSelects();
    if (state.transactions.length) getRealPerformance();
    if (syncEmptyState()) return;
    if (waitForPage(state.activeTab)) return;
    if (askFirst(state.activeTab) && state.activeTab !== 'screener') return;   // the screener gets its prices in the meantime
    if (state.activeTab === 'home') renderHome(pData);
    if (state.activeTab === 'you') renderYou(pData);
    if (state.activeTab === 'holdings') renderTopHoldings(pData);
    if (state.activeTab === 'watchlist') renderWatchlist();
    if (state.activeTab === 'research' && RS.view) { drawRsHeader(); drawRsStats(); window.folioStockTalk.show(RS.sym); }
    if (state.activeTab === 'screener') renderScreener();
    if (state.activeTab === 'transactions') renderTransactions();
    if (state.activeTab === 'structure') renderStructure(pData);
    if (state.activeTab === 'performance') renderPerformance(pData);
    if (state.activeTab === 'arena') window.folioArena.render();
    if (state.activeTab === 'dividends') renderDividends(pData);
    if (state.activeTab === 'passive-income') renderPassiveIncome(pData);
    if (state.activeTab === 'tax-estimator') renderTaxEstimator();
    if (state.activeTab === 'tax-harvester') renderTaxHarvester(pData);
    if (state.activeTab === 'net-worth') renderNetWorth();
    if (state.activeTab === 'retirement') renderRetirement();
    if (state.activeTab === 'hedge-funds') renderHedgeFunds(pData);
    if (['ci-congress', 'ci-insiders', 'congress-insiders'].includes(state.activeTab)) window.folioCI.render(state.activeTab);
    if (state.activeTab === 'drip-sim') renderDripSimulator(pData);
    if (state.activeTab === 'retrospective') renderRetrospective();
    if (state.activeTab === 'backtester') renderBacktester(pData);
    if (state.activeTab === 'risk-corr') renderRiskCorrelation(pData);
    if (state.activeTab === 'mc-lab') { seedStartValue('mcl-start', pData.totalWithCash); document.getElementById('mcl-start-val').textContent = fmtUSD(Number(document.getElementById('mcl-start').value)); renderMonteCarloLab(pData); }
  } catch (err) {
    console.error('Folio render error:', err);
    window.showToast('Part of this page didn’t load. Refresh to try again.', 'error');
  }
}

function populatePortfolioSelect() {
  const sel = document.getElementById('select-saved-portfolio');
  if (!sel) return;
  sel.innerHTML = Object.values(state.portfolios).map(p =>
    `<option value="${escapeHtml(p.id)}">${escapeHtml(p.name + (window.cloudSync?.optionNote(p) || ''))}</option>`
  ).join('');
  sel.value = state.activePortfolioId;
}

function syncHeaderWithState() {
  const activeP = state.portfolios[state.activePortfolioId];
  const title = activeP ? activeP.name : DEFAULT_NAME;
  document.getElementById('input-portfolio-name').value = title;
  document.querySelectorAll('[data-pf-name]').forEach(el => { el.textContent = title; });
  document.getElementById('setting-include-divs').checked = Boolean(state.settings.includeDividends);
  document.getElementById('setting-provisional').checked = Boolean(state.settings.useProvisional);
  document.getElementById('setting-accounting').value = state.settings.accountingMethod || 'FIFO';
  document.getElementById('setting-rf-rate').value = Number(state.settings.rfRate || 4.0).toFixed(2);
  document.getElementById('perf-benchmark').value = state.perfBenchmark || 'SPY';
  document.getElementById('bt-dca').value = state.btDca || 0;
  populatePortfolioSelect();
}

function switchPortfolio(id) {
  StorageEngine.save();
  const target = state.portfolios[id];
  if (!target) return;
  state.activePortfolioId = id;
  openPortfolioData(target);
  state.btCustomWeights = null;
  state.harvestSelected.clear();
  syncHeaderWithState();
  StorageEngine.save();
  window.cloudSync.render();
  updateAll();
  fetchLiveStockPrices(window.getTrackedTickers(), { silent: true });
}

// talk, view: the open conversation in the Inbox, and which of its lists. Without them the Inbox opens as a plain list. view is also the
// part of a syndicate's page, which opens at its chat.
window.switchTab = function switchTab(tabId, { push = true, talk = '', view = '' } = {}) {
  const y = window.scrollY;
  if (MOVED_TABS[tabId] === 'home') homeView = HOME_VIEWS[tabId] || 'you';
  tabId = MOVED_TABS[tabId] || tabId;
  // Market-wide insider pages show who bought and sold: Pro only. Congress trades are free for everyone.
  if (LINK_ONLY_TABS.has(tabId) && !isPro() && !planPending()) {
    window.showToast('Home has the trades in your stocks. Insider trades across the whole market are part of Pro.', 'info', { label: 'See Pro', run: () => window.switchTab('membership') });
    if (push && !LINK_ONLY_TABS.has(state.activeTab)) return;   // pressed on a page: they stay there
    tabId = 'home';
  }
  if (!document.getElementById(`panel-${tabId}`)) return;
  state.activeTab = tabId;
  if (tabId === 'inbox') { talkWith = talk; if (view || (!talk && alertInbox.view === 'messages')) alertInbox.view = view || 'all'; }
  else document.documentElement.classList.remove('is-talking');
  if (tabId === 'syndicate') synPart = view || 'chat'; else delete document.documentElement.dataset.room;
  if (tabId !== 'studio') studioArea = 'overview'; // the menu opens Studio at its front
  if (['congress-insiders', 'ci-congress'].includes(tabId)) window.folioBadges?.note('congress');
  if (tabId !== 'home') feedView.fresh.clear();
  if (tabId === 'profile') window.folioBadges?.queue();
  document.querySelectorAll('.tab-panel').forEach(panel => {
    panel.classList.toggle('hidden', panel.id !== `panel-${tabId}`);
  });
  document.title = titleOf(tabId);
  syncNavigation(tabId);
  updateAll();
  if (tabId === 'research') renderResearch();
  if (HEALTH_TABS.has(tabId)) loadDataHealth();
  if (tabId === 'avatar') window.folioAvatars.openStudio(); else window.folioAvatars.leaveStudio();
  if (tabId === 'item') window.folioAvatars.openItem(); else window.folioAvatars.leaveItem();
  window.folioAvatars.enliven(); // a member's live banner runs only while their page is open
  writeRoute(tabId, push, y); paintBack(tabId);
  trackPageView(visitPath(tabId));
  window.folioTours.opened(tabId);
};

window.handleNotifAction = function handleNotifAction(alertId, tabId) {
  const id = String(alertId), a = window.folioCI?.itemOf(id);
  if (!id.startsWith('ev-')) {
    markAlertRead(alertId);
    StorageEngine.save();
    window.folioCI?.markRead([alertId]);
    redrawAlerts();
  }
  if (a?.post) return window.openPost(a.post);
  if (a?.talk) return window.folioStockTalk.open(a.talk);
  if (a?.member) return window.folioCI.openMember(a.member, a.who);
  if (a?.ticker) return window.folioCI.openDetail(a.ticker);
  if (id.startsWith('foo-')) return window.folioAvatars.openNew(alertId);
  if (id.startsWith('fol-')) return window.openMember(id.slice(4));
  if (id.startsWith('gift-')) return window.folioGifts.open();
  if (tabId) window.switchTab(tabId);
  updateAll();
};

window.addWatchlistTicker = function addWatchlistTicker(sym) {
  const t = String(sym || '').toUpperCase().replace(/[^A-Z0-9.\-]/g, '');
  if (!t) return;
  if (state.watchlist.some(w => w.ticker === t)) {
    window.showToast(`${t} is already in your watchlist.`);
    return;
  }
  state.watchlist.unshift({ ticker: t, targetPrice: 0 });   // the buy price is theirs to pick
  StorageEngine.save();
  updateAll();
  fetchLiveStockPrices([t], { silent: true });
  window.showToast(`Added ${t} to your watchlist.`, 'success', state.activeTab === 'watchlist' ? undefined : { label: 'See it', run: () => window.switchTab('watchlist') });
};

window.removeWatchlistTicker = function removeWatchlistTicker(sym) {
  const at = state.watchlist.findIndex(w => w.ticker === sym);
  if (at < 0) return;
  const [removed] = state.watchlist.splice(at, 1);
  StorageEngine.save();
  updateAll();
  window.showToast(`Removed ${sym} from your watchlist.`, 'info', {
    label: 'Undo',
    run: () => { if (!state.watchlist.some(w => w.ticker === sym)) state.watchlist.splice(at, 0, removed); StorageEngine.save(); updateAll(); }
  });
};

window.updateWatchlistTarget = function updateWatchlistTarget(sym, val) {
  const item = state.watchlist.find(w => w.ticker === sym);
  if (!item) return;
  const n = parseFloat(val);
  item.targetPrice = Number.isFinite(n) && n > 0 ? n : 0;
  StorageEngine.save();
  updateAll();
};

window.loadWatchlistPack = function loadWatchlistPack(packName) {
  const packs = {
    ai: ['NVDA', 'AVGO', 'AMD', 'MSFT', 'GOOGL', 'META'],
    div: ['SCHD', 'O', 'JNJ', 'KO', 'PG', 'ABBV'],
    etf: ['SPY', 'QQQ', 'VOO', 'VTI', 'SCHD', 'TLT']
  };
  const list = packs[packName];
  if (!list) return;
  let added = 0;
  list.forEach(sym => {
    if (!state.watchlist.some(w => w.ticker === sym)) {
      state.watchlist.push({ ticker: sym, targetPrice: 0 });
      added++;
    }
  });
  state.wlCompareTickers = list.slice(0, 4);
  StorageEngine.save();
  updateAll();
  fetchLiveStockPrices(list, { silent: true });
  window.showToast(added ? `Added ${added} to your watchlist.` : 'Those are already on your watchlist.');
};

window.addCompareTicker = function addCompareTicker(sym) {
  const t = String(sym || '').toUpperCase().replace(/[^A-Z0-9.\-]/g, '');
  if (!t) return;
  if (!state.wlCompareTickers.includes(t)) {
    if (state.wlCompareTickers.length >= 6) state.wlCompareTickers.pop();
    state.wlCompareTickers.push(t);
    StorageEngine.save();
    renderWatchlist();
  }
};

window.removeCompareTicker = function removeCompareTicker(sym) {
  state.wlCompareTickers = state.wlCompareTickers.filter(t => t !== sym);
  StorageEngine.save();
  renderWatchlist();
};

async function fillTradePrice(sym) {
  const px = document.getElementById('txq-price'), box = document.getElementById('txq-ticker');
  const show = () => {
    const m = getMeta(sym);
    px.value = m.live && m.price > 0 ? m.price.toFixed(2) : '';
    document.getElementById('txq-shares').dispatchEvent(new Event('input'));
  };
  show();
  if (getMeta(sym).live) return;
  await MarketClient.fetchQuotes([sym], { silent: true });
  if (box.value.trim().toUpperCase() === sym && !px.value) show();
}

window.quickBuyTicker = function quickBuyTicker(sym, action = 'Buy') {
  const t = String(sym || 'AAPL').toUpperCase().replace(/[^A-Z0-9.\-]/g, '');
  document.getElementById('stock-modal').classList.add('hidden');
  window.switchTab('transactions');
  const txqTicker = document.getElementById('txq-ticker');
  const txqAction = document.getElementById('txq-action');
  const txqPrice = document.getElementById('txq-price');
  const txqShares = document.getElementById('txq-shares');
  if (txqTicker) txqTicker.value = t;
  if (txqAction) txqAction.value = action;
  fillTradePrice(t);
  if (txqShares) {
    txqShares.dispatchEvent(new Event('input'));
    setTimeout(() => txqShares.focus(), 40);
  }
};

// Keeps the mix of targets but makes them add up to 100%.
window.scaleRebalanceTargets = function scaleRebalanceTargets() {
  const open = computePortfolio().selectedOpen;
  const sum = open.reduce((s, h) => s + targetOf(h), 0);
  if (!(sum > 0)) return;
  open.forEach(h => { state.targetWeights[h.ticker] = targetOf(h) * 100 / sum; });
  StorageEngine.save();
  renderRebalancer(computePortfolio());
};

window.updateRebalanceTarget = function updateRebalanceTarget(ticker, val) {
  const pct = parseFloat(val);
  if (Number.isFinite(pct)) state.targetWeights[ticker] = Math.max(0, Math.min(100, pct));
  else delete state.targetWeights[ticker];   // an emptied box goes back to today's share
  StorageEngine.save();
  renderRebalancer(computePortfolio());
};

window.applyRebalanceOrder = function applyRebalanceOrder(ticker, action, shares, price) {
  const sh = Number(shares);
  const px = Number(price) || getMeta(ticker).price;
  if (!Number.isFinite(sh) || sh <= 0) return;
  splitOrder(ticker.toUpperCase(), action, sh).forEach(part => state.transactions.unshift({
    id: state.nextTxId++,
    ticker: ticker.toUpperCase(),
    date: TODAY_STR,
    action: action === 'Sell' ? 'Sell' : 'Buy',
    shares: Number(part.shares.toFixed(6)),
    price: Number(px.toFixed(2)),
    account: part.account,
    collapsed: true
  }));
  state.selectedTickers.add(ticker.toUpperCase());
  state.openBuckets.add('This month');
  state.btCustomWeights = null;
  window.markPortfolioUnsaved();
  updateAll();
  window.showToast(`Added to your transactions: ${action === 'Sell' ? 'sold' : 'bought'} ${sh.toFixed(2)} ${ticker} at ${fmtPx(px)}.`);
};

window.toggleHarvestLot = function toggleHarvestLot(lotId) {
  if (state.harvestSelected.has(lotId)) state.harvestSelected.delete(lotId);
  else state.harvestSelected.add(lotId);
  renderTaxHarvester(computePortfolio());
};

window.executeHarvestSimulation = function executeHarvestSimulation() {
  const pData = computePortfolio();
  const chosen = pData.taxLots.filter(l => state.harvestSelected.has(l.lotId) && l.pnl < 0);
  if (!chosen.length) return;
  chosen.forEach(l => {
    const curPx = getMeta(l.ticker).price;
    state.transactions.unshift({
      id: state.nextTxId++,
      ticker: l.ticker,
      account: l.account,
      date: TODAY_STR,
      action: 'Sell',
      shares: Number(l.shares.toFixed(4)),
      price: Number(curPx.toFixed(2)),
      collapsed: true
    });
  });
  state.harvestSelected.clear();
  state.btCustomWeights = null;
  window.markPortfolioUnsaved();
  updateAll();
  window.showToast(`Logged ${chosen.length} sale${chosen.length === 1 ? '' : 's'}.`);
};

window.toggleBucket = function toggleBucket(label) {
  state.bucketsTouched = true;
  if (state.openBuckets.has(label)) state.openBuckets.delete(label);
  else state.openBuckets.add(label);
  renderTransactions();
};

window.toggleTxCollapse = function toggleTxCollapse(id) {
  const tx = state.transactions.find(t => t.id === id);
  if (tx) { tx.collapsed = !tx.collapsed; renderTransactions(); }
};

// --- Inline transaction edits: save as you type, show what happened on the card ---
const txEditStatus = new Map(); // id -> { kind: 'pending' | 'saved', at }
function txStatusPill(id) {
  const s = txEditStatus.get(id);
  if (!s) return '';
  if (s.kind === 'pending') return '<span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-slate-500/10 text-slate-600 dark:text-slate-300"><span class="w-1.5 h-1.5 rounded-full bg-current animate-pulse"></span>Saving…</span>';
  if (state.portfolios[state.activePortfolioId]?.example) return '<span class="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-500/15 text-amber-700 dark:text-amber-300" title="Example portfolios reset when you leave them. Create your own portfolio to keep changes.">Changed · example not saved</span>';
  return `<span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-500/15 text-emerald-700 dark:text-emerald-300" title="${escapeHtml(document.getElementById('portfolio-status-msg')?.textContent || 'Saved')}">✓ Saved</span>`;
}
function setTxStatus(id, kind) {
  const at = Date.now();
  txEditStatus.set(id, { kind, at });
  const el = document.querySelector(`[data-tx-status="${id}"]`);
  if (el) el.innerHTML = txStatusPill(id);
  if (kind === 'saved') setTimeout(() => {
    if (txEditStatus.get(id)?.at !== at) return;
    txEditStatus.delete(id);
    const e2 = document.querySelector(`[data-tx-status="${id}"]`);
    if (e2) e2.innerHTML = '';
  }, 3500);
}
const txInput = (id, f) => document.querySelector(`#tx-groups-container [data-tx-id="${id}"][data-f="${f}"]`);
function txEditValue(el) {
  const f = el.dataset.f, raw = el.value.trim();
  if (f === 'shares' || f === 'price') return raw === '' ? NaN : Number(raw);
  if (f === 'ticker') return raw.toUpperCase().replace(/[^A-Z0-9.\-]/g, '');
  return el.value;
}
function txEditError(f, v) {
  if (f === 'ticker' && !v) return 'Enter a symbol, like AAPL.';
  if (f === 'shares' && !(v > 0)) return 'Shares must be more than 0.';
  if (f === 'price' && !(v > 0)) return 'Enter a price per share above zero.';
  if (f === 'date' && !v) return 'Choose the trade date.';
  if (f === 'date' && v > TODAY_STR) return 'The trade date can\'t be in the future.';
  return '';
}
function showTxError(id, el, msg) {
  el.classList.toggle('!border-rose-500', Boolean(msg));
  el.setAttribute('aria-invalid', String(Boolean(msg)));
  const box = document.querySelector(`[data-tx-err="${id}"]`);
  if (box) { box.textContent = msg; box.classList.toggle('hidden', !msg); }
}
const txEditTimers = new Map();
// Mirrors the database rule for "edits to past trades": a saved portfolio older than 14 days,
// and the trade's old or new date more than 7 days back.
let pastEditAsking = false;
function pastEditCounts(tx, newDate) {
  if (!accountPlan.user || window.isExamplePortfolio()) return false;
  const p = state.portfolios[state.activePortfolioId];
  const created = Date.parse(p?.cloudCreatedAt || '');
  if (!p?.cloudId || !created || Date.now() - created < 14 * 864e5) return false;
  const cutoff = new Date(Date.parse(`${TODAY_STR}T12:00:00`) - 7 * 864e5).toISOString().slice(0, 10);
  return [tx.dateUnknown ? null : tx.date, newDate].some(d => d && d < cutoff);
}
function askPastDateChange(tx, newDate) {
  const fmt = (d) => new Date(`${d}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
  const from = tx.dateUnknown ? null : tx.date;
  const days = from ? Math.round((Date.parse(`${newDate}T12:00:00`) - Date.parse(`${from}T12:00:00`)) / 864e5) : null;
  const span = (n) => { const a = Math.abs(n); return a >= 365 ? `${(a / 365).toFixed(a >= 730 ? 0 : 1)} years` : a >= 60 ? `${Math.round(a / 30)} months` : `${a} day${a === 1 ? '' : 's'}`; };
  const major = days == null || Math.abs(days) > 30;
  const clean = window.folioBadges?.mine?.progress?.clean_books?.value || 0;
  const side = String(tx.action || 'trade').toLowerCase();
  const points = [
    `Your public profile shows how often past trades are edited. This counts as one edit for the next 90 days.`,
    clean ? `It ends your Clean Books streak (${clean} clean month${clean === 1 ? '' : 's'} in a row) at this month.` : `This month won’t count toward the Clean Books badge.`,
    `Returns, charts and badges are worked out again from the new date, including what visitors see if you share your performance.`
  ];
  return window.folioAsk({
    title: `Change the date of this ${escapeHtml(tx.ticker || '')} ${escapeHtml(side)}?`,
    body: `<p>${from ? `From <b>${escapeHtml(fmt(from))}</b> to <b>${escapeHtml(fmt(newDate))}</b>${days ? ` (${escapeHtml(span(days))} ${days < 0 ? 'earlier' : 'later'})` : ''}.` : `To <b>${escapeHtml(fmt(newDate))}</b>.`}</p>
      ${major ? '<p class="mt-2 px-3 py-2 rounded-lg bg-amber-500/10 text-amber-800 dark:text-amber-200">That’s a big change. If you’re fixing a typo or a wrong statement date, go ahead. Moving a trade to a better price shows up as an edit on your profile.</p>' : ''}
      <ul class="mt-3 space-y-1.5 list-disc pl-4 fx-muted">${points.map(t => `<li>${escapeHtml(t)}</li>`).join('')}</ul>`,
    confirm: 'Change date', cancel: 'Keep the old date', tone: major ? 'warn' : 'ok'
  });
}

function commitTxEdit(el) {
  const id = Number(el.dataset.txId), f = el.dataset.f;
  clearTimeout(txEditTimers.get(`${id}:${f}`));
  const tx = state.transactions.find(t => t.id === id);
  if (!tx) return;
  const v = txEditValue(el), err = f === 'action' && v === 'Sell' && costUnknown(tx) ? 'Enter the sale price first.' : txEditError(f, v);
  showTxError(id, el, err);
  if (err) { if (txEditStatus.get(id)?.kind === 'pending') { txEditStatus.delete(id); const s = document.querySelector(`[data-tx-status="${id}"]`); if (s) s.innerHTML = ''; } return; }
  const current = f === 'account' ? accountOf(tx) : f === 'date' && tx.dateUnknown ? '' : f === 'price' && costUnknown(tx) ? '' : tx[f];
  if (String(current ?? '') === String(v)) { if (txEditStatus.get(id)?.kind === 'pending') setTxStatus(id, 'saved'); return; }
  // Moving an older trade's date shows on the public profile, so ask first.
  if (f === 'date' && !el.dataset.pastOk && pastEditCounts(tx, v)) {
    if (pastEditAsking) return;
    pastEditAsking = true;
    askPastDateChange(tx, v).then(ok => {
      pastEditAsking = false;
      if (ok) { el.dataset.pastOk = '1'; commitTxEdit(el); delete el.dataset.pastOk; return; }
      const t0 = state.transactions.find(t => t.id === id);
      const box = txInput(id, f) || el; box.value = t0?.dateUnknown ? '' : (t0?.date || '');
      showTxError(id, box, '');
      if (txEditStatus.get(id)?.kind === 'pending') { txEditStatus.delete(id); const st = document.querySelector(`[data-tx-status="${id}"]`); if (st) st.innerHTML = ''; }
    });
    return;
  }
  // Keep the edited field focused (and what was typed) through the re-render.
  const focused = document.activeElement === el, raw = el.value;
  const caret = focused && el.type === 'text' ? [el.selectionStart, el.selectionEnd] : null;
  window.updateTxField(id, f, v);
  // An edit can move the trade to another group: keep that group open so the card stays in view.
  const t2 = state.transactions.find(t => t.id === id);
  if (t2) {
    state.openBuckets.add(state.txGroupMode === 'date' ? getDateBucket(t2.date) : (t2.ticker || 'NEW').toUpperCase());
    t2.collapsed = false;
    renderTransactions();
  }
  setTxStatus(id, 'saved');
  const card = document.querySelector(`[data-tx-card="${id}"]`);
  if (!card) { window.showToast('Saved. That trade is now hidden by your filters.', 'info'); return; }
  card.classList.remove('tx-flash'); void card.offsetWidth; card.classList.add('tx-flash');
  const again = txInput(id, f);
  if (again && focused) {
    again.focus({ preventScroll: true });
    if (f === 'shares' || f === 'price') again.value = raw;
    if (caret) { try { again.setSelectionRange(caret[0], caret[1]); } catch (_) {} }
  }
}
function bindTxInlineEdits() {
  const box = document.getElementById('tx-groups-container');
  box.addEventListener('input', (e) => {
    const el = e.target.closest('[data-tx-id][data-f]');
    if (!el) return;
    const id = Number(el.dataset.txId), f = el.dataset.f;
    // Symbols wait for Enter or leaving the field, so half-typed tickers don't trigger lookups.
    if (f === 'ticker') { showTxError(id, el, ''); return; }
    if (f === 'date' || el.tagName === 'SELECT') return commitTxEdit(el);
    const err = txEditError(f, txEditValue(el));
    showTxError(id, el, err);
    clearTimeout(txEditTimers.get(`${id}:${f}`));
    if (err) return;
    setTxStatus(id, 'pending');
    txEditTimers.set(`${id}:${f}`, setTimeout(() => commitTxEdit(el.isConnected ? el : txInput(id, f) || el), 600));
  });
  box.addEventListener('change', (e) => { const el = e.target.closest('[data-tx-id][data-f]'); if (el) commitTxEdit(el); });
  box.addEventListener('keydown', (e) => {
    const el = e.target.closest('input[data-tx-id][data-f]');
    if (!el) return;
    if (e.key === 'Enter') { e.preventDefault(); commitTxEdit(el); }
    if (e.key === 'Escape') {
      const id = Number(el.dataset.txId), f = el.dataset.f, tx = state.transactions.find(t => t.id === id);
      if (!tx) return;
      clearTimeout(txEditTimers.get(`${id}:${f}`));
      el.value = (f === 'date' && tx.dateUnknown) || (f === 'price' && costUnknown(tx)) ? '' : String(tx[f] ?? '');
      showTxError(id, el, '');
      if (txEditStatus.get(id)?.kind === 'pending') { txEditStatus.delete(id); const s = document.querySelector(`[data-tx-status="${id}"]`); if (s) s.innerHTML = ''; }
    }
  });
}

window.updateTxField = function updateTxField(id, field, val) {
  const tx = state.transactions.find(t => t.id === id);
  if (!tx) return;
  tx[field] = field === 'ticker'
    ? String(val || '').toUpperCase().replace(/[^A-Z0-9.\-]/g, '')
    : val;
  if (field === 'date') delete tx.dateUnknown;
  if (field === 'price' && val > 0) delete tx.priceUnknown;
  if (field === 'ticker' && tx.ticker) state.selectedTickers.add(tx.ticker);
  window.markPortfolioUnsaved();
  updateAll();
};

window.removeTx = function removeTx(id) {
  const at = state.transactions.findIndex(t => t.id === id);
  if (at < 0) return;
  const [removed] = state.transactions.splice(at, 1);
  const owner = state.activePortfolioId;
  window.markPortfolioUnsaved();
  window.showToast(`Removed ${removed.ticker} ${String(removed.action).toLowerCase()}.`, 'info', {
    label: 'Undo',
    run: () => {
      if (state.activePortfolioId !== owner) { window.showToast('Open the original portfolio to undo that.', 'error'); return; }
      state.transactions.splice(at, 0, removed);
      window.markPortfolioUnsaved();
      updateAll();
    }
  });
  updateAll();
};

window.toggleSelectTicker = function toggleSelectTicker(ticker) {
  if (state.selectedTickers.has(ticker)) state.selectedTickers.delete(ticker);
  else state.selectedTickers.add(ticker);
  window.markPortfolioUnsaved();
  updateAll();
};

window.updateCustomSector = function updateCustomSector(ticker, sector) {
  state.customSectors[ticker] = sector;
  window.markPortfolioUnsaved();
  window.showToast(`${ticker} is now under ${sector}.`);
  updateAll();
};

window.selectStructureQuarter = function selectStructureQuarter(idx) {
  state.selectedQuarterIdx = idx;
  const sel = document.getElementById('struct-quarter-select');
  if (sel && [...sel.options].some(o => Number(o.value) === idx)) sel.value = String(idx);
  updateAll();
};

window.updateBtWeight = function updateBtWeight(ticker, val) {
  (state.btCustomWeights ||= {})[ticker] = Math.max(0, Number(val) || 0);
  renderBacktester(computePortfolio(), ticker);
};

window.addBtTicker = function addBtTicker(sym) {
  const t = String(sym || '').toUpperCase().replace(/[^A-Z0-9.\-]/g, '');
  if (!t) return;
  const there = state.btCustomWeights?.[t] !== undefined || computePortfolio().selectedOpen.some(h => h.ticker === t);
  if (!there) (state.btCustomWeights ||= {})[t] = 10;
  if (state.activeTab === 'backtester') updateAll();
  window.showToast(there ? `${t} is already in the mix.` : `Added ${t} to the mix.`);
};

window.removeBtTicker = function removeBtTicker(ticker) {
  if (!state.btCustomWeights) return;
  delete state.btCustomWeights[ticker];
  renderBacktester(computePortfolio());
};

// ---- Member portfolios: Folio members who share holdings, listed like funds ----
const hfMembers = { sort: 'recent', quarterly: false, data: null, key: '', at: 0, loading: false, error: false };
async function loadHfMembers(force = false) {
  const key = `${hfMembers.sort}|${hfMembers.quarterly}`;
  if (!supabaseClient || hfMembers.loading || (!force && hfMembers.key === key && Date.now() - hfMembers.at < 5 * 60000)) return;
  hfMembers.loading = true; hfMembers.error = false;
  if (hfMembers.key !== key) hfMembers.data = null;
  hfMembers.key = key;
  renderHfMembers();
  try {
    const { data, error } = await supabaseClient.rpc('member_portfolios', { p_sort: hfMembers.sort, p_limit: 24, p_offset: 0, p_quarterly: hfMembers.quarterly });
    if (error) throw error;
    if (hfMembers.key === key) { hfMembers.data = data && Array.isArray(data.members) ? data : { total: 0, members: [] }; hfMembers.at = Date.now(); }
  } catch { hfMembers.error = true; }
  hfMembers.loading = false;
  if (key !== `${hfMembers.sort}|${hfMembers.quarterly}`) return loadHfMembers();
  renderHfMembers();
  window.folioDiscovery?.draw();
}

function renderHfMembers() {
  const el = document.getElementById('hf-members');
  if (!el) return;
  const seg = (attr, items, cur, label) => `<div class="fx-seg" role="group" aria-label="${label}" data-seg-key="hf-${attr}">${items.map(([k, t]) => `<button type="button" data-hfm-${attr}="${k}" aria-pressed="${String(k) === String(cur)}">${t}</button>`).join('')}</div>`;
  const list = hfMembers.data?.members || [];
  const tone = (v) => v >= 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400';
  // A history shorter than a year has a return since its first day, not a year's.
  const span = (m) => m.since && m.as_of && m.since.slice(0, 10) > shiftDate(m.as_of.slice(0, 10), { days: -358 }) ? `since ${new Date(`${m.since.slice(0, 7)}-15T12:00:00`).toLocaleDateString('en-US', { month: 'short', year: 'numeric' })}` : '1 year';
  const reports = (m) => m.delay_days === 90 ? (m.quarter ? `Quarterly · ${escapeHtml(m.quarter)}` : 'Quarterly') : m.delay_days ? `Delayed ${escapeHtml(DELAY_WORDS[m.delay_days] || `${m.delay_days} days`)}` : 'Live';
  const card = (m) => {
    const name = escapeHtml(m.display_name || `@${m.username}`);
    const num = (v) => v == null ? NaN : Number(v), ret = num(m.ret_1y);   // what a member doesn't share arrives as null, which isn't 0
    const size = Number.isFinite(num(m.value)) ? fmtUSD(num(m.value)) : m.size || '';
    return `<button type="button" data-hfm-open="${escapeHtml(m.username)}" class="text-left p-3.5 rounded-xl border border-slate-200 dark:border-slate-700 hover:border-slate-400 dark:hover:border-slate-500 transition-colors flex flex-col gap-2 min-w-0">
      <div class="flex items-start justify-between gap-2 min-w-0">
        ${avatarImg(m.username, 'w-9 h-9')}<div class="min-w-0 flex-1"><div class="flex flex-wrap items-center gap-1 font-semibold text-slate-900 dark:text-white"><span class="min-w-0 truncate">${name}</span>${m.tier ? credTierChip(m.tier) : ''}${m.is_pro ? '<span class="px-1.5 py-0.5 rounded bg-slate-900/[.06] dark:bg-white/10 text-slate-700 dark:text-slate-200 text-[11px] font-semibold align-middle" data-pill="pro">Pro</span>' : ''}</div>
          <div class="fx-muted truncate">${m.display_name ? `@${escapeHtml(m.username)} · ` : ''}${reports(m)}</div></div>
        ${Number.isFinite(ret) ? `<div class="text-right shrink-0"><div class="font-mono font-semibold ${tone(ret)}">${escapeHtml(signPct(ret))}</div><div class="text-[11px] fx-muted">${span(m)}</div></div>` : ''}
      </div>
      <div class="flex flex-wrap gap-1">${(m.top || []).slice(0, 5).map(h => `<span class="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-folio-darkSurface font-ticker text-[11px] text-slate-700 dark:text-slate-300">${escapeHtml(h.t)}${Number.isFinite(Number(h.w)) ? ` <span class="fx-muted">${Number(h.w)}%</span>` : ''}</span>`).join('') || '<span class="fx-muted">Returns only</span>'}</div>
      <div class="flex flex-wrap gap-x-3 gap-y-0.5 fx-muted text-[11px]">
        ${m.positions ? `<span>${fmtCount(m.positions)} positions</span>` : ''}
        ${size ? `<span>${escapeHtml(size)}</span>` : ''}
        <span>${fmtCount(m.followers || 0)} follower${m.followers === 1 ? '' : 's'}</span>
        ${m.cred ? `<span class="inline-flex items-center gap-0.5">${credIcon('w-3 h-3 text-amber-500')}${fmtCount(m.cred)} Cred</span>` : ''}
        ${trustTag(m.username, '', true)}
        ${m.filings ? `<span>${fmtCount(m.filings)} filing${m.filings === 1 ? '' : 's'}</span>` : ''}
      </div>
    </button>`;
  };
  el.innerHTML = `<div class="flex flex-wrap items-start justify-between gap-3 mb-3">
      <div><h2 class="sec-title find-head">Member portfolios</h2>
        <p class="fx-muted">Folio members who share what they own. Quarterly ones report like a fund: what they held at the end of a quarter, shown 45 days later.</p></div>
      <div class="flex flex-wrap gap-2">${seg('sort', [['return', 'Top return'], ['followers', 'Most followed'], ['recent', 'Recently updated']], hfMembers.sort, 'Sort members')}${seg('q', [['false', 'All'], ['true', 'Quarterly']], hfMembers.quarterly, 'Reporting')}</div>
    </div>
    ${hfMembers.error ? '<p class="fx-muted py-6 text-center">Member portfolios couldn’t load. <button type="button" data-hfm-retry class="underline">Try again</button></p>'
      : !hfMembers.data ? skeletonHtml('cards', 4)
      : !list.length ? `<p class="fx-muted py-6 text-center">${hfMembers.quarterly ? 'No members report quarterly yet.' : 'No members share their holdings yet.'} Share yours from your Profile.</p>`
      : `<div class="grid sm:grid-cols-2 gap-2">${list.map(card).join('')}</div>${hfMembers.data.total > list.length ? `<p class="fx-muted mt-3">Showing ${list.length} of ${fmtCount(hfMembers.data.total)} members.</p>` : ''}`}`;
}

document.addEventListener('click', (e) => {
  const open = e.target.closest('[data-hfm-open]')?.dataset.hfmOpen;
  if (open) return window.openMember(open);
  const so = e.target.closest('[data-hfm-sort]')?.dataset.hfmSort;
  if (so) { if (so !== hfMembers.sort) { hfMembers.sort = so; loadHfMembers(); } return; }
  const q = e.target.closest('[data-hfm-q]')?.dataset.hfmQ;
  if (q) { const v = q === 'true'; if (v !== hfMembers.quarterly) { hfMembers.quarterly = v; loadHfMembers(); } return; }
  if (e.target.closest('[data-hfm-retry]')) loadHfMembers(true);
});

window.selectHedgeFund = function selectHedgeFund(id) {
  state.selectedHfId = id;
  renderHedgeFunds(computePortfolio());
};

document.addEventListener('click', (e) => {
  const pick = e.target.closest('[data-hf-pick]')?.dataset.hfPick;
  if (pick) return window.selectHedgeFund(pick);
  const fol = e.target.closest('[data-hf-follow]');
  if (fol) window.folioCI?.toggleFund(fol.dataset.hfFollow, fol.dataset.hfName).then(() => renderHedgeFunds(computePortfolio()));
});

window.setRetroFilter = function setRetroFilter(filter) {
  state.retroFilter = filter; state.retroMore = false;
  renderRetrospective();
};
