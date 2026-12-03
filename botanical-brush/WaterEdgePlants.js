// WaterEdgePlants.js - owner 2026-12-01: reed clumps in the calm, shallow edges of ponds and quiet lake bays (never on rivers or surf
// beaches) and lily pads, a few with a flower, on calm water 0.3 to 1.2 m deep. Instanced, three draw calls; the reeds sway and the pads
// bob in the vertex shader. Placed from the land fields by a fixed seed. Sandbox only. (Not a plant-brush file.)
import * as THREE from 'three';
import { N, CELL, HALF, sampleGrid, noise } from './WaterLand.js';
import { toonLit } from './WaterRocks.js';

const clamp = THREE.MathUtils.clamp;
const pos = (i) => (i + 0.5) * CELL - HALF;
function seeded(seed) { let s = seed >>> 0; return () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const time = { value: 0 };

/** One reed clump: thin bent blades (some with a brown head), vertex colours from dark green at the foot to pale at the tip. */
function reedClump() {
  const r = seeded(77), P = [], C = [], blades = 9, segs = 3;
  const push = (x, y, z, c) => { P.push(x, y, z); C.push(c[0], c[1], c[2]); };
  for (let b = 0; b < blades; b++) {
    const a = r() * 6.28, d = r() * 0.28, bx = Math.cos(a) * d, bz = Math.sin(a) * d, h = 0.75 + 0.5 * r(), lean = (r() - 0.5) * 0.5, la = r() * 6.28, w = 0.035 + 0.02 * r();
    const cx = Math.cos(la), cz = Math.sin(la), sx = -cz, sz = cx;
    const at = (t, side) => { const o = lean * t * t * h; return [bx + cx * o + sx * w * (1 - t * 0.9) * side, t * h, bz + cz * o + sz * w * (1 - t * 0.9) * side]; };
    for (let s = 0; s < segs; s++) {
      const t0 = s / segs, t1 = (s + 1) / segs, col = (t) => [0.3 + 0.2 * t, 0.36 + 0.2 * t, 0.13 + 0.07 * t];
      const a0 = at(t0, -1), b0 = at(t0, 1), a1 = at(t1, -1), b1 = at(t1, 1);
      push(...a0, col(t0)); push(...b0, col(t0)); push(...a1, col(t1)); push(...b0, col(t0)); push(...b1, col(t1)); push(...a1, col(t1));
    }
    if (b % 3 === 0) { // a brown head
      const t = at(1, 0), hh = 0.18, ww = 0.035, br = [0.46, 0.28, 0.13], tp = [0.34, 0.2, 0.09];
      const y0 = t[1] - 0.04;
      for (let k = 0; k < 4; k++) {
        const q = (k / 4) * 6.28, q2 = ((k + 1) / 4) * 6.28;
        push(t[0] + Math.cos(q) * ww, y0, t[2] + Math.sin(q) * ww, br); push(t[0] + Math.cos(q2) * ww, y0, t[2] + Math.sin(q2) * ww, br); push(t[0], y0 + hh, t[2], tp);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3)); g.computeVertexNormals();
  return g;
}
/** A flat lily pad with a wedge missing. */
function padShape() {
  const g = new THREE.CircleGeometry(0.5, 12, 0.35, Math.PI * 2 * 0.9); g.rotateX(-Math.PI / 2);
  const n = g.attributes.position.count, col = new Float32Array(n * 3);
  for (let k = 0; k < n; k++) { col[k * 3] = 0.2; col[k * 3 + 1] = 0.44; col[k * 3 + 2] = 0.15; }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.computeVertexNormals();
  return g;
}
/** A small flower: two rings of pointed petals round a yellow middle. */
function flowerShape() {
  const P = [], C = [], push = (x, y, z, c) => { P.push(x, y, z); C.push(...c); };
  for (let ring = 0; ring < 2; ring++) for (let k = 0; k < 6; k++) {
    const a = (k / 6) * 6.28 + ring * 0.5, a2 = ((k + 0.5) / 6) * 6.28 + ring * 0.5, a3 = ((k - 0.5) / 6) * 6.28 + ring * 0.5, R = 0.17 - ring * 0.05, y = 0.02 + ring * 0.035;
    push(Math.cos(a2) * 0.03, y, Math.sin(a2) * 0.03, [1, 1, 1]); push(Math.cos(a3) * 0.03, y, Math.sin(a3) * 0.03, [1, 1, 1]); push(Math.cos(a) * R, y + 0.05 - ring * 0.01, Math.sin(a) * R, [1, 0.96, 0.96]);
  }
  for (let k = 0; k < 4; k++) { const q = (k / 4) * 6.28, q2 = ((k + 1) / 4) * 6.28; push(Math.cos(q) * 0.035, 0.06, Math.sin(q) * 0.035, [0.95, 0.75, 0.15]); push(Math.cos(q2) * 0.035, 0.06, Math.sin(q2) * 0.035, [0.95, 0.75, 0.15]); push(0, 0.1, 0, [0.95, 0.7, 0.1]); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3)); g.computeVertexNormals();
  return g;
}
const moving = (mat, code) => {
  const lit = mat.onBeforeCompile;
  mat.onBeforeCompile = (sh, r) => { if (lit) lit(sh, r); sh.uniforms.uTime = time; sh.vertexShader = 'uniform float uTime;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n' + code); };
  return mat;
};

