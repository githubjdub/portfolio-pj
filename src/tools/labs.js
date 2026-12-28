// --- TAB 9C (ANVIL PORT): DRIP COMPOUNDING SIMULATOR ---
const DRIP_TYPICAL = [['drip-years', 'dripYears', '10'], ['drip-div-growth', 'dripDivGrowth', '5'], ['drip-price-growth', 'dripPriceGrowth', '6.5'], ['drip-tax-rate', 'dripTaxRate', '15']];
function useTypicalDrip() {
  for (const [id, key, val] of DRIP_TYPICAL) { rememberInput(id, val); state[key] = val; }
  renderDripSimulator(computePortfolio());
}
function renderDripSimulator(pData) {
  const num = (v) => (v === '' || v == null || !Number.isFinite(Number(v)) ? null : Number(v));
  const picked = { years: num(state.dripYears), div: num(state.dripDivGrowth), px: num(state.dripPriceGrowth), tax: num(state.dripTaxRate) };
  const missing = [['years', 'horizon'], ['div', 'dividend growth'], ['px', 'price growth'], ['tax', 'dividend tax']].filter(([k]) => picked[k] == null).map(x => x[1]);
  if (missing.length) {
    blankNote('drip-results', { pic: 'garden', title: 'See how it could grow', text: 'Choose how many years to look ahead and how fast things grow, or start with typical numbers.', label: 'Use typical numbers', go: useTypicalDrip });
    return;
  }
  blankNote('drip-results', null);
  const years = Math.max(1, Math.round(picked.years));
  const divG = picked.div / 100;
  const pxG = picked.px / 100;
  const tax = picked.tax / 100;
  const holdings = pData.selectedOpen;

  const series = Array.from({ length: years + 1 }, (_, y) => ({ year: y, dripVal: 0, cashVal: 0 }));
  const secResults = [];
  let totalSharesAdded = 0;
  let totalFinalIncome = 0;

  const qPxFactor = Math.pow(1 + pxG, 0.25);
  const qDivFactor = Math.pow(1 + divG, 0.25);

  holdings.forEach(h => {
    let dripShares = h.shares;
    let cashAccum = 0;
    let curPx = h.price;
    let curAnnualDiv = h.annualDiv;

    series[0].dripVal += h.marketValue;
    series[0].cashVal += h.marketValue;

    for (let y = 1; y <= years; y++) {
      for (let q = 0; q < 4; q++) {
        curPx *= qPxFactor;
        curAnnualDiv *= qDivFactor;
        const qDivPerSh = curAnnualDiv / 4;
        const netFactor = 1 - tax;

        // DRIP path buys fractional shares each quarter
        const dripDivCash = dripShares * qDivPerSh * netFactor;
        if (curPx > 0) dripShares += dripDivCash / curPx;

        // Cash-held path accumulates uninvested dividend cash
        cashAccum += h.shares * qDivPerSh * netFactor;
      }
      series[y].dripVal += dripShares * curPx;
      series[y].cashVal += (h.shares * curPx) + cashAccum;
    }

    const sharesAdded = dripShares - h.shares;
    const endVal = dripShares * curPx;
    const endIncome = dripShares * curAnnualDiv;
    const endYoc = h.costBasis > 0 && !h.partCost ? endIncome / h.costBasis : null;

    totalSharesAdded += sharesAdded;
    totalFinalIncome += endIncome;
    secResults.push({
      ticker: h.ticker,
      name: h.name,
      startShares: h.shares,
      sharesAdded,
      endShares: dripShares,
      endVal,
      endIncome,
      endYoc
    });
  });

  const finalPt = series[years];
  const edge = finalPt.dripVal - finalPt.cashVal;
  const edgePct = finalPt.cashVal > 0 ? (edge / finalPt.cashVal) : 0;
  const portEndYoc = pData.totalSelectedBasis > 0 && !pData.noCost.length ? totalFinalIncome / pData.totalSelectedBasis : null;

  document.getElementById('drip-kpi-total').textContent = fmtUSD(finalPt.dripVal);
  document.getElementById('drip-kpi-cash').textContent = fmtUSD(finalPt.cashVal);
  document.getElementById('drip-kpi-edge').textContent = `+${fmtUSD(edge)}`;
  document.getElementById('drip-kpi-edge-pct').textContent = `${fmtPct(edgePct, true)} more than keeping the cash`;
  document.getElementById('drip-kpi-shares').textContent = `+${fmtNum(totalSharesAdded)}`;
  document.getElementById('drip-kpi-income').textContent = `${fmtUSD(totalFinalIncome)}/yr`;
  document.getElementById('drip-kpi-yoc').textContent = portEndYoc === null ? '' : `${fmtPct(portEndYoc, false)} of what you paid`;

  // Render D3 DRIP vs Cash-Held Area Chart
  const container = document.getElementById('chart-drip-growth');
  container.innerHTML = '';
  const w = container.clientWidth || 860, h = 290, m = { top: 16, right: 20, bottom: 28, left: 66 };
  const iw = w - m.left - m.right, ih = h - m.top - m.bottom;
  const isDark = document.documentElement.classList.contains('dark');
  const gridColor = isDark ? '#1e293b' : '#e2e8f0';
  const textColor = isDark ? '#94a3b8' : '#64748b';

  const x = d3.scaleLinear().domain([0, years]).range([0, iw]);
  const yMax = Math.max(10000, d3.max(series, d => Math.max(d.dripVal, d.cashVal)) * 1.08);
  const y = d3.scaleLinear().domain([0, yMax]).range([ih, 0]);

  const svg = d3.select(container).append('svg').attr('width', w).attr('height', h);
  const defs = svg.append('defs');
  const grad = defs.append('linearGradient').attr('id', 'drip-area-grad').attr('x1', '0').attr('y1', '0').attr('x2', '0').attr('y2', '1');
  grad.append('stop').attr('offset', '0%').attr('stop-color', '#10b981').attr('stop-opacity', isDark ? 0.28 : 0.16);
  grad.append('stop').attr('offset', '100%').attr('stop-color', '#10b981').attr('stop-opacity', 0);

  const g = svg.append('g').attr('transform', `translate(${m.left},${m.top})`);
  g.append('g').call(d3.axisLeft(y).ticks(5).tickSize(-iw).tickFormat(''))
    .call(s => s.select('.domain').remove()).call(s => s.selectAll('line').attr('stroke', gridColor));
  g.append('g').call(d3.axisLeft(y).ticks(5).tickFormat(axisUSD))
    .call(s => s.select('.domain').remove()).call(s => s.selectAll('line').remove())
    .call(s => s.selectAll('text').attr('fill', textColor).attr('font-size', '11px').attr('font-family', 'Inter, system-ui, sans-serif'));
  g.append('g').attr('transform', `translate(0,${ih})`).call(d3.axisBottom(x).tickValues(yearTicks(0, years, iw)).tickFormat(d => 'Yr ' + d))
    .call(s => s.select('.domain').attr('stroke', gridColor)).call(s => s.selectAll('line').remove())
    .call(s => s.selectAll('text').attr('fill', textColor).attr('font-size', '11px'));

  g.append('path').datum(series).attr('fill', 'url(#drip-area-grad)')
    .attr('d', d3.area().x(d => x(d.year)).y0(ih).y1(d => y(d.dripVal)).curve(d3.curveMonotoneX));
  g.append('path').datum(series).attr('fill', 'none').attr('stroke', '#94a3b8').attr('stroke-width', 1.8).attr('stroke-dasharray', '4,3')
    .attr('d', d3.line().x(d => x(d.year)).y(d => y(d.cashVal)).curve(d3.curveMonotoneX));
  g.append('path').datum(series).attr('fill', 'none').attr('stroke', isDark ? '#34d399' : '#1e7e4f').attr('stroke-width', 2.6)
    .attr('d', d3.line().x(d => x(d.year)).y(d => y(d.dripVal)).curve(d3.curveMonotoneX));

  attachD3Crosshair({
    container, g, width: iw, height: ih, xScale: x, data: series, getX: d => d.year,
    renderTipHtml: (pt) =>
      `<div class="text-slate-400 font-mono">Year ${pt.year}</div>` +
      `<div class="font-mono text-emerald-400 font-bold">Reinvested: ${fmtUSD(pt.dripVal)}</div>` +
      `<div class="font-mono text-sky-400">Cash-Held: ${fmtUSD(pt.cashVal)}</div>` +
      `<div class="font-mono text-slate-300">Lift: +${fmtUSD(pt.dripVal - pt.cashVal)}</div>`
  });

  // Per-security DRIP table
  secResults.sort((a, b) => b.endIncome - a.endIncome);
  document.getElementById('drip-table-body').innerHTML = secResults.map(r => `
    <tr onclick="window.openStockModal('${escapeHtml(r.ticker)}')" class="cursor-pointer hover:bg-slate-50/70 dark:hover:bg-slate-800/35">
      <td class="py-3 px-4">
        <div class="font-bold text-slate-900 dark:text-white hover:text-slate-900 dark:hover:text-white">${escapeHtml(r.ticker)}</div>
        <div class="text-[11px] fx-muted">${escapeHtml(r.name)}</div>
      </td>
      <td class="py-3 px-4 font-mono">${fmtNum(r.startShares)}</td>
      <td class="py-3 px-4 font-mono font-semibold text-slate-900 dark:text-white">+${r.sharesAdded.toFixed(2)}</td>
      <td class="py-3 px-4 font-mono font-semibold text-slate-900 dark:text-white">${r.endShares.toFixed(2)}</td>
      <td class="py-3 px-4 font-mono font-semibold text-slate-900 dark:text-white">${fmtUSD(r.endVal)}</td>
      <td class="py-3 px-4 font-mono font-bold fx-up">${fmtUSD(r.endIncome)}/yr</td>
      <td class="py-3 px-4 font-mono font-semibold text-slate-900 dark:text-white">${r.endYoc === null ? '—' : fmtPct(r.endYoc, false)}</td>
    </tr>
  `).join('') || `<tr><td colspan="7" class="py-8 text-center fx-muted">No holdings selected.</td></tr>`;
}

