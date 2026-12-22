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
const knitBump = () => canvasTex('knit', 64, 64, (g, w, h) => {
  g.fillStyle = '#555'; g.fillRect(0, 0, w, h);
  g.lineCap = 'round'; g.lineWidth = 11; g.strokeStyle = '#eee';
  for (const y of [-32, 0, 32, 64]) { g.beginPath(); g.moveTo(5, y + 4); g.lineTo(28, y + 28); g.moveTo(59, y + 4); g.lineTo(36, y + 28); g.stroke(); }
}, { srgb: false, repeat: [26, 16] });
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
  vinyl: { roughness: .42, clearcoat: .55, clearcoatRoughness: .28 },
  gloss: { roughness: .16, clearcoat: 1, clearcoatRoughness: .06 },
  matte: { roughness: .78 },
  soft: { roughness: .95, sheen: 1, sheenRoughness: .5, sheenTint: .55 },
  knit: { roughness: .95, sheen: .8, sheenRoughness: .5, sheenTint: .5, bump: [knitBump, 2.2] },
  weave: { roughness: .85, sheen: .5, sheenRoughness: .5, sheenTint: .4, bump: [weaveBump, .5] },
  fuzzy: { roughness: 1, sheen: 1, sheenRoughness: .35, sheenTint: .7, bump: [speckle, 3] },
  leather: { roughness: .5, clearcoat: .25, clearcoatRoughness: .4, bump: [speckle, .8] },
  metal: { roughness: .24, metalness: 1, envMapIntensity: 2.3 },
  satin: { roughness: .38, metalness: 1, envMapIntensity: 2.1 },
  chrome: { roughness: .06, metalness: 1, envMapIntensity: 1.8 },
  holo: { roughness: .14, metalness: .55, iridescence: 1, iridescenceIOR: 1.9, iridescenceThicknessMinimum: 180, iridescenceThicknessMaximum: 620, clearcoat: 1, clearcoatRoughness: .05 },
  glass: { roughness: .04, clearcoat: 1, clearcoatRoughness: .02, transparent: true, opacity: .3, depthWrite: false },
  tint: { roughness: .06, clearcoat: 1, clearcoatRoughness: .03, transparent: true, opacity: .78 },
  jewel: { roughness: .03, metalness: .1, clearcoat: 1, clearcoatRoughness: .02, iridescence: .35, flatShading: true, envMapIntensity: 1.9 },
  glow: { roughness: .4, glow: 1.4 }
};
export const METAL = { gold: '#ffc744', silver: '#e6eaf0', rose: '#f3ab95', steel: '#a9b3c1', bronze: '#c07c46', black: '#2a2d33' };
const matCache = new Map();
export function mat(color, finish = 'vinyl', extra = null) {
  if (METAL[finish]) { color = METAL[finish]; finish = 'metal'; }
  const key = extra ? null : `${color}|${finish}`;
  if (key && matCache.has(key)) return matCache.get(key);
  const { bump, sheenTint, glow, ...p } = FINISH[finish] || FINISH.vinyl;
  const m = new THREE.MeshPhysicalMaterial({ color, ...p, ...(extra || {}) });
  if (sheenTint) m.sheenColor = new THREE.Color(color).lerp(new THREE.Color('#ffffff'), .35).multiplyScalar(sheenTint);
  if (bump) { m.bumpMap = bump[0](); m.bumpScale = bump[1]; }
  if (p.metalness === 1 && !bump) { m.emissive = new THREE.Color(color); m.emissiveIntensity = .36; }   // keeps flat metal faces from going muddy
  if (glow) { m.emissive = new THREE.Color(color); m.emissiveIntensity = extra?.emissiveIntensity ?? glow; }
  if (key) { m.userData.shared = true; matCache.set(key, m); }
  return m;
}
export const decalMat = (tex, extra = {}) => new THREE.MeshPhysicalMaterial({ map: tex, transparent: true, roughness: .6, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, ...extra });

// ---------------------------------------------------------------------------------------------
// Geometry
// ---------------------------------------------------------------------------------------------
export function mesh(geo, material, pos, rot, scale) {
  const m = new THREE.Mesh(geo, typeof material === 'string' ? mat(material) : material);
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
  g.setIndex(idx); g.computeVertexNormals();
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

// Lathe with rounded corners: pts = [[radius, y, cornerRadius?], ...]
export function lathe(pts, seg = 48) {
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
  return new THREE.LatheGeometry(out, seg);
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
