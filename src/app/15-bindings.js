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
    document.getElementById('privacy-label').textContent = on ? 'Show amounts' : 'Hide amounts';
  };
  window.togglePrivacy = () => {
    const on = document.documentElement.classList.toggle('folio-private');
    try { localStorage.setItem('folio_private', on ? '1' : '0'); } catch { /* private browsing */ }
    syncPrivacyButton();
    updateAll();
    if (state.activeTab === 'research') drawRsChart();
    window.showToast(on ? 'Amounts hidden. Percentages and prices still show. Press H to show them.' : 'Amounts are showing again.');
  };
  syncPrivacyButton();
  document.getElementById('btn-privacy-toggle').addEventListener('click', () => window.togglePrivacy());
  document.getElementById('btn-theme-toggle').addEventListener('click', () => {
    const isDark = document.documentElement.classList.toggle('dark');
    document.getElementById('theme-label').textContent = isDark ? 'Light mode' : 'Dark mode';
    try { localStorage.setItem('folio_theme', isDark ? 'dark' : 'light'); } catch { /* private browsing */ }
    updateAll();
    if (state.activeTab === 'research') drawRsChart();
  });

  // Tabs
  document.querySelectorAll('.tab-btn').forEach(btn => {
    btn.addEventListener('click', () => window.switchTab(btn.dataset.tab));
  });

  // Global Search & Command Palette (⌘K / Ctrl+K)
  bindStockAutocomplete({
    inputEl: document.getElementById('global-stock-search'),
    dropdownEl: document.getElementById('global-search-dropdown'),
    onSelect: (sym) => {
      document.getElementById('global-stock-search').value = '';
      document.getElementById('global-stock-search').blur();
      window.openStock(sym);
    },
    onPerson: (username) => {
      document.getElementById('global-stock-search').value = '';
      document.getElementById('global-stock-search').blur();
      window.openMember(username);
    }
  });
  document.getElementById('btn-open-cmdk').addEventListener('click', window.openCmdk);
  document.getElementById('cmdk-modal').addEventListener('click', (e) => {
    if (e.target.id === 'cmdk-modal') document.getElementById('cmdk-modal').classList.add('hidden');
  });

  let cmdkDebounce = null;
  document.getElementById('cmdk-input').addEventListener('input', (e) => {
    cmdkSelectedIdx = 0;
    renderCmdk();
    const q = e.target.value.trim();
    clearTimeout(cmdkDebounce);
    if (q.length >= 2) {
      cmdkDebounce = setTimeout(async () => {
        const rem = await MarketClient.searchRemote(q);
        if (document.getElementById('cmdk-input').value.trim() === q && rem.length) renderCmdk(rem);
      }, 260);
    }
  });
  document.getElementById('cmdk-input').addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      cmdkSelectedIdx = Math.min(Math.max(0, cmdkItems.length - 1), cmdkSelectedIdx + 1);
      renderCmdk();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      cmdkSelectedIdx = Math.max(0, cmdkSelectedIdx - 1);
      renderCmdk();
    } else if (e.key === 'Enter' && cmdkItems.length) {
      e.preventDefault();
      const chosen = cmdkItems[cmdkSelectedIdx] || cmdkItems[0];
      document.getElementById('cmdk-modal').classList.add('hidden');
      if (chosen && chosen.run) chosen.run();
    }
  });

  document.addEventListener('keydown', (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      window.openCmdk();
    } else if (e.key === '/' && !['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) {
      e.preventDefault();
      document.getElementById('global-stock-search').focus();
    }
  });

  // Header Modals: Profile, Alerts, Membership Diagnostics, Creator
  // Header pages: My Portfolio, Profile, Alerts, Workspace, Membership
  document.addEventListener('click', (e) => {
    if (e.target.closest('[data-badges-jump]')) setTimeout(() => document.getElementById('profile-badges-card')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 80);
    const page = e.target.closest('[data-page]')?.dataset.page;
    if (!page) return;
    ({ profile: window.openProfileModal, alerts: window.openNotificationsModal, activity: openActivity, workspace: window.openMembershipModal })[page]?.() ?? window.switchTab(page);
  });
  document.querySelectorAll('[data-billing]').forEach(b => b.addEventListener('click', () => { billingPeriod = b.dataset.billing; renderMembership(); }));
  document.getElementById('promo-form').addEventListener('submit', (e) => { e.preventDefault(); redeemPromo(document.getElementById('promo-code').value); });
  document.getElementById('plan-promo').addEventListener('click', (e) => { if (e.target.closest('[data-promo-keep]')) openBilling('checkout'); });
  document.getElementById('btn-plan-free').addEventListener('click', () => {
    if (!accountPlan.user) window.openAuthModal('signup'); else window.switchTab('top-holdings');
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

  document.getElementById('btn-run-diag').addEventListener('click', window.runMarketDiagnostics);

  document.getElementById('btn-open-creator').addEventListener('click', window.openCreatorModal);
  document.getElementById('btn-close-creator').addEventListener('click', () => document.getElementById('creator-modal').classList.add('hidden'));
  document.getElementById('creator-modal').addEventListener('click', (e) => { if (e.target.id === 'creator-modal') e.target.classList.add('hidden'); });
  ['creator-bio', 'creator-tags', 'creator-verified-toggle'].forEach(id => {
    document.getElementById(id).addEventListener('input', window.renderCreatorPreview);
    document.getElementById(id).addEventListener('change', window.renderCreatorPreview);
  });
  document.getElementById('btn-copy-creator-card').addEventListener('click', () => {
    const pData = computePortfolio();
    const portName = document.getElementById('input-portfolio-name').value || DEFAULT_NAME;
    const top = [...pData.selectedOpen].sort((a, b) => b.weight - a.weight).slice(0, 5)
      .map(h => `${h.ticker} (${h.weight.toFixed(1)}%)`).join(', ');
    const md = `### ${portName} — ${[state.profile.displayName, state.profile.handle].filter(Boolean).join(' ') || 'Folio'}\n` +
      `> ${state.profile.bio}\n` +
      `- **Total Return:** ${fmtPct(pData.totalReturnPct, true)}${pData.annualizedReturnPct == null ? '' : ` · **Annualized:** ${fmtPct(pData.annualizedReturnPct, true)}`}\n` +
      `- **Tags:** ${state.profile.tags}\n` +
      `- **Top Positions:** ${top}`;
    const tmp = document.createElement('textarea');
    tmp.value = md;
    document.body.appendChild(tmp);
    tmp.select();
    try { document.execCommand('copy'); } catch (_) {}
    tmp.remove();
    window.showToast('Creator strategy Markdown copied to clipboard.');
  });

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
    delete state.historyCache[`${sym}:${state.stockModalTf}:${chartInterval(state.stockModalTf, state.stockModalInterval)}`];
    await MarketClient.fetchQuotes([sym], { silent: false });
    renderStockModal();
  });

  // Analysis settings drawer
  document.getElementById('btn-toggle-settings').addEventListener('click', () => {
    const d = document.getElementById('analysis-settings-drawer');
    const hidden = d.classList.toggle('hidden');
    document.getElementById('btn-toggle-settings').setAttribute('aria-expanded', String(!hidden));
    document.getElementById('btn-toggle-settings').classList.toggle('!text-emerald-600', !hidden);
  });
  document.getElementById('setting-compact').checked = state.settings.compactHeader !== false;
  document.getElementById('setting-compact').addEventListener('change', (e) => {
    state.settings = { ...state.settings, compactHeader: e.target.checked };
    StorageEngine.save();
    applyCompactHeader();
  });
  document.getElementById('btn-title-switch').addEventListener('click', () => {
    const d = document.getElementById('portfolio-ribbon'); d.open = !d.open;
    if (d.open) document.getElementById('select-saved-portfolio').focus();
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
    window.showToast(`Cost-basis accounting switched to ${e.target.value}.`);
  });
  document.getElementById('setting-rf-rate').addEventListener('change', (e) => {
    state.settings.rfRate = Math.max(0, Math.min(15, parseFloat(e.target.value) || 4.0));
    StorageEngine.save();
    updateAll();
  });

  // Header Actions
  document.getElementById('btn-share').addEventListener('click', () => {
    if (typeof window.openShareModal === 'function') window.openShareModal();
  });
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
    document.getElementById('header-portfolio-title').textContent = name;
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
    window.switchTab('top-holdings');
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
    window.showToast(`Cloned into "${name}".`);
  });

  document.getElementById('btn-del-portfolio').addEventListener('click', () => {
    const p = state.portfolios[state.activePortfolioId];
    const nextId = Object.keys(state.portfolios).find(k => k !== p.id);
    const where = p.cloudId && p.owner === accountPlan.user?.id ? 'this browser and your account' : 'this browser';
    if (!nextId || !window.confirm(`Delete "${p.name}" and its ${state.transactions.length} trade(s) from ${where}?`)) return;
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
      pData.selectedOpen.map(h => [h.ticker, h.name, h.sector, h.shares.toFixed(4), h.price.toFixed(2), h.avgBuy.toFixed(2), h.costBasis.toFixed(2), h.marketValue.toFixed(2), h.unrealizedPnL.toFixed(2), h.weight.toFixed(2)])
    );
    window.showToast('Exported open holdings CSV.');
  });

  // Markets & Watchlist Controls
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
    el.textContent = `Est Total: ${act === 'Sell' ? '+' : ''}${fmtUSD(sh * px)}`;
  };
  ['txq-shares', 'txq-price', 'txq-action'].forEach(id => {
    document.getElementById(id).addEventListener('input', updateTxqPreview);
    document.getElementById(id).addEventListener('change', updateTxqPreview);
  });
  document.getElementById('btn-txq-fetch-px').addEventListener('click', async () => {
    const sym = document.getElementById('txq-ticker').value.trim().toUpperCase().replace(/[^A-Z0-9.\-]/g, '');
    if (!sym) { window.showToast('Enter a ticker first.', 'error'); return; }
    const dt = document.getElementById('txq-date').value;
    await MarketClient.fetchQuotes([sym], { silent: true });
    const hist = await MarketClient.fetchHistory([sym], '2y', '1d');
    const bars = hist[sym]?.bars || [];
    const match = dt ? (bars.find(b => b.date >= dt) || bars[bars.length - 1]) : bars[bars.length - 1];
    const px = match ? match.close : getMeta(sym).price;
    document.getElementById('txq-price').value = Number(px).toFixed(2);
    updateTxqPreview();
    window.showToast(`Filled ${sym} reference price (${fmtPx(px)}).`);
  });
  document.getElementById('tx-quick-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const ticker = document.getElementById('txq-ticker').value.trim().toUpperCase().replace(/[^A-Z0-9.\-]/g, '');
    const action = document.getElementById('txq-action').value === 'Sell' ? 'Sell' : 'Buy';
    const date = document.getElementById('txq-date').value || TODAY_STR;
    const shares = parseFloat(document.getElementById('txq-shares').value);
    const price = parseFloat(document.getElementById('txq-price').value) || getMeta(ticker).price;
    if (!ticker || !Number.isFinite(shares) || shares <= 0 || !Number.isFinite(price) || price <= 0) {
      window.showToast('Provide a valid ticker, positive shares, and price.', 'error');
      return;
    }
    if (date > TODAY_STR) { window.showToast('Trade date cannot be in the future.', 'error'); return; }
    const account = document.getElementById('txq-acct').value;
    const held = heldIn(ticker, account, date);
    if (action === 'Sell' && shares > held + 1e-6) {
      window.showToast(`You held ${fmtNum(held)} ${ticker} in ${accountById(account).name} on ${date}, so this sale is too large.`, 'error');
      return;
    }
    logTrade({ ticker, action, shares, price, date, account });
    fetchLiveStockPrices([ticker], { silent: true });
    document.getElementById('txq-shares').value = '';
    updateTxqPreview();
  });

  document.getElementById('btn-add-tx').addEventListener('click', () => window.openHoldingModal());
  document.getElementById('btn-add-holding-tx').addEventListener('click', () => window.openHoldingModal());
  document.getElementById('btn-export-tx-csv').addEventListener('click', () => {
    downloadCsv('folio_transactions.csv',
      ['ID', 'Ticker', 'Date', 'Action', 'Shares', 'Price', 'TotalUSD', 'Account'],
      viewTransactions().map(t => [t.id, t.ticker, t.dateUnknown ? '' : t.date, t.action, t.shares, t.price, ((Number(t.shares) || 0) * (Number(t.price) || 0)).toFixed(2), accountById(accountOf(t)).name])
    );
    window.showToast('Exported transaction ledger CSV.');
  });
  bindTxInlineEdits();
  document.getElementById('tx-filter-action').addEventListener('change', (e) => {
    state.txFilterAction = e.target.value;
    renderTransactions();
  });
  document.getElementById('tx-filter-search').addEventListener('input', (e) => {
    state.txFilterSearch = e.target.value;
    renderTransactions();
  });
  document.getElementById('tx-group-select').addEventListener('change', (e) => {
    state.txGroupMode = e.target.value;
    renderTransactions();
  });
  document.getElementById('btn-tx-regroup').addEventListener('click', () => {
    renderTransactions();
    window.showToast('Transactions regrouped.');
  });
  document.getElementById('btn-tx-collapse-all').addEventListener('click', () => {
    state.openBuckets.clear();
    renderTransactions();
  });
  document.getElementById('btn-tx-expand-all').addEventListener('click', () => {
    ['This month', 'Last month', 'Earlier this year', 'Last year', 'A long time ago'].forEach(k => state.openBuckets.add(k));
    state.transactions.forEach(t => state.openBuckets.add((t.ticker || 'NEW').toUpperCase()));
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
    pData.openHoldings.forEach(h => state.selectedTickers.add(h.ticker));
    window.markPortfolioUnsaved();
    updateAll();
  });
  document.getElementById('reb-cash-input').addEventListener('input', () => renderRebalancer(computePortfolio()));
  document.getElementById('reb-no-sell').addEventListener('change', () => renderRebalancer(computePortfolio()));
  document.getElementById('btn-reb-equal').addEventListener('click', () => {
    const pData = computePortfolio();
    if (!pData.selectedOpen.length) return;
    const eq = Number((100 / pData.selectedOpen.length).toFixed(1));
    pData.selectedOpen.forEach(h => { state.targetWeights[h.ticker] = eq; });
    StorageEngine.save();
    renderRebalancer(pData);
  });
  document.getElementById('btn-reb-riskparity').addEventListener('click', () => {
    const pData = computePortfolio();
    const stats = computePortfolioRiskStats(pData.selectedOpen);
    if (!stats.assets.length) return;
    const invVols = stats.assets.map(a => 1 / Math.max(0.05, a.annVol));
    const sumInv = invVols.reduce((s, v) => s + v, 0) || 1;
    stats.assets.forEach((a, i) => {
      state.targetWeights[a.ticker] = Number(((invVols[i] / sumInv) * 100).toFixed(1));
    });
    StorageEngine.save();
    renderRebalancer(pData);
    window.showToast('Set targets so steadier holdings get more.');
  });
  document.getElementById('btn-reb-current').addEventListener('click', () => {
    const pData = computePortfolio();
    pData.selectedOpen.forEach(h => { state.targetWeights[h.ticker] = Number(h.weight.toFixed(1)); });
    StorageEngine.save();
    renderRebalancer(pData);
  });

  // Performance Controls
  document.querySelectorAll('.perf-weight-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      state.perfWeightMode = btn.dataset.weight;
      document.querySelectorAll('.perf-weight-btn').forEach(b => {
        const on = b.dataset.weight === state.perfWeightMode;
        b.className = on
          ? 'perf-weight-btn px-3 py-1.5 rounded-lg font-semibold bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-sm'
          : 'perf-weight-btn px-3 py-1.5 rounded-lg font-medium text-slate-500 dark:text-slate-400';
      });
      updateAll();
    });
  });
  document.querySelectorAll('.perf-range-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      state.perfRange = btn.dataset.range;
      document.querySelectorAll('.perf-range-btn').forEach(b => {
        const on = b.dataset.range === state.perfRange;
        b.className = on
          ? 'perf-range-btn px-2.5 py-1 rounded-lg font-semibold bg-white dark:bg-slate-700 text-emerald-600 dark:text-emerald-400 shadow-sm'
          : 'perf-range-btn px-2.5 py-1 rounded-lg text-slate-500 dark:text-slate-400';
      });
      updateAll();
    });
  });
  document.getElementById('perf-benchmark').addEventListener('change', (e) => {
    state.perfBenchmark = e.target.value;
    const bmInfo = BENCHMARK_PROFILES[state.perfBenchmark] || BENCHMARK_PROFILES.SPY;
    document.getElementById('perf-bm-label').textContent = bmInfo.name;
    updateAll();
  });
  document.getElementById('perf-show-tx').addEventListener('change', () => updateAll());
  document.getElementById('btn-perf-expand').addEventListener('click', () => {
    state.perfExpanded = !state.perfExpanded;
    updateAll();
  });
  document.getElementById('btn-toggle-qrd').addEventListener('click', () => {
    const d = document.getElementById('qrd-drawer');
    const hidden = d.classList.toggle('hidden');
    document.getElementById('qrd-arrow').innerHTML = hidden ? '&#9656;' : '&#9662;';
    if (!hidden) updateAll();
  });

  // Dividends & Passive Income Controls
  document.querySelectorAll('.div-range-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      state.divRange = btn.dataset.divrange;
      document.querySelectorAll('.div-range-btn').forEach(b => {
        const on = b.dataset.divrange === state.divRange;
        b.className = on
          ? 'div-range-btn px-3 py-1 rounded-lg font-semibold bg-white dark:bg-slate-700 text-emerald-600 dark:text-emerald-400 shadow-sm'
          : 'div-range-btn px-3 py-1 rounded-lg text-slate-500 dark:text-slate-400';
      });
      renderDividends();
    });
  });
  document.getElementById('div-mode-select').addEventListener('change', (e) => {
    state.divMode = e.target.value;
    renderDividends();
  });
  document.getElementById('btn-pi-refresh').addEventListener('click', () => {
    fetchLiveStockPrices(window.getTrackedTickers(), { silent: false });
  });

  document.getElementById('ov-sector-details').addEventListener('toggle', (e) => { if (e.target.open) renderOverviewSectors(computePortfolio()); });
  document.getElementById('panel-top-holdings').addEventListener('click', (e) => {
    const sym = e.target.closest('[data-backer-sym]')?.dataset.backerSym;
    if (sym) { e.stopPropagation(); window.switchTab('ci-watch'); window.folioCI?.openDetail(sym); }
  });

  // Hedge Funds & DRIP Simulator Controls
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
