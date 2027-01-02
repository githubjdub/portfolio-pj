// --- TAB 1B: MARKETS, WATCHLIST & MULTI-TICKER COMPARATOR ---
async function renderWatchlist() {
  renderMarketOverview();
  const tbody = document.getElementById('wl-table-body');
  blankNote(tbody.closest('.overflow-x-auto'), state.watchlist.length ? null : { pic: 'look', title: 'Nothing to watch yet', text: 'Search for a stock above, or add a ready-made list.' });
  if (state.watchlist.length) {
    tbody.innerHTML = state.watchlist.map(w => {
      const m = getMeta(w.ticker);
      const chg = Number.isFinite(m.dayChangePct) ? m.dayChangePct : null;
      const lo = m.fiftyTwoWeekLow, hi = m.fiftyTwoWeekHigh;
      const posPct = hi > lo ? Math.min(100, Math.max(0, ((m.price - lo) / (hi - lo)) * 100)) : 50;
      const divYield = m.price > 0 && m.annualDiv > 0 ? (m.annualDiv / m.price) : 0;
      const tgt = Number(w.targetPrice) || 0;
      const diffPct = tgt > 0 ? ((m.price - tgt) / tgt) * 100 : null;
      let alertBadge = '<span class="fx-muted">—</span>';
      if (tgt > 0) {
        if (!(m.price > 0)) {
          alertBadge = '<span class="fx-muted">No price yet</span>';
        } else if (m.price <= tgt) {
          alertBadge = `<span class="px-2 py-0.5 rounded-full text-[11px] font-bold bg-emerald-500/15 fx-up border border-emerald-500/25">At your price</span>`;
        } else if (diffPct <= 5) {
          alertBadge = `<span class="px-2 py-0.5 rounded-full text-[11px] font-bold bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/25">${diffPct.toFixed(1)}% away</span>`;
        } else {
          alertBadge = `<span class="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-slate-500/10 text-slate-500 dark:text-slate-400">+${diffPct.toFixed(1)}% above</span>`;
        }
      }
      return `
        <tr class="hover:bg-slate-50/70 dark:hover:bg-slate-800/35">
          <td class="pl-a py-3 px-4 cursor-pointer" onclick="window.openStock('${escapeHtml(w.ticker)}')">
            <div class="font-bold text-slate-900 dark:text-white hover:text-slate-900 dark:hover:text-white">${escapeHtml(w.ticker)}</div>
            <div class="text-[11px] fx-muted">${escapeHtml(m.name)}</div>
            <div class="max-sm:hidden text-[11px] fx-muted">${escapeHtml(m.sector)}</div>
          </td>
          <td class="pl-b py-3 px-4 font-mono">
            <div class="font-bold text-slate-900 dark:text-white">${m.price > 0 ? fmtPx(m.price) : '—'}</div>
            <div class="text-[11px] ${chg == null ? 'fx-muted' : chg >= 0 ? 'fx-up' : 'fx-down'}">${chg == null ? '—' : `${chg >= 0 ? '+' : ''}${chg.toFixed(2)}%`}</div>
          </td>
          <td class="${lo > 0 && hi > lo ? 'pl-w' : 'pl-gone'} py-3 px-4 min-w-[140px] max-sm:!mt-2.5">${lo > 0 && hi > lo ? `
            <div class="flex justify-between text-[11px] font-mono fx-muted mb-1">
              <span>${fmtPx(lo)}</span><span class="sm:hidden font-sans fx-muted">52-week range</span><span>${fmtPx(hi)}</span>
            </div>
            <div class="w-full h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 relative">
              <div class="absolute top-1/2 -translate-y-1/2 w-2.5 h-2.5 rounded-full bg-slate-700 dark:bg-slate-200 border border-white dark:border-slate-900" style="left:calc(${posPct}% - 5px)"></div>
            </div>` : '&mdash;'}
          </td>
          <td class="${divYield > 0 ? 'pl-f' : 'pl-gone'} py-3 px-4 font-mono max-sm:!order-5 max-sm:!mt-4" data-l="Dividend yield">${divYield > 0 ? fmtPct(divYield, false) : '&mdash;'}</td>
          <td class="pl-f py-3 px-4 max-sm:!mt-2.5" data-l="Buy price">
            <input type="number" step="0.5" min="0" value="${tgt || ''}" placeholder="Set $" aria-label="Buy price for ${escapeHtml(w.ticker)}" onchange="window.updateWatchlistTarget('${escapeHtml(w.ticker)}', this.value)" class="fx-input !min-h-[1.75rem] !py-0.5 w-24 font-mono" />
          </td>
          <td class="${tgt > 0 ? 'pl-f' : 'pl-gone'} py-3 px-4 max-sm:!mt-3.5">${alertBadge}</td>
          <td class="py-3 px-4 text-right space-x-1.5 whitespace-nowrap max-sm:!mt-2.5 max-sm:!order-6 max-sm:ml-auto">
            <button type="button" onclick="window.openStockModal('${escapeHtml(w.ticker)}')" class="px-2 py-1 rounded-lg bg-slate-100 dark:bg-folio-darkSurface hover:text-slate-900 dark:hover:text-white font-semibold">Inspect</button>
            <button type="button" onclick="window.quickBuyTicker('${escapeHtml(w.ticker)}')" class="px-2 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-white font-semibold hover:bg-slate-200 dark:hover:bg-slate-700">+ Buy</button>
            <button type="button" onclick="window.removeWatchlistTicker('${escapeHtml(w.ticker)}')" class="px-1.5 py-1 rounded-lg text-slate-400 hover:text-rose-500 font-bold max-sm:min-w-[2.125rem]" aria-label="Remove ${escapeHtml(w.ticker)} from your watchlist">&times;</button>
          </td>
        </tr>
      `;
    }).join('');
  }

  // Render Multi-Ticker Compare Chips & Chart
  const compareColors = seriesColors('watchlist', state.wlCompareTickers);
  document.getElementById('wl-compare-chips').innerHTML = state.wlCompareTickers.map((t, idx) => `
    <span class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-mono font-semibold bg-slate-100 dark:bg-folio-darkSurface border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100">
      <span class="w-2 h-2 rounded-full" style="background:${compareColors[t]}"></span>
      ${escapeHtml(t)}<span data-none class="font-sans font-normal fx-muted"></span>
      <button type="button" onclick="window.removeCompareTicker('${escapeHtml(t)}')" class="text-slate-400 hover:text-rose-500 ml-0.5">&times;</button>
    </span>
  `).join('');

  document.querySelectorAll('.wl-tf-btn').forEach(b => {
    const on = b.dataset.wltf === state.wlCompareRange;
    b.setAttribute('aria-pressed', String(on));
  });

  const container = document.getElementById('chart-wl-compare');
  if (!state.wlCompareTickers.length) {
    container.innerHTML = `<div class="h-full flex items-center justify-center text-xs fx-muted">Add tickers above to compare their returns.</div>`;
    return;
  }

  const interval = chartInterval(state.wlCompareRange, state.wlCompareInterval);
  syncIntervalButtons(document.getElementById('wl-iv'), state.wlCompareRange, interval, 'iv');
  const histMap = await MarketClient.fetchHistory(state.wlCompareTickers, state.wlCompareRange, interval);
  if (state.activeTab !== 'watchlist') return;

  const noPrices = (sym) => !isRealSeries(histMap[sym]);
  document.querySelectorAll('#wl-compare-chips [data-none]').forEach((el, i) => { el.textContent = noPrices(state.wlCompareTickers[i]) ? 'no prices' : ''; });
  const allSeries = state.wlCompareTickers.map((sym, idx) => {
    const bars = noPrices(sym) ? [] : histMap[sym].bars;
    const base = bars.length ? bars[0].close : 1;
    return {
      sym,
      color: compareColors[sym],
      pts: bars.map(b => ({ date: new Date(b.ts), ret: base > 0 ? ((b.close / base) - 1) * 100 : 0, close: b.close }))
    };
  }).filter(s => s.pts.length > 1);

  container.innerHTML = '';
  if (!allSeries.length) { container.innerHTML = noPricesHtml(); return; }
  const w = container.clientWidth || 860, h = 290, m = { top: 16, right: 20, bottom: 28, left: 50 };
  const iw = w - m.left - m.right, ih = h - m.top - m.bottom;
  const isDark = document.documentElement.classList.contains('dark');
  const gridColor = isDark ? '#1e293b' : '#e2e8f0';
  const textColor = isDark ? '#94a3b8' : '#64748b';

  const minDt = d3.min(allSeries, s => s.pts[0].date);
  const maxDt = d3.max(allSeries, s => s.pts[s.pts.length - 1].date);
  const minRet = Math.min(-5, d3.min(allSeries, s => d3.min(s.pts, p => p.ret)) - 4);
  const maxRet = Math.max(10, d3.max(allSeries, s => d3.max(s.pts, p => p.ret)) + 6);

  const x = d3.scaleTime().domain([minDt, maxDt]).range([0, iw]);
  const y = d3.scaleLinear().domain([minRet, maxRet]).range([ih, 0]);
  const svg = d3.select(container).append('svg').attr('width', w).attr('height', h);
  const g = svg.append('g').attr('transform', `translate(${m.left},${m.top})`);

  g.append('g').call(d3.axisLeft(y).ticks(5).tickSize(-iw).tickFormat(''))
    .call(s => s.select('.domain').remove()).call(s => s.selectAll('line').attr('stroke', gridColor));
  g.append('line').attr('x1', 0).attr('x2', iw).attr('y1', y(0)).attr('y2', y(0))
    .attr('stroke', isDark ? '#475569' : '#94a3b8').attr('stroke-width', 1);
  g.append('g').call(d3.axisLeft(y).ticks(5).tickFormat(d => d.toFixed(0) + '%'))
    .call(s => s.select('.domain').remove()).call(s => s.selectAll('line').remove())
    .call(s => s.selectAll('text').attr('fill', textColor).attr('font-size', '11px').attr('font-family', 'Inter, system-ui, sans-serif'));
  g.append('g').attr('transform', `translate(0,${ih})`).call(d3.axisBottom(x).ticks(6))
    .call(s => s.select('.domain').attr('stroke', gridColor)).call(s => s.selectAll('line').remove())
    .call(s => s.selectAll('text').attr('fill', textColor).attr('font-size', '11px'));

  const line = d3.line().x(d => x(d.date)).y(d => y(d.ret)).curve(d3.curveMonotoneX);
  allSeries.forEach(s => {
    g.append('path').datum(s.pts).attr('fill', 'none').attr('stroke', s.color).attr('stroke-width', 2.2).attr('d', line);
  });

  const primary = allSeries[0].pts;
  attachD3Crosshair({
    container, g, width: iw, height: ih, xScale: x, data: primary, getX: d => d.date,
    renderTipHtml: (pt, idx) => {
      const dtStr = pt.date.toISOString().slice(0, 10);
      const rows = allSeries.map(s => {
        const p = s.pts[Math.min(s.pts.length - 1, idx)] || s.pts[s.pts.length - 1];
        return `<div class="flex items-center justify-between gap-4"><span style="color:${s.color}">${escapeHtml(s.sym)}</span><span class="font-mono">${p.ret >= 0 ? '+' : ''}${p.ret.toFixed(2)}%</span></div>`;
      }).join('');
      return `<div class="text-slate-400 font-mono mb-1">${dtStr}</div>${rows}`;
    }
  });
}

