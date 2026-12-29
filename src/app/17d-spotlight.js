// ---- How the top Pro players did over the past year, next to the top free members and the top hedge funds ----
// Every number is the average of the group's top 25% (group_tops() in 20270228000000_group_tops.sql), so one unusual year
// doesn't speak for everyone. Nobody is named here: names are on the leaderboard, which it opens. Every number is live.
// Without a Pro member who qualifies, that part stays away.
// Members of Congress stay out of it: this is about Pro, and their reports may not be used to sell anything.
const GROUP_TOPS = { pro: { top: 'Top Pro players', all: 'Pro members', one: 'Pro member' }, free: { top: 'Top free members', all: 'Free members' } };
const topsAsked = new Map();   // period -> { at, got }
// confirmed: only results on the Returns board, not every return members share.
function groupTops(period, confirmed = false) {
  const key = `${period}|${confirmed}`, had = topsAsked.get(key); if (had && Date.now() - had.at < 60e3) return had.got;
  const got = supabaseClient.rpc('group_tops', { p_period: period, ...(confirmed && { p_confirmed: true }) }).then(r => r.error ? [] : r.data || [], () => []);
  topsAsked.set(key, { at: Date.now(), got });
  return got;
}
// Free members count next to Pro only when both are measured the same way: the top 25% of each, or everyone in each.
function proFree(tops) {
  const pro = tops.find(t => t.kind === 'pro'), free = tops.find(t => t.kind === 'free');
  return { pro: pro && GROUP_TOPS.pro[pro.who] ? pro : null, free: free && GROUP_TOPS.free[free.who] && (!pro || (free.who === 'top') === (pro.who === 'top')) ? free : null };
}
// A quarterly or delayed profile shows an earlier year.
const topsLate = (t) => t.as_of && Date.now() - Date.parse(`${t.as_of}T12:00:00`) > 8 * 864e5;

