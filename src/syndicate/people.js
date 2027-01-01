// ---- The people: who is in it, who asks to join, what the others see of me, and the way out ----
const SYN_ROLES = {
  founder: ['Founder', 'Leads the syndicate and gives out the roles.'], lead: ['Co-lead', 'Can let people in, remove them and tidy up the chat.'],
  scout: ['Scout', 'Looks after the watchlist.'], member: ['Member', 'Can chat, pin and be on the board.']
};
const synFounder = (s) => SYN.nameOf(s.people.find(p => p.role === 'founder')?.u), synFull = (s) => s.people.length >= s.room;
// "Started it in December", "Joined in November 2026" once that's a while ago.
const synJoined = (s, p) => `${p.role === 'founder' && Date.parse(p.joined) - Date.parse(s.made) < 60e3 ? 'Started it' : 'Joined'} in ${fullMonth(p.joined.slice(0, 7))}${Date.now() - Date.parse(p.joined) > 300 * 864e5 ? ` ${p.joined.slice(0, 4)}` : ''}`;

function synPeopleHtml(s, all) {
  const n = s.people.length, row = (p) => `<li><button type="button" data-syn-person="${escapeHtml(p.u)}">${synFace(p.u)}<span><b>${synWho(p)}${p.me ? ' (you)' : ''}</b><small>${synJoined(s, p)}</small></span>${p.role === 'member' ? '' : `<i class="sy-role${p.role === 'founder' ? ' is-on' : ''}">${SYN_ROLES[p.role][0]}</i>`}</button></li>`;
  return `${all ? '' : `<div class="sy-hero">${crestHtml(s)}${synAbout(s.bio)}</div>`}${synOfferHtml(s)}${(s.asks || []).map(a => synAskHtml(s, a)).join('')}
    <div class="sy-h"><h2>${n > s.room ? synPeople(n) : `${n} of ${s.room} people`}</h2>${all ? '' : `<button type="button" data-syn="invite" class="btn">${lineIcon('link')}Invite</button>`}</div>
    <ul class="sy-people">${s.people.map(row).join('')}</ul>`;
}

// ---- Who asks to join ----
const synCard = (u, title, text, acts) => `<div class="sy-ask"><div>${synFace(u)}<div><b>${title}</b><p>${text}</p></div></div>${acts && `<div class="sy-acts">${acts}</div>`}</div>`;
function synAskHtml(s, a) {
  const full = synFull(s), founder = s.role === 'founder', by = a.by ? `Invited by ${a.by === accountPlan.username ? 'you' : escapeHtml(SYN.nameOf(a.by))}. ` : '', u = `data-u="${escapeHtml(a.u)}"`;
  const why = !full ? '' : s.room > 5 ? `All ${s.room} places are taken.` : founder ? 'It’s full. With Pro there’s room for 50.' : `It’s full. ${escapeHtml(synFounder(s))} can make room with Pro.`;
  return synCard(a.u, `${synWho(a)} asks to join`, `${by}${why}` || `@${escapeHtml(a.u)}`, `${!full ? synBtn(`data-syn="let-in" ${u}`, 'Let them in', true) : founder && s.room === 5 ? synBtn('data-page="membership"', 'Make room with Pro', true) : ''}${synBtn(`data-syn="not-now" ${u}`, 'Not now')}`);
}
let synBusy = false;
async function synAnswer(u, yes) {
  if (synBusy) return; synBusy = true;
  const a = (SYN.get().asks || []).find(x => x.u === u), name = a?.name || `@${u}`, { data, error } = await SYN.act('syndicate_let_in', { p_name: u, p_yes: yes }); synBusy = false;
  if (error) { if (error.message === 'gone') SYN.load(true); return synFailed(error); }
  window.showToast(data.missed ? `${name} can’t join right now. They’re in another syndicate by now, or their account changed.` : yes ? `${name} is in. Say hi in the chat.` : `Okay. ${name} can ask again in a week.`, data.missed || !yes ? 'info' : 'success');
}

