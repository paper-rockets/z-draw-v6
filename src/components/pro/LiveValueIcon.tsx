import React from 'react';
import { iconRegistry } from '../menuKit/MenuIcon';

/** Owner 2026-11-19 ("remove the numbers for the opacity and brush size; make it auto adjust"): the bar's Brush size and
 *  Opacity icons from layout-studio/icons.json, drawn with the current value instead of a number under them.
 *  Brush size: the inner dot grows from small (size 1) to a dot with a clear gap to the ring (size 100).
 *  Opacity: the filled half fades out as the opacity goes down (never fully gone, so the icon stays readable). */
export const LiveValueIcon: React.FC<{ name: string; kind: 'brushsize' | 'opacity'; value: number; style?: React.CSSProperties }> = ({ name, kind, value, style }) => {
  let markup = iconRegistry.icons[name];
  if (!markup) throw new Error(`LiveValueIcon: unknown icon "${name}"`);
  const v = Math.max(0, Math.min(100, Number.isFinite(value) ? value : 100));
  if (kind === 'brushsize') {
    // Never bigger than 7 (ring is 10.5): a gap always shows, so it never looks like the Colour dot.
    const r = 1.8 + 5.2 * Math.sqrt(Math.max(0, v - 1) / 99);
    // The filled circle is the dot; its radius follows the size.
    markup = markup.replace(/(<circle\b[^>]*\br=")[\d.]+("[^>]*fill="currentColor")/, `$1${r.toFixed(2)}$2`);
  } else {
    const a = 0.15 + 0.85 * (v / 100);
    markup = markup.replace(/fill="currentColor"/, `fill="currentColor" fill-opacity="${a.toFixed(2)}"`);
  }
  return (
    <svg viewBox={iconRegistry.viewBox || '0 0 24 24'} data-menu-icon={name} data-live-value={Math.round(v)} fill="none" stroke="currentColor"
      strokeWidth={iconRegistry.strokeWidth ?? 1.65} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"
      className="zd-applayout-icon" style={style} dangerouslySetInnerHTML={{ __html: markup }} />
  );
};
