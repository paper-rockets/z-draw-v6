// ToonWildflowerField.js
// Cel-shaded procedural wildflower meadow optimized for mobile GPUs (Galaxy Tab S6 Lite).
// 7 instanced draw calls, 2 lightweight shader programs, zero textures, zero fragment noise.
import * as THREE from 'three';
// Owner 2026-11-27: the same ground patch as Meadow ('with the grass patch'), in its toon or realistic look.
import { buildGroundPatch, sampleStrokeCurve } from './MeadowFieldBrush.js';

export const TOON_MEADOW_PALETTES = {
 sunlitSummer: {
   name: 'Sunlit Summer',
   grassRoot: '#3b7330',
   grassMid: '#68ad39',
   grassTip: '#d9e352',
   oatBase: '#9ec44b',
   oatTip: '#ffe680',
   daisyPetal: '#fffdf5',
   daisyCenter: '#ffb81c',
   poppies: [
     { base: '#e63329', tip: '#ff7d4d' },
     { base: '#f04b24', tip: '#ff9e5c' },
     { base: '#d42640', tip: '#ff6b7d' }
   ],
   wildflowers: [
     { base: '#ffc41f', tip: '#fff38a', center: '#d96b12' }, // Golden buttercup
     { base: '#ff9654', tip: '#ffe0bd', center: '#cc5214' }, // Warm apricot cosmos
     { base: '#ff87ab', tip: '#ffe8f0', center: '#ffb829' }, // Wild rose cosmos
     { base: '#5c9bff', tip: '#d4e8ff', center: '#ffd242' }  // Summer cornflower
   ],
   spires: [
     { base: '#8c66e0', tip: '#e3d4ff' }, // Sunlit lavender
     { base: '#d966a3', tip: '#ffd9ed' }, // Meadow clover
     { base: '#5b82e6', tip: '#d1e0ff' }  // Bluebell spire
   ]
 },
 goldenMeadow: {
   name: 'Golden Meadow',
   grassRoot: '#4a732a',
   grassMid: '#82b538',
   grassTip: '#f0e056',
   oatBase: '#b8c445',
   oatTip: '#ffeb8a',
   daisyPetal: '#fff9de',
   daisyCenter: '#f28b16',
   poppies: [
     { base: '#eb441c', tip: '#ff964f' },
     { base: '#f56222', tip: '#ffb866' }
   ],
   wildflowers: [
     { base: '#ffbe1a', tip: '#fff594', center: '#b8540f' },
     { base: '#ff843b', tip: '#ffd6a8', center: '#ba3e12' },
     { base: '#ff9e66', tip: '#ffebd4', center: '#e37717' },
     { base: '#ff7575', tip: '#ffd9d9', center: '#ffc12e' }
   ],
   spires: [
     { base: '#a668d4', tip: '#f0d4ff' },
     { base: '#e67594', tip: '#ffdbe5' }
   ]
 },
 ghibliHillside: {
   name: 'Ghibli Hillside',
   grassRoot: '#2f6e38',
   grassMid: '#54a644',
   grassTip: '#c4e058',
   oatBase: '#8ebf52',
   oatTip: '#fae68c',
   daisyPetal: '#ffffff',
   daisyCenter: '#ffbe26',
   poppies: [
     { base: '#e02f3b', tip: '#ff7878' },
     { base: '#f05a46', tip: '#ffa885' }
   ],
   wildflowers: [
     { base: '#ff94b8', tip: '#ffebf2', center: '#ffc130' },
     { base: '#6ca8ff', tip: '#deeeff', center: '#ffd747' },
     { base: '#ffd138', tip: '#fff8b0', center: '#d97a16' },
     { base: '#ffab78', tip: '#ffece0', center: '#eb8d1f' }
   ],
   spires: [
     { base: '#7d78e6', tip: '#dedeff' },
     { base: '#e07cb2', tip: '#ffe3f2' }
   ]
 },
 wildPoppyField: {
   name: 'Wild Poppy Field',
   grassRoot: '#3d702c',
   grassMid: '#68a638',
   grassTip: '#d9d950',
   oatBase: '#b0bd48',
   oatTip: '#ffe682',
   daisyPetal: '#fffcf0',
   daisyCenter: '#ffae1a',
   poppies: [
     { base: '#eb2620', tip: '#ff6e42' },
     { base: '#d91e34', tip: '#ff5c69' },
     { base: '#f54c22', tip: '#ff9452' }
   ],
   wildflowers: [
     { base: '#ffc724', tip: '#fff28f', center: '#c95e10' },
     { base: '#fff7d6', tip: '#ffffff', center: '#f2a418' },
     { base: '#5992f5', tip: '#cfe2ff', center: '#ffd042' }
   ],
   spires: [
     { base: '#9e6be0', tip: '#ebd9ff' },
     { base: '#e66c88', tip: '#ffdbe3' }
   ]
 }
};

export const TOON_MEADOW_PALETTE_NAMES = Object.keys(TOON_MEADOW_PALETTES);

// ============================================================================
// DETERMINISTIC RNG & CURVE SAMPLING
// ============================================================================

