// ---- A tour on screen: Foo talks, and everything goes dark and soft except the one thing Foo is talking about ----
// A stop: { at, say: [title, text] } explains something: pressing anywhere goes on.
//   at     what to light up: a selector (its first match that shows), a list of them lit as one block, or a function that gives either as elements
//   act    a control they press themselves to go on, like in a game. The button in the bubble presses it for them.
//   until  something they type or pick in the lit part: true once it's there. auto: goes on by itself then. tap: the field the arrow points at
//   picks  [[label, what to run], …] instead of Next
//   final  the last one, though others follow. aside: one of those: reached from a pick, and not counted in the dots
//   foo    how Foo stands: guide, ask or cheer. fun: with confetti
// The light needs no clipping: four soft panels lie around the lit part, so it stays sharp in every browser and pressing it presses the real thing.
let tourNow = null;   // ends the tour on screen
window.leaveTour = () => tourNow?.();   // they went to another page

const tourShows = (el) => { const r = el.getBoundingClientRect(); return r.width > 4 && r.height > 4 && getComputedStyle(el).visibility !== 'hidden'; };
const tourFind = (at) => [].concat((typeof at === 'function' ? at() : at) || []).map(x => typeof x === 'string' ? [...document.querySelectorAll(x)].find(tourShows) : x).filter(x => x && tourShows(x));
const tourLit = (stop) => tourFind(stop.at || stop.act).length > 0;   // whether what a stop is about is on the page
// Whether it stays where it is when the page scrolls: the bar on top, the menu beside the page, the tabs at the bottom.
const tourPinned = (el) => { for (let x = el; x && x !== document.body; x = x.parentElement) if (/fixed|sticky/.test(getComputedStyle(x).position)) return true; return false; };
const TOUR_ARROW = '<svg viewBox="0 0 48 56" aria-hidden="true"><path d="M17 5h14v22h11L24 50 6 27h11z" fill="#10b981" stroke="#fff" stroke-width="4.5" stroke-linejoin="round"/></svg>';