// One row per trade: what it was, a bar from the zero line, and what it did. Long lists show the best and worst few first.
const RETRO_EDGE = 6;
const retroDay = (iso) => { const d = new Date(`${iso}T12:00:00`); return iso && !Number.isNaN(+d) ? d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : ''; };
function renderRetroBars(trades) {
  const box = document.getElementById('chart-retro-impact');
  if (!trades.length) { box.innerHTML = '<div class="py-10 text-center text-xs fx-muted">No trades match this filter.</div>'; box.dataset.key = ''; return; }
  const rows = [...trades].sort((a, b) => b.impactUSD - a.impactUSD);
  const lo = Math.min(0, rows[rows.length - 1].impactUSD), hi = Math.max(0, rows[0].impactUSD), span = hi - lo || 1, zero = -lo / span * 100;
  const row = (d, i) => {
    const up = d.impactUSD >= 0, day = retroDay(d.date), len = Math.abs(d.impactUSD) / span * 100;
    return `<button type="button" class="rt-row" data-i="${i}">
      <span class="rt-name"><span class="rt-top"><b>${escapeHtml(d.ticker)}</b><span class="rt-tag">${escapeHtml(d.action)}</span></span>
        <span class="rt-sub">${fmtNum(Number(d.shares))} ${Number(d.shares) === 1 ? 'share' : 'shares'}${day ? ` · ${day}` : ''}</span></span>
      <span class="rt-track" aria-hidden="true"><span class="rt-bar ${up ? 'is-up' : 'is-down'}" style="left:${(up ? zero : zero - len).toFixed(2)}%;width:${len.toFixed(2)}%"></span></span>
      <span class="rt-val"><b class="${up ? 'fx-up' : 'fx-down'}">${up ? '+' : ''}${fmtUSD(d.impactUSD)}</b><span class="rt-sub">${fmtPct(d.impactPct, true)}</span></span>
    </button>`;
  };
  const long = rows.length > RETRO_EDGE * 2 + 3, hidden = long && !state.retroMore ? rows.length - RETRO_EDGE * 2 : 0, all = rows.map(row); // folding away a row or three isn't worth a button
  const more = (text) => `<button type="button" class="rt-more" data-more>${text}</button>`;
  // Bars only grow in when the list itself changed, not each time prices refresh.
  const key = `${state.retroFilter}:${rows.length}`, fresh = box.dataset.key !== key; box.dataset.key = key;
  box.innerHTML = `<div class="rt${fresh ? ' rt-in' : ''}" style="--zero:${zero.toFixed(2)}%">${hidden ? all.slice(0, RETRO_EDGE).join('') + more(`Show ${hidden} more in between`) + all.slice(-RETRO_EDGE).join('') : all.join('') + (long ? more('Show fewer') : '')}</div>`;

  rowTip(box, '.rt-row', (el) => {
    const d = rows[el.dataset.i], day = retroDay(d.date);
    return `<div class="font-semibold text-white">${d.action === 'Buy' ? 'Bought' : 'Sold'} ${escapeHtml(d.ticker)}${day ? ` on ${day}` : ''}</div>`
      + `<div class="text-slate-300 mt-0.5">${fmtPx(d.tradePx)} then, ${fmtPx(d.curPx)} now</div><div class="${d.impactUSD >= 0 ? 'text-emerald-400' : 'text-rose-400'} mt-0.5">${escapeHtml(d.insight)}</div>`;
  });
  box.onclick = (e) => {
    if (e.target.closest('[data-more]')) { state.retroMore = !state.retroMore; return renderRetroBars(trades); }
    const el = e.target.closest('.rt-row'); if (el) window.openStockModal(rows[el.dataset.i].ticker);
  };
}

// --- TAB 9D (ANVIL PORT): TRADE RETROSPECTIVE & DECISION SCORECARD ---
function renderRetrospective() {
  const evaluated = viewTransactions()
    .filter(tx => !costUnknown(tx) && tx.ticker && Number(tx.shares) > 0)
    .map(tx => {
      const t = tx.ticker.toUpperCase().trim();
      const meta = getMeta(t);
      const tradePx = Number(tx.price) || meta.price;
      const curPx = meta.price;
      const sh = Number(tx.shares) || 0;
      const isBuy = tx.action === 'Buy';
      // Buy impact: gain/loss since entry. Sell impact: dollars saved (positive if stock dropped after sale) or missed upside (negative if stock rallied)
      const impactUSD = isBuy ? sh * (curPx - tradePx) : sh * (tradePx - curPx);
      const impactPct = tradePx > 0 ? (isBuy ? (curPx - tradePx) / tradePx : (tradePx - curPx) / tradePx) : 0;
      const verdict = isBuy
        ? (impactUSD >= 0 ? 'Helped' : 'Down so far')
        : (impactUSD >= 0 ? 'Sold well' : 'Sold early');
      const insight = isBuy
        ? (impactUSD >= 0 ? `Up ${fmtPx(curPx - tradePx)} a share since you bought` : `Down ${fmtPx(Math.abs(curPx - tradePx))} a share since you bought`)
        : (impactUSD >= 0 ? `Fell ${fmtPx(tradePx - curPx)} a share after you sold` : `Rose ${fmtPx(curPx - tradePx)} a share after you sold`);
      return { ...tx, ticker: t, tradePx, curPx, impactUSD, impactPct, verdict, insight };
    })
    .sort((a, b) => (b.date || '').localeCompare(a.date || ''));

  const wins = evaluated.filter(e => e.impactUSD >= 0).length;
  const winRate = evaluated.length ? (wins / evaluated.length) * 100 : 0;
  const buyImpact = evaluated.filter(e => e.action === 'Buy').reduce((s, e) => s + e.impactUSD, 0);
  const sellAlpha = evaluated.filter(e => e.action === 'Sell').reduce((s, e) => s + e.impactUSD, 0);
  const best = [...evaluated].sort((a, b) => b.impactUSD - a.impactUSD)[0];

  document.getElementById('retro-kpi-winrate').textContent = `${winRate.toFixed(0)}%`;
  document.getElementById('retro-kpi-winsub').textContent = `${wins} of ${evaluated.length} trades`;
  document.getElementById('retro-kpi-buy-pnl').textContent = `${buyImpact >= 0 ? '+' : ''}${fmtUSD(buyImpact)}`;
  document.getElementById('retro-kpi-buy-pnl').className = buyImpact >= 0 ? 'fx-up' : 'fx-down';
  document.getElementById('retro-kpi-sell-alpha').textContent = `${sellAlpha > 0 ? '+' : ''}${fmtUSD(sellAlpha)}`;
  document.getElementById('retro-kpi-sell-alpha').className = sellAlpha > 0 ? 'fx-up' : sellAlpha < 0 ? 'fx-down' : '';
  document.getElementById('retro-kpi-best').textContent = best ? `${best.ticker} (${best.action})` : '—';
  document.getElementById('retro-kpi-best-sub').textContent = best ? `${best.impactUSD >= 0 ? '+' : ''}${fmtUSD(best.impactUSD)} impact` : 'No trades logged';

  setPressed('#btn-retro-all, #btn-retro-buy, #btn-retro-sell', b => b.id === `btn-retro-${String(state.retroFilter).toLowerCase()}`);

  const filtered = state.retroFilter === 'all' ? evaluated : evaluated.filter(e => e.action === state.retroFilter);

  renderRetroBars(filtered);

  // Scorecard Table
  document.getElementById('retro-table-body').innerHTML = filtered.map(e => {
    const isPos = e.impactUSD >= 0;
    const badgeCls = isPos
      ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border border-emerald-500/20'
      : 'bg-rose-500/15 text-rose-700 dark:text-rose-400 border border-rose-500/20';
    return `
      <tr onclick="window.openStockModal('${escapeHtml(e.ticker)}')" class="cursor-pointer hover:bg-slate-50/70 dark:hover:bg-slate-800/35">
        <td class="pl-a py-3 px-4 whitespace-nowrap">
          <div class="font-bold text-slate-900 dark:text-white">${escapeHtml(e.ticker)} &middot; ${escapeHtml(e.action)} ${fmtNum(e.shares)} sh</div>
          <div class="text-[11px] fx-muted">${e.date ? fullDate(e.date) : '—'}</div>
        </td>
        <td class="pl-f py-3 px-4 font-mono max-sm:!order-5" data-l="Trade price">${fmtPx(e.tradePx)}</td>
        <td class="pl-f py-3 px-4 font-mono max-sm:!order-5" data-l="Price now">${fmtPx(e.curPx)}</td>
        <td class="pl-b py-3 px-4 font-mono font-bold ${isPos ? 'fx-up' : 'fx-down'}">
          ${isPos ? '+' : ''}${fmtUSD(e.impactUSD)}<div class="sm:hidden text-[11px] font-semibold">${fmtPct(e.impactPct, true)}</div>
        </td>
        <td class="pl-gone py-3 px-4 font-mono font-semibold ${isPos ? 'fx-up' : 'fx-down'}">
          ${fmtPct(e.impactPct, true)}
        </td>
        <td class="pl-w py-3 px-4 min-w-[12rem] max-sm:!mt-1.5">
          <span class="inline-block px-2 py-0.5 rounded text-[11px] font-bold ${badgeCls}">${escapeHtml(e.verdict)}</span>
          <div class="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">${escapeHtml(e.insight)}</div>
        </td>
      </tr>
    `;
  }).join('') || `<tr><td colspan="6" class="py-8 text-center fx-muted">No logged trades to score.</td></tr>`;
}

