// =========================================================================
// REAL MONTHLY RETURNS
// What Risk, and a stock's yearly swing, are worked out from: month-end prices from the live feed, with dividends added back.
// Nothing here is made up. A stock without enough history is left out, and the page says so.
// =========================================================================
const RISK_MONTHS = 60, MIN_RISK_MONTHS = 24, MIN_MIX_MONTHS = 12;
const monthBefore = (m) => shiftDate(`${m}-01`, { days: -1 }).slice(0, 7);
const LAST_FULL_MONTH = monthBefore(TODAY_STR.slice(0, 7));

// The change from each month-end to the next, newest last, or null if the prices stop before last month.
function monthReturns(bars) {
  const at = new Map();
  // One price per calendar month: the feed can add a second bar for the current one. The 14 hours keep a bar stamped
  // midnight on the 1st, anywhere in the world, in its own month.
  bars.forEach(b => { if (b.adjClose > 0) at.set(new Date(b.ts + 14 * 36e5).toISOString().slice(0, 7), b.adjClose); });
  const out = [];
  for (let m = LAST_FULL_MONTH, prior = monthBefore(m); at.has(m) && at.has(prior); m = prior, prior = monthBefore(m)) out.unshift(at.get(m) / at.get(prior) - 1);
  return out.length ? out : null;
}

const pastReturns = new Map(), pastJobs = new Map(), pastWaits = new Set(); // pastReturns: ticker → { rets, at }
const pastOf = (t) => pastReturns.get(t)?.rets || [];
// A stock the feed had nothing for is asked for again after five minutes.
const havePast = (t) => { const m = pastReturns.get(t); return Boolean(m && (m.rets || Date.now() - m.at < 3e5)); };
function loadPast(tickers) {
  const fresh = [...new Set(tickers)].filter(t => !havePast(t) && !pastJobs.has(t));
  if (fresh.length) {
    const keep = (hist) => fresh.forEach(t => { pastReturns.set(t, { rets: isRealSeries(hist[t]) ? monthReturns(hist[t].bars) : null, at: Date.now() }); pastJobs.delete(t); });
    const job = MarketClient.fetchHistory(fresh, '10y', '1mo').then(keep, () => keep({}));
    fresh.forEach(t => pastJobs.set(t, job));
  }
  return Promise.all(tickers.map(t => pastJobs.get(t)));
}
// True once every one of these has been asked for. Until then it loads them and redraws the page when they land.
function pastReady(tickers, page) {
  if (tickers.every(havePast)) return true;
  if (!pastWaits.has(page)) {
    pastWaits.add(page);
    loadPast(tickers).then(() => { pastWaits.delete(page); if (state.activeTab === page) updateAll(); });
  }
  return false;
}

// The same words and button wherever prices didn't load. The button asks again for everything that is missing.
const noPricesHtml = (text = 'Prices aren’t loading right now.') => `<div class="h-full flex flex-col items-center justify-center gap-3 px-6 text-center text-xs fx-muted">${escapeHtml(text)}<button type="button" class="btn btn-sm" data-retry-prices>Try again</button></div>`;
function retryPrices() {
  MarketClient.expireHistory();
  pastReturns.forEach((m, t) => { if (!m.rets) pastReturns.delete(t); });
  realPerf.forEach((x, k) => { if (!x.data) realPerf.delete(k); });
  if (state.activeTab === 'research') renderResearch(true); else updateAll();
  if (!document.getElementById('stock-modal').classList.contains('hidden')) renderStockModal();
}

// The end of each of the last n full months, plus the one the first return is measured from.
const monthEnds = (n) => { const [y, m] = LAST_FULL_MONTH.split('-').map(Number); return Array.from({ length: n + 1 }, (_, i) => new Date(Date.UTC(y, m - n + i, 0))); };
const monthName = (d) => d.toLocaleDateString('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' });
const nameList = (list) => new Intl.ListFormat('en-US').format(list.length > 4 ? [...list.slice(0, 3), `${list.length - 3} more`] : list);

