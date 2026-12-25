// Things worn around the neck. World heights: y .935 is where the head meets the body.
import { THREE, mat, printed, decalMat, mesh, group, at, squ, ball, disc, lathe, surf, sheet, leaf, flush, orient, many, puffy, rbox, torus, tube, taper, rope, extrude, starShape, canvasTex, textTex, lerp, smooth, shade } from './core.js';
import { both, BODY_Y, wear } from './body.js';
import { girth, around, bend, pattern, icon } from './tailor.js';
import { pulse } from './live.js';
import { bow } from './tops.js';
const V3 = THREE.Vector3, PI = Math.PI;

// A point just outside the clothes: `a` around the body (0 = front), y = height, off = how far out
const skin = (a, y, off = .055) => { const [x, , z] = girth(y - BODY_Y, a, off + wear.bulk); return [x, y, z]; };
// Worn over a blanket: higher and further out, except at the front, where the blanket is open.
const rides = (a) => (wear.back === 'blanket' ? smooth(.1, .75, Math.abs(Math.atan2(Math.sin(a), Math.cos(a)))) : 0);
const chest = (x, y, off) => skin(around(x, y - BODY_Y), y, off);
// Lies high at the back and dips to `lo` at the front
const dip = (hi, lo, off, sharp = 2.4, over = 0) => (a) => { const k = over * rides(a), [x, y, z] = skin(a, lerp(hi, lo, ((1 + Math.cos(a)) / 2) ** sharp), off + .1 * k); return [x, y + .085 * k, z]; };
const necklace = (lo, off = .055, hi = .935, sharp = 2.4, over = 0) => new THREE.CatmullRomCurve3(Array.from({ length: 56 }, (_, i) => new V3(...dip(hi, lo, off, sharp, over)(i / 56 * 2 * PI))), true);
const outOf = (p) => new V3(p.x, .02, p.z * 1.25).normalize();
// A soft ring around the neck. h, r = its height and thickness; lump = how uneven it lies
const coil = (y, h, r, off, m, { tilt = 0, turn = 0, sag = .02, lump = .06, U = 110, V = 20, sq = 1 } = {}) => mesh(surf((a, v) => {
  const q = v * 2 * PI, k = 1 + lump * (Math.sin(a * 5 + turn) + .7 * Math.sin(a * 9 - turn * 2)), [x, , z] = skin(a, .9, off), c = r * k * bend(Math.cos(q), sq);
  return [x + Math.sin(a) * c, y + tilt * Math.sin(a + turn) - sag * Math.max(0, Math.cos(a)) + h * k * bend(Math.sin(q), sq), z + Math.cos(a) * c];
}, U, V, true), m);
// A flat strip that hangs down the chest between two points, following the body
const strip = (from, to, w0, w1, off, m, { T = .007, fold = 0, sway = 0, size = null, U = 120, V = 14 } = {}) => { const L = Math.hypot(to[0] - from[0], to[1] - from[1]), px = -(to[1] - from[1]) / L, py = (to[0] - from[0]) / L, f = (u, w) => { const t = 1 - w, k = (u - .5) * lerp(w0, w1, t); return new V3(...chest(lerp(from[0], to[0], t) - px * k + sway * Math.sin(t * PI), lerp(from[1], to[1], t) - py * k, off + fold * Math.sin(u * PI * 3) * t)); }; return Object.assign(mesh(sheet(f, T, U, V, size || [w1, L]), m), { spot: f }); };