// ---- What members are building: the part of the first page between Foo and the funds ----
// The Pro members' past year as a line next to the S&P 500, and what members did lately. first_page() makes it from public profiles only
// (20270318000000_first_page.sql). Each half shows only when it has something real to say.
const LATELY_MIN = 3;   // a shorter list would look like nobody's here
const pickArt = (cls, d) => `<span class="lt-art ${cls}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"/></svg></span>`;
// One thing members did, as { art, text }, or null when this version of the site doesn't know it.
const LATELY = {
  trade: (w, who) => ({ art: w.s === 'sell' ? pickArt('is-sell', 'M7 7l10 10M17 9v8H9') : pickArt('is-buy', 'M7 17 17 7M9 7h8v8'), text: `${who()} ${w.s === 'sell' ? 'sold' : 'bought'} <button type="button" data-now-stock="${escapeHtml(w.t)}">${escapeHtml(w.t)}</button>` }),
  report: (w, who, n) => ({ art: pickArt('', 'M7 3.5h7l4 4V20.5H7zM14 3.5v4h4M10 12h5M10 16h5'), text: `${who()}${n > 1 ? '’' : '’s'} ${w.q ? quarterLabel(w.p) : new Date(`${w.p}T12:00:00Z`).toLocaleDateString('en-US', { month: 'long', timeZone: 'UTC' })} report${n > 1 ? 's are' : ' is'} out` }),
  badge: (w, who) => BADGE_BY_ID[w.id] ? { art: badgeArt(w.id, { size: 42 }), text: `${w.id === FOUNDING ? `${who('new ')} got` : `${who()} earned`} the <b>${escapeHtml(BADGE_BY_ID[w.id].name)}</b> badge` } : null,
  item: (w, who, n) => /^[a-z]+$/.test(w.slot) && /^[a-z0-9_]+$/.test(w.id) ? { art: `<img src="avatar/items/one/${w.slot}-${w.id}.webp?v=18" alt="" width="44" height="44" loading="lazy" decoding="async" />`, text: `${who()} got their Foo something new: <button type="button" data-wl-foo>${escapeHtml(w.name)}</button>` } : null
};
function latelyHtml(got) {
  const rows = (got.lately || []).map(x => {
    const n = Number(x.n) || 1, said = LATELY[x.kind]?.(x.what || {}, (more = '') => `${n > 1 ? `${fmtCount(n)} ` : 'A '}${more}${x.pro ? 'Pro ' : ''}member${n > 1 ? 's' : ''}`, n);
    return said && { ...said, when: timeAgo(x.at) };
  }).filter(Boolean);
  if (rows.length < LATELY_MIN) return '';
  const c = got.coins, more = Number(got.pro_only) || 0;
  if (c) rows.push({ art: coinIcon('lt-coin'), text: `${Number(c.winners) === 1 ? 'A member' : `${fmtCount(c.winners)} members`} got <b>${fmtCount(c.coins)} Coins</b>${Number(c.winners) === 1 ? '' : ' each'} for ${new Date(`${c.month}T12:00:00Z`).toLocaleDateString('en-US', { month: 'long', timeZone: 'UTC' })}’s leaderboard` });
  if (more) rows.push({ art: pickArt('is-pro', VIS_ICONS.lock), text: `${fmtCount(more)} more trade${more === 1 ? '' : 's'} that only Pro members can see` });
  const fresh = Date.now() - Date.parse(got.lately[0].at) < 864e5;
  return `<div class="lately"><h3>${fresh ? '<i aria-hidden="true"></i>' : ''}Lately on Folio</h3><ol>${rows.map((r, i) => `<li style="--i:${i}"><i>${r.art}</i><span>${r.text}</span>${r.when ? `<small>${r.when}</small>` : ''}</li>`).join('')}</ol>
    ${Number(got.joined) ? `<p>${fmtCount(got.joined)} investors joined in the past 30 days.</p>` : ''}</div>`;
}
// The points of the line, for the chart and for the note that follows the mouse. [days before the last one, Pro %, S&P 500 %]
const yearPoints = (y) => (y?.line || []).map(([ago, p, b]) => ({ date: new Date(Date.parse(`${y.to}T12:00:00Z`) - ago * 864e5), p: Number(p), b: b == null ? null : Number(b) }));
const YEAR_W = 600, YEAR_H = 190;
function proYearHtml(got) {
  const { pro, free } = proFree(got.tops || []), fund = (got.tops || []).find(t => t.kind === 'fund'); if (!(Number(pro?.ret) > 0)) return '';
  const y = got.year, pts = yearPoints(y), sp = y?.sp == null ? null : Number(y.sp), gap = sp == null ? 0 : r1(r1(Number(pro.ret)) - r1(sp)), best = pro.who === 'top';
  const title = { one: 'A Pro member’s past year', all: 'Pro members’ past year', top: 'Top Pro players’ past year' }[pro.who], how = { all: 'On average', top: 'Average of the top 25%' }[pro.who];
  const s = pts.length > 2 ? sparkPath(pts, YEAR_W, YEAR_H, 10) : null, day = (d) => d.toLocaleDateString('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' });
  const ahead = free && Number(free.ret) < Number(pro.ret);   // the leaderboard shows both either way
  const others = [ahead && [`${GROUP_TOPS.free[free.who]}${best ? '' : ', on average'}`, signPct(Number(free.ret))], fund && ['Top hedge funds we track', `≈${signPct(Number(fund.ret))}`]].filter(Boolean);
  return `<div class="yr"><div class="yr-card"><p class="yr-who">${title}${how ? `<small>${how}</small>` : ''}</p>
      <div class="yr-top"><strong>${signPct(Number(pro.ret))}</strong>${sp == null ? '' : `<span>${gap > 0 ? `<b>${fmtPoints(gap)} ahead</b> of the S&amp;P&nbsp;500` : 'over the same days'}<small><i aria-hidden="true"></i>S&amp;P 500 ${signPct(sp)}</small></span>`}</div>
      ${s ? `<div class="yr-plot" role="img" aria-label="A line from 0% in ${day(pts[0].date)} to ${signPct(Number(pro.ret))}${sp == null ? '' : `, next to ${signPct(sp)} for the S&amp;P 500`}"><svg viewBox="0 0 ${YEAR_W} ${YEAR_H}" preserveAspectRatio="none" aria-hidden="true"><path class="yr-fill" d="${s.area}"/><path class="yr-zero" d="M0 ${s.zeroY.toFixed(1)}H${YEAR_W}"/>${s.bench ? `<path class="yr-index" d="${s.bench}"/>` : ''}<path class="yr-line" d="${s.line}"/></svg></div>
      <p class="yr-days" aria-hidden="true"><span>${day(pts[0].date)}</span><span>${topsLate({ as_of: y.to }) ? day(pts.at(-1).date) : 'Now'}</span></p>` : ''}
      ${others.length ? `<dl>${others.map(([name, v]) => `<div><dt>${name}</dt><dd>${v}</dd></div>`).join('')}</dl>` : ''}</div>
    <p class="yr-note">Worked out by Folio from saved trades and closing prices, dividends included${topsLate(pro) ? `, up to ${pro.who === 'one' ? 'their' : 'each member’s'} last report` : ''}.${fund ? ` Funds are ${best ? '' : 'the average of the top 25%, '}estimated from public filings, without dividends.` : ''} Past returns don’t predict future ones.</p></div>`;
}
function membersNowHtml(got) {
  const year = proYearHtml(got || {}), lately = latelyHtml(got || {}); if (!year && !lately) return '';
  return `<div class="now-head"><h2>What members are building</h2><p>${year ? 'Members save their trades and Folio works out the real return. Here’s how it’s going.' : 'Real trades, badges and new looks for Foo, from members who share them.'}</p></div>
    ${year}${lately}<div class="now-acts"><button type="button" data-now-start class="btn btn-main btn-lg">Start yours</button>${SHOW_RANKS ? '<button type="button" data-spot class="fx-link">See the leaderboard</button>' : ''}</div>`;
}
// The day and both numbers next to the mouse or finger.
function followYear(plot, got) {
  const pts = yearPoints(got.year), s = sparkPath(pts, YEAR_W, YEAR_H, 10), about = got.year.from === got.year.to ? '' : 'About ', who = got.tops.find(t => t.kind === 'pro').who === 'one' ? 'Pro member' : 'Pro members';
  const tip = document.createElement('div'), at = document.createElement('i'); tip.className = 'folio-chart-tip'; at.className = 'yr-at'; tip.hidden = at.hidden = true; plot.append(at, tip);
  const hide = () => { tip.hidden = at.hidden = true; };
  const move = (e) => {
    const box = plot.getBoundingClientRect(), x = (e.clientX - box.left) / box.width * YEAR_W, d = pts.reduce((a, b) => Math.abs(s.X(b.date) - x) < Math.abs(s.X(a.date) - x) ? b : a), left = s.X(d.date) / YEAR_W;
    tip.innerHTML = `<div class="font-semibold">${about}${d.date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' })}</div><div>${who} ${signPct(d.p)}</div>${d.b == null ? '' : `<div class="fx-muted">S&amp;P 500 ${signPct(d.b)}</div>`}`;
    tip.hidden = at.hidden = false; at.style.left = `${left * 100}%`; at.style.setProperty('--y', `${s.Y(d.p) / YEAR_H * 100}%`);
    tip.style.left = `${Math.max(0, Math.min(left * box.width + (left > .6 ? -tip.offsetWidth - 14 : 14), box.width - tip.offsetWidth))}px`;
  };
  plot.addEventListener('pointermove', move); plot.addEventListener('pointerdown', move); plot.addEventListener('pointerleave', hide);
}
const membersNow = { asked: false };
async function loadMembersNow() {
  if (membersNow.asked || !supabaseClient) return; membersNow.asked = true;
  // A database without first_page() yet still knows the groups.
  const got = await supabaseClient.rpc('first_page').then(r => r.error ? null : r.data, () => null) || { tops: await groupTops('1Y') };
  const el = document.getElementById('wl-now'), html = membersNowHtml(got); if (!el || !html) return;
  el.innerHTML = html; el.classList.remove('hidden'); el.classList.toggle('is-one', !(el.querySelector('.yr') && el.querySelector('.lately')));
  const plot = el.querySelector('.yr-plot'); if (plot) followYear(plot, got);
}
document.addEventListener('click', (e) => {
  const at = (sel) => e.target.closest?.(sel), go = (tab) => { window.switchTab(tab); window.scrollTo(0, 0); };
  if (at('[data-spot]')) go('leaderboard'); else if (at('[data-wl-foo]')) go('avatar'); else if (at('[data-now-stock]')) window.openStock(at('[data-now-stock]').dataset.nowStock); else if (at('[data-now-start]')) document.getElementById('wl-start').click();
});
// The same comparison on the Membership page, for anyone without Pro. Only while Pro is ahead.
async function loadProTops() {
  const el = document.getElementById('pro-tops'), skip = () => isPro() || (accountPlan.user && accountPlan.status === 'loading'); if (!el || !supabaseClient) return;
  const { pro, free } = skip() ? {} : proFree(await groupTops('1Y')), show = !skip() && free && pro && pro.who !== 'one' && Number(pro.ret) > 0 && Number(free.ret) < Number(pro.ret);
  el.classList.toggle('hidden', !show); if (!show) return;
  const best = pro.who === 'top', line = (name, v, cls) => `<div class="${cls}"><dt>${name}</dt><dd>${signPct(Number(v))}</dd></div>`;
  el.innerHTML = `<dl>${line(GROUP_TOPS.pro[pro.who], pro.ret, 'is-pro')}${line(GROUP_TOPS.free[free.who], free.ret, '')}</dl>
    <p>Past year${topsLate(pro) || topsLate(free) ? ', up to each member’s last report' : ''}, ${best ? 'the average of each group’s top 25%' : 'on average'}. Folio works out every return from saved trades. Past returns don’t predict future ones.${SHOW_RANKS ? ' <button type="button" data-page="leaderboard" class="fx-link">See the leaderboard</button>' : ''}</p>`;
}