// ---- Someone with Pro can lead, so there's room for more ----
// The founder has no Pro and it's full: a co-lead who has Pro offers to lead, and the founder says yes or not now. After a week without an
// answer, the co-lead can take over.
function synOfferHtml(s) {
  const o = s.offer, mine = Boolean(o) && o.u === accountPlan.username, founder = s.role === 'founder', name = o && escapeHtml(SYN.nameOf(o.u)), due = o && nearDay(o.due.slice(0, 10)), boss = escapeHtml(synFounder(s));
  if (o && founder) return synCard(o.u, `${name} offers to lead`, `${name} has Pro, so there’d be room for 50. You’d be a co-lead, and everything else stays.${o.ready ? ` It’s been a week, so ${name} can take over.` : ` Without an answer by ${due}, ${name} can take over.`}`, `${synBtn('data-syn="offer-yes"', 'Hand it over', true)}${synBtn('data-syn="offer-no"', 'Not now')}`);
  if (mine) return synCard(o.u, o.ready ? `${boss} hasn’t answered` : 'You offered to lead', o.ready ? `It’s been a week, so you can take over. ${boss} stays as a co-lead.` : `${boss} has until ${due} to answer.`, `${o.ready ? synBtn('data-syn="offer-take"', 'Lead the syndicate', true) : ''}${synBtn('data-syn="offer-back"', 'Take it back')}`);
  if (o) return synCard(o.u, `${name} offers to lead`, `${boss} has until ${due} to answer.`, '');
  if (s.role !== 'lead' || !s.pro || s.room > 5 || !synFull(s)) return '';
  return synCard(accountPlan.username, 'Room for 50, if you lead', s.offer_after ? `${boss} said not now. You can offer again on ${nearDay(s.offer_after.slice(0, 10))}.` : `You have Pro. ${boss} decides, and stays as a co-lead.`, s.offer_after ? '' : synBtn('data-syn="offer"', 'Offer to lead', true));
}
async function synOffer(act) {
  const o = SYN.get().offer, name = o ? SYN.nameOf(o.u) : '';
  if (act === 'offer-yes') return synHandTo(o.u);
  if (act === 'offer-take' && !await window.folioAsk({ title: 'Lead the syndicate?', body: `<p>You become the founder, and ${escapeHtml(synFounder(SYN.get()))} a co-lead. With your Pro there’s room for 50.</p>`, confirm: 'Lead it' })) return;
  const { error } = await SYN.act('syndicate_offer', { p_no: ['offer-no', 'offer-back'].includes(act) });
  if (error) return synFailed(error);
  window.showToast({ offer: `Sent. ${synFounder(SYN.get())} has a week to answer.`, 'offer-back': 'You took your offer back.', 'offer-no': `Okay. ${name} can offer again in 30 days.`, 'offer-take': 'You lead the syndicate now.' }[act], act === 'offer-take' ? 'success' : 'info');
}
async function synHandTo(u) {
  const s = SYN.get(), p = SYN.person(u); if (!p) return;
  const name = synWho(p), ok = await window.folioAsk({ title: `Hand the syndicate to ${name}?`, body: `<p>${name} becomes the founder, and you a co-lead. Everyone and everything stays.${p.pro && s.room === 5 ? ' With their Pro there’s room for 50.' : s.room > 5 && !p.pro ? ' Without Pro, new people and a new crest have to wait while there are more than 5 of you.' : ''} Only ${name} can hand it back.</p>`, confirm: 'Hand it over' });
  if (!ok) return;
  const { error } = await SYN.act('syndicate_hand_over', { p_name: u });
  if (error) return synFailed(error);
  window.showToast(`${SYN.nameOf(u)} leads the syndicate now. You’re a co-lead.`, 'success');
}

