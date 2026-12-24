// Shared building blocks: materials ("finishes") and rounded, toy-like geometry.
import * as THREE from 'three';
export { THREE };

const V3 = THREE.Vector3;
export const lerp = (a, b, t) => a + (b - a) * t;
export const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
export const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };
export const shade = (hex, f) => {
  const c = new THREE.Color(hex);
  const h = {}; c.getHSL(h, THREE.SRGBColorSpace);
  return `#${c.setHSL(h.h, h.s, clamp(h.l * f), THREE.SRGBColorSpace).getHexString()}`;
};

// The time in a live view. `on` is 0 while a picture is drawn, so everything in a picture holds still.
export const clock = { t: { value: 0 }, on: { value: 0 } };

// ---------------------------------------------------------------------------------------------
// Textures drawn in code (no image files)
// ---------------------------------------------------------------------------------------------
const texCache = new Map();
export function canvasTex(key, w, h, draw, { srgb = true, repeat = null } = {}) {
  if (texCache.has(key)) return texCache.get(key);
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(...repeat); }
  texCache.set(key, t);
  return t;
}
// One knit stitch is a plump V. The tile holds two of them side by side, so the yarn can vary a little. `tone` darkens the gaps
// between stitches (it multiplies the colour), the other version is the height of the yarn.
const knitTile = (tone) => canvasTex(tone ? 'knitTone' : 'knitBump', 256, 256, (g, w, h) => {
  g.fillStyle = tone ? '#9d9d9d' : '#000'; g.fillRect(0, 0, w, h);
  const leaf = (x, y, lean, k) => { g.save(); g.translate(x, y); g.rotate(lean); g.scale(1, 2.15);
    const r = g.createRadialGradient(-3 * Math.sign(lean), -4, 2, 0, 0, 34 * k); if (tone) { r.addColorStop(0, '#fff'); r.addColorStop(.62, '#f4f4f4'); r.addColorStop(1, '#a2a2a2'); } else { r.addColorStop(0, '#fff'); r.addColorStop(.55, '#d4d4d4'); r.addColorStop(1, '#2c2c2c'); }
    g.fillStyle = r; g.beginPath(); g.arc(0, 0, 34 * k, 0, 7); g.fill(); g.restore(); };
  for (let row = -1; row < 4; row++) for (let i = 0; i < 2; i++) { const x = i * 128 + 64, y = row * 85.33 + 30, k = 1 + .03 * (i ? -1 : 1); leaf(x - 29, y, -.42, k); leaf(x + 29, y, .42, k); }
}, { srgb: false, repeat: [1, 1] });
const ribTile = (tone) => canvasTex(tone ? 'ribTone' : 'ribBump', 64, 8, (g) => { const q = g.createLinearGradient(0, 0, 64, 0); for (let i = 0; i <= 12; i++) { const t = i / 12, v = Math.pow(Math.sin(Math.PI * t), .6); q.addColorStop(t, `rgb(${[0, 0, 0].map(() => Math.round(tone ? 150 + 105 * v : 255 * v)).join(',')})`); } g.fillStyle = q; g.fillRect(0, 0, 64, 8); }, { srgb: false, repeat: [1, 1] });
const weaveBump = () => canvasTex('weave', 32, 32, (g) => {
  g.fillStyle = '#777'; g.fillRect(0, 0, 32, 32); g.fillStyle = '#aaa'; g.fillRect(0, 0, 16, 16); g.fillRect(16, 16, 16, 16);
}, { srgb: false, repeat: [46, 46] });
const speckle = () => canvasTex('speckle', 128, 128, (g) => {
  g.fillStyle = '#888'; g.fillRect(0, 0, 128, 128);
  let s = 7; const r = () => (s = (s * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 900; i++) { const v = 90 + r() * 120 | 0; g.fillStyle = `rgb(${v},${v},${v})`; g.beginPath(); g.arc(r() * 128, r() * 128, 1 + r() * 2.2, 0, 7); g.fill(); }
}, { srgb: false, repeat: [5, 5] });

// ---------------------------------------------------------------------------------------------
// Finishes. Everything is physically based so the soft-box reflections do the "premium" work.
// ---------------------------------------------------------------------------------------------
const FINISH = {
  skin: { roughness: .5, clearcoat: .34, clearcoatRoughness: .34, sheen: .35, sheenRoughness: .6, sheenTint: .3 },
  vinyl: { roughness: .42, clearcoat: .55, clearcoatRoughness: .28 },
  gloss: { roughness: .16, clearcoat: 1, clearcoatRoughness: .06 },
  matte: { roughness: .78 },
  soft: { roughness: .95, sheen: 1, sheenRoughness: .5, sheenTint: .45 },
  knit: { roughness: .95, sheen: .8, sheenRoughness: .5, sheenTint: .4, yarn: [knitTile, 5, [.074, .058 * 3]] },
  rib: { roughness: .95, sheen: .8, sheenRoughness: .5, sheenTint: .4, yarn: [ribTile, 5, [.036, 1]] },
  weave: { roughness: .85, sheen: .5, sheenRoughness: .5, sheenTint: .35, bump: [weaveBump, .5] },
  plush: { roughness: 1, sheen: .6, sheenRoughness: .5, sheenTint: .4, fur: [.0095, 165, 9] },
  fuzzy: { roughness: 1, sheen: .6, sheenRoughness: .5, sheenTint: .4, fur: [.0155, 125, 13] },
  fluffy: { roughness: 1, sheen: .6, sheenRoughness: .5, sheenTint: .4, fur: [.042, 66, 18] },
  leather: { roughness: .46, clearcoat: .35, clearcoatRoughness: .35, bump: [speckle, .5] },
  metal: { roughness: .22, metalness: 1, envMapIntensity: 1.55 },
  satin: { roughness: .36, metalness: 1, envMapIntensity: 1.5 },
  chrome: { roughness: .06, metalness: 1, envMapIntensity: 1.4 },
  holo: { roughness: .16, metalness: .35, clearcoat: 1, clearcoatRoughness: .05, foil: .8 },
  glass: { roughness: .04, clearcoat: 1, clearcoatRoughness: .02, transparent: true, opacity: .3, depthWrite: false },
  tint: { roughness: .06, clearcoat: 1, clearcoatRoughness: .03, transparent: true, opacity: .78 },
  mirror: { roughness: .1, metalness: 1, flatShading: true, envMapIntensity: 1.7 },
  jewel: { roughness: .03, metalness: .1, clearcoat: 1, clearcoatRoughness: .02, iridescence: .35, flatShading: true, envMapIntensity: 1.9 },
  pearl: { roughness: .2, clearcoat: 1, clearcoatRoughness: .1, iridescence: .7, sheen: 1, sheenRoughness: .3, sheenTint: .5, envMapIntensity: 1.2 },
  glow: { roughness: .4, glow: 1.4 }
};
export const METAL = { gold: '#ffcb52', silver: '#e9edf3', rose: '#f6a892', steel: '#a9b3c1', bronze: '#c8803f', black: '#2a2d33' };
const matCache = new Map();
export function mat(color, finish = 'vinyl', extra = null) {
  if (METAL[finish]) { color = METAL[finish]; finish = 'metal'; }
  const key = extra ? null : `${color}|${finish}`;
  if (key && matCache.has(key)) return matCache.get(key);
  const { bump, yarn, fur, foil, sheenTint, glow, ...p } = FINISH[finish] || FINISH.vinyl;
  const m = new THREE.MeshPhysicalMaterial({ color, ...p, ...(extra || {}) });
  if (sheenTint) m.sheenColor = new THREE.Color(color).lerp(new THREE.Color('#ffffff'), .35).multiplyScalar(sheenTint);
  if (bump) { m.bumpMap = bump[0](); m.bumpScale = bump[1]; }
  if (yarn) {   // stitches have their own coordinates (uv1), counted in stitches, so they are one size on everything
    const [tile, scale, size] = yarn; m.bumpMap = tile(false); m.bumpMap.channel = 1; m.bumpScale = scale; m.map = tile(true); m.map.channel = 1; m.userData.yarn = size;
  }
  if (fur) m.userData.fur = fur;
  if (foil) prism(m, foil);
  if (p.metalness === 1 && !bump) { m.emissive = new THREE.Color(color); m.emissiveIntensity = .14; }   // keeps flat metal faces from going muddy
  if (glow) { m.emissive = new THREE.Color(color); m.emissiveIntensity = extra?.emissiveIntensity ?? glow; }
  if (key) { m.userData.shared = true; matCache.set(key, m); }
  return m;
}
// Cloth with a pattern on it. Knits already use the colour map for the yarn, so there the pattern is multiplied in.
export function printed(tex, finish = 'soft', extra = {}) {
  const m = mat('#ffffff', finish).clone(); m.sheenColor?.multiplyScalar(.45); Object.assign(m, extra); m.userData = { ...m.userData, shared: true };
  if (!m.userData.yarn) { m.map = tex; return m; }
  m.onBeforeCompile = (s) => {
    s.uniforms.pattern = { value: tex }; s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vPat;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvPat = uv;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vPat; uniform sampler2D pattern;').replace('#include <map_fragment>', '#include <map_fragment>\ndiffuseColor.rgb *= texture2D(pattern, vPat).rgb;');
  };
  m.customProgramCacheKey = () => 'printedKnit'; return m;
}
// Foil: the colour runs through the rainbow as the surface turns away from you, like a holographic card.
function prism(m, k) {
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vFoil;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvFoil = position;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vFoil;').replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
      { float t = dot(normal, normalize(vViewPosition)) * 1.25 + vFoil.y * 1.1 + vFoil.x * .7 + normal.x * .35; vec3 q = .5 + .5 * cos(6.28318 * (t + vec3(.0, .33, .67))); diffuseColor.rgb = mix(diffuseColor.rgb, mix(vec3(1.), q, .62), ${k.toFixed(2)}); }`);
  };
  m.customProgramCacheKey = () => `foil${k}`;
}
// Fur: the same surface drawn in layers, each a little further out and a little sparser, so it is soft at the edge too.
const furCache = new Map();
function furMat(base, len, fine, layers) {
  const key = `${base.color.getHexString()}|${len}|${fine}`; if (furCache.has(key)) return furCache.get(key);
  const m = new THREE.MeshStandardMaterial({ color: base.color, roughness: 1, envMapIntensity: 1.05 }), f = fine.toFixed(1);
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vRoot; varying float vTip;').replace('#include <begin_vertex>', `#include <begin_vertex>
      vTip = float(gl_InstanceID + 1) / ${layers}.; vRoot = position; transformed += normalize(normal) * ${len.toFixed(4)} * vTip + vec3(.0, -1., .25) * ${(len * .35).toFixed(4)} * vTip * vTip;`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
      varying vec3 vRoot; varying float vTip;
      float hair(vec3 p) { p = fract(p * vec3(.1031, .1030, .0973)); p += dot(p, p.yxz + 33.33); return fract((p.x + p.y) * p.z); }`).replace('#include <color_fragment>', `#include <color_fragment>
      vec3 q = mat3(.36, .48, -.8, -.8, .6, 0., .48, .64, .6) * vRoot * ${f} + 71.3, cell = floor(q); float r = hair(cell);
      if (vTip > .25 + .8 * r || length(fract(q) - .5) > .78 - .5 * vTip) discard;
      diffuseColor.rgb *= mix(.66, 1.1, vTip) * (.94 + .12 * r);`);
  };
  m.customProgramCacheKey = () => `fur${len}|${fine}|${layers}`; m.userData.shared = true; furCache.set(key, m); return m;
}
function fur(geo, base, [len, fine, layers]) {
  const g = new THREE.InstancedBufferGeometry(); g.index = geo.index; for (const k of ['position', 'normal', 'uv']) if (geo.attributes[k]) g.setAttribute(k, geo.attributes[k]); g.instanceCount = layers;
  const m = new THREE.Mesh(g, furMat(base, len, fine, layers)); m.receiveShadow = true; m.userData.noframe = true; m.frustumCulled = false; return m;
}
// Counts knit stitches along both directions of a surface built as a grid (balls, tubes, lathes).
function stitchUV(geo, [sw, sh]) {
  const P = geo.attributes.position, T = geo.attributes.uv, q = geo.parameters; if (!P || !T) return;
  if (geo.userData.cloth) {   // cut from flat cloth: its size is known, so just count
    const [w, h] = geo.userData.cloth, n = Math.max(2, Math.round(w / sw / 2)), k = Math.max(1, Math.round(h / sh)), out = new Float32Array(P.count * 2);
    for (let i = 0; i < P.count; i++) { out[i * 2] = T.getX(i) * n; out[i * 2 + 1] = T.getY(i) * k; } geo.setAttribute('uv1', new THREE.BufferAttribute(out, 2)); return;
  }
  const row = q?.radialSegments && geo.type === 'TubeGeometry' ? q.radialSegments + 1 : q?.points && geo.type === 'LatheGeometry' ? q.points.length : geo.userData.row; if (!row) return;
  const col = P.count / row, a = new V3(), b = new V3(), len = (i0, step, n) => { let s = 0; for (let i = 1; i < n; i++) s += a.fromBufferAttribute(P, i0 + (i - 1) * step).distanceTo(b.fromBufferAttribute(P, i0 + i * step)); return s; };
  const alongRow = Math.max(...[.3, .5, .7].map(t => len(Math.floor(col * t) * row, 1, row))), across = Math.max(...[.0, .25, .5].map(t => len(Math.floor((row - 1) * t), row, col)));
  const turned = geo.type === 'LatheGeometry', round = turned ? across : alongRow, tall = turned ? alongRow : across, n = Math.max(3, Math.round(round / sw / 2)) , k = Math.max(1, Math.round(tall / sh)), out = new Float32Array(P.count * 2), side = geo.type === 'TubeGeometry';
  for (let i = 0; i < P.count; i++) { const u = T.getX(i), v = T.getY(i); out[i * 2] = (side ? v : u) * n; out[i * 2 + 1] = (side ? 1 - u : v) * k; }
  geo.setAttribute('uv1', new THREE.BufferAttribute(out, 2));
}
export const decalMat = (tex, extra = {}) => new THREE.MeshPhysicalMaterial({ map: tex, transparent: true, roughness: .6, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, ...extra });

