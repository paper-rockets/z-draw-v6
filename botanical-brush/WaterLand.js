// WaterLand.js - owner 2026-12-01 ('the water brush has to adapt to whatever terrain, perhaps dig'). Sandbox only.
// Works out, on any land: where the painted water lies, at which height, how it digs its bed and banks, which way rivers
// run (always downhill) and how big the waves may be (a small pond has small waves). Units: metres of the Super Water shader.
import * as THREE from 'three';
import { shapeOf, waterKind } from './PaintedWater.js';
import { analyse, downsample, partsOf, pathDown, planRiver, profile, smoothPath, sampleGrid as hydroSample } from './Hydrology.js';

const clamp = THREE.MathUtils.clamp, lerp = THREE.MathUtils.lerp;
const ease = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const smax = (a, b, k) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.max(a, b) + h * h * k * 0.25; };
export const SIZE = 480, N = 512, CELL = SIZE / N, HALF = SIZE / 2;

function hash(x, z) { let h = Math.imul(x, 374761393) ^ Math.imul(z, 668265263); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }
export function noise(x, z) {
  const i = Math.floor(x), j = Math.floor(z), f = x - i, g = z - j, u = f * f * (3 - 2 * f), v = g * g * (3 - 2 * g);
  return lerp(lerp(hash(i, j), hash(i + 1, j), u), lerp(hash(i, j + 1), hash(i + 1, j + 1), u), v);
}
const roll = (x, z) => noise(x, z) * 0.7 + noise(x * 2.1 + 5, z * 2.1 + 9) * 0.25 + noise(x * 4.3 + 1, z * 4.3 + 2) * 0.05;
export const LANDS = {
  hills: (x, z) => Math.max(0, roll(x * 0.0095 + 3.3, z * 0.0095 + 8.1) - 0.2) * 105,
  valley: (x, z) => { const c = 40 * Math.sin(z * 0.012), d = Math.abs(x - c); return 8 + 52 * ease(45, 220, d) + 24 * ease(150, -230, z) + roll(x * 0.013, z * 0.013) * 14 - 7; },
  flat: (x, z) => 6 + roll(x * 0.008, z * 0.008) * 1.6,
  // a plateau in the north, a wobbly rock face about 18 m high, a stepped slope below it and a low basin that spills east
  cliff: (x, z) => {
    const e = cliffEdge(x), u = z - e, side = 0.00028 * x * x, groove = (cx, w, d) => -d * Math.exp(-((x - cx) ** 2) / (2 * w * w));
    const top = 31 + 0.075 * Math.max(e - z, 0) + side + groove(6 * Math.sin(z * 0.02), 16, 2.2) + roll(x * 0.02, z * 0.02) * 3;
    const far = ease(110, 170, u);
    let low = 12.6 + side * (0.8 - 0.55 * far) + groove(8 * Math.sin(u * 0.03), 30, 1.5) + roll(x * 0.025 + 4, z * 0.025) * 1.6 - 0.02 * clamp(u, 0, 110);
    for (let k = 0; k < 4; k++) low -= 2.6 * ease(26 * k + 7, 26 * k + 16, u); // each step: a 29 % ramp, then a 2 % shelf
    low -= 6 * Math.exp(-((x - 5) ** 2 / 1800 + (u - 160) ** 2 / 1100)) + 0.045 * Math.max(x - 20, 0) * far - 0.07 * Math.max(0, u - 205) - 1.2 * far;
    return lerp(top, low, ease(-2.4, 2.4, u + 1.6 * (noise(x * 0.3, z * 0.3) - 0.5)));
  }
};
function cliffEdge(x) { return -48 + 11 * Math.sin(x * 0.024 + 0.8) + 5 * Math.sin(x * 0.067 + 2.1) + 6 * (noise(x * 0.045 + 7, 2.5) - 0.5); }

const pos = (i) => (i + 0.5) * CELL - HALF;
const cellOf = (x) => clamp(Math.round((x + HALF) / CELL - 0.5), 0, N - 1);

/** For every cell: the nearest marked cell. Two sweeps. */
function nearest(mark) {
  // the owner's own cell coordinates are kept beside it, so each test is a few typed-array reads (this runs on every rebuild)
  const own = new Int32Array(N * N).fill(-1), ox = new Int16Array(N * N), oz = new Int16Array(N * N), best = new Float32Array(N * N).fill(1e9);
  for (let c = 0; c < own.length; c++) if (mark[c]) { own[c] = c; ox[c] = c % N; oz[c] = (c / N) | 0; best[c] = 0; }
  const ask = (c, o, i, j) => {
    if (own[o] < 0) return; const dx = i - ox[o], dz = j - oz[o], d = dx * dx + dz * dz;
    if (d < best[c]) { best[c] = d; own[c] = own[o]; ox[c] = ox[o]; oz[c] = oz[o]; }
  };
  for (let pass = 0; pass < 1; pass++) { // one sweep down and one up: a second gave the same answer on test shapes at twice the cost
    for (let j = 0; j < N; j++) {
      for (let i = 0; i < N; i++) { const c = j * N + i; if (i) ask(c, c - 1, i, j); if (j) { ask(c, c - N, i, j); if (i) ask(c, c - N - 1, i, j); if (i < N - 1) ask(c, c - N + 1, i, j); } }
      for (let i = N - 2; i >= 0; i--) ask(j * N + i, j * N + i + 1, i, j);
    }
    for (let j = N - 1; j >= 0; j--) {
      for (let i = N - 1; i >= 0; i--) { const c = j * N + i; if (i < N - 1) ask(c, c + 1, i, j); if (j < N - 1) { ask(c, c + N, i, j); if (i) ask(c, c + N - 1, i, j); if (i < N - 1) ask(c, c + N + 1, i, j); } }
      for (let i = 1; i < N; i++) ask(j * N + i, j * N + i - 1, i, j);
    }
  }
  const dist = new Float32Array(N * N); for (let c = 0; c < dist.length; c++) dist[c] = Math.sqrt(best[c]) * CELL;
  return { own, dist };
}
function blur(src, passes, step = 1) {
  let a = Float32Array.from(src), b = Float32Array.from(src);
  const w = N * step;
  for (let k = 0; k < passes; k++) {
    for (let j = step; j < N - step; j++) for (let c = j * N + step, e = j * N + N - step; c < e; c++) b[c] = a[c] * 0.4 + (a[c - step] + a[c + step] + a[c - w] + a[c + w]) * 0.15;
    [a, b] = [b, a];
  }
  return a;
}
const smin = (a, b, k) => -smax(-a, -b, k);
/** Blur on a quarter-size picture and give it back full size: a smooth field (sigma about 6 m) for little work. */
const CS = 4, CN = N / CS;
function softly(src, passes = 9) {
  let a = new Float32Array(CN * CN), b = new Float32Array(CN * CN);
  for (let j = 0; j < CN; j++) for (let i = 0; i < CN; i++) { let t = 0; for (let y = 0; y < CS; y += 2) for (let x = 0; x < CS; x += 2) t += src[(j * CS + y) * N + i * CS + x]; a[j * CN + i] = t / 4; }
  for (let k = 0; k < passes; k++) {
    for (let j = 0; j < CN; j++) for (let i = 0; i < CN; i++) {
      const c = j * CN + i, l = i ? c - 1 : c, r = i < CN - 1 ? c + 1 : c, u = j ? c - CN : c, d = j < CN - 1 ? c + CN : c;
      b[c] = a[c] * 0.4 + (a[l] + a[r] + a[u] + a[d]) * 0.15;
    }
    [a, b] = [b, a];
  }
  return grow([a])[0];
}
/** Quarter-size pictures back to full size, bilinear, several at once (the weights are worked out once). */
function grow(list) {
  const outs = list.map(() => new Float32Array(N * N)), U0 = new Int32Array(N), UU = new Float32Array(N);
  for (let i = 0; i < N; i++) { const fu = clamp((i + 0.5) / CS - 0.5, 0, CN - 1.001); U0[i] = fu | 0; UU[i] = fu - U0[i]; }
  for (let j = 0; j < N; j++) {
    const v0 = U0[j], v = UU[j];
    for (let i = 0; i < N; i++) {
      const u = UU[i], c = v0 * CN + U0[i], w00 = (1 - u) * (1 - v), w10 = u * (1 - v), w01 = (1 - u) * v, w11 = u * v, o = j * N + i;
      for (let k = 0; k < list.length; k++) { const a = list[k]; outs[k][o] = a[c] * w00 + a[c + 1] * w10 + a[c + CN] * w01 + a[c + CN + 1] * w11; }
    }
  }
  return outs;
}
/** softly() for several fields at once. */
function softlyAll(srcs, passes = 9) {
  const small = srcs.map((src) => {
    let a = new Float32Array(CN * CN), b = new Float32Array(CN * CN);
    for (let j = 0; j < CN; j++) for (let i = 0; i < CN; i++) { let t = 0; for (let y = 0; y < CS; y += 2) for (let x = 0; x < CS; x += 2) t += src[(j * CS + y) * N + i * CS + x]; a[j * CN + i] = t / 4; }
    for (let k = 0; k < passes; k++) {
      for (let j = 0; j < CN; j++) for (let i = 0; i < CN; i++) {
        const c = j * CN + i, l = i ? c - 1 : c, r = i < CN - 1 ? c + 1 : c, u = j ? c - CN : c, d = j < CN - 1 ? c + CN : c;
        b[c] = a[c] * 0.4 + (a[l] + a[r] + a[u] + a[d]) * 0.15;
      }
      [a, b] = [b, a];
    }
    return a;
  });
  return grow(small);
}
export function sampleGrid(g, x, z) {
  const fx = clamp((x + HALF) / CELL - 0.5, 0, N - 1.001), fz = clamp((z + HALF) / CELL - 0.5, 0, N - 1.001);
  const i = fx | 0, j = fz | 0, u = fx - i, v = fz - j, c = j * N + i;
  return lerp(lerp(g[c], g[c + 1], u), lerp(g[c + N], g[c + N + 1], u), v);
}

