// ---- One post and its comments, at #/p/<id> ----
const THREAD_SORTS = [['best', 'Best'], ['new', 'New'], ['old', 'Oldest']];
const THREAD_GONE = { author: 'Deleted by the person who wrote it', owner: 'Removed by the owner of this post', team: 'Removed by the Folio team', blocked: 'From someone you blocked', reports: 'Hidden after reports, while the Folio team takes a look' };
const threadBtn = 'inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-semibold fx-muted hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors';

async function loadThread({ quiet = false } = {}) {
  const v = threadView;
  if (!quiet) { v.status = 'loading'; renderThread(); }
  const { data, error } = supabaseClient ? await (v.ticker ? supabaseClient.rpc('stock_talk', { p_ticker: v.ticker }) : supabaseClient.rpc('post_thread', { p_post: v.id })).then(r => r, (err) => ({ error: err })) : { error: new Error('offline') };
  if (threadView !== v) return; // another post was opened
  if (error) { if (!quiet) v.status = error.code === 'PGRST202' ? 'missing' : 'error'; return renderThread(); }
  threadReady(data);
}
// The answer of post_thread, or of stock_talk on a stock's page.
function threadReady(data) {
  const v = threadView, ok = Boolean(v.ticker ? data?.open : data?.post);
  Object.assign(v, { status: ok ? 'ready' : 'missing', data, uid: accountPlan.user?.id || null, version: (v.version || 0) + 1 });
  if (ok) {
    if (v.id) commentCounts.set(v.id, Number(data.total) || 0);
    (data.comments || []).forEach(c => { if (c.u) credVotes.set(`${c.u}|c:${c.id}`, { count: Number(c.votes) || 0, mine: Boolean(c.mine), coins: c.coins, awards: Number(c.awards) || 0 }); });
  }
  renderThread();
}

