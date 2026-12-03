// Hydrology.js - water follows the land (owner 2026-12-01, docs/water-plan-2026-12-01.md Part 2). Sandbox first, game ready.
// Plain JS, typed arrays in and out, NO imports: a game can lift this file out as it is.
/*
HOW TO CALL IT (plain words)

The land is a square grid of n x n heights in metres (Float32Array, row-major: cell c = j*n + i). Each cell is `cell`
metres wide. The grid is centred on the world origin: world x = (i + 0.5)*cell - half, z = (j + 0.5)*cell - half,
half = n*cell/2. Nothing is hard-coded: every function takes n and cell.

1. Make a smaller copy if the land is big (fast enough to redo while someone drags Raise or Dig):
     const h = downsample(H512, 512, 256);           // 256 x 256, each cell the LOWEST of its block
2. Work out where water goes, once per land change:
     const ctx = analyse(h, 256, 480 / 256, { sink }); // sink: optional Uint8Array, 1 = already water (acts as an outlet)
   ctx holds filled (level water would stand at), dir (downhill neighbour), order, basins (natural hollows) and label.
   (analyse = fillBasins + findBasins; call them yourself if you want only one.)
3. Trace water from a point (a spring):
     const path = pathDown(x, z, ctx, { maxLength: 600 });   // path.points, path.parts (stream / lake), path.end
     const pts = smoothPath(path.points, 6, { groundAt: (x, z) => sampleGrid(h, 256, 480 / 256, x, z) });
4. Plan the river water level along it:
     const prof = profile(pts, groundAt);    // distance, ground, drop per metre, class per sample
     const plan = planRiver(prof);           // plan.level (never rises downstream), plan.speed 0..1, plan.features
   plan.features.falls: one per waterfall (lip position, direction, top, bottom, height);
   plan.features.steps: one per cascade step (position and drop).
   A drawn river works the same way: give profile() its line points ({ x, z }) and a ground sampler, and pin the
   levels of any lake it passes through with planRiver(prof, { fixed }) (fixed[i] = level, or NaN where free).

Everything is deterministic (same land in, same answer out) and never loops forever: every walk has a step limit.
*/

const R2 = Math.SQRT1_2;
const DI = [-1, 0, 1, -1, 1, -1, 0, 1], DJ = [-1, -1, -1, 0, 0, 1, 1, 1];
const DW = [R2, 1, R2, 1, 1, R2, 1, R2]; // 1 / distance to each of the 8 neighbours, in cells

/** Thresholds for the river classes and the river level plan (all in metres or drop per metre). */
export const RIVER = Object.freeze({
  calm: 0.02,        // below 2 % : calm
  riffle: 0.08,      // 2 to 8 %  : riffle
  rapids: 0.15,      // 8 to 15 % : rapids; steeper and held over cascadeRun metres: cascade
  cascadeMax: 0.6,   // the top of the cascade band (steeper short bits that are not a fall count as cascade too)
  cascadeRun: 6,     // a steep part must last this many metres to become a cascade
  fallDrop: 2.5,     // a fall: at least this drop ...
  fallSpan: 4,       // ... within this many metres
  fallFace: 0.6,     // drop per metre that counts as the cliff face itself when finding the lip and the foot
  window: 2,         // drop per metre is measured over +- this many metres
  bank: 1.2,         // water stands this far below the ground line (same as WaterLand today)
  poolMin: 3, poolMax: 6, poolWant: 4.5, // cascade pools, metres
  dropMin: 0.4, dropMax: 1.2,            // cascade drop at each lip, metres
  plunge: 5,         // flat water below a fall (plunge pool), metres
  smooth: 5          // smoothing passes on calm / riffle / rapids parts
});

// ---------------------------------------------------------------------------------------------------------------- grid

/** Bilinear height at world (x, z); points outside the grid read the nearest edge. */
export function sampleGrid(H, n, cell, x, z) {
  const half = n * cell * 0.5, top = n - 1.001;
  let fx = (x + half) / cell - 0.5, fz = (z + half) / cell - 0.5;
  fx = fx < 0 ? 0 : fx > top ? top : fx; fz = fz < 0 ? 0 : fz > top ? top : fz;
  const i = fx | 0, j = fz | 0, u = fx - i, v = fz - j, c = j * n + i;
  return (H[c] * (1 - u) + H[c + 1] * u) * (1 - v) + (H[c + n] * (1 - u) + H[c + n + 1] * u) * v;
}