function createRng(seedInput) {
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

function sampleCurve(points) {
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
// LOW-POLY STYLIZED TOON GEOMETRY BUILDER
// Vertex attribute aVertMeta = (flex, shadeBias, partId, subGrad)
// partId: 0=grass/stem, 1=daisy/wildflower/spire petal, 2=poppy silk petal, 3=center, 4=golden plume
// ============================================================================

const _vTmp = new THREE.Vector3();
const _vUp = new THREE.Vector3(0, 1, 0);
const TOON_PETAL_V = [0.0, 0.30, 0.62, 0.84, 0.96, 1.0];
// Lighter rows for small petals (owner 2026-11-27: as light as possible)
const TOON_PETAL_V_LIGHT = [0.0, 0.30, 0.68, 0.90, 1.0];

class ToonMeshBuilder {
 constructor() {
   this.pos = [];
   this.uv = [];
   this.meta = [];
   this.idx = [];
 }

 push(x, y, z, u, v, flex, shadeBias, partId, subGrad) {
   this.pos.push(x, y, z);
   this.uv.push(u, v);
   this.meta.push(flex, shadeBias, partId, subGrad);
 }

 /** Clean 4-sided tapered curved stem starting at y = 0 */
 addStem(pts, r0, r1, tubSegs, flex0, flex1) {
   const radSegs = 3; // 3-sided (was 4): the stems are thin
   const curve = new THREE.CatmullRomCurve3(pts, false, 'centripetal', 0.5);
   const points = [];
   const tangents = [];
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
     const r = THREE.MathUtils.lerp(r0, r1, t);
     const P = points[i];
     const N = normals[i];
     const B = binormals[i];
     const flex = THREE.MathUtils.lerp(flex0, flex1, t);
     const shade = THREE.MathUtils.lerp(0.76, 1.0, t);

     for (let j = 0; j <= radSegs; j++) {
       const a = (j / radSegs) * Math.PI * 2;
       const c = Math.cos(a);
       const s = Math.sin(a);
       this.push(
         P.x + (N.x * c + B.x * s) * r,
         P.y + (N.y * c + B.y * s) * r,
         P.z + (N.z * c + B.z * s) * r,
         j / radSegs, t, flex, shade, 0, t
       );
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

 /** Broad, painterly Ghibli/BotW grass blade (3 curved segments = 5 tris) */
 addToonBlade(origin, quat, length, width, arch, flex0, flex1, light = false) {
   const base = this.pos.length / 3;
   // light: 2 rows + tip = 3 triangles (for the short outer blades); else 3 rows + tip = 5
   const rows = light
     ? [{ t: 0.00, w: 1.00 }, { t: 0.52, w: 0.72 }]
     : [{ t: 0.00, w: 1.00 }, { t: 0.36, w: 0.84 }, { t: 0.72, w: 0.50 }];

   for (let i = 0; i < rows.length; i++) {
     const t = rows[i].t;
     const hw = width * 0.5 * rows[i].w;
     const y = length * (t - 0.12 * t * t * t);
     const z = arch * Math.pow(t, 1.75);
     const flex = THREE.MathUtils.lerp(flex0, flex1, t);
     const shade = THREE.MathUtils.lerp(0.72, 1.0, t);

     _vTmp.set(-hw, y, z).applyQuaternion(quat).add(origin);
     this.push(_vTmp.x, _vTmp.y, _vTmp.z, 0.0, t, flex, shade, 0, t);
     _vTmp.set(hw, y, z).applyQuaternion(quat).add(origin);
     this.push(_vTmp.x, _vTmp.y, _vTmp.z, 1.0, t, flex, shade, 0, t);
   }

   // Soft arching tip
   const tip = this.pos.length / 3;
   _vTmp.set(0, length * 0.88, arch).applyQuaternion(quat).add(origin);
   this.push(_vTmp.x, _vTmp.y, _vTmp.z, 0.5, 1.0, flex1, 1.0, 0, 1.0);

   for (let i = 0; i < rows.length - 1; i++) {
     const r = base + i * 2;
     this.idx.push(r, r + 1, r + 2, r + 1, r + 3, r + 2);
   }
   this.idx.push(tip - 2, tip - 1, tip);
 }

 /** Chunky, readable rounded petal with semicircular tip (extends along +Z) */
 addRoundedPetal(origin, quat, length, width, cup, arch, uSegs, flex, partId, narrowBase = 0.22, vStops = TOON_PETAL_V_LIGHT) {
   const base = this.pos.length / 3;
   const vCount = vStops.length;

   for (let iv = 0; iv < vCount; iv++) {
     const v = vStops[iv];
     const tipT = Math.max(0.0, (v - 0.68) / 0.32);
     const tipRound = Math.sqrt(Math.max(0.0, 1.0 - tipT * tipT));
     const swell = narrowBase + (1.0 - narrowBase) * Math.sin(Math.min(1.0, v / 0.74) * Math.PI * 0.5);
     const hw = width * 0.5 * swell * tipRound;
     const yArch = arch * Math.sin(v * Math.PI * 0.80);
     const shade = THREE.MathUtils.lerp(0.84, 1.0, v);

     for (let iu = 0; iu <= uSegs; iu++) {
       const u = iu / uSegs;
       const uNorm = u * 2.0 - 1.0;
       const x = uNorm * hw;
       const yCup = cup * (uNorm * uNorm) * Math.sin(v * Math.PI);
       const z = length * v;

       _vTmp.set(x, yArch + yCup, z).applyQuaternion(quat).add(origin);
       this.push(_vTmp.x, _vTmp.y, _vTmp.z, u, v, flex, shade, partId, v);
     }
   }

   const stride = uSegs + 1;
   for (let iv = 0; iv < vCount - 1; iv++) {
     for (let iu = 0; iu < uSegs; iu++) {
       const a = base + iv * stride + iu;
       const b = base + (iv + 1) * stride + iu;
       const c = base + (iv + 1) * stride + iu + 1;
       const d = base + iv * stride + iu + 1;
       // the last row is a single point (tip): its second triangle has no area
       if (iv === vCount - 2) this.idx.push(a, b, d);
       else this.idx.push(a, b, d, b, c, d);
     }
   }
 }

 /** Stylized plump puff / flower center / bud / clover floret */
 addPuff(origin, quat, rx, ry, rz, rings, segs, flex, partId, closed = true) {
   const base = this.pos.length / 3;
   const maxPhi = closed ? Math.PI : Math.PI * 0.60;
   for (let ir = 0; ir <= rings; ir++) {
     const v = ir / rings;
     const phi = v * maxPhi;
     const sp = Math.sin(phi);
     const cp = Math.cos(phi);
     const y = (cp * 0.5 + 0.5) * ry;
     const shade = THREE.MathUtils.lerp(1.0, 0.78, v);

     for (let is = 0; is <= segs; is++) {
       const u = is / segs;
       const theta = u * Math.PI * 2;
       _vTmp.set(Math.cos(theta) * sp * rx, y, Math.sin(theta) * sp * rz).applyQuaternion(quat).add(origin);
       this.push(_vTmp.x, _vTmp.y, _vTmp.z, u, 1.0 - v, flex, shade, partId, 1.0 - v);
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
       if (!(closed && ir === rings - 1)) this.idx.push(b, c, d);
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
// CACHED STYLIZED SPECIES GEOMETRIES (ULTRA-LEAN FOR S6 LITE)
// ============================================================================

let _toonGeoCache = null;

function getToonGeometries() {
 if (_toonGeoCache) return _toonGeoCache;
 _toonGeoCache = {
   grass: buildToonGrass(),       // 35 tris
   plume: buildToonOatPlume(),    // ~112 tris
   poppy: buildToonPoppy(),       // ~176 tris
   daisy: buildToonDaisy(),       // ~218 tris
   wildflower: buildToonCosmos(), // ~208 tris
   spire: buildToonSpire(),       // ~174 tris
   shadow: buildShadowQuad()      // 2 tris
 };
 return _toonGeoCache;
}

/** 1. Painterly Ghibli-style grass tuft (7 broad curved blades = 35 tris, smooth upward normals) */
function buildToonGrass() {
 const b = new ToonMeshBuilder();
 const q = new THREE.Quaternion();
 const o = new THREE.Vector3();
 const blades = [
   { x: -0.015, z: -0.015, yaw: 0.20, tilt: 0.10, len: 0.96, wid: 0.092, arch: 0.32 },
   { x:  0.020, z:  0.012, yaw: 2.30, tilt: 0.14, len: 0.88, wid: 0.088, arch: 0.34 },
   { x: -0.010, z:  0.020, yaw: 4.35, tilt: 0.12, len: 0.90, wid: 0.086, arch: 0.30 },
   { x:  0.055, z: -0.032, yaw: 1.05, tilt: 0.28, len: 0.72, wid: 0.080, arch: 0.34 },
   { x: -0.055, z:  0.035, yaw: 3.15, tilt: 0.30, len: 0.68, wid: 0.080, arch: 0.34 },
   { x:  0.035, z:  0.055, yaw: 5.20, tilt: 0.27, len: 0.74, wid: 0.078, arch: 0.32 },
   { x: -0.048, z: -0.048, yaw: 1.85, tilt: 0.38, len: 0.54, wid: 0.084, arch: 0.26 }
 ];
 for (const s of blades) {
   o.set(s.x, 0.0, s.z);
   q.setFromEuler(new THREE.Euler(s.tilt, s.yaw, 0, 'YXZ'));
   b.addToonBlade(o, q, s.len, s.wid, s.arch, 0.0, s.len, s.len < 0.8);
 }
 // Strong upward normal blend creates clean, painterly cel-shaded grass meadows without noisy triangles
 return b.finish(0.75);
}

/** 2. Stylized Golden Breeze Plume / Wild Wheat (clean chunky seed puffs catching cel rim light) */
function buildToonOatPlume() {
 const b = new ToonMeshBuilder();
 const stem = b.addStem(
   [
     new THREE.Vector3(0, 0, 0),
     new THREE.Vector3(0.01, 0.38, 0.04),
     new THREE.Vector3(0.02, 0.74, 0.16),
     new THREE.Vector3(0.04, 0.98, 0.36)
   ],
   0.009, 0.004, 4, 0.0, 1.0
 );

 const q = new THREE.Quaternion();
 q.setFromEuler(new THREE.Euler(0.32, 0.8, 0, 'YXZ'));
 b.addToonBlade(new THREE.Vector3(0, 0, 0), q, 0.44, 0.055, 0.22, 0.0, 0.44);

 const pQ = new THREE.Quaternion();
 const lQ = new THREE.Quaternion();
 for (let i = 0; i < 8; i++) {
   const f = i / 7;
   const t = 0.58 + f * 0.40;
   const pos = stem.pointAt(t);
   const dir = stem.tangentAt(t);
   const env = Math.sin(Math.pow(f * 0.85 + 0.12, 0.75) * Math.PI);
   const yaw = i * 2.45;
   pQ.setFromUnitVectors(_vUp, dir);
   lQ.setFromEuler(new THREE.Euler(0.42, yaw, 0, 'YXZ'));
   pQ.multiply(lQ);
   const rx = 0.018 + 0.014 * env;
   const ry = 0.042 + 0.026 * env;
   b.addPuff(pos, pQ, rx, ry, rx, 2, 4, t, 4, true);
 }
 return b.finish(0.40);
}

/** 3. Hero Cel-Toon Field Poppy (4 lush broad rounded petals + dark velvet eye + golden crown + nodding bud) */
function buildToonPoppy() {
 const b = new ToonMeshBuilder();
 const stem = b.addStem(
   [
     new THREE.Vector3(0, 0, 0),
     new THREE.Vector3(-0.015, 0.30, 0.02),
     new THREE.Vector3(0.02, 0.62, 0.05),
     new THREE.Vector3(0.045, 0.88, 0.065)
   ],
   0.012, 0.007, 4, 0.0, 0.90
 );

 const q = new THREE.Quaternion();
 for (let i = 0; i < 2; i++) {
   q.setFromEuler(new THREE.Euler(0.46, i * 3.1 + 0.5, 0, 'YXZ'));
   b.addToonBlade(new THREE.Vector3(0, 0, 0), q, 0.28, 0.068, 0.14, 0.0, 0.26, true);
 }

 const apex = stem.apex;
 const headAxis = stem.apexDir.clone().lerp(_vUp, 0.65).normalize();
 const hQ = new THREE.Quaternion().setFromUnitVectors(_vUp, headAxis);

 // Golden pollen capsule center
 b.addPuff(apex.clone().addScaledVector(headAxis, 0.012), hQ, 0.048, 0.052, 0.048, 2, 6, 0.90, 3, true);

 // 4 broad overlapping rounded saucer petals (partId = 2)
 const pQ = new THREE.Quaternion();
 for (let i = 0; i < 4; i++) {
   const isInner = i % 2 === 1;
   const yaw = (i / 4) * Math.PI * 2 + 0.2;
   const pitch = isInner ? -0.48 : -0.30;
   pQ.copy(hQ).multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(pitch, yaw, 0, 'YXZ')));
   const len = isInner ? 0.21 : 0.23;
   const wid = isInner ? 0.26 : 0.29;
   const lift = isInner ? 0.012 : 0.0;
   b.addRoundedPetal(apex.clone().addScaledVector(headAxis, lift), pQ, len, wid, 0.046, 0.058, 3, 0.90, 2, 0.18, TOON_PETAL_V);
 }

 // Signature nodding poppy bud
 const budBase = stem.pointAt(0.32);
 const budStem = b.addStem(
   [
     budBase,
     budBase.clone().add(new THREE.Vector3(-0.075, 0.20, -0.04)),
     budBase.clone().add(new THREE.Vector3(-0.13, 0.30, -0.06)),
     budBase.clone().add(new THREE.Vector3(-0.155, 0.25, -0.07))
   ],
   0.007, 0.005, 3, 0.30, 0.58
 );
 const budQ = new THREE.Quaternion().setFromUnitVectors(_vUp, budStem.apexDir);
 b.addPuff(budStem.apex, budQ, 0.032, 0.058, 0.032, 2, 5, 0.58, 0, true);

 return b.finish(0.18);
}

/** 4. Chamomile / Oxeye Daisy Pair (2 staggered heights, clean rounded petals, sunny dome center) */
function buildToonDaisy() {
 const b = new ToonMeshBuilder();
 const q = new THREE.Quaternion();
 for (let i = 0; i < 2; i++) {
   q.setFromEuler(new THREE.Euler(0.52, i * 3.0 + 0.4, 0, 'YXZ'));
   b.addToonBlade(new THREE.Vector3(0, 0, 0), q, 0.24, 0.056, 0.12, 0.0, 0.24, true);
 }

 const addHead = (origin, axis, scale, flex, petalCount) => {
   const hQ = new THREE.Quaternion().setFromUnitVectors(_vUp, axis);
   b.addPuff(origin, hQ, 0.064 * scale, 0.048 * scale, 0.064 * scale, 2, 6, flex, 3, false);

   const pQ = new THREE.Quaternion();
   const rad = new THREE.Vector3();
   for (let i = 0; i < petalCount; i++) {
     const yaw = (i / petalCount) * Math.PI * 2 + (i % 2) * 0.02;
     const pitch = (i % 2) === 0 ? 0.02 : 0.12;
     pQ.copy(hQ).multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(pitch, yaw, 0, 'YXZ')));
     rad.set(Math.sin(yaw), 0.004 * (i % 2), Math.cos(yaw)).applyQuaternion(hQ).multiplyScalar(0.044 * scale);
     b.addRoundedPetal(origin.clone().add(rad), pQ, 0.145 * scale, 0.056 * scale, 0.008 * scale, 0.012 * scale, 2, flex, 1, 0.28);
   }
 };

 const s1 = b.addStem(
   [new THREE.Vector3(0, 0, 0), new THREE.Vector3(0.015, 0.28, 0.01), new THREE.Vector3(0.04, 0.58, 0.03), new THREE.Vector3(0.05, 0.80, 0.035)],
   0.010, 0.006, 4, 0.0, 0.82
 );
 addHead(s1.apex, s1.apexDir.clone().lerp(new THREE.Vector3(0.14, 1, 0.08), 0.65).normalize(), 0.94, 0.82, 10);

 const b1 = s1.pointAt(0.36);
 const s2 = b.addStem(
   [b1, b1.clone().add(new THREE.Vector3(-0.075, 0.16, 0.045)), b1.clone().add(new THREE.Vector3(-0.135, 0.30, 0.08))],
   0.007, 0.005, 3, 0.32, 0.66
 );
 addHead(s2.apex, s2.apexDir.clone().lerp(new THREE.Vector3(-0.22, 1, 0.16), 0.60).normalize(), 0.72, 0.66, 8);

 return b.finish(0.24);
}

/** 5. Summer Cosmos / Buttercup / Cornflower Spray (2 open 5-petal stylized rounded blooms) */
function buildToonCosmos() {
 const b = new ToonMeshBuilder();
 const q = new THREE.Quaternion();
 for (let i = 0; i < 2; i++) {
   q.setFromEuler(new THREE.Euler(0.50, i * 2.9 + 1.0, 0, 'YXZ'));
   b.addToonBlade(new THREE.Vector3(0, 0, 0), q, 0.23, 0.058, 0.12, 0.0, 0.22, true);
 }

 const addBloom = (origin, axis, scale, flex) => {
   const hQ = new THREE.Quaternion().setFromUnitVectors(_vUp, axis);
   b.addPuff(origin.clone().addScaledVector(axis, 0.006 * scale), hQ, 0.046 * scale, 0.038 * scale, 0.046 * scale, 2, 6, flex, 3, false);

   const pQ = new THREE.Quaternion();
   const rad = new THREE.Vector3();
   for (let i = 0; i < 5; i++) {
     const yaw = (i / 5) * Math.PI * 2 + 0.18;
     const pitch = -0.24 - (i % 2) * 0.05;
     pQ.copy(hQ).multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(pitch, yaw, 0, 'YXZ')));
     rad.set(Math.sin(yaw), 0.004 * (i % 2), Math.cos(yaw)).applyQuaternion(hQ).multiplyScalar(0.016 * scale);
     b.addRoundedPetal(origin.clone().add(rad), pQ, 0.155 * scale, 0.135 * scale, 0.022 * scale, 0.032 * scale, 2, flex, 1, 0.20);
   }
 };

 const s1 = b.addStem(
   [new THREE.Vector3(0, 0, 0), new THREE.Vector3(0.02, 0.28, 0.01), new THREE.Vector3(0.05, 0.56, 0.03), new THREE.Vector3(0.06, 0.76, 0.04)],
   0.010, 0.006, 4, 0.0, 0.80
 );
 addBloom(s1.apex, s1.apexDir.clone().lerp(_vUp, 0.60).normalize(), 0.96, 0.80);

 const s2 = b.addStem(
   [new THREE.Vector3(0, 0, 0), new THREE.Vector3(-0.04, 0.22, 0.03), new THREE.Vector3(-0.11, 0.45, 0.07), new THREE.Vector3(-0.14, 0.60, 0.09)],
   0.008, 0.005, 4, 0.0, 0.66
 );
 addBloom(s2.apex, s2.apexDir.clone().lerp(_vUp, 0.55).normalize(), 0.76, 0.66);

 return b.finish(0.24);
}

/** 6. Stylized Lavender / Clover Blossom Spire (plump cel-shaded blossom puffs, zero dark spikes) */
function buildToonSpire() {
 const b = new ToonMeshBuilder();
 const q = new THREE.Quaternion();
 for (let i = 0; i < 2; i++) {
   q.setFromEuler(new THREE.Euler(0.48, i * 3.1 + 0.3, 0, 'YXZ'));
   b.addToonBlade(new THREE.Vector3(0, 0, 0), q, 0.25, 0.058, 0.13, 0.0, 0.24, true);
 }

 const stem = b.addStem(
   [new THREE.Vector3(0, 0, 0), new THREE.Vector3(0.01, 0.30, 0.01), new THREE.Vector3(0.025, 0.62, 0.02), new THREE.Vector3(0.035, 0.90, 0.03)],
   0.011, 0.005, 4, 0.0, 0.90
 );

 const fQ = new THREE.Quaternion();
 const lQ = new THREE.Quaternion();
 for (let i = 0; i < 9; i++) {
   const f = i / 8;
   const t = 0.50 + f * 0.47;
   const pos = stem.pointAt(t);
   const dir = stem.tangentAt(t);
   const yaw = i * 2.39996;
   const env = Math.sin(Math.pow(f * 0.85 + 0.15, 0.7) * Math.PI);
   const rad = 0.036 + 0.030 * env;

   fQ.setFromUnitVectors(_vUp, dir);
   lQ.setFromEuler(new THREE.Euler(0.45 - f * 0.30, yaw, 0, 'YXZ'));
   fQ.multiply(lQ);

   const off = new THREE.Vector3(Math.sin(yaw) * 0.020, 0, Math.cos(yaw) * 0.020);
   b.addPuff(pos.clone().add(off), fQ, rad, rad * 1.38, rad, 2, 5, t * 0.90, 1, true);
 }
 return b.finish(0.45);
}

/** 7. Crisp Soft Ground Shadow Pool (2 tris) */
function buildShadowQuad() {
 const g = new THREE.BufferGeometry();
 g.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, -1, -1, 0, 1, 1, 0, 1, 1, 0, -1], 3));
 g.setAttribute('normal', new THREE.Float32BufferAttribute([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0], 3));
 g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 0, 1, 1, 1, 1, 0], 2));
 g.setIndex([0, 1, 2, 0, 2, 3]);
 return g;
}