// ---------------------------------------------------------------------------------------------
// Geometry
// ---------------------------------------------------------------------------------------------
export function mesh(geo, material, pos, rot, scale) {
  if (typeof material === 'string') material = mat(material);
  if (material.userData.yarn && !geo.attributes.uv1) stitchUV(geo, material.userData.yarn);
  const m = new THREE.Mesh(geo, material);
  if (material.userData.fur) m.add(fur(geo, material, material.userData.fur));
  if (pos) m.position.set(...pos);
  if (rot) m.rotation.set(...rot);
  if (scale) typeof scale === 'number' ? m.scale.setScalar(scale) : m.scale.set(...scale);
  const t = m.material.transparent && m.material.opacity < .9;
  m.castShadow = !t; m.receiveShadow = !t;
  return m;
}
export function group(...kids) { const g = new THREE.Group(); kids.flat(Infinity).filter(Boolean).forEach(k => g.add(k)); return g; }
export function at(o, pos, rot, scale) {
  if (pos) o.position.set(...pos);
  if (rot) o.rotation.set(...rot);
  if (scale) typeof scale === 'number' ? o.scale.setScalar(scale) : o.scale.set(...scale);
  return o;
}

// Superellipsoid radius along a direction: the "squircle" in 3D every part of the figure is based on.
export const squR = (x, y, z, a, b, c, n) => Math.pow(Math.pow(Math.abs(x / a), n) + Math.pow(Math.abs(y / b), n) + Math.pow(Math.abs(z / c), n), -1 / n);

