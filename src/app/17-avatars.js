// ---- Avatars ("Foo") --------------------------------------------------------------------------
// Every member picture is <img data-av="username">. It starts as the standard Foo, a small file on the site. Looks are
// fetched in one batch; only when someone has a custom one is the 3D engine loaded, once, to draw it. The drawing is
// kept in memory and in IndexedDB, so each look is drawn once per device. Source: avatar/src.
window.folioAvatars = (() => {
  const V = '18', BASE = 'avatar/', STANDARD = `${BASE}foo.webp?v=${V}`, FRESH = 10 * 60e3;
  const looks = new Map(), pics = new Map(), jobs = new Map(); // username → { look, at }, look key → { url, tint }, look key → promise
  const want = new Set(); let timer = 0, chain = Promise.resolve(), engine = null, off = false, studio = null, itemPage = null, uid = null;
  const keyOf = (look) => `${V}|${Object.keys(look).sort().map(k => `${k}:${look[k]}`).join('|')}`;
  const load = () => engine ||= import(new URL(`${BASE}avatar3d.js?v=${V}`, document.baseURI).href).catch(e => { engine = null; throw e; });
  const html = (name, cls = 'w-9 h-9') => {
    const n = String(name || '').toLowerCase(), look = looks.get(n)?.look, pic = look && pics.get(keyOf(look));
    return `<img data-av="${escapeHtml(n)}" src="${pic ? pic.url : STANDARD}" alt="" loading="lazy" decoding="async" class="${cls} rounded-full object-cover shrink-0" />`;
  };

  // The whole figure in its own scene, for the banner on a member's page.
  const BANNER = `${BASE}foo-banner.webp?v=${V}`;
  const banner = (name) => { const n = String(name || '').toLowerCase(), look = looks.get(n)?.look, pic = look && pics.get(`banner|${keyOf(look)}`); return `<img data-av-banner="${escapeHtml(n)}" src="${pic ? pic.url : BANNER}" alt="" decoding="async" />`; };

  // Drawings on this device: a tiny key → image store. Cleared when it grows past a few hundred.
  const db = () => new Promise((ok) => {
    try {
      const r = indexedDB.open('folio-avatars', Number(V)); // a new version starts empty, so old drawings don't pile up
      r.onupgradeneeded = () => { if (r.result.objectStoreNames.contains('pics')) r.result.deleteObjectStore('pics'); r.result.createObjectStore('pics'); };
      r.onsuccess = () => ok(r.result); r.onerror = r.onblocked = () => ok(null);
    } catch { ok(null); }
  });
  let store = null;
  const run = async (mode, fn) => { const d = await (store ||= db()); if (!d) return null; return new Promise(ok => { try { const q = fn(d.transaction('pics', mode).objectStore('pics')); q.onsuccess = () => ok(q.result); q.onerror = () => ok(null); } catch { ok(null); } }); };
  async function draw(key, look, view) {
    let blob = await run('readonly', o => o.get(key));
    if (!(blob instanceof Blob)) {
      const E = await load();
      blob = await E.snapshot(look, view === 'banner' ? { size: 416, width: 1536, view: 'full' } : { size: 256, view });
      if (await run('readonly', o => o.count()) > 400) await run('readwrite', o => o.clear());
      run('readwrite', o => o.put(blob, key));
    }
    return { url: URL.createObjectURL(blob), tint: await tintOf(blob) };
  }
  // The scene colour behind the head, for the banner on a member's page. The standard backdrop is see-through and has none.
  async function tintOf(blob) {
    try {
      const b = await createImageBitmap(blob), c = document.createElement('canvas'); c.width = c.height = 1;
      const g = c.getContext('2d'); g.drawImage(b, b.width * .02, b.height * .04, b.width * .1, b.height * .3, 0, 0, 1, 1);
      const [red, green, blue, solid] = g.getImageData(0, 0, 1, 1).data; return solid > 250 ? `rgb(${red} ${green} ${blue})` : '';
    } catch { return ''; }
  }
  const picture = (look, view = 'bust') => {
    const key = `${view === 'bust' ? '' : `${view}|`}${keyOf(look)}`; if (pics.has(key)) return Promise.resolve(pics.get(key));
    if (!jobs.has(key)) jobs.set(key, chain = chain.catch(() => {}).then(() => draw(key, look, view)).then(p => { pics.set(key, p); return p; }).finally(() => jobs.delete(key)));
    return jobs.get(key);
  };
  async function paint(name) {
    const look = looks.get(name)?.look, sel = CSS.escape(name);
    let pic = null; if (look) { try { pic = await picture(look); } catch (err) { console.warn('Avatar not drawn:', err?.message || err); pics.set(keyOf(look), { url: STANDARD, tint: '' }); } } // no 3D here: keep the standard Foo
    document.querySelectorAll(`img[data-av="${sel}"]`).forEach(i => { const src = pic ? pic.url : STANDARD; if (i.getAttribute('src') !== src) i.src = src; });
    document.querySelectorAll(`[data-av-tint="${sel}"]`).forEach(b => { b.dataset.tinted = ''; pic?.tint ? b.style.setProperty('--av-tint', pic.tint) : b.style.removeProperty('--av-tint'); });
    const wide = document.querySelectorAll(`img[data-av-banner="${sel}"]`);
    if (wide.length) { let big = null; if (look) { try { big = await picture(look, 'banner'); } catch { /* keep the standard Foo */ } } wide.forEach(i => { const src = big ? big.url : BANNER; if (i.getAttribute('src') !== src) i.src = src; }); enliven(); }
  }
  const known = (n) => looks.has(n) && Date.now() - looks.get(n).at < FRESH;
  async function fetchLooks() {
    const names = [...want].slice(0, 200); names.forEach(n => want.delete(n)); if (!names.length || !supabaseClient || off) return;
    const mine = names.includes('@me'), others = names.filter(n => n !== '@me'), at = Date.now();
    try {
      if (mine) {
        const { data, error } = accountPlan.user ? await supabaseClient.rpc('my_avatar') : { data: null, error: null };
        if (error) throw error; looks.set('@me', { look: data?.look || null, at }); has = data; setReady(data?.ready);
        if (accountPlan.username) looks.set(accountPlan.username.toLowerCase(), { look: data?.look || null, at });
      }
      if (others.length) {
        const { data, error } = await supabaseClient.rpc('avatars_for', { names: others });
        if (error) throw error; others.forEach(n => looks.set(n, { look: data?.[n] || null, at }));
      }
    } catch (err) { if (err?.code === 'PGRST202' || err?.code === '42883') off = true; return; } // database update not run yet: everyone stays on the standard Foo
    names.forEach(n => paint(n)); if (mine && accountPlan.username) paint(accountPlan.username.toLowerCase());
    if (want.size) queue();
  }
  const queue = () => { clearTimeout(timer); timer = setTimeout(fetchLooks, 60); };
  function scan() {
    let more = false;
    document.querySelectorAll('img[data-av], [data-av-tint], [data-av-banner]').forEach(i => {
      const n = i.dataset.av ?? i.dataset.avTint ?? i.dataset.avBanner; if (!n) return;
      if (known(n)) { const l = looks.get(n).look; if (l && (i.dataset.avTint ? i.dataset.tinted == null : i.getAttribute('src') === (i.dataset.avBanner ? BANNER : STANDARD))) paint(n); }
      else if (!off && !want.has(n)) { want.add(n); more = true; }
    });
    if (more) queue();
    enliven();
  }
  let pending = 0;
  const watch = () => new MutationObserver(() => { if (!pending) pending = requestAnimationFrame(() => { pending = 0; scan(); }); }).observe(document.body, { childList: true, subtree: true });

  // ---- The banner on a member's page, live: snow falls, fire flickers, Foo looks around ----
  // Its picture always comes first. It stays a picture where less motion or less data is wanted, on a modest device, or if live turns out
  // too slow, and a small button plays or pauses it. The choice is kept on this device.
  const MOVING = new Set('halo_gold halo_ice propeller rocket_hat bulb raincloud ufo ticker_ring rocket_boots coffee_to_go coffee_emerald cocoa mug_line flag_emerald flag_finish flag_folio balloon_red balloon_heart balloon_foil typing_bubble wand_star lantern torch crystal_ball dumplings ramen jetpack jetpack_gold wings_white wings_gold wings_ink wings_candle wings_bat wings_butterfly tail_fox windup_key balloon_bunch rocket_pack heart_band party_popper pot_gold candle_cake sparkler candy_bucket diya pet_lovebirds pet_earth pet_moonrabbit pet_bat can_phone'.split(' ')); // as in avatar/src/catalog.js, so the engine isn't fetched to find out
  const moves = (look) => Boolean(look) && (Boolean(look.scene) && !look.scene.startsWith('plain') || ['hat', 'hand', 'hand2', 'back', 'shoes'].some(k => MOVING.has(look[k])));
  const canMove = () => !matchMedia('(prefers-reduced-motion: reduce)').matches && !navigator.connection?.saveData && !(navigator.deviceMemory <= 2) && !(navigator.hardwareConcurrency <= 2);
  const PLAY = 'folio_foo_play', soon = window.requestIdleCallback ? (fn) => requestIdleCallback(fn, { timeout: 1500 }) : (fn) => setTimeout(fn, 400);
  const playing = () => { let kept = null; try { kept = localStorage.getItem(PLAY); } catch { /* storage is off */ } return kept ? kept === 'on' : canMove() && !slow; };
  let live = null, slow = false, held = false; // the banner that's moving now: { key, host, banner }
  const stopLive = () => { live?.host.classList.remove('is-live'); live?.banner?.destroy(); live = null; };
  function enliven() {
    const img = document.querySelector('#panel-member:not(.hidden) img[data-av-banner]'), look = img && looks.get(img.dataset.avBanner)?.look, host = img?.parentElement, b = host?.parentElement.querySelector('[data-av-play]');
    if (!b || !moves(look)) { if (live) stopLive(); return; }
    const key = keyOf(look), on = playing(), label = on ? 'Pause the scene' : 'Play the scene';
    if (b.dataset.on !== String(on)) { b.dataset.on = String(on); b.title = label; b.setAttribute('aria-label', label); b.innerHTML = `<svg viewBox="0 0 16 16" fill="currentColor" class="w-3.5 h-3.5" aria-hidden="true">${on ? '<rect x="4" y="3" width="2.8" height="10" rx="1"/><rect x="9.2" y="3" width="2.8" height="10" rx="1"/>' : '<path d="M5 3.4v9.2a.6.6 0 0 0 .92.5l7-4.6a.6.6 0 0 0 0-1l-7-4.6A.6.6 0 0 0 5 3.4z"/>'}</svg>`; b.classList.remove('hidden'); }
    if (live && live.key !== key) stopLive();
    if (live) {
      if (live.host !== host) { live.host = host; if (live.banner) { live.banner.moveTo(host); host.classList.toggle('is-live', live.shown); } } // the page was drawn again around it
      live.banner?.play(on && !held); return;
    }
    if (!on || img.getAttribute('src') === BANNER) return; // its own picture first; paint() comes back here
    const mine = live = { key, host, banner: null, shown: false };
    soon(async () => {
      try {
        const E = await load(); if (live !== mine) return;
        mine.banner = new E.Banner(mine.host, look, { onReady: () => { mine.shown = true; mine.host.classList.add('is-live'); }, onStop: () => { slow = true; try { localStorage.removeItem(PLAY); } catch { /* storage is off */ } stopLive(); enliven(); } });
        mine.banner.play(playing() && !held);
      } catch (err) { console.warn('Live banner not available:', err?.message || err); slow = true; if (live === mine) stopLive(); }
    });
  }
  const hold = (on) => { held = on; live?.banner?.play(!on && playing()); }; // something covers the page

  // ---- New items: what this member qualifies for and hasn't collected yet. Each one is collected on its own page. ----
  let ready = [], has = null;   // has: the last answer of my_avatar, with what they own
  // One notice per reason (a season, a badge, the highest Cred reached), so reaching something new is one alert, not ten.
  function notices() {
    const by = new Map(); for (const r of ready) { const k = r.by === 'cred' ? 'cred' : `${r.by}-${r.season || r.badge}`; by.set(k, [...(by.get(k) || []), r]); }
    return [...by].map(([k, list]) => {
      const n = list.length, one = n === 1, top = Math.max(...list.map(r => Number(r.need) || 0)), a = list[0], names = list.map(r => r.name), it = one ? 'it' : 'them', keep = one ? 'it’s yours to keep' : 'they’re yours to keep';
      let id = `foo-${k}-${top}`, title = one ? `${a.name} is ready for your Foo` : `${n} new items are ready for your Foo`, desc = `You reached ${fmtCount(top)} Cred. Go get ${it}, and ${keep}.`;
      if (a.by === 'badge') desc = `They come with your ${BADGE_BY_ID[a.badge]?.name || 'new'} badge. Go get ${it}, and ${keep}.`.replace(/^They come/, one ? 'It comes' : 'They come');
      if (a.by === 'season') {
        const now = new Date(), m = Math.floor(a.ends / 100), d = a.ends % 100, past = (now.getMonth() + 1) * 100 + now.getDate() > a.ends, end = new Date(now.getFullYear() + (past ? 1 : 0), m - 1, d);
        const label = SEASON_NAMES[a.season]?.[1] ? `The ${seasonName(a.season)} set` : seasonName(a.season); id = `foo-${k}-${end.getFullYear()}`;
        title = one ? `${label} is here: ${a.name} is free for your Foo` : `${label} is here: ${n} free items for your Foo`;
        desc = `${one ? '' : `${names.slice(0, 2).join(', ')}${n > 2 ? ' and more' : ''}. `}Get ${it} by ${end.toLocaleDateString('en-US', { month: 'long', day: 'numeric' })}, and ${keep}.`;
      }
      return { id, tone: 'emerald', title, desc, actionTab: 'avatar', items: list };
    });
  }
  function setReady(list) {
    ready = Array.isArray(list) ? list : []; window.folioMonth?.changed();
    document.querySelectorAll('[data-foo-ready]').forEach(b => { b.textContent = b.dataset.fooReady === 'dot' ? '' : String(ready.length); b.classList.toggle('hidden', !ready.length); });
    noticesChanged();
    announce();
  }
  function announce() {   // waits while a gift is about to open, so the two don't talk over each other
    const news = notices().filter(a => !state.alertSeen[a.id] && !state.dismissedAlerts[a.id]);
    if (news.length && !window.folioGifts.first() && !['avatar', 'item'].includes(state.activeTab)) window.showToast(news.length === 1 ? `${news[0].title}.` : `${ready.length} new items are ready for your Foo.`, 'success', { label: news.length === 1 && news[0].items.length === 1 ? 'Go get it' : 'Go get them', run: () => openNew(news.length === 1 ? news[0].id : '') });
  }
  async function openNew(id = '') {
    const list = notices().find(a => a.id === id)?.items || ready;
    if (list.length === 1) return window.openItem(list[0].slot, list[0].id);
    window.switchTab('avatar'); await openStudio(); studio?.showNew();
  }
  async function checkNew() { if (!accountPlan.user || !supabaseClient || off) return; const id = accountPlan.user.id, { data, error } = await supabaseClient.rpc('my_avatar'); if (!error && accountPlan.user?.id === id) { has = data; setReady(data?.ready); } }

  // ---- Things from a gift ----
  // The member's look with those things on. If a gift has two scenes, the first one wins; a second thing to hold goes in the other hand.
  function dressed(items) {
    const look = { ...looks.get('@me')?.look }, hands = items.filter(i => i.slot === 'hand').map(i => i.item);
    items.filter(i => i.slot !== 'hand').reverse().forEach(i => { look[i.slot] = i.item; });
    if (hands.length) { look.hand = hands[0]; if (hands[1]) look.hand2 = hands[1]; else if (look.hand2 === look.hand) delete look.hand2; }
    return look;
  }
  // Their own look, asked for if it isn't here yet.
  async function mine() { if (!known('@me')) { want.add('@me'); await fetchLooks(); } return dressed([]); }
  async function wear(items) {
    const { data, error } = await supabaseClient.rpc('save_avatar', { look: dressed(items) }); if (error) throw new Error(error.hint || 'Couldn’t save that. Try again.');
    saved(data); studio?.reload();
  }
  function saved(look) { window.folioFirsts.did('look'); itemPage?.stale(); const e = { look, at: Date.now() }; looks.set('@me', e); paint('@me'); if (accountPlan.username) { const n = accountPlan.username.toLowerCase(); looks.set(n, e); paint(n); } }
  const gifted = () => { itemPage?.stale(); studio?.reload(); checkNew(); };

  const badgeNear = (id, need) => { const b = BADGE_BY_ID[id], have = badgeInfo(myBadges.earned[id]); if (!b || myBadges.status !== 'ready' || (have?.level || 0) + 1 !== need) return null; const x = badgeNext(b, have, myBadges.progress[id]); return x ? { pct: x.pct, left: `${b.name}: ${x.nums || x.label}` } : null; };
  const ctx = (own) => ({
    base: BASE, version: V, escapeHtml, own, engine: load, picture, canMove,
    recall: (k) => run('readonly', o => o.get(k)), keep: (k, v) => run('readwrite', o => o.put(v, k)), rpc: (n, a) => supabaseClient ? supabaseClient.rpc(n, a) : Promise.resolve({ data: null, error: new Error('Offline') }),
    icons: { coin: coinIcon('w-4 h-4'), cred: `<span class="fx-up">${credIcon('w-4 h-4')}</span>` },
    signedIn: () => Boolean(accountPlan.user), signUp: () => window.openAuthModal('signup'), toast: (m, t) => window.showToast(m, t),
    message: (e, fallback) => e?.code === 'PGRST202' ? 'Your Foo can’t be saved just yet. Please try again later.' : e?.hint || fallback,
    go: (p) => p === 'badges' || p === 'coins' ? window.openProfileCard(`profile-${p}-card`) : p === 'friend' ? window.folioFriends.open() : p === 'local' ? window.openBoard('local') : p === 'checklist' ? window.folioFirsts.open() : window.switchTab(p), changed: () => studio?.reload(),
    badgeNear,
    badge: (id, level, have) => ({ art: badgeArt(id, { size: 64, level, locked: !have }), how: BADGE_BY_ID[id]?.how || '' }),
    tryOn: async (slot, id) => { window.switchTab('avatar'); await openStudio(); studio?.tryOn(slot, id); }, onCoins: () => refreshCoins(true), loaded: (list) => setReady(list), gotIt: (list) => { itemPage?.stale(); setReady(list); }, collected: (slot, id) => { setReady(ready.filter(r => r.slot !== slot || r.id !== id)); studio?.collected(slot, id); },
    onSaved: saved
  });
  const part = (f) => import(new URL(`${BASE}${f}.js?v=${V}`, document.baseURI).href), code = () => part('studio');
  // One item's own small picture. The avatar page draws from its slot's sheet instead, where every item is needed at once.
  const catalog = () => part('src/catalog'), itemStyle = (slot, id) => `background-image:url('${BASE}items/one/${slot}-${id}.webp?v=${V}');background-size:contain;background-position:center;background-repeat:no-repeat`;
  // The one thing this member is closest to earning, for Foo's line on the Overview. Null until their account has answered.
  async function nearest() {
    if (!has) return null; const mine = { ...has, owned: new Set(has.owned || []) }, { closest } = await part('src/closest'), x = closest(mine, badgeNear)[0];
    return x ? { slot: x.i.slot, id: x.i.id, name: x.i.name, pct: x.pct, left: x.left, style: itemStyle(x.i.slot, x.i.id) } : null;
  }
  async function openStudio() {
    const el = document.getElementById('panel-avatar'); if (studio) { studio.show(); return; }
    el.innerHTML = skeletonHtml('page');
    try { const m = await code(); if (!studio) studio = m.mountAvatarStudio(el, ctx(true)); }
    catch (err) { console.warn('Avatar page failed:', err); el.innerHTML = '<div class="fx-card p-8 text-center text-sm fx-muted">The avatar page couldn’t load. Check your connection and <button type="button" data-page="avatar" class="font-semibold text-slate-900 dark:text-white underline decoration-slate-300 dark:decoration-slate-600 underline-offset-4 hover:decoration-current">try again</button>.</div>'; }
  }
  // One item's page. The catalogue isn't part of the main code, so the item's name arrives with the page.
  async function openItem() {
    const el = document.getElementById('panel-item'), { slot, id } = itemView; if (!itemPage) el.innerHTML = skeletonHtml('page');
    try {
      const m = await part('item'); if (!itemPage) { el.replaceChildren(); itemPage = m.mountItemPage(el, ctx(true)); }
      if (state.activeTab !== 'item' || itemView.id !== id) return;
      const name = await itemPage.show(slot, id); if (state.activeTab === 'item' && itemView.id === id) document.title = `${name || 'Item not found'} · Folio`;
    } catch (err) { console.warn('Item page failed:', err); el.innerHTML = '<div class="p-8 text-center text-sm fx-muted">This page couldn’t load. Check your connection, then refresh.</div>'; }
  }
  const leaveItem = () => itemPage?.leave();
  const leaveStudio = () => studio?.leave(); // always a still picture next time, and no 3D running out of sight
  function userChanged() {
    const id = accountPlan.user?.id || null; if (accountPlan.user && accountPlan.status !== 'ready' && accountPlan.status !== 'unavailable') return;
    if (id === uid) return; uid = id; has = null; looks.delete('@me'); setReady([]); if (id) { want.add('@me'); queue(); } else paint('@me');
    studio?.reload(); if (state.activeTab === 'item') itemPage?.reload(); else itemPage?.stale();
  }
  document.addEventListener?.('click', async (e) => {
    if (e.target.closest?.('[data-av-play]')) { try { localStorage.setItem(PLAY, playing() ? 'off' : 'on'); } catch { /* storage is off */ } slow = false; enliven(); return; }
    const b = e.target.closest?.('[data-avatar-3d]'); if (!b) return;
    const n = b.getAttribute('data-avatar-3d').toLowerCase(), own = n === (accountPlan.username || '').toLowerCase();
    b.setAttribute('aria-busy', 'true');
    try { const d = (await code()).openAvatarViewer(looks.get(n)?.look, b.dataset.title, ctx(own)); hold(true); d.addEventListener('close', () => hold(false)); } catch { window.showToast('That couldn’t load. Try again.', 'error'); } finally { b.removeAttribute('aria-busy'); }
  });
  if (typeof MutationObserver === 'function' && document.body) { watch(); scan(); }
  return { html, banner, enliven, hold, load, canMove, dressed, mine, wear, gifted, announce, openStudio, leaveStudio, openItem, leaveItem, userChanged, notices, openNew, checkNew, catalog, itemStyle, nearest };
})();
window.openItem = (slot, id, { push = true } = {}) => { itemView = { slot, id }; window.switchTab('item', { push }); };
const avatarImg = (name, cls) => window.folioAvatars.html(name, cls);
const fieldCls = 'fx-input disabled:opacity-60';