// --- TAB 10 (EXP): REAL-TIME PORTFOLIO BACKTESTER ---
// The mix being tested: what you own, at today's weights, with any number you changed or stock you added on top.
function ensureBacktestWeights(pData) {
  const open = pData.selectedOpen, changed = state.btCustomWeights || {};
  return [...new Set([...open.map(h => h.ticker), ...Object.keys(changed)])].map(t => {
    const held = open.find(h => h.ticker === t);
    return { ticker: t, sector: held ? held.sector : getMeta(t).sector, isCustom: !held, rawWeight: Math.max(0, Number(changed[t] ?? held?.weight.toFixed(1)) || 0) };
  });
}

// Takes the last result off the page and says why there is none.
function clearMix(why, retry = false) {
  document.querySelectorAll('#panel-backtester [id^="bt-kpi-"]').forEach(el => { el.textContent = el.id.endsWith('-sub') ? '' : '--'; });
  document.getElementById('bt-kpi-alpha').className = '';
  document.getElementById('bt-note').textContent = '';
  document.getElementById('chart-bt-drawdown').innerHTML = '';
  const box = document.getElementById('chart-bt-growth');
  box.innerHTML = retry ? noPricesHtml(why) : `<div class="h-full flex items-center justify-center px-6 text-center text-xs fx-muted">${escapeHtml(why)}</div>`;
}

