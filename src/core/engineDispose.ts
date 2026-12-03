// Part of StudioEngine, moved out of studioEngine.ts to keep that file small.
// Each function runs as an engine method: studioEngine.ts calls it with .call(this, ...).
import type { StudioEngine } from './studioEngine';
import * as THREE from 'three';

/**
 * Full teardown. Releases every GPU resource, listener and global this engine
 * installed so a remount (or a React StrictMode double-mount in development)
 * cannot leak a WebGL context, render targets or scene graph memory.
 */
export function dispose(this: StudioEngine): void {
  this.dropShadow?.dispose();
  this.dropShadow = null;
  if (this.animationFrameId !== null) {
    cancelAnimationFrame(this.animationFrameId);
    this.animationFrameId = null;
  }
  if (this.resizeRafId !== null) {
    cancelAnimationFrame(this.resizeRafId);
    this.resizeRafId = null;
  }

  // 1. Listeners
  window.removeEventListener('resize', this.handleWindowResize);
  window.removeEventListener('scroll', this.handleWindowScroll, true);
  if (this.renderer.domElement) {
    this.renderer.domElement.removeEventListener('webglcontextlost', this.handleContextLost);
    this.renderer.domElement.removeEventListener('webglcontextrestored', this.handleContextRestored);
  }

  // 2. Callbacks - drop React references so a stale engine cannot call setState.
  this.onFpsUpdate = undefined;
  this.onMetadataUpdate = undefined;
  this.onHistoryChange = undefined;
  this.onViewChange = undefined;
  this.onGPUInfoUpdate = undefined;
  this.onCameraChange = undefined;
  this.onAutoSaveTrigger = undefined;
  this.onShapeSnapped = undefined;
  this.onDNAInjected = undefined;
  this.onModelsChanged = undefined;
  this.onProjectionChange = undefined;

  // 3. Sub-engines
  try { this.postEngine?.dispose(); } catch (_) {}
  try { this.progressiveRayTracer?.dispose(); } catch (_) {}
  try { this.uvEngine.dispose(); } catch (_) {}
  try { (this.skyEngine as any)?.dispose?.(); } catch (_) {}
  try { (this.loftEngine as any)?.dispose?.(); } catch (_) {}
  try { (this.scaffoldingEngine as any)?.dispose?.(); } catch (_) {}
  try { this.liveCamera?.dispose(); } catch (_) {}
  try { this.xrEngine?.dispose(); } catch (_) {}
  try { this.dracoLoader?.dispose(); } catch (_) {}
  this.dracoLoader = null;

  if (this.gpuActiveQuery) {
    try {
      const gl = this.renderer.getContext();
      if (typeof WebGL2RenderingContext !== 'undefined' && gl instanceof WebGL2RenderingContext) {
        gl.deleteQuery(this.gpuActiveQuery);
      }
    } catch (_) {}
    this.gpuActiveQuery = null;
  }

  // 4. Scene graph geometry, materials and textures
  this.disposeSceneGraph();

  if (this.generatedEnvTexture) {
    this.generatedEnvTexture.dispose();
    this.generatedEnvTexture = null;
  }
  this.scene.environment = null;

  this.materialCache.clear();

  // 5. Bookkeeping collections
  this.strokes?.clear?.();
  this.guideColliderMeshes?.clear?.();
  if (this.undoStack) this.undoStack.length = 0;
  if (this.redoStack) this.redoStack.length = 0;
  if (this.transformController) {
    this.transformController.clearHistory();
  }
  if (this.strokePipeline) {
    if (this.strokePipeline.activePoints) this.strokePipeline.activePoints.length = 0;
    if (this.strokePipeline.activeStrokeMeshes) this.strokePipeline.activeStrokeMeshes.length = 0;
  }
  if (this.targetMeshes) this.targetMeshes.length = 0;
  if (this.raycastTargetScratch) this.raycastTargetScratch.length = 0;
  if (this.intersectScratch) this.intersectScratch.length = 0;

  // 6. Renderer & DOM
  this.renderer.dispose();
  this.renderer.forceContextLoss?.();
  if (this.container && this.renderer.domElement.parentNode === this.container) {
    this.container.removeChild(this.renderer.domElement);
  }

  // 7. Globals installed by the constructor. Only reclaim them if this engine
  // still owns them - during a StrictMode remount a newer engine may already
  // have taken over, and clearing its bindings would break the live viewport.
  if (typeof window !== 'undefined') {
    if (window.RayEngine === this.rayEngineApi) delete window.RayEngine;
    this.rayEngineApi = null;
    if ((window as any).__STUDIO_ENGINE__ === this) {
      delete (window as any).__STUDIO_ENGINE__;
    }
  }
}

/**
 * Walks the whole scene and releases every geometry, material and texture.
 * Textures are tracked in a set so shared maps are only disposed once.
 */
export function disposeSceneGraph(this: StudioEngine): void {
  const seenTextures = new Set<THREE.Texture>();

  const disposeMaterial = (mat: THREE.Material): void => {
    const anyMat = mat as any;
    for (const key of Object.keys(anyMat)) {
      const value = anyMat[key];
      if (value && (value as THREE.Texture).isTexture && !seenTextures.has(value)) {
        seenTextures.add(value);
        try { value.dispose(); } catch (_) {}
      }
    }
    try { mat.dispose(); } catch (_) {}
  };

  this.scene.traverse((obj) => {
    const anyObj = obj as any;
    if (anyObj.geometry) {
      try { anyObj.geometry.disposeBoundsTree?.(); } catch (_) {}
      try { anyObj.geometry.dispose(); } catch (_) {}
    }
    if (anyObj.material) {
      if (Array.isArray(anyObj.material)) {
        anyObj.material.forEach(disposeMaterial);
      } else {
        disposeMaterial(anyObj.material);
      }
    }
  });

  this.scene.clear();
}
