import { repairNormals } from './conformalBeadGenerator';
import { isBotanical, attachBotanical, disposeBotanical } from './botanicalStrokes';
import { isInsect, attachInsect, disposeInsect } from './insectStrokes';
import * as THREE from 'three';
import {
  StrokeDescriptor,
  StrokePoint,
  BrushSettings,
  SymmetryMode,
  HolisticStrokeDNA,
  LayerBlendMode,
} from '../types';
import { MaterialCache, normalizeHexColor } from './materialCache';
import { ConformalBeadGenerator } from './conformalBeadGenerator';
import { LoftGuideEngine } from './loftEngine';
import { cutPointsByRay } from './partialEraser';
import { StrokeBatchManager } from './batch/StrokeBatchManager';
import { multiMirrorCount, flipPointForCopy } from './multiMirror';
import { distanceOfNearestPoint } from './guideShapes';

const _scratchVec = new THREE.Vector3();

export interface StrokePipelineContext {
  strokes: Map<string, { descriptor: StrokeDescriptor; meshes: THREE.Mesh[]; batchId?: string }>;
  strokeRoot: THREE.Group;
  worldStrokeRoot: THREE.Group;
  cutoutRoot?: THREE.Group;
  worldCutoutRoot?: THREE.Group;
  isCutoutOutlineVisible?: () => boolean;
  helperRoot: THREE.Group;
  getCamera: () => THREE.PerspectiveCamera;
  getRaycaster: () => THREE.Raycaster;
  getTargetMeshes: () => THREE.Mesh[];
  getActiveLayerId: () => string;
  getActiveLayerOpacity: () => number;
  getLayerState?: (layerId: string) => { visible: boolean; opacity: number; locked: boolean; blendMode: LayerBlendMode };
  materialCache: MaterialCache;
  beadGenerator: ConformalBeadGenerator;
  getCustomMirrorOrigin: () => THREE.Vector3;
  getCustomMirrorNormal: () => THREE.Vector3;
  sampleColorAtScreen: (screenX: number, screenY: number, clientX?: number, clientY?: number) => string;
  raycastModel: (screenX: number, screenY: number, settings?: BrushSettings) => any;
  onDNAInjected?: (dna: HolisticStrokeDNA) => void;
  onAutoSaveTrigger?: (reason: string) => void;
  notifyHistory: () => void;
  markDirty: () => void;
  /** Distance along a ray to the first 3D guide that shields lines behind it, or null. */
  getShieldDistance?: (ray: THREE.Ray) => number | null;
  /** Next drawing-order number. Only ever goes up, so newer strokes always sit on top. */
  nextStrokeSequence: () => number;
  pushUndoAction: (action: { type: 'create' | 'erase'; strokes: StrokeDescriptor[] }) => void;
  clearRedoStacks: () => void;
  resetActiveDrawingState: () => void;
  filterHistoryForLayer: (layerId: string) => void;
}

export class StrokePipeline {
  private ctx: StrokePipelineContext;
  public batchManager: StrokeBatchManager;

  public activePoints: StrokePoint[] = [];
  public activeStrokeMeshes: THREE.Mesh[] = [];
  public activeStrokeBatch: StrokeDescriptor[] = [];
  public activeVacuumPurgedBatch: StrokeDescriptor[] = [];
  public symmetryPointsCache: StrokePoint[][] = [];
  public selectedStrokeId: string | null = null;
  public selectionHighlightGroup: THREE.Group | null = null;
  public clipboardStrokes: StrokeDescriptor[] = [];
  /** Ids created by the most recent paste, so the copies can become the selection. */
  public lastPastedIds: string[] = [];

  constructor(ctx: StrokePipelineContext) {
    this.ctx = ctx;
    this.batchManager = new StrokeBatchManager({
      maxStrokesPerChunk: 1500,
      maxVerticesPerChunk: 150_000,
      batchThreshold: 250,
      attachCutoutOutline: (mesh) => this.attachCutoutOutline(mesh),
      onStrokeUnbatched: (strokeId, meshes) => {
        const entry = this.ctx.strokes.get(strokeId);
        if (entry) {
          entry.meshes = meshes;
          delete entry.batchId;
        }
      },
    });
  }

  public beginBulkBatch(): void {
    this.batchManager.beginBulkBatch();
  }

  public flushBulkBatch(): void {
    if (!this.batchManager.isBulkLoading) return;
    const assignments = this.batchManager.flushBulkBatch();
    for (const [strokeId, batchId] of assignments.entries()) {
      const entry = this.ctx.strokes.get(strokeId);
      if (entry) {
        entry.batchId = batchId;
      }
    }
    this.ctx.markDirty();
  }

  public getStrokeParent(settings?: BrushSettings): THREE.Group {
    const isCutout = settings?.materialType === 'cutout';
    const isSpatial = settings?.drawingMode === 'spatial_3d';
    if (isCutout) {
      return (isSpatial ? this.ctx.worldCutoutRoot : this.ctx.cutoutRoot) || (isSpatial ? this.ctx.worldStrokeRoot : this.ctx.strokeRoot);
    }
    return isSpatial ? this.ctx.worldStrokeRoot : this.ctx.strokeRoot;
  }

  public static cutoutOutlineMaterial = new THREE.LineDashedMaterial({
    color: 0x22d3ee,
    dashSize: 0.08,
    gapSize: 0.04,
    opacity: 0.7,
    transparent: true,
    depthTest: false,
    depthWrite: false,
  });

