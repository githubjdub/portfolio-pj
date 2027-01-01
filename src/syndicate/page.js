// =========================================================================
// THE PAGE OF A SYNDICATE, at #/syndicate. Loaded when someone opens it, together with src/talk, which draws its chat.
// On a phone it shows one part at a time: chat, board, watchlist or people. On a computer it shows all of them: the chat with the people
// under it, and the rest beside it. Starting one (start.js) and an invite (invite.js) are pages of their own.
// Whatever changes something goes through SYN.act(): it takes the database's answer, and the page is drawn again with it.
// =========================================================================
const SYN = window.folioSyndicate, synDesk = window.matchMedia('(min-width:1024px)');
const synWho = (p) => escapeHtml(p.name || `@${p.u}`), synEl = (id) => document.getElementById(id);
const synPeople = (n) => `${fmtCount(n)} ${n === 1 ? 'person' : 'people'}`;
const synFace = (u, cls = '') => `<span class="sy-face${cls && ` ${cls}`}">${avatarImg(u, 'w-full h-full')}</span>`;
const synTile = (icon) => `<span class="fd-pic fd-tile">${lineIcon(icon)}</span>`;
const synFailed = (error) => window.showToast(SYN.why(error), 'error');

// ---- What it is ----
const SYN_POINTS = [
  ['talk', 'A chat just for you', 'Ask, share an idea, celebrate a first dividend.'],
  ['trend', 'A friendly board', 'Your returns in percent, next to the S&P 500.'],
  ['pin', 'One shared watchlist', 'What you’re all watching, and why.'],
  ['lock', 'You choose what they see', 'They see your username and your Foo. Nothing else is shared until you turn it on, and never a dollar amount.']
];
// Everyone agrees to these before they start or join one.
const SYN_RULES = [
  ['talk', 'We talk and compare', 'Ideas, questions and results. Nobody here is anyone’s adviser.'],
  ['purse', 'We never pool money', 'Everyone decides, buys and sells for themselves, in their own account.'],
  ['nopay', 'Nobody pays to get in', 'No fees, no paid tips and no promised returns.']
];
const synList = (rows) => `<ul class="sy-list">${rows.map(([icon, title, text]) => `<li>${synTile(icon)}<div><b>${escapeHtml(title)}</b><p>${escapeHtml(text)}</p></div></li>`).join('')}</ul>`;

// ---- Drawing it ----
const SYN_FRAME = `<div class="sy">
  <div class="sy-main">
    <div class="sy-card"><div class="sy-top"><header id="sy-head"></header><div id="sy-tabs" role="group" aria-label="Parts of your syndicate"></div><div id="sy-note"></div></div><section id="sy-talk"></section></div>
    <section id="sy-people" aria-label="People"></section>
  </div>
  <div class="sy-side"><section id="sy-board" aria-label="Board"></section><section id="sy-watch" aria-label="Watchlist"></section><section id="sy-mine" aria-label="What the others see of you"></section><div id="sy-last"></div></div>
</div>`;
let synAt = '';   // the part that was drawn last

function renderSyndicate() {
  SYN.load();
  const box = synEl('syndicate'), view = SYN.view(), root = document.documentElement, part = Object.hasOwn(SYN_PARTS, synPart) ? synPart : 'chat';
  const room = view === 'main' ? part : view === 'join' || (view === 'start' && SYN.get().ready === 'ok') ? view : '';   // what a phone leaves out around it, in styles.css
  if (room) root.dataset.room = room; else delete root.dataset.room;
  if (box.dataset.view !== view) { box.dataset.view = view; synAt = ''; }
  if (view !== 'main') window.folioTalk.rest();
  if (view === 'main') return drawSyn(box, part);
  if (view === 'start') return drawSynStart(box);
  if (view === 'join') return drawSynJoin(box);
  putHtml('syndicate', { missing: synMissing, loading: synLoading, failed: synDown, closed: synClosed, asked: synAsked, about: synIntro }[view]());
}

function drawSyn(box, part) {
  if (box.dataset.html !== 'main') { box.innerHTML = SYN_FRAME; box.dataset.html = 'main'; talkIn(synEl('sy-talk')); }
  const s = SYN.get(), all = synDesk.matches, put = (id, html) => talkPut(synEl(id), html);
  keepFocus(() => {
    put('sy-head', synHead(s, all)); put('sy-tabs', all ? '' : synTabs(s, part)); put('sy-note', all || part === 'chat' ? synNote(s) : '');
    if (all || part === 'people') { put('sy-people', synPeopleHtml(s, all)); put('sy-mine', synMineHtml(s)); put('sy-last', synLastHtml(s)); }
    if (all || part === 'watchlist') drawSynWatch(s);
  });
  if (all || part === 'board') drawSynBoard();
  if (SYN.chatting()) window.folioTalk.draw(); else window.folioTalk.rest();
  if (all || part === 'chat' || part === 'people') SYN.sawAsks();   // the line over the chat says it too
  if (synAt !== part) {   // on a computer everything is there already, so another part only comes into view
    const from = synAt; synAt = part;
    if (all && (from || part !== 'chat')) requestAnimationFrame(() => synEl({ chat: 'sy-head', board: 'sy-board', watchlist: 'sy-watch', people: 'sy-people' }[part])?.scrollIntoView({ block: part === 'people' ? 'start' : 'nearest', behavior: from && !matchMedia('(prefers-reduced-motion: reduce)').matches ? 'smooth' : 'auto' }));
  }
}
synDesk.addEventListener('change', () => { if (state.activeTab === 'syndicate') updateAll(); });

