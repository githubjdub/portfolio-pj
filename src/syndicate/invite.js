// ---- Inviting friends, and the page a friend's invite opens ----
// One link for everyone in it, with their own friend code on it. It works until the founder or a co-lead makes a new one.
async function synInvite(fresh = false) {
  const s = SYN.get(), left = s.room - s.people.length, ask = s.entry === 'ask' || left < 1, share = typeof navigator.share === 'function', name = escapeHtml(s.name);
  const who = left < 1 ? `It’s full right now, with ${synPeople(s.people.length)}. Friends can use the link to ask, and get in once there’s room.` : s.entry === 'ask' ? `Anyone with the link can ask to join. ${SYN.leads() ? 'You or a co-lead decides' : 'The founder or a co-lead decides'}. There’s room for ${left} more.`
    : `Friends with the link can join right away. There’s room for ${left} more.`;
  const d = folioDialog('Invite friends', `<div class="sy-crest">${crestHtml(s)}</div><h2 class="mo-h">${fresh ? `${name} is ready` : 'Invite friends'}</h2><p class="mo-p">${who}</p>
    <div class="bf-link"><input type="text" readonly aria-label="The link" value="Getting the link…" class="fx-input" /><button type="button" data-do="copy" class="btn${share ? '' : ' btn-main'}" disabled>Copy</button></div>
    ${share ? '<button type="button" data-do="share" class="btn btn-main btn-md w-full mt-2" disabled>Send it to a friend</button>' : ''}<button type="button" data-do="save" class="btn btn-md w-full mt-2">Save a picture to go with it</button>
    <div class="sy-room">${s.room > 5 ? '' : s.role === 'founder' ? `<p class="sy-fine">${left < 1 ? '' : 'There’s room for 5 people. '}With Pro, yours has room for 50. <button type="button" data-page="membership" data-mo-close class="fx-link">See Pro</button></p>` : '<p class="sy-fine">There’s room for 5 people, or for 50 once the founder has Pro.</p>'}<p class="sy-fine" data-coins></p></div><p class="ck-say" role="status"></p>`, 'sy-win');
  const field = d.querySelector('input'), say = d.querySelector('.ck-say');
  d.addEventListener('click', async (e) => {
    if (e.target === field) field.select();
    const b = e.target.closest('[data-do]'), act = b?.dataset.do; if (!act) return; say.textContent = '';
    if (act === 'copy') {
      if (!await copyText(SYN.address())) { field.focus(); field.select(); say.textContent = 'This browser can’t copy it for you. The link is selected, so you can copy it yourself.'; return; }
      noteAction('invite'); b.textContent = 'Copied'; say.textContent = ''; setTimeout(() => { b.textContent = 'Copy'; }, 2200);
    }
    if (act === 'share') try { await navigator.share({ title: `Join ${s.name} on Folio`, text: `${ask ? 'Ask to join' : 'Join'} ${s.name}, my syndicate on Folio: a private chat, a friendly board and a shared watchlist. ${SYN_PLEDGE[0]}`, url: SYN.address() }); noteAction('invite'); }
    catch (err) { if (err?.name !== 'AbortError') say.textContent = 'Sharing was blocked. Copy the link instead.'; }
    if (act === 'save') try {
      b.disabled = true; const blob = await synPicture(s); if (!blob) throw new Error('no picture');
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'folio-syndicate.png'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000); say.textContent = 'Saved to your downloads.';
    } catch { say.textContent = 'The picture couldn’t be made in this browser.'; } finally { b.disabled = false; }
  });
  await window.folioFriends.load(); if (!d.isConnected) return;   // with it comes their friend code
  field.value = SYN.address().replace('https://', ''); d.querySelectorAll('[data-do]').forEach(b => { b.disabled = false; });
  const coins = window.folioFriends.coins(); d.querySelector('[data-coins]').textContent = coins ? `New to Folio? You each get ${fmtCount(coins)} Coins once they add their first stock.` : '';
}

