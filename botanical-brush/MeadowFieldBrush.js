// MeadowFieldBrush.js
// Self-contained procedural flowering meadow engine (zero textures, 8 instanced draw calls).
// Builds layered meadow turf, arching V-creased grass, feathery wild oat panicles,
// chamomile/oxeye daisies, lupine/sage spires, field poppies, yarrow umbels,
// soft ground contact shadows, and drifting sunlit pollen motes.
import * as THREE from 'three';
import { leftOutFlowers } from './leftOutFlowers.js';
import { lightFlowers } from './lightFlowers.js';

export const MEADOW_PALETTES = {
 alpineSummer: {
   name: 'Alpine Summer',
   grassRoot: '#152d17',
   grassMid: '#376b2c',
   grassTip: '#94be46',
   oatHead: '#e2c97a',
   daisyPetal: '#fffaf0',
   daisyTip: '#f2e8d5',
   daisyCenter: '#f2a824',
   spireBase: '#4b3b8c',
   spireTip: '#a995eb',
   poppyBase: '#c92e24',
   poppyTip: '#f56847',
   umbelBase: '#e8eed8',
   umbelTip: '#fffdf7'
 },
 provenceSunset: {
   name: 'Provence Sunset',
   grassRoot: '#1c2e1c',
   grassMid: '#486e3b',
   grassTip: '#a8b856',
   oatHead: '#e6c16c',
   daisyPetal: '#ffde59',
   daisyTip: '#fff5b8',
   daisyCenter: '#c7681a',
   spireBase: '#5d3f8f',
   spireTip: '#c4a6f2',
   poppyBase: '#d44831',
   poppyTip: '#ff966b',
   umbelBase: '#f0e2c6',
   umbelTip: '#fff9eb'
 },
 englishCottage: {
   name: 'English Cottage',
   grassRoot: '#132b1a',
   grassMid: '#2e6334',
   grassTip: '#7eb051',
   oatHead: '#d9c582',
   daisyPetal: '#f2a7b8',
   daisyTip: '#fff0f4',
   daisyCenter: '#edb232',
   spireBase: '#3c5ea8',
   spireTip: '#a6c4f7',
   poppyBase: '#b82534',
   poppyTip: '#eb5e6a',
   umbelBase: '#ebe6ce',
   umbelTip: '#fffdf5'
 },
 goldenPrairie: {
   name: 'Golden Prairie',
   grassRoot: '#262914',
   grassMid: '#596b27',
   grassTip: '#c7b848',
   oatHead: '#f0c869',
   daisyPetal: '#f5b222',
   daisyTip: '#ffe47a',
   daisyCenter: '#422212',
   spireBase: '#782e6e',
   spireTip: '#d67ec7',
   poppyBase: '#db4b16',
   poppyTip: '#ff9e42',
   umbelBase: '#ede1bc',
   umbelTip: '#fff7e0'
 },
 woodlandGlade: {
   name: 'Woodland Glade',
   grassRoot: '#10261b',
   grassMid: '#28593c',
   grassTip: '#75ab63',
   oatHead: '#cfc48e',
   daisyPetal: '#f7faf5',
   daisyTip: '#ffffff',
   daisyCenter: '#e8b938',
   spireBase: '#4f579e',
   spireTip: '#b5bef2',
   poppyBase: '#d96e68',
   poppyTip: '#ffc2b8',
   umbelBase: '#dce8d5',
   umbelTip: '#f8fff5'
 }
};

export const MEADOW_PALETTE_NAMES = Object.keys(MEADOW_PALETTES);

// ============================================================================
// DETERMINISTIC RNG, SPATIAL NOISE & CURVE SAMPLING
// ============================================================================

export function createRng(seedInput) {
 let s = 2166136261 >>> 0;
 if (typeof seedInput === 'number' && Number.isFinite(seedInput)) {
   s = (Math.floor(seedInput * 1000003) ^ 0x9e3779b9) >>> 0;
 } else if (typeof seedInput === 'string') {
   for (let i = 0; i < seedInput.length; i++) {
     s = Math.imul(s ^ seedInput.charCodeAt(i), 16777619) >>> 0;
   }
 }
 if (s === 0) s = 1337;
 return () => {
   s = (s + 0x6d2b79f5) >>> 0;
   let t = Math.imul(s ^ (s >>> 15), 1 | s);
   t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
   return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
 };
}

