// ---- Activity feed: posts from the people you follow ----
const timeAgo = (iso) => {
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (!Number.isFinite(s)) return '';
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  if (s < 86400 * 7) return `${Math.floor(s / 86400)}d ago`;
  return new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
};
const pctTxt = (v) => `${Number(v).toLocaleString('en-US', { maximumFractionDigits: 1 })}%`;
// What a stock has done since a trade, and what it means to the reader. Prices are real closes only, never estimates.
const feedMoves = { owned: new Map(), watched: new Set(), moves: new Map() };
const moveKey = (i) => `${String(i.t).toUpperCase()}|${i.d}`;
function feedMine() {
  feedMoves.owned = new Map(computePortfolio(null, 'all').openHoldings.map(h => [h.ticker.toUpperCase(), Number(h.weight) || 0]));
  feedMoves.watched = new Set(state.watchlist.map(w => String(w.ticker).toUpperCase()));
}
async function loadFeedMoves(list = feedView.posts) {
  const from = shiftDate(TODAY_STR, { days: -360 });
  const items = list.flatMap(p => Array.isArray(p.items) ? p.items : []).filter(i => (i.k === 'buy' || i.k === 'sell') && i.t && i.d >= from && i.d < TODAY_STR && !feedMoves.moves.has(moveKey(i)));
  const syms = [...new Set(items.map(i => String(i.t).toUpperCase()))].slice(0, 36); if (!syms.length) return;
  const hist = await MarketClient.fetchHistory(syms, '1y', '1d');
  for (const i of items) {
    const bars = hist[String(i.t).toUpperCase()]?.bars; if (!bars?.length || bars[0].date > i.d) continue;
    const then = closeOnOrBefore(bars, i.d), now = Number(bars[bars.length - 1].close);
    if (then > 0 && now > 0 && bars[bars.length - 1].date > i.d) feedMoves.moves.set(moveKey(i), (now / then - 1) * 100);
  }
  if (state.activeTab === 'feed') renderFeed();
}
// Posts from the server carry the side in k ('buy' or 'sell').
const itemSold = (i) => (i.s || i.k) === 'sell';
function itemNote(i) {
  const t = String(i.t || '').toUpperCase(), m = feedMoves.moves.get(moveKey(i)), mine = state.activeTab === 'member' && memberView.name === accountPlan.username && !memberView.asVisitor, own = mine ? null : feedMoves.owned.get(t), notes = [];
  if (m != null) notes.push(Math.abs(m) < 0.05 ? 'No change in price since' : `<span class="${m > 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'} font-semibold">${m > 0 ? 'Up' : 'Down'} ${pctTxt(Math.abs(m))}</span> since ${mine ? 'you' : 'they'} ${itemSold(i) ? 'sold' : 'bought'}`);
  if (own != null) notes.push(`You own it too${own >= 0.1 ? `, ${pctTxt(own)} of your portfolio` : ''}`);
  else if (!mine && feedMoves.watched.has(t)) notes.push('On your watchlist');
  return notes.length ? `<span class="block text-xs fx-muted">${notes.join(' · ')}</span>` : '';
}
// One line per change in a post. Tickers open the stock page.
function postItemHtml(i, dated = true) {
  const tk = i.t ? `<button type="button" data-feed-stock="${escapeHtml(i.t)}" class="font-ticker font-semibold text-slate-900 dark:text-white hover:text-slate-900 dark:hover:text-white">${escapeHtml(i.t)}</button>` : '';
  const dot = (c) => `<span class="w-1.5 h-1.5 rounded-full shrink-0 mt-1.5 ${c}" aria-hidden="true"></span>`;
  const line = (c, html) => `<li class="flex items-start gap-2">${dot(c)}<span>${html}</span></li>`;
  const up = 'bg-emerald-500', down = 'bg-rose-500', neutral = 'bg-slate-400', star = 'bg-amber-400';
  switch (i.k) {
    case 'report': return reportItemHtml(i);
    case 'started': return line(neutral, 'Started sharing their trades');
    case 'buy': case 'sell': {
      const sell = itemSold(i);
      const verb = sell ? (i.all ? `Sold all of ${tk}` : `Sold some ${tk}`) : (i.new ? `Opened a position in ${tk}` : `Bought more ${tk}`);
      const chg = Number(i.chg);
      const extra = i.rng ? escapeHtml(i.rng)
        : (!i.new && !i.all && Number.isFinite(chg) && chg !== 0) ? `position ${pctTxt(Math.abs(chg))} ${chg > 0 ? 'bigger' : 'smaller'}` : '';
      const when = dated && i.d ? new Date(`${i.d}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', ...(i.d.slice(0, 4) === TODAY_STR.slice(0, 4) ? {} : { year: 'numeric' }) }) : '';
      const meta = [extra, when].filter(Boolean).join(' · ');
      return line(sell ? down : up, `${verb}${meta ? ` <span class="fx-muted">· ${meta}</span>` : ''}${itemNote(i)}`);
    }
    case 'new': return line(up, `Added ${tk} <span class="fx-muted">· now ${pctTxt(i.to)} of the portfolio</span>`);
    case 'sold': return line(down, `Sold all of ${tk}`);
    case 'top_in': return line(up, `${tk} joined the top 5 <span class="fx-muted">· ${pctTxt(i.to)}</span>`);
    case 'top_out': return line(neutral, `${tk} left the top 5`);
    case 'up': return line(up, `${tk} went from ${pctTxt(i.from)} to <span class="font-semibold">${pctTxt(i.to)}</span> of the portfolio`);
    case 'down': return line(down, `${tk} went from ${pctTxt(i.from)} to <span class="font-semibold">${pctTxt(i.to)}</span> of the portfolio`);
    case 'ret': return line(star, `Up <span class="font-semibold">${pctTxt(i.to)}</span> over the past year`);
    case 'beat': return line(star, `Beating the ${escapeHtml(i.bench || 'benchmark')} by <span class="font-semibold">${escapeHtml(String(i.to))} points</span> over the past year`);
    case 'arena': return line(star, `Moved into the <span class="font-semibold">top ${100 - Number(i.to)}%</span> of Folio members in the Arena`);
    default: return '';
  }
}
// A report: the biggest holdings at a month or quarter end, and what came and went since the one before.
function reportItemHtml(i) {
  const tk = (t) => `<button type="button" data-feed-stock="${escapeHtml(t)}" class="font-ticker font-semibold text-slate-900 dark:text-white hover:underline">${escapeHtml(t)}</button>`;
  const top = Array.isArray(i.top) ? i.top : [], max = Math.max(1, ...top.map(h => Number(h.w) || 0));
  const all = i.scope === 'all', names = (list) => list.map(tk).join(', ');
  const moves = [i.new?.length ? `<span><span class="fx-muted">${all ? 'New' : 'Joined the top 5'}:</span> ${names(i.new)}</span>` : '', i.gone?.length ? `<span><span class="fx-muted">${all ? 'Gone' : 'Left the top 5'}:</span> ${names(i.gone)}</span>` : ''].filter(Boolean);
  return `<li class="list-none"><div class="text-sm font-semibold text-slate-900 dark:text-white">${escapeHtml(i.q ? quarterLabel(i.p) : reportMonth(i.p))} report</div>
    <div class="fx-muted text-xs mt-0.5">${top.length < Number(i.n) ? `Top ${top.length} of ${fmtCount(i.n)} holdings` : `${fmtCount(top.length)} biggest holding${top.length === 1 ? '' : 's'}`} on ${escapeHtml(fmtShortDate(`${i.p}T12:00:00`))}</div>
    <ul class="mt-3 space-y-2">${top.map(h => `<li class="post-bar">${tk(h.t)}<span><span style="width:${Math.max(2, (Number(h.w) || 0) / max * 100).toFixed(1)}%"></span></span><span class="font-mono text-right">${pctTxt(h.w)}</span></li>`).join('')}</ul>
    ${moves.length ? `<div class="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-xs">${moves.join('')}</div>` : i.since ? '<div class="mt-3 text-xs fx-muted">Same stocks as the report before.</div>' : ''}</li>`;
}
// under: the post sits under a date heading on a profile, so it doesn't repeat the date.
function postHtml(p, author, { under = false } = {}) {
  const items = Array.isArray(p.items) ? p.items : [];
  const first = items.slice(0, 4).map(i => postItemHtml(i, !under)).join('');
  const rest = items.slice(4).map(i => postItemHtml(i, !under)).join('');
  const trades = items.filter(i => i.k === 'buy' || i.k === 'sell').length, bought = items.filter(i => i.k === 'buy').length, sold = trades - bought;
  const changes = trades || items.filter(i => ['new', 'sold', 'top_in', 'top_out', 'up', 'down'].includes(i.k)).length;
  const asOf = p.as_of && Math.abs(new Date(p.created_at) - new Date(p.as_of)) > 36e5 * 12
    ? ` · <span ${pillNote('Shared later', 'This member waits before their updates show.')}>as of ${escapeHtml(new Date(p.as_of).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }))}</span>` : '';
  const when = p.quiet ? '' : `<span class="fx-muted whitespace-nowrap">${escapeHtml(timeAgo(p.created_at))}${asOf}</span>`; // history: its own date is enough
  const title = items[0]?.recap ? 'Recent trades' : changes >= 3 ? (trades ? [bought ? `Bought ${bought}` : '', sold ? `${bought ? 'sold' : 'Sold'} ${sold}` : ''].filter(Boolean).join(', ') : `Made ${changes} changes`) : '';
  const body = `${title ? `<div class="text-sm font-semibold text-slate-900 dark:text-white">${title}</div>` : ''}
    <ul class="space-y-1.5 text-sm text-slate-700 dark:text-slate-200">${first}</ul>
    ${rest ? `<details class="group"><summary class="cursor-pointer text-slate-900 dark:text-white font-semibold list-none">Show ${items.length - 4} more</summary><ul class="mt-1.5 space-y-1.5 text-sm text-slate-700 dark:text-slate-200">${rest}</ul></details>` : ''}
    ${postActionsHtml(author?.username || memberView.data?.username, p.id, p.hidden, items[0]?.q ? `f:${items[0].p}` : undefined)}`;
  if (!author) return `<article class="${under ? 'pf-post' : 'py-3'} text-xs space-y-1.5">${under ? '' : `<div>${when}</div>`}${body}</article>`;
  const u = escapeHtml(author.username), name = escapeHtml(author.display_name || `@${author.username}`);
  return `<article class="fx-card post text-xs"><button type="button" data-follow-open="${u}" aria-label="${name}" class="shrink-0">${avatarImg(author.username, 'w-9 h-9')}</button>
    <div class="min-w-0 flex-1 space-y-1"><div class="flex flex-wrap items-center gap-x-1.5 gap-y-0.5"><button type="button" data-follow-open="${u}" class="text-[13px] font-semibold text-slate-900 dark:text-white hover:underline">${name}</button>${author.is_pro ? '<span class="px-1.5 py-px rounded-full text-[11px] font-semibold bg-slate-900/[.06] dark:bg-white/10 text-slate-700 dark:text-slate-200" data-pill="pro">Pro</span>' : ''}${trustTag(author.username)}${author.display_name ? `<span class="fx-muted">@${u}</span>` : ''}${when ? `<span class="fx-muted" aria-hidden="true">·</span>${when}` : ''}</div>
    ${body}</div></article>`;
}

const feedView = { uid: null, status: 'idle', posts: [], more: false, suggestions: null, unavailable: false, events: [], mode: 'all', open: new Set() }; // open: bursts of posts someone unfolded
// One trade by an insider or a member of Congress in a stock you own.
function stockEventHtml(e) {
  const tk = `<button type="button" data-feed-stock="${escapeHtml(e.ticker)}" class="font-ticker font-semibold text-slate-900 dark:text-white hover:text-slate-900 dark:hover:text-white">${escapeHtml(e.ticker)}</button>`;
  const buy = e.side === 'buy', shown = e.src === 'congress' || isPro();   // which way insiders went is part of Pro
  const who = e.src === 'congress' ? `${e.role === 'Senator' ? 'Sen.' : 'Rep.'} ${escapeHtml(e.who)}${e.party ? ` (${escapeHtml(e.party)})` : ''}` : `${escapeHtml(e.who)}${e.role ? `, ${escapeHtml(e.role)}` : ''}`;
  const size = e.src === 'congress' ? (e.amount ? ` · ${escapeHtml(e.amount)}` : '') : (Number(e.value) > 0 ? ` · about $${Number(e.value) >= 1e6 ? `${(e.value / 1e6).toFixed(1)}M` : `${Math.max(1, Math.round(e.value / 1e3))}K`}` : '');
  const when = e.trade_date ? ` · traded ${new Date(`${e.trade_date}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}` : '';
  return `<article class="fx-card post text-xs">
    <span class="w-9 h-9 rounded-full ${e.src === 'congress' ? 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200' : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200'} font-semibold flex items-center justify-center shrink-0 text-[11px]">${e.src === 'congress' ? 'Gov' : 'Ins'}</span>
    <div class="min-w-0 flex-1 space-y-1">
      <div class="fx-muted">${e.src === 'congress' ? 'Congress' : 'Company insider'} · in a stock you own · ${escapeHtml(timeAgo(e.at_))}</div>
      <div class="text-slate-700 dark:text-slate-200"><span class="font-semibold">${who}</span> ${!shown ? 'reported a trade in' : buy ? '<span class="font-semibold text-emerald-700 dark:text-emerald-400">bought</span>' : e.side === 'exchange' ? 'exchanged' : '<span class="font-semibold text-rose-600 dark:text-rose-400">sold</span>'} ${tk}<span class="fx-muted">${size}${when}</span></div>
      ${shown ? '' : `<div class="text-[11px] fx-muted"><button type="button" onclick="window.switchTab('membership')" class="font-semibold text-slate-900 dark:text-white underline decoration-slate-300 dark:decoration-slate-600 underline-offset-4 hover:decoration-current">Pro</button> shows whether they bought or sold.</div>`}
    </div></article>`;
}
// More than three posts from one person at one moment: the first two show, the rest fold behind a button.
function foldBursts(items) {
  const out = [];
  for (let i = 0; i < items.length;) {
    const p = items[i].post; let j = i + 1;
    if (p) while (items[j]?.post && items[j].post.username === p.username && Math.abs(new Date(items[j].at) - new Date(p.created_at)) < 6e4) j++;
    const run = items.slice(i, j).map(x => x.html), fold = run.length > 3 && !feedView.open.has(p.id);
    out.push(...(fold ? run.slice(0, 2) : run));
    if (fold) out.push(`<div class="post-fold"><button type="button" data-feed-unfold="${Number(p.id)}" class="fx-chip">Show ${run.length - 2} more trades from ${escapeHtml(p.display_name || `@${p.username}`)}</button></div>`);
    i = j;
  }
  return out.join('');
}
async function loadFeed(more = false) {
  loadCommentPrefs().catch(() => {});
  const uid = accountPlan.user?.id || null;
  if (!uid || !supabaseClient) { Object.assign(feedView, { uid, status: 'idle' }); return renderFeed(); }
  if (!more) Object.assign(feedView, { uid, status: 'loading', posts: [], more: false });
  else feedView.status = 'more';
  renderFeed();
  const before = more ? feedView.posts[feedView.posts.length - 1]?.id : null;
  // Trades by insiders and members of Congress in the stocks you own, mixed in with posts.
  const mine = [...new Set(computePortfolio(null, 'all').openHoldings.map(h => h.ticker.toUpperCase()))];
  const ev = more || !mine.length ? Promise.resolve({ data: more ? feedView.events : [] })
    : supabaseClient.rpc('stock_events', { p_tickers: mine, p_lim: 40 }).then(r => r, () => ({ data: [] }));
  const [f, sug, evs] = await Promise.all([
    supabaseClient.rpc('my_feed', { before_id: before, lim: 30 }),
    more ? Promise.resolve({ data: feedView.suggestions }) : supabaseClient.rpc('feed_suggestions', { lim: 6 }).then(r => r, () => ({ data: null })),
    ev
  ]);
  feedView.events = Array.isArray(evs.data) ? evs.data : [];
  if (feedView.uid !== uid) return;
  if (f.error) { Object.assign(feedView, { status: 'error', unavailable: f.error.code === 'PGRST202' }); return renderFeed(); }
  Object.assign(feedView, { status: 'ready', posts: [...(more ? feedView.posts : []), ...(f.data || [])], more: (f.data || []).length === 30, suggestions: sug.data || [] });
  renderFeed();
  loadFeedMoves().catch(() => {});
}
function renderFeed() {
  const el = document.getElementById('feed-body');
  if (!el) return;
  const uid = accountPlan.user?.id || null;
  if (!uid) {
    el.innerHTML = `<div class="blank-note">${blankHtml({ pic: 'friends', title: 'Find your people', text: 'Follow investors on Folio and see what they buy and sell, in percentages, right here.', label: 'Create a free account', act: 'data-acct-action="signup"' })}</div>`;
    return;
  }
  if (feedView.uid !== uid || feedView.status === 'idle') { loadFeed().catch(() => {}); return; }
  if (feedView.status === 'loading') { el.innerHTML = `<div class="fx-card p-4">${skeletonHtml('people', 4)}</div>`; return; }
  if (feedView.status === 'error') { el.innerHTML = `<div class="fx-card p-8 text-center text-sm fx-muted">${feedView.unavailable ? 'The feed isn’t available yet. Check back soon.' : 'Couldn’t load your feed. Check your connection and try again.'}</div>`; return; }
  const mine = showcase.noActivity ? '' : !showcase.row?.enabled || !showcase.row?.post_activity
    ? `<div class="fx-card fx-first flex flex-wrap items-center justify-between gap-x-3 gap-y-2 text-xs !pt-0"><span class="fx-muted">Your own trades aren’t shared here yet.</span><button type="button" data-feed-act="share" class="fx-chip">Share my trades</button></div>` : '';
  const sugg = (feedView.suggestions || []).length ? `<div class="fx-card p-4 text-xs"><h2 class="sec-title">People to follow</h2>${feedView.suggestions.some(u => u.ret > 0 && u.confirmed != null) ? `<p class="fx-muted mt-0.5">Ranked by past-year return, not by followers.${feedView.suggestions.some(u => u.confirmed) && feedView.suggestions.some(u => u.ret > 0 && !u.confirmed) ? ' Results confirmed on the leaderboard come first.' : ''}</p>` : ''}
      <ul class="mt-2 divide-y divide-slate-100 dark:divide-slate-800">${feedView.suggestions.map(u => `<li class="flex items-center gap-3 py-2.5">
        ${avatarImg(u.username, 'w-8 h-8')}
        <button type="button" data-follow-open="${escapeHtml(u.username)}" class="min-w-0 flex-1 text-left"><span class="block font-semibold text-slate-900 dark:text-white truncate">${escapeHtml(u.display_name || `@${u.username}`)}</span><span class="block fx-muted truncate">${u.display_name ? `@${escapeHtml(u.username)} · ` : ''}${fmtCount(u.followers)} follower${Number(u.followers) === 1 ? '' : 's'}</span></button>
        ${trustTag(u.username, 'icon')}
        ${u.ret != null ? `<span class="text-right shrink-0"><span class="block font-mono font-semibold ${u.ret >= 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}">${signPct(Number(u.ret))}</span><span class="block text-[11px] fx-muted">1 year</span></span>` : ''}
        <button type="button" data-feed-follow="${escapeHtml(u.username)}" class="btn btn-main btn-sm">Follow</button></li>`).join('')}</ul></div>` : '';
  const mode = feedView.mode;
  feedMine();
  const items = [
    ...(mode === 'stocks' ? [] : feedView.posts.map(p => ({ at: p.created_at, post: p, html: postHtml(p, p) }))),
    ...(mode === 'people' ? [] : feedView.events.map(e => ({ at: e.at_, html: stockEventHtml(e) })))
  ].sort((a, b) => String(b.at).localeCompare(String(a.at)));
  const tabs = `<div class="fx-seg text-xs" role="group" aria-label="Show">${[['all', 'Everything'], ['people', 'People you follow'], ['stocks', `Your stocks${feedView.events.length ? ` (${feedView.events.length})` : ''}`]]
    .map(([k, l]) => `<button type="button" data-feed-mode="${k}" aria-pressed="${mode === k}">${l}</button>`).join('')}</div>`;
  const posts = items.length ? `<div>${foldBursts(items)}</div>` : '';
  const empty = !feedView.posts.length ? `<div class="blank-note">${blankHtml(following.count ? { pic: 'quiet', title: 'Quiet so far', text: 'Posts appear when the people you follow trade, or when a report of their holdings comes out.' }
    : { pic: 'friends', title: 'Find your people', text: 'Follow someone and their public trades show up here.', ...(sugg ? {} : { label: 'See the leaderboard', act: 'onclick="window.switchTab(\'leaderboard\')"' }) })}</div>` : '';
  el.innerHTML = `${tabs}${mine}${items.length ? '' : empty}${posts}${feedView.more ? `<div class="text-center"><button type="button" data-feed-act="more" class="fx-chip" ${feedView.status === 'more' ? 'disabled' : ''}>${feedView.status === 'more' ? 'Loading…' : 'Show older posts'}</button></div>` : ''}${sugg}${window.folioFriends.ready() ? `<div class="fx-card p-4 flex items-center gap-3 text-xs"><img src="${giftPic('friend-s')}" alt="" width="44" height="44" loading="lazy" /><p class="min-w-0 flex-1 fx-muted"><b class="block sec-title">Bring a friend${window.folioFriends.coins() ? `, get ${fmtCount(window.folioFriends.coins())} Coins` : ''}</b>${window.folioFriends.coins() ? 'They get the same once they add a first stock.' : 'You both get a tin-can phone for your Foos.'}</p><button type="button" data-friend-open class="fx-chip">Get my link</button></div>` : ''}`;
  hydrateCredVotes();
}
function bindFeed() {
  document.getElementById('btn-post-back').addEventListener('click', () => threadView.push && history.length > 1 ? history.back() : threadView.data?.post ? window.openMember(threadView.data.post.username, { tab: 'changes' }) : window.switchTab('feed'));
  document.getElementById('feed-body').addEventListener('click', (e) => {
    if (e.target.closest('[data-acct-action="signup"]')) return window.openAuthModal('signup');
    const st = e.target.closest('[data-feed-stock]')?.dataset.feedStock;
    if (st) return window.openStock(st);
    const open = e.target.closest('[data-follow-open]')?.dataset.followOpen;
    if (open) return window.openMember(open);
    const fol = e.target.closest('[data-feed-follow]')?.dataset.feedFollow;
    if (fol) return followMember(fol, true).then(() => { feedView.suggestions = (feedView.suggestions || []).filter(u => u.username !== fol); loadFeed().catch(() => {}); });
    const fold = e.target.closest('[data-feed-unfold]')?.dataset.feedUnfold;
    if (fold) { feedView.open.add(Number(fold)); return renderFeed(); }
    const mode = e.target.closest('[data-feed-mode]')?.dataset.feedMode;
    if (mode) { feedView.mode = mode; return renderFeed(); }
    const act = e.target.closest('[data-feed-act]')?.dataset.feedAct;
    if (act === 'more') return loadFeed(true);
    if (act === 'share') return window.switchTab('top-holdings'), window.openShareModal();
  });
}

window.openMember = async function openMember(raw, opts = {}) {
  const { push = true } = opts;
  const name = String(raw || '').trim().toLowerCase().replace(/^@/, '').slice(0, 20);
  const range = memberView.range || '1Y';
  const asVisitor = Boolean(opts.asVisitor);
  const tab = opts.tab || (memberView.name === name ? memberView.tab : null) || 'holdings', jump = opts.tab === 'changes' ? 'member-trades' : ''; // a link to someone's trades lands on them
  memberView = { name, data: null, status: 'loading', range, asVisitor, tab };
  window.switchTab('member', { push });
  let next = { name, data: null, status: 'missing', range, asVisitor };
  try {
    if (!supabaseClient) throw new Error('offline');
    const [prof, show, rank, fol, act, bdg, rec, fil, trd, crd, mon, soc] = await Promise.all([
      supabaseClient.rpc('public_profile', { name }),
      supabaseClient.rpc('public_showcase', { name }).then(r => r, () => ({ data: null })), // optional until its migration runs
      supabaseClient.rpc('public_arena_badge', { name }).then(r => r, () => ({ data: null })),
      supabaseClient.rpc('member_follow_info', { name }).then(r => r, () => ({ data: null })),
      supabaseClient.rpc('member_activity', { name, lim: 20 }).then(r => r, () => ({ data: null })),
      supabaseClient.rpc('public_badges', { name }).then(r => r, () => ({ data: null })),
      supabaseClient.rpc('public_record', { name }).then(r => r, () => ({ data: null })),
      supabaseClient.rpc('public_filings', { name }).then(r => r, () => ({ data: null })), // optional until its migration runs
      supabaseClient.rpc('public_trades', { name }).then(r => r, () => ({ data: null })),
      supabaseClient.rpc('member_cred', { name }).then(r => r, () => ({ data: null })), // optional until its migration runs
      supabaseClient.rpc('public_monthly_reports', { name }).then(r => r, () => ({ data: null })),
      supabaseClient.rpc('public_links', { name }).then(r => r, () => ({ data: null })) // optional until its migration runs
    ]);
    const activity = act?.data && typeof act.data === 'object' && !Array.isArray(act.data) ? act.data : null;
    if (activity?.v >= 2) postState.v2 = true;
    const follow = fol?.data && typeof fol.data === 'object' && !Array.isArray(fol.data) ? fol.data : null;
    const badge = rank?.data && typeof rank.data === 'object' && !Array.isArray(rank.data) ? rank.data : null;
    const { data, error } = prof;
    if (error && error.code !== 'PGRST202') throw error;
    const sc = show?.data && typeof show.data === 'object' && !Array.isArray(show.data) ? show.data : null;
    const badges = bdg?.data && typeof bdg.data === 'object' && !Array.isArray(bdg.data) ? bdg.data : null;
    const record = rec?.data && typeof rec.data === 'object' && !Array.isArray(rec.data) ? rec.data : null;
    const filings = Array.isArray(fil?.data) ? fil.data.filter(f => f && /^\d{4}-\d{2}-\d{2}$/.test(f.period) && Array.isArray(f.snapshot?.holdings)) : [];
    if (data?.[0]) next = { name, data: data[0], status: 'ready', links: soc?.data, range, showcase: sc, badge, follow, activity, badges, record, asVisitor, filings, tab, jump, filing: null, trades: trd?.data && Array.isArray(trd.data.trades) ? trd.data : null, tradeFilter: 'all', tradeAll: false, cred: crd?.data && typeof crd.data === 'object' && !Array.isArray(crd.data) ? crd.data : null, monthly: Array.isArray(mon?.data) ? mon.data.filter(m => m && /^\d{4}-\d{2}-\d{2}$/.test(m.period)) : [] };
  } catch { next = { name, data: null, status: 'error', range, asVisitor }; }
  if (memberView.name !== name) return; // they moved on to another profile
  memberView = next;
  updateAll();
  loadPostMoves();
};

function renderMember() {
  const el = document.getElementById('member-body');
  const { name, data, status } = memberView;
  if (status === 'stale') { window.openMember(name, { push: false, asVisitor: memberView.asVisitor }); return; }
  if (status === 'loading') { el.innerHTML = `<div class="fx-card overflow-hidden"><div class="fx-skel av-stand !rounded-none"></div><div class="px-5 sm:px-7 pb-6"><div class="mt-5 max-w-md">${skeletonHtml('lines', 3)}</div></div></div>`; return; }
  const own = Boolean(status === 'ready' && accountPlan.username && accountPlan.username === data.username);
  // Your own profile can be previewed exactly as a visitor sees it (signed out, so private means hidden).
  const asVisitor = own && memberView.asVisitor;
  const previewBar = own ? `<div class="fx-card fx-first px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs ${asVisitor ? 'ring-1 ring-slate-300 dark:ring-slate-600 bg-sky-500/5' : ''}">
      <span class="${asVisitor ? 'text-slate-900 dark:text-white font-medium' : 'fx-muted'}">${asVisitor ? (accountPlan.isPublic ? 'Previewing your profile as a visitor. This is exactly what other people see.' : 'Previewing as a visitor. Your profile is private, so visitors only see this message.') : 'This is your profile. Only you see the edit buttons.'}</span>
      <div class="fx-seg" role="group" aria-label="View profile as"><button type="button" data-member-as="me" aria-pressed="${!asVisitor}">You</button><button type="button" data-member-as="visitor" aria-pressed="${Boolean(asVisitor)}">Visitor</button></div>
    </div>` : '';
  const joinCard = (!accountPlan.user || asVisitor) ? `<div class="fx-card p-6 flex flex-wrap items-center justify-between gap-4">
    <div><div class="text-sm font-semibold text-slate-900 dark:text-white">Track your own portfolio on Folio</div><p class="text-xs fx-muted mt-1">Performance, dividends, taxes and risk in one place. Free, no card needed.</p></div>
    <button type="button" data-member-join class="btn btn-main btn-md">Create a free account</button></div>` : '';
  if (status !== 'ready' || (asVisitor && !accountPlan.isPublic)) {
    document.title = 'Profile · Folio';
    el.innerHTML = `${previewBar}<div class="fx-card p-8 text-center space-y-3">
      <div class="font-mono text-sm text-slate-700 dark:text-slate-200">@${escapeHtml(name)}</div>
      <p class="text-sm fx-muted">${status === 'error' ? "Couldn't load this profile. Check your connection and try again." : "This profile is private or doesn't exist."}</p>
      ${asVisitor ? '<button type="button" data-page="profile" class="btn btn-main">Make my profile public</button>' : '<button type="button" data-page="top-holdings" class="fx-chip">Go to my portfolio</button>'}</div>${asVisitor ? joinCard : ''}`;
    return;
  }
  const joined = new Date(data.joined);
  const sc = memberView.showcase;
  const fol = memberView.follow, cr = memberView.cred;
  document.title = `${data.display_name || `@${data.username}`} · Folio`;
  // One quiet line under the name: followers, Cred and when they joined.
  const credStat = cr ? `<button type="button" data-page="cred-guide" class="fp-stat inline-flex items-center gap-1" ${pillNote('Cred', `Reputation from upvotes, followers, shared holdings and clean books. ${fmtCount(Math.max(0, Number(cr.month) || 0))} earned in the past 30 days.`)}>${credIcon('w-3.5 h-3.5 text-amber-500')}<strong>${fmtCount(Number(cr.cred) || 0)}</strong> Cred</button>` : '';
  const since = Number.isNaN(joined.getTime()) ? '' : `<span class="fx-muted text-xs">Joined ${escapeHtml(joined.toLocaleDateString('en-US', { month: 'short', year: 'numeric' }))}</span>`;
  // A delay: what visitors see is older than the owner's portfolio.
  const delayDays = Number(sc?.delay_days) || 0;
  const asOf = sc?.updated_at ? new Date(sc.updated_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : '';
  const ownNext = own && !asVisitor && showcase.delayInfo?.next_at ? ` Your next update goes public around ${escapeHtml(whenText(showcase.delayInfo.next_at))}.` : '';
  const quarterly = delayDays === 90 && /^\d{4}-\d{2}-\d{2}$/.test(sc?.asOf || '');
  const qNext = quarterly && own && !asVisitor ? (() => { const n = showcaseNextReport(); return ` ${quarterLabel(n.end)} goes public on ${escapeHtml(fmtShortDate(`${n.at}T12:00:00`))}.`; })() : '';
  const delayLine = quarterly
    ? `<p class="inline-flex flex-wrap items-center gap-2 text-xs fx-muted"><span class="px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-semibold" ${pillNote('Reported quarterly', 'Like a hedge fund: holdings as of each quarter end go public 45 days later.')}>Reported quarterly · ${escapeHtml(quarterLabel(sc.asOf))}</span><span class="${own && !asVisitor ? '' : 'hidden sm:inline'}">Holdings as of ${escapeHtml(fmtShortDate(`${sc.asOf}T12:00:00`))}, shared 45 days after the quarter ends.${qNext}</span></p>`
    : delayDays ? `<p class="inline-flex flex-wrap items-center gap-2 text-xs fx-muted"><span class="px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-semibold" ${pillNote('Delayed updates', 'This member shares their portfolio with a delay, so what you see is older than what they hold today.')}>Updates delayed ${DELAY_WORDS[delayDays] || `${delayDays} days`}</span><span class="${own && !asVisitor ? '' : 'hidden sm:inline'}">Showing the portfolio as of ${escapeHtml(asOf)}.${ownNext}</span></p>` : '';
  const btn = 'px-3 py-1.5 rounded-lg text-xs font-semibold border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-slate-400 dark:hover:border-slate-500 hover:text-slate-900 dark:hover:text-white bg-white/80 dark:bg-slate-900/60';
  const actions = own && !asVisitor
    ? `<button type="button" data-page="profile" data-ptab="profile" class="${btn}">Edit profile</button><button type="button" data-page="avatar" class="${btn}">Edit avatar</button><button type="button" data-member-share class="${btn}">${sc ? 'Change what’s shown' : 'Show my performance'}</button>`
    : `${fol ? (fol.i_follow
        ? `<button type="button" data-member-follow="off" class="${btn}" aria-pressed="true">Following</button>${fol.posting ? `<button type="button" data-member-notify="${fol.notify ? 'off' : 'on'}" class="${btn} ${fol.notify ? '!border-slate-900 dark:!border-white !text-slate-900 dark:!text-white' : ''}" aria-pressed="${Boolean(fol.notify)}" title="${isPro() ? (fol.notify ? 'Alerts are on: you hear about each post' : 'Get an alert in Alerts and on your phone when they post') : 'Alerts for people you follow are part of Pro'}">${fol.notify ? 'Alerts on' : 'Get alerts'}${isPro() ? '' : ' · Pro'}</button>` : ''}`
        : '<button type="button" data-member-follow="on" class="btn btn-main" aria-pressed="false">Follow</button>') : ''}<button type="button" data-member-copy class="${btn}">Share profile</button>`;
  const rep = sc ? memberReport(sc, memberView.filings || []) : null;
  if (sc) memberTabsHtml(sc, rep); // settles which tab is open before the body is built
  const ownerView = own && !asVisitor;
  const perfOn = sc && sc.show?.performance !== false && sc.returns;
  const who = data.display_name || `@${data.username}`, record = tradeRecordHtml(memberView.record, ownerView, sc?.checked);
  const body = !sc ? arenaBadgeHtml(sc, memberView.badge, data, ownerView) + memberActivityHtml(data, ownerView)
    : memberView.tab === 'holdings' ? (rep.rows.length ? memberTopHoldingsHtml(sc, rep, memberView.filings || []) : '') + memberChangesHtml(rep, data, ownerView)
    : memberView.tab === 'style' ? memberStrengthsHtml(sc, data, ownerView) + (perfOn ? window.folioArena?.memberCard(sc, who, memberView.traitsVs || 'spy') || '' : '') + memberStructureHtml(rep)
    : perfOn ? memberShowcaseHtml(sc, memberView.range, data, { holdings: false }) + memberReturnsHtml(sc) + arenaBadgeHtml(sc, memberView.badge, data, ownerView) + (record ? `<div class="fx-card px-5 pt-4 pb-5"><h2 class="sec-title">Track record</h2>${record}</div>` : '')
    : memberActivityHtml(data, ownerView);
  const ownerNote = own ? memberOwnerNote(sc, rep) : '';
  el.innerHTML = `${previewBar}<div class="fx-card fx-first !pt-0">
    <div class="av-stand"><button type="button" class="av-banner" data-av-tint="${escapeHtml(data.username)}" data-avatar-3d="${escapeHtml(data.username)}" data-title="${escapeHtml(who)}" aria-label="See ${escapeHtml(who)}’s Foo in 3D">${window.folioAvatars.banner(data.username)}<span class="av-3d" aria-hidden="true">View in 3D</span></button><button type="button" class="av-play hidden" data-av-play></button></div>
    <div class="px-5 sm:px-7 pt-4 pb-5">
      <div class="flex flex-wrap items-start justify-between gap-x-4 gap-y-3">
        <div class="min-w-0"><div class="flex flex-wrap items-center gap-2"><h1 class="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">${escapeHtml(who)}</h1>${cr?.tier ? `<button type="button" data-page="cred-guide" class="hover:opacity-80" aria-label="${escapeHtml(CRED_TIERS[cr.tier]?.name || 'Cred')} tier: how Cred works">${credTierChip(cr.tier)}</button>` : ''}${data.is_pro ? '<span class="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-slate-900/[.06] dark:bg-white/10 text-slate-700 dark:text-slate-200" data-pill="pro">Pro</span>' : ''}</div>
          <div class="font-mono text-sm fx-muted mt-0.5">@${escapeHtml(data.username)}</div></div>
        <div class="flex flex-wrap gap-2">${actions}</div>
      </div>
      ${data.bio ? `<p class="mt-2.5 text-sm text-slate-700 dark:text-slate-300 max-w-xl whitespace-pre-line leading-relaxed break-words">${richBio(data.bio)}</p>` : ownerView ? '<p class="mt-3 text-sm fx-muted">No bio yet. <button type="button" data-page="profile" data-ptab="profile" class="text-slate-900 dark:text-white underline decoration-slate-300 dark:decoration-slate-600 underline-offset-4 hover:decoration-current font-semibold">Add one</button> so people know how you invest.</p>' : ''}
      ${socialRow(memberView.links) || (ownerView && accountPlan.links ? '<button type="button" data-page="profile" data-ptab="profile" class="fx-link mt-2.5">Add your social links</button>' : '')}
      <div class="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1">${fol ? followPop.stats(data.username, fol.followers, fol.following) : ''}${credStat}${since}</div>
      ${memberView.badges ? badgeRowHtml(memberView.badges, { own: ownerView, size: 34 }) : ''}
      ${sc ? memberHeadlineHtml(sc, rep) : ''}
      <div class="mt-3 flex flex-wrap items-center gap-2">${trustTag(data.username, 'full')}${delayLine}</div>
      ${sc && perfOn ? '' : record}
      ${ownerView && !accountPlan.isPublic ? '<p class="mt-4 text-xs text-amber-700 dark:text-amber-300">Your profile is private, so only you can see this page. Switch it to Public in Profile to share it.</p>' : ''}
    </div>
  </div>
  ${ownerNote}
  ${sc ? memberTabsHtml(sc, rep) : ''}
  ${body}
  ${!sc || memberView.tab === 'holdings' ? memberMonthlyHtml(memberView.monthly, ownerView) : ''}
  ${joinCard}`;
  if (sc && memberView.tab === 'performance') drawMemberChart();
  if (sc && memberView.tab === 'holdings') drawMemberMap(rep);
  if (memberView.jump) { const to = document.getElementById(memberView.jump); memberView.jump = ''; setTimeout(() => to?.scrollIntoView({ block: 'start' }), 60); }
  hydrateCredVotes();
  const rEl = document.getElementById('member-radar');
  if (rEl) window.folioArena?.badge(rEl, sc?.radar);
  const tEl = document.getElementById('member-traits-radar');
  if (tEl) window.folioArena?.drawMember(tEl, sc, memberView.traitsVs || 'spy');
}

// "Rated in the Arena": stars against other members who share performance, how they compare with Congress
// and hedge funds, and their six traits. Only for members who share performance.
function arenaBadgeHtml(sc, b, prof, ownerView) {
  const show = sc?.show?.performance !== false;
  // Only over a period their record covers from the start, like everyone it's compared with.
  const span = showcaseSpan(sc?.series), per = ['1Y', 'YTD'].find(k => b?.[k] && (!span || coversPeriod(span.from, k, span.to))) || null;
  const x = per ? b[per] : null;
  // The traits card near the top of the page draws the trait chart now, so the badge doesn't repeat it.
  const levels = null;
  if (!sc || !show || (!x && !levels)) {
    const early = show && span && b;   // already shared, just too new to rate
    return ownerView && sc ? `<div class="fx-card p-5 text-xs flex flex-wrap items-center justify-between gap-3"><div><div class="text-sm font-semibold text-slate-900 dark:text-white">${early ? 'Your Arena badge is on its way' : 'Get an Arena badge'}</div><p class="fx-muted mt-0.5">${early ? 'It shows up once your trades cover a whole year, or all of this year, so everyone is compared over the same dates.' : 'Share your performance on your profile to show how you rank against members of Congress and hedge funds.'}</p></div>${early ? '' : '<button type="button" data-member-share class="btn btn-main">Show my performance</button>'}</div>` : '';
  }
  const A = window.folioArena;
  const who = escapeHtml(prof.display_name || `@${prof.username}`);
  const words = per === '1Y' ? 'over the past year' : 'this year';
  const pctOf = (g) => g && g.n > 0 ? Math.round(g.beat / g.n * 100) : null;
  const ranked = x?.members?.n >= MEMBERS_TO_RANK, mem = ranked ? pctOf(x.members) : null;
  const stars = mem != null ? A?.starsFor(mem) : null;
  const line = (label, g) => {
    const p = pctOf(g);
    if (p == null) return '';
    return `<li class="flex items-center gap-3"><span class="w-36 shrink-0 text-slate-600 dark:text-slate-300">${label}</span><span class="flex-1 h-1.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden"><span class="block h-full rounded-full ${p >= 50 ? 'bg-emerald-600 dark:bg-emerald-400' : 'bg-amber-500'}" style="width:${Math.max(3, p)}%"></span></span><span class="w-24 text-right font-semibold text-slate-900 dark:text-white">Beats ${p}%</span></li>`;
  };
  const ranks = x ? [ranked ? line(`Folio members (${fmtCount(x.members.n)})`, x.members) : '', line(`Congress (${fmtCount(x.congress?.n || 0)})`, x.congress), line(`Hedge funds (${fmtCount(x.funds?.n || 0)})`, x.funds)].filter(Boolean).join('') : '';
  const top = mem == null ? '' : mem >= 90 ? 'Top 10%' : mem >= 75 ? 'Top quartile' : mem >= 50 ? 'Top half' : '';
  const info = levels ? A?.badge(document.createElement('div'), levels) : null;
  const cta = !accountPlan.user ? '<button type="button" data-member-join class="fx-chip">Join to compare yourself</button>' : '<button type="button" data-page="arena" class="fx-chip">Open the Arena</button>';
  return `<div class="fx-card p-5 sm:p-6 text-xs">
    <div class="flex flex-wrap items-start justify-between gap-3">
      <div><h2 class="sec-title">Rated in the Arena</h2>
        <p class="fx-muted mt-0.5">${x ? `How ${who}'s return ${words} (${signPct(Number(x.ret))}) ranks. Estimates for Congress and hedge funds come from public filings.` : `${who}'s portfolio traits, scored out of 5.`}</p></div>
      ${ownerView ? '' : cta}
    </div>
    <div class="mt-4 grid sm:grid-cols-[minmax(0,15rem)_1fr] gap-6 items-center">
      ${levels ? `<div class="flex flex-col items-center"><div id="member-radar" class="w-full flex justify-center" role="img" aria-label="${who}'s six portfolio traits, each out of 5"></div>${info?.archetype ? `<div class="mt-1 text-center"><span class="font-semibold text-slate-900 dark:text-white">${escapeHtml(info.archetype)}</span>${info.archetype === 'All-rounder' ? ' · well balanced' : ` · strongest at ${escapeHtml(info.strongest.toLowerCase())}`}</div>` : ''}</div>` : ''}
      <div class="space-y-4 ${levels ? '' : 'sm:col-span-2'}">
        ${stars ? `<div class="flex flex-wrap items-center gap-3">${A.starHtml(stars, 'text-2xl')}<div><div class="text-sm font-semibold text-slate-900 dark:text-white">${top || `Beats ${mem}% of members`}</div><div class="fx-muted">Among ${fmtCount(x.members.n)} Folio member${x.members.n === 1 ? '' : 's'} who share performance, ${words}</div></div></div>` : ''}
        ${ranks ? `<ul class="space-y-2">${ranks}</ul>` : ''}
        ${info ? `<ul class="grid grid-cols-2 sm:grid-cols-3 gap-x-4 gap-y-1.5">${info.list.map(t => `<li><div class="flex items-center justify-between"><span class="text-slate-600 dark:text-slate-300">${escapeHtml(t.label)}</span><span class="font-mono fx-muted">${t.level ?? '—'}/5</span></div><div class="mt-0.5 flex gap-0.5">${Array.from({ length: 5 }, (_, i) => `<span class="h-1 flex-1 rounded-full ${t.level && i < t.level ? 'bg-slate-700 dark:bg-slate-300' : 'bg-slate-200 dark:bg-slate-700'}"></span>`).join('')}</div></li>`).join('')}</ul>` : ''}
      </div>
    </div>
  </div>`;
}

// The member's shared portfolio: returns by range, the chart, holdings by weight.
function memberShowcaseHtml(sc, range, prof, { holdings: withHoldings = true } = {}) {
  const show = sc.show || {};
  const ranges = showcaseRanges(sc);
  const key = ranges.some(([k]) => k === range) ? range : ranges.some(([k]) => k === '1Y') ? '1Y' : ranges[ranges.length - 1]?.[0];
  if (key && key !== range) memberView.range = key;
  const ret = key ? sc.returns[key] : null;
  const tone = (v) => v >= 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400';
  const kpi = (label, value, cls = 'text-slate-900 dark:text-white') => `<div class="rounded-xl bg-slate-50 dark:bg-folio-darkSurface/70 border border-slate-100 dark:border-slate-800 px-4 py-3"><div class="text-[11px] fx-muted">${escapeHtml(label)}</div><div class="text-lg font-bold font-mono tracking-tight mt-0.5 ${cls}">${escapeHtml(value)}</div></div>`;
  const kpis = [];
  if (ret) {
    kpis.push(kpi(`Return · ${SHOW_RANGE_WORDS[key]}`, signPct(ret.p), tone(ret.p)));
    if (ret.b != null && sc.bench) kpis.push(kpi(sc.bench, signPct(ret.b), tone(ret.b)));
  } else if (Number.isFinite(sc.total)) kpis.push(kpi('Total return', signPct(sc.total), tone(sc.total)));
  if (Number.isFinite(sc.value)) kpis.push(kpi('Value', fmtUSD(sc.value)));
  else if (typeof sc.size === 'string' && sc.size) kpis.push(kpi('Portfolio size', sc.size));
  kpis.push(kpi('Positions', fmtCount(sc.positions || 0)));
  const hold = withHoldings && Array.isArray(sc.holdings) ? sc.holdings.slice(0, memberView.tab === 'overview' && sc.holdings.length > 10 ? 10 : 50) : [];
  const maxW = Math.max(1, ...hold.map(h => Number(h.w) || 0));
  const updated = sc.updated_at || sc.asOf;
  return `<div class="fx-card p-5 sm:p-6 space-y-5">
    <div class="flex flex-wrap items-start justify-between gap-3">
      <div><h2 class="sec-title">${escapeHtml(sc.portfolio || 'Portfolio')}</h2>
        <p class="text-xs fx-muted mt-0.5">Shared by ${escapeHtml(prof.display_name || `@${prof.username}`)}${updated ? ` · updated ${escapeHtml(fmtShortDate(updated))}` : ''}${show.values ? '' : ' · percentages only'}</p></div>
      ${ranges.length ? `<div class="fx-seg" role="group" aria-label="Time range">${ranges.map(([k, label]) => `<button type="button" data-member-range="${k}" aria-pressed="${k === key}">${label}</button>`).join('')}</div>` : ''}
    </div>
    <div class="grid grid-cols-2 sm:grid-cols-${Math.min(4, kpis.length)} gap-3">${kpis.join('')}</div>
    ${ranges.length ? `<div><div id="member-chart" class="h-64 relative"></div>${sc.bench ? `<div class="flex items-center gap-4 text-[11px] fx-muted mt-2"><span class="inline-flex items-center gap-1.5"><span class="w-3 h-0.5 rounded bg-emerald-600 dark:bg-emerald-400"></span>Portfolio</span><span class="inline-flex items-center gap-1.5"><span class="w-3 border-t border-dashed border-slate-400"></span>${escapeHtml(sc.bench)}</span></div>` : ''}</div>` : ''}
    ${hold.length ? `<div><h3 class="sec-title mb-2">${show.holdings === 'all' ? 'Holdings' : 'Top holdings'} <span class="fx-muted font-normal">by weight</span></h3>
      <ul class="space-y-1.5">${hold.map(h => `<li class="grid grid-cols-[4.5rem_1fr_3.5rem_4rem] items-center gap-3 text-xs">
        <button type="button" data-member-sym="${escapeHtml(h.t)}" class="text-left font-ticker font-semibold text-slate-800 dark:text-slate-100 hover:text-slate-900 dark:hover:text-white truncate">${escapeHtml(h.t)}</button>
        <span class="h-1.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden"><span class="block h-full rounded-full bg-slate-700 dark:bg-slate-300" style="width:${Math.max(2, (Number(h.w) || 0) / maxW * 100).toFixed(1)}%"></span></span>
        <span class="text-right font-mono text-slate-700 dark:text-slate-300">${escapeHtml(String(h.w))}%</span>
        <span class="text-right font-mono ${tone(Number(h.r) || 0)}" title="Return on cost">${Number.isFinite(Number(h.r)) ? escapeHtml(signPct(Number(h.r))) : ''}</span></li>`).join('')}</ul></div>` : ''}
  </div>`;
}
