// ---- Someone's own page: the card on the right, and what only they see of it (comments, saved, hidden and upvoted) ----
// The right-hand card on a computer: Foo, the counts, badges, and for the owner the way to what they can change.
function memberSideHtml(data, { scene, fol, cr, joined, ownerView }) {
  const coins = ownerView && !myCoins.missing ? myCoins.data : null, have = coins ? (Number(coins.gift) || 0) + (Number(coins.earned) || 0) : null;
  if (ownerView) refreshCoins();   // at most once a minute
  const stat = (n, label, attr) => `<button type="button" class="fp-stat" ${attr}><strong>${fmtCount(n)}</strong> ${label}</button>`;
  const stats = `${fol ? followPop.stats(data.username, fol.followers, fol.following) : ''}${cr ? stat(Number(cr.cred) || 0, 'Cred', 'data-page="cred-guide"') : ''}${have == null ? '' : stat(have, have === 1 ? 'Coin' : 'Coins', 'data-page="coins-guide"')}`;
  const n = Object.keys(memberView.badges || {}).filter(id => BADGE_BY_ID[id]).length;
  const row = (icon, title, sub, attr) => `<button type="button" ${attr}>${icon}<span><b>${title}</b><small>${sub}</small></span>${lineIcon('go')}</button>`;
  return `<aside class="mb-side" aria-label="About ${escapeHtml(data.display_name || `@${data.username}`)}"><div class="mb-card">${scene}
    <div class="mb-stats">${stats}</div>
    ${Number.isNaN(joined.getTime()) ? '' : `<p class="mb-since">Joined ${escapeHtml(joined.toLocaleDateString('en-US', { month: 'long', year: 'numeric' }))}</p>`}
    ${n || (ownerView && memberView.badges) ? `<section><div class="mb-side-head"><h2>Badges</h2>${ownerView && n ? '<button type="button" data-page="profile" data-badges-jump class="fx-link">View all</button>' : ''}</div>${badgeRowHtml(memberView.badges, { own: ownerView && !n, size: 38 })}</section>` : ''}
    ${ownerView ? `<section class="mb-links"><h2>Settings</h2>${row(lineIcon('person'), 'Profile', 'Name, bio and links', 'data-page="profile" data-ptab="profile"')}${row(lineIcon('star'), 'Your Foo', 'Outfit, pet and scene', 'data-page="avatar"')}${row(visIcon(VIS_ICONS.eye, 'ic'), 'What visitors see', 'Returns, holdings and trades', 'data-member-share')}</section>` : ''}</div></aside>`;
}
// One line for the owner: who can see the page, and when their trades show.
function memberSeenHtml() {
  const s = showcase.row, wait = tradeWait(s?.delay_days, s?.trade_delay_days), seen = pageSeenBy(memberView.showcase);
  const kept = [['performance', 'returns'], ['holdings', 'holdings'], ['trades', 'trades']].filter(([k]) => seen[k] === 'followers').map(([, t]) => t), shared = seen.trades === 'followers' ? 'shared' : 'trades shared';
  const say = !accountPlan.isPublic ? ['Private', 'only you can see this page'] : !s?.enabled ? [window.folioAsks.on() ? 'You approve followers' : 'Public', 'returns and holdings aren’t shared']
    : [window.folioAsks.on() ? 'You approve followers' : 'Public', `${kept.length ? `${andMore(kept)} for followers only, ` : ''}${!s.post_activity ? 'trades aren’t shared' : wait === 90 ? `${shared} quarterly` : wait ? `${shared} after ${DELAY_WORDS[wait] || `${wait} days`}` : `${shared} as you make them`}`];
  return `<p class="mb-seen">${visIcon(accountPlan.isPublic ? VIS_ICONS.eye : VIS_ICONS.lock)}<span><b>${say[0]}</b>, ${say[1]}</span><button type="button" data-member-share class="fx-link">Change</button></p>`;
}

