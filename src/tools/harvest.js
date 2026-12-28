// --- TAB 8: TAX HARVESTER + WASH-SALE & REPLACEMENT SIMULATOR ---
// Tax rates for the savings estimate: from the taxes page when it has been filled in, else the bracket picked here.
// Nothing is assumed: with neither, savings aren't estimated.
function harvestRates() {
  const r = state.taxReturn;
  let o = null, own = false;
  if (r && Number(r.wages) > 0) {
    try { o = marginalRate(taxReturnState(), folioTaxFacts()); own = true; } catch { o = null; }
  }
  if (!(o > 0)) {
    const picked = parseFloat(document.getElementById('harv-bracket')?.value);
    if (!(picked > 0)) return null;
    o = picked / 100;
  }
  // Long-term gains rate by bracket (federal; the 3.8% investment income surtax isn't included).
  const l = o <= 0.12 ? 0 : o >= 0.37 ? 0.20 : 0.15;
  return { o, l, own };
}

// How net short- and long-term results are taxed after netting (IRS Schedule D order).
function capitalBuckets(st, lt) {
  const out = { st: 0, lt: 0, deduct: 0, carry: 0 };
  if (st >= 0 && lt >= 0) return { ...out, st, lt };
  const net = st + lt;
  if (net >= 0) return st < 0 ? { ...out, lt: net } : { ...out, st: net };
  out.deduct = Math.min(3000, -net);   // up to $3,000 a year comes off other income
  out.carry = -net - out.deduct;        // the rest waits for next year
  return out;
}

// What selling these losing lots would change: losses are positive amounts.
function harvestEffect(lots, pData, rates) {
  const stLoss = -lots.filter(l => l.term === 'Short-term').reduce((s, l) => s + l.pnl, 0);
  const ltLoss = -lots.filter(l => l.term === 'Long-term').reduce((s, l) => s + l.pnl, 0);
  const before = capitalBuckets(pData.ytdStRealized, pData.ytdLtRealized);
  const after = capitalBuckets(pData.ytdStRealized - stLoss, pData.ytdLtRealized - ltLoss);
  const d = { st: before.st - after.st, lt: before.lt - after.lt, deduct: after.deduct - before.deduct, carry: after.carry - before.carry };
  const saved = rates ? d.st * rates.o + d.lt * rates.l + d.deduct * rates.o : null;
  return { stLoss, ltLoss, before, after, d, saved };
}

const plusDays = (iso, n) => new Date(new Date(iso + 'T12:00:00Z').getTime() + n * 86400000).toISOString().slice(0, 10);

// Wash sale: buying the same stock 30 days before or after a loss sale (in any account, IRAs too) delays the loss.
// Shares bought in the last 30 days only matter if they'd still be held after the sale; selling them is fine.
function washBuys(ticker, sellIds, allLots) {
  const cutoff = plusDays(TODAY_STR, -30);
  return allLots.filter(o => o.ticker === ticker && !sellIds.has(o.lotId) && o.date >= cutoff);
}