const discussionPrompts = [
  ['Thesis', 'My investment thesis', 'What makes this worth owning? What would change your mind?'],
  ['Update', 'Portfolio update', 'What changed in your portfolio, and why?'],
  ['Report', 'Report takeaway', 'What stood out in the filing? Include the reporting date.'],
  ['Second opinion', 'Looking for a second opinion', 'What risk or assumption would you like others to check?'],
  ['Looking back', 'Looking back', 'What did you expect? What happened, and what did you learn?']
];
function hasDiscussionBody(text) {
  return text.trim() && !discussionPrompts.some(([, heading]) => text.trim() === heading + ' —');
}
function threadComposer(key, { value = '', label, button, autofocus = false }) {
  const v = threadView, text = v.drafts.get(key) ?? value;
  const selected = key === 'new' ? discussionPrompts.findIndex(([, h]) => text.startsWith(h + ' — ')) : -1;
  const starter = discussionPrompts[selected];
  return `<form data-prefix="${starter ? starter[1] + ' — ' : ''}" data-thread-form="${key}" class="cm-box" novalidate>
      ${key === 'new' ? `<div class="flex flex-wrap gap-1 p-2" role="group" aria-label="Optional discussion starters">
        ${discussionPrompts.map(([title], i) => `<button type="button" class="fx-chip" data-prompt="${i}" aria-pressed="${selected === i}">${title}</button>`).join('')}
        <p class="w-full px-1 fx-muted" data-prompt-hint aria-live="polite">${starter?.[2] || ''}</p></div>` : ''}
      <textarea name="body" rows="${key === 'new' ? 2 : 3}" maxlength="1000" aria-label="${escapeHtml(label)}" placeholder="${escapeHtml(label)}" ${autofocus ? 'data-autofocus' : ''}>${escapeHtml(text)}</textarea>
      <div class="cm-box-foot"><span data-thread-left class="fx-muted ${text.length > 800 ? '' : 'invisible'}">${1000 - text.length} left</span>
        <span class="flex items-center gap-1.5">${key === 'new' ? '' : `<button type="button" data-thread-cancel class="${threadBtn}">Cancel</button>`}<button type="submit" ${v.busy || !hasDiscussionBody(text) ? 'disabled' : ''} class="btn btn-main">${button}</button></span></div>
      <p data-thread-msg role="alert" class="px-3 pb-2 text-rose-600 dark:text-rose-400 empty:hidden">${v.msgFor === key ? escapeHtml(v.msg || '') : ''}</p></form>`;
}
function threadGateHtml(gate, post) {
  const box = (text, btn = '') => `<div class="cm-gate"><span class="fx-muted">${text}</span>${btn}</div>`;
  const cls = 'btn btn-main shrink-0';
  if (gate === 'sign_in') return box('Have a thought? Join in with a free account.', `<button type="button" data-thread-act="join" class="${cls}">Join the conversation</button>`);
  if (gate === 'username') return box('Pick a username first, so people know who’s talking.', `<button type="button" data-page="profile" data-ptab="profile" class="${cls}">Pick a username</button>`);
  if (gate === 'followers' && window.folioAsks.asked(post.username)) return box(`You asked to follow @${escapeHtml(post.username)}. You can comment once they say yes.`);
  if (gate === 'followers') return box(`Only followers can comment on @${escapeHtml(post.username)}’s posts.`, `<button type="button" data-thread-act="follow" class="${cls}">Follow</button>`);
  return box('Comments are off for this member’s posts.');
}
// Comments as a tree, each level sorted: most upvoted, newest or oldest first.
function threadTree(list, sort) {
  const kids = new Map();
  list.forEach(c => { const k = c.parent || 0; if (!kids.has(k)) kids.set(k, []); kids.get(k).push(c); });
  const votes = (c) => (Number(c.votes) || 0) + (Number(c.coins) || 0) / 100;
  const by = sort === 'new' ? (a, b) => b.id - a.id : sort === 'old' ? (a, b) => a.id - b.id : (a, b) => votes(b) - votes(a) || b.id - a.id;
  // Replies read as a conversation, so under a comment "New" keeps the newest first but "Best" breaks ties by age.
  const byReply = sort === 'best' ? (a, b) => votes(b) - votes(a) || a.id - b.id : by;
  kids.forEach((v, k) => v.sort(k ? byReply : by));
  return kids;
}
function threadCommentHtml(c, kids, level, ctx) {
  const v = threadView, replies = kids.get(c.id) || [], folded = v.folded.has(c.id);
  const count = (id) => (kids.get(id) || []).reduce((n, k) => n + 1 + count(k.id), 0);
  const mine = c.u && c.u === accountPlan.username, op = c.u && c.u === ctx.owner;
  // Deep threads stop moving right, so words keep their room on a phone.
  const flat = level >= ctx.maxLevel, to = flat && c.parent ? ctx.byId.get(c.parent)?.u : '';
  const below = !folded && replies.length ? replies.map(k => threadCommentHtml(k, kids, level + 1, ctx)).join('') : '';
  const when = `<span class="fx-muted" title="${escapeHtml(new Date(c.at).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' }))}">${escapeHtml(timeAgo(c.at))}${c.edited ? ' · edited' : ''}</span>`;
  const head = c.gone ? `<span class="fx-muted italic">${THREAD_GONE[c.gone] || 'Removed'}</span>`
    : `<button type="button" data-follow-open="${escapeHtml(c.u)}" class="font-semibold text-slate-900 dark:text-white hover:underline truncate">${escapeHtml(c.name || `@${c.u}`)}</button>${op ? '<span class="cm-op">Author</span>' : ''}${mine && !op ? '<span class="cm-op">You</span>' : ''}${c.holds ? `<span class="cm-op">Holds ${escapeHtml(v.ticker)}</span>` : ''}${when}`;
  const n = folded ? count(c.id) : 0;
  const canRemove = mine || ctx.mine || ctx.admin;
  const item = (act, label, tone = '') => `<button type="button" role="menuitem" data-thread-do="${act}" data-c="${c.id}" class="block w-full text-left px-3 py-2 hover:bg-slate-100 dark:hover:bg-slate-800 ${tone}">${label}</button>`;
  const red = 'text-rose-600 dark:text-rose-400';
  const menu = v.menu !== c.id ? '' : `<div role="menu" class="cm-menu">${mine ? item('edit', 'Edit') : ''}${canRemove ? item('remove', mine ? 'Delete' : 'Remove comment', red) : ''}${mine ? '' : item('report', 'Report')}</div>`;
  const actions = c.gone ? '' : `<div class="cm-acts">${credVoteBtn(c.u, `c:${c.id}`, '', ctx.gate === 'ok' || ctx.gate === 'sign_in' ? `<button type="button" data-thread-do="reply" data-c="${c.id}" class="${threadBtn}">${commentIcon}Reply</button>` : '')}
      ${accountPlan.user ? `<span class="relative"><button type="button" data-thread-do="menu" data-c="${c.id}" aria-haspopup="menu" aria-expanded="${v.menu === c.id}" aria-label="More for this comment" class="${threadBtn}"><svg class="w-3.5 h-3.5" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><circle cx="3" cy="8" r="1.3"/><circle cx="8" cy="8" r="1.3"/><circle cx="13" cy="8" r="1.3"/></svg></button>${menu}</span>` : ''}</div>`;
  const body = folded ? '' : `${c.gone ? '' : v.editing === c.id ? threadComposer(`e${c.id}`, { value: c.body, label: 'Edit your comment', button: 'Save', autofocus: true })
    : `<div class="cm-body">${to ? `<span class="fx-muted">↳ @${escapeHtml(to)} </span>` : ''}${richText(c.body)}</div>`}${v.editing === c.id ? '' : actions}
      ${v.replyTo === c.id ? threadComposer(`r${c.id}`, { label: `Reply to @${c.u}`, button: 'Reply', autofocus: true }) : ''}`;
  const fold = replies.length ? `<button type="button" data-thread-do="fold" data-c="${c.id}" aria-expanded="${!folded}" aria-label="${folded ? `Show ${n} repl${n === 1 ? 'y' : 'ies'}` : 'Hide replies'}" class="cm-line"></button>` : '';
  return `<article id="c-${c.id}" class="cm ${v.fresh === c.id ? 'cm-new' : ''}">
      <div class="cm-rail">${c.gone ? '<span class="cm-blank" aria-hidden="true"></span>' : `<button type="button" data-follow-open="${escapeHtml(c.u)}" tabindex="-1" aria-hidden="true">${avatarImg(c.u, 'cm-face')}</button>`}${folded || flat ? '' : fold}</div>
      <div class="min-w-0"><div class="cm-head">${head}${folded ? `<button type="button" data-thread-do="fold" data-c="${c.id}" class="${threadBtn} !text-slate-900 dark:!text-white">Show ${n} repl${n === 1 ? 'y' : 'ies'}</button>` : ''}</div>
        ${body}${flat ? '' : below}</div></article>${flat ? below : ''}`;
}

