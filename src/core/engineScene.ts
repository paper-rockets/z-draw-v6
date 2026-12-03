// Part of StudioEngine, moved out of studioEngine.ts to keep that file small.
// Each function runs as an engine method: studioEngine.ts calls it with .call(this, ...).
import type { StudioEngine } from './studioEngine';
import * as THREE from 'three';
import { LoadedModelInfo } from '../types';
import { MaterialCache } from './materialCache';
import { PrimitiveGenerator } from './primitiveGenerator';
import { applyActiveLook, applyInactiveLook, type SheetAppearance } from './sheets';
import { makeSheetDots } from './sheetDots';

/**
 * Clear current 3D Model and all associated strokes, optionally restoring the drawing plane canvas
 */
export function clearModel(this: StudioEngine, restoreDrawingPlane: boolean = false, preserveStrokes: boolean = false): void {
  // 1. Cancel in-progress strokes
  this.cancelStroke();
  if (!preserveStrokes) {
    this.clearAllStrokes();
  }

  // 2. Remove all model children from modelRoot except strokeRoot
  const toRemove: THREE.Object3D[] = [];
  this.modelRoot.children.forEach((child) => {
    if (child !== this.strokeRoot && child !== this.cutoutRoot) {
      toRemove.push(child);
    }
  });

  toRemove.forEach((child) => {
    this.modelRoot.remove(child);
    child.traverse((c: any) => {
      if (c.geometry) {
        try { c.geometry.dispose(); } catch (_) {}
      }
      if (c.material) {
        try {
          if (Array.isArray(c.material)) c.material.forEach((m: any) => m.dispose());
          else c.material.dispose();
        } catch (_) {}
      }
    });
  });

  // 2.5. Sweep any stray primitive or guide meshes attached directly to the scene
  const straySceneChildren: THREE.Object3D[] = [];
  this.scene.children.forEach((child) => {
    if (child !== this.modelRoot && child !== this.helperRoot && child !== this.camera) {
      if (child.name && (child.name.startsWith('Primitive') || child.name.startsWith('ScaffoldImport'))) {
        straySceneChildren.push(child);
      }
    }
  });
  straySceneChildren.forEach((child) => {
    this.scene.remove(child);
    child.traverse((c: any) => {
      if (c.geometry) try { c.geometry.dispose(); } catch (_) {}
      if (c.material) {
        try {
          if (Array.isArray(c.material)) c.material.forEach((m: any) => m.dispose());
          else c.material.dispose();
        } catch (_) {}
      }
    });
  });

  try {
    this.scaffoldingEngine.dispose();
  } catch (_) {}

  this.drawingPlaneMesh = null;
  this.targetMeshes = [];
  this.modelRoot.position.set(0, 0, 0);
  this.modelRoot.rotation.set(0, 0, 0);
  this.modelRoot.scale.set(1, 1, 1);
  this.modelRoot.updateMatrixWorld(true);

  // 3. Restore clean, well-lit default drawing plane canvas only if requested
  if (restoreDrawingPlane) {
    this.setupDefaultDrawingPlane();
  }

  // Dispatch MODEL_CLEARED event
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('MODEL_CLEARED'));
  }
  this.setActiveSelectedModel(null);
  this.notifyModelsChanged();
}

export function setDrawingPlaneVisible(this: StudioEngine, visible: boolean): void {
  this.getSheets().forEach((sheet) => { sheet.visible = visible; });
  if (this.drawingPlaneMesh) {
    this.drawingPlaneMesh.visible = visible;
  }
  this.markDirty();
}

/**
 * The surface list with `plane` added. Shapes and models already in the scene stay in it, so
 * rebuilding the canvas (e.g. when a saved drawing is restored) cannot make them untappable.
 */
export function targetMeshesWith(this: StudioEngine, plane: THREE.Mesh): THREE.Mesh[] {
  const inScene = (m: THREE.Object3D) => {
    for (let o: THREE.Object3D | null = m; o; o = o.parent) if (o === this.modelRoot) return true;
    return false;
  };
  const keep = this.targetMeshes.filter((m) => m !== plane && !m.userData?.isDrawingPlane && inScene(m));
  return [...keep, plane];
}

/**
 * Spawns a sleek, double-sided 3D drawing plane on canvas load,
 * allowing instant sketching and brush stroke adhesion without requiring imported meshes.
 */
