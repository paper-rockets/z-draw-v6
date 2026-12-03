import React from 'react';
import { PlainSlider } from './ColourSliders';
import { GLOW_DEFAULT } from '../../core/paperrockets/paperrocketsMaterial';
import { canUseHighGlow, getGlowQuality, setGlowQuality } from '../../core/paperrockets/glowHalo';

export type RocketMaterial = {
  type: 'FLAT' | 'SHADED' | 'GLOW' | 'CUTOUT'; pattern: number; density?: number; rotation?: number; contrast?: number; glow?: number;
};

/** Start values when a pattern is first switched on (a middle-strength pattern in the line shader). */
export const PATTERN_DEFAULTS = { density: 0.5, rotation: 45, contrast: 1 };

const MATERIALS: Array<[RocketMaterial['type'], string, string, string]> = [
  ['FLAT', 'Shadeless', 'flat', 'Same colour all over, no shadows'],
  ['SHADED', 'Shaded', 'shaded', 'Lit like a 3D object, with light and shadow'],
  ['GLOW', 'Glow', 'glow', 'Glows on its own'],
  ['CUTOUT', 'Cutout', 'cutout', 'Cuts a hole showing the background'],
];
const PATTERNS = ['None', 'Dot', 'Line', 'Cross', 'Terrazzo', 'Stippled dot'];

interface Props {
  material: RocketMaterial;
  onChange: (next: RocketMaterial) => void;
  /** Feather: the Pattern button at the bottom opens its own page (the panel has no room below the wheel). */
  onOpenPattern?: () => void;
  roughness: number;
  metalness: number;
  onFinishSettings: (patch: { roughness?: number; metalness?: number }) => void;
}

function TestSlider({ label, testId, value, min, max, step, display, onChange }: {
  label: string; testId: string; value: number; min: number; max: number; step: number; display: string; onChange: (v: number) => void;
}) {
  return (
    <label className="zd-cm-track zd-cm-track--plain">
      <span className="zd-cm-track-label">{label}</span>
      <input type="range" aria-label={label} data-testid={testId} min={min} max={max} step={step} value={value}
        style={{ '--zd-cm-fill': `${((value - min) / (max - min)) * 100}%` } as React.CSSProperties}
        onChange={(e) => onChange(Number(e.target.value))} />
      <output>{display}</output>
    </label>
  );
}

/** Feather-style Material (Shadeless, Shaded, Glow, Cutout) and Pattern rows for the Colour tab. */
export function MaterialPatternRows({ material, onChange, onOpenPattern, roughness, metalness, onFinishSettings }: Props) {
  const canPattern = material.type === 'FLAT' || material.type === 'SHADED';
  const pattern = material.pattern || 0;
  const shine = Math.round((1 - roughness) * 100);
  const metal = Math.round(metalness * 100);
  const glowPct = Math.round((material.glow ?? GLOW_DEFAULT) * 100);
  const [glowQuality, setGlowQualityShown] = React.useState(getGlowQuality);

  return (
    <>
      <div className="zd-cm-segment zd-cm-finish zd-cm-material" role="radiogroup" aria-label="Material">
        {MATERIALS.map(([type, name, id, tip]) => (
          <button key={type} type="button" role="radio" data-testid={`colour-material-${id}`} aria-checked={material.type === type}
            title={tip} onClick={() => onChange({ ...material, type })}>{name}</button>
        ))}
      </div>
      {material.type === 'SHADED' && (
        <div className="zd-cm-shine-metal">
          <PlainSlider label="Shine" value={shine} min={0} max={100} step={1} display={`${shine}%`} onChange={(v) => onFinishSettings({ roughness: 1 - v / 100 })} />
          <PlainSlider label="Metal" value={metal} min={0} max={100} step={1} display={`${metal}%`} onChange={(v) => onFinishSettings({ metalness: v / 100 })} />
        </div>
      )}
      {material.type === 'GLOW' && (
        <div className="zd-cm-shine-metal">
          <PlainSlider label="Glow" value={glowPct} min={0} max={100} step={5} display={`${glowPct}%`}
            onChange={(v) => onChange({ ...material, glow: v / 100 })} />
          {/* Owner 2026-10-28: Glow quality, PC only. Low = one soft halo, High = three halos for a smoother fade. */}
          {canUseHighGlow() && (
            <div className="zd-cm-segment" role="radiogroup" aria-label="Glow quality">
              {(['low', 'high'] as const).map((q) => (
                <button key={q} type="button" role="radio" data-testid={`colour-glow-quality-${q}`} aria-checked={glowQuality === q}
                  title={q === 'low' ? 'Glow quality Low: one soft halo' : 'Glow quality High: a smoother, wider glow (PC only)'}
                  onClick={() => { setGlowQuality(q); setGlowQualityShown(q); }}>{q === 'low' ? 'Glow Low' : 'Glow High'}</button>
              ))}
            </div>
          )}
        </div>
      )}
    </>
  );
}

/** Feather's Pattern tab: the five patterns (plus None) and the intensity, angle and contrast sliders. */
export function PatternPage({ material, onChange, onBack }: { material: RocketMaterial; onChange: (next: RocketMaterial) => void; onBack?: () => void }) {
  const pattern = material.pattern || 0;
  const density = material.density ?? PATTERN_DEFAULTS.density;
  const rotation = material.rotation ?? PATTERN_DEFAULTS.rotation;
  const contrast = material.contrast ?? PATTERN_DEFAULTS.contrast;
  const pickPattern = (i: number) => onChange({ ...material, pattern: i, ...(i ? { density, rotation, contrast } : {}) });
  return (
    <div className="zd-cm-page" data-page="pattern">
      {onBack && <button type="button" className="zd-cm-back" data-testid="colour-pattern-back" onClick={onBack}>&lsaquo; Back</button>}
      {onBack && <h3 className="zd-cm-label">Pattern</h3>}
      <div className="zd-cm-segment zd-cm-pattern" role="radiogroup" aria-label="Pattern">
        {PATTERNS.map((name, i) => (
          <button key={name} type="button" role="radio" data-testid={`colour-pattern-${i}`} aria-checked={pattern === i}
            onClick={() => pickPattern(i)}>{name}</button>
        ))}
      </div>
      {pattern > 0 && (
        <div className="zd-cm-pattern-sliders">
          <TestSlider label="Intensity" testId="colour-pattern-intensity" value={density} min={0} max={1} step={0.01}
            display={`${Math.round(density * 100)}%`} onChange={(v) => onChange({ ...material, density: v })} />
          <TestSlider label="Angle" testId="colour-pattern-angle" value={rotation} min={0} max={180} step={1}
            display={`${Math.round(rotation)}°`} onChange={(v) => onChange({ ...material, rotation: v })} />
          <TestSlider label="Contrast" testId="colour-pattern-contrast" value={contrast} min={-1} max={1} step={0.01}
            display={`${Math.round(contrast * 100)}%`} onChange={(v) => onChange({ ...material, contrast: v })} />
        </div>
      )}
    </div>
  );
}
