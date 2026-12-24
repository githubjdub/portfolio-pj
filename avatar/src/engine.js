// Puts a figure together from a saved avatar, lights it, and renders it: a still picture or a live 3D view.
import { THREE, clock, mat, mesh, group, at, ballGeo, squ, ball, disc, canvasTex, shade, lerp, clamp } from './core.js';
import { FX, layer, building, movers, tick } from './live.js';
import * as B from './body.js';
import { HATS, HAT_KEEPS_HAIR, HAT_HIDES_HAIR, LOW_RIM, ON_EARS, WIDE, tuck } from './hats.js';
import { EYEWEAR } from './eyewear.js';
import { TOPS, BULK } from './tops.js';
import { BOTTOMS, SHOES, BARE_LEGS, BARE_FEET, TALL, foot } from './legs.js';
import { NECK } from './neck.js';
import { BACKS } from './back.js';
import { HANDS, HOLD } from './held.js';
import { SCENES } from './scenes.js';
import { CRITTERS, CLOSE } from './pets.js';
import { ITEMS, SKINS, HAIR_COLORS, DEFAULT_AVATAR, gripOf, normalize, seenFromBehind } from './catalog.js';

const MAKERS = { hat: HATS, eyewear: EYEWEAR, neck: NECK, top: TOPS, bottom: BOTTOMS, shoes: SHOES, hand: HANDS, back: BACKS, pet: CRITTERS, scene: SCENES };
const pick = (slot, v) => { const it = typeof v === 'object' ? v : ITEMS[slot]?.[v]; return it && MAKERS[slot][it.s] ? it : null; };
const make = (slot, v, ...a) => { const it = pick(slot, v); return it ? MAKERS[slot][it.s](it.p || {}, ...a) : null; };

