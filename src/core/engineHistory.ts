// Part of StudioEngine, moved out of studioEngine.ts to keep that file small.
// Each function runs as an engine method: studioEngine.ts calls it with .call(this, ...).
import type { StudioEngine } from './studioEngine';
import * as THREE from 'three';
import { BrushSettings, Layer, StrokeDescriptor, StrokePoint } from '../types';
import { isBotanical, regrowBotanical } from './botanicalStrokes';

/**
 * The brush fields that make up how a line LOOKS: its brush (tip shape) and its material, finish and pattern.
 * Changing them on picked lines (Select + Colour or Brush menu) rebuilds the line.
 * The brush fields come first, so a new tip shape is in place before rocketMaterial is checked against it.
 */
export const LINE_LOOK_KEYS = [
  'profile', 'brushPresetId', 'rocketShape', 'domeFactor', 'chiselAngle', 'taperLength', 'brushEndTaper', 'archSegments',
  'aspectRatio', 'brushShape', 'brushWidthMultiplier', 'brushAngle', 'brushStartTaper', 'brushTipStretch', 'spatialJitterEnabled', 'jitterStrength',
  'materialType', 'roughness', 'metalness', 'emissiveIntensity', 'shaderEffect', 'animatedEffect',
  'matcapUrl', 'previewUrl', 'lookTint', 'litFinish', 'customShader', 'activeLookName',
  'patternType', 'patternScale', 'patternIntensity', 'patternAngle', 'patternContrast',
  'chosenMaterial', 'rocketMaterial', 'labBrush',
] as const satisfies readonly (keyof BrushSettings)[];
export type LineLook = Partial<Pick<BrushSettings, typeof LINE_LOOK_KEYS[number]>>;

const sameValue = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b);

/** True when two line settings differ in colour, size, see-through or any look field. */
const looksDiffer = (a: BrushSettings, b: BrushSettings) =>
  a.color !== b.color || a.size !== b.size || a.opacity !== b.opacity
  || LINE_LOOK_KEYS.some((key) => !sameValue(a[key], b[key]));
import { isSheet } from './sheets';
import { HistoryCarry, carryHistory, shapesIn } from './historyCarry';

/**
 * Undo last stroke, vacuum erase, primitive spawn, or transform operation in exact chronological order
 */
