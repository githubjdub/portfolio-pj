// Gift art: wrapped boxes whose lid comes off, and the Coin. build.mjs draws it into avatar/gifts, and the site only loads those pictures.
import { THREE, mat, group, mesh, at, rbox, ball, squ, tube, lathe, sheet, many, canvasTex, decalMat, shade, lerp } from './core.js';
import { stillStage, aim, shrink, itemPicture, drawStill, build } from './engine.js';
import { DEFAULT_AVATAR, LIST, ITEMS as THINGS } from './catalog.js';
import { NECK } from './neck.js';

const PI = Math.PI, both = (f) => [-1, 1].map(f), rnd = (s) => () => (s = (s * 16807) % 2147483647) / 2147483647;

// ---- wrapping paper ----
const bars = (g, x, y, k) => [[-11, 9], [0, 16], [11, 24]].forEach(([dx, h]) => { g.beginPath(); g.roundRect(x + (dx - 3.6) * k, y + (12 - h) * k, 7.2 * k, h * k, 2.4 * k); g.fill(); });
const flake = (g, x, y, r, a) => { g.save(); g.translate(x, y); g.rotate(a); g.lineWidth = r * .15; g.lineCap = 'round'; for (let i = 0; i < 6; i++) { g.rotate(PI / 3); g.beginPath(); g.moveTo(0, 0); g.lineTo(0, -r); g.moveTo(0, -r * .55); g.lineTo(r * .27, -r * .82); g.moveTo(0, -r * .55); g.lineTo(-r * .27, -r * .82); g.stroke(); } g.restore(); };
const petal = (g, x, y, r, a) => { g.save(); g.translate(x, y); g.rotate(a); for (let i = 0; i < 5; i++) { g.rotate(PI * .4); g.beginPath(); g.ellipse(0, -r * .55, r * .34, r * .5, 0, 0, 7); g.fill(); } g.restore(); };
const lantern = (g, x, y, r) => { g.beginPath(); g.ellipse(x, y, r * .8, r * .62, 0, 0, 7); g.fill(); g.fillRect(x - r * .3, y - r * .82, r * .6, r * .16); g.fillRect(x - r * .3, y + r * .66, r * .6, r * .16); g.fillRect(x - r * .05, y + r * .8, r * .1, r * .5); };
const spread = (put, step = 118) => (g) => { for (let j = 0, n = 0; j < 6; j++) for (let i = 0; i < 6; i++, n++) put(g, i * step + (j % 2 ? step / 2 : 0), j * step * .84 + 20, n); };
// A trophy cup: a bowl with two handles on a stem and a foot.
const cup = (g, x, y, r) => { g.save(); g.translate(x, y); g.beginPath(); g.moveTo(-r * .52, -r * .82); g.lineTo(r * .52, -r * .82); g.bezierCurveTo(r * .52, -r * .12, r * .3, r * .16, 0, r * .22); g.bezierCurveTo(-r * .3, r * .16, -r * .52, -r * .12, -r * .52, -r * .82); g.fill(); g.fillRect(-r * .09, r * .1, r * .18, r * .42); g.beginPath(); g.roundRect(-r * .38, r * .48, r * .76, r * .2, r * .07); g.fill(); g.lineWidth = r * .13; both(s => { g.beginPath(); g.arc(s * r * .54, -r * .44, r * .25, s > 0 ? -PI * .5 : -PI * 1.5, s > 0 ? PI * .5 : -PI * .5); g.stroke(); }); g.restore(); };
// One shape at (0, 0), r across from its middle; stamp() puts it anywhere, turned by a.
const stamp = (draw) => (g, x, y, r, a = 0) => { g.save(); g.translate(x, y); g.rotate(a); draw(g, r); g.restore(); };
const spokes = (g, n, from, to) => { for (let i = 0; i < n; i++) { g.rotate(PI * 2 / n); g.beginPath(); g.moveTo(0, -from); g.lineTo(0, -to); g.stroke(); } };
const star5 = stamp((g, r) => { g.beginPath(); for (let i = 0; i < 10; i++) { const a = i * PI / 5 - PI / 2, k = i % 2 ? r * .44 : r; g[i ? 'lineTo' : 'moveTo'](Math.cos(a) * k, Math.sin(a) * k); } g.closePath(); g.lineJoin = 'round'; g.lineWidth = r * .16; g.fill(); g.stroke(); });
const heartPath = (g, r) => { g.beginPath(); g.moveTo(0, r * .9); g.bezierCurveTo(-r * 1.5, -r * .1, -r * .75, -r * 1.15, 0, -r * .35); g.bezierCurveTo(r * .75, -r * 1.15, r * 1.5, -r * .1, 0, r * .9); };
const burst = stamp((g, r) => { g.lineWidth = r * .1; g.lineCap = 'round'; spokes(g, 12, r * .3, r * .72); g.beginPath(); for (let i = 0; i < 12; i++) { const a = i * PI / 6; g.moveTo(Math.cos(a) * r, Math.sin(a) * r); g.arc(Math.cos(a) * r, Math.sin(a) * r, r * .075, 0, 7); } g.fill(); });
const heart = stamp((g, r) => { heartPath(g, r); g.fill(); });
const clover = stamp((g, r) => { for (let i = 0; i < 4; i++) { g.save(); g.rotate(i * PI / 2 + PI / 4); g.translate(0, -r * .5); g.rotate(PI); g.scale(.5, .5); g.rotate(PI); heartPath(g, r * .95); g.fill(); g.restore(); } g.lineWidth = r * .12; g.lineCap = 'round'; g.beginPath(); g.moveTo(0, 0); g.quadraticCurveTo(r * .1, r * .7, r * .42, r * 1.05); g.stroke(); });
const sprig = stamp((g, r) => { g.lineWidth = r * .09; g.lineCap = 'round'; g.beginPath(); g.moveTo(0, r); g.lineTo(0, -r * .5); g.stroke(); const leaf = (x, y, a, k) => { g.save(); g.translate(x, y); g.rotate(a); g.beginPath(); g.moveTo(0, 0); g.quadraticCurveTo(-r * .3 * k, -r * .4 * k, 0, -r * .75 * k); g.quadraticCurveTo(r * .3 * k, -r * .4 * k, 0, 0); g.fill(); g.restore(); }; leaf(0, -r * .4, 0, 1); both(s => { leaf(0, r * .02, s * .95, .85); leaf(0, r * .5, s * 1.05, .75); }); });
const maple = stamp((g, r) => { const P = [[0, -1], [.18, -.62], [.42, -.74], [.4, -.38], [.92, -.42], [.76, -.12], [.98, .1], [.5, .3], [.56, .54], [.1, .42]]; g.beginPath(); P.forEach(([x, y], i) => g[i ? 'lineTo' : 'moveTo'](x * r, y * r)); P.slice().reverse().forEach(([x, y]) => g.lineTo(-x * r, y * r)); g.closePath(); g.lineJoin = 'round'; g.lineWidth = r * .08; g.fill(); g.stroke(); g.lineCap = 'round'; g.lineWidth = r * .1; g.beginPath(); g.moveTo(0, r * .3); g.lineTo(r * .06, r); g.stroke(); });
const sunny = stamp((g, r) => { g.beginPath(); g.arc(0, 0, r * .5, 0, 7); g.fill(); g.lineWidth = r * .17; g.lineCap = 'round'; spokes(g, 8, r * .74, r); });
const moonface = stamp((g, r) => { g.beginPath(); g.arc(0, 0, r, 0, 7); g.fill(); g.globalCompositeOperation = 'destination-out'; g.globalAlpha = .3; [[-.35, -.3, .24], [.3, .12, .3], [-.2, .45, .16], [.38, -.5, .13]].forEach(([x, y, k]) => { g.beginPath(); g.arc(x * r, y * r, k * r, 0, 7); g.fill(); }); });
const ghost = stamp((g, r) => { g.beginPath(); g.moveTo(-r * .66, r * .8); g.lineTo(-r * .66, -r * .2); g.arc(0, -r * .2, r * .66, PI, 0); g.lineTo(r * .66, r * .8); for (let i = 0; i < 3; i++) g.quadraticCurveTo(r * (.66 - .44 * i - .11), r * 1.12, r * (.66 - .44 * i - .22), r * .8), g.quadraticCurveTo(r * (.66 - .44 * i - .33), r * .5, r * (.66 - .44 * (i + 1)), r * .8); g.fill(); g.globalCompositeOperation = 'destination-out'; g.globalAlpha = 1; both(s => { g.beginPath(); g.ellipse(s * r * .24, -r * .18, r * .1, r * .15, 0, 0, 7); g.fill(); }); });
const lamplet = stamp((g, r) => { g.beginPath(); g.moveTo(-r, r * .1); g.quadraticCurveTo(0, r * .5, r, r * .1); g.quadraticCurveTo(r * .55, r * .95, 0, r * .95); g.quadraticCurveTo(-r * .55, r * .95, -r, r * .1); g.fill(); g.beginPath(); g.moveTo(0, -r); g.bezierCurveTo(r * .5, -r * .3, r * .3, r * .1, 0, r * .12); g.bezierCurveTo(-r * .3, r * .1, -r * .5, -r * .3, 0, -r); g.fill(); });
const four = stamp((g, r) => { g.beginPath(); g.moveTo(0, -r); for (const [x, y] of [[1, 0], [0, 1], [-1, 0], [0, -1]]) g.quadraticCurveTo(0, 0, x * r, y * r); g.fill(); }), stars = (g, x, y) => { four(g, x, y, 15); four(g, x + 21, y - 17, 7); };
const tincan = stamp((g, r) => { g.beginPath(); g.roundRect(-r * .56, -r * .74, r * 1.12, r * 1.36, r * .1); g.fill(); g.lineWidth = r * .1; g.lineCap = 'round'; g.beginPath(); g.moveTo(0, r * .62); g.bezierCurveTo(0, r * 1.05, -r * .5, r * 1.15, -r * .85, r * .95); g.stroke(); g.globalCompositeOperation = 'destination-out'; g.globalAlpha = .75; [-.5, .32].forEach(y => g.fillRect(-r * .56, r * y, r * 1.12, r * .08)); });
const prize = stamp((g, r) => { for (const s of [-1, 1]) { g.beginPath(); g.moveTo(s * r * .06, r * .2); g.lineTo(s * r * .62, r * 1.18); g.lineTo(s * r * .3, r * 1.02); g.lineTo(s * r * .06, r * 1.22); g.fill(); } g.beginPath(); for (let i = 0; i <= 120; i++) { const a = i / 120 * PI * 2, k = r * (.72 + .06 * Math.cos(a * 12)); g.lineTo(Math.sin(a) * k, -r * .25 + Math.cos(a) * k); } g.fill(); g.globalCompositeOperation = 'destination-out'; g.globalAlpha = .8; g.lineWidth = r * .1; g.beginPath(); g.arc(0, -r * .25, r * .4, 0, 7); g.stroke(); });
const lines = (g, step, width, turn = 0) => { g.save(); if (turn) { g.translate(256, 256); g.rotate(turn); g.translate(-256, -256); } for (let x = -step * 2; x < 512 + step * 4; x += step) g.fillRect(x - width / 2, -300, width, 1200); g.restore(); };
export const PAPERS = {
  launch: { paper: '#0c8f63', ribbon: ['gold', 'gold'], mark: '#6fe0b4', print: spread((g, x, y) => bars(g, x, y, 1.5)), inside: '#0a6b4b' },
  winter: { paper: '#7ea6ea', ribbon: ['silver', 'silver'], mark: '#ffffff', print: spread((g, x, y, n) => flake(g, x, y, n % 3 ? 20 : 34, n)), inside: '#5f86cf', snow: true },
  lunar: { paper: '#c8232f', ribbon: ['gold', 'gold'], mark: '#f8c86a', print: spread((g, x, y) => lantern(g, x, y, 26), 132), inside: '#8f1620' },
  spring: { paper: '#f8b2c9', ribbon: ['#7fc79a', 'gloss'], mark: '#ffffff', print: spread((g, x, y, n) => petal(g, x, y, n % 2 ? 20 : 30, n)), inside: '#e58aa9' },
  newyear: { paper: '#17181f', ribbon: ['gold', 'gold'], mark: '#f0c766', print: spread((g, x, y, n) => n % 2 ? burst(g, x, y, 19) : burst(g, x, y, 36, .2)), inside: '#2b2c37' },
  valentine: { paper: '#ee6f8d', ribbon: ['#ffffff', 'gloss'], mark: '#ffd9e2', print: spread((g, x, y, n) => heart(g, x, y, n % 2 ? 15 : 25, n % 3 * .3 - .3)), inside: '#c94c6d' },
  patrick: { paper: '#fbf6e6', ribbon: ['#2a9a52', 'gloss'], mark: '#3fae63', print: spread((g, x, y, n) => clover(g, x, y, n % 2 ? 19 : 29, n % 4 * .35)), inside: '#dfd8c0' },
  earth: { paper: '#c9a679', ribbon: ['#4e9a4c', 'gloss'], mark: '#4f7d3f', print: spread((g, x, y, n) => sprig(g, x, y, n % 2 ? 22 : 31, n % 4 * .4 - .6)), inside: '#a5845a' },
  market: { paper: '#26324a', ribbon: ['#c22f36', 'gloss'], mark: '#8fa1c2', print: (g) => lines(g, 32, 2.6), inside: '#182033' },
  summer: { paper: '#ffd34e', ribbon: ['#ff6b57', 'gloss'], mark: '#fff6cf', print: spread((g, x, y, n) => sunny(g, x, y, n % 2 ? 22 : 33, n * .3)), inside: '#e2ab2b' },
  july: { paper: '#2b4fa3', ribbon: ['#d92b3c', 'gloss'], mark: '#ffffff', print: spread((g, x, y, n) => star5(g, x, y, n % 2 ? 15 : 24, n % 4 * .2 - .3)), inside: '#1e3a7d' },
  fall: { paper: '#c7632b', ribbon: ['#f7e7c6', 'gloss'], mark: '#f7bd78', print: spread((g, x, y, n) => maple(g, x, y, n % 2 ? 22 : 33, n % 5 * .5 - 1)), inside: '#94441a' },
  moon: { paper: '#33448c', ribbon: ['#f2c25b', 'satin'], mark: '#ffe9ad', print: spread((g, x, y, n) => n % 2 ? stars(g, x, y) : moonface(g, x, y, 29)), inside: '#243168' },
  halloween: { paper: '#5e3d92', ribbon: ['#ff8b25', 'gloss'], mark: '#f1e9ff', print: spread((g, x, y, n) => ghost(g, x, y, n % 2 ? 19 : 28, n % 3 * .2 - .2)), inside: '#41286b' },
  diwali: { paper: '#b01e62', ribbon: ['gold', 'gold'], mark: '#ffcb63', print: spread((g, x, y, n) => n % 2 ? stars(g, x, y) : lamplet(g, x, y, 28)), inside: '#7f1245' },
  thanks: { paper: '#8d3b2a', ribbon: ['#e3ab4a', 'satin'], mark: '#f0cf9c', print: (g) => { g.globalAlpha = .26; lines(g, 85.33, 30); lines(g, 85.33, 30, PI / 2); g.globalAlpha = .7; lines(g, 85.33, 3); lines(g, 85.33, 3, PI / 2); }, inside: '#642617' },
  friend: { paper: '#fdf1dc', ribbon: ['#e5484d', 'gloss'], mark: '#f0a08f', print: spread((g, x, y, n) => n % 2 ? heart(g, x, y, 15, .2) : tincan(g, x, y, 30, .5)), inside: '#e6d3b3' },
  ribbon: { paper: '#d5e4ff', ribbon: ['#2b62d9', 'satin'], mark: '#8fb2f5', print: spread((g, x, y, n) => n % 2 ? stars(g, x, y) : prize(g, x, y, 25, (n % 3 - 1) * .16)), inside: '#b4cbf5' },
  board: { paper: '#f3b430', ribbon: ['#0b8f63', 'gloss'], mark: '#fff0bd', print: spread((g, x, y, n) => cup(g, x, y, n % 2 ? 24 : 30)), inside: '#c98412' },
  team: { paper: '#f6f3ec', ribbon: ['#20242c', 'gloss'], mark: '#d9d3c5', print: spread((g, x, y) => bars(g, x, y, 1.35)), inside: '#dcd6c9' }
};

