// =========================================================================
// 10. LIVE QUOTES, BROKER CSV IMPORT & SHARE-CARD COMPOSER
// =========================================================================
window.getTrackedTickers = function getTrackedTickers() {
  const set = new Set();
  state.transactions.forEach(t => {
    if (t.ticker) set.add(t.ticker.toUpperCase().trim());
  });
  state.watchlist.forEach(w => {
    if (w.ticker) set.add(w.ticker.toUpperCase().trim());
  });
  return Array.from(set);
};

window.applyLiveQuotes = function applyLiveQuotes(quotesMap, provider = 'edge', updatedAt, marketStatus) {
  if (!quotesMap || typeof quotesMap !== 'object') return;
  const isDecimalChangeProvider = provider === 'local-proxy' || provider === 'market-data';
  Object.entries(quotesMap).forEach(([rawTicker, q]) => {
    const t = rawTicker.toUpperCase().trim();
    const price = Number(q?.price);
    const prevClose = Number(q?.prevClose);
    let dayChangePct = q?.changePct != null ? Number(q.changePct) : NaN;
    if (!Number.isFinite(price) || price <= 0) return;
    // Yahoo's prevClose here is the close before a one-year window and Stooq's is today's open,
    // so neither describes the daily move. hydrateDaily() supplies it from daily bars.
    if (q?.source === 'yahoo' || q?.source === 'stooq') {
      const known = SECURITY_META[t]?.live ? Number(SECURITY_META[t].prevClose) : NaN;
      dayChangePct = known > 0 ? ((price - known) / known) * 100 : NaN;
    } else if (Number.isFinite(prevClose) && prevClose > 0) {
      dayChangePct = ((price - prevClose) / prevClose) * 100;
    } else if (Number.isFinite(dayChangePct) && isDecimalChangeProvider) {
      dayChangePct = dayChangePct * 100;
    }
    const hi52 = q?.fiftyTwoWeekHigh ?? q?.week52High;
    const lo52 = q?.fiftyTwoWeekLow ?? q?.week52Low;
    if (!SECURITY_META[t]) {
      SECURITY_META[t] = {
        name: q?.name || `${t} Equity`,
        sector: state.customSectors[t] || q?.sector || 'Technology',
        exchange: q?.exchange || 'US',
        price,
        dayChangePct: Number.isFinite(dayChangePct) ? dayChangePct : undefined,
        fiftyTwoWeekHigh: Number.isFinite(Number(hi52)) ? Number(hi52) : undefined,
        fiftyTwoWeekLow: Number.isFinite(Number(lo52)) ? Number(lo52) : undefined,
        annualDiv: Number.isFinite(Number(q?.annualDiv)) ? Number(q.annualDiv) : 0,
        qHistory: [0, 0, 0, 0, 0]
      };
    } else {
      SECURITY_META[t].price = price;
      if (Number.isFinite(dayChangePct)) SECURITY_META[t].dayChangePct = dayChangePct;
      if (q?.name && SECURITY_META[t].name === `${t} Equity`) SECURITY_META[t].name = q.name;
      if (q?.sector && !state.customSectors[t]) SECURITY_META[t].sector = q.sector;
      if (q?.exchange) SECURITY_META[t].exchange = q.exchange;
      if (Number.isFinite(Number(hi52))) SECURITY_META[t].fiftyTwoWeekHigh = Number(hi52);
      if (Number.isFinite(Number(lo52))) SECURITY_META[t].fiftyTwoWeekLow = Number(lo52);
      if (q?.annualDiv != null && Number(q.annualDiv) >= 0) SECURITY_META[t].annualDiv = Number(q.annualDiv);
    }
    SECURITY_META[t].live = true;
    SECURITY_META[t].quoteAt = q?.timestamp || Date.now();
    SECURITY_META[t].syncedAt = Date.now();
    delete SECURITY_META[t].placeholder;
  });

  // Layer Finnhub's live exchange status on top of our local NY clock
  if (marketStatus && typeof marketStatus === 'object') {
    const etNow = getEasternDateParts(new Date());
    edgeMarketOverride = {
      status: marketStatus,
      fetchedAt: Date.now(),
      etDateKey: ymdKey(etNow.year, etNow.month, etNow.day)
    };
    renderMarketStatusPill();
  }

  const ts = updatedAt ? new Date(updatedAt) : new Date();
  lastPriceSyncAt = ts;
  document.getElementById('last-refreshed-label').textContent =
    `Live (${provider}) · ${ts.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
  updateAll();
};
