import React, { useEffect, useMemo, useRef, useState } from 'react';
import { hexToOklch, hexToRgb, hsvToRgb, oklchToHex, rgbToHex, rgbToHsv } from '../../core/colorMath';

type Pick = (hex: string, commit: boolean) => void;

const hsvHex = (h: number, s: number, v: number) => { const c = hsvToRgb(h, s, v); return rgbToHex(c.r, c.g, c.b); };
const lchHex = (L: number, C: number, hDeg: number) => oklchToHex({ L, C, h: (hDeg * Math.PI) / 180 });
const ramp = (steps: number, at: (t: number) => string) =>
  `linear-gradient(90deg, ${Array.from({ length: steps }, (_, i) => `${at(i / (steps - 1))} ${Math.round((i / (steps - 1)) * 100)}%`).join(', ')})`;

/** One slider whose track shows the colours it moves through. */
function Track({ label, value, min, max, step, display, track, onChange, onCommit }: {
  label: string; value: number; min: number; max: number; step: number; display: string; track: string;
  onChange: (v: number) => void; onCommit: () => void;
}) {
  return (
    <label className="zd-cm-track">
      <span className="zd-cm-track-label">{label}</span>
      <input type="range" aria-label={label} min={min} max={max} step={step} value={value}
        style={{ '--zd-cm-track': track } as React.CSSProperties}
        onChange={(e) => onChange(Number(e.target.value))}
        onPointerUp={onCommit} onKeyUp={onCommit} />
      <output>{display}</output>
    </label>
  );
}

/**
 * Follows the colour from outside (wheel, swatches, eyedropper) but keeps its own numbers while the
 * person drags, so hue does not jump when the colour turns grey.
 */
function useFollow<T>(color: string, read: (hex: string) => T, keepHue: (prev: T, next: T) => T) {
  const [value, setValue] = useState<T>(() => read(color));
  const emitted = useRef(color.toLowerCase());
  useEffect(() => {
    if (color.toLowerCase() === emitted.current) return;
    emitted.current = color.toLowerCase();
    setValue((prev) => keepHue(prev, read(color)));
  }, [color]);
  return [value, setValue, emitted] as const;
}

export function OklchSliders({ color, onPick }: { color: string; onPick: Pick }) {
  const [lch, setLch, emitted] = useFollow(color,
    (hex) => { const o = hexToOklch(hex); return { L: o.L, C: o.C, h: ((o.h * 180) / Math.PI + 360) % 360 }; },
    (prev, next) => (next.C < 0.01 ? { ...next, h: prev.h } : next));
  const set = (next: typeof lch) => {
    setLch(next);
    const hex = lchHex(next.L, next.C, next.h);
    emitted.current = hex.toLowerCase();
    onPick(hex, false);
  };
  const commit = () => onPick(lchHex(lch.L, lch.C, lch.h), true);
  const tracks = useMemo(() => ({
    L: ramp(7, (t) => lchHex(t, lch.C, lch.h)),
    C: ramp(7, (t) => lchHex(lch.L, t * 0.37, lch.h)),
    h: ramp(13, (t) => lchHex(lch.L, Math.max(lch.C, 0.08), t * 360)),
  }), [lch.L, lch.C, lch.h]);
  return (
    <div className="zd-cm-sliders" role="group" aria-label="OKLCH colour sliders">
      <Track label="Lightness" value={Math.round(lch.L * 100)} min={0} max={100} step={1} display={`${Math.round(lch.L * 100)}%`}
        track={tracks.L} onChange={(v) => set({ ...lch, L: v / 100 })} onCommit={commit} />
      <Track label="Chroma" value={Math.round(lch.C * 1000) / 1000} min={0} max={0.37} step={0.005} display={lch.C.toFixed(2)}
        track={tracks.C} onChange={(v) => set({ ...lch, C: v })} onCommit={commit} />
      <Track label="Hue" value={Math.round(lch.h)} min={0} max={359} step={1} display={`${Math.round(lch.h)}°`}
        track={tracks.h} onChange={(v) => set({ ...lch, h: v })} onCommit={commit} />
    </div>
  );
}

export function HsbSliders({ color, onPick }: { color: string; onPick: Pick }) {
  const [hsb, setHsb, emitted] = useFollow(color,
    (hex) => { const c = hexToRgb(hex); return rgbToHsv(c.r, c.g, c.b); },
    (prev, next) => (next.s === 0 || next.v === 0 ? { ...next, h: prev.h } : next));
  const set = (next: typeof hsb) => {
    setHsb(next);
    const hex = hsvHex(next.h, next.s, next.v);
    emitted.current = hex.toLowerCase();
    onPick(hex, false);
  };
  const commit = () => onPick(hsvHex(hsb.h, hsb.s, hsb.v), true);
  const tracks = useMemo(() => ({
    h: ramp(13, (t) => hsvHex(t * 360, 1, 1)),
    s: ramp(5, (t) => hsvHex(hsb.h, t, Math.max(hsb.v, 0.15))),
    v: ramp(5, (t) => hsvHex(hsb.h, hsb.s, t)),
  }), [hsb.h, hsb.s, hsb.v]);
  return (
    <div className="zd-cm-sliders" role="group" aria-label="HSB colour sliders">
      <Track label="Hue" value={Math.round(hsb.h)} min={0} max={359} step={1} display={`${Math.round(hsb.h)}°`}
        track={tracks.h} onChange={(v) => set({ ...hsb, h: v })} onCommit={commit} />
      <Track label="Saturation" value={Math.round(hsb.s * 100)} min={0} max={100} step={1} display={`${Math.round(hsb.s * 100)}%`}
        track={tracks.s} onChange={(v) => set({ ...hsb, s: v / 100 })} onCommit={commit} />
      <Track label="Brightness" value={Math.round(hsb.v * 100)} min={0} max={100} step={1} display={`${Math.round(hsb.v * 100)}%`}
        track={tracks.v} onChange={(v) => set({ ...hsb, v: v / 100 })} onCommit={commit} />
    </div>
  );
}

/** Plain slider used by the finish and 3D brush controls (same row, neutral track). */
export function PlainSlider({ label, value, min, max, step, display, onChange }: {
  label: string; value: number; min: number; max: number; step: number; display: string; onChange: (v: number) => void;
}) {
  return (
    <label className="zd-cm-track zd-cm-track--plain">
      <span className="zd-cm-track-label">{label}</span>
      <input type="range" aria-label={label} min={min} max={max} step={step} value={value}
        style={{ '--zd-cm-fill': `${((value - min) / (max - min)) * 100}%` } as React.CSSProperties}
        onChange={(e) => onChange(Number(e.target.value))} />
      <output>{display}</output>
    </label>
  );
}
