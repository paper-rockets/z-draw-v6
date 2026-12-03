/**
 * @license
 * Project Serialization Engine
 * 
 * Handles bidirectional serialization between StudioEngine state and ProjectSaveData (.remix3d files).
 */

import * as THREE from 'three';
import { Layer, ProjectSaveData, StrokeDescriptor } from '../types';
import { UVPaintingEngine } from './uvPaintingEngine';
import type { UnifiedHistoryEntry } from './studioEngine';
import { validateProjectData } from './projectValidation';
import { holdAutosave } from '../automation/tour/autosaveHold';

export interface ProjectSerializationState {
  strokes: Map<string, { descriptor: StrokeDescriptor; meshes: THREE.Mesh[]; batchId?: string }>;
  undoStack: Array<{ type: 'create' | 'erase'; strokes: StrokeDescriptor[] }>;
  redoStack: Array<{ type: 'create' | 'erase'; strokes: StrokeDescriptor[] }>;
  historyUndoStack: UnifiedHistoryEntry[];
  historyRedoStack: UnifiedHistoryEntry[];
  camera: THREE.PerspectiveCamera;
  cameraTarget: THREE.Vector3;
  targetPosition?: THREE.Vector3;
  cameraSpherical: THREE.Spherical;
  targetSpherical: THREE.Spherical;
  activeModelName: string;
  activeModelId: string | null;
  gridHelper: THREE.GridHelper | null;
  modelWireframeOpacity: number;
  showPlane?: boolean;
  drawingPlaneTransform?: ProjectSaveData['drawingPlaneTransform'];
  drawingPlaneAppearance?: 'grid' | 'paper';
  uvEngine: UVPaintingEngine | null;
  getLayersSnapshot: () => Layer[];
  selectStroke: (id: string | null) => any;
  recreateStrokeFromDescriptor: (desc: StrokeDescriptor) => void;
  beginBulkBatch?: () => void;
  flushBulkBatch?: () => void;
  clearAllBatches?: () => void;
  batchThreshold?: number;
  markDirty: () => void;
  notifyHistory: () => void;
  onAutoSaveTrigger?: ((reason: string) => void) | undefined;
}

// Saved stroke points are plain {x, y, z} objects. Everything that rebuilds a
// stroke later (undo of an erase, redo, re-editing) calls Vector3 methods on
// them, so they are turned back into Vector3 once, on load.
function toVector3(v: any, fallback: [number, number, number] = [0, 0, 0]): THREE.Vector3 {
  if (v instanceof THREE.Vector3) return v;
  return new THREE.Vector3(v?.x ?? fallback[0], v?.y ?? fallback[1], v?.z ?? fallback[2]);
}

function reviveStroke(desc: StrokeDescriptor): StrokeDescriptor {
  if (!desc || !Array.isArray(desc.points)) return desc;
  return {
    ...desc,
    points: desc.points.map((p) => ({
      ...p,
      position: toVector3(p.position),
      normal: toVector3(p.normal, [0, 1, 0]),
      tangent: p.tangent ? toVector3(p.tangent) : undefined,
      binormal: p.binormal ? toVector3(p.binormal) : undefined,
      uv: p.uv ? new THREE.Vector2(p.uv.x, p.uv.y) : undefined,
    })),
  };
}

function reviveHistoryEntry(entry: any): any {
  if (entry?.kind === 'stroke' && Array.isArray(entry.action?.strokes)) {
    return { ...entry, action: { ...entry.action, strokes: entry.action.strokes.map(reviveStroke) } };
  }
  if (entry?.kind === 'transform') {
    return {
      ...entry,
      inverseMatrix: Array.isArray(entry.inverseMatrix) ? new THREE.Matrix4().fromArray(entry.inverseMatrix) : entry.inverseMatrix,
      forwardMatrix: Array.isArray(entry.forwardMatrix) ? new THREE.Matrix4().fromArray(entry.forwardMatrix) : entry.forwardMatrix,
    };
  }
  if (entry?.kind === 'stroke-edit') {
    return { ...entry, before: entry.before.map(reviveStroke), after: entry.after.map(reviveStroke) };
  }
  return entry;
}

// Matcap images (data URLs, ~100 KB each) and shader programs are the same for every stroke drawn
// with one look. They are stored once in `assets` and strokes keep a short "@asset:N" reference,
// so a drawing with hundreds of matcap strokes saves in a few MB instead of hundreds.
const ASSET_REF = '@asset:';
const ASSET_MIN_LENGTH = 200;

