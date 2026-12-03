/**
 * @fileoverview CuratedPaletteLibrary.ts
 * Production-grade color catalog for 3D vector drawing and living ink materials.
 * Defines 60 cohesive, pre-formulated designer swatches across 6 distinct aesthetic themes.
 */

export type FinishType = 'matte' | 'metallic' | 'satin' | 'glow' | 'chameleon';

export interface ChameleonStop {
  name: string;
  hex: string;
  sRGB: [number, number, number];
}

export interface ColorSwatch {
  id: string;
  name: string;
  hex: string;
  sRGB: [number, number, number];
  finish: FinishType;
  themeId: string;
  f0?: [number, number, number];
  glowMultiplier?: number;
  ramp?: [ChameleonStop, ChameleonStop, ChameleonStop];
}

export interface ThemePalette {
  id: string;
  name: string;
  description: string;
  swatches: ColorSwatch[];
}

export const PALETTE_CATALOG: ThemePalette[] = [
  {
    id: "sakura_stationery",
    name: "Sakura & Japanese Stationery",
    description: "Soft milky pastels and milk tea watercolors inspired by Japanese gel pens and delicate washi tape.",
    swatches: [
      { id: "sakura_milky_strawberry", name: "Milky Strawberry", hex: "#F8B4C0", sRGB: [0.973, 0.706, 0.753], finish: "satin", themeId: "sakura_stationery" },
      { id: "sakura_matcha_creme", name: "Matcha Crème", hex: "#A8C398", sRGB: [0.659, 0.765, 0.596], finish: "matte", themeId: "sakura_stationery" },
      { id: "sakura_taro_milk", name: "Taro Milk", hex: "#C5B4E3", sRGB: [0.773, 0.706, 0.890], finish: "satin", themeId: "sakura_stationery" },
      { id: "sakura_petal", name: "Sakura Petal", hex: "#FFD1DC", sRGB: [1.000, 0.820, 0.863], finish: "satin", themeId: "sakura_stationery" },
      { id: "sakura_sweet_butter", name: "Sweet Butter", hex: "#FDF1B8", sRGB: [0.992, 0.945, 0.722], finish: "matte", themeId: "sakura_stationery" },
      { id: "sakura_hojicha_brown", name: "Hojicha Brown", hex: "#B38867", sRGB: [0.702, 0.533, 0.404], finish: "matte", themeId: "sakura_stationery" },
      { id: "sakura_lavender_mist", name: "Lavender Mist", hex: "#D4CBE5", sRGB: [0.831, 0.796, 0.898], finish: "satin", themeId: "sakura_stationery" },
      { id: "sakura_peach_soda", name: "Peach Soda", hex: "#FBC4AB", sRGB: [0.984, 0.769, 0.671], finish: "satin", themeId: "sakura_stationery" },
      { id: "sakura_milk_mint", name: "Milk Mint", hex: "#B7E4C7", sRGB: [0.718, 0.894, 0.780], finish: "matte", themeId: "sakura_stationery" },
      { id: "sakura_porcelain_cream", name: "Porcelain Cream", hex: "#FAF0E6", sRGB: [0.980, 0.941, 0.902], finish: "satin", themeId: "sakura_stationery" }
    ]
  },
  {
    id: "precious_metals",
    name: "Precious Metals & Royal Minerals",
    description: "High-reflectance metallic gel inks with calibrated physical specular F0 and anisotropic luster.",
    swatches: [
      { id: "metal_24k_gold", name: "24K Imperial Gold", hex: "#FFD700", sRGB: [1.000, 0.843, 0.000], finish: "metallic", themeId: "precious_metals", f0: [1.00, 0.78, 0.34] },
      { id: "metal_champagne_rose_gold", name: "Champagne Rose Gold", hex: "#ECC5B2", sRGB: [0.925, 0.773, 0.698], finish: "metallic", themeId: "precious_metals", f0: [0.98, 0.72, 0.68] },
      { id: "metal_antique_bronze", name: "Antique Bronze", hex: "#996515", sRGB: [0.600, 0.396, 0.082], finish: "metallic", themeId: "precious_metals", f0: [0.85, 0.60, 0.32] },
      { id: "metal_sterling_silver", name: "Sterling Silver", hex: "#E6E8FA", sRGB: [0.902, 0.910, 0.980], finish: "metallic", themeId: "precious_metals", f0: [0.97, 0.96, 0.95] },
      { id: "metal_gunmetal_carbon", name: "Gunmetal Carbon", hex: "#3A3F47", sRGB: [0.227, 0.247, 0.278], finish: "metallic", themeId: "precious_metals", f0: [0.42, 0.44, 0.48] },
      { id: "metal_polished_copper", name: "Polished Copper", hex: "#C86432", sRGB: [0.784, 0.392, 0.196], finish: "metallic", themeId: "precious_metals", f0: [0.95, 0.64, 0.54] },
      { id: "metal_titanium_violet", name: "Titanium Violet", hex: "#8E7CC3", sRGB: [0.557, 0.486, 0.765], finish: "metallic", themeId: "precious_metals", f0: [0.68, 0.52, 0.82] },
      { id: "metal_platinum_white", name: "Platinum White", hex: "#F0F4F8", sRGB: [0.941, 0.957, 0.973], finish: "metallic", themeId: "precious_metals", f0: [0.92, 0.93, 0.95] },
      { id: "metal_deep_brass", name: "Deep Brass", hex: "#C5A059", sRGB: [0.773, 0.627, 0.349], finish: "metallic", themeId: "precious_metals", f0: [0.91, 0.78, 0.43] },
      { id: "metal_molten_pewter", name: "Molten Pewter", hex: "#7D8491", sRGB: [0.490, 0.518, 0.569], finish: "metallic", themeId: "precious_metals", f0: [0.65, 0.68, 0.72] }
    ]
  },
  {
    id: "neotokyo_cyberpunk",
    name: "Neo-Tokyo Cyberpunk",
    description: "Hyper-saturated fluorescent pigments and glowing toxic slime inks with HDR emissive energy > 1.5.",
    swatches: [
      { id: "cyber_laser_cyan", name: "Laser Cyan", hex: "#00F0FF", sRGB: [0.000, 0.941, 1.000], finish: "glow", themeId: "neotokyo_cyberpunk", glowMultiplier: 2.2 },
      { id: "cyber_acid_lime", name: "Radioactive Acid Lime", hex: "#39FF14", sRGB: [0.224, 1.000, 0.078], finish: "glow", themeId: "neotokyo_cyberpunk", glowMultiplier: 2.5 },
      { id: "cyber_hot_magenta", name: "Hot Cyber Magenta", hex: "#FF007F", sRGB: [1.000, 0.000, 0.498], finish: "glow", themeId: "neotokyo_cyberpunk", glowMultiplier: 2.1 },
      { id: "cyber_ultraviolet_plasma", name: "Ultraviolet Plasma", hex: "#BD00FF", sRGB: [0.741, 0.000, 1.000], finish: "glow", themeId: "neotokyo_cyberpunk", glowMultiplier: 2.4 },
      { id: "cyber_high_voltage_amber", name: "High-Voltage Amber", hex: "#FF9900", sRGB: [1.000, 0.600, 0.000], finish: "glow", themeId: "neotokyo_cyberpunk", glowMultiplier: 2.0 },
      { id: "cyber_electric_cobalt", name: "Electric Cobalt", hex: "#0047FF", sRGB: [0.000, 0.278, 1.000], finish: "glow", themeId: "neotokyo_cyberpunk", glowMultiplier: 2.2 },
      { id: "cyber_toxic_slime", name: "Toxic Slime", hex: "#76FF03", sRGB: [0.463, 1.000, 0.012], finish: "glow", themeId: "neotokyo_cyberpunk", glowMultiplier: 2.3 },
      { id: "cyber_glitch_pink", name: "Glitch Pink", hex: "#FF2A85", sRGB: [1.000, 0.165, 0.522], finish: "glow", themeId: "neotokyo_cyberpunk", glowMultiplier: 2.0 },
      { id: "cyber_synthwave_purple", name: "Synthwave Purple", hex: "#9D00FF", sRGB: [0.616, 0.000, 1.000], finish: "glow", themeId: "neotokyo_cyberpunk", glowMultiplier: 2.1 },
      { id: "cyber_reactor_yellow", name: "Reactor Yellow", hex: "#FFEE00", sRGB: [1.000, 0.933, 0.000], finish: "glow", themeId: "neotokyo_cyberpunk", glowMultiplier: 2.4 }
    ]
  },
  {
    id: "botanical_earth",
    name: "Botanical & Earth Studio",
    description: "Rich organic mineral earth and ceramic tones calibrated for matte drying and capillary paper grain bleed.",
    swatches: [
      { id: "earth_forest_canopy", name: "Deep Forest Canopy", hex: "#1B3B2B", sRGB: [0.106, 0.231, 0.169], finish: "matte", themeId: "botanical_earth" },
      { id: "earth_terracotta_clay", name: "Terracotta Clay", hex: "#C85A32", sRGB: [0.784, 0.353, 0.196], finish: "matte", themeId: "botanical_earth" },
      { id: "earth_olive_drab", name: "Olive Drab", hex: "#556B2F", sRGB: [0.333, 0.420, 0.184], finish: "matte", themeId: "botanical_earth" },
      { id: "earth_raw_umber", name: "Raw Umber", hex: "#5C4033", sRGB: [0.361, 0.251, 0.200], finish: "matte", themeId: "botanical_earth" },
      { id: "earth_burnt_sienna", name: "Burnt Sienna", hex: "#8A3324", sRGB: [0.541, 0.200, 0.141], finish: "matte", themeId: "botanical_earth" },
      { id: "earth_desert_ochre", name: "Desert Ochre", hex: "#C99700", sRGB: [0.788, 0.592, 0.000], finish: "matte", themeId: "botanical_earth" },
      { id: "earth_eucalyptus_sage", name: "Eucalyptus Sage", hex: "#7D9D8B", sRGB: [0.490, 0.616, 0.545], finish: "satin", themeId: "botanical_earth" },
      { id: "earth_slate_riverbed", name: "Slate Riverbed", hex: "#4A5568", sRGB: [0.290, 0.333, 0.408], finish: "satin", themeId: "botanical_earth" },
      { id: "earth_wild_moss", name: "Wild Moss", hex: "#435E34", sRGB: [0.263, 0.369, 0.204], finish: "matte", themeId: "botanical_earth" },
      { id: "earth_crimson_bark", name: "Crimson Bark", hex: "#4E1A1A", sRGB: [0.306, 0.102, 0.102], finish: "matte", themeId: "botanical_earth" }
    ]
  },
  {
    id: "sweet_pop_candy",
    name: "Sweet Pop Candy & Gel Pens",
    description: "High-dopamine sugary brights engineered for multi-stripe racing ribbons and glossy confectionery finishes.",
    swatches: [
      { id: "candy_bubblegum_pink", name: "Bubblegum Pink", hex: "#FF5E97", sRGB: [1.000, 0.369, 0.592], finish: "satin", themeId: "sweet_pop_candy" },
      { id: "candy_blue_raspberry", name: "Blue Raspberry", hex: "#00B4D8", sRGB: [0.000, 0.706, 0.847], finish: "satin", themeId: "sweet_pop_candy" },
      { id: "candy_grape_soda", name: "Grape Soda Pop", hex: "#8338EC", sRGB: [0.514, 0.220, 0.925], finish: "satin", themeId: "sweet_pop_candy" },
      { id: "candy_lemon_drop", name: "Lemon Drop", hex: "#FFE600", sRGB: [1.000, 0.902, 0.000], finish: "satin", themeId: "sweet_pop_candy" },
      { id: "candy_orange_creamsicle", name: "Orange Creamsicle", hex: "#FF8800", sRGB: [1.000, 0.533, 0.000], finish: "satin", themeId: "sweet_pop_candy" },
      { id: "candy_sour_apple", name: "Sour Apple", hex: "#70E000", sRGB: [0.439, 0.878, 0.000], finish: "satin", themeId: "sweet_pop_candy" },
      { id: "candy_cotton_candy", name: "Cotton Candy", hex: "#FFAFCC", sRGB: [1.000, 0.686, 0.800], finish: "satin", themeId: "sweet_pop_candy" },
      { id: "candy_marshmallow", name: "Marshmallow", hex: "#F8F9FA", sRGB: [0.973, 0.976, 0.980], finish: "satin", themeId: "sweet_pop_candy" },
      { id: "candy_watermelon_slice", name: "Watermelon Slice", hex: "#FF3366", sRGB: [1.000, 0.200, 0.400], finish: "satin", themeId: "sweet_pop_candy" },
      { id: "candy_blueberry_slush", name: "Blueberry Slush", hex: "#3A86FF", sRGB: [0.227, 0.525, 1.000], finish: "satin", themeId: "sweet_pop_candy" }
    ]
  },
  {
    id: "moody_noir",
    name: "Moody Noir, Velvet & Dark Fantasy",
    description: "Deep cinematic jewel tones and optical multichrome pigments shifting across viewing angles.",
    swatches: [
      { id: "noir_obsidian_black", name: "Obsidian Black", hex: "#0B0C10", sRGB: [0.043, 0.047, 0.063], finish: "matte", themeId: "moody_noir" },
      { id: "noir_blood_garnet", name: "Blood Garnet", hex: "#4A0E17", sRGB: [0.290, 0.055, 0.090], finish: "satin", themeId: "moody_noir" },
      { id: "noir_midnight_velvet", name: "Midnight Velvet Blue", hex: "#0F1B38", sRGB: [0.059, 0.106, 0.220], finish: "satin", themeId: "moody_noir" },
      { id: "noir_phantom_charcoal", name: "Phantom Charcoal", hex: "#1F2421", sRGB: [0.122, 0.141, 0.129], finish: "matte", themeId: "moody_noir" },
      {
        id: "noir_poison_emerald",
        name: "Poison Emerald",
        hex: "#064420",
        sRGB: [0.024, 0.267, 0.125],
        finish: "chameleon",
        themeId: "moody_noir",
        ramp: [
          { name: "Grazing Violet", hex: "#361134", sRGB: [0.212, 0.067, 0.204] },
          { name: "Mid Emerald", hex: "#064420", sRGB: [0.024, 0.267, 0.125] },
          { name: "Center Lime Gold", hex: "#76FF03", sRGB: [0.463, 1.000, 0.012] }
        ]
      },
      {
        id: "noir_royal_amethyst",
        name: "Royal Amethyst",
        hex: "#361134",
        sRGB: [0.212, 0.067, 0.204],
        finish: "chameleon",
        themeId: "moody_noir",
        ramp: [
          { name: "Grazing Ruby", hex: "#8A0035", sRGB: [0.541, 0.000, 0.208] },
          { name: "Mid Amethyst", hex: "#361134", sRGB: [0.212, 0.067, 0.204] },
          { name: "Center Cyan Spark", hex: "#00F0FF", sRGB: [0.000, 0.941, 1.000] }
        ]
      },
      { id: "noir_burnished_rust", name: "Burnished Rust", hex: "#6E260E", sRGB: [0.431, 0.149, 0.055], finish: "metallic", themeId: "moody_noir", f0: [0.72, 0.38, 0.20] },
      {
        id: "noir_abyssal_teal",
        name: "Abyssal Teal",
        hex: "#062E38",
        sRGB: [0.024, 0.180, 0.220],
        finish: "chameleon",
        themeId: "moody_noir",
        ramp: [
          { name: "Grazing Indigo", hex: "#0F1B38", sRGB: [0.059, 0.106, 0.220] },
          { name: "Mid Abyssal Teal", hex: "#062E38", sRGB: [0.024, 0.180, 0.220] },
          { name: "Center Electric Aqua", hex: "#00D2B4", sRGB: [0.000, 0.824, 0.706] }
        ]
      },
      {
        id: "noir_dragonscale_gold",
        name: "Dragonscale Gold",
        hex: "#5E480E",
        sRGB: [0.369, 0.282, 0.055],
        finish: "chameleon",
        themeId: "moody_noir",
        ramp: [
          { name: "Grazing Crimson", hex: "#6E260E", sRGB: [0.431, 0.149, 0.055] },
          { name: "Mid Dragon Gold", hex: "#5E480E", sRGB: [0.369, 0.282, 0.055] },
          { name: "Center Solar Brass", hex: "#FFD700", sRGB: [1.000, 0.843, 0.000] }
        ]
      },
      { id: "noir_cryptic_smoke", name: "Cryptic Smoke", hex: "#2D3142", sRGB: [0.176, 0.192, 0.259], finish: "satin", themeId: "moody_noir" }
    ]
  }
];

// Flat lookup index
const swatchMap = new Map<string, ColorSwatch>();
for (const theme of PALETTE_CATALOG) {
  for (const sw of theme.swatches) {
    swatchMap.set(sw.id, sw);
  }
}

export function getAllThemes(): ThemePalette[] {
  return PALETTE_CATALOG;
}

export function getAllSwatches(): ColorSwatch[] {
  return Array.from(swatchMap.values());
}

export function getSwatchById(id: string): ColorSwatch | undefined {
  return swatchMap.get(id);
}

export function getSwatchesByTheme(themeId: string): ColorSwatch[] {
  const theme = PALETTE_CATALOG.find(t => t.id === themeId);
  return theme ? theme.swatches : [];
}

export function getSwatchesByFinish(finish: FinishType): ColorSwatch[] {
  return getAllSwatches().filter(s => s.finish === finish);
}
