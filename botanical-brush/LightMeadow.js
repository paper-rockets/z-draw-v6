// LightMeadow.js
// Owner 2026-12-01 ('We'll need to rebuild the meadow brushes. Especially the vines, replace their flowers. And make lighter
// overall'): new meadows and vines made from one small set of light flowers in the Summer Meadow style (model: Pink Wild
// Rose). Every kind is one instanced part: a vine is 3 parts, a meadow at most 6 (the old Meadow has 14). Plant sandbox only.
import * as THREE from 'three';
import { MeadowMeshBuilder, MeadowBucket, createRng, sampleStrokeCurve, convertPalette } from './SummerMeadowBrush.js';
import { MEADOW_PALETTES, getMeadowGeometries } from './SummerMeadowBrush.js';
import { getGrassTexture, fbm2D } from './MeadowFieldBrush.js';
import { createToonMeadowMaterial } from './ToonWildflowerField.js'; // owner 2026-12-01: all meadows and patches in toon style
import { KIND, shape as newShape, unitOf, heightOf, stature } from './NewFlowers.js';
import { layOut, ownWind, turnHeads, lifeOf, packLife, leanWith, ageColour, plantLife } from './PlantLayout.js';

const UP = new THREE.Vector3(0, 1, 0);
const V = (x, y, z) => new THREE.Vector3(x, y, z);
const eq = (x, y) => new THREE.Quaternion().setFromEuler(new THREE.Euler(x, y, 0, 'YXZ'));
// An open dome's lowest ring sits 0.375 of its height above where it is put: centres are lowered by that so they stay on the flower.
const RIM = 0.375;

