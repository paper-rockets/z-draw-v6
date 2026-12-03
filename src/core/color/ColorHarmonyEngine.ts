/**
 * @fileoverview ColorHarmonyEngine.ts
 * High-performance client-side color science, harmony generation, and linear color mixing engine.
 * Supports WCAG relative luminance contrast validation, 16-bit linear sRGB ramps, OKLab perceptual blending,
 * and procedural harmonic schemes (Complementary, Triadic, Analogous, Split-Complementary, Square, Tetradic).
 */

export type Vec3 = [number, number, number];

export interface ColorRampSample {
  t: number;
  sRGB: Vec3;
  linearRGB: Vec3;
  hex: string;
  u16: [number, number, number]; // 16-bit unsigned integer channels [0..65535]
}

export interface ContrastResult {
  ratio: number;
  luminanceA: number;
  luminanceB: number;
  passesAA: boolean; // >= 4.5:1
  passesAALarge: boolean; // >= 3.0:1
  passesAAA: boolean; // >= 7.0:1
  rating: 'Poor' | 'Moderate' | 'Good' | 'Optimal';
}

export interface HarmonySwatch {
  hex: string;
  sRGB: Vec3;
}

export interface HarmonySet {
  base: HarmonySwatch;
  complementary: HarmonySwatch;
  triadic: [HarmonySwatch, HarmonySwatch];
  analogous: [HarmonySwatch, HarmonySwatch];
  splitComplementary: [HarmonySwatch, HarmonySwatch];
  square: [HarmonySwatch, HarmonySwatch, HarmonySwatch];
  tetradic: [HarmonySwatch, HarmonySwatch, HarmonySwatch];
}

// ============================================================================
// 1. COLOR SPACE MATH & CONVERSIONS
// ============================================================================

export function clamp(v: number, min: number, max: number): number {
  return Math.min(Math.max(v, min), max);
}

/**
 * Parses Hex (#RGB, #RRGGBB, #RRGGBBAA) to sRGB [0..1].
 */
