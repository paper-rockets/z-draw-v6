// Part of StudioEngine, moved out of studioEngine.ts to keep that file small.
// Each function runs as an engine method: studioEngine.ts calls it with .call(this, ...).
import type { StudioEngine } from './studioEngine';
import * as THREE from 'three';
import { StrokeDescriptor, TransformTargetScope, SelectionSummary } from '../types';
import { invertedStrokeIds } from './selectionInvert';
import { convexHull2D } from './engineScratch';

/** X, Y, Z colours of the move handle (DotGizmo/multi/multiHandles.ts: #df6c75, #7ec850, #5ea1e6). */
const AXIS_RGB = [[223, 108, 117], [126, 200, 80], [94, 161, 230]] as const;

/**
 * Deletes the currently selected stroke or 3D model/primitive
 */
export function deleteActiveSelection(this: StudioEngine): boolean {
  // 1. Delete selected stroke if one is active
  if (this.selectedStrokeId) {
    const entry = this.strokes.get(this.selectedStrokeId);
    if (entry) {
      this.historyUndoStack.push({
        kind: 'stroke',
        action: { type: 'erase', strokes: [entry.descriptor] },
        timestamp: Date.now(),
      });
      this.historyRedoStack = [];
      entry.meshes.forEach((m) => {
        if (m.parent) m.parent.remove(m);
        m.geometry.dispose();
      });
      this.strokes.delete(this.selectedStrokeId);
      this.selectStroke(null);
      this.markDirty();
      this.notifyHistory();
      this.notifySelectionTargetChanged();
      return true;
    }
  }

  // 2. Delete selected model, or fallback to first non-drawing-canvas model in scene
  let modelToDelete: THREE.Object3D | null = null;
  if (this.activeSelectedModelId) {
    modelToDelete = this.modelRoot.children.find((c) => c.uuid === this.activeSelectedModelId) || null;
  }
  // Fallback: If no model was explicitly clicked, find the primary editable model (e.g. donut/primitive/import)
  if (!modelToDelete) {
    modelToDelete =
      this.modelRoot.children.find(
        (c) => c !== this.strokeRoot && c !== this.cutoutRoot && c !== this.drawingPlaneMesh && c.name !== 'DrawingPlaneCanvas'
      ) || null;
  }

  // Secondary fallback: check for stray scene primitives (from legacy bugs)
  if (!modelToDelete) {
    const stray = this.scene.children.find(
      (c) =>
        c !== this.modelRoot &&
        c !== this.helperRoot &&
        c !== this.camera &&
        c.name &&
        (c.name.startsWith('Primitive') || c.name.startsWith('ScaffoldImport'))
    );
    if (stray) {
      this.scene.remove(stray);
      stray.traverse((child: any) => {
        if (child.geometry) try { child.geometry.dispose(); } catch (_) {}
        if (child.material) {
          try {
            if (Array.isArray(child.material)) child.material.forEach((m: any) => m.dispose());
            else child.material.dispose();
          } catch (_) {}
        }
      });
      this.markDirty();
      this.notifyModelsChanged();
      this.notifySelectionTargetChanged();
      return true;
    }
  }

  if (modelToDelete && modelToDelete !== this.strokeRoot && modelToDelete !== this.cutoutRoot) {
    this.historyUndoStack.push({
      kind: 'primitive',
      action: 'delete',
      objectId: modelToDelete.uuid,
      object: modelToDelete,
      timestamp: Date.now(),
    });
    this.historyRedoStack = [];
    this.modelRoot.remove(modelToDelete);
    const removedMeshes = new Set<THREE.Object3D>();
    modelToDelete.traverse((child) => removedMeshes.add(child));
    this.targetMeshes = this.targetMeshes.filter((m) => !removedMeshes.has(m));
    this.setActiveSelectedModel(null);

    // If all 3D models were deleted and no drawing canvas is visible, restore default drawing plane
    const remainingModels = this.modelRoot.children.filter((c) => c !== this.strokeRoot && c !== this.cutoutRoot);
    if (remainingModels.length === 0) {
      this.setupDefaultDrawingPlane();
    }

    this.notifyModelsChanged();
    this.notifyHistory();
    this.markDirty();
    this.notifySelectionTargetChanged();
    return true;
  }

  return false;
}