  public attachCutoutOutline(mesh: THREE.Mesh): void {
    if (!mesh.geometry) return;
    try {
      const isVisible = this.ctx.isCutoutOutlineVisible ? this.ctx.isCutoutOutlineVisible() : false;
      if (!isVisible) {
        return;
      }
      const edges = new THREE.EdgesGeometry(mesh.geometry, 20);
      const outline = new THREE.LineSegments(edges, StrokePipeline.cutoutOutlineMaterial);
      outline.computeLineDistances();
      outline.renderOrder = 9999;
      (outline as any).userData = { isDashedOutline: true };
      outline.visible = true;
      mesh.add(outline);
    } catch (_) {}
  }

  public getSymmetryCount(symmetry: SymmetryMode): number {
    if (symmetry === 'custom_plane' && multiMirrorCount() > 0) return multiMirrorCount();
    switch (symmetry) {
      case 'custom_plane':
      case 'mirror_x':
      case 'mirror_y':
      case 'mirror_z':
        return 2;
      case 'radial_4x':
        return 4;
      case 'radial_8x':
        return 8;
      default:
        return 1;
    }
  }

  /**
   * Recomputes points according to symmetry mode with zero allocations
   */
  public applySymmetry(points: StrokePoint[], symmetry: SymmetryMode, index: number): StrokePoint[] {
    if (symmetry === 'none' || index === 0) {
      return points;
    }

    if (!this.symmetryPointsCache[index]) {
      this.symmetryPointsCache[index] = [];
    }
    const cache = this.symmetryPointsCache[index];
    while (cache.length < points.length) {
      cache.push({
        position: new THREE.Vector3(),
        normal: new THREE.Vector3(),
        surfaceOffset: 0.002,
        pressure: 1.0,
        time: 0,
        isSurfaceHit: true,
      });
    }
    cache.length = points.length;

    const total = symmetry === 'radial_4x' ? 4 : symmetry === 'radial_8x' ? 8 : 1;
    const angle = (index * Math.PI * 2) / total;
    const yAxis = _scratchVec.set(0, 1, 0);

    const customMirrorOrigin = this.ctx.getCustomMirrorOrigin();
    const customMirrorNormal = this.ctx.getCustomMirrorNormal();

    for (let i = 0; i < points.length; i++) {
      const src = points[i];
      const dst = cache[i];
      dst.position.copy(src.position);
      dst.normal.copy(src.normal);
      dst.surfaceOffset = src.surfaceOffset;
      dst.pressure = src.pressure;
      dst.uv = src.uv;
      dst.hitMeshId = src.hitMeshId;
      dst.isSurfaceHit = src.isSurfaceHit;
      dst.time = src.time;

      if (symmetry === 'custom_plane' && multiMirrorCount() > 0) {
        flipPointForCopy(dst, index);
      } else if (symmetry === 'custom_plane' && index === 1) {
        const mirroredPos = LoftGuideEngine.mirrorPointAcrossPlane(
          dst.position,
          customMirrorOrigin,
          customMirrorNormal
        );
        const mirroredNorm = LoftGuideEngine.mirrorNormalAcrossPlane(
          dst.normal,
          customMirrorNormal
        );
        dst.position.copy(mirroredPos);
        dst.normal.copy(mirroredNorm);
      } else if (symmetry === 'mirror_x') {
        dst.position.x = -dst.position.x;
        dst.normal.x = -dst.normal.x;
      } else if (symmetry === 'mirror_y') {
        dst.position.y = -dst.position.y;
        dst.normal.y = -dst.normal.y;
      } else if (symmetry === 'mirror_z') {
        dst.position.z = -dst.position.z;
        dst.normal.z = -dst.normal.z;
      } else if (symmetry === 'radial_4x' || symmetry === 'radial_8x') {
        dst.position.applyAxisAngle(yAxis, angle);
        dst.normal.applyAxisAngle(yAxis, angle);
      }
    }

    return cache;
  }

  /**
   * Updates the geometry of all active symmetry stroke meshes in real-time
   */
  public updateActiveStrokeGeometry(settings: BrushSettings, symmetry: SymmetryMode): void {
    if (this.activePoints.length === 0 || this.activeStrokeMeshes.length === 0) return;

    const symmetryCount = this.getSymmetryCount(symmetry);
    const targetMeshes = this.ctx.getTargetMeshes();
    for (let s = 0; s < symmetryCount; s++) {
      const mirroredPoints = this.applySymmetry(this.activePoints, symmetry, s);
      const mesh = this.activeStrokeMeshes[s];
      if (mesh && mesh.geometry) {
        this.ctx.beadGenerator.updateBufferGeometry(mesh.geometry, mirroredPoints, settings, targetMeshes);
      }
    }
    this.ctx.markDirty();
  }

  /** Lines as they were before the current partial-erase drag, by id. */
  public partialEraseBefore: Map<string, StrokeDescriptor> = new Map();
  /** Pieces the current partial-erase drag has left behind, by id. */
  public partialEraseAfter: Map<string, StrokeDescriptor> = new Map();

