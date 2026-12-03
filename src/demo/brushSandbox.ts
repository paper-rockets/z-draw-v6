// 3D brush sandbox: grows every 3D brush (flowers, plants, stones, water, insects) live, with the real brush code,
// so each can be looked at moving. "All" shows the whole set in a grid; the list shows one large.
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { BOTANICAL_BRUSHES, applyBotanicalBrush } from '../presets/botanicalBrushes';
import { INSECT_BRUSHES, applyInsectBrush } from '../presets/insectBrushes';
import { attachBotanical, disposeBotanical, updateBotanical, setBotanicalWind } from '../core/botanicalStrokes';
import { attachInsect, disposeInsect, updateInsects } from '../core/insectStrokes';
import type { BrushSettings, StrokePoint } from '../types';

const view = document.getElementById('view')!;
const bar = document.getElementById('bar')!;

const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
view.appendChild(renderer.domElement);
const scene = new THREE.Scene();
scene.background = new THREE.Color(0xb9b9b6);
const camera = new THREE.PerspectiveCamera(45, 1, 0.05, 300);
const controls = new OrbitControls(camera, renderer.domElement);
scene.add(new THREE.HemisphereLight(0xffffff, 0x777777, 1.3));
const sun = new THREE.DirectionalLight(0xffffff, 1.6);
sun.position.set(3, 6, 4);
scene.add(sun);
scene.add(new THREE.GridHelper(60, 120, 0x8d8d88, 0xa3a3a0));

interface Entry { id: string; name: string; settings: BrushSettings; insect: boolean }
const base = { opacity: 1, size: 0.05 } as unknown as BrushSettings;
const ENTRIES: Entry[] = [
  ...BOTANICAL_BRUSHES.map((b) => ({ id: b.id, name: b.name.replace(/^[^A-Za-z]+/, ''), settings: applyBotanicalBrush(b, base), insect: false })),
  ...INSECT_BRUSHES.map((b) => ({ id: b.id, name: b.name, settings: applyInsectBrush(b, base), insect: true })),
];

let wind = { strength: 0.6, angle: 40 };
setBotanicalWind(wind);

const holder = new THREE.Group();
scene.add(holder);
const live: { mesh: THREE.Mesh; entry: Entry }[] = [];

function label(text: string, at: THREE.Vector3, scale: number): THREE.Sprite {
  const c = document.createElement('canvas');
  c.width = 512; c.height = 96;
  const g = c.getContext('2d')!;
  g.font = '600 52px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = '#222';
  g.fillText(text, 256, 48);
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthTest: false }));
  sprite.scale.set(scale, scale * 96 / 512, 1);
  sprite.position.copy(at);
  sprite.renderOrder = 10;
  return sprite;
}

function line(entry: Entry, origin: THREE.Vector3, length: number): StrokePoint[] {
  const n = 28;
  return Array.from({ length: n }, (_, k) => {
    const t = k / (n - 1);
    const x = origin.x - length / 2 + t * length;
    const position = entry.insect
      ? { x, y: origin.y + 0.5 + Math.sin(t * Math.PI * 2) * 0.25, z: origin.z + Math.sin(t * Math.PI) * 0.5 }
      : { x, y: origin.y, z: origin.z + Math.sin(t * Math.PI * 2) * 0.18 };
    return { position, normal: { x: 0, y: 1, z: 0 } } as unknown as StrokePoint;
  });
}

function clear() {
  for (const l of live) {
    disposeBotanical(l.mesh);
    disposeInsect(l.mesh);
    l.mesh.geometry.dispose();
  }
  live.length = 0;
  holder.clear();
}

function grow(entry: Entry, origin: THREE.Vector3, length: number, seed: number) {
  const mesh = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ visible: false }));
  holder.add(mesh);
  const settings = { ...entry.settings, botanicalSeed: seed, insectSeed: seed } as BrushSettings;
  const pts = line(entry, origin, length);
  if (entry.insect) attachInsect(mesh, pts, settings);
  else attachBotanical(mesh, pts, settings, 'sb_' + entry.id + '_' + seed + '_' + live.length, true);
  live.push({ mesh, entry });
}

