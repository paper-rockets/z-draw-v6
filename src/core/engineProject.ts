// Part of StudioEngine, moved out of studioEngine.ts to keep that file small.
// Each function runs as an engine method: studioEngine.ts calls it with .call(this, ...).
// StudioEngine is a value import here: exportPrimitives and restorePrimitives read its static PRIMITIVE_FACTORIES.
import { StudioEngine } from './studioEngine';
import * as THREE from 'three';
import { Layer, StrokeDescriptor, ProjectSaveData, SavedPrimitive, PackedModel } from '../types';
import { SampleModelFactory } from './sampleModels';
import { createLoftFinishMaterial, animateIfShader } from './loft/loftFinishes';
import { ModelStorage } from './modelStorage';
import { setModelSource, hasModelSource, packModels, unpackModelSource } from './modelPacking';
import { projectSerializer, ProjectSerializationState } from './projectSerializer';
import { validateProjectData } from './projectValidation';
import { exportBrushPresets, importBrushPresets } from '../presets/brushPresetStore';

export const POST_SETTINGS_RESTORED_EVENT = 'zd:post-settings-restored';

export function getSerializationState(this: StudioEngine): ProjectSerializationState {
  return {
    strokes: this.strokes,
    undoStack: this.undoStack,
    redoStack: this.redoStack,
    historyUndoStack: this.historyUndoStack,
    historyRedoStack: this.historyRedoStack,
    camera: this.camera,
    cameraTarget: this.cameraTarget,
    targetPosition: this.targetPosition,
    cameraSpherical: this.cameraSpherical,
    targetSpherical: this.targetSpherical,
    activeModelName: this.activeModelName,
    activeModelId: this.activeModelId,
    gridHelper: this.gridHelper,
    modelWireframeOpacity: this.modelWireframeOpacity,
    showPlane: this.drawingPlaneMesh ? this.drawingPlaneMesh.visible : true,
    drawingPlaneAppearance: this.drawingPlaneMesh?.userData.planeAppearance || 'grid',
    drawingPlaneTransform: this.drawingPlaneMesh ? {
      position: this.drawingPlaneMesh.position.toArray() as [number, number, number],
      quaternion: this.drawingPlaneMesh.quaternion.toArray() as [number, number, number, number],
      scale: this.drawingPlaneMesh.scale.toArray() as [number, number, number],
    } : undefined,
    uvEngine: this.uvEngine,
    getLayersSnapshot: () => this.getLayersSnapshot(),
    selectStroke: (id: string | null) => this.selectStroke(id),
    recreateStrokeFromDescriptor: (desc: StrokeDescriptor) => this.recreateStrokeFromDescriptor(desc),
    beginBulkBatch: () => this.strokePipeline.beginBulkBatch(),
    flushBulkBatch: () => this.strokePipeline.flushBulkBatch(),
    clearAllBatches: () => this.strokePipeline.batchManager.disposeAll(),
    batchThreshold: this.strokePipeline.batchManager.batchThreshold,
    markDirty: () => this.markDirty(),
    notifyHistory: () => this.notifyHistory(),
    onAutoSaveTrigger: this.onAutoSaveTrigger,
  };
}

/**
 * Export all strokes, layers, scene environment and camera data as ProjectSaveData
 */
