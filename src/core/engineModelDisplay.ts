// Part of StudioEngine, moved out of studioEngine.ts to keep that file small.
// Each function runs as an engine method: studioEngine.ts calls it with .call(this, ...).
import type { StudioEngine } from './studioEngine';
import * as THREE from 'three';
import { ModelDisplayMode } from '../types';
import { MaterialCache } from './materialCache';
import { isSheet } from './sheets';

export function toggleWireframe(this: StudioEngine, show: boolean): void {
  this.targetMeshes.forEach((mesh) => {
    if (Array.isArray(mesh.material)) {
      mesh.material.forEach((m) => {
        if ('wireframe' in m) {
          (m as THREE.MeshStandardMaterial).wireframe = show;
        }
      });
    } else if (mesh.material && 'wireframe' in mesh.material) {
      (mesh.material as THREE.MeshStandardMaterial).wireframe = show;
    }
  });
}

export function setModelDisplayMode(this: StudioEngine, mode: ModelDisplayMode): void {
  if (!mode) return;
  this.modelDisplayMode = mode;
  const isLight = this.currentStudioTheme === 'light';
  this.targetMeshes.forEach((mesh) => {
    if (mesh.name === 'DrawingPlaneCanvas' || mesh === this.drawingPlaneMesh || mesh.userData?.isDrawingPlane) {
      return;
    }
    if (mode === 'clay') {
      if (!mesh.userData.originalMaterial) {
        mesh.userData.originalMaterial = mesh.material;
      }
      const clayMat = new THREE.MeshStandardMaterial({
        color: isLight ? 0xdedad2 : 0xd0c9be,
        roughness: 0.78,
        metalness: 0.02,
        side: THREE.DoubleSide,
      });
      MaterialCache.configureModelMaterial(clayMat);
      mesh.material = clayMat;
    } else {
      if (mesh.userData.originalMaterial) {
        mesh.material = mesh.userData.originalMaterial;
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        mats.forEach((m) => {
          if (m) {
            const isTrulyAlpha = m.opacity !== undefined && m.opacity < 0.999;
            m.transparent = isTrulyAlpha;
            m.depthWrite = true;
            m.depthTest = true;
            MaterialCache.configureModelMaterial(m);
          }
        });
      }
    }
  });
  this.markDirty();
}

/**
 * Directly skins the loaded 3D model with a custom ShaderMaterial or MatCap material
 */
export function setModelCustomMaterial(this: StudioEngine, material: THREE.Material): void {
  // Owner 2026-11-20: a material is for models only, never the drawing sheet, and Undo takes it back.
  const changes: { mesh: THREE.Mesh; before: THREE.Material | THREE.Material[]; after: THREE.Material | THREE.Material[] }[] = [];
  MaterialCache.configureModelMaterial(material);
  this.targetMeshes.forEach((mesh) => {
    const sheetLike: boolean = isSheet(mesh as THREE.Object3D) ? true : false;
    if (sheetLike || mesh.name === 'DrawingPlaneCanvas' || mesh === this.drawingPlaneMesh) return;
    if (!mesh.userData.originalMaterial) {
      mesh.userData.originalMaterial = mesh.material;
    }
    changes.push({ mesh, before: mesh.material, after: material });
    mesh.material = material;
    mesh.material.needsUpdate = true;
  });
  if (changes.length === 0) return;
  this.historyUndoStack.push({ kind: 'model-material', changes, timestamp: Date.now() });
  this.historyRedoStack = [];
  this.markDirty();
  this.notifyHistory();
}

export function setModelOpacity(this: StudioEngine, opacity: number): void {
  this.modelOpacity = opacity;
  this.targetMeshes.forEach((mesh) => {
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    mats.forEach((m) => {
      if (m) {
        m.transparent = opacity < 0.999;
        m.opacity = opacity;
        m.needsUpdate = true;
      }
    });
  });
}

export function setModelWireframeOpacity(this: StudioEngine, opacity: number): void {
  this.modelWireframeOpacity = opacity;
  this.targetMeshes.forEach((mesh) => {
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    mats.forEach((m) => {
      if (m && 'wireframe' in m) {
        (m as any).wireframe = opacity > 0.05;
        m.needsUpdate = true;
      }
    });
  });
}

export function toggleModelVisibility(this: StudioEngine, visible?: boolean): boolean {
  this.isModelVisible = visible !== undefined ? visible : !this.isModelVisible;
  this.modelRoot.children.forEach((child) => {
    if (child.name !== 'DrawingPlaneCanvas' && child !== this.strokeRoot && child !== this.cutoutRoot) {
      child.visible = this.isModelVisible;
    }
  });
  this.targetMeshes.forEach((mesh) => {
    if (mesh.name !== 'DrawingPlaneCanvas') {
      mesh.visible = this.isModelVisible;
    }
  });
  return this.isModelVisible;
}

/**
 * Clones the currently active 3D model with an offset in the scene,
 * cloning its materials and computing raycast acceleration trees.
 */
export function cloneModel(this: StudioEngine, offset: THREE.Vector3 = new THREE.Vector3(1.5, 0, 0)): THREE.Object3D | null {
  // Find either selected model or first loaded model in modelRoot
  let activeModel = this.activeSelectedModelId
    ? this.modelRoot.children.find((c) => c.uuid === this.activeSelectedModelId && c !== this.strokeRoot && c !== this.cutoutRoot)
    : null;
  if (!activeModel) {
    activeModel = this.modelRoot.children.find(
      (c) => c !== this.strokeRoot && c !== this.cutoutRoot && c.name !== 'DrawingPlaneCanvas'
    ) || this.modelRoot.children.find((c) => c !== this.strokeRoot && c !== this.cutoutRoot);
  }
  if (!activeModel) return null;

  const cloned = activeModel.clone(true);
  const existingModelsCount = this.modelRoot.children.filter(
    (c) => c !== this.strokeRoot && c !== this.cutoutRoot && c.name !== 'DrawingPlaneCanvas'
  ).length;
  cloned.name = `${activeModel.name || '3D Model'} (Copy ${existingModelsCount + 1})`;
  cloned.position.add(offset);
  this.modelRoot.add(cloned);

  cloned.traverse((child) => {
    if (child instanceof THREE.Mesh && child.geometry) {
      this.targetMeshes.push(child);
      if (child.material) {
        child.material = Array.isArray(child.material)
          ? child.material.map((m) => m.clone())
          : child.material.clone();
        child.userData.originalMaterial = child.material;
      }
      try {
        this.fastRaycaster.updateMeshBVH(child);
      } catch (_) {}
    }
  });

  this.modelMetadata.meshCount = this.targetMeshes.length;
  if (this.onMetadataUpdate) {
    this.onMetadataUpdate(this.modelMetadata);
  }

  this.historyUndoStack.push({
    kind: 'primitive',
    action: 'create',
    objectId: cloned.uuid,
    object: cloned,
    timestamp: Date.now(),
  });
  this.historyRedoStack = [];

  this.setActiveSelectedModel(cloned.uuid);
  this.notifyModelsChanged();
  this.notifyHistory();
  this.markDirty();
  return cloned;
}

export function centerModelToOrigin(this: StudioEngine): void {
  this.targetPosition.set(0, 0, 0);
  this.targetSpherical.radius = 5.2;
}
