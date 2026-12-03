import { BrushSettings, StrokeProfile, MaterialType } from '../types';
import { DEFAULT_BRUSH_PRESETS, applyBrushPresetToSettings } from './brushPresets';
import { resolveAssetUrl } from '../utils/assetUrl';
import { displayBrushSize, worldSizeFromDisplay } from '../shell/brushSize';

const brushIcon = (filename: string) => resolveAssetUrl(`assets/brushes/${filename}`);

export interface CuratedBrush {
  id: string;
  name: string;
  category: 'Core' | 'Textures' | 'Surface' | 'Favorites';
  description: string;
  profile: StrokeProfile;
  materialType: MaterialType;
  patternType?: string;
  defaultSize: number;
  iconUrl: string;
  roughness?: number;
  domeFactor?: number;
  chiselAngle?: number;
  smoothingStrength?: number;
}

export const ROCKETS_CORE_BRUSHES: CuratedBrush[] = [
  {
    id: 'streamline_ink',
    name: 'Flat Ribbon',
    category: 'Core',
    description: 'Smooth, lightweight 3D ribbon band that turns with your stroke',
    profile: 'conformal',
    materialType: 'shaded',
    defaultSize: 0.035,
    iconUrl: brushIcon('clay.png'),
    roughness: 0.4,
    domeFactor: 0.2,
    smoothingStrength: 0.85,
  },
  {
    id: 'chisel_marker',
    name: 'Chisel Marker',
    category: 'Core',
    description: 'Angular calligraphic marker stroke with sharp edges',
    profile: 'marker',
    materialType: 'shadeless',
    defaultSize: 0.045,
    iconUrl: brushIcon('pinch.png'),
    chiselAngle: 45,
    roughness: 0.6,
    smoothingStrength: 0.65,
  },
  {
    id: 'neon_cable',
    name: 'Neon Glow',
    category: 'Core',
    description: 'Vibrant glowing light ribbon with radiant bloom',
    profile: 'ribbon',
    materialType: 'glow',
    defaultSize: 0.03,
    iconUrl: brushIcon('inflate.png'),
    roughness: 0.1,
    smoothingStrength: 0.8,
  },
  {
    id: 'drafting_wire',
    name: 'Fine Pen',
    category: 'Core',
    description: 'Ultra-thin precision ink stroke for clean outlines and details',
    profile: 'ribbon',
    materialType: 'shadeless',
    defaultSize: 0.012,
    iconUrl: brushIcon('crease.png'),
    roughness: 0.2,
    smoothingStrength: 0.9,
  },
  {
    id: 'conformal_bead',
    name: 'Surface Decal',
    category: 'Surface',
    description: 'Snaps directly onto 3D model surfaces like paint',
    profile: 'conformal',
    materialType: 'shaded',
    defaultSize: 0.04,
    iconUrl: brushIcon('flatten.png'),
    roughness: 0.4,
    smoothingStrength: 0.8,
  },
  {
    id: 'spatial_pipe',
    name: '3D Tube',
    category: 'Core',
    description: 'Volumetric round cylindrical pipe (heavier geometry)',
    profile: 'tube',
    materialType: 'shaded',
    defaultSize: 0.04,
    iconUrl: brushIcon('build.png'),
    roughness: 0.35,
    smoothingStrength: 0.75,
  },
  {
    id: 'mask_cutout',
    name: 'Cutout brush',
    category: 'Core',
    description: 'Negative-space masking curve for clean stencil cutouts',
    profile: 'ribbon',
    materialType: 'cutout',
    defaultSize: 0.04,
    iconUrl: brushIcon('smooth.png'),
    roughness: 0.5,
    smoothingStrength: 0.85,
  },
  {
    id: 'paperrockets_anime_toon',
    name: 'Anime Toon',
    category: 'Core',
    description: 'Crisp 3-step quantized anime lighting with 70/30 ambient/sun ratio',
    profile: 'ribbon',
    materialType: 'shaded',
    defaultSize: 0.04,
    iconUrl: brushIcon('smooth.png'),
    roughness: 0.25,
    smoothingStrength: 0.85,
  },
  {
    id: 'impasto_oil',
    name: 'Impasto Oil',
    category: 'Core',
    description: 'Thick tactile oil paint with brush-bristle micro-ridges and wet specular highlights',
    profile: 'conformal',
    materialType: 'impasto_oil',
    defaultSize: 0.045,
    iconUrl: brushIcon('clay.png'),
    roughness: 0.25,
    domeFactor: 0.35,
    smoothingStrength: 0.8,
  },
  {
    id: 'holographic_foil',
    name: 'Holographic Foil',
    category: 'Core',
    description: 'Shimmering iridescent foil with angle-dependent spectral dispersion and metallic sparkle',
    profile: 'ribbon',
    materialType: 'holographic_foil',
    defaultSize: 0.04,
    iconUrl: brushIcon('flatten.png'),
    roughness: 0.15,
    smoothingStrength: 0.85,
  },
];

