// Part of StudioEngine, moved out of studioEngine.ts to keep that file small.
// Each function runs as an engine method: studioEngine.ts calls it with .call(this, ...).
import type { StudioEngine } from './studioEngine';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { OBJLoader } from 'three/examples/jsm/loaders/OBJLoader.js';
import { ModelMetadata, ModelDisplayMode } from '../types';
import { SampleModelFactory } from './sampleModels';
import { ModelConverterEngine } from './modelConverter';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { modelLoader, LoadResult } from './modelLoader';
import { setModelSource, hasModelSource } from './modelPacking';
import { isSheet } from './sheets';
import { DEFAULT_BUDGETS, optimiseModel } from './modelOptimizer';
import { lightenAndEncode } from './optimizerZDraw';
import type { OptimiseOptions, OptimiseReport } from './optimizerTypes';
import { getQualityProfile } from '../utils/deviceProfile';
import { resolveAssetUrl } from '../utils/assetUrl';

export function getDRACOLoader(this: StudioEngine): DRACOLoader {
  if (!this.dracoLoader) {
    this.dracoLoader = new DRACOLoader();
    this.dracoLoader.setDecoderPath(resolveAssetUrl('draco/'));
    this.dracoLoader.preload();
  }
  return this.dracoLoader;
}

/** Mounts a copyright-free procedural fixture for internal model tests. */
export function setDebugModelFixture(this: StudioEngine, variant: 'box' | 'sphere'): ModelMetadata {
  const geometry = variant === 'sphere'
    ? new THREE.SphereGeometry(0.85, 24, 16)
    : new THREE.BoxGeometry(1.2, 1.2, 1.2);
  const material = new THREE.MeshStandardMaterial({
    color: variant === 'sphere' ? 0x38bdf8 : 0xf59e0b,
    roughness: 0.55,
    metalness: 0.05,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = `Debug${variant[0].toUpperCase()}${variant.slice(1)}Fixture`;
  this.setModelObject(mesh, mesh.name, undefined, 'clear');
  return this.getModelMetadata();
}

/**
 * Loads a preset procedural or remote 3D model
 */
export async function loadPresetModel(
  this: StudioEngine,
  presetId: string,
  initialDisplayMode?: ModelDisplayMode,
  loadMode: 'add' | 'clear' = 'clear'
): Promise<void> {
  const presets = SampleModelFactory.getPresets();
  const found = presets.find((p) => p.id === presetId) || presets[0];

  // Clear current model & drawings only if requested
  if (loadMode === 'clear') {
    this.clearAllStrokes();
    this.clearModel(presetId === 'drawing_plane', false);
    if (this.uvEngine) {
      this.uvEngine.clearCanvas();
      this.uvEngine.resetHistory();
    }
  }

  if (found.file || found.remoteUrl) {
    try {
      const rawUrl = found.file || found.remoteUrl!;
      const fileUrl = resolveAssetUrl(rawUrl);
      if (fileUrl.includes('models/')) {
        const checkRes = await fetch(fileUrl, { method: 'HEAD' }).catch(() => null);
        const contentLength = checkRes ? parseInt(checkRes.headers.get('content-length') || '-1', 10) : -1;
        if (contentLength === 0 || (checkRes && !checkRes.ok)) {
          throw new Error(`File ${fileUrl} is unavailable (HTTP ${checkRes?.status || 'error'}).`);
        }
      }
      await this.loadGLTF(fileUrl, found.name, found, loadMode);
      if (initialDisplayMode) {
        this.setModelDisplayMode(initialDisplayMode);
      }
    } catch (err) {
      console.warn(`Direct model load notice for ${found.name}, switching to procedural generation fallback:`, err);
      const meshObj = found.createMesh ? found.createMesh() : SampleModelFactory.createFallbackModelForPreset(found);
      this.setModelObject(meshObj, found.name, found, loadMode);
      if (initialDisplayMode) {
        this.setModelDisplayMode(initialDisplayMode);
      }
    }
  } else if (found.createMesh) {
    const meshObj = found.createMesh();
    this.setModelObject(meshObj, found.name, found, loadMode);
    if (initialDisplayMode) {
      this.setModelDisplayMode(initialDisplayMode);
    }
  } else {
    const meshObj = SampleModelFactory.createFallbackModelForPreset(found);
    this.setModelObject(meshObj, found.name, found, loadMode);
    if (initialDisplayMode) {
      this.setModelDisplayMode(initialDisplayMode);
    }
  }
}

/**
 * Non-destructive primitive spawner: adds a 3D primitive without clearing
 * existing models or wiping away strokes.
 */
export function addPrimitiveToScene(this: StudioEngine, obj: THREE.Object3D, name: string, options: { keepPlace?: boolean } = {}): void {
  this.ensureBaselineLighting();

  // If only the empty default drawing canvas is in the scene and no strokes exist, detach it.
  // keepPlace (clay made in the drawing) leaves the sheet: it was drawn on or next to.
  if (!options.keepPlace && this.drawingPlaneMesh && this.strokes.size === 0 && !this.hasUserSheets()) {
    this.getSheets().forEach((sheet) => this.modelRoot.remove(sheet));
    this.targetMeshes = this.targetMeshes.filter((m) => !isSheet(m));
    this.drawingPlaneMesh = null;
  }

  obj.name = name;
  // Group 9 (owner 2026-11-01): a model arriving switches the pen to "On model" by itself (App.tsx listens).
  if (!options.keepPlace && typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('zd:model-added'));
  if (options.keepPlace) {
    // The object is placed in world space; keep it exactly there inside the model group.
    this.modelRoot.updateMatrixWorld(true);
    obj.applyMatrix4(this.modelRoot.matrixWorld.clone().invert());
  }
  this.modelRoot.add(obj);

  // Compute normals, bounding box, and bounding sphere
  let vertexCount = 0;
  let triangleCount = 0;
  obj.traverse((child) => {
    if (child instanceof THREE.Mesh && child.geometry) {
      this.targetMeshes.push(child);
      const geom = child.geometry;
      if (!geom.attributes.normal) geom.computeVertexNormals();
      geom.computeBoundingBox();
      geom.computeBoundingSphere();
      try {
        this.fastRaycaster.updateMeshBVH(child);
      } catch (_) {}
      vertexCount += geom.attributes.position ? geom.attributes.position.count : 0;
      triangleCount += geom.index ? geom.index.count / 3 : (geom.attributes.position?.count || 0) / 3;
    }
  });

  // Auto-snap new primitive so its base rests flush on the ground grid (y = -1.2)
  const box = new THREE.Box3().setFromObject(obj);
  if (!options.keepPlace && !box.isEmpty()) {
    const deltaY = -1.2 - box.min.y;
    obj.position.y += deltaY;
    obj.updateMatrixWorld(true);
  }

  this.activeSelectedModelId = obj.uuid;
  this.activeModelName = name;
  this.notifySelectionTargetChanged();

  try {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('remix3d:auto-target-surface', { detail: { name, id: obj.uuid } }));
    }
  } catch (_) {}

  // Record into unified history
  this.historyUndoStack.push({
    kind: 'primitive',
    action: 'create',
    objectId: obj.uuid,
    object: obj,
    timestamp: Date.now(),
  });
  this.historyRedoStack = [];

  this.notifyModelsChanged();
  this.notifyHistory();
  this.markDirty();
}

