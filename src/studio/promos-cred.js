// ---- Studio: promo codes (free Pro for N days; put the code or its link in a newsletter) ----
let studioPromos = { list: null, loading: false, error: '', msg: '', tone: 'ok', busy: false };
const promoLink = (code) => `${location.origin}${location.pathname}#/redeem/${encodeURIComponent(code)}`;

async function loadStudioPromos() {
  if (studioPromos.loading) return;
  studioPromos.loading = true;
  try { studioPromos.list = (await adminCall('promo_codes')).codes || []; studioPromos.error = ''; }
  catch (err) { studioPromos.list = []; studioPromos.error = /promo_codes|relation|PGRST205|does not exist/i.test(err.message) ? 'Run the latest database setup (all_migrations.sql) and redeploy the admin function to use promo codes.' : err.message; }
  finally { studioPromos.loading = false; }
  renderStudioPromos();
}

function promoStatus(c) {
  if (!c.active) return ['Off', 'fx-muted'];
  if (c.expires_at && new Date(c.expires_at).getTime() < Date.now()) return ['Expired', 'fx-muted'];
  if (c.max_uses != null && c.uses >= c.max_uses) return ['Used up', 'fx-muted'];
  return ['Active', 'text-emerald-700 dark:text-emerald-400'];
}

// Recent visitors: who is finding the site, one row per visitor (newest first), and the top cities.
// Visitors show as a short tag, never their id. Cities come from an IP lookup and are approximate.
const studioRecent = { data: null, limit: 25, loading: false, error: '', note: '' };
// Before the cities migration only the per-view list exists; group it here so the card still works.
function groupRecentViews(rows) {
  const by = new Map();
  rows.forEach(r => {
    const v = by.get(r.visitor) || { visitor: r.visitor, last_at: r.at, first_seen: r.first_seen, member: false, views: Number(r.visitor_views) || 0, country: r.country, region: r.region, city: null, referrer: null, paths: [] };
    v.member ||= !!r.member; v.referrer = r.referrer || v.referrer;
    if (v.paths[v.paths.length - 1] !== r.path && v.paths.length < 8) v.paths.push(r.path);
    by.set(r.visitor, v);
  });
  return { visitors: [...by.values()], cities: [], unknown_city: 0, days: 30 };
}
async function loadStudioRecent() {
  if (studioRecent.loading || !accountPlan.isAdmin) return;
  studioRecent.loading = true; studioRecent.error = ''; studioRecent.note = '';
  if (studioRecent.data) renderStudioRecent();
  let { data, error } = await supabaseClient.rpc('admin_recent_visitors', { p_limit: studioRecent.limit, p_tz: viewerTz, p_days: 30 }).then(r => r, err => ({ error: err }));
  if (error?.code === 'PGRST202') {
    const old = await supabaseClient.rpc('admin_recent_views', { p_limit: 200, p_tz: viewerTz }).then(r => r, err => ({ error: err }));
    error = old.error; data = Array.isArray(old.data) ? groupRecentViews(old.data) : null;
    studioRecent.note = 'Run the latest database setup (all_migrations.sql) to see cities.';
  }
  studioRecent.loading = false;
  if (error || !data || !Array.isArray(data.visitors)) {
    studioRecent.data = { visitors: [], cities: [] };
    studioRecent.error = error?.code === 'PGRST202' ? 'Run the latest database setup (all_migrations.sql) to see recent visits.' : `Recent visits didn't load: ${error?.message || 'unexpected reply'}`;
  } else studioRecent.data = data;
  renderStudioRecent();
}

function recentWhen(at) {
  const d = new Date(at); // local time in the admin's time zone, which is this browser's
  if (Number.isNaN(d.getTime())) return '—';
  const time = d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  const dayDiff = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(d).setHours(0, 0, 0, 0)) / 86_400_000);
  return dayDiff === 0 ? `Today ${time}` : dayDiff === 1 ? `Yesterday ${time}` : `${d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}, ${time}`;
}

const recentPlace = (r) => {
  const st = r.country === 'US' && r.region ? r.region : null;
  if (r.city) return `${r.city}, ${st || (r.country ? countryName(r.country) : '')}`.replace(/, $/, '');
  return st ? (US_STATES[st] || st) : r.country ? countryName(r.country) : 'Unknown';
};

