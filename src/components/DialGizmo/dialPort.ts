import * as THREE from 'three';
import type { TransformTargetScope } from '../../types';
import { tactileTargetKey } from '../TactileGizmo/tactileAdapter';
import type { DialHooks, Axis, ViewName, PoseName, Feel } from './dial';
import { haptics, type HapticType } from '../../utils/haptics';

/** What Dial 4, 6 and 7 do in the app (one set of answers for all three; owner 2026-11-26 "code 1 and apply to the other 2").
 *  The dial only reads the finger and calls these. With something picked they move / turn / size it through the same
 *  begin / transform / end calls the Crown used, so every finger stroke is one Undo step. With nothing picked the Shape side does nothing (owner 2026-11-26 "Move should only move something selected");
 *  the camera is turned only from the View side (view keys, orbit, spin, zoom). */

const AXES: Record<Axis, THREE.Vector3> = { x: new THREE.Vector3(1, 0, 0), y: new THREE.Vector3(0, 1, 0), z: new THREE.Vector3(0, 0, 1) };
const RAD = Math.PI / 180;
/** Straight views as the app's camera angles (theta round, phi down from straight up). */
const VIEWS: Record<Exclude<ViewName, 'home'>, [number, number]> = {
  front: [0, Math.PI / 2], back: [Math.PI, Math.PI / 2], right: [Math.PI / 2, Math.PI / 2], left: [-Math.PI / 2, Math.PI / 2], top: [0, 0.001],
};
/** A finger pixel moves the thing half a screen pixel, the same on every axis (owner 2026-11-24, as on the dials page). */
const FOLLOW = 0.5;
const IDLE_MS = 500;
/** The dial's moments as the app's buzzes: a tick as a finger reaches a tab or an axis locks, a tap, a let-go, a snap, a menu opening. */
const FEEL: Record<Feel, HapticType> = { tick: 'detent', click: 'light', pop: 'medium', snap: 'snap', swap: 'mode-switch' };

export interface DialPort {
  hooks: DialHooks;
  /** A finger went down on the dial / came off it: one finger stroke is one Undo step. */
  press(): void;
  release(): void;
  dispose(): void;
}