/**
 * Load external GLB/GLTF model from ArrayBuffer or URL (supporting Draco compression)
 */
export async function loadGLTF(
  this: StudioEngine,
  bufferOrUrl: ArrayBuffer | string,
  name: string,
  modelDef?: any,
  loadMode: 'add' | 'clear' = 'clear'
): Promise<void> {
  // Models from a web address (the starter models) are found again by name; file bytes are kept for saving.
  if (typeof bufferOrUrl === 'string') return this.loadGLTFObject(bufferOrUrl, name, modelDef, loadMode);
  const source = { via: 'buffer' as const, name, files: [{ fileName: name, bytes: bufferOrUrl }] };
  return this.keepModelSource(source, () => this.loadGLTFObject(bufferOrUrl, name, modelDef, loadMode));
}

/** Runs a model load, then remembers the file bytes for the model(s) it added (see modelPacking.ts). */
export async function keepModelSource<T>(this: StudioEngine, source: Parameters<typeof setModelSource>[1], load: () => Promise<T>): Promise<T> {
  const before = new Set(this.modelRoot.children);
  const result = await load();
  for (const child of this.modelRoot.children) {
    if (before.has(child) || hasModelSource(child) || isSheet(child)) continue;
    if (child === this.strokeRoot || child === this.cutoutRoot || typeof child.userData?.primitiveKind === 'string') continue;
    setModelSource(child, source);
  }
  return result;
}