function renderHarvestExplain(lots, pData, rates, allLots, example) {
  const box = document.getElementById('harv-explain');
  if (!lots.length) { box.classList.add('hidden'); return; }
  box.classList.remove('hidden');
  const e = harvestEffect(lots, pData, rates);
  const sellIds = new Set(lots.map(l => l.lotId));
  const tickers = [...new Set(lots.map(l => l.ticker))];
  const pct = (x) => `${(x * 100).toFixed(x * 100 % 1 ? 1 : 0)}%`;
  const step = (n, title, body) => `<li class="flex gap-3"><span class="shrink-0 w-5 h-5 rounded-full grid place-items-center text-[11px] font-bold bg-slate-900 dark:bg-white text-white dark:text-slate-900">${n}</span><div class="space-y-1"><div class="font-semibold text-slate-900 dark:text-white">${title}</div><div class="text-slate-500 dark:text-slate-400 space-y-1">${body}</div></div></li>`;

  const lossLines = lots.map(l => `${escapeHtml(l.ticker)} bought ${fullDate(l.date)}: paid ${fmtUSD(l.basis)}, worth ${fmtUSD(l.mv)} now, so a <span class="fx-down font-semibold">${fmtUSD(-l.pnl)}</span> loss. ${l.term === 'Long-term' ? 'Held over a year, so it is a long-term loss.' : 'Held a year or less, so it is a short-term loss.'}`).join('<br>');

  const g = (x) => fmtUSD(x);
  const netBody = [];
  netBody.push(`So far this year your taxable sales show ${g(pData.ytdStRealized)} of short-term and ${g(pData.ytdLtRealized)} of long-term gains. Losses cancel gains of their own kind first, then the other kind, then up to $3,000 of other income. Anything left carries to next year.`);
  const parts = [];
  if (e.d.st > 0.005) parts.push(`cancels ${g(e.d.st)} of short-term gains${rates ? `, taxed like wages at ${pct(rates.o)}` : ''}`);
  if (e.d.lt > 0.005) parts.push(`cancels ${g(e.d.lt)} of long-term gains${rates ? `, taxed at ${pct(rates.l)}` : ''}`);
  if (e.d.deduct > 0.005) parts.push(`takes ${g(e.d.deduct)} off your other income${rates ? ` at ${pct(rates.o)}` : ''}`);
  if (e.d.carry > 0.005) parts.push(`carries ${g(e.d.carry)} to next year`);
  netBody.push(`Selling ${parts.length ? parts.join('; ') : 'changes nothing this year'}.`);
  netBody.push(rates
    ? `Estimated tax saved this year: <span class="font-semibold fx-up">${g(e.saved)}</span> (at the rate from ${rates.own ? `your ${TAX_YEAR} taxes page` : 'the bracket you picked'}; federal only).`
    : `<span class="text-amber-700 dark:text-amber-400">Pick your federal bracket above, or fill in <button type="button" class="underline" onclick="window.switchTab('tax-estimator')">${TAX_YEAR} taxes</button>, to see the dollars saved.</span>`);

  const washBody = tickers.map(t => {
    const buys = washBuys(t, sellIds, allLots);
    const own = lots.filter(l => l.ticker === t && l.date >= plusDays(TODAY_STR, -30));
    const lines = [];
    const inIra = buys.some(b => !b.taxable);
    if (buys.length) lines.push(`<span class="text-amber-700 dark:text-amber-400">You bought ${escapeHtml(t)} on ${buys.map(b => `${fullDate(b.date)}${b.taxable ? '' : ' (retirement account)'}`).join(', ')} and would still hold it. That makes it a wash sale: ${inIra ? 'when the repurchase is in a retirement account, the loss is lost for good' : 'the loss is pushed into those shares instead of counting now'}. ${inIra ? 'Wait' : 'Sell those too, or wait'} until ${fullDate(plusDays(buys.reduce((m, b) => b.date > m ? b.date : m, ''), 31))} to sell.</span>`);
    else lines.push(`${escapeHtml(t)}: no other ${escapeHtml(t)} shares bought in the last 30 days.${own.length ? ` (You bought these shares within 30 days, but selling all of them is fine.)` : ''}`);
    lines.push(`Don't buy ${escapeHtml(t)} again in any account, IRAs included, until ${fullDate(plusDays(TODAY_STR, 31))}. Turn off dividend reinvestment for it too.`);
    return lines.join('<br>');
  }).join('<br>');

  const swapBody = tickers.map(t => {
    const sw = harvestSwaps(t);
    return sw.length
      ? `Instead of ${escapeHtml(t)}: ${sw.map(([sym, why]) => `<strong class="text-slate-800 dark:text-slate-200">${escapeHtml(sym)}</strong>: ${escapeHtml(why)}.`).join(' ')}`
      : `${escapeHtml(t)}: no safe general pick. Choose a fund that follows a different index, or a different company in the same business.`;
  }).join('<br>') + `<br>Buy the swap with the money from the sale, so you're never out of the market. After ${fullDate(plusDays(TODAY_STR, 31))} you can switch back if you like.`;

  box.innerHTML = `
    <div class="flex flex-wrap items-baseline justify-between gap-2">
      <h4 class="text-xs font-bold text-slate-900 dark:text-white">How this is worked out${example ? ` <span class="font-normal fx-muted">· an example with your biggest loss. Tick a purchase above to see yours</span>` : ''}</h4>
      <span class="text-[11px] fx-muted">Estimates, not tax advice</span>
    </div>
    <ol class="space-y-3 text-[11px] leading-relaxed">
      ${step(1, 'The loss', lossLines)}
      ${step(2, 'What it cancels out', netBody.join('<br>'))}
      ${step(3, 'Wash-sale check (30 days before and after)', washBody)}
      ${step(4, 'Stay invested with a similar, not identical, holding', swapBody)}
    </ol>`;
}

