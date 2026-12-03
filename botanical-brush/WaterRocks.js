// WaterRocks.js - owner 2026-12-01: instanced rocks along river banks and in the stream, a few at lake points and both sides of a river
// mouth, small pebbles round ponds. Three low rock shapes (40 to 80 triangles), at most 3 draw calls. Placed from the land fields by a
// fixed seed, so the same land always gets the same rocks. Sandbox only.
import * as THREE from 'three';
import { N, CELL, HALF, sampleGrid, noise } from './WaterLand.js';
import { SKY_UNIFORMS } from './superwater/pro/js/sky.js';
import { TOON_LIGHT } from './SuperWaterBrush.js';

/** The toon light of the ground (two-tone sun, soft ambient, the same colour lift) for an instanced or plain mesh: the scene's hemisphere light is dark blue underneath and made rocks and reeds blue-black. */
export function toonLit(mat, soften = 0, moss = false) {
  const amb = TOON_LIGHT.ambient || { value: new THREE.Color(0.5, 0.6, 0.7) };
  const prev = mat.onBeforeCompile;
  mat.onBeforeCompile = (sh, r) => {
    if (prev) prev(sh, r);
    sh.uniforms.uSunDir = SKY_UNIFORMS.uSunDir; sh.uniforms.uSunColor = SKY_UNIFORMS.uSunColor; sh.uniforms.uAmbient = amb;
    sh.vertexShader = 'varying vec3 vToonN, vToonP; varying float vToonS;' + '\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      vec3 tn = normal;
      #ifdef USE_INSTANCING
        tn = mat3(instanceMatrix)*tn;
      #endif
      vToonN = normalize(mat3(modelMatrix)*tn);
      vec4 tw = vec4(transformed, 1.0); float ts = 1.0;
      #ifdef USE_INSTANCING
        tw = instanceMatrix*tw; ts = length(instanceMatrix[1].xyz);
      #endif
      vToonP = (modelMatrix*tw).xyz; vToonS = ts;`);
    sh.fragmentShader = 'uniform vec3 uSunDir, uSunColor, uAmbient; varying vec3 vToonN, vToonP; varying float vToonS;\nfloat tH(vec2 p){ vec3 q = fract(vec3(p.xyx)*0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y)*q.z); }\nfloat tV(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0 - 2.0*f); return mix(mix(tH(i), tH(i + vec2(1.0, 0.0)), f.x), mix(tH(i + vec2(0.0, 1.0)), tH(i + 1.0), f.x), f.y); }\n' +  sh.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
      {
        vec3 tN = normalize(vToonN)*(gl_FrontFacing ? 1.0 : -1.0);
        tN = normalize(mix(tN, vec3(0.0, 1.0, 0.0), ${soften.toFixed(2)}));
        ${moss ? `float mk = smoothstep(0.5, 0.85, tN.y)*smoothstep(0.38, 0.62, tV(vToonP.xz*2.5)*0.6 + tV(vToonP.xz*9.0)*0.4)*smoothstep(0.55, 1.0, vToonS);
        diffuseColor.rgb = mix(diffuseColor.rgb, mix(vec3(0.30, 0.36, 0.10), vec3(0.50, 0.52, 0.16), tV(vToonP.xz*5.0)), mk*0.9);` : ''}
        float tLit = smoothstep(0.05, 0.2, dot(tN, normalize(uSunDir)));
        vec3 tc = uAmbient*0.8 + uSunColor*mix(0.07, 0.3, tLit);
        float tl = dot(tc, vec3(0.3, 0.55, 0.15)), tk = tl/(tl + 0.45)*1.45;
        diffuseColor.rgb *= max(tk, 0.72)*vec3(1.0, 0.97, 0.92)*mix(vec3(1.0), tc/max(tl, 1e-3), 0.08); // neutral warm light, never navy in the shade
      }`);
  };
  return mat;
}

