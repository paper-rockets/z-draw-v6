import * as THREE from 'three';

/**
 * Owner 2026-12-01 ('work here till it's great, then add to app ... wanted to optimize'): makes drawn plants cheaper without
 * changing how they look. Off = exactly as before; only the plant sandbox turns it on for now.
 * 1. Plants off the screen are skipped (the plant code had that check off, because a plant's shader moves it a little).
 * 2. Lines of the same plant share one copy of the shape instead of each storing its own.
 * 3. A plant that is small on the screen is drawn with fewer triangles (owner 2026-12-01 'LOD perhaps'). The simpler
 *    versions use the same points, so they cost only a short list of numbers once per plant kind and no extra draws.
 *    `lod` can be switched off and on at any moment.
 */
export const fastPlants = { on: false, lod: false };

// Rain, birds, butterflies, water and the bank move or join in ways a fixed outline cannot cover: always drawn.
const ALWAYS_DRAWN = /rain|puddles|flock|water|bank/;

const shapes = new Map<string, { attribute: THREE.BufferAttribute; users: number }>();

function keyOf(name: string, a: THREE.BufferAttribute): string {
  const bytes = new Uint8Array(a.array.buffer, a.array.byteOffset, a.array.byteLength);
  let h1 = 0x811c9dc5, h2 = 5381;
  for (let i = 0; i < bytes.length; i++) { h1 = Math.imul(h1 ^ bytes[i], 0x01000193); h2 = (Math.imul(h2, 33) + bytes[i]) | 0; }
  return `${name}|${a.itemSize}|${a.array.constructor.name}|${a.normalized}|${a.count}|${h1}|${h2}`;
}
const sameData = (a: THREE.BufferAttribute, b: THREE.BufferAttribute) => {
  for (let i = 0; i < a.array.length; i++) if (a.array[i] !== b.array[i]) return false;
  return true;
};

function shareShape(geometry: THREE.BufferGeometry): void {
  const used: string[] = [];
  const take = (name: string, a: THREE.BufferAttribute): THREE.BufferAttribute => {
    const key = keyOf(name, a);
    const known = shapes.get(key);
    if (known && !sameData(known.attribute, a)) return a;
    if (known) known.users++; else shapes.set(key, { attribute: a, users: 1 });
    used.push(key);
    return shapes.get(key)!.attribute;
  };
  const shared: string[] = [];
  for (const [name, a] of Object.entries(geometry.attributes)) {
    // Only the plain shape: what differs per copy stays with its line.
    if ((a as THREE.InstancedBufferAttribute).isInstancedBufferAttribute || !(a as THREE.BufferAttribute).isBufferAttribute) continue;
    geometry.setAttribute(name, take(name, a as THREE.BufferAttribute));
    shared.push(name);
  }
  if (geometry.index) geometry.setIndex(take('index', geometry.index));
  // three.js frees every buffer of a geometry it disposes, also one that other lines still use. So the shared parts are
  // taken off first, unless this was the last line using them.
  const dispose = geometry.dispose;
  let done = false;
  geometry.dispose = function () {
    if (!done) {
      done = true;
      let last = true;
      for (const key of used) { const s = shapes.get(key); if (s && --s.users > 0) last = false; else shapes.delete(key); }
      if (!last) { for (const name of shared) geometry.deleteAttribute(name); geometry.setIndex(null); }
    }
    dispose.call(geometry);
  };
}

// ---- simpler versions ----
type Levels = { start: number; count: number }[];
const simplified = new Map<string, { index: THREE.BufferAttribute; levels: Levels }>();

/**
 * Takes triangles away where they change the outline least: a point slides onto a neighbour, cheapest first. Only points of
 * the same joined piece and the same colour part, so a petal stays a petal; every piece keeps at least one triangle
 * and most of its surface (`keep`), or a field of flowers would lose its colour from afar.
 */
