/**
 * The main-page toolbar layout made in layout-studio ("Send to app" writes layout-studio/app-layout.json).
 * Format: layout-studio/HANDOFF.md, "Link to the main app". The app only reads the file.
 * No file, a broken file, or ?applayout=0 in the address = null, and the app keeps its own toolbar.
 */

import { barFactor } from '../../shell/appSize';

export type LayoutKey = 'project' | 'undo' | 'redo' | 'tools' | 'draw' | 'erase' | 'select' | 'colour' | 'size'
  | 'brush' | 'brushsize' | 'air' | 'onsheet' | 'onmodel' | 'save' | 'scene' | 'view' | 'add' | 'mirror'
  | 'pressure' | 'opacity' | 'steady' | 'focus' | 'duplicate' | 'clear' | 'sheet' | 'panel' | 'custom'
  | 'replay' | 'look' | 'camera' | 'light';

export interface LayoutBrick {
  id: string;
  key: string;
  label: string;
  kind: string;
  x: number;
  y: number;
  w: number;
  h: number;
  radius?: number;
  visible?: boolean;
  /** The editor's icon name for this brick (editorIcons.tsx). */
  icon?: string;
}

export interface MenuOverride {
  width?: number;
  side?: 'auto' | 'above' | 'below' | 'left' | 'right';
  dx?: number;
  dy?: number;
  order?: string[];
  rows?: string[][];
}

export interface LayoutScreen {
  width: number;
  height: number;
  bricks: LayoutBrick[];
  bars: string[][];
  menus?: Record<string, MenuOverride>;
}

export interface AppLayout {
  screens: Record<string, LayoutScreen>;
  /** The editor preview's colours (accent = picked button), when the file has them. */
  colours: { theme: 'dark' | 'light'; accent?: string; background?: string; surface?: string };
  /** Crown & Crescent size from the studio's Settings > Gizmo size, 0.5 to 1.5 (1 when the file has none). */
  gizmoScale: number;
  /** Menu look from the studio's Settings > Menus (px), when the file has it. */
  menuStyle?: MenuStyle;
}

export interface MenuStyle { radius: number; rowRadius: number; rowH: number; font: number; width: number; wideWidth: number; sideSpace: number; colourHeight: number; gap: number; edge: boolean }

// The studio's limits (layout-studio/sandbox-data.js MENU_STYLE); a value outside them is clamped.
const MENU_LIMITS: Record<Exclude<keyof MenuStyle, 'edge'>, [number, number]> = {
  radius: [0, 28], rowRadius: [0, 22], rowH: [32, 60], font: [12, 20], width: [240, 480], wideWidth: [320, 640], sideSpace: [0, 32], colourHeight: [300, 720], gap: [4, 32],
};

const readMenuStyle = (raw: unknown): MenuStyle | undefined => {
  const m = raw as Record<string, unknown> | undefined;
  if (!m || typeof m !== 'object') return undefined;
  const out = { edge: m.edge !== false } as MenuStyle;
  for (const [key, [lo, hi]] of Object.entries(MENU_LIMITS) as [keyof typeof MENU_LIMITS, [number, number]][]) {
    const value=m[key]??(key==='wideWidth'?440:key==='sideSpace'?12:key==='colourHeight'?560:undefined);
    if (!num(value)) return undefined;
    out[key] = Math.max(lo, Math.min(hi, value as number));
  }
  return out;
};

/** One placed bar (or a lone brick) in screen pixels. */
export interface PlacedBar {
  left: number;
  top: number;
  width: number;
  height: number;
  radius: number;
  bricks: { brick: LayoutBrick; left: number; top: number; width: number; height: number }[];
}

// Bundled at build time; an empty object when the file is not there.
const files = import.meta.glob('../../../layout-studio/app-layout.json', { eager: true, import: 'default' }) as Record<string, unknown>;

const num = (v: unknown) => typeof v === 'number' && Number.isFinite(v);