function renderThread() {
  const v = threadView, el = document.getElementById(v.ticker ? 'rs-talk' : 'post-body');
  if (!el || !(v.id || v.ticker)) return;
  if (v.status === 'idle' || (v.status === 'ready' && v.uid !== (accountPlan.user?.id || null))) return void loadThread();
  // Background refreshes must not disturb someone who is typing.
  const key = JSON.stringify([v.id, v.ticker, v.all, v.status, v.version, v.sort, [...v.folded], v.replyTo, v.editing, v.menu, v.busy, v.msg, v.msgFor, v.fresh, accountPlan.username, innerWidth < 640]);
  if (el.dataset.key === key && el.childElementCount) return;
  const active = el.contains(document.activeElement) && document.activeElement.name === 'body' ? [document.activeElement.form.dataset.threadForm, document.activeElement.selectionStart] : null;
  el.dataset.key = key;
  if (v.status === 'loading') { el.innerHTML = `<div class="fx-card p-4">${skeletonHtml('people', 4)}</div>`; return; }
  if (v.status !== 'ready') {
    el.innerHTML = `<div class="fx-card p-8 text-center space-y-3 text-sm"><p class="fx-muted">${v.status === 'error' ? 'Couldn’t load this post. Check your connection and try again.' : 'This post isn’t shared anymore, or it never existed.'}</p>
      <button type="button" ${v.status === 'error' ? 'data-thread-act="retry"' : 'data-page="home"'} class="fx-chip">${v.status === 'error' ? 'Try again' : 'Go to Home'}</button></div>`;
    return;
  }
  const { comments = [], gate, total } = v.data, post = v.data.post || {};   // no post on a stock's page
  if ('hidden' in post) postState.v2 = true;
  if (v.id) { document.title = `${post.display_name || `@${post.username}`} · Folio`; feedMine(); }
  const kids = threadTree(comments, v.sort);
  const ctx = { owner: post.username, mine: v.id > 0 && post.username === accountPlan.username, admin: v.data.admin, gate, maxLevel: innerWidth < 640 ? 3 : 7, byId: new Map(comments.map(c => [c.id, c])) };
  // On a stock's page the first three show, and the rest behind a button.
  if (v.fresh) v.all = true;
  const top = kids.get(0) || [], some = v.ticker && !v.all && top.length > 3 ? top.slice(0, 3) : top;
  const list = some.map(c => threadCommentHtml(c, kids, 0, ctx)).join('') + (some.length < top.length ? `<button type="button" data-thread-act="all" class="btn mt-4">Show all ${fmtCount(total)} comments</button>` : '');
  const seg = comments.length > 1 ? `<div class="fx-seg text-xs" role="group" aria-label="Sort comments" data-seg-key="thread-sort">${THREAD_SORTS.map(([k, l]) => `<button type="button" data-thread-sort="${k}" aria-pressed="${v.sort === k}">${l}</button>`).join('')}</div>` : '';
  el.innerHTML = `${post.hidden ? '<div class="post-offer !mt-0 mb-3 text-xs"><p>You hid this post. Nobody else can open it.</p></div>' : ''}${v.ticker ? '' : feedPostHtml(post, { page: true })}
    <section aria-label="Comments" class="text-xs${v.ticker ? '' : ' pt-4'}">
      <div class="flex items-center justify-between gap-3 min-h-[2rem]"><h2 class="sec-title">${v.ticker ? `Talk about ${escapeHtml(v.ticker)}` : total ? `${fmtCount(total)} comment${total === 1 ? '' : 's'}` : 'Comments'}</h2>${seg}</div>
      <div class="mt-3">${gate === 'ok' ? `${threadComposer('new', { label: v.ticker ? `What do you think about ${v.ticker}, and why?` : ctx.mine ? 'Add a comment' : `What do you think? Say it kindly.`, button: 'Comment' })}` : threadGateHtml(gate, post)}</div>
      ${list ? `<div class="mt-5 space-y-1">${list}</div>` : `<p class="py-10 text-center fx-muted">${gate === 'off' ? 'No comments.' : 'No comments yet. Be the first to say something.'}</p>`}
      <p class="mt-6 text-[11px] fx-muted">Comments are members’ own opinions, not financial advice.${v.ticker ? ' “Holds” means it’s in the portfolio they share.' : ''}</p>
    </section>`;
  const menu = el.querySelector('.cm-menu');
  if (menu && menu.getBoundingClientRect().right > innerWidth - 8) menu.classList.add('cm-menu-left');
  hydrateCredVotes();
  if (v.id) loadThreadMoves(post);
  const want = el.querySelector('[data-autofocus]') || (active && el.querySelector(`[data-thread-form="${active[0]}"] textarea`));
  if (want) { want.focus({ preventScroll: true }); const at = active && want.form.dataset.threadForm === active[0] ? active[1] : want.value.length; want.setSelectionRange(at, at); growBox(want); }
  if (v.fresh) { document.getElementById(`c-${v.fresh}`)?.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); v.fresh = 0; el.dataset.key = ''; }
}
// "Up 4% since they bought", as in the feed.
function loadThreadMoves(post) {
  if (threadView.moved) return;
  threadView.moved = true;
  const v = threadView, before = feedMoves.moves.size;
  window.folioCompare.loadSaved();
  window.folioCompare.load([post.username]).then(got => { if (got && threadView === v) { v.version += 1; renderThread(); } });
  loadFeedMoves([post]).then(() => { if (threadView === v && feedMoves.moves.size > before) { v.version += 1; renderThread(); } }).catch(() => {});
}

