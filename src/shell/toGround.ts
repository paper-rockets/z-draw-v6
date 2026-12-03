import * as THREE from 'three';
import type { StudioEngine } from '../core/studioEngine';
import type { TransformTargetScope } from '../types';
import { setWorldPose } from '../core/sheets';
import { isBotanical } from '../core/botanicalStrokes';

/** The ground grid's height (the same -1.2 the rest of the app uses when the grid is not there). */
export const groundHeight = (engine: StudioEngine): number => {
  const grid = (engine as any).lightingController?.gridHelper as THREE.Object3D | null | undefined;
  return grid ? grid.getWorldPosition(new THREE.Vector3()).y : -1.2;
};

/** The sheet's four corners in the world. */
export const sheetCorners = (sheet: THREE.Mesh): THREE.Vector3[] => {
  sheet.updateWorldMatrix(true, false);
  if (!sheet.geometry.boundingBox) sheet.geometry.computeBoundingBox();
  const b = sheet.geometry.boundingBox!;
  return [[b.min.x, b.max.y], [b.max.x, b.max.y], [b.max.x, b.min.y], [b.min.x, b.min.y]]
    .map(([x, y]) => new THREE.Vector3(x, y, 0).applyMatrix4(sheet.matrixWorld));
};

/**
 * "To ground" (owner 2026-11-30, "add an option to snap to ground"): what is picked drops (or lifts) straight down
 * until its lowest point rests on the ground. Nothing turns or slides. One Undo step.
 */
export function toGround(engine: StudioEngine, scope: TransformTargetScope): void {
  const isSheet = scope === 'sheet' || (scope === 'model' && engine.isCanvasSelected());
  if (!isSheet) { if (!plantsToGround(engine, scope)) engine.snapActiveToGround(scope); return; }
  const sheet = engine.getDrawingPlane();
  const before = engine.getActiveSheetPose();
  if (!sheet || !before) return;
  const low = Math.min(...sheetCorners(sheet).map((p) => p.y));
  const position = sheet.getWorldPosition(new THREE.Vector3());
  position.y += groundHeight(engine) + 0.002 - low; // a hair above the grid, so a flat sheet does not flicker with it
  setWorldPose(sheet, { position, quaternion: sheet.getWorldQuaternion(new THREE.Quaternion()) });
  engine.markDirty();
  engine.commitSheetTransform(before);
}

/**
 * Owner 2026-11-30 ("clicked to ground, stuff remains in air"): plants stand on the ground, every one of them. A plant
 * line drawn in the air or on an upright sheet is laid flat on the ground, so no plant is left hanging or buried. Other
 * lines picked with them still go down together as one piece (a second Undo step). False when there is no plant.
 */
function plantsToGround(engine: StudioEngine, scope: TransformTargetScope): boolean {
  if (scope !== 'selected_strokes' && scope !== 'active_layer' && scope !== 'strokes') return false;
  const picked = [...engine.getSelectedStrokeIds()];
  const layer = (engine as any).activeLayerId as string;
  const ids = scope === 'selected_strokes' ? picked
    : [...engine.strokes.entries()].filter(([, s]) => scope === 'strokes' || s.descriptor.layerId === layer).map(([id]) => id);
  // Birds, rain and vines belong in the air or on a wall: they move as one piece, like other lines.
  const plants = ids.filter((id) => { const d = engine.strokes.get(id)?.descriptor; return isBotanical(d?.settings) && !/flock|rain|vine|hanging/.test(d!.settings.botanicalVariety!); });
  if (plants.length === 0) return false;
  const y = groundHeight(engine);
  const before = plants.map((id) => engine.cloneStrokeDescriptor(engine.strokes.get(id)!.descriptor));
  const after = before.map((desc) => {
    const next = engine.cloneStrokeDescriptor(desc);
    next.points.forEach((p) => { p.position.y = y; p.isSurfaceHit = false; p.hitMeshId = undefined; });
    // A line drawn straight up has no length left once flat: give it a hair, so its plants still know a direction.
    const first = next.points[0];
    if (first && next.points.every((p) => p.position.distanceTo(first.position) < 0.01)) {
      next.points.forEach((p, i) => { p.position.x += (0.02 * i) / next.points.length; });
    }
    return next;
  });
  engine.restoreEditedStrokes(after);
  engine.recordStrokeEdit(before, after);
  const others = ids.filter((id) => !plants.includes(id));
  if (others.length) {
    engine.setSelectedStrokes(others);
    engine.snapActiveToGround('selected_strokes');
  }
  engine.setSelectedStrokes(picked); // the frame and gizmo measure again
  (engine as any).onAutoSaveTrigger?.('strokes_to_ground');
  return true;
}
