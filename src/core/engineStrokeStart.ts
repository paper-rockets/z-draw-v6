// Part of StudioEngine, moved out of studioEngine.ts to keep that file small.
// Each function runs as an engine method: studioEngine.ts calls it with .call(this, ...).
import type { StudioEngine } from './studioEngine';
import { isInsect } from './insectStrokes';
import * as THREE from 'three';
import { BrushSettings, Layer, StrokePoint, SymmetryMode, ToolType, SmoothingAlgorithm } from '../types';
import { SnapOptions } from './shapeSnapping';
import { refitStrokePoints } from './strokeFitting';
import { haptics } from '../utils/haptics';
import { REFIT_LEVELS } from './engineScratch';

/**
 * How Steady Stroke and Predictive Stroke are configured for this brush.
 *
 * Steady Stroke is a tether: the higher the level, the longer the offset
 * between the cursor and the stroke. Predictive Stroke is a level from 1 to
 * 5, which refits the drawn path to clean curves: the higher the level, the
 * more of the path is treated as tremor. Shape recognition is a separate
 * switch on top of that -- when it is on, a stroke that clearly meant to be a
 * line, circle, ellipse, triangle or rectangle is replaced by that shape, and
 * the level also decides how rough a sketch still counts as one.
 */
/**
 * Steady Stroke leash length in screen units (-1..1 across the view) for a level 0-200.
 * Level 200 is a leash about a sixth of the screen across -- enough for the
 * long calligraphic sweeps the highest settings are for.
 */
export function steadyTetherRadius(level: number): number {
  return (THREE.MathUtils.clamp(level, 0, 200) / 200) * 0.34;
}

export function getStabilization(this: StudioEngine, settings: BrushSettings): {
  algorithm: SmoothingAlgorithm;
  strength: number;
  tetherRadius: number;
  predictiveOn: boolean;
  predictiveLevel: number;
  recognizeShapes: boolean;
  angleSnapping: boolean;
  tolerance: number;
} {
  const steadyLevel = THREE.MathUtils.clamp(settings.steadyStrokeLevel ?? 0, 0, 200);
  const usingTether = steadyLevel > 0;
  const tetherRadius = steadyTetherRadius(steadyLevel);
  const predictiveLevel = THREE.MathUtils.clamp(Math.round(settings.predictiveLevel ?? 3), 1, 5);
  return {
    algorithm: usingTether ? 'lazy' : settings.smoothingAlgorithm || 'streamline',
    strength: settings.smoothingStrength ?? 0.55,
    tetherRadius,
    predictiveOn: settings.shapeSnapping === true,
    predictiveLevel,
    // Smoothing is the job. Replacing a stroke with a circle or a box is a
    // separate, deliberate choice, off unless asked for -- a stroke silently
    // turning into something else is startling when all you wanted was a
    // cleaner line.
    recognizeShapes: settings.shapeRecognition === true,
    angleSnapping: settings.angleSnapping !== false,
    tolerance: settings.shapeSnapTolerance ?? [0.08, 0.15, 0.24, 0.35, 0.48][predictiveLevel - 1],
  };
}

/**
 * Screen axes in world space, so a fitted line can be snapped to the
 * horizontal, vertical or diagonal the person was actually aiming at.
 */
export function getSnapOptions(this: StudioEngine, angleSnapping: boolean): SnapOptions {
  if (!angleSnapping) return {};
  const right = new THREE.Vector3();
  const up = new THREE.Vector3();
  this.camera.matrixWorld.extractBasis(right, up, new THREE.Vector3());
  return {
    screenRight: right,
    screenUp: up,
    isometricSnapping: true,
  };
}

/**
 * Find nearest endpoint or corner vertex among existing strokes.
 * Enables magnetic latching for stair steps, walls, and architectural frames.
 */