function forEachSavedStroke(project: ProjectSaveData, fn: (stroke: StrokeDescriptor) => void): void {
  const visit = (list: any) => { if (Array.isArray(list)) list.forEach((st) => { if (st && st.settings) fn(st); }); };
  visit(project.strokes);
  (project.undoStack || []).forEach((a: any) => visit(a?.strokes));
  const visitHistory = (stack: any) => {
    if (!Array.isArray(stack)) return;
    stack.forEach((e: any) => {
      if (e?.kind === 'stroke') visit(e.action?.strokes);
      else if (e?.kind === 'stroke-edit') { visit(e.before); visit(e.after); }
    });
  };
  visitHistory(project.historyUndoStack);
  visitHistory(project.historyRedoStack);
}

function packAssets(project: ProjectSaveData): void {
  const assets: string[] = [];
  const index = new Map<string, number>();
  const ref = (value: unknown) => {
    if (typeof value !== 'string' || value.length < ASSET_MIN_LENGTH) return value;
    let i = index.get(value);
    if (i === undefined) { i = assets.length; assets.push(value); index.set(value, i); }
    return ASSET_REF + i;
  };
  forEachSavedStroke(project, (stroke) => {
    const st: any = stroke.settings;
    if (st.matcapUrl) st.matcapUrl = ref(st.matcapUrl);
    if (st.previewUrl) st.previewUrl = ref(st.previewUrl);
    if (st.customShader) {
      st.customShader = { ...st.customShader, vertexShader: ref(st.customShader.vertexShader), fragmentShader: ref(st.customShader.fragmentShader) };
    }
  });
  if (assets.length > 0) project.assets = assets;
}

function unpackAssets(project: ProjectSaveData): void {
  const assets = Array.isArray(project.assets) ? project.assets : null;
  if (!assets) return;
  const resolve = (value: unknown) =>
    typeof value === 'string' && value.startsWith(ASSET_REF) ? assets[Number(value.slice(ASSET_REF.length))] ?? undefined : value;
  forEachSavedStroke(project, (stroke) => {
    const st: any = { ...stroke.settings };
    if (st.matcapUrl) st.matcapUrl = resolve(st.matcapUrl);
    if (st.previewUrl) st.previewUrl = resolve(st.previewUrl);
    if (st.customShader) {
      st.customShader = { ...st.customShader, vertexShader: resolve(st.customShader.vertexShader), fragmentShader: resolve(st.customShader.fragmentShader) };
    }
    stroke.settings = st;
  });
}

const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const finite3 = (a: unknown): a is [number, number, number] => Array.isArray(a) && a.length >= 3 && a.slice(0, 3).every(finite);

export class ProjectSerializer {
  private static instance: ProjectSerializer | null = null;

  public static getInstance(): ProjectSerializer {
    if (!ProjectSerializer.instance) {
      ProjectSerializer.instance = new ProjectSerializer();
    }
    return ProjectSerializer.instance;
  }

