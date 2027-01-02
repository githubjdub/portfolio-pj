// =========================================================================
// 4. MULTI-METHOD (FIFO / LIFO / AVG) PORTFOLIO & TAX-LOT ACCOUNTING ENGINE
// =========================================================================
const SNAPSHOT_DATE = new Date(`${TODAY_STR}T12:00:00Z`);

// The last real price of each stock someone owns or watches, kept on their device. The page opens with these while
// live prices load.
const LAST_PRICES_KEY = 'folio_last_prices';
const lastPrices = (() => { try { return JSON.parse(localStorage.getItem(LAST_PRICES_KEY)) || {}; } catch { return {}; } })();
function keepLastPrices() {
  const mine = new Set([...Object.values(state.portfolios).flatMap(p => p.transactions || []), ...state.transactions, ...state.watchlist].map(x => String(x.ticker || '').toUpperCase().trim()));
  const kept = [...mine].map(t => [t, SECURITY_META[t]?.live ? SECURITY_META[t].price : lastPrices[t]]).filter(([, px]) => px > 0);
  try { localStorage.setItem(LAST_PRICES_KEY, JSON.stringify(Object.fromEntries(kept))); } catch { /* private browsing */ }
}

function getMeta(ticker) {
  const t = (ticker || '').toUpperCase().trim();
  const base = SECURITY_META[t] || { name: '', sector: sectorOr(t), exchange: '', placeholder: true, annualDiv: 0 };
  return {
    ...base,
    // No live price yet: the last real one seen on this device, else what was paid in a logged trade. Never a guess, so
    // 0 when neither is known.
    price: base.price > 0 ? base.price : Number(lastPrices[t] || state.transactions.find(x => (x.ticker || '').toUpperCase() === t)?.price) || 0,
    sector: state.customSectors[t] || base.sector
  };
}

// Real dividends per share from price history when loaded, otherwise a quarterly estimate.
// Shares must be owned before the ex-dividend date to count.
function computeDynamicDividends(sortedTx) {
  const events = [];
  const byTicker = {};
  sortedTx.forEach(tx => {
    const t = tx.ticker.toUpperCase().trim();
    (byTicker[t] = byTicker[t] || []).push(tx);
  });
  Object.entries(byTicker).forEach(([ticker, list]) => {
    const first = list[0].date || TODAY_STR;
    const real = cachedDaily(ticker);
    let payouts;
    if (real) payouts = real.dividends.map(d => ({ date: d.date, rate: d.amount }));
    else {
      const annual = getMeta(ticker).annualDiv || 0;
      payouts = [];
      if (annual > 0) for (let y = Number(first.slice(0, 4)); y <= Number(TODAY_STR.slice(0, 4)); y++) {
        ['02-15', '05-15', '08-15', '11-15'].forEach(md => payouts.push({ date: `${y}-${md}`, rate: annual / 4 }));
      }
    }
    payouts.filter(p => p.date > first && p.date <= TODAY_STR).forEach(p => {
      const shares = heldBefore(list, p.date);
      if (shares <= 1e-9) return;
      const taxed = heldBefore(list.filter(t => isTaxable(accountOf(t))), p.date);
      events.push({ ticker, exDate: p.date, payDate: p.date, rate: p.rate, shares, amount: shares * p.rate, taxable: taxed * p.rate, estimated: !real });
    });
  });
  return events.sort((a, b) => b.payDate.localeCompare(a.payDate));
}

