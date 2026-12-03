// The 22 Brush Studio brushes (owner 2026-11-22: 'I want to add all of these brushes plus ours'), with the settings of
// the owner's brush lab demo (audit-feedback/menu-overhaul/capture-brush-studio/phone/lab/index.html, 'presets').
// The line is built by src/core/labBrushGeometry.ts. The lab's own size is not used: picking a brush keeps the size the
// owner sees (owner rule: the same bar number is the same line width on every brush).
import type { BrushSettings, LabBrushKind, LabBrushParams } from '../types';
import { displayBrushSize, worldSizeFromDisplay } from '../shell/brushSize';

export type LabGroup = 'sketch' | 'paint' | '3d';
export interface LabBrush {
  id: string;
  name: string;
  group: LabGroup;
  kind: LabBrushKind;
  /** labSize: the brush's own size in the lab, turned into its width against the bar size (see applyLabBrush). */
  params: Partial<Omit<LabBrushParams, 'kind'>> & { roughness?: number; metalness?: number; labSize: number };
}

/** How wide this brush draws against the bar size. In the lab a pen is much thinner than a highlighter; the range is
 *  softened (power 0.7 around the lab's middle size 0.3) so every brush stays usable at the same bar number. */
export const labWidthOf = (labSize: number) => Math.max(0.12, Math.min(2, Math.pow(labSize / 0.3, 0.7)));

const DEFAULTS = { depth: 0.3, twist: 0, grain: 0.25, spacing: 0.25, scatter: 0.35, taper: 0.2, emission: 0, alpha: 1, roughness: 0.65, metalness: 0 };

export const LAB_BRUSHES: LabBrush[] = [
  { id: 'lab_technical_pen', name: 'Technical Pen', group: 'sketch', kind: 'tube', params: { labSize: .045, depth: 1, grain: 0, taper: 0, roughness: 0.85, unlit: true } },
  { id: 'lab_graphite_pencil', name: 'Graphite Pencil', group: 'sketch', kind: 'grain', params: { labSize: .085, grain: 0.85, alpha: 0.82, taper: 0.45, scatter: 0.15 } },
  { id: 'lab_ink_pen', name: 'Ink Pen', group: 'sketch', kind: 'ribbon', params: { labSize: .13, depth: 0.1, taper: 0.8, grain: 0.04 } },
  { id: 'lab_ballpoint', name: 'Ballpoint', group: 'sketch', kind: 'tube', params: { labSize: .025, depth: 1, taper: 0.1, grain: 0, unlit: true } },
  { id: 'lab_calligraphy', name: 'Calligraphy', group: 'sketch', kind: 'ribbon', params: { labSize: .24, depth: 0.08, twist: 0.55, taper: 0.6, grain: 0.02 } },
  { id: 'lab_chisel_marker', name: 'Chisel Marker', group: 'sketch', kind: 'ribbon', params: { labSize: .34, depth: 0.07, twist: 0.55, taper: 0, grain: 0.09, alpha: 0.9 } },
  { id: 'lab_highlighter', name: 'Highlighter', group: 'sketch', kind: 'ribbon', params: { labSize: .42, depth: 0.02, alpha: 0.36, taper: 0, grain: 0, unlit: true } },
  { id: 'lab_charcoal', name: 'Charcoal', group: 'sketch', kind: 'grain', params: { labSize: .32, grain: 0.95, scatter: 0.65, alpha: 0.65, taper: 0.3 } },
  { id: 'lab_hatching', name: 'Hatching', group: 'sketch', kind: 'hatch', params: { labSize: .35, spacing: 0.5, taper: 0.15, grain: 0 } },
  { id: 'lab_dry_brush', name: 'Dry Brush', group: 'paint', kind: 'bristles', params: { labSize: .3, grain: 0.86, spacing: 0.25, scatter: 0.35, taper: 0.45 } },
  { id: 'lab_gouache', name: 'Gouache', group: 'paint', kind: 'ribbon', params: { labSize: .37, depth: 0.1, grain: 0.4, roughness: 1, taper: 0.4 } },
  { id: 'lab_oil_impasto', name: 'Oil / Impasto', group: 'paint', kind: 'impasto', params: { labSize: .38, depth: 0.65, grain: 0.24, roughness: 0.36, taper: 0.35 } },
  { id: 'lab_watercolor', name: 'Watercolor', group: 'paint', kind: 'wash', params: { labSize: .5, alpha: 0.36, grain: 0.66, taper: 0.35 } },
  { id: 'lab_airbrush', name: 'Airbrush', group: 'paint', kind: 'spray', params: { labSize: .65, alpha: 0.24, scatter: 0.7, spacing: 0.2 } },
  { id: 'lab_tube', name: 'Tube', group: '3d', kind: 'tube', params: { labSize: .25, depth: 1, grain: 0, taper: 0.15 } },
  { id: 'lab_ribbon', name: 'Ribbon', group: '3d', kind: 'ribbon', params: { labSize: .5, depth: 0.04, twist: 0.7, grain: 0, taper: 0.15 } },
  { id: 'lab_clay', name: 'Clay', group: '3d', kind: 'impasto', params: { labSize: .65, depth: 0.9, grain: 0.3, roughness: 0.9, taper: 0.25 } },
  { id: 'lab_neon', name: 'Neon', group: '3d', kind: 'tube', params: { labSize: .14, depth: 1, grain: 0, emission: 2, taper: 0.2, roughness: 0.3 } },
  { id: 'lab_bristles', name: 'Bristles', group: '3d', kind: 'bristles', params: { labSize: .44, grain: 0.15, scatter: 0.4, spacing: 0.2, taper: 0.65 } },
  { id: 'lab_particles', name: 'Particles', group: '3d', kind: 'particles', params: { labSize: .55, scatter: 0.85, spacing: 0.55, roughness: 0.5 } },
  { id: 'lab_botanical', name: 'Botanical', group: '3d', kind: 'leaves', params: { labSize: .65, spacing: 0.65, scatter: 0.35, roughness: 0.9 } },
  { id: 'lab_wire', name: 'Wire', group: '3d', kind: 'tube', params: { labSize: .035, depth: 1, grain: 0, metalness: 0.85, roughness: 0.27, taper: 0 } },
];

