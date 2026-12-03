// Part of StudioEngine, moved out of studioEngine.ts to keep that file small.
// Each function runs as an engine method: studioEngine.ts calls it with .call(this, ...).
// StudioEngine is a value import here: getEffectiveLayerState and syncLayers call its static effectiveState().
import { StudioEngine } from './studioEngine';
import * as THREE from 'three';
import { Layer, LayerBlendMode } from '../types';
import { applyActiveLook } from './sheets';
import { syncInsectLayer } from './insectStrokes';

/**
 * Sets the active layer for subsequent strokes
 */
export function setActiveLayer(this: StudioEngine, layerId: string, opacity: number = 1.0): void {
  const changed = this.activeLayerId !== layerId;
  this.activeLayerId = layerId;
  this.activeLayerOpacity = opacity;
  this.uvEngine?.setActiveLayer(layerId);
  if (changed) this.notifySelectionTargetChanged();
}

export function getActiveLayerId(this: StudioEngine): string {
  return this.activeLayerId;
}

/**
 * What a layer really looks like once its parent groups are counted: hidden or locked if any
 * parent is, opacity multiplied down the tree. Every new, pasted, restored, undone or redone
 * stroke uses this, so it matches strokes already on the layer.
 */
export function getEffectiveLayerState(this: StudioEngine, layerId: string, layers: Layer[] = this.currentLayers): { visible: boolean; opacity: number; locked: boolean; blendMode: LayerBlendMode } {
  const layer = layers.find((l) => l.id === layerId);
  if (!layer) return { visible: true, opacity: 1, locked: false, blendMode: 'normal' };
  return StudioEngine.effectiveState(layer, new Map(layers.map((l) => [l.id, l])));
}

/**
 * Re-renders all layers with recursive hierarchy inheritance for opacity, visibility, and GPU blend mode
 */
export function syncLayers(this: StudioEngine, layers: Layer[]): void {
  this.currentLayers = [...layers];
  // Layer names appear in the selection label.
  this.notifySelectionTargetChanged();
  const layerMap = new Map(layers.map((l) => [l.id, l]));

  const getEffectiveState = (layer: Layer) => StudioEngine.effectiveState(layer, layerMap);

  // 1. Update batch chunks in O(chunks)
  this.strokePipeline.batchManager.syncLayerStates(
    (layerId) => {
      const layer = layerMap.get(layerId);
      return layer ? getEffectiveState(layer) : null;
    },
    (settings, stickAndAirDraw, opacity, blendMode) =>
      this.materialCache.getStrokeMaterial(settings, stickAndAirDraw, opacity, blendMode)
  );

  // 2. Update standalone (unbatched) stroke meshes
  this.strokes.forEach(({ descriptor, meshes }) => {
    if (meshes.length === 0) return;
    const layer = layerMap.get(descriptor.layerId);
    if (layer) {
      const state = getEffectiveState(layer);
      const mat = this.materialCache.getStrokeMaterial(
        descriptor.settings,
        true,
        state.opacity,
        state.blendMode
      );
      meshes.forEach((m) => {
        m.visible = state.visible;
        if (m.userData.insect) { syncInsectLayer(m, state.opacity); return; }
        m.material = mat;
      });
    }
  });

  // Run GPU-accelerated layer compositor for UV textures
  if (this.uvEngine) {
    this.uvEngine.compositeLayers(layers);
  }
}

/**
 * Merges top layer into the layer below it across 3D strokes and GPU UV canvas
 */
export function mergeLayerDown(this: StudioEngine, topLayerId: string, bottomLayerId: string, topOpacity: number, topBlendMode: LayerBlendMode = 'normal'): void {
  // Re-assign strokes belonging to top layer to bottom layer
  this.strokes.forEach(({ descriptor }) => {
    if (descriptor.layerId === topLayerId) {
      descriptor.layerId = bottomLayerId;
    }
  });

  // Merge UV painting textures
  if (this.uvEngine) {
    this.uvEngine.mergeLayerDown(topLayerId, bottomLayerId, topOpacity, topBlendMode);
  }
}

/**
 * Clear all strokes
 */
export function clearAllStrokes(this: StudioEngine): void {
  this.strokePipeline.clearAllStrokes();

  // Reset history stacks
  this.undoStack = [];
  this.redoStack = [];
  this.transformController.clearHistory();
  this.historyUndoStack = [];
  this.historyRedoStack = [];

  if (this.uvEngine) {
    this.uvEngine.clearCanvas();
    this.uvEngine.resetHistory();
  }

  this.notifyHistory();
  this.markDirty();
}