// The name on top, with the description on a computer. On a phone that's on top of the chat and of People.
function synHead(s, all) {
  const name = escapeHtml(s.name), tool = (cls) => `<button type="button" data-syn="settings" class="${cls}" aria-label="Settings" title="Settings">${lineIcon('mix')}</button>`;
  if (all) return `${crestHtml(s)}<div class="sy-name"><h1>${name}</h1>${synAbout(s.bio)}</div><button type="button" data-syn="invite" class="btn">${lineIcon('link')}Invite</button>${tool('btn sy-tool')}`;
  return `<button type="button" data-nav="${history.state?.n > 0 ? 'back' : 'inbox'}" class="round-btn" aria-label="Back">${lineIcon('back')}</button>${crestHtml(s)}<div class="sy-name"><h1>${name}</h1><p>${synPeople(s.people.length)}, invite only</p></div>${tool('round-btn')}`;
}
function synTabs(s, part) {
  const n = (s.asks?.length || 0) + (s.offer && s.role === 'founder' ? 1 : 0);   // waiting for an answer
  return `<div class="pills">${Object.entries(SYN_PARTS).map(([k, label]) => `<button type="button" data-syn-part="${k}" aria-pressed="${k === part}">${label}${k === 'people' && n ? `<i class="nav-count" role="img" aria-label="${n} waiting for your answer">${n}</i>` : ''}</button>`).join('')}</div>`;
}
// One line over the chat, for the one thing that waits for them.
function synNote(s) {
  const line = (pic, text, act, label) => `<div class="sy-strip">${pic}<p>${text}</p><button type="button" ${act} class="btn">${label}</button></div>`, asks = s.asks || [];
  if (s.offer && s.role === 'founder') return line(synFace(s.offer.u), `<b>${escapeHtml(SYN.nameOf(s.offer.u))}</b> offers to lead`, 'data-syn-part="people"', 'Answer');
  if (asks.length) return line(synFace(asks[0].u), `<b>${synWho(asks[0])}</b> ${asks.length > 1 ? `and ${asks.length - 1} more ask` : 'asks'} to join`, 'data-syn-part="people"', 'Answer');
  if (synEnded(s) && s.role === 'founder' && !synKnows()) return line(synTile('lock'), 'Your Pro has ended. Everyone stays.', 'data-syn="ended"', 'What changes');
  return '';
}