/**
 * Records which layer the user picked. The on-screen selection frame (see
 * getSelectionScreenRect) is the only highlight, so nothing is added to the scene.
 */
export function selectLayer(this: StudioEngine, layerId: string | null): void {
  this.activeSelectedLayerId = layerId;
  this.notifySelectionTargetChanged();
}

/** Tells React surfaces the selection changed: SelectPanel, SelectionFrame and navigator listen. */
export function notifySelectionTargetChanged(this: StudioEngine): void {
  this.selectionChangeCount++;
  this.refreshSelectionHighlight();
  this.markDirty();
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('STUDIO_SELECTION_TARGET_CHANGED'));
  }
}

/** Changes whenever what is selected changes or the selection is moved. */
export function getSelectionRevision(this: StudioEngine): number {
  return this.selectionChangeCount * 1_000_003 + this.transformController.revision + this.strokes.size * 7919;
}

export function setSelectedStrokes(this: StudioEngine, ids: string[]): void {
  this.selectedStrokeIds = ids.filter((id) => this.strokes.has(id));
  this.strokePipeline.selectedStrokeId = this.selectedStrokeIds[0] ?? null;
  this.notifySelectionTargetChanged();
}

/** Selects every pickable line that is not selected now, and drops the ones that were. */
export function invertStrokeSelection(this: StudioEngine): number {
  const ids = invertedStrokeIds(this.strokes.entries(), this.getSelectedStrokeIds(), (layerId) => {
    const st = this.getEffectiveLayerState(layerId);
    return !!st && st.visible && !st.locked;
  });
  this.setSelectedStrokes(ids);
  return ids.length;
}

export function getSelectedStrokeIds(this: StudioEngine): string[] {
  this.selectedStrokeIds = this.selectedStrokeIds.filter((id) => this.strokes.has(id));
  return this.selectedStrokeIds;
}

export function getSelectionBox(this: StudioEngine, scope: TransformTargetScope, out?: THREE.Box3): THREE.Box3 {
  return this.transformController.getSelectionBox(scope, out);
}

/**
 * Screen rectangle (in container pixels) around what the scope would move,
 * or null when that is nothing or it is entirely behind the camera.
 */
export function getSelectionScreenRect(this: StudioEngine, scope: TransformTargetScope): { x: number; y: number; width: number; height: number } | null {
  const box = this.transformController.getSelectionBox(scope, this.selectionBoxScratch);
  if (box.isEmpty()) return null;
  const width = this.container.clientWidth;
  const height = this.container.clientHeight;
  const camera = this.camera;
  camera.updateMatrixWorld();
  const p = this.selectionCornerScratch;
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  let visibleCorners = 0;
  for (let i = 0; i < 8; i++) {
    p.set(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z);
    p.project(camera);
    if (p.z > 1) continue;
    visibleCorners++;
    const sx = (p.x + 1) * 0.5 * width;
    const sy = (1 - p.y) * 0.5 * height;
    minX = Math.min(minX, sx); maxX = Math.max(maxX, sx);
    minY = Math.min(minY, sy); maxY = Math.max(maxY, sy);
  }
  if (visibleCorners === 0) return null;
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}

/**
 * The selection's outline as it really sits in 3D: the corners of the
 * selected objects projected to the screen, so the outline lies on a tilted
 * canvas or model instead of boxing it in with a flat rectangle.
 */
