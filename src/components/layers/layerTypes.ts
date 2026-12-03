import { LayerBlendMode } from '../../types';

export const BLEND_MODES: Array<{
  id: LayerBlendMode;
  label: string;
  desc: string;
}> = [
  // Exactly the modes the engine renders (see materialCache / layerCompositor).
  { id: 'normal', label: 'Normal', desc: 'Lines cover what is behind them' },
  { id: 'multiply', label: 'Multiply', desc: 'Darkens, like layered ink' },
  { id: 'screen', label: 'Screen', desc: 'Lightens, like projected light' },
  { id: 'overlay', label: 'Overlay', desc: 'Boosts contrast of what is behind' },
  { id: 'add', label: 'Add', desc: 'Glowing, brightening mix' },
  { id: 'subtract', label: 'Subtract', desc: 'Removes colour from what is behind' },
];

export const COLOR_TAGS = [
  { name: 'none', color: 'transparent' },
  { name: 'red', color: '#ef4444' },
  { name: 'orange', color: '#f97316' },
  { name: 'amber', color: '#f59e0b' },
  { name: 'emerald', color: '#10b981' },
  { name: 'cyan', color: '#06b6d4' },
  { name: 'indigo', color: '#6366f1' },
  { name: 'pink', color: '#ec4899' },
];

export type LayersTabId = 'groups' | 'pictures' | 'scene';
