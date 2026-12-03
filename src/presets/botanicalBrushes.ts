import type { BrushSettings } from '../types';
import { KINDS, type Kind } from '../demo/plantLists';

export interface BotanicalBrush {
  id: string;
  name: string;
  hint: string;
  variety: string;
  category: 'Flowers' | 'Vines' | 'Flora 3D' | 'Meadow' | 'Trees and Shrubs' | 'Ground Cover' | 'Sky and Water';
  defaultSize: number;
  /** 3D tab group (owner 2026-11-20): Flowers, Orchids or Vines; Meadows added 2026-11-27. */
  menuGroup: 'flowers' | 'orchids' | 'vines' | 'meadows' | 'bunches' | 'single' | 'extras';
}

export const BOTANICAL_BRUSHES: BotanicalBrush[] = [
  // ── Procedural Flowers ──
  // Owner 2026-11-27 ('replace the old ones'): Field of Flowers is off the menu, Meadow takes its place. The engine
  // still draws variety 'field', so old drawings that used it open as before.
  {
    // Owner 2026-11-27: whole meadow from the other AI (botanical-brush/MeadowFieldBrush.js): grass, wild oats, daisies, lupines, poppies, yarrow, pollen.
    id: 'botanical_meadow_field',
    name: '✿ Meadow',
    hint: 'A full summer meadow: grass, wild oats, daisies, lupines, poppies and yarrow',
    variety: 'meadow_field',
    category: 'Meadow',
    defaultSize: 0.045,
    menuGroup: 'meadows'
  },
  {
    // Owner 2026-11-27: cartoon-shaded wildflower field from the other AI (botanical-brush/ToonWildflowerField.js).
    id: 'botanical_toon_wildflower_field',
    name: '✿ Toon Meadow',
    hint: 'Cartoon-shaded wildflower field: poppies, daisies, cosmos, cornflowers, lavender',
    variety: 'toon_wildflower_field',
    category: 'Meadow',
    defaultSize: 0.045,
    menuGroup: 'meadows'
  },
  {
    // Owner 2026-11-27: the other AI's own rewrite of the meadow (botanical-brush/SummerMeadowBrush.js), to compare.
    id: 'botanical_summer_meadow_field',
    name: '✿ Summer Meadow',
    hint: 'Warm summer field: grass, oats, daisy sprays, buttercups, poppies, clover, lace',
    variety: 'summer_meadow_field',
    category: 'Meadow',
    defaultSize: 0.045,
    menuGroup: 'meadows'
  },
  {
    // Owner 2026-11-27: 'grass only brush too' - Meadow without flowers (ground, grass, wild oats).
    id: 'botanical_meadow_grass',
    name: '✿ Meadow Grass',
    hint: 'Grass on an uneven patch of ground, no flowers',
    variety: 'meadow_grass',
    category: 'Meadow',
    defaultSize: 0.045,
    menuGroup: 'meadows'
  },
  {
    // Owner 2026-11-27: Toon Meadow without flowers (ground, grass, seed plumes).
    id: 'botanical_toon_grass',
    name: '✿ Toon Grass',
    hint: 'Cartoon grass on a painted patch of ground, no flowers',
    variety: 'toon_grass',
    category: 'Meadow',
    defaultSize: 0.045,
    menuGroup: 'meadows'
  },
  {
    // Owner 2026-11-27: 'a brush for non 3d grass, just the texture to fill' - the grass ground only, flat.
    id: 'botanical_grass_ground',
    name: '✿ Grass Ground',
    hint: 'Flat grass ground to fill an area, no 3D blades',
    variety: 'grass_ground',
    category: 'Meadow',
    defaultSize: 0.045,
    menuGroup: 'meadows'
  },
  {
    // Owner 2026-11-27 ('only golden wheat'): cartoon wheat field from the other AI (botanical-brush/ToonNaturePack.js).
    id: 'botanical_golden_wheat',
    name: '✿ Golden Wheat',
    hint: 'Cartoon wheat field that rolls in the wind',
    variety: 'golden_wheat',
    category: 'Meadow',
    defaultSize: 0.045,
    menuGroup: 'meadows'
  },
  {
    // Owner 2026-11-28 ('Yes, both'): butterflies from the other AI (botanical-brush/FlockBrush.js). In the Meadows
    // group: the 3D tab has room for four group buttons on a phone, so no new group was added.
    id: 'botanical_flock',
    name: '✿ Butterflies',
    hint: 'Butterflies that flutter around the line you draw',
    variety: 'flock',
    category: 'Sky and Water',
    defaultSize: 0.045,
    menuGroup: 'meadows'
  },
  {
    // Owner 2026-11-28: the same brush with birds (engine variety flock_birds).
    id: 'botanical_flock_birds',
    name: '✿ Birds',
    hint: 'Small birds that circle above the line you draw',
    variety: 'flock_birds',
    category: 'Sky and Water',
    defaultSize: 0.045,
    menuGroup: 'meadows'
  },
  {
    // Owner 2026-11-28 ('Yes, both'): rain and puddles from the other AI (botanical-brush/RainBrush.js), in the
    // Meadows group like Butterflies and Birds. Rain streaks are rain-blue so they show on a light background.
    id: 'botanical_rain',
    name: '≈ Rain and Puddles',
    hint: 'Rain falling over the line you draw, with rippling puddles below',
    variety: 'rain',
    category: 'Sky and Water',
    defaultSize: 0.045,
    menuGroup: 'meadows'
  },
  {
    // Owner 2026-11-27: cartoon water from the other AI (botanical-brush/ToonWaterBrush.js): tap = puddle, loop = pond, line = stream.
    id: 'botanical_toon_water',
    name: '≈ Toon Water',
    hint: 'Cartoon water: tap for a puddle, draw a loop for a pond, a line for a stream',
    variety: 'toon_water',
    category: 'Sky and Water',
    defaultSize: 0.045,
    menuGroup: 'meadows' // owner 2026-11-30: in the app menu next to Rain, with a Water row (Auto / Puddle / Lake)
  },
  {
    // Owner 2026-11-30: a second auto-fill brush next to Water (botanical-brush/BankFillBrush.js), with a Fill row
    // (Grass / Meadow). No plant stands in Toon Water, so where they meet reads as the bank.
    id: 'botanical_bank_fill',
    name: '✿ Bank',
    hint: 'Draw a shape to fill it with grass or meadow that makes the shore around water',
    variety: 'bank_fill',
    category: 'Meadow',
    defaultSize: 0.045,
    menuGroup: 'meadows'
  },
  {
    id: 'botanical_wildflower',
    name: '✿ Wildflower',
    hint: 'Delicate 5-petal wildflower with luminous buttercup center',
    variety: 'wildflower',
    category: 'Flowers',
    defaultSize: 0.045,
    menuGroup: 'flowers'
  },
  {
    id: 'botanical_daisy',
    name: '✿ Daisy',
    hint: 'Meadow daisy with radiant ray florets and textured pollen cushion',
    variety: 'daisy',
    category: 'Flowers',
    defaultSize: 0.05,
    menuGroup: 'flowers'
  },
  {
    id: 'botanical_bellflower',
    name: '✿ Bellflower',
    hint: 'Graceful nodding star-bell on sweeping cantilever S-arch',
    variety: 'bellflower',
    category: 'Flowers',
    defaultSize: 0.05,
    menuGroup: 'flowers'
  },
  {
    id: 'botanical_cluster',
    name: '✿ Blossom Cluster',
    hint: 'Clustered cherry and apple blossom pedicels',
    variety: 'cluster',
    category: 'Flowers',
    defaultSize: 0.045,
    menuGroup: 'flowers'
  },
  {
    id: 'botanical_tulip',
    name: '✿ Cupped Tulip',
    hint: '6 interlocking concentric cylindrical shell tepals with clasping leaves',
    variety: 'tulip',
    category: 'Flowers',
    defaultSize: 0.055,
    menuGroup: 'flowers'
  },
  {
    id: 'botanical_poppy',
    name: '✿ Crinkled Poppy',
    hint: '4 wide crinkled saucer petals with dark velvet boss',
    variety: 'poppy',
    category: 'Flowers',
    defaultSize: 0.055,
    menuGroup: 'flowers'
  },
  {
    id: 'botanical_orchid',
    name: '✿ Arching Orchid',
    hint: 'Curving raceme with Phalaenopsis wing petals & speckled 3-lobed lip',
    variety: 'orchid',
    category: 'Flowers',
    defaultSize: 0.055,
    menuGroup: 'orchids'
  },
  {
    id: 'botanical_orchid_spray',
    name: '✿ Orchid Spray',
    hint: 'Long arching spray of ten orchids in mixed colours',
    variety: 'orchid_spray',
    category: 'Flowers',
    defaultSize: 0.05,
    menuGroup: 'orchids'
  },
  {
    id: 'botanical_orchid_sprig',
    name: '✿ Orchid Sprig',
    hint: 'A short stem of three orchids',
    variety: 'orchid_sprig',
    category: 'Flowers',
    defaultSize: 0.05,
    menuGroup: 'orchids'
  },
  {
    id: 'botanical_orchid_stem',
    name: '✿ Orchid Stem',
    hint: 'One orchid on its stem',
    variety: 'orchid_stem',
    category: 'Flowers',
    defaultSize: 0.05,
    menuGroup: 'orchids'
  },
  {
    id: 'botanical_garden',
    name: '🌸 Mixed Garden',
    hint: 'Diverse living garden mix of flowers and climbing stems',
    variety: 'mixed',
    category: 'Flowers',
    defaultSize: 0.05,
    menuGroup: 'flowers'
  },

  // ── Living Vines ──
  {
    id: 'botanical_vine',
    name: '🌿 Living Vines',
    hint: 'Bishop parallel-transport climbing vines with lush leaves and tendrils',
    variety: 'vine',
    category: 'Vines',
    defaultSize: 0.04,
    menuGroup: 'vines'
  },

  // ── Flora 3D Modes ──
  {
    id: 'flora_garden',
    name: '🌸 Flora Garden',
    hint: 'Flōra 3D winding stems with alternating leaves and flowers',
    variety: 'flora_garden',
    category: 'Flora 3D',
    defaultSize: 0.045,
    menuGroup: 'vines'
  },
  {
    id: 'flora_vine',
    name: '🌿 Flora Vine',
    hint: 'Flōra 3D winding foliage with curled tendrils',
    variety: 'flora_vine',
    category: 'Flora 3D',
    defaultSize: 0.04,
    menuGroup: 'vines'
  },
  {
    id: 'flora_blossoms',
    name: '🌺 Flora Blossoms',
    hint: 'Flōra 3D dense radiating blossom sprays',
    variety: 'flora_blossoms',
    category: 'Flora 3D',
    defaultSize: 0.045,
    menuGroup: 'flowers'
  },

  // ── Ghibli Meadow Grass ──

  // ── Trees and Shrubs ──

  // ── Ground Cover ──

  // ── Sky and Water ──
];

