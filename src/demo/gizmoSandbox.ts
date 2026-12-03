// Gizmo sandbox: shows each of the 7 Paper Rockets gizmos on its own, exactly as its file draws it
// (no app adapters), over a few sample lines, so they can be looked at one by one.
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { OrbitTargetReticle } from '../components/PaperRockets/engines/OrbitTargetReticleEngine.js';
import { DirectionalLightGizmo } from '../components/PaperRockets/engines/DirectionalLightGizmo.js';
import { MirrorPlaneEngine } from '../components/PaperRockets/engines/MirrorPlaneEngine.js';
import { DrawShapeAssistGizmo } from '../components/PaperRockets/engines/DrawShapeAssistEngine.js';
import { LiquifyGizmo } from '../components/PaperRockets/engines/LiquifyGizmo.js';
import { StampEngine } from '../components/PaperRockets/engines/StampEngine.js';
import { GuideBendingGizmo } from '../components/PaperRockets/engines/GuideBendingEngine.js';
import { setHandleShape } from '../components/PaperRockets/engines/gizmoLook.js';

const view = document.getElementById('view')!;
const bar = document.getElementById('bar')!;
const hint = document.getElementById('hint')!;

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
view.appendChild(renderer.domElement);
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x3a3a37);
const camera = new THREE.PerspectiveCamera(45, 1, 0.05, 200);
camera.position.set(3.2, 2.4, 4.6);
const controls = new OrbitControls(camera, renderer.domElement);
controls.target.set(0, 0.6, 0);
controls.update();

scene.add(new THREE.HemisphereLight(0xffffff, 0x444444, 1.2));
const sun = new THREE.DirectionalLight(0xffffff, 1.6);
sun.position.set(3, 5, 4);
scene.add(sun);
scene.add(new THREE.GridHelper(20, 40, 0x55554f, 0x4a4a46));

// A few sample lines and a ball, so the gizmos have something to sit on.
const samples: THREE.Mesh[] = [];
const colours = [0xe4572e, 0x29a3d6, 0xf2c14e, 0x76b041];
colours.forEach((c, i) => {
  const pts = Array.from({ length: 24 }, (_, k) => {
    const t = k / 23;
    return new THREE.Vector3(-1.2 + t * 2.4, 0.3 + i * 0.3 + Math.sin(t * Math.PI * 2 + i) * 0.15, -0.3 + i * 0.2);
  });
  const mesh = new THREE.Mesh(
    new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 80, 0.035, 8),
    new THREE.MeshStandardMaterial({ color: c, roughness: 0.6 }),
  );
  scene.add(mesh);
  samples.push(mesh);
});
const ball = new THREE.Mesh(new THREE.SphereGeometry(0.35, 32, 16), new THREE.MeshStandardMaterial({ color: 0xbdbdb5, roughness: 0.5 }));
ball.position.set(1.6, 0.35, 0.6);
scene.add(ball);

