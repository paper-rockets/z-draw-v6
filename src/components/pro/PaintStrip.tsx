import React from 'react';
import { haptics } from '../../utils/haptics';
import { ToolType, BrushSettings } from '../../types';
import { AppIcon } from '../common/AppIcon';
import { PaintButtons } from './PaintButtons';

export interface PaintStripProps {
  theme?: 'light' | 'dark';
  tool?: ToolType;
  setTool?: (tool: ToolType) => void;
  brushSettings?: BrushSettings;
  setBrushSettings?: React.Dispatch<React.SetStateAction<BrushSettings>>;
  onOpenColorStudio?: () => void;
  isColorStudioOpen?: boolean;
  isModalActive?: boolean;
}

/**
 * New layout (data-layout=quiet) only: Feather's Brush Panel on the left (owner 2026-10-28, "match Feather"):
 * Brush type, Active colour, Pressure, Injector (Size and Opacity live in the Brush menu, owner 2026-10-29). Undo / Redo sit under it (ProRail history).
 * Draw moved to the top tool box and Light to the end of it, like Feather's Tool Menu.
 */
export const PaintStrip: React.FC<PaintStripProps> = ({
  theme = 'dark',
  tool,
  setTool,
  brushSettings,
  setBrushSettings,
  onOpenColorStudio,
  isColorStudioOpen = false,
  isModalActive = false,
}) => {
  const settings: BrushSettings = brushSettings || ({
    color: '#000000',
    size: 0.03,
    opacity: 1.0,
    profile: 'tube',
  } as BrushSettings);
  const picking = tool === 'brush_picker';
  const colour = settings.color || settings.solidColor || '#000000';

  return (
    <nav
      aria-label="Paint"
      data-theme={theme}
      data-hidden={isModalActive ? 'true' : 'false'}
      className="zd-qpaint"
    >
      <PaintButtons
        tool={tool}
        setTool={setTool}
        settings={settings}
        onOpenColorStudio={onOpenColorStudio}
        isColorStudioOpen={isColorStudioOpen}
        setBrushSettings={setBrushSettings}
        hideSize
      />
      <button
        type="button"
        data-testid="strip-pressure"
        aria-pressed={Boolean(settings.pressureSensitivity)}
        className="zd-btn zd-dock-cell"
        aria-label={`Pen pressure ${settings.pressureSensitivity ? 'on' : 'off'}`}
        title="Pen pressure: tap to turn on or off"
        onClick={() => {
          haptics.trigger('light');
          setBrushSettings?.((prev) => ({ ...prev, pressureSensitivity: !prev.pressureSensitivity }));
        }}
      >
        <AppIcon name="pressure" />
        <span className="zd-label">Pressure</span>
      </button>
      <button
        type="button"
        data-testid="strip-injector"
        data-active={picking ? 'true' : 'false'}
        aria-pressed={picking}
        className="zd-btn zd-dock-cell"
        aria-label="Copy brush: copy a line's brush type, colour, size, pressure and opacity"
        title="Copy brush: tap or drag over a line to copy its brush"
        onClick={() => {
          haptics.trigger('light');
          setTool?.(picking ? 'brush' : 'brush_picker');
        }}
      >
        <AppIcon name="injector" />
        <span className="zd-label">Copy brush</span>
      </button>
    </nav>
  );
};
