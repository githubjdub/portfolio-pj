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
  try {
    const [{ data, error }, pt] = await Promise.all([studioRpc('admin_stats', { days: studioDays }),
      supabaseClient.rpc('admin_page_time', { days: studioDays }).then(r => r, () => ({ data: null }))]); // optional until its migration runs
    if (error) throw error;
    studioData = { ...data, pageTime: pt?.data && Array.isArray(pt.data.pages) ? pt.data : null, _at: Date.now() };
  } catch (err) {
    studioError = err?.code === '42501' ? 'This account is not an admin.' : err?.code === 'PGRST202' ? 'Run the creator dashboard migration in Supabase first.' : (err?.message || 'Could not load stats.');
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

function studioTile(label, value, sub = '') {
  return `<div class="fx-card p-4"><div class="text-[11px] fx-muted">${escapeHtml(label)}</div><div class="text-xl font-bold font-mono tracking-tight text-slate-900 dark:text-white mt-1">${escapeHtml(value)}</div>${sub ? `<div class="text-[11px] fx-muted mt-0.5">${escapeHtml(sub)}</div>` : ''}</div>`;
}

function studioTable(title, head, rows, empty) {
  return `<div class="fx-card p-5 text-xs"><h2 class="text-sm font-semibold text-slate-900 dark:text-white mb-3">${escapeHtml(title)}</h2>${rows.length ? `
    <table class="w-full"><thead><tr class="text-left fx-muted text-[11px]">${head.map((h, i) => `<th scope="col" class="pb-2 font-medium ${i ? 'text-right' : ''}">${escapeHtml(h)}</th>`).join('')}</tr></thead>
    <tbody>${rows.map(r => `<tr class="border-t border-slate-100 dark:border-slate-800/80">${r.map((c, i) => `<td class="py-2 ${i ? 'text-right font-mono' : 'text-slate-800 dark:text-slate-200 truncate max-w-[220px]'}">${escapeHtml(c)}</td>`).join('')}</tr>`).join('')}</tbody></table>`
    : `<p class="fx-muted py-6 text-center">${escapeHtml(empty)}</p>`}</div>`;
}

// One series per chart: daily counts as thin bars in the accent color, hover for exact numbers.
function drawDailyBars(container, points, valueKey, tipHtml) {
  container.innerHTML = '';
  const width = container.clientWidth || 600, height = container.clientHeight || 180;
  const m = { t: 8, r: 4, b: 20, l: 30 };
  const x = d3.scaleBand().domain(points.map(p => p.day)).range([m.l, width - m.r]).paddingInner(points.length > 40 ? 0.15 : 0.25);
  const max = d3.max(points, p => p[valueKey]) || 0;
  const y = d3.scaleLinear().domain([0, Math.max(4, max)]).nice(4).range([height - m.b, m.t]);
  const dark = isDarkTheme();
  const svg = d3.select(container).append('svg').attr('width', width).attr('height', height).attr('class', 'block')
    .attr('role', 'img').attr('aria-label', `${points.length} days, highest ${fmtCount(max)}`);
  svg.append('g').selectAll('line').data(y.ticks(4)).enter().append('line')
    .attr('x1', m.l).attr('x2', width - m.r).attr('y1', d => y(d)).attr('y2', d => y(d))
    .attr('stroke', dark ? '#1e293b' : '#eef2f6');
  svg.append('g').selectAll('text').data(y.ticks(4)).enter().append('text')
    .attr('x', m.l - 6).attr('y', d => y(d)).attr('dy', '0.32em').attr('text-anchor', 'end')
    .attr('font-size', 10).attr('fill', dark ? '#64748b' : '#94a3b8').text(d => fmtCount(d));
  // A few evenly spaced dates, always including the first and last; end labels anchor inward so they never clip.
  const n = points.length, k = Math.min(n, width < 400 ? 4 : 6);
  const ticks = [...new Set(d3.range(k).map(i => Math.round(i * (n - 1) / Math.max(1, k - 1))))];
  svg.append('g').selectAll('text').data(ticks).enter().append('text')
    .attr('x', i => i === 0 ? x(points[i].day) : i === n - 1 ? x(points[i].day) + x.bandwidth() : x(points[i].day) + x.bandwidth() / 2)
    .attr('y', height - 5).attr('text-anchor', i => i === 0 && n > 1 ? 'start' : i === n - 1 && n > 1 ? 'end' : 'middle')
    .attr('font-size', 10).attr('fill', dark ? '#64748b' : '#94a3b8').text(i => studioDate(points[i].day));
  const r = Math.min(4, x.bandwidth() / 2);
  const bar = (p) => { const h = Math.max(0, y(0) - y(p[valueKey])); if (!h) return ''; const x0 = x(p.day), w = x.bandwidth(), top = y(0) - h, rr = Math.min(r, h);
    return `M${x0},${y(0)}V${top + rr}Q${x0},${top} ${x0 + rr},${top}H${x0 + w - rr}Q${x0 + w},${top} ${x0 + w},${top + rr}V${y(0)}Z`; };
  svg.append('g').selectAll('path').data(points).enter().append('path').attr('d', bar).attr('fill', dark ? '#34d399' : '#059669');
  const tip = d3.select(container).append('div').attr('class', 'folio-chart-tip').style('opacity', 0);
  // Full-height hit areas, wider than the bars.
  svg.append('g').selectAll('rect').data(points).enter().append('rect')
    .attr('x', p => x(p.day) - x.step() * x.paddingInner() / 2).attr('width', x.step()).attr('y', m.t).attr('height', height - m.t - m.b)
    .attr('fill', 'transparent')
    .on('mousemove', (event, p) => {
      const [mx, my] = d3.pointer(event, container);
      tip.style('opacity', 1).style('left', `${Math.min(mx + 12, width - 150)}px`).style('top', `${Math.max(0, my - 40)}px`).html(tipHtml(p));
    })
    .on('mouseleave', () => tip.style('opacity', 0));
}
