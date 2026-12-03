// One-finger double tap on empty space = turn the view to the nearest straight side view.
// Keeps its own timing; Viewport.tsx calls onFingerUp() when the last finger lifts.
import type { StudioEngine } from '../../core/studioEngine';
import { ndcOf } from './orbitPin';

const TAP_MAX_MS = 320;      // one tap is short
const TAP_MAX_MOVE_PX = 20;  // and does not travel
const GAP_MAX_MS = 300;      // second finger down within this long after the first lifted
const NEAR_PX = 30;          // both taps land close together
const LINE_RADIUS_PX = 28;

export function createDoubleTapView() {
  let lastUp = 0;
  let lastX = 0;
  let lastY = 0;
  let lastTouchAt = 0;

  /** A line or a model under the finger means the tap was meant for it. */
  const onThing = (engine: StudioEngine, x: number, y: number) => {
    const ndc = ndcOf(engine, x, y);
    if (!ndc) return true;
    // Owner 2026-11-30: a double tap on a sheet opens its change marks (sheetGestures.ts), not a straight view.
    if (engine.pickSheetAt(ndc.x, ndc.y)) return true;
    const pick = engine.pickSelectable(ndc.x, ndc.y, LINE_RADIUS_PX);
    if (pick?.type === 'stroke') return true;
    // A sheet is the paper, not a thing: only a real 3D model counts.
    return pick?.type === 'model' && !engine.getSheets().some((s) => s.uuid === pick.id);
  };

  return {
    /** True for a moment after any finger touch (a browser double click that came from a finger is not a mouse click). */
    touchedRecently: () => performance.now() - lastTouchAt < 1000,
    /** Returns the straight view that was chosen, or null when this was not the second tap. */
    onFingerUp(
      engine: StudioEngine,
      up: { x: number; y: number },
      down: { time: number; x: number; y: number }
    ): string | null {
      const now = performance.now();
      lastTouchAt = now;
      const isTap = now - down.time < TAP_MAX_MS && Math.hypot(up.x - down.x, up.y - down.y) < TAP_MAX_MOVE_PX;
      if (!isTap || onThing(engine, up.x, up.y)) {
        lastUp = 0;
        return null;
      }
      const second = lastUp > 0 && down.time - lastUp < GAP_MAX_MS && Math.hypot(up.x - lastX, up.y - lastY) < NEAR_PX;
      if (!second) {
        lastUp = now;
        lastX = up.x;
        lastY = up.y;
        return null;
      }
      lastUp = 0;
      return engine.snapToNearestCardinalView();
    },
  };
}