// moving = the stock whose slider is being dragged. Its row stays put, since replacing a slider mid-drag would let go of it.
function renderBacktester(pData, moving = '') {
  const items = ensureBacktestWeights(pData);
  const rawSum = items.reduce((s, i) => s + i.rawWeight, 0);
  const sumBadge = document.getElementById('bt-weight-sum');
  const full = Math.abs(rawSum - 100) < 0.6; // rounding each holding can leave 99.9 or 100.1
  sumBadge.textContent = full ? '100%' : `${rawSum.toFixed(1)}%`;
  sumBadge.className = full
    ? 'px-2 py-0.5 rounded-full text-[11px] font-mono font-bold bg-emerald-500/15 text-emerald-700 dark:text-emerald-400'
    : 'px-2 py-0.5 rounded-full text-[11px] font-mono font-bold bg-amber-500/15 text-amber-700 dark:text-amber-400';

  const list = document.getElementById('bt-weights-list');
  if (moving) [...list.querySelectorAll('[data-bt]')].forEach(el => { if (el.dataset.bt === moving) el.textContent = `${items.find(i => i.ticker === moving).rawWeight.toFixed(1)}%`; });
  else list.innerHTML = items.length ? items.map(item => `
    <div class="space-y-1">
      <div class="flex items-center justify-between text-xs">
        <div class="flex items-center gap-2">
          <span class="w-2 h-2 rounded-full" style="background:${SECTOR_COLORS[item.sector] || '#64748b'}"></span>
          <button type="button" onclick="window.openStockModal('${escapeHtml(item.ticker)}')" class="font-bold text-slate-900 dark:text-white hover:text-slate-900 dark:hover:text-white">${escapeHtml(item.ticker)}</button>
          <span class="text-[11px] fx-muted">${escapeHtml(item.sector)}</span>
          ${item.isCustom ? `<button type="button" onclick="window.removeBtTicker('${escapeHtml(item.ticker)}')" class="text-[11px] fx-muted hover:text-rose-500 ml-1" title="Remove ticker">&times;</button>` : ''}
        </div>
        <span data-bt="${escapeHtml(item.ticker)}" class="font-mono font-semibold text-slate-900 dark:text-white">${item.rawWeight.toFixed(1)}%</span>
      </div>
      <input type="range" min="0" max="100" step="0.5" value="${Math.min(100, item.rawWeight)}" style="--at:${Math.min(100, item.rawWeight).toFixed(1)}%" aria-label="Share of the mix in ${escapeHtml(item.ticker)}" oninput="window.updateBtWeight('${escapeHtml(item.ticker)}', parseFloat(this.value))" />
    </div>
  `).join('') : `<div class="py-6 text-center text-xs fx-muted">Add a stock above to start a mix.</div>`;
  document.getElementById('btn-bt-sync').classList.toggle('hidden', !pData.selectedOpen.length);

  // Blank starting amount: begin from what the portfolio is worth now (shown grayed in the box).
  const capEl = document.getElementById('bt-capital');
  const ownValue = Math.round(pData.totalWithCash || 0);
  capEl.placeholder = ownValue > 0 ? `Your portfolio: ${fmtUSD0(ownValue)}` : '10000';

  // Worked out from real prices, so nothing is drawn until they are here, and never from a stock without any.
  const bench = BENCH_MIX[state.btBenchmark] || BENCH_MIX.SPY, picked = items.filter(i => i.rawWeight > 0);
  if (!picked.length) return clearMix('Nothing in the mix yet.');
  if (!pastReady([...items.map(i => i.ticker), ...bench.map(b => b[0])], 'backtester')) {
    if (!document.querySelector('#chart-bt-growth svg')) return clearMix('Loading prices…');
    document.getElementById('bt-note').textContent = 'Loading prices…'; // the last result stays up meanwhile
    return;
  }
  const benchMonths = Math.min(...bench.map(b => pastOf(b[0]).length));
  if (benchMonths < MIN_MIX_MONTHS) return clearMix('Prices aren’t loading right now.', true);
  const used = picked.filter(i => pastOf(i.ticker).length >= MIN_MIX_MONTHS), leftOut = picked.filter(i => !used.includes(i)).map(i => i.ticker);
  if (!used.length) return clearMix(`There isn’t a year of prices for ${nameList(leftOut)} yet.`);

  const usedSum = used.reduce((s, i) => s + i.rawWeight, 0);
  const normWeights = used.map(i => i.rawWeight / usedSum);
  const newest = used.reduce((a, b) => pastOf(b.ticker).length < pastOf(a.ticker).length ? b : a);
  const months = Math.min(state.btHorizon * 12, benchMonths, pastOf(newest.ticker).length);
  const typedCap = Number(state.btCapital);
  const cap = String(state.btCapital).trim() !== '' && typedCap > 0 ? typedCap : ownValue || 10000;
  const dca = Math.max(0, Number(state.btDca) || 0);
  const assetRets = used.map(i => pastOf(i.ticker).slice(-months));
  const benchRets = bench.map(b => pastOf(b[0]).slice(-months));
  const bmRets = Array.from({ length: months }, (_, m) => bench.reduce((s, b, i) => s + b[1] * benchRets[i][m], 0));
  const dates = monthEnds(months);
  const bmInfo = BENCHMARK_PROFILES[state.btBenchmark] || BENCHMARK_PROFILES.SPY;
  document.getElementById('bt-bm-legend').textContent = bmInfo.name;
  // The feed's longest history is a month short of ten years, so only say so when a stock really cuts it short.
  document.getElementById('bt-note').textContent = `${monthName(dates[0])} to ${monthName(dates[months])}. Real prices, with dividends reinvested.`
    + (months < state.btHorizon * 12 - 2 && months === pastOf(newest.ticker).length ? ` ${newest.ticker} has no prices before that.` : '')
    + (leftOut.length ? ` Not included, for lack of price history: ${nameList(leftOut)}.` : '');

  // Simulate portfolio with selected rebalancing + monthly DCA contributions
  let sleeves = normWeights.map(w => cap * w);
  let bmVal = cap;
  const series = [{ date: dates[0], port: cap, bm: cap, pDD: 0, bmDD: 0 }];
  const pMonthly = [];
  // Drops are measured on the returns alone, so money added each month can't hide one.
  let pIdx = 1, bmIdx = 1, pPeak = 1, bmPeak = 1;

  for (let m = 0; m < months; m++) {
    const prevTotal = sleeves.reduce((s, v) => s + v, 0);
    const grownSleeves = sleeves.map((v, i) => v * (1 + assetRets[i][m]));
    const grownTotal = grownSleeves.reduce((s, v) => s + v, 0);
    pMonthly.push(prevTotal > 0 ? (grownTotal / prevTotal) - 1 : 0);

    const postContrib = grownTotal + dca;
    if ((state.btRebalance === 'quarterly' && (m + 1) % 3 === 0) ||
        (state.btRebalance === 'annual' && (m + 1) % 12 === 0)) {
      sleeves = normWeights.map(w => postContrib * w);
    } else {
      sleeves = grownSleeves.map((v, i) => v + dca * normWeights[i]);
    }

    const nextTotal = postContrib;
    bmVal = bmVal * (1 + bmRets[m]) + dca;
    pIdx *= 1 + pMonthly[m]; bmIdx *= 1 + bmRets[m];
    pPeak = Math.max(pPeak, pIdx); bmPeak = Math.max(bmPeak, bmIdx);

    series.push({
      date: dates[m + 1],
      port: nextTotal,
      bm: bmVal,
      pDD: (pIdx / pPeak - 1) * 100,
      bmDD: (bmIdx / bmPeak - 1) * 100
    });
  }

  const endPort = series[series.length - 1].port;
  const endBm = series[series.length - 1].bm;
  const pCagr = yearlyGrowth(pMonthly), bmCagr = yearlyGrowth(bmRets);
  const pVol = Math.sqrt(Math.max(1e-8, sampleCov(pMonthly, pMonthly)) * 12);
  const rf = (Number(state.settings.rfRate) || 4.0) / 100;
  const sharpe = pVol > 0 ? (pCagr - rf) / pVol : 0;

  const negSq = pMonthly.map(r => Math.min(0, r - rf / 12)).reduce((s, v) => s + v * v, 0) / Math.max(1, pMonthly.length);
  const downVol = Math.sqrt(Math.max(1e-8, negSq) * 12);
  const sortino = downVol > 0 ? (pCagr - rf) / downVol : 0;

  const bmVar = sampleCov(bmRets, bmRets) || 1e-6;
  const beta = sampleCov(pMonthly, bmRets) / bmVar;
  const alpha = pCagr - (rf + beta * (bmCagr - rf));
  const pMdd = d3.min(series, d => d.pDD) || 0;
  const bmMdd = d3.min(series, d => d.bmDD) || 0;

  document.getElementById('bt-kpi-end').textContent = fmtUSD(endPort);
  document.getElementById('bt-kpi-end-sub').textContent = `Market: ${fmtUSD(endBm)}`;
  document.getElementById('bt-kpi-cagr').textContent = fmtPct(pCagr, true);
  document.getElementById('bt-kpi-cagr-sub').textContent = `Market: ${fmtPct(bmCagr, true)}`;
  document.getElementById('bt-kpi-vol').textContent = fmtPct(pVol, false);
  document.getElementById('bt-kpi-sharpe').textContent = sharpe.toFixed(2);
  document.getElementById('bt-kpi-sortino').textContent = sortino.toFixed(2);
  document.getElementById('bt-kpi-mdd').textContent = `${pMdd.toFixed(1)}%`;
  document.getElementById('bt-kpi-mdd-sub').textContent = `Market: ${bmMdd.toFixed(1)}%`;
  document.getElementById('bt-kpi-alpha').textContent = fmtPct(alpha, true);
  document.getElementById('bt-kpi-alpha').className = alpha >= 0 ? 'fx-up' : 'fx-down';
  document.getElementById('bt-kpi-beta').textContent = beta.toFixed(2);

  // Growth Chart (D3 with interactive crosshair tooltip)
  const isDark = document.documentElement.classList.contains('dark');
  const gridColor = isDark ? '#1e293b' : '#e2e8f0';
  const textColor = isDark ? '#94a3b8' : '#64748b';
  const portColor = isDark ? '#34d399' : '#1e7e4f';

  const c1 = document.getElementById('chart-bt-growth');
  c1.innerHTML = '';
  const w1 = c1.clientWidth || 720, h1 = 270, m1 = { top: 14, right: 18, bottom: 26, left: 62 };
  const iw1 = w1 - m1.left - m1.right, ih1 = h1 - m1.top - m1.bottom;

  const x1 = d3.scaleTime().domain(d3.extent(series, d => d.date)).range([0, iw1]);
  const y1 = d3.scaleLinear().domain([
    d3.min(series, d => Math.min(d.port, d.bm)) * 0.92,
    d3.max(series, d => Math.max(d.port, d.bm)) * 1.06
  ]).range([ih1, 0]);

  const svg1 = d3.select(c1).append('svg').attr('width', w1).attr('height', h1);
  const defs1 = svg1.append('defs');
  const grad1 = defs1.append('linearGradient').attr('id', 'bt-growth-grad').attr('x1', '0').attr('y1', '0').attr('x2', '0').attr('y2', '1');
  grad1.append('stop').attr('offset', '0%').attr('stop-color', portColor).attr('stop-opacity', isDark ? 0.28 : 0.16);
  grad1.append('stop').attr('offset', '100%').attr('stop-color', portColor).attr('stop-opacity', 0);

  const g1 = svg1.append('g').attr('transform', `translate(${m1.left},${m1.top})`);
  g1.append('g').call(d3.axisLeft(y1).ticks(5).tickSize(-iw1).tickFormat(''))
    .call(s => s.select('.domain').remove()).call(s => s.selectAll('line').attr('stroke', gridColor));
  g1.append('g').call(d3.axisLeft(y1).ticks(5).tickFormat(axisUSD))
    .call(s => s.select('.domain').remove()).call(s => s.selectAll('line').remove())
    .call(s => s.selectAll('text').attr('fill', textColor).attr('font-size', '11px').attr('font-family', 'Inter, system-ui, sans-serif'));
  g1.append('g').attr('transform', `translate(0,${ih1})`).call(d3.axisBottom(x1).ticks(6))
    .call(s => s.select('.domain').attr('stroke', gridColor)).call(s => s.selectAll('line').remove())
    .call(s => s.selectAll('text').attr('fill', textColor).attr('font-size', '11px'));

  g1.append('path').datum(series).attr('fill', 'url(#bt-growth-grad)')
    .attr('d', d3.area().x(d => x1(d.date)).y0(ih1).y1(d => y1(d.port)).curve(d3.curveMonotoneX));
  g1.append('path').datum(series).attr('fill', 'none').attr('stroke', '#94a3b8').attr('stroke-width', 1.6).attr('stroke-dasharray', '4,3')
    .attr('d', d3.line().x(d => x1(d.date)).y(d => y1(d.bm)).curve(d3.curveMonotoneX));
  g1.append('path').datum(series).attr('fill', 'none').attr('stroke', portColor).attr('stroke-width', 2.4)
    .attr('d', d3.line().x(d => x1(d.date)).y(d => y1(d.port)).curve(d3.curveMonotoneX));

  // Crosshair hover tooltip
  const tip1 = d3.select(c1).append('div')
    .attr('class', 'pointer-events-none absolute top-2 left-16 px-2.5 py-1.5 rounded-lg text-[11px] font-mono bg-folio-nav/95 text-white border border-slate-700 shadow-lg opacity-0 transition-opacity');
  const vLine = g1.append('line').attr('y1', 0).attr('y2', ih1).attr('stroke', '#64748b').attr('stroke-dasharray', '3,3').style('opacity', 0);
  const bisect = d3.bisector(d => d.date).left;

  g1.append('rect').attr('width', iw1).attr('height', ih1).attr('fill', 'transparent')
    .on('mousemove', function (event) {
      const [mx] = d3.pointer(event);
      const dt = x1.invert(mx);
      const idx = Math.min(series.length - 1, Math.max(0, bisect(series, dt)));
      const pt = series[idx];
      vLine.attr('x1', x1(pt.date)).attr('x2', x1(pt.date)).style('opacity', 1);
      tip1.style('opacity', 1).html(
        `<span class="text-slate-400">${monthName(pt.date)}</span> &middot; ` +
        `<span class="text-emerald-400">Your mix: ${fmtUSD(pt.port)}</span> &middot; ` +
        `<span class="text-slate-300">Market: ${fmtUSD(pt.bm)}</span>`
      );
    })
    .on('mouseleave', () => { vLine.style('opacity', 0); tip1.style('opacity', 0); });

  // Underwater Drawdown Comparison Chart
  const c2 = document.getElementById('chart-bt-drawdown');
  c2.innerHTML = '';
  const w2 = c2.clientWidth || 720, h2 = 180, m2 = { top: 10, right: 18, bottom: 24, left: 48 };
  const iw2 = w2 - m2.left - m2.right, ih2 = h2 - m2.top - m2.bottom;
  const x2 = d3.scaleTime().domain(d3.extent(series, d => d.date)).range([0, iw2]);
  const y2 = d3.scaleLinear().domain([Math.min(-10, Math.min(pMdd, bmMdd) * 1.15), 0]).range([ih2, 0]);

  const svg2 = d3.select(c2).append('svg').attr('width', w2).attr('height', h2);
  const g2 = svg2.append('g').attr('transform', `translate(${m2.left},${m2.top})`);
  g2.append('g').call(d3.axisLeft(y2).ticks(4).tickSize(-iw2).tickFormat(''))
    .call(s => s.select('.domain').remove()).call(s => s.selectAll('line').attr('stroke', gridColor));
  g2.append('g').call(d3.axisLeft(y2).ticks(4).tickFormat(d => d + '%'))
    .call(s => s.select('.domain').remove()).call(s => s.selectAll('line').remove())
    .call(s => s.selectAll('text').attr('fill', textColor).attr('font-size', '11px').attr('font-family', 'Inter, system-ui, sans-serif'));
  g2.append('g').attr('transform', `translate(0,${ih2})`).call(d3.axisBottom(x2).ticks(6))
    .call(s => s.select('.domain').attr('stroke', gridColor)).call(s => s.selectAll('line').remove())
    .call(s => s.selectAll('text').attr('fill', textColor).attr('font-size', '11px'));

  g2.append('path').datum(series).attr('fill', 'none').attr('stroke', '#94a3b8').attr('stroke-width', 1.3).attr('stroke-dasharray', '3,3')
    .attr('d', d3.line().x(d => x2(d.date)).y(d => y2(d.bmDD)));
  g2.append('path').datum(series).attr('fill', 'rgba(244,63,94,0.22)').attr('stroke', '#f43f5e').attr('stroke-width', 1.6)
    .attr('d', d3.area().x(d => x2(d.date)).y0(y2(0)).y1(d => y2(d.pDD)));
}

