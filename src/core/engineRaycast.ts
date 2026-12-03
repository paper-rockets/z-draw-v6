// Part of StudioEngine, moved out of studioEngine.ts to keep that file small.
// Each function runs as an engine method: studioEngine.ts calls it with .call(this, ...).
import type { StudioEngine, RaycastResult } from './studioEngine';
import * as THREE from 'three';
import { BrushSettings, StrokePoint, ToolType } from '../types';
import { isSheet } from './sheets';
import { FastSurfaceRaycaster } from './FastSurfaceRaycaster';
import { _camDirScratch, _ndcScratch, _worldNormalScratch, _worldPointScratch, _localPointScratch, _localNormalScratch, _invModelMatrix, _planeNormalScratch, _planeCenterScratch, _planeScratch, _rayHitScratch, _uvScratch, _cursorUp, _cursorQuat, _cursorNormal, _tipScreen, _tipEdge, _tipRight } from './engineScratch';

/**
 * Screen-to-World Raycast Transformation:
 * Maps client mouse/stylus coordinates (px, py) to 3D world hit point and smooth interpolated normal.
 */
export function screenToWorld(
  this: StudioEngine,
  clientX: number,
  clientY: number,
  isSpatial: boolean = false,
  spatialDepth: number = 6.0
): StrokePoint | null {
  const rect = this.cachedRect || this.refreshRect();
  const ndcX = ((clientX - rect.left) / rect.width) * 2 - 1;
  const ndcY = -((clientY - rect.top) / rect.height) * 2 + 1;

  // Raycast results are pooled and mutated in place, so every vector that
  // escapes this method is cloned.
  if (isSpatial) {
    const res = this.raycastSpatialPlane(ndcX, ndcY, spatialDepth);
    if (!res) return null;
    return {
      position: res.worldPoint.clone(),
      normal: res.worldNormal.clone(),
      surfaceOffset: 0.002,
      pressure: 0.5,
      isSurfaceHit: false,
      time: performance.now(),
    };
  } else {
    const res = this.raycastModel(ndcX, ndcY);
    if (!res || !res.hit) return null;
    return {
      position: res.worldPoint.clone(),
      normal: res.worldNormal.clone(),
      surfaceOffset: 0.004,
      pressure: 0.5,
      uv: res.uv ? res.uv.clone() : undefined,
      hitMeshId: res.mesh?.uuid,
      isSurfaceHit: true,
      time: performance.now(),
    };
  }
}

/**
 * Fast Hover Detection:
 * Returns true if cursor is currently pointing over a valid 3D drawable mesh polygon
 */
export function checkHover(this: StudioEngine, clientX: number, clientY: number): boolean {
  const rect = this.cachedRect || this.refreshRect();
  const ndcX = ((clientX - rect.left) / rect.width) * 2 - 1;
  const ndcY = -((clientY - rect.top) / rect.height) * 2 + 1;
  const res = this.raycastModel(ndcX, ndcY);
  return !!(res && res.hit);
}

export function getCursorScreenPos(this: StudioEngine): { x: number; y: number; visible: boolean } {
  if (!this.cursorDecal || !this.cursorDecal.visible || !this.camera) {
    return { x: 0, y: 0, visible: false };
  }
  const pos = this.cursorDecal.position.clone();
  pos.project(this.camera);
  const rect = this.renderer?.domElement?.getBoundingClientRect();
  const width = rect?.width || (typeof window !== 'undefined' ? window.innerWidth : 1280);
  const height = rect?.height || (typeof window !== 'undefined' ? window.innerHeight : 800);
  const left = rect?.left || 0;
  const top = rect?.top || 0;
  const x = left + (pos.x * 0.5 + 0.5) * width;
  const y = top + (-pos.y * 0.5 + 0.5) * height;
  return { x: Math.round(x), y: Math.round(y), visible: true };
}

/**
 * Raycasts onto a free 3D virtual construction plane in space (Air Draw mode)
 */
/**
 * Raycasts onto the camera-facing spatial drawing plane.
 *
 * Called once per stroke sub-sample (up to 48x per pointer move), so it computes
 * into module scratch and returns a reused result object. Callers that retain the
 * vectors past the current call must clone them - startStroke/addStrokePoint do.
 */
