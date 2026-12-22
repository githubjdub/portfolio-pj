// ---- Studio: visitors by country (map, ranking and trend, like Google Trends' "interest by region") ----
const ISO_NUM = '533:AW,4:AF,24:AO,660:AI,248:AX,8:AL,20:AD,784:AE,32:AR,51:AM,16:AS,10:AQ,260:TF,28:AG,36:AU,40:AT,31:AZ,108:BI,56:BE,204:BJ,535:BQ,854:BF,50:BD,100:BG,48:BH,44:BS,70:BA,652:BL,112:BY,84:BZ,60:BM,68:BO,76:BR,52:BB,96:BN,64:BT,74:BV,72:BW,140:CF,124:CA,166:CC,756:CH,152:CL,156:CN,384:CI,120:CM,180:CD,178:CG,184:CK,170:CO,174:KM,132:CV,188:CR,192:CU,531:CW,162:CX,136:KY,196:CY,203:CZ,276:DE,262:DJ,212:DM,208:DK,214:DO,12:DZ,218:EC,818:EG,232:ER,732:EH,724:ES,233:EE,231:ET,246:FI,242:FJ,238:FK,250:FR,234:FO,583:FM,266:GA,826:GB,268:GE,831:GG,288:GH,292:GI,324:GN,312:GP,270:GM,624:GW,226:GQ,300:GR,308:GD,304:GL,320:GT,254:GF,316:GU,328:GY,344:HK,334:HM,340:HN,191:HR,332:HT,348:HU,360:ID,833:IM,356:IN,86:IO,372:IE,364:IR,368:IQ,352:IS,376:IL,380:IT,388:JM,832:JE,400:JO,392:JP,398:KZ,404:KE,417:KG,116:KH,296:KI,659:KN,410:KR,414:KW,418:LA,422:LB,430:LR,434:LY,662:LC,438:LI,144:LK,426:LS,440:LT,442:LU,428:LV,446:MO,663:MF,504:MA,492:MC,498:MD,450:MG,462:MV,484:MX,584:MH,807:MK,466:ML,470:MT,104:MM,499:ME,496:MN,580:MP,508:MZ,478:MR,500:MS,474:MQ,480:MU,454:MW,458:MY,175:YT,516:NA,540:NC,562:NE,574:NF,566:NG,558:NI,570:NU,528:NL,578:NO,524:NP,520:NR,554:NZ,512:OM,586:PK,591:PA,612:PN,604:PE,608:PH,585:PW,598:PG,616:PL,630:PR,408:KP,620:PT,600:PY,275:PS,258:PF,634:QA,638:RE,642:RO,643:RU,646:RW,682:SA,729:SD,686:SN,702:SG,239:GS,654:SH,744:SJ,90:SB,694:SL,222:SV,674:SM,706:SO,666:PM,688:RS,728:SS,678:ST,740:SR,703:SK,705:SI,752:SE,748:SZ,534:SX,690:SC,760:SY,796:TC,148:TD,768:TG,764:TH,762:TJ,772:TK,795:TM,626:TL,776:TO,780:TT,788:TN,792:TR,798:TV,158:TW,834:TZ,800:UG,804:UA,581:UM,858:UY,840:US,860:UZ,336:VA,670:VC,862:VE,92:VG,850:VI,704:VN,548:VU,876:WF,882:WS,887:YE,710:ZA,894:ZM,716:ZW'; // world-atlas numeric id → two-letter code
const WORLD_URL = 'https://cdn.jsdelivr.net/npm/world-atlas@2/countries-110m.json';
const US_URL = 'https://cdn.jsdelivr.net/npm/us-atlas@3/states-10m.json';
const TOPOJSON_URL = 'https://cdn.jsdelivr.net/npm/topojson-client@3/dist/topojson-client.min.js';
// Sequential single-hue ramp, light to dark (light mode) and dark to light (dark mode); "none" is the empty-area fill.
const GEO_RAMP = { light: ['#d1fae5', '#a7f3d0', '#34d399', '#059669', '#065f46'], dark: ['#064e3b', '#047857', '#10b981', '#34d399', '#a7f3d0'] };
const GEO_NONE = { light: '#e9eef3', dark: '#1e293b' };
// scope 'US' (states, the default) or 'world' (countries). Each scope keeps its own selected area.
let studioGeo = { days: 0, world: null, us: null, loading: false, error: '', usError: '', metric: 'visitors', scope: 'US', selected: { US: '', world: '' }, drawn: '' };
const mapShapes = {}, mapLoading = {};
let countryNamer = null;
const countryName = (cc) => {
  try { countryNamer = countryNamer || new Intl.DisplayNames(['en'], { type: 'region' }); return countryNamer.of(cc) || cc; } catch { return cc; }
};

