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
  const above = (v) => { const at = y(v) - 6, line = avg ? y(avg) : -99; return line > at - 13 && line < at + 4 ? line - 5 : at; };   // an amount never sits on the dashed line
  if (step >= 34 && !privacyOn()) col.filter(d => d.v > 0).append('text').attr('class', 'inc-val').attr('x', d => x(d.key) + bw / 2).attr('y', d => above(d.v)).attr('text-anchor', 'middle').text(d => d.v < 1 ? fmtPx(d.v) : dollars(Math.round(d.v)));
  const tip = chartTip(box);
  col.on('mouseenter', (_, d) => {
    tip.html(`<b class="text-white">${d.n ? fmtUSD(d.v) : 'No dividends'}</b><br><span class="text-slate-300">${d.name}${d.n ? ` · ${d.n} payment${d.n === 1 ? '' : 's'}` : ''}</span>`);
    const { offsetWidth: w, offsetHeight: h } = tip.node(), mid = m.left + x(d.key) + bw / 2;
    tip.style('left', `${Math.max(0, Math.min(mid - w / 2, width - w))}px`).style('top', `${Math.max(0, m.top + y(d.v) - h - 6)}px`).style('opacity', 1);
  }).on('mouseleave', () => tip.style('opacity', 0));
}

const NO_DIVIDENDS = (list) => `No dividends in the past year: ${escapeHtml(list.length > 1 ? `${list.slice(0, -1).join(', ')} and ${list.at(-1)}` : list[0])}.`;

// --- DIVIDENDS: what was paid, and the next 12 months ---
let divBy = 'stock';   // what the list under the chart goes by: 'stock' or 'month'
// What each stock paid since `from`, the largest first. Then the ones that paid nothing, each with the reason, and what would change it.
// kind: 'paid', 'out' (left out by the member) or 'none'. ask: something that may be missing, as { say, act, usd }. never: doesn't pay dividends.
function dividendRows(pData, from) {
  const trades = d3.group(viewTransactions().filter(t => t.date), t => (t.ticker || '').toUpperCase().trim()), day = nearDay, act = (attrs, text) => `<button type="button" ${attrs} class="fx-link">${text}</button>`;
  const rows = pData.allHoldings.map(h => {
    const t = h.ticker, all = pData.dividendEvents.filter(p => p.ticker === t), list = all.filter(p => p.payDate >= from), usd = d3.sum(list, p => p.amount), on = state.selectedTickers.has(t), kind = !on ? 'out' : list.length ? 'paid' : 'none';
    const row = { t, name: h.name, kind, list, usd, say: '', ask: null };
    if (!on) return list.length ? { ...row, ask: { usd, say: `You left ${escapeHtml(t)} out, so its ${fmtUSD(usd)} isn’t counted.`, act: act(`data-div-count="${escapeHtml(t)}"`, 'Count it') } } : null;
    if (!list.length && !(h.shares > 0)) return null;
    const buys = (trades.get(t) || []).filter(x => x.action !== 'Sell'), undated = buys.filter(x => x.dateUnknown), miss = justMissed(t, buys, from, list.length ? 0 : 3)[0], past = cachedDaily(t)?.dividends.filter(d => d.date <= TODAY_STR), last = past?.at(-1), pays = last && last.date > shiftDate(TODAY_STR, { years: -1, days: -31 });
    if (undated.length && (pays || !past)) row.ask = { usd: 0, say: `${undated.length === buys.length ? 'There’s no purchase date' : 'One of your purchases has no date'}, so Folio counts from the day you added it, ${day(undated[0].date)}.`, act: act(`data-fix-date="${undated[0].id}"`, 'Add the date') };
    // A stock that did pay: only when what it missed makes a difference.
    else if (miss && miss.usd >= (list.length ? Math.max(10, usd / 10) : 1)) row.ask = { usd: miss.usd, say: `The ${fmtNum(miss.shares)} share${miss.shares === 1 ? '' : 's'} bought on ${day(miss.date)}${miss.date === miss.cut ? ', the cut-off day,' : `, after the cut-off day, ${day(miss.cut)},`} just missed ${fmtUSD(miss.usd)}. Bought earlier?`, act: act(`data-fix-date="${miss.id}"`, 'Fix the date') };
    if (list.length) return row;
    const next = dividendsAhead([h]), first = buys.reduce((m, x) => x.date < m ? x.date : m, TODAY_STR);
    row.never = Boolean(past) && !pays;
    row.say = [row.ask ? '' : !past ? 'Its dividend history isn’t loading right now.' : all.length ? `Its last one was on ${day(all[0].payDate)}.` : last && last.date <= first ? `You bought it on ${day(first)}, after its last cut-off day, ${day(last.date)}.` : '',
      next ? `Next: ≈ ${fmtUSD(next.amount)} ${next.when.replace(/^\w/, c => c.toLowerCase())}.` : ''].filter(Boolean).join(' ');
    return row;
  }).filter(Boolean);
  const place = (r) => r.kind === 'paid' ? 0 : r.ask ? 1 : 2, size = (r) => r.kind === 'paid' ? r.usd : r.ask?.usd || 0;
  return rows.sort((a, b) => place(a) - place(b) || size(b) - size(a) || a.t.localeCompare(b.t));
}

