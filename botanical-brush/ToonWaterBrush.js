// ToonWaterBrush.js
// Owner 2026-11-27: from the other AI. Paste damage fixed: the grid keys `${ix},${iz}` / `${vx},${vz}` had lost their ${ix}, part.
// Scale-aware cel-shaded procedural water brush (puddles, ponds, streams) for mobile GPUs.
// 2 draw calls (1 sparse SDF water surface + 1 instanced sun-sparkle layer), one small shared picture (light net + lace).
import * as THREE from 'three';

export const TOON_WATER_PALETTES = {
 summerStream: {
   name: 'Summer Stream',
   shallow: '#72ecd8',
   mid: '#2cc8d4',
   deep: '#127fc4',
   foam: '#ffffff',
   wet: '#1d3026'
 },
 ghibliPond: {
   name: 'Ghibli Pond',
   shallow: '#a6fbe6',
   mid: '#36dccc',
   deep: '#1593c4',
   foam: '#ffffff',
   wet: '#1a2e25'
 },
 rainPuddle: {
   name: 'Rain Puddle',
   shallow: '#a6fbe6',
   mid: '#5fd3dc',
   deep: '#3a9fd2',
   foam: '#ffffff',
   wet: '#212b33'
 },
 sunsetLagoon: {
   name: 'Sunset Lagoon',
   shallow: '#f0b889',
   mid: '#4a98c4',
   deep: '#244d8a',
   foam: '#fff7eb',
   wet: '#2e2420'
 },
 crystalSpring: {
   name: 'Crystal Spring',
   shallow: '#7eeedd',
   mid: '#25b6cc',
   deep: '#0e6eb4',
   foam: '#ffffff',
   wet: '#1b302e'
 }
};

export const TOON_WATER_PALETTE_NAMES = Object.keys(TOON_WATER_PALETTES);

// Owner 2026-11-30 ('water needs to move'): water and rain run on their own clock, so they keep moving while the
// plants rest. src/core/botanicalStrokes.ts moves it on.
export const waterClock = { value: 0 };

// ============================================================================
// DETERMINISTIC RNG & 2D ORGANIC NOISE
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

function valueNoise2D(x, z, seed) {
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
 return valueNoise2D(x, z, seed) * 0.65 + valueNoise2D(x * 2.13 + 7.1, z * 2.13 - 4.3, seed + 29) * 0.35;
}

function smin(a, b, k) {
 const h = Math.max(k - Math.abs(a - b), 0.0) / Math.max(1e-5, k);
 return Math.min(a, b) - h * h * k * 0.25;
}

// ============================================================================
// STROKE NORMALIZATION, LOCAL FRAME & SHAPE CLASSIFICATION
// ============================================================================

function normalizePoints(points) {
 const raw = [];
 if (Array.isArray(points)) {
   for (let i = 0; i < points.length; i++) {
     const p = points[i];
     if (p && p.position) {
       raw.push({
         position: new THREE.Vector3(p.position.x, p.position.y, p.position.z),
         normal: new THREE.Vector3(p.normal?.x ?? 0, p.normal?.y ?? 1, p.normal?.z ?? 0).normalize()
       });
     } else if (p && typeof p.x === 'number') {
       raw.push({
         position: new THREE.Vector3(p.x, p.y, p.z),
         normal: new THREE.Vector3(0, 1, 0)
       });
     }
   }
 }
 if (raw.length === 0) {
   raw.push({ position: new THREE.Vector3(0, 0, 0), normal: new THREE.Vector3(0, 1, 0) });
 }

 // Filter near-duplicate consecutive samples
 const clean = [raw[0]];
 for (let i = 1; i < raw.length; i++) {
   if (raw[i].position.distanceToSquared(clean[clean.length - 1].position) > 1e-6) {
     clean.push(raw[i]);
   }
 }

 // Cap segment count for fast O(N) SDF evaluation while preserving curve fidelity
 const maxPts = 56;
 if (clean.length <= maxPts) return clean;

 const resampled = [];
 for (let i = 0; i < maxPts; i++) {
   const f = (i / (maxPts - 1)) * (clean.length - 1);
   const i0 = Math.floor(f);
   const i1 = Math.min(clean.length - 1, i0 + 1);
   const t = f - i0;
   resampled.push({
     position: clean[i0].position.clone().lerp(clean[i1].position, t),
     normal: clean[i0].normal.clone().lerp(clean[i1].normal, t).normalize()
   });
 }
 return resampled;
}

function pointInPolygon2D(px, pz, poly) {
 let inside = false;
 for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
   const xi = poly[i].u;
   const zi = poly[i].v;
   const xj = poly[j].u;
   const zj = poly[j].v;
   const intersect = (zi > pz) !== (zj > pz) && px < ((xj - xi) * (pz - zi)) / (zj - zi + 1e-12) + xi;
   if (intersect) inside = !inside;
 }
 return inside;
}

function buildLocalFrame(pts) {
 const origin = new THREE.Vector3();
 const normal = new THREE.Vector3();
 for (let i = 0; i < pts.length; i++) {
   origin.add(pts[i].position);
   normal.add(pts[i].normal);
 }
 origin.divideScalar(pts.length);
 if (normal.lengthSq() < 1e-5) normal.set(0, 1, 0);
 else normal.normalize();

 // Align local U axis with stroke span so grid lines align naturally with streams
 const axisU = new THREE.Vector3().subVectors(pts[pts.length - 1].position, pts[0].position);
 axisU.addScaledVector(normal, -axisU.dot(normal));
 if (axisU.lengthSq() < 1e-5) {
   const ref = Math.abs(normal.x) < 0.85 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 0, 1);
   axisU.crossVectors(normal, ref);
 }
 axisU.normalize();

 // Right-handed basis: cross(axisU, axisV) == +normal
 const axisV = new THREE.Vector3().crossVectors(normal, axisU).normalize();
 return { origin, axisU, axisV, normal };
}

