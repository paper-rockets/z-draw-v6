// Glass sandbox (owner 2026-11-20: 'draw them in a sandbox, all of them side by side'). Every glass-like Lit finish in the
// Material > Lit list as a line (tube) with the app's own material code, studio light and room reflections, side by side,
// with coloured shapes behind so real (bending) glass shows. The top number is the speed while the view is shown.
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { getLitFinish, litPhysicalParams } from '../presets/litFinishes.js';
import { lookOpacity } from '../components/colour/looks';

const GLASS = [
  'Vivid · Clear glass', 'Vivid · Blue glass', 'Vivid · Violet glass', 'Vivid · Ruby glass', 'Vivid · Dichroic ice',
  'Live · Glass', 'Live · Blue glass', 'Live · Pink glass', 'Shake · Jelly',
  'Ref · HDR refractive glass', 'Ref · Glass flower pink', 'Ref · Glass flower aqua', 'Ref · Glass + alpha (faded)', 'Ref · Glass + alpha (ghost)',
];

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
$('view').appendChild(renderer.domElement);
const scene = new THREE.Scene();
scene.background = new THREE.Color(0xcdcfd2);
// The app's room reflections and studio light (lightingController defaults).
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
scene.add(new THREE.HemisphereLight(0xffffff, 0x777777, 1.6 * 0.35));
const sun = new THREE.DirectionalLight('#ffecd0', 1.6);
sun.position.set(4.5, 7.5, 5);
scene.add(sun);
const camera = new THREE.PerspectiveCamera(40, 1, 0.05, 200);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;

// A wavy line, like a drawn stroke, as a tube.
const lineGeometry = (() => {
  const pts = Array.from({ length: 24 }, (_, i) => { const t = i / 23; return new THREE.Vector3((t - 0.5) * 1.4, Math.sin(t * Math.PI * 2) * 0.16, Math.cos(t * Math.PI * 2) * 0.08); });
  return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 96, 0.07, 14, false);
})();

function label(text: string, real: boolean): THREE.Sprite {
  const c = document.createElement('canvas'); c.width = 640; c.height = 96;
  const g = c.getContext('2d')!;
  g.font = '600 40px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillStyle = real ? '#8a1c1c' : '#222'; g.fillText((real ? 'REAL · ' : '') + text.replace(/^(Ref|Live|Vivid|Shake) · /, ''), 320, 48);
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthTest: false }));
  s.scale.set(1.6, 0.24, 1);
  return s;
}

const items: { mesh: THREE.Mesh; base: THREE.MeshPhysicalMaterialParameters; name: string }[] = [];
const holder = new THREE.Group(); scene.add(holder);
const back = new THREE.Group(); scene.add(back);
let layout = { cols: 0 };

function build() {
  holder.clear(); items.length = 0;
  const portrait = window.innerWidth < window.innerHeight;
  const cols = portrait ? 2 : 5;
  layout = { cols };
  const rows = Math.ceil(GLASS.length / cols);
  GLASS.forEach((name, i) => {
    const f = getLitFinish(name);
    if (!f) return;
    const colour = new THREE.Color(String(f[3] || '#ffffff'));
    const base = litPhysicalParams(f, colour, THREE) as THREE.MeshPhysicalMaterialParameters;
    const mat = new THREE.MeshPhysicalMaterial({ ...base });
    const mesh = new THREE.Mesh(lineGeometry, mat);
    const col = i % cols, row = Math.floor(i / cols);
    mesh.position.set((col - (cols - 1) / 2) * 1.8, ((rows - 1) / 2 - row) * 0.95, 0);
    holder.add(mesh);
    const l = label(name, !!(base as { transmission?: number }).transmission);
    l.position.set(mesh.position.x, mesh.position.y - 0.33, 0.1);
    holder.add(l);
    items.push({ mesh, base, name });
  });
  // Shapes behind: stripes and balls, so bending glass shows.
  back.clear();
  const w = cols * 1.8 + 1, h = rows * 0.95 + 1;
  const stripes = document.createElement('canvas'); stripes.width = 512; stripes.height = 512;
  const g = stripes.getContext('2d')!;
  ['#e94f37', '#f6c445', '#3f88c5', '#44bba4', '#ffffff', '#222222'].forEach((c, k) => { g.fillStyle = c; for (let x = k * 28; x < 512; x += 168) g.fillRect(x, 0, 28, 512); });
  const tex = new THREE.CanvasTexture(stripes); tex.colorSpace = THREE.SRGBColorSpace; tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.repeat.set(w / 3, h / 3);
  const wall = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: tex }));
  wall.position.z = -1.2; back.add(wall);
  for (let k = 0; k < 10; k++) {
    const ball = new THREE.Mesh(new THREE.SphereGeometry(0.16, 24, 16), new THREE.MeshStandardMaterial({ color: new THREE.Color().setHSL(k / 10, 0.7, 0.55) }));
    ball.position.set((k / 9 - 0.5) * w * 0.9, ((k * 7) % 10 / 9 - 0.5) * h * 0.8, -0.6); back.add(ball);
  }
  applySeeThrough();
  frame();
}

function applySeeThrough() {
  const auto = ($('auto') as HTMLInputElement).checked;
  for (const it of items) {
    const m = it.mesh.material as THREE.MeshPhysicalMaterial;
    const op = auto ? lookOpacity({ name: it.name }) : ((it.base.opacity as number | undefined) ?? 1);
    m.opacity = Math.min(op, (it.base.opacity as number | undefined) ?? 1);
    m.transparent = m.opacity < 0.999 || !!it.base.transparent;
    m.depthWrite = !m.transparent;
    m.needsUpdate = true;
  }
}

function frame() {
  const rows = Math.ceil(GLASS.length / layout.cols);
  const w = layout.cols * 1.8, h = rows * 0.95 + 0.3;
  const half = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  const dist = Math.max(h / (2 * half), w / (2 * half * camera.aspect)) * 1.08 + 0.3;
  controls.target.set(0, -0.1, 0);
  camera.position.set(0, 0.3, dist);
  controls.update();
}

$('frame').onclick = frame;
($('auto') as HTMLInputElement).onchange = applySeeThrough;
($('back') as HTMLInputElement).onchange = (e) => { back.visible = (e.target as HTMLInputElement).checked; };
const sheet = $('sheet');
const setSheet = (open: boolean) => { sheet.dataset.open = String(open); $('settings').setAttribute('aria-expanded', String(open)); };
$('settings').onclick = () => setSheet(sheet.dataset.open !== 'true');
$('close').onclick = () => setSheet(false);

let lastPortrait: boolean | null = null;
function resize() {
  const w = window.innerWidth, h = window.innerHeight;
  renderer.setSize(w, h); camera.aspect = w / h; camera.updateProjectionMatrix();
  const portrait = w < h;
  if (portrait !== lastPortrait) { lastPortrait = portrait; build(); }
}
window.addEventListener('resize', resize);
resize();

// Speed: frames per second over the last second.
let frames = 0, since = performance.now();
renderer.setAnimationLoop(() => {
  controls.update();
  renderer.render(scene, camera);
  frames++;
  const now = performance.now();
  if (now - since > 1000) { $('fps').textContent = `${Math.round(frames * 1000 / (now - since))} frames a second`; frames = 0; since = now; }
});
(window as unknown as { __glass?: object }).__glass = { count: () => items.length, real: () => items.filter((i) => (i.base as { transmission?: number }).transmission).length };
