// ---- Member page sections: Overview, Holdings (with quarterly filings), Performance ----
// ---- Member report (HedgeFollow-style): what visitors see on a profile ----
// The holdings being shown (a quarterly filing or the live showcase), the filing before it, and what changed.
function memberReport(sc, filings) {
  const pick = filings.length ? (filings.find(f => f.period === memberView.filing) || filings[0]) : null;
  const prev = pick ? filings[filings.indexOf(pick) + 1] || null : null;
  const snap = pick ? pick.snapshot : sc;
  const scope = sc.show?.holdings === 'all' ? 'all' : 'top';
  const hold = (snap.holdings || []).map(h => ({ ...h, w: Number(h.w) || 0, r: Number.isFinite(Number(h.r)) ? Number(h.r) : null }));
  const before = new Map((prev?.snapshot?.holdings || []).map(h => [String(h.t), Number(h.w) || 0]));
  const rows = hold.map(h => { const was = before.get(String(h.t)); return { ...h, was: was ?? null, chg: !prev ? null : was == null ? 'new' : Math.round((h.w - was) * 10) / 10 }; });
  const gone = prev ? [...before.entries()].filter(([t]) => !hold.some(h => String(h.t) === t)).map(([t, w]) => ({ t, w: 0, was: w, r: null, chg: 'gone' })) : [];
  const isUp = (r) => typeof r.chg === 'number' && r.chg >= 0.5, isDown = (r) => typeof r.chg === 'number' && r.chg <= -0.5;
  const groups = prev ? {
    new: rows.filter(r => r.chg === 'new').sort((a, b) => b.w - a.w),
    up: rows.filter(isUp).sort((a, b) => b.chg - a.chg),
    down: rows.filter(isDown).sort((a, b) => a.chg - b.chg),
    gone: gone.sort((a, b) => b.was - a.was)
  } : null;
  return { pick, prev, snap, scope, rows, gone, groups, isUp, isDown };
}

// Return over the reported quarter, from the shared daily series (null when the series doesn't cover it).
function memberQuarterReturn(sc) {
  const s = Array.isArray(sc.series) ? sc.series : [];
  if (!/^\d{4}-\d{2}-\d{2}$/.test(sc.asOf || '') || s.length < 2) return null;
  const [y, m] = sc.asOf.split('-').map(Number);
  const start = new Date(Date.UTC(y, m - 3, 0)).toISOString().slice(0, 10); // the previous quarter's last day
  const at = (d) => { let best = null; for (const x of s) { if (x[0] <= d) best = x; else break; } return best; };
  const a = at(start), b = at(sc.asOf);
  if (!a || !b || a === b || !(a[1] > 0)) return null;
  return { p: (b[1] / a[1] - 1) * 100, b: a[2] > 0 && b[2] != null ? (b[2] / a[2] - 1) * 100 : null };
}

// The headline strip: size, holdings, returns, concentration and the Arena rating.
// "In plain English" for profiles: a compliment from the areas a member has done best in, using only the
// holdings and returns visitors can already see (return since bought, weight, sector).
const STRENGTH_THEMES = {
  chips: { title: 'Chip whisperer', area: 'chip stocks', tickers: 'NVDA AMD AVGO TSM ASML QCOM MU INTC TXN AMAT LRCX KLAC MRVL ARM SMCI ADI NXPI ON MCHP MPWR' },
  banks: { title: 'Banking master', area: 'banks', tickers: 'JPM BAC WFC C GS MS USB PNC TFC SCHW COF BK STT FITB MTB HBAN RF KEY CFG NU HSBC RY TD' },
  insurance: { title: 'Insurance understander', area: 'insurers', tickers: 'PGR ALL TRV CB AIG MET PRU AFL MKL HIG ACGL CINF WRB L ERIE AJG MMC AON BRO BRK.B BRK-B BRK.A' },
  payments: { title: 'Payments pro', area: 'payments', tickers: 'V MA PYPL AXP FI FIS GPN XYZ SQ SOFI AFRM TOST' },
  tech: { title: 'Tech guru', area: 'tech', sectors: ['Technology'] },
  cyclical: { title: 'Cyclical beast', area: 'cyclicals', sectors: ['Industrials', 'Basic Materials', 'Energy', 'Consumer Cyclical'] },
  health: { title: 'Healthcare sage', area: 'healthcare', sectors: ['Healthcare'] },
  media: { title: 'Media maven', area: 'media and telecom', sectors: ['Communication Services'] },
  property: { title: 'Real estate mogul', area: 'real estate', sectors: ['Real Estate'] },
  staples: { title: 'Steady-hand staples pro', area: 'consumer staples', sectors: ['Consumer Defensive'] },
  utilities: { title: 'Utility tycoon', area: 'utilities', sectors: ['Utilities'] },
  finance: { title: 'Finance whiz', area: 'financials', sectors: ['Financial', 'Financial Services'] },
  funds: { title: 'Patient index investor', area: 'funds and ETFs', sectors: ['Funds / ETFs', 'ETF'] }
};
const STRENGTH_BY_TICKER = new Map();
Object.entries(STRENGTH_THEMES).forEach(([k, t]) => (t.tickers || '').split(' ').filter(Boolean).forEach(x => STRENGTH_BY_TICKER.set(x, k)));
function strengthTheme(h) {
  const t = String(h.t || '').toUpperCase();
  if (STRENGTH_BY_TICKER.has(t)) return STRENGTH_BY_TICKER.get(t);
  const s = String(h.s || SECURITY_META[t]?.sector || '');
  return Object.entries(STRENGTH_THEMES).find(([, v]) => (v.sectors || []).includes(s))?.[0] || null;
}
// Areas that clear the bar, best first: weighted return 15%+ with a 25%+ winner, and either two holdings or 8%+ of the portfolio.
function memberStrengths(sc) {
  if (!sc || sc.show?.performance === false || !Array.isArray(sc.holdings)) return [];
  const rows = sc.holdings.filter(h => h && h.t && Number.isFinite(Number(h.r)) && Number(h.w) > 0);
  const by = new Map();
  rows.forEach(h => { const k = strengthTheme(h); if (!k) return; (by.get(k) || by.set(k, []).get(k)).push({ t: String(h.t).toUpperCase(), w: Number(h.w), r: Number(h.r) }); });
  return [...by.entries()].map(([k, list]) => {
    const W = list.reduce((a, h) => a + h.w, 0);
    const avg = list.reduce((a, h) => a + h.w * h.r, 0) / W;
    const best = [...list].sort((a, b) => b.r - a.r);
    return { k, ...STRENGTH_THEMES[k], list: best, W, avg, score: avg * Math.sqrt(W) };
  }).filter(x => x.avg >= 15 && x.list[0].r >= 25 && (x.list.length >= 2 || x.W >= 8))
    .sort((a, b) => (a.k === 'funds') - (b.k === 'funds') || b.score - a.score);
}
function memberStrengthsHtml(sc, prof, ownerView) {
  const found = memberStrengths(sc);
  const rows = (sc?.holdings || []).filter(h => Number.isFinite(Number(h.r)));
  const star = [...rows].sort((a, b) => Number(b.r) - Number(a.r))[0];
  if (!found.length && !(star && Number(star.r) >= 50 && sc?.show?.performance !== false)) return '';
  const who = ownerView ? 'You' : escapeHtml(prof.display_name || `@${prof.username}`);
  const isAre = ownerView ? 'are' : 'is';
  const pct = (v) => `${v >= 0 ? '+' : '−'}${Math.abs(v).toFixed(0)}%`;
  const names = (list) => { const l = list.slice(0, 3).map(h => `<strong class="font-ticker">${escapeHtml(h.t)}</strong> (${pct(h.r)})`); return l.length > 1 ? `${l.slice(0, -1).join(', ')} and ${l[l.length - 1]}` : l[0]; };
  const art = (t) => /^[aeiou]/i.test(t) ? 'an' : 'a';
  let story, chips = [];
  if (found.length) {
    const [top, ...rest] = found;
    const one = top.list.length === 1, h0 = top.list[0];
    story = `<strong>${who} ${isAre} ${art(top.title)} ${escapeHtml(top.title.toLowerCase())}.</strong> `
      + (one ? `In ${escapeHtml(top.area)}, <strong class="font-ticker">${escapeHtml(h0.t)}</strong> is up ${pct(h0.r).replace('+', '')} since bought and makes up about ${Math.round(top.W)}% of the portfolio.`
             : `In ${escapeHtml(top.area)}, ${names(top.list)} have done the heavy lifting: up ${pct(top.avg).replace('+', '')} on average, about ${Math.round(top.W)}% of the portfolio.`);
    if (rest.length) story += ` Also strong in ${rest.slice(0, 2).map(x => `${escapeHtml(x.area)}, led by <strong class="font-ticker">${escapeHtml(x.list[0].t)}</strong> (${pct(x.list[0].r)})`).join('; and in ')}.`;
    chips = found.slice(0, 3).map(x => x.title);
  } else {
    story = `<strong>${who} ${isAre} a sharp stock picker.</strong> ${names([{ t: String(star.t).toUpperCase(), r: Number(star.r) }])} is the standout so far.`;
    chips = ['Sharp stock picker'];
  }
  if (star && Number(star.r) >= 50 && !found.some(x => x.list[0].t === String(star.t).toUpperCase())) story += ` Best pick: <strong class="font-mono">${escapeHtml(String(star.t).toUpperCase())}</strong>, ${pct(Number(star.r))} since bought.`;
  const chipHtml = chips.map((c, i) => `<span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold" style="${i ? 'background:rgba(100,116,139,.12)' : 'background:rgba(16,185,129,.14);color:#047857'}">${i ? '' : credIcon('w-3 h-3')}${escapeHtml(c)}</span>`).join('');
  return `<div class="fx-card p-4 sm:p-5">
    <div class="flex flex-wrap items-center justify-between gap-2"><h2 class="text-sm font-bold text-slate-900 dark:text-white">In plain English</h2><div class="flex flex-wrap gap-1.5">${chipHtml}</div></div>
    <p class="mt-2 text-sm leading-relaxed text-slate-700 dark:text-slate-200 max-w-3xl">${story}</p>
    <p class="mt-2 text-[11px] fx-muted">From the return since bought of the holdings shown on this profile. Past results don’t predict future ones.</p>
  </div>`;
}

