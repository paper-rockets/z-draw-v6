// Orbit point pin: a finger held still on the drawing makes the view turn around that spot;
// held on empty space it goes back to normal. Shows a small ring at the pinned spot.
// Called from Viewport.tsx (finger hold). Does not draw anything.
import * as THREE from 'three';
import type { StudioEngine } from '../../core/studioEngine';

const PICK_RADIUS_PX = 28;
const MARKER_COLOR = '#d926a9';

export type PinResult = 'pinned' | 'unpinned' | 'none';

/** Container-pixel position of a screen point as -1..1 coordinates, or null when the canvas has no size. */
export function ndcOf(engine: StudioEngine, clientX: number, clientY: number): { x: number; y: number } | null {
  const rect = engine.container.getBoundingClientRect();
  if (!(rect.width > 0 && rect.height > 0)) return null;
  return { x: ((clientX - rect.left) / rect.width) * 2 - 1, y: -(((clientY - rect.top) / rect.height) * 2 - 1) };
}

let pinned: THREE.Vector3 | null = null;
let marker: HTMLDivElement | null = null;
let frame = 0;
const scratch = new THREE.Vector3();

function hideMarker() {
  pinned = null;
  if (frame) cancelAnimationFrame(frame);
  frame = 0;
  marker?.remove();
  marker = null;
}

function placeMarker(engine: StudioEngine) {
  if (!pinned) return;
  const cc = (engine as any).cameraController;
  // Someone else moved the turn point (Focus, a saved view...): the ring would lie.
  if (cc?.targetPosition && cc.targetPosition.distanceTo(pinned) > 0.02) {
    hideMarker();
    return;
  }
  if (!marker || !marker.isConnected) {
    marker = document.createElement('div');
    marker.setAttribute('data-testid', 'orbit-pin-marker');
    marker.style.cssText =
      `position:absolute;left:0;top:0;width:22px;height:22px;margin:-11px 0 0 -11px;border-radius:50%;` +
      `border:3px solid ${MARKER_COLOR};background:rgba(255,255,255,0.9);box-sizing:border-box;pointer-events:none;z-index:30;`;
    engine.container.appendChild(marker);
  }
  const rect = engine.container.getBoundingClientRect();
  scratch.copy(pinned).project(engine.camera);
  const visible = scratch.z < 1;
  marker.style.display = visible ? 'block' : 'none';
  marker.style.transform = `translate(${((scratch.x + 1) / 2) * rect.width}px, ${((1 - scratch.y) / 2) * rect.height}px)`;
  frame = requestAnimationFrame(() => placeMarker(engine));
}

/** The 3D spot under a screen point: a line, a sheet or a model. Null on empty space. */
export function spotUnder(engine: StudioEngine, clientX: number, clientY: number): THREE.Vector3 | null {
  const ndc = ndcOf(engine, clientX, clientY);
  if (!ndc) return null;
  const ray = engine.raycaster;
  ray.setFromCamera(new THREE.Vector2(ndc.x, ndc.y), engine.camera);
  const targets: THREE.Object3D[] = [engine.strokeRoot, ...engine.getSheets().filter((s) => s.visible), engine.getModelRoot()];
  const hit = ray.intersectObjects(targets, true).find((h) => h.object.visible);
  if (hit) return hit.point.clone();
  // A thin line the ray slips past: take the point of that line closest to the ray.
  const pick = engine.pickSelectable(ndc.x, ndc.y, PICK_RADIUS_PX);
  if (pick?.type === 'stroke') {
    const entry = engine.strokes.get(pick.id);
    let best: THREE.Vector3 | null = null;
    let bestD = Infinity;
    for (const p of entry?.descriptor.points ?? []) {
      const d = ray.ray.distanceSqToPoint(p.position);
      if (d < bestD) { bestD = d; best = p.position; }
    }
    return best ? best.clone() : null;
  }
  return null;
}