// Builds the whole figure. Returns the group plus the parts that move.
// `portrait` brings a held item forward, where a head-and-shoulders picture can show all of it.
export function build(cfg, { portrait = false } = {}) {
  const root = group(), skin = SKINS[cfg.skin] || SKINS[0], hair = HAIR_COLORS[cfg.hairColor] || HAIR_COLORS[0], hat = pick('hat', cfg.hat);
  B.setInk(skin.ink || '#14171c', skin.lip || skin.ink);
  const c = { skin: skin.c, hair, hairInk: shade(hair, .8), eye: '#3a7d5f', accent: hat?.s === 'bow' ? hat.p.a : '#10b981' };   // a tie in the hair matches the bow
  const sm = mat(skin.c, 'skin'), inHand = pick('hand', cfg.hand), grip = inHand && { pose: 'out', lean: 0, ...HOLD[inHand.s] };
  const hides = hat && HAT_HIDES_HAIR.has(hat.s), pressed = Boolean(hat && !HAT_KEEPS_HAIR.has(hat.s));
  const single = gripOf(cfg) === 'one', held1 = grip?.pose === 'hug', hug = held1 && !single, carried = grip?.pose === 'carry', up = portrait && grip && !carried;
  const hairRoom = !hides && WIDE[cfg.hair] || 0, room = grip && !carried ? Math.max(hat && WIDE[hat.s] || 0, hairRoom + (hairRoom && ON_EARS.has(hat?.s) ? .07 : 0)) : 0;
  const petItem = pick('pet', cfg.pet), both = inHand && pick('hand', cfg.hand2), close = petItem && !portrait && !((hug || both) && CLOSE[petItem.s]?.perch) ? CLOSE[petItem.s] : null, petX = close ? close.x + (close.up ? Math.max(hairRoom, hides && WIDE[hat.s] || 0) * (close.perch ? .7 : 1) : 0) : 0;
  const ring = hat?.s === 'space' ? .1 : 0, umb = room * 1.25 + .24;   // a space helmet's collar sticks out over the chest; an umbrella's pole clears the brim of a hat
  let top = pick('top', cfg.top) || pick('top', DEFAULT_AVATAR.top);
  if (top.s === 'blank' && cfg.neck) top = { ...top, p: { ...top.p, b: top.p.a } };   // no logo poking out from behind a necklace
  Object.assign(B.wear, { bulk: BULK[top.s] || 0, top: top.s, eyes: pick('eyewear', cfg.eyewear)?.s, neck: pick('neck', cfg.neck)?.s, back: pick('back', cfg.back)?.s, pet: petItem && !close && !portrait });
  let pose = !grip ? 'rest' : held1 && single ? (portrait ? B.cup(.84, .62 + ring) : B.cup(.68, .42 + ring)) : hug ? (portrait ? B.hug(grip.w, .84, .62 + ring) : B.hug(grip.w, .64, .43 + (grip.front || 0) * .3 + ring)) : grip.over ? B.reachFront(umb)
    : up ? B.armPts(-1, grip.pose === 'near' ? 'near' : 'show').map(([x, y, z], i) => [x - (grip.pose === 'near' ? [0, .04, .12, .17][i] : 0), y + (grip.raise || 0) * [0, 0, .5, 1][i], z])
    : grip.pose === 'near' ? B.reachFront(room) : room ? B.reachPast(grip.pose === 'lamp' ? 'lamp' : 'out', room + (grip.wide || 0)) : grip.pose;
  if (close && !hug && (close.pat || close.perch)) pose = B.withRight(pose, close.pat ? B.restOn(petX, close.pat, close.z + close.reach) : [[.235, .92, .01], [.42, .8, .06], [petX - .12, .72, .16], [petX, .8, .25]]);

  // Something in each hand: one arm each, and things held at the chest move apart until they don't touch.
  const floats = (it) => HOLD[it.s]?.pose === 'near';   // balloons and umbrellas get the side where they stay over the head and in the picture
  const pair = both && (floats(both) && !floats(inHand) ? [both, inHand] : [inHand, both]).map((it, n) => {
    const g = { pose: 'out', lean: 0, ...HOLD[it.s] }, chest = g.pose === 'hug', o = { it, g, chest, side: n ? 1 : -1, out: 0 };
    if (chest) { o.held = group(make('hand', it)); const b = new THREE.Box3().setFromObject(o.held), k = portrait ? .9 : 1; o.low = b.min.y * k; o.front = b.max.z * k; o.wide = (b.max.x - b.min.x) * k; o.inner = (n ? -b.min.x : b.max.x) * k - (.345 - g.w * k); }   // how far it reaches past the middle
    return o;
  });
  if (pair) {
    const [a, b] = pair; if (a.chest && b.chest) { const d = Math.min(.4, Math.max(0, a.inner + b.inner + .035)); a.out = d * b.wide / (a.wide + b.wide); b.out = d - a.out; }
    for (const o of pair) {
      const { g } = o, near = g.pose === 'near', free = g.pose !== 'carry';
      if (o.chest) { const [y, z] = portrait ? [.84, .62 + ring] : [.68, .42 + ring]; o.at = [-.345 - o.out + g.w * (portrait ? .9 : 1), y + (g.y || 0) + .03, z + .02]; }
      o.pts = g.under ? B.cradle(o.at[0] + .07, o.at[1] + o.low + .035, o.at[2] + o.front - .015) : o.chest ? (portrait ? B.cup(.84, .62 + ring, o.out) : B.cup(.68, .42 + ring, o.out)) : g.over ? B.reachFront(umb) : portrait && free ? B.armPts(-1, near ? 'near' : 'show').map(([x, y, z], i) => [x - (near ? [0, .04, .12, .17][i] : 0), y + (g.raise || 0) * [0, 0, .5, 1][i], z])
        : near ? B.reachFront(room) : B.armPts(-1, room && free ? B.reachPast(g.pose === 'lamp' ? 'lamp' : 'out', room + (g.wide || 0)) : g.pose);
    }
    pose = B.withRight(pair[0].pts, B.mirror(pair[1].pts));
  }

  const eyes = (B.EYES[cfg.eyes] || B.EYES.classic), eyeG = group(eyes.make(c));
  const locks = hides ? null : (B.HAIR[cfg.hair] || B.HAIR.none).make(c, pressed);
  if (hat && LOW_RIM.has(hat.s)) tuck(locks);
  const head = group(
    mesh(B.shell(() => 0, 80, 56), sm), B.both(s => mesh(squ(.075, .095, .06, 2.2), sm, [s * .625, -.06, -.02])),
    eyeG, (B.MOUTHS[cfg.mouth] || B.MOUTHS.smile).make(c), (B.EXTRAS[cfg.extra] || B.EXTRAS.none).make(c), (B.FACIAL[cfg.facial] || B.FACIAL.none).make(c),
    locks, make('hat', hat, { style: cfg.hair, hair: locks }), make('eyewear', cfg.eyewear));
  head.position.y = B.HEAD_Y;

  const bottom = pick('bottom', cfg.bottom) || pick('bottom', DEFAULT_AVATAR.bottom);
  const bare = group(at(mesh(ballGeo((d, q) => { B.torsoAt(d, q); if (q.y < .05) q.y = .05 + (q.y - .05) * .2; }, 44, 26), sm), [0, B.BODY_Y, 0]), B.both(s => { const po = B.armOf(s, pose); return group(B.sleeve(s, po, 1, 0, sm), mesh(ball(.093), sm, B.armPts(s, po)[3])); }));
  const behind = make('back', cfg.back, pose), torso = group(make('top', top, pose), make('neck', cfg.neck), behind, bare);
  if (B.wear.pet && /tail$/.test(B.wear.back)) behind.scale.x = -1;   // a tail curls away from the pet
  const shod = pick('shoes', cfg.shoes) || pick('shoes', DEFAULT_AVATAR.shoes), pants = group(make('bottom', bottom, { tuck: TALL[shod.s] })), shoes = group(make('shoes', shod));
  const shins = group(BARE_LEGS.has(bottom.s) && B.both(s => B.leg(s, 0, sm, .1)), BARE_FEET.has(shod.s) && B.both(s => foot(s, sm))), legs = group(pants, shoes, shins);
  let over = null;
  if (pair) { const top = Math.min(new THREE.Box3().setFromObject(head).max.y, 2.85); for (const { it, g, chest, side, held, pts, at: spot } of pair) {
    const h = pts[3], show = portrait && !g.over && g.pose !== 'carry'; B.wear.side = side; const part = held || group(make('hand', it, g.over ? top - h[1] : undefined)); B.wear.side = -1; if (g.over) over = part;
    torso.add(chest ? at(part, [-side * spot[0], spot[1], spot[2]], [0, 0, 0], portrait ? .9 : 1) : at(part, [-side * h[0], h[1] + .015, h[2] + (show ? .075 : .035)], [0, 0, -side * g.lean], show ? g.small || .8 : 1));
    if (side > 0 && (g.pose === 'near' || g.flip)) part.scale.x *= -1;
  } }
  const held = pair ? null : make('hand', cfg.hand, grip?.over ? Math.min(new THREE.Box3().setFromObject(head).max.y, 2.85) - B.armPts(-1, pose)[3][1] : undefined);
  if (held) { const h = B.armPts(-1, pose)[3]; torso.add(held1 ? at(group(held), [hug ? 0 : h[0] + grip.w * (portrait ? .9 : 1), h[1] + (grip.y || 0) + .03, h[2] + .02], [0, 0, 0], portrait ? .9 : 1) : at(group(held), [h[0], h[1] + .015, h[2] + (up && !grip.over ? .075 : .035)], [0, 0, grip.lean], up && !grip.over ? grip.small || .8 : 1)); }
  const pet = make('pet', cfg.pet), lift = pick('shoes', cfg.shoes)?.s === 'skate' ? .05 : 0;
  root.add(head, torso, legs); root.position.y = lift;
  if (pet) { const pg = group(pet); pg.scale.setScalar(.95); root.add(pg); root.userData.pet = pg; pg.position.set(.92, 0, .18); pg.rotation.y = -.3;
    if (close) { pg.position.set(petX, close.y || 0, close.z); pg.rotation.set(0, close.turn, close.tilt); if (close.size) pg.scale.setScalar(close.size); }
    pg.userData = { y: pg.position.y, turn: pg.rotation.y, hop: !close ? .035 : close.up && !close.perch ? .05 : 0, sway: !close ? .14 : .05 }; }
  Object.assign(root.userData, { head, torso, legs, bare, pants, shoes, shins, eyes: eyes.still ? null : eyeG, held: Boolean(held || pair), freeSide: !pair && (held1 || carried), full: Boolean(pair), over: over || (grip?.over ? held : null) });
  const spin = []; root.traverse(o => { if (o.userData.spin || o.userData.spinZ) spin.push(o); }); root.userData.spinners = spin;
  return root;
}
export function dispose(o) {
  o.traverse(m => { if (m.isMesh) { m.dispose?.(); m.geometry.dispose(); if (!m.material.userData.shared && !m.material.map) m.material.dispose(); } });
}