function renderTaxHarvester(pData) {
  const acct = document.getElementById('harv-account').value;
  const isIra = acct === 'ira' || (state.accountView !== 'all' && !isTaxable(state.accountView));
  const year = Number(TODAY_STR.slice(0, 4)), last = lastMarketDay(year), left = daysTo(last);
  document.getElementById('harv-sub').innerHTML = `Selling at a loss can lower your <b>${year}</b> tax. ${left < 0 ? `The market is done for ${year}: a sale now counts for ${year + 1}.` : `Sell by <b>${dayOf(last)}</b> for it to count${left <= 60 ? ` (${daysLeft(left).toLowerCase()})` : ''}.`}`;

  document.getElementById('harv-st-real').textContent = isIra ? '$0.00' : fmtUSD(pData.ytdStRealized);
  document.getElementById('harv-lt-real').textContent = isIra ? '$0.00' : fmtUSD(pData.ytdLtRealized);
  document.getElementById('harv-tot-real').textContent = isIra ? '$0.00' : fmtUSD(pData.ytdStRealized + pData.ytdLtRealized);
  document.getElementById('harv-st-unreal').textContent = fmtUSD(pData.stUnrealized);
  document.getElementById('harv-lt-unreal').textContent = fmtUSD(pData.ltUnrealized);
  document.getElementById('harv-tot-unreal').textContent = fmtUSD(pData.stUnrealized + pData.ltUnrealized);
  [['harv-st-real', isIra ? 0 : pData.ytdStRealized], ['harv-lt-real', isIra ? 0 : pData.ytdLtRealized], ['harv-tot-real', isIra ? 0 : pData.ytdStRealized + pData.ytdLtRealized],
   ['harv-st-unreal', pData.stUnrealized], ['harv-lt-unreal', pData.ltUnrealized], ['harv-tot-unreal', pData.stUnrealized + pData.ltUnrealized]].forEach(([id, v]) => {
    document.getElementById(id).className = v > 0 ? 'fx-up' : v < 0 ? 'fx-down' : '';
  });

  const losingLots = pData.taxLots.filter(l => l.pnl < 0);
  const harvestable = Math.abs(losingLots.reduce((s, l) => s + l.pnl, 0));
  document.getElementById('harv-opp-pill').textContent = isIra
    ? 'Retirement accounts don’t need this'
    : (losingLots.length ? `${losingLots.length} ${losingLots.length === 1 ? 'purchase' : 'purchases'} at a loss · ${fmtUSD(harvestable)} in all` : 'Nothing is at a loss right now');

  const rates = isIra ? null : harvestRates();
  const fromEstimator = Boolean(rates?.own);
  const bracketWrap = document.getElementById('harv-bracket-wrap');
  bracketWrap.classList.toggle('hidden', isIra);
  [document.getElementById('harv-bracket'), bracketWrap.querySelector('[data-ask-again]')].forEach(x => x.classList.toggle('hidden', fromEstimator));
  document.getElementById('harv-rate-note').textContent = fromEstimator
    ? `Rates from your ${TAX_YEAR} taxes page: ${(rates.o * 100).toFixed(1)}% on short-term, ${(rates.l * 100).toFixed(0)}% on long-term`
    : (rates ? `${(rates.l * 100).toFixed(0)}% on long-term gains at this bracket` : 'Needed to estimate savings');

  // Every open lot, retirement accounts included: buying there also counts for the wash-sale rule.
  const allLots = computePortfolio(null, 'all').openLots;
  const simLots = losingLots.filter(l => state.harvestSelected.has(l.lotId));
  const sellIds = new Set(simLots.map(l => l.lotId));
  const banner = document.getElementById('harv-sim-banner');
  if (simLots.length && !isIra) {
    const e = harvestEffect(simLots, pData, rates);
    const washCount = [...new Set(simLots.map(l => l.ticker))].filter(t => washBuys(t, sellIds, allLots).length).length;
    banner.classList.remove('hidden');
    banner.innerHTML = `
      <div>
        <div class="font-bold text-emerald-700 dark:text-emerald-300">${simLots.length} ${simLots.length === 1 ? 'purchase' : 'purchases'} selected &middot; ${fmtUSD(e.stLoss + e.ltLoss)} loss${e.saved != null ? ` &middot; about ${fmtUSD(e.saved)} less tax this year${washCount ? ' (only once the wash sale is avoided)' : ''}` : ''}${e.d.carry > 0.005 ? ` &middot; ${fmtUSD(e.d.carry)} carried to next year` : ''}</div>
        <div class="text-[11px] text-slate-500 dark:text-slate-300 mt-0.5">${washCount ? `You bought more of ${washCount === 1 ? 'one of these stocks' : `${washCount} of these stocks`} in the last 30 days (a wash sale). See step 3 below.` : 'Wash-sale check is clear for the selected lots.'}</div>
      </div>
      <button type="button" onclick="window.executeHarvestSimulation()" class="btn btn-main">Log ${simLots.length === 1 ? 'this sale' : 'these sales'}</button>
    `;
  } else {
    banner.classList.add('hidden');
  }
  if (isIra) renderHarvestExplain([], pData, rates, allLots, false);
  else if (simLots.length) renderHarvestExplain(simLots, pData, rates, allLots, false);
  else renderHarvestExplain([...losingLots].sort((a, b) => a.pnl - b.pnl).slice(0, 1), pData, rates, allLots, true);

  const sortedLots = [...(isIra ? pData.openLots : pData.taxLots)].sort((a, b) => a.pnl - b.pnl);
  document.getElementById('harv-lots-body').innerHTML = sortedLots.map(l => {
    const isLoss = l.pnl < 0;
    const wash = isLoss && washBuys(l.ticker, new Set([l.lotId, ...sellIds]), allLots).length > 0;
    const checked = state.harvestSelected.has(l.lotId);
    const swaps = harvestSwaps(l.ticker);
    const saved = isLoss && rates ? harvestEffect([l], pData, rates).saved : null;
    return `
      <tr class="hover:bg-slate-50/70 dark:hover:bg-slate-800/35">
        <td class="pl-a py-3 px-4 font-mono sm:whitespace-nowrap">
          <div class="flex items-center gap-2 flex-wrap">
            ${isLoss && !isIra ? `<input type="checkbox" ${checked ? 'checked' : ''} onchange="window.toggleHarvestLot('${escapeHtml(l.lotId)}')" aria-label="Simulate selling ${escapeHtml(l.ticker)} bought ${escapeHtml(l.date)}" />` : '<span class="w-3.5 inline-block max-sm:hidden"></span>'}
            <button type="button" onclick="window.openStockModal('${escapeHtml(l.ticker)}')" class="font-bold text-slate-900 dark:text-white hover:text-slate-900 dark:hover:text-white">${escapeHtml(l.ticker)}</button>
            <span class="fx-muted">${fullDate(l.date)}</span>
          </div>
        </td>
        <td class="pl-f py-3 px-4">
          <span class="whitespace-nowrap px-2 py-0.5 rounded text-[11px] font-semibold ${l.term === 'Long-term' ? 'bg-slate-900/[.06] dark:bg-white/10 text-slate-700 dark:text-slate-200' : 'bg-slate-500/15 text-slate-600 dark:text-slate-300'}">${l.term}</span>
        </td>
        <td class="pl-f py-3 px-4 font-mono" data-l="Shares">${fmtNum(l.shares)}</td>
        <td class="pl-f py-3 px-4 font-mono" data-l="Paid">${l.noCost ? addCostHtml(l.ticker) : fmtUSD(l.basis)}</td>
        <td class="pl-f py-3 px-4 font-mono" data-l="Worth">${fmtUSD(l.mv)}</td>
        <td class="pl-b py-3 px-4 font-mono font-bold ${l.noCost ? 'fx-muted' : isLoss ? 'fx-down' : 'fx-up'}">
          ${l.noCost ? 'Not known' : `${l.pnl >= 0 ? '+' : ''}${fmtUSD(l.pnl)}`}
        </td>
        <td class="${isLoss || isIra ? 'pl-w' : 'pl-gone'} py-3 px-4 min-w-[11rem] max-sm:!mt-1.5">
          ${isIra
            ? `<span class="text-[11px] fx-muted">Not taxed in this account</span>`
            : (isLoss
              ? `<div class="flex flex-wrap items-center gap-1.5">
                  ${saved != null ? `<span class="px-2 py-0.5 rounded-full text-[11px] font-bold bg-emerald-500/15 text-emerald-700 dark:text-emerald-400">Saves about ${fmtUSD(saved)}</span>` : ''}
                  <span class="text-[11px] fx-muted" title="${escapeHtml(swaps.map(([sym, why]) => `${sym}: ${why}`).join('\n'))}">Similar: ${swaps.length ? escapeHtml(swaps.map(x => x[0]).join(' / ')) : 'none we know of'}</span>
                  ${wash ? `<span class="text-[11px] font-semibold text-amber-700 dark:text-amber-400">Wash sale: more bought in the last 30 days</span>` : ''}
                </div>`
              : `<span class="text-[11px] fx-muted">Up since you bought</span>`)}
        </td>
      </tr>
    `;
  }).join('');
}

// A number the person typed, or null when the box is blank. Simulators never fill in a guess.
function inputNumber(id) {
  const raw = String(document.getElementById(id)?.value ?? '').trim();
  if (!raw) return null;
  const n = Number(raw);
  return Number.isFinite(n) ? n : null;
}

// Shown in place of a chart until the inputs it needs are filled in.
function showRetirementEmpty(missing) {
  blankNote('ret-results', { pic: 'read', title: 'Almost there', text: `Add ${missing.length > 2 ? `${missing.slice(0, -1).join(', ')} and ${missing.at(-1)}` : missing.join(' and ')} to see whether your savings will last.`, label: 'Answer a few questions instead', go: () => askAgain('retirement') });
}
