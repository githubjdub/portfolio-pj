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

// --- Risk: how the stocks move together ---
let riskListOpen = false; // the full list of where the risk comes from, for a portfolio with many stocks
function renderRiskCorrelation(pData) {
  const open = pData.selectedOpen, note = document.getElementById('rc-note'), body = [...document.querySelectorAll('#panel-risk-corr > :not(.page-head):not(.blank-note)')];
  note.textContent = '';
  if (open.length && !pastReady([...open.map(h => h.ticker), 'SPY'], 'risk-corr')) { note.textContent = 'Loading prices…'; return; }
  const stats = computePortfolioRiskStats(open), down = !pastOf('SPY').length;
  blankNote(body, stats.months ? null : down
    ? { pic: 'quiet', title: 'Prices aren’t loading right now', text: 'This page is worked out from real price history. Try again in a moment.', label: 'Try again', go: retryPrices }
    : { pic: 'quiet', title: 'Not enough price history yet', text: 'This page needs at least two years of prices for something you own.' });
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

}
