// Part of StudioEngine, moved out of studioEngine.ts to keep that file small.
// Each function runs as an engine method: studioEngine.ts calls it with .call(this, ...).
import type { StudioEngine } from './studioEngine';
import * as THREE from 'three';
import { StrokeDescriptor, TransformTargetScope } from '../types';
import { distanceToSegment } from './engineScratch';
import { shownPlantDistance } from './botanicalStrokes';

/**
 * What is under a tap. Lines are thin, so a miss by the ray still counts when
 * the tap lands within `radiusPx` of a line on screen.
 */
export function pickSelectable(
  this: StudioEngine,
  ndcX: number,
  ndcY: number,
  radiusPx: number
):
  | { type: 'stroke'; id: string; layerId: string }
  | { type: 'model'; id: string }
  | { type: 'canvas'; id: string }
  | { type: 'guide'; id: string }
  | null {
  const hitStrokeId = this.strokePipeline.raycastStroke(ndcX, ndcY);
  const nearStrokeId = hitStrokeId ?? this.findStrokeAt(ndcX, ndcY, radiusPx);
  if (nearStrokeId) {
    const entry = this.strokes.get(nearStrokeId);
    if (entry) return { type: 'stroke', id: nearStrokeId, layerId: entry.descriptor.layerId };
  }
  const hit = this.raycastModel(ndcX, ndcY);
  // A 3D guide (a form from Add) is picked like a model, so it can be moved, resized and removed; the nearer thing wins.
  const guideRay = new THREE.Raycaster();
  guideRay.setFromCamera(new THREE.Vector2(ndcX, ndcY), this.camera);
  const guideHit = this.scaffoldingEngine.raycastGuide(guideRay);
  if (guideHit && (!hit?.mesh || hit.mesh.userData?.isCollisionGuide || guideHit.distance <= hit.worldPoint.distanceTo(this.camera.position) + 0.05)) {
    return { type: 'guide', id: guideHit.id };
  }
  if (hit?.mesh) {
    let curr: THREE.Object3D | null = hit.mesh;
    while (curr && curr.parent && curr.parent !== this.modelRoot) curr = curr.parent;
    if (!curr || curr.parent !== this.modelRoot || curr === this.strokeRoot) return null;
    // The canvas is picked on its own; lines drawn on it stay where they are.
    if (curr === this.drawingPlaneMesh || curr.name?.includes('DrawingPlane')) {
      return { type: 'canvas', id: curr.uuid };
    }
    return { type: 'model', id: curr.uuid };
  }
  // Seen edge-on the active sheet is a thin line the ray slips past; a tap close to it still picks it.
  const sheet = this.drawingPlaneMesh;
  if (sheet && sheet.visible && !(sheet.userData?.isDefaultCanvas && !this.isCanvasOnly()) &&
      this.sheetDistanceAt(sheet, ndcX, ndcY) <= radiusPx) {
    return { type: 'canvas', id: sheet.uuid };
  }
  return null;
}

/**
 * The line under a tap: an ordinary line close to it, else the plant or water that shows there, else any line close to
 * it (butterflies, rain and the like are found by their drawn line).
 */
export function findStrokeAt(this: StudioEngine, ndcX: number, ndcY: number, radiusPx: number, onlyIds?: string[]): string | null {
  const ids = onlyIds ?? [...this.strokes.keys()];
  const plain = ids.filter((id) => !this.strokes.get(id)?.meshes[0]?.userData.botanicalId);
  return this.findStrokeNearScreenPoint(ndcX, ndcY, radiusPx, plain)
    ?? findShownPlant.call(this, ndcX, ndcY, radiusPx, ids)
    ?? this.findStrokeNearScreenPoint(ndcX, ndcY, radiusPx, onlyIds);
}

function findShownPlant(this: StudioEngine, ndcX: number, ndcY: number, radiusPx: number, ids: string[]): string | null {
  const meshes = ids.map((id) => [id, this.strokes.get(id)?.meshes[0]] as const)
    .filter(([, mesh]) => mesh?.visible && mesh.userData.botanicalId);
  if (meshes.length === 0) return null;
  const px = 2 / this.container.clientWidth, py = 2 / this.container.clientHeight;
  const ray = new THREE.Raycaster();
  // Right under the tap first. A near miss still counts on water and ground (seen edge-on they are only a few dots
  // high); those rings skip the many single plants, which would be slow and are easy to hit as they are.
  for (const off of [0, radiusPx * 0.5, radiusPx]) {
    let bestId: string | null = null;
    let best = Infinity;
    let from = new THREE.Vector2(ndcX, ndcY);
    for (let k = 0; k < (off ? 8 : 1); k++) {
      const at = new THREE.Vector2(ndcX + Math.cos((k * Math.PI) / 4) * off * px, ndcY + Math.sin((k * Math.PI) / 4) * off * py);
      ray.setFromCamera(at, this.camera);
      for (const [id, mesh] of meshes) {
        const distance = shownPlantDistance(mesh!, ray, off > 0);
        if (distance !== null && distance < best) { best = distance; bestId = id; from = at; }
      }
    }
    if (!bestId) continue;
    ray.setFromCamera(from, this.camera);
    if (this.guideController.isPointShielded(this.camera, ray.ray.at(best, new THREE.Vector3()))) return null;
    // A model standing in front of the plant is what was tapped.
    const model = this.raycastModel(from.x, from.y);
    if (model?.mesh && !model.mesh.name?.includes('DrawingPlane') && !this.getSheets().some((sheet) => sheet === model.mesh)
      && model.worldPoint.distanceTo(this.camera.position) < best - 0.05) return null;
    return bestId;
  }
  return null;
}

