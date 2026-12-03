/**
 * paperRocketsTransformRouter.ts
 *
 * Shared semantic transform router for both Tactile and Spatial gizmos.
 * Owns the PaperRocketsGesture discriminated union, ROTATION_FRAME policy constant,
 * gesture transaction boundaries, and semantic dispatch to engine methods.
 *
 * Both gizmos import from here so the rotation frame and dispatch logic
 * are changed in exactly one place.
 */

import type { TransformTargetScope } from '../../types';

// ─────────────────────────────────────────────────────────────────────────────
// Types
// ─────────────────────────────────────────────────────────────────────────────

export type PaperRocketsGesture =
  | { kind: 'move-2d'; dx: number; dy: number; locked: boolean }
  | { kind: 'scale-2d'; axis: 'width' | 'height' | 'uniform'; factor: number; locked: boolean }
  | { kind: 'rotate-2d'; radians: number; locked: boolean }
  | { kind: 'move-axis'; axis: 'x' | 'y' | 'z'; distance: number }
  | { kind: 'rotate-axis'; axis: 'x' | 'y' | 'z'; radians: number }
  | { kind: 'trackball'; dx: number; dy: number };

// ─────────────────────────────────────────────────────────────────────────────
// Rotation frame policy
// ─────────────────────────────────────────────────────────────────────────────

/**
 * ROTATION_FRAME: Controls whether 3D axis rotation uses global world axes or local object axes.
 *
 * STATUS: ⚠️ UNVERIFIED — Paper Rockets's official documentation conflicts between pages.
 * The interface overview page describes axis rotation as local; the 3D joystick page describes it as global.
 * This setting preserves the existing behavior (global) until a physical iPad running the current
 * production Paper Rockets app confirms the actual behavior.
 *
 * TO VERIFY: On a current iPad, select an object, rotate it freely in 3D, then drag the X/Y/Z
 * rotation arcs. Observe whether they rotate around the world axis (global) or around the object's
 * own tilted axis (local).
 *
 * Once verified, update this constant and remove this comment.
 * Both gizmos share this constant; changing it affects both identically.
 */
export const ROTATION_FRAME: 'global' | 'local' = 'global';

// ─────────────────────────────────────────────────────────────────────────────
// Helpers
// ─────────────────────────────────────────────────────────────────────────────

// ─────────────────────────────────────────────────────────────────────────────
// Scope guard
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Returns false if the scope represents no valid transform target.
 * - 'none' is always invalid.
 * - 'model' is invalid when no model is selected.
 * - 'selected_strokes' is invalid when no strokes are selected.
 */
export function isValidScope(engine: any, scope: TransformTargetScope): boolean {
  if (scope === 'none') return false;
  if (scope === 'model' && (engine.activeSelectedModelId == null)) return false;
  if (scope === 'selected_strokes' && !(engine.getSelectedStrokeIds?.()?.length)) return false;
  if (scope === 'sheet' && !engine.getDrawingPlane?.()) return false;
  return true;
}

// ─────────────────────────────────────────────────────────────────────────────
// Transaction boundaries
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Begins a transform gesture for undo grouping. Must be called once at the
 * start of a continuous drag. Do NOT call again until endGesture.
 */
export function beginGesture(engine: any, scope: TransformTargetScope): void {
  engine.beginTransform?.(scope);
}

/**
 * Ends a transform gesture and commits a single undo entry. Must be called
 * exactly once at the end (or cancel) of a continuous drag.
 */
export function endGesture(engine: any): void {
  engine.endTransform?.();
}

// ─────────────────────────────────────────────────────────────────────────────
// Semantic dispatch
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Dispatches a semantic PaperRocketsGesture to the correct engine method.
 *
 * Call this for every incremental update during a gesture — not for begin/end.
 * Returns false if the scope is invalid (and nothing is dispatched).
 */
export function dispatchGesture(
  engine: any,
  gesture: PaperRocketsGesture,
  scope: TransformTargetScope
): boolean {
  if (!isValidScope(engine, scope)) return false;

  switch (gesture.kind) {
    case 'move-2d':
      // Locked gesture producers constrain the cumulative drag before emitting
      // incremental deltas. Re-locking each frame could flip axes mid-drag.
      engine.translateScreenSpace(gesture.dx, gesture.dy, scope, false);
      break;

    case 'scale-2d':
      if (gesture.axis === 'width') {
        engine.scaleScreenSpace(gesture.factor, gesture.locked ? gesture.factor : 1, scope, false);
      } else if (gesture.axis === 'height') {
        engine.scaleScreenSpace(gesture.locked ? gesture.factor : 1, gesture.factor, scope, false);
      } else {
        engine.scaleScreenSpace(gesture.factor, gesture.factor, scope, false);
      }
      break;

    case 'rotate-2d':
      // Gesture producers send incremental angles. Locked producers emit exact
      // 15-degree step deltas, independent of the user's free-drag sensitivity.
      engine.rotateScreenSpace(
        gesture.locked
          ? gesture.radians / Math.max(0.0001, engine.getNavigatorSensitivity?.() ?? 1)
          : gesture.radians,
        scope,
        false,
      );
      break;

    case 'move-axis':
      engine.translateWorldAxis(gesture.axis, gesture.distance, scope);
      break;

    case 'rotate-axis':
      if (ROTATION_FRAME === 'global') {
        engine.rotateWorldAxis(gesture.axis, gesture.radians, scope, false);
      } else {
        engine.rotateAxis3D(gesture.axis, gesture.radians, scope, false);
      }
      break;

    case 'trackball':
      engine.rotateTrackball(gesture.dx, gesture.dy, scope);
      break;

    default:
      // Exhaustiveness check
      const _exhaustive: never = gesture;
      console.warn('[paperRocketsTransformRouter] Unknown gesture kind:', (_exhaustive as any));
  }

  return true;
}