export const ROCKETS_TEXTURE_BRUSHES: CuratedBrush[] = [
  {
    id: 'halftone_dot',
    name: 'Halftone Dot',
    category: 'Textures',
    description: 'Procedural manga screentone dot matrix pattern',
    profile: 'ribbon',
    materialType: 'shaded',
    patternType: 'dot',
    defaultSize: 0.055,
    iconUrl: brushIcon('smooth.png'),
  },
  {
    id: 'stipple_texture',
    name: 'Stipple Spray',
    category: 'Textures',
    description: 'Fine procedural stippling and particle spray pattern',
    profile: 'ribbon',
    materialType: 'shaded',
    patternType: 'stipple',
    defaultSize: 0.055,
    iconUrl: brushIcon('smooth.png'),
  },
  {
    id: 'line_hatch',
    name: 'Line Hatch',
    category: 'Textures',
    description: 'Directional parallel line hatching for comic shadows',
    profile: 'ribbon',
    materialType: 'shaded',
    patternType: 'line',
    defaultSize: 0.05,
    iconUrl: brushIcon('clay.png'),
  },
  {
    id: 'crosshatch',
    name: 'Crosshatch',
    category: 'Textures',
    description: 'Dense architectural and comic crosshatching screentone',
    profile: 'ribbon',
    materialType: 'shaded',
    patternType: 'cross',
    defaultSize: 0.05,
    iconUrl: brushIcon('pinch.png'),
  },
  {
    id: 'terrazzo_fleck',
    name: 'Terrazzo Fleck',
    category: 'Textures',
    description: 'Stylized multi-tone terrazzo stone flecks',
    profile: 'ribbon',
    materialType: 'shaded',
    patternType: 'terrazzo',
    defaultSize: 0.06,
    iconUrl: brushIcon('build.png'),
  },
];

export const ALL_ROCKETS_BRUSHES: CuratedBrush[] = [
  ...ROCKETS_CORE_BRUSHES,
  ...ROCKETS_TEXTURE_BRUSHES,
];

// Compatibility exports
export const SCULPT_BRUSHES: CuratedBrush[] = ROCKETS_CORE_BRUSHES;
export const SURFACE_BRUSHES: CuratedBrush[] = ALL_ROCKETS_BRUSHES;
export const CURATED_BRUSHES: CuratedBrush[] = ALL_ROCKETS_BRUSHES;

export type BrushCategoryTab = 'Favorites' | 'Core' | 'Textures' | 'Surface';

export function getBrushesForTab(tab: BrushCategoryTab): CuratedBrush[] {
  switch (tab) {
    case 'Favorites':
      return [ROCKETS_CORE_BRUSHES[0], ROCKETS_CORE_BRUSHES[1], ROCKETS_CORE_BRUSHES[2], ROCKETS_TEXTURE_BRUSHES[0]];
    case 'Core':
      return ROCKETS_CORE_BRUSHES;
    case 'Textures':
      return ROCKETS_TEXTURE_BRUSHES;
    case 'Surface':
      return ALL_ROCKETS_BRUSHES;
    default:
      return ROCKETS_CORE_BRUSHES;
  }
}

/**
 * Detects which curated brush is currently in hand.
 */
