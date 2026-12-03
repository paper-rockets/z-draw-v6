// WaterFall.js - owner 2026-12-01 (docs/water-plan-2026-12-01.md Part 2, item 4 and 5). Sandbox only.
// What the falls and cascades that WaterLand.buildLand finds (L.falls, L.steps) look like:
//   - a curved falling sheet from the lip to the pool: 1 to 3 strands split by lip rocks, streaks that speed up on the way
//     down, thin see-through edges, white at the foot (one draw call for every fall)
//   - foam rings spreading out on the plunge pool (one draw call)
//   - mist: soft instanced puffs rising at the foot (one draw call)
//   - rocks at the lip, at the foot and a low ledge across every cascade step (one instanced draw call)
//   - rock colour on steep faces (a thin skin over the land where it is steeper than about 55 degrees; one draw call)
// Every count comes from the QUALITY table in src/demo/waterSandbox.ts: fallRows, fallCols, mist, fallRocks.
import * as THREE from 'three';
import { sampleGrid } from './WaterLand.js';

const clamp = THREE.MathUtils.clamp;
function seeded(seed) { let s = seed >>> 0; return () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

const NOISE = `
float wfHash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7)))*43758.5453); }
float wfNoise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0 - 2.0*f);
  return mix(mix(wfHash(i), wfHash(i + vec2(1.0, 0.0)), f.x), mix(wfHash(i + vec2(0.0, 1.0)), wfHash(i + vec2(1.0, 1.0)), f.x), f.y); }`;

// ---- the falling sheet ----
const SHEET_V = `
attribute vec3 aSheet; varying vec3 vSheet;
#include <fog_pars_vertex>
void main(){
  vSheet = aSheet;
  vec4 mvPosition = modelViewMatrix*vec4(position, 1.0);
  gl_Position = projectionMatrix*mvPosition;
  #include <fog_vertex>
}`;
const SHEET_F = `
uniform float uTime, uReal; uniform vec3 uWater, uDeep, uFoam; varying vec3 vSheet;
#include <fog_pars_fragment>
${NOISE}
void main(){
  float u = vSheet.x, f = vSheet.y, h = vSheet.z;
  // the pattern moves at an even pace in sqrt(fall) space, so in the world it speeds up the lower it gets
  float ph = sqrt(f)*h*0.55 - uTime*2.4;
  float st = wfNoise(vec2(u*6.0 + h*0.37, ph))*0.62 + wfNoise(vec2(u*17.0 + 3.1, ph*2.2 + 5.0))*0.38;
  float wob = (wfNoise(vec2(f*h*0.35 - uTime*1.2, vSheet.x*3.0 + h)) - 0.5)*0.22*(0.3 + f);
  float edge = smoothstep(0.0, 0.2, u + wob)*smoothstep(1.0, 0.8, u + wob);   // thin, see-through, ragged edges
  float lace = smoothstep(0.25, 0.7, st);
  float foot = smoothstep(0.6, 0.97, f + (st - 0.5)*0.3), lip = smoothstep(0.0, 0.05, f);
  float white = clamp(smoothstep(0.5, 0.78, st)*(0.55 + 0.45*f) + foot*(0.6 + 0.6*st), 0.0, 1.0);
  vec3 body = mix(uWater, uDeep, 0.35*(1.0 - f)*(1.0 - st));
  vec3 col; float a;
  if (uReal < 0.5) { // toon: flat bands
    float band = step(0.55, white);
    col = mix(body, uFoam, band*0.92 + 0.08*white);
    a = mix(0.82, 1.0, band)*mix(lace, 1.0, edge)*mix(0.0, 1.0, step(0.12, edge*mix(lace, 1.0, 0.6)));
  } else {
    col = mix(body*0.85, uFoam, white*0.9);
    a = mix(0.45, 0.95, white)*mix(lace*0.7, 1.0, edge)*smoothstep(0.0, 0.25, edge + 0.15*lace);
  }
  a *= lip;
  gl_FragColor = vec4(col, clamp(a, 0.0, 1.0));
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}`;

// ---- foam rings on the plunge pool ----
const RING_V = `
attribute vec3 aRing; varying vec3 vRing; varying vec2 vW;
#include <fog_pars_vertex>
void main(){
  vRing = aRing; vW = position.xz;
  vec4 mvPosition = modelViewMatrix*vec4(position, 1.0);
  gl_Position = projectionMatrix*mvPosition;
  #include <fog_vertex>
}`;
const RING_F = `
uniform float uTime, uReal; uniform vec3 uFoam; uniform sampler2D tMap; varying vec3 vRing; varying vec2 vW;
#include <fog_pars_fragment>
${NOISE}
void main(){
  vec2 q = vRing.xy; float r = length(q), ang = atan(q.y, q.x), seed = vRing.z;
  float rings = fract(r*2.4 - uTime*0.32 + seed + (wfNoise(vec2(ang*2.5 + seed*7.0, r*2.0)) - 0.5)*0.5);
  float ring = smoothstep(0.55, 0.85, rings)*(1.0 - smoothstep(0.88, 1.0, rings));
  float broken = smoothstep(0.35, 0.7, wfNoise(q*7.0 + vec2(uTime*0.25, seed*11.0)));
  float boil = 1.0 - smoothstep(0.05, 0.3, r + (wfNoise(q*5.0 - uTime*0.6) - 0.5)*0.2);
  float a = max(boil*(0.45 + 0.55*broken), ring*broken*(1.0 - 0.7*r))*(1.0 - smoothstep(0.7, 1.0, r));
  a *= smoothstep(0.05, -0.3, texture2D(tMap, vW/480.0 + 0.5).r); // only on the water
  if (uReal < 0.5) a = step(0.45, a)*0.9; else a *= 0.8;
  gl_FragColor = vec4(uFoam, a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}`;

// ---- white water on a cascade drop: streaks running downstream, strongest just below the lip ----
const STEP_V = `
attribute vec3 aSheet; varying vec3 vSheet; varying vec2 vW;
#include <fog_pars_vertex>
void main(){
  vSheet = aSheet; vW = position.xz;
  vec4 mvPosition = modelViewMatrix*vec4(position, 1.0);
  gl_Position = projectionMatrix*mvPosition;
  #include <fog_vertex>
}`;
const STEP_F = `
uniform float uTime, uReal; uniform vec3 uFoam; uniform sampler2D tMap; varying vec3 vSheet; varying vec2 vW;
#include <fog_pars_fragment>
${NOISE}
void main(){
  float u = vSheet.x, f = vSheet.y;
  float st = wfNoise(vec2(u*9.0 + vSheet.z*13.0, f*4.0 - uTime*2.2))*0.65 + wfNoise(vec2(u*23.0 + 5.0, f*9.0 - uTime*3.3))*0.35;
  float band = smoothstep(0.08, 0.24, f)*(1.0 - smoothstep(0.3, 1.0, f));
  float edge = smoothstep(0.0, 0.1, u)*smoothstep(1.0, 0.9, u);
  float a = smoothstep(0.3, 0.62, st*band*1.5)*edge;
  a *= smoothstep(0.05, -0.2, texture2D(tMap, vW/480.0 + 0.5).r); // only on the water
  if (uReal < 0.5) a = step(0.42, a)*0.92; else a *= 0.85;
  gl_FragColor = vec4(uFoam, a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}`;

// ---- mist: soft puffs that rise, grow and fade ----
const MIST_V = `
attribute float aSeed; uniform float uTime; varying float vA; varying vec2 vUv;
#include <fog_pars_vertex>
void main(){
  vec3 c = (modelMatrix*instanceMatrix*vec4(0.0, 0.0, 0.0, 1.0)).xyz;
  float s = length(instanceMatrix[0].xyz), t = fract(uTime*0.09 + aSeed);
  c.y += t*s*1.4;
  c.x += sin(aSeed*41.0 + uTime*0.4)*s*0.5*t; c.z += cos(aSeed*29.0 + uTime*0.33)*s*0.5*t;
  vec4 mvPosition = viewMatrix*vec4(c, 1.0);
  mvPosition.xy += position.xy*s*(0.7 + 0.9*t);
  gl_Position = projectionMatrix*mvPosition;
  vA = sin(3.14159*t); vUv = uv;
  #include <fog_vertex>
}`;
const MIST_F = `
uniform float uReal; varying float vA; varying vec2 vUv;
#include <fog_pars_fragment>
void main(){
  float d = length(vUv - 0.5)*2.0;
  float a = (1.0 - smoothstep(0.15, 1.0, d))*vA*mix(0.34, 0.26, uReal);
  gl_FragColor = vec4(vec3(0.97, 0.99, 1.0), a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}`;

const shader = (v, f, extra) => new THREE.ShaderMaterial({
  uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, extra]), vertexShader: v, fragmentShader: f,
  transparent: true, depthWrite: false, fog: true, side: THREE.DoubleSide
});

