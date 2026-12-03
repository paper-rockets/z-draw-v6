import React, { useCallback, useRef, useState } from 'react';

const HOLD_MS = 350;
const HOLD_SLOP = 8; // px the finger may wander during the hold before it counts as a swipe
const RANGE_PX = 200; // finger travel for the full 0-100% range

function hexToHsv(hex: string): { h: number; s: number; v: number } {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  const n = m ? parseInt(m[1], 16) : 0;
  const r = ((n >> 16) & 255) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
  let h = 0;
  if (d > 0) {
    if (max === r) h = ((g - b) / d) % 6;
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h *= 60;
    if (h < 0) h += 360;
  }
  return { h, s: max === 0 ? 0 : d / max, v: max };
}

function hsvToHex(h: number, s: number, v: number): string {
  const c = v * s, x = c * (1 - Math.abs(((h / 60) % 2) - 1)), m = v - c;
  const [r, g, b] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
  const to = (f: number) => Math.round(Math.max(0, Math.min(1, f + m)) * 255).toString(16).padStart(2, '0');
  return `#${to(r)}${to(g)}${to(b)}`;
}

const clamp01 = (n: number) => Math.max(0, Math.min(1, n));

/**
 * Hold a swatch about 350 ms without moving, then drag: up/down = brightness, left/right = saturation
 * (hue stays the swatch's). A plain tap or a normal swipe is left alone.
 */
export function useSwatchHoldDrag(onPick: (hex: string, commit: boolean) => void) {
  const [label, setLabel] = useState<string | null>(null);
  const st = useRef<{ timer: number | null; active: boolean; x0: number; y0: number; el: HTMLElement | null; id: number;
    hsv: { h: number; s: number; v: number }; last: string; ignoreClick: boolean; blockTouch: ((e: TouchEvent) => void) | null }>(
    { timer: null, active: false, x0: 0, y0: 0, el: null, id: 0, hsv: { h: 0, s: 0, v: 0 }, last: '', ignoreClick: false, blockTouch: null });

  const clearTimer = () => { if (st.current.timer !== null) { window.clearTimeout(st.current.timer); st.current.timer = null; } };

  const finish = useCallback((commit: boolean) => {
    const s = st.current;
    clearTimer();
    if (s.blockTouch && s.el) s.el.removeEventListener('touchmove', s.blockTouch);
    s.blockTouch = null;
    if (s.el) s.el.style.touchAction = '';
    if (s.active) {
      s.ignoreClick = true;
      window.setTimeout(() => { st.current.ignoreClick = false; }, 400);
      if (commit && s.last) onPick(s.last, true);
      setLabel(null);
    }
    s.active = false;
    s.el = null;
  }, [onPick]);

  const bind = useCallback((value: string) => ({
    onPointerDown: (e: React.PointerEvent<HTMLElement>) => {
      const s = st.current;
      finish(false);
      s.x0 = e.clientX; s.y0 = e.clientY; s.el = e.currentTarget; s.id = e.pointerId;
      s.hsv = hexToHsv(value); s.last = '';
      const el = e.currentTarget;
      s.timer = window.setTimeout(() => {
        s.timer = null;
        s.active = true;
        el.style.touchAction = 'none';
        s.blockTouch = (te: TouchEvent) => { if (te.cancelable) te.preventDefault(); };
        el.addEventListener('touchmove', s.blockTouch, { passive: false });
        try { el.setPointerCapture(s.id); } catch { /* pointer already gone */ }
        setLabel(`Brightness ${Math.round(s.hsv.v * 100)}%  Saturation ${Math.round(s.hsv.s * 100)}%`);
      }, HOLD_MS);
    },
    onPointerMove: (e: React.PointerEvent<HTMLElement>) => {
      const s = st.current;
      if (e.pointerId !== s.id) return;
      if (!s.active) {
        if (s.timer !== null && Math.hypot(e.clientX - s.x0, e.clientY - s.y0) > HOLD_SLOP) clearTimer();
        return;
      }
      e.preventDefault();
      const v = clamp01(s.hsv.v - (e.clientY - s.y0) / RANGE_PX);
      const sat = clamp01(s.hsv.s + (e.clientX - s.x0) / RANGE_PX);
      const hex = hsvToHex(s.hsv.h, sat, v);
      s.last = hex;
      setLabel(`Brightness ${Math.round(v * 100)}%  Saturation ${Math.round(sat * 100)}%`);
      onPick(hex, false);
    },
    onPointerUp: (e: React.PointerEvent<HTMLElement>) => {
      if (st.current.active) e.stopPropagation(); // do not let the page-swipe see this drag
      finish(true);
    },
    onPointerCancel: () => finish(true),
    onContextMenu: (e: React.SyntheticEvent) => { if (st.current.active || st.current.timer !== null) e.preventDefault(); },
  }), [finish, onPick]);

  const ignoreClick = useCallback(() => st.current.ignoreClick, []);
  return { bind, label, ignoreClick };
}