export function getSelectionScreenShape(
  this: StudioEngine,
  scope: TransformTargetScope
): {
  points: { x: number; y: number }[];
  rect: { x: number; y: number; width: number; height: number };
  /** Owner 2026-11-18: a faint mark on the side of the outline each move handle pushes toward (X red, Y green, Z blue). */
  edges: { x1: number; y1: number; x2: number; y2: number; colour: string; axis: 'x' | 'y' | 'z' }[];
} | null {
  const corners: THREE.Vector3[] = [];
  const lines: StrokeDescriptor[] = [];
  const modelChildren = () => this.modelRoot.children.filter((c) => c !== this.strokeRoot && c !== this.cutoutRoot);

  if (scope === 'model') {
    const picked = this.activeSelectedModelId
      ? this.modelRoot.children.find((c) => c.uuid === this.activeSelectedModelId)
      : undefined;
    if (picked) this.pushObjectCorners(picked, corners);
    else if (this.activeSelectedModelId === null) modelChildren().forEach((c) => this.pushObjectCorners(c, corners));
    if (corners.length === 0) this.targetMeshes.forEach((m) => this.pushObjectCorners(m, corners));
  } else if (scope === 'all') {
    modelChildren().forEach((c) => this.pushObjectCorners(c, corners));
    this.strokes.forEach(({ descriptor }) => lines.push(descriptor));
  } else if (scope === 'strokes') {
    this.strokes.forEach(({ descriptor }) => lines.push(descriptor));
  } else if (scope === 'active_layer') {
    this.strokes.forEach(({ descriptor }) => {
      if (descriptor.layerId === this.activeLayerId) lines.push(descriptor);
    });
  } else if (scope === 'selected_strokes') {
    for (const id of this.getSelectedStrokeIds()) {
      const entry = this.strokes.get(id);
      if (entry) lines.push(entry.descriptor);
    }
  } else if (scope === 'guide') {
    const guideMesh = this.getActiveGuideMesh();
    if (guideMesh) this.pushObjectCorners(guideMesh, corners);
    else {
      const guideRoot = this.loftEngine.getGuideRoot();
      const scaffoldRoot = this.scaffoldingEngine.getScaffoldRoot();
      if (guideRoot && guideRoot.children.length > 0) this.pushObjectCorners(guideRoot, corners);
      else if (scaffoldRoot && scaffoldRoot.children.length > 0) this.pushObjectCorners(scaffoldRoot, corners);
    }
  }

  if (lines.length > 0) this.pushLineCorners(lines, corners);
  if (corners.length === 0) return null;

  const width = this.container.clientWidth;
  const height = this.container.clientHeight;
  this.camera.updateMatrixWorld();
  const projected: { x: number; y: number; w: THREE.Vector3 }[] = [];
  for (const corner of corners) {
    const p = this.selectionCornerScratch.copy(corner).project(this.camera);
    if (p.z > 1) continue;
    projected.push({ x: (p.x + 1) * 0.5 * width, y: (1 - p.y) * 0.5 * height, w: corner });
  }
  if (projected.length === 0) return null;

  // The hull keeps the same point objects, so each hull corner still knows where it is in 3D.
  const hull = convexHull2D(projected) as typeof projected;
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const p of hull) {
    minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x);
    minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y);
  }
  // Owner 2026-11-18 (drawing on the sheet): one faint mark per handle, on the side of the outline that handle
  // pushes toward: green on the side +Y goes to, red on the +X side, blue on the +Z side.
  const edges: { x1: number; y1: number; x2: number; y2: number; colour: string; axis: 'x' | 'y' | 'z' }[] = [];
  if (hull.length >= 3) {
    let cx = 0, cy = 0;
    const centre = new THREE.Vector3();
    for (const p of hull) { cx += p.x; cy += p.y; }
    cx /= hull.length; cy /= hull.length;
    for (const c of corners) centre.add(c);
    centre.divideScalar(corners.length);
    const sideOut = hull.map((a, i) => {
      const b = hull[(i + 1) % hull.length];
      let nx = b.y - a.y, ny = -(b.x - a.x);
      const len = Math.hypot(nx, ny);
      if (len < 1) return null;
      nx /= len; ny /= len;
      // Point the side's normal away from the middle of the outline.
      if (nx * ((a.x + b.x) / 2 - cx) + ny * ((a.y + b.y) / 2 - cy) < 0) { nx = -nx; ny = -ny; }
      return { a, b, nx, ny };
    });
    const screenAt = (v: THREE.Vector3) => {
      const p = this.selectionCornerScratch.copy(v).project(this.camera);
      return { x: (p.x + 1) * 0.5 * width, y: (1 - p.y) * 0.5 * height, behind: p.z > 1 };
    };
    const mid = screenAt(centre);
    const reach = Math.max(0.05, corners.reduce((m, c) => Math.max(m, c.distanceTo(centre)), 0) * 0.25);
    const taken = new Set<number>();
    const tips = [0, 1, 2].map((k) => screenAt(centre.clone().add(new THREE.Vector3(k === 0 ? reach : 0, k === 1 ? reach : 0, k === 2 ? reach : 0))));
    const lens = tips.map((t) => Math.hypot(t.x - mid.x, t.y - mid.y));
    const longest = Math.max(...lens);
    const wants = (['x', 'y', 'z'] as const).map((axis, k) => {
      const tip = tips[k];
      let dx = tip.x - mid.x, dy = tip.y - mid.y;
      const len = lens[k];
      // Pointing (nearly) straight at the camera: no side to show for it.
      if (len < 4 || len < longest * 0.3 || tip.behind || mid.behind) return null;
      dx /= len; dy /= len;
      const scores = sideOut.map((s) => (s ? s.nx * dx + s.ny * dy : -Infinity));
      return { axis, k, scores, best: Math.max(...scores) };
    }).filter((w): w is NonNullable<typeof w> => !!w && w.best > 0.6);
    // The clearest direction picks its side first, so two colours never share one side.
    wants.sort((p, q) => q.best - p.best);
    for (const w of wants) {
      let pick = -1;
      w.scores.forEach((s, i) => { if (!taken.has(i) && s > 0.6 && (pick < 0 || s > w.scores[pick])) pick = i; });
      const side = pick >= 0 ? sideOut[pick] : null;
      if (!side) continue;
      taken.add(pick);
      // The middle part of the side only, like a short brush mark.
      const t0 = 0.2, t1 = 0.8;
      const [r, g, bl] = AXIS_RGB[w.k];
      edges.push({
        axis: w.axis,
        x1: side.a.x + (side.b.x - side.a.x) * t0, y1: side.a.y + (side.b.y - side.a.y) * t0,
        x2: side.a.x + (side.b.x - side.a.x) * t1, y2: side.a.y + (side.b.y - side.a.y) * t1,
        colour: `rgb(${r} ${g} ${bl})`,
      });
    }
  }
  const points = hull.map(({ x, y }) => ({ x, y }));
  return { points, rect: { x: minX, y: minY, width: maxX - minX, height: maxY - minY }, edges };
}