export async function loadGLTFObject(
  this: StudioEngine,
  bufferOrUrl: ArrayBuffer | string,
  name: string,
  modelDef?: any,
  loadMode: 'add' | 'clear' = 'clear'
): Promise<void> {
  try {
    let loadRes: LoadResult;
    if (typeof bufferOrUrl === 'string') {
      let url = resolveAssetUrl(bufferOrUrl);
      if (url.includes('github.com') && url.includes('/blob/')) {
        url = url.replace('github.com', 'raw.githubusercontent.com').replace('/blob/', '/');
      }
      loadRes = await modelLoader.loadFromUrl(url, name);
    } else {
      loadRes = await modelLoader.loadFromArrayBuffer(bufferOrUrl, name);
    }
    this.setModelObject(loadRes.scene, name, modelDef, loadMode);
  } catch (err) {
    console.warn(`modelLoader pipeline fallback for ${name}:`, err);
    // Fallback to standard GLTFLoader if direct load fails
    const loader = new GLTFLoader();
    loader.setDRACOLoader(this.getDRACOLoader());
    if (MeshoptDecoder) {
      loader.setMeshoptDecoder(MeshoptDecoder);
    }
    return new Promise((resolve, reject) => {
      const onLoad = (gltf: any) => {
        const scene = gltf.scene || gltf.scenes[0];
        ModelConverterEngine.normalizeMeshMaterials(scene, {
          fixAlpha: true,
          brightenMetals: true,
          doubleSided: true,
        });
        scene.traverse((child: any) => {
          if (child.isMesh) {
            child.userData.originalMaterial = child.material;
          }
        });
        this.setModelObject(scene, name, modelDef, loadMode);
        resolve();
      };
      if (typeof bufferOrUrl === 'string') {
        let url = bufferOrUrl;
        if (url.includes('github.com') && url.includes('/blob/')) {
          url = url.replace('github.com', 'raw.githubusercontent.com').replace('/blob/', '/');
        }
        loader.load(url, onLoad, undefined, reject);
      } else {
        loader.parse(bufferOrUrl, '', onLoad, reject);
      }
    });
  }
}

/**
 * Load external OBJ model
 */
export async function loadOBJ(this: StudioEngine, textOrUrl: string, name: string): Promise<void> {
  const loader = new OBJLoader();
  const handleObj = (obj: THREE.Object3D) => {
    obj.traverse((child) => {
      if (child instanceof THREE.Mesh) {
        child.castShadow = true;
        child.receiveShadow = true;
        if (
          !child.material ||
          (child.material instanceof THREE.MeshBasicMaterial && !child.material.map)
        ) {
          // Assign a standard PBR material for untextured OBJ meshes
          child.material = new THREE.MeshStandardMaterial({
            color: 0xe2e8f0,
            roughness: 0.4,
            metalness: 0.1,
            side: THREE.DoubleSide,
            vertexColors: !!child.geometry?.attributes?.color,
          });
        }
      }
    });
    this.setModelObject(obj, name);
  };

  if (textOrUrl.startsWith('http') || textOrUrl.startsWith('blob:')) {
    return new Promise((resolve, reject) => {
      loader.load(
        textOrUrl,
        (obj) => {
          handleObj(obj);
          resolve();
        },
        undefined,
        reject
      );
    });
  } else {
    const obj = loader.parse(textOrUrl);
    handleObj(obj);
  }
}

/** Import choice: 'lighten' runs the model optimiser, 'keep' leaves the model exactly as it was loaded. */
export interface ImportDetail {
  mode: 'lighten' | 'keep';
  /** 0.1 to 0.95: keep this share of the model's triangles. Left out = the automatic limit. */
  keepFraction?: number;
  onProgress?: OptimiseOptions['onProgress'];
  signal?: AbortSignal;
}

export interface LightenOutcome {
  /** null when the model could not be lightened (it then stays at full detail). */
  report: OptimiseReport | null;
  /** The lighter model as a GLB; this is what gets saved. null when only the live model was lightened. */
  lighterFile: ArrayBuffer | null;
  /** Plain-words note for the person. */
  note?: string;
}

const isAbort = (err: unknown) => (err as { name?: string } | null)?.name === 'AbortError';