/** The cell index under world (x, z), clamped to the grid. */
export function cellAt(n, cell, x, z) {
  const half = n * cell * 0.5;
  let i = Math.round((x + half) / cell - 0.5), j = Math.round((z + half) / cell - 0.5);
  i = i < 0 ? 0 : i > n - 1 ? n - 1 : i; j = j < 0 ? 0 : j > n - 1 ? n - 1 : j;
  return j * n + i;
}

/**
 * A smaller copy of an N x N height grid as n x n. Each small cell takes the LOWEST height of its block (mode 'min',
 * the default): a stream bed one big cell wide stays open in the small copy, where an average would fill it with its
 * banks and make water spill sideways. The price: a wall thinner than a block can vanish. mode 'mean' averages instead.
 */
export function downsample(H, N, n, mode = 'min') {
  const out = new Float32Array(n * n), mean = mode === 'mean';
  for (let j = 0; j < n; j++) {
    const j0 = Math.floor(j * N / n), j1 = Math.max(j0 + 1, Math.floor((j + 1) * N / n));
    for (let i = 0; i < n; i++) {
      const i0 = Math.floor(i * N / n), i1 = Math.max(i0 + 1, Math.floor((i + 1) * N / n));
      let v = mean ? 0 : Infinity;
      for (let y = j0; y < j1; y++) for (let x = i0, r = y * N; x < i1; x++) { const h = H[r + x]; if (mean) v += h; else if (h < v) v = h; }
      out[j * n + i] = mean ? v / ((j1 - j0) * (i1 - i0)) : v;
    }
  }
  return out;
}

// ------------------------------------------------------------------------------------------------------- fill basins

/**
 * Priority-Flood (Barnes, Lehman, Mulla 2014) with a tiny slope on flats. The idea: start from every outlet (the border,
 * and opts.sink cells that are already water), and always grow the flood from the lowest cell reached so far. A cell
 * that is lower than the cell it was reached from sits in a hollow, so it gets that cell's level: the hollow fills to
 * its spill height. Every step also adds opts.eps (default 0.1 mm) on top, so even a flat lake has a faint slope
 * towards its spill and nothing is ever stuck.
 * Returns:
 *   filled: Float32Array, the level water stands at in each cell (= ground where no hollow); flat inside a hollow.
 *   drain:  Float64Array, filled plus the tiny slope (strictly falls along dir).
 *   dir:    Int32Array, the downhill neighbour (steepest of 8 on drain), -1 at an outlet.
 *   order:  Int32Array, cells in the order they were settled, outlets first (every cell comes after its dir cell).
 */
export function fillBasins(H, n, cell, opts = {}) {
  const total = n * n, eps = opts.eps ?? 1e-4, sink = opts.sink || null;
  const drain = new Float64Array(total), filled = new Float32Array(total), dir = new Int32Array(total).fill(-1);
  const order = new Int32Array(total), parent = new Int32Array(total).fill(-1), queued = new Uint8Array(total), outlet = new Uint8Array(total);
  // a binary min-heap on typed arrays: key = drain level, then arrival number (so equal keys come out first-in first-out)
  const hk = new Float64Array(total), hs = new Int32Array(total), hc = new Int32Array(total);
  let size = 0, seq = 0;
  const push = (c, key) => {
    let i = size++; const sq = seq++;
    while (i > 0) {
      const p = (i - 1) >> 1, pk = hk[p];
      if (pk < key || (pk === key && hs[p] < sq)) break;
      hk[i] = pk; hs[i] = hs[p]; hc[i] = hc[p]; i = p;
    }
    hk[i] = key; hs[i] = sq; hc[i] = c;
  };
  const pop = () => {
    const top = hc[0];
    if (--size > 0) {
      const key = hk[size], sq = hs[size], c = hc[size]; let i = 0;
      for (;;) {
        let l = 2 * i + 1; if (l >= size) break;
        const r = l + 1; if (r < size && (hk[r] < hk[l] || (hk[r] === hk[l] && hs[r] < hs[l]))) l = r;
        if (key < hk[l] || (key === hk[l] && sq < hs[l])) break;
        hk[i] = hk[l]; hs[i] = hs[l]; hc[i] = hc[l]; i = l;
      }
      hk[i] = key; hs[i] = sq; hc[i] = c;
    }
    return top;
  };
  const seed = (c) => { if (queued[c]) return; queued[c] = 1; outlet[c] = 1; drain[c] = H[c]; filled[c] = H[c]; push(c, H[c]); };
  for (let i = 0; i < n; i++) { seed(i); seed((n - 1) * n + i); }
  for (let j = 1; j < n - 1; j++) { seed(j * n); seed(j * n + n - 1); }
  if (sink) for (let c = 0; c < total; c++) if (sink[c]) seed(c);

  let done = 0;
  while (size > 0) {
    const c = pop(); order[done++] = c;
    const i = c % n, j = (c - i) / n, key = drain[c] + eps, f = filled[c];
    const edge = i === 0 || j === 0 || i === n - 1 || j === n - 1;
    for (let k = 0; k < 8; k++) {
      if (edge) { const ii = i + DI[k], jj = j + DJ[k]; if (ii < 0 || jj < 0 || ii >= n || jj >= n) continue; }
      const o = c + DJ[k] * n + DI[k];
      if (queued[o]) continue;
      queued[o] = 1; parent[o] = c;
      const h = H[o], d = h > key ? h : key;
      drain[o] = d; filled[o] = h > f ? h : f;
      push(o, d);
    }
  }
  // downhill neighbour = steepest drop on the drain surface. Every non-outlet cell is inside the border, so all 8
  // neighbours exist, and its flood parent is always strictly lower, so a downhill neighbour always exists.
  const off = DI.map((di, k) => DJ[k] * n + di);
  for (let c = 0; c < total; c++) {
    if (outlet[c]) continue;
    const dc = drain[c]; let best = -1, bs = 0;
    for (let k = 0; k < 8; k++) { const o = c + off[k], g = (dc - drain[o]) * DW[k]; if (g > bs) { bs = g; best = o; } }
    dir[c] = best >= 0 ? best : parent[c];
  }
  return { filled, drain, dir, order };
}

