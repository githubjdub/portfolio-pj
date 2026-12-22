// Cutting and sewing: garments that hang off the body, with real edges, collars, cuffs, pockets and folds.
// Heights are measured from the middle of the body (BODY_Y). x is sideways on the front, `a` goes around the body (0 = front).
import { THREE, mat, mesh, group, at, squ, ball, lathe, surf, sheet, flush, orient, rbox, tube, taper, rope, canvasTex, clamp, lerp, smooth, shade } from './core.js';
import { TORSO, BODY_Y, armPts, armOf } from './body.js';
const V3 = THREE.Vector3, PI = Math.PI;
export const bend = (v, k) => Math.sign(v) * Math.abs(v) ** k;
export const lum = (h) => { const c = new THREE.Color(h); return .3 * c.r + .6 * c.g + .1 * c.b; };
export const inkOn = (h) => (lum(h) > .35 ? '#1b2028' : '#ffffff');
export const deep = (h) => (lum(h) < .02 ? shade(h, 1.9) : shade(h, .8));      // a line or seam that still shows on this cloth
export const onBody = (...k) => at(group(...k), [0, BODY_Y, 0]);

// ---------------------------------------------------------------------------------------------
// The body's outline. Below its widest point cloth hangs straight down instead of curling under.
// ---------------------------------------------------------------------------------------------
const tz = (y, k = 1) => 1 - .2 * (y / TORSO.b) * k, hang = (y) => (y > -.1 ? y : -.1 + (y + .1) * .35);
const half = (y) => { const Y = hang(y), q = (1 - Math.min(.9995, Math.abs(Y / TORSO.b)) ** TORSO.n) ** (1 / TORSO.n); return [TORSO.a * tz(Y) * q, TORSO.c * tz(Y, .55) * q]; };
export const girth = (y, a, out = 0) => { const [A, C] = half(y), s = Math.sin(a), c = Math.cos(a), r = ((Math.abs(s) / A) ** TORSO.n + (Math.abs(c) / C) ** TORSO.n) ** (-1 / TORSO.n) + out; return [s * r, y, c * r]; };
export const around = (x, y) => { const [A, C] = half(y), X = Math.min(.998, Math.abs(x) / A); return Math.atan2(x, C * (1 - X ** TORSO.n) ** (1 / TORSO.n)); };