/** World corners of an object's own bounds, kept in the object's own tilt. */
export function pushObjectCorners(this: StudioEngine, object: THREE.Object3D, out: THREE.Vector3[]): void {
  object.updateMatrixWorld(true);
  const toLocal = this.selectionShapeMatrix.copy(object.matrixWorld).invert();
  const local = this.selectionShapeBox.makeEmpty();
  const v = this.selectionShapeVec;
  object.traverse((child) => {
    const mesh = child as THREE.Mesh;
    if (!(mesh as any).isMesh || !mesh.geometry) return;
    if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
    const bounds = mesh.geometry.boundingBox;
    if (!bounds) return;
    for (let i = 0; i < 8; i++) {
      v.set(
        i & 1 ? bounds.max.x : bounds.min.x,
        i & 2 ? bounds.max.y : bounds.min.y,
        i & 4 ? bounds.max.z : bounds.min.z
      );
      v.applyMatrix4(mesh.matrixWorld).applyMatrix4(toLocal);
      local.expandByPoint(v);
    }
  });
  if (local.isEmpty()) return;
  for (let i = 0; i < 8; i++) {
    out.push(
      new THREE.Vector3(
        i & 1 ? local.max.x : local.min.x,
        i & 2 ? local.max.y : local.min.y,
        i & 4 ? local.max.z : local.min.z
      ).applyMatrix4(object.matrixWorld)
    );
  }
}

/**
 * Corners around a set of lines, measured along the canvas's own tilt, so a
 * drawing made on the canvas gets an outline that lies flat on it.
 */
