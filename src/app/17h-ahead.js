// ---- Who's beating the market: results ranked best first, with the S&P 500 as the line to beat ----
// What funds and members of Congress made is estimated every night from what they reported (arena_perf). That follows prices and leaves
// dividends out, so the index next to them does too. Folio members' returns count dividends, and so does the index next to those.
// Five well-known funds are open to everyone; the full ranking of funds is part of Pro.
window.folioAhead = (() => {
  // The S&P 500 up to one market day, over the same stretch as the results it's set against: from the last close on or before its start.
  // Three years is a yearly rate. Null without that day's close, because a number for other days would be wrong. The start is the one
  // the estimates and the board use (periodStart() in scripts/ci-ingest/lib/arena.mjs, boardResults() in _shared/record.mjs).
  const back = (day, months) => { const d = new Date(`${day}T12:00:00Z`); d.setUTCMonth(d.getUTCMonth() - months); return d.toISOString().slice(0, 10); };
  async function indexTo(day, period = '1Y', dividends = false) {
    const from = period === 'M' ? `${day.slice(0, 7)}-00` : period === 'YTD' ? `${day.slice(0, 4)}-00` : back(day, { '3M': 3, '3Y': 36 }[period] || 12);
    const bars = (await MarketClient.fetchHistory(['SPY'], period === '3Y' ? '5y' : '2y', '1d')).SPY?.bars || [], a = bars.findLast(b => b.date <= from), b = bars.find(x => x.date === day), k = dividends ? 'adjClose' : 'close';
    if (!(a?.[k] > 0) || !(b?.[k] > 0)) return null;
    const grown = b[k] / a[k], years = (Date.parse(b.date) - Date.parse(a.date)) / (365.25 * 864e5);
    return r1(((period === '3Y' ? grown ** (1 / years) : grown) - 1) * 100);
  }

  const asked = new Map();   // 'known|1Y' -> { at, job }
  const FROM = {
    known: (period) => supabaseClient.rpc('arena_benchmarks', { p_period: period }),
    funds: (period) => supabaseClient.from('arena_perf').select('key,name,meta,est,low,high,as_of').eq('kind', 'fund').eq('period', period).gte('meta->coverage', 50).order('est', { ascending: false }).limit(500),
    congress: (period) => supabaseClient.from('arena_perf').select('key,name,meta,est,low,high,as_of', { count: 'exact' }).eq('kind', 'congress').eq('period', period).order('est', { ascending: false }).limit(5)
  };
  // { rows: best first, index, total } or null. Kept for ten minutes; a load that failed is tried again on the next ask.
  function load(what, period = '1Y') {
    const key = `${what}|${period}`, had = asked.get(key); if (had && Date.now() - had.at < 6e5) return had.job;
    const run = async () => {
      const { data, count } = await FROM[what](period), rows = (data || []).map(r => ({ ...r, est: r1(Number(r.est)) })).filter(r => Number.isFinite(r.est)).sort((a, b) => b.est - a.est);
      return rows.length ? { rows, total: count || 0, index: await indexTo(rows.reduce((m, r) => r.as_of > m ? r.as_of : m, ''), period).catch(() => null) } : null;
    };
    const job = (supabaseClient ? run() : Promise.resolve(null)).catch(() => null).then(r => { if (!r || r.index == null) asked.delete(key); return r; });
    asked.set(key, { at: Date.now(), job });
    return job;
  }

  // The bar behind a name is what it made, green when that's ahead of the index. A fund opens its holdings and a member of Congress their
  // trades; an average (no key) opens nothing.
  function rowHtml(r, index, most, period) {
    const known = index != null, gap = r1(r.est - index), con = r.meta?.chamber, yr = period === '3Y' ? '/yr' : '', open = con ? `data-ci-member="${r.key.startsWith('name:') ? '' : escapeHtml(r.key)}" data-ci-name="${escapeHtml(r.name)}"` : `data-beat="${escapeHtml(r.key)}"`;
    const note = known ? gap ? `${fmtPoints(gap)}${yr && ' a year'} ${gap > 0 ? 'ahead' : 'behind'}` : 'Level with it' : r.meta?.manager ? escapeHtml(r.meta.manager) : '';
    const inside = `<span><b>${escapeHtml(r.name)}${con && r.meta.party ? ` <i>(${escapeHtml(r.meta.party[0])})</i>` : ''}</b>${note ? `<small>${note}</small>` : ''}</span><strong>≈${signPct(r.est)}${yr && `<i>${yr}</i>`}</strong>`;
    const as = `class="beat-row${known && gap > 0 ? ' is-ahead' : ''}${r.est < 0 ? ' is-down' : ''}" style="--w:${Math.max(0, r.est / most).toFixed(3)}"`;
    return `<li>${r.key ? `<button type="button" ${as} ${open} title="Likely ${signPct(Number(r.low))} to ${signPct(Number(r.high))}. Click to see ${con ? 'their trades' : 'what it owns'}.">${inside}</button>` : `<div ${as}>${inside}</div>`}</li>`;
  }
  const lineHtml = (index, period) => `<li class="beat-line"><span>S&amp;P 500</span><b>${signPct(index)}${period === '3Y' ? '<i>/yr</i>' : ''}</b></li>`;
  function listHtml({ rows, index }, period = '1Y') {
    const most = Math.max(...rows.map(r => r.est), index ?? 0, 1), html = rows.map(r => rowHtml(r, index, most, period)), under = rows.findIndex(r => r.est <= index);
    if (index != null) html.splice(under < 0 ? rows.length : under, 0, lineHtml(index, period));
    return `<ol class="beat${period === '3Y' ? ' is-yr' : ''}">${html.join('')}</ol>`;
  }
  const noteOf = (got) => `Estimates from public filings, which come out up to 45 days late, ${got.index == null ? 'without' : 'with funds and index both counted without'} dividends. Past returns don’t predict future ones.`;
  const pastOf = (period) => `the past ${period === '3Y' ? 'three years' : 'year'}`;
  // "Two of these five well-known funds are ahead of the S&P 500 over the past year."
  function score({ rows, index }, period) {
    const n = rows.length, k = rows.filter(r => r.est > index).length, word = (x) => ['None', 'One', 'Two', 'Three', 'Four', 'Five'][x] || String(x); if (index == null || n < 2) return `Well-known funds, ranked by ${pastOf(period)}.`;
    return `${k === n ? `All ${word(n).toLowerCase()} of these` : `${word(k)} of these ${word(n).toLowerCase()}`} well-known funds ${k === 1 ? 'is' : 'are'} ahead of the S&amp;P&nbsp;500 over ${pastOf(period)}.`;
  }

  // The first page. Loads when a visitor gets near it, so it never slows the first look, and leaves if there's nothing to show.
  function first() {
    const box = document.getElementById('wl-ahead'), list = document.getElementById('wl-beat'); if (!box || box.dataset.on) return; box.dataset.on = '1';
    const fill = async () => { const got = await load('known'), ok = got && got.index != null; box.classList.toggle('hidden', !ok); if (ok) { list.innerHTML = `${listHtml(got)}<p>${noteOf(got)}</p>`; document.getElementById('wl-score').innerHTML = score(got); } };
    whenNear(box, fill);
  }
  // Puts a ranked list into a card: gray lines until it's there, and no card without results. Another period replaces the list once it's there.
  async function card(id, what, tab, html, period = '1Y') {
    const el = document.getElementById(id); if (!el) return;
    if (el.dataset.what !== what) { el.dataset.what = what; el.dataset.html = ''; el.classList.remove('hidden'); el.innerHTML = `<h3 class="sec-title">Who’s beating the market</h3><div class="mt-3">${skeletonHtml('lines', 5)}</div>`; }
    el.dataset.period = period; const got = await load(what, period); if (el.dataset.what !== what || el.dataset.period !== period || state.activeTab !== tab) return;
    el.classList.toggle('hidden', !got); const now = got ? `<h3 class="sec-title">${got.index == null ? 'Best returns' : 'Who’s beating the market'}</h3>${html(got)}` : '';
    if (el.dataset.html !== now) { keepFocus(() => { el.innerHTML = now; }); el.dataset.html = now; }
  }
  // Hedge funds, under "What the winners own", which picks the period. Pro ranks every fund; everyone else sees the well-known ones.
  const TOP = 10, view = { all: false, style: '', period: '1Y' };
  function rankHtml(got, period) {
    const n = got.rows.length, styles = Object.entries(FUND_STYLES).map(([k, t]) => [k, t, got.rows.filter(r => isStyle(r, k)).length]).filter(x => x[2]), style = styles.find(x => x[0] === view.style);
    const rows = !view.all ? got.rows.slice(0, TOP) : style ? got.rows.filter(r => isStyle(r, style[0])) : got.rows;
    return `<p class="fx-muted mt-0.5 mb-3">${view.all ? 'Every fund we can estimate' : 'The best of the funds we track'}, by ${pastOf(period)}${period === '3Y' ? ', per year' : ''}.</p>
      ${view.all && styles.length ? `<select data-beat-style aria-label="Hedge fund style" class="fx-input !w-auto mb-3"><option value="">All styles (${n})</option>${styles.map(([k, t, c]) => `<option value="${k}"${k === style?.[0] ? ' selected' : ''}>${escapeHtml(t)} (${c})</option>`).join('')}</select>` : ''}
      ${listHtml({ ...got, rows }, period)}${n > TOP ? `<button type="button" data-beat-all aria-expanded="${view.all}" class="fx-chip mt-3">${view.all ? `Show only the top ${TOP}` : `Show all ${fmtCount(n)} funds`}</button>` : ''}
      <p class="fx-muted mt-3">${noteOf(got)} A fund counts when at least half of what it reports can be estimated.</p>`;
  }
  const funds = (period) => { view.period = period; return card('hf-top', isPro() ? 'funds' : 'known', 'hedge-funds', (got) => {
    if (isPro()) return rankHtml(got, period);
    const all = hf.list?.length || 0;
    return `<p class="fx-muted mt-0.5 mb-3">${score(got, period)}</p>${listHtml(got, period)}<p class="fx-muted mt-3">${noteOf(got)}</p>
      <p class="mt-2"><button type="button" data-page="membership" class="fx-link">Rank ${all > 5 ? `all ${fmtCount(all)} funds` : 'every fund'} with Pro</button></p>`;
  }, period); };
  // Next to the trades of Congress, free for everyone.
  const congress = () => !SHOW_RANKS ? null : card('ci-best', 'congress', 'ci-congress', (got) => `<p class="fx-muted mt-0.5 mb-3">The best estimated returns in Congress over the past year.</p>${listHtml(got)}
      <p class="fx-muted mt-3">Estimated from the trades they reported, in dollar ranges and up to 45 days late, ${got.index == null ? 'without' : 'with both them and the index counted without'} dividends. Past returns don’t predict future ones.</p>
      <p class="mt-2"><button type="button" onclick="window.openBoard('congress')" class="fx-link">See ${got.total > got.rows.length ? `all ${fmtCount(got.total)}` : 'everyone'} on the leaderboard</button></p>`);

  document.addEventListener('change', (e) => { if (e.target.matches?.('[data-beat-style]')) { view.style = e.target.value; funds(view.period); } });
  document.addEventListener('click', async (e) => {
    if (e.target.closest?.('[data-beat-all]')) { view.all = !view.all; await funds(view.period); if (!view.all) document.getElementById('hf-top').scrollIntoView({ block: 'nearest' }); return; }
    const key = e.target.closest?.('[data-beat]')?.dataset.beat; if (!key) return;
    state.selectedHfId = key; if (state.activeTab === 'hedge-funds') renderHedgeFunds(computePortfolio()); else window.switchTab('hedge-funds');
    document.getElementById('hf-book').scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  });
  return { first, funds, congress, load, listHtml, lineHtml, indexTo };
})();
