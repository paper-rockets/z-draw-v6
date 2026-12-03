// Owner 2026-11-30 ('TO MAKE IT CLEAN, WHY DONT YOU COPY THE NEW IMPROVED INSTANCED SETS TO NEW SANDBOX'): copy of
// plantSandbox.ts that holds only the rebuilt and lightened plants (all instanced, toon look). The plants themselves are the
// same code as in plant-sandbox.html, so a change to a plant shows in both.
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { applyBotanicalBrush } from '../presets/botanicalBrushes';
import { attachBotanical, disposeBotanical, updateBotanical, setBotanicalWind, getBotanicalWind, syncBotanicalLight, shownPlantDistance } from '../core/botanicalStrokes';
import { lightFlowers } from '../../botanical-brush/lightFlowers.js';
import { KINDS, kindOf, type Kind } from './plantLists';
import { flowerHeight } from '../../botanical-brush/LightMeadow.js';
import { fastPlants } from '../core/botanicalFast';
import type { BrushSettings, StrokePoint } from '../types';
import { preparePlantSetMaterials, setPlantSetShader } from './plantSetShaders';
import { day, setClock } from './dayLight';
import { buildSky, buildGround } from './meadowLand';

// ?fast=0 = without the speed-ups, ?lod=0 = without the simpler versions of small plants, to compare.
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
const BACKGROUND = new THREE.Color(getComputedStyle(document.documentElement).getPropertyValue('--view-bg').trim() || 0xcdcfd2); // the app's drawing background (a page may set --view-bg)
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

const BUNCH_GALLERY_SCALE = 0.56;

const SETS = [...KINDS.meadows, ...KINDS.bunches, ...KINDS.single];
const ENTRIES: { id: string; name: string; settings: BrushSettings }[] = SETS.flatMap((s) => s[1]).map(([variety, name]) => {
  const b = { id: `hidden_${variety}`, name, hint: '', variety, category: 'Meadow', defaultSize: 0.045, menuGroup: 'flowers' } as Parameters<typeof applyBotanicalBrush>[0];
  return { id: b.id, name, settings: applyBotanicalBrush(b, { opacity: 1 } as unknown as BrushSettings) };
});
const params = new URLSearchParams(location.search);
let current = ENTRIES.find((e) => e.id === params.get('plant')) ?? ENTRIES[0];
let seed = 7;
const look = 'toon';
const holder = new THREE.Group();
scene.add(holder);
let mesh: THREE.Mesh | null = null;
let count = 0;

/** A gentle S along the ground, like a short stroke drawn on the floor. */
// The stroke can also be a loop or a tap. ?shape=line|loop|tap opens with it.
let shape = (params.get('shape') ?? 'line') as 'line' | 'loop' | 'tap';
const pointAt = (position: THREE.Vector3) => ({ position, normal: new THREE.Vector3(0, 1, 0) }) as unknown as StrokePoint;
function samplePoints(): StrokePoint[] {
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

function plantSettings(s: number, entry = current, gallery = false): BrushSettings {
  const scale = gallery && kindOf(entry.id) === 'bunches' ? BUNCH_GALLERY_SCALE : 1;
  return {
    ...entry.settings, botanicalSeed: s, botanicalDensity: 1, botanicalLook: look,
    ...(scale !== 1 ? { size: (entry.settings.size ?? 0.045) * scale } : {}),
  };
}

function grow(animate: boolean) {
  if (mesh) { disposeBotanical(mesh); mesh.geometry.dispose(); holder.remove(mesh); mesh = null; }
  $('name').textContent = current.name;
  if (!showSample) return;
  mesh = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ visible: false }));
  holder.add(mesh);
  attachBotanical(mesh, samplePoints(), plantSettings(seed), `plant_sandbox_${current.id}_${seed}_${count++}`, animate);
  preparePlantSetMaterials(mesh);
  syncBotanicalLight(STUDIO);
}

function clearAll() {
  for (const m of drawn) { disposeBotanical(m); m.geometry.dispose(); holder.remove(m); }
  drawn.length = 0;
  clearCompare();
  showSample = false;
  grow(false);
}

