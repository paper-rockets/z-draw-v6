// NewFlowers.js
// Owner 2026-12-01 ('create addional variations of flowers we dont have', 'missing any wildflowers, native to canada', 'improve
// danilion'): twelve new light flowers, eight wild flowers of Canada and a dandelion, in the same toon style as the meadows. One instanced part each (one draw per line). Three colour sets each, picked from the seed. Sandbox only.
import * as THREE from 'three';
import { MeadowMeshBuilder, MeadowBucket, createRng, sampleStrokeCurve } from './SummerMeadowBrush.js';
import { createToonMeadowMaterial } from './ToonWildflowerField.js';
import { layOut, ownWind, turnHeads, clumpOf, lifeOf, packLife, leanWith, ageColour, plantLife } from './PlantLayout.js';
import { fbm2D } from './MeadowFieldBrush.js';

const UP = new THREE.Vector3(0, 1, 0);
const V = (x, y, z) => new THREE.Vector3(x, y, z);
const eq = (x, y) => new THREE.Quaternion().setFromEuler(new THREE.Euler(x, y, 0, 'YXZ'));
const face = (x, y, z) => new THREE.Quaternion().setFromUnitVectors(UP, V(x, y, z).normalize());
const TAU = Math.PI * 2;
// colour parts of the shader: 0 green, 1 petal (colour B), 2 petal with a dark eye (B to C), 3 centre (C), 4 petal from B to C.
// Every part carries the sway of the stem it sits on (flex), or it would drift off in the wind.

// ---- small tools ----
const stalk = (b, pts, r0, r1, segs, flex, flex0 = 0, round = 4) => b.addTube(pts.map((p) => V(...p)), r0, r1, round, segs, flex0, flex, 0.62, 0.96, 0);
const blade = (b, yaw, tilt, len, w, arch, segs = 3) => b.addGracefulBlade(V(Math.sin(yaw) * 0.012, 0, Math.cos(yaw) * 0.012), eq(tilt, yaw), len, w, arch, 0.012, segs, 0, 0.55, 0.62, 0.95, false);
/** A petal or leaf along +Z of the head: rows of [how far along, how wide]. Pitch below 0 opens upward. */
function petal(b, at, head, yaw, pitch, len, wide, rows, o = {}) {
  const { part = 1, flex = 0.8, lift = 0.1, cup = 0.12, curl = 0, r0 = 0.02, ao = 0.82, cols = 2, ruffle = 0 } = o;
  if (part !== 0) b.head = { c: at, a: V(0, 1, 0).applyQuaternion(head), slot: (b.slot = ((b.slot ?? 0) % 63) + 1) };
  const base = at.clone().add(V(Math.sin(yaw), 0, Math.cos(yaw)).multiplyScalar(r0).applyQuaternion(head)), q = head.clone().multiply(eq(pitch, yaw)), p = V(0, 0, 0);
  const k = b.pos.length / 3, n = cols + 1;
  for (const [t, w] of rows) for (let c = 0; c <= cols; c++) {
    const x = (c / cols) * 2 - 1;
    p.set(x * w * wide * 0.5, len * (lift * Math.sin(t * 2.6) - curl * t * t) + Math.abs(x) * w * wide * cup + ruffle * len * t * t * Math.sin(c * 2.4 + t * 5 + yaw * 3), t * len).applyQuaternion(q).add(base);
    b.pushVert(p.x, p.y, p.z, (x + 1) / 2, t, typeof flex === 'function' ? flex(t) : flex, ao + (1 - ao) * t, part, t);
  }
  for (let r = 0; r + 1 < rows.length; r++) for (let c = 0; c < cols; c++) {
    const a = k + r * n + c, d = a + n;
    if (rows[r][1] > 0) b.idx.push(a, d, a + 1);
    if (rows[r + 1][1] > 0) b.idx.push(a + 1, d, d + 1);
  }
  b.head = null;
}
const OVAL = [[0, 0.25], [0.35, 0.86], [0.7, 1], [0.92, 0.62], [1, 0.22]];
const POINTED = [[0, 0.25], [0.35, 0.9], [0.65, 0.95], [1, 0]];
const LONG = [[0, 0.5], [0.45, 1], [0.88, 0.8], [1, 0.3]];
const BROAD = [[0, 0.3], [0.3, 0.78], [0.62, 1], [0.88, 0.86], [1, 0.45]];
const LEAF = [[0, 0.06], [0.22, 0.75], [0.5, 1], [0.8, 0.55], [1, 0]];
const ring = (n, fn, turn = 0) => { for (let i = 0; i < n; i++) fn((i / n) * TAU + turn, i); };
/** A leaf that leaves the stem at height `flex` (so it sways with it). */
const leaf = (b, at, yaw, pitch, len, wide, flex, rows = LEAF, curl = 0.22) => petal(b, at, new THREE.Quaternion(), yaw, pitch, len, wide, rows, { part: 0, flex: (t) => Math.min(0.7, flex + 0.1 * t), lift: 0.16, cup: 0.16, curl, r0: 0.005, ao: 0.7 });
// An open dome's lowest ring sits 0.375 of its height above where it is put; lower it by that, so a centre always sits on
// its petals and stem (owner 2026-12-01 'ensure each flower remains connected': the coneflower cone floated above its petals).
const RIM = 0.375;
const dome = (b, at, head, rx, ry, rings, segs, part, flex, drop = 0) => { if (part !== 0) b.head = { c: at, a: V(0, 1, 0).applyQuaternion(head), centre: true }; b.addDome(at.clone().add(V(0, -drop - RIM * ry, 0).applyQuaternion(head)), head, rx, ry, rx, rings, segs, flex, 0.84, 1, part, false); b.head = null; };
/** Round surface along the head: rows of [height, radius]. */
function funnel(b, at, head, rows, segs, part, flex, frill = 0) {
  const k = b.pos.length / 3, p = V(0, 0, 0); b.head = { c: at, a: V(0, 1, 0).applyQuaternion(head), slot: 0 };
  rows.forEach(([h, r], i) => { for (let s = 0; s <= segs; s++) { const a = (s / segs) * TAU, f = i === rows.length - 1 ? 1 + frill * Math.cos(s * Math.PI) : 1; p.set(Math.sin(a) * r * f, h, Math.cos(a) * r * f).applyQuaternion(head).add(at); const t = i / (rows.length - 1); b.pushVert(p.x, p.y, p.z, s / segs, t, flex, 0.75 + 0.25 * t, part, t); } });
  for (let i = 0; i + 1 < rows.length; i++) for (let s = 0; s < segs; s++) { const a = k + i * (segs + 1) + s, d = a + segs + 1; b.idx.push(a, a + 1, d, a + 1, d + 1, d); }
  b.head = null;
}
/** The next flowering stem of a plant. A plant may leave out its later stems, so one shape gives plants with one, two or three heads. */
const next = (b) => { b.grp = (b.grp ?? -1) + 1; };
// Owner 2026-12-01 'the procedural part, can it generate more variations, more natural' ('All five'): every point of a flower
// head remembers how it folds shut into a bud (x, y, z), and, packed in w: how far it is from the middle of its head (it hangs
// by that when old), which stem it is on (x10) and which petal it is (x100, so a plant can have lost one). See plantLife().
const make = (fn) => () => {
  const b = new MeadowMeshBuilder(), life = [], push = b.pushVert.bind(b), rel = V(0, 0, 0), perp = V(0, 0, 0);
  b.pushVert = (x, y, z, ...rest) => {
    const i = (b.pos.length / 3) * 4, H = b.head; let dx = 0, dy = 0, dz = 0, far = 0, slot = 0;
    if (H) {
      rel.set(x, y, z).sub(H.c); const along = rel.dot(H.a); perp.copy(rel).addScaledVector(H.a, -along); far = Math.min(0.99, perp.length());
      if (H.centre) { dx = rel.x * -0.3; dy = rel.y * -0.3; dz = rel.z * -0.3; }
      else { const up = Math.max(along, 0) + far * 0.8; dx = H.c.x + H.a.x * up + perp.x * 0.2 - x; dy = H.c.y + H.a.y * up + perp.y * 0.2 - y; dz = H.c.z + H.a.z * up + perp.z * 0.2 - z; slot = H.slot; }
    }
    life[i] = dx; life[i + 1] = dy; life[i + 2] = dz; life[i + 3] = 1 + far + 10 * (b.grp ?? 0) + 100 * slot; b.stems = Math.max(b.stems ?? 1, (b.grp ?? 0) + 1);
    push(x, y, z, ...rest);
  };
  fn(b);
  const g = b.finish(0.14), all = new Float32Array(g.attributes.position.count * 4);
  for (let i = 0; i < all.length; i++) all[i] = life[i] ?? (i % 4 === 3 ? 1 : 0);
  g.setAttribute('aBloom', new THREE.BufferAttribute(all, 4)); g.userData.stems = b.stems ?? 1;
  // a head that turns to the sun: marked point by point, with the spot it turns about
  if (b.headFrom !== undefined) { const n = g.attributes.position.count; g.setAttribute('aHead', new THREE.BufferAttribute(Float32Array.from({ length: n }, (_, i) => (i >= b.headFrom ? 1 : 0)), 1)); g.userData.pivot = b.pivot; }
  return g;
};