// ---- Profile badges ----
// Artwork is drawn here as SVG: each group has its own silhouette (circle, hexagon, shield, seal),
// so badges stay tellable apart without color. The database decides who has earned what.
const BADGE_GROUPS = [
  { id: 'start', name: 'Getting started', shape: 'circle' },
  { id: 'research', name: 'Research', shape: 'hex' },
  { id: 'style', name: 'Portfolio style', shape: 'shield' },
  { id: 'community', name: 'Community', shape: 'seal' }
];
const BADGES = [
  { id: 'founding_xxvi', group: 'start', name: 'Founding 2026', earned: 'Here before 2027. Only 2026 members have this one.', how: 'Log in to Folio at least once before January 1, 2027.', limited: true, c: ['#fcd34d', '#d97706', '#92400e'], icon: '' },
  { id: 'founding', group: 'start', name: 'Early Member', earned: 'Joined Folio in its first year.', how: 'Join in Folio’s first year or be one of the first 1,000 members.', c: ['#fcd34d', '#d97706', '#92400e'],
    icon: '<path d="M4 9l4 3.5L12 6l4 6.5L20 9l-1.6 9H5.6z"/><path d="M6 21h12"/>' },
  { id: 'skin', group: 'start', name: 'Skin in the Game', earned: 'Has real holdings on Folio.', how: 'Add your first holding or trade to a saved portfolio.', unit: n => `${fmtCount(n)} day${n === 1 ? '' : 's'} invested on Folio`, c: ['#6ee7b7', '#059669', '#065f46'],
    icon: '<path d="M12 21v-9"/><path d="M12 12C12 8 9.5 6 5 6c0 4 2.5 6 7 6z"/><path d="M12 10c0-3.5 2-5.5 7-5.5 0 3.5-2 5.5-7 5.5z"/>' },
  { id: 'full_house', group: 'start', name: 'Full House', earned: 'Filled in a complete profile.', how: 'Set a username, display name and bio, and follow someone (a fund, a member of Congress or another investor).', unit: n => `${fmtCount(n)} follower${n === 1 ? '' : 's'}`, c: ['#5eead4', '#0d9488', '#115e59'],
    icon: '<path d="M3.5 11L12 4l8.5 7"/><path d="M5.5 9.5V20h13V9.5"/><path d="M9 14.5l2.2 2.2L15.5 12"/>' },
  { id: 'explorer', group: 'start', name: 'Explorer', earned: 'Finished Foo’s checklist.', how: 'Finish Foo’s checklist on Home: add a stock, follow someone, watch a stock and dress up your Foo.', c: ['#ecd0ab', '#9a6235', '#5f3a1d'],
    icon: '<circle cx="12" cy="12" r="8.2"/><path d="M15.7 8.3l-2.3 5.1-5.1 2.3 2.3-5.1z"/><path d="M12 3.8v1.4M12 18.8v1.4M3.8 12h1.4M18.8 12h1.4"/>' },
  { id: 'capitol', group: 'research', name: 'Capitol Watcher', earned: 'Keeps an eye on Congress trades.', how: 'Check Congress trades 7 days in a row, or follow 5 members of Congress.', unit: n => `${fmtCount(n)} days in a row`, c: ['#a5b4fc', '#4f46e5', '#3730a3'],
    icon: '<path d="M4 20.5h16"/><path d="M5.5 13h13"/><path d="M7 13a5 5 0 0110 0"/><path d="M12 8V4.5"/><path d="M7 20.5V13M10.3 20.5V13M13.7 20.5V13M17 20.5V13"/>' },
  { id: 'whale', group: 'research', name: 'Whale Tracker', earned: 'Studies what hedge funds hold.', how: 'Open the holdings of 5 different hedge funds, or follow 3 funds (Pro).', unit: n => `${fmtCount(n)} funds opened`, c: ['#7dd3fc', '#0284c7', '#075985'],
    icon: '<path d="M6.5 14c0-2.6 3-4.5 6.8-4.5s6.7 1.9 6.7 4.5-3 4.5-6.7 4.5-6.8-1.9-6.8-4.5z"/><path d="M6.5 14L3 10.8l.6 3.2-.6 3.2z"/><circle cx="16.4" cy="13.2" r=".9" fill="#fff" stroke="none"/><path d="M13.6 9.5V7M13.6 7c-.5-.9-1.4-1.3-2.3-1.2M13.6 7c.5-.9 1.4-1.3 2.3-1.2"/>' },
  { id: 'insider', group: 'research', name: 'Insider Sleuth', earned: 'Digs into insider trades.', how: 'Look into insider trades for 10 different stocks.', unit: n => `${fmtCount(n)} stocks looked into`, c: ['#c4b5fd', '#7c3aed', '#5b21b6'],
    icon: '<circle cx="10.5" cy="10.5" r="6"/><path d="M20 20l-5.2-5.2"/><path d="M7.8 12l1.8-1.8 1.4 1.4 2.3-2.6"/>' },
  { id: 'filing_nerd', group: 'research', name: 'Filing Nerd', earned: 'Showed up on a 13F deadline day.', how: 'Visit Folio on a 13F deadline day, when hedge funds publish their quarterly holdings (around Feb 14, May 15, Aug 14 and Nov 14).', unit: n => `${n} deadline day${n === 1 ? '' : 's'}`, c: ['#93c5fd', '#2563eb', '#1e40af'],
    icon: '<path d="M7 3.5h7l4 4V20.5H7z"/><path d="M14 3.5v4h4"/><path d="M9.8 12h5.4M9.8 15h5.4M9.8 18h3"/>' },
  { id: 'diamond', group: 'style', name: 'Diamond Hands', earned: 'Holds on without selling.', how: 'Hold one position for a month without selling any of it. The clock starts when it’s first saved to your Folio portfolio.', unit: n => n < 365 ? `${Math.round(n / 30)} month${n >= 60 ? 's' : ''} without selling` : `${Math.round(n / 365)} year${n >= 730 ? 's' : ''} without selling`, c: ['#f5d0fe', '#c026d3', '#86198f'],
    icon: '<path d="M7 4.5h10l3.5 5L12 20 3.5 9.5z"/><path d="M3.5 9.5h17"/><path d="M9.5 4.5L12 9.5l2.5-5"/><path d="M12 9.5V20"/>' },
  { id: 'diversifier', group: 'style', name: 'Diversifier', earned: 'Spreads money across many stocks.', how: 'Hold 10 different securities (or stocks in 5 sectors) for at least 30 days.', unit: n => `${fmtCount(n)} securities held 30+ days`, c: ['#fde68a', '#ca8a04', '#854d0e'],
    icon: '<circle cx="12" cy="12" r="8"/><path d="M12 4v8h8"/><path d="M12 12l-5.7 5.6"/>' },
  { id: 'copycat', group: 'style', name: 'Mr Parrot', earned: 'Owns what the pros own.', how: 'Own 3 stocks (for 30+ days) that one hedge fund or member of Congress also owns: a fund you follow, one of Folio’s most-followed funds, or a member you follow.', unit: n => `${fmtCount(n)} stocks in common`, c: ['#fda4af', '#e11d48', '#9f1239'],
    icon: '<path d="M8.6 20.5C6.9 18.6 6 16.2 6 13.4 6 8.9 8.9 5 13.1 5c2.5 0 4.4 1.4 5.1 3.4"/><path d="M18.2 8.4c1.7.1 2.9 1.5 2.9 3.3 0 1-.4 1.8-1.1 2.4-.2-1.4-1.2-2.4-2.6-2.4"/><path d="M17.4 11.7c-.5 3.9-3.1 6.9-7 8.8"/><path d="M9.6 12.6c1.6 1.6 3.6 2.1 5.6 1.6"/><circle cx="14.4" cy="8.5" r="1" fill="#fff" stroke="none"/><path d="M8.6 20.5L7.4 22"/>' },
  { id: 'dividends', group: 'style', name: 'Dividend Collector', earned: 'Collects dividends from 5+ holdings.', how: 'Hold 5 stocks or funds that pay a dividend, each for at least 30 days.', unit: n => `${fmtCount(n)} dividend payers held 30+ days`, c: ['#d9f99d', '#65a30d', '#3f6212'],
    icon: '<ellipse cx="12" cy="6.5" rx="6.5" ry="2.5"/><path d="M5.5 6.5v5c0 1.4 2.9 2.5 6.5 2.5s6.5-1.1 6.5-2.5v-5"/><path d="M5.5 11.5v5c0 1.4 2.9 2.5 6.5 2.5s6.5-1.1 6.5-2.5v-5"/>' },
  { id: 'clean_books', group: 'style', name: 'Clean Books', earned: 'Doesn’t rewrite past trades.', how: 'Go a full month without changing the date, price or size of earlier trades, or adding or deleting old ones. New buys and sells are always fine.', unit: n => `${n} clean month${n === 1 ? '' : 's'} in a row`, c: ['#a5f3fc', '#0891b2', '#155e75'],
    icon: '<path d="M5.5 4.5h10.5a2.5 2.5 0 012.5 2.5v13.5H8a2.5 2.5 0 01-2.5-2.5z"/><path d="M5.5 18a2.5 2.5 0 012.5-2.5h10.5"/><path d="M9.3 9.2l1.9 1.9 3.6-3.6"/>' },
  { id: 'look_back', group: 'style', name: 'Look Back', earned: 'Takes a calm look back each week.', how: 'Finish three weekly reviews. Open “Review my week” on your weekly recap, from Saturday to Wednesday. They don’t have to be in a row.', unit: n => `${fmtCount(n)} weekly review${n === 1 ? '' : 's'}`, c: ['#bfdbfe', '#1e4b8f', '#14305e'],
    icon: '<circle cx="7.4" cy="13" r="3.9"/><circle cx="16.6" cy="13" r="3.9"/><path d="M11.3 12.2c.4-.5 1-.5 1.4 0"/><path d="M3.6 12L5.4 7.6M20.4 12l-1.8-4.4"/>' },
  { id: 'trendsetter', group: 'community', name: 'Trendsetter', earned: 'Spotted a favorite before everyone else.', how: 'Be one of the first 10 people on Folio to follow a fund or member of Congress that 15 or more people follow now.', unit: n => `${n} early follow${n === 1 ? '' : 's'}`, c: ['#fdba74', '#ea580c', '#9a3412'],
    icon: '<path d="M12 21c-3.6 0-6-2.5-6-5.8 0-3.7 2.6-5.6 3.8-9.2 1.1 1.8 1.9 2.7 3 3.1.2-2.3 1.2-4.3 2.6-5.6.8 3.2 4.6 6 4.6 11.4 0 3.6-2.8 6.1-8 6.1z"/><path d="M12 21c-1.6 0-2.6-1.1-2.6-2.5 0-1.8 1.4-2.7 2.1-4.3 1.4 1.1 3.1 2.3 3.1 4.3 0 1.4-1 2.5-2.6 2.5z"/>' },
  { id: 'plus_one', group: 'community', name: 'Plus One', earned: 'Brought friends to Folio.', how: 'Bring a friend to Folio with your own link. It counts once they’ve added their first stock.', unit: n => `${fmtCount(n)} friend${n === 1 ? '' : 's'} brought in`, c: ['#fbcfe8', '#db2777', '#9d174d'],
    icon: '<circle cx="9.5" cy="8.5" r="3.6"/><path d="M3 19.5c0-3.5 2.8-5.8 6.5-5.8s6.5 2.3 6.5 5.8"/><path d="M18.6 6.4v5.6M15.8 9.2h5.6"/>' },
  { id: 'hometown', group: 'community', name: 'Hometown Hero', earned: 'Won the blue ribbon for the best return of the month back home.', how: 'Pick your home state on the leaderboard’s Local board, then finish a month with the best confirmed return in your state or region.', unit: n => `${fmtCount(n)} month${n === 1 ? '' : 's'} won`, c: ['#a9c7ff', '#2b62d9', '#1a3f94'],
    icon: '<circle cx="12" cy="9.2" r="5.7"/><path d="M8.4 13.8l-1.9 6.9 3.3-1.5 2.2 2.3 2.2-2.3 3.3 1.5-1.9-6.9"/><path d="M10.8 8l1.6-1.1v4.8"/>' },
  { id: 'bug_hunter', group: 'community', name: 'Bug Hunter', earned: 'Reported a bug that got fixed.', how: 'Report a bug or rough edge that we fix. The Folio team hands this one out, one level per bug.', c: ['#cbd5e1', '#475569', '#1e293b'],
    icon: '<path d="M8.5 8.5a3.5 3.5 0 017 0"/><path d="M7 10.5h10v3.5a5 5 0 01-10 0z"/><path d="M12 10.5V19"/><path d="M3.5 12.5H7M17 12.5h3.5M4.5 7.5l2.8 2M19.5 7.5l-2.8 2M4.5 19l2.8-2M19.5 19l-2.8-2"/>' }
];
const BADGE_BY_ID = Object.fromEntries(BADGES.map(b => [b.id, b]));
const BADGE_SHAPES = {
  circle: '<circle cx="32" cy="32" r="27.5"/>',
  hex: '<path d="M32 3.5l24.7 14.25v28.5L32 60.5 7.3 46.25v-28.5z"/>',
  shield: '<path d="M32 3.5l23.5 8.2v17.6c0 15.6-10.3 25.8-23.5 31.2C18.8 55.1 8.5 44.9 8.5 29.3V11.7z"/>',
  seal: (() => { // a scalloped rosette, 24 points
    const pts = Array.from({ length: 24 }, (_, i) => { const r = i % 2 ? 25.6 : 28.6, a = (i / 24) * Math.PI * 2 - Math.PI / 2; return `${(32 + r * Math.cos(a)).toFixed(2)},${(32 + r * Math.sin(a)).toFixed(2)}`; });
    return `<polygon points="${pts.join(' ')}"/>`;
  })()
};
let badgeArtSeq = 0;
// Level pill colors: bronze, silver, gold, platinum, ruby, then obsidian.
const BADGE_TIERS = [['#f59e0b', '#92400e', '#fff'], ['#e2e8f0', '#64748b', '#0f172a'], ['#fde047', '#ca8a04', '#422006'], ['#cffafe', '#0e7490', '#083344'], ['#fda4af', '#be123c', '#fff'], ['#64748b', '#020617', '#fde68a']];
const ROMAN = ['', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X'];
function badgeArt(id, { size = 56, locked = false, level = 1 } = {}) {
  const b = BADGE_BY_ID[id]; if (!b) return '';
  if (id === FOUNDING) return foundingArt({ size, locked });
  const shape = BADGE_SHAPES[BADGE_GROUPS.find(g => g.id === b.group).shape];
  const n = ++badgeArtSeq;
  const [c1, c2, c3] = locked ? ['#e2e8f0', '#94a3b8', '#64748b'] : b.c;
  const ring = shape.replace('<', '<g transform="translate(32 32) scale(.8) translate(-32 -32)"><').replace(/\/>$/, '/></g>');
  return `<svg class="bdg-art${locked ? ' bdg-locked' : ''}" width="${size}" height="${size}" viewBox="0 0 64 64" role="img" aria-label="${escapeHtml(b.name)}${locked ? ' (not earned yet)' : ''}">
    <defs><linearGradient id="bg${n}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${c1}"/><stop offset="1" stop-color="${c2}"/></linearGradient>
    <linearGradient id="bs${n}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".45"/><stop offset=".55" stop-color="#fff" stop-opacity="0"/></linearGradient>
    <clipPath id="bc${n}">${shape}</clipPath></defs>
    <g fill="url(#bg${n})" stroke="${c3}" stroke-width="2.5" stroke-linejoin="round">${shape}</g>
    <g clip-path="url(#bc${n})"><rect x="0" y="0" width="64" height="34" fill="url(#bs${n})"/></g>
    <g fill="none" stroke="#fff" stroke-opacity=".38" stroke-width="1.2" stroke-linejoin="round">${ring}</g>
    <g transform="translate(18.4 18.4) scale(1.15)" fill="none" stroke="#fff" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" ${locked ? 'opacity=".85"' : 'style="filter:drop-shadow(0 1px 1px rgba(0,0,0,.25))"'}>${b.icon}</g>
    ${!locked && level >= 2 ? (() => { const [t1, t2, tx] = BADGE_TIERS[Math.min(level, BADGE_TIERS.length + 1) - 2]; const w = level > 10 ? 26 : 22;
      return `<defs><linearGradient id="bt${n}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${t1}"/><stop offset="1" stop-color="${t2}"/></linearGradient></defs><rect x="${32 - w / 2}" y="51.5" width="${w}" height="11.5" rx="5.75" fill="url(#bt${n})" stroke="#fff" stroke-width="1.5"/><text x="32" y="60.2" text-anchor="middle" font-family="Inter,system-ui,sans-serif" font-size="8" font-weight="800" fill="${tx}">${ROMAN[level] || level}</text>`; })() : ''}
    ${locked ? `<g transform="translate(43 43)"><circle cx="8" cy="8" r="8.5" fill="${c3}" stroke="#fff" stroke-width="2"/><rect x="4.6" y="7.4" width="6.8" height="5.2" rx="1" fill="#fff"/><path d="M6 7.4V6a2 2 0 014 0v1.4" fill="none" stroke="#fff" stroke-width="1.4"/></g>` : ''}
  </svg>`;
}
// Earned badges arrive as { id: { at, level } } (older servers sent { id: date }).
const badgeInfo = (v) => (v && typeof v === 'object') ? { at: v.at, level: Math.max(1, Number(v.level) || 1) } : v ? { at: v, level: 1 } : null;
const badgeTitle = (b, lv) => lv >= 2 ? `${b.name} · Level ${lv}` : b.name;
const badgeDate = (iso) => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }); };
// A row of earned badges for a profile header. Hover or focus shows what each one means.
function badgeRowHtml(earned, { size = 40, own = false } = {}) {
  const ids = BADGES.map(b => b.id).filter(id => earned?.[id]);
  if (!ids.length) return own ? '<p class="mt-4 text-xs fx-muted">No badges yet. <button type="button" data-page="profile" data-badges-jump class="text-slate-900 dark:text-white underline decoration-slate-300 dark:decoration-slate-600 underline-offset-4 hover:decoration-current font-semibold">See how to earn them</button></p>' : '';
  return `<div class="mt-4 flex flex-wrap items-center gap-2" aria-label="Badges">${ids.map(id => {
    const b = BADGE_BY_ID[id]; const e = badgeInfo(earned[id]);
    return `<span class="bdg" tabindex="0">${badgeArt(id, { size, level: e.level })}<span class="bdg-tip" role="tooltip"><span class="block font-semibold text-slate-900 dark:text-white">${escapeHtml(badgeTitle(b, e.level))}</span><span class="block fx-muted mt-0.5">${escapeHtml(b.earned)}</span><span class="block text-[11px] fx-muted mt-1">Earned ${escapeHtml(badgeDate(e.at))}</span></span></span>`;
  }).join('')}${own ? '<button type="button" data-page="profile" data-badges-jump class="ml-1 text-[11px] font-semibold text-slate-900 dark:text-white underline decoration-slate-300 dark:decoration-slate-600 underline-offset-4 hover:decoration-current">All badges</button>' : ''}</div>`;
}