// --- TAB 2: TRANSACTIONS ---
function getDateBucket(dateStr) {
  const month = TODAY_STR.slice(0, 7), prior = shiftDate(`${month}-01`, { months: -1 }).slice(0, 7);
  if (!dateStr || dateStr.slice(0, 7) >= month) return 'This month';
  if (dateStr.slice(0, 7) === prior) return 'Last month';
  const years = Number(TODAY_STR.slice(0, 4)) - Number(dateStr.slice(0, 4));
  return years === 0 ? 'Earlier this year' : years === 1 ? 'Last year' : 'Older';
}

function renderTransactions() {
  const container = document.getElementById('tx-groups-container');
  const groups = new Map();
  const qFilter = state.txFilterSearch.toUpperCase().trim();
  const filteredTx = viewTransactions().filter(tx => {
    if (state.txFilterAction !== 'all' && tx.action !== state.txFilterAction) return false;
    if (qFilter && !(tx.ticker || '').toUpperCase().includes(qFilter)) return false;
    return true;
  });

  if (state.txGroupMode === 'date') {
    ['This month', 'Last month', 'Earlier this year', 'Last year', 'Older'].forEach(k => groups.set(k, []));
    filteredTx.forEach(tx => {
      const b = getDateBucket(tx.date);
      if (!groups.has(b)) groups.set(b, []);
      groups.get(b).push(tx);
    });
  } else {
    filteredTx.forEach(tx => {
      const k = (tx.ticker || 'NEW').toUpperCase();
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push(tx);
    });
  }

  const labels = [...groups.keys()].filter(k => groups.get(k).length), all = document.getElementById('btn-tx-toggle-all');
  if (!state.bucketsTouched && labels.length) state.openBuckets.add(labels[0]);   // the newest trades show without a click
  all.textContent = labels.some(k => state.openBuckets.has(k)) ? 'Close all' : 'Open all';
  all.classList.toggle('hidden', labels.length < 2);

  const html = [];
  groups.forEach((items, label) => {
    if (!items.length) return;
    const isOpen = state.openBuckets.has(label);
    const buys = items.filter(t => t.action === 'Buy').length;
    const sells = items.filter(t => t.action === 'Sell').length;
    const secCnt = new Set(items.map(t => (t.ticker || '').toUpperCase())).size;
    const dates = items.map(t => t.date).filter(Boolean).sort();
    const ends = [...new Set([dates[0], dates[dates.length - 1]])].filter(Boolean), rangeStr = ends.map(fullDate).join(' – ');
    const n = (k, one, many = `${one}s`) => `${fmtCount(k)} ${k === 1 ? one : many}`;

    const cardsHtml = items.map(tx => {
      const meta = getMeta(tx.ticker);
      const px = Number(tx.price) || meta.price;
      const val = (Number(tx.shares) || 0) * px;
      const actionCls = tx.action === 'Buy' ? 'fx-up' : 'fx-down';
      return `
        <div data-tx-card="${tx.id}" class="rounded-xl p-3.5 bg-white dark:bg-folio-darkCard border border-slate-200/80 dark:border-slate-800 space-y-3">
          <div class="flex items-start justify-between gap-3">
            <div class="min-w-0">
              <div class="text-xs font-bold text-slate-900 dark:text-white flex flex-wrap items-center gap-x-2">
                <button type="button" onclick="window.openStockModal('${escapeHtml(tx.ticker)}')" class="hover:text-slate-900 dark:hover:text-white underline decoration-dotted">${escapeHtml(tx.ticker || 'NEW')}</button>
                <span>&middot;</span>
                <span class="${actionCls}">${escapeHtml(tx.action)}</span>
                <span>&middot;</span>
                <span>${fmtNum(tx.shares)} share${Number(tx.shares) === 1 ? '' : 's'}</span>
              </div>
              <div class="text-[11px] fx-muted font-mono">${tx.dateUnknown ? 'No purchase date' : tx.date ? escapeHtml(fullDate(tx.date)) : 'Choose date'} &middot; ${escapeHtml(accountById(accountOf(tx)).name)} &middot; ${costUnknown(tx) ? `<span class="font-sans">${addCostHtml((tx.ticker || '').toUpperCase().trim())}</span>` : `${fmtPx(px)} each &middot; ${fmtUSD(val)} in all`}</div>
            </div>
            <div class="flex items-center gap-3 text-xs shrink-0">
              <span data-tx-status="${tx.id}" aria-live="polite">${txStatusPill(tx.id)}</span>
              <button type="button" onclick="window.toggleTxCollapse(${tx.id})" class="font-semibold text-slate-900 dark:text-white underline decoration-slate-300 dark:decoration-slate-600 underline-offset-4 hover:decoration-current">
                ${tx.collapsed ? 'Edit' : 'Close'}
              </button>
              <button type="button" onclick="window.removeTx(${tx.id})" title="Delete transaction" class="text-slate-400 hover:text-rose-500 font-bold text-sm">&times;</button>
            </div>
          </div>
          ${tx.collapsed ? '' : `
            <div class="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-slate-100 dark:border-slate-800 text-xs">
              <div>
                <label class="block text-[11px] fx-muted mb-1">Ticker</label>
                <input type="text" value="${escapeHtml(tx.ticker)}" data-tx-id="${tx.id}" data-f="ticker" aria-label="Ticker" autocomplete="off" spellcheck="false" class="fx-input font-ticker uppercase" />
              </div>
              <div>
                <label class="block text-[11px] fx-muted mb-1">Trade date</label>
                <input type="date" value="${tx.dateUnknown ? '' : escapeHtml(tx.date)}" max="${TODAY_STR}" data-tx-id="${tx.id}" data-f="date" aria-label="Trade date" class="fx-input font-mono" />
              </div>
              <div>
                <label class="block text-[11px] fx-muted mb-1">Action</label>
                <select data-tx-id="${tx.id}" data-f="action" aria-label="Action" class="fx-input">
                  <option value="Buy" ${tx.action === 'Buy' ? 'selected' : ''}>Buy</option>
                  <option value="Sell" ${tx.action === 'Sell' ? 'selected' : ''}>Sell</option>
                </select>
              </div>
              <div>
                <label class="block text-[11px] fx-muted mb-1">Shares</label>
                <input type="number" inputmode="decimal" min="0" step="any" value="${tx.shares}" data-tx-id="${tx.id}" data-f="shares" aria-label="Shares" class="fx-input font-mono" />
              </div>
              <div>
                <label class="block text-[11px] fx-muted mb-1">Price / share</label>
                <input type="number" inputmode="decimal" min="0" step="any" value="${costUnknown(tx) ? '' : tx.price}" placeholder="What you paid" data-tx-id="${tx.id}" data-f="price" aria-label="Price per share" class="fx-input font-mono" />
              </div>
              <div>
                <label class="block text-[11px] fx-muted mb-1">Account</label>
                <select aria-label="Account" data-tx-id="${tx.id}" data-f="account" class="fx-input">${accountOptions(accountOf(tx))}</select>
              </div>
              <p data-tx-err="${tx.id}" role="alert" class="hidden sm:col-span-3 fx-down font-medium"></p>
              <p class="sm:col-span-3 text-[11px] fx-muted">Changes save as you type. Enter applies, Esc undoes.</p>
            </div>
          `}
        </div>
      `;
    }).join('');

    html.push(`
      <div class="rounded-xl border border-slate-200/80 dark:border-slate-800 overflow-hidden bg-slate-50/60 dark:bg-folio-darkSurface/50">
        <button type="button" data-group="${escapeHtml(label)}" onclick="window.toggleBucket(this.dataset.group)" aria-expanded="${isOpen}" class="w-full px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-left hover:bg-slate-100/70 dark:hover:bg-slate-800/60 transition-colors">
          <span class="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <span class="fold-arrow${isOpen ? ' is-open' : ''}"></span>${escapeHtml(label)}
          </span>
          <span class="text-[11px] fx-muted">${[buys ? n(buys, 'buy') : '', sells ? n(sells, 'sell') : ''].filter(Boolean).join(', ')} in ${n(secCnt, 'stock')}${rangeStr ? ` &middot; ${rangeStr}` : ''}</span>
        </button>
        ${isOpen ? `<div class="p-3 space-y-2.5 border-t border-slate-200/70 dark:border-slate-800">${cardsHtml}</div>` : ''}
      </div>
    `);
  });

  if (!state.transactions.length) {
    if (!container.querySelector('.blank-note')) container.innerHTML = `<div class="blank-note">${blankHtml({ pic: 'look', title: 'No trades yet', text: 'Log one above, or bring them all in with a file from your broker.', label: 'Import a file', act: 'onclick="window.openImportModal()"' })}</div>`;
    return;
  }
  container.innerHTML = html.join('') || '<p class="py-10 text-center text-xs fx-muted">No trades match these filters.</p>';
}

