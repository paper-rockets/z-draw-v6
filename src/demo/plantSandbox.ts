// Plant sandbox (owner 2026-11-20: 'load the flowers in sandbox, with way to frame and screenshot on my own, and export as
// transparent png'). Grows one plant brush with the real plant code and the app's studio light and wind; turn and zoom the
// view to frame it (or tap Frame), then Save PNG writes a see-through picture of the plant.
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { BOTANICAL_BRUSHES, applyBotanicalBrush } from '../presets/botanicalBrushes';
import { attachBotanical, disposeBotanical, updateBotanical, setBotanicalWind, getBotanicalWind, syncBotanicalLight } from '../core/botanicalStrokes';
import { leftOutFlowers } from '../../botanical-brush/leftOutFlowers.js';
import { lightFlowers } from '../../botanical-brush/lightFlowers.js';
import { fastPlants } from '../core/botanicalFast';
import type { BrushSettings, StrokePoint } from '../types';

// Owner 2026-11-30 ('Ensure deleted flowers are also deleted from patches').
for (const k of ['tulip', 'orchid', 'daisy', 'umbel']) leftOutFlowers.add(k);
// Owner 2026-12-01 ('Each flower ideally 400-700'). ?light=0 shows the app's flowers as they are in the app.
// ?fast=0 = without the speed-ups, to compare.
fastPlants.on = new URLSearchParams(location.search).get('fast') !== '0';
lightFlowers.on = new URLSearchParams(location.search).get('light') !== '0';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const view = $('view');

// ?precision=mediump draws like the app does (the app's renderer is mediump; shaders that force highp fail to link there).
const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true, ...(new URLSearchParams(location.search).get('precision') === 'mediump' ? { precision: 'mediump' } : {}) });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.outputColorSpace = THREE.SRGBColorSpace;
view.appendChild(renderer.domElement);
const scene = new THREE.Scene();
const BACKGROUND = new THREE.Color(0xcdcfd2); // the app's drawing background
scene.background = BACKGROUND;
const camera = new THREE.PerspectiveCamera(45, 1, 0.02, 300);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;

// Same studio light as the app (lightingController defaults): warm key light from the front right, soft sky fill.
const STUDIO = { direction: { x: 4.5, y: 7.5, z: 5.0 }, color: '#ffecd0', intensity: 1.6 };
scene.add(new THREE.HemisphereLight(0xffffff, 0x777777, STUDIO.intensity * 0.35));
const sun = new THREE.DirectionalLight(STUDIO.color, STUDIO.intensity);
sun.position.set(STUDIO.direction.x, STUDIO.direction.y, STUDIO.direction.z);
scene.add(sun);
const grid = new THREE.GridHelper(20, 40, 0x9a9c9f, 0xb4b6b9);
scene.add(grid); grid.visible = false; // owner 2026-11-30 ('remove grid floor or make less visible'): off until ticked in Settings