function hash2D(ix, iz, seed) {
 let h = Math.imul(ix, 374761393) + Math.imul(iz, 668265263) + Math.imul(seed, 1442695041);
 h = (h ^ (h >>> 13)) * 1274126177;
 return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

export function noise2D(x, z, seed = 17) {
 const ix = Math.floor(x);
 const iz = Math.floor(z);
 const fx = x - ix;
 const fz = z - iz;
 const ux = fx * fx * (3 - 2 * fx);
 const uz = fz * fz * (3 - 2 * fz);
 const a = hash2D(ix, iz, seed);
 const b = hash2D(ix + 1, iz, seed);
 const c = hash2D(ix, iz + 1, seed);
 const d = hash2D(ix + 1, iz + 1, seed);
 return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz;
}

export function fbm2D(x, z, seed) {
 return noise2D(x, z, seed) * 0.65 + noise2D(x * 2.13 + 7.4, z * 2.13 - 3.9, seed + 31) * 0.35;
}

export function sampleStrokeCurve(points) {
 const valid = [];
 if (Array.isArray(points)) {
   for (let i = 0; i < points.length; i++) {
     const p = points[i];
     if (p && p.position) {
       valid.push({
         position: new THREE.Vector3(p.position.x, p.position.y, p.position.z),
         normal: new THREE.Vector3(p.normal?.x ?? 0, p.normal?.y ?? 1, p.normal?.z ?? 0).normalize()
       });
     } else if (p && typeof p.x === 'number') {
       valid.push({
         position: new THREE.Vector3(p.x, p.y, p.z),
         normal: new THREE.Vector3(0, 1, 0)
       });
     }
   }
 }
 if (valid.length === 0) {
   valid.push({ position: new THREE.Vector3(0, 0, 0), normal: new THREE.Vector3(0, 1, 0) });
 }
 if (valid.length === 1) {
   const p0 = valid[0];
   const off = Math.abs(p0.normal.x) > 0.9 ? new THREE.Vector3(0, 0.05, 0) : new THREE.Vector3(0.05, 0, 0);
   valid.push({ position: p0.position.clone().add(off), normal: p0.normal.clone() });
 }

 const cum = [0];
 let totalLength = 0;
 for (let i = 1; i < valid.length; i++) {
   totalLength += valid[i].position.distanceTo(valid[i - 1].position);
   cum.push(totalLength);
 }
 totalLength = Math.max(0.0001, totalLength);

 return {
   totalLength,
   isPoint: totalLength < 0.06,
   sampleAt(u) {
     const target = THREE.MathUtils.clamp(u, 0, 1) * totalLength;
     let idx = 0;
     while (idx < cum.length - 2 && cum[idx + 1] < target) idx++;
     const d0 = cum[idx];
     const d1 = cum[idx + 1];
     const frac = d1 > d0 ? (target - d0) / (d1 - d0) : 0;
     const a = valid[idx];
     const b = valid[idx + 1];

     const position = new THREE.Vector3().lerpVectors(a.position, b.position, frac);
     const normal = new THREE.Vector3().lerpVectors(a.normal, b.normal, frac).normalize();
     const tangent = new THREE.Vector3().subVectors(b.position, a.position);
     if (tangent.lengthSq() < 1e-8) tangent.set(1, 0, 0);
     else tangent.normalize();

     const bitangent = new THREE.Vector3().crossVectors(normal, tangent);
     if (bitangent.lengthSq() < 1e-8) bitangent.set(0, 0, 1);
     else bitangent.normalize();
     tangent.crossVectors(bitangent, normal).normalize();

     return { position, normal, tangent, bitangent };
   }
 };
}

// ============================================================================
// PROCEDURAL COMPOUND BOTANICAL GEOMETRY BUILDER
// Vertex attributes: position, normal, uv, aVertMeta(flex, ao, partId, subGrad)
// partId: 0=foliage/stem, 1=petal primary, 2=poppy/accent petal, 3=center/pollen, 4=golden seed-head
// ============================================================================

const _vTmp = new THREE.Vector3();
const _vUp = new THREE.Vector3(0, 1, 0);

class MeadowMeshBuilder {
 constructor() {
   this.pos = [];
   this.uv = [];
   this.meta = [];
   this.idx = [];
 }

 pushVert(x, y, z, u, v, flex, ao, partId, subGrad) {
   this.pos.push(x, y, z);
   this.uv.push(u, v);
   this.meta.push(flex, ao, partId, subGrad);
 }

 /** Twist-free parallel transport tapered curved stem / pedicel */
 addTube(pts, r0, r1, radSegs, tubSegs, flex0, flex1, ao0, ao1, partId = 0) {
   const curve = new THREE.CatmullRomCurve3(pts, false, 'centripetal', 0.5);
   const tangents = [];
   const points = [];
   for (let i = 0; i <= tubSegs; i++) {
     const t = i / tubSegs;
     points.push(curve.getPointAt(t));
     tangents.push(curve.getTangentAt(t).normalize());
   }

   const normals = [];
   const binormals = [];
   const t0 = tangents[0];
   const ref = Math.abs(t0.y) < 0.9 ? _vUp : new THREE.Vector3(1, 0, 0);
   const n0 = new THREE.Vector3().crossVectors(t0, ref).normalize();
   normals.push(n0);
   binormals.push(new THREE.Vector3().crossVectors(t0, n0).normalize());

   const axis = new THREE.Vector3();
   const q = new THREE.Quaternion();
   for (let i = 1; i <= tubSegs; i++) {
     const prevT = tangents[i - 1];
     const curT = tangents[i];
     const nextN = normals[i - 1].clone();
     axis.crossVectors(prevT, curT);
     const s = axis.length();
     if (s > 1e-5) {
       axis.normalize();
       q.setFromAxisAngle(axis, Math.atan2(s, THREE.MathUtils.clamp(prevT.dot(curT), -1, 1)));
       nextN.applyQuaternion(q);
     }
     nextN.projectOnPlane(curT).normalize();
     normals.push(nextN);
     binormals.push(new THREE.Vector3().crossVectors(curT, nextN).normalize());
   }

   const base = this.pos.length / 3;
   for (let i = 0; i <= tubSegs; i++) {
     const t = i / tubSegs;
     const r = THREE.MathUtils.lerp(r0, r1, Math.pow(t, 0.78));
     const P = points[i];
     const N = normals[i];
     const B = binormals[i];
     const flex = THREE.MathUtils.lerp(flex0, flex1, t);
     const ao = THREE.MathUtils.lerp(ao0, ao1, t);

     for (let j = 0; j <= radSegs; j++) {
       const a = (j / radSegs) * Math.PI * 2;
       const c = Math.cos(a);
       const s = Math.sin(a);
       const vx = P.x + (N.x * c + B.x * s) * r;
       const vy = P.y + (N.y * c + B.y * s) * r;
       const vz = P.z + (N.z * c + B.z * s) * r;
       this.pushVert(vx, vy, vz, j / radSegs, t, flex, ao, partId, t);
     }
   }

   const stride = radSegs + 1;
   for (let i = 0; i < tubSegs; i++) {
     for (let j = 0; j < radSegs; j++) {
       const a = base + i * stride + j;
       const b = base + (i + 1) * stride + j;
       const c = base + (i + 1) * stride + j + 1;
       const d = base + i * stride + j + 1;
       this.idx.push(a, b, d, b, c, d);
     }
   }
   return {
     apex: points[tubSegs].clone(),
     apexDir: tangents[tubSegs].clone(),
     pointAt: (t) => curve.getPointAt(t),
     tangentAt: (t) => curve.getTangentAt(t).normalize()
   };
 }

 /** V-creased arching blade (used for meadow grass & narrow basal leaves) */
 addBlade(origin, quat, length, width, arch, vFold, segs, flex0, flex1, ao0, ao1, partId = 0, creased = true) {
   const base = this.pos.length / 3;
   const cols = creased ? 3 : 2; // flat blade (no fold line): half the triangles
   for (let i = 0; i < segs; i++) {
     const t = i / segs;
     const wEnv = Math.sin(Math.pow(t * 0.85 + 0.15, 0.65) * Math.PI) * 0.5 + (1 - t) * 0.5;
     const hw = width * 0.5 * Math.max(0.18, wEnv);
     const y = length * (t - 0.08 * t * t);
     const z = arch * t * t;
     const fold = vFold * (1 - t * 0.7);
     const flex = THREE.MathUtils.lerp(flex0, flex1, t);
     const ao = THREE.MathUtils.lerp(ao0, ao1, Math.pow(t, 0.72));

     const pts = creased
       ? [[-hw, y, z, 0.0], [0, y, z - fold, 0.5], [hw, y, z, 1.0]]
       : [[-hw, y, z, 0.0], [hw, y, z, 1.0]];
     for (let k = 0; k < cols; k++) {
       _vTmp.set(pts[k][0], pts[k][1], pts[k][2]).applyQuaternion(quat).add(origin);
       this.pushVert(_vTmp.x, _vTmp.y, _vTmp.z, pts[k][3], t, flex, ao, partId, t);
     }
   }

   // Pointed tip vertex
   const tipIdx = this.pos.length / 3;
   _vTmp.set(0, length * 0.92, arch).applyQuaternion(quat).add(origin);
   this.pushVert(_vTmp.x, _vTmp.y, _vTmp.z, 0.5, 1.0, flex1, ao1, partId, 1.0);

   for (let i = 0; i < segs - 1; i++) {
     const r0 = base + i * cols;
     const r1 = base + (i + 1) * cols;
     if (creased) this.idx.push(r0 + 0, r0 + 1, r1 + 0, r0 + 1, r1 + 1, r1 + 0, r0 + 1, r0 + 2, r1 + 1, r0 + 2, r1 + 2, r1 + 1);
     else this.idx.push(r0 + 0, r0 + 1, r1 + 0, r0 + 1, r1 + 1, r1 + 0);
   }
   const last = base + (segs - 1) * cols;
   if (creased) this.idx.push(last + 0, last + 1, tipIdx, last + 1, last + 2, tipIdx);
   else this.idx.push(last + 0, last + 1, tipIdx);
 }

 /** Sculpted cupped petal / leaflet extending along +Z in local space */
 addCuppedPetal(origin, quat, length, width, cup, arch, ruffle, uSegs, vSegs, flex, aoBase, aoTip, partId = 1, roundedTip = true) {
   const base = this.pos.length / 3;
   for (let iv = 0; iv <= vSegs; iv++) {
     const v = iv / vSegs;
     const wProfile = roundedTip
       ? Math.pow(Math.sin(Math.pow(v, 0.68) * Math.PI), 0.78)
       : Math.sin(Math.pow(v, 0.72) * Math.PI);
     const hw = width * 0.5 * (0.08 * (1 - v) + wProfile);
     const yArch = arch * Math.sin(v * Math.PI * 0.80);
     const ao = THREE.MathUtils.lerp(aoBase, aoTip, Math.pow(v, 0.75));

     for (let iu = 0; iu <= uSegs; iu++) {
       const u = iu / uSegs;
       const uNorm = u * 2 - 1;
       const x = uNorm * hw;
       const yCup = cup * (uNorm * uNorm) * Math.sin(v * Math.PI);
       const yRuffle = ruffle * Math.sin(uNorm * Math.PI * 3.0) * v * v;
       const z = length * v * (1.0 - (roundedTip ? 0.14 : 0.05) * uNorm * uNorm * v * v);

       _vTmp.set(x, yArch + yCup + yRuffle, z).applyQuaternion(quat).add(origin);
       this.pushVert(_vTmp.x, _vTmp.y, _vTmp.z, u, v, flex, ao, partId, v);
     }
   }

   const stride = uSegs + 1;
   for (let iv = 0; iv < vSegs; iv++) {
     for (let iu = 0; iu < uSegs; iu++) {
       const a = base + iv * stride + iu;
       const b = base + (iv + 1) * stride + iu;
       const c = base + (iv + 1) * stride + iu + 1;
       const d = base + iv * stride + iu + 1;
       // the last row is a single point (tip): its second triangle has no area
       if (iv === vSegs - 1) this.idx.push(a, b, d);
       else this.idx.push(a, b, d, b, c, d);
     }
   }
 }

 /** Sculpted ellipsoid / cushion / seed capsule / bud along +Y */
 addDome(origin, quat, rx, ry, rz, rings, segs, flex, aoBase, aoTip, partId = 3, closedBottom = true) {
   const base = this.pos.length / 3;
   const maxPhi = closedBottom ? Math.PI : Math.PI * 0.58;
   for (let ir = 0; ir <= rings; ir++) {
     const v = ir / rings;
     const phi = v * maxPhi;
     const sinP = Math.sin(phi);
     const cosP = Math.cos(phi);
     const y = (cosP * 0.5 + 0.5) * ry;
     const ao = THREE.MathUtils.lerp(aoTip, aoBase, v);

     for (let is = 0; is <= segs; is++) {
       const u = is / segs;
       const theta = u * Math.PI * 2;
       _vTmp.set(Math.cos(theta) * sinP * rx, y, Math.sin(theta) * sinP * rz).applyQuaternion(quat).add(origin);
       this.pushVert(_vTmp.x, _vTmp.y, _vTmp.z, u, 1.0 - v, flex, ao, partId, 1.0 - v);
     }
   }

   const stride = segs + 1;
   for (let ir = 0; ir < rings; ir++) {
     for (let is = 0; is < segs; is++) {
       const a = base + ir * stride + is;
       const b = base + (ir + 1) * stride + is;
       const c = base + (ir + 1) * stride + is + 1;
       const d = base + ir * stride + is + 1;
       // pole rows are a single point: skip the triangles with no area
       if (ir > 0) this.idx.push(a, b, d);
       if (!(closedBottom && ir === rings - 1)) this.idx.push(b, c, d);
     }
   }
 }

 finish(normalUpBlend = 0.0) {
   const g = new THREE.BufferGeometry();
   g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
   g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
   g.setAttribute('aVertMeta', new THREE.Float32BufferAttribute(this.meta, 4));
   g.setIndex(this.idx);
   g.computeVertexNormals();

   if (normalUpBlend > 0) {
     const n = g.attributes.normal;
     const v = new THREE.Vector3();
     for (let i = 0; i < n.count; i++) {
       v.fromBufferAttribute(n, i).lerp(_vUp, normalUpBlend).normalize();
       n.setXYZ(i, v.x, v.y, v.z);
     }
   }
   return g;
 }
}

// ============================================================================
// SPECIES GEOMETRY FACTORIES (CACHED ONCE)
// ============================================================================

let _geoCache = null;

export function getMeadowGeometries() {
 if (_geoCache) return _geoCache;
 _geoCache = {
   grass: buildMeadowGrassGeometry(),
   seedGrass: buildSeedGrassGeometry(),
   daisy: buildDaisyGeometry(),
   spire: buildSpireGeometry(),
   poppy: buildPoppyGeometry(),
   umbel: buildUmbelGeometry(),
   shadow: buildContactShadowGeometry(),
   pollen: buildPollenMoteGeometry()
 };
 return _geoCache;
}

/** 1. Lush 9-blade arching meadow grass clump with V-creased midribs & curved canopy normals */
function buildMeadowGrassGeometry() {
 const b = new MeadowMeshBuilder();
 const specs = [
   // Inner taller hero blades
   { x: -0.02, z: -0.02, yaw: 0.15, tilt: 0.08, len: 0.98, wid: 0.095, arch: 0.24, hero: true },
   { x:  0.03, z:  0.01, yaw: 2.20, tilt: 0.10, len: 0.92, wid: 0.090, arch: 0.26, hero: true },
   { x: -0.01, z:  0.03, yaw: 4.35, tilt: 0.09, len: 0.88, wid: 0.088, arch: 0.23, hero: true },
   // Outer fanning meadow blades
   { x:  0.07, z: -0.04, yaw: 0.88, tilt: 0.22, len: 0.78, wid: 0.082, arch: 0.28 },
   { x: -0.07, z:  0.05, yaw: 3.10, tilt: 0.24, len: 0.74, wid: 0.082, arch: 0.29 },
   { x:  0.05, z:  0.07, yaw: 5.15, tilt: 0.20, len: 0.80, wid: 0.080, arch: 0.25 },
   { x: -0.06, z: -0.06, yaw: 1.65, tilt: 0.26, len: 0.68, wid: 0.078, arch: 0.26 },
   // Short basal turf blades anchoring the root
   { x:  0.09, z:  0.02, yaw: 3.80, tilt: 0.36, len: 0.50, wid: 0.086, arch: 0.20 },
   { x: -0.08, z: -0.01, yaw: 5.85, tilt: 0.34, len: 0.48, wid: 0.086, arch: 0.19 }
 ];

 const q = new THREE.Quaternion();
 const e = new THREE.Euler();
 const o = new THREE.Vector3();

 for (const s of specs) {
   o.set(s.x, -0.015, s.z);
   e.set(s.tilt, s.yaw, 0, 'YXZ');
   q.setFromEuler(e);
   b.addBlade(o, q, s.len, s.wid, s.arch, 0.018, 2, 0.0, s.len, 0.38, 1.0, 0, !!s.hero && !lightFlowers.on); // 2 segments; outer blades flat: 3 triangles, hero blades 6
 }
 return b.finish(lightFlowers.on ? 0.85 : 0.45);
}

/** 2. Wild Oat / Foxtail Seed-Head Grass (tall slender culm + golden glume panicle) */
function buildSeedGrassGeometry() {
 const b = new MeadowMeshBuilder();
 const stem = b.addTube(
   [
     new THREE.Vector3(0, -0.02, 0),
     new THREE.Vector3(0.01, 0.38, 0.02),
     new THREE.Vector3(0.03, 0.76, 0.09),
     new THREE.Vector3(0.06, 1.04, 0.26)
   ],
   0.010, 0.004, 3, 5, 0.0, 1.0, 0.45, 0.96, 0
 );

 // Two slender basal leaves
 const q = new THREE.Quaternion();
 for (let i = 0; i < 2; i++) {
   q.setFromEuler(new THREE.Euler(0.28 + i * 0.1, i * 3.2 + 0.5, 0, 'YXZ'));
   b.addBlade(new THREE.Vector3(0, 0, 0), q, 0.44 - i * 0.07, 0.048, 0.16, 0.01, 2, 0.0, 0.42, 0.42, 0.95, 0, false);
 }

 // 14 golden oat spikelets/glumes fanning along the upper arching panicle (partId = 4)
 const qSpin = new THREE.Quaternion();
 const qSpike = new THREE.Quaternion();
 const spikes = lightFlowers.on ? 9 : 14;
 for (let i = 0; i < spikes; i++) {
   const t = 0.58 + (i / (spikes - 1)) * 0.41;
   const p = stem.pointAt(t);
   const dir = stem.tangentAt(t);
   const env = Math.sin(((t - 0.55) / 0.46) * Math.PI);
   const yaw = i * 2.39996;
   const len = 0.065 + env * 0.075;
   const wid = 0.024 + env * 0.014;

   qSpin.setFromUnitVectors(_vUp, dir);
   qSpike.setFromEuler(new THREE.Euler(0.32 + (1 - env) * 0.25, yaw, 0, 'YXZ'));
   qSpin.multiply(qSpike);
   b.addCuppedPetal(p, qSpin, len, wid, 0.012, 0.02, 0, 1, 2, t, 0.74, 1.0, 4, false);
 }
 return b.finish(0.25);
}

/** 3. Chamomile / Oxeye Daisy (curved stem + basal leaves + 14-petal hero bloom + companion bud) */
function buildDaisyGeometry() {
 const b = new MeadowMeshBuilder();
 const stem = b.addTube(
   [
     new THREE.Vector3(0, -0.02, 0),
     new THREE.Vector3(0.015, 0.28, 0.01),
     new THREE.Vector3(0.045, 0.58, 0.03),
     new THREE.Vector3(0.055, 0.82, 0.04)
   ],
   0.016, 0.008, 4, 5, 0.0, 0.88, 0.45, 0.95, 0
 );

 // 3 basal rosette leaves + 1 mid-stem leaf
 const q = new THREE.Quaternion();
 for (let i = 0; i < 3; i++) {
   q.setFromEuler(new THREE.Euler(0.55, i * 2.1 + 0.4, 0, 'YXZ'));
   b.addBlade(new THREE.Vector3(0, 0.01, 0), q, 0.24, 0.065, 0.09, 0.012, 2, 0.0, 0.22, 0.45, 0.92, 0);
 }
 const midPt = stem.pointAt(0.42);
 q.setFromEuler(new THREE.Euler(0.75, 1.8, 0, 'YXZ'));
 b.addBlade(midPt, q, 0.16, 0.045, 0.06, 0.008, 2, 0.36, 0.50, 0.65, 0.95, 0);

 // Helper to place a full daisy head
 const addHead = (origin, axis, scale, flex, petalCount) => {
   const hQ = new THREE.Quaternion().setFromUnitVectors(_vUp, axis);
   // Green calyx underside
   b.addDome(origin.clone().addScaledVector(axis, -0.02 * scale), hQ, 0.072 * scale, 0.045 * scale, 0.072 * scale, 2, 6, flex, 0.60, 0.82, 0, true);
   // Golden pollen disc cushion
   b.addDome(origin, hQ, 0.078 * scale, 0.058 * scale, 0.078 * scale, 2, 6, flex, 0.80, 1.0, 3, false);

   // Alternating two-tier ray petals (organic slight tilt & length variation)
   const pQ = new THREE.Quaternion();
   const e = new THREE.Euler();
   const rad = new THREE.Vector3();
   for (let i = 0; i < petalCount; i++) {
     const yaw = (i / petalCount) * Math.PI * 2 + ((i * 37) % 11 - 5) * 0.012;
     const tier = i % 2;
     const pitch = tier === 0 ? -0.05 : 0.07;
     e.set(pitch, yaw, 0, 'YXZ');
     pQ.copy(hQ).multiply(new THREE.Quaternion().setFromEuler(e));

     rad.set(Math.sin(yaw), 0.012 * tier, Math.cos(yaw)).applyQuaternion(hQ).multiplyScalar(0.055 * scale);
     const pLen = (0.195 + ((i * 19) % 7) * 0.006) * scale;
     const pWid = 0.054 * scale;
     b.addCuppedPetal(origin.clone().add(rad), pQ, pLen, pWid, 0.009 * scale, 0.018 * scale, 0, 1, 3, flex, 0.78, 1.0, 5, true); // partId 5: daisy ray petal (keeps its own colour, not the centre's)
   }
 };

 addHead(stem.apex, stem.apexDir.clone().lerp(_vUp, 0.45).normalize(), 1.0, 0.88, 14);

 // Companion smaller bloom branching off at mid-height
 const sideBase = stem.pointAt(0.46);
 const sideStem = b.addTube(
   [
     sideBase,
     sideBase.clone().add(new THREE.Vector3(-0.07, 0.13, -0.04)),
     sideBase.clone().add(new THREE.Vector3(-0.12, 0.26, -0.07))
   ],
   0.009, 0.006, 3, 3, 0.42, 0.72, 0.65, 0.95, 0
 );
 addHead(sideStem.apex, sideStem.apexDir.clone().lerp(_vUp, 0.35).normalize(), 0.68, 0.72, 10);

 return b.finish(0.12);
}

/** 4. Meadow Sage / Lupine Spire (upright vertical floral raceme with 18 whorled florets) */
function buildSpireGeometry() {
 const b = new MeadowMeshBuilder();
 const stem = b.addTube(
   [
     new THREE.Vector3(0, -0.02, 0),
     new THREE.Vector3(-0.01, 0.36, 0.01),
     new THREE.Vector3(0.015, 0.72, 0.02),
     new THREE.Vector3(0.025, 1.06, 0.03)
   ],
   0.019, 0.006, 4, 6, 0.0, 1.0, 0.42, 0.96, 0
 );

 // 4 lush palmate-like basal leaves
 const q = new THREE.Quaternion();
 for (let i = 0; i < 4; i++) {
   q.setFromEuler(new THREE.Euler(0.42 + (i % 2) * 0.18, i * 1.57 + 0.3, 0, 'YXZ'));
   b.addBlade(new THREE.Vector3(0, 0.01, 0), q, 0.30, 0.075, 0.11, 0.014, 2, 0.0, 0.26, 0.42, 0.92, 0);
 }

 // 18 hooded florets spiraling up the raceme (larger open blooms below -> tight buds at apex)
 const qBase = new THREE.Quaternion();
 const qLocal = new THREE.Quaternion();
 const qLip = new THREE.Quaternion();
 for (let i = 0; i < 18; i++) {
   const f = i / 17;
   const t = 0.34 + f * 0.63;
   const pos = stem.pointAt(t);
   const dir = stem.tangentAt(t);
   const yaw = i * 2.39996;
   const sz = THREE.MathUtils.lerp(1.05, 0.38, Math.pow(f, 0.85));
   const pitch = THREE.MathUtils.lerp(0.18, -0.68, f);

   qBase.setFromUnitVectors(_vUp, dir);
   qLocal.setFromEuler(new THREE.Euler(pitch, yaw, 0, 'YXZ'));
   qBase.multiply(qLocal);

   // Upper banner/hood petal (partId = 1)
   b.addCuppedPetal(pos, qBase, 0.125 * sz, 0.078 * sz, 0.022 * sz, 0.035 * sz, 0, 1, 2, t, 0.70, 1.0, 1, true);
   // Lower contrasting keel/lip petal (partId = 1, shifted downward)
   qLip.copy(qBase).multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(0.45, 0, 0)));
   b.addCuppedPetal(pos, qLip, 0.095 * sz, 0.056 * sz, -0.014 * sz, -0.012 * sz, 0, 1, 2, t, 0.68, 0.96, 1, true);
 }

 // Fresh bud tip at spire apex
 const tipQ = new THREE.Quaternion().setFromUnitVectors(_vUp, stem.apexDir);
 b.addDome(stem.apex, tipQ, 0.022, 0.055, 0.022, 2, 5, 1.0, 0.78, 1.0, 0, true);

 return b.finish(0.10);
}

