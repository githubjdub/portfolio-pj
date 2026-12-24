// Motion for live views: falling snow, rain, sparks, steam and parts that bob or drift. A picture never uses any of this.
//   moves(part, fn)   fn(t, e, dt) runs before every live frame; e eases from 0 to 1 at the start, so a picture can fade into it.
//   sprites(...)      many small soft shapes that face the viewer, moved by the graphics chip.
import { THREE, clock, clamp, lerp } from './core.js';

// The view being built. Makers of single items look here, since they are not handed a view: `live` is only on while a moving view asks.
export const now = { live: false, wide: 1, view: new THREE.Vector4(512, 1, 0, 0) };
export const building = (V, fn) => { const was = { ...now }; Object.assign(now, V); try { return fn(); } finally { Object.assign(now, was); } };
export const movers = (...roots) => { const out = []; for (const r of roots) r?.traverse(o => { if (o.userData.live) out.push(o); }); return out; };
export const tick = (list, t, e, dt) => { for (const o of list) o.userData.live.call(o, t, e, dt); };

const rnd = (seed) => { let s = seed; return () => (s = (s * 16807) % 2147483647) / 2147483647; };
const mod = (a, n) => ((a % n) + n) % n;
const step = (a, b, v) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };

// ---- parts -----------------------------------------------------------------------------------
export const moves = (o, fn) => { o.userData.live = fn; return o; };
// Runs with the part's own resting place, read when it first moves (by then it has been put where it belongs).
const from = (o, fn) => { let p, r, k; return moves(o, (t, e, dt) => { if (!p) { p = o.position.clone(); r = o.rotation.clone(); k = o.scale.clone(); } fn(p, r, k, t, e, dt); }); };
// Floats in place.
export const bob = (o, { y = .02, x = 0, tilt = 0, s = 1, ph = 0 } = {}) => from(o, (p, r, k, t, e) => {
  o.position.set(p.x + e * x * Math.sin(t * s * .7 + ph * 1.3), p.y + e * y * Math.sin(t * s + ph), p.z); o.rotation.z = r.z + e * tilt * Math.sin(t * s * .8 + ph);
});
// Swings from its own origin, like something hanging or growing.
export const swing = (o, { z = .05, x = 0, s = 1, ph = 0 } = {}) => from(o, (p, r, k, t, e) => { o.rotation.z = r.z + e * z * (Math.sin(t * s + ph) + .35 * Math.sin(t * s * 2.3 + ph * 2)); o.rotation.x = r.x + e * x * Math.sin(t * s * 1.2 + ph); });
export const pulse = (o, { a = .2, s = 2, ph = 0 } = {}) => from(o, (p, r, k, t, e) => { o.scale.copy(k).multiplyScalar(1 + e * a * Math.sin(t * s + ph)); });
// A light that breathes like a fire does.
export const flicker = (l, a = .22, ph = 0) => { let base; return moves(l, (t, e) => { base ??= l.intensity; l.intensity = base * (1 + e * a * (.55 * Math.sin(t * 7.3 + ph) + .3 * Math.sin(t * 12.9 + ph * 2) + .25 * Math.sin(t * 3.1 + ph))); }); };
// Travels up or down for good: out of the picture on one side, back in on the other. `edge` lets it shrink away at the ends, `wob` makes it wobble like a bubble.
export const travel = (o, { v = -.2, lo = -.4, hi = 2.7, sway = .03, spin = [0, 0, 0], edge = 0, wob = 0, ph = 0 } = {}) => from(o, (p, r, k, t, e) => {
  const y = lo + mod(p.y - lo + v * t, hi - lo), q = edge ? step(lo, lo + edge, y) * step(hi, hi - edge, y) : 1;
  o.position.set(p.x + e * sway * Math.sin(t * .9 + ph), y, p.z); o.rotation.set(r.x + spin[0] * t, r.y + spin[1] * t, r.z + spin[2] * t); o.scale.copy(k).multiplyScalar(Math.max(.001, q)); if (wob) { const s = e * wob * Math.sin(t * 2.6 + ph); o.scale.x *= 1 + s; o.scale.y *= 1 - s; }
});

