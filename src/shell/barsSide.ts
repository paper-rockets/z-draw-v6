/**
 * Which side the top, left and bottom-left bars sit on (owner 2026-10-30): 'left' (default) or 'right'.
 * Stored on this device; the page shows it as <html data-bars-side="right">, and shell/bars-side.css mirrors the bars.
 */
export type BarsSide = 'left' | 'right';
const KEY = 'zd_bars_side';
export const BARS_SIDE_EVENT = 'zd:bars-side';

export const readBarsSide = (): BarsSide => {
  try { return localStorage.getItem(KEY) === 'right' ? 'right' : 'left'; } catch { return 'left'; }
};

export const applyBarsSide = (side: BarsSide = readBarsSide()): void => {
  if (typeof document === 'undefined') return;
  if (side === 'right') document.documentElement.setAttribute('data-bars-side', 'right');
  else document.documentElement.removeAttribute('data-bars-side');
};

export const writeBarsSide = (side: BarsSide): void => {
  try { localStorage.setItem(KEY, side); } catch { /* private window: lasts this visit only */ }
  applyBarsSide(side);
  window.dispatchEvent(new Event(BARS_SIDE_EVENT));
  window.dispatchEvent(new Event('zd:rail-moved'));
};

applyBarsSide();
