// Last used and Favourite colours, and the Precise picker's colour model, for the Colour menu. Both live in this browser only.
const LAST_USED_KEY = 'remix3d.colorStudioLastUsed';
const FAVOURITES_KEY = 'remix3d.colorStudioFavourites';
const MODE_KEY = 'remix3d.colorStudioMode';

export const LAST_USED_MAX = 7; // star button + 7 = one row of eight
export const FAVOURITES_MAX = 24; // one palette page

export type ColourMode = 'oklch' | 'hsb';

const isHex = (value: unknown): value is string => typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value);

function readHexList(key: string): string[] {
  try {
    const stored = JSON.parse(localStorage.getItem(key) || '[]');
    if (!Array.isArray(stored)) return [];
    const out: string[] = [];
    for (const item of stored) {
      // Older versions stored { type: 'color', hex } objects (and looks) in the same list.
      const hex = isHex(item) ? item : item && item.type === 'color' && isHex(item.hex) ? item.hex : null;
      if (hex && !out.includes(hex.toLowerCase())) out.push(hex.toLowerCase());
    }
    return out;
  } catch {
    return [];
  }
}

function writeHexList(key: string, list: string[]): void {
  try { localStorage.setItem(key, JSON.stringify(list)); } catch { /* private mode: keep in memory only */ }
}

export const readLastUsed = (): string[] => readHexList(LAST_USED_KEY).slice(0, LAST_USED_MAX);
export const readFavourites = (): string[] => readHexList(FAVOURITES_KEY).slice(0, FAVOURITES_MAX);

export function pushLastUsed(list: string[], hex: string): string[] {
  const value = hex.toLowerCase();
  const next = [value, ...list.filter((h) => h !== value)].slice(0, LAST_USED_MAX);
  writeHexList(LAST_USED_KEY, next);
  return next;
}

export function toggleFavourite(list: string[], hex: string): string[] {
  const value = hex.toLowerCase();
  const next = list.includes(value) ? list.filter((h) => h !== value) : [...list, value].slice(-FAVOURITES_MAX);
  writeHexList(FAVOURITES_KEY, next);
  return next;
}

// Favourite shaders, by look id (the Shaders tab star).
const SHADER_FAVOURITES_KEY = 'remix3d.colorStudioShaderFavourites';

export function readShaderFavourites(): string[] {
  try {
    const stored = JSON.parse(localStorage.getItem(SHADER_FAVOURITES_KEY) || '[]');
    return Array.isArray(stored) ? stored.filter((id) => typeof id === 'string') : [];
  } catch {
    return [];
  }
}

export function toggleShaderFavourite(list: string[], id: string): string[] {
  const next = list.includes(id) ? list.filter((x) => x !== id) : [...list, id];
  try { localStorage.setItem(SHADER_FAVOURITES_KEY, JSON.stringify(next)); } catch { /* keep in memory only */ }
  return next;
}

export function readMode(): ColourMode {
  try {
    // Owner 2026-11-13: HSB is the only colour model; an old saved OKLCH choice loads as HSB.
    localStorage.getItem(MODE_KEY);
    return 'hsb';
  } catch {
    return 'hsb';
  }
}

export function writeMode(mode: ColourMode): void {
  try { localStorage.setItem(MODE_KEY, mode); } catch { /* ignore */ }
}