function memberKpisHtml(sc, rep) {
  const tone = (v) => v >= 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400';
  const cells = [];
  const cell = (label, value, sub = '', cls = 'text-slate-900 dark:text-white', tip = '') => cells.push(`<div class="px-4 py-3 min-w-0"${tip ? ` title="${tip}"` : ''}><div class="text-[11px] fx-muted truncate">${label}</div><div class="mt-1 text-lg sm:text-xl font-bold font-mono tracking-tight whitespace-nowrap ${cls}">${value}</div>${sub ? `<div class="mt-0.5 text-[11px] fx-muted leading-snug">${sub}</div>` : ''}</div>`);
  // Two short lines that fit a narrow tile: "+8.4 pts vs SPY" / "SPY −4.2%" (full name in the tooltip).
  const benchFull = sc.bench || 'Index';
  const benchShort = escapeHtml((benchFull.match(/\(([^)]+)\)/) || [])[1] || benchFull);
  const vsSub = (p, b) => {
    if (b == null) return '';
    const d = p - b;
    return `<span class="block whitespace-nowrap font-semibold ${d >= 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}"><span class="font-mono">${d >= 0 ? '+' : '−'}${Math.abs(d).toFixed(1)}</span> pts vs ${benchShort}</span><span class="block whitespace-nowrap">${benchShort} <span class="font-mono">${escapeHtml(signPct(b))}</span></span>`;
  };
  const vsTip = (p, b) => b == null ? '' : escapeHtml(`${benchFull} returned ${signPct(b)} over the same period; ${p - b >= 0 ? 'ahead' : 'behind'} by ${Math.abs(p - b).toFixed(1)} percentage points.`);
  const snap = rep.snap;
  if (Number.isFinite(Number(snap.value))) cell('Portfolio value', escapeHtml(fmtUSD(Number(snap.value))));
  else if (typeof snap.size === 'string' && snap.size) cell('Portfolio size', escapeHtml(snap.size));
  cell('Holdings', fmtCount(snap.positions || rep.rows.length));
  if (sc.show?.performance !== false) {
    const q = sc.delay_days === 90 ? memberQuarterReturn(sc) : null;
    const r3m = sc.returns?.['3M'];
    if (q) cell(`${escapeHtml(quarterLabel(sc.asOf))} return`, escapeHtml(signPct(q.p)), vsSub(q.p, q.b), tone(q.p), vsTip(q.p, q.b));
    else if (r3m) cell('3-month return', escapeHtml(signPct(r3m.p)), vsSub(r3m.p, r3m.b), tone(r3m.p), vsTip(r3m.p, r3m.b));
    const y1 = sc.returns?.['1Y'] || sc.returns?.YTD;
    if (y1) cell(sc.returns?.['1Y'] ? '1-year return' : 'Return this year', escapeHtml(signPct(y1.p)), vsSub(y1.p, y1.b), tone(y1.p), vsTip(y1.p, y1.b));
    const y3 = sc.returns?.['3Y'];
    if (y3) cell('3-year return', `${escapeHtml(signPct(y3.p))}<span class="text-xs font-normal fx-muted">/yr</span>`, '', tone(y3.p));
  }
  const n = Math.min(rep.scope === 'top' ? 5 : 10, rep.rows.length);
  if (rep.rows.length >= 3) cell(`Top ${n} weight`, `${rep.rows.slice(0, n).reduce((t, r) => t + r.w, 0).toFixed(1)}%`);
  const x = memberView.badge?.['1Y'] || memberView.badge?.YTD;
  const mem = x?.members?.n >= MEMBERS_TO_RANK ? Math.round(x.members.beat / x.members.n * 100) : null;
  if (mem != null && window.folioArena?.starHtml) cells.push(`<div class="px-4 py-3 min-w-0"><div class="text-[11px] fx-muted">Arena rating</div><div class="mt-1">${window.folioArena.starHtml(window.folioArena.starsFor(mem), 'text-xl')}</div></div>`);
  if (cells.length < 2) return '';
  return `<div class="fx-card grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-${Math.min(6, cells.length)} divide-x divide-y lg:divide-y-0 divide-slate-100 dark:divide-slate-800 overflow-hidden">${cells.join('')}</div>`;
}

