import React, { useEffect, useState } from 'react';
import { StudioEngine } from '../../core/studioEngine';

// Sky editor rows for Layers > Look, shown while a sky is on (owner 2026-10-27: "So add").
// Colour turns the sky's hue, Strength and Brightness scale it; the sun rows move the
// sky's sun, which is also the light that casts the shadows.
// Owner 2026-10-30 ("too much text"): short names, a small Sun heading, no number read-outs (the value shows on hover),
// the colour slider's track shows the colours it turns through, and Clouds is one slider (passed in by SceneTab).

interface SkyLookState {
  hue: number;
  strength: number;
  brightness: number;
  sunHeight: number;
  sunDirection: number;
  sunBrightness: number;
  cloudSpeed: number;
  cloudDirection: number;
}

function readSkyLook(engine?: StudioEngine | null): SkyLookState {
  const s = engine?.getSkySettings?.();
  return {
    hue: s?.skyHue ?? 0,
    strength: s?.skyStrength ?? 1,
    brightness: s?.skyBrightness ?? 1,
    sunHeight: s?.sunElevation ?? 30,
    sunDirection: s?.sunAzimuth ?? 0,
    sunBrightness: s?.sunIntensity ?? 2,
    cloudSpeed: s?.cloudSpeed ?? 0.02,
    cloudDirection: s?.cloudWindAngle ?? 45,
  };
}

interface SliderRowProps {
  name: string;
  label: string;
  min: number;
  max: number;
  step: number;
  value: number;
  shown: string;
  testId: string;
  hue?: boolean;
  onChange: (v: number) => void;
}

const SliderRow: React.FC<SliderRowProps> = ({ name, label, min, max, step, value, shown, testId, hue, onChange }) => (
  <li className="zd-scene-row zd-look-slider" title={`${label}: ${shown}`}>
    <span className="name">{name}</span>
    <input type="range" min={min} max={max} step={step} value={value} aria-label={label} aria-valuetext={shown} data-testid={testId}
      className={hue ? 'zd-look-hue' : undefined} onChange={(e) => onChange(parseFloat(e.target.value))} />
  </li>
);

export const SkyEditorRows: React.FC<{
  engine?: StudioEngine | null;
  preset: string;
  /** 0 = no clouds, else the cloud amount (0.1 to 0.9). */
  clouds: number;
  onClouds: (v: number) => void;
}> = ({ engine, preset, clouds, onClouds }) => {
  const [look, setLook] = useState<SkyLookState>(() => readSkyLook(engine));
  // A new preset starts from its own values: read them again.
  useEffect(() => { setLook(readSkyLook(engine)); }, [engine, preset]);

  const setSky = (part: Partial<Pick<SkyLookState, 'hue' | 'strength' | 'brightness'>>) => {
    setLook((prev) => ({ ...prev, ...part }));
    engine?.setSkyLook(part);
  };
  const setSun = (height: number, direction: number) => {
    setLook((prev) => ({ ...prev, sunHeight: height, sunDirection: direction }));
    engine?.setSunAngles(direction, height);
    engine?.markDirty();
  };
  const setSunBrightness = (v: number) => {
    setLook((prev) => ({ ...prev, sunBrightness: v }));
    engine?.setSunIntensity(v);
    engine?.markDirty();
  };

  // Owner 2026-11-01: keep the cloud movement of the original sky editor. The presets drift at 0.012-0.035,
  // which is hard to see, so the slider goes well past them.
  const setCloudMove = (speed: number, direction: number) => {
    setLook((prev) => ({ ...prev, cloudSpeed: speed, cloudDirection: direction }));
    engine?.setCloudSpeed(speed);
    engine?.setCloudWindAngle(direction);
    engine?.markDirty();
  };

  return (
    <>
      <SliderRow name="Colour" label="Sky colour" min={-180} max={180} step={5} value={look.hue} testId="sky-hue" hue
        shown={`${look.hue > 0 ? '+' : ''}${Math.round(look.hue)}`} onChange={(v) => setSky({ hue: v })} />
      <SliderRow name="Strength" label="Sky colour strength" min={0} max={2} step={0.05} value={look.strength} testId="sky-strength"
        shown={`${Math.round(look.strength * 100)}%`} onChange={(v) => setSky({ strength: v })} />
      <SliderRow name="Brightness" label="Sky brightness" min={0.4} max={1.6} step={0.05} value={look.brightness} testId="sky-brightness"
        shown={`${Math.round(look.brightness * 100)}%`} onChange={(v) => setSky({ brightness: v })} />
      <SliderRow name="Clouds" label="Clouds (far left: none)" min={0} max={0.9} step={0.05} value={clouds} testId="sky-clouds"
        shown={clouds < 0.1 ? 'None' : `${Math.round(clouds * 100)}%`} onChange={onClouds} />
      {clouds >= 0.1 && (
        <>
          <SliderRow name="Speed" label="Cloud speed (far left: still)" min={0} max={0.5} step={0.01} value={look.cloudSpeed} testId="sky-cloud-speed"
            shown={look.cloudSpeed <= 0 ? 'Still' : `${Math.round(look.cloudSpeed * 200)}%`} onChange={(v) => setCloudMove(v, look.cloudDirection)} />
          <SliderRow name="Direction" label="Cloud direction" min={0} max={360} step={5} value={look.cloudDirection} testId="sky-cloud-direction"
            shown={`${Math.round(look.cloudDirection)}°`} onChange={(v) => setCloudMove(look.cloudSpeed, v)} />
        </>
      )}
      <li className="zd-group-label zd-look-head">Sun</li>
      <SliderRow name="Height" label="Sun height" min={-5} max={90} step={1} value={look.sunHeight} testId="sky-sun-height"
        shown={`${Math.round(look.sunHeight)}°`} onChange={(v) => setSun(v, look.sunDirection)} />
      <SliderRow name="Direction" label="Sun direction" min={0} max={360} step={5} value={look.sunDirection} testId="sky-sun-direction"
        shown={`${Math.round(look.sunDirection)}°`} onChange={(v) => setSun(look.sunHeight, v)} />
      <SliderRow name="Brightness" label="Sun brightness" min={0} max={5} step={0.1} value={look.sunBrightness} testId="sky-sun-brightness"
        shown={look.sunBrightness.toFixed(1)} onChange={setSunBrightness} />
    </>
  );
};
