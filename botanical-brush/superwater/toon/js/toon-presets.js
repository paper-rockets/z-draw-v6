// Toon scene presets as plain data. The first block of fields is the same as Pro's presets (sky,
// light, waves); t* are the toon water colours (sRGB hex): shallow ring, turquoise ring, deep sea,
// far sea toward the horizon, wave crest tint. sand / grass colour the island. height = wave height
// multiplier (1 if left out). swell = significant height (m) of long rolling waves.
// The swell uses the shared FFT engine, separate from the short wind waves.
export const TOON_PRESETS = {
  sunny: {
    label: 'Sunny Isle', hour: 13, wind: 9, peak: 36, swell: 0, clouds: 0.3, rain: 0, fog: 4500, gloom: 0,
    deep: '#0a4f7a', scatter: '#1d8a8f', shallow: '#3fc2b4', skyTint: '#ffffff', foam: 0.9, exposure: 1.0,
    tShallow: '#72ecd8', tMid: '#2cc8d4', tDeep: '#127fc4', tFar: '#4b9be0', tCrest: '#4fdbe6',
    sand: '#f6e2a8', grass: '#6cb44c',
  },
  lagoon: {
    label: 'Lagoon', hour: 11, wind: 5, peak: 24, swell: 0, clouds: 0.15, rain: 0, fog: 5000, gloom: 0,
    deep: '#0a5a7a', scatter: '#1d9a9a', shallow: '#4fd8c4', skyTint: '#f4fbff', foam: 0.6, exposure: 1.0,
    tShallow: '#a6fbe6', tMid: '#36dccc', tDeep: '#1593c4', tFar: '#5aaee2', tCrest: '#73f0e4',
    sand: '#fbe8b6', grass: '#74bc52',
  },
  breezy: {
    label: 'Breezy', hour: 9.5, wind: 15, peak: 52, swell: 0, clouds: 0.45, rain: 0, fog: 3800, gloom: 0,
    deep: '#08446a', scatter: '#1d8a8f', shallow: '#3fc2b4', skyTint: '#ffffff', foam: 1.15, exposure: 1.0,
    tShallow: '#7eeedd', tMid: '#25b6cc', tDeep: '#0e6eb4', tFar: '#4590d6', tCrest: '#46cfe0',
    sand: '#f2dca0', grass: '#66ad48',
  },
  sunset: {
    label: 'Sunset', hour: 17.9, wind: 8, peak: 34, swell: 0, clouds: 0.4, rain: 0, fog: 3200, gloom: 0,
    deep: '#1a2a52', scatter: '#2a5d6e', shallow: '#4b8a86', skyTint: '#ffffff', foam: 0.8, exposure: 1.05,
    tShallow: '#86e2d4', tMid: '#3aa6c6', tDeep: '#2a5ea8', tFar: '#8a78c0', tCrest: '#ffa27a',
    sand: '#f4d2a0', grass: '#7cb456',
  },
  night: {
    label: 'Starry Night', hour: 23.2, wind: 7, peak: 32, swell: 0, clouds: 0.2, rain: 0, fog: 2600, gloom: 0,
    deep: '#0a1a3a', scatter: '#123a52', shallow: '#1f5a66', skyTint: '#ffffff', foam: 0.7, exposure: 1.9,
    tShallow: '#5fc8d0', tMid: '#2a86b6', tDeep: '#1a3f8a', tFar: '#2a3f80', tCrest: '#4aa0d8',
    sand: '#d8cfb0', grass: '#4f8a60',
  },
  storm: {
    label: 'Storm', hour: 14, wind: 22, peak: 60, swell: 4.0, height: 2.0, clouds: 0.95, rain: 1, fog: 1100, gloom: 1,
    deep: '#0f2a36', scatter: '#24474f', shallow: '#3f6662', skyTint: '#c2c8cc', foam: 1.25, exposure: 1.15,
    tShallow: '#8ad8c8', tMid: '#2f9cac', tDeep: '#1c5f8e', tFar: '#58809e', tCrest: '#7ccad0',
    sand: '#d8cca4', grass: '#5f9a58',
  },
};
export const DEFAULT_TOON_PRESET = 'sunny';