const readScreen = (raw: unknown): LayoutScreen | null => {
  const s = raw as LayoutScreen;
  if (!s || !num(s.width) || !num(s.height) || s.width <= 0 || s.height <= 0 || !Array.isArray(s.bricks)) return null;
  // Owner 2026-11-01 (group 7): no Save button on the screen any more; Save is in the Project menu. An older layout file may still hold one.
  const bricks = s.bricks.filter(b => b && b.key !== 'save' && typeof b.key === 'string' && typeof b.id === 'string'
    && num(b.x) && num(b.y) && num(b.w) && num(b.h) && b.w > 0 && b.h > 0);
  const bars = Array.isArray(s.bars) ? s.bars.filter(bar => Array.isArray(bar)) : [];
  let menus: Record<string, MenuOverride> | undefined;
  const rawMenus = (s as unknown as { menus?: unknown }).menus;
  if (rawMenus && typeof rawMenus === 'object' && !Array.isArray(rawMenus)) {
    const parsed: Record<string, MenuOverride> = {};
    for (const [key, rawOv] of Object.entries(rawMenus)) {
      if (typeof key !== 'string' || !key || key.length > 80) continue;
      if (!rawOv || typeof rawOv !== 'object' || Array.isArray(rawOv)) continue;
      const ov = rawOv as Record<string, unknown>;
      const override: MenuOverride = {
        side: (ov.side === 'above' || ov.side === 'below' || ov.side === 'left' || ov.side === 'right' || ov.side === 'auto')
          ? ov.side
          : 'auto',
        dx: num(ov.dx) ? Math.max(-s.width, Math.min(s.width, ov.dx as number)) : 0,
        dy: num(ov.dy) ? Math.max(-s.height, Math.min(s.height, ov.dy as number)) : 0,
      };
      if (num(ov.width)) {
        override.width = Math.max(160, Math.min(s.width - 16, ov.width as number));
      }
      if (Array.isArray(ov.order)) {
        override.order = ov.order.filter((item): item is string => typeof item === 'string' && item.length > 0 && item.length <= 80);
      }
      if (Array.isArray(ov.rows)) {
        override.rows = ov.rows
          .filter((row): row is unknown[] => Array.isArray(row))
          .map(row => row.filter((item): item is string => typeof item === 'string' && item.length > 0 && item.length <= 80));
      }
      parsed[key] = override;
    }
    if (Object.keys(parsed).length > 0) {
      menus = parsed;
    }
  }
  return { width: s.width, height: s.height, bricks, bars, ...(menus ? { menus } : {}) };
};