function memberTabsHtml(sc, rep) {
  const n = rep.rows.length;
  const perf = sc.show?.performance !== false && sc.returns;
  const posts = memberView.activity?.posting && ((memberView.activity.posts || []).length || (memberView.trades?.trades || []).length);
  const act = rep.prev ? 'Changes & trades' : 'Activity';
  const tabs = [
    ...(n ? [['holdings', 'Top holdings'], ['changes', act], ['structure', 'Portfolio structure']] : posts ? [['changes', act]] : []),
    ...(perf ? [['performance', 'Performance history']] : [])
  ];
  if (!tabs.some(([k]) => k === memberView.tab)) memberView.tab = tabs[0]?.[0] || 'performance';
  if (tabs.length < 2) return '';
  const icon = { holdings: '<path d="M3 3h8v8H3zM13 3h8v5h-8zM13 10h8v11h-8zM3 13h8v8H3z"/>', changes: '<path d="M7 4v16M3 8l4-4 4 4M17 20V4M13 16l4 4 4-4"/>', structure: '<path d="M12 3a9 9 0 1 0 9 9h-9z"/><path d="M14 3.2A9 9 0 0 1 20.8 10H14z"/>', performance: '<path d="M3 17l6-6 4 4 8-8M15 7h6v6"/>' };
  return `<div class="fx-seg fx-seg-lg overflow-x-auto max-w-full" style="flex-wrap:nowrap" role="group" aria-label="Profile sections" data-seg-key="member-tabs">${tabs.map(([k, label]) => `<button type="button" data-member-tab="${k}" aria-pressed="${k === memberView.tab}" class="inline-flex items-center gap-1.5 whitespace-nowrap"><svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true">${icon[k]}</svg>${label}</button>`).join('')}</div>`;
}