// ============================================================================
// CEL-TOON SHADER (ULTRA-FAST MOBILE FRAGMENT ALU + LINEAR->sRGB)
// ============================================================================

function createToonMeadowMaterial(sharedUniforms, growthUniform) {
 return new THREE.ShaderMaterial({
   uniforms: {
     uTime: sharedUniforms.uTime,
     uWindDir: sharedUniforms.uWindDir,
     uWindStrength: sharedUniforms.uWindStrength,
     uSunDirection: sharedUniforms.uSunDirection,
     uSunColor: sharedUniforms.uSunColor,
     uGrowth: growthUniform,
     // owner 2026-11-27: 1 = realistic look (same lighting as Meadow), set from options.look
     uReal: { value: 0 },
     uSkyColor: sharedUniforms.uSkyColor || { value: new THREE.Color('#f0f6f2') },
     uGroundColor: sharedUniforms.uGroundColor || { value: new THREE.Color('#80947b') },
     uLitTint: sharedUniforms.uLitTint || { value: new THREE.Color(1, 1, 1) }
   },
   side: THREE.DoubleSide,
   vertexShader: /* glsl */ `
     attribute vec4 aVertMeta;    // x: flex, y: shadeBias, z: partId, w: subGrad
     attribute vec3 aInstColorA;  // grass/stem mid color
     attribute vec3 aInstColorB;  // petal primary (or oat base)
     attribute vec3 aInstColorC;  // center / poppy tip / oat tip
     attribute vec4 aInstGrowth;  // x: startW, y: endW, z: swayMul, w: phase
     attribute vec4 aInstMorph;   // x: bowAngle, y: bowAmt, z: warmth, w: bloomFlare

     uniform float uTime;
     uniform vec3 uWindDir;
     uniform float uWindStrength;
     uniform float uGrowth;

     varying vec4 vMeta;
     varying vec2 vUv;
     varying vec3 vColA;
     varying vec3 vColB;
     varying vec3 vColC;
     varying vec3 vWorldNormal;
     varying vec3 vViewDir;
     varying float vGrowth;
     varying float vGust;
     varying float vWarmth;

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
       // Snappy anime spring-pop growth easing
       float g = rawG * rawG * (3.0 - 2.0 * rawG);
       vGrowth = g;

       if (g <= 0.001) {
         gl_Position = vec4(0.0, 0.0, 2.0, 1.0);
         return;
       }

       float xzScale = smoothstep(0.0, 0.68, g);
       vec3 localP = vec3(position.x * xzScale, position.y * g, position.z * xzScale);

       // Per-instance unique organic stem arch & bloom openness (breaks all clone repetition)
       float h = max(0.0, localP.y);
       float bow = aInstMorph.y * h * h;
       localP.x += cos(aInstMorph.x) * bow;
       localP.z += sin(aInstMorph.x) * bow;
       localP.y -= abs(bow) * 0.20 * h;

       if (aVertMeta.z > 0.5 && aVertMeta.z < 3.5) {
         localP.y += aInstMorph.w * aVertMeta.w * 0.028;
       }

       vec4 worldPos = modelMatrix * (instanceMatrix * vec4(localP, 1.0));
       vec4 worldRoot = modelMatrix * (instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0));

       // Lightweight traveling meadow wind wave
       vec3 wDir = length(uWindDir) > 0.001 ? normalize(uWindDir) : vec3(0.94, 0.0, 0.34);
       float proj = dot(worldRoot.xz, wDir.xz);
       float wave = sin(proj * 1.30 - uTime * 2.10) * 0.65 + sin(proj * 0.60 + worldRoot.z * 0.85 - uTime * 1.15) * 0.35;
       float gust = smoothstep(0.05, 0.88, wave);
       float idle = sin(uTime * 1.60 + phase * 6.28318) * 0.25;

       float flex = aVertMeta.x * g;
       float effWind = max(0.05, uWindStrength);
       float disp = ((wave * 0.5 + 0.5) * 0.14 + idle * 0.045) * effWind * swayMul * flex * flex;
       vec3 windOff = wDir * disp + vec3(0.0, -abs(disp) * 0.28 * flex, 0.0);
       worldPos.xyz += windOff;

       mat3 combinedMat = mat3(modelMatrix) * mat3(instanceMatrix);
       vec3 nWorld = transformNormalSafe(combinedMat, normal);
       vWorldNormal = normalize(nWorld + windOff * 1.15);
       vViewDir = cameraPosition - worldPos.xyz;

       vMeta = aVertMeta;
       vUv = uv;
       vColA = aInstColorA;
       vColB = aInstColorB;
       vColC = aInstColorC;
       vGust = gust;
       vWarmth = aInstMorph.z;

       gl_Position = projectionMatrix * viewMatrix * worldPos;
     }
   `,
   fragmentShader: /* glsl */ `
     // (no precision line: three.js sets the same one for both halves; a forced precision broke linking on the test page and the app, fix 2026-11-27)

     uniform vec3 uSunDirection;
     uniform vec3 uSunColor;
     uniform float uWindStrength;
     uniform float uReal;
     uniform vec3 uSkyColor;
     uniform vec3 uGroundColor;
     uniform vec3 uLitTint;

     varying vec4 vMeta;
     varying vec2 vUv;
     varying vec3 vColA;
     varying vec3 vColB;
     varying vec3 vColC;
     varying vec3 vWorldNormal;
     varying vec3 vViewDir;
     varying float vGrowth;
     varying float vGust;
     varying float vWarmth;

     void main() {
       if (vGrowth <= 0.001) discard;

       float flex = vMeta.x;
       float shadeBias = vMeta.y;
       float partId = vMeta.z;
       float subGrad = vMeta.w;
       float across = abs(vUv.x - 0.5) * 2.0;

       vec3 baseCol = vColA;
       vec3 shadowTint = vec3(0.46, 0.62, 0.64); // Cool anime teal-olive shadow for grass
       float rimStrength = 0.28;
       float backGlow = 0.24;

       if (partId < 0.5) {
         // CEL GRASS & STEMS: clean 3-tone painterly gradient + bright cel wind-wave band
         vec3 rootCol = vColA * vec3(0.54, 0.66, 0.52);
         vec3 tipCol = mix(vColA * vec3(1.52, 1.48, 0.56), vec3(0.68, 0.72, 0.11), 0.25 + 0.30 * vWarmth);
         baseCol = mix(rootCol, vColA, smoothstep(0.05, 0.42, flex));
         baseCol = mix(baseCol, tipCol, smoothstep(0.48, 0.96, flex));

         // Crisp traveling golden-chartreuse anime wind band across tall tips
         float gustBand = smoothstep(0.35, 0.65, vGust * uWindStrength * flex);
         baseCol = mix(baseCol, vec3(0.84, 0.80, 0.16), gustBand * 0.36);

         rimStrength = 0.22;
         backGlow = 0.30;
       } else if (partId < 1.5) {
         // DAISIES, COSMOS, BUTTERCUPS, LAVENDER: luminous clean gradient base -> sunlit tip
         vec3 tipCol = min(vec3(1.0), vColB * 1.24 + vec3(0.10, 0.09, 0.06));
         baseCol = mix(vColB * 0.92, tipCol, smoothstep(0.18, 0.82, subGrad));
         // Soft warm center nectar tint near petal claw
         float nectar = 1.0 - smoothstep(0.0, 0.26, subGrad);
         baseCol = mix(baseCol, baseCol + vec3(0.14, 0.10, 0.0), nectar * 0.45);
         shadowTint = vec3(0.64, 0.58, 0.74); // Warm painterly lavender-rose petal shadow
         rimStrength = 0.42;
         backGlow = 0.34;
       } else if (partId < 2.5) {
         // HERO POPPIES: bold saturated vermilion/coral + crisp dark plum-velvet basal eye
         baseCol = mix(vColB, vColC, smoothstep(0.16, 0.88, subGrad));
         float eyeCoord = subGrad * 2.5 + across * 0.35;
         float eyeMask = 1.0 - smoothstep(0.34, 0.46, eyeCoord); // crisp cel eye spot
         baseCol = mix(baseCol, vec3(0.05, 0.015, 0.03), eyeMask * 0.92);
         shadowTint = vec3(0.60, 0.38, 0.54); // Rich berry-crimson shadow
         rimStrength = 0.48;
         backGlow = 0.42;
       } else if (partId < 3.5) {
         // SUNNY POLLEN CENTERS (2-tone crisp cel cushion)
         float ring = smoothstep(0.38, 0.62, vUv.y);
         baseCol = mix(vColC * 0.74, min(vec3(1.0), vColC * 1.20 + vec3(0.12, 0.08, 0.0)), ring);
         shadowTint = vec3(0.68, 0.52, 0.46);
         rimStrength = 0.30;
         backGlow = 0.12;
       } else {
         // GOLDEN OAT SEED PLUMES
         baseCol = mix(vColB, vColC, smoothstep(0.20, 0.82, subGrad));
         shadowTint = vec3(0.64, 0.58, 0.48);
         rimStrength = 0.45;
         backGlow = 0.38;
       }

       vec3 N = normalize(vWorldNormal);
       if (!gl_FrontFacing) N = -N;
       vec3 L = normalize(uSunDirection);
       vec3 V = normalize(vViewDir);

       if (uReal > 0.5) {
         // Realistic look (owner 2026-11-27, same lighting as Meadow): soft wrapped sun, sky/ground fill,
         // light shining through thin leaves and petals, a little waxy shine and a soft petal sheen.
         float translucency = partId < 0.5 ? 0.62 : partId < 1.5 ? 0.80 : partId < 2.5 ? 0.84 : partId < 3.5 ? 0.22 : 0.78;
         float roughness = partId < 0.5 ? 0.36 : partId < 2.5 ? 0.44 : partId < 3.5 ? 0.78 : 0.52;
         float specStrength = partId < 0.5 ? 0.46 : partId < 2.5 ? 0.24 : partId < 3.5 ? 0.08 : 0.34;
         float velvet = partId < 0.5 ? 0.06 : partId < 3.5 ? 0.30 : 0.28;
         float ndlR = dot(N, L);
         float ndvR = clamp(abs(dot(N, V)), 0.001, 1.0);
         float ndh = max(dot(N, normalize(L + V)), 0.0);
         float wrapDiff = clamp((ndlR + 0.44) / 1.44, 0.0, 1.0);
         wrapDiff = mix(wrapDiff * wrapDiff, wrapDiff, 0.55);
         float hemi = 0.5 + 0.5 * N.y;
         vec3 ambient = mix(uGroundColor * vec3(0.82, 0.90, 0.98), uSkyColor, hemi);
         vec3 sssDir = normalize(L + N * 0.35);
         float backScatter = pow(clamp(dot(V, -sssDir), 0.0, 1.0), 3.0);
         float thinLight = clamp(-ndlR + 0.45, 0.0, 1.0) * 0.48 + backScatter * 0.95;
         vec3 sssTint = mix(baseCol, baseCol * baseCol * 1.45 + vec3(0.08, 0.06, 0.0), 0.62);
         vec3 sss = sssTint * uSunColor * (thinLight * translucency * 0.54);
         float fresnel = 0.04 + 0.96 * pow(1.0 - ndvR, 5.0);
         float shininess = mix(88.0, 10.0, roughness);
         float spec = pow(ndh, shininess) * ((shininess + 8.0) / 25.1327) * max(ndlR, 0.0) * specStrength * (0.35 + 0.65 * fresnel);
         float sheen = pow(1.0 - ndvR, 2.8) * (0.35 + 0.65 * wrapDiff) * velvet;
         vec3 sheenCol = mix(baseCol * 1.24 + vec3(0.06), uSunColor, 0.35);
         vec3 lit = baseCol * (ambient * 0.56 + uSunColor * (wrapDiff * 0.68)) + sss + uSunColor * spec + sheenCol * sheen;
         gl_FragColor = vec4(lit * uLitTint, 1.0);
         #include <colorspace_fragment>
         return;
       }

       float ndl = dot(N, L) * shadeBias;
       float ndv = clamp(abs(dot(N, V)), 0.0, 1.0);

       // Crisp 2-step + warm highlight cel shading bands
       float litBand = smoothstep(-0.08, 0.08, ndl);
       float hiBand = smoothstep(0.56, 0.70, ndl);

       vec3 sunWarm = uSunColor * vec3(1.06, 0.99, 0.86);
       vec3 colShadow = baseCol * shadowTint * 0.88;
       vec3 colMid = baseCol * mix(vec3(1.0), sunWarm, 0.55) * 1.02;
       vec3 colHi = min(vec3(1.15), colMid * 1.16 + sunWarm * 0.08);

       vec3 finalCol = mix(colShadow, colMid, litBand);
       finalCol = mix(finalCol, colHi, hiBand * 0.58);

       // Crisp anime golden silhouette rim light (separates blooms cleanly from grass)
       float rim = smoothstep(0.56, 0.74, 1.0 - ndv) * smoothstep(-0.25, 0.30, ndl);
       finalCol += mix(baseCol * 0.6, sunWarm, 0.65) * (rim * rimStrength);

       // Warm backlit translucency when looking toward the sun
       float back = smoothstep(0.42, 0.78, dot(V, -L));
       finalCol += (baseCol * vec3(1.3, 1.15, 0.55)) * sunWarm * (back * backGlow);

       // Soft filmic shoulder keeps creamy whites & bright yellows vibrant
       finalCol = finalCol / (vec3(1.0) + finalCol * 0.16);

       gl_FragColor = vec4(finalCol, 1.0);
       #include <colorspace_fragment>
     }
   `
 });
}

