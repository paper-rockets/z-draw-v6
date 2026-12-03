// Part of StudioEngine, moved out of studioEngine.ts to keep that file small.
// Each function runs as an engine method: studioEngine.ts calls it with .call(this, ...).
import type { StudioEngine } from './studioEngine';
import * as THREE from 'three';
import { BrushSettings, StrokeDescriptor, StrokePoint, SymmetryMode, ToolType, HolisticStrokeDNA } from '../types';
import { ShapeSnappingEngine, ShapeSnapResult, fitPolylineOrStraightLine } from './shapeSnapping';
import { refitStrokePoints } from './strokeFitting';
import { readEraserMode } from './eraserMode';
import { haptics } from '../utils/haptics';
import { REFIT_LEVELS } from './engineScratch';

/**
 * End current stroke and save batch into undo stack
 */
export function endStroke(
  this: StudioEngine,
  settings: BrushSettings,
  tool: ToolType,
  layerId: string,
  symmetry: SymmetryMode = 'none'
): void {
  this.hideAirGhost();
  if (!this.isDrawing) return;

  // Let the Steady Stroke tether run out to where the pen actually finished,
  // so a long offset does not simply cut the end off the mark.
  const endStab = this.getStabilization(settings);
  if (
    endStab.tetherRadius > 0 &&
    this.lastRawScreen &&
    this.lastScreenCoords &&
    tool !== 'eraser' &&
    this.strokeSmoother.tetherLag(this.lastRawScreen.x, this.lastRawScreen.y) > 0.004
  ) {
    const from = { x: this.lastScreenCoords.x, y: this.lastScreenCoords.y };
    const to = this.lastRawScreen;
    this.strokeSmoother.releaseTether();
    // Walk the last of the leash out in short steps. Covering it in one jump
    // reads to the rest of the engine as the pen having leapt across the
    // model, which breaks the stroke and leaves the tail as a stray dab.
    const steps = Math.max(2, Math.ceil(Math.hypot(to.x - from.x, to.y - from.y) / 0.02));
    for (let k = 1; k <= steps; k++) {
      const t = k / steps;
      this.addStrokePoint(
        from.x + (to.x - from.x) * t,
        from.y + (to.y - from.y) * t,
        settings,
        tool,
        to.pressure,
        symmetry
      );
    }
  }

  this.isDrawing = false;
  this.lastScreenCoords = null;
  this.lastCapturePoint = null;
  this.isOverAir = false;
  this.lastHitMesh = null;
  this.lastRawScreen = null;
  this.strokeSmoother.reset();

  // Eraser finalize
  if (tool === 'eraser') {
    const cutBefore = this.strokePipeline.partialEraseBefore;
    const cutAfter = this.strokePipeline.partialEraseAfter;
    if (cutBefore.size > 0) {
      // One Undo step for the whole drag: the lines as they were, and the pieces left.
      this.historyUndoStack.push({
        kind: 'stroke-edit',
        before: [...cutBefore.values()].map((d) => this.cloneStrokeDescriptor(d)),
        after: [...cutAfter.values()].map((d) => this.cloneStrokeDescriptor(d)),
        timestamp: Date.now(),
      });
      this.redoStack = [];
      this.historyRedoStack = [];
      this.notifyHistory();
      this.onAutoSaveTrigger?.('strokes_erased');
    }
    cutBefore.clear();
    cutAfter.clear();
    if (this.activeVacuumPurgedBatch.length > 0) {
      const action = {
        type: 'erase' as const,
        strokes: [...this.activeVacuumPurgedBatch],
      };
      this.historyUndoStack.push({
        kind: 'stroke',
        action,
        timestamp: Date.now(),
      });
      this.redoStack = [];
      this.historyRedoStack = [];
      this.activeVacuumPurgedBatch = [];
      this.notifyHistory();
    }
    return;
  }

  if (tool === 'uv_brush') {
    this.uvEngine.endStroke();
    this.historyUndoStack.push({
      kind: 'uv',
      timestamp: Date.now(),
    });
    this.historyRedoStack = [];
    this.notifyHistory();
    return;
  }

  // Clear any pending hold-to-snap timer
  if (this.holdToSnapTimer) {
    clearTimeout(this.holdToSnapTimer);
    this.holdToSnapTimer = null;
  }

  if (this.quickShapeActive) {
    // Shape was interactively adjusted during the dwell; commit as adjusted.
    this.quickShapeActive = false;
    this.quickShapeBasePoints = null;
    this.quickShapeCenter = null;
    this.quickShapeAnchorScreen = null;
  } else if (endStab.predictiveOn && this.activePoints.length >= 5) {
    // Predictive Stroke proper, in two stages.
    //
    // One: refit the drawn path to curves, which removes tremor without ever
    // having held the mark back. Two: if the level is high enough, ask what
    // the whole trajectory meant -- a line, circle, ellipse, triangle or
    // rectangle -- and take that shape only when it genuinely fits better
    // than the freehand curve does.
    let recognised = false;
    if (endStab.recognizeShapes) {
      // Recognition reads a lightly tidied path, not the heavily smoothed
      // one. Heavy smoothing exists to make a nice line, and it bends the
      // geometry enough that a drawn circle starts fitting an oval better
      // than a round one.
      const forReading = refitStrokePoints(
        this.activePoints,
        REFIT_LEVELS[Math.min(endStab.predictiveLevel, 3) - 1]
      );
      const snapResult = ShapeSnappingEngine.snapStroke(
        forReading,
        endStab.tolerance,
        this.getSnapOptions(endStab.angleSnapping)
      );
      if (snapResult.detectedShape !== 'none') {
        this.activePoints = snapResult.snappedPoints;
        this.onShapeSnapped?.(snapResult);
        recognised = true;
      }
    }
    // A stroke that is not a shape still gets the smoothing asked for.
    if (!recognised) this.refitActiveStroke(endStab.predictiveLevel);
    this.updateActiveStrokeGeometry(settings, symmetry);
  }

  // Straight Line / Ruler / Step Mode Constraint with PCA, 90° Corner Recognition & Magnetic Snapping
  if (settings.straightLineMode && this.activePoints.length >= 2) {
    const snapOpts = this.getSnapOptions(settings.angleSnapping !== false);

    let snapEndTo: THREE.Vector3 | undefined;
    if (settings.magneticEndpointSnapping !== false) {
      const lastPt = this.activePoints[this.activePoints.length - 1].position;
      const nearestEnd = this.findNearestStrokeEndpoint(lastPt, 0.12);
      if (
        nearestEnd &&
        (!this.activeStrokeSnappedStart ||
          nearestEnd.distanceToSquared(this.activeStrokeSnappedStart) > 0.0004 ||
          this.activePoints.length > 20)
      ) {
        snapEndTo = nearestEnd;
        haptics.trigger('snap');
      }
    }

    const snappedPoints = fitPolylineOrStraightLine(
      this.activePoints,
      0.40,
      {
        ...snapOpts,
        snapStartTo: this.activeStrokeSnappedStart || undefined,
        snapEndTo,
      }
    );
    this.activePoints = snappedPoints;
    this.updateActiveStrokeGeometry(settings, symmetry);
  }

  this.commitActiveSegment(settings, tool, false, symmetry);

  // Clay (Project > Clay studio): the finished stroke becomes clay instead of a line.
  if (this.clay && this.strokesToClay()) return;

  // Auto-recalculate mesh normals once per completed stroke, never mid-stroke: only the line(s) just made, not the whole layer.
  if (settings.autoRecalculateNormals !== false) {
    this.strokePipeline.recalculateMeshNormalsFor(this.activeStrokeBatch.map((d) => d.id));
  }

  if (this.activeStrokeBatch.length > 0) {
    const action = {
      type: 'create' as const,
      strokes: [...this.activeStrokeBatch],
    };
    this.historyUndoStack.push({
      kind: 'stroke',
      action,
      timestamp: Date.now(),
    });
    this.redoStack = [];
    this.historyRedoStack = [];
    this.activeStrokeBatch = [];
    this.notifyHistory();
  }
}