  /** Builds the mesh for a line that already has its points and puts it in the scene. */
  public addStrokeFromDescriptor(desc: StrokeDescriptor): void {
    const ls = this.ctx.getLayerState?.(desc.layerId);
    const mat = this.ctx.materialCache.getStrokeMaterial(
      desc.settings,
      !desc.settings.stickAndAirDraw,
      ls ? ls.opacity : this.ctx.getActiveLayerOpacity(),
      ls?.blendMode
    );
    const geom = this.ctx.beadGenerator.generateGeometry(desc.points, desc.settings, this.ctx.getTargetMeshes());
    const mesh = new THREE.Mesh(geom, mat);
    if (ls) mesh.visible = ls.visible;
    const isTransparent = Array.isArray(mat) ? mat[0]?.transparent === true : (mat as any)?.transparent === true;
    mesh.renderOrder = 10 + (desc.settings.strokeSequenceIndex ?? this.ctx.nextStrokeSequence());
    this.getStrokeParent(desc.settings).add(mesh);
    if (desc.settings.materialType === 'cutout') {
      mesh.castShadow = false;
      mesh.receiveShadow = false;
      (mesh as any).userData = { ...(mesh as any).userData, isCutout: true };
      this.attachCutoutOutline(mesh);
    }
    if (isBotanical(desc.settings)) attachBotanical(mesh, desc.points, desc.settings, desc.id, false);
    if (isInsect(desc.settings)) attachInsect(mesh, desc.points, desc.settings);
    this.ctx.strokes.set(desc.id, { descriptor: desc, meshes: [mesh] });
  }

  /** Takes a line out of the scene (its meshes are freed). */
  public removeStrokeById(id: string): void {
    const entry = this.ctx.strokes.get(id);
    if (!entry) return;
    if (entry.batchId) {
      this.batchManager.removeBatchedStroke(id);
    }
    for (const m of entry.meshes) {
      disposeBotanical(m);
      disposeInsect(m);
      m.geometry.dispose();
      if (m.parent) m.parent.remove(m);
      else this.ctx.strokeRoot.remove(m);
    }
    this.ctx.strokes.delete(id);
  }

  /**
   * Standard eraser: rubs out only the part of each line under the pen and keeps the rest as
   * separate lines. What was touched is collected in partialEraseBefore / partialEraseAfter so
   * the whole drag becomes one Undo step (see StudioEngine.endStroke).
   */
  public partialEraseAt(screenX: number, screenY: number, radiusWorld: number): number {
    const raycaster = new THREE.Raycaster();
    raycaster.setFromCamera(new THREE.Vector2(screenX, screenY), this.ctx.getCamera());
    const ray = raycaster.ray;
    const tol = Math.max(radiusWorld, 1e-4);

    // Pre-filter batched strokes by 2-level AABB (chunk -> stroke) so we don't scan 1.1M points
    const candidateBatchedIds = new Set(this.batchManager.getBatchedStrokesIntersectingRay(ray, tol));

    const hits: Array<{ id: string; pieces: StrokePoint[][] }> = [];
    const shieldD = this.ctx.getShieldDistance?.(ray) ?? null; // a 3D guide in front shields the lines behind it
    for (const [id, data] of this.ctx.strokes.entries()) {
      if (data.batchId && !candidateBatchedIds.has(id)) continue;
      const ls = this.ctx.getLayerState?.(data.descriptor.layerId);
      if (ls && (ls.locked || !ls.visible)) continue;
      const pieces = cutPointsByRay(data.descriptor.points, ray, tol);
      if (pieces && shieldD !== null && distanceOfNearestPoint(ray, data.descriptor.points) > shieldD + 0.03) continue;
      // An insect is one object: erasing it must not split it into extra bugs.
      if (pieces) hits.push({ id, pieces: isInsect(data.descriptor.settings) ? [] : pieces });
    }
    for (const { id, pieces } of hits) {
      const original = this.ctx.strokes.get(id)!.descriptor;
      if (this.partialEraseAfter.has(id)) this.partialEraseAfter.delete(id);
      else this.partialEraseBefore.set(id, original);
      this.removeStrokeById(id);
      pieces.forEach((points) => {
        const piece: StrokeDescriptor = {
          ...original,
          id: 'stroke_cut_' + Date.now() + '_' + Math.random().toString(36).substring(2, 8),
          points,
          settings: { ...original.settings },
          createdAt: Date.now(),
        };
        this.addStrokeFromDescriptor(piece);
        this.partialEraseAfter.set(piece.id, piece);
      });
    }
    if (hits.length > 0) {
      this.ctx.markDirty();
    }
    return hits.length;
  }

