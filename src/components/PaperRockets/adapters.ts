// Connects each Paper Rockets gizmo to the real drawing engine.
// Every adapter returns { stop, tick? }. The host calls tick() each frame and stop() when the gizmo is switched off.
import * as THREE from 'three';
import type { StudioEngine } from '../../core/studioEngine';
import { OrbitTargetReticle } from './engines/OrbitTargetReticleEngine.js';
import { DirectionalLightGizmo } from './engines/DirectionalLightGizmo.js';
import { MirrorPlaneEngine, AXIS_CONFIG } from './engines/MirrorPlaneEngine.js';
import { DrawShapeAssistGizmo } from './engines/DrawShapeAssistEngine.js';
import { LiquifyGizmo } from './engines/LiquifyGizmo.js';
import { StampEngine } from './engines/StampEngine.js';
import { GuideBendingGizmo } from './engines/GuideBendingEngine.js';

export type AxisKey = 'x' | 'y' | 'z';

export interface Mounted {
  stop(): void;
  tick?(): void;
  /** Mirror only: lets the host draw the X / Y / Z buttons. */
  mirror?: { toggle(axis: AxisKey): void; active(): AxisKey[] };
}

interface Ctx {
  engine: StudioEngine;
  scene: THREE.Scene;
  camera: THREE.Camera;
  renderer: THREE.WebGLRenderer;
}

/**
 * Hands a finished stamp or shape to the app, exactly where it was made.
 * (The app's own addPrimitiveToScene drops the object onto the floor grid and renames the project, so it is not used.)
 */
function addToApp(engine: StudioEngine, obj: THREE.Object3D, name: string): void {
  const e = engine as any;
  obj.name = name;
  e.getModelRoot().attach(obj);
  obj.traverse((c: THREE.Object3D) => { if ((c as THREE.Mesh).isMesh) e.targetMeshes.push(c); });
  e.historyUndoStack.push({ kind: 'primitive', action: 'create', objectId: obj.uuid, object: obj, timestamp: Date.now() });
  e.historyRedoStack = [];
  e.notifyModelsChanged();
  e.notifyHistory();
  e.markDirty();
}

const POINTER_EVENTS = ['pointerdown', 'pointermove', 'pointerup', 'pointercancel'] as const;

/** While a drawing-style gizmo owns the canvas, the app's own pen / orbit must not also react. */
function swallowCanvasPointers(canvas: HTMLElement): () => void {
  const stop = (e: Event) => e.stopPropagation();
  POINTER_EVENTS.forEach((t) => canvas.addEventListener(t, stop));
  return () => POINTER_EVENTS.forEach((t) => canvas.removeEventListener(t, stop));
}

function mountOrbit({ engine, scene, camera, renderer }: Ctx): Mounted {
  const cc = (engine as any).cameraController;
  // The reticle glides this target; the app's camera follows it smoothly.
  const controls = { target: cc.targetPosition as THREE.Vector3, update: () => cc.markDirty?.() };
  const g = new OrbitTargetReticle(scene, camera, renderer, controls);
  const unswallow = swallowCanvasPointers(renderer.domElement);
  return { stop: () => { unswallow(); g.destroy(); } };
}

function mountLight({ engine }: Ctx): Mounted {
  const holder = document.createElement('div');
  holder.className = 'zd-pr-light';
  holder.setAttribute('data-testid', 'paper-rockets-light');
  document.body.appendChild(holder);
  const g = new DirectionalLightGizmo(holder, { size: 128, initialAzimuth: 45, initialElevation: 45 });
  g.onDirectionChange = (_az: number, _el: number, d: THREE.Vector3) => engine.setStudioLightDirection({ x: d.x, y: d.y, z: d.z });
  g.onSetAsViewDirection = () => {
    const cc = (engine as any).cameraController;
    const s = new THREE.Spherical().setFromVector3(g.getDirectionVector());
    cc.setCameraView(s.theta, s.phi, undefined, false);
  };
  return { stop: () => { g.destroy(); holder.remove(); } };
}

function mountMirror({ engine, scene, camera, renderer }: Ctx): Mounted {
  const g = new MirrorPlaneEngine(scene, camera, renderer);
  g.attachPointerEvents(renderer.domElement);
  // The app has one custom mirror plane: it follows the most recently switched-on plane.
  let last: AxisKey = 'x';
  const apply = () => {
    const active = g.getActiveAxes() as AxisKey[];
    if (active.length === 0) { engine.toggleCustomMirrorPlane(false); return; }
    if (!active.includes(last)) last = active[active.length - 1];
    const n: THREE.Vector3 = AXIS_CONFIG[last].normal;
    const o = n.clone().multiplyScalar(g.getOffset(last));
    engine.setCustomMirrorPlane({ x: o.x, y: o.y, z: o.z }, { x: n.x, y: n.y, z: n.z }, true);
  };
  g.onOffsetChange = apply;
  g.onActiveAxesChange = apply;
  apply();
  return {
    stop: () => { engine.toggleCustomMirrorPlane(false); g.destroy(); },
    tick: () => g.updateScale(camera, renderer.domElement.getBoundingClientRect().height),
    mirror: {
      toggle: (axis) => { last = axis; g.toggleAxis(axis, true); },
      active: () => g.getActiveAxes() as AxisKey[],
    },
  };
}

