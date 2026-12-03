// Owner 2026-12-01: painted puddles, lakes and rivers on real land, drawn with the Super Water shaders, grassy banks from the
// meadow brushes. botanical-brush/WaterLand.js = land and levels, SuperWaterBrush.js = the look.
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
// @ts-ignore plain JS module
import { createSky } from '../../botanical-brush/superwater/pro/js/sky.js';
// @ts-ignore plain JS module
import { applyAtmosphere } from '../../botanical-brush/superwater/pro/js/atmosphere.js';
// @ts-ignore plain JS module
import { TOON_PRESETS } from '../../botanical-brush/superwater/toon/js/toon-presets.js';
// @ts-ignore plain JS module
import * as superWater from '../../botanical-brush/SuperWaterBrush.js';
// @ts-ignore plain JS module
import * as waterLand from '../../botanical-brush/WaterLand.js';
// @ts-ignore plain JS module
import { buildRocks } from '../../botanical-brush/WaterRocks.js';
// @ts-ignore plain JS module
import { buildEdgePlants } from '../../botanical-brush/WaterEdgePlants.js';
// @ts-ignore plain JS module
import { buildFalls } from '../../botanical-brush/WaterFall.js';
// @ts-ignore plain JS module without types
import { BotanicalBrushSystem } from '../../botanical-brush/BotanicalBrushSystem.js';
// @ts-ignore plain JS module without types
import { paintLightMeadow } from '../../botanical-brush/LightMeadow.js';

const { LANDS, N, CELL, HALF, bankLines, buildLand, fillMap, landMesh, riverMesh, ringMesh, sampleGrid, stillMesh, waterAt } = waterLand as any;
type P = { x: number; z: number };
type Stroke = { points: P[]; kind: string; size: number; seed: number };
const $ = (id: string) => document.getElementById(id)!;
const params = new URLSearchParams(location.search), phone = matchMedia('(pointer: coarse)').matches;
// ONE table of every number that differs between the two versions. Phones start on Fast, PCs on Super nice (?quality=fast|nice).
const QUALITY: Record<string, any> = {
  // fallRows / fallCols: detail of each falling sheet (rows down, columns per strand); mist: puffs per fall; fallRocks: lip, foot and ledge rocks
  fast: { name: 'fast', pixelRatio: 1.25, antialias: false, fft: 64, landSeg: 220, bankLines: 8, rocks: 150, reeds: 60, lilies: 30, ringSeg: 24, lace: false, fallRows: 12, fallCols: 3, mist: 8, fallRocks: 70 },
  nice: { name: 'nice', pixelRatio: 2, antialias: true, fft: 128, landSeg: 320, bankLines: 22, rocks: 600, reeds: 220, lilies: 110, ringSeg: 64, lace: true, fallRows: 28, fallCols: 7, mist: 32, fallRocks: 220 }
};
const Q = QUALITY[params.get('quality') === 'fast' || params.get('quality') === 'nice' ? params.get('quality')! : phone ? 'fast' : 'nice'];
const renderer = new THREE.WebGLRenderer({ antialias: Q.antialias, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, Q.pixelRatio));
renderer.toneMapping = THREE.NeutralToneMapping;
$('view').appendChild(renderer.domElement);
const scene = new THREE.Scene();
scene.fog = new THREE.FogExp2(0x9fb6c8, 0.0003);
const camera = new THREE.PerspectiveCamera(42, 1, 1, 20000);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true; controls.maxPolarAngle = 1.5; controls.minDistance = 12; controls.maxDistance = 1600;
const lights = { sun: new THREE.DirectionalLight(0xffffff, 3), hemi: new THREE.HemisphereLight(0xbfd8ff, 0x0b2a3a, 1.5) };
scene.add(lights.sun, lights.hemi, createSky({ safeHash: true }));