// --- TAB 11 (EXP): RISK, CORRELATION & QUANTITATIVE PORTFOLIO OPTIMIZER ---
function renderPortfolioOptimizer(pData, stats) {
  const grid = document.getElementById('rc-opt-grid');
  if (!grid) return;
  const n = stats.tickers.length;
  if (!n) {
    grid.innerHTML = `<div class="md:col-span-3 text-xs fx-muted py-4 text-center">Choose at least one holding to compare other mixes.</div>`;
    state.optMaxSharpeWeights = null;
    return;
  }

  const rf = (Number(state.settings.rfRate) || 4.0) / 100;
  const evalPortfolio = (w) => {
    const rets = stats.rets[0].map((_, m) => stats.rets.reduce((s, r, i) => s + w[i] * r[m], 0));
    const annRet = yearlyGrowth(rets), annVol = Math.sqrt(sampleCov(rets, rets) * 12);
    const sharpe = annVol > 0 ? (annRet - rf) / annVol : 0;
    return { w, annRet, annVol, sharpe };
  };

  const curW = stats.assets.map(a => a.weightPct / 100);
  const current = evalPortfolio(curW);
  let minVar = current;
  let maxSharpe = current;

  if (n > 1) {
    const rand = makePrng(202612 + n * 31);
    for (let iter = 0; iter < 1500; iter++) {
      let sum = 0;
      const raw = new Array(n);
      for (let i = 0; i < n; i++) {
        // Exponential draw gives uniform Dirichlet simplex sampling
        const u = Math.max(1e-6, Math.abs(rand()));
        raw[i] = -Math.log(Math.min(0.9999, u / 4 + 0.01));
        sum += raw[i];
      }
      const w = raw.map(v => v / sum);
      const ev = evalPortfolio(w);
      if (ev.annVol < minVar.annVol) minVar = ev;
      if (ev.sharpe > maxSharpe.sharpe) maxSharpe = ev;
    }
  }

  state.optMaxSharpeWeights = Object.fromEntries(stats.leftOut.map(t => [t, 0]));
  stats.tickers.forEach((t, i) => {
    state.optMaxSharpeWeights[t] = Number((maxSharpe.w[i] * 100).toFixed(1));
  });

  const cards = [
    { title: 'What you have now', badge: 'Now', badgeCls: 'bg-slate-500/15 text-slate-600 dark:text-slate-300', res: current },
    { title: 'The steadiest mix', badge: 'Least risk', badgeCls: 'bg-slate-900/[.06] dark:bg-white/10 text-slate-700 dark:text-slate-200', res: minVar },
    { title: 'The best return for its risk', badge: 'Best balance', badgeCls: 'bg-slate-900/[.06] dark:bg-white/10 text-slate-700 dark:text-slate-200', res: maxSharpe }
  ];

  grid.innerHTML = cards.map(c => {
    const topAlloc = stats.tickers
      .map((t, i) => ({ t, w: c.res.w[i] * 100 }))
      .sort((a, b) => b.w - a.w)
      .slice(0, 4);
    return `
      <div class="p-4 rounded-xl bg-slate-50 dark:bg-folio-darkSurface border border-slate-200/80 dark:border-slate-800 space-y-2.5 text-xs">
        <div class="flex items-center justify-between gap-2">
          <div class="font-bold text-slate-900 dark:text-white">${c.title}</div>
          <span class="px-2 py-0.5 rounded-full text-[11px] font-bold ${c.badgeCls}">${c.badge}</span>
        </div>
        <div class="grid grid-cols-3 gap-2 font-mono pt-1">
          <div><div class="text-[11px] fx-muted">Return</div><div class="font-bold text-slate-900 dark:text-white">${fmtPct(c.res.annRet, true)}</div></div>
          <div><div class="text-[11px] fx-muted">Yearly swing</div><div class="font-bold text-slate-900 dark:text-white">${fmtPct(c.res.annVol, false)}</div></div>
          <div><div class="text-[11px] fx-muted">Return for risk</div><div class="font-bold text-slate-900 dark:text-white">${c.res.sharpe.toFixed(2)}</div></div>
        </div>
        <div class="flex flex-wrap gap-1.5 pt-1 border-t border-slate-200/60 dark:border-slate-800/70">
          ${topAlloc.map(x => `<span class="px-2 py-0.5 rounded bg-white dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 font-ticker text-[11px]">${escapeHtml(x.t)} ${x.w.toFixed(1)}%</span>`).join('')}
        </div>
      </div>
    `;
  }).join('');
}

