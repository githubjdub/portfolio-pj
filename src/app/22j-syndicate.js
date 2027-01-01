// ---- Syndicates: a private group of friends who talk, compare results and watch stocks together ----
// This file has what the rest of Folio shows of a member's own: the row in the Inbox and in the menu, what's new, and the invite link they
// came with. The page is in src/syndicate, and its chat is the conversation of src/talk with a few ways of its own (group.js). The database
// decides who is in one and what they see of each other (20270331000000_syndicates.sql).
let synPart = 'chat';   // the open part of the page, at #/syndicate/<part>. Two more: start and join
const SYN_PARTS = { chat: 'Chat', board: 'Board', watchlist: 'Watchlist', people: 'People' };

// This comes after every syndicate's own description, wherever one is shown. Nobody in it can change it or take it out.
const SYN_PLEDGE = ['We never pool money.', 'Everyone invests on their own, in their own account.'];
const synAbout = (bio) => `<p class="sy-about">${bio ? `<span>${escapeHtml(bio)}</span> ` : ''}<span class="sy-pledge"><b>${SYN_PLEDGE[0]}</b> ${SYN_PLEDGE[1]}</span></p>`;

// The crest: a symbol on a shape, in one color. The database keeps these names; one it doesn't know falls back to the first.
const CREST = {
  symbol: { mug: ['Mug', 'M5.5 9h10v6.5a4 4 0 0 1-4 4h-2a4 4 0 0 1-4-4zM15.5 11h1.7a2.5 2.5 0 0 1 0 5h-1.7M8.7 6V4M12.3 6V4'], sprout: ['Sprout', 'M12 20v-8.5M12 11.5C12 7.8 9.5 5.5 5 5.5c0 4.3 2.6 6.4 7 6zM12 14.5c0-3 2.3-5.2 6.8-5.2 0 3.9-2.4 5.7-6.8 5.2z'],
    mountain: ['Mountain', 'M2.5 19L9 7.5l4.2 7 2-3.2L21.5 19zM7.2 10.7l1.8 1.5 1.9-1.5'], compass: ['Compass', 'M12 20.5a8.5 8.5 0 1 0 0-17 8.5 8.5 0 0 0 0 17zM15.6 8.4l-2.1 5.1-5.1 2.1 2.1-5.1z'],
    anchor: ['Anchor', 'M12 8.2V20.5M12 8.2a2.3 2.3 0 1 0 0-4.6 2.3 2.3 0 0 0 0 4.6zM8.5 11.5h7M4.5 14c.7 4 3.6 6.5 7.5 6.5s6.8-2.5 7.5-6.5'], moon: ['Moon', 'M19.5 14.3A8 8 0 1 1 9.7 4.5a6.5 6.5 0 0 0 9.8 9.8z'], kite: ['Kite', 'M12 2.5l6 7.5-6 7.5L6 10zM12 2.5v15M6 10h12M12 17.5c0 2.3 2.4 1.7 2.4 4'] },
  shape: { shield: ['Shield', 'M24 3.5l17 5.8v12.9c0 11-7.2 18.6-17 22.3C14.2 40.8 7 33.2 7 22.2V9.3z'], round: ['Round', 'M24 45a21 21 0 1 0 0-42 21 21 0 0 0 0 42z'], tile: ['Tile', 'M13 4h22a9 9 0 0 1 9 9v22a9 9 0 0 1-9 9H13a9 9 0 0 1-9-9V13a9 9 0 0 1 9-9z'],
    banner: ['Banner', 'M8 4h32v35.5L24 45 8 39.5z'], hexagon: ['Six sides', 'M24 2.8l18.2 10.4v21.6L24 45.2 5.8 34.8V13.2z'] },
  color: { emerald: ['Emerald', '#047857'], navy: ['Navy', '#1e3a8a'], ink: ['Ink', '#0f172a'], plum: ['Plum', '#6b21a8'], berry: ['Berry', '#9f1239'], clay: ['Clay', '#9a3412'], teal: ['Teal', '#0f5f6e'] }
};
const crestPart = (kind, id) => (Object.hasOwn(CREST[kind], id) ? CREST[kind][id] : Object.values(CREST[kind])[0])[1];
const crestHtml = (s, cls = '') => { const shape = crestPart('shape', s?.shape); return `<svg class="crest${cls ? ` ${cls}` : ''}" viewBox="0 0 48 48" aria-hidden="true"><path d="${shape}" fill="${crestPart('color', s?.color)}"/><path class="crest-line" d="${shape}" transform="translate(24 24) scale(.84) translate(-24 -24)"/><path class="crest-sign" d="${crestPart('symbol', s?.symbol)}" transform="translate(11.5 11) scale(1.04)"/></svg>`; };