const water: any = superWater.createSuperWater(renderer, { fft: Q.fft, seg: 8, aniso: 4, fade: [5000, 900, 160], flat: 900 }, { lace: Q.lace });
applyAtmosphere({ hour: 10.5, preset: { ...TOON_PRESETS.lagoon, fog: 9000 }, clouds: 0.2, sky: water.sky, ocean: water.ocean, lights, scene, renderer });
for (const k of ['Shallow', 'Mid', 'Deep', 'Far', 'Crest']) water.tu[`uT${k}`].value.set((TOON_PRESETS.sunny as any)[`t${k}`]);
if (water.setLakeWaves) water.setLakeWaves(); else water.ocean.setWaves(5.5, 14, 0); // a light breeze: short, low waves
water.tu.uShorePeriod.value = 3.6; water.tu.uShoreFoam.value = 0.85; water.tu.uWind.value = 5.5; water.tu.uShallowSheen.value = 0.3;
water.grounds.toon.uniforms.uGrassC.value.set('#6aa544');

const land = new THREE.Mesh(new THREE.BufferGeometry(), water.grounds.toon), ring = new THREE.Mesh(new THREE.BufferGeometry(), water.grounds.toon);
const still = new THREE.Mesh(new THREE.BufferGeometry(), water.still.toon);
const run = new THREE.Mesh(new THREE.BufferGeometry(), water.river.toon);
for (const m of [land, ring, still, run]) { m.frustumCulled = false; scene.add(m); }
run.renderOrder = 2;
const plants: any = new BotanicalBrushSystem(null as any, {});
scene.add(plants.rootGroup);

// ---- land ----
let landName = params.get('land') ?? 'valley', grassOn = true;
const ground = new Float32Array(N * N), dug = new Float32Array(N * N);
const shapeGround = () => { for (let c = 0; c < ground.length; c++) ground[c] = LANDS[landName](((c % N) + 0.5) * CELL - HALF, (Math.floor(c / N) + 0.5) * CELL - HALF) + dug[c]; };

const loop = (cx: number, cz: number, rx: number, rz: number): P[] => Array.from({ length: 44 }, (_, i) => {
  const a = (i / 44) * Math.PI * 2, k = 1 + 0.16 * Math.sin(a * 2 + 0.6) + 0.1 * Math.sin(a * 3);
  return { x: cx + Math.cos(a) * rx * k, z: cz + Math.sin(a) * rz * k };
});
const path = (...p: number[][]): P[] => new THREE.CatmullRomCurve3(p.map(([x, z]) => new THREE.Vector3(x, 0, z))).getPoints(60).map((v) => ({ x: v.x, z: v.z }));
let nextSeed = 5;
const make = (points: P[], kind = 'auto', size = 70): Stroke => ({ points, kind, size, seed: (nextSeed += 6) });
/** One of each, placed by the land itself: the lake in the lowest hollow, a high pond, a river from the pond down to the lake. */
const example = (): Stroke[] => {
  nextSeed = 5;
  // the cliff: only a spring on the plateau; the fall, the plunge pool, the cascade and the lake come by themselves
  if (landName === 'cliff') return [make([{ x: -4, z: -150 }], 'spring', 70)];
  const spot = (low: boolean, avoid?: P) => {
    let best = { x: 0, z: 0 }, score = Infinity;
    for (let z = -115; z <= 115; z += 10) for (let x = -115; x <= 115; x += 10) {
      const far = avoid ? Math.hypot(x - avoid.x, z - avoid.z) : 0; if (avoid && (far < 140 || far > 230)) continue;
      let h = 0; for (let a = 0; a < 6; a++) h += sampleGrid(ground, x + Math.cos(a) * 28, z + Math.sin(a) * 28);
      if ((low ? h : -h) < score) { score = low ? h : -h; best = { x, z }; }
    }
    return best;
  };
  const a = spot(true), b = spot(false, a), dx = a.x - b.x, dz = a.z - b.z, side = (t: number, w: number) => [b.x + dx * t - dz * w, b.z + dz * t + dx * w];
  const p1 = side(0.55, 0.42), p2 = side(0.72, 0.5);
  return [make(loop(a.x, a.z, 62, 48), 'lake'), make(loop(b.x, b.z, 22, 17), 'lake', 45), make(path([b.x, b.z], side(0.28, 0.07), side(0.45, -0.08), side(0.66, 0.08), side(0.82, -0.02), [a.x, a.z]), 'river', 55),
    make([{ x: p1[0], z: p1[1] }], 'puddle', 36), make([{ x: p2[0], z: p2[1] }], 'puddle', 22)];
};