// A closed ball-like mesh from any function direction -> point, with seamless normals.
export function ballGeo(fn, U = 72, V = 48) {
  const pos = new Float32Array((U + 1) * (V + 1) * 3), uv = new Float32Array((U + 1) * (V + 1) * 2), idx = [];
  const d = new V3(), p = new V3();
  let i = 0;
  for (let v = 0; v <= V; v++) {
    const ph = Math.PI * v / V;
    for (let u = 0; u <= U; u++, i++) {
      const th = 2 * Math.PI * (u % U) / U;
      d.set(Math.sin(ph) * Math.sin(th), Math.cos(ph), Math.sin(ph) * Math.cos(th));
      fn(d, p);
      pos.set([p.x, p.y, p.z], i * 3); uv.set([u / U, 1 - v / V], i * 2);
      if (u < U && v < V) { const a = i, b = i + U + 1; if (v > 0) idx.push(a, b, a + 1); if (v < V - 1) idx.push(a + 1, b, b + 1); }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setIndex(idx); g.computeVertexNormals(); g.userData.row = U + 1;
  const N = g.attributes.normal, a = new V3(), b = new V3();
  for (let v = 0; v <= V; v++) {
    const s = v * (U + 1), e = s + U;
    a.fromBufferAttribute(N, s).add(b.fromBufferAttribute(N, e)).normalize();
    N.setXYZ(s, a.x, a.y, a.z); N.setXYZ(e, a.x, a.y, a.z);
  }
  for (const v of [0, V]) { a.set(0, 0, 0); for (let u = 0; u < U; u++) a.add(b.fromBufferAttribute(N, v * (U + 1) + u)); a.normalize(); for (let u = 0; u <= U; u++) N.setXYZ(v * (U + 1) + u, a.x, a.y, a.z); }
  return g;
}
export const squ = (a, b, c, n = 2.6, U = 40, V = 28) => ballGeo((d, p) => p.copy(d).multiplyScalar(squR(d.x, d.y, d.z, a, b, c, n)), U, V);
export const ball = (r, w = 28, h = 20) => new THREE.SphereGeometry(r, w, h);
export const torus = (R, r, arc = Math.PI * 2, rs = 14, ts = 48) => new THREE.TorusGeometry(R, r, rs, ts, arc);

// A line with rounded corners, ready to be turned: pts = [[radius, y, cornerRadius?], ...], bottom first
export function profile(pts) {
  const P = pts.map(p => new THREE.Vector2(p[0], p[1])), out = [];
  P.forEach((p, i) => {
    const r = pts[i][2] || 0;
    if (!r || i === 0 || i === P.length - 1) { out.push(p.clone()); return; }
    const A = P[i - 1].clone().sub(p), B = P[i + 1].clone().sub(p);
    const ra = Math.min(r, A.length() * .49), rb = Math.min(r, B.length() * .49);
    const s = p.clone().add(A.setLength(ra)), e = p.clone().add(B.setLength(rb));
    for (let k = 0; k <= 5; k++) { const t = k / 5; out.push(new THREE.Vector2((1 - t) ** 2 * s.x + 2 * (1 - t) * t * p.x + t * t * e.x, (1 - t) ** 2 * s.y + 2 * (1 - t) * t * p.y + t * t * e.y)); }
  });
  out.forEach(p => { p.x = Math.max(p.x, 0); });
  if (out[0].y > out[out.length - 1].y) out.reverse();
  return out;
}
export const lathe = (pts, seg = 48) => new THREE.LatheGeometry(profile(pts), seg);
// A surface from a formula. fn(a, v) gives a point: `a` goes once around (-PI..PI, 0 = front) and v goes up from 0 to 1, or all the
// way around the edge of a ring when `loop` is set. No seam shows where it meets itself.
export function surf(fn, U = 96, V = 24, loop = false) {
  const n = (U + 1) * (V + 1), pos = new Float32Array(n * 3), uv = new Float32Array(n * 2), idx = [];
  for (let j = 0, k = 0; j <= V; j++) for (let i = 0; i <= U; i++, k++) {
    pos.set(fn(((i % U) / U * 2 - 1) * Math.PI, loop ? (j % V) / V : j / V), k * 3); uv.set([i / U, j / V], k * 2);
    if (i < U && j < V) { const a = k, b = k + 1, c = k + U + 1, d = c + 1; idx.push(a, b, d, a, d, c); }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals(); g.userData.row = U + 1;
  const N = g.attributes.normal, q = new V3(), b = new V3(), join = (ids) => { q.set(0, 0, 0); ids.forEach(i => q.add(b.fromBufferAttribute(N, i))); if (q.lengthSq()) { q.normalize(); ids.forEach(i => N.setXYZ(i, q.x, q.y, q.z)); } };
  for (let j = 0; j <= V; j++) join([j * (U + 1), j * (U + 1) + U]);
  if (loop) for (let i = 0; i <= U; i++) join([i, V * (U + 1) + i]);
  else for (const j of [0, V]) { const at = (i) => new V3(pos[(j * (U + 1) + i) * 3], pos[(j * (U + 1) + i) * 3 + 1], pos[(j * (U + 1) + i) * 3 + 2]); if (at(0).distanceTo(at(U >> 1)) < 1e-4) join(Array.from({ length: U + 1 }, (_, i) => j * (U + 1) + i)); }
  return g;
}
// A thin piece with soft edges from a formula: fn(u, w), both 0 to 1, gives a point. T = half its thickness; size = how big the cloth is, for stitches.
export function sheet(fn, T = .008, U = 64, V = 14, size = null) {
  const A = new V3(), B = new V3(), n = new V3(), uv = [], e = .006, p = (u, w, q) => { const r = fn(u, w); return Array.isArray(r) ? q.set(...r) : q.copy(r); };
  const g = ballGeo((d, q) => {
    const k = Math.max(Math.abs(d.x), Math.abs(d.z)) || 1, r = Math.min(1, Math.hypot(d.x, d.z)) ** .55, u = clamp(.5 + .5 * r * d.x / k), w = clamp(.5 + .5 * r * d.z / k), h = T * Math.sign(-d.y) * Math.sqrt(1 - r ** 10);
    p(Math.min(1, u + e), w, A).sub(p(Math.max(0, u - e), w, q)); p(u, Math.min(1, w + e), B).sub(p(u, Math.max(0, w - e), q)); n.crossVectors(A, B); if (n.lengthSq() > 1e-14) n.normalize(); else n.set(0, 0, 1);
    p(u, w, q).addScaledVector(n, h); uv.push(u, w);
  }, U, V);
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); if (size) g.userData.cloth = size; return g;
}
// An open surface from a formula: fn(u, v), both 0 to 1. It faces the side where u runs right and v runs up. `u0..u1` = the part of the picture it wears.
export function open(fn, U = 48, V = 24, u0 = 0, u1 = 1) {
  const n = (U + 1) * (V + 1), pos = new Float32Array(n * 3), uv = new Float32Array(n * 2), idx = [];
  for (let j = 0, k = 0; j <= V; j++) for (let i = 0; i <= U; i++, k++) { const p = fn(i / U, j / V); pos.set(p.toArray ? p.toArray() : p, k * 3); uv.set([lerp(u0, u1, i / U), j / V], k * 2); if (i < U && j < V) idx.push(k, k + 1, k + U + 2, k, k + U + 2, k + U + 1); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals(); g.userData.row = U + 1; return g;
}
// A padded patch lying on something: like sheet(), but smooth over strong curves and without an underside. T = how far it stands off, with rounded edges.
export function pad(fn, T = .007, U = 40, V = 22, size = null) {
  const e = .004, A = new V3(), B = new V3(), p = (u, w, q) => { const r = fn(u, w); return Array.isArray(r) ? q.set(...r) : q.copy(r); }, ease = (t) => lerp(t, .5 - .5 * Math.cos(Math.PI * t), .75), rim = (t) => Math.sqrt(Math.max(0, 1 - Math.abs(2 * t - 1) ** 12));
  const g = open((a, b) => { const u = ease(a), w = ease(b), q = new V3(); p(Math.min(1, u + e), w, A).sub(p(Math.max(0, u - e), w, q)); p(u, Math.min(1, w + e), B).sub(p(u, Math.max(0, w - e), q)); const n = A.cross(B); if (n.lengthSq() > 1e-16) n.normalize(); else n.set(0, 0, 1); return p(u, w, q).addScaledVector(n, T * rim(u) * rim(w) - .0012).clone(); }, U, V);
  const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, ease(uv.getX(i)), ease(uv.getY(i))); if (size) g.userData.cloth = size; return g;
}
// A leaf or petal growing up from the origin: w half its width, l its length, facing +z, folded a little along the middle. `sharp` below .6 rounds the end off, for petals.
export const leaf = (w, l, { fold = .25, tip = 1.35, sharp = .8, thick = .012, curl = 0, U = 20, V = 16 } = {}) => ballGeo((d, q) => { const u = (d.y + 1) / 2, k = Math.sin(Math.PI * Math.pow(u, tip === 1 ? 1 : 1 / tip)) ** sharp, h = Math.hypot(d.x, d.z) || 1; q.set(d.x / h * w * k, u * l, 0); q.z = Math.abs(q.x) * fold + d.z * thick + curl * u * u * l; }, U, V);
// Turns something so its +y points along `up` and its +z faces `out` as closely as possible.
const M4 = new THREE.Matrix4();
export function orient(o, pos, up, out) {
  const y = new V3(...(up.toArray?.() || up)).normalize(), z = new V3(...(out.toArray?.() || out)), x = new V3().crossVectors(y, z).normalize(); z.crossVectors(x, y);
  o.quaternion.setFromRotationMatrix(M4.makeBasis(x, y, z)); o.position.set(...(pos.toArray?.() || pos)); return o;
}
// Lays something flat against a surface: its +z points exactly along `out`, and +y as close to `up` as it can.
export function flush(o, pos, out, up = [0, 1, 0]) {
  const z = new V3(...(out.toArray?.() || out)).normalize(), x = new V3().crossVectors(new V3(...(up.toArray?.() || up)), z); if (x.lengthSq() < 1e-6) x.set(1, 0, 0); x.normalize();
  o.quaternion.setFromRotationMatrix(M4.makeBasis(x, new V3().crossVectors(z, x), z)); o.position.set(...(pos.toArray?.() || pos)); return o;
}
// Puts something on a surface made with surf(), upright and facing out.
export function onSurf(o, fn, a, v, off = 0, spin = 0) {
  const e = .004, p = new V3(...fn(a, v)), u = new V3(...fn(a + e, v)).sub(p), w = new V3(...fn(a, v + e)).sub(p), n = u.cross(w).normalize();
  orient(o, p.addScaledVector(n, off), w, n); if (spin) o.rotateZ(spin); return o;
}
// Many copies of one small shape as a single piece, so a hedgehog's spikes cost no more to draw than one. spots: [[position, up, scale = 1, out], ...]
export function many(geo, spots) {
  const P = geo.attributes.position, N = geo.attributes.normal, T = geo.attributes.uv, I = geo.index?.array || Array.from({ length: P.count }, (_, i) => i), n = P.count, pos = new Float32Array(n * spots.length * 3), nor = new Float32Array(pos.length), uv = new Float32Array(n * spots.length * 2), idx = [], o = new THREE.Object3D(), v = new V3();
  spots.forEach(([at, up, k = 1, out], s) => {
    const y = new V3(...(up.toArray?.() || up)); orient(o, at, y, out || (Math.abs(y.z) > Math.abs(y.x) + Math.abs(y.y) ? [0, 1, 0] : [.02, .01, 1])); Array.isArray(k) ? o.scale.set(...k) : o.scale.setScalar(k); o.updateMatrix();
    for (let i = 0; i < n; i++) { v.fromBufferAttribute(P, i).applyMatrix4(o.matrix).toArray(pos, (s * n + i) * 3); v.fromBufferAttribute(N, i).applyQuaternion(o.quaternion).toArray(nor, (s * n + i) * 3); if (T) uv.set([T.getX(i), T.getY(i)], (s * n + i) * 2); }
    for (const i of I) idx.push(s * n + i);
  });
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); g.setIndex(idx); g.userData.row = geo.userData.row; return g;
}
// n directions spread evenly all around
export const around = (n) => Array.from({ length: n }, (_, i) => { const y = 1 - 2 * (i + .5) / n, a = i * 2.399963, h = Math.sqrt(1 - y * y); return new V3(Math.sin(a) * h, y, Math.cos(a) * h); });
export const egg = (r, h, U = 32, V = 24) => ballGeo((d, q) => { const k = 1 - .17 * d.y; q.set(d.x * r * k, d.y * h, d.z * r * k); }, U, V);

// Puffy flat shapes: R(a) = how far the edge is at an angle from the top (up to 1), r = size, t = half thickness
export const puffy = (R, r, t, U = 96, V = 36) => ballGeo((d, q) => { const a = Math.atan2(d.x, d.y), h = Math.min(1, Math.hypot(d.x, d.y)), k = Math.sin(h * Math.PI / 2) ** .92 * R(a) * r; q.set(Math.sin(a) * k, Math.cos(a) * k, d.z * t); }, U, V);
export const STAR = (a) => .58 + .42 * (Math.cos(a * 5) * .5 + .5) ** 1.2;
// a maple leaf, k tall
export const mapleShape = (k) => { const P = [[0, 1], [.1, .7], [.25, .78], [.22, .52], [.52, .66], [.5, .48], [.86, .4], [.62, .2], [.7, .04], [.34, .0], [.36, -.2], [.06, -.12]], s = new THREE.Shape(); P.concat(P.slice().reverse().map(([x, y]) => [-x, y])).forEach(([x, y], i) => s[i ? 'lineTo' : 'moveTo'](x * k, y * k)); s.closePath(); return s; };
export const HEART = (() => { const T = Array.from({ length: 721 }, (_, i) => { const t = i / 720 * 2 * Math.PI - Math.PI, x = 16 * Math.sin(t) ** 3 / 17, y = (13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t) + 2) / 17; return [Math.atan2(x, y), Math.hypot(x, y)]; }).sort((a, b) => a[0] - b[0]); return (a) => { let lo = 0, hi = T.length - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (T[m][0] <= a) lo = m; else hi = m; } const k = (a - T[lo][0]) / (T[hi][0] - T[lo][0] || 1); return lerp(T[lo][1], T[hi][1], clamp(k)); }; })();