export function undo(this: StudioEngine): boolean {
  if (this.historyUndoStack.length === 0) {
    if (this.undoStack.length > 0) {
      const lastAction = this.undoStack.pop()!;
      this.redoStack.push(lastAction);
      if (lastAction.type === 'create') {
        for (const desc of lastAction.strokes) {
          const entry = this.strokes.get(desc.id);
          if (entry) {
            entry.meshes.forEach((m) => {
              if (m.parent) m.parent.remove(m);
              m.geometry.dispose();
            });
            this.strokes.delete(desc.id);
          }
        }
      }
      this.notifyHistory();
      return true;
    }
    return this.uvEngine.undo();
  }

  const entry = this.historyUndoStack.pop()!;
  this.historyRedoStack.push(entry);

  if (entry.kind === 'stroke') {
    const action = entry.action;
    if (action.type === 'create') {
      // Undoing a create -> remove the meshes
      for (const desc of action.strokes) {
        this.strokePipeline.removeStrokeById(desc.id);
      }
    } else if (action.type === 'erase') {
      // Undoing an erase -> restore the purged strokes
      const isBulk = action.strokes.length >= 250;
      if (isBulk) this.strokePipeline.beginBulkBatch();
      for (const strokeDesc of action.strokes) {
        this.strokePipeline.recreateStrokeFromDescriptor(strokeDesc);
      }
      if (isBulk) this.strokePipeline.flushBulkBatch();
    }
  } else if (entry.kind === 'stroke-edit') {
    this.applyStrokeEdit(entry.before, entry.after);
  } else if (entry.kind === 'model-material') {
    for (const c of entry.changes) { c.mesh.material = c.before; (Array.isArray(c.before) ? c.before : [c.before]).forEach((m) => { m.needsUpdate = true; }); }
  } else if (entry.kind === 'plane-rotation') {
    this.setDrawingPlaneRotation(entry.before);
  } else if (entry.kind === 'sheet-transform') {
    this.applySheetPose(entry.sheet, entry.before);
  } else if (entry.kind === 'sheet-add') {
    this.detachSheet(entry.sheet);
  } else if (entry.kind === 'sheet-remove') {
    this.attachSheet(entry.sheet);
  } else if (entry.kind === 'transform') {
    this.applyTransformMatrix(entry.inverseMatrix, entry.scope, { layerId: entry.layerId, strokeIds: entry.strokeIds, modelId: entry.modelId });
  } else if (entry.kind === 'guide-remove') {
    this.guideController.restoreClosedGuide(entry);
  } else if (entry.kind === 'clay') {
    this.clay?.removeStrokes(entry.strokes);
  } else if (entry.kind === 'uv') {
    this.uvEngine.undo();
  } else if (entry.kind === 'primitive') {
    if (entry.action === 'delete') {
      // The fallback sheet created after deleting the last model is replaced
      // just as it is when a new primitive is added; user sheets stay intact.
      if (this.drawingPlaneMesh && this.strokes.size === 0 && !this.hasUserSheets()) {
        this.getSheets().forEach((sheet) => this.modelRoot.remove(sheet));
        this.targetMeshes = this.targetMeshes.filter((m) => !isSheet(m));
        this.drawingPlaneMesh = null;
      }
      this.modelRoot.add(entry.object);
      entry.object.updateMatrixWorld(true);
      entry.object.traverse((child) => {
        if (!(child instanceof THREE.Mesh) || !child.geometry ||
            child.name === 'UV_Overlay' || child.name === 'ModelGroundContactShadow' ||
            child.userData?.isHelper || (isSheet(child) && child !== this.drawingPlaneMesh)) return;
        if (!this.targetMeshes.includes(child)) this.targetMeshes.push(child);
        // Removed objects keep their geometry and acceleration trees for Undo.
        if (!(child.geometry as any).boundsTree) {
          try { this.fastRaycaster.updateMeshBVH(child); } catch (_) {}
        }
      });
      this.setActiveSelectedModel(entry.objectId);
    } else {
      const obj = this.modelRoot.getObjectByProperty('uuid', entry.objectId);
      if (obj) {
        this.modelRoot.remove(obj);
        const removedMeshes = new Set<THREE.Object3D>();
        obj.traverse((child) => removedMeshes.add(child));
        this.targetMeshes = this.targetMeshes.filter((m) => !removedMeshes.has(m));
        if (this.activeSelectedModelId === entry.objectId) this.setActiveSelectedModel(null);
      }
    }
    this.notifyModelsChanged();
  }

  this.markDirty();
  this.notifyHistory();
  return true;
}

/**
 * Redo undone stroke, vacuum erase, primitive spawn, or transform operation in exact chronological order
 */
