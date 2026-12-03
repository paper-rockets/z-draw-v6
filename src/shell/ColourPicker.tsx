import React, { useEffect, useRef, useState } from 'react';
import { hexToRgb, hsvToRgb, rgbToHex, rgbToHsv } from '../core/colorMath';
const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

/** Shared touch and keyboard picker. Colour Studio is its only frame. */
export function ColourPicker({ color, onPick }: { color: string; onPick: (hex: string, commit: boolean) => void }) {
  const [hsv, setHsv] = useState(() => { const rgb = hexToRgb(color); return rgbToHsv(rgb.r, rgb.g, rgb.b); });
  const dragging = useRef<null | 'sv' | 'hue'>(null);
  // The picker keeps its own hue, saturation and brightness as the truth. A hex colour only has whole-number channels, so turning it back into HSV
  // (what the old code did after every release) moves the knobs, most for dark or washed-out colours (owner bug 2026-11-14: "the selection shifts on its own").
  // So the colour that comes in is only followed when it is NOT the colour this picker just made, that is when something else changed it (swatches, eyedropper, undo).
  const hsvRef = useRef(hsv);
  hsvRef.current = hsv;
  useEffect(() => {
    if (dragging.current) return;
    const mine = hsvToRgb(hsvRef.current.h, hsvRef.current.s, hsvRef.current.v);
    if (rgbToHex(mine.r, mine.g, mine.b).toLowerCase() === String(color).toLowerCase()) return;
    const rgb = hexToRgb(color);
    const next = rgbToHsv(rgb.r, rgb.g, rgb.b);
    setHsv((prev) => (next.s === 0 || next.v === 0 ? { ...next, h: prev.h } : next));
  }, [color]);

  const apply = (next: { h: number; s: number; v: number }, commit: boolean) => {
    setHsv(next);
    const rgb = hsvToRgb(next.h, next.s, next.v);
    onPick(rgbToHex(rgb.r, rgb.g, rgb.b), commit);
  };

  const fromPointer = (event: React.PointerEvent<HTMLDivElement>, kind: 'sv' | 'hue', commit: boolean): boolean => {
    const r = event.currentTarget.getBoundingClientRect();
    if (kind === 'hue') {
      // Hue ring: angle clockwise from the top. Presses on the inner disc are ignored (the square lives there).
      const dx = event.clientX - (r.left + r.width / 2);
      const dy = event.clientY - (r.top + r.height / 2);
      if (!dragging.current && Math.hypot(dx, dy) < (r.width / 2) * 0.76) return false;
      const degrees = (Math.atan2(dx, -dy) * 180) / Math.PI;
      apply({ ...hsv, h: Math.min(359.9, (degrees + 360) % 360) }, commit);
      return true;
    }
    const x = clamp01((event.clientX - r.left) / r.width);
    const y = clamp01((event.clientY - r.top) / r.height);
    apply({ h: hsv.h, s: x, v: 1 - y }, commit);
    return true;
  };

  const dragProps = (kind: 'sv' | 'hue') => ({
    onPointerDown: (e: React.PointerEvent<HTMLDivElement>) => {
      if (!fromPointer(e, kind, false)) return;
      e.currentTarget.setPointerCapture(e.pointerId);
      dragging.current = kind;
    },
    onPointerMove: (e: React.PointerEvent<HTMLDivElement>) => {
      if (dragging.current === kind) fromPointer(e, kind, false);
    },
    onPointerUp: (e: React.PointerEvent<HTMLDivElement>) => {
      if (dragging.current !== kind) return;
      fromPointer(e, kind, true);
      dragging.current = null;
    },
    onPointerCancel: () => { dragging.current = null; },
  });

  const adjustFromKeyboard = (event: React.KeyboardEvent<HTMLDivElement>, kind: 'sv' | 'hue') => {
    if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    event.stopPropagation();
    const step = event.shiftKey ? 10 : 1;
    if (kind === 'hue') {
      const value = event.key === 'Home' ? 0 : event.key === 'End' ? 359 :
        hsv.h + (event.key === 'ArrowLeft' || event.key === 'ArrowDown' ? -step : step);
      apply({ ...hsv, h: Math.max(0, Math.min(359, value)) }, true);
    } else {
      const next = { ...hsv };
      if (event.key === 'ArrowLeft') next.s = clamp01(hsv.s - step / 100);
      if (event.key === 'ArrowRight') next.s = clamp01(hsv.s + step / 100);
      if (event.key === 'ArrowUp') next.v = clamp01(hsv.v + step / 100);
      if (event.key === 'ArrowDown') next.v = clamp01(hsv.v - step / 100);
      if (event.key === 'Home') next.v = 0;
      if (event.key === 'End') next.v = 1;
      apply(next, true);
    }
  };

  const hueColour = (() => {
    const rgb = hsvToRgb(hsv.h, 1, 1);
    return rgbToHex(rgb.r, rgb.g, rgb.b);
  })();

  return (<div className="zd-colour-wheel">
        <div
          className="zd-colour-ring"
          aria-label="Hue" role="slider" tabIndex={0} aria-valuemin={0} aria-valuemax={359} aria-valuenow={Math.round(hsv.h)}
          onKeyDown={(event) => adjustFromKeyboard(event, 'hue')}
          {...dragProps('hue')}
        >
          <span
            className="zd-colour-knob"
            style={{
              left: `${50 + 44 * Math.sin((hsv.h * Math.PI) / 180)}%`,
              top: `${50 - 44 * Math.cos((hsv.h * Math.PI) / 180)}%`,
              background: hueColour,
            }}
          />
        </div>
        <div
          className="zd-colour-sv"
          style={{ backgroundColor: hueColour }}
          aria-label="Shade and brightness" role="group" tabIndex={0} aria-description={`Colour ${color.toUpperCase()}. Left and right change saturation; up and down change brightness. Hold Shift for larger steps.`} onKeyDown={(event) => adjustFromKeyboard(event, 'sv')}
          {...dragProps('sv')}
        >
          <span className="zd-colour-knob" style={{ left: `${hsv.s * 100}%`, top: `${(1 - hsv.v) * 100}%`, background: color }} />
        </div>
      </div>);
}
