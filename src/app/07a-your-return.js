// ---- Your return, in the portfolio card on You: what you made, what the S&P 500 made, and the gap, up or down ----
// Period and numbers are the Performance tab's own (computeDynamicPerformanceSeries()), so the two pages always agree. The
// last result stays on this device, so the number is there right away on the next visit, before the prices have loaded.
// Home shows the same number in its strip (now()).
window.folioReturn = (() => {
  const KEEP = 'folio_return', SPANS = ['1M', '3M', '6M', 'YTD', '1Y', '3Y', 'ALL'];
  const WORDS = { '1M': 'past month', '3M': 'past 3 months', '6M': 'past 6 months', YTD: 'this year', '1Y': 'past year', '3Y': 'past 3 years' };
  const HOW = 'Folio takes what you owned each day and how its price moved, including sales, and links the days together. Money you add doesn’t count as a gain, so this can differ from the gain on what you paid.';
  const commas = (t) => t.replace(/\d{4,}/, (x) => Number(x).toLocaleString('en-US')), pct = (n) => commas(signPct(n, 2)), hash = (s) => { let h = 7; for (let i = 0; i < s.length; i++) h = Math.imul(h, 31) + s.charCodeAt(i) | 0; return h.toString(36); };
  const names = (l) => l.length > 3 ? `${l.slice(0, 2).join(', ')} and ${l.length - 2} more` : l.length === 3 ? `${l[0]}, ${l[1]} and ${l[2]}` : l.join(' and ');
  const symbols = (tx) => [...new Set(tx.map(t => (t.ticker || '').toUpperCase().trim()).filter(Boolean))];
  let kept = null, drawn = '', shown = '';

  // One stretch of the daily line: both returns, its first and last day, and about 90 points to draw. Null without two days.
  function spanOf(full, range, from, to) {
    const pts = perfSlice(full, range, from, to), a = pts[0], z = pts[pts.length - 1]; if (pts.length < 2) return null;
    const p = (d) => (d.portIdx / a.portIdx - 1) * 100, b = (d) => (d.spIdx / a.spIdx - 1) * 100, step = Math.ceil(pts.length / 90);
    return { p: r2(p(z)), b: r2(b(z)), from: ptDay(a), to: ptDay(z), line: pts.filter((_, i) => i % step === 0 || i === pts.length - 1).map(d => [ptDay(d), r2(p(d)), r2(b(d))]) };
  }
  // Every period the line covers. A longer one would only repeat "All" under the wrong name.
  function spansOf(full) {
    const first = full.length ? ptDay(full[0]) : '', got = {};
    SPANS.forEach(k => { const starts = k === 'YTD' ? `${TODAY_STR.slice(0, 4)}-01-01` : shiftDate(TODAY_STR, { days: -PERF_DAYS[k] }), s = (k === 'ALL' || first <= starts) && spanOf(full, k); if (s) got[k] = s; });
    return got;
  }
  // Worked out now, or kept from last time while the same trades load again. Null when there's nothing yet.
  function facts(live) {
    const key = hash(realPerfKey());
    if (live.real) {
      if (kept?.key !== key || kept.pts !== live.pts) {
        const { pts, missing } = live; kept = { key, pts, missing, all: spansOf(pts) };
        try { localStorage.setItem(KEEP, JSON.stringify({ key, missing, all: kept.all })); } catch { /* storage is off or full */ }
      }
    } else if (!kept) try { kept = JSON.parse(localStorage.getItem(KEEP)); } catch { /* storage is off */ }
    return kept?.key === key && kept.all?.ALL ? kept : null;
  }
  // The period to show: the one picked here or on Performance, or everything when the trades don't go back that far.
  function pick(f) {
    if (state.perfRange === 'CUSTOM') { if (!f.pts) return null; const own = spanOf(f.pts, 'CUSTOM', state.perfFrom, state.perfTo); if (own) return { ...own, k: 'CUSTOM' }; }   // dates picked by hand aren't kept
    const k = f.all[state.perfRange] ? state.perfRange : 'ALL'; return { ...f.all[k], k };
  }
  const whole = (day) => fullDate(day).replaceAll(' ', '\u00a0'), near = (day) => nearDay(day).replaceAll(' ', '\u00a0');   // dates don't break in the middle
  const when = (s, first) => WORDS[s.k] || (s.k === 'CUSTOM' ? `${near(state.perfFrom > s.from ? state.perfFrom : s.from)} to ${near(state.perfTo || s.to)}` : first && first >= shiftDate(s.from, { days: -5 }) ? `since your first trade, ${whole(first)}` : `since ${whole(s.from)}`);

  // For Home: the same period, in words that finish "33 points ahead of the S&P 500 …". k: one period by name instead, when the trades go back that far. Null without any trades.
  function now(k) {
    if (!viewTransactions().length) return null;
    const live = computeDynamicPerformanceSeries(), f = facts(live), s = f && (!k ? pick(f) : f.all[k] && { ...f.all[k], k });
    return { s, wait: !s && !live.real && realPerformancePending(), bm: live.bmName.replace(/ \([^)]*\)$/, ''), since: !s ? '' : s.k === 'CUSTOM' ? 'on the dates you picked' : s.k === 'ALL' ? `since ${new Date(`${s.from}T12:00:00`).toLocaleDateString('en-US', { month: 'short', year: 'numeric' }).replace(' ', '\u00a0')}` : s.k === 'YTD' ? WORDS.YTD : `in the ${WORDS[s.k]}` };
  }

  // What the number leaves out, and what would make it better. Most of the time there's nothing to say.
  function notes(f, s, tx, late) {
    const vague = symbols(tx.filter(t => t.dateUnknown)), out = symbols(tx).filter(t => !state.selectedTickers.has(t)), link = (page, text, more = '') => ` <button type="button" data-page="${page}"${more} class="fx-link">${text}</button>`;
    return [late && s.to < shiftDate(TODAY_STR, { days: -4 }) && `Up to ${nearDay(s.to)}: newer prices aren’t loading right now.`,
      vague.length && `${escapeHtml(names(vague))} ${vague.length === 1 ? 'counts from the day you added it' : 'count from the day you added them'}.${link('transactions', 'Add buy dates')}`,
      f.missing?.length && `Without ${escapeHtml(names(f.missing))}: no past prices.`,
      out.length && `Without ${escapeHtml(names(out))}, which you left out.${link('performance', 'Change', ' data-included')}`].filter(Boolean).join(' ');
  }
  function draw() {
    const el = document.getElementById('ret'); if (!el || state.activeTab !== 'you') return;
    const tx = viewTransactions(), first = tx.reduce((m, t) => t.date && !t.dateUnknown && (!m || t.date < m) ? t.date : m, '');
    el.classList.toggle('hidden', !tx.length); if (!tx.length) { drawn = ''; return; }
    const live = computeDynamicPerformanceSeries(), wait = !live.real && realPerformancePending(), f = facts(live), s = f && pick(f), bm = escapeHtml(live.bmName.replace(/ \([^)]*\)$/, ''));
    const html = s || wait ? card(f, s, tx, first, bm, !live.real && !wait) : blank(tx, first), now = `${el.clientWidth} ${s?.from} ${s?.to} ${html}`;
    if (now === drawn) return; drawn = now; el.innerHTML = html;
    if (s) line(el.querySelector('.ret-chart'), s, bm, shown !== s.k); shown = s ? s.k : '';
  }
  // Without a number yet, the same card holds its place in gray.
  function card(f, s, tx, first, bm, late) {
    const who = state.accountView === 'all' ? 'You' : escapeHtml(accountById(state.accountView).name);
    const gap = s && s.p - s.b, even = s && Math.abs(gap) < .005, words = s && `${when(s, first)}${state.perfWeightMode === 'equal' ? ', if split evenly' : ''}`, note = s && notes(f, s, tx, late);
    const chips = s ? [...SPANS.filter(k => f.all[k] && (k !== '6M' || s.k === k)), ...(s.k === 'CUSTOM' ? ['CUSTOM'] : [])] : [];
    return `<div class="ret-chart${s ? '' : ' fx-skel'}" ${s ? `role="img" aria-label="${who === 'You' ? 'Your' : who} return and the ${bm}, ${escapeHtml(words)}"` : 'aria-hidden="true"'}></div>
      <div class="ret-say"><p><i class="key-you"></i><span>${who} ${s ? `<b class="${s.p >= .005 ? 'fx-up' : s.p <= -.005 ? 'fx-down' : ''}">${pct(s.p)}</b>` : grayBar(3.5)}</span></p>
        <p><i class="key-index"></i><span>${bm} ${s ? `<b>${pct(s.b)}</b>` : grayBar(3.5)}</span></p>
        ${s ? `<p class="ret-gap${gap > 0 && !even ? ' is-ahead' : ''}">${even ? 'Exactly level' : `${commas(Math.abs(gap).toFixed(2))} points ${gap > 0 ? 'ahead' : 'behind'}`}</p>` : `<p class="ret-gap" role="status">Working it out…</p>`}</div>
      <p class="ret-when"><span>${s ? capital(words) + (state.settings.includeDividends ? ' · With dividends' : ' · Price only') : grayBar(9)}</span><button type="button" class="ret-how" aria-label="How your return is worked out" ${pillNote('How it’s worked out', HOW)}><svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="6.2"/><path d="M8 7.4v3.4M8 5.1v.1"/></svg></button></p>
      ${chips.length === 1 ? '' : `<div class="ret-spans">${s ? `<div class="fx-seg fx-seg-fill" role="group" aria-label="Period" data-seg-key="ret">${chips.map(k => `<button type="button" data-ret="${k}" aria-pressed="${k === s.k}">${k === 'ALL' ? 'All' : k === 'CUSTOM' ? 'Custom' : k}</button>`).join('')}</div>` : ''}</div>`}
      ${note ? `<p class="ret-note">${note}</p>` : ''}`;
  }
  // No number to show, and the one thing that would bring it.
  function blank(tx, first) {
    const [title, text, act] = symbols(tx).every(t => !state.selectedTickers.has(t)) ? ['All your holdings are left out', 'Check at least one and your return is back.', ['performance', 'Choose holdings', ' data-included']]
      : !first ? ['When did you buy?', 'Add your buy dates and Folio shows your real return next to the S&amp;P 500.', ['transactions', 'Add buy dates']]
      : first >= shiftDate(TODAY_STR, { days: -4 }) ? ['Your return starts with the next market close', 'From then on it’s right here, next to the S&amp;P 500.']
      : ['Your return isn’t available right now', 'Folio needs past prices for what you own, and none are loading. It shows up here once they do.'];
    return `<div class="ret-blank"><div><b>${title}</b><p>${text}</p></div>${act ? `<button type="button" data-page="${act[0]}"${act[2] || ''} class="btn btn-main">${act[1]}</button>` : ''}</div>`;
  }
  // You (green, filled) and the benchmark (dashed), with the day under the pointer spelled out where there's room for it.
  function line(box, s, bm, fresh) {
    const w = box.clientWidth, h = box.clientHeight; if (w < 60 || h < 30) return;
    const pts = s.line.map(([d, p, b]) => ({ date: new Date(`${d}T12:00:00Z`), p, b })), vals = pts.flatMap(d => [d.p, d.b]).concat(0), end = pts[pts.length - 1];
    const x = d3.scaleTime().domain(d3.extent(pts, d => d.date)).range([2, w - 7]), y = d3.scaleLinear().domain([d3.min(vals), Math.max(d3.max(vals), d3.min(vals) + .5)]).range([h - 6, 7]);
    const g = d3.select(box).append('svg').attr('width', w).attr('height', h).attr('class', fresh ? 'is-new' : null).append('g'), path = (cls, k) => g.append('path').attr('class', cls).attr('d', d3.line().x(d => x(d.date)).y(d => y(d[k]))(pts));
    g.append('line').attr('class', 'ret-zero').attr('x1', 2).attr('x2', w - 7).attr('y1', y(0)).attr('y2', y(0));
    g.append('path').attr('class', 'ret-area').attr('d', d3.area().x(d => x(d.date)).y0(y(0)).y1(d => y(d.p))(pts));
    path('ret-index', 'b'); path('ret-you', 'p').attr('pathLength', 1);
    g.append('circle').attr('class', 'ret-end').attr('r', 4.5).attr('cx', x(end.date)).attr('cy', y(end.p));
    if (w >= 280) attachD3Crosshair({ container: box, g, width: w, height: h, xScale: x, data: pts, getX: d => d.date,
      renderTipHtml: (d) => `<div class="text-slate-400">${fullDate(d.date)}</div><div class="text-emerald-400">You ${pct(d.p)}</div><div class="text-slate-300">${bm} ${pct(d.b)}</div>` });
    box.onclick = () => window.switchTab('performance');
  }
  document.addEventListener('click', (e) => { const k = e.target.closest?.('[data-ret]')?.dataset.ret; if (k) setPerfRange(k); });
  let sized; window.addEventListener('resize', () => { clearTimeout(sized); sized = setTimeout(draw, 200); });
  return { draw, now, spanOf, spansOf, pick, when };
})();
// The line on its own, as wide as its box: you in green over the index in gray.
function sparkHtml(s) {
  const vals = s.line.flatMap(d => [d[1], d[2]]), lo = Math.min(0, ...vals), hi = Math.max(lo + .5, ...vals), n = Math.max(1, s.line.length - 1);
  const xy = (k) => s.line.map((d, i) => `${(i / n * 100).toFixed(1)} ${((hi - d[k]) / (hi - lo) * 36 + 2).toFixed(1)}`).join('L');
  return `<svg class="hs-line" viewBox="0 0 100 40" preserveAspectRatio="none" aria-hidden="true"><path class="hs-area" d="M0 40L${xy(1)}L100 40Z"/><path class="hs-index" d="M${xy(2)}"/><path class="hs-you" d="M${xy(1)}"/></svg>`;
}