// --- TAB 3: PORTFOLIO STRUCTURE + TARGET REBALANCER ---
function getLiveSectorWeights(pData) {
  const map = {};
  pData.selectedOpen.forEach(h => {
    map[h.sector] = (map[h.sector] || 0) + h.weight;
  });
  return map;
}

function getLiveHoldingWeights(pData) {
  const map = {};
  pData.selectedOpen.forEach(h => { map[h.ticker] = h.weight; });
  return map;
}

// Rebalance planner: targets are shares of (what you hold now + cash you add). Targets under 100% leave the
// rest as cash; over 100% can't be reached, so no orders are shown until they're fixed.
// A holding nobody typed a target for aims at the share it has today, so the plan never suggests a trade nobody asked for.
const targetOf = (h) => Number(state.targetWeights[h.ticker] ?? h.weight) || 0;
function planRebalance(open, newCash, noSell) {
  const pool = open.reduce((s, h) => s + h.marketValue, 0) + newCash;
  const sum = open.reduce((s, h) => s + targetOf(h), 0);
  const rows = open.map(h => {
    const pct = targetOf(h);
    const tgtVal = pool * pct / 100;
    return { h, pct, tgtVal, gap: tgtVal - h.marketValue, delta: tgtVal - h.marketValue };
  });
  let cashLeft = newCash;
  if (noSell) {
    // Buy only: spread the new cash over the holdings below target, in proportion to how far below they are.
    const short = rows.reduce((s, r) => s + Math.max(0, r.gap), 0);
    const scale = short > newCash ? newCash / short : 1;
    rows.forEach(r => { r.delta = Math.max(0, r.gap) * scale; });
    cashLeft = newCash - rows.reduce((s, r) => s + r.delta, 0);
  } else {
    cashLeft = newCash - rows.reduce((s, r) => s + r.delta, 0);
  }
  return { pool, sum, rows, cashLeft };
}