// Owner 2026-11-30 ('DELETE', pictures): not shown here. (Both are still in the app's own menu.)
const NOT_SHOWN = ['botanical_tulip', 'botanical_orchid', 'botanical_daisy', 'botanical_garden'];
// Owner 2026-11-30 ('HIDE THE ORCHIDS'): hidden here, not deleted. Set to false to show them again.
const HIDE_ORCHIDS = true;
// Owner 2026-11-30 (Tall Grass, 'Remove, don't delete'): hidden here, code kept. Take a name out to show it again.
const HIDDEN_FOR_NOW = ['reed_bed'];
const isOrchid = (key: string) => HIDE_ORCHIDS && key.includes('orchid');
const ENTRIES: { id: string; name: string; settings: BrushSettings; hidden?: boolean }[] = BOTANICAL_BRUSHES.filter((b) => !NOT_SHOWN.includes(b.id) && !isOrchid(b.id)).map((b) => ({ id: b.id, name: b.name.replace(/^[^A-Za-z]+/, ''), settings: applyBotanicalBrush(b, { opacity: 1 } as unknown as BrushSettings) }));
// Owner 2026-11-27 ('make the sandbox in a way I can test'): brushes the engine has but the app menu does not list.
// Only on this test page, so they can be judged before any goes into the app. ?plant=hidden_<variety> opens one.
// Owner 2026-11-27 ('remove all that are in the Not In The App yet section, except tall grass'): only the tall grass
// (the engine's reed blades, the same ones the meadows mix in) is left; the other 15 were taken off this list.
const HIDDEN: [string, string][] = [
  ['reed_bed', 'Tall Grass'],
  // 2026-11-28: the other AI's remade flowers (ToonFlowerPack.js) and garden flowers (ToonGardenPack.js), to compare.
  ['pack_wildflower', 'New Wildflower'], ['pack_daisy', 'New Daisy'], ['pack_tulip', 'New Tulip'], ['pack_field', 'New Field of Flowers'], ['pack_garden', 'New Mixed Garden'], ['pack_orchid', 'New Orchid'], ['pack_orchid_spray', 'New Orchid Spray'], ['pack_orchid_sprig', 'New Orchid Sprig'], ['pack_orchid_stem', 'New Orchid Stem'], ['pack_vine', 'New Living Vines'], ['pack_flora_vine', 'New Flora Vine'], ['pack_flora_garden', 'New Flora Garden'], ['pack_flora_blossoms', 'New Flora Blossoms'],
  ['garden_sunflower', 'Garden Sunflower'], ['garden_rose', 'Garden Rose'], ['garden_lily', 'Garden Lily'], ['garden_iris', 'Garden Iris'], ['garden_foxglove', 'Garden Foxglove'], ['garden_peony', 'Garden Peony'], ['garden_bluebell', 'Garden Bluebell'], ['garden_cottage', 'Garden Cottage Garden'],
  // Owner 2026-11-30 ('from the meadows can you also extract the flowers'): each meadow flower on its own.
  ['from_summer_daisy', 'Summer Daisy'], ['from_summer_golden', 'Golden Buttercup'], ['from_summer_apricot', 'Apricot Cosmos'], ['from_summer_rose', 'Pink Wild Rose'], ['from_summer_cornflower', 'Blue Cornflower'], ['from_summer_field_poppy', 'Field Poppy'], ['from_summer_coral_poppy', 'Coral Poppy'], ['from_summer_crimson_poppy', 'Crimson Poppy'], ['from_summer_lace', "Queen Anne's Lace"],
  ['from_meadow_daisy', 'Meadow Daisy'], ['from_meadow_poppy', 'Meadow Poppy'], ['from_toon_poppy', 'Toon Meadow Poppy'], ['from_toon_daisy', 'Toon Meadow Daisy'], ['from_toon_wildflower', 'Toon Meadow Cosmos'],
  // 2026-11-27: the other AI's four new cartoon brushes (botanical-brush/ToonNaturePack.js), here to be judged first.
  ['rain_only', 'Rain only'], ['puddles_only', 'Puddles only'], // 2026-11-28: botanical-brush/RainBrush.js (Rain and Puddles went into the app menu)
  // Owner 2026-11-30 ('this is not all flowers and vegetations'): plants the engine still draws but no list had. Most were
  // taken off this list on 2026-11-27; they are back only for the All view, in their own section.
  // Owner 2026-12-01: rebuilt meadows and vines (botanical-brush/LightMeadow.js).
  ['light_meadow', 'New Meadow'], ['light_toon', 'New Poppy Meadow'], ['light_summer', 'New Summer Meadow'], ['light_grass', 'New Meadow Grass'], ['light_ground', 'New Grass Ground'], ['light_wheat', 'New Golden Wheat'], ['light_clover', 'New Clover'], ['light_fern', 'New Fern'],
  ['vine_rose', 'Wild Rose Vine'], ['vine_cornflower', 'Cornflower Vine'], ['vine_daisy', 'Daisy Vine'], ['vine_mixed', 'Mixed Vine'], ['vine_leafy', 'Leafy Vine'],
  ['field', 'Field of Flowers'],
  ['fern_fronds', 'Fern Fronds'], ['clover_field', 'Clover Field'],
  ['dandelion_patch', 'Dandelion Patch'], // Golden Wheat went into the app menu
];
for (const [variety, name] of HIDDEN) {
  if (isOrchid(variety) || HIDDEN_FOR_NOW.includes(variety)) continue;
  const b = { id: `hidden_${variety}`, name, hint: '', variety, category: 'Meadow', defaultSize: 0.045, menuGroup: 'flowers' } as Parameters<typeof applyBotanicalBrush>[0];
  ENTRIES.push({ id: b.id, name, settings: applyBotanicalBrush(b, { opacity: 1 } as unknown as BrushSettings), hidden: true });
}
const params = new URLSearchParams(location.search);
let current = ENTRIES.find((e) => e.id === params.get('plant')) ?? ENTRIES[0];
let seed = 7;
// Owner 2026-11-27: Realistic / Toon look for the meadow brushes ('' = the brush's own look). ?look=real|toon opens with it.
let look = (params.get('look') ?? '') as '' | 'real' | 'toon';
const holder = new THREE.Group();
scene.add(holder);
let mesh: THREE.Mesh | null = null;
let count = 0;

/** A gentle S along the ground, like a short stroke drawn on the floor. */
// Owner 2026-11-27 (Toon Water): the stroke can also be a loop (pond) or a tap (puddle). ?shape=line|loop|tap opens with it.
let shape = (params.get('shape') ?? 'line') as 'line' | 'loop' | 'tap';
function line(): StrokePoint[] {
  const up = new THREE.Vector3(0, 1, 0);
  if (shape === 'tap') return [{ position: new THREE.Vector3(0, 0, 0), normal: up } as unknown as StrokePoint];
  if (shape === 'loop') {
    const m = 40;
    return Array.from({ length: m }, (_, k) => {
      const a = (k / (m - 1)) * Math.PI * 2 * 0.97;
      const r = 0.7 + Math.sin(a * 3) * 0.08;
      return { position: new THREE.Vector3(Math.cos(a) * r, 0, Math.sin(a) * r * 0.75), normal: up } as unknown as StrokePoint;
    });
  }
  const n = 32;
  return Array.from({ length: n }, (_, k) => {
    const t = k / (n - 1);
    return { position: new THREE.Vector3((t - 0.5) * 1.6, 0, Math.sin(t * Math.PI * 2) * 0.12), normal: new THREE.Vector3(0, 1, 0) } as unknown as StrokePoint;
  });
}