/** Lightens a freshly loaded model BEFORE it is mounted (no strokes, no BVH, no painter yet). Only cancelling throws. */
async function lightenImported(scene: THREE.Object3D, name: string, detail: ImportDetail): Promise<LightenOutcome> {
  const budget = getQualityProfile().isLowPower ? DEFAULT_BUDGETS.lowPower : DEFAULT_BUDGETS.normal;
  const options: OptimiseOptions = { ...budget, onProgress: detail.onProgress, signal: detail.signal };
  if (detail.keepFraction && detail.keepFraction > 0 && detail.keepFraction < 1) {
    let triangles = 0;
    scene.traverse((child) => {
      const geom = (child as THREE.Mesh).isMesh ? (child as THREE.Mesh).geometry : null;
      if (geom) triangles += Math.floor((geom.index ? geom.index.count : (geom.attributes.position?.count || 0)) / 3);
    });
    if (triangles > 0) options.triangleBudget = Math.max(100, Math.round(triangles * detail.keepFraction));
  }
  try {
    // Lightens and writes the lighter file first; the live model only changes if both worked.
    const { report, glb } = await lightenAndEncode(scene, options);
    const fileName = /\.glb$/i.test(name) ? name : `${name}.glb`;
    setModelSource(scene, { via: 'buffer', name, files: [{ fileName, bytes: glb }] });
    return { report, lighterFile: glb };
  } catch (err) {
    if (isAbort(err)) throw err;
    const why = err instanceof Error ? err.message : 'not supported';
    try {
      const report = await optimiseModel(scene, options);
      return { report, lighterFile: null, note: `Lighter on screen only (${why}). The saved project keeps the original file.` };
    } catch (err2) {
      if (isAbort(err2)) throw err2;
      const why2 = err2 instanceof Error ? err2.message : 'unknown problem';
      return { report: null, lighterFile: null, note: `Could not lighten this model (${why2}). It was loaded at full detail.` };
    }
  }
}

/**
 * Universal 3D Model Converter & Ingestion Pipeline:
 * Supports GLB, GLTF, OBJ (+MTL/textures), FBX, 3DS, STL, PLY, DAE.
 * Converts, optimizes, Draco-compresses, saves into in-app storage, and mounts onto canvas.
 */
export async function loadUniversalFiles(
  this: StudioEngine,
  files: FileList | File[],
  customName?: string,
  loadMode: 'add' | 'clear' = 'clear',
  detail?: ImportDetail
): Promise<{
  name: string;
  bytes: number;
  reduction: number;
  scene?: THREE.Group;
  metadata?: any;
  lighten?: LightenOutcome;
}> {
  const fileList = Array.from(files);
  const source = {
    via: 'files' as const,
    name: customName || '',
    files: await Promise.all(fileList.map(async (f) => ({ fileName: f.name, bytes: await f.arrayBuffer() }))),
  };
  return this.keepModelSource(source, async () => {
    const result = await this.loadUniversalFileObjects(fileList, customName, loadMode, detail);
    source.name = result.name;
    return result;
  });
}

export async function loadUniversalFileObjects(
  this: StudioEngine,
  files: File[],
  customName?: string,
  loadMode: 'add' | 'clear' = 'clear',
  detail?: ImportDetail
): Promise<{
  name: string;
  bytes: number;
  reduction: number;
  scene?: THREE.Group;
  metadata?: any;
  lighten?: LightenOutcome;
}> {
  try {
    // With an import choice the loader does no reducing of its own; Lighten runs the optimiser, Keep leaves it all.
    const loadRes = await modelLoader.loadFromFiles(files, detail ? { deferReduction: true } : undefined);
    const modelName = customName || loadRes.metadata.name;
    const lighten = detail?.mode === 'lighten' ? await lightenImported(loadRes.scene, modelName, detail) : undefined;
    this.setModelObject(loadRes.scene, modelName, undefined, loadMode);
    return {
      name: modelName,
      bytes: loadRes.metadata.originalSize,
      reduction: 0,
      scene: loadRes.scene,
      metadata: loadRes.metadata,
      lighten,
    };
  } catch (err) {
    if (isAbort(err)) throw err;
    const result = await ModelConverterEngine.autoConvertAndSave(files, customName);
    await this.loadGLTF(result.glbArrayBuffer, result.name, undefined, loadMode);
    return {
      name: result.name,
      bytes: result.convertedBytes,
      reduction: result.reductionPercentage,
    };
  }
}
