// =========================================================================
// 3C. UNIFIED MARKET DATA CLIENT, CSV EXPORT, AUTOCOMPLETE & D3 CROSSHAIR
// =========================================================================
function downloadCsv(filename, headers, rows) {
  noteAction('export');
  const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const csv = [headers.map(esc).join(','), ...rows.map(r => r.map(esc).join(','))].join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// Buy/sell markers shared by the Performance, Markets and stock-detail charts. Trades that land within a few
// pixels of each other share one column: one ▲ for the buys and one ▼ for the sells, with a count badge when
// a marker holds more than one trade. Hover or focus opens a card listing every trade in the column; a click
// (or Enter) pins it so the tickers in it can be clicked.
// items: [{ t, x, yBuy, ySell }] in g's coordinates; offset is g's position inside host.
function drawTradeMarkers({ host, g, offset, items, height, dark, nowPrice, onTicker, extra }) {
  const ink = { up: dark ? '#10b981' : '#059669', down: dark ? '#f43f5e' : '#e11d48', surface: dark ? '#0f1621' : '#ffffff' };
  const day = (iso) => new Date(`${iso}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
  const money = (v) => `$${Number(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const isBuy = (t) => t.action !== 'Sell';
  const cols = [];
  [...items].sort((a, b) => a.x - b.x).forEach(it => {
    const c = cols[cols.length - 1];
    if (c && it.x - c.x0 < 12) c.items.push(it); else cols.push({ x0: it.x, items: [it] });
  });
  cols.forEach(c => { c.x = d3.mean(c.items, it => it.x); });
  const layer = g.append('g').attr('class', 'tmk-layer');
  const card = d3.select(host).append('div').attr('class', 'tmk-card');
  const marks = [];
  let pinned = null;

  const cardHtml = (col) => {
    const trades = col.items.map(it => it.t).sort((a, b) => a.date.localeCompare(b.date) || (isBuy(a) ? -1 : 1));
    const d0 = trades[0].date, d1 = trades[trades.length - 1].date;
    const sum = (f) => trades.filter(f).reduce((s, t) => s + Number(t.shares) * Number(t.price), 0);
    const nb = trades.filter(isBuy).length, ns = trades.length - nb;
    const rows = trades.slice(0, 6).map(t => {
      const b = isBuy(t), px = Number(t.price), now = nowPrice ? nowPrice(t.ticker) : 0;
      const ch = now > 0 && px > 0 ? now / px - 1 : null;
      // A rise after a buy is good; a rise after a sale is money left on the table.
      const good = ch == null ? null : b ? ch >= 0 : ch <= 0;
      return `<div class="tmk-row">
        ${tri(b, b ? ink.up : ink.down)}
        <button type="button" class="tmk-sym font-ticker" data-tmk-sym="${escapeHtml(t.ticker)}">${escapeHtml(t.ticker)}</button>
        <span class="text-slate-300">${b ? 'Bought' : 'Sold'} ${fmtNum(Number(t.shares))} × ${money(px)}${d0 !== d1 ? ` <span class="text-slate-500">· ${day(t.date).replace(/, \d{4}$/, '')}</span>` : ''}
          ${ch == null ? '' : `<br><span class="text-[11px]" style="color:${good ? '#34d399' : '#fb7185'}">Now ${money(now)} · ${ch >= 0 ? '+' : ''}${(ch * 100).toFixed(1)}% since you ${b ? 'bought' : 'sold'}</span>`}</span>
        <span class="font-mono text-right">${money(Number(t.shares) * px)}</span>
      </div>`;
    }).join('');
    const more = trades.length > 6 ? `<div class="text-slate-400 pt-1">+${trades.length - 6} more</div>` : '';
    return `<div class="flex items-baseline justify-between gap-3 pb-1.5 mb-1 border-b border-slate-700/70">
        <span class="font-semibold">${d0 === d1 ? day(d0) : `${day(d0)} – ${day(d1)}`}</span>
        <span class="text-[11px] fx-muted">${[nb ? `${nb} buy${nb === 1 ? '' : 's'}` : '', ns ? `${ns} sale${ns === 1 ? '' : 's'}` : ''].filter(Boolean).join(' · ')}</span>
      </div>${rows}${more}
      <div class="pt-1.5 mt-1 border-t border-slate-700/70 text-slate-300 flex flex-wrap gap-x-3">
        ${nb ? `<span>Bought <b class="font-mono" style="color:${ink.up}">${money(sum(isBuy))}</b></span>` : ''}
        ${ns ? `<span>Sold <b class="font-mono" style="color:${ink.down}">${money(sum(t => !isBuy(t)))}</b></span>` : ''}
      </div>${extra ? extra(col) : ''}
      <div class="text-[11px] text-slate-500 pt-1">${pinned ? 'Click a ticker to open it · click outside to close' : 'Click to pin'}</div>`;
  };
  const place = (m) => {
    const el = card.node(), w = el.offsetWidth, h = el.offsetHeight;
    const px = offset.l + m.cx, py = offset.t + m.cy;
    let left = px + 18;
    if (left + w > host.clientWidth - 4) left = px - 18 - w;
    card.style('left', `${Math.max(4, left)}px`).style('top', `${Math.max(4, Math.min(host.clientHeight - h - 4, py - 24))}px`);
  };
  const show = (m) => { card.html(cardHtml(m.col)).classed('is-on', true); place(m); };
  const hide = () => { if (!pinned) card.classed('is-on', false); };
  const unpin = () => { if (!pinned) return; pinned.node.classList.remove('is-pinned'); pinned = null; card.classed('is-pinned', false).classed('is-on', false); };
  const togglePin = (m) => {
    const was = pinned === m;
    unpin();
    if (was) return;
    pinned = m; m.node.classList.add('is-pinned'); card.classed('is-pinned', true); show(m);
  };
  card.on('click', (e) => { const b = e.target.closest('[data-tmk-sym]'); if (b && onTicker) { onTicker(b.dataset.tmkSym); unpin(); } e.stopPropagation(); });
  host.__tmkUnpin = unpin;
  // A click anywhere else closes a pinned card. Registered on first use.
  if (!drawTradeMarkers.listening) {
    drawTradeMarkers.listening = true;
    document.addEventListener('click', (e) => {
      if (e.target.closest && e.target.closest('.tmk, .tmk-card')) return;
      document.querySelectorAll('.tmk-card.is-pinned').forEach(c => c.parentNode?.__tmkUnpin?.());
    });
  }

  cols.forEach((col, ci) => {
    [true, false].forEach(buySide => {
      const side = col.items.filter(it => isBuy(it.t) === buySide);
      if (!side.length) return;
      const n = side.length, color = buySide ? ink.up : ink.down;
      const cy = Math.max(8, Math.min(height - 8, buySide ? d3.max(side, it => it.yBuy) : d3.min(side, it => it.ySell)));
      const syms = [...new Set(side.map(it => it.t.ticker))];
      const label = `${buySide ? 'Bought' : 'Sold'} ${syms.slice(0, 3).join(', ')}${syms.length > 3 ? ` and ${syms.length - 3} more` : ''} on ${day(side[0].t.date)}${n > 1 ? `, ${n} trades` : ''}`;
      const mk = layer.append('g').attr('class', 'tmk').attr('tabindex', 0).attr('role', 'button').attr('aria-label', label)
        .attr('transform', `translate(${col.x},${cy})`).style('--tmk-delay', `${Math.min(500, ci * 22)}ms`);
      mk.append('line').attr('class', 'tmk-guide').attr('y1', buySide ? 9 : -9).attr('y2', buySide ? height - cy : -cy)
        .attr('stroke', color).attr('stroke-dasharray', '2,3');
      mk.append('circle').attr('class', 'tmk-halo').attr('r', n > 1 ? 15 : 13).attr('fill', color).attr('fill-opacity', 0.16);
      const body = mk.append('g').attr('class', 'tmk-body');
      const sz = n > 1 ? 7.5 : 6;
      body.append('path').attr('d', buySide ? `M0,${-sz}L${sz},${sz * 0.8}L${-sz},${sz * 0.8}Z` : `M0,${sz}L${sz},${-sz * 0.8}L${-sz},${-sz * 0.8}Z`)
        .attr('fill', color).attr('stroke', ink.surface).attr('stroke-width', 1.6).attr('stroke-linejoin', 'round');
      if (n > 1) {
        const by = buySide ? -8 : 8;
        body.append('circle').attr('cx', 9).attr('cy', by).attr('r', 6.5).attr('fill', ink.surface).attr('stroke', color).attr('stroke-width', 1.3);
        body.append('text').attr('x', 9).attr('y', by + 3).attr('text-anchor', 'middle').attr('font-size', 8.5).attr('font-weight', 700)
          .attr('font-family', 'Inter, system-ui, sans-serif').attr('fill', color).text(n > 9 ? '9+' : n);
      }
      mk.append('circle').attr('r', 14).attr('fill', 'transparent');
      const m = { node: mk.node(), col, cx: col.x, cy };
      marks.push(m);
      mk.on('pointerdown', (e) => e.stopPropagation())
        .on('mouseenter focus', () => { if (!pinned) show(m); })
        .on('mouseleave blur', hide)
        .on('click', (e) => { e.stopPropagation(); togglePin(m); })
        .on('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); togglePin(m); } if (e.key === 'Escape') unpin(); });
    });
  });

  return {
    // Highlight the markers in the column under the cursor and return its trades.
    near(px) {
      let hit = null;
      marks.forEach(m => { const on = px != null && Math.abs(m.cx - px) <= 7; m.node.classList.toggle('is-near', on); if (on) hit = m.col; });
      layer.classed('tmk-dim', Boolean(hit));
      return hit ? hit.items.map(it => it.t) : [];
    }
  };
}
// One-line summary of trades for chart readouts and crosshair tips.
const tradeLine = (trades) => trades.map(t => `${t.action !== 'Sell' ? 'Bought' : 'Sold'} ${fmtNum(Number(t.shares))} ${t.ticker}`).join(' · ');

// A small dark card next to the row under the mouse or keyboard focus. With tap, touch shows it too (for rows that open nothing).
function rowTip(box, rowSel, html, { tap = false } = {}) {
  box.querySelector(':scope > .rt-tip')?.remove(); // the one from the last draw
  const tip = document.createElement('div'); tip.className = 'folio-chart-tip rt-tip'; tip.style.opacity = 0; tip.setAttribute('aria-hidden', 'true'); box.append(tip);
  const hide = () => { tip.style.opacity = 0; };
  const show = (el, x) => {
    tip.innerHTML = html(el); if (!tip.innerHTML) return hide();
    const r = el.getBoundingClientRect(), b = box.getBoundingClientRect(), above = r.top - tip.offsetHeight - 6;
    tip.style.left = `${Math.max(0, Math.min((x ?? r.left + r.width / 2) - b.left + 14, b.width - tip.offsetWidth))}px`;
    tip.style.top = `${above < 70 ? r.bottom - b.top + 6 : above - b.top}px`; tip.style.opacity = 1; // 70: clear of the pinned header
  };
  box.onpointermove = (e) => { const el = e.pointerType === 'mouse' && e.target.closest(rowSel); if (el) show(el, e.clientX); else if (e.pointerType === 'mouse') hide(); };
  box.onpointerleave = (e) => { if (e.pointerType === 'mouse') hide(); }; box.onfocusout = hide;
  box.onfocusin = (e) => { if (e.target.matches(`${rowSel}:focus-visible`)) show(e.target); };
  box.onpointerup = tap ? (e) => { const el = e.pointerType !== 'mouse' && e.target.closest(rowSel); if (el) show(el, e.clientX); } : null;
}

// The dark note of a chart. It's placed against the chart's own box, so that box has to be the one that holds it.
function chartTip(box) {
  if (getComputedStyle(box).position === 'static') box.style.position = 'relative';
  return d3.select(box).append('div').attr('class', 'folio-chart-tip').style('opacity', 0);
}

function attachD3Crosshair({ container, g, width, height, xScale, data, getX, renderTipHtml, lineStroke = '#64748b', onLeave }) {
  const tip = chartTip(container);
  const vLine = g.append('line').attr('y1', 0).attr('y2', height)
    .attr('stroke', lineStroke).attr('stroke-dasharray', '3,3').style('opacity', 0);
  const bisect = d3.bisector(getX).left;

  g.append('rect').attr('width', Math.max(1, width)).attr('height', Math.max(1, height)).attr('fill', 'transparent')
    .on('mousemove', function (event) {
      if (!data || !data.length) return;
      const [mx] = d3.pointer(event);
      const xVal = xScale.invert ? xScale.invert(mx) : null;
      let idx = 0;
      if (xVal !== null) {
        idx = Math.min(data.length - 1, Math.max(0, bisect(data, xVal)));
        if (idx > 0 && Math.abs(xScale(getX(data[idx - 1])) - mx) < Math.abs(xScale(getX(data[idx])) - mx)) {
          idx -= 1;
        }
      } else {
        const step = width / Math.max(1, data.length - 1);
        idx = Math.min(data.length - 1, Math.max(0, Math.round(mx / step)));
      }
      const pt = data[idx];
      const px = xScale(getX(pt));
      vLine.attr('x1', px).attr('x2', px).style('opacity', 1);
      const tipHtml = renderTipHtml(pt, idx);
      tip.html(tipHtml).style('opacity', 1);
      const tipLeft = Math.min(Math.max(8, px + 50), Math.max(12, width - 160));
      tip.style('left', `${tipLeft}px`).style('top', '10px');
    })
    .on('mouseleave', () => {
      vLine.style('opacity', 0);
      tip.style('opacity', 0);
      if (onLeave) onLeave();
    });
}

// =========================================================================
// 3C. REAL PRICE-HISTORY ANALYTICS (daily change, trailing returns, risk)
// =========================================================================
const isRealSeries = (ser) => Boolean(ser && Array.isArray(ser.bars) && ser.bars.length > 2); // enough prices to work from

// Previous session close. If the newest bar is the session being quoted, step back one bar.
function previousClose(bars, price) {
  if (!bars || bars.length < 2) return null;
  const last = bars[bars.length - 1];
  const sameSession = last.date >= TODAY_STR || !Number.isFinite(price) || Math.abs(price - last.close) < 0.005 * Math.max(1, last.close / 100);
  return sameSession ? bars[bars.length - 2].close : last.close;
}

function closeOnOrBefore(bars, dateStr) {
  let lo = 0, hi = bars.length - 1, ans = null;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (bars[mid].date <= dateStr) { ans = bars[mid]; lo = mid + 1; } else hi = mid - 1;
  }
  return ans ? ans.close : null;
}

function shiftDate(dateStr, { days = 0, months = 0, years = 0 }) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const first = new Date(Date.UTC(y + years, m - 1 + months, 1));
  const daysInMonth = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  return new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth(), Math.min(d, daysInMonth) + days)).toISOString().slice(0, 10);
}

function computeSeriesMetrics(ser, benchSer = null) {
  const bars = ser.bars;
  const last = bars[bars.length - 1];
  const ret = (from) => {
    const base = closeOnOrBefore(bars, from);
    return base > 0 ? last.close / base - 1 : null;
  };
  const yearAgo = shiftDate(last.date, { years: -1 });
  const yr = bars.filter(b => b.date >= yearAgo);
  const rets = yr.slice(1).map((b, i) => ({ date: b.date, r: b.close / yr[i].close - 1 }));
  const mean = (a) => a.reduce((s, v) => s + v, 0) / Math.max(1, a.length);
  const mu = mean(rets.map(x => x.r));
  const vol = rets.length > 30 ? Math.sqrt(rets.reduce((s, x) => s + (x.r - mu) ** 2, 0) / (rets.length - 1)) * Math.sqrt(252) : null;
  let peak = -Infinity, maxDD = 0;
  yr.forEach(b => { peak = Math.max(peak, b.close); maxDD = Math.min(maxDD, b.close / peak - 1); });
  let beta = null;
  if (isRealSeries(benchSer)) {
    const bm = new Map(benchSer.bars.slice(1).map((b, i) => [b.date, b.close / benchSer.bars[i].close - 1]));
    const pairs = rets.filter(x => bm.has(x.date)).map(x => [x.r, bm.get(x.date)]);
    if (pairs.length > 60) {
      const ma = mean(pairs.map(p => p[0])), mb = mean(pairs.map(p => p[1]));
      const varB = pairs.reduce((s, p) => s + (p[1] - mb) ** 2, 0);
      beta = varB > 0 ? pairs.reduce((s, p) => s + (p[0] - ma) * (p[1] - mb), 0) / varB : null;
    }
  }
  const hi = Math.max(...yr.map(b => b.high)), lo = Math.min(...yr.map(b => b.low));
  const avg = (n) => bars.length >= n ? mean(bars.slice(-n).map(b => b.close)) : null;
  return {
    price: last.close,
    d1: bars.length > 1 ? last.close / bars[bars.length - 2].close - 1 : null,
    w1: ret(shiftDate(last.date, { days: -7 })),
    m1: ret(shiftDate(last.date, { months: -1 })),
    m3: ret(shiftDate(last.date, { months: -3 })),
    m6: ret(shiftDate(last.date, { months: -6 })),
    ytd: ret(`${Number(last.date.slice(0, 4)) - 1}-12-31`),
    // A one-year range can start a session or two after the anniversary; allow that, not a short listing.
    y1: ret(yearAgo) ?? (bars[0].date <= shiftDate(yearAgo, { days: 7 }) ? last.close / bars[0].close - 1 : null),
    vol, beta, maxDD, hi, lo,
    pos52: hi > lo ? (last.close - lo) / (hi - lo) : 0.5,
    sma50: avg(50), sma200: avg(200),
    avgVol: mean(bars.slice(-30).map(b => b.volume || 0)),
    lastVol: last.volume || 0,
    ttmDiv: (ser.dividends || []).filter(d => d.date >= yearAgo).reduce((s, d) => s + Number(d.amount || 0), 0)
  };
}

// Time-weighted return from the actual ledger. Trades take effect at the close of the trade date.
function buildRealPerformance(transactions, selected, seriesMap, benchMix, { equal = false, withDividends = true } = {}) {
  const tx = transactions
    .filter(t => t.ticker && t.date && Number(t.shares) > 0 && selected.has(t.ticker.toUpperCase().trim()))
    .map(t => ({ ...t, ticker: t.ticker.toUpperCase().trim(), shares: Number(t.shares) }))
    .sort((a, b) => a.date.localeCompare(b.date));
  const used = tx.filter(t => isRealSeries(seriesMap[t.ticker]));
  const missing = [...new Set(tx.filter(t => !isRealSeries(seriesMap[t.ticker])).map(t => t.ticker))];
  if (!used.length || benchMix.some(([s]) => !isRealSeries(seriesMap[s]))) return null;

  const calendar = seriesMap[benchMix[0][0]].bars.map(b => b.date).filter(d => d >= used[0].date);
  if (calendar.length < 2) return null;
  const field = withDividends ? 'adjClose' : 'close';
  const lookup = {};
  [...new Set([...used.map(t => t.ticker), ...benchMix.map(b => b[0])])].forEach(s => {
    lookup[s] = new Map(seriesMap[s].bars.map(b => [b.date, b]));
  });
  const held = {};
  let next = 0;
  const applyThrough = (date) => {
    while (next < used.length && used[next].date <= date) {
      const t = used[next++];
      held[t.ticker] = Math.max(0, (held[t.ticker] || 0) + (t.action === 'Sell' ? -t.shares : t.shares));
    }
  };
  applyThrough(calendar[0]);
  const prevBar = {};
  Object.keys(lookup).forEach(s => { prevBar[s] = lookup[s].get(calendar[0]) || null; });
  const pts = [{ date: new Date(calendar[0] + 'T12:00:00Z'), portIdx: 100, spIdx: 100 }];
  let port = 100, bench = 100;
  for (let i = 1; i < calendar.length; i++) {
    const day = calendar[i];
    let wSum = 0, rSum = 0;
    Object.entries(held).forEach(([s, sh]) => {
      if (sh <= 1e-9) return;
      const a = prevBar[s], b = lookup[s].get(day);
      if (!a) return;
      const w = equal ? 1 : sh * a.close;
      wSum += w;
      if (b && a[field] > 0) rSum += w * (b[field] / a[field] - 1);
    });
    if (wSum > 0) port *= 1 + rSum / wSum;
    bench *= 1 + benchMix.reduce((s, [sym, wt]) => {
      const a = prevBar[sym], b = lookup[sym].get(day);
      return s + (a && b ? wt * (b[field] / a[field] - 1) : 0);
    }, 0);
    Object.keys(lookup).forEach(s => { const b = lookup[s].get(day); if (b) prevBar[s] = b; });
    applyThrough(day);
    pts.push({ date: new Date(day + 'T12:00:00Z'), portIdx: port, spIdx: bench });
  }
  return { pts, missing };
}

// The days the performance chart shows. Dates picked by hand, and YTD, count from the close before their first day, so
// January 1 to December 31 is that whole year's return. The other ranges start at a day's close.
const PERF_DAYS = { '1M': 30, '3M': 90, '6M': 180, '1Y': 365, '3Y': 1100, ALL: 4000 };
const ptDay = (d) => d.date.toISOString().slice(0, 10);
function perfSlice(full, range, from = '', to = '') {
  if (range !== 'CUSTOM' && range !== 'YTD') {
    const cut = shiftDate(TODAY_STR, { days: -(PERF_DAYS[range] || PERF_DAYS['3Y']) }), part = full.filter(d => ptDay(d) >= cut);
    return part.length > 2 ? part : full;
  }
  const start = range === 'YTD' ? `${TODAY_STR.slice(0, 4)}-01-01` : from, end = range === 'YTD' ? '' : to;
  const first = full.findIndex(d => ptDay(d) >= start);
  return first < 0 ? [] : full.slice(Math.max(0, first - 1), end ? full.filter(d => ptDay(d) <= end).length : full.length);
}
// One-tap dates under "Custom": last month, last quarter and the three years before this one.
function perfQuickDates() {
  const month = `${TODAY_STR.slice(0, 8)}01`, y = Number(month.slice(0, 4)), q = Math.floor((Number(month.slice(5, 7)) - 1) / 3), quarter = `${y}-${['01', '04', '07', '10'][q]}-01`;
  const span = (label, next, back) => [label, shiftDate(next, back), shiftDate(next, { days: -1 })];
  return [span(monthLabel(shiftDate(month, { months: -1 })), month, { months: -1 }),
    span(`Q${q || 4} ${q ? y : y - 1}`, quarter, { months: -3 }), ...[1, 2, 3].map(n => span(String(y - n), `${y - n + 1}-01-01`, { years: -1 }))];
}

function sharesHeldOn(ticker, dateStr) {
  return state.transactions
    .filter(t => (t.ticker || '').toUpperCase() === ticker && (!dateStr || (t.date || '') <= dateStr))
    .reduce((s, t) => s + (t.action === 'Sell' ? -1 : 1) * (Number(t.shares) || 0), 0);
}

// Fixed categorical order, checked for colour-blind separation on both card surfaces.
const SERIES_COLORS_DARK = ['#3987e5', '#d95926', '#199e70', '#c98500', '#d55181', '#008300'];
const SERIES_COLORS_LIGHT = ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17'];
const colorSlots = {};
// Keeps each ticker's colour when others are added or removed.
function seriesColors(scope, symbols) {
  const slots = colorSlots[scope] = colorSlots[scope] || {};
  Object.keys(slots).forEach(s => { if (!symbols.includes(s)) delete slots[s]; });
  const palette = document.documentElement.classList.contains('dark') ? SERIES_COLORS_DARK : SERIES_COLORS_LIGHT;
  return Object.fromEntries(symbols.map(s => {
    if (slots[s] === undefined) {
      const taken = new Set(Object.values(slots));
      slots[s] = palette.findIndex((_, i) => !taken.has(i));
    }
    return [s, palette[Math.max(0, slots[s])]];
  }));
}

const MarketClient = {
  localProbePromise: null,
  hasLocalApi: null,

  // The price server that comes with the code (npm start). It never runs on the live site, so visitors don't wait for it.
  async detectLocalApi() {
    if (/(^|\.)folioanalyzer\.com$/.test(location.hostname)) this.hasLocalApi = false;
    if (this.hasLocalApi !== null) return this.hasLocalApi;
    if (this.localProbePromise) return this.localProbePromise;
    this.localProbePromise = (async () => {
      try {
        const ctrl = new AbortController();
        const t = setTimeout(() => ctrl.abort(), 900);
        const r = await fetch('/api/health', { signal: ctrl.signal });
        clearTimeout(t);
        const j = r.ok ? await r.json().catch(() => null) : null;
        this.hasLocalApi = Boolean(j && j.ok);
      } catch {
        this.hasLocalApi = false;
      }
      return this.hasLocalApi;
    })();
    return this.localProbePromise;
  },

  getAuthHeaders() {
    const h = { 'Content-Type': 'application/json' };
    if (typeof SUPABASE_KEY === 'string' && SUPABASE_KEY) h['apikey'] = SUPABASE_KEY;
    return h;
  },

  searchLocal(query) {
    const q = String(query || '').trim().toLowerCase();
    const entries = Object.entries(SECURITY_META).map(([symbol, m]) => ({
      symbol,
      name: m.name || '',
      sector: state.customSectors[symbol] || sectorOr(symbol, m.sector),
      exchange: m.exchange || '',
      type: (m.sector === 'Funds / ETFs') ? 'ETF' : 'EQUITY',
      price: m.live ? m.price : null,
      dayChangePct: m.dayChangePct
    }));
    if (!q) return entries.slice(0, 8);
    return entries
      .map(item => {
        const symL = item.symbol.toLowerCase();
        const nameL = item.name.toLowerCase().replace(/^the /, '');
        let score = 0;
        if (symL === q) score = 100;
        else if (symL.startsWith(q)) score = 80;
        else if (nameL.startsWith(q)) score = 70;
        // "co" is after Coca-Cola and Costco, not every "… Corporation"
        else if (nameL.split(/[^a-z0-9]+/).some(w => w.startsWith(q) && !/^(com|corp|corporation|company|companies|co|inc|incorporated|holdings?|group|trust|fund|etf|ltd|limited|plc)$/.test(w))) score = 60;
        else if (symL.includes(q)) score = 50;
        else if (nameL.includes(q)) score = 30;
        return { item, score };
      })
      .filter(x => x.score > 0)
      .sort((a, b) => b.score - a.score || a.item.symbol.localeCompare(b.item.symbol))
      .slice(0, 10)
      .map(x => ({ ...x.item, score: x.score }));
  },

  // The order both search boxes use: that exact symbol, sure matches, what the online search found, then names that only
  // contain the text ("Broadcom" for "co"). Until the online results are in (remote null), only what won't move later.
  orderMatches(query, local, remote, max) {
    const sym = String(query).trim().toUpperCase(), sure = local.filter(x => x.score >= 60), first = sure.length ? sure : local.slice(0, 3);
    const seen = new Set();
    return (remote ? [...remote.filter(x => x.symbol === sym), ...first, ...remote, ...local] : first)
      .filter(x => x.symbol && !seen.has(x.symbol) && seen.add(x.symbol)).slice(0, max);
  },

  async searchRemote(query) {
    const q = String(query || '').trim();
    if (!q) return [];
    const isLocal = await this.detectLocalApi();
    const url = isLocal
      ? `/api/search?q=${encodeURIComponent(q)}`
      : `${MARKET_DATA_FUNCTION_URL}?action=search&q=${encodeURIComponent(q)}`;
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 4500);
      const resp = await fetch(url, { headers: isLocal ? {} : this.getAuthHeaders(), signal: ctrl.signal });
      clearTimeout(timer);
      if (!resp.ok) return [];
      const payload = await resp.json().catch(() => null);
      const results = Array.isArray(payload?.results) ? payload.results : [];
      results.forEach(r => {
        if (!r.symbol) return;
        const sym = r.symbol.toUpperCase();
        if (!SECURITY_META[sym]) {
          SECURITY_META[sym] = {
            name: r.name || sym,
            sector: /ETF|FUND/i.test(r.type || '') ? 'Funds / ETFs' : sectorOr(sym, r.sector),
            industry: r.industry || null,
            exchange: r.exchange || '',
            price: 0,
            placeholder: true,
            annualDiv: 0
          };
        } else {
          if (r.name && !SECURITY_META[sym].name) SECURITY_META[sym].name = r.name;
          if (r.sector && [undefined, 'Other'].includes(SECURITY_META[sym].sector)) SECURITY_META[sym].sector = r.sector;
          if (r.exchange && !SECURITY_META[sym].exchange) SECURITY_META[sym].exchange = r.exchange;
        }
      });
      return results;
    } catch {
      return [];
    }
  },

  async fetchQuotes(tickers, opts = {}) {
    // Nothing for 10 seconds, or a failure with no price to show: the page says so instead of "Waiting".
    const none = () => (tickers || []).length > 0 && !tickers.some(t => SECURITY_META[String(t || '').toUpperCase().trim()]?.live);
    const tell = () => { const late = none(); if (late !== Boolean(state.pricesLate)) { state.pricesLate = late; updateAll(); } };
    const timer = setTimeout(tell, 10e3);
    const result = await this.fetchQuotesOnly(tickers, opts);
    await this.hydrateDaily(tickers);
    clearTimeout(timer); tell();
    return result;
  },

  // The quote feed's "previous close" spans a year, so take the daily move from daily bars.
  async hydrateDaily(tickers) {
    const list = [...new Set((tickers || []).map(t => String(t || '').toUpperCase().trim()).filter(Boolean))];
    if (!list.length) return;
    const hist = await this.fetchHistory(list, '3mo', '1d');
    let changed = false;
    list.forEach(sym => {
      const ser = hist[sym];
      if (!isRealSeries(ser)) return;
      const meta = SECURITY_META[sym] || (SECURITY_META[sym] = { ...getMeta(sym) });
      const lastBar = ser.bars[ser.bars.length - 1];
      if (!meta.live) { meta.price = lastBar.close; meta.live = true; meta.quoteAt = lastBar.ts; meta.syncedAt = Date.now(); }
      delete meta.placeholder;
      const prev = previousClose(ser.bars, meta.price);
      if (prev > 0) { meta.prevClose = prev; meta.dayChangePct = (meta.price / prev - 1) * 100; changed = true; }
    });
    if (changed) { keepLastPrices(); updateAll(); }
  },

  async fetchQuotesOnly(tickers, { silent = true } = {}) {
    const list = [...new Set((tickers || []).map(t => String(t || '').toUpperCase().trim()).filter(Boolean))];
    if (!list.length) return null;
    const isLocal = await this.detectLocalApi();

    // 1. Try local Node proxy if running locally
    if (isLocal) {
      try {
        const resp = await fetch(`/api/quotes?symbols=${encodeURIComponent(list.join(','))}`, {
          headers: this.getAuthHeaders()
        });
        const data = await resp.json().catch(() => null);
        if (resp.ok && data?.quotes && Object.keys(data.quotes).length) {
          window.applyLiveQuotes(data.quotes, 'local-proxy', data.fetchedAt, null);
          if (!silent) window.showToast('Prices updated.');
          return data;
        }
      } catch { /* fallback to edge */ }
    }

    // 2. Try Supabase market-data edge function
    try {
      const resp = await fetch(MARKET_DATA_FUNCTION_URL, {
        method: 'POST',
        headers: this.getAuthHeaders(),
        body: JSON.stringify({ action: 'quotes', symbols: list }), signal: timeLimit(12e3)
      });
      const data = await resp.json().catch(() => null);
      if (resp.ok && data?.quotes && Object.keys(data.quotes).length) {
        window.applyLiveQuotes(data.quotes, 'market-data', data.fetchedAt, null);
        if (!silent) window.showToast('Prices updated.');
        return data;
      }
    } catch { /* fallback to stock-quotes */ }

    // 3. Fallback to Supabase stock-quotes edge function (Finnhub)
    try {
      const headers = this.getAuthHeaders();
      if (typeof supabaseClient !== 'undefined' && supabaseClient) {
        const { data } = await supabaseClient.auth.getSession().catch(() => ({ data: null }));
        if (data?.session?.access_token) headers['Authorization'] = `Bearer ${data.session.access_token}`;
      }
      const resp = await fetch(STOCK_QUOTES_FUNCTION_URL, {
        method: 'POST',
        headers,
        body: JSON.stringify({ tickers: list }), signal: timeLimit(10e3)
      });
      const payload = await resp.json().catch(() => ({}));
      if (resp.ok && payload.quotes) {
        window.applyLiveQuotes(payload.quotes, payload.provider || 'edge', payload.updatedAt, payload.marketStatus);
        if (!silent) window.showToast('Prices updated.');
        return payload;
      }
    } catch { /* offline fallback */ }

    if (!silent) window.showToast('Live prices aren’t loading right now, so some numbers may be out of date.');
    return null;
  },

  // Real prices only. A symbol the feed has nothing for is left out of the answer. After a failed refresh the last
  // prices that did load stand. Both are asked for again after 30 seconds.
  async fetchHistory(symbols, range = '1y', interval = '1d') {
    const list = [...new Set((symbols || []).map(t => String(t || '').toUpperCase().trim()).filter(Boolean))];
    const cache = state.historyCache, keyOf = (sym) => `${sym}:${range}:${interval}`;
    const toFetch = list.filter(sym => { const hit = cache[keyOf(sym)]; return !hit || Date.now() - hit.fetchedAt >= (hit.missed ? 30_000 : 600_000); });

    const pending = this.historyInflight || (this.historyInflight = new Map());
    const load = async (batch) => {
      const isLocal = await this.detectLocalApi();
      const url = isLocal
        ? `/api/history?symbols=${encodeURIComponent(batch.join(','))}&range=${range}&interval=${interval}`
        : `${MARKET_DATA_FUNCTION_URL}?action=history&symbols=${encodeURIComponent(batch.join(','))}&range=${range}&interval=${interval}`;
      let series = {};
      try {
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), 12000);
        const resp = await fetch(url, { headers: isLocal ? {} : this.getAuthHeaders(), signal: ctrl.signal });
        clearTimeout(timer);
        const payload = resp.ok ? await resp.json().catch(() => null) : null;
        series = payload?.series || {};
      } catch { /* nothing came back */ }
      batch.forEach(sym => {
        const ok = isRealSeries(series[sym]);
        cache[keyOf(sym)] = { data: ok ? series[sym] : cache[keyOf(sym)]?.data || null, fetchedAt: Date.now(), missed: !ok };
      });
    };
    // Small batches stay under the API's symbol cap; identical requests in flight are shared.
    const fresh = toFetch.filter(sym => !pending.has(keyOf(sym)));
    for (let i = 0; i < fresh.length; i += 12) {
      const batch = fresh.slice(i, i + 12);
      const job = load(batch).finally(() => batch.forEach(sym => pending.delete(keyOf(sym))));
      batch.forEach(sym => pending.set(keyOf(sym), job));
    }
    await Promise.all(toFetch.map(sym => pending.get(keyOf(sym))));
    return Object.fromEntries(list.filter(sym => cache[keyOf(sym)]?.data).map(sym => [sym, cache[keyOf(sym)].data]));
  },

  // Ask for a symbol's prices again on the next call, or for everything that didn't load when none is named. The last
  // ones stay, in case that fails.
  expireHistory(sym) {
    Object.entries(state.historyCache).forEach(([k, hit]) => { if (sym ? k.startsWith(`${sym}:`) : hit.missed) hit.fetchedAt = 0; });
  },

  async fetchTreasuryRate() {
    const isLocal = await this.detectLocalApi();
    const url = isLocal ? '/api/treasury' : `${MARKET_DATA_FUNCTION_URL}?action=treasury`;
    try {
      const resp = await fetch(url, { headers: isLocal ? {} : this.getAuthHeaders(), signal: timeLimit(10e3) });
      if (!resp.ok) return null;
      const data = await resp.json().catch(() => null);
      if (data && Number.isFinite(data.riskFreePct)) {
        state.settings.rfRate = data.riskFreePct;
        const rfInput = document.getElementById('setting-rf-rate');
        if (rfInput) rfInput.value = data.riskFreePct.toFixed(2);
        return data;
      }
    } catch { /* ignore */ }
    return null;
  }
};