// ---- the twelve ----
const build = {
  daffodil: make((b) => {
    ring(4, (y, i) => blade(b, y, 0.16 + (i % 2) * 0.14, 0.74 - (i % 2) * 0.14, 0.05, 0.16), 0.3);
    for (const [pts, axis, s, fl] of [[[[0, 0, 0], [0.01, 0.5, 0.01], [0.03, 0.86, 0.05], [0.04, 0.9, 0.13]], [0.12, 0.42, 1], 1, 0.88], [[[0.03, 0, -0.02], [0.13, 0.34, 0], [0.25, 0.56, 0.04], [0.31, 0.58, 0.1]], [0.7, 0.45, 0.9], 0.82, 0.58]]) {
      next(b); const a = stalk(b, pts, 0.013, 0.009, 4, fl), h = face(...axis);
      ring(6, (y, i) => petal(b, a.apex, h, y, -0.06 - (i % 2) * 0.14, 0.2 * s, 0.135 * s, POINTED, { flex: fl, lift: 0.06, curl: 0.06, r0: 0.015 }), 0.2);
      funnel(b, a.apex, h, [[0, 0.036 * s], [0.06 * s, 0.05 * s], [0.12 * s, 0.056 * s], [0.14 * s, 0.078 * s]], 12, 3, fl, 0.09);
    }
  }),
  anemone: make((b) => {
    ring(4, (y, i) => leaf(b, V(0, 0.02, 0), y, -0.4, 0.32, 0.13, 0.05, [[0, 0.1], [0.4, 0.9], [0.6, 0.45], [0.75, 0.8], [1, 0]]), 0.5);
    for (const [pts, axis, s, fl] of [[[[0, 0, 0], [0.02, 0.45, 0], [0.04, 0.9, 0.03]], [0.22, 1, 0.5], 1, 0.9], [[[0.01, 0, 0.01], [-0.08, 0.35, 0.05], [-0.15, 0.62, 0.1]], [-0.5, 1, 0.5], 0.8, 0.66]]) {
      next(b); const a = stalk(b, pts, 0.013, 0.008, 3, fl), h = face(...axis);
      ring(3, (y) => petal(b, a.apex.clone().add(V(0, -0.07, 0)), h, y, -0.25, 0.13, 0.07, LEAF, { part: 0, flex: fl * 0.93, r0: 0.004 }));
      ring(8, (y, i) => petal(b, a.apex, h, y, i % 2 ? -0.34 : -0.16, 0.185 * s, 0.135 * s, OVAL, { flex: fl, lift: 0.1, cup: 0.14 }));
      dome(b, a.apex, h, 0.042 * s, 0.05 * s, 3, 8, 3, fl, -0.004);
      ring(9, (y) => petal(b, a.apex, h, y, -0.5, 0.075 * s, 0.014, [[0, 1], [0.7, 0.6], [1, 1.5]], { part: 3, flex: fl, cols: 1, lift: 0.1, r0: 0.03 * s }));
    }
  }),
  coneflower: make((b) => {
    ring(3, (y) => leaf(b, V(0, 0.02, 0), y, -0.5, 0.34, 0.12, 0.04), 0.2);
    for (const [pts, axis, s, fl] of [[[[0, 0, 0], [0.02, 0.5, 0.01], [0.03, 0.96, 0.02]], [0.12, 1, 0.2], 1, 0.94], [[[0.01, 0, 0], [0.1, 0.4, 0.03], [0.17, 0.72, 0.05]], [0.4, 1, 0.2], 0.8, 0.74]]) {
      next(b); const a = stalk(b, pts, 0.014, 0.01, 3, fl), h = face(...axis);
      leaf(b, a.pointAt(0.4), 2 + fl * 5, -0.45, 0.22, 0.07, 0.3);
      ring(12, (y, i) => petal(b, a.apex, h, y, 0.42 + (i % 3) * 0.1, 0.2 * s, 0.07 * s, LONG, { flex: fl, lift: 0.14, curl: 0.12, r0: 0.05 * s, cup: -0.1 }));
      dome(b, a.apex, h, 0.076 * s, 0.1 * s, 4, 9, 3, fl, 0.012);
    }
  }),
  susan: make((b) => {
    ring(4, (y) => leaf(b, V(0, 0.02, 0), y, -0.35, 0.3, 0.12, 0.04));
    for (const [pts, axis, s, fl] of [[[[0, 0, 0], [0.01, 0.42, 0.01], [0.04, 0.82, 0.02]], [0.2, 1, 0.45], 1, 0.82], [[[0.01, 0, 0], [-0.07, 0.32, 0.02], [-0.16, 0.62, 0.06]], [-0.45, 1, 0.4], 0.86, 0.64], [[[0, 0, 0.01], [0.07, 0.24, 0.06], [0.14, 0.44, 0.12]], [0.5, 1, 0.6], 0.7, 0.48]]) {
      next(b); const a = stalk(b, pts, 0.012, 0.008, 2, fl), h = face(...axis);
      ring(11, (y, i) => petal(b, a.apex, h, y, i % 2 ? -0.06 : 0.1, 0.17 * s, 0.076 * s, LONG, { flex: fl, lift: 0.08, curl: 0.08, r0: 0.036 * s, cup: 0.06, cols: 1 }));
      dome(b, a.apex, h, 0.056 * s, 0.07 * s, 3, 8, 3, fl, 0.012);
    }
  }),
  dahlia: make((b) => {
    const a = stalk(b, [[0, 0, 0], [0.015, 0.4, 0.01], [0.03, 0.8, 0.03]], 0.018, 0.013, 3, 0.8), h = face(0.12, 1, 0.5);
    for (const [t, y] of [[0.2, 0.4], [0.2, 3.5], [0.46, 1.9], [0.46, 5]]) leaf(b, a.pointAt(t), y, -0.35, 0.26, 0.15, 0.8 * t);
    for (const [n, pitch, len, r0, turn] of [[12, 0.14, 0.2, 0.05, 0], [11, -0.24, 0.17, 0.04, 0.27], [9, -0.62, 0.13, 0.03, 0.1], [6, -1.02, 0.09, 0.016, 0.4]]) ring(n, (y) => petal(b, a.apex.clone().add(V(0, (0.2 - len) * 0.2, 0)), h, y, pitch, len, 0.092, [[0, 0.4], [0.5, 1], [0.8, 0.8], [1, 0]], { flex: 0.8, lift: 0.08, cup: 0.3, r0 }), turn);
    dome(b, a.apex, h, 0.07, 0.055, 2, 8, 1, 0.8);
    b.grp = 1; const c = stalk(b, [[0.01, 0.3, 0.01], [-0.06, 0.5, 0.02], [-0.11, 0.62, 0.03]], 0.01, 0.008, 2, 0.6, 0.3);
    ring(6, (y) => petal(b, c.apex, face(-0.3, 1, 0.1), y, -1.15, 0.1, 0.07, POINTED, { flex: 0.6, cup: 0.25, r0: 0.02 }));
  }),
  hibiscus: make((b) => {
    const m = stalk(b, [[0, 0, 0], [0.01, 0.35, 0], [0.04, 0.72, 0.02]], 0.02, 0.012, 3, 0.72);
    for (const [t, y] of [[0.22, 0.2], [0.3, 2.5], [0.42, 4.4], [0.55, 1.2], [0.68, 3.5], [0.8, 5.5]]) leaf(b, m.pointAt(t), y, -0.3, 0.23, 0.17, 0.72 * t, [[0, 0.1], [0.25, 0.95], [0.55, 0.8], [1, 0]]);
    b.grp = 1; const side = stalk(b, [[0.02, 0.36, 0.01], [-0.12, 0.46, 0.06], [-0.24, 0.5, 0.12]], 0.01, 0.008, 2, 0.5, 0.36); b.grp = 0;
    for (const [at, axis, s, fl] of [[m.apex, [0.2, 0.75, 0.9], 1, 0.72], [side.apex, [-0.5, 0.7, 0.9], 0.74, 0.5]]) {
      const h = face(...axis); b.grp = at === side.apex ? 1 : 0;
      ring(5, (y) => petal(b, at, h, y, -0.36, 0.24 * s, 0.23 * s, BROAD, { part: 2, flex: fl, lift: 0.12, curl: 0.16, cup: 0.04, cols: 3, ruffle: 0.035, r0: 0.01 }));
      const tip = at.clone().add(V(0.01, 0.2 * s, 0.01).applyQuaternion(h));
      b.addTube([at.clone(), at.clone().add(V(0, 0.1 * s, 0).applyQuaternion(h)), tip], 0.009 * s, 0.007 * s, 4, 2, fl, fl, 0.9, 1, 3);
      dome(b, tip, h, 0.022 * s, 0.035 * s, 2, 6, 3, fl, 0.02);
    }
  }),
  crocus: make((b) => {
    ring(6, (y, i) => blade(b, y, 0.22 + (i % 2) * 0.2, 0.62 - (i % 3) * 0.1, 0.034, 0.22), 0.2);
    for (const [pts, axis, s, fl] of [[[[0, 0, 0], [0.01, 0.16, 0.01], [0.01, 0.3, 0.02]], [0.05, 1, 0.1], 1, 0.5], [[[0.03, 0, 0.03], [0.1, 0.12, 0.06], [0.16, 0.22, 0.08]], [0.35, 1, 0.2], 0.84, 0.4], [[[-0.03, 0, 0.01], [-0.11, 0.1, 0.04], [-0.17, 0.17, 0.05]], [-0.4, 1, 0.2], 0.76, 0.34]]) {
      next(b); const a = stalk(b, pts, 0.015, 0.02, 2, fl), h = face(...axis);
      ring(6, (y, i) => petal(b, a.apex, h, y, i % 2 ? -1.24 : -1.06, 0.36 * s, 0.17 * s, [[0, 0.3], [0.3, 0.85], [0.62, 1], [0.86, 0.6], [1, 0.1]], { flex: fl, lift: -0.16, cup: 0.22, r0: 0.02 * s, curl: 0.02 }));
      ring(3, (y) => petal(b, a.apex, h, y, -1.35, 0.3 * s, 0.035, [[0, 0.4], [0.7, 0.5], [1, 1]], { part: 3, flex: fl, cols: 1, r0: 0.004, lift: 0 }));
    }
  }),
  snowdrop: make((b) => {
    ring(5, (y, i) => blade(b, y, 0.18 + (i % 2) * 0.2, 0.62 - (i % 3) * 0.08, 0.05, 0.16), 0.5);
    for (const [pts, s, fl, turn] of [[[[0, 0, 0], [0, 0.5, 0.01], [0.04, 0.84, 0.05], [0.15, 0.84, 0.09], [0.19, 0.76, 0.1]], 1, 0.8, 0], [[[0.02, 0, 0.01], [-0.06, 0.38, 0], [-0.13, 0.64, 0.03], [-0.23, 0.64, 0.06], [-0.26, 0.56, 0.07]], 0.9, 0.62, 1], [[[0, 0, 0.02], [0.02, 0.3, 0.1], [0.04, 0.48, 0.17], [0.07, 0.47, 0.25], [0.08, 0.41, 0.27]], 0.78, 0.46, 2]]) {
      next(b); const a = stalk(b, pts, 0.012, 0.006, 8, fl, 0, 3), down = new THREE.Quaternion().setFromAxisAngle(V(1, 0, 0), Math.PI);
      dome(b, a.apex, down, 0.026 * s, 0.05 * s, 2, 6, 0, fl, 0.03);
      ring(3, (y) => petal(b, a.apex, down, y, -0.92, 0.23 * s, 0.14 * s, [[0, 0.2], [0.4, 0.8], [0.7, 1], [0.92, 0.6], [1, 0.1]], { flex: fl, lift: 0.05, cup: 0.26, r0: 0.008 }), turn);
      ring(3, (y) => petal(b, a.apex, down, y, -1.25, 0.13 * s, 0.07 * s, OVAL, { part: 4, flex: fl, cup: 0.24, r0: 0.006, cols: 1 }), turn + 1.05);
    }
  }),
  pansy: make((b) => {
    ring(6, (y, i) => leaf(b, V(0, 0.02, 0), y, -0.35 - (i % 2) * 0.35, 0.3, 0.15, 0.05, [[0, 0.1], [0.3, 0.9], [0.6, 1], [0.85, 0.6], [1, 0]]), 0.2);
    for (const [pts, axis, s, fl] of [[[[0, 0, 0], [0.02, 0.4, 0], [0.03, 0.66, 0.06]], [0.05, 0.5, 1], 1, 0.66], [[[0.02, 0, 0], [0.12, 0.28, 0.04], [0.2, 0.46, 0.1]], [0.5, 0.5, 1], 0.9, 0.46], [[[-0.02, 0, 0], [-0.12, 0.22, 0.05], [-0.2, 0.36, 0.12]], [-0.55, 0.5, 1], 0.84, 0.38]]) {
      next(b); const a = stalk(b, pts, 0.012, 0.009, 2, fl), h = face(...axis);
      const P = (yaw, len, wide, part, up) => petal(b, a.apex.clone().add(V(0, up, 0).applyQuaternion(h)), h, yaw, -0.06, len * s, wide * s, BROAD, { part, flex: fl, lift: 0.05, curl: 0.04, r0: 0.004, cols: 2 });
      P(Math.PI - 0.42, 0.2, 0.2, 1, 0); P(Math.PI + 0.42, 0.2, 0.2, 1, 0.004);
      P(1.62, 0.17, 0.17, 2, 0.012); P(-1.62, 0.17, 0.17, 2, 0.012); P(0, 0.19, 0.24, 2, 0.02);
      dome(b, a.apex, h, 0.02 * s, 0.02 * s, 2, 6, 3, fl, -0.022);
    }
  }),
  calla: make((b) => {
    for (const [y, l] of [[0.6, 0.5], [2.8, 0.44], [4.6, 0.4]]) { const a = stalk(b, [[0, 0, 0], [Math.sin(y) * 0.05, 0.2, Math.cos(y) * 0.05], [Math.sin(y) * 0.12, 0.36, Math.cos(y) * 0.12]], 0.013, 0.01, 2, 0.34); leaf(b, a.apex, y, -0.75, l, 0.2, 0.34, [[0, 0.5], [0.15, 1], [0.45, 0.85], [0.75, 0.45], [1, 0]], 0.3); }
    for (const [pts, turn, s, fl] of [[[[0, 0, 0], [0.01, 0.42, 0], [0.02, 0.78, 0.02]], 0.5, 1, 0.76], [[[0.02, 0, 0.02], [0.1, 0.32, 0.03], [0.17, 0.56, 0.04]], 1.4, 0.84, 0.56]]) {
      next(b); const a = stalk(b, pts, 0.017, 0.014, 3, fl), k = b.pos.length / 3, R = 4, S = 12, h = face(Math.sin(turn) * 0.16, 1, Math.cos(turn) * 0.16).multiply(new THREE.Quaternion().setFromAxisAngle(UP, turn)), p = V(0, 0, 0);
      // one leaf-like sheet rolled into a funnel: the front edge folds out to a tip, the back stands up
      for (let r = 0; r <= R; r++) for (let c = 0; c <= S; c++) {
        const t = r / R, g = (c / S) * 2 - 1, an = g * Math.PI * 1.06, front = Math.max(0, Math.cos(an)), rad = (0.02 + 0.05 * t + 0.075 * t * t * t) * s, out = front ** 3 * 0.13 * t ** 4 * s;
        p.set(Math.sin(an) * (rad + Math.abs(g) * 0.004), (0.3 * t + (1 - front) * 0.015 * t - Math.abs(g) ** 3 * 0.1 * t) * s + front ** 3 * 0.05 * t ** 3 * s, Math.cos(an) * rad + out).applyQuaternion(h).add(a.apex);
        b.pushVert(p.x, p.y, p.z, c / S, t, fl, 0.8 + 0.2 * t, 1, 0.1 + 0.9 * t);
      }
      for (let r = 0; r < R; r++) for (let c = 0; c < S; c++) { const q = k + r * (S + 1) + c, d = q + S + 1; b.idx.push(q, q + 1, d, q + 1, d + 1, d); }
      b.addTube([a.apex.clone(), a.apex.clone().add(V(0, 0.12 * s, 0).applyQuaternion(h)), a.apex.clone().add(V(0, 0.24 * s, 0.01).applyQuaternion(h))], 0.018 * s, 0.01 * s, 5, 2, fl, fl, 0.9, 1, 3);
    }
  }),
  allium: make((b) => {
    ring(4, (y, i) => blade(b, y, 0.4 + (i % 2) * 0.25, 0.5, 0.06, 0.24), 0.4);
    const a = stalk(b, [[0, 0, 0], [0.01, 0.5, 0], [0.02, 0.92, 0.01]], 0.014, 0.011, 3, 0.9), c = a.apex.clone().add(V(0, 0.1, 0)), N = 46, d = V(0, 0, 0);
    b.addDome(c.clone().add(V(0, -0.1, 0)), new THREE.Quaternion(), 0.1, 0.2, 0.1, 4, 8, 0.9, 0.5, 0.8, 1, true);
    for (let i = 0; i < N; i++) { // little four-pointed stars over the globe
      const y = 1 - ((i + 0.5) / N) * 1.94, r = Math.sqrt(Math.max(0, 1 - y * y)), an = i * 2.39996; d.set(Math.cos(an) * r, y, Math.sin(an) * r);
      const h = face(d.x, d.y, d.z), k = b.pos.length / 3, o = c.clone().addScaledVector(d, 0.118 + (i % 3) * 0.012), q = V(0, 0, 0);
      q.copy(o); b.pushVert(q.x, q.y, q.z, 0.5, 0, 0.9, 0.85, 1, 0.15);
      for (let j = 0; j < 8; j++) { const e = (j / 8) * TAU + i, l = j % 2 ? 0.014 : 0.052; q.set(Math.sin(e) * l, j % 2 ? 0.002 : 0.022, Math.cos(e) * l).applyQuaternion(h).add(o); b.pushVert(q.x, q.y, q.z, 0.5, 1, 0.9, 1, 1, j % 2 ? 0.4 : 1); }
      for (let j = 0; j < 8; j++) b.idx.push(k, k + 1 + j, k + 1 + ((j + 1) % 8));
    }
  }),
  bleeding: make((b) => {
    for (const [y, l] of [[0.4, 0.4], [2.2, 0.36], [3.9, 0.4], [5.3, 0.34]]) { const a = stalk(b, [[0, 0, 0], [Math.sin(y) * 0.06, 0.18, Math.cos(y) * 0.06], [Math.sin(y) * 0.14, 0.32, Math.cos(y) * 0.14]], 0.01, 0.008, 2, 0.3); for (const t of [-0.75, 0, 0.75]) leaf(b, a.apex, y + t, -0.2, l * (t ? 0.55 : 0.75), 0.12, 0.3); }
    for (const [pts, n, s, fl] of [[[[0, 0, 0], [-0.02, 0.48, 0.01], [0.04, 0.84, 0.04], [0.26, 1.0, 0.1], [0.5, 0.94, 0.15], [0.62, 0.8, 0.17]], 6, 1, 0.8], [[[-0.01, 0, 0], [-0.05, 0.36, 0.02], [-0.14, 0.62, 0.06], [-0.34, 0.7, 0.13], [-0.5, 0.58, 0.17]], 4, 0.85, 0.6]]) {
      next(b); const a = stalk(b, pts, 0.012, 0.005, 10, fl, 0, 3);
      for (let i = 0; i < n; i++) {
        const t = 0.6 + (i / (n - 1)) * 0.39, top = a.pointAt(t), z = (0.118 - i * 0.009) * s, o = top.clone().add(V(0, -0.045 * s, 0));
        b.addTube([top.clone(), top.clone().add(V(0, -0.02, 0)), o.clone()], 0.003, 0.003, 3, 1, fl * t, fl * t, 0.8, 0.9, 0);
        // a small plump heart hanging point down
        const H = [[0, -0.14], [0.3, 0.06], [0.52, -0.06], [0.58, -0.34], [0.42, -0.72], [0.1, -1.04], [-0.1, -1.04], [-0.42, -0.72], [-0.58, -0.34], [-0.52, -0.06], [-0.3, 0.06]];
        const yaw = i * 0.5, X = V(Math.cos(yaw), 0, -Math.sin(yaw)), Z = V(Math.sin(yaw), 0, Math.cos(yaw)), k = b.pos.length / 3, put = (x, y, d, g, sh) => { const q = o.clone().addScaledVector(X, x * z).addScaledVector(Z, d * z); q.y += y * z; b.pushVert(q.x, q.y, q.z, 0.5 + x, g, fl * t, sh, 1, g); };
        put(0, -0.42, 0.34, 0.75, 1); put(0, -0.42, -0.34, 0.75, 0.9); H.forEach(([x, y]) => put(x, y, 0, 0.3 - y * 0.2, 0.85));
        for (let j = 0; j < H.length; j++) { const p0 = k + 2 + j, p1 = k + 2 + ((j + 1) % H.length); b.idx.push(k, p1, p0, k + 1, p0, p1); }
        const w = o.clone().add(V(0, -1 * z, 0)); b.addDome(w.add(V(0, -0.36 * z, 0)), new THREE.Quaternion(), 0.13 * z, 0.42 * z, 0.13 * z, 1, 4, fl * t, 0.9, 1, 3, false);
      }
    }
  }),

  // ---- wild flowers of Canada, and a dandelion ----
  trillium: make((b) => {
    for (const [x, z, h1, turn, s] of [[0, 0, 0.56, 0.2, 1], [0.2, -0.04, 0.38, 1.2, 0.72]]) {
      next(b); const a = stalk(b, [[x * 0.15, 0, z * 0.15], [x * 0.7, h1 * 0.6, z * 0.7], [x, h1, z]], 0.014, 0.011, 2, h1), top = a.apex.clone().add(V(0.02, 0.15 * s, 0.05 * s)), fl = h1 + 0.12;
      ring(3, (y) => leaf(b, a.apex, y, -0.2, 0.34 * s, 0.31 * s, h1, [[0, 0.06], [0.2, 0.75], [0.45, 1], [0.75, 0.62], [1, 0]], 0.26), turn);
      b.addTube([a.apex.clone(), top.clone()], 0.009, 0.008, 4, 1, h1, fl, 0.7, 0.9, 0);
      const h = face(0.1, 0.8, 0.5);
      ring(3, (y) => petal(b, top, h, y, -0.08, 0.2 * s, 0.07 * s, LEAF, { part: 0, flex: 0.46, r0: 0.004 }), turn + 1.05);
      ring(3, (y) => petal(b, top, h, y, -0.36, 0.27 * s, 0.235 * s, [[0, 0.16], [0.3, 0.75], [0.58, 1], [0.82, 0.74], [1, 0.08]], { flex: fl, lift: 0.14, curl: 0.2, cup: 0.1, cols: 3, ruffle: 0.02, r0: 0.008 }), turn);
      ring(6, (y) => petal(b, top, h, y, -1.05, 0.085 * s, 0.022 * s, [[0, 0.6], [0.6, 1], [1, 0.5]], { part: 3, flex: fl, cols: 1, r0: 0.012 * s }));
    }
  }),
  fireweed: make((b) => {
    const a = stalk(b, [[0, 0, 0], [0.015, 0.4, 0.01], [0.0, 0.75, 0.02], [0.03, 1.08, 0.03]], 0.014, 0.004, 4, 1);
    for (let i = 0; i < 11; i++) { const t = 0.1 + i * 0.04; leaf(b, a.pointAt(t), i * 2.4, -0.5 - i * 0.03, 0.24 - i * 0.009, 0.05, t, [[0, 0.3], [0.35, 1], [1, 0]]); }
    for (let i = 0; i < 13; i++) {
      const t = 0.5 + (i / 12) * 0.3, y = i * 2.4, s = 1 - i * 0.034, o = a.pointAt(t).clone(), e = o.clone().add(V(Math.sin(y) * 0.085 * s, 0.035, Math.cos(y) * 0.085 * s)), h = face(Math.sin(y), 0.5, Math.cos(y));
      b.addTube([o, e], 0.005, 0.005, 3, 1, t, t, 0.8, 0.9, 3);
      ring(4, (w, k) => petal(b, e, h, w, -0.12, 0.092 * s, 0.085 * s, [[0, 0.25], [0.5, 0.9], [0.85, 0.9], [1, 0.3]], { flex: t, cols: 1, lift: 0.08, r0: 0.003 }), 0.78);
      petal(b, e, h, 0, -1.3, 0.06 * s, 0.012, [[0, 1], [1, 1]], { part: 3, flex: t, cols: 1, r0: 0 });
    }
    for (let i = 0; i < 12; i++) { const t = 0.82 + i * 0.015, y = i * 2.4; petal(b, a.pointAt(t), new THREE.Quaternion(), y, -0.15 - i * 0.1, 0.085 - i * 0.004, 0.03, [[0, 0.2], [0.65, 1], [1, 0]], { part: 3, flex: t, cols: 2, cup: 0.4, r0: 0.002 }); }
  }),
  columbine: make((b) => {
    for (const [y, l, hh] of [[0.5, 0.2, 0.3], [2.6, 0.22, 0.26], [4.6, 0.2, 0.34]]) { const a = stalk(b, [[0, 0, 0], [Math.sin(y) * 0.07, hh * 0.6, Math.cos(y) * 0.07], [Math.sin(y) * 0.15, hh, Math.cos(y) * 0.15]], 0.008, 0.006, 1, hh, 0, 3); for (const t of [-1.25, 0, 1.25]) leaf(b, a.apex, y + t, -0.25, l * (t ? 0.8 : 1), 0.18, hh, [[0, 0.1], [0.45, 0.75], [0.85, 1], [1, 0.6]]); }
    for (const [pts, s, fl, lean] of [[[[0, 0, 0], [-0.01, 0.5, 0.01], [0.02, 0.92, 0.03], [0.1, 1.02, 0.09], [0.16, 0.95, 0.13]], 1, 0.95, [0.22, -1, 0.35]], [[[0.01, 0, 0], [-0.06, 0.4, 0.04], [-0.14, 0.7, 0.08], [-0.22, 0.76, 0.14], [-0.27, 0.69, 0.17]], 0.86, 0.7, [-0.3, -1, 0.4]]]) {
      next(b); const a = stalk(b, pts, 0.011, 0.006, 6, fl, 0, 3), h = face(...lean), at = (x, y, z) => a.apex.clone().add(V(x, y, z).applyQuaternion(h));
      ring(5, (y) => {
        const X = Math.sin(y), Z = Math.cos(y);
        // spur: a hollow horn that points back up, with the yellow cup in front
        b.addTube([at(X * 0.066 * s, 0.07 * s, Z * 0.066 * s), at(X * 0.05 * s, -0.05 * s, Z * 0.05 * s), at(X * 0.024 * s, -0.17 * s, Z * 0.024 * s)], 0.034 * s, 0.008 * s, 4, 2, fl, fl, 1, 0.78, 1);
        petal(b, at(X * 0.03 * s, 0.06 * s, Z * 0.03 * s), h, y, -1.05, 0.1 * s, 0.075 * s, [[0, 0.8], [0.6, 1], [1, 0.35]], { part: 3, flex: fl, cols: 2, cup: 0.2, r0: 0.02 * s });
        petal(b, at(0, 0.01, 0), h, y + 0.628, -0.5, 0.19 * s, 0.095 * s, [[0, 0.3], [0.4, 1], [0.7, 0.8], [1, 0]], { flex: fl, cup: 0.12, lift: 0.1, curl: 0.12, r0: 0.012 });
      });
      ring(7, (y) => petal(b, at(0, 0.06 * s, 0), h, y, -1.36, 0.15 * s, 0.012, [[0, 1], [1, 1.4]], { part: 3, flex: fl, cols: 1, lift: 0, r0: 0.008 }));
    }
  }),
  harebell: make((b) => {
    ring(6, (y, i) => blade(b, y, 0.45 + (i % 2) * 0.25, 0.36, 0.024, 0.12, 2), 0.2);
    for (const [pts, s, fl, turn] of [[[[0, 0, 0], [0.0, 0.45, 0.01], [0.03, 0.84, 0.03], [0.09, 0.91, 0.07], [0.12, 0.85, 0.09]], 1, 0.86, 0.1], [[[0, 0, 0], [-0.06, 0.36, 0.03], [-0.13, 0.64, 0.06], [-0.2, 0.69, 0.11], [-0.23, 0.63, 0.13]], 0.92, 0.66, 0.5], [[[0.01, 0, 0.01], [0.07, 0.3, 0.07], [0.12, 0.5, 0.15], [0.17, 0.54, 0.22], [0.19, 0.48, 0.24]], 0.86, 0.5, 0.9], [[[0.01, 0.36, 0], [0.12, 0.58, -0.02], [0.2, 0.68, -0.03], [0.26, 0.69, 0], [0.28, 0.63, 0.02]], 0.78, 0.66, 0.3]]) {
      next(b); const a = stalk(b, pts, 0.008, 0.005, 5, fl, pts[0][1], 3), h = face(Math.sin(turn * 7) * 0.2, -1, 0.3);
      funnel(b, a.apex, h, [[-0.012 * s, 0.012 * s], [0.02 * s, 0.06 * s], [0.09 * s, 0.085 * s], [0.145 * s, 0.1 * s], [0.195 * s, 0.135 * s]], 10, 1, fl, 0.22);
      ring(5, (y) => petal(b, a.apex, h, y, 0.1, 0.06 * s, 0.014, [[0, 1], [1, 0]], { part: 0, flex: 0.46, cols: 1, r0: 0.012 }));
      b.addTube([a.apex.clone(), a.apex.clone().add(V(0, 0.2 * s, 0).applyQuaternion(h))], 0.008 * s, 0.013 * s, 3, 1, fl, fl, 0.9, 1, 3);
    }
  }),
  woodlily: make((b) => {
    const a = stalk(b, [[0, 0, 0], [0.01, 0.42, 0.01], [0.03, 0.82, 0.02]], 0.015, 0.01, 4, 0.82);
    for (const [t, n] of [[0.3, 5], [0.58, 6], [0.84, 5]]) ring(n, (y) => leaf(b, a.pointAt(t), y, -0.45, 0.24, 0.052, 0.82 * t, [[0, 0.3], [0.4, 1], [1, 0]]), t * 5);
    b.grp = 1; const c = stalk(b, [[0.026, 0.68, 0.015], [-0.07, 0.8, 0.03], [-0.13, 0.9, 0.05]], 0.009, 0.007, 2, 0.88, 0.7);
    b.grp = 0; const h = face(0.12, 1, 0.35);
    ring(6, (y, i) => petal(b, a.apex, h, y, i % 2 ? -0.62 : -0.72, 0.33, 0.14, [[0, 0.22], [0.25, 0.3], [0.5, 0.8], [0.72, 1], [0.9, 0.6], [1, 0]], { part: 4, flex: 0.82, lift: -0.02, curl: 0.3, cup: 0.2, r0: 0.02 }));
    ring(6, (y) => petal(b, a.apex, h, y, -1.02, 0.2, 0.016, [[0, 0.6], [0.8, 0.6], [1, 1.8]], { part: 4, flex: 0.82, cols: 1, lift: 0, r0: 0.01 }), 0.5);
    b.grp = 1; ring(5, (y) => petal(b, c.apex, face(-0.3, 1, 0.15), y, -1.2, 0.17, 0.075, [[0, 0.4], [0.5, 1], [1, 0.05]], { part: 4, flex: 0.88, cup: 0.25, lift: 0.16, r0: 0.016 }));
  }),
  aster: make((b) => {
    const a = stalk(b, [[0, 0, 0], [0.01, 0.45, 0.01], [0.04, 0.9, 0.03]], 0.014, 0.009, 4, 0.9);
    for (let i = 0; i < 8; i++) { const t = 0.12 + i * 0.09; leaf(b, a.pointAt(t), i * 2.4, -0.4, 0.23 - i * 0.012, 0.06, 0.9 * t, [[0, 0.5], [0.4, 1], [1, 0]]); }
    const heads = [[a, [0.15, 1, 0.45], 1, 0.9]];
    for (const [t, d, axis, s, fl] of [[0.62, [-0.2, 0.24, 0.07], [-0.4, 1, 0.45], 0.86, 0.8], [0.5, [0.21, 0.24, 0.1], [0.45, 1, 0.5], 0.8, 0.68]]) { b.grp = heads.length; const o = a.pointAt(t).clone(), p = (k) => [o.x + d[0] * k, o.y + d[1] * k + Math.sin(k * 3.14) * 0.02, o.z + d[2] * k]; heads.push([stalk(b, [p(0), p(0.5), p(1)], 0.009, 0.006, 2, fl, 0.9 * t, 3), axis, s, fl]); }
    for (const [st, axis, s, fl] of heads) {
      const h = face(...axis); b.grp = heads.findIndex((e) => e[0] === st);
      ring(20, (y, i) => petal(b, st.apex, h, y, i % 2 ? -0.1 : 0.08, (0.165 + (i % 3) * 0.008) * s, 0.034 * s, [[0, 0.6], [0.5, 1], [1, 0.45]], { flex: fl, lift: 0.08, curl: 0.06, r0: 0.04 * s, cols: 1, cup: 0.04 }));
      dome(b, st.apex, h, 0.05 * s, 0.044 * s, 3, 8, 3, fl, 0.01);
    }
  }),
  paintbrush: make((b) => {
    for (const [pts, n, s, fl] of [[[[0, 0, 0], [0.01, 0.45, 0.01], [0.03, 0.86, 0.02]], 22, 1, 0.86], [[[0.01, 0, 0], [0.09, 0.34, 0.03], [0.17, 0.6, 0.06]], 16, 0.8, 0.62]]) {
      next(b); const a = stalk(b, pts, 0.013, 0.009, 3, fl);
      for (let i = 0; i < 6; i++) leaf(b, a.pointAt(0.12 + i * 0.09), i * 2.4 + fl, -0.6, 0.18 * s, 0.04, fl * (0.12 + i * 0.09), [[0, 0.5], [0.4, 1], [1, 0]]);
      for (let i = 0; i < n; i++) {
        const t = i / (n - 1), o = a.pointAt(0.62 + t * 0.38), y = i * 2.4;
        petal(b, o, new THREE.Quaternion(), y, -0.62 - t * 0.72, (0.15 + 0.06 * Math.sin(t * 2.6)) * s, 0.062 * s, [[0, 0.35], [0.4, 0.75], [0.8, 1], [1, 0.12]], { part: 4, flex: fl * (0.62 + t * 0.38), cup: 0.28, lift: 0.1, curl: 0.06, r0: 0.004 });
      }
    }
  }),
  bunchberry: make((b) => {
    for (const [x, z, hh, s, turn] of [[0, 0, 0.42, 1, 0.2], [0.3, 0.12, 0.3, 0.8, 0.9], [-0.22, 0.24, 0.26, 0.76, 1.6]]) {
      next(b); const a = stalk(b, [[x * 0.4, 0, z * 0.4], [x, hh, z]], 0.014, 0.01, 1, hh), fl = hh + 0.1, top = a.apex.clone().add(V(0.01, 0.13 * s, 0.02));
      ring(6, (y, i) => leaf(b, a.apex, y, -0.14, (i % 3 ? 0.27 : 0.33) * s, 0.18 * s, hh, [[0, 0.08], [0.25, 0.8], [0.55, 1], [1, 0]], 0.2), turn);
      b.addTube([a.apex.clone(), top.clone()], 0.009, 0.008, 3, 1, hh, fl, 0.7, 0.9, 0);
      ring(4, (y, i) => petal(b, top, face(0.06, 1, 0.2), y, -0.1, (i % 2 ? 0.15 : 0.175) * s, 0.15 * s, [[0, 0.14], [0.3, 0.85], [0.6, 1], [1, 0.05]], { flex: fl, lift: 0.08, curl: 0.06, r0: 0.012 }), turn);
      dome(b, top, face(0.06, 1, 0.2), 0.03 * s, 0.036 * s, 2, 7, 3, fl, 0.004);
    }
  }),
  dandelion: make((b) => {
    const TOOTH = [[0, 0.2], [0.18, 0.5], [0.24, 0.2], [0.42, 0.8], [0.48, 0.3], [0.68, 1], [0.76, 0.45], [1, 0]];
    ring(7, (y, i) => leaf(b, V(0, 0.015, 0), y, -0.3 - (i % 2) * 0.3, 0.42 - (i % 3) * 0.04, 0.17, 0.04, TOOTH, 0.3), 0.2);
    const a = stalk(b, [[0, 0, 0], [-0.03, 0.32, 0.02], [-0.07, 0.6, 0.05]], 0.015, 0.012, 3, 0.6), h = face(-0.15, 1, 0.55);
    ring(7, (y) => petal(b, a.apex, h, y, 0.5, 0.07, 0.03, [[0, 1], [1, 0]], { part: 0, flex: 0.47, cols: 1, r0: 0.02 }));
    for (const [n, pitch, len, r0, turn] of [[17, 0.06, 0.15, 0.03, 0], [13, -0.28, 0.13, 0.024, 0.2], [10, -0.64, 0.105, 0.016, 0.1], [7, -1.05, 0.08, 0.008, 0.3]]) ring(n, (y) => petal(b, a.apex, h, y, pitch, len, 0.036, [[0, 0.6], [0.75, 1], [1, 0.6]], { flex: 0.6, cols: 1, lift: 0.08, r0, ao: 0.74 }), turn);
    // the seed ball: every seed a thin stalk with an open star of hair, so you see through it
    b.grp = 1; const c = stalk(b, [[0.01, 0, 0], [0.07, 0.4, -0.01], [0.13, 0.78, 0.02]], 0.013, 0.01, 3, 0.8).apex.clone().add(V(0, 0.02, 0)), N = 28, d = V(0, 0, 0), q = V(0, 0, 0);
    b.addDome(c.clone().add(V(0, -0.02, 0)), new THREE.Quaternion(), 0.02, 0.035, 0.02, 1, 5, 0.8, 0.5, 0.7, 0, true);
    for (let i = 0; i < N; i++) {
      const y = 1 - ((i + 0.5) / N) * 1.92, r = Math.sqrt(Math.max(0, 1 - y * y)), an = i * 2.39996; d.set(Math.cos(an) * r, y, Math.sin(an) * r);
      const f = face(d.x, d.y, d.z), k = b.pos.length / 3, put = (x, yy, z, sh) => { q.set(x, yy, z).applyQuaternion(f).add(c); b.pushVert(q.x, q.y, q.z, 0.5, 1, 0.8, sh, 3, 1); };
      put(-0.0035, 0.02, 0, 0.7); put(0.0035, 0.02, 0, 0.7); put(0, 0.118, 0, 0.9);
      b.idx.push(k, k + 1, k + 2);
      for (let j = 0; j < 8; j++) { const e = (j / 8) * TAU + i * 0.7, l = j % 2 ? 0.012 : 0.05; put(Math.sin(e) * l, j % 2 ? 0.12 : 0.142, Math.cos(e) * l, j % 2 ? 0.86 : 1); }
      for (let j = 1; j < 9; j += 2) b.idx.push(k + 2, k + 2 + j, k + 3 + j, k + 2, k + 2 + ((j + 6) % 8) + 1, k + 2 + j);
    }
    b.grp = 2; const e = stalk(b, [[0, 0, 0.01], [0.02, 0.2, 0.09], [0.03, 0.34, 0.16]], 0.011, 0.01, 2, 0.34, 0, 3);
    b.addDome(e.apex.clone().add(V(0, -0.02, 0)), face(0.1, 1, 0.4), 0.034, 0.11, 0.034, 2, 6, 0.34, 0.7, 1, 0, false);
    ring(5, (y) => petal(b, e.apex.clone().add(V(0, 0.07, 0.03)), face(0.1, 1, 0.4), y, -1.2, 0.05, 0.03, [[0, 1], [1, 0.3]], { flex: 0.34, cols: 1, r0: 0.01 }));
  }),

  // ---- garden flowers, redrawn (owner 2026-12-01 'if you see any flowers that we should improve visually, please do it') ----
  sunflower: make((b) => {
    const a = stalk(b, [[0, 0, 0], [0.01, 0.4, 0.0], [0.0, 0.78, 0.01], [0.0, 0.88, 0.03]], 0.02, 0.014, 5, 0.9, 0, 5);
    for (let i = 0; i < 7; i++) { const t = 0.12 + i * 0.1; leaf(b, a.pointAt(t), i * 2.4 + 0.5, -0.5 + i * 0.03, 0.27 - Math.abs(i - 2) * 0.022, 0.2 - Math.abs(i - 2) * 0.016, 0.9 * t, [[0, 0.08], [0.16, 0.8], [0.4, 1], [0.72, 0.6], [1, 0]], 0.34); }
    b.headFrom = b.pos.length / 3; b.pivot = a.apex.clone(); // from here on: the head, which turns
    const h = face(0, 0.42, 1), at = a.apex.clone().add(V(0, 0.015, 0.03));
    // Side view (owner pictures 2026-12-01 'its side'): the head was paper-thin, rays one flat fan, the seed disc a flat plate.
    // Domed seeds in front, rays that each droop and tilt a little their own way. Owner 2026-12-01 12:15: green cup and green bracts behind the head deleted.
    ring(17, (y, i) => petal(b, at, h, y, 0.02 + Math.sin(i * 2.7) * 0.07, 0.14 + (i % 3) * 0.01, 0.052, [[0, 0.5], [0.4, 1], [0.75, 0.8], [1, 0]], { flex: 0.9, lift: 0.06, curl: 0.12 + 0.1 * Math.sin(i * 1.9) ** 2, r0: 0.075, cup: 0.16, ruffle: 0.04 }));
    ring(15, (y, i) => petal(b, at, h, y, -0.16 + Math.sin(i * 3.1) * 0.06, 0.12 + (i % 2) * 0.01, 0.049, [[0, 0.5], [0.45, 1], [1, 0]], { flex: 0.9, lift: 0.1, curl: 0.08 + 0.08 * Math.sin(i * 2.3) ** 2, r0: 0.07, cup: 0.16, ruffle: 0.03 }), 0.12);
    dome(b, at, h, 0.09, 0.075, 4, 14, 3, 0.9, 0.004);
  }),
  rose: make((b) => {
    const bloom = (at, axis, s, fl) => {
      const h = face(...axis);
      ring(5, (y) => petal(b, at, h, y, 0.5, 0.06 * s, 0.026, [[0, 1], [1, 0]], { part: 0, flex: 0.46, cols: 1, r0: 0.02 }));
      for (const [n, pitch, len, wide, r0, turn] of [[6, -0.3, 0.135, 0.15, 0.02, 0], [5, -0.72, 0.118, 0.13, 0.018, 0.5], [4, -1.06, 0.1, 0.1, 0.012, 0.2]]) ring(n, (y) => petal(b, at, h, y, pitch, len * s, wide * s, [[0, 0.35], [0.45, 0.95], [0.8, 1], [1, 0.6]], { part: 4, flex: fl, lift: 0.14, cup: 0.18, curl: 0.2, r0: r0 * s }), turn);
      dome(b, at, h, 0.03 * s, 0.1 * s, 2, 6, 4, fl, -0.005);
    };
    const m = stalk(b, [[0, 0, 0], [0.01, 0.4, 0.0], [0.03, 0.84, 0.03]], 0.016, 0.011, 3, 0.84);
    for (let i = 0; i < 7; i++) { const t = 0.2 + i * 0.1, y = i * 2.4; for (const d of [-0.55, 0, 0.55]) leaf(b, m.pointAt(t), y + d, -0.4, d ? 0.12 : 0.18, 0.085, 0.84 * t, [[0, 0.1], [0.45, 1], [1, 0]]); }
    bloom(m.apex, [0.12, 1, 0.55], 1, 0.84);
    b.grp = 1; const c = stalk(b, [[0.02, 0.44, 0.01], [-0.1, 0.6, 0.03], [-0.16, 0.7, 0.07]], 0.011, 0.009, 2, 0.7, 0.44); bloom(c.apex, [-0.4, 1, 0.6], 0.82, 0.7);
    b.grp = 2; const d = stalk(b, [[0.02, 0.52, 0.01], [0.13, 0.62, 0.0], [0.17, 0.72, 0.02]], 0.009, 0.007, 2, 0.72, 0.52, 3), dh = face(0.3, 1, 0.1);
    ring(4, (y) => petal(b, d.apex, dh, y, -1.22, 0.09, 0.06, [[0, 0.5], [0.5, 1], [1, 0]], { part: 4, flex: 0.72, cup: 0.25, r0: 0.014 }));
  }),
  peony: make((b) => {
    const bloom = (at, axis, s, fl, rings) => {
      const h = face(...axis);
      for (const [n, pitch, len, wide, r0, turn, ruffle] of rings) ring(n, (y, i) => petal(b, at, h, y, pitch - (i % 2) * 0.12, len * s, wide * s, [[0, 0.3], [0.45, 0.9], [0.8, 1], [1, 0.6]], { flex: fl, lift: 0.12, cup: 0.2, curl: 0.04, r0: r0 * s, ruffle }), turn);
    };
    const m = stalk(b, [[0, 0, 0], [0.01, 0.36, 0.0], [0.02, 0.74, 0.02]], 0.016, 0.013, 3, 0.74);
    for (let i = 0; i < 4; i++) { const t = 0.18 + i * 0.17, y = i * 2.4; for (const d of [-0.6, 0, 0.6]) leaf(b, m.pointAt(t), y + d, -0.35, d ? 0.19 : 0.25, 0.1, 0.74 * t, [[0, 0.1], [0.4, 1], [1, 0]]); }
    bloom(m.apex, [0.08, 1, 0.5], 1, 0.74, [[8, -0.12, 0.2, 0.17, 0.03, 0, 0.03], [7, -0.6, 0.17, 0.14, 0.03, 0.4, 0.07], [6, -0.95, 0.14, 0.11, 0.02, 0.1, 0.1], [4, -1.25, 0.12, 0.08, 0.01, 0.5, 0.12]]);
    b.grp = 1; const c = stalk(b, [[0.02, 0.36, 0.01], [-0.12, 0.52, 0.04], [-0.21, 0.6, 0.06]], 0.011, 0.009, 2, 0.6, 0.36);
    bloom(c.apex, [-0.45, 1, 0.4], 0.66, 0.6, [[6, -0.5, 0.19, 0.17, 0.02, 0, 0.04], [5, -0.95, 0.17, 0.13, 0.02, 0.4, 0.08]]);
  }),
  lily: make((b) => {
    const m = stalk(b, [[0, 0, 0], [0.01, 0.4, 0.0], [0.02, 0.8, 0.02]], 0.015, 0.01, 4, 0.8);
    for (let i = 0; i < 13; i++) { const t = 0.12 + i * 0.058; leaf(b, m.pointAt(t), i * 2.4, -0.5, 0.21 - i * 0.004, 0.05, 0.8 * t, [[0, 0.3], [0.45, 1], [1, 0]]); }
    for (const [pts, axis, s, fl] of [[[[0.02, 0.76, 0.02], [0.05, 0.86, 0.08]], [0.25, 0.55, 1], 1, 0.84], [[[0.015, 0.7, 0.01], [-0.09, 0.8, 0.06]], [-0.8, 0.6, 0.6], 0.86, 0.78]]) {
      const a = b.addTube(pts.map((q) => V(...q)), 0.008, 0.008, 3, 1, pts[0][1], fl, 0.7, 0.9, 0), h = face(...axis);
      ring(6, (y, i) => petal(b, a.apex, h, y, i % 2 ? -0.62 : -0.5, 0.27 * s, (i % 2 ? 0.125 : 0.095) * s, [[0, 0.25], [0.3, 0.75], [0.6, 1], [0.85, 0.6], [1, 0]], { part: 4, flex: fl, lift: 0.06, curl: 0.42, cup: 0.12, r0: 0.014 }), 0.3);
      ring(6, (y) => petal(b, a.apex, h, y, -1.1, 0.19 * s, 0.016, [[0, 0.5], [0.82, 0.5], [0.84, 1.6], [1, 1.6]], { part: 3, flex: fl, cols: 1, lift: 0.1, r0: 0.006 }));
    }
    for (const [x, y, z] of [[0.1, 0.9, -0.03], [-0.03, 0.96, -0.02]]) { const o = V(0.02, 0.78, 0.02), e = V(x, y, z); b.addTube([o, e], 0.006, 0.006, 3, 1, 0.78, y, 0.7, 0.9, 0); ring(3, (w) => petal(b, e, face(x - 0.02, 0.5, z), w, -1.32, 0.13, 0.055, [[0, 0.5], [0.5, 1], [1, 0]], { part: 4, flex: y, cup: 0.3, r0: 0.008 })); }
  }),
  iris: make((b) => {
    ring(7, (y, i) => blade(b, y, 0.1 + (i % 3) * 0.16, 0.78 - (i % 3) * 0.14, 0.062, 0.14), 0.2);
    for (const [pts, axis, s, fl] of [[[[0, 0, 0], [0.01, 0.46, 0], [0.02, 0.8, 0.02]], [0.04, 1, 0.12], 1, 0.8], [[[0.02, 0, 0.01], [0.09, 0.36, 0.02], [0.14, 0.6, 0.04]], [0.25, 1, 0.2], 0.84, 0.6]]) {
      next(b); const a = stalk(b, pts, 0.014, 0.011, 3, fl), h = face(...axis);
      ring(3, (y) => {
        petal(b, a.apex, h, y, -0.42, 0.25 * s, 0.17 * s, [[0, 0.25], [0.3, 0.5], [0.6, 1], [0.85, 0.9], [1, 0.35]], { flex: fl, lift: 0.26, curl: 0.85, cup: 0.06, cols: 3, r0: 0.01, ruffle: 0.05 });
        petal(b, a.apex.clone().add(V(0, 0.012 * s, 0)), h, y, -0.46, 0.12 * s, 0.026 * s, [[0, 0.7], [0.6, 1], [1, 0.2]], { part: 3, flex: fl, cols: 1, lift: 0.4, curl: 0.2, r0: 0.018 });
        petal(b, a.apex, h, y + 1.047, -1.22, 0.24 * s, 0.17 * s, [[0, 0.2], [0.35, 0.8], [0.7, 1], [1, 0.3]], { part: 4, flex: fl, lift: 0.3, curl: 0.16, cup: 0.22, cols: 3, r0: 0.012, ruffle: 0.04 });
      }, 0.25);
    }
  }),
  foxglove: make((b) => {
    ring(6, (y, i) => leaf(b, V(0, 0.02, 0), y, -0.35 - (i % 2) * 0.25, 0.27, 0.12, 0.05));
    const a = stalk(b, [[0, 0, 0], [0.01, 0.5, 0.0], [0.0, 0.9, 0.01], [0.015, 1.1, 0.02]], 0.015, 0.005, 5, 1);
    for (let i = 0; i < 3; i++) leaf(b, a.pointAt(0.18 + i * 0.07), 1 + i * 2.4, -0.5, 0.17, 0.07, 0.2 + i * 0.08, [[0, 0.2], [0.4, 1], [1, 0]]);
    for (let i = 0; i < 16; i++) {
      const t = 0.42 + i * 0.03, y = (i % 2 ? 1 : -1) * (0.35 + (i % 5) * 0.3), s = 1 - i * 0.036, o = a.pointAt(t).clone(), h = face(Math.sin(y) * 0.85, -0.6 + i * 0.015, Math.cos(y) * 0.85);
      funnel(b, o, h, [[0.0, 0.012 * s], [0.05 * s, 0.034 * s], [0.115 * s, 0.04 * s], [0.145 * s, 0.062 * s]], 6, 4, t, 0);
    }
    for (let i = 0; i < 5; i++) { const t = 0.9 + i * 0.022; petal(b, a.pointAt(t), new THREE.Quaternion(), i * 2.4, -0.4, 0.04, 0.03, [[0, 0.4], [0.6, 1], [1, 0]], { part: 0, flex: 0.5, cols: 1, r0: 0.002 }); }
  }),
  bluebell: make((b) => {
    ring(6, (y, i) => blade(b, y, 0.3 + (i % 2) * 0.22, 0.56 - (i % 3) * 0.06, 0.044, 0.24), 0.3);
    for (const [pts, n, s, turn, fl] of [[[[0, 0, 0], [-0.01, 0.42, 0.0], [0.03, 0.74, 0.04], [0.14, 0.88, 0.1], [0.24, 0.86, 0.15]], 7, 1, 0.6, 0.86], [[[0.01, 0, 0], [-0.05, 0.34, 0.02], [-0.13, 0.56, 0.06], [-0.24, 0.63, 0.12], [-0.31, 0.6, 0.15]], 5, 0.88, -0.8, 0.62]]) {
      next(b); const a = stalk(b, pts, 0.011, 0.005, 6, fl, 0, 3);
      for (let i = 0; i < n; i++) {
        const t = 0.52 + (i / (n - 1)) * 0.48, y = turn + (i % 2 ? 0.9 : -0.7), z = (1 - i * 0.05) * s, o = a.pointAt(t).clone(), e = o.clone().add(V(Math.sin(y) * 0.04, -0.012, Math.cos(y) * 0.04)), h = face(Math.sin(y) * 0.3, -1, Math.cos(y) * 0.3);
        b.addTube([o, e], 0.004, 0.004, 3, 1, fl * t, fl * t, 0.8, 0.9, 1);
        funnel(b, e, h, [[-0.008, 0.012 * z], [0.03 * z, 0.044 * z], [0.1 * z, 0.048 * z], [0.135 * z, 0.084 * z]], 6, 4, fl * t, 0.18);
      }
    }
  }),
  tulip: make((b) => {
    for (const [y, l, w] of [[0.5, 0.56, 0.13], [2.7, 0.5, 0.12], [4.6, 0.46, 0.11]]) leaf(b, V(0, 0.01, 0), y, -1.0, l, w, 0.05, [[0, 0.35], [0.25, 0.95], [0.5, 1], [0.8, 0.55], [1, 0]], 0.3);
    for (const [pts, axis, s, fl] of [[[[0, 0, 0], [0.015, 0.38, 0.0], [0.02, 0.72, 0.02]], [0.06, 1, 0.12], 1, 0.74], [[[0.02, 0, 0.0], [0.1, 0.3, 0.04], [0.16, 0.54, 0.08]], [0.28, 1, 0.22], 0.86, 0.56]]) {
      next(b); const a = stalk(b, pts, 0.016, 0.013, 3, fl), h = face(...axis);
      ring(3, (y) => petal(b, a.apex, h, y, -1.0, 0.29 * s, 0.22 * s, [[0, 0.4], [0.28, 0.95], [0.58, 1], [0.84, 0.6], [1, 0.06]], { flex: fl, lift: -0.24, cup: 0.26, r0: 0.02 * s, curl: 0.02 }), 0.2);
      ring(3, (y) => petal(b, a.apex, h, y, -1.12, 0.28 * s, 0.2 * s, [[0, 0.4], [0.28, 0.95], [0.58, 1], [0.84, 0.6], [1, 0.06]], { part: 4, flex: fl, lift: -0.2, cup: 0.26, r0: 0.012 * s, curl: 0.02 }), 1.247);
    }
  }),
  marguerite: make((b) => {
    ring(4, (y) => leaf(b, V(0, 0.02, 0), y, -0.45, 0.22, 0.07, 0.04, [[0, 0.1], [0.35, 0.6], [0.45, 0.35], [0.7, 1], [1, 0]]), 0.2);
    for (const [pts, axis, s, fl] of [[[[0, 0, 0], [0.01, 0.46, 0.0], [0.04, 0.88, 0.03]], [0.15, 1, 0.5], 1, 0.88], [[[0.01, 0, 0], [-0.08, 0.36, 0.03], [-0.17, 0.66, 0.06]], [-0.4, 1, 0.5], 0.88, 0.66], [[[0, 0, 0.01], [0.08, 0.28, 0.05], [0.16, 0.48, 0.1]], [0.45, 1, 0.6], 0.78, 0.5]]) {
      next(b); const a = stalk(b, pts, 0.011, 0.007, 3, fl, 0, 3), h = face(...axis);
      ring(15, (y, i) => petal(b, a.apex, h, y, i % 2 ? -0.08 : 0.06, 0.155 * s, 0.06 * s, LONG, { flex: fl, lift: 0.06, curl: 0.1, r0: 0.042 * s, cols: 1 }));
      dome(b, a.apex, h, 0.054 * s, 0.044 * s, 2, 8, 3, fl, 0.006);
    }
  }),
  lace: make((b) => {
    ring(3, (y) => leaf(b, V(0, 0.02, 0), y, -0.6, 0.26, 0.1, 0.04, [[0, 0.08], [0.3, 0.7], [0.4, 0.25], [0.6, 0.9], [0.7, 0.3], [1, 0]]), 0.4);
    for (const [pts, axis, n, s, fl] of [[[[0, 0, 0], [0.01, 0.48, 0.01], [0.03, 0.82, 0.02]], [0.06, 1, 0.12], 19, 1, 0.9], [[[0.01, 0.3, 0.0], [0.12, 0.52, 0.04], [0.17, 0.66, 0.07]], [0.3, 1, 0.25], 13, 0.72, 0.72]]) {
      next(b); const a = stalk(b, pts, 0.011, 0.008, 4, fl, pts[0][1], 3), h = face(...axis), q = V(0, 0, 0);
      ring(6, (y) => petal(b, a.apex, h, y, 0.3, 0.07 * s, 0.012, [[0, 1], [1, 0]], { part: 0, flex: 0.46, cols: 1, r0: 0.004 }));
      for (let i = 0; i < n; i++) { // rays that end in little lacy clusters, together a shallow dish
        const k0 = Math.sqrt((i + 0.3) / n), an = i * 2.39996, R = 0.2 * s * k0, Y = (0.115 - 0.03 * k0 * k0) * s, put = (x, y, z, sh, g, part) => { q.set(x, y, z).applyQuaternion(h).add(a.apex); b.pushVert(q.x, q.y, q.z, 0.5, g, fl, sh, part, g); }, k = b.pos.length / 3, X = Math.cos(an), Z = Math.sin(an);
        put(0, 0, 0.004, 0.7, 0.2, 0); put(0, 0, -0.004, 0.7, 0.2, 0); put(X * R, Y, Z * R, 0.9, 0.5, 0); b.idx.push(k, k + 1, k + 2);
        const w = (0.07 - 0.014 * k0) * s, c = k + 3; put(X * R, Y + 0.016 * s, Z * R, 0.92, 0.7, 1);
        for (let j = 0; j < 10; j++) { const e = (j / 10) * TAU + i, l = w * (j % 2 ? 0.5 : 1); put(X * R + Math.cos(e) * l, Y + (j % 2 ? 0.004 : 0.012) * s, Z * R + Math.sin(e) * l, j % 2 ? 0.8 : 1, j % 2 ? 0.35 : 0.8, 1); }
        for (let j = 0; j < 10; j++) b.idx.push(c, c + 1 + ((j + 1) % 10), c + 1 + j);
      }
    }
  }),
  lavender: make((b) => {
    ring(8, (y, i) => blade(b, y, 0.4 + (i % 3) * 0.2, 0.42, 0.03, 0.1, 2), 0.1);
    for (const [x, z, h1, s] of [[0.0, 0.02, 0.94, 1], [0.15, 0.06, 0.84, 0.92], [-0.14, 0.07, 0.86, 0.94], [0.08, -0.14, 0.8, 0.9], [-0.1, -0.11, 0.76, 0.86]]) {
      next(b); const a = stalk(b, [[x * 0.2, 0, z * 0.2], [x * 0.6, h1 * 0.5, z * 0.6], [x, h1, z]], 0.009, 0.006, 2, h1, 0, 3);
      for (let i = 0; i < 5; i++) { const t = 0.66 + i * 0.075, w = 1 - Math.abs(i - 1.6) * 0.14; ring(4, (y) => petal(b, a.pointAt(t), new THREE.Quaternion(), y, -0.62 - i * 0.09, 0.092 * s * w, 0.078 * s * w, [[0, 0.5], [0.6, 1], [1, 0.2]], { part: 4, flex: h1 * t, cols: 1, r0: 0.006, lift: 0.1, curl: 0.16 }), i * 0.63); }
    }
  }),
  lupine: make((b) => {
    for (const [y, hh, l] of [[0.4, 0.3, 0.16], [2.5, 0.24, 0.17], [4.4, 0.36, 0.15], [5.6, 0.18, 0.15]]) { const a = stalk(b, [[0, 0, 0], [Math.sin(y) * 0.08, hh * 0.6, Math.cos(y) * 0.08], [Math.sin(y) * 0.17, hh, Math.cos(y) * 0.17]], 0.008, 0.006, 1, hh, 0, 3); ring(7, (w) => leaf(b, a.apex, w, -0.25, l, 0.042, hh, [[0, 0.2], [0.6, 1], [1, 0]])); }
    const a = stalk(b, [[0, 0, 0], [0.01, 0.5, 0.01], [0.02, 1.0, 0.02]], 0.015, 0.007, 4, 1);
    for (let i = 0; i < 28; i++) {
      const t = 0.42 + i * 0.02, y = i * 2.4, s = 1 - i * 0.021, o = a.pointAt(t), Q = new THREE.Quaternion();
      petal(b, o, Q, y, -0.3, 0.125 * s, 0.1 * s, [[0, 0.3], [0.55, 1], [1, 0.25]], { part: 1, flex: t, cols: 2, cup: 0.26, r0: 0.006, lift: 0.1 });
      petal(b, o, Q, y, -0.95, 0.11 * s, 0.095 * s, [[0, 0.3], [0.6, 1], [1, 0.4]], { part: 4, flex: t, cols: 1, r0: 0.012, lift: 0.2, curl: 0.3 });
    }
  }),
  // owner 2026-12-01 (pictures of the blocky poppy, cup flower and lace): the three oldest meadow flowers redrawn with round petals
  redpoppy: make((b) => {
    ring(4, (y, i) => leaf(b, V(0, 0.02, 0), y, -0.5 - (i % 2) * 0.2, 0.3, 0.1, 0.05, [[0, 0.1], [0.25, 0.7], [0.38, 0.35], [0.55, 0.9], [0.7, 0.4], [1, 0]]), 0.3);
    for (const [pts, axis, s, fl] of [[[[0, 0, 0], [-0.02, 0.45, 0.01], [0.03, 0.9, 0.03]], [0.15, 1, 0.3], 1, 0.92], [[[0.01, 0, 0], [0.1, 0.36, 0.03], [0.18, 0.66, 0.07]], [0.4, 1, 0.35], 0.82, 0.68]]) {
      next(b); const a = stalk(b, pts, 0.01, 0.007, 3, fl), h = face(...axis), P = { part: 1, flex: fl, lift: 0.12, cup: 0.1, curl: 0.1, cols: 3, ruffle: 0.05, r0: 0.008 };
      ring(2, (y) => petal(b, a.apex, h, y, -0.38, 0.23 * s, 0.3 * s, BROAD, P), 0.2);
      ring(2, (y) => petal(b, a.apex.clone().add(V(0, 0.006, 0).applyQuaternion(h)), h, y, -0.54, 0.21 * s, 0.28 * s, BROAD, P), 0.2 + Math.PI / 2);
      dome(b, a.apex, h, 0.03 * s, 0.04 * s, 2, 7, 3, fl, -0.006);
      ring(8, (y) => petal(b, a.apex, h, y, -0.7, 0.055 * s, 0.012, [[0, 1], [1, 1.4]], { part: 3, flex: fl, cols: 1, lift: 0, r0: 0.02 * s }));
    }
    next(b); const e = stalk(b, [[0, 0, 0.01], [-0.08, 0.3, 0.04], [-0.14, 0.5, 0.06], [-0.17, 0.46, 0.08]], 0.008, 0.006, 4, 0.5, 0, 3); // a nodding bud
    b.addDome(e.apex.clone().add(V(-0.01, -0.07, 0.01)), face(0.3, 1, -0.2), 0.024, 0.075, 0.024, 2, 6, 0.5, 0.7, 1, 0, true);
  }),
  buttercup: make((b) => {
    ring(4, (y, i) => leaf(b, V(0, 0.02, 0), y, -0.5 - (i % 2) * 0.25, 0.24, 0.13, 0.05, [[0, 0.1], [0.3, 0.9], [0.45, 0.4], [0.65, 1], [0.8, 0.45], [1, 0]]), 0.6);
    for (const [pts, axis, s, fl] of [[[[0, 0, 0], [0.02, 0.36, 0.01], [0.05, 0.74, 0.04]], [0.12, 1, 0.3], 1, 0.8], [[[0, 0, 0], [-0.05, 0.27, 0.04], [-0.13, 0.57, 0.09]], [-0.3, 1, 0.3], 0.84, 0.62], [[[0, 0, 0.01], [0.07, 0.2, 0.07], [0.13, 0.4, 0.14]], [0.3, 1, 0.5], 0.74, 0.46]]) {
      next(b); const a = stalk(b, pts, 0.009, 0.006, 3, fl), h = face(...axis);
      ring(5, (y) => petal(b, a.apex, h, y, -0.4, 0.15 * s, 0.15 * s, OVAL, { flex: fl, lift: 0.14, cup: 0.22, r0: 0.012 * s }), 0.15);
      dome(b, a.apex, h, 0.03 * s, 0.03 * s, 2, 7, 3, fl, -0.004);
    }
  }),
  cornflower: make((b) => {
    for (const [pts, axis, s, fl] of [[[[0, 0, 0], [0.01, 0.46, 0.01], [0.04, 0.9, 0.03]], [0.12, 1, 0.35], 1, 0.9], [[[0.01, 0, 0], [-0.08, 0.36, 0.03], [-0.16, 0.68, 0.07]], [-0.35, 1, 0.4], 0.84, 0.68]]) {
      next(b); const a = stalk(b, pts, 0.01, 0.007, 3, fl), h = face(...axis);
      for (let i = 0; i < 4; i++) leaf(b, a.pointAt(0.15 + i * 0.17), i * 2.4 + fl * 4, -0.7, 0.2 * s, 0.035, fl * (0.15 + i * 0.17), [[0, 0.4], [0.4, 1], [1, 0]]);
      dome(b, a.apex, h, 0.034 * s, 0.07 * s, 2, 6, 0, fl, 0.03 * s);
      ring(9, (y, i) => petal(b, a.apex, h, y, i % 2 ? -0.3 : -0.14, 0.15 * s, 0.085 * s, [[0, 0.22], [0.5, 0.4], [0.85, 1], [1, 0.75]], { flex: fl, lift: 0.1, cup: -0.25, r0: 0.02 * s }));
      ring(7, (y) => petal(b, a.apex, h, y, -0.95, 0.085 * s, 0.04 * s, [[0, 0.4], [0.7, 1], [1, 0.3]], { part: 4, flex: fl, cols: 1, r0: 0.008 * s }), 0.3);
    }
  }),
  forgetmenot: make((b) => {
    ring(6, (y, i) => leaf(b, V(0, 0.02, 0), y, -0.35 - (i % 2) * 0.35, 0.26, 0.075, 0.05), 0.2);
    for (const [x, z, h1, n] of [[0.02, 0.03, 0.82, 4], [0.2, 0.08, 0.64, 3], [-0.2, 0.06, 0.68, 3], [0.04, -0.2, 0.56, 3]]) {
      next(b); const a = stalk(b, [[x * 0.15, 0, z * 0.15], [x * 0.6, h1 * 0.6, z * 0.6], [x, h1, z]], 0.01, 0.007, 2, h1, 0, 3);
      for (let i = 0; i < n; i++) {
        const an = i * 2.4 + h1 * 7, d = i ? 0.1 : 0, e = a.apex.clone().add(V(Math.cos(an) * d, 0.05 - i * 0.012, Math.sin(an) * d)), h = face(Math.cos(an) * d * 5, 1, Math.sin(an) * d * 5 + 0.25);
        if (i) b.addTube([a.apex.clone(), e.clone()], 0.005, 0.005, 3, 1, h1, h1, 0.8, 0.9, 0);
        ring(5, (y) => petal(b, e, h, y, -0.1, 0.075, 0.078, [[0, 0.3], [0.6, 1], [1, 0.5]], { flex: h1, cols: 1, r0: 0.008, lift: 0.06 }));
        dome(b, e, h, 0.02, 0.016, 1, 5, 3, h1, 0.002);
      }
    }
  })
};
// [real height in cm, room it needs, colour sets of [petal, centre or petal tip]]
export const KIND = {
  daffodil: [40, 0.17, [['#f7c62a', '#f08a1d'], ['#fdf3cf', '#f2b32b'], ['#fbe06a', '#e9651f']]],
  anemone: [35, 0.17, [['#4d5cc9', '#1a1730'], ['#d23a52', '#1f1420'], ['#f6f0ea', '#252244']]],
  coneflower: [90, 0.17, [['#d56aa6', '#b4501c'], ['#e88a4d', '#8a3a16'], ['#f3ead6', '#c07a26']]],
  susan: [70, 0.18, [['#f4b01f', '#4a2614'], ['#ee8420', '#3a1b10'], ['#f7d552', '#56301a']]],
  dahlia: [90, 0.18, [['#c62f5c', '#8f1c3f'], ['#f08a4b', '#c9561f'], ['#a56ad0', '#70389c']]],
  hibiscus: [120, 0.2, [['#d8375a', '#f0718a'], ['#ee7a3a', '#f9c168'], ['#e06aa6', '#f9d3dc']]],
  crocus: [14, 0.16, [['#8d62cf', '#f2931e'], ['#f3b92c', '#e8761a'], ['#ddd0f2', '#f0921f']]],
  snowdrop: [17, 0.16, [['#f4f5ee', '#5f9a42']]],
  pansy: [20, 0.17, [['#5f3fb4', '#f3c53c'], ['#f2bf2e', '#fbe9a4'], ['#a52a58', '#f4c65a']]],
  calla: [70, 0.18, [['#f4efe2', '#f0b429'], ['#e79ab4', '#f2c24e'], ['#6a2b5e', '#e0a53a']]],
  allium: [100, 0.16, [['#9a6fd0', '#9a6fd0'], ['#c98ad6', '#c98ad6'], ['#e7e3f0', '#e7e3f0']]],
  bleeding: [65, 0.24, [['#e2557f', '#fbf1ee'], ['#f0a3b6', '#ffffff'], ['#c9304f', '#f8e6e4']]],
  trillium: [35, 0.18, [['#fbf8ee', '#f2b42c'], ['#f8f3e6', '#efa92a'], ['#f3c9d0', '#f0b02e']]],
  fireweed: [140, 0.15, [['#d64a9e', '#8c2c6e'], ['#c957b4', '#7f2f78'], ['#e06aa9', '#9c3770']]],
  columbine: [65, 0.17, [['#d8452f', '#f6c531'], ['#e05a36', '#f8d24a'], ['#c93a3c', '#f2bd35']]],
  harebell: [35, 0.16, [['#6c7fe0', '#f3ecd2'], ['#7f8fe8', '#f3ecd2'], ['#8a76d6', '#f3ecd2']]],
  woodlily: [60, 0.16, [['#f6b12c', '#e8521c'], ['#f2a024', '#d8431c'], ['#f7bd3a', '#ee6a22']]],
  aster: [95, 0.18, [['#8d5cc4', '#f3b52c'], ['#a65cb8', '#f0a92a'], ['#7a68d2', '#f5bd35']]],
  paintbrush: [45, 0.15, [['#a9a53a', '#e0391f'], ['#c08a2f', '#e84a2a'], ['#a7a044', '#e8622a']]],
  bunchberry: [16, 0.2, [['#fbf9ee', '#5d7a35'], ['#f8f6e6', '#6b6a2c'], ['#fdfbf2', '#4f7238']]],
  dandelion: [28, 0.2, [['#f9c921', '#f6f3e6'], ['#f7bf1a', '#f8f5ea'], ['#fbd23a', '#f4f1e2']]],
  sunflower: [190, 0.2, [['#f8b713', '#4b2a14'], ['#f9c62e', '#53301a'], ['#f09a1c', '#3d2012']]],
  rose: [95, 0.18, [['#b01f3c', '#e2506a'], ['#e88aa2', '#f7c3cc'], ['#f2b25c', '#f8dc9a'], ['#f3e6dc', '#fbf4ec']]],
  peony: [85, 0.2, [['#e27aa0', '#f5c4d2'], ['#f4dfe2', '#ffffff'], ['#c23a68', '#e57a98']]],
  lily: [100, 0.18, [['#f4a9bf', '#e0497f'], ['#fbf3e4', '#f4d9a8'], ['#f7b23c', '#ea6a22']]],
  iris: [80, 0.18, [['#5b48b8', '#f5b92e'], ['#8a6fd6', '#f3c64a'], ['#e6b23a', '#b5651d']]],
  foxglove: [140, 0.16, [['#b0448f', '#f0b6d8'], ['#d477ac', '#f8d6e6'], ['#e8d6c4', '#fbf3ea']]],
  bluebell: [35, 0.18, [['#4353c4', '#8fa0f2'], ['#5360d0', '#9fb0f6'], ['#5a4ec2', '#a79cf0']]],
  tulip: [45, 0.16, [['#d9303e', '#f0633f'], ['#f2b21e', '#f6d24a'], ['#e0659a', '#f4a6c2'], ['#7a3aa0', '#a864c8'], ['#f5f0e2', '#fbf6ec']]],
  marguerite: [55, 0.17, [['#fbf9f0', '#f4b920'], ['#fdfbf4', '#f2ae1c']]],
  lace: [95, 0.18, [['#fbf8ec', '#f4efda'], ['#f7f3e4', '#efe8cf']]],
  lavender: [55, 0.15, [['#5d45a8', '#a08be0'], ['#6a52b8', '#b09cea']]],
  lupine: [95, 0.17, [['#4c50bd', '#8f7fe0'], ['#8a4fb8', '#d59be0'], ['#d45a94', '#f4b9d0']]],
  redpoppy: [50, 0.17, [['#d8321f', '#2a1418'], ['#ee6a2a', '#3a1a14'], ['#e8607a', '#3a1626']]],
  buttercup: [35, 0.16, [['#f6cf2a', '#e8a81c'], ['#f08bb0', '#f3c64a'], ['#fbf7ea', '#f2c033'], ['#f7b53a', '#d98a1c']]],
  cornflower: [60, 0.16, [['#4f7fe0', '#2f3fa8'], ['#5a8cf0', '#3a48b8'], ['#7a6fe0', '#4a3aa6']]],
  forgetmenot: [20, 0.18, [['#5d93e6', '#f6cf3a'], ['#6ea4ee', '#f6d24a'], ['#8fb2f0', '#f5c93a']]]
};
export const NEW_FLOWERS = Object.keys(KIND);
const made = new Map();
export const shape = (k) => { if (!made.has(k)) made.set(k, build[k]()); return made.get(k); };
/** How far a plant really reaches from its root, as a share of its height (only the very tips may touch). */
const reach = new Map();
export function reachOf(k) {
  if (!reach.has(k)) { const a = shape(k).attributes.position, d = []; for (let i = 0; i < a.count; i++) d.push(Math.hypot(a.getX(i), a.getZ(i))); d.sort((x, y) => x - y); reach.set(k, d[Math.floor(d.length * 0.97)]); }
  return reach.get(k);
}
/** Real sizes (owner 2026-12-01 'ensure that they're all to scale'): how tall a plant of so many cm stands at brush size 1.
 *  45 cm = 0.42; the very small and the very big ones are drawn a little closer together, or a crocus would be lost. */