// One model, many copies, drawn together. `spots` are [position, rotation, size, color?]; `fly(i, spot, t, e, put)` moves each one.
const E0 = new THREE.Euler(), Q0 = new THREE.Quaternion(), P0 = new THREE.Vector3(), S0 = new THREE.Vector3(), M0 = new THREE.Matrix4();
export function swarm(model, spots, fly = null) {
  const parts = []; model.updateMatrixWorld(true); model.traverse(m => m.isMesh && parts.push([m.geometry.clone().applyMatrix4(m.matrixWorld), m.material]));
  const g = new THREE.Group(), all = parts.map(([geo, material]) => { const m = new THREE.InstancedMesh(geo, material, spots.length); m.castShadow = false; m.receiveShadow = !material.transparent; m.frustumCulled = false; m.renderOrder = material.transparent ? 2 : 0; g.add(m); return m; });
  const put = (i, x, y, z, rx, ry, rz, k) => { M0.compose(P0.set(x, y, z), Q0.setFromEuler(E0.set(rx, ry, rz)), S0.setScalar(Math.max(k, .0001))); for (const m of all) m.setMatrixAt(i, M0); };
  spots.forEach(([p, r = [0, 0, 0], k = 1, c], i) => { put(i, ...p, ...r, k); if (c) all.forEach(m => m.setColorAt(i, new THREE.Color(c))); });
  return fly ? moves(g, (t, e) => { spots.forEach((s, i) => fly(i, s, t, e, put)); for (const m of all) m.instanceMatrix.needsUpdate = true; }) : g;
}
// The usual flight for a swarm: down (or up) for good, turning and swaying a little.
export const streaming = ({ v = -.25, vary = .4, lo = -.4, hi = 2.8, sway = .05, turn = 1, edge = 0 } = {}) => (i, [p, r = [0, 0, 0], k = 1], t, e, put) => {
  const a = Math.sin(i * 12.9898) * 43758.5453, q = a - Math.floor(a), y = lo + mod(p[1] - lo + v * (1 + (q - .5) * 2 * vary) * t, hi - lo), f = edge ? step(lo, lo + edge, y) * step(hi, hi - edge, y) : 1;
  put(i, p[0] + e * sway * Math.sin(t * (.7 + q * .6) + i), y, p[2], r[0] + turn * t * (.5 + q), r[1] + turn * t * (.9 - q * .5), r[2] + turn * t * .3 * (q - .5), k * f);
};

// ---- sprites ---------------------------------------------------------------------------------
const QUAD = new THREE.PlaneGeometry(2, 2);
// `fill(i)` gives a copy eight numbers, `a` and `b`. `move` sets its place P, half size S, turn R and strength A; `look` its color.
// Paint sprites lie on the backdrop and use its measure (512 high, y down); the others live in the scene.
const VERT = (move, paint) => `attribute vec4 a, b; uniform float t, on; uniform vec4 view; varying vec2 c; varying float A; varying vec4 B;
  float h1(float x) { return fract(sin(x * 91.17) * 43758.5453); }
  void main() { c = position.xy; A = 1.; B = b; vec3 P = a.xyz; vec2 S = vec2(1.); float R = 0.; ${move}
    vec2 turned = vec2(c.x * S.x * cos(R) - c.y * S.y * sin(R), c.x * S.x * sin(R) + c.y * S.y * cos(R));
    ${paint ? 'gl_Position = vec4(((P.x + turned.x) / view.x * 2. - 1.) * view.y, 1. - (P.y - turned.y) / 256., .99998, 1.);' : 'vec4 m = modelViewMatrix * vec4(P, 1.); m.xy += turned; gl_Position = projectionMatrix * m;'} }`;