const clamp = THREE.MathUtils.clamp;
const ease = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
function seeded(seed) { let s = seed >>> 0; return () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const pos = (i) => (i + 0.5) * CELL - HALF;

/** A low, lumpy rock: a few sided blob, flat on the bottom, darker and bluer at the foot where it is wet. Flat shaded. */
function rockShape(seed, detail) {
  let g = new THREE.IcosahedronGeometry(1, detail); g = g.index ? g.toNonIndexed() : g;
  const p = g.attributes.position, col = new Float32Array(p.count * 3), r = seeded(seed), ph = [r() * 9, r() * 9, r() * 9];
  const lump = (x, y, z) => 1 + 0.28 * Math.sin(x * 2.3 + ph[0]) * Math.cos(z * 2.1 + ph[1]) + 0.18 * Math.sin(y * 3.1 + x * 1.7 + ph[2]);
  for (let k = 0; k < p.count; k++) {
    const x = p.getX(k), y = p.getY(k), z = p.getZ(k), l = lump(x, y, z);
    const ny = Math.max(y * l * 0.62, -0.28);
    p.setXYZ(k, x * l * 1.05, ny, z * l * 0.9);
    const wet = 1 - ease(-0.28, 0.25, ny); // the foot is wet
    const tone = 0.9 + 0.2 * Math.sin(x * 5 + z * 4 + ph[0]);
    col[k * 3] = (0.72 - 0.28 * wet) * tone; col[k * 3 + 1] = (0.65 - 0.26 * wet) * tone; col[k * 3 + 2] = (0.55 - 0.22 * wet) * tone; // warm grey, a darker brown-grey wet foot
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.computeVertexNormals();
  return g;
}

/** L = the land from buildLand; max = most rocks. Returns { group, count }. */
export function buildRocks(L, max = 300) {
  const group = new THREE.Group(), found = [];
  if (!L || !L.any) return { group, count: 0 };
  const r = seeded(20261201);
  for (let j = 3; j < N - 3; j += 2) for (let i = 3; i < N - 3; i += 2) {
    const c = j * N + i, sd = L.sd[c], k = L.kind[c];
    if (Math.min(i, j, N - 1 - i, N - 1 - j) * CELL < 30) continue;
    const dice = r(), x = pos(i), z = pos(j), cl = noise(x * 0.05 + 11, z * 0.05 + 3); // rocks gather in groups
    let w = 0, size = 0.6, kind = 0;
    const o = L.own ? L.own[c] : c, g = L.rapid[o] ?? 0, mouth = L.river[c] > -16 && L.still[c] > -14 ? 1 : 0;
    if (k === 2 && sd < -0.2 && sd > -3.5) { w = (0.01 + 0.09 * ease(0.02, 0.2, g)) * (0.4 + 1.2 * cl); size = 0.45 + 0.8 * ease(0, 0.3, g); }                  // river banks, more where steep
    else if (k === 2 && sd > 0.7 && L.R[c] > -1.3 && L.R[c] < -0.1) { w = 0.03 * ease(0.04, 0.2, L.rapid[c]) * (0.3 + 1.4 * cl); size = 0.7 + 1.1 * ease(0, 0.3, L.rapid[c]); kind = 1; } // boulders in the stream
    else if (k === 1 && sd < -0.3 && sd > -4) { w = (mouth ? 0.05 : 0.004 + 0.02 * ease(0.62, 0.8, cl)); size = 0.5 + 0.7 * r(); }                                    // lake points and both sides of a mouth
    else if (k === 3 && sd < -0.3 && sd > -2.2) { w = 0.03; size = 0.16 + 0.2 * r(); }                                                                                   // pebbles round a pond
    if (w > 0 && dice < w) found.push({ i, j, x: x + (r() - 0.5) * 1.6, z: z + (r() - 0.5) * 1.6, size: size * (0.75 + 0.5 * r()), stream: kind === 1, c });
  }
  // pebbles: small round stones along both edges of a river, at both sides of a mouth and at the water line of a pond
  const peb = [];
  for (let j = 3; j < N - 3; j += 2) for (let i = 3; i < N - 3; i += 2) {
    const c = j * N + i, sd = L.sd[c], k = L.kind[c];
    if (Math.min(i, j, N - 1 - i, N - 1 - j) * CELL < 30) continue;
    const x = pos(i), z = pos(j), cl = noise(x * 0.07 + 21, z * 0.07 + 9), mouth = L.river[c] > -16 && L.still[c] > -14 ? 1 : 0;
    let w = 0;
    if (k === 2 && sd < 0.3 && sd > -1.5) w = 0.45 * (0.5 + cl);
    else if (k === 1 && sd < 0.2 && sd > -2.5) w = mouth ? 0.35 : 0.03 * ease(0.6, 0.8, cl);
    else if (k === 3 && sd < 0.2 && sd > -1.2) w = 0.2;
    if (w > 0 && r() < w) peb.push({ x: x + (r() - 0.5) * 1.8, z: z + (r() - 0.5) * 1.8, size: 0.09 + 0.22 * r() * r() });
  }
  for (let a = peb.length - 1; a > 0 && peb.length > max * 1.5; a--) { const b = Math.floor(r() * (a + 1)); [peb[a], peb[b]] = [peb[b], peb[a]]; }
  peb.length = Math.min(peb.length, Math.floor(max * 1.5));
  // too many: keep an even random share
  for (let a = found.length - 1; a > 0 && found.length > max; a--) { const b = Math.floor(r() * (a + 1)); [found[a], found[b]] = [found[b], found[a]]; }
  found.length = Math.min(found.length, max);
  const shapes = [rockShape(3, 1), rockShape(8, 1), rockShape(15, 0)], per = [[], [], []];
  found.forEach((f) => per[Math.floor(r() * 3)].push(f));
  const mat = toonLit(new THREE.MeshBasicMaterial({ vertexColors: true }), 0, true);
  const o3 = new THREE.Object3D(), tint = new THREE.Color();
  per.forEach((list, s) => {
    if (!list.length) return;
    const m = new THREE.InstancedMesh(shapes[s], mat, list.length); m.frustumCulled = false;
    list.forEach((f, n) => {
      const beach = sampleGrid(L.beach, f.x, f.z), rr = sampleGrid(L.R, f.x, f.z), ground = sampleGrid(L.H, f.x, f.z) - 0.45 * (1 - ease(0, 0.6 * Math.max(beach, 0.3), rr));
      // a stream boulder sits partly under the water; a bank rock is sunk a little into the ground
      const y = f.stream ? sampleGrid(L.level, f.x, f.z) + 0.1 * f.size : ground - 0.14 * f.size;
      o3.position.set(f.x, y, f.z); o3.rotation.set((r() - 0.5) * 0.25, r() * 6.28, (r() - 0.5) * 0.25);
      const sq = 0.8 + 0.5 * r(); o3.scale.set(f.size * sq, f.size * (0.8 + 0.4 * r()), f.size / sq); o3.updateMatrix(); m.setMatrixAt(n, o3.matrix);
      m.setColorAt(n, tint.setHSL(0.08 + 0.04 * r(), 0.1 + 0.15 * r(), 0.82 + 0.18 * r()));
    });
    m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true; group.add(m);
  });
  if (peb.length) {
    const pm = new THREE.InstancedMesh(rockShape(21, 0), mat, peb.length), q3 = new THREE.Object3D(), pt = new THREE.Color(); pm.frustumCulled = false;
    peb.forEach((f, n) => {
      const water = sampleGrid(L.level, f.x, f.z), ground = sampleGrid(L.H, f.x, f.z), y = Math.max(ground, water - 0.02);
      q3.position.set(f.x, y + 0.02, f.z); q3.rotation.set((r() - 0.5) * 0.4, r() * 6.28, (r() - 0.5) * 0.4); const sq = 0.8 + 0.5 * r(); q3.scale.set(f.size * sq, f.size * 0.7, f.size / sq); q3.updateMatrix(); pm.setMatrixAt(n, q3.matrix);
      pm.setColorAt(n, pt.setHSL(0.07 + 0.05 * r(), 0.1 + 0.25 * r(), 0.7 + 0.3 * r()));
    });
    pm.instanceMatrix.needsUpdate = true; if (pm.instanceColor) pm.instanceColor.needsUpdate = true; group.add(pm);
  }
  return { group, count: found.length + peb.length };
}
