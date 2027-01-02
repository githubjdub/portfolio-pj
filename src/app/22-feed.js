// ---- Home: the portfolio on top, then one feed of news and trades in the member's own stocks and posts from the people they follow ----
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
  drawFeed();
}
// Shares of the portfolio here are of everything they own, whichever account the page is on. With more than one account, the words say so.
const ofMine = () => state.accounts.length > 1 ? 'of your accounts' : 'of your portfolio';
// Posts from the server carry the side in k ('buy' or 'sell').
const itemSold = (i) => (i.s || i.k) === 'sell';
function itemNote(i) {
  const t = String(i.t || '').toUpperCase(), m = feedMoves.moves.get(moveKey(i)), mine = state.activeTab === 'member' && memberView.name === accountPlan.username && !memberView.asVisitor, own = mine ? null : feedMoves.owned.get(t), notes = [];
  if (m != null) notes.push(Math.abs(m) < 0.05 ? 'No change in price since' : `<span class="${m > 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'} font-semibold">${m > 0 ? 'Up' : 'Down'} ${pctTxt(Math.abs(m))}</span> since ${mine ? 'you' : 'they'} ${itemSold(i) ? 'sold' : 'bought'}`);
  if (own != null) notes.push(`You own it too${own >= 0.1 ? `, ${pctTxt(own)} ${ofMine()}` : ''}`);
  else if (!mine && feedMoves.watched.has(t)) notes.push('On your watchlist');
  return notes.length ? `<span class="block text-xs fx-muted">${notes.join(' · ')}</span>` : '';
}
// One line per change in a post. Tickers open the stock page.
function postItemHtml(i, dated = true, by = null) {
  const tk = i.t ? `<button type="button" data-feed-stock="${escapeHtml(i.t)}" class="font-ticker font-semibold text-slate-900 dark:text-white hover:text-slate-900 dark:hover:text-white">${escapeHtml(i.t)}</button>` : '';
  const dot = (c) => `<span class="w-1.5 h-1.5 rounded-full shrink-0 mt-1.5 ${c}" aria-hidden="true"></span>`;
  const line = (c, html) => `<li class="flex items-start gap-2">${dot(c)}<span>${html}</span></li>`;
  const up = 'bg-emerald-500', down = 'bg-rose-500', neutral = 'bg-slate-400', star = 'bg-amber-400';
  switch (i.k) {
    case 'report': return reportItemHtml(i, by);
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
// by: whose it is, in the feed. Then the headline is the row's own, and each stock has your share under theirs.
function reportItemHtml(i, by = null) {
  const tk = (t) => `<button type="button" data-feed-stock="${escapeHtml(t)}" class="font-ticker font-semibold text-slate-900 dark:text-white hover:underline">${escapeHtml(t)}</button>`;
  const top = Array.isArray(i.top) ? i.top : [], max = Math.max(1, ...top.map(h => Number(h.w) || 0));
  const all = i.scope === 'all', names = (list) => list.map(tk).join(', ');
  const yours = by && window.folioCompare.beside(by), most = Math.max(max, ...(yours ? top.map(h => yours.get(String(h.t).toUpperCase()) || 0) : [0]));
  const moves = [i.new?.length ? `<span><span class="fx-muted">${all ? 'New' : 'Joined the top 5'}:</span> ${names(i.new)}</span>` : '', i.gone?.length ? `<span><span class="fx-muted">${all ? 'Gone' : 'Left the top 5'}:</span> ${names(i.gone)}</span>` : ''].filter(Boolean);
  return `<li class="list-none">${by ? '' : `<div class="text-sm font-semibold text-slate-900 dark:text-white">${escapeHtml(i.q ? quarterLabel(i.p) : reportMonth(i.p))} report</div>`}
    <div class="fx-muted text-xs mt-0.5${yours ? ' flex flex-wrap justify-between gap-x-4 max-w-[30rem]' : ''}"><span>${top.length < Number(i.n) ? `Top ${top.length} of ${fmtCount(i.n)} holdings` : `${fmtCount(top.length)} biggest holding${top.length === 1 ? '' : 's'}`}${by ? '' : ` on ${escapeHtml(fmtShortDate(`${i.p}T12:00:00`))}`}</span>${yours ? '<span class="cp-key"><span><i class="is-them"></i>Them</span><span><i class="is-you"></i>You</span></span>' : ''}</div>
    <ul class="mt-3 space-y-2">${top.map(h => { const w = Number(h.w) || 0, you = yours?.get(String(h.t).toUpperCase()) || 0; return yours ? `<li class="post-bar is-two">${tk(h.t)}${window.folioCompare.bars(w, you, most)}<span class="cp-nums"><b>${pctTxt(w)}</b><b>${you ? pctTxt(you) : '–'}</b></span></li>`
      : `<li class="post-bar">${tk(h.t)}<span><span style="width:${Math.max(2, w / max * 100).toFixed(1)}%"></span></span><span class="font-mono text-right">${pctTxt(h.w)}</span></li>`; }).join('')}</ul>
    ${moves.length ? `<div class="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-xs">${moves.join('')}</div>` : i.since ? '<div class="mt-3 text-xs fx-muted">Same stocks as the report before.</div>' : ''}</li>`;
}
// A post on someone's profile. under: it sits under a date heading, so it doesn't repeat the date.
function postHtml(p, { under = false } = {}) {
  const items = Array.isArray(p.items) ? p.items : [], name = p.username || memberView.data?.username;
  const { trades, bought, sold, changes } = postSums(items);
  const asOf = p.as_of && Math.abs(new Date(p.created_at) - new Date(p.as_of)) > 36e5 * 12
    ? ` · <span ${pillNote('Shared later', 'This member waits before their updates show.')}>as of ${escapeHtml(new Date(p.as_of).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }))}</span>` : '';
  const when = p.quiet || under ? '' : `<div><span class="fx-muted whitespace-nowrap">${escapeHtml(timeAgo(p.created_at))}${asOf}</span></div>`; // history: its own date is enough
  const title = items[0]?.recap ? 'Recent trades' : changes >= 3 ? (trades ? [bought ? `Bought ${bought}` : '', sold ? `${bought ? 'sold' : 'Sold'} ${sold}` : ''].filter(Boolean).join(', ') : `Made ${changes} changes`) : '';
  return `<article class="${under ? 'pf-post' : 'py-3'} text-xs space-y-1.5">${when}${title ? `<div class="text-sm font-semibold text-slate-900 dark:text-white">${title}</div>` : ''}
    ${postListHtml(items, !under)}
    ${postActionsHtml(name, p.id, p.hidden, items[0]?.q ? `f:${items[0].p}` : undefined)}</article>`;
}
function postSums(items) {
  const bought = items.filter(i => i.k === 'buy').length, sold = items.filter(i => i.k === 'sell').length, trades = bought + sold;
  return { trades, bought, sold, changes: trades || items.filter(i => ['new', 'sold', 'top_in', 'top_out', 'up', 'down'].includes(i.k)).length };
}
// The first four lines of a post, and the rest behind a button.
function postListHtml(items, dated = true, by = null) {
  const list = (some) => `<ul class="space-y-1.5 text-sm text-slate-700 dark:text-slate-200">${some.map(i => postItemHtml(i, dated, by)).join('')}</ul>`;
  return `${list(items.slice(0, 4))}${items.length > 4 ? `<details class="group"><summary class="cursor-pointer text-xs text-slate-900 dark:text-white font-semibold list-none">Show ${items.length - 4} more</summary><div class="mt-1.5">${list(items.slice(4))}</div></details>` : ''}`;
}

// ---- Rows, the same on Home, in the Inbox and on a post's own page: a picture, what happened and when, and why it's there ----
const NEW_DOT = '<i class="fd-new" role="img" aria-label="New"></i>';
const pics = {
  stock: (t) => `<button type="button" data-feed-stock="${escapeHtml(t)}" class="fd-pic fd-tick${t.length > 4 ? ' is-long' : ''}" aria-label="Open ${escapeHtml(t)}">${escapeHtml(t)}</button>`,
  icon: (k) => `<span class="fd-pic fd-tile">${lineIcon(k)}</span>`,
  gift: (name) => `<span class="fd-pic"><img src="${giftPic(name)}" alt="" width="44" height="44" loading="lazy" /></span>`,
  face: (username, name) => `<button type="button" data-follow-open="${escapeHtml(username)}" class="fd-pic fd-face" aria-label="${escapeHtml(name || `@${username}`)}">${avatarImg(username, 'w-full h-full')}</button>`
};
// title, more and acts are HTML; text and why are plain. why: [words, true when it's about something of yours].
// when: words in place of how long ago, or '' for none. clip: a long text shows its first lines, and the rest with a tap.
function rowHtml({ pic, title, at, when = null, text = '', html = '', why = null, more = '', id = '', side = '', fresh = false, clip = false, cls = '', tag = 'article', attrs = '' }) {
  const w = alertWhen(at), ago = when ?? timeAgo(at).replace(' ago', '');
  return `<${tag} class="fd${cls}" ${attrs}>${pic}<div class="fd-body"><div class="fd-top"><h2>${title}</h2><span class="fd-when">${fresh ? NEW_DOT : ''}${ago ? `<time datetime="${escapeHtml(at)}" title="${escapeHtml(w.full)}">${escapeHtml(ago)}</time>` : ''}</span></div>
    ${text || html ? `<p${clip ? ' class="fd-clip"' : ''}>${escapeHtml(text)}${html}</p>` : ''}${why || id ? `<div class="fd-foot">${why ? `<span class="fd-why${why[1] ? ' is-mine' : ''}">${escapeHtml(why[0])}</span>` : ''}${id ? `<button type="button" data-alert-act="remove-one" data-id="${escapeHtml(id)}" class="fd-x" title="Remove" aria-label="Remove">${lineIcon('x')}</button>` : ''}</div>` : ''}${more}</div>${side}</${tag}>`;
}
// Why a row is on Home. too: someone else traded it, so "You own it too".
function whyHtml(ticker, who, too = false) {
  const t = String(ticker || '').toUpperCase(), own = feedMoves.owned.get(t);
  return own != null ? [`You own it${too ? ' too' : ''}${own >= .1 ? `: ${pctTxt(own)} ${ofMine()}` : ''}`, true]
    : t && feedMoves.watched.has(t) ? ['On your watchlist', true] : who ? [`You follow ${who}`, false] : t && window.isExamplePortfolio() ? ['One of the largest US companies', false] : ['You get alerts for it', false];
}
// "NVDA: Colette Kress sold $3.7M" reads as a sentence here, because the picture already has the ticker.
function tradeSay(a) {
  const m = String(a.title).match(/^([A-Z][A-Z0-9.-]*): (.+?) (bought|sold|exchanged)(?: (\S.*))?$/);
  return m ? `${m[2]} ${m[3]} ${m[4] ? `${m[4]} of ` : ''}${m[1]}` : a.title;
}
// A trade by a company insider or a member of Congress, a hedge fund's report, or someone they follow.
function newsRowHtml(a) {
  const congress = a.source === 'congress' || /\b(?:Rep|Sen)\. /.test(a.title);
  const say = tradeSay(a), who = a.title.match(/(?:Rep\.|Sen\.) (.+?) (?:reported|bought|sold|exchanged)\b/)?.[1];
  const people = a.kind === 'people', icon = a.source === 'fund' ? 'fund' : congress ? 'dome' : a.source === 'member' ? 'person' : 'case';
  return rowHtml({ pic: a.ticker && !congress && !people ? pics.stock(a.ticker) : pics.icon(icon), at: a.at, text: keepDates(a.desc), id: a.id, fresh: feedView.fresh.has(a.id),
    title: `<button type="button" data-alert-open="${escapeHtml(a.id)}" data-tab="${escapeHtml(a.actionTab || '')}">${escapeHtml(say)}</button>`,
    why: a.ticker && (!people || feedMoves.owned.has(a.ticker)) ? whyHtml(a.ticker, '', congress) : a.source === 'fund' ? ['You follow this fund', false] : whyHtml('', who || 'them') });
}
// One trade of a member in words, posted at `at`.
function tradeText(i, at) {
  const sell = itemSold(i), chg = Number(i.chg);
  return `${sell ? i.all ? 'Sold all of it' : 'Sold part of it' : i.new ? 'Opened a new position' : 'Bought more'}${i.rng ? `, ${i.rng}` : !i.new && !i.all && chg ? `, so the position is ${pctTxt(Math.abs(chg))} ${chg > 0 ? 'bigger' : 'smaller'}` : ''}.${i.d && i.d < shiftDate(String(at).slice(0, 10), { days: -1 }) ? ` Traded ${fmtShortDate(`${i.d}T12:00:00`)}.` : ''}`;
}
// A member's post. One trade reads as a sentence; several, and reports, keep their list. page: on the post's own page.
function feedPostHtml(p, { fresh = false, page = false, plain = false } = {}) {
  const items = Array.isArray(p.items) ? p.items : [], i = items[0] || {}, shown = p.display_name || `@${p.username}`, { trades, bought, sold, changes } = postSums(items);
  const who = `<button type="button" data-follow-open="${escapeHtml(p.username)}">${escapeHtml(shown)}</button>`, tk = (t) => `<button type="button" data-feed-stock="${escapeHtml(t)}">${escapeHtml(t)}</button>`;
  let title = who, text = '', body = '', why = p.username === accountPlan.username ? null : [`You follow ${shown}`, false];
  if (items.length === 1 && trades) {
    const sell = itemSold(i), move = feedMoves.moves.get(moveKey(i));
    title = `${who} ${sell ? i.all ? 'sold' : 'sold some' : 'bought'} ${tk(i.t)}`;
    text = tradeText(i, p.created_at);
    body = move == null ? '' : Math.abs(move) < .05 ? ' No change in price since.' : ` <b class="${move > 0 ? 'fx-up' : 'fx-down'}">${move > 0 ? 'Up' : 'Down'} ${pctTxt(Math.abs(move))}</b> since they ${sell ? 'sold' : 'bought'}.`;
    if (why && (feedMoves.owned.has(String(i.t).toUpperCase()) || feedMoves.watched.has(String(i.t).toUpperCase()))) why = whyHtml(i.t, shown, true);
  } else if (i.k === 'report') ({ title, text } = reportWords(i, who, tk, p.created_at));
  else if (i.k === 'started') title = `${who} started sharing their trades`;
  else if (i.recap) title = `${who} shared their recent trades`;
  else if (trades) title = `${who} ${[bought ? `bought ${bought}` : '', sold ? `sold ${sold}` : ''].filter(Boolean).join(' and ')} ${trades === 1 ? 'stock' : 'stocks'}`;
  else if (changes > 1) title = `${who} made ${changes} changes`;
  const list = (items.length === 1 && trades) || i.k === 'started' ? '' : `<div class="fd-list">${postListHtml(items, true, i.k === 'report' ? p.username : null)}</div>`;
  const mine = i.k === 'report' ? window.folioCompare.inPost(p, '', i.p) : items.length === 1 && trades ? window.folioCompare.inPost(p, String(i.t)) : '';
  if (why?.[1] && mine.includes('cp-two')) why = ['You own it too', true];   // how much is in the bars below
  return rowHtml({ pic: pics.face(p.username, shown), at: p.created_at, title, text, html: body, fresh, why: page || plain ? null : why,
    more: `${list}${mine}${page ? `<div class="fd-foot">${trustTag(p.username, 'full')}</div>` : ''}${postActionsHtml(p.username, p.id, p.hidden, i.q ? `f:${i.p}` : undefined)}` });
}

// What a report's headline says: a new stock, else the holding whose share changed most, else the biggest one. A share changes with prices too, so it "grew".
function reportWords(i, who, tk, at) {
  const top = (Array.isArray(i.top) ? i.top : []).map(h => ({ t: h.t, w: Number(h.w), was: h.was == null ? NaN : Number(h.was) })), whose = `${who}’s portfolio`, day = nearDay;
  const moved = top.filter(h => Number.isFinite(h.was) && Math.abs(h.w - h.was) >= .5).sort((a, b) => Math.abs(b.w - b.was) - Math.abs(a.w - a.was))[0], fresh = i.new?.map(t => top.find(h => h.t === t)).find(Boolean);
  const title = fresh ? `${tk(fresh.t)} is new in ${i.scope === 'all' ? '' : 'the top of '}${whose}, at ${pctTxt(fresh.w)}` : moved ? `${tk(moved.t)} ${moved.w > moved.was ? 'grew' : 'shrank'} from ${pctTxt(moved.was)} to ${pctTxt(moved.w)} of ${whose}`
    : top[0] ? `${tk(top[0].t)} is the biggest part of ${whose}, at ${pctTxt(top[0].w)}` : `${who} shared a report`;
  return { title, text: `Holdings on ${day(i.p)}. Published ${day(String(at).slice(0, 10))}.${moved && !fresh ? ' Prices alone can change a holding’s weight.' : ''}` };
}

// limit: rows on screen. saved: Following shows only saved posts. open: runs of rows someone unfolded. fresh: alerts that were new when Home opened, so they keep their dot until they leave it.
const FEED_STEP = 20;
const feedView = { uid: null, status: 'idle', posts: [], more: false, limit: FEED_STEP, suggestions: null, saved: false, unavailable: false, open: new Set(), fresh: new Set(), timer: 0 };
// What's new here counts as read once it has been on the screen for a moment.
function feedSeen(ids) {
  ids.forEach(id => feedView.fresh.add(id));
  clearTimeout(feedView.timer);
  if (ids.length) feedView.timer = setTimeout(() => {
    if (state.activeTab !== 'home' || document.visibilityState !== 'visible') return;
    ids.forEach(id => markAlertRead(id));
    window.folioCI.markRead(ids); StorageEngine.save(); renderNotifBadge();
  }, 1200);
}
// A run of posts from one person at one moment, or of trades in one stock on one day: the first two show, the rest fold behind a button.
function foldRuns(rows) {
  const out = [];
  for (let i = 0; i < rows.length;) {
    const r = rows[i]; let j = i + 1;
    while (r.run && rows[j]?.run === r.run && Math.abs(feedAt(rows[j]) - feedAt(r)) < r.within) j++;
    const run = rows.slice(i, j), fold = run.length > 3 && !feedView.open.has(r.key);
    out.push(...(fold ? run.slice(0, 2) : run).map(x => x.html()));
    if (fold) out.push(`<div class="fd-fold"><button type="button" data-feed-unfold="${escapeHtml(r.key)}" class="fx-chip">Show ${run.length - 2} more trades ${r.words}</button></div>`);
    i = j;
  }
  return out.join('');
}
const feedAt = (r) => new Date(/^\d{4}-\d{2}-\d{2}$/.test(r.at) ? `${r.at}T12:00:00` : r.at).getTime() || 0;
async function loadFeed(more = false) {
  loadCommentPrefs().catch(() => {});
  const uid = accountPlan.user?.id || null;
  if (uid !== feedView.uid) { feedView.saved = false; feedView.suggestions = []; }
  if (!uid || !supabaseClient) return void Object.assign(feedView, { uid, status: 'ready', posts: [], more: false, suggestions: [] });
  if (feedView.uid !== uid) feedView.limit = FEED_STEP;
  if (!more) Object.assign(feedView, { uid, status: 'loading', posts: [], more: false });
  else feedView.status = 'more';
  const before = more ? feedView.posts[feedView.posts.length - 1]?.id : null;
  const [f, sug] = await Promise.all([
    supabaseClient.rpc('my_feed', { before_id: before, lim: 30 }).then(r => r, (error) => ({ error })),
    more ? { data: feedView.suggestions } : window.folioCompare.people().then(data => ({ data }), () => ({ data: null }))
  ]);
  if (feedView.uid !== uid) return;
  if (f.error) Object.assign(feedView, { status: 'error', unavailable: f.error.code === 'PGRST202', suggestions: sug.data || [] });
  else Object.assign(feedView, { status: 'ready', posts: [...(more ? feedView.posts : []), ...(f.data || [])], more: (f.data || []).length === 30, suggestions: sug.data || [] });
  drawFeed();
  loadFeedMoves().catch(() => {});
  window.folioCompare.loadSaved();
  window.folioCompare.load(feedView.posts.map(p => p.username)).then(got => { if (got) drawFeed(); });
}
const drawFeed = () => { if (state.activeTab === 'home') renderFeed(); };

// Everything on Home in one list, newest first: posts from people they follow, trades in their stocks, and hedge funds' reports.
function feedRows(only) {
  const CI = window.folioCI, alerts = computeNotifications(computePortfolio()).filter(a => !inInbox(a) && (!only || a.kind === 'people'));
  if (only && feedView.saved) return { rows: window.folioCompare.saved().map(p => ({ key: `p-${p.id}`, at: p.created_at, html: () => feedPostHtml(p) })), trades: false };
  // An alert about a post that's listed anyway only puts a dot on it.
  const listed = new Set(feedView.posts.map(p => Number(p.id))), dup = (a) => a.source === 'member' && listed.has(a.post);
  feedSeen(alerts.filter(a => !alertRead(a)).map(a => a.id));
  const fresh = new Set(alerts.filter(a => dup(a) && feedView.fresh.has(a.id)).map(a => a.post));
  const past = only ? [] : CI.history(new Set(alerts.map(a => a.id))).filter(a => !state.dismissedAlerts[a.id] && !pendingRemoval.has(a.id));
  const news = [...alerts.filter(a => !dup(a)), ...past].map(a => ({ key: a.id, at: a.at, alert: a, run: a.ticker && `t:${a.ticker}`, within: 864e5, words: `in ${escapeHtml(a.ticker || '')}`, html: () => newsRowHtml(a) }));
  const posts = feedView.posts.map(p => ({ key: `p-${p.id}`, at: p.created_at, post: p, run: `u:${p.username}`, within: 6e4, words: `from ${escapeHtml(p.display_name || `@${p.username}`)}`, html: () => feedPostHtml(p, { fresh: fresh.has(Number(p.id)) }) }));
  return { rows: [...posts, ...news, ...(only ? [] : window.folioNews.rows('mine'))].sort((a, b) => feedAt(b) - feedAt(a)), trades: news.some(r => r.run) };
}
const putFeed = (html) => { const el = document.getElementById('feed-body'); if (el.dataset.html !== html) keepFocus(() => { el.innerHTML = html; el.dataset.html = html; }); };
function renderFeed() {
  const News = window.folioNews; if (homeView === 'news' && News.on() === false) homeView = 'you';
  document.querySelectorAll('[data-home]').forEach(b => { b.setAttribute('aria-pressed', String(b.dataset.home === homeView)); if (b.dataset.home === 'news') { b.classList.toggle('hidden', !News.on() && homeView !== 'news'); b.textContent = window.folioCI.newsTickers().length ? 'My news' : 'Market news'; } });
  window.folioDiscovery?.show();
  if (homeView === 'news') return renderMarketNews();
  const uid = accountPlan.user?.id || null, CI = window.folioCI, only = homeView === 'following';
  if (feedView.uid !== uid || feedView.status === 'idle') { feedView.status = 'loading'; loadFeed().catch(() => {}); }
  feedMine();
  if (!only) News.load('mine');
  const { rows, trades } = feedRows(only), stocks = CI.newsTickers().length, people = feedView.status === 'loading' || (!only && News.first('mine'));
  // Nothing added and nobody followed yet: the card that asks what they own, a few headlines, and people to follow.
  const bare = !state.transactions.length && !stocks && !following.count && rows.every(r => r.general);
  document.getElementById('panel-home').classList.toggle('is-bare', bare); if (bare) return renderHeadlines();
  // Older posts, trades and announcements come in pages of their own. What's older than the end of one of those pages waits, so nothing turns up later above something already read.
  const ends = only && feedView.saved ? {} : { posts: feedView.more && feedView.posts.length ? feedAt({ at: feedView.posts.at(-1).created_at }) : 0, news: !only && CI.moreNews() ? feedAt({ at: CI.newsEnd() }) : 0, mine: only ? 0 : News.end('mine') }, end = Math.max(0, ...Object.values(ends));
  const ready = rows.filter(r => feedAt(r) >= end), shown = ready.slice(0, feedView.limit), more = ready.length > shown.length ? 'rows' : end ? Object.keys(ends).find(k => ends[k] === end) : '';
  const busy = feedView.status === 'more' || News.busy('mine') || (CI.newsLoading() && Boolean(rows.length));
  const share = only && uid && !showcase.noActivity && (!showcase.row?.enabled || !showcase.row?.post_activity) ? '<div class="fd-note"><span>Your own trades aren’t shared here yet.</span><button type="button" data-feed-act="share" class="fx-chip">Share my trades</button></div>' : '';
  const sorry = feedView.status !== 'error' ? '' : `<div class="fd-note" role="status"><span>${feedView.unavailable ? 'Posts from people you follow aren’t available yet. Check back soon.' : 'Posts from people you follow didn’t load.'}</span>${feedView.unavailable ? '' : '<button type="button" data-feed-act="retry" class="fx-chip">Try again</button>'}</div>`;
  const chips = only && window.folioCompare.saved().length ? `<div class="fd-chips"><div class="fx-seg" role="group" aria-label="Posts"><button type="button" data-feed-saved="no" aria-pressed="${!feedView.saved}">All posts</button><button type="button" data-feed-saved="yes" aria-pressed="${feedView.saved}">Saved</button></div></div>` : '';
  const blank = only ? !uid ? { pic: 'friends', title: 'Find your people', text: 'Follow investors on Folio and see what they buy and sell, in percentages, right here.', label: 'Create a free account', act: 'data-feed-act="join"' }
      : following.count ? { pic: 'quiet', title: 'Quiet so far', text: 'Posts appear when the people you follow trade, or when a report of their holdings comes out.' }
      : { pic: 'friends', title: 'Find your people', text: 'Follow someone and their public trades show up here.' }
    : !stocks ? { pic: 'quiet', title: 'Your news starts here', text: 'Add a stock you own, or follow someone, and what they do shows up here.' }
    : CI.newsFailed() ? { pic: 'quiet', title: 'Trades didn’t load', text: 'Folio couldn’t get the latest trades in these stocks. Check your connection and try again.', label: 'Try again', act: 'data-feed-act="retry-trades"' }
    : { pic: 'quiet', title: 'All quiet', text: 'Nothing new in your stocks lately. You’ll see it here when a company insider or a member of Congress trades one.', label: 'Set a price alert', act: 'data-page="watchlist"' };
  // Someone who follows only a few meets people in the feed on a phone. On a computer they're next to it.
  const meet = uid && following.count < MEET_UNTIL && shown.length > 4 && !(only && feedView.saved) ? peopleHtml() : '', cut = meet || window.isExamplePortfolio() ? 4 : shown.length, list = shown.length ? foldRuns(shown.slice(0, cut)) : '';
  // On the example, after a few real rows: whose stocks could be here.
  const yours = !only && shown.length && window.isExamplePortfolio() ? `<div class="fd-note"><span>These trades and news are real. Yours are about the stocks you own and the people you follow.</span><button type="button" data-feed-act="mine" class="fx-chip">Use my own stocks</button></div>` : '';
  const html = `${chips}${share}${sorry}${people || (!only && CI.newsLoading() && !rows.length) ? `${skeletonHtml('feed', 6)}` : shown.length ? list + (meet ? `<div class="fd-meet lg:hidden">${meet}</div>` : yours) + foldRuns(shown.slice(cut)) : sorry && only ? '' : `<div class="blank-note">${blankHtml(blank)}</div>`}
    ${more && !people ? moreButton(more, busy) : ''}
    ${trades && !more ? '<p class="fd-end">Trades come from official reports and stay here for 60 days. Insiders have 2 business days to report one, members of Congress up to 45 days.</p>' : ''}${people ? '' : proNoteHtml()}`;
  putFeed(html);
  drawHomeSide(Boolean(meet)); hydrateCredVotes();
}
// Beside the feed on a computer, inside it on a phone: people who invest like you first, then one who owns your stocks, then the best results.
// Each comes with the reason, and following one brings up the next.
const MEET_UNTIL = 5;
function peopleHtml() {
  const all = (feedView.suggestions || []).filter(u => !window.folioAsks.asked(u.username)), of = (k) => all.filter(u => (u.kind || 'best') === k), like = of('like'), owns = of('owns');
  const list = [...like.slice(0, 2), ...owns.slice(0, 1), ...like.slice(2), ...owns.slice(1), ...of('best')].slice(0, 3).map(u => ({ u, id: escapeHtml(u.username), name: escapeHtml(u.display_name || `@${u.username}`), w: window.folioCompare.whyMeet(u) }));
  if (!list.length) return '';
  const row = ({ u, id, name, w }) => `<li>${avatarImg(u.username, 'w-10 h-10')}
      <button type="button" data-follow-open="${id}"><b>${name}</b><small>${w.say ? escapeHtml(w.say) : `<span class="${u.ret >= 0 ? 'fx-up' : 'fx-down'}">${signPct(Number(u.ret))}</span> in a year`}</small></button>${trustTag(u.username, 'icon')}
      <button type="button" data-feed-follow="${id}" aria-label="Follow ${name}" class="btn">Follow</button></li>`;
  const why = ({ u, id, name, w }) => `<p><b>${name}</b> ${escapeHtml(w.why)}${(u.kind || 'best') === 'best' ? '' : ` <button type="button" data-compare="${id}" data-name="${escapeHtml(u.display_name || '')}" class="fx-link">Compare with mine</button>`}</p>`;
  return `<h2 class="sec-title">People to follow</h2><ul class="hs-list">${list.map(row).join('')}</ul><details class="hs-why"><summary>Why these people?</summary>${list.map(why).join('')}</details>`;
}
function drawHomeSide(met) {
  const el = document.getElementById('home-side'), F = window.folioFriends, coins = F.ready() ? F.coins() : 0, card = (html, cls = '') => html ? `<section class="hs-card${cls}">${html}</section>` : '';
  loadBackers(computePortfolio().selectedOpen.map(h => h.ticker));
  const html = card(homeView === 'news' && window.folioNews.figuresHtml() ? '' : window.folioNews.comingHtml()) + card(peopleHtml(), met ? ' max-lg:hidden' : '') + card(window.folioCI.suggestHtml())
    + card(F.ready() ? `<div class="hs-friend"><img src="${giftPic('friend-s')}" alt="" width="44" height="44" loading="lazy" /><div><h2 class="sec-title">Bring a friend${coins ? `, get ${fmtCount(coins)} Coins` : ''}</h2><p>${coins ? 'They get the same once they add a first stock.' : 'You both get a tin-can phone for your Foos.'}</p></div></div><button type="button" data-friend-open class="btn">Get my link</button>` : '');
  if (el.dataset.html !== html) keepFocus(() => { el.innerHTML = html; el.dataset.html = html; });
}

// ---- Home ----
// The portfolio in one glance. The number and the line are the ones on You, over the same period.
function drawStrip(pData) {
  const el = document.getElementById('home-strip'), r = window.folioReturn.now(); el.classList.toggle('hidden', !r); if (!r) return;
  const { pnl, base } = dayMove(pData), name = state.accountView === 'all' ? 'Your portfolio' : accountById(state.accountView).name, gap = r.s ? r.s.p - r.s.b : 0, pts = Math.abs(gap) < 10 ? Math.abs(gap).toFixed(1) : fmtCount(Math.round(Math.abs(gap)));
  const html = `<span class="hs-top"><span><small>${escapeHtml(name)}</small><b class="hs-num">${fmtUSD(pData.totalWithCash)}</b>${base > 0 ? `<b class="hs-day ${pnl >= 0 ? 'fx-up' : 'fx-down'}">${pnl > 0 ? '+' : ''}${fmtUSD(pnl)}<span class="max-lg:hidden"> (${fmtPct(pnl / base, true)})</span> today</b>` : `<span class="hs-day fx-muted">${todayText(pData)}</span>`}</span>${r.s ? sparkHtml(r.s) : r.wait ? '<i class="fx-skel hs-line"></i>' : ''}</span>
    ${r.s ? `<span class="hs-say lg:hidden">${pts === '0.0' ? `Level with the ${escapeHtml(r.bm)}` : `${pts} point${pts === '1' || pts === '1.0' ? '' : 's'} ${gap > 0 ? 'ahead of' : 'behind'} the ${escapeHtml(r.bm)}`} ${escapeHtml(r.since)}</span>
    <span class="hs-legend max-lg:hidden"><span><i class="key-you"></i>You <b class="${r.s.p >= 0 ? 'fx-up' : 'fx-down'}">${signPct(r.s.p, 2)}</b></span><span><i class="key-index"></i>${escapeHtml(r.bm)} <b>${signPct(r.s.b, 2)}</b></span><small>${escapeHtml(capital(r.since))}</small></span>` : r.wait ? `<span class="hs-say lg:hidden">${grayBar(14)}</span><span class="hs-legend max-lg:hidden">${grayBar(5)}${grayBar(6)}<small>${grayBar(5, .7)}</small></span>` : ''}`;
  if (el.dataset.html !== html) { el.innerHTML = html; el.dataset.html = html; }
}
function renderHome(pData) {
  drawStrip(pData); window.folioFirsts.home(); renderFit();
  window.folioCI.render('home'); renderFeed(); drawAlertNotes();
}
document.addEventListener('click', (e) => {
  const b = e.target.closest?.('[data-home]'), v = b?.dataset.home; if (!v || v === homeView) return;
  homeView = v; feedView.limit = FEED_STEP; updateAll();
  if (!b.closest('.pills')) { window.scrollTo({ top: 0 }); document.querySelector(`.pills [data-home="${v}"]`)?.focus({ preventScroll: true }); }   // "More market news", at the end of the page
  writeRoute('home', false); trackPageView(visitPath('home'));   // the people they follow count as a page of their own
});
function bindFeed() {
  // The rows are on Home, in the Inbox and on a post's own page.
  ['panel-home', 'panel-inbox', 'panel-post'].forEach(id => document.getElementById(id).addEventListener('click', (e) => {
    const st = e.target.closest('[data-feed-stock]')?.dataset.feedStock;
    if (st) return window.openStock(st);
    const open = e.target.closest('[data-follow-open]')?.dataset.followOpen;
    if (open) return window.openMember(open);
    const fol = e.target.closest('[data-feed-follow]')?.dataset.feedFollow;
    if (fol) return followMember(fol, true).then(() => { feedView.suggestions = (feedView.suggestions || []).filter(u => u.username !== fol); loadFeed().catch(() => {}); });
    const kept = e.target.closest('[data-feed-saved]')?.dataset.feedSaved; if (kept) { feedView.saved = kept === 'yes'; feedView.limit = FEED_STEP; return renderFeed(); }
    e.target.closest('.fd-clip')?.classList.add('is-open');
    const fold = e.target.closest('[data-feed-unfold]')?.dataset.feedUnfold;
    if (fold) { feedView.open.add(fold); return renderFeed(); }
    const b = e.target.closest('[data-feed-act]'), act = b?.dataset.feedAct;
    if (act === 'join') return window.openAuthModal('signup');
    if (act === 'retry') { feedView.status = 'idle'; return renderFeed(); }
    if (act === 'retry-trades') return window.folioCI.loadNews(false, true);
    if (act === 'mine') return leaveExample();
    if (act === 'retry-news') { if (window.folioCI.newsTickers().length) window.folioNews.retry('mine'); return window.folioNews.retry('all'); }
    if (act === 'share') return window.openShareModal();
    if (act !== 'more') return;
    feedView.limit += FEED_STEP;
    const of = b.dataset.of; if (of === 'posts') loadFeed(true).catch(() => {}); else if (of === 'news') window.folioCI.loadNews(true); else if (of !== 'rows') window.folioNews.load(of, true);
    renderFeed();
  }));
}

// The parts of someone's own page that only they see, and their posts. The rest of the page is the overview.
const MY_PAGES = ['posts', 'comments', 'saved', 'hidden', 'upvoted'];
window.openMember = async function openMember(raw, opts = {}) {
  const { push = true } = opts;
  const name = String(raw || '').trim().toLowerCase().replace(/^@/, '').slice(0, 20);
  const range = memberView.range || '1Y', quiet = Boolean(opts.quiet);   // quiet: the page stays up until the new one is here
  const asVisitor = Boolean(opts.asVisitor);
  const tab = opts.tab || (memberView.name === name ? memberView.tab : null) || 'holdings', jump = opts.tab === 'changes' ? 'member-trades' : ''; // a link to someone's trades lands on them
  const main = opts.main ?? (push || memberView.name !== name ? '' : memberView.main || '');
  // From one part of their own page to another, with the browser's back button.
  if (!push && opts.main != null && state.activeTab === 'member' && memberView.name === name && memberView.status === 'ready' && memberView.main !== main && !opts.tab) { memberView.main = main; return renderMember(); }
  if (!quiet) { memberView = { name, data: null, status: 'loading', range, asVisitor, tab, main }; window.switchTab('member', { push }); if (push) window.scrollTo({ top: 0 }); }
  let next = { name, data: null, status: 'missing', range, asVisitor, main };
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
    if (data?.[0]) next = { name, main, mine: {}, data: data[0], status: 'ready', links: soc?.data, range, showcase: sc, badge, follow, activity, badges, record, asVisitor, filings, tab, jump, filing: null, trades: trd?.data && Array.isArray(trd.data.trades) ? trd.data : null, tradeFilter: 'all', tradeAll: false, cred: crd?.data && typeof crd.data === 'object' && !Array.isArray(crd.data) ? crd.data : null, monthly: Array.isArray(mon?.data) ? mon.data.filter(m => m && /^\d{4}-\d{2}-\d{2}$/.test(m.period)) : [] };
  } catch { next = { name, data: null, status: 'error', range, asVisitor, main }; }
  if (memberView.name !== name || (quiet && next.status !== 'ready')) return; // they moved on to another profile
  memberView = { ...next, main: memberView.main, ...(quiet ? { tab: memberView.hasTabs ? memberView.tab : 'holdings', range: memberView.range } : {}) };
  if (next.status === 'ready' ? next.name !== accountPlan.username : next.status === 'missing') rememberMember(name, next.data);
  updateAll();
  loadPostMoves();
};

// What the page shows: the member's own copy or, in the preview, exactly the one a visitor gets.
const memberShown = () => (memberView.asVisitor && memberView.showcase?.visitor) || memberView.showcase;
// With room for it, the page has a card on the right and more space for what they own.
const memberWide = window.matchMedia?.('(min-width:1024px)');
memberWide?.addEventListener('change', () => { if (state.activeTab === 'member') renderMember(); });
function renderMember() {
  const el = document.getElementById('member-body'), wide = memberWide.matches;
  el.classList.toggle('is-wide', wide && memberView.status === 'ready');
  const { name, data, status } = memberView;
  if (status === 'stale') { window.openMember(name, { push: false, asVisitor: memberView.asVisitor }); return; }
  if (status === 'loading') { el.innerHTML = `<div class="fx-card overflow-hidden"><div class="fx-skel av-stand !rounded-none"></div><div class="px-5 sm:px-7 pb-6"><div class="mt-5 max-w-md">${skeletonHtml('lines', 3)}</div></div></div>`; return; }
  if (status === 'ready' && waitForPage('member')) return;   // badges or Coins can arrive before the page's own file; it's drawn when that lands
  const own = Boolean(status === 'ready' && accountPlan.username && accountPlan.username === data.username);
  // Your own profile can be previewed exactly as a visitor sees it (signed out, so private means hidden).
  const asVisitor = own && memberView.asVisitor;
  const viewAs = `<div class="fx-seg" role="group" aria-label="View profile as"><button type="button" data-member-as="me" aria-pressed="${!asVisitor}">You</button><button type="button" data-member-as="visitor" aria-pressed="${Boolean(asVisitor)}">Visitor</button></div>`;
  const previewBar = own && !(wide && !asVisitor) ? `<div class="fx-card fx-first px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs ${asVisitor ? 'ring-1 ring-slate-300 dark:ring-slate-600 bg-sky-500/5' : ''}">
      <span class="${asVisitor ? 'text-slate-900 dark:text-white font-medium' : 'fx-muted'}">${asVisitor ? (accountPlan.isPublic ? 'Previewing your profile as a visitor. This is exactly what other people see.' : 'Previewing as a visitor. Your profile is private, so visitors only see this message.') : 'This is your profile. Only you see the edit buttons.'}</span>
      ${viewAs}
    </div>` : '';
  const joinCard = (!accountPlan.user || asVisitor) ? `<div class="fx-card p-6 flex flex-wrap items-center justify-between gap-4">
    <div><div class="text-sm font-semibold text-slate-900 dark:text-white">Track your own portfolio on Folio</div><p class="text-xs fx-muted mt-1">Performance, dividends, taxes and risk in one place. Free, no card needed.</p></div>
    <button type="button" data-member-join class="btn btn-main btn-md">Create a free account</button></div>` : '';
  if (status !== 'ready' || (asVisitor && !accountPlan.isPublic)) {
    el.classList.remove('is-wide');
    document.title = 'Profile · Folio';
    el.innerHTML = `${previewBar}<div class="fx-card p-8 text-center space-y-3">
      <div class="font-mono text-sm text-slate-700 dark:text-slate-200">@${escapeHtml(name)}</div>
      <p class="text-sm fx-muted">${status === 'error' ? "Couldn't load this profile. Check your connection and try again." : "This profile is private or doesn't exist."}</p>
      ${asVisitor ? '<button type="button" data-page="profile" class="btn btn-main">Make my profile public</button>' : '<button type="button" data-page="home" class="fx-chip">Go to Home</button>'}</div>${asVisitor ? joinCard : ''}`;
    return;
  }
  const joined = new Date(data.joined);
  const sc = memberShown(), seen = pageSeenBy(sc);
  const fol = memberView.follow, cr = memberView.cred;
  document.title = `${data.display_name || `@${data.username}`} · Folio`;
  // One quiet line under the name: followers, Cred and when they joined.
  const credStat = cr ? `<button type="button" data-page="cred-guide" class="fp-stat inline-flex items-center gap-1" ${pillNote('Cred', `Reputation from upvotes, followers, shared holdings and clean books. ${fmtCount(Math.max(0, Number(cr.month) || 0))} earned in the past 30 days.`)}>${credIcon('w-3.5 h-3.5 text-amber-500')}<strong>${fmtCount(Number(cr.cred) || 0)}</strong> Cred</button>` : '';
  const since = Number.isNaN(joined.getTime()) ? '' : `<span class="fx-muted text-xs">Joined ${escapeHtml(joined.toLocaleDateString('en-US', { month: 'short', year: 'numeric' }))}</span>`;
  // A delay: what visitors see is older than the owner's portfolio.
  const delayDays = Number(sc?.delay_days) || 0;
  const day = /^\d{4}-\d{2}-\d{2}$/.test(sc?.asOf || ''), asOf = day ? visDay(sc.asOf) : sc?.updated_at ? new Date(sc.updated_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : '';
  const nextUp = own && !asVisitor ? nextUpdateText() : '', ownNext = nextUp ? ` ${escapeHtml(nextUp)}` : '';
  const quarterly = delayDays === 90 && day;
  const qNext = quarterly && own && !asVisitor ? (() => { const n = showcaseNextReport(); return ` ${quarterLabel(n.end)} goes public on ${escapeHtml(fmtShortDate(`${n.at}T12:00:00`))}.`; })() : '';
  const delayLine = quarterly
    ? `<p class="inline-flex flex-wrap items-center gap-2 text-xs fx-muted"><span class="px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-semibold" ${pillNote('Reported quarterly', 'Like a hedge fund: holdings as of each quarter end go public 45 days later.')}>Reported quarterly · ${escapeHtml(quarterLabel(sc.asOf))}</span><span class="${own && !asVisitor ? '' : 'hidden sm:inline'}">Holdings as of ${escapeHtml(fmtShortDate(`${sc.asOf}T12:00:00`))}, shared 45 days after the quarter ends.${qNext}</span></p>`
    : delayDays ? `<p class="inline-flex flex-wrap items-center gap-2 text-xs fx-muted"><span class="px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-semibold" ${pillNote('Delayed updates', 'This member shares their portfolio with a delay, so what you see is older than what they hold today.')}>Updates delayed ${DELAY_WORDS[delayDays] || `${delayDays} days`}</span><span class="${own && !asVisitor ? '' : 'hidden sm:inline'}">Showing the portfolio as of ${escapeHtml(asOf)}.${ownNext}</span></p>` : '';
  const btn = 'px-3 py-1.5 rounded-lg text-xs font-semibold border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-slate-400 dark:hover:border-slate-500 hover:text-slate-900 dark:hover:text-white bg-white/80 dark:bg-slate-900/60';
  // Writing to them, once they follow each other. blocked is known only to members, and once the database has messages.
  const more = Boolean(fol) && fol.blocked != null && !own, canWrite = more && window.folioDM.on() && fol.i_follow && fol.follows_me && !['closed', 'stopped'].includes(fol.message);
  const actions = own && !asVisitor && wide ? `${viewAs}<button type="button" data-member-copy class="${btn}">Share profile</button>`
    : own && !asVisitor ? `<button type="button" data-page="profile" data-ptab="profile" class="${btn}">Edit profile</button><button type="button" data-page="avatar" class="${btn}">Edit avatar</button><button type="button" data-member-share class="${btn}">${sc ? 'Change what’s shown' : 'Show my performance'}</button>`
    : `${fol ? (fol.i_follow
        ? `<button type="button" data-member-follow="off" class="${btn}" aria-pressed="true">Following</button>${fol.posting ? `<button type="button" data-member-notify="${fol.notify ? 'off' : 'on'}" class="${btn} ${fol.notify ? '!border-slate-900 dark:!border-white !text-slate-900 dark:!text-white' : ''}" aria-pressed="${Boolean(fol.notify)}" title="${isPro() ? (fol.notify ? 'Alerts are on: you hear about each post' : 'Get an alert on Home and on your phone when they post') : 'Alerts for people you follow are part of Pro'}">${fol.notify ? 'Alerts on' : 'Get alerts'}${isPro() ? '' : ' · Pro'}</button>` : ''}`
        : fol.blocked ? `<button type="button" data-block="${escapeHtml(data.username)}" data-on="no" class="${btn}">Unblock</button>`
        : fol.asked ? `<button type="button" data-member-follow="off" class="${btn}" aria-pressed="true" title="Press to take it back">Requested</button>`
        : `<button type="button" data-member-follow="on" class="btn btn-main" aria-pressed="false">${fol.approve ? 'Ask to follow' : fol.asks ? 'Follow back' : 'Follow'}</button>`) : ''}${canWrite ? `<button type="button" data-talk="${escapeHtml(data.username)}" class="btn btn-main">Message</button>` : ''}${more
        ? `<span class="mb-more"><button type="button" data-dots aria-haspopup="menu" aria-expanded="false" aria-label="More" class="${btn} h-full">${lineIcon('dots')}</button><span role="menu" class="cm-menu cm-menu-left hidden"><button type="button" role="menuitem" data-member-copy>Share profile</button>${fol.blocked ? '' : `<button type="button" role="menuitem" data-block="${escapeHtml(data.username)}" data-name="${escapeHtml(data.display_name || `@${data.username}`)}">Block</button>`}</span></span>`
        : `<button type="button" data-member-copy class="${btn}">Share profile</button>`}`;
  const filings = asVisitor && seen.holdings !== 'everyone' ? [] : memberView.filings || [], rep = sc ? memberReport(sc, filings) : null;
  if (sc) memberTabsHtml(sc, rep); // settles which tab is open before the body is built
  const ownerView = own && !asVisitor;
  const perfOn = sc && sc.show?.performance !== false && sc.returns;
  const who = data.display_name || `@${data.username}`, record = tradeRecordHtml(memberView.record, ownerView, sc?.checked);
  const body = !sc ? arenaBadgeHtml(sc, memberView.badge, data, ownerView) + memberActivityHtml(data, ownerView)
    : memberView.tab === 'holdings' ? (rep.rows.length ? memberTopHoldingsHtml(sc, rep, filings) : '') + memberChangesHtml(rep, data, ownerView)
    : memberView.tab === 'style' ? memberStrengthsHtml(sc) + (perfOn ? window.folioArena?.memberCard(sc, who, memberView.traitsVs || 'spy') || '' : '') + memberStructureHtml(rep)
    : perfOn ? memberShowcaseHtml(sc, memberView.range, data, { holdings: false }) + memberRiskHtml(sc, ownerView) + memberReturnsHtml(sc) + arenaBadgeHtml(sc, memberView.badge, data, ownerView) + (record ? `<div class="fx-card px-5 pt-4 pb-5">${audHead('Track record', 'everyone')}${record}</div>` : '')
    : memberActivityHtml(data, ownerView);
  const ownerNote = own ? memberOwnerNote(sc, rep) : '';
  const mine = ownerView ? myPageHtml(data) : null;   // the tabs of their own page, and the open one unless it's the overview
  const scene = `<div class="av-stand"><button type="button" class="av-banner" data-av-tint="${escapeHtml(data.username)}" data-avatar-3d="${escapeHtml(data.username)}" data-title="${escapeHtml(who)}" aria-label="View in 3D: ${escapeHtml(who)}’s Foo">${window.folioAvatars.banner(data.username)}<span class="av-3d" aria-hidden="true">View in 3D</span></button><button type="button" class="av-play hidden" data-av-play></button></div>`;
  const chips = `${cr?.tier ? `<button type="button" data-page="cred-guide" class="hover:opacity-80" aria-label="${escapeHtml(CRED_TIERS[cr.tier]?.name || 'Cred')} tier: how Cred works">${credTierChip(cr.tier)}</button>` : ''}${data.is_pro ? '<span class="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-slate-900/[.06] dark:bg-white/10 text-slate-700 dark:text-slate-200" data-pill="pro">Pro</span>' : ''}`;
  const about = `${data.bio ? `<p class="mt-2.5 text-sm text-slate-700 dark:text-slate-300 max-w-xl whitespace-pre-line leading-relaxed break-words">${richBio(data.bio)}</p>` : ownerView ? '<p class="mt-3 text-sm fx-muted">No bio yet. <button type="button" data-page="profile" data-ptab="profile" class="text-slate-900 dark:text-white underline decoration-slate-300 dark:decoration-slate-600 underline-offset-4 hover:decoration-current font-semibold">Add one</button> so people know how you invest.</p>' : ''}
      ${more && fol.blocked ? '<p class="mt-3 text-sm fx-muted">You blocked this member. They can’t message you, follow you or comment on your posts.</p>' : ''}
      ${socialRow(memberView.links) || (ownerView && accountPlan.links ? '<button type="button" data-page="profile" data-ptab="profile" class="fx-link mt-2.5">Add your social links</button>' : '')}`;
  const numbers = `${sc ? memberHeadlineHtml(sc, rep) : ''}
      ${!own && rep?.rows.length && state.transactions.length && !fol?.blocked ? '<button type="button" class="btn mt-3" data-compare-report>Compare with mine</button>' : ''}
      <div class="mt-3 flex flex-wrap items-center gap-2">${trustTag(data.username, 'full')}${perfOn || rep?.rows.length ? delayLine : ''}</div>
      ${sc && perfOn ? '' : record}`;
  const name2 = `<div class="flex flex-wrap items-center gap-2"><h1 class="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">${escapeHtml(who)}</h1>${chips}</div>
          <div class="font-mono text-sm fx-muted mt-0.5">@${escapeHtml(data.username)}${more && fol.follows_me ? '<span class="mb-back">Follows you</span>' : ''}</div>`;
  const rest = `${mine?.tabs || ''}
  ${mine?.html ?? `${ownerNote}${own ? '' : window.folioAsks.pageHtml(who, fol)}
  ${ownerView || fol?.i_follow || fol?.blocked ? '' : memberLockedHtml(seen, who)}
  ${sc ? memberTabsHtml(sc, rep) : ''}
  ${body}
  ${!sc || memberView.tab === 'holdings' ? memberMonthlyHtml(memberView.monthly, ownerView) : ''}
  ${ownerView && !sc ? '' : memberPrivateHtml(seen)}`}
  ${joinCard}`;
  el.innerHTML = wide ? `<div class="mb-wide"><div class="mb-main space-y-4">${previewBar}
    <div class="fx-card fx-first mb-head p-6">
      <div class="flex items-start gap-4"><span class="mb-face">${avatarImg(data.username, 'w-full h-full')}</span><div class="min-w-0 flex-1">${name2}</div><div class="flex flex-wrap justify-end gap-2">${actions}</div></div>
      ${about}${ownerView ? memberSeenHtml() : ''}
      ${numbers}
    </div>
    ${rest}</div>${memberSideHtml(data, { scene, fol, cr, joined, ownerView })}</div>`
    : `${previewBar}<div class="fx-card fx-first !pt-0">
    ${scene}
    <div class="mb-head px-5 sm:px-7 pt-4 pb-5">
      <div class="flex flex-wrap items-start justify-between gap-x-4 gap-y-3">
        <div class="min-w-0${more ? ' mb-name' : ''}">${name2}</div>
        <div class="flex flex-wrap gap-2">${actions}</div>
      </div>
      ${about}
      <div class="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1">${fol ? followPop.stats(data.username, fol.followers, fol.following) : ''}${credStat}${since}</div>
      ${memberView.badges ? badgeRowHtml(memberView.badges, { own: ownerView, size: 34 }) : ''}
      ${numbers}
      ${ownerView && !accountPlan.isPublic ? '<p class="mt-4 text-xs text-amber-700 dark:text-amber-300">Your profile is private, so only you can see this page. Switch it to Public in Profile to share it.</p>' : ''}
    </div>
  </div>
  ${rest}`;
  if (mine && mine.html != null) { myPageLoad(); hydrateCredVotes(); return; }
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
      <div>${audHead('Rated in the Arena', 'everyone')}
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
  const seen = pageSeenBy(sc), only = seen.amounts === 'followers' && seen.performance === 'everyone' ? ' · followers only' : '';
  if (Number.isFinite(sc.value)) kpis.push(kpi(`Value${only}`, fmtUSD(sc.value)));
  else if (typeof sc.size === 'string' && sc.size) kpis.push(kpi(`Portfolio size${only}`, sc.size));
  kpis.push(kpi('Positions', fmtCount(sc.positions || 0)));
  const hold = withHoldings && Array.isArray(sc.holdings) ? sc.holdings.slice(0, memberView.tab === 'overview' && sc.holdings.length > 10 ? 10 : 50) : [];
  const maxW = Math.max(1, ...hold.map(h => Number(h.w) || 0));
  const updated = sc.updated_at || sc.asOf;
  return `<div class="fx-card p-5 sm:p-6 space-y-5">
    <div class="flex flex-wrap items-start justify-between gap-3">
      <div>${audHead(escapeHtml(sc.portfolio || 'Portfolio'), pageSeenBy(sc).performance)}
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
