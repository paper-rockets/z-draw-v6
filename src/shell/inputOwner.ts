/**
 * Shared input ownership: one place that decides whether a touch may act.
 *
 * Rules (concept-refinement/OPUS-BUILD-PLAN.md, "Drawing defaults and input"):
 * - While the pen is down, the pen owns all input. Every touch anywhere is ignored:
 *   no camera move, navigator drag, plane drag, selection transform or button tap.
 * - Touches that were already resting when the pen came down stay ignored until
 *   they lift, so a resting palm never turns into a camera gesture at pen-up.
 * - Shortly after the pen last touched the glass (not merely hovered: a hovering pen
 *   sends events constantly and made every finger look like a palm), touches that land
 *   on the canvas, the navigator or the plane control are treated as palm contact.
 *   Ordinary UI buttons still respond, so intentional taps keep working.
 *
 * It listens on window in the capture phase, so it decides before any component
 * (including the drawing view and the navigator) sees the event. It never simulates
 * a pen; it only reacts to real pointer events from the device.
 */

const PEN_GRACE_MS = 450;
const PROTECTED_SELECTOR = '[data-zd-canvas], canvas, #nv, .zd-plane, [data-selection-frame]';

let penDownId: number | null = null;
let lastPenSeenAt = 0;
/** Touches that started while the pen owned input: fully ignored until lifted. */
const suppressedTouches = new Set<number>();
/** Touches that were already down when the pen came down: frozen (no movement), but
 *  their lift still reaches components so nothing is left half-dragged. */
const frozenTouches = new Set<number>();
const liveTouches = new Set<number>();
let lastSuppressedTapAt = 0;
const listeners = new Set<() => void>();

const notify = () => listeners.forEach((listener) => listener());

export function isPenDrawing(): boolean {
  return penDownId !== null;
}

export function subscribePenDrawing(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function isProtectedTarget(target: EventTarget | null): boolean {
  const element = target instanceof Element ? target : null;
  return !element || Boolean(element.closest(PROTECTED_SELECTOR));
}

function block(event: Event): void {
  event.stopImmediatePropagation();
  event.stopPropagation();
  if (event.cancelable) event.preventDefault();
}

export function installInputOwner(): () => void {
  if (typeof window === 'undefined') return () => {};

  const onPointerDown = (event: PointerEvent) => {
    if (event.pointerType === 'pen') {
      lastPenSeenAt = performance.now();
      if (penDownId === null) {
        penDownId = event.pointerId;
        liveTouches.forEach((id) => frozenTouches.add(id));
        notify();
      }
      return;
    }
    if (event.pointerType !== 'touch') return;

    const penRecent = performance.now() - lastPenSeenAt < PEN_GRACE_MS;
    if (penDownId !== null || (penRecent && isProtectedTarget(event.target))) {
      suppressedTouches.add(event.pointerId);
      block(event);
      return;
    }
    liveTouches.add(event.pointerId);
  };

  const onPointerMove = (event: PointerEvent) => {
    if (event.pointerType === 'pen') {
      if ((event.buttons & 1) !== 0 || penDownId !== null) lastPenSeenAt = performance.now();
      return;
    }
    if (event.pointerType !== 'touch') return;
    if (suppressedTouches.has(event.pointerId) || frozenTouches.has(event.pointerId)) {
      block(event);
    }
  };

  const onPointerEnd = (event: PointerEvent) => {
    if (event.pointerType === 'pen') {
      lastPenSeenAt = performance.now();
      if (penDownId === event.pointerId) {
        penDownId = null;
        notify();
      }
      return;
    }
    if (event.pointerType !== 'touch') return;
    liveTouches.delete(event.pointerId);
    if (suppressedTouches.has(event.pointerId)) {
      suppressedTouches.delete(event.pointerId);
      lastSuppressedTapAt = performance.now();
      block(event);
    } else if (frozenTouches.has(event.pointerId)) {
      // Let the lift through (ends any drag cleanly) but never let it count as a tap.
      frozenTouches.delete(event.pointerId);
      lastSuppressedTapAt = performance.now();
    }
  };

  // A tap made of blocked touch events must not still fire a click on a button.
  const onClick = (event: MouseEvent) => {
    if (performance.now() - lastSuppressedTapAt < 450) block(event);
  };

  // Focus loss, app switch or a lost pen: release ownership so nothing sticks.
  const onReset = () => {
    if (penDownId !== null) {
      penDownId = null;
      notify();
    }
    lastPenSeenAt = performance.now();
  };
  const onVisibility = () => {
    if (document.visibilityState !== 'visible') onReset();
  };
  const onCaptureLost = (event: PointerEvent) => {
    if (event.pointerId === penDownId) onReset();
  };

  const capture = { capture: true, passive: false } as AddEventListenerOptions;
  window.addEventListener('pointerdown', onPointerDown, capture);
  window.addEventListener('pointermove', onPointerMove, capture);
  window.addEventListener('pointerup', onPointerEnd, capture);
  window.addEventListener('pointercancel', onPointerEnd, capture);
  window.addEventListener('lostpointercapture', onCaptureLost, capture);
  window.addEventListener('click', onClick, capture);
  window.addEventListener('blur', onReset);
  document.addEventListener('visibilitychange', onVisibility);

  return () => {
    window.removeEventListener('pointerdown', onPointerDown, capture);
    window.removeEventListener('pointermove', onPointerMove, capture);
    window.removeEventListener('pointerup', onPointerEnd, capture);
    window.removeEventListener('pointercancel', onPointerEnd, capture);
    window.removeEventListener('lostpointercapture', onCaptureLost, capture);
    window.removeEventListener('click', onClick, capture);
    window.removeEventListener('blur', onReset);
    document.removeEventListener('visibilitychange', onVisibility);
  };
}