// Routes are short ids (e.g. /top-holdings); Studio shows the tab name people actually see.
const PAGE_NAMES = { item: 'Foo item', leaderboard: 'Leaderboard', 'top-holdings': 'Overview', transactions: 'Transactions', structure: 'Diversification', performance: 'Performance', arena: 'In the Arena', dividends: 'Dividends', 'passive-income': 'Income plan', 'tax-estimator': 'Tax Return', 'tax-harvester': 'Tax losses', 'net-worth': 'Net Worth', retirement: 'Retirement', 'drip-sim': 'Reinvesting', retrospective: 'Past trades', backtester: 'Test a mix', 'risk-corr': 'Risk', 'mc-lab': 'Possible futures', 'ci-watch': 'My holdings (Signals)', 'congress-insiders': 'Signals', 'ci-insiders': 'Insider Trades', 'ci-congress': 'Congress Trades', watchlist: 'Markets & Watchlist', research: 'Research', screener: 'Screener', 'hedge-funds': 'Hedge Funds', profile: 'Profile', membership: 'Membership', studio: 'Studio', alerts: 'Alerts', '': 'Home' };
function pageName(path) {
  const p = String(path || '/').replace(/^#?\/*/, '').split(/[?#]/)[0];
  const m = p.match(/^u\/([^/]+)/);
  if (m) { try { return `@${decodeURIComponent(m[1])}`; } catch { return `@${m[1]}`; } }
  const first = p.split('/')[0];
  if (first === 'p') return 'Post';
  if (first === 'item') return `Foo item: ${p.split('/').slice(2).join(' ').replaceAll('_', ' ')}`;
  return PAGE_NAMES[first] || PAGE_NAMES[p] || `/${p}`;
}
const DEVICE_ICONS = {
  mobile: '<svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="7" y="2" width="10" height="20" rx="2"/><path d="M11 18h2"/></svg>',
  tablet: '<svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="4" y="2" width="16" height="20" rx="2"/><path d="M11 18h2"/></svg>',
  desktop: '<svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="2" y="4" width="20" height="13" rx="2"/><path d="M8 21h8M12 17v4"/></svg>'
};
const DEVICE_WORDS = { mobile: 'Phone', tablet: 'Tablet', desktop: 'Computer' };

function renderStudioRecent() {
  const el = document.getElementById('studio-recent');
  el.classList.toggle('hidden', !accountPlan.isAdmin);
  if (!accountPlan.isAdmin) return;
  if (studioRecent.data === null) { el.innerHTML = '<div class="fx-card p-5 text-xs fx-muted">Loading recent visitors…</div>'; loadStudioRecent(); return; }
  const { visitors = [], cities = [], unknown_city: unknown = 0, days = 30, devices = null } = studioRecent.data;
  const members = visitors.filter(v => v.member).length;
  const pill = 'inline-block px-1.5 py-0.5 rounded bg-slate-100 dark:bg-folio-darkSurface font-mono text-[11px] text-slate-700 dark:text-slate-300';
  const row = (v) => {
    const paths = (Array.isArray(v.paths) ? v.paths : []).slice().reverse(); // oldest to newest, so it reads as a visit
    const views = Number(v.views) || 0;
    return `<li class="rv-row py-3">
      <div class="rv-who">
        <div class="font-semibold text-sm text-slate-900 dark:text-white truncate">${escapeHtml(recentPlace(v))}</div>
        <div class="fx-muted mt-0.5 flex flex-wrap items-center gap-1.5">${DEVICE_ICONS[v.device] ? `<span class="inline-flex items-center gap-1 text-slate-600 dark:text-slate-300" title="${DEVICE_WORDS[v.device]}">${DEVICE_ICONS[v.device]}<span class="sr-only">${DEVICE_WORDS[v.device]}</span></span>` : ''}<span class="font-mono" title="Same tag = same browser">${escapeHtml(v.visitor || '')}</span>${v.member ? '<span class="px-1.5 py-0.5 rounded bg-slate-900/[.06] dark:bg-white/10 text-slate-700 dark:text-slate-200 text-[11px] font-semibold">Member</span>' : ''}${v.referrer ? `<span>via ${escapeHtml(v.referrer)}</span>` : ''}</div>
      </div>
      <div class="rv-pages flex flex-wrap items-center gap-1">${paths.length > 5 ? `<span class="fx-muted">${paths.length - 5} earlier ·</span>` : ''}${paths.slice(-5).map(x => `<span class="${pill}" title="${escapeHtml(x || '/')}">${escapeHtml(pageName(x))}</span>`).join('<span class="fx-muted" aria-hidden="true">→</span>')}</div>
      <div class="rv-when whitespace-nowrap">
        <div class="text-slate-800 dark:text-slate-200">${escapeHtml(recentWhen(v.last_at))}</div>
        <div class="fx-muted text-[11px]">${fmtCount(views)} view${views === 1 ? '' : 's'}${Number(v.timed) ? ` · ${escapeHtml(fmtDuration(v.seconds))} on site` : ''}${v.first_seen ? ` · since ${escapeHtml(studioDate(v.first_seen))}` : ''}</div>
      </div>
    </li>`;
  };
  const devTotal = devices ? ['mobile', 'tablet', 'desktop'].reduce((t, k) => t + (Number(devices[k]) || 0), 0) : 0;
  const deviceLine = devTotal ? `<div><div class="fx-muted mb-1.5">Devices, last ${fmtCount(days)} days (visitors)</div><div class="flex flex-wrap gap-1.5">${['desktop', 'mobile', 'tablet'].filter(k => Number(devices[k])).map(k => `<span class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200">${DEVICE_ICONS[k]}${DEVICE_WORDS[k]}<span class="font-mono fx-muted">${fmtCount(devices[k])} · ${Math.round(devices[k] / devTotal * 100)}%</span></span>`).join('')}${Number(devices.unknown) ? `<span class="self-center fx-muted">+ ${fmtCount(devices.unknown)} from before device tracking</span>` : ''}</div></div>` : '';
  const cityChips = cities.map(c => `<span class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200">${escapeHtml(recentPlace(c))}<span class="font-mono fx-muted">${fmtCount(c.visitors)}</span></span>`).join('');
  el.innerHTML = `<div class="fx-card p-5 text-xs space-y-4">
    <div class="flex flex-wrap items-start justify-between gap-2">
      <div><h2 class="text-sm font-semibold text-slate-900 dark:text-white">Recent visitors</h2>
        <p class="fx-muted mt-0.5 max-w-2xl">Newest first, in your time zone. Cities are approximate. Your own visits aren't shown.</p></div>
      <button type="button" id="btn-recent-refresh" class="fx-chip">${studioRecent.loading ? 'Loading…' : 'Refresh'}</button>
    </div>
    ${studioRecent.error ? `<p class="text-rose-600 dark:text-rose-400">${escapeHtml(studioRecent.error)}</p>` : !visitors.length ? '<p class="fx-muted">No visits yet from anyone but you.</p>' : `
    ${cities.length ? `<div><div class="fx-muted mb-1.5">Top cities, last ${fmtCount(days)} days (visitors)</div><div class="flex flex-wrap gap-1.5">${cityChips}${unknown ? `<span class="self-center fx-muted">+ ${fmtCount(unknown)} without a city</span>` : ''}</div></div>` : studioRecent.note ? '' : '<p class="fx-muted">Cities show up for new visits from now on.</p>'}
    ${deviceLine}
    ${studioRecent.note ? `<p class="text-amber-700 dark:text-amber-300">${escapeHtml(studioRecent.note)}</p>` : ''}
    <div><div class="text-slate-700 dark:text-slate-300">${fmtCount(visitors.length)} most recent visitor${visitors.length === 1 ? '' : 's'}${members ? `, ${fmtCount(members)} signed in` : ''}</div>
    <ul class="divide-y divide-slate-100 dark:divide-slate-800">${visitors.map(row).join('')}</ul></div>
    ${visitors.length >= studioRecent.limit && studioRecent.limit < 200 ? '<button type="button" id="btn-recent-more" class="fx-chip">Show more</button>' : ''}`}
  </div>`;
  el.querySelector('#btn-recent-refresh').addEventListener('click', loadStudioRecent);
  el.querySelector('#btn-recent-more')?.addEventListener('click', () => { studioRecent.limit = Math.min(200, studioRecent.limit + 50); loadStudioRecent(); });
}

function renderStudioPromos() {
  const el = document.getElementById('studio-promos');
  el.classList.toggle('hidden', !PROMO_CODES_ENABLED || !accountPlan.isAdmin);
  if (!PROMO_CODES_ENABLED || !accountPlan.isAdmin) return;
  if (studioPromos.list === null) { if (!studioPromos.loading) loadStudioPromos(); el.innerHTML = '<div class="fx-card p-5 text-xs fx-muted">Loading promo codes…</div>'; return; }
  if (el.contains(document.activeElement) && document.activeElement.matches('input, select')) return; // don't wipe a half-filled form
  const field = 'px-3 py-2 rounded-xl bg-slate-50 dark:bg-folio-darkSurface border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white';
  const list = studioPromos.list;
  el.innerHTML = `<div class="fx-card p-5 space-y-4 text-xs">
    <div><h2 class="text-sm font-semibold text-slate-900 dark:text-white">Promo codes</h2>
      <p class="fx-muted mt-0.5">Each code gives free Pro for the days you set, once per person. Put the code or its link in a newsletter. When the free time ends, members are told they can keep Pro for ${PRO_PRICE.month.price}/month, and they go back to Free if they don't.</p></div>
    <form id="studio-promo-form" class="flex flex-wrap items-end gap-2" novalidate>
      <label class="space-y-1"><span class="block fx-muted">Code</span><input name="code" maxlength="32" autocomplete="off" spellcheck="false" placeholder="Blank for a random one" class="${field} font-ticker uppercase placeholder:normal-case placeholder:font-sans w-48"></label>
      <label class="space-y-1"><span class="block fx-muted">Free Pro</span><select name="days" class="${field}"><option value="7">7 days</option><option value="14">14 days</option><option value="30" selected>1 month</option><option value="91">3 months</option><option value="182">6 months</option><option value="365">12 months</option></select></label>
      <label class="space-y-1"><span class="block fx-muted">Max uses</span><input name="maxUses" type="number" min="1" step="1" placeholder="No limit" class="${field} w-28"></label>
      <label class="space-y-1"><span class="block fx-muted">Code expires</span><input name="expiresAt" type="date" min="${new Date().toISOString().slice(0, 10)}" class="${field}"></label>
      <label class="space-y-1 flex-1 min-w-[160px]"><span class="block fx-muted">Note (only admins see it)</span><input name="note" maxlength="200" placeholder="e.g. January newsletter" class="${field} w-full"></label>
      <button type="submit" class="px-3 py-2 rounded-xl font-semibold bg-slate-900 hover:bg-slate-700 dark:bg-white dark:hover:bg-slate-200 text-white dark:text-slate-900 disabled:opacity-50" ${studioPromos.busy ? 'disabled' : ''}>Create code</button>
    </form>
    ${studioPromos.msg ? `<p class="${studioPromos.tone === 'error' ? 'text-rose-600 dark:text-rose-400' : 'text-emerald-700 dark:text-emerald-400'}" role="status">${escapeHtml(studioPromos.msg)}</p>` : ''}
    ${studioPromos.error ? `<p class="text-rose-600 dark:text-rose-400">${escapeHtml(studioPromos.error)}</p>` : ''}
    ${list.length ? `<div class="overflow-x-auto"><table class="w-full min-w-[640px]"><thead><tr class="text-left fx-muted text-[11px]">
        <th scope="col" class="pb-2 font-medium">Code</th><th scope="col" class="pb-2 font-medium">Free Pro</th><th scope="col" class="pb-2 font-medium">Used</th><th scope="col" class="pb-2 font-medium">Code expires</th><th scope="col" class="pb-2 font-medium">Status</th><th scope="col" class="pb-2"><span class="sr-only">Actions</span></th></tr></thead><tbody>
      ${list.map(c => { const [st, cls] = promoStatus(c); return `<tr class="border-t border-slate-100 dark:border-slate-800/80">
        <td class="py-2 pr-2"><div class="font-mono font-semibold text-slate-800 dark:text-slate-100">${escapeHtml(c.code)}</div>${c.note ? `<div class="fx-muted">${escapeHtml(c.note)}</div>` : ''}</td>
        <td class="py-2 pr-2">${fmtCount(c.days)} day${c.days === 1 ? '' : 's'}</td>
        <td class="py-2 pr-2 font-mono">${fmtCount(c.uses)}${c.max_uses != null ? ` / ${fmtCount(c.max_uses)}` : ''}</td>
        <td class="py-2 pr-2">${c.expires_at ? escapeHtml(fmtShortDate(c.expires_at)) : 'Never'}</td>
        <td class="py-2 pr-2 font-semibold ${cls}">${st}</td>
        <td class="py-2 text-right whitespace-nowrap"><button type="button" data-promo-copy="${escapeHtml(c.code)}" class="fx-chip">Copy link</button> <button type="button" data-promo-toggle="${escapeHtml(c.code)}" data-active="${c.active}" class="fx-chip">${c.active ? 'Turn off' : 'Turn on'}</button></td></tr>`; }).join('')}
      </tbody></table></div>` : studioPromos.error ? '' : '<p class="fx-muted py-4 text-center">No codes yet.</p>'}
  </div>`;
}

async function createStudioPromo(form) {
  const f = new FormData(form);
  studioPromos.busy = true; studioPromos.msg = ''; renderStudioPromos();
  try {
    const out = await adminCall('create_promo_code', { code: String(f.get('code') || '').trim().toUpperCase(), days: Number(f.get('days')), maxUses: f.get('maxUses') || null, expiresAt: f.get('expiresAt') || null, note: f.get('note') || '' });
    studioPromos.msg = `Created ${out.code.code}. Link: ${promoLink(out.code.code)}`; studioPromos.tone = 'ok';
    studioPromos.list = [out.code, ...(studioPromos.list || [])];
    loadStudioAudit();
  } catch (err) { studioPromos.msg = err.message; studioPromos.tone = 'error'; }
  studioPromos.busy = false;
  document.activeElement?.blur();
  renderStudioPromos();
}

// Studio: Cred across members, a Coins model built on it, and manual adjustments.
const studioCred = { data: null, loading: false, error: '', at: 0, msg: '', tone: '', busy: false, stipend: 300 };
async function loadStudioCred(force = false) {
  if (studioCred.loading || (!force && studioCred.data && Date.now() - studioCred.at < 60e3)) return;
  studioCred.loading = true;
  try {
    const [{ data, error }, hist] = await Promise.all([supabaseClient.rpc('admin_cred_stats'),
      supabaseClient.rpc('admin_cred_history', { p_days: 90 }).then(r => r, () => ({ data: null }))]); // optional until its migration runs
    if (error) throw error;
    Object.assign(studioCred, { data, history: Array.isArray(hist?.data) ? hist.data : null, error: '', at: Date.now() });
  } catch (err) {
    studioCred.error = err?.code === 'PGRST202' || /admin_cred_stats|schema cache/i.test(err?.message || '') ? 'Run the latest database setup (all_migrations.sql) to see Cred stats.' : (err?.message || 'Couldn’t load Cred stats.');
  } finally { studioCred.loading = false; }
  renderStudioCred();
}
// The cash-out bar from the Coins plan: a minimum and a top share, both growing with the number of members.
// Cred trends: small SVG charts from the daily rows. One y-axis each; hover shows the day's values.
const CRED_SERIES = [
  { k: 'p50', label: 'Middle', light: '#257de0', dark: '#338ced' },
  { k: 'p85', label: 'Top 15%', light: '#f47230', dark: '#e76624' },
  { k: 'p95', label: 'Top 5%', light: '#00b894', dark: '#00a888' }
];
const credTrendCharts = new Map(); // id -> { rows, series, bars }
function credTrendSvg(id, rows, { series = null, bar = null, unit = '' } = {}) {
  const dark = document.documentElement.classList.contains('dark');
  const narrow = window.innerWidth < 640; // draw smaller on phones so the text stays readable
  const W = narrow ? 340 : 560, H = narrow ? 150 : 170, L = 30, R = series ? 64 : 8, T = 10, B = 22, iw = W - L - R, ih = H - T - B;
  const n = rows.length;
  const vals = series ? rows.flatMap(r => series.map(s => r[s.k]).filter(v => v != null)) : rows.map(r => Number(r[bar]) || 0);
  const max = Math.max(1, ...vals);
  const nice = (() => { const p = Math.pow(10, Math.floor(Math.log10(max))); return [1, 2, 2.5, 5, 10].map(m => m * p).find(v => v >= max); })();
  const x = (i) => L + (n === 1 ? iw / 2 : i / (n - 1) * iw);
  const y = (v) => T + ih - v / nice * ih;
  const ink = dark ? '#9c9c9c' : '#666666', grid = dark ? '#2a2f3a' : '#eef0f3', surface = dark ? '#151a23' : '#ffffff';
  const ticks = [0, nice / 2, nice].map(v => `<line x1="${L}" x2="${L + iw}" y1="${y(v)}" y2="${y(v)}" stroke="${grid}"/><text x="${L - 6}" y="${y(v) + 3}" text-anchor="end" font-size="11" fill="${ink}">${fmtCount(v)}</text>`).join('');
  const fmtDay = (d) => new Date(`${d}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  const xl = n ? `<text x="${x(0)}" y="${H - 6}" font-size="11" fill="${ink}" text-anchor="${n === 1 ? 'middle' : 'start'}">${fmtDay(rows[0].day)}</text>${n > 1 ? `<text x="${x(n - 1)}" y="${H - 6}" font-size="11" fill="${ink}" text-anchor="end">${fmtDay(rows[n - 1].day)}</text>` : ''}` : '';
  let marks = '';
  if (series) {
    const ends = [];
    series.forEach(s => {
      const c = dark ? s.dark : s.light;
      const pts = rows.map((r, i) => r[s.k] == null ? null : [x(i), y(r[s.k])]);
      const d = pts.reduce((acc, p, i) => p ? acc + `${acc && pts[i - 1] ? 'L' : 'M'}${p[0].toFixed(1)} ${p[1].toFixed(1)}` : acc, '');
      marks += `<path d="${d}" fill="none" stroke="${c}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>`;
      const last = [...pts].reverse().find(Boolean);
      if (last) { marks += `<circle cx="${last[0]}" cy="${last[1]}" r="4" fill="${c}" stroke="${surface}" stroke-width="2"/>`; ends.push({ y: last[1], c, label: s.label }); }
    });
    // End labels, nudged apart so they never overlap.
    ends.sort((a, b) => a.y - b.y).forEach((e, i, a) => { if (i && e.y - a[i - 1].y < 12) e.y = a[i - 1].y + 12; });
    marks += ends.map(e => `<text x="${L + iw + 8}" y="${e.y + 3}" font-size="11" fill="${ink}"><tspan fill="${e.c}">●</tspan> ${escapeHtml(e.label)}</text>`).join('');
  } else {
    const c = dark ? '#338ced' : '#257de0';
    const bw = Math.max(2, Math.min(14, iw / Math.max(n, 1) - 2));
    marks = rows.map((r, i) => { const v = Number(r[bar]) || 0; const h = Math.max(0, ih - (y(v) - T)); return h > 0 ? `<rect x="${(x(i) - bw / 2).toFixed(1)}" y="${y(v).toFixed(1)}" width="${bw.toFixed(1)}" height="${h.toFixed(1)}" rx="${Math.min(4, bw / 2)}" fill="${c}"/>` : ''; }).join('');
  }
  credTrendCharts.set(id, { rows, series, bar, unit, x, L, iw, n, W });
  return `<div class="relative" data-cred-trend="${id}">
    <svg viewBox="0 0 ${W} ${H}" class="w-full h-auto block" role="img" aria-label="${escapeHtml(series ? 'Cred needed at each mark, by day' : 'Upvotes per day')}">${ticks}${xl}${marks}
      <line data-ct-guide x1="0" x2="0" y1="${T}" y2="${T + ih}" stroke="${ink}" stroke-dasharray="3 3" opacity="0"/></svg>
    <div data-ct-tip class="hidden absolute top-0 pointer-events-none px-2 py-1.5 rounded-lg text-[11px] shadow-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 whitespace-nowrap"></div>
  </div>`;
}
document.addEventListener('mousemove', (e) => {
  const box = e.target.closest?.('[data-cred-trend]');
  document.querySelectorAll('[data-cred-trend]').forEach(b => { if (b !== box) { b.querySelector('[data-ct-tip]')?.classList.add('hidden'); b.querySelector('[data-ct-guide]')?.setAttribute('opacity', '0'); } });
  if (!box) return;
  const c = credTrendCharts.get(box.dataset.credTrend); if (!c || !c.n) return;
  const svg = box.querySelector('svg'), r = svg.getBoundingClientRect();
  const sx = (e.clientX - r.left) / r.width * c.W;
  const i = c.n === 1 ? 0 : Math.max(0, Math.min(c.n - 1, Math.round((sx - c.L) / c.iw * (c.n - 1))));
  const row = c.rows[i], gx = c.x(i);
  const guide = box.querySelector('[data-ct-guide]'); guide.setAttribute('x1', gx); guide.setAttribute('x2', gx); guide.setAttribute('opacity', '0.5');
  const dark = document.documentElement.classList.contains('dark');
  const lines = c.series ? c.series.map(s => `<div class="flex items-center justify-between gap-4"><span><span style="color:${dark ? s.dark : s.light}">●</span> ${escapeHtml(s.label)}</span><span class="font-mono font-semibold text-slate-900 dark:text-white">${row[s.k] == null ? '—' : fmtCount(row[s.k])}</span></div>`).join('')
    : `<div class="flex items-center justify-between gap-4"><span>Upvotes</span><span class="font-mono font-semibold text-slate-900 dark:text-white">${fmtCount(row[c.bar] || 0)}</span></div>`;
  const tip = box.querySelector('[data-ct-tip]');
  tip.innerHTML = `<div class="font-semibold text-slate-900 dark:text-white mb-0.5">${escapeHtml(new Date(`${row.day}T12:00:00`).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' }))}</div>${lines}${c.series && row.earning != null ? `<div class="fx-muted mt-0.5">${fmtCount(row.earning)} members earning</div>` : ''}`;
  tip.classList.remove('hidden');
  const px = gx / c.W * r.width;
  tip.style.left = `${Math.min(Math.max(0, px + 10), r.width - tip.offsetWidth)}px`;
});
function credTrendsHtml() {
  const rows = Array.isArray(studioCred.history) ? studioCred.history : null;
  if (!rows) return '';
  const markRows = rows.filter(r => r.p50 != null || r.p85 != null || r.p95 != null);
  const days = rows.length;
  const empty = (t) => `<div class="h-[120px] flex items-center justify-center text-center fx-muted px-4">${t}</div>`;
  return `<div class="grid gap-4" style="grid-template-columns:repeat(auto-fit,minmax(min(100%,340px),1fr))">
    <div class="p-4 rounded-xl border border-slate-200 dark:border-slate-700 min-w-0">
      <h3 class="font-semibold text-slate-900 dark:text-white">Cred needed at each mark</h3>
      <p class="fx-muted mt-0.5">30-day Cred to reach the middle, top 15% and top 5%, saved once a day.</p>
      <div class="mt-3">${markRows.length >= 2 ? credTrendSvg('marks', markRows, { series: CRED_SERIES }) : empty(markRows.length ? 'Saved for today. The line starts tomorrow, after a second day.' : 'Starts once members earn Cred. Saved once a day.')}</div>
    </div>
    <div class="p-4 rounded-xl border border-slate-200 dark:border-slate-700 min-w-0">
      <h3 class="font-semibold text-slate-900 dark:text-white">Upvotes per day</h3>
      <p class="fx-muted mt-0.5">${fmtCount(rows.reduce((t, r) => t + (Number(r.upvotes) || 0), 0))} in the past ${fmtCount(days)} day${days === 1 ? '' : 's'} on record.</p>
      <div class="mt-3">${rows.some(r => Number(r.upvotes) > 0) ? credTrendSvg('upvotes', rows, { bar: 'upvotes' }) : empty('No upvotes yet.')}</div>
    </div>
  </div>`;
}

