// ---- Tours: Foo shows people around, one page at a time, the first time they open it ----
// Someone new: a tour starts by itself the first time they open a page. Everyone else is asked first, once a day and three times at most.
// Back after 30 days or more: Home says what's new since they left, with "Show me around" under it (17k-firsts.js). With nothing added yet, the
// small card in the corner asks instead. Two tours skipped in a row, and none starts by itself anymore.
// This file only decides when. The tours are in src/tour, fetched when one is about to start.
// Kept with their settings, so also in their account: tours { on: true or false once they've said, seen: { page: 'done' or 'skip' }, skips, fresh: they started as a visitor, asks, asked, back,
// away: the day they were last here, while "Welcome back" is up }.
window.folioTours = (() => {
  const DAY = 864e5, AWAY = 30 * DAY, NEW = 14 * DAY, daysSince = (d) => (Date.now() - (Date.parse(d) || 0)) / DAY;
  const PAGES = new Set(['home', 'inbox', 'you', 'search', 'holdings', 'transactions', 'structure', 'performance', 'arena', 'retrospective', 'dividends', 'passive-income', 'drip-sim', 'retirement', 'net-worth',
    'tax-estimator', 'tax-harvester', 'backtester', 'risk-corr', 'mc-lab', 'watchlist', 'hedge-funds', 'ci-congress', 'ci-insiders', 'screener', 'research', 'profile', 'alert-settings', 'avatar', 'member']);
  const LINKED = new Set(['member', 'research']);   // mostly opened from a link someone sent: whoever lands there came for that page, not for a tour
  const wasHere = (() => { try { return Number(localStorage.getItem('folio_here')) || 0; } catch { return 0; } })();   // read before this visit is written down (24-visits.js)
  let at = '', since = 0, opens = 0, timer = 0, on = '', card = null, busyWith = false, added = false, short = null, gone = {};   // gone: whether they were away for 30 days, since when, and whose answer that is

  const here = () => performance.now() - since;   // how long this page has been open
  const mine = () => state.settings.tours || {}, today = () => new Date().toISOString().slice(0, 10), me = () => accountPlan.user?.id || null;
  const keep = (more) => { state.settings = { ...state.settings, tours: { ...mine(), ...more } }; StorageEngine.save(); };
  // New: an account made in the last two weeks, or a visitor who hadn't added anything when their first tour started.
  const isNew = () => accountPlan.user ? Date.now() - (Date.parse(accountPlan.user.created_at) || 0) < NEW : Boolean(mine().fresh) || !state.transactions.length || window.isExamplePortfolio();
  const shows = (id) => Boolean(document.getElementById(id)?.getClientRects().length);
  // The tour for what's on screen. An empty portfolio has the one about a first stock. The first page, and pages with nothing on them, have none.
  function tourHere() {
    if (shows('welcome')) return ''; if (shows('setup')) return 'start';
    return PAGES.has(at) && !document.getElementById(`panel-${at}`).matches('.hidden, .is-empty') && !shows('empty-account') && !isAsking(at) ? at : '';   // a page that starts with a few questions has its tour after them
  }
  // Someone who was shown around as a visitor and then made an account: what an account adds, once.
  const nextHere = () => { const id = tourHere(), t = mine(); return id === 'home' && accountPlan.user && t.fresh && t.seen?.home && !t.seen.joined && isNew() ? 'joined' : id; };
  const busy = () => document.hidden || isTyping() || Boolean(document.querySelector('dialog[open]')) || window.folioGifts.first() || [...document.querySelectorAll('[aria-modal="true"]')].some(x => x.getClientRects().length);
  const loading = () => planPending() || !window.prefSync.settled() || !window.cloudSync.settled() || gone.who !== me() || Boolean(document.querySelector(`#panel-${at}[data-wait]`));

  // Whether they were away. Only this browser knows for a visitor. A member may have used another one, so their account is asked.
  function lookBack() {
    const who = me(); if (planPending() || gone.who === who || gone.asking === who) return;
    const away = wasHere > 0 && Date.now() - wasHere > AWAY, set = (yes, since = wasHere) => { if (me() === who) gone = { who, yes, since }; };
    if (!who || !supabaseClient || (wasHere && !away) || isNew()) return set(away);
    gone.asking = who;
    supabaseClient.rpc('my_last_visit').then(({ data, error }) => { const was = Date.parse(data); if (error || !was) set(away); else set(Date.now() - was > AWAY, was); }, () => set(away));
  }
  // "Welcome back" stays up on Home for a week, or until one of its buttons is pressed.
  const awayDay = () => { const t = mine(); return t.away && daysSince(t.back) < 7 ? t.away : ''; };
  // What to do about it: start it, ask first, say what's new or ask because they were away, or nothing.
  function plan(id) {
    const t = mine();
    if (gone.yes && daysSince(t.back) > 30 && (t.seen || t.on !== undefined || !isNew())) { if (!state.transactions.length || window.isExamplePortfolio()) return 'back'; if (id === 'home') return 'news'; }
    if (id === 'home' && awayDay()) return '';
    if (t.on === false || t.seen?.[id]) return '';
    if (t.on || isNew()) return 'start';
    return (t.asks || 0) < 3 && t.asked !== today() ? 'ask' : '';
  }
  // Waits for a good moment: the page is there, nothing else is open, nobody is typing, and what their account knows is in.
  function look() {
    clearTimeout(timer); if (on || card || (LINKED.has(at) && opens < 2)) return;
    lookBack(); const wait = loading(), id = wait ? '' : nextHere(), what = id && plan(id);
    if (wait ? here() > 20e3 : !what || (['start', 'news'].includes(what) && busyWith)) return;   // slow, or they're using the page already: next time then
    if (wait || busy()) timer = setTimeout(look, 400); else if (what === 'start') begin(id); else if (what === 'news') welcomeBack(); else offer(what);
  }
  const soon = (ms = 650) => { clearTimeout(timer); timer = setTimeout(look, ms); };

  // Tours an admin made shorter in Studio: { page: steps }. Asked for once, and never waited for longer than a moment.
  const lengths = () => short ||= !supabaseClient ? Promise.resolve({}) : Promise.race([supabaseClient.rpc('tour_steps').then(({ data }) => data || {}, () => ({})), new Promise(ok => setTimeout(() => ok({}), 1500))]);
  // Runs one. byHand: they asked for it, so it starts even if they've had it before.
  async function begin(id, byHand = '') {
    if (on || !id) return; on = id; const tab = at; card?.close(); card = null;
    try {
      const [, few] = await Promise.all([needPage('tour'), lengths()]); if (tab !== at || (byHand ? tourHere() : nextHere()) !== id) { on = ''; return soon(); }
      // What it talks about first may still be loading. After a few seconds it goes with what's there.
      const stops = tourStops(id, { added, back: byHand === 'back', keep: few[id] }), lit = stops.filter(s => !s.aside && (s.at || s.act)), some = lit.some(tourLit);
      if (!some || (!byHand && here() < 4000 && !tourLit(lit[0]))) {
        on = ''; if (byHand) window.showToast('This page is still loading. Try again in a moment.'); else if (here() < 20e3) timer = setTimeout(look, 400);
        return;
      }
      if (!accountPlan.user && !mine().fresh && isNew()) keep({ fresh: true });
      let step = 0; noteTour(id, 'began');
      const how = await runTour(stops, (n) => { step = n; }), t = mine(); on = '';
      if (id === 'home') added = false;
      if (how === 'left') return soon();   // not finished: it comes back next time
      const skips = how === 'skip' ? (t.skips || 0) + 1 : how === 'done' ? 0 : t.skips || 0, stop = how === 'skip' && skips >= 2 && t.on !== false && !byHand;
      keep({ seen: { ...t.seen, [id]: how === 'done' ? 'done' : 'skip', ...(id === 'home' && accountPlan.user ? { joined: 'done' } : {}) }, skips, ...(stop ? { on: false } : {}) });
      if (how === 'done') { noteAction('tour'); added = id === 'start'; }
      if (how === 'done' || how === 'skip') noteTour(id, how === 'done' ? 'done' : 'skipped', step);
      if (stop) window.showToast('Tours won’t start by themselves anymore. “Show me around” is at the end of every page.');
      if (tab !== at || nextHere() !== id) soon();
    } catch (err) { on = ''; console.warn('Tour failed:', err); if (byHand) window.showToast('The tour didn’t load. Check your connection and try again.', 'error'); }
  }
  function welcomeBack() { keep({ back: today(), away: new Date(gone.since).toISOString().slice(0, 10) }); gone = { ...gone, yes: false }; noteTour('offer:back', 'began'); window.folioFirsts.draw(); }
  // Asks with a small card in the corner that nothing waits for.
  function offer(kind) {
    card = { close() {} };
    needPage('tour').then(() => {
      if (!card) return;
      keep(kind === 'back' ? { back: today() } : { asks: (mine().asks || 0) + 1, asked: today() }); noteTour(`offer:${kind}`, 'began');
      card = tourOffer(kind, (yes) => {
        card = null; gone = { ...gone, yes: false }; noteTour(`offer:${kind}`, yes ? 'done' : 'skipped');
        if (yes) { keep({ on: true, skips: 0, ...(kind === 'back' ? { seen: {} } : {}) }); start(kind); } else if (kind === 'back') keep({ on: false });
      });
    }, () => { card = null; });
  }
  // This page's tour. A page without one leads to Home and its tour.
  function start(byHand = 'page') { const id = tourHere(); if (id) return begin(id, byHand); window.switchTab('home'); window.scrollTo(0, 0); setTimeout(() => begin(tourHere(), byHand), 350); }
  // From You: every page shows its tour again, Home first.
  function again() { keep({ on: true, seen: {}, skips: 0 }); window.switchTab('home'); window.scrollTo(0, 0); setTimeout(() => begin(tourHere(), 'all'), 350); }

  document.addEventListener('click', (e) => { const b = e.target.closest?.('[data-tour]')?.dataset.tour; if (b === 'page') start(); else if (b === 'all') again(); });
  document.addEventListener('pointerdown', (e) => { if (here() > 2500 && e.target.closest?.('main')) busyWith = true; }, { passive: true, capture: true });
  return {
    pages: PAGES, start, again, on: () => Boolean(on), auth: () => soon(),
    // A page was opened, or something else shows on it now: a first stock is in, its questions are answered.
    opened(tab) {
      if (tab !== at) { opens++; added = added && tab === 'home'; if (on) window.leaveTour?.(); }
      at = tab; since = performance.now(); busyWith = false; soon();
      document.querySelectorAll('[data-tour="page"]').forEach(b => b.classList.toggle('hidden', shows('welcome') || !PAGES.has(tab) && !shows('setup')));
    },
    rest() { busyWith = true; },   // they'd rather get on with it: none by itself on this visit to the page
    away: awayDay,
    // The buttons under "Welcome back". "Got it" leaves their choice about tours as it was, and nothing else asks that day.
    welcomed(yes) {
      const { away, ...rest } = mine(); state.settings = { ...state.settings, tours: { ...rest, asked: today(), ...(yes ? { on: true, skips: 0, seen: {} } : {}) } }; StorageEngine.save();
      noteTour('offer:back', yes ? 'done' : 'skipped'); window.folioFirsts.draw(); if (yes) start('back');
    },
    back(away) { if (away > AWAY) { gone = { who: me(), yes: true, since: Date.now() - away }; soon(1500); } }   // a tab that stayed open
  };
})();