// Runs a tour and says how it ended: 'done', 'skip', 'later' (they picked something else to do), or 'left' when the page went somewhere else by itself.
// onStep hears the number of each step as it shows.
function runTour(list, onStep) {
  const stops = list.map(s => ({ ...s, at: s.at || s.act }));
  return new Promise((finish) => {
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches, was = document.activeElement;
    const root = document.createElement('div');
    root.className = 'gt';
    root.innerHTML = `<i class="gt-soft"></i><i class="gt-soft"></i><i class="gt-soft"></i><i class="gt-soft"></i><i class="gt-hole"></i><i class="gt-tap" hidden>${TOUR_ARROW}</i>
      <div class="gt-card" role="dialog" aria-modal="true" aria-labelledby="gt-title" aria-describedby="gt-text" tabindex="-1">
        <img class="gt-foo" alt="" width="427" height="433" />
        <div class="gt-say">
          <button type="button" data-gt="skip" class="gt-skip">Skip</button>
          <div aria-live="polite"><p class="sr-only" data-gt-step></p><h2 id="gt-title"></h2><p id="gt-text"></p></div>
          <div class="gt-foot"><span class="gt-dots" aria-hidden="true"></span><span class="gt-acts"></span></div>
        </div>
      </div>`;
    const soft = [...root.querySelectorAll('.gt-soft')], hole = root.querySelector('.gt-hole'), tap = root.querySelector('.gt-tap'), card = root.querySelector('.gt-card');
    const foo = root.querySelector('.gt-foo'), say = root.querySelector('.gt-say'), acts = root.querySelector('.gt-acts'), dots = root.querySelector('.gt-dots');
    let n = -1, stop = null, over = false, raf = 0;
    let from = null, at = null, t0 = 0, side = 'mid', goal = null, goalAt = 0, pinned = false, checked = 0, size = '';   // where the light comes from, is now, since when; where the card goes; where the page scrolls to

    const view = () => { const v = window.visualViewport, zoomed = v && v.scale > 1.05; return { W: document.documentElement.clientWidth, H: v && !zoomed ? v.height : innerHeight, T: v && !zoomed ? v.offsetTop : 0 }; };
    const sized = () => { const { W, H } = view(); return `${W} ${Math.round(H)}`; };   // with a keyboard open only the part above it counts
    const phone = () => document.documentElement.clientWidth < 760;
    const barEnd = () => { const h = document.querySelector('header'); const b = h && tourPinned(h) ? h.getBoundingClientRect().bottom : 0; return Math.max(0, b); };
    const tabsAt = (end) => { const b = document.querySelector('.tabbar'); return b?.getClientRects().length && !pinned ? Math.min(end, b.getBoundingClientRect().top) : end; };   // the tabs at the bottom of a phone aren't part of it
    const boxOf = (what) => {
      const els = tourFind(what); if (!els.length) return null;
      const r = els.map(x => x.getBoundingClientRect());
      const b = Math.max(...r.map(x => x.bottom)), low = els[r.findIndex(x => x.bottom === b)];
      return { el: els[0], l: Math.min(...r.map(x => x.left)), t: Math.min(...r.map(x => x.top)), r: Math.max(...r.map(x => x.right)), b, over: getComputedStyle(low).position === 'absolute' };   // over: a list that hangs over what's under it, which then stays out of the light
    };
    const GAP = 18, pad = () => stop.pad ?? (phone() ? 7 : 10);
    // Something at the very top of a page, with the card above it: the page moves down to make room. Gives how far it still has to move.
    const body = document.querySelector('main'), given = () => parseFloat(getComputedStyle(body).marginTop) || 0;
    const shove = (px) => { const now = given(); body.style.transition = still ? '' : 'margin-top .3s'; body.style.marginTop = px ? `${px}px` : ''; return px - now; };

    // Which side the card goes on, and how far the page has to scroll for the part and the card to fit together.
    function aim() {
      const b = stop.at && boxOf(stop.at), { W, H, T } = view(), small = phone();
      root.classList.toggle('is-low', small && H < 460);   // a keyboard on a small phone: just the question and the button
      const cw = card.offsetWidth, ch = card.offsetHeight; size = sized(); goal = null;
      if (!b) { side = 'mid'; shove(0); return; }
      pinned = tourPinned(b.el);
      const p = pad(), h = b.b - b.t + p * 2, head = pinned ? T : Math.max(T, barEnd());
      const max = Math.max(0, document.documentElement.scrollHeight - innerHeight), to = (y) => Math.min(max, Math.max(0, scrollY + b.t - p - y));
      if (small) {
        side = stop.until || (pinned && b.t > T + H / 2) ? 'top' : 'bottom';
        if (pinned) return void shove(0);
        const more = shove(stop.until ? Math.max(0, Math.round(T + 10 + ch + GAP - (b.t - p + scrollY - given()))) : 0); b.t += more; b.b += more;
        const top = side === 'top' ? T + 10 + ch + GAP : head + 12, end = side === 'top' ? tabsAt(T + H) - 12 : T + H - 10 - ch - GAP, room = end - top;
        goal = to(h <= room ? top + (room - h) / 2 : top);
        // At the very end of the page it can't come up any further: the card goes above it instead.
        const lands = b.t - p - (goal - scrollY);
        if (side === 'bottom' && lands + Math.min(h, 90) > end && lands >= T + 10 + ch + GAP) side = 'top';
      } else {
        const right = b.r + p + GAP + cw <= W - 16, left = b.l - p - GAP - cw >= 16, tall = h > H * .42;
        if (pinned) { side = right && b.r < W * .4 ? 'right' : b.b + p + GAP + ch <= H - 12 ? 'under' : b.t - p - GAP - ch >= 12 ? 'over' : right ? 'right' : 'left'; return; }
        const beside = tall && (right || left), above = Boolean(stop.until) && !beside;   // above a field: the list under it grows and shrinks while they type
        side = beside ? (right ? 'right' : 'left') : above ? 'over' : 'under';
        const top = head + 18 + (above ? ch + GAP : 0), end = H - 18 - (beside || above ? 0 : ch + GAP), room = end - top;
        goal = to(h <= room ? top + Math.min((room - h) / 2, 110) : top);
        const lands = b.t - p - (goal - scrollY);
        if (side === 'under' && lands + Math.min(h, 90) > end && lands - GAP - ch >= 12) side = 'over'; else if (side === 'over' && lands - GAP - ch < 12) side = 'under';
      }
      if (goal !== null && Math.abs(goal - scrollY) > 2) { goalAt = performance.now(); window.scrollTo({ top: goal, behavior: still ? 'auto' : 'smooth' }); } else goal = null;
    }

    // Every frame: the light follows the part it's on, while it scrolls, grows or is drawn again.
    function place(now) {
      const { W, H, T } = view(), cw = card.offsetWidth, ch = card.offsetHeight, small = phone(), b = stop.at && boxOf(stop.at), p = pad(), edge = small ? 6 : 8;
      if (goal !== null && (Math.abs(scrollY - goal) < 2 || now - goalAt > 1200)) goal = null;
      const ahead = goal !== null && !pinned ? scrollY - goal : 0;   // still scrolling: the card goes straight to where the part will be
      let to;
      if (!b) to = { l: W / 2, t: T + H / 2, r: W / 2, b: T + H / 2 };
      else {
        const top = pinned ? T + 3 : Math.max(T, barEnd()) + 4, end = tabsAt(T + H) - edge, bar = pinned && b.el.closest('.tabbar, header')?.getBoundingClientRect();   // a tab or a button at the top: the light stays inside its bar
        const lo = Math.max(bar ? bar.top + 1 : 0, side === 'top' ? T + 10 + ch + GAP : side === 'over' ? 12 + ch + GAP : top), hi = Math.min(bar ? bar.bottom : end, side === 'bottom' ? T + H - 10 - ch - GAP : side === 'under' ? H - 12 - ch - GAP : end);
        const fit = (d) => { const t = Math.min(Math.max(b.t - p + d, lo), hi - 24); return { l: Math.max(edge, b.l - p), t, r: Math.min(W - edge, b.r + p), b: Math.max(t + 24, Math.min(b.b + (b.over ? -1 : p) + d, hi)) }; };
        to = fit(0); to.end = fit(ahead);
      }
      const k = still ? 1 : Math.min(1, (now - t0) / 420), e = 1 - (1 - k) ** 3, mix = (q) => from[q] + (to[q] - from[q]) * e;
      from ||= { l: to.l, t: to.t, r: to.r, b: to.b };
      at = { l: mix('l'), t: mix('t'), r: mix('r'), b: mix('b') };
      const w = Math.max(0, at.r - at.l), h = Math.max(0, at.b - at.t), end = Math.max(innerHeight, T + H);   // never past the edge of the screen: browsers fill a blur there with a mirror image
      const put = (el, x, y, ww, hh) => { const s = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px) ${ww.toFixed(1)} ${hh.toFixed(1)}`; if (el.dataset.at === s) return; el.dataset.at = s; el.style.transform = s.split(') ')[0] + ')'; el.style.width = `${ww.toFixed(1)}px`; el.style.height = `${hh.toFixed(1)}px`; };
      put(soft[0], 0, 0, W, Math.max(0, at.t)); put(soft[1], 0, at.b, W, Math.max(0, end - at.b));
      put(soft[2], 0, at.t, Math.max(0, at.l), h); put(soft[3], at.r, at.t, Math.max(0, W - at.r), h);
      put(hole, at.l, at.t, w, h); hole.classList.toggle('is-none', !b);
      // The card
      const spot = to.end || to; let x, y;
      if (side === 'mid') { x = (W - cw) / 2; y = T + (H - ch) / 2; }
      else if (small) { x = (W - cw) / 2; y = side === 'top' ? T + 10 : T + H - 10 - ch; }
      else if (side === 'right' || side === 'left') { x = side === 'right' ? spot.r + GAP : spot.l - GAP - cw; y = Math.min(H - 14 - ch, Math.max(14, (spot.t + spot.b) / 2 - ch / 2)); }
      else { x = Math.min(W - 16 - cw, Math.max(16, (spot.l + spot.r) / 2 - cw / 2)); y = side === 'under' ? spot.b + GAP : spot.t - GAP - ch; }
      const where = `translate(${Math.round(x)}px,${Math.round(Math.max(T + 6, y))}px)`; if (card.style.transform !== where) card.style.transform = where;
      // The arrow, on the side the card isn't
      const typing = stop.until && document.activeElement?.value && tourFind(stop.at).some(x => x.contains(document.activeElement));   // they've found the field
      const press = b && (stop.act || stop.until) && k === 1 && !typing ? boxOf(stop.tap || stop.act || stop.at) : null; tap.hidden = !press;
      if (press) {
        const mid = Math.min(W - 30, Math.max(30, (press.l + press.r) / 2)), above = Math.min(at.t, press.t - p), below = Math.max(at.b, press.b + p);
        const way = side !== 'over' && above - (side === 'top' ? T + 10 + ch : T) > 74 ? 'down' : !['under', 'bottom'].includes(side) && T + H - below > 74 ? 'up' : at.l > 74 ? 'right' : W - at.r > 74 ? 'left' : '';
        tap.hidden = !way;
        const ax = way === 'right' ? at.l - 36 : way === 'left' ? at.r + 36 : mid, ay = way === 'down' ? above - 34 : way === 'up' ? below + 34 : (press.t + press.b) / 2;
        tap.dataset.way = way; tap.style.transform = `translate(${ax.toFixed(1)}px,${ay.toFixed(1)}px)`;
      }
      // The window changed, or the page above it grew and pushed it away: aim again.
      if (now - checked > 450) {
        checked = now;
        const off = b && !pinned && goal === null && (Math.min(b.b, spot.b) - Math.max(b.t, spot.t) < Math.min(b.b - b.t, spot.b - spot.t) * .6 || (stop.until && b.t < spot.t));   // most of it is out of the light, or the field is
        if (size !== sized() || off) aim();
        if (stop.at && !b && now - t0 > 1500) return next();   // it's gone
      }
    }
    const frame = (now) => { if (over) return; place(now); if (!over) raf = requestAnimationFrame(frame); };

    const there = (s) => !s.at || tourLit(s), path = () => stops.filter(s => !s.aside && there(s)), isLast = () => Boolean(stop.final) || !stops.slice(n + 1).some(s => !s.aside && there(s));
    function go(to, way = 1) {
      while (to >= 0 && to < stops.length && !there(stops[to])) to += way;
      if (to < 0) return; if (to >= stops.length) return end('done');
      n = to; stop = stops[n]; from = at && { ...at }; t0 = performance.now(); onStep?.(stop.n);
      const [title, text] = stop.say, last = isLast(), main = path(), i = main.indexOf(stop), back = i > 0 && !stop.first;
      root.classList.toggle('is-open', Boolean(stop.act || stop.until)); root.classList.toggle('is-mid', !stop.at); root.classList.toggle('is-many', Boolean(stop.picks)); card.setAttribute('aria-modal', String(!stop.until));
      const pose = stop.foo || (stop.until ? 'ask' : last && !stop.act ? 'cheer' : 'guide');
      foo.src = `avatar/poses/${pose}.webp?v=18`;
      root.querySelector('#gt-title').textContent = title; root.querySelector('#gt-text').textContent = text; root.querySelector('#gt-text').hidden = !text;
      root.querySelector('[data-gt-step]').textContent = main.length > 1 && i >= 0 ? `Step ${i + 1} of ${main.length}.` : '';
      dots.innerHTML = main.length > 1 && i >= 0 ? main.map((x, k) => `<b${k === i ? ' class="is-on"' : k < i ? ' class="is-past"' : ''}></b>`).join('') : '';
      root.querySelector('.gt-skip').textContent = stop.skip || 'Skip'; root.querySelector('.gt-skip').hidden = last && !stop.act && !stop.until && !stop.picks;
      acts.innerHTML = stop.picks ? stop.picks.map(([label], i) => `<button type="button" data-gt-pick="${i}" class="btn btn-md${i ? '' : ' btn-go'}">${escapeHtml(label)}</button>`).join('')
        : `${back ? '<button type="button" data-gt="back" class="btn btn-md">Back</button>' : ''}<button type="button" data-gt="next" class="btn btn-go btn-md">${escapeHtml(stop.go || (last ? 'Got it' : 'Next'))}</button>`;
      root.querySelector('.gt-fun')?.remove(); if (stop.fun && !still) card.insertAdjacentHTML('beforeend', `<span class="gt-fun" aria-hidden="true">${'<b></b>'.repeat(18)}</span>`);
      if (!still) [say, foo].forEach(x => { x.classList.remove('is-in'); void x.offsetWidth; x.classList.add('is-in'); });
      sync(); aim();
      const field = stop.until && tourFind(stop.tap || stop.at)[0];
      (field?.matches('input, select') ? field : acts.querySelector('.btn-go')).focus({ preventScroll: true });
    }
    // Next stays off until what's asked for is there.
    function sync() { if (!stop?.until) return; const b = acts.querySelector('[data-gt="next"]'), ok = Boolean(stop.until()); if (b) b.disabled = !ok; if (ok && stop.auto && !stop.gone) { stop.gone = true; next(); } }
    const nudge = () => { if (still) return; hole.classList.remove('is-nudge'); void hole.offsetWidth; hole.classList.add('is-nudge'); };
    function next() { if (performance.now() - t0 < 200 && n > 0) return; go(n + 1); }
    function press() {   // the button in the bubble, or Enter
      if (stop.until && !stop.until()) return nudge();
      if (stop.act) { const b = tourFind(stop.act)[0]; if (b) return b.click(); }
      next();
    }

    function onClick(e) {
      const b = e.target.closest?.('[data-gt], [data-gt-pick]');
      if (b && root.contains(b)) {
        e.preventDefault(); e.stopPropagation();
        if (b.dataset.gtPick) { const run = stop.picks[b.dataset.gtPick][1]; return run({ go: (to = n + 1) => go(to), end }); }
        return b.dataset.gt === 'skip' ? end('skip') : b.dataset.gt === 'back' ? go(n - 1, -1) : press();
      }
      if (root.contains(e.target)) { e.preventDefault(); e.stopPropagation(); if (stop.act || stop.until) return nudge(); if (!stop.picks && !e.target.closest('.gt-card') && performance.now() - t0 > 450) next(); return; }
      if (stop.act && tourFind(stop.act).some(x => x.contains(e.target))) {   // the real control: their press goes through to it
        if (isLast()) end('done'); else setTimeout(() => { if (!over) go(n + 1); });
      } else if (stop.until) setTimeout(() => { if (!over) sync(); });
    }
    function onKey(e) {
      const field = !root.contains(e.target) && stop.until && tourFind(stop.at).some(x => x.contains(e.target));
      if (e.key === 'Escape') { if (field && document.querySelector('.ac-list:not(.hidden)')) return; e.preventDefault(); e.stopPropagation(); return end('skip'); }
      if (e.key === 'Tab') {   // stays with the bubble and the lit part
        const all = [...(stop.until || stop.act ? tourFind(stop.at || stop.act).flatMap(x => [x, ...x.querySelectorAll('input, select, button, a[href], [tabindex="0"]')]) : []), ...card.querySelectorAll('button')].filter(x => x.matches('input, select, button, a[href], [tabindex="0"]') && !x.disabled && tourShows(x));
        const i = all.indexOf(document.activeElement); e.preventDefault(); e.stopPropagation(); all[(i + (e.shiftKey ? -1 : 1) + all.length) % all.length]?.focus({ preventScroll: true }); return;
      }
      if (field) { if (e.key === 'Enter' && !document.querySelector('.ac-list:not(.hidden)') && !e.target.matches('button')) { e.preventDefault(); e.stopPropagation(); press(); } return; }   // typing goes on as usual
      if (e.ctrlKey || e.metaKey || e.altKey) { if (/^[ks]$/i.test(e.key)) e.stopPropagation(); return; }
      if (e.target.closest?.('.gt-card button') && [' ', 'Enter'].includes(e.key)) return e.stopPropagation();
      if (e.key === 'ArrowLeft' && acts.querySelector('[data-gt="back"]')) { e.preventDefault(); go(n - 1, -1); } else if (['ArrowRight', 'Enter'].includes(e.key) && !stop.picks) { e.preventDefault(); press(); } else if (/^(Arrow|Page|Home|End| )/.test(e.key)) e.preventDefault();
      e.stopPropagation();   // the site's one-letter shortcuts wait
    }
    const onType = () => { if (!over) setTimeout(sync); }, hold = (e) => { if (root.contains(e.target) && !e.target.closest('.gt-say')) e.preventDefault(); };
    function end(how) {
      if (over) return; over = true; cancelAnimationFrame(raf); shove(0);
      window.removeEventListener('click', onClick, true); window.removeEventListener('keydown', onKey, true); document.removeEventListener('input', onType); document.removeEventListener('change', onType);
      tourNow = null; root.classList.add('is-out'); root.style.pointerEvents = 'none'; setTimeout(() => root.remove(), still ? 0 : 220);
      card.removeAttribute('aria-modal'); card.setAttribute('aria-hidden', 'true');
      if (!['left', 'later'].includes(how) && !stop?.act && !stop?.until) try { (was?.isConnected ? was : document.body).focus?.({ preventScroll: true }); } catch { /* nothing to go back to */ }
      setTimeout(() => finish(stop?.aside && how === 'done' ? 'later' : how));   // after the page has dealt with the press that ended it
    }

    tourNow = () => end('left');
    window.addEventListener('click', onClick, true); window.addEventListener('keydown', onKey, true); document.addEventListener('input', onType); document.addEventListener('change', onType);
    root.addEventListener('wheel', hold, { passive: false }); root.addEventListener('touchmove', hold, { passive: false });
    document.body.appendChild(root); go(0); if (!over) raf = requestAnimationFrame(frame);
  });
}
