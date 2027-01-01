// =========================================================================
// AN OPEN CONVERSATION, at #/messages/<username>, and the chat of a syndicate. Loaded when someone opens one; the lists are in the Inbox
// (src/app/22d-messages.js and 22j-syndicate.js). What two people's conversation does its own way is in PAIR, below; for a syndicate, in group.js.
// The newest messages come first, older ones with a button. While it's open it asks for new ones every few seconds, less often when it's
// quiet. What someone sends shows at once. The database takes each message only once, by its key, so "Try again" never sends it twice.
// =========================================================================
const ROOM = '#';   // the syndicate's chat, among the conversations
const talks = new Map();   // username, or ROOM: what has been loaded and typed, kept while this tab is open
const talkNow = { shown: '', menu: 0, timer: 0 };   // shown: the one on the screen. menu: the message whose options are open, or 'page' for the person's
const deskTalk = window.matchMedia('(min-width:1024px)');
const newTalk = (u) => ({ u, way: u === ROOM ? GROUP : PAIR, name: window.folioDM.chats().find(c => c.u === u)?.name || null, own: {}, status: 'loading', gate: '', rows: [], more: false, older: false, asking: null, sending: [], flying: false, draft: '', share: null, say: '', below: false, lively: Date.now() });
const talkOf = (u) => { if (!talks.has(u)) talks.set(u, newTalk(u)); return talks.get(u); };
const talkName = (t) => t.u === ROOM ? window.folioSyndicate.get()?.name || 'Syndicate' : t.name || `@${t.u}`;
const talkHere = () => state.activeTab === 'inbox' ? talkWith : window.folioSyndicate.chatting() ? ROOM : '';   // the one on the screen
const talkOpen = (t) => talks.get(t.u) === t && talkHere() === t.u;
const PAIR = {
  // What the database calls it, and who it's with. gone: what deleting a message does.
  calls: { open: 'dm_open', say: 'dm_send', remove: 'dm_delete' }, to: (t) => ({ p_name: t.u }), gone: 'It’s gone for both of you.',
  title: (t) => `Conversation with ${talkName(t)}`,
  from: (m) => Boolean(m.me), who: (t) => talkName(t),   // messages from the same one are drawn as one stretch
  took(t, data) { Object.assign(t, { name: data.name || null, gate: data.gate }); },
  said: (t, m) => window.folioDM.said(t.u, t.name, { id: m.id, me: m.me, at: m.at, text: m.text?.slice(0, 160), share: m.share, gone: m.gone }),
  opened(t) { window.folioDM.seen(t.u); window.folioDM.askBoth([t.u]); },
  lost(t, error) { if (error.message !== 'self') return false; talks.delete(t.u); window.folioDM.dropped(t.u); return true; },   // an address with their own name
  gate: (t) => window.folioDM.gateHtml(t.gate, t.u, talkName(t)),
  stock: (t, m, traded) => talkOwns(m.share.t) && !(traded && m.me) ? `You own it${m.me ? '' : ' too'}.` : '',
  mayDelete: (t, m) => Boolean(m.me), goneText: () => 'Message deleted', care: () => '', start: () => '', note: () => '',
  report: (t, m) => reportTalk(t, m),
  none: (t) => `<div class="blank-note">${blankHtml({ pic: 'look', title: `@${t.u}`, text: t.say, label: 'Back to your Inbox', act: 'data-nav="inbox"' })}</div>`,
  intro: (t) => talkIntro(t),
  head(t) {
    const wide = deskTalk.matches, h = wide ? 'h2' : 'h1', who = escapeHtml(talkName(t)), open = talkNow.menu === 'page';
    const menu = open ? `<span role="menu" class="cm-menu cm-menu-left">${talkMenuBtn('person', 'See their page')}${t.rows.some(r => !r.me && !r.gone) ? talkMenuBtn('report', 'Report') : ''}${t.gate === 'blocked' ? '' : talkMenuBtn('block', 'Block')}${t.rows.length ? talkMenuBtn('forget', 'Delete conversation', TALK_RED) : ''}</span>` : '';
    return `<button type="button" data-tk="back" class="round-btn tk-back" aria-label="Back">${lineIcon('back')}</button>${pics.face(t.u, talkName(t))}
    <div class="tk-who"><${h}><button type="button" data-follow-open="${escapeHtml(t.u)}">${who}</button></${h}>${t.name ? `<p>@${escapeHtml(t.u)}</p>` : ''}</div>
    ${t.status === 'none' ? '' : `<span class="tk-page"><button type="button" data-tk="page" aria-haspopup="menu" aria-expanded="${open}" ${wide ? 'class="btn">Report or block' : `class="round-btn" aria-label="Report or block ${who}">${lineIcon('dots')}`}</button>${menu}</span>`}`;
  }
};