// Cuts a garment. T = how far it stands off the body, th = how thick the cloth is, hem / front / back = where it ends.
// `gap(y)` leaves it open down the front by that much on each side. Returns the piece plus ways to sew things onto it.
export function cut({ T = .024, th = .016, hem = -.3, front = .2, back = .285, flare = 0, puff = 0, folds = .005, tuck = .022, shape = null, gap = null, U = 120, V = 36 } = {}) {
  const low = typeof hem === 'function' ? hem : () => hem, H = low(0), neck = (a) => lerp(front, back, smooth(.08, .75, Math.abs(a) / PI));
  const out = (y, a) => T + flare * clamp((.12 - y) / (.12 - H)) ** 1.5 + puff * smooth(H - .005, H + .07, y) * smooth(.17, H + .07, y) + folds * smooth(.12, -.2, y) * (.6 * Math.sin(a * 6 + 1 + y * 6) + .4 * Math.sin(a * 11 - y * 9 + 2)) + (shape ? shape(y, a) : 0) - tuck * smooth(H + .05, H - .012, y) ** 2;
  const on = (a, y, off = 0) => new V3(...girth(y, a, out(y, a) + off)), spot = (x, y, off = 0) => on(around(x, y), y, off);
  const facing = (a, y) => { const p = on(a, y); return on(a + .01, y).sub(p).cross(on(a, y + .01).sub(p)).normalize(); };
  const path = (pts, off = 0, n = 0) => { if (pts.length === 2 && !n) n = 14; const c = new THREE.CatmullRomCurve3(pts.map(([x, y]) => new V3(x, y, 0))); return Array.from({ length: (n || pts.length * 7) + 1 }, (_, i) => { const q = c.getPoint(i / (n || pts.length * 7)); return spot(q.x, q.y, off).toArray(); }); };
  const G = { neck, low, out, on, spot, path, facing, th, gap,
    put: (o, x, y, off = 0, spin = 0) => { const a = around(x, y); flush(o, on(a, y, off), facing(a, y)); if (spin) o.rotateZ(spin); return o; },
    putBack: (o, x, y, off = 0) => { const a = PI + around(x, y); return flush(o, on(a, y, off), facing(a, y)); },
    line: (pts, r, m, off = 0, n = 0) => rope(path(pts, off, n), r, m, Math.max(24, pts.length * 10)),
    band: (y, h, t, { inn = 0, sq = .6, V: v = 16 } = {}) => { const Y = typeof y === 'function' ? y : () => y; const g = surf((a, k) => { const q = k * 2 * PI, y0 = Y(a), yy = y0 + h * bend(Math.sin(q), sq); return girth(yy, a, out(y0, a) + inn + t * bend(Math.cos(q), sq)); }, U, v, true); return g; } };
  if (gap) {
    const w = (y) => around(gap(y), y); G.edge = w;
    G.geo = sheet((u, k) => { const y0 = lerp(H, back, k), a0 = w(y0), a = lerp(a0, 2 * PI - a0, u), s = a > PI ? a - 2 * PI : a, y = lerp(low(s), neck(s), k); return girth(y, s, out(y, s) - th / 2); }, th / 2, U * 2, V, [1.95, back - H]);
  } else {
    const R = [...Array.from({ length: V + 1 }, (_, i) => [i / V, 1, 0]), [1, .55, .85], [1, -.55, .85], ...[1, .75, .4, 0].map(t => [t, -1, 0]), [0, -.55, -.85], [0, .55, -.85]], N = R.length;
    G.geo = surf((a, v) => { const [t, k, e] = R[Math.round(v * N) % N], y0 = lerp(low(a), neck(a), t), y = y0 + e * th / 2; return girth(y, a, out(y0, a) - th / 2 + k * th / 2); }, U, N, true);
    const T2 = G.geo.attributes.uv; for (let j = 0, i = 0; j <= N; j++) for (let k = 0; k <= U; k++, i++) T2.setXY(i, k / U, R[j % N][0]);
    G.geo.userData.cloth = [1.95, back - H];
  }
  // What you see looking down into the neck
  G.lining = (color) => mesh(surf((a, v) => { const y = neck(a), [x, , z] = girth(y, a, out(y, a) - th); return [x * (1 - v), y - .012 - .1 * Math.sin(v * PI / 2), z * (1 - v)]; }, 40, 6), mat(shade(color, .5), 'matte'));
  return G;
}

// ---------------------------------------------------------------------------------------------
// Sleeves
// ---------------------------------------------------------------------------------------------
export const armCurve = (s, pose) => new THREE.CatmullRomCurve3(armPts(s, armOf(s, pose)).map(q => new V3(...q)));
// A band around the arm, t of the way down it
export const armBand = (c, t, r, h, T, m, sq = .6) => orient(mesh(surf((a, v) => { const q = v * 2 * PI, R = r + T * bend(Math.cos(q), sq); return [Math.sin(a) * R, h * bend(Math.sin(q), sq), Math.cos(a) * R]; }, 40, 14, true), m), c.getPointAt(t), c.getTangentAt(t), [0, 0, 1]);
export const armR = (t) => lerp(.092, .078, t);
// to = how far down the arm; loose = how much wider it gets; puff = fullness above the cuff; cuff = { m, h, T } or nothing for a plain hem
export function sleeve(s, pose, m, { to = .93, T = .026, loose = 0, puff = 0, folds = .005, rings = null, cuff = null, color = '#777777' } = {}) {
  const c = armCurve(s, pose), pts = Array.from({ length: 12 }, (_, i) => c.getPointAt(to * i / 11).toArray());
  const R = (t) => armR(t * to) + T + loose * t + puff * smooth(.4, .88, t) * smooth(1.01, .94, t) + folds * .8 * Math.sin(t * 21 + s * .7) * smooth(.3, .5, t) * smooth(.92, .7, t) + (rings ? rings(t) : 0), end = R(1);
  const hole = mesh(new THREE.CircleGeometry(end - .003, 28), mat(shade(color, .45), 'matte')); flush(hole, c.getPointAt(to - .025), c.getTangentAt(to)); hole.castShadow = false;
  return group(mesh(taper(pts, R, 48, 24), m), mesh(ball(R(0), 22, 16), m, pts[0]), hole,
    cuff ? armBand(c, to - .012, end - .004 + (cuff.inn || 0), cuff.h ?? .032, cuff.T ?? .013, cuff.m) : armBand(c, to - .008, end - .008, .013, .01, m));
}
// The edge of an armhole on something without sleeves
export const armhole = (s, pose, r, m, t = .13) => armBand(armCurve(s, pose), t, r, .02, .012, m);