// ============================================================================
// SPARSE SDF WATER SURFACE GEOMETRY BUILDER
// Vertex attributes:
//   position, normal
//   aWaterData  = (depthMeters, strokeU, flowU, flowV)
//   aWaterLocal = (localU, localV)
// ============================================================================

function buildSparseWaterMesh(pts, baseRadius, options, seedNum, rng, quality) {
 const frame = buildLocalFrame(pts);
 const tmp = new THREE.Vector3();

 // Project points to 2D (u, v) + elevation h along normal
 const poly = [];
 let minU = Infinity, maxU = -Infinity, minV = Infinity, maxV = -Infinity;
 let totalLength = 0;

 for (let i = 0; i < pts.length; i++) {
   tmp.subVectors(pts[i].position, frame.origin);
   const u = tmp.dot(frame.axisU);
   const v = tmp.dot(frame.axisV);
   const h = tmp.dot(frame.normal);
   if (i > 0) {
     totalLength += Math.hypot(u - poly[i - 1].u, v - poly[i - 1].v);
   }
   poly.push({ u, v, h, cumLen: totalLength, normal: pts[i].normal });
   if (u < minU) minU = u;
   if (u > maxU) maxU = u;
   if (v < minV) minV = v;
   if (v > maxV) maxV = v;
 }

 const invLen = totalLength > 1e-4 ? 1 / totalLength : 0;
 for (let i = 0; i < poly.length; i++) {
   poly[i].t = poly[i].cumLen * invLen;
 }

 // Signed shoelace area and loop closure check
 let area2 = 0;
 for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
   area2 += poly[j].u * poly[i].v - poly[i].u * poly[j].v;
 }
 const polyArea = Math.abs(area2) * 0.5;
 const startEndDist = poly.length > 1
   ? Math.hypot(poly[poly.length - 1].u - poly[0].u, poly[poly.length - 1].v - poly[0].v)
   : 0;

 const spanU = maxU - minU;
 const spanV = maxV - minV;
 const bboxDiag = Math.hypot(spanU, spanV);

 let isClosedLoop =
   poly.length >= 6 &&
   totalLength > baseRadius * 3.0 &&
   startEndDist < Math.max(baseRadius * 2.4, totalLength * 0.30) &&
   polyArea > baseRadius * baseRadius * 1.1;

 // Detect compact scribbled/curled pond (lots of stroke packed into a compact footprint)
 const isCompactScribble =
   !isClosedLoop &&
   totalLength > baseRadius * 2.8 &&
   bboxDiag < totalLength * 0.52;

 // Auto-classify water type: 0 = puddle, 1 = pond, 2 = stream
 let waterMode = 2;
 if (options.waterMode === 'puddle') {
   waterMode = 0;
 } else if (options.waterMode === 'pond') {
   waterMode = 1;
 } else if (options.waterMode === 'stream') {
   waterMode = 2;
 } else if (isClosedLoop || isCompactScribble) {
   // Tiny closed loops (< 22 cm diameter) stay puddles; larger ones become ponds
   waterMode = bboxDiag + baseRadius * 2 < 0.34 ? 0 : 1;
 } else if (totalLength < baseRadius * 1.9 || baseRadius < 0.11) {
   waterMode = 0;
 } else {
   waterMode = 2;
 }

 // Owner 2026-11-30, the app's Water row. Lake: the drawn shape is filled (an open curve is closed for you); a tap or
 // a straight line makes a wider body. Puddle: a drawn line becomes several small separate pools along it.
 const forcedLake = options.waterMode === 'pond';
 let puddleCount = 0;
 if (forcedLake) {
   if (poly.length >= 3 && polyArea > baseRadius * baseRadius * 1.1) isClosedLoop = true;
   else baseRadius *= totalLength < baseRadius * 2.8 ? 2.2 : 1.8;
 } else if (options.waterMode === 'puddle') {
   isClosedLoop = false;
   if (totalLength > baseRadius * 2.8) {
     puddleCount = Math.max(2, Math.round(totalLength / (baseRadius * 2.6)));
     baseRadius *= 0.85;
   }
 }

 // Build capsule segments (close the loop seamlessly if it's a near-closed pond ring)
 const segments = [];
 for (let i = 0; i < poly.length - 1; i++) {
   const a = poly[i];
   const b = poly[i + 1];
   const du = b.u - a.u;
   const dv = b.v - a.v;
   const len = Math.hypot(du, dv);
   if (len < 1e-5) continue;
   segments.push({
     au: a.u, av: a.v, ah: a.h, at: a.t,
     bu: b.u, bv: b.v, bh: b.h, bt: b.t,
     du, dv, lenSq: len * len,
     tx: du / len, tz: dv / len
   });
 }
 if (isClosedLoop && startEndDist > 1e-4 && (forcedLake || startEndDist < baseRadius * 2.8)) {
   const a = poly[poly.length - 1];
   const b = poly[0];
   const du = b.u - a.u;
   const dv = b.v - a.v;
   const len = Math.hypot(du, dv);
   segments.push({
     au: a.u, av: a.v, ah: a.h, at: 1.0,
     bu: b.u, bv: b.v, bh: b.h, bt: 1.0,
     du, dv, lenSq: len * len,
     tx: du / len, tz: dv / len
   });
 }

 // Satellite puddle droplets (gives puddles and pond coves natural splashed micro-pools)
 const droplets = [];
 const dropCount = waterMode === 0 ? 3 + Math.floor(rng() * 3) : waterMode === 1 ? 2 + Math.floor(rng() * 2) : 1 + Math.floor(rng() * 2);
 for (let d = 0; d < dropCount; d++) {
   const anchor = poly[Math.floor(rng() * poly.length)];
   const ang = rng() * Math.PI * 2;
   const isDetached = waterMode === 0 && d >= 2 && rng() < 0.65;
   const dist = baseRadius * (isDetached ? 1.08 + rng() * 0.42 : 0.62 + rng() * 0.48);
   const r = baseRadius * (isDetached ? 0.16 + rng() * 0.16 : 0.28 + rng() * 0.24);
   droplets.push({
     u: anchor.u + Math.cos(ang) * dist,
     v: anchor.v + Math.sin(ang) * dist,
     h: anchor.h,
     r,
     t: anchor.t
   });
 }

 // Organic edge wobble parameters scaled proportionally to water width
 const edgeFreq = 1.5 / Math.max(0.08, baseRadius);
 const edgeAmp = baseRadius * (waterMode === 0 ? 0.16 : 0.13);
 const wetMargin = THREE.MathUtils.clamp(baseRadius * 0.10, 0.010, 0.035);
 const padRadius = baseRadius * 1.32 + edgeAmp + wetMargin;

 // Choose adaptive sparse cell size to stay well within S6 Lite triangle budget
 const maxCells = quality < 0.9 ? 2600 : 4200;
 let cellSize = Math.max(0.012, baseRadius * (quality < 0.9 ? 0.16 : 0.115));
 const estArea = (totalLength * padRadius * 2.1) + Math.PI * padRadius * padRadius + (isClosedLoop ? polyArea : 0);
 const estCells = estArea / (cellSize * cellSize);
 if (estCells > maxCells) {
   cellSize *= Math.sqrt(estCells / maxCells);
 }

 // Stamp active grid cells into a sparse set
 const activeCells = new Set();
 const stampBox = (u0, v0, u1, v1, pad) => {
   const ix0 = Math.floor((Math.min(u0, u1) - pad) / cellSize);
   const ix1 = Math.floor((Math.max(u0, u1) + pad) / cellSize);
   const iz0 = Math.floor((Math.min(v0, v1) - pad) / cellSize);
   const iz1 = Math.floor((Math.max(v0, v1) + pad) / cellSize);
   for (let ix = ix0; ix <= ix1; ix++) {
     for (let iz = iz0; iz <= iz1; iz++) {
       activeCells.add(`${ix},${iz}`);
     }
   }
 };

 if (segments.length === 0) {
   stampBox(poly[0].u, poly[0].v, poly[0].u, poly[0].v, padRadius);
 } else {
   for (let i = 0; i < segments.length; i++) {
     const seg = segments[i];
     stampBox(seg.au, seg.av, seg.bu, seg.bv, padRadius);
   }
 }

 for (let d = 0; d < droplets.length; d++) {
   const dr = droplets[d];
   stampBox(dr.u, dr.v, dr.u, dr.v, dr.r + wetMargin + edgeAmp * 0.5);
 }

 // Fill interior cells for closed pond loops
 if (isClosedLoop) {
   const ix0 = Math.floor(minU / cellSize);
   const ix1 = Math.floor(maxU / cellSize);
   const iz0 = Math.floor(minV / cellSize);
   const iz1 = Math.floor(maxV / cellSize);
   for (let ix = ix0; ix <= ix1; ix++) {
     const cu = (ix + 0.5) * cellSize;
     for (let iz = iz0; iz <= iz1; iz++) {
       const cv = (iz + 0.5) * cellSize;
       if (pointInPolygon2D(cu, cv, poly)) {
         activeCells.add(`${ix},${iz}`);
       }
     }
   }
 }

 // Exact SDF + flow + surface height evaluation at any 2D grid vertex (u, v)
 const evalVertex = (u, v) => {
   let minSegDist = Infinity;
   let bestT = 0.5;
   let flowU = 1.0;
   let flowV = 0.0;
   let bestH = poly[0].h;
   let localWidthMul = 1.0;

   if (segments.length === 0) {
     minSegDist = Math.hypot(u - poly[0].u, v - poly[0].v);
     bestT = 0.0;
     bestH = poly[0].h;
   } else {
     let hSum = 0;
     let wSum = 0;
     for (let i = 0; i < segments.length; i++) {
       const seg = segments[i];
       const pu = u - seg.au;
       const pv = v - seg.av;
       const proj = THREE.MathUtils.clamp((pu * seg.du + pv * seg.dv) / seg.lenSq, 0, 1);
       const cu = seg.au + seg.du * proj;
       const cv = seg.av + seg.dv * proj;
       const dist = Math.hypot(u - cu, v - cv);
       const h = seg.ah + (seg.bh - seg.ah) * proj;

       const w = 1 / (dist * dist + 0.015);
       hSum += h * w;
       wSum += w;

       if (dist < minSegDist) {
         minSegDist = dist;
         bestT = seg.at + (seg.bt - seg.at) * proj;
         flowU = seg.tx;
         flowV = seg.tz;
         bestH = h;
       }
     }
     if (wSum > 0) bestH = hSum / wSum;
   }

   // Gentle organic width swell/taper along open streams (rounded natural pools at head & tail)
   if (waterMode === 2) {
     const endEase = 0.72 + 0.28 * Math.sin(bestT * Math.PI);
     const swell = 0.86 + 0.26 * Math.sin(bestT * Math.PI * 3.0 + seedNum * 0.7);
     localWidthMul = endEase * swell;
   } else if (puddleCount > 0) {
     const at = bestT * (puddleCount - 1); // a pool on each end and evenly between
     const nearest = Math.round(at);
     const size = 0.85 + 0.3 * Math.abs(Math.sin(nearest * 2.7 + seedNum * 0.37));
     localWidthMul = size * (1.0 - 9.0 * (at - nearest) * (at - nearest)); // below 0 between pools = dry
   }

   const rLocal = baseRadius * localWidthMul;
   let sdf;
   if (isClosedLoop && pointInPolygon2D(u, v, poly)) {
     // Negative inside the pond, continuously matching -rLocal right on the drawn curve
     sdf = -(minSegDist + rLocal);
   } else {
     sdf = minSegDist - rLocal;
   }

   // Smooth-union nearby puddle droplets / shore coves
   const blendK = baseRadius * 0.24;
   for (let d = 0; d < droplets.length; d++) {
     const dr = droplets[d];
     const dd = Math.hypot(u - dr.u, v - dr.v) - dr.r;
     sdf = smin(sdf, dd, blendK);
   }

   // Irregular organic shoreline contour noise (strongest near shoreline, damped deep inside)
   const shoreMask = Math.exp(-Math.max(0, -sdf) / Math.max(0.06, baseRadius * 0.85));
   const nVal = fbm2D(u * edgeFreq + 3.7, v * edgeFreq - 2.1, seedNum + 53) - 0.5;
   sdf += nVal * 2.0 * edgeAmp * (0.35 + 0.65 * shoreMask);

   // Positive inside water (depth in meters), negative outside in wet rim
   const depthMeters = -sdf;
   return { depthMeters, strokeU: bestT, flowU, flowV, h: bestH };
 };

 // Deduplicate vertices and emit only cells overlapping the water or wet rim
 const vertMap = new Map();
 const positions = [];
 const normals = [];
 const waterData = [];
 const waterLocal = [];
 const indices = [];
 const interiorSamples = [];

 let maxDepth = 0.001;

 const getVertIndex = (vx, vz) => {
   const key = `${vx},${vz}`;
   const existing = vertMap.get(key);
   if (existing !== undefined) return existing;

   const u = vx * cellSize;
   const v = vz * cellSize;
   const ev = evalVertex(u, v);
   if (ev.depthMeters > maxDepth) maxDepth = ev.depthMeters;

   // One flat height just above the surface: where strokes overlap, only the distance from the shore decides (see the shader).
   const lift = 0.0028;
   const wx = frame.origin.x + frame.axisU.x * u + frame.axisV.x * v + frame.normal.x * (ev.h + lift);
   const wy = frame.origin.y + frame.axisU.y * u + frame.axisV.y * v + frame.normal.y * (ev.h + lift);
   const wz = frame.origin.z + frame.axisU.z * u + frame.axisV.z * v + frame.normal.z * (ev.h + lift);

   const idx = positions.length / 3;
   positions.push(wx, wy, wz);
   normals.push(frame.normal.x, frame.normal.y, frame.normal.z);
   waterData.push(ev.depthMeters, ev.strokeU, ev.flowU, ev.flowV);
   waterLocal.push(u, v);

   if (ev.depthMeters > Math.min(0.03, baseRadius * 0.22)) {
     interiorSamples.push({
       wx, wy, wz,
       strokeU: ev.strokeU,
       depth: ev.depthMeters,
       flowU: ev.flowU,
       flowV: ev.flowV
     });
   }

   vertMap.set(key, idx);
   return idx;
 };

 const marginCheck = -(wetMargin + cellSize * 0.75);
 for (const cellKey of activeCells) {
   const comma = cellKey.indexOf(',');
   const ix = parseInt(cellKey.slice(0, comma), 10);
   const iz = parseInt(cellKey.slice(comma + 1), 10);

   const i00 = getVertIndex(ix, iz);
   const i10 = getVertIndex(ix + 1, iz);
   const i11 = getVertIndex(ix + 1, iz + 1);
   const i01 = getVertIndex(ix, iz + 1);

   const d00 = waterData[i00 * 4];
   const d10 = waterData[i10 * 4];
   const d11 = waterData[i11 * 4];
   const d01 = waterData[i01 * 4];

   if (d00 < marginCheck && d10 < marginCheck && d11 < marginCheck && d01 < marginCheck) {
     continue;
   }

   // Counter-clockwise winding viewed from +normal (axisU x axisV == +normal)
   indices.push(i00, i10, i11, i00, i11, i01);
 }

 const geometry = new THREE.BufferGeometry();
 geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
 geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
 geometry.setAttribute('aWaterData', new THREE.Float32BufferAttribute(waterData, 4));
 geometry.setAttribute('aWaterLocal', new THREE.Float32BufferAttribute(waterLocal, 2));
 geometry.setIndex(indices);
 geometry.computeBoundingSphere();

 // The Bank brush asks where this water is: how far inside the shore a point is (below 0 = dry land) and how far above it.
 const sample = (p) => {
   const d = new THREE.Vector3().subVectors(p, frame.origin);
   const ev = evalVertex(d.dot(frame.axisU), d.dot(frame.axisV));
   return { depth: ev.depthMeters, above: d.dot(frame.normal) - ev.h };
 };

 return {
   geometry,
   sample,
   frame,
   waterMode,
   maxDepth,
   wetMargin,
   interiorSamples
 };
}