export function sprites(n, fill, { move, look, paint = false, add = false, order = 0, colors = {}, view }) {
  const g = new THREE.InstancedBufferGeometry(), a = new Float32Array(n * 4), b = new Float32Array(n * 4); g.index = QUAD.index; g.setAttribute('position', QUAD.attributes.position);
  for (let i = 0; i < n; i++) { const [p, q = [0, 0, 0, 0]] = fill(i); a.set(p, i * 4); b.set(q, i * 4); }
  g.setAttribute('a', new THREE.InstancedBufferAttribute(a, 4)); g.setAttribute('b', new THREE.InstancedBufferAttribute(b, 4)); g.instanceCount = n;
  g.boundingBox = new THREE.Box3();   // empty: steam and sparks take up no room when a figure is measured, or arms would reach around them
  const names = Object.keys(colors), m = new THREE.Mesh(g, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: add ? THREE.AdditiveBlending : THREE.NormalBlending,
    uniforms: { ...clock, view: { value: view }, ...Object.fromEntries(names.map(k => [k, { value: new THREE.Color(colors[k]).convertLinearToSRGB() }])) }, vertexShader: VERT(move, paint),
    fragmentShader: `uniform float t, on; ${names.length ? `uniform vec3 ${names.join(', ')};` : ''} varying vec2 c; varying float A; varying vec4 B; void main() { float d = length(c); vec4 o = vec4(1.); ${look} o.a *= A; if (o.a < .004) discard; gl_FragColor = o; }` }));
  m.frustumCulled = false; m.castShadow = m.receiveShadow = false; m.renderOrder = order; m.userData.noframe = true; return m;
}
const SOFT = (c = 'vec3(1.)') => `o = vec4(${c}, smoothstep(1., .5, d));`, GLOW = (c) => `o = vec4(${c}, pow(max(0., 1. - d), 2.2));`;

