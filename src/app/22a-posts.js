// ---- Posts people can talk about: the row of buttons under each post, how many comments it has, and the link to its page.
// The page itself (comments, replies, sorting) is src/member/thread.js. Server: 20270218000000_posts_and_comments.sql.
const commentCounts = new Map(); // post id -> comments shown
const postState = { missing: false, loading: false };
const commentIcon = '<svg class="w-3 h-3" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" aria-hidden="true"><path d="M2.5 3.5h11v7.6H7.4L4.6 13.6v-2.5H2.5z"/></svg>';
const linkIcon = '<svg class="w-3 h-3" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 9.8V2.2M5 5l3-3 3 3M3 8.6v5.2h10V8.6"/></svg>';
const commentWords = (n) => n ? `${fmtCount(n)} comment${n === 1 ? '' : 's'}` : 'Comment';

// Upvote, comments, award, share.
function postActionsHtml(username, id) {
  if (!username || id == null) return '';
  const pid = Number(id), n = commentCounts.get(pid);
  const talk = `<button type="button" data-post-open="${pid}" class="cred-vote inline-flex items-center gap-1 px-2 py-1 rounded-lg border text-[11px] font-semibold transition-colors ${n == null ? 'hidden' : ''}">${commentIcon}<span data-post-n>${commentWords(n)}</span></button>`;
  const share = `<button type="button" data-post-share="${pid}" class="cred-vote inline-flex items-center gap-1 px-2 py-1 rounded-lg border text-[11px] font-semibold transition-colors ${n == null ? 'hidden' : ''}">${linkIcon}Share</button>`;
  return `<div class="post-acts flex flex-wrap items-center gap-0.5">${credVoteBtn(username, `p:${pid}`, '', talk)}${share}</div>`;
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
    b.classList.remove('hidden'); b.querySelector('[data-post-n]').textContent = commentWords(n);
    document.querySelectorAll(`[data-post-share="${Number(b.dataset.postOpen)}"]`).forEach(x => x.classList.remove('hidden'));
  });
}

let threadView = { id: 0, status: 'idle', data: null }; // the post open at #/p/<id>
window.openPost = function openPost(raw, { push = true } = {}) {
  const id = Number(raw);
  if (!Number.isSafeInteger(id) || id < 1) return;
  threadView = { id, status: 'idle', data: null, sort: threadView.sort || 'best', folded: new Set(), drafts: new Map(), replyTo: 0, editing: 0, menu: 0, busy: false, fresh: 0, push };
  window.switchTab('post', { push });
  window.scrollTo({ top: 0 });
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
  if (e.target.closest('[data-post-recent]')) { e.preventDefault(); postRecentTrades(); }
});

// ---- Trades that didn't become posts by themselves ----
// Made in the last 30 days and past their wait, but not in a post: mostly ones from before sharing began.
function unpostedTrades() {
  const r = showcase.row, set = showcaseSettings(r), a = memberView.activity;
  if (!r?.enabled || !set.activity || set.delay === 90 || postState.missing || !Array.isArray(a?.posts)) return [];
  if (window.isExamplePortfolio() || (r.snapshot?.pid && r.snapshot.pid !== state.activePortfolioId)) return [];
  const hide = window.folioBroker?.hidden || new Set(), wait = tradeWait(set.delay, set.tradeDelay);
  const from = visAddDays(TODAY_STR, -30 - wait), to = visAddDays(TODAY_STR, -wait);
  const posted = new Set(a.posts.flatMap(p => Array.isArray(p.items) ? p.items : []).map(i => `${i.t}|${i.k}|${i.d}`));
  const list = recentTrades('90').filter(t => t.d >= from && t.d <= to && !hide.has(String(t.t).toUpperCase()) && !posted.has(`${String(t.t).toUpperCase()}|${t.s}|${t.d}`));
  // Trades just added are on their way; only offer what the page has already sent, or what sharing leaves out.
  const sent = new Set((r.snapshot?.trades || []).map(t => t.k)), since = activitySince(set.window);
  return list.filter(t => t.d < since || sent.has(t.k));
}
async function postRecentTrades() {
  const list = unpostedTrades().slice(0, 12);
  if (!list.length) return window.showToast('Every recent trade is posted already.');
  const line = (t) => `<li class="flex items-center gap-2 py-1"><span class="w-1.5 h-1.5 rounded-full shrink-0 ${t.s === 'sell' ? 'bg-rose-500' : 'bg-emerald-500'}" aria-hidden="true"></span><span class="font-ticker font-semibold text-slate-900 dark:text-white">${escapeHtml(t.t)}</span><span class="fx-muted">${t.s === 'sell' ? 'Sold' : 'Bought'} · ${escapeHtml(visDay(t.d))}</span></li>`;
  const ok = await window.folioAsk({
    title: list.length === 1 ? 'Post this trade?' : `Post these ${list.length} trades?`,
    body: `<ul class="max-h-60 overflow-y-auto text-xs">${list.map(line).join('')}</ul><p class="mt-2 fx-muted">They go out as one post, in ${showcaseSettings(showcase.row).detail === 'range' ? 'dollar ranges' : 'percentages'}, on your profile and in your followers’ feeds.</p>`,
    confirm: 'Post', cancel: 'Not now'
  });
  if (!ok) return;
  const { error } = await supabaseClient.rpc('post_recent_trades', { trades: list });
  if (error) return window.showToast(error.hint || 'Couldn’t post them. Try again.', 'error');
  window.showToast('Posted to your profile.', 'success');
  postsChanged();
}
// Something new was posted: reload it wherever it shows.
function postsChanged() {
  feedView.uid = null;
  if (memberView.name && memberView.name === accountPlan.username && memberView.status === 'ready') memberView.status = 'stale';
  if (state.activeTab === 'member' || state.activeTab === 'feed') updateAll();
}

// ---- Who can comment on my posts (Profile, Sharing) ----
const commentPrefs = { uid: null, who: null };
async function loadCommentPrefs() {
  const uid = accountPlan.user?.id || null;
  if (!uid || !supabaseClient || commentPrefs.uid === uid) return;
  Object.assign(commentPrefs, { uid, who: null });
  const { data, error } = await supabaseClient.rpc('my_comment_settings').then(r => r, (err) => ({ error: err }));
  if (commentPrefs.uid === uid && !error && data?.who) { commentPrefs.who = data.who; renderProfileVisibility(); }
}
// ---- On the leaderboard or not (Profile, Sharing) ----
const boardPref = { uid: null, on: null, changed: 0 };
async function loadBoardPref() {
  const uid = accountPlan.user?.id || null;
  if (!uid || !supabaseClient || boardPref.uid === uid) return;
  Object.assign(boardPref, { uid, on: null });
  const { data, error } = await supabaseClient.rpc('my_leaderboard').then(r => r, (err) => ({ error: err }));
  if (boardPref.uid === uid && !error && typeof data?.on === 'boolean') { boardPref.on = data.on; renderProfileVisibility(); }
}
async function setBoardPref(on) {
  const { data, error } = await supabaseClient.rpc('set_leaderboard', { p_on: on });
  if (error) throw new Error(error.hint || error.message);
  boardPref.on = data?.on ?? on; boardPref.changed = Date.now();
}
async function setCommentPrefs(who) {
  const { data, error } = await supabaseClient.rpc('set_comment_settings', { p_who: who });
  if (error) throw new Error(error.hint || error.message);
  commentPrefs.who = data?.who || who;
}