export function getActiveCuratedBrush(settings: BrushSettings): CuratedBrush {
  if (settings.brushPresetId) {
    const found = ALL_ROCKETS_BRUSHES.find((b) => b.id === settings.brushPresetId);
    if (found) return found;
  }

  // Deduce from settings
  if (settings.materialType === 'glow') {
    return ROCKETS_CORE_BRUSHES.find((b) => b.id === 'neon_cable') || ROCKETS_CORE_BRUSHES[0];
  }
  if (settings.materialType === 'cutout') {
    return ROCKETS_CORE_BRUSHES.find((b) => b.id === 'mask_cutout') || ROCKETS_CORE_BRUSHES[0];
  }
  if (settings.materialType === 'watercolor_living') {
    return ROCKETS_CORE_BRUSHES.find((b) => b.id === 'watercolor_glaze') || ROCKETS_CORE_BRUSHES[0];
  }
  if (settings.materialType === 'impasto_oil') {
    return ROCKETS_CORE_BRUSHES.find((b) => b.id === 'impasto_oil') || ROCKETS_CORE_BRUSHES[0];
  }
  if (settings.materialType === 'holographic_foil') {
    return ROCKETS_CORE_BRUSHES.find((b) => b.id === 'holographic_foil') || ROCKETS_CORE_BRUSHES[0];
  }
  if (settings.patternType === 'dot') {
    return ROCKETS_TEXTURE_BRUSHES.find((b) => b.id === 'halftone_dot') || ROCKETS_TEXTURE_BRUSHES[0];
  }
  if (settings.patternType === 'stipple') {
    return ROCKETS_TEXTURE_BRUSHES.find((b) => b.id === 'stipple_texture') || ROCKETS_TEXTURE_BRUSHES[0];
  }
  if (settings.patternType === 'line') {
    return ROCKETS_TEXTURE_BRUSHES.find((b) => b.id === 'line_hatch') || ROCKETS_TEXTURE_BRUSHES[0];
  }
  if (settings.patternType === 'cross') {
    return ROCKETS_TEXTURE_BRUSHES.find((b) => b.id === 'crosshatch') || ROCKETS_TEXTURE_BRUSHES[0];
  }
  if (settings.patternType === 'terrazzo') {
    return ROCKETS_TEXTURE_BRUSHES.find((b) => b.id === 'terrazzo_fleck') || ROCKETS_TEXTURE_BRUSHES[0];
  }

  if (settings.profile === 'marker') {
    return ROCKETS_CORE_BRUSHES.find((b) => b.id === 'chisel_marker')!;
  }
  if (settings.profile === 'conformal') {
    return ROCKETS_CORE_BRUSHES.find((b) => b.id === 'conformal_bead')!;
  }
  if (settings.profile === 'tube') {
    if ((settings.size ?? 0.035) <= 0.018) {
      return ROCKETS_CORE_BRUSHES.find((b) => b.id === 'drafting_wire')!;
    }
    return ROCKETS_CORE_BRUSHES.find((b) => b.id === 'spatial_pipe')!;
  }
  if (settings.profile === 'ribbon') {
    return ROCKETS_CORE_BRUSHES.find((b) => b.id === 'streamline_ink')!;
  }

  return ROCKETS_CORE_BRUSHES[0];
}

/**
 * Applies a curated brush to existing BrushSettings while preserving color.
 */
export function applyCuratedBrush(
  curated: CuratedBrush,
  current: BrushSettings
): BrushSettings {
  const carried = DEDICATED_LOOK_BRUSHES.has(curated.id) ? null : carriedMaterial(current);
  let applied = applyCuratedBrushBase(curated, current);
  if (curated.id === 'neon_cable') {
    // Neon Glow draws with the line shader's Glow look (round tip), the old flat 'glow' material shows no glow.
    applied = { ...applied, profile: 'conformal', materialType: 'shadeless', rocketShape: 'RECT', rocketMaterial: { type: 'GLOW', pattern: 0 } };
  } else if (carried) {
    // Picking a brush keeps the Material (Flat, Shaded, Glow) chosen in the Colour menu.
    applied = withRocketMaterial(applied, carried);
  }
  // Picking a brush keeps the size the owner sees: the same bar number is the same line width on every brush.
  return current.size > 0 ? { ...applied, size: worldSizeFromDisplay(displayBrushSize(current), applied) } : applied;
}

/** Brushes whose look is the brush itself, so they neither pass on nor take over a Material choice. */
const DEDICATED_LOOK_BRUSHES = new Set(['mask_cutout', 'neon_cable', 'impasto_oil', 'holographic_foil', 'paperrockets_anime_toon']);

/** The Material (Flat, Shaded, Glow) in hand, or null when a shader, matcap or special brush look is in hand. */
export function carriedMaterial(current: BrushSettings): 'FLAT' | 'SHADED' | 'GLOW' | null {
  if (current.materialType === 'matcap' || current.materialType === 'animated_fx') return null;
  if (current.chosenMaterial) return current.chosenMaterial;
  if (current.brushPresetId && DEDICATED_LOOK_BRUSHES.has(current.brushPresetId)) return null;
  const type = current.rocketMaterial?.type;
  if (type === 'FLAT' || type === 'SHADED' || type === 'GLOW') return type;
  if (current.materialType === 'shaded') return 'SHADED';
  if (current.materialType === 'shadeless') return 'FLAT';
  return null;
}