/** True when the picked "model" is the drawing canvas (a sheet: cloned and deleted as a sheet). */
export function isCanvasSelected(this: StudioEngine): boolean {
  return Boolean(this.drawingPlaneMesh && this.activeSelectedModelId === this.drawingPlaneMesh.uuid);
}

export function findStrokeNearScreenPoint(this: StudioEngine, ndcX: number, ndcY: number, radiusPx: number, onlyIds?: string[]): string | null {
  const only = onlyIds ? new Set(onlyIds) : null;
  const width = this.container.clientWidth;
  const height = this.container.clientHeight;
  const tapX = (ndcX + 1) * 0.5 * width;
  const tapY = (1 - ndcY) * 0.5 * height;
  const p = this.selectionCornerScratch;
  let bestId: string | null = null;
  let bestDist = radiusPx;
  this.strokes.forEach(({ descriptor, meshes }, id) => {
    if (only && !only.has(id)) return;
    // Lines merged into a batch (big or loaded drawings) have no mesh of their own: use their layer's visibility.
    if (meshes.length > 0 ? !meshes.some((m) => m.visible) : this.getEffectiveLayerState(descriptor.layerId)?.visible === false) return;
    let prevX = NaN, prevY = NaN;
    for (const point of descriptor.points) {
      p.copy(point.position).project(this.camera);
      if (p.z > 1) { prevX = NaN; continue; }
      const sx = (p.x + 1) * 0.5 * width;
      const sy = (1 - p.y) * 0.5 * height;
      const d = Number.isNaN(prevX) ? Math.hypot(sx - tapX, sy - tapY) : distanceToSegment(tapX, tapY, prevX, prevY, sx, sy);
      // A line behind a 3D guide cannot be picked
      if (d < bestDist && !this.guideController.isPointShielded(this.camera, point.position)) { bestDist = d; bestId = id; }
      prevX = sx; prevY = sy;
    }
  });
  return bestId;
}

/** Deletes what the scope targets, as one undoable step. Returns what was removed. */
export function deleteSelection(this: StudioEngine, scope: TransformTargetScope): number {
  if (scope === 'model') {
    // A picked sheet (a picture put in 3D) goes away like any other thing; the last sheet stays.
    if (this.isCanvasSelected()) return this.deleteActiveSheet() ? 1 : 0;
    const model = this.activeSelectedModelId
      ? this.modelRoot.children.find((c) => c.uuid === this.activeSelectedModelId && c !== this.drawingPlaneMesh)
      : null;
    if (!model) return 0;
    return this.deleteActiveSelection() ? 1 : 0;
  }
  // A picked 3D guide goes away like the X on its bar (Recall brings it back).
  if (scope === 'guide') {
    const guide = this.guideController.activeGuide;
    if (!guide) return 0;
    if (guide.type === 'scaffold') this.guideController.closeGuide(guide.id);
    else this.removeActiveGuide();
    return 1;
  }
  let ids: string[] = [];
  if (scope === 'selected_strokes') ids = [...this.getSelectedStrokeIds()];
  else if (scope === 'active_layer') {
    this.strokes.forEach(({ descriptor }, id) => { if (descriptor.layerId === this.activeLayerId) ids.push(id); });
  }
  if (ids.length === 0) return 0;
  const removed: StrokeDescriptor[] = [];
  for (const id of ids) {
    const entry = this.strokes.get(id);
    if (!entry) continue;
    removed.push(entry.descriptor);
    entry.meshes.forEach((m) => {
      if (m.parent) m.parent.remove(m);
      m.geometry.dispose();
    });
    this.strokes.delete(id);
  }
  this.historyUndoStack.push({ kind: 'stroke', action: { type: 'erase', strokes: removed }, timestamp: Date.now() });
  this.historyRedoStack = [];
  this.selectStroke(null);
  this.setSelectedStrokes([]);
  this.markDirty();
  this.notifyHistory();
  return removed.length;
}