const MY_PAGE_NAMES = { '': 'Overview', posts: 'Posts', comments: 'Comments', saved: 'Saved', hidden: 'Hidden', upvoted: 'Upvoted' };
const MY_PAGE_NONE = {
  comments: ['No comments yet', 'What you write on posts and on stock pages is listed here.'],
  saved: ['Nothing saved yet', 'Press Save on a post to find it here later.'],
  hidden: ['Nothing hidden', 'Posts you hide are here, so you can bring them back.'],
  upvoted: ['No upvotes yet', 'Posts and comments you upvote are listed here.']
};
const myDb = { missing: false };   // before the database has my_activity()
const myPageOff = (k) => (myDb.missing && ['comments', 'upvoted'].includes(k)) || (k === 'saved' && window.folioCompare.savedState() === 'missing');
// tabs: the row of tabs. html: the open one, or null for the overview.
function myPageHtml(data) {
  if (!memberView.mine) memberView.mine = {};
  if (!memberView.mine.asked) { memberView.mine.asked = true; myPageAsk('comments'); window.folioCompare.loadSaved(); }
  const open = memberView.main && !myPageOff(memberView.main) ? memberView.main : '';
  const tabs = `<div class="mb-tabs" role="group" aria-label="Your page" data-seg-key="my-page">${Object.entries(MY_PAGE_NAMES).filter(([k]) => !myPageOff(k)).map(([k, name]) => `<button type="button" data-my-page="${k}" aria-pressed="${k === open}">${name}</button>`).join('')}</div>`;
  if (!open) return { tabs, html: null };
  if (open === 'posts') return { tabs, html: memberActivityHtml(data, true) || `<div class="blank-note">${blankHtml({ pic: 'quiet', title: 'No posts yet', text: 'Trades you share show up here.' })}</div>` };
  return { tabs, html: `<section class="fx-card mb-mine" aria-label="${MY_PAGE_NAMES[open]}"><p class="mb-only">${visIcon(VIS_ICONS.lock)}Only you see this.</p>${myListHtml(open, data)}</section>` };
}
function myListHtml(k, data) {
  const l = k === 'saved' ? savedList() : memberView.mine[k], [title, text] = MY_PAGE_NONE[k];
  if (l?.status === 'error') return `<div class="blank-note">${blankHtml({ title: 'That didn’t load', text: 'Check your connection and try again.', label: 'Try again', act: `data-my-page="${k}"` })}</div>`;
  if (!l || (['busy', 'wait'].includes(l.status) && !l.rows.length)) return skeletonHtml('feed', 4);
  const own = (memberView.mine.own?.posts || []).map(p => ({ ...p, username: data.username, display_name: data.display_name, hidden: true }));
  const rows = l.rows.map(x => k === 'comments' ? commentRowHtml(x) : k === 'saved' ? feedPostHtml(x, { plain: true }) : k === 'hidden' ? feedPostHtml({ ...x.post, hidden: true }, { plain: true })
    : x.comment ? commentRowHtml(x.comment) : feedPostHtml(x.post, { plain: true })).join('');
  const more = l.next ? `<div class="mt-3 text-center"><button type="button" data-my-more class="fx-chip" ${l.status === 'busy' ? 'disabled' : ''}>${l.status === 'busy' ? 'Loading…' : 'Show older'}</button></div>` : '';
  if (k === 'hidden' && own.length) return `<h2 class="sec-title">Your posts, hidden from everyone else</h2>${own.map(p => feedPostHtml(p, { plain: true })).join('')}${memberView.mine.own.more ? '<p class="fx-muted mt-3">The rest are under Posts, in Hidden.</p>' : ''}${rows || more ? `<h2 class="sec-title mt-6">Hidden from your feed</h2>${rows}${more}` : ''}`;
  return rows || more ? rows + more : `<div class="blank-note">${blankHtml({ pic: 'quiet', title, text })}</div>`;
}
const savedList = () => ({ status: window.folioCompare.savedState() || 'busy', rows: window.folioCompare.saved().filter(p => p.username) });
// What a comment is on, in a few words.
function postInWords(p) {
  const i = p.items?.[0] || {}, who = p.username === accountPlan.username ? 'your' : `${p.display_name || `@${p.username}`}’s`, one = p.items?.length === 1 && ['buy', 'sell'].includes(i.k);
  return one ? `${who} ${i.t} ${i.k === 'sell' ? 'sale' : 'purchase'}` : i.k === 'report' ? `${who} ${/^\d{4}-\d{2}-\d{2}$/.test(i.p) ? `${quarterLabel(i.p)} ` : ''}report` : `${who} trades`;
}
// A comment of theirs, or one they upvoted (then it says whose).
function commentRowHtml(c) {
  // Their own: all of the title is the link, so a long one wraps as one line of words.
  const lead = c.u ? '' : 'On ', on = c.stock ? `<button type="button" data-feed-stock="${escapeHtml(c.stock)}">${lead}${escapeHtml(c.stock)}</button>`
    : c.post ? `<button type="button" data-my-post="${Number(c.post.id)}">${lead}${escapeHtml(postInWords(c.post))}</button>` : `${lead}a post that isn’t shared anymore`;
  const who = c.u ? c.name || `@${c.u}` : '', n = (k, word, words) => k ? `${fmtCount(k)} ${k === 1 ? word : words}` : '';
  return rowHtml({ pic: c.u ? pics.face(c.u, who) : c.stock ? pics.stock(c.stock) : pics.icon('talk'), at: c.at, text: c.body, clip: c.body.length > 280,
    title: c.u ? `<button type="button" data-follow-open="${escapeHtml(c.u)}">${escapeHtml(who)}</button> on ${on}` : on,
    why: c.u ? null : ((w) => w ? [w, false] : null)([n(c.votes, 'upvote', 'upvotes'), n(c.replies, 'reply', 'replies'), c.edited ? 'edited' : ''].filter(Boolean).join(' · ')) });
}