/** Grown from a single tap in the views: one flower, so the triangles shown are for that one flower. */
const isSingle = (id: string) => kindOf(id) !== 'meadows';
let wasTall: boolean | null = null;
let allRun = 0; // a newer view stops an unfinished All from growing on
const requestedView = params.get('compare');
let brushTest = requestedView === 'brush-test';
let compareMode = brushTest || params.has('plant') ? '' : 'all';
let kind: Kind = params.has('plant') ? kindOf(current.id) : requestedView === 'bunches' || requestedView === 'single' ? requestedView : 'meadows';
if (kindOf(current.id) !== kind) current = ENTRIES.find((e) => kindOf(e.id) === kind)!;
const compared: THREE.Object3D[] = [];
/** Triangles of everything drawn for one stroke (copies counted). */
function trianglesOf(root: THREE.Object3D): number {
  let n = 0;
  root.traverseVisible((o) => {
    const m = o as THREE.InstancedMesh; if (!m.isMesh || (m.material as THREE.Material).visible === false) return;
    const g = m.geometry as THREE.InstancedBufferGeometry;
    const whole = g.index ? g.index.count : g.attributes.position?.count ?? 0;
    const one = Math.min(whole, g.drawRange.count) / 3; // the version being drawn now
    n += one * (m.isInstancedMesh ? m.count : g.isInstancedBufferGeometry && Number.isFinite(g.instanceCount) ? g.instanceCount : 1);
  });
  return Math.round(n);
}
const trisText = (n: number) => `${n.toLocaleString('en-US')} tris`;
// All: names are screen text, always the same size and sharp, kept inside their own column so they never overlap
// (owner 2026-11-30 'name labels better than in my viewer'). No room (zoomed far out, turned sideways) = not shown.
const slotNow = () => (kind === 'meadows' ? 1.4 : camera.aspect < 1 ? (kind === 'single' ? 0.86 : 0.68) : 0.82); // room for one plant in All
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
    proj.copy(l.at).setX(l.at.x + slotNow()).project(camera);
    const room = Math.abs(((proj.x + 1) / 2) * w - x);
    const show = !off && room >= (w < 768 ? 46 : 72);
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
    disposeBotanical(m);
    m.geometry.dispose();
    holder.remove(o);
  }
  compared.length = 0;
}
/** Where everything stands in All: upright rows one above the other, like shelves facing you (owner 2026-11-30 'place the
 *  full set vertical'), one plant after another with no section titles ('remove the left grouping ... for simple view').
 *  As many to a row as makes the block the shape of the screen. */