function renderRebalancer(pData) {
  const open = pData.selectedOpen;
  const tbody = document.getElementById('reb-table-body');
  const status = document.getElementById('reb-status'), footer = document.getElementById('reb-footer');
  if (!open.length) {
    tbody.innerHTML = `<tr><td colspan="6" class="py-6 text-center text-xs fx-muted">Add a holding first, or tick one under Holdings and sectors.</td></tr>`;
    status.innerHTML = footer.innerHTML = '';
    return;
  }
  const newCash = Math.max(0, parseFloat(document.getElementById('reb-cash-input').value) || 0);
  const noSell = document.getElementById('reb-no-sell').checked;
  const plan = planRebalance(open, newCash, noSell);
  const over = plan.sum > 100.5, under = plan.sum < 99.5, asked = newCash > 0 || open.some(h => state.targetWeights[h.ticker] !== undefined);
  const pill = (tone, text) => `<span class="px-2 py-0.5 rounded-full font-mono font-bold text-[11px] ${tone === 'ok' ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400' : 'bg-amber-500/15 text-amber-700 dark:text-amber-400'}">${text}</span>`;
  status.innerHTML = !asked ? '' : over
    ? `${pill('warn', `${plan.sum.toFixed(1)}%`)}<span class="text-amber-700 dark:text-amber-400">Your targets add up to ${plan.sum.toFixed(1)}%, ${(plan.sum - 100).toFixed(1)} points more than you have. Lower some, or</span>
       <button type="button" onclick="window.scaleRebalanceTargets()" class="px-2 py-0.5 rounded-lg font-semibold bg-amber-500/15 text-amber-800 dark:text-amber-300 hover:bg-amber-500/25">Scale all to 100%</button>`
    : under
      ? `${pill('ok', `${plan.sum.toFixed(1)}%`)}<span class="text-slate-500 dark:text-slate-400">Targets add up to ${plan.sum.toFixed(1)}%. The other ${(100 - plan.sum).toFixed(1)}% (${fmtUSD(plan.pool * (100 - plan.sum) / 100)}) stays as cash.</span>`
      : `${pill('ok', '100%')}<span class="text-slate-500 dark:text-slate-400">Targets add up to 100% of ${fmtUSD(plan.pool)}${newCash > 0 ? ` (holdings plus ${fmtUSD(newCash)} you're adding)` : ''}.</span>`;

  tbody.innerHTML = plan.rows.map(({ h, pct, tgtVal, gap, delta }) => {
    const shares = h.price > 0 ? Math.abs(delta) / h.price : 0;
    const order = (action) => `<button type="button" onclick="window.applyRebalanceOrder('${escapeHtml(h.ticker)}', '${action}', ${shares.toFixed(4)}, ${h.price})" title="Log this ${action.toLowerCase()} at today's price (${fmtPx(h.price)})" class="btn btn-sm ${action === 'Buy' ? 'fx-up' : 'fx-down'}">${action} ${fmtNum(shares)} sh</button>`;
    const actionHtml = over ? '<span class="fx-muted">—</span>'
      : delta >= 25 ? order('Buy')
      : delta <= -25 ? order('Sell')
      : noSell && gap <= -25 ? '<span class="fx-muted" title="Above target, but Don\'t sell is on">Hold</span>'
      : noSell && gap >= 25 ? '<span class="fx-muted">Add cash to buy</span>'
      : '<span class="fx-muted">On target</span>';
    return `
      <tr class="hover:bg-slate-50/70 dark:hover:bg-slate-800/35">
        <td class="pl-a py-2.5 px-4 font-bold text-slate-900 dark:text-white"><span class="max-sm:text-sm">${escapeHtml(h.ticker)}</span><div class="sm:hidden text-[11px] font-normal fx-muted">Now ${h.weight.toFixed(1)}% · ${fmtUSD(h.marketValue)}</div></td>
        <td class="pl-gone py-2.5 px-4 font-mono">${h.weight.toFixed(1)}% <span class="fx-muted">· ${fmtUSD(h.marketValue)}</span></td>
        <td class="pl-b py-2.5 px-4"><span class="sm:hidden mr-2 text-[11px] fx-muted">Target %</span>
          <input type="number" min="0" max="100" step="0.5" value="${pct.toFixed(1)}" aria-label="Target percent for ${escapeHtml(h.ticker)}" onchange="window.updateRebalanceTarget('${escapeHtml(h.ticker)}', this.value)" class="fx-input !min-h-[1.75rem] !py-0.5 w-20 font-mono" />
        </td>
        <td class="${over ? 'pl-gone' : 'pl-f'} py-2.5 px-4 font-mono max-sm:!mt-2.5" data-l="Target">${over ? '—' : fmtUSD(tgtVal)}</td>
        <td class="${over ? 'pl-gone' : 'pl-f'} py-2.5 px-4 max-sm:!mt-2.5 font-mono font-semibold ${over || Math.abs(delta) < 0.005 ? 'text-slate-400' : delta > 0 ? 'fx-up' : 'fx-down'}">${over || Math.abs(delta) < 0.005 ? '—' : `${delta > 0 ? '+' : ''}${fmtUSD(delta)}`}</td>
        <td class="${over ? 'pl-gone' : 'max-sm:ml-auto max-sm:!mt-1.5'} py-2.5 px-4 font-mono">${actionHtml}</td>
      </tr>
    `;
  }).join('');

  if (over || !asked) { footer.innerHTML = ''; return; }
  const buys = plan.rows.reduce((s, r) => s + (r.delta >= 25 ? r.delta : 0), 0);
  const sells = plan.rows.reduce((s, r) => s + (r.delta <= -25 ? -r.delta : 0), 0);
  const lines = [`<span class="font-semibold text-slate-700 dark:text-slate-200">Buy ${fmtUSD(buys)} · Sell ${fmtUSD(sells)}${noSell || newCash > 0 ? ` · Cash left ${fmtUSD(Math.max(0, plan.cashLeft))}` : ''}</span>`];
  if (noSell && newCash <= 0) lines.push('Add cash above to see buys. With "Don\'t sell" on, holdings above target are left as they are.');
  else if (noSell) lines.push('Only buys: the cash goes to holdings below target, the furthest below getting the most.');
  if (sells > 0) lines.push('Selling in a taxable account can mean capital gains tax. Tick "Don\'t sell" to move toward your targets with new cash only.');
  lines.push('Share counts include fractions; round down if your broker only trades whole shares. Orders use today\'s prices.');
  footer.innerHTML = lines.map(l => `<p>${l}</p>`).join('');
}

function renderStructure(pData) {
  const isHoldingsView = state.structViewMode === 'holdings';
  const liveMap = isHoldingsView ? getLiveHoldingWeights(pData) : getLiveSectorWeights(pData);
  const snapshots = isHoldingsView
    ? QUARTER_LABELS.map((_, i) => i === 8 ? liveMap : weightsOn(QUARTER_END_DATES[i], false))
    : QUARTER_LABELS.map((_, i) => i === 8 ? liveMap : weightsOn(QUARTER_END_DATES[i], true));
  const currSnap = snapshots[state.selectedQuarterIdx] || liveMap;
  const prevSnap = snapshots[Math.max(0, state.selectedQuarterIdx - 1)] || {};

  const holdingColors = ['#10b981', '#38bdf8', '#8b5cf6', '#f59e0b', '#ec4899', '#14b8a6', '#6366f1', '#f97316'];
  const colorForKey = (k, idx) => isHoldingsView
    ? holdingColors[idx % holdingColors.length]
    : (SECTOR_COLORS[k] || '#64748b');

  // One color per key, stable across the list and every bar.
  const keys = [...new Set([...Object.keys(liveMap), ...snapshots.flatMap(o => Object.keys(o))])]
    .sort((m, n) => (liveMap[n] || 0) - (liveMap[m] || 0));
  const keyIdx = new Map(keys.map((k, i) => [k, i]));
  const colorOf = (k) => colorForKey(k, keyIdx.get(k) ?? 0);

  const entries = Object.entries(currSnap).sort((a, b) => b[1] - a[1]);
  document.getElementById('struct-sector-list').innerHTML = entries
    .map(([sec, w]) => allocationRowHtml(sec, w, w - (prevSnap[sec] || 0), colorOf(sec))).join('');

  // Totals grid
  const sortedOpen = [...pData.selectedOpen].sort((a, b) => b.weight - a.weight);
  const largestH = sortedOpen[0];
  const top5W = sortedOpen.slice(0, 5).reduce((s, h) => s + h.weight, 0);
  const secEntries = Object.entries(getLiveSectorWeights(pData)).sort((a, b) => b[1] - a[1]);
  const largestSec = secEntries.find(([s]) => !NOT_A_BUSINESS.has(s)) || secEntries[0];   // a fund isn't a sector

  const put = (id, pct, of) => { document.getElementById(id).textContent = pct === undefined ? '—' : `${pct.toFixed(1)}%`; document.getElementById(`${id}-of`).textContent = of || ''; };
  put('struct-largest-h', largestH?.weight, largestH?.ticker);
  put('struct-top5', largestH ? top5W : undefined, largestH && `Of ${sortedOpen.length === 1 ? '1 holding' : `${sortedOpen.length} holdings`}`);
  put('struct-largest-sec', largestSec?.[1], largestSec?.[0]);

  drawStackedAllocation(document.getElementById('chart-sector-stacked'), {
    labels: QUARTER_LABELS,
    snapshots,
    keys,
    colorFor: colorOf,
    selectedIdx: state.selectedQuarterIdx,
    onSelect: (i) => window.selectStructureQuarter(i)
  });

  renderSnapshotTable(pData);
  renderRebalancer(pData);
}

// Which holdings count, and their sectors (shared by Diversification and Performance)
window.showIncluded = () => { const card = document.getElementById('holdings-snapshot-card'); card.open = true; card.scrollIntoView({ behavior: 'smooth', block: 'start' }); };
function renderSnapshotTable(pData) {
  const card = document.getElementById('holdings-snapshot-card');
  const slot = document.getElementById(state.activeTab === 'performance' ? 'snap-slot-performance' : 'snap-slot-structure');
  if (card && slot && card.parentNode !== slot) slot.appendChild(card);
  const total = pData.openHoldings.length, on = pData.openHoldings.filter(h => state.selectedTickers.has(h.ticker)).length;
  document.getElementById('snap-count').textContent = !total ? '' : on < total ? `${on} of ${total} included` : total === 1 ? 'Included' : `All ${total} included`;
  if (on < total && !card.dataset.told) { card.open = true; card.dataset.told = '1'; }   // why the numbers differ from what they own: once, then it's theirs to fold
  const chip = document.getElementById('perf-incl-chip');
  if (chip) { chip.classList.toggle('hidden', on >= total); chip.textContent = `Showing ${on} of ${total} holdings`; }
  const q = state.searchStructure.toLowerCase().trim();
  document.getElementById('btn-struct-select-all').classList.toggle('hidden', pData.allHoldings.every(h => state.selectedTickers.has(h.ticker)));
  document.getElementById('struct-search').classList.toggle('hidden', total <= 8 && !q);   // a short list needs no filter
  const rows = pData.openHoldings.filter(h =>
    !q || h.ticker.toLowerCase().includes(q) || h.name.toLowerCase().includes(q) || h.sector.toLowerCase().includes(q)
  );

  document.getElementById('struct-table-body').innerHTML = rows.map(h => {
    const checked = state.selectedTickers.has(h.ticker);
    const color = SECTOR_COLORS[h.sector] || '#64748b';
    // A sector named outside our list keeps its own name here, so the menu never shows one nobody picked.
    const opts = (SECTOR_LIST.includes(h.sector) ? SECTOR_LIST : [h.sector, ...SECTOR_LIST]).map(s => `<option value="${escapeHtml(s)}" ${s === h.sector ? 'selected' : ''}>${escapeHtml(s)}</option>`).join('');
    return `
      <tr class="hover:bg-slate-50/70 dark:hover:bg-slate-800/35 ${checked ? '' : 'opacity-50'}">
        <td class="pl-a py-3 px-4">
          <div class="flex items-start gap-2.5">
            <input type="checkbox" ${checked ? 'checked' : ''} aria-label="Include ${escapeHtml(h.ticker)}" onchange="window.toggleSelectTicker('${escapeHtml(h.ticker)}')" class="mt-1" />
            <div class="space-y-1 min-w-0">
              <div class="flex items-center gap-2">
                <span class="flex-none w-2 h-2 rounded-full" style="background:${color}"></span>
                <button type="button" onclick="window.openStockModal('${escapeHtml(h.ticker)}')" class="font-bold text-slate-900 dark:text-white hover:text-slate-900 dark:hover:text-white">${escapeHtml(h.ticker)}</button>
                <span class="text-[11px] fx-muted max-sm:truncate">${escapeHtml(h.name)}</span>
              </div>
              <select aria-label="Sector for ${escapeHtml(h.ticker)}" onchange="window.updateCustomSector('${escapeHtml(h.ticker)}', this.value)" class="fx-input !min-h-[1.75rem] !py-0.5 text-[11px] w-auto max-w-full">
                ${opts}
              </select>
            </div>
          </div>
        </td>
        <td class="pl-f py-3 px-4 font-mono" data-l="Shares">${fmtNum(h.shares)}</td>
        <td class="pl-b py-3 px-4 font-mono">
          <div class="font-semibold text-slate-900 dark:text-white">${fmtUSD(h.marketValue)}</div>
          <div class="text-[11px] fx-muted">${h.weight.toFixed(1)}% of total</div>
        </td>
        <td class="pl-f py-3 px-4 font-mono font-semibold ${h.noCost ? '' : h.totalPnL >= 0 ? 'fx-up' : 'fx-down'}">
          ${h.noCost ? `<span class="font-sans">${addCostHtml(h.ticker)}</span>` : `${h.totalPnL >= 0 ? '+' : ''}${fmtUSD(h.totalPnL)}<span class="sm:hidden"> (${fmtPct(h.returnOnBuys, true)})</span>`}
        </td>
        <td class="pl-gone py-3 px-4 font-mono font-semibold ${h.noCost ? 'fx-muted' : h.returnOnBuys >= 0 ? 'fx-up' : 'fx-down'}">
          ${h.noCost ? '—' : fmtPct(h.returnOnBuys, true)}
        </td>
        <td class="pl-f py-3 px-4 font-mono" data-l="Average buy">${h.noCost ? '—' : fmtPx(h.avgBuy)}</td>
        <td class="${h.avgSell ? 'pl-f' : 'pl-gone'} py-3 px-4 font-mono" data-l="Average sale">${h.avgSell ? fmtPx(h.avgSell) : '—'}</td>
      </tr>
    `;
  }).join('');
}

// --- TAB 4: PERFORMANCE HISTORY + RETURN ATTRIBUTION ---
function renderAttribution(pData) {
  // Dividends and sold stocks count too, so the rows add up to "Total gain or loss" on Holdings.
  const totalBuy = Math.max(1, pData.totalBuyCapital), paid = new Map(), withDivs = state.settings.includeDividends;
  if (withDivs) pData.dividendEvents.forEach(d => paid.set(d.ticker, (paid.get(d.ticker) || 0) + d.amount));
  const items = pData.allHoldings.filter(h => state.selectedTickers.has(h.ticker) && (!h.noCost || paid.get(h.ticker) > 0))
    .map(h => { const pnl = h.totalPnL + (paid.get(h.ticker) || 0); return { ticker: h.ticker, sector: h.shares > 0 ? h.sector : 'Sold', pnl, contribPP: (pnl / totalBuy) * 100 }; })
    .sort((a, b) => b.contribPP - a.contribPP);

  document.getElementById('perf-attr-sub').textContent = `What each stock made or lost, ${withDivs ? 'dividends included' : 'without dividends'}, and how many points that is of everything you paid.`;
  document.getElementById('perf-attr-total').textContent = pData.totalBuyCapital > 0 ? `${fmtPct(pData.totalReturnPct, true)} on what you paid` : '';
  const maxAbs = Math.max(1, ...items.map(i => Math.abs(i.contribPP)));

  const attr = document.getElementById('perf-attribution-list'), attrAll = attr.dataset.all === '1', attrMore = document.getElementById('perf-attr-more');
  attrMore.classList.toggle('hidden', items.length <= 6); attrMore.textContent = attrAll ? 'Show fewer' : `Show all ${items.length} stocks`;
  attrMore.onclick = () => { attr.dataset.all = attrAll ? '' : '1'; updateAll(); };
  attr.innerHTML = (attrAll ? items : items.slice(0, 6)).map(item => {
    const pos = item.contribPP >= 0;
    const barW = Math.max(4, Math.round((Math.abs(item.contribPP) / maxAbs) * 100));
    return `
      <div onclick="window.openStockModal('${escapeHtml(item.ticker)}')" class="cursor-pointer rounded-xl p-3 bg-slate-50/90 dark:bg-folio-darkSurface border border-slate-200/70 dark:border-slate-800 hover:border-slate-400 dark:hover:border-slate-500 flex flex-col gap-2 transition-colors">
        <div class="flex items-center justify-between gap-2 text-xs">
          <div class="flex items-center gap-2 min-w-0">
            <span class="font-bold text-slate-900 dark:text-white">${escapeHtml(item.ticker)}</span>
            <span class="text-[11px] fx-muted truncate">${escapeHtml(item.sector)}</span>
          </div>
          <div class="flex items-center gap-2.5 shrink-0 font-mono">
            <span class="text-[11px] text-slate-500 dark:text-slate-400">${pos ? '+' : ''}${fmtUSD(item.pnl)}</span>
            <span class="px-1.5 py-0.5 rounded text-[11px] font-bold ${pos ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400' : 'bg-rose-500/15 text-rose-700 dark:text-rose-400'}">
              ${pos ? '+' : ''}${item.contribPP.toFixed(2)} pts
            </span>
          </div>
        </div>
        <div class="w-full h-1.5 rounded-full bg-slate-200/80 dark:bg-slate-800 overflow-hidden">
          <div class="h-full rounded-full ${pos ? 'bg-gradient-to-r from-emerald-600 to-emerald-400' : 'bg-gradient-to-r from-rose-600 to-rose-400'}" style="width:${barW}%"></div>
        </div>
      </div>
    `;
  }).join('');

}

// Risk-adjusted statistics from an index series ({date, portIdx, spIdx}), one point a trading day or, with perYear 52, a week.
// Ratios are scaled to a year by that number; rfPct is the yearly risk-free rate in %.
function computeRiskMetrics(series, rfPct, perYear = 252) {
  const n = series.length - 1;
  if (n < 15) return null;
  const P = [], B = [];
  for (let i = 1; i <= n; i++) {
    P.push(series[i].portIdx / series[i - 1].portIdx - 1);
    B.push(series[i].spIdx / series[i - 1].spIdx - 1);
  }
  const D = perYear, rfD = (Number(rfPct) || 0) / 100 / D;
  const mean = (a) => a.reduce((s, v) => s + v, 0) / a.length;
  const sd = (a) => { const m = mean(a); return Math.sqrt(a.reduce((s, v) => s + (v - m) ** 2, 0) / Math.max(1, a.length - 1)); };
  const cov = (a, b) => { const ma = mean(a), mb = mean(b); return a.reduce((s, v, i) => s + (v - ma) * (b[i] - mb), 0) / Math.max(1, a.length - 1); };
  const ratio = (num, den) => (den > 1e-12 ? num / den : null);
  const ddAt = {};
  const maxDrawdown = (key) => {
    let peak = series[0][key], peakAt = series[0].date, worst = 0;
    series.forEach(d => {
      if (d[key] > peak) { peak = d[key]; peakAt = d.date; }
      const dd = d[key] / peak - 1;
      if (dd < worst) { worst = dd; ddAt[key] = { from: peakAt, to: d.date }; }
    });
    return worst;
  };
  const years = (series[n].date - series[0].date) / (365.25 * 86400000);
  const cagr = (key) => {
    const g = series[n][key] / series[0][key];
    return years > 0 && g > 0 ? Math.pow(g, 1 / years) - 1 : null;
  };
  const side = (R, key) => {
    const ex = R.map(r => r - rfD);
    const downDev = Math.sqrt(ex.reduce((s, v) => s + Math.min(0, v) ** 2, 0) / ex.length);
    const vol = sd(R) * Math.sqrt(D);
    const mdd = maxDrawdown(key);
    const growth = cagr(key);
    return {
      parts: { meanDaily: mean(R), sdDaily: sd(R), annEx: mean(ex) * D, downDevDaily: downDev, downDevAnn: downDev * Math.sqrt(D), ddAt: ddAt[key] || null },
      vol,
      sharpe: ratio(mean(ex) * D, vol),
      sortino: ratio(mean(ex) * D, downDev * Math.sqrt(D)),
      maxDD: mdd,
      cagr: growth,
      calmar: growth != null && years >= 0.5 ? ratio(growth, Math.abs(mdd)) : null
    };
  };
  const varB = cov(B, B);
  const beta = ratio(cov(P, B), varB);
  const corr = ratio(cov(P, B), sd(P) * sd(B));
  const active = P.map((r, i) => r - B[i]);
  const te = sd(active) * Math.sqrt(D);
  const capture = (pick) => {
    const idx = B.map((b, i) => (pick(b) ? i : -1)).filter(i => i >= 0);
    if (idx.length < 5) return null;
    return ratio(mean(idx.map(i => P[i])), Math.abs(mean(idx.map(i => B[i]))));
  };
  const upIdx = B.map((b, i) => (b > 0 ? i : -1)).filter(i => i >= 0), dnIdx = B.map((b, i) => (b < 0 ? i : -1)).filter(i => i >= 0);
  return {
    parts: { rfD, covPB: cov(P, B), varB, sdP: sd(P), sdB: sd(B), meanP: mean(P), meanB: mean(B), meanActive: mean(active),
      upDaysB: upIdx.length, dnDaysB: dnIdx.length,
      upP: upIdx.length ? mean(upIdx.map(i => P[i])) : null, upB: upIdx.length ? mean(upIdx.map(i => B[i])) : null,
      dnP: dnIdx.length ? mean(dnIdx.map(i => P[i])) : null, dnB: dnIdx.length ? mean(dnIdx.map(i => B[i])) : null },
    days: n,
    years,
    port: side(P, 'portIdx'),
    bench: side(B, 'spIdx'),
    beta,
    corr,
    alpha: beta == null ? null : (mean(P) - rfD - beta * (mean(B) - rfD)) * D,
    trackingError: te,
    infoRatio: ratio(mean(active) * D, te),
    upCapture: capture(b => b > 0),
    downCapture: (() => { const c = capture(b => b < 0); return c == null ? null : -c; })(),
    upDays: P.filter(r => r > 0).length / n
  };
}

// The scorecard's eight tiles, the most telling four first: how good, how bumpy, how bad it got, and what the picks added. Also on a
// member's public page (memberRiskHtml), so the words fit anyone's portfolio. step: what one return covers, 'day' or 'week'.
function riskTiles(m, bmName, step = 'day') {
  const num = (v, d = 2, sign = false) => { if (v == null || !Number.isFinite(v)) return '—'; const t = Math.abs(v).toFixed(d); return `${!Number(t) ? '' : v < 0 ? '−' : sign ? '+' : ''}${t}`; };   // never "-0.00"
  const pct = (v, d = 1, sign = false) => { const t = num(v * 100, d, sign); return v == null || t === '—' ? '—' : `${t}%`; };
  const grade = (v, [excellent, good, fair]) => v == null ? ['none', 'n/a']
    : v >= excellent ? ['great', 'Excellent'] : v >= good ? ['good', 'Good'] : v >= fair ? ['fair', 'Fair'] : ['weak', 'Low'];
  const vsBench = (better, yes, no) => better == null ? ['none', 'n/a'] : better ? ['good', `${yes} ${bmName}`] : ['fair', `${no} ${bmName}`];
  const { port: P, bench: B } = m;
  return [
    { label: 'Sharpe ratio', value: num(P.sharpe), chip: grade(P.sharpe, [2, 1, 0.5]),
      sub: `${bmName}: ${num(B.sharpe)}`,
      help: 'Extra return over cash for each unit of ups and downs. Above 1 is good; above 2 is excellent.' },
    { label: 'Volatility', value: pct(P.vol), chip: vsBench(P.vol <= B.vol, 'Smoother than', 'Bumpier than'),
      sub: `${bmName}: ${pct(B.vol)}`,
      help: 'How much the value typically swings in a year. Lower means a smoother ride.' },
    { label: 'Max drawdown', value: pct(P.maxDD), chip: vsBench(P.maxDD >= B.maxDD, 'Fell less than', 'Fell more than'),
      sub: `${bmName}: ${pct(B.maxDD)}${P.calmar != null ? ` · Calmar ${num(P.calmar)}` : ''}`,
      help: 'The biggest fall from a high point to a later low. Calmar is yearly return divided by this drop.' },
    { label: 'Alpha (per year)', value: pct(m.alpha, 1, true), chip: m.alpha == null ? ['none', 'n/a'] : m.alpha > 0.005 ? ['good', 'Adds value'] : m.alpha < -0.005 ? ['weak', 'Lags'] : ['none', 'Neutral'],
      sub: `After adjusting for beta, vs ${bmName}`,
      help: 'Return beyond what moving with the market (beta) would explain. Positive means the picks added value.' },
    { label: 'Sortino ratio', value: num(P.sortino), chip: grade(P.sortino, [3, 1.5, 0.75]),
      sub: `${bmName}: ${num(B.sortino)}`,
      help: 'Like Sharpe, but only counts the drops, so upside swings are not penalized.' },
    { label: 'Beta', value: num(m.beta), chip: m.beta == null ? ['none', 'n/a'] : m.beta > 1.15 ? ['fair', 'More swing'] : m.beta < 0.85 ? ['good', 'Less swing'] : ['none', 'Market-like'],
      sub: `Correlation ${num(m.corr)} · R² ${num(m.corr == null ? null : m.corr * m.corr)}`,
      help: `How much this portfolio moves when ${bmName} moves 1%. Correlation shows how closely it follows (1 = in lockstep).` },
    { label: 'Information ratio', value: num(m.infoRatio), chip: grade(m.infoRatio, [1, 0.5, 0]),
      sub: `Tracking error ${pct(m.trackingError)}`,
      help: `How steadily this portfolio beats ${bmName}. Tracking error is how far its path strays from it each year.` },
    { label: 'Up / down capture', value: `${pct(m.upCapture, 0)} / ${pct(m.downCapture, 0)}`,
      chip: m.upCapture == null || m.downCapture == null ? ['none', 'n/a'] : m.upCapture > m.downCapture ? ['good', 'Favorable'] : ['fair', 'Unfavorable'],
      sub: `Up in ${Math.round(m.upDays * 100)}% of ${step}s`,
      help: `Share of ${bmName}'s gains kept in its up ${step}s, and of its losses taken in its down ${step}s. Up above down is what you want.` }
  ];
}
const RISK_TONES = {
  great: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
  good: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300',
  fair: 'bg-amber-500/15 text-amber-700 dark:text-amber-300',
  weak: 'bg-rose-500/15 text-rose-700 dark:text-rose-300',
  none: 'bg-slate-500/10 text-slate-600 dark:text-slate-300'
};
const riskTileHtml = (t) => `
    <div class="rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/60 dark:bg-folio-darkSurface/60 p-3.5 flex flex-col gap-1.5">
      <div class="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
        <span class="text-[11px] font-medium fx-muted">${t.label}</span>
        <span class="px-1.5 py-0.5 rounded text-[11px] font-semibold whitespace-nowrap ${RISK_TONES[t.chip[0]]}">${escapeHtml(t.chip[1])}</span>
      </div>
      <div class="text-xl font-bold font-mono tracking-tight text-slate-900 dark:text-white">${t.value}</div>
      <div class="text-[11px] font-mono fx-muted">${escapeHtml(t.sub)}</div>
      <p class="text-[11px] leading-snug text-slate-600 dark:text-slate-400">${escapeHtml(t.help)}</p>
    </div>`;

function renderRiskScorecard(series, bmName) {
  const grid = document.getElementById('rk-grid');
  const note = document.getElementById('rk-note');
  const m = series ? computeRiskMetrics(series, state.settings.rfRate) : null;
  document.getElementById('rk-period').textContent = m ? `${m.days} trading days · risk-free ${Number(state.settings.rfRate).toFixed(2)}%` : '';
  if (!m) {
    document.getElementById('rk-more').classList.add('hidden');
    grid.innerHTML = '<div class="sm:col-span-2 xl:col-span-4 rounded-xl border border-dashed border-slate-200 dark:border-slate-700 p-6 text-center text-xs fx-muted">The scorecard needs about three weeks of daily price history. Pick a longer range above, or add purchase dates on the Transactions page.</div>';
    note.textContent = '';
    return;
  }
  const tiles = riskTiles(m, bmName), all = grid.dataset.all === '1';
  const more = document.getElementById('rk-more'); more.classList.remove('hidden'); more.setAttribute('aria-expanded', String(all));
  more.textContent = all ? 'Show fewer' : `Show all ${tiles.length} measures`; more.onclick = () => { grid.dataset.all = all ? '' : '1'; renderRiskScorecard(series, bmName); };
  grid.innerHTML = tiles.slice(0, all ? 8 : 4).map(riskTileHtml).join('');
  note.textContent = m.years < 1
    ? `Based on less than a year of history, so these numbers can swing a lot. They're most reliable over 1 to 3 years or more.`
    : 'Daily time-weighted returns, annualized over 252 trading days. Ratings are rough guides, not advice.';
  renderRiskHow(series, m, bmName);
}

// "How these are calculated": every formula with this period's numbers plugged in, the same formula as a
// spreadsheet formula, and a CSV of the daily returns so anyone can check the math.
let riskHowSeries = null;
function renderRiskHow(series, m, bmName) {
  const box = document.getElementById('rk-how');
  if (!box) return;
  box.classList.toggle('hidden', !m);
  if (!m) { riskHowSeries = null; return; }
  riskHowSeries = { series, bmName };
  const rf = Number(state.settings.rfRate) || 0;
  const P = m.port, B = m.bench, X = m.parts;
  const last = m.days + 2;                       // CSV rows: header in 1, first day in 2, returns from row 3
  const rng = (col) => `${col}3:${col}${last}`;
  const pc = (v, d = 2) => (v == null || !Number.isFinite(v) ? '—' : `${(v * 100).toFixed(d)}%`);
  const nm = (v, d = 2) => (v == null || !Number.isFinite(v) ? '—' : v.toFixed(d));
  const day = (dt) => dt ? new Date(dt).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' }) : '—';
  const bn = escapeHtml(bmName);
  const row = (who, text) => `<div class="flex gap-2"><span class="w-24 shrink-0 font-semibold text-slate-700 dark:text-slate-200">${who}</span><span class="font-mono break-words">${text}</span></div>`;
  const block = (title, what, formula, lines, sheet) => `
    <div class="rounded-lg border border-slate-200/80 dark:border-slate-800 bg-white/70 dark:bg-folio-darkCard/60 p-3 space-y-1.5">
      <div class="font-semibold text-slate-900 dark:text-white">${title}</div>
      <p class="leading-snug">${what}</p>
      <div class="font-mono text-slate-800 dark:text-slate-100 bg-slate-100/80 dark:bg-slate-800/60 rounded px-2 py-1">${formula}</div>
      ${lines.join('')}
      ${sheet ? `<div class="pt-1 text-[11px] fx-muted">Spreadsheet: <code class="font-mono select-all break-all text-slate-700 dark:text-slate-300">${escapeHtml(sheet)}</code></div>` : ''}
    </div>`;
  const ddLine = (s) => s.parts.ddAt ? `${pc(s.maxDD)} (high on ${day(s.parts.ddAt.from)}, low on ${day(s.parts.ddAt.to)})` : pc(s.maxDD);
  const cap = (p, b) => p == null || b == null || !b ? '—' : `${pc(p, 3)} ÷ ${pc(b, 3)} = ${Math.round(p / b * 100)}%`;
  const blocks = [
    block('1. Daily returns (the starting point)',
      `Everything below starts from each trading day's percentage change. Yours is time-weighted: money you add or take out doesn't count as a gain or loss, only how your holdings moved. ${bn} uses its daily closing prices.`,
      'daily return = value today ÷ value yesterday − 1',
      [row('Period', `${day(series[0].date)} to ${day(series[series.length - 1].date)} · ${m.days} trading days`),
       row('Risk-free', `${rf.toFixed(2)}% a year = ${pc(X.rfD, 4)} a day (÷ 252 trading days). Change it in Settings.`)],
      'D3: =B3/B2-1   (copy down; same for E with column C)'),
    block('2. Volatility',
      'How much the daily returns spread out, scaled up to a year. Uses the sample standard deviation.',
      'volatility = standard deviation of daily returns × √252',
      [row('You', `${pc(X.sdP, 3)} × ${Math.sqrt(252).toFixed(2)} = ${pc(P.vol)}`), row(bn, `${pc(X.sdB, 3)} × ${Math.sqrt(252).toFixed(2)} = ${pc(B.vol)}`)],
      `=STDEV.S(${rng('D')})*SQRT(252)`),
    block('3. Sharpe ratio',
      'Return above cash for each unit of volatility. "Excess" means the daily return minus the daily risk-free rate.',
      'Sharpe = (average daily excess return × 252) ÷ volatility',
      [row('You', `${pc(P.parts.annEx)} ÷ ${pc(P.vol)} = ${nm(P.sharpe)}`), row(bn, `${pc(B.parts.annEx)} ÷ ${pc(B.vol)} = ${nm(B.sharpe)}`)],
      `=(AVERAGE(${rng('D')})-H1/252)*252/(STDEV.S(${rng('D')})*SQRT(252))   with the yearly risk-free rate in H1, e.g. ${(rf / 100).toFixed(4)}`),
    block('4. Sortino ratio',
      'Like Sharpe, but the bottom only counts days that fell short of the risk-free rate (downside deviation), so big up days are not penalized.',
      'downside deviation = √( average of (min(0, excess return))² ) × √252<br>Sortino = (average daily excess return × 252) ÷ downside deviation',
      [row('You', `${pc(P.parts.annEx)} ÷ ${pc(P.parts.downDevAnn)} = ${nm(P.sortino)}`), row(bn, `${pc(B.parts.annEx)} ÷ ${pc(B.parts.downDevAnn)} = ${nm(B.sortino)}`)],
      `=(AVERAGE(${rng('D')})-H1/252)*252/(SQRT(SUMPRODUCT((${rng('D')}-H1/252<0)*(${rng('D')}-H1/252)^2)/COUNT(${rng('D')}))*SQRT(252))`),
    block('5. Max drawdown and Calmar',
      'Track the highest value so far; each day, how far below that high are you? The worst of those is the max drawdown. Calmar is the yearly growth rate (CAGR) divided by that drop, shown for periods of 6 months or more.',
      'drawdown = value ÷ highest value so far − 1 · CAGR = (end ÷ start)^(1 ÷ years) − 1 · Calmar = CAGR ÷ |max drawdown|',
      [row('You', `${ddLine(P)}${P.calmar != null ? ` · Calmar ${pc(P.cagr)} ÷ ${pc(Math.abs(P.maxDD))} = ${nm(P.calmar)}` : ''}`),
       row(bn, `${ddLine(B)}${B.calmar != null ? ` · Calmar ${pc(B.cagr)} ÷ ${pc(Math.abs(B.maxDD))} = ${nm(B.calmar)}` : ''}`)],
      `I2: =B2, I3: =MAX(I2,B3) (running high, copy down) · J2: =B2/I2-1 (copy down) · max drawdown: =MIN(J2:J${last})`),
    block('6. Beta and correlation',
      `Beta is how much you move when ${bn} moves 1%: the covariance of your returns with its returns, divided by its variance. Correlation (−1 to 1) shows how closely you follow it; R² is correlation squared.`,
      `beta = covariance(you, ${bn}) ÷ variance(${bn}) · correlation = covariance ÷ (your SD × its SD)`,
      [row('Beta', `${X.covPB.toExponential(3)} ÷ ${X.varB.toExponential(3)} = ${nm(m.beta)}`),
       row('Correlation', `${X.covPB.toExponential(3)} ÷ (${pc(X.sdP, 3)} × ${pc(X.sdB, 3)}) = ${nm(m.corr)} · R² ${nm(m.corr == null ? null : m.corr ** 2)}`)],
      `=COVARIANCE.S(${rng('D')},${rng('E')})/VAR.S(${rng('E')})   ·   =CORREL(${rng('D')},${rng('E')})`),
    block('7. Alpha (per year)',
      'Your average excess return minus what beta alone predicts from the market\'s excess return, scaled to a year (Jensen\'s alpha).',
      `alpha = (your avg excess − beta × ${bn} avg excess) × 252`,
      [row('You', `(${pc(X.meanP - X.rfD, 4)} − ${nm(m.beta)} × ${pc(X.meanB - X.rfD, 4)}) × 252 = ${pc(m.alpha)}`)],
      `=(AVERAGE(${rng('D')})-H1/252-BETA*(AVERAGE(${rng('E')})-H1/252))*252   (BETA = the cell with beta)`),
    block('8. Tracking error and information ratio',
      `Each day's difference between your return and ${bn}'s. Tracking error is how much that difference varies in a year; the information ratio is the average difference per year divided by it.`,
      'tracking error = SD(you − benchmark) × √252 · information ratio = average(you − benchmark) × 252 ÷ tracking error',
      [row('You', `${pc(X.meanActive * 252)} ÷ ${pc(m.trackingError)} = ${nm(m.infoRatio)}`)],
      `=STDEV.S(${rng('F')})*SQRT(252)   ·   =AVERAGE(${rng('F')})*252/(STDEV.S(${rng('F')})*SQRT(252))`),
    block('9. Up and down capture',
      `On days ${bn} rose, your average return divided by its average return; the same for the days it fell. Needs at least 5 of each. "Up on X% of days" counts the days your own return was positive.`,
      `up capture = your avg on ${bn}'s up days ÷ its avg on those days · down capture likewise for its down days`,
      [row('Up', `${X.upDaysB} days: ${cap(X.upP, X.upB)}`), row('Down', `${X.dnDaysB} days: ${cap(X.dnP, X.dnB)}`)],
      `=AVERAGEIF(${rng('E')},">0",${rng('D')})/AVERAGEIF(${rng('E')},">0",${rng('E')})   (use "<0" for down capture)`)
  ];
  document.getElementById('rk-how-body').innerHTML = `
    <div class="flex flex-wrap items-center justify-between gap-2">
      <p class="max-w-3xl">These use the same range and benchmark as the scorecard. Download the daily data to check any number: columns A–F are the date, your value and ${bn}'s value (both start at 100), your daily return, its daily return, and the difference. The spreadsheet formulas below point at those columns.</p>
      <button id="rk-how-csv" type="button" class="btn btn-sm">Download daily returns (CSV)</button>
    </div>
    <div class="grid grid-cols-1 xl:grid-cols-2 gap-2.5">${blocks.join('')}</div>`;
  document.getElementById('rk-how-csv').onclick = downloadRiskCsv;
}
function downloadRiskCsv() {
  if (!riskHowSeries) return;
  const { series, bmName } = riskHowSeries;
  const p0 = series[0].portIdx, b0 = series[0].spIdx, f = (v) => Number(v.toPrecision(10));
  const rows = series.map((d, i) => {
    const pv = d.portIdx / p0 * 100, bv = d.spIdx / b0 * 100;
    if (!i) return [d.date.toISOString().slice(0, 10), f(pv), f(bv), '', '', ''];
    const pr = d.portIdx / series[i - 1].portIdx - 1, br = d.spIdx / series[i - 1].spIdx - 1;
    return [d.date.toISOString().slice(0, 10), f(pv), f(bv), f(pr), f(br), f(pr - br)];
  });
  downloadCsv(`folio_daily_returns_${state.perfRange === 'CUSTOM' ? `${ptDay(series[0])}_${ptDay(series[series.length - 1])}` : state.perfRange}.csv`, ['Date', 'Your value', `${bmName} value`, 'Your daily return', `${bmName} daily return`, 'Difference'], rows);
}

// "Custom" opens on the dates already on the chart, so nothing jumps until one of them changes.
function setPerfRange(range, dates = null) {
  if (range === 'CUSTOM' && !dates && state.perfRange !== 'CUSTOM') {
    const full = computeDynamicPerformanceSeries().pts, shown = perfSlice(full, state.perfRange);
    dates = shown.length ? [shown[0] === full[0] ? ptDay(full[0]) : shiftDate(ptDay(shown[0]), { days: 1 }), ''] : ['', ''];
  }
  if (dates) [state.perfFrom, state.perfTo] = [dates[0], dates[1] >= TODAY_STR ? '' : dates[1]];
  state.perfRange = range;
  setPressed('.perf-range-btn', b => b.dataset.range === range);
  updateAll();
  StorageEngine.save();
}
// A date was picked. Typing a year passes through 0002, 0020 and 0202 first, so wait for one that can be right. When the
// two ends cross, the other one gives way.
function pickPerfDate(end, value) {
  if (value && value < '1990') return;
  let from = end === 'from' ? value : state.perfFrom, to = end === 'to' ? value : state.perfTo;
  if (from > TODAY_STR) from = TODAY_STR;
  if (from && to && from > to) { if (end === 'from') to = ''; else from = ''; }
  setPerfRange('CUSTOM', [from, to]);
}
function drawPerfDates(full) {
  const on = state.perfRange === 'CUSTOM', el = (id) => document.getElementById(`perf-${id}`);
  document.querySelector('.perf-top').classList.toggle('is-custom', on);
  document.querySelector('.perf-range-btn[data-range="CUSTOM"]').setAttribute('aria-expanded', String(on));
  el('dates').classList.toggle('hidden', !on);
  if (!on) return;
  const first = full.length ? ptDay(full[0]) : '', from = state.perfFrom || first, to = state.perfTo || TODAY_STR;
  [['from', from, first, to], ['to', to, from, TODAY_STR]].forEach(([id, value, min, max]) => {
    const box = el(id); box.min = min; box.max = max;
    if (document.activeElement !== box && box.value !== value) box.value = value;
  });
  el('quick').innerHTML = perfQuickDates().filter(q => q[2] > first).map(([label, a, b]) => `<button type="button" class="fx-chip" data-perf-from="${a}" data-perf-to="${b}" aria-pressed="${a === state.perfFrom && b === state.perfTo}">${label}</button>`).join('');
  el('dates-note').textContent = first && from < first ? `Your history starts on ${fullDate(first)}, so the numbers do too.` : '';
}

function renderPerformance(pData) {
  const { pts: full, bmName, real, missing } = computeDynamicPerformanceSeries(pData);
  const pending = !real && realPerformancePending();
  document.getElementById('perf-bm-label').innerHTML = escapeHtml(bmName).replace(/ (\([^)]*\))$/, '<span class="hidden sm:inline"> $1</span>');
  const started = viewTransactions().some(t => t.date && t.date < shiftDate(TODAY_STR, { days: -4 })), srcBadge = document.getElementById('perf-source-badge');
  srcBadge.textContent = pending ? 'Loading price history' : 'Not enough history yet';
  srcBadge.className = real || (started && !pending) ? 'hidden' : 'hidden sm:inline-block whitespace-nowrap px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-500/15 text-amber-700 dark:text-amber-300';
  // A number over the chart: green or red only where up or down is good or bad.
  const stat = (id, v, unit, toned) => { const el = document.getElementById(id); el.textContent = v == null ? '—' : `${v >= 0 ? '+' : ''}${v.toFixed(2)}${unit}`; el.className = v == null ? 'fx-muted' : toned && v > 0 ? 'fx-up' : toned && v < 0 ? 'fx-down' : ''; };
  document.getElementById('perf-divs').textContent = state.settings.includeDividends ? 'with dividends' : 'without dividends';
  document.getElementById('perf-method-note').textContent = real
    ? `Time-weighted return from your trades and each day’s closing prices. A trade counts from the close on its date.${state.settings.includeDividends ? ' Dividends count, for you and for the index. The Arena leaves them out for everyone.' : ''}${missing.length ? ` Excludes ${missing.join(', ')}: no price history.` : ''}`
    : '';
  renderAttribution(pData);
  renderSnapshotTable(pData);
  drawPerfDates(full);
  const data = real ? perfSlice(full, state.perfRange, state.perfFrom, state.perfTo) : [];
  if (data.length < 2) {
    document.getElementById('chart-perf-line').innerHTML = real ? `<div class="h-full flex items-center justify-center text-center px-6 text-xs fx-muted">${state.perfRange === 'YTD' ? `No trading days in ${TODAY_STR.slice(0, 4)} yet.` : 'No trading days between these dates.'}</div>` : started && !pending ? noPricesHtml() : `<div class="h-full flex items-center justify-center text-center px-6 text-xs fx-muted">${pending ? 'Loading price history…' : 'Your chart appears after a couple of trading days. To see it now, add the dates you bought on the Transactions page.'}</div>`;
    ['perf-kpi-port', 'perf-kpi-sp', 'perf-kpi-diff', 'perf-kpi-ann'].forEach(id => stat(id, null));
    ['chart-q-returns', 'chart-drawdown'].forEach(id => { document.getElementById(id).innerHTML = ''; });
    renderRiskScorecard(null, bmName);
    return;
  }
  const baseP = data[0].portIdx;
  const baseS = data[0].spIdx;
  data.forEach(d => {
    d.portRel = ((d.portIdx / baseP) - 1) * 100;
    d.spRel = ((d.spIdx / baseS) - 1) * 100;
  });

  const last = data[data.length - 1];
  const diff = r2(last.portRel) - r2(last.spRel);   // what's on screen adds up
  const yrs = (last.date - data[0].date) / (365.25 * 86400000);
  const ann = yrs < 0.99 ? null : (1 + last.portRel / 100) > 0 ? (Math.pow(1 + last.portRel / 100, 1 / yrs) - 1) * 100 : -100;

  stat('perf-kpi-port', last.portRel, '%', true); stat('perf-kpi-sp', last.spRel, '%');
  stat('perf-kpi-diff', diff, ' pts', true); stat('perf-kpi-ann', ann, '%');
  renderRiskScorecard(data, bmName);

  const container = document.getElementById('chart-perf-line');
  const width = container.clientWidth || 900, small = width < 560;
  const height = small ? 270 : state.perfExpanded ? 480 : 340;
  container.style.height = `${height}px`;
  container.innerHTML = '';
  const margin = small ? { top: 14, right: 8, bottom: 26, left: 38 } : { top: 18, right: 20, bottom: 28, left: 50 };
  const innerW = width - margin.left - margin.right;
  const innerH = height - margin.top - margin.bottom;

  const isDark = document.documentElement.classList.contains('dark');
  const gridColor = isDark ? '#1e293b' : '#e2e8f0';
  const textColor = isDark ? '#94a3b8' : '#64748b';
  const portColor = isDark ? '#34d399' : '#1e7e4f';

  const x = d3.scaleTime().domain(d3.extent(data, d => d.date)).range([0, innerW]);
  // Room above and below in proportion to the moves, so a quiet month isn't a flat line.
  const lo = Math.min(0, d3.min(data, d => Math.min(d.portRel, d.spRel))), hi = Math.max(0, d3.max(data, d => Math.max(d.portRel, d.spRel))), room = Math.max(1, (hi - lo) * 0.14);
  const yMin = lo - room, yMax = hi + room;
  const y = d3.scaleLinear().domain([yMin, yMax]).range([innerH, 0]);

  const svg = d3.select(container).append('svg').attr('width', width).attr('height', height);
  const defs = svg.append('defs');
  const grad = defs.append('linearGradient').attr('id', 'perf-area-grad').attr('x1', '0').attr('y1', '0').attr('x2', '0').attr('y2', '1');
  grad.append('stop').attr('offset', '0%').attr('stop-color', portColor).attr('stop-opacity', isDark ? 0.28 : 0.16);
  grad.append('stop').attr('offset', '100%').attr('stop-color', portColor).attr('stop-opacity', 0);

  const g = svg.append('g').attr('transform', `translate(${margin.left},${margin.top})`);

  g.append('g').call(d3.axisLeft(y).ticks(5).tickSize(-innerW).tickFormat(''))
    .call(s => s.select('.domain').remove()).call(s => s.selectAll('line').attr('stroke', gridColor));

  g.append('line').attr('x1', 0).attr('x2', innerW).attr('y1', y(0)).attr('y2', y(0))
    .attr('stroke', isDark ? '#475569' : '#94a3b8').attr('stroke-width', 1);

  g.append('g').call(d3.axisLeft(y).ticks(5).tickFormat(d => d + '%'))
    .call(s => s.select('.domain').remove()).call(s => s.selectAll('line').remove())
    .call(s => s.selectAll('text').attr('fill', textColor).attr('font-size', '11px').attr('font-family', 'Inter, system-ui, sans-serif'));

  // A handful of days: name each one, or the axis would fill up with hours.
  const days = data.length <= (small ? 4 : 7) ? d3.axisBottom(x).tickValues(data.map(d => d.date)).tickFormat(d3.utcFormat('%b %-d')) : d3.axisBottom(x).ticks(small ? 4 : 6);
  g.append('g').attr('transform', `translate(0,${innerH})`).call(days)
    .call(s => s.select('.domain').attr('stroke', gridColor)).call(s => s.selectAll('line').remove())
    .call(s => s.selectAll('text').attr('fill', textColor).attr('font-size', '11px'));

  const area = d3.area().x(d => x(d.date)).y0(y(0)).y1(d => y(d.portRel)).curve(d3.curveMonotoneX);
  g.append('path').datum(data).attr('fill', 'url(#perf-area-grad)').attr('d', area);

  const spLine = d3.line().x(d => x(d.date)).y(d => y(d.spRel)).curve(d3.curveMonotoneX);
  g.append('path').datum(data).attr('fill', 'none').attr('stroke', '#7f8da3').attr('stroke-width', 1.5).attr('stroke-dasharray', '4,3').attr('d', spLine);

  const pLine = d3.line().x(d => x(d.date)).y(d => y(d.portRel)).curve(d3.curveMonotoneX);
  g.append('path').datum(data).attr('fill', 'none').attr('stroke', portColor).attr('stroke-width', 2.2).attr('d', pLine);

  let markers = null;
  attachD3Crosshair({
    container, g, width: innerW, height: innerH, xScale: x, data, getX: d => d.date,
    onLeave: () => markers?.near(null),
    renderTipHtml: (pt) => {
      const here = markers ? markers.near(x(pt.date)) : [];
      return `<div class="text-slate-400 font-mono">${fullDate(pt.date)}</div>` +
        `<div class="font-mono text-emerald-400">You: ${pt.portRel >= 0 ? '+' : ''}${pt.portRel.toFixed(2)}%</div>` +
        `<div class="font-mono text-slate-300">${escapeHtml(bmName)}: ${pt.spRel >= 0 ? '+' : ''}${pt.spRel.toFixed(2)}%</div>` +
        (here.length ? `<div class="mt-1 pt-1 border-t border-slate-700/70 text-slate-200">${escapeHtml(tradeLine(here.slice(0, 3)))}${here.length > 3 ? ` +${here.length - 3} more` : ''}</div>` : '');
    }
  });

  // Buy/sell markers for the holdings included above, grouped by column (on top of the crosshair rect).
  if (document.getElementById('perf-show-tx').checked) {
    const bisect = d3.bisector(d => d.date).left;
    const items = [];
    viewTransactions().forEach(tx => {
      if (!tx.date || tx.dateUnknown || !state.selectedTickers.has((tx.ticker || '').toUpperCase().trim())) return;
      const dt = new Date(tx.date + 'T12:00:00Z');
      if (dt < data[0].date || dt > last.date) return;
      const pt = data[Math.min(data.length - 1, bisect(data, dt))];
      const cy = y(pt.portRel);
      items.push({ t: { ...tx, ticker: (tx.ticker || '').toUpperCase().trim() }, x: x(pt.date), yBuy: cy + 13, ySell: cy - 13, pt });
    });
    markers = drawTradeMarkers({
      host: container, g, offset: { l: margin.left, t: margin.top }, items, height: innerH, dark: isDark,
      nowPrice: (sym) => { const m = getMeta(sym); return m && m.price > 0 ? m.price : 0; },
      onTicker: (sym) => window.openStockModal(sym),
      extra: (col) => {
        const pt = col.items[0].pt;
        return `<div class="text-[11px] fx-muted pt-1">Chart on that day: you ${pt.portRel >= 0 ? '+' : ''}${pt.portRel.toFixed(1)}% · ${escapeHtml(bmName)} ${pt.spRel >= 0 ? '+' : ''}${pt.spRel.toFixed(1)}%</div>`;
      }
    });
  }

  if (!document.getElementById('qrd-drawer').classList.contains('hidden')) {
    renderQRDCharts(full);
  }
}