// ---- the box, 1 wide. Its near walls are a layer of their own, so things can rise out from behind them. ----
const W = 1, H = .76, T = .035, R = .17;
function box(kind) {
  const P = PAPERS[kind], paper = mat(P.paper, 'vinyl', { roughness: .62, clearcoat: .22, clearcoatRoughness: .45, envMapIntensity: .62 }), rib = mat(...P.ribbon), print = decalMat(canvasTex(`wrap-${kind}`, 512, 512, (g) => { g.fillStyle = g.strokeStyle = P.mark; g.globalAlpha = .8; P.print(g); }), { roughness: .5 }), inside = mat(P.inside, 'soft');
  const face = (w, h, pos, rot) => { const m = mesh(new THREE.PlaneGeometry(w, h), print, pos, rot), uv = m.geometry.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setY(i, uv.getY(i) * h / w); m.castShadow = false; return m; };
  const wall = (turn, seen) => at(group(mesh(rbox(W, H, T, .012), paper, [0, H / 2, W / 2 - T / 2]), mesh(new THREE.PlaneGeometry(W - T * 2, H - .02), inside, [0, H / 2, W / 2 - T - .001], [0, PI, 0]), seen && [face(W - .03, H - .03, [0, H / 2, W / 2 + .0008]), mesh(rbox(R, H + .004, .016, .005), rib, [0, H / 2, W / 2 + .004])]), null, [0, turn, 0]);
  const near = group(wall(0, true), wall(-PI / 2, true)), far = group(wall(PI), wall(PI / 2), mesh(rbox(W - T, T, W - T, .01), inside, [0, T / 2, 0]), at(mesh(new THREE.PlaneGeometry(W - T * 2, W - T * 2), mat('#ffe9a6', 'glow', { emissiveIntensity: .95 }), null, [-PI / 2, 0, 0]), [0, H * .6, 0]));
  const LW = W + .085, LH = .2, lid = group(mesh(rbox(LW, LH, LW, .022), paper, [0, LH / 2, 0]), face(LW - .05, LW - .05, [0, LH + .0012, 0], [-PI / 2, 0, 0]), [0, -PI / 2].map(a => at(group(face(LW - .04, LH - .035, [0, LH / 2, LW / 2 + .0012]), mesh(rbox(R, LH + .006, .016, .005), rib, [0, LH / 2, LW / 2 + .004])), null, [0, a, 0])),
    mesh(rbox(R, .014, LW + .014, .005), rib, [0, LH + .004, 0]), mesh(rbox(LW + .014, .014, R, .005), rib, [0, LH + .004, 0]), at(bow(rib), [0, LH + .02, 0], [0, YAW, 0]), P.snow && snowcap(LW, LH));
  lid.position.y = H - .03; return { near, far, lid };
}
// Four loops leaning toward the viewer, a knot and two tails.
function bow(m) {
  const loop = (L, h, w) => mesh(sheet((u, v) => { const a = u * PI, s = Math.max(0, Math.sin(a)), k = (v - .5) * 2; return [L * (1 - Math.cos(2 * a)) / 2, h * Math.sin(2 * a) * Math.sqrt(s) * .62 * (1 - .1 * k * k), k * w * (.22 + .78 * s ** .7)]; }, .012, 90, 26), m);
  const tail = (s) => mesh(sheet((u, v) => { const k = (v - .5) * (.12 + .06 * u); return [s * (.04 + .36 * u) + k * .75 * s, .05 + .07 * Math.sin(u * PI) - .05 * u, .05 + .36 * u - k]; }, .009, 40, 14), m);
  return group([[0, .5, .42, .125, .98, .42], [PI, .5, .42, .125, .98, .42], [.42, .36, .32, .1, .5, .86], [PI - .42, .36, .32, .1, .5, .86]].map(([a, L, h, w, lean, lift]) => at(group(at(group(at(loop(L, h, w), null, [Math.sign(Math.cos(a)) * lean, 0, 0])), null, [0, 0, lift])), [0, .06, 0], [0, a, 0])), mesh(squ(.092, .08, .088, 2.4), m, [0, .085, .03]), both(tail));
}
function snowcap(w, h) {
  const r = rnd(5), snow = mat('#ffffff', 'soft'), e = w / 2, L = [];
  for (const side of [0, 1]) for (let i = 0; i <= 11; i++) { const t = lerp(-e, e, i / 11), k = .062 + .03 * r(); if (Math.abs(t) < R * .6) continue; L.push(at(mesh(squ(k * 1.15, k * (.75 + .35 * r()), k * .8, 2.2, 22, 16), snow), side ? [-e + .012, h + .002, t] : [t, h + .002, e - .012])); }
  return group(L);
}

