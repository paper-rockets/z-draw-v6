import React from 'react';
import type { PaperRocketsBrush } from '../../presets/paperrocketsBrushes';

export const PAPERROCKETS_PREVIEW: Record<PaperRocketsBrush['shape'], string> = {
  POINTY: 'rocket_pointy', RECT: 'rocket_rect', CUBE: 'rocket_cube',
  MARKER: 'rocket_marker', WIDEBRUSH: 'rocket_widebrush', RIBBON: 'rocket_ribbon',
};
export const QUICK_BRUSH_IDS = ['streamline_ink', 'conformal_bead', 'spatial_pipe', 'chisel_marker'];
export const QUICK_BRUSH_LABELS: Record<string, string> = {
  streamline_ink: 'Flat Brush',
  conformal_bead: 'Surface Brush',
  spatial_pipe: 'Round Brush',
  chisel_marker: 'Wide Marker',
};
export const BRUSH_HELP: Record<string, string> = {
  streamline_ink: 'Everyday painting',
  conformal_bead: 'Follows objects',
  spatial_pipe: 'Raised 3D line',
  chisel_marker: 'Broad line',
  neon_cable: 'Glowing line',
  drafting_wire: 'Thin, precise line',
  mask_cutout: 'Cuts holes through lines',
  halftone_dot: 'Printed dot texture',
  stipple_texture: 'Sprayed dots',
  line_hatch: 'Parallel shading lines',
  crosshatch: 'Crossed shading lines',
  terrazzo_fleck: 'Speckled stone look',
};

/** A curved sheet, for "draw on a surface". */
export const SurfaceIcon: React.FC<{ strokeWidth?: number }> = ({ strokeWidth = 1.8 }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M3 16C6 10 8 6 12 4L22 7C18 10 15 14 14 20C10 18 7 17 3 16Z" />
  </svg>
);

export type Placement = 'sheet' | 'surface' | 'space' | 'guide';