/** 5. Field Poppy (4 concentric ruffled silk petals + dark eye + seed capsule + drooping bud) */
function buildPoppyGeometry() {
 const b = new MeadowMeshBuilder();
 const stem = b.addTube(
   [
     new THREE.Vector3(0, -0.02, 0),
     new THREE.Vector3(-0.02, 0.30, 0.02),
     new THREE.Vector3(0.02, 0.62, 0.05),
     new THREE.Vector3(0.05, 0.88, 0.07)
   ],
   0.015, 0.008, 4, 5, 0.0, 0.92, 0.44, 0.95, 0
 );

 // 2 basal arching leaves
 const q = new THREE.Quaternion();
 for (let i = 0; i < 2; i++) {
   q.setFromEuler(new THREE.Euler(0.52, i * 3.1 + 0.7, 0, 'YXZ'));
   b.addBlade(new THREE.Vector3(0, 0.01, 0), q, 0.28, 0.072, 0.10, 0.014, 2, 0.0, 0.25, 0.45, 0.92, 0);
 }

 // Poppy flower head (4 overlapping ruffled saucer petals — partId = 2 triggers velvety eye blotch)
 const apex = stem.apex;
 const headAxis = stem.apexDir.clone().lerp(_vUp, 0.55).normalize();
 const hQ = new THREE.Quaternion().setFromUnitVectors(_vUp, headAxis);

 // Sage seed pod + dark pollen stamen cushion
 b.addDome(apex.clone().addScaledVector(headAxis, 0.012), hQ, 0.056, 0.068, 0.056, 3, 6, 0.92, 0.72, 1.0, 3, true);

 const pQ = new THREE.Quaternion();
 for (let i = 0; i < 4; i++) {
   const isInner = i % 2 === 1;
   const yaw = (i / 4) * Math.PI * 2 + 0.2;
   const pitch = isInner ? -0.44 : -0.26;
   pQ.copy(hQ).multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(pitch, yaw, 0, 'YXZ')));
   const len = isInner ? 0.22 : 0.25;
   const wid = isInner ? 0.25 : 0.28;
   const lift = isInner ? 0.010 : 0.0;
   b.addCuppedPetal(
     apex.clone().addScaledVector(headAxis, lift),
     pQ,
     len,
     wid,
     0.048,
     0.065,
     0.014,
     4,
     4,
     0.92,
     0.66,
     1.0,
     2,
     true
   );
 }

 // Characteristic nodding hooked poppy bud on side stalk
 const budBase = stem.pointAt(0.32);
 const budStem = b.addTube(
   [
     budBase,
     budBase.clone().add(new THREE.Vector3(-0.08, 0.22, -0.04)),
     budBase.clone().add(new THREE.Vector3(-0.14, 0.34, -0.06)),
     budBase.clone().add(new THREE.Vector3(-0.17, 0.29, -0.07))
   ],
   0.008, 0.006, 3, 4, 0.30, 0.62, 0.62, 0.92, 0
 );
 const budQ = new THREE.Quaternion().setFromUnitVectors(_vUp, budStem.apexDir);
 b.addDome(budStem.apex, budQ, 0.036, 0.072, 0.036, 3, 5, 0.62, 0.68, 0.95, 0, true);

 return b.finish(0.08);
}

/** 6. Queen Anne's Lace / Wild Yarrow Umbel (branching pedicels topped with lacy floret dome) */
function buildUmbelGeometry() {
 const b = new MeadowMeshBuilder();
 const stem = b.addTube(
   [
     new THREE.Vector3(0, -0.02, 0),
     new THREE.Vector3(0.015, 0.26, -0.01),
     new THREE.Vector3(0.025, 0.56, 0.01)
   ],
   0.014, 0.009, 4, 4, 0.0, 0.72, 0.44, 0.92, 0
 );

 // 2 fine basal leaves
 const q = new THREE.Quaternion();
 for (let i = 0; i < 2; i++) {
   q.setFromEuler(new THREE.Euler(0.48, i * 3.0 + 1.1, 0, 'YXZ'));
   b.addBlade(new THREE.Vector3(0, 0.01, 0), q, 0.22, 0.052, 0.08, 0.01, 2, 0.0, 0.20, 0.45, 0.92, 0);
 }

 // 7 radiating umbellet pedicels (1 center + 6 outer) forming an airy lacy canopy
 const hub = stem.apex;
 const umbellets = [{ dx: 0, dz: 0, dy: 0.16, r: 1.0 }];
 for (let i = 0; i < 6; i++) {
   const a = (i / 6) * Math.PI * 2 + 0.25;
   const rad = 0.115 + (i % 2) * 0.02;
   umbellets.push({ dx: Math.cos(a) * rad, dz: Math.sin(a) * rad, dy: 0.125 + (i % 2) * 0.018, r: 0.88 });
 }

 const fQ = new THREE.Quaternion();
 for (let u = 0; u < umbellets.length; u++) {
   const um = umbellets[u];
   const tip = hub.clone().add(new THREE.Vector3(um.dx, um.dy, um.dz));
   const mid = hub.clone().lerp(tip, 0.5).add(new THREE.Vector3(um.dx * 0.2, 0.02, um.dz * 0.2));
   b.addTube([hub, mid, tip], 0.006, 0.004, 3, 2, 0.72, 0.88, 0.72, 0.92, 0);

   // 5 tiny star florets per umbellet (35 florets total)
   const dir = tip.clone().sub(hub).lerp(_vUp, 0.65).normalize();
   const baseQ = new THREE.Quaternion().setFromUnitVectors(_vUp, dir);
   for (let k = 0; k < 5; k++) {
     const a = (k / 5) * Math.PI * 2 + u * 0.5;
     const off = new THREE.Vector3(Math.cos(a) * 0.024 * um.r, 0.004, Math.sin(a) * 0.024 * um.r).applyQuaternion(baseQ);
     fQ.copy(baseQ).multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(0.12, a, 0, 'YXZ')));
     b.addDome(tip.clone().add(off), fQ, 0.028 * um.r, 0.020 * um.r, 0.028 * um.r, 1, 4, 0.88, 0.80, 1.0, 1, false);
   }
 }

 return b.finish(0.45);
}