export const heightOf = (cm) => 0.42 * Math.pow(cm / 45, 0.7);
const tops = new Map();
/** The scale that makes a kind its real height. */
export function unitOf(k) {
  if (!tops.has(k)) { const g = shape(k); g.computeBoundingBox(); tops.set(k, g.boundingBox.max.y); }
  return heightOf(KIND[k][0]) / tops.get(k);
}
/** Like in nature: every plant its own height, taller and shorter drifts, and now and then a young one. */
// Owner 2026-12-01 'ensure flower scale is logical adding a bit more variation': wider drifts, more spread per plant, more young ones.
export function stature(p, rng, scale, seed) {
  const drift = 0.72 + 0.56 * fbm2D((p.x * 1.3) / scale, (p.z * 1.3) / scale, seed + 203), young = rng() < 0.14 ? 0.56 + rng() * 0.24 : 1;
  const family = 0.84 + 0.32 * clumpOf(p.x, p.z, 0.5 * scale, Math.floor(seed) + 5).tall; // neighbours are about as tall as each other
  return THREE.MathUtils.clamp(drift * family * (0.86 + rng() * 0.28) * young, 0.4, 1.45);
}
const GREENS = ['#4f8a34', '#5b9440', '#478046'].map((c) => new THREE.Color(c));