// Quarter picker and the "as of" line shared by the holdings tabs.
function memberAsOfHtml(sc, rep, filings) {
  const who = escapeHtml(memberView.data?.display_name || `@${memberView.data?.username}`);
  const asOf = rep.snap.asOf ? fmtShortDate(`${rep.snap.asOf}T12:00:00`) : sc.updated_at ? fmtShortDate(sc.updated_at) : '';
  const line = rep.pick
    ? `${escapeHtml(quarterLabel(rep.pick.period))} report · holdings as of ${escapeHtml(asOf)}${rep.pick.amended_at ? ' · <span class="text-amber-700 dark:text-amber-300 font-semibold">Amended</span>' : ''}`
    : `${sc.delay_days ? `As of ${escapeHtml(asOf)}` : 'Live'}${rep.scope === 'top' ? ' · top 5 only' : ''}`;
  return `<div class="flex flex-wrap items-center justify-between gap-2 text-xs">
    <p class="fx-muted">${line}${rep.pick ? ` · ${who} reports quarterly, 45 days after each quarter ends, like a fund's 13F` : ''}</p>
    <div class="flex flex-wrap items-center gap-2">${rep.pick ? credVoteBtn(memberView.data?.username, `f:${rep.pick.period}`, 'Upvote report') : ''}${filings.length > 1 ? `<div class="fx-seg" role="group" aria-label="Report" data-seg-key="member-filing">${filings.slice(0, 8).map(f => `<button type="button" data-member-filing="${f.period}" aria-pressed="${f === rep.pick}">${escapeHtml(quarterLabel(f.period))}</button>`).join('')}</div>` : ''}</div>
  </div>`;
}

// Holdings map + changes panel + full table: the first thing a visitor sees.
function memberTopHoldingsHtml(sc, rep, filings) {
  const chip = (cls) => (r) => `<button type="button" data-member-sym="${escapeHtml(r.t)}" class="px-1.5 py-0.5 rounded font-ticker text-[11px] font-semibold ${cls}">${escapeHtml(r.t)}</button>`;
  const group = (title, list, cls) => `<div class="py-3 first:pt-0 last:pb-0"><div class="flex items-baseline justify-between"><span class="text-sm font-semibold text-slate-900 dark:text-white">${title}</span><span class="font-mono fx-muted">${list.length}</span></div>${list.length ? `<div class="mt-2 flex flex-wrap gap-1.5">${list.slice(0, 10).map(chip(cls)).join('')}</div>` : ''}</div>`;
  const g = rep.groups;
  const green = 'bg-emerald-500/10 text-emerald-800 dark:text-emerald-300', red = 'bg-rose-500/10 text-rose-700 dark:text-rose-300';
  const aside = g
    ? `<div class="divide-y divide-slate-100 dark:divide-slate-800">${group('New positions', g.new, green)}${group('Added to', g.up, green)}${group('Trimmed', g.down, red)}${group(rep.scope === 'all' ? 'Sold out' : 'Left the top 5', g.gone, red)}</div><p class="mt-3 text-[11px] fx-muted">Since the ${escapeHtml(quarterLabel(rep.prev.period))} report, by change in weight.</p>`
    : `<div class="text-sm font-semibold text-slate-900 dark:text-white">Changes</div><p class="mt-1 fx-muted">${rep.pick ? 'Quarter-over-quarter changes appear from the second report.' : 'Members who report quarterly show what they bought, added, trimmed and sold here, report by report.'}</p>
       <div class="mt-4 space-y-2">${rep.rows.slice(0, 5).map(r => `<div class="flex items-center gap-2"><span class="w-12 font-ticker font-semibold text-slate-800 dark:text-slate-200">${escapeHtml(r.t)}</span><span class="flex-1 h-1.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden"><span class="block h-full rounded-full bg-slate-700 dark:bg-slate-300" style="width:${Math.min(100, r.w).toFixed(1)}%"></span></span><span class="w-12 text-right font-mono">${r.w}%</span></div>`).join('')}</div>`;
  return `${memberAsOfHtml(sc, rep, filings)}
    <div class="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
      <div class="fx-card p-3 sm:p-4 lg:col-span-8 min-w-0 flex flex-col">
        <div class="flex flex-wrap items-baseline justify-between gap-2 px-1 pb-3"><h2 class="text-sm font-bold text-slate-900 dark:text-white">Top holdings</h2><p class="text-[11px] fx-muted">Tile size = share of portfolio · color = gain or loss since bought</p></div>
        <div id="member-map" role="img" aria-label="Holdings map" class="relative w-full flex-1 min-h-[280px] sm:min-h-[360px] rounded-xl overflow-hidden"></div>
      </div>
      <aside class="fx-card p-4 sm:p-5 lg:col-span-4 min-w-0 text-xs">${aside}</aside>
    </div>
    ${memberHoldingsTableHtml(sc, rep)}`;
}

function memberHoldingsTableHtml(sc, rep) {
  const who = escapeHtml(memberView.data?.display_name || `@${memberView.data?.username}`);
  const f = rep.prev ? (memberView.holdFilter || 'any') : 'any';
  const all = [...rep.rows, ...rep.gone];
  const list = f === 'up' ? all.filter(rep.isUp) : f === 'down' ? all.filter(rep.isDown) : f === 'new' ? all.filter(r => r.chg === 'new') : f === 'gone' ? rep.gone : rep.rows;
  const maxW = Math.max(1, ...rep.rows.map(h => h.w));
  const hasR = rep.rows.some(h => h.r != null), hasV = rep.rows.some(h => Number.isFinite(Number(h.v))), hasS = rep.rows.some(h => h.s);
  const tone = (v) => v >= 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400';
  const chgCell = (r) => r.chg == null ? '' : r.chg === 'new' ? '<span class="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-[11px] font-semibold">New</span>'
    : r.chg === 'gone' ? `<span class="px-1.5 py-0.5 rounded bg-rose-500/10 text-rose-700 dark:text-rose-300 text-[11px] font-semibold">${rep.scope === 'all' ? 'Sold out' : 'Left top 5'}</span>`
    : Math.abs(r.chg) < 0.05 ? '<span class="fx-muted">—</span>' : `<span class="font-mono ${tone(r.chg)}">${r.chg > 0 ? '▲' : '▼'} ${Math.abs(r.chg).toFixed(1)} pts</span>`;
  const row = (r) => `<tr class="border-t border-slate-100 dark:border-slate-800 ${r.chg === 'gone' ? 'opacity-70' : ''}">
      <td class="py-2.5 pr-3"><button type="button" data-member-sym="${escapeHtml(r.t)}" class="font-ticker font-semibold text-slate-800 dark:text-slate-100 hover:text-slate-900 dark:hover:text-white">${escapeHtml(r.t)}</button>${hasS && r.s ? `<div class="fx-muted text-[11px] truncate max-w-[11rem]">${escapeHtml(r.s)}</div>` : ''}</td>
      <td class="py-2.5 pr-3"><div class="flex items-center gap-2"><span class="font-mono w-12 text-slate-800 dark:text-slate-200">${r.chg === 'gone' ? '0%' : `${r.w}%`}</span><span class="hidden sm:block w-24 h-1.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden"><span class="block h-full rounded-full bg-slate-700 dark:bg-slate-300" style="width:${r.chg === 'gone' ? 0 : Math.max(2, r.w / maxW * 100).toFixed(1)}%"></span></span></div></td>
      ${rep.prev ? `<td class="py-2.5 pr-3">${chgCell(r)}</td><td class="py-2.5 pr-3 text-right font-mono fx-muted">${r.was == null ? '—' : `${r.was}%`}</td>` : ''}
      ${hasR ? `<td class="py-2.5 pr-3 text-right font-mono ${r.r == null ? 'fx-muted' : tone(r.r)}">${r.r == null ? '—' : escapeHtml(signPct(r.r))}</td>` : ''}
      ${hasV ? `<td class="py-2.5 text-right font-mono text-slate-700 dark:text-slate-300">${Number.isFinite(Number(r.v)) ? escapeHtml(fmtUSD(Number(r.v))) : ''}</td>` : ''}
    </tr>`;
  const filters = rep.prev ? `<div class="fx-seg" role="group" aria-label="Filter holdings" data-seg-key="member-hold-filter">${[['any', 'Any'], ['up', 'Increased'], ['down', 'Decreased'], ['new', 'New'], ['gone', rep.scope === 'all' ? 'Closed' : 'Left top 5']].map(([k, t]) => `<button type="button" data-member-hfilter="${k}" aria-pressed="${k === f}">${t}</button>`).join('')}</div>` : '';
  return `<div class="fx-card p-5 sm:p-6 text-xs space-y-4">
    <div class="flex flex-wrap items-end justify-between gap-3">
      <div><h2 class="text-base font-semibold text-slate-900 dark:text-white">${rep.scope === 'all' ? `${who}'s holdings` : `${who}'s top 5 holdings`}</h2><p class="fx-muted mt-0.5">Weights are percent of the portfolio. Share counts are never shown.</p></div>
      ${filters}
    </div>
    ${list.length ? `<div class="overflow-x-auto -mx-1 px-1"><table class="w-full min-w-[440px]">
      <thead><tr class="text-left fx-muted text-[11px]"><th scope="col" class="pb-2 font-medium">Stock</th><th scope="col" class="pb-2 font-medium">% of portfolio</th>${rep.prev ? `<th scope="col" class="pb-2 font-medium">Latest activity</th><th scope="col" class="pb-2 font-medium text-right">${escapeHtml(quarterLabel(rep.prev.period))}</th>` : ''}${hasR ? '<th scope="col" class="pb-2 font-medium text-right">Gain since bought</th>' : ''}${hasV ? '<th scope="col" class="pb-2 font-medium text-right">Value</th>' : ''}</tr></thead>
      <tbody>${list.map(row).join('')}</tbody></table></div>` : '<p class="fx-muted py-4 text-center">Nothing matches this filter.</p>'}
  </div>`;
}

// Largest moves since the previous report, as a diverging bar list; then any posted trades.
function memberChangesHtml(sc, rep, filings, prof, ownerView) {
  let top = '';
  if (rep.prev) {
    const moves = [...rep.rows.filter(r => r.chg === 'new').map(r => ({ ...r, d: r.w })), ...rep.rows.filter(r => typeof r.chg === 'number' && Math.abs(r.chg) >= 0.1).map(r => ({ ...r, d: r.chg })), ...rep.gone.map(r => ({ ...r, d: -r.was }))]
      .sort((a, b) => Math.abs(b.d) - Math.abs(a.d)).slice(0, 15);
    const max = Math.max(1, ...moves.map(m => Math.abs(m.d)));
    const label = (m) => m.chg === 'new' ? 'New' : m.chg === 'gone' ? (rep.scope === 'all' ? 'Sold out' : 'Left top 5') : m.d > 0 ? 'Added' : 'Trimmed';
    top = `<div class="fx-card p-5 sm:p-6 text-xs">
      <h2 class="text-base font-semibold text-slate-900 dark:text-white">Largest changes</h2>
      <p class="fx-muted mt-0.5">Change in weight from ${escapeHtml(quarterLabel(rep.prev.period))} to ${escapeHtml(quarterLabel(rep.pick.period))}, in percentage points.</p>
      ${moves.length ? `<ul class="mt-4 space-y-2">${moves.map(m => `<li class="grid items-center gap-2" style="grid-template-columns:4rem minmax(0,1fr) minmax(0,1fr) 6.5rem">
          <button type="button" data-member-sym="${escapeHtml(m.t)}" class="text-left font-ticker font-semibold text-slate-800 dark:text-slate-100 hover:text-slate-900 dark:hover:text-white">${escapeHtml(m.t)}</button>
          <span class="flex justify-end" style="height:12px">${m.d < 0 ? `<span class="block rounded-l" style="background:#f43f5e;opacity:.85;height:12px;width:${(Math.abs(m.d) / max * 100).toFixed(1)}%"></span>` : ''}</span>
          <span class="flex border-l border-slate-300 dark:border-slate-600" style="height:12px">${m.d > 0 ? `<span class="block rounded-r" style="background:#10b981;opacity:.85;height:12px;width:${(m.d / max * 100).toFixed(1)}%"></span>` : ''}</span>
          <span class="text-right font-mono ${m.d >= 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}">${m.d >= 0 ? '+' : '−'}${Math.abs(m.d).toFixed(1)}<span class="fx-muted font-sans text-[10px] ml-1">${label(m)}</span></span></li>`).join('')}</ul>`
        : '<p class="fx-muted mt-4">No changes of note between these reports.</p>'}
    </div>`;
  }
  return `${rep.prev ? memberAsOfHtml(sc, rep, filings) : ''}${top}${memberTradesHtml(prof, ownerView)}${memberActivityHtml(prof, ownerView) || (rep.prev ? '' : `<div class="fx-card p-6 text-xs text-center fx-muted">${escapeHtml(prof.display_name || `@${prof.username}`)} doesn't post trades. Changes between quarterly reports show here for members who report quarterly.</div>`)}`;
}


// A member's shared buys and sells, newest first and grouped by month, with a link that opens right here.
function memberTradesHtml(prof, ownerView) {
  const t = memberView.trades;
  const list = Array.isArray(t?.trades) ? t.trades.filter(x => x && x.t && /^\d{4}-\d{2}-\d{2}$/.test(x.d || '')) : [];
  if (!list.length) return ownerView && t ? `<div class="fx-card p-5 text-xs"><div class="text-sm font-semibold text-slate-900 dark:text-white">Trade history</div><p class="fx-muted mt-1">${tradeWait(t.delay_days, t.trade_delay_days) ? 'No trades to show yet. New ones show once the wait you picked is over.' : 'No trades to show yet for the period you picked.'} You can change both in Profile → What visitors see.</p></div>` : '';
  const who = escapeHtml(prof.display_name || `@${prof.username}`);
  const f = memberView.tradeFilter || 'all', wait = tradeWait(t.delay_days, t.trade_delay_days);
  const buys = list.filter(x => x.s !== 'sell').length, sells = list.length - buys;
  const shown = list.filter(x => f === 'all' || (f === 'buy' ? x.s !== 'sell' : x.s === 'sell'));
  const cap = memberView.tradeAll ? shown.length : Math.min(shown.length, 25);
  const counts = {}; list.forEach(x => { counts[x.t] = (counts[x.t] || 0) + 1; });
  const busiest = Object.entries(counts).sort((a, b) => b[1] - a[1])[0];
  const oldest = list.reduce((m, x) => x.d < m ? x.d : m, list[0].d);
  const span = t.window === 'all' ? 'all of their history' : t.window === 'start' ? `since they started sharing${t.started ? ` (${fmtShortDate(t.started)})` : ''}` : `the last ${t.window === '365' ? 'year' : `${t.window} days`}`;
  const what = (x) => {
    if (x.s === 'sell') return x.all ? 'Sold the whole position' : Number.isFinite(Number(x.chg)) ? `Trimmed ${Math.abs(Number(x.chg))}%` : 'Sold some';
    return x.new ? 'Opened a new position' : Number.isFinite(Number(x.chg)) ? `Added ${Number(x.chg)}%` : 'Bought more';
  };
  const row = (x) => {
    const sell = x.s === 'sell';
    return `<li class="flex items-center gap-3 py-2.5">
      <span class="w-12 shrink-0 font-mono fx-muted">${escapeHtml(new Date(`${x.d}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }))}</span>
      <span class="w-11 shrink-0 text-center px-1.5 py-0.5 rounded-md text-[11px] font-semibold ${sell ? 'bg-rose-500/10 text-rose-700 dark:text-rose-300' : 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'}">${sell ? 'Sell' : 'Buy'}</span>
      <button type="button" data-member-sym="${escapeHtml(x.t)}" class="w-14 shrink-0 text-left font-ticker font-semibold text-slate-900 dark:text-white hover:text-slate-900 dark:hover:text-white">${escapeHtml(x.t)}</button>
      <span class="min-w-0 flex-1 truncate text-slate-700 dark:text-slate-300">${what(x)}${x.new && !sell ? ' <span class="ml-1 px-1.5 py-px rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-[11px] font-semibold">New</span>' : ''}</span>
      ${x.rng ? `<span class="shrink-0 font-mono fx-muted text-[11px]">${escapeHtml(x.rng)}</span>` : ''}
    </li>`;
  };
  let month = '', body = '';
  shown.slice(0, cap).forEach(x => {
    const m = new Date(`${x.d}T12:00:00`).toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
    if (m !== month) { body += `${month ? '</ul>' : ''}<div class="mt-4 first:mt-0 text-[11px] font-semibold fx-muted">${m}</div><ul class="divide-y divide-slate-100 dark:divide-slate-800">`; month = m; }
    body += row(x);
  });
  if (month) body += '</ul>';
  const stat = (label, v, cls = 'text-slate-900 dark:text-white') => `<div class="px-3 py-2 rounded-xl bg-slate-50 dark:bg-folio-darkSurface border border-slate-100 dark:border-slate-800"><div class="text-[10px] fx-muted">${label}</div><div class="font-mono font-semibold ${cls}">${v}</div></div>`;
  return `<div class="fx-card p-5 sm:p-6 text-xs">
    <div class="flex flex-wrap items-start justify-between gap-3">
      <div><h2 class="text-base font-semibold text-slate-900 dark:text-white">Trade history</h2>
        <p class="fx-muted mt-0.5 max-w-xl">Every buy and sell ${who} shares, from ${escapeHtml(span)}${wait ? `, shown ${wait === 90 ? 'up to the last reported quarter' : `${escapeHtml(DELAY_WORDS[wait] || `${wait} days`)} after each one`}` : ''}. ${t.detail === 'range' ? 'Sizes are dollar ranges, like Congress reports.' : 'Sizes are percent of the position.'} Share counts and prices are never shown.</p></div>
      <button type="button" data-member-share-trades class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-semibold bg-slate-900 hover:bg-slate-700 dark:bg-white dark:hover:bg-slate-200 text-white dark:text-slate-900"><svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" d="M12 15V3m0 0L8 7m4-4 4 4M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7"/></svg>Share</button>
    </div>
    <div class="mt-4 grid grid-cols-2 sm:grid-cols-4 gap-2">
      ${stat('Trades', fmtCount(list.length))}${stat('Buys', fmtCount(buys), 'text-emerald-700 dark:text-emerald-400')}${stat('Sells', fmtCount(sells), 'text-rose-600 dark:text-rose-400')}${stat('Most traded', busiest ? `${escapeHtml(busiest[0])} <span class="fx-muted font-normal">×${busiest[1]}</span>` : '—')}
    </div>
    <div class="mt-4 flex flex-wrap items-center justify-between gap-2">
      <div class="fx-seg" role="group" aria-label="Show trades" data-seg-key="member-trade-filter">${[['all', 'All'], ['buy', 'Buys'], ['sell', 'Sells']].map(([k, l]) => `<button type="button" data-member-tfilter="${k}" aria-pressed="${k === f}">${l}</button>`).join('')}</div>
      <span class="fx-muted">Since ${escapeHtml(fmtShortDate(`${oldest}T12:00:00`))}</span>
    </div>
    <div class="mt-3">${body || '<p class="fx-muted py-4 text-center">No trades of this kind.</p>'}</div>
    ${shown.length > cap ? `<div class="mt-3 text-center"><button type="button" data-member-tmore class="fx-chip">Show all ${fmtCount(shown.length)}</button></div>` : ''}
    ${ownerView ? '<p class="mt-3 fx-muted">Only you see this: turning off “Share my trades” hides this list and your posts, it doesn’t delete them.</p>' : ''}
  </div>`;
}

// Shares a link that opens this member's trade history (the system share sheet on phones, else copied).
async function shareMemberTrades() {
  const name = memberView.data?.username; if (!name) return;
  const url = `${location.origin}${location.pathname}#/u/${encodeURIComponent(name)}/activity`;
  const title = `${memberView.data.display_name || `@${name}`}'s trades on Folio`;
  try {
    if (navigator.share && matchMedia('(pointer: coarse)').matches) return await navigator.share({ title, url });
    await navigator.clipboard.writeText(url);
    window.showToast('Link to the trade history copied.');
  } catch (err) { if (err?.name !== 'AbortError') window.showToast(url, 'success'); }
}

// Sector mix, with each sector's change since the previous report, and how concentrated it is.
function memberStructureHtml(sc, rep, filings) {
  const SEC = ['#1e7e4f', '#0ea5e9', '#a855f7', '#f59e0b', '#ef4444', '#14b8a6', '#94a3b8'];
  const sum = (list) => { const o = {}; list.forEach(h => { const k = h.s || 'Other'; o[k] = (o[k] || 0) + (Number(h.w) || 0); }); return o; };
  const now = sum(rep.rows), was = rep.prev ? sum(rep.prev.snapshot.holdings || []) : null;
  const wasTotal = was ? Object.values(was).reduce((t, v) => t + v, 0) || 1 : 1;
  const list = Object.entries(now).sort((a, b) => b[1] - a[1]);
  const total = list.reduce((t, [, w]) => t + w, 0) || 1;
  const top = list.slice(0, 6), rest = list.slice(6).reduce((t, [, w]) => t + w, 0);
  const segs = [...top, ...(rest > 0 ? [['Other sectors', rest]] : [])];
  const shown = rep.scope === 'top' ? ' Based on the top 5 holdings only.' : '';
  const w = (k) => k / total * 100;
  const conc = [[1, 'Largest holding'], [5, 'Top 5'], [10, 'Top 10']].filter(([n]) => rep.rows.length >= n && (n === 1 || rep.rows.length > n - 1))
    .map(([n, label]) => [label, rep.rows.slice(0, n).reduce((t, r) => t + r.w, 0)]);
  return `${memberAsOfHtml(sc, rep, filings)}
    <div class="grid grid-cols-1 lg:grid-cols-12 gap-4">
      <div class="fx-card p-5 sm:p-6 text-xs lg:col-span-8">
        <h2 class="text-base font-semibold text-slate-900 dark:text-white">Sectors</h2>
        <p class="fx-muted mt-0.5">Share of the holdings shown, by sector.${shown}</p>
        <div class="flex h-3 rounded-full overflow-hidden gap-[2px] mt-4">${segs.map(([k, v], i) => `<span title="${escapeHtml(k)} ${w(v).toFixed(0)}%" style="width:${w(v).toFixed(2)}%;background:${SEC[i % SEC.length]}"></span>`).join('')}</div>
        <table class="w-full mt-4"><thead><tr class="text-left fx-muted text-[11px]"><th scope="col" class="pb-2 font-medium">Sector</th><th scope="col" class="pb-2 font-medium text-right">Weight</th>${was ? `<th scope="col" class="pb-2 font-medium text-right">vs ${escapeHtml(quarterLabel(rep.prev.period))}</th>` : ''}</tr></thead>
          <tbody>${list.map(([k, v], i) => { const d = was ? w(v) - (was[k] || 0) / wasTotal * 100 : null; return `<tr class="border-t border-slate-100 dark:border-slate-800"><td class="py-2"><span class="inline-flex items-center gap-2"><span class="w-2.5 h-2.5 rounded-sm" style="background:${SEC[Math.min(i, 6) % SEC.length]}"></span><span class="text-slate-800 dark:text-slate-200">${escapeHtml(k)}</span></span></td><td class="py-2 text-right font-mono">${w(v).toFixed(1)}%</td>${was ? `<td class="py-2 text-right font-mono ${d == null || Math.abs(d) < 0.05 ? 'fx-muted' : d > 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}">${Math.abs(d) < 0.05 ? '—' : `${d > 0 ? '+' : '−'}${Math.abs(d).toFixed(1)} pts`}</td>` : ''}</tr>`; }).join('')}</tbody></table>
      </div>
      <div class="fx-card p-5 sm:p-6 text-xs lg:col-span-4 space-y-4">
        <div><h2 class="text-base font-semibold text-slate-900 dark:text-white">Concentration</h2><p class="fx-muted mt-0.5">How much rides on the biggest positions.</p></div>
        ${conc.map(([label, v]) => `<div><div class="flex justify-between"><span class="text-slate-700 dark:text-slate-300">${label}</span><span class="font-mono font-semibold text-slate-900 dark:text-white">${v.toFixed(1)}%</span></div><div class="mt-1 h-1.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden"><span class="block h-full rounded-full bg-slate-700 dark:bg-slate-300" style="width:${Math.min(100, v).toFixed(1)}%"></span></div></div>`).join('')}
        <div class="pt-3 border-t border-slate-100 dark:border-slate-800 flex justify-between"><span class="text-slate-700 dark:text-slate-300">Positions</span><span class="font-mono font-semibold text-slate-900 dark:text-white">${fmtCount(rep.snap.positions || rep.rows.length)}</span></div>
      </div>
    </div>`;
}

// The holdings map, drawn after the page renders (same look as the owner's Overview map).
function drawMemberMap(rep) {
  const box = document.getElementById('member-map');
  if (!box || !window.d3) return;
  box.innerHTML = '';
  const rows = rep.rows.filter(r => r.w > 0);
  if (!rows.length) { box.innerHTML = '<div class="absolute inset-0 flex items-center justify-center text-xs fx-muted">No holdings in this report.</div>'; return; }
  const width = box.clientWidth || 700, height = box.clientHeight || 360;
  const root = d3.hierarchy({ children: rows }).sum(d => d.w || 0).sort((a, b) => b.value - a.value);
  d3.treemap().tile(d3.treemapSquarify.ratio(1.4)).size([width, height]).paddingInner(3).round(true)(root);
  const svg = d3.select(box).append('svg').attr('width', width).attr('height', height).attr('class', 'absolute inset-0 block');
  const tip = d3.select(box).append('div').attr('class', 'folio-chart-tip').style('opacity', 0);
  const chgText = (r) => r.chg === 'new' ? 'New' : typeof r.chg === 'number' && Math.abs(r.chg) >= 0.1 ? `${r.chg > 0 ? '▲' : '▼'}${Math.abs(r.chg).toFixed(1)}` : r.r != null ? signPct(r.r) : '';
  const leaf = svg.selectAll('g').data(root.leaves()).enter().append('g')
    .attr('transform', d => `translate(${d.x0},${d.y0})`).attr('class', 'cursor-pointer').attr('tabindex', 0).attr('role', 'button')
    .attr('aria-label', d => `${d.data.t}, ${d.data.w}% of portfolio${d.data.r != null ? `, ${signPct(d.data.r)}` : ''}`)
    .on('click', (_, d) => window.openStock(d.data.t))
    .on('keydown', (e, d) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); window.openStock(d.data.t); } })
    .on('mousemove', (event, d) => {
      const r = d.data, [mx, my] = d3.pointer(event, box);
      tip.style('opacity', 1).style('left', `${Math.min(mx + 14, width - 210)}px`).style('top', `${Math.min(my + 14, height - 70)}px`)
        .html(`<div class="font-bold">${escapeHtml(r.t)}${r.s ? ` <span class="font-normal text-slate-300">${escapeHtml(r.s)}</span>` : ''}</div><div class="font-mono mt-0.5">${r.w}% of portfolio${r.r != null ? ` · ${escapeHtml(signPct(r.r))}` : ''}</div>${r.chg === 'new' ? '<div class="text-emerald-300">New this report</div>' : typeof r.chg === 'number' && Math.abs(r.chg) >= 0.1 ? `<div>${r.chg > 0 ? 'Added' : 'Trimmed'} ${Math.abs(r.chg).toFixed(1)} pts</div>` : ''}`);
    })
    .on('mouseleave', () => tip.style('opacity', 0));
  leaf.append('rect').attr('width', d => Math.max(0, d.x1 - d.x0)).attr('height', d => Math.max(0, d.y1 - d.y0)).attr('rx', 3)
    .attr('fill', d => d.data.r == null ? '#64748b' : returnTileColor(d.data.r / 100)).attr('class', 'transition-[filter] duration-150 hover:brightness-110');
  leaf.each(function (d) {
    const w = d.x1 - d.x0, h = d.y1 - d.y0;
    if (w < 30 || h < 20) return;
    const g = d3.select(this);
    const big = Math.max(10, Math.min(24, w / 4.2, h / 3)), small = Math.max(9, Math.min(13, big * 0.58));
    const two = h >= big + small + 10 && w >= 54;
    const cy = h / 2 - (two ? small * 0.7 : 0);
    g.append('text').attr('x', w / 2).attr('y', cy).attr('dy', '0.35em').attr('text-anchor', 'middle').attr('fill', '#fff').attr('font-weight', 700).attr('font-size', `${big}px`).attr('pointer-events', 'none').text(d.data.t);
    if (!two) return;
    const line = g.append('text').attr('x', w / 2).attr('y', cy + big * 0.62 + small * 0.9).attr('dy', '0.35em').attr('text-anchor', 'middle').attr('font-size', `${small}px`).attr('pointer-events', 'none');
    line.append('tspan').attr('fill', 'rgba(255,255,255,.92)').text(`${d.data.w}%  `);
    const c = chgText(d.data);
    if (c) line.append('tspan').attr('fill', d.data.chg === 'new' || (typeof d.data.chg === 'number' ? d.data.chg > 0 : (d.data.r || 0) >= 0) ? '#bbf7d0' : '#fecaca').attr('font-weight', 600).text(c);
  });
}

