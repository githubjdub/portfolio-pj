// ---- The gift screen: a box drops in and opens, and each thing inside rises out of it to be accepted ----
// openGiftScreen({ gifts, preview, accept(part), closed(took anything) }) is called by src/app/17c-gifts.js once this file has loaded.
// "Skip animation" shows the same things as a plain list. Either way, each one waits for its own Accept.
// How each gift looks and sounds. air: what drifts by. mark: the shape in the air and in the confetti, in the colors of drift.
// The colors of the room are in styles.css ([data-theme]). coins: what the Coins line opens with.
const GIFT_WARM = ['#f59e0b', '#ea580c', '#dc2626', '#fbbf24', '#b45309'];
const GIFT_LOOKS = {
  launch: { sub: 'Thanks for being here from the start.', air: 'spark', colors: ['#34d399', '#fbbf24', '#fff3c4', '#ffffff', '#5eead4', '#f59e0b'], line: 'Spend them on your Foo, or award them to members who help you. They never expire.' },
  board: { sub: 'Nicely done.', air: 'spark', colors: ['#fbbf24', '#fde68a', '#ffffff', '#34d399', '#f59e0b'] },
  ribbon: { air: 'spark', colors: ['#3b82f6', '#bfdbfe', '#ffffff', '#fbbf24', '#93c5fd'] },
  team: { sub: 'Just for you.', air: 'spark', colors: ['#fbbf24', '#ffffff', '#cbd5e1', '#34d399', '#fde68a'] },
  friend: { air: 'heart', mark: 'heart', drift: ['#ff8f8a', '#ffc9b8', '#fff0de'], colors: ['#ef5a5a', '#fff3df', '#fca5a5', '#ffffff', '#fbbf24'] },
  newyear: { sub: 'Here’s to the year ahead.', air: 'boom', drift: ['#ffd76a', '#fff3c4', '#a5b4fc', '#ffffff'], colors: ['#fbbf24', '#fde68a', '#ffffff', '#a5b4fc', '#e2e8f0'], coins: 'Something to start the year with.' },
  winter: { sub: 'Something warm for the season.', air: 'flake', mark: 'flake', colors: ['#ffffff', '#bfdbfe', '#93c5fd', '#e2e8f0', '#fcd34d'], coins: 'A little extra for the season.' },
  lunar: { sub: 'Wishing you a lucky year.', air: 'lantern', drift: ['#ffd98a', '#ff7a4d', '#d92f36', '#b01f2b'], colors: ['#fbbf24', '#ef4444', '#fde68a', '#fca5a5', '#ffffff'], coins: 'Good luck comes in gold.' },
  valentine: { sub: 'With love from Folio.', air: 'heart', mark: 'heart', drift: ['#ff9db5', '#ffc2d1', '#ff6f91'], colors: ['#fb7185', '#fda4af', '#ffffff', '#fecdd3', '#fbbf24'], coins: 'A little something sweet.' },
  spring: { sub: 'The trees are in bloom.', air: 'fall', mark: 'petal', drift: ['#ffd3e2', '#ffc0d6', '#ffe6ee'], colors: ['#f9a8d4', '#fbcfe8', '#86efac', '#ffffff', '#fde68a'], coins: 'A little extra for the season.' },
  patrick: { sub: 'Lucky you.', air: 'fall', mark: 'clover', drift: ['#4ade80', '#86efac', '#22c55e'], colors: ['#4ade80', '#fbbf24', '#bbf7d0', '#ffffff', '#fde68a'], coins: 'Straight from the pot of gold.' },
  earth: { sub: 'Something green for your Foo.', air: 'fall', mark: 'leaf', drift: ['#86efac', '#4ade80', '#a3e635', '#5eead4'], colors: ['#4ade80', '#5eead4', '#bae6fd', '#ffffff', '#a3e635'], coins: 'A little extra for Earth Day.' },
  market: { sub: 'The New York Stock Exchange goes back to May 17, 1792.', air: 'fall', mark: 'curl', drift: ['#ffffff', '#f5ead0', '#e2e8f0'], colors: ['#ffffff', '#f5ead0', '#f87171', '#fbbf24', '#93c5fd'], coins: 'Every birthday needs a present.' },
  summer: { sub: 'Something fresh for sunny days.', air: 'spark', colors: ['#fde047', '#fb923c', '#ffffff', '#f87171', '#86efac'], coins: 'A little extra for the season.' },
  july: { sub: 'Fireworks included.', air: 'boom', drift: ['#f87171', '#ffffff', '#93c5fd', '#fca5a5'], colors: ['#ef4444', '#ffffff', '#3b82f6', '#fca5a5', '#bfdbfe'], coins: 'A little extra for the Fourth.' },
  fall: { sub: 'The leaves are turning.', air: 'fall', mark: 'leaf', drift: GIFT_WARM, colors: ['#f59e0b', '#ea580c', '#fde68a', '#ffffff', '#dc2626'], coins: 'A little extra for the season.' },
  moon: { sub: 'Wishing you a bright full moon.', air: 'lantern', drift: ['#fff6d5', '#ffd77a', '#eea43a', '#bf7a22'], colors: ['#fde68a', '#fff7d6', '#fbbf24', '#c7d2fe', '#ffffff'], coins: 'Good things come round.' },
  halloween: { sub: 'No tricks, only treats.', air: 'bat', mark: 'bat', drift: ['#8f72dc', '#a78bfa', '#7658c4'], colors: ['#fb923c', '#a78bfa', '#ffffff', '#fdba74', '#84cc16'], coins: 'Better than candy.' },
  diwali: { sub: 'Wishing you light and good fortune.', air: 'fall', mark: 'petal', drift: ['#ffb020', '#ff8a1f', '#ffd257'], colors: ['#fbbf24', '#f472b6', '#fde68a', '#fb923c', '#ffffff'], coins: 'A little extra for the festival of lights.' },
  thanks: { sub: 'Thanks for being part of Folio.', air: 'fall', mark: 'leaf', drift: GIFT_WARM, colors: ['#f59e0b', '#b91c1c', '#fde68a', '#ffffff', '#ea580c'], coins: 'Our way of saying thanks.' }
};
const giftCoinsLine = (L) => L.line || (L.coins ? `${L.coins} Spend them on your Foo, or award them to members.` : 'Spend them on your Foo, or award them to members who help you.');
const GIFT_PLAIN = 'folio_gift_anim';
// A first-steps gift is named after the steps in it: step_holding, step_trade or step_holding_trade. step_checklist is for all of Foo's checklist.
const GIFT_STEPS = { step_holding: ['You added your first holding', 'Nice start. Here’s something for it.'], step_trade: ['You shared your first trade', 'Thanks for sharing. Here’s something for it.'], step_holding_trade: ['A gift for your first steps', 'You added a holding and shared a trade.'], step_checklist: ['You finished Foo’s checklist', 'All four. Foo has been waiting to give you this.'] };
const giftStep = (g) => GIFT_STEPS[g.theme] || GIFT_STEPS.step_holding_trade;
// Bring a friend: friend is for the one who sent the link, friend_new for the one who came with it.
const GIFT_FRIENDS = { friend: ['Your friend is on Folio', 'They added their first stock, so you both get a gift.'], friend_new: ['A gift for you and your friend', 'You came with a friend’s link, so you both get one.'] };
const giftFriend = (g) => GIFT_FRIENDS[g.theme] || GIFT_FRIENDS.friend;
// The monthly ribbon of a region or a state. areas: where they won it, the region first.
const giftRibbon = (g) => `The best return of ${fullMonth(g.month)} ${(g.areas || []).map(homeIn).join(' and ')}.`;
const giftTitle = (g) => g.theme === 'ribbon' ? `${fullMonth(g.month)}’s blue ribbon` : g.kind === 'board' ? `${fullMonth(g.month)} leaderboard` : g.kind === 'step' ? giftCoinsName(g.theme) : g.kind === 'launch' ? 'Grand Opening gift' : g.kind === 'team' ? 'Gift from the Folio team' : g.kind === 'friend' ? 'Bring a friend' : `${seasonName(g.theme)} gift`;
const giftHello = (g) => g.theme === 'ribbon' ? 'You won the blue ribbon' : g.kind === 'board' ? `You finished #${fmtCount(g.place)} in ${fullMonth(g.month)}` : g.kind === 'step' ? giftStep(g)[0] : g.kind === 'launch' ? 'Your Grand Opening gift' : g.kind === 'team' ? 'A gift from the Folio team' : g.kind === 'friend' ? giftFriend(g)[0] : `Your ${seasonCalled(g.theme)} gift`;
const giftNoteHtml = (note) => note ? `<blockquote class="gft-note"><p>${escapeHtml(note)}</p><cite>The Folio team</cite></blockquote>` : '';
const giftCross = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8"/></svg>';
const giftTick = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3.5 8.5l3 3 6-7"/></svg>';

