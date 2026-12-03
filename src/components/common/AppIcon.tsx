import React from 'react';

/** Owner-selected theme-aware artwork on a 24-unit grid.
 * Filled and outlined assets keep their own paint rules. Only trusted local SVGs are inlined. */
const files = import.meta.glob('../../assets/icons/*.svg', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
const ICONS: Record<string, string> = {};
for (const [path, svg] of Object.entries(files)) {
  const name = path.split('/').pop()!.replace('.svg', '');
  const filled = svg.includes('<g fill="currentColor" stroke="none"');
  ICONS[name] = svg.replace(/ data-app-icon="[^"]*"/g, '').replace('<svg ', `<svg data-app-icon="${name}"${filled ? ' data-filled-icon=""' : ''} `);
}

// One {__html} object per icon: React 19 rewrites innerHTML whenever that object is new, which swapped the
// svg on every redraw and lost a tap that started on it (a pop-up closing on pointerdown redraws the toolbar).
const HTML: Record<string, { __html: string }> = Object.fromEntries(Object.entries(ICONS).map(([name, svg]) => [name, { __html: svg }]));
const NO_HTML = { __html: '' };

export type AppIconName =
  | 'add' | 'air' | 'assist' | 'bend-path' | 'brush-shape' | 'chevron-down' | 'chevron-left' | 'chevron-right'
  | 'chevron-up' | 'clipboard' | 'close' | 'delete' | 'deselect' | 'duplicate' | 'erase' | 'eyedropper' | 'guide'
  | 'home' | 'injector' | 'invert-selection' | 'loft' | 'menu' | 'mirror-copy' | 'mirror' | 'opacity' | 'pen'
  | 'pressure' | 'primitives' | 'redo' | 'reset-position' | 'reset-view' | 'select' | 'sheet' | 'size'
  | 'stabilizer' | 'stage' | 'surface' | 'undo';

export const AppIcon: React.FC<{ name: AppIconName; className?: string; size?: number }> = ({ name, className, size }) => (
  <span
    className={`zd-appicon${className ? ` ${className}` : ''}`}
    aria-hidden="true"
    style={size ? { width: size, height: size } : undefined}
    dangerouslySetInnerHTML={HTML[name] ?? NO_HTML}
  />
);