export function hexToSRGB(hex: string): Vec3 {
  let cleaned = hex.trim().replace(/^#/, '');
  if (cleaned.length === 3) {
    cleaned = cleaned.split('').map(c => c + c).join('');
  }
  const intVal = parseInt(cleaned.substring(0, 6), 16);
  if (isNaN(intVal)) return [0, 0, 0];
  const r = ((intVal >> 16) & 255) / 255;
  const g = ((intVal >> 8) & 255) / 255;
  const b = (intVal & 255) / 255;
  return [r, g, b];
}

/**
 * Formats sRGB [0..1] to standard #RRGGBB hex string.
 */
export function sRGBToHex(rgb: Vec3): string {
  const r = Math.round(clamp(rgb[0], 0, 1) * 255);
  const g = Math.round(clamp(rgb[1], 0, 1) * 255);
  const b = Math.round(clamp(rgb[2], 0, 1) * 255);
  return `#${((1 << 24) + (r << 16) + (g << 8) + b).toString(16).slice(1).toUpperCase()}`;
}

/**
 * Converts sRGB non-linear channel to Linear sRGB channel.
 */
export function sRGBChannelToLinear(c: number): number {
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

/**
 * Converts Linear sRGB channel to sRGB non-linear channel.
 */
export function linearChannelToSRGB(c: number): number {
  return c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1.0 / 2.4) - 0.055;
}

/**
 * Converts sRGB vector to Linear sRGB vector.
 */
export function sRGBToLinear(rgb: Vec3): Vec3 {
  return [
    sRGBChannelToLinear(rgb[0]),
    sRGBChannelToLinear(rgb[1]),
    sRGBChannelToLinear(rgb[2])
  ];
}

/**
 * Converts Linear sRGB vector to sRGB vector.
 */
export function linearToSRGB(linear: Vec3): Vec3 {
  return [
    clamp(linearChannelToSRGB(linear[0]), 0, 1),
    clamp(linearChannelToSRGB(linear[1]), 0, 1),
    clamp(linearChannelToSRGB(linear[2]), 0, 1)
  ];
}

/**
 * Converts RGB in [0..1] to HSV (H in [0..360), S in [0..1], V in [0..1]).
 */
export function rgbToHsv(rgb: Vec3): Vec3 {
  const r = rgb[0], g = rgb[1], b = rgb[2];
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  let h = 0;
  const s = max === 0 ? 0 : d / max;
  const v = max;

  if (d > 1e-6) {
    if (max === r) {
      h = (g - b) / d + (g < b ? 6 : 0);
    } else if (max === g) {
      h = (b - r) / d + 2;
    } else {
      h = (r - g) / d + 4;
    }
    h *= 60;
  }
  return [h, s, v];
}

/**
 * Converts HSV (H in [0..360), S in [0..1], V in [0..1]) to sRGB in [0..1].
 */
export function hsvToRgb(hsv: Vec3): Vec3 {
  let [h, s, v] = hsv;
  h = ((h % 360) + 360) % 360;
  s = clamp(s, 0, 1);
  v = clamp(v, 0, 1);

  if (s <= 0) return [v, v, v];

  const c = v * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = v - c;

  let r1 = 0, g1 = 0, b1 = 0;
  if (h < 60) { r1 = c; g1 = x; b1 = 0; }
  else if (h < 120) { r1 = x; g1 = c; b1 = 0; }
  else if (h < 180) { r1 = 0; g1 = c; b1 = x; }
  else if (h < 240) { r1 = 0; g1 = x; b1 = c; }
  else if (h < 300) { r1 = x; g1 = 0; b1 = c; }
  else { r1 = c; g1 = 0; b1 = x; }

  return [r1 + m, g1 + m, b1 + m];
}

// ============================================================================
// 2. OKLAB & OKLCH PERCEPTUALLY UNIFORM COLOR SPACE
// ============================================================================

/**
 * Linear sRGB to OKLab (Björn Ottosson formulation).
 */
export function linearRGBToOklab(c: Vec3): Vec3 {
  const l = 0.4122214708 * c[0] + 0.5363325363 * c[1] + 0.0514459929 * c[2];
  const m = 0.2119034982 * c[0] + 0.6806995451 * c[1] + 0.1073969566 * c[2];
  const s = 0.0883024619 * c[0] + 0.2817188376 * c[1] + 0.6299787005 * c[2];

  const l_ = Math.cbrt(l);
  const m_ = Math.cbrt(m);
  const s_ = Math.cbrt(s);

  return [
    0.2104542553 * l_ + 0.7936177850 * m_ - 0.0040720468 * s_,
    1.9779984951 * l_ - 2.4285922050 * m_ + 0.4505937099 * s_,
    0.0259040371 * l_ + 0.7827717662 * m_ - 0.8086757660 * s_
  ];
}

/**
 * OKLab to Linear sRGB.
 */
export function oklabToLinearRGB(lab: Vec3): Vec3 {
  const l_ = lab[0] + 0.3963377774 * lab[1] + 0.2158037573 * lab[2];
  const m_ = lab[0] - 0.1055613458 * lab[1] - 0.0638541728 * lab[2];
  const s_ = lab[0] - 0.0894841775 * lab[1] - 1.2914855480 * lab[2];

  const l = l_ * l_ * l_;
  const m = m_ * m_ * m_;
  const s = s_ * s_ * s_;

  return [
    +4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s
  ];
}

// ============================================================================
// 3. WCAG CONTRAST RATIO & RELATIVE LUMINANCE
// ============================================================================

/**
 * Calculates WCAG 2.1 relative luminance from sRGB in [0..1].
 * Formula: L = 0.2126 * R_lin + 0.7152 * G_lin + 0.0722 * B_lin
 */
export function calculateRelativeLuminance(rgb: Vec3): number {
  const lin = sRGBToLinear(rgb);
  return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
}

/**
 * Computes the contrast ratio between two colors according to W3C WCAG guidelines.
 * Contrast = (L1 + 0.05) / (L2 + 0.05) where L1 >= L2.
 */
export function calculateContrastRatio(colorA: Vec3 | string, colorB: Vec3 | string): ContrastResult {
  const rgbA = typeof colorA === 'string' ? hexToSRGB(colorA) : colorA;
  const rgbB = typeof colorB === 'string' ? hexToSRGB(colorB) : colorB;

  const lumA = calculateRelativeLuminance(rgbA);
  const lumB = calculateRelativeLuminance(rgbB);

  const lighter = Math.max(lumA, lumB);
  const darker = Math.min(lumA, lumB);
  const ratio = (lighter + 0.05) / (darker + 0.05);

  const passesAA = ratio >= 4.5;
  const passesAALarge = ratio >= 3.0;
  const passesAAA = ratio >= 7.0;

  let rating: 'Poor' | 'Moderate' | 'Good' | 'Optimal' = 'Poor';
  if (ratio >= 7.0) rating = 'Optimal';
  else if (ratio >= 4.5) rating = 'Good';
  else if (ratio >= 3.0) rating = 'Moderate';

  return {
    ratio: Math.round(ratio * 100) / 100,
    luminanceA: lumA,
    luminanceB: lumB,
    passesAA,
    passesAALarge,
    passesAAA,
    rating
  };
}

// ============================================================================
// 4. TWO-COLOR GRADIENT CREATOR (16-BIT LINEAR SRGB RAMP)
// ============================================================================

export interface GradientOptions {
  steps?: number; // default: 16
  colorSpace?: 'linear-srgb' | 'oklab'; // default: 'oklab' (avoids muddy dark centers)
}

/**
 * Generates a smooth, wide-gamut 16-bit linear sRGB color ramp between Color A and Color B.
 * Blends in OKLab or Linear-sRGB space to eliminate the dark brownish "dead zone" of gamma mixing.
 */
export function generateGradientRamp(
  colorA: Vec3 | string,
  colorB: Vec3 | string,
  options: GradientOptions = {}
): ColorRampSample[] {
  const steps = options.steps || 16;
  const mode = options.colorSpace || 'oklab';

  const srgbA = typeof colorA === 'string' ? hexToSRGB(colorA) : colorA;
  const srgbB = typeof colorB === 'string' ? hexToSRGB(colorB) : colorB;

  const linA = sRGBToLinear(srgbA);
  const linB = sRGBToLinear(srgbB);

  const labA = linearRGBToOklab(linA);
  const labB = linearRGBToOklab(linB);

  const samples: ColorRampSample[] = [];

  for (let i = 0; i < steps; i++) {
    const t = steps > 1 ? i / (steps - 1) : 0;
    let sampleLin: Vec3;

    if (mode === 'oklab') {
      const lab: Vec3 = [
        labA[0] * (1 - t) + labB[0] * t,
        labA[1] * (1 - t) + labB[1] * t,
        labA[2] * (1 - t) + labB[2] * t
      ];
      sampleLin = oklabToLinearRGB(lab);
      sampleLin = [
        Math.max(0, sampleLin[0]),
        Math.max(0, sampleLin[1]),
        Math.max(0, sampleLin[2])
      ];
    } else {
      sampleLin = [
        linA[0] * (1 - t) + linB[0] * t,
        linA[1] * (1 - t) + linB[1] * t,
        linA[2] * (1 - t) + linB[2] * t
      ];
    }

    const sampleSRGB = linearToSRGB(sampleLin);
    const hex = sRGBToHex(sampleSRGB);

    // 16-bit unsigned per-channel representation [0..65535]
    const u16: [number, number, number] = [
      Math.round(clamp(sampleLin[0], 0, 1) * 65535),
      Math.round(clamp(sampleLin[1], 0, 1) * 65535),
      Math.round(clamp(sampleLin[2], 0, 1) * 65535)
    ];

    samples.push({
      t,
      sRGB: sampleSRGB,
      linearRGB: sampleLin,
      hex,
      u16
    });
  }

  return samples;
}

// ============================================================================
// 5. PROCEDURAL COLOR HARMONIES ENGINE
// ============================================================================

/**
 * Computes cohesive procedural color harmonies for any base color:
 * - Complementary (180 deg)
 * - Triadic (+120, +240 deg)
 * - Analogous (-30, +30 deg)
 * - Split-Complementary (+150, +210 deg)
 * - Square (+90, +180, +270 deg)
 * - Tetradic (+60, +180, +240 deg)
 */
export function generateColorHarmonies(baseColor: Vec3 | string): HarmonySet {
  const srgb = typeof baseColor === 'string' ? hexToSRGB(baseColor) : baseColor;
  const [h, s, v] = rgbToHsv(srgb);

  // Helper to make swatch
  const makeEntry = (hShift: number, sMod = 0, vMod = 0): HarmonySwatch => {
    const targetH = ((h + hShift) % 360 + 360) % 360;
    const targetS = clamp(s + sMod, 0.15, 1.0);
    const targetV = clamp(v + vMod, 0.20, 1.0);
    const rgb = hsvToRgb([targetH, targetS, targetV]);
    return {
      hex: sRGBToHex(rgb),
      sRGB: rgb
    };
  };

  // 1. Complementary (180 deg)
  const complementary = makeEntry(180);

  // 2. Triadic Dopamine (+120, +240 deg) - Boosted saturation for dopamine pop
  const triadic1 = makeEntry(120, 0.05, 0.05);
  const triadic2 = makeEntry(240, 0.05, 0.05);

  // 3. Analogous (-30, +30 deg)
  const analogous1 = makeEntry(-30);
  const analogous2 = makeEntry(30);

  // 4. Split-Complementary (+150, +210 deg)
  const split1 = makeEntry(150);
  const split2 = makeEntry(210);

  // 5. Square (+90, +180, +270 deg)
  const square1 = makeEntry(90);
  const square2 = makeEntry(180);
  const square3 = makeEntry(270);

  // 6. Tetradic / Rectangular (+60, +180, +240 deg)
  const tetra1 = makeEntry(60);
  const tetra2 = makeEntry(180);
  const tetra3 = makeEntry(240);

  return {
    base: {
      hex: sRGBToHex(srgb),
      sRGB: srgb
    },
    complementary,
    triadic: [triadic1, triadic2],
    analogous: [analogous1, analogous2],
    splitComplementary: [split1, split2],
    square: [square1, square2, square3],
    tetradic: [tetra1, tetra2, tetra3]
  };
}

export class ColorHarmonyEngine {
  public generateHarmonies(baseColor: Vec3 | string): HarmonySwatch[] {
    const set = generateColorHarmonies(baseColor);
    return [
      set.complementary,
      set.triadic[0],
      set.triadic[1],
      set.analogous[0],
      set.analogous[1],
      set.splitComplementary[0],
    ];
  }
}