export function pushLineCorners(this: StudioEngine, descriptors: StrokeDescriptor[], out: THREE.Vector3[]): void {
  const tilt = this.selectionShapeQuat;
  if (this.drawingPlaneMesh) this.drawingPlaneMesh.getWorldQuaternion(tilt);
  else tilt.identity();
  const toLocal = this.selectionShapeQuatInv.copy(tilt).invert();
  const v = this.selectionShapeVec;
  let minX = Infinity, minY = Infinity, minZ = Infinity;
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
  let found = false;
  for (const descriptor of descriptors) {
    const pad = Math.max(0.01, (descriptor.settings?.size ?? 0.02) / 2);
    for (const point of descriptor.points) {
      v.copy(point.position).applyQuaternion(toLocal);
      minX = Math.min(minX, v.x - pad); maxX = Math.max(maxX, v.x + pad);
      minY = Math.min(minY, v.y - pad); maxY = Math.max(maxY, v.y + pad);
      minZ = Math.min(minZ, v.z - pad); maxZ = Math.max(maxZ, v.z + pad);
      found = true;
    }
  }
  if (!found) return;
  for (let i = 0; i < 8; i++) {
    out.push(
      new THREE.Vector3(i & 1 ? maxX : minX, i & 2 ? maxY : minY, i & 4 ? maxZ : minZ).applyQuaternion(tilt)
    );
  }
}

/** Plain-language description of the current selection for labels. */
export function getSelectionSummary(this: StudioEngine, scope: TransformTargetScope): SelectionSummary {
  const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;
  const countLayerLines = (layerId: string) => {
    let n = 0;
    this.strokes.forEach(({ descriptor }) => { if (descriptor.layerId === layerId) n++; });
    return n;
  };
  switch (scope) {
    // Nothing is picked: the frame hides and every action button greys out
    // until the next tap lands on something.
    case 'none':
      return { scope, label: 'Nothing selected', detail: 'Tap anything to pick it', isEmpty: true };
    case 'active_layer': {
      const layer = this.currentLayers.find((l) => l.id === this.activeLayerId);
      const lines = countLayerLines(this.activeLayerId);
      return { scope, label: layer?.name || 'Current layer', detail: lines ? plural(lines, 'line') : 'Empty layer', isEmpty: lines === 0 };
    }
    case 'selected_strokes': {
      const count = this.getSelectedStrokeIds().length;
      return { scope, label: count ? plural(count, 'line') : 'No lines picked', detail: count ? 'Picked lines' : 'Tap or lasso lines', isEmpty: count === 0 };
    }
    case 'model': {
      const model = this.activeSelectedModelId
        ? this.modelRoot.children.find((c) => c.uuid === this.activeSelectedModelId)
        : null;
      if (!model) {
        // Nothing picked moves nothing (applyTransformMatrix), so it is an empty selection (owner 2026-11-20). The sheet is not a model.
        const hasModels = this.modelRoot.children.some((c) => c !== this.strokeRoot && c !== this.cutoutRoot && c !== this.drawingPlaneMesh && c.name !== 'DrawingPlaneCanvas' && !c.userData?.isSheet);
        return hasModels
          ? { scope, label: 'Nothing picked', detail: 'Tap a model or the sheet to pick it', isEmpty: true }
          : { scope, label: 'No 3D models', detail: 'Tap the sheet to pick it', isEmpty: true };
      }
      const isCanvas = model === this.drawingPlaneMesh || model.name === 'DrawingPlaneCanvas';
      return { scope, label: isCanvas ? 'Drawing canvas' : model.name || '3D model', detail: '3D model', isEmpty: false };
    }
    case 'all':
      return { scope, label: 'Everything', detail: plural(this.strokes.size, 'line') + ' and models', isEmpty: false };
    case 'strokes':
      return { scope, label: 'All lines', detail: plural(this.strokes.size, 'line'), isEmpty: this.strokes.size === 0 };
    case 'guide':
      return { scope, label: '3D guide', detail: 'Guides and wires', isEmpty: !this.getActiveGuideMesh() };
  }
}

/**
 * Owner 2026-11-30: every picked item has one thin line around it (pickedOutline.ts, drawn each frame), in place of the
 * cyan glow on the line (2026-10-22) and of any box. A line still inside a batch is taken out, so it can be drawn alone.
 */
export function refreshSelectionHighlight(this: StudioEngine): void {
  for (const id of this.selectedStrokeIds) {
    if (this.strokes.get(id)?.batchId) this.strokePipeline.batchManager.unbatchStroke(id);
  }
  this.markDirty();
}