// For the owner only: why visitors see little or nothing, and the one step that fixes it.
function memberOwnerNote(sc, rep) {
  const row = showcase.row;
  const btn = (label, attr = 'data-page="profile"') => `<button type="button" ${attr} class="px-3 py-1.5 rounded-lg font-semibold bg-slate-900 hover:bg-slate-700 dark:bg-white dark:hover:bg-slate-200 text-white dark:text-slate-900 whitespace-nowrap">${label}</button>`;
  let msg = '', action = btn('Choose what visitors see');
  if (showcase.unavailable) return '';
  if (!row) msg = "You haven't chosen what visitors see yet, so they only get your name, bio and badges.";
  else if (!row.enabled) msg = 'Sharing is off, so visitors only get your name, bio and badges.';
  else if (Number(row.delay_days) === 90 && !(rep?.rows.length)) {
    const n = showcaseNextReport();
    msg = `You report quarterly. Your ${escapeHtml(quarterLabel(showcaseReportDate()))} report (holdings as of ${escapeHtml(fmtShortDate(`${showcaseReportDate()}T12:00:00`))}) has no holdings, usually because your buys in Folio are dated after that day. ${escapeHtml(quarterLabel(n.end))} goes public on ${escapeHtml(fmtShortDate(`${n.at}T12:00:00`))}. Pick a shorter delay to show something sooner.`;
    action = btn('Change the delay');
  } else if (!sc) msg = "Your first update hasn't gone public yet because of the delay you picked.";
  else if (row.holdings === 'none' && sc.show?.performance === false) msg = 'Visitors see no holdings or returns because both are turned off.';
  else return '';
  return `<div class="fx-card p-4 text-xs flex flex-wrap items-center justify-between gap-3 ring-1 ring-amber-500/40 bg-amber-500/5"><p class="text-amber-900 dark:text-amber-200 max-w-2xl"><span class="font-semibold">Only you see this.</span> ${msg}</p>${action}</div>`;
}

