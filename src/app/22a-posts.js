// ---- Posts people can talk about: the row of buttons under each post, how many comments it has, and the link to its page.
// The page itself (comments, replies, sorting) is src/member/thread.js. Server: 20270218000000_posts_and_comments.sql, 20270220000000_trade_posts.sql.
const commentCounts = new Map(); // post id -> comments shown
const postState = { missing: false, loading: false, v2: false }; // v2: one post per trade, hiding, Pro-only (20270220)
const commentIcon = '<svg class="w-3 h-3" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" aria-hidden="true"><path d="M2.5 3.5h11v7.6H7.4L4.6 13.6v-2.5H2.5z"/></svg>';
const linkIcon = '<svg class="w-3 h-3" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 9.8V2.2M5 5l3-3 3 3M3 8.6v5.2h10V8.6"/></svg>';
const commentWords = (n) => n ? `${fmtCount(n)}<span class="post-n-w"> comment${n === 1 ? '' : 's'}</span>` : 'Discuss';

const hideIcon = '<svg class="w-3.5 h-3.5" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6.3 4.2A6 6 0 0 1 8 4c3.8 0 6 4 6 4a10 10 0 0 1-1.7 2.1M4.3 5.3A10 10 0 0 0 2 8s2.2 4 6 4a6 6 0 0 0 2.6-.6M2.8 2.8l10.4 10.4"/></svg>';
const showIcon = '<svg class="w-3.5 h-3.5" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" aria-hidden="true"><path d="M2 8s2.2-4 6-4 6 4 6 4-2.2 4-6 4-6-4-6-4z"/><circle cx="8" cy="8" r="1.8"/></svg>';

// Upvote, comments, award, share, and hide: your own post from everyone, someone else's from your feed. target: what an upvote goes to.
// A quarterly report also has its own page on the profile, so both show one count.
function postActionsHtml(username, id, hidden = false, target = `p:${Number(id)}`) {
  if (!username || id == null) return '';
  const pid = Number(id), n = commentCounts.get(pid), cls = 'cred-vote inline-flex items-center gap-1 px-2 py-1 rounded-lg border text-[11px] font-semibold transition-colors';
  const own = username === accountPlan.username && !(memberView.asVisitor && state.activeTab === 'member');
  const talk = `<button type="button" data-post-open="${pid}" class="${cls} ${n == null ? 'hidden' : ''}" ${tipAttrs('comment', n ? 'Read the comments' : 'Discuss', n ? 'Join in, or upvote a good one.' : 'Say what you think, or ask about it.')}>${commentIcon}<span data-post-n>${commentWords(n)}</span></button>`;
  const share = `<button type="button" data-post-share="${pid}" aria-label="Share" class="${cls} ${n == null ? 'hidden' : ''}" ${tipAttrs('share', 'Share', 'Copies a link that opens this post.')}>${linkIcon}</button>`;
  const hide = !postState.v2 || !accountPlan.user || !(own || hidden || state.activeTab === 'home') ? '' : hidden
    ? `<button type="button" data-post-hide="${pid}" data-on="0" class="${cls}" ${tipAttrs('show', 'Show again', own ? 'Puts it back on your profile.' : 'Puts it back in your feed.')}>${showIcon}Show again</button>`
    : `<button type="button" data-post-hide="${pid}" data-on="1" aria-label="${own ? 'Hide this post' : 'Hide from my feed'}" class="${cls}" ${own ? tipAttrs('hide', 'Hide this post', 'Nobody else sees it or this trade. You can bring it back any time.') : tipAttrs('hide', 'Hide from my feed', `Only for you. @${username} won’t know.`)}>${hideIcon}</button>`;
  return `<div class="post-acts flex flex-wrap items-center gap-0.5">${credVoteBtn(username, target, '', talk)}${own ? '' : window.folioCompare.saveBtn(pid, cls)}${share}${hide}</div>`;
}
async function hidePost(id, on) {
  const { data, error } = await supabaseClient.rpc('post_hide', { p_post: id, p_on: on });
  if (error) return window.showToast(error.hint || 'Couldn’t change that. Try again.', 'error');
  const undo = { label: 'Undo', run: () => hidePost(id, !on) };
  window.showToast(data === 'feed' ? (on ? 'Hidden from your feed.' : 'Back in your feed.') : on ? 'Hidden. Only you can find it, under Hidden.' : 'Showing on your profile again.', 'success', undo);
  feedView.uid = null;
  if (memberView.mine) { delete memberView.mine.hidden; if (memberView.main === 'hidden' && data !== 'mine') renderMember(); }
  if (data === 'mine' && memberView.name === accountPlan.username && memberView.activity) await loadMemberPosts();
  if (state.activeTab === 'post' && threadView.id === id) window.openPost(id, { push: false });
  drawFeed();
}
// Fills in the counts for posts on screen. Until the database update has run the comment buttons stay out of sight.
async function hydrateComments() {
  if (!supabaseClient || postState.missing || postState.loading) return;
  const ids = [...new Set([...document.querySelectorAll('[data-post-open]')].map(b => Number(b.dataset.postOpen)))].filter(id => id && !commentCounts.has(id)).slice(0, 100);
  if (ids.length) {
    postState.loading = true;
    const { data, error } = await supabaseClient.rpc('comment_counts', { p_posts: ids }).then(r => r, (err) => ({ error: err }));
    postState.loading = false;
    if (error || !data || typeof data !== 'object') { if (error?.code === 'PGRST202') postState.missing = true; return; }
    Object.entries(data).forEach(([id, n]) => commentCounts.set(Number(id), Number(n) || 0));
  }
  document.querySelectorAll('[data-post-open]').forEach(b => {
    const n = commentCounts.get(Number(b.dataset.postOpen));
    if (n == null) return;
    b.classList.remove('hidden'); b.querySelector('[data-post-n]').innerHTML = commentWords(n);
    document.querySelectorAll(`[data-post-share="${Number(b.dataset.postOpen)}"]`).forEach(x => x.classList.remove('hidden'));
  });
}