// What a run of monthly returns comes to per year, compounded. An average would call a stock that fell 50% and then
// rose 100% a winner; compounding calls it even.
const yearlyGrowth = (rets) => Math.pow(rets.reduce((a, r) => a * (1 + r), 1), 12 / rets.length) - 1;

// Up to five years of a stock's ups and downs as one yearly figure. null with under a year of prices.
function yearlySwing(ticker) {
  const r = pastOf(ticker).slice(-RISK_MONTHS);
  return r.length < MIN_MIX_MONTHS ? null : Math.sqrt(sampleCov(r, r) * 12);
}

// How the holdings moved, alone and together, over up to five years. Every figure uses the same months, so stocks with
// under two years of prices are left out rather than cutting everyone else's history short. months is 0 when there is
// nothing to work from.
function computePortfolioRiskStats(holdings) {
  const spyAll = pastOf('SPY'), used = holdings.filter(h => h.weight > 0 && pastOf(h.ticker).length >= MIN_RISK_MONTHS);
  const leftOut = holdings.filter(h => !used.includes(h)).map(h => h.ticker), n = used.length;
  if (!n || spyAll.length < MIN_RISK_MONTHS) return { months: 0, tickers: [], assets: [], leftOut };
  const months = Math.min(RISK_MONTHS, spyAll.length, ...used.map(h => pastOf(h.ticker).length));
  const tickers = used.map(h => h.ticker), totalW = used.reduce((s, h) => s + h.weight, 0), weights = used.map(h => h.weight / totalW);
  const rets = tickers.map(t => pastOf(t).slice(-months)), spy = spyAll.slice(-months), spyVar = sampleCov(spy, spy);

  const covMat = rets.map(a => rets.map(b => sampleCov(a, b)));
  const assetRets = rets.map(yearlyGrowth), assetVols = covMat.map((row, i) => Math.sqrt(row[i] * 12));
  const corrMatrix = covMat.map((row, i) => row.map((c, j) => i === j ? 1 : Math.max(-1, Math.min(1, c / Math.sqrt(Math.max(1e-12, covMat[i][i] * covMat[j][j]))))));
  const pairs = corrMatrix.flatMap((row, i) => row.slice(i + 1));

  const port = spy.map((_, m) => weights.reduce((s, w, i) => s + w * rets[i][m], 0));
  const margCov = covMat.map(row => row.reduce((s, c, j) => s + c * weights[j], 0));
  const portVar = Math.max(1e-10, weights.reduce((s, w, i) => s + w * margCov[i], 0)), annVol = Math.sqrt(portVar * 12);
  return {
    months, leftOut, tickers, rets, covMat, corrMatrix, assetRets, assetVols, annVol,
    annRet: yearlyGrowth(port),
    beta: spyVar > 0 ? sampleCov(port, spy) / spyVar : 0,
    divRatio: weights.reduce((s, w, i) => s + w * assetVols[i], 0) / annVol,
    avgCorr: pairs.length ? sampleMean(pairs) : 1,
    var95: [...port].sort((a, b) => a - b)[Math.floor(months * 0.05)],
    effBets: 1 / weights.reduce((s, w) => s + w * w, 0),
    assets: used.map((h, i) => ({ ticker: h.ticker, sector: h.sector, weightPct: weights[i] * 100, annRet: assetRets[i], annVol: assetVols[i], riskContribPct: weights[i] * margCov[i] / portVar * 100 })),
    spyRet: yearlyGrowth(spy), spyVol: Math.sqrt(spyVar * 12)
  };
}

// The closing price on a day, or the last one before it. Real prices only: null when they don't go back that far.
// split: the stock has split since, and the price is in today's shares.
async function closingBar(ticker, date) {
  const range = date >= shiftDate(TODAY_STR, { years: -2, days: 3 }) ? '2y' : '5y';
  const ser = (await MarketClient.fetchHistory([ticker], range, '1d'))[ticker];
  if (!isRealSeries(ser) || ser.bars[0].date > date) return null;
  return { ...ser.bars.filter(b => b.date <= date).pop(), split: (ser.splits || []).some(s => s.date > date) };
}