/**
 * Resize the built-in drawing canvas without recreating it. Scaling the
 * surface preserves any existing surface-attached artwork and avoids a
 * destructive canvas reset when a creator changes format.
 */
export function setDrawingCanvasSize(this: StudioEngine, width: number, height: number): void {
  const plane = this.drawingPlaneMesh || this.setupDefaultDrawingPlane();
  const geometry = plane.geometry as THREE.PlaneGeometry;
  const baseWidth = Number(geometry.parameters?.width) || 2.7;
  const baseHeight = Number(geometry.parameters?.height) || 3.6;
  const safeWidth = THREE.MathUtils.clamp(width, 1, 8);
  const safeHeight = THREE.MathUtils.clamp(height, 1, 8);

  plane.scale.set(safeWidth / baseWidth, safeHeight / baseHeight, 1);
  plane.position.y = -1.2 + safeHeight / 2;
  plane.updateMatrixWorld(true);
  plane.userData.canvasSize = { width: safeWidth, height: safeHeight };

  if (this.modelMetadata) {
    this.modelMetadata.dimensions.set(safeWidth, safeHeight, 0.01);
    this.onMetadataUpdate?.(this.modelMetadata);
  }
  this.notifyModelsChanged();
  this.markDirty();
}

/** Set the visibility of the physical drawing surface, from clear to opaque. */
export function setDrawingCanvasOpacity(this: StudioEngine, opacity: number): void {
  const plane = this.drawingPlaneMesh || this.setupDefaultDrawingPlane();
  const safeOpacity = THREE.MathUtils.clamp(opacity, 0, 1);
  if (plane.userData.pictureTexture) { this.setActiveSheetPictureOpacity(safeOpacity); return; }
  plane.userData.canvasOpacity = safeOpacity;
  if (plane.userData.planeAppearance === 'grid') { this.markDirty(); return; }
  const materials = Array.isArray(plane.material) ? plane.material : [plane.material];
  materials.forEach((material) => {
    if (!material) return;
    material.transparent = safeOpacity < 0.999;
    material.opacity = safeOpacity;
    material.depthWrite = safeOpacity >= 0.999;
    material.needsUpdate = true;
  });
  plane.traverse((child) => {
    if (!(child instanceof THREE.LineSegments) || child.name !== 'DrawingPlaneWireframe') return;
    const material = child.material as THREE.LineBasicMaterial;
    material.transparent = safeOpacity < 0.999;
    material.opacity = Math.min(0.4, safeOpacity * 0.4);
    material.needsUpdate = true;
  });
  plane.userData.canvasOpacity = safeOpacity;
  this.markDirty();
}

/** Update the drawing surface color immediately without rebuilding the plane. */
export function setDrawingCanvasColor(this: StudioEngine, color: string): void {
  const plane = this.drawingPlaneMesh || this.setupDefaultDrawingPlane();
  const safeColor = /^#[0-9a-f]{6}$/i.test(color) ? color : '#ffffff';
  plane.userData.canvasColor = safeColor;
  if (plane.userData.planeAppearance === 'grid' || plane.userData.pictureTexture) { this.markDirty(); return; }
  const materials = Array.isArray(plane.material) ? plane.material : [plane.material];
  materials.forEach((material) => {
    if (!(material instanceof THREE.MeshStandardMaterial)) return;
    material.color.set(safeColor);
    material.needsUpdate = true;
  });
  plane.userData.canvasColor = safeColor;
  this.markDirty();
}

/** A visual guide over the same raycast surface; paint and stroke data stay intact. */
export function setDrawingPlaneAppearance(this: StudioEngine, appearance: 'grid' | 'paper'): void {
  const plane = this.drawingPlaneMesh || this.setupDefaultDrawingPlane();
  // Grid mode: the edge matches the inner grid lines so the plane reads as almost seamless.
  applyActiveLook(plane, appearance);
  window.dispatchEvent(new CustomEvent('zd:plane-appearance', { detail: appearance }));
  this.markDirty();
}

/**
 * Delete strokes belonging to a specific layer
 */
export function deleteLayerStrokes(this: StudioEngine, layerId: string): void {
  this.strokePipeline.deleteLayerStrokes(layerId);
}

/**
 * Recalculates and smooths mesh normals across stroke geometries and 3D model meshes
 */
export function recalculateMeshNormals(this: StudioEngine, layerId?: string): number {
  return this.strokePipeline.recalculateMeshNormals(layerId);
}
