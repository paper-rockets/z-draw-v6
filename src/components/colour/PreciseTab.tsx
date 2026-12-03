import React, { useEffect, useState } from 'react';
import { HsbSliders, OklchSliders } from './ColourSliders';
import type { ColourMode } from './colourStore';

interface PreciseTabProps {
  color: string;
  mode: ColourMode;
  onModeChange: (mode: ColourMode) => void;
  onPick: (hex: string, commit: boolean) => void;
}

/** Precise picker: OKLCH or HSB sliders, a big preview of the colour, and its code. */
export function PreciseTab({ color, mode, onModeChange, onPick }: PreciseTabProps) {
  const hex = color.toUpperCase();
  const [draft, setDraft] = useState(hex);
  useEffect(() => setDraft(hex), [hex]);

  return (
    <div className="zd-cm-page" data-page="precise">
      <div className="zd-cm-col">
        <div className="zd-cm-setting">
          <span className="zd-cm-label">Colour model</span>
          <div className="zd-cm-segment zd-cm-segment--inline" role="radiogroup" aria-label="Colour model">
            {(['oklch', 'hsb'] as const).map((m) => (
              <button key={m} type="button" role="radio" aria-checked={mode === m} onClick={() => onModeChange(m)}>{m.toUpperCase()}</button>
            ))}
          </div>
        </div>
        <div className="zd-cm-preview" style={{ background: color }} aria-hidden="true" />
      </div>
      <div className="zd-cm-col">
        {mode === 'oklch' ? <OklchSliders color={color} onPick={onPick} /> : <HsbSliders color={color} onPick={onPick} />}
        <label className="zd-cm-setting zd-cm-hex">
          <span className="zd-cm-label">Hex code</span>
          <input aria-label="Colour code" value={draft} spellCheck={false} maxLength={7}
            onChange={(e) => {
              const d = e.target.value.toUpperCase(); setDraft(d);
              const v = d.startsWith('#') ? d : '#' + d;
              if (/^#[0-9A-F]{6}$/.test(v)) onPick(v.toLowerCase(), true);
            }}
            onFocus={(e) => e.currentTarget.select()} onBlur={() => setDraft(hex)} />
        </label>
      </div>
    </div>
  );
}