window.syncQuotesUnified = (tickers, opts) => MarketClient.fetchQuotes(tickers, opts);

// The price feeds spell the same exchange several ways: "NasdaqGS", "NMS" and "NASDAQ" are all Nasdaq to a reader.
const EXCHANGE_NAMES = [[/^nas|^n[mgc]m?s?$|^ncm$/i, 'Nasdaq'], [/arca|^pcx$/i, 'NYSE Arca'], [/american|^ase$|^amex/i, 'NYSE American'], [/^ny/i, 'NYSE'], [/cboe|bats|^bts$/i, 'Cboe'], [/otc|pink|^pnk$/i, 'OTC'], [/^cr?ypto|^ccc$/i, 'Crypto']];
const exchangeName = (x) => EXCHANGE_NAMES.find(([re]) => re.test(x || ''))?.[1] || x || '';

let acSeq = 0;
// pages: buttons to list as well (all of them under an empty box, else the ones whose name matches). onEmpty: called when the box gets
// the focus with nothing in it; true when it took care of that.
function bindStockAutocomplete({ inputEl, dropdownEl, onSelect, onPerson = null, pages = null, onEmpty = null }) {
  if (!inputEl || !dropdownEl) return;
  const uid = `ac-${++acSeq}`;
  let debounceTimer = null;
  let items = [];
  let people = []; // public profiles, when onPerson is given
  let places = []; // buttons from pages()
  let active = -1;
  let moved = false; // a row was picked with the arrows or the mouse, so it stays picked when more results arrive

  inputEl.setAttribute('role', 'combobox');
  inputEl.setAttribute('aria-autocomplete', 'list');
  inputEl.setAttribute('aria-expanded', 'false');
  dropdownEl.id = dropdownEl.id || uid;
  inputEl.setAttribute('aria-controls', dropdownEl.id);
  dropdownEl.setAttribute('role', 'listbox');

  const close = () => {
    dropdownEl.classList.add('hidden');
    inputEl.setAttribute('aria-expanded', 'false');
    inputEl.removeAttribute('aria-activedescendant');
    active = -1;
  };
  const choose = (sym) => {
    clearTimeout(debounceTimer);
    close();
    rememberTicker(sym);
    onSelect(sym);
  };
  const choosePerson = (username) => { clearTimeout(debounceTimer); close(); onPerson(username); };
  const pick = (i) => {
    if (i < items.length) return choose(items[i].symbol);
    const who = people[i - items.length]; if (who) return choosePerson(who.username);
    clearTimeout(debounceTimer); close(); inputEl.value = ''; inputEl.blur(); places[i - items.length - people.length].click();
  };
  const nameOf = (b) => b.querySelector('b').textContent.trim();
  const setActive = (i) => {
    const rows = [...dropdownEl.querySelectorAll('.ac-item')];
    active = rows.length ? (i + rows.length) % rows.length : -1;
    rows.forEach((r, idx) => {
      r.classList.toggle('is-active', idx === active);
      r.setAttribute('aria-selected', String(idx === active));
    });
    if (active >= 0) {
      inputEl.setAttribute('aria-activedescendant', rows[active].id);
      rows[active].scrollIntoView({ block: 'nearest' });
    }
  };
  const mark = (text, q) => {
    const s = String(text ?? '');
    const i = q ? s.toLowerCase().indexOf(q.toLowerCase()) : -1;
    if (i < 0) return escapeHtml(s);
    return `${escapeHtml(s.slice(0, i))}<span class="underline decoration-2 decoration-slate-400 underline-offset-2">${escapeHtml(s.slice(i, i + q.length))}</span>${escapeHtml(s.slice(i + q.length))}`;
  };

  const render = (q, searching) => {
    const held = new Set(state.transactions.map(t => (t.ticker || '').toUpperCase()).filter(t => sharesHeldOn(t) > 1e-9));
    const watching = new Set(state.watchlist.map(w => w.ticker));
    const heading = q ? '' : `<div class="px-3.5 pt-2.5 pb-1 text-[11px] font-semibold fx-muted">${state.recents.length ? 'Recent' : 'Popular'}</div>`;
    const rows = items.map((item, idx) => {
      const m = getMeta(item.symbol), name = item.name || m.name;
      const tag = held.has(item.symbol) ? 'Held' : (watching.has(item.symbol) ? 'Watching' : '');
      const chg = m.dayChangePct;
      return `
        <div id="${uid}-${idx}" role="option" aria-selected="false" data-sym="${escapeHtml(item.symbol)}" class="ac-item cursor-pointer w-full px-3.5 py-2 flex items-center justify-between gap-3 text-left">
          <div class="min-w-0">
            <div class="flex items-center gap-2">
              <span class="font-ticker font-bold text-xs text-slate-900 dark:text-white">${mark(item.symbol, q)}</span>
              <span class="text-[11px] fx-muted">${escapeHtml(exchangeName(item.exchange || m.exchange))}</span>
              ${tag ? `<span class="text-[11px] font-semibold fx-muted">${tag}</span>` : ''}
            </div>
            <div class="text-[11px] fx-muted truncate empty:hidden">${name === item.symbol ? '' : mark(name, q)}</div>
          </div>
          <div class="text-right font-mono shrink-0 text-xs text-slate-900 dark:text-white">
            ${m.live ? fmtPx(m.price) : ''}
            ${m.live && Number.isFinite(chg) ? `<div class="text-[11px] ${chg >= 0 ? 'fx-up' : 'fx-down'}">${chg >= 0 ? '+' : ''}${chg.toFixed(2)}%</div>` : ''}
          </div>
        </div>`;
    }).join('');
    const peopleRows = people.map((u, k) => `
        <div id="${uid}-${items.length + k}" role="option" aria-selected="false" data-user="${escapeHtml(u.username)}" class="ac-item cursor-pointer w-full px-3.5 py-2 flex items-center gap-2.5 text-left">
          ${avatarImg(u.username, 'w-7 h-7')}
          <div class="min-w-0">
            <div class="text-xs font-semibold text-slate-900 dark:text-white truncate">${mark(u.display_name || u.username, q.replace(/^@/, ''))}${u.is_pro ? ' <span class="text-[11px] font-semibold fx-muted" data-pill="pro">Pro</span>' : ''}</div>
            <div class="text-[11px] fx-muted truncate">@${mark(u.username, q.replace(/^@/, ''))}</div>
          </div>
        </div>`).join('');
    const peopleBlock = peopleRows ? `<div class="px-3.5 pt-2.5 pb-1 text-[11px] font-semibold fx-muted">People</div>${peopleRows}` : '';
    const placeRows = places.map((b, k) => `<div id="${uid}-${items.length + people.length + k}" role="option" aria-selected="false" class="ac-item ac-page">${b.querySelector('svg').outerHTML}<span>${b.querySelector('b').innerHTML}</span></div>`).join('');
    const placeBlock = placeRows ? `<div class="px-3.5 pt-2.5 pb-1 text-[11px] font-semibold fx-muted">${q ? 'Pages' : 'Browse'}</div>${placeRows}` : '';
    const stockHead = q && (peopleRows || placeRows) && items.length ? '<div class="px-3.5 pt-2.5 pb-1 text-[11px] font-semibold fx-muted">Stocks</div>' : '';
    const foot = searching
      ? `<div class="px-3.5 py-2 text-[11px] fx-muted">${onPerson ? 'Searching stocks and people…' : 'Searching all exchanges…'}</div>`
      : (!items.length && !people.length && !places.length ? `<div class="px-3.5 py-2.5 text-[11px] fx-muted">No matches. Press Enter to look up "${escapeHtml(q.toUpperCase())}" as a ticker.</div>` : '');
    const opening = dropdownEl.classList.contains('hidden');
    dropdownEl.innerHTML = heading + stockHead + rows + peopleBlock + placeBlock + foot;
    dropdownEl.classList.remove('hidden');
    if (opening || q) dropdownEl.scrollIntoView({ block: 'nearest' }); // a box low on the screen would open its list below the edge
    inputEl.setAttribute('aria-expanded', 'true');
    dropdownEl.querySelectorAll('.ac-item').forEach((row, idx) => {
      row.addEventListener('mousedown', (e) => { e.preventDefault(); pick(idx); });
      row.addEventListener('mousemove', () => { moved = true; if (active !== idx) setActive(idx); });
    });
    if (q && (items.length || people.length || places.length)) setActive(0);
  };

  const runSearch = () => {
    const q = inputEl.value.trim();
    clearTimeout(debounceTimer);
    people = [];
    places = !pages ? [] : pages().filter(b => !q || (q.length > 2 && nameOf(b).toLowerCase().includes(q.toLowerCase())));
    if (!q) {
      if (onEmpty?.()) return close();
      const syms = (state.recents.length ? state.recents : ['AAPL', 'MSFT', 'NVDA', 'VOO', 'SCHD']).slice(0, pages ? 4 : 6);
      // A symbol nobody has a name or a price for was most likely a typo, so it isn't offered again.
      const show = () => { items = syms.filter(s => getMeta(s).name || getMeta(s).live).map(symbol => ({ symbol, name: getMeta(symbol).name })); render('', false); };
      show();
      const blank = syms.filter(s => !getMeta(s).live);
      if (blank.length) MarketClient.fetchQuotes(blank, { silent: true }).then(() => { if (!inputEl.value.trim() && active < 0 && !dropdownEl.classList.contains('hidden')) show(); });
      return;
    }
    // "@name" looks for people only.
    const personOnly = Boolean(onPerson) && q.startsWith('@');
    const local = personOnly ? [] : MarketClient.searchLocal(q);
    items = MarketClient.orderMatches(q, local, null, 10);
    moved = false;
    render(q, true);
    debounceTimer = setTimeout(async () => {
      const [remote, found] = await Promise.all([
        personOnly ? [] : MarketClient.searchRemote(q),
        onPerson ? searchPeople(q) : []
      ]);
      if (inputEl.value.trim() !== q || dropdownEl.classList.contains('hidden')) return;
      const keep = moved && active >= 0 ? items[active]?.symbol : null;
      items = MarketClient.orderMatches(q, local, remote, found.length ? 6 : 10);
      people = found;
      render(q, false);
      const at = keep ? items.findIndex(x => x.symbol === keep) : -1;
      if (at > 0) setActive(at);
    }, 220);
  };

  inputEl.addEventListener('input', runSearch);
  inputEl.addEventListener('focus', runSearch);
  inputEl.addEventListener('blur', () => { clearTimeout(debounceTimer); close(); });
  inputEl.addEventListener('keydown', (e) => {
    const open = !dropdownEl.classList.contains('hidden');
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!open) runSearch();
      else { moved = true; setActive(active + (e.key === 'ArrowDown' ? 1 : -1)); }
    } else if (e.key === 'Enter') {
      const typed = inputEl.value.trim().toUpperCase().replace(/[^A-Z0-9.\-]/g, '');
      if (open && active >= 0 && active < items.length + people.length + places.length) { e.preventDefault(); pick(active); }
      else if (onPerson && inputEl.value.trim().startsWith('@')) { e.preventDefault(); choosePerson(inputEl.value.trim().slice(1).toLowerCase()); }
      else if (typed) { e.preventDefault(); choose(typed); }
    } else if (e.key === 'Escape' && open) {
      e.stopPropagation();
      close();
    }
  });
}

// Public profiles whose @username starts with, or name contains, the text. Quietly empty when unavailable.
const peopleCache = new Map();
async function searchPeople(q) {
  const s = q.trim().replace(/^@/, '').toLowerCase();
  if (!supabaseClient || s.length < 2) return [];
  if (peopleCache.has(s)) return peopleCache.get(s);
  try {
    const { data, error } = await supabaseClient.rpc('search_profiles', { q: s });
    const out = !error && Array.isArray(data) ? data.filter(u => u && typeof u.username === 'string') : [];
    if (!error) { peopleCache.set(s, out); if (peopleCache.size > 50) peopleCache.delete(peopleCache.keys().next().value); }
    return out;
  } catch { return []; }
}

function rememberTicker(sym) {
  const t = String(sym || '').toUpperCase();
  if (!t) return;
  state.recents = [t, ...state.recents.filter(x => x !== t)].slice(0, 8);
  StorageEngine.save();
}