// The picture for a group chat: the crest, the name, and what it is. No names of people, and the link isn't on it.
async function synPicture(s) {
  const W = 1200, H = 630, c = document.createElement('canvas'), x = c.getContext('2d'); c.width = W; c.height = H;
  await document.fonts?.ready; const { font, text, fit } = canvasPen(x), sky = x.createLinearGradient(0, 0, W, H);
  sky.addColorStop(0, '#0b1220'); sky.addColorStop(.55, '#0f1a2b'); sky.addColorStop(1, '#07101c'); x.fillStyle = sky; x.fillRect(0, 0, W, H);
  // The crest, 300 wide on the left, the way it's drawn on the page (crestHtml).
  const shape = new Path2D(crestPart('shape', s.shape)), k = 300 / 48; x.save(); x.translate(76, 140); x.scale(k, k); x.fillStyle = crestPart('color', s.color); x.fill(shape);
  x.strokeStyle = 'rgba(255,255,255,.16)'; x.lineWidth = .6; x.stroke(shape);   // dark crests stand out from the background
  x.save(); x.translate(24, 24); x.scale(.84, .84); x.translate(-24, -24); x.strokeStyle = 'rgba(255,255,255,.38)'; x.lineWidth = 1.5; x.stroke(shape); x.restore();
  x.translate(11.5, 11); x.scale(1.04, 1.04); x.strokeStyle = '#fff'; x.lineWidth = 1.9; x.lineCap = x.lineJoin = 'round'; x.stroke(new Path2D(crestPart('symbol', s.symbol))); x.restore();
  const left = 440, wide = W - left - 72;
  font(600, 28); text('Syndicate on Folio', left, 196, '#94a3b8'); let size = 72; font(800, size); while (size > 46 && x.measureText(s.name).width > wide) font(800, size -= 2); text(fit(s.name, wide), left - 2, 276, '#fff');
  font(500, 30); text('A private chat, a friendly board and', left, 340, '#cbd5e1'); text('a shared watchlist for friends.', left, 382, '#cbd5e1');
  font(700, 27); const said = x.measureText(SYN_PLEDGE[0]).width; text(SYN_PLEDGE[0], left, 448, '#6ee7b7'); font(500, 27); text('Everyone invests on their own.', left + said + 9, 448, '#cbd5e1');
  const logo = await logoImg().catch(() => null); if (logo) x.drawImage(logo, left, 514, 44, 44); font(700, 28); text(SHARE_SITE, left + (logo ? 58 : 0), 546, '#e2e8f0');
  return new Promise(ok => c.toBlob(ok, 'image/png'));
}