export function raycastSpatialPlane(this: StudioEngine, screenX: number, screenY: number, depthOffset: number = 0): RaycastResult {
  _ndcScratch.set(screenX, screenY);
  this.raycaster.setFromCamera(_ndcScratch, this.camera);

  this.camera.getWorldDirection(_planeNormalScratch);
  _planeNormalScratch.negate().normalize(); // Facing camera
  _planeCenterScratch.copy(this.cameraTarget).addScaledVector(_planeNormalScratch, depthOffset);
  _planeScratch.setFromNormalAndCoplanarPoint(_planeNormalScratch, _planeCenterScratch);

  const hit = this.raycaster.ray.intersectPlane(_planeScratch, _rayHitScratch);
  if (!hit) {
    this.raycaster.ray.at(5.0, _rayHitScratch);
  }

  // Apply +0.002 plane elevation offset
  _worldPointScratch.copy(_rayHitScratch).addScaledVector(_planeNormalScratch, 0.002);

  _invModelMatrix.copy(this.modelRoot.matrixWorld).invert();
  _localPointScratch.copy(_worldPointScratch).applyMatrix4(_invModelMatrix);
  _localNormalScratch.copy(_planeNormalScratch).transformDirection(_invModelMatrix).normalize();

  const out = this.raycastResult;
  out.hit = true;
  out.point = _localPointScratch;
  out.worldPoint = _worldPointScratch;
  out.normal = _localNormalScratch;
  out.worldNormal = _planeNormalScratch;
  out.uv = _uvScratch.set(0.5, 0.5);
  out.mesh = undefined;
  out.distance = this.raycaster.ray.origin.distanceTo(_worldPointScratch);
  return out;
}

/**
 * Raycasts from screen coordinates (normalized -1 to 1) onto front-facing model polygons
 * with BVH acceleration and smooth barycentric normal interpolation.
 */
/**
 * Checks whether an object is a child or descendant of any stroke/cutout root
 */
export function isStrokeDescendant(this: StudioEngine, obj: THREE.Object3D): boolean {
  let curr: THREE.Object3D | null = obj.parent;
  while (curr) {
    if (
      curr === this.strokeRoot ||
      curr === this.cutoutRoot ||
      curr === this.worldStrokeRoot ||
      curr === this.worldCutoutRoot
    ) {
      return true;
    }
    curr = curr.parent;
  }
  return false;
}

function lineBatchHitTreeStale(mesh: THREE.Mesh): boolean {
  const geometry = mesh.geometry as THREE.BufferGeometry & { boundsTree?: unknown };
  const version = (geometry.attributes.position as THREE.BufferAttribute | undefined)?.version ?? 0;
  return !geometry.boundsTree || geometry.userData.zdBvhVersion !== version;
}

// (Re)build the fast hit tree of one drawn-line batch (new batch, or its lines changed).
function buildLineBatchHitTree(engine: StudioEngine, mesh: THREE.Mesh): void {
  const geometry = mesh.geometry;
  geometry.computeBoundingBox();
  engine.fastRaycaster.updateMeshBVH(mesh, true);
  geometry.userData.zdBvhVersion = (geometry.attributes.position as THREE.BufferAttribute | undefined)?.version ?? 0;
}

/**
 * Owner 2026-10-27: the first "On model" touch on the opened plane froze the Tab S6 Lite ~4 s while every
 * batch's hit tree was built. Call after a PaperRockets drawing opens: builds them one batch per idle
 * moment so they are ready before the pen lands. Keeps checking a while, as batches can arrive late.
 */
export function warmLineBatchHitTrees(this: StudioEngine): void {
  let quiet = 0;
  const started = performance.now();
  const step = () => {
    if (!this.paperrocketsBeforeRender || performance.now() - started > 60000) return;
    const batches = this.strokePipeline?.batchManager?.getBatchMeshes?.() ?? [];
    const stale = batches.find(lineBatchHitTreeStale);
    if (stale) { buildLineBatchHitTree(this, stale); quiet = 0; }
    else if (++quiet > 6) return;
    later(step, stale ? 0 : 500);
  };
  later(step, 500);
}

function later(fn: () => void, delayMs: number): void {
  const w = window as Window & { requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number };
  setTimeout(() => (w.requestIdleCallback ? w.requestIdleCallback(fn, { timeout: 1000 }) : fn()), delayMs);
}