// Cut stones, facing +z. Every facet is flat.
const facets = (F) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(F.flat(2), 3)); g.computeVertexNormals(); return g; };
export function stone(w, h, d, cut = 'round') {
  const n = 8, O = cut === 'step' ? [[-1, .62], [-.62, 1], [.62, 1], [1, .62], [1, -.62], [.62, -1], [-.62, -1], [-1, -.62]] : cut === 'drop' ? Array.from({ length: n }, (_, i) => { const a = i / n * 2 * PI; return [Math.sin(a) * (1 - .35 * Math.max(0, Math.cos(a))), Math.cos(a) * (Math.cos(a) > 0 ? 1.3 : .9)]; }) : Array.from({ length: n }, (_, i) => { const a = i / n * 2 * PI + PI / n; return [Math.sin(a), Math.cos(a)]; });
  const R = (k, z, i, half = 0) => { const p = O[i % n], q = O[(i + 1) % n], x = half ? (p[0] + q[0]) / 2 : p[0], y = half ? (p[1] + q[1]) / 2 : p[1]; return [x * w * k, y * h * k, z * d]; }, F = [];
  for (let i = 0; i < n; i++) {
    const j = i + 1, step = cut === 'step'; F.push([[0, 0, .62 * d], R(.56, .62, j), R(.56, .62, i)]);
    if (step) for (const [a, za, b, zb] of [[.56, .62, .8, .42], [.8, .42, 1, 0]]) F.push([R(a, za, i), R(a, za, j), R(b, zb, j)], [R(a, za, i), R(b, zb, j), R(b, zb, i)]);
    else F.push([R(.56, .62, i), R(.56, .62, j), R(.92, .34, i, 1)], [R(.56, .62, j), R(1, 0, j), R(.92, .34, i, 1)], [R(.56, .62, i), R(.92, .34, i, 1), R(1, 0, i)], [R(1, 0, i), R(.92, .34, i, 1), R(1, 0, j)]);
    F.push([R(1, 0, i), R(1, 0, j), [0, 0, -.7 * d]]);
  }
  return Object.assign(facets(F), { rim: O.map(([x, y]) => [x * w, y * h, 0]) });
}
let sparks = 0;
export const glint = (r = .026) => pulse(Object.assign(mesh(extrude(starShape(r, .22, 4), .002, .001), mat('#ffffff', 'glow')), { castShadow: false }), { a: .6, s: 2.1, ph: ++sparks * 1.7 });
// A stone in a metal setting with claws and a loop to hang from
const pendant = (geo, color, metal, h) => group(mesh(geo, mat(color, 'jewel')), mesh(tube(geo.rim.map(q => new V3(...q).multiplyScalar(1.05).toArray()), h ? .0062 : .004, 60, 8, true), metal), h && geo.rim.filter((_, i) => i % 2 === 0).map(q => mesh(squ(.009, .009, .012, 2, 12, 10), metal, [q[0] * .97, q[1] * .97, .006])), h && mesh(torus(.014, .0052, undefined, 8, 20), metal, [0, h + .018, 0], [0, PI / 2 - .5, 0]));

const fringe = (f, n, len, m, r = .0085) => Array.from({ length: n }, (_, i) => { const u = (i + .5) / n, p = f(.04 + u * .92, .02), q = p.clone().add(new V3((u - .5) * .012, -len, .006)); return mesh(taper([p.clone().add(new V3(0, .012, 0)).toArray(), p.clone().lerp(q, .5).add(new V3(.003 * Math.sin(i * 2), 0, .003)).toArray(), q.toArray()], t => r * (1 - .3 * t), 6, 8), m); });