/** 7. Soft Ground Contact Shadow Quad */
function buildContactShadowGeometry() {
 const g = new THREE.BufferGeometry();
 g.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, -1, -1, 0, 1, 1, 0, 1, 1, 0, -1], 3));
 g.setAttribute('normal', new THREE.Float32BufferAttribute([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0], 3));
 g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 0, 1, 1, 1, 1, 0], 2));
 g.setIndex([0, 1, 2, 0, 2, 3]);
 return g;
}

/** 8. Crossed Tiny Sunlit Pollen / Seed Mote (4 tris) */
function buildPollenMoteGeometry() {
 const s = 0.004; // was 0.012: up close it showed as a big blurry blob (owner 2026-11-27)
 const g = new THREE.BufferGeometry();
 g.setAttribute(
   'position',
   new THREE.Float32BufferAttribute([
     -s, -s, 0,   s, -s, 0,   s, s, 0,   -s, s, 0,
      0, -s, -s,  0, -s, s,   0, s, s,    0, s, -s
   ], 3)
 );
 g.setAttribute(
   'uv',
   new THREE.Float32BufferAttribute([
     0, 0, 1, 0, 1, 1, 0, 1,
     0, 0, 1, 0, 1, 1, 0, 1
   ], 2)
 );
 g.setIndex([0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7]);
 return g;
}

// ============================================================================
// UNIFIED MEADOW SHADER (WIND WAVES + PBR-LITE BOTANICAL LIGHTING + SPECIES DETAIL)
// ============================================================================

const SHARED_MEADOW_WIND_GLSL = /* glsl */ `
 uniform float uTime;
 uniform vec3 uWindDir;
 uniform float uWindStrength;

 struct WindSample {
   vec3 offset;
   float gustCrest;
 };

 WindSample sampleMeadowWind(vec3 worldRoot, float flex, float swayMul, float phaseSeed) {
   vec3 wDir = length(uWindDir) > 0.001 ? normalize(uWindDir) : vec3(0.94, 0.0, 0.34);
   vec3 crossDir = normalize(cross(vec3(0.0, 1.0, 0.0), wDir + vec3(0.0005, 0.0, 0.0005)));

   float proj = dot(worldRoot.xz, wDir.xz);
   float crossProj = dot(worldRoot.xz, crossDir.xz);

   // Rolling diagonal meadow swell + organic cross-swell + fine flutter
   float wavePhase = proj * 1.35 + crossProj * 0.45 - uTime * 2.15;
   float primaryWave = sin(wavePhase) * 0.62 + sin(wavePhase * 0.53 + crossProj * 0.9 - uTime * 0.72) * 0.38;
   float gustCrest = smoothstep(-0.20, 0.95, primaryWave);

   float idle = sin(uTime * 1.45 + phaseSeed * 6.28318) * 0.24;
   float flutter = sin(uTime * 5.2 + phaseSeed * 19.0 + proj * 3.1) * (0.08 + 0.14 * gustCrest);

   float effWind = max(0.05, uWindStrength);
   float bend = flex * flex * (0.65 + 0.35 * flex);
   float fwdDisp = ((primaryWave * 0.5 + 0.5) * 0.14 * effWind + idle * 0.045 * effWind + flutter * 0.03 * effWind) * swayMul * bend;
   float latDisp = cos(uTime * 1.85 + phaseSeed * 6.28318 + proj) * 0.022 * effWind * swayMul * bend;
   float droopY = -length(vec2(fwdDisp, latDisp)) * 0.28 * flex;

   WindSample ws;
   ws.offset = wDir * fwdDisp + crossDir * latDisp + vec3(0.0, droopY, 0.0);
   ws.gustCrest = gustCrest;
   return ws;
 }
`;

export function createMeadowMaterial(sharedUniforms, growthUniform) {
 return new THREE.ShaderMaterial({
   uniforms: {
     uTime: sharedUniforms.uTime,
     uWindDir: sharedUniforms.uWindDir,
     uWindStrength: sharedUniforms.uWindStrength,
     uSunDirection: sharedUniforms.uSunDirection,
     uSunColor: sharedUniforms.uSunColor,
     uSkyColor: sharedUniforms.uSkyColor,
     uGroundColor: sharedUniforms.uGroundColor,
     uLitTint: sharedUniforms.uLitTint,
     uGrowth: growthUniform,
     uToon: { value: 0 } // owner 2026-11-27: 1 = toon look (set from options.look)
   },
   side: THREE.DoubleSide,
   vertexShader: /* glsl */ `
     attribute vec4 aVertMeta;    // x: flex, y: ao, z: partId, w: subGrad
     attribute vec3 aInstColorA;  // base foliage / grass tint
     attribute vec3 aInstColorB;  // tip foliage OR flower primary pigment
     attribute vec3 aInstColorC;  // flower tip / center / oat accent
     attribute vec4 aInstGrowth;  // x: startW, y: endW, z: swayMul, w: phaseSeed

     uniform float uGrowth;

     varying vec2 vUv;
     varying vec4 vMeta;
     varying vec3 vColA;
     varying vec3 vColB;
     varying vec3 vColC;
     varying vec3 vWorldNormal;
     varying vec3 vViewDir;
     varying float vGrowth;
     varying float vGust;
     varying float vPhase;

     ${SHARED_MEADOW_WIND_GLSL}

     vec3 transformNormalSafe(mat3 m, vec3 n) {
       vec3 c0 = cross(m[1], m[2]);
       vec3 c1 = cross(m[2], m[0]);
       vec3 c2 = cross(m[0], m[1]);
       float detSign = dot(m[0], c0) < 0.0 ? -1.0 : 1.0;
       vec3 res = (mat3(c0, c1, c2) * n) * detSign;
       float len = length(res);
       return len > 1e-6 ? res / len : normalize(n);
     }

     void main() {
       float startW = aInstGrowth.x;
       float endW = max(startW + 0.001, aInstGrowth.y);
       float swayMul = aInstGrowth.z;
       float phase = aInstGrowth.w;

       float rawG = clamp((uGrowth - startW) / (endW - startW), 0.0, 1.0);
       // Springy organic shoot-up growth
       float g = rawG * rawG * (3.0 - 2.0 * rawG);
       vGrowth = g;

       if (g <= 0.001) {
         gl_Position = vec4(0.0, 0.0, 2.0, 1.0);
         return;
       }

       // Progressive shoot growth: base widens first, stem rises, petals open last
       float xzScale = smoothstep(0.0, 0.72, g);
       float yScale = g;
       vec3 localP = vec3(position.x * xzScale, position.y * yScale, position.z * xzScale);

       vec4 worldPos = modelMatrix * (instanceMatrix * vec4(localP, 1.0));
       vec4 worldRoot = modelMatrix * (instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0));

       float flex = aVertMeta.x * g;
       WindSample ws = sampleMeadowWind(worldRoot.xyz, flex, swayMul, phase);
       worldPos.xyz += ws.offset;

       mat3 combinedMat = mat3(modelMatrix) * mat3(instanceMatrix);
       vec3 nWorld = transformNormalSafe(combinedMat, normal);
       // Tilt normals into the wind wave so sunlit ripples sweep visibly across the meadow
       vWorldNormal = normalize(nWorld + ws.offset * 1.4);
       vViewDir = cameraPosition - worldPos.xyz;

       vUv = uv;
       vMeta = aVertMeta;
       vColA = aInstColorA;
       vColB = aInstColorB;
       vColC = aInstColorC;
       vGust = ws.gustCrest;
       vPhase = phase;

       gl_Position = projectionMatrix * viewMatrix * worldPos;
     }
   `,
   fragmentShader: /* glsl */ `
     // (no precision line: three.js sets the same one for both halves; a forced highp here broke linking on the app's mediump setting, fix 2026-11-27)

     uniform vec3 uSunDirection;
     uniform vec3 uSunColor;
     uniform vec3 uSkyColor;
     uniform vec3 uGroundColor;
     uniform vec3 uLitTint;
     uniform float uWindStrength;
     uniform float uToon;

     varying vec2 vUv;
     varying vec4 vMeta;
     varying vec3 vColA;
     varying vec3 vColB;
     varying vec3 vColC;
     varying vec3 vWorldNormal;
     varying vec3 vViewDir;
     varying float vGrowth;
     varying float vGust;
     varying float vPhase;

       // Toon look (owner 2026-11-27, from ToonWildflowerField.js): two crisp light bands, a tinted (never black)
       // shadow, a soft highlight band, a golden edge light and a warm glow when the sun is behind the plant.
       vec3 toonShade(vec3 baseCol, vec3 shadowTint, float rimStrength, float backGlow, vec3 N, vec3 L, vec3 V, vec3 sunColor) {
         float ndl = dot(N, L);
         float ndv = clamp(abs(dot(N, V)), 0.0, 1.0);
         float litBand = smoothstep(-0.08, 0.08, ndl);
         float hiBand = smoothstep(0.56, 0.70, ndl);
         vec3 sunWarm = sunColor * vec3(1.06, 0.99, 0.86);
         vec3 colShadow = baseCol * shadowTint * 0.88;
         vec3 colMid = baseCol * mix(vec3(1.0), sunWarm, 0.55) * 1.02;
         vec3 colHi = min(vec3(1.15), colMid * 1.16 + sunWarm * 0.08);
         vec3 c = mix(colShadow, colMid, litBand);
         c = mix(c, colHi, hiBand * 0.58);
         float rim = smoothstep(0.56, 0.74, 1.0 - ndv) * smoothstep(-0.25, 0.30, ndl);
         c += mix(baseCol * 0.6, sunWarm, 0.65) * (rim * rimStrength);
         float back = smoothstep(0.42, 0.78, dot(V, -L));
         c += (baseCol * vec3(1.3, 1.15, 0.55)) * sunWarm * (back * backGlow);
         return c / (vec3(1.0) + c * 0.16);
       }
       vec3 linearToScreen(vec3 c) {
         c = max(c, vec3(0.0));
         return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(vec3(0.0031308), c));
       }

     void main() {
       if (vGrowth <= 0.001) discard;

       float flex = vMeta.x;
       float ao = vMeta.y;
       float partId = vMeta.z;
       float subGrad = vMeta.w;
       float across = abs(vUv.x - 0.5) * 2.0;

       vec3 pigment = vColA;
       float translucency = 0.55;
       float roughness = 0.44;
       float specStrength = 0.36;
       float velvet = 0.08;

       if (partId < 0.5) {
         // FOLIAGE, GRASS BLADES & STEMS
         vec3 deepRoot = vColA * vec3(0.46, 0.56, 0.50);
         vec3 freshTip = mix(vColA * vec3(1.32, 1.46, 0.84), vec3(0.84, 0.88, 0.36), 0.32);
         pigment = mix(deepRoot, vColA, smoothstep(0.0, 0.42, flex));
         pigment = mix(pigment, freshTip, smoothstep(0.42, 1.0, flex));

         // Central blade midrib + subtle parallel vascular ribs
         float midrib = exp(-across * 9.0) * smoothstep(0.08, 0.40, subGrad);
         float ribs = sin(vUv.x * 18.85) * 0.5 + 0.5;
         pigment *= 0.92 + 0.14 * mix(ribs, midrib, 0.45);
         // Traveling sunlit wave sheen on wind crests
         pigment = mix(pigment, vec3(0.95, 0.91, 0.48), vGust * uWindStrength * flex * flex * 0.24);

         translucency = 0.62;
         roughness = 0.36;
         specStrength = 0.46;
         velvet = 0.06;
       } else if (partId < 1.5) {
         // STANDARD PETALS & FLORETS (daisies, lupine spires, yarrow umbels)
         pigment = mix(vColB, vColC, smoothstep(0.10, 0.92, subGrad));
         float striations = sin((vUv.x - 0.5) * 20.0 + vPhase * 3.0) * 0.5 + 0.5;
         pigment *= 0.95 + 0.09 * striations;
         // Subtle warm nectar tint near petal claw
         pigment += vec3(0.07, 0.05, 0.005) * (1.0 - smoothstep(0.0, 0.35, subGrad));

         translucency = 0.80;
         roughness = 0.46;
         specStrength = 0.20;
         velvet = 0.30;
       } else if (partId < 2.5) {
         // POPPY SILK PETALS (crinkly radial pleats + dark velvety basal eye blotch)
         pigment = mix(vColB, vColC, smoothstep(0.12, 0.95, subGrad));
         float pleats = sin((vUv.x - 0.5) * 28.0 + sin(subGrad * 7.0) * 0.6) * 0.5 + 0.5;
         pigment *= 0.93 + 0.13 * pleats * subGrad;

         float blotchCoord = subGrad * 2.5 + across * 0.40 + sin(vUv.x * 34.0 + vPhase * 6.0) * 0.05;
         float blotch = 1.0 - smoothstep(0.32, 0.62, blotchCoord);
         float halo = smoothstep(0.32, 0.48, blotchCoord) * (1.0 - smoothstep(0.48, 0.72, blotchCoord));
         pigment = mix(pigment, vColC * 1.18, halo * 0.35);
         pigment = mix(pigment, vColB * vec3(0.16, 0.08, 0.11), blotch * 0.90);

         translucency = mix(0.84, 0.15, blotch);
         roughness = mix(0.40, 0.78, blotch);
         specStrength = mix(0.28, 0.06, blotch);
         velvet = mix(0.26, 0.48, blotch);
       } else if (partId < 3.5) {
         // FLOWER CENTERS & POLLEN CUSHIONS
         float spA = sin(vUv.x * 50.26 + vUv.y * 26.0);
         float spB = sin(vUv.x * 31.41 - vUv.y * 34.0);
         float florets = smoothstep(-0.3, 0.85, spA * spB);
         float pollenRing = smoothstep(0.28, 0.76, vUv.y) * (1.0 - smoothstep(0.82, 1.0, vUv.y));

         pigment = mix(vColC * 0.76, vColC, 0.35 + 0.65 * vUv.y);
         pigment += vec3(0.22, 0.15, 0.02) * (pollenRing * 0.8 + florets * 0.3);
         ao *= 0.80 + 0.25 * florets;

         translucency = 0.22;
         roughness = 0.78;
         specStrength = 0.08;
         velvet = 0.34;
       } else if (partId < 4.5) {
         // GOLDEN OAT / FOXTAIL SEED HEADS
         float husk = sin(vUv.x * 16.0 + subGrad * 12.0) * 0.5 + 0.5;
         pigment = mix(vColB, vColC, smoothstep(0.15, 0.95, subGrad)) * (0.90 + 0.16 * husk);

         translucency = 0.78;
         roughness = 0.52;
         specStrength = 0.34;
         velvet = 0.28;
       } else {
         // DAISY RAY PETALS (fix 2026-11-27: they used the centre colour as their tip and came out orange)
         vec3 tipCol = mix(vColB, vec3(1.0), 0.30);
         pigment = mix(vColB, tipCol, smoothstep(0.15, 0.95, subGrad));
         float striations = sin((vUv.x - 0.5) * 20.0 + vPhase * 3.0) * 0.5 + 0.5;
         pigment *= 0.95 + 0.07 * striations;
         // Faint warm glow from the centre at the petal base
         pigment = mix(pigment, vColC, (1.0 - smoothstep(0.0, 0.22, subGrad)) * 0.18);

         translucency = 0.80;
         roughness = 0.46;
         specStrength = 0.20;
         velvet = 0.30;
       }

       // Physically-grounded two-sided botanical lighting
       vec3 N = normalize(vWorldNormal);
       if (!gl_FrontFacing) N = -N;
       vec3 L = normalize(uSunDirection);
       vec3 V = normalize(vViewDir);

       if (uToon > 0.5) {
         // shadow colour and edge/back glow per part, as in the Toon Meadow
         vec3 tint = partId < 0.5 ? vec3(0.46, 0.62, 0.64)
                   : partId < 1.5 ? vec3(0.64, 0.58, 0.74)
                   : partId < 2.5 ? vec3(0.60, 0.38, 0.54)
                   : partId < 3.5 ? vec3(0.68, 0.52, 0.46)
                   : partId < 4.5 ? vec3(0.64, 0.58, 0.48)
                   : vec3(0.64, 0.58, 0.74);
         float rimS = partId < 0.5 ? 0.22 : partId < 2.5 ? 0.45 : 0.36;
         float backS = partId < 0.5 ? 0.30 : partId < 3.5 && partId > 2.5 ? 0.12 : 0.36;
         vec3 toonBase = partId < 0.5 ? pigment * vec3(1.35, 1.45, 1.0) : pigment;
         vec3 tc = toonShade(toonBase * mix(0.85, 1.0, ao), tint, rimS, backS, N, L, V, uSunColor);
         gl_FragColor = vec4(linearToScreen(tc * uLitTint), 1.0);
         return;
       }
       vec3 H = normalize(L + V);

       float ndl = dot(N, L);
       float ndv = clamp(abs(dot(N, V)), 0.001, 1.0);
       float ndh = max(dot(N, H), 0.0);

       float wrapDiff = clamp((ndl + 0.44) / 1.44, 0.0, 1.0);
       wrapDiff = mix(wrapDiff * wrapDiff, wrapDiff, 0.55);

       float hemi = 0.5 + 0.5 * N.y;
       vec3 ambient = mix(uGroundColor * vec3(0.82, 0.90, 0.98), uSkyColor, hemi) * ao;

       // Warm saturated subsurface scattering (sunlight glowing through blades & petals)
       vec3 sssDir = normalize(L + N * 0.35);
       float backScatter = pow(clamp(dot(V, -sssDir), 0.0, 1.0), 3.0);
       float thinLight = clamp(-ndl + 0.45, 0.0, 1.0) * 0.48 + backScatter * 0.95;
       vec3 sssTint = mix(pigment, pigment * pigment * 1.45 + vec3(0.08, 0.06, 0.0), 0.62);
       vec3 sss = sssTint * uSunColor * (thinLight * translucency * 0.54);

       // Dielectric specular + velvety grazing sheen
       float fresnel = 0.04 + 0.96 * pow(1.0 - ndv, 5.0);
       float shininess = mix(88.0, 10.0, roughness);
       float spec = pow(ndh, shininess) * ((shininess + 8.0) / 25.1327) * max(ndl, 0.0) * specStrength * (0.35 + 0.65 * fresnel);
       float sheen = pow(1.0 - ndv, 2.8) * (0.35 + 0.65 * wrapDiff) * velvet;
       vec3 sheenCol = mix(pigment * 1.24 + vec3(0.06), uSunColor, 0.35);

       vec3 lit = pigment * (ambient * 0.56 + uSunColor * (wrapDiff * 0.68))
                + sss + uSunColor * spec + sheenCol * sheen;

       // Fix 2026-11-27: the palette colours are linear, but this shader wrote them straight out, so the meadow came out
       // nearly black. Convert to the screen's sRGB like three.js does for its own materials.
       gl_FragColor = vec4(linearToScreen(lit * uLitTint), 1.0);
     }
   `
 });
}