export function findNearestStrokeEndpoint(
  this: StudioEngine,
  point: THREE.Vector3,
  maxDistance: number = 0.12,
  layerId?: string
): THREE.Vector3 | null {
  if (this.strokes.size === 0) return null;

  let nearest: THREE.Vector3 | null = null;
  let minDistanceSq = maxDistance * maxDistance;

  const targetLayer = layerId || this.activeLayerId;
  const ptScreen = point.clone().project(this.camera);

  for (const { descriptor } of this.strokes.values()) {
    if (descriptor.layerId !== targetLayer) continue;
    const pts = descriptor.points;
    if (!pts || pts.length < 2) continue;

    // Candidate vertices to test: Start, End, and potential corner points
    const candidates: THREE.Vector3[] = [pts[0].position, pts[pts.length - 1].position];
    if (pts.length > 8) {
      candidates.push(pts[Math.floor(pts.length * 0.33)].position);
      candidates.push(pts[Math.floor(pts.length * 0.5)].position);
      candidates.push(pts[Math.floor(pts.length * 0.66)].position);
    }

    for (const cand of candidates) {
      const d3dSq = point.distanceToSquared(cand);
      if (d3dSq < minDistanceSq) {
        const candScreen = cand.clone().project(this.camera);
        const screenDist = Math.hypot(ptScreen.x - candScreen.x, ptScreen.y - candScreen.y);
        if (screenDist < 0.08 || d3dSq < 0.0036) {
          minDistanceSq = d3dSq;
          nearest = cand;
        }
      }
    }
  }

  return nearest ? nearest.clone() : null;
}

/**
 * Predictive Stroke, stage one: refit the drawn path to curves.
 *
 * Decimate away the samples that carry no information, keep genuine corners,
 * and least-squares fit cubic curves to what is left. The tremor is gone
 * because the fitted curve never had it -- and unlike damping the input, this
 * costs no lag, because the stroke has already been drawn.
 */
export function refitActiveStroke(this: StudioEngine, level: number): void {
  if (this.activePoints.length < 8) return;
  const refitted = refitStrokePoints(this.activePoints, REFIT_LEVELS[level - 1]);
  if (refitted.length >= 3) this.activePoints = refitted;
}

/**
 * Start a new paint stroke with smoothing and predictive latency compensation
 */