/** L = the land from buildLand. reeds / lilies = most clumps and pads. Returns { group, count, update(t) }. */
export function buildEdgePlants(L, reeds = 100, lilies = 60) {
  const group = new THREE.Group(), update = (t) => { time.value = t; };
  if (!L || !L.any) return { group, count: 0, update };
  const r = seeded(51), R = [], P = [];
  for (let j = 3; j < N - 3; j += 2) for (let i = 3; i < N - 3; i += 2) {
    const c = j * N + i, k = L.kind[c], x = pos(i), z = pos(j);
    if ((k !== 1 && k !== 3) || Math.min(i, j, N - 1 - i, N - 1 - j) * CELL < 30) continue;
    if (L.amp[c] > 0.16 || L.river[c] > -9 || L.sd[c] < 0) continue; // calm still water only: no rivers, no surf beaches
    const depth = -L.R[c], cl = noise(x * 0.09 + 5, z * 0.09 + 2), calmBay = k === 3 ? 0.4 : 0.58;
    if (depth > 0.05 && depth < 0.9 && L.sd[c] < 4 && cl > calmBay && r() < 0.16) R.push({ x: x + (r() - 0.5) * 1.8, z: z + (r() - 0.5) * 1.8, c });
    if (depth > 0.3 && depth < 1.2 && L.sd[c] > 1.2 && noise(x * 0.06 + 40, z * 0.06) > 0.5 && r() < 0.09) P.push({ x: x + (r() - 0.5) * 1.8, z: z + (r() - 0.5) * 1.8, c });
  }
  const trim = (a, n) => { for (let q = a.length - 1; q > 0 && a.length > n; q--) { const w = Math.floor(r() * (q + 1)); [a[q], a[w]] = [a[w], a[q]]; } a.length = Math.min(a.length, n); };
  trim(R, reeds); trim(P, lilies);
  const o = new THREE.Object3D(), tint = new THREE.Color();
  if (R.length) {
    const m = new THREE.InstancedMesh(reedClump(), moving(toonLit(new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide }), 0.5),
      'float sw = position.y*position.y*0.06; float ph = instanceMatrix[3].x*0.7 + instanceMatrix[3].z*0.5; transformed.x += sin(uTime*1.7 + ph)*sw*(0.6 + 0.4*sin(uTime*0.9 + ph*1.7)); transformed.z += cos(uTime*1.3 + ph)*sw*0.6;'), R.length);
    m.frustumCulled = false;
    R.forEach((f, n) => { o.position.set(f.x, sampleGrid(L.H, f.x, f.z) - 0.05, f.z); o.rotation.set(0, r() * 6.28, 0); const s = 0.8 + 0.7 * r(); o.scale.set(s, s, s); o.updateMatrix(); m.setMatrixAt(n, o.matrix); m.setColorAt(n, tint.setHSL(0.24 + 0.05 * r(), 0.1, 0.85 + 0.25 * r())); });
    group.add(m);
  }
  if (P.length) {
    const bob = 'float ph = instanceMatrix[3].x*0.9 + instanceMatrix[3].z*0.6; transformed.y += sin(uTime*1.2 + ph)*0.012;';
    const pads = new THREE.InstancedMesh(padShape(), moving(toonLit(new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide }), 0.5), bob), P.length); pads.frustumCulled = false;
    const withFlower = P.filter((_, n) => n % 7 === 3), flowers = withFlower.length ? new THREE.InstancedMesh(flowerShape(), moving(toonLit(new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide }), 0.5), bob), withFlower.length) : null;
    P.forEach((f, n) => { const s = 0.7 + 0.8 * r(); o.position.set(f.x, L.level[f.c] + 0.03, f.z); o.rotation.set(0, r() * 6.28, 0); o.scale.set(s, 1, s); o.updateMatrix(); pads.setMatrixAt(n, o.matrix); pads.setColorAt(n, tint.setHSL(0.27 + 0.06 * r(), 0.1, 0.8 + 0.3 * r())); });
    group.add(pads);
    if (flowers) { withFlower.forEach((f, n) => { o.position.set(f.x + 0.02, L.level[f.c] + 0.05, f.z); o.rotation.set(0, r() * 6.28, 0); o.scale.set(1, 1, 1); o.updateMatrix(); flowers.setMatrixAt(n, o.matrix); flowers.setColorAt(n, tint.setRGB(1, n % 2 ? 0.75 : 1, n % 2 ? 0.85 : 1)); }); flowers.frustumCulled = false; group.add(flowers); }
  }
  return { group, count: R.length + P.length, update };
}
