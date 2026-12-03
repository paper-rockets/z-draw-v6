import React, { useState, useEffect } from 'react';
import { Sun, CloudFog, Sparkles, Sliders } from 'lucide-react';
import { StudioEngine } from '../../core/studioEngine';
import { ShellSwitch } from '../../shell/ShellPanel';
import { haptics } from '../../utils/haptics';

export interface LightingPanelProps {
  engine?: StudioEngine | null;
  theme?: 'light' | 'dark';
  onClose?: () => void;
  onOpenSkybox?: () => void;
}

export const LightingPanel: React.FC<LightingPanelProps> = ({
  engine = null,
  theme = 'dark',
  onClose,
  onOpenSkybox,
}) => {
  const isLight = theme === 'light';

  // Volumetric Fog / God Rays State
  const [volumetricFog, setVolumetricFog] = useState<boolean>(() => {
    return engine?.isVolumetricFogEnabled?.() ?? false;
  });

  const [fogDensity, setFogDensity] = useState<number>(() => {
    return engine?.getVolumetricFogPass?.()?.getDensity() ?? 0.035;
  });

  const [anisotropy, setAnisotropy] = useState<number>(() => {
    return engine?.getVolumetricFogPass?.()?.getAnisotropy() ?? 0.65;
  });

  // Basic Lighting State
  const initialEngineState = engine?.getStudioLightingState?.();
  const [intensity, setIntensity] = useState<number>(() => initialEngineState?.intensity ?? 1.6);
  const [softness, setSoftness] = useState<number>(() => initialEngineState?.softness ?? 0.65);
  const [shadowFloor, setShadowFloor] = useState<boolean>(() => initialEngineState?.shadowFloor ?? true);

  // Sync state on mount or engine change
  useEffect(() => {
    if (engine) {
      setVolumetricFog(engine.isVolumetricFogEnabled?.() ?? false);
      const fogPass = engine.getVolumetricFogPass?.();
      if (fogPass) {
        setFogDensity(fogPass.getDensity());
        setAnisotropy(fogPass.getAnisotropy());
      }
    }
  }, [engine]);

  const handleToggleVolumetricFog = (checked: boolean) => {
    haptics.trigger('medium');
    setVolumetricFog(checked);
    if (engine) {
      engine.setVolumetricFogEnabled(checked);
      const fogPass = engine.getVolumetricFogPass?.();
      if (fogPass) {
        fogPass.setDensity(fogDensity);
        fogPass.setAnisotropy(anisotropy);
      }
      engine.markDirty();
    }
  };

  const handleDensityChange = (value: number) => {
    setFogDensity(value);
    const fogPass = engine?.getVolumetricFogPass?.();
    if (fogPass) {
      fogPass.setDensity(value);
      engine?.markDirty();
    }
  };

  const handleAnisotropyChange = (value: number) => {
    setAnisotropy(value);
    const fogPass = engine?.getVolumetricFogPass?.();
    if (fogPass) {
      fogPass.setAnisotropy(value);
      engine?.markDirty();
    }
  };

  const handleToggleShadowFloor = (checked: boolean) => {
    haptics.trigger('light');
    setShadowFloor(checked);
    engine?.setStudioFloorShadow?.(checked);
    engine?.markDirty();
  };

  const handleSoftnessChange = (value: number) => {
    setSoftness(value);
    engine?.setStudioSoftness?.(value);
    engine?.markDirty();
  };

  const handleIntensityChange = (value: number) => {
    setIntensity(value);
    engine?.setStudioLightIntensity?.(value);
    engine?.markDirty();
  };

  return (
    <div
      className={`zd-lighting-panel p-4 rounded-2xl flex flex-col gap-4 ${
        isLight ? 'bg-[#f4f0e9] text-neutral-900 border border-black/10' : 'bg-neutral-900 text-neutral-100 border border-white/10'
      }`}
      data-testid="pro-lighting-panel"
    >
      <div className="flex items-center justify-between pb-2 border-b border-black/5 dark:border-white/5">
        <div className="flex items-center gap-2">
          <Sun className="w-5 h-5 text-amber-500" />
          <h2 className="text-base font-semibold">Studio Lighting</h2>
        </div>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            className="text-xs px-2.5 py-1 rounded-md opacity-70 hover:opacity-100 transition-opacity"
          >
            Close
          </button>
        )}
      </div>


      {/* Sun & Light Controls */}
      <div className="flex flex-col gap-3 text-xs">
        <div className="flex flex-col gap-1">
          <div className="flex justify-between">
            <span className="text-neutral-600 dark:text-neutral-300">Light Brightness</span>
            <span className="font-mono text-neutral-500">{intensity.toFixed(2)}×</span>
          </div>
          <input
            type="range"
            min="0.2"
            max="3.0"
            step="0.05"
            value={intensity}
            onChange={(e) => handleIntensityChange(parseFloat(e.target.value))}
            className="w-full accent-amber-500"
          />
        </div>

        <div className="flex flex-col gap-1">
          <div className="flex justify-between">
            <span className="text-neutral-600 dark:text-neutral-300">Shadow Softness</span>
            <span className="font-mono text-neutral-500">{Math.round(softness * 100)}%</span>
          </div>
          <input
            type="range"
            min="0.0"
            max="1.0"
            step="0.02"
            value={softness}
            onChange={(e) => handleSoftnessChange(parseFloat(e.target.value))}
            className="w-full accent-amber-500"
          />
        </div>

        <div className="flex items-center justify-between pt-1">
          <span className="font-medium">Floor shadow</span>
          <ShellSwitch
            label="Floor shadow"
            checked={shadowFloor}
            onChange={handleToggleShadowFloor}
          />
        </div>
      </div>

      {onOpenSkybox && (
        <button
          type="button"
          onClick={onOpenSkybox}
          className="mt-1 text-xs py-2 px-3 rounded-lg border border-black/10 dark:border-white/10 hover:bg-black/5 dark:hover:bg-white/5 transition-colors text-center"
        >
          Environment & Skybox Settings
        </button>
      )}
    </div>
  );
};
