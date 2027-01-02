// ---- Messages: private conversations between people who follow each other ----
// The list is part of the Inbox (30a-activity.js). An open conversation and the windows around it are in src/talk, which loads when someone
// opens one. The database decides who can write to whom, and only ever hands out a member's own (20270324000000_messages.sql).
let talkWith = '';   // the open conversation, at #/messages/<username>
const TALK_RULE = 'Only people who follow each other can message. You can block or report anyone.';
window.folioDM = (() => {
  // on: the database has messages. Remembered on this device ('2' once there's a conversation), so nothing pops in later.
  const SEEN = 'folio_messages', MINUTE = 60e3, blank = () => ({ chats: [], blocked: [], who: 'follows', ready: 'ok', at: 0, known: false, failed: false });
  let D = blank(), uid = null, seen = '', missing = false, asking = null, held = null;
  try { seen = localStorage.getItem(SEEN) || ''; } catch { /* storage is off */ }
  const on = () => Boolean(seen) && !missing && Boolean(accountPlan.user);
  const rpc = (name, args) => supabaseClient.rpc(name, args).then(r => r, () => ({ error: { message: '' } }));
  const why = (error) => (error?.code === 'P0001' && error.hint) || 'That didn’t work. Check your connection and try again.';
  const remember = (v) => { seen = v; try { if (v) localStorage.setItem(SEEN, v); else localStorage.removeItem(SEEN); } catch { /* storage is off */ } };
  const chatWith = (u) => D.chats.find(c => c.u === u), nameOf = (u) => chatWith(u)?.name || `@${u}`;
  // On this device: the conversations they deleted (username, and its newest message then) until the database has done it, and the ones they
  // marked unread. The database only knows how far someone has read.
  const MARKS = 'folio_conversations', gone = new Map(), unread = new Set();
  const keepMarks = () => { try { if (gone.size || unread.size) localStorage.setItem(MARKS, JSON.stringify({ who: uid, gone: [...gone], unread: [...unread] })); else localStorage.removeItem(MARKS); } catch { /* storage is off */ } };
  function readMarks() {
    gone.clear(); unread.clear();
    try { const kept = JSON.parse(localStorage.getItem(MARKS)); if (uid && kept?.who === uid) { kept.gone.forEach(([u, id]) => gone.set(u, id)); kept.unread.forEach(u => unread.add(u)); } } catch { /* storage is off, or nothing of theirs in it */ }
    keepMarks();   // someone else's go
  }
  // Deleted ones are off the list, until someone writes again.
  const listed = () => D.chats.filter(c => gone.get(c.u) !== c.last.id);
  // Back to the plain Inbox: logged out, or messages aren't there yet.
  const toInbox = () => { if (!talkWith && alertInbox.view !== 'messages') return; talkWith = ''; alertInbox.view = 'all'; if (state.activeTab === 'inbox') window.switchTab('inbox', { push: false }); };

  async function load(force = false) {
    const me = accountPlan.user?.id || null;
    if (uid !== me) {   // someone else logged in, or nobody is. Signed out from the start, a link to a conversation waits for them to log in.
      const left = uid; uid = me; D = blank(); asking = null; clearTimeout(held?.timer); held = null; Object.assign(both, { key: '', got: new Map(), asked: new Set() }); window.folioTalk?.forget(); readMarks();
      // Hidden or not, nothing of theirs stays in the page for whoever uses this device next.
      if (left) { if (!me) remember(''); putHtml('talk', '').removeAttribute('aria-label'); putHtml('notif-list', ''); toInbox(); noticesChanged(); }
    }
    if (!me || !supabaseClient || missing || (!force && (asking || Date.now() - D.at < MINUTE))) return;
    const turn = asking = {}; D.at = Date.now();
    const { data, error } = await rpc('dm_list');
    if (asking !== turn) return;   // asked again since, or for someone else
    asking = null;
    if (error?.code === 'PGRST202') { missing = true; remember(''); toInbox(); return redraw(); }   // its database part hasn't been set up yet
    const now = () => JSON.stringify([D.failed, D.known, D.chats, D.blocked, D.who, D.ready, seen]), was = now();
    D.failed = !data;
    if (data) {
      Object.assign(D, { chats: data.chats || [], blocked: data.blocked || [], who: data.who, ready: data.ready, known: true });
      D.chats.forEach(c => { if ((held && c.last.id <= held.upto) || (c.u === talkWith && state.activeTab === 'inbox' && !document.hidden)) c.new = 0; if (unread.has(c.u)) c.new ||= 1; });
      remember(listed().length ? '2' : '1');
    }
    if (now() !== was) redraw();
    if (data) await forgetGone();
  }
  function redraw() { noticesChanged(); if (state.activeTab === 'profile') renderProfileVisibility(); }
  // Once a minute while Folio is on the screen and in use, and when they come back to it.
  setInterval(() => { if (!document.hidden && Date.now() - visit.seen < 10 * MINUTE) load(); }, 20e3);
  document.addEventListener('visibilitychange', () => { if (!document.hidden && Date.now() - D.at > 15e3) load(true); });

  // ---- In the Inbox ----
  const lastSaid = (m) => m.gone ? 'Message deleted' : m.text ? `${m.me ? 'You: ' : ''}${m.text}` : `${m.me ? 'You shared' : 'Shared'} ${m.share.k === 'trade' ? `a trade: ${m.share.s === 'sell' ? 'sold' : 'bought'} ` : ''}${m.share.t}`;
  function rowOf(c) {
    const open = c.u === talkWith, name = c.name || `@${c.u}`;
    return inboxRowHtml(`@${c.u}`, c.new > 0, name, { cls: ` is-chat${open ? ' is-open' : ''}`, open, at: c.last.at, text: lastSaid(c.last), pic: `<span class="fd-pic fd-face">${avatarImg(c.u, 'w-full h-full')}</span>`,
      title: `<button type="button" data-talk="${escapeHtml(c.u)}"${open ? ' aria-current="true"' : ''}>${escapeHtml(name)}</button>` });
  }
  // Why they can't write, and the one thing that changes it. kind is what the database says (dm_gate).
  function gateHtml(kind, u = '', name = '') {
    const who = escapeHtml(name), user = escapeHtml(u), say = (text, attrs, label) => `<div class="cm-gate"><span>${text}</span>${label ? `<button type="button" ${attrs} class="btn">${label}</button>` : ''}</div>`;
    switch (kind) {
      case 'wait': return say(`You can write more once ${who} answers.`);
      case 'follow': return window.folioAsks.asked(u) ? say(`You asked to follow ${who}. You’ll hear if they say yes.`) : say(`Follow ${who} to write to them.`, `data-dm-follow="${user}"`, 'Follow');
      case 'follow_back': return window.folioAsks.waits(u) ? say(`${who} wants to follow you back. Say yes, and you can write to each other.`, `data-ask="yes" data-u="${user}"`, 'Approve') : say(`You can message each other once ${who} follows you back.`);
      case 'closed': return say(`${who} isn’t taking messages right now.`);
      case 'blocked': return say(`You blocked ${who}.`, `data-block="${user}" data-on="no"`, 'Unblock');
      case 'off': return say('Your messages are off, so nobody can write to you.', 'data-dm-allow="follows"', 'Turn on');
      case 'stopped': return say('The Folio team turned off messages for your account.', 'data-feedback', 'Contact us');
      case 'username': return say('Pick a username first, so people know who’s writing.', 'data-page="profile" data-ptab="profile"', 'Pick a username');
      case 'email': return say('Confirm your email first, with the link we sent you when you signed up.');
      default: return '';
    }
  }
  // "Mark all read" can be undone for a few seconds, so the database hears about it after those. What comes in meanwhile stays new.
  function seeAll() {
    const fresh = listed().filter(c => c.new), before = fresh.map(c => [c.u, c.new]), marked = [...unread]; if (!fresh.length) return () => {};
    clearTimeout(held?.timer); unread.clear(); keepMarks();
    const mine = held = { upto: Math.max(...D.chats.map(c => c.last.id)), tell: () => { clearTimeout(mine.timer); rpc('dm_seen', { p_upto: mine.upto }).then(() => { if (held === mine) held = null; }); } };
    mine.timer = setTimeout(mine.tell, UNDO_MS);
    fresh.forEach(c => { c.new = 0; }); noticesChanged();
    return () => { if (held !== mine) return; clearTimeout(mine.timer); held = null; before.forEach(([u, n]) => { const c = chatWith(u); if (c) c.new = n; }); marked.forEach(u => unread.add(u)); keepMarks(); noticesChanged(); };
  }
  window.addEventListener('pagehide', () => held?.tell());
  // Some of them, read or not. Returns what puts that back.
  function mark(names, read) {
    const some = names.map(chatWith).filter(Boolean), before = some.map(c => [c.u, c.new, unread.has(c.u)]); if (!some.length) return () => {};
    some.forEach(c => {
      if (!read) { c.new ||= 1; unread.add(c.u); return; }
      c.new = 0; unread.delete(c.u); rpc('dm_open', { p_name: c.u, p_after: c.last.id - 1 });   // the newest one is on their screen
    });
    keepMarks(); noticesChanged();
    return () => { before.forEach(([u, n, was]) => { const c = chatWith(u); if (c) c.new = n; if (was || (read && n)) unread.add(u); else unread.delete(u); }); keepMarks(); noticesChanged(); };
  }
  // ---- Deleting them, with an Undo (30a-activity.js) ----
  function drop(names, yes = true) {
    names.forEach(u => { const c = chatWith(u); if (!yes) gone.delete(u); else if (c) { gone.set(u, c.last.id); window.folioTalk?.drop(u); } }); keepMarks();
    if (yes && names.includes(talkWith)) { if (state.activeTab === 'inbox') window.switchTab('inbox', { push: false, view: alertInbox.view }); else talkWith = ''; }
  }
  // For good once their Undo is over, when the list has come in again. If someone wrote meanwhile, the conversation is back instead: nobody
  // deletes what they haven't seen. What doesn't work out is tried again with the next list.
  const forgetGone = () => Promise.all([...gone].map(([u, id]) => {
    if (bin.keys.has(`@${u}`)) return null;
    if (chatWith(u)?.last.id === id) return rpc('dm_forget', { p_name: u });
    gone.delete(u); return keepMarks();
  }));
  // Opening one they deleted starts it anew, so the old one goes first. (By way of the list: there may be something new in it.)
  let ending = null;
  const finish = (u) => !gone.has(u) ? null : ending ||= (bin.keys.has(`@${u}`) ? emptyBin() : load(true)).catch(() => {}).finally(() => { ending = null; });

  // ---- What both own, as far as the other one's profile shows it: "You both own AAPL and O" ----
  const both = { key: '', got: new Map(), asked: new Set() };
  async function askBoth(names) {
    if (!on() || window.isExamplePortfolio()) return;
    const mine = computePortfolio(null, 'all').openHoldings.map(h => h.ticker.toUpperCase()), key = `${uid}|${mine}`;
    if (both.key !== key) Object.assign(both, { key, got: new Map(), asked: new Set() });
    const ask = names.filter(n => !both.asked.has(n)).slice(0, 50); if (!ask.length || !mine.length) return;
    ask.forEach(n => both.asked.add(n));
    const { data } = await rpc('stocks_shown', { p_names: ask, p_tickers: mine });
    if (both.key !== key || !data || !Object.keys(data).length) return;
    Object.entries(data).forEach(([n, list]) => both.got.set(n, list));
    noticesChanged();
  }

  // ---- Opening one ----
  // On a computer the list stays beside it, so another conversation takes this one's place and "back" leaves them all.
  function open(u) {
    if (!accountPlan.user) return window.openAuthModal('signup');
    typing = u;
    if (state.activeTab !== 'inbox' || talkWith !== u) window.switchTab('inbox', { talk: u, push: !(state.activeTab === 'inbox' && talkWith) }); else draw();
  }
  let typing = '';   // the one they just opened with a click: the field gets the keyboard once it's there
  const close = () => { if (history.state?.n > 0) history.back(); else window.switchTab('inbox', { push: false }); };
  // From the address: #/messages for the list, #/messages/<username> for one of them.
  function route(name) {
    let u = ''; try { u = decodeURIComponent(name || '').toLowerCase(); } catch { /* malformed link */ }
    const talk = !missing && /^[a-z0-9_]{3,20}$/.test(u) && u !== accountPlan.username ? u : '';
    window.switchTab('inbox', { push: false, talk, view: missing || talk ? '' : 'messages' });
  }
  // The conversation, beside the list on a computer and in place of it on a phone. On a computer its place is kept once there are any.
  function draw() {
    const box = document.getElementById('talk'), live = on() && Boolean(talkWith), wide = live || (on() && seen === '2');
    document.getElementById('inbox').classList.toggle('is-wide', wide); document.documentElement.classList.toggle('is-talking', live); box.classList.toggle('hidden', !wide);
    if (!live) { window.folioTalk?.rest(); box.removeAttribute('aria-label'); putHtml('talk', wide ? `<div class="blank-note">${blankHtml({ pic: 'friends', title: 'Your messages', text: 'Pick a conversation, or start one with someone who follows you back.', label: 'New message', act: 'data-talk-new' })}</div>` : ''); return; }
    if (window.folioTalk) { window.folioTalk.draw(); if (typing === talkWith) window.folioTalk.type(); typing = ''; return; }
    if (box.dataset.html !== 'failed') putHtml('talk', `<div class="tk-wait">${skeletonHtml('people', 3)}</div>`);
    needPage('talk').then(() => { if (state.activeTab === 'inbox') draw(); }, () => {
      box.innerHTML = '<div class="tk-wait"><p>This conversation didn’t load. Check your connection.</p><button type="button" data-talk-again class="btn">Try again</button></div>'; box.dataset.html = 'failed';
    });
  }

  // ---- Who can reach them: blocking, from a conversation, a member's page or the settings, and who can write at all ----
  async function block(u, yes, name = nameOf(u), sure = false) {
    if (yes && !sure && !await window.folioAsk({ title: `Block ${escapeHtml(name)}?`, body: '<p>They can’t message you, follow you or comment on your posts, and you stop following each other. Folio doesn’t tell them.</p><p class="mt-2 fx-muted">Your public profile stays visible to everyone.</p>', confirm: 'Block', tone: 'danger' })) return false;
    const { error } = await rpc('member_block', { p_name: u, p_on: yes });
    if (error) { window.showToast(why(error), 'error'); return false; }
    if (state.activeTab !== 'inbox' || talkWith !== u) window.showToast(yes ? `You blocked ${name}.` : `You unblocked ${name}. You can follow each other again.`, 'info');   // an open conversation says so itself
    if (yes) { D.chats = D.chats.filter(c => c.u !== u); D.blocked = [{ u, name: name[0] === '@' ? null : name }, ...D.blocked]; followPop.changed(u, false); window.folioFollowers.gone(u); window.folioAsks.load(true); loadFollowing(true).catch(() => {}); }
    else D.blocked = D.blocked.filter(b => b.u !== u);
    const f = memberView.name === u && memberView.follow;
    if (f) { memberView.follow = { ...f, blocked: yes, message: yes ? 'blocked' : 'follow', ...(yes ? { i_follow: false, follows_me: false, asked: false, asks: false, followers: Math.max(0, f.followers - (f.i_follow ? 1 : 0)) } : {}) }; if (state.activeTab === 'member') renderMember(); }
    window.folioTalk?.refresh(u); load(true); redraw();
    return true;
  }
  async function allow(who) {
    const { error } = await rpc('dm_allow', { p_who: who });
    if (error) throw new Error(why(error));
    D.who = who; await load(true); window.folioTalk?.refresh(talkWith);
  }

  // The menu behind "…" on a member's page.
  const shutMore = (but) => document.querySelectorAll('[data-dots][aria-expanded="true"]').forEach(b => { if (b !== but) { b.setAttribute('aria-expanded', 'false'); b.nextElementSibling.classList.add('hidden'); } });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') shutMore(); });
  document.addEventListener('click', (e) => {
    const at = (sel) => e.target.closest(sel), dots = at('[data-dots]'), u = at('[data-talk]')?.dataset.talk;
    shutMore(dots); if (dots) { const now = dots.getAttribute('aria-expanded') !== 'true'; dots.setAttribute('aria-expanded', String(now)); return void dots.nextElementSibling.classList.toggle('hidden', !now); }
    if (u) return open(u);
    if (at('[data-talk-new]')) return needPage('talk').then(() => window.folioTalk.pick(), () => window.showToast('That didn’t load. Check your connection and try again.', 'error'));
    if (at('[data-talk-again]')) { document.getElementById('talk').dataset.html = ''; return draw(); }
    if (at('[data-dm-again]')) return load(true);
    if (at('[data-dm-allow]')) return allow('follows').catch((err) => window.showToast(err.message, 'error'));
    const f = at('[data-dm-follow]')?.dataset.dmFollow; if (f) return followMember(f, true).then(() => window.folioTalk?.refresh(f));
    const b = at('[data-block]'); if (b) block(b.dataset.block, b.dataset.on !== 'no', b.dataset.name || undefined);
  });
  return { load, on, open, close, route, draw, block, allow, rowOf, gateHtml, seeAll, mark, drop, finish, askBoth, rpc, why, nameOf, bothOwn: (u) => both.got.get(u) || [],
    chats: () => on() ? listed() : [], fresh: () => on() ? listed().filter(c => c.new).length : 0, status: () => D.known ? 'ready' : D.failed ? 'failed' : 'loading', who: () => on() && D.known ? D.who : null, blocked: () => D.blocked, ready: () => D.ready,
    // From the open conversation: it's on the screen, what was said last, or it's off their list.
    seen(u) { const c = chatWith(u); if (unread.delete(u)) keepMarks(); if (c?.new) { c.new = 0; noticesChanged(); } },
    said(u, name, last) { const c = chatWith(u) || { u }; Object.assign(c, { name, last, new: 0 }); D.chats = [c, ...D.chats.filter(x => x !== c)].sort((a, b) => b.last.id - a.last.id); remember('2'); noticesChanged(); },
    dropped(u) { D.chats = D.chats.filter(c => c.u !== u); if (talkWith === u) window.switchTab('inbox', { push: false }); redraw(); } };
})();