export const BOTANICAL_PREVIEW_MAP: Record<string, string> = {
  botanical_wildflower: 'botanical_wildflower',
  botanical_daisy: 'botanical_daisy',
  botanical_bellflower: 'botanical_bellflower',
  botanical_cluster: 'botanical_cluster',
  botanical_tulip: 'botanical_tulip',
  botanical_poppy: 'botanical_poppy',
  botanical_orchid: 'botanical_orchid',
  botanical_orchid_spray: 'botanical_orchid_spray',
  botanical_orchid_sprig: 'botanical_orchid_sprig',
  botanical_orchid_stem: 'botanical_orchid_stem',
  botanical_field: 'botanical_field', // off the menu 2026-11-27; kept so old drawings still open
  botanical_meadow_field: 'botanical_meadow_field',
  botanical_toon_wildflower_field: 'botanical_toon_wildflower_field',
  botanical_summer_meadow_field: 'botanical_summer_meadow_field',
  botanical_meadow_grass: 'botanical_meadow_grass',
  botanical_toon_grass: 'botanical_toon_grass',
  botanical_grass_ground: 'botanical_grass_ground',
  botanical_golden_wheat: 'botanical_golden_wheat',
  botanical_flock: 'botanical_flock',
  botanical_flock_birds: 'botanical_flock_birds',
  botanical_rain: 'botanical_rain',
  botanical_toon_water: 'botanical_toon_water',
  botanical_bank_fill: 'botanical_bank_fill',
  botanical_garden: 'botanical_garden',
  botanical_vine: 'botanical_vine',
  flora_garden: 'flora_garden',
  flora_vine: 'flora_vine',
  flora_blossoms: 'flora_blossoms',
};

