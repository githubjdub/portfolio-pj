// Controls on the tax, planning and simulator pages. Runs once, when this file loads.
(function bindTools() {
  // Tax Estimator & Tax Harvester Controls
  bindTaxReturn();
  document.getElementById('harv-bracket').addEventListener('change', () => renderTaxHarvester(computePortfolio()));
  document.getElementById('harv-account').addEventListener('change', () => {
    renderTaxHarvester(computePortfolio());
  });

  bindNetWorth();
  // Retirement Controls
  bindRetIntro();
  document.getElementById('btn-ret-sync').addEventListener('click', () => {
    const pData = computePortfolio();
    rememberInput('ret-savings', pData.totalSelectedMV.toFixed(2));
    renderRetirement();
    window.showToast('Synced retirement starting balance to portfolio value.');
  });
  ['ret-age', 'ret-savings', 'ret-monthly', 'ret-target-age', 'ret-spend', 'ret-ss', 'ret-return', 'ret-vol'].forEach(id => {
    document.getElementById(id).addEventListener('change', renderRetirement);
  });
  document.getElementById('btn-ret-typical').addEventListener('click', () => {
    // Long-run US stock/bond mix after inflation: about 6.5% a year, with 15% yearly swings.
    [['ret-return', '6.5'], ['ret-vol', '15']].forEach(([id, val]) => rememberInput(id, val));
    renderRetirement();
  });
  document.getElementById('btn-run-mc').addEventListener('click', () => {
    if (renderRetirement() === false) return window.showToast('Fill in the blank boxes first.');
    window.showToast('Completed 2,000 Monte Carlo market simulations.');
  });

  document.getElementById('drip-years').addEventListener('change', (e) => {
    state.dripYears = e.target.value;
    renderDripSimulator(computePortfolio());
  });
  document.getElementById('drip-div-growth').addEventListener('change', (e) => {
    state.dripDivGrowth = e.target.value;
    renderDripSimulator(computePortfolio());
  });
  document.getElementById('drip-price-growth').addEventListener('change', (e) => {
    state.dripPriceGrowth = e.target.value;
    renderDripSimulator(computePortfolio());
  });
  document.getElementById('btn-drip-typical').addEventListener('click', () => {
    [['drip-years', 'dripYears', '10'], ['drip-div-growth', 'dripDivGrowth', '5'], ['drip-price-growth', 'dripPriceGrowth', '6.5'], ['drip-tax-rate', 'dripTaxRate', '15']]
      .forEach(([id, k, val]) => { rememberInput(id, val); state[k] = val; });
    renderDripSimulator(computePortfolio());
  });
  document.getElementById('drip-tax-rate').addEventListener('change', (e) => {
    state.dripTaxRate = e.target.value;
    renderDripSimulator(computePortfolio());
  });

  // Experimental Tab 10: Backtester Controls
  document.getElementById('bt-horizon').addEventListener('change', (e) => {
    state.btHorizon = parseInt(e.target.value, 10) || 5;
    renderBacktester(computePortfolio());
  });
  document.getElementById('bt-rebalance').addEventListener('change', (e) => {
    state.btRebalance = e.target.value;
    renderBacktester(computePortfolio());
  });
  document.getElementById('bt-benchmark').addEventListener('change', (e) => {
    state.btBenchmark = e.target.value;
    renderBacktester(computePortfolio());
  });
  document.getElementById('bt-capital').addEventListener('change', (e) => {
    state.btCapital = e.target.value;
    renderBacktester(computePortfolio());
  });
  document.getElementById('bt-dca').addEventListener('change', (e) => {
    state.btDca = Math.max(0, parseFloat(e.target.value) || 0);
    renderBacktester(computePortfolio());
  });
  bindStockAutocomplete({
    inputEl: document.getElementById('bt-add-ticker'),
    dropdownEl: document.getElementById('bt-add-dropdown'),
    onSelect: (sym) => {
      document.getElementById('bt-add-ticker').value = '';
      window.addBtTicker(sym);
    }
  });
  document.getElementById('btn-bt-add-ticker').addEventListener('click', () => {
    const inp = document.getElementById('bt-add-ticker');
    const sym = inp.value.trim().toUpperCase().replace(/[^A-Z0-9.\-]/g, '');
    if (sym) { window.addBtTicker(sym); inp.value = ''; }
  });
  document.getElementById('btn-bt-sync').addEventListener('click', () => {
    state.btCustomWeights = null;
    renderBacktester(computePortfolio());
    window.showToast('Synced backtester weights to live Folio holdings.');
  });
  document.getElementById('btn-bt-equal').addEventListener('click', () => {
    const pData = computePortfolio();
    const items = ensureBacktestWeights(pData);
    if (!items.length) return;
    const eq = Number((100 / items.length).toFixed(1));
    items.forEach(i => { state.btCustomWeights[i.ticker] = eq; });
    renderBacktester(pData);
    window.showToast('Applied equal weights across simulated assets.');
  });
  document.getElementById('btn-bt-normalize').addEventListener('click', () => {
    const pData = computePortfolio();
    const items = ensureBacktestWeights(pData);
    const sum = items.reduce((s, i) => s + i.rawWeight, 0);
    if (sum <= 0) return;
    state.btCustomWeights = {};
    items.forEach(i => { state.btCustomWeights[i.ticker] = Number(((i.rawWeight / sum) * 100).toFixed(1)); });
    renderBacktester(pData);
    window.showToast('Normalized simulated weights to 100%.');
  });

  // Risk & Correlation: Apply Optimizer Max-Sharpe weights to Backtester
  document.getElementById('btn-opt-apply-bt').addEventListener('click', () => {
    if (!state.optMaxSharpeWeights) return;
    state.btCustomWeights = { ...state.optMaxSharpeWeights };
    window.switchTab('backtester');
    window.showToast('Applied Max-Sharpe efficient frontier weights to Backtester.');
  });

  // Experimental Tab 12: Monte Carlo Lab Controls
  const setMclMode = (realMode) => {
    state.mclRealMode = realMode;
    const onCls = 'px-3 py-1.5 rounded-lg font-semibold bg-white dark:bg-slate-700 text-emerald-600 dark:text-emerald-400 shadow-sm';
    const offCls = 'px-3 py-1.5 rounded-lg font-medium text-slate-500 dark:text-slate-400';
    document.getElementById('btn-mcl-real').className = realMode ? onCls : offCls;
    document.getElementById('btn-mcl-nom').className = !realMode ? onCls : offCls;
    renderMonteCarloLab(computePortfolio());
  };
  document.getElementById('btn-mcl-real').addEventListener('click', () => setMclMode(true));
  document.getElementById('btn-mcl-nom').addEventListener('click', () => setMclMode(false));
  document.getElementById('btn-mcl-rerun').addEventListener('click', () => {
    renderMonteCarloLab(computePortfolio());
    window.showToast('Resimulated 1,000 Monte Carlo wealth paths.');
  });
  document.getElementById('btn-mcl-sync').addEventListener('click', () => {
    const pData = computePortfolio();
    document.getElementById('mcl-start').value = Math.round(pData.totalSelectedMV);
    document.getElementById('mcl-use-port').checked = true;
    renderMonteCarloLab(pData);
    window.showToast('Synced starting balance, return, and volatility to Folio.');
  });
  ['mcl-start', 'mcl-monthly', 'mcl-horizon', 'mcl-goal', 'mcl-inflation', 'mcl-use-port', 'mcl-mu', 'mcl-vol'].forEach(id => {
    const el = document.getElementById(id);
    el.addEventListener(el.type === 'range' ? 'input' : 'change', () => {
      if (id === 'mcl-mu' || id === 'mcl-vol') document.getElementById('mcl-use-port').checked = false;
      renderMonteCarloLab(computePortfolio());
    });
  });

})();