function loadTopojson() {
  return window.topojson ? Promise.resolve() : new Promise((resolve, reject) => {
    const el = document.createElement('script');
    el.src = TOPOJSON_URL; el.async = true; el.onload = resolve; el.onerror = () => reject(new Error('Map library did not load.'));
    document.head.appendChild(el);
  });
}

// Map outlines for a scope, each feature tagged with its two-letter code.
function loadMapShapes(scope) {
  if (mapShapes[scope]) return Promise.resolve(mapShapes[scope]);
  if (mapLoading[scope]) return mapLoading[scope];
  const byName = Object.fromEntries(Object.entries(US_STATES).map(([c, n]) => [n, c]));
  mapLoading[scope] = Promise.all([loadTopojson(), fetch(scope === 'US' ? US_URL : WORLD_URL).then(r => { if (!r.ok) throw new Error('The map did not load.'); return r.json(); })])
    .then(([, topo]) => {
      const obj = scope === 'US' ? topo.objects.states : topo.objects.countries;
      let features = window.topojson.feature(topo, obj).features;
      if (scope === 'US') features = features.map(f => ({ ...f, cc: byName[f.properties?.name] || '' })).filter(f => f.cc); // 50 states and DC
      else {
        const codes = new Map(ISO_NUM.split(',').map(p => { const [n, cc] = p.split(':'); return [Number(n), cc]; }));
        features = features.filter(f => f.id !== '010').map(f => ({ ...f, cc: codes.get(Number(f.id)) || '' })); // drop Antarctica
      }
      return (mapShapes[scope] = { features, borders: window.topojson.mesh(topo, obj, (x, y) => x !== y) });
    })
    .catch(err => { mapLoading[scope] = null; throw err; });
  return mapLoading[scope];
}

async function loadStudioGeo() {
  if (studioGeo.loading) return;
  studioGeo.loading = true; studioGeo.error = ''; studioGeo.usError = '';
  const days = studioDays;
  const [world, us] = await Promise.all([
    studioRpc('admin_geo', { days }).then(r => r, error => ({ error })),
    studioRpc('admin_geo_regions', { days, p_country: 'US' }).then(r => r, error => ({ error }))
  ]);
  const why = (err, what) => err?.code === 'PGRST202' ? `Run the latest database setup (all_migrations.sql) to see ${what}.` : `${what[0].toUpperCase()}${what.slice(1)} didn't load: ${err?.message || err}`;
  studioGeo.world = world.error ? null : world.data;
  studioGeo.error = world.error ? why(world.error, 'countries') : '';
  studioGeo.us = us.error ? null : us.data;
  studioGeo.usError = us.error ? why(us.error, 'US states') : '';
  studioGeo.days = days; studioGeo.drawn = ''; studioGeo.loading = false;
  renderStudioGeo();
  renderStudioTraffic(); // its place list includes the countries just loaded
}

// The current scope as one shape: rows of { code, visitors, views }, names, daily rows and the empty-area count.
function geoView() {
  const us = studioGeo.scope === 'US';
  const d = us ? studioGeo.us : studioGeo.world;
  if (!d || !Array.isArray(us ? d.regions : d.countries) || !Array.isArray(d.daily)) return null; // nothing yet, or an unexpected reply
  return {
    us, days: d.days, since: d.since, unknown: d.unknown,
    rows: (us ? d.regions.map(r => ({ code: r.region, visitors: r.visitors, views: r.views })) : d.countries.map(r => ({ code: r.country, visitors: r.visitors, views: r.views }))),
    daily: d.daily.map(r => ({ code: us ? r.region : r.country, day: r.day, visitors: r.visitors, views: r.views })),
    name: us ? (c) => US_STATES[c] || c : countryName,
    noun: us ? ['state', 'states'] : ['country', 'countries']
  };
}