// ---- shapes ----
function blades(b, n, len, turn = 0.4) { for (let i = 0; i < n; i++) b.addGracefulBlade(V(0, 0, 0), eq(0.6, i * (6.283 / n) + turn), len, 0.05, 0.13, 0.01, 2, 0, 0.22, 0.62, 0.95, true); }
/** Five rounded, cupped petals round a warm centre. */
function cup(b, at, axis, s, flex) {
  const h = new THREE.Quaternion().setFromUnitVectors(UP, axis);
  b.addDome(at.clone().addScaledVector(axis, -RIM * 0.038 * s), h, 0.046 * s, 0.038 * s, 0.046 * s, 2, 5, flex, 0.84, 1, 3, false);
  for (let i = 0; i < 5; i++) {
    const yaw = (i / 5) * 6.2832 + 0.15;
    const out = V(Math.sin(yaw), 0, Math.cos(yaw)).applyQuaternion(h).multiplyScalar(0.016 * s);
    b.addRoundedPetal(at.clone().add(out), h.clone().multiply(eq(-0.26 - (i % 2) * 0.06, yaw)), 0.145 * s, 0.135 * s, 0.022 * s, 0.032 * s, 0, 2, flex, 0.8, 1, 1, 0.2, [0, 0.5, 0.86, 1]);
  }
}
function daisyHead(b, at, axis, s, flex, n) {
  const h = new THREE.Quaternion().setFromUnitVectors(UP, axis);
  b.addDome(at.clone().addScaledVector(axis, -RIM * 0.048 * s), h, 0.06 * s, 0.048 * s, 0.06 * s, 2, 6, flex, 0.86, 1, 3, false);
  for (let i = 0; i < n; i++) {
    const yaw = (i / n) * 6.2832;
    const out = V(Math.sin(yaw), 0, Math.cos(yaw)).applyQuaternion(h).multiplyScalar(0.042 * s);
    b.addRoundedPetal(at.clone().add(out), h.clone().multiply(eq(i % 2 ? 0.12 : 0.02, yaw)), 0.15 * s, 0.07 * s, 0.006 * s, 0.012 * s, 0, 2, flex, 0.84, 1, 1, 0.3, [0, 0.72, 1]);
  }
}
const stalk = (b, pts, r0, r1, segs, flex, flex0 = 0) => b.addTube(pts, r0, r1, 3, segs, flex0, flex, 0.62, 0.96, 0);
const grain = (b, p, dir, r, len, flex) => b.addDome(p, new THREE.Quaternion().setFromUnitVectors(UP, dir), r, len, r, 2, 3, flex, 0.75, 1, 4, true);
const build = {
  grass: () => { const b = new MeadowMeshBuilder(); for (let i = 0; i < 6; i++) b.addGracefulBlade(V(Math.cos(i * 2.4) * 0.05, -0.015, Math.sin(i * 2.4) * 0.05), eq(0.1 + (i % 3) * 0.1, i * 1.05), 0.95 - (i % 3) * 0.17, 0.1, 0.26, 0.01, 2, 0, 0.95, 0.4, 1, true); return b.finish(0.85); },
  oat: () => { const b = new MeadowMeshBuilder(); blades(b, 2, 0.4); const a = stalk(b, [V(0, 0, 0), V(0.01, 0.38, 0.02), V(0.03, 0.76, 0.09), V(0.06, 1.04, 0.24)], 0.011, 0.005, 3, 1); for (let i = 0; i < 8; i++) { const t = 0.6 + i * 0.055, w = (i % 2 ? 1 : -1) * 0.028; grain(b, a.pointAt(t).clone().add(V(w, 0, w * 0.4)), a.tangentAt(t), 0.021, 0.06, t); } return b.finish(0.3); },
  wheat: () => {
    const b = new MeadowMeshBuilder();
    for (const [ox, oz, yaw, h] of [[0, 0, 0.2, 1], [-0.06, 0.05, 2.6, 0.88]]) {
      const r = (x, y, z) => V(x, y, z).applyAxisAngle(UP, yaw).add(V(ox, 0, oz));
      const a = stalk(b, [r(0, 0, 0), r(0, 0.45 * h, 0.02), r(0, 0.84 * h, 0.12), r(0, 0.95 * h, 0.24)], 0.011, 0.006, 3, 0.95);
      b.addGracefulBlade(a.pointAt(0.35), eq(0.5, yaw + 0.9), 0.36 * h, 0.05, 0.2, 0.01, 2, 0.35, 0.65, 0.6, 1, true);
      for (let k = 0; k < 5; k++) { const t = 0.68 + k * 0.075, s = (k % 2 ? 1 : -1) * 0.02; grain(b, a.pointAt(t).clone().add(V(s, 0, 0).applyAxisAngle(UP, yaw)), a.tangentAt(t), 0.032 - k * 0.003, 0.085, t); }
      b.addGracefulBlade(a.apex, new THREE.Quaternion().setFromUnitVectors(UP, a.apexDir), 0.17, 0.016, 0.04, 0.005, 1, 0.95, 1, 0.9, 1, true);
    }
    return b.finish(0.35);
  },
  clover: () => { const b = new MeadowMeshBuilder(), a = stalk(b, [V(0, 0, 0), V(0.01, 0.4, 0.02), V(0.02, 0.75, 0.04)], 0.03, 0.02, 1, 0.6); for (let i = 0; i < 3; i++) b.addRoundedPetal(a.apex.clone(), eq(-0.12, i * 2.094 + 0.5), 0.36, 0.4, 0.05, 0.04, 0, 2, 0.55, 0.72, 1, 0, 0.3, [0, 0.5, 0.86, 1]); return b.finish(0.6); },
  cloverBloom: () => { const b = new MeadowMeshBuilder(), a = stalk(b, [V(0, 0, 0), V(0.01, 0.6, 0.02), V(0.02, 1.15, 0.05)], 0.028, 0.02, 1, 0.8); b.addDome(a.apex.clone().add(V(0, -0.06, 0)), new THREE.Quaternion(), 0.19, 0.34, 0.19, 3, 6, 0.8, 0.72, 1, 1, true); return b.finish(0.2); },
  fern: () => {
    const b = new MeadowMeshBuilder(), n = 7, at = (t) => V(0, Math.sin(t * 1.76) * 0.78 + t * 0.16, t * t * 0.55 + t * 0.12), p = V(0, 0, 0);
    const v = (x, o, dy, dz, t, u) => { p.set(x, o.y + dy, o.z + dz); b.pushVert(p.x, p.y, p.z, u, t, 0.15 + 0.8 * t, 0.6 + 0.4 * t, 0, t); };
    for (let i = 0; i < 4; i++) { const t = i / 3, o = at(t), w = 0.024 * (1 - t) + 0.004; v(-w, o, 0, 0, t, 0.4); v(w, o, 0, 0, t, 0.6); if (i) { const k = b.pos.length / 3 - 4; b.idx.push(k, k + 2, k + 1, k + 1, k + 2, k + 3); } }
    for (let i = 0; i < n; i++) { const t = 0.14 + (i / (n - 1)) * 0.8, env = Math.sin(Math.pow((t - 0.06) / 0.96, 0.72) * Math.PI), len = 0.09 + env * 0.25, w = 0.05 * (0.5 + 0.5 * env), o = at(t), f = at(Math.min(1, t + 0.08)).sub(o);
      for (const s of [-1, 1]) { const k = b.pos.length / 3; v(s * 0.008, o, 0, 0, t, 0.5); v(s * len * 0.5, o, f.y * 0.5 + w * 0.5 + 0.02, f.z * 0.5 + w * 0.4, t, 0.2); v(s * len * 0.5, o, -w * 0.3, -w * 0.4, t, 0.8); v(s * len, o, f.y * 0.9, f.z, t, 0.5); if (s > 0) b.idx.push(k, k + 1, k + 3, k, k + 3, k + 2); else b.idx.push(k, k + 3, k + 1, k, k + 2, k + 3); } }
    return b.finish(0.55);
  },
  cup: () => { const b = new MeadowMeshBuilder(); blades(b, 2, 0.24); const a = stalk(b, [V(0, 0, 0), V(0.02, 0.34, 0.01), V(0.06, 0.74, 0.04)], 0.011, 0.006, 3, 0.8); cup(b, a.apex, a.apexDir.clone().lerp(UP, 0.55).normalize(), 1.05, 0.8); const c = stalk(b, [V(0, 0, 0), V(-0.05, 0.26, 0.04), V(-0.14, 0.58, 0.09)], 0.009, 0.0055, 2, 0.64); cup(b, c.apex, c.apexDir.clone().lerp(UP, 0.55).normalize(), 0.82, 0.64); return b.finish(0.14); },
  daisy: () => { const b = new MeadowMeshBuilder(); blades(b, 2, 0.24); const a = stalk(b, [V(0, 0, 0), V(0.02, 0.4, 0.01), V(0.045, 0.8, 0.03)], 0.011, 0.006, 3, 0.84); daisyHead(b, a.apex, V(0.15, 1, 0.08).normalize(), 0.95, 0.84, 10); const p = a.pointAt(0.38), c = stalk(b, [p, p.clone().add(V(-0.13, 0.31, 0.07))], 0.007, 0.005, 1, 0.66, 0.32); daisyHead(b, c.apex, V(-0.25, 1, 0.15).normalize(), 0.7, 0.66, 8); return b.finish(0.15); },
  poppy: () => { const b = new MeadowMeshBuilder(); blades(b, 2, 0.26); const a = stalk(b, [V(0, 0, 0), V(-0.02, 0.45, 0.01), V(0.03, 0.9, 0.03)], 0.011, 0.006, 3, 0.92), h = new THREE.Quaternion().setFromUnitVectors(UP, V(0.12, 1, 0.1).normalize()); b.addDome(a.apex.clone().add(V(0, 0.012 - RIM * 0.05, 0)), h, 0.04, 0.05, 0.04, 2, 5, 0.92, 0.5, 0.75, 0, false); for (let i = 0; i < 4; i++) { const yaw = i * 1.5708 + 0.3; b.addRoundedPetal(a.apex.clone(), h.clone().multiply(eq(i % 2 ? -0.5 : -0.3, yaw)), 0.2, 0.25, 0.035, 0.03, 0, 3, 0.92, 0.75, 1, 2, 0.35, [0, 0.42, 0.8, 1]); } return b.finish(0.14); },
  lace: () => { const b = new MeadowMeshBuilder(); blades(b, 2, 0.24); const a = stalk(b, [V(0, 0, 0), V(0.01, 0.42, 0.01), V(0.03, 0.8, 0.02)], 0.01, 0.006, 3, 0.82); for (let i = 0; i < 8; i++) { const r = i ? 0.15 : 0, an = i * 0.8976, e = a.apex.clone().add(V(Math.cos(an) * r, 0.13 - r * 0.25, Math.sin(an) * r)); stalk(b, [a.apex, e], 0.0035, 0.0025, 1, 0.9, 0.82); b.addDome(e.clone().add(V(0, -RIM * 0.03, 0)), new THREE.Quaternion(), 0.052, 0.03, 0.052, 1, 6, 0.9, 0.85, 1, 1, false); } return b.finish(0.3); },
  // vine parts: a piece of stem (1 long, up), a leaf, and flowers on their own short stalk, so they sway without coming loose
  piece: () => { const b = new MeadowMeshBuilder(); b.addTube([V(0, 0, 0), V(0, 0.5, 0), V(0, 1, 0)], 1, 1, 4, 1, 0, 0, 0.8, 0.95, 0); return b.finish(0.2); },
  leaf: () => { // pointed, folded along the middle, arching over; on a short stalk
    const b = new MeadowMeshBuilder(), q = eq(-0.55, 0), p = V(0, 0, 0), rows = [[0, 0.02], [0.18, 0.06], [0.34, 0.62], [0.58, 0.78], [0.82, 0.42], [1.06, 0]];
    for (const [z, w] of rows) for (const x of [-1, 0, 1]) { p.set(x * w * 0.5, 0.3 * Math.sin(Math.min(1, z) * 2.4) * z + (x ? 0.1 * w : 0), z).applyQuaternion(q); b.pushVert(p.x, p.y, p.z, x * 0.5 + 0.5, z / 1.06, 0.35 * z, 0.55 + 0.4 * z, 0, 0.25 + 0.6 * z); }
    for (let r = 0; r < rows.length - 1; r++) for (let c = 0; c < 2; c++) { const a = r * 3 + c, d = a + 3; b.idx.push(a, d, a + 1); if (r < rows.length - 2) b.idx.push(d, d + 1, a + 1); }
    return b.finish(0.3);
  },
  vineCup: () => { const b = new MeadowMeshBuilder(), a = stalk(b, [V(0, 0, 0), V(0.03, 0.2, 0.02), V(0.05, 0.42, 0.04)], 0.022, 0.014, 2, 0.6); cup(b, a.apex, V(0.45, 1, 0.3).normalize(), 1.6, 0.6); return b.finish(0.14); },
  vineDaisy: () => { const b = new MeadowMeshBuilder(), a = stalk(b, [V(0, 0, 0), V(0.03, 0.2, 0.02), V(0.05, 0.42, 0.04)], 0.022, 0.014, 2, 0.6); daisyHead(b, a.apex, V(0.45, 1, 0.3).normalize(), 1.35, 0.6, 10); return b.finish(0.15); }
};
const made = new Map();
const shape = (k) => { if (!made.has(k)) made.set(k, build[k] ? build[k]() : k === 'lace2' ? newShape('lace') : k.startsWith('sum_') ? getMeadowGeometries()[k.slice(4)] : newShape(k)); return made.get(k); };

