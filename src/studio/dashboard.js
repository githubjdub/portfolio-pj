// =========================================================================
// STUDIO — the site owner's dashboard (admin accounts only; the database checks this too)
// =========================================================================
let studioDays = 30, studioData = null, studioLoading = false, studioError = '';
const studioDate = (d) => new Date(`${d}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });

// Studio's days follow the admin's own time zone. Before that migration the functions take no time zone, so ask again without it.
async function studioRpc(name, args) {
  const res = await supabaseClient.rpc(name, { ...args, p_tz: viewerTz });
  return res.error?.code === 'PGRST202' ? supabaseClient.rpc(name, args) : res;
}

async function loadStudio(force = false) {
  if (studioLoading || (!force && studioData?.days === studioDays && Date.now() - studioData._at < 60_000)) return;
  studioLoading = true; studioError = '';
  renderStudio();
  const days = studioDays;
  try {
    const [{ data, error }, pt] = await Promise.all([studioRpc('admin_stats', { days }),
      supabaseClient.rpc('admin_page_time', { days }).then(r => r, () => ({ data: null }))]); // optional until its migration runs
    if (error || !data) throw error || {};
    studioData = { ...data, days, pageTime: pt?.data && Array.isArray(pt.data.pages) ? pt.data : null, _at: Date.now() };
  } catch (err) {
    studioError = err?.code === '42501' ? 'This account is not an admin.' : err?.code === 'PGRST202' ? STUDIO_LATER : (err?.message || 'Couldn’t load the numbers. Press Refresh to try again.');
  }
  studioLoading = false;
  renderStudio();
}

// 75 -> "1m 15s", 3700 -> "1h 2m".
const fmtDuration = (sec) => {
  const n = Math.max(0, Math.round(Number(sec) || 0));
  if (n < 60) return `${n}s`;
  if (n < 3600) return `${Math.floor(n / 60)}m${n % 60 ? ` ${n % 60}s` : ''}`;
  return `${Math.floor(n / 3600)}h${Math.floor(n % 3600 / 60) ? ` ${Math.floor(n % 3600 / 60)}m` : ''}`;
};

function studioTile(label, value, sub = '', link = '') {
  return `<div class="fx-card p-4"><div class="text-[11px] fx-muted">${escapeHtml(label)}</div><div class="text-xl font-bold font-mono tracking-tight text-slate-900 dark:text-white mt-1">${escapeHtml(value)}</div>${sub ? `<div class="text-[11px] fx-muted mt-0.5">${escapeHtml(sub)}</div>` : ''}${link}</div>`;
}

function studioTable(title, head, rows, empty) {
  return `<div class="fx-card p-5 text-xs"><h2 class="sec-title mb-3">${escapeHtml(title)}</h2>${rows.length ? `
    <table class="w-full"><thead><tr class="text-left fx-muted text-[11px]">${head.map((h, i) => `<th scope="col" class="pb-2 font-medium ${i ? 'text-right' : ''}">${escapeHtml(h)}</th>`).join('')}</tr></thead>
    <tbody>${rows.map(r => `<tr class="border-t border-slate-100 dark:border-slate-800/80">${r.map((c, i) => `<td class="py-2 ${i ? 'text-right font-mono' : 'text-slate-800 dark:text-slate-200 truncate max-w-[220px]'}">${escapeHtml(c)}</td>`).join('')}</tr>`).join('')}</tbody></table>`
    : `<p class="fx-muted py-6 text-center">${escapeHtml(empty)}</p>`}</div>`;
}

// Counts as thin bars in the accent color, hover for exact numbers. restKey: a second count, in gray on top of the first.
function drawDailyBars(container, points, valueKey, tipHtml, restKey) {
  container.innerHTML = '';
  const width = container.clientWidth || 600, height = container.clientHeight || 180;
  const m = { t: 8, r: 4, b: 20, l: 30 };
  const x = d3.scaleBand().domain(points.map(p => p.day)).range([m.l, width - m.r]).paddingInner(points.length > 40 ? 0.15 : 0.25);
  const rest = (p) => restKey ? p[restKey] : 0, max = d3.max(points, p => p[valueKey] + rest(p)) || 0;
  const y = d3.scaleLinear().domain([0, Math.max(4, max)]).nice(4).range([height - m.b, m.t]);
  const dark = isDarkTheme();
  const svg = d3.select(container).append('svg').attr('width', width).attr('height', height).attr('class', 'block')
    .attr('role', 'img').attr('aria-label', restKey ? `${points.length} bars. Highest: ${fmtCount(d3.max(points, p => p[valueKey]))} ${valueKey}, ${fmtCount(d3.max(points, rest))} ${restKey}` : `${points.length} days, highest ${fmtCount(max)}`);
  svg.append('g').selectAll('line').data(y.ticks(4)).enter().append('line')
    .attr('x1', m.l).attr('x2', width - m.r).attr('y1', d => y(d)).attr('y2', d => y(d))
    .attr('stroke', dark ? '#1e293b' : '#eef2f6');
  svg.append('g').selectAll('text').data(y.ticks(4)).enter().append('text')
    .attr('x', m.l - 6).attr('y', d => y(d)).attr('dy', '0.32em').attr('text-anchor', 'end')
    .attr('font-size', 11).attr('fill', dark ? '#64748b' : '#94a3b8').text(d => fmtCount(d));
  // A few evenly spaced dates, always including the first and last; end labels anchor inward so they never clip. Wide bars have room below them.
  const n = points.length, k = Math.min(n, width < 400 ? 4 : 6), roomy = x.bandwidth() > 44;
  const ticks = [...new Set(d3.range(k).map(i => Math.round(i * (n - 1) / Math.max(1, k - 1))))];
  svg.append('g').selectAll('text').data(ticks).enter().append('text')
    .attr('x', i => x(points[i].day) + (roomy ? .5 : i === 0 ? 0 : i === n - 1 ? 1 : .5) * x.bandwidth())
    .attr('y', height - 5).attr('text-anchor', i => roomy ? 'middle' : i === 0 ? 'start' : i === n - 1 ? 'end' : 'middle')
    .attr('font-size', 11).attr('fill', dark ? '#64748b' : '#94a3b8').text(i => studioDate(points[i].day));
  const w = Math.min(36, x.bandwidth()), r = Math.min(4, w / 2);
  // From one count to another. The end of a bar is round; between two parts there's a gap.
  const bar = (p, from, to) => { const low = y(from) - (from ? 2 : 0), h = low - y(to); if (h <= 0) return ''; const x0 = x(p.day) + (x.bandwidth() - w) / 2, top = low - h, rr = to < p[valueKey] + rest(p) ? 0 : Math.min(r, h);
    return `M${x0},${low}V${top + rr}Q${x0},${top} ${x0 + rr},${top}H${x0 + w - rr}Q${x0 + w},${top} ${x0 + w},${top + rr}V${low}Z`; };
  svg.append('g').selectAll('path').data(points).enter().append('path').attr('d', p => bar(p, 0, p[valueKey])).attr('fill', dark ? '#34d399' : '#059669');
  if (restKey) svg.append('g').selectAll('path').data(points).enter().append('path').attr('d', p => bar(p, p[valueKey], p[valueKey] + rest(p))).attr('fill', dark ? '#64748b' : '#8594ac');
  const tip = d3.select(container).append('div').attr('class', 'folio-chart-tip').style('opacity', 0);
  // Full-height hit areas, wider than the bars.
  svg.append('g').selectAll('rect').data(points).enter().append('rect')
    .attr('x', p => x(p.day) - x.step() * x.paddingInner() / 2).attr('width', x.step()).attr('y', m.t).attr('height', height - m.t - m.b)
    .attr('fill', 'transparent')
    .on('mousemove', (event, p) => {
      const [mx, my] = d3.pointer(event, container);
      tip.html(tipHtml(p)); // first, so its width is known and it never runs off the side
      tip.style('opacity', 1).style('left', `${Math.max(0, Math.min(mx + 12, width - tip.node().offsetWidth))}px`).style('top', `${Math.max(0, my - 40)}px`);
    })
    .on('mouseleave', () => tip.style('opacity', 0));
}

// The numbers for the chosen days, or null after saying in el that they're on the way (or why they aren't).
function studioNumbers(el) {
  if (!studioLoading && !studioError && studioData?.days !== studioDays) loadStudio();
  if (studioData?.days === studioDays) return studioData;
  el.innerHTML = `<div class="fx-card p-8 text-center text-sm ${studioError ? 'text-rose-600 dark:text-rose-400' : 'fx-muted'}">${escapeHtml(studioError || 'Loading…')}</div>`;
  return null;
}
function renderStudioOverview() {
  const body = document.getElementById('studio-body'), d = studioNumbers(body); if (!d) return;
  const v = d.visits, u = d.users, pf = d.portfolios, sh = d.screenshots, range = `Last ${d.days} days`, stay = studioStay.data;
  loadStudioStay();
  const chart = (title, area, link, plot) => `<div class="fx-card p-5"><div class="flex items-baseline justify-between gap-3 mb-3"><h2 class="sec-title">${title}</h2><button type="button" data-studio-area="${area}" class="fx-link text-xs">${link}</button></div>${plot}</div>`;
  body.innerHTML = `
    ${studioError ? `<p class="text-xs text-rose-600 dark:text-rose-400">${escapeHtml(studioError)}</p>` : ''}
    <div class="grid grid-cols-2 lg:grid-cols-4 gap-3">
      ${studioTile('Visitors', fmtCount(v.visitors), `${fmtCount(v.visitors_today)} today · ${range.toLowerCase()}`)}
      ${studioTile('Page views', fmtCount(v.views), `${fmtCount(v.views_today)} today${d.pageTime?.timed ? ` · ${fmtDuration(d.pageTime.per_visit)} per visit` : ''}`)}
      ${studioTile('New sign-ups', fmtCount(u.new), `${fmtCount(u.total)} accounts in all`)}
      ${stay ? studioTile('Active members', fmtCount(stay.active.week), `Past 7 days · ${shareOf([stay.members, stay.active.week])} of members`, '<button type="button" data-studio-area="retention" class="fx-link text-[11px]">Who comes back</button>') : ''}
      ${studioTile('Pro members', fmtCount(u.pro), `${fmtCount(u.paying)} paying${u.canceling ? ` · ${fmtCount(u.canceling)} canceling` : ''}`)}
      ${studioTile('Monthly revenue', fmtUSD(d.mrr), 'Estimate at list price')}
      ${studioTile('Saved portfolios', fmtCount(pf.saved), `${fmtCount(pf.with_holdings)} with holdings${stay && pf.avg_positions != null ? `, ${pf.avg_positions} positions on average` : ''}`)}
      ${stay ? '' : studioTile('Avg. positions', pf.avg_positions == null ? '—' : String(pf.avg_positions), 'Per portfolio with holdings')}
      ${studioTile('Screenshot reads', fmtCount(sh.reads), `${fmtCount(sh.people)} people · ${fmtCount(sh.rows)} rows found`)}
    </div>
    <div class="grid grid-cols-1 lg:grid-cols-2 gap-4">
      ${chart('Visitors per day', 'visitors', 'See visits', '<div id="studio-visits-chart" class="relative h-[180px]"></div>')}
      ${chart('Sign-ups per day', 'members', 'See members', '<div id="studio-signups-chart" class="relative h-[180px]"></div>')}
    </div>
    <p class="text-[11px] fx-muted">Updated ${new Date(d.generated_at).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}. Visits show as totals, never by name. Your own, while signed in as an admin, aren’t counted.</p>`;
  drawDailyBars(document.getElementById('studio-visits-chart'), v.daily, 'visitors',
    p => `<div class="font-semibold">${escapeHtml(studioDate(p.day))}</div><div class="font-mono">${fmtCount(p.visitors)} visitors · ${fmtCount(p.views)} views</div>`);
  drawDailyBars(document.getElementById('studio-signups-chart'), u.daily, 'signups',
    p => `<div class="font-semibold">${escapeHtml(studioDate(p.day))}</div><div class="font-mono">${fmtCount(p.signups)} sign-ups</div>`);
}
// Visitors: which pages, and which sites send people here.
function renderStudioPages() {
  const el = document.getElementById('studio-pages'), d = studioNumbers(el); if (!d) return;
  const times = d.pageTime && new Map(d.pageTime.pages.map(t => [t.path, t.avg]));
  const row = (p) => { const n = pageName(p.path); return [n.startsWith('/') ? n : `${n} (${p.path})`, fmtCount(p.views), fmtCount(p.visitors), ...(times ? [times.has(p.path) ? fmtDuration(times.get(p.path)) : '—'] : [])]; };
  el.innerHTML = `<div class="grid grid-cols-1 lg:grid-cols-2 gap-4">
    ${studioTable('Top pages', ['Page', 'Views', 'Visitors', ...(times ? ['Avg. time'] : [])], d.visits.top_pages.map(row), 'No visits recorded yet.')}
    ${studioTable('Where visitors come from', ['Site', 'Views'], d.visits.top_referrers.map(r => [r.referrer, fmtCount(r.views)]), 'No other sites yet. Direct visits and bookmarks aren’t listed.')}</div>`;
}
// Members: the stocks they hold most.
function renderStudioHeld() {
  const el = document.getElementById('studio-held'), d = studioNumbers(el); if (!d) return;
  const pf = d.portfolios, top = pf.top_tickers, most = Math.max(1, ...top.map(t => t.holders));
  el.innerHTML = `<div class="fx-card p-5 text-xs"><div class="flex items-baseline justify-between gap-3 mb-3"><h2 class="sec-title">Most-held stocks</h2><span class="fx-muted">Across saved portfolios</span></div>
    ${top.length ? `<ul class="grid gap-x-10 gap-y-2" style="grid-template-columns:repeat(auto-fit,minmax(min(100%,340px),1fr))">${top.map(t => `<li class="grid items-center gap-3" style="grid-template-columns:3.5rem minmax(0,1fr) 4.75rem">
      <button type="button" data-studio-sym="${escapeHtml(t.ticker)}" class="font-ticker font-semibold text-left text-slate-800 dark:text-slate-100 hover:text-slate-900 dark:hover:text-white">${escapeHtml(t.ticker)}</button>
      <span class="h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden"><span class="block h-full rounded-full bg-slate-700 dark:bg-slate-300" style="width:${(t.holders / most * 100).toFixed(1)}%"></span></span>
      <span class="font-mono text-right text-slate-700 dark:text-slate-300">${fmtCount(t.holders)} <span class="fx-muted">· ${pf.with_holdings ? Math.round(t.holders / pf.with_holdings * 100) : 0}%</span></span></li>`).join('')}</ul>`
      : '<p class="fx-muted py-6 text-center">No saved portfolios with holdings yet.</p>'}</div>`;
}
