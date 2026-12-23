// =========================================================================
// 5B. INTERACTIVE MODALS, STOCK RESEARCH & WORKSPACE CONTROLLERS
// =========================================================================
function computeSimpleMA(bars, period) {
  const out = [];
  let sum = 0;
  for (let i = 0; i < bars.length; i++) {
    sum += bars[i].close;
    if (i >= period) sum -= bars[i - period].close;
    if (i >= period - 1) out.push({ date: new Date(bars[i].ts), val: sum / period });
  }
  return out;
}

async function renderStockModal() {
  const modal = document.getElementById('stock-modal');
  if (!modal || modal.classList.contains('hidden')) return;

  const sym = (state.stockModalTicker || 'AAPL').toUpperCase().trim();
  const meta = getMeta(sym);
  const pData = computePortfolio();
  const holding = pData.openHoldings.find(h => h.ticker === sym) || pData.allHoldings.find(h => h.ticker === sym);
  const inWatchlist = state.watchlist.some(w => w.ticker === sym);

  document.getElementById('stock-modal-icon').textContent = sym.slice(0, 4);
  document.getElementById('stock-modal-ticker').textContent = sym;
  document.getElementById('stock-modal-name').textContent = meta.name || `${sym} Equity`;

  const badges = [
    `<span class="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700">${escapeHtml(meta.sector)}</span>`,
    `<span class="px-2 py-0.5 rounded-full text-[11px] font-mono bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400">${escapeHtml(meta.exchange || 'US')}</span>`
  ];
  if (holding && holding.shares > 0) {
    badges.push(`<span class="px-2 py-0.5 rounded-full text-[11px] font-bold bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/25">HELD &middot; ${fmtNum(holding.shares)} sh</span>`);
  }
  if (inWatchlist) {
    badges.push(`<span class="px-2 py-0.5 rounded-full text-[11px] font-bold bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/25">WATCHING</span>`);
  }
  document.getElementById('stock-modal-badges').innerHTML = badges.join('');

  document.getElementById('stock-modal-price').textContent = meta.live ? fmtPx(meta.price) : '—';
  const dayChg = meta.live && Number.isFinite(meta.dayChangePct) ? meta.dayChangePct : null;
  const chgEl = document.getElementById('stock-modal-change');
  chgEl.textContent = dayChg == null ? '' : `${dayChg >= 0 ? '+' : ''}${dayChg.toFixed(2)}% today`;
  chgEl.className = `text-[11px] font-mono ${dayChg >= 0 ? 'text-emerald-500' : 'text-rose-500'}`;

  const watchBtn = document.getElementById('btn-stock-watch');
  watchBtn.innerHTML = `${starIcon(inWatchlist)}${inWatchlist ? 'Watching' : 'Watch'}`;
  watchBtn.setAttribute('aria-pressed', String(Boolean(inWatchlist)));

  const hi52 = meta.fiftyTwoWeekHigh, lo52 = meta.fiftyTwoWeekLow;
  const divYield = meta.price > 0 ? ((meta.annualDiv || 0) / meta.price) : 0;
  const posMv = holding && holding.shares > 0 ? holding.marketValue : 0;
  const posPnl = holding ? holding.unrealizedPnL : 0;

  // Typical ups and downs in a year, from up to five years of real prices.
  const swingText = () => { const v = yearlySwing(sym); return v ? `${(v * 100).toFixed(1)}%` : '—'; };
  if (!havePast(sym)) loadPast([sym]).then(() => { const el = document.querySelector('#stock-modal-stats .swing'); if (el && state.stockModalTicker === sym) el.textContent = swingText(); });

  const statCards = [
    { k: '52W Low / High', v: lo52 && hi52 ? `${fmtPx(lo52)} – ${fmtPx(hi52)}` : '—', cls: 'text-slate-900 dark:text-white' },
    { k: 'Forward Dividend', v: `${fmtPx(meta.annualDiv || 0)} (${fmtPct(divYield, false)})`, cls: 'text-slate-900 dark:text-white' },
    { k: 'Yearly swing', v: swingText(), cls: 'text-slate-900 dark:text-white swing' },
    { k: 'Your Position', v: posMv > 0 ? fmtUSD(posMv) : 'Not held', cls: 'text-slate-900 dark:text-white' },
    { k: 'Folio Weight', v: holding && holding.shares > 0 ? `${holding.weight.toFixed(1)}%` : '0.0%', cls: '' },
    { k: 'Open P&L', v: holding && holding.shares > 0 ? `${posPnl >= 0 ? '+' : ''}${fmtUSD(posPnl)}` : '—', cls: posPnl >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-500' }
  ];
  document.getElementById('stock-modal-stats').innerHTML = statCards.map(c => `
    <div class="p-2.5 rounded-xl bg-slate-50 dark:bg-folio-darkSurface border border-slate-200/80 dark:border-slate-800">
      <div class="text-[11px] fx-muted">${c.k}</div>
      <div class="font-mono font-bold mt-0.5 ${c.cls}">${c.v}</div>
    </div>
  `).join('');

  document.querySelectorAll('.stock-tf-btn').forEach(btn => {
    const on = btn.dataset.tf === state.stockModalTf;
    btn.className = on
      ? 'stock-tf-btn px-2.5 py-1 rounded-lg font-semibold bg-slate-100 dark:bg-slate-700 text-slate-900 dark:text-white'
      : 'stock-tf-btn px-2.5 py-1 rounded-lg text-slate-500 dark:text-slate-400';
  });

  const chartEl = document.getElementById('chart-stock-detail');
  chartEl.innerHTML = `<div class="h-full flex items-center justify-center text-xs fx-muted font-mono">Loading ${escapeHtml(sym)} market history…</div>`;
  const interval = chartInterval(state.stockModalTf, state.stockModalInterval);
  syncIntervalButtons(document.getElementById('stock-iv'), state.stockModalTf, interval, 'iv');
  const histMap = await MarketClient.fetchHistory([sym], state.stockModalTf, interval);
  if (state.stockModalTicker !== sym || modal.classList.contains('hidden')) return;

  const ser = histMap[sym];
  const bars = isRealSeries(ser) ? ser.bars : [];
  chartEl.innerHTML = '';
  if (!bars.length) {
    chartEl.innerHTML = noPricesHtml();
    document.getElementById('stock-tech-strip').innerHTML = '';
  } else {
    const w = chartEl.clientWidth || 760, h = 260, m = { top: 14, right: 20, bottom: 26, left: 56 };
    const iw = w - m.left - m.right, ih = h - m.top - m.bottom;
    const isDark = document.documentElement.classList.contains('dark');
    const gridColor = isDark ? '#1e293b' : '#e2e8f0';
    const textColor = isDark ? '#94a3b8' : '#64748b';

    const pts = bars.map(b => ({ date: new Date(b.ts), close: b.close, high: b.high || b.close, low: b.low || b.close, volume: b.volume || 0 }));
    const minPx = d3.min(pts, d => d.low) * 0.96;
    const maxPx = d3.max(pts, d => d.high) * 1.04;
    const isUp = pts[pts.length - 1].close >= pts[0].close;
    const lineColor = isUp ? (isDark ? '#34d399' : '#1e7e4f') : '#f43f5e';

    const x = d3.scaleTime().domain(d3.extent(pts, d => d.date)).range([0, iw]);
    const y = d3.scaleLinear().domain([minPx, maxPx]).range([ih, 0]);
    const maxVol = d3.max(pts, d => d.volume) || 1;
    const yVol = d3.scaleLinear().domain([0, maxVol]).range([ih, ih * 0.80]);

    const svg = d3.select(chartEl).append('svg').attr('width', w).attr('height', h);
    const defs = svg.append('defs');
    const grad = defs.append('linearGradient').attr('id', 'stock-detail-grad').attr('x1', '0').attr('y1', '0').attr('x2', '0').attr('y2', '1');
    grad.append('stop').attr('offset', '0%').attr('stop-color', lineColor).attr('stop-opacity', 0.25);
    grad.append('stop').attr('offset', '100%').attr('stop-color', lineColor).attr('stop-opacity', 0);

    const g = svg.append('g').attr('transform', `translate(${m.left},${m.top})`);
    g.append('g').call(d3.axisLeft(y).ticks(5).tickSize(-iw).tickFormat(''))
      .call(s => s.select('.domain').remove()).call(s => s.selectAll('line').attr('stroke', gridColor));
    g.append('g').call(d3.axisLeft(y).ticks(5).tickFormat(d => '$' + d.toFixed(d >= 100 ? 0 : 2)))
      .call(s => s.select('.domain').remove()).call(s => s.selectAll('line').remove())
      .call(s => s.selectAll('text').attr('fill', textColor).attr('font-size', '11px').attr('font-family', 'Inter, system-ui, sans-serif'));
    g.append('g').attr('transform', `translate(0,${ih})`).call(d3.axisBottom(x).ticks(6))
      .call(s => s.select('.domain').attr('stroke', gridColor)).call(s => s.selectAll('line').remove())
      .call(s => s.selectAll('text').attr('fill', textColor).attr('font-size', '11px'));

    // Subtle volume bars
    const bw = Math.max(1, Math.min(6, iw / Math.max(20, pts.length) - 1));
    g.selectAll('.vol-bar').data(pts).enter().append('rect')
      .attr('x', d => x(d.date) - bw / 2).attr('y', d => yVol(d.volume))
      .attr('width', bw).attr('height', d => Math.max(0, ih - yVol(d.volume)))
      .attr('fill', isDark ? 'rgba(148,163,184,0.16)' : 'rgba(100,116,139,0.18)');

    g.append('path').datum(pts).attr('fill', 'url(#stock-detail-grad)')
      .attr('d', d3.area().x(d => x(d.date)).y0(ih).y1(d => y(d.close)).curve(d3.curveMonotoneX));
    g.append('path').datum(pts).attr('fill', 'none').attr('stroke', lineColor).attr('stroke-width', 2.2)
      .attr('d', d3.line().x(d => x(d.date)).y(d => y(d.close)).curve(d3.curveMonotoneX));

    const showSma20 = document.getElementById('stock-ov-sma20').checked;
    const showSma50 = document.getElementById('stock-ov-sma50').checked;
    const showTrades = document.getElementById('stock-ov-trades').checked;
    const showDivs = document.getElementById('stock-ov-divs').checked;

    const sma20 = computeSimpleMA(bars, 20);
    const sma50 = computeSimpleMA(bars, 50);

    if (showSma20 && sma20.length > 2) {
      g.append('path').datum(sma20).attr('fill', 'none').attr('stroke', '#f59e0b').attr('stroke-width', 1.4).attr('stroke-dasharray', '3,2')
        .attr('d', d3.line().x(d => x(d.date)).y(d => y(d.val)).curve(d3.curveMonotoneX));
    }
    if (showSma50 && sma50.length > 2) {
      g.append('path').datum(sma50).attr('fill', 'none').attr('stroke', '#94a3b8').attr('stroke-width', 1.4).attr('stroke-dasharray', '4,3')
        .attr('d', d3.line().x(d => x(d.date)).y(d => y(d.val)).curve(d3.curveMonotoneX));
    }

    const [domStart, domEnd] = x.domain();
    if (showTrades) {
      const txMatches = state.transactions
        .filter(t => (t.ticker || '').toUpperCase() === sym && t.date)
        .map(t => ({ ...t, dt: new Date(t.date + 'T12:00:00Z') }))
        .filter(t => t.dt >= domStart && t.dt <= domEnd);
      // Anchored at the trade price, so each marker sits where you actually bought or sold.
      drawTradeMarkers({
        host: chartEl, g, offset: { l: m.left, t: m.top }, height: ih, dark: isDark,
        items: txMatches.map(t => {
          const cy = y(Math.min(maxPx, Math.max(minPx, Number(t.price) || meta.price)));
          return { t: { ...t, ticker: sym }, x: x(t.dt), yBuy: cy + 9, ySell: cy - 9 };
        }),
        nowPrice: () => pts[pts.length - 1].close
      });
    }

    if (showDivs && Array.isArray(ser?.dividends)) {
      ser.dividends.forEach(d => {
        const dt = new Date(d.ts);
        if (dt >= domStart && dt <= domEnd) {
          g.append('circle').attr('cx', x(dt)).attr('cy', ih - 6).attr('r', 3.5)
            .attr('fill', '#6366f1').attr('stroke', '#ffffff').attr('stroke-width', 1)
            .append('title').text(`Dividend ${d.date}: $${Number(d.amount).toFixed(2)}/sh`);
        }
      });
    }

    attachD3Crosshair({
      container: chartEl, g, width: iw, height: ih, xScale: x, data: pts, getX: d => d.date,
      renderTipHtml: (pt) =>
        `<div class="text-slate-400 font-mono">${fullDate(pt.date)}</div>` +
        `<div class="font-mono font-bold text-white">${fmtPx(pt.close)}</div>` +
        `<div class="font-mono text-[11px] text-slate-300">H: ${fmtPx(pt.high)} · L: ${fmtPx(pt.low)}</div>`
    });

    const firstClose = pts[0].close;
    const lastClose = pts[pts.length - 1].close;
    const pRet = firstClose > 0 ? ((lastClose / firstClose) - 1) : 0;
    const latestSma20 = sma20.length ? sma20[sma20.length - 1].val : null;
    const latestSma50 = sma50.length ? sma50[sma50.length - 1].val : null;
    const avgVol = pts.reduce((s, p) => s + p.volume, 0) / pts.length;
    document.getElementById('stock-tech-strip').innerHTML = `
      <span>Source: <strong>${escapeHtml(ser.source || 'live feed')}</strong></span>
      <span>${state.stockModalTf.toUpperCase()} Return: <strong class="${pRet >= 0 ? 'text-emerald-500' : 'text-rose-500'}">${fmtPct(pRet, true)}</strong></span>
      <span>SMA 20: <strong>${latestSma20 ? fmtPx(latestSma20) : '—'}</strong></span>
      <span>SMA 50: <strong>${latestSma50 ? fmtPx(latestSma50) : '—'}</strong></span>
      <span>Avg Vol: <strong>${avgVol > 1e6 ? (avgVol / 1e6).toFixed(1) + 'M' : Math.round(avgVol / 1e3) + 'K'}</strong></span>
    `;
  }

  // Position & Open Lots breakdown
  const openLots = pData.openLots.filter(l => l.ticker === sym);
  const txHist = state.transactions.filter(t => (t.ticker || '').toUpperCase() === sym);
  const posEl = document.getElementById('stock-modal-position');
  posEl.innerHTML = `
    <div class="flex items-center justify-between">
      <h3 class="font-bold text-slate-900 dark:text-white">Your Folio Tax Lots (${state.settings.accountingMethod})</h3>
      <span class="font-mono text-[11px] fx-muted">${openLots.length} open lot(s) &middot; ${txHist.length} trade(s)</span>
    </div>
    ${openLots.length ? `
      <div class="overflow-x-auto border border-slate-200/80 dark:border-slate-800 rounded-xl">
        <table class="w-full text-left text-[11px] font-mono">
          <thead class="bg-slate-50 dark:bg-folio-darkSurface text-slate-400 border-b border-slate-200 dark:border-slate-800">
            <tr><th class="py-1.5 px-2.5">Acquired</th><th class="py-1.5 px-2.5">Term</th><th class="py-1.5 px-2.5">Shares</th><th class="py-1.5 px-2.5">Basis</th><th class="py-1.5 px-2.5">P&amp;L</th></tr>
          </thead>
          <tbody class="divide-y divide-slate-100 dark:divide-slate-800">
            ${openLots.map(l => `
              <tr>
                <td class="py-1.5 px-2.5">${escapeHtml(fullDate(l.date))}</td>
                <td class="py-1.5 px-2.5">${escapeHtml(l.term)}</td>
                <td class="py-1.5 px-2.5">${fmtNum(l.shares)}</td>
                <td class="py-1.5 px-2.5">${fmtUSD(l.basis)}</td>
                <td class="py-1.5 px-2.5 font-bold ${l.pnl >= 0 ? 'text-emerald-500' : 'text-rose-500'}">${l.pnl >= 0 ? '+' : ''}${fmtUSD(l.pnl)}</td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    ` : `<div class="p-3 rounded-xl bg-slate-50 dark:bg-folio-darkSurface text-slate-500 dark:text-slate-400">No open shares in your active portfolio. Press <strong>Buy</strong> above to log a position in ${escapeHtml(sym)}.</div>`}
  `;

  // Who else owns or trades this stock (public filings).
  const intel = document.getElementById('stock-modal-intel');
  const swapPeer = harvestSwaps(sym).map(x => x[0]).join(' / ');
  const intelHead = `<div class="flex items-center justify-between"><h3 class="font-bold text-slate-900 dark:text-white">Funds, Congress &amp; insiders</h3>${swapPeer ? `<span class="text-[11px] font-mono text-slate-400">Tax-loss swap idea: <strong>${escapeHtml(swapPeer)}</strong></span>` : ''}</div>`;
  intel.innerHTML = `${intelHead}<p class="text-[11px] fx-muted">Checking filings…</p>`;
  intel.dataset.sym = sym;
  (supabaseClient ? supabaseClient.rpc('portfolio_backers', { p_tickers: [sym] }) : Promise.resolve({ error: true })).then(({ data, error }) => {
    if (intel.dataset.sym !== sym) return;
    const b = !error && data ? data[sym.toUpperCase()] : null;
    if (!b) { intel.innerHTML = `${intelHead}<p class="text-[11px] fx-muted">${error ? 'Fund and Congress data isn\'t available right now.' : 'Nothing on file.'}</p>`; return; }
    const row = (l, r) => `<div class="p-2.5 rounded-xl bg-slate-50 dark:bg-folio-darkSurface border border-slate-200/70 dark:border-slate-800 flex items-center justify-between gap-2">${l}${r}</div>`;
    const funds = (b.funds || []).slice(0, 6).map(f => row(`<div><div class="font-bold text-slate-900 dark:text-white">${escapeHtml(f.name)}</div><div class="text-slate-400">${escapeHtml(f.manager || '')}</div></div>`,
      `<div class="text-right font-mono"><div class="font-bold text-slate-900 dark:text-white">${Number(f.w).toFixed(1)}% of fund</div><div class="text-[11px] fx-muted">${!isPro() ? '' : f.new ? 'New last quarter' : f.chg > 0 ? `+${f.chg} pts` : f.chg < 0 ? `${f.chg} pts` : ''}</div></div>`)).join('');
    const c = b.congress, i = b.insiders;
    if (!isPro()) {
      const nm = (c?.members || []).length, ni = (i?.buyers || 0) + (i?.sellers || 0);
      intel.innerHTML = `${intelHead}<div class="space-y-2 text-[11px]">
        ${funds || '<div class="p-2.5 rounded-xl bg-slate-50 dark:bg-folio-darkSurface text-slate-400">Not among the largest positions of the hedge funds Folio tracks.</div>'}
        ${c ? row(`<div><div class="font-semibold text-slate-800 dark:text-slate-200">Congress, last 6 months</div><div class="text-slate-400 truncate max-w-[16rem]">${(c.members || []).slice(0, 4).map(m => escapeHtml(m.name)).join(', ')}</div></div>`, `<div class="text-right font-mono font-bold">${nm} member${nm === 1 ? '' : 's'} traded</div>`) : ''}
        ${ni ? row('<div class="font-semibold text-slate-800 dark:text-slate-200">Company insiders, last 90 days</div>', `<div class="text-right font-mono font-bold">${ni} traded</div>`) : ''}
        ${c || ni ? `<p class="text-slate-400"><button type="button" onclick="window.switchTab('membership')" class="font-semibold text-slate-900 dark:text-white underline decoration-slate-300 dark:decoration-slate-600 underline-offset-4 hover:decoration-current">Pro</button> shows whether they bought or sold, and alerts you when they trade.</p>` : ''}
      </div>`;
      return;
    }
    intel.innerHTML = `${intelHead}<div class="space-y-2 text-[11px]">
      ${funds || '<div class="p-2.5 rounded-xl bg-slate-50 dark:bg-folio-darkSurface text-slate-400">Not among the largest positions of the hedge funds Folio tracks.</div>'}
      ${(b.funds || []).length > 6 ? `<div class="text-slate-400">and ${b.funds.length - 6} more funds</div>` : ''}
      ${c ? row(`<div><div class="font-semibold text-slate-800 dark:text-slate-200">Congress, last 6 months</div><div class="text-slate-400 truncate max-w-[16rem]">${(c.members || []).slice(0, 4).map(m => escapeHtml(m.name)).join(', ')}</div></div>`, `<div class="text-right font-mono font-bold">${c.buys} buy${c.buys === 1 ? '' : 's'} · ${c.sells} sale${c.sells === 1 ? '' : 's'}</div>`) : ''}
      ${i ? row('<div class="font-semibold text-slate-800 dark:text-slate-200">Company insiders, last 90 days</div>', `<div class="text-right font-mono font-bold">${i.buyers} buying · ${i.sellers} selling</div>`) : ''}
    </div>`;
  });
}

window.openStockModal = function openStockModal(ticker) {
  const sym = String(ticker || 'AAPL').toUpperCase().replace(/[^A-Z0-9.\-]/g, '') || 'AAPL';
  state.stockModalTicker = sym;
  document.getElementById('stock-modal').classList.remove('hidden');
  renderStockModal();
  if (!getMeta(sym).live) MarketClient.fetchQuotes([sym], { silent: true }).then(() => { if (state.stockModalTicker === sym) renderStockModal(); });
};

// Command Palette (⌘K)
let cmdkItems = [];
let cmdkSelectedIdx = 0;

function buildCmdkItems(query) {
  const q = String(query || '').trim().toLowerCase();
  const items = [];

  // 1. Stocks from local search
  const stocks = MarketClient.searchLocal(q || '').slice(0, q ? 8 : 5);
  stocks.forEach(s => {
    const m = getMeta(s.symbol);
    items.push({
      kind: 'STOCK',
      title: `${s.symbol} — ${s.name}`,
      sub: m.live ? `${s.sector} · ${fmtPx(m.price)}` : s.sector,
      run: () => window.openStock(s.symbol)
    });
  });

  // 2. If user typed a valid custom ticker not in top matches
  const cleanUpper = q.toUpperCase().replace(/[^A-Z0-9.\-]/g, '');
  if (cleanUpper && cleanUpper.length <= 6 && !stocks.some(s => s.symbol === cleanUpper)) {
    items[stocks.length ? 'push' : 'unshift']({
      kind: 'LOOKUP',
      title: `Inspect live ticker "${cleanUpper}"`,
      sub: 'Open chart, fetch quote & add to watchlist or portfolio',
      run: () => window.openStock(cleanUpper)
    });
  }

  // 3. Tabs
  const tabs = [
    ['top-holdings', 'Overview', 'What you own, what it’s worth and how it’s doing'],
    ['watchlist', 'Markets & watchlist', 'Price alerts and side-by-side charts'],
    ['research', 'Research', 'Charts and numbers for one stock'],
    ['screener', 'Screener', 'Filter stocks by return, dividend and risk'],
    ['transactions', 'Transactions', 'Log buys and sells, import a file'],
    ['structure', 'Diversification', 'Sectors and the rebalance planner'],
    ['performance', 'Performance', 'You against the market'],
    ['dividends', 'Dividends', 'What you’ve been paid'],
    ['passive-income', 'Income plan', 'What you could be paid next'],
    ['tax-estimator', 'Tax return', 'Refund or amount owed, federal and state'],
    ['tax-harvester', 'Tax losses', 'Losses you could use, wash-sale check'],
    ['net-worth', 'Net worth', 'Cash, investments, property and debts over time'],
    ['retirement', 'Retirement', 'Will your savings last? Includes Social Security'],
    ['hedge-funds', 'Hedge funds', 'What the big funds own'],
    ['drip-sim', 'Reinvesting', 'What reinvested dividends could do (DRIP)'],
    ['retrospective', 'Past trades', 'Which buys and sells helped'],
    ['backtester', 'Test a mix', 'How a different mix would have done (backtest)'],
    ['risk-corr', 'Risk', 'How your stocks move together (correlation)'],
    ['mc-lab', 'Possible futures', 'Where your money could end up (Monte Carlo)']
  ];
  tabs.forEach(([id, title, sub]) => {
    if (!q || title.toLowerCase().includes(q) || sub.toLowerCase().includes(q)) {
      items.push({ kind: 'PAGE', title, sub, run: () => window.switchTab(id) });
    }
  });

  // 4. Actions
  const actions = [
    { kind: 'ACTION', title: 'Update prices', sub: 'For everything you own and watch', run: () => document.getElementById('btn-refresh').click() },
    { kind: 'ACTION', title: 'Log a trade', sub: 'Add a buy or a sell', run: () => { window.switchTab('transactions'); setTimeout(() => document.getElementById('txq-ticker').focus(), 60); } },
    { kind: 'ACTION', title: 'Import Broker CSV Trades', sub: 'Paste or upload Fidelity / Schwab / Robinhood CSV', run: () => window.openImportModal() },
    { kind: 'ACTION', title: 'Export Holdings CSV', sub: 'Download current open holdings & cost basis as CSV', run: () => document.getElementById('btn-export-holdings-csv').click() },
    { kind: 'ACTION', title: 'Toggle Dark / Light Theme', sub: 'Switch workspace visual theme', run: () => document.getElementById('btn-theme-toggle').click() },
    ...(accountPlan.isAdmin ? [{ kind: 'ACTION', title: 'Open Provider Diagnostics', sub: 'Probe local proxy, edge functions & T-Bill feed', run: () => window.openMembershipModal() }] : []),
    { kind: 'ACTION', title: 'Membership & plans', sub: 'Compare Free and Pro', run: () => window.switchTab('membership') }
  ];
  actions.unshift({ kind: 'ACTION', title: 'Add a Holding', sub: 'Stock or fund, shares and what you paid', run: () => window.openHoldingModal() }, { kind: 'ACTION', title: 'Edit Accounts', sub: 'Brokerage, Roth IRA, 401(k) and more', run: openAccountsModal });
  actions.forEach(a => {
    if (!q || a.title.toLowerCase().includes(q) || a.sub.toLowerCase().includes(q)) items.push(a);
  });

  return items.slice(0, 14);
}

function renderCmdk(remoteExtras = []) {
  const q = document.getElementById('cmdk-input').value;
  cmdkItems = buildCmdkItems(q);
  remoteExtras.forEach(r => {
    if (r.symbol && !cmdkItems.some(i => i.kind === 'STOCK' && i.title.startsWith(r.symbol + ' '))) {
      cmdkItems.splice(1, 0, {
        kind: 'LIVE',
        title: `${r.symbol} — ${r.name || r.symbol}`,
        sub: `${r.sector || 'Equity'} · ${r.exchange || 'US'}`,
        run: () => window.openStock(r.symbol)
      });
    }
  });
  cmdkItems = cmdkItems.slice(0, 14);
  if (cmdkSelectedIdx >= cmdkItems.length) cmdkSelectedIdx = 0;

  const box = document.getElementById('cmdk-results');
  if (!cmdkItems.length) {
    box.innerHTML = `<div class="p-6 text-center text-slate-400">No matching stocks, tabs, or actions.</div>`;
    return;
  }
  box.innerHTML = cmdkItems.map((it, idx) => {
    const active = idx === cmdkSelectedIdx;
    const badgeCls = it.kind === 'STOCK' || it.kind === 'LIVE' || it.kind === 'LOOKUP'
      ? 'bg-slate-900/[.06] dark:bg-white/10 text-slate-700 dark:text-slate-200'
      : (it.kind === 'PAGE' ? 'bg-slate-900/[.06] dark:bg-white/10 text-slate-700 dark:text-slate-200' : 'bg-amber-500/15 text-amber-600 dark:text-amber-300');
    return `
      <button type="button" data-cidx="${idx}" class="cmdk-row w-full px-4 py-2.5 flex items-center justify-between gap-3 text-left ${active ? 'bg-slate-100 dark:bg-slate-800/80' : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'} transition-colors">
        <div class="min-w-0">
          <div class="font-semibold text-slate-900 dark:text-white truncate">${escapeHtml(it.title)}</div>
          <div class="text-[11px] fx-muted truncate">${escapeHtml(it.sub)}</div>
        </div>
        <span class="px-2 py-0.5 rounded text-[11px] font-mono font-bold shrink-0 ${badgeCls}">${it.kind}</span>
      </button>
    `;
  }).join('');

  box.querySelectorAll('.cmdk-row').forEach(btn => {
    btn.addEventListener('click', () => {
      const item = cmdkItems[Number(btn.dataset.cidx)];
      document.getElementById('cmdk-modal').classList.add('hidden');
      if (item && item.run) item.run();
    });
  });
}

window.openCmdk = function openCmdk() {
  const m = document.getElementById('cmdk-modal');
  m.classList.remove('hidden');
  const inp = document.getElementById('cmdk-input');
  inp.value = '';
  cmdkSelectedIdx = 0;
  renderCmdk();
  setTimeout(() => inp.focus(), 30);
};

window.openProfileModal = function openProfileModal() {
  document.getElementById('prof-name').value = state.profile.displayName || '';
  document.getElementById('prof-default-bm').value = state.profile.defaultBenchmark || 'SPY';
  if (state.activeTab !== 'profile') window.switchTab('profile');
};

// Free accounts: what trade alerts would cover, and how to get them.
function renderProAlertsCard() {
  const box = document.getElementById('notif-pro');
  const signedIn = Boolean(accountPlan.user);
  const pro = isPro();
  if (signedIn && pro) { box.classList.add('hidden'); box.innerHTML = ''; return; }
  const W = (signedIn && window.folioCI?.watchList?.()) || [];
  const count = (k) => W.filter(w => w.kind === k).length;
  const names = W.slice(0, 6).map(w => escapeHtml(w.kind === 'ticker' ? w.key : (w.label || w.key)));
  const parts = [['ticker', 'stock', 'stocks'], ['member', 'member of Congress', 'members of Congress'], ['fund', 'hedge fund', 'hedge funds']]
    .map(([k, one, many]) => { const c = count(k); return c ? `${c} ${c === 1 ? one : many}` : ''; }).filter(Boolean);
  box.classList.remove('hidden');
  box.innerHTML = `<div class="fx-card p-4 sm:p-5 text-xs border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-white/5 flex flex-wrap items-start justify-between gap-4">
    <div class="space-y-1.5 max-w-2xl">
      <div class="flex items-center gap-2"><svg aria-hidden="true" class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z"/></svg>
        <span class="font-semibold text-sm text-slate-900 dark:text-white">Trade alerts for Congress, insiders and hedge funds</span><span class="px-1.5 py-0.5 rounded text-[11px] font-semibold bg-slate-900 dark:bg-white text-white dark:text-slate-900">Pro</span></div>
      <p class="text-slate-600 dark:text-slate-300">Get an alert here and on your phone when a company insider or member of Congress trades a stock you watch, or a hedge fund you follow reports new holdings showing what it bought and sold.</p>
      <p class="fx-muted">${!signedIn ? 'Create a free account to build your watch list, then add Pro to get the alerts.'
        : W.length ? `You're watching ${parts.join(', ')}${names.length ? ` (${names.join(', ')}${W.length > names.length ? ', …' : ''})` : ''}. With Pro, their new trades show up here.`
        : 'Your watch list is empty. Add stocks, members of Congress or hedge funds in Alerts & watch.'}</p>
    </div>
    <div class="flex flex-wrap gap-2">
      ${signedIn ? `<button type="button" onclick="window.switchTab('ci-watch')" class="fx-chip">Edit watch list</button><button type="button" onclick="window.switchTab('membership')" class="btn btn-main">See Pro</button>`
        : `<button type="button" onclick="window.openAuthModal('signup')" class="btn btn-main">Create free account</button>`}
    </div></div>`;
}

// ---- Alerts inbox: select, mark read or unread, remove with Undo (like an email inbox) ----
const alertInbox = { sel: new Set(), filter: 'all', timers: new Map() };
const ICON = {
  read: '<path stroke-linecap="round" stroke-linejoin="round" d="M3 8l7.9 5.3a2 2 0 002.2 0L21 8M5 19h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z"/>',
  unread: '<path stroke-linecap="round" stroke-linejoin="round" d="M3 19V9.5a2 2 0 01.9-1.7l7-4.6a2 2 0 012.2 0l7 4.6a2 2 0 01.9 1.7V19M3 19a2 2 0 002 2h14a2 2 0 002-2M3 19l6.8-4.5M21 19l-6.8-4.5M3 10l6.8 4.5M21 10l-6.8 4.5m0 0l-1.1.7a2 2 0 01-2.2 0l-1.1-.7"/>',
  trash: '<path stroke-linecap="round" stroke-linejoin="round" d="M19 7l-.9 12.1A2 2 0 0116.1 21H7.9a2 2 0 01-2-1.9L5 7m5 4v6m4-6v6M4 7h16M9 7V4a1 1 0 011-1h4a1 1 0 011 1v3"/>'
};
const svgIcon = (k) => `<svg aria-hidden="true" class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="1.8" viewBox="0 0 24 24">${ICON[k]}</svg>`;
const iconBtn = (act, id, k, label) => `<button type="button" data-alert-act="${act}" data-id="${escapeHtml(id)}" title="${label}" aria-label="${label}" class="w-7 h-7 inline-flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-slate-700/60">${svgIcon(k)}</button>`;
const toolBtn = (act, label, k) => `<button type="button" data-alert-act="${act}" class="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800">${k ? svgIcon(k) : ''}${label}</button>`;

window.renderNotificationsModal = function renderNotificationsModal() {
  renderProAlertsCard();
  if (accountPlan.user && !window.folioCI?.watchList?.()) window.folioCI?.loadWatch?.().then(() => renderProAlertsCard());
  const all = computeNotifications(computePortfolio());
  const list = document.getElementById('notif-list');
  const isRead = (a) => state.readAlerts.has(a.id);
  const unreadN = all.filter(a => !isRead(a)).length, readN = all.length - unreadN;
  const shown = all.filter(a => alertInbox.filter === 'unread' ? !isRead(a) : alertInbox.filter === 'read' ? isRead(a) : true);
  // Selection only covers alerts still on screen.
  const ids = new Set(shown.map(a => a.id));
  [...alertInbox.sel].forEach(id => { if (!ids.has(id)) alertInbox.sel.delete(id); });
  const sel = alertInbox.sel, nSel = sel.size;
  const selAlerts = shown.filter(a => sel.has(a.id));
  const tab = (v, label) => `<button type="button" data-alert-filter="${v}" aria-pressed="${alertInbox.filter === v}" class="px-2.5 py-1 rounded-md">${label}</button>`;
  const toolbar = `<div class="flex flex-wrap items-center justify-between gap-2 px-3 sm:px-4 py-2 border-b border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-folio-darkSurface/60">
    <div class="flex items-center gap-1.5 min-h-[32px]">
      <label class="inline-flex items-center justify-center w-7 h-7 rounded-lg hover:bg-slate-200/70 dark:hover:bg-slate-700/60 cursor-pointer" title="${nSel && nSel === shown.length ? 'Select none' : 'Select all'}">
        <input type="checkbox" data-alert-all ${shown.length ? '' : 'disabled'} ${nSel && nSel === shown.length ? 'checked' : ''} aria-label="Select all alerts shown"></label>
      ${nSel ? `<span class="px-1 font-semibold text-slate-700 dark:text-slate-200">${nSel} selected</span>
        ${selAlerts.some(a => !isRead(a)) ? toolBtn('read-sel', 'Mark read', 'read') : ''}
        ${selAlerts.some(isRead) ? toolBtn('unread-sel', 'Mark unread', 'unread') : ''}
        ${toolBtn('remove-sel', 'Remove', 'trash')}`
      : `${unreadN ? toolBtn('read-all', 'Mark all read', 'read') : ''}${readN ? toolBtn('remove-read', 'Remove read', 'trash') : ''}`}
    </div>
    <div class="fx-seg text-[11px]" role="group" aria-label="Show">${tab('all', `All ${all.length}`)}${tab('unread', `Unread ${unreadN}`)}${tab('read', 'Read')}</div>
  </div>`;
  const empty = !all.length ? { pic: 'quiet', title: 'All quiet', text: 'We’ll tell you when something you own needs a look.', label: 'Set a price alert', act: 'onclick="window.switchTab(\'watchlist\')"' }
    : alertInbox.filter === 'unread' ? { pic: 'quiet', title: 'All caught up', text: 'You’ve seen every alert.' } : { text: 'No alerts marked as read.' };
  const rows = shown.map(a => {
    const unread = !isRead(a), picked = sel.has(a.id);
    const dot = a.tone === 'emerald' ? 'bg-emerald-500' : a.tone === 'amber' ? 'bg-amber-500' : 'bg-slate-500';
    const w = a.at ? alertWhen(a.at, a.ongoing) : null;
    return `<div role="listitem" data-alert-row="${escapeHtml(a.id)}" class="group relative flex items-start gap-2.5 px-3 sm:px-4 py-3 border-b border-slate-100 dark:border-slate-800/80 last:border-b-0 transition-colors ${picked ? 'bg-slate-100 dark:bg-white/10' : unread ? 'bg-white dark:bg-folio-darkCard hover:bg-slate-50 dark:hover:bg-slate-800/40' : 'bg-slate-50/70 dark:bg-folio-darkSurface/50 hover:bg-slate-100/70 dark:hover:bg-slate-800/40'}">
      <label class="shrink-0 inline-flex items-center justify-center w-7 h-7 -my-1 rounded-lg hover:bg-slate-200/70 dark:hover:bg-slate-700/60 cursor-pointer"><input type="checkbox" data-alert-check="${escapeHtml(a.id)}" ${picked ? 'checked' : ''} aria-label="Select: ${escapeHtml(a.title)}"></label>
      <span class="w-2 h-2 rounded-full mt-1.5 shrink-0 ${unread ? dot : 'bg-transparent'}" ${unread ? 'aria-label="Unread"' : ''}></span>
      <button type="button" data-alert-open="${escapeHtml(a.id)}" data-tab="${escapeHtml(a.actionTab || '')}" class="flex-1 min-w-0 text-left">
        <div class="${unread ? 'font-bold text-slate-900 dark:text-white' : 'font-medium text-slate-600 dark:text-slate-300'}">${escapeHtml(a.title)}</div>
        <div class="text-[11px] mt-0.5 ${unread ? 'text-slate-600 dark:text-slate-300' : 'text-slate-500 dark:text-slate-400'} line-clamp-2">${escapeHtml(a.desc)}</div>
      </button>
      <div class="shrink-0 flex flex-col items-end gap-1">
        ${w ? `<time datetime="${escapeHtml(a.at)}" title="${escapeHtml(w.full)}" class="text-[11px] whitespace-nowrap ${unread ? 'font-bold text-slate-700 dark:text-slate-200' : 'text-slate-400'}">${escapeHtml(w.label)}</time>` : ''}
        <div class="flex items-center gap-0.5 sm:opacity-0 sm:group-hover:opacity-100 sm:focus-within:opacity-100 transition-opacity">
          ${a.ticker ? `<button type="button" data-alert-act="research" data-id="${escapeHtml(a.ticker)}" class="px-2 py-1 rounded-lg text-[11px] font-semibold text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-200/70 dark:hover:bg-slate-700/60">Research</button>` : ''}
          ${unread ? iconBtn('read-one', a.id, 'read', 'Mark read') : iconBtn('unread-one', a.id, 'unread', 'Mark unread')}
          ${iconBtn('remove-one', a.id, 'trash', 'Remove')}
        </div>
      </div>
    </div>`;
  }).join('');
  list.innerHTML = (all.length ? toolbar : '') + (shown.length ? `<div role="list">${rows}</div>` : `<div class="blank-note">${blankHtml(empty)}</div>`);
  const master = list.querySelector('[data-alert-all]');
  if (master) master.indeterminate = nSel > 0 && nSel < shown.length;
};

// Read or unread, here and (for trade alerts) on every device. Returns a function that puts things back.
function setAlertsRead(ids, read) {
  const before = ids.map(id => [id, state.readAlerts.has(id), state.alertReadAt[id]]);
  ids.forEach(id => { if (read) markAlertRead(id); else { state.readAlerts.delete(id); delete state.alertReadAt[id]; } });
  if (read) window.folioCI?.markRead(ids); else window.folioCI?.markUnread?.(ids);
  StorageEngine.save();
  window.renderNotificationsModal();
  renderNotifBadge();
  return () => {
    before.forEach(([id, was, at]) => { if (was) { state.readAlerts.add(id); if (at) state.alertReadAt[id] = at; } else { state.readAlerts.delete(id); delete state.alertReadAt[id]; } });
    const wasRead = before.filter(b => b[1]).map(b => b[0]), wasUnread = before.filter(b => !b[1]).map(b => b[0]);
    if (wasRead.length) window.folioCI?.markRead(wasRead);
    if (wasUnread.length) window.folioCI?.markUnread?.(wasUnread);
    StorageEngine.save();
    window.renderNotificationsModal();
    renderNotifBadge();
  };
}

// Remove alerts: hidden at once, with a few seconds to undo, then gone for good. Trade alerts are deleted
// from the database; the rest are remembered on this device (a condition that changes comes back as new).
const UNDO_MS = 8000;
async function commitRemoval(ids) {
  const live = ids.filter(id => pendingRemoval.has(id));
  if (!live.length) return;
  live.forEach(id => { clearTimeout(alertInbox.timers.get(id)); alertInbox.timers.delete(id); });
  const ok = await (window.folioCI?.removeAlerts?.(live) ?? true);
  live.forEach(id => pendingRemoval.delete(id));
  if (!ok) {
    window.showToast("Couldn't remove those alerts. Try again.", 'error');
  } else {
    const now = new Date().toISOString();
    live.filter(id => !String(id).startsWith('ci-')).forEach(id => { state.dismissedAlerts[id] = now; });
    StorageEngine.save();
  }
  if (state.activeTab === 'alerts') window.renderNotificationsModal();
  renderNotifBadge();
}
window.removeAlerts = function removeAlerts(ids) {
  ids = ids.filter(id => !pendingRemoval.has(id));
  if (!ids.length) return;
  ids.forEach(id => { pendingRemoval.add(id); alertInbox.sel.delete(id); });
  const timer = setTimeout(() => commitRemoval(ids), UNDO_MS);
  ids.forEach(id => alertInbox.timers.set(id, timer));
  window.renderNotificationsModal();
  renderNotifBadge();
  window.showToast(ids.length === 1 ? 'Alert removed.' : `${ids.length} alerts removed.`, 'info', { label: 'Undo', run: () => {
    clearTimeout(timer);
    ids.forEach(id => { pendingRemoval.delete(id); alertInbox.timers.delete(id); });
    window.renderNotificationsModal();
    renderNotifBadge();
  } });
};
// Leaving the page: finish any removal still waiting on its Undo.
window.addEventListener('pagehide', () => { if (pendingRemoval.size) commitRemoval([...pendingRemoval]); });

function bindAlertsInbox() {
  const list = document.getElementById('notif-list');
  const current = () => computeNotifications(computePortfolio());
  const shownIds = () => [...list.querySelectorAll('[data-alert-row]')].map(r => r.dataset.alertRow);
  list.addEventListener('change', (e) => {
    const c = e.target.closest('[data-alert-check]');
    if (c) { if (c.checked) alertInbox.sel.add(c.dataset.alertCheck); else alertInbox.sel.delete(c.dataset.alertCheck); return window.renderNotificationsModal(); }
    if (e.target.closest('[data-alert-all]')) {
      const ids = shownIds();
      if (alertInbox.sel.size === ids.length) alertInbox.sel.clear(); else ids.forEach(id => alertInbox.sel.add(id));
      window.renderNotificationsModal();
    }
  });
  list.addEventListener('click', (e) => {
    const f = e.target.closest('[data-alert-filter]');
    if (f) { alertInbox.filter = f.dataset.alertFilter; alertInbox.sel.clear(); return window.renderNotificationsModal(); }
    const o = e.target.closest('[data-alert-open]');
    if (o) return window.handleNotifAction(o.dataset.alertOpen, o.dataset.tab);
    const b = e.target.closest('[data-alert-act]');
    if (!b) return;
    const sel = [...alertInbox.sel];
    const many = (n, verb) => `${n === 1 ? '1 alert' : `${n} alerts`} ${verb}.`;
    switch (b.dataset.alertAct) {
      case 'research': return window.openStockModal(b.dataset.id);
      case 'read-one': return setAlertsRead([b.dataset.id], true);
      case 'unread-one': return setAlertsRead([b.dataset.id], false);
      case 'remove-one': return window.removeAlerts([b.dataset.id]);
      case 'read-sel': { const undo = setAlertsRead(sel, true); alertInbox.sel.clear(); window.renderNotificationsModal(); return window.showToast(many(sel.length, 'marked read'), 'info', { label: 'Undo', run: undo }); }
      case 'unread-sel': { const undo = setAlertsRead(sel, false); alertInbox.sel.clear(); window.renderNotificationsModal(); return window.showToast(many(sel.length, 'marked unread'), 'info', { label: 'Undo', run: undo }); }
      case 'remove-sel': return window.removeAlerts(sel);
      case 'read-all': { const ids = current().filter(a => !state.readAlerts.has(a.id)).map(a => a.id); const undo = setAlertsRead(ids, true); updateAll(); return window.showToast(many(ids.length, 'marked read'), 'info', { label: 'Undo', run: undo }); }
      case 'remove-read': return window.removeAlerts(current().filter(a => state.readAlerts.has(a.id)).map(a => a.id));
    }
  });
}

window.openNotificationsModal = function openNotificationsModal() {
  if (state.activeTab !== 'alerts') window.switchTab('alerts');
};

window.runMarketDiagnostics = async function runMarketDiagnostics() {
  const setStatus = (id, text, cls) => {
    const el = document.getElementById(id);
    if (el) {
      el.textContent = text;
      el.className = `font-mono font-semibold ${cls}`;
    }
  };
  setStatus('diag-local-status', 'Probing…', 'text-amber-400');
  setStatus('diag-edge-md-status', 'Probing…', 'text-amber-400');
  setStatus('diag-edge-sq-status', 'Probing…', 'text-amber-400');

  const t0 = performance.now();
  try {
    const r = await fetch('/api/health');
    const j = r.ok ? await r.json().catch(() => null) : null;
    if (j && j.ok) setStatus('diag-local-status', `OK (${Math.round(performance.now() - t0)}ms)`, 'text-emerald-500');
    else setStatus('diag-local-status', 'Unavailable', 'text-slate-400');
  } catch {
    setStatus('diag-local-status', 'Offline', 'text-slate-400');
  }

  const t1 = performance.now();
  try {
    const r = await fetch(`${MARKET_DATA_FUNCTION_URL}?action=health`, { headers: MarketClient.getAuthHeaders() });
    if (r.ok) setStatus('diag-edge-md-status', `OK (${Math.round(performance.now() - t1)}ms)`, 'text-emerald-500');
    else setStatus('diag-edge-md-status', `HTTP ${r.status}`, 'text-amber-400');
  } catch {
    setStatus('diag-edge-md-status', 'Unreachable', 'text-slate-400');
  }

  const t2 = performance.now();
  try {
    const r = await fetch(STOCK_QUOTES_FUNCTION_URL, {
      method: 'POST',
      headers: MarketClient.getAuthHeaders(),
      body: JSON.stringify({ tickers: ['AAPL'] })
    });
    if (r.ok) setStatus('diag-edge-sq-status', `OK (${Math.round(performance.now() - t2)}ms)`, 'text-emerald-500');
    else setStatus('diag-edge-sq-status', `HTTP ${r.status}`, 'text-amber-400');
  } catch {
    setStatus('diag-edge-sq-status', 'Unreachable', 'text-slate-400');
  }

  setStatus('diag-finnhub-status', `${Number(state.settings.rfRate).toFixed(2)}%`, 'text-slate-300');
};

window.openMembershipModal = function openMembershipModal() {
  if (!accountPlan.isAdmin) { window.switchTab('membership'); return; }
  if (state.activeTab !== 'workspace') window.switchTab('workspace');
  window.runMarketDiagnostics();
};

window.renderCreatorPreview = function renderCreatorPreview() {
  const pData = computePortfolio();
  const bio = document.getElementById('creator-bio').value || state.profile.bio;
  const tagsStr = document.getElementById('creator-tags').value || state.profile.tags;
  const verified = document.getElementById('creator-verified-toggle').checked;
  state.profile.bio = bio;
  state.profile.tags = tagsStr;
  state.profile.verifiedBadge = verified;
  StorageEngine.save();

  const tags = tagsStr.split(',').map(s => s.trim()).filter(Boolean).slice(0, 5);
  const top = [...pData.selectedOpen].sort((a, b) => b.weight - a.weight).slice(0, 5);
  const portName = document.getElementById('input-portfolio-name').value || DEFAULT_NAME;

  document.getElementById('creator-preview-card').innerHTML = `
    <div class="flex items-center justify-between gap-2">
      <div>
        <div class="font-bold text-sm text-white">${escapeHtml(state.profile.displayName || 'Your name')} <span class="text-slate-400 font-mono text-xs">${escapeHtml(state.profile.handle)}</span></div>
        <div class="text-[11px] text-slate-300 font-semibold">${escapeHtml(portName)}</div>
      </div>
    </div>
    <p class="text-[11px] text-slate-300 leading-relaxed">${escapeHtml(bio)}</p>
    <div class="flex flex-wrap gap-1.5">${tags.map(t => `<span class="px-2 py-0.5 rounded-md bg-white/10 text-[11px] text-slate-200">${escapeHtml(t)}</span>`).join('')}</div>
    <div class="grid grid-cols-3 gap-2 pt-2 border-t border-slate-800 text-[11px] font-mono">
      <div><span class="text-slate-400 block text-[11px]">Total Return</span><span class="font-bold text-emerald-400">${fmtPct(pData.totalReturnPct, true)}</span></div>
      <div><span class="text-slate-400 block text-[11px]">Annualized</span><span class="font-bold text-white">${pData.annualizedReturnPct == null ? '—' : fmtPct(pData.annualizedReturnPct, true)}</span></div>
      <div><span class="text-slate-400 block text-[11px]">Top holdings</span><span class="font-bold">${top.map(h => h.ticker).slice(0, 3).join(', ') || '—'}</span></div>
    </div>
  `;
};

window.openCreatorModal = function openCreatorModal() {
  document.getElementById('creator-bio').value = state.profile.bio || '';
  document.getElementById('creator-tags').value = state.profile.tags || '';
  document.getElementById('creator-verified-toggle').checked = state.profile.verifiedBadge !== false;
  window.renderCreatorPreview();
  document.getElementById('creator-modal').classList.remove('hidden');
};

// =========================================================================
// 5B. MARKETS OVERVIEW, SCREENER & FULL-PAGE STOCK RESEARCH
// =========================================================================
const INDEX_FUNDS = [['SPY', 'S&P 500'], ['QQQ', 'Nasdaq-100'], ['DIA', 'Dow 30'], ['IWM', 'Russell 2000'], ['TLT', '20Y+ Treasuries'], ['GLD', 'Gold'], ['BTC-USD', 'Bitcoin']];
const SECTOR_FUNDS = [['XLK', 'Technology'], ['XLC', 'Communication'], ['XLY', 'Consumer Disc.'], ['XLF', 'Financials'], ['XLI', 'Industrials'], ['XLV', 'Health Care'], ['XLP', 'Consumer Staples'], ['XLE', 'Energy'], ['XLB', 'Materials'], ['XLRE', 'Real Estate'], ['XLU', 'Utilities']];
const pctText = (v, digits = 2) => v == null || !Number.isFinite(v) ? '—' : `${v >= 0 ? '+' : ''}${(v * 100).toFixed(digits)}%`;
const toneCls = (v) => v == null || !Number.isFinite(v) ? 'fx-muted' : (v >= 0 ? 'fx-up' : 'fx-down');
const fmtBig = (n) => n >= 1e9 ? `${(n / 1e9).toFixed(2)}B` : n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${(n / 1e3).toFixed(0)}K` : String(Math.round(n || 0));
// Bar intervals each chart range offers. Weekly and monthly bars need enough of them to be worth drawing.
const RANGE_INTERVALS = { '1mo': ['1d'], '3mo': ['1d', '1wk'], '6mo': ['1d', '1wk'], ytd: ['1d', '1wk'], '1y': ['1d', '1wk'], '2y': ['1d', '1wk', '1mo'], '5y': ['1d', '1wk', '1mo'] };
const INTERVAL_UNIT = { '1d': 'trading days', '1wk': 'weeks', '1mo': 'months' };
// The interval to use: the one the person picked if this range offers it, else the range's default.
const chartInterval = (range, picked) => (RANGE_INTERVALS[range] || ['1d']).includes(picked) ? picked : (range === '5y' ? '1wk' : '1d');
// Mark the interval buttons: pressed for the one in use, disabled where the range doesn't offer it.
function syncIntervalButtons(el, range, current, attr = 'v') {
  const ok = RANGE_INTERVALS[range] || ['1d'];
  el.querySelectorAll(`button[data-${attr}]`).forEach(b => {
    const v = b.dataset[attr];
    b.disabled = !ok.includes(v);
    b.title = b.disabled ? 'Too few bars at this range' : '';
    b.setAttribute('aria-pressed', String(v === current));
  });
}
// Roll daily bars up into weekly (Monday-based) or monthly bars. Each bar keeps its first trading day as
// date and its last as end, so trades and dividends land in the bar that contains them.
function aggregateBars(bars, interval) {
  if (interval === '1d') return bars.map(b => ({ ...b, end: b.date }));
  const keyOf = interval === '1mo' ? (d) => d.slice(0, 7) : (d) => { const t = new Date(`${d}T00:00:00Z`); t.setUTCDate(t.getUTCDate() - ((t.getUTCDay() + 6) % 7)); return t.toISOString().slice(0, 10); };
  const out = [];
  let cur = null, key = null;
  bars.forEach(b => {
    const k = keyOf(b.date);
    if (k !== key) { key = k; cur = { ...b, end: b.date, volume: b.volume || 0 }; out.push(cur); return; }
    cur.high = Math.max(cur.high, b.high); cur.low = Math.min(cur.low, b.low);
    cur.close = b.close; cur.adjClose = b.adjClose; cur.end = b.date; cur.volume += b.volume || 0;
  });
  return out;
}

const pressGroup = (el, value) => el.querySelectorAll('button[data-v]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.v === value)));

function sparkSvg(closes, w = 96, h = 28) {
  if (!closes || closes.length < 2) return '';
  const lo = Math.min(...closes), hi = Math.max(...closes);
  const pts = closes.map((c, i) => `${(i / (closes.length - 1) * w).toFixed(1)},${(h - 2 - (hi > lo ? (c - lo) / (hi - lo) : .5) * (h - 4)).toFixed(1)}`).join(' ');
  const up = closes[closes.length - 1] >= closes[0];
  return `<svg viewBox="0 0 ${w} ${h}" width="100%" height="${h}" preserveAspectRatio="none" aria-hidden="true" class="${up ? 'fx-up' : 'fx-down'}"><polyline points="${pts}" fill="none" stroke="currentColor" stroke-width="1.6" vector-effect="non-scaling-stroke"/></svg>`;
}

// --- Markets overview ---
let mkSectorKey = 'd1';
let mkMetrics = null;
let mkLoading = null;

function drawMarketOverview() {
  const idx = document.getElementById('mk-indices');
  const sec = document.getElementById('mk-sectors');
  if (!mkMetrics) {
    idx.innerHTML = INDEX_FUNDS.map(([s, n]) => `<div class="fx-card p-3 h-[118px]"><div class="text-[11px] fx-muted">${escapeHtml(n)}</div><div class="font-mono text-xs mt-1 fx-muted">Loading ${s}</div></div>`).join('');
    sec.innerHTML = skeletonHtml('lines', 5);
    return;
  }
  idx.innerHTML = INDEX_FUNDS.map(([s, n]) => {
    const r = mkMetrics[s];
    return `<button type="button" data-sym="${s}" class="fx-card p-3 text-left hover:!border-slate-400 dark:hover:!border-slate-500 transition-colors">
      <div class="text-[11px] fx-muted truncate">${escapeHtml(n)}</div>
      <div class="font-mono font-bold text-sm text-slate-900 dark:text-white mt-0.5">${r ? fmtPx(r.m.price) : '—'}</div>
      <div class="font-mono text-[11px] font-semibold ${toneCls(r?.m.d1)}">${r ? `${pctText(r.m.d1)} 1D` : 'Unavailable'}</div>
      <div class="mt-1.5" title="Last 30 trading days">${r ? sparkSvg(r.closes) : ''}</div><div class="text-[11px] fx-muted">30 trading days</div>
    </button>`;
  }).join('');
  const rows = SECTOR_FUNDS.map(([s, n]) => ({ s, n, v: mkMetrics[s]?.m[mkSectorKey] }))
    .filter(r => Number.isFinite(r.v)).sort((a, b) => b.v - a.v);
  if (!rows.length) { sec.innerHTML = `<div class="py-8">${noPricesHtml()}</div>`; return; }
  const max = Math.max(...rows.map(r => Math.abs(r.v)), 0.001);
  sec.innerHTML = rows.map(r => {
    const w = Math.abs(r.v) / max * 50;
    const bar = r.v >= 0 ? `left:50%;width:${w}%;border-radius:0 4px 4px 0` : `right:50%;width:${w}%;border-radius:4px 0 0 4px`;
    return `<button type="button" data-sym="${r.s}" class="w-full grid grid-cols-[104px_1fr_64px] sm:grid-cols-[150px_1fr_72px] items-center gap-3 py-1 px-1 rounded-lg hover:bg-slate-500/10 text-xs text-left">
      <span class="truncate text-slate-700 dark:text-slate-200">${escapeHtml(r.n)} <span class="font-mono text-[11px] fx-muted">${r.s}</span></span>
      <span class="relative h-3.5"><span class="absolute left-1/2 -top-1 -bottom-1 w-px bg-slate-300 dark:bg-slate-700"></span><span class="absolute inset-y-0 ${r.v >= 0 ? 'bg-emerald-600' : 'bg-rose-500'}" style="${bar}"></span></span>
      <span class="font-mono font-semibold text-right ${toneCls(r.v)}">${pctText(r.v)}</span>
    </button>`;
  }).join('');
}

async function renderMarketOverview() {
  drawMarketOverview();
  if (mkMetrics || mkLoading) return;
  mkLoading = (async () => {
    const syms = [...INDEX_FUNDS, ...SECTOR_FUNDS].map(x => x[0]);
    const hist = await MarketClient.fetchHistory(syms, '1y', '1d');
    const out = {};
    syms.forEach(s => { if (isRealSeries(hist[s])) out[s] = { m: computeSeriesMetrics(hist[s]), closes: hist[s].bars.slice(-30).map(b => b.close) }; });
    mkMetrics = out;
    drawMarketOverview();
    // Leave a failed load retryable on the next visit.
    if (!Object.keys(out).length) mkMetrics = null;
  })().finally(() => { mkLoading = null; });
  return mkLoading;
}

// --- Screener ---
const SC = { preset: 'all', text: '', sector: '', minRet: null, sort: 'y1', dir: -1, rows: new Map(), failed: new Set(), loading: false };
const SC_COLS = [
  ['symbol', 'Security'], ['price', 'Price'], ['d1', '1D'], ['m1', '1M'], ['ytd', 'YTD'], ['y1', '1Y'],
  ['yield', 'Yield'], ['vol', 'Volatility'], ['pos52', '52-week range'], [null, '30 days'], [null, '']
];
const SC_PRESETS = {
  all: () => true,
  'near-high': r => r.pos52 >= 0.9,
  'near-low': r => r.pos52 <= 0.15,
  income: r => r.yield >= 0.03,
  calm: r => r.vol != null && r.vol <= 0.2,
  trend: r => r.sma200 != null && r.price > r.sma200,
  held: r => sharesHeldOn(r.symbol) > 1e-9,
  watch: r => state.watchlist.some(w => w.ticker === r.symbol)
};
const screenerUniverse = () => [...new Set([...SCREENER_CATALOG, ...window.getTrackedTickers()])];

function screenerRows() {
  const q = SC.text.toLowerCase();
  const rows = [...SC.rows.values()].filter(r =>
    SC_PRESETS[SC.preset](r)
    && (!q || r.symbol.toLowerCase().includes(q) || getMeta(r.symbol).name.toLowerCase().includes(q))
    && (!SC.sector || getMeta(r.symbol).sector === SC.sector)
    && (SC.minRet == null || (r.y1 != null && r.y1 * 100 >= SC.minRet)));
  const k = SC.sort;
  return rows.sort((a, b) => {
    if (k === 'symbol') return SC.dir * a.symbol.localeCompare(b.symbol);
    if (a[k] == null || b[k] == null) return (a[k] == null) - (b[k] == null);
    return SC.dir * (a[k] - b[k]);
  });
}

function drawScreener() {
  document.getElementById('sc-presets').querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.v === SC.preset)));
  document.getElementById('sc-head').innerHTML = `<tr>${SC_COLS.map(([k, label]) => k
    ? `<th scope="col" class="py-2.5 px-3 whitespace-nowrap" aria-sort="${SC.sort === k ? (SC.dir > 0 ? 'ascending' : 'descending') : 'none'}"><button type="button" data-sort="${k}" class="font-semibold hover:text-slate-900 dark:hover:text-white">${label}${SC.sort === k ? (SC.dir > 0 ? ' ↑' : ' ↓') : ''}</button></th>`
    : `<th scope="col" class="py-2.5 px-3 font-semibold">${label || '<span class="sr-only">Watch</span>'}</th>`).join('')}</tr>`;
  const rows = screenerRows();
  const total = screenerUniverse().length;
  document.getElementById('sc-status').textContent = SC.loading
    ? `Loading price history: ${SC.rows.size + SC.failed.size} of ${total}`
    : `${rows.length} of ${SC.rows.size} securities match${SC.failed.size ? `. Price history unavailable for ${SC.failed.size}.` : '.'}`;
  document.getElementById('sc-body').innerHTML = rows.map(r => {
    const m = getMeta(r.symbol), on = state.watchlist.some(w => w.ticker === r.symbol), e = escapeHtml(r.symbol);
    const num = (v) => `<td class="py-2.5 px-3 font-mono whitespace-nowrap ${toneCls(v)}">${pctText(v, 1)}</td>`;
    return `<tr class="hover:bg-slate-500/5">
      <td class="py-2.5 px-3"><button type="button" data-sym="${e}" class="text-left"><span class="font-bold font-mono text-slate-900 dark:text-white hover:text-slate-900 dark:hover:text-white">${e}</span><span class="block text-[11px] fx-muted max-w-[190px] truncate">${escapeHtml(m.name)}</span></button></td>
      <td class="py-2.5 px-3 font-mono font-semibold">${fmtPx(r.price)}</td>${num(r.d1)}${num(r.m1)}${num(r.ytd)}${num(r.y1)}
      <td class="py-2.5 px-3 font-mono">${r.yield > 0 ? (r.yield * 100).toFixed(2) + '%' : '—'}</td>
      <td class="py-2.5 px-3 font-mono">${r.vol != null ? (r.vol * 100).toFixed(0) + '%' : '—'}</td>
      <td class="py-2.5 px-3 min-w-[110px]" title="${fmtPx(r.lo)} to ${fmtPx(r.hi)}"><div class="h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 relative"><span class="absolute -top-0.5 w-2.5 h-2.5 rounded-full bg-slate-700 dark:bg-slate-200 ring-2 ring-white dark:ring-slate-900" style="left:calc(${(r.pos52 * 100).toFixed(0)}% - 5px)"></span></div></td>
      <td class="py-2.5 px-3 w-24 min-w-[80px]">${sparkSvg(r.closes, 80, 24)}</td>
      <td class="py-2.5 px-3"><button type="button" data-watch="${e}" aria-label="${on ? 'Stop watching' : 'Watch'} ${e}" aria-pressed="${on}" class="btn btn-icon btn-sm !border-transparent">${starIcon(on)}</button></td>
    </tr>`;
  }).join('') || `<tr><td colspan="${SC_COLS.length}" class="py-10 text-center fx-muted">${SC.loading ? 'Loading…' : 'Nothing matches. Loosen a filter or reset.'}</td></tr>`;
}

async function renderScreener() {
  drawScreener();
  const todo = screenerUniverse().filter(s => !SC.rows.has(s) && !SC.failed.has(s));
  if (SC.loading || !todo.length) return;
  SC.loading = true;
  drawScreener();
  for (let i = 0; i < todo.length; i += 12) {
    const batch = todo.slice(i, i + 12);
    const hist = await MarketClient.fetchHistory(batch, '1y', '1d');
    batch.forEach(s => {
      if (!isRealSeries(hist[s])) { SC.failed.add(s); return; }
      const m = computeSeriesMetrics(hist[s]);
      SC.rows.set(s, { symbol: s, ...m, yield: m.price > 0 ? m.ttmDiv / m.price : 0, closes: hist[s].bars.slice(-30).map(b => b.close) });
    });
    if (state.activeTab === 'screener') drawScreener();
  }
  SC.loading = false;
  if (state.activeTab === 'screener') drawScreener();
}

// --- Research page ---
const RS = {
  sym: null, range: '1y', interval: null, type: 'candle', pane: 'volume', table: false, side: 'Buy', dollars: false,
  ov: { sma20: false, sma50: true, sma200: true, bb: false, log: false, trades: true, divs: true },
  compare: [], bars: [], daily: null, metrics: null, real: false, asked: false, cursor: null, seq: 0, view: null
};
const rsEl = (id) => document.getElementById('rs-' + id);

const rollingMean = (v, n) => { let s = 0; return v.map((x, i) => { s += x; if (i >= n) s -= v[i - n]; return i >= n - 1 ? s / n : null; }); };
function emaSeries(v, n) { const k = 2 / (n + 1); let e = null; return v.map(x => { if (x == null) return null; e = e == null ? x : x * k + e * (1 - k); return e; }); }
function rsiSeries(c, n = 14) {
  let g = 0, l = 0;
  return c.map((x, i) => {
    if (!i) return null;
    const d = x - c[i - 1], up = Math.max(d, 0), dn = Math.max(-d, 0);
    if (i <= n) { g += up / n; l += dn / n; if (i < n) return null; }
    else { g = (g * (n - 1) + up) / n; l = (l * (n - 1) + dn) / n; }
    return g + l === 0 ? 50 : 100 * g / (g + l);
  });
}
function computeIndicators(bars) {
  const c = bars.map(b => b.close);
  const mid = rollingMean(c, 20);
  const sd = mid.map((m, i) => m == null ? null : Math.sqrt(c.slice(i - 19, i + 1).reduce((s, x) => s + (x - m) ** 2, 0) / 20));
  const e12 = emaSeries(c, 12), e26 = emaSeries(c, 26);
  const macd = c.map((_, i) => i >= 25 ? e12[i] - e26[i] : null);
  const signal = emaSeries(macd, 9).map((v, i) => i >= 33 ? v : null);
  return { sma20: mid, sma50: rollingMean(c, 50), sma200: rollingMean(c, 200), up: mid.map((m, i) => m == null ? null : m + 2 * sd[i]), lo: mid.map((m, i) => m == null ? null : m - 2 * sd[i]), rsi: rsiSeries(c), macd, signal };
}

window.openStock = function openStock(ticker, { push = true } = {}) {
  const sym = String(ticker || '').toUpperCase().replace(/[^A-Z0-9.\-^]/g, '');
  if (!sym) return;
  if (sym !== RS.sym) { RS.sym = sym; RS.compare = []; RS.cursor = null; RS.metrics = null; RS.daily = null; RS.real = false; RS.bars = []; RS.raw = []; RS.view = null; rsEl('qty').value = ''; rsEl('px').value = ''; }
  rememberTicker(sym);
  document.getElementById('stock-modal').classList.add('hidden');
  window.switchTab('research', { push });
  window.scrollTo({ top: document.getElementById('workspace-tabs').getBoundingClientRect().top + window.scrollY - 80 });
};

function drawRsHeader() {
  const sym = RS.sym, m = getMeta(sym), held = sharesHeldOn(sym), watching = state.watchlist.find(w => w.ticker === sym);
  const px = m.live ? m.price : (RS.real ? RS.metrics.price : null);
  const prev = m.live ? m.prevClose : null;
  const chg = m.live && Number.isFinite(m.dayChangePct) ? m.dayChangePct / 100 : (RS.real ? RS.metrics.d1 : null);
  rsEl('sym').textContent = sym;
  rsEl('name').textContent = m.name === `${sym} Equity` ? '' : m.name;
  rsEl('badges').innerHTML = [m.placeholder ? null : m.sector, m.placeholder ? null : m.exchange, held > 1e-9 ? `${fmtNum(held)} shares held` : null]
    .filter(Boolean).map(t => `<span class="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-slate-500/10 text-slate-600 dark:text-slate-300">${escapeHtml(t)}</span>`).join('');
  rsEl('price').textContent = px ? fmtPx(px) : '—';
  const dollars = chg == null || !px ? null : (prev ? px - prev : px - px / (1 + chg));
  rsEl('change').textContent = chg == null ? '' : `${dollars >= 0 ? '+' : ''}${fmtPx(dollars)} (${pctText(chg)}) today`;
  rsEl('change').className = `text-sm font-mono font-semibold ${toneCls(chg)}`;
  rsEl('asof').textContent = m.live && m.quoteAt ? `Quote ${new Date(m.quoteAt).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}` : (RS.real ? `Close ${fullDate(RS.daily.bars[RS.daily.bars.length - 1].date)}` : '');
  rsEl('watch').innerHTML = `${starIcon(watching)}${watching ? 'Watching' : 'Watch'}`;
  rsEl('watch').setAttribute('aria-pressed', String(Boolean(watching)));
  if (document.activeElement !== rsEl('al-low')) rsEl('al-low').value = watching?.targetPrice || '';
  if (document.activeElement !== rsEl('al-high')) rsEl('al-high').value = watching?.alertAbove || '';
  if (px && !rsEl('px').value) rsEl('px').value = px.toFixed(2);
  rsEl('recents').innerHTML = `<span class="text-[11px] fx-muted">Recent</span>` + state.recents.filter(s => s !== sym).slice(0, 6).map(s => `<button type="button" data-sym="${escapeHtml(s)}" class="fx-chip font-mono">${escapeHtml(s)}</button>`).join('');
  rsEl('recents').classList.toggle('hidden', state.recents.length < 2);
  drawRsTicket();
}

function drawRsStats() {
  const m = RS.metrics, meta = getMeta(RS.sym);
  const tiles = [['1 week', m?.w1], ['1 month', m?.m1], ['3 months', m?.m3], ['6 months', m?.m6], ['YTD', m?.ytd], ['1 year', m?.y1]];
  rsEl('returns').innerHTML = tiles.map(([k, v]) => `<div class="fx-card px-3 py-2.5"><div class="text-[11px] fx-muted">${k}</div><div class="font-mono font-bold text-sm mt-0.5 ${toneCls(v)}">${pctText(v)}</div></div>`).join('');
  const px = meta.live ? meta.price : m?.price;
  const usd = (v) => Number.isFinite(v) && v > 0 ? fmtUSD(v) : '—';
  const last = RS.real ? RS.daily.bars[RS.daily.bars.length - 1] : null;
  const rows = !m ? [] : [
    ['Day range', `${usd(last.low)} – ${usd(last.high)}`],
    ['52-week range', `${usd(m.lo)} – ${usd(m.hi)}`],
    ['Volume', last.volume ? fmtBig(last.volume) : '—'],
    ['Average volume (30 days)', m.avgVol ? fmtBig(m.avgVol) : '—'],
    ['Dividends (12 months)', m.ttmDiv > 0 ? `${fmtPx(m.ttmDiv)} per share` : 'None'],
    ['Dividend yield', m.ttmDiv > 0 ? `${(m.ttmDiv / px * 100).toFixed(2)}%` : '—'],
    ['Volatility (1 year)', m.vol != null ? `${(m.vol * 100).toFixed(1)}%` : '—'],
    ['Beta vs SPY (1 year)', m.beta != null ? m.beta.toFixed(2) : '—'],
    ['Largest drop (1 year)', `${(m.maxDD * 100).toFixed(1)}%`],
    ['vs 50-day average', m.sma50 ? pctText(px / m.sma50 - 1, 1) : '—'],
    ['vs 200-day average', m.sma200 ? pctText(px / m.sma200 - 1, 1) : '—'],
    ['RSI (14)', (() => { const r = rsiSeries(RS.daily.bars.map(b => b.close)).at(-1); return r == null ? '—' : r.toFixed(0); })()]
  ];
  rsEl('stats').innerHTML = rows.length ? rows.map(([k, v]) => `<div class="fx-stat"><dt>${k}</dt><dd>${v}</dd></div>`).join('') : `<div class="py-4 text-xs fx-muted">${RS.asked ? 'These need price history.' : 'Loading…'}</div>`;
}

function reloadStock() { MarketClient.expireHistory(RS.sym); renderResearch(true); }
async function renderResearch(force = false) {
  if (!RS.sym) RS.sym = state.recents[0] || computePortfolio().openHoldings[0]?.ticker || 'SPY';
  const sym = RS.sym, seq = ++RS.seq;
  const fresh = () => seq === RS.seq && state.activeTab === 'research';
  document.title = `${sym} · Folio`;
  rsEl('notes').value = state.notes[sym] || '';
  rsEl('notes-status').textContent = '';
  if (!rsEl('date').value) rsEl('date').value = TODAY_STR;
  ['range', 'type', 'pane'].forEach(k => pressGroup(rsEl(k), RS[k]));
  if (!RS.bars.length) RS.asked = false;
  drawRsHeader();
  drawRsStats();
  drawStockOwners(sym);
  loadStockOwners(sym);
  rsEl('notfound').classList.add('hidden');
  rsEl('body').classList.remove('hidden');
  rsEl('chart').classList.add('is-loading');
  if (!RS.bars.length) rsEl('chart').innerHTML = '<div class="fx-skel h-[420px] !rounded-xl" role="status" aria-label="Loading price history"></div>';

  const meta = getMeta(sym);
  const stale = force || !meta.live || Date.now() - (meta.syncedAt || 0) > 60_000;
  const quoteJob = stale ? MarketClient.fetchQuotes([sym], { silent: !force }) : Promise.resolve();
  const daily = await MarketClient.fetchHistory([sym, 'SPY'], '2y', '1d');
  // Five years of daily bars only when that range is open; weekly and monthly bars are rolled up from them.
  const long = RS.range === '5y' ? await MarketClient.fetchHistory([sym], '5y', '1d') : null;
  if (!fresh()) return;
  RS.daily = daily[sym];
  RS.real = isRealSeries(RS.daily);
  RS.metrics = RS.real ? computeSeriesMetrics(RS.daily, daily.SPY) : null;
  if (!RS.real) {
    await quoteJob;
    if (!fresh()) return;
    if (getMeta(sym).placeholder) {
      rsEl('body').classList.add('hidden');
      rsEl('notfound').classList.remove('hidden');
      rsEl('notfound-title').textContent = `No data found for ${sym}`;
      state.recents = state.recents.filter(t => t !== sym);
      StorageEngine.save();
      return;
    }
  }
  const source = long && isRealSeries(long[sym]) ? long[sym] : RS.daily;
  RS.asked = true;
  RS.raw = source?.bars || [];
  RS.rawSpan = long ? '5y' : '2y';
  rsRollUp();
  RS.divs = source?.dividends || [];
  drawRsHeader();
  drawRsStats();
  await drawRsChart();
  if (!fresh()) return;
  rsEl('chart').classList.remove('is-loading');
  drawRsMonthly(sym, fresh);
  drawRsPeers(sym, fresh);
}

function rsRollUp() {
  const iv = chartInterval(RS.range, RS.interval);
  syncIntervalButtons(rsEl('interval'), RS.range, iv);
  if (RS.bars.length && RS.barsInterval === iv && RS.barsFrom === RS.raw) return;
  RS.bars = aggregateBars(RS.raw, iv);
  RS.barsInterval = iv; RS.barsFrom = RS.raw;
  RS.ind = computeIndicators(RS.bars);
}

function rsWindow() {
  const bars = RS.bars, end = bars[bars.length - 1].date;
  const from = { '1mo': shiftDate(end, { months: -1 }), '3mo': shiftDate(end, { months: -3 }), '6mo': shiftDate(end, { months: -6 }), ytd: `${Number(end.slice(0, 4)) - 1}-12-31`, '1y': shiftDate(end, { years: -1 }), '2y': shiftDate(end, { years: -2 }), '5y': shiftDate(end, { years: -5 }) }[RS.range];
  if (!from) return 0;
  const at = bars.findIndex(b => b.date >= from);
  // Year-to-date is measured from the prior year's final close.
  return Math.max(0, RS.range === 'ytd' && at > 0 && bars[at].date > from ? at - 1 : at);
}

async function drawRsChart() {
  const host = rsEl('chart');
  if (!RS.bars.length) {
    if (!RS.asked) return; // still loading
    RS.view = null;
    ['legend', 'readout', 'table'].forEach(k => { rsEl(k).textContent = ''; });
    rsEl('table').classList.add('hidden');
    host.innerHTML = `<div class="h-[320px]">${noPricesHtml(`Prices for ${RS.sym} aren’t loading right now.`)}</div>`;
    return;
  }
  const start = rsWindow(), view = RS.bars.slice(start), n = view.length;
  const comparing = RS.compare.length > 0;
  let others = {};
  if (comparing) {
    const sym = RS.sym;
    const h = await MarketClient.fetchHistory(RS.compare, RS.range === '5y' ? '5y' : '2y', '1d');
    if (RS.sym !== sym || state.activeTab !== 'research') return;
    RS.compare.forEach(s => { if (isRealSeries(h[s])) others[s] = view.map(b => closeOnOrBefore(h[s].bars, b.end || b.date)); });
    const gone = RS.compare.filter(s => !others[s]);
    if (gone.length) { RS.compare = RS.compare.filter(s => others[s]); window.showToast(`No price history for ${gone.join(', ')}.`, 'error'); return drawRsChart(); }
  }
  const dark = document.documentElement.classList.contains('dark');
  const ink = { grid: dark ? '#1e293b' : '#e2e8f0', text: dark ? '#94a3b8' : '#64748b', surface: dark ? '#0f1621' : '#ffffff', up: dark ? '#10b981' : '#059669', down: dark ? '#f43f5e' : '#e11d48', main: dark ? '#34d399' : '#1e7e4f' };
  const W = host.clientWidth || 800, H = 320, P = 96, gap = 18, M = { t: 10, r: 62, b: 22, l: 6 };
  const iw = Math.max(80, W - M.l - M.r);
  const x = d3.scaleLinear().domain([-0.5, n - 0.5]).range([0, iw]);
  const seriesSyms = [RS.sym, ...RS.compare];
  const colors = seriesColors('research', seriesSyms);
  const lines = comparing ? seriesSyms.map(s => {
    const vals = s === RS.sym ? view.map(b => b.close) : others[s];
    const base = vals.find(v => v != null);
    return { s, color: colors[s], vals: vals.map(v => v == null ? null : (v / base - 1) * 100) };
  }) : [];
  const ov = RS.ov, I = {};
  Object.entries(RS.ind).forEach(([k, v]) => { I[k] = v.slice(start); });

  let lo, hi;
  if (comparing) [lo, hi] = d3.extent(lines.flatMap(l => l.vals.filter(v => v != null)));
  else {
    lo = d3.min(view, b => RS.type === 'candle' ? b.low : b.close); hi = d3.max(view, b => RS.type === 'candle' ? b.high : b.close);
    ['sma20', 'sma50', 'sma200'].filter(k => ov[k]).concat(ov.bb ? ['up', 'lo'] : []).forEach(k => I[k].forEach(v => { if (v != null) { lo = Math.min(lo, v); hi = Math.max(hi, v); } }));
  }
  const pad = (hi - lo || Math.abs(hi) || 1) * 0.06;
  const useLog = ov.log && !comparing;
  const y = (useLog ? d3.scaleLog() : d3.scaleLinear()).domain([useLog ? lo * 0.97 : lo - pad, useLog ? hi * 1.03 : hi + pad]).range([H, 0]);

  host.innerHTML = '';
  const svg = d3.select(host).append('svg').attr('width', W).attr('height', M.t + H + gap + P + M.b).style('display', 'block').attr('aria-hidden', 'true');
  const g = svg.append('g').attr('transform', `translate(${M.l},${M.t})`);
  const label = (sel) => sel.attr('fill', ink.text).attr('font-size', 11).attr('font-family', 'Inter, system-ui, sans-serif');
  const ticks = useLog ? d3.ticks(lo, hi, 5) : y.ticks(6);
  const fmtY = (v) => comparing ? `${v > 0 ? '+' : ''}${v}%` : v >= 1000 ? d3.format(',.0f')(v) : v.toFixed(hi - lo < 5 ? 2 : hi >= 100 ? 0 : 1);
  ticks.forEach(t => {
    g.append('line').attr('x2', iw).attr('y1', y(t)).attr('y2', y(t)).attr('stroke', comparing && t === 0 ? ink.text : ink.grid);
    label(g.append('text').attr('x', iw + 8).attr('y', y(t) + 3)).text(fmtY(t));
  });
  // Month or year ticks, thinned to fit.
  const iv = RS.barsInterval || '1d', unit = INTERVAL_UNIT[iv];
  const spanYears = Date.parse(view[n - 1].date) - Date.parse(view[0].date) > 330 * 86400000;
  const dayTicks = iv === '1d' && n < 30;
  let marks = [];
  view.forEach((b, i) => { if (!i) return; const a = view[i - 1].date; if (dayTicks ? i % 5 === 0 : (iv === '1mo' && spanYears ? b.date.slice(5, 7) === '01' : b.date.slice(0, 7) !== a.slice(0, 7))) marks.push(i); });
  const step = Math.ceil(marks.length / Math.max(2, Math.floor(iw / 70)));
  marks.filter((_, i) => i % step === 0).forEach(i => {
    const d = new Date(view[i].ts);
    label(g.append('text').attr('x', x(i)).attr('y', H + gap + P + 15).attr('text-anchor', x(i) < 20 ? 'start' : 'middle'))
      .text(d.toLocaleDateString('en-US', dayTicks ? { month: 'short', day: 'numeric', timeZone: 'UTC' } : spanYears || d.getUTCMonth() === 0 ? { month: 'short', year: '2-digit', timeZone: 'UTC' } : { month: 'short', timeZone: 'UTC' }));
  });

  const path = (vals, yy) => d3.line().defined(v => v != null).x((_, i) => x(i)).y(v => yy(v))(vals);
  const bw = Math.max(1, Math.min(12, iw / n * 0.66));
  const overlays = [];
  if (comparing) {
    lines.forEach(l => g.append('path').attr('d', path(l.vals, y)).attr('fill', 'none').attr('stroke', l.color).attr('stroke-width', 2));
    // Direct end labels, nudged apart when lines finish close together.
    const ends = lines.map(l => ({ l, y: y(l.vals[n - 1]) })).sort((a, b) => a.y - b.y);
    ends.forEach((e, i) => { if (i && e.y - ends[i - 1].y < 12) e.y = ends[i - 1].y + 12; });
    svg.selectAll('text').filter(function () { return Number(this.getAttribute('x')) === iw + 8; }).each(function () { if (ends.some(e => Math.abs(Number(this.getAttribute('y')) - 3 - e.y) < 11)) this.remove(); });
    ends.forEach(e => { g.append('circle').attr('cx', x(n - 1)).attr('cy', y(e.l.vals[n - 1])).attr('r', 4).attr('fill', e.l.color).attr('stroke', ink.surface).attr('stroke-width', 2); label(g.append('text').attr('x', iw + 8).attr('y', e.y + 3)).attr('fill', dark ? '#e2e8f0' : '#0f172a').attr('font-weight', 600).text(e.l.s); });
  } else {
    if (ov.bb) g.append('path').attr('fill', ink.text).attr('opacity', .13).attr('d', d3.area().defined(i => I.up[i] != null).x(i => x(i)).y0(i => y(I.lo[i])).y1(i => y(I.up[i]))(d3.range(n)));
    if (RS.type === 'candle') {
      view.forEach((b, i) => {
        const c = b.close >= b.open ? ink.up : ink.down, top = y(Math.max(b.open, b.close)), bot = y(Math.min(b.open, b.close));
        g.append('line').attr('x1', x(i)).attr('x2', x(i)).attr('y1', y(b.high)).attr('y2', y(b.low)).attr('stroke', c);
        g.append('rect').attr('x', x(i) - bw / 2).attr('y', top).attr('width', bw).attr('height', Math.max(1, bot - top)).attr('fill', c);
      });
    } else {
      g.append('path').attr('d', d3.area().x((_, i) => x(i)).y0(H).y1(b => y(b.close))(view)).attr('fill', ink.main).attr('opacity', .1);
      g.append('path').attr('d', path(view.map(b => b.close), y)).attr('fill', 'none').attr('stroke', ink.main).attr('stroke-width', 2);
    }
    const pal = dark ? SERIES_COLORS_DARK : SERIES_COLORS_LIGHT;
    [['sma20', 'SMA 20', pal[3]], ['sma50', 'SMA 50', pal[0]], ['sma200', 'SMA 200', pal[4]]].forEach(([k, name, c]) => {
      if (!ov[k]) return;
      overlays.push([name, c, I[k]]);
      g.append('path').attr('d', path(I[k], y)).attr('fill', 'none').attr('stroke', c).attr('stroke-width', 1.5);
    });
  }

  // Lower pane
  const gp = g.append('g').attr('transform', `translate(0,${H + gap})`);
  gp.append('line').attr('x2', iw).attr('stroke', ink.grid);
  const paneTick = (yy, v, t) => { gp.append('line').attr('x2', iw).attr('y1', yy(v)).attr('y2', yy(v)).attr('stroke', ink.grid); label(gp.append('text').attr('x', iw + 8).attr('y', yy(v) + 3)).text(t); };
  const c0 = view.map(b => b.close);
  let paneText;
  if (RS.pane === 'volume') {
    const yy = d3.scaleLinear().domain([0, d3.max(view, b => b.volume) || 1]).range([P, 4]);
    paneTick(yy, yy.domain()[1], fmtBig(yy.domain()[1]));
    view.forEach((b, i) => gp.append('rect').attr('x', x(i) - bw / 2).attr('width', bw).attr('y', yy(b.volume)).attr('height', P - yy(b.volume)).attr('fill', b.close >= b.open ? ink.up : ink.down).attr('opacity', .55));
    paneText = i => `Vol ${fmtBig(view[i].volume)}`;
  } else if (RS.pane === 'rsi') {
    const yy = d3.scaleLinear().domain([0, 100]).range([P, 4]);
    [30, 70].forEach(v => paneTick(yy, v, String(v)));
    gp.append('path').attr('d', path(I.rsi, yy)).attr('fill', 'none').attr('stroke', ink.main).attr('stroke-width', 1.6);
    paneText = i => `RSI ${I.rsi[i]?.toFixed(1) ?? '—'}`;
  } else if (RS.pane === 'macd') {
    const all = [...I.macd, ...I.signal].filter(v => v != null), ext = Math.max(0.01, d3.max(all, Math.abs) || 1);
    const yy = d3.scaleLinear().domain([-ext, ext]).range([P - 2, 4]);
    paneTick(yy, 0, '0');
    const pal = dark ? SERIES_COLORS_DARK : SERIES_COLORS_LIGHT;
    I.macd.forEach((v, i) => { if (v == null || I.signal[i] == null) return; const d = v - I.signal[i]; gp.append('rect').attr('x', x(i) - bw / 2).attr('width', bw).attr('y', Math.min(yy(0), yy(d))).attr('height', Math.abs(yy(d) - yy(0))).attr('fill', d >= 0 ? ink.up : ink.down).attr('opacity', .45); });
    gp.append('path').attr('d', path(I.macd, yy)).attr('fill', 'none').attr('stroke', pal[0]).attr('stroke-width', 1.5);
    gp.append('path').attr('d', path(I.signal, yy)).attr('fill', 'none').attr('stroke', pal[1]).attr('stroke-width', 1.5);
    paneText = i => `MACD ${I.macd[i]?.toFixed(2) ?? '—'}  Signal ${I.signal[i]?.toFixed(2) ?? '—'}`;
  } else {
    let peak = -Infinity;
    const dd = c0.map(c => { peak = Math.max(peak, c); return (c / peak - 1) * 100; });
    const yy = d3.scaleLinear().domain([Math.min(-1, d3.min(dd)), 0]).range([P, 4]);
    paneTick(yy, yy.domain()[0], `${yy.domain()[0].toFixed(0)}%`);
    gp.append('path').attr('d', d3.area().x((_, i) => x(i)).y0(yy(0)).y1(v => yy(v))(dd)).attr('fill', ink.down).attr('opacity', .18);
    gp.append('path').attr('d', path(dd, yy)).attr('fill', 'none').attr('stroke', ink.down).attr('stroke-width', 1.5);
    paneText = i => `Below peak ${dd[i].toFixed(1)}%`;
  }

  // Trades and dividends, on the price pane only
  let markers = null;
  const tradesAt = {};
  if (!comparing) {
    // The bar that holds this date (a weekend trade goes to the bar before it).
    const at = (date) => { if (date < view[0].date) return -1; const i = view.findIndex(b => b.date > date); return i < 0 ? n - 1 : i - 1; };
    if (ov.trades) {
      const items = [];
      state.transactions.filter(t => (t.ticker || '').toUpperCase() === RS.sym && t.date).forEach(t => {
        const i = at(t.date); if (i < 0) return;
        items.push({ t: { ...t, ticker: RS.sym }, x: x(i), yBuy: y(view[i].low) + 13, ySell: y(view[i].high) - 13, i });
        (tradesAt[i] = tradesAt[i] || []).push(t);
      });
      markers = drawTradeMarkers({
        host, g, offset: { l: M.l, t: M.t }, items, height: H, dark,
        nowPrice: () => view[n - 1].close
      });
    }
    if (ov.divs) RS.divs.forEach(d => { const i = at(d.date); if (i < 0) return; g.append('text').attr('x', x(i)).attr('y', H - 4).attr('text-anchor', 'middle').attr('font-size', 11).attr('font-weight', 700).attr('fill', ink.text).text('D').append('title').text(`Dividend ${fmtUSD(d.amount)}, ${d.date}`); });
  }

  // Legend
  const key = (name, c, sym) => `<span class="inline-flex items-center gap-1.5 text-slate-700 dark:text-slate-200"><span class="w-3 h-0.5 inline-block" style="background:${c}"></span>${escapeHtml(name)}${sym ? `<button type="button" data-uncompare="${escapeHtml(sym)}" aria-label="Remove ${escapeHtml(sym)}" class="fx-muted hover:text-rose-500 font-bold px-1">&times;</button>` : ''}</span>`;
  rsEl('legend').innerHTML = (comparing ? lines.map(l => key(l.s, l.color, l.s === RS.sym ? '' : l.s)) : overlays.map(o => key(iv === '1d' ? o[0] : `${o[0]} ${unit}`, o[1]))).join('') ;

  // Cursor, keyboard reading and drag-to-measure
  const cur = g.append('line').attr('y1', 0).attr('y2', H + gap + P).attr('stroke', ink.text).attr('stroke-dasharray', '3,3').attr('opacity', 0);
  const sel = g.append('rect').attr('y', 0).attr('height', H).attr('fill', ink.text).attr('opacity', 0);
  const barLabel = (b) => iv === '1wk' ? `Week of ${fullDate(b.date)}` : iv === '1mo' ? new Date(`${b.date}T00:00:00Z`).toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' }) : fullDate(b.date);
  const read = (i) => {
    const b = view[i], prev = i ? view[i - 1].close : null;
    rsEl('readout').textContent = comparing
      ? `${barLabel(b)}   ${lines.map(l => `${l.s} ${l.vals[i] == null ? '—' : `${l.vals[i] >= 0 ? '+' : ''}${l.vals[i].toFixed(2)}%`}`).join('   ')}`
      : `${barLabel(b)}   O ${b.open.toFixed(2)}   H ${b.high.toFixed(2)}   L ${b.low.toFixed(2)}   C ${b.close.toFixed(2)}   ${prev ? pctText(b.close / prev - 1) : ''}   ${overlays.map(o => `${o[0]} ${o[2][i]?.toFixed(2) ?? '—'}`).join('   ')}   ${paneText(i)}${tradesAt[i] ? `   ${tradeLine(tradesAt[i].map(t => ({ ...t, ticker: 'sh' })))}` : ''}`;
  };
  const moveTo = (i) => { RS.cursor = i; cur.attr('x1', x(i)).attr('x2', x(i)).attr('opacity', 1); read(i); markers?.near(x(i)); };
  const measure = (a, b) => {
    const [i, j] = a < b ? [a, b] : [b, a], A = view[i], B = view[j], d = B.close - A.close;
    sel.attr('x', x(i)).attr('width', Math.max(1, x(j) - x(i))).attr('opacity', .16);
    rsEl('readout').textContent = `${A.date} to ${B.date}   ${d >= 0 ? '+' : ''}${fmtUSD(d)}   ${pctText(B.close / A.close - 1)}   ${j - i} ${unit}`;
  };
  let dragFrom = null;
  const idxAt = (e) => Math.max(0, Math.min(n - 1, Math.round(x.invert(d3.pointer(e, g.node())[0]))));
  g.append('rect').attr('width', iw).attr('height', H + gap + P).attr('fill', 'transparent').style('cursor', 'crosshair').lower()
  svg.on('pointerdown', (e) => { dragFrom = idxAt(e); sel.attr('opacity', 0); if (e.pointerType === 'mouse') svg.node().setPointerCapture(e.pointerId); })
    .on('pointermove', (e) => { const i = idxAt(e); moveTo(i); if (dragFrom != null && i !== dragFrom) measure(dragFrom, i); })
    .on('pointerup pointercancel', () => { dragFrom = null; })
    .on('pointerleave', () => { markers?.near(null); if (dragFrom == null) { cur.attr('opacity', 0); if (sel.attr('opacity') === '0') read(n - 1); } });
  RS.view = { n, moveTo, rows: view };
  read(n - 1);
  drawRsTable();
}

function drawRsTable() {
  const box = rsEl('table');
  box.classList.toggle('hidden', !RS.table);
  rsEl('table-btn').setAttribute('aria-pressed', String(RS.table));
  if (!RS.table || !RS.view) return;
  const num = (v) => `<td class="py-1.5 px-3">${v.toFixed(2)}</td>`;
  box.innerHTML = `<table class="w-full text-left text-[11px] font-mono"><thead class="sticky top-0 bg-slate-100 dark:bg-folio-darkSurface"><tr>${['Date', 'Open', 'High', 'Low', 'Close', 'Volume'].map(h => `<th scope="col" class="py-2 px-3">${h}</th>`).join('')}</tr></thead><tbody class="divide-y divide-slate-100 dark:divide-slate-800">${[...RS.view.rows].reverse().map(b => `<tr><td class="py-1.5 px-3 whitespace-nowrap">${fullDate(b.date)}</td>${num(b.open)}${num(b.high)}${num(b.low)}${num(b.close)}<td class="py-1.5 px-3">${Number(b.volume || 0).toLocaleString('en-US')}</td></tr>`).join('')}</tbody></table>`;
}

async function drawRsMonthly(sym, fresh) {
  const box = rsEl('monthly');
  box.innerHTML = skeletonHtml('lines', 4);
  const ser = (await MarketClient.fetchHistory([sym], '5y', '1mo'))[sym];
  if (!fresh()) return;
  if (!isRealSeries(ser)) { box.innerHTML = '<div class="py-6 text-xs fx-muted">Monthly prices aren’t loading right now.</div>'; return; }
  // Keep one close per calendar month; the provider can add an extra bar for the current one.
  const closes = new Map(ser.bars.map(b => [b.date.slice(0, 7), b.close]));
  const keys = [...closes.keys()].sort(), grid = {};
  keys.forEach((k, i) => { if (i) (grid[k.slice(0, 4)] = grid[k.slice(0, 4)] || {})[Number(k.slice(5)) - 1] = closes.get(k) / closes.get(keys[i - 1]) - 1; });
  const names = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const cell = (v) => v == null ? '<td></td>' : `<td class="p-0.5"><div class="rounded py-1.5 text-center text-slate-900 dark:text-white" style="background:rgba(${v >= 0 ? '16,185,129' : '244,63,94'},${(0.1 + Math.min(1, Math.abs(v) / 0.15) * 0.5).toFixed(2)})">${v >= 0 ? '+' : ''}${(v * 100).toFixed(1)}</div></td>`;
  box.innerHTML = `<table class="w-full min-w-[620px] text-[11px] font-mono"><thead><tr class="fx-muted"><th scope="col" class="text-left py-1">Year</th>${names.map(n => `<th scope="col" class="py-1 font-medium">${n}</th>`).join('')}<th scope="col" class="py-1 text-right">Total</th></tr></thead><tbody>${Object.keys(grid).sort().reverse().map(yr => {
    const vals = Object.values(grid[yr]), tot = vals.reduce((p, v) => p * (1 + v), 1) - 1;
    return `<tr><th scope="row" class="text-left font-semibold pr-2">${yr}</th>${names.map((_, i) => cell(grid[yr][i])).join('')}<td class="text-right font-bold pl-2 ${toneCls(tot)}">${pctText(tot, 1)}</td></tr>`;
  }).join('')}</tbody></table>`;
}

async function drawRsPeers(sym, fresh) {
  const sector = getMeta(sym).sector, box = rsEl('peers');
  const peers = SCREENER_CATALOG.filter(s => s !== sym && getMeta(s).sector === sector).slice(0, 6);
  rsEl('peers-title').textContent = `Similar: ${sector}`;
  box.innerHTML = peers.length ? skeletonHtml('lines', 3) : '<div class="text-xs fx-muted">No catalog matches in this sector.</div>';
  if (!peers.length) return;
  const hist = await MarketClient.fetchHistory(peers, '1y', '1d');
  if (!fresh()) return;
  box.innerHTML = peers.map(s => {
    const m = isRealSeries(hist[s]) ? computeSeriesMetrics(hist[s]) : null;
    return `<button type="button" data-sym="${escapeHtml(s)}" class="rounded-xl border border-slate-200 dark:border-slate-800 p-3 text-left hover:border-slate-400 dark:hover:border-slate-500">
      <div class="flex justify-between gap-2 font-mono text-xs"><strong class="text-slate-900 dark:text-white">${escapeHtml(s)}</strong><span>${m ? fmtPx(m.price) : '—'}</span></div>
      <div class="text-[11px] fx-muted truncate">${escapeHtml(getMeta(s).name)}</div>
      <div class="my-1.5">${m ? sparkSvg(hist[s].bars.map(b => b.close)) : ''}</div>
      <div class="font-mono text-[11px] ${toneCls(m?.y1)}">${pctText(m?.y1, 1)} <span class="fx-muted">1 year</span></div>
    </button>`;
  }).join('');
}

// --- Trade ticket ---
function readTicket() {
  const price = parseFloat(rsEl('px').value), raw = parseFloat(rsEl('qty').value), date = rsEl('date').value;
  const shares = RS.dollars && price > 0 ? Math.floor(raw / price * 10000) / 10000 : raw;
  const account = rsEl('acct').value || defaultAccountId();
  const held = heldIn(RS.sym, account, date);
  let error = '';
  if (!(shares > 0)) error = 'Enter an amount above zero.';
  else if (!(price > 0)) error = 'Enter a price above zero.';
  else if (!date || date > TODAY_STR) error = 'Choose a trade date that is not in the future.';
  else if (RS.side === 'Sell' && shares > held + 1e-6) error = `You held ${fmtNum(held)} shares in ${accountById(account).name} on ${fullDate(date)}.`;
  return { shares, price, date, held, account, error };
}

function drawRsTicket() {
  syncAccountSelects();
  pressGroup(rsEl('side'), RS.side);
  rsEl('qty-label').textContent = RS.dollars ? 'Amount ($)' : 'Shares';
  rsEl('qty-mode').textContent = RS.dollars ? 'Use shares' : 'Use $';
  const sell = RS.side === 'Sell', t = readTicket();
  rsEl('submit').textContent = sell ? 'Log sale' : 'Log buy';
  rsEl('quick').innerHTML = (sell ? [[0.25, '25%'], [0.5, '50%'], [1, 'All shares']] : RS.dollars ? [[500, '$500'], [1000, '$1,000'], [5000, '$5,000']] : [[1, '1'], [10, '10'], [100, '100']])
    .map(([v, l]) => `<button type="button" data-q="${v}" class="fx-chip font-mono" ${sell && !t.held ? 'disabled' : ''}>${l}</button>`).join('');
  const p = computePortfolio(null, 'all'), whole = p.openHoldings.find(o => o.ticker === RS.sym);
  const h = computePortfolio(null, t.account).openHoldings.find(o => o.ticker === RS.sym);
  const rows = [[state.accounts.length > 1 ? `Held in ${escapeHtml(accountById(t.account).name)}` : 'You hold', `${fmtNum(h?.shares || 0)} shares`]];
  if (t.shares > 0 && t.price > 0) {
    const value = t.shares * t.price, after = (h?.shares || 0) + (sell ? -t.shares : t.shares);
    const mark = h?.price || t.price, total = p.openHoldings.reduce((s, o) => s + o.marketValue, 0);
    const wholeAfter = (whole?.shares || 0) + (sell ? -t.shares : t.shares);
    const newTotal = total - (whole?.marketValue || 0) + wholeAfter * mark;
    rows.push([sell ? 'Proceeds' : 'Cost', fmtUSD(value)]);
    if (after >= -1e-6) {
      rows.push(['Shares after', fmtNum(Math.max(0, after))]);
      if (!sell) rows.push(['Average cost after', fmtUSD(((h?.costBasis || 0) + value) / after)]);
      rows.push(['Portfolio weight after', newTotal > 0 ? `${(wholeAfter * mark / newTotal * 100).toFixed(1)}%` : '0.0%']);
    }
  }
  rsEl('impact').innerHTML = rows.map(([k, v]) => `<div class="fx-stat"><dt>${k}</dt><dd>${v}</dd></div>`).join('');
}

function logTrade({ ticker, action, shares, price, date, account, dateUnknown, message }) {
  const id = state.nextTxId++;
  const wasSelected = state.selectedTickers.has(ticker);
  state.transactions.unshift({ id, ticker, date, action, shares, price, account, ...(dateUnknown ? { dateUnknown: true } : {}), collapsed: true });
  const owner = state.activePortfolioId;
  state.selectedTickers.add(ticker);
  state.openBuckets.add(getDateBucket(date));
  state.btCustomWeights = null;
  window.markPortfolioUnsaved();
  updateAll();
  window.showToast(message || `Logged ${action.toLowerCase()} of ${fmtNum(shares)} ${ticker} at ${fmtPx(price)}.`, 'info', {
    label: 'Undo',
    run: () => {
      if (state.activePortfolioId !== owner) { window.showToast('Open the original portfolio to undo that.', 'error'); return; }
      state.transactions = state.transactions.filter(t => t.id !== id);
      if (!wasSelected) state.selectedTickers.delete(ticker);
      window.markPortfolioUnsaved();
      updateAll();
    }
  });
}

function setResearchAlert(field, value) {
  const n = parseFloat(value), v = Number.isFinite(n) && n > 0 ? n : 0;
  let w = state.watchlist.find(x => x.ticker === RS.sym);
  if (!w) {
    if (!v) return;
    w = { ticker: RS.sym, targetPrice: 0 };
    state.watchlist.unshift(w);
  }
  w[field] = v;
  ['wl-hit-', 'wl-high-'].forEach(p => state.readAlerts.delete(p + RS.sym));
  StorageEngine.save();
  updateAll();
  window.showToast(v ? `Alert set for ${RS.sym} at ${fmtUSD(v)}.` : `Alert removed for ${RS.sym}.`);
}

// --- Real performance series for the Performance and Hedge Funds tabs ---
let realPerf = null;
let realPerfJob = null;
const BENCH_MIX = { SPY: [['SPY', 1]], QQQ: [['QQQ', 1]], BAL: [['SPY', 0.6], ['BND', 0.4]] };
function realPerfKey() {
  return JSON.stringify([viewTransactions().map(t => [t.ticker, t.date, t.action, t.shares]), [...state.selectedTickers].sort(), state.perfBenchmark, state.perfWeightMode, state.settings.includeDividends]);
}
function getRealPerformance() {
  const key = realPerfKey();
  // A load that came back empty is tried again after a minute.
  if (realPerf?.key === key && (realPerf.data || Date.now() - realPerf.at < 60_000)) return realPerf.data;
  if (realPerfJob === key) return null;
  realPerfJob = key;
  (async () => {
    const mix = BENCH_MIX[state.perfBenchmark] || BENCH_MIX.SPY;
    const tickers = [...new Set(viewTransactions().map(t => (t.ticker || '').toUpperCase().trim()).filter(t => state.selectedTickers.has(t)))];
    const first = viewTransactions().reduce((m, t) => t.date && t.date < m ? t.date : m, TODAY_STR);
    const range = first >= shiftDate(TODAY_STR, { years: -2, days: 3 }) ? '2y' : '5y';
    const opts = { equal: state.perfWeightMode === 'equal', withDividends: state.settings.includeDividends };
    const tx = [...viewTransactions()], selected = new Set(state.selectedTickers);
    const hist = await MarketClient.fetchHistory([...tickers, ...mix.map(m => m[0])], range, '1d');
    if (realPerfKey() !== key) { if (realPerfJob === key) realPerfJob = null; updateAll(); return; }
    realPerf = { key, at: Date.now(), data: buildRealPerformance(tx, selected, hist, mix, opts) };
    realPerfJob = null;
    // Don't redraw a trade someone is in the middle of editing.
    if (state.activeTab === 'transactions') renderKPIs(computePortfolio()); else updateAll();
  })();
  return null;
}
const realPerformancePending = () => realPerfJob !== null;

// --- Navigation groups, routing and bindings ---
const NAV_GROUPS = {
  Portfolio: ['top-holdings', 'transactions', 'structure', 'performance', 'arena', 'retrospective'],
  'Income & tax': ['dividends', 'passive-income', 'drip-sim', 'tax-estimator', 'tax-harvester'],
  'Planning & risk': ['net-worth', 'retirement', 'backtester', 'risk-corr', 'mc-lab'],
  'Alerts & watch': ['ci-watch', 'congress-insiders', 'ci-insiders', 'ci-congress'],
  Markets: ['watchlist', 'research', 'screener', 'hedge-funds']
};
const groupOf = (tab) => Object.keys(NAV_GROUPS).find(g => NAV_GROUPS[g].includes(tab));
// Market-wide insider and Congress pages are off the menu for now: Alerts & watch is about
// your own holdings. They still open from a link (a member or stock you clicked), and show
// in the menu only while open.
const LINK_ONLY_TABS = new Set(['congress-insiders', 'ci-insiders', 'ci-congress']);
// Header pages that sit outside the portfolio workspace (no KPI strip or tool tabs).
const ACCOUNT_PAGES = { profile: 'Profile', feed: 'Feed', alerts: 'Alerts', workspace: 'Workspace', membership: 'Membership', studio: 'Studio', member: 'Profile', 'cred-guide': 'How Cred works', 'coins-guide': 'How Coins work', leaderboard: 'Leaderboard', avatar: 'Your avatar', item: 'Foo item', verify: 'Check a card', post: 'Post' };
const cardCheck = { code: '', status: 'idle', card: null }; // a shared card being checked at #/v/<code>
let memberView = { name: '', data: null, status: 'idle' }; // the public profile at #/u/<username>
let itemView = { slot: '', id: '' }; // the wardrobe item at #/item/<part>/<id>
const isAccountPage = (tab) => Object.hasOwn(ACCOUNT_PAGES, tab);

// On a narrow screen the tab rows scroll: keep the open tab and its group in the middle.
function showActiveTabs() {
  document.querySelectorAll('.tab-btn[aria-current="page"], .nav-group-btn[aria-pressed="true"]').forEach(b => {
    const strip = b.closest('.tools-tabs, .pf-groups');
    if (!strip || strip.scrollWidth <= strip.clientWidth) return;
    const s = strip.getBoundingClientRect(), r = b.getBoundingClientRect();
    strip.scrollLeft += r.left + r.width / 2 - s.left - s.width / 2;
  });
}
document.fonts?.ready.then(() => showActiveTabs()).catch(() => {});

function syncNavigation(tab) {
  const adv = document.getElementById('btn-advanced');
  adv.setAttribute('aria-pressed', String(Boolean(state.settings.advanced)));
  adv.textContent = state.settings.advanced ? 'Fewer tools' : `More tools (${ADVANCED_TABS.size})`;
  adv.title = `${state.settings.advanced ? 'Hide' : 'Show'} the extra tools: ${[...ADVANCED_TABS].map(t => document.querySelector(`.tab-btn[data-tab="${t}"]`)?.dataset.label || t).join(', ')}`;
  const group = groupOf(tab);
  document.querySelectorAll('.nav-group-btn').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.group === group)));
  document.querySelectorAll('#nav-pick-menu [data-group]').forEach(b => b.setAttribute('aria-checked', String(b.dataset.group === group)));
  if (group) document.getElementById('nav-pick-name').textContent = group;
  document.querySelectorAll('.tab-btn').forEach(b => {
    b.classList.toggle('!hidden', groupOf(b.dataset.tab) !== group || ((LINK_ONLY_TABS.has(b.dataset.tab) || (!state.settings.advanced && ADVANCED_TABS.has(b.dataset.tab))) && b.dataset.tab !== tab));
    b.setAttribute('aria-current', b.dataset.tab === tab ? 'page' : 'false');
  });
  showActiveTabs();
  requestAnimationFrame(showActiveTabs); // again once the row has its final width
  // Pages without a menu entry of their own light up the one they belong to.
  const mine = tab === 'member' && memberView.name && memberView.name === accountPlan.username;
  const navTab = mine ? 'profile' : { feed: 'activity', alerts: 'activity', post: 'activity', member: 'activity', avatar: 'profile', item: 'profile', 'cred-guide': 'profile', 'coins-guide': 'profile' }[tab] || tab;
  document.querySelectorAll('.hdr-link[data-page]').forEach(b => b.setAttribute('aria-current', (isAccountPage(tab) ? b.dataset.page === navTab : b.dataset.page === 'top-holdings') ? 'page' : 'false'));
  document.querySelectorAll('[data-mnav]').forEach(b => b.setAttribute('aria-current', b.dataset.mnav === (navTab === 'activity' ? 'feed' : tab) ? 'page' : 'false'));
  document.querySelectorAll('[data-activity-tab]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.page === tab)));
  const name = ACCOUNT_PAGES[tab] || document.querySelector(`.tab-btn[data-tab="${tab}"]`)?.dataset.label;
  document.title = tab === 'research' && RS.sym ? `${RS.sym} · Folio` : `${name || 'Portfolio'} · Folio`;
}

