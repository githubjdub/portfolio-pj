// ---- Bring a friend: a member's own invite link (?friend=CODE), and what someone who opens one sees ----
// The code goes along with the sign-up (01-boot.js). Once the new member has confirmed their email and added a first holding, the
// database gives both the same thing for their Foos (friend_grant). It arrives like any other gift (17c-gifts.js).
window.folioFriends = (() => {
  const HERE = 'folio_friend', MINE = 'folio_my_link', KEEP = 30 * 864e5, CODE = /^[a-hjkmnp-z2-9]{8}$/;
  const read = (k) => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } };
  const write = (k, v) => { try { if (v) localStorage.setItem(k, JSON.stringify(v)); else localStorage.removeItem(k); } catch { /* storage is off */ } };
  // invite: the code this visitor came with, { code, at }. real: the database knows it. out: nobody is signed in.
  // mine: this member's own link, { uid, code, joined, done, invited }.
  let invite = read(HERE), real = false, out = false, checking = false, mine = null, asking = null;
  const drop = () => { invite = null; real = false; write(HERE); }, ready = () => Boolean(mine && mine.uid === accountPlan.user?.id);

  // Noted, then taken out of the address, so an address copied from here doesn't pass on someone else's link.
  (() => {
    const q = new URLSearchParams(location.search), code = (q.get('friend') || '').trim().toLowerCase();
    if (CODE.test(code)) write(HERE, invite = { code, at: Date.now() });
    if (invite && !(CODE.test(invite.code) && Date.now() - invite.at < KEEP)) drop();
    if (!q.has('friend')) return;
    q.delete('friend');
    try { history.replaceState(null, '', `${location.pathname}${String(q) && `?${q}`}${location.hash}`); } catch { /* file:// previews */ }
  })();

  // Nothing is said about a friend until the database has confirmed the code.
  async function check() {
    if (!invite || real || checking || !supabaseClient) return; checking = true;
    const { data, error } = await supabaseClient.rpc('invite_ok', { p_code: invite.code }).then(r => r, (e) => ({ error: e }));
    checking = false; if (data) real = Boolean(invite); else if (!error) drop();
    paint(); window.folioFounding.mode();
  }
  // This member's own link. It never changes, so after the first time on a device it's there at once.
  function load(fresh = false) {
    const me = accountPlan.user?.id; if (!me || !supabaseClient) return Promise.resolve(null);
    if (!ready()) { const was = read(MINE); mine = was?.uid === me && CODE.test(was.code) ? was : null; }
    if (mine && !fresh) return Promise.resolve(mine);
    return asking ||= supabaseClient.rpc('bring_a_friend').then(({ data }) => {
      if (CODE.test(data?.code || '') && accountPlan.user?.id === me) {
        mine = { uid: me, code: data.code, joined: Number(data.joined) || 0, done: Number(data.done) || 0, invited: data.invited === true };
        write(MINE, { uid: me, code: mine.code, invited: mine.invited });
      }
      return ready() ? mine : null;
    }, () => ready() ? mine : null).finally(() => { asking = null; });
  }
  // Any address of Folio's with this member's code on it. Until the code is here, the address as it was.
  function on(address) {
    if (!ready()) return address;
    const url = new URL(address); url.searchParams.set('friend', mine.code); return url.href;
  }

  const phone = (size) => `<img src="avatar/items/one/hand-can_phone.webp?v=15" alt="" width="${size}" height="${size}" decoding="async" />`;
  function paint() {
    const came = out && real, ahead = came || ready() && mine.invited && !window.folioGifts.steps().some(s => s.id === 'holding' && s.done);
    document.querySelectorAll('[data-friend-card]').forEach(el => {
      el.classList.toggle('hidden', !came);
      if (came && !el.firstChild) el.innerHTML = `${phone(56)}<span><b>A friend invited you</b>Add your first stock and you both get a tin-can phone for your Foos.</span>`;
    });
    const add = document.getElementById('setup-friend'); add.classList.toggle('hidden', !ahead);
    if (ahead) add.innerHTML = `${phone(28)}<span>Your first one also gets you and your friend a <b>tin-can phone</b> each${came ? ', with a free account' : ''}.</span>`;
    document.querySelectorAll('[data-friend-show]').forEach(el => el.classList.toggle('!hidden', !ready()));
  }
  async function open() {
    if (!accountPlan.user) return window.openAuthModal('signup');
    try { await needPage('month'); } catch { return window.showToast('That couldn’t load. Check your connection and try again.', 'error'); }
    openBringFriend();
  }
  document.addEventListener('click', (e) => {
    if (e.target.closest?.('[data-friend-open]')) open(); else if (e.target.closest?.('[data-friend-card]')) window.openAuthModal('signup');
  });
  return {
    auth(user) {
      out = !user; if (user) drop();   // an invite is for new accounts, and the sign-up has already sent it along
      paint(); check(); if (user) load().then(() => { paint(); renderProfileBadges(); });
    },
    code: () => invite?.code || '', invited: () => real, ready, paint, load, on, open
  };
})();
