import type { BrushSettings } from '../types';
import { CURATED_BRUSHES, applyCuratedBrush } from './curatedBrushes';

/** One saved brush in a project's preset list: either a full settings snapshot or a starter. */
export interface BrushPresetEntry {
  id: string;
  name: string;
  /** A saved snapshot (no live texture object). */
  settings?: Partial<BrushSettings>;
  /** A starter: the id of a curated brush, loaded with applyCuratedBrush. */
  starterId?: string;
}

/** Names from the Brush menu cards where one exists (same list as QUICK_BRUSH_LABELS in components/pro/dockData.tsx). */
const STARTER_LABELS: Record<string, string> = {
  streamline_ink: 'Flat Ribbon',
  chisel_marker: 'Chisel Marker',
  neon_cable: 'Neon Glow',
  drafting_wire: 'Fine Pen',
  conformal_bead: 'Surface Decal',
  spatial_pipe: '3D Tube',
  paperrockets_anime_toon: 'Anime Toon',
  impasto_oil: 'Impasto Oil',
  holographic_foil: 'Holographic Foil',
  halftone_dot: 'Halftone Dot',
  stipple_texture: 'Stipple Spray',
  line_hatch: 'Line Hatch',
  crosshatch: 'Crosshatch',
  terrazzo_fleck: 'Terrazzo Fleck',
};

/** The brushes every new project starts with (all curated brushes except the cut-out one). */
export function makeStarterPresets(): BrushPresetEntry[] {
  return CURATED_BRUSHES
    .filter((brush) => brush.id !== 'mask_cutout')
    .map((brush) => ({ id: `starter-${brush.id}`, name: STARTER_LABELS[brush.id] || brush.name, starterId: brush.id }));
}

/** The new settings for a starter entry (keeps the user's colour), or null when the curated brush is gone. */
export function applyStarterPreset(starterId: string, current: BrushSettings): BrushSettings | null {
  const brush = CURATED_BRUSHES.find((item) => item.id === starterId);
  return brush ? applyCuratedBrush(brush, current) : null;
}

/** The colour shown in the small dot of a list item. */
export function presetDotColour(entry: BrushPresetEntry): string {
  return entry.settings?.color || entry.settings?.solidColor || '#2b2b2b';
}
