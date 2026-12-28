document.addEventListener('DOMContentLoaded', () => {
  StorageEngine.load();
  prefsSaved(); // what was loaded is the starting point, not an edit
  syncHeaderWithState();
  // Update right at the session boundary, including after a background tab wakes up.
  let clockTimer;
  function tickMarketClock() {
    clearTimeout(clockTimer);
    if (document.hidden) return;
    renderMarketStatusPill();
    clockTimer = setTimeout(tickMarketClock, 60_000 - Date.now() % 60_000);
  }
  tickMarketClock();
  document.getElementById('market-status-pill').addEventListener('click', () => {
    folioDialog('US stock market hours', marketScheduleHtml(new Date()), 'market-schedule');
  });
  document.addEventListener('visibilitychange', tickMarketClock);
  window.addEventListener('pageshow', tickMarketClock);
  document.querySelectorAll('[data-today]').forEach(el => { el.textContent = fullDate(TODAY_STR); });
  document.getElementById('txq-date').value = TODAY_STR;
  bindEvents();
  bindResearchAndNav();
  bindAuthEvents();
  bindImportAndShareEvents();
  bindAccounts();
  window.folioCI.bind();
  window.folioPush.init();
  document.getElementById('mcl-start').addEventListener('input', () => typedValue.add('mcl-start'));
  restorePrefsOnPage();
  bindPrefTracking();
  window.addEventListener('pagehide', () => window.prefSync.flush());
  // Cleared in another tab (Clear everything, or a deleted account): start over here too, so this tab doesn't save it all back.
  window.addEventListener('storage', (e) => { if (e.key === STORAGE_KEY && e.newValue === null) { StorageEngine.save = () => {}; location.reload(); } });
  // An icon put on a phone's home screen before the three tabs opens the old overview: Home now. (In emails and notes that link ends in ?from=, and leads to You.)
  if (openedAt.hash === '#/top-holdings' && onHomeScreen()) history.replaceState(null, '', '#/home');
  applyRoute();
  MarketClient.fetchTreasuryRate().then(r => { if (r) updateAll(); });
  // Silently check for live quotes from local proxy / Edge Function on load
  // If they don't come, ask again after 20 seconds, then after a minute.
  const prices = (waits) => fetchLiveStockPrices(window.getTrackedTickers(), { silent: true }).then(() => { if (state.pricesLate && waits.length) setTimeout(prices, waits[0], waits.slice(1)); });
  prices([20e3, 60e3]);
  (window.requestIdleCallback || ((f) => setTimeout(f, 1500)))(() => setTimeout(warmPages, 1200));
});
// Its own listener, so the placeholders go away even if something above fails.
document.addEventListener('DOMContentLoaded', () => window.folioStarted?.());