function createToonShadowMaterial(growthUniform) {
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
       vUv = uv;
       vOpacity = aInstGrowth.z * g;
       vSeed = aInstGrowth.w;
       gl_Position = projectionMatrix * viewMatrix * (modelMatrix * (instanceMatrix * vec4(position * mix(0.4, 1.0, g), 1.0)));
     }
   `,
   fragmentShader: /* glsl */ `
     // (no precision line, same fix 2026-11-27)
     varying vec2 vUv;
     varying float vOpacity;
     varying float vSeed;

     void main() {
       if (vOpacity <= 0.005) discard;
       vec2 p = vUv * 2.0 - 1.0;
       float a = atan(p.y, p.x);
       float wobble = 1.0 + 0.08 * sin(a * 3.0 + vSeed * 6.283);
       float r = length(p) * wobble;
       // Soft-crisp cel shadow pool
       float alpha = smoothstep(1.0, 0.45, r) * vOpacity;
       if (alpha < 0.01) discard;
       gl_FragColor = vec4(0.08, 0.16, 0.09, alpha);
       #include <colorspace_fragment>
     }
   `
 });
}

// ============================================================================
// INSTANCE BUCKET
// ============================================================================

class ToonBucket {
 constructor() {
   this.matrices = [];
   this.colA = [];
   this.colB = [];
   this.colC = [];
   this.growth = [];
   this.morph = [];
   this.count = 0;
 }

 add(mat, cA, cB, cC, startW, endW, swayOrOp, phase, bowAng = 0, bowAmt = 0, warmth = 0.5, flare = 0) {
   const e = mat.elements;
   for (let i = 0; i < 16; i++) this.matrices.push(e[i]);
   if (cA) this.colA.push(cA.r, cA.g, cA.b);
   if (cB) this.colB.push(cB.r, cB.g, cB.b);
   if (cC) this.colC.push(cC.r, cC.g, cC.b);
   this.growth.push(startW, endW, swayOrOp, phase);
   this.morph.push(bowAng, bowAmt, warmth, flare);
   this.count++;
 }

 build(baseGeo, material, withColors = true) {
   if (this.count === 0) return null;
   const geo = baseGeo.clone();
   if (withColors) {
     geo.setAttribute('aInstColorA', new THREE.InstancedBufferAttribute(new Float32Array(this.colA), 3));
     geo.setAttribute('aInstColorB', new THREE.InstancedBufferAttribute(new Float32Array(this.colB), 3));
     geo.setAttribute('aInstColorC', new THREE.InstancedBufferAttribute(new Float32Array(this.colC), 3));
     geo.setAttribute('aInstMorph', new THREE.InstancedBufferAttribute(new Float32Array(this.morph), 4));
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
// PUBLIC API — paintToonWildflowerField(system, points, options)
// ============================================================================

const _m = new THREE.Matrix4();
const _p = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _qExtra = new THREE.Quaternion();
const _s = new THREE.Vector3();
const _e = new THREE.Euler();
const _cA = new THREE.Color();
const _cB = new THREE.Color();
const _cC = new THREE.Color();

function jitter(target, src, rng, hAmt = 0.03, sAmt = 0.06, lAmt = 0.05) {
 target.copy(src);
 target.offsetHSL((rng() - 0.5) * hAmt, (rng() - 0.5) * sAmt, (rng() - 0.5) * lAmt);
 return target;
}

function resolvePalette(paletteOpt, seedNum) {
 if (typeof paletteOpt === 'string') {
   if (TOON_MEADOW_PALETTES[paletteOpt]) return TOON_MEADOW_PALETTES[paletteOpt];
   const lower = paletteOpt.toLowerCase();
   for (const k of TOON_MEADOW_PALETTE_NAMES) {
     if (TOON_MEADOW_PALETTES[k].name.toLowerCase() === lower) return TOON_MEADOW_PALETTES[k];
   }
 }
 if (typeof paletteOpt === 'number') {
   return TOON_MEADOW_PALETTES[TOON_MEADOW_PALETTE_NAMES[Math.abs(Math.floor(paletteOpt)) % TOON_MEADOW_PALETTE_NAMES.length]];
 }
 // When no palette is explicitly locked, vary naturally per seed across all 4 warm summer moods
 const idx = Math.abs(seedNum) % TOON_MEADOW_PALETTE_NAMES.length;
 return TOON_MEADOW_PALETTES[TOON_MEADOW_PALETTE_NAMES[idx]];
}

function parsePalette(raw) {
 const c = (h) => new THREE.Color(h);
 return {
   grassMid: c(raw.grassMid),
   grassTip: c(raw.grassTip),
   oatBase: c(raw.oatBase),
   oatTip: c(raw.oatTip),
   daisyPetal: c(raw.daisyPetal),
   daisyCenter: c(raw.daisyCenter),
   poppies: raw.poppies.map((p) => ({ base: c(p.base), tip: c(p.tip) })),
   wildflowers: raw.wildflowers.map((w) => ({ base: c(w.base), tip: c(w.tip), center: c(w.center) })),
   spires: raw.spires.map((s) => ({ base: c(s.base), tip: c(s.tip) }))
 };
}

export function paintToonWildflowerField(system, points, options = {}) {
 // Always unique if no explicit seed is supplied
 const seedNum = typeof options.seed === 'number'
   ? Math.floor(options.seed)
   : Math.floor(Math.random() * 2147483647);
 const rng = createRng(seedNum);
 // Owner 2026-11-30 ('from the meadows can you also extract the flowers'): options.onlyFlower = just that one flower of
 // this meadow, in a narrower row, with no ground, grass, shadow or pollen.
 const only = options.onlyFlower;
 const pal = parsePalette(resolvePalette(options.palette, seedNum));

 const rawSize = typeof options.size === 'number' && options.size > 0 ? options.size : 1.0;
 const scaleMul = rawSize < 0.25 ? rawSize / 0.05 : rawSize;
 const canopyH = 0.42 * scaleMul;
 const baseHalfW = 0.58 * scaleMul * (only ? 0.4 : 1);

 // Respect mobile qualityScale (0.80 on S6 Lite) and keep hard triangle caps on long strokes
 const quality = system?.qualityScale ?? 1.0;
 const density = THREE.MathUtils.clamp((options.density ?? 1.0) * quality, 0.35, 1.8);

 const curve = sampleCurve(points);
 const geos = getToonGeometries();

 const fallbackUniforms = {
   uTime: { value: 0 },
   uWindDir: { value: new THREE.Vector3(0.94, 0, 0.34).normalize() },
   uWindStrength: { value: 0.45 },
   uSunDirection: { value: new THREE.Vector3(0.55, 0.85, 0.45).normalize() },
   uSunColor: { value: new THREE.Color('#ffecd0') }
 };
 const sharedUniforms = system?.sharedUniforms || fallbackUniforms;
 const uGrowth = { value: THREE.MathUtils.clamp(options.initialGrowth ?? 0.0, 0, 1) };

 const toonMat = createToonMeadowMaterial(sharedUniforms, uGrowth);
 toonMat.uniforms.uReal.value = options.look === 'real' ? 1 : 0;
 const shadowMat = createToonShadowMaterial(uGrowth);

 const buckets = {
   grass: new ToonBucket(),
   plume: new ToonBucket(),
   poppy: new ToonBucket(),
   daisy: new ToonBucket(),
   wildflower: new ToonBucket(),
   spire: new ToonBucket(),
   shadow: new ToonBucket()
 };

 // ==========================================================================
 // GENERATE UNIQUE BOTANICAL CHAPTERS ALONG THE STROKE
 // Long strokes naturally transition through distinct wildflower drifts,
 // grassy sunlit clearings, poppy pockets, and wild daisy/cosmos clusters.
 // ==========================================================================
 const effectiveLen = curve.isPoint ? baseHalfW * 1.6 : curve.totalLength;
 const chapterCount = Math.max(3, Math.min(14, Math.round(effectiveLen / (0.48 * scaleMul)) + 2));
 // 'spire' left out (owner 2026-11-28: the blocky lavender spires; the other flowers stay)
 const chapterSpeciesPool = ['poppy', 'daisy', 'wildflower', 'clearing'];

 const chapters = [];
 let prevType = '';
 for (let c = 0; c < chapterCount; c++) {
   // Avoid repeating the same dominant species back-to-back
   let type = chapterSpeciesPool[Math.floor(rng() * chapterSpeciesPool.length)];
   if (type === prevType) {
     type = chapterSpeciesPool[(chapterSpeciesPool.indexOf(type) + 1 + Math.floor(rng() * 3)) % chapterSpeciesPool.length];
   }
   prevType = type;

   chapters.push({
     uCenter: chapterCount === 1 ? 0.5 : (c + 0.15 + rng() * 0.70) / chapterCount,
     radius: (0.85 / chapterCount) * (0.75 + rng() * 0.65),
     latBias: (rng() - 0.5) * 0.65,
     type,
     wfColorIdx: Math.floor(rng() * pal.wildflowers.length),
     poppyColorIdx: Math.floor(rng() * pal.poppies.length),
     spireColorIdx: Math.floor(rng() * pal.spires.length),
     heightBoost: 0.86 + rng() * 0.34,
     warmthShift: rng()
   });
 }

 // Organic scalloped edge frequencies unique to this stroke
 const edgeFreqA = 2.0 + rng() * 2.5;
 const edgePhaseA = rng() * Math.PI * 2;
 const edgeFreqB = 4.5 + rng() * 3.5;
 const edgePhaseB = rng() * Math.PI * 2;
 const driftPhase = rng() * Math.PI * 2;

 // Adaptive step count capped for S6 Lite even on very long multi-meter strokes
 const maxSteps = quality < 0.9 ? 54 : 74;
 const desiredSteps = Math.ceil((effectiveLen / (0.125 * scaleMul)) * Math.sqrt(density));
 const steps = Math.max(5, Math.min(maxSteps, desiredSteps));
 const stepSpacing = effectiveLen / steps;

 // Clearance table so stems never spear through poppy or daisy crowns
 const occupied = [];
 const tryOccupy = (pos, radius) => {
   for (let i = occupied.length - 1; i >= Math.max(0, occupied.length - 64); i--) {
     const o = occupied[i];
     const minD = radius + o.r;
     if (pos.distanceToSquared(o.p) < minD * minD) return false;
   }
   occupied.push({ p: pos.clone(), r: radius });
   return true;
 };

 const place = (basePos, normal, sx, sy, sz, leanMax) => {
   _q.setFromUnitVectors(_vUp, normal);
   _e.set((rng() - 0.5) * leanMax, rng() * Math.PI * 2, (rng() - 0.5) * leanMax, 'YXZ');
   _q.multiply(_qExtra.setFromEuler(_e));
   _s.set(sx, sy, sz);
   _m.compose(basePos, _q, _s);
 };

 for (let i = 0; i < steps; i++) {
   const u = steps === 1 ? 0.5 : i / (steps - 1);
   const sample = curve.sampleAt(curve.isPoint ? 0.5 : u);
   const endTaper = curve.isPoint ? 1.0 : 0.44 + 0.56 * Math.sin(u * Math.PI);

   // Organic ribbon width + gentle meandering centerline shift
   const scallop = 0.78 + 0.28 * Math.sin(u * Math.PI * edgeFreqA + edgePhaseA) + 0.14 * Math.cos(u * Math.PI * edgeFreqB + edgePhaseB);
   const curHalfW = baseHalfW * endTaper * scallop;
   const centerShift = Math.sin(u * Math.PI * 2.2 + driftPhase) * baseHalfW * 0.24 * endTaper;
   const baseStartW = u * 0.48;

   // Pick strongest chapter at this point along the stroke (with smooth random blending at borders)
   let bestChap = chapters[0];
   let bestWeight = -1;
   for (let c = 0; c < chapters.length; c++) {
     const ch = chapters[c];
     const d = (u - ch.uCenter) / Math.max(0.05, ch.radius);
     const w = Math.exp(-d * d * 1.4) * (0.75 + rng() * 0.5);
     if (w > bestWeight) {
       bestWeight = w;
       bestChap = ch;
     }
   }

   // 1. Ground shadow pool (spaced every 2nd step for minimal mobile overdraw)
   if (!only && (i % 2 === 0 || steps < 8)) {
     const shPos = sample.position.clone()
       .addScaledVector(sample.bitangent, centerShift)
       .addScaledVector(sample.normal, 0.0012);
     _q.setFromUnitVectors(_vUp, sample.normal);
     _e.set(0, rng() * Math.PI * 2, 0);
     _q.multiply(_qExtra.setFromEuler(_e));
     const shR = curHalfW * (0.95 + rng() * 0.22);
     _s.set(shR, 1, shR * 0.85);
     _m.compose(shPos, _q, _s);
     buckets.shadow.add(_m, null, null, null, baseStartW, Math.min(1, baseStartW + 0.26), 0.22, rng());
   }

   // 2. Wildflowers driven by the local chapter (with organic stray blooms & clearings)
   const isClearing = !only && bestChap.type === 'clearing';
   // Owner 2026-11-27: options.grassOnly = ground, grass and seed plumes only, no flowers.
   const flowerTrials = options.grassOnly === true ? 0 : isClearing
     ? (rng() < 0.45 ? 1 : 0)
     : Math.max(1, Math.round((2.0 + rng() * 1.4) * density * endTaper));

   for (let f = 0; f < flowerTrials; f++) {
     const isStray = rng() < 0.16;
     const latNorm = curve.isPoint
       ? (rng() - 0.5) * 1.7
       : isStray
         ? (rng() < 0.5 ? -1 : 1) * (0.72 + rng() * 0.52)
         : ((rng() + rng()) - 1.0) * 0.88 + bestChap.latBias * 0.35;

     _p.copy(sample.position)
       .addScaledVector(sample.bitangent, centerShift + latNorm * curHalfW)
       .addScaledVector(sample.tangent, (rng() - 0.5) * stepSpacing * 1.35);

     const edgeScale = 1.0 - Math.min(1.0, Math.abs(latNorm)) * 0.30;

     // 70% chapter hero species, 30% companion wildflower mingling for organic realism
     let chosen = bestChap.type;
     if (chosen === 'clearing' || rng() < 0.30) {
       const companionRoll = rng();
       chosen = companionRoll < 0.40 ? 'wildflower' : companionRoll < 0.72 ? 'daisy' : 'poppy';
     }

     if (only) chosen = only;
     const crownR = (chosen === 'poppy' ? 0.12 : chosen === 'daisy' ? 0.09 : 0.08) * scaleMul;
     if (!tryOccupy(_p, crownR)) continue;

     const st = Math.min(0.76, baseStartW + 0.10 + rng() * 0.14);
     const end = Math.min(1.0, st + 0.32);
     const bowAng = rng() * Math.PI * 2;
     const bowAmt = (0.06 + rng() * 0.22) * (rng() < 0.5 ? 1 : -1);
     const flare = (rng() - 0.5) * 2.0;

     jitter(_cA, pal.grassMid, rng, 0.025, 0.06, 0.05);

     if (chosen === 'poppy') {
       const spec = pal.poppies[(bestChap.poppyColorIdx + (rng() < 0.3 ? Math.floor(rng() * pal.poppies.length) : 0)) % pal.poppies.length];
       const h = canopyH * (0.94 + rng() * 0.42) * bestChap.heightBoost * edgeScale;
       place(_p, sample.normal, h * (0.90 + rng() * 0.22), h, h * (0.90 + rng() * 0.22), 0.20);
       jitter(_cB, spec.base, rng, 0.025, 0.05, 0.04);
       jitter(_cC, spec.tip, rng, 0.025, 0.05, 0.04);
       buckets.poppy.add(_m, _cA, _cB, _cC, st, end, 1.15, rng(), bowAng, bowAmt, bestChap.warmthShift, flare);
     } else if (chosen === 'daisy') {
       const h = canopyH * (0.80 + rng() * 0.40) * bestChap.heightBoost * edgeScale;
       place(_p, sample.normal, h * (0.88 + rng() * 0.24), h, h * (0.88 + rng() * 0.24), 0.22);
       jitter(_cB, pal.daisyPetal, rng, 0.01, 0.02, 0.02);
       jitter(_cC, pal.daisyCenter, rng, 0.02, 0.05, 0.04);
       buckets.daisy.add(_m, _cA, _cB, _cC, st, end, 1.06, rng(), bowAng, bowAmt, bestChap.warmthShift, flare);
     } else if (chosen === 'wildflower') {
       const spec = pal.wildflowers[(bestChap.wfColorIdx + (rng() < 0.35 ? Math.floor(rng() * pal.wildflowers.length) : 0)) % pal.wildflowers.length];
       const h = canopyH * (0.76 + rng() * 0.42) * bestChap.heightBoost * edgeScale;
       place(_p, sample.normal, h * (0.88 + rng() * 0.24), h, h * (0.88 + rng() * 0.24), 0.24);
       jitter(_cB, spec.base, rng, 0.03, 0.06, 0.04);
       jitter(_cC, spec.center, rng, 0.02, 0.05, 0.04);
       buckets.wildflower.add(_m, _cA, _cB, _cC, st, end, 1.04, rng(), bowAng, bowAmt, bestChap.warmthShift, flare);
     } else {
       const spec = pal.spires[(bestChap.spireColorIdx + (rng() < 0.3 ? Math.floor(rng() * pal.spires.length) : 0)) % pal.spires.length];
       const h = canopyH * (0.94 + rng() * 0.42) * bestChap.heightBoost * edgeScale;
       place(_p, sample.normal, h * (0.88 + rng() * 0.22), h, h * (0.88 + rng() * 0.22), 0.18);
       jitter(_cB, spec.base, rng, 0.03, 0.06, 0.04);
       jitter(_cC, spec.tip, rng, 0.02, 0.05, 0.04);
       buckets.spire.add(_m, _cA, _cB, _cC, st, end, 1.10, rng(), bowAng, bowAmt, bestChap.warmthShift, flare);
     }
   }

   // 3. Lush Painterly Ghibli Grass Carpet (35 tris/tuft)
   const grassCount = only ? 0 : Math.max(2, Math.round((3.4 + rng() * 1.8) * density * endTaper * (options.grassOnly === true ? 1.5 : 1)));
   for (let g = 0; g < grassCount; g++) {
     const latNorm = curve.isPoint
       ? (rng() - 0.5) * 1.8
       : ((rng() + rng()) - 1.0) * 1.12;
     const edgeFalloff = 1.0 - Math.min(1.0, Math.abs(latNorm)) * 0.52;

     _p.copy(sample.position)
       .addScaledVector(sample.bitangent, centerShift + latNorm * curHalfW)
       .addScaledVector(sample.tangent, (rng() - 0.5) * stepSpacing * 1.45);

     const h = canopyH * (0.58 + rng() * 0.48) * edgeFalloff * (isClearing ? 1.12 : 1.0);
     const wX = h * (0.90 + rng() * 0.36);
     const wZ = h * (0.90 + rng() * 0.36);
     place(_p, sample.normal, wX, h, wZ, 0.22);

     jitter(_cA, pal.grassMid, rng, 0.035, 0.08, 0.06);
     if (bestChap.warmthShift > 0.55) _cA.lerp(pal.grassTip, 0.18);

     const st = Math.min(0.84, baseStartW + rng() * 0.09);
     const bowAng = rng() * Math.PI * 2;
     const bowAmt = (0.04 + rng() * 0.18) * (rng() < 0.5 ? 1 : -1);
     buckets.grass.add(_m, _cA, pal.grassTip, pal.oatTip, st, Math.min(1, st + 0.28), 0.96, rng(), bowAng, bowAmt, bestChap.warmthShift, 0);
   }

   // 3b. Ground carpet (owner 2026-11-27, seen from above: bare ground): short tufts spread evenly over the ground
   // patch (which follows the stroke itself, not the drifting flower band), out to its edge.
   const carpetCount = only ? 0 : Math.max(2, Math.round((4.4 + rng() * 2.0) * density * endTaper * (options.grassOnly === true ? 1.6 : 1)));
   for (let g = 0; g < carpetCount; g++) {
     const latNorm = curve.isPoint ? (rng() - 0.5) * 2.2 : (rng() * 2 - 1) * 1.15;
     _p.copy(sample.position)
       .addScaledVector(sample.bitangent, latNorm * baseHalfW * 0.88 * Math.max(endTaper, 0.6))
       .addScaledVector(sample.tangent, (rng() - 0.5) * stepSpacing * 1.45);
     const h = canopyH * (0.34 + rng() * 0.3) * (1 - Math.min(1, Math.abs(latNorm)) * 0.3);
     place(_p, sample.normal, h * (1.0 + rng() * 0.4), h, h * (1.0 + rng() * 0.4), 0.24);
     jitter(_cA, pal.grassMid, rng, 0.035, 0.08, 0.06);
     const st = Math.min(0.84, baseStartW + rng() * 0.1);
     const bowAng = rng() * Math.PI * 2;
     const bowAmt = (0.04 + rng() * 0.18) * (rng() < 0.5 ? 1 : -1);
     buckets.grass.add(_m, _cA, pal.grassTip, pal.oatTip, st, Math.min(1, st + 0.28), 0.9, rng(), bowAng, bowAmt, bestChap.warmthShift, 0);
   }

   // 4. Golden Seed Plumes (concentrated slightly more in sunlit clearings & meadow edges)
   const plumeChance = (isClearing ? 1.2 : 0.65) * density * endTaper;
   if (!only && rng() < plumeChance) {
     const latNorm = ((rng() + rng()) - 1.0) * 0.90;
     _p.copy(sample.position)
       .addScaledVector(sample.bitangent, centerShift + latNorm * curHalfW)
       .addScaledVector(sample.tangent, (rng() - 0.5) * stepSpacing * 1.3);

     if (tryOccupy(_p, 0.05 * scaleMul)) {
       const h = canopyH * (1.06 + rng() * 0.44) * (1.0 - Math.abs(latNorm) * 0.26);
       place(_p, sample.normal, h * (0.88 + rng() * 0.20), h, h * (0.88 + rng() * 0.20), 0.18);
       jitter(_cA, pal.grassMid, rng, 0.025, 0.05, 0.05);
       jitter(_cB, pal.oatBase, rng, 0.02, 0.05, 0.05);
       jitter(_cC, pal.oatTip, rng, 0.02, 0.05, 0.04);

       const st = Math.min(0.82, baseStartW + 0.07 + rng() * 0.09);
       const bowAng = rng() * Math.PI * 2;
       const bowAmt = (0.08 + rng() * 0.22) * (rng() < 0.5 ? 1 : -1);
       buckets.plume.add(_m, _cA, _cB, _cC, st, Math.min(1, st + 0.30), 1.22, rng(), bowAng, bowAmt, 0.80, 0);
     }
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

 const groundOn = options.ground !== false && !only;
 if (!groundOn) addMesh(buckets.shadow.build(geos.shadow, shadowMat, false), -1);
 const ground = groundOn ? buildGroundPatch(sampleStrokeCurve(points), baseHalfW * 0.88, scaleMul, seedNum, pal, options.look !== 'real') : null;
 if (ground) { ground.renderOrder = -2; group.add(ground); meshes.push(ground); }
 const groundFade = (g) => { if (ground) ground.material.opacity = Math.min(1, g * 2.5); };
 groundFade(uGrowth.value);
 addMesh(buckets.grass.build(geos.grass, toonMat, true), 0);
 addMesh(buckets.plume.build(geos.plume, toonMat, true), 0);
 addMesh(buckets.poppy.build(geos.poppy, toonMat, true), 0);
 addMesh(buckets.daisy.build(geos.daisy, toonMat, true), 0);
 addMesh(buckets.wildflower.build(geos.wildflower, toonMat, true), 0);
 addMesh(buckets.spire.build(geos.spire, toonMat, true), 0);

 const materials = [toonMat, shadowMat];
 if (ground) materials.push(ground.material);
 const id = options.id !== undefined ? options.id : THREE.MathUtils.generateUUID();
 const growthSpeed = THREE.MathUtils.clamp(options.growthSpeed ?? 1.0, 0.2, 2.5);

 const strokeRecord = {
   id,
   type: 'toon_wildflower_field',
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
       this.uGrowth.value = Math.min(1.0, this.uGrowth.value + dt * 0.65 * this.growthSpeed);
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

export { createToonMeadowMaterial }; // shared with LightMeadow.js