// Studio redraws all its cards often; only touch this one when its content changed, so typing isn't lost.
let studioCredHtml = '';
// Studio: Coins. Money owed, awards, Stripe accounts, cash-outs, and the settings behind them.
const studioCoins = { data: null, loading: false, error: '', at: 0, msg: '', tone: '', busy: false };
let studioCoinsHtml = '';
async function loadStudioCoins(force = false) {
  if (studioCoins.loading || (!force && studioCoins.data && Date.now() - studioCoins.at < 60e3)) return;
  studioCoins.loading = true;
  try {
    const { data, error } = await supabaseClient.rpc('admin_coin_stats');
    if (error) throw error;
    Object.assign(studioCoins, { data, error: '', at: Date.now() });
  } catch (err) {
    studioCoins.error = err?.code === 'PGRST202' || /admin_coin_stats|schema cache/i.test(err?.message || '') ? 'Run the latest database setup (all_migrations.sql) to see Coins.' : (err?.message || 'Couldn’t load Coins.');
  } finally { studioCoins.loading = false; }
  renderStudioCoins();
}
function renderStudioCoins() {
  const el = document.getElementById('studio-coins'); if (!el) return;
  el.classList.toggle('hidden', !accountPlan.isAdmin);
  if (!accountPlan.isAdmin) return;
  const paint = (html) => { if (html !== studioCoinsHtml || el.innerHTML === '') { el.innerHTML = html; studioCoinsHtml = html; } };
  if (!studioCoins.data && !studioCoins.error) { loadStudioCoins(); paint('<div class="fx-card p-5 text-xs fx-muted">Loading Coins…</div>'); return; }
  if (el.contains(document.activeElement) && document.activeElement.matches('input, select')) return; // don't wipe a half-filled form
  if (studioCoins.error) { paint(`<div class="fx-card p-5 text-xs"><h2 class="text-sm font-semibold text-slate-900 dark:text-white">Coins</h2><p class="mt-2 text-rose-600 dark:text-rose-400">${escapeHtml(studioCoins.error)}</p></div>`); return; }
  const d = studioCoins.data, s = d.settings || {};
  const cents = (coins) => coinDollars(Math.floor((Number(coins) || 0) * (Number(s.coin_cents) || 1)));
  const tile = (v, label, sub = '') => `<div class="p-3 rounded-xl bg-slate-50 dark:bg-folio-darkSurface"><div class="text-lg font-bold font-mono text-slate-900 dark:text-white">${v}</div><div class="text-[11px] fx-muted">${label}</div>${sub ? `<div class="text-[11px] fx-muted mt-0.5">${sub}</div>` : ''}</div>`;
  const field = 'px-2 py-1.5 rounded-lg bg-slate-50 dark:bg-folio-darkSurface border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white font-mono';
  const num = (k, label, extra = '', value = s[k]) => `<label class="flex items-center justify-between gap-3 py-1"><span class="text-slate-700 dark:text-slate-200">${label}</span><input name="${k}" inputmode="decimal" value="${value ?? ''}" ${extra} class="${field} ${k === 'sizes' ? 'w-32' : 'w-24'} text-right"></label>`;
  const tog = (k, label, sub) => `<label class="flex items-start justify-between gap-3 py-1.5"><span><span class="block text-slate-800 dark:text-slate-100 font-medium">${label}</span><span class="block text-[11px] fx-muted">${sub}</span></span><input type="checkbox" name="${k}" ${s[k] ? 'checked' : ''} class="mt-1 w-4 h-4 accent-slate-900 dark:accent-slate-300"></label>`;
  const ST = { paid: 'text-emerald-700 dark:text-emerald-400', pending: 'text-amber-700 dark:text-amber-300', failed: 'text-rose-600 dark:text-rose-400' };
  const html = `<div class="fx-card p-5 space-y-5 text-xs">
    <div class="flex flex-wrap items-start justify-between gap-3">
      <div><h2 class="text-sm font-semibold text-slate-900 dark:text-white inline-flex items-center gap-1.5"><span style="color:${COIN_COLOR}">${coinIcon('w-4 h-4')}</span>Coins</h2>
        <p class="fx-muted mt-0.5 max-w-2xl">Awards members give each other, and what Folio owes. Only received Coins can be cashed out; Pro Coins can only be given away. Cash-outs are Stripe transfers from Folio’s balance to members’ Stripe accounts.</p></div>
      <div class="flex items-center gap-2"><span class="px-2 py-1 rounded-full text-[11px] font-semibold ${s.cashout_enabled ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300' : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'}">Cash-out ${s.cashout_enabled ? 'on' : 'off'}</span><button type="button" data-scoins-refresh class="fx-chip">${studioCoins.loading ? 'Loading…' : 'Refresh'}</button></div>
    </div>
    <div class="grid gap-2" style="grid-template-columns:repeat(auto-fit,minmax(150px,1fr))">
      ${tile(fmtCount(d.earned), 'Ready to cash out', `${cents(d.earned)} before fees`)}
      ${tile(fmtCount(d.pending), 'On hold', `${cents(d.pending)} · ${fmtCount(s.hold_days)} day hold`)}
      ${tile(fmtCount(d.gift), 'Pro Coins unspent', `${fmtCount(d.stipends_month)} handed out this month`)}
      ${d.promo == null ? '' : tile(fmtCount(d.promo), 'Launch Coins unspent', `${fmtCount(d.founding || 0)} founding members · never cashable`)}
      ${tile(fmtCount(d.awards_30d), 'Awards, 30 days', `${fmtCount(d.coins_30d)} Coins from ${fmtCount(d.givers_30d)} members`)}
      ${tile(coinDollars(Number(d.paid_cents) || 0), 'Paid out', `${coinDollars(Number(d.fees_cents) || 0)} kept in fees`)}
      ${tile(`${fmtCount(d.connect?.payouts || 0)}<span class="text-sm fx-muted"> / ${fmtCount(d.connect?.accounts || 0)}</span>`, 'Stripe accounts ready', `${fmtCount(d.ready)} members could cash out now`)}
    </div>
    <div class="grid gap-x-6 gap-y-4" style="grid-template-columns:repeat(auto-fit,minmax(min(100%,340px),1fr))">
      <form id="studio-coins-form" class="min-w-0" novalidate>
        <h3 class="text-[11px] font-semibold fx-muted">Settings</h3>
        <div class="mt-1 divide-y divide-slate-100 dark:divide-slate-800">
          ${tog('awards_enabled', 'Awards on', 'Members can award Coins on posts and reports.')}
          ${tog('cashout_enabled', 'Cash-out on', 'Members who pass every check can send received Coins to their bank.')}
          ${tog('require_pro', 'Cash-out needs Pro', 'Only Pro members can cash out.')}
        </div>
        <div class="mt-2 grid gap-x-6" style="grid-template-columns:repeat(auto-fit,minmax(min(100%,200px),1fr))">
          <div>
            ${num('stipend', 'Pro Coins a month')}
            ${s.promo_coins == null ? '' : num('promo_coins', 'Founding 2026 Coins')}
            ${num('rollover_months', 'Rollover, months')}
            ${num('sizes', 'Award sizes', 'inputmode="text"', (s.sizes || []).join(', '))}
            ${num('pair_cap', 'Per member a month')}
            ${num('daily_awards', 'Awards a day')}
          </div>
          <div>
            ${num('hold_days', 'Hold, days')}
            ${num('min_cashout', 'Min cash-out, Coins')}
            ${num('fee_pct', 'Folio fee, %')}
            ${num('min_age_days', 'Account age, days')}
            ${num('cred_min', 'Cred bar', 'placeholder="auto"')}
            ${num('cred_top', 'Top share, %', 'placeholder="auto"', s.cred_top == null ? '' : Math.round(s.cred_top * 1000) / 10)}
          </div>
        </div>
        <p class="mt-1 text-[11px] fx-muted">Leave the Cred bar blank to let it grow with Folio (40+ and top 10% under 5,000 members, then 100+ and 5%, then 250+ and 2%). 100 Coins = $1.</p>
        <div class="mt-2 flex items-center gap-3"><button type="submit" ${studioCoins.busy ? 'disabled' : ''} class="px-3 py-2 rounded-xl font-semibold bg-slate-900 hover:bg-slate-700 dark:bg-white dark:hover:bg-slate-200 text-white dark:text-slate-900 disabled:opacity-50">Save settings</button>
          ${studioCoins.msg ? `<span class="${studioCoins.tone === 'error' ? 'text-rose-600 dark:text-rose-400' : 'text-emerald-700 dark:text-emerald-400'}">${escapeHtml(studioCoins.msg)}</span>` : ''}</div>
      </form>
      <div class="space-y-4 min-w-0">
        <div><h3 class="text-[11px] font-semibold fx-muted">Most awarded, 30 days</h3>
          ${(d.top || []).length ? `<ul class="mt-1 divide-y divide-slate-100 dark:divide-slate-800">${d.top.map(r => `<li class="flex items-center justify-between gap-3 py-1.5"><button type="button" data-follow-open="${escapeHtml(r.username)}" class="min-w-0 truncate text-left font-semibold text-slate-800 dark:text-slate-100 hover:underline">${escapeHtml(r.display_name || `@${r.username}`)}</button><span class="shrink-0 font-mono"><span class="fx-muted">${fmtCount(r.awards)} awards</span> <span class="font-semibold" style="color:${COIN_COLOR}">${fmtCount(r.received)}</span></span></li>`).join('')}</ul>` : '<p class="mt-2 fx-muted">No awards yet.</p>'}</div>
        <div><h3 class="text-[11px] font-semibold fx-muted">Cash-outs</h3>
          ${(d.cashouts || []).length ? `<ul class="mt-1 divide-y divide-slate-100 dark:divide-slate-800">${d.cashouts.map(c => `<li class="flex items-center justify-between gap-3 py-1.5"><span class="min-w-0 truncate"><span class="font-mono">@${escapeHtml(c.username || '?')}</span> · ${coinDollars(c.net_cents)} <span class="fx-muted">(${coinDollars(c.fee_cents)} fee) · ${escapeHtml(timeAgo(c.at))}</span></span><span class="shrink-0 font-semibold ${ST[c.status] || ''}" title="${escapeHtml(c.error || c.transfer || '')}">${escapeHtml(c.status)}</span></li>`).join('')}</ul>` : '<p class="mt-2 fx-muted">None yet.</p>'}</div>
        <form id="studio-coins-adjust" class="space-y-2" novalidate>
          <h3 class="text-[11px] font-semibold fx-muted">Give or take Coins</h3>
          <div class="flex gap-2"><input name="name" placeholder="@username" autocomplete="off" spellcheck="false" class="${field} flex-1 min-w-0"><input name="amount" inputmode="numeric" placeholder="100" class="${field} w-20 text-right">
            <select name="bucket" class="${field} w-28"><option value="gift">Pro Coins</option><option value="earned">Cashable</option></select></div>
          <div class="flex gap-2"><input name="reason" maxlength="200" placeholder="Reason, e.g. Launch bonus" class="${field} flex-1 min-w-0 font-sans"><button type="submit" ${studioCoins.busy ? 'disabled' : ''} class="px-3 py-2 rounded-xl font-semibold bg-slate-900 hover:bg-slate-700 dark:bg-white dark:hover:bg-slate-200 text-white dark:text-slate-900 disabled:opacity-50">Save</button></div>
        </form>
      </div>
    </div>
  </div>`;
  paint(html);
}
document.addEventListener('click', (e) => { if (e.target.closest('[data-scoins-refresh]')) loadStudioCoins(true); });
document.addEventListener('submit', async (e) => {
  const f = e.target;
  if (f.id !== 'studio-coins-form' && f.id !== 'studio-coins-adjust') return;
  e.preventDefault();
  const say = (msg, tone = 'error') => { Object.assign(studioCoins, { msg, tone }); document.activeElement?.blur(); renderStudioCoins(); };
  const v = (k) => (f.elements[k]?.value ?? '').trim();
  if (f.id === 'studio-coins-adjust') {
    const name = v('name').replace(/^@/, ''), amount = Math.trunc(Number(v('amount'))), reason = v('reason');
    if (!name || !amount || reason.length < 3) return say('Give a username, an amount and a reason.');
    studioCoins.busy = true; renderStudioCoins();
    const { error } = await supabaseClient.rpc('admin_adjust_coins', { name, amount, reason, p_bucket: v('bucket') });
    studioCoins.busy = false;
    if (error) return say(error.hint || error.message);
    f.reset(); say(`${amount > 0 ? 'Gave' : 'Took'} ${fmtCount(Math.abs(amount))} Coins ${amount > 0 ? 'to' : 'from'} @${name}.`, 'success');
    return loadStudioCoins(true);
  }
  const intOf = (k) => { const n = Number(v(k)); return Number.isFinite(n) && v(k) !== '' ? Math.trunc(n) : undefined; };
  const sizes = v('sizes').split(/[\s,]+/).map(Number).filter(n => Number.isInteger(n) && n > 0);
  const patch = {
    ...(f.elements.promo_coins ? { promo_coins: intOf('promo_coins') } : {}),
    awards_enabled: f.elements.awards_enabled.checked, cashout_enabled: f.elements.cashout_enabled.checked, require_pro: f.elements.require_pro.checked,
    stipend: intOf('stipend'), rollover_months: intOf('rollover_months'), pair_cap: intOf('pair_cap'), daily_awards: intOf('daily_awards'),
    hold_days: intOf('hold_days'), min_cashout: intOf('min_cashout'), min_age_days: intOf('min_age_days'),
    fee_pct: v('fee_pct') === '' ? undefined : Number(v('fee_pct')),
    cred_min: v('cred_min') === '' ? null : intOf('cred_min'),
    cred_top: v('cred_top') === '' ? null : Number(v('cred_top')) / 100,
    ...(sizes.length ? { sizes } : {})
  };
  if (patch.cashout_enabled && !studioCoins.data?.settings?.cashout_enabled
    && !window.confirm('Turn on cash-out?\n\nMembers who pass every check will be able to send received Coins to their bank as Stripe transfers from Folio’s balance. Keep enough in that balance to cover them.')) return;
  studioCoins.busy = true; renderStudioCoins();
  const { error } = await supabaseClient.rpc('admin_coin_settings', { patch });
  studioCoins.busy = false;
  if (error) return say(/check constraint|violates/i.test(error.message || '') ? 'One of the numbers is out of range.' : (error.hint || error.message));
  say('Saved.', 'success');
  loadStudioCoins(true);
});