function renderQRDCharts(data) {
  const isDark = document.documentElement.classList.contains('dark');
  const textColor = isDark ? '#94a3b8' : '#64748b';

  // Compute quarterly returns directly from the equity curve
  const qBounds = QUARTER_KEYS.slice(1).map(({ y, q }, i) => ({ q: QUARTER_LABELS[i + 1], s: `${y}-${['01', '04', '07', '10'][q - 1]}-01`, e: QUARTER_END_DATES[i + 1] }));
  const qData = qBounds.map(b => {
    const sDt = new Date(b.s + 'T00:00:00Z'), eDt = new Date(b.e + 'T23:59:59Z');
    const sub = data.filter(d => d.date >= sDt && d.date <= eDt);
    const prior = data.filter(d => d.date < sDt).pop() || sub[0];
    const v = sub.length >= 2 ? ((sub[sub.length - 1].portIdx / prior.portIdx) - 1) * 100 : 0;
    return { q: b.q, v };
  });

  const c1 = document.getElementById('chart-q-returns');
  c1.innerHTML = '';
  const w1 = c1.clientWidth || 400, h1 = 210, m1 = { top: 10, right: 10, bottom: 24, left: 38 };
  const x1 = d3.scaleBand().domain(qData.map(d => d.q)).range([0, w1 - m1.left - m1.right]).padding(0.28);
  const yMin1 = Math.min(-10, d3.min(qData, d => d.v) - 4);
  const yMax1 = Math.max(20, d3.max(qData, d => d.v) + 5);
  const y1 = d3.scaleLinear().domain([yMin1, yMax1]).range([h1 - m1.top - m1.bottom, 0]);
  const svg1 = d3.select(c1).append('svg').attr('width', w1).attr('height', h1);
  const g1 = svg1.append('g').attr('transform', `translate(${m1.left},${m1.top})`);
  g1.append('g').call(d3.axisLeft(y1).ticks(4).tickFormat(d => d + '%')).call(s => s.selectAll('text').attr('fill', textColor).attr('font-size', '11px'));
  g1.append('g').attr('transform', `translate(0,${h1 - m1.top - m1.bottom})`).call(d3.axisBottom(x1)).call(s => s.selectAll('text').attr('fill', textColor).attr('font-size', '11px'));
  g1.selectAll('rect').data(qData).enter().append('rect')
    .attr('x', d => x1(d.q)).attr('width', x1.bandwidth())
    .attr('y', d => d.v >= 0 ? y1(d.v) : y1(0))
    .attr('height', d => Math.max(2, Math.abs(y1(d.v) - y1(0))))
    .attr('rx', 3).attr('fill', d => d.v >= 0 ? '#10b981' : '#f43f5e')
    .append('title').text(d => `${d.q}: ${d.v >= 0 ? '+' : ''}${d.v.toFixed(2)}%`);

  // Drawdown curve
  let peak = -Infinity;
  const dd = data.map(d => {
    if (d.portIdx > peak) peak = d.portIdx;
    return { date: d.date, dd: ((d.portIdx - peak) / peak) * 100 };
  });
  const c2 = document.getElementById('chart-drawdown');
  c2.innerHTML = '';
  const w2 = c2.clientWidth || 400, h2 = 210, m2 = { top: 10, right: 10, bottom: 24, left: 38 };
  const x2 = d3.scaleTime().domain(d3.extent(dd, d => d.date)).range([0, w2 - m2.left - m2.right]);
  const y2 = d3.scaleLinear().domain([Math.min(-15, d3.min(dd, d => d.dd) - 2), 0]).range([h2 - m2.top - m2.bottom, 0]);
  const svg2 = d3.select(c2).append('svg').attr('width', w2).attr('height', h2);
  const g2 = svg2.append('g').attr('transform', `translate(${m2.left},${m2.top})`);
  g2.append('g').call(d3.axisLeft(y2).ticks(4).tickFormat(d => d + '%')).call(s => s.selectAll('text').attr('fill', textColor).attr('font-size', '11px'));
  g2.append('g').attr('transform', `translate(0,${h2 - m2.top - m2.bottom})`).call(d3.axisBottom(x2).ticks(5)).call(s => s.selectAll('text').attr('fill', textColor).attr('font-size', '11px'));
  const ddArea = d3.area().x(d => x2(d.date)).y0(y2(0)).y1(d => y2(d.dd));
  g2.append('path').datum(dd).attr('fill', 'rgba(244,63,94,0.22)').attr('stroke', '#f43f5e').attr('stroke-width', 1.5).attr('d', ddArea);
}
