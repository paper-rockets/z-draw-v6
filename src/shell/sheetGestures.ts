import type React from 'react';
import type * as THREE from 'three';
import type { StudioEngine } from '../core/studioEngine';

/**
 * Finger gestures for drawing sheets, plus two-finger tap to undo.
 *
 * - A finger moves the sheet only once its change marks are open: two quick taps on it (owner 2026-11-30).
 * - A quick one-finger tap (drawing finger or not) picks the sheet, line or model under it (a faint sheet also becomes
 *   the one you draw on); a tap on empty space lets go.
 * - Press and hold a finger on a line picks that line up: drag moves it,
 *   a second finger twists it or pinches it bigger / smaller. No need to
 *   switch to the Select tool. Letting go is one undo step.
 * - Two fingers tapped together = undo. Tapped twice quickly = nearest
 *   straight view instead (for phones without a pen, where one finger
 *   draws), so the undo waits TWO_TAP_WAIT_MS to see if a second tap comes.
 *
 * Each handler returns true when it used the event, so the normal camera
 * and drawing code should skip it.
 */

type Point = { x: number; y: number };

export interface SheetGestureDeps {
  getEngine: () => StudioEngine | null;
  getRect: () => DOMRect | null | undefined;
  toast: (title: string, subtitle?: string) => void;
  haptic: (ms?: number) => void;
  undo: () => void;
  /** A one-finger tap while the finger does not draw: pick what it landed on (sheet, line, model), or let go on empty space. */
  tapPick: (clientX: number, clientY: number) => void;
  /** Two quick one-finger taps on a sheet: show its change marks. */
  sheetDoubleTap: (sheet: THREE.Mesh) => void;
  /** Two-finger double tap: turn the view to the nearest straight-on view. */
  straightView: () => void;
  /** Called when a long-press turns a finger stroke into a line grab. */
  cancelFingerStroke: (pointerId: number) => void;
}

const LONG_PRESS_MS = 450;
const TAP_MS = 300;
/** A one-finger pick tap: lifted without sliding within this time (event times, so a busy frame cannot spoil it). */
const PICK_TAP_MS = 800;
const TAP_MOVE_PX = 10;
/** How long a two-finger tap waits for a second one before it undoes. */
const TWO_TAP_WAIT_MS = 320;
const LINE_PICK_RADIUS_PX = 22;
/** Two taps on a sheet this close in time and place count as a double tap (as in Sketch 3D, a little more for fingers). */
const DOUBLE_TAP_MS = 450;
const DOUBLE_TAP_PX = 34;
/** A tap this close to a sheet seen edge-on (a thin line on screen) still picks it. */
const SHEET_TAP_RADIUS_PX = 24;

