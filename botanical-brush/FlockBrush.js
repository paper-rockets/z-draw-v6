// FlockBrush.js
// Instanced procedural flock brush for mobile GPUs (Galaxy Tab S6 Lite):
//   - flockKind 'butterflies' (default): fluttering butterflies around the stroke with occasional glides
//   - flockKind 'birds': circling birds banking into turns around the stroke
// Supports two looks via options.look: 'toon' (default) and 'real'.
// Zero textures, 1 instanced draw call per stroke, vertex-shader motion from uTime/uWindDir/uWindStrength.
import * as THREE from 'three';

// ============================================================================
// PALETTES
// ============================================================================

export const FLOCK_PALETTES = {
 butterflies: {
   summerMeadow: {
     name: 'Summer Meadow',
     variants: [
       { primary: '#ff8a1f', accent: '#ffe169', trim: '#2b1b17' }, // monarch orange
       { primary: '#ffd426', accent: '#fff7a8', trim: '#382a18' }, // brimstone yellow
       { primary: '#4da8ff', accent: '#d9f0ff', trim: '#1d2742' }, // sky morpho blue
       { primary: '#ff7ea8', accent: '#ffe6f0', trim: '#3b1c2e' }, // wild rose pink
       { primary: '#b582ff', accent: '#f0e3ff', trim: '#2b1d45' }  // meadow violet
     ]
   },
   pastelGarden: {
     name: 'Pastel Garden',
     variants: [
       { primary: '#fff4d6', accent: '#ffffff', trim: '#4a3f32' }, // cabbage white
       { primary: '#ff9ec2', accent: '#fff0f6', trim: '#472536' }, // sakura pink
       { primary: '#7ad4ff', accent: '#e8f8ff', trim: '#22384f' }, // pale azure
       { primary: '#ffcf6b', accent: '#fff6cc', trim: '#47331d' }  // soft honey
     ]
   },
   monarchDrift: {
     name: 'Monarch Drift',
     variants: [
       { primary: '#f56e14', accent: '#ffcf5c', trim: '#241410' },
       { primary: '#ff8c24', accent: '#ffe07d', trim: '#2b1812' },
       { primary: '#e65217', accent: '#ffb84d', trim: '#211210' }
     ]
   },
   azureSwallowtail: {
     name: 'Azure Swallowtail',
     variants: [
       { primary: '#2e8cff', accent: '#a8e2ff', trim: '#162038' },
       { primary: '#45c7d9', accent: '#d1fbff', trim: '#172e36' },
       { primary: '#ffe047', accent: '#fff8b8', trim: '#242118' }
     ]
   }
 },
 birds: {
   summerSwallows: {
     name: 'Summer Swallows',
     variants: [
       { dorsal: '#263047', belly: '#f2ece1', accent: '#9e4c36' }, // barn swallow
       { dorsal: '#2e384d', belly: '#ebe5da', accent: '#4d5c78' }, // house martin
       { dorsal: '#333b4a', belly: '#dedad2', accent: '#5a6375' }  // swift slate
     ]
   },
   woodlandFinches: {
     name: 'Woodland Finches',
     variants: [
       { dorsal: '#4a3a30', belly: '#eee4d3', accent: '#b85c38' }, // warm sparrow
       { dorsal: '#364152', belly: '#f2eadc', accent: '#c97142' }, // robin slate
       { dorsal: '#544638', belly: '#e6decb', accent: '#8f6c47' }  // meadow lark
     ]
   },
   coastalGulls: {
     name: 'Coastal Gulls',
     variants: [
       { dorsal: '#3d4c5e', belly: '#f7f9fc', accent: '#7b8fa6' },
       { dorsal: '#4a5a6e', belly: '#eef2f7', accent: '#8c9eb3' }
     ]
   }
 }
};

export const FLOCK_BRUSH_REGISTRY = [
 {
   id: 'botanical_flock',
   name: 'Flock',
   variety: 'flock',
   category: 'Sky and Water',
   defaultSize: 0.05
 }
];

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
       valid.push({ position: new THREE.Vector3(p.x, p.y, p.z), normal: new THREE.Vector3(0, 1, 0) });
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

function resolvePalette(kind, paletteOpt, seedNum) {
 const dict = FLOCK_PALETTES[kind] || FLOCK_PALETTES.butterflies;
 const keys = Object.keys(dict);
 if (typeof paletteOpt === 'string') {
   if (dict[paletteOpt]) return dict[paletteOpt];
   const lower = paletteOpt.toLowerCase();
   for (const k of keys) {
     if (dict[k].name.toLowerCase() === lower) return dict[k];
   }
 }
 if (typeof paletteOpt === 'number') {
   return dict[keys[Math.abs(Math.floor(paletteOpt)) % keys.length]];
 }
 return dict[keys[Math.abs(seedNum) % keys.length]];
}

// ============================================================================
// PROCEDURAL CREATURE GEOMETRY BUILDER
// Vertex attribute aVertMeta = (wingSide, wingSpan, partId, subGrad)
//   wingSide: -1 = left wing, +1 = right wing, 0 = body/tail
//   wingSpan: 0 at body hinge -> 1 at outer wingtip
//   partId:   0 = body/tail, 1 = forewing / bird wing, 2 = butterfly hindwing
//   subGrad:  0..1 shading/pattern gradient along body or wing
// ============================================================================

class FlockMeshBuilder {
 constructor() {
   this.pos = [];
   this.uv = [];
   this.meta = [];
   this.idx = [];
 }

 push(x, y, z, u, v, wingSide, wingSpan, partId, subGrad) {
   const id = this.pos.length / 3;
   this.pos.push(x, y, z);
   this.uv.push(u, v);
   this.meta.push(wingSide, wingSpan, partId, subGrad);
   return id;
 }

