// ---- Studio: do members come back? Who joins, who returns and who is active, from the visits Folio already counts ----
const studioStay = { data: null, at: 0, loading: false, error: '', by: 'day' };
// "45%". Never 100% while someone is missing, or 0% while someone came back.
const shareOf = ([all, some]) => !all ? '—' : some === all ? '100%' : !some ? '0%' : `${Math.min(99, Math.max(1, Math.round(some / all * 100)))}%`;
const countOf = (n, one, many = `${one}s`) => `${fmtCount(n)} ${n === 1 ? one : many}`;

async function loadStudioStay(force = false) {
  if (studioStay.loading || (!force && Date.now() - studioStay.at < 60_000)) return;
  studioStay.loading = true;
  const { data, error } = await studioRpc('admin_retention', {}).then(r => r, e => ({ error: e || {} }));
  const ok = !error && data?.path;
  Object.assign(studioStay, { loading: false, at: Date.now(), data: ok ? data : studioStay.data,
    error: ok ? '' : error?.code === 'PGRST202' ? STUDIO_LATER : 'These numbers didn’t load. Press Refresh to try again.' });
  if (state.activeTab !== 'studio') return;
  if (studioArea === 'retention') renderStudioStay(); else if (studioArea === 'overview') renderStudioOverview();
}

// From joining to staying: each line is a share of everyone who joined before today.
function stayPath({ path }) {
  const line = (name, n, back) => `<li class="beat-row${back ? ' is-ahead' : ''}" style="--w:${path.joined ? (n / path.joined).toFixed(3) : 0}"><span><b>${name}</b></span><strong><i>${fmtCount(n)}</i> ${shareOf([path.joined, n])}</strong></li>`;
  return `<ol class="beat">${line('Joined', path.joined)}${line('Confirmed their email', path.confirmed)}${line('Added a stock', path.stock)}${line('Came back another day', path.back, true)}${line('Back in the past 7 days', path.recent, true)}</ol>`;
}
// The same question for two kinds of members at a time. A pair without anyone on one side says nothing, so it isn't there.
function stayGroups({ groups: g }) {
  const line = (name, [all, back]) => `<li><span>${name}</span><i>${fmtCount(back)} of ${fmtCount(all)}</i><b>${shareOf([all, back])}</b></li>`;
  const pairs = [['Added a stock', g.stock, 'No stock yet', g.none], ['Came with a friend’s link', g.friend, 'Came on their own', g.own]].filter(p => p[1][0] && p[3][0]);
  return pairs.length ? `<div class="stay-who"><h3>Who comes back</h3>${pairs.map(([a, x, b, y]) => `<ul>${line(a, x)}${line(b, y)}</ul>`).join('')}</div>` : '';
}
// One row for each week people joined in, and how many of them opened Folio again in each week after that.
function stayWeeks(d) {
  const all = d.everyone || [], weeks = Math.max(4, all.findLastIndex(Boolean) + 1), cols = [...Array(weeks).keys()];
  const cell = (pair, k, who) => pair ? `<td style="--a:${(pair[1] / pair[0]).toFixed(3)}" title="${fmtCount(pair[1])} of ${fmtCount(pair[0])} ${who} came back in week ${k + 1}"><span>${shareOf(pair)}</span></td>` : '<td><span class="sr-only">Not known yet</span></td>';
  const until = (w) => { const a = new Date(`${w}T12:00:00`), b = new Date(a); b.setDate(a.getDate() + 6); return `${studioDate(w)} – ${b.getMonth() === a.getMonth() ? b.getDate() : b.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}`; };
  const row = (name, n, pairs, who, cls = '') => `<tr${cls}><th scope="row">${name}</th><td class="stay-n">${fmtCount(n)}</td>${cols.map(k => cell(pairs[k], k, who)).join('')}</tr>`;
  return `<table class="stay-weeks"><thead><tr><th scope="col">Joined</th><th scope="col">Members</th>${cols.map(k => `<th scope="col">Week ${k + 1}</th>`).join('')}</tr></thead>
    <tbody>${row('Everyone', d.members, all, 'members', ' class="is-all"')}${d.joined.map(j => row(until(j.week), j.members, j.weeks, `who joined ${until(j.week)}`)).join('')}</tbody></table>`;
}