export function startStroke(
  this: StudioEngine,
  screenX: number,
  screenY: number,
  settings: BrushSettings,
  tool: ToolType,
  layer: Layer,
  pressure: number = 1.0,
  symmetry: SymmetryMode = 'none'
): void {
  // A replay is playing: the view can be turned, but nothing new is drawn or erased.
  if (this.drawingLocked) return;
  // Hidden or locked parent groups block drawing just like the layer itself.
  const layerState = this.currentLayers.some((l) => l.id === layer.id)
    ? this.getEffectiveLayerState(layer.id)
    : { visible: layer.visible, opacity: layer.opacity, locked: layer.locked, blendMode: layer.blendMode || 'normal' };
  if (layerState.locked || !layerState.visible) return;

  this.isDrawing = true;
  this.activePoints = [];
  this.activeStrokeMeshes = [];
  this.activeStrokeBatch = [];
  this.activeLayerId = layer.id;
  this.activeLayerOpacity = layerState.opacity;
  this.activeLayerBlendMode = layerState.blendMode;
  if (settings.drawingMode === 'spatial_3d' || tool === 'free_brush') this.showAirGhost(settings.spatialDepth ?? 0);

  // Reset Hold-to-Snap QuickShape state
  if (this.holdToSnapTimer) {
    clearTimeout(this.holdToSnapTimer);
    this.holdToSnapTimer = null;
  }
  this.quickShapeActive = false;
  this.quickShapeResult = null;
  this.quickShapeBasePoints = null;
  this.quickShapeCenter = null;
  this.quickShapeAnchorScreen = null;
  this.quickShapeInitialDist = 0.05;
  this.quickShapeInitialAngle = 0;

  // Reset smoothing filter state for clean stroke start
  this.strokeSmoother.reset();
  const stab = this.getStabilization(settings);
  this.lastRawScreen = { x: screenX, y: screenY, pressure };
  const smoothed = this.strokeSmoother.processPoint(
    screenX,
    screenY,
    pressure,
    stab.algorithm,
    stab.strength,
    performance.now(),
    stab.tetherRadius
  );

  this.lastScreenCoords = { x: smoothed.x, y: smoothed.y };
  this.lastCapturePoint = null;
  this.isOverAir = false;

  // Handle Eraser Mode: purges whole continuous strokes upon intersection
  if (tool === 'eraser') {
    this.activeVacuumPurgedBatch = [];
    this.strokePipeline.partialEraseBefore.clear();
    this.strokePipeline.partialEraseAfter.clear();
    this.eraseAt(smoothed.x, smoothed.y, (settings.size || 0.035) * 1.5);
    return;
  }

  const isSpatial = settings.drawingMode === 'spatial_3d' || tool === 'free_brush';
  const isDual = !!settings.stickAndAirDraw;
  let rayResult = isSpatial
    ? this.raycastSpatialPlane(smoothed.x, smoothed.y, settings.spatialDepth ?? 0)
    : this.raycastModel(smoothed.x, smoothed.y, settings);

  if ((!rayResult || !rayResult.hit) && isDual) {
    rayResult = this.raycastSpatialPlane(smoothed.x, smoothed.y, settings.spatialDepth ?? 0);
  }

  if (!rayResult || !rayResult.hit) {
    this.isOverAir = true;
    return;
  }

  this.currentDrawingDepth = rayResult.distance || 0;
  this.lastHitMesh = rayResult.mesh || null;
  if (rayResult.worldPoint) {
    this.lastSurfaceWorldPoint.copy(rayResult.worldPoint);
  } else {
    this.lastSurfaceWorldPoint.copy(this.cameraTarget);
  }

  // UV Texture Brush Mode
  if (tool === 'uv_brush' && rayResult.hit && rayResult.uv) {
    this.uvEngine.beginStroke(rayResult.uv, settings);
    this.uvEngine.paintTo(rayResult.uv, settings, smoothed.pressure);
    return;
  }

  this.strokeSequenceIndex = this.strokeSequenceIndex + 1;
  settings.strokeSequenceIndex = this.strokeSequenceIndex;
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('STUDIO_STROKE_STARTED'));
  }

  let startPointPos = rayResult.point.clone();
  this.activeStrokeSnappedStart = null;

  // Owner 2026-11-23 ('line assist is off yet it fixes my lines'): the start only jumps to a nearby line end while the Ruler
  // is on (the end snap further down already works that way); with every Line help switch off, a stroke starts where it was drawn.
  if (settings.straightLineMode) {
    const snapTarget = this.findNearestStrokeEndpoint(startPointPos, 0.12);
    if (snapTarget) {
      startPointPos.copy(snapTarget);
      this.activeStrokeSnappedStart = snapTarget.clone();
      haptics.trigger('snap');
    }
  }

  const isSurfaceHit = !isSpatial && (rayResult.mesh !== undefined);
  const firstPoint: StrokePoint = {
    position: startPointPos,
    normal: rayResult.normal.clone(),
    surfaceOffset: settings.surfaceOffset || 0.0045,
    pressure: smoothed.pressure,
    isSurfaceHit,
    uv: rayResult.uv ? rayResult.uv.clone() : undefined,
    hitMeshId: isSurfaceHit ? rayResult.mesh?.uuid : undefined,
    time: performance.now(),
    rayDistance: rayResult.distance,
  };
  this.activePoints.push(firstPoint);
  this.lastCapturePoint = firstPoint;

  // Instantiate symmetry stroke meshes
  const symmetryCount = isInsect(settings) ? 1 : this.getSymmetryCount(symmetry);
  for (let s = 0; s < symmetryCount; s++) {
    const mat = this.materialCache.getStrokeMaterial(settings, !isSpatial && !isDual, this.activeLayerOpacity, this.activeLayerBlendMode);
    const mesh = new THREE.Mesh(new THREE.BufferGeometry(), mat);
    // Paper Rockets-style Painter's Order: sequential renderOrder ensures crisp natural layering
    mesh.renderOrder = 10 + this.strokeSequenceIndex;
    this.addStrokeMesh(mesh, settings, this.strokeRoot);
    this.activeStrokeMeshes.push(mesh);
  }

  this.updateActiveStrokeGeometry(settings, symmetry);
}

/**
 * Cutout strokes go into their own group so the cutout pass can draw their
 * depth before the models; they stay in the same space as the stroke group
 * they would otherwise have joined.
 */
export function addStrokeMesh(this: StudioEngine, mesh: THREE.Mesh, settings: BrushSettings, strokeParent: THREE.Group): void {
  if (settings.materialType !== 'cutout') {
    strokeParent.add(mesh);
    return;
  }
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  mesh.userData.isCutout = true;
  (strokeParent === this.worldStrokeRoot ? this.worldCutoutRoot : this.cutoutRoot).add(mesh);
}