function layOutAll() {
  const slot = slotNow(), rowGap = kind === 'meadows' ? (camera.aspect < 1 ? 1.55 : 1.15) : camera.aspect < 1 ? 0.78 : 0.7;
  // flowers stand in order of size, the tallest in the top row, all at the same scale
  const tall = (id: string): number => (kind === 'meadows' ? 0 : flowerHeight(id.replace(/^hidden_(bunch|lone)_/, '')) * 0.9 * (kind === 'bunches' ? BUNCH_GALLERY_SCALE * 1.2 : 1));
  const ids = ENTRIES.filter((e) => kindOf(e.id) === kind).map((e) => e.id).sort((a, b) => tall(b) - tall(a));
  // on a phone four meadows to a row, or five flowers: the names still fit
  const cols = camera.aspect < 1 ? (kind === 'meadows' ? 4 : 5) : Math.max(4, Math.round(Math.sqrt((ids.length * camera.aspect * rowGap) / slot))), rows = Math.ceil(ids.length / cols);
  // every row as high as its tallest plant, plus its names
  const names = camera.aspect < 1 ? 0.54 : 0.31, tops: number[] = []; let y = 0;
  const highest = (row: number) => Math.max(...ids.slice(row * cols, row * cols + cols).map(tall));
  for (let row = rows - 1; row >= 0; row--) { tops[row] = y; y += kind === 'meadows' ? rowGap + (ids.slice(row * cols, row * cols + cols).includes('hidden_light_sunflower') ? 0.3 : 0) : highest(row) + names; }
  const jobs = ids.map((id, i) => [id, (i % cols - (cols - 1) / 2) * slot, tops[Math.floor(i / cols)]] as [string, number, number]);
  const half = (cols * slot) / 2;
  return { jobs, x0: -half, x1: half, y0: kind === 'meadows' ? -0.45 : -names, y1: tops[0] + (kind === 'meadows' ? 0.8 : highest(0) + 0.04) };
}
function growAt(id: string, x: number, z: number, s: number, y = 0) {
  const e = ENTRIES.find((en) => en.id === id); if (!e) return;
  const single = isSingle(id);
  const center = new THREE.Vector3(x, y, z);
  const loop = e.settings.botanicalVariety === 'bank_fill';
  let pts: StrokePoint[];
  if (single) pts = [pointAt(center)];
  else if (loop) pts = Array.from({ length: 40 }, (_, k) => {
    const angle = k / 39 * Math.PI * 2 * 0.97;
    return pointAt(new THREE.Vector3(x + Math.cos(angle) * 0.35, y, z + Math.sin(angle) * 0.27));
  });
  else pts = Array.from({ length: 12 }, (_, k) =>
    pointAt(new THREE.Vector3(x + (k / 11 - 0.5) * 0.7, y, z + Math.sin(k / 11 * Math.PI * 2) * 0.05)));
  const m = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ visible: false }));
  holder.add(m); compared.push(m);
  attachBotanical(m, pts, plantSettings(s, e, true), `plant_compare_${id}_${count++}`, false);
  preparePlantSetMaterials(m);
  addLabel(e.name, trisText(trianglesOf(m)) + (view.clientWidth < 768 ? '' : kind === 'bunches' ? ' per bunch' : single ? ' each' : ''), x, y - 0.1);
}
function showCompare() {
  clearCompare();
  fastPlants.lod = !compareMode && params.get('lod') !== '0'; // the gallery always shows the full plants
  camera.fov = compareMode ? 24 : 45; camera.updateProjectionMatrix();
  if (!compareMode) {
    showSample = !brushTest;
    if (brushTest) {
      camera.position.set(0.18, 2.4, 3.0);
      controls.target.set(0, 0.18, 0);
      controls.update();
      setDraw(true);
    }
    grow(false);
    return;
  }
  showSample = false; grow(false);
  {
    const { jobs } = layOutAll();
    // a few at a time, the front ones first, so the page never freezes
    const run = ++allRun; jobs.reverse();
    const more = () => {
      if (run !== allRun) return;
      const t0 = performance.now();
      while (jobs.length && performance.now() - t0 < 30) { const [id, x, y] = jobs.shift()!; growAt(id, x, 0, seed, y); }
      syncBotanicalLight(STUDIO);
      $('name').textContent = jobs.length ? `${jobs.length} plants to go` : '';
      if (jobs.length) window.setTimeout(more, 16);
    };
    more();
  }
  syncBotanicalLight(STUDIO);
  {
    // closest place from which every corner of the set is in the free part of the view
    const { x0, x1, y0, y1 } = layOutAll();
    const corners = [x0, x1].flatMap((x) => [y0, y1].map((y) => new THREE.Vector3(x, y, 0)));
    const top = 1 - (2 * 64) / view.clientHeight;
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
let eraseMode = false;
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
  const m = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ visible: false }));
  holder.add(m);
  const s = seed + drawn.length + 1; // each stroke gets its own look
  attachBotanical(m, pts.map(pointAt), plantSettings(s), `plant_sandbox_draw_${current.id}_${s}_${count++}`, true);
  drawn.push(m);
  preparePlantSetMaterials(m);
  syncBotanicalLight(STUDIO);
}
renderer.domElement.addEventListener('pointerdown', (e) => {
  // A second finger while drawing = turning or zooming the view: drop the stroke that was started.
  if (stroke) { if (e.pointerId !== strokePointer) { stroke = null; strokePointer = -1; showPreview(); } return; }
  if (eraseMode) {
    const r = renderer.domElement.getBoundingClientRect();
    ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), camera);
    const candidates = [...drawn, ...(mesh ? [mesh] : [])];
    let closest: THREE.Mesh | null = null, distance = Infinity;
    for (const candidate of candidates) { const d = shownPlantDistance(candidate, ray); if (d !== null && d < distance) { closest = candidate; distance = d; } }
    if (closest === mesh) { showSample = false; grow(false); }
    else if (closest) { disposeBotanical(closest); closest.geometry.dispose(); holder.remove(closest); drawn.splice(drawn.indexOf(closest), 1); }
    return;
  }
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
  if (on) eraseMode = false;
  $('erase').setAttribute('aria-pressed', String(eraseMode));
  // Owner 2026-11-27 ('why is cam locked'): the view still moves while Draw is on. One finger / left mouse draws;
  // two fingers turn and zoom, the right mouse button turns, the wheel zooms.
  controls.mouseButtons = on ? { LEFT: -1 as unknown as THREE.MOUSE, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.ROTATE } : { LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.PAN };
  controls.touches = on ? { ONE: -1 as unknown as THREE.TOUCH, TWO: THREE.TOUCH.DOLLY_ROTATE } : { ONE: THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_PAN };
  $('draw').setAttribute('aria-pressed', String(on));
  renderer.domElement.style.cursor = on ? 'crosshair' : '';
}

