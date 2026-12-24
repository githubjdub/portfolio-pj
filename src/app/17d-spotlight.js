// ---- How the top Pro players did over the past year, next to the top free members and the top hedge funds ----
// Every number is the average of the group's top 25% (group_tops() in 20270228000000_group_tops.sql), so one unusual year
// doesn't speak for everyone. Nobody is named here: names are on the leaderboard, which it opens. Every number is live.
// Without a Pro member who qualifies (or before the database has group_tops()), the first page stays as it was.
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
const spotlight = { asked: false };
async function loadSpotlight() {
  if (spotlight.asked || !supabaseClient) return; spotlight.asked = true;
  const tops = await groupTops('1Y'), { pro, free } = proFree(tops), fund = tops.find(t => t.kind === 'fund');
  const el = document.getElementById('wl-spot'); if (!el || !(Number(pro?.ret) > 0)) return;
  const best = pro.who === 'top', how = { top: 'Average of the top 25%', all: 'On average' }[pro.who];
  const ahead = free && Number(free.ret) < Number(pro.ret);   // the leaderboard shows both either way
  const lines = [ahead && [`${GROUP_TOPS.free[free.who]}${best ? '' : ', on average'}`, free.ret], fund && ['Top hedge funds we track', fund.ret]].filter(Boolean);
  el.innerHTML = `<button type="button" data-spot><span class="min-w-0 flex-1"><b>${GROUP_TOPS.pro[pro.who]}</b>${how ? `<small>${how}</small>` : ''}</span><strong>${signPct(Number(pro.ret))}</strong></button>
    ${lines.length ? `<dl>${lines.map(([name, v]) => `<div><dt>${name}</dt><dd>${signPct(Number(v))}</dd></div>`).join('')}</dl>` : ''}
    <small>Past year${topsLate(pro) ? `, up to ${pro.who === 'one' ? 'their' : 'each member’s'} last report` : ''}.${best && lines.length ? ' Each group is averaged the same way.' : ''}${fund ? ` Funds are ${best ? '' : 'the average of their top 25%, '}estimated from public filings.` : ''} Past returns don’t predict future ones.</small>`;
  el.classList.remove('hidden');
}
document.addEventListener('click', (e) => { if (e.target.closest?.('[data-spot]')) { window.switchTab('leaderboard'); window.scrollTo(0, 0); } });
// The same comparison on the Membership page, for anyone without Pro. Only while Pro is ahead.
async function loadProTops() {
  const el = document.getElementById('pro-tops'), skip = () => isPro() || (accountPlan.user && accountPlan.status === 'loading'); if (!el || !supabaseClient) return;
  const { pro, free } = skip() ? {} : proFree(await groupTops('1Y')), show = !skip() && free && pro && pro.who !== 'one' && Number(pro.ret) > 0 && Number(free.ret) < Number(pro.ret);
  el.classList.toggle('hidden', !show); if (!show) return;
  const best = pro.who === 'top', line = (name, v, cls) => `<div class="${cls}"><dt>${name}</dt><dd>${signPct(Number(v))}</dd></div>`;
  el.innerHTML = `<dl>${line(GROUP_TOPS.pro[pro.who], pro.ret, 'is-pro')}${line(GROUP_TOPS.free[free.who], free.ret, '')}</dl>
    <p>Past year${topsLate(pro) || topsLate(free) ? ', up to each member’s last report' : ''}, ${best ? 'the average of each group’s top 25%' : 'on average'}. Folio works out every return from saved trades. Past returns don’t predict future ones. <button type="button" data-page="leaderboard" class="fx-link">See the leaderboard</button></p>`;
}