function paintStudioCred(el, html) { if (html !== studioCredHtml || el.innerHTML === '') { el.innerHTML = html; studioCredHtml = html; } }
function renderStudioCred() {
  const el = document.getElementById('studio-cred'); if (!el) return;
  el.classList.toggle('hidden', !accountPlan.isAdmin);
  if (!accountPlan.isAdmin) return;
  if (!studioCred.data && !studioCred.error) { loadStudioCred(); paintStudioCred(el, '<div class="fx-card p-5 text-xs fx-muted">Loading Cred…</div>'); return; }
  if (el.contains(document.activeElement) && document.activeElement.matches('input')) return; // don't wipe a half-filled form
  if (studioCred.error) { paintStudioCred(el, `<div class="fx-card p-5 text-xs"><h2 class="text-sm font-semibold text-slate-900 dark:text-white">Cred</h2><p class="mt-2 text-rose-600 dark:text-rose-400">${escapeHtml(studioCred.error)}</p></div>`); return; }
  const d = studioCred.data, m = d.marks || {}, months = Array.isArray(d.months) ? d.months : [];
  const tile = (v, label, sub = '') => `<div class="p-3 rounded-xl bg-slate-50 dark:bg-folio-darkSurface"><div class="text-lg font-bold font-mono text-slate-900 dark:text-white">${v}</div><div class="text-[11px] fx-muted">${label}</div>${sub ? `<div class="text-[11px] fx-muted mt-0.5">${sub}</div>` : ''}</div>`;
  const mark = (k, label) => `<div class="text-center"><div class="font-mono font-semibold text-slate-900 dark:text-white">${m[k] == null ? '—' : fmtCount(m[k])}</div><div class="text-[11px] fx-muted">${label}</div></div>`;
  // Coins model
  const bar = coinsBar(Number(d.members) || 0);
  const slots = Math.max(1, Math.ceil(months.length * bar.top));
  const rankCut = months.length ? months[Math.min(months.length, slots) - 1] : null;
  const needs = Math.max(bar.min, rankCut ?? bar.min);
  const qualify = months.filter((v, i) => v >= bar.min && i < slots).length;
  const owe = (Number(d.pro) || 0) * studioCred.stipend / 100;
  const T = (k) => `${credTierChip(k)} <span class="font-mono font-semibold text-slate-900 dark:text-white ml-1">${fmtCount(d.tiers?.[k] || 0)}</span>`;
  const field = 'px-3 py-2 rounded-xl bg-slate-50 dark:bg-folio-darkSurface border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white';
  const html = `<div class="fx-card p-5 space-y-5 text-xs">
    <div class="flex flex-wrap items-start justify-between gap-3">
      <div><h2 class="text-sm font-semibold text-slate-900 dark:text-white inline-flex items-center gap-1.5">${credIcon('w-4 h-4 text-amber-500')}Cred</h2>
        <p class="fx-muted mt-0.5 max-w-2xl">How reputation is spread across members over the past 30 days. Use it to set tier and cash-out bars from real numbers.</p></div>
      <button type="button" data-scred-refresh class="fx-chip">${studioCred.loading ? 'Loading…' : 'Refresh'}</button>
    </div>
    <div class="grid gap-2" style="grid-template-columns:repeat(auto-fit,minmax(150px,1fr))">
      ${tile(fmtCount(d.earning), 'Earned Cred this month', `of ${fmtCount(d.members)} members with a username`)}
      ${tile(fmtCount(d.with_cred), 'Have any Cred')}
      ${tile(fmtCount(d.upvotes_30d), 'Upvotes, 30 days')}
      ${tile(fmtCount(d.voters_30d), 'Upvoted something', '30 days')}
      ${tile(fmtCount(d.can_vote), 'Allowed to upvote', 'username, week-old, a trade')}
      ${tile(fmtCount(d.pro), 'Pro members')}
    </div>
    ${credTrendsHtml()}
    <div class="grid gap-4" style="grid-template-columns:repeat(auto-fit,minmax(min(100%,340px),1fr))">
      <div class="p-4 rounded-xl border border-slate-200 dark:border-slate-700">
        <h3 class="font-semibold text-slate-900 dark:text-white">30-day Cred at each mark</h3>
        <p class="fx-muted mt-0.5">Among the ${fmtCount(d.earning)} members who earned any this month. “Top 15%” is what a member needs to be ahead of 85% of them.</p>
        <div class="mt-3 grid gap-2" style="grid-template-columns:repeat(auto-fit,minmax(64px,1fr))">${mark('p50', 'Middle')}${mark('p85', 'Top 15%')}${mark('p90', 'Top 10%')}${mark('p95', 'Top 5%')}${mark('p98', 'Top 2%')}${mark('max', 'Highest')}</div>
        <div class="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2"><span class="fx-muted">Tiers now:</span>${T('contributor')}${T('trusted')}${T('top_voice')}</div>
      </div>
      <div class="p-4 rounded-xl border border-amber-500/30 bg-amber-500/5">
        <h3 class="font-semibold text-slate-900 dark:text-white">Coins preview <span class="fx-muted font-normal">· not live</span></h3>
        <p class="fx-muted mt-0.5">The plan: Pro members get a monthly stipend to award; only Coins received from others can be cashed out, by members whose 30-day Cred clears the bar and whose account is over a week old.</p>
        <dl class="mt-3 grid grid-cols-2 gap-x-4 gap-y-2">
          <dt class="fx-muted">Cash-out bar at ${fmtCount(d.members)} members</dt><dd class="text-right font-mono font-semibold text-slate-900 dark:text-white">${fmtCount(bar.min)}+ and top ${Math.round(bar.top * 100)}%</dd>
          <dt class="fx-muted">Cred that clears it today</dt><dd class="text-right font-mono font-semibold text-slate-900 dark:text-white">${fmtCount(needs)}</dd>
          <dt class="fx-muted">Members who’d qualify today</dt><dd class="text-right font-mono font-semibold text-slate-900 dark:text-white">${fmtCount(qualify)}</dd>
          <dt class="fx-muted">Stipend per Pro member</dt><dd class="text-right"><input type="number" min="0" max="5000" step="25" value="${studioCred.stipend}" data-scred-stipend class="w-20 px-2 py-1 rounded-lg text-right font-mono bg-white dark:bg-folio-darkSurface border border-slate-200 dark:border-slate-700"> Coins</dd>
          <dt class="fx-muted">Most Folio could owe a month</dt><dd class="text-right font-mono font-semibold text-slate-900 dark:text-white">${escapeHtml(fmtUSD(owe))}</dd>
          <dt class="fx-muted">As a share of Pro revenue</dt><dd class="text-right font-mono font-semibold ${studioCred.stipend / 100 / Number(String(PRO_PRICE.month.price).replace(/[^0-9.]/g, '') || 20) > 0.15 ? 'text-rose-600 dark:text-rose-400' : 'text-slate-900 dark:text-white'}">${(studioCred.stipend / 100 / (Number(String(PRO_PRICE.month.price).replace(/[^0-9.]/g, '')) || 20) * 100).toFixed(0)}%</dd>
        </dl>
        <p class="mt-2 text-[11px] fx-muted">100 Coins = $1. Assumes every Pro member gives away the whole stipend; the real figure will be lower.</p>
      </div>
    </div>
    <div class="grid gap-x-6 gap-y-4" style="grid-template-columns:repeat(auto-fit,minmax(min(100%,340px),1fr))">
      <div class="min-w-0">
        <h3 class="font-semibold text-slate-900 dark:text-white">Top this month</h3>
        ${(d.top || []).length ? `<div class="overflow-x-auto mt-2"><table class="w-full min-w-[420px]"><thead><tr class="text-left fx-muted text-[11px]"><th scope="col" class="pb-2 font-medium">Member</th><th scope="col" class="pb-2 font-medium">Tier</th><th scope="col" class="pb-2 font-medium text-right">30 days</th><th scope="col" class="pb-2 font-medium text-right">Lifetime</th></tr></thead><tbody>
          ${d.top.map(r => `<tr class="border-t border-slate-100 dark:border-slate-800/80"><td class="py-2 pr-2"><button type="button" data-follow-open="${escapeHtml(r.username)}" class="font-semibold text-slate-800 dark:text-slate-100 hover:underline">${escapeHtml(r.display_name || `@${r.username}`)}</button>${r.pro ? ' <span class="text-[11px] font-semibold text-emerald-700 dark:text-emerald-300" data-pill="pro">Pro</span>' : ''}</td><td class="py-2 pr-2">${credTierChip(r.tier) || '<span class="fx-muted">—</span>'}</td><td class="py-2 pr-2 text-right font-mono">${fmtCount(r.month)}</td><td class="py-2 text-right font-mono">${fmtCount(r.cred)}</td></tr>`).join('')}</tbody></table></div>`
          : '<p class="fx-muted mt-2">Nobody has Cred yet. It starts with upvotes, follows and on-time reports.</p>'}
      </div>
      <div class="space-y-3 min-w-0">
        <h3 class="font-semibold text-slate-900 dark:text-white">Adjust a member’s Cred</h3>
        <p class="fx-muted">For content you removed (−20 is the guide) or a correction. The reason is kept and the member sees it.</p>
        <form id="studio-cred-form" class="space-y-2" novalidate>
          <div class="flex gap-2"><input name="name" placeholder="@username" autocomplete="off" spellcheck="false" class="${field} flex-1 min-w-0 font-mono"><input name="amount" type="number" min="-1000" max="1000" step="1" placeholder="−20" class="${field} w-24 font-mono"></div>
          <div class="flex gap-2"><input name="reason" maxlength="200" placeholder="Reason, e.g. Removed misleading post" class="${field} flex-1 min-w-0"><button type="submit" class="px-3 py-2 rounded-xl font-semibold bg-slate-900 hover:bg-slate-700 dark:bg-white dark:hover:bg-slate-200 text-white dark:text-slate-900 disabled:opacity-50" ${studioCred.busy ? 'disabled' : ''}>Save</button></div>
        </form>
        ${studioCred.msg ? `<p class="${studioCred.tone === 'error' ? 'text-rose-600 dark:text-rose-400' : 'text-emerald-700 dark:text-emerald-400'}" role="status">${escapeHtml(studioCred.msg)}</p>` : ''}
        ${(d.adjustments || []).length ? `<ul class="divide-y divide-slate-100 dark:divide-slate-800">${d.adjustments.map(a => `<li class="py-1.5 flex items-center justify-between gap-3"><span class="min-w-0 truncate"><span class="font-mono">@${escapeHtml(a.username)}</span> · ${escapeHtml(a.reason)}</span><span class="shrink-0 font-mono font-semibold ${a.amount < 0 ? 'text-rose-600 dark:text-rose-400' : 'text-emerald-700 dark:text-emerald-400'}">${a.amount > 0 ? '+' : '−'}${Math.abs(a.amount)}</span></li>`).join('')}</ul>` : ''}
      </div>
    </div>
  </div>`;
  paintStudioCred(el, html);
}
document.addEventListener('click', (e) => { if (e.target.closest('[data-scred-refresh]')) loadStudioCred(true); });
document.addEventListener('change', (e) => {
  const i = e.target.closest('[data-scred-stipend]'); if (!i) return;
  studioCred.stipend = Math.min(5000, Math.max(0, Math.round(Number(i.value) || 0)));
  i.blur(); renderStudioCred();
});
document.addEventListener('submit', async (e) => {
  if (e.target.id !== 'studio-cred-form') return;
  e.preventDefault();
  const f = new FormData(e.target);
  const name = String(f.get('name') || '').trim().replace(/^@/, '').toLowerCase();
  const amount = Math.round(Number(f.get('amount')));
  const reason = String(f.get('reason') || '').trim();
  const say = (msg, tone = 'error') => { Object.assign(studioCred, { msg, tone }); document.activeElement?.blur(); renderStudioCred(); };
  if (!name) return say('Enter a username.');
  if (!Number.isFinite(amount) || amount === 0 || Math.abs(amount) > 1000) return say('Enter an amount between −1000 and 1000, not 0.');
  if (reason.length < 3) return say('Add a short reason. The member sees it.');
  studioCred.busy = true; say('');
  const { error } = await supabaseClient.rpc('admin_adjust_cred', { name, amount, reason });
  studioCred.busy = false;
  if (error) return say(error.hint || error.message || 'Couldn’t save that.');
  say(`Saved: ${amount > 0 ? '+' : '−'}${Math.abs(amount)} Cred for @${name}.`, 'ok');
  loadStudioCred(true);
});

