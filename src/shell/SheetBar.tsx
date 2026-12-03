import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import type { StudioEngine } from '../core/studioEngine';
import type { PlanePreset } from '../core/sheetPresets';
import { AppIcon } from '../components/common/AppIcon';
import { haptics } from '../utils/haptics';
import { setSheetTurning, useSheetTurning } from './sheetTurnStore';
import { SheetTurnRing } from './SheetTurnRing';
import './sheetBar.css';

type Shape = 'portrait' | 'square' | 'landscape';
type Pose = ReturnType<StudioEngine['getActiveSheetPose']>;

export interface SheetBarProps {
  engine: StudioEngine;
  /** Hides the sheet (the Sheet button at the bottom brings it back). */
  onHideSheet: () => void;
  /** The current shape ('portrait' | 'square' | 'landscape', or 'custom' after a size was typed in). */
  canvasFormat?: string;
  onCanvasFormatChange?: (format: Shape) => void;
  /** 0..1, the plain sheet's see-through amount comes from this. */
  canvasOpacity?: number;
  onCanvasTransparencyChange?: (percent: number) => void;
  /** With a pen found, a finger cannot slide the close button (a resting hand must not move the sheet). */
  isStylusDetected?: boolean;
}

const LONG_PRESS_MS = 500;
const SLOP_PX = 8;
const GLIDE_MS = 240;

/**
 * The sheet bar: shows above Air | Sheet | Surface while drawing on a sheet.
 * Face me / Floor / Front / Side / Turn 90 swing the sheet there; Turn hands it to the joystick and the ring on the sheet;
 * + makes a new sheet; "2 of 3" steps to the next (long-press: Delete); the close button hides the sheet,
 * slides sideways for see-through and up/down for height (long-press: Tall / Square / Wide).
 */