// What one share of a holding should bring in each month of the year (0 to 11), if it pays what it paid in the past year. Those that pay every month get the same in
// each one, because their dates slip over the end of a month. Until a history has loaded: every three months.
function payByMonth(h) {
  const paid = yearOfPay(h.ticker), year = Array(12).fill(0);
  if (!paid) [1, 4, 7, 10].forEach(m => { year[m] = h.annualDiv / 4; });
  else if (paid.length > 10) year.fill(paid.reduce((n, d) => n + d.amount, 0) / 12);
  else paid.forEach(d => { year[Number(d.date.slice(5, 7)) - 1] += d.amount; });
  return year;
}
// The next dividends to expect from these holdings: those still to come this month, or in the next month that brings any, times today's shares. From what really was paid,
// so only once those histories have loaded.
function dividendsAhead(holdings) {
  const at = (add) => { const d = new Date(`${TODAY_STR.slice(0, 7)}-15T12:00:00Z`); d.setUTCMonth(d.getUTCMonth() + add); return d.toISOString().slice(0, 7); };
  const sum = (month) => holdings.reduce((s, h) => {
    const paid = yearOfPay(h.ticker) || [], due = paid.length && paid.at(-1).date < shiftDate(`${month}-28`, { days: paid.length > 10 ? -26 : -50 });   // not when this month's came already
    return s + (due ? h.shares * payByMonth(h)[Number(month.slice(5)) - 1] : 0);
  }, 0);
  for (let i = 0; i < 4; i++) { const amount = sum(at(i)); if (amount >= 1) return { amount, day: i ? `${at(i)}-01` : TODAY_STR, when: i ? `In ${fullMonth(at(i))}` : 'This month' }; }
  return null;
}
// Purchases dated on a stock's cut-off day (the ex-dividend date), which just missed that dividend, the largest first. Brokers often list the
// day a trade settled instead of the day it was made, so such a date is worth a second look. late: days after the cut-off day that count too.
function justMissed(ticker, buys, from, late = 0) {
  const cuts = (cachedDaily(ticker)?.dividends || []).filter(d => d.date >= from && d.date <= TODAY_STR);
  return buys.flatMap(t => {
    const cut = t.dateUnknown ? null : cuts.find(d => d.date <= t.date && t.date <= shiftDate(d.date, { days: late }));
    return cut ? [{ id: t.id, date: t.date, cut: cut.date, shares: Number(t.shares) || 0, usd: cut.amount * (Number(t.shares) || 0) }] : [];
  }).sort((a, b) => b.usd - a.usd);
}

// Estimated cash in each account: sale proceeds land as cash, and later buys in that account spend it first.
// Only the part of a buy the cash can't cover is new money. Members can record cash they took out or added
// (accounts[].cash = [{ d: 'YYYY-MM-DD', amt }]), since Folio can't see transfers. Same-day sales count before
// buys, so selling one stock to buy another reads as reinvesting.
function computeCashLedger(txs, account = state.accountView, asOfDate = null) {
  const events = [];
  txs.forEach(t => {
    const sh = Number(t.shares) || 0;
    if (!t.ticker || !(sh > 0)) return;
    const px = Number(t.price) || getMeta(t.ticker.toUpperCase().trim()).price || 0;
    events.push({ d: t.date || TODAY_STR, k: t.action === 'Sell' ? 0 : 2, acct: accountOf(t), amt: sh * px, ticker: t.ticker.toUpperCase().trim() });
  });
  (account === 'all' ? state.accounts : [accountById(account)]).forEach(a => (Array.isArray(a.cash) ? a.cash : []).forEach(m => {
    const amt = Number(m?.amt);
    if (Number.isFinite(amt) && amt !== 0 && /^\d{4}-\d{2}-\d{2}$/.test(m?.d || '')) events.push({ d: m.d, k: 1, acct: a.id, amt });
  }));
  const byAccount = {};
  const acc = (id) => (byAccount[id] ||= { cash: 0, fromSales: 0, reused: 0, newMoney: 0, out: 0, added: 0, lastSale: null });
  events.filter(e => !asOfDate || e.d <= asOfDate)
    .sort((a, b) => a.d.localeCompare(b.d) || a.k - b.k)
    .forEach(e => {
      const r = acc(e.acct);
      if (e.k === 0) { r.cash += e.amt; r.fromSales += e.amt; r.lastSale = e.d; }
      else if (e.k === 2) { const use = Math.min(r.cash, e.amt); r.cash -= use; r.reused += use; r.newMoney += e.amt - use; }
      else if (e.amt > 0) { r.cash += e.amt; r.added += e.amt; }
      else { const take = Math.min(r.cash, -e.amt); r.cash -= take; r.out += take; } // can't take out more than is there
    });
  const sum = (k) => Object.values(byAccount).reduce((s, r) => s + r[k], 0);
  const total = Math.max(0, sum('cash'));
  return { total: total < 0.005 ? 0 : total, byAccount, fromSales: sum('fromSales'), reused: sum('reused'), newMoney: sum('newMoney'), out: sum('out'), added: sum('added') };
}
const cashInTotal = () => state.settings.cashInTotal !== false;

