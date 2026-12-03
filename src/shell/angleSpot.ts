/**
 * Owner 2026-11-30 ("it displays a small window showing the angle, but is too close to finger ... make it appear on the
 * opposite side"): where the angle's middle goes while something is turned. It sits across the picked thing's middle from
 * the finger, stays whole on the screen, and never comes near the finger. All numbers are screen pixels.
 */
type Spot = { x: number; y: number };

const REACH = 96; // at least this far past the middle, for a finger held close to it
const CLEAR = 130; // never nearer to the finger than this
const HALF_W = 60, HALF_H = 18, EDGE = 8; // half of the widest angle words ("Turned 180°")

export function acrossFromFinger(finger: Spot, middle: Spot): Spot {
  const onScreen = (v: number, half: number, size: number) => Math.min(Math.max(v, half + EDGE), size - half - EDGE);
  const clampX = (v: number) => onScreen(v, HALF_W, window.innerWidth);
  const clampY = (v: number) => onScreen(v, HALF_H, window.innerHeight);
  const dx = middle.x - finger.x, dy = middle.y - finger.y, d = Math.hypot(dx, dy);
  const reach = Math.max(d, REACH);
  const x = clampX(middle.x + (d > 1 ? dx / d : 0) * reach);
  const y = clampY(middle.y + (d > 1 ? dy / d : -1) * reach);
  if (Math.hypot(x - finger.x, y - finger.y) >= CLEAR) return { x, y };
  // No room across the middle (the middle is off the screen, or the edge is in the way): above or below, other side.
  return { x: clampX(window.innerWidth - finger.x), y: clampY(finger.y + (finger.y > window.innerHeight / 2 ? -CLEAR : CLEAR) * 1.2) };
}
