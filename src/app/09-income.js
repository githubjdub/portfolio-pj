// Dividends as bars, by month or by quarter. The whole column answers to the mouse or a tap, and its note sits right above the bar.
// rows: { key, tick, year, name, v, n } (n: how many payments). avg: a dashed line across.
function incomeBars(id, rows, { height, avg = 0 }) {
  const box = document.getElementById(id); box.innerHTML = '';
  const dollars = (n) => `$${n.toLocaleString('en-US')}`, dark = document.documentElement.classList.contains('dark'), ink = dark ? '#94a3b8' : '#64748b', words = (s) => s.selectAll('text').attr('fill', ink).attr('font-size', '11px');
  const m = { top: 26, bottom: 38 }, H = height - m.top - m.bottom, y = d3.scaleLinear().domain([0, Math.max(5, avg * 1.15, d3.max(rows, d => d.v) * 1.08)]).range([H, 0]);
  m.left = 12 + 6.8 * d3.max(y.ticks(4), t => maskAxis(dollars)(t).length);   // room for the longest amount, which starts at the page's edge
  const width = box.clientWidth || 860, W = width - m.left, x = d3.scaleBand().domain(rows.map(d => d.key)).range([0, W]).padding(.3), bw = x.bandwidth(), step = x.step();
  const svg = d3.select(box).append('svg').attr('width', width).attr('height', height).attr('class', 'block').attr('role', 'img').attr('aria-label', `Dividends: ${rows.filter(d => d.n).map(d => `${d.name} ${fmtUSD(d.v)}`).join(', ') || 'none'}`);
  const g = svg.append('g').attr('transform', `translate(${m.left},${m.top})`);
  g.append('g').call(d3.axisLeft(y).ticks(4).tickSize(-W).tickFormat(maskAxis(dollars))).call(words)
    .call(s => { s.select('.domain').remove(); s.selectAll('line').attr('stroke', dark ? '#1e293b' : '#e2e8f0'); s.selectAll('text').attr('x', -m.left).attr('text-anchor', 'start'); });
  // As many names as fit, counted from the newest, with the year under the first one of each year.
  const every = Math.ceil(26 / step), named = rows.filter((_, i) => (rows.length - 1 - i) % every === 0);
  const axis = g.append('g').attr('transform', `translate(0,${H + 16})`).attr('text-anchor', 'middle');
  named.forEach((d, i) => {
    const first = d.year !== named[i - 1]?.year, at = Math.min(x(d.key) + bw / 2, W - (first ? 14 : 10));   // the last one stays inside the chart
    axis.append('text').attr('x', at).text(d.tick);
    if (first) axis.append('text').attr('x', at).attr('y', 15).text(d.year);
  });
  axis.call(words);
  const col = g.selectAll('.inc-col').data(rows).enter().append('g').attr('class', 'inc-col');
  col.append('rect').attr('class', 'hit').attr('x', d => x(d.key) - (step - bw) / 2).attr('y', -m.top).attr('width', step).attr('height', H + m.top);
  col.filter(d => d.v > 0).append('path').attr('fill', dark ? '#10b981' : '#2e6f46')
    .attr('d', d => { const l = x(d.key), h = Math.max(2, H - y(d.v)), r = Math.min(4, bw / 2, h); return `M${l},${H}v${-(h - r)}q0,${-r} ${r},${-r}h${bw - 2 * r}q${r},0 ${r},${r}v${h - r}z`; });
  if (avg) g.append('line').attr('x2', W).attr('y1', y(avg)).attr('y2', y(avg)).attr('stroke', '#94a3b8').attr('stroke-width', 1.8).attr('stroke-dasharray', '4,4').attr('pointer-events', 'none');
  if (step >= 34 && !privacyOn()) col.filter(d => d.v > 0).append('text').attr('class', 'inc-val').attr('x', d => x(d.key) + bw / 2).attr('y', d => y(d.v) - 6).attr('text-anchor', 'middle').text(d => d.v < 1 ? fmtPx(d.v) : dollars(Math.round(d.v)));
  const tip = chartTip(box);
  col.on('mouseenter', (_, d) => {
    tip.html(`<b class="text-white">${d.n ? fmtUSD(d.v) : 'No dividends'}</b><br><span class="text-slate-300">${d.name}${d.n ? ` · ${d.n} payment${d.n === 1 ? '' : 's'}` : ''}</span>`);
    const { offsetWidth: w, offsetHeight: h } = tip.node(), mid = m.left + x(d.key) + bw / 2;
    tip.style('left', `${Math.max(0, Math.min(mid - w / 2, width - w))}px`).style('top', `${Math.max(0, m.top + y(d.v) - h - 6)}px`).style('opacity', 1);
  }).on('mouseleave', () => tip.style('opacity', 0));
}