function simplify(pos: THREE.BufferAttribute, part: (i: number) => number, index: ArrayLike<number>, goals: number[], keep: number[]): number[][] {
  const n = pos.count, P = new Float64Array(n * 3);
  for (let i = 0; i < n; i++) { P[i * 3] = pos.getX(i); P[i * 3 + 1] = pos.getY(i); P[i * 3 + 2] = pos.getZ(i); }
  const tri: number[][] = [];
  for (let i = 0; i + 2 < index.length; i += 3) tri.push([index[i], index[i + 1], index[i + 2]]);
  const Q = new Float64Array(n * 10), around: Set<number>[] = Array.from({ length: n }, () => new Set<number>());
  const N = [0, 0, 0];
  const normal = (a: number, b: number, c: number) => {
    const ux = P[b * 3] - P[a * 3], uy = P[b * 3 + 1] - P[a * 3 + 1], uz = P[b * 3 + 2] - P[a * 3 + 2], vx = P[c * 3] - P[a * 3], vy = P[c * 3 + 1] - P[a * 3 + 1], vz = P[c * 3 + 2] - P[a * 3 + 2];
    N[0] = uy * vz - uz * vy; N[1] = uz * vx - ux * vz; N[2] = ux * vy - uy * vx;
    return Math.hypot(N[0], N[1], N[2]);
  };
  const plane = (v: number, x: number, y: number, z: number, at: number, w: number) => {
    const d = -(x * P[at * 3] + y * P[at * 3 + 1] + z * P[at * 3 + 2]), k = v * 10;
    Q[k] += w * x * x; Q[k + 1] += w * x * y; Q[k + 2] += w * x * z; Q[k + 3] += w * x * d; Q[k + 4] += w * y * y;
    Q[k + 5] += w * y * z; Q[k + 6] += w * y * d; Q[k + 7] += w * z * z; Q[k + 8] += w * z * d; Q[k + 9] += w * d * d;
  };
  const area = new Float64Array(n), size = new Float64Array(n);
  const edges = new Map<number, number>(), piece = Int32Array.from({ length: n }, (_, i) => i);
  const root = (i: number): number => { while (piece[i] !== i) i = piece[i] = piece[piece[i]]; return i; };
  tri.forEach(([a, b, c], t) => {
    for (const v of [a, b, c]) around[v].add(t);
    piece[root(b)] = root(a); piece[root(c)] = root(a);
    const l = normal(a, b, c); if (l < 1e-12) return;
    for (const v of [a, b, c]) plane(v, N[0] / l, N[1] / l, N[2] / l, a, l);
    for (const [x, y] of [[a, b], [b, c], [c, a]]) { const k = Math.min(x, y) * n + Math.max(x, y); edges.set(k, (edges.get(k) ?? 0) + 1); }
  });
  // the free edge of a petal or leaf is its outline: hold it with a plane standing on that edge
  tri.forEach(([a, b, c]) => {
    const l = normal(a, b, c); if (l < 1e-12) return;
    const nx = N[0] / l, ny = N[1] / l, nz = N[2] / l;
    for (const [x, y] of [[a, b], [b, c], [c, a]]) {
      if (edges.get(Math.min(x, y) * n + Math.max(x, y)) !== 1) continue;
      const ex = P[y * 3] - P[x * 3], ey = P[y * 3 + 1] - P[x * 3 + 1], ez = P[y * 3 + 2] - P[x * 3 + 2], q = ex * ex + ey * ey + ez * ez;
      const mx = ey * nz - ez * ny, my = ez * nx - ex * nz, mz = ex * ny - ey * nx, ml = Math.hypot(mx, my, mz); if (ml < 1e-12) continue;
      for (const v of [x, y]) plane(v, mx / ml, my / ml, mz / ml, x, q * 2);
    }
  });
  const error = (a: number, b: number) => { // a slides onto b
    const x = P[b * 3], y = P[b * 3 + 1], z = P[b * 3 + 2], k = a * 10, j = b * 10, f = (i: number) => Q[k + i] + Q[j + i];
    return f(0) * x * x + 2 * f(1) * x * y + 2 * f(2) * x * z + 2 * f(3) * x + f(4) * y * y + 2 * f(5) * y * z + 2 * f(6) * y + f(7) * z * z + 2 * f(8) * z + f(9)
      + 1e-7 * Math.hypot(P[a * 3] - x, P[a * 3 + 1] - y, P[a * 3 + 2] - z);
  };
  const alive = tri.map(() => true), left = new Int32Array(n), queue: { a: number; b: number; e: number; s: number }[] = [], stamp = new Int32Array(n);
  tri.forEach((t) => { const k = root(t[0]); left[k]++; const l = normal(t[0], t[1], t[2]); area[k] += l; size[k] += l; });
  const push = (a: number, b: number) => { if (part(a) === part(b)) queue.push({ a, b, e: error(a, b), s: stamp[a] + stamp[b] }); };
  for (const k of edges.keys()) { const a = Math.floor(k / n), b = k % n; push(a, b); push(b, a); }
  let total = tri.length; const out: number[][] = [];
  let waiting: typeof queue = [];
  goals.forEach((goal, step) => {
    queue.push(...waiting); waiting = [];
    queue.sort((x, y) => y.e - x.e);
    let added = 0;
    while (total > goal && queue.length) {
      const { a, b, s: was } = queue.pop()!;
      if (was !== stamp[a] + stamp[b] || !around[a].size || !around[b].size) continue;
      const both = [...around[a]].filter((t) => around[b].has(t)), rest = [...around[a]].filter((t) => !around[b].has(t));
      const home = root(a); if (!both.length || left[home] - both.length < 1) continue;
      let turned = false, change = 0;
      for (const t of both) change -= normal(tri[t][0], tri[t][1], tri[t][2]);
      for (const t of rest) {
        const [x, y, z] = tri[t]; normal(x, y, z); const ox = N[0], oy = N[1], oz = N[2]; change -= Math.hypot(ox, oy, oz);
        const l = normal(x === a ? b : x, y === a ? b : y, z === a ? b : z);
        if (l < 1e-12 || ox * N[0] + oy * N[1] + oz * N[2] <= 0.1 * l * Math.hypot(ox, oy, oz)) { turned = true; break; }
        change += l;
      }
      if (turned) continue;
      if (area[home] + change < size[home] * (part(a) === 0 ? keep[step] * 0.75 : keep[step])) { waiting.push({ a, b, e: error(a, b), s: was }); continue; }
      area[home] += change;
      for (const t of both) { alive[t] = false; total--; left[home]--; for (const v of tri[t]) around[v].delete(t); }
      for (const t of rest) { tri[t] = tri[t].map((v) => (v === a ? b : v)); around[b].add(t); }
      around[a].clear();
      for (let i = 0; i < 10; i++) Q[b * 10 + i] += Q[a * 10 + i];
      stamp[b]++;
      const next = new Set<number>(); for (const t of around[b]) for (const v of tri[t]) if (v !== b) next.add(v);
      for (const v of next) { push(b, v); push(v, b); added++; }
      if (added > 40) { queue.sort((x, y) => y.e - x.e); added = 0; }
    }
    out.push(tri.filter((_, t) => alive[t]).flat());
  });
  return out;
}