 tri(a, b, c) {
   this.idx.push(a, b, c);
 }

 finish() {
   const g = new THREE.BufferGeometry();
   g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
   g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
   g.setAttribute('aVertMeta', new THREE.Float32BufferAttribute(this.meta, 4));
   g.setIndex(this.idx);
   g.computeVertexNormals();
   return g;
 }
}

let _flockGeos = null;

function getFlockGeometries() {
 if (_flockGeos) return _flockGeos;
 _flockGeos = {
   butterfly: buildButterflyGeometry(), // 42 triangles
   bird: buildBirdGeometry()            // 60 triangles
 };
 return _flockGeos;
}

/**
* Butterfly geometry (42 triangles total, zero degenerate triangles):
*   - 4-sided tapered spindle body: 16 triangles
*   - 2 sculpted forewings: 2 x 7 = 14 triangles
*   - 2 rounded hindwings:  2 x 6 = 12 triangles
* Forward flight direction is +Z, dorsal up is +Y, wing hinge at x = +/-0.06, y = 0.02.
*/
function buildButterflyGeometry() {
 const b = new FlockMeshBuilder();

 // 1. Body spindle (single nose tip, 2 four-vertex rings, single tail tip = 16 tris)
 const nose = b.push(0, 0.02, 0.46, 0.5, 1.0, 0, 0, 0, 1.0);
 const rings = [
   { z: 0.16, rx: 0.075, ry: 0.065, cy: 0.02, grad: 0.68 },
   { z: -0.22, rx: 0.055, ry: 0.050, cy: 0.00, grad: 0.32 }
 ];
 const ringIds = [];
 for (let r = 0; r < rings.length; r++) {
   const spec = rings[r];
   const row = [];
   for (let j = 0; j < 4; j++) {
     const a = (j / 4) * Math.PI * 2;
     const x = Math.cos(a) * spec.rx;
     const y = Math.sin(a) * spec.ry + spec.cy;
     const dorsal = Math.sin(a) * 0.5 + 0.5;
     row.push(b.push(x, y, spec.z, j / 4, dorsal, 0, 0, 0, spec.grad));
   }
   ringIds.push(row);
 }
 const tail = b.push(0, -0.01, -0.58, 0.5, 0.0, 0, 0, 0, 0.0);

 for (let j = 0; j < 4; j++) {
   const jn = (j + 1) % 4;
   b.tri(nose, ringIds[0][j], ringIds[0][jn]);
   b.tri(ringIds[0][j], ringIds[1][j], ringIds[1][jn]);
   b.tri(ringIds[0][j], ringIds[1][jn], ringIds[0][jn]);
   b.tri(ringIds[1][j], tail, ringIds[1][jn]);
 }

 // 2. Forewings (2 x 7 = 14 tris) anchored on the hinge line x = s * 0.06, y = 0.02
 const forePerimeter = [
   { x: 0.18, y: 0.030, z:  0.42, u: 0.25, v: 0.96, span: 0.24 },
   { x: 0.52, y: 0.050, z:  0.62, u: 0.58, v: 1.00, span: 0.56 },
   { x: 0.88, y: 0.060, z:  0.58, u: 0.92, v: 0.92, span: 0.88 },
   { x: 1.02, y: 0.040, z:  0.34, u: 1.00, v: 0.68, span: 1.00 },
   { x: 0.94, y: 0.020, z:  0.08, u: 0.94, v: 0.42, span: 0.92 },
   { x: 0.70, y: 0.010, z: -0.10, u: 0.74, v: 0.18, span: 0.68 },
   { x: 0.38, y: 0.010, z: -0.14, u: 0.42, v: 0.08, span: 0.36 },
   { x: 0.06, y: 0.020, z: -0.04, u: 0.05, v: 0.22, span: 0.00 }
 ];

 // 3. Hindwings (2 x 6 = 12 tris) layered slightly lower to prevent z-fighting
 const hindPerimeter = [
   { x: 0.36, y:  0.004, z: -0.04, u: 0.38, v: 0.88, span: 0.34 },
   { x: 0.68, y:  0.000, z: -0.14, u: 0.72, v: 0.74, span: 0.66 },
   { x: 0.74, y: -0.006, z: -0.36, u: 0.88, v: 0.52, span: 0.74 },
   { x: 0.58, y: -0.010, z: -0.58, u: 0.92, v: 0.26, span: 0.62 },
   { x: 0.34, y: -0.010, z: -0.66, u: 0.80, v: 0.08, span: 0.42 },
   { x: 0.14, y: -0.006, z: -0.50, u: 0.42, v: 0.14, span: 0.16 },
   { x: 0.06, y:  0.008, z: -0.24, u: 0.08, v: 0.34, span: 0.00 }
 ];

 for (const s of [1, -1]) {
   const fRoot = b.push(s * 0.06, 0.02, 0.14, 0.0, 0.58, s, 0.0, 1, 0.0);
   const fPts = forePerimeter.map((p) =>
     b.push(s * p.x, p.y, p.z, p.u, p.v, s, p.span, 1, p.u)
   );
   for (let k = 0; k < fPts.length - 1; k++) {
     if (s > 0) b.tri(fRoot, fPts[k], fPts[k + 1]);
     else b.tri(fRoot, fPts[k + 1], fPts[k]);
   }

   const hRoot = b.push(s * 0.06, 0.008, -0.02, 0.0, 0.62, s, 0.0, 2, 0.0);
   const hPts = hindPerimeter.map((p) =>
     b.push(s * p.x, p.y, p.z, p.u, p.v, s, p.span, 2, p.u)
   );
   for (let k = 0; k < hPts.length - 1; k++) {
     if (s > 0) b.tri(hRoot, hPts[k], hPts[k + 1]);
     else b.tri(hRoot, hPts[k + 1], hPts[k]);
   }
 }

 return b.finish();
}

