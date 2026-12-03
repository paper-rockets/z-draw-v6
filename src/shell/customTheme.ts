import { srgbToLinearRGB } from '../core/colorMath';

/**
 * Custom theme (owner 2026-10-26): besides Light / Grey / Mid / Dark, the person picks their own background colour
 * for the space behind the drawing. The boxes and menus use the Light or Dark look, whichever reads better on it.
 */
const KEY = 'zd_custom_bg';
export const CUSTOM_BG_EVENT = 'zd:custom-bg';

export const readCustomBg = (): string | null => {
  try {
    const v = localStorage.getItem(KEY);
    return v && /^#[0-9a-f]{6}$/i.test(v) ? v : null;
  } catch {
    return null;
  }
};

export const writeCustomBg = (hex: string | null): void => {
  try {
    if (hex) localStorage.setItem(KEY, hex); else localStorage.removeItem(KEY);
  } catch { /* private window: lasts this visit only */ }
  window.dispatchEvent(new CustomEvent(CUSTOM_BG_EVENT, { detail: hex }));
};

/** True when light text reads better on this colour (so the Dark look suits it). */
export const isDarkColour = (hex: string): boolean => {
  const n = parseInt(hex.slice(1), 16);
  const r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
  return 0.299 * r + 0.587 * g + 0.114 * b < 140;
};

/**
 * Owner 2026-11-01: the drawing background starts as the editor's background colour; once a theme
 * (Light / Grey / Mid / Dark) is picked in Settings > Look > Theme, the theme's own colour is used.
 */
const PICKED_KEY = 'zd_theme_picked';

export const readThemePicked = (): boolean => {
  try { return localStorage.getItem(PICKED_KEY) === '1'; } catch { return false; }
};

export const writeThemePicked = (): void => {
  try { localStorage.setItem(PICKED_KEY, '1'); } catch { /* private window: lasts this visit only */ }
};

export type MenuColourMode = 'layout' | 'dark';
export type MenuColours = { background?: string; surface?: string };
export const MENU_COLOURS_EVENT = 'zd:menu-colours';
const menuColourKey = (mode: MenuColourMode) => `zd_menu_colours_${mode}`;
const sessionMenuColours: Partial<Record<MenuColourMode, MenuColours>> = {};
const validHex = (value: unknown): value is string => typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value);

export function readMenuColours(mode: MenuColourMode): MenuColours {
  if (sessionMenuColours[mode]) return sessionMenuColours[mode];
  try {
    const stored = JSON.parse(localStorage.getItem(menuColourKey(mode)) ?? '{}');
    return {
      background: validHex(stored?.background) ? stored.background : undefined,
      surface: validHex(stored?.surface) ? stored.surface : undefined,
    };
  } catch {
    return {};
  }
}

export function writeMenuColours(mode: MenuColourMode, colours: MenuColours): void {
  sessionMenuColours[mode] = colours;
  try {
    if (colours.background || colours.surface) localStorage.setItem(menuColourKey(mode), JSON.stringify(colours));
    else localStorage.removeItem(menuColourKey(mode));
  } catch { /* keep changes for this visit */ }
  window.dispatchEvent(new Event(MENU_COLOURS_EVENT));
}

/** Menu look (owner 2026-11-21): a chosen menu background decides light or dark words; without one the app theme does. */
export function menuLookIsDark(colours: MenuColours, themeIsDark: boolean): boolean {
  return validHex(colours.background) ? isDarkColour(colours.background) : themeIsDark;
}

export function isReadableMenuColour(value: unknown, foreground: string): value is string {
  if (!validHex(value)) return false;
  const luminance = (hex: string) => {
    const rgb = Number.parseInt(hex.slice(1), 16);
    const { r, g, b } = srgbToLinearRGB((rgb >> 16) / 255, ((rgb >> 8) & 255) / 255, (rgb & 255) / 255);
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const bg = luminance(value);
  const fg = luminance(foreground);
  return (Math.max(bg, fg) + 0.05) / (Math.min(bg, fg) + 0.05) >= 4.5;
}