const MID = 0.45, FAR = 0.2, MID_BELOW = 120, FAR_BELOW = 52; // share of the triangles left; plant height on screen in points
const sizeOnScreen = new THREE.Vector2(), centre = new THREE.Vector3(), eye = new THREE.Vector3(), column = new THREE.Vector3();

function addLevels(mesh: THREE.InstancedMesh, share: (a: THREE.BufferAttribute) => string): void {
  const g = mesh.geometry, pos = g.attributes.position as THREE.BufferAttribute;
  // Only shapes whose points are where they are drawn (the flower pack bends its petals in the shader).
  const tags = (g.attributes.aVertMeta ?? g.attributes.aStage) as THREE.BufferAttribute | undefined;
  if (!g.index || !pos || !tags || g.groups.length || g.index.count / 3 < 24 || !mesh.boundingSphere) return;
  const key = `${share(pos)}|${share(g.index)}`;
  let made = simplified.get(key);
  if (!made) {
    const full = Array.from(g.index.array), n = full.length / 3;
    const [mid, far] = simplify(pos, (i) => tags.getZ(i), full, [Math.round(n * MID), Math.round(n * FAR)], [0.86, 0.72]);
    const all = [...full, ...mid, ...far], Kind = pos.count > 65535 ? Uint32Array : Uint16Array;
    made = { index: new THREE.BufferAttribute(new Kind(all), 1), levels: [{ start: 0, count: full.length }, { start: full.length, count: mid.length }, { start: full.length + mid.length, count: far.length }] };
    simplified.set(key, made);
  }
  const { levels } = made;
  g.setIndex(made.index.clone()); // its own copy here; shareShape makes lines of the same plant use one
  g.setDrawRange(levels[0].start, levels[0].count);
  g.userData.levels = levels;
  g.computeBoundingBox();
  let scale = 0; const m = new THREE.Matrix4(), step = Math.max(1, Math.floor(mesh.count / 24)); let seen = 0;
  for (let i = 0; i < mesh.count; i += step) { mesh.getMatrixAt(i, m); scale += column.setFromMatrixColumn(m, 1).length(); seen++; }
  const box = g.boundingBox!, tall = Math.max(box.max.y - box.min.y, (box.max.x - box.min.x) * 0.7, (box.max.z - box.min.z) * 0.7) * (seen ? scale / seen : 1);
  // the outline that was made wider for the wind is not how big the line is
  const sphere = mesh.boundingSphere, reach = Math.max(0, (sphere.radius - 0.45) / 1.15);
  let level = 0;
  mesh.onBeforeRender = (renderer, _scene, camera) => {
    let next = 0;
    if (fastPlants.lod) {
      const c = camera as THREE.PerspectiveCamera, e = mesh.matrixWorld.elements, grown = Math.hypot(e[4], e[5], e[6]);
      const far = c.isPerspectiveCamera ? Math.max(0.01, centre.copy(sphere.center).applyMatrix4(mesh.matrixWorld).distanceTo(eye.setFromMatrixPosition(c.matrixWorld)) - reach * grown) : 1;
      const px = (tall * grown * c.projectionMatrix.elements[5] * renderer.getSize(sizeOnScreen).y) / 2 / far;
      // a little slack, so a plant right at the limit does not switch to and fro
      const at = (limit: number, below: number) => px < limit * (level >= below ? 1.12 : 1);
      next = at(FAR_BELOW, 2) ? 2 : at(MID_BELOW, 1) ? 1 : 0;
    }
    level = next;
    g.setDrawRange(levels[next].start, levels[next].count);
  };
}