// Confetti, snow, leaves and spinning Coins in front of everything; lanterns, hearts, bats and fireworks behind the gift and the words.
// It only runs while something is in the air.
function giftFx(canvas, behind) {
  const over = canvas.getContext('2d'), under = behind.getContext('2d'); let g = over;
  const R = (a, b) => a + Math.random() * (b - a), any = (l) => l[Math.random() * l.length | 0], spin = new Image(); spin.src = giftPic('spin');
  let w = 0, h = 0, k = 1, raf = 0, last = 0, due = 0, air = null, look = null, bits = [];
  const flake = document.createElement('canvas'); flake.width = flake.height = 64;
  { const f = flake.getContext('2d'); f.translate(32, 32); f.strokeStyle = '#fff'; f.lineWidth = 4; f.lineCap = 'round'; for (let i = 0; i < 6; i++) { f.rotate(Math.PI / 3); f.beginPath(); f.moveTo(0, 0); f.lineTo(0, -26); f.moveTo(0, -15); f.lineTo(7, -22); f.moveTo(0, -15); f.lineTo(-7, -22); f.stroke(); } }
  const lamps = new Map(), lampOf = (hues) => {   // a lit paper lantern with a tassel. hues: from its light to its edge
    if (lamps.has(hues)) return lamps.get(hues); const lamp = document.createElement('canvas'), [lit, warm, body, edge] = hues; lamp.width = 120; lamp.height = 168; lamps.set(hues, lamp);
    const f = lamp.getContext('2d'), shine = (x, y, r, stops) => { const q = f.createRadialGradient(x, y, 0, x, y, r); stops.forEach(([at, c]) => q.addColorStop(at, c)); return q; }, bar = (y, w, h2) => { f.fillStyle = '#f3c25f'; f.beginPath(); f.roundRect(60 - w / 2, y, w, h2, 3); f.fill(); };
    f.fillStyle = shine(60, 66, 60, [[0, 'rgba(255,176,92,.5)'], [.55, 'rgba(255,140,70,.16)'], [1, 'rgba(255,120,60,0)']]); f.fillRect(0, 0, 120, 132);
    f.strokeStyle = '#f3c25f'; f.lineWidth = 2; f.lineCap = 'round'; f.beginPath(); f.moveTo(60, 16); f.lineTo(60, 30); for (const x of [-5, 0, 5]) { f.moveTo(60, 106); f.quadraticCurveTo(60 + x, 118, 60 + x, 138); } f.stroke();
    f.fillStyle = shine(60, 70, 42, [[0, lit], [.35, warm], [.8, body], [1, edge]]); f.beginPath(); f.ellipse(60, 68, 38, 32, 0, 0, 7); f.fill();
    f.strokeStyle = 'rgba(255,226,170,.38)'; f.lineWidth = 1.6; for (const r of [13, 27]) { f.beginPath(); f.ellipse(60, 68, r, 31.5, 0, 0, 7); f.stroke(); }
    bar(32, 34, 8); bar(96, 34, 8); f.fillStyle = body; f.beginPath(); f.arc(60, 108, 4.5, 0, 7); f.fill(); return lamp;
  };
  const DRAW = {
    lantern(b) { g.rotate(.1 * Math.sin(b.f)); g.drawImage(lampOf(b.c), -b.s * .714, -b.s, b.s * 1.428, b.s * 2); },
    paper(b) { g.scale(1, Math.cos(b.f)); g.fillStyle = b.c; g.fillRect(-b.s / 2, -b.s * .32, b.s, b.s * .64); },
    dot(b) { g.fillStyle = b.c; g.beginPath(); g.arc(0, 0, b.s * .36, 0, 7); g.fill(); },
    curl(b) { g.scale(Math.cos(b.f), 1); g.strokeStyle = b.c; g.lineWidth = b.s * .24; g.lineCap = 'round'; g.beginPath(); g.moveTo(-b.s, 0); g.quadraticCurveTo(-b.s / 2, -b.s * .9, 0, 0); g.quadraticCurveTo(b.s / 2, b.s * .9, b.s, 0); g.stroke(); },
    flake(b) { g.drawImage(flake, -b.s, -b.s, b.s * 2, b.s * 2); },
    petal(b) { g.scale(1, .35 + .65 * Math.abs(Math.cos(b.f))); g.fillStyle = b.c; g.beginPath(); g.ellipse(0, 0, b.s, b.s * .62, 0, 0, 7); g.fill(); },
    heart(b) { const r = b.s; g.scale(.75 + .25 * Math.cos(b.f * .4), 1); g.fillStyle = b.c; g.beginPath(); g.moveTo(0, r * .9); g.bezierCurveTo(-r * 1.5, -r * .1, -r * .75, -r * 1.15, 0, -r * .35); g.bezierCurveTo(r * .75, -r * 1.15, r * 1.5, -r * .1, 0, r * .9); g.fill(); },
    leaf(b) { const r = b.s * 1.2; g.scale(1, .35 + .65 * Math.abs(Math.cos(b.f))); g.fillStyle = b.c; g.beginPath(); g.moveTo(-r, 0); g.quadraticCurveTo(-r * .15, -r * .95, r, 0); g.quadraticCurveTo(-r * .15, r * .95, -r, 0); g.fill(); g.strokeStyle = 'rgba(0,0,0,.2)'; g.lineWidth = r * .1; g.beginPath(); g.moveTo(-r * 1.4, 0); g.lineTo(r * .65, 0); g.stroke(); },
    clover(b) { const r = b.s * 1.15; g.scale(1, .5 + .5 * Math.abs(Math.cos(b.f))); g.fillStyle = b.c; for (let i = 0; i < 4; i++) { g.rotate(Math.PI / 2); for (const x of [-1, 1]) { g.beginPath(); g.ellipse(x * r * .22, -r * .56, r * .3, r * .44, x * .5, 0, 7); g.fill(); } } },
    bat(b) { const r = b.s * 1.5, y = Math.sin(b.f) * r * .45; g.fillStyle = b.c; g.beginPath(); g.moveTo(0, r * .3); for (const x of [1, -1]) { g.quadraticCurveTo(x * r * .35, -r * .05, x * r * .55, r * .2); g.quadraticCurveTo(x * r * .85, -y * .4, x * r * 1.35, -y); g.quadraticCurveTo(x * r * .8, -r * .62 - y * .3, x * r * .2, -r * .16); g.lineTo(x * r * .16, -r * .42); g.lineTo(0, -r * .24); if (x > 0) g.lineTo(0, r * .3); } g.fill(); },
    ray(b) { const n = Math.min(b.s * 9, Math.hypot(b.vx, b.vy) * .19), o = g.globalAlpha; g.rotate(Math.atan2(b.vy, b.vx)); g.strokeStyle = g.fillStyle = b.c; g.lineWidth = b.s * .4; g.lineCap = 'round'; g.globalAlpha = o * .5; g.beginPath(); g.moveTo(-n, 0); g.lineTo(0, 0); g.stroke(); g.globalAlpha = o; g.beginPath(); g.arc(0, 0, b.s * .42, 0, 7); g.fill(); },   // a spark with its trail behind it
    spark(b) { const r = b.s * (.5 + .5 * Math.sin(b.f)); g.fillStyle = b.c; g.beginPath(); g.moveTo(0, -r); g.quadraticCurveTo(0, 0, r, 0); g.quadraticCurveTo(0, 0, 0, r); g.quadraticCurveTo(0, 0, -r, 0); g.quadraticCurveTo(0, 0, 0, -r); g.fill(); },
    coin(b) { if (spin.complete && spin.naturalWidth) g.drawImage(spin, (Math.floor(b.f * 2.5) % 16 + 16) % 16 * 192, 0, 192, 192, -b.s, -b.s, b.s * 2, b.s * 2); }
  };
  const size = () => { w = innerWidth; h = innerHeight; k = Math.min(devicePixelRatio || 1, 2, Math.sqrt(2.6e6 / (w * h))); for (const c of [canvas, behind]) { c.width = Math.round(w * k); c.height = Math.round(h * k); } };
  const bit = (o) => ({ t: 0, life: 6, vx: 0, vy: 0, g: 0, d: 0, a: R(0, 6), va: R(-4, 4), f: R(0, 6), vf: R(4, 11), sway: 0, w: R(1, 2.4), p: R(0, 6), o: 1, ...o });
  const side = (near) => { const x = R(0, near) * w; return Math.random() < .5 ? x : w - x; };   // most things behind the words keep to the sides
  const AIR = {   // what drifts by, and how much of it each second. low: behind the gift and the words
    flake: [7, () => { const s = R(2.5, 9); return bit({ k: s > 6 ? 'flake' : 'dot', c: '#fff', s, x: R(-20, w), y: -14, vy: 26 + s * 7, life: 40, sway: 16, va: R(-.7, .7), o: .35 + s * .05 }); }],
    fall: [4, (L) => bit({ k: L.mark, c: any(L.drift), s: R(4, 8), x: R(-60, w), y: -14, vy: R(38, 66), vx: R(8, 26), life: 40, sway: 26, va: R(-1, 1), vf: R(.8, 2), o: .85 })],
    lantern: [2.6, (L) => { if (Math.random() > .34) return AIR.spark[1](L); const s = R(14, 40), v = 9 + s * .75; return bit({ k: 'lantern', c: L.drift, s, low: true, x: side(w < 640 ? .5 : .3), y: h + 28, vy: -v, life: (h + 130) / v, sway: 7, w: R(.4, .8), a: 0, va: 0, vf: R(.7, 1.3), o: (.5 + s * .011) * (w < 640 ? .75 : 1) }); }],
    heart: [1.7, (L) => { const s = R(7, 19), v = 16 + s * 1.7; return bit({ k: 'heart', c: any(L.drift), s, low: true, x: side(w < 640 ? .5 : .36), y: h + 24, vy: -v, life: (h + 80) / v, sway: 12, w: R(.5, 1), a: R(-.25, .25), va: 0, vf: R(.8, 1.6), o: .3 + s * .024 }); }],
    bat: [.7, (L) => { const s = R(8, 19), v = 40 + s * 4, to = Math.random() < .5 ? 1 : -1; return bit({ k: 'bat', c: any(L.drift), s, low: true, x: to > 0 ? -40 : w + 40, y: R(.06, .72) * h, vx: to * v, vy: R(-9, 9), life: (w + 90) / v, a: 0, va: 0, vf: R(9, 14), o: .9 }); }],
    boom: [.7, (L) => { const x = side(w < 640 ? .5 : .3), y = R(.09, w < 640 ? .3 : .5) * h, c = any(L.drift), c2 = any(L.drift), top = R(.8, 1.25) * Math.min(330, w * .5);
      return [[1, 30, c], [.72, 20, c], [.4, 12, c2]].flatMap(([far, n, c]) => { const from = R(0, 6.283); return Array.from({ length: n }, (_, i) => { const a = from + i / n * 6.283 + R(-.04, .04), v = top * far * R(.94, 1.04); return bit({ k: 'ray', c, s: R(3.6, 5), low: true, x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, g: 58, d: 1.9, life: R(1.5, 2.2), a: 0, va: 0, o: .95 }); }); }); }],
    spark: [5, () => bit({ k: 'spark', c: any(['#ffe9a6', '#ffffff', '#fbbf24']), s: R(3, 8), x: R(0, w), y: R(0, h * .8), vy: -R(4, 14), life: R(1.6, 3), va: 0, a: 0, vf: R(2, 4), o: .7 })]
  };
  function step(now) {
    const dt = Math.min(.04, (now - (last || now - 16)) / 1000); last = now; raf = 0;
    if (air) for (due += dt * air[0] * Math.min(1.6, w / 700 + .5); due > 1; due--) bits.push(...[].concat(air[1](look)));
    for (const c of [over, under]) { c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, canvas.width, canvas.height); }
    bits = bits.filter(b => {
      const q = Math.exp(-b.d * dt); b.t += dt; b.vy = (b.vy + b.g * dt) * q; b.vx *= q; b.x += (b.vx + Math.sin(b.t * b.w + b.p) * b.sway) * dt; b.y += b.vy * dt; b.a += b.va * dt; b.f += b.vf * dt;
      if (b.t > b.life || b.y > h + 30) return false;
      const x = Math.cos(b.a) * k, y = Math.sin(b.a) * k; g = b.low ? under : over; g.setTransform(x, y, -y, x, b.x * k, b.y * k); g.globalAlpha = b.o * Math.min(1, b.t * 8, (b.life - b.t) * 2); DRAW[b.k](b); return true;
    });
    if (bits.length || air) raf = requestAnimationFrame(step); else last = 0;
  }
  const go = () => { if (!raf) raf = requestAnimationFrame(step); };
  size(); addEventListener('resize', size);
  return {
    air(L) {   // L: one of GIFT_LOOKS, or null to let the air clear. Snow, leaves, lanterns, hearts and bats are already there when the window opens.
      look = L; air = L ? AIR[L.air] : null; if (!air) return;
      if (L.air === 'bat') for (let i = 0; i < 6; i++) bits.push(Object.assign(air[1](L), { x: R(0, w), t: .1 })); else if (!['spark', 'boom'].includes(L.air)) for (let i = 0; i < 26; i++) bits.push(Object.assign(air[1](L), { y: R(0, h), t: .2 })); go();
    },
    // Thrown up out of (x, y). aim: 0 is straight up, in radians; wide: how far to each side.
    burst(x, y, { n = 90, colors, kinds = ['paper', 'paper', 'dot', 'curl'], power = 1, aim = 0, wide = .95 }) {
      const top = Math.sqrt(h) * 52 * power;
      for (let i = 0; i < n; i++) { const a = aim + R(-wide, wide), v = top * R(.35, 1), kind = any(kinds), coin = kind === 'coin'; bits.push(bit({ k: kind, c: any(colors), s: coin ? R(11, 20) : kind === 'flake' ? R(5, 11) : R(6, 12), x, y, vx: Math.sin(a) * v, vy: -Math.cos(a) * v, g: coin ? 1500 : 950, d: coin ? 1.1 : 2.3, life: R(2.6, 4.4), sway: coin ? 0 : 34, va: coin ? 0 : R(-5, 5), a: coin ? 0 : R(0, 6), vf: coin ? R(5, 9) : R(5, 13) })); }
      go();
    },
    stop() { cancelAnimationFrame(raf); removeEventListener('resize', size); bits = []; air = null; }
  };
}