// ---- Asking for messages ----
// Puts what came back into the conversation. first: the newest ones or older ones, which know whether there are more.
function takeTalk(t, data, first) {
  const all = new Map(t.rows.map(r => [r.id, r])), newest = t.rows.at(-1)?.id || 0;
  (data.rows || []).forEach(r => all.set(r.id, r));
  // A message someone deleted leaves its place. A note is just gone: with another trade the same day, a new one has them both.
  (data.gone || []).forEach(id => { const r = all.get(id); if (r?.note) all.delete(id); else if (r && !r.gone) all.set(id, { id, u: r.u, name: r.name, me: r.me, at: r.at, gone: true }); });
  t.rows = [...all.values()].sort((a, b) => a.id - b.id);
  t.way.took(t, data); t.status = 'ready'; if (first) t.more = Boolean(data.more);
  const last = t.rows.at(-1), theirs = newest ? t.rows.filter(r => r.id > newest && !r.me) : [];
  if (last && (last.id > newest || last.gone)) t.way.said(t, last);
  if (theirs.length) { t.lively = Date.now(); t.below = !talkAtEnd(); talkSay(t, theirs.at(-1)); }
}
async function askTalk(t, older = false) {
  if (older ? t.older : t.asking || t.flying) return;
  const turn = {}, last = t.rows.at(-1)?.id; if (older) t.older = true; else t.asking = turn;
  if (older) drawTalk();
  const { data, error } = await window.folioDM.rpc(t.way.calls.open, { ...t.way.to(t), p_seen: !document.hidden, ...(older ? { p_before: t.rows[0].id } : last ? { p_after: last } : {}) });
  if (older) t.older = false; else if (t.asking !== turn) return; else t.asking = null;   // a message was sent meanwhile: its own answer has everything
  if (data) takeTalk(t, data, older || !last);
  else if (error?.code === 'P0001' && t.way.lost(t, error)) return;
  else if (error?.code === 'P0001') Object.assign(t, { status: 'none', say: error.hint });
  else if (t.status !== 'ready') t.status = 'failed';
  else if (older) window.showToast(window.folioDM.why(error), 'error');
  if (talkOpen(t)) drawTalk(older ? 'keep' : '');
}
function keepAsking() {
  clearTimeout(talkNow.timer);
  const t = talks.get(talkHere()); if (!t) { talkNow.shown = ''; return; }   // they left it: it asks again when they're back
  const quiet = Date.now() - t.lively;
  talkNow.timer = setTimeout(async () => { if (!document.hidden && talkOpen(t)) await askTalk(t); keepAsking(); }, quiet < 60e3 ? 5e3 : quiet < 600e3 ? 15e3 : 60e3);
}
document.addEventListener('visibilitychange', () => { const t = talks.get(talkHere()); if (!document.hidden && t) askTalk(t); });