function createMeadowShadowMaterial(sharedUniforms, growthUniform) {
 return new THREE.ShaderMaterial({
   uniforms: { uGrowth: growthUniform },
   transparent: true,
   depthWrite: false,
   polygonOffset: true,
   polygonOffsetFactor: -1,
   polygonOffsetUnits: -2,
   side: THREE.FrontSide,
   vertexShader: /* glsl */ `
     attribute vec4 aInstGrowth; // x: startW, y: endW, z: opacity, w: seed
     uniform float uGrowth;
     varying vec2 vUv;
     varying float vOpacity;
     varying float vSeed;

     void main() {
       float g = clamp((uGrowth - aInstGrowth.x) / max(0.001, aInstGrowth.y - aInstGrowth.x), 0.0, 1.0);
       g = g * g * (3.0 - 2.0 * g);
       vec3 localP = position * mix(0.35, 1.0, g);
       vUv = uv;
       vOpacity = aInstGrowth.z * g;
       vSeed = aInstGrowth.w;
       gl_Position = projectionMatrix * viewMatrix * (modelMatrix * (instanceMatrix * vec4(localP, 1.0)));
     }
   `,
   fragmentShader: /* glsl */ `
     // (no precision line: three.js sets the same one for both halves; a forced highp here broke linking on the app's mediump setting, fix 2026-11-27)
     varying vec2 vUv;
     varying float vOpacity;
     varying float vSeed;

     void main() {
       if (vOpacity <= 0.005) discard;
       vec2 p = vUv * 2.0 - 1.0;
       float a = atan(p.y, p.x);
       float wobble = 1.0 + 0.09 * sin(a * 3.0 + vSeed * 6.283) + 0.05 * cos(a * 5.0 - vSeed * 4.2);
       float r = length(p) * wobble;
       float alpha = exp(-r * r * 3.2) * smoothstep(1.0, 0.68, r) * vOpacity;
       if (alpha < 0.006) discard;
       gl_FragColor = vec4(0.07, 0.12, 0.08, alpha);
     }
   `
 });
}

function createPollenMaterial(sharedUniforms, growthUniform) {
 return new THREE.ShaderMaterial({
   uniforms: {
     uTime: sharedUniforms.uTime,
     uWindDir: sharedUniforms.uWindDir,
     uWindStrength: sharedUniforms.uWindStrength,
     uSunColor: sharedUniforms.uSunColor,
     uGrowth: growthUniform
   },
   transparent: true,
   depthWrite: false,
   side: THREE.DoubleSide,
   vertexShader: /* glsl */ `
     attribute vec4 aInstGrowth; // x: startW, y: endW, z: driftRadius, w: phase
     uniform float uTime;
     uniform vec3 uWindDir;
     uniform float uWindStrength;
     uniform float uGrowth;
     varying vec2 vUv;
     varying float vAlpha;

     void main() {
       float g = clamp((uGrowth - aInstGrowth.x) / max(0.001, aInstGrowth.y - aInstGrowth.x), 0.0, 1.0);
       g = g * g * (3.0 - 2.0 * g);
       float ph = aInstGrowth.w * 6.28318;
       float rad = aInstGrowth.z;
       float t = uTime * 0.75 + ph;

       vec3 wDir = length(uWindDir) > 0.001 ? normalize(uWindDir) : vec3(0.94, 0.0, 0.34);
       vec3 drift = wDir * (sin(t) * rad * (0.6 + 0.6 * uWindStrength))
                  + vec3(cos(t * 1.3 + ph) * rad * 0.5, sin(t * 1.7 + ph) * rad * 0.35, sin(t * 1.1) * rad * 0.5);

       vec4 worldPos = modelMatrix * (instanceMatrix * vec4(position * g, 1.0));
       worldPos.xyz += drift * g;

       vUv = uv;
       vAlpha = g * (0.45 + 0.55 * sin(uTime * 2.4 + ph * 2.0));
       gl_Position = projectionMatrix * viewMatrix * worldPos;
     }
   `,
   fragmentShader: /* glsl */ `
     // (no precision line: three.js sets the same one for both halves; a forced highp here broke linking on the app's mediump setting, fix 2026-11-27)
     uniform vec3 uSunColor;
     varying vec2 vUv;
     varying float vAlpha;

     void main() {
       float d = length(vUv * 2.0 - 1.0);
       float soft = smoothstep(1.0, 0.45, d);
       float a = soft * vAlpha * 0.72;
       if (a < 0.01) discard;
       gl_FragColor = vec4(uSunColor * vec3(1.0, 0.96, 0.78), a);
     }
   `
 });
}

// ============================================================================
// INSTANCE BUCKET HELPER
// ============================================================================

export class MeadowBucket {
 constructor() {
   this.matrices = [];
   this.colA = [];
   this.colB = [];
   this.colC = [];
   this.growth = [];
   this.count = 0;
 }