let riskListOpen = false; // the full list of where the risk comes from, for a portfolio with many stocks
function renderRiskCorrelation(pData) {
  const open = pData.selectedOpen, note = document.getElementById('rc-note'), body = [...document.querySelectorAll('#panel-risk-corr > :not(.page-head):not(.blank-note)')];
  note.textContent = '';
  if (open.length && !pastReady([...open.map(h => h.ticker), 'SPY'], 'risk-corr')) { note.textContent = 'Loading prices…'; return; }
  const stats = computePortfolioRiskStats(open), down = !pastOf('SPY').length;
  blankNote(body, stats.months ? null : down
    ? { pic: 'quiet', title: 'Prices aren’t loading right now', text: 'This page is worked out from real price history. Try again in a moment.', label: 'Try again', go: retryPrices }
    : { pic: 'quiet', title: 'Not enough price history yet', text: 'This page needs at least two years of prices for something you own.', label: 'Test a mix instead', go: () => window.switchTab('backtester') });
  if (!stats.months) return;
  note.textContent = `From real monthly prices, ${monthName(monthEnds(stats.months)[0])} to ${monthName(monthEnds(0)[0])}, dividends included.`
    + (stats.leftOut.length ? ` Not included, for lack of price history: ${nameList(stats.leftOut)}.` : '');
  document.getElementById('rc-kpi-vol').textContent = fmtPct(stats.annVol, false);
  document.getElementById('rc-kpi-beta').textContent = stats.beta.toFixed(2);
  document.getElementById('rc-kpi-div').textContent = `${stats.divRatio.toFixed(2)}x`;
  document.getElementById('rc-kpi-corr').textContent = stats.avgCorr.toFixed(2);
  document.getElementById('rc-kpi-var').textContent = fmtPct(stats.var95, true);
  document.getElementById('rc-kpi-var-usd').textContent = `${fmtUSD(stats.var95 * pData.totalSelectedMV)} in a month`;
  document.getElementById('rc-kpi-bets').textContent = stats.effBets.toFixed(1);

  const isDark = document.documentElement.classList.contains('dark');
  const textColor = isDark ? '#cbd5e1' : '#334155';
  const gridColor = isDark ? '#1e293b' : '#e2e8f0';

  // 1. Pairwise Correlation Matrix Heatmap
  const c1 = document.getElementById('chart-rc-heatmap');
  c1.innerHTML = '';
  if (!stats.tickers.length) {
    c1.innerHTML = `<div class="h-full flex items-center justify-center text-xs fx-muted">No holdings selected.</div>`;
  } else {
    const w = c1.clientWidth || 520, h = 330, m = { top: 34, right: 16, bottom: 16, left: 54 };
    const iw = w - m.left - m.right, ih = h - m.top - m.bottom;
    // More than this and the numbers can't be read, so a long list shows its biggest holdings.
    const most = w < 480 ? 8 : 12, order = stats.assets.map((_, i) => i);
    const shown = order.length > most ? order.sort((a, b) => stats.assets[b].weightPct - stats.assets[a].weightPct).slice(0, most) : order;
    const names = shown.map(i => stats.tickers[i]), n = names.length;
    document.getElementById('rc-heat-sub').textContent = `Lower numbers mean two stocks move more independently.${n < stats.tickers.length ? ` These are your ${n} biggest.` : ''}`;
    const size = Math.min(iw, ih), wide = Math.min(iw, size * 1.6); // wider than tall leaves room for the names
    const offsetX = m.left + Math.max(0, (iw - wide) / 2);

    const x = d3.scaleBand().domain(names).range([0, wide]).padding(0.08);
    const y = d3.scaleBand().domain(names).range([0, size]).padding(0.08);
    // The stronger the match, the more a cell stands out from the page. [fill, text]
    const shades = isDark ? [['#1e293b', '#cbd5e1'], ['#475569', '#fff'], ['#94a3b8', '#0f172a'], ['#e2e8f0', '#0f172a']] : [['#e2e8f0', '#0f172a'], ['#94a3b8', '#0f172a'], ['#64748b', '#fff'], ['#1e293b', '#fff']];
    const shade = (d) => d.same ? ['transparent', '#94a3b8'] : shades[d.rho >= 0.70 ? 3 : d.rho >= 0.50 ? 2 : d.rho >= 0.30 ? 1 : 0];
    const nameSize = Math.min(11, x.bandwidth() / (Math.max(...names.map(t => t.length)) * 0.72));

    const svg = d3.select(c1).append('svg').attr('width', w).attr('height', h);
    const g = svg.append('g').attr('transform', `translate(${offsetX},${m.top})`);

    g.selectAll('.col-lbl').data(names).enter().append('text')
      .attr('x', d => x(d) + x.bandwidth() / 2).attr('y', -10).attr('text-anchor', 'middle')
      .attr('fill', textColor).attr('font-size', `${nameSize}px`).attr('font-weight', '700').attr('font-family', 'Inter, system-ui, sans-serif')
      .text(d => d);

    g.selectAll('.row-lbl').data(names).enter().append('text')
      .attr('x', -10).attr('y', d => y(d) + y.bandwidth() / 2 + 4).attr('text-anchor', 'end')
      .attr('fill', textColor).attr('font-size', '11px').attr('font-weight', '700').attr('font-family', 'Inter, system-ui, sans-serif')
      .text(d => d);

    const cells = [];
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < n; j++) {
        cells.push({ row: names[i], col: names[j], rho: stats.corrMatrix[shown[i]][shown[j]], same: i === j });
      }
    }

    const cellG = g.selectAll('.cell').data(cells).enter().append('g')
      .attr('transform', d => `translate(${x(d.col)},${y(d.row)})`);

    cellG.append('rect')
      .attr('width', x.bandwidth()).attr('height', y.bandwidth()).attr('rx', 6)
      .attr('fill', d => shade(d)[0])
      .append('title').text(d => `${d.row} vs ${d.col}: match ${d.rho.toFixed(2)}`);

    cellG.append('text')
      .attr('x', x.bandwidth() / 2).attr('y', y.bandwidth() / 2 + 4).attr('text-anchor', 'middle')
      .attr('fill', d => shade(d)[1])
      .attr('font-size', n > 7 ? '9px' : '11px').attr('font-weight', '600').attr('font-family', 'Inter, system-ui, sans-serif')
      .text(d => d.rho.toFixed(2));
  }

  // 2. Risk vs. Return Scatter Plot
  const c2 = document.getElementById('chart-rc-scatter');
  c2.innerHTML = '';
  if (stats.assets.length) {
    const w = c2.clientWidth || 520, h = 330, m = { top: 20, right: 24, bottom: 40, left: 52 };
    const iw = w - m.left - m.right, ih = h - m.top - m.bottom;

    const maxVol = Math.max(0.38, d3.max(stats.assets, d => d.annVol) * 1.15);
    const minRet = Math.min(0.02, d3.min(stats.assets, d => d.annRet) - 0.03);
    const maxRet = Math.max(0.22, d3.max(stats.assets, d => d.annRet) * 1.15);

    const x = d3.scaleLinear().domain([d3.min(stats.assets, d => d.annVol) < 0.1 ? 0 : 0.08, maxVol]).range([0, iw]);
    const y = d3.scaleLinear().domain([minRet, maxRet]).range([ih, 0]);
    const rScale = d3.scaleSqrt().domain([0, 45]).range([6, 20]);

    const svg = d3.select(c2).append('svg').attr('width', w).attr('height', h);
    const g = svg.append('g').attr('transform', `translate(${m.left},${m.top})`);

    g.append('g').call(d3.axisLeft(y).ticks(5).tickSize(-iw).tickFormat(''))
      .call(s => s.select('.domain').remove()).call(s => s.selectAll('line').attr('stroke', gridColor));
    g.append('g').call(d3.axisLeft(y).ticks(5).tickFormat(d => (d * 100).toFixed(0) + '%'))
      .call(s => s.select('.domain').remove()).call(s => s.selectAll('line').remove())
      .call(s => s.selectAll('text').attr('fill', isDark ? '#94a3b8' : '#64748b').attr('font-size', '11px').attr('font-family', 'Inter, system-ui, sans-serif'));
    g.append('g').attr('transform', `translate(0,${ih})`).call(d3.axisBottom(x).ticks(5).tickFormat(d => (d * 100).toFixed(0) + '%'))
      .call(s => s.select('.domain').attr('stroke', gridColor)).call(s => s.selectAll('line').remove())
      .call(s => s.selectAll('text').attr('fill', isDark ? '#94a3b8' : '#64748b').attr('font-size', '11px').attr('font-family', 'Inter, system-ui, sans-serif'));

    g.append('text').attr('x', iw / 2).attr('y', ih + 32).attr('text-anchor', 'middle')
      .attr('fill', isDark ? '#94a3b8' : '#64748b').attr('font-size', '11px').text('Yearly swing (risk)');

    // S&P 500 reference dot
    g.append('circle').attr('cx', x(stats.spyVol)).attr('cy', y(stats.spyRet)).attr('r', 5)
      .attr('fill', '#94a3b8').attr('stroke', '#ffffff').attr('stroke-width', 1.2);

    // Asset bubbles, big ones first so small ones stay on top
    const bubbles = [...stats.assets].sort((a, b) => b.weightPct - a.weightPct);
    const nodes = g.selectAll('.asset-node').data(bubbles).enter().append('g')
      .attr('transform', d => `translate(${x(d.annVol)},${y(d.annRet)})`)
      .style('cursor', 'pointer')
      .on('click', (_, d) => window.openStockModal(d.ticker));
    nodes.append('circle').attr('r', d => rScale(d.weightPct))
      .attr('fill', d => SECTOR_COLORS[d.sector] || '#64748b').attr('fill-opacity', 0.78)
      .attr('stroke', isDark ? '#e2e8f0' : '#0f172a').attr('stroke-width', 1)
      .append('title').text(d => `${d.ticker}: ${pctText(d.annRet, 1)} a year, ${(d.annVol * 100).toFixed(1)}% yearly swing, ${d.weightPct.toFixed(1)}% of your money`);

    // Combined Portfolio Diamond
    g.append('path').attr('d', 'M0,-8 L8,0 L0,8 L-8,0 Z')
      .attr('transform', `translate(${x(stats.annVol)},${y(stats.annRet)})`)
      .attr('fill', '#10b981').attr('stroke', '#ffffff').attr('stroke-width', 1.6)
      .append('title').text(`Your whole portfolio: ${pctText(stats.annRet, 1)} a year, ${(stats.annVol * 100).toFixed(1)}% yearly swing`);

    // Names go on last, each above, beside or under its bubble: the first spot that is free.
    const dots = [{ cx: x(stats.annVol), cy: y(stats.annRet), r: 8, name: 'Portfolio', ink: isDark ? '#34d399' : '#047857' }, ...bubbles.map((d, i) => ({ cx: x(d.annVol), cy: y(d.annRet), r: rScale(d.weightPct), name: i < 12 ? d.ticker : '', ink: textColor })), { cx: x(stats.spyVol), cy: y(stats.spyRet), r: 5, name: 'S&P 500', ink: isDark ? '#94a3b8' : '#64748b' }];
    const taken = [];
    dots.forEach(o => {
      if (!o.name) return; // past the dozen biggest, hovering names a bubble
      const tw = o.name.length * 7 + 4, th = 13;
      const spots = [[0, -o.r - 9], [o.r + 5 + tw / 2, 0], [0, o.r + 9], [-o.r - 5 - tw / 2, 0]].map(([dx, dy]) => {
        const px = o.cx + dx, py = o.cy + dy, b = { x0: px - tw / 2, x1: px + tw / 2, y0: py - th / 2, y1: py + th / 2 };
        const names = taken.filter(t => b.x0 < t.x1 && b.x1 > t.x0 && b.y0 < t.y1 && b.y1 > t.y0).length;
        const covered = dots.filter(q => q !== o && Math.hypot(q.cx - Math.max(b.x0, Math.min(b.x1, q.cx)), q.cy - Math.max(b.y0, Math.min(b.y1, q.cy))) < q.r).length;
        return { ...b, px, py, cost: names * 3 + covered + (b.x0 < 0 || b.x1 > iw + m.right || b.y0 < -m.top || b.y1 > ih ? 4 : 0) };
      });
      const spot = spots.reduce((best, s) => s.cost < best.cost ? s : best);
      taken.push(spot);
      g.append('text').attr('x', spot.px).attr('y', spot.py).attr('dy', '.35em').attr('text-anchor', 'middle').attr('pointer-events', 'none')
        .attr('fill', o.ink).attr('font-size', '11px').attr('font-weight', 700).attr('paint-order', 'stroke').attr('stroke', isDark ? '#070b11' : '#fff').attr('stroke-width', 3).attr('stroke-linejoin', 'round').text(o.name);
    });
  }

  // 3. Weight vs. Risk Contribution Bars
  const sorted = [...stats.assets].sort((a, b) => b.riskContribPct - a.riskContribPct), brief = !riskListOpen && sorted.length > 12;
  document.getElementById('rc-contrib-list').innerHTML = (brief ? sorted.slice(0, 10) : sorted).map(a => `
    <div onclick="window.openStockModal('${escapeHtml(a.ticker)}')" class="cursor-pointer hover:border-slate-400 dark:hover:border-slate-500 rounded-xl p-3 bg-slate-50 dark:bg-folio-darkSurface border border-slate-200/80 dark:border-slate-800 space-y-2 text-xs transition-colors">
      <div class="flex items-center justify-between">
        <div>
          <span class="font-bold text-slate-900 dark:text-white">${escapeHtml(a.ticker)}</span>
          <span class="text-[11px] fx-muted ml-1.5">${escapeHtml(a.sector)}</span>
        </div>
        <div class="font-mono text-[11px] flex items-center gap-3">
          <span class="text-slate-900 dark:text-white">${a.weightPct.toFixed(1)}% of money</span>
          <span class="text-slate-900 dark:text-white font-bold">${a.riskContribPct.toFixed(1)}% of risk</span>
        </div>
      </div>
      <div class="space-y-1">
        <div class="w-full h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
          <div class="h-full rounded-full bg-slate-400" style="width:${Math.min(100, a.weightPct)}%"></div>
        </div>
        <div class="w-full h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
          <div class="h-full rounded-full bg-slate-900 dark:bg-white" style="width:${Math.min(100, Math.max(0, a.riskContribPct))}%"></div>
        </div>
      </div>
    </div>
  `).join('') + (brief ? `<div class="md:col-span-2 text-center"><button id="rc-contrib-more" type="button" class="btn btn-sm">Show all ${sorted.length}</button></div>` : '');
  document.getElementById('rc-contrib-more')?.addEventListener('click', () => { riskListOpen = true; renderRiskCorrelation(computePortfolio()); });

  renderPortfolioOptimizer(pData, stats);
}