const memory = new WeakMap(); // a stroke's shape is worked out once
function field(stroke, points) {
  const old = memory.get(stroke);
  if (old && old.points === points) return old;
  const sh = shapeOf({ ...stroke, points }, 0), pad = 9;
  const i0 = cellOf(sh.box[0] - pad), i1 = cellOf(sh.box[1] + pad), j0 = cellOf(sh.box[2] - pad), j1 = cellOf(sh.box[3] + pad);
  const w = i1 - i0 + 1, d = new Float32Array(w * (j1 - j0 + 1)).fill(-99), s = sh.kind === 'river' ? new Float32Array(d.length) : null, lat = s && new Float32Array(d.length), dist = s && new Float32Array(d.length), jump = 6;
  for (let j = j0; j <= j1; j += jump) for (let i = i0; i <= i1; i += jump) {
    if (sh.evalAt(pos(i + 2.5), pos(j + 2.5)).d < -pad - jump * CELL * 1.5) continue;
    for (let y = j; y < Math.min(j + jump, j1 + 1); y++) for (let x = i; x < Math.min(i + jump, i1 + 1); x++) {
      const k = (y - j0) * w + x - i0, e = sh.evalAt(pos(x), pos(y)); d[k] = e.d; if (s) { s[k] = e.s; lat[k] = e.lat; dist[k] = e.w - e.d; }
    }
  }
  const made = { points, sh, i0, i1, j0, j1, w, d, s, lat, dist };
  memory.set(stroke, made);
  return made;
}
const turned = new WeakMap(), traced = new Map(); // traced: made-up river strokes of springs and outlets, by their line