/** Where the plant really is on screen: render once on a clear background and find the lit pixels (0..1 of the view). */
function plantPixels(): { x0: number; y0: number; x1: number; y1: number } | null {
  const bg = scene.background;
  scene.background = null;
  renderer.setClearColor(0x000000, 0);
  renderer.render(scene, camera);
  const src = renderer.domElement;
  const c = document.createElement('canvas'); c.width = src.width; c.height = src.height;
  const g = c.getContext('2d')!; g.drawImage(src, 0, 0);
  const d = g.getImageData(0, 0, c.width, c.height).data;
  let x0 = c.width, y0 = c.height, x1 = -1, y1 = -1;
  for (let y = 0; y < c.height; y += 2) for (let x = 0; x < c.width; x += 2) if (d[(y * c.width + x) * 4 + 3] > 8) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  scene.background = bg;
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
  const bg = scene.background;
  scene.background = null;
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
  scene.background = bg;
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
  return show;
}
const item = (e: (typeof ENTRIES)[number]) => `<button type="button" data-value="${e.id}"><img src="/plant-icons/${e.id.replace(/^hidden_/, '')}.png" alt="" loading="lazy" onerror="this.hidden=true"><span>${e.name}</span></button>`;
const byId = (id: string) => ENTRIES.find((e) => e.id === id)!;
function pickPlant(id: string) { current = ENTRIES.find((e) => e.id === id) ?? current; fitRows(); showSample = !brushTest; grow(false); if (!brushTest) window.setTimeout(frame, 300); }
/** The plants of the picked kind of brush. */
function listPlants() {
  $('plant').innerHTML = KINDS[kind].map(([title, list]) => `<h3>${title}</h3>${list.map(([v]) => item(byId(`hidden_${v}`))).join('')}`).join('');
  pills('plant', current.id, pickPlant);
}
listPlants();
pills('kind', kind, (v) => {
  if (v === kind) return;
  const same = current.id.replace(/^hidden_(bunch_|lone_)?/, ''); // the same flower, if the new kind has it
  kind = v as Kind;
  const start = { meadows: 'hidden_', bunches: 'hidden_bunch_', single: 'hidden_lone_' }[kind];
  const next = ENTRIES.find((e) => e.id === start + same && kindOf(e.id) === kind) ?? ENTRIES.find((e) => kindOf(e.id) === kind)!;
  if (compareMode) { current = next; listPlants(); showCompare(); return; }
  current = next;
  listPlants();
  pickPlant(next.id);
});
$('again').onclick = () => { showSample = true; grow(true); };
$('draw').onclick = () => { setDraw(!drawMode); toast(drawMode ? 'One finger draws. Two fingers turn and zoom.' : 'Drag to turn the view.'); };
$('clear').onclick = clearAll;
$('erase').onclick = () => { const on = !eraseMode; setDraw(false); eraseMode = on; $('erase').setAttribute('aria-pressed', String(on)); controls.mouseButtons.LEFT = on ? -1 as unknown as THREE.MOUSE : THREE.MOUSE.ROTATE; controls.touches.ONE = on ? -1 as unknown as THREE.TOUCH : THREE.TOUCH.ROTATE; renderer.domElement.style.cursor = on ? 'crosshair' : ''; toast(on ? 'Tap a stroke to erase it.' : 'Drag to turn the view.'); };
setDraw(drawMode);
// Only the rows that do something in this view.
const fitRows = () => { const one = !compareMode; for (const id of ['plantGroup', 'shapeGroup', 'terrainGroup', 'again', 'draw', 'erase', 'clear', 'frame', 'save', 'picGroup']) $(id).hidden = !one; $('again').hidden = !one || brushTest; if (!one && (drawMode || eraseMode)) { eraseMode = false; setDraw(false); } };
pills('compare', brushTest ? 'brush-test' : compareMode, (v) => {
  if (brushTest && v === 'brush-test') return;
  if (brushTest) { eraseMode = false; setDraw(false); }
  clearAll();
  brushTest = v === 'brush-test';
  compareMode = brushTest ? '' : v;
  fitRows();
  showCompare();
  if (!v) window.setTimeout(frame, 300);
});
fitRows();
$('seed').onclick = () => { seed += 1; if (compareMode) showCompare(); else grow(false); };
pills('toonShader', 'classic', setPlantSetShader);
let land: THREE.Group | null = null, terrainOn = false;
{ const on = params.get('ground') === 'terrain' && !params.has('icon'); setTerrain(on); pills('terrain', on ? 'terrain' : 'plain', (v) => setTerrain(v === 'terrain')); }
pills('shape', shape, (v) => { shape = v as typeof shape; grow(false); window.setTimeout(frame, 300); });
pills('scale', String(pictureScale), (v) => { pictureScale = Number(v); });
const windInput = $('wind') as HTMLInputElement;
const windAngle = getBotanicalWind().angle;
function applyWind(strength: number) {
  windInput.value = String(strength);
  setBotanicalWind({ strength, angle: windAngle });
  const value = strength === 0 ? 'Off' : strength.toFixed(2);
  $('windValue').textContent = value;
  windInput.setAttribute('aria-valuetext', value);
}
applyWind(0);
windInput.oninput = () => applyWind(Number(windInput.value));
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
  // turned from upright to sideways: lay the rows out again for the new shape
  const tall = w < h; if (wasTall !== null && tall !== wasTall && compareMode) showCompare(); wasTall = tall;
}
window.addEventListener('resize', resize);
resize();
camera.position.set(0.35, 0.75, 3.2);
controls.target.set(0, 0.4, 0);
controls.update();
if (compareMode || brushTest) showCompare(); else grow(false);
// Frame once the plant has really been drawn (a frame or two after it grows).
if (!compareMode && !brushTest) { window.setTimeout(frame, 400); window.setTimeout(frame, 1200); }
(window as unknown as { __plantSandbox?: object }).__plantSandbox = { frame, savePng, grow, plantPixels, freeArea, clearAll, drawnCount: () => drawn.length, cameraPos: () => camera.position.toArray(), entries: ENTRIES.map((e) => e.id) };

