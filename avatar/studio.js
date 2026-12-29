// The avatar page (#/avatar): Foo beside the wardrobe. Loaded by index.html the first time the page opens.
// Foo is shown as a still picture first. The 3D engine is fetched when something new has to be drawn, 3D is switched on, or the look has something that moves.
const { ITEMS, LIST, SLOTS, SKINS, HAIR_COLORS, FACE_OPTIONS, BADGE_NAMES, SEASONS, SHEET, DEFAULT_AVATAR, canWear, owns, isReady, isAway, seasonOpen, seasonDay, gripOf, seenFromBehind, normalize, wornItems, avatarKey, isStandard, isLively } = await import(`./src/catalog.js${new URL(import.meta.url).search}`);
const { LOOKS, LOOK_SHEET } = await import(`./src/looks.js${new URL(import.meta.url).search}`);
const { TAB_PICTURES, shelve } = await import(`./src/shelves.js${new URL(import.meta.url).search}`);
const { closest } = await import(`./src/closest.js${new URL(import.meta.url).search}`);

const DRAFT = 'folio_avatar_draft';
const FACE_TITLES = { hair: 'Hair', eyes: 'Eyes', mouth: 'Mouth', facial: 'Facial hair', extra: 'Details' };
const FACE_NAMES = { none: 'None', blank: 'No mouth', sidepart: 'Side part', halfup: 'Half up', o: 'Surprised', sage: 'Long beard', middle: 'Middle part', sidewave: 'Side-part waves', updo: 'Loose updo', highpony: 'High ponytail', sidebob: 'Swept bob', lowpony: 'Low ponytail', brushup: 'Brushed up', tousled: 'Tousled crop' };
const FACES = Object.entries(FACE_OPTIONS).flatMap(([k, v]) => v.map(id => `${k}:${id}`));
// The tabs, in three groups. `title` is the heading on the page when it says more than the tab.
const TABS = [[{ id: 'new', name: 'New', title: 'New for you' }, { id: 'looks', name: 'Looks' }, { id: 'outfits', name: 'Outfits', title: 'My outfits' }, { id: 'wearing', name: 'Wearing', title: 'Wearing now' }], [{ id: 'face', name: 'Face', title: 'Face and hair' }, ...SLOTS.slice(0, 6)], SLOTS.slice(6)];
const ALL_TABS = TABS.flat(), PLAIN_TABS = ['new', 'looks', 'outfits', 'wearing', 'face']; // these have no filters
const FILTERS = [['all', 'All'], ['mine', 'Yours'], ['season', 'Seasonal'], ['cred', 'Cred'], ['badge', 'Badges'], ['pro', 'Pro'], ['coins', 'Coins']];
const n = (x) => Number(x).toLocaleString('en-US');
const cap = (s) => FACE_NAMES[s] || s[0].toUpperCase() + s.slice(1), faceName = (k, id) => k === 'mouth' && id === 'none' ? 'Little smile' : cap(id);   // nobody starts without a mouth
const pick = (a) => a[Math.floor(Math.random() * a.length)];
const svg = (d, cls = 'w-4 h-4') => `<svg class="${cls}" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
const ICON = {
  lock: '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>', check: '<path d="M5 13l4 4L19 7"/>',
  undo: '<path d="M9 14L4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 0 12h-3"/>', shuffle: '<path d="M16 3h5v5M4 20L21 3M21 16v5h-5M15 15l6 6M4 4l5 5"/>', save: '<path d="M12 4v11m0 0l-4-4m4 4l4-4M5 20h14"/>',
  reset: '<path d="M4 4v6h6"/><path d="M5.5 15a7 7 0 1 0 1.2-7.4L4 10"/>', left: '<path d="M15 6l-6 6 6 6"/>', right: '<path d="M9 6l6 6-6 6"/>', zoom: '<circle cx="11" cy="11" r="6"/><path d="M20 20l-4.5-4.5M11 8.5v5M8.5 11h5"/>',
  swap: '<path d="M4 8h13l-3-3M20 16H7l3 3"/>', close: '<path d="M7 7l10 10M17 7L7 17"/>', find: '<circle cx="11" cy="11" r="6.5"/><path d="M20 20l-4.2-4.2"/>', pen: '<path d="M4 20l1-4L16 5l3 3L8 19z"/>', bin: '<path d="M5 7h14M10 7V5h4v2M7 7l1 12h8l1-12"/>', plus: '<path d="M12 6v12M6 12h12"/>'
};

// A short burst of confetti over a stage, for the moment something becomes yours.
export function celebrate(host) {
  host.classList.remove('is-yours'); void host.offsetWidth; host.classList.add('is-yours'); setTimeout(() => host.classList.remove('is-yours'), 900);
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const b = document.createElement('div'); b.className = 'av-burst'; b.setAttribute('aria-hidden', 'true');
  b.innerHTML = Array.from({ length: 34 }, (_, i) => { const a = i / 34 * Math.PI * 2 + Math.random() * .3, r = 26 + Math.random() * 26; return `<i style="--x:${(Math.cos(a) * r).toFixed(1)}cqmin;--y:${(Math.sin(a) * r - 12).toFixed(1)}cqmin;--r:${Math.round(Math.random() * 720 - 360)}deg;--d:${Math.round(Math.random() * 120)}ms;background:${['#10b981', '#f5b730', '#f58fb4', '#4aa8f0', '#ffffff'][i % 5]}"></i>`; }).join('');
  host.appendChild(b); setTimeout(() => b.remove(), 1700);
}
export const FRONT = -.34;
const OUTFITS = { free: 2, pro: 8 };

// Foo on a stage: a still picture, or the live 3D figure when it's asked for. It always starts as a picture. A look with falling snow or a
// flickering torch then comes alive by itself, unless this device or its owner would rather not, or 2D was picked.
export function createStage(host, ctx, { onMode = () => {}, remember = () => false, label = 'Your avatar', near = 1, open3d = false } = {}) {
  host.classList.add('relative', 'overflow-hidden', 'av-mist');
  host.innerHTML = `<div class="absolute inset-0" data-still role="img" aria-label="${ctx.escapeHtml(label)}"></div><div class="absolute inset-0 hidden" data-live></div>
    <span data-wait class="hidden absolute bottom-3 left-1/2 -translate-x-1/2 px-2.5 py-1 rounded-full bg-white/90 text-slate-600 text-[11px] font-medium shadow-sm" role="status">Drawing…</span>
    <div class="av-view" role="group" aria-label="View">${['2d', '3d'].map(m => `<button type="button" data-view="${m}" aria-pressed="${m === '2d'}">${m.toUpperCase()}</button>`).join('')}</div>`;
  const q = (s) => host.querySelector(s), pic = q('[data-still]'), live = q('[data-live]'), wait = q('[data-wait]');
  const T = { mode: '2d', yaw: FRONT, big: false, look: DEFAULT_AVATAR, viewer: null, works: true, nod: false, wide: null, still: false };   // still: 2D was picked by hand
  let turn = 0, drawnAt = '', timer = 0;
  const put = (node) => { node.className = `w-full h-full object-cover${T.nod ? ' av-nod' : ''}`; T.nod = false; pic.replaceChildren(node); };
  const image = (src) => { const i = new Image(); i.alt = ''; i.src = src; put(i); return i; };
  // The standard Foo is a ready-made picture. A phone on its side has a stage too wide for the usual one, which would trim the head.
  const wide = () => host.clientWidth > host.clientHeight * 2.4;
  const standard = () => { T.wide = wide(); image(`${ctx.base}foo-${T.wide ? 'banner' : 'full'}.webp?v=${ctx.version}`); };
  const busy = (on) => { clearTimeout(timer); if (on) timer = setTimeout(() => wait.classList.remove('hidden'), 250); else wait.classList.add('hidden'); };
  const plain = () => T.yaw === FRONT && !T.big && near === 1, zoomed = () => T.big ? 1.9 : near;
  function box() {   // rounded, so a small resize can reuse a kept picture
    const d = Math.min(2, devicePixelRatio || 1), k = Math.min(1, 1400 / (Math.max(host.clientWidth, host.clientHeight) * d));
    return [host.clientWidth, host.clientHeight].map(x => Math.max(80, Math.round(x * d * k / 40) * 40));
  }
  const keyFor = ([w, h]) => `${avatarKey(T.look)}|${w}x${h}`;
  async function draw() {
    const mine = ++turn; if (T.mode === '3d' || !host.clientWidth) return;
    if (plain() && isStandard(T.look)) { busy(false); drawnAt = ''; standard(); return; }
    const size = box(), key = keyFor(size);
    if (plain() && remember()) {
      const k = await ctx.recall('stage').catch(() => null); if (mine !== turn) return;
      if (k?.key === key && k.blob instanceof Blob) { const url = URL.createObjectURL(k.blob), i = image(url); i.onload = () => URL.revokeObjectURL(url); drawnAt = key; busy(false); return; }
    }
    busy(true);
    try {
      const E = await ctx.engine(); if (mine !== turn) return;
      const c = E.drawStill(T.look, { view: 'full', size: size[1], width: size[0], yaw: T.yaw, zoom: zoomed() });
      put(c); drawnAt = key; keep();
    } catch (err) { if (mine !== turn) return; console.warn('Avatar not drawn:', err); T.works = false; standard(); onMode(T); }
    busy(false);
  }
  // The saved look is kept on this device (one picture), so the page opens without the 3D engine next time.
  function keep() {
    const c = pic.querySelector('canvas'), key = drawnAt; if (!c || !plain() || !remember() || key !== keyFor(box())) return;
    c.toBlob(blob => blob && ctx.keep('stage', { key, blob }), 'image/webp', .92);
  }
  function mark() { host.querySelectorAll('[data-view]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.view === T.mode))); live.classList.toggle('hidden', !T.viewer); pic.classList.toggle('invisible', Boolean(T.viewer)); onMode(T); }
  const comesAlive = () => T.mode === '2d' && T.works && !T.still && (open3d || (isLively(T.look) && ctx.canMove?.()));
  async function show() { await draw(); if (comesAlive() && host.clientWidth) to3d(); }
  function flat() { T.viewer?.destroy(); T.viewer = null; T.mode = '2d'; T.yaw = FRONT; T.big = false; mark(); }
  async function to3d() {
    if (T.mode === '3d') return; T.mode = '3d'; const mine = ++turn; mark(); busy(true);
    try {
      const E = await ctx.engine(); if (mine !== turn) return;
      live.classList.remove('hidden'); T.viewer = new E.Viewer(live, T.look); T.viewer.yaw = T.yaw; if (zoomed() !== 1) T.viewer.setZoom(zoomed()); busy(false); mark();
    } catch (err) { if (mine !== turn) return; console.warn('3D view unavailable:', err); busy(false); ctx.toast('3D isn’t available on this device.', 'info'); live.replaceChildren(); flat(); draw(); }
  }
  host.addEventListener('click', (ev) => { const b = ev.target.closest('[data-view]'); if (!b) return; T.still = b.dataset.view === '2d'; if (!T.still) to3d(); else if (T.mode !== '2d') { flat(); draw(); } });
  let seen = 0; const ro = new ResizeObserver(() => { clearTimeout(seen); seen = setTimeout(() => { if (T.mode === '2d' && host.clientWidth && (drawnAt || !plain() ? drawnAt !== keyFor(box()) : T.wide !== null && T.wide !== wide())) draw(); }, 200); }); ro.observe(host);
  return {
    state: T, show, keep,
    set(look, { pop = false, yaw = null } = {}) { T.look = look; T.nod = pop; if (yaw != null) T.yaw = yaw; if (T.viewer) { T.viewer.set(look, { pop }); if (yaw != null) T.viewer.turnTo(yaw); } else show(); },
    facing: () => T.viewer ? T.viewer.yaw : T.yaw,
    turn(by) { if (T.viewer) T.viewer.turnTo((T.viewer.target ?? T.viewer.yaw) + by); else { T.yaw += by; draw(); } },
    zoom() { T.big = !T.big; if (T.viewer) T.viewer.setZoom(zoomed()); else draw(); },
    leave() { turn++; busy(false); T.still = false; if (T.mode === '3d' || !plain()) { flat(); pic.replaceChildren(); drawnAt = ''; } },
    destroy() { turn++; clearTimeout(timer); clearTimeout(seen); ro.disconnect(); T.viewer?.destroy(); T.viewer = null; }
  };
}

export function mountAvatarStudio(el, ctx) {
  const e = ctx.escapeHtml, base = ctx.base, v = ctx.version;
  const S = { look: { ...DEFAULT_AVATAR }, saved: { ...DEFAULT_AVATAR }, me: null, tab: 'looks', filter: 'all', q: '', past: [], buying: null, busy: false, status: 'loading', outfits: [], slots: OUTFITS.free, noOutfits: false, ask: null, naming: null, picked: null, want: null, hand: 'hand', first: new Set(), more: false };   // hand: which hand the next held item goes in; first: what was theirs when the page loaded, which leads each shelf; more: the whole tray is open on a phone
  const thumbs = new Map();   // look key → picture address
  let stage = null;

  // ---- what this member may wear --------------------------------------------------------------
  const open = (i) => canWear(i, S.me), fresh = () => LIST.filter(i => isReady(i, S.me));
  const keyOf = (i) => `${i.slot}:${i.id}`, mine = (i) => owns(i, S.me), gray = (i) => Boolean(S.me) && !mine(i); // gray = not theirs yet
  const got = new Set(), getting = new Set(); // collected just now: they stay in place under "New for you" until it's left
  const need = (i) => ({ season: SEASONS[i.unlock.season]?.name, pro: 'Pro', cred: `${n(i.unlock.need)} Cred`, coins: `${n(i.unlock.need)} Coins`, badge: `${BADGE_NAMES[i.unlock.badge]}${i.unlock.need > 1 ? ` ${i.unlock.need}` : ''}`, free: 'Yours' }[i.unlock.type]);
  const locked = () => wornItems(S.look).map(x => x.i).filter(i => !open(i));
  // Two things can be held at once. A database without that yet says nothing about hands, so the site doesn't offer it.
  const two = () => !S.me || S.me.hands === 2, isOn = (slot, id) => S.look[slot] === id || (slot === 'hand' && Boolean(id) && S.look.hand2 === id);
  const dirty = () => avatarKey(S.look) !== avatarKey(S.saved);
  const hidden = (i) => isAway(i, S.me) && !isOn(i.slot, i.id);   // its season hasn't opened yet

  // ---- markup ----------------------------------------------------------------------------------
  const sprite = (sheet, idx, total) => { const c = SHEET.cols, rows = Math.ceil(total / c), x = idx % c, y = Math.floor(idx / c); return `background-image:url('${base}items/${sheet}.webp?v=${v}');background-size:${c * 100}% ${rows * 100}%;background-position:${x / (c - 1) * 100}% ${rows > 1 ? y / (rows - 1) * 100 : 0}%`; };
  const picOf = (i) => { const at = Object.keys(ITEMS[i.slot]); return sprite(i.slot, at.indexOf(i.id), at.length); };
  const YOURS = `${svg(ICON.check, 'w-3 h-3 shrink-0')}<span>Yours</span>`;
  // What the standard Foo has in each place: taking something off goes back to this. Hair and face extras go back to none.
  const usual = (k) => DEFAULT_AVATAR[k] || '';
  // A picture and a name. What isn't theirs yet is gray and says what it takes, so color never carries that alone.
  const LIVE = '<span class="av-moves" title="Moves on your profile and in 3D">Live</span>';
  const tile = ({ key, on, style, name, note, ready, blank, dim, live }) => `<button type="button" data-pick="${e(key)}" aria-pressed="${on}" ${key.split(':')[1] && key.split(':')[1] !== usual(key.split(':')[0]) ? 'data-off' : ''} class="av-tile ${dim ? 'is-gray' : ''}"><span class="av-box">${blank ? svg('<circle cx="12" cy="12" r="8"/><path d="M6.5 6.5l11 11"/>', 'w-7 h-7 text-slate-300 dark:text-slate-600') : `<span class="av-pic" style="${style}"></span>`}${live ? LIVE : ''}</span><span class="av-name">${e(name)}</span>${note ? `<span class="av-price ${ready ? 'is-ready' : ''}">${e(note)}</span>` : ''}</button>`;
  const cell = (i) => { const ok = mine(i), ready = !ok && isReady(i, S.me); return tile({ key: keyOf(i), on: isOn(i.slot, i.id), name: i.name, note: ready ? 'Ready to get' : ok ? '' : need(i), ready, dim: gray(i), style: picOf(i), live: i.live }); };
  const newTile = (i) => {
    const key = keyOf(i), done = got.has(key), busy = getting.has(key);
    return `<div class="av-tile" data-new="${e(key)}"><button type="button" data-pick="${e(key)}" ${i.id === usual(i.slot) ? '' : 'data-off'} aria-pressed="${isOn(i.slot, i.id)}" aria-label="Try on ${e(i.name)}" class="av-in"><span class="av-box"><span class="av-pic" style="${picOf(i)}"></span>${i.live ? LIVE : ''}</span><span class="av-name">${e(i.name)}</span></button>${done ? `<span class="av-got">${YOURS}</span>` : `<button type="button" data-get="${e(key)}" ${busy ? 'disabled' : ''} aria-label="Get ${e(i.name)}" class="av-get">${busy ? 'Getting…' : 'Get it'}</button>`}</div>`;
  };
  function newHtml() {
    const all = LIST.filter(i => isReady(i, S.me) || got.has(keyOf(i))), part = (title, list) => list.length ? `<section><h3 class="av-shelf">${title}</h3><div class="av-grid">${list.map(newTile).join('')}</div></section>` : '';
    return `${Object.keys(SEASONS).map(s => part(`${SEASONS[s].name}, free until ${seasonDay(s, 'to')}`, all.filter(i => i.unlock.season === s))).join('')}${part('From your badges', all.filter(i => i.unlock.type === 'badge'))}${part('From your Cred', all.filter(i => i.unlock.type === 'cred').sort((a, b) => a.unlock.need - b.unlock.need))}`;
  }
  // Everything on Foo that isn't standard, in one place. Tapping one takes it off.
  function wearingHtml() {
    const face = Object.keys(FACE_TITLES).filter(k => S.look[k] !== usual(k)).map(k => tile({ key: `${k}:${S.look[k]}`, on: true, name: faceName(k, S.look[k]), note: FACE_TITLES[k], style: sprite('face', FACES.indexOf(`${k}:${S.look[k]}`), FACES.length) }));
    const items = wornItems(S.look).map(x => x.i).filter(i => i.id !== usual(i.slot)).map(i => tile({ key: `${i.slot}:${i.id}`, on: true, name: i.name, note: open(i) ? SLOTS.find(s => s.id === i.slot).name : 'Trying on', style: picOf(i) }));
    return items.length + face.length ? `<div class="av-grid">${items.concat(face).join('')}</div>` : '<div class="py-12 text-center"><p class="font-semibold text-slate-900 dark:text-white">This is the standard Foo</p><p class="fx-muted mt-1">Pick a part above to put something on.</p></div>';
  }
  // ---- complete looks, and what's within reach ----
  const lookItems = (l) => Object.entries(l.look).map(([k, id]) => ITEMS[k === 'hand2' ? 'hand' : k][id]);
  const plainLook = () => ({ ...DEFAULT_AVATAR, ...Object.fromEntries(['skin', 'hairColor', ...Object.keys(FACE_OPTIONS)].map(k => [k, S.look[k]])) });
  const dressed = (l) => { const o = { ...plainLook(), ...l.look }; if (!two()) o.hand2 = null; return normalize(o); };
  function looksHtml() {
    const now = avatarKey(S.look);
    const card = (l, i) => {
      const list = lookItems(l), n = list.length, have = list.filter(mine).length, all = have === n, on = avatarKey(dressed(l)) === now, rows = Math.ceil(LOOKS.length / LOOK_SHEET.cols);
      const at = `background-image:url('${base}items/looks.webp?v=${v}');background-size:${LOOK_SHEET.cols * 100}% ${rows * 100}%;background-position:${i % LOOK_SHEET.cols / (LOOK_SHEET.cols - 1) * 100}% ${Math.floor(i / LOOK_SHEET.cols) / (rows - 1) * 100}%`;
      return `<button type="button" data-look="${l.id}" aria-pressed="${on}" class="av-look"><span class="av-look-pic" style="${at}" aria-hidden="true"></span><span class="av-look-text"><span class="av-look-name">${e(l.name)}</span><span class="av-look-note">${e(l.note)}</span><span class="av-look-have ${all ? 'is-all' : ''}">${all ? `${svg(ICON.check, 'w-3 h-3 shrink-0')}All yours` : `${have} of ${n} yours`}</span></span></button>`;
    };
    return `<div class="space-y-7">${almostHtml()}<section><h2 class="av-h">Pick a look</h2><p class="fx-muted mb-4">One tap dresses your Foo. Your face and hair stay the same, and you can change any piece after.</p><div class="av-looks">${LOOKS.map(card).join('')}</div></section></div>`;
  }
  // The closest few things to earn, each with how far along they are.
  function almostHtml() {
    const list = S.me ? closest(S.me, ctx.badgeNear).slice(0, 4) : []; if (!list.length) return '';
    return `<section><h2 class="av-h">Almost yours!</h2><div class="av-near no-scrollbar">${list.map(({ i, pct, left }) => `<a href="#/item/${i.slot}/${i.id}" class="av-near-row"><span class="av-pic" style="${picOf(i)}"></span><span class="min-w-0 flex-1"><span class="block truncate font-semibold text-slate-900 dark:text-white">${e(i.name)}</span><span class="av-bar" role="progressbar" aria-valuenow="${Math.round(pct)}" aria-valuemin="0" aria-valuemax="100" aria-label="${e(i.name)}"><i style="width:${Math.max(4, Math.min(100, pct)).toFixed(0)}%"></i></span><span class="block truncate fx-muted">${e(left)}</span></span></a>`).join('')}</div></section>`;
  }
  // Hair and faces in the member's own colors. The ready-made pictures show first, then each is redrawn.
  const faceShots = new Map(); let faceTurn = 0, facesFor = '';
  async function ownFaces() {
    const { skin, hairColor } = S.look, mineNow = ++faceTurn, tiles = [...el.querySelectorAll('#av-grid [data-pick]')].filter(b => FACE_TITLES[b.dataset.pick.split(':')[0]]);
    if (!tiles.length || (stage && !stage.state.works)) return;
    let E; try { E = await ctx.engine(); } catch { return; }
    for (const b of tiles) {
      if (mineNow !== faceTurn) return; const [k, id] = b.dataset.pick.split(':'), key = `${k}:${id}:${skin}:${hairColor}`, pic = b.querySelector('.av-pic'); if (!b.isConnected || !pic) continue;
      if (!faceShots.has(key)) { await new Promise(ok => setTimeout(ok)); if (mineNow !== faceTurn) return; try { faceShots.set(key, E.facePicture(k, id, SHEET.size, { skin, hairColor }).toDataURL('image/webp', .86)); } catch { return; } }
      pic.style.cssText = `background-image:url('${faceShots.get(key)}');background-size:cover`;
    }
  }
  const swatches = (key, list, now, label) => `<section><h3 class="av-shelf">${label}</h3><div class="flex flex-wrap gap-2.5">${list.map((c, i) => `<button type="button" data-set="${key}:${i}" aria-pressed="${now === i}" aria-label="${e(c.name || `${label} ${i + 1}`)}" title="${e(c.name || '')}" class="av-swatch" style="background:${c.c || c}"></button>`).join('')}</div></section>`;
  // Which hand the next tap fills, with what each one holds.
  function handsHtml() {
    if (!two()) return '';
    return `<div data-hands class="av-hands" role="group" aria-label="Which hand">${[['hand', 'One hand'], ['hand2', 'Other hand']].map(([k, t]) => { const i = ITEMS.hand[S.look[k]]; return `<button type="button" data-hand="${k}" aria-pressed="${S.hand === k}"><span class="av-pic" style="${i ? picOf(i) : ''}">${i ? '' : svg(ICON.plus, 'w-4 h-4 text-slate-400')}</span><span class="min-w-0"><span class="block fx-muted">${t}</span><span class="block truncate font-semibold text-slate-900 dark:text-white">${i ? e(i.name) : 'Empty'}</span></span></button>`; }).join('')}</div>`;
  }
  const found = () => { const q = S.q.trim().toLowerCase(); return LIST.filter(i => (q ? `${i.name} ${SLOTS.find(s => s.id === i.slot).name}`.toLowerCase().includes(q) : i.slot === S.tab) && !hidden(i)); };
  function gridHtml() {
    const q = S.q.trim();
    if (!q && S.tab === 'new') return newHtml();
    if (!q && S.tab === 'looks') return looksHtml();
    if (!q && S.tab === 'wearing') return wearingHtml();
    if (!q && S.tab === 'outfits') return outfitsHtml();
    if (!q && S.tab === 'face') {
      const row = (k) => `<section><h3 class="av-shelf">${FACE_TITLES[k]}</h3><div class="av-grid">${FACE_OPTIONS[k].map(id => tile({ key: `${k}:${id}`, on: S.look[k] === id, name: faceName(k, id), style: sprite('face', FACES.indexOf(`${k}:${id}`), FACES.length) })).join('')}</div></section>`;
      return `${swatches('skin', SKINS, S.look.skin, 'Skin')}${row('hair')}${swatches('hairColor', HAIR_COLORS, S.look.hairColor, 'Hair color')}${['eyes', 'mouth', 'facial', 'extra'].map(row).join('')}`;
    }
    const slot = SLOTS.find(s => s.id === S.tab), list = found().filter(i => S.filter === 'all' ? true : S.filter === 'mine' ? mine(i) : i.unlock.type === S.filter);
    if (q) return list.length ? `<div class="av-grid">${list.map(cell).join('')}</div>` : '<p class="py-12 text-center fx-muted">Nothing matches that search.</p>';
    const none = !slot.required && S.filter === 'all' ? tile({ key: `${slot.id}:`, on: !S.look[slot.id === 'hand' ? S.hand : slot.id], name: 'None', blank: true }) : '';
    if (!list.length && !none) return '<p class="py-12 text-center fx-muted">Nothing here with that filter yet.</p>';
    let rows = shelve(slot.id, list, (i) => S.first.has(keyOf(i)));
    // A filter can leave one or two items per shelf, so they share a single grid: cheapest first, or what this season offers first.
    const rank = { coins: (i) => i.unlock.need, cred: (i) => i.unlock.need, season: (i) => seasonOpen(i.unlock.season) ? 0 : 1 }[S.filter];
    if (S.filter !== 'all' && (rank || list.length < rows.length * 4)) { const all = rows.flatMap(r => r.items); rows = [{ name: '', items: rank ? all.sort((a, b) => rank(a) - rank(b)) : all }]; }
    return rows.map((r, k) => `<section>${r.name ? `<h3 class="av-shelf">${r.name}</h3>` : ''}<div class="av-grid ${slot.id === 'scene' ? 'is-wide' : ''}">${k ? '' : none}${r.items.map(cell).join('')}</div></section>`).join('');
  }
  function outfitsHtml() {
    const pro = S.slots > OUTFITS.free, act = (kind, slot, icon, label) => `<button type="button" data-outfit="${kind}:${slot}" title="${label}" aria-label="${label}" class="av-mini">${svg(ICON[icon], 'w-3.5 h-3.5')}</button>`;
    if (!S.me) return `<div class="py-10 text-center"><p class="font-semibold text-slate-900 dark:text-white">${ctx.signedIn() ? 'Your outfits couldn’t load' : 'Save outfits and switch in one tap'}</p><p class="fx-muted mt-1">${ctx.signedIn() ? 'Check your connection, then try again.' : `Free accounts keep ${OUTFITS.free}. Pro keeps ${OUTFITS.pro}.`}</p><button type="button" data-act="${ctx.signedIn() ? 'retry' : 'signup'}" class="btn btn-main mt-4">${ctx.signedIn() ? 'Try again' : 'Sign up free'}</button></div>`;
    const by = new Map(S.outfits.map(o => [o.slot, o])), shut = S.outfits.filter(o => o.locked), now = avatarKey(S.look);
    const frame = (slot, body, extra = '') => `<li class="av-outfit ${extra}" data-slot="${slot}">${body}</li>`;
    const picture = (o) => { const url = thumbs.get(avatarKey(o.look)); return `<span class="av-shot ${url ? '' : 'fx-skel'}">${url ? `<img src="${url}" alt="">` : ''}</span>`; };
    const cards = [];
    for (let slot = 1; slot <= OUTFITS.pro; slot++) {
      const o = by.get(slot);
      if (!o) {
        if (slot <= S.slots) cards.push(frame(slot, `<button type="button" data-outfit="add:${slot}" ${S.busy ? 'disabled' : ''} class="av-empty">${svg(ICON.plus, 'w-5 h-5')}<span class="font-semibold">Save this look</span></button>`));
        continue;
      }
      const name = `<span class="block truncate font-semibold text-slate-900 dark:text-white" title="${e(o.name)}">${e(o.name)}</span>`;
      if (S.ask === `del:${slot}` || S.ask === `put:${slot}`) {
        const del = S.ask.startsWith('del');
        cards.push(frame(slot, `${picture(o)}<div class="av-outfit-text"><span class="block font-semibold text-slate-900 dark:text-white">${del ? `Delete “${e(o.name)}”?` : 'Replace it with the look you have on?'}</span><span class="flex gap-1.5 mt-2"><button type="button" data-outfit="${del ? 'delete' : 'replace'}:${slot}" ${S.busy ? 'disabled' : ''} class="px-2.5 py-1 rounded-lg font-semibold text-white ${del ? 'bg-rose-600 hover:bg-rose-500' : 'bg-emerald-600 hover:bg-emerald-500'}">${del ? 'Delete' : 'Replace'}</button><button type="button" data-outfit="cancel:${slot}" class="fx-chip">Keep it</button></span></div>`));
      } else if (o.locked) {
        cards.push(frame(slot, `${picture(o)}<span class="av-lock">${svg(ICON.lock, 'w-3 h-3')}Locked</span><div class="av-outfit-text">${name}<span class="block fx-muted mt-0.5">Resubscribe to Pro to wear it</span><span class="flex items-center gap-1 mt-2"><button type="button" data-go="membership" class="fx-chip mr-auto">See Pro</button>${act('del', slot, 'bin', `Delete ${e(o.name)}`)}</span></div>`, 'is-locked'));
      } else {
        const on = avatarKey(o.look) === now, title = S.naming === slot ? `<form data-name-form="${slot}"><input maxlength="24" value="${e(o.name)}" aria-label="Outfit name" class="fx-input !py-1 !px-2 w-full"></form>` : `<span class="flex items-center gap-1 -mr-1"><span class="min-w-0 flex-1">${name}</span>${act('name', slot, 'pen', `Rename ${e(o.name)}`)}</span>`;
        cards.push(frame(slot, `${picture(o)}<div class="av-outfit-text">${title}<span class="flex items-center gap-0.5 mt-1.5 -mr-1"><button type="button" data-outfit="wear:${slot}" ${on && !dirty() || S.busy ? 'disabled' : ''} class="fx-chip mr-auto disabled:opacity-60">${on && !dirty() ? 'Wearing' : 'Wear'}</button>${act('put', slot, 'swap', `Replace ${e(o.name)} with this look`)}${act('del', slot, 'bin', `Delete ${e(o.name)}`)}</span></div>`, on ? 'is-on' : ''));
      }
    }
    if (!pro && !shut.length) cards.push(frame(0, `<button type="button" data-go="membership" class="av-empty">${svg(ICON.lock, 'w-4 h-4')}<span class="font-semibold">${OUTFITS.pro - OUTFITS.free} more with Pro</span></button>`));
    const note = shut.length ? `<p class="mb-4 rounded-xl bg-slate-100 dark:bg-slate-800/70 px-3 py-2.5 text-slate-700 dark:text-slate-200"><span class="font-semibold">Your Pro outfits are safe.</span> They open again when you’re back on Pro.</p>` : '';
    return `${note}<ul class="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-3">${cards.join('')}</ul>`;
  }
  async function fillThumbs() {   // outfit pictures: drawn once per device, then kept
    for (const o of S.outfits) {
      const k = avatarKey(o.look); if (!thumbs.has(k)) { try { thumbs.set(k, (await ctx.picture(o.look, 'full')).url); } catch { thumbs.set(k, `${base}foo.webp?v=${v}`); } }
      const shot = el.querySelector(`[data-slot="${o.slot}"] .av-shot`); if (shot && !shot.firstChild) { shot.classList.remove('fx-skel'); shot.innerHTML = `<img src="${thumbs.get(k)}" alt="">`; }
    }
  }
  function trayHtml() {
    const shut = locked(), last = S.picked && isOn(...S.picked) ? ITEMS[S.picked[0]]?.[S.picked[1]] : null, l = last ? [last, ...shut.filter(i => i !== last)] : shut;
    const grip = (S.tab === 'hand' || last?.slot === 'hand') && gripOf(S.look), spare = last?.slot === 'hand' && two() && S.look.hand && !S.look.hand2; if (!l.length && !grip) return '';
    const holding = grip ? `<div class="flex items-center gap-2"><span class="fx-muted max-lg:hidden">Hold it with</span><div class="fx-seg" role="group" aria-label="Hold it with">${[['one', 'One hand'], ['both', 'Both hands']].map(([k, t]) => `<button type="button" data-grip="${k}" aria-pressed="${grip === k}">${t}</button>`).join('')}</div></div>` : '';
    const more = spare ? S.hand === 'hand2' ? '<span class="fx-muted">Now tap something for the other hand.</span>' : `<button type="button" data-hand="hand2" class="fx-chip">${svg(ICON.plus, 'w-3 h-3')}Other hand</button>` : '';
    const rest = l.length > 1 ? `<button type="button" data-act="more" aria-expanded="${S.more}" class="av-more">${S.more ? 'Show less' : `${l.length - 1} ${shut.includes(last) || !last ? 'more ' : ''}you don’t have yet`}</button>` : '';
    const foot = `${rest}${holding}${more}${shut.length > 1 && S.me ? '<button type="button" data-act="owned" class="fx-chip">Keep only what’s mine</button>' : ''}`;
    const m = S.me, line = (i) => {
      const u = i.unlock, key = `${i.slot}:${i.id}`; let why, act = '';
      const collect = `<button type="button" data-get="${e(key)}" ${getting.has(key) ? 'disabled' : ''} class="btn btn-main">${getting.has(key) ? 'Getting…' : 'Get it'}</button>`;
      const get = (text) => `<a href="#/item/${i.slot}/${i.id}" class="btn btn-main">${text}</a>`;
      if (isReady(i, m)) { why = 'You unlocked it. Get it to keep it.'; act = collect; }
      else if (open(i)) why = mine(i) ? SLOTS.find(s => s.id === i.slot).name : `Not yours yet (${need(i)}). You can wear it as an admin.`;
      else if (u.type === 'season') { const on = seasonOpen(u.season); why = on ? `Free until ${seasonDay(u.season, 'to')}` : `Comes back ${seasonDay(u.season, 'from')}`; act = on ? get('Get it') : ''; }
      else if (u.type === 'pro') { why = 'Part of Pro'; act = '<button type="button" data-go="membership" class="fx-chip">See Pro</button>'; }
      else if (u.type === 'cred') { why = m ? `${n(m.cred)} of ${n(u.need)} Cred` : `Unlocks at ${n(u.need)} Cred`; act = '<button type="button" data-go="cred-guide" class="fx-chip">Earn Cred</button>'; }
      else if (u.badge === 'plus_one') { why = 'You and a friend each get one'; act = window.folioFriends.ready() ? '<button type="button" data-go="friend" class="fx-chip">Bring a friend</button>' : ''; }
      else if (u.badge === 'hometown') { why = 'For the best month in your state or region'; act = '<button type="button" data-go="local" class="fx-chip">Local board</button>'; }
      else if (u.badge === 'explorer') { why = 'Comes with Foo’s checklist'; act = window.folioFirsts.ready() ? '<button type="button" data-go="checklist" class="fx-chip">Open the checklist</button>' : ''; }
      else if (u.type === 'badge') { why = `Comes with the ${BADGE_NAMES[u.badge]} badge${u.need > 1 ? `, level ${u.need}` : ''}`; act = '<button type="button" data-go="badges" class="fx-chip">See badges</button>'; }
      else { const short = m && m.coins < u.need; why = short ? `${n(m.coins)} of ${n(u.need)} Coins` : `${n(u.need)} Coins, yours to keep`; act = m && !short ? `<button type="button" data-buy="${e(key)}" ${S.busy ? 'disabled' : ''} class="btn btn-main">${S.buying === key ? `Confirm, spend ${n(u.need)}` : 'Buy'}</button>` : short ? '<button type="button" data-go="coins-guide" class="fx-chip">Get Coins</button>' : ''; }
      return `<li class="av-line"><span class="av-pic" style="${picOf(i)}" aria-hidden="true"></span><span class="min-w-0 flex-1"><a href="#/item/${i.slot}/${i.id}" class="block font-semibold text-slate-900 dark:text-white truncate underline decoration-slate-300 dark:decoration-slate-600 underline-offset-4 hover:decoration-current" title="About ${e(i.name)}">${e(i.name)}</a><span class="block fx-muted mt-0.5">${e(why)}</span></span>${act || `<a href="#/item/${i.slot}/${i.id}" class="fx-chip">Details</a>`}${SLOTS.find(s => s.id === i.slot).required && open(i) ? '' : `<button type="button" data-pick="${e(i.slot === 'hand' ? key : `${i.slot}:`)}" aria-label="Take off ${e(i.name)}" class="fx-chip av-off"><span>Take off</span>${svg(ICON.close, 'w-4 h-4')}</button>`}</li>`;
    };
    return `<div class="av-tray ${S.more ? 'is-open' : ''}">${l.length ? `<ul aria-label="${shut.length ? 'Trying on' : 'Wearing'}">${l.map(line).join('')}</ul>` : ''}${foot ? `<div class="av-tray-foot">${foot}</div>` : ''}</div>`;
  }
  const saveLabel = () => S.busy ? 'Saving…' : !dirty() ? 'Saved' : !S.me ? 'Sign up to save' : 'Save';
  const ctl = (act, title, icon, cls) => `<button type="button" data-act="${act}" title="${title}" aria-label="${title}" class="${cls}">${svg(ICON[icon])}</button>`;
  const tabPic = (id) => { const k = TAB_PICTURES.indexOf(id), last = TAB_PICTURES.length - 1; return id === 'wearing' ? `<img data-av="@me" src="${base}foo.webp?v=${v}" alt="" class="av-tab-pic is-me">` : `<span class="av-tab-pic ${id === 'scene' ? 'is-scene' : ''}" style="background-image:url('${base}items/tabs.webp?v=${v}');background-size:${TAB_PICTURES.length * 100}% 100%;background-position:${k / last * 100}% 0"></span>`; };
  el.innerHTML = `<div class="av-page text-xs">
    <div class="av-top">
      <h1 class="text-xl font-bold tracking-tight text-slate-900 dark:text-white">Your Foo</h1>
      <label class="av-find">${svg(ICON.find)}<input id="av-q" type="search" placeholder="Search items" aria-label="Search all items" class="fx-input"></label>
      <div id="av-purse"></div>
      <p id="av-count" class="text-sm fx-muted"></p>
    </div>
    <div id="av-side">
      <div class="av-frame"><div id="av-stage"></div>
        ${ctl('zoom', 'Zoom in or out', 'zoom', 'av-ctl av-zoom')}${ctl('left', 'Turn left', 'left', 'av-ctl av-turn')}${ctl('right', 'Turn right', 'right', 'av-ctl av-turn is-right')}
        <button type="button" id="av-save"></button>
        <div class="av-tools" role="group" aria-label="Tools">${ctl('undo', 'Undo', 'undo', '')}${ctl('shuffle', 'Shuffle: surprise me', 'shuffle', '')}${ctl('reset', 'Back to the standard Foo', 'reset', '')}${ctl('download', 'Download a picture', 'save', '')}</div>
      </div>
      <div class="av-under">
        <div id="av-tray"></div>
        <div id="av-draft" class="hidden av-draft"><span>You’re trying this on. Everyone still sees your saved Foo.</span><button type="button" data-act="saved" class="fx-chip shrink-0">Back to saved</button></div>
      </div>
    </div>
    <div id="av-tabs" class="no-scrollbar" role="group" aria-label="Parts">${TABS.map(g => `<div class="av-tab-group">${g.map(t => `<button type="button" data-tab-id="${t.id}" aria-pressed="false" ${t.id === 'new' ? 'hidden' : ''} class="av-tab">${tabPic(t.id)}<span>${t.name}</span>${t.id === 'new' ? '<b data-news></b>' : ''}</button>`).join('')}</div>`).join('')}</div>
    <div id="av-items">
      <div id="av-head"><div class="min-w-0"><h2 id="av-part"></h2><p id="av-legend" class="fx-muted"></p></div><div class="fx-seg max-w-full !flex-nowrap overflow-x-auto no-scrollbar" role="group" aria-label="Filter" id="av-filters"></div></div>
      <div id="av-holding"></div>
      <div id="av-grid"></div>
    </div>
  </div>`;
  const $ = (id) => el.querySelector(`#${id}`);
  let shown = '';   // the tab on screen
  function paint(grid = true) {
    const q = S.q.trim(), news = fresh().length; if (S.tab !== 'new') got.clear(); else if (!news && !got.size) S.tab = 'looks';
    const at = q ? 'search' : S.tab, part = ALL_TABS.find(t => t.id === at), plain = PLAIN_TABS.includes(at), changed = at !== shown;
    $('av-count').innerHTML = stage && !stage.state.works ? 'This device can’t draw your look, but you can still pick and save it.' : `Tap to put it on. Tap again to take it off.${stage?.state.mode === '3d' ? '<span class="max-sm:hidden"> Drag to turn.</span>' : ''}`;
    $('av-purse').innerHTML = S.me ? `<button type="button" data-go="coins" title="Your Coins">${ctx.icons.coin}<b>${n(S.me.coins)}</b></button><button type="button" data-go="cred-guide" title="Your Cred">${ctx.icons.cred}<b>${n(S.me.cred)}</b></button>` : '';
    for (const b of el.querySelectorAll('[data-tab-id]')) { const id = b.dataset.tabId; b.hidden = id === 'new' ? !news && !got.size : id === 'outfits' && S.noOutfits; b.setAttribute('aria-pressed', String(id === at)); }
    const count = el.querySelector('[data-news]'); count.textContent = news || ''; count.hidden = !news;
    if (changed) { shown = at; const row = $('av-tabs'), b = row.querySelector('[aria-pressed="true"]'); if (b) row.scrollTo({ left: b.offsetLeft - (row.clientWidth - b.offsetWidth) / 2, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); }
    el.firstElementChild.classList.toggle('is-loose', at === 'outfits');

    // the heading, and only the filters that would find something here
    const here = plain ? [] : found(), kinds = new Set(here.map(i => i.unlock.type)), filters = plain ? [] : FILTERS.filter(([id]) => id === 'all' || (id === 'mine' ? here.some(i => !mine(i)) : kinds.has(id)));
    if (!plain && !filters.some(f => f[0] === S.filter)) S.filter = 'all';
    $('av-head').hidden = at === 'looks'; $('av-part').textContent = q ? 'Search results' : part.title || part.name; $('av-legend').textContent = at === 'new' ? !news ? 'You got them all. Tap a picture to try it on.' : `You unlocked ${news === 1 ? 'this. Get it' : 'these. Get each one'} and it’s yours to keep.` : at === 'wearing' ? 'Tap something to take it off.' : at === 'outfits' ? S.me ? `Save ${S.slots > OUTFITS.free ? `up to ${S.slots}` : S.slots} outfits and switch in one tap.` : '' : here.some(gray) ? 'Gray ones are waiting to be earned.' : '';
    $('av-filters').hidden = filters.length < 3; $('av-filters').innerHTML = filters.map(([id, t]) => `<button type="button" data-filter="${id}" aria-pressed="${S.filter === id}">${id === 'mine' && !S.me ? 'Free' : id === 'season' ? '<span class="max-sm:hidden">Seasonal</span><span class="sm:hidden">Season</span>' : t}</button>`).join('');
    $('av-holding').innerHTML = at === 'hand' ? handsHtml() : '';

    if (grid || at === 'outfits' || at === 'wearing') { $('av-grid').innerHTML = gridHtml(); if (at === 'outfits') { fillThumbs(); const i = el.querySelector('[data-name-form] input'); if (i) { i.focus(); i.select(); } } }
    else if (at === 'looks') el.querySelectorAll('[data-look]').forEach(b => b.setAttribute('aria-pressed', String(avatarKey(dressed(LOOKS.find(l => l.id === b.dataset.look))) === avatarKey(S.look))));
    else el.querySelectorAll('[data-pick]').forEach(b => { const [k, id] = b.dataset.pick.split(':'); if (b.hasAttribute('aria-pressed')) b.setAttribute('aria-pressed', String(k === 'hand' ? (id ? isOn(k, id) : !S.look[S.hand]) : (S.look[k] || '') === id)); });
    el.querySelectorAll('[data-set]').forEach(b => { const [k, i] = b.dataset.set.split(':'); b.setAttribute('aria-pressed', String(S.look[k] === Number(i))); });
    if (at === 'face') { const c = `${S.look.skin}:${S.look.hairColor}`; if (grid || c !== facesFor) { facesFor = c; ownFaces(); } } else faceTurn++;

    $('av-tray').innerHTML = trayHtml(); el.firstElementChild.classList.toggle('has-tray', Boolean($('av-tray').firstChild));
    const s = $('av-save'), clean = !dirty(); s.hidden = clean && !S.me; s.innerHTML = clean && !S.busy ? `${svg(ICON.check, 'w-3.5 h-3.5')}Saved` : saveLabel(); s.classList.toggle('is-clean', clean); s.disabled = S.busy || clean || (Boolean(S.me) && locked().length > 0); s.title = S.me && locked().length ? 'Take off or unlock the items you are trying on first' : '';
    el.querySelector('[data-act="undo"]').disabled = !S.past.length;
    $('av-draft').classList.toggle('hidden', !S.me || S.busy || clean);
  }
  // A new tab starts at its top, under whatever stays in view, however far down the last one was.
  function toTop() { const y = $('av-items').getBoundingClientRect().top - $('av-tabs').getBoundingClientRect().bottom; if (y < 0) scrollBy({ top: y }); }
  function wear(next, { grid = false, pop = true, keep = true, yaw = null } = {}) {
    if (keep) { S.past.push(S.look); if (S.past.length > 60) S.past.shift(); }
    S.look = normalize(next); S.buying = null; stage.set(S.look, { pop, yaw }); paint(grid);
    try { dirty() ? localStorage.setItem(DRAFT, JSON.stringify(S.look)) : localStorage.removeItem(DRAFT); } catch { /* private mode */ }
  }
  // Puts something in the chosen hand, or takes it out of whichever hand has it. '' empties the chosen hand.
  function hold(id) {
    const next = { ...S.look }, yaw = Math.cos(stage.facing()) < .3 ? FRONT : null; if (!two()) S.hand = 'hand';
    if (id && isOn('hand', id)) { next[next.hand === id ? 'hand' : 'hand2'] = null; S.picked = null; wear(next, { yaw }); S.hand = S.look.hand && two() ? 'hand2' : 'hand'; }
    else { next[S.hand] = id || null; S.picked = id ? ['hand', id] : null; wear(next, { yaw }); if (id) S.hand = S.look.hand2 === id ? 'hand2' : 'hand'; }
    paint(false);
  }
  function shuffle() {
    const o = { ...DEFAULT_AVATAR, skin: Math.floor(Math.random() * SKINS.length), hairColor: Math.floor(Math.random() * HAIR_COLORS.length) };
    o.hair = pick(FACE_OPTIONS.hair); o.eyes = pick(FACE_OPTIONS.eyes); o.mouth = pick(FACE_OPTIONS.mouth); if (Math.random() < .2) o.facial = pick(FACE_OPTIONS.facial); if (Math.random() < .4) o.extra = pick(FACE_OPTIONS.extra);
    const odds = { hat: .5, eyewear: .45, neck: .3, hand: .5, back: .25, pet: .4 };
    for (const s of SLOTS) if (s.required || Math.random() < odds[s.id]) { const ok = LIST.filter(i => i.slot === s.id && open(i) && !isAway(i, S.me)); if (ok.length) o[s.id] = pick(ok).id; }
    wear(o);
  }

  // ---- saving and buying -----------------------------------------------------------------------
  async function save() {
    if (!S.me) { ctx.signUp(); return; }
    if (S.busy || locked().length) return; S.busy = true; paint(false);
    const look = Object.fromEntries(Object.entries(S.look).filter(([, x]) => x != null)), { error } = await ctx.rpc('save_avatar', { look });
    S.busy = false;
    if (error) ctx.toast(ctx.message(error, 'Couldn’t save your avatar. Try again.'), 'error');
    else { S.saved = { ...S.look }; try { localStorage.removeItem(DRAFT); } catch { /* private mode */ } ctx.onSaved(isStandard(S.look) ? null : look); stage.keep(); ctx.toast('Saved. That’s you across Folio now.', 'success'); }
    paint(false);
  }
  // ---- saved outfits ---------------------------------------------------------------------------
  async function outfit(kind, slot) {
    if (kind === 'cancel') { S.ask = null; paint(); return; }
    if (kind === 'del' || kind === 'put') { S.ask = `${kind}:${slot}`; S.naming = null; paint(); return; }
    if (kind === 'name') { S.naming = slot; S.ask = null; paint(); return; }
    if (S.busy) return;
    const putting = kind === 'add' || kind === 'replace', o = S.outfits.find(x => x.slot === slot);
    if (putting && locked().length) { S.ask = null; paint(); ctx.toast('Take off or unlock the items you’re trying on first.', 'info'); return; }
    S.busy = true; paint(false);
    const look = Object.fromEntries(Object.entries(S.look).filter(([, x]) => x != null));
    const { data, error } = putting ? await ctx.rpc('save_outfit', { p_slot: slot, p_look: look }) : kind === 'delete' ? await ctx.rpc('delete_outfit', { p_slot: slot }) : await ctx.rpc('wear_outfit', { p_slot: slot });
    S.busy = false; S.ask = null;
    if (error) { ctx.toast(ctx.message(error, 'That didn’t go through. Try again.'), 'error'); paint(); if (error.message === 'pro_slot') loadOutfits(); return; }
    if (putting) { S.outfits = [...S.outfits.filter(x => x.slot !== slot), data].sort((a, b) => a.slot - b.slot); if (kind === 'add') S.naming = slot; ctx.toast(kind === 'add' ? 'Outfit saved. Give it a name.' : `“${data.name}” updated.`, 'success'); }
    else if (kind === 'delete') { S.outfits = S.outfits.filter(x => x.slot !== slot); ctx.toast(`“${o.name}” deleted.`, 'success'); }
    else {
      S.saved = normalize(data.look); wear(data.look); ctx.onSaved(isStandard(S.saved) ? null : data.look);
      ctx.toast(data.left_out.length ? `Wearing “${o.name}” without ${data.left_out.join(', ')}, which ${data.left_out.length > 1 ? 'aren’t' : 'isn’t'} unlocked right now.` : `You’re wearing “${o.name}” across Folio now.`, data.left_out.length ? 'info' : 'success');
    }
    paint();
  }
  async function rename(slot, value) {
    if (S.naming !== slot) return; S.naming = null;
    const o = S.outfits.find(x => x.slot === slot), was = o?.name, next = value.replace(/\s+/g, ' ').trim(); if (!o || !next || next === was) { paint(); return; }
    o.name = next; paint();
    const { data, error } = await ctx.rpc('rename_outfit', { p_slot: slot, p_name: next });
    o.name = error ? was : data; if (error) ctx.toast(ctx.message(error, 'Couldn’t rename it. Try again.'), 'error'); if (S.naming == null) paint();
  }
  async function loadOutfits() {
    if (!S.me) return; const { data, error } = await ctx.rpc('my_outfits');
    if (error) { S.noOutfits = true; if (S.tab === 'outfits') S.tab = 'looks'; if (error.code !== 'PGRST202') console.warn('Outfits:', error.message); }
    else { S.noOutfits = false; S.outfits = data?.outfits || []; S.slots = data?.slots || OUTFITS.free; }
    paint();
  }
  async function buy(key) {
    if (S.buying !== key) { S.buying = key; paint(false); return; }
    if (S.busy) return; S.busy = true; paint(false);
    const [slot, item] = key.split(':'), { data, error } = await ctx.rpc('buy_avatar_item', { p_slot: slot, p_item: item });
    S.busy = false; S.buying = null;
    if (error) ctx.toast(ctx.message(error, 'That didn’t go through. No Coins were spent.'), 'error');
    else { S.me.owned.add(key); S.me.coins = data?.coins ?? S.me.coins; ctx.onCoins?.(); ctx.gotIt?.(S.me.ready); ctx.toast(`${ITEMS[slot][item].name} is yours. Save to wear it.`, 'success'); }
    paint();
  }
  // Collecting right here. Only this item's tile is redrawn, so tapping quickly through the list never loses a tap.
  async function get(key) {
    const [slot, id] = key.split(':'), i = ITEMS[slot]?.[id], me = S.me; if (!i || !me || getting.has(key)) return;
    const redraw = () => { const t = el.querySelector(`[data-new="${key}"]`); if (t) t.outerHTML = newTile(i); };
    getting.add(key); redraw(); paint(false);
    const { error } = await ctx.rpc('collect_avatar_item', { p_slot: slot, p_item: id }); getting.delete(key); if (S.me !== me) return;
    if (error) { ctx.toast(ctx.message(error, 'That didn’t go through. Try again.'), 'error'); redraw(); paint(false); return; }
    me.owned.add(key); if (me.ready) me.ready = me.ready.filter(r => r.slot !== slot || r.id !== id); ctx.gotIt?.(me.ready);
    if (S.tab === 'new' && !S.q) { got.add(key); redraw(); el.querySelector(`[data-new="${key}"]`)?.classList.add('is-new'); paint(!fresh().length); }
    else { ctx.toast(`${i.name} is yours.`, 'success'); paint(); }
  }
  async function download() {
    let b; try { b = await (await ctx.engine()).snapshot(S.look, { size: 1024, view: 'full', type: 'image/png', solid: true }); } catch { ctx.toast('The picture couldn’t be made on this device.', 'error'); return; }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(b); a.download = 'my-foo.png'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }
  async function load() {
    S.status = 'loading'; paint();
    let me = null; if (ctx.signedIn()) { const { data, error } = await ctx.rpc('my_avatar'); if (error) ctx.toast('Couldn’t load your items. You can still try things on.', 'error'); else me = data; }
    if (me) ctx.loaded(me.ready);
    S.me = me && { ...me, owned: new Set(me.owned || []) }; S.saved = normalize(me?.look); S.status = 'ready'; S.first = new Set(LIST.filter(i => mine(i) || isReady(i, S.me)).map(keyOf));
    let draft = null; try { draft = JSON.parse(localStorage.getItem(DRAFT) || 'null'); } catch { /* unreadable draft */ }
    if (draft) { draft = normalize(draft); for (const x of wornItems(draft)) if (isAway(x.i, S.me) && S.saved[x.at] !== x.i.id) draft[x.at] = DEFAULT_AVATAR[x.at]; }   // tried on while its season was open
    S.past = []; S.outfits = []; S.ask = S.naming = null; S.look = normalize(draft || S.saved); stage.set(S.look); paint(); if (S.want) { const w = S.want; S.want = null; tryOn(...w); } await loadOutfits();
  }
  // Opens the wardrobe on one part, with an item from its own page put on.
  function tryOn(slot, id) {
    if (S.status !== 'ready') { S.want = [slot, id]; return; }
    S.tab = slot; S.filter = 'all'; S.q = ''; $('av-q').value = '';
    S.hand = 'hand'; if (!id || isOn(slot, id)) { S.picked = id ? [slot, id] : null; paint(); return; }
    S.picked = [slot, id]; wear({ ...S.look, [slot]: id }, { grid: true, yaw: seenFromBehind(slot, id) ? 2.7 : FRONT });
  }

  // ---- events ----------------------------------------------------------------------------------
  el.addEventListener('click', (ev) => {
    const b = ev.target.closest('button'); if (!b || !el.contains(b)) return; const d = b.dataset;
    if (d.grip) wear({ ...S.look, grip: d.grip }, { yaw: Math.cos(stage.facing()) < .3 ? FRONT : null });
    else if (d.hand) { S.hand = d.hand; const here = S.tab === 'hand' && !S.q; if (!here) { S.tab = 'hand'; S.filter = 'all'; S.q = ''; $('av-q').value = ''; } if (here) S.picked = S.look[d.hand] ? ['hand', S.look[d.hand]] : null; paint(!here); }
    else if (d.pick?.startsWith('hand:')) hold(d.pick.slice(5));
    else if (d.pick != null) { const [k, to] = d.pick.split(':'), slot = SLOTS.find(s => s.id === k), off = to && (S.look[k] || '') === to, id = off ? '' : to; if (off && to === usual(k)) return; if (slot) S.picked = id ? [k, id] : null; wear({ ...S.look, [k]: id || DEFAULT_AVATAR[k] }, { yaw: seenFromBehind(k, id) ? 2.7 : Math.cos(stage.facing()) < .3 ? FRONT : null }); }
    else if (d.look) { const l = LOOKS.find(x => x.id === d.look), on = b.getAttribute('aria-pressed') === 'true'; S.picked = null; S.hand = 'hand'; wear(on ? plainLook() : dressed(l), { yaw: FRONT }); }
    else if (d.act === 'owned') { const next = { ...S.look }; for (const x of wornItems(S.look)) if (!open(x.i)) next[x.at] = DEFAULT_AVATAR[x.at]; S.picked = null; wear(next, { grid: true }); }
    else if (d.set) { const [k, i] = d.set.split(':'); wear({ ...S.look, [k]: Number(i) }); }
    else if (d.tabId) { S.tab = d.tabId; S.ask = S.naming = null; S.q = ''; $('av-q').value = ''; paint(); toTop(); }
    else if (d.filter) { S.filter = d.filter; paint(); toTop(); }
    else if (d.outfit) { const [kind, slot] = d.outfit.split(':'); outfit(kind, Number(slot)); }
    else if (d.buy) buy(d.buy);
    else if (d.get) get(d.get);
    else if (d.go) ctx.go(d.go);
    else if (b.id === 'av-save') save();
    else if (d.act === 'more') { S.more = !S.more; paint(false); }
    else if (d.act === 'undo') { const last = S.past.pop(); if (last) wear(last, { keep: false }); }
    else if (d.act === 'shuffle') shuffle();
    else if (d.act === 'reset') wear({ ...DEFAULT_AVATAR });
    else if (d.act === 'saved') wear({ ...S.saved }, { grid: true });
    else if (d.act === 'download') download();
    else if (d.act === 'signup') ctx.signUp();
    else if (d.act === 'retry') load();
    else if (d.act === 'zoom') stage.zoom();
    else if (d.act === 'left' || d.act === 'right') stage.turn(d.act === 'left' ? -.7 : .7);
  });
  let t = 0; $('av-q').addEventListener('input', (ev) => { clearTimeout(t); t = setTimeout(() => { S.q = ev.target.value; paint(); }, 120); });

  el.addEventListener('submit', (ev) => { const f = ev.target.closest('[data-name-form]'); if (!f) return; ev.preventDefault(); rename(Number(f.dataset.nameForm), f.querySelector('input').value); });
  el.addEventListener('focusout', (ev) => { const f = ev.target.closest?.('[data-name-form]'); if (f?.isConnected) rename(Number(f.dataset.nameForm), ev.target.value); });
  el.addEventListener('keydown', (ev) => { if (ev.key === 'Escape' && ev.target.closest('[data-name-form]')) { S.naming = null; paint(); } });
  // Fetch the engine as someone reaches for the wardrobe, so the first change is quick.
  $('av-grid').addEventListener('pointerover', () => ctx.engine().catch(() => {}), { once: true });

  stage = createStage($('av-stage'), ctx, { remember: () => S.status === 'ready' && !dirty(), onMode: (T) => { if (!T.works) el.querySelectorAll('.av-ctl, .av-view').forEach(b => b.remove()); paint(false); } });
  load();
  // Collected on its own page: it moves from "New for you" to unlocked here, without loading everything again.
  function collected(slot, id) { if (!S.me) return; S.me.owned.add(`${slot}:${id}`); if (S.me.ready) S.me.ready = S.me.ready.filter(r => r.slot !== slot || r.id !== id); paint(); }
  function showNew() { S.q = ''; $('av-q').value = ''; S.tab = 'new'; if (S.status === 'ready') paint(); }
  return { reload: load, collected, showNew, dirty, tryOn, show: () => stage.show(), leave: () => stage.leave() };
}

// A member's full figure in 3D, from their page. A picture holds the place until it's ready.
export function openAvatarViewer(look, title, ctx) {
  const d = document.createElement('dialog'); d.className = 'av-dialog'; d.setAttribute('aria-label', `${title}, full figure`);
  d.innerHTML = `<div class="h-[min(70vh,560px)]" data-stage></div><div class="flex items-center justify-between gap-3 p-3 text-xs"><span class="font-semibold text-slate-900 dark:text-white truncate">${ctx.escapeHtml(title)}</span><span class="flex gap-2">${ctx.own ? '<button type="button" data-edit class="fx-chip">Customize</button>' : ''}<button type="button" data-close class="fx-chip">Close</button></span></div>`;
  document.body.appendChild(d); d.showModal();
  const s = createStage(d.querySelector('[data-stage]'), ctx, { open3d: true, onMode: (T) => { if (!T.works) d.querySelector('.av-view')?.remove(); } }); s.set(normalize(look));
  d.addEventListener('close', () => { s.destroy(); d.remove(); });
  d.addEventListener('click', (e) => { if (e.target === d || e.target.closest('[data-close]')) d.close(); else if (e.target.closest('[data-edit]')) { d.close(); ctx.go('avatar'); } });
  return d;
}