// ---- One of them: who they are, what they own if they show it, and what a lead can do ----
async function synPersonWindow(u) {
  const s = SYN.get(), p = SYN.person(u); if (!p) return window.openMember(u);   // they left, but what they wrote is still there
  const me = Boolean(p.me), may = !me && (s.role === 'founder' || (s.role === 'lead' && !['founder', 'lead'].includes(p.role))), shows = me ? s.share.own : p.own, name = synWho(p);
  const roles = s.role === 'founder' && !me ? `<h3>Role</h3><div class="fx-seg fx-seg-fill" role="group" aria-label="Role">${['member', 'scout', 'lead'].map(k => `<button type="button" data-role="${k}" aria-pressed="${p.role === k}">${SYN_ROLES[k][0]}</button>`).join('')}</div>` : '';
  const d = folioDialog(p.name || `@${p.u}`, `<div class="sy-who">${synFace(u, 'is-big')}<h2 class="mo-h">${name}${me ? ' (you)' : ''}</h2><p>${p.name ? `@${escapeHtml(u)}. ` : ''}${synJoined(s, p)}.</p></div>
    <p class="sy-says" data-says></p>${roles}<div data-own>${shows ? `<h3>${me ? 'What they see you own' : 'What they own'}</h3>${skeletonHtml('people', 3)}` : me ? '' : '<p class="sy-fine">They keep what they own to themselves.</p>'}</div>
    ${me ? '' : `<div class="mo-acts"><button type="button" data-do="page" class="btn">See their page</button>${window.folioDM.on() ? '<button type="button" data-do="talk" class="btn btn-main">Message</button>' : ''}</div>`}<p role="status" class="ck-say"></p>
    ${me ? '' : `<div class="sy-links">${s.role === 'founder' ? '<button type="button" data-do="hand" class="fx-link">Hand the syndicate over</button>' : ''}${may ? '<button type="button" data-do="remove" class="fx-link">Remove</button>' : ''}<button type="button" data-do="block" class="fx-link">Block</button></div>`}`, 'sy-win');
  const say = (k) => { d.querySelector('[data-says]').innerHTML = `<b>${SYN_ROLES[k][0]}.</b> ${SYN_ROLES[k][1]}`; }, status = d.querySelector('.ck-say'); say(p.role);
  d.addEventListener('click', async (e) => {
    const t = e.target.closest('[data-stock]')?.dataset.stock, role = e.target.closest('[data-role]')?.dataset.role, act = e.target.closest('[data-do]')?.dataset.do;
    if (t) { d.close(); return window.openStock(t); }
    if (role) {
      const all = [...d.querySelectorAll('[data-role]')], was = all.find(b => b.getAttribute('aria-pressed') === 'true').dataset.role, on = (k) => { all.forEach(b => b.setAttribute('aria-pressed', String(b.dataset.role === k))); say(k); };
      if (role === was) return; on(role); all.forEach(b => { b.disabled = true; }); status.textContent = '';
      const { error } = await SYN.act('syndicate_role', { p_name: u, p_role: role }); all.forEach(b => { b.disabled = false; });
      if (error) { on(was); status.textContent = SYN.why(error); }
      return;
    }
    if (!act) return; d.close();
    if (act === 'page') return window.openMember(u);
    if (act === 'talk') return window.folioDM.open(u);
    if (act === 'hand') return synHandTo(u);
    if (act === 'remove') return synRemove(u);
    if (await window.folioDM.block(u, true, SYN.nameOf(u))) synBlocked();
  });
  if (!shows) return;
  const { data } = await SYN.rpc('syndicate_holdings', { p_name: u }); if (!d.isConnected) return;
  const box = d.querySelector('[data-own]'), head = box.querySelector('h3').outerHTML, mix = data?.mix || [], most = Math.max(...mix.map(m => Number(m[1])), 1), both = me ? [] : mix.map(m => m[0]).filter(talkOwns);
  const rows = (n) => mix.slice(0, n).map(([t, w]) => `<li><button type="button" data-stock="${escapeHtml(t)}"><b>${escapeHtml(t)}</b><i class="sy-bar" aria-hidden="true"><i style="width:${Math.max(1.5, Number(w) / most * 100).toFixed(1)}%"></i></i><span>${Number(w) < 1 ? '<1' : Math.round(w)}%</span></button></li>`).join('');
  box.innerHTML = !data ? '<p class="sy-fine">What they own didn’t load. Try again in a moment.</p>' : !mix.length ? `${head}<p class="sy-fine">It shows up after the next market close.</p>`
    : `${head}<ul class="sy-own">${rows(8)}</ul>${mix.length > 8 ? `<button type="button" class="fx-link" data-all>See all ${mix.length}</button>` : ''}<p class="sy-fine">${both.length ? `You both own ${escapeHtml(andMore(both))}. ` : ''}In percent of ${me ? 'your' : 'their'} portfolio${data.as_of ? ` on ${nearDay(data.as_of)}` : ''}.</p>`;
  box.querySelector('[data-all]')?.addEventListener('click', (e) => { e.target.remove(); box.querySelector('ul').innerHTML = rows(mix.length); box.querySelector('ul button').focus({ preventScroll: true }); });
}
async function synRemove(u) {
  const name = escapeHtml(SYN.nameOf(u));
  if (!await window.folioAsk({ title: `Remove ${name}?`, body: '<p>They can’t open the syndicate anymore, and can’t come back with the link until you allow it in Settings. What they wrote stays.</p>', confirm: 'Remove', tone: 'danger' })) return;
  const was = SYN.nameOf(u), { error } = await SYN.act('syndicate_remove', { p_name: u });
  if (error) return synFailed(error);
  window.showToast(`${was} isn’t in the syndicate anymore.`, 'info');
}

// ---- What the others see of me ----
// All of it is off until they turn it on, and turning it off takes it away.
function synMineHtml(s) {
  const row = (k, title, text) => `<label class="sy-set"><span><b>${title}</b><small>${text}</small></span><input type="checkbox" role="switch" data-syn-share="${k}"${s.share[k] ? ' checked' : ''} class="fx-switch" /></label>`;
  return `<div class="sy-h"><h2>What they see of you</h2></div><p class="sy-p">Only you decide. Never a dollar amount.</p><div class="sy-sets">${row('return', 'My return', 'In percent, on the board')}${row('own', 'What I own', s.share.own && !s.own_at ? 'Shows after the next market close' : 'Names and percent of my portfolio')}${
    row('trades', 'New trades', 'The stock and the day, never how much')}${row('badges', 'Badges I earn', 'In the chat, when I get a new one')}</div><p class="sy-fine">From the portfolio on your profile. Stocks you hide there stay hidden here too.</p>`;
}
async function synShare(field, what = field.dataset.synShare, on = field.checked) {
  if (field) field.disabled = true;
  const { error } = await SYN.act('syndicate_share', { p_what: what, p_on: on });
  const now = document.querySelector(`[data-syn-share="${what}"]`); if (now) { now.disabled = false; now.checked = Boolean(SYN.get()?.share?.[what]); }
  if (error) return synFailed(error);
  window.showToast(!on ? 'They don’t see that anymore.' : { return: 'Your return goes on the board, in percent.', own: 'They see what you own, in percent.', trades: 'New trades show up in the chat.', badges: 'New badges show up in the chat.' }[what], on ? 'success' : 'info');
}