let strokes: Stroke[] = [], L: any = null, look = params.get('look') === 'real' ? 'real' : 'toon';
const clearPlants = () => { for (const s of [...plants.strokes.values()]) { plants.rootGroup.remove(s.group); s.dispose(); } plants.strokes.clear(); };
function growBanks() {
  clearPlants();
  if (!grassOn) return;
  const m = new THREE.Matrix4(), long = 24, mixes = ['summer', 'grass', 'meadow', 'grass', 'toon', 'grass'];
  let count = 0;
  for (const full of bankLines(L)) for (let i = 0; i < full.length - 1 && count < Q.bankLines; i += long) {
    const part: THREE.Vector3[] = full.slice(i, i + long + 1); if (part.length < 4) continue;
    for (const row of [0, 1]) {
      // the second row stands a little further up the bank, taller
      const pts = part.map((p, k) => {
        const a = part[Math.max(0, k - 1)], b = part[Math.min(part.length - 1, k + 1)], l = Math.hypot(b.x - a.x, b.z - a.z) || 1, nx = -(b.z - a.z) / l, nz = (b.x - a.x) / l;
        const up = sampleGrid(L.sd, p.x + nx * 3, p.z + nz * 3) < sampleGrid(L.sd, p.x - nx * 3, p.z - nz * 3) ? 1 : -1, x = p.x + nx * up * row * 3.2, z = p.z + nz * up * row * 3.2;
        return { position: new THREE.Vector3(x, sampleGrid(L.H, x, z), z), normal: new THREE.Vector3(0, 1, 0) };
      });
      const { group } = paintLightMeadow(plants, pts, { size: row ? 5.6 : 4.4, seed: 11 + count * 7 + row, mix: row ? mixes[count % mixes.length] : 'grass', initialGrowth: 1, density: 0.35, ground: false } as any);
      // every plant and the turf under it follow the land, and none stands in the water or the wash
      group.traverse((o: any) => {
        if (o.isInstancedMesh) {
          const size = o.count, keep: number[] = [];
          for (let k = 0; k < size; k++) {
            o.getMatrixAt(k, m); const e = m.elements;
            // no hedge: plants drift up the bank, thick near the water and loose further out, with gaps
            const rnd = Math.abs(Math.sin(e[12] * 12.9898 + e[14] * 78.233 + k) * 43758.5453) % 1, gx = sampleGrid(L.soft, e[12] + 2, e[14]) - sampleGrid(L.soft, e[12] - 2, e[14]), gz = sampleGrid(L.soft, e[12], e[14] + 2) - sampleGrid(L.soft, e[12], e[14] - 2), gl = Math.hypot(gx, gz) || 1;
            const out = (rnd * rnd * 10 - 1.5) * (row ? 1 : 0.25); e[12] -= gx / gl * out; e[14] -= gz / gl * out;
            const gap = waterLand.noise(e[12] * 0.07 + 30, e[14] * 0.07) < 0.34, r = sampleGrid(L.R, e[12], e[14]), c = sampleGrid(L.beach, e[12], e[14]);
            e[13] = sampleGrid(L.H, e[12], e[14]) - 0.05;
            const steep = Math.hypot(sampleGrid(L.H, e[12] + 1, e[14]) - sampleGrid(L.H, e[12] - 1, e[14]), sampleGrid(L.H, e[12], e[14] + 1) - sampleGrid(L.H, e[12], e[14] - 1)) / 2 > 1.1; // none on a rock face
            if (gap || steep || r < 0.1 + 1.15 * c * c || sampleGrid(L.sd, e[12], e[14]) > -0.7) continue;
            o.setMatrixAt(k, m); keep.push(k);
          }
          // those left out are not drawn at all
          const parts = [o.instanceMatrix, ...Object.values(o.geometry.attributes).filter((t: any) => t.isInstancedBufferAttribute)] as THREE.InstancedBufferAttribute[];
          for (const t of parts) { const w = t.itemSize, a = t.array as Float32Array; keep.forEach((k, n) => a.copyWithin(n * w, k * w, k * w + w)); t.needsUpdate = true; }
          o.count = keep.length;
        } else if (o.isMesh) {
          const p = o.geometry.attributes.position;
          for (let k = 0; k < p.count; k++) p.setY(k, sampleGrid(L.H, p.getX(k), p.getZ(k)) + 0.12);
          p.needsUpdate = true; o.geometry.computeVertexNormals();
        }
      });
    }
    count++;
  }
}
const swap = (m: THREE.Mesh, g: THREE.BufferGeometry) => { m.geometry.dispose(); m.geometry = g; };
// rocks, reeds and lily pads: instanced, a handful of draw calls; left out while the land is being dragged
const deco = new THREE.Group(); scene.add(deco);
let rocksOn = true, edgeOn = true, skipDeco = false, edgeUpdate: (t: number) => void = () => {};
const rocksGroup = new THREE.Group(), edgeGroup = new THREE.Group(); deco.add(rocksGroup, edgeGroup);
const clearDeco = (g: THREE.Group) => { for (const c of [...g.children]) { g.remove(c); (c as THREE.Mesh).geometry?.dispose(); ((c as THREE.Mesh).material as THREE.Material)?.dispose(); } };
function growDeco() {
  clearDeco(rocksGroup); clearDeco(edgeGroup);
  if (skipDeco) return;
  rocksGroup.add(buildRocks(L, Q.rocks).group);
  const e = buildEdgePlants(L, Q.reeds, Q.lilies); edgeGroup.add(e.group); edgeUpdate = e.update;
}
// waterfalls, plunge pools, mist, lip and ledge rocks, rock colour on steep faces (WaterFall.js): rebuilt with the land, also while dragging
let falls: any = null;
function growFalls() {
  if (falls) { scene.remove(falls.group); falls.dispose(); }
  falls = buildFalls(L, land.geometry, Q, water.tex); falls.setLook(look); scene.add(falls.group);
}
let lastTimes = { land: 0, meshes: 0, falls: 0, plants: 0 };
function rebuild() {
  const t0 = performance.now();
  L = buildLand(strokes, ground);
  const t1 = performance.now();
  fillMap(water.tex, L);
  swap(land, landMesh(L, Q.landSeg)); swap(ring, ringMesh(L, LANDS[landName], Q.ringSeg)); swap(still, stillMesh(L)); swap(run, riverMesh(L));
  still.visible = still.geometry.index!.count > 0; run.visible = run.geometry.index!.count > 0;
  const t2 = performance.now();
  growFalls();
  const t3 = performance.now();
  growBanks(); growDeco();
  lastTimes = { land: t1 - t0, meshes: t2 - t1, falls: t3 - t2, plants: performance.now() - t3 };
  return performance.now() - t0;
}
const restart = () => { shapeGround(); strokes = params.has('empty') ? [] : example(); rebuild(); };
restart();