// ---- the Coin: a raised rim, a pressed-in face and three rising bars on both sides ----
export function coin(r = .5, seg = 96) {
  const h = r * .2, gold = mat('gold', 'gold'), face = mat('#ffc438', 'satin'), dark = mat('#8f5207', 'satin');
  const body = lathe([[0, -h * .28], [r * .79, -h * .28, .006], [r * .82, -h * .5, .012], [r * .965, -h * .5, .012], [r, -h * .4, .01], [r, h * .4, .01], [r * .965, h * .5, .012], [r * .82, h * .5, .012], [r * .79, h * .28, .006], [0, h * .28]], seg);
  return group(at(mesh(body, gold), null, [PI / 2, 0, 0]), mesh(many(rbox(r * .034, r * .03, h * .72, r * .008), Array.from({ length: 80 }, (_, i) => { const a = i / 80 * PI * 2, p = [Math.sin(a), Math.cos(a), 0]; return [p.map(x => x * r * .996), p, 1, [0, 0, 1]]; })), gold),
    both(s => at(group(mesh(new THREE.CircleGeometry(r * .785, 64), face, [0, 0, h * .285]), [[-.34, .32], [0, .56], [.34, .82]].map(([x, k]) => mesh(rbox(r * .2, r * k, h * .3, r * .045), dark, [x * r, (k / 2 - .41) * r, h * .34]))), null, [0, s > 0 ? 0 : PI, 0])));
}
function pile() {   // one coin up front, more behind it
  const r = rnd(9), flat = (x, y, z, k = 1) => at(coin(.3 * k, 64), [x, y, z], [PI / 2 + (r() - .5) * .05, 0, r() * 6]), stack = (x, z, n, k) => Array.from({ length: n }, (_, i) => flat(x + (r() - .5) * .03, .035 + i * .062 * k, z + (r() - .5) * .03, k));
  return group(stack(-.42, -.28, 6, 1), stack(.4, -.34, 9, 1), stack(.02, -.5, 12, 1), stack(.66, .06, 3, .94), at(coin(.42), [-.02, .4, .12], [-.14, -.34, .1]), flat(-.6, .03, .2, .92), at(coin(.24, 64), [.36, .22, .3], [-.2, .32, -.22]), flat(.18, .028, .5, .8), at(coin(.2, 64), [-.42, .16, .42], [-1.1, .3, .4]));
}

