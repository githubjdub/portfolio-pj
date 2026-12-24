// The figure itself: head, face, hair, body, arms and legs.
// Units: about 2.1 tall. Head centre is at y 1.5; hats, hair and glasses are built around the head's own origin.
import { THREE, mat, mesh, group, at, ballGeo, squR, squ, ball, taper, rope, torus, canvasTex, extrude, starShape, heartShape, textTex, clamp, lerp, smooth } from './core.js';

const V3 = THREE.Vector3;
export const HEAD_Y = 1.5, BODY_Y = .71;
export const HEAD = { a: .64, b: .565, c: .565, n: 2.75 };
export const TORSO = { a: .325, b: .37, c: .25, n: 2.5 };
const INK = '#14171c';
// What the figure being built has on, so that its things lie on each other instead of in each other. Set by build().
// bulk = how much thicker than a T-shirt the top is; the rest name the models worn; side = 1 while making what the other hand holds.
export const wear = { bulk: 0, top: null, eyes: null, neck: null, back: null, pet: false, side: -1 };

// ---------------------------------------------------------------------------------------------
// Surfaces
// ---------------------------------------------------------------------------------------------
export const pinch = (y) => 1 - .075 * (y / HEAD.b);                 // slightly fuller cheeks than crown
export const headAt = (d, p, off = 0) => { const r = squR(d.x, d.y, d.z, HEAD.a, HEAD.b, HEAD.c, HEAD.n) + off; p.copy(d).multiplyScalar(r); p.x *= pinch(p.y); return p; };
export function headZ(x, y) { const q = 1 - Math.pow(Math.abs(x / pinch(y) / HEAD.a), HEAD.n) - Math.pow(Math.abs(y / HEAD.b), HEAD.n); return q > 0 ? HEAD.c * Math.pow(q, 1 / HEAD.n) : 0; }
export function headSpot(x, y, off = 0) {                       // point + rotation that faces outward from the face
  const e = .004, z = headZ(x, y), nx = -(headZ(x + e, y) - headZ(x - e, y)) / (2 * e), ny = -(headZ(x, y + e) - headZ(x, y - e)) / (2 * e);
  const n = new V3(nx, ny, 1).normalize();
  return { pos: [x + n.x * off, y + n.y * off, z + n.z * off], rot: [-Math.asin(clamp(n.y, -1, 1)), Math.atan2(n.x, n.z), 0], n };
}
const facePts = (pts, off) => pts.map(([x, y]) => headSpot(x, y, off).pos);
// A layer over the head: fn(direction, |azimuth| 0 front..1 back, signed azimuth) returns thickness (negative = hidden inside)
export const shell = (fn, U = 208, V = 120) => ballGeo((d, p) => { const az = Math.atan2(d.x, d.z); headAt(d, p, fn(d, Math.abs(az) / Math.PI, az)); }, U, V);
// A patch of the head's front surface carrying a texture (blush, face paint)
function facePatch(x, y, w, h, tex, off = .003, extra = {}) {
  const g = new THREE.PlaneGeometry(w, h, 10, 10), P = g.attributes.position;
  for (let i = 0; i < P.count; i++) { const px = x + P.getX(i), py = y + P.getY(i); const s = headSpot(px, py, off); P.setXYZ(i, ...s.pos); }
  g.computeVertexNormals();
  const m = mesh(g, new THREE.MeshPhysicalMaterial({ map: tex, transparent: true, depthWrite: false, roughness: .6, ...extra }));
  m.castShadow = false; return m;
}

const tz = (y, shrink = 1) => 1 - .2 * (y / TORSO.b) * shrink;   // torso narrows toward the shoulders
export const torsoAt = (d, p, off = 0) => { const r = squR(d.x, d.y, d.z, TORSO.a, TORSO.b, TORSO.c, TORSO.n) + off; p.copy(d).multiplyScalar(r); p.x *= tz(p.y); p.z *= tz(p.y, .55); return p; };
export const torsoShell = (fn, U = 72, V = 56) => ballGeo((d, p) => torsoAt(d, p, fn(d, Math.abs(Math.atan2(d.x, d.z)) / Math.PI, Math.atan2(d.x, d.z))), U, V);
export function torsoZ(x, y) { const q = 1 - Math.pow(Math.abs(x / tz(y) / TORSO.a), TORSO.n) - Math.pow(Math.abs(y / TORSO.b), TORSO.n); return q > 0 ? TORSO.c * Math.pow(q, 1 / TORSO.n) * tz(y, .55) : 0; }
export function torsoSpot(x, y, off = 0) {
  const e = .004, z = torsoZ(x, y), nx = -(torsoZ(x + e, y) - torsoZ(x - e, y)) / (2 * e), ny = -(torsoZ(x, y + e) - torsoZ(x, y - e)) / (2 * e);
  const n = new V3(nx, ny, 1).normalize();
  return { pos: [x + n.x * off, y + n.y * off, z + n.z * off], rot: [-Math.asin(clamp(n.y, -1, 1)), Math.atan2(n.x, n.z), 0] };
}
// A curved patch of the chest (or back) carrying a texture
export function torsoPatch(x, y, w, h, tex, off = .03, back = false, extra = {}) {
  const g = new THREE.PlaneGeometry(w, h, 14, 14), P = g.attributes.position;
  for (let i = 0; i < P.count; i++) { const s = torsoSpot((back ? -1 : 1) * (x + P.getX(i)), y + P.getY(i), off); P.setXYZ(i, (back ? 1 : 1) * s.pos[0], s.pos[1], back ? -s.pos[2] : s.pos[2]); }
  g.computeVertexNormals();
  const m = mesh(g, new THREE.MeshPhysicalMaterial({ map: tex, transparent: true, roughness: .65, depthWrite: false, ...extra }));
  m.castShadow = false; return m;
}
export const torsoLine = (pts, r, material, off = .02) => rope(pts.map(([x, y]) => torsoSpot(x, y, off).pos), r, material);