// ---------------------------------------------------------------------------------------------
// Collars
// ---------------------------------------------------------------------------------------------
export const crew = (G, m, h = .018, T = .011) => mesh(G.band((a) => G.neck(a) + h * .3, h, T, { inn: -.004 }), m);
// A folded shirt collar. a0 = how close the two sides come at the front, len = how long the points are.
export function collar(G, m, { a0 = .1, spread = .34, len = .088, back = .05, lift = .03, off = .028, T = .007 } = {}) {
  return group([-1, 1].map(s => mesh(sheet((u, w) => { const a = s * lerp(PI, a0 + spread * w ** 1.2, u), y0 = G.neck(a), y = lerp(y0 + lift, y0 - lerp(back, len, u ** 3), w); return girth(y, a, G.out(Math.min(y, y0), a) + lerp(-.004, off * (1 - .35 * u), Math.sin(w * PI / 2)) + .007 * Math.sin(w * PI)); }, T, 88, 14, [.75, .11]), m)),
    mesh(G.band((a) => G.neck(a) + .012, .024, .007, { inn: -.012 }), m));
}
// A band that stands up around the neck, open at the front
export const stand = (G, m, { h = .04, T = .011, a0 = .06, inn = 0 } = {}) => mesh(sheet((u, w) => { const a = lerp(a0, 2 * PI - a0, u), s = a > PI ? a - 2 * PI : a, y = G.neck(s) - .012 + w * h * 1.6; return girth(Math.min(y, .33), s, G.out(G.neck(s), s) + inn + .004 * Math.sin(w * PI)); }, T, 160, 14, [1.3, h * 1.6]), m);
// Notched lapels and the collar behind them, laid along the front edge of an open garment. yb = where the front closes, yg = the notch.
export function lapels(G, m, { yb = -.09, yg = .125, W = .1, collarW = .062, edge = null, peak = 0, T = .0065 } = {}) {
  const g = G.gap, side = (s) => {
    const low = (u, w) => { const y0 = lerp(yg, yb + .012, u), k = W * (1 - u ** 1.35) ** .8, x = g(y0) - .004 + k * w, y = y0 + (.028 + peak) * w * (1 - u) ** 2.2; return G.spot(s * x, y, .008 + .012 * Math.sin(w * PI * .8) * (1 - u) + .004 * (1 - u)); };
    const up = (u, w) => { const y0 = lerp(.268, yg + .004, u), x = g(y0) - .004 + lerp(.04, collarW, u) * w, y = y0 + lerp(-.012, .046, u) * w; return G.spot(s * x, y, .012 + .012 * Math.sin(w * PI * .8)); };
    return [mesh(sheet(low, T, 80, 14), m), mesh(sheet(up, T, 64, 12), m), edge && mesh(tube(Array.from({ length: 24 }, (_, i) => low(i / 23, 1).toArray()), .0042, 48, 6), edge)];
  };
  return group(side(-1), side(1), mesh(sheet((u, w) => { const a = lerp(.62, 2 * PI - .62, u), s = a > PI ? a - 2 * PI : a, y0 = G.neck(s), y = lerp(y0 + .024, y0 - .045, w); return girth(y, s, G.out(y0, s) + lerp(-.006, .02, Math.sin(w * PI / 2))); }, T, 120, 12), m));
}
// The hood of a hoodie, down: a soft roll that starts under the chin and fills out behind the neck
export const hoodDown = (G, m, fat = 1) => mesh(surf((a, v) => { const f = Math.abs(a) / PI, b = smooth(.25, .8, f), q = v * 2 * PI, r = lerp(.026, .075 * fat, b), y0 = G.neck(a) + lerp(-.006 - .03 * Math.exp(-((a / .22) ** 2)), .03, b), y = y0 + r * Math.sin(q) * lerp(1.15, 1.25, b), o = G.out(.2, a) + lerp(.004, .055 * fat, b) + r * lerp(.9, 1.5, b) * bend(Math.cos(q), .85); const [x, , z] = girth(Math.min(.25, G.neck(a)), a, o); return [x, y, z]; }, 96, 20, true), m);

