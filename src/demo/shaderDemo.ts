// Shader demo page (shader-demo.html): every look from the Colour > Shaders tab on a shape you can turn.
// Uses the app's own look list (looks.ts), the same applyLook brush path and the same line material (MaterialCache),
// so a look here is the look a drawn line gets.
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { ALL_LOOKS, lookKindList, lookLabel, lookKind, lookPreviewUrl, applyLook } from '../components/colour/looks';
import { MaterialCache } from '../core/materialCache';
import { globalShaderRegistry } from '../core/animatedShaders';
import type { BrushSettings } from '../types';

const view = document.getElementById('view')!;
const nameEl = document.getElementById('name')!;
const kindEl = document.getElementById('kind')!;
const listEl = document.getElementById('list')!;
const countEl = document.getElementById('count')!;
const tabsEl = document.getElementById('tabs') as HTMLDivElement;

// Same renderer colour setup and studio lights as the app (studioEngine.ts, lightingController.ts).
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
renderer.toneMapping = THREE.NeutralToneMapping;
renderer.toneMappingExposure = 1.0;
renderer.outputColorSpace = THREE.SRGBColorSpace;
view.prepend(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(40, 1, 0.01, 100);
camera.position.set(0, 0.4, 5.6);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.minDistance = 1.2;
controls.maxDistance = 12;

const hemi = new THREE.HemisphereLight(0xffffff, 0xe2e8f0, 0.35);
const key = new THREE.DirectionalLight(0xffffff, 1.6);
key.position.set(5, 8, 6);
const fill = new THREE.DirectionalLight(0xdbeafe, 0.4);
fill.position.set(-6, 3, -4);
scene.add(hemi, key, fill);

const BACKGROUNDS: [string, string, string][] = [['dark', 'Dark', '#1c1d21'], ['grey', 'Grey', '#7d7f84'], ['light', 'Light', '#e9e9e7']];

function lineCurve(): THREE.Curve<THREE.Vector3> {
  const pts: THREE.Vector3[] = [];
  for (let i = 0; i <= 12; i++) {
    const t = i / 12;
    pts.push(new THREE.Vector3(-1.6 + t * 3.2, Math.sin(t * Math.PI * 2.2) * 0.55, Math.cos(t * Math.PI * 1.6) * 0.45));
  }
  return new THREE.CatmullRomCurve3(pts);
}

const SHAPES: [string, string, () => THREE.BufferGeometry][] = [
  ['line', 'Thick line', () => new THREE.TubeGeometry(lineCurve(), 240, 0.18, 32, false)],
  ['thin', 'Thin line', () => new THREE.TubeGeometry(lineCurve(), 240, 0.06, 20, false)],
  ['ball', 'Ball', () => new THREE.SphereGeometry(1, 96, 64)],
  ['knot', 'Knot', () => new THREE.TorusKnotGeometry(0.75, 0.26, 260, 40)],
];

const mesh = new THREE.Mesh<THREE.BufferGeometry, THREE.Material>(SHAPES[0][2](), new THREE.MeshBasicMaterial({ color: 0x888888 }));
scene.add(mesh);

const cache = new MaterialCache();
// Same base as a line drawn in the app (clayMaterial.ts createClayLibraryMaterial), then the look's own settings on top.
const BASE: Partial<BrushSettings> = { profile: 'tube', color: '#ffffff', solidColor: '#ffffff', size: 0.05, opacity: 1,
  roughness: 0.35, metalness: 0, patternType: 'none' } as Partial<BrushSettings>;

let looks: any[] = [];
let index = 0;
let pickToken = 0;

function setMaterial(settings: Partial<BrushSettings>, token: number) {
  if (token !== pickToken) return;
  const material = cache.getStrokeMaterial({ ...BASE, ...settings } as BrushSettings, false);
  material.side = THREE.DoubleSide;
  material.stencilWrite = false;
  material.polygonOffset = false;
  material.depthWrite = true;
  material.needsUpdate = true;
  mesh.material = material;
}

function pick(i: number) {
  if (!looks.length) return;
  index = (i + looks.length) % looks.length;
  const preset = looks[index];
  const token = ++pickToken;
  let colour = '#ffffff';
  applyLook(preset, {
    target: 'brush',
    onChangeColor: (hex) => { colour = hex; },
    onApplyBrushSettings: (s) => setMaterial({ color: colour, solidColor: colour, ...s }, token),
  });
  nameEl.textContent = preset.name;
  kindEl.textContent = `${lookKind(preset)}  -  ${index + 1} of ${looks.length}`;
  listEl.querySelectorAll('button').forEach((b, n) => b.setAttribute('aria-pressed', String(n === index)));
  listEl.children[index]?.scrollIntoView({ block: 'nearest' });
}

function showCollection(id: string) {
  // The same two lists as the app's Material tab (looks.ts lookKindList).
  looks = lookKindList(id);
  listEl.textContent = '';
  looks.forEach((preset, n) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'look';
    b.title = preset.name;
    const url = lookPreviewUrl(preset);
    const pic = document.createElement(url ? 'img' : 'span');
    if (url) { (pic as HTMLImageElement).src = url; (pic as HTMLImageElement).alt = ''; (pic as HTMLImageElement).loading = 'lazy'; }
    else pic.className = 'dot';
    const label = document.createElement('b');
    label.textContent = lookLabel(preset.name);
    b.append(pic, label);
    b.onclick = () => pick(n);
    listEl.append(b);
  });
  countEl.textContent = `${looks.length} looks`;
  pick(0);
}