export function redo(this: StudioEngine, layers: Layer[]): boolean {
  if (this.historyRedoStack.length === 0) {
    if (this.redoStack.length > 0) {
      const action = this.redoStack.pop()!;
      this.undoStack.push(action);
      this.notifyHistory();
      return true;
    }
    return this.uvEngine.redo();
  }

  const entry = this.historyRedoStack.pop()!;
  this.historyUndoStack.push(entry);

  if (entry.kind === 'stroke') {
    const action = entry.action;
    if (action.type === 'create') {
      // Redoing a create -> reconstruct meshes
      const isBulk = action.strokes.length >= 250;
      if (isBulk) this.strokePipeline.beginBulkBatch();
      for (const strokeDesc of action.strokes) {
        this.strokePipeline.recreateStrokeFromDescriptor(strokeDesc);
      }
      if (isBulk) this.strokePipeline.flushBulkBatch();
    } else if (action.type === 'erase') {
      // Redoing an erase -> remove meshes again
      for (const desc of action.strokes) {
        this.strokePipeline.removeStrokeById(desc.id);
      }
    }
  } else if (entry.kind === 'stroke-edit') {
    this.applyStrokeEdit(entry.after, entry.before);
  } else if (entry.kind === 'model-material') {
    for (const c of entry.changes) { c.mesh.material = c.after; (Array.isArray(c.after) ? c.after : [c.after]).forEach((m) => { m.needsUpdate = true; }); }
  } else if (entry.kind === 'plane-rotation') {
    this.setDrawingPlaneRotation(entry.after);
  } else if (entry.kind === 'sheet-transform') {
    this.applySheetPose(entry.sheet, entry.after);
  } else if (entry.kind === 'sheet-add') {
    this.attachSheet(entry.sheet);
  } else if (entry.kind === 'sheet-remove') {
    this.detachSheet(entry.sheet);
  } else if (entry.kind === 'transform') {
    this.applyTransformMatrix(entry.forwardMatrix, entry.scope, { layerId: entry.layerId, strokeIds: entry.strokeIds, modelId: entry.modelId });
  } else if (entry.kind === 'guide-remove') {
    this.guideController.dropClosedGuide(entry);
  } else if (entry.kind === 'clay') {
    this.clay?.restoreStrokes(entry.strokes);
  } else if (entry.kind === 'uv') {
    this.uvEngine.redo();
  } else if (entry.kind === 'primitive') {
    if (entry.action === 'delete') {
      const obj = this.modelRoot.getObjectByProperty('uuid', entry.objectId);
      if (obj) {
        this.modelRoot.remove(obj);
        const removedMeshes = new Set<THREE.Object3D>();
        obj.traverse((child) => removedMeshes.add(child));
        this.targetMeshes = this.targetMeshes.filter((m) => !removedMeshes.has(m));
        if (this.activeSelectedModelId === entry.objectId) this.setActiveSelectedModel(null);
      }
      const remainingModels = this.modelRoot.children.filter((c) => c !== this.strokeRoot && c !== this.cutoutRoot);
      if (remainingModels.length === 0) this.setupDefaultDrawingPlane();
    } else {
      // The fallback sheet created after deleting the last model is replaced
      // just as it is when a new primitive is added; user sheets stay intact.
      if (this.drawingPlaneMesh && this.strokes.size === 0 && !this.hasUserSheets()) {
        this.getSheets().forEach((sheet) => this.modelRoot.remove(sheet));
        this.targetMeshes = this.targetMeshes.filter((m) => !isSheet(m));
        this.drawingPlaneMesh = null;
      }
      this.modelRoot.add(entry.object);
      entry.object.updateMatrixWorld(true);
      entry.object.traverse((child) => {
        if (!(child instanceof THREE.Mesh) || !child.geometry ||
            child.name === 'UV_Overlay' || child.name === 'ModelGroundContactShadow' ||
            child.userData?.isHelper || (isSheet(child) && child !== this.drawingPlaneMesh)) return;
        if (!this.targetMeshes.includes(child)) this.targetMeshes.push(child);
        // Removed objects keep their geometry and acceleration trees for Undo.
        if (!(child.geometry as any).boundsTree) {
          try { this.fastRaycaster.updateMeshBVH(child); } catch (_) {}
        }
      });
      this.setActiveSelectedModel(entry.objectId);
    }
    this.notifyModelsChanged();
  }

  this.markDirty();
  this.notifyHistory();
  return true;
}

/** Keeps the live Undo / Redo lists aside, for keepHistory -> reload the drawing -> putHistoryBack. */
export function keepHistory(this: StudioEngine): HistoryCarry {
  return {
    undo: [...this.historyUndoStack],
    redo: [...this.historyRedoStack],
    legacyUndo: [...this.undoStack],
    legacyRedo: [...this.redoStack],
    transformUndo: [...this.transformController.transformUndoStack],
    transformRedo: [...this.transformController.transformRedoStack],
    sheets: this.getSheets(),
    shapes: shapesIn(this.modelRoot),
    onScreen: [...this.modelRoot.children],
  };
}

