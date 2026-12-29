// ---- Foo's corner on Home: what's new after a month away, Foo's checklist, and the day's free Coins ----
// One card, with only what there is to do. Once the checklist is finished and today's Coins are in, it's gone.
// my_checklist() answers for a member in one request and hands out the gift when all four are done. Until the database has it, only
// "Welcome back" shows. The last answer stays on this device, so the card is there at once and nothing jumps when the next one comes.
// What Folio added, newest first, for people who were away. d: the day it went live. member: only with an account. A new round adds a line.
const WHATS_NEW = [
  { d: '2026-12-27', icon: 'paper', title: 'My news', text: 'News about your stocks and the economy.', go: 'data-page="news"' },
  { d: '2026-12-27', icon: 'mix', title: 'Compare with mine', text: 'Anyone’s public portfolio next to yours.', go: 'data-page="search"' },
  { d: '2026-12-26', icon: 'talk', title: 'Messages', text: 'Write to people who follow you back.', go: 'data-page="inbox"', member: true },
  { d: '2026-12-25', icon: 'bell', title: 'Free alerts for your stocks', text: 'When an insider or Congress trades one.', go: 'data-page="alert-settings"', member: true },
  { d: '2026-12-25', icon: 'week', title: 'Your weekly recap', text: 'How your week went, every Saturday.', go: 'data-page="you"', member: true }
];
window.folioFirsts = (() => {
  const KEEP = 'folio_firsts', FRESH = 5 * 60e3;
  const STEPS = [
    { id: 'holding', next: 'add a stock', title: 'Add a stock you own', text: 'Even one share counts.' },
    { id: 'follow', next: 'follow someone', title: 'Follow someone', text: 'On Folio, or in Congress.' },
    { id: 'watch', next: 'watch a stock', title: 'Watch a stock', text: 'One you don’t own yet.' },
    { id: 'look', next: 'dress up Foo', title: 'Dress up your Foo', text: 'Pick a look and save it.' }
  ];
  const TICK = '<svg viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.5 6.2 5 8.6l4.5-5"/></svg>';
  const S = { uid: undefined, data: null, did: new Set(), asked: undefined, at: 0, asking: false, again: false, tries: 0, open: false, byHand: false, busy: false, got: null, since: null };
  const $ = (id) => document.getElementById(id), me = () => accountPlan.user?.id || null, rpc = (name) => supabaseClient.rpc(name).then(r => r, (error) => ({ error }));
  const holds = () => state.transactions.length > 0 && !window.isExamplePortfolio();
  const done = (id) => Boolean(S.data?.steps?.[id]) || S.did.has(id), left = () => STEPS.filter(s => !done(s.id));
  const ready = () => Boolean(me() && S.data?.steps && S.data.gift !== 'opened');   // whether there's a checklist left to open

  // ---- the database's side ----
  const kept = (uid) => { try { const k = JSON.parse(localStorage.getItem(KEEP)); return uid && k?.uid === uid && isObj(k.data) ? { ...k.data, daily: { ...k.data.daily, done: Boolean(k.data.daily?.done) && k.data.daily.day >= TODAY_STR } } : null; } catch { return null; } };
  const keep = () => { try { localStorage.setItem(KEEP, JSON.stringify({ uid: S.uid, data: S.data })); } catch { /* storage is off */ } };
  async function load(force = false) {
    const id = me(); if (!supabaseClient || !trackAuthKnown) return;
    if (S.asking) { S.again ||= force; return; }
    if (!force && S.asked === id && Date.now() - S.at < FRESH) return;
    Object.assign(S, { asking: true, again: false, asked: id });
    const { data, error } = await rpc('my_checklist'); Object.assign(S, { asking: false, at: Date.now() });
    if (me() !== id) return load(true);
    if (!error && isObj(data)) take(data);
    if (S.again) load(true);
  }
  function take(data) {
    const was = S.data?.gift; S.data = data; if (me()) keep();
    if (data.gift === 'waiting' && was !== 'waiting') window.folioGifts.look();   // it opens by itself, once nothing else is on screen
    if ([...S.did].some(id => !data.steps?.[id]) && S.tries++ < 3) setTimeout(() => load(true), 4000);   // ticked here, and still on its way there
    draw(); renderProfileCoins(); if (state.activeTab === 'profile') renderProfileBadges();
  }
  // They did one just now, anywhere on Folio. It's ticked at once, and the database looks for itself.
  function did(id) {
    if (!me() || !S.data?.steps || done(id)) return;
    S.did.add(id); S.tries = 0; load(true); draw();
    const more = left(); if (!more.length || id === 'holding' || state.settings.checklist?.hidden) return;   // a first stock and the last one bring a gift, and that says it
    setTimeout(() => window.showToast(`${STEPS.length - more.length} of ${STEPS.length} on Foo’s checklist`, 'info', { label: capital(more[0].next), run: () => go(more[0].id) }), 1200);
  }

  // ---- what its buttons do ----
  function go(id) {
    if (id === 'holding') return window.isExamplePortfolio() ? leaveExample() : window.openHoldingModal();
    if (id === 'follow') return follow(state.activeTab === 'home' ? 0 : 8);
    window.switchTab(id === 'watch' ? 'watchlist' : 'avatar');
  }
  // People to follow are on Home already: beside the feed on a computer, in it on a phone. With nobody there yet, Congress has plenty.
  function follow(tries) {
    if (state.activeTab !== 'home' || homeView !== 'you') { homeView = 'you'; window.switchTab('home'); }
    const b = [...document.querySelectorAll('#panel-home :is([data-feed-follow], [data-ci-watch-member])')].find(x => x.getClientRects().length);
    if (!b) return tries > 0 ? setTimeout(() => { if (state.activeTab === 'home') follow(tries - 1); }, 250) : window.switchTab('ci-congress');
    const box = b.closest('.hs-card, .fd-meet') || b;
    box.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); b.focus({ preventScroll: true });
    box.classList.add('fc-lit'); setTimeout(() => box.classList.remove('fc-lit'), 2200);
  }
  async function collect() {
    if (!me() || S.busy) return; S.busy = true; draw();
    const { data, error } = await rpc('collect_daily'); S.busy = false;
    if (error || !data) { draw(); return window.showToast(error?.code === 'P0001' && error.hint ? error.hint : 'That didn’t go through. Check your connection and try again.', 'error'); }
    S.data = { ...S.data, daily: { ...S.data?.daily, done: true } }; keep();
    const have = `You have ${fmtCount(data.balance)} now.`;
    if (data.got && state.activeTab === 'home') S.got = { n: data.got, have, at: Date.now() }; else window.showToast(data.got ? `+${fmtCount(data.got)} Coins. ${have}` : `You already got today’s Coins. ${have}`, 'success');
    draw(); renderProfileCoins(); refreshCoins(true);
  }
  function hide(on) { const { checklist, ...rest } = state.settings; state.settings = on ? { ...rest, checklist: { hidden: true } } : rest; StorageEngine.save(); draw(); }
  // From the badge, the headlamp's page or the search: all of it, on Home.
  function open() {
    if (state.settings.checklist) hide(false);
    S.open = S.byHand = true; homeView = 'you'; window.switchTab('home'); window.scrollTo(0, 0); const el = $('home-foo');
    if (el.getBoundingClientRect().bottom > innerHeight) el.scrollIntoView();   // under the form for a first stock
    el.querySelector('[data-fc="list"]')?.focus({ preventScroll: true });
  }

  // ---- the card ----
  // Four arcs around the headlamp, one for each thing done.
  const ring = (n) => { const arc = (dash, cls) => `<circle cx="26" cy="26" r="23.5" pathLength="100" stroke-dasharray="${dash}"${cls} />`; return `<span class="fc-ring"><svg viewBox="0 0 52 52" aria-hidden="true">${arc('17 8', '')}${n ? arc(`${'17 8 '.repeat(n - 1)}17 200`, ' class="is-on"') : ''}</svg><img src="avatar/items/one/hat-headlamp.webp?v=18" alt="" width="38" height="38" /></span>`; };
  function listHtml() {
    if (!ready() || !(holds() || S.byHand) || state.settings.checklist?.hidden) return '';   // before a first stock, the card that asks for it says enough
    const todo = left(), n = todo.length, d = S.data;
    if (!n) return `<div class="fc-row">${ring(4)}<span class="fc-say"><b>${d.gift ? 'You did it!' : 'All four done'}</b><small>${d.gift ? 'Foo’s headlamp is waiting for you.' : d.confirmed === false ? 'Confirm your email, and your gift is here.' : 'Your gift is on its way.'}</small></span>${d.gift ? '<button type="button" data-gift-open class="btn btn-go">Open your gift</button>' : ''}</div>`;
    const btn = (s, cls) => `<button type="button" data-fc="${s.id}" class="btn${cls}">Go<span class="sr-only"> and ${s.next}</span></button>`, more = `${['One', 'Two', 'Three', 'Four'][n - 1]} more for this headlamp`;
    return `<div class="fc-row"><button type="button" data-fc="list" aria-expanded="${S.open}" aria-controls="fc-steps" class="fc-open">${ring(STEPS.length - n)}<span class="fc-say"><b>Foo’s checklist${lineIcon('go')}</b><small>${S.open ? more : `Next: ${todo[0].next}<span class="fc-wide">. ${more}.</span>`}</small></span></button>${S.open ? '' : btn(todo[0], ' btn-main')}</div>
      <div id="fc-steps" class="fc-steps"${S.open ? '' : ' hidden'}><ul class="fs-list">${STEPS.map(s => `<li${done(s.id) ? ' class="is-done"' : ''}><i>${done(s.id) ? TICK : ''}</i><span class="min-w-0 flex-1"><b>${s.title}</b><span class="block fx-muted">${done(s.id) ? 'Done' : s.text}</span></span>${done(s.id) ? '' : btn(s, '')}</li>`).join('')}</ul>
        <p class="fc-end"><span>Finish all four to get the headlamp and the Explorer badge.</span><button type="button" data-fc="hide" class="fx-link">Put this away</button></p></div>`;
  }
  function dailyHtml() {
    const d = S.data?.daily, coin = `<img src="${giftPic('coin-s')}" alt="" width="44" height="44" class="fc-coin" />`; if (!me() || S.data?.confirmed === false) return '';
    if (S.got && Date.now() - S.got.at < 20e3) return `<div class="fc-row is-got" role="status">${coin}<span class="fc-say"><b>+${fmtCount(S.got.n)} Coins</b><small>${S.got.have}</small></span><button type="button" data-page="avatar" class="btn">Dress up Foo</button></div>`;
    return !d?.coins || d.done ? '' : `<div class="fc-row">${coin}<span class="fc-say"><b>${fmtCount(d.coins)} free Coins today</b><small>Spend them on your Foo.</small></span><button type="button" data-fc="daily" class="btn btn-go"${S.busy ? ' disabled' : ''}>Collect</button></div>`;
  }

  // ---- back after a month: how their stocks did and what Folio added, until they press one of its two buttons (10a-tours.js decides when) ----
  async function measure(away) {
    S.since = { away }; const M = window.folioMonth, line = await M.ownLine().catch(() => null); if (S.since.away !== away) return;
    let paid = 0; if (line) window.folioWeek.byTicker(line.tx).forEach((list, t) => (line.prices[t]?.dividends || []).forEach(x => { if (x.date > away && x.date <= TODAY_STR) paid += heldBefore(list, x.date) * x.amount; }));
    S.since = { away, ready: true, run: line && M.over(line.pts, away, TODAY_STR), paid }; draw();
  }
  function backHtml() {
    const away = window.folioTours.away(); if (!away || !holds()) return '';
    if (S.since?.away !== away) measure(away);
    const x = S.since, days = (Date.now() - Date.parse(away)) / 864e5, CI = window.folioCI, row = (label, value) => `<div><span>${label}</span><b>${value}</b></div>`;
    const trades = CI.history(new Set()).filter(r => r.at > away).length, plus = CI.moreNews() && CI.newsEnd() > away ? '+' : '';
    const facts = (!x.ready ? row('Your stocks', grayBar(8)) : x.run ? row('Your stocks', `<span class="${x.run.p >= 0 ? 'fx-up' : 'fx-down'}">${signPct(x.run.p)}</span><small>S&amp;P 500 ${signPct(x.run.b)}</small>`) : '')
      + (x.paid >= 1 ? row('Dividends', `≈ ${fmtUSD0(x.paid)}`) : '') + (trades ? row(`Public trades in your stocks${days > 60 ? ', past 60 days' : ''}`, `${fmtCount(trades)}${plus}`) : '');
    const added = WHATS_NEW.filter(n => n.d > away && (me() || !n.member)).slice(0, 3), day = nearDay(away);
    return `<div class="fc-hi"><img src="avatar/poses/hello.webp?v=18" alt="" width="84" height="84" /><div><h2 class="sec-title">Welcome back!</h2><p class="fx-muted">${facts || added.length ? `Here’s what’s new since ${day}.` : `You were last here on ${day}.`}</p></div></div>
      ${facts ? `<div class="wk-rows">${facts}</div>` : ''}${added.length ? `<h3>New on Folio</h3><div class="rows">${added.map(n => `<button type="button" ${n.go}>${lineIcon(n.icon)}<span><b>${n.title}</b><small>${n.text}</small></span></button>`).join('')}</div>` : ''}
      <div class="fc-acts"><button type="button" data-fc="tour" class="btn btn-main">Show me around</button><button type="button" data-fc="got" class="btn">Got it</button></div>`;
  }

  function draw() {
    if (state.activeTab !== 'home') return;
    const el = $('home-foo'), asks = state.settings.askFit && holds();   // the questions after a first stock (renderFit) go first
    const html = homeView !== 'you' ? '' : backHtml() || (asks ? '' : listHtml() + dailyHtml());
    el.classList.toggle('hidden', !html); if (el.dataset.html !== html) keepFocus(() => { el.innerHTML = html; el.dataset.html = html; });
  }
  document.addEventListener('click', (e) => {
    const what = e.target.closest?.('[data-fc]')?.dataset.fc; if (!what) return;
    if (what === 'daily') collect(); else if (what === 'list') { S.open = !S.open; draw(); } else if (what === 'tour' || what === 'got') window.folioTours.welcomed(what === 'tour');
    else if (what === 'hide') { hide(true); window.showToast('Put away. It’s under your badges if you want it back.', 'info', { label: 'Undo', run: () => hide(false) }); } else go(what);
  });
  document.addEventListener('visibilitychange', () => { if (!document.hidden && me() && state.activeTab === 'home') load(); });
  return {
    auth(user) { const id = user?.id || null; if (id === S.uid) return; Object.assign(S, { uid: id, data: kept(id), did: new Set(), tries: 0, open: false, byHand: false, got: null }); draw(); if (id) load(true); },
    home() { if (me()) load(); draw(); },   // Home was opened, or drawn again
    load, draw, did, ready, open, collect, daily: () => S.data?.daily || null
  };
})();