export function buildLand(strokes, ground) {
  const T = ground, total = N * N, ms = {}; let tick = performance.now(); const mark = (k) => { const t = performance.now(); ms[k] = t - tick; tick = t; };
  const still = new Float32Array(total).fill(-99), river = new Float32Array(total).fill(-99), puddle = new Float32Array(total).fill(-99);
  const S = new Float32Array(total), LAT = new Float32Array(total), riverLevel = new Float32Array(total), rapid = new Float32Array(total), riverW = new Float32Array(total);
  // painted water never reaches the edge of the world: it narrows and ends in a small pool well before it
  const pen = new Float32Array(total);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) pen[j * N + i] = 16 * (1 - ease(6, 36, Math.min(i, j, N - 1 - i, N - 1 - j) * CELL));
  const each = (f, fn) => { for (let j = f.j0; j <= f.j1; j++) for (let i = f.i0; i <= f.i1; i++) { const k = (j - f.j0) * f.w + i - f.i0; if (f.d[k] > -20) fn(j * N + i, k, f.d[k] - pen[j * N + i]); } };
  const drawn = [], springs = [], riverPool = new Float32Array(total), riverBar = new Float32Array(total);
  for (const st of strokes) {
    if (st.kind === 'spring') { springs.push(st); continue; }
    const kind = st.kind === 'auto' ? waterKind(st.points, st.size).kind : st.kind;
    if (kind === 'river') { drawn.push(st); continue; }
    const f = field(st, st.points);
    each(f, (c, k, dv) => { still[c] = still[c] < -50 ? dv : smax(still[c], dv, f.sh.r * 0.9); if (kind === 'puddle') puddle[c] = Math.max(puddle[c], dv); });
  }
  // every lake or puddle: one flat level, the lowest part of its rim, so it digs into a slope instead of hanging in the air
  const body = new Int16Array(total).fill(-1), bodies = [];
  for (let c0 = 0; c0 < total; c0++) {
    if (still[c0] <= 0 || body[c0] >= 0) continue;
    const id = bodies.length, queue = [c0], rim = []; let pud = 0, low = c0; body[c0] = id;
    for (let h = 0; h < queue.length; h++) {
      const c = queue[h]; let edge = false; if (puddle[c] > 0) pud++;
      for (const o of [c - 1, c + 1, c - N, c + N]) { if (o < 0 || o >= total || still[o] <= 0) edge = true; else if (body[o] < 0) { body[o] = id; queue.push(o); } }
      if (edge) { rim.push(T[c]); if (T[c] < T[low] || low === c0) low = c; }
    }
    rim.sort((a, b) => a - b);
    const isPuddle = pud > queue.length * 0.6;
    const radius = Math.sqrt(queue.length * CELL * CELL / Math.PI); // a pond is a metre or two deep in the middle, a puddle only a film
    bodies.push({ level: rim[Math.floor(rim.length * (isPuddle ? 0.25 : 0.12))] - (isPuddle ? 0.12 : 0.35), puddle: isPuddle, deep: 0, pond: clamp(0.1 + 0.3 * radius, 0.15, 2.2), radius, spill: low });
  }
  const levelAt = (x, z) => { const c = cellOf(z) * N + cellOf(x); return body[c] >= 0 ? bodies[body[c]].level : null; };
  const bodyAt = (p) => body[cellOf(p.z) * N + cellOf(p.x)];
  // drawn rivers: water runs downhill, whichever way it was drawn
  const rivers = drawn.map((st) => {
    const p0 = st.points[0], p1 = st.points[st.points.length - 1], a = levelAt(p0.x, p0.z) ?? sampleGrid(T, p0.x, p0.z), b = levelAt(p1.x, p1.z) ?? sampleGrid(T, p1.x, p1.z);
    let pts = st.points;
    if (b > a + 0.4) { if (!turned.has(st)) turned.set(st, [...st.points].reverse()); pts = turned.get(st); }
    return { st, pts };
  });
  // ---- water that finds its own way (Hydrology.js, on a 256 x 256 copy of the land): springs, and outlets of lakes that fill up ----
  const HN = 256, HC = SIZE / HN, hydro = { springs: [], outlets: [], ms: 0 };
  const small = (c) => (((c / N) | 0) >> 1) * HN + ((c % N) >> 1);
  const wetSmall = (skip) => { // 1 where the land already holds water (painted lakes, puddles, rivers so far): paths end there
    const sink = new Uint8Array(HN * HN);
    for (let c = 0; c < total; c++) if (body[c] >= 0 && !(skip && skip.has(body[c]))) sink[small(c)] = 1;
    for (const r of rivers) { const f = field(r.st, r.pts); each(f, (c, k, dv) => { if (dv > 0) sink[small(c)] = 1; }); }
    return sink;
  };
  const natural = new Map();
  const lakeOf = (ctx, b) => { // a hollow on the way becomes a lake: every cell of it below its spill level
    const key = ctx.tag + b; if (natural.has(key)) return natural.get(key);
    const B = ctx.basins[b], id = bodies.length, cells = [];
    for (let j = B.box.j0 * 2; j <= B.box.j1 * 2 + 1; j++) for (let i = B.box.i0 * 2; i <= B.box.i1 * 2 + 1; i++) {
      const c = j * N + i; if (ctx.label[(j >> 1) * HN + (i >> 1)] === b && T[c] < B.level && body[c] < 0 && (B.level - T[c]) * 8 > pen[c]) cells.push(c);
    }
    // a hollow that touches water the owner painted is not made a second lake beside it: two water sheets side by side showed as
    // square colour blocks and a stair-stepped line across the lake (owner pictures 2026-12-01)
    if (cells.length < 40 || cells.some((c) => still[c] > -12)) { natural.set(key, -1); return -1; }
    for (const c of cells) { body[c] = id; still[c] = Math.min((B.level - T[c]) * 8, 40) - pen[c]; }
    const radius = Math.sqrt(cells.length * CELL * CELL / Math.PI);
    bodies.push({ level: B.level, puddle: false, deep: 0, pond: clamp(0.1 + 0.3 * radius, 0.15, 2.2), radius, spill: cellOf(B.spillZ) * N + cellOf(B.spillX), natural: true });
    natural.set(key, id); return id;
  };
  const trace = (x, z, ctx, h, size, seed, list) => {
    const path = pathDown(x, z, ctx, { maxLength: 800 });
    const pts = smoothPath(path.points, 6, { groundAt: (px, pz) => hydroSample(h, HN, HC, px, pz) });
    for (const p of pts) if (p.basin >= 0 && lakeOf(ctx, p.basin) < 0) p.basin = -1; // too small for a lake: the stream just runs through
    let n = 0;
    for (const part of partsOf(pts)) {
      if (part.type === 'lake') continue;
      const line = pts.slice(part.from, part.to + 1).map((p) => ({ x: p.x, z: p.z }));
      let len = 0; for (let i = 1; i < line.length; i++) len += Math.hypot(line[i].x - line[i - 1].x, line[i].z - line[i - 1].z);
      if (len < 8) continue;
      // the same way as last time (the land changed somewhere else): the same stroke, so its shape is not worked out again
      const key = `${size},${seed + 31 * n},` + line.map((p) => `${p.x.toFixed(2)},${p.z.toFixed(2)}`).join(';');
      let st = traced.get(key);
      if (!st) { st = { kind: 'river', points: line, size, seed: seed + 31 * n, spring: true }; traced.set(key, st); }
      n++; used.add(key);
      rivers.push({ st, pts: st.points });
    }
    list.push({ x, z, end: path.end, points: pts.map((p) => ({ x: p.x, z: p.z, basin: p.basin })) });
  };
  mark('painted'); const t0 = performance.now(), used = new Set();
  let h = null;
  if (springs.length) {
    h = downsample(T, N, HN);
    const ctx = analyse(h, HN, HC, { sink: wetSmall(null), minDepth: 0.4, minArea: 60 }); ctx.tag = 'a';
    springs.forEach((st) => trace(st.points[0].x, st.points[0].z, ctx, h, clamp(st.size * 0.45, 20, 50), st.seed ?? 7, hydro.springs));
  }
  // a lake with water coming in and no way out gets an outlet stream from its lowest rim, downhill
  const into = new Map(), outOf = new Set();
  for (const r of rivers) { const a = bodyAt(r.pts[0]), b = bodyAt(r.pts[r.pts.length - 1]); if (a >= 0) outOf.add(a); if (b >= 0 && b !== a && !into.has(b)) into.set(b, r.st.size); }
  const need = [...into.keys()].filter((b) => !outOf.has(b) && !bodies[b].puddle && !bodies[b].natural);
  if (need.length) {
    const hb = Float32Array.from(h ?? downsample(T, N, HN)), wall = new Set(need);
    for (let c = 0; c < total; c++) if (body[c] >= 0 && wall.has(body[c])) hb[small(c)] = bodies[body[c]].level + 30; // the lake itself is a wall: the water has to leave
    const ctx = analyse(hb, HN, HC, { sink: wetSmall(wall), minDepth: 0.4, minArea: 60 }); ctx.tag = 'b';
    for (const b of need) { const c = bodies[b].spill; trace(pos(c % N), pos((c / N) | 0), ctx, hb, clamp(into.get(b) * 0.85, 26, 60), 900 + b, hydro.outlets); }
  }
  hydro.ms = performance.now() - t0; mark('hydrology');
  for (const k of [...traced.keys()]) if (!used.has(k)) traced.delete(k);
  // ---- every river: water level, width and white water from the land under its line (Hydrology profile + planRiver) ----
  let shift = 0;
  const falls = [], steps = [];
  const lin = (a, q) => { const i = Math.min(q | 0, a.length - 2), t = q - i; return i < 0 ? a[0] : a[i] + (a[i + 1] - a[i]) * t; };
  for (const { st, pts } of rivers) {
    const f = field(st, pts), sh = f.sh, len = sh.total, r = sh.r, seed = st.seed ?? 0;
    if (sh.line.length < 2) continue;
    // samples about 1 m apart along the line
    const m = Math.max(3, Math.ceil(len) + 1), step = len / (m - 1), P = [];
    for (let k = 0, g = 0; k < m; k++) {
      const t = k * step; while (g < sh.line.length - 2 && sh.at[g + 1] < t) g++;
      const a = sh.line[g], b = sh.line[g + 1], u = clamp((t - sh.at[g]) / Math.max(sh.at[g + 1] - sh.at[g], 1e-6), 0, 1);
      P.push({ x: lerp(a.x, b.x, u), z: lerp(a.z, b.z, u) });
    }
    const prof = profile(P, (x, z) => sampleGrid(T, x, z));
    // a lake is dug into its slope, so next to it the land under the line can seem to drop: that is no fall and no cascade
    { const wet = P.map((p) => levelAt(p.x, p.z) !== null), near = new Uint8Array(m);
      for (let i = 0, j = 0; i < m; i++) if (wet[i]) { for (j = i; j >= 0 && prof.s[i] - prof.s[j] < 6; j--) near[j] = 1; for (j = i; j < m && prof.s[j] - prof.s[i] < 6; j++) near[j] = 1; }
      prof.falls = prof.falls.filter((F) => { for (let k = F.k0; k <= F.k1; k++) if (near[k]) return false; return true; });
      const keep = new Uint8Array(m); for (const F of prof.falls) for (let k = F.k0; k <= F.k1; k++) keep[k] = 1;
      for (let i = 0; i < m; i++) if ((prof.cls[i] === 'fall' && !keep[i]) || (prof.cls[i] === 'cascade' && near[i])) prof.cls[i] = 'rapids'; }
    const plan = planRiver(prof, { fixed: P.map((p) => levelAt(p.x, p.z) ?? NaN) });
    const lev = plan.level, last = m - 1, cls = prof.cls;
    // a lake dug into a slope lies lower than the land at its shore: the river cuts down to it over a stretch (at most 10 %
    // drop per metre) instead of ending in a step at the shore. A real fall or cascade in the land is left as it is.
    for (let i = last - 1; i >= 0; i--) {
      if (levelAt(P[i].x, P[i].z) !== null || cls[i] === 'fall' || cls[i] === 'cascade') continue;
      const most = lev[i + 1] + Math.max(0.1, prof.slope[i] * 1.3 + 0.03) * (prof.s[i + 1] - prof.s[i]); // never steeper than the land itself
      if (lev[i] > most) lev[i] = most;
    }
    const wl = new Float32Array(m), wr = new Float32Array(m), wig = new Float32Array(m), bend = new Float32Array(m), pool = new Float32Array(m), white = new Float32Array(m);
    // bends: + = turning towards the +lat side (that side is the inside: a low bar; the other side a steeper cut bank)
    for (let i = 0; i < m; i++) {
      const a = P[Math.max(0, i - 5)], b = P[i], c = P[Math.min(last, i + 5)], ux = b.x - a.x, uz = b.z - a.z, vx = c.x - b.x, vz = c.z - b.z, lu = Math.hypot(ux, uz), lv = Math.hypot(vx, vz);
      bend[i] = lu > 0.5 && lv > 0.5 ? clamp((ux * vz - uz * vx) / (lu * lv) / ((lu + lv) * 0.5) * r * 1.4, -1, 1) : 0;
    }
    for (let p = 0; p < 4; p++) { const o = Float32Array.from(bend); for (let i = 1; i < last; i++) bend[i] = (o[i - 1] + o[i] * 2 + o[i + 1]) / 4; }
    const lips = plan.features.steps.map((q) => q.s);
    for (const F of plan.features.falls) {
      const sFoot = prof.s[F.k1];
      for (let i = 0; i < m; i++) { const s = prof.s[i]; if (s >= sFoot - 2 && s < sFoot + 16) pool[i] = Math.max(pool[i], 1 - ease(sFoot + 7, sFoot + 16, s)); }
    }
    // inside a lake or pond the river does not cut its own channel: it fans out to about 2.4 times its width over the first
    // few widths of still water and ends there (no deep trench along the shore, no channel across the lake)
    // (a river that leaves a lake starts at its shore: no fan there, it just narrows away within a width or two)
    const dIn = new Float32Array(m), dOut = new Float32Array(m);
    { let d = 1e9; for (let i = 0; i < m; i++) { d = levelAt(P[i].x, P[i].z) === null ? 0 : d + (i ? prof.s[i] - prof.s[i - 1] : 1e9); dIn[i] = d; }
      d = 1e9; for (let i = last; i >= 0; i--) { d = levelAt(P[i].x, P[i].z) === null ? 0 : d + (i < last ? prof.s[i + 1] - prof.s[i] : 1e9); dOut[i] = d; } }
    for (let i = 0; i < m; i++) {
      const s = prof.s[i], g = Math.max(prof.slope[i], 0), steepK = ease(0.02, 0.2, g), base = sh.halfWidth(s), b = bend[i];
      const into = dIn[i], fan = into === 0 ? 0 : into <= dOut[i] ? (1 + 1.4 * ease(0, 3 * base, into)) * (1 - ease(3 * base, 4.5 * base, into)) - 1 : -ease(0.5 * base, 2 * base, dOut[i]);
      // narrower and quicker where steep, wider and slower where flat, a little wider in bends, a wide plunge pool below a fall
      const wide = (1.22 - 0.45 * steepK) * (1 + 0.3 * Math.abs(b) * (1 - steepK)) * (1 + 0.9 * pool[i]) * (1 + fan);
      const nl = noise(s * 0.045 + seed * 1.7, 3.7) - 0.5 + 0.45 * (noise(s * 0.16 + seed, 8.1) - 0.5), nr = noise(s * 0.045 + seed * 1.7 + 50, 9.2) - 0.5 + 0.45 * (noise(s * 0.16 + seed + 20, 1.1) - 0.5);
      wl[i] = base * wide * (1 + 0.6 * nl) * (1 - 0.25 * Math.max(0, b)) * (1 + 0.12 * Math.max(0, -b)); // each bank on its own
      wr[i] = base * wide * (1 + 0.6 * nr) * (1 - 0.25 * Math.max(0, -b)) * (1 + 0.12 * Math.max(0, b));
      wig[i] = st.spring ? 0 : ease(0, 14, s) * ease(0, 14, len - s) * (noise(s * 0.03 + seed * 3.1, 5.5) - 0.5) * 2 * Math.min(0.35 * base + 1, 4); // a drawn line gets a small natural wiggle
      const c = cls[i];
      let wv = c === 'lake' ? 0 : c === 'fall' ? 0.35 : clamp(g, 0, 0.6);
      if (c === 'cascade') { wv = 0.05; for (const q of lips) if (s > q - 1.8 && s < q + 2.6) wv = 0.32; } // white on the drops, calmer pools between
      white[i] = Math.max(wv, 0.3 * pool[i]);
    }
    const off = shift; shift += len + 137;
    each(f, (c, k) => {
      const q = clamp(f.s[k] / step, 0, last), signed = (f.lat[k] >= 0 ? 1 : -1) * f.dist[k] - lin(wig, q);
      const half = signed >= 0 ? lin(wl, q) : lin(wr, q), dv = half - Math.abs(signed) - pen[c];
      if (dv <= river[c]) return;
      river[c] = dv; S[c] = f.s[k] + off; LAT[c] = signed; riverW[c] = Math.max(half, 1);
      riverLevel[c] = lin(lev, q); rapid[c] = lin(white, q); riverPool[c] = lin(pool, q); riverBar[c] = clamp((signed >= 0 ? 1 : -1) * lin(bend, q), -1, 1);
    });
    const side = (i) => { const a = P[Math.max(0, i - 2)], b = P[Math.min(last, i + 2)], l = Math.hypot(b.x - a.x, b.z - a.z) || 1; return [(b.x - a.x) / l, (b.z - a.z) / l]; };
    for (const F of plan.features.falls) {
      const [dx, dz] = side(F.k0), w = wig[F.k0];
      falls.push({ x: F.x - dz * w, z: F.z + dx * w, dirX: F.dirX, dirZ: F.dirZ, top: F.top, bottom: F.bottom, height: F.height, footX: F.footX - dz * w, footZ: F.footZ + dx * w, width: wl[F.k0] + wr[F.k0], wl: wl[F.k0], wr: wr[F.k0] });
    }
    for (const q of plan.features.steps) {
      const i = clamp(Math.round(q.s / step), 0, last), [dx, dz] = side(i), w = wig[i];
      steps.push({ x: q.x - dz * w, z: q.z + dx * w, dirX: dx, dirZ: dz, top: lev[Math.max(0, i - 2)], drop: q.drop, width: wl[i] + wr[i], wl: wl[i], wr: wr[i] });
    }
  }
  // where a river runs right beside a lake (or into it) with no land between, the two waters meet at one height: the river comes
  // up to the lake level over the last metres before the lake, so no straight step line shows across the water (owner pictures 2026-12-01)
  for (let c = 0; c < total; c++) {
    if (river[c] <= -4 || still[c] <= -7 || body[c] >= 0) continue;
    const i = c % N, j = (c / N) | 0; let lake = -Infinity;
    for (let dj = -7; dj <= 7; dj++) for (let di = -7; di <= 7; di++) { const o = (j + dj) * N + i + di; if (o >= 0 && o < total && body[o] >= 0) lake = Math.max(lake, bodies[body[o]].level); }
    if (lake > riverLevel[c]) riverLevel[c] = lerp(riverLevel[c], lake, ease(-7, -0.5, still[c]));
  }
  for (let c = 0; c < total; c++) if (body[c] >= 0 && river[c] > -4) riverLevel[c] = bodies[body[c]].level; // inside the lake the river lies at the lake level (a river sheet left above the lake showed as a square slab on it)
  mark('rivers');
  const wet = new Uint8Array(total), dry = new Uint8Array(total), known = new Uint8Array(total), D = new Float32Array(total), level = new Float32Array(total), kind = new Uint8Array(total);
  let any = false;
  for (let c = 0; c < total; c++) {
    D[c] = still[c] < -50 ? river[c] : river[c] < -50 ? still[c] : smax(still[c], river[c], 2.5);
    if (D[c] > 0) { wet[c] = 1; any = true; } else dry[c] = 1;
    if (body[c] >= 0) { known[c] = 1; level[c] = bodies[body[c]].level; kind[c] = bodies[body[c]].puddle ? 3 : 1; }
    else if (river[c] > 0) { known[c] = 1; level[c] = riverLevel[c]; kind[c] = 2; }
  }
  const H = Float32Array.from(T), R = new Float32Array(total).fill(30), sd = new Float32Array(total).fill(-200), amp = new Float32Array(total), chop = new Float32Array(total), beach = new Float32Array(total).fill(1), off = new Float32Array(total).fill(20);
  const out = { H, R, sd, soft: sd, level, kind, amp, chop, beach, off, body, bodies, river, still, riverLevel, rapid, S, LAT, riverW, riverPool, riverBar, falls, steps, hydro, any, own: null };
  out.waterAt = (x, z) => waterAt(out, x, z);
  if (!any) return out;
  const toWater = nearest(known), toLand = nearest(dry); mark('nearest');
  for (let c = 0; c < total; c++) {
    const exact = wet[c] ? Math.max(toLand.dist[c] - CELL * 0.5, 0.05) : -Math.max(toWater.dist[c] - CELL * 0.5, 0.05);
    sd[c] = Math.abs(D[c]) < 5 ? lerp(D[c], exact, ease(1.5, 5, Math.abs(D[c]))) : exact;
    if (body[c] >= 0) bodies[body[c]].deep = Math.max(bodies[body[c]].deep, sd[c]);
  }
  const near = blur(sd, 3); mark('distance');
  // first what each place wants (from the nearest water), then every such field is blurred over about 12 m, so a river bank
  // melts into a lake beach with no zig-zag line and no notch
  const fWide = new Float32Array(total), fGentle = new Float32Array(total), fBeach = new Float32Array(total), fOff = new Float32Array(total), fAmp = new Float32Array(total), fChop = new Float32Array(total), fLev = new Float32Array(total), fCut = new Float32Array(total), fRiv = new Float32Array(total);
  for (let c = 0; c < total; c++) {
    const o = toWater.own[c], k = kind[o], b = body[o] >= 0 ? bodies[body[o]] : null, i = c % N, j = (c / N) | 0;
    const big = b ? clamp(b.deep / 45, 0, 1) : 0, n = k !== 3 ? noise(i * 0.03, j * 0.03) : 0.5, n2 = k === 1 ? noise(i * 0.011 + 40, j * 0.011 + 7) : 0.5;
    // a river: inside a bend a low gravel bar, outside a steeper cut bank, grass right to the water in places
    const bar = k === 2 ? ease(0.12, 0.6, riverBar[o]) : 0, cut = k === 2 ? ease(0.12, 0.6, -riverBar[o]) : 0, nb = k === 2 ? noise(i * 0.07 + 3, j * 0.07 + 11) : 0.5;
    const wide = k === 1 ? (1.2 + 17 * ease(0.3, 0.75, n2 * 0.75 + n * 0.25)) * (0.3 + 0.7 * big) : k === 2 ? 0.35 + 1.6 * n * n + 6.5 * bar : 2; // a wide beach here, a steep bank there
    fWide[c] = wide; fGentle[c] = k === 1 ? 0.11 : k === 2 ? 0.42 - 0.27 * bar : 0.12; fBeach[c] = k === 1 ? 0.35 + 0.65 * big : k === 2 ? 0.03 + 0.2 * ease(0.45, 0.8, nb) + 0.42 * bar : 0.12;
    fOff[c] = wide + (k === 1 ? 1.5 : 1.2); fCut[c] = k === 2 ? cut : 0; fRiv[c] = k === 2 ? 1 : 0;
    // every still water laps a little; only big lakes break
    fAmp[c] = k === 1 ? 0.09 + 0.21 * ease(0.15, 1, big) : k === 3 ? 0.025 : 0;
    fChop[c] = k === 1 ? 0.06 + 0.5 * big : k === 2 ? 0.12 : 0.05;
    fLev[c] = level[o];
  }
  const [sWide, sGentle, sBeach, sOff, sAmp, sChop, sLev, sCut, sRiv] = softlyAll([fWide, fGentle, fBeach, fOff, fAmp, fChop, fLev, fCut, fRiv]);
  // round a waterfall the cliff stays: the banks are not cut back into a ramp and the water level is not blurred across the jump
  mark('fields'); const keep = new Float32Array(total);
  for (const F of falls) {
    const ax = F.x - F.dirX * 6, az = F.z - F.dirZ * 6, bx = F.footX + F.dirX * 10, bz = F.footZ + F.dirZ * 10, ex = bx - ax, ez = bz - az, l2 = ex * ex + ez * ez || 1, R0 = 16 + F.width;
    for (let j = cellOf(Math.min(az, bz) - R0 - 12); j <= cellOf(Math.max(az, bz) + R0 + 12); j++) for (let i = cellOf(Math.min(ax, bx) - R0 - 12); i <= cellOf(Math.max(ax, bx) + R0 + 12); i++) {
      const x = pos(i), z = pos(j), t = clamp(((x - ax) * ex + (z - az) * ez) / l2, 0, 1), dd = Math.hypot(x - ax - ex * t, z - az - ez * t);
      keep[j * N + i] = Math.max(keep[j * N + i], 1 - ease(R0, R0 + 12, dd));
    }
  }
  for (let c = 0; c < total; c++) {
    const o = toWater.own[c], k = kind[o], b = body[o] >= 0 ? bodies[body[o]] : null, d = near[c];
    kind[c] = k;
    const mouth = ease(-18, -3, river[c]);                      // near a river mouth the lake's waves die away
    amp[c] = k === 3 ? fAmp[c] : sAmp[c] * (1 - 0.9 * mouth); chop[c] = k === 3 ? fChop[c] : sChop[c];
    const wide = k === 3 ? fWide[c] : sWide[c], gentle = k === 3 ? fGentle[c] : sGentle[c], L = d > 0 ? fLev[c] : lerp(fLev[c], sLev[c], k === 3 ? 0 : 0.85 * (1 - keep[c]));
    // along a river the bank changes every few metres: grass right to the water here, a strip of earth or gravel there
    const patch = sRiv[c] < 0.01 ? 1 : 0.1 + 1.8 * ease(0.38, 0.72, noise((c % N) * 0.09 + 17, ((c / N) | 0) * 0.09 + 3) * 0.7 + noise((c % N) * 0.3, ((c / N) | 0) * 0.3 + 9) * 0.3);
    level[c] = L; beach[c] = k === 3 ? fBeach[c] : sBeach[c] * lerp(1, patch, sRiv[c]); off[c] = k === 3 ? fOff[c] : sOff[c];
    if (d > 0) {
      // a river bed: shallow over a bar, deep along a cut bank, a deep plunge pool below a fall; flatter and shallower where it is slow
      const pl = riverPool[c], bar = ease(0.12, 0.6, riverBar[c]), cut = ease(0.12, 0.6, -riverBar[c]), steep = ease(0.02, 0.2, rapid[c]);
      const most = k === 3 ? b.pond : clamp(b ? b.deep * 0.42 : 2, 1.2, 15), rate = k === 3 ? 0.4 : 0.19, lakeDeep = most * (1 - Math.exp(-d * rate / most)) * (1 - 0.4 * ease(-20, 0, river[c]));
      const Dm = (1.5 + 0.6 * steep) * (1 - 0.45 * bar) + 3 * pl, runDeep = Dm * (1 - Math.exp(-d * (0.4 + 0.45 * cut - 0.18 * bar + 0.2 * pl) / Dm));
      // in still water the lake bed rules (the river bed made a dark trench along the shore beside the mouth); the mouth itself
      // is a shallow sandy fan because lakeDeep is lifted near the river
      const mix = still[c] < -50 ? 0 : river[c] < -50 ? 1 : ease(-3, 1.5, still[c]);
      const deep = lerp(runDeep, lakeDeep, k === 3 ? 1 : mix) + 0.02;
      H[c] = L - deep; R[c] = -deep;
    } else {
      // one smooth curve out of the water: the slope grows from the gentle beach to a bank with no jump
      const a = -d, W = clamp(4 + 0.35 * Math.max(T[c] - L, 0), 4, 28) * (1 - 0.5 * sCut[c]), t = clamp((a - wide) / W, 0, 1), grow = (k === 3 ? 0.28 : 0.5) - gentle;
      const rise = gentle * a + grow * (a <= wide ? 0 : t < 1 ? W * (t * t * t - t * t * t * t * 0.5) : W * 0.5 + (a - wide - W));
      const high = L + 0.04 + rise + (a > wide + W ? 0.12 * (a - wide - W) : 0), low = L + 0.04 + gentle * Math.min(a, wide) * 0.8 - Math.max(0, a - wide - 3) * 0.8;
      const fa = k === 3 ? 3 : 14, fb = k === 3 ? 10 : 42; // a small water changes the land only a few metres out
      const kk = clamp(0.02 + 0.25 * a, 0.02, 1.2), clamped = smax(low, smin(T[c], high, kk), kk); // soft joins, but pinned to the water line
      H[c] = lerp(lerp(clamped, Math.max(clamped, T[c]), keep[c]), T[c], ease(wide + W * 0.5 + fa, wide + W * 0.5 + fb, a));
      R[c] = Math.max(Math.min(H[c] - L, 38), 0.04 + Math.min(a * 0.05, gentle * Math.min(a, wide)) + 2.5 * (rise - gentle * a));
    }
  }
  mark('shape'); const gradS = blur(rapid, 3); for (let c = 0; c < total; c++) rapid[c] = gradS[c];
  const smooth = blur(H, 2);
  for (let c = 0; c < total; c++) if (near[c] < -1.5) H[c] = lerp(smooth[c], H[c], keep[c]);
  const bump = blur(H, 5); for (let c = 0; c < total; c++) if (near[c] < -5) H[c] = lerp(H[c], bump[c], ease(5, 12, -near[c]) * (1 - keep[c]));
  const [round] = softlyAll([near], 6); // about the same softness as 24 passes at full size, for a fraction of the work
  out.soft = near.map((v, c) => v <= 0 ? v : Math.max(lerp(v, round[c], ease(1, 14, v)), 0.3));
  out.sd = near; out.own = toWater.own; mark('smooth'); out.ms = ms;
  return out;
}