// Plants only (not the name labels).
let trisTick = 0;
function plantTriangles(): number {
  let n = mesh ? trianglesOf(mesh) : 0;
  for (const d of drawn) n += trianglesOf(d);
  for (const o of compared) n += trianglesOf(o);
  return n;
}
// Ground > Plain / Terrain (owner 2026-12-01 'Yes, add the switch'): the land and noon sky of the Living Meadow page, in One and
// Brush test. Built the first time it is switched on. The plants keep this page's studio light. ?ground=terrain opens with it.
function setTerrain(on: boolean) {
  terrainOn = on;
  if (on && !land) { setClock(12.5); day.dayShadowOn.value = 0; land = new THREE.Group(); land.add(buildSky(), buildGround()); scene.add(land); }
}
const clock = new THREE.Clock();
renderer.setAnimationLoop(() => {
  const dt = Math.min(clock.getDelta(), 0.1);
  updateBotanical(dt);
  controls.update();
  placeLabels();
  if (land) land.visible = terrainOn && !compareMode; // on the terrain a meadow's own soil patch is not shown (the land is the ground)
  if (trisTick % 15 === 0) { const soil = !(terrainOn && !compareMode); scene.traverse((o) => { if (o.name === 'meadow_ground') o.visible = soil; }); }
  renderer.render(scene, camera);
  if (++trisTick % 15 === 0) $('tris').textContent = `${trisText(plantTriangles())}${compareMode || drawn.length ? ' in all' : ''}`;
});

// ?icon=1 (for scripts/make-plant-icons.mjs): no bar, labels or settings; __iconShot(id) shows one plant, framed tightly.
if (params.get('icon') === '1') {
  document.body.dataset.icon = '1';
  // azimuth / elevation in degrees (optional): the camera looks at the plant from that side, e.g. 40 / 28 for a three-quarter view.
  (window as unknown as { __iconShot: (variety: string, azimuth?: number, elevation?: number) => Promise<boolean> }).__iconShot = async (variety, azimuth, elevation) => {
    const entry = ENTRIES.find((e) => e.id === `hidden_${variety}`);
    if (!entry) return false;
    current = entry; kind = kindOf(entry.id);
    // Owner 2026-12-02 (meadow pictures 'should be like a top-down view, much closer'): a meadow is drawn as a round patch,
    // so seen from above it fills the square instead of a thin strip.
    shape = kind === 'meadows' ? 'loop' : 'tap';
    showSample = true; grow(false);
    await new Promise((r) => window.setTimeout(r, 700));
    if (azimuth !== undefined && elevation !== undefined) {
      const a = THREE.MathUtils.degToRad(azimuth), e = THREE.MathUtils.degToRad(elevation), d = camera.position.distanceTo(controls.target);
      camera.position.copy(controls.target).add(new THREE.Vector3(Math.sin(a) * Math.cos(e), Math.sin(e), Math.cos(a) * Math.cos(e)).multiplyScalar(d));
      camera.lookAt(controls.target); camera.updateMatrixWorld(); controls.update();
    }
    frame(); await new Promise((r) => window.setTimeout(r, 300));
    frame(); await new Promise((r) => window.setTimeout(r, 400));
    return plantPixels() !== null;
  };
}
