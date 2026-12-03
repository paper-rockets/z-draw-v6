// Part of StudioEngine, moved out of studioEngine.ts to keep that file small.
// Each function runs as an engine method: studioEngine.ts calls it with .call(this, ...).
import type { StudioEngine } from './studioEngine';
import * as THREE from 'three';
import { TransformTargetScope } from '../types';
import { MaterialCache } from './materialCache';
import { isSheet } from './sheets';

/**
 * Sets the 3D model object, configures stencil writing and auto-frames camera
 */
export function setModelObject(
  this: StudioEngine,
  obj: THREE.Object3D,
  name: string,
  modelDef?: any,
  loadMode: 'add' | 'clear' = 'clear'
): void {
  this.ensureBaselineLighting();
  if (!this.skyEnabled) {
    this.applyStudioBackdrop(this.currentStudioTheme);
  }
  const isDrawingPlane = name === 'Drawing Canvas Plane' || obj.name === 'DrawingCanvasPlane' || obj.name === 'DrawingPlaneCanvas';

  if (loadMode === 'clear') {
    this.clearAllStrokes();
    this.clearModel(false, false);
    if (this.uvEngine) {
      this.uvEngine.clearCanvas();
      this.uvEngine.resetHistory();
    }
  } else {
    this.cancelStroke();
  }
  this.activeModelName = name;

  // The Drawing Canvas preset represents the engine's native paint surface.
  // Previously clearModel(true) restored that surface and the preset mesh was
  // then added on top of it, producing severe coplanar z-fighting and a canvas
  // that framed like two stacked models. Keep exactly one authoritative plane.
  if (isDrawingPlane) {
    const plane = this.setupDefaultDrawingPlane(3.6, 2.7);
    plane.visible = true;
    this.targetMeshes = [plane];
    this.targetSpherical.radius = 7.85;
    this.targetSpherical.phi = 1.5303;
    this.targetSpherical.theta = -0.0249;
    this.targetPosition.set(-0.08, 0.42, 0);
    this.cameraSpherical.copy(this.targetSpherical);
    this.updateCameraPosition();
    const shadowMesh = this.helperRoot.getObjectByName('ModelGroundContactShadow');
    if (shadowMesh) shadowMesh.visible = false;
    this.uvEngine.attachToModel(this.modelRoot);
    this.markDirty();

    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('MODEL_LOADED', {
        detail: { name, metadata: this.modelMetadata },
      }));
    }
    this.notifyModelsChanged();
    this.onAutoSaveTrigger?.('model_loaded');
    return;
  }

  // Replace removes the drawing plane. Add only swaps out the EMPTY starter plane: once there are lines,
  // the plane and the lines stay (owner 2026-10-24: adding a model must not wipe the drawing).
  if (loadMode === 'clear' || (this.drawingPlaneMesh && !this.hasUserSheets() && this.strokes.size === 0)) {
    this.getSheets().forEach((sheet) => this.modelRoot.remove(sheet));
    this.targetMeshes = this.targetMeshes.filter((m) => !isSheet(m));
    this.drawingPlaneMesh = null;
  }

  this.modelRoot.add(obj);

  // Apply rotation if defined in model calibration
  if (modelDef && modelDef.rotation) {
    obj.rotation.set(
      THREE.MathUtils.degToRad(modelDef.rotation.x || 0),
      THREE.MathUtils.degToRad(modelDef.rotation.y || 0),
      THREE.MathUtils.degToRad(modelDef.rotation.z || 0)
    );
    obj.updateMatrixWorld(true);
  }

  this.targetMeshes = [];
  let vertexCount = 0;
  let triangleCount = 0;
  let meshCount = 0;

  obj.traverse((child) => {
    if (child instanceof THREE.Mesh && child.geometry) {
      this.targetMeshes.push(child);
      meshCount++;
      const geom = child.geometry;

      // Ensure vertex normals exist for lighting & raycasting
      if (!geom.attributes.normal) {
        geom.computeVertexNormals();
      }
      // Ensure bounding volumes are computed for raycaster intersection tests
      geom.computeBoundingBox();
      geom.computeBoundingSphere();

      // Compute Bounding Volume Hierarchy (BVH) with SAH optimization for fast raycasting
      try {
        this.fastRaycaster.updateMeshBVH(child);
      } catch (e) {
        console.warn('BVH computation notice for mesh:', e);
      }

      vertexCount += geom.attributes.position ? geom.attributes.position.count : 0;
      triangleCount += geom.index
        ? geom.index.count / 3
        : geom.attributes.position
        ? geom.attributes.position.count / 3
        : 0;

      // Verify if valid non-zero vertex colors exist
      let hasValidVertexColors = false;
      if (geom.attributes.color) {
        const colorAttr = geom.attributes.color;
        let maxComponent = 0;
        let sumComponent = 0;
        const sampleCount = Math.min(colorAttr.count, 60);
        for (let i = 0; i < sampleCount; i++) {
          const r = colorAttr.getX(i);
          const g = colorAttr.getY(i);
          const b = colorAttr.getZ(i);
          maxComponent = Math.max(maxComponent, r, g, b);
          sumComponent += r + g + b;
        }
        const avgComponent = sumComponent / (sampleCount * 3);
        if (maxComponent > 0.15 && avgComponent > 0.05) {
          hasValidVertexColors = true;
        }
      }

      const sanitizeMat = (mat: THREE.Material): THREE.Material => {
        let targetMat = mat;
        const isAlphaTransparent =
          mat.transparent ||
          (mat.opacity !== undefined && mat.opacity < 0.999) ||
          (mat as any).alphaTest > 0 ||
          (mat as any).alphaMode === 'BLEND' ||
          (mat as any).alphaMode === 'MASK';

        // Upgrade basic / unlit materials if needed
        if (
          mat instanceof THREE.MeshBasicMaterial ||
          mat instanceof THREE.MeshLambertMaterial ||
          mat instanceof THREE.MeshPhongMaterial
        ) {
          const basicCol = (mat as any).color;
          const hasTex = !!(mat as any).map;
          let resolvedColor = new THREE.Color(0xd8dee9);
          if (basicCol instanceof THREE.Color) {
            if (hasTex) {
              resolvedColor.setHex(0xffffff);
            } else if (basicCol.r > 0.05 || basicCol.g > 0.05 || basicCol.b > 0.05) {
              resolvedColor = basicCol.clone();
            }
          }
          targetMat = new THREE.MeshStandardMaterial({
            color: resolvedColor,
            map: (mat as any).map || null,
            roughness: 0.68,
            metalness: 0.02,
            side: THREE.DoubleSide,
            transparent: isAlphaTransparent,
            opacity: mat.opacity !== undefined ? mat.opacity : 1.0,
            alphaTest: (mat as any).alphaTest || (isAlphaTransparent ? 0.2 : 0),
            depthWrite: true,
          });
        }

        targetMat.side = THREE.DoubleSide;

        if (hasValidVertexColors) {
          targetMat.vertexColors = true;
          if ('color' in targetMat && (targetMat as any).color instanceof THREE.Color) {
            const c = (targetMat as any).color;
            if (c.r < 0.25 && c.g < 0.25 && c.b < 0.25) c.setHex(0xffffff);
          }
        } else {
          targetMat.vertexColors = false;
        }

        if (targetMat instanceof THREE.MeshStandardMaterial || targetMat instanceof THREE.MeshPhysicalMaterial) {
          // Force safe low metalness so models never render as pitch black silhouettes
          targetMat.metalness = 0.05;
          if (targetMat.roughness === undefined || targetMat.roughness < 0.25) {
            targetMat.roughness = 0.55;
          }
          // If base color is dark with a texture map, brighten to pure white so texture is 100% visible
          if (targetMat.map && targetMat.color) {
            if (targetMat.color.r < 0.8 || targetMat.color.g < 0.8 || targetMat.color.b < 0.8) {
              targetMat.color.setHex(0xffffff);
            }
          } else if (!hasValidVertexColors && !targetMat.map && targetMat.color) {
            // Only override if color is pitch black uninitialized (0x000000)
            if (targetMat.color.r === 0 && targetMat.color.g === 0 && targetMat.color.b === 0) {
              targetMat.color.setHex(0xd8dee9);
            }
          }
        }

        if ('map' in targetMat && (targetMat as any).map) {
          (targetMat as any).map.colorSpace = THREE.SRGBColorSpace;
          (targetMat as any).map.needsUpdate = true;
        }
        if ('emissiveMap' in targetMat && (targetMat as any).emissiveMap) {
          (targetMat as any).emissiveMap.colorSpace = THREE.SRGBColorSpace;
          (targetMat as any).emissiveMap.needsUpdate = true;
        }

        // Solid 3D model meshes MUST remain opaque (transparent: false) so they render
        // in the opaque pass and write to the depth buffer before strokes render on top.
        // Only genuinely semi-transparent materials (blended transparency or opacity < 0.999)
        // should use transparency.
        if (isAlphaTransparent || (targetMat.opacity !== undefined && targetMat.opacity < 0.999)) {
          targetMat.transparent = true;
          targetMat.depthWrite = true;
          targetMat.depthTest = true;
          if ((targetMat as any).alphaTest === 0 || (targetMat as any).alphaTest === undefined) {
            (targetMat as any).alphaTest = 0.2;
          }
        } else {
          targetMat.transparent = false;
          targetMat.depthWrite = true;
          targetMat.depthTest = true;
        }

        MaterialCache.configureModelMaterial(targetMat);
        targetMat.needsUpdate = true;
        return targetMat;
      };

      if (Array.isArray(child.material)) {
        child.material = child.material.map(sanitizeMat);
      } else if (child.material) {
        child.material = sanitizeMat(child.material);
      }
      child.userData.originalMaterial = child.material;
    }
  });

  // Auto-center and normalize bounding box scale
  const box = new THREE.Box3().setFromObject(obj);
  const size = new THREE.Vector3();
  box.getSize(size);
  const center = new THREE.Vector3();
  box.getCenter(center);

  const maxDim = Math.max(size.x, size.y, size.z, 0.001);
  // Normalize to standard ~2.6 units studio scale so all brush sizes & offsets align
  const targetScale = 2.6 / maxDim;
  obj.scale.setScalar(targetScale);

  // Ground base on grid (y = -1.2)
  const scaledBox = new THREE.Box3().setFromObject(obj);
  const scaledCenter = new THREE.Vector3();
  scaledBox.getCenter(scaledCenter);

  if (loadMode === 'add') {
    const existingBox = new THREE.Box3();
    this.modelRoot.children.forEach((child) => {
      if (
        child !== this.strokeRoot &&
        child !== this.cutoutRoot &&
        child !== obj &&
        child.name !== 'DrawingPlaneCanvas' &&
        !child.userData?.isDrawingPlane
      ) {
        existingBox.expandByObject(child);
      }
    });
    if (!existingBox.isEmpty()) {
      const offsetX = existingBox.max.x + (scaledBox.max.x - scaledBox.min.x) * 0.55 + 0.4;
      obj.position.x = offsetX - scaledCenter.x;
      obj.position.z -= scaledCenter.z;
      obj.position.y += (-1.2 - scaledBox.min.y);
    } else {
      obj.position.x -= scaledCenter.x;
      obj.position.z -= scaledCenter.z;
      obj.position.y += (-1.2 - scaledBox.min.y);
    }
  } else {
    obj.position.x -= scaledCenter.x;
    obj.position.z -= scaledCenter.z;
    obj.position.y += (-1.2 - scaledBox.min.y);
  }
  obj.updateMatrixWorld(true);

  // If adding to existing scene, rebuild target meshes so raycasting works across all objects
  if (loadMode === 'add') {
    this.targetMeshes = [];
    this.modelRoot.traverse((child) => {
      if (
        child instanceof THREE.Mesh &&
        child.geometry &&
        child.name !== 'UV_Overlay' &&
        child.name !== 'DrawingPlaneCanvas' &&
        !child.userData?.isDrawingPlane &&
        !child.userData?.isStrokeBatch &&
        !child.userData?.isStroke &&
        !child.userData?.isCutout &&
        !this.isStrokeDescendant(child) &&
        child.name !== 'ModelGroundContactShadow' &&
        !child.userData?.isHelper &&
        (!isSheet(child) || child === this.drawingPlaneMesh)
      ) {
        this.targetMeshes.push(child);
        try {
          this.fastRaycaster.updateMeshBVH(child);
        } catch (_) {}
      }
    });
  }

  // Update metadata
  this.modelMetadata = {
    name,
    vertexCount: Math.round(vertexCount),
    triangleCount: Math.round(triangleCount),
    meshCount,
    dimensions: size,
    hasUVs: true,
  };

  if (this.onMetadataUpdate) {
    this.onMetadataUpdate(this.modelMetadata);
  }

  // Auto-frame camera only when clearing and starting fresh (never jolt view when adding)
  if (loadMode === 'clear') {
    this.targetSpherical.radius = 3.8;
    this.targetSpherical.phi = 1.05; // ~60° pleasant perspective elevation
    this.targetSpherical.theta = 0.65; // ~37° smooth diagonal azimuth
    this.targetPosition.set(0, 0, 0);
    this.cameraSpherical.copy(this.targetSpherical);
    this.updateCameraPosition();
  }

  // Soft circular ground contact shadow beneath model (y = -1.19)
  let shadowMesh = this.helperRoot.getObjectByName('ModelGroundContactShadow') as THREE.Mesh | null;
  if (!isDrawingPlane) {
    const footprintRadius = Math.max(0.9, Math.max(scaledBox.max.x - scaledBox.min.x, scaledBox.max.z - scaledBox.min.z) * 0.68);
    if (!shadowMesh) {
      const shadowGeom = new THREE.CircleGeometry(1.0, 64);
      shadowGeom.rotateX(-Math.PI / 2);
      const shadowCanvas = document.createElement('canvas');
      shadowCanvas.width = 512;
      shadowCanvas.height = 512;
      const sCtx = shadowCanvas.getContext('2d');
      if (sCtx) {
        const grad = sCtx.createRadialGradient(256, 256, 0, 256, 256, 256);
        grad.addColorStop(0, 'rgba(0, 0, 0, 0.68)');
        grad.addColorStop(0.18, 'rgba(0, 0, 0, 0.46)');
        grad.addColorStop(0.48, 'rgba(0, 0, 0, 0.16)');
        grad.addColorStop(0.78, 'rgba(0, 0, 0, 0.03)');
        grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
        sCtx.fillStyle = grad;
        sCtx.fillRect(0, 0, 512, 512);
      }
      const sTex = new THREE.CanvasTexture(shadowCanvas);
      const shadowMat = new THREE.MeshBasicMaterial({
        map: sTex,
        transparent: true,
        opacity: this.currentStudioTheme === 'light' ? 0.48 : 0.72,
        depthWrite: false,
      });
      shadowMesh = new THREE.Mesh(shadowGeom, shadowMat);
      shadowMesh.name = 'ModelGroundContactShadow';
      shadowMesh.position.set(0, -1.198, 0);
      this.helperRoot.add(shadowMesh);
    }
    shadowMesh.scale.set(footprintRadius, footprintRadius, 1);
    shadowMesh.visible = true;
  } else if (shadowMesh) {
    shadowMesh.visible = false;
  }

  // Attach UV Engine to new model
  this.uvEngine.attachToModel(this.modelRoot);

  // Dispatch MODEL_LOADED event
  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent('MODEL_LOADED', {
        detail: {
          name,
          metadata: this.modelMetadata,
        },
      })
    );
  }
  this.setModelDisplayMode(this.modelDisplayMode);
  this.notifyModelsChanged();
  this.onAutoSaveTrigger?.('model_loaded');
}

/**
 * Snaps the active 3D model or primitive to rest flush on the ground grid (y = -1.2)
 */
export function snapActiveToGround(this: StudioEngine, targetScope: TransformTargetScope = 'model'): void {
  this.transformController.snapActiveToGround(targetScope);
}

/**
 * Lifts a selection that has been dragged through the ground back onto it.
 * Anything resting on or floating above the ground is left alone.
 */
export function liftOntoGround(this: StudioEngine, targetScope: TransformTargetScope = 'model'): boolean {
  return this.transformController.liftOntoGround(targetScope);
}