async function submitComment(form) {
  const v = threadView, key = form.dataset.threadForm, text = form.elements.body.value.trim();
  if (v.busy || !hasDiscussionBody(text)) return;
  const local = bioLinkProblem(text).replace(/^Bios/, 'Comments');
  if (local) { Object.assign(v, { msg: local, msgFor: key }); return renderThread(); }
  v.drafts.set(key, form.elements.body.value);
  Object.assign(v, { busy: true, msg: '', msgFor: '' }); renderThread();
  const id = Number(key.slice(1)) || null;
  const { data, error } = await (key[0] === 'e' ? supabaseClient.rpc('comment_edit', { p_id: id, p_body: text })
    : v.ticker ? supabaseClient.rpc('stock_talk_add', { p_ticker: v.ticker, p_body: text, p_parent: key === 'new' ? null : id }) : supabaseClient.rpc('comment_add', { p_post: v.id, p_body: text, p_parent: key === 'new' ? null : id })).then(r => r, (err) => ({ error: err }));
  v.busy = false;
  if (error) { Object.assign(v, { msg: error.hint || 'Couldn’t send that. Your words are still here, so try again.', msgFor: key }); return renderThread(); }
  v.drafts.delete(key);
  if (key[0] === 'e') v.editing = 0; else { v.replyTo = key === 'new' ? v.replyTo : 0; v.fresh = Number(data?.id) || 0; }
  document.activeElement?.blur();
  await loadThread({ quiet: true });
}
async function removeComment(id) {
  const c = threadView.data.comments.find(x => x.id === id); if (!c) return;
  const mine = c.u === accountPlan.username;
  const ok = await window.folioAsk({ title: mine ? 'Delete your comment?' : 'Remove this comment?', body: `<p>${mine ? 'It’s erased for good. Replies to it stay.' : `Nobody will see what @${escapeHtml(c.u)} wrote. Replies to it stay.`}</p>`, confirm: mine ? 'Delete' : 'Remove', tone: 'warn' });
  if (!ok) return;
  const { error } = await supabaseClient.rpc('comment_remove', { p_id: id });
  if (error) return window.showToast(error.hint || 'Couldn’t remove it. Try again.', 'error');
  loadThread({ quiet: true });
}
async function reportComment(id) {
  const v = threadView, c = v.data.comments.find(x => x.id === id); if (!c) return;
  const opt = (k, l) => `<label class="flex items-center gap-2 py-1.5 cursor-pointer"><input type="radio" name="cm-why" value="${k}" ${k === 'spam' ? 'checked' : ''} /> ${l}</label>`;
  let why = 'spam';
  const pick = (e) => { if (e.target.name === 'cm-why') why = e.target.value; };
  document.addEventListener('change', pick);
  const ok = await window.folioAsk({ title: 'Report this comment', body: `<p>The Folio team takes a look. @${escapeHtml(c.u)} won’t know it was you.</p><div class="mt-2">${opt('spam', 'Spam or advertising')}${opt('abuse', 'Hateful or harassing')}${opt('scam', 'A scam, or asks for money or passwords')}${opt('other', 'Something else')}</div>`, confirm: 'Report' });
  document.removeEventListener('change', pick);
  if (!ok) return;
  const { error } = await supabaseClient.rpc('comment_report', { p_id: id, p_reason: why });
  window.showToast(error ? error.hint || 'Couldn’t send the report. Try again.' : 'Thanks. The Folio team will take a look.', error ? 'error' : 'success');
  if (!error) loadThread({ quiet: true });
}