// ---------------------------------------------------------------------------------------------
// Small parts
// ---------------------------------------------------------------------------------------------
const dish = (r) => lathe([[0, 0], [r, 0, .003], [r, .0085, .004], [r * .66, .009, .002], [r * .6, .006, .001], [0, .006]], 24);
export const button = (r, m, holes = true) => group(mesh(dish(r), m, null, [PI / 2, 0, 0]), holes && [-1, 1].map(k => mesh(ball(r * .13, 8, 6), mat('#4b5058', 'matte'), [k * r * .24, 0, .006])));
export const buttons = (G, list, r, m, holes) => group(list.map(([x, y]) => G.put(button(r, m, holes), x, y, .001)));
// A dashed line of thread
export function stitch(G, pts, color, { r = .0034, off = .001, n = 0 } = {}) {
  const P = G.path(pts, off, n), c = new THREE.CatmullRomCurve3(P.map(q => new V3(...q))), k = Math.max(4, Math.round(c.getLength() / .021));
  return mesh(taper(P, t => (Math.sin(t * k * 2 * PI) > -.35 ? r : .0002), k * 5, 5), mat(color, 'matte'));
}
// A zip: dark tape, metal teeth and a puller
export function zipper(G, pts, metal, { off = .001, pull = .25, tape = '#20242b', side = 0 } = {}) {
  const P = G.path(pts, off, 26), c = new THREE.CatmullRomCurve3(P.map(q => new V3(...q))), k = Math.round(c.getLength() / .013), q = c.getPointAt(pull);
  const tab = group(mesh(rbox(.02, .026, .014, .005), metal), mesh(rbox(.014, .05, .007, .003), metal, [0, -.035, .003], [-.08, 0, side]));
  const a = around(q.x, q.y), n = G.facing(a, q.y);
  return group(mesh(tube(P, .0125, 52, 8), mat(tape, 'weave')), mesh(taper(P, t => .0085 + .0028 * Math.sign(Math.sin(t * k * 2 * PI)), k * 4, 8), metal), flush(tab, q.clone().addScaledVector(n, .013), n));
}
// A patch pocket with a rounded bottom. `flap` adds a flap with a point.
export function pocket(G, x, y, w, h, m, { flap = null, thread = null, T = .0055, off = .003, round = .22 } = {}) {
  const f = (u, k) => { const X = (u * 2 - 1), drop = round * w * Math.abs(X) ** 4 * (1 - k); return G.spot(x + X * w, y + (k * 2 - 1) * h + drop, off + .005 * Math.sin(k * PI) * (1 - X * X)); };
  return group(mesh(sheet(f, T, 48, 12, [w * 2, h * 2]), m), !flap && mesh(sheet((u, k) => G.spot(x + (u * 2 - 1) * w, y + h - .012 + (k - .5) * .02, off + .007), T * .7, 40, 8), m),
    flap && mesh(sheet((u, k) => { const X = u * 2 - 1; return G.spot(x + X * (w + .006), y + h + .01 - (1 - k) * (.045 + .02 * (1 - Math.abs(X))), off + .011); }, T, 40, 10), flap),
    thread && stitch(G, [[x - w * .86, y + h * .82], [x - w * .86, y - h * .5], [x - w * .5, y - h * .86], [x + w * .5, y - h * .86], [x + w * .86, y - h * .5], [x + w * .86, y + h * .82]], thread, { off: off + T + .002 }));
}
// A picture on the cloth
export function decal(G, tex, w, h, x = 0, y = 0, off = .003, back = false) {
  const g = new THREE.PlaneGeometry(w, h, 16, 14), P = g.attributes.position;
  for (let i = 0; i < P.count; i++) { const yy = y + P.getY(i), q = G.on(around(x + P.getX(i), yy) + (back ? PI : 0), yy, off); P.setXYZ(i, q.x, q.y, q.z); }
  g.computeVertexNormals(); const m = mesh(g, new THREE.MeshPhysicalMaterial({ map: tex, transparent: true, roughness: .72, depthWrite: false })); m.castShadow = false; return m;
}
// A pattern drawn once for the body and once for the sleeves, at the same scale. draw(g, w, h, px) with px = pixels per unit of size.
export const pattern = (key, draw, w = 1.95, h = .59, px = 700) => canvasTex(`pat|${key}|${w}x${h}`, Math.round(w * px), Math.round(h * px), (g, W, H) => draw(g, W, H, px));
// A flat belt with a bow or a knot, tied at the front
export function sash(G, y, m, { h = .026, T = .014, knot = true, len = .19 } = {}) {
  const end = (s, l) => { const p = G.spot(s * .012, y, .03); return mesh(sheet((u, w) => { const k = (1 - w) * l, X = (u - .5) * (.042 + .016 * (1 - w)); return [p.x + s * (.012 + k * .3) + X, p.y - k, p.z + .012 + .018 * Math.sin(k * 14) - k * .02]; }, .008, 40, 12, [.05, l]), m); };
  return group(mesh(G.band(y, h, T, { inn: .004 }), m), knot && [G.put(mesh(squ(.034, .032, .024, 2.3), m), 0, y, .022), end(-1, len), end(1, len * .82)]);
}
// Pictures printed on shirts, medallions and banners
export const icon = (name, c1, c2) => canvasTex(`ic|${name}|${c1}|${c2}`, 256, 256, (g) => {
  g.lineCap = g.lineJoin = 'round'; g.fillStyle = c1; g.strokeStyle = c1; g.lineWidth = 16;
  const P = (d, f = c1) => { g.fillStyle = f; g.fill(new Path2D(d)); };
  if (name === 'bars') [[58, 128, 56], [110, 92, 92], [162, 52, 132]].forEach(([x, y, h]) => { g.beginPath(); g.roundRect(x, y, 34, h, 9); g.fill(); });
  if (name === 'candles') [[60, 100, 70, c1], [112, 70, 80, c2], [164, 40, 90, c1]].forEach(([x, y, h, c]) => { g.fillStyle = c; g.fillRect(x + 13, y - 22, 6, h + 44); g.beginPath(); g.roundRect(x, y, 32, h, 6); g.fill(); });
  if (name === 'moon') { P('M150 40a92 92 0 1 0 66 140A78 78 0 0 1 150 40Z'); P('M190 70l8 20 20 8-20 8-8 20-8-20-20-8 20-8z', c2); }
  if (name === 'heart') P('M128 212C20 140 36 52 92 52c22 0 36 16 36 28 0-12 14-28 36-28 56 0 72 88-36 160Z');
  if (name === 'bolt') P('M146 26L62 146h52l-18 84 92-126h-56z');
  if (name === 'line') { g.beginPath(); g.moveTo(40, 190); [[84, 140], [118, 162], [160, 96], [184, 112], [218, 56]].forEach(p => g.lineTo(...p)); g.stroke(); P('M182 48h44v44z'); }
  if (name === 'smile') { g.beginPath(); g.arc(128, 128, 88, 0, 7); g.fill(); g.fillStyle = c2; g.beginPath(); g.ellipse(100, 112, 10, 17, 0, 0, 7); g.ellipse(156, 112, 10, 17, 0, 0, 7); g.fill(); g.strokeStyle = c2; g.lineWidth = 11; g.beginPath(); g.arc(128, 134, 42, .3, 2.84); g.stroke(); }
  if (name === 'pct') { g.beginPath(); g.moveTo(186, 60); g.lineTo(70, 196); g.lineWidth = 22; g.stroke(); g.lineWidth = 20; for (const [x, y] of [[84, 84], [172, 172]]) { g.beginPath(); g.arc(x, y, 28, 0, 7); g.stroke(); } }
});
export { sheet };