export const NECK = {
  scarf: (p) => {
    const bars = (key, n, w, h, down) => printed(pattern(`${key}${p.a}${p.b}`, (g, W, H) => { g.fillStyle = p.a; g.fillRect(0, 0, W, H); g.fillStyle = p.b; for (let i = 0; i < n; i++) down ? g.fillRect(0, (i + .5) * H / n, W, H / n / 2) : g.fillRect(i * W / n, 0, W / n / 2, H); }, w, h, 300), 'knit');
    const m = p.b ? bars('sr', 17, 2, .2) : mat(p.a, 'knit'), e = p.b ? bars('se', 4, .15, .4, true) : m, f = mat(p.b || p.a, 'soft'), E1 = strip([-.1, .87], [-.135, .5], .125, .15, .072, e, { T: .015, fold: .004, sway: -.012 }), E2 = strip([-.05, .87], [.035, .6], .115, .14, .06, e, { T: .015, fold: .004 });
    return group(coil(.915, .068, .062, .075, m, { tilt: .008, turn: .6 }), coil(.842, .056, .052, .068, m, { tilt: .02, turn: 2.2, sag: .012 }), E2, fringe(E2.spot, 6, .045, f), E1, fringe(E1.spot, 6, .05, f), mesh(squ(.088, .07, .046, 2.6, 30, 22), mat(p.a, 'knit'), [-.085, .845, .33], [-.12, -.3, .3]));
  },
  bowtie: (p) => { const m = mat(p.a, p.f || 'gloss'); return group(coil(.922, .015, .008, .042, m, { lump: 0, sag: .012, U: 70, V: 10, sq: .7 }), at(bow(m), skin(0, .89, .078), [-.16, 0, 0], 1.18)); },
  chain: (p) => {
    const m = mat('#fff', p.f), fine = p.r < .02, C = necklace(fine ? .755 : .765, fine ? .048 : .058), L = C.getLength(), g = group();
    if (fine) { const N = 420, turns = Math.round(L / .03); for (const k of [0, 1]) g.add(mesh(tube(Array.from({ length: N }, (_, i) => { const t = i / N, q = C.getPointAt(t), o = outOf(q), b = new V3().crossVectors(C.getTangentAt(t), o).normalize(), a = t * turns * 2 * PI + k * PI; return q.addScaledVector(o, .0058 * Math.cos(a)).addScaledVector(b, .0058 * Math.sin(a)).toArray(); }), .0058, N * 2, 6, true), m)); return g; }
    const n = Math.round(L / (p.r * 1.42)), link = torus(p.r * .86, p.r * .36, undefined, 10, 22);   // curb links, each lying a little under the next
    for (let i = 0; i < n; i++) { const t = i / n, q = C.getPointAt(t), o = outOf(q), T = C.getTangentAt(t), b = new V3().crossVectors(o, T).normalize(), l = mesh(link, m, null, [0, .52, 0], [.82, 1.18, 1]); g.add(orient(group(l), q, T.multiplyScalar(Math.cos(.42)).addScaledVector(b, Math.sin(.42)), o)); }
    if (p.i) g.add(at(group(mesh(torus(.024, .008, undefined, 8, 22), m, [0, .098, 0], [0, 1.1, 0]), mesh(lathe([[0, -.012], [.088, -.012, .006], [.09, .012, .006], [.074, .012, .003], [.072, .004], [0, .004]], 48), m, null, [PI / 2, 0, 0]), mesh(disc(.0735, .006, .001), mat('#0f9d6c', 'gloss'), [0, 0, .0045], [PI / 2, 0, 0]), [[-.028, .036], [0, .056], [.028, .078]].map(([x, h]) => mesh(rbox(.018, h, .014, .006), m, [x, h / 2 - .036, .009]))), [...skin(0, .665, .062)], [-.05, 0, 0]));
    return g;
  },
  gem: (p) => {
    const silver = p.f === 'silver', m = mat('#fff', p.f || 'gold'), ice = p.a === '#e4f6ff', C = necklace(.775, .05), geo = ice ? stone(.072, .072, .062) : silver ? stone(.062, .062, .056, 'drop') : stone(.056, .074, .05, 'step'), h = ice ? .068 : silver ? .078 : .07, at0 = skin(0, .775 - h - .026, .056), N = 300, L = C.getLength(), tw = Math.round(L / .026);
    return group([0, 1].map(k => mesh(tube(Array.from({ length: N }, (_, i) => { const t = i / N, q = C.getPointAt(t), o = outOf(q), b = new V3().crossVectors(C.getTangentAt(t), o).normalize(), a = t * tw * 2 * PI + k * PI; return q.addScaledVector(o, .0042 * Math.cos(a)).addScaledVector(b, .0042 * Math.sin(a)).toArray(); }), .0044, N * 2, 5, true), m)), at(pendant(geo, p.a, m, h), at0, [-.06, 0, 0]),
      ice && both(s => [1, 2, 3, 4].map(i => { const a = s * (.13 + i * .125), q = new V3(...dip(.935, .775, .056)(a)); return flush(at(pendant(stone(.0165 - i * .0012, .0165 - i * .0012, .016), p.a, m, 0), null, null, 1), q, outOf(q)); })), at(glint(ice ? .032 : .025), [at0[0] + .05, at0[1] + h * .72, at0[2] + .04]));
  },
  pearls: (p) => { const C = necklace(.79, .058, .93), L = C.getLength(), m = mat(p.a, 'pearl'), g = group(), r = (t) => lerp(.022, .038, ((1 + Math.cos(t * 2 * PI)) / 2) ** 1.6); let t = 0; const out = []; while (t < 1 - .5 * r(0) / L) { out.push(t); t += (r(t) + r(Math.min(1, t + .03))) * .985 / L; } out.forEach(k => g.add(mesh(ball(r(k), 18, 14), m, C.getPointAt(k / t).toArray()))); return g; },
  medal: (p) => {
    const m = mat('#fff', p.f), band = printed(pattern(`med${p.a}`, (g, W, H) => { g.fillStyle = p.a; g.fillRect(0, 0, W, H); g.fillStyle = '#ffffff'; g.fillRect(W * .13, 0, W * .1, H); g.fillRect(W * .77, 0, W * .1, H); }, .07, .3, 700), 'soft'), [x, y, z] = skin(0, .625, .066);
    return group(both(s => strip([s * .2, .955], [s * .016, .735], .066, .056, .055 + (s > 0 ? .008 : 0), band, { T: .006 })), mesh(rbox(.07, .024, .022, .006), m, skin(0, .738, .07)), mesh(torus(.017, .0052, undefined, 8, 20), m, [x, .717, z + .002]),
      at(group(mesh(lathe([[0, -.014], [.092, -.014, .007], [.096, .012, .007], [.081, .013, .004], [.078, .005], [0, .005]], 56), m, null, [PI / 2, 0, 0]), mesh(extrude(starShape(.05), .012, .006), m, [0, 0, .006]), Array.from({ length: 16 }, (_, i) => { const a = (i + .5) / 16 * 2 * PI; return orient(mesh(leaf(.0075, .024, { fold: .3, thick: .004, U: 10, V: 8 }), m), [Math.sin(a) * .064, Math.cos(a) * .064, .005], [Math.cos(a) * Math.sign(Math.sin(a)) * .9 + Math.sin(a) * .3, -Math.sin(a) * Math.sign(Math.sin(a)) * .9 + Math.cos(a) * .3, .1], [0, 0, 1]); })), [x, y, z], [-.05, 0, 0]));
  },
  // First prize from a county fair, pinned over the heart: two tails, two pleated rings and a button with a 1 on it
  rosette: (p) => {
    const X = .105, Y = .772, lift = .064 + (wear.back === 'blanket' ? .1 : /pack$|shell/.test(wear.back) ? .045 : 0), satin = (c) => { const m = mat(c, 'satin').clone(); m.side = THREE.DoubleSide; return m; }, gold = mat('gold', 'gold');
    const ring = (r0, r1, n, z, amp, m) => mesh(surf((a, v) => { const k = v ** .7, r = lerp(r0, r1, v) * (1 + .018 * k * Math.cos(a * n)); return [Math.sin(a) * r, Math.cos(a) * r, z + amp * k * bend(Math.cos(a * n), .7) - .02 * v * v]; }, n * 14, 10), m);
    const tail = (turn, L) => mesh(sheet((u, w) => { const x = (u - .5) * lerp(.056, .07, w), y = -w * (L - .032 * (1 - Math.abs(2 * u - 1))), c = Math.cos(turn), s = Math.sin(turn); return new V3(...chest(X + x * c - y * s, Y + x * s + y * c, lift - .012 + .007 * Math.sin(w * 5 + turn * 6))); }, .004, 60, 30), mat(p.a, 'satin'));
    const pin = group(ring(.05, .128, 22, .012, .0115, satin(p.a)), ring(.04, .096, 17, .025, .009, satin(p.b)), mesh(lathe([[0, 0], [.052, 0, .004], [.055, .03, .008], [.046, .034, .004], [.043, .029], [0, .031]], 48), gold, null, [PI / 2, 0, 0]), mesh(disc(.0435, .006, .002, 40), mat('#fffaf0', 'gloss'), [0, 0, .031], [PI / 2, 0, 0]),
      Object.assign(mesh(new THREE.PlaneGeometry(.08, .08), decalMat(textTex('1', { color: shade(p.a, .8), size: 210, w: 256, h: 256 })), [-.001, -.002, .0352]), { castShadow: false }));
    const q = new V3(...chest(X, Y, lift)); return group(tail(.3, .255), tail(-.26, .235), flush(pin, q, outOf(q)));
  },
  silk: (p) => {
    const print = (key, w, h) => printed(pattern(`${key}${p.a}${p.b}${p.c}`, (g, W, H, px) => { const s = .052 * px, nx = Math.round(W / s), ny = Math.max(1, Math.round(H / s)), X = W / nx, Y = H / ny; g.fillStyle = p.a; g.fillRect(0, 0, W, H); for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const x = i * X, y = j * Y; g.fillStyle = (i + j) % 2 ? p.b : p.c; g.beginPath(); g.moveTo(x + X * .1, y + Y / 2); g.lineTo(x + X / 2, y + Y * .1); g.lineTo(x + X * .9, y + Y / 2); g.lineTo(x + X / 2, y + Y * .9); g.fill(); g.fillStyle = p.a; g.beginPath(); g.arc(x + X / 2, y + Y / 2, X * .11, 0, 7); g.fill(); } }, w, h, 500), 'soft', { clearcoat: .5, clearcoatRoughness: .4, roughness: .55 });
    const m = print('sk', 1.9, .26), e = print('sl', .13, .36), trim = mat(p.b, 'soft'), E1 = strip([.05, .85], [-.03, .5], .05, .16, .062, e, { T: .005, fold: .013, sway: -.01 }), E2 = strip([.085, .85], [.165, .6], .05, .13, .056, e, { T: .005, fold: .012, sway: .01 }), hem = (E) => mesh(tube(Array.from({ length: 24 }, (_, i) => E.spot(i / 23, .0).toArray()), .0055, 46, 7), trim);
    return group(coil(.912, .05, .042, .062, m, { tilt: .012, turn: 1.4, lump: .09, sag: .03 }), E2, hem(E2), E1, hem(E1), mesh(squ(.052, .05, .04, 2.2, 28, 20), print('sn', .2, .16), skin(.24, .862, .088), [-.1, .2, .3]));
  },
  bandana: (p) => {
    const paisley = (g, W, H, px) => {
      g.fillStyle = p.a; g.fillRect(0, 0, W, H); g.strokeStyle = g.fillStyle = p.b; g.lineCap = 'round'; const s = .105 * px;
      const drop = (x, y, k, r) => { g.save(); g.translate(x, y); g.rotate(r); g.scale(k, k); g.lineWidth = .055; g.beginPath(); g.moveTo(.04, -.5); g.bezierCurveTo(.5, -.42, .42, .36, 0, .38); g.bezierCurveTo(-.4, .38, -.34, -.12, -.02, -.12); g.bezierCurveTo(.12, -.14, .16, -.34, .04, -.5); g.stroke(); g.beginPath(); g.arc(.02, .13, .085, 0, 7); g.fill(); for (let i = 0; i < 5; i++) { const a = i / 5 * 2 * PI; g.beginPath(); g.arc(.02 + Math.cos(a) * .17, .13 + Math.sin(a) * .17, .028, 0, 7); g.fill(); } g.restore(); };
      for (let j = -1; j * s * .8 < H + s; j++) for (let i = -1; i * s < W + s; i++) { const x = (i + (j % 2 ? .5 : 0)) * s, y = j * s * .8; drop(x, y, s * .6, (i + j) % 2 ? .5 : 3.5); for (const [dx, dy] of [[.36, -.3], [.42, .3], [.5, 0]]) { g.beginPath(); g.arc(x + dx * s, y + dy * s, s * .034, 0, 7); g.fill(); } }
    };
    const m = printed(pattern(`ba${p.a}`, paisley, .84, .4, 700), 'soft'), roll = printed(pattern(`bb${p.a}`, paisley, 1.9, .2, 500), 'soft'), F = (u, w) => { const a = (u * 2 - 1) * 1.42 * w ** .85, y = lerp(.615, .94, w) - .018 * Math.sin(w * PI) * Math.cos(a); return new V3(...skin(a, y, .062 + .02 * Math.sin(w * PI) + .008 * Math.sin(a * 9) * Math.sin(w * PI))); };
    const g = sheet(F, .006, 150, 26), P = g.attributes.position, T = g.attributes.uv; for (let i = 0; i < P.count; i++) T.setXY(i, P.getX(i) / .84 + .5, (P.getY(i) - .58) / .4);
    const k = skin(-1.12, .905, .1), tie = mat(p.a, 'soft');
    return group(mesh(g, m), both(s => mesh(tube(Array.from({ length: 22 }, (_, i) => F(s < 0 ? .07 : .93, lerp(.09, .97, i / 21)).add(new V3(0, 0, .0085)).toArray()), .0032, 44, 6), mat(p.b, 'soft'))), coil(.925, .036, .032, .06, roll, { lump: .05, sag: .006, turn: 1 }), mesh(squ(.042, .04, .036, 2.2, 22, 16), tie, k), [[-.05, -.07, .3], [.012, -.085, -.25]].map(([x, y, r]) => orient(mesh(leaf(.034, .1, { fold: .35, tip: .7, sharp: .5, thick: .008 }), tie), k, [x, y, .03], [k[0], .1, k[2]])));
  },
  lanyard: (p) => {
    const steel = mat('#fff', 'silver'), press = p.t === 'PRESS', card = canvasTex(`card${p.a}${p.t}`, 420, 540, (g) => { g.fillStyle = '#ffffff'; g.fillRect(0, 0, 420, 540); g.fillStyle = p.a; g.fillRect(0, 0, 420, 150); g.fillRect(0, 516, 420, 24); g.fillStyle = '#c3ccda'; g.beginPath(); g.roundRect(104, 164, 212, 192, 34); g.fill(); g.save(); g.clip(); g.fillStyle = '#15181d'; g.beginPath(); g.roundRect(152, 312, 116, 60, 26); g.fill(); g.fillStyle = '#ffffff'; g.beginPath(); g.roundRect(134, 184, 152, 136, 62); g.fill(); g.fillStyle = '#15181d'; g.beginPath(); g.ellipse(182, 262, 11, 19, 0, 0, 7); g.ellipse(238, 262, 11, 19, 0, 0, 7); g.fill(); g.restore(); g.font = `800 ${press ? 104 : 128}px Inter, Arial`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = '#15181d'; g.fillText(p.t, 210, 436); g.fillStyle = press ? '#ffffff' : '#15181d'; g.font = '800 60px Inter, Arial'; g.fillText('FOLIO', 210, 98); });
    const belt = wear.top === 'robe' ? 1 : 0, [x, y, z] = skin(0, .565, .07); return group(both(s => strip([s * .2, .955], [s * .01, .705], .034, .03, .055 + (s > 0 ? .006 : 0), mat(p.a, 'weave'), { T: .005 })), mesh(squ(.018, .022, .012, 2.4, 14, 12), steel, skin(0, .7, .07)), mesh(torus(.0135, .0045, undefined, 8, 18), steel, [x, .676, z + .002]), at(group(mesh(rbox(.166, .212, .014, .007), mat(press ? '#ffffff' : p.a, press ? 'gloss' : 'gold')), Object.assign(mesh(new THREE.PlaneGeometry(.152, .196), new THREE.MeshPhysicalMaterial({ map: card, roughness: .35, clearcoat: 1, clearcoatRoughness: .08 }), [0, 0, .0076]), { castShadow: false }), mesh(rbox(.036, .009, .016, .004), mat('#4b5563', 'matte'), [0, .088, 0])), [x, y + .012 * belt, z + .04 * belt], [-.05 - .3 * belt, 0, .03]));   // it hangs in front of a robe's belt
  },
  lei: (p) => {
    const C = necklace(.745, .082, .925, 1.7, 1), n = wear.back === 'blanket' ? 33 : 27, petal = leaf(.034, .068, { fold: .3, tip: .75, sharp: .5, thick: .006, curl: .35, U: 10, V: 8 }), green = mat('#3f9d5d', 'soft'), sprig = leaf(.017, .062, { fold: .4, thick: .005, U: 8, V: 7 }), g = group();
    for (let i = 0; i < n; i++) { const t = i / n, q = C.getPointAt(t), o = outOf(q), T = C.getTangentAt(t), c = [p.a, '#ffffff', p.b][i % 3], fl = group(Array.from({ length: 5 }, (_, k) => at(group(at(mesh(petal, mat(c, 'soft')), [0, .008, 0], [.55, 0, 0])), null, [0, 0, k * 2 * PI / 5])), mesh(squ(.017, .017, .012, 2, 12, 10), mat(i % 3 === 2 ? '#fff3c9' : '#ffcf3f', 'soft'), [0, 0, .012])); g.add(flush(fl, q.clone().addScaledVector(o, .012 + .012 * (i % 2)), o.clone().add(new V3(0, .12 - .3 * Math.max(0, o.z), 0)), [Math.sin(i * 2.4), 1, 0])); for (const s of [-1, 1]) g.add(orient(mesh(sprig, green), q, T.clone().multiplyScalar(s * .5).add(new V3(0, s * (i % 2 ? .9 : -.9), 0)), o)); }
    return g;
  },
  // Blooms by the handful, orange and gold
  marigolds: () => {
    const C = necklace(.715, .092, .925, 1.7, 1), n = wear.back === 'blanket' ? 32 : 26, S = [[], []], G = [], sprig = leaf(.02, .064, { fold: .4, thick: .005, U: 8, V: 7 }), low = (y, k, i) => S[i % 2].push([new V3(...skin(0, y, .088)), k, new V3(0, .06, 1), i]);
    for (let i = 0; i < n; i++) { const t = i / n, q = C.getPointAt(t), o = outOf(q), T = C.getTangentAt(t); S[i % 2].push([q.clone().addScaledVector(o, .004 * (i % 3)), 1 + .07 * Math.sin(i * 2.7), o.clone().add(new V3(0, .1 - .2 * Math.max(0, o.z), 0)).normalize(), i]); if (i % 3 === 0) for (const s of [-1, 1]) G.push([q, T.clone().multiplyScalar(s * .3).add(new V3(0, -s, 0)), 1, o]); }
    low(.632, .95, 1); low(.562, .82, 0); const [x, y, z] = skin(0, .513, .088), red = mat('#d9343f', 'gloss');
    return group([[.053, .017, .004, 11], [.045, .017, .016, 10], [.034, .016, .028, 9], [.02, .013, .038, 7]].map(([r, t, d, k], j) => { const ruffle = puffy((a) => 1 + .1 * Math.cos(a * k), r, t, 66, 10); return S.map((list, c) => mesh(many(ruffle, list.map(([q, s, o, i]) => [q.clone().addScaledVector(o, d * s), [Math.sin(i * 2.4 + j), Math.cos(i * 2.4 + j), 0], s, o])), mat(shade(c ? '#ffbe1c' : '#ff8a1e', 1 - .045 * (3 - j)), 'soft'))); }), mesh(many(sprig, G), mat('#4a9d4f', 'soft')),
      mesh(ball(.016, 14, 12), red, [x, y, z + .004]), mesh(lathe([[0, -.075], [.021, -.075, .004], [.012, -.012, .006], [0, -.008]], 22), red, [x, y, z + .004]));
  },
  ruff: (p) => {
    const n = 19, layer = (s, y, R) => { const f = (a, v) => { const k = v ** .8, r = lerp(.24, R, k), w = s * .046 * k * bend(Math.sin(a * n), .62), b = 1 + .012 * k * Math.cos(a * n * 2); return [Math.sin(a) * r * b * 1.08, y + w - .02 * k, Math.cos(a) * r * b * .98]; }; return [mesh(surf(f, n * 20, 8), fabric), mesh(tube(Array.from({ length: n * 20 }, (_, i) => f(i / (n * 20) * 2 * PI - PI, 1)), .0046, n * 40, 6, true), mat(p.a, 'soft'))]; };
    const fabric = mat(p.a, 'soft').clone(); fabric.side = THREE.DoubleSide; return group([1, -1].map(s => layer(s, .905, .49)));
  },
  bell: (p) => {
    const gold = mat('gold', 'gold'), dark = mat('#20242b', 'matte'), R = .066, [x, y, z] = skin(0, .805, .088), on = (e, a) => [Math.sin(a) * Math.cos(e) * R * 1.004, Math.sin(e) * R * 1.004, Math.cos(a) * Math.cos(e) * R * 1.004], slot = Array.from({ length: 15 }, (_, i) => on(-.42 + .1 * Math.cos(i / 14 * PI * 2), lerp(-.95, .95, i / 14))), b = skin(-.82, .912, .07);
    return group(coil(.915, .03, .012, .058, mat(p.a, 'leather'), { lump: 0, sag: .02, sq: .6 }), [-.021, .021].map(d => mesh(tube(Array.from({ length: 60 }, (_, i) => { const a = i / 60 * 2 * PI, [X, , Z] = skin(a, .9, .0705); return [X, .915 - .02 * Math.max(0, Math.cos(a)) + d, Z]; }), .0028, 120, 5, true), mat(shade(p.a, 1.35), 'soft'))), flush(group(mesh(torus(.034, .0072, undefined, 8, 4), gold, null, [0, 0, PI / 4])), b, outOf(new V3(...b))),
      mesh(torus(.015, .006, undefined, 8, 20), gold, [x, y + R + .012, z - .008], [0, PI / 2, 0]), at(group(mesh(ball(R, 32, 24), gold), mesh(torus(R, .0052, undefined, 8, 40), gold, null, [PI / 2, 0, 0]), mesh(tube(slot, .0062, 40, 8), dark), [-.95, .95].map(a => mesh(ball(.0125, 12, 10), dark, on(-.32, a).map(v => v * .93)))), [x, y, z]));
  },
  cans: (p) => {
    const m = mat(p.a, 'vinyl'), soft = mat(shade(p.a, 1.6), 'soft'), acc = mat(p.b, 'gloss'), A = .66, arc = Array.from({ length: 30 }, (_, i) => { const a = lerp(A + .22, 2 * PI - A - .22, i / 29), k = rides(a), [x, , z] = skin(a, .9, .088 + .085 * k); return [x, .925 + .075 * k + .02 * Math.sin(i / 29 * PI), z]; });
    return group(mesh(tube(arc, .03, 80, 14), m), mesh(tube(arc.slice(6, 24).map(([x, y, z]) => [x * .955, y - .004, z * .955]), .028, 60, 12), soft), both(s => {
      const c = new V3(...skin(s * A, .8, .09 + .07 * rides(A))), o = new V3(Math.sin(s * A) * 1.0, .3, Math.cos(A)).normalize(), cup = group(mesh(torus(.062, .029, undefined, 14, 34), soft, [0, 0, -.022]), mesh(lathe([[0, -.02], [.082, -.02, .012], [.088, .012, .014], [.066, .036, .01], [0, .038]], 44), m, null, [PI / 2, 0, 0]), mesh(torus(.062, .006, undefined, 8, 44), acc, [0, 0, .036]), Object.assign(mesh(new THREE.PlaneGeometry(.075, .075), new THREE.MeshBasicMaterial({ map: icon('bars', p.b, p.b), transparent: true, depthWrite: false }), [0, 0, .0395]), { castShadow: false }));
      const e = s > 0 ? arc[0] : arc[29]; return group(flush(cup, c, o), rope([e, [lerp(e[0], c.x, .45) + s * .012, lerp(e[1], c.y, .4) + .012, lerp(e[2], c.z, .5)], c.clone().addScaledVector(o, .004).add(new V3(s * .05, .055, -.01)).toArray()], .015, m, 16));
    }));
  }
};