// ---------------------------------------------------------------------------------------------
// Light
// ---------------------------------------------------------------------------------------------
function studio(renderer) {   // what shiny things reflect: a bright ceiling, a darker horizon and a warm floor, with soft boxes in front
  const s = new THREE.Scene();
  s.add(new THREE.Mesh(new THREE.SphereGeometry(20, 32, 24), new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, vertexShader: 'varying vec3 d; void main() { d = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
    fragmentShader: 'varying vec3 d; void main() { float y = normalize(d).y; vec3 c = mix(vec3(.86, .75, .66), vec3(.3, .29, .31), smoothstep(-.7, -.02, y)); c = mix(c, vec3(.58, .61, .67), smoothstep(.0, .45, y)); gl_FragColor = vec4(c, 1.); }' })));
  const box = (w, h, i, pos) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(i, i, i), side: THREE.DoubleSide })); m.position.set(...pos); m.lookAt(0, 0, 0); s.add(m); };
  box(5, 5, 7.5, [-5, 5, 5]); box(2.4, 7, 4, [7, 1.5, 3]); box(9, 5, 3.6, [0, 8, -1]); box(3, 6, 4, [-5, 1, -6]); box(4, 6, 4, [5, 2, -6]); box(7, 1.1, 1.5, [0, .9, 9]);
  const pm = new THREE.PMREMGenerator(renderer), rt = pm.fromScene(s, .03); pm.dispose();
  return rt.texture;
}
class Stage {
  constructor(canvas, { shadow = 1024, ...opts } = {}) {
    const r = this.r = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, ...opts });
    r.toneMapping = THREE.NeutralToneMapping; r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFShadowMap;
    const s = this.scene = new THREE.Scene(); s.environment = studio(r); s.environmentIntensity = .72;
    const key = new THREE.DirectionalLight('#fff4e6', 2.1); key.position.set(-2.4, 4.6, 4.2); key.target.position.set(0, 1.1, 0); key.castShadow = true;
    key.shadow.mapSize.set(shadow, shadow); key.shadow.radius = 4; key.shadow.normalBias = .02; key.shadow.bias = -.0004;
    Object.assign(key.shadow.camera, { left: -2, right: 2, top: 2.3, bottom: -1.9, near: 1, far: 12 });
    const rim = new THREE.DirectionalLight('#e2f5ff', 1.6); rim.position.set(3, 3, -4); rim.target.position.set(0, 1.2, 0);
    this.bounce = new THREE.HemisphereLight('#f4f8ff', '#ffe9d8', .62);   // light coming back up off the floor: it takes on the colour of the scene
    s.add(key, key.target, rim, rim.target, this.bounce);
    this.cam = new THREE.PerspectiveCamera(15, 1, .1, 60); this.view = new THREE.Vector4(512, 1, 0, 0); this.wide = 1; this.layers = []; this.paint = [];
  }
  // `air` leaves the standard backdrop see-through: the page puts its own light or dark color there (--mist in src/styles.css).
  // `live` lets it move. `wide` paints more to both sides instead of stretching, for a picture much wider than tall.
  setScene(v, air = false, { live = false, wide = false } = {}) {
    for (const o of [this.props, ...this.layers]) if (o) { this.scene.remove(o); dispose(o); }
    for (const t of this.paint) t.dispose(); this.paint = []; this.layers = []; this.props = null;
    const it = pick('scene', v) || pick('scene', DEFAULT_AVATAR.scene), d = SCENES[it.s](it.p || {}), V = { live, wide: wide ? PAINT_WIDE : 1, view: this.view }, w = 512 * V.wide;
    this.air = air && it === pick('scene', DEFAULT_AVATAR.scene); this.wide = V.wide; this.fit();
    if (!live || this.air || !d.draw) { this.scene.background = this.air ? null : canvasTex(`sky|${it.s}|${JSON.stringify(it.p || {})}|${wide}`, w * (wide ? 1.5 : 2), wide ? 768 : 1024, (g, W) => { g.scale(W / w, W / w); backdrop(d, g, w, { cut: () => g, fx() {} }); }); this.crop(); }
    else {   // from back to front: painted layers, and moving parts between them
      this.scene.background = null; const q = wide ? clamp(this.r.domElement.height / 512, 1, 1.5) : 2, add = (o) => { o.renderOrder = this.layers.length - 100; this.layers.push(o); this.scene.add(o); };
      const cut = (motion, k = 1) => { const c = document.createElement('canvas'), g = c.getContext('2d'); c.width = Math.round(w * q * k); c.height = Math.round(512 * q * k); g.scale(c.width / w, c.height / 512); const t = new THREE.CanvasTexture(c); t.premultiplyAlpha = true; t.generateMipmaps = false; t.minFilter = THREE.LinearFilter; this.paint.push(t); add(layer(t, motion, 0, this.view)); return g; };
      backdrop(d, cut(), w, { live, cut, fx: (kind, data) => { if (!data.spots || data.spots.length) add(FX[kind](V, data)); } });
    }
    this.sceneInfo = d; this.bounce.groundColor.set(d.floor).lerp(new THREE.Color('#fff0e4'), .45);
    if (d.make) { this.props = d.make(V); this.props.traverse(m => { m.castShadow = false; }); this.scene.add(this.props); }
  }
  end() { dispose(this.scene); for (const t of this.paint) t.dispose(); this.r.dispose(); this.r.forceContextLoss?.(); }
  // A wide backdrop keeps its shape: a narrower view shows less of its sides.
  fit() { this.view.set(512 * this.wide, this.wide > 1 ? Math.max(1, this.wide / this.cam.aspect) : 1, 0, 0); this.crop(); }
  crop() { const b = this.scene.background, k = this.view.y; if (b?.isTexture) { b.repeat.set(1 / k, 1); b.offset.set((1 - 1 / k) / 2, 0); } }
}
const PAINT_WIDE = 1890 / 512;   // as wide as a member's banner (48:13)
function backdrop(d, g, w, L) {
  const h = 512; g.save(); if (d.radial) g.scale(w / 512, 1);
  const q = d.radial ? g.createRadialGradient(256, h * .42, 0, 256, h * .42, h * .78) : g.createLinearGradient(0, 0, 0, h * .8);
  d.sky.forEach((c, i) => q.addColorStop(i / (d.sky.length - 1), c)); g.fillStyle = q; g.fillRect(0, 0, d.radial ? 512 : w, h); g.restore(); d.draw?.(g, w, h, L);
}
// Bounds of some parts as the camera sees them, so a picture can be framed around them.
function viewBox(parts, cam) {
  const box = new THREE.Box3(), v = new THREE.Vector3(), inv = new THREE.Matrix4().copy(cam.matrixWorld).invert();
  for (const o of parts) { o.updateWorldMatrix(true, true); o.traverse(m => {
    if (!m.isMesh || m.userData.noframe) return; const P = m.geometry.attributes.position, step = Math.max(1, Math.floor(P.count / 240));
    for (let i = 0; i < P.count; i += step) box.expandByPoint(v.fromBufferAttribute(P, i).applyMatrix4(m.matrixWorld).applyMatrix4(inv));
  }); }
  return box;
}
const FAR = 9;
function aim(cam, yaw, pitch, y, cx, cy, half) {   // look at height y, then slide sideways / up and zoom to `half`
  cam.position.set(Math.sin(yaw) * Math.cos(pitch) * FAR, y + Math.sin(pitch) * FAR, Math.cos(yaw) * Math.cos(pitch) * FAR); cam.lookAt(0, y, 0);
  cam.fov = 2 * Math.atan(half / FAR) * 180 / Math.PI; cam.updateMatrixWorld();
  const e = cam.matrixWorld.elements; cam.position.x += e[0] * cx + e[4] * cy; cam.position.y += e[1] * cx + e[5] * cy; cam.position.z += e[2] * cx + e[6] * cy;
  cam.updateMatrixWorld(); cam.updateProjectionMatrix();
}
// Head and shoulders. Tall hats, wings and pigtails zoom it out a little; the shoulders always stay at the bottom edge.
function frameBust(fig, cam, yaw) {
  aim(cam, yaw, .02, B.HEAD_Y, 0, 0, 1); const b = viewBox([fig.userData.head, fig.userData.over].filter(Boolean), cam);
  const cx = clamp((b.min.x + b.max.x) / 2, -.1, .1), half = Math.max((clamp(b.max.y, .56, 1.4) + 1) / 2, Math.min(Math.max(b.max.x - cx, cx - b.min.x) + .015, fig.userData.over ? 1.12 : 1.24)); aim(cam, yaw, .02, B.HEAD_Y, cx, half - .88, half);
}
// Frames exactly these parts, with a margin.
function frameParts(parts, cam, yaw, pitch, margin = 1.1, least = .2) {
  aim(cam, yaw, pitch, 1, 0, 0, 1); const b = viewBox(parts, cam), w = (b.max.x - b.min.x) / 2, h = (b.max.y - b.min.y) / 2;
  aim(cam, yaw, pitch, 1, (b.min.x + b.max.x) / 2, (b.min.y + b.max.y) / 2, Math.max(w, h, least) * margin);
}
const FULL = { y: 1.0, half: 1.23 };
// The whole figure on its podium; pulled back when something tall is worn.
function frameFull(cam, { yaw = 0, zoom = 1, top = 2.15, side = 0, aspect = 1 } = {}) {
  const extra = Math.max(0, top - 2.12) / 2, z = clamp((zoom - 1) / 1.2, 0, 1), half = Math.max((FULL.half + extra) / Math.min(1, aspect * 1.02), (side + .05) / aspect) / zoom;
  aim(cam, yaw, .05, lerp(FULL.y + extra, B.HEAD_Y - .02, z), 0, 0, half);
}
// How tall the figure is, and how far anything reaches from its centre line, so nothing gets cut off as it turns.
const reach = (fig) => {
  let top = 0, side = 0; const v = new THREE.Vector3(); fig.updateMatrixWorld(true);
  fig.traverse(m => {
    if (!m.isMesh || m.userData.noframe) return; const P = m.geometry.attributes.position, step = Math.max(1, Math.floor(P.count / 300));
    for (let i = 0; i < P.count; i += step) { v.fromBufferAttribute(P, i).applyMatrix4(m.matrixWorld); top = Math.max(top, v.y); side = Math.max(side, Math.hypot(v.x, v.z)); }
  });
  return { top: Math.min(top + .01, 3.4), side: Math.min(side, 1.6) };
};
function podium({ sceneInfo, air }) {   // frosted glass when the page's own color is behind it
  const disk = mesh(disc(1.18, .1, .035, 96), air ? mat('#9aa7ba', 'soft', { sheen: .35, transparent: true, opacity: .4 }) : mat(sceneInfo.floor, 'soft', { sheen: .35 }), [0, -.055, 0]);
  disk.castShadow = false; if (air) disk.renderOrder = -1; return group(disk);
}

