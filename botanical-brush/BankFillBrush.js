// BankFillBrush.js
// Owner 2026-11-30 ('can we make a second brush ... same way, that auto fill ... that can be merged with the meadow or
// grass, to make the banks'; picked: one new tile with Grass | Meadow). Fills the drawn shape like Water > Lake (a loop or
// open curve is filled; a tap or straight line gives a wide patch) with ground and grass, or grass with flowers. It gives
// way to Toon Water: no plant stands in the water, and the ones by the shore are shorter, so the edge reads as a bank.
// Plants, ground colours and shaders are the Meadow brush's own (MeadowFieldBrush.js).
import * as THREE from 'three';
import { leftOutFlowers } from './leftOutFlowers.js';
import { lightFlowers } from './lightFlowers.js';
import {
  MEADOW_PALETTES, createRng, noise2D, fbm2D, getMeadowGeometries, createMeadowMaterial, MeadowBucket, jitter,
  getGrassTexture
} from './MeadowFieldBrush.js';

// Every bank takes the same colours and the same ground pattern, so banks drawn over each other look like one.
const SAME = 8123;
const smooth = THREE.MathUtils.smoothstep;

function bankPalette() {
  const pal = {};
  for (const [k, v] of Object.entries(MEADOW_PALETTES.alpineSummer)) pal[k] = typeof v === 'string' && v.startsWith('#') ? new THREE.Color(v) : v;
  return pal;
}

/** The drawn shape as a filled area on the ground: depth(x, z) is metres inside its edge (below 0 = outside). */
function buildArea(points, scale) {
  const raw = [];
  for (const p of points || []) {
    const q = p?.position ?? p;
    if (!q || !Number.isFinite(q.x)) continue;
    const last = raw[raw.length - 1];
    if (!last || (q.x - last.x) ** 2 + (q.y - last.y) ** 2 + (q.z - last.z) ** 2 > 1e-6) raw.push({ x: q.x, y: q.y, z: q.z });
  }
  if (!raw.length) raw.push({ x: 0, y: 0, z: 0 });
  const max = 64;
  const pts = raw.length <= max ? raw : Array.from({ length: max }, (_, i) => {
    const f = (i / (max - 1)) * (raw.length - 1), a = raw[Math.floor(f)], b = raw[Math.min(raw.length - 1, Math.floor(f) + 1)], t = f % 1;
    return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t };
  });

  let length = 0;
  const cum = [0];
  for (let i = 1; i < pts.length; i++) { length += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z); cum.push(length); }
  let area2 = 0;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) area2 += pts[j].x * pts[i].z - pts[i].x * pts[j].z;
  const polyArea = Math.abs(area2) * 0.5;
  // The same shapes count as a filled outline as for Water > Lake.
  const base = 0.24 * scale;
  const closed = pts.length >= 3 && polyArea > base * base * 1.1;
  const reach = closed ? base : base * (length < base * 2.8 ? 2.3 : 2.0);

  const segs = [];
  const n = pts.length;
  for (let i = 0; i < (closed ? n : n - 1); i++) {
    const a = pts[i], b = pts[(i + 1) % n];
    const du = b.x - a.x, dv = b.z - a.z, lenSq = du * du + dv * dv;
    if (lenSq < 1e-10) continue;
    segs.push({ a, du, dv, dy: b.y - a.y, lenSq, t0: cum[i] / Math.max(1e-6, length), t1: i + 1 < n ? cum[i + 1] / Math.max(1e-6, length) : 1 });
  }

  const inside = (x, z) => {
    let hit = false;
    for (let i = 0, j = n - 1; i < n; j = i++) {
      if ((pts[i].z > z) !== (pts[j].z > z) && x < ((pts[j].x - pts[i].x) * (z - pts[i].z)) / (pts[j].z - pts[i].z + 1e-12) + pts[i].x) hit = !hit;
    }
    return hit;
  };

  const edgeFreq = 1.5 / Math.max(0.08, base);
  const at = (x, z) => {
    let best = Infinity, t = 0, hSum = 0, wSum = 0;
    if (!segs.length) { best = Math.hypot(x - pts[0].x, z - pts[0].z); hSum = pts[0].y; wSum = 1; }
    for (const s of segs) {
      const k = THREE.MathUtils.clamp(((x - s.a.x) * s.du + (z - s.a.z) * s.dv) / s.lenSq, 0, 1);
      const d = Math.hypot(x - s.a.x - s.du * k, z - s.a.z - s.dv * k);
      const w = 1 / (d * d + 0.015);
      hSum += (s.a.y + s.dy * k) * w; wSum += w;
      if (d < best) { best = d; t = s.t0 + (s.t1 - s.t0) * k; }
    }
    let depth = closed && inside(x, z) ? best + reach : reach - best;
    depth += (fbm2D(x * edgeFreq + 3.7, z * edgeFreq - 2.1, SAME) - 0.5) * 0.3 * reach; // wavy edge
    return { depth, y: hSum / wSum, t };
  };

  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const p of pts) { minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x); minZ = Math.min(minZ, p.z); maxZ = Math.max(maxZ, p.z); }
  const pad = reach * 1.2;
  const box = { minX: minX - pad, maxX: maxX + pad, minZ: minZ - pad, maxZ: maxZ + pad };
  const estArea = (closed ? polyArea : 0) + length * reach * (closed ? 1 : 2) + Math.PI * reach * reach;
  return { at, box, estArea, reach };
}