window.folioSyndicate = (() => {
  const SEEN = 'folio_syndicate', COME = 'folio_syndicate_link', LATER = 'folio_syndicate_offer', MINUTE = 60e3, KEEP = 30 * 864e5, CODE = /^[a-hjkmnp-z2-9]{10}$/, PAL = /^[a-hjkmnp-z2-9]{8}$/;
  const read = (k) => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } };
  const write = (k, v) => { try { if (v) localStorage.setItem(k, JSON.stringify(v)); else localStorage.removeItem(k); } catch { /* storage is off */ } };
  // mine: what the database says. card: its name and crest, kept on this device so the menu has them at once, and seen: up to when they've
  // seen who asked to join. link: the invite they came with, { code, friend, at }. missing: the database doesn't have syndicates yet.
  let mine = null, uid = null, card = read(SEEN), link = read(COME), missing = false, failed = false, at = 0, asking = null, held = null;
  const rpc = (name, args) => window.folioDM.rpc(name, args), why = (error) => window.folioDM.why(error);
  const open = () => Boolean(mine?.people) && !mine.closed, me = () => mine?.people?.find(p => p.me), leads = () => ['founder', 'lead'].includes(mine?.role);
  const person = (u) => mine?.people?.find(p => p.u === u), nameOf = (u) => person(u)?.name || `@${u}`;
  const setLink = (v) => { link = v; write(COME, v); };

  // The link someone sent (folioanalyzer.com/join, which leads here): noted, then taken out of the address, so an address copied from here
  // doesn't pass their invite on.
  (() => {
    const q = new URLSearchParams(location.search), code = (q.get('syndicate') || '').trim().toLowerCase(), friend = (new URLSearchParams(openedAt.search).get('friend') || '').trim().toLowerCase();
    if (CODE.test(code)) setLink({ code, friend: PAL.test(friend) ? friend : '', at: Date.now() });
    if (link && !(CODE.test(link.code) && Date.now() - link.at < KEEP)) setLink(null);
    if (!q.has('syndicate')) return;
    q.delete('syndicate');
    try { history.replaceState(null, '', `${location.pathname}${String(q) && `?${q}`}${/^#\/./.test(location.hash) ? location.hash : '#/syndicate/join'}`); } catch { /* file:// previews */ }
  })();

  // ---- What the database says ----
  // Everything, or only what's new when the page already has the rest.
  function take(data) {
    const was = mine?.made;
    if (data.stamp && data.stamp === mine?.stamp && !data.people) { delete mine.let_in; delete mine.last; Object.assign(mine, data); } else mine = data;
    if (was !== mine.made) window.folioTalk?.drop('#');   // another one, or none: its chat goes
    if (held && (mine.last?.id || 0) <= held.upto) { mine.new = 0; delete mine.let_in; }
    if (chatting() && !document.hidden) { mine.new = 0; delete mine.let_in; }
    const next = mine.name && mine.people || mine.closed ? { uid, name: mine.name, symbol: mine.symbol, shape: mine.shape, color: mine.color, seen: card?.name === mine.name ? card.seen || '' : '' } : null;
    if (JSON.stringify(next) !== JSON.stringify(card)) write(SEEN, card = next);
    if (link && [mine.code, mine.asked?.code].includes(link.code)) setLink(null);   // the invite has done its work
  }
  async function load(force = false) {
    const user = accountPlan.user?.id || null;
    if (uid !== user) {   // someone else logged in, or nobody is: nothing of theirs stays in the page for whoever uses this device next
      const left = uid; uid = user; mine = null; asking = null; at = 0; failed = false; clearTimeout(held?.timer); held = null;
      if (left || (card && card.uid !== user)) write(SEEN, card = null);
      if (left) { putHtml('syndicate', '').dataset.view = ''; window.folioTalk?.drop('#'); }
      redraw();
    }
    // Once a minute for someone in one, or waiting to be let in. The rest are asked now and then.
    if (!user || !supabaseClient || missing || (!force && (asking || Date.now() - at < (open() || mine?.asked || !mine ? MINUTE : 30 * MINUTE)))) return;
    const turn = asking = {}; at = Date.now();
    const { data, error } = await rpc('my_syndicate', { p_stamp: mine?.stamp || null });
    if (asking !== turn) return;   // asked again since, or for someone else
    asking = null; const was = JSON.stringify([mine, failed, missing]);
    if (error?.code === 'PGRST202') { missing = true; write(SEEN, card = null); }   // its database part hasn't been set up yet
    failed = !data && !mine; if (data) take(data);
    if (JSON.stringify([mine, failed, missing]) !== was) redraw();
  }
  // Does something. The answer has everything as it is after that.
  async function act(name, args = {}) {
    const who = uid; asking = null;
    const { data, error } = await rpc(name, args);
    if (who !== uid) return { error: { message: '' } };
    if (data && typeof data === 'object') { asking = null; at = Date.now(); take(data); redraw(); }
    else if (['not_in', 'closed'].includes(error?.message)) load(true);
    return { data, error };
  }
  function redraw() {
    drawMenu(); noticesChanged();
    if (state.activeTab === 'syndicate') updateAll();
    if (state.activeTab === 'you') drawYou();
    if (state.activeTab === 'membership') renderMembership();
  }
  // Whether Folio has syndicates, for the list of plans. A visitor has nothing of their own to load, so for them it's asked once.
  let has = null;
  function exists() {
    if (accountPlan.user) return Boolean(mine) && !missing;
    if (has === null && supabaseClient) { has = false; rpc('syndicate_peek', { p_code: '' }).then(({ data }) => { has = Boolean(data); if (has) redraw(); }); }
    return Boolean(has);
  }
  setInterval(() => { if (!document.hidden && Date.now() - visit.seen < 10 * MINUTE) load(); }, 20e3);
  document.addEventListener('visibilitychange', () => { if (!document.hidden && Date.now() - at > 15e3 && open()) load(true); });

  // ---- What's new ----
  // It counts once in the Inbox's number: messages, someone who asks to join, a co-lead's offer to lead, or that they were let in.
  const askedAt = () => [...(mine?.asks || []).map(a => a.at), ...(mine?.offer && mine.role === 'founder' ? [mine.offer.at] : [])].sort().at(-1) || '';
  const asksNew = () => askedAt() > (card?.seen || '');
  const fresh = () => open() && !held && (mine.new > 0 || mine.let_in || asksNew()) ? 1 : 0;
  // The people part is on the screen, so who asked isn't new anymore.
  function sawAsks() { if (!open() || !card || !asksNew()) return; write(SEEN, card = { ...card, seen: askedAt() }); drawMenu(); renderNotifBadge(); }
  // "Mark all read" can be undone for a few seconds, so the database hears about it after those.
  function seeAll() {
    if (!fresh()) return () => {};
    const before = [mine, card, { new: mine.new, let_in: mine.let_in }], mark = held = { upto: mine.last?.id || 0, tell: () => { clearTimeout(mark.timer); if (mark.upto) rpc('syndicate_seen', { p_upto: mark.upto }); if (held === mark) held = null; } };
    mark.timer = setTimeout(mark.tell, UNDO_MS); mine.new = 0; delete mine.let_in; write(SEEN, card = { ...card, seen: askedAt() || card.seen }); drawMenu(); noticesChanged();
    return () => {
      if (held !== mark) return; clearTimeout(mark.timer); held = null;
      if (mine !== before[0]) { write(SEEN, card = card && { ...card, seen: before[1].seen }); return load(true); }   // someone joined meanwhile, say: the database knows what's unread
      Object.assign(mine, before[2]); write(SEEN, card = before[1]); drawMenu(); noticesChanged();
    };
  }
  window.addEventListener('pagehide', () => held?.tell());

  // ---- Where the rest of Folio shows it ----
  // In words, what someone wrote or what Folio noted about them.
  function lastSaid(m) {
    const who = m.u === accountPlan.username ? 'You' : m.name || `@${m.u}`, n = m.note, list = n?.list || [];
    if (n) return n.k === 'made' ? `${who} started the syndicate` : n.k === 'joined' ? `${who} joined` : n.k === 'lead' ? `${who} ${who === 'You' ? 'lead' : 'leads'} the syndicate now` : n.k === 'badges' ? `${who} earned a badge` : `${who} shared ${list.length > 1 ? `${list.length} trades` : 'a trade'}`;
    if (m.gone) return 'Message deleted';
    return `${who}: ${m.text || (m.share?.k === 'trade' ? `${m.share.s === 'sell' ? 'sold' : 'bought'} ${m.share.t}` : `shared ${m.share?.t || 'a stock'}`)}`;
  }
  const row = (title, text, { pic, at: when = null, isNew = false, go = 'data-nav="syndicate"', side = '' }) => rowHtml({ tag: 'div', cls: ` is-chat is-pinned${isNew ? ' is-new' : ''}`, at: when || new Date().toISOString(), when: when ? null : '', fresh: isNew, text, pic, side, title: `<button type="button" ${go}>${escapeHtml(title)}</button>` });
  // On top of the Inbox: their syndicate, the one they asked to join, an invite they haven't answered, or once, that they can start one (an offer,
  // so the Inbox can still say that it's empty).
  function inInbox() {
    const none = { html: '' }, pic = (s) => `<span class="fd-pic">${crestHtml(s)}</span>`, is = (...a) => ({ html: row(...a) });
    if (missing || !accountPlan.user || !mine || alertInbox.view === 'unread' && !fresh()) return none;
    if (open()) {
      const asks = mine.asks || [], text = mine.let_in ? 'You’re in. Say hi to everyone.' : asksNew() && asks.length ? `${asks.at(-1).name || `@${asks.at(-1).u}`} asks to join` : asksNew() ? `${nameOf(mine.offer.u)} offers to lead` : mine.last ? lastSaid(mine.last) : 'Say hi to everyone.';
      return is(mine.name, text, { pic: pic(mine), at: mine.last?.at, isNew: fresh() > 0, go: asksNew() && !mine.new && !mine.let_in ? 'data-syn-part="people"' : undefined });
    }
    if (mine.closed) return is(mine.name, 'The Folio team closed this syndicate.', { pic: pic(mine) });
    if (link && !mine.barred) return is('You’re invited to a syndicate', 'See who asked you, and what it is.', { pic: pics.icon('talk'), go: 'data-syn-part="join"' });
    if (mine.asked) return is(mine.asked.name, mine.asked.declined ? 'They said not now.' : 'You asked to join. They’ll answer soon.', { pic: pic(mine.asked) });
    if (mine.barred || read(LATER) || alertInbox.view !== 'all' || !state.transactions.length || window.isExamplePortfolio()) return none;
    return { offer: true, ...is('Start a syndicate', 'Talk about investing with friends.', { pic: pics.icon('friends'), go: 'data-syn-part="start"', side: `<button type="button" data-syn-later class="round-btn" aria-label="Hide this" title="Hide this">${lineIcon('x')}</button>` }) };
  }
  // Theirs, for the menu and You: from this device until the database has answered.
  const shown = () => open() || mine?.closed ? mine : !mine && !missing ? card : null;
  // One row in the menu on a computer, under Inbox, for whoever is in one.
  function drawMenu() {
    const el = document.getElementById('side-syndicate'), s = shown(), hid = el.classList.contains('hidden');
    if (hid === Boolean(s)) { el.classList.toggle('hidden', !s); drawSide(); }   // the row came or went, so the menu may mark another one
    if (!s) return;
    const html = `${crestHtml(s)}<span>${escapeHtml(s.name)}</span>${fresh() ? '<i class="nav-new" role="img" aria-label="New"></i>' : ''}`;
    if (el.dataset.html !== html) { el.innerHTML = html; el.dataset.html = html; }
  }
  // Its row on You: theirs, or that they can start one.
  function drawYou() {
    const el = document.getElementById('you-syndicate'), s = shown(), show = Boolean(accountPlan.user && !missing && (s || mine));
    el.classList.toggle('hidden', !show); if (!show) return;
    const html = s ? `${crestHtml(s, 'ic')}<span><b>${escapeHtml(s.name)}</b><small>Your syndicate</small></span>` : `${lineIcon('friends')}<span><b>Start a syndicate</b><small>A private chat, board and watchlist with friends</small></span>`;
    if (el.dataset.html !== html) { el.innerHTML = html; el.dataset.html = html; }
  }

  // ---- Opening it ----
  const desk = window.matchMedia('(min-width:1024px)');
  // Whether the chat is on the screen: always beside the rest on a computer, and one of four parts on a phone.
  const chatting = () => state.activeTab === 'syndicate' && view() === 'main' && (desk.matches || synPart === 'chat' || !Object.hasOwn(SYN_PARTS, synPart));
  // What the page has to show: their own ('main'), an invite ('join'), the steps to start one ('start'), or what a syndicate is ('about').
  function view() {
    if (missing) return 'missing'; if (synPart === 'join' && link) return 'join'; if (open()) return 'main';
    if (accountPlan.user ? !mine : planPending() && maybeSignedIn()) return failed ? 'failed' : 'loading';
    return mine?.closed ? 'closed' : synPart === 'start' && mine && !mine.barred ? 'start' : link ? 'join' : mine?.asked ? 'asked' : 'about';
  }
  // Goes to a part of the page. The parts take each other's place, so "back" leaves them all.
  function go(part, { push = true } = {}) {
    const here = state.activeTab === 'syndicate', step = here && Object.hasOwn(SYN_PARTS, part) && Object.hasOwn(SYN_PARTS, synPart);
    window.switchTab('syndicate', { push: push && !step, view: part });
    if (!step || !desk.matches) window.scrollTo({ top: 0, behavior: 'instant' });
  }
  // From the address: #/syndicate, or #/syndicate/<part>.
  const route = (part) => window.switchTab('syndicate', { push: false, view: part || 'chat' });

  // ---- Who is here ----
  // Signed up on another device: the invite came along with the account, once.
  function auth(user) {
    if (!user) { if (card) write(SEEN, card = null); return drawMenu(); }
    const sent = user?.user_metadata?.syndicate;
    if (!link && CODE.test(sent || '')) setLink({ code: sent, friend: PAL.test(user.user_metadata.friend || '') ? user.user_metadata.friend : '', at: Date.now(), sent: true });
    if (sent) supabaseClient.auth.updateUser({ data: { syndicate: null } }).then(() => {}, () => {});
  }
  // After a new account is confirmed: the invite they came for is the first thing they see.
  function welcome() { if (link && state.activeTab !== 'syndicate') go('join', { push: false }); }

  document.addEventListener('click', (e) => {
    const at = (sel) => e.target.closest?.(sel), part = at('[data-syn-part]')?.dataset.synPart;
    if (part) return go(part);
    if (at('[data-syn-later]')) { e.stopPropagation(); write(LATER, 1); return noticesChanged(); }
  });
  return { load, act, rpc, why, open, me, leads, person, nameOf, fresh, seeAll, sawAsks, lastSaid, inInbox, drawMenu, drawYou, view, chatting, go, route, auth, welcome,
    get: () => mine, exists, there: () => Boolean(mine) && !missing, link: () => link, code: () => link?.code || '', forgetLink: () => setLink(null),
    // "I have a link": the one they pasted, or only its code.
    came(text) {
      const t = String(text).trim().toLowerCase(), code = t.match(/syndicate=([a-z0-9]+)/)?.[1] || t, friend = t.match(/friend=([a-z0-9]+)/)?.[1] || '';
      if (!CODE.test(code)) return false; setLink({ code, friend: PAL.test(friend) ? friend : '', at: Date.now() }); return true;
    },
    // The link that brings friends here, with this member's own code on it, so both get their Coins.
    address: () => window.folioFriends.on(`https://${SHARE_SITE}/join/?syndicate=${mine.code}`),
    // From the open chat: it's on the screen, and what was said last.
    said(last) { if (!open()) return; const news = mine.new || mine.let_in; mine.last = last; mine.new = 0; delete mine.let_in; if (news) drawMenu(); noticesChanged(); } };
})();
