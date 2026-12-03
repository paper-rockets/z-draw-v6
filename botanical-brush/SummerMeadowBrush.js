// SummerMeadowBrush.js (owner 2026-11-27: the other AI's own full MeadowFieldBrush.js rewrite, kept as its own brush so it can be compared with Meadow; only the file name and the exported function name differ from what it sent)
// Self-contained procedural summer wildflower meadow (zero textures, 9 instanced draw calls).
// Features per-instance GPU organic stem-bending, rounded multi-bloom sprays, warm summer palettes,
// 3D crown anti-clipping, unified rolling wind waves, and proper linear->sRGB lighting.
import * as THREE from 'three';

export const MEADOW_PALETTES = {
 summerMeadow: {
   name: 'Summer Meadow',
   grassRoot: '#385c27',
   grassMid: '#568c32',
   grassTip: '#b8cc49',
   oatBase: '#8ea842',
   oatHead: '#f0d27a',
   daisyPetal: '#fffcf2',
   daisyCenter: '#f5b324',
   cupFlowers: [
     { base: '#f5b822', tip: '#ffeb7a', center: '#b86812' }, // Golden buttercup
     { base: '#f29559', tip: '#ffe0ba', center: '#c95e1a' }, // Warm apricot cosmos
     { base: '#f08ca4', tip: '#ffe6ed', center: '#edb02d' }, // Soft wild rose / cosmos
     { base: '#6f9ce6', tip: '#d4e6ff', center: '#f2c84b' }  // Summer cornflower
   ],
   poppies: [
     { base: '#d93426', tip: '#ff7854' }, // Classic field poppy
     { base: '#e8532a', tip: '#ff9d66' }, // Sunlit coral poppy
     { base: '#c92838', tip: '#f7636e' }  // Crimson silk poppy
   ],
   clover: [
     { base: '#8a68c7', tip: '#decffa' }, // Sunlit meadow lavender
     { base: '#c96b9d', tip: '#fad4e8' }, // Red field clover
     { base: '#6f82cf', tip: '#cdd8ff' }  // Soft periwinkle
   ],
   umbelBase: '#f2f0dc',
   umbelTip: '#fffef7'
 },
 goldenHour: {
   name: 'Golden Hour',
   grassRoot: '#445724',
   grassMid: '#6e8c30',
   grassTip: '#d9cc52',
   oatBase: '#a8a83e',
   oatHead: '#fae084',
   daisyPetal: '#fff6d6',
   daisyCenter: '#e0841b',
   cupFlowers: [
     { base: '#f7b519', tip: '#fff08a', center: '#9c4e0e' },
     { base: '#f58442', tip: '#ffd4a3', center: '#a84214' },
     { base: '#f2a463', tip: '#ffebd1', center: '#d4741c' },
     { base: '#e87676', tip: '#ffd6d6', center: '#f0b835' }
   ],
   poppies: [
     { base: '#e0421f', tip: '#ff9052' },
     { base: '#f06424', tip: '#ffb266' }
   ],
   clover: [
     { base: '#9e68b5', tip: '#ebd1f7' },
     { base: '#d4728a', tip: '#ffd6df' }
   ],
   umbelBase: '#f7ebd0',
   umbelTip: '#fffaf0'
 },
 englishCottage: {
   name: 'English Cottage',
   grassRoot: '#2f592c',
   grassMid: '#48853c',
   grassTip: '#9ec45a',
   oatBase: '#7fa148',
   oatHead: '#e8d489',
   daisyPetal: '#fffdfa',
   daisyCenter: '#f2b82e',
   cupFlowers: [
     { base: '#f29cb5', tip: '#ffebf0', center: '#ebb234' },
     { base: '#7aa4eb', tip: '#deebff', center: '#f2cc52' },
     { base: '#f5ca47', tip: '#fff5b8', center: '#c97b1e' },
     { base: '#f2a27c', tip: '#ffe8db', center: '#e3962b' }
   ],
   poppies: [
     { base: '#cc2b3d', tip: '#ff707d' },
     { base: '#e8687a', tip: '#ffc4cc' }
   ],
   clover: [
     { base: '#7f72cf', tip: '#dbd6ff' },
     { base: '#d178a8', tip: '#ffe0f0' }
   ],
   umbelBase: '#eef2e1',
   umbelTip: '#ffffff'
 },
 wildPrairie: {
   name: 'Wild Prairie',
   grassRoot: '#4a5723',
   grassMid: '#73852d',
   grassTip: '#d6c954',
   oatBase: '#b0a643',
   oatHead: '#f5d576',
   daisyPetal: '#ffcb3d',
   daisyCenter: '#5c2e14',
   cupFlowers: [
     { base: '#f7ae1b', tip: '#ffe678', center: '#592c12' },
     { base: '#eb7838', tip: '#ffc999', center: '#7a3112' },
     { base: '#d468a6', tip: '#fccce6', center: '#c47b1f' },
     { base: '#fff3c4', tip: '#ffffff', center: '#e09a22' }
   ],
   poppies: [
     { base: '#d9481c', tip: '#ff964f' },
     { base: '#e8621c', tip: '#ffba66' }
   ],
   clover: [
     { base: '#9e5296', tip: '#ebbae6' },
     { base: '#6e7ac7', tip: '#ccd2fa' }
   ],
   umbelBase: '#f5ebd1',
   umbelTip: '#fffaf0'
 }
};

export const MEADOW_PALETTE_NAMES = Object.keys(MEADOW_PALETTES);

// ============================================================================
// DETERMINISTIC RNG, SPATIAL NOISE & CURVE SAMPLING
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