/** True when the brush's own look is flat colour (no lighting), as in the lab. */
export const labIsFlat = (p: LabBrushParams) => Boolean(p.unlit) || ['wash', 'grain', 'spray', 'particles', 'hatch'].includes(p.kind);

/** Picks a Brush Studio brush: its shape and look come from the brush, the colour and the size on the bar stay. */
export function applyLabBrush(brush: LabBrush, current: BrushSettings): BrushSettings {
  const { roughness, metalness, labSize, ...rest } = { ...DEFAULTS, ...brush.params };
  const labBrush: LabBrushParams = { kind: brush.kind, ...rest, width: labWidthOf(labSize) };
  const flat = labIsFlat(labBrush);
  const next: BrushSettings = {
    ...current,
    labBrush,
    brushPresetId: brush.id,
    profile: ['tube', 'impasto', 'leaves'].includes(brush.kind) ? 'tube' : 'ribbon',
    materialType: flat ? 'shadeless' : 'shaded',
    activeLookName: flat ? 'Flat Paint' : 'Lit',
    roughness, metalness,
    emissiveIntensity: labBrush.emission,
    patternType: 'none',
    rocketShape: undefined, rocketMaterial: undefined, chosenMaterial: undefined,
    brushEndTaper: undefined, brushStartTaper: undefined, brushTipStretch: undefined,
    litFinish: undefined, shaderEffect: undefined, animatedEffect: undefined, customShader: undefined,
    matcapUrl: undefined, matcapTexture: undefined, previewUrl: undefined, lookTint: undefined,
  };
  return current.size > 0 ? { ...next, size: worldSizeFromDisplay(displayBrushSize(current), next) } : { ...next, size: 0.035 };
}