// ---------------------------------------------------------------------------------------------
// Still pictures. One hidden renderer is shared by every avatar on the page.
// ---------------------------------------------------------------------------------------------
let still = null;
const WIDE_FROM = 1.4;   // pictures wider than this get a backdrop painted wide
function shrink(src, w, h = w) { const out = document.createElement('canvas'); out.width = w; out.height = h; const g = out.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(src, 0, 0, w, h); return out; }
function stillStage(w, h = w) {   // drawn at 2x, then scaled down for clean edges
  still ||= new Stage(document.createElement('canvas'), { preserveDrawingBuffer: true });
  if (still.w !== w || still.h !== h) { still.r.setPixelRatio(2); still.r.setSize(w, h, false); still.cam.aspect = w / h; still.w = w; still.h = h; }
  clock.on.value = 0; return still;
}
// `size` is the height; `width` makes it wider or narrower. Yaw is the way Foo faces, as in the live view: a full figure turns
// its held item toward the open side, a head-and-shoulders picture faces the other way. `solid` paints the standard backdrop too.
export function drawStill(cfg, { size = 192, width = size, view = 'bust', yaw = view === 'full' ? -.34 : .34, zoom = 1, clear = false, solid = false, pose = null } = {}) {
  yaw = -yaw; const { r, scene, cam } = stillStage(width, size), a = typeof cfg.hat === 'object' || pose === 'raw' ? cfg : normalize(cfg);
  const fig = build(a, { portrait: view === 'bust' });
  still.setScene(a.scene, !solid, { wide: cam.aspect > WIDE_FROM }); if (still.props) still.props.rotation.y = yaw;   // the scene faces the camera, as it does in the live view
  if (clear) { scene.background = null; if (still.props) still.props.visible = false; }
  let floor = null;
  if (view === 'bust') { if (fig.userData.full && fig.userData.pet) fig.userData.pet.visible = false; else if (fig.userData.pet) { const u = fig.userData, left = !u.held || u.freeSide; u.pet.position.set(left ? -.74 : .44, .8, .5); u.pet.rotation.y = left ? .35 : -.3; u.pet.scale.setScalar(.68); } scene.add(fig); frameBust(fig, cam, yaw); }
  else { scene.add(fig); if (!clear) { floor = podium(still); scene.add(floor); } frameFull(cam, { yaw, ...reach(fig), aspect: cam.aspect, zoom }); }
  r.toneMappingExposure = 1; r.render(scene, cam);
  scene.remove(fig); dispose(fig); if (floor) { scene.remove(floor); dispose(floor); }
  return shrink(r.domElement, width, size);
}
export const snapshot = (cfg, { type = 'image/webp', quality = .9, ...opts } = {}) => new Promise((ok) => drawStill(cfg, opts).toBlob(ok, type, quality));