function hash2D(ix, iz, seed) {
 let h = Math.imul(ix, 374761393) + Math.imul(iz, 668265263) + Math.imul(seed, 1442695041);
 h = (h ^ (h >>> 13)) * 1274126177;
 return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function noise2D(x, z, seed = 17) {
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

function fbm2D(x, z, seed) {
 return noise2D(x, z, seed) * 0.65 + noise2D(x * 2.17 + 5.3, z * 2.17 - 4.1, seed + 37) * 0.35;
}

function sampleStrokeCurve(points) {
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
// COMPOUND BOTANICAL GEOMETRY BUILDER
// Vertex attributes: position, normal, uv, aVertMeta(flex, ao, partId, subGrad)
// partId:
//   0 = grass / stems / foliage (uses aInstColorA -> sunlit tip)
//   1 = daisy / cup / clover / umbel petals (uses aInstColorB -> warm luminous tip)
//   2 = poppy silk petals (aInstColorB -> aInstColorC + dark velvety basal eye)
//   3 = flower centers & pollen cushions (uses aInstColorC -> sunny golden pollen)
//   4 = golden wild oat seed plumes (uses aInstColorB -> aInstColorC)
// ============================================================================

const _vTmp = new THREE.Vector3();
const _vUp = new THREE.Vector3(0, 1, 0);
const ROUNDED_V_STOPS = [0.0, 0.22, 0.48, 0.72, 0.87, 0.96, 1.0];
// Lighter rows for small petals (owner 2026-11-27: as light as possible)
const LIGHT_V_STOPS = [0.0, 0.30, 0.72, 0.90, 1.0];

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

 /** Twist-free tapered stem starting cleanly at y = 0 (never dangling underneath) */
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
       this.pushVert(
         P.x + (N.x * c + B.x * s) * r,
         P.y + (N.y * c + B.y * s) * r,
         P.z + (N.z * c + B.z * s) * r,
         j / radSegs, t, flex, ao, partId, t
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

 /** Graceful parabolic curving grass blade (4 smooth segments, natural tapering arch, zero spikes) */
 addGracefulBlade(origin, quat, length, width, arch, vFold, segs, flex0, flex1, ao0, ao1, isFine = false) {
   const base = this.pos.length / 3;
   const cols = isFine ? 2 : 3;

   for (let i = 0; i < segs; i++) {
     const t = i / segs;
     const wEnv = Math.pow(1.0 - t * 0.82, 0.72);
     const hw = width * 0.5 * wEnv;
     // Smooth natural droop curve near the tip
     const y = length * (t - 0.14 * t * t * t);
     const z = arch * Math.pow(t, 1.75);
     const fold = vFold * (1.0 - t * 0.75);
     const flex = THREE.MathUtils.lerp(flex0, flex1, t);
     const ao = THREE.MathUtils.lerp(ao0, ao1, Math.pow(t, 0.65));

     const pts = isFine
       ? [[-hw, y, z, 0.0], [hw, y, z, 1.0]]
       : [[-hw, y, z, 0.0], [0, y, z - fold, 0.5], [hw, y, z, 1.0]];

     for (let k = 0; k < cols; k++) {
       _vTmp.set(pts[k][0], pts[k][1], pts[k][2]).applyQuaternion(quat).add(origin);
       this.pushVert(_vTmp.x, _vTmp.y, _vTmp.z, pts[k][3], t, flex, ao, 0, t);
     }
   }

   const tipIdx = this.pos.length / 3;
   _vTmp.set(0, length * 0.86, arch).applyQuaternion(quat).add(origin);
   this.pushVert(_vTmp.x, _vTmp.y, _vTmp.z, 0.5, 1.0, flex1, ao1, 0, 1.0);

   for (let i = 0; i < segs - 1; i++) {
     const r0 = base + i * cols;
     const r1 = base + (i + 1) * cols;
     if (isFine) {
       this.idx.push(r0, r0 + 1, r1, r0 + 1, r1 + 1, r1);
     } else {
       this.idx.push(
         r0, r0 + 1, r1, r0 + 1, r1 + 1, r1,
         r0 + 1, r0 + 2, r1 + 1, r0 + 2, r1 + 2, r1 + 1
       );
     }
   }
   const last = base + (segs - 1) * cols;
   if (isFine) {
     this.idx.push(last, last + 1, tipIdx);
   } else {
     this.idx.push(last, last + 1, tipIdx, last + 1, last + 2, tipIdx);
   }
 }

 /** Soft obovate petal with genuine semicircular rounded tip (extends along +Z) */
 addRoundedPetal(origin, quat, length, width, cup, arch, ruffle, uSegs, flex, aoBase, aoTip, partId = 1, narrowBase = 0.20, vStops = LIGHT_V_STOPS) {
   const base = this.pos.length / 3;
   const vCount = vStops.length;

   for (let iv = 0; iv < vCount; iv++) {
     const v = vStops[iv];
     // Semicircular rounded tip over the outer 28% of the petal
     const tipT = Math.max(0.0, (v - 0.72) / 0.28);
     const tipRound = Math.sqrt(Math.max(0.0, 1.0 - tipT * tipT));
     const swell = narrowBase + (1.0 - narrowBase) * Math.sin(Math.min(1.0, v / 0.78) * Math.PI * 0.5);
     const hw = width * 0.5 * swell * tipRound;

     const yArch = arch * Math.sin(v * Math.PI * 0.78);
     const ao = THREE.MathUtils.lerp(aoBase, aoTip, Math.pow(v, 0.70));

     for (let iu = 0; iu <= uSegs; iu++) {
       const u = iu / uSegs;
       const uNorm = u * 2.0 - 1.0;
       const x = uNorm * hw;
       const yCup = cup * (uNorm * uNorm) * Math.sin(v * Math.PI);
       const yRuffle = ruffle * Math.sin(uNorm * Math.PI * 3.0) * v * v;
       const z = length * v;

       _vTmp.set(x, yArch + yCup + yRuffle, z).applyQuaternion(quat).add(origin);
       this.pushVert(_vTmp.x, _vTmp.y, _vTmp.z, u, v, flex, ao, partId, v);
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

 /** Sculpted dome / cushion / bud / clover floret along +Y */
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

function getMeadowGeometries() {
 if (_geoCache) return _geoCache;
 _geoCache = {
   grass: buildSummerGrassGeometry(),
   oatGrass: buildGoldenOatGeometry(),
   daisy: buildDaisySprayGeometry(),
   buttercup: buildButtercupClusterGeometry(),
   poppy: buildSilkPoppyGeometry(),
   clover: buildCloverLavenderGeometry(),
   umbel: buildQueenAnneLaceGeometry(),
   shadow: buildContactShadowGeometry(),
   pollen: buildPollenMoteGeometry()
 };
 return _geoCache;
}

/** 1. Fine, softly curving 12-blade summer fountain grass (gentle arcs, soft lush silhouette) */
function buildSummerGrassGeometry() {
 const b = new MeadowMeshBuilder();
 const q = new THREE.Quaternion();
 const e = new THREE.Euler();
 const o = new THREE.Vector3();

 // 4 inner V-creased curving blades + 8 fine outer arching fountain blades
 const blades = [
   { x: -0.015, z: -0.015, yaw: 0.25, tilt: 0.12, len: 0.96, wid: 0.052, arch: 0.34, fine: false },
   { x:  0.020, z:  0.010, yaw: 1.85, tilt: 0.14, len: 0.88, wid: 0.048, arch: 0.36, fine: false },
   { x: -0.010, z:  0.022, yaw: 3.45, tilt: 0.13, len: 0.92, wid: 0.050, arch: 0.32, fine: false },
   { x:  0.014, z: -0.020, yaw: 4.95, tilt: 0.16, len: 0.82, wid: 0.046, arch: 0.35, fine: false },

   { x:  0.055, z: -0.030, yaw: 0.72, tilt: 0.26, len: 0.76, wid: 0.044, arch: 0.38, fine: true },
   { x: -0.055, z:  0.038, yaw: 2.38, tilt: 0.28, len: 0.72, wid: 0.044, arch: 0.38, fine: true },
   { x:  0.038, z:  0.052, yaw: 4.08, tilt: 0.25, len: 0.74, wid: 0.042, arch: 0.36, fine: true },
   { x: -0.048, z: -0.045, yaw: 5.58, tilt: 0.29, len: 0.68, wid: 0.042, arch: 0.35, fine: true },

   { x:  0.075, z:  0.012, yaw: 1.32, tilt: 0.40, len: 0.56, wid: 0.046, arch: 0.32, fine: true },
   { x: -0.072, z: -0.008, yaw: 2.95, tilt: 0.38, len: 0.54, wid: 0.046, arch: 0.30, fine: true },
   { x:  0.012, z:  0.074, yaw: 4.62, tilt: 0.42, len: 0.52, wid: 0.044, arch: 0.31, fine: true },
   { x: -0.015, z: -0.070, yaw: 6.10, tilt: 0.39, len: 0.50, wid: 0.044, arch: 0.28, fine: true }
 ];

 for (const s of blades) {
   o.set(s.x, 0.0, s.z);
   e.set(s.tilt, s.yaw, 0, 'YXZ');
   q.setFromEuler(e);
   b.addGracefulBlade(o, q, s.len, s.wid, s.arch, 0.010, s.fine ? 2 : 3, 0.0, s.len, 0.62, 1.0, true);
 }
 return b.finish(0.55);
}

/** 2. Golden Sunlit Meadow Oat / Wheat Plume Grass (soft nodding seed head catching sun) */
function buildGoldenOatGeometry() {
 const b = new MeadowMeshBuilder();
 const stem = b.addTube(
   [
     new THREE.Vector3(0, 0.0, 0),
     new THREE.Vector3(0.01, 0.36, 0.03),
     new THREE.Vector3(0.02, 0.72, 0.14),
     new THREE.Vector3(0.04, 0.96, 0.34)
   ],
   0.008, 0.0035, 3, 5, 0.0, 1.0, 0.65, 0.98, 0
 );

 // 2 soft arching basal blades
 const q = new THREE.Quaternion();
 for (let i = 0; i < 2; i++) {
   q.setFromEuler(new THREE.Euler(0.30 + i * 0.12, i * 3.0 + 0.6, 0, 'YXZ'));
   b.addGracefulBlade(new THREE.Vector3(0, 0, 0), q, 0.44 - i * 0.06, 0.038, 0.22, 0.008, 3, 0.0, 0.42, 0.62, 0.98, true);
 }

 // Soft feathery wheat-gold spikelets along the nodding upper plume (partId = 4)
 const qSpin = new THREE.Quaternion();
 const qSpike = new THREE.Quaternion();
 for (let i = 0; i < 12; i++) {
   const f = i / 11;
   const t = 0.56 + f * 0.42;
   const p = stem.pointAt(t);
   const dir = stem.tangentAt(t);
   const env = Math.sin(f * Math.PI);
   const yaw = i * 2.39996;
   const len = 0.050 + env * 0.064;
   const wid = 0.025 + env * 0.018;

   qSpin.setFromUnitVectors(_vUp, dir);
   qSpike.setFromEuler(new THREE.Euler(0.28 + (1 - env) * 0.20, yaw, 0, 'YXZ'));
   qSpin.multiply(qSpike);
   b.addRoundedPetal(p, qSpin, len, wid, 0.010, 0.014, 0, 2, t, 0.80, 1.0, 4, 0.35);
 }
 return b.finish(0.35);
}

/** 3. Chamomile / Oxeye Daisy Multi-Bloom Spray (3 staggered blooms + bud, soft rounded spoon petals) */
function buildDaisySprayGeometry() {
 const b = new MeadowMeshBuilder();
 const q = new THREE.Quaternion();

 // Soft basal foliage tuft
 for (let i = 0; i < 3; i++) {
   q.setFromEuler(new THREE.Euler(0.58, i * 2.1 + 0.3, 0, 'YXZ'));
   b.addGracefulBlade(new THREE.Vector3(0, 0, 0), q, 0.24, 0.044, 0.14, 0.008, 3, 0.0, 0.24, 0.62, 0.95, true);
 }

 const addDaisyHead = (origin, axis, scale, flex, petalCount) => {
   const hQ = new THREE.Quaternion().setFromUnitVectors(_vUp, axis);
   // Green sepal receptacle
   b.addDome(origin.clone().addScaledVector(axis, -0.018 * scale), hQ, 0.054 * scale, 0.036 * scale, 0.054 * scale, 2, 5, flex, 0.70, 0.90, 0, true);
   // Plump sunny golden center dome (partId = 3)
   b.addDome(origin, hQ, 0.062 * scale, 0.048 * scale, 0.062 * scale, 2, 6, flex, 0.86, 1.0, 3, false);

   // Rounded, softly arching creamy petals (partId = 1)
   const pQ = new THREE.Quaternion();
   const rad = new THREE.Vector3();
   for (let i = 0; i < petalCount; i++) {
     const yaw = (i / petalCount) * Math.PI * 2 + ((i * 29) % 7 - 3) * 0.015;
     const tier = i % 2;
     const pitch = tier === 0 ? 0.02 : 0.14;
     pQ.copy(hQ).multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(pitch, yaw, 0, 'YXZ')));
     rad.set(Math.sin(yaw), 0.006 * tier, Math.cos(yaw)).applyQuaternion(hQ).multiplyScalar(0.042 * scale);

     const pLen = (0.145 + ((i * 17) % 5) * 0.006) * scale;
     const pWid = 0.048 * scale;
     b.addRoundedPetal(origin.clone().add(rad), pQ, pLen, pWid, 0.006 * scale, 0.012 * scale, 0, 2, flex, 0.84, 1.0, 1, 0.26);
   }
 };

 // Main stem (hero bloom)
 const mainStem = b.addTube(
   [new THREE.Vector3(0, 0, 0), new THREE.Vector3(0.015, 0.28, 0.01), new THREE.Vector3(0.035, 0.58, 0.025), new THREE.Vector3(0.045, 0.80, 0.03)],
   0.011, 0.006, 4, 5, 0.0, 0.84, 0.62, 0.98, 0
 );
 addDaisyHead(mainStem.apex, mainStem.apexDir.clone().lerp(new THREE.Vector3(0.15, 1, 0.08), 0.6).normalize(), 0.92, 0.84, 12);

 // Second medium bloom branching out at 36%
 const b1 = mainStem.pointAt(0.36);
 const s1 = b.addTube(
   [b1, b1.clone().add(new THREE.Vector3(-0.07, 0.16, 0.04)), b1.clone().add(new THREE.Vector3(-0.13, 0.31, 0.07))],
   0.007, 0.005, 3, 3, 0.32, 0.68, 0.72, 0.96, 0
 );
 addDaisyHead(s1.apex, s1.apexDir.clone().lerp(new THREE.Vector3(-0.22, 1, 0.15), 0.55).normalize(), 0.72, 0.68, 10);

 // Third small daisy / bud branching right
 const b2 = mainStem.pointAt(0.44);
 const s2 = b.addTube(
   [b2, b2.clone().add(new THREE.Vector3(0.06, 0.13, -0.05)), b2.clone().add(new THREE.Vector3(0.11, 0.24, -0.09))],
   0.006, 0.0045, 3, 3, 0.38, 0.64, 0.74, 0.96, 0
 );
 addDaisyHead(s2.apex, s2.apexDir.clone().lerp(new THREE.Vector3(0.25, 1, -0.2), 0.5).normalize(), 0.56, 0.64, 9);

 return b.finish(0.15);
}

/** 4. Summer Buttercup / Wild Cosmos Cluster (3 open 5-petal rounded cup blooms per spray) */
function buildButtercupClusterGeometry() {
 const b = new MeadowMeshBuilder();
 const q = new THREE.Quaternion();

 for (let i = 0; i < 3; i++) {
   q.setFromEuler(new THREE.Euler(0.55, i * 2.1 + 1.0, 0, 'YXZ'));
   b.addGracefulBlade(new THREE.Vector3(0, 0, 0), q, 0.22, 0.050, 0.13, 0.010, 3, 0.0, 0.22, 0.62, 0.95, true);
 }

 const addCupBloom = (origin, axis, scale, flex) => {
   const hQ = new THREE.Quaternion().setFromUnitVectors(_vUp, axis);
   // Warm stamen center cushion
   b.addDome(origin.clone().addScaledVector(axis, 0.008 * scale), hQ, 0.044 * scale, 0.038 * scale, 0.044 * scale, 2, 5, flex, 0.84, 1.0, 3, false);

   // 5 wide, rounded, gently cupped satin petals
   const pQ = new THREE.Quaternion();
   const rad = new THREE.Vector3();
   for (let i = 0; i < 5; i++) {
     const yaw = (i / 5) * Math.PI * 2 + 0.15;
     const pitch = -0.26 - (i % 2) * 0.06;
     pQ.copy(hQ).multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(pitch, yaw, 0, 'YXZ')));
     rad.set(Math.sin(yaw), 0.005 * (i % 2), Math.cos(yaw)).applyQuaternion(hQ).multiplyScalar(0.016 * scale);
     b.addRoundedPetal(origin.clone().add(rad), pQ, 0.145 * scale, 0.125 * scale, 0.022 * scale, 0.032 * scale, 0.004 * scale, 3, flex, 0.80, 1.0, 1, 0.18);
   }
 };

 const branches = [
   { pts: [[0, 0, 0], [0.02, 0.26, 0.01], [0.05, 0.54, 0.03], [0.06, 0.74, 0.04]], sc: 0.96, fl: 0.80 },
   { pts: [[0, 0, 0], [-0.04, 0.22, 0.03], [-0.11, 0.46, 0.07], [-0.14, 0.62, 0.09]], sc: 0.80, fl: 0.68 },
   { pts: [[0, 0, 0], [0.04, 0.20, -0.04], [0.10, 0.40, -0.09], [0.13, 0.54, -0.11]], sc: 0.68, fl: 0.60 }
 ];

 for (const br of branches) {
   const pts = br.pts.map((v) => new THREE.Vector3(v[0], v[1], v[2]));
   const st = b.addTube(pts, 0.009, 0.0055, 3, 4, 0.0, br.fl, 0.62, 0.96, 0);
   addCupBloom(st.apex, st.apexDir.clone().lerp(_vUp, 0.55).normalize(), br.sc, br.fl);
 }

 return b.finish(0.14);
}

/** 5. Silky Field Poppy (4 smooth, broad rounded silk saucer petals + seed pod + nodding bud) */
function buildSilkPoppyGeometry() {
 const b = new MeadowMeshBuilder();
 const stem = b.addTube(
   [
     new THREE.Vector3(0, 0.0, 0),
     new THREE.Vector3(-0.015, 0.28, 0.015),
     new THREE.Vector3(0.015, 0.58, 0.04),
     new THREE.Vector3(0.04, 0.84, 0.055)
   ],
   0.012, 0.0065, 4, 5, 0.0, 0.88, 0.62, 0.96, 0
 );

 const q = new THREE.Quaternion();
 for (let i = 0; i < 2; i++) {
   q.setFromEuler(new THREE.Euler(0.55, i * 3.1 + 0.7, 0, 'YXZ'));
   b.addGracefulBlade(new THREE.Vector3(0, 0, 0), q, 0.26, 0.052, 0.14, 0.010, 3, 0.0, 0.24, 0.62, 0.94, true);
 }

 const apex = stem.apex;
 const headAxis = stem.apexDir.clone().lerp(_vUp, 0.60).normalize();
 const hQ = new THREE.Quaternion().setFromUnitVectors(_vUp, headAxis);

 // Dark golden-rimmed seed capsule
 b.addDome(apex.clone().addScaledVector(headAxis, 0.012), hQ, 0.046, 0.054, 0.046, 3, 6, 0.88, 0.72, 1.0, 3, true);

 // 4 lush, rounded, overlapping silk bowl petals (partId = 2 triggers silky pleats & dark eye)
 const pQ = new THREE.Quaternion();
 for (let i = 0; i < 4; i++) {
   const isInner = i % 2 === 1;
   const yaw = (i / 4) * Math.PI * 2 + 0.25;
   const pitch = isInner ? -0.52 : -0.34;
   pQ.copy(hQ).multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(pitch, yaw, 0, 'YXZ')));
   const len = isInner ? 0.195 : 0.215;
   const wid = isInner ? 0.245 : 0.270;
   const lift = isInner ? 0.012 : 0.0;
   b.addRoundedPetal(
     apex.clone().addScaledVector(headAxis, lift),
     pQ,
     len,
     wid,
     0.044,
     0.056,
     0.011,
     4,
     0.88,
     0.72,
     1.0,
     2,
     0.16,
     ROUNDED_V_STOPS
   );
 }

 // Graceful nodding poppy bud
 const budBase = stem.pointAt(0.30);
 const budStem = b.addTube(
   [
     budBase,
     budBase.clone().add(new THREE.Vector3(-0.07, 0.20, -0.04)),
     budBase.clone().add(new THREE.Vector3(-0.12, 0.31, -0.06)),
     budBase.clone().add(new THREE.Vector3(-0.15, 0.26, -0.07))
   ],
   0.007, 0.005, 3, 4, 0.28, 0.58, 0.68, 0.94, 0
 );
 const budQ = new THREE.Quaternion().setFromUnitVectors(_vUp, budStem.apexDir);
 b.addDome(budStem.apex, budQ, 0.030, 0.058, 0.030, 3, 5, 0.58, 0.72, 0.95, 0, true);

 return b.finish(0.10);
}

/** 6. Meadow Clover & Soft Lavender Clusters (plump rounded floret tufts, zero dark spikes) */
function buildCloverLavenderGeometry() {
 const b = new MeadowMeshBuilder();
 const q = new THREE.Quaternion();

 for (let i = 0; i < 3; i++) {
   q.setFromEuler(new THREE.Euler(0.50, i * 2.1 + 0.2, 0, 'YXZ'));
   b.addGracefulBlade(new THREE.Vector3(0, 0, 0), q, 0.24, 0.048, 0.14, 0.009, 3, 0.0, 0.24, 0.62, 0.95, true);
 }

 // Two slender stems bearing plump, soft clusters of rounded blossoms
 const stalks = [
   { pts: [[0, 0, 0], [0.01, 0.30, 0.01], [0.02, 0.62, 0.02], [0.03, 0.88, 0.03]], sc: 1.0, fl: 0.90 },
   { pts: [[0, 0, 0], [-0.04, 0.24, -0.02], [-0.09, 0.50, -0.04], [-0.11, 0.68, -0.05]], sc: 0.80, fl: 0.74 }
 ];

 const fQ = new THREE.Quaternion();
 const localQ = new THREE.Quaternion();
 for (const st of stalks) {
   const stem = b.addTube(st.pts.map((v) => new THREE.Vector3(v[0], v[1], v[2])), 0.010 * st.sc, 0.005 * st.sc, 3, 4, 0.0, st.fl, 0.62, 0.96, 0);

   // 14 plump rounded petal-bells clustered tightly along the upper 45% (soft lavender/clover silhouette)
   for (let i = 0; i < 10; i++) {
     const f = i / 9;
     const t = 0.54 + f * 0.44;
     const pos = stem.pointAt(t);
     const dir = stem.tangentAt(t);
     const yaw = i * 2.39996;
     const env = Math.sin(Math.pow(f * 0.85 + 0.15, 0.7) * Math.PI);
     const rad = (0.032 + 0.034 * env) * st.sc;

     fQ.setFromUnitVectors(_vUp, dir);
     localQ.setFromEuler(new THREE.Euler(0.55 - f * 0.35, yaw, 0, 'YXZ'));
     fQ.multiply(localQ);

     const off = new THREE.Vector3(Math.sin(yaw) * 0.018 * st.sc, 0, Math.cos(yaw) * 0.018 * st.sc);
     b.addDome(pos.clone().add(off), fQ, rad, rad * 1.45, rad, 2, 5, t * st.fl, 0.78, 1.0, 1, true);
   }
 }

 return b.finish(0.32);
}

/** 7. Queen Anne's Lace / Wild Yarrow (delicate airy lacy cream umbel) */
function buildQueenAnneLaceGeometry() {
 const b = new MeadowMeshBuilder();
 const stem = b.addTube(
   [new THREE.Vector3(0, 0, 0), new THREE.Vector3(0.015, 0.28, -0.01), new THREE.Vector3(0.025, 0.58, 0.01)],
   0.011, 0.0065, 4, 4, 0.0, 0.74, 0.62, 0.95, 0
 );

 const q = new THREE.Quaternion();
 for (let i = 0; i < 2; i++) {
   q.setFromEuler(new THREE.Euler(0.52, i * 3.0 + 1.1, 0, 'YXZ'));
   b.addGracefulBlade(new THREE.Vector3(0, 0, 0), q, 0.22, 0.042, 0.12, 0.008, 3, 0.0, 0.20, 0.62, 0.94, true);
 }

 const hub = stem.apex;
 const umbellets = [{ dx: 0, dz: 0, dy: 0.16, r: 1.0 }];
 for (let i = 0; i < 7; i++) {
   const a = (i / 7) * Math.PI * 2 + 0.2;
   const rad = 0.105 + (i % 2) * 0.024;
   umbellets.push({ dx: Math.cos(a) * rad, dz: Math.sin(a) * rad, dy: 0.12 + (i % 2) * 0.02, r: 0.86 });
 }

 const fQ = new THREE.Quaternion();
 for (let u = 0; u < umbellets.length; u++) {
   const um = umbellets[u];
   const tip = hub.clone().add(new THREE.Vector3(um.dx, um.dy, um.dz));
   const mid = hub.clone().lerp(tip, 0.5).add(new THREE.Vector3(um.dx * 0.2, 0.02, um.dz * 0.2));
   b.addTube([hub, mid, tip], 0.005, 0.0035, 3, 2, 0.74, 0.88, 0.76, 0.95, 0);

   const dir = tip.clone().sub(hub).lerp(_vUp, 0.65).normalize();
   const baseQ = new THREE.Quaternion().setFromUnitVectors(_vUp, dir);
   for (let k = 0; k < 4; k++) {
     const a = (k / 4) * Math.PI * 2 + u * 0.7;
     const off = new THREE.Vector3(Math.cos(a) * 0.022 * um.r, 0.003, Math.sin(a) * 0.022 * um.r).applyQuaternion(baseQ);
     fQ.copy(baseQ).multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(0.12, a, 0, 'YXZ')));
     b.addDome(tip.clone().add(off), fQ, 0.027 * um.r, 0.020 * um.r, 0.027 * um.r, 2, 4, 0.88, 0.84, 1.0, 1, false);
   }
 }

 return b.finish(0.45);
}

