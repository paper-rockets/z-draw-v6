import { BrushSettings } from '../types';
import { paperrocketsShapeFor, rocketFullWidth } from '../core/paperrockets/paperrocketsShapes';

/**
 * The 1-100 brush size people see, and its conversion to the engine's world size.
 * One bar number gives one line width on every brush: each brush type draws a different
 * width for the same world size, so the conversion divides that out (WIDTH_PER_BAR is the
 * width the bar number stands for, the same width the Flat Brush has always drawn).
 */
const MIN_WORLD = 0.004;
const MAX_EFFECTIVE = 0.12;
const WIDTH_PER_BAR = 1.4;
const MIN_STROKE = 0.001;
const MAX_STROKE = 0.3;

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/** The Fine Pen draws a thin line: about a third of the width the same bar number gives other brushes. */
const FINE_PEN_SHARE = 0.35;

/** Width drawn across the surface for a world size, in metres. Mirrors the stroke builders. */
export function drawnWidth(settings: BrushSettings, world: number): number {
  const width = stockWidth(settings, world);
  return settings.brushPresetId === 'drafting_wire' ? width / FINE_PEN_SHARE : width;
}

function stockWidth(settings: BrushSettings, world: number): number {
  const shape = paperrocketsShapeFor(settings);
  if (shape) return rocketFullWidth(shape, world);
  const mult = clamp(settings.brushWidthMultiplier ?? 1.5, 1, 6);
  switch (settings.profile) {
    case 'tube': return 2 * world;
    case 'ribbon': return 3 * mult * world;
    case 'marker': return 2.56 * mult * world;
    default: return WIDTH_PER_BAR * mult * world; // conformal: the reference
  }
}

// The Wide brush is a wall-size brush (its narrowest line is 60 cm), so it cannot match a thin line.
// Its bar number simply runs from its narrowest to its widest size.
const WIDE_SIZE_MIN = 0.005;
const isWide = (settings: BrushSettings) => paperrocketsShapeFor(settings) === 'WIDEBRUSH';

export function displayBrushSize(settings: BrushSettings): number {
  if (isWide(settings)) return Math.max(1, Math.min(100, Math.round(1 + ((clamp(settings.size, WIDE_SIZE_MIN, MAX_STROKE) - WIDE_SIZE_MIN) / (MAX_STROKE - WIDE_SIZE_MIN)) * 99)));
  const world = clamp(settings.size, MIN_STROKE, MAX_STROKE);
  const effective = clamp(drawnWidth(settings, world) / WIDTH_PER_BAR, MIN_WORLD, MAX_EFFECTIVE);
  return Math.max(1, Math.min(100, Math.round(((effective - MIN_WORLD) / (MAX_EFFECTIVE - MIN_WORLD)) * 99 + 1)));
}

export function worldSizeFromDisplay(value: number, settings: BrushSettings): number {
  const clamped = Math.max(1, Math.min(100, Math.round(value)));
  if (isWide(settings)) return WIDE_SIZE_MIN + ((clamped - 1) / 99) * (MAX_STROKE - WIDE_SIZE_MIN);
  const effective = MIN_WORLD + ((clamped - 1) / 99) * (MAX_EFFECTIVE - MIN_WORLD);
  const wanted = effective * WIDTH_PER_BAR;
  // The drawn width grows with the size, so find the size that draws the wanted width.
  let lo = MIN_STROKE;
  let hi = MAX_STROKE;
  if (drawnWidth(settings, hi) <= wanted) return hi;
  if (drawnWidth(settings, lo) >= wanted) return lo;
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2;
    if (drawnWidth(settings, mid) < wanted) lo = mid; else hi = mid;
  }
  return (lo + hi) / 2;
}

/** On-screen preview diameter for a displayed size, in CSS pixels. */
export function previewPixels(displaySize: number): number {
  return Math.max(3, Math.min(72, Math.round(3 + (displaySize / 100) * 69)));
}

/** Feather sizes: a tip shape line is size(mm) / 1000 metres wide, 1 to 300 mm. */
export const SIZE_MM_MIN = 1;
export const SIZE_MM_MAX = 300;

export function sizeMm(settings: BrushSettings): number {
  return Math.max(SIZE_MM_MIN, Math.min(SIZE_MM_MAX, Math.round((settings.size || 0) * 1000)));
}

export function worldSizeFromMm(mm: number): number {
  return Math.max(SIZE_MM_MIN, Math.min(SIZE_MM_MAX, Math.round(mm))) / 1000;
}