// A badge leans toward the pointer and catches the light.
function giftTilt(stage, prize) {
  if (stage.dataset.tilt) return; stage.dataset.tilt = 'on';
  stage.addEventListener('pointermove', (e) => {
    const b = prize.querySelector('.f26'); if (!b) return;
    const r = b.getBoundingClientRect(), x = Math.max(-1, Math.min(1, (e.clientX - r.left - r.width / 2) / r.width)), y = Math.max(-1, Math.min(1, (e.clientY - r.top - r.height / 2) / r.height));
    b.classList.add('is-held'); b.style.setProperty('--rx', `${(-y * 24).toFixed(1)}deg`); b.style.setProperty('--ry', `${(x * 28).toFixed(1)}deg`); b.style.setProperty('--gx', `${(50 + x * 45).toFixed(0)}%`); b.style.setProperty('--gy', `${(50 + y * 45).toFixed(0)}%`);
  });
  stage.addEventListener('pointerleave', () => { const b = prize.querySelector('.f26'); if (b) { b.classList.remove('is-held'); ['--rx', '--ry', '--gx', '--gy'].forEach(k => b.style.removeProperty(k)); } });
}

function openGiftScreen({ gifts, preview = false, accept, closed }) {
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches, F = window.folioAvatars;
  let plain = calm; try { plain ||= localStorage.getItem(GIFT_PLAIN) === 'off'; } catch { /* storage is off */ }
  let at = 0, now = null, run = 0, busy = false, took = [], live = null, stories = {}, theme = '';
  const d = document.createElement('dialog'); d.className = 'gft'; d.tabIndex = -1; d.setAttribute('aria-labelledby', 'gft-title');
  d.innerHTML = `<i class="gft-rays"></i><i class="gft-halo"></i><canvas class="gft-fx" aria-hidden="true"></canvas><canvas class="gft-fx is-under" aria-hidden="true"></canvas>
    <div class="gft-top"><span data-gft-count></span>${preview ? '<span class="gft-tag">Preview</span>' : ''}<i></i><button type="button" data-gft="mode" class="gft-quiet"></button><button type="button" data-gft="later" class="gft-x" aria-label="Close and open later" title="Open later">${giftCross}</button></div>
    <div class="gft-body" data-gft-body></div><p class="sr-only" role="status" data-gft-say></p>`;
  const $ = (s) => d.querySelector(s), body = $('[data-gft-body]'), todo = (g) => g.parts.filter(p => !p.done && !p.lost), say = (t) => { $('[data-gft-say]').textContent = t; };
  const wait = (ms) => new Promise(ok => setTimeout(ok, ms)), move = (el, frames, o) => el.animate(frames, { fill: 'both', ...o }).finished.catch(() => {});

  // ---- what each thing is called, says and looks like ----
  const until = (g) => g.kind === 'season' && g.ends ? ` It’s here until ${new Date(Date.parse(g.ends) - 1000).toLocaleDateString('en-US', { month: 'long', day: 'numeric', timeZone: 'America/New_York' }).replace(' ', '\u00a0')}.` : '';
  const nameOf = (p) => p.type === 'coins' ? `${fmtCount(p.amount)} Coins` : p.type === 'badge' ? `${BADGE_BY_ID[p.badge]?.name || 'New'} badge` : p.name || 'Something for your Foo';
  const lineOf = (g, p) => p.type === 'coins' ? (g.note ? '' : giftCoinsLine(GIFT_LOOKS[giftBox(g.theme)])) : p.type === 'badge' ? BADGE_BY_ID[p.badge]?.earned || '' : stories[p.item] || 'New for your Foo.';
  // The same line with its places as links. Following one accepts the Coins first, then opens the page. where: "gift:part" in the list.
  const linkOf = (g, p, where = '') => p.type !== 'coins' ? escapeHtml(lineOf(g, p)) : ['your Foo|avatar', 'award them to members|feed'].reduce((t, x) => { const [words, page] = x.split('|'); return t.replace(words, `<a href="#/${page}" data-gft-link="${page}" data-gft-at="${where}" class="gft-link">${words}</a>`); }, escapeHtml(lineOf(g, p)));
  const picOf = (p) => p.type === 'coins' ? giftPic('coins') : giftPic(`item-${p.slot}-${p.item}`);
  const artOf = (p, size) => p.type === 'badge' ? (p.badge === FOUNDING ? foundingArt({ size, hero: size > 90 }) : badgeArt(p.badge, { size, level: 1 }))
    : `<img src="${size < 90 && p.type === 'coins' ? giftPic('coin-s') : picOf(p)}" alt="" ${p.type === 'item' ? `data-gft-item="${escapeHtml(p.slot)}:${escapeHtml(p.item)}"` : ''} class="${p.slot === 'scene' ? 'is-scene' : ''}" />`;
  // An item without a picture of its own in avatar/gifts is drawn here.
  d.addEventListener('error', async (e) => { const k = e.target.dataset?.gftItem; if (!k) return; delete e.target.dataset.gftItem; try { const E = await F.load(), [slot, id] = k.split(':'); e.target.src = E.itemPicture(slot, id, 512).toDataURL(); } catch { e.target.remove(); } }, true);

  const paintTop = () => {
    const open = gifts.some(g => todo(g).length);
    $('[data-gft-count]').textContent = open && gifts.length > 1 && !plain ? `Gift ${at + 1} of ${gifts.length}` : '';
    const m = $('[data-gft="mode"]'); m.textContent = plain ? 'Play animations' : 'Skip animation'; m.hidden = !open || calm; $('[data-gft="later"]').title = open ? 'Open later' : 'Close';
  };
  const fail = (box, err) => { const p = box.querySelector('.gft-err'); p.textContent = err.message; p.hidden = false; };
  async function take(p) { await accept(p); took.push(p); }

  // ---- one box at a time ----
  let fx = null;
  function dress(g) {   // the room takes the color of the gift
    const t = giftBox(g.theme); if (t === theme) return; theme = t; d.dataset.theme = t; fx?.air(plain ? null : GIFT_LOOKS[t]);
  }
  const trayHtml = (g) => g.parts.map((p, i) => `<li class="${p.done ? 'is-in' : ''}" data-slot="${i}">${p.done ? artOf(p, 36) : ''}</li>`).join('');
  function showBox() {
    const g = gifts[at], n = todo(g).length, some = n < g.parts.length; run++; busy = false; d.classList.remove('is-lit'); dress(g); paintTop();
    body.innerHTML = `<div class="gft-show"><div class="gft-stage" data-gft-stage>
        <img class="gft-back" src="${giftPic(`${theme}-open`)}" alt=""><div class="gft-prize" data-gft-prize></div><img class="gft-front" src="${giftPic(`${theme}-front`)}" alt=""><img class="gft-lid" src="${giftPic(`${theme}-lid`)}" alt="">
        <button type="button" data-gft="open" class="gft-tap" tabindex="-1" aria-hidden="true"></button></div>
      <div class="gft-words" data-gft-words><h2 id="gft-title">${giftHello(g)}</h2><p>${some ? `${n} ${n === 1 ? 'thing is' : 'things are'} still inside.` : g.kind === 'step' ? giftStep(g)[1] : g.kind === 'friend' ? giftFriend(g)[1] : g.theme === 'ribbon' ? giftRibbon(g) : g.kind === 'board' ? `Out of ${fmtCount(g.total)} members on the leaderboard. Nicely done.` : GIFT_LOOKS[theme].sub}${until(g)}</p><button type="button" data-gft="open" class="gft-go">Open gift</button></div>
      <ol class="gft-tray" aria-hidden="true" data-gft-tray>${trayHtml(g)}</ol></div>`;
    say(giftHello(g)); point($('.gft-go'));
  }
  async function openBox() {
    if (busy) return; busy = true; const r = run, st = $('[data-gft-stage]'), words = $('[data-gft-words]'), box = ['.gft-back', '.gft-front', '.gft-lid'].map($);
    words.classList.add('is-off'); st.classList.add('is-awake');
    box.forEach(el => el.animate([0, -3.4, 3.2, -3, 2.6, -1.4, 0].map((a, i) => ({ transform: `translateY(${i % 2 ? -1.4 : 0}%) rotate(${a}deg)` })), { duration: 520, easing: 'ease-in-out' }));
    await wait(500); if (r !== run) return;
    const q = st.getBoundingClientRect(); d.style.setProperty('--x', `${Math.round(q.left + q.width / 2)}px`); d.style.setProperty('--y', `${Math.round(q.top + q.height * .36)}px`); d.style.setProperty('--r', `${Math.round(q.width * 2.1)}px`); d.classList.add('is-lit');
    st.classList.add('is-open'); throwUp({ n: 110 });
    move($('.gft-lid'), [{ transform: 'none', opacity: 1 }, { transform: 'translate(9%,-46%) rotate(14deg)', opacity: 1, offset: .45, easing: 'ease-in' }, { transform: 'translate(24%,-74%) rotate(46deg) scale(.86)', opacity: 0 }], { duration: 720, easing: 'cubic-bezier(.1,.8,.4,1)' });
    await wait(330); if (r === run) nextPart();
  }
  const throwUp = (o = {}) => { const b = $('[data-gft-stage]')?.getBoundingClientRect(), L = GIFT_LOOKS[theme]; if (b) fx.burst(b.left + b.width / 2, b.top + b.height * (o.low ?? .5), { colors: L.colors, kinds: L.mark ? [L.mark, L.mark, 'paper', 'dot', 'curl'] : undefined, ...o }); };
  async function nextPart() {
    const g = gifts[at], p = now = todo(g)[0], r = run, i = g.parts.indexOf(p), prize = $('[data-gft-prize]'), words = $('[data-gft-words]'); busy = true;
    d.querySelectorAll('[data-slot]').forEach(li => li.classList.toggle('is-now', Number(li.dataset.slot) === i));
    if (p.type === 'badge') giftTilt($('[data-gft-stage]'), prize);
    prize.className = `gft-prize is-${p.type}${p.slot === 'scene' ? ' is-scene' : ''}`; prize.innerHTML = artOf(p, Math.round(prize.offsetWidth * .92));
    const rise = move(prize, [{ transform: 'translateY(74%) scale(.16)', opacity: 0, zIndex: 2 }, { transform: 'translateY(48%) scale(.36)', opacity: 1, zIndex: 2, offset: .3 }, { transform: 'translateY(-7%) scale(1.05)', opacity: 1, zIndex: 6, offset: .74 }, { transform: 'none', opacity: 1, zIndex: 6 }], { duration: 760, easing: 'cubic-bezier(.3,.7,.3,1)' });
    await wait(430); if (r !== run) return;
    if (p.type === 'coins') throwUp({ n: 26, kinds: ['coin'], power: .86, wide: .6, low: .62 }); else throwUp({ n: 34, power: .7, low: .4 });
    words.innerHTML = `<p class="gft-kind">${giftTitle(g)}${g.parts.length > 1 ? ` · ${i + 1} of ${g.parts.length}` : ''}</p><h2 id="gft-title">${escapeHtml(nameOf(p))}</h2>${lineOf(g, p) ? `<p>${linkOf(g, p)}</p>` : ''}${p.type === 'coins' ? giftNoteHtml(g.note) : ''}<button type="button" data-gft="take" class="gft-go">Accept</button><p class="gft-err" role="alert" hidden></p>`;
    words.classList.remove('is-off'); say(`You got ${nameOf(p)}. ${p.type === 'coins' && g.note ? g.note : lineOf(g, p)}`); point($('.gft-go')); busy = false;
    if (p.type === 'coins') { const h = $('#gft-title'), t0 = performance.now(), tick = (t) => { if (r !== run || !h.isConnected) return; const x = Math.min(1, (t - t0) / 700); h.textContent = `${fmtCount(Math.round(p.amount * (1 - (1 - x) ** 3)))} Coins`; if (x < 1) requestAnimationFrame(tick); }; requestAnimationFrame(tick); }
    await rise;
  }
  function leave(page, p) { d.close(); window.switchTab(page); window.scrollTo(0, 0); if (p) window.showToast(`${nameOf(p)} added to your account.`, 'success'); }
  async function takeNow(page) {
    if (busy || !now) return; busy = true; const g = gifts[at], p = now, r = run, b = $('.gft-go'), words = $('[data-gft-words]');
    b.setAttribute('aria-busy', 'true'); const slow = setTimeout(() => { b.textContent = 'Adding…'; }, 350); words.querySelector('.gft-err').hidden = true;
    try { await take(p); } catch (err) { clearTimeout(slow); if (r !== run) return; b.textContent = err.gone ? 'Continue' : 'Try again'; b.dataset.gft = err.gone ? 'skip' : 'take'; b.removeAttribute('aria-busy'); fail(words, err); busy = false; return; }
    clearTimeout(slow); if (r !== run) return; if (page) return leave(page, p);
    now = null; const prize = $('[data-gft-prize]'), slot = d.querySelector(`[data-slot="${g.parts.indexOf(p)}"]`), a = prize.getBoundingClientRect(), z = slot.getBoundingClientRect();
    words.classList.add('is-off'); say(`${nameOf(p)} added to your account.`);
    const dx = z.left + z.width / 2 - a.left - a.width / 2, dy = z.top + z.height / 2 - a.top - a.height / 2, s = z.width / a.width;
    await move(prize, [{ transform: 'none', zIndex: 6 }, { transform: `translate(${dx * .3}px,-9%) scale(.8)`, offset: .35, easing: 'ease-in' }, { transform: `translate(${dx}px,${dy}px) scale(${s})`, zIndex: 6 }], { duration: 520, easing: 'ease-out' }); if (r !== run) return;
    prize.getAnimations().forEach(x => x.cancel()); prize.replaceChildren(); slot.innerHTML = artOf(p, 36); slot.className = 'is-in is-new'; 
    if (todo(g).length) { await wait(60); if (r === run) nextPart(); return; }
    await wait(480); if (r === run) nextGift();
  }
  function nextGift() { at = gifts.findIndex(x => todo(x).length); if (at >= 0) showBox(); else if (took.length) finish(); else d.close(); }
  function skipGift() { todo(gifts[at]).forEach(p => { p.lost = true; }); nextGift(); }   // this one can't be opened anymore

  // ---- the same things as a plain list ----
  function showList() {
    run++; busy = false; now = null; d.classList.remove('is-lit'); dress(gifts.find(g => todo(g).length) || gifts[0]); fx?.air(null); paintTop(); const many = gifts.length > 1;
    body.innerHTML = `<div class="gft-list"><h2 id="gft-title">${many ? 'Your gifts' : giftHello(gifts[0])}</h2><p>Accept each one to add it to your account.</p>${gifts.map((g, i) => `<section>${many ? `<h3><img src="${giftPic(`${giftBox(g.theme)}-s`)}" alt="" width="28" height="28">${giftTitle(g)}</h3>` : ''}${giftNoteHtml(g.note)}
      <ul>${g.parts.map((p, j) => `<li><span class="gft-thumb${p.slot === 'scene' ? ' is-scene' : ''}">${artOf(p, 48)}</span><div><b>${escapeHtml(nameOf(p))}</b><p>${linkOf(g, p, `${i}:${j}`) || 'Yours to spend or give.'}</p><p class="gft-err" role="alert" hidden></p></div>${p.done ? `<span class="gft-in">${giftTick}Added</span>` : `<button type="button" data-gft-take="${i}:${j}" class="gft-small">Accept</button>`}</li>`).join('')}</ul></section>`).join('')}</div>`;
    point(d.querySelector('[data-gft-take]') || $('.gft-x'));
  }
  async function takeRow(b, page) {
    const [i, j] = b.dataset.gftTake.split(':'), p = gifts[i].parts[j], li = b.closest('li'); if (b.getAttribute('aria-busy')) return; b.setAttribute('aria-busy', 'true'); li.querySelector('.gft-err').hidden = true;
    try { await take(p); } catch (err) { b.removeAttribute('aria-busy'); if (err.gone) { p.lost = true; b.remove(); } fail(li, err); return; }
    if (!b.isConnected) return; if (page) return leave(page, p);
    const next = [...d.querySelectorAll('[data-gft-take]')].find(x => x !== b && !x.getAttribute('aria-busy')); b.outerHTML = `<span class="gft-in">${giftTick}Added</span>`; say(`${nameOf(p)} added to your account.`); next?.focus();
    if (!gifts.some(g => todo(g).length)) { const r = run; await wait(650); if (r === run) finish(); }
  }

  // ---- everything is accepted: what you got, and where to go next ----
  function finish() {
    run++; busy = false; now = null; d.classList.remove('is-lit'); paintTop();
    const all = gifts.flatMap(g => g.parts.filter(p => p.done)), items = all.filter(p => p.type === 'item'), coins = all.reduce((n, p) => n + (p.type === 'coins' ? p.amount : 0), 0), badge = all.find(p => p.type === 'badge'), ahead = preview ? null : window.folioMonth.ahead();
    const got = [coins ? `${fmtCount(coins)} Coins` : '', badge ? `the ${nameOf(badge)}` : '', items.length ? items.length === 1 ? nameOf(items[0]) : `${items.length} new things for your Foo` : ''].filter(Boolean);
    const next = [['avatar', 'Customize my avatar', coins ? 'Spend your Coins and dress up your Foo.' : 'Dress up your Foo.'], isPro() ? ['hedge-funds', 'Explore hedge fund trades', 'See what big funds bought and sold.'] : ['ci-congress', 'Explore Congress trades', 'See what members of Congress bought and sold.'], ['search', 'Find people to follow', 'See what other members buy and sell.']];
    body.innerHTML = `<div class="gft-end">${items.length ? '<div class="gft-foo" data-gft-foo></div>' : `<div class="gft-end-art">${artOf(all.find(p => p.type === 'coins') || all[0], 190)}</div>`}
      <h2 id="gft-title">It’s all yours</h2><p>${escapeHtml(capital(got.length > 1 ? `${got.slice(0, -1).join(', ')} and ${got.at(-1)}.` : `${got[0]} ${coins || items.length > 1 ? 'are' : 'is'} on your account.`))}${ahead ? `<span class="block">The next gift opens ${ahead.day}.</span>` : ''}</p>
      ${coins ? '<section class="gft-picks" data-gft-picks aria-label="Things you can get now"><h3>&nbsp;</h3><ul><li></li><li></li><li></li></ul></section>' : ''}
      <div class="gft-next">${next.map(([page, title, text], i) => `<button type="button" data-gft-go="${page}" class="${i ? '' : 'is-main'}"><b>${title}</b><span>${text}</span></button>`).join('')}</div>
      <button type="button" data-gft="later" class="gft-quiet">Maybe later</button></div>`;
    say(`Everything is on your account. ${got.join(', ')}.`); point($('.is-main'));
    if (!plain && !calm) { const L = GIFT_LOOKS[theme]; fx.burst(0, innerHeight * .8, { n: 70, colors: L.colors, aim: .45, wide: .4, power: 1.15 }); fx.burst(innerWidth, innerHeight * .8, { n: 70, colors: L.colors, aim: -.45, wide: .4, power: 1.15 }); }
    if (items.length) showFoo($('[data-gft-foo]'), items);
    if (coins) showPicks($('[data-gft-picks]'), coins);
  }
  // Three things for sale that the member can pay for right now: something special, something in the middle and something small.
  let picks = null;
  async function showPicks(host, coins) {
    const r = run;
    try {
      const [cat, me] = await Promise.all([F.catalog(), preview ? { coins, owned: [] } : supabaseClient.rpc('my_avatar').then(x => { if (x.error || !x.data) throw x.error || new Error('no avatar'); return x.data; })]);
      if (r !== run || !host.isConnected) return;
      const owned = new Set(me.owned), can = cat.LIST.filter(i => i.unlock.type === 'coins' && i.unlock.need <= me.coins && !owned.has(`${i.slot}:${i.id}`)).sort((a, b) => b.unlock.need - a.unlock.need);
      const some = [];
      [0, 1, 2].forEach(k => {
        const third = can.slice(Math.floor(can.length * k / 3), Math.ceil(can.length * (k + 1) / 3)).filter(i => !some.includes(i)), other = third.filter(i => !some.some(x => x.slot === i.slot)), from = other.length ? other : third;
        if (from.length) some.push(from[Math.floor(Math.random() * from.length)]);
      });
      if (!some.length) return host.remove();
      picks = { coins: me.coins, sure: '', busy: '', items: some.map(i => ({ key: `${i.slot}:${i.id}`, slot: i.slot, item: i.id, name: i.name, need: i.unlock.need, pic: F.itemStyle(i.slot, i.id), state: '' })) };
      host.innerHTML = `<h3></h3><ul>${picks.items.map((i, n) => `<li><span class="gft-pic" style="${i.pic}"></span><b>${escapeHtml(i.name)}</b><small>${coinIcon('w-3.5 h-3.5')}${fmtCount(i.need)}</small><button type="button" data-gft-pick="${n}"></button></li>`).join('')}</ul><p class="gft-err" role="alert" hidden></p>`;
      paintPicks(host);
    } catch (err) { console.warn('Picks not shown:', err?.message || err); host.remove(); }
  }
  function paintPicks(host = $('[data-gft-picks]')) {
    host.querySelector('h3').innerHTML = `You have ${fmtCount(picks.coins)} Coins${picks.items.some(i => i.state) ? '' : ` <span>· enough for ${picks.items.length > 1 ? 'any of these' : 'this'}</span>`}`;
    host.querySelectorAll('[data-gft-pick]').forEach((b, n) => {
      const i = picks.items[n], short = i.need - picks.coins, off = picks.busy || (!i.state && short > 0) || i.state === 'worn';
      b.textContent = picks.busy === i.key ? 'One moment…' : i.state === 'worn' ? 'Wearing it' : i.state === 'mine' ? 'Wear it' : short > 0 ? `${fmtCount(short)} more` : picks.sure === i.key ? `Spend ${fmtCount(i.need)}?` : 'Get it';
      b.setAttribute('aria-label', `${i.name}: ${b.textContent}`); b.disabled = Boolean(off); b.className = i.state === 'mine' ? 'is-mine' : picks.sure === i.key ? 'is-sure' : '';
    });
  }
  // The first tap asks, the second one spends. Once it's theirs, the same button puts it on.
  async function pick(b) {
    const i = picks.items[Number(b.dataset.gftPick)], host = b.closest('[data-gft-picks]'), err = host.querySelector('.gft-err'); if (picks.busy) return;
    err.hidden = true;
    if (!i.state && picks.sure !== i.key) { picks.sure = i.key; return paintPicks(host); }
    picks.busy = i.key; paintPicks(host);
    try {
      if (i.state) { if (!preview) await F.wear([i]); i.state = 'worn'; say(`Your Foo is wearing ${i.name}.`); }
      else {
        const { data, error } = preview ? { data: { coins: picks.coins - i.need } } : await supabaseClient.rpc('buy_avatar_item', { p_slot: i.slot, p_item: i.item }).then(x => x, (e) => ({ error: e }));
        if (error) throw new Error(error.code === 'P0001' && error.hint ? error.hint : 'That didn’t go through. Check your Coins on your Profile before you try again.');
        picks.coins = data?.coins ?? picks.coins - i.need; i.state = 'mine'; say(`${i.name} is yours.`);
      }
    } catch (e) { err.textContent = e.message; err.hidden = false; }
    picks.busy = picks.sure = ''; if (host.isConnected) { paintPicks(host); if (keys) b.focus({ preventScroll: true }); }
  }
  // The member's own Foo with the new things on, moving where the device can take it.
  async function showFoo(host, items) {
    const look = F.dressed(items), r = run;
    try {
      const E = await F.load(), blob = await E.snapshot(look, { size: 440, width: 800, view: 'full', solid: true }); if (r !== run || !host.isConnected) return;
      const img = new Image(); img.alt = 'Your Foo with everything on'; img.src = URL.createObjectURL(blob); img.onload = () => URL.revokeObjectURL(img.src); host.append(img);
      if (!preview) host.insertAdjacentHTML('beforeend', '<button type="button" data-gft="wear" class="gft-wear">Wear it now</button>');
      if (F.canMove() && !plain) live = new E.Banner(host, look, { onReady: () => host.classList.add('is-live'), onStop: () => { host.classList.remove('is-live'); live?.destroy(); live = null; } });
      live?.play(true);
    } catch (err) { console.warn('Foo not drawn:', err?.message || err); if (host.isConnected && !host.firstChild) host.remove(); }
  }
  async function wearIt(b) {
    if (b.disabled) return; b.disabled = true;
    try { await F.wear(gifts.flatMap(g => g.parts).filter(p => p.done && p.type === 'item')); b.innerHTML = `${giftTick}Foo is wearing it`; b.classList.add('is-on'); say('Your Foo is wearing it.'); }
    catch (err) { b.disabled = false; b.textContent = 'Try again'; say(err.message); }
  }

  // ---- buttons, keys, closing ----
  // With a mouse or a finger nothing gets a focus ring, but Enter still presses the main button. Once Tab is used, focus moves along with each step.
  let keys = false, main = null;
  function point(b) { main = b; (keys ? b : d).focus({ preventScroll: true }); }
  d.addEventListener('pointerdown', () => { keys = false; }, true);
  d.addEventListener('keydown', (e) => { if (e.key === 'Tab') keys = true; else if ((e.key === 'Enter' || e.key === ' ') && e.target === d) { e.preventDefault(); if (!e.repeat) main?.click(); } });
  d.addEventListener('click', (e) => {
    const b = e.target.closest('button, a'); if (!b) return; const act = b.dataset.gft;
    if (b.dataset.gftLink) { e.preventDefault(); const page = b.dataset.gftLink, row = b.dataset.gftAt && d.querySelector(`[data-gft-take="${b.dataset.gftAt}"]`); if (row) takeRow(row, page); else if (b.dataset.gftAt) leave(page); else takeNow(page); }
    else if (b.dataset.gftPick) pick(b); else if (b.dataset.gftTake) takeRow(b); else if (b.dataset.gftGo) leave(b.dataset.gftGo);
    else if (act === 'open') openBox(); else if (act === 'take') takeNow(); else if (act === 'skip') skipGift(); else if (act === 'wear') wearIt(b); else if (act === 'later') d.close();
    else if (act === 'mode') { plain = !plain; try { localStorage.setItem(GIFT_PLAIN, plain ? 'off' : 'on'); } catch { /* storage is off */ } if (plain) showList(); else { theme = ''; at = gifts.findIndex(g => todo(g).length); showBox(); } }
  });
  d.addEventListener('close', () => { run++; fx?.stop(); live?.destroy(); d.remove(); document.documentElement.classList.remove('has-gift'); closed(took.length > 0); });

  document.body.append(d); document.documentElement.classList.add('has-gift'); fx = giftFx(...d.querySelectorAll('.gft-fx')); d.showModal();
  at = Math.max(0, gifts.findIndex(g => todo(g).length)); if (plain) showList(); else showBox();
  // Have the rest ready before it's needed.
  const later = window.requestIdleCallback || ((f) => setTimeout(f, 300));
  later(() => { if (gifts.some(g => g.parts.some(p => p.type === 'coins'))) F.catalog().catch(() => {}); gifts.forEach(g => { ['-open', '-front', '-lid'].forEach(x => { new Image().src = giftPic(giftBox(g.theme) + x); }); g.parts.forEach(p => { if (p.type !== 'badge') new Image().src = picOf(p); }); }); if (gifts.some(g => g.parts.some(p => p.type === 'item'))) F.load().catch(() => {}); });
  if (gifts.some(g => g.parts.some(p => p.type === 'item'))) import(new URL('avatar/src/stories.js?v=18', document.baseURI).href).then(m => { stories = m.STORIES; if (plain && !took.length) showList(); }).catch(() => {});
}