// ============================================================================
// CEL-TOON SPARKLE GLINT GEOMETRY (4-POINT ANIME STAR DIAMOND, 4 TRIS)
// ============================================================================

let _sparkleGeoCache = null;

function getSparkleGeometry() {
 if (_sparkleGeoCache) return _sparkleGeoCache;
 const g = new THREE.BufferGeometry();
 // Crisp anime 4-point diamond glint lying flat in XZ plane
 // Owner 2026-11-27: a small flat lens (toon water dash) instead of the 4-point star.
 const pos = [0, 0, 0];
 const N = 10;
 for (let i = 0; i < N; i++) { const a = (i / N) * Math.PI * 2; pos.push(Math.cos(a), 0, Math.sin(a) * 0.22); }
 g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
 const idx = [];
 for (let i = 0; i < N; i++) idx.push(0, 1 + ((i + 1) % N), 1 + i);
 g.setIndex(idx);
 _sparkleGeoCache = g;
 return g;
}

// ============================================================================
// LIGHT NET + LACE PICTURE, copied from Super Water Toon (toon/js/toon-net.js).
// One small seamless picture, made once and shared by every water stroke.
// ============================================================================

function cellLayer(n, seed) {
  let s = seed;
  const rnd = () => (s = (s*16807) % 2147483647)/2147483647;
  const pts = [];
  for (let j = 0; j < n*n; j++) pts.push([0.15 + 0.7*rnd(), 0.15 + 0.7*rnd()]);
  return (x, y) => {
    const ci = Math.floor(x*n), cj = Math.floor(y*n);
    let d1 = 9, d2 = 9, d3 = 9;
    for (let dj = -2; dj <= 2; dj++) for (let di = -2; di <= 2; di++) {
      const ii = ((ci + di) % n + n) % n, jj = ((cj + dj) % n + n) % n, q = pts[jj*n + ii];   // wrapped = seamless
      const dx = x*n - (ci + di + q[0]), dy = y*n - (cj + dj + q[1]);
      const d = Math.sqrt(dx*dx + dy*dy);
      if (d < d1) { d3 = d2; d2 = d1; d1 = d; } else if (d < d2) { d3 = d2; d2 = d; } else if (d < d3) d3 = d;
    }
    return [d2 - d1, d3 - d1, d1];
  };
}