 add(mat, cA, cB, cC, startW, endW, swayOrOp, phase) {
   const e = mat.elements;
   for (let i = 0; i < 16; i++) this.matrices.push(e[i]);
   if (cA) this.colA.push(cA.r, cA.g, cA.b);
   if (cB) this.colB.push(cB.r, cB.g, cB.b);
   if (cC) this.colC.push(cC.r, cC.g, cC.b);
   this.growth.push(startW, endW, swayOrOp, phase);
   this.count++;
 }

 build(baseGeo, material, withColors = true) {
   if (this.count === 0) return null;
   const geo = baseGeo.clone();
   if (withColors) {
     geo.setAttribute('aInstColorA', new THREE.InstancedBufferAttribute(new Float32Array(this.colA), 3));
     geo.setAttribute('aInstColorB', new THREE.InstancedBufferAttribute(new Float32Array(this.colB), 3));
     geo.setAttribute('aInstColorC', new THREE.InstancedBufferAttribute(new Float32Array(this.colC), 3));
   }
   geo.setAttribute('aInstGrowth', new THREE.InstancedBufferAttribute(new Float32Array(this.growth), 4));

   const mesh = new THREE.InstancedMesh(geo, material, this.count);
   mesh.instanceMatrix.array.set(this.matrices);
   mesh.instanceMatrix.needsUpdate = true;
   mesh.frustumCulled = false;
   return mesh;
 }
}

// ============================================================================
// PUBLIC API — paintMeadowField(system, points, options)
// ============================================================================

const _m = new THREE.Matrix4();
const _p = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _qTilt = new THREE.Quaternion();
const _s = new THREE.Vector3();
const _e = new THREE.Euler();
const _cA = new THREE.Color();
const _cB = new THREE.Color();
const _cC = new THREE.Color();

export function jitter(target, baseColor, rng, hAmt = 0.025, sAmt = 0.06, lAmt = 0.06) {
 target.copy(baseColor);
 target.offsetHSL((rng() - 0.5) * hAmt, (rng() - 0.5) * sAmt, (rng() - 0.5) * lAmt);
 return target;
}

function resolvePalette(paletteOpt) {
 if (typeof paletteOpt === 'string') {
   if (MEADOW_PALETTES[paletteOpt]) return MEADOW_PALETTES[paletteOpt];
   const lower = paletteOpt.toLowerCase();
   for (const key of MEADOW_PALETTE_NAMES) {
     if (MEADOW_PALETTES[key].name.toLowerCase() === lower) return MEADOW_PALETTES[key];
   }
 }
 if (typeof paletteOpt === 'number') {
   return MEADOW_PALETTES[MEADOW_PALETTE_NAMES[Math.abs(Math.floor(paletteOpt)) % MEADOW_PALETTE_NAMES.length]];
 }
 return MEADOW_PALETTES.alpineSummer;
}

// Owner 2026-11-27: 'it feels empty, add a texture patch of grass and terrain, uneven, just as fill'.
// A low, bumpy strip of ground under the meadow: mottled moss, grass and earth colours (no texture files), a gentle
// mound in the middle, a wavy edge that fades out into the scene. One mesh, about 20 x (length / 3 cm) squares.
const _tmpTone = new THREE.Color();
// Owner 2026-11-27 ('needs texture grass ground'): a grass texture drawn in code (no image files), tiled over the
// ground patch. Light, nearly white blades on a light ground so the ground's own grass colours still show through.
// Realistic: many fine blades in a few tints. Toon: fewer, wider blades in two flat tones.
const _grassTex = {};
export function getGrassTexture(toon) {
  const key = toon ? 'toon' : 'real';
  if (_grassTex[key]) return _grassTex[key];
  if (typeof document === 'undefined') return null;
  const N = 256;
  const cv = document.createElement('canvas'); cv.width = N; cv.height = N;
  const g = cv.getContext('2d');
  g.fillStyle = toon ? '#cfdcb8' : '#bccaa6';
  g.fillRect(0, 0, N, N);
  let seed = toon ? 917 : 331;
  const r = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  // clear light and dark blades (the first, paler version did not show from above)
  const tints = toon ? ['#a9c088', '#f6faec'] : ['#8ba072', '#a3b789', '#f4f8ea', '#7d9365', '#dfe9cb', '#ffffff'];
  const count = toon ? 300 : 1100;
  for (let i = 0; i < count; i++) {
    const x = r() * N, y = r() * N;
    const len = toon ? 18 + r() * 24 : 11 + r() * 20;
    const ang = -Math.PI / 2 + (r() - 0.5) * 1.3;
    const bend = (r() - 0.5) * len * 0.6;
    g.strokeStyle = tints[Math.floor(r() * tints.length)];
    g.lineWidth = toon ? 3.6 + r() * 2.4 : 1.2 + r() * 1.4;
    g.lineCap = 'round';
    // draw wrapped so the tile repeats without seams
    for (const ox of [-N, 0, N]) for (const oy of [-N, 0, N]) {
      const x0 = x + ox, y0 = y + oy;
      if (x0 < -30 || x0 > N + 30 || y0 < -30 || y0 > N + 30) continue;
      g.beginPath(); g.moveTo(x0, y0);
      g.quadraticCurveTo(x0 + Math.cos(ang) * len * 0.5 + bend, y0 + Math.sin(ang) * len * 0.5, x0 + Math.cos(ang) * len, y0 + Math.sin(ang) * len);
      g.stroke();
    }
  }
  const t = new THREE.CanvasTexture(cv);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  _grassTex[key] = t;
  return t;
}

export function buildGroundPatch(curve, halfW, scaleMul, seedNum, pal, toon = false) {
  const root = pal.grassRoot ?? pal.grassMid.clone().multiplyScalar(0.6);
  const tip = pal.grassTip ?? pal.grassMid.clone().multiplyScalar(1.3);
  // Owner 2026-11-27 ('as light as possible'): the texture carries the detail now, so the grid is coarse again
  // (about 4.5 cm squares, 16 across; it was 1.8 cm and 36 across = about 6 times the triangles).
  // The patch runs a little past both ends of the stroke and closes in a round cap (the blunt end showed stripes).
  const cap = halfW * 0.9;
  const total = curve.isPoint ? cap * 2 : curve.totalLength + cap * 1.2;
  // 2026-11-27 (owner: all meadows as light as possible): 7 cm squares and 10 across (was 4.5 cm and 16).
  const along = Math.max(8, Math.min(80, Math.ceil(total / (0.07 * scaleMul))));
  const across = 10;
  const first = curve.sampleAt(0), last = curve.sampleAt(1);
  const pos = [];
  const col = [];
  const uvs = [];
  const idx = [];
  const c = new THREE.Color();
  const tile = 0.3 * scaleMul; // one texture tile is about 30 cm of ground
  const f = 6.0 / Math.max(0.2, scaleMul);
  for (let i = 0; i <= along; i++) {
    const u = i / along;
    // distance along the patch, from 0.6 cap before the stroke start to 0.6 cap after its end
    const dist = u * total - (curve.isPoint ? cap : cap * 0.6);
    const len = curve.isPoint ? 0 : curve.totalLength;
    // Point on the stroke at a distance (also before the start and after the end, straight on).
    const at = (d) => {
      const b = d < 0 ? first : d > len ? last : curve.sampleAt(d / Math.max(1e-6, len));
      return { b, position: b.position.clone().addScaledVector(b.tangent, d < 0 ? d : d > len ? d - len : 0) };
    };
    const here = at(dist);
    // The sideways direction comes from the stroke's direction averaged over about one patch width: with the exact
    // local direction the wide strip folded over itself on the inside of every bend (dark notches at the edge).
    const span = Math.max(halfW, 0.05 * scaleMul);
    const dir = at(dist + span).position.sub(at(dist - span).position);
    const bit = dir.lengthSq() > 1e-10 ? new THREE.Vector3().crossVectors(here.b.normal, dir.normalize()) : here.b.bitangent.clone();
    if (bit.lengthSq() < 1e-8) bit.copy(here.b.bitangent); else bit.normalize();
    const smp = { position: here.position, normal: here.b.normal, bitangent: bit };
    const e = Math.min(1, Math.min(u, 1 - u) * total / cap);
    const ends = Math.sqrt(Math.max(0, 1 - (1 - e) * (1 - e))); // round cap: 0 at the tip, full width one cap in
    for (let j = 0; j <= across; j++) {
      const t = (j / across) * 2 - 1; // -1..1 across the strip
      // wavy, uneven edge
      const edgeN = fbm2D(u * 9 + (t < 0 ? 0 : 50), seedNum * 0.001 + (t < 0 ? 3 : 11), seedNum + 71);
      const w = halfW * 1.18 * ends * (0.78 + 0.44 * edgeN);
      const q = smp.position.clone().addScaledVector(smp.bitangent, t * w);
      const lumps = fbm2D(q.x * f, q.z * f, seedNum + 53);
      const fine = noise2D(q.x * f * 3.1, q.z * f * 3.1, seedNum + 59);
      const mound = (1 - t * t);
      const bump = toon ? 0.4 : 1; // toon ground: smoother, softer hills
      const h = (mound * 0.012 + ((lumps - 0.5) * 0.014 * mound + (fine - 0.5) * 0.004) * bump) * scaleMul - 0.002 * scaleMul;
      q.addScaledVector(smp.normal, h);
      pos.push(q.x, q.y, q.z);
      uvs.push(q.x / tile, q.z / tile);
      // mottled colour: moss and grass, patches of earth, dry grass towards the edge, darker under the plants
      const patch = fbm2D(q.x * f * 0.8 + 13, q.z * f * 0.8 - 7, seedNum + 61);
      let alpha;
      if (toon) {
        // Stylized toon ground (owner 2026-11-27): three flat, clean tones in soft blobs (sunny grass, grass, a warm
        // sandy patch), brighter towards the middle, and a crisper edge like a painted patch.
        const band = lumps + (fine - 0.5) * 0.12;
        // soft but clear edges between the tones (hard cuts showed the grid as steps). Owner 2026-11-27 ('grass too
        // patchy, make it all grass colours'): no sandy patches, and the two greens closer together.
        c.copy(pal.grassMid).lerp(root, 0.12).lerp(_tmpTone.copy(pal.grassMid).lerp(tip, 0.3), THREE.MathUtils.smoothstep(band, 0.45, 0.65));
        alpha = Math.min(1, (1 - Math.abs(t)) * 7.0) * Math.min(1, ends * 4.0);
      } else {
        // all grass colours, no earth patches (owner 2026-11-27); a little lighter grass where the ground swells
        c.copy(root).lerp(pal.grassMid, 0.55 + 0.25 * fine + 0.15 * patch);
        c.multiplyScalar(0.62 + 0.38 * Math.abs(t) + 0.12 * fine);
        alpha = Math.min(1, (1 - Math.abs(t)) * 3.2) * Math.min(1, ends * 2.5);
      }
      c.multiplyScalar(1.12); // the texture is a little darker than white
      col.push(c.r, c.g, c.b, alpha);
    }
  }
  const row = across + 1;
  for (let i = 0; i < along; i++) for (let j = 0; j < across; j++) {
    const a = i * row + j, b = a + 1, d = a + row, e = d + 1;
    idx.push(a, d, b, b, d, e);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 4));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  // depthWrite off: with it on, the see-through faded edge hid the ground behind it and left notches (2026-11-27).
  // Plants are solid and drawn first, so the ground still goes behind them correctly.
  const matOpts = { vertexColors: true, transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false, map: getGrassTexture(toon) };
  const mat = toon ? new THREE.MeshToonMaterial(matOpts) : new THREE.MeshLambertMaterial(matOpts);
  const mesh = new THREE.Mesh(g, mat);
  mesh.name = 'meadow_ground';
  mesh.frustumCulled = false;
  return mesh;
}

