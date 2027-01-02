// Controls on the tax, planning and simulator pages. Runs once, when this file loads.
(function bindTools() {
  // Gains & losses, Tax Estimator & Tax Harvester Controls
  document.getElementById('panel-gains').addEventListener('click', pressGains);
  bindTaxReturn();
  document.getElementById('harv-bracket').addEventListener('change', () => renderTaxHarvester(computePortfolio()));
  document.getElementById('harv-account').addEventListener('change', () => {
    renderTaxHarvester(computePortfolio());
  });

  bindNetWorth();
  // Retirement Controls
  document.getElementById('btn-ret-sync').addEventListener('click', () => {
    const pData = computePortfolio();
    rememberInput('ret-savings', pData.totalWithCash.toFixed(2));
    renderRetirement();
    window.showToast('Starting balance set to what your portfolio is worth.');
  });
  ['ret-age', 'ret-savings', 'ret-monthly', 'ret-target-age', 'ret-spend', 'ret-ss', 'ret-return', 'ret-vol', 'mcl-goal'].forEach(id => {
    document.getElementById(id).addEventListener('change', renderRetirement);
  });
  document.getElementById('btn-ret-goal').addEventListener('click', () => document.getElementById('mcl-goal').focus());
  document.getElementById('btn-ret-typical').addEventListener('click', () => {
    // Long-run US stock/bond mix after inflation: about 6.5% a year, with 15% yearly swings.
    [['ret-return', '6.5'], ['ret-vol', '15']].forEach(([id, val]) => rememberInput(id, val));
    renderRetirement();
  });
  document.getElementById('btn-run-mc').addEventListener('click', () => {
    if (renderRetirement() === false) return window.showToast('Fill in the blank boxes first.');
    window.showToast('Plan updated.');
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
    window.showToast('The mix matches what you own again.');
  });
  document.getElementById('btn-bt-equal').addEventListener('click', () => {
    const pData = computePortfolio();
    const items = ensureBacktestWeights(pData);
    if (!items.length) return;
    const eq = Number((100 / items.length).toFixed(1));
    state.btCustomWeights = Object.fromEntries(items.map(i => [i.ticker, eq]));
    renderBacktester(pData);
    window.showToast('Split evenly.');
  });
  document.getElementById('btn-bt-normalize').addEventListener('click', () => {
    const pData = computePortfolio();
    const items = ensureBacktestWeights(pData);
    const sum = items.reduce((s, i) => s + i.rawWeight, 0);
    if (sum <= 0) return;
    state.btCustomWeights = Object.fromEntries(items.map(i => [i.ticker, Number(((i.rawWeight / sum) * 100).toFixed(1))]));
    renderBacktester(pData);
    window.showToast('The mix adds up to 100%.');
  });

})();