/** Owner 2026-12-02 ('replace all the flowers, all the vegetation we have in the app with the new one'): the Plant Sets
 * plants (meadows, vines, bunches, single flowers) are the app's 3D menu now. Same ids as plant-sets.html (hidden_<variety>),
 * so a plant looks the same in both. The old BOTANICAL_BRUSHES stay so drawings made with them still open as before. */
export const NEW_PLANT_BRUSHES: BotanicalBrush[] = (Object.entries(KINDS) as [Kind, [string, [string, string][]][]][]).flatMap(([kind, sets]) =>
  sets.flatMap(([, list]) => list.map(([variety, name]): BotanicalBrush => ({
    id: `hidden_${variety}`, name, hint: '', variety, category: 'Meadow', defaultSize: 0.045,
    menuGroup: kind === 'bunches' ? 'bunches' : kind === 'single' ? 'single' : 'meadows',
  }))));

/** Every plant the app can draw with: the new ones, then the old ones (kept for drawings made before 2026-12-02). */
export const ALL_PLANT_BRUSHES: BotanicalBrush[] = [...NEW_PLANT_BRUSHES, ...BOTANICAL_BRUSHES];

export function isBotanicalBrush(id?: string): boolean {
  if (!id) return false;
  return ALL_PLANT_BRUSHES.some((b) => b.id === id);
}

export function applyBotanicalBrush(brush: BotanicalBrush, current: BrushSettings): BrushSettings {
  return {
    ...current,
    profile: 'conformal',
    materialType: 'watercolor_living',
    patternType: 'none',
    smoothingAlgorithm: 'streamline',
    smoothingStrength: 0.85,
    size: brush.defaultSize,
    brushPresetId: brush.id,
    botanicalVariety: brush.variety,
    insectKind: undefined,
    rocketShape: undefined,
    rocketMaterial: undefined
  };
}