let threadView = { id: 0, status: 'idle', data: null }; // the post open at #/p/<id>, or the discussion on the stock page that's open (ticker)
const newThread = (what) => ({ id: 0, ticker: '', ...what, status: 'idle', data: null, sort: threadView.sort || 'best', folded: new Set(), drafts: new Map(), replyTo: 0, editing: 0, menu: 0, busy: false, fresh: 0 });
window.openPost = function openPost(raw, { push = true } = {}) {
  const id = Number(raw);
  if (!Number.isSafeInteger(id) || id < 1) return;
  threadView = newThread({ id });
  window.switchTab('post', { push });
  if (push) window.scrollTo({ top: 0 });
};
const postLink = (id) => `${location.origin}${location.pathname}#/p/${id}`;
async function sharePost(id) {
  const url = postLink(id);
  try {
    if (navigator.share && matchMedia('(pointer: coarse)').matches) return await navigator.share({ title: 'A post on Folio', url });
    await navigator.clipboard.writeText(url);
    window.showToast('Link to this post copied.');
  } catch (err) { if (err?.name !== 'AbortError') window.showToast(url); }
}
document.addEventListener('click', (e) => {
  const open = e.target.closest('[data-post-open]');
  if (open) { e.preventDefault(); return window.openPost(open.dataset.postOpen); }
  const share = e.target.closest('[data-post-share]');
  if (share) { e.preventDefault(); return sharePost(share.dataset.postShare); }
});

// ---- The posts on a profile: by date, filtered, page by page ----
// postView: side (all, buy, sell, hidden) and year. Server: member_activity.
async function loadMemberPosts({ more = false } = {}) {
  const v = memberView, pv = v.postView || (v.postView = { side: 'all', year: '' });
  const last = more ? v.activity.posts[v.activity.posts.length - 1]?.id : null;
  pv.busy = more ? 'more' : 'list'; renderMember();
  const { data, error } = await supabaseClient.rpc('member_activity', { name: v.name, lim: 20, ...(last ? { before_id: last } : {}),
    ...(['buy', 'sell'].includes(pv.side) ? { p_side: pv.side } : {}), ...(pv.side === 'hidden' ? { p_hidden: true } : {}), ...(pv.year ? { p_to: `${pv.year}-12-31` } : {}) }).then(r => r, (err) => ({ error: err }));
  if (memberView !== v) return; // they moved on
  pv.busy = '';
  if (error || !data) { renderMember(); return window.showToast('Couldn’t load those posts. Try again.', 'error'); }
  v.activity = { ...data, posts: [...(more ? v.activity.posts : []), ...(data.posts || [])] };
  if (pv.side === 'hidden' && !data.hidden) { pv.side = 'all'; return loadMemberPosts(); }
  renderMember(); loadPostMoves();
}
// "Up 4% since they bought", as in the feed.
function loadPostMoves() {
  const v = memberView, before = feedMoves.moves.size;
  if (v.activity?.posts?.length) loadFeedMoves(v.activity.posts).then(() => { if (memberView === v && state.activeTab === 'member' && feedMoves.moves.size > before) renderMember(); }).catch(() => {});
}
document.addEventListener('click', (e) => {
  const hit = (s) => e.target.closest(s);
  const h = hit('[data-post-hide]'); if (h) { e.preventDefault(); h.disabled = true; return hidePost(Number(h.dataset.postHide), h.dataset.on === '1').finally(() => { h.disabled = false; }); }
  const side = hit('[data-post-side]')?.dataset.postSide; if (side) { memberView.postView = { ...memberView.postView, side }; return loadMemberPosts(); }
  if (hit('[data-post-more]')) return loadMemberPosts({ more: true });
  if (hit('[data-post-history]')) return showFullHistory();
});
document.addEventListener('change', (e) => { if (e.target.id === 'post-year') { memberView.postView = { ...memberView.postView, year: e.target.value }; loadMemberPosts(); } });