// ---------------------------------------------------------------------------------------------
// Limbs
// ---------------------------------------------------------------------------------------------
export function armPts(side, pose) {
  if (Array.isArray(pose)) return pose;   // worked out for this figure, see reachPast
  if (pose === 'hold') return [[side * .235, .92, .01], [side * .4, .8, .07], [side * .54, .73, .18], [side * .63, .79, .28]];
  if (pose === 'out') return [[side * .235, .92, .01], [side * .42, .82, .04], [side * .62, .79, .12], [side * .79, .87, .2]];      // held up and clear of the head
  if (pose === 'near') return [[side * .235, .92, .01], [side * .37, .79, .12], [side * .45, .74, .27], [side * .46, .84, .4]];     // close in front, for a balloon that floats past the head
  if (pose === 'show') return [[side * .235, .92, .01], [side * .43, .8, .2], [side * .56, .74, .46], [side * .58, .8, .66]];     // held up in front, for head-and-shoulders pictures
  if (pose === 'carry') return [[side * .235, .92, 0], [side * .39, .8, .01], [side * .53, .67, .03], [side * .59, .54, .06]];       // hanging at the side
  if (pose === 'wave') return [[side * .235, .92, .01], [side * .4, .86, .04], [side * .54, .92, .1], [side * .64, 1.06, .14]];
  if (pose === 'lamp') return [[side * .235, .92, .01], [side * .4, .81, .08], [side * .56, .85, .2], [side * .64, 1.0, .32]];       // raised beside the cheek, for something that hangs and glows
  return [[side * .235, .92, .0], [side * .355, .8, .015], [side * .42, .67, .05], [side * .435, .545, .1]];
}
// The same pose with the hand moved out past wide hair, a helmet or a hood.
export const reachPast = (pose, by) => armPts(-1, pose).map(([x, y, z], i) => { const k = [0, .3, .7, 1][i] * by; return [x - k, y, z + k * .12]; });
// Close in front, moved forward just enough to clear big hair or a hood.
export const reachFront = (by) => armPts(-1, 'near').map(([x, y, z], i) => { const k = [0, .3, .7, 1][i] * by; return [x - k * .35, y, z + k]; });
// Poses that use both arms carry the other arm along as `right`; every other pose leaves it resting.
export const armOf = (s, pose) => (s < 0 ? pose : pose?.right || 'rest');
export const withRight = (pose, right) => Object.assign(armPts(-1, pose).map(q => q), { right });
// Both hands around something at the chest. w = half the gap between the hands.
export const hug = (w, y, z) => { const L = [[-.235, .92, .01], [-.4, .79, .1], [-.38, lerp(.71, y, .4), z * .62], [-w, y, z]]; return withRight(L, L.map(([x, ...r]) => [-x, ...r])); };
// One hand around something at the chest, the other arm relaxed. The hand holds it from the outside, w from its middle.
// `out` moves it away from the middle, to leave room for something in the other hand.
export const cup = (y, z, out = 0) => [[-.235, .92, .01], [-.42 - out * .25, .79, .07], [-.46 - out * .7, lerp(.7, y, .45), z * .58], [-.345 - out, y, z]];
// One arm under something that lies down: around its outside, with the hand in front, below its middle.
export const cradle = (x, y, z) => [[-.235, .92, .01], [-.43 + (x + .3) * .3, .77, .06], [Math.min(-.5, x - .2), lerp(.66, y, .5), z * .5], [x, y, z]];
export const mirror = (pts) => pts.map(([x, y, z]) => [-x, y, z]);
// The free hand resting on something at this spot, such as a pet's head.
export const restOn = (x, y, z) => [[.235, .92, .01], [.4, .85, .07], [x - .02, y + .1, z - .09], [x, y, z]];
const armR = (t) => lerp(.092, .078, t);
// Part of an arm, slightly thicker: a sleeve. to = how far down the arm it reaches (0..1)
export function sleeve(side, pose, to, thick, material, cuff = null) {
  const c = new THREE.CatmullRomCurve3(armPts(side, pose).map(p => new V3(...p)));
  const pts = Array.from({ length: 10 }, (_, i) => c.getPointAt(to * i / 9).toArray());
  const g = group(mesh(taper(pts, t => armR(t * to) + thick + (to < .6 ? .012 * t : 0), 24, 20), material), mesh(ball(armR(0) + thick, 18, 14), material, pts[0]));
  const end = new V3(...pts[9]), dir = c.getTangentAt(to);
  const ring = mesh(torus(armR(to) + thick * .55 + (to < .6 ? .012 : 0), thick * .75 + .006, undefined, 10, 28), cuff || material);
  ring.position.copy(end); ring.quaternion.setFromUnitVectors(new V3(0, 0, 1), dir); g.add(ring);
  return g;
}
export function leg(side, thick, material, to = .1) {
  return mesh(taper([[side * .135, .5, 0], [side * .145, (.5 + to) / 2, 0], [side * .15, to, 0]], t => lerp(.125, .105, t) + thick, 16, 24), material);
}
const legCap = (side, thick, material, y) => mesh(ball(.105 + thick, 20, 14), material, [side * .15, y, 0], null, [1, .35, 1]);