// One wardrobe item on its own, on a clear background (used by the build script). Returns a canvas.
export function itemPicture(slot, id, size) {
  const { r, scene, cam } = stillStage(size);
  const only = { pet: 1, hand: 1 }[slot], fig = only ? group(make(slot, id)) : build({ ...DEFAULT_AVATAR, [slot]: id }), u = fig.userData;
  still.setScene(slot === 'scene' ? id : null); if (slot !== 'scene') { scene.background = null; if (still.props) still.props.visible = false; }
  scene.add(fig); let floor = null;
  if (only) frameParts([fig], cam, slot === 'pet' ? -.42 : -.3, slot === 'pet' ? .12 : .06, 1.08);
  else if (slot === 'hat') { u.torso.visible = u.legs.visible = false; frameParts([u.head], cam, -.42, .06, 1.1); }
  else if (slot === 'eyewear') { u.torso.visible = u.legs.visible = false; frameParts([u.head], cam, -.3, .02, 1.05); }
  else if (slot === 'scene') { floor = podium(still); scene.add(floor); still.props?.rotation.set(0, .34, 0); frameFull(cam, { yaw: .34 }); }
  else if (slot === 'back') { u.head.visible = u.legs.visible = false; frameParts([u.torso], cam, seenFromBehind('back', id) ? 2.62 : -.32, .1, 1.1); }
  else { u.head.visible = false; if (slot === 'top') u.bare.visible = false; if (slot === 'bottom') u.shoes.visible = u.shins.visible = false; if (slot === 'shoes') u.pants.visible = u.shins.visible = false; if (slot === 'top' || slot === 'neck') u.legs.visible = false; else u.torso.visible = false; frameParts([slot === 'top' || slot === 'neck' ? u.torso : slot === 'shoes' ? u.shoes : u.pants], cam, slot === 'shoes' ? -.6 : -.32, slot === 'shoes' ? .3 : .08, 1.06); }
  r.toneMappingExposure = 1; r.render(scene, cam); const out = shrink(r.domElement, size);
  scene.remove(fig); dispose(fig); if (floor) { scene.remove(floor); dispose(floor); }
  return out;
}
// The picture on each of the wardrobe's tabs: one thing from that part on its own, on a clear background.
const TAB_ITEMS = { new: ['hand', 'present', -.5], hat: ['hat', 'wizard_midnight', -.35], eyewear: ['eyewear', 'hearts_pink', -.22], neck: ['neck', 'scarf_red', -.3], top: ['top', 'hoodie_lilac', -.32], bottom: ['bottom', 'jeans_blue', -.32], shoes: ['shoes', 'hightop_mustard', -.6], hand: ['hand', 'cocoa', -.3], back: ['back', 'pack_emerald', 2.62], pet: ['pet', 'pet_cat_orange', -.42] };
export function tabPicture(id, size) {
  if (id === 'looks') return drawStill({ ...DEFAULT_AVATAR, hat: 'beret_red', eyewear: 'bold_ink', top: 'stripe_navy', neck: 'bandana_red' }, { size, clear: true });
  if (id === 'face') return facePicture('hair', 'tousled', size);
  const { r, scene, cam } = stillStage(size); let part = null;
  if (id === 'scene') { still.setScene('beach'); still.props?.rotation.set(0, .34, 0); frameFull(cam, { yaw: .34 }); }
  else {
    still.setScene(null); scene.background = null; if (still.props) still.props.visible = false;
    if (id === 'outfits') {   // a striped top on a hanger
      const wood = mat('#c98f52', 'plastic'), hook = mat('#d9b25a', 'gold'), y = .98;
      part = group(make('top', 'stripe_navy', 'rest'), mesh(new THREE.TorusGeometry(.075, .018, 14, 40, Math.PI * 1.35), hook, [0, y + .27, 0], [0, 0, -.9]), mesh(new THREE.CylinderGeometry(.018, .018, .12, 14), hook, [0, y + .15, 0]), mesh(new THREE.CapsuleGeometry(.035, .42, 6, 16), wood, [0, y + .06, 0], [0, 0, Math.PI / 2]));
    } else { const [slot, item] = TAB_ITEMS[id]; const it = slot === 'top' || slot === 'back' ? make(slot, item, 'rest') : make(slot, item); part = group(it);
      if (slot === 'eyewear') for (const c of [...it.children]) { const b = new THREE.Box3().setFromObject(c); if (b.max.z - b.min.z > .4) { it.remove(c); dispose(c); } } }   // without the long arms, the front fills the picture
    scene.add(part);
    frameParts([part], cam, TAB_ITEMS[id]?.[2] ?? -.32, id === 'pet' || id === 'shoes' ? .14 : .07, 1.06, .1);
  }
  r.toneMappingExposure = 1; r.render(scene, cam); const out = shrink(r.domElement, size);
  if (part) { scene.remove(part); dispose(part); } return out;
}
// One face or hair choice, drawn on a plain head, for the picker.
export function facePicture(kind, id, size, { skin = 3, hairColor = 1 } = {}) {
  const { r, scene, cam } = stillStage(size);
  still.setScene(null); scene.background = null; if (still.props) still.props.visible = false;
  const fig = build({ ...DEFAULT_AVATAR, skin, hairColor, mouth: 'smile', ...(kind === 'mouth' || kind === 'facial' ? { eyes: 'dot' } : {}), [kind]: id }), u = fig.userData;
  u.torso.visible = u.legs.visible = false; scene.add(fig);
  if (kind === 'hair') frameParts([u.head], cam, -.42, .06, id === 'afro' ? 1.17 : 1.06, .78);   // the afro's curls stand out past its measured shape
  else aim(cam, 0, 0, B.HEAD_Y, 0, { eyes: -.1, mouth: -.25, facial: -.22, extra: -.15 }[kind], { eyes: .42, mouth: .34, facial: .58, extra: .52 }[kind]);
  r.render(scene, cam); const out = shrink(r.domElement, size); scene.remove(fig); dispose(fig); return out;
}