function renderStudioStay() {
  const el = document.getElementById('studio-stay'), d = studioStay.data;
  if (!d) {
    if (!studioStay.at) loadStudioStay();
    el.innerHTML = `<div class="fx-card p-8 text-center text-sm ${studioStay.error && studioStay.error !== STUDIO_LATER ? 'text-rose-600 dark:text-rose-400' : 'fx-muted'}">${studioStay.error || 'Loading…'}</div>`;
    return;
  }
  if (Date.now() - studioStay.at > 60_000) loadStudioStay();
  const { path: p, active: a } = d, by = studioStay.by, rows = by === 'day' ? d.by_day : d.by_week, since = d.counted && studioDate(d.counted);
  const change = (now, before, word) => !d.members ? '' : `${shareOf([d.members, now])} of members${before == null ? '' : ` · ${now === before ? 'same as' : `${fmtCount(Math.abs(now - before))} ${now > before ? 'more' : 'fewer'} than`} the ${word} before`}`;
  const seg = (key, text) => `<button type="button" data-stay-by="${key}" aria-pressed="${by === key}">${text}</button>`, avg = (key) => { const n = d3.mean(rows.length > 1 ? rows.slice(0, -1) : rows, r => r[key]) || 0; return n < 10 ? String(Math.round(n * 10) / 10) : fmtCount(Math.round(n)); };
  el.innerHTML = `${studioStay.error ? `<p role="status" class="text-xs text-rose-600 dark:text-rose-400">${studioStay.error}</p>` : ''}
    <section class="fx-card p-5"><h2 class="sec-title">Do members come back?</h2>
      ${p.joined ? `<p class="stay-say"><b>${shareOf([p.joined, p.back])}</b> came back on a later day.</p>
      <p class="fx-muted text-xs">${p.joined === 1 ? 'Only one person joined before today.' : `${fmtCount(p.back)} of the ${fmtCount(p.joined)} people who joined before today.`}${d.new_today ? ` ${countOf(d.new_today, 'more person', 'more people')} joined today.` : ''}</p>
      <div class="stay-two">${stayPath(d)}${stayGroups(d)}</div>` : `<p class="fx-muted text-sm mt-1">${d.new_today ? `${countOf(d.new_today, 'person', 'people')} joined today. Tomorrow you’ll see whether they came back.` : 'Nobody has joined yet. The numbers start the day after someone does.'}</p>`}
    </section>
    <div class="grid grid-cols-2 lg:grid-cols-4 gap-3">
      ${studioTile('Active today', fmtCount(a.today), 'Members, so far')}
      ${studioTile('Active in the past 7 days', fmtCount(a.week), change(a.week, a.week_before, 'week'))}
      ${studioTile('Active in the past 30 days', fmtCount(a.month), change(a.month, a.month_before, '30 days'))}
      ${studioTile('Days a week', a.days == null || !a.week ? '—' : (a.days / a.week).toFixed(1), a.days == null ? 'Starts after a full week of visits' : 'How often an active member opens Folio')}
    </div>
    <section class="fx-card p-5"><div class="flex flex-wrap items-center justify-between gap-x-4 gap-y-2"><h2 class="sec-title">Who opens Folio</h2><div role="group" aria-label="Show" data-seg-key="stay-by" class="fx-seg">${seg('day', 'By day')}${seg('week', 'By week')}</div></div>
      ${rows.length ? `<div class="stay-keys"><span><i class="is-member"></i>Members, logged in</span><span><i></i>Visitors, not logged in</span></div>
      <div id="studio-stay-chart" class="relative h-[200px]"></div>
      <p class="fx-muted text-xs mt-2">An average ${by}: ${avg('members')} members and ${avg('visitors')} visitors.</p>` : '<p class="fx-muted text-xs mt-2">No visits counted yet.</p>'}
    </section>
    ${d.members ? `<section class="fx-card p-5"><h2 class="sec-title">Do they keep coming back?</h2>
      ${d.everyone?.some(Boolean) ? `<p class="fx-muted text-xs mt-0.5 mb-3">The share who opened Folio again, by the week they joined. Week 1 is the 7 days after the day someone joined. Blank weeks aren’t over yet${since ? `, or were before visits were counted (${since})` : ''}.</p>
      ${stayWeeks(d)}` : `<p class="fx-muted text-xs mt-0.5">How many of the people who joined still open Folio, week by week. The first numbers take a week or two${since ? `: visits are counted since ${since}` : ''}.</p>`}</section>` : ''}
    <details class="sg-more fx-card p-5 text-xs"><summary><h2 class="sec-title">How this is counted</h2><span class="fx-link shrink-0 sg-shut">Open</span><span class="fx-link shrink-0 sg-open">Close</span></summary>
      <ul class="stay-how">
        <li><b>Active</b> means a member opened Folio while logged in, once or many times that day. People stay logged in, so nobody has to type a password to count.</li>
        <li><b>One person counts once</b>, also on a phone and a computer. A visitor who isn’t logged in counts once in each browser.</li>
        <li><b>Your own accounts are left out${d.left_out > 1 ? ` (${fmtCount(d.left_out)})` : ''}</b>: admins, the same mailbox with a “+” in the address, and accounts only ever used in an admin’s browser.</li>
        <li><b>Not in here</b>: accounts that were deleted. Browsers that ask not to be tracked only count on the day of their last log-in.</li>
        <li>Folio adds this up from visits it already counts. It shows totals, never who.</li>
      </ul></details>`;
  const box = document.getElementById('studio-stay-chart'); if (!box) return;
  const when = (r) => by === 'day' ? studioDate(r.day) : `Week of ${studioDate(r.day)}`, now = rows[rows.length - 1].day;
  drawDailyBars(box, rows, 'members', r => `<div class="font-semibold">${when(r)}${r.day === now ? ', so far' : ''}</div><div class="stay-tip"><i class="is-member"></i>${countOf(r.members, 'member')}</div><div class="stay-tip"><i></i>${countOf(r.visitors, 'visitor')}</div>`, 'visitors');
}
document.getElementById('studio-stay').addEventListener('click', (e) => {
  const by = e.target.closest('[data-stay-by]')?.dataset.stayBy; if (!by || by === studioStay.by) return;
  studioStay.by = by; renderStudioStay(); document.querySelector(`[data-stay-by="${by}"]`)?.focus();
});