// ---- buttons ----
let kind = 'lake', size = 70, tool = 'water', drawing = false;
const setDraw = (on: boolean) => { drawing = on; controls.enabled = !on; $('draw').setAttribute('aria-pressed', String(on)); };
$('draw').onclick = () => setDraw(!drawing);
const history: (() => void)[] = [];
$('undo').onclick = () => { const back = history.pop(); if (back) back(); else strokes = strokes.slice(0, -1); rebuild(); };
$('clear').onclick = () => { const all = strokes; history.push(() => { strokes = all; }); strokes = []; rebuild(); };
$('settings').onclick = () => { const open = $('sheet').dataset.open !== 'true'; $('sheet').dataset.open = String(open); $('settings').setAttribute('aria-pressed', String(open)); shift(); };
const pills = (id: string, value: string, set: (v: string) => void) => {
  const all = [...$(id).querySelectorAll('button')];
  const pick = (v: string) => { all.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.v === v))); set(v); };
  all.forEach((b) => { b.onclick = () => pick(b.dataset.v!); });
  pick(value);
};
let ready = false;
pills('tool', 'water', (v) => { tool = v; $('kindRow').hidden = v !== 'water'; });
pills('kind', 'lake', (v) => { kind = v; });
pills('land', landName, (v) => { if (!ready) return; landName = v; dug.fill(0); history.length = 0; restart(); });
pills('look', look, (v) => { look = v; land.material = ring.material = water.grounds[look]; still.material = water.still[look]; run.material = water.river[look]; falls?.setLook(look); });
pills('quality', Q.name, (v) => { if (!ready || v === Q.name) return; params.set('quality', v); location.search = params.toString(); });
pills('rocks', 'on', (v) => { rocksOn = v === 'on'; rocksGroup.visible = rocksOn; });
pills('edge', 'on', (v) => { edgeOn = v === 'on'; edgeGroup.visible = edgeOn; });
pills('grass', 'on', (v) => { if (!ready) return; grassOn = v === 'on'; growBanks(); });
ready = true;
const slider = (id: string, set: (v: number) => void) => { const s = $(id) as HTMLInputElement; s.oninput = () => set(+s.value); };
slider('size', (v) => { size = v * 70; });
slider('waves', (v) => { water.uniforms.uWaveK.value = v; });
slider('flow', (v) => { water.uniforms.uFlow.value = v; });