// Amounts beside a chart: $0, $800, $7.5K, $120K, $1.35M.
const axisUSD = maskAxis(d => `$${d >= 1e6 ? `${+(d / 1e6).toFixed(2)}M` : d >= 1e3 ? `${+(d / 1e3).toFixed(1)}K` : Math.round(d)}`);
// The years or ages under a chart: every 1, 2, 5 or 10, the closest that still leaves room between them.
const yearTicks = (from, to, width, each = 40) => { const step = [1, 2, 5, 10].find(s => (to - from) / s * each <= width) || 20; return d3.range(Math.ceil(from / step) * step, to + 1, step); };
// A share of the futures as a chance. Whole percents: the draws can't tell 82.1% from 82.4%, or be sure of never and always.
const chanceText = (n, of) => { const p = n / of * 100; return p < 1 ? 'Under 1%' : p > 99 ? 'Over 99%' : `${Math.round(p)}%`; };
// How far apart the futures are in one year: 1 in 10 end below p10, half below p50. Leaves the list sorted.
const spreadOf = (ends) => { ends.sort(); const at = (q) => ends[Math.min(ends.length - 1, Math.floor(ends.length * q))]; return { p10: at(.1), p25: at(.25), p50: at(.5), p75: at(.75), p90: at(.9), p96: at(.96) }; };
// The three lines of a chart note: a good, a middle and a bad future.
const futuresTip = (title, pt) => `<div class="text-slate-400">${title}</div>` + [['If it goes well', pt.p90, 'text-sky-400'], ['Middle outcome', pt.p50, 'text-emerald-400 font-bold'], ['If it goes badly', pt.p10, 'text-amber-400']].map(([k, v, look]) => `<div class="${look}">${k}: ${fmtUSD0(v)}</div>`).join('');