// Keeps a badge's explanation on screen: badges near an edge slide it sideways.
function placeBadgeTip(e) {
  const b = e.target.closest?.('.bdg'), tip = b?.querySelector('.bdg-tip');
  if (!tip) return;
  const r = b.getBoundingClientRect(), mid = r.left + r.width / 2, half = tip.offsetWidth / 2, gap = 12, page = document.documentElement.clientWidth;
  tip.style.setProperty('--nudge', `${Math.max(gap + half - mid, Math.min(0, page - gap - half - mid))}px`);
}
['pointerover', 'focusin'].forEach(k => document.addEventListener(k, placeBadgeTip));

// Trade-history honesty line for profiles: how long the portfolio has been on Folio, and edits to past trades.
// Brokerage check for profiles: verified, or how many holdings match, and how many the member hid.
function brokerLine(b) {
  if (!b) return '';
  const hid = Number(b.hidden) || 0;
  const hidTxt = hid ? `<span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full font-semibold bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300" ${pillNote('Hidden holdings', 'Holdings this member chose not to show. Folio still checks them against their brokerage.')}>${fmtCount(hid)} ${hid === 1 ? 'security' : 'securities'} hidden</span>` : '';
  const main = b.verified ? '' : `<span class="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-slate-900/[.06] dark:bg-white/10 text-slate-700 dark:text-slate-200" ${pillNote('Checked with a brokerage', 'This member linked a brokerage. Holdings that check out match it in shares and buy dates.')}><svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" d="M4 10h16M5.5 10v7M10 10v7M14 10v7M18.5 10v7M3.5 20h17M12 3.5 20 8H4z"/></svg><span class="opacity-80">Brokerage linked</span><span class="font-semibold">${fmtCount(b.checked)} of ${fmtCount(b.total)} check out</span></span>`;
  return main + hidTxt;
}
function tradeRecordHtml(rec, own = false, checked = null) {
  if (!rec?.since) return rec?.broker ? `<div class="mt-3 inline-flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">${brokerLine(rec.broker)}</div>` : '';
  const since = new Date(`${rec.since}T12:00:00`).toLocaleDateString('en-US', { month: 'short', year: 'numeric' });
  const n = Number(rec.edits_90) || 0;
  const last = rec.last_edit ? new Date(`${rec.last_edit}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : '';
  const clean = n === 0;
  const tip = 'Members type in their own trades. Folio notes when someone later changes the date, price or size of an earlier trade, or adds or deletes old ones. New buys and sells don’t count, and neither does a portfolio’s first 14 days of setup.';
  return `<div class="mt-3 inline-flex flex-wrap items-center gap-x-2 gap-y-1 text-xs" title="${escapeHtml(tip)}">
    <span class="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full font-semibold ${clean ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300' : 'bg-amber-500/15 text-amber-800 dark:text-amber-300'}">
      <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" d="M12 3l7.5 3v5.5c0 4.6-3.2 8.3-7.5 9.5-4.3-1.2-7.5-4.9-7.5-9.5V6z"/>${clean ? '<path stroke-linecap="round" stroke-linejoin="round" d="M9 12l2 2 4-4"/>' : '<path stroke-linecap="round" d="M12 8v4.5M12 16h.01"/>'}</svg>
      ${clean ? 'No edits to past trades' : `${fmtCount(n)} edit${n === 1 ? '' : 's'} to past trades`}<span class="font-normal opacity-80">· last 90 days</span></span>
    <span class="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-sky-500/10 text-slate-900 dark:text-white">
      <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="5" width="17" height="15" rx="2.5"/><path stroke-linecap="round" d="M3.5 9.5h17M8 3v4M16 3v4"/></svg>
      <span class="opacity-80">On Folio since</span><span class="font-semibold">${escapeHtml(since)}</span></span>
    ${!clean && last ? `<span class="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-slate-500/10 text-slate-700 dark:text-slate-300"><svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8.5"/><path stroke-linecap="round" d="M12 7.5V12l3 2"/></svg><span class="opacity-80">Last edit</span><span class="font-semibold">${escapeHtml(last)}</span></span>` : ''}
    ${Number(checked?.odd) ? `<span class="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-800 dark:text-amber-300" ${pillNote('Unlikely prices', 'These trades were typed in at a price the stock never traded at around that day.')}>${fmtCount(checked.odd)} unlikely trade price${Number(checked.odd) === 1 ? '' : 's'}</span>` : ''}
    ${checked?.live && Number(checked.live.days) >= 20 ? `<span class="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-slate-500/10 text-slate-700 dark:text-slate-300" ${pillNote('Tracked return', 'Based on what Folio saw in this portfolio each day, at that day’s close. Trades typed in later with an earlier date add nothing to it.')}><span class="opacity-80">Tracked return since ${escapeHtml(fmtShortDate(`${checked.live.since}T12:00:00`))}</span><span class="font-semibold">${escapeHtml(signPct(Number(checked.live.p)))}</span></span>` : ''}
    ${brokerLine(rec.broker)}
    ${own && !clean ? '<span class="fx-muted">Visitors see this too.</span>' : ''}
  </div>`;
}

const myBadges = { status: 'idle', earned: {}, progress: {}, missing: false, uid: null };
let badgeRefreshTimer = null;
async function refreshBadges({ announce = true } = {}) {
  const uid = accountPlan.user?.id;
  if (!uid || !supabaseClient || myBadges.missing) return;
  if (myBadges.uid !== uid) Object.assign(myBadges, { uid, status: 'loading', earned: {}, progress: {} });
  const { data, error } = await supabaseClient.rpc('refresh_my_badges');
  if (accountPlan.user?.id !== uid) return;
  if (error) { if (/refresh_my_badges|function|schema cache/i.test(error.message || '')) myBadges.missing = true; myBadges.status = 'error'; renderProfileBadges(); return; }
  Object.assign(myBadges, { status: 'ready', earned: data?.earned || {}, progress: data?.progress || {} });
  renderProfileBadges(); window.folioMonth.changed();
  if (memberView.name && memberView.name === accountPlan.username && memberView.status === 'ready') { memberView.badges = myBadges.earned; if (state.activeTab === 'member') renderMember(); }
  const fresh = (data?.new || []).map(x => typeof x === 'string' ? { badge: x, level: 1, from: 0 } : x).filter(x => BADGE_BY_ID[x.badge]);
  if (fresh.length) window.folioAvatars.checkNew();   // a badge can bring something for Foo
  if (announce && fresh.length) {
    const f = fresh[0], first = BADGE_BY_ID[f.badge];
    const one = f.from > 0 ? `Level up! ${first.name} is now level ${f.level}.` : `New badge: ${badgeTitle(first, f.level)}. ${first.earned}`;
    window.showToast(fresh.length === 1 ? one : `${fresh.length} badge updates, including ${badgeTitle(first, f.level)}.`, 'success', { label: 'See badges', run: () => window.openProfileCard('profile-badges-card') });
  }
}
const queueBadgeRefresh = () => { clearTimeout(badgeRefreshTimer); badgeRefreshTimer = setTimeout(() => refreshBadges(), 2500); };
// Records something toward a badge (once per key per session), then checks for new badges.
const badgeNoted = new Set();
function noteBadge(kind, key = '') {
  if (!accountPlan.user || !supabaseClient || myBadges.missing || isExamplePortfolio()) return;
  const k = `${kind}:${key}`; if (badgeNoted.has(k)) return; badgeNoted.add(k);
  supabaseClient.rpc('note_badge_activity', { p_kind: kind, p_key: key || null }).then(({ error }) => { if (!error) queueBadgeRefresh(); }, () => {});
}
// Dividend payers and sectors need live quotes, which only the page has.
let badgeClaimSent = '';
function claimQuoteBadges(pData) {
  if (!accountPlan.user || !supabaseClient || myBadges.missing || isExamplePortfolio()) return;
  const held = (pData?.selectedOpen || []).map(h => h.ticker.toUpperCase());
  if (held.length < 5) return;
  const payers = held.filter(t => (getMeta(t).annualDiv || 0) > 0).sort();
  const sectors = new Set(held.map(t => getMeta(t).sector).filter(s => s && !NOT_A_BUSINESS.has(s))).size;
  const sig = `${accountPlan.user.id}:${payers.join(',')}:${Math.min(sectors, 5)}`;
  if ((payers.length < 5 && sectors < 5) || badgeClaimSent === sig || myBadges.status !== 'ready') return;
  badgeClaimSent = sig;
  supabaseClient.rpc('claim_badges', { p_dividend_tickers: payers.slice(0, 500), p_sectors: sectors }).then(({ error }) => { if (!error) queueBadgeRefresh(); }, () => {});
}

window.folioBadges = { note: noteBadge, refresh: refreshBadges, queue: queueBadgeRefresh, claim: claimQuoteBadges, row: badgeRowHtml, art: badgeArt, mine: myBadges };

// What's next for one badge: only the next target, never the whole ladder.
function badgeNext(b, e, p) {
  if (!p) return null;
  if (b.id === 'full_house' && !e) return { pct: ((p.steps || 0) / 4) * 100, label: `${p.steps || 0} of 4 done` };
  if (p.next == null || !b.unit) return null;
  const v = Math.max(0, Number(p.value) || 0);
  const nums = b.id === 'diamond' ? `${fmtCount(v)} / ${fmtCount(p.next)} days` : `${fmtCount(v)} / ${fmtCount(p.next)}`;
  return { pct: Math.min(100, (v / p.next) * 100), label: `${e ? `Level ${e.level + 1}` : 'Unlocks'} at ${b.unit(p.next)}`, nums };
}
