/**
 * Eraser mode. 'partial' (default, the standard eraser) rubs out only the part of a line under the
 * pen and leaves the rest as separate lines. 'whole' removes every line the pen touches.
 * Owner switch: Preferences > Input > "Eraser removes" (localStorage remix3d_eraser_mode).
 */
export type EraserMode = 'partial' | 'whole';

export const ERASER_MODE_KEY = 'remix3d_eraser_mode';

let cached: EraserMode = 'partial';
export const ERASER_MODE_EVENT = 'zd:eraser-mode';

export function readEraserMode(): EraserMode {
  try {
    cached = localStorage.getItem(ERASER_MODE_KEY) === 'whole' ? 'whole' : 'partial';
  } catch (_) {
    // Preserve the in-memory setting if device storage is unavailable.
  }
  return cached;
}

export function writeEraserMode(mode: EraserMode): void {
  cached = mode;
  try {
    localStorage.setItem(ERASER_MODE_KEY, mode);
  } catch (_) {}
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(ERASER_MODE_EVENT));
}