/**
 * Rebuilds the reused raycast target list in place.
 *
 * The previous implementation spread three arrays into a fresh array on every
 * call; raycastModel runs up to 48x per pointer move, so that alone produced
 * hundreds of short-lived arrays per second of drawing.
 */
export function collectRaycastTargets(this: StudioEngine, surfaceTarget?: 'sheet' | 'model'): THREE.Mesh[] {
  const targets = this.raycastTargetScratch;
  targets.length = 0;

  if (surfaceTarget === 'sheet') {
    const sheet = this.drawingPlaneMesh;
    if (sheet?.visible && sheet.geometry) targets.push(sheet);
    return targets;
  }

  // Ensure targetMeshes has all active visible meshes (strictly excluding drawn strokes & stroke batches)
  if (!this.targetMeshes || this.targetMeshes.length === 0) {
    this.targetMeshes = [];
    this.modelRoot.traverse((child) => {
      if (
        child instanceof THREE.Mesh &&
        child.geometry &&
        child.visible &&
        child.name !== 'UV_Overlay' &&
        child.name !== 'ModelGroundContactShadow' &&
        !child.userData?.isHelper &&
        !child.userData?.isStrokeBatch &&
        !child.userData?.isStroke &&
        !child.userData?.isCutout &&
        !this.isStrokeDescendant(child) &&
        (!isSheet(child) || child === this.drawingPlaneMesh)
      ) {
        this.targetMeshes.push(child);
      }
    });
  }

  const hasRealModel = this.targetMeshes.some(
    (m) =>
      m.name !== 'DrawingPlaneCanvas' &&
      m !== this.drawingPlaneMesh &&
      !m.userData?.isDrawingPlane &&
      !m.userData?.isStrokeBatch &&
      !m.userData?.isStroke &&
      !m.userData?.isCutout &&
      !this.isStrokeDescendant(m)
  );

  for (let i = 0; i < this.targetMeshes.length; i++) {
    const mesh = this.targetMeshes[i];
    if (!mesh || !mesh.visible || !mesh.geometry) continue;
    // When an actual 3D model is active, the starter canvas must not occlude or steal hits.
    // Sheets the person made on purpose always catch the pen; only the active one is a target.
    if (isSheet(mesh) && (mesh !== this.drawingPlaneMesh || (hasRealModel && mesh.userData?.isDefaultCanvas))) {
      continue;
    }
    if (surfaceTarget === 'model' && isSheet(mesh)) continue;
    targets.push(mesh);
  }

  // Owner 2026-10-26: a PaperRockets drawing (the plane) is made of drawn lines, which are never targets above,
  // so Surface drawing fell through to the sheet or the air. While one is open, its line batches catch the pen too.
  if (surfaceTarget === 'model' && this.paperrocketsBeforeRender) {
    const batches = this.strokePipeline?.batchManager?.getBatchMeshes?.() ?? [];
    for (let i = 0; i < batches.length; i++) {
      const mesh = batches[i];
      if (lineBatchHitTreeStale(mesh)) buildLineBatchHitTree(this, mesh);
      targets.push(mesh);
    }
  }

  // Include active loft guides, scaffolding collision meshes, and guide collider meshes
  if (this.loftEngine) {
    const guides = this.loftEngine.getActiveGuideMeshes();
    for (let i = 0; i < guides.length; i++) targets.push(guides[i]);
  }
  if (this.scaffoldingEngine) {
    const colliders = this.scaffoldingEngine.getActiveColliderMeshes();
    for (let i = 0; i < colliders.length; i++) targets.push(colliders[i]);
  }
  for (const colliderMesh of this.guideColliderMeshes.values()) {
    if (colliderMesh.visible) targets.push(colliderMesh);
  }

  return targets;
}

/**
 * Raycasts from screen coordinates (normalized -1 to 1) onto front-facing model
 * polygons with BVH acceleration, seam-bridging fallback, and smooth barycentric normal interpolation.
 *
 * Powered by FastSurfaceRaycaster: evaluates directly in mesh local-space with
 * boundsTree.raycastFirst, dynamic distance pruning, and inlined Cramer's Rule math.
 *
 * Hot path: returns a reused result object backed by module scratch vectors.
 * Callers that retain the geometry must clone it before the next raycast.
 */
