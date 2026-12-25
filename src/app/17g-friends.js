// ---- Bring a friend: a member's own invite link (?friend=CODE), and what someone who opens one sees ----
// The code goes along with the sign-up (01-boot.js). Once the new member has confirmed their email and added a first holding, the
// database gives both of them Coins, and a tin-can phone the first time (friend_settle). It arrives like any other gift (17c-gifts.js).
// How many Coins is set in Studio. Until the database says so, only the phone is mentioned.
window.folioFriends = (() => {
  const HERE = 'folio_friend', MINE = 'folio_my_link', DAY = 864e5, KEEP = 30 * DAY, CODE = /^[a-hjkmnp-z2-9]{8}$/;
  const read = (k) => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } };
  const write = (k, v) => { try { if (v) localStorage.setItem(k, JSON.stringify(v)); else localStorage.removeItem(k); } catch { /* storage is off */ } };
  // invite: the code this visitor came with, { code, at }. real: the database knows it. out: nobody is signed in.
  // mine: this member's own link, what a friend is worth now (coins, for most friends a week), and how it's going: friends who joined,
  // friends who are done, the Coins they earned, and how many count for this week. per: a month, until the database says a week.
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

  // Nothing is said about a friend until the database has confirmed the code and what it's worth.
  async function check() {
    if (!invite || real || checking || !supabaseClient) return; checking = true;
    const [{ data, error }] = await Promise.all([supabaseClient.rpc('invite_ok', { p_code: invite.code }).then(r => r, (e) => ({ error: e })), window.folioFounding.load()]);
    checking = false; if (data) real = Boolean(invite); else if (!error) drop();
    paint(); window.folioFounding.mode();
  }
  // What each side gets for a new friend. Members hear it with their link, visitors with the other offers.
  const coins = () => accountPlan.user ? ready() && mine.coins || 0 : window.folioFounding.friend()?.coins || 0;
  const gets = () => `${coins() ? `${fmtCount(coins())} Coins and ` : ''}a <span class="whitespace-nowrap">tin-can phone</span>`;
  // This member's own link. It never changes, so after the first time on a device it's there at once. The rest is asked again once a day.
  function load(fresh = false) {
    const me = accountPlan.user?.id; if (!me || !supabaseClient) return Promise.resolve(null);
    if (!ready()) { const was = read(MINE); mine = was?.uid === me && CODE.test(was.code) ? was : null; }
    if (mine && !fresh && Date.now() - mine.at < DAY) return Promise.resolve(mine);
    return asking ||= supabaseClient.rpc('bring_a_friend').then(({ data }) => {
      if (CODE.test(data?.code || '') && accountPlan.user?.id === me) {
        const n = (k) => Number(data[k]) || 0, per = data.per === 'week' ? 'week' : 'month', keep = { uid: me, code: data.code, invited: data.invited === true, coins: n('coins'), most: n('most'), per, at: Date.now() };
        write(MINE, keep); mine = { ...keep, joined: n('joined'), done: n('done'), earned: n('earned'), used: n(per) };
      }
      return ready() ? mine : null;
    }, () => ready() ? mine : null).finally(() => { asking = null; });
  }
  // Any address of Folio's with this member's code on it. Until the code is here, the address as it was.
  function on(address) {
    if (!ready()) return address;
    const url = new URL(address); url.searchParams.set('friend', mine.code); return url.href;
  }

  const phone = (size) => `<img src="avatar/items/one/hand-can_phone.webp?v=16" alt="" width="${size}" height="${size}" decoding="async" />`;
  function paint() {
    const came = out && real, ahead = came || ready() && mine.invited && !window.folioGifts.steps().some(s => s.id === 'holding' && s.done);
    document.querySelectorAll('[data-friend-card]').forEach(el => {
      el.classList.toggle('hidden', !came); if (!came || el.dataset.now === gets()) return;
      el.dataset.now = gets(); el.innerHTML = `${phone(56)}<span><b>A friend invited you</b>Add your first stock and you both get ${gets()} for your Foos.</span>`;
    });
    const add = document.getElementById('setup-friend'); add.classList.toggle('hidden', !ahead);
    if (ahead) add.innerHTML = `${phone(28)}<span>Your first one also gets you and your friend <b>${gets()}</b> each${came ? ', with a free account' : ''}.</span>`;
    document.querySelectorAll('[data-friend-show]').forEach(el => el.classList.toggle('!hidden', !ready()));
    document.querySelectorAll('[data-friend-coins]').forEach(el => { const n = coins(); el.classList.toggle('hidden', !n); el.innerHTML = n ? `+${fmtCount(n)}<span class="sr-only"> Coins</span>${coinIcon()}` : ''; });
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
      check(); if (user) load().then(() => { paint(); renderProfileCoins(); renderProfileBadges(); }); paint();
    },
    code: () => invite?.code || '', invited: () => real, ready, coins, gets, most: () => mine?.most || 0, per: () => mine?.per || 'month', paint, load, on, open
  };
})();