// ---------------------------------------------------------------------------------------------
// Face
// ---------------------------------------------------------------------------------------------
export const EX = .23, EY = -.1;   // where the eyes sit; glasses and the blink follow these
let ink = INK;
export const setInk = (c, l = '#3a1d1f') => { ink = c; lipInk = l; };
const eyeMat = () => mat(ink, 'gloss');
const white = () => mat('#ffffff', 'glow');   // sparkle; disappears on Onyx's white eyes, which reads as clean pills
function onFace(o, x, y, off = 0, spin = 0) { const s = headSpot(x, y, off); const g = group(o); g.position.set(...s.pos); g.rotation.set(s.rot[0], s.rot[1], 0); if (spin) o.rotation.z += spin; return g; }
function pill(w, h, sparkle = true, iris = null) {
  const g = group(mesh(squ(w, h, .036, 2.06, 34, 28), eyeMat()));
  if (iris) g.add(mesh(squ(w * .74, h * .66, .0365, 2.06, 28, 22), mat(iris, 'gloss'), [0, -h * .16, .003]), mesh(squ(w * .42, h * .42, .037, 2, 22, 16), eyeMat(), [0, -h * .06, .005]));
  if (sparkle) g.add(mesh(ball(w * .33, 18, 14), white(), [w * .3, h * .4, .03], null, [1, 1.12, .4]), mesh(ball(w * .15, 12, 10), white(), [-w * .34, -h * .36, .031], null, [1, 1, .4]));
  g.traverse(m => { m.castShadow = false; });
  return g;
}
const arc = (x, y, w, h, r, m, off = .004) => rope(facePts(Array.from({ length: 9 }, (_, i) => { const t = i / 8 * 2 - 1; return [x + t * w, y + h * (1 - t * t)]; }), off), r, m, 22);
const both = (f) => group(f(-1), f(1));
const flat = (geo, color, finish = 'gloss') => { const m = mesh(geo, mat(color, finish)); m.castShadow = false; return m; };

