// The plants of plant-sets.html and meadow-day.html, one list for both.
// Owner 2026-12-01 ('brushes for Meadows, Bunches ( no grass ) Individual no grass'): three kinds of brush, one row of buttons.
export type Kind = 'meadows' | 'bunches' | 'single';
export type Plants = [string, string][];
const FLOWERS: [string, Plants][] = [
  ['Wild flowers', [['new_trillium', 'White Trillium'], ['new_fireweed', 'Fireweed'], ['new_columbine', 'Wild Columbine'], ['new_harebell', 'Harebell'], ['new_woodlily', 'Wood Lily'], ['new_aster', 'New England Aster'], ['new_paintbrush', 'Indian Paintbrush'], ['new_bunchberry', 'Bunchberry'], ['new_dandelion', 'Dandelion'], ['new_coneflower', 'Coneflower'], ['new_susan', 'Black-eyed Susan'], ['new_lupine', 'Lupine'], ['new_forgetmenot', 'Forget-me-not'], ['new_bluebell', 'Bluebell'], ['new_marguerite', 'Oxeye Daisy'], ['new_lace', "Queen Anne's Lace"], ['from_summer_daisy', 'Summer Daisy'], ['from_summer_golden', 'Golden Buttercup'], ['from_summer_apricot', 'Apricot Cosmos'], ['from_summer_rose', 'Pink Wild Rose'], ['from_summer_cornflower', 'Blue Cornflower'], ['from_summer_field_poppy', 'Field Poppy'], ['from_summer_coral_poppy', 'Coral Poppy'], ['from_summer_crimson_poppy', 'Crimson Poppy']]],
  ['Garden flowers', [['new_rose', 'Rose'], ['new_peony', 'Peony'], ['new_lily', 'Lily'], ['new_iris', 'Iris'], ['new_foxglove', 'Foxglove'], ['new_tulip', 'Tulip'], ['new_lavender', 'Lavender'], ['new_daffodil', 'Daffodil'], ['new_anemone', 'Anemone'], ['new_dahlia', 'Dahlia'], ['new_hibiscus', 'Hibiscus'], ['new_crocus', 'Crocus'], ['new_snowdrop', 'Snowdrop'], ['new_pansy', 'Pansy'], ['new_calla', 'Calla Lily'], ['new_allium', 'Allium'], ['new_bleeding', 'Bleeding Heart']]],
];
const asBrush = (layout: string) => FLOWERS.map(([title, list]) => [title, list.map(([v, name]) => [`${layout}_${v}`, name])] as [string, Plants]);
export const KINDS: Record<Kind, [string, Plants][]> = {
  meadows: [
    ['Meadows', [['light_meadow', 'Wildflower Meadow'], ['light_toon', 'Poppy Meadow'], ['light_summer', 'Summer Meadow'], ['light_spring', 'Spring Meadow'], ['light_canada', 'Canadian Meadow'], ['light_wood', 'Woodland'], ['light_dandelion', 'Dandelion Meadow'], ['light_lavender', 'Lavender Field'], ['light_tulip', 'Tulip Field'], ['light_prairie', 'Prairie'], ['light_alpine', 'Alpine Meadow'], ['light_bluewood', 'Bluebell Wood'], ['light_cottage', 'Cottage Garden'], ['light_autumn', 'Autumn Meadow'], ['light_moon', 'Moonlight Meadow'], ['light_lupine', 'Lupine Meadow'], ['light_harvest', 'Harvest Field'], ['light_iris', 'Iris Meadow'], ['light_grass', 'Meadow Grass'], ['light_ground', 'Grass Ground'], ['light_wheat', 'Golden Wheat'], ['light_clover', 'Clover'], ['light_fern', 'Fern'], ['bank_fill', 'Bank']]],
    ['Vines', [['vine_rose', 'Wild Rose Vine'], ['vine_cornflower', 'Cornflower Vine'], ['vine_daisy', 'Daisy Vine'], ['vine_mixed', 'Mixed Vine'], ['vine_leafy', 'Leafy Vine']]],
  ],
  bunches: asBrush('bunch'),
  single: asBrush('lone'),
};
export const kindOf = (id: string): Kind => (id.startsWith('hidden_bunch_') ? 'bunches' : id.startsWith('hidden_lone_') ? 'single' : 'meadows');
