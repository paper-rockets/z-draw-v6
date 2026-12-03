import * as THREE from 'three';
import type { UnifiedHistoryEntry } from './studioEngine';
import type { TransformRedoItem, TransformUndoItem } from './transformController';
import type { StrokeDescriptor } from '../types';

type LegacyAction = { type: 'create' | 'erase'; strokes: StrokeDescriptor[] };

/**
 * The live Undo / Redo lists, kept aside while something (the guided tour, a demo)
 * borrows the canvas. Reloading the drawing afterwards rebuilds sheets and shapes as
 * new objects, so the steps that point at them are re-pointed by carryHistory().
 */
export interface HistoryCarry {
  undo: UnifiedHistoryEntry[];
  redo: UnifiedHistoryEntry[];
  legacyUndo: LegacyAction[];
  legacyRedo: LegacyAction[];
  transformUndo: TransformUndoItem[];
  transformRedo: TransformRedoItem[];
  /** Sheets and shapes on screen when the lists were kept, in screen order. */
  sheets: THREE.Mesh[];
  shapes: THREE.Object3D[];
  /** Every object on screen then (models too), so a step whose object was rebuilt is noticed. */
  onScreen: THREE.Object3D[];
}

export const sheetKey = (sheet: THREE.Object3D): string => sheet.userData.sheetId || sheet.uuid;

export const shapesIn = (root: THREE.Object3D): THREE.Object3D[] =>
  root.children.filter((c) => typeof c.userData?.primitiveKind === 'string');

/**
 * Re-points the kept steps at the rebuilt sheets and shapes.
 * Sheets match by their saved id; shapes by their place in the list (they are saved
 * and rebuilt in the same order). Steps whose object was off screen (a removed sheet,
 * an undone shape) keep the old object, which Undo / Redo puts back as before.
 * Paint steps are left out: the clean practice canvas resets the paint history.
 * A shape step that cannot be matched is left out rather than undoing the wrong thing.
 */
export function carryHistory(
  kept: HistoryCarry,
  sheetsNow: THREE.Mesh[],
  shapesNow: THREE.Object3D[],
): { undo: UnifiedHistoryEntry[]; redo: UnifiedHistoryEntry[] } {
  const sheetById = new Map(sheetsNow.map((s) => [sheetKey(s), s] as const));
  const wasOnScreen = new Set<THREE.Object3D>([...kept.sheets, ...kept.onScreen]);
  const shapeSwap = new Map<THREE.Object3D, THREE.Object3D>();
  if (kept.shapes.length === shapesNow.length) {
    kept.shapes.forEach((old, i) => {
      if (old.userData.primitiveKind === shapesNow[i].userData.primitiveKind) shapeSwap.set(old, shapesNow[i]);
    });
  }

  const carry = (entry: UnifiedHistoryEntry): UnifiedHistoryEntry | null => {
    switch (entry.kind) {
      case 'uv':
        return null;
      case 'sheet-add':
      case 'sheet-remove':
      case 'sheet-transform': {
        if (!wasOnScreen.has(entry.sheet)) return entry;
        const now = sheetById.get(sheetKey(entry.sheet));
        return now ? { ...entry, sheet: now } : null;
      }
      case 'primitive': {
        // Still in the scene (not rebuilt by the reload), or was off screen: the step is still right.
        if (entry.object.parent || !wasOnScreen.has(entry.object)) return entry;
        const now = shapeSwap.get(entry.object);
        return now ? { ...entry, object: now, objectId: now.uuid } : null;
      }
      default:
        return entry;
    }
  };
  const keep = (list: UnifiedHistoryEntry[]) =>
    list.map(carry).filter((e): e is UnifiedHistoryEntry => e !== null);
  return { undo: keep(kept.undo), redo: keep(kept.redo) };
}
