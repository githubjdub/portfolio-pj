// ---- Gifts: the Grand Opening gift, the season's gift, Coins from the Folio team, and Coins for a member's first steps ----
// The database makes them (my_gifts). Each thing inside is added to the account when the member accepts it, and not before.
// The screen where they open is src/gifts, fetched when there is something to open.
window.folioGifts = (() => {
  const SEEN = 'folio_gift_seen', AGAIN = 10 * 60e3, $ = (id) => document.getElementById(id);
  let list = [], uid = null, at = 0, asking = false, showing = false, again = false;
  let steps = [], stepsFor;   // what a first holding and a first shared trade are worth, and which are done; stepsFor: the member they were loaded for, null for a visitor
  const waiting = () => list.filter(g => g.parts.some(p => !p.done && !p.lost));
  const seen = () => { try { return (localStorage.getItem(SEEN) || '').split(','); } catch { return []; } };
  const remember = (some) => { try { localStorage.setItem(SEEN, [...new Set([...seen(), ...some.map(g => String(g.id))])].filter(Boolean).slice(-40).join(',')); } catch { /* storage is off */ } };
  const fresh = () => waiting().filter(g => !seen().includes(String(g.id)));

  // Until the database has the gifts update, the launch offer still arrives in one go. It's on the account by then, so accepting it here only shows it.
  async function launchOnly() {
    const { data } = await supabaseClient.rpc('founding_welcome'); if (!data) return [];
    return [{ id: 'launch', kind: 'launch', theme: 'launch', parts: [...(data.coins > 0 ? [{ type: 'coins', amount: data.coins }] : []), { type: 'badge', badge: FOUNDING }] }];
  }
  async function check() {
    const me = accountPlan.user?.id; if (!me || !supabaseClient || asking || showing) return;
    asking = true; again = false; at = Date.now(); let got = list; loadSteps();
    try {
      const { data, error } = await supabaseClient.rpc('my_gifts');
      if (!error) got = Array.isArray(data) ? data : []; else if (error.code === 'PGRST202' && !list.length) got = await launchOnly();
    } catch { /* offline: ask again later */ } finally { asking = false; }
    if (accountPlan.user?.id !== me) return;
    list = got; paint(); if (again) return check();
    if (fresh().length) soon(me); else window.folioAvatars.announce();
  }
  // The checklist. Stays empty until the database has the first-steps update.
  async function loadSteps() {
    const me = accountPlan.user?.id || null; if (!supabaseClient) return; stepsFor = me;
    const { data, error } = await supabaseClient.rpc('first_steps').then(r => r, (e) => ({ error: e }));
    if (stepsFor !== me || error || !Array.isArray(data)) return;
    steps = data; renderProfileCoins(); paintSetupCoins(); renderFit();
  }
  // Called when a member may have just finished a step. The database decides whether they have.
  function step(id) {
    if (!uid) return;
    if (asking || showing) again = true; else if (steps.some(s => s.id === id && !s.done)) check();
  }
  // A gift opens by itself the first time this device sees it, once nothing else is on screen and nobody is typing. After that it waits in the header.
  const busy = () => document.hidden || window.folioTours.on() || document.querySelector('dialog[open]') || isTyping() || [...document.querySelectorAll('[aria-modal="true"]')].some(x => x.getClientRects().length);
  const soon = (me) => setTimeout(() => { if (uid !== me || showing || !fresh().length) return; if (busy()) soon(me); else open(); }, 900);

  function paint() {
    const n = waiting().length, b = $('gift-btn'); b.classList.toggle('hidden', !n); noticesChanged();
    if (n) { const say = n === 1 ? 'Open your gift' : `Open your ${n} gifts`; b.title = say; b.setAttribute('aria-label', say); b.innerHTML = `<img src="${giftPic(`${giftBox(waiting()[0].theme)}-s`)}" alt="" width="30" height="30" />${n > 1 ? `<span>${n}</span>` : ''}`; }
    renderProfileCoins();
  }
  // The same gifts in the Inbox, for as long as they wait.
  const FROM = { launch: () => 'From the Grand Opening', season: (g) => `The ${seasonName(g.theme)} gift`, board: (g) => `For ${fullMonth(g.month)}`, step: (g) => g.theme === 'step_checklist' ? 'For finishing Foo’s checklist' : 'For your first steps', friend: () => 'From Bring a friend' };
  const notices = () => waiting().map(g => ({ id: `gift-${g.id}`, tone: 'amber', undated: true, title: 'A gift is waiting for you', desc: `${FROM[g.kind]?.(g) || 'From the Folio team'}. It stays here until you open it.`, gift: g.theme }));
  async function open(some = waiting(), preview = false) {
    if (showing || !some.length) return; showing = true;
    try {
      await needPage('gifts'); if (!preview) remember(some);
      openGiftScreen({ gifts: some, preview, accept: preview ? (p) => { p.done = true; } : accept, closed: (got) => closed(got, preview) }); window.folioAvatars.hold(true);
    } catch (err) { console.warn('Gift screen failed:', err); showing = false; window.showToast('Your gift couldn’t load. Check your connection and try again.', 'error'); }
  }
  async function accept(part) {
    if (part.done) return;
    if (part.id) {
      let error; try { ({ error } = await supabaseClient.rpc('accept_gift_part', { p_part: part.id })); } catch (e) { error = e; }
      if (error) throw Object.assign(new Error(error.code === 'P0001' && error.hint ? error.hint : 'That didn’t go through. Check your connection and try again.'), { gone: error.code === 'P0001' });   // gone: its season is over, or it was taken back
    }
    part.done = true;
  }
  function closed(got, preview) {
    showing = false; window.folioAvatars.hold(false); if (preview) return;
    paint(); if (again) check(); if (got) { refreshCoins(true); refreshBadges({ announce: false }); window.folioAvatars.gifted(); window.folioFirsts.load(true); } else window.folioAvatars.announce();
  }
  document.addEventListener('click', (e) => { if (e.target.closest?.('[data-gift-open]')) open(); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden && uid && Date.now() - at > AGAIN) check(); });
  return {
    auth(user) { const id = user?.id || null; if (id === uid) return; uid = id; list = []; steps = []; stepsFor = undefined; again = false; paint(); if (id) check(); },
    notices, open: () => open(), waiting: () => waiting().length, step, look: () => { if (asking || showing) again = true; else check(); }, known: () => seen().some(Boolean),   // known: a gift was opened on this device, so whoever is signed out here likely has an account
    steps: () => { if (stepsFor === undefined && !uid) loadSteps(); return steps; },
    first: () => showing || asking || Boolean(uid && fresh().length),   // true while a gift should go before any other news
    preview: (gift) => open([{ id: 'preview', ...gift }], true)
  };
})();