  /**
   * Continuous Vacuum Stroke Purge
   * Raycasts / tests distance to all existing 3D stroke objects and purges intersected continuous strokes.
   */
  public purgeStrokesIntersecting(screenX: number, screenY: number, radiusWorld: number = 0.05): StrokeDescriptor[] {
    const purged: StrokeDescriptor[] = [];
    const raycaster = new THREE.Raycaster();
    const mouse = new THREE.Vector2(screenX, screenY);
    raycaster.setFromCamera(mouse, this.ctx.getCamera());

    // Collect all standalone stroke meshes + batch meshes
    const meshToStrokeId = new Map<THREE.Mesh, string>();
    const allMeshes: THREE.Mesh[] = [];
    for (const [id, data] of this.ctx.strokes.entries()) {
      for (const m of data.meshes) {
        meshToStrokeId.set(m, id);
        if (data.descriptor.settings.insectKind) m.traverse(child => meshToStrokeId.set(child as THREE.Mesh, id));
        allMeshes.push(m);
      }
    }
    for (const bm of this.batchManager.getBatchMeshes()) {
      allMeshes.push(bm);
    }

    const hitStrokeIds = new Set<string>();

    if (allMeshes.length > 0) {
      const intersects = raycaster.intersectObjects(allMeshes, false);
      for (const hit of intersects) {
        const hitObj = hit.object as THREE.Mesh;
        if (hitObj.userData?.isStrokeBatch) {
          const batchedId = this.batchManager.resolveStrokeIdFromIntersection(hit);
          if (batchedId) hitStrokeIds.add(batchedId);
        } else {
          const strokeId = meshToStrokeId.get(hitObj);
          if (strokeId) hitStrokeIds.add(strokeId);
        }
      }
    }

    // Also check distance from ray to stroke points for thin / line strokes (using AABB filter for batched strokes)
    const ray = raycaster.ray;
    const candidateBatchedIds = new Set(
      this.batchManager.getBatchedStrokesIntersectingRay(ray, Math.max(radiusWorld, 0.05))
    );

    for (const [id, data] of this.ctx.strokes.entries()) {
      if (hitStrokeIds.has(id)) continue;
      if (data.batchId && !candidateBatchedIds.has(id)) continue;
      const ls = this.ctx.getLayerState?.(data.descriptor.layerId);
      if (ls && (ls.locked || !ls.visible)) continue;

      const hitRadius = Math.max(radiusWorld, (data.descriptor.settings.size || 0.03) * 1.5);
      const hitRadiusSq = hitRadius * hitRadius;
      for (const pt of data.descriptor.points) {
        if (ray.distanceSqToPoint(pt.position) <= hitRadiusSq) {
          hitStrokeIds.add(id);
          break;
        }
      }
    }

    // Lines behind a 3D guide cannot be erased
    const shieldD = this.ctx.getShieldDistance?.(ray) ?? null;
    if (shieldD !== null) {
      for (const id of [...hitStrokeIds]) {
        const pts = this.ctx.strokes.get(id)?.descriptor.points;
        if (pts && distanceOfNearestPoint(ray, pts) > shieldD + 0.03) hitStrokeIds.delete(id);
      }
    }

    // Delete all hit strokes
    for (const id of hitStrokeIds) {
      const entry = this.ctx.strokes.get(id);
      if (entry) {
        purged.push(entry.descriptor);
        this.activeVacuumPurgedBatch.push(entry.descriptor);
        if (entry.batchId) {
          this.batchManager.removeBatchedStroke(id);
        }
        for (const m of entry.meshes) {
          disposeInsect(m);
          m.geometry.dispose();
          if (m.parent) m.parent.remove(m);
          else this.ctx.strokeRoot.remove(m);
        }
        this.ctx.strokes.delete(id);
      }
    }

    if (purged.length > 0) {
      this.ctx.markDirty();
    }

    return purged;
  }

  /**
   * Samples complete holistic DNA (color, size, opacity, material, shader, profile, pattern, physics)
   * from 3D stroke, model surface, or WebGL framebuffer
   */
  public sampleHolisticDNA(
    screenX: number,
    screenY: number,
    clientX?: number,
    clientY?: number
  ): HolisticStrokeDNA {
    // 1. Raycast against strokes in scene (standalone + batched)
    const raycaster = new THREE.Raycaster();
    raycaster.setFromCamera(new THREE.Vector2(screenX, screenY), this.ctx.getCamera());

    const allStrokeMeshes: THREE.Mesh[] = [];
    const meshToStrokeMap = new Map<THREE.Mesh, StrokeDescriptor>();
    for (const data of this.ctx.strokes.values()) {
      for (const m of data.meshes) {
        allStrokeMeshes.push(m);
        meshToStrokeMap.set(m, data.descriptor);
      }
    }
    for (const bm of this.batchManager.getBatchMeshes()) {
      allStrokeMeshes.push(bm);
    }

    const strokeHits = raycaster.intersectObjects(allStrokeMeshes, false);
    if (strokeHits.length > 0) {
      const topHit = strokeHits[0];
      const hitMesh = topHit.object as THREE.Mesh;
      let desc = meshToStrokeMap.get(hitMesh);
      if (!desc && hitMesh.userData?.isStrokeBatch) {
        const batchedId = this.batchManager.resolveStrokeIdFromIntersection(topHit);
        if (batchedId) desc = this.ctx.strokes.get(batchedId)?.descriptor;
      }
      if (desc) {
        const s = desc.settings;
        const colLinear = desc.points[0]?.colorLinear || [0.2, 0.7, 1.0];
        const hex = normalizeHexColor(s.color, '#38bdf8');
        const dna: HolisticStrokeDNA = {
          colorHex: hex,
          colorLinear: colLinear,
          size: s.size || 0.035,
          opacity: s.opacity ?? 1.0,
          materialType: s.materialType || 'shaded',
          shaderEffect: s.shaderEffect,
          roughness: s.roughness ?? 0.35,
          metalness: s.metalness ?? 0.15,
          emissiveIntensity: s.emissiveIntensity ?? 0,
          profile: s.profile || 'ribbon',
          patternType: s.patternType || 'none',
          patternScale: s.patternScale ?? 4.0,
          patternIntensity: s.patternIntensity ?? 1.0,
          pressure: desc.points[0]?.pressure ?? 0.8,
          strokeId: desc.id,
          layerId: desc.layerId,
          sourceType: 'stroke',
          timestamp: Date.now(),
        };
        this.ctx.onDNAInjected?.(dna);
        return dna;
      }
    }

    // 2. Read direct pixel from WebGL framebuffer
    const sampledHex = this.ctx.sampleColorAtScreen(screenX, screenY, clientX, clientY);
    const colObj = new THREE.Color(sampledHex);

    // 3. Check if 3D model mesh was hit
    const modelHit = this.ctx.raycastModel(screenX, screenY);
    let roughness = 0.5;
    let metalness = 0.1;
    let sourceType: 'model_mesh' | 'pixel_framebuffer' = 'pixel_framebuffer';

    if (modelHit && modelHit.hit && modelHit.mesh) {
      sourceType = 'model_mesh';
      const m = modelHit.mesh.material as any;
      if (m) {
        if (typeof m.roughness === 'number') roughness = m.roughness;
        if (typeof m.metalness === 'number') metalness = m.metalness;
      }
    }

    const dna: HolisticStrokeDNA = {
      colorHex: sampledHex,
      colorLinear: [colObj.r, colObj.g, colObj.b],
      size: 0.035,
      opacity: 1.0,
      materialType: sourceType === 'model_mesh' ? 'shaded' : 'shadeless',
      roughness,
      metalness,
      emissiveIntensity: 0,
      profile: 'ribbon',
      patternType: 'none',
      patternScale: 4.0,
      patternIntensity: 1.0,
      sourceType,
      timestamp: Date.now(),
    };

    this.ctx.onDNAInjected?.(dna);
    return dna;
  }