export function exportProjectData(this: StudioEngine, projectName: string = 'Remix 3D Project', explicitLayers?: Layer[]): ProjectSaveData {
  const project = projectSerializer.exportProjectData(this.getSerializationState(), projectName, explicitLayers);
  const primitives = this.exportPrimitives();
  if (primitives.length > 0) project.primitives = primitives;
  const models = packModels(this.modelRoot.children);
  if (models.length > 0) project.models = models;
  const sheets = this.exportSheets();
  if (sheets.length > 0) project.sheets = sheets;
  if (this.projectBoard) project.board = this.projectBoard;
  if (this.savedViews.length > 0) project.savedViews = this.savedViews.map((v) => ({ ...v, target: [...v.target] as [number, number, number] }));
  if (this.cameraShots.length > 0) project.cameraShots = this.cameraShots.map((v) => ({ ...v, target: [...v.target] as [number, number, number] }));
  const backplate = this.getBackplateDataUrl();
  if (backplate) project.backplate = backplate;
  const addedLights = this.lightingController.addedLights.exportState();
  if (addedLights.length > 0) project.addedLights = addedLights;
  project.skySettings = this.getSkySavedState();
  project.postSettings = { ...this.getPostProcessSettings() };
  const rocketsLook = this.paperrocketsStage?.getSaved?.();
  if (rocketsLook) project.paperrocketsStage = rocketsLook;
  project.brushPresets = exportBrushPresets();
  const guides = this.guideController.exportSavedGuides();
  if (guides.length > 0) project.savedGuides = guides;
  return project;
}

export function getProjectBoard(this: StudioEngine): ProjectSaveData['board'] {
  return this.projectBoard;
}

export function setProjectBoard(this: StudioEngine, board: ProjectSaveData['board']): void {
  this.projectBoard = board;
}

export function exportPrimitives(this: StudioEngine): SavedPrimitive[] {
  const out: SavedPrimitive[] = [];
  this.modelRoot.children.forEach((child) => {
    const kind = child.userData?.primitiveKind;
    if (kind === 'loft' && child instanceof THREE.Mesh) {
      const g = child.geometry as THREE.BufferGeometry;
      const pos = g.getAttribute('position');
      if (!pos) return;
      const uv = g.getAttribute('uv');
      out.push({
        kind, name: child.name,
        position: child.position.toArray() as [number, number, number],
        quaternion: child.quaternion.toArray() as [number, number, number, number],
        scale: child.scale.toArray() as [number, number, number],
        visible: child.visible,
        loft: {
          positions: Array.from(pos.array as ArrayLike<number>),
          uvs: uv ? Array.from(uv.array as ArrayLike<number>) : undefined,
          index: g.index ? Array.from(g.index.array as ArrayLike<number>) : undefined,
          finish: child.userData.loftFinish ?? 'plain',
          color: child.userData.loftColor ?? '#38bdf8',
        },
      });
      return;
    }
    if (typeof kind !== 'string' || !StudioEngine.PRIMITIVE_FACTORIES[kind]) return;
    out.push({
      kind,
      name: child.name,
      position: child.position.toArray() as [number, number, number],
      quaternion: child.quaternion.toArray() as [number, number, number, number],
      scale: child.scale.toArray() as [number, number, number],
      visible: child.visible,
    });
  });
  return out;
}

export function restorePrimitives(this: StudioEngine, primitives: SavedPrimitive[]): void {
  // Replace, not add to, any shapes already in the scene.
  const existing = this.modelRoot.children.filter((c) => typeof c.userData?.primitiveKind === 'string');
  const removedMeshes = new Set<THREE.Object3D>();
  for (const obj of existing) {
    this.modelRoot.remove(obj);
    obj.traverse((c) => {
      if (c instanceof THREE.Mesh) {
        removedMeshes.add(c);
        try { c.geometry.dispose(); } catch (_) {}
      }
    });
  }
  if (removedMeshes.size > 0) {
    this.targetMeshes = this.targetMeshes.filter((m) => !removedMeshes.has(m));
  }

  for (const p of primitives) {
    let obj: THREE.Object3D | null | undefined;
    if (p.kind === 'loft' && p.loft) {
      const geom = new THREE.BufferGeometry();
      geom.setAttribute('position', new THREE.Float32BufferAttribute(p.loft.positions, 3));
      if (p.loft.uvs) geom.setAttribute('uv', new THREE.Float32BufferAttribute(p.loft.uvs, 2));
      if (p.loft.index) geom.setIndex(p.loft.index);
      geom.computeVertexNormals();
      const mat = new THREE.MeshStandardMaterial({ color: new THREE.Color(p.loft.color), roughness: 0.4, metalness: 0.1, side: THREE.DoubleSide });
      const fin = createLoftFinishMaterial(p.loft.finish, p.loft.color, 1, false);
      const mesh = new THREE.Mesh(geom, fin ?? mat);
      if (fin) { mat.dispose(); animateIfShader(mesh); }
      mesh.userData.loftFinish = p.loft.finish;
      mesh.userData.loftColor = p.loft.color;
      obj = mesh;
    } else {
      obj = StudioEngine.PRIMITIVE_FACTORIES[p.kind]?.();
    }
    if (!obj) continue;
    obj.userData.primitiveKind = p.kind;
    this.addPrimitiveToScene(obj, p.name);
    obj.position.fromArray(p.position);
    obj.quaternion.fromArray(p.quaternion);
    obj.scale.fromArray(p.scale);
    obj.visible = p.visible !== false;
    obj.updateMatrixWorld(true);
  }
  this.markDirty();
}