// ---- Sending ----
const talkKey = () => crypto.randomUUID?.() || [...crypto.getRandomValues(new Uint8Array(16))].map((n, i) => ([4, 6, 8, 10].includes(i) ? '-' : '') + (i === 6 ? n & 15 | 64 : i === 8 ? n & 63 | 128 : n).toString(16).padStart(2, '0')).join('');
const TALK_GATES = new Set(['blocked', 'username', 'email', 'stopped', 'off', 'closed', 'follow', 'follow_back', 'wait']);
function sendTalk(t) {
  const text = t.draft.trim(), wrong = bioLinkProblem(text).replace(/^Bios/, 'Messages');
  if (!text && !t.share) return;
  if (wrong) { t.say = wrong; return drawTalk(); }
  t.sending.push({ key: talkKey(), text, share: t.share, state: 'going' });
  Object.assign(t, { draft: '', share: null, say: '', lively: Date.now() });
  drawTalk('end'); flyTalk(t);
}
// One at a time, so they arrive in the order they were written.
async function flyTalk(t) {
  if (t.flying) return;
  t.flying = true; t.asking = null;
  for (let m; (m = t.sending.find(x => x.state === 'going'));) {
    const { data, error } = await window.folioDM.rpc(t.way.calls.say, { ...t.way.to(t), p_body: m.text, p_share: m.share, p_key: m.key, p_after: t.rows.at(-1)?.id ?? null });
    if (talks.get(t.u) !== t) return;   // logged out meanwhile
    if (data) { t.sending = t.sending.filter(x => x !== m); takeTalk(t, data, !t.rows.length); }
    else if (error?.code === 'P0001') {   // not allowed: the words go back into the field, with the reason
      t.sending = t.sending.filter(x => x !== m); if (t.way.lost(t, error)) return;
      Object.assign(t, { draft: [m.text, t.draft].filter(Boolean).join('\n'), share: t.share || m.share }, TALK_GATES.has(error.message) ? { gate: error.message, say: '' } : { say: error.hint });
    } else m.state = 'failed';
    if (talkOpen(t)) drawTalk();
  }
  t.flying = false; keepAsking();
}

// ---- What it looks like ----
const talkClock = (iso) => new Date(iso).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
// "2:45 PM", "Yesterday, 2:45 PM", "Monday, 2:45 PM", "Dec 4, 2:45 PM".
function talkTime(iso) {
  const d = new Date(iso), day = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime(), ago = Math.round((day(new Date()) - day(d)) / 864e5);
  const date = ago === 1 ? 'Yesterday' : ago < 7 ? d.toLocaleDateString('en-US', { weekday: 'long' }) : d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', ...(d.getFullYear() === new Date().getFullYear() ? {} : { year: 'numeric' }) });
  return `${ago > 0 ? `${date}, ` : ''}${talkClock(iso)}`;
}
// Words that often come before a scam. Under such a message there's a quiet reminder. Talk about PayPal or a buy signal isn't one.
const TALK_CAREFUL = new RegExp(['\\b(text|message|msg|dm|add|contact|write|reach|chat|talk|move|join|find|hit|ping|call)\\b.{0,30}\\b(whats\\s?app|telegram|wechat)\\b', '\\b(me|us) on (signal|whats\\s?app|telegram|wechat)\\b', '\\b(t|wa)\\.me/',
  '\\b(send|pay|wire|transfer|lend|give) (me|us)\\b.{0,40}(\\$|\\b(money|cash|crypto|bitcoin|btc|eth|usdt|gift\\s?cards?|paypal|venmo|zelle|cash\\s?app)\\b)', '\\bguaranteed (returns?|profits?|income|gains?)\\b', '\\b(double|triple) your (money|investment)\\b',
  '\\b(seed|recovery) phrase\\b', '\\bwallet address\\b', '\\byour (password|(login|verification|security) code)\\b', '\\b(deposit|invest) (with|through) (me|us)\\b'].join('|'), 'i');
