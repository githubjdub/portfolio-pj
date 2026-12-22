// ---- Studio: visits over time (Google Trends-style ranges) and when people visit (day × hour) ----
// [key, label, length in ms or null for all time, step]; step 'auto' lets the database pick from the range's length.
const TRAFFIC_RANGES = [
  ['1h', 'Past hour', 3_600_000, 'minute'], ['4h', 'Past 4 hours', 4 * 3_600_000, '5min'], ['1d', 'Past day', 86_400_000, '15min'],
  ['7d', 'Past 7 days', 7 * 86_400_000, 'hour'], ['30d', 'Past 30 days', 30 * 86_400_000, 'day'], ['90d', 'Past 90 days', 90 * 86_400_000, 'day'],
  ['12m', 'Past 12 months', 365 * 86_400_000, 'week'], ['5y', 'Past 5 years', 5 * 365 * 86_400_000, 'month'], ['all', 'All time', null, 'auto']
];
const STEP_WORDS = { minute: 'per minute', '5min': 'per 5 minutes', '15min': 'per 15 minutes', hour: 'per hour', day: 'per day', week: 'per week', month: 'per month' };
const viewerTz = (() => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'; } catch { return 'UTC'; } })();
let studioTraffic = { range: '7d', from: '', to: '', place: '', metric: 'visitors', data: null, key: '', loading: false, error: '', drawn: '' };

// Place filter: '' everywhere, 'US' a country, 'US-CA' a state. Left out of the request when not used,
// so the chart works before the database setup that added it.
function placeArgs() {
  const [country, region] = studioTraffic.place.split('-');
  return country ? { p_country: country, ...(region ? { p_region: region } : {}) } : {};
}
const placeName = (place) => { const [c, r] = place.split('-'); return r ? `${US_STATES[r] || r}, US` : c ? countryName(c) : 'Everywhere'; };

function trafficRequest() {
  const r = studioTraffic.range;
  if (r === 'custom') {
    if (!studioTraffic.from || !studioTraffic.to) return null;
    const from = new Date(`${studioTraffic.from}T00:00:00`), to = new Date(`${studioTraffic.to}T00:00:00`);
    to.setDate(to.getDate() + 1); // the end date is included
    return { label: `${fmtShortDate(from)} – ${fmtShortDate(new Date(to - 1))}`, args: { p_from: from.toISOString(), p_to: to.toISOString(), p_bucket: 'auto', p_tz: viewerTz, ...placeArgs() } };
  }
  const [, label, ms, bucket] = TRAFFIC_RANGES.find(x => x[0] === r) || TRAFFIC_RANGES[3];
  return { label, args: { p_from: ms ? new Date(Date.now() - ms).toISOString() : null, p_to: null, p_bucket: bucket, p_tz: viewerTz, ...placeArgs() } };
}

async function loadStudioTraffic() {
  const req = trafficRequest();
  if (!req || studioTraffic.loading) return;
  const key = `${studioTraffic.range}|${studioTraffic.from}|${studioTraffic.to}|${studioTraffic.place}`;
  studioTraffic.loading = true; studioTraffic.error = '';
  renderStudioTraffic();
  const { data, error } = await supabaseClient.rpc('admin_traffic', req.args).then(r => r, e => ({ error: e }));
  studioTraffic.loading = false;
  if (error) {
    studioTraffic.data = null;
    studioTraffic.error = error.code === 'PGRST202' ? `Run the latest database setup (all_migrations.sql) to see visits over time${studioTraffic.place ? ' for one place' : ''}.`
      : /too_many_points/.test(error.message || '') ? 'That range is too long for this step. Pick a shorter range.' : `Visits didn't load: ${error.message || error}`;
  } else if (!data || !Array.isArray(data.series) || !Array.isArray(data.heat)) {
    studioTraffic.data = null; studioTraffic.error = "Visits didn't load: the server sent an unexpected reply.";
  } else { studioTraffic.data = { ...data, tz: String(data.tz || viewerTz), label: req.label }; }
  studioTraffic.key = key; studioTraffic.drawn = '';
  renderStudioTraffic();
}

// Local wall-clock time from the database ('2026-12-18T14:00') as a Date in this browser's time zone.
const trafficTime = (t) => { const [d, hm] = t.split('T'); const [y, mo, da] = d.split('-').map(Number); const [h, mi] = hm.split(':').map(Number); return new Date(y, mo - 1, da, h, mi); };
function trafficTimeLabel(date, bucket, long = false) {
  const o = { hour: 'numeric', minute: '2-digit' };
  if (['minute', '5min', '15min'].includes(bucket)) return date.toLocaleString('en-US', long ? { weekday: 'short', month: 'short', day: 'numeric', ...o } : o);
  if (bucket === 'hour') return date.toLocaleString('en-US', long ? { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric' } : { month: 'short', day: 'numeric' });
  if (bucket === 'day') return date.toLocaleDateString('en-US', long ? { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' } : { month: 'short', day: 'numeric' });
  if (bucket === 'week') return long ? `Week of ${date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}` : date.toLocaleDateString('en-US', { month: 'short', year: '2-digit' });
  return date.toLocaleDateString('en-US', { month: long ? 'long' : 'short', year: 'numeric' });
}

function renderStudioTraffic() {
  const el = document.getElementById('studio-traffic');
  el.classList.toggle('hidden', !accountPlan.isAdmin);
  if (!accountPlan.isAdmin) return;
  const key = `${studioTraffic.range}|${studioTraffic.from}|${studioTraffic.to}|${studioTraffic.place}`;
  if (studioTraffic.key !== key && !studioTraffic.loading && trafficRequest()) { loadStudioTraffic(); return; }
  if (el.contains(document.activeElement) && document.activeElement.matches('input[type=date]')) return; // don't redraw while picking a date
  const dark = isDarkTheme(), d = studioTraffic.data, m = studioTraffic.metric;
  const drawKey = [key, m, dark, el.clientWidth, studioTraffic.loading, studioTraffic.error, d?.to, studioGeo.world?.countries?.length || 0].join('|');
  if (studioTraffic.drawn === drawKey) return;
  studioTraffic.drawn = drawKey;
  const field = 'px-3 py-1.5 rounded-xl bg-white dark:bg-folio-darkSurface border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white font-medium';
  const seg = (val, text) => `<button type="button" data-traffic-metric="${val}" aria-pressed="${m === val}" class="px-3 py-1.5 rounded-lg">${text}</button>`;
  const custom = studioTraffic.range === 'custom';
  const today = new Date(Date.now() - new Date().getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
  const body = studioTraffic.loading && !d ? '<p class="fx-muted py-16 text-center">Loading visits…</p>'
    : studioTraffic.error ? `<p class="text-rose-600 dark:text-rose-400 py-10 text-center">${escapeHtml(studioTraffic.error)}</p>`
    : !d ? `<p class="fx-muted py-10 text-center">Pick a start and end date.</p>`
    : `<div class="flex flex-wrap items-baseline gap-x-6 gap-y-1">
        <div><span class="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">${fmtCount(d.visitors)}</span> <span class="fx-muted">visitors</span></div>
        <div><span class="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">${fmtCount(d.views)}</span> <span class="fx-muted">page views</span></div>
        <div class="fx-muted">${studioTraffic.place ? `${escapeHtml(placeName(studioTraffic.place))} · ` : ''}${escapeHtml(d.label)} · ${STEP_WORDS[d.bucket] || ''} · times in ${escapeHtml(d.tz.replace(/_/g, ' '))}</div>
      </div>
      <div id="studio-traffic-chart" class="relative h-[220px] ${studioTraffic.loading ? 'opacity-50' : ''}"></div>
      <div class="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-3">
        <div class="flex flex-wrap items-baseline justify-between gap-2"><h3 class="text-sm font-semibold text-slate-900 dark:text-white">When people visit</h3><span id="studio-traffic-peak" class="fx-muted"></span></div>
        <div id="studio-traffic-heat" class="relative"></div>
        <div class="flex items-center gap-2 fx-muted" aria-hidden="true"><span>Fewer</span><span class="flex">${GEO_RAMP[dark ? 'dark' : 'light'].map(c => `<span class="w-6 h-2 first:rounded-l last:rounded-r" style="background:${c}"></span>`).join('')}</span><span>More</span><span class="ml-3 inline-flex items-center gap-1"><span class="w-3 h-2 rounded-sm" style="background:${GEO_NONE[dark ? 'dark' : 'light']}"></span>None</span></div>
      </div>`;
  el.innerHTML = `<div class="fx-card p-5 space-y-4 text-xs">
    <div class="flex flex-wrap items-end justify-between gap-3">
      <div><h2 class="text-sm font-semibold text-slate-900 dark:text-white">Visits over time</h2>
        <p class="fx-muted mt-0.5">Like Google Trends, but for your site. Pick a state or country to see just its visits. Visits from browsers you've used as an admin aren't counted, including earlier ones.</p></div>
      <div class="flex flex-wrap items-center gap-2">
        <label class="inline-flex items-center gap-2"><span class="sr-only">Place</span>
          <select id="studio-traffic-place" class="${field} max-w-[11rem]">${placeOptions()}</select></label>
        <label class="inline-flex items-center gap-2"><span class="sr-only">Time range</span>
          <select id="studio-traffic-range" class="${field}">
            ${TRAFFIC_RANGES.map(([k, label]) => `<option value="${k}" ${studioTraffic.range === k ? 'selected' : ''}>${label}</option>`).join('')}
            <option value="custom" ${custom ? 'selected' : ''}>Custom range…</option>
          </select></label>
        ${custom ? `<input id="studio-traffic-from" type="date" max="${today}" value="${escapeHtml(studioTraffic.from)}" aria-label="Start date" class="${field}">
          <span class="fx-muted">to</span>
          <input id="studio-traffic-to" type="date" max="${today}" value="${escapeHtml(studioTraffic.to)}" aria-label="End date" class="${field}">` : ''}
        <div role="group" aria-label="Measure" class="inline-flex p-1 rounded-xl bg-slate-100 dark:bg-folio-darkSurface border border-slate-200 dark:border-slate-800 font-semibold">${seg('visitors', 'Visitors')}${seg('views', 'Page views')}</div>
      </div>
    </div>
    ${body}
  </div>`;
  if (!d || studioTraffic.error) return;
  drawTrafficLine(document.getElementById('studio-traffic-chart'), d, m, dark);
  drawTrafficHeat(document.getElementById('studio-traffic-heat'), d, m, dark);
}

// Everywhere, the US and each state, then the other countries visits came from (from the map's data).
function placeOptions() {
  const cur = studioTraffic.place;
  const opt = (v, label) => `<option value="${v}" ${cur === v ? 'selected' : ''}>${escapeHtml(label)}</option>`;
  const states = Object.entries(US_STATES).sort((a, b) => a[1].localeCompare(b[1])).map(([c, n]) => opt(`US-${c}`, n)).join('');
  const seen = Array.isArray(studioGeo.world?.countries) ? studioGeo.world.countries.map(r => r.country).filter(c => c && c !== 'US') : [];
  if (cur && !cur.startsWith('US') && !seen.includes(cur)) seen.push(cur);
  const countries = [...new Set(seen)].map(c => [c, countryName(c)]).sort((a, b) => a[1].localeCompare(b[1])).map(([c, n]) => opt(c, n)).join('');
  return `${opt('', 'Everywhere')}${opt('US', 'United States')}<optgroup label="US states">${states}</optgroup>${countries ? `<optgroup label="Other countries">${countries}</optgroup>` : ''}`;
}

function drawTrafficLine(container, d, m, dark) {
  const pts = d.series.map(p => ({ ...p, date: trafficTime(p.t) }));
  const width = container.clientWidth || 600, height = container.clientHeight || 220;
  const mg = { t: 10, r: 8, b: 22, l: 34 };
  const w = width - mg.l - mg.r, h = height - mg.t - mg.b;
  const svg = d3.select(container).append('svg').attr('width', width).attr('height', height).attr('class', 'block')
    .attr('role', 'img').attr('aria-label', `${m === 'visitors' ? 'Visitors' : 'Page views'} ${STEP_WORDS[d.bucket]}, ${pts.length} points, highest ${fmtCount(d3.max(pts, p => p[m]) || 0)}`);
  const g = svg.append('g').attr('transform', `translate(${mg.l},${mg.t})`);
  const x = d3.scaleTime().domain(d3.extent(pts, p => p.date)).range([0, w]);
  const y = d3.scaleLinear().domain([0, Math.max(4, d3.max(pts, p => p[m]) || 0)]).nice(4).range([h, 0]);
  const ink = dark ? '#64748b' : '#94a3b8', accent = dark ? '#34d399' : '#059669';
  g.append('g').selectAll('line').data(y.ticks(4)).enter().append('line').attr('x1', 0).attr('x2', w).attr('y1', v => y(v)).attr('y2', v => y(v)).attr('stroke', dark ? '#1e293b' : '#eef2f6');
  g.append('g').selectAll('text').data(y.ticks(4).filter(Number.isInteger)).enter().append('text').attr('x', -8).attr('y', v => y(v)).attr('dy', '0.32em').attr('text-anchor', 'end').attr('font-size', 10).attr('fill', ink).text(v => fmtCount(v));
  const ticks = x.ticks(width < 500 ? 4 : 7);
  g.append('g').selectAll('text').data(ticks).enter().append('text').attr('x', t => x(t)).attr('y', h + 16).attr('text-anchor', (t, i) => i === 0 && x(t) < 30 ? 'start' : x(t) > w - 30 ? 'end' : 'middle')
    .attr('font-size', 10).attr('fill', ink).text(t => trafficTimeLabel(t, d.bucket));
  if (pts.length === 1) {
    g.append('circle').attr('cx', w / 2).attr('cy', y(pts[0][m])).attr('r', 4).attr('fill', accent);
  } else {
    const curve = pts.length > 60 ? d3.curveLinear : d3.curveMonotoneX;
    g.append('path').datum(pts).attr('fill', accent).attr('fill-opacity', dark ? 0.16 : 0.1)
      .attr('d', d3.area().x(p => x(p.date)).y0(h).y1(p => y(p[m])).curve(curve));
    g.append('path').datum(pts).attr('fill', 'none').attr('stroke', accent).attr('stroke-width', 2).attr('stroke-linejoin', 'round')
      .attr('d', d3.line().x(p => x(p.date)).y(p => y(p[m])).curve(curve));
  }
  // Crosshair: a dot and tooltip on the nearest point.
  const dot = g.append('circle').attr('r', 4).attr('fill', accent).attr('stroke', dark ? '#0f1621' : '#fff').attr('stroke-width', 2).style('opacity', 0);
  const rule = g.append('line').attr('y1', 0).attr('y2', h).attr('stroke', ink).attr('stroke-dasharray', '3,3').style('opacity', 0);
  const tip = d3.select(container).append('div').attr('class', 'folio-chart-tip').style('opacity', 0);
  const bisect = d3.bisector(p => p.date).center;
  g.append('rect').attr('width', Math.max(1, w)).attr('height', Math.max(1, h)).attr('fill', 'transparent')
    .on('mousemove', (event) => {
      const [mx] = d3.pointer(event);
      const p = pts[Math.max(0, Math.min(pts.length - 1, bisect(pts, x.invert(mx))))];
      const px = pts.length === 1 ? w / 2 : x(p.date);
      dot.attr('cx', px).attr('cy', y(p[m])).style('opacity', 1);
      rule.attr('x1', px).attr('x2', px).style('opacity', 1);
      tip.style('opacity', 1).style('left', `${Math.min(mg.l + px + 12, width - 170)}px`).style('top', `${Math.max(0, mg.t + y(p[m]) - 48)}px`)
        .html(`<div class="font-semibold">${escapeHtml(trafficTimeLabel(p.date, d.bucket, true))}</div><div class="font-mono">${fmtCount(p.visitors)} visitors · ${fmtCount(p.views)} views</div>`);
    })
    .on('mouseleave', () => { dot.style('opacity', 0); rule.style('opacity', 0); tip.style('opacity', 0); });
}

// Day of week × hour of day. Darker (brighter in dark mode) means more.
function drawTrafficHeat(container, d, m, dark) {
  const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  const cells = new Map(d.heat.map(c => [`${c.dow}-${c.hour}`, c]));
  const max = d3.max(d.heat, c => c[m]) || 0;
  const hourName = (hr) => `${hr % 12 || 12} ${hr < 12 ? 'AM' : 'PM'}`;
  const peakEl = document.getElementById('studio-traffic-peak');
  if (!max) { container.innerHTML = '<p class="fx-muted py-6 text-center">No visits in this range.</p>'; peakEl.textContent = ''; return; }
  const peak = [...d.heat].sort((a, b) => b[m] - a[m])[0];
  const byHour = d3.range(24).map(hr => d3.sum(d.heat.filter(c => c.hour === hr), c => c[m]));
  const byDay = d3.range(1, 8).map(dw => d3.sum(d.heat.filter(c => c.dow === dw), c => c[m]));
  const topHour = byHour.indexOf(d3.max(byHour)), topDay = byDay.indexOf(d3.max(byDay));
  peakEl.textContent = `Busiest: ${DAYS[peak.dow - 1]}s around ${hourName(peak.hour)} · busiest hour overall ${hourName(topHour)} · busiest day ${DAYS[topDay]}`;
  const width = container.clientWidth || 600;
  const left = 34, gap = 2, cw = Math.max(6, (width - left) / 24 - gap), ch = Math.min(22, Math.max(12, cw * 0.8));
  const height = 7 * (ch + gap) + 18;
  const steps = d3.scaleQuantize().domain([0, max]).range(GEO_RAMP[dark ? 'dark' : 'light']);
  const ink = dark ? '#64748b' : '#94a3b8';
  const svg = d3.select(container).append('svg').attr('width', width).attr('height', height).attr('class', 'block')
    .attr('role', 'img').attr('aria-label', `Visits by day of week and hour. ${peakEl.textContent}`);
  svg.append('g').selectAll('text').data(DAYS).enter().append('text').attr('x', 0).attr('y', (_, i) => i * (ch + gap) + ch / 2).attr('dy', '0.32em').attr('font-size', 10).attr('fill', ink).text(t => t);
  svg.append('g').selectAll('text').data(d3.range(0, 24, 3)).enter().append('text').attr('x', hr => left + hr * (cw + gap)).attr('y', height - 4).attr('font-size', 10).attr('fill', ink)
    .text(hr => hr === 0 ? '12a' : hr === 12 ? '12p' : `${hr % 12}${hr < 12 ? 'a' : 'p'}`);
  const data = d3.range(1, 8).flatMap(dw => d3.range(24).map(hr => ({ dow: dw, hour: hr, c: cells.get(`${dw}-${hr}`) })));
  const tip = d3.select(container).append('div').attr('class', 'folio-chart-tip').style('opacity', 0);
  svg.append('g').selectAll('rect').data(data).enter().append('rect')
    .attr('x', c => left + c.hour * (cw + gap)).attr('y', c => (c.dow - 1) * (ch + gap)).attr('width', cw).attr('height', ch).attr('rx', 3)
    .attr('fill', c => c.c?.[m] ? steps(c.c[m]) : GEO_NONE[dark ? 'dark' : 'light'])
    .on('mousemove', (event, c) => {
      const [mx, my] = d3.pointer(event, container);
      tip.style('opacity', 1).style('left', `${Math.min(mx + 12, width - 170)}px`).style('top', `${Math.max(0, my - 44)}px`)
        .html(`<div class="font-semibold">${DAYS[c.dow - 1]}s, ${hourName(c.hour)}–${hourName((c.hour + 1) % 24)}</div><div class="font-mono">${fmtCount(c.c?.visitors || 0)} visitors · ${fmtCount(c.c?.views || 0)} views</div>`);
    })
    .on('mouseleave', () => tip.style('opacity', 0));
}