for (const el of [document.getElementById('post-body'), document.getElementById('rs-talk')]) {
  el.addEventListener('submit', (e) => { const f = e.target.closest('[data-thread-form]'); if (f) { e.preventDefault(); submitComment(f); } });
  el.addEventListener('input', (e) => {
    const f = e.target.closest('[data-thread-form]'); if (!f) return;
    const text = e.target.value, left = f.querySelector('[data-thread-left]');
    threadView.drafts.set(f.dataset.threadForm, text);
    f.querySelector('[type="submit"]').disabled = threadView.busy || !hasDiscussionBody(text);
    left.textContent = `${1000 - text.length} left`; left.classList.toggle('invisible', text.length <= 800);
    growBox(e.target);
  });
  el.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && e.target.name === 'body') { e.preventDefault(); submitComment(e.target.form); }
    if (e.key === 'Escape' && threadView.menu) { threadView.menu = 0; renderThread(); }
  });
  el.addEventListener('click', (e) => {
    const v = threadView, hit = (s) => e.target.closest(s);
    const prompt = hit('[data-prompt]');
    if (prompt) {
      const form = prompt.form, box = form.elements.body, active = prompt.getAttribute('aria-pressed') !== 'true';
      const [, heading, hint] = discussionPrompts[prompt.dataset.prompt];
      const before = form.dataset.prefix || '';
      const body = before && box.value.startsWith(before) ? box.value.slice(before.length) : box.value;
      const prefix = active ? heading + ' — ' : '';
      if ((prefix + body).length > box.maxLength) return window.showToast('Shorten your comment to add a heading.');
      form.querySelectorAll('[data-prompt]').forEach(b => b.setAttribute('aria-pressed', String(active && b === prompt)));
      form.querySelector('[data-prompt-hint]').textContent = active ? hint : '';
      form.dataset.prefix = prefix;
      box.value = prefix + body;
      box.dispatchEvent(new Event('input', { bubbles: true }));
      box.focus();
      return;
    }
    const st = hit('[data-feed-stock]')?.dataset.feedStock; if (st) return window.openStock(st);
    const who = hit('[data-follow-open]')?.dataset.followOpen; if (who) return window.openMember(who);
    const sort = hit('[data-thread-sort]')?.dataset.threadSort; if (sort) { v.sort = sort; return renderThread(); }
    if (hit('[data-thread-cancel]')) { Object.assign(v, { replyTo: 0, editing: 0, msg: '', msgFor: '' }); return renderThread(); }
    const act = hit('[data-thread-act]')?.dataset.threadAct;
    if (act === 'join') return window.openAuthModal('signup');
    if (act === 'retry') return loadThread();
    if (act === 'all') { v.all = true; return renderThread(); }
    if (act === 'follow') return followMember(v.data.post.username, true).then(() => loadThread({ quiet: true }));
    const b = hit('[data-thread-do]'); if (!b) return;
    const id = Number(b.dataset.c), what = b.dataset.threadDo;
    if (what === 'fold') { if (!v.folded.delete(id)) v.folded.add(id); return renderThread(); }
    if (what === 'menu') { v.menu = v.menu === id ? 0 : id; return renderThread(); }
    v.menu = 0;
    if (what === 'reply') { if (!accountPlan.user) return window.openAuthModal('signup'); Object.assign(v, { replyTo: v.replyTo === id ? 0 : id, editing: 0, msg: '', msgFor: '' }); return renderThread(); }
    if (what === 'edit') { Object.assign(v, { editing: id, replyTo: 0, msg: '', msgFor: '' }); return renderThread(); }
    renderThread();
    if (what === 'remove') return removeComment(id);
    if (what === 'report') return reportComment(id);
  });
}
document.addEventListener('click', (e) => { if (threadView.menu && !e.target.closest('[data-thread-do="menu"],.cm-menu')) { threadView.menu = 0; renderThread(); } });