export function paintMeadowField(system, points, options = {}) {
 const seedNum = typeof options.seed === 'number' ? Math.floor(options.seed) : 4242;
 const rng = createRng(seedNum);
 // Owner 2026-11-30 ('from the meadows can you also extract the flowers'): options.onlyFlower = just that one flower of
 // this meadow, in a narrower row, with no ground, grass, shadow or pollen.
 const only = options.onlyFlower;
 // Owner 2026-11-27: 'a more unique field each time'. Each stroke gets its own character from its seed (own random
 // stream, so the plant layout itself is unchanged): a colour set, a small colour shift, which flowers lead, and how
 // tall and how full it is. A palette passed in still wins.
 const cr = createRng(seedNum + 9173);
 const palRaw = resolvePalette(options.palette ?? MEADOW_PALETTE_NAMES[Math.floor(cr() * MEADOW_PALETTE_NAMES.length)]);
 const pal = {};
 const flowerHue = (cr() - 0.5) * 0.07;
 const grassHue = (cr() - 0.5) * 0.03;
 for (const [k, v] of Object.entries(palRaw)) {
   pal[k] = typeof v === 'string' && v.startsWith('#') ? new THREE.Color(v) : v;
   if (pal[k] instanceof THREE.Color) pal[k].offsetHSL(k.startsWith('grass') || k === 'oatHead' ? grassHue : flowerHue, 0, 0);
 }
 const speciesBias = { daisy: (cr() - 0.5) * 0.5, spire: (cr() - 0.5) * 0.5, poppy: (cr() - 0.5) * 0.5, umbel: (cr() - 0.5) * 0.5 };
 // Owner 2026-11-27: 'literally a mix of 5 to 10 flowers'. Each stroke picks 5-10 kinds in all: 2-4 of the meadow's
 // own (daisy, spire, poppy, yarrow) and the rest from the app's brush flowers (guestPlan below).
 const shuffle = (arr) => { for (let i = arr.length - 1; i > 0; i--) { const j = Math.floor(cr() * (i + 1)); [arr[i], arr[j]] = [arr[j], arr[i]]; } return arr; };
 const totalKinds = 5 + Math.floor(cr() * 6);
 const ownKinds = shuffle(Object.keys(speciesBias)).slice(0, 2 + Math.floor(cr() * 3));
 for (const k of Object.keys(speciesBias)) if (!ownKinds.includes(k)) speciesBias[k] = -5;
 if (leftOutFlowers.has('umbel')) { speciesBias.umbel = -50; speciesBias.spire = -50; } else
 speciesBias.spire = -5; // lupine bead spires left out (owner 2026-11-28: the blocky spires; the other flowers stay)
 const heightMul = 0.85 + cr() * 0.35;
 const flowerMul = 0.7 + cr() * 0.7;
 const ownFlowerShare = options.guestFlowers === false ? 1 : 0.7;
 const oatMul = 0.5 + cr() * 1.0;
 // Guest flowers from the app's flower brushes (see below). options.guestFlowers === false turns them off.
 const GUEST_KINDS = ['wildflower', 'daisy', 'bellflower', 'cluster', 'tulip', 'poppy', 'orchid'];
 const guestCount = Math.min(GUEST_KINDS.length, Math.max(3, totalKinds - ownKinds.length));
 // Owner 2026-11-27: 'grass only brush too': options.grassOnly = ground, grass and wild oats, no flowers or pollen.
 // Owner 2026-11-27: 'a brush for non 3d grass, just the texture to fill': options.groundOnly = only the grass ground.
 const groundOnly = options.groundOnly === true;
 const grassOnly = options.grassOnly === true || groundOnly;
 const guestPlan = options.guestFlowers === false || grassOnly || only ? null : {
   kinds: shuffle([...GUEST_KINDS]).filter((k) => !leftOutFlowers.has(k)).slice(0, guestCount),
   size: 0.5 + cr() * 0.2, // the app's flowers are about twice the meadow's size at 1.0
   density: 0.5 + cr() * 0.25 // shared by all guest kinds
 };

 // Normalize size: supports both multiplier (default 1.0 from botanicalStrokes.ts) and raw world size (0.05)
 const rawSize = typeof options.size === 'number' && options.size > 0 ? options.size : 1.0;
 const scaleMul = rawSize < 0.25 ? rawSize / 0.05 : rawSize;
 const canopyH = 0.44 * scaleMul * heightMul;        // base grass height (~44 cm at size 1.0)
 const ribbonHalfW = 0.48 * scaleMul * (only ? 0.4 : 1);    // lush ~96 cm wide meadow swath
 const quality = system?.qualityScale ?? 1.0;
 const density = THREE.MathUtils.clamp((options.density ?? 1.0) * quality, 0.35, 2.2);

 const curve = sampleStrokeCurve(points);
 const geos = getMeadowGeometries();

 const fallbackUniforms = {
   uTime: { value: 0 },
   uWindDir: { value: new THREE.Vector3(0.94, 0, 0.34).normalize() },
   uWindStrength: { value: 0.45 },
   uSunDirection: { value: new THREE.Vector3(0.55, 0.85, 0.45).normalize() },
   uSunColor: { value: new THREE.Color('#fff8eb') },
   uSkyColor: { value: new THREE.Color('#f0f6f2') },
   uGroundColor: { value: new THREE.Color('#80947b') },
   uLitTint: { value: new THREE.Color(1, 1, 1) }
 };
 const sharedUniforms = system?.sharedUniforms || fallbackUniforms;
 const uGrowth = { value: THREE.MathUtils.clamp(options.initialGrowth ?? 0.0, 0, 1) };

 const plantMat = createMeadowMaterial(sharedUniforms, uGrowth);
 const toon = options.look === 'toon';
 plantMat.uniforms.uToon.value = toon ? 1 : 0;
 const shadowMat = createMeadowShadowMaterial(sharedUniforms, uGrowth);
 const pollenMat = createPollenMaterial(sharedUniforms, uGrowth);

 const buckets = {
   grass: new MeadowBucket(),
   seedGrass: new MeadowBucket(),
   daisy: new MeadowBucket(),
   spire: new MeadowBucket(),
   poppy: new MeadowBucket(),
   umbel: new MeadowBucket(),
   shadow: new MeadowBucket(),
   pollen: new MeadowBucket()
 };

 // Sample count scales cleanly with stroke length (or creates a lush round meadow patch for a single tap)
 const effectiveLen = curve.isPoint ? ribbonHalfW * 1.4 : curve.totalLength;
 const steps = Math.max(4, Math.min(95, Math.ceil((effectiveLen / (0.12 * scaleMul)) * Math.sqrt(density))));

 const id = options.id !== undefined ? options.id : THREE.MathUtils.generateUUID();
 const growthSpeed = THREE.MathUtils.clamp(options.growthSpeed ?? 1.0, 0.2, 2.5);

 // Owner 2026-11-27: mix the app's own brush flowers into the meadow (5-10 kinds in all, see guestPlan). They are
 // painted FIRST with the engine's paintFlowers, so the meadow's grass and flowers can keep clear of their heads
 // (owner: 'how to avoid clipping'). They are moved into this meadow's group further down, so they grow, sway and
 // are removed together with it, sharing its growth value.
 const guests = [];
 const guestHeads = [];
 // One paintFlowers call for all the kinds (owner 2026-11-27, 'as light as possible': it was one call per kind,
 // each with its own 6 or so draw calls; now the kinds share the same batches).
 if (guestPlan && typeof system?.paintFlowers === 'function') for (let gk = 0; gk < 1; gk++) {
   const guest = system.paintFlowers(points, {
     id: `${id}_guest_${gk}`,
     seed: seedNum + 31 + gk * 977,
     size: scaleMul * guestPlan.size * (0.9 + cr() * 0.2),
     density: guestPlan.density,
     field: true,
     crownSpacing: 1.5,
     flowerType: 'mixed',
     flowerTypes: guestPlan.kinds,
     initialGrowth: uGrowth.value,
     growthSpeed
   });
   if (!guest?.group) continue;
   guests.push(guest);
   for (const b of guest.blossomSpheres || []) guestHeads.push(b);
 }
 /** Height a meadow plant at p may reach without poking into a brush flower's head (Infinity = no head above). */
 // spread: how far the plant's blades reach out sideways from its root (owner 2026-11-27: long blades cut through
 // a daisy that was beside the root, not above it).
 const roomUnderHeads = (p, spread = 0) => {
   let room = Infinity;
   for (const b of guestHeads) {
     const dx = p.x - b.center.x, dz = p.z - b.center.z;
     const reach = b.radius * 1.35 + 0.03 * scaleMul + spread;
     if (dx * dx + dz * dz < reach * reach) room = Math.min(room, b.center.y - b.radius * 1.25 - p.y);
   }
   return room;
 };

 const placeOnSurface = (basePos, normal, scaleXZ, scaleY, leanMax) => {
   _q.setFromUnitVectors(_vUp, normal);
   _e.set((rng() - 0.5) * leanMax, rng() * Math.PI * 2, (rng() - 0.5) * leanMax, 'YXZ');
   _q.multiply(_qTilt.setFromEuler(_e));
   _s.set(scaleXZ, scaleY, scaleXZ);
   _m.compose(basePos, _q, _s);
 };

 const placedFlowers = [];
 const canPlaceFlower = (pos, minDist) => {
   const minSq = minDist * minDist;
   for (let i = placedFlowers.length - 1; i >= Math.max(0, placedFlowers.length - 48); i--) {
     if (pos.distanceToSquared(placedFlowers[i]) < minSq) return false;
   }
   placedFlowers.push(pos.clone());
   return true;
 };

 const freq = 1.65 / Math.max(0.2, scaleMul);

 for (let i = 0; i < steps; i++) {
   const u = steps === 1 ? 0.5 : i / (steps - 1);
   const sample = curve.sampleAt(curve.isPoint ? 0.5 : u);
   // Natural tapered oval silhouette at both ends of the stroke
   const endTaper = curve.isPoint ? 1.0 : 0.45 + 0.55 * Math.sin(u * Math.PI);
   const curHalfW = ribbonHalfW * endTaper;
   const baseStartW = u * 0.52;

   // 1. Soft ground contact shadow anchoring each meadow section (the ground patch replaces it when on)
   if (options.ground === false && !only) {
     const shPos = sample.position.clone().addScaledVector(sample.normal, 0.0015);
     _q.setFromUnitVectors(_vUp, sample.normal);
     _e.set(0, rng() * Math.PI * 2, 0);
     _q.multiply(_qTilt.setFromEuler(_e));
     const shR = curHalfW * (0.92 + rng() * 0.25);
     _s.set(shR, 1, shR * 0.85);
     _m.compose(shPos, _q, _s);
     buckets.shadow.add(_m, null, null, null, baseStartW, Math.min(1, baseStartW + 0.25), 0.32, rng());
   }

   if (groundOnly) continue;

   // 2. Dense layered meadow grass clumps (core lush & tall -> feathered delicate margins)
   const grassCount = only ? 0 : Math.max(2, Math.round((4.0 + rng() * 2.0) * density * endTaper * (grassOnly ? 1.5 : 1)));
   for (let g = 0; g < grassCount; g++) {
     // Triangular distribution concentrates grass naturally in the core while feathering edges
     const latFrac = curve.isPoint
       ? (rng() - 0.5) * 1.6
       : ((rng() + rng()) - 1.0) * 1.05;
     const fwdOff = (rng() - 0.5) * (curve.isPoint ? curHalfW * 1.4 : 0.18 * scaleMul);
     const latOff = latFrac * curHalfW;
     const edgeFalloff = 1.0 - Math.min(1.0, Math.abs(latFrac)) * 0.58;

     _p.copy(sample.position)
       .addScaledVector(sample.bitangent, latOff)
       .addScaledVector(sample.tangent, fwdOff);

     // Macro field noise modulates grass height and warmth (sunlit meadow swells)
     const swell = fbm2D(_p.x * freq, _p.z * freq, seedNum + 11);
     let h = canopyH * (0.62 + 0.58 * swell) * edgeFalloff * (0.85 + rng() * 0.30);
     const room = roomUnderHeads(_p, h * 0.6);
     if (room < h) { if (room < canopyH * 0.3) continue; h = room; }
     const w = h * (0.82 + rng() * 0.36);

     placeOnSurface(_p, sample.normal, w, h, 0.18);
     jitter(_cA, pal.grassMid, rng, 0.03, 0.08, 0.08);
     // Warm sunlit shift on higher swells
     if (swell > 0.58) _cA.lerp(pal.grassTip, (swell - 0.58) * 0.45);
     const st = Math.min(0.85, baseStartW + rng() * 0.08);
     buckets.grass.add(_m, _cA, pal.grassTip, pal.oatHead, st, Math.min(1, st + 0.28), 0.95, rng());
   }

   // 2b. Ground carpet (owner 2026-11-27, seen from above: bare ground between the clumps): short clumps spread
   // evenly over the whole ground patch, out to its edge.
   // fewer than at first: the textured ground fills between them now (owner 2026-11-27, 'as light as possible')
   const carpetCount = only ? 0 : Math.max(1, Math.round((2.0 + rng() * 1.4) * density * endTaper * (grassOnly ? 1.5 : 1)));
   for (let g = 0; g < carpetCount; g++) {
     const latFrac = curve.isPoint ? (rng() - 0.5) * 2.2 : (rng() * 2 - 1) * 1.12;
     _p.copy(sample.position)
       .addScaledVector(sample.bitangent, latFrac * curHalfW)
       .addScaledVector(sample.tangent, (rng() - 0.5) * (curve.isPoint ? curHalfW * 1.6 : 0.2 * scaleMul));
     let h = canopyH * (0.32 + rng() * 0.3) * (1 - Math.min(1, Math.abs(latFrac)) * 0.35);
     const room = roomUnderHeads(_p, h * 0.75);
     if (room < h) { if (room < canopyH * 0.2) continue; h = room; }
     placeOnSurface(_p, sample.normal, h * (1.1 + rng() * 0.4), h, 0.2);
     jitter(_cA, pal.grassMid, rng, 0.03, 0.08, 0.08);
     const st = Math.min(0.85, baseStartW + rng() * 0.1);
     buckets.grass.add(_m, _cA, pal.grassTip, pal.oatHead, st, Math.min(1, st + 0.28), 0.8, rng());
   }

   // 3. Tall feathery wild oat / foxtail seed grasses rising above the turf
   const oatCount = only ? 0 : Math.round((0.85 + rng() * 0.95) * density * endTaper * oatMul);
   for (let o = 0; o < oatCount; o++) {
     const latFrac = ((rng() + rng()) - 1.0) * 0.85;
     _p.copy(sample.position)
       .addScaledVector(sample.bitangent, latFrac * curHalfW)
       .addScaledVector(sample.tangent, (rng() - 0.5) * 0.16 * scaleMul);

     const h = canopyH * (1.18 + rng() * 0.42) * (1.0 - Math.abs(latFrac) * 0.32);
     if (roomUnderHeads(_p, h * 0.35) < h) continue;
     placeOnSurface(_p, sample.normal, h * 0.92, h, 0.14);
     jitter(_cA, pal.grassMid, rng, 0.02, 0.06, 0.06);
     jitter(_cB, pal.grassTip, rng, 0.02, 0.05, 0.05);
     jitter(_cC, pal.oatHead, rng, 0.02, 0.06, 0.06);
     const st = Math.min(0.84, baseStartW + 0.06 + rng() * 0.08);
     buckets.seedGrass.add(_m, _cA, _cB, _cC, st, Math.min(1, st + 0.30), 1.25, rng());
   }

   // 4. Ecological Wildflower Colonies (driven by separate low-frequency spatial drift fields)
   const flowerTrials = grassOnly ? 0 : Math.max(1, Math.round((2.1 + rng() * 1.4) * density * endTaper * flowerMul * ownFlowerShare));
   for (let f = 0; f < flowerTrials; f++) {
     const latFrac = ((rng() + rng()) - 1.0) * 0.92;
     _p.copy(sample.position)
       .addScaledVector(sample.bitangent, latFrac * curHalfW)
       .addScaledVector(sample.tangent, (rng() - 0.5) * 0.18 * scaleMul);

     const edgeScale = 1.0 - Math.abs(latFrac) * 0.35;
     const nDaisy = fbm2D(_p.x * freq * 1.15, _p.z * freq * 1.15, seedNum + 101);
     const nSpire = fbm2D(_p.x * freq * 1.05, _p.z * freq * 1.05, seedNum + 211);
     const nPoppy = fbm2D(_p.x * freq * 1.35, _p.z * freq * 1.35, seedNum + 307);
     const nUmbel = fbm2D(_p.x * freq * 1.10, _p.z * freq * 1.10, seedNum + 409);

     // Select species by strongest local ecological colony score (with gentle overlap)
     const scores = [
       { type: 'daisy', val: nDaisy + 0.06 + speciesBias.daisy },
       { type: 'spire', val: nSpire + speciesBias.spire },
       { type: 'poppy', val: nPoppy - 0.04 + speciesBias.poppy },
       { type: 'umbel', val: nUmbel - 0.01 + speciesBias.umbel }
     ];
     scores.sort((a, b) => b.val - a.val);
     const chosen = only || scores[0].type;

     const minGap = (chosen === 'poppy' ? 0.13 : chosen === 'spire' ? 0.11 : 0.095) * scaleMul;
     if (roomUnderHeads(_p) < canopyH * 1.7) continue;
     // and keep beside them clear too, so a meadow flower never sits inside a brush flower (owner 2026-11-27)
     if (guestHeads.some((b) => { const dx = _p.x - b.center.x, dz = _p.z - b.center.z, r = b.radius + 0.08 * scaleMul; return dx * dx + dz * dz < r * r; })) continue;
     if (!canPlaceFlower(_p, minGap)) continue;

     const st = Math.min(0.76, baseStartW + 0.12 + rng() * 0.12);
     const end = Math.min(1.0, st + 0.32);
     jitter(_cA, pal.grassMid, rng, 0.02, 0.05, 0.05);

     if (chosen === 'daisy') {
       const h = canopyH * (0.86 + rng() * 0.32) * edgeScale;
       placeOnSurface(_p, sample.normal, h * (0.95 + rng() * 0.18), h, 0.16);
       jitter(_cB, pal.daisyPetal, rng, 0.015, 0.04, 0.04);
       jitter(_cC, pal.daisyCenter, rng, 0.02, 0.06, 0.05);
       buckets.daisy.add(_m, _cA, _cB, _cC, st, end, 1.05, rng());
     } else if (chosen === 'spire') {
       const h = canopyH * (1.22 + rng() * 0.38) * edgeScale;
       placeOnSurface(_p, sample.normal, h * (0.88 + rng() * 0.18), h, 0.10);
       jitter(_cB, pal.spireBase, rng, 0.025, 0.06, 0.06);
       jitter(_cC, pal.spireTip, rng, 0.025, 0.05, 0.05);
       buckets.spire.add(_m, _cA, _cB, _cC, st, end, 1.15, rng());
     } else if (chosen === 'poppy') {
       const h = canopyH * (1.02 + rng() * 0.34) * edgeScale;
       placeOnSurface(_p, sample.normal, h * (0.95 + rng() * 0.16), h, 0.14);
       jitter(_cB, pal.poppyBase, rng, 0.02, 0.05, 0.05);
       jitter(_cC, pal.poppyTip, rng, 0.02, 0.05, 0.05);
       buckets.poppy.add(_m, _cA, _cB, _cC, st, end, 1.18, rng());
     } else {
       const h = canopyH * (1.08 + rng() * 0.36) * edgeScale;
       placeOnSurface(_p, sample.normal, h * (0.95 + rng() * 0.20), h, 0.12);
       jitter(_cB, pal.umbelBase, rng, 0.015, 0.04, 0.04);
       jitter(_cC, pal.umbelTip, rng, 0.01, 0.03, 0.03);
       buckets.umbel.add(_m, _cA, _cB, _cC, st, end, 1.12, rng());
     }
   }

   // 5. Drifting sunlit pollen motes hovering above the blooms
   if (!only && !grassOnly && i % 2 === 0 && rng() < 0.85) {
     const mPos = sample.position.clone()
       .addScaledVector(sample.bitangent, (rng() - 0.5) * curHalfW * 1.4)
       .addScaledVector(sample.normal, canopyH * (0.85 + rng() * 0.95));
     _q.identity();
     _s.setScalar(scaleMul * (0.65 + rng() * 0.75));
     _m.compose(mPos, _q, _s);
     buckets.pollen.add(_m, null, null, null, Math.min(0.80, baseStartW + 0.20), 1.0, 0.14 * scaleMul, rng());
   }
 }

 const group = new THREE.Group();
 const meshes = [];
 const addMesh = (mesh, order = 0) => {
   if (!mesh) return;
   mesh.renderOrder = order;
   group.add(mesh);
   meshes.push(mesh);
 };

 addMesh(buckets.shadow.build(geos.shadow, shadowMat, false), -1);
 const ground = options.ground === false || only ? null : buildGroundPatch(curve, ribbonHalfW, scaleMul, seedNum, pal, toon);
 if (ground) { ground.renderOrder = -2; group.add(ground); meshes.push(ground); }
 const groundFade = (g) => { if (!ground) return; ground.material.opacity = Math.min(1, g * 2.5); };
 groundFade(uGrowth.value);
 addMesh(buckets.grass.build(geos.grass, plantMat, true), 0);
 addMesh(buckets.seedGrass.build(geos.seedGrass, plantMat, true), 0);
 addMesh(buckets.daisy.build(geos.daisy, plantMat, true), 0);
 addMesh(buckets.spire.build(geos.spire, plantMat, true), 0);
 addMesh(buckets.poppy.build(geos.poppy, plantMat, true), 0);
 addMesh(buckets.umbel.build(geos.umbel, plantMat, true), 0);
 addMesh(buckets.pollen.build(geos.pollen, pollenMat, false), 2);

 const materials = [plantMat, shadowMat, pollenMat];
 if (ground) materials.push(ground.material);
 for (const guest of guests) {
   system.strokes?.delete?.(guest.id);
   guest.group.parent?.remove(guest.group);
   group.add(guest.group);
   for (const mat of guest.materials || []) {
     if (mat.uniforms?.uGrowth) mat.uniforms.uGrowth = uGrowth;
     if (mat.uniforms?.uToon) mat.uniforms.uToon.value = toon ? 1 : 0;
     materials.push(mat);
   }
   for (const m of guest.meshes || []) meshes.push(m);
   if (Array.isArray(system.placedBlossoms)) for (const b of system.placedBlossoms) if (b.strokeId === guest.id) b.strokeId = id;
 }


 const strokeRecord = {
   id,
   type: 'meadow_field',
   seed: seedNum,
   group,
   materials,
   meshes,
   uGrowth,
   growth: uGrowth.value,
   growthSpeed,
   isGrowing: uGrowth.value < 1.0,
   update(dt) {
     if (this.uGrowth.value < 1.0) {
       this.uGrowth.value = Math.min(1.0, this.uGrowth.value + dt * 0.60 * this.growthSpeed);
       this.growth = this.uGrowth.value;
       groundFade(this.uGrowth.value);
       this.isGrowing = this.uGrowth.value < 1.0;
     }
   },
   setGrowth(val) {
     this.uGrowth.value = THREE.MathUtils.clamp(val, 0.0, 1.0);
     this.growth = this.uGrowth.value;
     this.isGrowing = this.uGrowth.value < 1.0;
     groundFade(this.uGrowth.value);
   },
   resetGrowth() {
     this.setGrowth(0.0);
   },
   dispose() {
     for (const m of meshes) m.geometry?.dispose();
     for (const mat of materials) mat.dispose();
   }
 };

 group.name = `botanical_stroke_${id}`;
 group.userData.strokeId = id;
 group.userData.strokeRecord = strokeRecord;
 group.userData.update = (dt) => strokeRecord.update(dt);
 group.userData.setGrowth = (v) => strokeRecord.setGrowth(v);

 if (system?.rootGroup) system.rootGroup.add(group);
 if (system?.strokes?.set) system.strokes.set(id, strokeRecord);

 return { group, strokeRecord };
}