/** Pin the turn point under the finger, or unpin when the finger is on empty space. */
export function pinOrbitPoint(engine: StudioEngine, clientX: number, clientY: number): PinResult {
  const cc = (engine as any).cameraController;
  if (!cc) return 'none';
  const spot = spotUnder(engine, clientX, clientY);
  hideMarker();
  if (spot) {
    cc.setTargetPosition(spot.x, spot.y, spot.z);
    pinned = spot.clone();
    placeMarker(engine);
    return 'pinned';
  }
  const sheet = engine.drawingPlaneMesh;
  const home = sheet ? sheet.getWorldPosition(new THREE.Vector3()) : new THREE.Vector3(-0.08, 0.42, 0);
  cc.setTargetPosition(home.x, home.y, home.z);
  return 'unpinned';
}

/** Owner 2026-11-21: View menu > Turn around the sheet: the view turns around the drawing sheet's middle again
 *  (drops a pinned point; the camera angle and distance stay). */
export function orbitAroundSheet(engine: StudioEngine): void {
  const cc = (engine as any).cameraController;
  if (!cc) throw new Error('orbitAroundSheet: camera controller is missing');
  hideMarker();
  const sheet = engine.drawingPlaneMesh;
  const home = sheet ? sheet.getWorldPosition(new THREE.Vector3()) : new THREE.Vector3(-0.08, 0.42, 0);
  cc.setTargetPosition(home.x, home.y, home.z);
  engine.markDirty?.();
}

// Settings: "Pin orbit point" (the finger hold above) and "Show orbit point" (a ring always on the turn point).
const PIN_KEY = 'zd.orbit.pin';
const SHOW_KEY = 'zd.orbit.show';
export const ORBIT_SETTINGS_EVENT = 'zd:orbit-settings';

const readFlag = (key: string, fallback: boolean): boolean => {
  try {
    const v = localStorage.getItem(key);
    return v === null ? fallback : v === '1';
  } catch { return fallback; }
};
const writeFlag = (key: string, on: boolean): void => {
  try { localStorage.setItem(key, on ? '1' : '0'); } catch { /* not remembered */ }
  window.dispatchEvent(new Event(ORBIT_SETTINGS_EVENT));
};

/** On by default: a finger held still on the drawing pins the turn point. */
export const readPinSetting = (): boolean => readFlag(PIN_KEY, true);
export const writePinSetting = (on: boolean): void => writeFlag(PIN_KEY, on);
/** Off by default. */
export const readShowOrbitSetting = (): boolean => readFlag(SHOW_KEY, false);
export const writeShowOrbitSetting = (on: boolean): void => writeFlag(SHOW_KEY, on);

let showMarker: HTMLDivElement | null = null;
let showFrame = 0;

/** Draws (or removes) a small ring on the spot the view turns around, following it as the view moves. */
export function syncShowOrbit(engine: StudioEngine): void {
  const on = readShowOrbitSetting();
  if (!on) {
    if (showFrame) cancelAnimationFrame(showFrame);
    showFrame = 0;
    showMarker?.remove();
    showMarker = null;
    return;
  }
  if (showFrame) return;
  const tick = () => {
    const cc = (engine as any).cameraController;
    if (cc?.targetPosition) {
      if (!showMarker || !showMarker.isConnected) {
        showMarker = document.createElement('div');
        showMarker.setAttribute('data-testid', 'orbit-show-marker');
        showMarker.style.cssText =
          `position:absolute;left:0;top:0;width:18px;height:18px;margin:-9px 0 0 -9px;border-radius:50%;` +
          `border:2px solid ${MARKER_COLOR};box-sizing:border-box;pointer-events:none;z-index:29;`;
        engine.container.appendChild(showMarker);
      }
      const rect = engine.container.getBoundingClientRect();
      scratch.copy(cc.targetPosition).project(engine.camera);
      showMarker.style.display = scratch.z < 1 ? 'block' : 'none';
      showMarker.style.transform = `translate(${((scratch.x + 1) / 2) * rect.width}px, ${((1 - scratch.y) / 2) * rect.height}px)`;
    }
    showFrame = requestAnimationFrame(tick);
  };
  showFrame = requestAnimationFrame(tick);
}
