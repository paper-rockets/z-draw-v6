// Part of StudioEngine, moved out of studioEngine.ts to keep that file small.
// Each function runs as an engine method: studioEngine.ts calls it with .call(this, ...).
import { isBotanical, attachBotanical } from './botanicalStrokes';
import { isInsect, attachInsect } from './insectStrokes';
import type { StudioEngine } from './studioEngine';
import * as THREE from 'three';
import { BrushSettings, StrokeDescriptor, StrokePoint, SymmetryMode, ToolType } from '../types';
import { ShapeSnappingEngine, fitPolylineOrStraightLine } from './shapeSnapping';
import { refitStrokePoints } from './strokeFitting';
import { haptics } from '../utils/haptics';
import { REFIT_LEVELS, _camDirScratch, _ndcScratch, _worldPointScratch, _localPointScratch, _localNormalScratch, _invModelMatrix, _planeNormalScratch, _planeScratch, _rayHitScratch, _uvScratch } from './engineScratch';

/**
 * Continue painting stroke with smoothed screen coordinates, high-frequency raycasting interpolation,
 * predictive mesh contact compensation, & anti-air gap segment splitting
 */
export function addStrokePoint(
  this: StudioEngine,
  screenX: number,
  screenY: number,
  settings: BrushSettings,
  tool: ToolType,
  pressure: number = 1.0,
  symmetry: SymmetryMode = 'none',
  skipGeometryUpdate: boolean = false,
  isCoalescedPoint: boolean = false
): void {
  if (!this.isDrawing) return;

  // Apply live stabilization: the Steady Stroke tether when it is on, or the
  // brush preset's own damping filter otherwise.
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

  // Eraser continuous sweep
  if (tool === 'eraser') {
    this.eraseAt(smoothed.x, smoothed.y, (settings.size || 0.035) * 1.5);
    return;
  }

  const targetX = smoothed.x;
  const targetY = smoothed.y;
  const targetPressure = smoothed.pressure;

  // QuickShape / Hold-to-Snap Active Manipulation
  //
  // The adjustment is measured from the shape's own centre, not from the
  // finger's anchor point: dragging away from the centre grows the shape and
  // swinging around it rotates. Measuring from the anchor meant a one-pixel
  // wobble was read as a full atan2 angle, so a snapped circle span-rotated
  // the instant you held still, and the old scale term grew one way and
  // shrank at half speed the other.
  if (this.quickShapeActive && this.quickShapeBasePoints && this.quickShapeCenter && this.quickShapeAnchorScreen) {
    const centerScreen = this.quickShapeCenter.clone().project(this.camera);
    const curDx = targetX - centerScreen.x;
    const curDy = targetY - centerScreen.y;
    const curDist = Math.max(1e-4, Math.hypot(curDx, curDy));

    // Dead zone: below this the hand is just resting, so hold the shape still.
    const travel = Math.hypot(targetX - this.quickShapeAnchorScreen.x, targetY - this.quickShapeAnchorScreen.y);
    if (travel < 0.012) {
      return;
    }

    const scale = THREE.MathUtils.clamp(curDist / this.quickShapeInitialDist, 0.15, 6.0);
    let rotAngle = Math.atan2(curDy, curDx) - this.quickShapeInitialAngle;
    // Keep the rotation on the short way round so it never spins past PI.
    rotAngle = Math.atan2(Math.sin(rotAngle), Math.cos(rotAngle));

    const avgNorm = this.quickShapeBasePoints[0]?.normal || new THREE.Vector3(0, 1, 0);
    // The shape turns around its surface normal. When that normal points away
    // from the camera the same turn looks mirrored on screen, so flip the
    // angle and the shape always follows the finger.
    this.camera.getWorldDirection(_camDirScratch);
    const facing = avgNorm.dot(_camDirScratch) > 0 ? -1 : 1;
    this.activePoints = ShapeSnappingEngine.transformSnappedPoints(
      this.quickShapeBasePoints,
      this.quickShapeCenter,
      scale,
      rotAngle * facing,
      avgNorm
    );
    this.updateActiveStrokeGeometry(settings, symmetry);
    return;
  }

  // Dwell detection: holding still at the end of a stroke, at a level that
  // recognises shapes, offers the shape before the pen is even lifted.
  const isDwellEligible =
    ((stab.predictiveOn && stab.recognizeShapes) || settings.straightLineMode) &&
    !this.quickShapeActive &&
    this.activePoints.length >= 4;

  if (isDwellEligible) {
    if (this.holdToSnapTimer) {
      clearTimeout(this.holdToSnapTimer);
    }
    const anchorX = targetX;
    const anchorY = targetY;
    this.holdToSnapTimer = setTimeout(() => {
      if (this.isDrawing && this.activePoints.length >= 4 && !this.quickShapeActive) {
        if (settings.straightLineMode) {
          const snapOpts = this.getSnapOptions(settings.angleSnapping !== false);
          const snappedPoints = fitPolylineOrStraightLine(
            this.activePoints,
            0.40,
            {
              ...snapOpts,
              snapStartTo: this.activeStrokeSnappedStart || undefined,
            }
          );
          this.activePoints = snappedPoints;
          this.updateActiveStrokeGeometry(settings, symmetry);
          haptics.trigger('snap');
          return;
        }

        // Same two stages as on release: tidy the path, then read its intent.
        const tidied = refitStrokePoints(
          this.activePoints,
          REFIT_LEVELS[Math.min(stab.predictiveLevel, 3) - 1]
        );
        const snapRes = ShapeSnappingEngine.snapStroke(
          tidied,
          stab.tolerance,
          this.getSnapOptions(stab.angleSnapping)
        );
        if (snapRes.detectedShape !== 'none') {
          this.quickShapeActive = true;
          this.quickShapeResult = snapRes;
          this.quickShapeBasePoints = snapRes.snappedPoints.map((p) => ({
            ...p,
            position: p.position.clone(),
            normal: p.normal.clone(),
          }));
          this.quickShapeCenter = snapRes.center || snapRes.snappedPoints[0].position.clone();
          this.quickShapeAnchorScreen = { x: anchorX, y: anchorY };
          const snapCenterScreen = this.quickShapeCenter.clone().project(this.camera);
          const anchorDx = anchorX - snapCenterScreen.x;
          const anchorDy = anchorY - snapCenterScreen.y;
          // Floor the reference distance so a snap that happens with the pen
          // sitting on the shape's centre cannot divide scale by ~zero.
          this.quickShapeInitialDist = Math.max(0.02, Math.hypot(anchorDx, anchorDy));
          this.quickShapeInitialAngle = Math.atan2(anchorDy, anchorDx);
          this.activePoints = snapRes.snappedPoints;
          this.updateActiveStrokeGeometry(settings, symmetry);
          this.onShapeSnapped?.(snapRes);
          haptics.trigger('snap');
        }
      }
    }, 400);
  }

  if (!this.lastScreenCoords) {
    this.lastScreenCoords = { x: targetX, y: targetY };
  }

  const dx = targetX - this.lastScreenCoords.x;
  const dy = targetY - this.lastScreenCoords.y;
  const screenDist = Math.hypot(dx, dy);

  // While the pen wobbles inside the Steady Stroke leash the brush does not
  // move at all. Nothing has changed, so skip the raycast and the geometry
  // rebuild rather than piling up points on top of each other.
  if (stab.tetherRadius > 0 && screenDist < 1e-5 && this.activePoints.length > 0) {
    return;
  }

  const isSpatial = settings.drawingMode === 'spatial_3d' || tool === 'free_brush';
  const isDual = !!settings.stickAndAirDraw;
  const isDrawingPlane = isSpatial || (this.lastHitMesh !== null && (this.lastHitMesh === this.drawingPlaneMesh || this.lastHitMesh.name === 'DrawingPlaneCanvas'));

  // Sub-sample screen movements so fast sweeps calculate surface contact points smoothly.
  // When processing hardware coalesced points (S-Pen at 120-240Hz), or when drawing on a flat
  // canvas / spatial plane, we evaluate exactly 1 raycast per point: this prevents straight-line
  // chord pinning and lets the 3D Catmull-Rom spline construct smooth, jitter-free curves.
  const sampleDensity = settings.raycastSampleDensity || 'high';
  const requestedMaxSteps = sampleDensity === 'ultra' ? 6 : sampleDensity === 'standard' ? 2 : 4;
  const densityMaxSteps = Math.min(requestedMaxSteps, this.profile.maxStrokeSubSteps);
  const maxStepDist = sampleDensity === 'ultra' ? 0.005 : 0.008;
  const steps = (isCoalescedPoint || isDrawingPlane) ? 1 : Math.min(densityMaxSteps, Math.max(1, Math.ceil(screenDist / maxStepDist)));

  let missStreak = 0;

  for (let step = 1; step <= steps; step++) {
    const alpha = step / steps;
    const currX = this.lastScreenCoords.x + dx * alpha;
    const currY = this.lastScreenCoords.y + dy * alpha;
    const currPressure = targetPressure;

    let rayResult = isSpatial
      ? this.raycastSpatialPlane(currX, currY, settings.spatialDepth ?? 0)
      : this.raycastModel(currX, currY, settings);

    // UV Texture Brush Mode
    if (tool === 'uv_brush') {
      if (rayResult && rayResult.hit && rayResult.uv) {
        this.uvEngine.paintTo(rayResult.uv, settings, currPressure);
      }
      continue;
    }

    // AIR GAP DETECTION OR MID-AIR DUAL DRAWING:
    if (!rayResult || !rayResult.hit) {
      if (isDual) {
        _ndcScratch.set(currX, currY);
        this.raycaster.setFromCamera(_ndcScratch, this.camera);

        this.camera.getWorldDirection(_planeNormalScratch);
        _planeNormalScratch.negate().normalize();
        _planeScratch.setFromNormalAndCoplanarPoint(_planeNormalScratch, this.lastSurfaceWorldPoint);

        const hit = this.raycaster.ray.intersectPlane(_planeScratch, _rayHitScratch);
        if (!hit) {
          this.raycaster.ray.at(this.currentDrawingDepth || 5.0, _rayHitScratch);
        }

        _worldPointScratch.copy(_rayHitScratch);
        _invModelMatrix.copy(this.modelRoot.matrixWorld).invert();
        _localPointScratch.copy(_worldPointScratch).applyMatrix4(_invModelMatrix);
        _localNormalScratch.copy(_planeNormalScratch).transformDirection(_invModelMatrix).normalize();

        const fallbackResult = this.raycastResult;
        fallbackResult.hit = true;
        fallbackResult.point = _localPointScratch;
        fallbackResult.worldPoint = _worldPointScratch;
        fallbackResult.normal = _localNormalScratch;
        fallbackResult.worldNormal = _planeNormalScratch;
        fallbackResult.uv = _uvScratch.set(0.5, 0.5);
        fallbackResult.mesh = undefined;
        fallbackResult.distance = this.raycaster.ray.origin.distanceTo(_worldPointScratch);

        rayResult = fallbackResult;
      } else {
        missStreak++;
        if (missStreak >= 2) {
          if (this.activePoints.length > 0 && !isInsect(settings)) {
            // Commit active segment so stroke does NOT bridge through empty air
            this.commitActiveSegment(settings, tool, true, symmetry);
          }
          this.isOverAir = true;
          this.lastCapturePoint = null;
        }
        continue;
      }
    }

    const prevHitMesh = this.lastHitMesh;
    if (rayResult.mesh) {
      this.lastHitMesh = rayResult.mesh;
      this.currentDrawingDepth = rayResult.distance;
      if (rayResult.worldPoint) {
        this.lastSurfaceWorldPoint.copy(rayResult.worldPoint);
      }
    }

    // SURFACE / SPATIAL HIT
    const isSurfaceHit = !isSpatial && (rayResult.mesh !== undefined);
    const newPoint: StrokePoint = {
      position: rayResult.point.clone(),
      normal: rayResult.normal.clone(),
      surfaceOffset: settings.surfaceOffset || 0.0045,
      pressure: currPressure,
      isSurfaceHit,
      uv: rayResult.uv ? rayResult.uv.clone() : undefined,
      hitMeshId: isSurfaceHit ? rayResult.mesh?.uuid : undefined,
      time: performance.now(),
      rayDistance: rayResult.distance,
    };

    // Discontinuity detection:
    // 1. Returning from empty air gap
    // 2. Jumping between a 3D model and the 2D background canvas plane
    // 3. Occlusion silhouette jump across 3D depth gaps on complex 3D models
    // 4. Sharp normal flip (> 135° angle, dot < -0.7)
    //
    // NOTE: Fast drawing on the flat 2D canvas plane (DrawingPlaneCanvas) or in spatial mode
    // must NEVER be split by 3D travel distance, preventing broken lines, dashes, and stray dabs.
    if (this.lastCapturePoint) {
      const normalDot = this.lastCapturePoint.normal.dot(newPoint.normal);

      const meshChanged = prevHitMesh !== null && rayResult.mesh !== null && prevHitMesh !== rayResult.mesh;
      const hitDrawingPlaneJump = meshChanged && (
        rayResult.mesh?.name === 'DrawingPlaneCanvas' ||
        prevHitMesh?.name === 'DrawingPlaneCanvas' ||
        rayResult.mesh === this.drawingPlaneMesh ||
        prevHitMesh === this.drawingPlaneMesh
      );

      const onPlane =
        isSpatial ||
        rayResult.mesh === this.drawingPlaneMesh ||
        rayResult.mesh?.name === 'DrawingPlaneCanvas' ||
        rayResult.mesh?.userData?.isDrawingPlane;

      let isDiscontinuous = false;

      if (this.isOverAir) {
        isDiscontinuous = true;
      } else if (hitDrawingPlaneJump && !isDual) {
        isDiscontinuous = true;
      } else if (!onPlane && !isDual) {
        // On 3D models: detect true occlusion boundaries, silhouette jumps, or sharp normal flips.
        // Drawing fast across the continuous surface of the same mesh will NOT break the stroke.
        const depthJump =
          this.lastCapturePoint.rayDistance !== undefined && newPoint.rayDistance !== undefined
            ? Math.abs(this.lastCapturePoint.rayDistance - newPoint.rayDistance)
            : 0;

        const gapToleranceMultiplier = settings.airGapTolerance ? settings.airGapTolerance * 2 : 1.0;
        const maxDepthJump = Math.max(0.35, (settings.size || 0.035) * 10.0 * gapToleranceMultiplier);

        const isDepthOcclusion = depthJump > maxDepthJump;
        // Owner 2026-10-26: on a PaperRockets drawing the pen slides over many overlapping line batches whose
        // ribbons face either way, so moving to the next batch or a flipped ribbon must not cut the line.
        const onDrawingLines = !!prevHitMesh?.userData?.isStrokeBatch && !!rayResult.mesh?.userData?.isStrokeBatch;
        const isSharpFlip = normalDot < -0.7 && !onDrawingLines;

        if ((meshChanged && !onDrawingLines) || isDepthOcclusion || isSharpFlip) {
          isDiscontinuous = true;
        }
      } else if (isDual) {
        const depthJump =
          this.lastCapturePoint.rayDistance !== undefined && newPoint.rayDistance !== undefined
            ? Math.abs(this.lastCapturePoint.rayDistance - newPoint.rayDistance)
            : 0;
        if (depthJump > 1.5) {
          isDiscontinuous = true;
        }
      }

      if (isDiscontinuous && !isInsect(settings)) {
        if (this.activePoints.length > 0) {
          this.commitActiveSegment(settings, tool, true, symmetry);
        }
        this.isOverAir = false;
        this.lastCapturePoint = null;
      }
    }

    this.isOverAir = false;

    // Start new segment if currently empty
    if (this.activePoints.length === 0) {
      // A new segment (stroke started over air, or came back after a gap) gets its own
      // sequence number; reusing the last one put it at exactly the height of the stroke
      // before, and the two flickered wherever they overlapped.
      this.strokeSequenceIndex = this.strokeSequenceIndex + 1;
      settings.strokeSequenceIndex = this.strokeSequenceIndex;
      this.activePoints.push(newPoint);
      this.lastCapturePoint = newPoint;

      const symmetryCount = isInsect(settings) ? 1 : this.getSymmetryCount(symmetry);
      for (let s = 0; s < symmetryCount; s++) {
        const mat = this.materialCache.getStrokeMaterial(settings, !isSpatial && !isDual, this.activeLayerOpacity, this.activeLayerBlendMode);
        const mesh = new THREE.Mesh(new THREE.BufferGeometry(), mat);
        // Paper Rockets-style Painter's Order: sequential renderOrder ensures crisp natural layering
        mesh.renderOrder = 10 + this.strokeSequenceIndex;
        this.addStrokeMesh(mesh, settings, this.strokeRoot);
        this.activeStrokeMeshes.push(mesh);
      }
    } else {
      const distFromLast = this.lastCapturePoint!.position.distanceTo(newPoint.position);
      if (distFromLast > 0.002) {
        this.activePoints.push(newPoint);
        this.lastCapturePoint = newPoint;
      }
    }
  }

  if (this.lastScreenCoords) {
    this.lastScreenCoords.x = targetX;
    this.lastScreenCoords.y = targetY;
  } else {
    this.lastScreenCoords = { x: targetX, y: targetY };
  }

  if (!skipGeometryUpdate) {
    if (this.activePoints.length > 0) {
      this.updateActiveStrokeGeometry(settings, symmetry);
    }
    this.markDirty();
  }
}