function createNetTexture(size = 256) {
  const big = cellLayer(8, 11), small = cellLayer(20, 29);
  const data = new Uint8Array(size*size*4);
  const c = v => Math.round(THREE.MathUtils.clamp(v, 0, 1)*255);
  // bend the picture with waves that repeat exactly across the tile, so the cell edges come out
  // curvy (painted light net), not straight like cracked glass
  const T = Math.PI*2;
  const bendX = (u, v) => 0.022*Math.sin(T*(3*u + 2*v) + 1.3) + 0.012*Math.sin(T*(7*u - 5*v) + 4.1) + 0.006*Math.sin(T*(13*u + 11*v));
  const bendY = (u, v) => 0.022*Math.sin(T*(-2*u + 3*v) + 2.2) + 0.012*Math.sin(T*(5*u + 7*v) + 0.7) + 0.006*Math.sin(T*(11*u - 13*v) + 3.0);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const u0 = (x + 0.5)/size, v0 = (y + 0.5)/size;
    const u = u0 + bendX(u0, v0), v = v0 + bendY(u0, v0);
    const b = big(u, v), s = small(u0 + bendX(v0, u0)*0.6, v0 + bendY(v0, u0)*0.6), k = (y*size + x)*4;
    data[k] = c(b[0]*2); data[k + 1] = c(b[1]*2); data[k + 2] = c(s[0]*2); data[k + 3] = c(b[2]*1.4);
  }
  const tex = new THREE.DataTexture(data, size, size);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter; tex.minFilter = THREE.LinearMipmapLinearFilter; tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