export function paintNewFlower(system, points, options = {}) {
  const kind = KIND[options.flower] ? options.flower : 'daffodil', [, room, sets] = KIND[kind], unit = unitOf(kind);
  const seed = typeof options.seed === 'number' ? Math.floor(options.seed) : 4242, rng = createRng(seed);
  const raw = typeof options.size === 'number' && options.size > 0 ? options.size : 1, scale = raw < 0.25 ? raw / 0.05 : raw;
  const density = THREE.MathUtils.clamp((options.density ?? 1) * (system.qualityScale ?? 1), 0.35, 2.2);
  const uGrowth = { value: THREE.MathUtils.clamp(options.initialGrowth ?? 0, 0, 1) }, material = plantLife(ownWind(createToonMeadowMaterial(system.sharedUniforms, uGrowth)));
  const curve = sampleStrokeCurve(points), bucket = new MeadowBucket(), set = sets[Math.floor(rng() * sets.length)];
  const petalColour = new THREE.Color(set[0]), centreColour = new THREE.Color(set[1]), cA = new THREE.Color(), cB = new THREE.Color(), cC = new THREE.Color(), cD = new THREE.Color(), cE = new THREE.Color();
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), spots = [];
  const vary = (t, c, h, l) => t.copy(c).offsetHSL((rng() - 0.5) * h, (rng() - 0.5) * 0.05, (rng() - 0.5) * l);
  if (kind === 'sunflower') turnHeads(material, shape(kind).userData.pivot);
  const step = Math.max(room, reachOf(kind) * unit * 1.45) * scale, count = curve.isPoint ? 1 : Math.max(1, Math.min(160, Math.round((curve.totalLength / step) * density)));
  const stems = shape(kind).userData.stems ?? 1, lone = curve.isPoint && options.layout !== 'bunch';
  const put = (p, h, u, child = false) => {
    // a single plant you place yourself is a full one in bloom; in a stroke every plant has its own life
    const L = lone ? { c: { lean: 0, bend: 0, hue: 0, set: 0 }, age: 0, keep: stems } : lifeOf(p, rng, scale, seed, stems);
    if (child) { L.age = -0.95 + rng() * 0.3; L.keep = 1; }
    q.setFromEuler(new THREE.Euler((rng() - 0.5) * 0.12, curve.isPoint && options.layout !== 'bunch' ? (rng() - 0.5) * 0.9 : rng() * TAU, (rng() - 0.5) * 0.12, 'YXZ'));
    if (!lone) leanWith(q, L.c, rng);
    const st = Math.min(0.6, u * 0.5 + rng() * 0.08);
    const wide = h * (0.86 + rng() * 0.28);
    // owner 2026-12-01 'have more variations': now and then a plant of another colour set, and more shade from plant to plant
    const own = lone ? null : sets[Math.floor((rng() < 0.8 ? L.c.set : rng()) * sets.length)], pc = own ? cD.set(own[0]) : petalColour, cc = own ? cE.set(own[1]) : centreColour;
    bucket.add(m.compose(p, q, s.set(wide, h, wide)), vary(cA, GREENS[Math.floor(rng() * GREENS.length)], 0.03, 0.07), ageColour(vary(cB, pc, 0.035, 0.09), L.age, L.c), vary(cC, cc, 0.02, 0.05), st, st + 0.36, 1, rng(), rng() * TAU, (rng() - 0.5) * 0.24, rng(), packLife(L.keep, L.age));
  };
  const heightNow = (p) => unit * scale * (curve.isPoint && options.layout !== 'bunch' ? 1 : stature(p, rng, scale, seed));
  if (options.layout) for (const o of layOut(curve, options.layout, unit * scale * reachOf(kind), rng)) put(o.p, heightNow(o.p), o.u);
  else for (let i = 0; i < count; i++) for (let t = 0; t < 8; t++) {
    const u = count === 1 ? 0.5 : (i + 0.15 + rng() * 0.7) / count, at = curve.sampleAt(u), p = at.position.clone();
    if (!curve.isPoint) p.addScaledVector(at.bitangent, (rng() + rng() - 1) * 0.17 * scale);
    const h = heightNow(p), r = reachOf(kind) * h;
    if (spots.some((o) => o.distanceToSquared(p) < (r * 1.95) ** 2)) continue;
    if (options.reservePlant && !options.reservePlant(p.x, p.z, r)) continue;
    spots.push(p);
    put(p, h, u);
    // seedlings come up beside their parent
    if (!curve.isPoint && rng() < 0.2) { const a = rng() * TAU, d = r * (2.1 + rng() * 0.8), c = p.clone().add(V(Math.cos(a) * d, 0, Math.sin(a) * d)), ch = h * (0.3 + rng() * 0.2); if (!spots.some((o) => o.distanceToSquared(c) < (r * 1.3) ** 2)) { spots.push(c); put(c, ch, u, true); } }
    break;
  }
  const group = new THREE.Group(), mesh = bucket.build(shape(kind), material, true), meshes = mesh ? [mesh] : [], materials = [material];
  if (mesh) group.add(mesh);
  const id = options.id ?? THREE.MathUtils.generateUUID(), speed = THREE.MathUtils.clamp(options.growthSpeed ?? 1, 0.2, 2.5);
  const strokeRecord = {
    id, type: 'new_flower', seed, group, materials, meshes, uGrowth, growth: uGrowth.value, growthSpeed: speed, isGrowing: uGrowth.value < 1,
    update(dt) { if (this.uGrowth.value < 1) this.setGrowth(this.uGrowth.value + dt * 0.6 * speed); },
    setGrowth(v) { this.uGrowth.value = THREE.MathUtils.clamp(v, 0, 1); this.growth = this.uGrowth.value; this.isGrowing = this.growth < 1; },
    resetGrowth() { this.setGrowth(0); },
    dispose() { for (const o of meshes) o.geometry?.dispose(); material.dispose(); }
  };
  group.name = `botanical_stroke_${id}`;
  group.userData.strokeId = id; group.userData.strokeRecord = strokeRecord;
  group.userData.update = (dt) => strokeRecord.update(dt); group.userData.setGrowth = (v) => strokeRecord.setGrowth(v);
  system.rootGroup?.add(group); system.strokes?.set?.(id, strokeRecord);
  return { group, strokeRecord };
}