/** The soft ground under the grass: the Meadow ground's colours and grass picture, over the whole area. */
function buildBankGround(area, scale, pal, toon) {
  const { box } = area;
  const spanX = box.maxX - box.minX, spanZ = box.maxZ - box.minZ;
  const cell = Math.max((lightFlowers.on ? 0.085 : 0.06) * scale, Math.sqrt((spanX * spanZ) / 4500));
  const nx = Math.max(2, Math.ceil(spanX / cell)), nz = Math.max(2, Math.ceil(spanZ / cell));
  const pos = [], col = [], uv = [], idx = [];
  const root = pal.grassRoot, tip = pal.grassTip, c = new THREE.Color(), tone = new THREE.Color();
  const tile = 0.3 * scale, f = 6.0 / Math.max(0.2, scale), fade = 0.16 * scale;
  const index = new Map();
  const depths = [];
  const vertex = (i, j) => {
    const key = j * (nx + 1) + i;
    const seen = index.get(key);
    if (seen !== undefined) return seen;
    const x = box.minX + (spanX * i) / nx, z = box.minZ + (spanZ * j) / nz;
    const here = area.at(x, z);
    const lumps = fbm2D(x * f, z * f, SAME + 53), fine = noise2D(x * f * 3.1, z * f * 3.1, SAME + 59);
    const rise = smooth(here.depth, 0, area.reach);
    const bump = toon ? 0.4 : 1;
    const h = (rise * 0.012 + ((lumps - 0.5) * 0.014 * rise + (fine - 0.5) * 0.004) * bump) * scale - 0.002 * scale;
    pos.push(x, here.y + h, z);
    uv.push(x / tile, z / tile);
    const patch = fbm2D(x * f * 0.8 + 13, z * f * 0.8 - 7, SAME + 61);
    if (toon) c.copy(pal.grassMid).lerp(root, 0.12).lerp(tone.copy(pal.grassMid).lerp(tip, 0.3), smooth(lumps + (fine - 0.5) * 0.12, 0.45, 0.65));
    else c.copy(root).lerp(pal.grassMid, 0.55 + 0.25 * fine + 0.15 * patch).multiplyScalar(0.8 + 0.12 * fine);
    c.multiplyScalar(1.12);
    col.push(c.r, c.g, c.b, smooth(here.depth, 0, fade));
    depths.push(here.depth);
    index.set(key, depths.length - 1);
    return depths.length - 1;
  };
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const a = vertex(i, j), b = vertex(i + 1, j), d = vertex(i, j + 1), e = vertex(i + 1, j + 1);
    if (depths[a] <= 0 && depths[b] <= 0 && depths[d] <= 0 && depths[e] <= 0) continue;
    idx.push(a, d, b, b, d, e);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 4));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  const matOpts = { vertexColors: true, transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false, map: getGrassTexture(toon) };
  const mesh = new THREE.Mesh(g, toon ? new THREE.MeshToonMaterial(matOpts) : new THREE.MeshLambertMaterial(matOpts));
  mesh.name = 'bank_ground';
  mesh.frustumCulled = false;
  mesh.renderOrder = -2;
  return mesh;
}

