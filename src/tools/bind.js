// Controls on the gains, tax and net worth pages. Runs once, when this file loads.
(function bindTools() {
  document.getElementById('panel-gains').addEventListener('click', pressGains);
  bindTaxReturn();
  bindNetWorth();
})();