// The owner's trades from before the day they picked under "How far back".
function olderTrades() {
  const r = showcase.row, set = showcaseSettings(r);
  if (!r?.enabled || !set.activity || set.window === 'all' || showcase.noWindow || window.isExamplePortfolio() || (r.snapshot?.pid && r.snapshot.pid !== state.activePortfolioId)) return [];
  const hide = window.folioBroker?.hidden || new Set(), since = activitySince(set.window);
  return recentTrades('all').filter(t => t.d < since && !hide.has(String(t.t).toUpperCase()));
}
async function showFullHistory() {
  const list = olderTrades(); if (!list.length) return;
  const set = showcaseSettings(showcase.row), first = list.reduce((m, t) => t.d < m ? t.d : m, list[0].d);
  const ok = await window.folioAsk({ title: 'Share your whole trade history?', confirm: 'Share it all', cancel: 'Not now',
    body: `<p>${fmtCount(list.length)} older trade${list.length === 1 ? '' : 's'}, back to ${escapeHtml(fmtShortDate(`${first}T12:00:00`))}, will show on your profile as posts${set.detail === 'range' ? ', in dollar ranges' : '. Percentages only: no share counts or prices'}.</p><p class="mt-2 fx-muted">Followers aren’t notified. You can hide any post, or change this in Profile, under Sharing.</p>` });
  if (!ok) return;
  await changeVisibility({ window: 'all' });
  if (visUI.tone === 'error') return window.showToast(visUI.msg, 'error');
  window.showToast(set.delay ? 'Done. It shows with your next update.' : 'Your whole trade history is on your profile.', 'success');
  postsChanged();
}
// Something new was posted: reload it wherever it shows.
function postsChanged() {
  feedView.uid = null;
  if (memberView.name && memberView.name === accountPlan.username && memberView.status === 'ready') memberView.status = 'stale';
  if (['member', 'home'].includes(state.activeTab)) updateAll();
}

// ---- Who can comment on my posts (Profile, Sharing) ----
const commentPrefs = { uid: null, who: null, audience: null }; // audience: who sees my trades, everyone or pro
async function loadCommentPrefs() {
  const uid = accountPlan.user?.id || null;
  if (!uid || !supabaseClient || commentPrefs.uid === uid) return;
  Object.assign(commentPrefs, { uid, who: null, audience: null });
  const { data, error } = await supabaseClient.rpc('my_comment_settings').then(r => r, (err) => ({ error: err }));
  if (commentPrefs.uid === uid && !error && data?.who) { commentPrefs.who = data.who; commentPrefs.audience = data.trades_for || null; if (data.trades_for) postState.v2 = true; renderProfileVisibility(); drawFeed(); }
}
// ---- On the leaderboard or not (Profile, Sharing) ----
// returns: on the Returns board too. Null until the database keeps confirmed results. home: your home state for the local boards,
// null when you haven't picked one, and undefined until the database has those boards.
const boardPref = { uid: null, on: null, returns: null, home: undefined, changed: 0 };
async function loadBoardPref(again = false) {
  const uid = accountPlan.user?.id || null;
  if (!uid || !supabaseClient || (!again && boardPref.uid === uid)) return;
  if (boardPref.uid !== uid) Object.assign(boardPref, { uid, on: null, returns: null, home: undefined });
  const { data, error } = await supabaseClient.rpc('my_leaderboard').then(r => r, (err) => ({ error: err }));
  if (boardPref.uid === uid && !error && typeof data?.on === 'boolean') { Object.assign(boardPref, { on: data.on, returns: data.returns ?? null, home: data.home }); renderProfileVisibility(); }
}
async function saveBoardPref(name, args) {
  const { data, error } = await supabaseClient.rpc(name, args).then(r => r, () => ({ error: { hint: 'That didn’t save. Check your connection and try again.' } }));
  if (error) throw new Error(error.hint || error.message);
  Object.assign(boardPref, { on: data?.on ?? args.p_on ?? boardPref.on, returns: data?.returns ?? boardPref.returns, home: data?.home, changed: Date.now() });
}
const setBoardPref = (on) => saveBoardPref('set_leaderboard', { p_on: on }), setBoardReturns = (on) => saveBoardPref('set_board_returns', { p_on: on }), setHomeState = (code) => saveBoardPref('set_home_state', { p_state: code || null });
async function setTradeAudience(who) {
  const { data, error } = await supabaseClient.rpc('set_trade_audience', { p_who: who });
  if (error) throw new Error(error.hint || error.message);
  commentPrefs.audience = data?.trades_for || who; postsChanged();
}
async function setCommentPrefs(who) {
  const { data, error } = await supabaseClient.rpc('set_comment_settings', { p_who: who });
  if (error) throw new Error(error.hint || error.message);
  commentPrefs.who = data?.who || who;
}
