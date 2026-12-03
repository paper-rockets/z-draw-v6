// PaintedWater.js - owner 2026-12-01: painted strokes become logical puddles, lakes and rivers. Sandbox only (water-sandbox.html).
// Puddle = still mirror. Lake = mild waves and shore waves that wash up the beach, no current. River = runs the way it was drawn.
// All strokes are worked out together on one grid, so water that touches is one body. One mesh, one draw.
import * as THREE from 'three';
import { WATER_NET_GLSL, waterNetTexture } from './ToonWaterBrush.js';

const clamp = THREE.MathUtils.clamp;
const lerp = THREE.MathUtils.lerp;
const ease = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

function hash(x, z, seed) {
  let h = Math.imul(x, 374761393) ^ Math.imul(z, 668265263) ^ Math.imul(seed, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
function noise(x, z, seed) {
  const ix = Math.floor(x), iz = Math.floor(z), fx = x - ix, fz = z - iz;
  const u = fx * fx * (3 - 2 * fx), v = fz * fz * (3 - 2 * fz);
  return lerp(lerp(hash(ix, iz, seed), hash(ix + 1, iz, seed), u), lerp(hash(ix, iz + 1, seed), hash(ix + 1, iz + 1, seed), u), v);
}
const fbm = (x, z, s) => (noise(x, z, s) - 0.5) + (noise(x * 2.1 + 5, z * 2.1 - 3, s + 9) - 0.5) * 0.5;

// ---- the drawn line ------------------------------------------------------------------------------------------------
function tidy(pts, step, closed) {
  let p = pts.filter((a, i) => !i || Math.hypot(a.x - pts[i - 1].x, a.z - pts[i - 1].z) > 1e-3);
  if (p.length < 2) return p;
  if (closed) p = [...p, p[0]];
  const out = [p[0]];
  let left = step;
  for (let i = 1; i < p.length; i++) {
    let ax = p[i - 1].x, az = p[i - 1].z, len = Math.hypot(p[i].x - ax, p[i].z - az);
    while (len >= left) {
      const k = left / len; ax += (p[i].x - ax) * k; az += (p[i].z - az) * k;
      out.push({ x: ax, z: az }); len -= left; left = step;
    }
    left -= len;
  }
  const end = p[p.length - 1], tail = out[out.length - 1], gap = Math.hypot(tail.x - end.x, tail.z - end.z);
  if (closed) { if (gap < step * 0.5 && out.length > 3) out.pop(); }
  else if (gap > step * 0.2) out.push(end);
  const n = out.length;
  for (let pass = 0; pass < (closed ? 14 : 4); pass++) { // a shaky hand comes out as a soft bend
    const old = out.map((a) => ({ ...a }));
    for (let i = closed ? 0 : 1; i < (closed ? n : n - 1); i++) {
      const a = old[(i + n - 1) % n], b = old[(i + 1) % n];
      out[i] = { x: old[i].x * 0.5 + (a.x + b.x) * 0.25, z: old[i].z * 0.5 + (a.z + b.z) * 0.25 };
    }
  }
  return out;
}

/** What a drawn stroke is: a tap = puddle, a loop or a scribble = lake, a line = river. */
export function waterKind(points, size) {
  const r = 0.24 * size;
  let len = 0, area = 0, x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
  points.forEach((p, i) => {
    const q = points[(i + 1) % points.length];
    if (i < points.length - 1) len += Math.hypot(q.x - p.x, q.z - p.z);
    area += (p.x * q.z - q.x * p.z) / 2;
    x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); z0 = Math.min(z0, p.z); z1 = Math.max(z1, p.z);
  });
  const diag = Math.hypot(x1 - x0, z1 - z0), a = points[0], b = points[points.length - 1];
  const loop = len > r * 3 && Math.hypot(a.x - b.x, a.z - b.z) < Math.max(r * 1.2, len * 0.22) && Math.abs(area) > r * r * 0.8;
  const scribble = len > r * 4 && diag < len * 0.4;
  const kind = len < r * 1.5 ? 'puddle' : (loop || scribble) ? (diag < r * 2 ? 'puddle' : 'lake') : 'river';
  return { kind, len, area: Math.abs(area), loop };
}

export function shapeOf(stroke, index) {
  const { points, size, seed } = stroke;
  const r = 0.24 * size, info = waterKind(points, size);
  const kind = stroke.kind === 'auto' ? info.kind : stroke.kind;
  const tap = info.len < r * 1.5;
  const fill = !tap && kind !== 'river' && (info.loop || (kind === 'lake' && info.area > r * r * 1.5));
  const line = tap ? [points[0]] : tidy(points, Math.max(0.05 * size, info.len / 80), fill);
  const n = line.length;
  const at = [0]; for (let i = 1; i < n; i++) at[i] = at[i - 1] + Math.hypot(line[i].x - line[i - 1].x, line[i].z - line[i - 1].z);
  const total = at[n - 1] || 1;
  let bend = line.map((p, i) => {
    if (i < 2 || i > n - 3) return 0;
    const a = line[i - 2], b = line[i + 2];
    const ux = p.x - a.x, uz = p.z - a.z, vx = b.x - p.x, vz = b.z - p.z;
    return Math.atan2(ux * vz - uz * vx, ux * vx + uz * vz) / Math.max(at[i + 2] - at[i], 1e-4) * r;
  });
  for (let k = 0; k < 6; k++) { const old = bend; bend = old.map((b, i) => (old[Math.max(0, i - 1)] + b * 2 + old[Math.min(n - 1, i + 1)]) / 4); }
  const reach = kind === 'lake' ? (tap ? r * 3.4 : r * 2.4) : r * 1.9;
  const box = line.reduce((b, p) => [Math.min(b[0], p.x), Math.max(b[1], p.x), Math.min(b[2], p.z), Math.max(b[3], p.z)], [1e9, -1e9, 1e9, -1e9]);
  const halfWidth = (s) => r * (0.34 + 0.38 * ease(0, 1, s / total) + 0.2 * (noise(s / r * 0.6, 1.5, seed) - 0.5))
    * (0.35 + 0.65 * ease(0, r * 2.2, s));
  // how far inside the shore a point is (below 0 = dry), and for a river where along and across it lies
  const evalAt = (x, z) => {
    const warp = kind === 'lake' ? r * 0.6 : kind === 'puddle' ? r * 0.42 : r * 0.1;
    const f = (kind === 'lake' ? 0.55 : kind === 'puddle' ? 1.0 : 1.6) / r;
    const px = x + fbm(x * f + 3.1, z * f, seed) * warp, pz = z + fbm(x * f, z * f + 7.7, seed + 3) * warp;
    let best = 1e9, s = 0, lat = 0, tx = 1, tz = 0, bn = 0, inside = false;
    if (n === 1) best = Math.hypot(px - line[0].x, (pz - line[0].z) * 1.25);
    const m = fill ? n : n - 1;
    for (let i = 0; i < m; i++) {
      const a = line[i], b = line[(i + 1) % n], dx = b.x - a.x, dz = b.z - a.z, l2 = dx * dx + dz * dz || 1e-9;
      const k = clamp(((px - a.x) * dx + (pz - a.z) * dz) / l2, 0, 1);
      const d = Math.hypot(px - a.x - dx * k, pz - a.z - dz * k);
      if (d < best) {
        best = d; const l = Math.sqrt(l2); tx = dx / l; tz = dz / l;
        s = at[i] + l * k; lat = (px - a.x) * -tz + (pz - a.z) * tx; bn = lerp(bend[i], bend[(i + 1) % n], k);
      }
      if (fill && (a.z > pz) !== (b.z > pz) && px < dx * (pz - a.z) / dz + a.x) inside = !inside;
    }
    if (kind === 'river') {
      const w = halfWidth(s);
      return { d: w - best, s: s + index * 7.3, lat, w, side: clamp(lat / w, -1.4, 1.4), tx, tz, bn };
    }
    if (fill) return { d: (inside ? best : -best) + r * 0.25 };
    if (kind === 'lake') return { d: (tap ? r * 2.3 : r * (0.9 + 0.75 * Math.sin(Math.PI * clamp(s / total, 0.06, 0.94)))) - best };
    // a drawn puddle line: a row of pools, some joined, some apart
    return { d: r * (tap ? 0.85 : 0.2 + 0.75 * noise(s / (r * 1.15) + 0.5, 4.2, seed)) - best };
  };
  return { kind, evalAt, r, line, at, total, halfWidth, box: [box[0] - reach, box[1] + reach, box[2] - reach, box[3] + reach] };
}

// ---- all strokes on one grid ---------------------------------------------------------------------------------------
const RIM = 0.2; // metres of beach / bank / damp ground drawn round the water
const smax = (a, b, k) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.max(a, b) + h * h * k * 0.25; };