function renderDividends(pData = computePortfolio()) {
  drawDividendsAhead(pData); showPart('div-ahead');
  const events = pData.dividendEvents.filter(p => state.selectedTickers.has(p.ticker));
  const month = (day) => Number(day.slice(0, 4)) * 12 + Number(day.slice(5, 7)) - 1, now = month(TODAY_STR), many = (n, one) => `${fmtCount(n)} ${one}${n === 1 ? '' : 's'}`, put = (id, text) => { document.getElementById(id).textContent = text; };
  const back = { '3M': 3, '6M': 6, YTD: now % 12 + 1, ALL: events.length ? now - Math.min(...events.map(p => month(p.payDate))) + 1 : 1 }[state.divRange] || 12;
  const first = now - back + 1, from = `${Math.floor(first / 12)}-${String(first % 12 + 1).padStart(2, '0')}-01`, rows = dividendRows(pData, events.length ? from : `${TODAY_STR.slice(0, 4)}-01-01`), asks = rows.filter(r => r.ask).sort((a, b) => b.ask.usd - a.ask.usd), worth = d3.sum(asks, r => r.ask.usd);
  put('div-source', events.some(p => p.estimated) ? 'Some payments (≈) are estimated from yearly rates, because their real history hasn’t loaded.' : '');

  // Nothing paid yet: Foo says so. The list stays when it can say why.
  const why = rows.some(r => !r.never);
  blankNote('div-results', events.length ? null : { pic: 'garden', title: 'Nothing growing here yet', text: 'When a stock or fund you own pays a dividend, it shows up here.', label: 'Look up a stock', go: () => window.switchTab('search') });
  document.getElementById('div-ledger').classList.toggle('hidden', !events.length && !why); document.getElementById('div-by').classList.toggle('hidden', !events.length); put('div-list-title', events.length ? 'Where it came from' : 'Why nothing yet');
  if (!events.length && !why) return;

  const months = Array.from({ length: back }, (_, i) => {
    const n = first + i, on = new Date(Date.UTC(Math.floor(n / 12), n % 12, 15)), say = (o) => on.toLocaleDateString('en-US', { ...o, timeZone: 'UTC' }), list = events.filter(p => month(p.payDate) === n);
    return { key: n, tick: say({ month: 'short' }), year: on.getUTCFullYear(), name: `${say({ month: 'short', year: 'numeric' })}${n === now ? ' so far' : ''}`, title: say({ month: 'long', year: 'numeric' }), v: d3.sum(list, p => p.amount), n: list.length, list };
  });
  const paid = months.flatMap(d => d.list), total = d3.sum(paid, p => p.amount), next = dividendsAhead(pData.selectedOpen), about = (list) => list.some(p => p.estimated) ? '≈ ' : '';
  put('div-kpi-cash', about(paid) + fmtUSD(total)); put('div-kpi-when', `${{ '3M': 'In the last 3 months', '6M': 'In the last 6 months', YTD: 'This year so far', ALL: `Since ${months[0].title}` }[state.divRange] || 'In the last 12 months'}, ${many(paid.length, 'payment')}`);
  put('div-kpi-avg', about(paid) + fmtUSD(total / back)); put('div-kpi-span', `Over ${many(back, 'month')}`);
  put('div-kpi-next', next ? `≈ ${fmtUSD(next.amount)}` : '—'); put('div-kpi-ahead', next ? next.when : 'Nothing expected soon');
  // The total may be missing something: say so next to it, with the way to the reason.
  const names = asks.map(r => r.t), check = document.getElementById('div-check'); check.classList.toggle('hidden', !asks.length);
  putHtml('div-check', asks.length ? `${escapeHtml(andMore(names, 3))} may be missing${worth >= 1 ? ` ${fmtUSD(worth)}` : ' dividends'} here. <button type="button" data-div-why class="fx-link">See why</button>` : '');
  if (events.length) incomeBars('chart-div-monthly', months, { height: 250 });

  setPressed('[data-divby]', b => b.dataset.divby === divBy);
  const rate = (n) => `$${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 4 })}`, shares = (p) => `${fmtNum(p.shares)} share${p.shares === 1 ? '' : 's'} &times; ${rate(p.rate)}`, date = (p) => `${fullDate(p.exDate)}${p.estimated ? ' · estimated' : ''}`;
  const fold = (title, list, body, open) => `<details class="pay-month group"${open ? ' open' : ''}>
      <summary><svg class="w-3 h-3 fx-muted transition-transform group-open:rotate-90" fill="none" stroke="currentColor" stroke-width="2.5" viewBox="0 0 24 24" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" d="M9 5l7 7-7 7"/></svg><b>${title}</b><span class="fx-muted">${many(list.length, 'payment')}</span><strong>${about(list)}${fmtUSD(d3.sum(list, p => p.amount))}</strong></summary>
      ${body}
    </details>`;
  // By month, newest first, with the latest one open. Each payment opens its stock.
  const byMonth = () => months.filter(d => d.n).reverse().map((d, i) => fold(d.title, d.list, d.list.map(p => `<div class="pay-row"><button type="button" onclick="window.openStockModal('${escapeHtml(p.ticker)}')">${escapeHtml(p.ticker)}</button><span class="pay-how"><span>${date(p)}</span><span>${shares(p)}</span></span><strong>${fmtUSD(p.amount)}</strong></div>`).join(''), !i)).join('') || '<div class="py-6 text-center text-xs fx-muted">No dividends in this period.</div>';
  const note = (r) => [r.ask && `${r.ask.say} ${r.ask.act}`, r.say].filter(Boolean).join('<br>'), never = rows.filter(r => r.never).map(r => r.t);
  const byStock = () => rows.filter(r => !r.never).map(r => r.kind === 'paid'
    ? `<div>${fold(escapeHtml(r.t), r.list, r.list.map(p => `<div class="pay-row is-one"><span class="pay-how"><span>${date(p)}</span><span>${shares(p)}</span></span><strong>${fmtUSD(p.amount)}</strong></div>`).join(''))}${r.ask ? `<p class="pay-note">${note(r)}</p>` : ''}</div>`
    : `<div class="pay-none"><b>${escapeHtml(r.t)}</b><strong class="fx-muted">${fmtUSD(0)}</strong><p>${note(r)}</p></div>`).join('') + (never.length ? `<p class="pay-never">${NO_DIVIDENDS(never)}</p>` : '');
  putHtml('div-payments-list', divBy === 'month' && events.length ? byMonth() : byStock());
}

