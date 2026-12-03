import type { BrushSettings } from '../types';
import { carriedMaterial } from './curatedBrushes';
import { displayBrushSize, worldSizeFromDisplay } from '../shell/brushSize';

// The 6 stroke shapes PaperRockets engine knows (src/core/paperrockets/paperrocketsShapes.ts builds them).
// They provide clean 3D vector profiles: Pointed, Diamond, Square, Marker, Wide brush, and Colour ribbon.
export interface PaperRocketsBrush {
  id: string;
  name: string;
  hint: string;
  shape: 'POINTY' | 'RECT' | 'CUBE' | 'MARKER' | 'WIDEBRUSH' | 'RIBBON';
  defaultSize: number;
}

export const PAPERROCKETS_BRUSHES: PaperRocketsBrush[] = [
  { id: 'rocket_pointy', name: 'Pointed', hint: 'Thin at both ends', shape: 'POINTY', defaultSize: 0.035 },
  { id: 'rocket_rect', name: 'Diamond', hint: 'Even round-edged line', shape: 'RECT', defaultSize: 0.035 },
  { id: 'rocket_cube', name: 'Square', hint: 'Square-edged line', shape: 'CUBE', defaultSize: 0.035 },
  { id: 'rocket_marker', name: 'Marker', hint: 'Flat, fades with pressure', shape: 'MARKER', defaultSize: 0.035 },
  { id: 'rocket_widebrush', name: 'Wide brush', hint: 'Broad flat stroke', shape: 'WIDEBRUSH', defaultSize: 0.01 },
  { id: 'rocket_ribbon', name: 'Colour ribbon', hint: 'Colour turns with pressure', shape: 'RIBBON', defaultSize: 0.035 },
];

/** Feather: changing the brush type changes only the tip shape and its size; colour, material and pattern stay. */
export function applyPaperRocketsBrush(brush: PaperRocketsBrush, current: BrushSettings): BrushSettings {
  const keep = current.rocketShape && current.rocketMaterial?.type === 'CUTOUT' ? current.rocketMaterial : undefined;
  const type = carriedMaterial(current) ?? 'SHADED';
  const rocketMaterial = keep || { ...(current.rocketShape ? current.rocketMaterial : undefined), type, pattern: current.rocketShape ? current.rocketMaterial?.pattern ?? 0 : 0 };
  const next: BrushSettings = {
    ...current,
    profile: 'conformal',
    brushEndTaper: undefined,
    materialType: rocketMaterial.type === 'SHADED' ? 'shaded' : rocketMaterial.type === 'CUTOUT' ? 'cutout' : 'shadeless',
    patternType: 'none',
    brushPresetId: brush.id,
    labBrush: undefined, // a Brush Studio brush picked before (owner 2026-11-22) must not keep its shape
    rocketShape: brush.shape,
    rocketMaterial,
  };
  // Keep the size the owner sees: the same bar number is the same line width on every brush.
  return current.size > 0 ? { ...next, size: worldSizeFromDisplay(displayBrushSize(current), next) } : { ...next, size: brush.defaultSize };
}

/** The brush type step places away (hold and drag on the Brush button flips through them).
 *  `shown` = ids in the Brush menu; brushes the owner took out of the menu are skipped (owner 2026-11-17). */
export function stepPaperRocketsBrush(currentId: string | undefined, step: number, shown?: ReadonlySet<string>): PaperRocketsBrush {
  const n = PAPERROCKETS_BRUSHES.length;
  const ok = (b: PaperRocketsBrush) => !shown || shown.has(b.id);
  if (!PAPERROCKETS_BRUSHES.some(ok)) throw new Error('stepPaperRocketsBrush: no tip shape is in the Brush menu.');
  let at = Math.max(0, PAPERROCKETS_BRUSHES.findIndex((b) => b.id === currentId));
  if (step === 0 && ok(PAPERROCKETS_BRUSHES[at])) return PAPERROCKETS_BRUSHES[at];
  const dir = step < 0 ? -1 : 1;
  for (let moved = 0; moved < Math.max(1, Math.abs(step)); moved++) {
    do { at = (((at + dir) % n) + n) % n; } while (!ok(PAPERROCKETS_BRUSHES[at]));
  }
  return PAPERROCKETS_BRUSHES[at];
}
