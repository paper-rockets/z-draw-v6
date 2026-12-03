// Stamp: while on, each tap on the sheet, a model or empty space drops a copy of the picked lines
// there (the same copy as Duplicate, moved to the tapped point). Used by pro/SelectStampButton.tsx.
import * as THREE from 'three';
import type { StudioEngine } from '../../core/studioEngine';
import { ndcOf, spotUnder } from './orbitPin';

const TAP_MAX_MS = 500;
const TAP_MAX_MOVE_PX = 12;
const EVENTS = ['pointerdown', 'pointermove', 'pointerup', 'pointercancel'] as const;

export type StampScope = 'selected_strokes' | 'active_layer';

// The pen quick menu asks for Stamp before the Select panel (and its Stamp button) has mounted.
// The request stays valid for a moment (not cleared on first read) so a double mount in dev mode still starts it.
const REQUEST_MS = 1000;
let stampRequestedAt = 0;
export function requestStampStart(): void {
  stampRequestedAt = performance.now();
}
export function takeStampRequest(): boolean {
  return performance.now() - stampRequestedAt < REQUEST_MS;
}

/** Copies the lines and starts listening for taps. Returns a stop function, or null when there is nothing to copy. */
export function startStamp(engine: StudioEngine, scope: StampScope, onPlaced?: (total: number) => void): (() => void) | null {
  const pipeline = engine.strokePipeline;
  const ids = new Set(scope === 'selected_strokes' ? engine.getSelectedStrokeIds() : []);
  if (scope === 'selected_strokes' ? pipeline.copyStrokeIds([...ids]) === 0 : pipeline.copyStrokes(engine.activeLayerId) === 0) return null;

  // Middle of the copied lines: a tap puts this point where the finger is.
  const box = new THREE.Box3();
  engine.strokes.forEach(({ descriptor }, id) => {
    const wanted = scope === 'selected_strokes' ? ids.has(id) : descriptor.layerId === engine.activeLayerId;
    if (wanted) descriptor.points.forEach((p) => box.expandByPoint(p.position));
  });
  if (box.isEmpty()) return null;
  const centre = box.getCenter(new THREE.Vector3());

  const place = (clientX: number, clientY: number) => {
    let spot = spotUnder(engine, clientX, clientY);
    if (!spot) {
      // Empty space: the flat plane through the copied lines that faces the camera.
      const ndc = ndcOf(engine, clientX, clientY);
      if (!ndc) return;
      engine.raycaster.setFromCamera(new THREE.Vector2(ndc.x, ndc.y), engine.camera);
      const normal = engine.camera.getWorldDirection(new THREE.Vector3()).negate();
      spot = engine.raycaster.ray.intersectPlane(new THREE.Plane().setFromNormalAndCoplanarPoint(normal, centre), new THREE.Vector3());
      if (!spot) return;
    }
    if (pipeline.pasteStrokes(engine.activeLayerId, spot.sub(centre)) > 0) {
      engine.onAutoSaveTrigger?.('curves_pasted');
      placed += 1;
      onPlaced?.(placed);
    }
  };

  let placed = 0;
  let down: { id: number; x: number; y: number; t: number } | null = null;
  const canvas = engine.renderer.domElement;
  const handler = (ev: Event) => {
    const e = ev as PointerEvent;
    if (e.target !== canvas) return;
    // The app's own pen / finger code must not also react (it would select or draw).
    e.stopPropagation();
    e.preventDefault();
    if (e.type === 'pointerdown') {
      down = { id: e.pointerId, x: e.clientX, y: e.clientY, t: performance.now() };
    } else if (e.type === 'pointerup' && down && down.id === e.pointerId) {
      const tap = performance.now() - down.t < TAP_MAX_MS && Math.hypot(e.clientX - down.x, e.clientY - down.y) < TAP_MAX_MOVE_PX;
      down = null;
      if (tap) place(e.clientX, e.clientY);
    } else if (e.type === 'pointercancel') {
      down = null;
    }
  };
  EVENTS.forEach((t) => document.addEventListener(t, handler, true));
  return () => EVENTS.forEach((t) => document.removeEventListener(t, handler, true));
}