/**
* Bird geometry (60 triangles total, zero degenerate triangles):
*   - 6-sided streamlined torso + head + beak: 36 triangles
*   - Forked swallow tail: 4 triangles
*   - 2 cambered swept wings (4 stations tapering to single tip vertex): 2 x 10 = 20 triangles
* Forward flight direction is +Z, dorsal up is +Y, wing shoulder hinge at x = +/-0.11, y = 0.05.
*/
function buildBirdGeometry() {
 const b = new FlockMeshBuilder();

 // 1. Body spindle (single beak tip, 3 six-vertex rings, single tail root = 36 tris)
 const segs = 6;
 const beak = b.push(0, 0.05, 0.62, 0.5, 0.65, 0, 0, 0, 1.0);
 const bodyRings = [
   { z:  0.34, rx: 0.095, ry: 0.090, cy: 0.06, grad: 0.82 }, // head
   { z:  0.06, rx: 0.145, ry: 0.135, cy: 0.00, grad: 0.50 }, // chest
   { z: -0.28, rx: 0.080, ry: 0.072, cy: 0.01, grad: 0.18 }  // rump
 ];

 const ringIds = [];
 for (let r = 0; r < bodyRings.length; r++) {
   const spec = bodyRings[r];
   const row = [];
   for (let j = 0; j < segs; j++) {
     const a = (j / segs) * Math.PI * 2;
     const x = Math.cos(a) * spec.rx;
     const y = Math.sin(a) * spec.ry + spec.cy;
     // v = 1 on dorsal back, v = 0 on pale belly
     const dorsal = Math.sin(a) * 0.5 + 0.5;
     row.push(b.push(x, y, spec.z, j / segs, dorsal, 0, 0, 0, spec.grad));
   }
   ringIds.push(row);
 }
 const rumpTip = b.push(0, 0.02, -0.50, 0.5, 0.65, 0, 0, 0, 0.0);

 for (let j = 0; j < segs; j++) {
   const jn = (j + 1) % segs;
   b.tri(beak, ringIds[0][j], ringIds[0][jn]);
   for (let r = 0; r < bodyRings.length - 1; r++) {
     b.tri(ringIds[r][j], ringIds[r + 1][j], ringIds[r + 1][jn]);
     b.tri(ringIds[r][j], ringIds[r + 1][jn], ringIds[r][jn]);
   }
   b.tri(ringIds[bodyRings.length - 1][j], rumpTip, ringIds[bodyRings.length - 1][jn]);
 }

 // 2. Forked tail (4 tris)
 const tRoot = b.push(0, 0.015, -0.34, 0.5, 0.85, 0, 0, 0, 0.12);
 const tNotch = b.push(0, 0.010, -0.58, 0.5, 0.85, 0, 0, 0, 0.04);
 const tLeftBase = b.push(-0.07, 0.015, -0.36, 0.2, 0.85, 0, 0, 0, 0.10);
 const tLeftTip = b.push(-0.20, 0.020, -0.78, 0.0, 0.90, 0, 0, 0, 0.00);
 const tRightBase = b.push(0.07, 0.015, -0.36, 0.8, 0.85, 0, 0, 0, 0.10);
 const tRightTip = b.push(0.20, 0.020, -0.78, 1.0, 0.90, 0, 0, 0, 0.00);

 b.tri(tRoot, tLeftTip, tLeftBase);
 b.tri(tRoot, tNotch, tLeftTip);
 b.tri(tRoot, tRightBase, tRightTip);
 b.tri(tRoot, tRightTip, tNotch);

 // 3. Swept cambered wings (2 x 10 = 20 tris), shoulder tucked inside torso at x = s * 0.11, y = 0.05
 const stations = [
   {
     x: 0.11, span: 0.00,
     pts: [
       { y: 0.050, z:  0.20, v: 1.0 },
       { y: 0.075, z:  0.04, v: 0.5 },
       { y: 0.045, z: -0.14, v: 0.0 }
     ]
   },
   {
     x: 0.54, span: 0.45,
     pts: [
       { y: 0.080, z:  0.26, v: 1.0 },
       { y: 0.105, z:  0.08, v: 0.5 },
       { y: 0.065, z: -0.10, v: 0.0 }
     ]
   },
   {
     x: 0.96, span: 0.82,
     pts: [
       { y: 0.060, z:  0.06, v: 1.0 },
       { y: 0.075, z: -0.04, v: 0.5 },
       { y: 0.045, z: -0.16, v: 0.0 }
     ]
   }
 ];

 for (const s of [1, -1]) {
   const rows = stations.map((st) =>
     st.pts.map((p) => b.push(s * st.x, p.y, p.z, st.span, p.v, s, st.span, 1, st.span))
   );
   const tip = b.push(s * 1.24, 0.04, -0.14, 1.0, 0.5, s, 1.0, 1, 1.0);

   for (let st = 0; st < rows.length - 1; st++) {
     for (let r = 0; r < 2; r++) {
       const a = rows[st][r];
       const bId = rows[st][r + 1];
       const c = rows[st + 1][r + 1];
       const d = rows[st + 1][r];
       if (s > 0) {
         b.tri(a, d, c);
         b.tri(a, c, bId);
       } else {
         b.tri(a, bId, c);
         b.tri(a, c, d);
       }
     }
   }

   const last = rows[rows.length - 1];
   for (let r = 0; r < 2; r++) {
     if (s > 0) b.tri(last[r], tip, last[r + 1]);
     else b.tri(last[r], last[r + 1], tip);
   }
 }

 return b.finish();
}