/** How many cells drain through each cell (itself included). Walks `order` backwards: every cell after its dir cell. */
export function flowAccum(dir, order) {
  const acc = new Float32Array(dir.length).fill(1);
  for (let k = order.length - 1; k >= 0; k--) { const c = order[k], d = dir[c]; if (d >= 0) acc[d] += acc[c]; }
  return acc;
}

// ------------------------------------------------------------------------------------------------------ find basins

/**
 * Natural hollows: groups of touching cells (8 neighbours) where filled stands above the ground, kept when the deepest
 * point is at least opts.minDepth (default 0.3 m) and the area at least opts.minArea (default 20 m2).
 * opts.dir (from fillBasins) finds the spill by following the water out; without it the lowest rim cell is used.
 * Returns { basins, label }: label (Int32Array) gives the basin index of each cell, -1 elsewhere. Each basin:
 *   { id, level, area, cells, depth, volume, deepest, spill, spillTo, spillX, spillZ, box: { i0, i1, j0, j1, x0, x1, z0, z1 } }
 *   spill = the cell where it overflows (on the rim, outside the basin), spillTo = where that water goes next (-1 = outlet).
 */
export function findBasins(H, filled, n, cell, opts = {}) {
  const total = n * n, minDepth = opts.minDepth ?? 0.3, minArea = opts.minArea ?? 20, tol = opts.tol ?? 1e-3, dir = opts.dir || null;
  const half = n * cell * 0.5, area1 = cell * cell;
  const label = new Int32Array(total).fill(-1), seen = new Uint8Array(total), queue = new Int32Array(total), basins = [];
  for (let c0 = 0; c0 < total; c0++) {
    if (seen[c0] || filled[c0] - H[c0] <= tol) continue;
    let len = 0, deep = -1, depth = 0, level = -Infinity, volume = 0, i0 = n, i1 = -1, j0 = n, j1 = -1;
    queue[len++] = c0; seen[c0] = 1;
    for (let q = 0; q < len; q++) {
      const c = queue[q], i = c % n, j = (c - i) / n, d = filled[c] - H[c];
      if (d > depth) { depth = d; deep = c; }
      if (filled[c] > level) level = filled[c];
      volume += d * area1;
      if (i < i0) i0 = i; if (i > i1) i1 = i; if (j < j0) j0 = j; if (j > j1) j1 = j;
      for (let k = 0; k < 8; k++) {
        const ii = i + DI[k], jj = j + DJ[k]; if (ii < 0 || jj < 0 || ii >= n || jj >= n) continue;
        const o = jj * n + ii; if (seen[o] || filled[o] - H[o] <= tol) continue;
        seen[o] = 1; queue[len++] = o;
      }
    }
    if (depth < minDepth || len * area1 < minArea) continue;
    const id = basins.length;
    for (let q = 0; q < len; q++) label[queue[q]] = id;
    // the spill: follow the water out of the deepest cell (or take the lowest cell on the rim)
    let spill = -1;
    if (dir) {
      let c = deep, guard = total;
      while (guard-- > 0) { const d = dir[c]; if (d < 0 || label[d] !== id) { spill = d < 0 ? c : d; break; } c = d; }
    }
    if (spill < 0) {
      let low = Infinity;
      for (let q = 0; q < len; q++) {
        const c = queue[q], i = c % n, j = (c - i) / n;
        for (let k = 0; k < 8; k++) {
          const ii = i + DI[k], jj = j + DJ[k]; if (ii < 0 || jj < 0 || ii >= n || jj >= n) continue;
          const o = jj * n + ii; if (label[o] !== id && H[o] < low) { low = H[o]; spill = o; }
        }
      }
    }
    const si = spill % n, sj = (spill - si) / n;
    basins.push({
      id, level, area: len * area1, cells: len, depth, volume, deepest: deep, spill, spillTo: dir ? dir[spill] : -1,
      spillX: (si + 0.5) * cell - half, spillZ: (sj + 0.5) * cell - half,
      box: { i0, i1, j0, j1, x0: i0 * cell - half, x1: (i1 + 1) * cell - half, z0: j0 * cell - half, z1: (j1 + 1) * cell - half }
    });
  }
  return { basins, label };
}