/** 8. Soft Ground Contact Shadow Quad */
function buildContactShadowGeometry() {
 const g = new THREE.BufferGeometry();
 g.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, -1, -1, 0, 1, 1, 0, 1, 1, 0, -1], 3));
 g.setAttribute('normal', new THREE.Float32BufferAttribute([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0], 3));
 g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 0, 1, 1, 1, 1, 0], 2));
 g.setIndex([0, 1, 2, 0, 2, 3]);
 return g;
}

/** 9. Sunlit Floating Pollen / Seed Mote */
function buildPollenMoteGeometry() {
 const s = 0.011;
 const g = new THREE.BufferGeometry();
 g.setAttribute(
   'position',
   new THREE.Float32BufferAttribute([
     -s, -s, 0,  s, -s, 0,  s, s, 0,  -s, s, 0,
      0, -s, -s, 0, -s, s,  0, s, s,   0, s, -s
   ], 3)
 );
 g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1, 0, 0, 1, 0, 1, 1, 0, 1], 2));
 g.setIndex([0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7]);
 return g;
}

// ============================================================================
// UNIFIED SUMMER MEADOW SHADER (PER-INSTANCE ORGANIC MORPH + WARM SUNLIGHT + sRGB)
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

function createMeadowMaterial(sharedUniforms, growthUniform) {
 return new THREE.ShaderMaterial({
   uniforms: {
     uTime: sharedUniforms.uTime,
     uWindDir: sharedUniforms.uWindDir,
     uWindStrength: sharedUniforms.uWindStrength,
     uSunDirection: sharedUniforms.uSunDirection,
     uSunColor: sharedUniforms.uSunColor,
     uSkyColor: sharedUniforms.uSkyColor,
     uGroundColor: sharedUniforms.uGroundColor,
     uGrowth: growthUniform
   },
   side: THREE.DoubleSide,
   vertexShader: /* glsl */ `
     attribute vec4 aVertMeta;    // x: flex, y: ao, z: partId, w: subGrad
     attribute vec3 aInstColorA;  // base grass / stem linear color
     attribute vec3 aInstColorB;  // petal primary (or oat base) linear color
     attribute vec3 aInstColorC;  // center / poppy tip / oat head linear color
     attribute vec4 aInstGrowth;  // x: startW, y: endW, z: swayMul, w: phaseSeed
     attribute vec4 aInstMorph;   // x: bowAngle, y: bowStrength, z: tipWarmth, w: petalSpread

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
     varying float vWarmth;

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
       float g = rawG * rawG * (3.0 - 2.0 * rawG);
       vGrowth = g;

       if (g <= 0.001) {
         gl_Position = vec4(0.0, 0.0, 2.0, 1.0);
         return;
       }

       // Progressive shoot growth + per-instance unique organic stem bow & bloom asymmetry
       float xzScale = smoothstep(0.0, 0.72, g);
       vec3 localP = vec3(position.x * xzScale, position.y * g, position.z * xzScale);

       float bowH = max(0.0, localP.y);
       float bowDisp = aInstMorph.y * bowH * bowH;
       localP.x += cos(aInstMorph.x) * bowDisp;
       localP.z += sin(aInstMorph.x) * bowDisp;
       localP.y -= abs(bowDisp) * 0.22 * bowH;

       // Subtle unique petal spread variation so no two blooms look cloned
       if (aVertMeta.z > 0.5 && aVertMeta.z < 3.5) {
         localP.y += aInstMorph.w * aVertMeta.w * 0.025;
       }

       vec4 worldPos = modelMatrix * (instanceMatrix * vec4(localP, 1.0));
       vec4 worldRoot = modelMatrix * (instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0));

       float flex = aVertMeta.x * g;
       WindSample ws = sampleMeadowWind(worldRoot.xyz, flex, swayMul, phase);
       worldPos.xyz += ws.offset;

       mat3 combinedMat = mat3(modelMatrix) * mat3(instanceMatrix);
       vec3 nWorld = transformNormalSafe(combinedMat, normal);
       vWorldNormal = normalize(nWorld + ws.offset * 1.25);
       vViewDir = cameraPosition - worldPos.xyz;

       vUv = uv;
       vMeta = aVertMeta;
       vColA = aInstColorA;
       vColB = aInstColorB;
       vColC = aInstColorC;
       vGust = ws.gustCrest;
       vPhase = phase;
       vWarmth = aInstMorph.z;

       gl_Position = projectionMatrix * viewMatrix * worldPos;
     }
   `,
   fragmentShader: /* glsl */ `
     // (no precision line: three.js sets the same one for both halves; a forced highp here broke linking on the app's mediump setting, fix 2026-11-27)

     uniform vec3 uSunDirection;
     uniform vec3 uSunColor;
     uniform vec3 uSkyColor;
     uniform vec3 uGroundColor;
     uniform float uWindStrength;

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
     varying float vWarmth;

     void main() {
       if (vGrowth <= 0.001) discard;

       float flex = vMeta.x;
       float ao = vMeta.y;
       float partId = vMeta.z;
       float subGrad = vMeta.w;
       float across = abs(vUv.x - 0.5) * 2.0;

       vec3 pigment = vColA;
       float translucency = 0.62;
       float roughness = 0.42;
       float specStrength = 0.34;
       float velvet = 0.08;

       if (partId < 0.5) {
         // LUSH SUMMER GRASS & STEMS (linear colors -> warm sunlit yellow-greens, earthy olive roots)
         vec3 rootCol = vColA * vec3(0.55, 0.62, 0.45);
         vec3 sunlitTip = mix(vColA * vec3(1.65, 1.55, 0.65), vec3(0.52, 0.58, 0.09), 0.35 + 0.25 * vWarmth);
         pigment = mix(rootCol, vColA, smoothstep(0.0, 0.38, flex));
         pigment = mix(pigment, sunlitTip, smoothstep(0.40, 1.0, flex));

         float midrib = exp(-across * 8.5) * smoothstep(0.06, 0.38, subGrad);
         float ribs = sin(vUv.x * 18.85) * 0.5 + 0.5;
         pigment *= 0.90 + 0.18 * mix(ribs, midrib, 0.45);

         // Traveling golden sunlight wave across the grass canopy
         vec3 waveGold = vec3(0.82, 0.72, 0.16);
         pigment = mix(pigment, waveGold, vGust * uWindStrength * flex * flex * 0.26);

         translucency = 0.74;
         roughness = 0.38;
         specStrength = 0.38;
         velvet = 0.08;
       } else if (partId < 1.5) {
         // STANDARD PETALS (daisies, buttercups, cosmos, cornflowers, clover, umbels)
         // Blend cleanly from petal base (vColB) to a luminous, sun-warmed lighter tip—NEVER into center color!
         vec3 tipCol = min(vec3(1.0), vColB * 1.28 + vec3(0.10, 0.09, 0.06));
         pigment = mix(vColB * 0.92, tipCol, smoothstep(0.10, 0.88, subGrad));

         float striations = sin((vUv.x - 0.5) * 20.0 + vPhase * 3.0) * 0.5 + 0.5;
         pigment *= 0.95 + 0.09 * striations;

         // Subtle warm golden nectar blush right at the petal base
         float baseGlow = (1.0 - smoothstep(0.0, 0.30, subGrad)) * (1.0 - across * 0.4);
         pigment = mix(pigment, pigment + vec3(0.16, 0.11, 0.01), baseGlow * 0.45);

         translucency = 0.84;
         roughness = 0.46;
         specStrength = 0.22;
         velvet = 0.34;
       } else if (partId < 2.5) {
         // SILKY FIELD POPPY PETALS (aInstColorB -> aInstColorC + crinkly silk pleats + dark eye)
         pigment = mix(vColB, vColC, smoothstep(0.10, 0.94, subGrad));
         float pleats = sin((vUv.x - 0.5) * 26.0 + sin(subGrad * 6.5) * 0.6) * 0.5 + 0.5;
         pigment *= 0.92 + 0.15 * pleats * subGrad;

         float blotchCoord = subGrad * 2.55 + across * 0.38 + sin(vUv.x * 32.0 + vPhase * 5.0) * 0.05;
         float blotch = 1.0 - smoothstep(0.28, 0.56, blotchCoord);
         pigment = mix(pigment, vColB * vec3(0.10, 0.04, 0.06), blotch * 0.90);

         translucency = mix(0.88, 0.12, blotch);
         roughness = mix(0.40, 0.78, blotch);
         specStrength = mix(0.26, 0.05, blotch);
         velvet = mix(0.28, 0.50, blotch);
       } else if (partId < 3.5) {
         // WARM GOLDEN POLLEN CENTERS
         float spA = sin(vUv.x * 50.26 + vUv.y * 24.0);
         float spB = sin(vUv.x * 31.41 - vUv.y * 32.0);
         float florets = smoothstep(-0.25, 0.85, spA * spB);
         float pollenRing = smoothstep(0.25, 0.76, vUv.y) * (1.0 - smoothstep(0.82, 1.0, vUv.y));

         pigment = mix(vColC * 0.72, vColC * 1.15, 0.35 + 0.65 * vUv.y);
         pigment += vec3(0.22, 0.14, 0.01) * (pollenRing * 0.65 + florets * 0.25);
         ao *= 0.84 + 0.20 * florets;

         translucency = 0.24;
         roughness = 0.76;
         specStrength = 0.08;
         velvet = 0.36;
       } else {
         // SUNLIT GOLDEN OAT SEED PLUMES
         float husk = sin(vUv.x * 16.0 + subGrad * 12.0) * 0.5 + 0.5;
         pigment = mix(vColB, vColC, smoothstep(0.10, 0.90, subGrad)) * (0.90 + 0.18 * husk);

         translucency = 0.82;
         roughness = 0.52;
         specStrength = 0.30;
         velvet = 0.32;
       }

       // Warm summer two-sided botanical lighting (in linear space)
       vec3 N = normalize(vWorldNormal);
       if (!gl_FrontFacing) N = -N;
       vec3 L = normalize(uSunDirection);
       vec3 V = normalize(vViewDir);
       vec3 H = normalize(L + V);

       float ndl = dot(N, L);
       float ndv = clamp(abs(dot(N, V)), 0.001, 1.0);
       float ndh = max(dot(N, H), 0.0);

       // Soft sunlit wrap diffuse
       float wrapDiff = clamp((ndl + 0.52) / 1.52, 0.0, 1.0);
       wrapDiff = mix(wrapDiff * wrapDiff, wrapDiff, 0.62);

       // Warm summer hemisphere bounce (sun-baked olive grass below, soft warm sky above)
       float hemi = 0.5 + 0.5 * N.y;
       vec3 warmGround = max(uGroundColor, vec3(0.18, 0.22, 0.12)) * vec3(1.12, 1.06, 0.82);
       vec3 warmSky = mix(uSkyColor, vec3(0.95, 0.94, 0.88), 0.28);
       vec3 ambient = mix(warmGround, warmSky, hemi) * ao;

       // Warm golden sun color boost
       vec3 sunWarm = uSunColor * vec3(1.06, 1.00, 0.88);

       // Luminous warm backlit subsurface glow (chlorophyll / translucent petals)
       vec3 sssDir = normalize(L + N * 0.32);
       float backScatter = pow(clamp(dot(V, -sssDir), 0.0, 1.0), 2.6);
       float rimGlow = clamp(-ndl + 0.50, 0.0, 1.0) * 0.45 + backScatter * 0.95;
       vec3 sssTint = mix(pigment, pigment * vec3(1.35, 1.25, 0.55) + vec3(0.06, 0.04, 0.0), 0.55);
       vec3 sss = sssTint * sunWarm * (rimGlow * translucency * 0.55);

       // Soft cuticle specular + velvety rim sheen
       float fresnel = 0.04 + 0.96 * pow(1.0 - ndv, 5.0);
       float shininess = mix(72.0, 10.0, roughness);
       float spec = pow(ndh, shininess) * ((shininess + 8.0) / 25.1327) * max(ndl, 0.0) * specStrength * (0.35 + 0.65 * fresnel);
       float sheen = pow(1.0 - ndv, 2.6) * (0.40 + 0.60 * wrapDiff) * velvet;
       vec3 sheenCol = mix(pigment * 1.22 + vec3(0.04), sunWarm, 0.42);

       vec3 lit = pigment * (ambient * 0.62 + sunWarm * (wrapDiff * 0.86))
                + sss + sunWarm * (spec * 0.65) + sheenCol * (sheen * 0.72);

       // Gentle filmic shoulder so sunlit white daisies & golden petals stay creamy and luminous
       lit = lit / (vec3(1.0) + lit * 0.22);

       gl_FragColor = vec4(lit, 1.0);
       #include <colorspace_fragment>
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
       // Soft warm earthy olive shadow pool
       gl_FragColor = vec4(0.05, 0.08, 0.03, alpha);
       #include <colorspace_fragment>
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
       float t = uTime * 0.72 + ph;

       vec3 wDir = length(uWindDir) > 0.001 ? normalize(uWindDir) : vec3(0.94, 0.0, 0.34);
       vec3 drift = wDir * (sin(t) * rad * (0.6 + 0.6 * uWindStrength))
                  + vec3(cos(t * 1.3 + ph) * rad * 0.5, sin(t * 1.7 + ph) * rad * 0.35, sin(t * 1.1) * rad * 0.5);

       vec4 worldPos = modelMatrix * (instanceMatrix * vec4(position * g, 1.0));
       worldPos.xyz += drift * g;

       vUv = uv;
       vAlpha = g * (0.40 + 0.60 * sin(uTime * 2.2 + ph * 2.0));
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
       float soft = smoothstep(1.0, 0.15, d);
       float a = soft * vAlpha * 0.68;
       if (a < 0.01) discard;
       gl_FragColor = vec4(uSunColor * vec3(1.15, 0.95, 0.45), a);
       #include <colorspace_fragment>
     }
   `
 });
}