/**
 * For games: the water at world (x, z), or null on dry land. { level, depth, ground, kind: 'lake' | 'river' | 'puddle',
 * flowX, flowZ (unit direction a river runs, 0 on still water), speed (metres per second, rough) }. L = buildLand's result.
 */
export function waterAt(L, x, z) {
  if (!L || !L.any || Math.abs(x) > HALF || Math.abs(z) > HALF || sampleGrid(L.sd, x, z) <= 0) return null;
  const level = sampleGrid(L.level, x, z), ground = sampleGrid(L.H, x, z), depth = level - ground;
  if (depth <= 0.01) return null;
  const i = cellOf(x), j = cellOf(z), c = j * N + i, k = L.kind[c];
  let flowX = 0, flowZ = 0, speed = 0;
  if (k === 2) {
    const at = (o) => (L.kind[o] === 2 && L.river[o] > -2 ? L.S[o] : NaN), l = i > 0 ? at(c - 1) : NaN, r = i < N - 1 ? at(c + 1) : NaN, u = j > 0 ? at(c - N) : NaN, d = j < N - 1 ? at(c + N) : NaN, s0 = L.S[c];
    const gx = Number.isFinite(r) && Number.isFinite(l) ? r - l : Number.isFinite(r) ? 2 * (r - s0) : Number.isFinite(l) ? 2 * (s0 - l) : 0;
    const gz = Number.isFinite(d) && Number.isFinite(u) ? d - u : Number.isFinite(d) ? 2 * (d - s0) : Number.isFinite(u) ? 2 * (s0 - u) : 0;
    const gl = Math.hypot(gx, gz); if (gl > 1e-6 && gl < 8 * CELL) { flowX = gx / gl; flowZ = gz / gl; }
    speed = 0.25 + 3.5 * Math.sqrt(clamp(L.rapid[c], 0, 0.6)); // S grows downstream, so its slope is the way the water runs
  }
  return { level, depth, ground, kind: k === 2 ? 'river' : k === 3 ? 'puddle' : 'lake', flowX, flowZ, speed };
}