/** fillBasins + findBasins in one call: the context pathDown needs. opts: eps, sink, minDepth, minArea. */
export function analyse(H, n, cell, opts = {}) {
  const fill = fillBasins(H, n, cell, opts);
  const { basins, label } = findBasins(H, fill.filled, n, cell, { ...opts, dir: fill.dir });
  return { H, n, cell, half: n * cell * 0.5, sink: opts.sink || null, ...fill, basins, label };
}

// --------------------------------------------------------------------------------------------------------- path down

/**
 * The way water takes from world (x, z): downhill along dir, straight across each hollow to its spill cell (or along
 * dir inside the hollow when a straight line would cross land), stopping at a sink cell ('water'), at the border
 * ('border') or after opts.maxLength metres ('length', default 4 x the grid width). opts.throughLakes = false stops at
 * the first hollow ('lake').
 * Returns { points, parts, end, length }:
 *   points: [{ x, z, ground, surface, basin }] in world metres; surface = water surface (the ground on a stream, the
 *           level on a lake); basin = basin index or -1.
 *   parts:  [{ type: 'stream' | 'lake', from, to, basin }] index ranges into points (neighbouring parts share a point).
 */
export function pathDown(x, z, ctx, opts = {}) {
  const { H, n, cell, dir, label, basins, sink } = ctx, half = n * cell * 0.5;
  const maxLength = opts.maxLength ?? n * cell * 4, through = opts.throughLakes !== false;
  const X = (c) => ((c % n) + 0.5) * cell - half, Z = (c) => (((c / n) | 0) + 0.5) * cell - half;
  const points = []; let length = 0, end = 'length';
  const add = (px, pz, ground, surface, basin) => {
    const q = points[points.length - 1];
    if (q) { const d = Math.hypot(px - q.x, pz - q.z); if (d < 1e-6) return; length += d; }
    points.push({ x: px, z: pz, ground, surface, basin });
  };
  let c = cellAt(n, cell, x, z); const c0 = c;
  { const g = sampleGrid(H, n, cell, x, z), b = label[c]; add(x, z, g, b >= 0 ? Math.max(basins[b].level, g) : g, b); }
  const seen = new Uint8Array(n * n), crossed = new Uint8Array(basins.length);
  for (let guard = n * n * 2; guard > 0; guard--) {
    if (length >= maxLength) { end = 'length'; break; }
    const b = label[c];
    if (b >= 0 && !crossed[b]) {
      if (!through) { end = 'lake'; break; }
      crossed[b] = 1;
      const B = basins[b], sp = B.spill, ex = X(c), ez = Z(c), sx = X(sp), sz = Z(sp), L = Math.hypot(sx - ex, sz - ez);
      // a straight line to the spill is fine if it stays over this water
      let straight = true;
      for (let t = 0, m = Math.ceil(L / (cell * 0.5)); t <= m && straight; t++) {
        const f = m ? t / m : 0, q = cellAt(n, cell, ex + (sx - ex) * f, ez + (sz - ez) * f);
        if (label[q] !== b && q !== sp && H[q] > B.level + 0.05) straight = false;
      }
      if (straight) {
        const K = Math.max(1, Math.round(L / cell));
        for (let k = 0; k < K; k++) { const px = ex + (sx - ex) * k / K, pz = ez + (sz - ez) * k / K; add(px, pz, sampleGrid(H, n, cell, px, pz), B.level, b); }
        c = sp;
      } else {
        let q = c, out = false;
        for (let g2 = n * n; g2 > 0 && label[q] === b; g2--) {
          add(X(q), Z(q), H[q], B.level, b);
          if (dir[q] < 0) { out = true; break; }
          q = dir[q];
        }
        if (out) { end = sink && sink[q] ? 'water' : 'border'; break; }
        c = q;
      }
      continue;
    }
    if (seen[c]) { end = 'loop'; break; } // cannot happen (dir always goes down); a safety stop
    seen[c] = 1;
    if (points.length > 1 || c !== c0) add(X(c), Z(c), H[c], H[c], -1); // the spring point itself stands for its own cell
    if (sink && sink[c]) { end = 'water'; break; }
    if (dir[c] < 0) { end = 'border'; break; }
    c = dir[c];
  }
  return { points, parts: partsOf(points), end, length };
}