function renderStudio() {
  const body = document.getElementById('studio-body');
  const controls = document.getElementById('studio-controls');
  const allowed = accountPlan.isAdmin;
  renderStudioMail();
  renderStudioUsers();
  renderStudioAudit();
  renderStudioTraffic();
  renderStudioGeo();
  renderStudioRecent();
  renderStudioPromos();
  renderStudioCred();
  renderStudioCoins();
  renderStudioComments();
  controls.classList.toggle('hidden', !allowed);
  controls.classList.toggle('flex', allowed);
  if (!allowed) {
    body.innerHTML = `<div class="fx-card p-8 text-center text-sm fx-muted">${accountPlan.status === 'loading' ? 'Checking access…' : !accountPlan.user ? 'Log in with an admin account to see this page.' : "This page isn't available for this account."}</div>`;
    return;
  }
  document.querySelectorAll('[data-studio-days]').forEach(b => b.setAttribute('aria-pressed', String(Number(b.dataset.studioDays) === studioDays)));
  if (!studioData || studioData.days !== studioDays) {
    if (!studioLoading && !studioError) { loadStudio(); return; }
    body.innerHTML = `<div class="fx-card p-8 text-center text-sm ${studioError ? 'text-rose-600 dark:text-rose-400' : 'fx-muted'}">${escapeHtml(studioError || 'Loading stats…')}</div>`;
    return;
  }
  const d = studioData, v = d.visits, u = d.users, pf = d.portfolios, sh = d.screenshots;
  const range = `Last ${d.days} days`;
  const maxHolders = Math.max(1, ...pf.top_tickers.map(t => t.holders));
  body.innerHTML = `
    ${studioError ? `<p class="text-xs text-rose-600 dark:text-rose-400">${escapeHtml(studioError)}</p>` : ''}
    <div class="grid grid-cols-2 lg:grid-cols-4 gap-3">
      ${studioTile('Visitors', fmtCount(v.visitors), `${fmtCount(v.visitors_today)} today · ${range.toLowerCase()}`)}
      ${studioTile('Page views', fmtCount(v.views), `${fmtCount(v.views_today)} today${d.pageTime?.timed ? ` · ${fmtDuration(d.pageTime.per_visit)} per visit` : ''}`)}
      ${studioTile('New sign-ups', fmtCount(u.new), `${fmtCount(u.total)} accounts in all`)}
      ${studioTile('Pro members', fmtCount(u.pro), `${fmtCount(u.paying)} paying${u.canceling ? ` · ${fmtCount(u.canceling)} canceling` : ''}`)}
      ${studioTile('Monthly revenue', fmtUSD(d.mrr), 'Estimate at list price')}
      ${studioTile('Saved portfolios', fmtCount(pf.saved), `${fmtCount(pf.with_holdings)} with holdings`)}
      ${studioTile('Avg. positions', pf.avg_positions == null ? '—' : String(pf.avg_positions), 'Per portfolio with holdings')}
      ${studioTile('Screenshot reads', fmtCount(sh.reads), `${fmtCount(sh.people)} people · ${fmtCount(sh.rows)} rows found`)}
    </div>
    <div class="grid grid-cols-1 lg:grid-cols-2 gap-4">
      <div class="fx-card p-5"><div class="flex items-baseline justify-between"><h2 class="text-sm font-semibold text-slate-900 dark:text-white">Visitors per day</h2><span class="text-[11px] fx-muted">${range}</span></div><div id="studio-visits-chart" class="relative h-[180px] mt-3"></div></div>
      <div class="fx-card p-5"><div class="flex items-baseline justify-between"><h2 class="text-sm font-semibold text-slate-900 dark:text-white">Sign-ups per day</h2><span class="text-[11px] fx-muted">${range}</span></div><div id="studio-signups-chart" class="relative h-[180px] mt-3"></div></div>
    </div>
    <div class="grid grid-cols-1 lg:grid-cols-2 gap-4">
      ${(() => {
        const times = new Map((d.pageTime?.pages || []).map(t => [t.path, t]));
        const label = (path) => { const n = pageName(path); return n.startsWith('/') ? n : `${n} (${path})`; };
        return d.pageTime
          ? studioTable('Top pages', ['Page', 'Views', 'Visitors', 'Avg. time'], v.top_pages.map(p => [label(p.path), fmtCount(p.views), fmtCount(p.visitors), times.get(p.path) ? fmtDuration(times.get(p.path).avg) : '—']), 'No visits recorded yet.')
          : studioTable('Top pages', ['Page', 'Views', 'Visitors'], v.top_pages.map(p => [label(p.path), fmtCount(p.views), fmtCount(p.visitors)]), 'No visits recorded yet.');
      })()}
      ${studioTable('Where visitors come from', ['Site', 'Views'], v.top_referrers.map(r => [r.referrer, fmtCount(r.views)]), 'No outside referrers yet. Direct visits and bookmarks are not listed.')}
    </div>
    <div class="grid grid-cols-1 lg:grid-cols-2 gap-4">
      <div class="fx-card p-5 text-xs"><div class="flex items-baseline justify-between mb-3"><h2 class="text-sm font-semibold text-slate-900 dark:text-white">Most-held stocks</h2><span class="text-[11px] fx-muted">Across saved portfolios</span></div>
        ${pf.top_tickers.length ? `<ul class="space-y-2">${pf.top_tickers.map(t => `<li class="grid grid-cols-[56px_1fr_auto] items-center gap-3">
          <button type="button" data-studio-sym="${escapeHtml(t.ticker)}" class="font-ticker font-semibold text-left text-slate-800 dark:text-slate-100 hover:text-slate-900 dark:hover:text-white">${escapeHtml(t.ticker)}</button>
          <span class="h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden"><span class="block h-full rounded-full bg-slate-700 dark:bg-slate-300" style="width:${(t.holders / maxHolders * 100).toFixed(1)}%"></span></span>
          <span class="font-mono text-right text-slate-700 dark:text-slate-300">${fmtCount(t.holders)} <span class="fx-muted">· ${pf.with_holdings ? Math.round(t.holders / pf.with_holdings * 100) : 0}%</span></span></li>`).join('')}</ul>`
          : '<p class="fx-muted py-6 text-center">No saved portfolios with holdings yet.</p>'}
      </div>
      ${studioTable('Recent sign-ups', ['Email', 'Plan', 'Joined'], u.recent.map(r => [r.email || '—', r.plan === 'pro' ? 'Pro' : 'Free', fmtShortDate(r.created_at)]), 'No accounts yet.')}
    </div>
    <p class="text-[11px] fx-muted">Updated ${new Date(d.generated_at).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}. Visits are counted anonymously; your own visits while signed in as an admin are not counted.</p>`;
  drawDailyBars(document.getElementById('studio-visits-chart'), v.daily, 'visitors',
    p => `<div class="font-semibold">${escapeHtml(studioDate(p.day))}</div><div class="font-mono">${fmtCount(p.visitors)} visitors · ${fmtCount(p.views)} views</div>`);
  drawDailyBars(document.getElementById('studio-signups-chart'), u.daily, 'signups',
    p => `<div class="font-semibold">${escapeHtml(studioDate(p.day))}</div><div class="font-mono">${fmtCount(p.signups)} sign-ups</div>`);
}