// The next 12 full months, if everything they own pays what it paid in the past year: how much each month brings, and from whom.
function drawDividendsAhead(pData) {
  const next = Number(TODAY_STR.slice(5, 7)), now = Number(TODAY_STR.slice(0, 4)), dollars = (n) => n < 1 ? fmtUSD(n) : fmtUSD0(n);   // next month, with January as 0
  const months = Array.from({ length: 12 }, (_, i) => ({ m: (next + i) % 12, year: now + Math.floor((next + i) / 12), usd: 0, who: [] }));
  pData.selectedOpen.forEach(h => { const pay = payByMonth(h); months.forEach(x => { const usd = h.shares * pay[x.m]; if (usd > 0) { x.usd += usd; x.who.push([h.ticker, usd]); } }); });
  const all = d3.sum(months, x => x.usd), most = d3.max(months, x => x.usd), name = (x, long) => new Date(Date.UTC(x.year, x.m, 15)).toLocaleDateString('en-US', { month: long ? 'long' : 'short', timeZone: 'UTC' });
  const paid = pData.totalSelectedBasis > 0 && !pData.noCost.length ? all / pData.totalSelectedBasis : 0;   // next to what they paid, when that's known for everything
  putHtml('div-ahead', !(all > 0) ? '' : `<h3 class="sec-title">The next 12 months</h3>
    <p class="tx-lead"><b>≈ ${fmtUSD(all)}</b> from ${name(months[0], true)} on, if everything you own pays what it paid in the past year.${paid ? ` That’s ${fmtPct(paid)} a year on what you paid.` : ''}</p>
    <ol class="ahead" aria-label="Dividends to expect in each month, estimated">${months.map((x, i) => {
      const who = x.who.sort((a, b) => b[1] - a[1]).map(w => w[0]);
      return `<li${x.usd > 0 ? '' : ' class="is-none"'}><span>${name(x)}${i && x.m ? '' : ` <small>${x.year}</small>`}</span><b>${x.usd > 0 ? dollars(x.usd) : '–'}</b><i><u style="width:${(x.usd / most * 100).toFixed(1)}%"></u></i><small title="${escapeHtml(who.join(', '))}">${escapeHtml(andMore(who, 2)) || 'No payments'}</small></li>`;
    }).join('')}</ol>`).classList.toggle('hidden', !(all > 0));
}