// --- TAB 5: DIVIDENDS ---
function renderDividends(pData) {
  const events = (pData || computePortfolio()).dividendEvents.filter(p => state.selectedTickers.has(p.ticker));
  const month = (day) => Number(day.slice(0, 4)) * 12 + Number(day.slice(5, 7)) - 1, now = month(TODAY_STR), many = (n, one) => `${fmtCount(n)} ${one}${n === 1 ? '' : 's'}`;
  const back = { '3M': 3, '6M': 6, YTD: now % 12 + 1, ALL: events.length ? now - Math.min(...events.map(p => month(p.payDate))) + 1 : 1 }[state.divRange] || 12;
  document.getElementById('div-source').textContent = events.some(p => p.estimated) ? 'Before tax. Some payments are estimated from yearly rates, because their real history hasn’t loaded.' : 'Before tax, counted on each ex-dividend date. The cash usually arrives a few weeks later.';

  blankNote(['div-results', 'div-ledger'], events.length ? null : { pic: 'garden', title: 'Nothing growing here yet', text: 'When a stock or fund you own pays a dividend, it shows up here.', label: 'Find stocks that pay', go: () => window.switchTab('screener') });
  if (!events.length) return;

  const months = Array.from({ length: back }, (_, i) => {
    const n = now - back + 1 + i, on = new Date(Date.UTC(Math.floor(n / 12), n % 12, 15)), say = (o) => on.toLocaleDateString('en-US', { ...o, timeZone: 'UTC' }), list = events.filter(p => month(p.payDate) === n);
    return { key: n, tick: say({ month: 'short' }), year: on.getUTCFullYear(), name: `${say({ month: 'short', year: 'numeric' })}${n === now ? ' so far' : ''}`, title: say({ month: 'long', year: 'numeric' }), v: list.reduce((s, p) => s + p.amount, 0), n: list.length, list };
  });
  const paid = months.flatMap(d => d.list), total = paid.reduce((s, p) => s + p.amount, 0), by = d3.rollups(paid, l => d3.sum(l, p => p.amount), p => p.ticker).sort((a, b) => b[1] - a[1]), put = (id, text) => { document.getElementById(id).textContent = text; };
  put('div-kpi-cash', fmtUSD(total)); put('div-kpi-when', { '3M': 'In the last 3 months', '6M': 'In the last 6 months', YTD: 'This year so far', ALL: `Since ${months[0].title}` }[state.divRange] || 'In the last 12 months');
  put('div-kpi-count', fmtCount(paid.length)); put('div-kpi-secs', `From ${many(by.length, 'holding')}`);
  put('div-kpi-avg', fmtUSD(total / back)); put('div-kpi-span', `Over ${many(back, 'month')}`);
  put('div-kpi-top', by[0]?.[0] || '—'); put('div-kpi-share', by.length ? `${fmtUSD(by[0][1])}, ${Math.round(by[0][1] / total * 100)}% of it` : 'Nothing in this period');
  incomeBars('chart-div-monthly', months, { height: 250 });

  // The payments themselves, one group a month, newest first. The latest month starts open.
  const rate = (n) => `$${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 4 })}`;
  document.getElementById('div-payments-list').innerHTML = months.filter(d => d.n).reverse().map((d, i) => `<details class="pay-month group"${i ? '' : ' open'}>
      <summary><svg class="w-3 h-3 fx-muted transition-transform group-open:rotate-90" fill="none" stroke="currentColor" stroke-width="2.5" viewBox="0 0 24 24" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" d="M9 5l7 7-7 7"/></svg><b>${d.title}</b><span class="fx-muted">${many(d.n, 'payment')}</span><strong>${fmtUSD(d.v)}</strong></summary>
      ${d.list.map(p => `<div class="pay-row"><button type="button" onclick="window.openStockModal('${escapeHtml(p.ticker)}')">${escapeHtml(p.ticker)}</button><span class="pay-how"><span>${fullDate(p.exDate)}${p.estimated ? ' · estimated' : ''}</span><span>${fmtNum(p.shares)} share${p.shares === 1 ? '' : 's'} &times; ${rate(p.rate)}</span></span><strong>${fmtUSD(p.amount)}</strong></div>`).join('')}
    </details>`).join('') || '<div class="py-6 text-center text-xs fx-muted">No dividends in this period.</div>';
}

