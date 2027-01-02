// =========================================================================
// 7. EVENT BINDINGS & INITIALIZATION
// =========================================================================
function bindEvents() {
  // Theme Toggle
  const syncPrivacyButton = () => {
    const on = privacyOn();
    const b = document.getElementById('btn-privacy-toggle');
    b.setAttribute('aria-pressed', String(on));
    b.title = on ? 'Show amounts (H)' : 'Hide amounts (H)';
    b.setAttribute('aria-label', on ? 'Show dollar amounts' : 'Hide dollar amounts');
  };
  window.togglePrivacy = () => {
    const on = document.documentElement.classList.toggle('folio-private');
    try { localStorage.setItem('folio_private', on ? '1' : '0'); } catch { /* private browsing */ }
    syncPrivacyButton();
    updateAll();
    if (state.activeTab === 'research') drawRsChart();
    window.showToast(on ? 'Amounts hidden. Percentages and prices still show. ' + (matchMedia('(hover: none)').matches ? 'Tap the eye on You to show them.' : 'Press H to show them.') : 'Amounts are showing again.');
  };
  syncPrivacyButton();
  document.getElementById('btn-privacy-toggle').addEventListener('click', () => window.togglePrivacy());
  const nameTheme = () => { const to = document.documentElement.classList.contains('dark') ? 'Light mode' : 'Dark mode', b = document.getElementById('btn-theme-toggle'); document.getElementById('theme-label').textContent = b.title = to; b.setAttribute('aria-label', to); };
  nameTheme();
  document.getElementById('btn-theme-toggle').addEventListener('click', () => {
    const isDark = document.documentElement.classList.toggle('dark'); nameTheme();
    document.querySelector('meta[name="theme-color"]').content = isDark ? '#090e16' : '#ffffff';
    try { localStorage.setItem('folio_theme', isDark ? 'dark' : 'light'); } catch { /* private browsing */ }
    updateAll();
    if (state.activeTab === 'research') drawRsChart();
  });

  // The search box on top. On a phone it opens the Search page, which lists the same pages. Its hint is shorter next to the Sign up button.
  const findBox = document.getElementById('global-stock-search'), hint = () => { const w = findBox.clientWidth; findBox.placeholder = w < 172 ? 'Search' : w < 280 ? 'Search stocks or people' : 'Search stocks, people or tools'; };
  if (window.ResizeObserver) new ResizeObserver(hint).observe(findBox);
  bindStockAutocomplete({
    findPlaces,
    onEmpty: () => { if (innerWidth >= 1024) return false; if (state.activeTab !== 'search') window.switchTab('search'); return true; },
    inputEl: findBox,
    dropdownEl: document.getElementById('global-search-dropdown'),
    onSelect: (sym) => { findBox.value = ''; findBox.blur(); window.openStock(sym); },
    onPerson: (username) => { findBox.value = ''; findBox.blur(); window.openMember(username); }
  });
  if (!/Mac|iP/.test(navigator.platform)) document.getElementById('find-key').textContent = 'Ctrl K';
  document.addEventListener('keydown', (e) => {
    const k = (e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k';
    if (!k && (e.key !== '/' || isTyping())) return;
    e.preventDefault();
    if (!document.querySelector('[role="dialog"]:not(.hidden)')) { findBox.focus(); findBox.select(); }
  });

  // Buttons that open a page
  document.addEventListener('click', (e) => { if (e.target.closest('[data-retry-prices]')) retryPrices(); });
  document.addEventListener('click', (e) => {
    if (e.target.closest('[data-badges-jump]')) return window.openProfileCard('profile-badges-card');
    const { page, at } = e.target.closest('[data-page]')?.dataset || {};   // at: the part of that page it's about
    if (!page) return;
    if (page === 'profile') window.openProfileModal(); else window.switchTab(page, { at });
    window.scrollTo({ top: 0 }); if (e.target.closest('[data-included]')) window.showIncluded();
  });
  document.querySelectorAll('[data-billing]').forEach(b => b.addEventListener('click', () => { billingPeriod = b.dataset.billing; renderMembership(); }));
  document.getElementById('promo-form').addEventListener('submit', (e) => { e.preventDefault(); redeemPromo(document.getElementById('promo-code').value); });
  document.getElementById('plan-promo').addEventListener('click', (e) => { if (e.target.closest('[data-promo-keep]')) openBilling('checkout'); });
  document.getElementById('btn-plan-free').addEventListener('click', () => {
    if (!accountPlan.user) window.openAuthModal('signup'); else window.switchTab('home');
  });
  document.getElementById('btn-plan-pro').addEventListener('click', () => {
    if (!accountPlan.user) return window.openAuthModal('signup');
    if (accountPlan.status === 'loading') return;
    if (!isPro() || promoInfo().active) return openBilling('checkout');
    if (accountPlan.hasBilling) return openBilling('portal');
    window.openImportModal({ screenshot: true });
  });
  document.getElementById('profile-account-card').addEventListener('change', async (e) => {
    if (e.target.id !== 'prof-marketing' || !accountPlan.user) return;
    const want = e.target.checked;
    e.target.disabled = true;
    try {
      const { error } = await supabaseClient.from('profiles').update({ marketing_opt_in: want }).eq('id', accountPlan.user.id);
      if (error) throw error;
      accountPlan.marketingOptIn = want;
      window.showToast(want ? "You're subscribed to Folio updates." : "You've been unsubscribed from Folio updates.");
    } catch (err) {
      e.target.checked = !want;
      window.showToast(`Couldn't save that: ${err.message || err}`, 'error');
    }
    e.target.disabled = false;
  });
  document.getElementById('profile-identity-card').addEventListener('click', (e) => {
    if (e.target.closest('[data-acct-action="signup"]')) return window.openAuthModal('signup');
    const act = e.target.closest('[data-prof-act]')?.dataset.profAct;
    if (act) profileAction(act);
  });
  document.getElementById('profile-following-card').addEventListener('click', (e) => {
    const open = e.target.closest('[data-follow-open]')?.dataset.followOpen;
    if (open) return window.openMember(open);
    const rm = e.target.closest('[data-follow-remove]')?.dataset.followRemove;
    if (rm) followMember(rm, false);
  });
  document.getElementById('profile-identity-card').addEventListener('input', (e) => {
    if (e.target.id !== 'prof-bio') return;
    document.getElementById('prof-bio-count').textContent = `${e.target.value.length}/280`;
    const problem = bioLinkProblem(e.target.value), help = document.getElementById('prof-bio-help');
    help.textContent = problem || BIO_HELP;
    help.classList.toggle('fx-muted', !problem);
    help.classList.toggle('text-rose-600', Boolean(problem));
    help.classList.toggle('dark:text-rose-400', Boolean(problem));
  });
  document.getElementById('profile-identity-card').addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && e.target.id === 'prof-username') { e.preventDefault(); profileAction('username-save'); }
  });
  watchUsernameInput(document.getElementById('auth-username'), document.getElementById('auth-username-status'));
  document.getElementById('profile-account-card').addEventListener('click', (e) => {
    const act = e.target.closest('[data-acct-action]')?.dataset.acctAction;
    if (act === 'login') window.openAuthModal('login');
    if (act === 'signup') window.openAuthModal('signup');
    if (act === 'logout') signOutUser();
    if (act === 'password') passwordWindow();
    if (act === 'delete') needPage('member').then(() => window.openDeleteAccount(), () => window.showToast('That didn’t load. Check your connection and try again.', 'error'));
  });
  document.getElementById('btn-save-profile').addEventListener('click', () => {
    // Signed in, the name comes from the cloud profile (edited in the card above).
    if (!accountPlan.user) state.profile.displayName = document.getElementById('prof-name').value.trim();
    state.profile.defaultBenchmark = document.getElementById('prof-default-bm').value || 'SPY';
    state.perfBenchmark = state.profile.defaultBenchmark;
    document.getElementById('perf-benchmark').value = state.perfBenchmark;
    StorageEngine.save();
    updateAll();
    window.showToast('Settings saved.');
  });
  document.getElementById('btn-reset-local').addEventListener('click', () => {
    if (!window.confirm('Clear every portfolio, account, note and setting saved in this browser? This can\'t be undone. Download a backup first if you might want them.')) return;
    StorageEngine.reset();
    location.hash = '';
    location.reload();
  });

  bindAlertsInbox();

  // Stock Research Modal bindings
  document.getElementById('btn-close-stock').addEventListener('click', () => document.getElementById('stock-modal').classList.add('hidden'));
  document.getElementById('stock-modal').addEventListener('click', (e) => { if (e.target.id === 'stock-modal') e.target.classList.add('hidden'); });
  document.querySelectorAll('.stock-tf-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      state.stockModalTf = btn.dataset.tf;
      renderStockModal();
    });
  });
  ['stock-ov-sma20', 'stock-ov-sma50', 'stock-ov-trades', 'stock-ov-divs'].forEach(id => {
    document.getElementById(id).addEventListener('change', renderStockModal);
  });
  document.getElementById('btn-stock-watch').addEventListener('click', () => {
    const sym = state.stockModalTicker;
    if (state.watchlist.some(w => w.ticker === sym)) {
      window.removeWatchlistTicker(sym);
    } else {
      window.addWatchlistTicker(sym);
    }
    renderStockModal();
  });
  document.getElementById('btn-stock-buy').addEventListener('click', () => window.quickBuyTicker(state.stockModalTicker, 'Buy'));
  document.getElementById('btn-stock-sell').addEventListener('click', () => window.quickBuyTicker(state.stockModalTicker, 'Sell'));
  document.getElementById('btn-stock-refresh').addEventListener('click', async () => {
    const sym = state.stockModalTicker;
    MarketClient.expireHistory(sym);
    await MarketClient.fetchQuotes([sym], { silent: false });
    renderStockModal();
  });

  // Analysis settings drawer
  document.getElementById('btn-toggle-settings').addEventListener('click', () => {
    const d = document.getElementById('analysis-settings-drawer');
    const hidden = d.classList.toggle('hidden');
    document.getElementById('btn-toggle-settings').setAttribute('aria-expanded', String(!hidden));
  });
  document.getElementById('setting-include-divs').addEventListener('change', (e) => {
    state.settings.includeDividends = e.target.checked;
    StorageEngine.save();
    updateAll();
  });
  document.getElementById('setting-provisional').addEventListener('change', (e) => {
    state.settings.useProvisional = e.target.checked;
    StorageEngine.save();
    updateAll();
  });
  document.getElementById('setting-accounting').addEventListener('change', (e) => {
    state.settings.accountingMethod = e.target.value;
    StorageEngine.save();
    updateAll();
    window.showToast(`${{ FIFO: 'The oldest shares now sell first', LIFO: 'The newest shares now sell first', AVG: 'Your average cost is now used' }[e.target.value]}.`);
  });
  document.getElementById('setting-rf-rate').addEventListener('change', (e) => {
    state.settings.rfRate = Math.max(0, Math.min(15, parseFloat(e.target.value) || 4.0));
    StorageEngine.save();
    updateAll();
  });

  // Header Actions
  document.addEventListener('click', (e) => { if (e.target.closest('[data-share-open]')) window.openShareModal(); });
  document.getElementById('btn-refresh').addEventListener('click', async () => {
    const icon = document.getElementById('refresh-icon');
    icon.classList.add('animate-spin');
    try {
      await fetchLiveStockPrices(window.getTrackedTickers(), { silent: false });
    } finally {
      icon.classList.remove('animate-spin');
    }
  });

  // Portfolio Name & Multi-Portfolio Switcher
  document.getElementById('input-portfolio-name').addEventListener('input', (e) => {
    const name = e.target.value || 'Untitled Portfolio';
    document.querySelectorAll('[data-pf-name]').forEach(el => { el.textContent = name; });
    if (state.portfolios[state.activePortfolioId]) state.portfolios[state.activePortfolioId].name = name;
    populatePortfolioSelect();
    window.markPortfolioUnsaved();
  });

  document.getElementById('btn-new-portfolio').addEventListener('click', () => {
    StorageEngine.save();
    const customIdx = Object.keys(state.portfolios).length + 1;
    const id = `custom_${Date.now().toString(36)}`;
    const name = `Portfolio ${customIdx}`;
    state.portfolios[id] = blankPortfolio(id, name);
    switchPortfolio(id);
    window.cloudSync.queue([id]);
    document.getElementById('portfolios-modal').classList.add('hidden');
    window.switchTab('home'); window.scrollTo(0, 0);
    window.showToast(`Created "${name}".`);
  });

  document.getElementById('btn-dup-portfolio').addEventListener('click', () => {
    StorageEngine.save();
    const curr = state.portfolios[state.activePortfolioId];
    const id = `clone_${Date.now().toString(36)}`;
    const name = `${curr?.name || 'Portfolio'} Copy`;
    state.portfolios[id] = {
      id,
      name,
      accounts: JSON.parse(JSON.stringify(state.accounts)),
      transactions: JSON.parse(JSON.stringify(state.transactions)),
      selectedTickers: Array.from(state.selectedTickers),
      customSectors: JSON.parse(JSON.stringify(state.customSectors)),
      targetWeights: JSON.parse(JSON.stringify(state.targetWeights))
    };
    switchPortfolio(id);
    window.cloudSync.queue([id]);
    window.showToast(`Copied to “${name}”.`);
  });

  document.getElementById('btn-del-portfolio').addEventListener('click', () => {
    const p = state.portfolios[state.activePortfolioId];
    const nextId = Object.keys(state.portfolios).find(k => k !== p.id);
    const where = p.cloudId && p.owner === accountPlan.user?.id ? 'this browser and your account' : 'this browser';
    if (!nextId || !window.confirm(`Delete “${p.name}” and its ${state.transactions.length} trade${state.transactions.length === 1 ? '' : 's'} from ${where}?`)) return;
    switchPortfolio(nextId);
    delete state.portfolios[p.id];
    window.cloudSync.removed(p);
    StorageEngine.save();
    populatePortfolioSelect();
    updateAll();
    window.showToast(`Deleted "${p.name}".`);
  });

  document.getElementById('btn-open-portfolio').addEventListener('click', () => {
    const id = document.getElementById('select-saved-portfolio').value;
    switchPortfolio(id);
    document.getElementById('portfolios-modal').classList.add('hidden');
    window.showToast(`Loaded "${state.portfolios[id]?.name || id}".`);
  });

  // Top Holdings Controls
  document.getElementById('th-quarter-select').addEventListener('change', (e) => {
    state.thQuarter = e.target.value;
    updateAll();
  });
  document.getElementById('th-search').addEventListener('input', (e) => {
    state.searchTopHoldings = e.target.value;
    updateAll();
  });
  document.getElementById('th-filter-status').addEventListener('change', (e) => {
    state.filterStatus = e.target.value;
    updateAll();
  });
  document.getElementById('btn-export-holdings-csv').addEventListener('click', () => {
    const pData = computePortfolio();
    downloadCsv('folio_holdings.csv',
      ['Ticker', 'Name', 'Sector', 'Shares', 'Price', 'AvgCost', 'CostBasis', 'MarketValue', 'UnrealizedPnL', 'WeightPct'],
      pData.selectedOpen.map(h => [h.ticker, h.name, h.sector, h.shares.toFixed(4), h.price.toFixed(2), h.noCost ? '' : h.avgBuy.toFixed(2), h.noCost || h.partCost ? '' : h.costBasis.toFixed(2), h.marketValue.toFixed(2), h.noCost || h.partCost ? '' : h.unrealizedPnL.toFixed(2), h.weight.toFixed(2)])
    );
    window.showToast('Holdings downloaded.');
  });

  // Markets & watchlist controls
  document.getElementById('btn-wl-refresh').addEventListener('click', () => {
    fetchLiveStockPrices(window.getTrackedTickers(), { silent: false });
  });
  bindStockAutocomplete({
    inputEl: document.getElementById('wl-search-input'),
    dropdownEl: document.getElementById('wl-search-dropdown'),
    onSelect: (sym) => {
      document.getElementById('wl-search-input').value = '';
      window.addWatchlistTicker(sym);
    }
  });
  document.getElementById('btn-wl-compare-add').addEventListener('click', () => {
    const inp = document.getElementById('wl-compare-add');
    const sym = inp.value.trim().toUpperCase().replace(/[^A-Z0-9.\-]/g, '');
    if (sym) { window.addCompareTicker(sym); inp.value = ''; }
  });
  document.getElementById('wl-compare-add').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); document.getElementById('btn-wl-compare-add').click(); }
  });
  document.querySelectorAll('.wl-tf-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      state.wlCompareRange = btn.dataset.wltf;
      StorageEngine.save();
      renderWatchlist();
    });
  });
  document.getElementById('wl-iv').addEventListener('click', (e) => {
    const b = e.target.closest('[data-iv]'); if (!b || b.disabled) return;
    state.wlCompareInterval = b.dataset.iv;
    renderWatchlist();
  });
  document.getElementById('stock-iv').addEventListener('click', (e) => {
    const b = e.target.closest('[data-iv]'); if (!b || b.disabled) return;
    state.stockModalInterval = b.dataset.iv;
    renderStockModal();
  });

  // Transactions & Quick Trade Composer Controls
  bindStockAutocomplete({
    inputEl: document.getElementById('txq-ticker'),
    dropdownEl: document.getElementById('txq-dropdown'),
    onSelect: (sym) => {
      document.getElementById('txq-ticker').value = sym;
      fillTradePrice(sym);
    }
  });
  const updateTxqPreview = () => {
    const sh = parseFloat(document.getElementById('txq-shares').value) || 0;
    const px = parseFloat(document.getElementById('txq-price').value) || 0;
    const act = document.getElementById('txq-action').value;
    const el = document.getElementById('txq-total-preview');
    el.textContent = sh > 0 && px > 0 ? `Total: ${act === 'Sell' ? '+' : ''}${fmtUSD(sh * px)}` : '';
  };
  ['txq-shares', 'txq-price', 'txq-action'].forEach(id => {
    document.getElementById(id).addEventListener('input', updateTxqPreview);
    document.getElementById(id).addEventListener('change', updateTxqPreview);
  });
  document.getElementById('btn-txq-fetch-px').addEventListener('click', async (e) => {
    const sym = document.getElementById('txq-ticker').value.trim().toUpperCase().replace(/[^A-Z0-9.\-]/g, ''), btn = e.currentTarget;
    if (!sym) { window.showToast('Enter a ticker first.', 'error'); return; }
    const date = document.getElementById('txq-date').value || TODAY_STR;
    btn.disabled = true;
    const bar = await closingBar(sym, date).finally(() => { btn.disabled = false; });
    if (!bar) { window.showToast(`We couldn’t find ${sym}’s price on ${fullDate(date)}. Type what you paid.`, 'error'); return; }
    document.getElementById('txq-price').value = String(Number(bar.close.toFixed(bar.close < 1 ? 4 : 2)));
    updateTxqPreview();
    window.showToast(`Filled in ${sym}’s price on ${fullDate(bar.date)}: ${fmtPx(bar.close)}.${bar.split ? ' It has split since, so use the number of shares as it counts today.' : ''}`);
  });
  let logging = false;
  document.getElementById('tx-quick-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (logging) return;
    const ticker = document.getElementById('txq-ticker').value.trim().toUpperCase().replace(/[^A-Z0-9.\-]/g, '');
    const action = document.getElementById('txq-action').value === 'Sell' ? 'Sell' : 'Buy';
    const date = document.getElementById('txq-date').value || TODAY_STR;
    const shares = parseFloat(document.getElementById('txq-shares').value);
    if (!ticker || !(shares > 0)) { document.getElementById(ticker ? 'txq-shares' : 'txq-ticker').focus(); window.showToast(ticker ? `Enter how many shares of ${ticker}.` : 'Choose a stock first.', 'error'); return; }
    if (date > TODAY_STR) { window.showToast('Trade date cannot be in the future.', 'error'); return; }
    const account = document.getElementById('txq-acct').value;
    const held = heldIn(ticker, account, date);
    if (action === 'Sell' && shares > held + 1e-6) {
      window.showToast(`You held ${fmtNum(held)} ${ticker} in ${accountById(account).name} on ${fullDate(date)}, so this sale is too large.`, 'error');
      return;
    }
    let price = parseFloat(document.getElementById('txq-price').value), message;
    const priceUnknown = !(price > 0);
    if (priceUnknown && action === 'Sell') { window.showToast('Enter the sale price per share.', 'error'); return; }
    if (priceUnknown) {
      logging = true;
      const bar = await closingBar(ticker, date).finally(() => { logging = false; });
      if (!bar) { window.showToast('Enter the price per share.', 'error'); return; }
      price = Number(bar.close.toFixed(4));
      message = `Tracking ${ticker} from its close of ${fmtPx(price)}. Add your actual cost in Transactions for gains and taxes.${bar.split ? ' Use today’s share count after splits.' : ''}`;
    }
    logTrade({ ticker, action, shares, price, priceUnknown, date, account, message });
    fetchLiveStockPrices([ticker], { silent: true });
    document.getElementById('txq-shares').value = '';
    updateTxqPreview();
  });

  document.getElementById('btn-export-tx-csv').addEventListener('click', () => {
    downloadCsv('folio_transactions.csv',
      ['ID', 'Ticker', 'Date', 'Action', 'Shares', 'Price', 'TotalUSD', 'Account'],
      viewTransactions().map(t => [t.id, t.ticker, t.dateUnknown ? '' : t.date, t.action, t.shares, costUnknown(t) ? '' : t.price, costUnknown(t) ? '' : ((Number(t.shares) || 0) * (Number(t.price) || 0)).toFixed(2), accountById(accountOf(t)).name])
    );
    window.showToast('Transactions downloaded.');
  });
  bindTxInlineEdits();
  // What a filter finds should be in view, not behind a closed group.
  const openAllGroups = () => {
    ['This month', 'Last month', 'Earlier this year', 'Last year', 'Older'].forEach(k => state.openBuckets.add(k));
    state.transactions.forEach(t => state.openBuckets.add((t.ticker || 'NEW').toUpperCase()));
  };
  document.getElementById('tx-filter-action').addEventListener('change', (e) => {
    state.txFilterAction = e.target.value;
    if (e.target.value !== 'all') openAllGroups();
    renderTransactions();
  });
  document.getElementById('tx-filter-search').addEventListener('input', (e) => {
    state.txFilterSearch = e.target.value;
    if (e.target.value.trim()) openAllGroups();
    renderTransactions();
  });
  document.getElementById('tx-group-select').addEventListener('change', (e) => {
    state.txGroupMode = e.target.value;
    renderTransactions();
  });
  document.getElementById('btn-tx-toggle-all').addEventListener('click', (e) => {
    state.bucketsTouched = true;
    if (e.currentTarget.textContent === 'Close all') state.openBuckets.clear(); else openAllGroups();
    renderTransactions();
  });

  // Structure & Rebalance Planner Controls
  document.getElementById('struct-quarter-select').addEventListener('change', (e) => {
    window.selectStructureQuarter(Number(e.target.value));
  });
  document.getElementById('struct-view-mode').addEventListener('change', (e) => {
    state.structViewMode = e.target.value;
    updateAll();
  });
  document.getElementById('struct-search').addEventListener('input', (e) => {
    state.searchStructure = e.target.value;
    updateAll();
  });
  document.getElementById('btn-struct-select-all').addEventListener('click', () => {
    const pData = computePortfolio();
    pData.allHoldings.forEach(h => state.selectedTickers.add(h.ticker));   // also the ones they've sold since
    window.markPortfolioUnsaved();
    updateAll();
  });
  document.getElementById('reb-cash-input').addEventListener('input', () => renderRebalancer(computePortfolio()));
  document.getElementById('reb-no-sell').addEventListener('change', () => renderRebalancer(computePortfolio()));
  document.getElementById('btn-reb-equal').addEventListener('click', () => {
    const pData = computePortfolio();
    if (!pData.selectedOpen.length) return;
    pData.selectedOpen.forEach(h => { state.targetWeights[h.ticker] = 100 / pData.selectedOpen.length; });
    StorageEngine.save();
    renderRebalancer(pData);
  });
  document.getElementById('btn-reb-riskparity').addEventListener('click', async () => {
    const tickers = computePortfolio().selectedOpen.map(h => h.ticker);
    if (!tickers.length) return;
    await loadPast(tickers);
    const swings = tickers.map(yearlySwing), known = swings.filter(Boolean).sort((a, b) => a - b);
    if (!known.length) { window.showToast('Prices aren’t loading right now. Try again in a moment.', 'error'); return; }
    // A stock too new to have a swing of its own counts as an ordinary one of yours.
    const calm = swings.map(v => 1 / Math.max(0.05, v || known[known.length >> 1])), sum = calm.reduce((a, b) => a + b, 0);
    tickers.forEach((t, i) => { state.targetWeights[t] = calm[i] / sum * 100; });
    StorageEngine.save();
    renderRebalancer(computePortfolio());
    window.showToast('Set targets so steadier holdings get more.');
  });
  document.getElementById('btn-reb-current').addEventListener('click', () => {
    const pData = computePortfolio();
    pData.selectedOpen.forEach(h => { delete state.targetWeights[h.ticker]; });
    StorageEngine.save();
    renderRebalancer(pData);
  });

  // Performance Controls
  document.querySelectorAll('.perf-weight-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      state.perfWeightMode = btn.dataset.weight;
      setPressed('.perf-weight-btn', b => b.dataset.weight === state.perfWeightMode);
      updateAll();
    });
  });
  document.querySelectorAll('.perf-range-btn').forEach(btn => {
    btn.addEventListener('click', () => setPerfRange(btn.dataset.range));
  });
  ['from', 'to'].forEach(end => document.getElementById(`perf-${end}`).addEventListener('change', (e) => pickPerfDate(end, e.target.value)));
  document.getElementById('perf-dates').addEventListener('focusout', () => setTimeout(() => drawPerfDates(computeDynamicPerformanceSeries().pts), 0)); // a half-typed date goes back to the real one
  document.getElementById('perf-quick').addEventListener('click', (e) => { const b = e.target.closest('[data-perf-from]'); if (b) setPerfRange('CUSTOM', [b.dataset.perfFrom, b.dataset.perfTo]); });
  document.getElementById('perf-benchmark').addEventListener('change', (e) => {
    state.perfBenchmark = e.target.value;
    updateAll();
  });
  document.getElementById('perf-show-tx').addEventListener('change', () => updateAll());
  document.getElementById('btn-perf-expand').addEventListener('click', () => {
    state.perfExpanded = !state.perfExpanded;
    setPressed('#btn-perf-expand', () => state.perfExpanded);
    updateAll();
  });
  document.getElementById('btn-toggle-qrd').addEventListener('click', () => {
    const d = document.getElementById('qrd-drawer');
    const hidden = d.classList.toggle('hidden');
    document.getElementById('qrd-arrow').classList.toggle('is-open', !hidden);
    if (!hidden) updateAll();
  });

  // Dividends & Passive Income Controls
  document.querySelectorAll('.div-range-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      state.divRange = btn.dataset.divrange;
      setPressed('.div-range-btn', b => b.dataset.divrange === state.divRange);
      renderDividends();
    });
  });
  document.getElementById('panel-dividends').addEventListener('click', (e) => {
    const at = (key) => e.target.closest(`[data-${key}]`)?.dataset, by = at('divby')?.divby, count = at('div-count')?.divCount;
    if (by) { divBy = by; renderDividends(); }
    else if (count) window.toggleSelectTicker(count);
    else if (at('div-why')) { if (divBy !== 'stock') { divBy = 'stock'; renderDividends(); } document.getElementById('div-ledger').scrollIntoView({ behavior: 'smooth', block: 'start' }); }
  });

  document.getElementById('ov-sector-details').addEventListener('toggle', (e) => { if (e.target.open) renderOverviewSectors(computePortfolio()); });
  document.getElementById('panel-holdings').addEventListener('click', (e) => {
    const sym = e.target.closest('[data-backer-sym]')?.dataset.backerSym;
    if (sym) { e.stopPropagation(); window.folioCI?.openDetail(sym); }
  });

  // Hedge funds
  document.getElementById('hf-select').addEventListener('change', (e) => {
    window.selectHedgeFund(e.target.value);
  });
  // Responsive chart redraw
  let resizeTimer;
  window.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => { updateAll(); if (state.activeTab === 'research') drawRsChart(); }, 140);
  });
}