export function raycastModel(
  this: StudioEngine,
  screenX: number,
  screenY: number,
  settings?: BrushSettings
): RaycastResult | null {
  const target = settings ? (settings.surfaceTarget ?? (this.drawingPlaneMesh?.visible ? 'sheet' : 'model')) : undefined;
  const allRaycastTargets = this.collectRaycastTargets(target);
  if (allRaycastTargets.length === 0) {
    return null;
  }

  const seamBridgingEnabled =
    settings?.raycastSeamBridging !== undefined
      ? settings.raycastSeamBridging
      : this.profile.seamBridging;

  const hit = this.fastRaycaster.intersect(screenX, screenY, allRaycastTargets, {
    seamBridging: seamBridgingEnabled,
    doubleSided: settings?.doubleSidedRaycast !== false,
    barycentricNormals: settings?.barycentricNormals !== false,
  });

  if (!hit) {
    return null;
  }

  const mesh = hit.mesh;
  const worldNormal = _worldNormalScratch.copy(hit.normal);

  // Ensure normal points outward towards camera
  this.camera.getWorldPosition(_camDirScratch);
  _camDirScratch.sub(hit.point).normalize();
  if (worldNormal.dot(_camDirScratch) < 0) {
    worldNormal.negate();
  }

  // Apply surface elevation bias for 3D models to eradicate z-fighting
  // A thick line on a faceted model sank into the surface between hit points (owner 2026-10-29): lift model hits
  // by a quarter of the brush size (at most 2 cm). The sheet keeps its small bias.
  const sizeLift = settings && mesh !== this.drawingPlaneMesh && !isSheet(mesh) ? Math.min(0.02, (settings.size ?? 0) * 0.25) : 0;
  const surfaceOffset = Math.max(settings?.surfaceOffset ?? 0.0045, sizeLift);
  _worldPointScratch.copy(hit.point).addScaledVector(worldNormal, surfaceOffset);

  // Transform into local modelRoot coordinate space
  _invModelMatrix.copy(this.modelRoot.matrixWorld).invert();
  _localPointScratch.copy(_worldPointScratch).applyMatrix4(_invModelMatrix);
  _localNormalScratch.copy(worldNormal).transformDirection(_invModelMatrix).normalize();

  let uv = hit.uv;
  if (!uv && hit.point) {
    const u = 0.5 + Math.atan2(_localPointScratch.z, _localPointScratch.x) / (2 * Math.PI);
    const v = 0.5 - Math.asin(Math.max(-1, Math.min(1, _localPointScratch.y / 2.0))) / Math.PI;
    uv = _uvScratch.set(u, v);
  }

  const result = this.raycastResult;
  result.hit = true;
  result.point = _localPointScratch;
  result.worldPoint = _worldPointScratch;
  result.normal = _localNormalScratch;
  result.worldNormal = worldNormal;
  result.uv = uv;
  result.mesh = mesh;
  result.distance = hit.distance;

  // Dispatch RAY_HIT event for ecosystem telemetry.
  // Constructing a CustomEvent per hit is pure waste when nobody is listening,
  // so it is gated on an explicit opt-in flag set by whoever subscribes.
  if (typeof window !== 'undefined' && (window as any).__RAY_HIT_TELEMETRY__) {
    window.dispatchEvent(
      new CustomEvent('RAY_HIT', {
        detail: {
          point: _worldPointScratch.clone(),
          normal: worldNormal.clone(),
          uv: uv ? uv.clone() : undefined,
          meshName: mesh.name || mesh.uuid,
        },
      })
    );
  }

  return result;
}

/**
 * Updates the 3D Cursor Decal Ring
 */
