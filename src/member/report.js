// ---- Member page sections: Overview, Holdings (with quarterly filings), Performance ----
// ---- Member report (HedgeFollow-style): what visitors see on a profile ----
// The holdings being shown (a quarterly filing or the live showcase), the filing before it, and what changed.
function memberReport(sc, filings) {
  const pick = filings.length ? (filings.find(f => f.period === memberView.filing) || filings[0]) : null;
  const prev = pick ? filings[filings.indexOf(pick) + 1] || null : null;
  const snap = pick ? pick.snapshot : sc;
  const scope = sc.show?.holdings === 'all' ? 'all' : 'top';
  const hold = (snap.holdings || []).map(h => ({ ...h, w: Number(h.w) || 0, r: h.r != null && Number.isFinite(Number(h.r)) ? Number(h.r) : null })).sort((a, b) => b.w - a.w);
  const before = new Map((prev?.snapshot?.holdings || []).map(h => [String(h.t), Number(h.w) || 0]));
  const rows = hold.map(h => { const was = before.get(String(h.t)); return { ...h, was: was ?? null, chg: !prev ? null : was == null ? 'new' : Math.round((h.w - was) * 10) / 10 }; });
  const gone = prev ? [...before.entries()].filter(([t]) => !hold.some(h => String(h.t) === t)).map(([t, w]) => ({ t, w: 0, was: w, r: null, chg: 'gone' })) : [];
  // Weights say which holdings are a bigger or smaller part of the portfolio, never whether someone bought or sold: a price alone can do that.
  const isUp = (r) => typeof r.chg === 'number' && r.chg >= 0.5, isDown = (r) => typeof r.chg === 'number' && r.chg <= -0.5;
  const groups = prev ? {
    new: rows.filter(r => r.chg === 'new').sort((a, b) => b.w - a.w),
    up: rows.filter(isUp).sort((a, b) => b.chg - a.chg),
    down: rows.filter(isDown).sort((a, b) => a.chg - b.chg),
    gone: gone.sort((a, b) => b.was - a.was)
  } : null;
  return { pick, prev, snap, scope, rows, gone, groups, isUp, isDown };
}