/**
 * High-performance batch insertion for hardware coalesced events (e.g. S-Pen, stylus).
 * Processes all points directly without redundant sub-sampling and updates geometry once.
 */
export function addStrokePointsBatch(
  this: StudioEngine,
  points: Array<{ x: number; y: number; pressure: number }>,
  settings: BrushSettings,
  tool: ToolType,
  symmetry: SymmetryMode = 'none'
): void {
  for (let i = 0; i < points.length; i++) {
    const isLast = i === points.length - 1;
    this.addStrokePoint(
      points[i].x,
      points[i].y,
      settings,
      tool,
      points[i].pressure,
      symmetry,
      !isLast,
      true
    );
  }
}

/**
 * Commits the current active segment into the permanent stroke list and stroke batch
 */
/**
 * Bank the piece of stroke drawn so far.
 *
 * `tidy` matters when a stroke gets broken up mid-draw -- running off the
 * canvas, or across a gap in the model. Each piece is committed on the spot,
 * so Predictive Stroke has to clean each one as it goes; tidying only at the
 * end would leave every piece but the last exactly as drawn.
 */
export function commitActiveSegment(
  this: StudioEngine,
  settings: BrushSettings,
  tool: ToolType,
  tidy: boolean = false,
  symmetry: SymmetryMode = 'none'
): void {
  if (this.activePoints.length === 0 || this.activeStrokeMeshes.length === 0) return;

  if (tidy) {
    const stab = this.getStabilization(settings);
    if (stab.predictiveOn) {
      this.refitActiveStroke(stab.predictiveLevel);
      this.updateActiveStrokeGeometry(settings, symmetry);
    }
  }

  // Save each rendered symmetry copy as actual points. This keeps mirror and
  // radial copies independent of later mirror settings and compatible with
  // the existing save, erase, transform and line-edit pipelines.
  this.activeStrokeMeshes.forEach((mesh, index) => {
    const descriptor: StrokeDescriptor = {
      id: 'stroke_' + Math.random().toString(36).substring(2, 9),
      layerId: this.activeLayerId,
      tool,
      points: this.applySymmetry(this.activePoints, symmetry, index).map((p) => this.cloneStrokePoint(p)),
      settings: { ...settings },
      symmetryIndex: index,
      createdAt: Date.now(),
    };
    if (isBotanical(descriptor.settings)) {
      descriptor.settings.botanicalSeed = Math.floor(Math.random() * 2147483647);
      attachBotanical(mesh, descriptor.points, descriptor.settings, descriptor.id, true);
    }
    if (isInsect(descriptor.settings)) {
      descriptor.settings.insectSeed = Math.floor(Math.random() * 2147483647);
      attachInsect(mesh, descriptor.points, descriptor.settings);
    }
    this.strokes.set(descriptor.id, { descriptor, meshes: [mesh] });
    this.activeStrokeBatch.push(descriptor);
  });

  this.activePoints = [];
  this.activeStrokeMeshes = [];
  this.activeStrokeSnappedStart = null;
}