// Every shared range at once: the member, the benchmark, and the difference.
function memberReturnsHtml(sc) {
  const rows = [...SHOW_RANGES, ['3Y', '3Y a year']].filter(([k]) => sc.returns?.[k]);
  if (!rows.length) return '';
  const tone = (v) => v >= 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400';
  return `<div class="fx-card p-5 sm:p-6 text-xs">
    <h2 class="text-base font-semibold text-slate-900 dark:text-white">Returns by period</h2>
    <p class="fx-muted mt-0.5">${sc.delay_days === 90 && sc.asOf ? `Through ${escapeHtml(fmtShortDate(`${sc.asOf}T12:00:00`))}, the end of the last reported quarter.` : 'Time-weighted, so deposits and withdrawals don’t count as gains.'}</p>
    <table class="w-full mt-3"><thead><tr class="text-left fx-muted text-[11px]"><th scope="col" class="pb-2 font-medium">Period</th><th scope="col" class="pb-2 font-medium text-right">Portfolio</th>${sc.bench ? `<th scope="col" class="pb-2 font-medium text-right">${escapeHtml(sc.bench)}</th><th scope="col" class="pb-2 font-medium text-right">Difference</th>` : ''}</tr></thead>
      <tbody>${rows.map(([k, label]) => { const r = sc.returns[k], d = r.b == null ? null : r.p - r.b; return `<tr class="border-t border-slate-100 dark:border-slate-800"><td class="py-2 text-slate-700 dark:text-slate-300">${escapeHtml(label)}</td><td class="py-2 text-right font-mono font-semibold ${tone(r.p)}">${escapeHtml(signPct(r.p))}</td>${sc.bench ? `<td class="py-2 text-right font-mono fx-muted">${r.b == null ? '—' : escapeHtml(signPct(r.b))}</td><td class="py-2 text-right font-mono ${d == null ? 'fx-muted' : tone(d)}">${d == null ? '—' : `${d >= 0 ? '+' : '−'}${Math.abs(d).toFixed(1)} pts`}</td>` : ''}</tr>`; }).join('')}</tbody></table>
  </div>`;
}