// --- TAB 12 (EXP): LIVE MONTE CARLO WEALTH LAB ---
function renderMonteCarloLab(pData) {
  const usePort = document.getElementById('mcl-use-port').checked;
  const muInput = document.getElementById('mcl-mu');
  const volInput = document.getElementById('mcl-vol');

  // The swing is what these holdings really did. A great past return rarely repeats, so the return is a long-run
  // figure instead: the safe rate, plus 5% a year for each unit of market risk taken.
  const note = document.getElementById('mcl-from');
  note.textContent = '';
  if (usePort && pData.selectedOpen.length) {
    if (!pastReady([...pData.selectedOpen.map(h => h.ticker), 'SPY'], 'mc-lab')) note.textContent = 'Loading prices…';
    else {
      const stats = computePortfolioRiskStats(pData.selectedOpen);
      if (stats.months) {
        muInput.value = (Math.max(0.02, Math.min(0.12, (Number(state.settings.rfRate) || 4) / 100 + stats.beta * 0.05)) * 100).toFixed(1);
        volInput.value = (stats.annVol * 100).toFixed(1);
        note.textContent = `Swing: from real prices since ${monthName(monthEnds(stats.months)[0])}. Return: a long-run estimate for this much risk, not your past return.`;
      } else {
        muInput.value = '9'; volInput.value = '16';
        note.textContent = `${pastOf('SPY').length ? 'There isn’t enough price history for what you own' : 'Prices aren’t loading right now'}, so these are typical figures for the whole market.`;
      }
    }
  }

  const startCap = Math.max(1000, parseFloat(document.getElementById('mcl-start').value) || 10000);
  const monthly = Math.max(0, inputNumber('mcl-monthly') ?? 0);
  const years = Math.max(3, parseInt(document.getElementById('mcl-horizon').value, 10) || 15);
  const inflation = (parseFloat(document.getElementById('mcl-inflation').value) || 2.5) / 100;
  ['mcl-horizon', 'mcl-inflation'].forEach(id => paintSlider(document.getElementById(id)));
  document.getElementById('mcl-start-val').textContent = fmtUSD(startCap).replace(/\.00$/, '');
  document.getElementById('mcl-monthly-val').textContent = `${fmtUSD(monthly).replace(/\.00$/, '')} a month`;
  document.getElementById('mcl-horizon-val').textContent = `${years} years`;
  document.getElementById('mcl-inflation-val').textContent = `${(inflation * 100).toFixed(2)}%`;
  const goalIn = inputNumber('mcl-goal'), goal = goalIn == null ? null : Math.max(1000, goalIn);
  const nomMu = (parseFloat(muInput.value) || 9) / 100;
  const sigma = Math.max(0.02, (parseFloat(volInput.value) || 16) / 100);

  document.getElementById('mcl-goal-val').textContent = goal ? fmtUSD(goal).replace(/\.00$/, '') : 'Not set';

  const effMu = state.mclRealMode ? ((1 + nomMu) / (1 + inflation) - 1) : nomMu;
  const paths = 5000;
  const sampleCount = 32;
  const byYear = Array.from({ length: years + 1 }, () => new Float64Array(paths));
  const samplePaths = [], draw = makePrng(7919);   // the same draws every time, so the answer only changes with the plan
  let hitGoal = 0;

  for (let p = 0; p < paths; p++) {
    let w = startCap;
    byYear[0][p] = w;
    const sp = p < sampleCount ? [{ y: 0, v: w }] : null;
    for (let y = 1; y <= years; y++) {
      const growth = Math.exp((effMu - 0.5 * sigma * sigma) + sigma * draw());
      w = Math.max(0, w * growth + monthly * 12);
      byYear[y][p] = w;
      if (sp) sp.push({ y, v: w });
    }
    if (goal && w >= goal) hitGoal++;
    if (sp) samplePaths.push(sp);
  }

  const series = byYear.map((ends, y) => ({ y, ...spreadOf(ends) }));

  const finalArr = Array.from(byYear[years]);
  const finalStats = series[years];
  const totalContrib = startCap + monthly * 12 * years;

  document.getElementById('mcl-kpi-prob').textContent = goal ? chanceText(hitGoal, paths) : '—';
  document.getElementById('mcl-kpi-prob-sub').textContent = goal ? `${fmtCount(hitGoal)} of ${fmtCount(paths)} futures` : '';
  document.getElementById('btn-mcl-goal').classList.toggle('hidden', Boolean(goal));
  document.getElementById('mcl-paths-key').textContent = `Shaded: 8 in 10 futures${goal ? ' · Dashed: your goal' : ''}`;
  document.getElementById('mcl-hist-key').textContent = goal ? 'Green bars reach your goal' : 'The taller the bar, the more likely';
  document.getElementById('mcl-kpi-p50').textContent = fmtUSD(finalStats.p50).replace(/\.\d+$/, '');
  document.getElementById('mcl-kpi-contrib').textContent = `Invested: ${fmtUSD(totalContrib).replace(/\.\d+$/, '')}`;
  document.getElementById('mcl-kpi-p10').textContent = fmtUSD(finalStats.p10).replace(/\.\d+$/, '');
  document.getElementById('mcl-kpi-p90').textContent = fmtUSD(finalStats.p90).replace(/\.\d+$/, '');

  const isDark = document.documentElement.classList.contains('dark');
  const gridColor = isDark ? '#1e293b' : '#e2e8f0';
  const textColor = isDark ? '#94a3b8' : '#64748b';

  // 1. Paths + Percentile Fan Chart
  const c1 = document.getElementById('chart-mcl-paths');
  c1.innerHTML = '';
  const w1 = c1.clientWidth || 720, h1 = 260, m1 = { top: 14, right: 20, bottom: 26, left: 62 };
  const iw1 = w1 - m1.left - m1.right, ih1 = h1 - m1.top - m1.bottom;

  const x1 = d3.scaleLinear().domain([0, years]).range([0, iw1]);
  const yMax1 = Math.max((goal || 0) * 1.15, finalStats.p90 * 1.12);
  const y1 = d3.scaleLinear().domain([0, yMax1]).range([ih1, 0]);

  const svg1 = d3.select(c1).append('svg').attr('width', w1).attr('height', h1);
  const g1 = svg1.append('g').attr('transform', `translate(${m1.left},${m1.top})`);

  g1.append('g').call(d3.axisLeft(y1).ticks(5).tickSize(-iw1).tickFormat(''))
    .call(s => s.select('.domain').remove()).call(s => s.selectAll('line').attr('stroke', gridColor));
  g1.append('g').call(d3.axisLeft(y1).ticks(5).tickFormat(axisUSD))
    .call(s => s.select('.domain').remove()).call(s => s.selectAll('line').remove())
    .call(s => s.selectAll('text').attr('fill', textColor).attr('font-size', '11px').attr('font-family', 'Inter, system-ui, sans-serif'));
  g1.append('g').attr('transform', `translate(0,${ih1})`).call(d3.axisBottom(x1).tickValues(yearTicks(0, years, iw1)).tickFormat(d => 'Yr ' + d))
    .call(s => s.select('.domain').attr('stroke', gridColor)).call(s => s.selectAll('line').remove())
    .call(s => s.selectAll('text').attr('fill', textColor).attr('font-size', '11px'));

  // Thirty-two of the futures, thin. One that grows past the top leaves the chart.
  svg1.append('clipPath').attr('id', 'mcl-clip').append('rect').attr('width', iw1).attr('height', ih1);
  const spLine = d3.line().x(d => x1(d.y)).y(d => y1(d.v));
  g1.append('g').attr('clip-path', 'url(#mcl-clip)').selectAll('.sp-path').data(samplePaths).enter().append('path')
    .attr('fill', 'none').attr('stroke', '#94a3b8')
    .attr('stroke-opacity', 0.14).attr('stroke-width', 1).attr('d', spLine);

  // Percentile Bands & Median
  g1.append('path').datum(series).attr('fill', 'rgba(16,185,129,0.14)')
    .attr('d', d3.area().x(d => x1(d.y)).y0(d => y1(d.p10)).y1(d => y1(Math.min(yMax1, d.p90))).curve(d3.curveMonotoneX));
  g1.append('path').datum(series).attr('fill', 'rgba(16,185,129,0.24)')
    .attr('d', d3.area().x(d => x1(d.y)).y0(d => y1(d.p25)).y1(d => y1(Math.min(yMax1, d.p75))).curve(d3.curveMonotoneX));
  g1.append('path').datum(series).attr('fill', 'none').attr('stroke', isDark ? '#34d399' : '#1e7e4f').attr('stroke-width', 2.4)
    .attr('d', d3.line().x(d => x1(d.y)).y(d => y1(d.p50)).curve(d3.curveMonotoneX));

  // Target Goal Line
  if (goal) g1.append('line').attr('x1', 0).attr('x2', iw1).attr('y1', y1(goal)).attr('y2', y1(goal))
    .attr('stroke', '#94a3b8').attr('stroke-width', 1.6).attr('stroke-dasharray', '5,4');
  if (goal) g1.append('text').attr('x', iw1 - 4).attr('y', Math.max(12, y1(goal) - 6)).attr('text-anchor', 'end')
    .attr('fill', '#94a3b8').attr('font-size', '11px').attr('font-family', 'Inter, system-ui, sans-serif')
    .text(`Goal: ${axisUSD(goal)}`);

  attachD3Crosshair({
    container: c1, g: g1, width: iw1, height: ih1, xScale: x1, data: series, getX: d => d.y,
    renderTipHtml: (pt) => futuresTip(`Year ${pt.y}`, pt)
  });

  // 2. Terminal Wealth Histogram
  const c2 = document.getElementById('chart-mcl-hist');
  c2.innerHTML = '';
  const w2 = c2.clientWidth || 720, h2 = 185, m2 = { top: 14, right: 20, bottom: 26, left: 44 };
  const iw2 = w2 - m2.left - m2.right, ih2 = h2 - m2.top - m2.bottom;

  // Bars of one width. The last one also holds everything past the edge, and its label says so.
  const reach = Math.max((goal || 0) * 1.4, finalStats.p96), step = d3.tickStep(0, reach, 26), capX = Math.ceil(reach / step) * step;
  const x2 = d3.scaleLinear().domain([0, capX]).range([0, iw2]);
  const bins = d3.bin().domain([0, capX]).thresholds(d3.range(step, capX - step / 2, step))(finalArr.map(v => Math.min(v, capX))), over = bins.at(-1).x0;
  const y2 = d3.scaleLinear().domain([0, d3.max(bins, b => b.length) || 1]).range([ih2, 0]);

  const svg2 = d3.select(c2).append('svg').attr('width', w2).attr('height', h2);
  const g2 = svg2.append('g').attr('transform', `translate(${m2.left},${m2.top})`);

  g2.append('g').call(d3.axisLeft(y2).ticks(4).tickSize(-iw2).tickFormat(''))
    .call(s => s.select('.domain').remove()).call(s => s.selectAll('line').attr('stroke', gridColor));
  g2.append('g').call(d3.axisLeft(y2).ticks(4))
    .call(s => s.select('.domain').remove()).call(s => s.selectAll('line').remove())
    .call(s => s.selectAll('text').attr('fill', textColor).attr('font-size', '11px'));
  g2.append('g').attr('transform', `translate(0,${ih2})`).call(d3.axisBottom(x2).tickValues([...x2.ticks(iw2 < 360 ? 4 : 6).filter(d => x2(over) - x2(d) > 50), over]).tickFormat(d => axisUSD(d) + (d === over ? '+' : '')))
    .call(s => s.select('.domain').attr('stroke', gridColor)).call(s => s.selectAll('line').remove())
    .call(s => s.selectAll('text').attr('fill', textColor).attr('font-size', '11px').attr('font-family', 'Inter, system-ui, sans-serif'));

  g2.selectAll('rect').data(bins).enter().append('rect')
    .attr('x', d => x2(d.x0) + 1)
    .attr('width', d => Math.max(1, x2(d.x1) - x2(d.x0) - 2))
    .attr('y', d => y2(d.length))
    .attr('height', d => Math.max(0, ih2 - y2(d.length)))
    .attr('rx', 2)
    .attr('fill', d => (goal && (d.x0 + d.x1) / 2 >= goal) ? '#10b981' : (isDark ? '#475569' : '#94a3b8'))
    .append('title').text(d => `${axisUSD(d.x0)} ${d.x0 === over ? 'or more' : `to ${axisUSD(d.x1)}`}: ${fmtCount(d.length)} of ${fmtCount(paths)} futures`);

  if (goal) g2.append('line').attr('x1', x2(goal)).attr('x2', x2(goal)).attr('y1', 0).attr('y2', ih2)
    .attr('stroke', '#94a3b8').attr('stroke-width', 1.6).attr('stroke-dasharray', '4,3');
}
