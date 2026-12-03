import type { BrushSettings } from '../types';
import { getLitFinish } from './litFinishes';
import LIT_PREVIEW_IDS from './litPreviews.json';

const LIT_PREVIEWS = new Set<string>(LIT_PREVIEW_IDS as string[]);

/**
 * Flower and insect brushes draw their own colours, so the plain colour (often the old black)
 * says nothing about them. The Colour button shows the brush's picture instead (owner T1).
 */
export function brushLookPicture(settings: BrushSettings): string | undefined {
  // Owner 2026-11-30: a Lit material shows its ball, as long as it still has its own colour.
  if (settings.materialType === 'shaded' && settings.litFinish) {
    const finish = getLitFinish(settings.litFinish) as any;
    const id = 'lit_' + settings.litFinish.toLowerCase().replace(/[^a-z0-9]+/g, '_');
    const own = String(finish?.[3] || '#cf5b52').toLowerCase();
    return finish && LIT_PREVIEWS.has(id) && own === String(settings.color).toLowerCase() ? `${import.meta.env.BASE_URL}lit-previews/${id}.webp` : undefined;
  }
  if (!settings.botanicalVariety && !settings.insectKind) return undefined;
  if (!settings.brushPresetId) return undefined;
  // Owner 2026-12-02 (Colour button was blank with a new plant picked): the new plants' pictures are the Plant Sets ones.
  if (settings.brushPresetId.startsWith('hidden_') && settings.botanicalVariety) return `${import.meta.env.BASE_URL}plant-icons/${settings.botanicalVariety}.png`;
  return `${import.meta.env.BASE_URL}brush-previews/${settings.brushPresetId}.png`;
}