const remembered = new WeakMap();
const inBox = (sh, cell, pad) => ({ i0: Math.floor((sh.box[0] - pad) / cell), i1: Math.ceil((sh.box[1] + pad) / cell), j0: Math.floor((sh.box[2] - pad) / cell), j1: Math.ceil((sh.box[3] + pad) / cell) });
function workedOut(stroke, index, sh, cell, pad) {
  const key = `${index}/${cell}`, old = remembered.get(stroke);
  if (old && old.key === key) return old;
  const b = inBox(sh, cell, pad), w = b.i1 - b.i0 + 1, d = new Float32Array(w * (b.j1 - b.j0 + 1)).fill(-9), v = sh.kind === 'river' ? new Float32Array(d.length * 7) : null;
  const ask = (i, j) => sh.evalAt(i * cell, j * cell);
  const jump = 6;
  for (let j = b.j0; j <= b.j1; j += jump) for (let i = b.i0; i <= b.i1; i += jump) {
    if (ask(i + jump / 2, j + jump / 2).d < -pad - jump * cell * 1.6) continue; // a dry block far from the water
    for (let y = j; y < Math.min(j + jump, b.j1 + 1); y++) for (let x = i; x < Math.min(i + jump, b.i1 + 1); x++) {
      const c = (y - b.j0) * w + x - b.i0, e = ask(x, y); d[c] = e.d;
      if (v) v.set([e.s, e.lat, e.w, e.side, e.tx, e.tz, e.bn], c * 7);
    }
  }
  const made = { key, ...b, w, d, v };
  remembered.set(stroke, made);
  return made;
}