/** Puts kept Undo / Redo lists back after the drawing was reloaded (see historyCarry.ts). */
export function putHistoryBack(this: StudioEngine, kept: HistoryCarry): void {
  const { undo, redo } = carryHistory(kept, this.getSheets(), shapesIn(this.modelRoot));
  this.historyUndoStack = undo;
  this.historyRedoStack = redo;
  this.undoStack = [...kept.legacyUndo];
  this.redoStack = [...kept.legacyRedo];
  this.transformController.transformUndoStack.splice(0, Infinity, ...kept.transformUndo);
  this.transformController.transformRedoStack.splice(0, Infinity, ...kept.transformRedo);
  this.notifyHistory();
}

export function notifyHistory(this: StudioEngine): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('zd:strokes-changed'));
  }
  if (this.onHistoryChange) {
    const canUndo = (this.historyUndoStack?.length || 0) > 0 || (this.undoStack?.length || 0) > 0 || (this.transformUndoStack?.length || 0) > 0;
    const canRedo = (this.historyRedoStack?.length || 0) > 0 || (this.redoStack?.length || 0) > 0;
    this.onHistoryChange(canUndo, canRedo);
  }
  this.onAutoSaveTrigger?.('history');
}

/**
 * Simplifies dense stroke vertices using RDP 3D curve decimation & smooth Bishop frame spline recalculation
 */
export function decimateCurves(
  this: StudioEngine,
  tolerance: number = 0.006,
  scope: 'layer' | 'all' = 'layer'
): { before: number; after: number } {
  const previous = Array.from(this.strokes.values())
    .filter(({ descriptor }) => scope === 'all' || descriptor.layerId === this.activeLayerId)
    .map(({ descriptor }) => this.cloneStrokeDescriptor(descriptor));
  const stats = this.liquifyEngine.decimateStrokes(
    this.strokes,
    tolerance,
    scope === 'layer' ? this.activeLayerId : undefined
  );
  this.recordStrokeEdit(previous, previous.map((desc) => this.strokes.get(desc.id)!.descriptor));
  return stats;
}

export function cloneStrokePoint(this: StudioEngine, point: StrokePoint): StrokePoint {
  return {
    ...point,
    position: point.position.clone(),
    normal: point.normal.clone(),
    tangent: point.tangent?.clone(),
    binormal: point.binormal?.clone(),
    uv: point.uv?.clone(),
  };
}

export function cloneStrokeDescriptor(this: StudioEngine, desc: StrokeDescriptor): StrokeDescriptor {
  return { ...desc, settings: { ...desc.settings }, points: desc.points.map((p) => this.cloneStrokePoint(p)) };
}

export function recordStrokeEdit(this: StudioEngine, before: StrokeDescriptor[], after: StrokeDescriptor[]): void {
  const changed = after.filter((desc) => {
    const original = before.find((item) => item.id === desc.id);
    return original && (original.points.length !== desc.points.length || desc.points.some((p, i) =>
      !p.position.equals(original.points[i].position) || !p.normal.equals(original.points[i].normal)));
  });
  if (changed.length === 0) return;
  const ids = new Set(changed.map((desc) => desc.id));
  this.historyUndoStack.push({
    kind: 'stroke-edit',
    before: before.filter((desc) => ids.has(desc.id)).map((desc) => this.cloneStrokeDescriptor(desc)),
    after: changed.map((desc) => this.cloneStrokeDescriptor(desc)),
    timestamp: Date.now(),
  });
  this.historyRedoStack = [];
  this.redoStack = [];
  this.markDirty();
  this.notifyHistory();
}

/**
 * Puts the scene into the `target` state of an edit step. Lines in `other` that `target` does not
 * have are removed (pieces cut by the partial eraser), lines already there are rebuilt, and lines
 * that are gone are made again.
 */
