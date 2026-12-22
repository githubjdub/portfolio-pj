// --- TAB 5: DIVIDENDS ---
function renderDividends(pData) {
  const dataObj = pData || computePortfolio();
  const mode = document.getElementById('div-mode-select').value;
  const events = dataObj.dividendEvents.filter(p => state.selectedTickers.has(p.ticker));
  const thisMonth = Number(TODAY_STR.slice(0, 4)) * 12 + Number(TODAY_STR.slice(5, 7)) - 1;
  const oldest = events.length ? events[events.length - 1].payDate : TODAY_STR;
  const monthsBack = { '3M': 3, '6M': 6, 'YTD': Number(TODAY_STR.slice(5, 7)), 'ALL': Math.max(1, thisMonth - (Number(oldest.slice(0, 4)) * 12 + Number(oldest.slice(5, 7)) - 1) + 1) }[state.divRange] || 12;
  const monthName = (n) => `${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][n % 12]} '${String(Math.floor(n / 12)).slice(2)}`;
  const keepMonths = Array.from({ length: monthsBack }, (_, i) => monthName(thisMonth - monthsBack + 1 + i));
  const filtered = events
    .map(p => ({ ...p, activeMonth: monthName(Number(p.payDate.slice(0, 4)) * 12 + Number(p.payDate.slice(5, 7)) - 1) }))
    .filter(p => keepMonths.includes(p.activeMonth));
  document.getElementById('div-source').textContent = events.some(p => p.estimated) ? 'Some payments are estimated from yearly rates, because their real history has not loaded.' : 'Real dividends per share, times the shares you held before each ex-dividend date.';

  blankNote(['div-results', 'div-ledger'], events.length ? null : { pic: 'garden', title: 'Nothing growing here yet', text: 'When a stock or fund you own pays a dividend, it shows up here.', label: 'Find stocks that pay', go: () => window.switchTab('screener') });
  if (!events.length) return;

  const total = filtered.reduce((s, p) => s + p.amount, 0);
  const secCnt = new Set(filtered.map(p => p.ticker)).size;
  document.getElementById('div-kpi-cash').textContent = fmtUSD(total);
  document.getElementById('div-kpi-count').textContent = filtered.length;
  document.getElementById('div-kpi-secs').textContent = `from ${secCnt} holding${secCnt === 1 ? '' : 's'}`;

  const byMonth = keepMonths.map(m => ({
    month: m,
    val: filtered.filter(p => p.activeMonth === m).reduce((s, p) => s + p.amount, 0)
  }));

  const container = document.getElementById('chart-div-monthly');
  container.innerHTML = '';
  const width = container.clientWidth || 860, height = 240, m = { top: 14, right: 16, bottom: 28, left: 46 };
  const innerW = width - m.left - m.right, innerH = height - m.top - m.bottom;
  const isDark = document.documentElement.classList.contains('dark');

  const x = d3.scaleBand().domain(keepMonths).range([0, innerW]).padding(0.32);
  const y = d3.scaleLinear().domain([0, Math.max(5, d3.max(byMonth, d => d.val) * 1.15)]).range([innerH, 0]);
  const svg = d3.select(container).append('svg').attr('width', width).attr('height', height);
  const g = svg.append('g').attr('transform', `translate(${m.left},${m.top})`);

  g.append('g').call(d3.axisLeft(y).ticks(4).tickSize(-innerW).tickFormat(''))
    .call(s => s.select('.domain').remove()).call(s => s.selectAll('line').attr('stroke', isDark ? '#1e293b' : '#e2e8f0'));
  g.append('g').call(d3.axisLeft(y).ticks(4).tickFormat(maskAxis(d => '$' + d)))
    .call(s => s.select('.domain').remove()).call(s => s.selectAll('line').remove())
    .call(s => s.selectAll('text').attr('fill', isDark ? '#94a3b8' : '#64748b').attr('font-size', '11px'));
  g.append('g').attr('transform', `translate(0,${innerH})`).call(d3.axisBottom(x).tickValues(keepMonths.filter((_, i) => i % Math.ceil(keepMonths.length / (width < 500 ? 5 : 12)) === 0)))
    .call(s => s.select('.domain').attr('stroke', isDark ? '#334155' : '#cbd5e1')).call(s => s.selectAll('line').remove())
    .call(s => s.selectAll('text').attr('fill', isDark ? '#94a3b8' : '#64748b').attr('font-size', '11px'));

  const tip = d3.select(container).append('div').attr('class', 'folio-chart-tip opacity-0');
  g.selectAll('rect').data(byMonth).enter().append('rect')
    .attr('x', d => x(d.month)).attr('y', d => y(d.val))
    .attr('width', x.bandwidth()).attr('height', d => Math.max(0, innerH - y(d.val)))
    .attr('rx', 4).attr('fill', isDark ? '#10b981' : '#2e6f46')
    .on('mouseenter', (event, d) => {
      const [mx, my] = d3.pointer(event, container);
      tip.style('opacity', 1).style('left', `${Math.min(mx + 12, width - 130)}px`).style('top', `${Math.max(8, my - 24)}px`)
        .html(`<span class="font-mono font-bold text-white">${d.month}</span>: ${fmtUSD(d.val)}`);
    })
    .on('mouseleave', () => tip.style('opacity', 0));

  // Compact ledger: one collapsible group per month, newest first; the latest month starts open.
  const groups = new Map();
  filtered.forEach((p, idx) => {
    const k = String(p.exDate || '').slice(0, 7);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push({ ...p, idx });
  });
  const monthLabel = (k) => { const d = new Date(`${k}-01T00:00:00`); return isNaN(d) ? k : d.toLocaleDateString(undefined, { month: 'long', year: 'numeric' }); };
  const keys = [...groups.keys()].sort().reverse();
  document.getElementById('div-payments-list').innerHTML = keys.map((k, gi) => {
    const rows = groups.get(k);
    const sum = rows.reduce((s, r) => s + r.amount, 0);
    return `<details class="group py-1"${gi === 0 ? ' open' : ''}>
      <summary class="list-none cursor-pointer flex items-center justify-between gap-3 py-2 text-xs">
        <span class="flex items-center gap-2 font-semibold text-slate-800 dark:text-slate-100"><svg class="w-3 h-3 fx-muted transition-transform group-open:rotate-90" fill="none" stroke="currentColor" stroke-width="2.5" viewBox="0 0 24 24" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" d="M9 5l7 7-7 7"/></svg>${escapeHtml(monthLabel(k))} <span class="font-normal fx-muted">${rows.length} payment${rows.length === 1 ? '' : 's'}</span></span>
        <span class="font-mono font-bold text-slate-900 dark:text-white">${fmtUSD(sum)}</span>
      </summary>
      <table class="w-full text-xs mb-2"><tbody>
        ${rows.map(p => `<tr class="border-t border-slate-100 dark:border-slate-800/80 align-top">
          <td class="py-2 pl-5 pr-2"><button type="button" onclick="window.openStockModal('${escapeHtml(p.ticker)}')" class="font-bold text-slate-900 dark:text-white hover:text-slate-900 dark:hover:text-white">${escapeHtml(p.ticker)}</button></td>
          <td class="py-2 pr-2 fx-muted text-[11px]">Ex-div ${fullDate(p.exDate)}${p.estimated ? ' · estimated' : ''}
            <button type="button" onclick="window.toggleDivDetail(${p.idx})" class="ml-1 font-semibold text-slate-900 dark:text-white underline decoration-slate-300 dark:decoration-slate-600 underline-offset-4 hover:decoration-current">How?</button>
            <div id="div-detail-${p.idx}" class="hidden mt-1 font-mono">${fmtNum(p.shares)} shares &times; $${p.rate.toFixed(4)} = ${fmtUSD(p.amount)}</div></td>
          <td class="py-2 text-right font-mono font-semibold text-slate-800 dark:text-slate-100 whitespace-nowrap">${fmtUSD(p.amount)}</td>
        </tr>`).join('')}
      </tbody></table>
    </details>`;
  }).join('') || `<div class="py-6 text-center text-xs text-slate-400">No dividends in this period.</div>`;
}