// Visitors/page views per day for one area, with the empty days filled in.
function geoDaily(v, code) {
  const byDay = new Map(v.daily.filter(r => r.code === code).map(r => [r.day, r]));
  const [y, mo, da] = String(v.since).slice(0, 10).split('-').map(Number); // a date, or (older setup) midnight UTC
  return d3.range(v.days).map(i => {
    const day = new Date(Date.UTC(y, mo - 1, da + i)).toISOString().slice(0, 10);
    const r = byDay.get(day);
    return { day, visitors: r?.visitors || 0, views: r?.views || 0 };
  });
}

function renderStudioGeo() {
  const el = document.getElementById('studio-geo');
  el.classList.toggle('hidden', !accountPlan.isAdmin);
  if (!accountPlan.isAdmin) return;
  if (studioGeo.days !== studioDays && !studioGeo.loading) { el.innerHTML = '<div class="fx-card p-8 text-center text-sm fx-muted">Loading visitor locations…</div>'; studioGeo.drawn = ''; loadStudioGeo(); return; }
  if (studioGeo.loading) return;
  const dark = isDarkTheme(), scope = studioGeo.scope, m = studioGeo.metric;
  const key = [studioGeo.days, m, scope, studioGeo.selected[scope], dark, el.clientWidth, studioGeo.error, studioGeo.usError].join('|');
  if (studioGeo.drawn === key) return;
  studioGeo.drawn = key;
  const v = geoView();
  const label = m === 'visitors' ? 'Visitors' : 'Page views';
  const seg = (attr, val, text, on) => `<button type="button" ${attr}="${val}" aria-pressed="${on}" class="px-3 py-1.5 rounded-lg">${text}</button>`;
  const head = `<div class="flex flex-wrap items-end justify-between gap-3">
      <div><h2 class="text-sm font-semibold text-slate-900 dark:text-white">Where visitors are</h2>
        <p class="fx-muted mt-0.5 max-w-2xl">Last ${studioDays} days. ${dark ? 'Brighter' : 'Darker'} means more ${m === 'visitors' ? 'visitors' : 'page views'}. Locations come from an IP lookup (a VPN can move someone), or the time zone when that isn't available. Visits from browsers you've used as an admin aren't counted, including earlier ones.</p></div>
      <div class="flex flex-wrap gap-2">
        <div role="group" aria-label="Area" class="inline-flex p-1 rounded-xl bg-slate-100 dark:bg-folio-darkSurface border border-slate-200 dark:border-slate-800 font-semibold">${seg('data-geo-scope', 'US', 'United States', scope === 'US')}${seg('data-geo-scope', 'world', 'World', scope === 'world')}</div>
        <div role="group" aria-label="Measure" class="inline-flex p-1 rounded-xl bg-slate-100 dark:bg-folio-darkSurface border border-slate-200 dark:border-slate-800 font-semibold">${seg('data-geo-metric', 'visitors', 'Visitors', m === 'visitors')}${seg('data-geo-metric', 'views', 'Page views', m === 'views')}</div>
      </div>
    </div>`;
  const err = scope === 'US' ? studioGeo.usError : studioGeo.error;
  if (!v) { el.innerHTML = `<div class="fx-card p-5 space-y-4 text-xs">${head}<p class="${err ? 'text-rose-600 dark:text-rose-400' : 'fx-muted'} py-6 text-center">${escapeHtml(err || 'Nothing to show yet.')}</p></div>`; return; }
  const rows = [...v.rows].sort((x, y) => y[m] - x[m] || y.visitors - x.visitors);
  const total = rows.reduce((t, r) => t + r[m], 0) + (v.unknown?.[m] || 0);
  const max = rows[0]?.[m] || 0;
  const share = (n) => total ? `${(n / total * 100).toFixed(n / total < 0.1 ? 1 : 0)}%` : '0%';
  if (!rows.some(r => r.code === studioGeo.selected[scope])) studioGeo.selected[scope] = rows[0]?.code || '';
  const selCode = studioGeo.selected[scope];
  const sel = rows.find(r => r.code === selCode);
  const inTop = v.daily.some(r => r.code === selCode);
  const unknownNote = v.unknown?.[m] ? `${fmtCount(v.unknown[m])} ${m === 'visitors' ? 'visitor' : 'view'}${v.unknown[m] === 1 ? '' : 's'} (${share(v.unknown[m])}) ${v.us ? 'from the US with no state' : 'with no country'}, mostly from before this was added${v.us ? ' or while the location lookup was off' : ''}.` : '';
  el.innerHTML = `<div class="fx-card p-5 space-y-4 text-xs">${head}
    <div class="grid grid-cols-1 lg:grid-cols-5 gap-5">
      <div class="lg:col-span-3 space-y-2">
        <div id="studio-geo-map" class="relative w-full ${v.us ? 'aspect-[8/5]' : 'aspect-[2/1]'}" role="img" aria-label="Map of ${label.toLowerCase()} by ${v.noun[0]}"></div>
        <div class="flex items-center gap-2 fx-muted" aria-hidden="true"><span>Fewer</span><span class="flex">${GEO_RAMP[dark ? 'dark' : 'light'].map(c => `<span class="w-6 h-2 first:rounded-l last:rounded-r" style="background:${c}"></span>`).join('')}</span><span>More</span><span class="ml-3 inline-flex items-center gap-1"><span class="w-3 h-2 rounded-sm" style="background:${GEO_NONE[dark ? 'dark' : 'light']}"></span>None</span></div>
      </div>
      <div class="lg:col-span-2">
        ${rows.length ? `<table class="w-full"><caption class="sr-only">${label} by ${v.noun[0]}</caption>
          <thead><tr class="text-left fx-muted text-[11px]"><th scope="col" class="pb-2 font-medium w-6">#</th><th scope="col" class="pb-2 font-medium">${v.us ? 'State' : 'Country'}</th><th scope="col" class="pb-2 font-medium w-[34%]"><span class="sr-only">Share</span></th><th scope="col" class="pb-2 font-medium text-right">${label}</th></tr></thead>
          <tbody>${rows.slice(0, 12).map((r, i) => `<tr class="border-t border-slate-100 dark:border-slate-800/80 ${r.code === selCode ? 'bg-slate-500/10' : ''}">
            <td class="py-1.5 fx-muted font-mono">${i + 1}</td>
            <td class="py-1.5 pr-2"><button type="button" data-geo-cc="${escapeHtml(r.code)}" aria-pressed="${r.code === selCode}" class="text-left font-medium ${r.code === selCode ? 'text-slate-900 dark:text-white underline decoration-slate-300 dark:decoration-slate-600 underline-offset-4 hover:decoration-current' : 'text-slate-800 dark:text-slate-100 hover:text-slate-900 dark:hover:text-white'}">${escapeHtml(v.name(r.code))}</button></td>
            <td class="py-1.5 pr-3"><span class="block h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden"><span class="block h-full rounded-full bg-slate-700 dark:bg-slate-300" style="width:${max ? (r[m] / max * 100).toFixed(1) : 0}%"></span></span></td>
            <td class="py-1.5 text-right font-mono whitespace-nowrap text-slate-700 dark:text-slate-300">${fmtCount(r[m])} <span class="fx-muted">· ${share(r[m])}</span></td></tr>`).join('')}</tbody>
        </table>` : `<p class="fx-muted lg:pt-6">${v.us ? 'No visits with a state yet, so every state is shown at the lightest shade.' : 'No visits with a country yet. New visits are counted from now on.'}</p>`}
        ${rows.length > 12 ? `<p class="fx-muted mt-2">${fmtCount(rows.length - 12)} more ${rows.length - 12 === 1 ? v.noun[0] : v.noun[1]} on the map.</p>` : ''}
        ${unknownNote ? `<p class="fx-muted mt-2">${unknownNote}${v.us && !rows.length ? ' If new visits keep arriving without a state, check that the visitor-geo function is deployed with its IPINFO_TOKEN.' : ''}</p>` : ''}
      </div>
    </div>
    ${sel ? `<div class="pt-4 border-t border-slate-100 dark:border-slate-800">
      <div class="flex items-baseline justify-between"><h3 class="text-sm font-semibold text-slate-900 dark:text-white">${escapeHtml(v.name(sel.code))} over time</h3><span class="fx-muted">${fmtCount(sel[m])} ${label.toLowerCase()} · ${share(sel[m])} of all</span></div>
      ${inTop ? '<div id="studio-geo-trend" class="relative h-[160px] mt-3"></div>' : `<p class="fx-muted py-6 text-center">Day-by-day numbers are kept for the top 10 ${v.noun[1]}.</p>`}
    </div>` : ''}
  </div>`;
  if (sel && inTop) drawDailyBars(document.getElementById('studio-geo-trend'), geoDaily(v, sel.code), m,
    p => `<div class="font-semibold">${escapeHtml(studioDate(p.day))}</div><div class="font-mono">${fmtCount(p.visitors)} visitors · ${fmtCount(p.views)} views</div>`);
  const mapEl = document.getElementById('studio-geo-map');
  loadMapShapes(scope).then(shapes => drawGeoMap(mapEl, shapes, v, rows, m, total, dark))
    .catch(e => { mapEl.innerHTML = `<p class="absolute inset-0 grid place-items-center fx-muted">${escapeHtml(e.message)} The list still works.</p>`; });
}