// What scenes ask for. `V` is the view they are in: { view, wide } (wide: how much more than the square picture it shows across).
export const FX = {
  // The flakes painted in the picture, now falling. Bigger ones are nearer, so they fall faster.
  flakes: (V, { spots, low, w, x0 = 0, y0 = 0, v = 1 }) => sprites(spots.length, i => { const [x, y, r, a] = spots[i]; return [[x, y, r, a], [i * 1.7, low, w, x0]]; }, { ...V, paint: true, order: -20, look: SOFT(),
    move: `float v = (8. + a.z * 7.5) * ${v.toFixed(2)}, y = mod(a.y + t * v, b.y); S = vec2(a.z); P.y = y + ${y0.toFixed(1)}; P.x = mod(a.x + t * (2. + a.z * 1.3) * ${v.toFixed(2)} + on * a.z * 2.6 * sin(t * .8 + b.x), b.z) + b.w; P.z = 0.; A = a.w * mix(1., smoothstep(b.y, b.y - 34., y) * smoothstep(0., 12., y), on);` }),
  // Snow around Foo, some of it in front.
  snow: (V, { n = 34, seed = 5, size = 1 } = {}) => { const r = rnd(seed); return sprites(Math.round(n * V.wide), () => [[(r() - .5) * 3 * V.wide, r() * 3.3, -1.2 + r() * 2.3, .0085 + r() * r() * .021], [r() * 6.28, .16 + r() * .2, 3 * V.wide, r()]], { ...V, order: 6, look: SOFT(),
    move: `float y = mod(a.y - t * (b.y + a.w * 6.), 3.3); P.y = y - .35; P.x = mod(a.x + t * .035 + b.z * .5 + .09 * sin(t * .7 + b.x) + .03 * sin(t * 1.9 + b.x * 3.), b.z) - b.z * .5; S = vec2(a.w * ${size.toFixed(2)}); A = on * (.72 + .28 * b.w) * smoothstep(0., .3, y) * smoothstep(3.3, 2.9, y);` }); },
  // Some of the painted stars sparkle now and then.
  twinkle: (V, { spots, color = '#ffffff' }) => sprites(spots.length, i => { const [x, y, k] = spots[i]; return [[x, y, 0, k], [i * 2.1, .5 + (i * .37) % .7, 0, 0]]; }, { ...V, paint: true, add: true, order: -30, colors: { ink: color },
    move: 'float s = pow(max(0., sin(t * b.y + b.x)), 9.); S = vec2(a.w * (3. + 3. * s)); A = on * s;', look: 'float q = max(0., 1. - abs(c.x) * 7.) * max(0., 1. - abs(c.y)) + max(0., 1. - abs(c.y) * 7.) * max(0., 1. - abs(c.x)); o = vec4(ink, .9 * q + pow(max(0., 1. - d * 2.2), 2.));' }),
  // One falls every so often.
  shooting: (V, { every = 9, w }) => sprites(2, i => [[i * .5 + .31, .1 + i * .13, 0, 0], [i * every * .55, every, w, 0]], { ...V, paint: true, add: true, order: -28,
    move: 'float c0 = t + b.x, n = floor(c0 / b.y), q = mod(c0, b.y) / .95, h = h1(n + a.x); P = vec3(b.z * (.12 + .7 * h) + q * 150., 26. + 120. * h1(n * 3. + a.y) + q * 58., 0.); R = -.369; S = vec2(46., 1.7); A = on * step(q, 1.) * sin(3.1416 * clamp(q, 0., 1.));', look: 'o = vec4(1., 1., 1., pow(c.x * .5 + .5, 2.4) * (1. - abs(c.y)));' }),
  // Lights far away and out of focus. They drift and breathe.
  bokeh: (V, { spots, rise = 4 }) => { const m = sprites(spots.length, i => { const [x, y, r, , a] = spots[i]; return [[x, y, r, a], [0, 0, 0, i * 1.9]]; }, { ...V, paint: true, order: -25, move: `S = vec2(a.z); P.z = 0.; P.y = mod(a.y + 40. - on * t * ${rise.toFixed(1)}, 592.) - 40.; P.x += on * 7. * sin(t * .23 + b.w); A = a.w * (1. + on * .4 * sin(t * .8 + b.w)); B.xyz = ink;`,
    look: 'o = vec4(B.xyz, d < .62 ? mix(1., .8, d / .62) : mix(.8, 0., (d - .62) / .38));' }), g = m.geometry, ink = new Float32Array(spots.length * 3), c = new THREE.Color(); spots.forEach((s, i) => { c.set(s[3]).convertLinearToSRGB(); ink.set([c.r, c.g, c.b], i * 3); }); g.setAttribute('ink', new THREE.InstancedBufferAttribute(ink, 3)); m.material.vertexShader = `attribute vec3 ink; ${m.material.vertexShader}`; return m; },
  // Light catching small waves.
  glints: (V, { spots, color = '#ffffff', slide = 10 }) => sprites(spots.length, i => { const [x, y, rx, ry, a] = spots[i]; return [[x, y, rx, ry], [a, i * 2.3, .7 + (i * .61) % 1.1, 0]]; }, { ...V, paint: true, order: -26, colors: { ink: color },
    move: `S = a.zw; P.z = 0.; P.x += on * ${slide.toFixed(1)} * sin(t * .35 + b.y * .3); float s = .5 + .5 * sin(t * b.z + b.y); S.x *= mix(1., .45 + .75 * s, on); A = b.x * mix(1., .25 + 1.05 * s, on);`, look: 'o = vec4(ink, smoothstep(1., .72, d));' }),
  // Rain on a window: beads that wait, then run. `box` is the glass (top, width, height); `panes` and `bar` are where its frame crosses.
  rain: (V, { spots, box: [y, w, h], panes, bar }) => { const m = sprites(spots.length, i => { const [X, Y, L, k, a, x] = spots[i]; return [[X - x, Y, L, k], [a, i * 1.31, .6 + (i * .73) % 1, x]]; }, { ...V, paint: true, order: -24,
    move: `float T = t * b.z * .55 + b.y, n = floor(T), q = fract(T), run = n + smoothstep(.35, .95, q), y = mod(a.y - ${y.toFixed(1)} + on * run * 46., ${h.toFixed(1)}); float fast = on * smoothstep(.35, .6, q) * smoothstep(.98, .7, q); S = vec2(a.w * 1.9, a.z * .5 + 3. + 9. * fast); P = vec3(a.x, y + S.y, 0.); A = b.x; B = vec4(P.xy, S); P.x += b.w; P.y += ${y.toFixed(1)};`,
    look: `vec2 g = B.xy + vec2(c.x * B.z, -c.y * B.w); float line = smoothstep(1., .1, abs(c.x) * 1.9) * smoothstep(1., -1., c.y) * .62, bead = smoothstep(1.1, .7, length(vec2(c.x * B.z, (c.y + 1.) * B.w - 3.4) / vec2(2.5, 3.4))); o = vec4(.95, .98, 1., max(line, bead));
      if (g.x < 0. || g.x > ${w.toFixed(1)} || g.y < 0. || g.y > ${h.toFixed(1)}) discard; ${panes.map(p => `if (abs(g.x - ${p.toFixed(1)}) < 5.) discard;`).join(' ')} if (g.y > ${bar.toFixed(1)} && g.y < ${(bar + 9).toFixed(1)}) discard;` }); return m; },
  // Paper lanterns far away, on their way up.
  lanterns: (V, { spots, w, low }) => sprites(spots.length, i => { const [x, y, k] = spots[i]; return [[x, y, k, 0], [i * 1.7, low, w, 0]]; }, { ...V, paint: true, order: -24,
    move: 'float y = mod(a.y - on * t * (2.2 + a.z * 1.3), b.y); P = vec3(mod(a.x + on * (t * 1.4 + 5. * sin(t * .4 + b.x)), b.z), y, 0.); S = vec2(a.z * 4.); A = (1. + on * .14 * sin(t * 5. + b.x * 3.)) * mix(1., smoothstep(b.y, b.y - 60., y) * smoothstep(0., 24., y), on);',
    look: 'vec2 q = abs(c) - vec2(.155, .2) + .1; float s = length(max(q, 0.)) - .1; float body = smoothstep(.02, -.02, s), halo = pow(max(0., 1. - d), 2.) * .55; o = vec4(mix(vec3(1., .7, .36), vec3(1., .83, .55), body), max(body * .96, halo));' }),
  // Fireworks far away: a spark climbs, opens and fades, and the next one goes off nearby. `water` is where they are mirrored, if anywhere.
  fireworks: (V, { spots, rays = 46, water = 0 }) => { const n = rays * spots.length, c = new THREE.Color(), ink = new Float32Array(n * 3), m = sprites(n, i => { const [x, y, r, c1, c2] = spots[Math.floor(i / rays)], j = i % rays, inner = j % 3 === 2, up = j === 0; c.set(inner ? c2 : c1).convertLinearToSRGB(); ink.set([c.r, c.g, c.b], i * 3);
    return [[x, y, up ? -1 : j * 2.39996, r * (inner ? .62 : 1) * (.92 + .12 * Math.abs(Math.sin(j * 5.1)))], [Math.floor(i / rays) * .37 + .16, .22 + .035 * (Math.floor(i / rays) % 3), r, j]]; }, { ...V, paint: true, add: true, order: water ? -23 : -27,
    move: `float T = t * b.y + b.x, n = floor(T), q = fract(T), f = clamp((q - .16) / .78, 0., 1.), g = 1. - pow(1. - f, 3.4); vec2 C = a.xy + vec2(30. * (h1(n + b.x * 7.) - .5), 40. * (h1(n * 3. + b.x) - .5)), d = vec2(cos(a.z), sin(a.z)); B.xyz = ink;
      if (a.z < 0.) { float u = clamp(q / .16, 0., 1.); P = vec3(C.x + 5. * sin(q * 60.), mix(C.y + b.z * 3.2, C.y, 1. - pow(1. - u, 2.)), 0.); S = vec2(1.5, 7. * (1. - u) + 1.5); A = on * step(q, .16) * .9; }
      else { float tip = a.w * g, tail = tip * mix(.22, .97, smoothstep(.15, 1., f)); P = vec3(C + d * (tip + tail) * .5 + vec2(0., b.z * .26 * f * f), 0.); S = vec2((tip - tail) * .5 + 1.9, 1.9); R = atan(-d.y, d.x); A = on * step(.16, q) * smoothstep(1., .5, f) * (1. - .3 * smoothstep(.4, .7, f) * (.5 + .5 * sin(t * 31. + b.w * 4.))); } B.w = S.x / S.y;
      ${water ? `P.y = ${water.toFixed(1)} + (${water.toFixed(1)} - P.y) * .62; P.x += 3. * sin(P.y * .35 + t * 2.); R = -R; A *= .34 * step(${water.toFixed(1)}, P.y);` : ''}`,
    look: 'float line = smoothstep(1., .25, abs(c.y) * 1.7) * smoothstep(-1., .7, c.x) * step((c.x - 1.) * B.w, -1.), head = smoothstep(1., .45, length(vec2((c.x - 1.) * B.w + 1., c.y))); o = vec4(mix(B.xyz, vec3(1.), .7 * head), max(line * .95, head));' }); m.geometry.setAttribute('ink', new THREE.InstancedBufferAttribute(ink, 3)); m.material.vertexShader = `attribute vec3 ink; ${m.material.vertexShader}`; return m; },
  // Lights going on and off in far windows.
  windows: (V, { spots }) => { const m = sprites(spots.length, i => { const [x, y] = spots[i]; return [[x, y, 0, 0], [i * 7.31, 0, 0, 0]]; }, { ...V, paint: true, order: -25, move: 'P = vec3(a.x + 2.3, a.y + 3.5, 0.); S = vec2(3., 4.2); float n = t * .13 + b.x, k = floor(n); A = on * mix(step(.5, h1(k)), step(.5, h1(k + 1.)), smoothstep(.9, 1., fract(n))); B.xyz = ink;', look: 'o = vec4(B.xyz, 1.);' }), ink = new Float32Array(spots.length * 3), c = new THREE.Color();
    spots.forEach((s, i) => { c.set(s[2]).convertLinearToSRGB(); ink.set([c.r, c.g, c.b], i * 3); }); m.geometry.setAttribute('ink', new THREE.InstancedBufferAttribute(ink, 3)); m.material.vertexShader = `attribute vec3 ink; ${m.material.vertexShader}`; return m; },
  // Lines running toward the viewer on a grid floor.
  gridlines: (V, { y0, y1, w, color }) => sprites(11, i => [[i, 0, 0, 0], [y0, y1, w, 0]], { ...V, paint: true, order: -24, colors: { ink: color }, move: 'float q = (a.x - 1. + fract(on * t * .42)) / 9.; P = vec3(b.z * .5, b.x + (b.y - b.x) * q * abs(q), 0.); S = vec2(b.z * .5, .7 + .6 * max(q, 0.)); A = .85 * smoothstep(-.02, .1, q);', look: 'o = vec4(ink, 1.);' }),
  // Sparks from a fire at `at`.
  embers: (V, { at: [x, y, z], r = .12, h = .9, n = 16, size = 1, seed = 3 }) => { const q = rnd(seed); return sprites(n, () => [[x + (q() - .5) * 2 * r, y, z + (q() - .5) * r, .0045 + q() * .0065], [q() * 6.28, .22 + q() * .28, q(), h * (.55 + q() * .6)]], { ...V, add: true, order: 7,
    move: `float q = fract(t * b.y + b.z); P.y += q * b.w; P.x += (.05 * sin(q * 9. + b.x) + .03 * sin(t * 3. + b.x * 2.)) * q * 1.6; P.z += .04 * sin(q * 7. + b.x * 3.); S = vec2(a.w * ${(size * 2.4).toFixed(2)} * (1. - .6 * q)); A = on * smoothstep(0., .08, q) * (1. - q) * (.75 + .25 * sin(t * 17. + b.x * 9.)); B.x = q;`,
    look: 'o = vec4(mix(vec3(1., .86, .5), vec3(1., .36, .1), B.x), smoothstep(.45, .1, d) + .4 * pow(max(0., 1. - d), 2.));' }); },
  // Warm light around a flame or a lamp.
  glow: (V, { spots, a = .4, wave = 1, order = 5, speed = 1 }) => { const m = sprites(spots.length, i => { const [x, y, z, s] = spots[i]; return [[x, y, z, s], [i * 2.4, 0, 0, 0]]; }, { ...V, add: true, order, move: `S = vec2(a.w); A = on * ${a.toFixed(3)} * (1. + ${(.32 * wave).toFixed(3)} * sin(t * ${(6.1 * speed).toFixed(2)} + b.x) + ${(.2 * wave).toFixed(3)} * sin(t * ${(2.7 * speed).toFixed(2)} + b.x * 2.)); B.xyz = ink;`, look: GLOW('B.xyz') }), ink = new Float32Array(spots.length * 3), c = new THREE.Color();
    spots.forEach((s, i) => { c.set(s[4] || '#ffb45a').convertLinearToSRGB(); ink.set([c.r, c.g, c.b], i * 3); }); m.geometry.setAttribute('ink', new THREE.InstancedBufferAttribute(ink, 3)); m.material.vertexShader = `attribute vec3 ink; ${m.material.vertexShader}`; return m; },
  // Steam, or smoke from a chimney: soft puffs that rise, grow and thin out.
  steam: (V, { at: [x, y, z], r = .06, h = .5, n = 7, size = .07, grow = 2.2, a = .5, v = .16, lean = .05, color = '#ffffff', seed = 9, order = 4 }) => { const q = rnd(seed); return sprites(n, i => [[x + (q() - .5) * 2 * r, y, z + (q() - .5) * r, size * (.7 + q() * .6)], [q() * 6.28, v * (.8 + q() * .4), i / n, h]], { ...V, order, colors: { ink: color },
    move: `float q = fract(t * b.y + b.z); P.y += q * b.w; P.x += ${lean.toFixed(3)} * q * q + .045 * q * sin(t * .9 + b.x + q * 4.); S = vec2(a.w * mix(.6, ${grow.toFixed(2)}, q)); A = on * ${a.toFixed(3)} * smoothstep(0., .16, q) * pow(1. - q, 1.3);`, look: 'o = vec4(ink, pow(max(0., 1. - d), 1.5));' }); },
  // Specks in the light.
  dust: (V, { n = 26, box: [x, y, z, w, h, d] = [0, 1.1, -.3, 2.8, 2.2, 1.6], color = '#ffe6b8', size = .008, seed = 4, a = .55 }) => { const q = rnd(seed); return sprites(Math.round(n * V.wide), () => [[(q() - .5) * w * V.wide + x, (q() - .5) * h + y, (q() - .5) * d + z, size * (.6 + q() * .9)], [q() * 6.28, .3 + q() * .5, q(), 0]], { ...V, add: true, order: 6, colors: { ink: color },
    move: `P += vec3(.12 * sin(t * b.y * .6 + b.x), .1 * sin(t * b.y * .45 + b.x * 2.) + .05 * sin(t * .3 + b.x), .1 * cos(t * b.y * .5 + b.x)); S = vec2(a.w); A = on * ${a.toFixed(2)} * (.35 + .65 * pow(.5 + .5 * sin(t * b.y * 1.7 + b.x * 5.), 2.));`, look: GLOW('ink') }); }
};
// A painted layer behind everything, which may shift or shimmer. `motion` works on `u` (the place in the picture, 0 to 1, y down) and `k` (how
// strongly it shows); it can use t, on, X (sideways from the middle, 1 = as wide as the square picture) and W (how many of those fit across).
export function layer(tex, motion, order, view) {
  const g = new THREE.PlaneGeometry(2, 2), m = new THREE.Mesh(g, new THREE.ShaderMaterial({ transparent: true, premultipliedAlpha: true, depthWrite: false, uniforms: { ...clock, view: { value: view }, map: { value: tex } },
    vertexShader: 'uniform vec4 view; varying vec2 v; void main() { v = vec2(uv.x, 1. - uv.y); gl_Position = vec4(position.x * view.y, position.y, .99999, 1.); }',
    fragmentShader: `uniform sampler2D map; uniform vec4 view; uniform float t, on; varying vec2 v; void main() { vec2 u = v; float k = 1., W = view.x / 512., X = (v.x - .5) * W; ${motion || ''} gl_FragColor = texture2D(map, vec2(u.x, 1. - u.y)) * k; }` }));
  m.frustumCulled = false; m.renderOrder = order; m.userData.noframe = true; return m;
}
export { rnd, mod, lerp };