// --- TAB 6: PASSIVE INCOME + 12M CALENDAR ---
function renderPassiveIncome(pData) {
  const annual = pData.selectedOpen.reduce((s, h) => s + h.shares * h.annualDiv, 0);
  const qAvg = annual / 4;
  const mAvg = annual / 12;
  const yoc = pData.totalSelectedBasis > 0 ? (annual / pData.totalSelectedBasis) : 0;

  blankNote('pi-results', annual > 0 ? null : { pic: 'garden', title: 'Nothing growing here yet', text: 'Nothing you own pays a dividend right now, so there’s no income to plan.', label: 'Find stocks that pay', go: () => window.switchTab('screener') });
  if (!(annual > 0)) return;
  document.getElementById('pi-annual').textContent = fmtUSD(annual);
  document.getElementById('pi-quarter').textContent = fmtUSD(qAvg);
  document.getElementById('pi-month').textContent = fmtUSD(mAvg);
  document.getElementById('pi-yoc').textContent = fmtPct(yoc, false);

  const qSeries = QUARTER_KEYS.slice(1).map(({ y, q }) => ({
    q: `${y} Q${q}`,
    v: pData.dividendEvents.filter(d => state.selectedTickers.has(d.ticker) && Number(d.exDate.slice(0, 4)) === y && Math.ceil(Number(d.exDate.slice(5, 7)) / 3) === q).reduce((s, d) => s + d.amount, 0)
  }));

  const container = document.getElementById('chart-pi-quarterly');
  container.innerHTML = '';
  const width = container.clientWidth || 860, height = 250, m = { top: 18, right: 18, bottom: 28, left: 50 };
  const innerW = width - m.left - m.right, innerH = height - m.top - m.bottom;
  const isDark = document.documentElement.classList.contains('dark');

  const x = d3.scaleBand().domain(qSeries.map(d => d.q)).range([0, innerW]).padding(0.28);
  const yMax = Math.max(qAvg * 1.15, d3.max(qSeries, d => d.v) * 1.2, 5);
  const y = d3.scaleLinear().domain([0, yMax]).range([innerH, 0]);
  const svg = d3.select(container).append('svg').attr('width', width).attr('height', height);
  const g = svg.append('g').attr('transform', `translate(${m.left},${m.top})`);

  g.append('g').call(d3.axisLeft(y).ticks(5).tickSize(-innerW).tickFormat(''))
    .call(s => s.select('.domain').remove()).call(s => s.selectAll('line').attr('stroke', isDark ? '#1e293b' : '#e2e8f0'));
  g.append('g').call(d3.axisLeft(y).ticks(5).tickFormat(maskAxis(d => '$' + d)))
    .call(s => s.select('.domain').remove()).call(s => s.selectAll('line').remove())
    .call(s => s.selectAll('text').attr('fill', isDark ? '#94a3b8' : '#64748b').attr('font-size', '11px'));
  g.append('g').attr('transform', `translate(0,${innerH})`).call(d3.axisBottom(x).tickValues(x.domain().filter((_, i, a) => width >= 500 || (a.length - 1 - i) % 2 === 0)))
    .call(s => s.select('.domain').attr('stroke', isDark ? '#334155' : '#cbd5e1')).call(s => s.selectAll('line').remove())
    .call(s => s.selectAll('text').attr('fill', isDark ? '#94a3b8' : '#64748b').attr('font-size', '11px'));

  const tip = d3.select(container).append('div').attr('class', 'folio-chart-tip opacity-0');
  g.selectAll('rect').data(qSeries).enter().append('rect')
    .attr('x', d => x(d.q)).attr('y', d => y(d.v))
    .attr('width', x.bandwidth()).attr('height', d => Math.max(0, innerH - y(d.v)))
    .attr('rx', 4).attr('fill', isDark ? '#10b981' : '#2e6f46')
    .on('mouseenter', (event, d) => {
      const [mx, my] = d3.pointer(event, container);
      tip.style('opacity', 1).style('left', `${Math.min(mx + 12, width - 130)}px`).style('top', `${Math.max(8, my - 24)}px`)
        .html(`<span class="font-mono font-bold text-white">${d.q}</span>: ${fmtUSD(d.v)}`);
    })
    .on('mouseleave', () => tip.style('opacity', 0));

  g.append('line').attr('x1', 0).attr('x2', innerW).attr('y1', y(qAvg)).attr('y2', y(qAvg))
    .attr('stroke', '#94a3b8').attr('stroke-width', 1.8).attr('stroke-dasharray', '4,4');

  g.append('text').attr('x', innerW - 4).attr('y', y(qAvg) - 6).attr('text-anchor', 'end')
    .attr('fill', '#94a3b8').attr('font-size', '11px').attr('font-family', 'Inter, system-ui, sans-serif')
    .text(`Est. avg quarter: ${fmtUSD(qAvg)}`);

  // Forward 12-Month Calendar Grid
  const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const monthBuckets = Array.from({ length: 12 }, (_, idx) => ({ m: monthNames[idx], total: 0, payers: [] }));
  pData.selectedOpen.forEach((h, idx) => {
    const secAnn = h.shares * h.annualDiv;
    if (secAnn <= 0) return;
    // Use the months it actually paid over the last year when known, otherwise a typical quarterly pattern.
    const from = shiftDate(TODAY_STR, { years: -1 });
    const paid = (cachedDaily(h.ticker)?.dividends || []).filter(d => d.date > from && d.date <= TODAY_STR).map(d => [Number(d.date.slice(5, 7)) - 1, d.amount]);
    (paid.length ? paid : [1, 4, 7, 10].map(m => [m, h.annualDiv / 4])).forEach(([m, rate]) => {
      monthBuckets[m].total += h.shares * rate;
      monthBuckets[m].payers.push(h.ticker);
    });
  });
  const maxMo = Math.max(1, ...monthBuckets.map(b => b.total));
  document.getElementById('chart-pi-calendar').innerHTML = monthBuckets.map(b => `
    <div class="rounded-xl p-3 bg-slate-50 dark:bg-folio-darkSurface border border-slate-200/80 dark:border-slate-800 space-y-1.5">
      <div class="flex items-center justify-between">
        <span class="font-semibold text-slate-500 dark:text-slate-400">${b.m}</span>
        <span class="font-mono font-bold ${b.total > 0 ? 'text-slate-900 dark:text-white' : 'text-slate-400'}">${fmtUSD(b.total)}</span>
      </div>
      <div class="w-full h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
        <div class="h-full rounded-full bg-slate-700 dark:bg-slate-300" style="width:${Math.round((b.total / maxMo) * 100)}%"></div>
      </div>
      <div class="text-[11px] font-mono text-slate-400 truncate">${b.payers.length ? [...new Set(b.payers)].join(', ') : '—'}</div>
    </div>
  `).join('');

  document.getElementById('pi-security-cards').innerHTML = pData.selectedOpen.map(h => {
    const secAnn = h.shares * h.annualDiv;
    const secYoc = h.costBasis > 0 ? secAnn / h.costBasis : 0;
    return `
      <div onclick="window.openStockModal('${escapeHtml(h.ticker)}')" class="cursor-pointer inst-card bg-white dark:bg-folio-darkCard border border-slate-200/90 dark:border-folio-darkBorder hover:border-slate-400 dark:hover:border-slate-500 rounded-2xl p-4 space-y-3 transition-colors">
        <div class="flex items-center justify-between">
          <div class="font-bold text-sm text-slate-900 dark:text-white">${escapeHtml(h.ticker)} <span class="text-xs font-normal text-slate-400">&middot; ${escapeHtml(h.name)}</span></div>
          <span class="text-[11px] font-mono text-slate-900 dark:text-white">${fmtUSD(h.annualDiv)}/sh</span>
        </div>
        <div class="grid grid-cols-3 gap-2 text-xs">
          <div>
            <div class="text-[11px] text-slate-400">Annual est.</div>
            <div class="font-mono font-bold text-slate-900 dark:text-white mt-0.5">${fmtUSD(secAnn)}</div>
          </div>
          <div>
            <div class="text-[11px] text-slate-400">Avg quarter</div>
            <div class="font-mono font-bold text-slate-900 dark:text-white mt-0.5">${fmtUSD(secAnn / 4)}</div>
          </div>
          <div>
            <div class="text-[11px] text-slate-400">Yield on cost</div>
            <div class="font-mono font-bold text-slate-900 dark:text-white mt-0.5">${fmtPct(secYoc, false)}</div>
          </div>
        </div>
        <div class="text-[11px] text-slate-400 font-mono">${fmtNum(h.shares)} shares &middot; ${state.settings.accountingMethod} basis ${fmtUSD(h.costBasis)}</div>
      </div>
    `;
  }).join('');
}