type Live = { stop(): void; tick?(): void };
const GIZMOS: { id: string; label: string; hint: string; turn: boolean; make(): Live }[] = [
  {
    id: 'orbit', label: 'Orbit point', turn: true, hint: 'Press and hold on a line or the ground to set the turn point.',
    make: () => { const g = new OrbitTargetReticle(scene, camera, renderer, controls, document.body); return { stop: () => g.destroy() }; },
  },
  {
    id: 'light', label: 'Light sphere', turn: true, hint: 'Drag the ball (top right) to aim the light.',
    make: () => {
      const holder = document.createElement('div');
      holder.style.cssText = 'position:fixed;right:16px;top:120px;z-index:50;';
      document.body.appendChild(holder);
      const g = new DirectionalLightGizmo(holder, { size: 128, initialAzimuth: 45, initialElevation: 45 });
      g.onDirectionChange = (_a: number, _e: number, d: THREE.Vector3) => sun.position.copy(d).multiplyScalar(6);
      return { stop: () => { g.destroy(); holder.remove(); } };
    },
  },
  {
    id: 'mirror', label: 'Mirror plane', turn: true, hint: 'Drag a plane handle. Keys X, Y, Z switch planes.',
    make: () => {
      const g = new MirrorPlaneEngine(scene, camera, renderer);
      g.attachPointerEvents(renderer.domElement);
      if (g.getActiveAxes().length === 0) g.toggleAxis('x', true);
      const onKey = (e: KeyboardEvent) => { const k = e.key.toLowerCase(); if (k === 'x' || k === 'y' || k === 'z') g.toggleAxis(k, true); };
      window.addEventListener('keydown', onKey);
      return {
        stop: () => { window.removeEventListener('keydown', onKey); g.destroy(); },
        tick: () => g.updateScale(camera, renderer.domElement.getBoundingClientRect().height),
      };
    },
  },
  {
    id: 'draw', label: 'Draw shape', turn: false, hint: 'Draw a line, then hold still without lifting: it snaps to a line, curve or circle.',
    make: () => { const g = new DrawShapeAssistGizmo(scene, camera, renderer, document.body); return { stop: () => g.destroy() }; },
  },
  {
    id: 'liquify', label: 'Liquify', turn: true, hint: 'Drag the round handle to push the lines.',
    make: () => {
      const g = new LiquifyGizmo(scene, camera, renderer, document.body);
      g.setCenter(new THREE.Vector3(0, 0.7, 0));
      g.setRadius(1.0);
      samples.forEach((m) => g.registerDeformableMesh(m));
      return { stop: () => { g.resetAll(); g.destroy(); }, tick: () => g.update() };
    },
  },
  {
    id: 'stamp', label: 'Stamp', turn: true, hint: 'Tap the ground or a line to place a stamp, turn it with the dial, press Done.',
    make: () => { const g = new StampEngine(scene, camera, renderer, document.body); return { stop: () => { g.clearAll(); g.destroy(); }, tick: () => g.update() }; },
  },
  {
    id: 'guide', label: 'Bend guide', turn: true, hint: 'Drag the round handle to bend the guide.',
    make: () => { const g = new GuideBendingGizmo(scene, camera, renderer, document.body); return { stop: () => g.destroy(), tick: () => g.update() }; },
  },
];

let live: Live | null = null;
let current = 'orbit';
const buttons = new Map<string, HTMLButtonElement>();
function pick(id: string) {
  current = id;
  live?.stop();
  live = null;
  const item = GIZMOS.find((g) => g.id === id)!;
  controls.enabled = item.turn;
  live = item.make();
  hint.textContent = item.hint + (item.turn ? ' Drag empty space to turn the view.' : '');
  buttons.forEach((b, key) => b.setAttribute('aria-pressed', String(key === id)));
  const url = new URL(location.href);
  url.searchParams.set('g', id);
  history.replaceState(null, '', url);
}
GIZMOS.forEach((g) => {
  const b = document.createElement('button');
  b.type = 'button';
  b.textContent = g.label;
  b.dataset.testid = `sandbox-${g.id}`;
  b.onclick = () => pick(g.id);
  bar.appendChild(b);
  buttons.set(g.id, b);
});

function resize() {
  const w = view.clientWidth;
  const h = view.clientHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', resize);
resize();

renderer.setAnimationLoop(() => {
  controls.update();
  live?.tick?.();
  renderer.render(scene, camera);
});

// Handle shape: Ring (the app's look) or Square (owner wanted to compare, 2026-10-30). ?h=square opens it.
const shapeButtons = new Map<string, HTMLButtonElement>();
function pickShape(shape: string) {
  setHandleShape(shape);
  shapeButtons.forEach((b, key) => b.setAttribute('aria-pressed', String(key === shape)));
  const url = new URL(location.href);
  url.searchParams.set('h', shape);
  history.replaceState(null, '', url);
}
['ring', 'square'].forEach((shape, i) => {
  const b = document.createElement('button');
  b.type = 'button';
  b.textContent = shape === 'ring' ? 'Ring' : 'Square';
  b.dataset.testid = `sandbox-shape-${shape}`;
  if (i === 0) b.style.marginLeft = '18px';
  b.onclick = () => { pickShape(shape); pick(current); };
  bar.appendChild(b);
  shapeButtons.set(shape, b);
});

pickShape(new URLSearchParams(location.search).get('h') === 'square' ? 'square' : 'ring');
pick(new URLSearchParams(location.search).get('g') || 'orbit');
(window as unknown as { __sandboxPick: (id: string) => void }).__sandboxPick = pick;
(window as unknown as { __sandboxShape: (shape: string) => void }).__sandboxShape = (shape) => { pickShape(shape); pick(current); };