const talkOwns = (ticker) => computePortfolio(null, 'all').openHoldings.some(h => h.ticker.toUpperCase() === ticker);
const tickHtml = (t) => `<span class="fd-pic fd-tick${t.length > 4 ? ' is-long' : ''}" aria-hidden="true">${escapeHtml(t)}</span>`;
// A stock or a trade someone shared. Amounts are never part of it.
function talkCard(t, m) {
  const s = m.share, name = getMeta(s.t).name, traded = s.k === 'trade';
  const title = traded ? `${m.me ? 'You' : escapeHtml(t.way.who(t, m))} ${s.s === 'sell' ? 'sold' : 'bought'} ${escapeHtml(s.t)}` : escapeHtml(s.t);
  const note = [traded ? nearDay(s.d) : name && name !== s.t ? name : '', t.way.stock(t, m, traded)].filter(Boolean).join(' · ');
  return `<button type="button" data-feed-stock="${escapeHtml(s.t)}" class="tk-card">${tickHtml(s.t)}<span><b>${title}</b><small>${escapeHtml(note)}</small></span></button>`;
}
const talkMenuBtn = (act, label, tone = '') => `<button type="button" role="menuitem" data-tk="${act}" class="block w-full text-left hover:bg-slate-100 dark:hover:bg-slate-800 ${tone}">${label}</button>`, TALK_RED = 'text-rose-600 dark:text-rose-400';
function talkRowHtml(t, m, end, start) {
  const said = m.gone ? `<span class="tk-b is-gone">${escapeHtml(t.way.goneText(t, m))}</span>` : `${m.share ? talkCard(t, m) : ''}${m.text ? `<span class="tk-b">${richText(m.text)}</span>` : ''}`, open = talkNow.menu === m.id;
  const menu = m.gone || !m.id ? '' : `<span class="tk-do"><button type="button" data-tk="options" data-m="${m.id}" aria-haspopup="menu" aria-expanded="${open}" aria-label="Message options" class="round-btn">${lineIcon('dots')}</button>${open ? `<span role="menu" class="cm-menu${m.me ? ' cm-menu-left' : ''}"><small>${escapeHtml(talkTime(m.at))}</small>${m.text ? talkMenuBtn('copy', 'Copy') : ''}${t.way.mayDelete(t, m) ? talkMenuBtn('delete', 'Delete', TALK_RED) : ''}${m.me ? '' : talkMenuBtn('report-one', 'Report')}</span>` : ''}</span>`;
  const careful = m.me || m.gone ? '' : TALK_CAREFUL.test(m.text || '') ? 'Be careful. Never send money, passwords or codes to someone you only know online.' : t.way.care(m);
  const state = m.state === 'failed' ? `<p class="tk-state">Didn’t send. <button type="button" data-tk="again" data-key="${m.key}" class="fx-link">Try again</button> <button type="button" data-tk="drop" data-key="${m.key}" class="fx-link">Delete</button></p>`
    : careful ? `<p class="tk-care">${careful} <button type="button" data-tk="report-one" data-m="${m.id}" class="fx-link">Report</button></p>` : '';
  const head = start && !m.me ? t.way.start(t, m) : '';
  return `<li class="tk-m${m.me ? ' is-mine' : ''}${end ? ' is-end' : ''}${m.state === 'going' ? ' is-going' : ''}" data-row="${m.id || m.key}">${head || `<span class="sr-only">${m.me ? 'You' : escapeHtml(t.way.who(t, m))}:</span>`}<div class="tk-say">${said}</div>${menu}${state}</li>`;
}
function talkRowsHtml(t) {
  const now = new Date().toISOString(), all = [...t.rows, ...t.sending.map(m => ({ ...m, me: true, at: now }))], HOUR = 3600e3;
  const apart = (a, b) => !a || new Date(b.at) - new Date(a.at) > HOUR || new Date(a.at).toDateString() !== new Date(b.at).toDateString();
  const same = (a, b) => Boolean(a) && t.way.from(a) === t.way.from(b);
  return all.map((m, i) => { const was = all[i - 1], next = all[i + 1], new_ = apart(was, m) && !m.state; return `${new_ ? `<li class="tk-time">${escapeHtml(talkTime(m.at))}</li>` : ''}${m.note ? t.way.note(t, m) : talkRowHtml(t, m, !next || !same(m, next) || (apart(m, next) && !next.state), new_ || !same(was, m))}`; }).join('');
}
// Where a conversation starts: who it is, and what the two have in common.
function talkIntro(t) {
  const both = window.folioDM.bothOwn(t.u), mutual = ['ok', 'wait'].includes(t.gate);
  return `<div class="tk-intro">${avatarImg(t.u, 'tk-foo')}<b>${escapeHtml(talkName(t))}</b>${mutual || both.length ? `<p>${mutual ? 'You follow each other.' : ''}${both.length ? ` You both own ${escapeHtml(andMore(both))}.` : ''}</p>` : ''}
    <button type="button" data-follow-open="${escapeHtml(t.u)}" class="btn">See their page</button><small>Never send money to someone you only know online.</small></div>`;
}
const talkForm = () => `<form data-tk-form><div class="tk-extra"></div><div class="tk-line"><button type="button" data-tk="share" class="tk-round" aria-label="Share a stock or a trade" title="Share a stock or a trade">${lineIcon('plus')}</button>
  <textarea name="body" rows="1" maxlength="1000" class="tk-field"></textarea><button type="submit" class="tk-round is-send" aria-label="Send">${lineIcon('up')}</button></div></form>`;
