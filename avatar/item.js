// One wardrobe item on its own page (#/item/<part>/<id>): what it is, your Foo wearing it, and what it takes to get it.
const q = new URL(import.meta.url).search;
const [{ ITEMS, LIST, SLOTS, BADGE_NAMES, SEASONS, SHEET, DEFAULT_AVATAR, canWear, owns, isReady, isAway, seasonOpen, seasonDay, seenFromBehind, normalize }, { STORIES }, { createStage, celebrate, FRONT }] = await Promise.all([import(`./src/catalog.js${q}`), import(`./src/stories.js${q}`), import(`./studio.js${q}`)]);

const n = (x) => Number(x).toLocaleString('en-US');
const PRIMARY = 'btn btn-main btn-md';
const PLAIN = 'btn btn-md';
const NEAR = { eyewear: 1.45, neck: 1.45 }; // small things are shown closer

export function mountItemPage(el, ctx) {
  const e = ctx.escapeHtml, S = { item: null, away: null, me: null, at: 0, busy: false, confirm: false, got: false };
  let stage = null, turn = 0;
  const key = (i) => `${i.slot}:${i.id}`, slotName = (id) => SLOTS.find(s => s.id === id).name;
  const open = (i) => canWear(i, S.me), has = (i) => Boolean(S.me?.owned.has(key(i))), mine = (i) => owns(i, S.me), gray = (i) => Boolean(S.me) && !mine(i) ? 'is-gray' : ''; // gray = not theirs yet
  // Ready to collect. Without an answer from the database about it, a running season is offered and the server decides.
  const ready = (i) => isReady(i, S.me) || (Boolean(S.me) && !S.me.ready && !mine(i) && i.unlock.type === 'season' && seasonOpen(i.unlock.season));
  const price = ({ unlock: u }) => ({ free: 'Yours', season: SEASONS[u.season]?.name, pro: 'Pro', cred: `${n(u.need)} Cred`, coins: `${n(u.need)} Coins`, badge: `${BADGE_NAMES[u.badge]} badge${u.need > 1 ? `, level ${u.need}` : ''}` }[u.type]);
  const sprite = (i) => { const all = Object.keys(ITEMS[i.slot]), at = all.indexOf(i.id), c = SHEET.cols, rows = Math.ceil(all.length / c); return `background-image:url('${ctx.base}items/${i.slot}.webp?v=${ctx.version}');background-size:${c * 100}% ${rows * 100}%;background-position:${at % c / (c - 1) * 100}% ${rows > 1 ? Math.floor(at / c) / (rows - 1) * 100 : 0}%`; };
  const mineNow = () => normalize(S.me?.look), at = (i) => mineNow()[i.slot] === i.id ? i.slot : i.slot === 'hand' && mineNow().hand2 === i.id ? 'hand2' : null, worn = (i) => Boolean(S.me) && Boolean(at(i)); // where Foo has it on
  // The nearest relatives first: other versions of the same thing, then others got the same way.
  function related(i) {
    const same = LIST.filter(x => x.slot === i.slot && x.id !== i.id && !isAway(x, S.me)), rank = (x) => (x.s === i.s ? 0 : 2) + (x.unlock.type === i.unlock.type ? 0 : 1);
    return same.map((x, k) => [rank(x), k, x]).sort((a, b) => a[0] - b[0] || a[1] - b[1]).slice(0, 6).map(r => r[2]);
  }

  // ---- how to get it -----------------------------------------------------------------------------
  const meter = (have, need, what) => `<div class="mt-3"><div class="h-1.5 rounded-full bg-slate-200 dark:bg-slate-700 overflow-hidden" role="progressbar" aria-valuemin="0" aria-valuemax="${need}" aria-valuenow="${Math.min(have, need)}" aria-label="${e(what)}"><div class="h-full rounded-full bg-slate-900 dark:bg-white" style="width:${Math.min(100, have / need * 100)}%"></div></div><div class="flex justify-between mt-1.5 text-xs fx-muted tabular-nums"><span>You have ${n(have)}</span><span>${have >= need ? 'Reached' : `${n(need - have)} to go`}</span></div></div>`;
  function howHtml(i) {
    const u = i.unlock, m = S.me, link = (go, text) => `<button type="button" data-go="${go}" class="font-semibold text-slate-900 dark:text-white underline decoration-slate-300 dark:decoration-slate-600 underline-offset-4 hover:decoration-current">${text}</button>`;
    const box = (title, text, more = '', art = '') => `<div class="flex items-start gap-4">${art}<div class="min-w-0 flex-1"><p class="text-lg font-semibold text-slate-900 dark:text-white">${title}</p><p class="mt-1 text-sm fx-muted leading-relaxed">${text}</p>${more}</div></div>`;
    if (u.type === 'free') return box('Yours already', 'It’s on us. Every Foo has it from day one.');
    if (u.type === 'season') {
      const { name, when, each } = SEASONS[u.season], on = seasonOpen(u.season);
      return box(`${name} item`, has(i) ? `It’s yours, so wear it all year round. It’s only given out ${when}.` : on ? `Free until ${seasonDay(u.season, 'to')}. Get it now and wear it all year round.` : `It’s free every ${each} and comes back ${seasonDay(u.season, 'from')}. Get it then and it’s yours to keep.`);
    }
    if (u.type === 'pro') return box('Pro', `Included with Pro, along with every other Pro item. You can wear it for as long as you’re on Pro. ${m?.pro ? '' : link('membership', 'See Pro')}`);
    if (u.type === 'cred') return box(`${n(u.need)} Cred`, has(i) ? 'You got it, so it’s yours to keep.' : `Reach ${n(u.need)} Cred, then come back and get it here. Cred isn’t spent. ${link('cred-guide', 'How to earn Cred')}`, m && !has(i) ? meter(m.cred, u.need, 'Your Cred') : '');
    if (u.type === 'coins') return box(`${n(u.need)} Coins`, m?.owned.has(key(i)) ? 'You bought it, so it’s yours to keep.' : `Buy it once and keep it, on any plan. ${link('coins-guide', 'How to get Coins')}`, m && !m.owned.has(key(i)) ? meter(m.coins, u.need, 'Your Coins') : '');
    const b = ctx.badge(u.badge, u.need, mine(i)), lv = m?.badges?.[u.badge] || 0;
    if (u.badge === 'plus_one') return box('Bring a friend', has(i) ? 'You and your friend each have one, and it’s yours to keep.' : 'Send a friend your own link. Once they’ve added their first stock, you both get one.', '', b.art);
    if (u.badge === 'hometown') return box('Win it back home', has(i) ? 'You had the best return of the month in your state or region. It’s yours to keep.' : 'It goes to the best return of the month in every state and region. Pick your home state to compete. It can’t be bought.', '', b.art);
    if (u.badge === 'explorer') return box('Finish Foo’s checklist', has(i) ? 'You finished the checklist, so it’s yours to keep. It can’t be bought.' : 'It comes with Foo’s checklist on Home, a few first things to try on Folio. Everyone gets it once, and it can’t be bought.', '', b.art);
    return box(`${e(BADGE_NAMES[u.badge])} badge${u.need > 1 ? `, level ${u.need}` : ''}`, `${e(b.how)}${u.need > 1 ? ' Keep going and the badge levels up.' : ''} ${link('profile', 'See your badges')}`, m ? `<p class="mt-3 text-xs fx-muted">${lv >= u.need ? 'You have this badge.' : lv ? `You’re at level ${lv} of ${u.need}.` : 'You don’t have this badge yet.'}</p>` : '', b.art);
  }
  function actionsHtml(i) {
    const u = i.unlock, m = S.me, ok = open(i), wardrobe = (cls, text) => `<button type="button" data-act="try" class="${cls}">${text}</button>`;
    if (!ctx.signedIn()) return u.type === 'season' && seasonOpen(u.season) ? `<button type="button" data-act="signup" class="${PRIMARY}">Sign up free to get it</button>${wardrobe(PLAIN, 'Try it on')}` : `${wardrobe(PRIMARY, 'Try it on')}<button type="button" data-act="signup" class="${PLAIN}">Sign up free</button>`;
    if (!m) return wardrobe(PRIMARY, 'Try it on');
    const next = S.got && m.ready?.find(r => r.slot !== i.slot || r.id !== i.id), onward = next ? `<a href="#/item/${e(next.slot)}/${e(next.id)}" class="${PLAIN}">Next: ${e(next.name)}</a>` : wardrobe(PLAIN, 'Open wardrobe');
    // Something else is in one hand and the other is free: hold both.
    const too = ok && !worn(i) && i.slot === 'hand' && m.hands === 2 && mineNow().hand && !mineNow().hand2 ? `<button type="button" data-act="too" ${S.busy ? 'disabled' : ''} class="${PLAIN}">Hold it in the other hand</button>` : '';
    if (ready(i) && !mine(i)) return `<button type="button" data-act="get" ${S.busy ? 'disabled' : ''} class="${PRIMARY} av-get-big">${S.busy ? 'Getting it…' : 'Get it'}</button>${wardrobe(PLAIN, 'Try it on')}`;
    if (S.got && !worn(i)) return `<button type="button" data-act="wear" ${S.busy ? 'disabled' : ''} class="${PRIMARY}">${S.busy ? 'Saving…' : 'Wear it now'}</button>${too}${onward}`;
    const off = i.id === DEFAULT_AVATAR[i.slot] ? `<button type="button" disabled class="${PRIMARY}">You’re wearing it</button>` : `<button type="button" data-act="off" ${S.busy ? 'disabled' : ''} class="${PRIMARY}">${S.busy ? 'Saving…' : DEFAULT_AVATAR[i.slot] ? 'Back to standard' : 'Take it off'}</button>`;
    if (worn(i) && next) return `${off}${onward}`;
    if (worn(i)) return `${off}${wardrobe(PLAIN, 'Open wardrobe')}`;
    if (ok) return `<button type="button" data-act="wear" ${S.busy ? 'disabled' : ''} class="${PRIMARY}">${S.busy ? 'Saving…' : 'Wear it'}</button>${too || wardrobe(PLAIN, 'Try it with other things')}`;
    if (u.type === 'coins' && m.coins >= u.need) return `<button type="button" data-act="buy" ${S.busy ? 'disabled' : ''} class="${PRIMARY}">${S.busy ? 'Buying…' : S.confirm ? `Confirm, spend ${n(u.need)} Coins` : `Buy for ${n(u.need)} Coins`}</button>${wardrobe(PLAIN, 'Try it on')}`;
    if (u.type === 'pro') return `<button type="button" data-go="membership" class="${PRIMARY}">See Pro</button>${wardrobe(PLAIN, 'Try it on')}`;
    if (u.badge === 'plus_one') return `<button type="button" data-go="friend" data-friend-show class="${PRIMARY} ${window.folioFriends.ready() ? '' : '!hidden'}">Bring a friend</button>${wardrobe(PLAIN, 'Try it on')}`;   // shows once their own link is here (17g-friends.js)
    if (u.badge === 'hometown') return `<button type="button" data-go="local" class="${PRIMARY}">Open the Local board</button>${wardrobe(PLAIN, 'Try it on')}`;
    if (u.badge === 'explorer' && window.folioFirsts.ready()) return `<button type="button" data-go="checklist" class="${PRIMARY}">Open the checklist</button>${wardrobe(PLAIN, 'Try it on')}`;
    return wardrobe(PRIMARY, 'Try it on');
  }
  const card = (i) => `<a href="#/item/${i.slot}/${i.id}" class="av-tile ${gray(i)}"><span class="av-box"><span class="av-pic" style="${sprite(i)}"></span>${i.live ? '<span class="av-moves">Live</span>' : ''}</span><span class="av-name">${e(i.name)}</span><span class="av-price ${ready(i) && !mine(i) ? 'is-ready' : ''}">${ready(i) && !mine(i) ? 'Ready to get' : mine(i) && i.unlock.type !== 'free' ? 'Yours' : e(price(i))}</span></a>`;

  // ---- drawing the page --------------------------------------------------------------------------
  function paint() {   // everything that depends on the member; the stage keeps its own state
    const i = S.item; if (!i) return;
    el.querySelector('[data-how]').innerHTML = howHtml(i); el.querySelector('[data-actions]').innerHTML = actionsHtml(i);
    el.querySelector('[data-state]').textContent = ready(i) && !mine(i) ? 'Unlocked. Go ahead, get it.' : worn(i) ? 'You’re wearing it' : S.got ? 'It’s yours!' : mine(i) ? (i.unlock.type === 'free' ? '' : 'Yours') : open(i) ? 'Not yours yet. You can wear it as an admin.' : S.me ? 'Not yours yet' : '';
    el.querySelector('[data-pic]').classList.toggle('is-gray', Boolean(gray(i))); el.querySelector('[data-more]').innerHTML = related(i).map(card).join('');
  }
  const dress = () => { const i = S.item; stage.set(worn(i) ? mineNow() : normalize({ ...mineNow(), [i.slot]: i.id }), { yaw: seenFromBehind(i.slot, i.id) ? 2.7 : FRONT }); };
  function build(i) {
    stage?.destroy();
    el.innerHTML = `<nav class="text-xs fx-muted" aria-label="You are here"><a href="#/avatar" class="hover:text-slate-900 dark:hover:text-white">Wardrobe</a><span aria-hidden="true" class="mx-1.5">/</span><button type="button" data-act="part" class="hover:text-slate-900 dark:hover:text-white">${e(slotName(i.slot))}</button></nav>
      <div class="grid lg:grid-cols-2 gap-6 lg:gap-10 items-start">
        <div data-stage class="h-[42vh] min-h-[300px] lg:h-[min(66vh,600px)] rounded-2xl"></div>
        <div class="min-w-0">
          <div class="flex items-center gap-4"><span data-pic class="av-pic !w-20 shrink-0 bg-slate-100 dark:bg-slate-800/60" style="${sprite(i)}" role="img" aria-label="${e(i.name)}"></span>
            <div class="min-w-0"><h1 class="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">${e(i.name)}</h1><p class="flex items-center gap-2 text-sm fx-muted mt-0.5">${e(slotName(i.slot))}${i.unlock.type === 'season' ? `<span class="av-season">${e(SEASONS[i.unlock.season].name)}</span>` : ''}${i.live ? '<span class="av-season is-live">Live</span>' : ''}</p></div></div>
          <p class="mt-5 text-[15px] leading-relaxed text-slate-700 dark:text-slate-200">${e(STORIES[i.id] || '')}</p>${i.live ? `<p class="mt-2 text-sm fx-muted">${i.slot === 'scene' ? 'This one is live. It moves behind your Foo on your profile.' : 'This one is live. It moves on your profile and in 3D.'}</p>` : ''}
          <div data-actions class="mt-5 flex flex-wrap gap-2 text-sm"></div>
          <section class="mt-6 pt-5 border-t border-slate-200 dark:border-slate-800"><div class="flex items-baseline justify-between gap-3 mb-3"><h2 class="text-xs font-semibold fx-muted">How to get it</h2><span data-state role="status" class="text-xs font-semibold text-emerald-700 dark:text-emerald-400"></span></div><div data-how></div></section>
        </div>
      </div>
      <section class="pt-6"><h2 class="sec-title mb-3">More ${e(slotName(i.slot).toLowerCase())}</h2><div data-more class="grid grid-cols-3 sm:grid-cols-6 gap-2"></div></section>`;
    stage = createStage(el.querySelector('[data-stage]'), ctx, { near: NEAR[i.slot], label: `Foo with ${i.name}`, onMode: (T) => { if (!T.works) el.querySelector('.av-view')?.remove(); } });
  }
  async function load(force) {
    if (!ctx.signedIn()) { S.me = null; return; }
    if (!force && S.me && Date.now() - S.at < 60e3) return;
    const { data, error } = await ctx.rpc('my_avatar'); if (error || !data) { S.me = null; return; }
    S.me = { ...data, owned: new Set(data.owned || []) }; S.at = Date.now(); ctx.loaded(data.ready);
  }
  async function show(slot, id) {
    const mine = ++turn, i = Object.hasOwn(ITEMS, slot) && Object.hasOwn(ITEMS[slot], id) ? ITEMS[slot][id] : null;
    const none = (title, text) => { stage?.destroy(); stage = S.item = null; el.innerHTML = `<div class="py-16 text-center text-sm"><p class="font-semibold text-slate-900 dark:text-white">${title}</p><p class="fx-muted mt-1">${text}</p><a href="#/avatar" class="inline-block mt-4 ${PRIMARY}">Open the wardrobe</a></div>`; };
    S.item = i; S.away = null; S.confirm = S.busy = S.got = false;
    if (!i) { none('That item doesn’t exist', 'The link may be old or mistyped.'); return null; }
    if (isAway(i, S.me)) {   // its season hasn't opened, so it stays a surprise unless it's theirs already
      stage?.destroy(); stage = null; el.replaceChildren(); await load(); if (mine !== turn) return i.name;
      if (isAway(i, S.me)) { const day = seasonDay(i.unlock.season, 'from'); none('This one isn’t out right now', `It comes out on ${day}. See you then.`); S.away = [slot, id]; return `Coming ${day}`; }
    }
    build(i); paint(); await load(); if (mine !== turn) return i.name;
    paint(); dress(); return i.name;
  }

  // ---- buying and wearing ------------------------------------------------------------------------
  async function buy() {
    const i = S.item; if (S.busy) return; if (!S.confirm) { S.confirm = true; paint(); return; }
    S.busy = true; paint(); const { data, error } = await ctx.rpc('buy_avatar_item', { p_slot: i.slot, p_item: i.id }); S.busy = S.confirm = false;
    if (error) ctx.toast(ctx.message(error, 'That didn’t go through. No Coins were spent.'), 'error');
    else { S.me.owned.add(key(i)); S.me.coins = data?.coins ?? S.me.coins; ctx.onCoins?.(); ctx.changed(); ctx.toast(`${i.name} is yours.`, 'success'); }
    if (S.item === i) paint();
  }
  // Collecting: the item becomes theirs for good, with a small celebration, then straight on to wearing it.
  async function get() {
    const i = S.item; if (S.busy) return; S.busy = true; paint();
    const { error } = await ctx.rpc('collect_avatar_item', { p_slot: i.slot, p_item: i.id }); S.busy = false;
    if (error) ctx.toast(ctx.message(error, 'That didn’t go through. Try again.'), 'error');
    else {
      S.me.owned.add(key(i)); if (S.me.ready) S.me.ready = S.me.ready.filter(r => r.slot !== i.slot || r.id !== i.id); ctx.collected(i.slot, i.id);
      if (S.item === i) { S.got = true; const s = el.querySelector('[data-stage]'); if (s.getBoundingClientRect().top < 40) s.scrollIntoView({ block: 'center', behavior: 'smooth' }); celebrate(s); stage.state.viewer?.set(stage.state.look, { pop: true }); }
    }
    if (S.item === i) { paint(); if (!error) el.querySelector('[data-actions] button')?.focus({ preventScroll: true }); }
  }
  async function wear(on = true, place = null) {
    const i = S.item; if (S.busy) return; S.busy = true; paint();
    const look = Object.fromEntries(Object.entries(normalize({ ...mineNow(), [on ? place || i.slot : at(i)]: on ? i.id : DEFAULT_AVATAR[i.slot] })).filter(([, v]) => v != null)), { error } = await ctx.rpc('save_avatar', { look }); S.busy = false;
    if (error) ctx.toast(ctx.message(error, 'Couldn’t save your avatar. Try again.'), 'error');
    else { S.me.look = look; ctx.onSaved(look); ctx.changed(); ctx.toast(on ? `You’re wearing ${i.name} across Folio now.` : `You took off ${i.name}.`, 'success'); if (S.item === i) dress(); }
    if (S.item === i) paint();
  }
  el.addEventListener('click', (ev) => {
    const b = ev.target.closest('button'); if (!b || !S.item) return; const { act, go } = b.dataset;
    if (go) ctx.go(go); else if (act === 'signup') ctx.signUp(); else if (act === 'buy') buy(); else if (act === 'wear') wear(); else if (act === 'too') wear(true, 'hand2'); else if (act === 'off') wear(false); else if (act === 'get') get();
    else if (act === 'try') ctx.tryOn(S.item.slot, S.item.id); else if (act === 'part') ctx.tryOn(S.item.slot, null);
  });
  return { show, stale: () => { S.at = 0; }, reload: async () => { S.at = 0; const mine = turn; await load(true); if (mine !== turn) return; if (S.away) show(...S.away); else if (S.item && stage) { paint(); dress(); } }, leave: () => { turn++; stage?.destroy(); stage = S.item = S.away = null; el.replaceChildren(); } };
}