// ---- drawing a stroke ----
const m4 = new THREE.Matrix4(), q1 = new THREE.Quaternion(), s1 = new THREE.Vector3(), cA = new THREE.Color(), cB = new THREE.Color(), cC = new THREE.Color();
const vary = (t, c, rng, h = 0.02, s = 0.05, l = 0.04) => t.copy(c).offsetHSL((rng() - 0.5) * h, (rng() - 0.5) * s, (rng() - 0.5) * l);

function start(system, options) {
  const seed = typeof options.seed === 'number' ? Math.floor(options.seed) : 4242;
  const raw = typeof options.size === 'number' && options.size > 0 ? options.size : 1;
  const uGrowth = { value: THREE.MathUtils.clamp(options.initialGrowth ?? 0, 0, 1) };
  const u = system.sharedUniforms;
  return { seed, rng: createRng(seed), scale: raw < 0.25 ? raw / 0.05 : raw, uGrowth, material: createToonMeadowMaterial(u, uGrowth), density: THREE.MathUtils.clamp((options.density ?? 1) * (system.qualityScale ?? 1), 0.35, 2.2), buckets: {} };
}
const bucket = (S, k) => (S.buckets[k] ??= new MeadowBucket());

function finish(system, options, S, type, ground = null) {
  const group = new THREE.Group(), meshes = [], materials = [S.material];
  if (ground) { ground.renderOrder = -2; group.add(ground); meshes.push(ground); materials.push(ground.material); }
  for (const [k, b] of Object.entries(S.buckets)) { const own = k === 'sunflower' ? turnHeads(S.material.clone(), shape(k).userData.pivot) : S.material; if (own !== S.material) { for (const u of Object.keys(S.material.uniforms)) own.uniforms[u] = S.material.uniforms[u]; materials.push(own); } const mesh = b.build(shape(k), own, true); if (mesh) { group.add(mesh); meshes.push(mesh); } }
  const id = options.id ?? THREE.MathUtils.generateUUID(), speed = THREE.MathUtils.clamp(options.growthSpeed ?? 1, 0.2, 2.5);
  const fade = () => { if (ground) ground.material.opacity = Math.min(1, S.uGrowth.value * 2.5); };
  fade();
  const strokeRecord = {
    id, type, seed: S.seed, group, materials, meshes, uGrowth: S.uGrowth, growth: S.uGrowth.value, growthSpeed: speed, isGrowing: S.uGrowth.value < 1,
    update(dt) { if (this.uGrowth.value < 1) this.setGrowth(this.uGrowth.value + dt * 0.6 * speed); },
    setGrowth(v) { this.uGrowth.value = THREE.MathUtils.clamp(v, 0, 1); this.growth = this.uGrowth.value; this.isGrowing = this.growth < 1; fade(); },
    resetGrowth() { this.setGrowth(0); },
    dispose() { for (const m of meshes) m.geometry?.dispose(); for (const m of materials) m.dispose(); }
  };
  group.name = `botanical_stroke_${id}`;
  group.userData.strokeId = id; group.userData.strokeRecord = strokeRecord;
  group.userData.update = (dt) => strokeRecord.update(dt); group.userData.setGrowth = (v) => strokeRecord.setGrowth(v);
  system.rootGroup?.add(group); system.strokes?.set?.(id, strokeRecord);
  return { group, strokeRecord };
}