/** Stream / lake parts of a list of points (by each point's basin): use it again after smoothPath. */
export function partsOf(points) {
  const parts = [];
  for (let i = 0; i < points.length; i++) {
    const b = points[i].basin ?? -1, last = parts[parts.length - 1];
    if (last && last.basin === b) { last.to = i; continue; }
    // a new part starts at the last point of the one before, so neighbouring parts share the point where they meet
    parts.push({ type: b >= 0 ? 'lake' : 'stream', from: last ? i - 1 : i, to: i, basin: b });
  }
  return parts;
}

// ------------------------------------------------------------------------------------------------------- smooth path

/**
 * Rounds the stair-steps of a grid path. First the path is resampled to even spacing (opts.step, default the average
 * spacing), then each pass moves every inner point half way to the middle of its two neighbours. A move is refused when
 * the ground at the new place (or half way to a neighbour) is more than opts.tol (0.25 m) above the path there, so the
 * line never cuts a corner across higher land. The two ends never move. opts.groundAt(x, z) is the height sampler; with
 * none, nothing is checked. Returns new points in the same shape as pathDown's.
 */
export function smoothPath(points, passes = 6, opts = {}) {
  const groundAt = opts.groundAt || null, tol = opts.tol ?? 0.25;
  if (points.length < 3) return points.map((p) => ({ ...p }));
  // resample to even spacing
  const s = [0];
  for (let i = 1; i < points.length; i++) s.push(s[i - 1] + Math.hypot(points[i].x - points[i - 1].x, points[i].z - points[i - 1].z));
  const L = s[s.length - 1], step = opts.step ?? Math.max(L / (points.length - 1), 1e-3), m = Math.max(2, Math.round(L / step) + 1);
  const X = new Float64Array(m), Z = new Float64Array(m), S = new Float64Array(m), G = new Float64Array(m), B = new Int32Array(m);
  for (let k = 0, seg = 0; k < m; k++) {
    const t = L * k / (m - 1);
    while (seg < points.length - 2 && s[seg + 1] < t) seg++;
    const a = points[seg], b = points[seg + 1], f = s[seg + 1] > s[seg] ? Math.min(Math.max((t - s[seg]) / (s[seg + 1] - s[seg]), 0), 1) : 0;
    X[k] = a.x + (b.x - a.x) * f; Z[k] = a.z + (b.z - a.z) * f; S[k] = a.surface + (b.surface - a.surface) * f;
    G[k] = a.ground + (b.ground - a.ground) * f; B[k] = f < 0.5 ? (a.basin ?? -1) : (b.basin ?? -1);
  }
  X[m - 1] = points[points.length - 1].x; Z[m - 1] = points[points.length - 1].z;
  if (groundAt) for (let k = 0; k < m; k++) G[k] = groundAt(X[k], Z[k]);
  const hi = (k) => (B[k] >= 0 ? Math.max(G[k], S[k]) : G[k]); // the highest the land may be around point k
  const nx = new Float64Array(m), nz = new Float64Array(m);
  for (let p = 0; p < passes; p++) {
    nx.set(X); nz.set(Z);
    for (let k = 1; k < m - 1; k++) {
      const cx = X[k] * 0.5 + (X[k - 1] + X[k + 1]) * 0.25, cz = Z[k] * 0.5 + (Z[k - 1] + Z[k + 1]) * 0.25;
      if (groundAt) {
        const lim = hi(k) + tol;
        if (groundAt(cx, cz) > lim) continue;
        if (groundAt((cx + X[k - 1]) * 0.5, (cz + Z[k - 1]) * 0.5) > Math.max(lim, hi(k - 1) + tol)) continue;
        if (groundAt((cx + X[k + 1]) * 0.5, (cz + Z[k + 1]) * 0.5) > Math.max(lim, hi(k + 1) + tol)) continue;
      }
      nx[k] = cx; nz[k] = cz;
    }
    X.set(nx); Z.set(nz);
    if (groundAt) for (let k = 1; k < m - 1; k++) G[k] = groundAt(X[k], Z[k]);
  }
  const out = [];
  for (let k = 0; k < m; k++) out.push({ x: X[k], z: Z[k], ground: G[k], surface: B[k] >= 0 ? S[k] : G[k], basin: B[k] });
  return out;
}