// ---- pictures ----
const YAW = -.56, PITCH = .36;
function draw(parts, size, { yaw = YAW, pitch = PITCH, y = .62, half = .93, cx = 0, cy = 0 } = {}) {
  const { r, scene, cam } = stillStage(size), g = group(parts); scene.background = null; scene.add(g); aim(cam, yaw, pitch, y, cx, cy, half); r.toneMappingExposure = 1; r.render(scene, cam); const out = shrink(r.domElement, size); scene.remove(g); return out;
}
// Two friends on one tin-can phone. The one on the left is mirrored, so both hold their can on the inside, and the string between
// them makes a heart. For the "Bring a friend" window.
function duo(w, h) {
  const { r, scene, cam } = stillStage(w, h), { p } = THINGS.hand.can_phone, can = { s: 'canphone', p: { ...p, bare: true } };
  const foo = (look, side) => { const f = build({ ...DEFAULT_AVATAR, ...look, hand: can }), g = group(f); if (side < 0) f.scale.x = -1; g.position.x = side * 1.52; g.rotation.y = -side * .3; g.updateMatrixWorld(true); return g; };
  const pair = [foo({ eyes: 'happy', top: 'hoodie_lilac', bottom: 'jeans_blue', hat: 'bucket_sand' }, -1), foo({ top: 'overalls_mustard', bottom: 'jeans_blue', shoes: 'hightop_mustard', hat: 'beanie_emerald' }, 1)];
  const [a, b] = pair.map(f => f.getObjectByName('string').getWorldPosition(new THREE.Vector3())), S = .0165, k = .2, mid = [(a.x + b.x) / 2, Math.min(a.y, b.y) - .27, Math.max(a.z, b.z)], V = (x, y, z = mid[2]) => new THREE.Vector3(x, y, z);
  const lobes = Array.from({ length: 41 }, (_, i) => { const t = PI + i / 40 * PI * 2; return V(mid[0] - 16 * Math.sin(t) ** 3 / 17 * k, mid[1] + (13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t) + 17) / 17 * k, mid[2] + (i / 40 - .5) * .03); });
  const path = new THREE.CatmullRomCurve3([a, V(lerp(a.x, mid[0], .3), lerp(a.y, mid[1], .72), lerp(a.z, mid[2], .5)), V(mid[0] - k * .7, mid[1] - .012), ...lobes, V(mid[0] + k * .7, mid[1] - .012), V(lerp(b.x, mid[0], .3), lerp(b.y, mid[1], .72), lerp(b.z, mid[2], .5)), b]);
  const all = group(pair, mesh(new THREE.TubeGeometry(path, 420, S, 12), mat(p.c, 'soft')));
  scene.background = null; scene.add(all); aim(cam, 0, .05, 1.06, 0, 0, 1.24); r.toneMappingExposure = 1; r.render(scene, cam); const out = shrink(r.domElement, w, h); scene.remove(all); return out;
}
// What a gift can hold (season_gifts, friend_grant, ribbon_grant and firsts_grant in the database), big enough for the reveal. A scene is shown with Foo standing in it.
const ITEMS = LIST.filter(i => i.unlock.type === 'season' || ['can_phone', 'blue_ribbon', 'headlamp'].includes(i.id)).map(i => [i.slot, i.id]);
// The blue ribbon is drawn alone, close up, because the leaderboard shows it too.
export const PICTURES = {
  ...Object.fromEntries(ITEMS.map(([slot, id]) => [`item-${slot}-${id}`, () => slot === 'scene' ? drawStill({ ...DEFAULT_AVATAR, scene: id }, { size: 512, view: 'full', solid: true }) : itemPicture(slot, id, 512)])),
  'item-neck-blue_ribbon': () => draw([NECK.rosette(THINGS.neck.blue_ribbon.p)], 400, { yaw: .12, pitch: .02, y: .72, half: .235, cx: .13 }),
  ...Object.fromEntries(Object.keys(PAPERS).flatMap(k => [
    [`${k}-s`, () => { const b = box(k); return draw([b.far, b.near, b.lid], 160); }], [k, () => { const b = box(k); return draw([b.far, b.near, b.lid], 640); }], [`${k}-open`, () => { const b = box(k); return draw([b.far, b.near], 640); }],
    [`${k}-front`, () => { const b = box(k); return draw([b.near], 640); }], [`${k}-lid`, () => { const b = box(k); return draw([b.lid], 640); }]])),
  'coin-s': () => draw([at(coin(), [0, 0, 0], [-.1, -.42, .06])], 128, { yaw: 0, pitch: 0, y: 0, half: .56 }),
  coin: () => draw([at(coin(), [0, 0, 0], [-.1, -.42, .06])], 480, { yaw: 0, pitch: 0, y: 0, half: .56 }),
  duo: () => duo(1080, 560),
  coins: () => draw([pile()], 640, { yaw: 0, pitch: .3, y: .37, half: 1.0, cx: .02 }),
  spin: () => { const n = 16, s = 192, c = document.createElement('canvas'); c.width = s * n; c.height = s; const g = c.getContext('2d'); for (let i = 0; i < n; i++) g.drawImage(draw([at(coin(), [0, 0, 0], [0, i / n * PI, 0])], s, { yaw: 0, pitch: .08, y: 0, half: .55 }), i * s, 0); return c; }
};