// ---- The last lines: the rules, and the way out ----
const synLastHtml = () => `<p class="sy-fine">House rules: talk and compare. Never pool money, trade as a group or charge to get in.</p><div class="sy-links"><button type="button" data-syn="report" class="fx-link">Report a problem</button><button type="button" data-syn="leave" class="fx-link">Leave the syndicate</button></div>`;
async function synLeave() {
  const s = SYN.get(), alone = s.people?.length === 1, said = { forget: false }, note = (e) => { if (e.target.name === 'sy-forget') said.forget = e.target.checked; };
  const text = s.closed ? 'It’s gone from your Inbox, and you can join or start another one.' : alone ? 'You’re the only one here, so the chat, the watchlist and the crest are deleted.'
    : `You won’t see the chat, the board or the watchlist anymore, and they won’t see anything new of yours.${s.role === 'founder' && s.next ? ` ${escapeHtml(SYN.nameOf(s.next))} leads it from then on.` : ''}`;
  document.addEventListener('input', note);
  const ok = await window.folioAsk({ title: `Leave ${escapeHtml(s.name)}?`, confirm: 'Leave', tone: 'danger', body: `<p>${text}</p>${alone ? '' : '<label class="flex items-center gap-2 mt-3 cursor-pointer"><input type="checkbox" name="sy-forget" /> Delete what I wrote, too</label>'}` });
  document.removeEventListener('input', note);
  if (!ok) return;
  const { error } = await SYN.act('syndicate_leave', { p_forget: said.forget });
  if (error) return synFailed(error);
  SYN.go('chat', { push: false }); window.showToast(`You left ${s.name}.`, 'info');
}

// A message, the whole syndicate, or an invite to one (code). Nobody in it is told, and the window says what the Folio team gets to see.
async function reportSyndicate({ message = null, code = '', name = SYN.get()?.name } = {}) {
  const said = { why: message ? 'spam' : 'money', note: '', block: false }, who = message && escapeHtml(SYN.nameOf(message.u));
  const opt = (k, l) => `<label class="flex items-center gap-2 py-1.5 cursor-pointer"><input type="radio" name="sy-why" value="${k}" ${k === said.why ? 'checked' : ''} /> ${l}</label>`;
  const note = (e) => { if (e.target.name === 'sy-why') said.why = e.target.value; else if (e.target.name === 'sy-note') said.note = e.target.value.trim(); else if (e.target.name === 'sy-block') said.block = e.target.checked; };
  document.addEventListener('input', note);
  const sees = message ? 'this message, and the name and description of the syndicate' : code ? 'its name and description' : 'its name and description, and the last 20 messages';
  const ok = await window.folioAsk({ title: message ? 'Report this message' : `Report ${escapeHtml(name || 'this syndicate')}`, confirm: 'Report', tone: 'danger',
    body: `<p>The Folio team sees ${sees}. Nobody in it learns that it was you.</p><div class="mt-2">${opt('money', 'Pools money, or asks for it')}${opt('scam', 'A scam, or promises returns')}${opt('spam', 'Spam or advertising')}${opt('abuse', 'Hateful or harassing')}${opt('other', 'Something else')}</div>
      <textarea name="sy-note" rows="2" maxlength="500" class="fx-input mt-2" aria-label="Anything we should know" placeholder="Anything we should know? (optional)"></textarea>
      ${message ? `<label class="flex items-center gap-2 mt-3 cursor-pointer"><input type="checkbox" name="sy-block" /> Block ${who} too</label>` : ''}` });
  document.removeEventListener('input', note);
  if (!ok) return;
  const { error } = await SYN.rpc('syndicate_report', { p_reason: said.why, p_note: said.note || null, p_message: message?.id ?? null, p_code: code || null });
  if (error) return synFailed(error);
  window.showToast('Thanks. The Folio team will take a look.', 'success');
  if (said.block && await window.folioDM.block(message.u, true, SYN.nameOf(message.u), true)) synBlocked();
}
// The chat comes back without what they wrote.
function synBlocked() { window.folioTalk.drop('#'); SYN.load(true); if (state.activeTab === 'syndicate') renderSyndicate(); }