let _netTexture = null;
const netTexture = () => (_netTexture ??= createNetTexture());

export const waterNetTexture = () => netTexture();

// Shared with RainBrush.js, so rain puddles carry the same light net and lace.
export const WATER_NET_GLSL = /* glsl */`
uniform sampler2D tNet;
float wHash(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
float wNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(wHash(i), wHash(i + vec2(1.0, 0.0)), f.x), mix(wHash(i + vec2(0.0, 1.0)), wHash(i + vec2(1.0, 1.0)), f.x), f.y);
}
float aaStep(float edge, float x){ float w = max(fwidth(x), 1e-4); return smoothstep(edge - w, edge + w, x); }
// net picture at p (metres), cell size in metres, lines pushed about by slow noise so they wobble
vec4 netAt(vec2 p, float cell, float t){
  vec2 q = p/cell;
  q += (vec2(wNoise(q*0.4 + vec2(t*0.11, 0.0)), wNoise(q*0.4 + vec2(5.2, -t*0.09))) - 0.5)*0.7
     + (vec2(wNoise(q*1.3 + vec2(1.7, t*0.2)), wNoise(q*1.3 + vec2(-t*0.17, 8.1))) - 0.5)*0.3;   // two sizes of wobble: curvy lines
  return texture2D(tNet, q/8.0);
}
// the light net: thin bright lines joining into cells, round blobs where they meet; 0..1
float lightNet(vec2 p, float cell, float t, float width){
  vec4 n = netAt(p, cell, t);
  width *= 0.55 + 0.9*wNoise(p/cell*0.7 + 2.0);   // lines thicker in places, thinner in others
  float line = 1.0 - aaStep(width, n.r);
  float blob = 1.0 - aaStep(width*2.2, n.g);
  float fade = 1.0 - smoothstep(0.14, 0.42, fwidth(n.r));   // too small on screen: fade out, no shimmer
  return max(line, blob)*fade;
}
// lacy foam: amount 0..1 thickens the net lines until the holes close (1 = solid white)
// (n = netAt(p, 1.6, t*0.5), fine = foamFine(p, n): worked out once when foam and rim both need them)
float foamFine(vec2 p, vec4 n){ return texture2D(tNet, p/(0.55*20.0) + n.ba*0.05).b; }
float foamLaceAt(vec4 n, float fine, float amount){
  if (amount < 0.02) return 0.0;
  float a = clamp(amount, 0.0, 1.0);
  float big = 1.0 - aaStep(a*0.62 + 0.02, n.r);
  float small = (1.0 - aaStep(a*0.5, fine))*smoothstep(0.45, 0.75, a);   // fine lace only in thick foam (no lone dots)
  return max(big, small)*smoothstep(0.02, 0.12, amount);
}
float foamLace(vec2 p, float amount, float t){
  if (amount < 0.02) return 0.0;
  vec4 n = netAt(p, 1.6, t*0.5);
  return foamLaceAt(n, foamFine(p, n), amount);
}
// round bumps along a foam edge (0..1, rounded tops): makes the edge scalloped
float scallop(vec2 p, float cell){ return 1.0 - texture2D(tNet, p/(cell*8.0)).a; }
`;

// ============================================================================
// CEL-TOON WATER SHADER (SCALE-ACCURATE DEPTH, FOAM, CAUSTICS, PUDDLE MIRROR)
// ============================================================================