export async function restorePackedModel(this: StudioEngine, packed: PackedModel, loadMode: 'add' | 'clear'): Promise<void> {
  const source = unpackModelSource(packed);
  const before = new Set(this.modelRoot.children);
  if (source.via === 'buffer') {
    await this.loadGLTF(source.files[0].bytes, source.name, undefined, loadMode);
  } else {
    const files = source.files.map((f) => new File([f.bytes], f.fileName));
    await this.loadUniversalFiles(files, source.name, loadMode);
  }
  const added = this.modelRoot.children.filter((c) => !before.has(c) && hasModelSource(c));
  for (const obj of added) {
    // Keep the text already in the file, so the next save does not convert the bytes again.
    setModelSource(obj, source);
    obj.position.fromArray(packed.position);
    obj.quaternion.fromArray(packed.quaternion);
    obj.scale.fromArray(packed.scale);
    obj.visible = packed.visible !== false;
    obj.updateMatrixWorld(true);
  }
  this.markDirty();
}

/**
 * Export project to downloadable .remix3d JSON file
 */
export function exportProjectFile(this: StudioEngine, filename: string = 'project.remix3d'): void {
  projectSerializer.exportProjectFile(this.getSerializationState(), filename);
}

/**
 * Import project from ProjectSaveData and recreate all strokes & layers
 */
export async function importProjectData(this: StudioEngine, project: ProjectSaveData): Promise<void> {
  await importProjectBody.call(this, project);
  // A reopened PaperRockets drawing gets its look back (owner 2026-10-27: "continue my project").
  if (project.paperrocketsStage && project.paperrocketsStage.stage) {
    try {
      const { PaperRocketsStage } = await import('./paperrockets/paperrocketsStage');
      const w = window as any;
      if (!w.__ZD_ROCKETS_STAGE__ || w.__ZD_ROCKETS_STAGE_ENGINE__ !== this) {
        w.__ZD_ROCKETS_STAGE__?.clear();
        w.__ZD_ROCKETS_STAGE__ = new PaperRocketsStage(this);
        w.__ZD_ROCKETS_STAGE_ENGINE__ = this;
      }
      this.paperrocketsStage = w.__ZD_ROCKETS_STAGE__;
      await w.__ZD_ROCKETS_STAGE__.applySaved(project.paperrocketsStage);
      this.warmLineBatchHitTrees();
    } catch (e) {
      console.warn('Could not put back the look of the PaperRockets drawing:', e);
    }
  }
}