export const EYES = {
  classic: { name: 'Classic', make: () => both(s => onFace(pill(.08, .107), s * EX, EY)) },
  bright: { name: 'Bright', make: (c) => both(s => onFace(pill(.09, .117, true, c.eye), s * EX, EY)) },
  dot: { name: 'Dots', make: () => both(s => onFace(pill(.053, .057), s * EX, EY)) },
  happy: { name: 'Happy', still: true, make: () => both(s => arc(s * EX, EY - .03, .084, .078, .0195, eyeMat())) },
  sleepy: { name: 'Sleepy', still: true, make: () => both(s => arc(s * EX, EY + .005, .084, -.05, .0195, eyeMat())) },
  wink: { name: 'Wink', still: true, make: () => group(onFace(pill(.08, .107), -EX, EY), arc(EX, EY - .03, .084, .078, .0195, eyeMat())) },
  focused: { name: 'Focused', make: (c) => both(s => group(onFace(pill(.083, .09), s * EX, EY - .012), rope(facePts([[s * (EX - .095), EY + .083], [s * EX, EY + .11], [s * (EX + .095), EY + .148]], .012), .0205, mat(c.hairInk)))) },
  curious: { name: 'Curious', make: (c) => group(onFace(pill(.077, .103), -EX, EY), onFace(pill(.088, .119), EX, EY), arc(-EX, EY + .148, .078, .016, .0185, mat(c.hairInk), .01), arc(EX, EY + .2, .084, .038, .0185, mat(c.hairInk), .01)) },
  lashes: { name: 'Lashes', make: () => both(s => group(onFace(pill(.08, .107), s * EX, EY), ...[0, 1, 2].map(i => rope(facePts([[s * (EX + .058 + i * .01), EY + .066 - i * .04], [s * (EX + .117 + i * .01), EY + .11 - i * .051]], .006), .0118, eyeMat(), 6)))) },
  star: { name: 'Starry', still: true, make: () => both(s => onFace(flat(extrude(starShape(.118, .52), .02, .012), '#f7b731'), s * EX, EY, .012)) },
  heart: { name: 'Smitten', still: true, make: () => both(s => onFace(flat(extrude(heartShape(.095), .02, .014), '#ef4668'), s * EX, EY, .012)) },
  dollar: { name: 'Bullish', still: true, make: () => both(s => onFace(group(flat(squ(.098, .112, .029, 2.06), '#0ea271'), Object.assign(mesh(new THREE.PlaneGeometry(.19, .19), new THREE.MeshBasicMaterial({ map: textTex('$', { size: 200, w: 256, h: 256 }), transparent: true }), [0, 0, .034]), { castShadow: false })), s * EX, EY)) }
};
let lipInk = '#3a1d1f';
const lip = () => mat(lipInk, 'vinyl');
export const MOUTHS = {
  none: { name: 'Little smile', make: () => arc(0, -.235, .043, -.027, .0135, lip()) },   // what a Foo has until someone picks another
  blank: { name: 'No mouth', make: () => null },
  smile: { name: 'Smile', make: () => arc(0, -.235, .07, -.036, .0145, lip()) },
  grin: { name: 'Grin', make: () => { const s = new THREE.Shape(); s.moveTo(-.098, .03); s.quadraticCurveTo(0, .012, .098, .03); s.bezierCurveTo(.085, -.075, -.085, -.075, -.098, .03); const t = new THREE.Shape(); t.moveTo(-.076, .02); t.quadraticCurveTo(0, .008, .076, .02); t.quadraticCurveTo(.07, -.004, .062, -.008); t.quadraticCurveTo(0, -.02, -.062, -.008); t.quadraticCurveTo(-.07, -.004, -.076, .02); return onFace(group(flat(extrude(s, .006, .006), '#5b1f27', 'vinyl'), at(flat(extrude(t, .006, .004), '#ffffff', 'vinyl'), [0, 0, .008]), at(flat(squ(.04, .018, .008, 2), '#f0707f', 'vinyl'), [0, -.034, .006])), 0, -.24, .004); } },
  calm: { name: 'Calm', make: () => arc(0, -.246, .05, 0, .0145, lip()) },
  smirk: { name: 'Smirk', make: () => rope(facePts([[-.06, -.253], [0, -.259], [.05, -.243], [.082, -.211]], .004), .0145, lip(), 20) },
  cat: { name: 'Whisker smile', make: () => group(arc(-.042, -.226, .042, -.032, .013, lip()), arc(.042, -.226, .042, -.032, .013, lip())) },
  o: { name: 'Wow', make: () => onFace(group(flat(squ(.042, .052, .014, 2), '#5b1f27', 'vinyl')), 0, -.255) },
  tongue: { name: 'Cheeky', make: () => group(arc(0, -.226, .08, -.04, .0145, lip()), onFace(flat(squ(.036, .044, .02, 2.3), '#f0707f', 'vinyl'), .02, -.289)) },
  flat: { name: 'Unimpressed', make: () => arc(0, -.26, .06, .02, .0145, lip()) }
};
// A beard in soft locks, fuller at the chin. T = how far it stands out.
const beardShell = (T) => (c) => mesh(shell((d, f, az) => {
  const line = lerp(-.49, .12, smooth(.05, .4, f)), chin = smooth(.32, .05, f) * smooth(-.5, -.92, d.y), lock = .5 + .5 * Math.cos(az * 19 + Math.sin(d.y * 4.5) * 1.5);
  return (T + .02 + .03 * chin + .02 * lock * smooth(line + .02, line - .22, d.y) * smooth(-.99, -.8, d.y)) * Math.sqrt(smooth(line + .05, line - .1, d.y) * smooth(.475, .4, f)) - .02;
}, 232, 128), mat(c.hair, 'soft'));
export const FACIAL = {
  none: { name: 'None', make: () => null },
  stubble: { name: 'Stubble', make: (c) => group([0, 1, 2].map(k => { const m = mesh(shell((d, f) => { const e = lerp(-.46, .1, smooth(.05, .42, f)) + (k - 1) * .05; return .007 * smooth(e + .03, e - .03, d.y) * smooth(.475 + k * .02, .445 + k * .02, f) - .004; }, 232, 128), mat(c.hair, 'matte', { transparent: true, opacity: .1, depthWrite: false })); m.castShadow = false; m.scale.setScalar(1 + k * .0012); return m; })) },   // three thin layers, so the edge fades
  mustache: { name: 'Mustache', make: (c) => both(s => mesh(taper(facePts([[s * .004, -.163], [s * .055, -.167], [s * .108, -.189], [s * .148, -.166]], .014), t => .034 * Math.sqrt(1 - t * .94) + .004, 24, 14), mat(c.hair))) },
  goatee: { name: 'Goatee', make: (c) => group(FACIAL.mustache.make(c), mesh(ballGeo((d, q) => { const k = 1 - .3 * smooth(0, -1, d.y); q.set(d.x * .1 * k * (1 + .07 * Math.cos(d.x * 14)), d.y * .1, d.z * .062 * k); }, 40, 26), mat(c.hair, 'soft'), [0, -.415, .44])) },
  beard: { name: 'Full beard', make: beardShell(.05) },
  sage: { name: 'Long beard', make: (c) => group(beardShell(.05)(c), [[0, .4, .15], [-.12, .33, .125], [.12, .32, .125], [-.24, .21, .11], [.24, .21, .11]].map(([x, l, r]) => mesh(taper([[x, -.36, .4 - Math.abs(x) * .35], [x, -.42 - l * .35, .46 - Math.abs(x) * .4], [x * .72, -.42 - l, .45 - Math.abs(x) * .3]], t => r * Math.sqrt(1 - t * .97) + .006, 28, 20), mat(c.hair, 'soft'))), FACIAL.mustache.make(c)) }
};
export const EXTRAS = {
  none: { name: 'None', make: () => null },
  blush: { name: 'Blush', make: (c) => both(s => facePatch(s * .385, -.212, .21, .145, blushTex(c.skin))) },
  freckles: { name: 'Freckles', make: () => both(s => group([[.325, -.205], [.37, -.222], [.41, -.197], [.345, -.247], [.395, -.252]].map(([x, y]) => onFace(flat(ball(.0095, 8, 6), '#a8643f', 'vinyl'), s * x, y, -.003)))) }
};
const blushTex = (skin) => canvasTex(`blush${skin}`, 64, 64, (g) => { const k = new THREE.Color(skin), l = .3 * k.r + .6 * k.g + .1 * k.b, o = l > .45 ? .42 : .3; const r = g.createRadialGradient(32, 32, 0, 32, 32, 32); r.addColorStop(0, `rgba(${l > .2 ? '250,88,104' : '205,70,70'},${o})`); r.addColorStop(1, 'rgba(240,90,100,0)'); g.fillStyle = r; g.fillRect(0, 0, 64, 64); });