// ============================================================================
// SHARED FLOCK SHADER (UNIFIED TOON + REALISTIC, VERTEX FLIGHT + WING FLAP)
// ============================================================================

function createFlockMaterial(sharedUniforms, growthUniform, isBird, isToon, sizeScale) {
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
     uIsBird: { value: isBird ? 1.0 : 0.0 },
     uToon: { value: isToon ? 1.0 : 0.0 },
     uSizeScale: { value: sizeScale }
   },
   side: THREE.DoubleSide,
   vertexShader: /* glsl */ `
     attribute vec4 aVertMeta;    // x: wingSide, y: wingSpan, z: partId, w: subGrad
     attribute vec4 aLoopShape;   // x: rx, y: rz, z: vertAmp, w: loopYaw
     attribute vec4 aInstGrowth;  // x: startW, y: endW, z: signedSpeed, w: phase
     attribute vec3 aInstColorA;  // butterfly wing primary / bird dorsal dark
     attribute vec3 aInstColorB;  // butterfly wing accent / bird light belly
     attribute vec3 aInstColorC;  // butterfly trim & body / bird accent

     uniform float uTime;
     uniform vec3 uWindDir;
     uniform float uWindStrength;
     uniform float uGrowth;
     uniform float uIsBird;
     uniform float uSizeScale;

     varying vec4 vMeta;
     varying vec2 vUv;
     varying vec3 vColA;
     varying vec3 vColB;
     varying vec3 vColC;
     varying vec3 vWorldNormal;
     varying vec3 vViewDir;
     varying float vGrowth;
     varying float vPhase;

     vec3 evalFlightOffset(float t, vec4 shape, float spd, float ph, vec3 wDir, vec3 wCross) {
       float a = t * spd + ph;
       float rx = shape.x;
       float rz = shape.y;
       float vAmp = shape.z;
       float cy = cos(shape.w);
       float sy = sin(shape.w);

       float lx;
       float lz;
       float ly;

       if (uIsBird > 0.5) {
         // Wide smooth circling path with gentle thermal rise and dip
         lx = cos(a) * rx + cos(a * 2.0 + ph) * rx * 0.08;
         lz = sin(a) * rz + sin(a * 2.0 - ph) * rz * 0.08;
         ly = sin(a + ph * 0.7) * vAmp + cos(a * 2.0 + ph * 1.3) * vAmp * 0.25;
       } else {
         // Small uneven fluttering loop near the stroke
         lx = cos(a) * rx + sin(a * 2.0 + ph * 1.7) * rx * 0.28;
         lz = sin(a) * rz + cos(a * 3.0 - ph * 1.3) * rz * 0.22;
         ly = sin(a * 2.0 + ph * 0.9) * vAmp + cos(a * 1.3 - ph) * vAmp * 0.45;
       }

       // Rotate horizontal loop by per-creature yaw
       vec3 off = vec3(lx * cy - lz * sy, ly, lx * sy + lz * cy);

       // Bounded wind drift and wobble (zero when uWindStrength == 0)
       float wAmp = uWindStrength * uSizeScale;
       if (uIsBird > 0.5) {
         off += wDir * (sin(t * 0.55 + ph * 2.1) * 0.18 * wAmp);
         off += wCross * (cos(t * 0.85 + ph * 1.7) * 0.08 * wAmp);
         off.y += sin(t * 1.20 + ph * 3.1) * 0.05 * wAmp;
       } else {
         off += wDir * (sin(t * 1.15 + ph * 2.3) * 0.11 * wAmp);
         off += wCross * (cos(t * 1.85 + ph * 1.9) * 0.055 * wAmp);
         off.y += sin(t * 2.30 + ph * 2.7) * 0.035 * wAmp;
       }
       return off;
     }

     void main() {
       float startW = aInstGrowth.x;
       float endW = max(startW + 0.001, aInstGrowth.y);
       float rawG = clamp((uGrowth - startW) / (endW - startW), 0.0, 1.0);
       float g = rawG * rawG * (3.0 - 2.0 * rawG);
       vGrowth = g;

       if (g <= 0.001) {
         gl_Position = vec4(0.0, 0.0, 2.0, 1.0);
         return;
       }

       vec3 loopCenter = instanceMatrix[3].xyz;
       float creatureScale = length(instanceMatrix[0].xyz) * mix(0.18, 1.0, g);
       float spd = aInstGrowth.z;
       float ph = aInstGrowth.w;

       vec3 wDir = length(uWindDir) > 0.001 ? normalize(uWindDir) : vec3(0.94, 0.0, 0.34);
       vec3 wCross = normalize(cross(vec3(0.0, 1.0, 0.0), wDir + vec3(0.0005, 0.0, 0.0005)));

       // Evaluate trajectory, forward velocity, and turn acceleration in stroke space
       float dt = 0.03;
       vec3 pPrev = evalFlightOffset(uTime - dt, aLoopShape, spd, ph, wDir, wCross);
       vec3 pCurr = evalFlightOffset(uTime,      aLoopShape, spd, ph, wDir, wCross);
       vec3 pNext = evalFlightOffset(uTime + dt, aLoopShape, spd, ph, wDir, wCross);

       vec3 vel = (pNext - pPrev) / (2.0 * dt);
       vec3 acc = (pNext - 2.0 * pCurr + pPrev) / (dt * dt);

       float velLen = length(vel);
       vec3 fwd = velLen > 1e-4 ? vel / velLen : vec3(0.0, 0.0, 1.0);
       // Clamp pitch slightly so silhouettes remain graceful on steep vertical dips
       fwd.y = clamp(fwd.y, -0.45, 0.45);
       fwd = normalize(fwd);

       // Bank into the turn (birds bank strongly into their circle; butterflies tilt lightly)
       vec3 accHoriz = vec3(acc.x, 0.0, acc.z);
       float accLen = length(accHoriz);
       float bankAmt = uIsBird > 0.5
         ? clamp(accLen * 0.42 / max(0.25, uSizeScale), 0.0, 0.72)
         : clamp(accLen * 0.14 / max(0.25, uSizeScale), 0.0, 0.22);
       vec3 upRef = vec3(0.0, 1.0, 0.0) + (accLen > 1e-4 ? (accHoriz / accLen) * bankAmt : vec3(0.0));
       upRef = normalize(upRef);

       vec3 side = cross(upRef, fwd);
       if (length(side) < 1e-4) side = vec3(1.0, 0.0, 0.0);
       else side = normalize(side);
       vec3 trueUp = normalize(cross(fwd, side));

       // Wing flap articulation around the body hinge joint (zero detachment at wingSpan == 0)
       vec3 localP = position;
       vec3 localN = normal;
       float wingSide = aVertMeta.x;
       float wingSpan = aVertMeta.y;

       if (abs(wingSide) > 0.5) {
         float varSeed = fract(ph * 3.173);
         float hingeX = uIsBird > 0.5 ? 0.11 : 0.06;
         float hingeY = uIsBird > 0.5 ? 0.05 : 0.02;
         float ang;

         if (uIsBird > 0.5) {
           float flapFreq = mix(5.4, 7.2, varSeed) + uWindStrength * 0.8;
           float soarEnv = smoothstep(0.32, 0.78, sin(uTime * 0.62 + ph * 3.1));
           float beat = sin(uTime * flapFreq + ph * 11.0);
           float tipLag = -cos(uTime * flapFreq + ph * 11.0) * 0.24 * wingSpan * wingSpan;
           float baseFlap = mix(beat * 0.52 + 0.06 + tipLag, 0.14 + 0.04 * sin(uTime * 1.8 + ph), soarEnv);
           ang = baseFlap * wingSide;
         } else {
           float flapFreq = mix(11.0, 15.0, varSeed) + uWindStrength * 1.4;
           float glideEnv = smoothstep(0.55, 0.86, sin(uTime * 0.75 + ph * 4.7));
           float beat = sin(uTime * flapFreq + ph * 17.0);
           float baseFlap = mix(beat * 0.88 + 0.14, 0.30 + 0.06 * sin(uTime * 2.4 + ph), glideEnv);
           ang = baseFlap * wingSide;
         }

         float ca = cos(ang);
         float sa = sin(ang);
         float dx = localP.x - wingSide * hingeX;
         float dy = localP.y - hingeY;
         localP.x = wingSide * hingeX + dx * ca - dy * sa;
         localP.y = hingeY + dx * sa + dy * ca;

         float nx = localN.x * ca - localN.y * sa;
         float ny = localN.x * sa + localN.y * ca;
         localN.x = nx;
         localN.y = ny;
       }

       // Gentle body bob synchronized with wingbeat
       if (uIsBird < 0.5) {
         float bobFreq = mix(11.0, 15.0, fract(ph * 3.173)) + uWindStrength * 1.4;
         float glideEnv = smoothstep(0.55, 0.86, sin(uTime * 0.75 + ph * 4.7));
         pCurr.y -= sin(uTime * bobFreq + ph * 17.0) * 0.006 * uSizeScale * (1.0 - glideEnv);
       }

       mat3 orientMat = mat3(side, trueUp, fwd);
       vec3 strokePos = loopCenter + pCurr + orientMat * (localP * creatureScale);
       vec4 worldPos = modelMatrix * vec4(strokePos, 1.0);

       vWorldNormal = normalize(mat3(modelMatrix) * (orientMat * normalize(localN)));
       vViewDir = cameraPosition - worldPos.xyz;
       vMeta = aVertMeta;
       vUv = uv;
       vColA = aInstColorA;
       vColB = aInstColorB;
       vColC = aInstColorC;
       vPhase = ph;

       gl_Position = projectionMatrix * viewMatrix * worldPos;
     }
   `,
   fragmentShader: /* glsl */ `
     uniform vec3 uSunDirection;
     uniform vec3 uSunColor;
     uniform vec3 uSkyColor;
     uniform vec3 uGroundColor;
     uniform vec3 uLitTint;
     uniform float uIsBird;
     uniform float uToon;

     varying vec4 vMeta;
     varying vec2 vUv;
     varying vec3 vColA;
     varying vec3 vColB;
     varying vec3 vColC;
     varying vec3 vWorldNormal;
     varying vec3 vViewDir;
     varying float vGrowth;
     varying float vPhase;

     // 4x4 ordered dither used only while growing (vGrowth < 0.99) for smooth fade-in without transparency sorting artifacts
     float bayer4(vec2 fc) {
       vec2 p = floor(mod(fc, 4.0));
       float q0 = mod(p.x, 2.0);
       float q1 = mod(p.y, 2.0);
       float r0 = floor(p.x * 0.5);
       float r1 = floor(p.y * 0.5);
       float fine = abs(q0 - q1) * 2.0 + q1;
       float coarse = abs(r0 - r1) * 2.0 + r1;
       return (fine * 4.0 + coarse + 0.5) / 16.0;
     }

     void main() {
       if (vGrowth <= 0.001) discard;
       if (vGrowth < 0.99 && vGrowth < bayer4(gl_FragCoord.xy)) discard;

       float partId = vMeta.z;
       float subGrad = vMeta.w;

       vec3 baseCol = vColA;
       vec3 shadowTint = vec3(0.56, 0.60, 0.78);
       float rimStrength = 0.28;
       float translucency = 0.0;

       if (uIsBird > 0.5) {
         // BIRDS: dark dorsal plumage + lighter belly + subtle throat accent
         if (partId < 0.5) {
           float bellyMask = uToon > 0.5
             ? 1.0 - smoothstep(0.38, 0.52, vUv.y)
             : 1.0 - smoothstep(0.24, 0.64, vUv.y);
           baseCol = mix(vColA, vColB, bellyMask);
           // Subtle warm throat / breast accent near front chest
           float throat = smoothstep(0.55, 0.82, subGrad) * (1.0 - smoothstep(0.28, 0.58, vUv.y));
           baseCol = mix(baseCol, vColC, throat * 0.45);
         } else {
           // Swept wing: dark upper plumage, slightly lighter underwing
           vec3 upperWing = mix(vColA, vColA * 0.78, smoothstep(0.55, 0.98, subGrad));
           vec3 underWing = mix(vColA, vColB, 0.42);
           baseCol = gl_FrontFacing ? upperWing : underWing;
           if (uToon <= 0.5) {
             float featherLines = sin(vUv.x * 24.0 + vUv.y * 6.0) * 0.5 + 0.5;
             baseCol *= 0.94 + 0.10 * featherLines;
           }
         }
         shadowTint = vec3(0.52, 0.58, 0.74);
         rimStrength = 0.26;
         translucency = 0.06;
       } else {
         // BUTTERFLIES: vibrant patterned wings + dark slender body
         if (partId < 0.5) {
           baseCol = vColC;
           shadowTint = vec3(0.50, 0.52, 0.66);
           rimStrength = 0.18;
           translucency = 0.0;
         } else {
           // Base-to-field colour gradient + dark wing margin + pale outer wing spots
           baseCol = mix(vColB, vColA, smoothstep(0.14, 0.68, vUv.x));
           float borderCut = uToon > 0.5
             ? smoothstep(0.78, 0.84, vUv.x)
             : smoothstep(0.74, 0.88, vUv.x);
           baseCol = mix(baseCol, vColC, borderCut * 0.88);

           // Delicate outer spot accent on forewing tip
           float spotD = length(vec2((vUv.x - 0.87) * 1.6, vUv.y - 0.66));
           float spot = (1.0 - smoothstep(0.08, 0.15, spotD)) * step(0.5, partId) * (1.0 - step(1.5, partId));
           baseCol = mix(baseCol, vColB * 1.15, spot * 0.85);

           // Subtle wing veins in realistic mode
           if (uToon <= 0.5) {
             float vein = sin(vUv.y * 22.0 + vUv.x * 4.0 + vPhase) * 0.5 + 0.5;
             baseCol *= 0.93 + 0.10 * vein;
           }

           shadowTint = vec3(0.58, 0.60, 0.78);
           rimStrength = 0.36;
           translucency = 0.72;
         }
       }

       vec3 N = normalize(vWorldNormal);
       if (!gl_FrontFacing) N = -N;
       vec3 L = normalize(uSunDirection);
       vec3 V = normalize(vViewDir);
       float ndl = dot(N, L);
       float ndv = clamp(abs(dot(N, V)), 0.001, 1.0);

       vec3 finalCol;
       if (uToon > 0.5) {
         // Toon look: clean bright colours with one shade band, coloured shadow, and soft rim light
         float litBand = smoothstep(-0.06, 0.08, ndl);
         vec3 sunWarm = uSunColor * vec3(1.05, 0.99, 0.88);
         vec3 colShadow = baseCol * shadowTint * 0.90;
         vec3 colLit = baseCol * mix(vec3(1.0), sunWarm, 0.45) * 1.04;
         finalCol = mix(colShadow, colLit, litBand);

         float rim = smoothstep(0.54, 0.74, 1.0 - ndv) * smoothstep(-0.25, 0.30, ndl);
         finalCol += mix(baseCol * 0.55, sunWarm, 0.68) * (rim * rimStrength);

         if (translucency > 0.1) {
           float back = smoothstep(0.45, 0.80, dot(V, -L));
           finalCol += baseCol * sunWarm * (back * 0.24);
         }
         finalCol = finalCol / (vec3(1.0) + finalCol * 0.14);
       } else {
         // Realistic look: soft smooth shading + warm light through butterfly wings
         vec3 H = normalize(L + V);
         float ndh = max(dot(N, H), 0.0);
         float wrapDiff = clamp((ndl + 0.42) / 1.42, 0.0, 1.0);
         wrapDiff = mix(wrapDiff * wrapDiff, wrapDiff, 0.58);

         float hemi = 0.5 + 0.5 * N.y;
         vec3 ambient = mix(uGroundColor * vec3(0.84, 0.90, 0.96), uSkyColor, hemi);

         // Subsurface light passing through thin butterfly wings
         vec3 sss = vec3(0.0);
         if (translucency > 0.01) {
           vec3 sssDir = normalize(L + N * 0.30);
           float backScatter = pow(clamp(dot(V, -sssDir), 0.0, 1.0), 2.5);
           float thinLight = clamp(-ndl + 0.45, 0.0, 1.0) * 0.45 + backScatter * 0.95;
           vec3 sssTint = mix(baseCol, baseCol * baseCol * 1.35 + vec3(0.06, 0.04, 0.0), 0.55);
           sss = sssTint * uSunColor * (thinLight * translucency * 0.56);
         }

         float specPow = uIsBird > 0.5 ? 24.0 : 18.0;
         float specStr = uIsBird > 0.5 ? 0.18 : 0.14;
         float spec = pow(ndh, specPow) * max(ndl, 0.0) * specStr;
         float sheen = pow(1.0 - ndv, 2.6) * (0.35 + 0.65 * wrapDiff) * (uIsBird > 0.5 ? 0.16 : 0.22);

         finalCol = baseCol * (ambient * 0.58 + uSunColor * (wrapDiff * 0.66))
                  + sss
                  + uSunColor * spec
                  + mix(baseCol * 1.15, uSunColor, 0.4) * sheen;
       }

       gl_FragColor = vec4(finalCol * uLitTint, 1.0);
       #include <colorspace_fragment>
     }
   `
 });
}