function drawGeoMap(container, shapes, v, rows, m, total, dark) {
  if (!container.isConnected) return;
  container.innerHTML = '';
  const width = container.clientWidth || 600, height = container.clientHeight || width / 2;
  const values = new Map(rows.map(r => [r.code, r]));
  const max = d3.max(rows, r => r[m]) || 1;
  const selCode = studioGeo.selected[studioGeo.scope];
  // Five steps on a square-root scale, so areas with a handful of visits still stand apart from none.
  const steps = d3.scaleQuantize().domain([0, Math.sqrt(max)]).range(GEO_RAMP[dark ? 'dark' : 'light']);
  const color = (n) => steps(Math.sqrt(n));
  const fc = { type: 'FeatureCollection', features: shapes.features };
  const projection = (v.us ? d3.geoAlbersUsa() : d3.geoNaturalEarth1()).fitSize([width, height], fc);
  const path = d3.geoPath(projection);
  const svg = d3.select(container).append('svg').attr('width', width).attr('height', height).attr('class', 'block');
  const surface = dark ? '#0f1621' : '#ffffff'; // the card background, so borders read as gaps
  const areas = svg.append('g').selectAll('path').data(shapes.features).enter().append('path')
    .attr('d', path)
    .attr('fill', f => { const n = values.get(f.cc)?.[m]; return n ? color(n) : GEO_NONE[dark ? 'dark' : 'light']; })
    .attr('stroke', f => f.cc && f.cc === selCode ? (dark ? '#f8fafc' : '#0f172a') : 'none')
    .attr('stroke-width', 1.2)
    .style('cursor', f => values.has(f.cc) ? 'pointer' : 'default');
  svg.append('path').datum(shapes.borders).attr('d', path).attr('fill', 'none').attr('stroke', surface).attr('stroke-width', v.us ? 0.8 : 0.5).attr('pointer-events', 'none');
  areas.filter(f => f.cc && f.cc === selCode).raise(); // keep the selected outline above the borders
  const tip = d3.select(container).append('div').attr('class', 'folio-chart-tip').style('opacity', 0);
  areas.on('mousemove', (event, f) => {
    const r = values.get(f.cc), [mx, my] = d3.pointer(event, container);
    const name = f.cc ? v.name(f.cc) : (f.properties?.name || 'Unknown');
    tip.style('opacity', 1).style('left', `${Math.min(mx + 12, width - 170)}px`).style('top', `${Math.max(0, my - 44)}px`)
      .html(`<div class="font-semibold">${escapeHtml(name)}</div><div class="font-mono">${r ? `${fmtCount(r.visitors)} visitors · ${fmtCount(r.views)} views${total ? ` · ${(r[m] / total * 100).toFixed(1)}%` : ''}` : 'No visits'}</div>`);
  }).on('mouseleave', () => tip.style('opacity', 0))
    .on('click', (_e, f) => { if (values.has(f.cc)) { studioGeo.selected[studioGeo.scope] = f.cc; renderStudioGeo(); } });
}