  /**
   * Cancel active stroke without committing to history (useful for multi-touch gesture handoff)
   */
  public cancelStroke(): void {
    const hadActiveMeshes = this.activeStrokeMeshes.length > 0;
    let removedCommittedStroke = false;
    this.ctx.resetActiveDrawingState();

    // Clean up active stroke meshes
    for (const mesh of this.activeStrokeMeshes) {
      mesh.geometry.dispose();
      mesh.parent?.remove(mesh);
    }
    this.activeStrokeMeshes = [];
    this.activePoints = [];

    // Clean up active batch if any segments were committed in this stroke
    for (const desc of this.activeStrokeBatch) {
      const entry = this.ctx.strokes.get(desc.id);
      if (entry) {
        if (entry.batchId) {
          this.batchManager.removeBatchedStroke(desc.id);
        }
        for (const m of entry.meshes) {
          disposeInsect(m);
          m.geometry.dispose();
          m.parent?.remove(m);
        }
        this.ctx.strokes.delete(desc.id);
        removedCommittedStroke = true;
      }
    }
    this.activeStrokeBatch = [];

    if (removedCommittedStroke) {
    } else if (hadActiveMeshes) {
    }
    if (removedCommittedStroke || hadActiveMeshes) this.ctx.markDirty();
  }

  /**
   * Clear all associated strokes completely
   */
  public clearAllStrokes(): void {
    // 1. Cancel in-progress strokes & clear active arrays
    this.cancelStroke();
    this.activePoints = [];
    this.activeStrokeMeshes = [];
    this.activeStrokeBatch = [];

    // 2. Dispose all batch chunks
    this.batchManager.disposeAll();

    // 3. Dispose meshes tracked in strokes map
    this.ctx.strokes.forEach(({ meshes }) => {
      meshes.forEach((m) => {
        disposeInsect(m);
        m.parent?.remove(m);
        if (m.geometry) {
          try { m.geometry.dispose(); } catch (_) {}
        }
        if (m.material) {
          try {
            if (Array.isArray(m.material)) m.material.forEach((mat) => mat.dispose());
            else m.material.dispose();
          } catch (_) {}
        }
      });
    });
    this.ctx.strokes.clear();

    // 4. Purge all child meshes from strokeRoot and worldStrokeRoot completely
    const purgeGroup = (grp: THREE.Group) => {
      while (grp.children.length > 0) {
        const child = grp.children[0];
        grp.remove(child);
        if ((child as any).geometry) {
          try { (child as any).geometry.dispose(); } catch (_) {}
        }
        if ((child as any).material) {
          try {
            if (Array.isArray((child as any).material)) {
              (child as any).material.forEach((mat: any) => mat.dispose());
            } else {
              (child as any).material.dispose();
            }
          } catch (_) {}
        }
      }
    };
    purgeGroup(this.ctx.strokeRoot);
    if (this.ctx.worldStrokeRoot) purgeGroup(this.ctx.worldStrokeRoot);
    if (this.ctx.cutoutRoot) purgeGroup(this.ctx.cutoutRoot);
    if (this.ctx.worldCutoutRoot) purgeGroup(this.ctx.worldCutoutRoot);
    this.ctx.markDirty();
  }

  /**
   * Delete strokes belonging to a specific layer
   */
  public deleteLayerStrokes(layerId: string): void {
    this.batchManager.deleteLayerBatches(layerId);

    const toDelete: string[] = [];
    this.ctx.strokes.forEach(({ descriptor, meshes }, id) => {
      if (descriptor.layerId === layerId) {
        meshes.forEach((m) => {
          if (m.parent) m.parent.remove(m);
          else this.ctx.strokeRoot.remove(m);
          disposeInsect(m);
          m.geometry.dispose();
        });
        toDelete.push(id);
      }
    });
    toDelete.forEach((id) => this.ctx.strokes.delete(id));
    this.ctx.filterHistoryForLayer(layerId);
    this.ctx.notifyHistory();
    if (toDelete.length > 0) {
      this.ctx.markDirty();
    }
  }