// ---- drawing on the land ----
const trail = new THREE.Line(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: 0x1d6fa8, depthTest: false }));
trail.frustumCulled = false; trail.renderOrder = 9; trail.visible = false; scene.add(trail);
const topOf = (x: number, z: number): number => Math.max(sampleGrid(L.H, x, z), sampleGrid(L.sd, x, z) > 0 ? sampleGrid(L.level, x, z) : -99);
const ray = new THREE.Raycaster();
const at = (e: PointerEvent): P | null => { // walk along the view line until it meets the land
  const r = renderer.domElement.getBoundingClientRect();
  ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2), camera);
  const o = ray.ray.origin, d = ray.ray.direction, above = (t: number) => o.y + d.y * t > topOf(o.x + d.x * t, o.z + d.z * t);
  for (let t = 2, last = 0; t < 2400; t += 2) {
    if (above(t)) { last = t; continue; }
    let b = t; for (let k = 0; k < 12; k++) { const m = (last + b) / 2; if (above(m)) last = m; else b = m; }
    const x = o.x + d.x * b, z = o.z + d.z * b;
    return Math.max(Math.abs(x), Math.abs(z)) < HALF - 30 ? { x, z } : null;
  }
  return null;
};
let drag = -1, points: P[] = [], before: Float32Array | null = null, next = 0;
const dab = (p: P) => {
  const r = size * 0.5, up = tool === 'raise' ? 1.1 : -1.1;
  for (let j = Math.max(0, Math.floor((p.z - r + HALF) / CELL)); j < Math.min(N, (p.z + r + HALF) / CELL); j++) for (let i = Math.max(0, Math.floor((p.x - r + HALF) / CELL)); i < Math.min(N, (p.x + r + HALF) / CELL); i++) {
    const k = 1 - Math.hypot((i + 0.5) * CELL - HALF - p.x, (j + 0.5) * CELL - HALF - p.z) / r; if (k > 0) dug[j * N + i] += up * k * k * (3 - 2 * k);
  }
};
const el = renderer.domElement;
el.addEventListener('pointerdown', (e) => {
  const p = drawing && drag < 0 && !e.button ? at(e) : null; if (!p) return;
  drag = e.pointerId; points = [p]; before = tool === 'water' ? null : dug.slice(); try { el.setPointerCapture(e.pointerId); } catch { /* not a real pointer */ }
  if (before) dab(p);
});
el.addEventListener('pointermove', (e) => {
  const p = e.pointerId === drag ? at(e) : null; if (!p) return;
  const q = points[points.length - 1]; if (Math.hypot(p.x - q.x, p.z - q.z) < 2) return;
  points.push(p);
  if (before) { dab(p); if (performance.now() > next) { shapeGround(); const g = grassOn; grassOn = false; skipDeco = true; const ms = rebuild(); skipDeco = false; grassOn = g; next = performance.now() + ms * 1.5; } return; }
  trail.geometry.dispose(); trail.geometry = new THREE.BufferGeometry().setFromPoints(points.map((v) => new THREE.Vector3(v.x, topOf(v.x, v.z) + 1, v.z))); trail.visible = true;
});
const end = (e: PointerEvent) => {
  if (e.pointerId !== drag) return; drag = -1; trail.visible = false;
  if (before) { const old = before; history.push(() => { dug.set(old); shapeGround(); }); shapeGround(); }
  else { const all = strokes; strokes = [...strokes, kind === 'spring' ? make([points[0]], 'spring', size) : make(points, kind, size)]; history.push(() => { strokes = all; }); } // a spring is where the finger first touched
  rebuild();
};
el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end);