// ---- What a friend sees ----
// Who asked them, what it is, and the rules. Joining is always their own press on the button, after they've read those.
const synCame = { key: '', data: null, busy: false, missing: false, going: false, say: '' };
async function loadSynPeek(force = false) {
  const l = SYN.link(), key = [l.code, accountPlan.user?.id, accountPlan.username].join('|');
  if (!supabaseClient || (!accountPlan.user && planPending() && maybeSignedIn()) || (!force && synCame.key === key)) return;
  Object.assign(synCame, { key, data: null, busy: true, missing: false, say: '' });
  const { data, error } = await SYN.rpc('syndicate_peek', { p_code: l.code, p_friend: l.friend || null });
  if (synCame.key !== key) return;
  Object.assign(synCame, { data, busy: false, missing: error?.code === 'PGRST202' });
  if (state.activeTab === 'syndicate') renderSyndicate();
}
function drawSynJoin() {
  loadSynPeek();
  const d = synCame.data;
  putHtml('syndicate', synCame.missing ? synMissing() : d ? d.state === 'gone' ? synJoinGone() : synJoinHtml(d) : synCame.busy || !synCame.key ? synLoading() : synBlank(fooPic('quiet'), 'Your invite didn’t load', '<p>Check your connection.</p>', synBtn('data-syn="join-again"', 'Try again', true)));
}
const synJoinGone = () => synBlank(fooPic('quiet'), 'This invite doesn’t work anymore', '<p>Ask your friend for a new link. Theirs may have changed.</p>', `${synBtn('data-syn="not-join"', 'Okay', true)}${synBtn('data-syn="paste"', 'I have another link')}`);
function synJoinHtml(d) {
  const name = escapeHtml(d.name), by = d.by && escapeHtml(d.by.name || `@${d.by.u}`), inside = Boolean(accountPlan.user), full = d.state === 'full', ask = full || d.entry === 'ask', left = d.room - d.people, coins = window.folioFriends.coins();
  const stop = !inside ? '' : d.mine === 'other' ? `You’re in ${escapeHtml(d.other)}, and you can be in one syndicate at a time.` : d.mine === 'no' ? 'You can’t join this one right now. Whoever leads it has to let you back in.' : d.mine === 'declined' ? `They said not now. You can ask again on ${nearDay(d.again.slice(0, 10))}.` : '';
  const gate = inside && !stop && d.ready !== 'ok' ? window.folioDM.gateHtml(d.ready) : '', can = inside && !stop && !gate;
  const foot = !inside ? `${synBtn('data-syn="signup"', ask ? 'Ask to join with a free account' : 'Join with a free account', true)}<button type="button" data-syn="login" class="btn">I have an account</button>${coins ? `<p class="sy-fine">${by ? `You and ${by}` : 'You and your friend'} each get ${fmtCount(coins)} Coins once you add your first stock.</p>` : ''}`
    : can ? `<p role="alert" class="ck-say">${escapeHtml(synCame.say)}</p><button type="button" data-syn="join" class="btn btn-main"${synCame.going ? ' disabled' : ''}>${ask ? 'Agree and ask to join' : 'Agree and join'}</button>${synBtn('data-syn="not-join"', 'Not now')}`
      : `${gate}${stop ? `<p class="sy-say">${stop}</p>` : ''}${d.mine === 'other' ? synBtn('data-syn="not-join"', `Stay in ${escapeHtml(d.other)}`, true) : synBtn('data-syn="not-join"', 'Not now')}`;
  return `<div class="sy-flow is-join"><div class="sy-body"><div class="sy-preview">${crestHtml(d)}<h1>${by ? `${by} asked you to join ${name}` : `You’re invited to ${name}`}</h1><p>${synPeople(d.people)}${full ? ', and no room right now' : `, with room for ${left} more`}.${can && ask ? ` ${full ? 'You can ask, and get in once there’s room.' : 'The founder or a co-lead says yes first.'}` : ''}</p>${synAbout(d.bio)}</div>
    ${synList(SYN_POINTS)}${inside ? `<h2>Three house rules</h2>${synList(SYN_RULES)}<div class="sy-links"><button type="button" data-syn="report-invite" class="fx-link">Report this invite</button></div>` : ''}</div><footer>${foot}</footer></div>`;
}
async function synJoin() {
  if (synCame.going) return; const l = SYN.link(), name = synCame.data.name;
  synCame.going = true; synCame.say = ''; drawSynJoin();
  const { data, error } = await SYN.act('syndicate_join', { p_code: l.code, p_friend: l.friend || null, p_agree: true });
  synCame.going = false;
  if (error) { synCame.say = SYN.why(error); if (['gone', 'other', 'no', 'declined'].includes(error.message)) loadSynPeek(true); return renderSyndicate(); }
  SYN.forgetLink(); synCame.key = ''; SYN.go('chat', { push: false });
  window.showToast(data.people ? `You’re in ${name}. Say hi to everyone.` : `You asked to join ${name}.`, 'success');
}
function synNotJoin() { const mine = SYN.open(); SYN.forgetLink(); synCame.key = ''; if (mine) SYN.go('chat', { push: false }); else window.switchTab(accountPlan.user ? 'inbox' : 'home'); }
