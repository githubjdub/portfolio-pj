// ---- Studio: do members come back? Who joins, who returns and who is active, from the visits Folio already counts ----
const studioStay = { data: null, at: 0, loading: false, error: '', by: 'day' };
// "45%". Never 100% while someone is missing, or 0% while someone came back.
const shareOf = ([all, some]) => !all ? '—' : some === all ? '100%' : !some ? '0%' : `${Math.min(99, Math.max(1, Math.round(some / all * 100)))}%`;
const countOf = (n, one, many = `${one}s`) => `${fmtCount(n)} ${n === 1 ? one : many}`;

async function loadStudioStay(force = false) {
  if (studioStay.loading || (!force && Date.now() - studioStay.at < 60_000)) return;
  studioStay.loading = true;
  const [{ data, error }, cuts, daily] = await Promise.all([studioRpc('admin_retention', {}).then(r => r, e => ({ error: e || {} })), ...['admin_tours', 'admin_daily'].map(f => supabaseClient.rpc(f).then(r => r.data, () => null)), needPage('tour').catch(() => {})]);   // the tours' own steps say where people stop
  const ok = !error && data?.path;
  Object.assign(studioStay, { loading: false, at: Date.now(), data: ok ? { ...data, cuts, daily } : studioStay.data,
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

// ---- What brings them back, what they use and what the ones who stay do first. All totals, from the same visits ----
const CAME_BY = { direct: 'On their own', alert: 'A notification', email: 'An email', recap: 'The weekly recap', home: 'Their home screen', tab: 'A tab they left open', share: 'A shared link', friend: 'A friend’s invite', search: 'A search', site: 'Another website' };
const PAGE_KINDS = { avatar: 'Foo', arena: 'The Arena', stock: 'Stock pages', u: 'Members’ pages', v: 'Portfolios behind a code', p: 'Posts', item: 'Foo’s items' };
const FIRST_DID = { stock: 'Added a stock', five: 'Added 5 or more stocks', import: 'Brought in a file or screenshot', watch: 'Followed a stock, a fund or a member of Congress', follow: 'Followed another member', push: 'Turned on notifications', recap: 'Turned on the weekly recap', post: 'Shared a trade',
  talk: 'Voted or commented', syndicate: 'Joined a syndicate', gift: 'Opened a gift', share: 'Shared a card or their page', invite: 'Invited a friend', tour: 'Finished a tour with Foo', checklist: 'Finished Foo’s checklist', daily: 'Collected daily Coins', look: 'Looked up a stock', signals: 'Looked at what Congress, insiders or funds traded', performance: 'Looked at Performance', leaderboard: 'Looked at the leaderboard',
  arena: 'Went to the Arena', avatar: 'Opened their Foo', feed: 'Looked at people they follow' };
const WHY_LEFT = { trying: 'Were only trying it out', effort: 'Too much work to keep up to date', missing: 'Something they need is missing', confusing: 'Hard to understand', wrong: 'Numbers looked wrong', privacy: 'Privacy', another: 'Use something else', other: 'Another reason' };
const pageKind = (page) => PAGE_KINDS[page] || pageName(page);
// Two shares are only told apart when chance would rarely do it (about 1 time in 80), with at least five members on each side.
const farApart = ([, a, x, b, y]) => { const p = (x + y) / (a + b), s = Math.sqrt(p * (1 - p) * (1 / a + 1 / b)); return Math.min(a, b) >= 5 && s > 0 && Math.abs(x / a - y / b) / s >= 2.5; };
const firstDid = (d) => { const known = d.first.did.filter(r => FIRST_DID[r[0]]), gap = ([, a, x, b, y]) => x / a - y / b, far = known.filter(farApart).sort((r, q) => Math.abs(gap(q)) - Math.abs(gap(r))); return { far: far.slice(0, 6), more: far.slice(6), near: known.filter(r => !far.includes(r)) }; };

// The last week that's over: who was new, who carried on, who came back after a gap and who didn't show.
const stayedOn = (w) => w.members - w.new - w.back;
function lastWeek(d) {
  const w = d.by_week.findLast(r => r.quiet != null); if (!w) return '';
  return ` The week of ${studioDate(w.day)}: ${fmtCount(w.new)} new, ${fmtCount(stayedOn(w))} active again from the week before and ${fmtCount(w.back)} back after a break. ${w.quiet ? `${fmtCount(w.quiet)} who ${w.quiet === 1 ? 'was' : 'were'} active the week before didn’t open Folio.` : 'Nobody went quiet.'}`;
}
const stayBar = (name, all, n, words) => `<li class="beat-row" style="--w:${(n / all).toFixed(3)}"><span><b>${escapeHtml(name)}</b></span><strong><i>${words}</i> ${shareOf([all, n])}</strong></li>`;
function stayReasons({ today, came, use, reach }) {
  const all = d3.sum(came.by, r => r[1]), pages = use.pages.filter(([p]) => !['home', 'top-holdings'].includes(p)).slice(0, 8);
  return `<div class="grid lg:grid-cols-2 gap-6">
    <section class="fx-card p-5"><h2 class="sec-title">What brings them back</h2>
      ${all ? `<p class="fx-muted text-xs mt-0.5 mb-3">Members’ visits after the day they joined, past 30 days${Date.parse(today) - Date.parse(came.since) < 29 * 86_400_000 ? `. Noted since ${studioDate(came.since)}` : ''}.</p>
      <ol class="beat stay-bars">${came.by.map(([how, n]) => stayBar(CAME_BY[how] || how, all, n, countOf(n, 'visit'))).join('')}</ol>` : `<p class="fx-muted text-xs mt-0.5">${came.since ? `Noted since ${studioDate(came.since)}. No member has come back since then.` : 'Folio now notes this at the start of each visit. The first ones show up here.'}</p>`}
      <p class="fx-muted text-xs mt-3">An email can reach ${countOf(reach.mail, 'member')}, a notification ${fmtCount(reach.push)}.${reach.recap == null ? '' : ` ${fmtCount(reach.recap)} get${reach.recap === 1 ? 's' : ''} the weekly recap.`}</p></section>
    <section class="fx-card p-5"><h2 class="sec-title">What they use</h2>
      ${pages.length ? `<p class="fx-muted text-xs mt-0.5 mb-3">The share of ${countOf(use.members, 'active member')} who opened each page, past 30 days. Everyone starts on Home, so it isn’t here.</p>
      <ol class="beat stay-bars">${pages.map(([p, n]) => stayBar(pageKind(p), use.members, n, countOf(n, 'member'))).join('')}</ol>` : '<p class="fx-muted text-xs mt-0.5">No member has opened a page besides Home yet.</p>'}</section></div>`;
}
function stayFirst({ first: f }) {
  const { far, more, near } = firstDid({ first: f }), ready = f.members >= 10, pct = (n, of) => (n / of).toFixed(3), names = (rows) => rows.map(r => FIRST_DID[r[0]].replace(/^[A-Z](?=[a-z])/, c => c.toLowerCase())).join(' · ');
  return `<section class="fx-card p-5"><h2 class="sec-title">What members who stay do first</h2>
    ${ready ? `<p class="stay-say"><b>${shareOf([f.members, f.stayed])}</b> opened Folio in their second week.</p>
    <p class="fx-muted text-xs">${fmtCount(f.stayed)} of ${countOf(f.members, 'member')} who have been here at least two weeks. This is the number to watch.</p>
    ${far.length ? `<div class="stay-two"><table class="stay-did"><thead><tr><th scope="col">In their first 7 days</th><th scope="col"><i class="is-member"></i>Did</th><th scope="col"><i></i>Didn’t</th></tr></thead><tbody>${far.map(([what, a, x, b, y]) =>
      `<tr title="${fmtCount(x)} of the ${fmtCount(a)} who did were back in their second week, and ${fmtCount(y)} of the ${fmtCount(b)} who didn’t"><th scope="row">${FIRST_DID[what]}<span class="stay-gap" style="--a:${pct(x, a)};--b:${pct(y, b)}" aria-hidden="true"><i></i><i class="is-member"></i></span></th><td>${shareOf([a, x])}</td><td>${shareOf([b, y])}</td></tr>`).join('')}</tbody></table>
      <div class="stay-who stay-note"><h3>How to read this</h3><p>The share who were back in their second week: those who did it next to those who didn’t. These things go together. That doesn’t prove one leads to the other, so try a change and compare the weeks people joined.</p>
      ${more.length ? `<p><b>Also clear, with a smaller gap:</b> ${names(more)}.</p>` : ''}${near.length ? `<p><b>Too close to call:</b> ${names(near)}.</p>` : ''}</div></div>` : '<p class="text-sm text-slate-600 dark:text-slate-300 mt-3">No first step stands out yet. With this few members, a difference could still be chance.</p>'}`
    : `<p class="fx-muted text-xs mt-0.5">Which first steps go with coming back. It starts once 10 members have been here for two weeks. So far: ${fmtCount(f.members)}.${f.next ? ` The next one counts on ${studioDate(f.next)}.` : ''}</p>`}</section>`;
}
// Foo's tours, the first questions on a page and the offers to be shown around: [name, began, done, skipped], counted without who.
const TOUR_NAMES = { start: 'A first stock', joined: 'After making an account', member: 'Members’ pages', 'offer:ask': 'Members from before the tours', 'offer:back': 'Back after 30 days or more' };
const tourName = (name) => TOUR_NAMES[name] || pageKind(name.replace(/^ask:/, ''));
const tourRows = (t, kind) => t.by.filter(([name]) => (name.match(/^(ask|offer):/)?.[1] || 'tour') === kind).map(([name, n, done, skipped]) => ({ name, n: Math.max(n, done + skipped), done, skipped }));   // one may have begun before the first day shown
// Where a tour loses people: the step most of the skips are at, and how many steps are left if it ends before that one. Nothing with under
// 20 skips, or when most are at the last step anyway. The one that asks for a first stock is never shortened. t: a row of admin_tours.
// all: its steps as written.
function tourCut(t, all) {
  const of = d3.sum(Object.values(t.stops)), [at, n] = Object.entries(t.stops).map(([k, x]) => [Number(k), x]).sort((a, b) => b[1] - a[1])[0] || [];
  if (t.steps || of < 20 || all.length < 3 || !(at < all.length)) return null;
  return { at, n, of, keep: t.name === 'start' ? 0 : Math.max(2, at - (all.find(s => s.n === all.length).act ? 0 : 1)), title: all.find(s => s.n === at).say[0] };
}
function stayCuts(cuts) {
  if (!cuts || typeof tourStops !== 'function') return '';
  const skips = (t) => d3.sum(Object.values(t.stops)), rows = cuts.map(t => {
    const all = tourStops(t.name), cut = all.length ? tourCut(t, all) : null, seen = Math.max(t.began, t.done + t.skipped);
    const row = (says, steps, label) => `<li><span class="min-w-0"><b>${tourName(t.name)}</b>${says}</span>${label ? `<button type="button" data-tour-cut="${t.name}" data-steps="${steps}" class="btn">${label}<span class="sr-only">: ${tourName(t.name)}</span></button>` : ''}</li>`;
    if (t.steps && all.length) return row(`Shortened to ${t.steps} of ${all.length} steps on ${studioDate(t.since)}. ${seen ? `Since then, ${shareOf([seen, t.done])} finish it (${fmtCount(t.done)} of ${fmtCount(seen)}).` : 'The new numbers start the day after.'}`, '', 'Full tour');
    return cut ? row(`${fmtCount(cut.n)} of ${countOf(cut.of, 'skip')} are at step ${cut.at} of ${all.length}, “${escapeHtml(cut.title)}”.`, cut.keep, cut.keep ? `Shorten to ${cut.keep} steps` : '')
      : all.length && skips(t) >= 20 ? row(`Skipped ${fmtCount(skips(t))} times, but ending it sooner wouldn’t help.`) : '';
  }).filter(Boolean), next = cuts.filter(t => !t.steps && skips(t) && skips(t) < 20).sort((a, b) => skips(b) - skips(a))[0];
  return `<div class="stay-who stay-cuts"><h3>Where people stop</h3>${rows.length ? `<ul>${rows.join('')}</ul>` : `<p class="fx-muted text-xs">Once a tour has been skipped 20 times, this says at which step, and lets you shorten it.${next ? ` Closest so far: ${tourName(next.name)}, ${countOf(skips(next), 'skip')}.` : ''}</p>`}</div>`;
}
async function cutTour(b) {
  const { tourCut: name, steps } = b.dataset, was = studioStay.data.cuts.find(t => t.name === name)?.steps || null, n = Number(steps) || null; b.disabled = true;
  const save = (p_steps) => supabaseClient.rpc('admin_tour_steps', { p_name: name, p_steps }).then(r => r, (e) => ({ error: e })), { error } = await save(n);
  if (error) { b.disabled = false; return window.showToast(error.hint || 'Couldn’t save that. Try again.', 'error'); }
  window.showToast(`${tourName(name)}: ${n ? `the tour now has ${n} steps` : 'the full tour is back'}.`, 'success', { label: 'Undo', run: async () => { await save(was); loadStudioStay(true); } });
  loadStudioStay(true);
}
function stayTours({ today, tours: t, cuts }) {
  if (!t) return '';
  const tours = tourRows(t, 'tour'), sum = (k) => d3.sum(tours, r => r[k]), all = sum('n');
  const list = (title, kind) => { const rows = tourRows(t, kind); return rows.length ? `<h3>${title}</h3><ul>${rows.map(r => `<li><span>${tourName(r.name)}</span><i>${fmtCount(r.done)} of ${fmtCount(r.n)}</i><b>${shareOf([r.n, r.done])}</b></li>`).join('')}</ul>` : ''; };
  const sides = list('Answered a page’s first questions', 'ask') + list('Said yes to being shown around', 'offer');
  return `<section class="fx-card p-5"><h2 class="sec-title">Foo’s tours</h2>
    ${all ? `<p class="stay-say"><b>${shareOf([all, sum('done')])}</b> of tours are finished.</p>
    <p class="fx-muted text-xs">Started ${countOf(all, 'time')}, finished ${fmtCount(sum('done'))}, skipped ${fmtCount(sum('skipped'))}. In the others they did something else or left. ${Date.parse(today) - Date.parse(t.since) < 29 * 86_400_000 ? `Since ${studioDate(t.since)}` : 'Past 30 days'}, visitors included.</p>
    <div class="${sides ? 'stay-two' : 'mt-4'}"><ol class="beat stay-bars">${tours.slice(0, 10).map(r => stayBar(tourName(r.name), r.n, r.done, `${fmtCount(r.done)} of ${fmtCount(r.n)}`)).join('')}</ol>${sides ? `<div class="stay-who">${sides}</div>` : ''}</div>${stayCuts(cuts)}`
    : `<p class="fx-muted text-xs mt-0.5">How many people finish each one. The first ones show up here.</p>${sides ? `<div class="stay-who mt-3">${sides}</div>` : ''}`}</section>`;
}
// The day's free Coins (admin_daily): how many members who were here collected them, day by day, and how often one member does.
const DAILY_OFTEN = ['Once', '2 to 6 times', '7 times or more'];
const dailyWeek = ({ week: w, days }) => Date.parse(days.at(-1)[0]) - Date.parse(w.from) > 5 * 86_400_000 ? 'in the past 7 days' : `since ${studioDate(w.from)}`;
function stayDaily(d) {
  if (!d.daily) return '';
  const { coins, week: w, days, often } = d.daily, all = d3.sum(often), set = '<button type="button" data-studio-area="rewards" class="fx-link">Change the amount</button>';
  return `<section class="fx-card p-5"><div class="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1"><h2 class="sec-title">Daily Coins</h2><p class="fx-muted text-xs">${coins ? `${fmtCount(coins)} a day` : 'Switched off'} · ${set}</p></div>
    ${all ? `${coins ? `<p class="stay-say"><b>${shareOf([w.here, w.took])}</b> of active members collected.</p>
    <p class="fx-muted text-xs">${fmtCount(w.took)} of the ${countOf(w.here, 'member')} who opened Folio ${dailyWeek(d.daily)}. Today so far: ${fmtCount(days.at(-1)[2])} of ${fmtCount(days.at(-1)[1])}.</p>` : '<p class="fx-muted text-xs mt-0.5">Nobody can collect while they’re off. This is from before.</p>'}
    <div class="stay-two"><div class="min-w-0"><div class="stay-keys !mt-0"><span><i class="is-member"></i>Collected</span><span><i></i>Were here, didn’t collect</span></div><div id="studio-daily-chart" class="relative h-[170px]"></div></div>
      <div class="stay-who"><h3>How often a member collects</h3><ul>${often.map((n, i) => `<li><span>${DAILY_OFTEN[i]}</span><i>${countOf(n, 'member')}</i><b>${shareOf([all, n])}</b></li>`).join('')}</ul></div></div>`
    : `<p class="fx-muted text-xs mt-0.5">Nobody has collected any yet. The first ones show up here.</p>`}</section>`;
}
function stayLeft({ left: l }) {
  if (!l.all) return '';
  const line = (name, n) => `<li><span>${name}</span><i></i><b>${fmtCount(n)}</b></li>`;
  return `<section class="fx-card p-5"><h2 class="sec-title">Why people leave</h2><p class="fx-muted text-xs mt-0.5">${countOf(l.all, 'person has', 'people have')} deleted their account since Folio began asking why. They can skip the question, and who said what isn’t kept.</p>
    <div class="stay-two"><div class="stay-who"><h3>What they said</h3><ul>${l.why.map(([why, n]) => line(WHY_LEFT[why] || 'Didn’t say', n)).join('')}</ul></div>
    <div class="stay-who"><h3>How long they were here</h3><ul>${[['week', 'A week or less'], ['month', 'Up to a month'], ['longer', 'Longer']].filter(([k]) => l.stayed[k]).map(([k, name]) => line(name, l.stayed[k])).join('')}</ul></div></div></section>`;
}
// The whole page in words, to paste somewhere. Totals only.
function stayWords(d) {
  const pair = (p) => p ? `${p[1]} of ${p[0]}` : '-', list = (rows) => rows.join('; ') || 'nothing yet', { path: p, active: a, groups: g } = d;
  return [`Folio, member retention on ${studioDate(d.today)}. Totals only. Visits counted since ${d.counted ? studioDate(d.counted) : '-'}.`,
    `Members: ${d.members} (${d.new_today} joined today). Joined before today ${p.joined}, confirmed ${p.confirmed}, added a stock ${p.stock}, came back another day ${p.back}, back in the past 7 days ${p.recent}.`,
    `Came back: added a stock ${pair(g.stock)}, no stock ${pair(g.none)}, friend’s link ${pair(g.friend)}, on their own ${pair(g.own)}.`,
    `Active: today ${a.today}, 7 days ${a.week} (before ${a.week_before ?? '-'}), 30 days ${a.month} (before ${a.month_before ?? '-'}), days a week ${a.days == null || !a.week ? '-' : (a.days / a.week).toFixed(1)}.`,
    `Back by week after joining, everyone: ${(d.everyone || []).map((x, k) => `week ${k + 1} ${pair(x)}`).join(', ') || '-'}.`,
    ...d.joined.map(j => `Joined in the week of ${studioDate(j.week)}: ${j.members}. ${j.weeks.map(pair).join(', ')}.`),
    `By week (members, visitors, new, back after a break, went quiet): ${list(d.by_week.map(w => `${studioDate(w.day)}: ${[w.members, w.visitors, w.new, w.back, w.quiet].map(n => n ?? '-').join(', ')}`))}.`,
    ...(d.came ? [`What brings them back since ${d.came.since ? studioDate(d.came.since) : '-'} (visits, members): ${list(d.came.by.map(([k, n, m]) => `${CAME_BY[k] || k} ${n}, ${m}`))}. An email can reach ${d.reach.mail}, a notification ${d.reach.push}${d.reach.recap == null ? '' : `, and ${d.reach.recap} get the weekly recap`}.`,
      `What ${d.use.members} active members use (members, days): ${list(d.use.pages.map(([k, n, m]) => `${pageKind(k)} ${n}, ${m}`))}.`,
      `Second week: ${d.first.stayed} of ${d.first.members} were back. By what they did in their first 7 days (back of did, back of didn’t): ${list(d.first.did.map(([k, n, x, m, y]) => `${FIRST_DID[k] || k} ${x} of ${n}, ${y} of ${m}`))}.`,
      ...(d.tours ? [`Tours, questions and offers in the past 30 days (started, finished, skipped): ${list(d.tours.by.map(([k, ...n]) => `${k.startsWith('ask:') ? 'Questions on ' : k.startsWith('offer:') ? 'Offered to ' : ''}${tourName(k)} ${n.join(', ')}`))}.`] : []),
      ...(d.daily ? [`Daily Coins (${d.daily.coins ? `${d.daily.coins} a day` : 'switched off'}): ${d.daily.week.took} of the ${d.daily.week.here} members here ${dailyWeek(d.daily)} collected them. How often one member did: ${DAILY_OFTEN.map((name, i) => `${name.toLowerCase()} ${d.daily.often[i]}`).join(', ')}. By day (members here, collected): ${list(d.daily.days.map(([day, here, took]) => `${studioDate(day)}: ${here}, ${took}`))}.`] : []),
      ...(d.cuts?.length ? [`Where tours are skipped (step: times): ${list(d.cuts.map(t => `${tourName(t.name)}${t.steps ? ` (${t.steps} steps)` : ''} ${Object.entries(t.stops).map(([k, n]) => `${k}: ${n}`).join(', ') || '-'}`))}.`] : []),
      `Left: ${d.left.all}. ${list(d.left.why.map(([k, n]) => `${WHY_LEFT[k] || 'Didn’t say'} ${n}`))}. Stayed: ${list(Object.entries(d.left.stayed).map(([k, n]) => `${k} ${n}`))}.`] : [])].join('\n');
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
      <p class="fx-muted text-xs mt-2">An average ${by}: ${avg('members')} members and ${avg('visitors')} visitors.${by === 'week' ? lastWeek(d) : ''}</p>` : '<p class="fx-muted text-xs mt-2">No visits counted yet.</p>'}
    </section>
    ${d.members ? `<section class="fx-card p-5"><h2 class="sec-title">Do they keep coming back?</h2>
      ${d.everyone?.some(Boolean) ? `<p class="fx-muted text-xs mt-0.5 mb-3">The share who opened Folio again, by the week they joined. Week 1 is the 7 days after the day someone joined. Blank weeks aren’t over yet${since ? `, or were before visits were counted (${since})` : ''}.</p>
      ${stayWeeks(d)}` : `<p class="fx-muted text-xs mt-0.5">How many of the people who joined still open Folio, week by week. The first numbers take a week or two${since ? `: visits are counted since ${since}` : ''}.</p>`}</section>` : ''}
    ${!d.came ? `<section class="fx-card p-5"><h2 class="sec-title">What brings them back, and what they do first</h2><p class="fx-muted text-xs mt-0.5">${STUDIO_LATER}</p></section>` : d.members ? stayFirst(d) + stayReasons(d) : ''}${stayDaily(d)}${stayTours(d)}${d.came ? stayLeft(d) : ''}
    <details class="sg-more fx-card p-5 text-xs"><summary><h2 class="sec-title">How this is counted</h2><span class="fx-link shrink-0 sg-shut">Open</span><span class="fx-link shrink-0 sg-open">Close</span></summary>
      <ul class="stay-how">
        <li><b>Active</b> means a member opened Folio while logged in, once or many times that day. People stay logged in, so nobody has to type a password to count.</li>
        <li><b>One person counts once</b>, also on a phone and a computer. A visitor who isn’t logged in counts once in each browser.</li>
        <li><b>Your own accounts are left out${d.left_out > 1 ? ` (${fmtCount(d.left_out)})` : ''}</b>: admins, the same mailbox with a “+” in the address, and accounts only ever used in an admin’s browser.</li>
        <li><b>A visit</b> starts when someone opens Folio, or comes back to it after more than 30 minutes away.</li>
        <li><b>Not in here</b>: ${d.came ? 'the visits of deleted accounts' : 'accounts that were deleted'}. Browsers that ask not to be tracked only count on the day of their last log-in.</li>
        <li>Folio counts this itself, with no outside trackers. It shows totals, never who.</li>
      </ul></details>
    ${d.members ? '<div class="flex flex-wrap items-center gap-x-3 gap-y-2"><button type="button" data-stay-copy class="btn">Copy the numbers</button><p class="fx-muted text-xs">Everything on this page as text. Totals only, no names.</p></div>' : ''}`;
  const coins = document.getElementById('studio-daily-chart');
  if (coins) drawDailyBars(coins, d.daily.days.map(([day, here, took]) => ({ day, collected: took, others: here - took })), 'collected', r => `<div class="font-semibold">${studioDate(r.day)}${r.day === d.daily.days.at(-1)[0] ? ', so far' : ''}</div><div class="stay-tip"><i class="is-member"></i>${fmtCount(r.collected)} collected</div><div class="stay-tip"><i></i>${fmtCount(r.others)} didn’t</div>`, 'others');
  const box = document.getElementById('studio-stay-chart'); if (!box) return;
  const when = (r) => by === 'day' ? studioDate(r.day) : `Week of ${studioDate(r.day)}`, now = rows[rows.length - 1].day;
  drawDailyBars(box, rows, 'members', r => `<div class="font-semibold">${when(r)}${r.day === now ? ', so far' : ''}</div><div class="stay-tip"><i class="is-member"></i>${countOf(r.members, 'member')}</div>${r.new == null ? '' : `<div class="stay-more">${fmtCount(r.new)} new${r.back == null ? '' : `, ${fmtCount(stayedOn(r))} active again, ${fmtCount(r.back)} back after a break`}</div>`}<div class="stay-tip"><i></i>${countOf(r.visitors, 'visitor')}</div>`, 'visitors');
}
document.getElementById('studio-stay').addEventListener('click', async (e) => {
  if (e.target.closest('[data-stay-copy]')) return window.showToast(await copyText(stayWords(studioStay.data)) ? 'Copied. Paste it wherever you want to talk it over.' : 'Your browser didn’t allow copying.');
  const cut = e.target.closest('[data-tour-cut]'); if (cut) return cutTour(cut);
  const by = e.target.closest('[data-stay-by]')?.dataset.stayBy; if (!by || by === studioStay.by) return;
  studioStay.by = by; renderStudioStay(); document.querySelector(`[data-stay-by="${by}"]`)?.focus();
});