/** Duplicates what the scope targets, slightly offset. Returns how many things were copied. */
export function cloneSelection(this: StudioEngine, scope: TransformTargetScope): number {
  if (scope === 'sheet' || (scope === 'model' && this.isCanvasSelected())) return this.cloneActiveSheet() ? 1 : 0;
  if (scope === 'model') {
    return this.activeSelectedModelId && this.cloneModel() ? 1 : 0;
  }
  let count = 0;
  if (scope === 'active_layer') {
    if (this.strokePipeline.copyStrokes(this.activeLayerId) === 0) return 0;
    count = this.strokePipeline.pasteStrokes(this.activeLayerId);
  } else if (scope === 'selected_strokes') {
    const ids = this.getSelectedStrokeIds();
    if (this.strokePipeline.copyStrokeIds(ids) === 0) return 0;
    count = this.strokePipeline.pasteStrokes(this.activeLayerId);
    this.setSelectedStrokes(this.strokePipeline.lastPastedIds);
  }
  if (count > 0) this.notifySelectionTargetChanged();
  return count;
}

/**
 * Duplicate mirrored: a copy of the selected lines (or the whole active layer) flipped across the
 * plane through the middle of the scene (x, y or z = 0). The copy is selected, one Undo removes it.
 */
export function cloneSelectionMirrored(this: StudioEngine, scope: TransformTargetScope, axis: 'x' | 'y' | 'z'): number {
  if (scope === 'active_layer') {
    if (this.strokePipeline.copyStrokes(this.activeLayerId) === 0) return 0;
  } else if (scope === 'selected_strokes') {
    if (this.strokePipeline.copyStrokeIds(this.getSelectedStrokeIds()) === 0) return 0;
  } else {
    return 0;
  }
  const flip = (v: THREE.Vector3) => {
    v[axis] = -v[axis];
  };
  const count = this.strokePipeline.pasteStrokes(this.activeLayerId, new THREE.Vector3(0, 0, 0), (p) => {
    flip(p.position);
    flip(p.normal);
    if (p.tangent) flip(p.tangent);
  });
  if (count > 0) {
    if (scope === 'selected_strokes') this.setSelectedStrokes(this.strokePipeline.lastPastedIds);
    this.notifySelectionTargetChanged();
    this.onAutoSaveTrigger?.('curves_pasted');
  }
  return count;
}

/**
 * Picks the lines (or, for models, the models) whose shape falls inside a
 * lasso drawn on screen. Polygon points are container pixels.
 */
export function lassoSelect(
  this: StudioEngine,
  polygon2D: { x: number; y: number }[],
  scope: TransformTargetScope
): { type: 'stroke' | 'model' | 'none'; count: number; ids: string[] } {
  const width = this.container.clientWidth;
  const height = this.container.clientHeight;
  if (!polygon2D || polygon2D.length < 3 || width <= 0 || height <= 0) {
    return { type: 'none', count: 0, ids: [] };
  }

  const pointInPoly = (px: number, py: number): boolean => {
    let inside = false;
    for (let i = 0, j = polygon2D.length - 1; i < polygon2D.length; j = i++) {
      const xi = polygon2D[i].x, yi = polygon2D[i].y;
      const xj = polygon2D[j].x, yj = polygon2D[j].y;
      if ((yi > py) !== (yj > py) && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
  };
  const p = this.selectionCornerScratch;
  const toScreenInside = (world: THREE.Vector3) => {
    p.copy(world).project(this.camera);
    if (p.z > 1) return false;
    return pointInPoly((p.x + 1) * 0.5 * width, (1 - p.y) * 0.5 * height);
  };

  if (scope === 'model') {
    const ids: string[] = [];
    for (const child of this.modelRoot.children) {
      if (child === this.strokeRoot || child === this.drawingPlaneMesh || child.name === 'DrawingPlaneCanvas') continue;
      const box = new THREE.Box3().setFromObject(child);
      if (!box.isEmpty() && toScreenInside(box.getCenter(new THREE.Vector3()))) ids.push(child.uuid);
    }
    this.setActiveSelectedModel(ids[0] ?? null);
    return ids.length ? { type: 'model', count: 1, ids: [ids[0]] } : { type: 'none', count: 0, ids: [] };
  }

  // A line counts when most of its points are inside, so a lasso that only
  // clips the tip of a long line does not grab it.
  const ids: string[] = [];
  this.strokes.forEach(({ descriptor, meshes }, id) => {
    // A loaded PaperRockets picture (for example the tiger) keeps line records with no drawn mesh: it is a locked backdrop and cannot be picked or moved.
    if (meshes.length === 0 || !meshes.some((m) => m.visible) || descriptor.points.length === 0) return;
    let inside = 0;
    let firstInside: THREE.Vector3 | null = null;
    for (const point of descriptor.points) {
      if (toScreenInside(point.position)) { inside++; firstInside ??= point.position; }
    }
    if (inside / descriptor.points.length < 0.5) return;
    // A line behind a 3D guide cannot be picked
    if (firstInside && this.guideController.isPointShielded(this.camera, firstInside)) return;
    ids.push(id);
  });
  this.setSelectedStrokes(ids);
  return ids.length ? { type: 'stroke', count: ids.length, ids } : { type: 'none', count: 0, ids: [] };
}