export function applyStrokeEdit(this: StudioEngine, target: StrokeDescriptor[], other: StrokeDescriptor[]): void {
  const keep = new Set(target.map((d) => d.id));
  for (const desc of other) {
    if (!keep.has(desc.id)) this.strokePipeline.removeStrokeById(desc.id);
  }
  for (const desc of target) {
    if (!this.strokes.has(desc.id)) this.strokePipeline.addStrokeFromDescriptor(this.cloneStrokeDescriptor(desc));
  }
  this.restoreEditedStrokes(target);
  this.markDirty();
}

export function restoreEditedStrokes(this: StudioEngine, descriptors: StrokeDescriptor[]): void {
  for (const desc of descriptors) {
    const existing = this.strokes.get(desc.id);
    if (!existing) continue;
    if (existing.batchId) {
      this.strokePipeline.batchManager.unbatchStroke(desc.id);
    }
    const restored = this.cloneStrokeDescriptor(desc);
    const before = existing.descriptor.settings;
    if (looksDiffer(before, restored.settings)) {
      // Colour, size, see-through or material changed (a change to picked lines, or its Undo / Redo): the line needs a new material, not only a new shape.
      this.strokePipeline.removeStrokeById(desc.id);
      this.strokePipeline.addStrokeFromDescriptor(restored);
      continue;
    }
    if (isBotanical(restored.settings)) {
      // A plant line has no tube: its plants are grown again (Snap to ground and its Undo / Redo).
      existing.meshes.forEach((mesh) => regrowBotanical(mesh, restored.points, restored.settings, desc.id));
      existing.descriptor = restored;
      continue;
    }
    existing.meshes.forEach((mesh) => {
      const geometry = this.beadGenerator.generateGeometry(restored.points, restored.settings, this.targetMeshes);
      mesh.geometry.dispose();
      mesh.geometry = geometry;
    });
    existing.descriptor = restored;
  }
  this.refreshSelectionHighlight();
}

/**
 * Gives the picked lines a new colour, size, see-through value or look (material, finish, pattern), as one Undo step.
 * A new brush (Brush menu) also gives them its tip shape. Lines that already have the value are left alone. Returns how many lines changed.
 */
export function restyleSelectedStrokes(this: StudioEngine, patch: { color?: string; solidColor?: string; size?: number; opacity?: number; look?: LineLook }): number {
  const before: StrokeDescriptor[] = [];
  const after: StrokeDescriptor[] = [];
  const lookKeys = patch.look ? (Object.keys(patch.look) as (keyof LineLook)[]) : [];
  for (const id of this.getSelectedStrokeIds()) {
    const entry = this.strokes.get(id);
    if (!entry) continue;
    const next = this.cloneStrokeDescriptor(entry.descriptor);
    if (patch.color !== undefined) {
      next.settings.color = patch.color;
      if (next.settings.solidColor !== undefined || patch.solidColor !== undefined) next.settings.solidColor = patch.solidColor ?? patch.color;
    }
    if (patch.size !== undefined) next.settings.size = patch.size;
    if (patch.opacity !== undefined) next.settings.opacity = patch.opacity;
    for (const key of lookKeys) {
      // rocketMaterial only means something on tip-shape (PaperRockets) lines.
      if (key === 'rocketMaterial' && !next.settings.rocketShape) continue;
      (next.settings as unknown as Record<string, unknown>)[key] = patch.look![key];
    }
    // A new matcap picture: drop the old loaded texture so the line loads the new one (as when a project opens).
    if (lookKeys.includes('matcapUrl') && next.settings.matcapUrl !== entry.descriptor.settings.matcapUrl) delete next.settings.matcapTexture;
    if (!looksDiffer(entry.descriptor.settings, next.settings)) continue;
    before.push(this.cloneStrokeDescriptor(entry.descriptor));
    after.push(next);
  }
  if (after.length === 0) return 0;
  this.restoreEditedStrokes(after);
  this.historyUndoStack.push({ kind: 'stroke-edit', before, after: after.map((d) => this.cloneStrokeDescriptor(d)), timestamp: Date.now() });
  this.historyRedoStack = [];
  this.redoStack = [];
  this.onAutoSaveTrigger?.('strokes_restyled');
  this.markDirty();
  this.notifyHistory();
  return after.length;
}
