// ---- First page: how the top Pro players did over the past year, next to the top hedge funds Folio tracks ----
// Both numbers are the average of the group's top 25% (group_tops() in 20270228000000_group_tops.sql), so one unusual year
// doesn't speak for everyone. Nobody is named here: names are on the leaderboard, which it opens. Every number is live.
// Without a Pro member who qualifies (or before the database has group_tops()), the section stays as it was.
// Members of Congress stay out of it: this box is about Pro, and their reports may not be used to sell anything.
const GROUP_TOPS = { top: ['Top Pro players', 'Average of the top 25%'], all: ['Pro members', 'On average'], one: ['Pro member', ''] };
const groupTops = (period) => supabaseClient.rpc('group_tops', { p_period: period }).then(r => r.error ? [] : r.data || [], () => []);
const spotlight = { asked: false };
async function loadSpotlight() {
  if (spotlight.asked || !supabaseClient) return; spotlight.asked = true;
  const tops = await groupTops('1Y'), pro = tops.find(t => t.kind === 'pro'), fund = tops.find(t => t.kind === 'fund');
  const el = document.getElementById('wl-spot'); if (!el || !(Number(pro?.ret) > 0) || !GROUP_TOPS[pro.who]) return;
  const [name, how] = GROUP_TOPS[pro.who], late = pro.as_of && Date.now() - Date.parse(`${pro.as_of}T12:00:00`) > 8 * 864e5;   // a quarterly or delayed profile shows an earlier year
  el.innerHTML = `<button type="button" data-spot><span class="min-w-0 flex-1"><b>${name}</b>${how ? `<small>${how}</small>` : ''}</span><strong>${signPct(Number(pro.ret))}</strong></button>
    ${fund ? `<dl><div><dt>Top hedge funds we track</dt><dd>${signPct(Number(fund.ret))}</dd></div></dl>` : ''}
    <small>Past year${late ? `, up to ${pro.who === 'one' ? 'their' : 'each member’s'} last report` : ''}.${fund ? ` Funds are ${pro.who === 'top' ? 'averaged the same way' : 'the average of their top 25%'}, estimated from public filings.` : ''} Past returns don’t predict future ones.</small>`;
  el.classList.remove('hidden');
}
document.addEventListener('click', (e) => { if (e.target.closest?.('[data-spot]')) { window.switchTab('leaderboard'); window.scrollTo(0, 0); } });