let mode = 'all';
let round = 1;
function show(which: string) {
  mode = which;
  round++;
  clear();
  if (which === 'all') {
    const cols = 6, gap = 3.6;
    const rows = Math.ceil(ENTRIES.length / cols);
    ENTRIES.forEach((e, i) => {
      const o = new THREE.Vector3((i % cols - (cols - 1) / 2) * gap, 0, (Math.floor(i / cols) - (rows - 1) / 2) * gap);
      grow(e, o, 1.6, round * 100 + i);
      holder.add(label(e.name, new THREE.Vector3(o.x, 0.02, o.z + 0.9), 2.3));
    });
    camera.position.set(0, 17, 14);
    controls.target.set(0, 0, 0.2);
  } else {
    const e = ENTRIES.find((x) => x.id === which)!;
    grow(e, new THREE.Vector3(0, 0, 0), 2.4, round * 100);
    holder.add(label(e.name, new THREE.Vector3(0, 0.02, 0.9), 2.4));
    camera.position.set(0, 1.8, 3.6);
    controls.target.set(0, 0.35, 0);
  }
  controls.update();
}

// Controls: All, one brush from the list, Grow again, Wind.
const allBtn = document.createElement('button');
allBtn.textContent = 'All brushes';
allBtn.setAttribute('aria-pressed', 'true');
const pick = document.createElement('select');
pick.setAttribute('aria-label', 'Brush');
pick.innerHTML = '<option value="">One brush</option>' + ENTRIES.map((e) => '<option value="' + e.id + '">' + e.name + '</option>').join('');
pick.onchange = () => {
  if (!pick.value) return;
  show(pick.value);
  allBtn.setAttribute('aria-pressed', 'false');
};
allBtn.onclick = () => {
  pick.value = '';
  show('all');
  allBtn.setAttribute('aria-pressed', 'true');
};
const again = document.createElement('button');
again.textContent = 'Grow again';
again.onclick = () => show(mode);
const windLabel = document.createElement('label');
windLabel.textContent = 'Wind';
const windInput = document.createElement('input');
windInput.type = 'range';
windInput.min = '0';
windInput.max = '2';
windInput.step = '0.05';
windInput.value = String(wind.strength);
windInput.oninput = () => {
  wind = { ...wind, strength: Number(windInput.value) };
  setBotanicalWind(wind);
};
windLabel.appendChild(windInput);
bar.append(allBtn, pick, again, windLabel);

function resize() {
  const w = window.innerWidth, h = window.innerHeight;
  renderer.setSize(w, h);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', resize);
resize();
const shotId = new URLSearchParams(location.search).get('shot');
if (shotId) {
  // Picture mode (for the menu pictures): transparent, no grid, no buttons, framed to the plants.
  renderer.setClearColor(0x000000, 0);
  scene.background = null;
  scene.traverse((o) => { if (o instanceof THREE.GridHelper) o.visible = false; });
  bar.style.display = 'none';
  show(shotId);
  holder.children.filter((c) => c instanceof THREE.Sprite).forEach((c) => holder.remove(c));
  window.setTimeout(() => {
    const box = new THREE.Box3();
    for (const l of live) {
      const rec = l.mesh.children[0] as THREE.Object3D | undefined;
      if (rec) box.expandByObject(rec);
    }
    if (box.isEmpty()) box.setFromObject(holder);
    const c = box.getCenter(new THREE.Vector3());
    const s = box.getSize(new THREE.Vector3());
    const half = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    const dist = Math.max(s.y / (2 * half), s.x / (2 * half * camera.aspect)) * 1.25 + s.z * 0.5;
    camera.position.set(c.x, c.y + s.y * 0.12, c.z + dist);
    controls.target.copy(c);
    controls.update();
    document.title = 'shot-ready';
  }, 7000);
} else show('all');

const clock = new THREE.Clock();
renderer.setAnimationLoop(() => {
  const dt = Math.min(clock.getDelta(), 0.1);
  updateBotanical(dt);
  updateInsects(dt);
  controls.update();
  renderer.render(scene, camera);
});
