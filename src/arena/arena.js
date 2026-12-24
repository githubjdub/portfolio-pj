// =========================================================================
// IN THE ARENA: your return next to the indexes, a few well-known funds and members of Congress, for everyone. Pro adds
// every tracked fund; Folio members join once MEMBERS_TO_RANK of them share their performance.
// Congress and fund returns are estimates with ranges, written daily by scripts/ci-ingest (arena_perf).
// =========================================================================
window.folioArena = (() => {
  const A = { period: '1Y', picked: false, groups: new Set(['congress', 'members']), chamber: 'all', party: 'all', style: 'all', search: '', all: false, sel: null, vs: 'spy',
    data: {}, gen: 0, loading: new Set(), versus: null, follows: null, followsLoading: false, index: null, indexLoading: false, benchKey: '' };
  const $ = (id) => document.getElementById(id);
  const esc = escapeHtml;
  const pct = (v, d = 1) => v == null || !Number.isFinite(v) ? '—' : `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(d)}%`;
  const GROUPS = { congress: { label: 'Members of Congress', short: 'Congress', est: true }, fund: { label: 'Hedge funds', short: 'Fund', est: true }, members: { label: 'Folio members', short: 'Member', est: false } };
  const ORDER = ['congress', 'fund', 'members'];
  const INDEXES = [['SPY', 'S&P 500'], ['QQQ', 'Nasdaq-100']];
  // Hedge fund styles, set for each fund in scripts/ci-ingest/lib/funds.mjs. "cub" is a filter of its own.
  const STYLES = { value: 'Value', activist: 'Activist', growth: 'Growth & tech', picker: 'Stock pickers', multi: 'Multi-strategy', quant: 'Quant', macro: 'Macro', event: 'Event-driven & credit', cub: 'Tiger cubs' };
  const STYLE_HINT = { value: 'Buy companies trading below what they think they\'re worth', activist: 'Buy big stakes and push companies to change', growth: 'Fast-growing companies, often technology', picker: 'Pick stocks to own and to bet against', multi: 'Many teams trading many strategies', quant: 'Computer models pick the trades', macro: 'Bets on economies, rates and currencies; stocks are a small part', event: 'Mergers, bankruptcies, debt and other special situations', cub: 'Started by alumni of Julian Robertson\'s Tiger Management' };
  const STYLE_FIELD = { value: 'value funds', activist: 'activist funds', growth: 'growth & tech funds', picker: 'stock pickers', multi: 'multi-strategy funds', quant: 'quant funds', macro: 'macro funds', event: 'event-driven funds', cub: 'Tiger cubs' };
  const styleOf = (r) => r.meta?.style || null;
  const PRO_GROUPS = ['fund'];   // Congress is free for everyone: federal law limits commercial use of their reports
  const exact = (k) => k === 'members';
  const signedIn = () => Boolean(accountPlan.user);
  const PERIOD_WORDS = { '3M': 'past 3 months', YTD: 'this year', '1Y': 'past year', '3Y': 'past 3 years, per year' };
  const perYr = () => A.period === '3Y' ? '<span class="fx-muted font-normal text-[11px]">/yr</span>' : '';
  // '2026-09-30' -> 'Q3 2026'
  const quarterName = (iso) => { const [y, m] = String(iso).split('-').map(Number); return y && m ? `Q${Math.ceil(m / 3)} ${y}` : esc(iso); };
  const FUND_NOTE = 'Estimated from the US stocks each fund reports owning at quarter-end. Short bets, cash, bonds and fees aren\'t included, and reports come out up to 45 days late.';
  const fmtUsdShort = (n) => n >= 1e12 ? `$${(n / 1e12).toFixed(2)}T` : n >= 1e9 ? `$${(n / 1e9).toFixed(1)}B` : `$${Math.max(1, Math.round(n / 1e6))}M`;
  const pro = () => isPro();
  const missErr = (e) => e && /does not exist|Could not find|schema cache|permission denied|PGRST20[25]|42P01|42883|42501/i.test(`${e.message} ${e.code}`);

  // Everyone gets the benchmark funds and members of Congress. Signed-in members also get free members who share
  // performance, and Pro members get Pro members and every tracked fund. The database enforces the same split.
  async function load(period) {
    const job = `${A.gen}:${period}`;
    if (!supabaseClient || A.loading.has(job) || A.data[period]) return;
    A.loading.add(job);
    const gen = A.gen, inside = signedIn(), withPro = inside && pro();
    const [bench, free, perf, paid] = await Promise.all([
      supabaseClient.rpc('arena_benchmarks', { p_period: period }),
      inside ? supabaseClient.rpc('arena_members', { p_period: period, p_tier: 'free' }) : null,
      supabaseClient.from('arena_perf').select('kind,key,name,meta,est,low,high,as_of').eq('period', period).limit(2000),
      withPro ? supabaseClient.rpc('arena_members', { p_period: period, p_tier: 'pro' }) : null
    ]);
    A.loading.delete(job);
    // The plan changed while this was loading: drop it, the next render loads the right set.
    if (gen !== A.gen) { if (state.activeTab === 'arena') render(); return; }
    [bench, free, perf, paid].forEach(x => { if (x?.error && !missErr(x.error)) console.warn('Arena:', x.error.message); });
    const num = (r, kind) => ({ ...r, kind, est: +r.est, low: +r.low, high: +r.high });
    const people = [free, paid].flatMap(res => res?.data || []);
    const members = people.filter(u => !u.is_me).map(u => ({ kind: 'members', key: u.username, name: u.display_name || `@${u.username}`, username: u.username, est: +u.ret, low: +u.ret, high: +u.ret, as_of: u.updated_at, radar: u.radar || null }));
    const rows = perf?.data || [];
    A.data[period] = {
      bench: (bench?.data || []).map(r => num(r, 'fund')),
      congress: rows.filter(r => r.kind === 'congress').map(r => num(r, 'congress')),
      fund: rows.filter(r => r.kind === 'fund').map(r => num(r, 'fund')),
      members: people.length >= MEMBERS_TO_RANK ? members : [],
      sharing: people.length
    };
    if (state.activeTab === 'arena') render();
  }

  // How many Folio members follow each fund and member of Congress (counts only).
  function loadFollows() {
    if (A.follows || A.followsLoading || !supabaseClient || !signedIn()) return;
    A.followsLoading = true;
    supabaseClient.rpc('arena_follow_counts').then(({ data, error }) => {
      A.follows = new Map();
      if (error) { if (!missErr(error)) console.warn('Follow counts:', error.message); }
      else (data || []).forEach(x => A.follows.set(`${x.kind === 'member' ? 'congress' : x.kind}|${x.key}`, { n: Number(x.followers) || 0, label: x.label }));
    }).finally(() => { A.followsLoading = false; if (state.activeTab === 'arena') render(); });
  }
  // Follower counts stay hidden while there are only a handful.
  const crowd = () => [...(A.follows || new Map()).values()].reduce((t, x) => t + x.n, 0) >= MEMBERS_TO_RANK;
  const followCount = (r) => A.follows?.get(`${r.kind}|${r.key}`)?.n || 0;
  function followers(r) {
    const n = followCount(r);
    return n && crowd() ? `<p class="mt-2 text-[11px] text-slate-600 dark:text-slate-300">${fmtCount(n)} Folio member${n === 1 ? ' follows' : 's follow'} ${r.kind === 'fund' ? 'this fund' : 'them'} for trade alerts.</p>` : '';
  }
  // "Most followed on Folio": the funds and members of Congress members follow most.
  function popular(d) {
    const box = $('ar-popular');
    const all = [...(A.follows || new Map()).entries()].map(([k, v]) => { const [kind, ...rest] = k.split('|'); return { kind, key: rest.join('|'), ...v }; });
    if (!signedIn() || !crowd()) { box.classList.add('hidden'); box.innerHTML = ''; return; }
    const col = (kind, title) => {
      const top = all.filter(x => x.kind === kind).sort((a, b) => b.n - a.n || String(a.label).localeCompare(String(b.label))).slice(0, 5);
      if (!top.length) return '';
      const rows = top.map((x, i) => {
        const r = (d?.[kind] || []).find(e => e.key === x.key);
        const ret = r ? `<span class="font-mono ${r.est >= 0 ? 'fx-up' : 'fx-down'}">≈${pct(r.est)}${A.period === '3Y' ? '<span class="fx-muted">/yr</span>' : ''}</span>` : '';
        return `<li><button type="button" data-ar-pop="${kind}|${esc(x.key)}" class="w-full flex items-center justify-between gap-3 px-2 py-1.5 rounded-lg text-left hover:bg-slate-50 dark:hover:bg-slate-800/60">
          <span class="flex items-center gap-2 min-w-0"><span class="font-mono fx-muted w-3">${i + 1}</span><span class="font-semibold text-slate-900 dark:text-white truncate">${esc(r?.name || x.label || x.key)}</span></span>
          <span class="flex items-center gap-3 shrink-0">${ret}<span class="fx-muted">${fmtCount(x.n)} follower${x.n === 1 ? '' : 's'}</span></span></button></li>`;
      }).join('');
      return `<div><div class="text-[11px] fx-muted mb-1">${title}</div><ol class="space-y-0.5">${rows}</ol></div>`;
    };
    box.innerHTML = `<div><h3 class="sec-title">Most followed on Folio</h3><p class="fx-muted mt-0.5">Who Folio members follow most for trade alerts. Counts only, never who follows.${d?.congress.length || d?.fund.length ? ` Returns are for the ${PERIOD_WORDS[A.period]}.` : ''}</p></div>
      <div class="grid sm:grid-cols-2 gap-4">${col('fund', 'Hedge funds')}${col('congress', 'Members of Congress')}</div>`;
    box.classList.remove('hidden');
  }

  function indexReturn(sym, period) {
    if (!A.index && !A.indexLoading) {
      A.indexLoading = true;
      MarketClient.fetchHistory(INDEXES.map(x => x[0]), '5y', '1d').then(h => { A.index = Object.fromEntries(INDEXES.map(([t]) => [t, isRealSeries(h[t]) ? h[t].bars.map(b => [b.date, b.close, null, b.adjClose || b.close]) : []])); }).catch(() => { A.index = {}; })
        .finally(() => { A.indexLoading = false; if (state.activeTab === 'arena') render(); });
    }
    const ser = A.index?.[sym];
    if (!ser?.length) return null;
    if (period === '3Y') return showcaseCagr(ser, 3)?.p ?? null;
    const s = showcaseRange(ser, period);
    return s.length > 1 ? s[s.length - 1].p : null;
  }
  const spyReturn = (period) => indexReturn('SPY', period);
  // An index since the close of one day, counting dividends when your own return does.
  function indexSince(sym, from) {
    const k = state.settings.includeDividends ? 3 : 1, ser = A.index?.[sym] || [], base = ser.findLast(x => x[0] <= from);
    return base ? (ser[ser.length - 1][k] / base[k] - 1) * 100 : null;
  }

  // ---- Traits: six 0-5 levels describing the portfolio itself (last 12 months) ----
  const TRAITS = [
    { k: 'ret', label: 'Returns', icon: 'M3 17l6-6 4 4 8-8M14 7h7v7' },
    { k: 'risk', label: 'Risk-adjusted', icon: 'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18M12 7.5a4.5 4.5 0 1 0 0 9a4.5 4.5 0 1 0 0-9M12 11a1 1 0 1 0 0 2a1 1 0 1 0 0-2' },
    { k: 'def', label: 'Defense', icon: 'M12 21s7.5-3.6 7.5-9.5V5.2L12 2.5 4.5 5.2v6.3C4.5 17.4 12 21 12 21z' },
    { k: 'con', label: 'Consistency', icon: 'M4 5h16v15H4zM8 3v4M16 3v4M4 10h16M9 15l2 2 4-4' },
    { k: 'inc', label: 'Income', icon: 'M12 2v20M17 6H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6' },
    { k: 'div', label: 'Diversification', icon: 'M21 15.5A9.5 9.5 0 1 1 8.5 3M21.5 12A9.5 9.5 0 0 0 12 2.5V12z' }
  ];
  const ARCHETYPE = { ret: 'Sharpshooter', risk: 'Tactician', def: 'Fortress', con: 'Metronome', inc: 'Harvester', div: 'Strategist' };
  // Level 1-5 from how many cut points a value clears.
  const band = (v, cuts) => 1 + cuts.filter(c => v >= c).length;
  let traitCache = { key: '', val: null };
  // asOf (yyyy-mm-dd): score the portfolio as it was that day, for a delayed or quarterly public profile.
  function traits(asOf = null) {
    const pd = computePortfolio(asOf || null);
    const open = pd.selectedOpen || [];
    if (!open.length) return null;
    const pts = (getRealPerformance()?.pts || []).filter(d => !asOf || d.date.toISOString().slice(0, 10) <= asOf);
    const key = `${asOf}:${state.transactions.length}:${pts.length}:${pts[pts.length - 1]?.portIdx}:${pd.totalSelectedMV.toFixed(0)}:${state.settings.rfRate}`;
    if (!asOf && traitCache.key === key) return traitCache.val;
    const T = {};
    let win = null;
    if (pts.length > 20) { const end = pts[pts.length - 1].date.getTime(); win = pts.filter(p => p.date.getTime() >= end - 365 * 864e5); }
    const m = win && win.length > 40 ? computeRiskMetrics(win, state.settings.rfRate) : null;
    const need = 'Needs about 2 months of dated trades';
    if (m) {
      const last = win[win.length - 1], first = win[0];
      const ex = ((last.portIdx / first.portIdx) - (last.spIdx / first.spIdx)) * 100;
      T.ret = { level: band(ex, [-10, -2, 2, 10]), bench: 3, value: `${ex >= 0 ? '+' : '−'}${Math.abs(ex).toFixed(1)} pts vs S&P`, detail: 'Your return over the last 12 months (or since your first dated trade) minus the S&P 500\'s.' };
      const sh = m.port.sharpe;
      T.risk = sh == null ? null : { level: band(sh, [0, 0.5, 1, 1.5]), bench: m.bench.sharpe == null ? null : band(m.bench.sharpe, [0, 0.5, 1, 1.5]), value: `Sharpe ${sh.toFixed(2)}`, detail: `Return earned per unit of ups and downs (Sharpe ratio). S&P 500: ${m.bench.sharpe == null ? '—' : m.bench.sharpe.toFixed(2)}.` };
      const r = Math.abs(m.port.maxDD) / Math.max(0.005, Math.abs(m.bench.maxDD));
      T.def = { level: 6 - band(r, [0.6, 0.85, 1.15, 1.4]), bench: 3, value: `Worst drop ${pct(m.port.maxDD * 100)}`, detail: `Your biggest fall from a high, against the S&P 500's ${pct(m.bench.maxDD * 100)} over the same time. Smaller falls score higher.` };
      // Month-by-month: how often you beat the S&P 500.
      const ends = []; win.forEach((p, i) => { const mo = p.date.toISOString().slice(0, 7); if (i === win.length - 1 || win[i + 1].date.toISOString().slice(0, 7) !== mo) ends.push(p); });
      const months = [];
      for (let i = 1; i < ends.length; i++) months.push(ends[i].portIdx / ends[i - 1].portIdx - ends[i].spIdx / ends[i - 1].spIdx);
      T.con = months.length >= 3 ? (() => { const w = months.filter(x => x > 0).length; return { level: band(w / months.length, [0.3, 0.45, 0.6, 0.75]), bench: 3, value: `Beat the S&P in ${w} of ${months.length} months`, detail: 'How often your month beat the S&P 500\'s month. Steady edges score higher than one lucky month.' }; })() : null;
    }
    const mv = pd.totalSelectedMV || 0;
    const income = open.reduce((s, h) => s + h.shares * (h.annualDiv || 0), 0);
    const yld = mv > 0 ? income / mv * 100 : 0;
    T.inc = { level: yld > 0 ? band(yld, [0.5, 1.5, 2.5, 4]) : 0, bench: 2, value: `${yld.toFixed(2)}% yield`, detail: 'Dividends you can expect over a year, as a share of what the portfolio is worth. The S&P 500 yields about 1.3%.' };
    // Funds count as many small holdings, so one broad index fund still reads as diversified.
    const sumSq = open.reduce((s, h) => { const w = (h.weight || 0) / 100; return s + (h.sector === 'Funds / ETFs' ? w * w / 25 : w * w); }, 0);
    const effN = sumSq > 0 ? 1 / sumSq : 0;
    T.div = { level: band(effN, [4, 7, 12, 20]), bench: 5, value: `Like ${effN >= 100 ? '100+' : Math.round(effN)} equal holdings`, detail: 'How spread out your money is: the number of equal-sized holdings with the same concentration. Funds count as many holdings.' };
    TRAITS.forEach(t => { if (!T[t.k]) T[t.k] = null; });
    const lv = TRAITS.map(t => T[t.k]?.level).filter(Number.isFinite);
    const top = TRAITS.filter(t => T[t.k]).sort((a, b) => T[b.k].level - T[a.k].level)[0];
    const spread = lv.length ? Math.max(...lv) - Math.min(...lv) : 0;
    const val = { T, overall: lv.length ? lv.reduce((s, v) => s + v, 0) / lv.length : null, archetype: lv.length >= 5 && spread <= 1 ? 'All-rounder' : top ? ARCHETYPE[top.k] : null, strongest: top?.label || null, levels: Object.fromEntries(TRAITS.filter(t => T[t.k]).map(t => [t.k, T[t.k].level])) };
    if (!asOf) traitCache = { key, val };
    return val;
  }

  function palette() {
    const dark = isDarkTheme();
    return { dark, dot: dark ? '#94a3b8' : '#64748b', box: dark ? 'rgba(148,163,184,.16)' : 'rgba(100,116,139,.12)', med: dark ? '#cbd5e1' : '#334155', you: dark ? '#34d399' : '#047857', spy: dark ? '#94a3b8' : '#64748b', grid: dark ? 'rgba(148,163,184,.12)' : 'rgba(100,116,139,.14)', text: dark ? '#cbd5e1' : '#334155', muted: dark ? '#94a3b8' : '#64748b', ring: dark ? '#0f1621' : '#ffffff',
      fill: dark ? '#34d399' : '#059669', empty: dark ? 'rgba(148,163,184,.14)' : 'rgba(100,116,139,.13)', them: dark ? '#38bdf8' : '#0284c7', core: dark ? '#064e3b' : '#d1fae5' };
  }

  // The six traits as rows: what it is, five steps with a mark where the comparison sits, and how the two compare.
  function traitRows(tr, vs, name) {
    return TRAITS.map(t => {
      const x = tr.T[t.k], o = vs?.[t.k], cmp = x && Number.isFinite(o) && o > 0 ? Math.sign(x.level - o) : null;
      const tag = cmp == null ? '' : `<span class="tr-tag ${cmp > 0 ? 'is-good' : cmp < 0 ? 'is-low' : ''}">${cmp > 0 ? 'Above' : cmp < 0 ? 'Below' : 'Same as'} ${esc(name)}</span>`;
      const tone = !x ? '' : x.level >= 4 ? 'is-good' : x.level === 3 ? 'is-mid' : 'is-low';
      return `<li class="tr-row" data-trait-row="${t.k}"${x?.detail ? ' tabindex="0"' : ''}>
        <span class="tr-icon ${tone}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="${t.icon}"/></svg></span>
        <span class="tr-name"><b>${t.label}</b><span class="rt-sub">${x ? esc(x.value || '') : x === null && tr.fromProfile ? 'Not scored yet' : 'Needs about 2 months of dated trades'}</span></span>
        <span class="tr-end"><b>${x ? `${x.level}<i>/5</i>` : '—'}</b>${tag}</span>
        <span class="tr-bar ${tone}" aria-hidden="true">${Array.from({ length: 5 }, (_, i) => `<i${x && i < x.level ? ' class="on"' : ''}></i>`).join('')}${cmp == null ? '' : `<em style="left:${o * 20}%"></em>`}</span>
        ${x?.detail ? `<span class="sr-only">${esc(x.detail)}</span>` : ''}</li>`;
    }).join('');
  }
  const traitKey = (name) => `<span class="tr-key" aria-hidden="true"></span>${esc(name)}`;

  // Segmented radial chart: one wedge per trait, five rings per wedge, filled up to the level.
  function radar(tr, vs, el = $('ar-radar'), main = true) {
    if (!tr && !main) { el.innerHTML = ''; return; }
    if (!tr) { el.innerHTML = '<div class="py-16 text-center fx-muted">Add holdings to see your portfolio\'s traits.</div>'; $('ar-traits').innerHTML = ''; $('ar-traits-key').textContent = ''; $('ar-arch').textContent = ''; return; }
    const C = palette();
    const W = Math.min(340, Math.max(240, el.clientWidth || 300)), cx = W / 2, cy = W / 2;
    const R = W / 2 - 34, r0 = R * 0.24, gapR = 3, ringT = (R - r0 - gapR * 5) / 5;
    const ringIn = (i) => r0 + gapR + i * (ringT + gapR), ringOut = (i) => ringIn(i) + ringT;
    const step = Math.PI * 2 / TRAITS.length, pad = 0.07;
    const svg = d3.create('svg').attr('width', W).attr('height', W).attr('viewBox', `0 0 ${W} ${W}`).style('font-family', 'inherit');
    const g = svg.append('g').attr('transform', `translate(${cx},${cy})`);
    const arc = d3.arc().cornerRadius(2);
    TRAITS.forEach((t, a) => {
      const s = a * step - step / 2 + pad, e = a * step + step / 2 - pad;
      const lvl = tr.T[t.k]?.level ?? 0;
      const wedge = g.append('g').attr('class', 'tr-wedge').attr('data-trait', t.k).style('cursor', 'default');
      for (let i = 0; i < 5; i++) {
        wedge.append('path').attr('d', arc({ innerRadius: ringIn(i), outerRadius: ringOut(i), startAngle: s, endAngle: e }))
          .attr('fill', i < lvl ? C.fill : C.empty).attr('fill-opacity', i < lvl ? 0.55 + i * 0.1 : 1);
      }
      // Hit area over the whole wedge for the tooltip.
      if (main) wedge.append('path').attr('d', arc({ innerRadius: r0, outerRadius: R + 30, startAngle: a * step - step / 2, endAngle: a * step + step / 2 })).attr('fill', 'transparent')
        .on('mouseenter', (ev) => focusTrait(t.k, ev)).on('mouseleave', () => focusTrait(null));
      else wedge.append('title').text(`${t.label}: ${lvl ? `${lvl} of 5` : 'not scored'}`);
      // Comparison marker: a thin arc at the other side's level.
      const other = vs?.levels?.[t.k];
      if (Number.isFinite(other) && other > 0) {
        g.append('path').attr('d', arc({ innerRadius: ringOut(other - 1) - 1, outerRadius: ringOut(other - 1) + 1.5, startAngle: s - 0.02, endAngle: e + 0.02 })).attr('fill', vs.color).attr('pointer-events', 'none');
      }
      const ang = a * step - Math.PI / 2, ix = Math.cos(ang) * (R + 18), iy = Math.sin(ang) * (R + 18);
      g.append('path').attr('d', t.icon).attr('transform', `translate(${ix - 8},${iy - 8}) scale(${16 / 24})`).attr('fill', 'none').attr('stroke', tr.T[t.k] ? C.text : C.muted).attr('stroke-width', 2.2).attr('stroke-linecap', 'round').attr('stroke-linejoin', 'round').attr('pointer-events', 'none');
    });
    g.append('circle').attr('r', r0 - 2).attr('fill', C.core);
    g.append('circle').attr('r', r0 - 2).attr('fill', 'none').attr('stroke', C.fill).attr('stroke-width', 2);
    g.append('text').attr('text-anchor', 'middle').attr('y', 2).attr('font-size', Math.round(r0 * 0.62)).attr('font-weight', 800).attr('fill', C.dark ? '#ecfdf5' : '#064e3b').text(tr.overall == null ? '—' : tr.overall.toFixed(1));
    g.append('text').attr('text-anchor', 'middle').attr('y', r0 * 0.5).attr('font-size', 9).attr('font-weight', 600).attr('letter-spacing', '.06em').attr('fill', C.dark ? '#a7f3d0' : '#047857').text('OF 5');
    el.replaceChildren(svg.node());
    if (!main) return;
    $('ar-arch').innerHTML = tr.archetype ? `<span class="font-semibold text-slate-900 dark:text-white">${esc(tr.archetype)}</span>${tr.archetype === 'All-rounder' ? ' · well balanced' : ` · strongest at ${esc(tr.strongest)}`}` : '';
    $('ar-traits').innerHTML = traitRows(tr, vs?.levels, vs?.name);
    $('ar-traits-key').innerHTML = vs ? traitKey(vs.name) : '';
    rowTip($('ar-traits-box'), '.tr-row', (li) => { const x = tr.T[li.dataset.traitRow]; return x?.detail ? `<div class="font-semibold text-white">${TRAITS.find(t => t.k === li.dataset.traitRow).label}, ${x.level} of 5</div><div class="text-slate-300 mt-0.5">${esc(x.detail)}</div>` : ''; }, { tap: true });
  }
  function focusTrait(k, ev) {
    document.querySelectorAll('#ar-traits [data-trait-row]').forEach(li => li.classList.toggle('is-on', li.dataset.traitRow === k));
    const tip = $('ar-radar-tip'), tr = traitCache.val;
    if (!k || !tr) { tip.classList.add('hidden'); return; }
    const t = TRAITS.find(x => x.k === k), x = tr.T[k];
    tip.innerHTML = `<div class="font-semibold">${t.label} ${x ? `${x.level}/5` : ''}</div><div class="opacity-80 mt-0.5">${esc(x ? `${x.value}. ${x.detail}` : 'Needs about 2 months of dated trades.')}</div>`;
    const box = $('ar-radar').getBoundingClientRect(), wrap = $('ar-radar').parentElement.getBoundingClientRect();
    tip.style.left = `${Math.max(0, Math.min(wrap.width - 230, (ev?.clientX ?? box.left) - wrap.left + 12))}px`;
    tip.style.top = `${Math.max(0, (ev?.clientY ?? box.top) - wrap.top + 12)}px`;
    tip.classList.remove('hidden');
  }

  // ---- Field: the entries you're compared with, after group and Congress filters ----
  function groupList(d, k) {
    let list = d?.[k] || [];
    if (k === 'congress') {
      if (A.chamber !== 'all') list = list.filter(r => (r.meta?.chamber || 'house') === A.chamber);
      if (A.party !== 'all') list = list.filter(r => String(r.meta?.party || '').charAt(0).toUpperCase() === A.party);
    }
    if (k === 'fund' && A.style !== 'all') list = list.filter(r => A.style === 'cub' ? r.meta?.cub : styleOf(r) === A.style);
    return list;
  }
  const seat = (r) => `${r.meta?.chamber === 'senate' ? 'Senate' : 'House'}${r.meta?.state ? ` · ${r.meta.state}` : ''}`;   // a member of Congress
  const filtered = () => A.chamber !== 'all' || A.party !== 'all' || A.style !== 'all';
  // Share of the group you beat, at their estimates (mid) and even at the top of their ranges (low).
  function rank(you, list) {
    if (you == null || !list.length) return null;
    return { mid: list.filter(r => r.est < you).length / list.length * 100, low: list.filter(r => r.high < you).length / list.length * 100, n: list.length };
  }
  const quartileOf = (p) => p >= 75 ? 1 : p >= 50 ? 2 : p >= 25 ? 3 : 4;
  const QWORD = { 1: 'Top quartile', 2: 'Second quartile', 3: 'Third quartile', 4: 'Bottom quartile' };
  const starsFor = (p) => p >= 90 ? 5 : p >= 70 ? 4 : p >= 40 ? 3 : p >= 15 ? 2 : 1;
  const starHtml = (n, size = 'text-[13px]') => `<span class="${size} stars whitespace-nowrap" role="img" aria-label="${n} of 5 stars">${Array.from({ length: 5 }, (_, i) => `${starIcon(i < n)}`).join('')}</span>`;
  const qMeter = (qn) => `<div class="flex gap-1 mt-2" aria-hidden="true">${[4, 3, 2, 1].map(x => `<span class="h-2 flex-1 rounded-full ${x === qn ? (qn <= 2 ? 'bg-emerald-600 dark:bg-emerald-400' : 'bg-rose-500 dark:bg-rose-400') : 'bg-slate-200 dark:bg-slate-700'}"></span>`).join('')}</div><div class="flex justify-between text-[11px] fx-muted mt-0.5"><span>Bottom</span><span>Top</span></div>`;
  const q = (sorted, f) => { if (!sorted.length) return NaN; const p = (sorted.length - 1) * f, lo = Math.floor(p), hi = Math.ceil(p); return sorted[lo] + (sorted[hi] - sorted[lo]) * (p - lo); };
  function groupStats(k, d) {
    const list = groupList(d, k);
    if (!list.length) return null;
    const v = list.map(r => r.est).sort((a, b) => a - b);
    return { n: v.length, p10: q(v, 0.1), p25: q(v, 0.25), p50: q(v, 0.5), p75: q(v, 0.75), p90: q(v, 0.9), list };
  }

  // You, the indexes and the benchmark funds, best first: the same kind of rows as Past trades.
  const WHY = { none: 'Add holdings to see your own return here.', nodates: 'Add buy dates to your trades to see your own return here.', loading: 'Working out your return…', short: 'Your trades don’t go back far enough for this period.', new: 'Your trades are brand new. Your return shows up here in a few days.', noprice: 'Prices aren’t available right now. Try again in a minute.' };
  const points = (n) => `${Math.abs(n).toFixed(1)} point${Math.abs(n).toFixed(1) === '1.0' ? '' : 's'}`;
  function bench(d, me) {
    const box = $('ar-bench'), picked = find(d, A.sel), late = me.why === 'late', has = Number.isFinite(me.v);
    const you = (v, tip) => ({ cls: 'is-you', name: 'You', sub: 'Your portfolio', v, tip }), best = (rows) => rows.filter(x => Number.isFinite(x.v)).sort((a, b) => b.v - a.v);
    const index = (value) => INDEXES.map(([t, name]) => ({ cls: 'is-index', tag: 'Index', name, sub: `${t} fund`, v: value(t), tip: `The ${t} fund, which follows the ${name}` }));
    const others = best(index(t => indexReturn(t, A.period))), funds = d?.bench || [];
    [...funds, ...(picked && !funds.some(f => f.key === picked.key) ? [picked] : [])].forEach(f => others.push({ cls: exact(f.kind) ? 'is-member' : 'is-fund', tag: f.kind === 'fund' ? 'Fund' : GROUPS[f.kind].short, name: f.name, sub: f.kind === 'fund' ? f.meta?.manager || '' : exact(f.kind) ? `@${f.username}` : seat(f),
      v: f.est, est: !exact(f.kind), pick: `${f.kind}|${f.key}`, on: picked?.key === f.key, tip: exact(f.kind) ? 'Shared on their profile' : `Likely ${pct(f.low)} to ${pct(f.high)}${f.meta?.quarter ? `, from holdings reported for ${quarterName(f.meta.quarter)}` : ''}` }));
    // Too new for this period: you and the indexes since your first trade, above the list you'll join.
    const mine = late ? best([you(me.own, `Since your first trade on ${nearDay(me.from)}`), ...index(t => indexSince(t, me.from))]) : [];
    const rows = best(has ? [...others, you(me.v, 'The same return as on your Performance page')] : others);
    $('ar-bench-sub').textContent = late ? sinceWords(me, mine.find(x => x.name === 'S&P 500')?.v) : !has ? WHY[me.why] || '' : others.length ? `You’re ahead of ${others.filter(x => me.v > x.v).length} of ${others.length} over the ${A.period === 'YTD' ? 'year so far' : PERIOD_WORDS[A.period].replace(', per year', '')}.` : '';
    $('ar-bench-note').classList.toggle('hidden', !rows.some(x => x.est));
    const count = $('ar-bench-admin'); count.classList.toggle('hidden', !accountPlan.isAdmin || !d || d.sharing >= MEMBERS_TO_RANK);
    count.textContent = `Only you see this: members are compared with each other once ${MEMBERS_TO_RANK} share their performance. Now: ${d?.sharing || 0}.`;
    if (!others.length) { box.innerHTML = `<div class="py-10 text-center fx-muted">${A.indexLoading || !d ? 'Loading…' : 'Prices aren’t available right now. Try again in a minute.'}</div>`; A.benchKey = ''; return; }
    const key = `${A.period}:${rows.length}`, fresh = A.benchKey !== key, all = [...mine, ...rows]; A.benchKey = key; // bars only grow in when the list changed
    const list = (part, v, yr) => {
      const lo = Math.min(0, part[part.length - 1].v), hi = Math.max(0, part[0].v), span = hi - lo || 1, zero = -lo / span * 100;
      return `<div class="rt${fresh ? ' rt-in' : ''}" style="--zero:${zero.toFixed(2)}%">${part.map(x => {
        const len = Math.abs(x.v) / span * 100, gap = v - x.v;
        return `<${x.pick ? 'button type="button"' : 'div tabindex="0"'} class="rt-row ${x.cls}${x.on ? ' is-on' : ''}" data-i="${all.indexOf(x)}"${x.pick ? ` data-ar-bench="${esc(x.pick)}" aria-pressed="${Boolean(x.on)}"` : ''}>
          <span class="rt-name"><span class="rt-top"><b class="truncate">${esc(x.name)}</b>${x.tag ? `<span class="rt-tag">${x.tag}</span>` : ''}</span><span class="rt-sub">${esc(x.sub)}</span></span>
          <span class="rt-track" aria-hidden="true"><span class="rt-bar ${x.v >= 0 ? 'is-up' : 'is-down'}" style="left:${(x.v >= 0 ? zero : zero - len).toFixed(2)}%;width:${len.toFixed(2)}%"></span></span>
          <span class="rt-val"><b class="${x.v >= 0 ? 'fx-up' : 'fx-down'}">${x.est ? '≈' : ''}${pct(x.v)}${yr}</b><span class="rt-sub">${x.cls === 'is-you' || !Number.isFinite(v) ? '' : Math.abs(gap) < .05 ? 'Even with you' : `${Math.abs(gap).toFixed(1)} pts ${gap > 0 ? 'behind' : 'ahead of'} you`}</span></span></${x.pick ? 'button' : 'div'}>`;
      }).join('')}</div>`;
    };
    box.innerHTML = `${mine.length ? `${list(mine, me.own, '')}<div class="rt-join"><h4>${{ '3M': 'Past 3 months', YTD: 'This year', '1Y': 'Past year', '3Y': 'Past 3 years' }[A.period]}</h4><p class="fx-muted">${joinLine(me)}</p></div>` : ''}${list(rows, me.v, A.period === '3Y' ? '<i>/yr</i>' : '')}`;
    rowTip(box, '.rt-row', (el) => { const x = all[el.dataset.i]; return `<div class="font-semibold text-white">${esc(x.name)}</div><div class="text-slate-300 mt-0.5">${esc(x.tip)}</div>${x.pick && !x.on ? '<div class="text-slate-400 mt-0.5">Click to go head-to-head</div>' : ''}`; });
  }
  function sinceWords(me, spy) {
    const gap = me.own - spy, lead = !Number.isFinite(gap) ? 'Your return' : Math.abs(gap) < .05 ? 'You’re level with the S&P 500' : gap > 0 ? `You’re ${points(gap)} ahead of the S&P 500` : `The S&P 500 is ${points(gap)} ahead`;
    return `${lead} since your first trade on ${nearDay(me.from)}.`;
  }
  // When a new member joins this list, and the first one they join if that's sooner.
  function joinLine(me) {
    const first = ['3M', 'YTD'].filter(p => p !== A.period && joinsOn(me, p) < joinsOn(me, A.period)).sort((a, b) => joinsOn(me, a).localeCompare(joinsOn(me, b)))[0];
    return `Everyone here is measured over the whole period, so you join ${joinWords(me, A.period)}.${first ? ` ${coversPeriod(me.from, first, me.end) ? `Your trades already cover ${first}.` : `You can join ${first} sooner, ${joinWords(me, first)}.`}` : ''}`;
  }

  // The average well-known hedge fund next to the average member of Congress, every period at once.
  const VS = [['3M', '3 months'], ['YTD', 'This year'], ['1Y', '1 year'], ['3Y', '3 years']];
  function versus() {
    if (!A.versus) { A.versus = []; fundVsCongress().then(rows => { A.versus = rows; if (state.activeTab === 'arena') versus(); }); }
    const box = $('ar-versus'), of = (period, kind) => A.versus.find(r => r.period === period && r.kind === kind);
    const rows = VS.map(([k, label]) => ({ k, label, fund: of(k, 'fund'), congress: of(k, 'congress'), spy: spyReturn(k) })).filter(x => x.fund && x.congress);
    box.classList.toggle('hidden', !rows.length); if (!rows.length) return;
    const all = rows.flatMap(x => [x.fund.average, x.congress.average, x.spy]).filter(Number.isFinite), lo = Math.min(0, ...all), span = Math.max(0, ...all) - lo || 1, at = (v) => (v - lo) / span * 100;
    const lead = (x) => { const gap = Number((Number(x.fund.average.toFixed(1)) - Number(x.congress.average.toFixed(1))).toFixed(1)); return { gap: Math.abs(gap), who: gap > 0 ? 'fund' : gap < 0 ? 'congress' : '' }; };
    const pts = (n) => `${n.toFixed(1)} point${n === 1 ? '' : 's'}`, name = { fund: 'Hedge funds', congress: 'Congress' }, x = rows.find(r => r.k === A.period) || rows.at(-1), l = lead(x), span1 = { '3M': 'Over the past 3 months', YTD: 'So far this year', '1Y': 'Over the past year', '3Y': 'Over the past 3 years' }[x.k];
    const bar = (v, kind, yr) => `<span class="vs-line"><span class="vs-track"><i class="vs-bar is-${kind}${v < 0 ? ' is-down' : ''}" style="left:${at(Math.min(0, v)).toFixed(2)}%;width:${(Math.abs(v) / span * 100).toFixed(2)}%"></i></span><b>≈${pct(v)}${yr}</b></span>`;
    box.innerHTML = `<div class="flex flex-wrap items-start justify-between gap-x-6 gap-y-2"><div><h3 class="sec-title">Hedge funds vs Congress</h3>
        <p class="fx-muted mt-0.5">${span1}, ${l.who ? `the average ${l.who === 'fund' ? 'well-known hedge fund' : 'member of Congress'} is ahead by ${pts(l.gap)}${x.k === '3Y' ? ' a year' : ''}.` : 'both averages came out the same.'}</p></div>
        <div class="vs-key"><span><i class="is-fund"></i>Average hedge fund</span><span><i class="is-congress"></i>Average member of Congress</span>${rows.some(r => Number.isFinite(r.spy)) ? '<span><i class="is-spy"></i>S&amp;P 500</span>' : ''}</div></div>
      <ul class="vs-rows">${rows.map((r, i) => { const w = lead(r), yr = r.k === '3Y' ? '<small>/yr</small>' : ''; return `<li class="vs-row" tabindex="0" data-i="${i}"><span class="vs-name">${r.label}</span>
        <span class="vs-bars" style="--zero:${at(0).toFixed(2)}%">${bar(r.fund.average, 'fund', yr)}${bar(r.congress.average, 'congress', yr)}${Number.isFinite(r.spy) ? `<span class="vs-over" aria-hidden="true"><i class="vs-spy" style="left:${at(r.spy).toFixed(2)}%"></i></span>` : ''}</span>
        <span class="vs-lead">${w.who ? `${name[w.who]} <span class="fx-muted">+${w.gap.toFixed(1)}</span>` : 'Even'}</span></li>`; }).join('')}</ul>
      <p class="mt-3 text-[11px] fx-muted">≈ Estimates from public filings, which come out up to 45 days late: the US stocks ${fmtCount(x.fund.n)} well-known funds report owning, and the trades ${fmtCount(x.congress.n)} members of Congress report. A few big winners can lift an average. ${span1}, the middle fund made ${pct(x.fund.middle)} and the middle member ${pct(x.congress.middle)}${x.k === '3Y' ? ', per year' : ''}.</p>`;
    rowTip(box, '.vs-row', (el) => { const r = rows[el.dataset.i], line = (t, v, more) => `<div class="mt-0.5"><span class="text-slate-300">${t}</span> <b class="text-white">${v}</b>${more ? ` <span class="text-slate-400">${more}</span>` : ''}</div>`; return `<div class="font-semibold text-white">${r.label}${r.k === '3Y' ? ', per year' : ''}</div>${line('Hedge funds', `≈${pct(r.fund.average)}`, `the middle one ${pct(r.fund.middle)}`)}${line('Congress', `≈${pct(r.congress.average)}`, `the middle one ${pct(r.congress.middle)}`)}${Number.isFinite(r.spy) ? line('S&amp;P 500', pct(r.spy)) : ''}`; }, { tap: true });
  }

  function cards(d, me) {
    const per = ORDER.filter(k => A.groups.has(k)).map(k => { const st = groupStats(k, d); return { k, st, r: st ? rank(me.v, st.list) : null }; }).filter(x => x.r);
    const gCards = per.map(({ k, st, r }) => {
      const qn = quartileOf(r.mid);
      const range = Math.round(r.low) === Math.round(r.mid) ? `${Math.round(r.mid)}%` : `${Math.round(r.low)}–${Math.round(r.mid)}%`;
      return `<div class="fx-card p-4"><div class="flex items-center justify-between gap-2"><span class="text-[11px] fx-muted">vs ${k === 'fund' ? A.style !== 'all' ? esc(STYLE_FIELD[A.style]) : 'all tracked funds' : { congress: 'Congress', members: 'Folio members' }[k]}</span><span class="text-[11px] fx-muted">median ${pct(st.p50)}</span></div><div class="text-xl font-bold font-mono mt-1 ${qn <= 2 ? 'fx-up' : 'fx-down'}">${QWORD[qn]}</div><div class="text-[11px] fx-muted mt-0.5">You beat ${range} of ${st.n}</div>${qMeter(qn)}</div>`;
    });
    const extra = pro() ? '' : `<div class="fx-card p-4 sm:col-span-2 flex flex-wrap items-center justify-between gap-3"><div class="min-w-0 flex-1 basis-60"><div class="flex items-center gap-2"><span class="font-semibold text-slate-900 dark:text-white">Compare with every hedge fund</span><span class="text-[11px] font-semibold px-1.5 py-0.5 rounded bg-slate-900/[.06] dark:bg-white/10 text-slate-700 dark:text-slate-200">Pro</span></div><p class="mt-0.5 fx-muted">Every hedge fund Folio tracks, by style, with rankings and star ratings.</p></div><button type="button" data-ar-cta="pro" class="fx-chip">See Pro</button></div>`;
    $('ar-cards').innerHTML = [...gCards, extra].join('');
  }

  // Strip plot of the selected groups: whiskers 10th-90th percentile, box the middle half, a dot per entry (Pro).
  function chart(d, me, spy) {
    const el = $('ar-chart');
    const rows = ORDER.filter(k => A.groups.has(k)).map(k => ({ k, label: GROUPS[k].label, tag: GROUPS[k].est, st: groupStats(k, d) })).filter(r => r.st);
    const vals = rows.flatMap(r => r.st.list.map(x => x.est)).sort((a, b) => a - b);
    if (!vals.length) { el.innerHTML = `<div class="py-10 text-center fx-muted">No one matches these filters.</div>`; $('ar-legend').innerHTML = ''; return; }
    const C = palette();
    let lo = q(vals, 0.02), hi = q(vals, 0.98);
    [me.v, spy].forEach(v => { if (Number.isFinite(v)) { lo = Math.min(lo, v); hi = Math.max(hi, v); } });
    const padX = Math.max(2, (hi - lo) * 0.06); lo -= padX; hi += padX;
    const W = Math.max(300, el.clientWidth || 600), narrow = W < 560;
    const M = { l: narrow ? 12 : 150, r: 16, t: 34, b: 28 }, rowH = narrow ? 70 : 62;
    const H = M.t + rows.length * rowH + M.b;
    const x = d3.scaleLinear().domain([lo, hi]).range([M.l, W - M.r]);
    const clampX = (v) => x(Math.max(lo, Math.min(hi, v)));
    const svg = d3.create('svg').attr('width', W).attr('height', H).attr('viewBox', `0 0 ${W} ${H}`).style('font-family', 'inherit').style('font-size', '11px');
    const ticks = x.ticks(narrow ? 5 : 8);
    svg.append('g').selectAll('line').data(ticks).join('line').attr('x1', t => x(t)).attr('x2', t => x(t)).attr('y1', M.t - 6).attr('y2', H - M.b).attr('stroke', C.grid).attr('stroke-width', t => t === 0 ? 1.5 : 1);
    svg.append('g').selectAll('text').data(ticks).join('text').attr('x', t => x(t)).attr('y', H - 10).attr('text-anchor', 'middle').attr('fill', C.muted).text(t => `${t > 0 ? '+' : ''}${t}%`);
    const hash = (str) => [...String(str)].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);
    const pts = [], bands = [];
    rows.forEach((r, i) => {
      const y0 = M.t + i * rowH, mid = y0 + (narrow ? 40 : rowH / 2), st = r.st;
      const g = svg.append('g');
      const lab = svg.append('g').attr('class', 'ar-lab').attr('stroke', C.ring).attr('stroke-width', 4).attr('stroke-linejoin', 'round').attr('paint-order', 'stroke');
      lab.append('text').attr('x', narrow ? M.l : M.l - 12).attr('y', narrow ? y0 + 12 : mid + 4).attr('text-anchor', narrow ? 'start' : 'end').attr('fill', C.text).attr('font-weight', 600).text(r.label);
      lab.append('text').attr('x', narrow ? M.l + r.label.length * 6.4 + 6 : M.l - 12).attr('y', narrow ? y0 + 12 : mid + 18).attr('text-anchor', narrow ? 'start' : 'end').attr('fill', C.muted).text(`${st.n}${r.tag ? ' · estimates' : ''}`);
      g.append('line').attr('x1', clampX(st.p10)).attr('x2', clampX(st.p90)).attr('y1', mid).attr('y2', mid).attr('stroke', C.med).attr('stroke-opacity', 0.45).attr('stroke-width', 1.5);
      g.append('rect').attr('x', clampX(st.p25)).attr('y', mid - 14).attr('width', Math.max(2, clampX(st.p75) - clampX(st.p25))).attr('height', 28).attr('rx', 4).attr('fill', C.box);
      g.append('line').attr('x1', clampX(st.p50)).attr('x2', clampX(st.p50)).attr('y1', mid - 14).attr('y2', mid + 14).attr('stroke', C.med).attr('stroke-width', 2);
      bands.push({ y0, y1: y0 + rowH, st, label: r.label });
      st.list.forEach(v => { const jy = ((hash(v.key) % 1000) / 1000 - 0.5) * 20; pts.push({ ...v, cx: clampX(v.est), cy: mid + jy, out: v.est < lo || v.est > hi }); });
    });
    const range = svg.append('line').attr('stroke', C.med).attr('stroke-width', 2).attr('stroke-linecap', 'round').style('display', 'none');
    svg.append('g').selectAll('circle').data(pts).join('circle').attr('cx', p => p.cx).attr('cy', p => p.cy).attr('r', p => A.sel && A.sel.kind === p.kind && A.sel.key === p.key ? 5.5 : 3.5)
      .attr('fill', p => A.sel && A.sel.kind === p.kind && A.sel.key === p.key ? C.them : C.dot).attr('fill-opacity', p => p.out ? 0.3 : 0.6).attr('stroke', C.ring).attr('stroke-width', 1);
    const line = (v, color, dash, label, top) => {
      if (!Number.isFinite(v)) return;
      svg.append('line').attr('x1', x(v)).attr('x2', x(v)).attr('y1', M.t - 8).attr('y2', H - M.b).attr('stroke', color).attr('stroke-width', 2).attr('stroke-dasharray', dash || null);
      const tx = Math.max(M.l + 30, Math.min(W - M.r - 30, x(v)));
      svg.append('text').attr('x', tx).attr('y', top).attr('text-anchor', 'middle').attr('fill', color).attr('font-weight', 700).text(label);
    };
    const close = Number.isFinite(me.v) && Number.isFinite(spy) && Math.abs(x(me.v) - x(spy)) < 90;
    line(spy, C.spy, '4 3', `S&P 500 ${pct(spy)}`, close ? 12 : 22);
    line(me.v, C.you, null, `You ${pct(me.v)}`, close ? 26 : 22);
    svg.selectAll('.ar-lab').raise();
    const tip = document.createElement('div');
    tip.className = 'chart-tip hidden absolute pointer-events-none z-10 px-2.5 py-1.5 rounded-lg text-[11px] bg-slate-900 text-white shadow-lg';
    const place = (px, py) => { tip.classList.remove('hidden'); tip.style.left = `${Math.min(W - 200, Math.max(0, px + 10))}px`; tip.style.top = `${py - 46}px`; };
    svg.append('rect').attr('x', 0).attr('y', 0).attr('width', W).attr('height', H).attr('fill', 'transparent').style('cursor', pts.length ? 'pointer' : 'default')
      .on('mousemove', (ev) => {
        const [mx, my] = d3.pointer(ev);
        let best = null, bd = 144;
        for (const p of pts) { const dd = (p.cx - mx) ** 2 + (p.cy - my) ** 2; if (dd < bd) { bd = dd; best = p; } }
        if (best) {
          const est = !exact(best.kind) && best.high > best.low;
          range.style('display', est ? null : 'none').attr('x1', clampX(best.low)).attr('x2', clampX(best.high)).attr('y1', best.cy).attr('y2', best.cy);
          tip.innerHTML = `<div class="font-semibold">${esc(best.name)}</div><div class="font-mono">${pct(best.est)}${est ? ` <span class="opacity-70">(${pct(best.low)} to ${pct(best.high)})</span>` : ''}</div>`;
          return place(best.cx, best.cy);
        }
        range.style('display', 'none');
        const b = bands.find(r => my >= r.y0 && my < r.y1);
        if (!b || pts.length) { tip.classList.add('hidden'); return; }
        tip.innerHTML = `<div class="font-semibold">${esc(b.label)}</div><div class="font-mono">Middle half ${pct(b.st.p25)} to ${pct(b.st.p75)}</div><div class="font-mono opacity-70">Median ${pct(b.st.p50)}</div>`;
        place(mx, b.y0 + rowH / 2);
      })
      .on('click', (ev) => {
        const [mx, my] = d3.pointer(ev);
        let best = null, bd = 144;
        for (const p of pts) { const dd = (p.cx - mx) ** 2 + (p.cy - my) ** 2; if (dd < bd) { bd = dd; best = p; } }
        if (best) select(best.kind, best.key);
      })
      .on('mouseleave', () => { tip.classList.add('hidden'); range.style('display', 'none'); });
    el.replaceChildren(svg.node(), tip);
    $('ar-legend').innerHTML = `${pts.length ? `<span class="inline-flex items-center gap-1.5"><svg width="10" height="10"><circle cx="5" cy="5" r="3.5" fill="${C.dot}" fill-opacity=".6"/></svg>One entry</span>` : ''}<span class="inline-flex items-center gap-1.5"><svg width="22" height="10"><line x1="0" x2="22" y1="5" y2="5" stroke="${C.med}" stroke-opacity=".45" stroke-width="1.5"/><rect x="5" width="12" height="10" rx="2" fill="${C.box}"/><line x1="11" x2="11" y1="0" y2="10" stroke="${C.med}" stroke-width="2"/></svg>Middle half · median · 10th–90th</span><span class="inline-flex items-center gap-1.5"><svg width="14" height="10"><line x1="7" x2="7" y1="0" y2="10" stroke="${C.you}" stroke-width="2"/></svg>You</span><span class="inline-flex items-center gap-1.5"><svg width="14" height="10"><line x1="7" x2="7" y1="0" y2="10" stroke="${C.spy}" stroke-width="2" stroke-dasharray="3 2"/></svg>S&amp;P 500</span>`;
  }

  // ---- Leaderboard: the whole field in one list, with star ratings ----
  function field(d) { return ORDER.filter(k => A.groups.has(k)).flatMap(k => groupList(d, k)); }
  function withStars(list) {
    const v = list.map(r => r.est).sort((a, b) => a - b), n = v.length;
    const below = (x) => { let lo = 0, hi = n; while (lo < hi) { const m = (lo + hi) >> 1; if (v[m] < x) lo = m + 1; else hi = m; } return lo; };
    return list.map(r => ({ ...r, pctile: n > 1 ? below(r.est) / (n - 1) * 100 : 50 })).map(r => ({ ...r, stars: starsFor(r.pctile) }));
  }
  // The dates every return on the board covers, e.g. "Past year · Dec 18, 2025 – Dec 18, 2026".
  function boardSpan() {
    const from = A.period === '3M' ? shiftDate(TODAY_STR, { months: -3 }) : A.period === 'YTD' ? `${TODAY_STR.slice(0, 4)}-01-01`
      : A.period === '3Y' ? shiftDate(TODAY_STR, { years: -3 }) : shiftDate(TODAY_STR, { years: -1 });
    const f = (iso) => new Date(iso + 'T12:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
    const words = { '3M': 'Past 3 months', YTD: 'This year', '1Y': 'Past year', '3Y': 'Past 3 years, yearly rate' }[A.period] || A.period;
    const dates = `${f(from)} – ${f(TODAY_STR)}`;
    return { label: `${words} · ${dates}`, dates };
  }
  function board(d, me) {
    const many = A.groups.size > 1;
    const full = withStars(field(d)).sort((a, b) => b.est - a.est);
    const qs = A.search.trim().toLowerCase();
    const list = qs ? full.filter(r => `${r.name} ${r.username || ''} ${r.meta?.manager || ''} ${r.meta?.state || ''}`.toLowerCase().includes(qs)) : full;
    const anyEst = list.some(r => !exact(r.kind));
    const span = boardSpan();
    $('ar-board-span').textContent = span.label;
    $('ar-board-span').title = span.dates;
    $('ar-board-note').classList.toggle('hidden', !anyEst);
    $('ar-board-head').innerHTML = `<tr><th class="py-2 pr-2 w-10">#</th><th class="py-2 px-2">Name</th><th class="py-2 px-2 hidden sm:table-cell">Rating</th><th class="py-2 px-2 text-right">${A.period === '3Y' ? 'Return per year' : 'Return'}</th>${anyEst ? '<th class="py-2 px-2 hidden lg:table-cell" title="Estimates from public filings land somewhere in this range">Likely range</th>' : ''}<th class="py-2 pl-2 hidden md:table-cell">Details</th></tr>`;
    if (!list.length) { $('ar-board').innerHTML = `<tr><td colspan="6" class="py-8 text-center fx-muted">${qs ? 'No one matches that search.' : 'No one matches these filters.'}</td></tr>`; $('ar-board-more').classList.add('!hidden'); return; }
    const meta = (r) => r.kind === 'congress' ? `${esc(seat(r))} · ${r.meta?.trades || 0} trades`
      : r.kind === 'fund' ? [r.meta?.manager ? esc(r.meta.manager) : '', styleOf(r) ? `<span title="${esc(STYLE_HINT[styleOf(r)] || '')}">${esc(STYLES[styleOf(r)] || '')}</span>${r.meta?.cub ? ' <span title="' + esc(STYLE_HINT.cub) + '">(Tiger cub)</span>' : ''}` : '', r.meta?.size?.size ? `${fmtUsdShort(r.meta.size.size)} in hedge funds` : '', r.meta?.quarter ? `Holdings as of ${quarterName(r.meta.quarter)}` : ''].filter(Boolean).join(' · ')
      : `@${esc(r.username)}`;
    const badge = (k) => many ? `<span class="ml-1 text-[11px] font-semibold px-1.5 py-0.5 rounded bg-slate-500/10 text-slate-600 dark:text-slate-300">${GROUPS[k].short}</span>` : '';
    const party = (r) => r.kind === 'congress' && r.meta?.party ? ` <span class="text-[11px] fx-muted">(${esc(r.meta.party[0])})</span>` : '';
    const rows = list.map((r, i) => ({ r, i }));
    let meAt = -1;
    if (Number.isFinite(me.v) && !qs) { meAt = list.findIndex(r => r.est < me.v); if (meAt < 0) meAt = list.length; rows.splice(meAt, 0, { me: true }); }
    const limit = A.all ? rows.length : 25;
    const youPct = Number.isFinite(me.v) && full.length ? full.filter(r => r.est < me.v).length / full.length * 100 : null;
    const isSel = (r) => A.sel && A.sel.kind === r.kind && A.sel.key === r.key;
    $('ar-board').innerHTML = rows.filter((x, j) => j < limit || x.me).map((x, j) => x.me
      ? `<tr class="bg-emerald-500/10"><td class="py-2 pr-2 font-mono fx-muted">${meAt + 1}</td><td class="py-2 px-2 font-bold text-emerald-700 dark:text-emerald-300">You</td><td class="py-2 px-2 hidden sm:table-cell">${youPct == null ? '' : starHtml(starsFor(youPct))}</td><td class="py-2 px-2 text-right font-mono font-bold ${me.v >= 0 ? 'fx-up' : 'fx-down'}">${pct(me.v)}${perYr()}</td>${anyEst ? '<td class="py-2 px-2 hidden lg:table-cell"></td>' : ''}<td class="py-2 pl-2 hidden md:table-cell fx-muted">Your portfolio</td></tr>`
      : `<tr data-ar-pick="${x.r.kind}|${esc(x.r.key)}" class="cursor-pointer ${isSel(x.r) ? 'bg-slate-500/10' : 'hover:bg-slate-50/80 dark:hover:bg-slate-800/40'}"><td class="py-2 pr-2 font-mono fx-muted">${x.i + 1 + (meAt >= 0 && meAt <= x.i ? 1 : 0)}</td><td class="py-2 px-2">${x.r.username ? `<span class="inline-block align-middle mr-2">${avatarImg(x.r.username, 'w-6 h-6')}</span>` : ''}<span class="font-semibold text-slate-900 dark:text-white">${esc(x.r.name)}</span>${x.r.username ? ` ${trustTag(x.r.username, 'icon')}` : ''}${party(x.r)}${badge(x.r.kind)}<span class="sm:hidden block">${starHtml(x.r.stars, 'text-[11px]')}</span></td><td class="py-2 px-2 hidden sm:table-cell">${starHtml(x.r.stars)}</td><td class="py-2 px-2 text-right font-mono font-semibold ${x.r.est >= 0 ? 'fx-up' : 'fx-down'}">${!exact(x.r.kind) ? '<span class="fx-muted font-normal text-[11px]">≈</span>' : ''}${pct(x.r.est)}${perYr()}</td>${anyEst ? `<td class="py-2 px-2 hidden lg:table-cell">${exact(x.r.kind) ? `<span class="fx-muted text-[11px]">${x.r.verified ? 'brokerage match' : 'typed in'}</span>` : `<span class="fx-muted font-mono text-[11px] whitespace-nowrap" title="Somewhere between these, most likely ${pct(x.r.est)}">${pct(x.r.low, 0)} to ${pct(x.r.high, 0)}${perYr()}</span>`}</td>` : ''}<td class="py-2 pl-2 hidden md:table-cell fx-muted truncate max-w-[16rem]">${meta(x.r)}</td></tr>`).join('');
    $('ar-board-more').classList.toggle('!hidden', A.all || rows.length <= 25);
    $('ar-board-more').textContent = `Show all ${fmtCount(list.length)}`;
  }

  // ---- Head-to-head: you against one entry ----
  function find(d, sel) { return sel ? [...(d?.[sel.kind] || []), ...(sel.kind === 'fund' ? d?.bench || [] : [])].find(r => r.key === sel.key) || null : null; }
  function select(kind, key) {
    A.sel = A.sel && A.sel.kind === kind && A.sel.key === key ? null : { kind, key };
    const r = find(A.data[A.period], A.sel);
    A.vs = r?.radar ? 'them' : A.vs === 'them' ? 'spy' : A.vs;
    render();
    if (kind === 'fund' && A.sel) window.folioCI?.loadWatch?.().then(() => render());
    if (A.sel) $('ar-h2h').scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }
  function h2h(d, me) {
    const box = $('ar-h2h');
    const r = find(d, A.sel);
    if (!r) { box.classList.add('hidden'); box.innerHTML = ''; return; }
    const full = withStars(field(d)), them = full.find(x => x.kind === r.kind && x.key === r.key); // no field, no stars
    const youPct = Number.isFinite(me.v) && full.length ? full.filter(x => x.est < me.v).length / full.length * 100 : null;
    const est = !exact(r.kind) && r.high > r.low;
    const verdict = me.why === 'late' ? `Your trades start ${nearDay(me.from)}. You can go head-to-head over this period ${joinWords(me, A.period)}.` : !Number.isFinite(me.v) ? 'Add dated trades to get your return for this period.'
      : est ? (me.v > r.high ? 'You\'re ahead, even at the top of their likely range.' : me.v < r.low ? 'They\'re ahead, even at the bottom of their likely range.' : 'Too close to call: your return sits inside their likely range.')
      : me.v > r.est ? `You're ahead by ${(me.v - r.est).toFixed(1)} points.` : me.v < r.est ? `They're ahead by ${(r.est - me.v).toFixed(1)} points.` : 'Dead even.';
    const side = (title, sub, v, extra, stars) => `<div class="flex-1 min-w-0"><div class="text-[11px] fx-muted truncate">${sub}</div><div class="font-semibold text-slate-900 dark:text-white truncate">${title}</div><div class="text-2xl font-bold font-mono mt-1 ${v == null ? 'fx-muted' : v >= 0 ? 'fx-up' : 'fx-down'}">${pct(v)}${v != null && A.period === '3Y' ? '<span class="text-sm font-normal fx-muted">/yr</span>' : ''}</div><div class="text-[11px] fx-muted mt-0.5">${extra}</div><div class="mt-1">${stars == null ? '' : starHtml(stars)}</div></div>`;
    const following = r.kind === 'fund' && window.folioCI?.isFollowing?.(r.key);
    const link = exact(r.kind) ? `<button type="button" data-ar-open="user" class="fx-chip">Open profile</button>` : r.kind === 'congress' && !String(r.key).startsWith('name:') ? `<button type="button" data-ar-open="congress" class="fx-chip">See their trades</button>`
      : r.kind === 'fund' ? `<button type="button" data-ar-open="follow" class="fx-chip" title="${window.folioCI?.isPro?.() ? 'Get an alert when this fund reports new holdings' : 'Hedge fund alerts are part of Pro'}">${following ? '✓ Following' : 'Follow for hedge fund alerts'}</button>` : '';
    const mine = isRival(r), rival = signedIn() && window.folioMonth.known() ? `<button type="button" data-ar-open="rival" aria-pressed="${mine}" class="fx-chip">${mine ? 'Your rival' : 'Make them my rival'}</button>` : '';
    box.innerHTML = `<div class="flex flex-wrap items-center justify-between gap-2"><h3 class="sec-title">Head-to-head, ${PERIOD_WORDS[A.period]}</h3><div class="flex flex-wrap gap-2">${link}${rival}<button type="button" data-ar-open="clear" class="fx-chip">Clear</button></div></div>
      <div class="mt-3 flex items-stretch gap-4">${side('You', 'Your portfolio', me.v, `S&amp;P 500 ${pct(spyReturn(A.period))}`, youPct == null ? null : starsFor(youPct))}<div class="w-px bg-slate-200 dark:bg-slate-700"></div>${side(esc(r.name), GROUPS[r.kind].short, r.est, est ? `Likely ${pct(r.low)} to ${pct(r.high)}` : exact(r.kind) ? `@${esc(r.username)}` : 'Estimate', them?.stars)}</div>
      <p class="mt-3 font-medium text-slate-800 dark:text-slate-100">${verdict}</p>
      ${exact(r.kind) ? `<p class="mt-1 fx-muted">${r.radar ? 'Their traits are drawn on your trait chart in blue.' : 'They haven\'t published traits yet.'}</p>` : ''}
      ${r.kind === 'fund' && styleOf(r) ? `<p class="mt-2"><span class="px-1.5 py-0.5 rounded bg-slate-500/10 text-slate-700 dark:text-slate-200 font-semibold">${esc(STYLES[styleOf(r)])}</span>${r.meta?.cub ? ' <span class="px-1.5 py-0.5 rounded bg-slate-500/10 text-slate-700 dark:text-slate-200 font-semibold">Tiger cub</span>' : ''} <span class="fx-muted">${esc(STYLE_HINT[styleOf(r)] || '')}.</span></p>` : ''}
      ${spans(r)}${r.kind === 'fund' ? fundSize(r) : ''}${r.kind === 'fund' ? `<p class="mt-2 text-[11px] fx-muted">${FUND_NOTE}</p>` : ''}${r.kind === 'fund' || r.kind === 'congress' ? followers(r) : ''}`;
    box.classList.remove('hidden');
  }

  // Past year next to 3 years per year, for you and them.
  function spans(r) {
    const row = (k) => {
      const them = find(A.data[k], A.sel), you = myReturn(k).v;
      if (!A.data[k]) load(k);
      const cell = (v, est) => v == null ? '<span class="fx-muted">n/a</span>' : `<span class="font-mono font-semibold ${v >= 0 ? 'fx-up' : 'fx-down'}">${est ? '≈' : ''}${pct(v)}${k === '3Y' ? '<span class="font-normal fx-muted">/yr</span>' : ''}</span>`;
      return `<tr><td class="py-1 pr-3 fx-muted">${k === '3Y' ? '3 years, per year' : 'Past year'}</td><td class="py-1 px-3 text-right">${cell(you)}</td><td class="py-1 pl-3 text-right">${!A.data[k] ? '<span class="fx-muted">…</span>' : cell(them?.est ?? null, them && !exact(r.kind))}</td></tr>`;
    };
    return `<table class="mt-3 text-xs"><thead><tr class="text-[11px] fx-muted"><th class="pr-3 text-left font-medium">1Y vs 3Y</th><th class="px-3 text-right font-medium">You</th><th class="pl-3 text-right font-medium">${esc(r.name)}</th></tr></thead><tbody>${row('1Y')}${row('3Y')}</tbody></table>`;
  }
  // Form ADV size: gross asset value of the adviser's hedge funds, and how it changed.
  function fundSize(r) {
    const z = r.meta?.size;
    if (!z?.size) return '';
    const when = new Date(`${z.filed}T12:00:00Z`).toLocaleDateString(undefined, { month: 'short', year: 'numeric' });
    const g = (v, yrs) => v == null ? '' : `<span class="font-mono ${v >= 0 ? 'fx-up' : 'fx-down'}">${pct(v)}/yr</span> over ${yrs}`;
    const growth = [g(z.g1, 'the past year'), g(z.g3, '3 years')].filter(Boolean).join(', ');
    return `<div class="mt-3 rounded-lg border border-slate-200 dark:border-slate-700/80 px-3 py-2 text-xs">
      <div><span class="font-semibold text-slate-900 dark:text-white">${fmtUsdShort(z.size)}</span> <span class="fx-muted">in hedge funds (gross assets, Form ADV, ${esc(when)})</span></div>
      ${growth ? `<div class="mt-0.5">Fund size grew ${growth}.</div>` : ''}
      <div class="mt-1 fx-muted">Size growth includes money investors put in or took out and borrowing, so it isn't a return.</div></div>`;
  }

  // Groups with something in them: Congress once the daily estimates are in, and every fund for Pro.
  const present = (d) => d ? ORDER.filter(k => d[k].length) : [];
  function controls() {
    const d = A.data[A.period], on = present(d);
    if (!pro()) PRO_GROUPS.forEach(g => A.groups.delete(g));
    if (on.length && !on.some(k => A.groups.has(k))) A.groups = new Set(on);
    $('ar-field').classList.toggle('hidden', !on.length); $('ar-field').classList.toggle('flex', Boolean(on.length));
    ['ar-land', 'ar-board-card'].forEach(id => $(id).classList.toggle('hidden', !on.length));
    document.querySelectorAll('#ar-field [data-g]').forEach(b => { const g = b.dataset.g, lock = !pro() && PRO_GROUPS.includes(g); b.setAttribute('aria-pressed', String(A.groups.has(g))); b.dataset.locked = String(lock); b.classList.toggle('!hidden', !lock && !on.includes(g)); });
    $('ar-sub').classList.toggle('hidden', !A.groups.has('congress') || !on.includes('congress'));
    // Fund styles, with how many funds are in each (styles arrive with the daily estimates).
    const funds = A.data[A.period]?.fund || [];
    const count = (k) => funds.filter(r => k === 'cub' ? r.meta?.cub : styleOf(r) === k).length;
    const avail = Object.keys(STYLES).filter(k => count(k));
    $('ar-fsub').classList.toggle('hidden', !A.groups.has('fund') || !pro() || !avail.length);
    if (A.style !== 'all' && funds.length && !avail.includes(A.style)) A.style = 'all';
    $('ar-style').innerHTML = `<option value="all">All fund styles (${funds.length})</option>${avail.map(k => `<option value="${k}" title="${esc(STYLE_HINT[k])}">${esc(STYLES[k])} (${count(k)})</option>`).join('')}`;
    $('ar-style').value = A.style;
    const r = find(A.data[A.period], A.sel);
    const opts = [['spy', 'S&P 500'], ...(r?.radar ? [['them', r.name]] : []), ['none', 'Nothing']];
    if (!opts.some(o => o[0] === A.vs)) A.vs = 'spy';
    $('ar-vs').innerHTML = opts.map(([v, l]) => `<button type="button" data-v="${v}" aria-pressed="${A.vs === v}" class="max-w-[9rem] truncate">${esc(l)}</button>`).join('');
  }

  function render() {
    if (!$('panel-arena')) return;
    load(A.period); window.folioMonth.load(); drawRival();
    let me = myReturn(A.period);
    // Until a period is picked, open on the longest one your trades cover, so you're in the list from the start.
    if (!A.picked && me.why === 'late') {
      const fits = longestPeriod(me, ['1Y', 'YTD', '3M']);
      if (fits) { A.period = fits; pressGroup($('ar-period'), fits); load(fits); me = myReturn(fits); }
    }
    const d = A.data[A.period], spy = spyReturn(A.period);
    controls();
    const tr = traits();
    const C = palette();
    const r = find(d, A.sel);
    const vs = A.vs === 'them' && r?.radar ? { levels: r.radar, color: C.them, name: r.name } : A.vs === 'spy' && tr ? { levels: Object.fromEntries(TRAITS.map(t => [t.k, tr.T[t.k]?.bench])), color: C.spy, name: 'S&P' } : null;
    radar(tr, vs);
    bench(d, me);
    versus();
    cards(d, me);
    h2h(d, me);
    loadFollows();
    popular(d);
    if (present(d).length) { chart(d, me, spy); board(d, me); }
  }

  function planChanged() { A.gen++; A.data = {}; A.sel = null; A.follows = null; A.groups = new Set(pro() ? ORDER : ['congress', 'members']); if (state.activeTab === 'arena') render(); }

  function bind() {
    const seg = (id, fn) => $(id).addEventListener('click', (e) => { const b = e.target.closest('[data-v]'); if (!b) return; pressGroup(e.currentTarget, b.dataset.v); fn(b.dataset.v); render(); });
    seg('ar-period', (v) => { A.period = v; A.picked = true; A.all = false; });
    seg('ar-vs', (v) => { A.vs = v; });
    $('ar-field').addEventListener('click', (e) => {
      const b = e.target.closest('[data-g]'); if (!b) return;
      const g = b.dataset.g;
      if (!pro() && PRO_GROUPS.includes(g)) return window.showToast('Comparing with every tracked hedge fund is part of Pro.', 'info', { label: 'See Pro', run: () => window.switchTab('membership') });
      if (A.groups.has(g)) { if (A.groups.size > 1) A.groups.delete(g); } else A.groups.add(g);
      A.all = false; render();
    });
    $('ar-chamber').addEventListener('change', (e) => { A.chamber = e.target.value; render(); });
    $('ar-party').addEventListener('change', (e) => { A.party = e.target.value; render(); });
    $('ar-style').addEventListener('change', (e) => { A.style = e.target.value; A.all = false; render(); });
    let st = null;
    $('ar-search').addEventListener('input', (e) => { clearTimeout(st); st = setTimeout(() => { A.search = e.target.value; A.all = false; render(); }, 120); });
    $('ar-board-more').addEventListener('click', () => { A.all = true; render(); });
    $('ar-popular').addEventListener('click', (e) => {
      const b = e.target.closest('[data-ar-pop]'); if (!b) return;
      const [kind, ...rest] = b.dataset.arPop.split('|'), key = rest.join('|');
      if (!pro() && PRO_GROUPS.includes(kind)) return window.showToast('Comparing with every tracked hedge fund is part of Pro.', 'info', { label: 'See Pro', run: () => window.switchTab('membership') });
      if (!find(A.data[A.period], { kind, key })) return window.showToast('No estimate for them in this period yet.');
      A.groups.add(kind);
      if (!A.sel || A.sel.kind !== kind || A.sel.key !== key) select(kind, key);
    });
    $('ar-board').addEventListener('click', (e) => { const row = e.target.closest('[data-ar-pick]'); if (!row) return; const [kind, ...rest] = row.dataset.arPick.split('|'); select(kind, rest.join('|')); });
    $('ar-h2h').addEventListener('click', (e) => {
      const b = e.target.closest('[data-ar-open]'); if (!b) return;
      const r = find(A.data[A.period], A.sel);
      if (b.dataset.arOpen === 'clear') { A.sel = null; if (A.vs === 'them') A.vs = 'spy'; return render(); }
      if (!r) return;
      if (b.dataset.arOpen === 'user') return window.openMember(r.username);
      if (b.dataset.arOpen === 'rival') return isRival(r) ? showRival() : pickRival(r.kind, r.key);
      if (b.dataset.arOpen === 'follow') return window.folioCI.toggleFund(r.key, r.name).then(() => { A.follows = null; render(); });
      window.folioCI.openMember(r.key, r.name); window.scrollTo(0, 0);
    });
    $('ar-cards').addEventListener('click', (e) => { if (e.target.closest('[data-ar-cta]')) window.switchTab('membership'); });
    // Pointing at a trait row picks out its wedge, the other way round from focusTrait.
    const wedge = (e) => { const k = e.type === 'pointerleave' ? null : e.target.closest('[data-trait-row]')?.dataset.traitRow; document.querySelectorAll('#ar-radar .tr-wedge').forEach(w => w.classList.toggle('is-dim', Boolean(k) && w.dataset.trait !== k)); };
    ['pointerover', 'pointerleave'].forEach(n => $('ar-traits').addEventListener(n, wedge));
    $('ar-bench').addEventListener('click', (e) => { const b = e.target.closest('[data-ar-bench]'); if (!b) return; const [kind, ...rest] = b.dataset.arBench.split('|'); select(kind, rest.join('|')); });
    let t = null;
    window.addEventListener('resize', () => { clearTimeout(t); t = setTimeout(() => { if (state.activeTab === 'arena') render(); }, 150); });
  }
  // A published set of trait levels ({ ret: 4, ... }) in the shape radar() draws.
  function fromLevels(levels) {
    const T = {};
    TRAITS.forEach(t => { const v = Number(levels?.[t.k]); T[t.k] = Number.isFinite(v) && v > 0 ? { level: Math.max(0, Math.min(5, Math.round(v))) } : null; });
    const lv = TRAITS.map(t => T[t.k]?.level).filter(Number.isFinite);
    if (!lv.length) return null;
    const top = TRAITS.filter(t => T[t.k]).sort((a, b) => T[b.k].level - T[a.k].level)[0];
    const spread = Math.max(...lv) - Math.min(...lv);
    return { T, overall: lv.reduce((x, v) => x + v, 0) / lv.length, archetype: lv.length >= 5 && spread <= 1 ? 'All-rounder' : ARCHETYPE[top.k], strongest: top.label };
  }

  // ---- Public profiles: traits stored with the published snapshot (sc.traits, or levels only in sc.radar) ----
  // Compact form for the snapshot: level, S&P level and the short value line per trait.
  function compact(asOf = null) {
    const tr = traits(asOf);
    if (!tr) return null;
    const out = {};
    TRAITS.forEach(t => { const x = tr.T[t.k]; if (x) out[t.k] = { l: x.level, ...(Number.isFinite(x.bench) ? { b: x.bench } : {}), v: String(x.value || '').slice(0, 60) }; });
    return Object.keys(out).length ? out : null;
  }
  function fromSnapshot(sc) {
    const c = sc?.traits && typeof sc.traits === 'object' ? sc.traits : null;
    const tr = fromLevels(c ? Object.fromEntries(Object.entries(c).map(([k, x]) => [k, x?.l])) : sc?.radar);
    if (!tr) return null;
    if (c) TRAITS.forEach(t => { if (tr.T[t.k] && c[t.k]) Object.assign(tr.T[t.k], { bench: Number(c[t.k].b), value: String(c[t.k].v || '') }); });
    return tr;
  }
  function memberCard(sc, who, vsPick = 'spy') {
    const tr = fromSnapshot(sc);
    if (!tr) return '';
    const hasBench = TRAITS.some(t => Number.isFinite(tr.T[t.k]?.bench));
    const vs = hasBench && vsPick === 'spy' ? Object.fromEntries(TRAITS.map(t => [t.k, tr.T[t.k]?.bench])) : null;
    tr.fromProfile = true;
    const asOf = /^\d{4}-\d{2}-\d{2}$/.test(sc.asOf || '') && sc.asOf < TODAY_STR ? new Date(`${sc.asOf}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : '';
    return `<div class="fx-card p-5 sm:p-6 text-xs mt-4">
      <div class="flex flex-wrap items-start justify-between gap-3">
        <div><h2 class="sec-title">${esc(who)}’s portfolio traits</h2>
          <p class="mt-0.5 fx-muted">${tr.archetype ? `<span class="font-semibold text-slate-900 dark:text-white">${esc(tr.archetype)}</span>${tr.archetype === 'All-rounder' ? ' · well balanced' : ` · strongest at ${esc(tr.strongest)}`}` : 'Scored out of 5'}</p></div>
        ${hasBench ? `<div class="flex items-center gap-2"><span class="fx-muted">Outline</span><div class="fx-seg" role="group" aria-label="Outline on the chart">${[['spy', 'S&P 500'], ['none', 'Nothing']].map(([v, l]) => `<button type="button" data-member-traits-vs="${v}" aria-pressed="${vsPick === v}">${l}</button>`).join('')}</div></div>` : ''}
      </div>
      <div class="mt-3 flex justify-center"><div id="member-traits-radar" class="w-full max-w-[340px] flex justify-center" role="img" aria-label="Six portfolio traits, each scored out of 5"></div></div>
      <ul class="tr-list mt-4 sm:grid-cols-2">${traitRows(tr, vs, 'S&P')}</ul>${vs ? `<p class="mt-2 fx-muted flex items-center gap-1.5">${traitKey('S&P 500’s level')}</p>` : ''}
      <p class="mt-4 fx-muted">Scored from the 12 months up to ${asOf ? `${asOf}, the date of the portfolio shown on this profile` : 'the portfolio shown on this profile'}, so it can differ from what they hold today.</p>
    </div>`;
  }
  function drawMember(el, sc, vsPick = 'spy') {
    const tr = fromSnapshot(sc);
    if (!el || !tr) return;
    const levels = vsPick === 'spy' ? Object.fromEntries(TRAITS.map(t => [t.k, tr.T[t.k]?.bench])) : null;
    radar(tr, levels ? { levels, color: palette().spy } : null, el, false);
  }
  // Profile badge: the trait chart drawn into any element, plus the words around it.
  function badge(el, levels) {
    const tr = fromLevels(levels);
    radar(tr, null, el, false);
    return tr ? { archetype: tr.archetype, strongest: tr.strongest, overall: tr.overall, list: TRAITS.map(t => ({ k: t.k, label: t.label, level: tr.T[t.k]?.level ?? null })) } : null;
  }
  return { render, bind, planChanged, field: () => A.data[A.period], traits: () => traits()?.levels || null, compact, memberCard, drawMember, badge, starsFor, starHtml };
})();
window.folioArena.bind();
window.folioArena.planChanged(); // the plan is usually known before this file loads