function mountDraw({ engine, scene, camera, renderer }: Ctx): Mounted {
  const g = new DrawShapeAssistGizmo(scene, camera, renderer, document.body);
  g.strokeWidth = 0.04;
  // Finished shapes (held-and-snapped or plain strokes) become scene objects owned by the app.
  const finish = g.finishStroke.bind(g);
  g.finishStroke = () => {
    const mesh = finish();
    if (mesh) { addToApp(engine, mesh, 'Shape stroke'); }
    return mesh;
  };
  const unswallow = swallowCanvasPointers(renderer.domElement);
  return { stop: () => { unswallow(); g.destroy(); } };
}

function mountLiquify({ engine, scene, camera, renderer }: Ctx): Mounted {
  const g = new LiquifyGizmo(scene, camera, renderer, document.body);
  g.setRadius(1.0);
  g.setCoreRatio(0.4);
  g.setCenter(engine.cameraTarget.clone());
  // The puck drives the app's own liquify, so the real strokes bend, undo and save as usual.
  let last: { x: number; y: number } | null = null;
  const norm = (cx: number, cy: number) => {
    const r = renderer.domElement.getBoundingClientRect();
    return { x: ((cx - r.left) / r.width) * 2 - 1, y: -(((cy - r.top) / r.height) * 2 - 1) };
  };
  const startDrag = g.startDrag.bind(g);
  const drag = g.drag.bind(g);
  const stopDrag = g.stopDrag.bind(g);
  g.startDrag = (x: number, y: number) => { startDrag(x, y); last = norm(x, y); engine.startLiquifySession(); };
  g.drag = (x: number, y: number) => {
    drag(x, y);
    const n = norm(x, y);
    if (last) {
      const dx = n.x - last.x;
      const dy = n.y - last.y;
      if (Math.abs(dx) > 0.0001 || Math.abs(dy) > 0.0001) {
        engine.applyLiquifyAtScreen(n.x, n.y, dx, dy, { mode: 'push', brushRadius: Math.min(2, g.radiusOuter * 0.5), influenceStrength: 1 });
      }
    }
    last = n;
  };
  g.stopDrag = () => { const was = g.isDragging; stopDrag(); last = null; if (was) engine.commitLiquify(); };
  return { stop: () => g.destroy(), tick: () => g.update() };
}

function mountStamp({ engine, scene, camera, renderer }: Ctx): Mounted {
  const g = new StampEngine(scene, camera, renderer, document.body);
  g.onStampCommitted = (instance: THREE.Group) => addToApp(engine, instance, 'Stamp');
  const unswallow = swallowCanvasPointers(renderer.domElement);
  return { stop: () => { unswallow(); g.destroy(); }, tick: () => g.update() };
}

function mountGuide({ engine, scene, camera, renderer }: Ctx): Mounted {
  const g = new GuideBendingGizmo(scene, camera, renderer, document.body);
  // Sized to the drawing sheet, not the package's big demo arch.
  g.knots[0].set(-1.1, 1.3, 0);
  g.knots[1].set(-0.5, 1.1, 0.2);
  g.knots[2].set(0.6, 0.1, 0.4);
  g.guideDepth = 0.8;
  g._rebuildGuideGeometry();
  // The app draws its own guide surface; the gizmo keeps only its rail and handle.
  g.surfaceMesh.visible = false;
  g.isocurvesGroup.visible = false;
  g.perimeterLine.visible = false;
  const guide = engine.createPresetBentGuide('arch', 0.35, 0.35);
  // The app rebuilds a guide from its points, so each bend makes the guide again from the gizmo's curve.
  const push = () => {
    const curve = new THREE.QuadraticBezierCurve3(g.knots[0].clone(), g.knots[1].clone(), g.knots[2].clone());
    engine.loftEngine.createBentGuide(guide.id, guide.name, curve.getPoints(16), guide.width, guide.opacity);
    (engine as any).cameraController?.markDirty?.();
  };
  g.onBendChange = push;
  push();
  return { stop: () => { engine.removeBentGuide(guide.id); g.destroy(); }, tick: () => g.update() };
}

export const MOUNTERS = {
  orbit: mountOrbit,
  light: mountLight,
  mirror: mountMirror,
  draw: mountDraw,
  liquify: mountLiquify,
  stamp: mountStamp,
  guide: mountGuide,
} as const;