export function updateCursor(this: StudioEngine, screenX: number, screenY: number, brushSize: number, settings?: BrushSettings, tool?: ToolType): void {
  const isSpatial = settings?.drawingMode === 'spatial_3d' || tool === 'free_brush';
  let result = null;

  if (this.isDrawing && this.lastSurfaceWorldPoint && this.lastCapturePoint) {
    // Fast path while actively drawing: reuse current hit point and normal without re-raycasting entire scene
    const r = this.raycastResult;
    r.hit = true;
    r.worldPoint = this.lastSurfaceWorldPoint;
    r.worldNormal = this.lastCapturePoint.normal;
    result = r;
  } else {
    result = isSpatial
      ? this.raycastSpatialPlane(screenX, screenY, settings?.spatialDepth ?? 0)
      : this.raycastModel(screenX, screenY, settings);

    if ((!result || !result.hit) && settings?.stickAndAirDraw) {
      result = this.raycastSpatialPlane(screenX, screenY, settings?.spatialDepth ?? 0);
    }
  }

  if (result && result.worldPoint) {
    this.cursorDecal.visible = true;
    this.cursorDecal.position.copy(result.worldPoint).addScaledVector(result.worldNormal, 0.005);

    // Orient cursor ring along surface/plane normal (scratch objects: this runs
    // on every hover pointer-move event).
    _cursorNormal.copy(result.worldNormal).normalize();
    _cursorQuat.setFromUnitVectors(_cursorUp, _cursorNormal);
    this.cursorDecal.setRotationFromQuaternion(_cursorQuat);

    const radius = settings?.profile === 'tube'
      ? brushSize
      : brushSize * 1.2 * (settings?.brushWidthMultiplier ?? 1.0);
    // Owner 2026-11-15: the white ring was too big; it is drawn at half size now.
    const ring = radius * 0.5;
    this.cursorDecal.scale.set(ring, ring, ring);
  } else {
    this.cursorDecal.visible = false;
  }
  this.markDirty();
}

/**
 * Where the line being drawn currently ends on screen (pixels inside the canvas) and about how
 * wide it is there. The pen prediction tail is drawn from this point to the pen tip.
 */
export function getActiveStrokeTip(this: StudioEngine, settings: BrushSettings): { x: number; y: number; widthPx: number } | null {
  if (!this.isDrawing) return null;
  const pts = this.activePoints;
  const last = pts[pts.length - 1];
  if (!last) return null;
  const el = this.renderer.domElement;
  const w = el.clientWidth;
  const h = el.clientHeight;
  if (w < 1 || h < 1) return null;
  _tipScreen.copy(last.position).project(this.camera);
  if (_tipScreen.z > 1) return null;
  const radius = settings.profile === 'tube'
    ? settings.size
    : settings.size * 1.2 * (settings.brushWidthMultiplier ?? 1.0);
  _tipRight.setFromMatrixColumn(this.camera.matrixWorld, 0);
  _tipEdge.copy(last.position).addScaledVector(_tipRight, radius).project(this.camera);
  const radiusPx = Math.hypot(((_tipEdge.x - _tipScreen.x) / 2) * w, ((_tipEdge.y - _tipScreen.y) / 2) * h);
  const pressure = THREE.MathUtils.clamp(last.pressure ?? 0.5, 0, 1);
  return {
    x: ((_tipScreen.x + 1) / 2) * w,
    y: ((1 - _tipScreen.y) / 2) * h,
    widthPx: THREE.MathUtils.clamp(radiusPx * 2 * (0.45 + 0.55 * pressure), 1.5, 120),
  };
}

export function hideCursor(this: StudioEngine): void {
  if (this.cursorDecal.visible) {
    this.cursorDecal.visible = false;
    this.markDirty();
  }
}

/**
 * Raycast against 3D models and strokes to find the nearest world-space surface point.
 */
export function raycastWorldPoint(this: StudioEngine, screenX: number, screenY: number): THREE.Vector3 | null {
  // 1. Raycast 3D model meshes
  const hit = this.raycastModel(screenX, screenY);
  if (hit && hit.point) {
    return hit.point.clone();
  }
  // 2. Raycast stroke meshes
  const coords = new THREE.Vector2(screenX, screenY);
  this.raycaster.setFromCamera(coords, this.camera);
  const strokeMeshes: THREE.Mesh[] = [];
  this.strokes.forEach(({ meshes }) => {
    for (const m of meshes) {
      strokeMeshes.push(m);
    }
  });
  if (strokeMeshes.length > 0) {
    const intersects = this.raycaster.intersectObjects(strokeMeshes, true);
    if (intersects.length > 0) {
      return intersects[0].point.clone();
    }
  }
  return null;
}