/**
 * On-demand / Hold-to-Snap active drawing curve
 */
export function snapActiveStroke(
  this: StudioEngine,
  settings: BrushSettings,
  symmetry: SymmetryMode = 'none'
): ShapeSnapResult | null {
  if (this.activePoints.length < 5) return null;
  const stab = this.getStabilization(settings);
  this.refitActiveStroke(stab.predictiveLevel);
  const snapResult = ShapeSnappingEngine.snapStroke(
    this.activePoints,
    stab.tolerance,
    this.getSnapOptions(stab.angleSnapping)
  );
  if (snapResult.detectedShape !== 'none') {
    this.activePoints = snapResult.snappedPoints;
    this.updateActiveStrokeGeometry(settings, symmetry);
    this.onShapeSnapped?.(snapResult);
    return snapResult;
  }
  return null;
}

/**
 * Continuous Vacuum Stroke Purge
 * Raycasts / tests distance to all existing 3D stroke objects and purges intersected continuous strokes.
 */
/** One sweep of the eraser: the standard one rubs out part of a line, the other removes whole lines. */
export function eraseAt(this: StudioEngine, screenX: number, screenY: number, radiusWorld: number): void {
  if (readEraserMode() === 'partial') this.strokePipeline.partialEraseAt(screenX, screenY, radiusWorld);
  else this.purgeStrokesIntersecting(screenX, screenY, radiusWorld);
}

export function purgeStrokesIntersecting(this: StudioEngine, screenX: number, screenY: number, radiusWorld: number = 0.05): StrokeDescriptor[] {
  return this.strokePipeline.purgeStrokesIntersecting(screenX, screenY, radiusWorld);
}

/**
 * Samples complete holistic DNA (color, size, opacity, material, shader, profile, pattern, physics)
 * from 3D stroke, model surface, or WebGL framebuffer
 */
export function sampleHolisticDNA(
  this: StudioEngine,
  screenX: number,
  screenY: number,
  clientX?: number,
  clientY?: number
): HolisticStrokeDNA {
  return this.strokePipeline.sampleHolisticDNA(screenX, screenY, clientX, clientY);
}

/**
 * Cancel active stroke without committing to history (useful for multi-touch gesture handoff)
 */
export function cancelStroke(this: StudioEngine): void {
  this.hideAirGhost();
  this.strokePipeline.cancelStroke();
}

/**
 * Updates the geometry of all active symmetry stroke meshes in real-time
 */
export function updateActiveStrokeGeometry(this: StudioEngine, settings: BrushSettings, symmetry: SymmetryMode): void {
  settings.strokeSequenceIndex = this.strokeSequenceIndex;
  this.strokePipeline.updateActiveStrokeGeometry(settings, symmetry);
}

/**
 * Recomputes points according to symmetry mode with zero allocations
 */
export function applySymmetry(this: StudioEngine, points: StrokePoint[], symmetry: SymmetryMode, index: number): StrokePoint[] {
  return this.strokePipeline.applySymmetry(points, symmetry, index);
}

export function getSymmetryCount(this: StudioEngine, symmetry: SymmetryMode): number {
  return this.strokePipeline.getSymmetryCount(symmetry);
}