// ---------------------------------------------------------------------------------------------
// Hair. A layer grown out of the scalp; "hat" keeps it low on top so headwear always fits.
// ---------------------------------------------------------------------------------------------
const cut = (front, side, back, k = .085) => (d, f) => { const line = f < .5 ? lerp(front, side, smooth(.13, .42, f)) : lerp(side, back, smooth(.5, .72, f)); return smooth(line - k * .4, line + k, d.y); };
const low = (hat, d, t) => (hat ? Math.min(t, lerp(.055, .018, smooth(.05, .4, d.y)) + .02 * smooth(.34, -.06, d.y)) : t);   // a little fuller at the ears, or they show through
const H = (c, fn, hat, fin = 'vinyl') => mesh(shell((d, f, az) => low(hat, d, fn(d, f, az))), mat(c.hair, fin));
const opening = (d, az, half, top, skew = 0) => 1 - smooth(half + .1, half - .06, Math.abs(az)) * smooth(top + skew * az + .07, top + skew * az - .09, d.y);
const puff = (m, t, dip = .035) => Math.sqrt(clamp(m)) * (t + dip) - dip;
const FUZZ = .036;   // short fuzzy hair: where there is none it lies deeper than the fuzz is long, or it would show through the skin
const bobble = (c, list) => group(list.map(([x, y, z, r]) => mesh(ball(r, 20, 16), mat(c.hair), [x, y, z])));
export const HAIR = {
  none: { name: 'Bald', make: () => null },
  crop: { name: 'Crop', make: (c, h) => { const m = cut(.44, .3, -.12); return H(c, (d, f, az) => puff(m(d, f), .068 + .03 * smooth(.3, 1, d.y) + .007 * Math.sin(az * 9 + d.y * 7)), h); } },
  buzz: { name: 'Buzz', make: (c, h) => { const m = cut(.47, .28, -.12, .05); return H(c, (d, f) => puff(m(d, f), .016, FUZZ), h, 'plush'); } },
  sidepart: { name: 'Side part', make: (c, h) => H(c, (d, f, az) => { const l = .5 - .16 * smooth(-.6, 1.1, az) + .06 * smooth(-.5, -1.2, az); const line = f < .5 ? lerp(l, .26, smooth(.2, .44, f)) : lerp(.26, -.16, smooth(.5, .72, f)); const part = Math.exp(-(((d.x + .24) / .05) ** 2)) * smooth(-.3, .5, d.z) * smooth(.4, .7, d.y); return puff(smooth(line - .03, line + .085, d.y), .085 + .055 * smooth(-.2, .5, d.x) * smooth(.3, .9, d.y) - .045 * part); }, h) },
  quiff: { name: 'Quiff', make: (c, h) => { const m = cut(.5, .3, -.14); return H(c, (d, f, az) => puff(m(d, f), .06 + .2 * smooth(.42, .82, d.y) * smooth(-.25, .55, d.z) + .012 * Math.sin(d.x * 26)), h); } },
  spiky: { name: 'Spiky', make: (c, h) => { const m = cut(.45, .28, -.1); const g = group(H(c, (d, f) => puff(m(d, f), .06), h)); if (!h) for (let i = 0; i < 24; i++) { const a = i * 2.4, r = Math.sqrt(i / 24) * .86, d = new V3(Math.sin(a) * r, 0, Math.cos(a) * r * .92); d.y = Math.sqrt(Math.max(.08, 1 - d.lengthSq())); d.normalize(); const p = headAt(d, new V3(), -.02), q = headAt(d, new V3(), .2); g.add(mesh(taper([p.toArray(), p.clone().lerp(q, .5).add(new V3(0, .02, .0)).toArray(), q.add(new V3(0, .035, -.02)).toArray()], t => .15 * Math.pow(1 - t, .8) + .008, 12, 14), mat(c.hair))); } return g; } },
  bangs: { name: 'Bangs', make: (c, h) => { const m = cut(.2, -.28, -.4, .07); return H(c, (d, f, az) => puff(m(d, f), .085 + .012 * Math.sin(az * 14) * smooth(.8, .3, d.y)), h); } },
  bob: { name: 'Bob', make: (c, h) => H(c, (d, f, az) => puff(opening(d, az, .78, .44, .1) * smooth(-.74, -.6, d.y), .09 + .075 * smooth(.25, -.45, d.y) + .006 * Math.sin(az * 12) * smooth(.9, 1.4, Math.abs(az)) * smooth(.99, .8, d.y)), h) },
  long: { name: 'Long', make: (c, h) => group(H(c, (d, f, az) => puff(opening(d, az, .74, .5, -.12), .085 + .03 * smooth(.2, -.4, d.y) + .006 * Math.sin(az * 13) * smooth(.9, 1.4, Math.abs(az)) * smooth(.99, .8, d.y)), h), mesh(ballGeo((d, p) => { p.set(d.x * .56, d.y * .52, d.z * .2); const k = smooth(.5, -.9, d.y); p.x *= 1 - .1 * k + .015 * Math.sin(Math.atan2(d.x, d.z) * 11); p.z *= 1 - .2 * k; }, 60, 40), mat(c.hair), [0, -.52, -.36])) },
  wavy: { name: 'Wavy', make: (c, h) => group(H(c, (d, f, az) => { return puff(opening(d, az, .78, .46, .08), .105 + .026 * Math.sin(d.y * 13 + az * 2 * smooth(.99, .8, d.y)) + .03 * smooth(.2, -.4, d.y)); }, h), mesh(ballGeo((d, p) => { p.set(d.x * .6, d.y * .44, d.z * .24); const w = .035 * Math.sin(d.y * 11); p.x += Math.sign(d.x) * w * Math.abs(d.x); p.z -= w * .6; }, 60, 44), mat(c.hair), [0, -.44, -.34])) },
  curls: { name: 'Curls', make: (c, h) => { const g = group(H(c, (d, f) => puff(cut(.42, .05, -.35)(d, f), .06), h)); const n = 120; for (let i = 0; i < n; i++) { const y = 1 - 1.55 * (i + .5) / n, r = Math.sqrt(1 - y * y), a = i * 2.39996, d = new V3(Math.sin(a) * r, y, Math.cos(a) * r), f = Math.abs(a % (Math.PI * 2) > Math.PI ? 2 * Math.PI - a % (Math.PI * 2) : a % (Math.PI * 2)) / Math.PI; if (cut(.36, 0, -.42)(d, f) < .7 || (h && y > .12)) continue; const p = headAt(d, new V3(), .045); g.add(mesh(ball(.118 + .02 * Math.sin(i * 5), 16, 12), mat(c.hair), p.toArray())); } return g; } },
  afro: { name: 'Afro', make: (c, h) => H(c, (d, f, az) => { const m = cut(.38, -.12, -.5, .16)(d, f); return h ? puff(m, lerp(.2, .012, smooth(-.02, .3, d.y))) : puff(m, .22 + .012 * Math.sin(d.x * 40) * Math.sin(d.y * 40 + 1) * Math.sin(d.z * 40)); }, false, 'fuzzy') },
  bun: { name: 'Top bun', make: (c, h) => { const m = cut(.46, .12, -.4); return group(H(c, (d, f, az) => puff(m(d, f), .055 + .006 * Math.sin(az * 16)), h), !h && [mesh(squ(.19, .16, .19, 2.1), mat(c.hair), [0, .72, -.05]), mesh(torus(.105, .03), mat(c.accent, 'soft'), [0, .6, -.045], [Math.PI / 2, 0, 0])]); } },
  ponytail: { name: 'Ponytail', make: (c, h) => { const m = cut(.45, .1, -.35); return group(H(c, (d, f, az) => puff(m(d, f), .06 + .006 * Math.sin(az * 16)), h), mesh(taper([[0, h ? .02 : .3, -.52], [.03, h ? .0 : .34, -.74], [.1, -.12, -.84], [.13, -.46, -.72]], t => .05 + .11 * Math.sin(Math.PI * Math.min(1, t * .95 + .06)) , 34, 20), mat(c.hair)), mesh(torus(.07, .03), mat(c.accent, 'soft'), [0, h ? .02 : .31, -.6], [0, 0, 0])); } },
  pigtails: { name: 'Pigtails', make: (c, h) => { const m = cut(.34, 0, -.35); return group(H(c, (d, f, az) => puff(m(d, f), .07 + .008 * Math.sin(az * 14)), h), both(s => group(mesh(taper([[s * .58, .04, -.1], [s * .78, .06, -.12], [s * .88, -.18, -.1], [s * .84, -.42, -.06]], t => .045 + .1 * Math.sin(Math.PI * Math.min(1, t * .94 + .07)), 30, 18), mat(c.hair)), mesh(torus(.065, .028), mat(c.accent, 'soft'), [s * .66, .055, -.11], [0, Math.PI / 2, 0])))); } },
  braids: { name: 'Braids', make: (c, h) => { const m = cut(.44, 0, -.35); return group(H(c, (d, f, az) => puff(m(d, f), .05 + .014 * Math.abs(Math.sin(az * 7))), h), both(s => group(Array.from({ length: 7 }, (_, i) => mesh(squ(.088 - i * .005, .072, .08 - i * .004, 2.2, 22, 16), mat(c.hair), [s * (.57 + .035 * Math.sin(i * .5)), -.12 - i * .098, .14 + .02 * i], [0, 0, (i % 2 ? .35 : -.35)])), mesh(torus(.045, .02), mat(c.accent, 'soft'), [s * .6, -.78, .27], [Math.PI / 2, 0, 0]), mesh(ball(.05), mat(c.hair), [s * .6, -.83, .28])))); } },
  locs: { name: 'Locs', make: (c, h) => { const cap = cut(.46, .16, -.3), g = group(H(c, (d, f, az) => puff(cap(d, f), .058 + .02 * Math.abs(Math.sin(az * 10.5)) * smooth(.95, .6, d.y)), h)), hair = mat(c.hair), bead = mat('gold', 'gold');
    for (let i = 0; i < 26; i++) { const az = lerp(.262, 1.738, i / 25) * Math.PI, out = i % 2 ? .1 : .068, dir = (y) => new V3(Math.sin(az), y, Math.cos(az)).normalize(), p = headAt(dir(h ? .5 : .85), new V3(), h ? -.04 : .0), q = headAt(dir(h ? .2 : .42), new V3(), h ? .012 : .07), r = headAt(dir(-.02), new V3(), out), len = .66 + .1 * Math.sin(i * 2.7), end = [r.x * .97, -len, r.z * .97 + .02], pts = [p.toArray(), q.toArray(), r.toArray(), [r.x * 1.02, -.3, r.z * 1.02], end];
      g.add(mesh(taper(pts, t => (.05 + .0045 * Math.sin(t * 62 + i)) * Math.min(1, (h ? .8 : .35) + t * 5) * Math.pow(Math.max(.0001, 1 - Math.max(0, (t - .93) / .07) ** 2), .5), 84, 11), hair)); if ([1, 4, 9, 16, 21, 24].includes(i)) g.add(mesh(squ(.062, .034, .062, 3, 24, 14), bead, [end[0], -len + .13, end[2]])); }
    return g; } },
  mohawk: { name: 'Mohawk', make: (c, h) => group(H(c, (d, f) => puff(cut(.47, .28, -.12, .05)(d, f), .012, FUZZ), h, 'plush'), !h && Array.from({ length: 9 }, (_, i) => { const a = lerp(-.55, 1.45, i / 8), d = new V3(0, Math.cos(a), -Math.sin(a)), p = headAt(d, new V3(), -.03), q = headAt(d, new V3(), .27 - .1 * Math.abs(i / 8 - .4)); return mesh(taper([p.toArray(), p.clone().lerp(q, .5).toArray(), q.toArray()], t => .1 * Math.pow(1 - t, .6) + .012, 12, 14), mat(c.hair)); })) },
  halfup: { name: 'Space buns', make: (c, h) => { const m = cut(.4, -.02, -.4); return group(H(c, (d, f, az) => puff(m(d, f), .06 + .006 * Math.sin(az * 16)), h), !h && both(s => group(mesh(squ(.165, .155, .165, 2.1), mat(c.hair), [s * .4, .59, -.06]), mesh(torus(.095, .026), mat(c.accent, 'soft'), [s * .345, .49, -.055], [Math.PI / 2, s * -.55, 0])))); } },
  swoop: { name: 'Swoop', make: (c, h) => H(c, (d, f, az) => { const l = lerp(.12, .56, smooth(.75, -.7, az)); const line = f < .5 ? lerp(l, .12, smooth(.26, .46, f)) : lerp(.12, -.25, smooth(.5, .72, f)); return puff(smooth(line - .03, line + .085, d.y), .09 + .05 * smooth(-.5, .6, d.x) * smooth(.1, .8, d.y) + .009 * Math.sin((d.x * 1.4 + d.y) * 17)); }, h) },
  mullet: { name: 'Mullet', make: (c, h) => group(H(c, (d, f, az) => puff(cut(.42, .2, -.9)(d, f), .075 + .012 * Math.sin(az * 10) + .04 * smooth(.4, 1, d.y)), h), mesh(ballGeo((d, p) => p.set(d.x * .42 * (1 - .3 * smooth(.2, -1, d.y)), d.y * .3, d.z * .15), 40, 28), mat(c.hair), [0, -.5, -.42])) }
};

