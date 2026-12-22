// ---- Leaderboard (#/leaderboard): members with a public profile, ranked five ways. Free, and open to visitors.
// The database does the ranking (leaderboard() in 20270219000000_leaderboard.sql) and only counts what a profile shows.
const LB_BOARDS = {
  returns: { name: 'Returns', periods: [['YTD', 'This year'], ['1Y', '1 year'], ['3Y', '3 years']], start: '1Y', note: 'The best returns, in percent.', rule: 'Folio works these out from saved trades and real closing prices. Typed-in numbers don’t count, and neither does a history shorter than the period.' },
  cred: { name: 'Cred', start: '30D', note: 'Who the community rates most.', rule: 'Cred comes from upvotes, followers, monthly reports and clean books. No one can buy it.' },
  posts: { name: 'Posts', start: '30D', note: 'Upvotes on posts.', rule: 'It counts upvotes, not how much someone posts. One member can give the same person at most 10 a month.' },
  coins: { name: 'Coins', start: '30D', note: 'Coins awarded by other members.', rule: 'Only awards from other members count. Balances stay private.' },
  followers: { name: 'Followers', start: 'ALL', note: 'The most followed members.', rule: 'The follow every new account makes automatically at sign-up isn’t counted.' }
};
const LB_TIMES = [['30D', '30 days'], ['ALL', 'All time']];
const lbView = { board: 'returns', period: Object.fromEntries(Object.entries(LB_BOARDS).map(([k, b]) => [k, b.start])), data: new Map(), status: 'idle', uid: undefined, drawn: '' };
const lbKey = () => `${lbView.board}|${lbView.period[lbView.board]}`;
const lbPlural = (n, one) => `${fmtCount(n)} ${one}${Number(n) === 1 ? '' : 's'}`;
function lbValue(board, r) {
  const v = Number(r.value);
  return board === 'returns' ? `${signPct(v)}${lbView.period.returns === '3Y' ? '<i>/yr</i>' : ''}` : fmtCount(v);
}
function lbSub(board, r) {
  if (board === 'returns') return r.as_of && Date.now() - Date.parse(`${r.as_of}T12:00:00`) > 8 * 864e5 ? `as of ${escapeHtml(fmtShortDate(`${r.as_of}T12:00:00`))}` : '';
  if (board === 'posts') return `on ${lbPlural(r.extra || 0, 'post')}`;
  if (board === 'coins') return `from ${lbPlural(r.extra || 0, 'member')}`;
  if (board === 'cred') return lbView.period.cred === '30D' ? `${fmtCount(r.extra || 0)} in total` : '';
  return '';
}
async function loadLeaderboard(force = false) {
  const key = lbKey(), had = lbView.data.get(key), uid = accountPlan.user?.id || null;
  if (!supabaseClient) { lbView.status = 'error'; return; }
  if (!force && had && Date.now() - had.at < 60e3 && had.at > boardPref.changed) { lbView.status = 'ready'; return; }
  if (lbView.status === `loading:${key}`) return;
  lbView.status = `loading:${key}`;
  const { data, error } = await supabaseClient.rpc('leaderboard', { p_board: lbView.board, p_period: lbView.period[lbView.board] }).then(r => r, (err) => ({ error: err }));
  if (lbView.uid !== uid) return; // signed in or out meanwhile: a new request is on its way
  if (!error && data) lbView.data.set(key, { at: Date.now(), ...data });
  if (key === lbKey()) { lbView.status = error ? (error.code === 'PGRST202' ? 'off' : 'error') : 'ready'; if (state.activeTab === 'leaderboard') drawLeaderboard(); }
}
function renderLeaderboard() {
  const uid = accountPlan.user?.id || null;
  if (lbView.uid !== uid) Object.assign(lbView, { uid, data: new Map(), status: 'idle', drawn: '' });
  loadLeaderboard().catch(() => {}); drawLeaderboard();
}
// Your own place, or the one thing that would put you on the board.
function lbMine(d) {
  const b = lbView.board, me = d.me, dark = 'class="px-3 py-1.5 rounded-lg font-semibold bg-slate-900 hover:bg-slate-700 dark:bg-white dark:hover:bg-slate-200 text-white dark:text-slate-900 whitespace-nowrap"';
  const line = (title, text, act = '') => `<div class="lb-me"><div class="min-w-0 flex-1"><div class="font-semibold text-slate-900 dark:text-white">${title}</div><div class="fx-muted mt-0.5">${text}</div></div>${act}</div>`;
  const sharing = (label) => `<button type="button" data-page="profile" data-ptab="sharing" ${dark}>${label}</button>`;
  if (!accountPlan.user) return line('Want to be up here?', 'Create a free account, save your portfolio and make your profile public.', `<button type="button" data-acct-action="signup" ${dark}>Create a free account</button>`);
  if (!me) return '';
  if (me.place) return d.rows.some(r => r.is_me) && me.place <= 3 ? '' : line(`You’re #${fmtCount(me.place)} of ${fmtCount(d.total)}`, { returns: 'By return', cred: 'By Cred', posts: 'By upvotes on your posts', coins: 'By Coins awarded to you', followers: 'By followers' }[b], `<span class="lb-num">${lbValue(b, me)}</span>`);
  const why = {
    private: ['You’re not listed yet', 'Only public profiles can be on the leaderboard.', `<button type="button" data-page="profile" data-ptab="profile" ${dark}>Make my profile public</button>`],
    off: ['You left the leaderboard', 'Turn it back on in Sharing any time.', sharing('Open Sharing')],
    returns_off: ['Your returns aren’t shared', 'Share them as percentages to get a place. Dollar amounts stay hidden.', sharing('Share my returns')],
    unchecked: ['Folio hasn’t checked your returns yet', 'Save your portfolio to your account and Folio works them out, usually within a day.', ''],
    history: ['Your history is too short for this one', 'Try a shorter period, or check back later.', ''],
    zero: b === 'returns' ? ['Not on the board this time', 'Only gains are listed. Everyone has down periods.', ''] : [{ cred: 'No Cred here yet', posts: 'No upvotes here yet', coins: 'No awards here yet', followers: 'No followers here yet' }[b], { cred: 'Upvotes, followers and monthly reports all earn it.', posts: 'Share your trades so people can upvote them.', coins: 'Other members can award Coins to your posts.', followers: 'Posting your trades is the quickest way to get noticed.' }[b], b === 'cred' ? `<button type="button" data-page="cred-guide" class="fx-chip">How Cred works</button>` : sharing('Open Sharing')]
  }[me.why];
  return why ? line(...why) : '';
}
function lbPodium(rows) {
  const spot = (r, i) => `<button type="button" data-lb-open="${escapeHtml(r.username)}" class="lb-spot is-${i + 1}${r.is_me ? ' is-me' : ''}">
      <span class="lb-face">${avatarImg(r.username, 'w-full h-full')}<span class="lb-medal">${Number(r.place)}</span></span>
      <span class="lb-name">${escapeHtml(r.display_name || `@${r.username}`)}</span>
      <span class="lb-tags">${r.tier ? credTierChip(r.tier) : ''}${lbView.board === 'returns' ? trustTag(r.username, 'icon') : ''}</span>
      <span class="lb-step"><b>${lbValue(lbView.board, r)}</b><span>${lbSub(lbView.board, r) || '&nbsp;'}</span></span></button>`;
  return `<div class="lb-podium">${rows.slice(0, 3).map(spot).join('')}</div>`;
}
function lbRow(r) {
  return `<li><button type="button" data-lb-open="${escapeHtml(r.username)}" class="lb-row${r.is_me ? ' is-me' : ''}"><span class="lb-place">${Number(r.place)}</span>${avatarImg(r.username, 'w-9 h-9')}
      <span class="min-w-0 flex-1"><span class="flex flex-wrap items-center gap-x-1.5 gap-y-0.5"><span class="font-semibold text-slate-900 dark:text-white truncate">${escapeHtml(r.display_name || `@${r.username}`)}</span>${lbView.board === 'returns' ? trustTag(r.username, 'icon') : ''}${r.is_me ? '<span class="lb-you">You</span>' : ''}${r.tier ? credTierChip(r.tier) : ''}</span>${r.display_name ? `<span class="block fx-muted truncate">@${escapeHtml(r.username)}</span>` : ''}</span>
      <span class="text-right shrink-0"><span class="lb-num">${lbValue(lbView.board, r)}</span><span class="block fx-muted">${lbSub(lbView.board, r)}</span></span></button></li>`;
}
function drawLeaderboard() {
  const el = document.getElementById('leaderboard-body'); if (!el) return;
  const board = lbView.board, B = LB_BOARDS[board], d = lbView.data.get(lbKey()), key = JSON.stringify([lbKey(), lbView.status, d, accountPlan.user?.id]);
  if (lbView.drawn === key && el.childElementCount) return;
  lbView.drawn = key;
  const seg = (attr, items, cur, label) => `<div class="fx-seg" role="group" aria-label="${label}" data-seg-key="lb-${attr}">${items.map(([k, t]) => `<button type="button" data-lb-${attr}="${k}" aria-pressed="${k === cur}">${t}</button>`).join('')}</div>`;
  const main = d ? (!d.rows?.length
      ? `<div class="py-12 text-center"><div class="text-sm font-semibold text-slate-900 dark:text-white">This board opens at ${fmtCount(d.open_at)} members</div><p class="fx-muted mt-1">${d.total ? `${lbPlural(d.total, 'member')} so far. ` : ''}Be one of the first.</p></div>`
      : `${lbPodium(d.rows)}${d.rows.length > 3 ? `<ol class="lb-list">${d.rows.slice(3).map(lbRow).join('')}</ol>` : ''}${d.total > d.rows.length ? `<p class="fx-muted text-center">Top ${fmtCount(d.rows.length)} of ${fmtCount(d.total)}</p>` : ''}`)
    : lbView.status === 'off' ? '<p class="fx-muted py-12 text-center">The leaderboard isn’t switched on in the database yet.</p>'
    : lbView.status === 'error' ? '<p class="fx-muted py-12 text-center">The leaderboard couldn’t load. <button type="button" data-lb-retry class="underline font-semibold">Try again</button></p>'
    : skeletonHtml('people', 6);
  el.innerHTML = `<div class="flex flex-wrap items-center gap-2"><div class="overflow-x-auto no-scrollbar max-w-full">${seg('board', Object.entries(LB_BOARDS).map(([k, b]) => [k, b.name]), board, 'Rank by')}</div>${seg('period', B.periods || LB_TIMES, lbView.period[board], 'Period')}</div>
    ${d?.rows?.length || !d ? `<p class="fx-muted">${B.note}</p>` : ''}
    ${d?.me?.place ? lbMine(d) : ''}${main}${d && !d.me?.place ? lbMine(d) : ''}
    <p class="fx-muted lb-rule">${B.rule} Only public profiles are listed, and you can leave any time in Profile, under Sharing.</p>`;
}
document.getElementById('leaderboard-body')?.addEventListener('click', (e) => {
  const at = (k) => e.target.closest(`[data-lb-${k}]`);
  const open = at('open'); if (open) return window.openMember(open.dataset.lbOpen);
  if (at('retry')) { lbView.status = 'idle'; loadLeaderboard(true); return drawLeaderboard(); }
  const b = at('board'), p = at('period');
  if (b) lbView.board = b.dataset.lbBoard; else if (p) lbView.period[lbView.board] = p.dataset.lbPeriod; else return;
  lbView.status = 'idle'; loadLeaderboard().catch(() => {}); drawLeaderboard();
});