// ============================================================================
// INSTANCE BUCKET HELPER
// ============================================================================

class MeadowBucket {
 constructor() {
   this.matrices = [];
   this.colA = [];
   this.colB = [];
   this.colC = [];
   this.growth = [];
   this.morph = [];
   this.count = 0;
 }

 add(mat, cA, cB, cC, startW, endW, swayOrOp, phase, bowAngle = 0, bowStrength = 0, warmth = 0.5, spread = 0) {
   const e = mat.elements;
   for (let i = 0; i < 16; i++) this.matrices.push(e[i]);
   if (cA) this.colA.push(cA.r, cA.g, cA.b);
   if (cB) this.colB.push(cB.r, cB.g, cB.b);
   if (cC) this.colC.push(cC.r, cC.g, cC.b);
   this.growth.push(startW, endW, swayOrOp, phase);
   this.morph.push(bowAngle, bowStrength, warmth, spread);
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

function jitter(target, baseColor, rng, hAmt = 0.03, sAmt = 0.07, lAmt = 0.06) {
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
 return MEADOW_PALETTES.summerMeadow;
}

function convertPalette(raw) {
 const toCol = (h) => new THREE.Color(h);
 return {
   grassRoot: toCol(raw.grassRoot),
   grassMid: toCol(raw.grassMid),
   grassTip: toCol(raw.grassTip),
   oatBase: toCol(raw.oatBase),
   oatHead: toCol(raw.oatHead),
   daisyPetal: toCol(raw.daisyPetal),
   daisyCenter: toCol(raw.daisyCenter),
   cupFlowers: raw.cupFlowers.map((c) => ({ base: toCol(c.base), tip: toCol(c.tip), center: toCol(c.center) })),
   poppies: raw.poppies.map((c) => ({ base: toCol(c.base), tip: toCol(c.tip) })),
   clover: raw.clover.map((c) => ({ base: toCol(c.base), tip: toCol(c.tip) })),
   umbelBase: toCol(raw.umbelBase),
   umbelTip: toCol(raw.umbelTip)
 };
}

export function paintSummerMeadowField(system, points, options = {}) {
 const seedNum = typeof options.seed === 'number' ? Math.floor(options.seed) : 4242;
 const rng = createRng(seedNum);
 // Owner 2026-11-30 ('from the meadows can you also extract the flowers'): options.onlyFlower = just that one flower of
 // this meadow, in a narrower row, with no ground, grass, shadow or pollen.
 const only = options.onlyFlower;
 // options.onlyColor = which of the buttercup / poppy colours; a tap then grows just ONE flower, standing on the point.
 const oneColor = options.onlyColor;
 const pal = convertPalette(resolvePalette(options.palette));

 // Normalize size: supports multiplier (1.0 from botanicalStrokes.ts) and raw world size (0.05)
 const rawSize = typeof options.size === 'number' && options.size > 0 ? options.size : 1.0;
 const scaleMul = rawSize < 0.25 ? rawSize / 0.05 : rawSize;
 const canopyH = 0.42 * scaleMul;
 const ribbonHalfW = 0.56 * scaleMul * (only ? 0.4 : 1);
 const quality = system?.qualityScale ?? 1.0;
 const density = THREE.MathUtils.clamp((options.density ?? 1.0) * quality, 0.35, 2.2);

 const curve = sampleStrokeCurve(points);
 const geos = getMeadowGeometries();
 const alone = !!only && oneColor !== undefined && curve.isPoint;

 const fallbackUniforms = {
   uTime: { value: 0 },
   uWindDir: { value: new THREE.Vector3(0.94, 0, 0.34).normalize() },
   uWindStrength: { value: 0.45 },
   uSunDirection: { value: new THREE.Vector3(0.55, 0.85, 0.45).normalize() },
   uSunColor: { value: new THREE.Color('#ffecd0') },
   uSkyColor: { value: new THREE.Color('#f0f6f2') },
   uGroundColor: { value: new THREE.Color('#80947b') },
   uLitTint: { value: new THREE.Color(1, 1, 1) }
 };
 const sharedUniforms = system?.sharedUniforms || fallbackUniforms;
 const uGrowth = { value: THREE.MathUtils.clamp(options.initialGrowth ?? 0.0, 0, 1) };

 const plantMat = createMeadowMaterial(sharedUniforms, uGrowth);
 const shadowMat = createMeadowShadowMaterial(sharedUniforms, uGrowth);
 const pollenMat = createPollenMaterial(sharedUniforms, uGrowth);

 const buckets = {
   grass: new MeadowBucket(),
   oatGrass: new MeadowBucket(),
   daisy: new MeadowBucket(),
   buttercup: new MeadowBucket(),
   poppy: new MeadowBucket(),
   clover: new MeadowBucket(),
   umbel: new MeadowBucket(),
   shadow: new MeadowBucket(),
   pollen: new MeadowBucket()
 };

 // Randomize species abundance slightly per seed so each meadow feels uniquely composed
 const speciesBias = {
   daisy:     0.85 + rng() * 0.45,
   buttercup: 1.00 + rng() * 0.55,
   poppy:     0.60 + rng() * 0.45,
   clover:    0.75 + rng() * 0.45,
   umbel:     0.65 + rng() * 0.40
 };

 const effectiveLen = curve.isPoint ? ribbonHalfW * 1.6 : curve.totalLength;
 const steps = Math.max(5, Math.min(95, Math.ceil((effectiveLen / (0.11 * scaleMul)) * Math.sqrt(density))));

 const placeOnSurface = (basePos, normal, scaleX, scaleY, scaleZ, leanMax) => {
   _q.setFromUnitVectors(_vUp, normal);
   _e.set((rng() - 0.5) * leanMax, rng() * Math.PI * 2, (rng() - 0.5) * leanMax, 'YXZ');
   _q.multiply(_qTilt.setFromEuler(_e));
   _s.set(scaleX, scaleY, scaleZ);
   _m.compose(basePos, _q, _s);
 };

 // Track bloom & tall-stalk footprints so tall oat stalks never pierce through poppies/daisies
 const occupied = [];
 const tryOccupy = (pos, radius) => {
   for (let i = occupied.length - 1; i >= Math.max(0, occupied.length - 70); i--) {
     const o = occupied[i];
     const minD = radius + o.r;
     if (pos.distanceToSquared(o.p) < minD * minD) return false;
   }
   occupied.push({ p: pos.clone(), r: radius });
   return true;
 };

 const freq = 1.45 / Math.max(0.2, scaleMul);

 // PASS 1: Wildflower Colonies & Hero Stems (placed first so tall grasses respect flower crowns)
 for (let i = 0; i < steps; i++) {
   const u = steps === 1 ? 0.5 : i / (steps - 1);
   const sample = curve.sampleAt(curve.isPoint ? 0.5 : u);
   const endTaper = curve.isPoint ? 1.0 : 0.42 + 0.58 * Math.sin(u * Math.PI);
   // Organic wavy meadow edge width so the field never reads like a straight strip
   const lobeWave = 0.78 + 0.44 * fbm2D(sample.position.x * freq * 0.85, sample.position.z * freq * 0.85, seedNum + 5);
   const curHalfW = ribbonHalfW * endTaper * lobeWave;
   const baseStartW = u * 0.48;

   // Soft ground contact shadow
   if (!only) {
     const shPos = sample.position.clone().addScaledVector(sample.normal, 0.0012);
     _q.setFromUnitVectors(_vUp, sample.normal);
     _e.set(0, rng() * Math.PI * 2, 0);
     _q.multiply(_qTilt.setFromEuler(_e));
     const shR = curHalfW * (0.90 + rng() * 0.28);
     _s.set(shR, 1, shR * 0.84);
     _m.compose(shPos, _q, _s);
     buckets.shadow.add(_m, null, null, null, baseStartW, Math.min(1, baseStartW + 0.25), 0.22, rng());
   }

   // Wildflower colony trials
   const flowerTrials = Math.max(2, Math.round((2.4 + rng() * 1.8) * density * endTaper));
   for (let f = 0; f < flowerTrials; f++) {
     // Allow occasional stray edge blooms beyond the core for natural feathered edges
     const isStray = rng() < 0.14;
     if (alone && (i !== Math.floor(steps / 2) || f > 0)) break;
     const latFrac = alone ? 0 : curve.isPoint
       ? (rng() - 0.5) * 1.75
       : isStray
         ? (rng() < 0.5 ? -1 : 1) * (0.72 + rng() * 0.52)
         : ((rng() + rng()) - 1.0) * 0.96;

     _p.copy(sample.position)
       .addScaledVector(sample.bitangent, latFrac * curHalfW)
       .addScaledVector(sample.tangent, alone ? 0 : (rng() - 0.5) * 0.22 * scaleMul);

     // Keep small natural grassy clearings instead of uniform wall-to-wall flowers
     const clearing = fbm2D(_p.x * freq * 1.25, _p.z * freq * 1.25, seedNum + 73);
     if (clearing < 0.24 && !isStray && !only) continue;

     const edgeScale = 1.0 - Math.min(1.0, Math.abs(latFrac)) * 0.34;
     const nDaisy = fbm2D(_p.x * freq * 1.15, _p.z * freq * 1.15, seedNum + 101) * speciesBias.daisy;
     const nCup   = fbm2D(_p.x * freq * 1.08, _p.z * freq * 1.08, seedNum + 197) * speciesBias.buttercup;
     const nPoppy = fbm2D(_p.x * freq * 1.40, _p.z * freq * 1.40, seedNum + 307) * speciesBias.poppy;
     const nClov  = fbm2D(_p.x * freq * 1.18, _p.z * freq * 1.18, seedNum + 419) * speciesBias.clover;
     const nUmbel = fbm2D(_p.x * freq * 1.12, _p.z * freq * 1.12, seedNum + 521) * speciesBias.umbel;

     // Weighted soft selection with mild jitter so species mingle naturally along colony borders
     const scores = [
       { type: 'buttercup', val: nCup + rng() * 0.18 },
       { type: 'daisy',     val: nDaisy + rng() * 0.16 },
       // clover / lavender bead heads left out (owner 2026-11-28: the blocky spires 'are shit'; the other flowers stay)
       { type: 'clover',    val: -1e9 + nClov },
       { type: 'umbel',     val: nUmbel + rng() * 0.14 },
       { type: 'poppy',     val: nPoppy + rng() * 0.14 }
     ];
     scores.sort((a, b) => b.val - a.val);
     const chosen = only || scores[0].type;

     const crownR = (chosen === 'poppy' ? 0.115 : chosen === 'daisy' ? 0.088 : chosen === 'umbel' ? 0.085 : 0.072) * scaleMul;
     if (!tryOccupy(_p, crownR)) continue;

     const st = Math.min(0.75, baseStartW + 0.10 + rng() * 0.14);
     const end = Math.min(1.0, st + 0.34);
     const bowAng = rng() * Math.PI * 2;
     const bowAmt = (0.06 + rng() * 0.22) * (rng() < 0.5 ? 1 : -1);
     const warmth = rng();
     const spread = (rng() - 0.5) * 2.0;

     jitter(_cA, pal.grassMid, rng, 0.025, 0.06, 0.05);

     if (chosen === 'buttercup') {
       // Pick a local colony color from cupFlowers (golden buttercup, apricot, blush pink, cornflower blue)
       const cField = fbm2D(_p.x * freq * 1.6, _p.z * freq * 1.6, seedNum + 881);
       const cIdx = Math.min(pal.cupFlowers.length - 1, Math.floor(cField * pal.cupFlowers.length * 1.25));
       const spec = oneColor !== undefined ? pal.cupFlowers[oneColor % pal.cupFlowers.length] : pal.cupFlowers[(cIdx + (rng() < 0.22 ? Math.floor(rng() * pal.cupFlowers.length) : 0)) % pal.cupFlowers.length];
       const h = canopyH * (0.76 + rng() * 0.44) * edgeScale;
       placeOnSurface(_p, sample.normal, h * (0.90 + rng() * 0.24), h, h * (0.90 + rng() * 0.24), 0.24);
       jitter(_cB, spec.base, rng, 0.03, 0.06, 0.05);
       jitter(_cC, spec.center, rng, 0.02, 0.05, 0.05);
       buckets.buttercup.add(_m, _cA, _cB, _cC, st, end, 1.05, rng(), bowAng, bowAmt, warmth, spread);
     } else if (chosen === 'daisy') {
       const h = canopyH * (0.82 + rng() * 0.42) * edgeScale;
       placeOnSurface(_p, sample.normal, h * (0.88 + rng() * 0.24), h, h * (0.88 + rng() * 0.24), 0.22);
       jitter(_cB, pal.daisyPetal, rng, 0.01, 0.03, 0.03);
       jitter(_cC, pal.daisyCenter, rng, 0.02, 0.05, 0.05);
       buckets.daisy.add(_m, _cA, _cB, _cC, st, end, 1.08, rng(), bowAng, bowAmt, warmth, spread);
     } else if (chosen === 'poppy') {
       const spec = oneColor !== undefined ? pal.poppies[oneColor % pal.poppies.length] : pal.poppies[Math.floor(rng() * pal.poppies.length)];
       const h = canopyH * (0.92 + rng() * 0.42) * edgeScale;
       placeOnSurface(_p, sample.normal, h * (0.92 + rng() * 0.22), h, h * (0.92 + rng() * 0.22), 0.20);
       jitter(_cB, spec.base, rng, 0.025, 0.05, 0.05);
       jitter(_cC, spec.tip, rng, 0.025, 0.05, 0.05);
       buckets.poppy.add(_m, _cA, _cB, _cC, st, end, 1.18, rng(), bowAng, bowAmt, warmth, spread);
     } else if (chosen === 'clover') {
       const spec = pal.clover[Math.floor(rng() * pal.clover.length)];
       const h = canopyH * (0.96 + rng() * 0.44) * edgeScale;
       placeOnSurface(_p, sample.normal, h * (0.88 + rng() * 0.24), h, h * (0.88 + rng() * 0.24), 0.18);
       jitter(_cB, spec.base, rng, 0.03, 0.06, 0.05);
       jitter(_cC, spec.tip, rng, 0.02, 0.05, 0.05);
       buckets.clover.add(_m, _cA, _cB, _cC, st, end, 1.12, rng(), bowAng, bowAmt, warmth, spread);
     } else {
       const h = canopyH * (0.98 + rng() * 0.44) * edgeScale;
       placeOnSurface(_p, sample.normal, h * (0.90 + rng() * 0.24), h, h * (0.90 + rng() * 0.24), 0.18);
       jitter(_cB, pal.umbelBase, rng, 0.015, 0.03, 0.03);
       jitter(_cC, pal.umbelTip, rng, 0.01, 0.02, 0.02);
       buckets.umbel.add(_m, _cA, _cB, _cC, st, end, 1.10, rng(), bowAng, bowAmt, warmth, spread);
     }
   }

   // PASS 2: Dense, Soft Sunlit Meadow Grass & Golden Wild Oat Plumes
   const grassCount = only ? 0 : Math.max(3, Math.round((4.6 + rng() * 2.4) * density * endTaper));
   for (let g = 0; g < grassCount; g++) {
     const latFrac = curve.isPoint
       ? (rng() - 0.5) * 1.85
       : ((rng() + rng()) - 1.0) * 1.12;
     const fwdOff = (rng() - 0.5) * (curve.isPoint ? curHalfW * 1.5 : 0.20 * scaleMul);
     const edgeFalloff = 1.0 - Math.min(1.0, Math.abs(latFrac)) * 0.56;

     _p.copy(sample.position)
       .addScaledVector(sample.bitangent, latFrac * curHalfW)
       .addScaledVector(sample.tangent, fwdOff);

     const swell = fbm2D(_p.x * freq, _p.z * freq, seedNum + 11);
     const h = canopyH * (0.56 + 0.60 * swell) * edgeFalloff * (0.80 + rng() * 0.36);
     const wX = h * (0.85 + rng() * 0.40);
     const wZ = h * (0.85 + rng() * 0.40);

     placeOnSurface(_p, sample.normal, wX, h, wZ, 0.22);
     jitter(_cA, pal.grassMid, rng, 0.035, 0.08, 0.07);
     if (swell > 0.54) _cA.lerp(pal.grassTip, (swell - 0.54) * 0.55);

     const st = Math.min(0.84, baseStartW + rng() * 0.09);
     const bowAng = rng() * Math.PI * 2;
     const bowAmt = (0.05 + rng() * 0.20) * (rng() < 0.5 ? 1 : -1);
     buckets.grass.add(_m, _cA, pal.grassTip, pal.oatHead, st, Math.min(1, st + 0.28), 0.95, rng(), bowAng, bowAmt, swell, 0);
   }

   // Tall golden oat seed plumes (checks crown clearance so stems don't pierce poppies!)
   const oatCount = only ? 0 : Math.round((0.85 + rng() * 1.05) * density * endTaper);
   for (let o = 0; o < oatCount; o++) {
     const latFrac = ((rng() + rng()) - 1.0) * 0.92;
     _p.copy(sample.position)
       .addScaledVector(sample.bitangent, latFrac * curHalfW)
       .addScaledVector(sample.tangent, (rng() - 0.5) * 0.20 * scaleMul);

     if (!tryOccupy(_p, 0.045 * scaleMul)) continue;

     const h = canopyH * (1.05 + rng() * 0.46) * (1.0 - Math.abs(latFrac) * 0.30);
     placeOnSurface(_p, sample.normal, h * (0.86 + rng() * 0.22), h, h * (0.86 + rng() * 0.22), 0.18);
     jitter(_cA, pal.grassMid, rng, 0.025, 0.06, 0.05);
     jitter(_cB, pal.oatBase, rng, 0.02, 0.05, 0.05);
     jitter(_cC, pal.oatHead, rng, 0.02, 0.06, 0.05);

     const st = Math.min(0.82, baseStartW + 0.06 + rng() * 0.09);
     const bowAng = rng() * Math.PI * 2;
     const bowAmt = (0.08 + rng() * 0.24) * (rng() < 0.5 ? 1 : -1);
     buckets.oatGrass.add(_m, _cA, _cB, _cC, st, Math.min(1, st + 0.30), 1.24, rng(), bowAng, bowAmt, 0.75, 0);
   }

   // Floating sunlit golden pollen motes
   if (!only && i % 2 === 0 && rng() < 0.85) {
     const mPos = sample.position.clone()
       .addScaledVector(sample.bitangent, (rng() - 0.5) * curHalfW * 1.45)
       .addScaledVector(sample.normal, canopyH * (0.80 + rng() * 0.95));
     _q.identity();
     _s.setScalar(scaleMul * (0.60 + rng() * 0.75));
     _m.compose(mPos, _q, _s);
     buckets.pollen.add(_m, null, null, null, Math.min(0.80, baseStartW + 0.20), 1.0, 0.15 * scaleMul, rng());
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
 addMesh(buckets.grass.build(geos.grass, plantMat, true), 0);
 addMesh(buckets.oatGrass.build(geos.oatGrass, plantMat, true), 0);
 addMesh(buckets.daisy.build(geos.daisy, plantMat, true), 0);
 addMesh(buckets.buttercup.build(geos.buttercup, plantMat, true), 0);
 addMesh(buckets.poppy.build(geos.poppy, plantMat, true), 0);
 addMesh(buckets.clover.build(geos.clover, plantMat, true), 0);
 addMesh(buckets.umbel.build(geos.umbel, plantMat, true), 0);
 addMesh(buckets.pollen.build(geos.pollen, pollenMat, false), 2);

 const materials = [plantMat, shadowMat, pollenMat];
 const id = options.id !== undefined ? options.id : THREE.MathUtils.generateUUID();
 const growthSpeed = THREE.MathUtils.clamp(options.growthSpeed ?? 1.0, 0.2, 2.5);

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
       this.isGrowing = this.uGrowth.value < 1.0;
     }
   },
   setGrowth(val) {
     this.uGrowth.value = THREE.MathUtils.clamp(val, 0.0, 1.0);
     this.growth = this.uGrowth.value;
     this.isGrowing = this.uGrowth.value < 1.0;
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

// Shared with LightMeadow.js (owner 2026-12-01).
export { MeadowMeshBuilder, MeadowBucket, createMeadowMaterial, createRng, sampleStrokeCurve, convertPalette, getMeadowGeometries };