// Owner 2026-11-27 ('make the sandbox so I can test and draw'): Draw button = drag on the ground to draw your own
// strokes with the chosen plant (each stroke stays; Clear removes everything). With Draw off, dragging turns the view.
let drawMode = params.get('draw') === '1';
let showSample = true; // the ready-made sample stroke; Clear hides it, Grow again brings it back
const drawn: THREE.Mesh[] = [];
function plantSettings(s: number) {
  // ?water=puddle|pond forces the Toon Water shape, like the app's Water row.
  const water = params.get('water') as BrushSettings['botanicalWater'] | null;
  // ?bank=meadow, like the app's Bank > Fill row.
  const bank = params.get('bank') === 'meadow' ? { botanicalBank: 'meadow' } : {};
  return { ...current.settings, botanicalSeed: s, botanicalDensity: 1, botanicalLook: look || 'toon', ...(water ? { botanicalWater: water } : {}), ...bank } as BrushSettings;
}

function grow(animate: boolean) {
  if (mesh) { disposeBotanical(mesh); mesh.geometry.dispose(); holder.remove(mesh); mesh = null; }
  $('name').textContent = current.name;
  if (!showSample) return;
  mesh = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ visible: false }));
  holder.add(mesh);
  attachBotanical(mesh, line(), plantSettings(seed), `plant_sandbox_${current.id}_${seed}_${count++}`, animate);
  syncBotanicalLight(STUDIO);
}

function clearAll() {
  for (const m of drawn) { disposeBotanical(m); m.geometry.dispose(); holder.remove(m); }
  drawn.length = 0;
  clearCompare();
  showSample = false;
  grow(false);
}

// Owner 2026-11-28 ('show me all side by side, not picture, in sandbox'): Compare grows many brushes at once in rows,
// each with its name floating above it, to turn round and look at live. ?compare=flowers | garden opens with it.
//   flowers: each of the app's 16 flowers (left) next to the other AI's remade version (right)
//   garden:  the 9 new garden flowers in a row, with the app's 6 garden flowers in a row behind them
const COMPARE_FLOWERS: [string, string][] = [
  ['botanical_wildflower', 'hidden_pack_wildflower'], ['botanical_daisy', 'hidden_pack_daisy'], ['botanical_bellflower', 'hidden_pack_bellflower'],
  ['botanical_cluster', 'hidden_pack_cluster'], ['botanical_tulip', 'hidden_pack_tulip'], ['botanical_poppy', 'hidden_pack_poppy'],
  ['botanical_field', 'hidden_pack_field'], ['botanical_garden', 'hidden_pack_garden'], ['botanical_orchid', 'hidden_pack_orchid'],
  ['botanical_orchid_spray', 'hidden_pack_orchid_spray'], ['botanical_orchid_sprig', 'hidden_pack_orchid_sprig'], ['botanical_orchid_stem', 'hidden_pack_orchid_stem'],
  ['botanical_vine', 'hidden_pack_vine'], ['flora_vine', 'hidden_pack_flora_vine'], ['flora_garden', 'hidden_pack_flora_garden'], ['flora_blossoms', 'hidden_pack_flora_blossoms'],
];
const GARDEN_NEW = ['sunflower', 'rose', 'lily', 'iris', 'foxglove', 'peony', 'bluebell', 'cottage'].map((k) => `hidden_garden_${k}`);
const GARDEN_NOW = ['botanical_wildflower', 'botanical_daisy', 'botanical_bellflower', 'botanical_cluster', 'botanical_tulip', 'botanical_poppy'];
const MEADOW_FLOWERS = [['Meadow', ['meadow_daisy', 'meadow_poppy']], ['Toon Meadow', ['toon_poppy', 'toon_daisy', 'toon_wildflower']], ['Summer Meadow', ['summer_daisy', 'summer_buttercup', 'summer_poppy', 'summer_umbel']]] as const;
// Owner 2026-11-30 ('only show if better or nice'): the ones worth a look; the rest stay under their own ?compare= links.
const BEST = ['from_toon_poppy', 'from_meadow_poppy', 'from_toon_wildflower', 'from_summer_daisy', 'from_summer_golden', 'from_summer_apricot', 'from_summer_rose', 'from_summer_cornflower', 'from_summer_field_poppy', 'from_summer_coral_poppy', 'from_summer_crimson_poppy', 'from_summer_lace'];
// Every flower and plant, back to front (tall ones at the back). Not plants, so left out: butterflies, birds, rain, water.
const NOT_PLANTS = ['botanical_flock', 'botanical_flock_birds', 'botanical_rain', 'botanical_toon_water', 'hidden_rain_only', 'hidden_puddles_only'];
const OLDER = ['field', 'fern_fronds', 'clover_field'].map((k) => `hidden_${k}`);
// Owner 2026-12-01 ('if we have individually already, dont add to viewer in group'): patches that only repeat flowers All
// shows one by one. They stay in the One list.
const REPEATS = ['botanical_meadow_field', 'botanical_toon_wildflower_field', 'botanical_summer_meadow_field', 'hidden_field', 'hidden_pack_field', 'hidden_pack_garden', 'hidden_garden_cottage',
  // replaced by the rebuilt ones
  'botanical_meadow_grass', 'botanical_toon_grass', 'botanical_grass_ground', 'botanical_golden_wheat', 'hidden_clover_field', 'hidden_fern_fronds',
  'botanical_vine', 'flora_garden', 'flora_vine', 'flora_blossoms', 'hidden_pack_vine', 'hidden_pack_flora_vine', 'hidden_pack_flora_garden', 'hidden_pack_flora_blossoms'];
