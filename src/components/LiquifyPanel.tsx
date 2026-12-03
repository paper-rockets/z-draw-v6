import React from 'react';
import { LiquifyMode, LiquifySettings, NumpadTarget } from '../types';
import { getThemeClasses } from '../utils/themeStyles';
import { ShellTabs } from '../shell/ShellTabs';
import { Move, Shrink, Expand, Wind, Check, RotateCcw, Eye } from 'lucide-react';
import { X } from '../icons/approvedIcons';

interface LiquifyPanelProps {
  isOpen?: boolean;
  inline?: boolean;
  onClose?: () => void;
  settings: LiquifySettings;
  setSettings?: React.Dispatch<React.SetStateAction<LiquifySettings>>;
  onSettingsChange?: (settings: LiquifySettings) => void;
  isCompareActive: boolean;
  onToggleCompare: (active: boolean) => void;
  onApply: () => void;
  onCancel: () => void;
  onReset?: () => void;
  onOpenNumpad?: (target: NumpadTarget) => void;
  theme?: 'light' | 'dark';
}

export const LiquifyPanel: React.FC<LiquifyPanelProps> = ({
  isOpen = true,
  inline = false,
  onClose,
  settings,
  setSettings,
  onSettingsChange,
  isCompareActive,
  onToggleCompare,
  onApply,
  onCancel,
  onReset,
  onOpenNumpad,
  theme = 'dark',
}) => {
  if (isOpen === false) return null;

  const t = getThemeClasses(theme);
  const isLight = theme === 'light';

  const updateSetting = <K extends keyof LiquifySettings>(key: K, value: LiquifySettings[K]) => {
    const next = { ...settings, [key]: value };
    if (onSettingsChange) {
      onSettingsChange(next);
    } else if (setSettings) {
      setSettings(next);
    }
  };

  const modes: { id: LiquifyMode; label: string; icon: React.ReactNode; desc: string }[] = [
    {
      id: 'push',
      label: 'Push',
      icon: <Move className="w-4 h-4" />,
      desc: 'Pushes the shape along the way you drag',
    },
    {
      id: 'pinch',
      label: 'Pinch',
      icon: <Shrink className="w-4 h-4" />,
      desc: 'Pulls the shape in toward the middle of the brush',
    },
    {
      id: 'inflate',
      label: 'Inflate',
      icon: <Expand className="w-4 h-4" />,
      desc: 'Puffs the shape out from the middle of the brush',
    },
    {
      id: 'comb',
      label: 'Comb',
      icon: <Wind className="w-4 h-4" />,
      desc: 'Smooths lines out along the way you drag',
    },
  ];

  const radiusRow = (
    <div className="zd-deform-strength">
      <span>Radius</span>
      <input
        aria-label="Brush radius"
        type="range"
        min="0.02"
        max="1.2"
        step="0.02"
        value={settings.brushRadius}
        onChange={(e) => updateSetting('brushRadius', parseFloat(e.target.value))}
      />
      <button
        type="button"
        className="zd-btn zd-deform-value"
        onClick={() =>
          onOpenNumpad?.({
            id: 'liquify_radius',
            title: 'Brush radius',
            value: settings.brushRadius,
            min: 0.02,
            max: 1.5,
            step: 0.02,
            unit: 'm',
            onConfirm: (val) => updateSetting('brushRadius', val),
          })
        }
      >
        {(settings.brushRadius * 100).toFixed(0)} cm
      </button>
    </div>
  );

  const strengthRow = (
    <div className="zd-deform-strength">
      <span>Strength</span>
      <input
        aria-label="Influence strength"
        type="range"
        min="0.05"
        max="2.0"
        step="0.05"
        value={settings.influenceStrength}
        onChange={(e) => updateSetting('influenceStrength', parseFloat(e.target.value))}
      />
      <button
        type="button"
        className="zd-btn zd-deform-value"
        onClick={() =>
          onOpenNumpad?.({
            id: 'liquify_strength',
            title: 'Strength',
            value: settings.influenceStrength,
            min: 0.05,
            max: 2.0,
            step: 0.05,
            unit: 'x',
            onConfirm: (val) => updateSetting('influenceStrength', val),
          })
        }
      >
        {(settings.influenceStrength * 100).toFixed(0)}%
      </button>
    </div>
  );

  return (
    <div
      className={
        inline
          ? 'zd-liquify-flat w-full select-none'
          : `pr-surface paperrocket-context-panel fixed left-[76px] sm:left-[88px] top-1/2 -translate-y-1/2 z-50 w-[var(--studio-menu-wide)] max-w-[min(var(--studio-menu-wide),calc(100vw-6rem))] max-h-[72vh] overflow-y-auto select-none shadow-2xl rounded-2xl border p-3.5 space-y-3 font-sans animate-in fade-in slide-in-from-left-2 duration-150 ${isLight ? 'bg-white border-black/10 shadow-black/10' : 'bg-[#18191d] border-neutral-800 shadow-black/50'}`
      }
    >
      {inline ? (
        <div className="zd-section-title">Push &amp; Pull</div>
      ) : (
        <div className={`flex items-center justify-between pb-2 border-b ${isLight ? 'border-black/10' : 'border-neutral-800'}`}>
          <div className="flex items-center gap-2">
            <Move className="w-4 h-4" />
            <span className={`text-xs font-bold ${t.textPrimary}`}>Push &amp; Pull</span>
          </div>
          {(onClose || onCancel) && (
            <button onClick={onClose || onCancel} className={`p-1 rounded-lg transition-colors ${t.btnGhost}`}>
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      )}

      <ShellTabs
        ariaLabel="Push and pull mode"
        value={settings.mode}
        options={modes.map((m) => ({ value: m.id, label: m.label }))}
        onChange={(mode) => updateSetting('mode', mode)}
      />
      <p className="zd-note">{modes.find((m) => m.id === settings.mode)?.desc}</p>

      {radiusRow}
      {strengthRow}

      {/* Compare / Discard / Apply: always at the end of the edit. */}
      <div className="zd-finish">
        <button
          type="button"
          className="zd-btn zd-finish-compare"
          data-active={isCompareActive ? 'true' : undefined}
          onPointerDown={() => onToggleCompare(true)}
          onPointerUp={() => onToggleCompare(false)}
          onPointerLeave={() => onToggleCompare(false)}
          onPointerCancel={() => onToggleCompare(false)}
          onContextMenu={(event) => event.preventDefault()}
          title="Hold to see the lines as they were"
        >
          <Eye strokeWidth={1.9} />
          <span>{isCompareActive ? 'Showing the original' : 'Hold to compare'}</span>
        </button>
        <div className="zd-finish-row">
          <button type="button" className="zd-btn zd-finish-secondary" onClick={onCancel}>
            <RotateCcw strokeWidth={1.9} />
            <span>Discard</span>
          </button>
          <button type="button" className="zd-btn zd-finish-primary" onClick={onApply}>
            <Check strokeWidth={2.2} />
            <span>Apply</span>
          </button>
        </div>
        <p className="zd-note" style={{ marginTop: 2 }}>
          Closing this panel keeps your changes; Discard puts the lines back. Undo can&apos;t reverse Liquify, so hold Compare to check first.
        </p>
      </div>
    </div>
  );
};