// "In plain English" for profiles: a description of the areas a member has done best in, using only the
// holdings and returns visitors can already see (return since bought, weight, sector).
const STRENGTH_THEMES = {
  chips: { area: 'chip stocks', tickers: 'NVDA AMD AVGO TSM ASML QCOM MU INTC TXN AMAT LRCX KLAC MRVL ARM SMCI ADI NXPI ON MCHP MPWR' },
  banks: { area: 'banks', tickers: 'JPM BAC WFC C GS MS USB PNC TFC SCHW COF BK STT FITB MTB HBAN RF KEY CFG NU HSBC RY TD' },
  insurance: { area: 'insurers', tickers: 'PGR ALL TRV CB AIG MET PRU AFL MKL HIG ACGL CINF WRB L ERIE AJG MMC AON BRO BRK.B BRK-B BRK.A' },
  payments: { area: 'payments', tickers: 'V MA PYPL AXP FI FIS GPN XYZ SQ SOFI AFRM TOST' },
  tech: { area: 'tech', sectors: ['Technology'] },
  cyclical: { area: 'cyclicals', sectors: ['Industrials', 'Basic Materials', 'Energy', 'Consumer Cyclical'] },
  health: { area: 'healthcare', sectors: ['Healthcare'] },
  media: { area: 'media and telecom', sectors: ['Communication Services'] },
  property: { area: 'real estate', sectors: ['Real Estate'] },
  staples: { area: 'consumer staples', sectors: ['Consumer Defensive'] },
  utilities: { area: 'utilities', sectors: ['Utilities'] },
  finance: { area: 'financials', sectors: ['Financial', 'Financial Services'] },
  funds: { area: 'funds and ETFs', sectors: ['Funds / ETFs', 'ETF'] }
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
  const rows = sc.holdings.filter(h => h && h.t && h.r != null && Number.isFinite(Number(h.r)) && Number(h.w) > 0);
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
function memberStrengthsHtml(sc) {
  const found = memberStrengths(sc);
  const rows = (sc?.holdings || []).filter(h => h.r != null && Number.isFinite(Number(h.r)));
  const star = [...rows].sort((a, b) => Number(b.r) - Number(a.r))[0];
  if (!found.length && !(star && Number(star.r) >= 50 && sc?.show?.performance !== false)) return '';
  const top = found[0];
  const note = top
    ? `Holdings in ${escapeHtml(top.area)} account for ${pctTxt(top.W)} of this portfolio. Their weighted gain since purchase is ${signPct(top.avg)}.`
    : `${escapeHtml(star.t)} is up ${signPct(Number(star.r))} since purchase.`;
  const seen = pageSeenBy(sc);   // it needs both parts, so it's for followers when either is
  return `<div class="fx-card p-5">${audHead('What stands out', [seen.performance, seen.holdings].includes('followers') ? 'followers' : 'everyone')}<p class="mt-2 text-sm">${note}</p>
    <p class="mt-2 text-xs fx-muted">Based on visible holdings only. Purchase dates can differ and sold positions may be missing. This doesn’t measure investing skill.</p></div>`;
}

// The numbers right under the name: the member's own returns and biggest holdings. How they compare with an index is
// on the Performance tab, so nothing here competes with them.
function memberHeadlineHtml(sc, rep) {
  const tone = (v) => v >= 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400';
  const cells = [], perYear = '<span class="mh-unit">/yr</span>';
  const tile = (label, v, sub, unit = '', tip = '') => cells.push(`<div class="mh-tile"${tip ? ` title="${escapeHtml(tip)}"` : ''}><div class="mh-label">${label}</div><div class="mh-value ${tone(v)}">${escapeHtml(signPct(v))}${unit}</div><div class="mh-sub">${sub}</div></div>`);
  if (sc.show?.performance !== false && sc.returns) {
    const r = sc.returns, span = showcaseSpan(sc.series), since = span && monthLabel(span.from);
    const fullYear = r['1Y'] && (!span || span.years >= FULL_YEAR);
    if (fullYear) tile('1-year return', r['1Y'].p, 'Past 12 months');
    else if (r.ALL && span) tile('Total return', r.ALL.p, `Since ${since}`);
    // Only past a year: a yearly rate from a few months would be a guess. At exactly a year it repeats the first number.
    const yearly = r.ALL?.p > -100 && span?.years >= 1.08 ? ((1 + r.ALL.p / 100) ** (1 / span.years) - 1) * 100 : null;
    if (yearly != null) tile('Annualized<span class="hidden sm:inline"> return</span>', yearly, `Since ${since}`, perYear, `The steady yearly return that would turn into ${signPct(r.ALL.p)} from ${since} to now (CAGR).`);
    if (r['3Y'] && (yearly == null || span.years >= 3.1)) tile('3-year CAGR', r['3Y'].p, 'Past 3 years', perYear, 'Compound annual growth rate: the steady yearly return that would give the same result over three years.');
    if (r.YTD && cells.length < 2 && (!span || span.from < `${span.to.slice(0, 4)}-01-01`)) tile('This year', r.YTD.p, 'Since January 1');
  }
  const top = rep.rows.slice(0, 3), seen = pageSeenBy(sc), only = (who) => who === 'followers' ? audTag(who) : '';   // the numbers up here only say so when they aren't for everyone
  if (!cells.length && !top.length) return '';
  return `<div class="mh ${cells.length ? '' : 'mh-solo'}">${cells.length ? `<div>${only(seen.performance)}<div class="mh-tiles" style="--n:${cells.length}">${cells.join('')}</div></div>` : ''}${top.length ? `<div class="mh-top">${only(seen.holdings)}<div class="mh-label">Top holdings</div><div class="mh-chips">${top.map(r => `<button type="button" data-member-sym="${escapeHtml(r.t)}" title="See ${escapeHtml(r.t)}"><span class="font-ticker">${escapeHtml(r.t)}</span><span>${r.w}%</span></button>`).join('')}</div></div>` : ''}</div>`;
}

// What someone keeps for the people who follow them: one card, one way in. It names the parts, never what's in them.
function memberLockedHtml(seen, who) {
  const a = postsAsSeen(memberView.activity, memberView.asVisitor), n = a?.audience === 'followers' ? Number(a.locked) || 0 : 0, signedIn = accountPlan.user && !memberView.asVisitor;
  const list = [seen.performance === 'followers' ? ['trend', 'Returns and risk scorecard'] : '', seen.holdings === 'followers' ? ['grid', 'Holdings'] : '', n ? ['mix', `${fmtCount(n)} trade${n === 1 ? '' : 's'}`] : '', seen.amounts === 'followers' ? ['coin', 'Portfolio size'] : ''].filter(Boolean);
  // Someone who approves their followers gets a request, and whoever sent one waits here.
  const f = memberView.follow, them = list.length > 1 ? 'them' : 'it', asked = signedIn && f?.asked, hint = asked ? 'You’ll hear if they say yes' : !signedIn ? 'With a free account' : f?.approve ? 'They say yes or no' : '';
  return !list.length ? '' : `<section class="mb-key" aria-label="For followers only"><div class="min-w-0"><span class="aud aud-followers">${lineIcon('key')}Followers only</span>
      <h2>${escapeHtml(who)} keeps ${list.length > 1 ? 'these' : 'this'} for followers</h2><ul>${list.map(([icon, t]) => `<li>${lineIcon(icon)}${t}</li>`).join('')}</ul></div>
    <div class="mb-key-go"><button type="button" data-member-follow="${asked ? 'off' : 'on'}"${asked ? ' title="Press to take it back"' : ''}>${asked ? 'Requested' : `${f?.approve ? 'Ask' : 'Follow'} to see ${them}`}</button>${hint ? `<small>${hint}</small>` : ''}</div></section>`;
}
// What they share with nobody, in one line at the end.
function memberPrivateHtml(seen) {
  const list = [['performance', 'returns'], ['holdings', 'holdings'], ['trades', 'trades'], ['amounts', 'dollar amounts']].filter(([k]) => seen[k] === 'nobody').map(([, t]) => t);
  return !list.length ? '' : `<p class="mb-private">${audTag('nobody')}<span>${andMore(list, 4).replace(/^./, (c) => c.toUpperCase())}</span></p>`;
}

const MEMBER_TAB_OF = { changes: 'holdings', activity: 'holdings', structure: 'style' }; // older names, still used by links
function memberTabsHtml(sc, rep) {
  const n = rep.rows.length;
  const perf = sc.show?.performance !== false && sc.returns;
  const a = postsAsSeen(memberView.activity, memberView.asVisitor), posts = a?.posting && ((a.posts || []).length || memberTradeList().length || (a.locked && a.audience !== 'followers') || a.hidden);
  const tabs = [
    ...(n || posts ? [['holdings', n ? posts || rep.prev ? 'Holdings & trades' : 'Holdings' : 'Trades']] : []),
    ...(perf ? [['performance', 'Performance']] : []),
    ...(n ? [['style', 'Style']] : [])
  ];
  memberView.tab = MEMBER_TAB_OF[memberView.tab] || memberView.tab;
  if (!tabs.some(([k]) => k === memberView.tab)) memberView.tab = tabs[0]?.[0] || 'performance';
  memberView.hasTabs = tabs.length > 1;
  if (!memberView.hasTabs) return '';
  const icon = { holdings: '<path d="M3 3h8v8H3zM13 3h8v5h-8zM13 10h8v11h-8zM3 13h8v8H3z"/>', style: '<path d="M12 3a9 9 0 1 0 9 9h-9z"/><path d="M14 3.2A9 9 0 0 1 20.8 10H14z"/>', performance: '<path d="M3 17l6-6 4 4 8-8M15 7h6v6"/>' };
  return `<div class="fx-seg fx-seg-lg fx-seg-fill" role="group" aria-label="Profile sections" data-seg-key="member-tabs">${tabs.map(([k, label]) => `<button type="button" data-member-tab="${k}" aria-pressed="${k === memberView.tab}" class="inline-flex items-center justify-center gap-1.5 whitespace-nowrap"><svg class="hidden sm:block w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true">${icon[k]}</svg>${label}</button>`).join('')}</div>`;
}

// Quarter picker and the "as of" line shared by the holdings tabs.
function memberAsOfHtml(sc, rep, filings) {
  const asOf = rep.snap.asOf ? fmtShortDate(`${rep.snap.asOf}T12:00:00`) : sc.updated_at ? fmtShortDate(sc.updated_at) : '';
  const size = Number.isFinite(Number(rep.snap.value)) && rep.snap.value != null ? fmtUSD(Number(rep.snap.value)) : typeof rep.snap.size === 'string' ? rep.snap.size : '';
  const total = rep.snap.positions || rep.rows.length;
  const facts = [`${fmtCount(total)} holding${total === 1 ? '' : 's'}`, size ? escapeHtml(size) : ''].filter(Boolean).join(' · ');
  const line = rep.pick
    ? `${escapeHtml(quarterLabel(rep.pick.period))} report · holdings as of ${escapeHtml(asOf)}${rep.pick.amended_at ? ' · <span class="text-amber-700 dark:text-amber-300 font-semibold">Amended</span>' : ''}`
    : `${sc.delay_days ? `As of ${escapeHtml(asOf)}` : 'Live'}${rep.scope === 'top' ? ' · top 5 only' : ''}`;
  return `<div class="flex flex-wrap items-center justify-between gap-2 text-xs">
    <p class="fx-muted"><span class="font-semibold text-slate-900 dark:text-white">${facts}</span> · ${line}</p>
    <div class="flex flex-wrap items-center gap-2">${rep.pick ? credVoteBtn(memberView.data?.username, `f:${rep.pick.period}`, 'Upvote report') : ''}${filings.length > 1 ? `<div class="fx-seg" role="group" aria-label="Report" data-seg-key="member-filing">${filings.slice(0, 8).map(f => `<button type="button" data-member-filing="${f.period}" aria-pressed="${f === rep.pick}">${escapeHtml(quarterLabel(f.period))}</button>`).join('')}</div>` : ''}</div>
  </div>`;
}

// Holdings map + newest changes + full table: the first thing a visitor sees.
function memberTopHoldingsHtml(sc, rep, filings) {
  const chip = (cls) => (r) => `<button type="button" data-member-sym="${escapeHtml(r.t)}" class="px-1.5 py-0.5 rounded font-ticker text-[11px] font-semibold ${cls}">${escapeHtml(r.t)}</button>`;
  const group = (title, list, cls) => `<div class="py-3 first:pt-0 last:pb-0"><div class="flex items-baseline justify-between"><span class="text-sm font-semibold text-slate-900 dark:text-white">${title}</span><span class="font-mono fx-muted">${list.length}</span></div>${list.length ? `<div class="mt-2 flex flex-wrap gap-1.5">${list.slice(0, 10).map(chip(cls)).join('')}</div>` : ''}</div>`;
  const g = rep.groups;
  const green = 'bg-emerald-500/10 text-emerald-800 dark:text-emerald-300', red = 'bg-rose-500/10 text-rose-700 dark:text-rose-300';
  const aside = g
    ? `<div class="divide-y divide-slate-100 dark:divide-slate-800">${group(rep.scope === 'all' ? 'New in report' : 'Joined top 5', g.new, green)}${group('Bigger share', g.up, green)}${group('Smaller share', g.down, red)}${group(rep.scope === 'all' ? 'No longer listed' : 'Left the top 5', g.gone, red)}</div><p class="mt-3 text-[11px] fx-muted">Since the ${escapeHtml(quarterLabel(rep.prev.period))} report, as a share of the portfolio. That changes with trades and with prices.</p>`
    : memberLatestHtml(rep);
  return `${memberAsOfHtml(sc, rep, filings)}
    <div class="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
      <div class="fx-card p-3 sm:p-4 lg:col-span-8 min-w-0 flex flex-col">
        <div class="flex flex-wrap items-baseline justify-between gap-2 px-1 pb-3">${audHead('Top holdings', pageSeenBy(sc).holdings)}<p class="text-[11px] fx-muted">Tile size = share of portfolio · color = gain or loss since bought</p></div>
        <div id="member-map" role="group" aria-label="Holdings map" class="relative w-full flex-1 min-h-[240px] sm:min-h-[320px] rounded-xl overflow-hidden"></div>
      </div>
      <aside class="fx-card p-4 sm:p-5 lg:col-span-4 min-w-0 text-xs">${aside}</aside>
    </div>
    ${memberHoldingsTableHtml(sc, rep)}`;
}
// Beside the map: the newest trades, or how concentrated the portfolio is when trades aren't shared.
const memberTradeList = () => (Array.isArray(memberView.trades?.trades) && !(memberView.asVisitor && (memberView.activity?.audience || 'everyone') !== 'everyone') ? memberView.trades.trades : []).filter(x => x && x.t && /^\d{4}-\d{2}-\d{2}$/.test(x.d || ''));
const tradeWords = (x) => {
  const n = Number(x.chg), size = x.chg != null && Number.isFinite(n) && n !== 0 ? `${Math.abs(n)}%` : '';
  return x.s === 'sell' ? (x.all ? 'Sold all' : size ? `Trimmed ${size}` : 'Sold some') : x.new ? 'New position' : size ? `Added ${size}` : 'Bought more';
};
const dayText = (d) => escapeHtml(new Date(`${d}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }));
function memberLatestHtml(rep) {
  const list = memberTradeList(), title = (t) => `<h3 class="sec-title">${t}</h3>`;
  if (list.length) return `<div class="aud-head">${title('Latest trades')}${audTag(pageSeenBy(memberShown()).trades)}</div><ul class="mt-2 divide-y divide-slate-100 dark:divide-slate-800">${list.slice(0, 6).map(x => `<li class="flex items-center gap-2 py-2"><span class="w-2 h-2 rounded-full shrink-0 ${x.s === 'sell' ? 'bg-rose-500' : 'bg-emerald-500'}" aria-hidden="true"></span><button type="button" data-member-sym="${escapeHtml(x.t)}" class="font-ticker font-semibold text-slate-900 dark:text-white">${escapeHtml(x.t)}</button><span class="min-w-0 flex-1 truncate text-slate-700 dark:text-slate-300">${tradeWords(x)}</span><span class="fx-muted whitespace-nowrap">${dayText(x.d)}</span></li>`).join('')}</ul>${list.length > 6 ? `<button type="button" data-member-jump="member-trades" class="mt-3 fx-chip">See all ${fmtCount(list.length)} trades</button>` : ''}`;
  const conc = [[1, 'Largest holding'], [3, 'Top 3'], [5, 'Top 5'], [10, 'Top 10']].filter(([n]) => rep.rows.length >= n).map(([n, l]) => [l, rep.rows.slice(0, n).reduce((t, r) => t + r.w, 0)]);
  return `<div class="aud-head">${title('How concentrated it is')}${audTag(pageSeenBy(memberShown()).holdings)}</div><div class="mt-3 space-y-3">${conc.map(([l, v]) => `<div><div class="flex justify-between"><span class="text-slate-700 dark:text-slate-300">${l}</span><span class="font-mono font-semibold text-slate-900 dark:text-white">${v.toFixed(1)}%</span></div><div class="mt-1 h-1.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden"><span class="block h-full rounded-full bg-emerald-600 dark:bg-emerald-400" style="width:${Math.min(100, v).toFixed(1)}%"></span></div></div>`).join('')}</div>`;
}

function memberHoldingsTableHtml(sc, rep) {
  const who = escapeHtml(memberView.data?.display_name || `@${memberView.data?.username}`);
  const f = rep.prev ? (memberView.holdFilter || 'any') : 'any';
  const all = [...rep.rows, ...rep.gone];
  const list = f === 'up' ? all.filter(rep.isUp) : f === 'down' ? all.filter(rep.isDown) : f === 'new' ? all.filter(r => r.chg === 'new') : f === 'gone' ? rep.gone : rep.rows;
  const maxW = Math.max(1, ...rep.rows.map(h => h.w));
  const hasR = rep.rows.some(h => h.r != null), hasV = rep.rows.some(h => Number.isFinite(Number(h.v))), hasS = rep.rows.some(h => h.s);
  const last = new Map(); if (!rep.prev) memberTradeList().forEach(x => { if (!last.has(x.t)) last.set(x.t, x); }); // newest first, so the first one wins
  const hasT = rep.rows.some(h => last.has(h.t));
  const lastCell = (r) => { const x = last.get(r.t); return x ? `<span class="${x.s === 'sell' ? 'text-rose-600 dark:text-rose-400' : 'text-emerald-700 dark:text-emerald-400'} font-medium">${tradeWords(x)}</span><span class="block fx-muted text-[11px]">${dayText(x.d)}</span>` : '<span class="fx-muted">—</span>'; };
  const tone = (v) => v >= 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400';
  const chgCell = (r) => r.chg == null ? '' : r.chg === 'new' ? '<span class="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-[11px] font-semibold">New</span>'
    : r.chg === 'gone' ? `<span class="px-1.5 py-0.5 rounded bg-rose-500/10 text-rose-700 dark:text-rose-300 text-[11px] font-semibold">${rep.scope === 'all' ? 'No longer listed' : 'Left top 5'}</span>`
    : Math.abs(r.chg) < 0.05 ? '<span class="fx-muted">—</span>' : `<span class="font-mono ${tone(r.chg)}">${tri(r.chg > 0)} ${Math.abs(r.chg).toFixed(1)} pts</span>`;
  const row = (r) => `<tr class="border-t border-slate-100 dark:border-slate-800 ${r.chg === 'gone' ? 'opacity-70' : ''}">
      <td class="pl-a py-2.5 pr-3"><button type="button" data-member-sym="${escapeHtml(r.t)}" class="font-ticker font-semibold text-slate-800 dark:text-slate-100 hover:text-slate-900 dark:hover:text-white">${escapeHtml(r.t)}</button>${hasS && r.s ? `<div class="fx-muted text-[11px] truncate max-w-[11rem]">${escapeHtml(r.s)}</div>` : ''}</td>
      <td class="pl-b py-2.5 pr-3"><div class="flex items-center gap-2 max-sm:justify-end"><span class="font-mono sm:w-12 text-slate-800 dark:text-slate-200 max-sm:text-sm max-sm:font-semibold">${r.chg === 'gone' ? '0%' : `${r.w}%`}</span><span class="hidden sm:block w-24 h-1.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden"><span class="block h-full rounded-full bg-slate-700 dark:bg-slate-300" style="width:${r.chg === 'gone' ? 0 : Math.max(2, r.w / maxW * 100).toFixed(1)}%"></span></span></div></td>
      ${rep.prev ? `<td class="${r.chg == null || Math.abs(r.chg) < 0.05 ? 'pl-gone' : 'pl-f'} py-2.5 pr-3" ${typeof r.chg === 'number' ? `data-l="Change"` : ''}>${chgCell(r)}</td><td class="pl-gone hidden sm:table-cell py-2.5 pr-3 text-right font-mono fx-muted">${r.was == null ? '—' : `${r.was}%`}</td>` : ''}
      ${hasT ? `<td class="${last.has(r.t) ? 'pl-f pl-line' : 'pl-gone'} py-2.5 pr-3 whitespace-nowrap">${lastCell(r)}</td>` : ''}
      ${hasR ? `<td class="${r.r == null ? 'pl-gone' : 'pl-f'} py-2.5 pr-3 text-right font-mono ${r.r == null ? 'fx-muted' : tone(r.r)}" data-l="Since bought">${r.r == null ? '—' : escapeHtml(signPct(r.r))}</td>` : ''}
      ${hasV ? `<td class="${Number.isFinite(Number(r.v)) ? 'pl-f' : 'pl-gone'} py-2.5 text-right font-mono text-slate-700 dark:text-slate-300" data-l="Value">${Number.isFinite(Number(r.v)) ? escapeHtml(fmtUSD(Number(r.v))) : ''}</td>` : ''}
    </tr>`;
  const filters = rep.prev ? `<div class="fx-seg" role="group" aria-label="Filter holdings" data-seg-key="member-hold-filter">${[['any', 'Any'], ['up', 'Bigger share'], ['down', 'Smaller share'], ['new', 'New'], ['gone', rep.scope === 'all' ? 'No longer listed' : 'Left top 5']].map(([k, t]) => `<button type="button" data-member-hfilter="${k}" aria-pressed="${k === f}">${t}</button>`).join('')}</div>` : '';
  return `<div class="fx-card p-5 sm:p-6 text-xs space-y-4">
    <div class="flex flex-wrap items-end justify-between gap-3">
      <div>${audHead(rep.scope === 'all' ? `${who}'s holdings` : `${who}'s top 5 holdings`, pageSeenBy(sc).holdings)}<p class="fx-muted mt-0.5">Weights are percent of the portfolio. Share counts are never shown.</p></div>
      ${filters}
    </div>
    ${list.length ? `<div class="overflow-x-auto sm:-mx-1 sm:px-1 pl-box"><table class="pl w-full sm:min-w-[440px]">
      <thead><tr class="text-left fx-muted text-[11px]"><th scope="col" class="pb-2 font-medium">Stock</th><th scope="col" class="pb-2 font-medium">% of portfolio</th>${rep.prev ? `<th scope="col" class="pb-2 font-medium">Latest activity</th><th scope="col" class="hidden sm:table-cell pb-2 font-medium text-right">${escapeHtml(quarterLabel(rep.prev.period))}</th>` : ''}${hasT ? '<th scope="col" class="pb-2 font-medium">Last trade</th>' : ''}${hasR ? '<th scope="col" class="pb-2 font-medium text-right">Gain since bought</th>' : ''}${hasV ? '<th scope="col" class="pb-2 font-medium text-right">Value</th>' : ''}</tr></thead>
      <tbody>${list.map(row).join('')}</tbody></table></div>` : '<p class="fx-muted py-4 text-center">Nothing matches this filter.</p>'}
  </div>`;
}

// Largest moves since the previous report, as a diverging bar list; then any posted trades.
function memberChangesHtml(rep, prof, ownerView) {
  let top = '';
  if (rep.prev) {
    const moves = [...rep.rows.filter(r => r.chg === 'new').map(r => ({ ...r, d: r.w })), ...rep.rows.filter(r => typeof r.chg === 'number' && Math.abs(r.chg) >= 0.1).map(r => ({ ...r, d: r.chg })), ...rep.gone.map(r => ({ ...r, d: -r.was }))]
      .sort((a, b) => Math.abs(b.d) - Math.abs(a.d)).slice(0, 15);
    const max = Math.max(1, ...moves.map(m => Math.abs(m.d)));
    const label = (m) => m.chg === 'new' ? (rep.scope === 'all' ? 'New' : 'Top 5 entry') : m.chg === 'gone' ? (rep.scope === 'all' ? 'No longer listed' : 'Left top 5') : m.d > 0 ? 'Bigger' : 'Smaller';
    top = `<div class="fx-card p-5 sm:p-6 text-xs">
      ${audHead('Largest changes', pageSeenBy(memberShown()).holdings)}
      <p class="fx-muted mt-0.5">Change in weight from ${escapeHtml(quarterLabel(rep.prev.period))} to ${escapeHtml(quarterLabel(rep.pick.period))}, in percentage points. Weight changes with trades and with prices.</p>
      ${moves.length ? `<ul class="mt-4 space-y-2">${moves.map(m => `<li class="grid items-center gap-2" style="grid-template-columns:4rem minmax(0,1fr) minmax(0,1fr) 6.5rem">
          <button type="button" data-member-sym="${escapeHtml(m.t)}" class="text-left font-ticker font-semibold text-slate-800 dark:text-slate-100 hover:text-slate-900 dark:hover:text-white">${escapeHtml(m.t)}</button>
          <span class="flex justify-end" style="height:12px">${m.d < 0 ? `<span class="block rounded-l" style="background:#f43f5e;opacity:.85;height:12px;width:${(Math.abs(m.d) / max * 100).toFixed(1)}%"></span>` : ''}</span>
          <span class="flex border-l border-slate-300 dark:border-slate-600" style="height:12px">${m.d > 0 ? `<span class="block rounded-r" style="background:#10b981;opacity:.85;height:12px;width:${(m.d / max * 100).toFixed(1)}%"></span>` : ''}</span>
          <span class="text-right font-mono ${m.d >= 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}">${m.d >= 0 ? '+' : '−'}${Math.abs(m.d).toFixed(1)}<span class="fx-muted font-sans text-[11px] ml-1">${label(m)}</span></span></li>`).join('')}</ul>`
        : '<p class="fx-muted mt-4">No changes of note between these reports.</p>'}
    </div>`;
  }
  if (memberView.activity?.v >= 2) return `${top}<div id="member-trades">${memberActivityHtml(prof, ownerView)}</div>`;
  return `${top}<div id="member-trades">${memberTradesHtml(prof, ownerView)}</div>${memberActivityHtml(prof, ownerView)}`;
}


// A member's shared buys and sells, newest first and grouped by month, with a link that opens right here.
function memberTradesHtml(prof, ownerView) {
  const t = memberView.trades;
  const list = memberTradeList();
  if (!list.length) return ownerView && t ? `<div class="fx-card p-5 text-xs"><div class="text-sm font-semibold text-slate-900 dark:text-white">Trade history</div><p class="fx-muted mt-1">${tradeWait(t.delay_days, t.trade_delay_days) ? 'No trades to show yet. New ones show once the wait you picked is over.' : 'No trades to show yet for the period you picked.'} You can change both on your Profile, under Sharing.</p></div>` : '';
  const who = escapeHtml(prof.display_name || `@${prof.username}`);
  const f = memberView.tradeFilter || 'all', wait = tradeWait(t.delay_days, t.trade_delay_days);
  const buys = list.filter(x => x.s !== 'sell').length, sells = list.length - buys;
  const shown = list.filter(x => f === 'all' || (f === 'buy' ? x.s !== 'sell' : x.s === 'sell'));
  const cap = memberView.tradeAll ? shown.length : Math.min(shown.length, 10);
  const counts = {}; list.forEach(x => { counts[x.t] = (counts[x.t] || 0) + 1; });
  const busiest = Object.entries(counts).sort((a, b) => b[1] - a[1])[0];
  const oldest = list.reduce((m, x) => x.d < m ? x.d : m, list[0].d);
  const span = t.window === 'all' ? 'all of their history' : t.window === 'start' ? `since they started sharing${t.started ? ` (${fmtShortDate(t.started)})` : ''}` : `the last ${t.window === '365' ? 'year' : `${t.window} days`}`;
  const row = (x) => {
    const sell = x.s === 'sell';
    return `<li class="flex items-center gap-3 py-2.5">
      <span class="w-12 shrink-0 font-mono fx-muted">${escapeHtml(new Date(`${x.d}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }))}</span>
      <span class="w-11 shrink-0 text-center px-1.5 py-0.5 rounded-md text-[11px] font-semibold ${sell ? 'bg-rose-500/10 text-rose-700 dark:text-rose-300' : 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'}">${sell ? 'Sell' : 'Buy'}</span>
      <button type="button" data-member-sym="${escapeHtml(x.t)}" class="w-14 shrink-0 text-left font-ticker font-semibold text-slate-900 dark:text-white hover:text-slate-900 dark:hover:text-white">${escapeHtml(x.t)}</button>
      <span class="min-w-0 flex-1 truncate text-slate-700 dark:text-slate-300">${tradeWords(x)}</span>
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
  const stat = (label, v, cls = 'text-slate-900 dark:text-white') => `<div class="px-3 py-2 rounded-xl bg-slate-50 dark:bg-folio-darkSurface border border-slate-100 dark:border-slate-800"><div class="text-[11px] fx-muted">${label}</div><div class="font-mono font-semibold ${cls}">${v}</div></div>`;
  return `<div class="fx-card p-5 sm:p-6 text-xs">
    <div class="flex flex-wrap items-start justify-between gap-3">
      <div>${audHead('Trade history', pageSeenBy(memberShown()).trades)}
        <p class="fx-muted mt-0.5 max-w-xl">Every buy and sell ${who} shares, from ${escapeHtml(span)}${wait ? `, shown ${wait === 90 ? 'up to the last reported quarter' : `${escapeHtml(DELAY_WORDS[wait] || `${wait} days`)} after each one`}` : ''}. ${t.detail === 'range' ? 'Sizes are dollar ranges, like Congress reports.' : 'Sizes are percent of the position.'} Share counts and prices are never shown.</p></div>
      <button type="button" data-member-share-trades class="btn btn-main"><svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" d="M12 15V3m0 0L8 7m4-4 4 4M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7"/></svg>Share</button>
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
function memberStructureHtml(rep) {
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
  return `<div class="grid grid-cols-1 lg:grid-cols-12 gap-4">
      <div class="fx-card p-5 sm:p-6 text-xs lg:col-span-8">
        ${audHead('Sectors', pageSeenBy(memberShown()).holdings)}
        <p class="fx-muted mt-0.5">Share of the holdings shown, by sector.${shown}</p>
        <div class="flex h-3 rounded-full overflow-hidden gap-[2px] mt-4">${segs.map(([k, v], i) => `<span title="${escapeHtml(k)} ${w(v).toFixed(0)}%" style="width:${w(v).toFixed(2)}%;background:${SEC[i % SEC.length]}"></span>`).join('')}</div>
        <table class="w-full mt-4"><thead><tr class="text-left fx-muted text-[11px]"><th scope="col" class="pb-2 font-medium">Sector</th><th scope="col" class="pb-2 font-medium text-right">Weight</th>${was ? `<th scope="col" class="pb-2 font-medium text-right">vs ${escapeHtml(quarterLabel(rep.prev.period))}</th>` : ''}</tr></thead>
          <tbody>${list.map(([k, v], i) => { const d = was ? w(v) - (was[k] || 0) / wasTotal * 100 : null; return `<tr class="border-t border-slate-100 dark:border-slate-800"><td class="py-2"><span class="inline-flex items-center gap-2"><span class="w-2.5 h-2.5 rounded-sm" style="background:${SEC[Math.min(i, 6) % SEC.length]}"></span><span class="text-slate-800 dark:text-slate-200">${escapeHtml(k)}</span></span></td><td class="py-2 text-right font-mono">${w(v).toFixed(1)}%</td>${was ? `<td class="py-2 text-right font-mono ${d == null || Math.abs(d) < 0.05 ? 'fx-muted' : d > 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}">${Math.abs(d) < 0.05 ? '—' : `${d > 0 ? '+' : '−'}${Math.abs(d).toFixed(1)} pts`}</td>` : ''}</tr>`; }).join('')}</tbody></table>
      </div>
      <div class="fx-card p-5 sm:p-6 text-xs lg:col-span-4 space-y-4">
        <div>${audHead('Concentration', pageSeenBy(memberShown()).holdings)}<p class="fx-muted mt-0.5">How much rides on the biggest positions.</p></div>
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
  mapHeight(box, rows.length);
  const width = box.clientWidth || 700, height = box.clientHeight || 360;
  const root = d3.hierarchy({ children: rows }).sum(d => d.w || 0).sort((a, b) => b.value - a.value);
  d3.treemap().tile(d3.treemapSquarify.ratio(1.4)).size([width, height]).paddingInner(3).round(true)(root);
  const svg = d3.select(box).append('svg').attr('width', width).attr('height', height).attr('class', 'absolute inset-0 block');
  const tip = chartTip(box);
  const chgText = (r) => r.chg === 'new' ? 'New' : typeof r.chg === 'number' && Math.abs(r.chg) >= 0.1 ? `${r.chg > 0 ? '+' : '−'}${Math.abs(r.chg).toFixed(1)} pts` : r.r != null ? signPct(r.r) : '';
  const leaf = svg.selectAll('g').data(root.leaves()).enter().append('g')
    .attr('transform', d => `translate(${d.x0},${d.y0})`).attr('class', d => `${returnTile(d.data.r == null ? NaN : d.data.r / 100)} cursor-pointer`).attr('tabindex', 0).attr('role', 'button')
    .attr('aria-label', d => `${d.data.t}, ${d.data.w}% of portfolio${d.data.r != null ? `, ${signPct(d.data.r)}` : ''}`)
    .on('click', (_, d) => window.openStock(d.data.t))
    .on('keydown', (e, d) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); window.openStock(d.data.t); } })
    .on('mousemove', (event, d) => {
      const r = d.data, [mx, my] = d3.pointer(event, box);
      tip.style('opacity', 1).style('left', `${Math.min(mx + 14, width - 210)}px`).style('top', `${Math.min(my + 14, height - 70)}px`)
        .html(`<div class="font-bold">${escapeHtml(r.t)}${r.s ? ` <span class="font-normal text-slate-300">${escapeHtml(r.s)}</span>` : ''}</div><div class="font-mono mt-0.5">${r.w}% of portfolio${r.r != null ? ` · ${escapeHtml(signPct(r.r))}` : ''}</div>${r.chg === 'new' ? '<div class="text-emerald-300">New this report</div>' : typeof r.chg === 'number' && Math.abs(r.chg) >= 0.1 ? `<div>${r.chg > 0 ? 'Added' : 'Trimmed'} ${Math.abs(r.chg).toFixed(1)} pts</div>` : ''}`);
    })
    .on('mouseleave', () => tip.style('opacity', 0));
  leaf.append('rect').attr('width', d => Math.max(0, d.x1 - d.x0)).attr('height', d => Math.max(0, d.y1 - d.y0)).attr('rx', 6);
  tileText(leaf, r => r.t, r => [`${r.w}%`, chgText(r)]);
}

// For the owner only: why visitors see little or nothing, and the one step that fixes it.
function memberOwnerNote(sc, rep) {
  const row = showcase.row;
  const btn = (label, attr = 'data-page="profile" data-ptab="sharing"') => `<button type="button" ${attr} class="btn btn-main">${label}</button>`;
  let msg = '', action = btn('Choose what visitors see');
  if (showcase.unavailable) return '';
  if (!row) msg = "You haven't chosen what visitors see yet, so they only get your name, bio and badges.";
  else if (!row.enabled) msg = 'Sharing is off, so visitors only get your name, bio and badges.';
  else if (Number(row.delay_days) === 90 && !(rep?.rows.length)) {
    const n = showcaseNextReport();
    msg = `You report quarterly. Your ${escapeHtml(quarterLabel(showcaseReportDate()))} report (holdings as of ${escapeHtml(fmtShortDate(`${showcaseReportDate()}T12:00:00`))}) has no holdings, usually because your buys in Folio are dated after that day. ${escapeHtml(quarterLabel(n.end))} goes public on ${escapeHtml(fmtShortDate(`${n.at}T12:00:00`))}. Pick a shorter delay to show something sooner.`;
    action = btn('Change the delay');
  } else if (!sc) msg = "Your first update hasn't gone public yet because of the delay you picked.";
  else if (!showcaseSettings(row).perf && showcaseSettings(row).holdings === 'none') msg = 'Visitors see no holdings or returns because both are turned off.';
  else return '';
  return `<div class="fx-card p-4 text-xs flex flex-wrap items-center justify-between gap-3 ring-1 ring-amber-500/40 bg-amber-500/5"><p class="text-amber-900 dark:text-amber-200 max-w-2xl"><span class="font-semibold">Only you see this.</span> ${msg}</p>${action}</div>`;
}

// Risk and reward for everyone to see, worked out from the returns they already share, so it needs no switch of its own. One basis
// for every member (the closes of the past 52 finished weeks, cash at a fixed rate), so two people can be compared fairly.
const RISK_CASH = 4, RISK_WEEKS = 52;   // percent a year, the same as the checked traits use (RISK_FREE in _shared/record.mjs)
function weeklyCloses(series) {
  const week = (d) => Math.floor((Date.parse(`${d}T12:00:00Z`) / 864e5 + 3) / 7);
  const pts = (Array.isArray(series) ? series : []).filter(x => /^\d{4}-\d\d-\d\d$/.test(x?.[0]) && Number(x[1]) > 0 && Number(x[2]) > 0);
  // The last one only counts once its week is over: from Friday on.
  const ends = pts.filter((x, i) => pts[i + 1] ? week(pts[i + 1][0]) !== week(x[0]) : [0, 5, 6].includes(new Date(`${x[0]}T12:00:00Z`).getUTCDay()));
  return ends.slice(-RISK_WEEKS - 1).map(x => ({ date: new Date(`${x[0]}T12:00:00Z`), portIdx: Number(x[1]), spIdx: Number(x[2]) }));
}
function memberRiskHtml(sc, ownerView) {
  const pts = sc.bench ? weeklyCloses(sc.series) : [], m = computeRiskMetrics(pts, RISK_CASH, 52);
  if (!m) return ownerView && sc.bench ? '<div class="fx-card p-5 text-xs"><h2 class="sec-title">Risk &amp; reward scorecard</h2><p class="fx-muted mt-0.5">It shows up here, for everyone who sees your returns, once they cover about four months.</p></div>' : '';
  const bm = sc.bench.replace(/ \([^)]*\)$/, ''), tiles = riskTiles(m, bm, 'week'), all = memberView.riskAll, full = m.days === RISK_WEEKS;
  return `<div class="fx-card p-5 sm:p-6 text-xs space-y-3">
    <div class="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
      <div>${audHead('Risk &amp; reward scorecard', pageSeenBy(sc).performance)}<p class="fx-muted mt-0.5">How much return came with the risk taken, next to the ${escapeHtml(bm)}.</p></div>
      <span class="fx-muted">${full ? 'Past 12 months' : `Since ${escapeHtml(fmtShortDate(pts[0].date))}`}</span>
    </div>
    <div id="member-risk" class="grid grid-cols-1 sm:grid-cols-2 gap-3">${tiles.slice(0, all ? 8 : 4).map(riskTileHtml).join('')}</div>
    <button type="button" data-member-risk class="fx-chip" aria-expanded="${Boolean(all)}" aria-controls="member-risk">${all ? 'Show fewer' : `Show all ${tiles.length} measures`}</button>
    <p class="text-[11px] fx-muted">${full ? '' : `Only ${m.days} weeks so far, so these numbers can still swing a lot. `}From ${m.days} weekly returns, with cash at ${RISK_CASH}% a year, the same for every member. Ratings are rough guides, not advice. Past returns don’t predict future ones.</p>
  </div>`;
}

// Every shared range at once: the member, the benchmark, and the difference.
function memberReturnsHtml(sc) {
  const rows = [...showcaseRanges(sc), ...(sc.returns?.['3Y'] ? [['3Y', '3Y CAGR']] : [])];
  if (!rows.length) return '';
  const tone = (v) => v >= 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400';
  return `<div class="fx-card p-5 sm:p-6 text-xs">
    ${audHead('Returns by period', pageSeenBy(sc).performance)}
    <p class="fx-muted mt-0.5">${sc.delay_days === 90 && sc.asOf ? `Through ${escapeHtml(fmtShortDate(`${sc.asOf}T12:00:00`))}, the end of the last reported quarter.` : 'Time-weighted, so deposits and withdrawals don’t count as gains.'}</p>
    <table class="w-full mt-3"><thead><tr class="text-left fx-muted text-[11px]"><th scope="col" class="pb-2 font-medium">Period</th><th scope="col" class="pb-2 font-medium text-right">Portfolio</th>${sc.bench ? `<th scope="col" class="pb-2 font-medium text-right">${escapeHtml(sc.bench)}</th><th scope="col" class="pb-2 font-medium text-right">Difference</th>` : ''}</tr></thead>
      <tbody>${rows.map(([k, label]) => { const r = sc.returns[k], d = r.b == null ? null : r.p - r.b; return `<tr class="border-t border-slate-100 dark:border-slate-800"><td class="py-2 text-slate-700 dark:text-slate-300">${escapeHtml(label)}</td><td class="py-2 text-right font-mono font-semibold ${tone(r.p)}">${escapeHtml(signPct(r.p))}</td>${sc.bench ? `<td class="py-2 text-right font-mono fx-muted">${r.b == null ? '—' : escapeHtml(signPct(r.b))}</td><td class="py-2 text-right font-mono ${d == null ? 'fx-muted' : tone(d)}">${d == null ? '—' : `${d >= 0 ? '+' : '−'}${Math.abs(d).toFixed(1)} pts`}</td>` : ''}</tr>`; }).join('')}</tbody></table>
  </div>`;
}

function drawMemberChart() {
  const el = document.getElementById('member-chart');
  const sc = memberShown();
  if (!el || !sc) return;
  const pts = showcaseRange(sc.series, memberView.range, sc.returns?.[memberView.range]);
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
    renderTipHtml: (p) => `<div class="text-slate-400 font-mono">${fullDate(p.date)}</div><div class="font-mono text-emerald-400">Portfolio ${escapeHtml(signPct(p.p, 2))}</div>${hasB ? `<div class="font-mono text-slate-300">${escapeHtml(sc.bench || 'Benchmark')} ${escapeHtml(signPct(p.b, 2))}</div>` : ''}`
  });
}
