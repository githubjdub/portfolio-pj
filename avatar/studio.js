// The avatar page (#/avatar): a live 3D Foo beside the wardrobe. Loaded by index.html the first time the page opens.
import { Viewer, snapshot, ITEMS, LIST, SLOTS, SKINS, HAIR_COLORS, FACE_OPTIONS, BADGE_NAMES, SHEET, DEFAULT_AVATAR, normalize, avatarKey, isStandard } from './avatar3d.js';

const DRAFT = 'folio_avatar_draft';
const FACE_TITLES = { hair: 'Hair', eyes: 'Eyes', mouth: 'Mouth', facial: 'Facial hair', extra: 'Details' };
const FACE_NAMES = { none: 'None', sidepart: 'Side part', halfup: 'Half up', o: 'Surprised', sage: 'Long beard' };
const FACES = Object.entries(FACE_OPTIONS).flatMap(([k, v]) => v.map(id => `${k}:${id}`));
const TABS = [{ id: 'face', name: 'Face and hair' }, ...SLOTS];
const FILTERS = [['all', 'All'], ['mine', 'Unlocked'], ['cred', 'Cred'], ['badge', 'Badges'], ['pro', 'Pro'], ['coins', 'Coins']];
const n = (x) => Number(x).toLocaleString('en-US');
const cap = (s) => FACE_NAMES[s] || s[0].toUpperCase() + s.slice(1);
const pick = (a) => a[Math.floor(Math.random() * a.length)];
const svg = (d, cls = 'w-4 h-4') => `<svg class="${cls}" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
const ICON = {
  lock: '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>', check: '<path d="M5 13l4 4L19 7"/>',
  undo: '<path d="M9 14L4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 0 12h-3"/>', shuffle: '<path d="M16 3h5v5M4 20L21 3M21 16v5h-5M15 15l6 6M4 4l5 5"/>', save: '<path d="M12 4v11m0 0l-4-4m4 4l4-4M5 20h14"/>',
  reset: '<path d="M4 4v6h6"/><path d="M5.5 15a7 7 0 1 0 1.2-7.4L4 10"/>', left: '<path d="M15 6l-6 6 6 6"/>', right: '<path d="M9 6l6 6-6 6"/>', zoom: '<circle cx="11" cy="11" r="6"/><path d="M20 20l-4.5-4.5M11 8.5v5M8.5 11h5"/>'
};

export function mountAvatarStudio(el, ctx) {
  const e = ctx.escapeHtml, base = ctx.base, v = ctx.version;
  const S = { look: { ...DEFAULT_AVATAR }, saved: { ...DEFAULT_AVATAR }, me: null, tab: 'face', filter: 'all', q: '', past: [], buying: null, busy: false, big: false, status: 'loading' };
  let viewer = null;

  // ---- what this member may wear --------------------------------------------------------------
  const open = (i) => {
    const m = S.me, u = i.unlock; if (u.type === 'free') return true; if (!m) return false; if (m.admin) return true;
    return u.type === 'pro' ? m.pro : u.type === 'cred' ? m.cred >= u.need : u.type === 'badge' ? (m.badges?.[u.badge] || 0) >= u.need : m.owned.has(`${i.slot}:${i.id}`);
  };
  const need = (i) => ({ pro: 'Pro', cred: `${n(i.unlock.need)} Cred`, coins: `${n(i.unlock.need)} Coins`, badge: `${BADGE_NAMES[i.unlock.badge]}${i.unlock.need > 1 ? ` ${i.unlock.need}` : ''}`, free: 'Free' }[i.unlock.type]);
  const locked = () => SLOTS.map(s => ITEMS[s.id][S.look[s.id]]).filter(i => i && !open(i));
  const dirty = () => avatarKey(S.look) !== avatarKey(S.saved);

  // ---- markup ----------------------------------------------------------------------------------
  const sprite = (sheet, idx, total) => { const c = SHEET.cols, rows = Math.ceil(total / c), x = idx % c, y = Math.floor(idx / c); return `background-image:url('${base}items/${sheet}.webp?v=${v}');background-size:${c * 100}% ${rows * 100}%;background-position:${x / (c - 1) * 100}% ${rows > 1 ? y / (rows - 1) * 100 : 0}%`; };
  const tile = ({ key, on, style, name, note, shut, blank }) => `<button type="button" data-pick="${e(key)}" aria-pressed="${on}" class="av-tile" ${note ? `title="${e(name)} · ${e(note)}"` : `title="${e(name)}"`}>
      <span class="av-pic" style="${style || ''}">${blank ? svg('<circle cx="12" cy="12" r="8"/><path d="M6.5 6.5l11 11"/>', 'w-6 h-6 text-slate-300 dark:text-slate-600') : ''}</span>
      <span class="line-clamp-2 w-full leading-tight font-medium text-slate-800 dark:text-slate-100">${e(name)}</span>
      <span class="flex items-center justify-center gap-1 w-full h-4 text-[10px] fx-muted">${note ? `${shut ? svg(ICON.lock, 'w-2.5 h-2.5 shrink-0') : ''}<span class="truncate">${e(note)}</span>` : ''}</span></button>`;
  const swatches = (key, list, now, label) => `<div><h3 class="font-semibold text-slate-900 dark:text-white mb-2">${label}</h3><div class="flex flex-wrap gap-2">${list.map((c, i) => `<button type="button" data-set="${key}:${i}" aria-pressed="${now === i}" aria-label="${e(c.name || `${label} ${i + 1}`)}" title="${e(c.name || '')}" class="av-swatch" style="background:${c.c || c}"></button>`).join('')}</div></div>`;
  function gridHtml() {
    const q = S.q.trim().toLowerCase();
    if (S.tab === 'face' && !q) {
      const row = (k) => `<div><h3 class="font-semibold text-slate-900 dark:text-white mb-2">${FACE_TITLES[k]}</h3><div class="av-grid">${FACE_OPTIONS[k].map(id => tile({ key: `${k}:${id}`, on: S.look[k] === id, name: cap(id), style: sprite('face', FACES.indexOf(`${k}:${id}`), FACES.length) })).join('')}</div></div>`;
      return `<div class="space-y-6">${swatches('skin', SKINS, S.look.skin, 'Skin')}${row('hair')}${swatches('hairColor', HAIR_COLORS, S.look.hairColor, 'Hair color')}${['eyes', 'mouth', 'facial', 'extra'].map(row).join('')}</div>`;
    }
    const slot = SLOTS.find(s => s.id === S.tab), all = LIST.filter(i => q ? `${i.name} ${SLOTS.find(s => s.id === i.slot).name}`.toLowerCase().includes(q) : i.slot === S.tab);
    const list = all.filter(i => S.filter === 'all' ? true : S.filter === 'mine' ? open(i) : i.unlock.type === S.filter);
    const none = !q && !slot.required && S.filter === 'all' ? tile({ key: `${slot.id}:`, on: !S.look[slot.id], name: 'None', blank: true }) : '';
    if (!list.length && !none) return `<p class="py-12 text-center fx-muted">${q ? 'Nothing matches that search.' : 'Nothing here with that filter yet.'}</p>`;
    return `<div class="av-grid">${none}${list.map(i => { const at = Object.keys(ITEMS[i.slot]), ok = open(i); return tile({ key: `${i.slot}:${i.id}`, on: S.look[i.slot] === i.id, name: i.name, note: ok ? (i.unlock.type === 'coins' && !S.me?.admin ? 'Yours' : '') : need(i), shut: !ok, style: sprite(i.slot, at.indexOf(i.id), at.length) }); }).join('')}</div>`;
  }
  function trayHtml() {
    const l = locked(); if (!l.length) return '';
    const m = S.me, line = (i) => {
      const u = i.unlock, key = `${i.slot}:${i.id}`; let why, act = '';
      if (u.type === 'pro') { why = 'Part of Pro'; act = '<button type="button" data-go="membership" class="fx-chip">See Pro</button>'; }
      else if (u.type === 'cred') { why = `Unlocks at ${n(u.need)} Cred${m ? `. You have ${n(m.cred)}` : ''}`; act = '<button type="button" data-go="cred-guide" class="fx-chip">Earn Cred</button>'; }
      else if (u.type === 'badge') { why = `Comes with the ${BADGE_NAMES[u.badge]} badge${u.need > 1 ? `, level ${u.need}` : ''}`; act = '<button type="button" data-go="profile" class="fx-chip">See badges</button>'; }
      else { const short = m && m.coins < u.need; why = `${n(u.need)} Coins, yours to keep${m ? `. You have ${n(m.coins)}` : ''}`; act = m && !short ? `<button type="button" data-buy="${e(key)}" ${S.busy ? 'disabled' : ''} class="px-3 py-1.5 rounded-lg font-semibold bg-emerald-600 hover:bg-emerald-500 text-white disabled:opacity-60">${S.buying === key ? `Confirm, spend ${n(u.need)}` : 'Buy'}</button>` : short ? '<button type="button" data-go="profile" class="fx-chip">About Coins</button>' : ''; }
      return `<li class="flex items-center gap-3 py-2"><span class="min-w-0 flex-1"><span class="block font-semibold text-slate-900 dark:text-white truncate">${e(i.name)}</span><span class="block fx-muted">${e(why)}</span></span>${act}<button type="button" data-pick="${e(i.slot)}:" aria-label="Take off ${e(i.name)}" class="fx-chip">Take off</button></li>`;
    };
    return `<div class="fx-card px-3 py-1 lg:p-4 shadow-lg lg:shadow-none"><h2 class="sr-only lg:not-sr-only font-semibold text-slate-900 dark:text-white">Trying on</h2><ul class="lg:mt-1 max-h-24 lg:max-h-none overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">${l.map(line).join('')}</ul></div>`;
  }
  const saveLabel = () => S.busy ? 'Saving…' : !dirty() ? 'Saved' : !S.me ? 'Sign up to keep it' : 'Save';
  el.innerHTML = `<div class="flex flex-wrap items-end justify-between gap-3"><div><h1 class="text-xl font-bold tracking-tight text-slate-900 dark:text-white">Your Foo</h1><p id="av-count" class="text-sm fx-muted mt-1"></p></div></div>
    <div class="grid lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] gap-4 items-start text-xs">
      <div class="sticky top-16 z-10 space-y-3 min-w-0">
        <div class="fx-card overflow-hidden relative">
          <div id="av-stage" class="h-[31vh] min-h-[230px] lg:h-[min(60vh,560px)] bg-slate-100 dark:bg-slate-900"><img src="${base}foo-full.webp?v=${v}" alt="" class="w-full h-full object-cover"></div>
          <div class="absolute top-3 right-3 flex flex-col gap-1.5">${[['zoom', 'Zoom in or out', 'zoom'], ['left', 'Turn left', 'left'], ['right', 'Turn right', 'right']].map(([k, t, i]) => `<button type="button" data-act="${k}" title="${t}" aria-label="${t}" class="av-ctl">${svg(ICON[i])}</button>`).join('')}</div>
          <div class="flex items-center gap-1.5 p-2.5 border-t border-slate-200 dark:border-slate-800">
            ${[['undo', 'Undo'], ['shuffle', 'Shuffle'], ['reset', 'Reset'], ['save', 'Download']].map(([k, t]) => `<button type="button" data-act="${k === 'save' ? 'download' : k}" title="${t}" aria-label="${t}" class="fx-chip">${svg(ICON[k], 'w-3.5 h-3.5')}<span class="hidden sm:inline">${t}</span></button>`).join('')}
            <button type="button" id="av-save" class="ml-auto px-4 py-1.5 rounded-lg font-semibold bg-emerald-600 hover:bg-emerald-500 text-white disabled:opacity-50 disabled:hover:bg-emerald-600"></button>
          </div>
        </div>
        <div id="av-tray"></div>
      </div>
      <div class="min-w-0">
        <div class="fx-card p-4 space-y-4">
          <div class="flex gap-1.5 overflow-x-auto no-scrollbar -mx-1 px-1 pb-0.5" role="group" aria-label="Parts" id="av-tabs"></div>
          <div class="flex flex-wrap items-center gap-2"><div class="fx-seg" role="group" aria-label="Filter" id="av-filters"></div>
            <input id="av-q" type="search" placeholder="Search all items" aria-label="Search all items" class="fx-input !w-44 sm:ml-auto"></div>
          <div id="av-grid"></div>
        </div>
      </div>
    </div>`;
  const $ = (id) => el.querySelector(`#${id}`);
  function paint(grid = true) {
    const total = LIST.length, have = LIST.filter(open).length;
    $('av-count').textContent = `Drag to turn. ${S.status === 'loading' ? `${total} items to collect.` : `You've unlocked ${n(have)} of ${total} items. Tap any locked one to try it on.`}`;
    $('av-tabs').innerHTML = TABS.map(t => `<button type="button" data-tab-id="${t.id}" aria-pressed="${!S.q && S.tab === t.id}" class="fx-chip whitespace-nowrap">${t.name}</button>`).join('');
    const showFilters = S.tab !== 'face' || S.q; $('av-filters').style.display = showFilters ? '' : 'none';
    $('av-filters').innerHTML = FILTERS.map(([id, t]) => `<button type="button" data-filter="${id}" aria-pressed="${S.filter === id}">${t}</button>`).join('');
    if (grid) $('av-grid').innerHTML = gridHtml();
    else el.querySelectorAll('[data-pick]').forEach(b => { const [k, id] = b.dataset.pick.split(':'); if (b.hasAttribute('aria-pressed')) b.setAttribute('aria-pressed', String((S.look[k] || '') === id)); });
    el.querySelectorAll('[data-set]').forEach(b => { const [k, i] = b.dataset.set.split(':'); b.setAttribute('aria-pressed', String(S.look[k] === Number(i))); });
    $('av-tray').innerHTML = trayHtml();
    const s = $('av-save'); s.textContent = saveLabel(); s.disabled = S.busy || !dirty() || (Boolean(S.me) && locked().length > 0); s.title = S.me && locked().length ? 'Take off or unlock the items you are trying on first' : '';
    el.querySelector('[data-act="undo"]').disabled = !S.past.length;
  }
  function wear(next, { grid = false, pop = true, keep = true } = {}) {
    if (keep) { S.past.push(S.look); if (S.past.length > 60) S.past.shift(); }
    S.look = normalize(next); S.buying = null; viewer?.set(S.look, { pop }); paint(grid);
    try { dirty() ? localStorage.setItem(DRAFT, JSON.stringify(S.look)) : localStorage.removeItem(DRAFT); } catch { /* private mode */ }
  }
  function shuffle() {
    const o = { ...DEFAULT_AVATAR, skin: Math.floor(Math.random() * SKINS.length), hairColor: Math.floor(Math.random() * HAIR_COLORS.length) };
    o.hair = pick(FACE_OPTIONS.hair); o.eyes = pick(FACE_OPTIONS.eyes); o.mouth = pick(FACE_OPTIONS.mouth); if (Math.random() < .2) o.facial = pick(FACE_OPTIONS.facial); if (Math.random() < .4) o.extra = pick(FACE_OPTIONS.extra);
    const odds = { hat: .5, eyewear: .45, neck: .3, hand: .5, back: .25, pet: .4 };
    for (const s of SLOTS) if (s.required || Math.random() < odds[s.id]) { const ok = LIST.filter(i => i.slot === s.id && open(i)); if (ok.length) o[s.id] = pick(ok).id; }
    wear(o);
  }

  // ---- saving and buying -----------------------------------------------------------------------
  async function save() {
    if (!S.me) { ctx.signUp(); return; }
    if (S.busy || locked().length) return; S.busy = true; paint(false);
    const look = Object.fromEntries(Object.entries(S.look).filter(([, x]) => x != null)), { error } = await ctx.rpc('save_avatar', { look });
    S.busy = false;
    if (error) ctx.toast(ctx.message(error, 'Couldn’t save your avatar. Try again.'), 'error');
    else { S.saved = { ...S.look }; try { localStorage.removeItem(DRAFT); } catch { /* private mode */ } ctx.onSaved(isStandard(S.look) ? null : look); ctx.toast('Saved. That’s you across Folio now.', 'success'); }
    paint(false);
  }
  async function buy(key) {
    if (S.buying !== key) { S.buying = key; paint(false); return; }
    if (S.busy) return; S.busy = true; paint(false);
    const [slot, item] = key.split(':'), { data, error } = await ctx.rpc('buy_avatar_item', { p_slot: slot, p_item: item });
    S.busy = false; S.buying = null;
    if (error) ctx.toast(ctx.message(error, 'That didn’t go through. No Coins were spent.'), 'error');
    else { S.me.owned.add(key); S.me.coins = data?.coins ?? S.me.coins; ctx.onCoins?.(); ctx.toast(`${ITEMS[slot][item].name} is yours. Save to wear it.`, 'success'); }
    paint();
  }
  async function download() {
    const b = await snapshot(S.look, { size: 1024, view: 'full', type: 'image/png' }), a = document.createElement('a');
    a.href = URL.createObjectURL(b); a.download = 'my-foo.png'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }
  async function load() {
    S.status = 'loading'; paint();
    let me = null; if (ctx.signedIn()) { const { data, error } = await ctx.rpc('my_avatar'); if (error) ctx.toast('Couldn’t load your items. You can still try things on.', 'error'); else me = data; }
    S.me = me && { ...me, owned: new Set(me.owned || []) }; S.saved = normalize(me?.look); S.status = 'ready';
    let draft = null; try { draft = JSON.parse(localStorage.getItem(DRAFT) || 'null'); } catch { /* unreadable draft */ }
    S.past = []; S.look = normalize(draft || S.saved); viewer?.set(S.look); paint();
  }

  // ---- events ----------------------------------------------------------------------------------
  el.addEventListener('click', (ev) => {
    const b = ev.target.closest('button'); if (!b || !el.contains(b)) return; const d = b.dataset;
    if (d.pick != null) { const [k, id] = d.pick.split(':'), slot = SLOTS.find(s => s.id === k); wear({ ...S.look, [k]: id || (slot ? DEFAULT_AVATAR[k] : 'none') }); if (k === 'back' && id) viewer?.turnTo(2.7); else if (viewer && Math.cos(viewer.yaw) < .3) viewer.turnTo(-.34); }
    else if (d.set) { const [k, i] = d.set.split(':'); wear({ ...S.look, [k]: Number(i) }); }
    else if (d.tabId) { S.tab = d.tabId; S.q = ''; $('av-q').value = ''; paint(); }
    else if (d.filter) { S.filter = d.filter; paint(); }
    else if (d.buy) buy(d.buy);
    else if (d.go) ctx.go(d.go);
    else if (b.id === 'av-save') save();
    else if (d.act === 'undo') { const last = S.past.pop(); if (last) wear(last, { keep: false }); }
    else if (d.act === 'shuffle') shuffle();
    else if (d.act === 'reset') wear({ ...DEFAULT_AVATAR });
    else if (d.act === 'download') download();
    else if (d.act === 'zoom') { S.big = !S.big; viewer?.setZoom(S.big ? 1.9 : 1); }
    else if (d.act === 'left' || d.act === 'right') viewer?.turnTo((viewer.target ?? viewer.yaw) + (d.act === 'left' ? -.7 : .7));
  });
  let t = 0; $('av-q').addEventListener('input', (ev) => { clearTimeout(t); t = setTimeout(() => { S.q = ev.target.value; paint(); }, 120); });

  const stage = $('av-stage');
  try { viewer = new Viewer(stage, S.look); stage.querySelector('img').remove(); }
  catch (err) { console.warn('3D view unavailable:', err); viewer = null; el.querySelectorAll('.av-ctl').forEach(b => b.remove()); }
  load();
  return { reload: load, dirty };
}

// "View in 3D" from a member's page: the figure on its own, in a dialog.
export function openAvatarViewer(look, title, ctx) {
  const d = document.createElement('dialog'); d.className = 'av-dialog'; d.setAttribute('aria-label', `${title} in 3D`);
  d.innerHTML = `<div class="h-[min(70vh,560px)]" data-stage></div><div class="flex items-center justify-between gap-3 p-3 text-xs"><span class="font-semibold text-slate-900 dark:text-white truncate">${ctx.escapeHtml(title)}</span><span class="flex gap-2">${ctx.own ? '<button type="button" data-edit class="fx-chip">Customize</button>' : ''}<button type="button" data-close class="fx-chip">Close</button></span></div>`;
  document.body.appendChild(d); d.showModal();
  let v = null; try { v = new Viewer(d.querySelector('[data-stage]'), look || DEFAULT_AVATAR); } catch { d.close(); d.remove(); ctx.toast('3D isn’t available on this device.', 'info'); return; }
  d.addEventListener('close', () => { v.destroy(); d.remove(); });
  d.addEventListener('click', (e) => { if (e.target === d || e.target.closest('[data-close]')) d.close(); else if (e.target.closest('[data-edit]')) { d.close(); ctx.go('avatar'); } });
}