async function importProjectBody(this: StudioEngine, project: ProjectSaveData): Promise<void> {
  validateProjectData(project);
  this.paperrocketsStage?.clear(); // a PaperRockets drawing re-applies its own stage right after loading
  importBrushPresets(project.brushPresets);
  this.projectBoard = project.board && Array.isArray(project.board.cards) ? project.board : undefined;
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('zd:board-loaded'));
  if (project.showPlane !== undefined) {
    this.toggleDrawingPlane(project.showPlane);
  }
  const packedModels = Array.isArray(project.models) ? project.models : [];
  let modelLoaded = false;
  if (project.activeModelId || project.activeModelName) {
    const presets = SampleModelFactory.getPresets();
    const preset = presets.find(
      (p) =>
        (project.activeModelId && p.id === project.activeModelId) ||
        (project.activeModelName && p.name.toLowerCase() === project.activeModelName.toLowerCase())
    );
    if (preset) {
      try {
        await this.loadPresetModel(preset.id, undefined, 'clear');
        modelLoaded = true;
      } catch (e) {
        console.warn('Failed to restore preset model during project import:', e);
      }
    } else if (packedModels.length === 0) {
      // Older drawings did not carry the model; look for it among the models saved on this device.
      try {
        const savedList = await ModelStorage.getAllModels();
        const saved = savedList.find(
          (m) =>
            (project.activeModelId && m.id === project.activeModelId) ||
            (project.activeModelName && m.name.toLowerCase() === project.activeModelName.toLowerCase())
        );
        if (saved) {
          await this.loadGLTF(saved.blob, saved.name, undefined, 'clear');
        }
      } catch (e) {
        console.warn('Failed to restore stored model during project import:', e);
      }
    }
  }
  // Models packed inside the drawing file come first: they do not depend on this device.
  for (const packed of packedModels) {
    try {
      await this.restorePackedModel(packed, modelLoaded ? 'add' : 'clear');
      modelLoaded = true;
    } catch (e) {
      console.warn('Could not open a 3D model saved in this drawing:', packed.name, e);
    }
  }
  if (Array.isArray(project.primitives)) {
    this.restorePrimitives(project.primitives);
  }
  if (Array.isArray(project.layers) && project.layers.length > 0) {
    this.currentLayers = [...project.layers];
  }
  // Runs last: it also clears the history that restoring shapes just added.
  await projectSerializer.importProjectData(this.getSerializationState(), project);
  this.guideController.importSavedGuides(project.savedGuides); // after the load: it clears the old scene, guides included
  this.setSavedViews(Array.isArray(project.savedViews) ? project.savedViews : []);
  this.setCameraShots(Array.isArray(project.cameraShots) ? project.cameraShots : []);
  this.restoreSkyState(project.skySettings);
  this.lightingController.addedLights.importState(project.addedLights);
  // App listens and sets its Picture Quality state (missing field = defaults).
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(POST_SETTINGS_RESTORED_EVENT, { detail: project.postSettings ?? {} }));
  }
  try {
    await this.setBackplate(typeof project.backplate === 'string' && project.backplate.startsWith('data:image/') ? project.backplate : null);
  } catch (e) {
    console.warn('Could not open the backplate picture saved in this drawing:', e);
  }
  if (Array.isArray(project.sheets) && project.sheets.length > 0) {
    // V3 saves: every sheet, which one was active, pictures included.
    await this.restoreSheets(project.sheets);
    if (project.showPlane === false) this.setDrawingPlaneVisible(false);
    return;
  }
  if (project.drawingPlaneTransform) {
    const plane = this.drawingPlaneMesh || this.setupDefaultDrawingPlane();
    plane.position.fromArray(project.drawingPlaneTransform.position);
    plane.quaternion.fromArray(project.drawingPlaneTransform.quaternion);
    plane.scale.fromArray(project.drawingPlaneTransform.scale);
    plane.updateMatrixWorld(true);
    this.markDirty();
  }
  if (project.drawingPlaneAppearance) this.setDrawingPlaneAppearance(project.drawingPlaneAppearance);
}

/**
 * Spherical Orbit Controls
 */
export function isCanvasOnly(this: StudioEngine): boolean {
  return !this.targetMeshes.some(
    (m) => m.name !== 'DrawingPlaneCanvas' && m !== this.drawingPlaneMesh && !m.userData?.isDrawingPlane
  );
}