function drawMemberChart() {
  const el = document.getElementById('member-chart');
  const sc = memberView.showcase;
  if (!el || !sc) return;
  const pts = showcaseRange(sc.series, memberView.range);
  if (pts.length < 2) { el.innerHTML = '<div class="h-full flex items-center justify-center text-xs fx-muted">Not enough history for this range yet.</div>'; return; }
  el.innerHTML = '';
  const width = el.clientWidth || 640, height = el.clientHeight || 256, mg = { top: 10, right: 8, bottom: 24, left: 44 };
  const w = width - mg.left - mg.right, h = height - mg.top - mg.bottom;
  const dark = document.documentElement.classList.contains('dark');
  const port = dark ? '#34d399' : '#1e7e4f', grid = dark ? '#1e293b' : '#e2e8f0', text = dark ? '#94a3b8' : '#64748b';
  const hasB = pts.every(p => p.b != null);
  const vals = pts.flatMap(p => hasB ? [p.p, p.b] : [p.p]).concat(0);
  const x = d3.scaleTime().domain(d3.extent(pts, p => p.date)).range([0, w]);
  const pad = Math.max(1, (d3.max(vals) - d3.min(vals)) * 0.12);
  const y = d3.scaleLinear().domain([d3.min(vals) - pad, d3.max(vals) + pad]).nice().range([h, 0]);
  const svg = d3.select(el).append('svg').attr('width', width).attr('height', height).attr('role', 'img').attr('aria-label', `Portfolio return over the ${SHOW_RANGE_WORDS[memberView.range]}`);
  const grad = svg.append('defs').append('linearGradient').attr('id', 'member-area').attr('x1', 0).attr('x2', 0).attr('y1', 0).attr('y2', 1);
  grad.append('stop').attr('offset', '0%').attr('stop-color', port).attr('stop-opacity', dark ? .25 : .15);
  grad.append('stop').attr('offset', '100%').attr('stop-color', port).attr('stop-opacity', 0);
  const g = svg.append('g').attr('transform', `translate(${mg.left},${mg.top})`);
  g.append('g').call(d3.axisLeft(y).ticks(4).tickSize(-w).tickFormat(d => `${d}%`))
    .call(s => s.select('.domain').remove()).call(s => s.selectAll('line').attr('stroke', grid))
    .call(s => s.selectAll('text').attr('fill', text).attr('font-size', '11px'));
  g.append('g').attr('transform', `translate(0,${h})`).call(d3.axisBottom(x).ticks(5).tickSizeOuter(0))
    .call(s => s.select('.domain').attr('stroke', grid)).call(s => s.selectAll('line').remove())
    .call(s => s.selectAll('text').attr('fill', text).attr('font-size', '11px'));
  g.append('line').attr('x1', 0).attr('x2', w).attr('y1', y(0)).attr('y2', y(0)).attr('stroke', dark ? '#475569' : '#94a3b8');
  g.append('path').datum(pts).attr('fill', 'url(#member-area)').attr('d', d3.area().x(p => x(p.date)).y0(y(0)).y1(p => y(p.p)).curve(d3.curveMonotoneX));
  if (hasB) g.append('path').datum(pts).attr('fill', 'none').attr('stroke', dark ? '#64748b' : '#94a3b8').attr('stroke-width', 1.4).attr('stroke-dasharray', '4,3').attr('d', d3.line().x(p => x(p.date)).y(p => y(p.b)).curve(d3.curveMonotoneX));
  g.append('path').datum(pts).attr('fill', 'none').attr('stroke', port).attr('stroke-width', 2).attr('d', d3.line().x(p => x(p.date)).y(p => y(p.p)).curve(d3.curveMonotoneX));
  attachD3Crosshair({
    container: el, g, width: w, height: h, xScale: x, data: pts, getX: p => p.date,
    renderTipHtml: (p) => `<div class="text-slate-400 font-mono">${p.date.toISOString().slice(0, 10)}</div><div class="font-mono text-emerald-400">Portfolio ${escapeHtml(signPct(p.p, 2))}</div>${hasB ? `<div class="font-mono text-slate-300">${escapeHtml(sc.bench || 'Benchmark')} ${escapeHtml(signPct(p.b, 2))}</div>` : ''}`
  });
}