/** Called once for a plant line that was just grown. */
export function makeFast(group: THREE.Object3D, variety: string, size: number): void {
  if (!fastPlants.on) return;
  group.traverse((o) => {
    const mesh = o as THREE.InstancedMesh;
    if (!mesh.isMesh) return;
    if (!mesh.frustumCulled && !ALWAYS_DRAWN.test(variety)) {
      // The outline of everything in this part, with room for wind, bend and leaves the shader shapes.
      let sphere: THREE.Sphere | null = null;
      if (mesh.isInstancedMesh) { mesh.computeBoundingSphere(); sphere = mesh.boundingSphere; }
      else if (!(mesh.geometry as THREE.InstancedBufferGeometry).isInstancedBufferGeometry) { mesh.geometry.computeBoundingSphere(); sphere = mesh.geometry.boundingSphere; }
      if (sphere && Number.isFinite(sphere.radius)) { sphere.radius = sphere.radius * 1.15 + 0.45 * Math.max(1, size); mesh.frustumCulled = true; }
    }
    if (mesh.isInstancedMesh && !ALWAYS_DRAWN.test(variety)) addLevels(mesh, (a) => keyOf('', a));
    if (mesh.isInstancedMesh) shareShape(mesh.geometry);
  });
}

/** For tests: how many shared shapes are kept and how many lines use them. */
export const sharedShapes = () => ({ kept: shapes.size, uses: [...shapes.values()].reduce((n, s) => n + s.users, 0) });