// ---------------------------------------------------------------------------------------------
// Live views. `idle` keeps Foo breathing, blinking and looking about; at t = 0 it stands exactly as in a still picture.
// ---------------------------------------------------------------------------------------------
function idle(fig, t, look, dt, calm = false) {
  const u = fig.userData, b = calm ? 0 : Math.sin(t * 2.1);
  u.head.rotation.set(look[1] * .16 + b * .008, look[0] * .32, calm ? 0 : Math.sin(t * 1.05) * .014); u.head.position.y = B.HEAD_Y + b * .007;
  u.torso.scale.set(1 + b * .004, 1 + b * .006, 1 + b * .008);
  if (u.eyes) { const bl = t % 4.2; u.eyes.scale.y = !calm && bl < .15 ? Math.max(.08, Math.abs(bl - .075) / .075) : 1; u.eyes.position.y = B.EY * (1 - u.eyes.scale.y); }
  if (calm) return;
  if (u.pet) { const q = u.pet.userData; u.pet.position.y = q.y + Math.abs(Math.sin(t * 2.4)) * q.hop; u.pet.rotation.y = q.turn + Math.sin(t * .9) * q.sway; }
  for (const o of u.spinners) { if (o.userData.spin) o.rotation.y += o.userData.spin * dt; else o.rotation.z += o.userData.spinZ * dt; }
}
const liveFigure = (cfg, V) => building({ ...V, live: true }, () => build(cfg));
const ramp = (t) => { const k = clamp(t / 1.6, 0, 1); return k * k * (3 - 2 * k); };   // how much of the motion is on, so a picture wakes up gently