  /**
   * Export all strokes, layers, scene environment and camera data as ProjectSaveData
   */
  public exportProjectData(
    state: ProjectSerializationState,
    projectName: string = 'Remix 3D Project',
    explicitLayers?: Layer[]
  ): ProjectSaveData {
    const serializeStroke = (desc: StrokeDescriptor): StrokeDescriptor => {
      const cleanSettings = { ...desc.settings };
      if ('matcapTexture' in cleanSettings) {
        delete (cleanSettings as any).matcapTexture;
      }
      return {
        ...desc,
        settings: cleanSettings,
        points: desc.points.map((p) => ({
          ...p,
          position: { x: p.position.x, y: p.position.y, z: p.position.z } as any,
          normal: { x: p.normal.x, y: p.normal.y, z: p.normal.z } as any,
          tangent: p.tangent ? ({ x: p.tangent.x, y: p.tangent.y, z: p.tangent.z } as any) : undefined,
        })),
      };
    };

    const allStrokes: StrokeDescriptor[] = [];
    state.strokes.forEach(({ descriptor }) => {
      allStrokes.push(serializeStroke(descriptor));
    });

    // Serialize undo stacks non-destructively
    const serializedUndoStack = state.undoStack.map((action) => ({
      type: action.type,
      strokes: action.strokes.map(serializeStroke),
    }));

    const serializedHistoryUndoStack = state.historyUndoStack.map((entry) => {
      if (entry.kind === 'stroke') {
        return {
          kind: 'stroke' as const,
          action: {
            type: entry.action.type,
            strokes: entry.action.strokes.map(serializeStroke),
          },
          timestamp: entry.timestamp,
        };
      } else if (entry.kind === 'plane-rotation') {
        return { ...entry };
      } else if (entry.kind === 'stroke-edit') {
        return { ...entry, before: entry.before.map(serializeStroke), after: entry.after.map(serializeStroke) };
      } else if (entry.kind === 'transform') {
        return {
          kind: 'transform' as const,
          scope: entry.scope,
          inverseMatrix: entry.inverseMatrix.toArray(),
          forwardMatrix: entry.forwardMatrix.toArray(),
          layerId: entry.layerId,
          strokeIds: entry.strokeIds,
          modelId: entry.modelId,
          timestamp: entry.timestamp,
        };
      }
      return null;
    }).filter((entry): entry is NonNullable<typeof entry> => entry !== null);

    const serializedHistoryRedoStack = state.historyRedoStack.map((entry) => {
      if (entry.kind === 'stroke') {
        return {
          kind: 'stroke' as const,
          action: {
            type: entry.action.type,
            strokes: entry.action.strokes.map(serializeStroke),
          },
          timestamp: entry.timestamp,
        };
      } else if (entry.kind === 'plane-rotation') {
        return { ...entry };
      } else if (entry.kind === 'stroke-edit') {
        return { ...entry, before: entry.before.map(serializeStroke), after: entry.after.map(serializeStroke) };
      } else if (entry.kind === 'transform') {
        return {
          kind: 'transform' as const,
          scope: entry.scope,
          inverseMatrix: entry.inverseMatrix.toArray(),
          forwardMatrix: entry.forwardMatrix.toArray(),
          layerId: entry.layerId,
          strokeIds: entry.strokeIds,
          modelId: entry.modelId,
          timestamp: entry.timestamp,
        };
      }
      return null;
    }).filter((entry): entry is NonNullable<typeof entry> => entry !== null);

    const uvCanvases = state.uvEngine ? state.uvEngine.exportAllCanvases() : undefined;

    const project: ProjectSaveData = {
      version: '3.0.0',
      name: projectName,
      timestamp: Date.now(),
      camera: {
        position: [state.camera.position.x, state.camera.position.y, state.camera.position.z],
        target: [state.cameraTarget.x, state.cameraTarget.y, state.cameraTarget.z],
        fov: state.camera.fov,
        spherical: {
          radius: state.cameraSpherical.radius,
          theta: state.cameraSpherical.theta,
          phi: state.cameraSpherical.phi,
        },
      },
      layers: explicitLayers && explicitLayers.length > 0 ? explicitLayers : state.getLayersSnapshot(),
      strokes: allStrokes,
      activeModelName: state.activeModelName,
      activeModelId: state.activeModelId ?? undefined,
      showGrid: state.gridHelper?.visible ?? true,
      showPlane: state.showPlane ?? true,
      drawingPlaneTransform: state.drawingPlaneTransform,
      drawingPlaneAppearance: state.drawingPlaneAppearance,
      showWireframe: state.modelWireframeOpacity > 0,
      undoStack: serializedUndoStack,
      historyUndoStack: serializedHistoryUndoStack,
      historyRedoStack: serializedHistoryRedoStack,
      uvCanvases,
    };
    packAssets(project);
    return project;
  }

  /**
   * Export project to downloadable .remix3d JSON file
   */
  public exportProjectFile(state: ProjectSerializationState, filename: string = 'project.remix3d'): void {
    const data = this.exportProjectData(state, filename.replace('.remix3d', ''));
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename.endsWith('.remix3d') ? filename : `${filename}.remix3d`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }

  /**
   * Import project from ProjectSaveData and recreate all strokes & layers
   */
  public async importProjectData(state: ProjectSerializationState, project: ProjectSaveData): Promise<void> {
    if (!project) return;
    validateProjectData(project);

    holdAutosave(true);
    try {
      // 1. Clear existing strokes & batches
    state.clearAllBatches?.();
    state.strokes.forEach(({ meshes }) => {
      meshes.forEach((m) => {
        if (m.parent) m.parent.remove(m);
        m.geometry.dispose();
      });
    });
    state.strokes.clear();
    state.undoStack.length = 0;
    state.redoStack.length = 0;
    state.historyUndoStack.length = 0;
    state.historyRedoStack.length = 0;
    state.selectStroke(null);

    // Long shared values (matcaps, shaders) were stored once; put them back on each stroke.
    unpackAssets(project);

    // 2. Restore camera if available (ignored when the saved values are not real numbers)
    const cam = project.camera;
    if (cam) {
      if (finite3(cam.target)) {
        state.cameraTarget.set(cam.target[0], cam.target[1], cam.target[2]);
        state.targetPosition?.copy(state.cameraTarget);
      }
      if (finite3(cam.position)) {
        state.camera.position.set(cam.position[0], cam.position[1], cam.position[2]);
        state.camera.lookAt(state.cameraTarget);
      }
      if (finite(cam.fov) && cam.fov > 1 && cam.fov < 179) {
        state.camera.fov = cam.fov;
        state.camera.updateProjectionMatrix();
      }
      const sph = cam.spherical;
      if (sph && finite(sph.radius) && sph.radius > 0 && finite(sph.phi) && finite(sph.theta)) {
        state.cameraSpherical.set(sph.radius, sph.phi, sph.theta);
        state.targetSpherical.copy(state.cameraSpherical);
      }
    }

    // 3. Rebuild strokes (using chunked batching when stroke count >= threshold)
    const rawStrokes = Array.isArray(project.strokes) ? project.strokes : [];
    const batchThreshold = state.batchThreshold ?? 250;
    const useBulkBatch = rawStrokes.length >= batchThreshold && typeof state.beginBulkBatch === 'function';

    if (useBulkBatch) {
      state.beginBulkBatch!();
    }

    let skipped = 0;
    let count = 0;
    let lastYieldTime = performance.now();
    const strokes: StrokeDescriptor[] = [];
    for (const raw of rawStrokes) {
      try {
        if (!raw || !raw.settings || !Array.isArray(raw.points) || raw.points.length === 0) throw new Error('incomplete stroke');
        // If points are already Vector3 instances (e.g. from PaperRockets importer), reuse them directly
        const desc = (raw.points[0]?.position instanceof THREE.Vector3) ? raw : reviveStroke(raw);
        state.recreateStrokeFromDescriptor(desc);
        if (rawStrokes.length <= 50000) {
          const stored = state.strokes.get(desc.id);
          strokes.push(stored ? stored.descriptor : desc);
        }
        count++;

        // Frame-budgeted time-slicing (12ms budget) keeps UI 100% responsive at 60 FPS without excess setTimeout overhead
        if (rawStrokes.length > 500 && (count % 250 === 0)) {
          const now = performance.now();
          if (now - lastYieldTime >= 12) {
            lastYieldTime = now;
            if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
              window.dispatchEvent(new CustomEvent('zd:model-load-progress', {
                detail: { loaded: count, total: rawStrokes.length, percent: Math.round((count / rawStrokes.length) * 100) }
              }));
            }
            await new Promise<void>((resolve) => setTimeout(resolve, 0));
          }
        }
      } catch (err) {
        skipped++;
        if (skipped <= 3) console.warn('[ProjectSerializer] Skipped a damaged stroke:', (raw as any)?.id, err);
      }
    }

    if (useBulkBatch) {
      state.flushBulkBatch?.();
    }

    if (skipped > 0) console.warn(`[ProjectSerializer] ${skipped} damaged stroke(s) skipped while opening the drawing.`);

    // 4. Restore UV canvases if available
    if (project.uvCanvases && state.uvEngine) {
      await state.uvEngine.importCanvases(project.uvCanvases);
    }

    // 5. Restore full undo/redo history
    const reviveAll = (stack: any[]) => stack.flatMap((entry) => {
      try { return entry ? [reviveHistoryEntry(entry)] : []; } catch (_) { return []; }
    });
    if (Array.isArray(project.historyUndoStack) && project.historyUndoStack.length > 0) {
      state.historyUndoStack.push(...reviveAll(project.historyUndoStack));
      if (Array.isArray(project.historyRedoStack)) {
        state.historyRedoStack.push(...reviveAll(project.historyRedoStack));
      }
    } else if (strokes.length > 0 && strokes.length <= 50000) {
      if (useBulkBatch) {
        state.historyUndoStack.push({
          kind: 'stroke',
          action: {
            type: 'create' as const,
            strokes,
          },
          timestamp: Date.now(),
        });
      } else {
        // Synthesize undo stack for older projects so every loaded stroke can still be undone!
        for (const strokeDesc of strokes) {
          const action = {
            type: 'create' as const,
            strokes: [strokeDesc],
          };
          state.historyUndoStack.push({
            kind: 'stroke',
            action,
            timestamp: (strokeDesc as any).timestamp || Date.now(),
          });
        }
      }
    }

    state.markDirty();
    state.notifyHistory();
    state.onAutoSaveTrigger?.('project_loaded');
    } finally {
      holdAutosave(false);
    }
  }
}

export const projectSerializer = ProjectSerializer.getInstance();