function createToonWaterMaterial(sharedUniforms, growthUniform, config) {
 const { palette, waterMode, maxDepth, wetMargin, brushRadius } = config;
 return new THREE.ShaderMaterial({
   uniforms: {
     uTime: waterClock,
     uWindDir: sharedUniforms.uWindDir,
     uWindStrength: sharedUniforms.uWindStrength,
     uSunDirection: sharedUniforms.uSunDirection,
     uSunColor: sharedUniforms.uSunColor,
     uSkyColor: sharedUniforms.uSkyColor,
     uGrowth: growthUniform,
     uWaterMode: { value: waterMode },       // 0 = puddle, 1 = pond, 2 = stream
     uMaxDepth: { value: maxDepth },         // max physical distance from shore (m)
     uWetMargin: { value: wetMargin },       // wet edge width (m)
     tNet: { value: netTexture() },
     // Set by brush size only, so strokes of one size share one pattern and join without a seam.
     uCell: { value: THREE.MathUtils.clamp(brushRadius * 0.42, 0.012, 0.16) }, // one mesh of the light net, metres
     uDeepRef: { value: brushRadius * 0.6 },                                   // how fast it deepens from the shore
     uColShallow: { value: new THREE.Color(palette.shallow) },
     uColMid: { value: new THREE.Color(palette.mid) },
     uColDeep: { value: new THREE.Color(palette.deep) },
     uColFoam: { value: new THREE.Color(palette.foam) },
     uColWet: { value: new THREE.Color(palette.wet) }
   },
   precision: 'highp', // both halves: the app draws in mediump, one half alone would not link
   transparent: true,
   depthWrite: false,
   side: THREE.DoubleSide,
   vertexShader: /* glsl */ `
     attribute vec4 aWaterData;  // x: depthMeters, y: strokeU, z: flowU, w: flowV

     varying vec4 vWaterData;
     varying vec2 vPlane;   // metres on the surface, the same for every stroke lying on it
     varying vec3 vViewPos;

     void main() {
       vec4 worldPos = modelMatrix * vec4(position, 1.0);
       vec3 n = normalize(mat3(modelMatrix) * normal);
       vec3 axisA = normalize(cross(n, abs(n.y) > 0.7 ? vec3(0.0, 0.0, -1.0) : vec3(0.0, 1.0, 0.0)));
       vPlane = vec2(dot(worldPos.xyz, axisA), dot(worldPos.xyz, cross(n, axisA)));
       vWaterData = aWaterData;
       vec4 viewPos = viewMatrix * worldPos;
       vViewPos = viewPos.xyz;
       gl_Position = projectionMatrix * viewPos;
     }
   `,
   fragmentShader: /* glsl */ `
     uniform float uTime;
     uniform vec3 uWindDir;
     uniform float uWindStrength;
     uniform float uGrowth;
     uniform float uWaterMode;
     uniform float uMaxDepth;
     uniform float uWetMargin;
     uniform float uCell;
     uniform float uDeepRef;
     uniform mat4 projectionMatrix;
     uniform vec3 uColShallow;
     uniform vec3 uColMid;
     uniform vec3 uColDeep;
     uniform vec3 uColFoam;

     varying vec4 vWaterData;
     varying vec2 vPlane;
     varying vec3 vViewPos;

     ${WATER_NET_GLSL}

     // Owner 2026-11-30: the Super Water Toon look (its colours, light net and lace foam) at brush scale.
     void main() {
       float depthM = vWaterData.x;
       float strokeU = vWaterData.y;

       // Pour / spread growth along the stroke and outward from the core.
       float startW = strokeU * 0.55;
       float endW = min(1.0, startW + 0.45);
       float localG = clamp((uGrowth - startW) / max(0.001, endW - startW), 0.0, 1.0);
       localG = localG * localG * (3.0 - 2.0 * localG);
       if (localG <= 0.002) discard;
       float d = depthM - (1.0 - localG) * (uMaxDepth + uWetMargin * 1.2);
       float cell = uCell;
       // The shore laps gently in and out.
       d += (wNoise(vPlane / cell * 0.9 + vec2(uTime * 0.55, -uTime * 0.4)) - 0.5) * cell * 0.16;

       float aa = max(fwidth(d), 0.0002);
       float inside = smoothstep(-aa, aa, d);
       if (inside <= 0.01) discard;

       float puddle = 1.0 - smoothstep(0.0, 0.5, uWaterMode);
       // Owner 2026-11-30 ('if we draw over, it merges'): where strokes overlap, the one furthest from its own shore
       // wins the pixel. A first, colourless pass writes that into the depth buffer (a hair toward the eye), so the
       // overlap is painted once and the white edge only runs round the outside of the joined water.
       float colourDepth = max(d, 0.0) * mix(1.0, 0.55, puddle); // puddles stay paler
       float toEye = 0.004 + 0.014 * (1.0 - exp(-colourDepth / (cell * 2.5)));
       #ifndef WATER_DEPTH_ONLY
         toEye += 0.00012; // the painting pass only just beats its own depth pass
       #endif
       vec4 clip = projectionMatrix * vec4(vViewPos.xy, vViewPos.z + toEye, 1.0);
       gl_FragDepth = 0.5 * clip.z / clip.w + 0.5;
       #ifdef WATER_DEPTH_ONLY
         gl_FragColor = vec4(0.0);
       #else

       float t = uTime * (1.2 + 0.8 * uWindStrength);
       vec2 p = vPlane - uWindDir.xz * 0.45 * cell * t;

       // 1. Pale aqua at the shore, turquoise, deep blue: a painted gradient with a slow wobble.
       float depth01 = clamp(1.0 - exp(-colourDepth / uDeepRef) + (wNoise(p / cell * 0.5) - 0.5) * 0.12, 0.0, 1.0);
       vec3 col = mix(uColShallow, uColMid, smoothstep(0.05, 0.45, depth01));
       col = mix(col, uColDeep, smoothstep(0.35, 0.95, depth01) * 0.92);

       // 2. Big soft rounded light patches drifting over the deep part.
       float patchK = smoothstep(0.75, 0.25, netAt(p + vec2(t * 0.1, t * 0.04) * cell, cell * 3.2, t * 0.4).a);
       col *= mix(1.0, mix(0.93, 1.09, patchK), smoothstep(0.2, 0.7, depth01));

       // 3. The light net, in drifting patches, softer as it deepens.
       float netK = mix(0.75, 0.42, depth01) * smoothstep(0.15, 0.6, wNoise(p / cell * 0.45 + vec2(t * 0.06, 0.0)) * 0.7 + wNoise(p / cell * 1.3) * 0.3);
       col = mix(col, mix(col, vec3(0.92, 1.0, 0.98), 0.8), lightNet(p, cell, t, 0.085) * netK);

       // 4. Lace foam: a thin white rim with a scalloped inner edge, and lace bands rolling in to the shore.
       float foamW = cell * 0.5;
       float sd = d / max(foamW, 1e-4);
       float bumps = scallop(vPlane, cell * 0.4) + wNoise(vPlane / cell * 1.1 + vec2(t * 0.15, 0.0)) * 0.5;
       float rim = 1.0 - aaStep((0.10 + 0.34 * bumps) * mix(1.0, 0.55, puddle), sd); // thinner on small puddles
       float ph = fract(sd * 0.28 + t * 0.24 + wNoise(vPlane / cell * 0.5) * 0.7);
       float band = smoothstep(0.55, 0.9, ph) * (1.0 - smoothstep(0.93, 1.0, ph)) * (1.0 - smoothstep(1.2, 3.6, sd));
       float pieces = smoothstep(0.3, 0.6, wNoise(vPlane / cell * 0.7 + vec2(t * 0.05, 3.0)));
       float amt = max(0.5 * (1.0 - smoothstep(0.1, 1.7, sd)), band * 0.5) * mix(0.35, 1.0, pieces);
       // loose lace out on the water
       amt = max(amt, smoothstep(0.64, 0.86, wNoise(p / cell * 0.55 + vec2(t * 0.05, 7.0))) * 0.34 * smoothstep(0.35, 0.7, depth01));
       vec4 laceN = netAt(p, cell * 0.62, t * 0.5);
       float laceSee = 1.0 - smoothstep(0.3, 0.7, fwidth(laceN.r));   // far off: fade, no shimmer
       float lace = foamLaceAt(laceN, 1.0, amt) * laceSee;
       float under = foamLaceAt(laceN, 1.0, amt * 1.35) * laceSee;
       col = mix(col, mix(col, uColFoam, 0.4), under);
       col = mix(col, mix(mix(col, uColFoam, 0.82), uColFoam, smoothstep(0.3, 0.6, amt)), lace);
       col = mix(col, uColFoam, rim);

       // The shallows are see-through, foam is solid.
       float alpha = mix(0.72, 0.97, smoothstep(0.0, 0.4, depth01));
       alpha = max(alpha, max(lace, rim));
       gl_FragColor = vec4(col, alpha * inside * smoothstep(0.0, 0.3, localG));
       #include <colorspace_fragment>
       #endif
     }
   `
 });
}