// The wide picture on a member's page, moving. It opens on the same picture drawStill gives, so it can fade in over it.
// onReady() runs once it shows; onStop() if this device can't keep up.
export class Banner {
  constructor(host, cfg, { fps = 30, onReady, onStop } = {}) {
    this.canvas = document.createElement('canvas'); this.canvas.setAttribute('aria-hidden', 'true'); this.canvas.className = 'av-live';
    const dpr = Math.min(devicePixelRatio || 1, 2); this.dpr = dpr; this.gap = 1000 / fps; this.onReady = onReady; this.onStop = onStop; this.t = 0; this.look = [0, 0]; this.aim = [0, 0]; this.on = true; this.seen = true;
    const s = this.stage = new Stage(this.canvas, { powerPreference: 'low-power' }), a = normalize(cfg);
    this.io = new IntersectionObserver(([e]) => { this.seen = e.isIntersecting; this.kick(); }); this.ro = new ResizeObserver(() => this.size());
    this.onVis = () => this.kick(); document.addEventListener('visibilitychange', this.onVis);
    this.follow = (e) => { const b = this.canvas.getBoundingClientRect(); this.aim = e.type === 'pointerleave' ? [0, 0] : [clamp(((e.clientX - b.left) / b.width * 2 - 1) * 1.6, -1, 1), clamp((e.clientY - b.top) / b.height * 2 - 1, -1, 1)]; };
    this.moveTo(host);
    s.setScene(a.scene, true, { live: true, wide: true }); this.fig = liveFigure(a, { wide: 1, view: s.view }); s.scene.add(this.fig, podium(s));
    this.to = reach(this.fig); if (s.props) s.props.rotation.y = .34; this.moving = movers(s.props, this.fig); this.size(true);
    s.r.compileAsync(s.scene, s.cam).catch(() => {}).then(() => { if (this.dead) return; this.ready = true; this.kick(); });
  }
  moveTo(host) {
    if (this.host) { this.io.disconnect(); this.ro.disconnect(); for (const k of ['pointermove', 'pointerleave']) this.host.removeEventListener(k, this.follow); }
    this.host = host; host.appendChild(this.canvas); this.io.observe(this.canvas); this.ro.observe(host); for (const k of ['pointermove', 'pointerleave']) host.addEventListener(k, this.follow, { passive: true });
  }
  size(first) {
    const w = this.host.clientWidth, h = this.host.clientHeight; if (!w || !h || (!first && w === this.w && h === this.h && this.dprNow === this.dpr)) return;
    const { r, cam } = this.stage; this.w = w; this.h = h; this.dprNow = this.dpr; r.setPixelRatio(this.dpr); r.setSize(w, h, false); cam.aspect = w / h; this.stage.fit(); frameFull(cam, { yaw: .34, ...this.to, aspect: cam.aspect }); if (this.ready) this.draw(0);
  }
  play(on = true) { this.on = on; this.last = 0; if (on) this.kick(); }
  kick() { if (!this.raf && !this.dead && this.ready && this.on) this.raf = requestAnimationFrame((n) => this.frame(n)); }
  frame(now) {
    this.raf = 0; if (this.dead || !this.on || !this.seen || document.hidden) { this.last = 0; return; }
    const d = now - (this.last || now - this.gap); if (d < this.gap - 5) return this.kick();
    this.last = now; this.draw(Math.min(.05, d / 1000));
    // Too slow for this device: fewer pixels first, and in the end the still picture.
    this.slow = lerp(this.slow ?? this.gap, d, .06); if (++this.count > 50 && this.slow > this.gap * 1.9) { this.count = 0; this.slow = this.gap; if (this.dpr > 1) { this.dpr = Math.max(1, this.dpr - .5); this.size(); } else if (this.slowBefore) return this.onStop?.(this); else this.slowBefore = true; }
    this.kick();
  }
  draw(dt) {
    const s = this.stage, t = this.t += dt, e = ramp(t), k = 1 - Math.exp(-dt * 5), idleLook = [Math.sin(t * .41) * .42 * e, Math.sin(t * .29) * .22 * e], at = this.aim[0] || this.aim[1] ? this.aim : idleLook;
    this.look[0] = lerp(this.look[0], at[0], k); this.look[1] = lerp(this.look[1], at[1], k); idle(this.fig, t, this.look, dt); tick(this.moving, t, e, dt);
    clock.t.value = t; clock.on.value = e; s.r.render(s.scene, s.cam);
    if (!this.shown) { this.shown = true; this.count = 0; s.r.shadowMap.autoUpdate = false; this.canvas.classList.add('is-on'); this.onReady?.(this); }
  }
  destroy() {
    this.dead = true; cancelAnimationFrame(this.raf); this.io.disconnect(); this.ro.disconnect(); document.removeEventListener('visibilitychange', this.onVis); for (const k of ['pointermove', 'pointerleave']) this.host.removeEventListener(k, this.follow);
    this.stage.end(); this.canvas.remove();
  }
}
// Drag to turn, eyes follow the pointer.
export class Viewer {
  constructor(host, cfg, { zoom = 1, auto = true } = {}) {
    this.host = host; this.canvas = document.createElement('canvas');
    this.canvas.style.cssText = 'width:100%;height:100%;display:block;touch-action:pan-y;cursor:grab;outline:none';
    this.canvas.tabIndex = 0; this.canvas.setAttribute('role', 'img'); this.canvas.setAttribute('aria-label', 'Your avatar in 3D. Drag, or use the left and right arrow keys, to turn it.');
    host.appendChild(this.canvas);
    this.stage = new Stage(this.canvas, { shadow: 2048 });
    this.yaw = -.34; this.vel = 0; this.zoom = zoom; this.look = [0, 0]; this.aim = [0, 0]; this.pop = 0; this.auto = auto;
    this.calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.wire(); const w = host.clientWidth, h = host.clientHeight; if (w && h) this.stage.cam.aspect = w / h; this.set(cfg); this.size();
    this.ro = new ResizeObserver(() => this.size()); this.ro.observe(host);
    this.seen = true; this.io = new IntersectionObserver(([e]) => { this.seen = e.isIntersecting; if (this.seen) this.kick(); }); this.io.observe(host);
    this.onVis = () => this.kick(); document.addEventListener('visibilitychange', this.onVis);
    this.kick();
  }
  wire() {
    const c = this.canvas; let last = null;
    c.addEventListener('pointerdown', (e) => { last = e.clientX; this.drag = true; this.vel = 0; c.setPointerCapture(e.pointerId); c.style.cursor = 'grabbing'; });
    c.addEventListener('pointermove', (e) => {
      const b = c.getBoundingClientRect(); this.aim = [clamp((e.clientX - b.left) / b.width * 2 - 1, -1, 1), clamp((e.clientY - b.top) / b.height * 2 - 1, -1, 1)];
      if (this.drag) { const d = (e.clientX - last) * .011; last = e.clientX; this.yaw += d; this.vel = d; this.touched = true; } this.kick();
    });
    const up = () => { this.drag = false; c.style.cursor = 'grab'; }; c.addEventListener('pointerup', up); c.addEventListener('pointercancel', up);
    c.addEventListener('pointerleave', () => { this.aim = [0, 0]; });
    c.addEventListener('keydown', (e) => { const d = { ArrowLeft: -.3, ArrowRight: .3 }[e.key]; if (d) { e.preventDefault(); this.target = (this.target ?? this.yaw) + d; this.kick(); } });
  }
  size() { const w = this.host.clientWidth, h = this.host.clientHeight; if (!w || !h) return; const { r, cam } = this.stage; r.setPixelRatio(Math.min(devicePixelRatio || 1, 2)); r.setSize(w, h, false); cam.aspect = w / h; this.stage.fit(); if (this.cfg && cam.aspect > WIDE_FROM !== this.wide) this.set(this.cfg); this.kick(); }
  set(cfg, { pop = false } = {}) {
    const a = this.cfg = normalize(cfg), s = this.stage;
    this.wide = this.stage.cam.aspect > WIDE_FROM; const fig = this.calm ? build(a) : liveFigure(a, { wide: 1, view: s.view }), turn = group(fig);
    if (this.turn) { s.scene.remove(this.turn); dispose(this.turn); }
    this.fig = fig; this.turn = turn; s.scene.add(turn); this.to = reach(fig);
    if (a.scene !== this.sceneId || this.wide !== this.painted) { this.sceneId = a.scene; this.painted = this.wide; s.setScene(a.scene, true, { live: !this.calm, wide: this.wide }); if (this.floor) { s.scene.remove(this.floor); dispose(this.floor); } this.floor = podium(s); s.scene.add(this.floor); }
    this.moving = this.calm ? [] : movers(s.props, fig);
    if (pop) this.pop = 1; this.kick();
  }
  turnTo(yaw) { this.target = yaw; this.kick(); }
  setZoom(z) { this.zoomTo = clamp(z, 1, 2.2); this.kick(); }
  kick() { if (!this.raf && !this.dead) this.raf = requestAnimationFrame((t) => this.frame(t)); }
  frame(now) {
    this.raf = 0; if (this.dead || !this.seen || document.hidden) return;
    const dt = Math.min(.05, (now - (this.t0 || now)) / 1000); this.t0 = now; const t = this.t = (this.t || 0) + dt;
    if (this.target != null) { this.yaw = lerp(this.yaw, this.target, 1 - Math.exp(-dt * 7)); if (Math.abs(this.yaw - this.target) < .003) this.target = null; }
    else if (!this.drag) { this.yaw += this.vel; this.vel *= Math.exp(-dt * 5); }
    this.zoom = lerp(this.zoom, this.zoomTo ?? this.zoom, 1 - Math.exp(-dt * 8));
    const sway = this.calm || !this.auto || this.touched ? 0 : Math.sin(t * .55) * .16;
    this.turn.rotation.y = this.yaw + sway;
    const u = this.fig.userData, facing = Math.cos(this.turn.rotation.y) > .1 && !this.drag ? 1 : 0, k = 1 - Math.exp(-dt * 6);
    this.look[0] = lerp(this.look[0], this.aim[0] * facing, k); this.look[1] = lerp(this.look[1], this.aim[1] * facing, k);
    idle(this.fig, t, this.look, dt, this.calm); tick(this.moving, t, ramp(t), dt); clock.t.value = t; clock.on.value = this.calm ? 0 : ramp(t);
    if (this.pop > 0 && !this.calm) { this.pop = Math.max(0, this.pop - dt * 2.4); const q = this.pop, w = Math.sin((1 - q) * Math.PI * 2.5) * q * .09; this.turn.scale.set(1 - w, 1 + w, 1 - w); } else this.turn.scale.setScalar(1);
    const ease = 1 - Math.exp(-dt * 6); this.top = lerp(this.top ?? this.to.top, this.to.top, ease); this.side = lerp(this.side ?? this.to.side, this.to.side, ease);
    frameFull(this.stage.cam, { zoom: this.zoom, top: this.top, side: this.side, aspect: this.stage.cam.aspect });
    this.stage.r.render(this.stage.scene, this.stage.cam);
    this.frames = (this.frames || 0) + 1;
    if (!this.calm || this.drag || Math.abs(this.vel) > .0005 || this.target != null || this.frames < 4 || Math.abs((this.zoomTo ?? this.zoom) - this.zoom) > .002 || Math.abs(this.look[0] - this.aim[0] * facing) > .01) this.kick();
  }
  destroy() {
    this.dead = true; cancelAnimationFrame(this.raf); this.ro.disconnect(); this.io.disconnect(); document.removeEventListener('visibilitychange', this.onVis);
    this.stage.end(); this.canvas.remove();
  }
}
export { MAKERS, THREE, stillStage, aim, shrink };   // the last three are for gifts.js, which draws its pictures with them
export * from './catalog.js';
export const FACE = { hair: B.HAIR, eyes: B.EYES, mouth: B.MOUTHS, facial: B.FACIAL, extra: B.EXTRAS };