function buttonRow(rowId: string, items: [string, string][], onPick: (id: string) => void, first: string) {
  const row = document.getElementById(rowId)!;
  const buttons = items.map(([id, label]) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = label;
    b.onclick = () => { buttons.forEach((x) => x.setAttribute('aria-pressed', String(x === b))); onPick(id); };
    b.setAttribute('aria-pressed', String(id === first));
    row.append(b);
    return b;
  });
}

[['fun', 'Matcap'], ['lit', 'Lit']].forEach(([id, label]) => {
  const b = document.createElement('button');
  b.type = 'button'; b.textContent = label; b.dataset.tab = id; b.setAttribute('aria-pressed', String(id === 'fun'));
  b.onclick = () => { tabsEl.querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', String(x === b))); showCollection(id); };
  tabsEl.append(b);
});
// Arrows scroll the list a page at a time (owner 2026-11-14).
[['Scroll up', -1, 'M6 15l6-6 6 6'], ['Scroll down', 1, 'M6 9l6 6 6-6']].forEach(([label, dir, path]) => {
  const b = document.createElement('button');
  b.type = 'button'; b.className = 'arrow'; b.setAttribute('aria-label', String(label));
  b.innerHTML = `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${path}"/></svg>`;
  b.onclick = () => listEl.scrollBy({ top: Number(dir) * listEl.clientHeight * 0.85, behavior: 'smooth' });
  tabsEl.append(b);
});

buttonRow('shapes', SHAPES.map(([id, label]) => [id, label]), (id) => {
  mesh.geometry.dispose();
  mesh.geometry = SHAPES.find(([s]) => s === id)![2]();
}, 'line');

function setBackground(id: string) {
  const [, , hex] = BACKGROUNDS.find(([b]) => b === id)!;
  scene.background = new THREE.Color(hex);
  document.body.style.background = hex;
  document.body.classList.toggle('light', id === 'light');
}
buttonRow('backs', BACKGROUNDS.map(([id, label]) => [id, label]), setBackground, 'dark');
setBackground('dark');

document.getElementById('prev')!.onclick = () => pick(index - 1);
document.getElementById('next')!.onclick = () => pick(index + 1);

function resize() {
  const w = view.clientWidth, h = view.clientHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
new ResizeObserver(resize).observe(view);
resize();

const lightDir = new THREE.Vector3();
const res = new THREE.Vector2();
renderer.setAnimationLoop((time) => {
  controls.update();
  lightDir.copy(key.position).normalize();
  res.set(view.clientWidth, view.clientHeight);
  globalShaderRegistry.update(time * 0.001, lightDir, res);
  renderer.render(scene, camera);
});

showCollection('fun');
(window as any).__SHADER_DEMO__ = { pick, showCollection, count: () => looks.length, mesh };