  /**
   * Recalculates and smooths mesh normals across stroke geometries and 3D model meshes,
   * ensuring that shading looks smooth and uncreased even after heavy paint accumulation.
   */
  public recalculateMeshNormals(layerId?: string): number {
    let count = 0;

    // Recalculate and update normals on stroke meshes
    this.ctx.strokes.forEach(({ descriptor, meshes }) => {
      if (!layerId || descriptor.layerId === layerId) {
        count += this.recalculateNormalsOfMeshes(meshes);
      }
    });

    return count;
  }

  /**
   * Same as recalculateMeshNormals, but only for these lines. Used when the pen lifts: only the new line(s) changed
   * shape, so only they need new shading (stress test 2026-11-20 on the S6 Lite: re-doing every line in the layer on each
   * pen lift made each new line slower, 0.7 s at 15 lines, 5.8 s at 150, and froze the app at 263).
   */
  public recalculateMeshNormalsFor(strokeIds: string[]): number {
    let count = 0;
    for (const id of strokeIds) {
      const entry = this.ctx.strokes.get(id);
      if (entry) count += this.recalculateNormalsOfMeshes(entry.meshes);
    }
    return count;
  }

  private recalculateNormalsOfMeshes(meshes: THREE.Mesh[]): number {
    let count = 0;
    meshes.forEach((mesh) => {
      if (mesh.geometry) {
        mesh.geometry.computeVertexNormals();
        // A tapped dot's centre came out NaN here and moving looks drew it black (owner 2026-11-20).
        repairNormals(mesh.geometry, mesh.geometry.getAttribute('position')?.count ?? 0);
        if (mesh.geometry.attributes.normal) {
          mesh.geometry.attributes.normal.needsUpdate = true;
        }
        count++;
      }
    });
    return count;
  }

  /**
   * Copies stroke curves belonging to the target layer (or all curves) to memory clipboard
   */
  public copyStrokes(layerId?: string): number {
    const targetId = layerId || this.ctx.getActiveLayerId();
    return this.copyMatchingStrokes((descriptor) => !targetId || descriptor.layerId === targetId);
  }

  /** Copies exactly these lines (for example the ones picked with the lasso). */
  public copyStrokeIds(ids: string[]): number {
    const wanted = new Set(ids);
    return this.copyMatchingStrokes((descriptor) => wanted.has(descriptor.id));
  }

  private copyMatchingStrokes(matches: (descriptor: StrokeDescriptor) => boolean): number {
    const copied: StrokeDescriptor[] = [];

    this.ctx.strokes.forEach(({ descriptor }) => {
      if (matches(descriptor)) {
        copied.push({
          ...descriptor,
          points: descriptor.points.map((p) => ({
            position: p.position.clone(),
            normal: p.normal.clone(),
            pressure: p.pressure,
            tangent: p.tangent ? p.tangent.clone() : undefined,
            surfaceOffset: p.surfaceOffset,
            time: p.time,
            isSurfaceHit: p.isSurfaceHit,
            uv: p.uv ? p.uv.clone() : undefined,
            hitMeshId: p.hitMeshId,
          })),
          settings: { ...descriptor.settings },
        });
      }
    });

    this.clipboardStrokes = copied;
    return copied.length;
  }

  /**
   * Pastes copied curves with a subtle spatial offset into the scene and registers into Undo history
   */
  public pasteStrokes(
    targetLayerId?: string,
    offset: THREE.Vector3 = new THREE.Vector3(0.08, 0.08, 0.02),
    mapPoint?: (point: StrokePoint) => void
  ): number {
    if (this.clipboardStrokes.length === 0) return 0;
    const layerId = targetLayerId || this.ctx.getActiveLayerId();
    const newBatch: StrokeDescriptor[] = [];
    const targetMeshes = this.ctx.getTargetMeshes();
    const activeLayerOpacity = this.ctx.getActiveLayerOpacity();

    for (const orig of this.clipboardStrokes) {
      const newId = 'stroke_copy_' + Date.now() + '_' + Math.random().toString(36).substring(2, 7);
      const newPoints = orig.points.map((p) => ({
        position: p.position.clone().add(offset),
        normal: p.normal.clone(),
        pressure: p.pressure,
        tangent: p.tangent ? p.tangent.clone() : undefined,
        surfaceOffset: p.surfaceOffset,
        time: performance.now(),
        isSurfaceHit: p.isSurfaceHit,
        uv: p.uv ? p.uv.clone() : undefined,
        hitMeshId: p.hitMeshId,
      }));

      if (mapPoint) newPoints.forEach(mapPoint);
      const desc: StrokeDescriptor = {
        id: newId,
        layerId,
        tool: orig.tool,
        points: newPoints,
        settings: { ...orig.settings },
        createdAt: Date.now(),
      };

      desc.settings.strokeSequenceIndex = this.ctx.nextStrokeSequence();
      const ls = this.ctx.getLayerState?.(layerId);
      const mat = this.ctx.materialCache.getStrokeMaterial(desc.settings, true, ls ? ls.opacity : activeLayerOpacity, ls?.blendMode);
      const geom = this.ctx.beadGenerator.generateGeometry(newPoints, desc.settings, targetMeshes);
      const mesh = new THREE.Mesh(geom, mat);
      if (ls) mesh.visible = ls.visible;
      const isTransparent = Array.isArray(mat) ? mat[0]?.transparent === true : (mat as any)?.transparent === true;
      mesh.renderOrder = 10 + (desc.settings.strokeSequenceIndex ?? 0);
      const strokeParent = this.getStrokeParent(desc.settings);
      strokeParent.add(mesh);
      if (desc.settings.materialType === 'cutout') {
        mesh.castShadow = false;
        mesh.receiveShadow = false;
        (mesh as any).userData = { ...(mesh as any).userData, isCutout: true };
        this.attachCutoutOutline(mesh);
      }

      this.ctx.strokes.set(newId, { descriptor: desc, meshes: [mesh] });
      newBatch.push(desc);
    }
    this.lastPastedIds = newBatch.map((desc) => desc.id);

    if (newBatch.length > 0) {
      this.ctx.pushUndoAction({
        type: 'create',
        strokes: newBatch,
      });
      this.ctx.clearRedoStacks();
      this.ctx.notifyHistory();
      this.ctx.markDirty();
    }

    return newBatch.length;
  }