/** The picture the Super Water shaders read: height above the nearest water, distance to the shore, flood height, soft distance. */
export function fillMap(tex, L) {
  const a = tex.image.data, h = THREE.DataUtils.toHalfFloat;
  for (let c = 0; c < N * N; c++) { const r = h(clamp(L.R[c], -60, 60)); a[c * 4] = r; a[c * 4 + 1] = h(L.soft[c]); a[c * 4 + 2] = r; a[c * 4 + 3] = h(L.soft[c]); }
  tex.needsUpdate = true;
}

function grid(n, pick) {
  const p = [], A = [], F = [], M = [], Lv = [], idx = [], map = new Map();
  const vert = (i, j, tag) => {
    const key = `${i},${j},${tag}`; if (map.has(key)) return map.get(key);
    const v = pick.vertex(j * N + i, tag); map.set(key, Lv.length); p.push(pos(i), 0, pos(j)); Lv.push(v.level); A.push(...v.k); F.push(...v.flow); M.push(...v.m); return Lv.length - 1;
  };
  for (let j = 0; j + n < N; j += n) for (let i = 0; i + n < N; i += n) {
    const tag = pick.quad(j * N + i, j * N + i + n, (j + n) * N + i, (j + n) * N + i + n); if (tag === null) continue;
    const a = vert(i, j, tag), b = vert(i + n, j, tag), c = vert(i, j + n, tag), d = vert(i + n, j + n, tag);
    if (((i + j) / n) & 1) idx.push(a, c, b, b, c, d); else idx.push(a, c, d, a, d, b);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('aLevel', new THREE.Float32BufferAttribute(Lv, 1));
  g.setAttribute('aK', new THREE.Float32BufferAttribute(A, 4)); g.setAttribute('aFlow', new THREE.Float32BufferAttribute(F, 2)); g.setAttribute('aM', new THREE.Float32BufferAttribute(M, 4)); g.setIndex(idx);
  return g;
}
export function stillMesh(L) {
  return grid(2, {
    quad: (a, b, c, d) => {
      for (const o of [a, b, c, d]) if (L.body[o] >= 0) return L.body[o]; // the whole lake gets its sheet, also the part a river runs into (it used to stop there along straight lines; owner pictures 2026-12-01)
      for (const o of [a, b, c, d]) if (L.kind[o] !== 2 && L.sd[o] > -5 && L.body[L.own[o]] >= 0) return L.body[L.own[o]]; return null;
    },
    vertex: (c, id) => {
      const b = L.bodies[id], most = b.puddle ? b.pond : clamp(b.deep * 0.42, 1.2, 15);
      const under = 0.4 * ease(-1.5, 1.5, L.river[c]) * (1 - ease(0.5, 3.5, L.still[c])); // where a river runs in, the lake sheet ducks just under the river sheet, so its square rim never shows on the river (owner 2026-12-01)
      return { level: b.level - under, k: [L.chop[c], L.amp[c] /* already dies away smoothly near a river mouth; a hard switch here drew straight lines across the lake */, b.puddle ? 1 : 0, 1], flow: [0, 0], m: [0, 1, 0, clamp(8 / most, 1, 4.5)] }; // m: drop per metre, speed, river mouth, depth colour scale
    }
  });
}
/** The river, and where it runs into a lake a plume: it keeps its direction, fans out to about 2.4 times its width, slows and fades into the lake. */
export function riverMesh(L) {
  const mouthOf = (o) => ease(-2, 14, L.still[o]);
  const g = grid(2, {
    quad: (...q) => {
      if (!(q.every((o) => L.river[o] > -8 - 1.4 * L.riverW[o] * mouthOf(o)) && q.some((o) => L.river[o] > -4 && L.still[o] < 34))) return null;
      let lo = Infinity, hi = -Infinity; for (const o of q) { lo = Math.min(lo, L.riverLevel[o]); hi = Math.max(hi, L.riverLevel[o]); }
      return hi - lo >= 2.5 ? null : 0; // a quad that spans a waterfall is left out: the falling sheet is drawn there instead
    },
    vertex: (c) => {
      const m = mouthOf(c), st = Math.max(L.still[c], -30), g = L.rapid[c] * (1 - ease(-9, -1, st)) /* the river calms as it reaches a lake: no white sheet lying on the shore */, dEff = L.river[c] + m * 1.4 * L.riverW[c];
      const alpha = (1 - ease(10, 30, st)) * lerp(1, ease(-3, 2.5, dEff), m);
      return { level: L.riverLevel[c], k: [0.12 + 0.6 * ease(0.03, 0.15, g), 0, ease(0.04, 0.13, g), alpha], flow: [L.S[c], L.LAT[c]], m: [g, (0.5 + 1.8 * ease(0.005, 0.12, g)) * (1 - 0.55 * m), m, lerp(2.4, 1.2, m)] };
    }
  });
  // No hard square edge on a lake (owner 2026-12-01): wherever the river sheet ends in or beside still water, it fades out over
  // its last few squares, so the stair-stepped rim of the grid never shows.
  const ix = g.index.array, p = g.attributes.position, k = g.attributes.aK, used = new Uint8Array(p.count), far = new Uint8Array(p.count).fill(9);
  const quad = (q) => [...new Set([ix[q], ix[q + 1], ix[q + 2], ix[q + 3], ix[q + 4], ix[q + 5]])];
  for (let q = 0; q < ix.length; q += 6) for (const v of quad(q)) used[v]++;
  for (let v = 0; v < p.count; v++) if (used[v] < 4) far[v] = 0; // a rim vertex: fewer than four squares meet here
  for (let pass = 0; pass < 6; pass++) for (let q = 0; q < ix.length; q += 6) { const vs = quad(q); let lo = 9; for (const v of vs) lo = Math.min(lo, far[v]); for (const v of vs) far[v] = Math.min(far[v], lo + 1); }
  // the fade is smoothed over the sheet, so the steps of the rim do not come back as a scalloped edge
  let fade = new Float32Array(p.count); for (let v = 0; v < p.count; v++) fade[v] = ease(0, 6, Math.min(far[v], 6));
  for (let pass = 0; pass < 5; pass++) {
    const sum = new Float32Array(p.count), cnt = new Float32Array(p.count);
    for (let q = 0; q < ix.length; q += 6) { const vs = quad(q); let m = 0; for (const v of vs) m += fade[v]; m /= vs.length; for (const v of vs) { sum[v] += m; cnt[v]++; } }
    for (let v = 0; v < p.count; v++) if (far[v] > 0 && cnt[v]) fade[v] = sum[v] / cnt[v];
  }
  for (let v = 0; v < p.count; v++) {
    if (fade[v] > 0.995) continue;
    const c = cellOf(p.getZ(v)) * N + cellOf(p.getX(v)), lake = ease(0, 5, L.still[c]); // only out on the lake, where the lake has its own sheet underneath; banks on land and fall lips keep their edge
    k.setW(v, k.getW(v) * lerp(1, fade[v], lake));
  }
  return g;
}
/** The land, with the true height above the water kept for the sand, the wash and the grass. Normals come from the grid. */
export function landMesh(L, seg) {
  const g = new THREE.PlaneGeometry(SIZE - 4, SIZE - 4, seg, seg); g.rotateX(-Math.PI / 2);
  const p = g.attributes.position, h = new Float32Array(p.count), w = new Float32Array(p.count * 2), nrm = new Float32Array(p.count * 3), e = CELL * 1.6;
  for (let k = 0; k < p.count; k++) {
    const x = p.getX(k), z = p.getZ(k), r = sampleGrid(L.R, x, z), beach = sampleGrid(L.beach, x, z);
    h[k] = r; w[k * 2] = sampleGrid(L.amp, x, z); w[k * 2 + 1] = beach;
    p.setY(k, sampleGrid(L.H, x, z) - 0.45 * (1 - ease(0, 0.6 * Math.max(beach, 0.3), r))); // dips under the water's edge, as in Super Water
    const dx = sampleGrid(L.H, x + e, z) - sampleGrid(L.H, x - e, z), dz = sampleGrid(L.H, x, z + e) - sampleGrid(L.H, x, z - e), l = Math.hypot(dx, 2 * e, dz);
    nrm[k * 3] = -dx / l; nrm[k * 3 + 1] = 2 * e / l; nrm[k * 3 + 2] = -dz / l;
  }
  g.setAttribute('aH', new THREE.BufferAttribute(h, 1)); g.setAttribute('aBody', new THREE.BufferAttribute(w, 2)); g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
  return g;
}
/** Far land all round the map (coarse, one draw call): no sky behind the cut edge. It meets the map exactly at the border and follows the land's own shape outside. */
export function ringMesh(L, landFn, per = 48) {
  const radii = [HALF - 2]; for (let r = HALF - 2, step = 14; r < 7000; step *= 1.5, r += step) radii.push(r);
  const P = [], Hh = [], idx = [], rowOf = [];
  const clampP = (v) => clamp(v, -HALF + 1, HALF - 1);
  radii.forEach((r, ri) => {
    const row = [];
    for (let side = 0; side < 4; side++) for (let k = 0; k < per; k++) {
      const t = (k / per) * 2 - 1; let x, z;
      if (side === 0) { x = t * r; z = -r; } else if (side === 1) { x = r; z = t * r; } else if (side === 2) { x = -t * r; z = r; } else { x = -r; z = -t * r; }
      // the first row never stands above the land's own edge between its points (a ring higher than the edge left a thin
      // gap there through which the sky showed: the blue slivers on the hillside), so it takes the lowest edge height near it
      let edge = sampleGrid(L.H, clampP(x), clampP(z));
      if (ri === 0) { const tx = side % 2 ? 0 : side === 0 ? 1 : -1, tz = side % 2 ? (side === 1 ? 1 : -1) : 0, span = (2 * r) / per; for (let q = -span; q <= span; q += 0.5) edge = Math.min(edge, sampleGrid(L.H, clampP(x + tx * q), clampP(z + tz * q)) - 0.5); }
      const far = ease(0, 90, r - (HALF - 2)), y = lerp(edge, landFn(x, z), far);
      row.push(P.length / 3); P.push(x, y - 0.02, z); Hh.push(25);
    }
    rowOf.push(row);
  });
  for (let ri = 0; ri + 1 < radii.length; ri++) for (let k = 0; k < per * 4; k++) {
    const a = rowOf[ri][k], b = rowOf[ri][(k + 1) % (per * 4)], c = rowOf[ri + 1][k], d = rowOf[ri + 1][(k + 1) % (per * 4)];
    idx.push(a, b, c, b, d, c);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('aH', new THREE.Float32BufferAttribute(Hh, 1));
  g.setAttribute('aBody', new THREE.Float32BufferAttribute(Hh.flatMap(() => [0, 1]), 2)); g.setIndex(idx); g.computeVertexNormals();
  return g;
}

/** Lines on the land along every bank, where the grass begins. */
export function bankLines(L) {
  if (!L.any) return [];
  const n = 4, F = (i, j) => { const c = j * N + i; return L.sd[c] + L.off[c] + 1; }, next = new Map(), key = (e) => `${e[0].toFixed(1)},${e[1].toFixed(1)}`, seg = [];
  for (let j = n; j + n < N - n; j += n) for (let i = n; i + n < N - n; i += n) {
    const v = [F(i, j), F(i + n, j), F(i + n, j + n), F(i, j + n)], q = [[i, j], [i + n, j], [i + n, j + n], [i, j + n]], cut = [];
    for (let k = 0; k < 4; k++) { const a = v[k], b = v[(k + 1) % 4]; if ((a > 0) !== (b > 0)) { const t = a / (a - b), A = q[k], B = q[(k + 1) % 4]; cut.push([A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t]); } }
    for (let k = 0; k + 1 < cut.length; k += 2) { const s = [cut[k], cut[k + 1]], id = seg.push(s) - 1; for (const e of s) (next.get(key(e)) ?? next.set(key(e), []).get(key(e))).push(id); }
  }
  const used = new Uint8Array(seg.length), lines = [];
  for (let s = 0; s < seg.length; s++) {
    if (used[s]) continue; used[s] = 1;
    const chain = [...seg[s]];
    for (const front of [false, true]) for (;;) {
      const end = front ? chain[0] : chain[chain.length - 1], id = (next.get(key(end)) ?? []).find((k) => !used[k]); if (id === undefined) break;
      used[id] = 1; const [a, b] = seg[id], o = key(a) === key(end) ? b : a; if (front) chain.unshift(o); else chain.push(o);
    }
    if (chain.length > 5) lines.push(chain.map(([i, j]) => { const x = pos(i), z = pos(j); return { x, y: sampleGrid(L.H, x, z), z }; }));
  }
  return lines;
}