// --- TAB 6: PASSIVE INCOME + 12M CALENDAR ---
function renderPassiveIncome(pData) {
  const annual = pData.selectedOpen.reduce((s, h) => s + h.shares * h.annualDiv, 0);
  const qAvg = annual / 4;
  const mAvg = annual / 12;
  const yoc = pData.totalSelectedBasis > 0 ? pData.selectedOpen.reduce((s, h) => s + h.knownShares * h.annualDiv, 0) / pData.totalSelectedBasis : null;

  blankNote('pi-results', annual > 0 ? null : { pic: 'garden', title: 'Nothing growing here yet', text: 'Nothing you own pays a dividend right now, so there’s no income to plan.', label: 'Find stocks that pay', go: () => window.switchTab('screener') });
  if (!(annual > 0)) return;
  document.getElementById('pi-annual').textContent = fmtUSD(annual);
  document.getElementById('pi-quarter').textContent = fmtUSD(qAvg);
  document.getElementById('pi-month').textContent = fmtUSD(mAvg);
  document.getElementById('pi-yoc').textContent = yoc === null ? '—' : fmtPct(yoc, false);

  incomeBars('chart-pi-quarterly', QUARTER_KEYS.slice(1).map(({ y, q }, i, all) => {
    const list = pData.dividendEvents.filter(d => state.selectedTickers.has(d.ticker) && Number(d.exDate.slice(0, 4)) === y && Math.ceil(Number(d.exDate.slice(5, 7)) / 3) === q);
    return { key: `${y} Q${q}`, tick: `Q${q}`, year: y, name: `Q${q} ${y}${i === all.length - 1 ? ' so far' : ''}`, v: list.reduce((s, d) => s + d.amount, 0), n: list.length };
  }), { height: 260, avg: qAvg });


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
        <span class="font-mono font-bold ${b.total > 0 ? 'text-slate-900 dark:text-white' : 'fx-muted'}">${fmtUSD(b.total)}</span>
      </div>
      <div class="w-full h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
        <div class="h-full rounded-full bg-slate-700 dark:bg-slate-300" style="width:${Math.round((b.total / maxMo) * 100)}%"></div>
      </div>
      <div class="text-[11px] font-mono fx-muted truncate">${b.payers.length ? [...new Set(b.payers)].join(', ') : '—'}</div>
    </div>
  `).join('');

  document.getElementById('pi-security-cards').innerHTML = pData.selectedOpen.map(h => {
    const secAnn = h.shares * h.annualDiv;
    const secYoc = h.costBasis > 0 ? h.knownShares * h.annualDiv / h.costBasis : null;
    return `
      <div onclick="window.openStockModal('${escapeHtml(h.ticker)}')" class="cursor-pointer inst-card bg-white dark:bg-folio-darkCard border border-slate-200/90 dark:border-folio-darkBorder hover:border-slate-400 dark:hover:border-slate-500 rounded-2xl p-4 space-y-3 transition-colors">
        <div class="flex items-center justify-between">
          <div class="font-bold text-sm text-slate-900 dark:text-white">${escapeHtml(h.ticker)}${h.name ? ` <span class="text-xs font-normal fx-muted">&middot; ${escapeHtml(h.name)}</span>` : ''}</div>
          <span class="text-[11px] font-mono text-slate-900 dark:text-white">${fmtUSD(h.annualDiv)} a share</span>
        </div>
        <div class="grid grid-cols-3 gap-2 text-xs">
          <div>
            <div class="text-[11px] fx-muted">A year</div>
            <div class="font-mono font-bold text-slate-900 dark:text-white mt-0.5">${fmtUSD(secAnn)}</div>
          </div>
          <div>
            <div class="text-[11px] fx-muted">A quarter</div>
            <div class="font-mono font-bold text-slate-900 dark:text-white mt-0.5">${fmtUSD(secAnn / 4)}</div>
          </div>
          <div>
            <div class="text-[11px] fx-muted">Yield on what you paid</div>
            <div class="font-mono font-bold text-slate-900 dark:text-white mt-0.5">${secYoc === null ? '—' : fmtPct(secYoc, false)}</div>
          </div>
        </div>
        <div class="text-[11px] fx-muted font-mono">${fmtNum(h.shares)} shares &middot; ${h.noCost ? 'what you paid isn’t known' : `you paid ${fmtUSD(h.costBasis)}${h.partCost ? ` for ${fmtNum(h.knownShares)}` : ''}`}</div>
      </div>
    `;
  }).join('');
}