  public getClipboardCount(): number {
    return this.clipboardStrokes.length;
  }

  /**
   * Raycast against stroke meshes (standalone + batched) to select a stroke by pointer
   */
  public raycastStroke(screenX: number, screenY: number): string | null {
    const coords = new THREE.Vector2(screenX, screenY);
    const raycaster = this.ctx.getRaycaster();
    raycaster.setFromCamera(coords, this.ctx.getCamera());

    const strokeMeshes: THREE.Mesh[] = [];
    const meshToStrokeId = new Map<THREE.Mesh, string>();

    this.ctx.strokes.forEach(({ meshes }, strokeId) => {
      for (const m of meshes) {
        strokeMeshes.push(m);
        meshToStrokeId.set(m, strokeId);
        if (m.userData.insect) m.traverse(child => meshToStrokeId.set(child as THREE.Mesh, strokeId));
      }
    });
    for (const bm of this.batchManager.getBatchMeshes()) {
      strokeMeshes.push(bm);
    }

    if (strokeMeshes.length === 0) return null;

    const intersects = raycaster.intersectObjects(strokeMeshes, true);
    if (intersects.length > 0) {
      const topHit = intersects[0];
      // A line behind a 3D guide cannot be picked
      const shieldD = this.ctx.getShieldDistance?.(raycaster.ray) ?? null;
      if (shieldD !== null && topHit.distance > shieldD + 0.03) return null;
      const hitMesh = topHit.object as THREE.Mesh;
      if (hitMesh.userData?.isStrokeBatch) {
        const batchedId = this.batchManager.resolveStrokeIdFromIntersection(topHit);
        if (batchedId) {
          this.batchManager.unbatchStroke(batchedId);
          return batchedId;
        }
      }
      return meshToStrokeId.get(hitMesh) || null;
    }
    return null;
  }

  /**
   * Set currently selected stroke and highlight it
   */
  public selectStroke(strokeId: string | null): StrokeDescriptor | null {
    this.selectedStrokeId = strokeId;

    // Clear old highlight
    if (this.selectionHighlightGroup) {
      this.ctx.helperRoot.remove(this.selectionHighlightGroup);
      this.selectionHighlightGroup.traverse((child: any) => {
        if (child.geometry) child.geometry.dispose();
        if (child.material) {
          if (Array.isArray(child.material)) child.material.forEach((m: any) => m.dispose());
          else child.material.dispose();
        }
      });
      this.selectionHighlightGroup = null;
    }

    if (!strokeId) {
      return null;
    }

    const stroke = this.ctx.strokes.get(strokeId);
    if (!stroke) {
      this.selectedStrokeId = null;
      return null;
    }

    if (stroke.batchId) {
      this.batchManager.unbatchStroke(strokeId);
    }

    return stroke.descriptor;
  }

  /**
   * Set selection highlight for multiple strokes (e.g. from lasso or layer selection)
   */
  public selectMultipleStrokes(strokeIds: string[]): THREE.Box3 | null {
    if (this.selectionHighlightGroup) {
      this.ctx.helperRoot.remove(this.selectionHighlightGroup);
      this.selectionHighlightGroup.traverse((child: any) => {
        if (child.geometry) child.geometry.dispose();
        if (child.material) {
          if (Array.isArray(child.material)) child.material.forEach((m: any) => m.dispose());
          else child.material.dispose();
        }
      });
      this.selectionHighlightGroup = null;
    }

    if (!strokeIds || strokeIds.length === 0) {
      this.selectedStrokeId = null;
      return null;
    }

    this.selectedStrokeId = strokeIds[0];
    const box = new THREE.Box3();
    for (const id of strokeIds) {
      const stroke = this.ctx.strokes.get(id);
      if (!stroke) continue;
      if (stroke.batchId) {
        this.batchManager.unbatchStroke(id);
      }
      for (const m of stroke.meshes) box.expandByObject(m);
    }
    return box.isEmpty() ? null : box;
  }

  public getSelectedStrokeId(): string | null {
    return this.selectedStrokeId;
  }

  public getSelectedStroke(): StrokeDescriptor | null {
    if (!this.selectedStrokeId) return null;
    const entry = this.ctx.strokes.get(this.selectedStrokeId);
    return entry ? entry.descriptor : null;
  }