function createSparkleMaterial(sharedUniforms, growthUniform, foamHex, isStream) {
 return new THREE.ShaderMaterial({
   uniforms: {
     uTime: sharedUniforms.uTime,
     uSunColor: sharedUniforms.uSunColor,
     uGrowth: growthUniform,
     uFoamColor: { value: new THREE.Color(foamHex) },
     uIsStream: { value: isStream ? 1.0 : 0.0 }
   },
   transparent: true,
   depthWrite: false,
   side: THREE.DoubleSide,
   vertexShader: /* glsl */ `
     attribute vec4 aSparkleMeta; // x: startW, y: phase, z: flowU, w: flowV
     uniform float uTime;
     uniform float uGrowth;
     uniform float uIsStream;

     varying float vTwinkle;

     void main() {
       float startW = aSparkleMeta.x;
       float phase = aSparkleMeta.y;
       float g = smoothstep(startW, min(1.0, startW + 0.30), uGrowth);

       // Crisp periodic anime twinkle pulse
       float wave = sin(uTime * 3.2 + phase * 6.28318);
       float pulse = smoothstep(0.25, 0.92, wave) * g;
       vTwinkle = pulse;

       if (pulse <= 0.01) {
         gl_Position = vec4(0.0, 0.0, 2.0, 1.0);
         return;
       }

       // Subtle downstream drift on streams
       float drift = uIsStream > 0.5 ? (fract(uTime * 0.25 + phase) - 0.5) * 0.08 : 0.0;
       vec3 localP = position * (0.45 + 0.65 * pulse);
       vec4 worldPos = modelMatrix * (instanceMatrix * vec4(localP, 1.0));
       worldPos.x += aSparkleMeta.z * drift;
       worldPos.z += aSparkleMeta.w * drift;

       gl_Position = projectionMatrix * viewMatrix * worldPos;
     }
   `,
   fragmentShader: /* glsl */ `
     precision highp float;
     uniform vec3 uSunColor;
     uniform vec3 uFoamColor;
     varying float vTwinkle;

     void main() {
       if (vTwinkle <= 0.01) discard;
       vec3 col = mix(uFoamColor, uSunColor * 1.25, 0.45);
       gl_FragColor = vec4(col, vTwinkle * 0.92);
       #include <colorspace_fragment>
     }
   `
 });
}

// ============================================================================
// PUBLIC API — paintToonWater(system, points, options)
// ============================================================================

function resolvePalette(paletteOpt) {
 if (typeof paletteOpt === 'string') {
   if (TOON_WATER_PALETTES[paletteOpt]) return TOON_WATER_PALETTES[paletteOpt];
   const lower = paletteOpt.toLowerCase();
   for (const k of TOON_WATER_PALETTE_NAMES) {
     if (TOON_WATER_PALETTES[k].name.toLowerCase() === lower) return TOON_WATER_PALETTES[k];
   }
 }
 if (typeof paletteOpt === 'number') {
   return TOON_WATER_PALETTES[TOON_WATER_PALETTE_NAMES[Math.abs(Math.floor(paletteOpt)) % TOON_WATER_PALETTE_NAMES.length]];
 }
 // Every water takes the same colours unless one is asked for, so strokes drawn over each other join as one.
 return TOON_WATER_PALETTES.summerStream;
}