// Above the field: what will be shared, and what's wrong with the message.
function talkExtra(t) {
  const s = t.share, left = 1000 - t.draft.length;
  return `${s ? `<div class="tk-pick">${tickHtml(s.t)}<span><b>${s.k === 'trade' ? `You ${s.s === 'sell' ? 'sold' : 'bought'} ${escapeHtml(s.t)}` : escapeHtml(s.t)}</b><small>${escapeHtml(s.k === 'trade' ? nearDay(s.d) : getMeta(s.t).name || '')}</small></span><button type="button" data-tk="unshare" class="round-btn" aria-label="Don’t share it">${lineIcon('x')}</button></div>` : ''}
    ${t.say ? `<p role="alert" class="tk-wrong">${escapeHtml(t.say)}</p>` : ''}${left <= 100 ? `<p class="tk-left">${left} left</p>` : ''}`;
}

// ---- Drawing it ----
// On a computer the messages scroll inside their card, on a phone they are the page.
const talkBox = () => document.getElementById(state.activeTab === 'syndicate' ? 'sy-talk' : 'talk');
const talkScroller = () => deskTalk.matches ? talkBox()?.querySelector('.tk-rows') : document.scrollingElement;
const talkAtEnd = () => { const s = talkScroller(); return !s || s.scrollHeight - s.scrollTop - s.clientHeight < 120; };
const talkToEnd = () => { const s = talkScroller(), t = talks.get(talkHere()); if (!s || !talkBox()) return; s.scrollTo({ top: s.scrollHeight, behavior: 'instant' }); if (t?.below) { t.below = false; talkBox().querySelector('.tk-new')?.remove(); } };
const talkPut = (el, html) => { if (el.was === html) return false; el.was = html; el.innerHTML = html; return true; };
function talkSay(t, m) { if (talkOpen(t)) { const el = talkBox()?.querySelector('[role="status"]'); if (el) el.textContent = m.note ? window.folioSyndicate.lastSaid(m) : `${t.way.who(t, m)}: ${m.text || (m.share ? m.share.t : '')}`; } }
// go: 'end' to go to the newest one, 'keep' to stay where they are while older ones come in above.
function drawTalk(go = '') {
  const t = talkOf(talkHere()), box = talkBox(); if (!box) return;
  const fresh = box.dataset.html !== 'talk' || talkNow.shown !== t.u;
  if (fresh) {
    talkNow.shown = t.u; talkNow.menu = 0; t.below = false; box.dataset.html = 'talk'; box.setAttribute('aria-label', t.way.title(t));
    box.innerHTML = '<header class="tk-head"></header><div class="tk-rows"></div><div class="tk-foot"></div><p role="status" class="sr-only"></p>';
  }
  const [head, rows, foot] = ['.tk-head', '.tk-rows', '.tk-foot'].map(s => box.querySelector(s)), end = fresh || go === 'end' || talkAtEnd(), s = talkScroller(), under = s.scrollHeight - s.scrollTop;
  keepFocus(() => talkPut(head, t.way.head(t)));
  keepFocus(() => talkPut(rows, t.status === 'loading' ? `<div class="tk-wait">${skeletonHtml('people', 3)}</div>`
    : t.status === 'failed' ? '<div class="tk-wait"><p>This conversation didn’t load. Check your connection.</p><button type="button" data-tk="reload" class="btn">Try again</button></div>'
    : t.status === 'none' ? t.way.none(t)
    : `${t.more ? `<div class="fd-more"><button type="button" data-tk="older" class="btn" ${t.older ? 'disabled' : ''}>${t.older ? 'Loading…' : 'Show earlier messages'}</button></div>` : t.way.intro(t)}<ol class="tk-list">${talkRowsHtml(t)}</ol>`));
  // The field stays the same one while they type.
  const off = t.status === 'none' || t.status === 'failed', gate = off ? '' : t.way.gate(t);
  if (off || gate) talkPut(foot, gate); else if (!foot.querySelector('form')) talkPut(foot, talkForm());
  const field = foot.querySelector('textarea');
  if (field) {
    field.placeholder = `Message ${talkName(t)}`; field.setAttribute('aria-label', field.placeholder); if (field.value !== t.draft) field.value = t.draft;
    talkPut(foot.querySelector('.tk-extra'), talkExtra(t)); foot.querySelector('.is-send').disabled = !t.draft.trim() && !t.share;
    if (go || fresh || !t.draft) growBox(field, 144);
  }
  if (go === 'keep') s.scrollTop = s.scrollHeight - under; else if (end) talkToEnd();
  if (t.below && !foot.querySelector('.tk-new')) foot.insertAdjacentHTML('afterbegin', '<button type="button" data-tk="end" class="btn tk-new">New message</button>');
  const m = box.querySelector('.tk-rows .cm-menu'); if (m && m.getBoundingClientRect().bottom > foot.getBoundingClientRect().top) m.classList.add('is-up');
}