const routeFor = (tab) => tab === 'research' && RS.sym ? `#/stock/${encodeURIComponent(RS.sym)}`
  : tab === 'member' && memberView.name ? `#/u/${encodeURIComponent(memberView.name)}`
  : tab === 'item' && itemView.id ? `#/item/${itemView.slot}/${itemView.id}`
  : tab === 'post' && threadView.id ? `#/p/${threadView.id}`
  : tab === 'verify' && cardCheck.code ? `#/v/${cardCheck.code}` : `#/${tab}`;
// Supabase returns sign-in tokens in the hash; only touch hashes this router owns.
const ownsHash = () => location.hash === '' || location.hash === '#' || location.hash === '#top' || location.hash.startsWith('#/');
function writeRoute(tab, push) {
  if (!ownsHash() || location.hash === routeFor(tab)) return;
  try { history[push ? 'pushState' : 'replaceState'](null, '', routeFor(tab)); } catch { /* file:// previews */ }
}
function applyRoute() {
  const stock = location.hash.match(/^#\/stock\/([^/?]+)/);
  let sym = '';
  try { sym = stock ? decodeURIComponent(stock[1]) : ''; } catch { /* malformed link */ }
  if (sym) return window.openStock(sym, { push: false });
  const reset = location.hash.match(/^#\/reset(?:\/([A-Za-z0-9_-]{16,200}))?\/?$/);
  if (reset) return openResetLink(reset[1] || '');
  const redeem = location.hash.match(/^#\/redeem\/([^/?]+)/);
  if (redeem) { try { return openRedeemLink(decodeURIComponent(redeem[1])); } catch { /* malformed link */ } }
  const member = location.hash.match(/^#\/u\/([^/?]+)(\/activity)?/);
  if (member) { try { return window.openMember(decodeURIComponent(member[1]), { push: false, ...(member[2] ? { tab: 'changes' } : {}) }); } catch { /* malformed link */ } }
  const item = location.hash.match(/^#\/item\/([a-z]{2,10})\/([a-z0-9_]{1,40})$/);
  if (item) return window.openItem(item[1], item[2], { push: false });
  const card = location.hash.match(/^#\/v\/([A-Za-z0-9-]{1,20})/);
  if (card) return window.openCard(card[1], { push: false });
  const post = location.hash.match(/^#\/p\/(\d{1,15})/);
  if (post) return window.openPost(post[1], { push: false });
  const ci = location.hash.match(/^#\/congress-insiders\?t=([A-Za-z0-9.\-]{1,12})/);
  if (ci) { window.switchTab('ci-watch', { push: false }); return window.folioCI.openDetail(ci[1]); }
  const tab = location.hash.startsWith('#/') ? location.hash.slice(2).split('?')[0] : '';
  if (groupOf(tab) || isAccountPage(tab)) window.switchTab(tab, { push: false });
  else if (ownsHash()) window.switchTab('top-holdings', { push: false });
}

// =========================================================================
// 11. ACCOUNTS, ADD-A-HOLDING, BACKUPS
// =========================================================================
const ADVANCED_TABS = new Set(['retrospective', 'screener', 'passive-income', 'drip-sim', 'tax-harvester', 'backtester', 'risk-corr', 'mc-lab']);
const accountOptions = (selected) => state.accounts.map(a => `<option value="${escapeHtml(a.id)}" ${a.id === selected ? 'selected' : ''}>${escapeHtml(a.name)}</option>`).join('');
function syncAccountSelects() {
  ['rs-acct', 'txq-acct'].forEach(id => {
    const el = document.getElementById(id);
    const keep = state.accountView === 'all' && state.accounts.some(a => a.id === el.value) ? el.value : defaultAccountId();
    const html = accountOptions(keep);
    if (el.dataset.html !== html) { el.innerHTML = html; el.dataset.html = html; }
    el.value = keep;
  });
}
function addAccount(type, name) {
  const t = ACCOUNT_TYPES[type] ? type : 'other';
  const base = (name || '').trim().slice(0, 40) || ACCOUNT_TYPES[t].label;
  let label = base, n = 2;
  while (state.accounts.some(a => a.name.toLowerCase() === label.toLowerCase())) label = `${base} ${n++}`;
  const a = { id: `acct_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, name: label, type: t };
  state.accounts.push(a);
  return a;
}
const heldIn = (ticker, account, date) => heldBefore(viewTransactions(account).filter(t => (t.ticker || '').toUpperCase() === ticker), date || TODAY_STR, true);

// Splits an order across accounts: sales come from wherever the shares are.
function splitOrder(ticker, action, shares) {
  if (action !== 'Sell') return [{ account: state.accountView !== 'all' ? state.accountView : (state.accounts.find(a => heldIn(ticker, a.id) > 0) || state.accounts[0]).id, shares }];
  let left = shares;
  const out = [];
  state.accounts.filter(a => state.accountView === 'all' || a.id === state.accountView).forEach(a => {
    const n = Math.min(left, heldIn(ticker, a.id));
    if (n > 1e-6) { out.push({ account: a.id, shares: n }); left -= n; }
  });
  return out;
}

function renderAccountsModal() {
  document.getElementById('accounts-list').innerHTML = accountTotals().map(a => {
    const others = state.accounts.filter(o => o.id !== a.id);
    return `<div class="rounded-xl border border-slate-200 dark:border-slate-800 p-3 space-y-2" data-acct="${escapeHtml(a.id)}">
      <div class="grid grid-cols-2 gap-2">
        <input data-f="name" aria-label="Account name" maxlength="40" value="${escapeHtml(a.name)}" class="fx-input" />
        <select data-f="type" aria-label="Type of ${escapeHtml(a.name)}" class="fx-input">${Object.entries(ACCOUNT_TYPES).map(([k, t]) => `<option value="${k}" ${k === a.type ? 'selected' : ''}>${t.label}</option>`).join('')}</select>
      </div>
      <div class="flex flex-wrap items-center justify-between gap-2 fx-muted">
        <span>${fmtUSD(a.value)} in ${a.count} holding${a.count === 1 ? '' : 's'}. ${escapeHtml(ACCOUNT_TYPES[a.type]?.note || '')}.</span>
        ${!others.length ? '' : a.trades
          ? `<select data-f="merge" aria-label="Move everything from ${escapeHtml(a.name)} and remove it" class="fx-input !w-auto !py-1"><option value="">Move all and remove…</option>${others.map(o => `<option value="${escapeHtml(o.id)}">Move to ${escapeHtml(o.name)}</option>`).join('')}</select>`
          : '<button type="button" data-f="remove" class="font-semibold fx-down hover:underline">Remove</button>'}
      </div>
    </div>`;
  }).join('');
}
function openAccountsModal() {
  renderAccountsModal();
  document.getElementById('accounts-modal').classList.remove('hidden');
}
function accountsChanged() {
  window.markPortfolioUnsaved();
  updateAll();
  if (!document.getElementById('accounts-modal').classList.contains('hidden')) renderAccountsModal();
}
function removeAccount(id, moveTo) {
  const owner = state.activePortfolioId;
  const before = { accounts: JSON.parse(JSON.stringify(state.accounts)), ids: state.transactions.filter(t => accountOf(t) === id).map(t => t.id) };
  const name = accountById(id).name;
  // Pin every trade to its account first, so removing one can't reassign another's trades.
  state.transactions.forEach(t => { t.account = accountOf(t); });
  state.transactions.forEach(t => { if (t.account === id && moveTo) t.account = moveTo; });
  state.accounts = state.accounts.filter(a => a.id !== id);
  if (state.accountView === id) state.accountView = 'all';
  accountsChanged();
  window.showToast(`Removed ${name}.`, 'info', { label: 'Undo', run: () => {
    if (state.activePortfolioId !== owner) { window.showToast('Open the original portfolio to undo that.', 'error'); return; }
    state.accounts = [...state.accounts, before.accounts.find(a => a.id === id)];
    state.transactions.forEach(t => { if (before.ids.includes(t.id)) t.account = id; });
    accountsChanged();
  } });
}