/** A low lumpy rock (80 triangles), wet and darker at the foot. */
function rockShape() {
  let g = new THREE.IcosahedronGeometry(1, 1); g = g.index ? g.toNonIndexed() : g;
  const p = g.attributes.position, col = new Float32Array(p.count * 3);
  for (let k = 0; k < p.count; k++) {
    const x = p.getX(k), y = p.getY(k), z = p.getZ(k), l = 1 + 0.25 * Math.sin(x * 2.6 + 1.3) * Math.cos(z * 2.2 + 0.4) + 0.15 * Math.sin(y * 3.3 + x * 1.9);
    const ny = Math.max(y * l * 0.7, -0.3); p.setXYZ(k, x * l * 1.1, ny, z * l * 0.9);
    const wet = clamp(1 - (ny + 0.3) / 0.55, 0, 1), tone = 0.92 + 0.16 * Math.sin(x * 5 + z * 4);
    col[k * 3] = (0.58 - 0.2 * wet) * tone; col[k * 3 + 1] = (0.57 - 0.18 * wet) * tone; col[k * 3 + 2] = (0.55 - 0.12 * wet) * tone;
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.computeVertexNormals();
  return g;
}

/**
 * L = buildLand's result, land = the land mesh geometry (for the rock skin), Q = the quality row.
 * Returns { group, update(time), setLook('toon' | 'real'), counts }.
 */
export function buildFalls(L, land, Q, mapTex) {
  const group = new THREE.Group(), falls = (L && L.falls) || [], steps = (L && L.steps) || [], r = seeded(4242);
  const counts = { falls: falls.length, steps: steps.length, rocks: 0, mist: 0, skinTris: 0 };
  const ground = (x, z) => sampleGrid(L.H, x, z);
  const uTime = { value: 0 }, uReal = { value: 0 };
  const mats = [];
  const rocks = []; // { x, y, z, s, flat }
  // ---- sheets ----
  if (falls.length) {
    const P = [], A = [], I = [], rows = Q.fallRows ?? 20, cols = Q.fallCols ?? 6;
    falls.forEach((F, fi) => {
      const sx = -F.dirZ, sz = F.dirX, W = clamp(F.width * 0.78, 1.6, 16), n = W > 9 ? 3 : W > 4.5 ? 2 : 1;
      const gap = n > 1 ? Math.min(0.9, W * 0.08) : 0, wt = Array.from({ length: n }, () => 0.7 + 0.6 * r()), wsum = wt.reduce((a, b) => a + b, 0);
      const sws = wt.map((v) => (W - gap * (n - 1)) * v / wsum); // strands of different widths
      // how far out the water is thrown: it leaves the lip with some speed and falls clear of the face below
      const out = new Float32Array(rows + 1);
      for (let k = 0; k <= rows; k++) {
        const f = k / rows, y = F.top - f * F.height; let d = 0.55 * Math.sqrt(f * F.height) + 0.2;
        if (k) d = Math.max(d, out[k - 1]);
        for (let g = 0; g < 40; g++) { // keep clear of the rock across the whole width
          let hit = false; for (let u = -W / 2; u <= W / 2; u += Math.max(W / 6, 0.5)) if (ground(F.x + F.dirX * d + sx * u, F.z + F.dirZ * d + sz * u) > y - 0.25) { hit = true; break; }
          if (!hit || f < 0.02) break; d += 0.3;
        }
        out[k] = d;
      }
      for (let s = 0, u0 = -W / 2; s < n; u0 += sws[s] + gap, s++) {
        const sw = sws[s], base = P.length / 3;
        for (let k = 0; k <= rows; k++) {
          const f = k / rows, y = F.top + 0.05 - f * (F.height + 0.3), spread = 1 + 0.18 * f, wob = Math.sin(f * 5 + s * 2 + fi) * 0.12 * f;
          for (let c = 0; c <= cols; c++) {
            const u = c / cols, lat = (u0 + sw * u) * spread + wob, curl = 0.25 * Math.sin(u * Math.PI) * f; // the middle of a strand bulges out a little
            P.push(F.x + F.dirX * (out[k] + curl) + sx * lat, y, F.z + F.dirZ * (out[k] + curl) + sz * lat); A.push(u, f, F.height);
          }
        }
        for (let k = 0; k < rows; k++) for (let c = 0; c < cols; c++) {
          const a = base + k * (cols + 1) + c, b = a + 1, d = a + cols + 1, e = d + 1; I.push(a, d, b, b, d, e);
        }
        // a rock splits the strands at the lip
        if (s < n - 1) { const lat = u0 + sw + gap / 2; rocks.push({ x: F.x + sx * lat - F.dirX * 0.6, y: F.top - 0.45, z: F.z + sz * lat - F.dirZ * 0.6, s: gap * 0.6 + 0.55 }); }
      }
      // rocks on both ends of the lip (a little upstream, on the top) and round the foot of the pool
      for (const side of [-1, 1]) {
        const lat = side * (W / 2 + 0.4 + r()), x = F.x + sx * lat - F.dirX * 1.6, z = F.z + sz * lat - F.dirZ * 1.6;
        rocks.push({ x, y: Math.max(ground(x, z), F.top - 0.6) - 0.3, z, s: 0.8 + r() * 0.8 });
      }
      const R0 = clamp(F.width * 0.9, 3.5, 13), cx = F.footX + F.dirX * R0 * 0.35, cz = F.footZ + F.dirZ * R0 * 0.35;
      for (let k = 0; k < 7; k++) {
        const ang = (k / 7) * Math.PI * 2 + r() * 0.5, rx = Math.cos(ang), rz = Math.sin(ang);
        if (rx * F.dirX + rz * F.dirZ < -0.55) continue; // not in front of the sheet
        const d = R0 * (0.95 + 0.25 * r()), x = cx + rx * d, z = cz + rz * d;
        rocks.push({ x, y: Math.max(ground(x, z), F.bottom - 0.8) - 0.25, z, s: 0.8 + r() * 1.3 });
      }
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('aSheet', new THREE.Float32BufferAttribute(A, 3)); g.setIndex(I);
    const m = shader(SHEET_V, SHEET_F, { uTime, uReal, uWater: { value: new THREE.Color('#8fd3df') }, uDeep: { value: new THREE.Color('#3f8fa3') }, uFoam: { value: new THREE.Color('#f4fbfc') } });
    m.uniforms.uTime = uTime; m.uniforms.uReal = uReal; mats.push(m);
    const sheet = new THREE.Mesh(g, m); sheet.frustumCulled = false; sheet.renderOrder = 4; group.add(sheet);
    // ---- foam rings on the plunge pool ----
    const RP = [], RA = [], RI = [], seg = 28, ringsN = 6;
    falls.forEach((F, fi) => {
      const R0 = clamp(F.width * 0.9, 3.5, 13), cx = F.footX + F.dirX, cz = F.footZ + F.dirZ, base = RP.length / 3; // the rings spread from where the water lands
      for (let k = 0; k <= ringsN; k++) for (let a = 0; a < seg; a++) {
        const rr = k / ringsN, ang = (a / seg) * Math.PI * 2; RP.push(cx + Math.cos(ang) * rr * R0, F.bottom + 0.1, cz + Math.sin(ang) * rr * R0); RA.push(Math.cos(ang) * rr, Math.sin(ang) * rr, fi * 0.37);
      }
      for (let k = 0; k < ringsN; k++) for (let a = 0; a < seg; a++) {
        const p = base + k * seg + a, q = base + k * seg + (a + 1) % seg, p2 = p + seg, q2 = q + seg; RI.push(p, p2, q, q, p2, q2);
      }
    });
    const rg = new THREE.BufferGeometry();
    rg.setAttribute('position', new THREE.Float32BufferAttribute(RP, 3)); rg.setAttribute('aRing', new THREE.Float32BufferAttribute(RA, 3)); rg.setIndex(RI);
    const rm = shader(RING_V, RING_F, { uTime, uReal, uFoam: { value: new THREE.Color('#f4fbfc') } });
    rm.uniforms.uTime = uTime; rm.uniforms.uReal = uReal; rm.uniforms.tMap = { value: mapTex }; rm.polygonOffset = true; rm.polygonOffsetFactor = -3; rm.polygonOffsetUnits = -6; mats.push(rm);
    const rings = new THREE.Mesh(rg, rm); rings.frustumCulled = false; rings.renderOrder = 3; group.add(rings);
    // ---- mist ----
    const per = Q.mist ?? 24;
    if (per > 0) {
      const total = per * falls.length, geo = new THREE.PlaneGeometry(1, 1), seeds = new Float32Array(total);
      const mm = shader(MIST_V, MIST_F, { uTime, uReal }); mm.uniforms.uTime = uTime; mm.uniforms.uReal = uReal; mats.push(mm);
      const mist = new THREE.InstancedMesh(geo, mm, total), o = new THREE.Object3D();
      let n = 0;
      falls.forEach((F) => {
        const R0 = clamp(F.width * 0.9, 3.5, 13);
        for (let k = 0; k < per; k++) {
          const ang = r() * Math.PI * 2, d = Math.sqrt(r()) * R0 * 0.8, s = (1.6 + 2.4 * r()) * clamp(F.height / 12, 0.6, 1.6);
          o.position.set(F.footX + F.dirX * R0 * 0.3 + Math.cos(ang) * d, F.bottom + 0.3 + r() * F.height * 0.25, F.footZ + F.dirZ * R0 * 0.3 + Math.sin(ang) * d);
          o.scale.setScalar(s); o.updateMatrix(); mist.setMatrixAt(n, o.matrix); seeds[n++] = r();
        }
      });
      geo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seeds, 1));
      mist.frustumCulled = false; mist.renderOrder = 5; group.add(mist); counts.mist = total;
    }
  }
  // ---- white water where each cascade step drops: a short foam band lying on the water over the lip ----
  if (steps.length) {
    const P = [], A = [], I = [], rowsS = 5, colsS = Q.fallCols ?? 6;
    steps.forEach((q, qi) => {
      const sx = -q.dirZ, sz = q.dirX, base = P.length / 3;
      for (let k = 0; k <= rowsS; k++) for (let c = 0; c <= colsS; c++) {
        const f = k / rowsS, u = c / colsS, along = -0.8 + f * 4.2, lat = -q.wr + u * (q.wl + q.wr), x = q.x + q.dirX * along + sx * lat, z = q.z + q.dirZ * along + sz * lat;
        P.push(x, sampleGrid(L.level, x, z) + 0.07, z); A.push(u, f, qi * 0.61);
      }
      for (let k = 0; k < rowsS; k++) for (let c = 0; c < colsS; c++) { const a = base + k * (colsS + 1) + c, b = a + 1, d = a + colsS + 1, e = d + 1; I.push(a, d, b, b, d, e); }
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('aSheet', new THREE.Float32BufferAttribute(A, 3)); g.setIndex(I);
    const m = shader(STEP_V, STEP_F, { uTime, uReal, uFoam: { value: new THREE.Color('#f4fbfc') } });
    m.uniforms.uTime = uTime; m.uniforms.uReal = uReal; m.uniforms.tMap = { value: mapTex }; m.polygonOffset = true; m.polygonOffsetFactor = -3; m.polygonOffsetUnits = -6; mats.push(m);
    const band = new THREE.Mesh(g, m); band.frustumCulled = false; band.renderOrder = 3; group.add(band);
  }
  // ---- a low ledge of stones across every cascade step, gaps between them for the water ----
  for (const q of steps) {
    const sx = -q.dirZ, sz = q.dirX, w = q.width * 0.95, nst = Math.max(2, Math.round(w / 1.5));
    for (let k = 0; k < nst; k++) {
      if (k % 3 === 1 && r() < 0.7) continue; // a gap where the water pours over
      const lat = -q.wr * 0.95 + (k + 0.5) / nst * w, x = q.x + sx * lat + q.dirX * (r() - 0.5) * 0.6, z = q.z + sz * lat + q.dirZ * (r() - 0.5) * 0.6;
      rocks.push({ x, y: q.top - 0.32 + r() * 0.12, z, s: 0.45 + 0.4 * r(), flat: true });
    }
  }
  const maxRocks = Q.fallRocks ?? 200;
  if (rocks.length > maxRocks) { for (let a = rocks.length - 1; a > 0; a--) { const b = Math.floor(r() * (a + 1)); [rocks[a], rocks[b]] = [rocks[b], rocks[a]]; } rocks.length = maxRocks; }
  if (rocks.length) {
    const im = new THREE.InstancedMesh(rockShape(), new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, emissive: new THREE.Color(0.16, 0.15, 0.13) }), rocks.length), o = new THREE.Object3D(), tint = new THREE.Color();
    rocks.forEach((k, n) => {
      o.position.set(k.x, k.y, k.z); o.rotation.set((r() - 0.5) * 0.3, r() * 6.28, (r() - 0.5) * 0.3);
      const sq = 0.8 + 0.4 * r(); o.scale.set(k.s * sq, k.s * (k.flat ? 0.55 : 0.75 + 0.35 * r()), k.s / sq); o.updateMatrix(); im.setMatrixAt(n, o.matrix);
      im.setColorAt(n, tint.setHSL(0.08 + 0.05 * r(), 0.05 + 0.06 * r(), 0.72 + 0.22 * r()));
    });
    im.instanceMatrix.needsUpdate = true; if (im.instanceColor) im.instanceColor.needsUpdate = true; im.frustumCulled = false; group.add(im);
    counts.rocks = rocks.length;
  }
  // ---- rock colour on steep faces: a skin over the land triangles that are steeper than about 55 degrees ----
  if (land && land.index) {
    const p = land.attributes.position, nrm = land.attributes.normal, idx = land.index.array, keep = [];
    const col = new Float32Array(p.count * 4);
    for (let k = 0; k < p.count; k++) {
      const x = p.getX(k), z = p.getZ(k), y = p.getY(k), ny = nrm.getY(k);
      // layered rock: light and dark bands that wander a little, darker cracks running down, a warmer tone in places
      const strata = 0.5 + 0.5 * Math.sin(y * 1.3 + Math.sin(x * 0.21 + z * 0.17) * 1.8), crack = Math.pow(Math.abs(Math.sin((x + z) * 0.9 + Math.sin(y * 0.4) * 1.5)), 6);
      const warm = 0.5 + 0.5 * Math.sin(x * 0.05 + 1.7) * Math.cos(z * 0.06 + 0.4), speck = Math.sin(x * 3.7 + z * 2.9) * Math.sin(x * 1.3 - z * 4.1);
      const tone = (0.3 + 0.2 * (strata > 0.62 ? 1 : strata > 0.3 ? 0.55 : 0.2) + 0.04 * speck) * (1 - 0.35 * crack);
      col[k * 4] = tone * (1.02 + 0.12 * warm); col[k * 4 + 1] = tone * (0.97 + 0.03 * warm); col[k * 4 + 2] = tone * (0.92 - 0.12 * warm);
      col[k * 4 + 3] = clamp((0.66 - ny) / 0.12 + (Math.sin(x * 0.9 + z * 1.3) * 0.5) * 0.4, 0, 1); // a broken, soft edge where the rock meets the grass
    }
    for (let t = 0; t < idx.length; t += 3) {
      const a = idx[t], b = idx[t + 1], c = idx[t + 2];
      if (Math.min(nrm.getY(a), nrm.getY(b), nrm.getY(c)) < 0.62) keep.push(a, b, c);
    }
    if (keep.length) {
      const g = new THREE.BufferGeometry();
      const pp = new Float32Array(p.array.length); for (let k = 0; k < p.count; k++) { pp[k * 3] = p.getX(k) + nrm.getX(k) * 0.04; pp[k * 3 + 1] = p.getY(k) + nrm.getY(k) * 0.04; pp[k * 3 + 2] = p.getZ(k) + nrm.getZ(k) * 0.04; }
      g.setAttribute('position', new THREE.BufferAttribute(pp, 3)); g.setAttribute('normal', new THREE.BufferAttribute(Float32Array.from(nrm.array), 3));
      g.setAttribute('color', new THREE.BufferAttribute(col, 4)); g.setIndex(keep);
      // lit a little from itself as well, so a face turned from the sun reads as grey rock and not as the blue of the sky light from below
      const skin = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ vertexColors: true, transparent: true, emissive: new THREE.Color(0.2, 0.185, 0.16), polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 }));
      skin.frustumCulled = false; skin.renderOrder = 1; group.add(skin); counts.skinTris = keep.length / 3;
    }
  }
  return {
    group, counts,
    update(t) { uTime.value = t; },
    setLook(look) { uReal.value = look === 'real' ? 1 : 0; },
    dispose() { group.traverse((o) => { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); }); }
  };
}