export function buildPaintedWater(strokes) {
  const shapes = strokes.map((st, k) => shapeOf(st, k));
  if (!shapes.length) return null;
  const pad = RIM + 0.08;
  const lo = (k) => Math.min(...shapes.map((sh) => sh.box[k])) - pad - 0.1, hi = (k) => Math.max(...shapes.map((sh) => sh.box[k])) + pad + 0.1;
  const spare = (hi(1) - lo(0)) * (hi(3) - lo(2)), cell = spare < 64 ? 0.022 : spare < 160 ? 0.032 : 0.05;
  const oi = Math.floor(lo(0) / cell), oj = Math.floor(lo(2) / cell), x0 = oi * cell, z0 = oj * cell, x1 = hi(1), z1 = hi(3);
  const W = Math.ceil((x1 - x0) / cell) + 1, H = Math.ceil((z1 - z0) / cell) + 1, N = W * H;
  const arr = (v = 0) => new Float32Array(N).fill(v);
  const D = arr(-9), lakeD = arr(-9), puddleD = arr(-9), riverD = arr(-9);
  const s = arr(), lat = arr(), flowX = arr(), flowZ = arr(), conf = arr(1), bed = arr();
  const owner = new Int16Array(N).fill(-1);
  shapes.forEach((sh, k) => {
    const m = workedOut(strokes[k], k, sh, cell, pad);
    for (let j = m.j0; j <= m.j1; j++) for (let i = m.i0; i <= m.i1; i++) {
      const n = (j - m.j0) * m.w + i - m.i0, v = m.v, e = { d: m.d[n] };
      if (e.d < -0.5) continue;
      if (v) { const o = n * 7; e.s = v[o]; e.lat = v[o + 1]; e.w = v[o + 2]; e.side = v[o + 3]; e.tx = v[o + 4]; e.tz = v[o + 5]; e.bn = v[o + 6]; }
      const c = (j - oj) * W + i - oi;
      D[c] = D[c] < -8 ? e.d : smax(D[c], e.d, sh.r * 0.35);
      const own = sh.kind === 'lake' ? lakeD : sh.kind === 'puddle' ? puddleD : riverD;
      if (sh.kind === 'river' && e.d > riverD[c]) {
        const speed = clamp(1 - e.side * e.side * 0.75, 0.12, 1) * clamp(0.1 / e.w, 0.7, 1.4); // quick in the middle, slow at the banks, quicker where narrow
        s[c] = e.s; lat[c] = e.lat; owner[c] = k; flowX[c] = e.tx * speed; flowZ[c] = e.tz * speed;
        bed[c] = e.w * Math.max(0, 1 - e.side * e.side) * clamp(1 - e.bn * e.side * 1.1, 0.25, 1.9); // deep outside a bend, shallow inside
      }
      own[c] = Math.max(own[c], e.d);
    }
  });
  // true round distance to the shore of the joined water: columns first, then rows
  const dist = arr(), far = 1e6, col = new Float64Array(W), hull = new Int32Array(W), from = new Float64Array(W + 1);
  for (let c = 0; c < N; c++) dist[c] = D[c] > 0 ? far : 0;
  for (let c = W; c < N; c++) dist[c] = Math.min(dist[c], dist[c - W] + 1);
  for (let c = N - W - 1; c >= 0; c--) dist[c] = Math.min(dist[c], dist[c + W] + 1);
  for (let j = 0; j < H; j++) {
    const o = j * W;
    for (let i = 0; i < W; i++) col[i] = Math.min(dist[o + i], far) ** 2;
    let k = 0; hull[0] = 0; from[0] = -Infinity; from[1] = Infinity;
    for (let i = 1; i < W; i++) {
      const cut = () => (col[i] + i * i - col[hull[k]] - hull[k] * hull[k]) / (2 * (i - hull[k]));
      let x = cut(); while (k > 0 && x <= from[k]) { k--; x = cut(); }
      k++; hull[k] = i; from[k] = x; from[k + 1] = Infinity;
    }
    k = 0;
    for (let i = 0; i < W; i++) { while (from[k + 1] < i) k++; dist[o + i] = Math.sqrt((i - hull[k]) ** 2 + col[hull[k]]) * cell; }
  }
  for (let c = 0; c < N; c++) if (D[c] > 0) D[c] = lerp(D[c], Math.max(dist[c] - cell * 0.5, 0.001), ease(0.02, 0.1, D[c]));
  const blur = (src, passes, step = 1) => {
    let a = Float32Array.from(src), b = arr();
    for (let k = 0; k < passes; k++) {
      b.set(a);
      const w = W * step; for (let j = step; j < H - step; j++) for (let c = j * W + step, e = j * W + W - step; c < e; c++) b[c] = a[c] * 0.4 + (a[c - step] + a[c + step] + a[c - w] + a[c + w]) * 0.15;
      [a, b] = [b, a];
    }
    return a;
  };
  const clean = D.map((v) => Math.max(v, -RIM - 0.1));
  const soft = blur(blur(clean, 6), 18, 2), near = blur(clean, 2);
  const lake = arr(), river = arr();
  for (let c = 0; c < N; c++) {
    // who rules here: a river runs out into a lake over a short stretch instead of stopping at a line
    const a = Math.exp(lakeD[c] / 0.06), b = Math.exp(riverD[c] / 0.06), p = Math.exp(puddleD[c] / 0.06), sum = a + b + p || 1;
    lake[c] = a / sum; river[c] = b / sum;
  }
  const lakeS = blur(lake, 6), riverS = blur(river, 6);
  for (let j = 1; j < H - 1; j++) for (let i = 1; i < W - 1; i++) { // where two rivers meet, the current lines fade into each other
    const c = j * W + i, o = owner[c];
    if (o >= 0) for (const m of [c + 1, c + W]) if (owner[m] >= 0 && (owner[m] !== o || Math.abs(s[m] - s[c]) > cell * 5 || Math.abs(lat[m] - lat[c]) > cell * 5)) { conf[c] = 0; conf[m] = 0; }
  }
  const confS = blur(conf, 8).map((v, c) => conf[c] ? ease(0.55, 0.98, v) : 0);
  const fx = blur(flowX, 5), fz = blur(flowZ, 5), bedS = blur(bed, 3);
  let deepest = 0.1; for (let c = 0; c < N; c++) if (lake[c] > 0.5 && D[c] > deepest) deepest = D[c];
  const scale = clamp(deepest * 0.42, 0.08, 0.32); // a small pond deepens over a short way, a big lake has a wide shelf
  const map = new Int32Array(N).fill(-1), pos = [], A = [], B = [], C = [], index = [];
  const vert = (i, j) => {
    const c = j * W + i; if (map[c] >= 0) return map[c];
    const x = x0 + i * cell, z = z0 + j * cell, d = near[c], w = Math.max(d, 0);
    const l = lakeS[c], rv = riverS[c], pu = Math.max(0, 1 - l - rv);
    const lakeDeep = 0.34 * (1 - Math.exp(-w / scale)) * (0.85 + 0.3 * noise(x * 2.3, z * 2.3, 5));
    const riverDeep = Math.min(bedS[c] * 1.5, w * 1.8 + 0.01) * (0.8 + 0.4 * noise(x * 4, z * 4, 8));
    const inner = i > 0 && i < W - 1 && j > 0 && j < H - 1;
    const gx = inner ? soft[c + 1] - soft[c - 1] : 0, gz = inner ? soft[c + W] - soft[c - W] : 0, gl = Math.hypot(gx, gz);
    const flat = ease(0.2 * cell, 1.2 * cell, gl); // the middle of the lake has no shore direction
    map[c] = pos.length / 3;
    pos.push(x, 0, z);
    A.push(d, soft[c], l * lakeDeep + rv * riverDeep + pu * 0.035 * (1 - Math.exp(-w / 0.06)), confS[c]);
    B.push(l, rv, s[c], lat[c]);
    C.push(fx[c], fz[c], gx / (gl || 1) * flat, gz / (gl || 1) * flat);
    return map[c];
  };
  for (let j = 0; j < H - 1; j++) for (let i = 0; i < W - 1; i++) {
    const c = j * W + i;
    if (Math.max(near[c], near[c + 1], near[c + W], near[c + W + 1]) < -RIM - 0.02) continue;
    const a = vert(i, j), b = vert(i + 1, j), d = vert(i, j + 1), e = vert(i + 1, j + 1);
    if ((i + j) & 1) index.push(a, d, b, b, d, e); else index.push(a, d, e, a, e, b);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('aA', new THREE.Float32BufferAttribute(A, 4)); // shore distance, soft shore distance, depth, 0 where rivers meet
  g.setAttribute('aB', new THREE.Float32BufferAttribute(B, 4)); // how much lake, how much river, along the river, across it
  g.setAttribute('aC', new THREE.Float32BufferAttribute(C, 4)); // current, direction away from the shore
  g.setIndex(index);
  return g;
}

// ---- look ----------------------------------------------------------------------------------------------------------
const SHARED = /* glsl */`
uniform float uTime, uWaves; uniform vec2 uWind;
float h1(float n){ n = fract(n*0.1031); n *= n + 33.33; n *= n + n; return fract(n); }
float h2(vec2 p){ vec3 q = fract(vec3(p.xyx)*0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y)*q.z); }
float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0 - 2.0*f);
  return mix(mix(h2(i), h2(i + vec2(1,0)), f.x), mix(h2(i + vec2(0,1)), h2(i + vec2(1,1)), f.x), f.y); }
const float WK = 6.2, WF = 0.30;                     // shore waves: 16 cm apart, one every 3.3 s
float shoreLag(vec2 p){ return 2.1*vn(p*1.25) + 0.5*vn(p*3.3 + 7.0); }
float waveSize(float id, vec2 p){ return 0.4 + 0.6*mix(h1(id + 40.0), vn(p*1.3 + id*3.7), 0.6); } // no two waves alike
float windward(vec2 inward){ return 0.42 + 0.58*smoothstep(-0.7, 0.8, -dot(inward, uWind)); } // the shore the wind blows at gets more
float crest(float u){ return smoothstep(0.0, 0.16, u)*(1.0 - u)*(1.0 - u); }
// mild open-lake waves: height (x) and slope (yz)
vec3 lakeWaves(vec2 p){
  vec3 r = vec3(0.0); float bend = 1.7*vn(p*0.8 + 3.0);
  for (int i = 0; i < 5; i++) {
    float fi = float(i), a = (fi - 2.0)*0.62 + sin(fi*4.1)*0.3, c = cos(a), s = sin(a);
    vec2 d = vec2(uWind.x*c - uWind.y*s, uWind.x*s + uWind.y*c);
    float k = 9.0*pow(1.52, fi), am = 0.0042*pow(0.64, fi);
    float ph = dot(d, p)*k - uTime*sqrt(9.8*k)*0.16 + fi*2.1 + bend*(1.0 + fi*0.5);
    r += vec3(am*sin(ph), am*k*cos(ph)*d);
  }
  return r;
}
`;
const VERT = /* glsl */`
attribute vec4 aA, aB, aC;
varying vec4 vA, vB, vC; varying vec3 vPos;
${SHARED}
void main(){
  vA = aA; vB = aB; vC = aC; vec3 p = position;
  float lift = aB.x*uWaves*smoothstep(0.02, 0.2, aA.x);
  if (lift > 0.0) {
    p.y += lakeWaves(p.xz).x*lift;
    float ph = aA.y*WK + uTime*WF + shoreLag(p.xz);
    p.y += crest(fract(ph))*0.016*waveSize(floor(ph), p.xz)*windward(aC.zw)*lift*(1.0 - smoothstep(0.06, 0.40, aA.y));
  }
  p.y += 0.012; vPos = p;
  gl_Position = projectionMatrix*viewMatrix*vec4(p, 1.0);
}`;
const FRAG = /* glsl */`
varying vec4 vA, vB, vC; varying vec3 vPos;
uniform float uToon, uFlow; uniform vec3 uSun;
${WATER_NET_GLSL}
${SHARED}
float ripple(vec2 q){ return vn(q*vec2(16.0, 46.0))*0.6 + vn(q*vec2(37.0, 95.0) + 9.0)*0.28 + vn(q*vec2(7.0, 20.0) + 4.0)*0.5; }
vec3 sky(vec3 r){
  float up = clamp(r.y, 0.0, 1.0);
  vec3 c = mix(vec3(0.80, 0.87, 0.90), vec3(0.28, 0.52, 0.83), pow(up, 0.55));
  vec2 k = r.xz/(up + 0.25)*2.2 + uTime*0.006;
  float cl = vn(k)*0.6 + vn(k*2.3 + 3.0)*0.4;
  return mix(c, vec3(0.97, 0.98, 1.0), smoothstep(0.48, 0.78, cl)*0.85);
}
vec4 pebbles(vec2 p){ // colour + height of small stones
  vec2 i = floor(p), f = fract(p); float d1 = 9.0, d2 = 9.0; vec2 id = vec2(0.0);
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 o = vec2(float(x), float(y)); vec2 c = i + o; vec2 r = o + vec2(h2(c), h2(c + 17.0))*0.8 + 0.1 - f;
    float d = dot(r, r); if (d < d1) { d2 = d1; d1 = d; id = c; } else if (d < d2) d2 = d;
  }
  float e = smoothstep(0.02, 0.20, sqrt(d2) - sqrt(d1))*smoothstep(0.62, 0.40, sqrt(d1) + 0.25*h2(id + 9.0) + 0.10*(vn(p*3.0) - 0.5)); // rounded, some small, gaps between
  vec3 c = mix(vec3(0.42, 0.40, 0.37), vec3(0.76, 0.70, 0.60), h2(id + 5.0));
  c = mix(c, vec3(0.55, 0.45, 0.36), step(0.8, h2(id + 2.0)));
  return vec4(c*(1.08 - 0.45*d1), e);
}
vec3 lin(vec3 c){ return c*(c*(c*0.305306011 + 0.682171111) + 0.012522878); }
void main(){
  vec2 p = vPos.xz; float t = uTime, sd = vA.x, lake = clamp(vB.x, 0.0, 1.0), river = clamp(vB.y, 0.0, 1.0);
  float puddle = clamp(1.0 - lake - river, 0.0, 1.0);
  if (sd < -0.2) discard;
  vec3 V = normalize(cameraPosition - vPos);
  float px = length(fwidth(p)); // metres per screen dot
  vec2 inward = vC.zw;

  // ---- shore: each wave runs up the beach, stops, and slides back
  float lag = shoreLag(p), facing = windward(inward), beat = t*WF + lag, id = floor(beat), tau = beat - id;
  float size = waveSize(id, p)*facing*lake*uWaves;
  float run = smoothstep(0.0, 0.26, tau)*(1.0 - smoothstep(0.30, 0.96, tau));
  float reach = 0.085*size;
  float ragged = (vn(p*17.0) - 0.5)*0.022 + (vn(p*52.0 + 3.0) - 0.5)*0.008;
  float E = sd + reach*run - 0.012*lake*uWaves + ragged*mix(0.5, 1.0, lake*run + river*0.4);
  E += river*0.004*sin(t*2.2 + vB.z*30.0);
  float aa = max(fwidth(E), 0.0004), wet = smoothstep(-aa, aa, E);

  // ---- the ground round it: beach, stony bank or just damp earth
  float g1 = vn(p*9.0), g2 = vn(p*130.0);
  vec3 sand = mix(vec3(0.80, 0.70, 0.52), vec3(0.89, 0.81, 0.64), g1)*(1.0 + 0.08*(g2 - 0.5)*smoothstep(0.02, 0.0, px));
  vec4 st = sd < 0.12 && puddle < 0.9 ? pebbles(p*mix(34.0, 22.0, river)) : vec4(0.0);
  float stony = clamp(river*0.85 + lake*smoothstep(0.62, 0.8, vn(p*3.3 + 20.0))*0.8, 0.0, 1.0)*(1.0 - puddle);
  stony *= 1.0 - smoothstep(0.006, 0.02, px)*0.6;
  vec3 mud = mix(vec3(0.36, 0.29, 0.21), vec3(0.45, 0.37, 0.27), g1);
  vec3 dry = mix(sand, mix(mud*1.25, st.rgb, st.a), stony);
  dry = mix(dry, mud, puddle*0.9);
  float damp = 1.0 - smoothstep(0.0, 1.0, (-sd - 0.095*facing*uWaves*lake)/0.045);      // sand the last waves reached stays dark
  vec3 ground = dry*mix(vec3(1.0), vec3(0.60, 0.57, 0.55), damp);
  if (uToon > 0.5) ground = mix(ground, ground*1.06 + 0.02, 0.5);
  float rimW = mix(0.16, 0.10, river) - 0.075*puddle;
  float rim = smoothstep(-rimW, -rimW*0.45, sd + (vn(p*11.0) - 0.5)*0.07 + (vn(p*47.0) - 0.5)*0.025);

  // ---- surface slope
  vec2 slope = vec2(0.0); float crestFoam = 0.0, crestH = 0.0;
  if (lake > 0.01) {
    slope += lakeWaves(p).yz*lake*uWaves*smoothstep(0.0, 0.16, sd)*(1.0 - smoothstep(0.01, 0.05, px)*0.7);
    float nearShore = (1.0 - smoothstep(0.06, 0.40, vA.y))*smoothstep(-0.01, 0.03, E)*mix(1.0, smoothstep(0.42, 0.72, vn(p*1.9 + vec2(t*0.07, 5.0))), smoothstep(0.08, 0.26, vA.y));
    float ph = vA.y*WK + beat, u = fract(ph), ws = waveSize(floor(ph), p)*facing*lake*uWaves;
    float steep = 0.016*ws*nearShore*(0.55 + 0.45*smoothstep(0.35, 0.05, vA.y));
    crestH = crest(u)*ws*nearShore;
    slope += inward*(crest(min(u + 0.03, 1.0)) - crest(u))/0.03*WK*steep;
    float breaking = smoothstep(0.20, 0.04, vA.y)*smoothstep(0.30, 0.62, ws);
    crestFoam = smoothstep(0.02, 0.10, u)*(1.0 - smoothstep(0.13, 0.5, u))*breaking*nearShore;
  }
  float streak = 0.69, fast = 0.0;
  if (river > 0.01) { // the pattern rides the current; two copies take turns, so it never stretches out
    float speed = length(vC.xy); vec2 dir = vC.xy/max(speed, 1e-3), q = vB.zw; fast = speed*uFlow;
    float f0 = fract(t*0.32), f1 = fract(f0 + 0.5), w1 = abs(1.0 - 2.0*f0);
    vec2 a0 = q - vec2(1.15*fast*(f0 - 0.5), 0.0), a1 = q - vec2(1.15*fast*(f1 - 0.5), 0.0) + vec2(3.7, 1.3); float e = 0.0035;
    float r0 = ripple(a0), r1 = ripple(a1);
    float gx = mix(ripple(a0 + vec2(e, 0.0)) - r0, ripple(a1 + vec2(e, 0.0)) - r1, w1)/e;
    float gy = mix(ripple(a0 + vec2(0.0, e)) - r0, ripple(a1 + vec2(0.0, e)) - r1, w1)/e;
    float keep = river*vA.w*(1.0 - smoothstep(0.006, 0.03, px)*0.7)*smoothstep(0.0, 0.03, sd);
    slope += (dir*gx + vec2(-dir.y, dir.x)*gy)*0.0105*(0.35 + fast)*keep;
    streak = mix(0.69, mix(r0, r1, w1), keep);
  }
  slope += (vec2(vn(p*8.0 + t*vec2(0.22, 0.1)) - 0.5, vn(p*8.0 + 31.0 - t*vec2(0.12, 0.2)) - 0.5))*mix(0.02, 0.007, puddle);
  vec3 N = normalize(vec3(-slope.x, 1.0, -slope.y));
  float depth = max(vA.z, 0.0)*smoothstep(-0.005, 0.05, E) + 0.2*run*reach;

  // ---- foam: lace on the breaking wave and along the edge of the water running up
  vec4 net = netAt(p - inward*run*reach*0.8, 0.055, t*0.35);
  float far = smoothstep(0.25, 0.6, fwidth(net.r));
  float lip = lake*uWaves*(1.0 - smoothstep(0.0, 0.016 + 0.04*run*size, E))*(0.35 + 0.65*run)*smoothstep(0.1, 0.5, size);
  float amount = max(crestFoam*0.95, lip);
  // the wash: lace thinning out behind the edge as the water slides back
  amount = max(amount, lake*uWaves*0.46*facing*(1.0 - smoothstep(0.02, 0.17, sd + reach*run))*smoothstep(0.3, 0.7, vn(p*5.0 + 9.0))*(0.45 + 0.55*run));
  amount = clamp(amount, 0.0, 1.0);
  // river foam: where it is quick, and in lines at the banks
  float rough = river*vA.w*smoothstep(0.50, 0.95, fast)*smoothstep(0.35, 0.65, vn(vec2(vB.z*2.6, vB.w*3.0 + 2.0)));
  float line = smoothstep(0.86, 1.02, streak)*rough;
  float bank = river*(1.0 - smoothstep(0.0, 0.016, sd + 0.02*(vn(vB.zw*14.0) - 0.6)))*0.45*smoothstep(0.4, 0.8, fast);
  float lace = mix(foamLaceAt(net, 1.0, amount), amount*0.6, far);
  float foam = clamp(max(max(lace, smoothstep(0.55, 1.0, lip)*0.95), max(line*0.8, bank)), 0.0, 1.0);

  vec3 col;
  if (uToon > 0.5) {
    float d01 = 1.0 - exp(-depth/0.13) + (vn(p*4.0) - 0.5)*0.07*lake;
    vec3 shallow = mix(vec3(0.49, 0.92, 0.84), vec3(0.45, 0.88, 0.90), river);
    col = mix(shallow, vec3(0.17, 0.75, 0.83), smoothstep(0.05, 0.42, d01)); col = mix(col, vec3(0.07, 0.48, 0.76), smoothstep(0.36, 0.95, d01));
    vec3 pool = mix(vec3(0.60, 0.84, 0.90), vec3(0.45, 0.72, 0.86), smoothstep(0.1, 0.3, d01));
    float glass = aaStep(0.56, vn(p*vec2(5.0, 9.0) + vec2(0.0, 3.0) + slope*4.0));
    col = mix(col, mix(pool, vec3(0.88, 0.96, 0.98), glass*0.55), puddle);                     // a puddle mirrors soft clouds
    col = mix(col, vec3(0.90, 1.0, 0.97), lightNet(p + slope*0.02, 0.10, t*0.55, 0.075)*lake*mix(0.42, 0.16, d01));
    float lit = dot(N.xz, normalize(uSun.xz));
    col *= 1.0 + lake*(0.16*smoothstep(0.02, 0.05, lit) - 0.10*smoothstep(0.02, 0.05, -lit));
    col = mix(col, vec3(0.80, 0.97, 0.96), clamp(crestH*0.75, 0.0, 0.5));                      // light through each shore wave
    col = mix(col, vec3(0.86, 0.99, 0.98), aaStep(0.80, streak)*0.55*river*vA.w);              // painted current lines
    col *= mix(vec3(1.0), vec3(0.80, 0.90, 0.97), smoothstep(0.62, 0.50, streak)*0.8*river*vA.w);
    float edge = 1.0 - aaStep(0.005 + 0.008*vn(p*26.0 + t*0.15), E);
    foam = max(aaStep(0.35, foam), edge*mix(1.0, 0.55, puddle));
    col = mix(col, vec3(0.98, 1.0, 1.0), foam);
    col = mix(ground, col, max(mix(0.62, 1.0, smoothstep(0.0, 0.30, d01 + puddle*0.4)), foam));
  } else {
    // the bed, seen bent through the surface, deeper = further shifted, so it reads as real depth
    vec2 bp = p - V.xz/max(V.y, 0.5)*min(depth, 0.06 + sd*0.12)*0.4 - slope*min(depth, 0.1)*0.9;
    vec4 bs = puddle < 0.9 && depth < 0.3 ? pebbles(bp*mix(30.0, 22.0, river)) : vec4(0.0);
    vec3 bedSand = mix(vec3(0.62, 0.55, 0.40), vec3(0.74, 0.66, 0.50), vn(bp*7.0))*(0.9 + 0.14*vn(bp*60.0));
    vec3 bed = mix(bedSand*mix(1.0, 0.72, river), bs.rgb*0.85, bs.a*clamp(river*0.9 + lake*smoothstep(0.5, 0.75, vn(bp*2.6 + 20.0)), 0.0, 1.0)*(1.0 - smoothstep(0.006, 0.02, px)*0.5));
    bed = mix(bed, mud*0.62, puddle);
    bed += 0.28*lightNet(bp + slope*0.05, 0.085, t*0.6, 0.11)*(1.0 - puddle)*exp(-depth*8.0)*smoothstep(0.01, 0.04, depth);
    vec3 keepL = exp(-depth*mix(vec3(13.0, 4.6, 3.4), vec3(12.0, 6.0, 6.5), river));
    vec3 water = mix(vec3(0.045, 0.25, 0.30), vec3(0.09, 0.24, 0.23), river);
    col = lin(bed)*keepL + lin(water)*(1.0 - keepL);
    float lit = dot(N.xz, normalize(uSun.xz));
    col *= 1.0 + clamp(lit*1.6, -0.35, 0.5)*(1.0 - keepL.r);
    col += vec3(0.03, 0.12, 0.10)*crestH*0.5;
    float fres = 0.02 + 0.98*pow(1.0 - max(dot(N, V), 0.0), 5.0);
    vec3 R = reflect(-V, N); R.y = abs(R.y);
    col = mix(col, lin(sky(R)), clamp(fres*0.85 + puddle*0.30, 0.0, 0.85)*smoothstep(0.0, 0.012, E));
    float sp = max(dot(N, normalize(uSun + V)), 0.0);
    col += vec3(1.0, 0.95, 0.85)*(pow(sp, 420.0)*1.3 + pow(sp, 60.0)*0.05)*(1.0 - puddle*0.6)*smoothstep(0.0, 0.03, E);
    col = mix(col, vec3(0.82, 0.88, 0.88), foam*0.88);
    float sheet = smoothstep(0.0, 0.02, E)*0.75 + 0.25;
    col = mix(lin(ground), col, max(mix(sheet, 1.0, smoothstep(0.0, 0.05, depth)), foam));
    col = pow(max(col, 0.0), vec3(1.0/2.2));
  }
  col = mix(ground, col, wet);
  float alpha = max(rim*mix(0.97, 0.72, puddle), wet);
  if (alpha < 0.01) discard;
  gl_FragColor = vec4(lin(clamp(col, 0.0, 1.0)), alpha);
  #include <colorspace_fragment>
}`;

export function createPaintedWaterMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 }, uWaves: { value: 1 }, uFlow: { value: 1 }, uToon: { value: 1 },
      uWind: { value: new THREE.Vector2(0.8, 0.6) }, uSun: { value: new THREE.Vector3(4.5, 7.5, 5).normalize() }, tNet: { value: waterNetTexture() }
    },
    precision: 'highp', vertexShader: VERT, fragmentShader: FRAG, transparent: true
  });
}
