import type { BrushSettings } from '../types';

export type InsectKind = 'butterfly' | 'bee' | 'firefly';
export type InsectPalette = 'pastel' | 'monarch' | 'morpho' | 'sakura';

export const INSECT_BRUSHES: { id: string; name: string; kind: InsectKind; size: number }[] = [
];

export const INSECT_PALETTES: { id: InsectPalette; name: string; colors: string[] }[] = [
  { id: 'pastel', name: 'Meadow Pastel', colors: ['#ff7b9c', '#ffd166', '#4cc9f0'] },
  { id: 'monarch', name: 'Warm Monarch', colors: ['#f97316', '#facc15', '#ea580c'] },
  { id: 'morpho', name: 'Azure Morpho', colors: ['#0ea5e9', '#6366f1', '#2dd4bf'] },
  { id: 'sakura', name: 'Sakura Blossom', colors: ['#f472b6', '#fb7185', '#e879f9'] },
];

export function applyInsectBrush(brush: typeof INSECT_BRUSHES[number], current: BrushSettings): BrushSettings {
  return {
    ...current,
    brushPresetId: brush.id,
    activeLookName: brush.name,
    insectKind: brush.kind,
    insectPalette: current.insectPalette ?? 'pastel',
    insectSeed: undefined,
    botanicalVariety: undefined,
    botanicalSeed: undefined,
    profile: 'conformal',
    materialType: 'shadeless',
    patternType: 'none',
    size: brush.size,
    opacity: 1,
    smoothingAlgorithm: 'streamline',
    smoothingStrength: 0.3,
    straightLineMode: false,
    magneticEndpointSnapping: false,
    rocketShape: undefined,
    rocketMaterial: undefined,
    customShader: undefined,
    shaderEffect: undefined,
  };
}