export function createDialPort(engine: any, scopeOf: () => TransformTargetScope): DialPort {
  const box = new THREE.Box3();
  const scopeNow = (): TransformTargetScope => {
    const s = scopeOf();
    return s === 'none' || engine.getSelectionBox(s, box).isEmpty() ? 'none' : s;
  };

  // What the dial has done to the picked thing since it was picked: for the size number, the poses and Put back.
  let memKey = '', memRevision: number | null = null;
  const total = new THREE.Matrix4();
  const turned = new THREE.Quaternion();
  const sized = new THREE.Vector3(1, 1, 1);
  const revision = (): number | null => engine.transformController?.revision ?? null;
  const remember = (scope: TransformTargetScope) => {
    const key = scope === 'none' ? '' : (tactileTargetKey(engine, scope) ?? scope);
    // Something else moved things (Undo, another control): what was remembered no longer holds.
    if (key !== memKey || revision() !== memRevision) { memKey = key; memRevision = revision(); total.identity(); turned.identity(); sized.set(1, 1, 1); }
  };

  let open: TransformTargetScope | null = null;
  const pivot = new THREE.Vector3();
  let held = false, idle = 0;
  const end = () => {
    window.clearTimeout(idle);
    if (open !== null) { engine.endTransform?.(); open = null; }
  };
  const armEnd = () => { window.clearTimeout(idle); idle = window.setTimeout(() => { if (!held) end(); }, IDLE_MS); };

  /** The picked scope with its Undo step open and its middle in `pivot`, or null when nothing is picked. */
  const start = (): TransformTargetScope | null => {
    const s = scopeNow();
    if (s === 'none') { end(); return null; }
    remember(s);
    if (open !== s) {
      end();
      pivot.copy(engine.getSelectionCenter(s) as THREE.Vector3);
      engine.beginTransform?.(s);
      open = s;
    }
    return s;
  };
  const apply = (s: TransformTargetScope, m: THREE.Matrix4) => {
    engine.applyTransformMatrix(m, s);
    engine.markDirty?.();
    total.premultiply(m);
    memRevision = revision();
    armEnd();
  };
  const aroundPivot = (inner: THREE.Matrix4) => new THREE.Matrix4().makeTranslation(pivot.x, pivot.y, pivot.z)
    .multiply(inner).multiply(new THREE.Matrix4().makeTranslation(-pivot.x, -pivot.y, -pivot.z));

  const camera = () => engine.getCamera() as THREE.PerspectiveCamera;
  const cameraTurn = (dTheta: number, dPhi: number) => {
    const c = engine.cameraSpherical;
    engine.setCameraView(c.theta + dTheta, Math.min(Math.PI - 1e-4, Math.max(1e-4, c.phi + dPhi)), c.radius, true);
  };
  /** Where a world axis points on screen (x right, y down), whether it points away (depth > 0), and how much of it shows. */
  const axisOnScreen = (axis: Axis) => {
    const v = AXES[axis].clone().applyQuaternion(camera().getWorldQuaternion(new THREE.Quaternion()).invert());
    return { x: v.x, y: -v.y, depth: -v.z, len: Math.hypot(v.x, v.y) };
  };
  /** World length of one screen pixel at the given point. */
  const worldPerPixel = (at: THREE.Vector3) => {
    const cam = camera();
    const height = (engine.getRenderer().domElement as HTMLCanvasElement).getBoundingClientRect().height || window.innerHeight;
    const dist = cam.getWorldPosition(new THREE.Vector3()).distanceTo(at);
    return (2 * dist * Math.tan(((cam.fov || 45) * RAD) / 2)) / height;
  };
  const screenVector = (dx: number, dy: number, at: THREE.Vector3) => {
    const q = camera().getWorldQuaternion(new THREE.Quaternion());
    const k = worldPerPixel(at) * FOLLOW;
    return new THREE.Vector3(1, 0, 0).applyQuaternion(q).multiplyScalar(dx * k)
      .addScaledVector(new THREE.Vector3(0, 1, 0).applyQuaternion(q), -dy * k);
  };

  const move = (by: (at: THREE.Vector3) => THREE.Vector3) => {
    const s = start();
    if (!s) return;   // owner 2026-11-26: "Move should only move something selected
    const d = by(pivot);
    apply(s, new THREE.Matrix4().makeTranslation(d.x, d.y, d.z));
    pivot.add(d);
  };
  const rotate = (s: TransformTargetScope, q: THREE.Quaternion) => {
    apply(s, aroundPivot(new THREE.Matrix4().makeRotationFromQuaternion(q)));
    turned.premultiply(q);
  };
  /** How the picked thing is turned now: the sheet and a model have their own turn; lines count from when they were picked. */
  const facing = (s: TransformTargetScope): THREE.Quaternion => {
    const sheet = s === 'sheet' || (s === 'model' && engine.isCanvasSelected?.());
    const obj = sheet ? engine.drawingPlaneMesh
      : s === 'model' && engine.activeSelectedModelId ? engine.scene?.getObjectByProperty('uuid', engine.activeSelectedModelId) : null;
    return obj ? obj.getWorldQuaternion(new THREE.Quaternion()) : turned.clone();
  };
  const putBack = () => {
    const s = start();
    if (!s) return;
    const back = total.clone().invert();
    apply(s, back);
    total.identity(); turned.identity(); sized.set(1, 1, 1);
    end();
  };

  const hooks: DialHooks = {
    view: (name) => {
      if (name === 'home') { engine.resetCamera(false); return; }
      const [theta, phi] = VIEWS[name];
      engine.setCameraView(theta, phi, engine.cameraSpherical.radius, false);
    },
    ortho: (on) => engine.setProjectionMode(on ? 'orthographic' : 'perspective'),
    orbit: (dx, dy) => cameraTurn(-dx * 0.006, -dy * 0.006),
    spin: (deg) => cameraTurn(deg * RAD, 0),
    zoom: (factor) => engine.zoomCamera(engine.cameraSpherical.radius * (factor - 1)),
    moveFree: (dx, dy) => move((at) => screenVector(dx, dy, at)),
    moveAxis: (axis, px) => move((at) => AXES[axis].clone().multiplyScalar(px * FOLLOW * worldPerPixel(at) / Math.max(0.3, axisOnScreen(axis).len))),
    roll: (dx, dy) => {
      const s = start();
      if (!s) return;
      const right = new THREE.Vector3(1, 0, 0).applyQuaternion(camera().getWorldQuaternion(new THREE.Quaternion()));
      rotate(s, new THREE.Quaternion().setFromAxisAngle(AXES.y, dx * 0.012));
      rotate(s, new THREE.Quaternion().setFromAxisAngle(right, dy * 0.012));
    },
    turn: (deg, axis) => {
      const s = start();
      if (!s) return;
      rotate(s, new THREE.Quaternion().setFromAxisAngle(AXES[axis ?? 'y'], deg * RAD));
    },
    turnView: (deg) => {
      const s = start();
      if (s) rotate(s, new THREE.Quaternion().setFromAxisAngle(camera().getWorldDirection(new THREE.Vector3()), deg * RAD));
    },
    size: (factor, axis) => {
      const s = start();
      if (!s) return;
      const clamp = (now: number) => THREE.MathUtils.clamp(now * factor, 0.1, 8) / now;
      const k = new THREE.Vector3(1, 1, 1);
      if (axis) k[axis] = clamp(sized[axis]); else k.setScalar(clamp(sized.x));
      sized.multiply(k);
      apply(s, aroundPivot(new THREE.Matrix4().makeScale(k.x, k.y, k.z)));
    },
    putBack,
    quickSet: (name: PoseName) => {
      if (name === 'reset') { putBack(); return; }
      const s = start();
      if (!s) return;
      const now = facing(s);
      const turn = (x: number, y: number) => new THREE.Quaternion().setFromEuler(new THREE.Euler(x * RAD, y * RAD, 0));
      let to: THREE.Quaternion;
      if (name === 'upright') to = turn(0, 0);
      else if (name === 'flat') to = turn(-90, 0);
      else if (name === 'side') to = turn(0, 90);
      else if (name === 'tilt') to = turn(45, 0);
      else {   // square: each angle to the nearest 45
        const e = new THREE.Euler().setFromQuaternion(now);
        const r = (v: number) => Math.round(v / (Math.PI / 4)) * (Math.PI / 4);
        to = new THREE.Quaternion().setFromEuler(new THREE.Euler(r(e.x), r(e.y), r(e.z)));
      }
      rotate(s, to.multiply(now.invert()));
      end();
    },
    axisOnScreen,
    sizePercent: () => { remember(scopeNow()); return Math.round(sized.x * 100); },
    brush: () => {},
    feel: (kind) => haptics.trigger(FEEL[kind]),   // owner 2026-11-26 "Haptic feedback": the app's own buzz (phone / Android)
    faceChanged: () => {},
  };

  return {
    hooks,
    press: () => { held = true; },
    release: () => { held = false; end(); },
    dispose: () => { held = false; end(); },
  };
}