// What someone presses and types, in either of the two places a conversation has: the Inbox, and the page of a syndicate.
function talkIn(box) {
  const rowOf = (el) => { const t = talks.get(talkHere()), id = Number(el.dataset.m || talkNow.menu); return t?.rows.find(r => r.id === id); };
  box.addEventListener('submit', (e) => { e.preventDefault(); sendTalk(talkOf(talkHere())); });
  box.addEventListener('input', (e) => {
    if (!e.target.matches('.tk-field')) return;
    const t = talkOf(talkHere()), end = talkAtEnd(); t.draft = e.target.value; t.lively = Date.now(); t.say = '';
    talkPut(box.querySelector('.tk-extra'), talkExtra(t)); box.querySelector('.is-send').disabled = !t.draft.trim() && !t.share; growBox(e.target, 144); if (end) talkToEnd();
  });
  // Enter sends on a computer. On a phone it starts a new line, and the button sends.
  box.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && e.target.matches('.tk-field') && !e.shiftKey && !e.isComposing && window.matchMedia('(pointer:fine)').matches) { e.preventDefault(); sendTalk(talkOf(talkHere())); }
    if (e.key === 'Escape' && talkNow.menu) { e.stopPropagation(); talkNow.menu = 0; drawTalk(); }
  });
  // The buttons beside the field don't take the keyboard away from it.
  // And no button in the chat does while they're writing: the phone's bottom bar would come back, everything would move, and the press would land next to the button.
  box.addEventListener('mousedown', (e) => { if (e.target.closest('.tk-foot button') || (e.target.closest('button') && document.activeElement?.classList.contains('tk-field'))) e.preventDefault(); });
  box.addEventListener('click', async (e) => {
    const D = window.folioDM, b = e.target.closest('[data-tk]'), t = talks.get(talkHere()); if (!t) return;
    // On a phone, a tap on a message shows its options.
    if (!b) { const own = !e.target.closest('a, button') && e.target.closest('.tk-say')?.parentElement.querySelector('[data-tk="options"]'); if (own && window.matchMedia('(hover:none)').matches) own.click(); return; }
    const act = b.dataset.tk, m = rowOf(b), sent = t.sending.find(x => x.key === b.dataset.key);
    if (act === 'options' || act === 'page') { const id = act === 'page' ? 'page' : m.id; talkNow.menu = talkNow.menu === id ? 0 : id; return drawTalk(); }
    if (talkNow.menu) { talkNow.menu = 0; drawTalk(); }
    if (act === 'back') return D.close();
    if (act === 'end') return talkToEnd();
    if (act === 'older') return askTalk(t, true);
    if (act === 'reload') { t.status = 'loading'; drawTalk(); return askTalk(t); }
    if (act === 'person') return window.openMember(t.u);
    if (act === 'share') return shareWindow(t);
    if (act === 'unshare') { t.share = null; return drawTalk(); }
    if (act === 'again') { sent.state = 'going'; drawTalk(); return flyTalk(t); }
    if (act === 'drop') { t.sending = t.sending.filter(x => x !== sent); return drawTalk(); }
    if (act === 'copy') return navigator.clipboard.writeText(m.text).then(() => window.showToast('Copied.'), () => window.showToast('Couldn’t copy it.', 'error'));
    if (act === 'block') return D.block(t.u, true, talkName(t));
    if (act === 'report') return t.way.report(t);
    if (act === 'report-one') return t.way.report(t, m);
    if (act === 'delete') {
      if (!await window.folioAsk({ title: 'Delete this message?', body: `<p>${t.way.gone}</p>`, confirm: 'Delete', tone: 'danger' })) return;
      const { error } = await D.rpc(t.way.calls.remove, { p_id: m.id }); if (error) return window.showToast(D.why(error), 'error');
      takeTalk(t, { rows: m.me ? [] : [{ ...m, text: '', share: null, gone: true, by: accountPlan.username }], gone: [m.id], name: t.name, gate: t.gate }); if (talkOpen(t)) drawTalk();
    }
    if (act === 'forget') {
      if (!await window.folioAsk({ title: 'Delete this conversation?', body: `<p>It’s gone from your Inbox. ${escapeHtml(talkName(t))} still has it on their side.</p>`, confirm: 'Delete', tone: 'danger' })) return;
      const { error } = await D.rpc('dm_forget', { p_name: t.u }); if (error) return window.showToast(D.why(error), 'error');
      talks.delete(t.u); D.dropped(t.u); window.showToast('Conversation deleted.');
    }
  });
}
talkIn(document.getElementById('talk'));
// A press anywhere else closes the options. (By the path: what was pressed may have been drawn anew by now.)
document.addEventListener('click', (e) => { if (talkNow.menu && !e.composedPath().some(x => x.matches?.('.cm-menu, [data-tk="page"], [data-tk="options"], .tk-say'))) { talkNow.menu = 0; if (talks.has(talkHere())) drawTalk(); } });
// Scrolled down to the newest one: the note about it goes.
document.addEventListener('scroll', () => { const t = talks.get(talkHere()); if (t?.below && talkAtEnd()) talkToEnd(); }, { capture: true, passive: true });
// A phone's keyboard covers the page instead of making it shorter, so the field moves up by as much as it covers.
const liftTalk = () => { const v = window.visualViewport; if (deskTalk.matches || !talkBox() || !talks.has(talkHere())) return; const end = talkAtEnd(); talkBox().style.setProperty('--kb', `${v.scale > 1.05 ? 0 : Math.max(0, Math.round(window.innerHeight - v.height - v.offsetTop))}px`); if (end) talkToEnd(); };
['resize', 'scroll'].forEach(on => window.visualViewport?.addEventListener(on, liftTalk));
deskTalk.addEventListener('change', () => { if (talkBox()?.dataset.html === 'talk' && talks.has(talkHere())) drawTalk('end'); });

window.folioTalk = {
  // Shows the open conversation. The first time, and when they come back to it, it asks for what's new.
  draw() {
    const t = talkOf(talkHere()), first = talkNow.shown !== t.u || talkBox().dataset.html !== 'talk';
    drawTalk(); t.way.opened(t);
    if (first) { if (t.status !== 'loading' || !t.asking) askTalk(t); keepAsking(); }
  },
  rest() { clearTimeout(talkNow.timer); talkNow.shown = ''; },
  forget() { this.rest(); talks.clear(); },
  drop(u) { talks.delete(u); if (talkNow.shown === u) this.rest(); },
  // Opened with a click: on a computer they can type right away.
  type() { if (deskTalk.matches) talkBox()?.querySelector('.tk-field')?.focus({ preventScroll: true }); },
  refresh(u) { const t = talks.get(u); if (t) { t.asking = null; t.gate = ''; askTalk(t); } },
  pick: pickPerson
};