export function setupDefaultDrawingPlane(
  this: StudioEngine,
  width: number = 3.6,
  height: number = 2.7,
  position: THREE.Vector3 = new THREE.Vector3(0, 0, 0)
): THREE.Mesh {
  this.ensureBaselineLighting();

  const existing = this.modelRoot.getObjectByName('DrawingPlaneCanvas');
  if (existing && existing instanceof THREE.Mesh) {
    this.drawingPlaneMesh = existing;
    if (!this.targetMeshes.includes(existing)) {
      this.targetMeshes = this.targetMeshesWith(existing);
    }
    this.notifyModelsChanged();
    return existing;
  }

  const planeGeom = new THREE.PlaneGeometry(width, height, 32, 32);
  planeGeom.computeVertexNormals();
  planeGeom.computeBoundingBox();
  planeGeom.computeBoundingSphere();

  // Clean canvas texture with 3:4 vertical aspect ratio matching the plane
  const canvas = document.createElement('canvas');
  canvas.width = 768;
  canvas.height = 1024;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    // Clean, bright white canvas surface
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, 768, 1024);
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;

  // 3:4 vertical drawing canvas - solid, clean white artist canvas surface
  const planeMat = new THREE.MeshStandardMaterial({
    map: texture,
    color: 0xffffff,
    roughness: 0.85,
    metalness: 0.05,
    side: THREE.DoubleSide,
    transparent: false,
    opacity: 1.0,
    depthWrite: true,
  });
  MaterialCache.configureModelMaterial(planeMat);

  const planeMesh = new THREE.Mesh(planeGeom, planeMat);
  try {
    this.fastRaycaster.updateMeshBVH(planeMesh);
  } catch (_) {}
  planeMesh.name = 'DrawingPlaneCanvas';
  planeMesh.userData.isDrawingPlane = true;
  planeMesh.userData.isDefaultCanvas = true;
  planeMesh.userData.sheetId = `sheet_default_${Date.now().toString(36)}`;
  planeMesh.userData.sheetSize = { width, height };
  // Snap base flush on ground grid (y = -1.2)
  planeMesh.position.set(position.x, -1.2 + height / 2, position.z);
  planeMesh.rotation.x = 0; // Vertical upright pane
  planeMesh.userData.initialPosition = planeMesh.position.clone();
  planeMesh.userData.initialRotation = planeMesh.rotation.clone();
  planeMesh.userData.initialScale = planeMesh.scale.clone();
  planeMesh.castShadow = false;
  planeMesh.receiveShadow = false; // same reason as sheets.ts

  // Edge outline: dark enough to stay visible against a bright sky
  const edges = new THREE.EdgesGeometry(planeGeom);
  const lineMat = new THREE.LineBasicMaterial({ color: 0x3f3f46, linewidth: 2, transparent: true, opacity: 0.85 });
  const wireframe = new THREE.LineSegments(edges, lineMat);
  wireframe.name = 'DrawingPlaneWireframe';
  wireframe.raycast = () => {};
  planeMesh.add(wireframe);

  // Local coordinates make the grid follow rotation, height and canvas size.
  // Owner 2026-11-28: faint dots that light up near the pen (from Z Sketch 3D) instead of grid lines.
  planeMesh.add(makeSheetDots(width, height, width / 12));

  this.modelRoot.add(planeMesh);
  this.drawingPlaneMesh = planeMesh;
  this.targetMeshes = this.targetMeshesWith(planeMesh);
  this.setDrawingPlaneAppearance('grid');

  const stats = PrimitiveGenerator.calculateStats(planeGeom);
  this.modelMetadata = {
    name: 'Drawing Canvas',
    vertexCount: stats.vertices,
    triangleCount: stats.triangles,
    meshCount: 1,
    dimensions: new THREE.Vector3(width, height, 0.01),
    hasUVs: true,
  };

  if (this.onMetadataUpdate) {
    this.onMetadataUpdate(this.modelMetadata);
  }

  this.notifyModelsChanged();
  return planeMesh;
}

export function notifyModelsChanged(this: StudioEngine): void {
  const list = this.getLoadedModels();
  if (this.onModelsChanged) {
    this.onModelsChanged(list);
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('MODELS_CHANGED', { detail: list }));
  }
}

export function getLoadedModels(this: StudioEngine): LoadedModelInfo[] {
  const models: LoadedModelInfo[] = [];
  this.modelRoot.children.forEach((child, index) => {
    if (child === this.strokeRoot || child === this.cutoutRoot) return;
    let meshCount = 0;
    child.traverse((c) => {
      if (c instanceof THREE.Mesh) meshCount++;
    });
    const isDrawingPlane = child === this.drawingPlaneMesh || child.name === 'DrawingPlaneCanvas';
    const name = child.name || (isDrawingPlane ? 'Drawing Canvas' : `3D Model ${index + 1}`);
    models.push({
      id: child.uuid,
      name,
      meshCount: Math.max(1, meshCount),
      visible: child.visible,
      isDrawingPlane,
    });
  });
  return models;
}

export function setActiveSelectedModel(this: StudioEngine, modelId: string | null): void {
  this.activeSelectedModelId = modelId;
  // Sheets look plain unless selected: re-colour any sheet whose selected state changed.
  this.getSheets().forEach((sheet) => {
    const selected = !!modelId && (sheet.uuid === modelId || sheet.userData.modelId === modelId);
    if (!!sheet.userData.selected === selected) return;
    sheet.userData.selected = selected;
    if (sheet === this.drawingPlaneMesh) applyActiveLook(sheet, (sheet.userData.planeAppearance as SheetAppearance) || 'grid');
    else applyInactiveLook(sheet);
  });
  // The on-screen selection frame is the highlight; nothing is added to the scene.
  this.notifySelectionTargetChanged();
  this.markDirty();
}

export function getActiveSelectedModelId(this: StudioEngine): string | null {
  return this.activeSelectedModelId;
}

export function toggleDrawingPlane(this: StudioEngine, visible?: boolean): boolean {
  if (!this.drawingPlaneMesh) {
    this.setupDefaultDrawingPlane();
    return true;
  }
  const nextVis = visible !== undefined ? visible : !this.drawingPlaneMesh.visible;
  this.getSheets().forEach((sheet) => { sheet.visible = nextVis; });
  this.drawingPlaneMesh.visible = nextVis;
  if (nextVis && !this.targetMeshes.includes(this.drawingPlaneMesh)) {
    this.targetMeshes.push(this.drawingPlaneMesh);
  } else if (!nextVis) {
    this.targetMeshes = this.targetMeshes.filter((m) => m !== this.drawingPlaneMesh);
  }
  return nextVis;
}