// ----------------------------------------------------------------------------------------------------------- profile

/**
 * Along a line of points ({ x, z } and, for lake points, basin >= 0 and surface): distance along (s), ground height
 * (groundAt(x, z), or each point's own ground), the bed floor (the lowest bed so far: water never climbs; lake points
 * use their level), drop per metre (slope, measured over +- RIVER.window metres with falls taken out) and a class per
 * sample: 'calm', 'riffle', 'rapids', 'cascade', 'fall', or 'lake' for points on a lake. falls: [{ k0, k1, top, bottom,
 * height }] with k0 the lip sample and k1 the foot sample. opts overrides any RIVER threshold.
 */
export function profile(points, groundAt, opts = {}) {
  const C = { ...RIVER, ...opts }, m = points.length;
  const s = new Float64Array(m), x = new Float64Array(m), z = new Float64Array(m), ground = new Float64Array(m), floor = new Float64Array(m);
  const lake = new Float64Array(m).fill(NaN), slope = new Float64Array(m), cls = new Array(m).fill('calm'), falls = [];
  for (let i = 0; i < m; i++) {
    const p = points[i]; x[i] = p.x; z[i] = p.z;
    if (i) s[i] = s[i - 1] + Math.hypot(x[i] - x[i - 1], z[i] - z[i - 1]);
    ground[i] = groundAt ? groundAt(p.x, p.z) : p.ground;
    if ((p.basin ?? -1) >= 0) lake[i] = p.surface;
    const bed = Number.isFinite(lake[i]) ? lake[i] : ground[i];
    floor[i] = i ? Math.min(floor[i - 1], bed) : bed;
  }
  if (m < 2) return { n: m, s, x, z, ground, floor, lake, slope, cls: m ? [Number.isFinite(lake[0]) ? 'lake' : 'calm'] : [], falls };
  // falls: anywhere the floor drops fallDrop or more within fallSpan metres (neighbouring samples always count)
  const reach = new Int32Array(m), flag = new Uint8Array(m);
  for (let i = 0, j = 0; i < m; i++) {
    if (j <= i) j = Math.min(i + 1, m - 1);
    while (j + 1 < m && s[j + 1] - s[i] <= C.fallSpan) j++;
    reach[i] = j;
    if (floor[i] - floor[j] >= C.fallDrop) flag[i] = 1;
  }
  for (let i = 0; i < m; i++) {
    if (!flag[i]) continue;
    const a = i; let e = reach[i];
    while (i + 1 < m && i + 1 <= e) { i++; if (flag[i]) e = Math.max(e, reach[i]); }
    // the cliff face inside the zone: from the first to the last really steep step
    let k0 = -1, k1 = -1;
    for (let k = a; k < e; k++) if ((floor[k] - floor[k + 1]) >= C.fallFace * Math.max(s[k + 1] - s[k], 1e-6)) { if (k0 < 0) k0 = k; k1 = k + 1; }
    if (k0 < 0) { k0 = a; k1 = e; }
    while (floor[k0] - floor[k1] < C.fallDrop && (k0 > a || k1 < e)) {
      const up = k0 > a ? floor[k0 - 1] - floor[k0] : -1, down = k1 < e ? floor[k1] - floor[k1 + 1] : -1;
      if (up >= down) k0--; else k1++;
    }
    falls.push({ k0, k1, top: floor[k0], bottom: floor[k1], height: floor[k0] - floor[k1] });
  }
  // the floor with every fall taken out, so the slope next to a cliff is the slope of the land around it
  const even = new Float64Array(m);
  let lift = 0, f = 0;
  for (let k = 0; k < m; k++) {
    const F = falls[f];
    if (F && k > F.k0 && k <= F.k1) { even[k] = F.top + lift; if (k === F.k1) { lift += F.height; f++; } continue; }
    even[k] = floor[k] + lift;
  }
  for (let i = 0, lo = 0, hi = 0; i < m; i++) {
    while (s[i] - s[lo] > C.window) lo++;
    if (hi < i) hi = i;
    while (hi + 1 < m && s[hi + 1] - s[i] <= C.window) hi++;
    let a = lo, b = hi; if (a === b) { a = Math.max(0, i - 1); b = Math.min(m - 1, i + 1); }
    slope[i] = (even[a] - even[b]) / Math.max(s[b] - s[a], 1e-6);
  }
  for (const F of falls) for (let k = F.k0; k <= F.k1; k++) cls[k] = 'fall';
  for (let i = 0; i < m; i++) {
    if (cls[i] === 'fall') continue;
    if (Number.isFinite(lake[i])) { cls[i] = 'lake'; continue; }
    const g = slope[i];
    if (g < C.calm) cls[i] = 'calm'; else if (g < C.riffle) cls[i] = 'riffle'; else if (g < C.rapids) cls[i] = 'rapids';
    else cls[i] = 'steep';
  }
  // steep parts: a cascade when held over cascadeRun metres, else rapids
  for (let i = 0; i < m; i++) {
    if (cls[i] !== 'steep') continue;
    let e = i; while (e + 1 < m && cls[e + 1] === 'steep') e++;
    const run = s[Math.min(e + 1, m - 1)] - s[i], c2 = run >= C.cascadeRun ? 'cascade' : 'rapids';
    for (let k = i; k <= e; k++) cls[k] = c2;
    i = e;
  }
  return { n: m, s, x, z, ground, floor, lake, slope, cls, falls };
}