/** The tip shape Glow uses: a tip-shape brush keeps its own, every other brush glows as the round glowing line. */
export function glowShapeFor(settings: BrushSettings): NonNullable<BrushSettings['rocketShape']> {
  return settings.rocketShape ?? 'RECT';
}

/** Same settings the Colour menu Material row gives, kept in one place so the brush menu can reuse them. */
export function withRocketMaterial(s: BrushSettings, type: 'FLAT' | 'SHADED' | 'GLOW'): BrushSettings {
  const needsShape = !s.rocketShape && type === 'GLOW';
  return {
    ...s,
    ...(needsShape ? { rocketShape: glowShapeFor(s), profile: 'conformal' as const } : {}),
    rocketMaterial: { ...(s.rocketMaterial ?? { pattern: 0 }), type },
    chosenMaterial: type,
    litFinish: undefined,
    materialType: type === 'SHADED' ? 'shaded' : 'shadeless',
    activeLookName: type === 'SHADED' ? 'Lit' : 'Flat Paint',
    shaderEffect: undefined, animatedEffect: undefined, customShader: undefined,
    matcapUrl: undefined, matcapTexture: undefined, previewUrl: undefined, lookTint: undefined,
  };
}

function applyCuratedBrushBase(
  curated: CuratedBrush,
  current: BrushSettings
): BrushSettings {
  // An app brush never keeps the procedural shape of a 3D stroke profile picked before it.
  current = { ...current, rocketShape: undefined, rocketMaterial: undefined, brushEndTaper: undefined, labBrush: undefined };
  const fullPreset = DEFAULT_BRUSH_PRESETS.find((p) => p.id === curated.id);
  const isDedicatedMaterialBrush =
    curated.id === 'mask_cutout' ||
    curated.id === 'neon_cable' ||
    curated.id === 'watercolor_glaze' ||
    curated.id === 'impasto_oil' ||
    curated.id === 'holographic_foil';
  const hasActiveShaderOrMatcap = current.materialType === 'matcap' || current.materialType === 'animated_fx';
  const preserveMaterial = !isDedicatedMaterialBrush && hasActiveShaderOrMatcap;

  if (fullPreset) {
    const applied = applyBrushPresetToSettings(fullPreset, current);
    return {
      ...applied,
      color: current.color || applied.color,
      solidColor: current.solidColor || current.color || applied.color,
      size: current.size ?? applied.size,
      brushPresetId: curated.id,
      roughness: curated.roughness ?? applied.roughness,
      domeFactor: curated.domeFactor ?? applied.domeFactor,
      chiselAngle: curated.chiselAngle ?? applied.chiselAngle,
      smoothingStrength: curated.smoothingStrength ?? applied.smoothingStrength,
      materialType: preserveMaterial ? current.materialType : applied.materialType,
      matcapUrl: preserveMaterial ? current.matcapUrl : undefined,
      matcapTexture: preserveMaterial ? current.matcapTexture : undefined,
      previewUrl: preserveMaterial ? current.previewUrl : undefined,
      customShader: preserveMaterial ? current.customShader : undefined,
      shaderEffect: preserveMaterial ? current.shaderEffect : applied.shaderEffect,
      activeLookName: preserveMaterial ? current.activeLookName : applied.activeLookName,
    };
  }

  return {
    ...current,
    profile: curated.profile,
    materialType: preserveMaterial ? current.materialType : curated.materialType,
    patternType: (curated.patternType as any) || 'none',
    size: current.size ?? curated.defaultSize,
    solidColor: current.solidColor || current.color,
    brushPresetId: curated.id,
    roughness: curated.roughness ?? current.roughness,
    domeFactor: curated.domeFactor ?? current.domeFactor,
    chiselAngle: curated.chiselAngle ?? current.chiselAngle,
    smoothingStrength: curated.smoothingStrength ?? current.smoothingStrength,
    matcapUrl: preserveMaterial ? current.matcapUrl : undefined,
    matcapTexture: preserveMaterial ? current.matcapTexture : undefined,
    previewUrl: preserveMaterial ? current.previewUrl : undefined,
    customShader: preserveMaterial ? current.customShader : undefined,
    shaderEffect: preserveMaterial ? current.shaderEffect : undefined,
    activeLookName: preserveMaterial ? current.activeLookName : undefined,
  };
}