// Styles with a parting, a fringe or loose pieces around the face.
const lock = (c, pts, r, end = .3) => mesh(taper(pts, t => r * Math.pow(Math.sin(Math.PI * Math.min(1, .2 + .8 * t)), .75) * (1 - .4 * end * t) + .002, 40, 16), mat(c.hair));
const curtain = (d, az, top, slope, half) => { const a = Math.abs(az); return 1 - smooth(half + .1, half - .05, a) * smooth(top - slope * a * a + .07, top - slope * a * a - .08, d.y); };
const sweep = (az, from, to) => lerp(from, to, smooth(.85, -.75, az));          // a fringe line that falls across the forehead
Object.assign(HAIR, {
  middle: { name: 'Middle part', make: (c, h) => group(
    H(c, (d, f, az) => puff(curtain(d, az, .66, .95, .86), .088 + .02 * smooth(.3, -.4, d.y) - .045 * Math.exp(-((d.x / .035) ** 2)) * smooth(-.5, .2, d.z) * smooth(.3, .6, d.y) + .005 * Math.sin(az * 15) * smooth(.8, 1.3, Math.abs(az))), h),
    mesh(squ(.62, .58, .23, 2.7, 60, 40), mat(c.hair), [0, -.5, -.32]),
    both(s => lock(c, [[s * .6, .1, .14], [s * .66, -.25, .22], [s * .6, -.6, .3], [s * .54, -.9, .31]], .115, .55))) },
  sidewave: { name: 'Side-part waves', make: (c, h) => group(
    H(c, (d, f, az) => { const line = sweep(-az, .2, .66); const open = smooth(.88, .72, Math.abs(az)) * smooth(line + .07, line - .08, d.y); return puff(1 - open, .1 + .05 * smooth(.2, .9, d.y) * smooth(.5, -.4, d.x) + .02 * Math.sin(d.y * 12 + az * 2) * smooth(.3, -.1, d.y) - .05 * Math.exp(-(((d.x - .3) / .04) ** 2)) * smooth(-.4, .3, d.z) * smooth(.4, .7, d.y)); }, h),
    mesh(ballGeo((d, p) => { p.set(d.x * .6, d.y * .36, d.z * .26); p.x += Math.sign(d.x) * .04 * Math.sin(d.y * 7) * Math.abs(d.x); }, 60, 40), mat(c.hair), [0, -.4, -.3]),
    both(s => [lock(c, [[s * .56, .06, .16], [s * .67, -.18, .22], [s * .58, -.42, .26], [s * .64, -.68, .2]], .17, .3), lock(c, [[s * .56, 0, -.1], [s * .68, -.24, -.06], [s * .6, -.46, -.02], [s * .67, -.74, -.04]], .21, .3)])) },
  updo: { name: 'Loose updo', make: (c, h) => { const m = cut(.44, .1, -.42); return group(
    H(c, (d, f, az) => { const l = sweep(az, .3, .54), line = f < .4 ? lerp(l, .1, smooth(.2, .4, f)) : 0; return puff(f < .4 ? smooth(line - .03, line + .085, d.y) : m(d, f), .075 + .03 * smooth(.3, .9, d.y) + .012 * Math.sin(az * 9 + d.y * 8)); }, h),
    !h && bobble(c, [[0, .68, -.2, .22], [-.19, .64, -.16, .16], [.2, .65, -.18, .17], [.08, .82, -.16, .15], [-.1, .83, -.22, .14], [.14, .77, -.34, .16], [-.12, .7, -.36, .17], [.02, .6, -.42, .18], [.02, .7, -.02, .14]]),
    !h && [[-1, .72, -.12], [1, .8, -.2]].map(([s, y, z]) => lock(c, [[s * .14, y, z], [s * .32, y + .1, z], [s * .42, y - .02, z + .02]], .045, .6)),
    both(s => [lock(c, [[s * .5, .3, .38], [s * .64, .08, .36], [s * .61, -.18, .36], [s * .66, -.44, .3]], .05, .7), lock(c, [[s * .58, .1, .2], [s * .69, -.14, .18], [s * .65, -.36, .2]], .042, .7)])); } },
  highpony: { name: 'High ponytail', make: (c, h) => group(
    H(c, (d, f, az) => puff(curtain(d, az, .5, .5, .8), .075 + .006 * Math.sin(az * 16)), h),
    mesh(squ(.6, .56, .22, 2.7, 60, 40), mat(c.hair), [0, -.48, -.33]),
    both(s => lock(c, [[s * .58, .14, .2], [s * .68, -.16, .24], [s * .6, -.45, .3], [s * .64, -.78, .27]], .08, .6)),
    !h && [mesh(torus(.095, .035), mat(c.accent, 'soft'), [0, .62, -.16], [Math.PI / 2 - .35, 0, 0]), lock(c, [[0, .58, -.14], [.03, .88, -.24], [.12, .84, -.56], [.2, .46, -.76], [.2, .02, -.74]], .175, .5), lock(c, [[-.02, .62, -.14], [-.12, .86, -.26], [-.17, .72, -.52], [-.16, .42, -.66]], .1, .7)]) },
  sidebob: { name: 'Swept bob', make: (c, h) => group(
    H(c, (d, f, az) => { const line = sweep(az, .0, .6), open = smooth(.86, .72, Math.abs(az)) * smooth(line + .07, line - .08, d.y); return puff((1 - open) * smooth(-.8, -.62, d.y), .092 + .05 * smooth(.25, .9, d.y) + .035 * smooth(.2, -.4, d.y) + .007 * Math.sin((d.x * 1.3 + d.y) * 18) * smooth(-.2, .5, d.z)); }, h),
    lock(c, [[.6, .06, .24], [.68, -.16, .3], [.62, -.38, .38], [.5, -.5, .42]], .09, .6), lock(c, [[-.6, .06, .2], [-.68, -.16, .24], [-.62, -.38, .32], [-.52, -.5, .36]], .09, .6)) },
  lowpony: { name: 'Low ponytail', make: (c, h) => group(
    H(c, (d, f, az) => { const l = sweep(-az, .14, .58), line = f < .5 ? lerp(l, .06, smooth(.24, .44, f)) : lerp(.06, -.5, smooth(.5, .75, f)); return puff(smooth(line - .03, line + .085, d.y), .085 + .04 * smooth(-.4, .6, -d.x) * smooth(.2, .8, d.y) + .008 * Math.sin((d.y - d.x * 1.3) * 17)); }, h),
    mesh(torus(.085, .034), mat(c.accent, 'soft'), [.2, -.38, -.54], [.3, .5, 0]),
    lock(c, [[.1, -.28, -.48], [.36, -.46, -.56], [.6, -.52, -.3], [.62, -.68, .06], [.5, -.9, .28]], .15, .45),
    lock(c, [[-.56, .16, .28], [-.68, -.08, .28], [-.64, -.34, .32]], .055, .7), lock(c, [[.57, .12, .24], [.67, -.1, .24], [.63, -.3, .28]], .042, .7)) },
  brushup: { name: 'Brushed up', make: (c, h) => { const m = cut(.5, .27, -.12, .07); return H(c, (d, f) => {
    const top = smooth(.42, .78, d.y) * smooth(-.75, .5, d.z), u = d.x * 8.5 + .9 * Math.sin(d.y * 5 + d.x * 3) - d.z * 1.1, strand = Math.pow(Math.abs(Math.sin(u)), .55);
    return puff(m(d, f), .035 + top * (.13 + .085 * strand + .04 * d.x) + .012 * strand * smooth(.3, .5, d.y)); }, h); } },
  tousled: { name: 'Tousled crop', make: (c, h) => { const m = cut(.46, .22, -.18, .07); return H(c, (d, f, az) => {
    const top = smooth(.36, .7, d.y), u = (d.x * .75 + d.z * .8) * 7 + 1.3 * Math.sin(d.x * 5.5 - d.z * 3.5), piece = Math.pow(Math.abs(Math.sin(u)), .6), broken = .5 + .5 * Math.sin(d.x * 8 - d.z * 10 + 1.2);
    return puff(m(d, f), .055 + top * (.05 + .07 * piece + .04 * piece * broken) + .01 * Math.sin(az * 11) * (1 - top)); }, h); } }
});

export { THREE, mat, mesh, group, at, onFace, facePatch, facePts, both, flat, INK };