export function SheetBar({ engine, onHideSheet, canvasFormat, onCanvasFormatChange, canvasOpacity = 1, onCanvasTransparencyChange, isStylusDetected = false }: SheetBarProps) {
  const turning = useSheetTurning();
  const [info, setInfo] = useState(() => engine.getSheetInfo());
  const [pop, setPop] = useState<'shape' | 'delete' | null>(null);
  const [tip, setTip] = useState<string | null>(null);
  const barRef = useRef<HTMLDivElement>(null);
  const glideFrame = useRef(0);
  const press = useRef<{
    id: number; x: number; y: number; timer: number; long: boolean;
    drag: 'height' | 'see' | null; startY: number; startOpacity: number; before: Pose;
  } | null>(null);

  useEffect(() => {
    const refresh = () => setInfo(engine.getSheetInfo());
    refresh();
    window.addEventListener('zd:sheets-changed', refresh);
    window.addEventListener('MODELS_CHANGED', refresh);
    return () => {
      window.removeEventListener('zd:sheets-changed', refresh);
      window.removeEventListener('MODELS_CHANGED', refresh);
    };
  }, [engine]);

  // Leaving the sheet bar (another mode, a tool, a menu) always finishes Turn.
  useEffect(() => () => { setSheetTurning(false); cancelAnimationFrame(glideFrame.current); }, []);

  // While turning, starting to draw on the canvas finishes Turn (the line still draws).
  useEffect(() => {
    if (!turning) return;
    const onDown = (event: PointerEvent) => {
      if (event.target instanceof HTMLCanvasElement && !(event.target as Element).closest('.zd-tg-box')) setSheetTurning(false);
    };
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') setSheetTurning(false); };
    window.addEventListener('pointerdown', onDown, true);
    window.addEventListener('keydown', onKey);
    return () => { window.removeEventListener('pointerdown', onDown, true); window.removeEventListener('keydown', onKey); };
  }, [turning]);

  // A tap outside an open long-press card closes it.
  useEffect(() => {
    if (!pop) return;
    const onDown = (event: PointerEvent) => { if (!barRef.current?.contains(event.target as Node)) setPop(null); };
    window.addEventListener('pointerdown', onDown, true);
    return () => window.removeEventListener('pointerdown', onDown, true);
  }, [pop]);

  /** Runs a one-tap turn, then lets the sheet swing there in a short glide so you see what happened. */
  const glide = (run: () => void) => {
    haptics.trigger('light');
    setPop(null);
    const sheet = engine.getDrawingPlane();
    const from = sheet?.quaternion.clone();
    run();
    if (!sheet || !from) return;
    const to = sheet.quaternion.clone();
    if (from.angleTo(to) < 0.01) return;
    cancelAnimationFrame(glideFrame.current);
    const start = performance.now();
    const step = (now: number) => {
      const t = Math.min(1, (now - start) / GLIDE_MS);
      const eased = 1 - Math.pow(1 - t, 3);
      engine.setDrawingPlaneRotation(new THREE.Quaternion().copy(from).slerp(to, eased).toArray() as [number, number, number, number]);
      if (t < 1) glideFrame.current = requestAnimationFrame(step);
    };
    engine.setDrawingPlaneRotation(from.toArray() as [number, number, number, number]);
    glideFrame.current = requestAnimationFrame(step);
  };

  /** Spins the sheet a quarter turn in place (about the upright line through its middle). Slide it into place with the joystick. */
  const quarterTurn = () => {
    const sheet = engine.getDrawingPlane();
    const before = engine.getActiveSheetPose();
    if (!sheet || !before) return;
    haptics.trigger('light');
    setPop(null);
    cancelAnimationFrame(glideFrame.current);
    const startQuat = sheet.quaternion.clone();
    const start = performance.now();
    const step = (now: number) => {
      const t = Math.min(1, (now - start) / GLIDE_MS);
      const eased = 1 - Math.pow(1 - t, 3);
      const turn = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -Math.PI / 2 * eased);
      sheet.quaternion.copy(turn).multiply(startQuat);
      sheet.updateMatrixWorld(true);
      engine.markDirty();
      if (t < 1) glideFrame.current = requestAnimationFrame(step);
      else engine.commitSheetTransform(before);
    };
    glideFrame.current = requestAnimationFrame(step);
  };

  /**
   * Press Turn 90: the sheet turns at once; keep the finger down and drag to slide it across the floor
   * (it follows the finger), so a box wall is one press-and-drag. A plain tap only turns.
   */
  const slide = useRef<{ id: number; x: number; y: number; sliding: boolean; before: Pose; grab: THREE.Vector3 | null; start: THREE.Vector3 | null } | null>(null);
  const floorPoint = (clientX: number, clientY: number, height: number): THREE.Vector3 | null => {
    const rect = engine.container.getBoundingClientRect();
    const ndc = new THREE.Vector2(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
    const ray = new THREE.Raycaster();
    ray.setFromCamera(ndc, engine.getCamera());
    const hit = new THREE.Vector3();
    return ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), -height), hit) ? hit : null;
  };
  const slideDown = (event: React.PointerEvent) => {
    const before = engine.getActiveSheetPose();
    if (!before) return;
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
    slide.current = { id: event.pointerId, x: event.clientX, y: event.clientY, sliding: false, before, grab: null, start: null };
    quarterTurn();
  };
  const slideMove = (event: React.PointerEvent) => {
    const s = slide.current;
    const sheet = engine.getDrawingPlane();
    if (!s || s.id !== event.pointerId || !sheet) return;
    if (!s.sliding) {
      if (Math.hypot(event.clientX - s.x, event.clientY - s.y) < SLOP_PX) return;
      if (isStylusDetected && event.pointerType === 'touch') return;
      s.sliding = true;
      s.before = engine.getActiveSheetPose() ?? s.before;
      s.grab = floorPoint(s.x, s.y, sheet.getWorldPosition(new THREE.Vector3()).y);
      s.start = sheet.position.clone();
    }
    const start = s.start;
    if (!s.grab || !start) return;
    const here = floorPoint(event.clientX, event.clientY, start.y);
    if (!here) return;
    sheet.position.set(start.x + here.x - s.grab.x, start.y, start.z + here.z - s.grab.z);
    sheet.updateMatrixWorld(true);
    engine.markDirty();
  };
  const slideUp = (event: React.PointerEvent) => {
    const s = slide.current;
    if (!s || s.id !== event.pointerId) return;
    slide.current = null;
    if (s.sliding) engine.commitSheetTransform(s.before);
  };

  const plane = (kind: PlanePreset) => () => glide(() => engine.setActiveSheetPlane(kind));

  // ---- press helpers: tap, long-press, and (close button only) slide ----
  const startPress = (event: React.PointerEvent, onLong: () => void) => {
    const pose = engine.getActiveSheetPose();
    const opacity = info.hasPicture ? info.pictureOpacity : canvasOpacity;
    const timer = window.setTimeout(() => {
      if (!press.current || press.current.drag) return;
      press.current.long = true;
      haptics.trigger('medium');
      onLong();
    }, LONG_PRESS_MS);
    press.current = { id: event.pointerId, x: event.clientX, y: event.clientY, timer, long: false, drag: null,
      startY: engine.getDrawingPlane()?.position.y ?? 0, startOpacity: opacity, before: pose };
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
  };

  const endPress = (event: React.PointerEvent, onTap: () => void) => {
    const p = press.current;
    if (!p || p.id !== event.pointerId) return;
    window.clearTimeout(p.timer);
    press.current = null;
    setTip(null);
    if (p.drag === 'height' && p.before) engine.commitSheetTransform(p.before);
    if (!p.long && !p.drag) onTap();
  };

  const cancelPress = () => {
    const p = press.current;
    if (!p) return;
    window.clearTimeout(p.timer);
    const sheet = engine.getDrawingPlane();
    if (p.drag === 'height' && sheet) { sheet.position.y = p.startY; sheet.updateMatrixWorld(true); engine.markDirty(); }
    press.current = null;
    setTip(null);
  };

  const slideClose = (event: React.PointerEvent) => {
    const p = press.current;
    if (!p || p.id !== event.pointerId || p.long) return;
    const dx = event.clientX - p.x, dy = event.clientY - p.y;
    if (!p.drag) {
      if (Math.hypot(dx, dy) < SLOP_PX) return;
      if (isStylusDetected && event.pointerType === 'touch') return;
      window.clearTimeout(p.timer);
      p.drag = Math.abs(dy) > Math.abs(dx) ? 'height' : 'see';
    }
    if (p.drag === 'height') {
      const sheet = engine.getDrawingPlane();
      if (!sheet) return;
      sheet.position.y = p.startY - dy * 0.01;
      sheet.updateMatrixWorld(true);
      engine.markDirty();
      setTip(dy < 0 ? 'Sheet up' : 'Sheet down');
    } else {
      const next = THREE.MathUtils.clamp(p.startOpacity + dx / 220, 0.05, 1);
      if (info.hasPicture) { engine.setActiveSheetPictureOpacity(next); setInfo(engine.getSheetInfo()); }
      else onCanvasTransparencyChange?.(Math.round((1 - next) * 100));
      setTip(info.hasPicture ? `Picture ${Math.round(next * 100)}%` : `See-through ${Math.round((1 - next) * 100)}%`);
    }
  };

  const multi = info.count > 1;
  return (
    <div ref={barRef} className="zd-sheetbar" role="toolbar" aria-label="Drawing sheet" data-testid="sheet-bar" data-turning={turning ? 'true' : 'false'}>
      <button type="button" className="zd-btn zd-sheetbar-btn" data-testid="sheetbar-face" title="Turn the sheet to face you"
        onClick={() => glide(() => engine.faceActiveSheetToCamera())}>Face me</button>
      <button type="button" className="zd-btn zd-sheetbar-btn" data-testid="sheetbar-floor" title="Lay the sheet flat, like a floor"
        onClick={plane('ground')}>Floor</button>
      <button type="button" className="zd-btn zd-sheetbar-btn" data-testid="sheetbar-front" title="Stand the sheet up, facing the front"
        onClick={plane('front')}>Front</button>
      <button type="button" className="zd-btn zd-sheetbar-btn" data-testid="sheetbar-side" title="Stand the sheet up, facing the side"
        onClick={plane('side')}>Side</button>
      <button type="button" className="zd-btn zd-sheetbar-btn" data-testid="sheetbar-quarter" title="Turn the sheet a quarter turn. Keep your finger down and drag to slide it across the floor."
        onPointerDown={slideDown} onPointerMove={slideMove} onPointerUp={slideUp} onPointerCancel={() => { slide.current = null; }}>Turn 90</button>
      {turning ? (
        <button type="button" className="zd-btn zd-sheetbar-btn zd-sheetbar-done" data-testid="sheetbar-done" title="Finish turning (or just start drawing)"
          onClick={() => { haptics.trigger('light'); setSheetTurning(false); }}>Done</button>
      ) : (
        <button type="button" className="zd-btn zd-sheetbar-btn" data-testid="sheetbar-turn" title="Move and turn the sheet with the joystick or the ring on the sheet"
          onClick={() => { haptics.trigger('light'); setPop(null); setSheetTurning(true); }}>Turn</button>
      )}
      <span className="zd-sheetbar-gap" aria-hidden="true" />
      <button type="button" className="zd-btn zd-sheetbar-btn zd-sheetbar-icon" data-testid="sheetbar-new" aria-label="New sheet" title="A new sheet facing you"
        onClick={() => { haptics.trigger('light'); setPop(null); engine.addSheet(); }}>
        <AppIcon name="add" />
      </button>
      {multi && (
        <button type="button" className="zd-btn zd-sheetbar-btn zd-sheetbar-count" data-testid="sheetbar-count"
          aria-label={`Sheet ${info.index} of ${info.count}: tap for the next sheet, hold for more`} title="Tap: next sheet. Hold: delete this sheet"
          onPointerDown={(e) => startPress(e, () => setPop('delete'))}
          onPointerUp={(e) => endPress(e, () => { haptics.trigger('light'); setPop(null); engine.cycleActiveSheet(1); })}
          onPointerCancel={cancelPress}>
          {info.index} of {info.count}
        </button>
      )}
      <button type="button" className="zd-btn zd-sheetbar-btn zd-sheetbar-icon zd-sheetbar-close" data-testid="sheetbar-close"
        aria-label="Sheet: tap to hide, slide sideways for see-through, slide up or down for height, hold for its shape"
        title="Tap: hide. Slide sideways: see-through. Slide up/down: height. Hold: shape"
        onPointerDown={(e) => startPress(e, () => setPop('shape'))}
        onPointerMove={slideClose}
        onPointerUp={(e) => endPress(e, () => { haptics.trigger('light'); setSheetTurning(false); onHideSheet(); })}
        onPointerCancel={cancelPress}>
        <AppIcon name="close" />
      </button>

      {tip && <div className="zd-sheetbar-tip" role="status">{tip}</div>}
      {pop === 'shape' && onCanvasFormatChange && (
        <div className="zd-sheetbar-pop" role="group" aria-label="Sheet shape" data-testid="sheetbar-shape">
          {([['portrait', 'Tall'], ['square', 'Square'], ['landscape', 'Wide']] as const).map(([value, label]) => (
            <button key={value} type="button" className="zd-btn zd-sheetbar-btn" data-testid={`sheetbar-shape-${value}`}
              aria-pressed={canvasFormat === value} onClick={() => { haptics.trigger('light'); onCanvasFormatChange(value); setPop(null); }}>{label}</button>
          ))}
        </div>
      )}
      {pop === 'delete' && multi && (
        <div className="zd-sheetbar-pop" role="group" aria-label="This sheet">
          <button type="button" className="zd-btn zd-sheetbar-btn zd-sheetbar-danger" data-testid="sheetbar-delete" title="Remove this sheet (its lines stay)"
            onClick={() => { haptics.trigger('light'); engine.deleteActiveSheet(); setPop(null); }}>Delete sheet</button>
        </div>
      )}
      {turning && <SheetTurnRing engine={engine} />}
    </div>
  );
}