export function createSheetGestures(deps: SheetGestureDeps) {
  let grab: {
    kind: 'line';
    mode: 'grab' | 'done';
    /** Lines picked before a line grab, given back afterwards. */
    previousSelection?: string[];
    pointers: Map<number, Point>;
    ignored: Set<number>;
    last: { angle: number; dist: number; mid: Point } | null;
  } | null = null;
  let longPress: { pointerId: number; start: Point; target: Element; timer: number } | null = null;
  let twoTap: { start: number; starts: Map<number, Point>; moved: boolean } | null = null;
  let tap: { pointerId: number; start: Point; time: number; draws: boolean } | null = null;
  let pendingUndo: number | null = null;
  let sheetTap: { sheet: THREE.Mesh; time: number; x: number; y: number } | null = null;

  const localPoint = (x: number, y: number) => {
    const rect = deps.getRect();
    return rect ? { px: x - rect.left, py: y - rect.top, w: rect.width, h: rect.height } : null;
  };

  const capture = (target: Element | null, id: number) => {
    try { (target as HTMLElement | null)?.setPointerCapture(id); } catch (_) {}
  };

  const clearLongPress = () => {
    if (longPress) window.clearTimeout(longPress.timer);
    longPress = null;
  };

  const twoFingerValues = () => {
    const [a, b] = Array.from(grab!.pointers.values());
    return {
      angle: Math.atan2(b.y - a.y, b.x - a.x),
      dist: Math.hypot(b.x - a.x, b.y - a.y),
      mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
    };
  };

  const ndcAt = (x: number, y: number) => {
    const local = localPoint(x, y);
    return local && local.w > 0 && local.h > 0
      ? { x: (local.px / local.w) * 2 - 1, y: -(local.py / local.h) * 2 + 1 }
      : null;
  };

  /** Picks up the line under the finger, if there is one. */
  const beginLineGrab = (engine: StudioEngine, pointerId: number, at: Point, target: Element | null) => {
    const ndc = ndcAt(at.x, at.y);
    if (!ndc) return false;
    const hit = engine.pickSelectable(ndc.x, ndc.y, LINE_PICK_RADIUS_PX);
    if (hit?.type !== 'stroke') return false;
    capture(target, pointerId);
    const previousSelection = [...engine.getSelectedStrokeIds()];
    engine.setSelectedStrokes([hit.id]);
    engine.beginTransform('selected_strokes');
    grab = { kind: 'line', mode: 'grab', previousSelection, pointers: new Map([[pointerId, { ...at }]]), ignored: new Set(), last: null };
    tap = null;
    twoTap = null;
    deps.haptic(25);
    deps.toast('Line picked up', 'Drag to move · second finger twists or resizes');
    return true;
  };

  const finishGrab = (engine: StudioEngine | null) => {
    if (!grab || grab.mode !== 'grab') return;
    if (engine) {
      engine.endTransform();
      engine.setSelectedStrokes(grab.previousSelection ?? []);
    }
    grab.mode = 'done';
    deps.haptic(10);
  };

  return {
    isGrabbing: () => grab !== null,

    /** Finger down. `fingerDraws`: this finger would draw a line. `drawTool`: brush or eraser is in hand. */
    down(e: PointerEvent | React.PointerEvent, touchCount: number, fingerDraws: boolean, drawTool: boolean): boolean {
      const engine = deps.getEngine();
      if (!engine) return false;

      if (grab) {
        if (grab.mode === 'grab' && grab.pointers.size === 1) {
          capture(e.target as Element, e.pointerId);
          grab.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
          grab.last = null;
          deps.toast('Turning the line', 'Twist to turn · pinch to resize');
        } else {
          grab.ignored.add(e.pointerId);
        }
        return true;
      }

      // A second finger ends any long-press wait; two fingers start a possible undo tap.
      if (touchCount >= 1) clearLongPress();
      if (touchCount === 1) {
        twoTap = { start: performance.now(), starts: new Map(), moved: false };
      } else if (touchCount >= 2) {
        twoTap = null;
      }

      if (touchCount === 0 && drawTool) {
        // Holding still: a line under the finger is picked up.
        const target = e.target as Element;
        const pointerId = e.pointerId;
        const start = { x: e.clientX, y: e.clientY };
        longPress = {
          pointerId, start, target,
          timer: window.setTimeout(() => {
            if (!longPress || longPress.pointerId !== pointerId) return;
            longPress = null;
            const ndc = ndcAt(start.x, start.y);
            const onLine = ndc ? engine.pickSelectable(ndc.x, ndc.y, LINE_PICK_RADIUS_PX)?.type === 'stroke' : false;
            if (!onLine) return;
            // The dot a drawing finger started (or the tiny orbit) is dropped first,
            // so the stroke does not count as a line under the finger.
            deps.cancelFingerStroke(pointerId);
            beginLineGrab(engine, pointerId, start, target);
          }, LONG_PRESS_MS),
        };
      }
      if (touchCount === 0) tap = { pointerId: e.pointerId, start: { x: e.clientX, y: e.clientY }, time: e.timeStamp, draws: fingerDraws && drawTool };
      return false;
    },

    /** Called after the normal code has registered the finger, so the undo tap knows where it began. */
    noteTouch(e: PointerEvent | React.PointerEvent) {
      if (twoTap && !twoTap.starts.has(e.pointerId)) twoTap.starts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    },

    move(e: PointerEvent | React.PointerEvent): boolean {
      const engine = deps.getEngine();
      if (longPress && longPress.pointerId === e.pointerId &&
          Math.hypot(e.clientX - longPress.start.x, e.clientY - longPress.start.y) > TAP_MOVE_PX) clearLongPress();
      if (tap && tap.pointerId === e.pointerId &&
          Math.hypot(e.clientX - tap.start.x, e.clientY - tap.start.y) > TAP_MOVE_PX) tap = null;
      if (twoTap) {
        const s = twoTap.starts.get(e.pointerId);
        if (!s) twoTap.starts.set(e.pointerId, { x: e.clientX, y: e.clientY });
        else if (Math.hypot(e.clientX - s.x, e.clientY - s.y) > 14) twoTap.moved = true;
      }

      if (!grab) return false;
      const p = grab.pointers.get(e.pointerId);
      if (!p || !engine) return true; // other fingers do nothing while a line is held
      const prev = { ...p };
      p.x = e.clientX;
      p.y = e.clientY;
      if (grab.mode !== 'grab') return true;
      if (grab.pointers.size === 1) {
        const from = ndcAt(prev.x, prev.y), to = ndcAt(p.x, p.y);
        if (from && to) engine.dragSelection(from.x, from.y, to.x, to.y, 'selected_strokes');
        return true;
      }
      const now = twoFingerValues();
      if (grab.last) {
        let twist = now.angle - grab.last.angle;
        while (twist > Math.PI) twist -= Math.PI * 2;
        while (twist < -Math.PI) twist += Math.PI * 2;
        // Same feel as the Select tool: pinch resizes, twist turns, the pair drags it along.
        if (grab.last.dist > 4 && now.dist > 4) {
          engine.scaleAxis('uniform', Math.max(0.5, Math.min(2, now.dist / grab.last.dist)), 'selected_strokes', false);
        }
        engine.rotateAroundViewAxis(twist, 'selected_strokes');
        const from = ndcAt(grab.last.mid.x, grab.last.mid.y), to = ndcAt(now.mid.x, now.mid.y);
        if (from && to) engine.dragSelection(from.x, from.y, to.x, to.y, 'selected_strokes');
      }
      grab.last = now;
      return true;
    },

    /** Finger up or cancelled. `remaining`: fingers the normal code still tracks after this one. */
    up(e: PointerEvent | React.PointerEvent, remaining: number): boolean {
      const engine = deps.getEngine();
      if (longPress && longPress.pointerId === e.pointerId) clearLongPress();

      if (grab && (grab.pointers.has(e.pointerId) || grab.ignored.has(e.pointerId))) {
        try { (e.target as HTMLElement).releasePointerCapture(e.pointerId); } catch (_) {}
        grab.ignored.delete(e.pointerId);
        if (grab.pointers.delete(e.pointerId)) finishGrab(engine);
        if (grab.pointers.size === 0 && grab.ignored.size === 0) grab = null;
        return true;
      }

      const cancelled = e.type === 'pointercancel';
      if (remaining === 0) {
        const t = twoTap;
        twoTap = null;
        if (!cancelled && t && !t.moved && performance.now() - t.start < TAP_MS + 60) {
          if (pendingUndo !== null) {
            // Second two-finger tap in time: straight view, and the first tap's undo is dropped.
            window.clearTimeout(pendingUndo);
            pendingUndo = null;
            deps.straightView();
          } else {
            pendingUndo = window.setTimeout(() => {
              pendingUndo = null;
              deps.undo();
              deps.haptic(15);
              deps.toast('Undo', 'Two-finger tap');
            }, TWO_TAP_WAIT_MS);
          }
          tap = null;
          return false; // the normal code still tidies up the lifted fingers
        }
        const single = tap;
        tap = null;
        if (!cancelled && engine && single && single.pointerId === e.pointerId && e.timeStamp - single.time < PICK_TAP_MS) {
          const local = localPoint(e.clientX, e.clientY);
          if (local) {
            const ndc = { x: (local.px / local.w) * 2 - 1, y: -(local.py / local.h) * 2 + 1 };
            const hit = engine.pickSheetAt(ndc.x, ndc.y, SHEET_TAP_RADIUS_PX);
            // A faint sheet becomes the one you draw on first, so the pick below lands on it.
            if (hit && hit !== engine.getDrawingPlane()) engine.setActiveSheet(hit);
            // The second tap on the same sheet (and not on a line) opens its change marks.
            const onSheet = hit && engine.pickSelectable(ndc.x, ndc.y, LINE_PICK_RADIUS_PX)?.type !== 'stroke' ? hit : null;
            const last = sheetTap;
            sheetTap = onSheet ? { sheet: onSheet, time: e.timeStamp, x: e.clientX, y: e.clientY } : null;
            if (onSheet && last && last.sheet === onSheet && e.timeStamp - last.time < DOUBLE_TAP_MS &&
                Math.hypot(e.clientX - last.x, e.clientY - last.y) < DOUBLE_TAP_PX) {
              sheetTap = null;
              if (single.draws) deps.cancelFingerStroke(e.pointerId);
              deps.sheetDoubleTap(onSheet);
              return false;
            }
          }
          // A drawing finger's quick tap is a pick, not a dot: drop the dot it just started.
          if (single.draws) deps.cancelFingerStroke(e.pointerId);
          deps.tapPick(e.clientX, e.clientY);
        }
      }
      return false;
    },
  };
}