// ============================================================================
// INSTANCE BUCKET & STROKE FINALIZER
// ============================================================================

class FlockBucket {
 constructor() {
   this.matrices = [];
   this.loopShape = [];
   this.growth = [];
   this.colA = [];
   this.colB = [];
   this.colC = [];
   this.count = 0;
 }

 add(mat, rx, rz, vertAmp, loopYaw, startW, endW, signedSpeed, phase, cA, cB, cC) {
   const e = mat.elements;
   for (let i = 0; i < 16; i++) this.matrices.push(e[i]);
   this.loopShape.push(rx, rz, vertAmp, loopYaw);
   this.growth.push(startW, endW, signedSpeed, phase);
   this.colA.push(cA.r, cA.g, cA.b);
   this.colB.push(cB.r, cB.g, cB.b);
   this.colC.push(cC.r, cC.g, cC.b);
   this.count++;
 }

 build(baseGeo, material) {
   if (this.count === 0) return null;
   const geo = baseGeo.clone();
   geo.setAttribute('aLoopShape', new THREE.InstancedBufferAttribute(new Float32Array(this.loopShape), 4));
   geo.setAttribute('aInstGrowth', new THREE.InstancedBufferAttribute(new Float32Array(this.growth), 4));
   geo.setAttribute('aInstColorA', new THREE.InstancedBufferAttribute(new Float32Array(this.colA), 3));
   geo.setAttribute('aInstColorB', new THREE.InstancedBufferAttribute(new Float32Array(this.colB), 3));
   geo.setAttribute('aInstColorC', new THREE.InstancedBufferAttribute(new Float32Array(this.colC), 3));

   const mesh = new THREE.InstancedMesh(geo, material, this.count);
   mesh.instanceMatrix.array.set(this.matrices);
   mesh.instanceMatrix.needsUpdate = true;
   mesh.frustumCulled = false;
   return mesh;
 }
}