export function paintBankFill(system, points, options = {}) {
  const seedNum = typeof options.seed === 'number' ? Math.floor(options.seed) : 4242;
  const rng = createRng(seedNum);
  const rawSize = typeof options.size === 'number' && options.size > 0 ? options.size : 1.0;
  const scale = rawSize < 0.25 ? rawSize / 0.05 : rawSize;
  const quality = system?.qualityScale ?? 1.0;
  const density = THREE.MathUtils.clamp((options.density ?? 1.0) * quality, 0.35, 2.2) * (lightFlowers.on ? 0.62 : 1);
  const flowers = options.bankPlants === 'meadow';
  const toon = options.look !== 'real'; // matches the cartoon water unless Realistic is asked for
  const canopy = 0.34 * scale;

  const area = buildArea(points, scale);
  const pal = bankPalette();
  if (lightFlowers.on) { pal.grassRoot.set('#385c27'); pal.grassMid.set('#568c32'); pal.grassTip.set('#b8cc49'); } // the new meadows' greens (owner 2026-12-01: all patches in one toon style)
  const geos = getMeadowGeometries();
  const uGrowth = { value: THREE.MathUtils.clamp(options.initialGrowth ?? 0.0, 0, 1) };
  const plantMat = createMeadowMaterial(system.sharedUniforms, uGrowth);
  plantMat.uniforms.uToon.value = toon ? 1 : 0;

  const _q = new THREE.Quaternion(), _e = new THREE.Euler(), _m = new THREE.Matrix4(), _s = new THREE.Vector3(), _p = new THREE.Vector3();
  const cA = new THREE.Color(), cB = new THREE.Color(), cC = new THREE.Color();
  const place = (x, y, z, wide, tall, lean) => {
    _e.set((rng() - 0.5) * lean, rng() * Math.PI * 2, (rng() - 0.5) * lean, 'YXZ');
    _q.setFromEuler(_e);
    _m.compose(_p.set(x, y, z), _q, _s.set(wide, tall, wide));
  };

  // One jittered grid per kind of plant. A very large shape keeps the same number of plants, spread wider and made wider.
  const scatter = (perM2, cap, minDepth, each) => {
    const normal = 1 / Math.sqrt(perM2 / (scale * scale));
    const limit = Math.round(cap * Math.min(1, quality));
    const step = Math.max(normal, Math.sqrt(area.estArea / limit));
    const spread = Math.min(1.8, step / normal);
    const { box } = area;
    for (let z = box.minZ; z <= box.maxZ; z += step) {
      for (let x = box.minX; x <= box.maxX; x += step) {
        const px = x + (rng() - 0.5) * step * 0.95, pz = z + (rng() - 0.5) * step * 0.95;
        const here = area.at(px, pz);
        if (here.depth < minDepth) continue;
        const start = Math.min(0.72, here.t * 0.45 + rng() * 0.1);
        each(px, here.y, pz, here.depth, spread, start);
      }
    }
  };

  const grass = new MeadowBucket(), seedGrass = new MeadowBucket();
  const daisy = new MeadowBucket(), poppy = new MeadowBucket(), umbel = new MeadowBucket();
  const edge = (depth) => 0.55 + 0.45 * smooth(depth, 0, 0.28 * scale); // shorter towards the outer edge

  // tall clumps
  scatter(34 * density, 800, 0.06 * scale, (x, y, z, depth, spread, start) => {
    const swell = fbm2D(x * 1.65 / scale, z * 1.65 / scale, SAME + 11);
    const h = canopy * (0.62 + 0.58 * swell) * edge(depth) * (0.85 + rng() * 0.3);
    place(x, y, z, h * (0.82 + rng() * 0.36) * spread, h, 0.18);
    jitter(cA, pal.grassMid, rng, 0.03, 0.08, 0.08);
    if (swell > 0.58) cA.lerp(pal.grassTip, (swell - 0.58) * 0.45);
    grass.add(_m, cA, pal.grassTip, pal.oatHead, start, Math.min(1, start + 0.28), 0.95, rng());
  });
  // short turf between them
  scatter(30 * density, 600, 0.03 * scale, (x, y, z, depth, spread, start) => {
    const h = canopy * (0.3 + rng() * 0.3) * edge(depth);
    place(x, y, z, h * (1.1 + rng() * 0.4) * spread, h, 0.2);
    jitter(cA, pal.grassMid, rng, 0.03, 0.08, 0.08);
    grass.add(_m, cA, pal.grassTip, pal.oatHead, start, Math.min(1, start + 0.28), 0.8, rng());
  });
  // a few seed heads
  scatter((flowers ? 4 : 6) * density, 130, 0.14 * scale, (x, y, z, depth, spread, start) => {
    const h = canopy * (1.15 + rng() * 0.4) * edge(depth);
    place(x, y, z, h * 0.92, h, 0.14);
    jitter(cA, pal.grassMid, rng, 0.02, 0.06, 0.06);
    jitter(cB, pal.grassTip, rng, 0.02, 0.05, 0.05);
    jitter(cC, pal.oatHead, rng, 0.02, 0.06, 0.06);
    seedGrass.add(_m, cA, cB, cC, start, Math.min(1, start + 0.3), 1.25, rng());
  });
  // Meadow: daisies, poppies and yarrow in little colonies
  if (flowers) scatter(17 * density, 320, 0.1 * scale, (x, y, z, depth, spread, start) => {
    const f = 1.65 / scale;
    const scores = [
      [daisy, fbm2D(x * f * 1.15, z * f * 1.15, SAME + 101) + 0.06, pal.daisyPetal, pal.daisyCenter, 0.9, 1.05],
      [poppy, fbm2D(x * f * 1.35, z * f * 1.35, SAME + 307) - 0.02, pal.poppyBase, pal.poppyTip, 1.05, 1.18],
      [umbel, leftOutFlowers.has('umbel') ? -1e9 : fbm2D(x * f * 1.1, z * f * 1.1, SAME + 409), pal.umbelBase, pal.umbelTip, 1.12, 1.12]
    ].sort((a, b) => b[1] - a[1]);
    const [bucket, , petal, tip, tall, sway] = scores[0];
    const h = canopy * (tall + rng() * 0.34) * edge(depth);
    place(x, y, z, h * (0.95 + rng() * 0.18), h, 0.14);
    jitter(cA, pal.grassMid, rng, 0.02, 0.05, 0.05);
    jitter(cB, petal, rng, 0.02, 0.05, 0.05);
    jitter(cC, tip, rng, 0.02, 0.05, 0.05);
    const st = Math.min(0.68, start + 0.1);
    bucket.add(_m, cA, cB, cC, st, Math.min(1, st + 0.32), sway, rng());
  });

  const group = new THREE.Group();
  const meshes = [];
  const ground = options.ground === false ? null : buildBankGround(area, scale, pal, toon);
  if (ground) { group.add(ground); meshes.push(ground); }
  const groundFade = (g) => { if (ground) ground.material.opacity = Math.min(1, g * 2.5); };
  groundFade(uGrowth.value);

  // Each plant mesh remembers where its plants stand, so water can take some away and give them back.
  const plants = [];
  for (const [bucket, geo, isFlower] of [[grass, geos.grass, false], [seedGrass, geos.seedGrass, false], [daisy, geos.daisy, true], [poppy, geos.poppy, true], [umbel, geos.umbel, true]]) {
    const mesh = bucket.build(geo, plantMat, true);
    if (!mesh) continue;
    geo.computeBoundingBox();
    const b = geo.boundingBox;
    group.add(mesh); meshes.push(mesh);
    plants.push({
      mesh, isFlower,
      halfWidth: Math.max(-b.min.x, b.max.x, -b.min.z, b.max.z),
      matrices: mesh.instanceMatrix.array.slice(),
      growth: mesh.geometry.getAttribute('aInstGrowth').array.slice()
    });
  }

  /** waters: [{ sample, bounds, inverse }] of the water on screen. No water = every plant back as it was. */
  const applyWater = (waters) => {
    const world = new THREE.Vector3(), local = new THREE.Vector3();
    for (const { mesh, isFlower, halfWidth, matrices, growth } of plants) {
      const m = mesh.instanceMatrix.array;
      const gAttr = mesh.geometry.getAttribute('aInstGrowth');
      for (let i = 0; i < mesh.count; i++) {
        const o = i * 16;
        world.set(matrices[o + 12], matrices[o + 13], matrices[o + 14]).applyMatrix4(group.matrixWorld);
        let dry = Infinity; // metres from the plant's foot to the nearest water edge, below 0 = standing in water
        for (const w of waters) {
          local.copy(world).applyMatrix4(w.inverse);
          if (local.distanceTo(w.bounds.center) > w.bounds.radius + 0.3) continue;
          const s = w.sample(local);
          if (Math.abs(s.above) < 0.12) dry = Math.min(dry, -s.depth);
        }
        const wide = Math.hypot(matrices[o], matrices[o + 1], matrices[o + 2]) * halfWidth;
        const clear = isFlower ? 0.04 * scale : wide * 0.45;
        const gone = dry < clear;
        const k = gone || dry === Infinity ? 1 : 0.45 + 0.55 * THREE.MathUtils.clamp((dry - clear) / Math.max(0.01, wide * 1.2), 0, 1);
        for (let c = 0; c < 3; c++) { m[o + c] = matrices[o + c] * k; m[o + 4 + c] = matrices[o + 4 + c] * k; m[o + 8 + c] = matrices[o + 8 + c] * k; }
        // A plant in the water is held at "not grown yet", which the shader does not draw.
        gAttr.array[i * 4] = gone ? 2 : growth[i * 4];
        gAttr.array[i * 4 + 1] = gone ? 3 : growth[i * 4 + 1];
      }
      mesh.instanceMatrix.needsUpdate = true;
      gAttr.needsUpdate = true;
    }
  };

  const materials = [plantMat];
  if (ground) materials.push(ground.material);
  const id = options.id !== undefined ? options.id : THREE.MathUtils.generateUUID();
  const strokeRecord = {
    id,
    type: 'bank_fill',
    seed: seedNum,
    group,
    materials,
    meshes,
    uGrowth,
    growth: uGrowth.value,
    growthSpeed: THREE.MathUtils.clamp(options.growthSpeed ?? 1.0, 0.2, 2.5),
    isGrowing: uGrowth.value < 1.0,
    applyWater,
    waterKey: '',
    update(dt) {
      if (this.uGrowth.value < 1.0) this.setGrowth(this.uGrowth.value + dt * 0.6 * this.growthSpeed);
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