// Held more than a year, the way the IRS counts: the day you buy doesn't count, so a year to the day is still short-term.
const heldLong = (bought, sold) => sold > `${Number(bought.slice(0, 4)) + 1}${bought.slice(4)}`;
// The first day a sale counts as long-term.
const longFrom = (bought) => { const [y, m, d] = bought.split('-').map(Number), day = (n) => new Date(Date.UTC(y + 1, m - 1, n)).toISOString().slice(0, 10); return heldLong(bought, day(d)) ? day(d) : day(d + 1); };

// What was paid isn't known: the price was left blank. The price saved with such a purchase is that day's, to have a value to
// start from, and never counts as a cost: no gain, loss or tax is worked out from it.
const costUnknown = (tx) => tx.action !== 'Sell' && (Boolean(tx.priceUnknown) || !(Number(tx.price) > 0));
function computePortfolio(asOfDate = null, account = state.accountView) {
  const method = state.settings.accountingMethod || 'FIFO';
  const sortedTx = [...viewTransactions(account)]
    .filter(tx => tx.ticker && tx.shares > 0 && (!asOfDate || (tx.date || '') <= asOfDate))
    .sort((a, b) => (a.date || '').localeCompare(b.date || ''));

  const byTicker = {};
  const sales = [];   // what was sold from taxable accounts, one entry per purchase it came from
  const openLots = [];
  let earliestDateStr = TODAY_STR;

  sortedTx.forEach(tx => {
    const t = tx.ticker.toUpperCase().trim();
    if (tx.date && tx.date < earliestDateStr) earliestDateStr = tx.date;
    if (!byTicker[t]) {
      byTicker[t] = {
        ticker: t,
        lots: [],
        accounts: new Set(),
        tx: [],
        totalBoughtShares: 0,
        totalBoughtDollars: 0,
        totalSoldShares: 0,
        totalSoldDollars: 0,
        realizedPnL: 0,
        soldUnknown: 0,
        tradeCount: 0,
        firstDate: tx.date || TODAY_STR
      };
    }
    const rec = byTicker[t];
    const acct = accountOf(tx);
    rec.accounts.add(acct);
    rec.tx.push(tx);
    const px = Number(tx.price) || getMeta(t).price;
    const sh = Number(tx.shares) || 0;
    rec.tradeCount += 1;

    if (tx.action === 'Buy') {
      rec.lots.push({ id: tx.id, ticker: t, account: acct, date: tx.date || TODAY_STR, dateUnknown: Boolean(tx.dateUnknown), shares: sh, price: px, unknown: costUnknown(tx) });
      if (!costUnknown(tx)) { rec.totalBoughtShares += sh; rec.totalBoughtDollars += sh * px; }
    } else {
      const sold = tx.date || TODAY_STR, taxed = isTaxable(acct);
      rec.totalSoldShares += sh;
      rec.totalSoldDollars += sh * px;
      // A sale only uses up shares held in the same account.
      const pool = rec.lots.filter(l => l.account === acct);
      const known = pool.filter(l => !l.unknown), poolShares = known.reduce((s, l) => s + l.shares, 0);
      const avgPx = poolShares > 0 ? known.reduce((s, l) => s + l.shares * l.price, 0) / poolShares : px;
      if (method === 'LIFO') pool.reverse();
      let rem = sh;
      for (const lot of pool) {
        if (rem <= 1e-9) break;
        const used = Math.min(rem, lot.shares);
        if (lot.unknown) {   // sold, but without a cost there's no gain to count
          rec.soldUnknown += used * px;
          if (taxed) sales.push({ ticker: t, account: acct, buyId: lot.id, sellId: tx.id, bought: lot.date, dateUnknown: lot.dateUnknown, sold, shares: used, proceeds: used * px, basis: null, gain: 0, long: false, missing: true, noCost: true });
          lot.shares -= used; rem -= used; continue;
        }
        const cost = method === 'AVG' ? avgPx : lot.price;
        const gain = used * (px - cost);
        rec.realizedPnL += gain;
        if (taxed) sales.push({ ticker: t, account: acct, buyId: lot.id, sellId: tx.id, bought: lot.date, dateUnknown: lot.dateUnknown, sold, shares: used, proceeds: used * px, basis: used * cost, gain, long: heldLong(lot.date, sold) });
        lot.shares -= used;
        rem -= used;
      }
      // Sold more than Folio knows was bought: there's no cost to work out a gain from.
      if (taxed && rem > 1e-6) sales.push({ ticker: t, account: acct, sellId: tx.id, bought: null, sold, shares: rem, proceeds: rem * px, basis: null, gain: 0, long: false, missing: true });
      // Under average cost the remaining shares all carry the average price.
      if (method === 'AVG') known.forEach(l => { l.price = avgPx; });
      rec.lots = rec.lots.filter(l => l.shares > 1e-6);
    }
  });

  const refSnapDate = asOfDate ? new Date(asOfDate + 'T12:00:00Z') : SNAPSHOT_DATE;

  const allHoldings = Object.values(byTicker).map(rec => {
    const meta = getMeta(rec.ticker);
    const effPrice = (!state.settings.useProvisional && Number.isFinite(meta.prevClose))
      ? meta.prevClose
      : meta.price;
    const shares = rec.lots.reduce((s, l) => s + l.shares, 0);
    const knownLots = rec.lots.filter(l => !l.unknown), knownShares = knownLots.reduce((s, l) => s + l.shares, 0);
    const costBasis = knownLots.reduce((s, l) => s + l.shares * l.price, 0);
    const marketValue = shares * effPrice, knownValue = knownShares * effPrice;
    const unrealizedPnL = knownValue - costBasis;
    const totalPnL = unrealizedPnL + rec.realizedPnL;
    const priceReturn = costBasis > 0 ? unrealizedPnL / costBasis : 0;
    const returnOnBuys = rec.totalBoughtDollars > 0 ? totalPnL / rec.totalBoughtDollars : 0;

    // Every purchase still held, for Gains & losses and the stock window.
    rec.lots.forEach((l, idx) => {
      openLots.push({
        lotId: `${rec.ticker}:${l.account}:${l.date}:${idx}`,
        buyId: l.id,
        ticker: rec.ticker,
        account: l.account,
        taxable: isTaxable(l.account),
        date: l.date,
        term: heldLong(l.date, asOfDate || TODAY_STR) ? 'Long-term' : 'Short-term',
        shares: l.shares,
        dateUnknown: l.dateUnknown,
        noCost: l.unknown,
        entryPrice: l.unknown ? null : l.price,
        basis: l.unknown ? null : l.shares * l.price,
        mv: l.shares * effPrice,
        pnl: l.unknown ? 0 : l.shares * (effPrice - l.price)
      });
    });

    // Shares held at each of the last five quarter ends, from the trades themselves.
    const qHist = QUARTER_END_DATES.slice(4).map(d => heldBefore(rec.tx, d, true));
    qHist[4] = shares;
    const paidLastYear = trailingDividend(rec.ticker);

    return {
      ticker: rec.ticker,
      name: meta.name,
      sector: meta.sector,
      price: effPrice,
      annualDiv: paidLastYear ?? (meta.annualDiv || 0),
      accounts: [...rec.accounts],
      boughtDollars: rec.totalBoughtDollars,
      soldDollars: rec.totalSoldDollars - rec.soldUnknown,
      dayChangePct: Number.isFinite(meta.dayChangePct) ? meta.dayChangePct : 0,
      shares,
      costBasis,
      knownShares,
      noCost: shares > 1e-9 && knownShares <= 1e-9,        // nothing is known about what was paid
      partCost: knownShares > 1e-9 && shares - knownShares > 1e-9,   // some purchases have a price, some don't
      marketValue,
      knownValue,
      unrealizedPnL,
      realizedPnL: rec.realizedPnL,
      totalPnL,
      priceReturn,
      returnOnBuys,
      avgBuy: rec.totalBoughtShares > 0 ? rec.totalBoughtDollars / rec.totalBoughtShares : 0,
      avgSell: rec.totalSoldShares > 0 ? rec.totalSoldDollars / rec.totalSoldShares : null,
      tradeCount: rec.tradeCount,
      heldSince: rec.firstDate,
      qHistory: qHist,
      lots: rec.lots,
      weight: 0
    };
  });

  const openHoldings = allHoldings.filter(h => h.shares > 0);
  openHoldings.forEach(h => {
    if (!state.selectedTickers.has(h.ticker) && state.selectedTickers.size === 0) {
      state.selectedTickers.add(h.ticker);
    }
  });

  const selectedOpen = openHoldings.filter(h => state.selectedTickers.has(h.ticker));
  const totalSelectedMV = selectedOpen.reduce((s, h) => s + h.marketValue, 0);
  const totalSelectedBasis = selectedOpen.reduce((s, h) => s + h.costBasis, 0);
  const totalKnownMV = selectedOpen.reduce((s, h) => s + h.knownValue, 0);
  const totalUnrealizedPnL = selectedOpen.reduce((s, h) => s + h.unrealizedPnL, 0);

  allHoldings.forEach(h => {
    h.weight = (totalSelectedMV > 0 && state.selectedTickers.has(h.ticker))
      ? (h.marketValue / totalSelectedMV) * 100
      : 0;
  });

  const dividendEvents = computeDynamicDividends(sortedTx);
  const counted = dividendEvents.filter(d => state.selectedTickers.has(d.ticker));
  const thisYear = counted.filter(d => d.payDate.slice(0, 4) === TODAY_STR.slice(0, 4));
  const ytdDividends = thisYear.reduce((s, d) => s + d.amount, 0);
  const ytdTaxableDividends = thisYear.reduce((s, d) => s + d.taxable, 0);
  const totalDivEarned = state.settings.includeDividends ? counted.reduce((s, d) => s + d.amount, 0) : 0;
  const countedHoldings = allHoldings.filter(h => state.selectedTickers.has(h.ticker));
  const totalBuyCapital = countedHoldings.reduce((s, h) => s + h.boughtDollars, 0);
  const totalSaleProceeds = countedHoldings.reduce((s, h) => s + h.soldDollars, 0);

  // Holdings without a cost count toward what the portfolio is worth, never toward what it made.
  const investmentProfit = totalKnownMV + totalSaleProceeds + totalDivEarned - totalBuyCapital;
  const totalReturnPct = totalBuyCapital > 0 ? investmentProfit / totalBuyCapital : 0;

  // A yearly rate from a few months, or from unknown dates, would be misleading.
  const yearsHeld = (refSnapDate - new Date(earliestDateStr + 'T12:00:00Z')) / (365.25 * 86400000);
  const annualizedReturnPct = totalBuyCapital > 0 && totalReturnPct > -1 && yearsHeld >= 1 && !sortedTx.some(t => t.dateUnknown)
    ? Math.pow(1 + totalReturnPct, 1 / yearsHeld) - 1
    : null;

  const selectedLots = openLots.filter(l => state.selectedTickers.has(l.ticker));
  const taxLots = selectedLots.filter(l => l.taxable);
  const stUnrealized = taxLots.filter(l => l.term === 'Short-term').reduce((s, l) => s + l.pnl, 0);
  const ltUnrealized = taxLots.filter(l => l.term === 'Long-term').reduce((s, l) => s + l.pnl, 0);

  const soldThisYear = sales.filter(s => s.sold.slice(0, 4) === TODAY_STR.slice(0, 4));
  const ytdStRealized = soldThisYear.reduce((n, s) => n + (s.long ? 0 : s.gain), 0);
  const ytdLtRealized = soldThisYear.reduce((n, s) => n + (s.long ? s.gain : 0), 0);

  const cash = computeCashLedger(sortedTx, account, asOfDate);
  return {
    cash,
    // Holdings plus estimated cash (when counted). Weights and returns stay on holdings alone.
    totalWithCash: totalSelectedMV + (cashInTotal() ? cash.total : 0),
    allHoldings,
    openHoldings,
    selectedOpen,
    totalSelectedMV,
    totalKnownMV,
    noCost: selectedOpen.filter(h => h.noCost || h.partCost).map(h => h.ticker),
    totalSelectedBasis,
    totalUnrealizedPnL,
    totalBuyCapital,
    totalSaleProceeds,
    totalDivEarned,
    ytdDividends,
    dividendEvents,
    investmentProfit,
    totalReturnPct,
    annualizedReturnPct,
    sales,
    ytdStRealized,
    ytdLtRealized,
    stUnrealized,
    ltUnrealized,
    openLots: selectedLots,
    taxLots,
    ytdTaxableDividends
  };
}

function computeDynamicPerformanceSeries() {
  const key = state.perfBenchmark || 'SPY';
  const bmName = (BENCHMARK_PROFILES[key] || BENCHMARK_PROFILES.SPY).name;
  const real = getRealPerformance();
  return { pts: real?.pts || [], missing: real?.missing || [], real: Boolean(real), bmName };
}