// -------------------------------------------------------------------------------------------------------- plan river

/**
 * The water level along a river (replaces WaterLand's lev[]). Never rises downstream.
 *   calm / riffle / rapids: the bed floor minus opts.bank (1.2 m), smoothed (opts.smooth passes).
 *   cascade: steps - flat pools poolMin to poolMax metres long with a drop of dropMin to dropMax at each lip.
 *   fall: the full jump at the lip, no smoothing across it, then flat water for opts.plunge metres (the plunge pool).
 * opts.fixed: array, one per sample, a level to pin (a lake the river passes or ends in) or NaN where free; without it,
 * lake samples of the profile are pinned to their lake level. When a pinned level lies above the river upstream of it,
 * the free samples just before it are raised to meet it (as WaterLand does today); two pinned levels that would make
 * water climb are settled by lowering the downstream one.
 * Returns { level: Float32Array, speed: Float32Array (0..1), features: { falls: [...], steps: [...] } }:
 *   falls: { s, x, z, dirX, dirZ, top, bottom, height, footX, footZ, pool, k0, k1 }  (lip position, water levels)
 *   steps: { s, x, z, drop, pool }
 */
export function planRiver(prof, opts = {}) {
  const C = { ...RIVER, ...opts }, m = prof.n, { s, x, z, cls } = prof;
  const fixedIn = opts.fixed || prof.lake, isFixed = new Uint8Array(m), hard = new Uint8Array(m);
  const lev = new Float64Array(m);
  for (let i = 0; i < m; i++) {
    const f = fixedIn ? fixedIn[i] : NaN;
    if (f !== null && f !== undefined && Number.isFinite(f)) { isFixed[i] = 1; lev[i] = f; } else lev[i] = prof.floor[i] - C.bank;
  }
  for (let i = 1; i < m; i++) if (!isFixed[i] && lev[i] > lev[i - 1]) lev[i] = lev[i - 1];
  for (let i = m - 2; i >= 0; i--) if (!isFixed[i] && lev[i] < lev[i + 1]) lev[i] = lev[i + 1];
  for (let i = 1; i < m; i++) if (lev[i] > lev[i - 1]) lev[i] = lev[i - 1];
  const at = (sv) => { // world point at distance sv along the line
    let k = 0; while (k < m - 2 && s[k + 1] < sv) k++;
    const f = s[k + 1] > s[k] ? Math.min(Math.max((sv - s[k]) / (s[k + 1] - s[k]), 0), 1) : 0;
    return [x[k] + (x[k + 1] - x[k]) * f, z[k] + (z[k + 1] - z[k]) * f];
  };
  const falls = [], steps = [];
  // falls: keep the whole jump, flat plunge pool below
  for (const F of prof.falls || []) {
    const { k0, k1 } = F, top = lev[k0], bottom = lev[k1];
    hard[k0] = 1;
    let k = k0 + 1;
    for (; k <= k1; k++) { if (!isFixed[k]) lev[k] = bottom; hard[k] = 1; }
    for (; k < m && s[k] <= s[k1] + C.plunge; k++) { if (!isFixed[k]) lev[k] = Math.max(lev[k], bottom); hard[k] = 1; }
    let dx = x[k1] - x[k0], dz = z[k1] - z[k0], dl = Math.hypot(dx, dz);
    if (dl < 1e-6) { const a = Math.max(0, k0 - 1), b = Math.min(m - 1, k1 + 1); dx = x[b] - x[a]; dz = z[b] - z[a]; dl = Math.hypot(dx, dz) || 1; }
    falls.push({ s: s[k0], x: x[k0], z: z[k0], dirX: dx / dl, dirZ: dz / dl, top, bottom, height: top - bottom, footX: x[k1], footZ: z[k1], pool: C.plunge, k0, k1 });
  }
  // cascades: equal steps between the level where the steep part starts and the level where it ends
  for (let a = 0; a < m; a++) {
    if (cls[a] !== 'cascade') continue;
    let b = a; while (b + 1 < m && cls[b + 1] === 'cascade') b++;
    const e = Math.min(b + 1, m - 1), len = s[e] - s[a], L0 = lev[a], D = L0 - lev[e];
    if (len > 1e-6 && D >= C.dropMin * 0.5) {
      const kdLo = Math.max(1, Math.ceil(D / C.dropMax - 1e-9)), kdHi = Math.max(1, Math.floor(D / C.dropMin + 1e-9));
      const kpLo = Math.max(1, Math.ceil(len / C.poolMax - 1e-9)), kpHi = Math.max(1, Math.floor(len / C.poolMin + 1e-9));
      const lo = Math.max(kdLo, kpLo), hi = Math.min(kdHi, kpHi);
      // both limits met when possible; on land steeper than dropMax / poolMin (40 %) the drop limit wins and pools get shorter
      const k = lo <= hi ? Math.min(Math.max(Math.round(len / C.poolWant), lo), hi) : kdLo;
      const P = len / k, d = D / k;
      for (let i = a; i <= b; i++) {
        if (isFixed[i]) continue;
        const t = Math.min(k - 1, Math.floor((s[i] - s[a]) / P + 1e-9));
        if (!hard[i]) lev[i] = L0 - t * d;
        hard[i] = 1;
      }
      const last = e > b ? k : k - 1;
      for (let t = 1; t <= last; t++) { const sv = s[a] + t * P, [px, pz] = at(sv); steps.push({ s: sv, x: px, z: pz, drop: d, pool: P }); }
    }
    a = b;
  }
  // smooth the free parts; hard and pinned samples hold still, so the jumps stay sharp
  const tmp = new Float64Array(m);
  for (let p = 0; p < C.smooth; p++) {
    tmp.set(lev);
    for (let i = 1; i < m - 1; i++) if (!hard[i] && !isFixed[i]) lev[i] = tmp[i] * 0.5 + (tmp[i - 1] + tmp[i + 1]) * 0.25;
  }
  for (let i = 1; i < m; i++) if (lev[i] > lev[i - 1]) lev[i] = lev[i - 1];
  // speed 0..1 from the drop per metre (square root, full at 15 %); lakes still, falls full, pools and plunge calmer
  const speed = new Float32Array(m);
  for (let i = 0; i < m; i++) {
    const c = cls[i];
    speed[i] = isFixed[i] || c === 'lake' ? 0.05 : c === 'fall' ? 1 : c === 'cascade' ? 0.7
      : 0.12 + 0.88 * Math.sqrt(Math.min(Math.max(prof.slope[i], 0), C.rapids) / C.rapids);
  }
  for (let p = 0; p < 2; p++) { const o = Float32Array.from(speed); for (let i = 1; i < m - 1; i++) if (cls[i] !== 'fall') speed[i] = o[i] * 0.5 + (o[i - 1] + o[i + 1]) * 0.25; }
  return { level: Float32Array.from(lev), speed, features: { falls, steps } };
}