// Asks for a list, or its next page.
async function myPageAsk(k, more = false) {
  const v = memberView, had = v.mine[k], rpc = (fn, args) => supabaseClient.rpc(fn, args).then(r => r, (error) => ({ error }));
  if (had?.status === 'busy') return;
  const l = v.mine[k] = { status: 'busy', rows: more ? had.rows : [], next: more ? had.next : null };
  const [{ data, error }, own] = await Promise.all([rpc('my_activity', { p_what: k, ...(more ? { p_before: had.next } : {}) }), k === 'hidden' && !more ? rpc('member_activity', { name: v.name, lim: 20, p_hidden: true }) : null]);
  if (memberView !== v || v.mine[k] !== l) return;   // they moved on, or it was asked again
  if (own && !own.error) v.mine.own = own.data;
  if (error?.code === 'PGRST202') { myDb.missing = true; Object.assign(l, { status: 'ready' }); }
  else if (error) Object.assign(l, { status: more ? 'ready' : 'error' });
  else Object.assign(l, { status: 'ready', rows: [...l.rows, ...(data?.rows || [])], next: data?.next || null });
  if (error && more) window.showToast('Couldn’t load more. Try again.', 'error');
  if (state.activeTab === 'member' && (v.main === k || myDb.missing)) renderMember();
}
function myPageLoad(more = false) {
  const k = memberView.main; if (!k || k === 'posts') return;
  if (k === 'saved') return;
  if (more || !memberView.mine[k]) { myPageAsk(k, more); if (more) renderMember(); }
}
function openMyPage(k) {
  if (k === 'saved') window.folioCompare.loadSaved(); else if (k && k !== 'posts') delete memberView.mine[k];   // the newest each time it's opened
  const moved = memberView.main !== k; memberView.main = k;
  if (k === 'posts' && memberView.postView?.side === 'hidden') { memberView.postView = null; loadMemberPosts(); }
  if (moved) writeRoute('member', true, window.scrollY);
  renderMember();
}