const readLayout = (raw: unknown): AppLayout | null => {
  const file = raw as { format?: string; version?: number; screens?: Record<string, unknown>; colours?: Record<string, unknown>; gizmo?: { scale?: unknown }; menuStyle?: unknown };
  if (!file || file.format !== 'zdraw-app-layout' || file.version !== 1 || !file.screens) return null;
  const screens: Record<string, LayoutScreen> = {};
  for (const [name, value] of Object.entries(file.screens)) {
    const screen = readScreen(value);
    if (screen && screen.bricks.some(b => b.visible !== false)) screens[name] = screen;
  }
  const colour = (v: unknown) => (typeof v === 'string' && /^#[0-9a-f]{3,8}$/i.test(v) ? v : undefined);
  const colours = {
    theme: file.colours?.theme === 'light' ? 'light' as const : 'dark' as const,
    accent: colour(file.colours?.accent), background: colour(file.colours?.background), surface: colour(file.colours?.surface),
  };
  const scale = file.gizmo?.scale;
  const gizmoScale = num(scale) ? Math.max(0.5, Math.min(1.5, scale as number)) : 1;
  return Object.keys(screens).length ? { screens, colours, gizmoScale, menuStyle: readMenuStyle(file.menuStyle) } : null;
};

const switchedOff = () => {
  try { return new URLSearchParams(window.location.search).get('applayout') === '0'; } catch { return false; }
};

export const APP_LAYOUT: AppLayout | null = switchedOff() ? null : readLayout(Object.values(files)[0]);

/**
 * The editor's colours as CSS names on the page (owner 2026-10-30: change the look in the editor, not in code).
 * The toolbar (layoutToolbar.css) and every menu (src/shell/menu-editor-colours.css) read only these names,
 * so "Send to app" with a new accent or theme restyles everything. Text, hint and edge colours follow the
 * editor's own light / dark values (layout-studio/sandbox-app.js renderCanvas).
 */
export const editorColourVars = (colours: AppLayout['colours'], appTheme?: 'light' | 'dark'): Record<string, string> => {
  // Owner 2026-11-18 'make a dark theme version' (sent the dark Colour menu picture): when the app's own theme
  // is Dark (Settings > Look), bars and menus use that dark look instead of the file's light colours.
  // Owner 2026-11-18 'try closer to this': colours measured from that picture. Panels and bars #1f1f1f,
  // rows #2c2c2c, chosen = dark teal fill with cyan words and a cyan edge (--zd-ed-ring, menu-editor-colours.css).
  if (appTheme === 'dark') return {
    '--zd-ed-bg': '#3b3c3e',
    '--zd-ed-surface': '#4a4b4d',
    '--zd-ed-accent': '#5a5b5e',
    '--zd-ed-fg': '#ececec',
    '--zd-ed-muted': '#c4c8c7',
    '--zd-ed-line': '#ffffff17',
    '--zd-ed-on-accent': '#ffffff',
    '--zd-ed-ring': '#e8e8e8',
  };
  const dark = colours.theme === 'dark';
  return {
    '--zd-ed-bg': colours.background || (dark ? '#343536' : '#eeeee8'),
    '--zd-ed-surface': colours.surface || (dark ? '#444648' : '#fafaf5'),
    '--zd-ed-accent': colours.accent || (dark ? '#edb986' : '#c8dbb5'),
    '--zd-ed-fg': dark ? '#f4f3ee' : '#303332',
    '--zd-ed-muted': dark ? '#b1b4b3' : '#797d75',
    '--zd-ed-line': dark ? '#ffffff18' : '#242a2319',
    // Text on the accent: the editor's accents are light, so dark text reads on both themes.
    '--zd-ed-on-accent': '#252723',
  };
};

/**
 * The studio's menu look as the app's own menu names (MAIN-APP-PLAN.md step 3c), set beside the colours.
 * Row, tab and tile corners and their edges are --zd-ed-row-r / --zd-ed-row-edge in menu-editor-colours.css.
 */
export const menuStyleVars = (style: MenuStyle | undefined): Record<string, string> => style ? {
  '--zd-m-radius': `${style.radius}px`,
  '--zd-ed-row-r': `${style.rowRadius}px`,
  '--zd-m-row-h': `${style.rowH}px`,
  '--zd-ui-font-size': `${style.font}px`,
  '--zd-menu-m': `${style.width}px`,
  '--zd-menu-wide': `${style.wideWidth}px`,
  '--zd-menu-side-space': `${style.sideSpace}px`,
  '--zd-menu-colour-height': `${style.colourHeight}px`,
  '--zd-menu-gap': `${style.gap}px`,
  ...(style.edge ? {} : { '--zd-m-border': '0px', '--zd-ed-row-edge': '0px' }),
} : {};

/** The screen whose shape (width / height) is closest to the window. */
export const pickScreen = (layout: AppLayout, width: number, height: number): LayoutScreen => {
  const want = Math.log(width / Math.max(1, height));
  return Object.values(layout.screens).reduce((best, s) =>
    Math.abs(Math.log(s.width / s.height) - want) < Math.abs(Math.log(best.width / best.height) - want) ? s : best);
};

/**
 * True when the layout file puts a button with this key on the screen in use, so a menu can leave out its copy
 * (owner 2026-10-31: remove duplicate controls; app-map/DUPLICATES.md). False with no file or ?applayout=0.
 */
export const isPlaced = (key: LayoutKey): boolean => {
  if (!APP_LAYOUT || typeof window === 'undefined') return false;
  return pickScreen(APP_LAYOUT, window.innerWidth, window.innerHeight).bricks.some((b) => b.key === key && b.visible !== false);
};

/**
 * Menu override (width, side, dx, dy, order, rows) for this menu on the screen in use, when defined.
 */
export const getMenuOverride = (menuId: string): MenuOverride | undefined => {
  if (!APP_LAYOUT || typeof window === 'undefined') return undefined;
  const screen = pickScreen(APP_LAYOUT, window.innerWidth, window.innerHeight);
  return screen?.menus?.[menuId];
};

/**
 * Places each bar for the window size. A bar keeps its gap to the nearest side (left, right or centre;
 * top, bottom or middle), so edge bars stay on the edge; sizes scale with the window, within limits,
 * and every bar is kept inside the window.
 */
const EDGE_TRIM = 6;
export const placeBars = (screen: LayoutScreen, width: number, height: number): PlacedBar[] => {
  // Owner 2026-11-15: App size zooms the whole page on a PC or tablet, so the window looks smaller in page pixels. Measure it in real pixels here,
  // otherwise the bars shrink back by exactly the zoom and only the menus change size.
  const pageZoom = typeof document !== 'undefined' ? parseFloat(document.documentElement.style.zoom) || 1 : 1;
  const sx = (width * pageZoom) / screen.width;
  const sy = (height * pageZoom) / screen.height;
  // Owner 2026-11-30: Bar size is separate from Menu size, so the menu size is taken back out of the bars and theirs put in.
  const scale = Math.max(0.8, Math.min(1.25, Math.min(sx, sy))) * barFactor();
  const shown = screen.bricks.filter(b => b.visible !== false);
  const byId = new Map(shown.map(b => [b.id, b]));
  const used = new Set<string>();
  const groups: LayoutBrick[][] = [];
  for (const bar of screen.bars) {
    const members = bar.map(id => byId.get(id)).filter((b): b is LayoutBrick => Boolean(b) && !used.has(b!.id));
    if (!members.length) continue;
    members.forEach(b => used.add(b.id));
    groups.push(members);
  }
  shown.forEach(b => { if (!used.has(b.id)) groups.push([b]); });

  const place = (start: number, size: number, design: number, screenSize: number, newSize: number) => {
    const before = start;
    const after = design - (start + size);
    const centre = start + size / 2 - design / 2;
    // Nearest side wins; the gap scales too, the centre offset follows the window.
    if (Math.abs(centre) < Math.min(before, after)) return screenSize / 2 + centre * (screenSize / design) - newSize / 2;
    // Owner 2026-11-18: a little less room between a bar and the screen edge (EDGE_TRIM px, never below 4 px).
    const gap = (g: number) => Math.max(Math.min(g, 4), g - EDGE_TRIM);
    return before <= after ? gap(before * scale) : screenSize - gap(after * scale) - newSize;
  };

  const boxOf = (bricks: LayoutBrick[]) => ({
    x0: Math.min(...bricks.map(b => b.x)), y0: Math.min(...bricks.map(b => b.y)),
    x1: Math.max(...bricks.map(b => b.x + b.w)), y1: Math.max(...bricks.map(b => b.y + b.h)),
  });
  const boxes = groups.map(boxOf);

  // Bars that sit together in the editor (in one column or row, a short gap apart) move as one block, so a
  // column made of three bars keeps its spacing on a taller or wider window (owner 2026-10-31: "why spacing like that").
  const NEAR = 64;
  const block = groups.map((_, i) => i);
  const root = (i: number): number => (block[i] === i ? i : (block[i] = root(block[i])));
  boxes.forEach((a, i) => boxes.forEach((b, j) => {
    if (j <= i) return;
    const column = a.x0 < b.x1 && b.x0 < a.x1 && Math.max(a.y0, b.y0) - Math.min(a.y1, b.y1) <= NEAR;
    const row = a.y0 < b.y1 && b.y0 < a.y1 && Math.max(a.x0, b.x0) - Math.min(a.x1, b.x1) <= NEAR;
    if (column || row) block[root(j)] = root(i);
  }));
  const blockPlace = new Map<number, { x0: number; y0: number; left: number; top: number }>();
  boxes.forEach((_, i) => {
    const r = root(i);
    if (blockPlace.has(r)) return;
    const members = boxes.filter((__, j) => root(j) === r);
    const x0 = Math.min(...members.map(m => m.x0)), y0 = Math.min(...members.map(m => m.y0));
    const x1 = Math.max(...members.map(m => m.x1)), y1 = Math.max(...members.map(m => m.y1));
    const w = (x1 - x0) * scale, h = (y1 - y0) * scale;
    blockPlace.set(r, {
      x0, y0,
      left: Math.max(0, Math.min(width - w, place(x0, x1 - x0, screen.width, width, w))),
      top: Math.max(0, Math.min(height - h, place(y0, y1 - y0, screen.height, height, h))),
    });
  });

  // Owner 2026-11-17 (sharpness): whole screen pixels only. Half-pixel positions and sizes (74.75 px buttons, a bar at 253.13) make
  // edges, icons and words look soft. Measured in real pixels, so App size zoom does not bring the blur back.
  const px = (v: number) => Math.round(v * pageZoom) / pageZoom;
  return groups.map((bricks, i) => {
    const { x0, y0, x1, y1 } = boxes[i];
    const at = blockPlace.get(root(i))!;
    return {
      left: px(at.left + (x0 - at.x0) * scale), top: px(at.top + (y0 - at.y0) * scale),
      // Owner 2026-11-21 ('trim that off to match top'): no extra room under the last button any more. It was 8 px for the
      // word under the last button (2026-11-18); since 2026-11-21 the words sit inside their buttons, so bottom = top.
      width: px((x1 - x0) * scale), height: px((y1 - y0) * scale),
      radius: Math.max(...bricks.map(b => b.radius ?? 10)) * scale,
      bricks: bricks.map(b => ({ brick: b, left: px((b.x - x0) * scale), top: px((b.y - y0) * scale), width: px(b.w * scale), height: px(b.h * scale) })),
    };
  });
};