// ---- ground ----
// Owner 2026-12-01 ('can we add the improvement here', idea from his Plant Sets page, written new for this file): the stroke as
// a ribbon with round ends and an uneven edge. `at` gives a place along it, `on` a spot across it (lane -1 to 1).
function meadowRibbon(curve, scale, seed) {
  const length = curve.isPoint ? 0 : curve.totalLength, half = 0.49 * scale, cap = (curve.isPoint ? 0.44 : 0.29) * scale;
  const first = curve.sampleAt(curve.isPoint ? 0.5 : 0), last = curve.sampleAt(curve.isPoint ? 0.5 : 1);
  const point = (d) => { const s = d < 0 ? first : d > length ? last : curve.sampleAt(d / Math.max(1e-6, length)); return s.position.clone().addScaledVector(s.tangent, d < 0 ? d : d > length ? d - length : 0); };
  const at = (d) => {
    const out = Math.min(1, (d < 0 ? -d : d > length ? d - length : 0) / cap), side = new THREE.Vector3().crossVectors(UP, point(d + half * 0.72).sub(point(d - half * 0.72)));
    if (side.lengthSq() < 1e-8) side.copy(first.bitangent);
    return { d, p: point(d), side: side.normalize(), round: Math.sqrt(1 - out * out) };
  };
  const on = (f, lane) => {
    const spread = 0.91 + 0.2 * fbm2D((f.d / scale) * 2, lane < 0 ? 17 : 3, seed + 71), p = f.p.clone().addScaledVector(f.side, lane * half * f.round * spread);
    const tuft = fbm2D((p.x * 4.7) / scale, (p.z * 4.7) / scale, seed + 17);
    p.y += ((0.003 + tuft * 0.01) * f.round * (1 - lane * lane) - 0.0012) * scale;
    return { p, tuft };
  };
  return { length, half, cap, span: length + cap * 1.55, at, on };
}
/** The ground of a meadow: fades out softly all round. */
function meadowTurf(R, scale, seed, pal) {
  const { length, cap } = R, lanes = [-1, -0.88, -0.62, -0.28, 0.28, 0.62, 0.88, 1], W = lanes.length, rows = [-1, -0.91, -0.68, -0.35].map((x) => x * cap), steps = Math.min(90, Math.max(1, Math.round(length / (scale * 0.13))));
  for (let i = 0; i <= (length ? steps : 0); i++) rows.push((i / steps) * length);
  for (const x of [0.35, 0.68, 0.91, 1]) rows.push(length + x * cap);
  const pos = [], col = [], uv = [], idx = [], c = new THREE.Color(), warm = pal.grassMid.clone().lerp(pal.grassTip, 0.4), tile = 0.3 * scale, S = THREE.MathUtils.smoothstep;
  rows.forEach((d, i) => {
    const f = R.at(d);
    for (const lane of lanes) {
      const { p, tuft } = R.on(f, lane), patch = fbm2D((p.x * 1.5) / scale, (p.z * 1.5) / scale, seed + 29);
      c.copy(pal.grassMid).lerp(pal.grassRoot, 0.12 + (1 - patch) * 0.2).lerp(warm, S(patch + (tuft - 0.5) * 0.22, 0.37, 0.64)).multiplyScalar(1.1);
      pos.push(p.x, p.y, p.z); uv.push(p.x / tile, p.z / tile); col.push(c.r, c.g, c.b, S((1 - Math.abs(lane)) * f.round, 0, 0.25) * S(f.round, 0, 0.42));
    }
    if (i) for (let j = 0; j < W - 1; j++) { const a = (i - 1) * W + j, n = a + W; idx.push(a, n, a + 1, a + 1, n, n + 1); }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 4)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
  // forceSinglePass: three.js otherwise draws a see-through two-sided part twice
  const mesh = new THREE.Mesh(g, new THREE.MeshToonMaterial({ vertexColors: true, transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false, map: getGrassTexture(true), forceSinglePass: true }));
  mesh.name = 'meadow_ground'; mesh.frustumCulled = false;
  return mesh;
}

// ---- flower meadows ----
// How tall each kind may stand (share of the brush size) and how high its lowest flower sits (share of the plant).
// Real heights in cm of the older meadow flowers (field poppy, meadow daisy, buttercup-like cup, cornflower, Queen Anne's lace).
// owner 2026-12-01 'stems are bad colors in some': flower stems are always a fresh green, whatever the meadow's grass colour;
// the grass itself keeps only part of a meadow's gold or dark tint and leans to the green of the open ground
const STEMS = ['#4f8a34', '#5b9440', '#478046'].map((c) => new THREE.Color(c)), OPEN_GREEN = new THREE.Color('#5c8f2c');
const OLD_CM = { poppy: 50, daisy: 45, cup: 35, cornflower: 60, lace: 90 };
const LOWEST = { cup: 0.6, daisy: 0.6, poppy: 0.78, lace: 0.78, dandelion: 0.5, crocus: 0.35, pansy: 0.35, bunchberry: 0.4, trillium: 0.45 };
// What sets a meadow apart: flowers and grass per metre of stroke, how high the grass is, its colour, rows, what else grows.
const STYLE = {
  meadow: { flowers: 10 }, toon: { flowers: 10 }, summer: { flowers: 10 },
  wood: { grass: 24, dark: 0.8, fern: 3 }, bluewood: { grass: 20, dark: 0.72, fern: 2.4, flowers: 9 },
  sunflower: { flowers: 5.5, grass: 40, high: 1.1 }, lavender: { flowers: 10, rows: 4, grass: 12, high: 0.45, tint: ['#9a9a55', 0.25] }, tulip: { flowers: 16, rows: 5, grass: 22, high: 0.6, stripes: true },
  prairie: { flowers: 7, grass: 50, high: 1.45, oat: 7, tint: ['#b59a45', 0.42] }, alpine: { flowers: 9, grass: 48, high: 0.5, tint: ['#8fa84a', 0.2] },
  cottage: { flowers: 7, grass: 30, high: 0.8 }, autumn: { flowers: 7, grass: 46, high: 1.2, oat: 4, tint: ['#b8862f', 0.5] },
  moon: { flowers: 9, grass: 40, high: 0.85, tint: ['#5f8f7a', 0.35] }, lupine: { flowers: 8, grass: 46, high: 0.95 },
  harvest: { flowers: 11, grass: 22, high: 0.8, wheat: 13, tint: ['#b59a45', 0.35] }, iris: { flowers: 8, grass: 44, high: 1.0, tint: ['#4f8f5a', 0.2] }
};
const room = new Map();
const newKind = (k) => k === 'lace2' || (!build[k] && !!KIND[k]);
/** How far a plant reaches from its root and how tall it is, for a height of 1. */
function reachOf(k) {
  if (!room.has(k)) { const a = shape(k).attributes.position, d = []; let top = 0; for (let i = 0; i < a.count; i++) { d.push(Math.hypot(a.getX(i), a.getZ(i))); top = Math.max(top, a.getY(i)); } d.sort((x, y) => x - y); room.set(k, { radius: d[Math.floor((d.length - 1) * (newKind(k) ? 0.9 : 1))], top }); }
  return room.get(k);
}
function paintFlowerMeadow(system, options, S, curve, pal, kind) {
  const { rng, scale } = S, R = meadowRibbon(curve, scale, S.seed), area = R.span / scale, style = STYLE[kind] ?? {}, wood = !!style.fern;
  const mix = Object.entries(MIX[kind]), kindOf = (k) => (k === 'lace2' ? KIND.lace : k === 'lace' ? null : KIND[k]), cell = 0.2 * scale, grid = new Map(), key = (x, z) => `${Math.floor(x / cell)},${Math.floor(z / cell)}`;
  const near = (p, fn) => { const cx = Math.floor(p.x / cell), cz = Math.floor(p.z / cell); for (let x = cx - 1; x <= cx + 1; x++) for (let z = cz - 1; z <= cz + 1; z++) for (const o of grid.get(`${x},${z}`) ?? []) if (fn(o)) return true; return false; };
  const dist = (u) => (curve.isPoint ? (u * 2 - 1) * R.cap : u * R.span - R.cap * 0.775), began = (u) => Math.min(0.66, u * 0.48 + 0.08);
  // owner 2026-12-01 'have more variations': flowers lean a little more, some stand slimmer or fuller
  let leanNow = null; plantLife(S.material);
  const add = (k, p, h, st, sway, a, b, c, tilt = 0.14, life = packLife()) => { const w = k === 'grass' ? 1 : 0.86 + rng() * 0.28; q1.setFromEuler(new THREE.Euler((rng() - 0.5) * tilt, rng() * 6.283, (rng() - 0.5) * tilt, 'YXZ')); if (leanNow) leanWith(q1, leanNow, rng); m4.compose(p, q1, s1.set(h * w, h, h * w)); bucket(S, k).add(m4, a, b, c, st, Math.min(1, st + 0.32), sway, rng(), rng() * 6.283, (rng() - 0.5) * 0.3, rng(), life); };
  // the meadow's own green, for its grass and its ground alike
  const tinted = (c) => { const t = c.clone(); if (style.tint) t.lerp(new THREE.Color(style.tint[0]), style.tint[1] * 0.45); return t.multiplyScalar(style.dark ?? 1); };
  pal = { ...pal, grassMid: tinted(pal.grassMid), grassRoot: tinted(pal.grassRoot), grassTip: tinted(pal.grassTip) };
  const green = pal.grassMid, gold = new THREE.Color('#b98a2c'), ear = new THREE.Color('#c98f2a'), pale = new THREE.Color('#f2d06b');
  // flowers first: different heights, and no two of one stroke into each other
  const count = Math.max(3, Math.round(area * (style.flowers ?? (kindOf(mix[0][0]) ? 8 : 11)) * S.density));
  // owner 2026-12-01 'more variations, more natural': each kind grows in patches of its own, with open spots in between
  // (fields in rows stay even), and every plant belongs to a family that shares height, lean, colour and age
  const pick = (p) => {
    const ws = mix.map(([, w], j) => (style.rows || mix.length === 1 ? w : w * (0.12 + fbm2D((p.x * 1.2) / scale + j * 9.7, (p.z * 1.2) / scale - j * 5.3, S.seed + 300 + j * 37)) ** 2));
    let r = rng() * ws.reduce((a, b) => a + b, 0); for (let j = 0; j < ws.length; j++) { if (r < ws[j]) return mix[j][0]; r -= ws[j]; } return mix[0][0];
  };
  for (let i = 0; i < count; i++) {
    for (let t = 0; t < 9; t++) {
      const u = (i + rng()) / count, f = R.at(dist(u)); if (f.round < 0.4) continue;
      const row = style.rows ? Math.floor(rng() * style.rows) : 0;
      const lane = style.rows ? ((row + 0.5) / style.rows) * 2 - 1 + (rng() - 0.5) * 0.1 : (rng() + rng() - 1) * 0.94, { p } = R.on(f, lane * (style.rows ? 0.86 : 1));
      if (!style.rows && fbm2D((p.x * 0.9) / scale, (p.z * 0.9) / scale, S.seed + 91) < 0.34 && rng() < 0.7) continue;
      const k = pick(p), about = kindOf(k), heavy = !!about || k === 'cornflower';
      const part = k === 'cornflower' && !about ? 'cup' : k, b = reachOf(part);
      // real heights, and no two plants alike
      // owner 2026-12-01 'ensure flower scale is logical': the older meadow flowers now also stand at their real height in cm
      const h = (about ? unitOf(k === 'lace2' ? 'lace' : k) : heightOf(OLD_CM[k] ?? 40) / b.top) * scale * stature(p, rng, scale, S.seed);
      const clear = h * b.radius * (heavy ? (style.rows ? 0.62 : 0.8) : 0.95) + 0.008 * scale;
      if (near(p, (o) => p.distanceToSquared(o.p) < (o.room + clear) ** 2)) continue;
      const st = Math.min(0.66, began(u) + 0.06 + rng() * 0.1), g = key(p.x, p.z); (grid.get(g) ?? grid.set(g, []).get(g)).push({ p, room: clear, st, head: h * b.top * (LOWEST[part] ?? 0.5) });
      vary(cA, STEMS[Math.floor(rng() * STEMS.length)], rng, 0.02, 0.05, 0.04);
      const L = lifeOf(p, rng, scale, S.seed, about ? shape(k).userData.stems ?? 1 : 1); leanNow = style.rows ? null : L.c;
      if (about) {
        const sets = about[2], set = sets[style.stripes ? (row + S.seed) % sets.length : Math.floor((rng() < 0.8 ? L.c.set : rng()) * sets.length)];
        add(k, p, h, st, 1.05, cA, ageColour(vary(cB, new THREE.Color(set[0]), rng, 0.035, 0.08, 0.09), L.age, L.c), vary(cC, new THREE.Color(set[1]), rng, 0.02, 0.05, 0.05), 0.22, packLife(L.keep, L.age));
        if (!style.rows && rng() < 0.2) { // a seedling beside its parent
          const a = rng() * 6.283, d = clear * (2.2 + rng()), c = p.clone().add(V(Math.cos(a) * d, 0, Math.sin(a) * d)), small = clear * 0.4;
          if (!near(c, (o) => c.distanceToSquared(o.p) < (o.room + small) ** 2)) { const ch = h * (0.3 + rng() * 0.2), gc = key(c.x, c.z); (grid.get(gc) ?? grid.set(gc, []).get(gc)).push({ p: c, room: small, st, head: ch * b.top * 0.5 }); add(k, c, ch, st, 1.05, cA, cB, cC, 0.22, packLife(1, -0.9)); }
        }
      }
      else if (k === 'cornflower') { const c = pal.cupFlowers[3]; add('cup', p, h, st, 1.05, cA, vary(cB, c.base, rng), vary(cC, c.center, rng)); }
      else if (k === 'cup') { const c = pal.cupFlowers[Math.floor(rng() * pal.cupFlowers.length)]; add(k, p, h, st, 1.05, cA, vary(cB, c.base, rng), vary(cC, c.center, rng)); }
      else if (k === 'daisy') add(k, p, h, st, 1.08, cA, vary(cB, pal.daisyPetal, rng, 0.01, 0.02, 0.02), vary(cC, pal.daisyCenter, rng));
      else if (k === 'poppy') { const c = pal.poppies[Math.floor(rng() * pal.poppies.length)]; add(k, p, h, st, 1.15, cA, vary(cB, c.base, rng), vary(cC, c.tip, rng)); }
      else add(k, p, h, st, 1.1, cA, vary(cB, pal.umbelTip, rng, 0.01, 0.02, 0.02), vary(cC, pal.umbelTip, rng, 0.01, 0.02, 0.02));
      break;
    }
  }
  leanNow = null;
  if (wood) { // fern crowns between the flowers
    const n = Math.max(1, Math.round(area * style.fern * S.density));
    for (let i = 0; i < n; i++) for (let t = 0; t < 6; t++) {
      const u = (i + rng()) / n, f = R.at(dist(u)); if (f.round < 0.5) continue;
      const { p } = R.on(f, (rng() * 2 - 1) * 0.8); if (near(p, (o) => p.distanceToSquared(o.p) < (o.room * 0.8 + 0.06 * scale) ** 2)) continue;
      vary(cA, green, rng, 0.02, 0.06, 0.05); const h = (0.16 + rng() * 0.07) * scale, st = began(u); for (let j = 0; j < 4; j++) add('fern', p, h, st, 0.8, cA, cA, cA); break;
    }
  }
  // grass: mostly short, lower towards the edge and always below the flowers beside it
  // tall grass or wheat in between
  for (const [what, n] of [['oat', style.oat], ['wheat', style.wheat]]) for (let i = 0, m = Math.round(area * (n ?? 0) * S.density); i < m; i++) {
    const u = (i + rng()) / m, f = R.at(dist(u)); if (f.round < 0.45) continue;
    const { p } = R.on(f, (rng() * 2 - 1) * 0.85); if (near(p, (o) => p.distanceToSquared(o.p) < (o.room * 0.5) ** 2)) continue;
    const st = began(u); if (what === 'wheat') add('wheat', p, (0.46 + rng() * 0.16) * scale, st, 0.8, vary(cA, gold, rng), vary(cB, ear, rng), vary(cC, pale, rng)); else add('oat', p, (0.46 + rng() * 0.2) * scale, st, 1.1, vary(cA, green, rng), vary(cB, pal.oatBase, rng), vary(cC, pal.oatHead, rng));
  }
  const grass = Math.round(area * (style.grass ?? 46) * S.density), high = style.high ?? 1, tintColour = new THREE.Color(style.tint?.[0] ?? '#ffffff');
  for (let i = 0; i < grass; i++) {
    const u = (i + rng()) / grass, f = R.at(dist(u)); if (f.round < 0.16) continue;
    const lane = (rng() * 2 - 1) * 0.98, { p, tuft } = R.on(f, lane);
    let h = (rng() < 0.6 ? 0.11 + rng() * 0.1 : 0.21 + rng() * 0.16) * scale * high * (1 - THREE.MathUtils.smoothstep(Math.abs(lane), 0.55, 1) * 0.53) * (0.75 + tuft * 0.4), st = Math.min(0.66, u * 0.48 + rng() * 0.1);
    near(p, (o) => { if (p.distanceToSquared(o.p) < (o.room + 0.04 * scale) ** 2) { h = Math.min(h, o.head - 0.018 * scale); st = Math.max(st, Math.min(0.66, o.st)); } return false; });
    h = Math.max(h, 0.025 * scale); grassColour(cA, rng, THREE.MathUtils.clamp(tuft, 0, 1));
    if (style.tint) cA.lerp(tintColour, style.tint[1] * 0.3); if (style.dark) cA.multiplyScalar(0.5 + 0.5 * style.dark);
    add('grass', p, h, st, 0.95, cA, cA, cA, 0.2);
  }
  return finish(system, options, S, 'light_meadow', options.ground === false ? null : meadowTurf(R, scale, S.seed, pal));
}

// ---- meadows ----
const MIX = {
  meadow: { redpoppy: 0.3, marguerite: 0.28, buttercup: 0.27, lace2: 0.15 }, // redrawn flowers in place of the blocky old poppy, daisy, cup and lace
  toon: { redpoppy: 0.38, marguerite: 0.3, buttercup: 0.32 },
  summer: { buttercup: 0.5, marguerite: 0.24, redpoppy: 0.14, lace2: 0.12 },
  spring: { daffodil: 0.32, crocus: 0.28, pansy: 0.2, anemone: 0.2 },
  canada: { aster: 0.24, susan: 0.22, coneflower: 0.2, fireweed: 0.16, paintbrush: 0.18 },
  wood: { trillium: 0.34, bunchberry: 0.26, columbine: 0.2, harebell: 0.2 },
  dandelion: { dandelion: 1 },
  // owner 2026-12-01: 'let's create more meadows, keep the ones we have'
  sunflower: { sunflower: 0.72, marguerite: 0.28 },
  lavender: { lavender: 1 },
  tulip: { tulip: 1 },
  prairie: { coneflower: 0.28, susan: 0.28, lupine: 0.18, lace2: 0.26 },
  alpine: { harebell: 0.28, forgetmenot: 0.24, paintbrush: 0.2, columbine: 0.14, marguerite: 0.14 },
  bluewood: { bluebell: 0.7, snowdrop: 0.16, trillium: 0.14 },
  cottage: { foxglove: 0.2, rose: 0.22, peony: 0.2, lavender: 0.2, marguerite: 0.18 },
  autumn: { aster: 0.34, susan: 0.26, dahlia: 0.2, coneflower: 0.2 },
  moon: { marguerite: 0.34, lace2: 0.22, snowdrop: 0.22, calla: 0.22 },
  lupine: { lupine: 0.6, marguerite: 0.4 },
  harvest: { redpoppy: 0.45, cornflower: 0.55 },
  iris: { iris: 0.55, calla: 0.2, forgetmenot: 0.25 },
  grass: {}, ground: {}, wheat: {}, clover: {}, fern: {} // no flowers
};
export function paintLightMeadow(system, points, options = {}) {
  const S = start(system, options), { rng, scale } = S, kind = options.mix ?? 'meadow';
  const names = Object.keys(MEADOW_PALETTES), pal = convertPalette(MEADOW_PALETTES[kind === 'meadow' && options.seed !== undefined ? names[Math.floor(rng() * names.length)] : names[0]]);
  const curve = sampleStrokeCurve(points);
  ownWind(S.material);
  if (Object.keys(MIX[kind] ?? {}).length) return paintFlowerMeadow(system, options, S, curve, pal, kind);
  const half = 0.5 * scale, tall = 0.42 * scale;
  const length = curve.isPoint ? half * 1.6 : curve.totalLength;
  const place = (u, lat) => { const s = curve.sampleAt(curve.isPoint ? 0.5 : u), taper = curve.isPoint ? 1 : 0.72 + 0.28 * Math.sin(u * Math.PI); return s.position.clone().addScaledVector(s.bitangent, lat * half * taper).addScaledVector(s.tangent, curve.isPoint ? (u - 0.5) * half * 1.5 : (u - 0.5) * half * 0.8 * (1 - Math.abs(lat) * 0.6)); };
  const add = (k, p, h, wide, st, sway, a, b, c) => { q1.setFromEuler(new THREE.Euler((rng() - 0.5) * 0.2, rng() * 6.283, (rng() - 0.5) * 0.2, 'YXZ')); m4.compose(p, q1, s1.set(h * wide, h, h * wide)); bucket(S, k).add(m4, a, b, c, st, Math.min(1, st + 0.32), sway, rng(), rng() * 6.283, (rng() - 0.5) * 0.4, rng(), (rng() - 0.5) * 2); };
  const lush = { ground: 0, wheat: 16, clover: 0, fern: 0, grass: 74 }[kind] ?? 46;
  const each = (perMetre, least, fn) => { const n = Math.max(least, Math.round((length / scale) * perMetre * S.density)); for (let i = 0; i < n; i++) fn((i + rng()) / n, rng() * 2 - 1); };
  if (kind === 'wheat') { const gold = new THREE.Color('#b98a2c'), ear = new THREE.Color('#c98f2a'), pale = new THREE.Color('#f2d06b'); each(18, 3, (u, l) => add('wheat', place(u, l * 0.75), tall * 1.75 * (0.82 + rng() * 0.3), 1, u * 0.5 + 0.05, 0.8, vary(cA, gold, rng), vary(cB, ear, rng), vary(cC, pale, rng))); }
  if (kind === 'grass') each(6, 1, (u, l) => add('oat', place(u, l * 0.7), tall * (1.1 + rng() * 0.35), 0.95, u * 0.5 + 0.08, 1.1, vary(cA, pal.grassMid, rng), vary(cB, pal.oatBase, rng), vary(cC, pal.oatHead, rng)));
  if (kind === 'clover') { const white = new THREE.Color('#f7f1e6'), pink = new THREE.Color('#d987b0'); each(44, 8, (u, l) => add('clover', place(u, l * 0.8), tall * (0.28 + rng() * 0.16), 1, u * 0.5 + 0.04, 0.5, vary(cA, pal.grassMid, rng, 0.03, 0.08, 0.06), cA, cA)); each(7, 1, (u, l) => { const c = vary(cB, rng() < 0.5 ? white : pink, rng); add('cloverBloom', place(u, l * 0.7), tall * (0.3 + rng() * 0.1), 1, u * 0.5 + 0.12, 0.6, pal.grassMid, c, c); }); }
  if (kind === 'fern') each(11, 4, (u, l) => { vary(cA, pal.grassMid, rng, 0.02, 0.06, 0.05).multiplyScalar(0.85); const p = place(u, l * 0.3), h = tall * (1.05 + rng() * 0.45); for (let k = 0; k < 2; k++) add('fern', p, h, 1, u * 0.5 + 0.05, 0.9, cA, cA, cA); });
  const grass = Math.round((length / scale) * lush * S.density);
  for (let i = 0; i < grass; i++) {
    const lat = rng() * 2 - 1, u = (i + rng()) / grass;
    vary(cA, pal.grassMid, rng, 0.03, 0.08, 0.07);
    add('grass', place(u, lat), tall * (kind === 'wheat' ? 0.55 : 1) * (0.5 + rng() * 0.55) * (1 - Math.abs(lat) * 0.35), 1.05, Math.min(0.66, u * 0.5 + rng() * 0.1), 0.95, cA, pal.grassTip, pal.oatHead);
  }
  const ground = options.ground === false || ['wheat', 'clover', 'fern'].includes(kind) ? null : meadowTurf(meadowRibbon(curve, scale, S.seed), scale, S.seed, pal);
  return finish(system, options, S, 'light_meadow', ground);
}

// ---- the Summer Meadow's own flowers, alone or in bunches, without grass ----
const SUMMER = { // part, colour, real height in cm
  daisy: ['daisy', 0, 50], golden: ['buttercup', 0, 45], apricot: ['buttercup', 1, 90], rose: ['buttercup', 2, 80], cornflower: ['buttercup', 3, 65],
  field_poppy: ['poppy', 0, 60], coral_poppy: ['poppy', 1, 60], crimson_poppy: ['poppy', 2, 60], lace: ['umbel', 0, 95]
};
/** One of the light shapes ('grass' for the carpet of meadow-day.html). */
export const lightShape = (k) => shape(k);
/** One grass for the open ground and for every meadow (owner 2026-12-01 'Yes, share it'): the same greens, drier where it grows thin.
 *  `thick` 0..1 = how lush the spot is. A meadow may add a little of its own tint on top. */
const GRASS_GREEN = new THREE.Color('#5c8f2c'), GRASS_DRY = new THREE.Color('#a3a646');
export function grassColour(out, rng, thick) {
  return out.copy(GRASS_GREEN).lerp(GRASS_DRY, THREE.MathUtils.clamp(0.5 * rng() * (1 - thick) + 0.12, 0, 1)).offsetHSL((rng() - 0.5) * 0.025, 0, (rng() - 0.5) * 0.05);
}
/** How tall a single flower stands at brush size 1 ('new_rose', 'from_summer_daisy'). */
export const flowerHeight = (variety) => heightOf(KIND[variety.slice(4)]?.[0] ?? SUMMER[variety.slice(12)]?.[2] ?? 45);
export function paintSummerFlowers(system, points, options = {}) {
  const S = start(system, options), { rng, scale } = S, [part, colour, cm] = SUMMER[options.summer] ?? SUMMER.daisy, k = `sum_${part}`;
  const pal = convertPalette(MEADOW_PALETTES[Object.keys(MEADOW_PALETTES)[0]]), curve = sampleStrokeCurve(points), h0 = (heightOf(cm) / reachOf(k).top) * scale;
  const c = part === 'buttercup' ? pal.cupFlowers[colour] : part === 'poppy' ? { base: pal.poppies[colour].base, center: pal.poppies[colour].tip } : part === 'daisy' ? { base: pal.daisyPetal, center: pal.daisyCenter } : { base: pal.umbelTip, center: pal.umbelTip };
  ownWind(S.material);
  for (const { p, u } of layOut(curve, options.layout ?? 'lone', h0 * reachOf(k).radius, rng)) {
    const h = h0 * (curve.isPoint && options.layout === 'lone' ? 1 : stature(p, rng, scale, S.seed)), st = Math.min(0.6, u * 0.5 + rng() * 0.08);
    q1.setFromEuler(new THREE.Euler((rng() - 0.5) * 0.1, rng() * 6.283, (rng() - 0.5) * 0.1, 'YXZ')); m4.compose(p, q1, s1.set(h, h, h));
    bucket(S, k).add(m4, vary(cA, pal.grassMid, rng), vary(cB, c.base, rng, 0.015, 0.04, 0.03), vary(cC, c.center, rng, 0.01, 0.03, 0.02), st, st + 0.36, 1, rng(), rng() * 6.283, 0, rng(), 0);
  }
  return finish(system, options, S, 'summer_flowers');
}

// ---- vines ----
const VINES = { // flower part, colours (of the Summer Meadow's four), flowers and leaves per metre
  rose: { part: 'vineCup', colours: [2, 2, 1], flowers: 6, leaves: 15 },
  cornflower: { part: 'vineCup', colours: [3], flowers: 6, leaves: 15 },
  daisy: { part: 'vineDaisy', colours: null, flowers: 6, leaves: 15 },
  mixed: { part: 'vineCup', colours: [0, 1, 2, 3], flowers: 10, leaves: 13 },
  leafy: { part: null, colours: null, flowers: 0, leaves: 26 }
};
export function paintLightVine(system, points, options = {}) {
  const S = start(system, options), { rng, scale } = S, kind = VINES[options.vine] ?? VINES.rose;
  const pal = convertPalette(MEADOW_PALETTES[Object.keys(MEADOW_PALETTES)[0]]);
  let pts = (points ?? []).map((p) => { const q = p.position ?? p; return V(q.x, q.y, q.z); });
  pts = pts.filter((p, i) => i === 0 || p.distanceToSquared(pts[i - 1]) > 1e-5);
  // a tap grows a short sprig of vine
  if (pts.length < 2) { const o = pts[0] ?? V(0, 0, 0); pts = [0, 1, 2, 3].map((i) => o.clone().add(V((i / 3 - 0.5) * 0.4 * scale, 0, 0))); }
  const curve = new THREE.CatmullRomCurve3(pts, false, 'centripetal', 0.5), length = Math.max(0.05, curve.getLength());
  const n = Math.max(4, Math.min(240, Math.round(length / (0.065 * scale)))), ph = rng() * 6.283, r0 = 0.0105 * scale;
  const at = (u) => { const p = curve.getPointAt(THREE.MathUtils.clamp(u, 0, 1)), t = curve.getTangentAt(THREE.MathUtils.clamp(u, 0, 1)); const side = V(-t.z, 0, t.x); if (side.lengthSq() < 1e-6) side.set(1, 0, 0); side.normalize(); const d = (u * length) / scale; return { p: p.addScaledVector(side, Math.sin(d * 13 + ph) * 0.02 * scale).add(V(0, (0.03 + 0.016 * Math.sin(d * 9 + ph * 2)) * scale, 0)), side, t }; };
  const stem = vary(new THREE.Color(), pal.grassMid, rng).multiplyScalar(0.9);
  const thick = (u) => r0 * (1 - 0.6 * u * u);
  for (let i = 0; i < n; i++) {
    const a = at(i / n).p, b = at((i + 1) / n).p, d = b.clone().sub(a), l = d.length(); if (l < 1e-6) continue;
    q1.setFromUnitVectors(UP, d.divideScalar(l)); m4.compose(a, q1, s1.set(thick(i / n), l * 1.06, thick(i / n)));
    const st = (i / n) * 0.62; bucket(S, 'piece').add(m4, stem, stem, stem, st, st + 0.05, 0, 0.5, 0, 0, 0.4, 0);
  }
  const leaves = Math.max(3, Math.round((length / scale) * kind.leaves * S.density));
  for (let i = 0; i < leaves; i++) {
    const u = (i + 0.3 + rng() * 0.4) / leaves, { p, side } = at(u), sgn = i % 2 ? 1 : -1, yaw = Math.atan2(side.x * sgn, side.z * sgn) + (rng() - 0.5) * 1.3;
    q1.setFromEuler(new THREE.Euler((rng() - 0.5) * 0.5, yaw, (rng() - 0.5) * 0.6, 'YXZ')); const s = (0.085 + rng() * 0.05) * scale * (1 - 0.25 * u); m4.compose(p, q1, s1.set(s, s, s));
    vary(cA, pal.grassMid, rng, 0.03, 0.08, 0.06); const st = u * 0.62 + 0.04; bucket(S, 'leaf').add(m4, cA, cA, cA, st, st + 0.14, 0.5, rng(), 0, 0, rng(), 0);
  }
  const flowers = kind.part ? Math.max(2, Math.round((length / scale) * kind.flowers * S.density)) : 0;
  for (let i = 0; i < flowers; i++) {
    const u = (i + 0.25 + rng() * 0.5) / flowers, { p, side } = at(u), sgn = i % 2 ? -1 : 1;
    q1.setFromUnitVectors(UP, V(0, 1, 0).addScaledVector(side, sgn * (0.45 + rng() * 0.55)).normalize()).multiply(new THREE.Quaternion().setFromAxisAngle(UP, rng() * 6.283));
    const s = (0.2 + rng() * 0.09) * scale; m4.compose(p, q1, s1.set(s, s, s));
    const c = kind.colours ? pal.cupFlowers[kind.colours[Math.floor(rng() * kind.colours.length)]] : null; const st = Math.min(0.78, u * 0.62 + 0.1);
    bucket(S, kind.part).add(m4, stem, vary(cB, c ? c.base : pal.daisyPetal, rng, 0.02, 0.04, 0.04), vary(cC, c ? c.center : pal.daisyCenter, rng), st, st + 0.2, 0.6, rng(), 0, 0, rng(), (rng() - 0.5) * 1.5);
  }
  return finish(system, options, S, 'light_vine');
}
