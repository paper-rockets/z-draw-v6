// Part of StudioEngine, moved out of studioEngine.ts to keep that file small.
// Each function runs as an engine method: studioEngine.ts calls it with .call(this, ...).
// Clay in the drawing (Project > Clay studio): the pen draws as usual, and each finished
// stroke turns into clay instead of a line.
import type { StudioEngine } from './studioEngine';
import * as THREE from 'three';
import { ClayInScene } from './clay/clayInScene';

export function startClay(this: StudioEngine): ClayInScene {
  if (this.clay) return this.clay;
  const clay = new ClayInScene({
    // The clay is a surface like any model, so "On model" strokes build on top of it.
    addTarget: (mesh) => {
      this.targetMeshes.push(mesh);
      try { this.fastRaycaster.updateMeshBVH(mesh); } catch (_) {}
    },
    removeTarget: (mesh) => { this.targetMeshes = this.targetMeshes.filter((m) => m !== mesh); },
    changed: () => this.markDirty(),
  });
  this.scene.add(clay.group);
  this.clay = clay;
  return clay;
}

/**
 * Ends Clay. With keep, hands back the finished clay model (still to be placed in the drawing);
 * otherwise the clay is thrown away. Clay steps leave Undo either way.
 */
export function stopClay(this: StudioEngine, keep: boolean): THREE.Mesh | null {
  const clay = this.clay;
  if (!clay) return null;
  const mesh = keep ? clay.takeMesh() : null;
  this.scene.remove(clay.group);
  clay.dispose();
  this.clay = null;
  this.historyUndoStack = this.historyUndoStack.filter((e) => e.kind !== 'clay');
  this.historyRedoStack = this.historyRedoStack.filter((e) => e.kind !== 'clay');
  this.notifyHistory();
  this.markDirty();
  return mesh;
}

/** Called as a pen stroke finishes in Clay: swaps the stroke's lines for clay. True when it did. */
export function strokesToClay(this: StudioEngine): boolean {
  const clay = this.clay;
  const batch = this.activeStrokeBatch;
  if (!clay || batch.length === 0) return false;
  for (const desc of batch) this.strokePipeline.removeStrokeById(desc.id);
  const made = clay.addStrokes(batch.map((desc) => ({
    points: desc.points.map((p) => p.position),
    colour: desc.settings.solidColor ?? desc.settings.color,
  })));
  this.activeStrokeBatch = [];
  if (made.length) {
    this.historyUndoStack.push({ kind: 'clay', strokes: made, timestamp: Date.now() });
    this.redoStack = [];
    this.historyRedoStack = [];
  }
  this.notifyHistory();
  return true;
}