const _m = new THREE.Matrix4();
const _p = new THREE.Vector3();
const _qIdent = new THREE.Quaternion();
const _s = new THREE.Vector3();
const _cA = new THREE.Color();
const _cB = new THREE.Color();
const _cC = new THREE.Color();

function jitter(target, src, rng, hAmt = 0.025, sAmt = 0.06, lAmt = 0.05) {
 target.copy(src);
 target.offsetHSL((rng() - 0.5) * hAmt, (rng() - 0.5) * sAmt, (rng() - 0.5) * lAmt);
 return target;
}

function getSharedUniforms(system) {
 const s = system?.sharedUniforms;
 return {
   uTime: s?.uTime || { value: 0 },
   uWindDir: s?.uWindDir || { value: new THREE.Vector3(0.94, 0, 0.34).normalize() },
   uWindStrength: s?.uWindStrength || { value: 0.45 },
   uSunDirection: s?.uSunDirection || { value: new THREE.Vector3(0.55, 0.85, 0.45).normalize() },
   uSunColor: s?.uSunColor || { value: new THREE.Color('#ffecd0') },
   uSkyColor: s?.uSkyColor || { value: new THREE.Color('#f0f6f2') },
   uGroundColor: s?.uGroundColor || { value: new THREE.Color('#80947b') },
   uLitTint: s?.uLitTint || { value: new THREE.Color(1, 1, 1) }
 };
}