// Fire: one soft drop standing on the origin, deep at the edges and tip and bright in the middle. It gives its own light, so nothing shades it.
// In a live view it licks and sways; `lick` gives each flame its own rhythm and size, so no two move together.
let lit = 0;
export function fireball(r, h, [edge, mid, core] = ['#ff5a1c', '#ffb02a', '#fff2b0'], sway = .2) {
  const key = `fire${edge}${mid}${core}`; if (!matCache.has(key)) {
    const m = new THREE.ShaderMaterial({ uniforms: { a: { value: new THREE.Color(edge) }, b: { value: new THREE.Color(mid) }, c: { value: new THREE.Color(core) }, ...clock },
      vertexShader: `attribute vec2 lick; uniform float t, on; varying vec3 n; varying vec3 e; varying float u; varying float s; void main() { u = uv.y; s = lick.x; vec3 q = position; float w = on * lick.y * u * u;
        q.x += w * (.62 * sin(t * 5.7 + s - u * 3.4) + .34 * sin(t * 11.3 + s * 2. - u * 6.)); q.z += w * .4 * sin(t * 7.9 + s * 1.7 - u * 4.);
        q.y *= 1. + on * u * (.11 * sin(t * 8.3 + s) + .07 * sin(t * 13.9 + s * 3.)); q.xz *= 1. + on * .07 * (1. - u) * sin(t * 9.7 + s * 2.3);
        vec4 p = modelViewMatrix * vec4(q, 1.); n = normalMatrix * normal; e = -p.xyz; gl_Position = projectionMatrix * p; }`,
      fragmentShader: `uniform vec3 a, b, c; uniform float t, on; varying vec3 n; varying vec3 e; varying float u; varying float s; void main() { float k = abs(dot(normalize(n), normalize(e))) * (1.22 - .86 * u) + on * .055 * sin(u * 15. - t * 10. + s) * smoothstep(.05, .4, u); gl_FragColor = vec4(mix(mix(a, b, smoothstep(.2, .6, k)), c, smoothstep(.62, 1., k)), 1.);
        #include <colorspace_fragment>
      }` });
    m.userData.shared = true; matCache.set(key, m);
  }
  const g = ballGeo((d, p) => { const u = (d.y + 1) / 2, w = Math.sin(Math.PI * Math.min(1, .1 + .9 * u ** .62)) ** .85, x = sway * r * Math.sin(u * 5.2) * u; p.set(d.x * r * w * 1.05 + x, u * h, d.z * r * w); }, 30, 30), n = g.attributes.position.count, own = new Float32Array(n * 2), beat = ++lit * 2.4;
  for (let i = 0; i < n; i++) { own[i * 2] = beat; own[i * 2 + 1] = r; } g.setAttribute('lick', new THREE.BufferAttribute(own, 2));
  const q = mesh(g, matCache.get(key)); q.castShadow = q.receiveShadow = false; return q;
}
export const disc = (r, h, bevel = .01, seg = 48) => lathe([[0, -h / 2], [r, -h / 2, bevel], [r, h / 2, bevel], [0, h / 2]], seg);
export const cone = (r, h, round = .02, seg = 36) => lathe([[0, 0], [r, 0, round], [round * .5, h, round], [0, h]], seg);
export const rbox = (w, h, d, r = .03, s = 3) => roundedBox(w, h, d, Math.min(r, w / 2 - .0005, h / 2 - .0005, d / 2 - .0005), s);
// Rounded box: a subdivided cube whose points are pushed onto a sphere of radius r around the inner box.
function roundedBox(w, h, d, r, s) {
  const n = s * 2 + 1, g = new THREE.BoxGeometry(1, 1, 1, n, n, n), P = g.attributes.position, N = g.attributes.normal;
  const L = [w / 2 - r, h / 2 - r, d / 2 - r], v = new V3();
  for (let i = 0; i < P.count; i++) {
    const raw = [P.getX(i), P.getY(i), P.getZ(i)];
    const sgn = raw.map(x => (x >= 0 ? 1 : -1));
    // position within the rounded corner, 0 (edge of flat area) to 1 (outermost)
    const t = raw.map(x => clamp((Math.abs(x) * n * 2 - 1) / (n - 1)));
    v.set(...t.map((q, k) => Math.tan(q * Math.PI / 4) * sgn[k])).normalize();
    P.setXYZ(i, sgn[0] * L[0] + v.x * r, sgn[1] * L[1] + v.y * r, sgn[2] * L[2] + v.z * r);
    N.setXYZ(i, v.x, v.y, v.z);
  }
  return g;
}
export function tube(points, r, seg = 40, rs = 12, closed = false) {
  const curve = new THREE.CatmullRomCurve3(points.map(p => new V3(...p)), closed);
  const g = new THREE.TubeGeometry(curve, seg, r, rs, closed);
  return g;
}
// Tube with rounded ends, as a group
export function rope(points, r, material, seg = 40) {
  return group(mesh(tube(points, r, seg), material), mesh(ball(r, 14, 10), material, points[0]), mesh(ball(r, 14, 10), material, points[points.length - 1]));
}
// Tube whose radius changes along its length
export function taper(points, rf, seg = 36, rs = 16) {
  const curve = new THREE.CatmullRomCurve3(points.map(p => new V3(...p)));
  const g = new THREE.TubeGeometry(curve, seg, 1, rs, false), P = g.attributes.position, c = new V3(), v = new V3();
  for (let i = 0; i <= seg; i++) {
    curve.getPointAt(i / seg, c);
    for (let j = 0; j <= rs; j++) { const k = i * (rs + 1) + j; v.fromBufferAttribute(P, k).sub(c).multiplyScalar(rf(i / seg)).add(c); P.setXYZ(k, v.x, v.y, v.z); }
  }
  g.computeVertexNormals();
  return g;
}
export function shape(pts) { const s = new THREE.Shape(); pts.forEach((p, i) => (i ? s.lineTo(...p) : s.moveTo(...p))); s.closePath(); return s; }
export function extrude(s, depth = .04, bevel = .012, curveSegments = 16) {
  const g = new THREE.ExtrudeGeometry(Array.isArray(s) ? shape(s) : s, { depth, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelOffset: -bevel * .4, bevelSegments: 4, curveSegments });
  g.translate(0, 0, -depth / 2);
  return g;
}
export const starShape = (r, k = .5, n = 5) => shape(Array.from({ length: n * 2 }, (_, i) => { const a = Math.PI / 2 + i * Math.PI / n, q = i % 2 ? r * k : r; return [Math.cos(a) * q, Math.sin(a) * q]; }));
export function heartShape(s) {
  const h = new THREE.Shape(); h.moveTo(0, -s * .9);
  h.bezierCurveTo(-s * 1.5, s * .1, -s * .8, s * 1.1, 0, s * .4); h.bezierCurveTo(s * .8, s * 1.1, s * 1.5, s * .1, 0, -s * .9);
  return h;
}
export function textTex(txt, { color = '#fff', size = 120, w = 512, h = 256, font = '800', family = 'Inter, "Helvetica Neue", Arial, sans-serif', spacing = '0px' } = {}) {
  return canvasTex(`t|${txt}|${color}|${size}|${w}|${h}|${family}`, w, h, (g) => {
    g.fillStyle = color; g.font = `${font} ${size}px ${family}`; g.textAlign = 'center'; g.textBaseline = 'middle';
    try { g.letterSpacing = spacing; } catch { /* older browsers */ }
    const lines = txt.split('\n'), wide = Math.max(...lines.map(l => g.measureText(l).width));
    if (wide > w * .88) { size *= w * .88 / wide; g.font = `${font} ${size}px ${family}`; }   // shrink long words to fit
    lines.forEach((l, i) => g.fillText(l, w / 2, h / 2 + (i - (lines.length - 1) / 2) * size * .98));
  });
}