// ---- view ----
const shift = () => { // on a phone the open sheet lifts the picture, so the water stays in view above it
  const w = innerWidth || 1, h = innerHeight || 1, open = w < 768 && $('sheet').dataset.open === 'true';
  if (open) camera.setViewOffset(w, h, 0, $('sheet').offsetHeight / 2 - 28, w, h); else camera.clearViewOffset();
};
const resize = () => { const w = innerWidth || 1, h = innerHeight || 1; renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); shift(); };
const frameView = (top: boolean) => {
  // a spring's water goes where the land takes it, so frame what is wet rather than what was drawn
  const wetPts: P[] = []; if (strokes.some((s) => s.kind === 'spring') && L?.any) for (let c = 0; c < N * N; c += 7) if (L.sd[c] > 0) wetPts.push({ x: ((c % N) + 0.5) * CELL - HALF, z: (Math.floor(c / N) + 0.5) * CELL - HALF });
  const d = Math.max(1, 1.15 / camera.aspect); const all = wetPts.length ? wetPts : strokes.flatMap((s) => s.points), mid = (k: 'x' | 'z') => all.length ? (Math.min(...all.map((q) => q[k])) + Math.max(...all.map((q) => q[k]))) / 2 : 0, mx = mid('x'), mz = mid('z'); controls.target.set(mx, 20, mz);
  camera.position.set(mx, top ? 430 * d : 20 + 150 * d, mz + (top ? 1 : 250 * d)); controls.update();
};
$('top').onclick = () => frameView(true); $('side').onclick = () => frameView(false);
addEventListener('resize', resize); resize(); frameView(params.get('view') === 'top');
setDraw(params.get('draw') === '1');
let then = performance.now(), time = 20;
const frame = () => {
  const now = performance.now(), dt = Math.min((now - then) / 1000, 0.05); then = now; time += dt;
  water.ocean.update(time, dt, camera); water.sky.uSkyTime.value = time;
  plants.update(dt); edgeUpdate(time); falls?.update(time); controls.update();
  const c = camera.position;
  if (Math.max(Math.abs(c.x), Math.abs(c.z)) < HALF) c.y = Math.max(c.y, topOf(c.x, c.z) + 4);
  renderer.render(scene, camera);
};
// the shaders are made ready in the background, so the page answers while it waits
$('loading').hidden = false;
water.ocean.update(time, 0.016, camera);
void renderer.compileAsync(scene, camera).then(() => { then = performance.now(); renderer.setAnimationLoop(frame); $('loading').hidden = true; });
(window as any).__water = { THREE, waterLand, ring, Q, phone, waterAt: (x: number, z: number) => waterAt(L, x, z), get falls() { return falls; }, get times() { return lastTimes; },
  // for the picture tool: one step of a Raise (up 1) or Dig (up -1) drag at (x, z), rebuilt the quick way the page does while dragging
  reset() { dug.fill(0); restart(); },
  drag(x: number, z: number, up = 1) { const t = tool; tool = up >= 0 ? 'raise' : 'lower'; if (up) dab({ x, z }); tool = t; shapeGround(); const g = grassOn; grassOn = false; skipDeco = true; const ms = rebuild(); skipDeco = false; grassOn = g; return ms; }, setStrokes(s: Stroke[]) { strokes = s; return rebuild(); }, make, example, topOf, renderer, scene, camera, controls, water, still, run, land, plants, rebuild, frame, get strokes() { return strokes; }, get L() { return L; } };
