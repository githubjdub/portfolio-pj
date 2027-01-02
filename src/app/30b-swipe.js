// =========================================================================
// SWIPING A ROW of a list, the way a phone's own mail app does it: a short swipe leaves a button open beside the row, a long one presses it.
// Only fingers and pens swipe. With a mouse or a keyboard the same things are buttons on the row, and "Select" has them for a screen reader.
// =========================================================================
// rows: what a row looks like. nameOf(row): what it's called, to find it again once the list has been drawn anew. off(): no swiping right now.
// offers(row): { left, right }, what a swipe that way does: { label, icon, cls, leaves: the row goes away with it, run }, or nothing.
// held(row): a finger stayed on it.
function swipeRows(list, { rows, nameOf, offers, held, off }) {
  const BUTTON = 84, SLOP = 9, EDGE = 20, HOLD = 480, calm = window.matchMedia('(prefers-reduced-motion: reduce)');   // px, px, px, ms
  let finger = null, out = null, leaving = 0, waiting = null, deafUntil = 0;   // out: the row that isn't in its place. waiting: how to draw the list later
  const sleep = (ms) => new Promise(done => setTimeout(done, ms));

  // Nothing is drawn while a finger is on a row or a row is on its way out. (Not forever: a browser can forget to say that a finger left.)
  const busy = () => leaving > 0 || Boolean(finger && !finger.held && Date.now() - finger.at < 15e3);
  const rest = () => setTimeout(() => { if (!waiting || busy()) return; const draw = waiting; waiting = null; draw(); }, 50);   // after the click that may follow

  function take(row) { row.querySelector('.sw')?.remove(); row.classList.add('is-out'); return { row, name: nameOf(row), acts: offers(row), x: 0, act: null, button: null, full: false }; }
  // Moves it by x. What that does shows in the room beside it: its words stay where they came out, and go along with the row once it's far enough.
  function put(r, x) {
    const act = x ? r.acts[x < 0 ? 'left' : 'right'] || null : r.act, room = Math.abs(x);
    if (act !== r.act) {
      r.button?.remove(); r.act = act; r.full = false;
      if (act) r.row.insertAdjacentHTML('beforeend', `<button type="button" class="sw ${x < 0 ? 'is-after' : 'is-before'} ${act.cls}"><span>${act.icon}${act.label}</span></button>`);
      r.button = act ? r.row.lastElementChild : null;
    }
    r.x = x; r.row.style.transform = x ? `translateX(${x}px)` : '';
    if (!r.button) return;
    r.button.style.width = `${Math.max(room, BUTTON)}px`;
    r.button.firstChild.style.transform = `translateX(${(r.full ? 0 : Math.max(0, room - BUTTON)) * (r.button.matches('.is-after') ? 1 : -1)}px)`;
  }
  const easing = (r, how) => [r.row, r.button?.firstChild].forEach(el => { if (el) el.style.transition = how; });
  async function glide(r, x, ms = 220) {
    if (calm.matches) return put(r, x);
    easing(r, `transform ${ms}ms cubic-bezier(.25,.8,.3,1)`); put(r, x); await sleep(ms); if (finger?.row !== r.row) easing(r, '');
  }
  const home = (r) => { r.button?.remove(); r.row.removeAttribute('style'); r.row.classList.remove('is-out'); };
  async function shut() { const r = out; if (!r) return; out = null; await glide(r, 0); if (out?.row !== r.row) home(r); }
  // Does it. A row that goes away with it slides out and closes up first.
  async function go(r) {
    const { act, row } = r; out = null;
    if (!act.leaves) { await glide(r, 0); home(r); return act.run(); }
    leaving++; r.full = true;
    if (!calm.matches) {
      const tall = row.offsetHeight; await glide(r, Math.sign(r.x) * row.offsetWidth, 200);
      row.style.height = `${tall}px`; row.getBoundingClientRect();
      Object.assign(row.style, { transition: 'height .18s ease-out, padding .18s ease-out', height: 0, paddingBlock: 0 }); await sleep(180);
    }
    leaving--; act.run(); rest(); if (!waiting && row.isConnected) home(r);   // still in the list after all
  }

  // A press anywhere else puts an open row back, and in the list that's all it does.
  document.addEventListener('pointerdown', (e) => {
    if (!e.isPrimary) return;
    const row = list.contains(e.target) ? e.target.closest(rows) : null, mine = Boolean(out) && out.row === row, closes = Boolean(out) && !mine;
    clearTimeout(finger?.timer); finger = null; deafUntil = 0; if (closes) shut();
    if (e.pointerType === 'mouse' || !row || off()) return;
    const f = finger = { id: e.pointerId, row, x: e.clientX, y: e.clientY, from: mine ? out.x : 0, at: Date.now(), wide: row.offsetWidth, trail: [], swiped: false, mute: closes, onButton: Boolean(e.target.closest('.sw')) };
    if (!out && !closes) f.timer = setTimeout(() => { if (finger !== f) return; f.held = true; deafUntil = Date.now() + 1500; held(row); }, HOLD);
  }, true);
  document.addEventListener('pointermove', (e) => {
    const f = finger; if (!f || f.held || e.pointerId !== f.id) return;
    const dx = e.clientX - f.x, dy = e.clientY - f.y;
    if (!f.swiped) {
      if (Math.max(Math.abs(dx), Math.abs(dy)) < SLOP) return;
      clearTimeout(f.timer);
      if (Math.abs(dy) >= Math.abs(dx) || (f.x < EDGE && dx > 0)) { finger = null; shut(); return rest(); }   // they scroll, or it's the phone's own way back
      f.swiped = true; f.x += Math.sign(dx) * SLOP;
      if (out?.row !== f.row) out = take(f.row);
      easing(out, 'none');
    }
    const to = f.from + e.clientX - f.x, can = Boolean(out.acts[to < 0 ? 'left' : 'right']), full = can && Math.abs(to) > Math.min(f.wide * .52, 260), words = out.button?.firstChild;
    if (full !== out.full && words && !calm.matches) { words.style.transition = 'transform .18s ease-out'; clearTimeout(f.snap); f.snap = setTimeout(() => { words.style.transition = 'none'; }, 180); }
    out.full = full; put(out, can ? Math.max(-f.wide, Math.min(f.wide, to)) : to / 5);   // with nothing that way, it only gives a little
    f.trail = [...f.trail.filter(p => e.timeStamp - p.t < 90), { t: e.timeStamp, x: e.clientX }];
  }, { passive: true });
  // Once it's a swipe, the page doesn't scroll along with it.
  list.addEventListener('touchmove', (e) => { if (finger?.swiped && e.cancelable) e.preventDefault(); }, { passive: false });
  const lift = (e) => {
    const f = finger; if (!f || e.pointerId !== f.id) return;
    clearTimeout(f.timer); clearTimeout(f.snap); finger = null;
    if (f.held || f.swiped || f.mute) deafUntil = Date.now() + 400;   // the click that may follow isn't meant for the row
    if (f.swiped) {
      const a = f.trail[0], b = f.trail.at(-1), way = Math.sign(out.x), speed = b && b.t > a.t && e.timeStamp - b.t < 80 ? way * (b.x - a.x) / (b.t - a.t) : 0;   // px a ms, away from its place
      if (e.type === 'pointercancel' || !out.act) shut(); else if (out.full) go(out);
      else if (speed < -.25 || (Math.abs(out.x) < BUTTON / 2 && speed < .35)) shut(); else glide(out, way * BUTTON);
    } else if (out && !f.onButton) { deafUntil = Date.now() + 400; shut(); }   // a tap on the open row itself
    rest();
  };
  document.addEventListener('pointerup', lift); document.addEventListener('pointercancel', lift);
  // Before anything else hears about a click: the button beside a row, and the clicks that only end a swipe. (A keyboard's or a screen reader's has no detail.)
  window.addEventListener('click', (e) => {
    if (!list.contains(e.target)) return;
    const b = e.target.closest('.sw'), deaf = e.detail > 0 && Date.now() < deafUntil; if (!b && !deaf) return;
    e.preventDefault(); e.stopPropagation(); if (b && !deaf && out?.button === b) go(out);
  }, true);
  list.addEventListener('contextmenu', (e) => { if (finger || Date.now() < deafUntil) e.preventDefault(); });   // the device's own menu for a long press

  return {
    // Whether drawing the list has to wait. Then it's done as soon as it can be.
    holds(draw) { const wait = busy(); waiting = wait ? draw : null; return wait; },
    // The list has been drawn anew: the row that was open stays open.
    again() {
      if (!out || out.row.isConnected) return;
      const { name, x } = out, row = [...list.querySelectorAll(rows)].find(r => nameOf(r) === name); out = null;
      if (row && !off()) { out = take(row); put(out, x); }
    }
  };
}