function normalizeScale(options) {
 const raw = typeof options.size === 'number' && options.size > 0 ? options.size : 1.0;
 return raw < 0.25 ? raw / 0.05 : raw;
}

function finalizeFlockStroke(system, type, seedNum, group, meshes, materials, uGrowth, options, speedBase = 0.72) {
 const id = options.id !== undefined ? options.id : THREE.MathUtils.generateUUID();
 const growthSpeed = THREE.MathUtils.clamp(options.growthSpeed ?? 1.0, 0.2, 2.5);

 const strokeRecord = {
   id,
   type,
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
       this.uGrowth.value = Math.min(1.0, this.uGrowth.value + dt * speedBase * this.growthSpeed);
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

// ============================================================================
// PUBLIC API: paintFlock(system, points, options)
// ============================================================================

export function paintFlock(system, points, options = {}) {
 const seedNum = typeof options.seed === 'number' && Number.isFinite(options.seed)
   ? Math.floor(options.seed)
   : Math.floor(Math.random() * 2147483647);
 const rng = createRng(seedNum);

 const kind = options.flockKind === 'birds' ? 'birds' : 'butterflies';
 const isBird = kind === 'birds';
 const isToon = options.look !== 'real';

 const palRaw = resolvePalette(kind, options.palette, seedNum);
 const parsedVariants = palRaw.variants.map((v) =>
   isBird
     ? {
         a: new THREE.Color(v.dorsal),
         b: new THREE.Color(v.belly),
         c: new THREE.Color(v.accent)
       }
     : {
         a: new THREE.Color(v.primary),
         b: new THREE.Color(v.accent),
         c: new THREE.Color(v.trim)
       }
 );

 const scaleMul = normalizeScale(options);
 const quality = system?.qualityScale ?? 1.0;
 const density = THREE.MathUtils.clamp((options.density ?? 1.0) * quality, 0.35, 2.0);
 const curve = sampleCurve(points);
 const geos = getFlockGeometries();

 const uGrowth = { value: THREE.MathUtils.clamp(options.initialGrowth ?? 0.0, 0, 1) };
 const sharedUniforms = getSharedUniforms(system);
 const mat = createFlockMaterial(sharedUniforms, uGrowth, isBird, isToon, scaleMul);

 const bucket = new FlockBucket();

 let count;
 if (curve.isPoint) {
   count = isBird ? 2 : 3;
 } else if (isBird) {
   count = THREE.MathUtils.clamp(
     Math.round((curve.totalLength / (0.24 * scaleMul)) * density),
     3,
     12
   );
 } else {
   count = THREE.MathUtils.clamp(
     Math.round((curve.totalLength / (0.135 * scaleMul)) * density),
     6,
     20
   );
 }

 // Birds in one flock circle the same way round with a shared base loop orientation
 const flockTurnSign = rng() < 0.5 ? 1.0 : -1.0;
 const flockBaseYaw = rng() * Math.PI * 2;

 for (let i = 0; i < count; i++) {
   const u = count === 1 ? 0.5 : (i + 0.5) / count;
   const sample = curve.sampleAt(curve.isPoint ? 0.5 : u);
   const variant = parsedVariants[Math.floor(rng() * parsedVariants.length)];

   const startW = count === 1 ? 0.0 : (i / count) * 0.62;
   const endW = Math.min(1.0, startW + 0.32);

   if (isBird) {
     // Circling 0.5 to 1.5 m above the stroke at size 1.0
     const heightOff = (0.50 + rng() * 1.00) * scaleMul;
     const lateralJitter = (rng() - 0.5) * 0.32 * scaleMul;
     const forwardJitter = (rng() - 0.5) * 0.24 * scaleMul;

     _p.copy(sample.position)
       .addScaledVector(sample.bitangent, lateralJitter)
       .addScaledVector(sample.tangent, forwardJitter);
     _p.y += heightOff;

     // Wingspan ~0.24 to 0.34 m at size 1.0 (base geometry half-span is 1.24)
     const birdScale = (0.10 + rng() * 0.04) * scaleMul;
     _s.set(birdScale, birdScale, birdScale);
     _m.compose(_p, _qIdent, _s);

     const rx = (0.55 + rng() * 0.55) * scaleMul;
     const rz = (0.42 + rng() * 0.42) * scaleMul;
     const vertAmp = (0.08 + rng() * 0.10) * scaleMul;
     const loopYaw = flockBaseYaw + (rng() - 0.5) * 0.45;
     const signedSpeed = flockTurnSign * (0.65 + rng() * 0.28);
     const phase = (i / count) * Math.PI * 2 + rng() * 0.85;

     jitter(_cA, variant.a, rng, 0.02, 0.05, 0.04);
     jitter(_cB, variant.b, rng, 0.015, 0.04, 0.03);
     jitter(_cC, variant.c, rng, 0.025, 0.06, 0.04);

     bucket.add(_m, rx, rz, vertAmp, loopYaw, startW, endW, signedSpeed, phase, _cA, _cB, _cC);
   } else {
     // Fluttering 0.1 to 0.5 m above the stroke at size 1.0
     const heightOff = (0.10 + rng() * 0.40) * scaleMul;
     const lateralJitter = (rng() - 0.5) * 0.36 * scaleMul;
     const forwardJitter = (rng() - 0.5) * 0.20 * scaleMul;

     _p.copy(sample.position)
       .addScaledVector(sample.bitangent, lateralJitter)
       .addScaledVector(sample.tangent, forwardJitter);
     _p.y += heightOff;

     // Wingspan ~0.07 to 0.11 m at size 1.0 (base geometry half-span is 1.02)
     const bScale = (0.036 + rng() * 0.018) * scaleMul;
     _s.set(bScale, bScale, bScale);
     _m.compose(_p, _qIdent, _s);

     const rx = (0.11 + rng() * 0.16) * scaleMul;
     const rz = (0.09 + rng() * 0.14) * scaleMul;
     const vertAmp = (0.05 + rng() * 0.08) * scaleMul;
     const loopYaw = rng() * Math.PI * 2;
     const turnSign = rng() < 0.5 ? 1.0 : -1.0;
     const signedSpeed = turnSign * (0.95 + rng() * 0.55);
     const phase = rng() * Math.PI * 2;

     jitter(_cA, variant.a, rng, 0.03, 0.07, 0.05);
     jitter(_cB, variant.b, rng, 0.025, 0.05, 0.04);
     jitter(_cC, variant.c, rng, 0.02, 0.04, 0.04);

     bucket.add(_m, rx, rz, vertAmp, loopYaw, startW, endW, signedSpeed, phase, _cA, _cB, _cC);
   }
 }

 const group = new THREE.Group();
 const meshes = [];
 const mesh = bucket.build(isBird ? geos.bird : geos.butterfly, mat);
 if (mesh) {
   mesh.renderOrder = 0;
   group.add(mesh);
   meshes.push(mesh);
 }

 return finalizeFlockStroke(system, 'flock', seedNum, group, meshes, [mat], uGrowth, options, 0.72);
}