// ---- When there's nothing of theirs to show ----
const synBlank = (pic, title, body, acts = '') => `<div class="sy-page">${pic}<h1>${title}</h1>${body}${acts && `<div class="sy-acts">${acts}</div>`}</div>`;
const synBtn = (attrs, label, main = false) => `<button type="button" ${attrs} class="btn${main ? ' btn-main' : ''}">${label}</button>`;
const synMissing = () => synBlank(fooPic('quiet'), 'Syndicates aren’t here yet', '<p>They’re on their way. Your messages work as always.</p>', synBtn('data-nav="inbox"', 'Back to your Inbox'));
const synLoading = () => `<div class="sy-page">${skeletonHtml('people', 4)}</div>`;
const synDown = () => synBlank(fooPic('quiet'), 'That didn’t load', '<p>Check your connection.</p>', synBtn('data-syn="again"', 'Try again', true));
function synClosed() {
  const s = SYN.get();
  return synBlank(crestHtml(s), `The Folio team closed ${escapeHtml(s.name)}`, '<p>It didn’t follow the house rules, so nobody can open it anymore. If you think that’s a mistake, tell us.</p>', `${synBtn('data-syn="leave"', 'Leave it', true)}${synBtn('data-feedback', 'Contact us')}`);
}
// They asked to join, and the answer isn't in yet, or it was "not now".
function synAsked() {
  const a = SYN.get().asked, name = escapeHtml(a.name), again = a.declined && new Date(Date.parse(a.declined) + 7 * 864e5).toISOString().slice(0, 10);
  return a.declined ? synBlank(crestHtml(a), `${name} said not now`, `<p>You can ask again ${again <= TODAY_STR ? 'with the link you got' : `from ${nearDay(again)}`}, or start a syndicate of your own.</p>`, synBtn('data-syn-part="start"', 'Start a syndicate', true))
    : synBlank(crestHtml(a), `You asked to join ${name}`, `<p>The founder or a co-lead answers. You’ll see it in your Inbox.</p>`, synBtn('data-syn="unask"', 'Take it back'));
}
function synIntro() {
  const s = SYN.get(), barred = Boolean(s?.barred);
  return `<div class="sy-page is-wide">${fooPic('friends')}<h1>Compare notes with friends</h1><p>A syndicate is a small private group for talking about investing.</p>${synList(SYN_POINTS)}
    ${barred ? `<p class="sy-say">The Folio team closed a syndicate you led, so you can’t start another one. You can still join a friend’s.</p>` : ''}
    <div class="sy-acts">${!s ? synBtn('data-syn="signup"', 'Create a free account', true) : barred ? synBtn('data-feedback', 'Contact us') : synBtn('data-syn-part="start"', 'Start a syndicate', true)}${synBtn('data-syn="paste"', 'I have a link')}</div>
    <p class="sy-fine">Free, with room for 5 people. With Pro there’s room for 50. ${SYN_PLEDGE}</p></div>`;
}
// The house rules, for whoever wants to read them before starting one or while they're in one.
const synRules = () => folioDialog('House rules', `<h2 class="mo-h">House rules</h2>${synList(SYN_RULES)}<p class="sy-fine">Someone breaking a rule? Report it, and the Folio team takes a look. A syndicate that breaks them gets closed.</p><div class="mo-acts"><button type="button" data-mo-close class="btn btn-main btn-md">Got it</button></div>`, 'sy-win');
// "I have a link": for a link that was sent as text, or to another device.
async function synPaste() {
  const d = folioDialog('Your invite', `<h2 class="mo-h">Your invite</h2><p class="mo-p">Paste the link your friend sent you.</p><form class="bf-link"><input type="text" class="fx-input" aria-label="The link" placeholder="${SHARE_SITE}/join/…" autocomplete="off" autocapitalize="none" spellcheck="false" /><button type="submit" class="btn btn-main">Open</button></form><p role="alert" class="ck-say"></p>`, 'sy-win');
  const field = d.querySelector('input'); field.focus();
  d.querySelector('form').addEventListener('submit', (e) => { e.preventDefault(); if (SYN.came(field.value)) { d.close(); SYN.go('join'); } else d.querySelector('.ck-say').textContent = 'That isn’t an invite to a syndicate. Copy the whole link and try again.'; });
}

// ---- What they press ----
const SYN_DOES = {
  again: () => SYN.load(true), rules: () => synRules(), paste: () => synPaste(), invite: () => synInvite(), settings: () => synSettings(), ended: () => synEndedWindow(), leave: () => synLeave(), report: () => reportSyndicate(),
  'let-in': (b) => synAnswer(b.dataset.u, true), 'not-now': (b) => synAnswer(b.dataset.u, false), unask: () => SYN.act('syndicate_unask').then(({ error }) => error && synFailed(error)),
  ...Object.fromEntries(['offer', 'offer-yes', 'offer-no', 'offer-back', 'offer-take'].map(k => [k, () => synOffer(k)])),
  'show-return': () => synShare(null, 'return', true), 'board-again': () => loadSynBoard(true),
  pin: () => { if (synPin.add) return synPinShut(); synPin.add = 'find'; drawSynWatch(SYN.get()); }, 'pin-off': (b) => synPinOff(Number(b.dataset.id)),
  'pin-why': (b) => { const p = SYN.get().pins.find(x => x.id === Number(b.dataset.id)); if (!p) return; Object.assign(synPin, { add: 'why', pick: p, why: p.why || '' }); drawSynWatch(SYN.get()); synEl('sy-add').scrollIntoView({ block: 'nearest' }); },
  'start-back': () => synStartBack(), join: () => synJoin(), 'not-join': () => synNotJoin(), 'join-again': () => loadSynPeek(true), signup: () => window.openAuthModal('signup'), login: () => window.openAuthModal('login'), 'report-invite': () => reportSyndicate({ code: SYN.code(), name: synCame.data.name })
};
synEl('syndicate').addEventListener('click', (e) => {
  const at = (sel) => e.target.closest(sel), b = at('[data-syn]'), person = at('[data-syn-person]')?.dataset.synPerson, stock = at('[data-feed-stock]')?.dataset.feedStock, member = at('[data-ci-member]'), span = at('[data-syn-span]')?.dataset.synSpan, own = at('[data-syn-own]')?.dataset.synOwn;
  if (b) return SYN_DOES[b.dataset.syn]?.(b);
  if (person) return synPersonWindow(person);
  if (stock) return window.openStock(stock);
  if (member) return window.folioCI.openMember(member.dataset.ciMember, member.dataset.ciName);
  if (span) { synBoard.span = span; return drawSynBoard(); }
  if (own) { Object.assign(synPin, { add: 'why', pick: { kind: 'stock', key: own }, why: '' }); drawSynWatch(SYN.get()); }
});
synEl('syndicate').addEventListener('submit', (e) => { if (e.target.closest('#sy-add')) { e.preventDefault(); synPinSave(e.target); } });
synEl('syndicate').addEventListener('change', (e) => { if (e.target.dataset.synShare) synShare(e.target); });