  public deleteSelectedStroke(): boolean {
    if (!this.selectedStrokeId) return false;
    const stroke = this.ctx.strokes.get(this.selectedStrokeId);
    if (!stroke) return false;

    if (stroke.batchId) {
      this.batchManager.removeBatchedStroke(this.selectedStrokeId);
    }

    for (const m of stroke.meshes) {
      disposeInsect(m);
      if (m.parent) m.parent.remove(m);
      if (m.geometry) m.geometry.dispose();
      if (m.material) {
        if (Array.isArray(m.material)) m.material.forEach((mat: any) => mat.dispose());
        else m.material.dispose();
      }
    }

    this.ctx.pushUndoAction({
      type: 'erase',
      strokes: [stroke.descriptor],
    });
    this.ctx.clearRedoStacks();

    this.ctx.strokes.delete(this.selectedStrokeId);
    this.selectStroke(null);
    this.ctx.notifyHistory();
    this.ctx.markDirty();
    return true;
  }

  /**
   * Recreates a stroke mesh from its descriptor and registers it.
   * When `this.batchManager.isBulkLoading` is active, queues geometry into chunked batches.
   */
  public recreateStrokeFromDescriptor(desc: StrokeDescriptor): void {
    if (!desc || !desc.points || desc.points.length === 0) return;

    const firstPt = desc.points[0];
    const needsVectorConversion =
      !((firstPt.position as any) instanceof THREE.Vector3) ||
      !((firstPt.normal as any) instanceof THREE.Vector3) ||
      (firstPt.tangent !== undefined && !((firstPt.tangent as any) instanceof THREE.Vector3));

    const parsedPoints: StrokePoint[] = needsVectorConversion
      ? desc.points.map((p) => {
          const pos =
            (p.position as any) instanceof THREE.Vector3
              ? (p.position as unknown as THREE.Vector3)
              : new THREE.Vector3(
                  (p.position as any)?.x ?? 0,
                  (p.position as any)?.y ?? 0,
                  (p.position as any)?.z ?? 0
                );
          const norm =
            (p.normal as any) instanceof THREE.Vector3
              ? (p.normal as unknown as THREE.Vector3)
              : new THREE.Vector3(
                  (p.normal as any)?.x ?? 0,
                  (p.normal as any)?.y ?? 1,
                  (p.normal as any)?.z ?? 0
                );
          const tan = p.tangent
            ? (p.tangent as any) instanceof THREE.Vector3
              ? (p.tangent as unknown as THREE.Vector3)
              : new THREE.Vector3(
                  (p.tangent as any)?.x ?? 0,
                  (p.tangent as any)?.y ?? 0,
                  (p.tangent as any)?.z ?? 0
                )
            : undefined;

          return {
            ...p,
            position: pos,
            normal: norm,
            tangent: tan,
          };
        })
      : desc.points;

    desc.settings.strokeSequenceIndex = this.ctx.nextStrokeSequence();
    const ls = this.ctx.getLayerState?.(desc.layerId);
    const mat = this.ctx.materialCache.getStrokeMaterial(
      desc.settings,
      true,
      ls ? ls.opacity : this.ctx.getActiveLayerOpacity(),
      ls?.blendMode
    );
    const geom = this.ctx.beadGenerator.generateGeometry(
      parsedPoints,
      desc.settings,
      this.ctx.getTargetMeshes()
    );
    const isTransparent = Array.isArray(mat)
      ? mat[0]?.transparent === true
      : (mat as any)?.transparent === true;
    const renderOrder = 10 + (desc.settings.strokeSequenceIndex ?? 0);
    const strokeParent = this.getStrokeParent(desc.settings);
    const isCutout = desc.settings.materialType === 'cutout';
    const cutoutNeedsOutline =
      isCutout && (this.ctx.isCutoutOutlineVisible ? this.ctx.isCutoutOutlineVisible() : false);

    if (this.batchManager.isBulkLoading && !cutoutNeedsOutline && !isBotanical(desc.settings) && !isInsect(desc.settings)) {
      this.batchManager.queueGeometryForBatch({
        strokeId: desc.id,
        layerId: desc.layerId,
        geometry: geom,
        material: mat,
        settings: desc.settings,
        parentGroup: strokeParent,
        renderOrder,
        visible: ls ? ls.visible : true,
        isCutout,
        strokeRadius: (desc.settings.size || 0.02) * 0.5,
      });

      this.ctx.strokes.set(desc.id, {
        descriptor: needsVectorConversion ? { ...desc, points: parsedPoints } : desc,
        meshes: [],
        batchId: 'pending',
      });
      return;
    }

    const mesh = new THREE.Mesh(geom, mat);
    if (ls) mesh.visible = ls.visible;
    mesh.renderOrder = renderOrder;
    strokeParent.add(mesh);
    if (isCutout) {
      mesh.castShadow = false;
      mesh.receiveShadow = false;
      (mesh as any).userData = { ...(mesh as any).userData, isCutout: true };
      this.attachCutoutOutline(mesh);
    }

    if (isBotanical(desc.settings)) attachBotanical(mesh, parsedPoints, desc.settings, desc.id, false);
    if (isInsect(desc.settings)) attachInsect(mesh, parsedPoints, desc.settings);
    this.ctx.strokes.set(desc.id, {
      descriptor: needsVectorConversion ? { ...desc, points: parsedPoints } : desc,
      meshes: [mesh],
    });
    this.ctx.markDirty();
  }
}
