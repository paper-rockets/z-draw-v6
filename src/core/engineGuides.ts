// Part of StudioEngine, moved out of studioEngine.ts to keep that file small.
// Each function runs as an engine method: studioEngine.ts calls it with .call(this, ...).
import type { StudioEngine } from './studioEngine';
import * as THREE from 'three';
import { Guide3D, BentGuideConfig, LoftSurfaceConfig, ActiveGuideReference, CollisionGuideMeshConfig, ScaffoldProxyType } from '../types';
import { ScaffoldingEngine } from './scaffoldingEngine';

export function updateGuide(this: StudioEngine, guide: Guide3D | null): void {
  if (!guide || guide.opacity <= 0) {
    if (this.guideHelperMesh) {
      this.guideHelperMesh.visible = false;
    }
    return;
  }

  if (!this.guideHelperMesh) {
    const geom = new THREE.PlaneGeometry(3, 3, 10, 10);
    const mat = new THREE.MeshBasicMaterial({
      color: 0xa1a1aa,
      wireframe: true,
      transparent: true,
      opacity: guide.opacity,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.guideHelperMesh = new THREE.Mesh(geom, mat);
    this.helperRoot.add(this.guideHelperMesh);
  }

  this.guideHelperMesh.visible = guide.opacity > 0;
  (this.guideHelperMesh.material as THREE.MeshBasicMaterial).opacity = guide.opacity;

  if (guide.originPoint) {
    this.guideHelperMesh.position.set(guide.originPoint.x, guide.originPoint.y, guide.originPoint.z);
  }
  if (guide.rotation) {
    this.guideHelperMesh.rotation.set(guide.rotation.x, guide.rotation.y, guide.rotation.z);
  }
}

/**
 * Updates arbitrary 3D mirror plane equation P' = P - 2((P - P0) . n)n
 */
export function setCustomMirrorPlane(
  this: StudioEngine,
  origin: { x: number; y: number; z: number },
  normal: { x: number; y: number; z: number },
  enabled: boolean
): void {
  this.guideController.setCustomMirrorPlane(origin, normal, enabled);
}

export function toggleCustomMirrorPlane(this: StudioEngine, enabled: boolean): void {
  this.guideController.toggleCustomMirrorPlane(enabled);
}

/**
 * Returns camera normal and target for mirror alignment
 */
export function getCameraOrientationForMirror(this: StudioEngine): {
  target: { x: number; y: number; z: number };
  normal: { x: number; y: number; z: number };
  rotation: { x: number; y: number; z: number };
} {
  return this.guideController.getCameraOrientationForMirror();
}

/**
 * Creates preset curved manifold scaffold guide
 */
export function createPresetBentGuide(
  this: StudioEngine,
  preset: 'wave' | 'arch' | 'spiral' | 'saddle',
  width: number = 0.35,
  opacity: number = 0.5
): BentGuideConfig {
  return this.guideController.createPresetBentGuide(preset, width, opacity);
}

/**
 * Creates swept manifold guide from the last drawn curve in the active layer
 */
export function createBentGuideFromSelectedStroke(
  this: StudioEngine,
  width: number = 0.35,
  opacity: number = 0.5
): BentGuideConfig | null {
  return this.guideController.createBentGuideFromSelectedStroke(width, opacity);
}

export function removeBentGuide(this: StudioEngine, id: string): void {
  this.guideController.removeBentGuide(id);
}

export function updateBentGuideParameters(this: StudioEngine, id: string, params: Partial<BentGuideConfig>): BentGuideConfig | null {
  return this.guideController.updateBentGuideParameters(id, params);
}

export function toggleBentGuideVisibility(this: StudioEngine, id: string, visible: boolean): void {
  this.guideController.toggleBentGuideVisibility(id, visible);
}

export function getBentGuides(this: StudioEngine): BentGuideConfig[] {
  return this.guideController.getBentGuides();
}

export function getActiveLayerCurves(this: StudioEngine): { id: string; name: string; points: THREE.Vector3[] }[] {
  return this.guideController.getActiveLayerCurves();
}

export function createLoftedSurface(
  this: StudioEngine,
  id: string,
  name: string,
  curves: THREE.Vector3[][],
  options: {
    tension?: number;
    divisionsU?: number;
    divisionsV?: number;
    opacity?: number;
    color?: string | number;
    finish?: string;
    wireframe?: boolean;
  } = {}
): LoftSurfaceConfig | null {
  return this.guideController.createLoftedSurface(id, name, curves, options);
}

export function getLoftedSurfaces(this: StudioEngine): LoftSurfaceConfig[] {
  return this.guideController.getLoftedSurfaces();
}

export function removeLoftedSurface(this: StudioEngine, id: string): void {
  this.guideController.removeLoftedSurface(id);
}

export function toggleLoftedSurfaceVisibility(this: StudioEngine, id: string, visible: boolean): void {
  this.guideController.toggleLoftedSurfaceVisibility(id, visible);
}

export function bakeLoftedSurfaceToModel(this: StudioEngine, id: string, name: string): THREE.Mesh | null {
  return this.guideController.bakeLoftedSurfaceToModel(id, name);
}

export function decimateActiveLayerCurves(this: StudioEngine, epsilon: number, _preserveTopology?: boolean): any {
  return this.decimateCurves(epsilon, 'layer');
}

export function getActiveGuide(this: StudioEngine): ActiveGuideReference | null {
  return this.guideController.getActiveGuide();
}

export function setActiveGuide(this: StudioEngine, guide: ActiveGuideReference | null): void {
  this.guideController.setActiveGuide(guide);
}

export function subscribeActiveGuideChange(this: StudioEngine, cb: (guide: ActiveGuideReference | null) => void): () => void {
  return this.guideController.subscribeActiveGuideChange(cb);
}

export function getActiveGuideMesh(this: StudioEngine): THREE.Object3D | null {
  return this.guideController.getActiveGuideMesh();
}

export function removeActiveGuide(this: StudioEngine): void {
  this.guideController.removeActiveGuide();
}

export function getScaffoldingEngine(this: StudioEngine): ScaffoldingEngine {
  return this.guideController.getScaffoldingEngine();
}

export function createProxyScaffold(this: StudioEngine, type: ScaffoldProxyType, name?: string): CollisionGuideMeshConfig {
  return this.guideController.createProxyScaffold(type, name);
}

export function loadCollisionMeshFromObject(this: StudioEngine, object: THREE.Object3D, name: string = 'Collision Guide'): CollisionGuideMeshConfig {
  return this.guideController.loadCollisionMeshFromObject(object, name);
}

export function removeScaffold(this: StudioEngine, id: string): void {
  this.guideController.removeScaffold(id);
}

export function updateScaffold(this: StudioEngine, id: string, updates: Partial<CollisionGuideMeshConfig>): CollisionGuideMeshConfig | null {
  return this.guideController.updateScaffold(id, updates);
}

export function getScaffolds(this: StudioEngine): CollisionGuideMeshConfig[] {
  return this.guideController.getScaffolds();
}

/**
 * Imports a reference 2D image into 3D stage space as a billboard plane
 */
export function importImageBillboardToStage(this: StudioEngine, imageUrl: string, name: string = 'Reference Image'): void {
  const textureLoader = new THREE.TextureLoader();
  textureLoader.load(imageUrl, (texture) => {
    texture.colorSpace = THREE.SRGBColorSpace;
    const aspect = texture.image.width / Math.max(1, texture.image.height);
    const height = 1.6;
    const width = height * aspect;

    const geometry = new THREE.PlaneGeometry(width, height);
    const material = new THREE.MeshBasicMaterial({
      map: texture,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
    });

    const planeMesh = new THREE.Mesh(geometry, material);
    planeMesh.name = name;
    planeMesh.renderOrder = 2;

    // Position in front of camera at target distance
    const camPos = new THREE.Vector3();
    this.camera.getWorldPosition(camPos);
    const lookDir = new THREE.Vector3();
    this.camera.getWorldDirection(lookDir);

    planeMesh.position.copy(this.cameraTarget).addScaledVector(lookDir, -0.2);
    planeMesh.quaternion.copy(this.camera.quaternion);

    this.modelRoot.add(planeMesh);
    this.targetMeshes.push(planeMesh);

    // Compute BVH for raycasting contact
    try {
      this.fastRaycaster.updateMeshBVH(planeMesh);
    } catch (_) {}
  });
}

/**
 * Toggles mesh collider guide state for shrink-wrap projection
 */
export function toggleMeshGuideCollider(this: StudioEngine, meshId: string, isCollider: boolean): void {
  this.modelRoot.traverse((child) => {
    if (child instanceof THREE.Mesh && (child.uuid === meshId || child.name === meshId)) {
      if (isCollider) {
        this.guideColliderMeshes.set(meshId, child);
        try {
          this.fastRaycaster.updateMeshBVH(child);
        } catch (_) {}
      } else {
        this.guideColliderMeshes.delete(meshId);
      }
    }
  });
}

export async function startWebXRSession(this: StudioEngine): Promise<boolean> {
  return this.xrEngine.startWebXRSession();
}

export function stopWebXRSession(this: StudioEngine): void {
  this.xrEngine.stopWebXRSession();
}

export function enableSimulatedARMode(this: StudioEngine, enabled: boolean): void {
  this.xrEngine.enableSimulatedARMode(enabled);
}

export function setARSceneElevation(this: StudioEngine, elevation: number): void {
  this.xrEngine.setARSceneElevation(elevation);
}