/** Grown from a single tap in the views: one flower, so the triangles shown are for that one flower. */
const isSingle = (id: string) => /^hidden_(from_summer_|garden_)|^hidden_pack_(wildflower|daisy|tulip)$|^botanical_(wildflower|bellflower|cluster|poppy)$|^flora_blossoms$/.test(id);
const ALL_GROUPS: [string, string[]][] = (() => {
  const ids = ENTRIES.map((e) => e.id).filter((id) => !NOT_PLANTS.includes(id));
  const best = BEST.map((k) => `hidden_${k}`);
  const meadows = BOTANICAL_BRUSHES.filter((b) => b.menuGroup === 'meadows').map((b) => b.id);
  const groups: [string, string[]][] = [
    ['Other tests', ids.filter((id) => /^hidden_(reed_bed|dandelion_patch)$/.test(id))],
    ['Rebuilt', ids.filter((id) => /^hidden_(light|vine)_/.test(id))],
    ['Off the lists', OLDER],
    ['Meadows and grass', ids.filter((id) => meadows.includes(id))],
    ['Other meadow flowers', ids.filter((id) => id.startsWith('hidden_from_') && !best.includes(id))],
    ['Remade', ids.filter((id) => id.startsWith('hidden_pack_'))],
    ['Older garden', ids.filter((id) => id.startsWith('hidden_garden_'))],
    ['In the app', ids.filter((id) => !id.startsWith('hidden_') && !meadows.includes(id))],
    ['Best', best],
  ];
  const listed = new Set(groups.flatMap((g) => g[1]));
  const rest = ids.filter((id) => !listed.has(id)); // anything added later still shows
  return rest.length ? [['More', rest], ...groups] : groups;
})();
let allRun = 0; // a newer view stops an unfinished All from growing on
let compareMode = (params.get('compare') ?? '') as '' | 'flowers' | 'garden' | 'meadow' | 'best' | 'all';
const compared: THREE.Object3D[] = [];
// Owner 2026-11-30 ('makes it difficult to view'): names lie on the ground in front of each flower and turn with the
// view; floating boards covered the flowers behind them.
const tags: { mesh: THREE.Mesh; x: number; z: number }[] = [];
/** Triangles of everything drawn for one stroke (copies counted). */
function trianglesOf(root: THREE.Object3D): number {
  let n = 0;
  root.traverseVisible((o) => {
    const m = o as THREE.InstancedMesh; if (!m.isMesh || (m.material as THREE.Material).visible === false) return;
    const g = m.geometry as THREE.InstancedBufferGeometry;
    const one = (g.index ? g.index.count : g.attributes.position?.count ?? 0) / 3;
    n += one * (m.isInstancedMesh ? m.count : g.isInstancedBufferGeometry && Number.isFinite(g.instanceCount) ? g.instanceCount : 1);
  });
  return Math.round(n);
}
const trisText = (n: number) => `${n.toLocaleString('en-US')} tris`;
function nameTag(text: string, sub: string, x: number, z: number) {
  const c = document.createElement('canvas'); c.width = 512; c.height = 144;
  const g = c.getContext('2d')!;
  g.fillStyle = '#222'; g.textAlign = 'center'; g.font = '600 52px system-ui, sans-serif'; g.fillText(text, 256, 60, 500);
  g.fillStyle = '#4c4e51'; g.font = '500 40px system-ui, sans-serif'; g.fillText(sub, 256, 116, 500);
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
  const m = new THREE.Mesh(new THREE.PlaneGeometry(1.15, 0.38), new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false }));
  m.rotation.order = 'YXZ'; m.rotation.x = -Math.PI / 2;
  tags.push({ mesh: m, x, z });
  return m;
}
function turnTags() {
  const a = controls.getAzimuthalAngle();
  for (const t of tags) {
    t.mesh.rotation.y = a;
    t.mesh.position.set(t.x + Math.sin(a) * 0.72, 0.012, t.z + Math.cos(a) * 0.72);
  }
}
// All: names are screen text, always the same size and sharp, kept inside their own column so they never overlap
// (owner 2026-11-30 'name labels better than in my viewer'). No room (zoomed far out, turned sideways) = not shown.
const SLOT = 1.4;
const labels: { el: HTMLElement; at: THREE.Vector3 }[] = [];
const proj = new THREE.Vector3();
function addLabel(text: string, sub: string, x: number, y: number) {
  const el = document.createElement('div'); el.className = 'tag';
  const b = document.createElement('b'); b.textContent = text;
  const i = document.createElement('span'); i.textContent = sub;
  el.append(b, i); $('labels').append(el); labels.push({ el, at: new THREE.Vector3(x, y, 0) });
}
function placeLabels() {
  if (!labels.length) return;
  const w = view.clientWidth, h = view.clientHeight;
  for (const l of labels) {
    proj.copy(l.at).project(camera);
    const x = ((proj.x + 1) / 2) * w, y = ((1 - proj.y) / 2) * h, off = proj.z > 1 || x < -120 || x > w + 120 || y < -60 || y > h + 60;
    proj.copy(l.at).setX(l.at.x + SLOT).project(camera);
    const room = Math.abs(((proj.x + 1) / 2) * w - x);
    const show = !off && room >= 72;
    l.el.style.display = show ? '' : 'none';
    if (!show) continue;
    l.el.style.width = `${Math.round(Math.min(150, room - 6))}px`;
    l.el.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px) translate(-50%, 0)`;
  }
}
function clearCompare() {
  $('labels').replaceChildren(); labels.length = 0;
  allRun++;
  for (const o of compared) {
    const m = o as THREE.Mesh;
    if (tags.some((t) => t.mesh === m)) { const mat = m.material as THREE.MeshBasicMaterial; mat.map?.dispose(); mat.dispose(); } else disposeBotanical(m);
    m.geometry.dispose();
    holder.remove(o);
  }
  compared.length = 0;
  tags.length = 0;
}
/** Where everything stands in All: upright rows one above the other, like shelves facing you (owner 2026-11-30 'place the
 *  full set vertical'), one plant after another with no section titles ('remove the left grouping ... for simple view').
 *  As many to a row as makes the block the shape of the screen. */
function layOutAll() {
  const slot = SLOT, rowGap = 2.25, ids = ALL_GROUPS.flatMap((g) => g[1]).filter((id) => !REPEATS.includes(id));
  const cols = Math.max(3, Math.round(Math.sqrt((ids.length * camera.aspect * rowGap) / slot))), rows = Math.ceil(ids.length / cols);
  const jobs = ids.map((id, i) => [id, (i % cols - (cols - 1) / 2) * slot, (rows - 1 - Math.floor(i / cols)) * rowGap] as [string, number, number]);
  const half = (cols * slot) / 2;
  return { jobs, x0: -half, x1: half, y0: -0.95, y1: (rows - 1) * rowGap + 1.5 };
}
function growAt(id: string, x: number, z: number, sub: string, s: number, y = 0) {
  const e = ENTRIES.find((en) => en.id === id); if (!e) return;
  const up = new THREE.Vector3(0, 1, 0);
  const pts = Array.from({ length: isSingle(id) ? 1 : 12 }, (_, k) => ({ position: isSingle(id) ? new THREE.Vector3(x, y, z) : new THREE.Vector3(x + (k / 11 - 0.5) * (compareMode === 'all' ? 0.7 : 0.9), y, z + Math.sin((k / 11) * Math.PI * 2) * 0.05), normal: up.clone() }) as unknown as StrokePoint);
  const m = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ visible: false }));
  holder.add(m); compared.push(m);
  attachBotanical(m, pts, { ...e.settings, botanicalSeed: s, botanicalDensity: 1, botanicalLook: look || 'toon' } as BrushSettings, `plant_compare_${id}_${count++}`, false);
  if (compareMode === 'all') { addLabel(e.name.replace(/^(New|Garden) /, ''), trisText(trianglesOf(m)) + (isSingle(id) ? ' each' : ''), x, y - 0.22); return; }
  const tag = nameTag(e.name.replace(/^(New|Garden) /, '') + (sub === 'remade' ? ' (remade)' : ''), trisText(trianglesOf(m)), x, z); holder.add(tag); compared.push(tag);
}
function showCompare() {
  clearCompare();
  if (!compareMode) { showSample = true; grow(false); return; }
  showSample = false; grow(false);
  if (compareMode === 'flowers') {
    // two columns, 4 pairs a row, 4 rows
    COMPARE_FLOWERS.forEach(([now, remade], i) => {
      const col = i % 4, row = Math.floor(i / 4);
      const x = (col - 1.5) * 2.4, z = (row - 1.5) * 1.6;
      growAt(now, x - 0.55, z, 'in the app now', seed);
      growAt(remade, x + 0.55, z, 'remade', seed);
    });
    $('name').textContent = 'Compare: app now (left of each pair) and remade (right)';
  } else if (compareMode === 'best') {
    // three to a row on a phone, five on a wide screen
    const cols = camera.aspect < 1 ? 3 : 5, rows = Math.ceil(BEST.length / cols);
    BEST.forEach((k, i) => {
      const row = Math.floor(i / cols), inRow = Math.min(cols, BEST.length - row * cols);
      growAt(`hidden_${k}`, (i % cols - (inRow - 1) / 2) * 1.6, (row - (rows - 1) / 2) * 2.1, '', seed);
    });
    $('name').textContent = '';
  } else if (compareMode === 'all') {
    const { jobs } = layOutAll();
    // a few at a time, the front ones first, so the page never freezes
    const run = ++allRun; jobs.reverse();
    const more = () => {
      if (run !== allRun) return;
      const t0 = performance.now();
      while (jobs.length && performance.now() - t0 < 30) { const [id, x, y] = jobs.shift()!; growAt(id, x, 0, '', seed, y); }
      syncBotanicalLight(STUDIO);
      $('name').textContent = jobs.length ? `${jobs.length} plants to go` : '';
      if (jobs.length) window.setTimeout(more, 16);
    };
    more();
  } else if (compareMode === 'meadow') {
    // one row for each meadow the flowers come from
    MEADOW_FLOWERS.forEach(([from, kinds], row) => kinds.forEach((k, i) => growAt(`hidden_from_${k}`, (i - (kinds.length - 1) / 2) * 1.2, (row - 1) * 1.5, `from ${from}`, seed)));
    $('name').textContent = 'Compare: the flowers of the three meadows, each on its own';
  } else {
    GARDEN_NEW.forEach((id, i) => growAt(id, (i - 4) * 1.15, 0.8, 'new garden flower', seed));
    GARDEN_NOW.forEach((id, i) => growAt(id, (i - 2.5) * 1.15, -0.9, 'in the app now', seed));
    $('name').textContent = 'Compare: new garden flowers (front) and the app\'s flowers (back)';
  }
  syncBotanicalLight(STUDIO);
  // look at the whole set from the front and above
  // closer on a wide screen; on a narrow phone screen far enough back that the rows fit across
  const far = (compareMode === 'flowers' ? 7.5 : compareMode === 'meadow' ? 4.2 : 6) * Math.max(1, 1.5 / camera.aspect);
  controls.target.set(0, 0.25, 0);
  camera.position.set(0, far * 0.6, far);
  if (compareMode === 'best') {
    const wide = (camera.aspect < 1 ? 3 : 5) * 1.6 + 0.4;
    const d = Math.max(wide / 2 / (Math.tan(Math.PI / 8) * camera.aspect), 5.5) + 1.8;
    camera.position.set(0, d * 0.66, d * 0.75);
  }
  camera.fov = compareMode === 'all' ? 24 : 45; // a longer lens keeps the back rows as big as the front ones
  camera.updateProjectionMatrix();
  if (compareMode === 'all') {
    // closest place from which every corner of the set is in the free part of the view
    const { x0, x1, y0, y1 } = layOutAll();
    const corners = [x0, x1].flatMap((x) => [y0, y1].map((y) => new THREE.Vector3(x, y, 0)));
    const top = 1 - (2 * 64) / view.clientHeight * (camera.aspect < 1 ? 1.8 : 1);
    controls.target.set((x0 + x1) / 2, (y0 + y1) / 2 + (y1 - y0) * 0.03, 0);
    // from the front and a little above, so the flower faces show
    const place = (d: number) => { camera.position.set(controls.target.x, controls.target.y + d * 0.2, controls.target.z + d * 0.98); camera.lookAt(controls.target); camera.updateMatrixWorld(); };
    const fits = (d: number) => { place(d); return corners.every((c) => { const v = c.clone().project(camera); return Math.abs(v.x) < 0.99 && v.y < top && v.y > -0.99; }); };
    let near = 2, farD = 250;
    for (let k = 0; k < 30; k++) { const mid = (near + farD) / 2; if (fits(mid)) farD = mid; else near = mid; }
    place(farD);
  }
  controls.update();
}

// Drawing: the finger or mouse is followed on the ground (height 0); a thin line shows the stroke until it is let go.
const ray = new THREE.Raycaster();
const ground = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
const previewGeo = new THREE.BufferGeometry();
const preview = new THREE.Line(previewGeo, new THREE.LineBasicMaterial({ color: 0x3a6b2a }));
preview.frustumCulled = false; preview.visible = false;
scene.add(preview);
let stroke: THREE.Vector3[] | null = null;
let strokePointer = -1;
function groundPoint(e: PointerEvent): THREE.Vector3 | null {
  const r = renderer.domElement.getBoundingClientRect();
  ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), camera);
  const p = ray.ray.intersectPlane(ground, new THREE.Vector3());
  return p && p.distanceTo(camera.position) < 60 ? p : null;
}
function showPreview() {
  previewGeo.setFromPoints((stroke ?? []).map((p) => new THREE.Vector3(p.x, 0.004, p.z)));
  preview.visible = !!stroke && stroke.length > 1;
}
function endStroke() {
  const pts = stroke; stroke = null; strokePointer = -1; showPreview();
  if (!pts || !pts.length) return;
  const up = new THREE.Vector3(0, 1, 0);
  const m = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ visible: false }));
  holder.add(m); drawn.push(m);
  const s = seed + drawn.length; // each stroke gets its own look
  attachBotanical(m, pts.map((position) => ({ position, normal: up.clone() }) as unknown as StrokePoint), plantSettings(s), `plant_sandbox_draw_${current.id}_${s}_${count++}`, true);
  syncBotanicalLight(STUDIO);
}
renderer.domElement.addEventListener('pointerdown', (e) => {
  // A second finger while drawing = turning or zooming the view: drop the stroke that was started.
  if (stroke) { if (e.pointerId !== strokePointer) { stroke = null; strokePointer = -1; showPreview(); } return; }
  if (!drawMode || (e.pointerType === 'mouse' && e.button !== 0)) return;
  const p = groundPoint(e); if (!p) return;
  stroke = [p]; strokePointer = e.pointerId;
  renderer.domElement.setPointerCapture(e.pointerId);
});
renderer.domElement.addEventListener('pointermove', (e) => {
  if (!stroke || e.pointerId !== strokePointer) return;
  const p = groundPoint(e); if (!p) return;
  if (p.distanceTo(stroke[stroke.length - 1]) < 0.03) return;
  stroke.push(p); showPreview();
});
for (const type of ['pointerup', 'pointercancel'] as const) renderer.domElement.addEventListener(type, (e) => { if (e.pointerId === strokePointer) endStroke(); });
function setDraw(on: boolean) {
  drawMode = on;
  // Owner 2026-11-27 ('why is cam locked'): the view still moves while Draw is on. One finger / left mouse draws;
  // two fingers turn and zoom, the right mouse button turns, the wheel zooms.
  controls.mouseButtons = on ? { LEFT: -1 as unknown as THREE.MOUSE, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.ROTATE } : { LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.PAN };
  controls.touches = on ? { ONE: -1 as unknown as THREE.TOUCH, TWO: THREE.TOUCH.DOLLY_ROTATE } : { ONE: THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_PAN };
  $('draw').setAttribute('aria-pressed', String(on));
  renderer.domElement.style.cursor = on ? 'crosshair' : '';
}

/** Where the plant really is on screen: render once on a clear background and find the lit pixels (0..1 of the view). */
function plantPixels(): { x0: number; y0: number; x1: number; y1: number } | null {
  const bg = scene.background; const gridOn = grid.visible;
  scene.background = null; grid.visible = false;
  renderer.setClearColor(0x000000, 0);
  renderer.render(scene, camera);
  const src = renderer.domElement;
  const c = document.createElement('canvas'); c.width = src.width; c.height = src.height;
  const g = c.getContext('2d')!; g.drawImage(src, 0, 0);
  const d = g.getImageData(0, 0, c.width, c.height).data;
  let x0 = c.width, y0 = c.height, x1 = -1, y1 = -1;
  for (let y = 0; y < c.height; y += 2) for (let x = 0; x < c.width; x += 2) if (d[(y * c.width + x) * 4 + 3] > 8) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  scene.background = bg; grid.visible = gridOn;
  return x1 < 0 ? null : { x0: x0 / c.width, x1: x1 / c.width, y0: y0 / c.height, y1: y1 / c.height };
}

/** The part of the screen not covered by the top bar or the settings panel / sheet (0..1 of the view). */
function freeArea() {
  const W = view.clientWidth, H = view.clientHeight;
  const bar = document.getElementById('bar')!.getBoundingClientRect();
  const sheet = document.getElementById('sheet')!;
  let x0 = 0, x1 = W, y0 = bar.bottom + 8, y1 = H;
  if (sheet.dataset.open === 'true' && window.innerWidth < 768) { // on a wide screen the panel is beside the view
    const r = sheet.getBoundingClientRect();
    if (r.width < W * 0.9) x1 = r.left - 8; else y1 = r.top - 8;
  }
  return { x0: x0 / W, x1: x1 / W, y0: y0 / H, y1: y1 / H };
}

/** Frame: keep the current view angle; first pull back so the whole plant is in view, then centre it in the free part of
 *  the screen and zoom so it fills most of it. */
function frame() {
  const back = camera.position.clone().sub(controls.target).multiplyScalar(2.5);
  camera.position.copy(controls.target).add(back);
  camera.updateMatrixWorld();
  const area = freeArea();
  for (let pass = 0; pass < 4; pass++) {
    const px = plantPixels(); if (!px) return;
    const dist = camera.position.distanceTo(controls.target);
    const visH = 2 * dist * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)), visW = visH * camera.aspect;
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(camera.quaternion), up = new THREE.Vector3(0, 1, 0).applyQuaternion(camera.quaternion);
    const want = { x: (area.x0 + area.x1) / 2, y: (area.y0 + area.y1) / 2 };
    const fill = Math.max((px.x1 - px.x0) / ((area.x1 - area.x0) * 0.86), (px.y1 - px.y0) / ((area.y1 - area.y0) * 0.8));
    // The free area's offset is measured after the zoom (before, a small plant could be pushed off the screen).
    const shift = new THREE.Vector3().addScaledVector(right, ((px.x0 + px.x1) / 2 - 0.5 - (want.x - 0.5) * fill) * visW).addScaledVector(up, -((px.y0 + px.y1) / 2 - 0.5 - (want.y - 0.5) * fill) * visH);
    controls.target.add(shift); camera.position.add(shift);
    const dir = camera.position.clone().sub(controls.target).normalize();
    camera.position.copy(controls.target).addScaledVector(dir, dist * fill);
    camera.updateMatrixWorld();
  }
  controls.update();
}

function toast(text: string) {
  const t = $('toast'); t.textContent = text; t.style.display = 'block';
  window.setTimeout(() => { t.style.display = 'none'; }, 2200);
}

/** Save PNG: the current view, no background or grid, at the chosen size, optionally cropped to the plant. */
function savePng() {
  const scale = pictureScale;
  const crop = ($('crop') as HTMLInputElement).checked;
  const w = renderer.domElement.clientWidth, h = renderer.domElement.clientHeight;
  const ratio = renderer.getPixelRatio();
  const bg = scene.background; const gridOn = grid.visible;
  scene.background = null; grid.visible = false;
  renderer.setClearColor(0x000000, 0);
  renderer.setPixelRatio(scale);
  renderer.setSize(w, h, false);
  renderer.render(scene, camera);
  let out: HTMLCanvasElement = renderer.domElement;
  if (crop) {
    const src = renderer.domElement;
    const c = document.createElement('canvas'); c.width = src.width; c.height = src.height;
    const g = c.getContext('2d')!; g.drawImage(src, 0, 0);
    const d = g.getImageData(0, 0, c.width, c.height).data;
    let x0 = c.width, y0 = c.height, x1 = -1, y1 = -1;
    for (let y = 0; y < c.height; y++) for (let x = 0; x < c.width; x++) if (d[(y * c.width + x) * 4 + 3] > 2) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    if (x1 >= 0) {
      const pad = Math.round(8 * scale);
      x0 = Math.max(0, x0 - pad); y0 = Math.max(0, y0 - pad); x1 = Math.min(c.width - 1, x1 + pad); y1 = Math.min(c.height - 1, y1 + pad);
      const cut = document.createElement('canvas'); cut.width = x1 - x0 + 1; cut.height = y1 - y0 + 1;
      cut.getContext('2d')!.drawImage(c, x0, y0, cut.width, cut.height, 0, 0, cut.width, cut.height);
      out = cut;
    }
  }
  const url = out.toDataURL('image/png');
  const a = document.createElement('a');
  a.href = url; a.download = `${current.id.replace(/^botanical_/, '')}.png`;
  document.body.appendChild(a); a.click(); a.remove();
  (window as unknown as { __lastPng?: { width: number; height: number; url: string } }).__lastPng = { width: out.width, height: out.height, url };
  scene.background = bg; grid.visible = gridOn;
  renderer.setPixelRatio(ratio);
  renderer.setSize(w, h, false);
  toast(`Saved ${out.width} x ${out.height} PNG`);
}

// Controls.
let pictureScale = 2;
/** A row of buttons, one of them picked. */
function pills(id: string, value: string, pick: (v: string) => void) {
  const buttons = [...$(id).querySelectorAll<HTMLButtonElement>('button[data-value]')];
  const show = (v: string) => buttons.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.value === v)));
  buttons.forEach((b) => { b.onclick = () => { show(b.dataset.value!); pick(b.dataset.value!); }; });
  show(value);
}
const item = (e: (typeof ENTRIES)[number]) => `<button type="button" data-value="${e.id}">${e.name}</button>`;
const byId = (id: string) => ENTRIES.find((e) => e.id === id)!;
$('plant').innerHTML = [...ALL_GROUPS].reverse().map(([title, ids]) => `<h3>${title}</h3>${ids.map((id) => item(byId(id))).join('')}`).join('')
  + `<h3>Not plants</h3>${NOT_PLANTS.map((id) => item(byId(id))).join('')}`;
pills('plant', current.id, (v) => { current = ENTRIES.find((e) => e.id === v) ?? current; showSample = true; grow(false); window.setTimeout(frame, 300); });
$('again').onclick = () => { showSample = true; grow(true); };
$('draw').onclick = () => { setDraw(!drawMode); toast(drawMode ? 'One finger draws. Two fingers turn and zoom.' : 'Drag to turn the view.'); };
$('clear').onclick = clearAll;
setDraw(drawMode);
// Only the rows that do something in this view.
const fitRows = () => { const one = !compareMode; for (const id of ['plantGroup', 'shapeGroup', 'again']) $(id).hidden = !one; $('gridRow').hidden = compareMode === 'all'; grid.visible = compareMode !== 'all' && ($('grid') as HTMLInputElement).checked; };
pills('compare', compareMode === 'all' ? 'all' : compareMode ? 'best' : '', (v) => { compareMode = v as typeof compareMode; fitRows(); showCompare(); if (!v) window.setTimeout(frame, 300); });
fitRows();
$('seed').onclick = () => { seed += 1; if (compareMode) showCompare(); else grow(false); };
pills('look', look, (v) => { look = v as typeof look; if (compareMode) showCompare(); else grow(false); });
pills('shape', shape, (v) => { shape = v as typeof shape; grow(false); window.setTimeout(frame, 300); });
pills('scale', String(pictureScale), (v) => { pictureScale = Number(v); });
const windInput = $('wind') as HTMLInputElement;
windInput.value = String(getBotanicalWind().strength);
const showWind = () => { $('windValue').textContent = Number(windInput.value).toFixed(2); };
showWind();
windInput.oninput = () => { setBotanicalWind({ ...getBotanicalWind(), strength: Number(windInput.value) }); showWind(); };
($('grid') as HTMLInputElement).onchange = (e) => { grid.visible = (e.target as HTMLInputElement).checked; };
$('frame').onclick = frame;
$('save').onclick = savePng;
const sheet = $('sheet');
const setSheet = (open: boolean) => { sheet.dataset.open = String(open); $('settings').setAttribute('aria-expanded', String(open)); document.body.dataset.panel = String(open); resize(); };
$('settings').onclick = () => setSheet(sheet.dataset.open !== 'true');
$('close').onclick = () => setSheet(false);
// Wide screens: settings open at the side from the start (nothing is covered); phones: closed until asked for.
if (window.innerWidth >= 768) setSheet(true);

function resize() {
  const w = view.clientWidth, h = view.clientHeight;
  renderer.setSize(w, h);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', resize);
resize();
camera.position.set(0.35, 0.75, 3.2);
controls.target.set(0, 0.4, 0);
// Flat water reads best from above: start higher for the water brush.
if (current.id === 'botanical_toon_water') { camera.position.set(0.3, 2.6, 2.2); controls.target.set(0, 0, 0); }
controls.update();
if (compareMode) showCompare(); else grow(false);
// Frame once the plant has really been drawn (a frame or two after it grows).
if (!compareMode) { window.setTimeout(frame, 400); window.setTimeout(frame, 1200); }
(window as unknown as { __plantSandbox?: object }).__plantSandbox = { frame, savePng, grow, plantPixels, freeArea, clearAll, drawnCount: () => drawn.length, cameraPos: () => camera.position.toArray(), entries: ENTRIES.map((e) => e.id) };

// Plants only (not the grid or the name labels).
let trisTick = 0;
function plantTriangles(): number {
  let n = mesh ? trianglesOf(mesh) : 0;
  for (const d of drawn) n += trianglesOf(d);
  for (const o of compared) if (!tags.some((t) => t.mesh === o)) n += trianglesOf(o);
  return n;
}
const clock = new THREE.Clock();
renderer.setAnimationLoop(() => {
  const dt = Math.min(clock.getDelta(), 0.1);
  updateBotanical(dt);
  controls.update();
  turnTags();
  placeLabels();
  renderer.render(scene, camera);
  if (++trisTick % 15 === 0) $('tris').textContent = `${trisText(plantTriangles())}${compareMode || drawn.length ? ' in all' : ''}`;
});