export function paintToonWater(system, points, options = {}) {
 const seedNum = typeof options.seed === 'number'
   ? Math.floor(options.seed)
   : Math.floor(Math.random() * 2147483647);
 const rng = createRng(seedNum);

 // Normalize size: supports multiplier (1.0 from botanicalStrokes.ts) and raw world size (0.05)
 const rawSize = typeof options.size === 'number' && options.size > 0 ? options.size : 1.0;
 const scaleMul = rawSize < 0.25 ? rawSize / 0.05 : rawSize;
 const baseRadius = 0.24 * scaleMul; // ~48 cm wide stream at default size 1.0; shrinks cleanly for small puddles
 const quality = system?.qualityScale ?? 1.0;
 const density = THREE.MathUtils.clamp((options.density ?? 1.0) * quality, 0.35, 2.0);

 const cleanPts = normalizePoints(points);
 const built = buildSparseWaterMesh(cleanPts, baseRadius, options, seedNum, rng, quality);
 const palette = resolvePalette(options.palette);

 const fallbackUniforms = {
   uTime: { value: 0 },
   uWindDir: { value: new THREE.Vector3(0.94, 0, 0.34).normalize() },
   uWindStrength: { value: 0.45 },
   uSunDirection: { value: new THREE.Vector3(0.55, 0.85, 0.45).normalize() },
   uSunColor: { value: new THREE.Color('#ffecd0') },
   uSkyColor: { value: new THREE.Color('#d8eefc') }
 };
 const sharedUniforms = system?.sharedUniforms || fallbackUniforms;
 const uGrowth = { value: THREE.MathUtils.clamp(options.initialGrowth ?? 0.0, 0, 1) };

 const waterMat = createToonWaterMaterial(sharedUniforms, uGrowth, {
   palette,
   waterMode: built.waterMode,
   maxDepth: built.maxDepth,
   wetMargin: built.wetMargin,
   brushRadius: baseRadius
 });
 // The colourless first pass of the same water: it only marks which stroke owns each overlapping pixel.
 const depthMat = new THREE.ShaderMaterial({
   uniforms: waterMat.uniforms,
   vertexShader: waterMat.vertexShader,
   fragmentShader: waterMat.fragmentShader,
   defines: { WATER_DEPTH_ONLY: '' },
   precision: 'highp',
   transparent: true, // so it runs after the solid things, right before the painting pass
   colorWrite: false,
   depthWrite: true,
   side: THREE.DoubleSide
 });

 const group = new THREE.Group();
 const meshes = [];
 const materials = [waterMat, depthMat];

 const waterMesh = new THREE.Mesh(built.geometry, waterMat);
 waterMesh.frustumCulled = false;
 waterMesh.renderOrder = 1;
 group.add(waterMesh);
 meshes.push(waterMesh);
 const depthMesh = new THREE.Mesh(built.geometry, depthMat);
 depthMesh.frustumCulled = false;
 depthMesh.renderOrder = 0.9; // every stroke's depth pass before any stroke's paint
 group.add(depthMesh);
 meshes.push(depthMesh);

 // Lightweight instanced cel sun-sparkles floating just above the water surface
 const maxSparkles = Math.min(
   built.interiorSamples.length,
   Math.max(4, Math.round((built.waterMode === 0 ? 7 : 24) * density))
 );

 // Owner 2026-11-27: glints off (seen from the side they turned into thin lines); options.glints === true brings them back.
 if (options.glints === true && maxSparkles > 0 && built.interiorSamples.length > 0) {
   const spGeo = getSparkleGeometry().clone();
   const spMat = createSparkleMaterial(sharedUniforms, uGrowth, palette.foam, built.waterMode === 2);
   const spMesh = new THREE.InstancedMesh(spGeo, spMat, maxSparkles);
   spMesh.frustumCulled = false;
   spMesh.renderOrder = 2;

   const metaArr = new Float32Array(maxSparkles * 4);
   const mat = new THREE.Matrix4();
   const pos = new THREE.Vector3();
   const quat = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), built.frame.normal);
   const yawQ = new THREE.Quaternion();
   const scaleV = new THREE.Vector3();
   const nOff = built.frame.normal.clone().multiplyScalar(0.005);

   const stride = Math.max(1, Math.floor(built.interiorSamples.length / maxSparkles));
   for (let i = 0; i < maxSparkles; i++) {
     const pickIdx = (i * stride + Math.floor(rng() * stride)) % built.interiorSamples.length;
     const smp = built.interiorSamples[pickIdx];
     pos.set(smp.wx, smp.wy, smp.wz).add(nOff);

     const spSize = THREE.MathUtils.clamp(baseRadius * (0.10 + rng() * 0.10), 0.010, 0.05);
     yawQ.setFromAxisAngle(new THREE.Vector3(0, 1, 0), (rng() - 0.5) * 0.5);
     const qFinal = quat.clone().multiply(yawQ);
     scaleV.set(spSize, spSize, spSize);
     mat.compose(pos, qFinal, scaleV);
     spMesh.setMatrixAt(i, mat);

     // Project 2D local flow back to world X/Z for subtle stream sparkle drift
     const worldFlowX = built.frame.axisU.x * smp.flowU + built.frame.axisV.x * smp.flowV;
     const worldFlowZ = built.frame.axisU.z * smp.flowU + built.frame.axisV.z * smp.flowV;

     metaArr[i * 4 + 0] = smp.strokeU * 0.55;
     metaArr[i * 4 + 1] = rng();
     metaArr[i * 4 + 2] = worldFlowX;
     metaArr[i * 4 + 3] = worldFlowZ;
   }

   spMesh.instanceMatrix.needsUpdate = true;
   spGeo.setAttribute('aSparkleMeta', new THREE.InstancedBufferAttribute(metaArr, 4));
   group.add(spMesh);
   meshes.push(spMesh);
   materials.push(spMat);
 }

 const id = options.id !== undefined ? options.id : THREE.MathUtils.generateUUID();
 const growthSpeed = THREE.MathUtils.clamp(options.growthSpeed ?? 1.0, 0.2, 2.5);

 const strokeRecord = {
   id,
   type: 'toon_water',
   sample: built.sample,
   bounds: built.geometry.boundingSphere,
   waterMode: built.waterMode === 0 ? 'puddle' : built.waterMode === 1 ? 'pond' : 'stream',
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
       this.uGrowth.value = Math.min(1.0, this.uGrowth.value + dt * 0.72 * this.growthSpeed);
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
