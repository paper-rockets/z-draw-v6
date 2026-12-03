import React from 'react';
import { useOpenSheet, closeSheet, toggleSheet } from '../studio/panelStore';
import { haptics } from '../../utils/haptics';
import { ToolType, BrushSettings } from '../../types';
import { PAPERROCKETS_BRUSHES, applyPaperRocketsBrush, stepPaperRocketsBrush } from '../../presets/paperrocketsBrushes';
import { useHoldDragStep } from './useHoldDragStep';
import { getActiveCuratedBrush } from '../../presets/curatedBrushes';
import { BrushStrokePreview } from '../studio/BrushStrokePreview';
import { displayBrushSize } from '../../shell/brushSize';
import { QUICK_BRUSH_LABELS } from './dockData';
import { AppIcon } from '../common/AppIcon';
import { brushLookPicture } from '../../presets/brushLookPicture';
import { MENU_CATALOGUE } from '../menuKit/book';

/** Brushes in the Brush menu; hold and drag on the Brush button only steps through these. */
export const BRUSH_MENU_IDS: ReadonlySet<string> = new Set(
  ((MENU_CATALOGUE['brushes.curatedAndPaperRockets'] || []) as Array<{ id: string }>).map((row) => row.id),
);

export interface PaintButtonsProps {
  tool?: ToolType;
  setTool?: (tool: ToolType) => void;
  settings: BrushSettings;
  onOpenColorStudio?: () => void;
  isColorStudioOpen?: boolean;
  /** Quiet layout: the strip draws Size as a slider, so the Size button is left out. */
  hideSize?: boolean;
  /** Feather: hold the Brush button and drag up / down to flip through the brush types. */
  setBrushSettings?: React.Dispatch<React.SetStateAction<BrushSettings>>;
}

const closeColorStudio = () => window.dispatchEvent(new Event('remix3d:close-color-studio'));

/** Brush, Colour and Size buttons. The bottom dock shows them in the old layout, the left strip in the new one. */
export const PaintButtons: React.FC<PaintButtonsProps> = ({
  tool,
  setTool,
  settings,
  onOpenColorStudio,
  isColorStudioOpen = false,
  hideSize = false,
  setBrushSettings,
}) => {
  const flip = useHoldDragStep((step) => {
    setBrushSettings?.((prev) => applyPaperRocketsBrush(stepPaperRocketsBrush(prev.rocketShape ? prev.brushPresetId : undefined, step, BRUSH_MENU_IDS), prev));
    setTool?.('brush');
  });
  const openSheet = useOpenSheet();
  const activeColor = settings.color || settings.solidColor || '#000000';
  const hasLookTexture =
    (settings.materialType === 'matcap' || settings.materialType === 'animated_fx') &&
    Boolean(settings.previewUrl || settings.matcapUrl);
  const activeBrush = getActiveCuratedBrush(settings);
  const rocketBrush = settings.rocketShape ? PAPERROCKETS_BRUSHES.find(brush => brush.id === settings.brushPresetId) : undefined;
  const brushLabel = rocketBrush?.name || QUICK_BRUSH_LABELS[activeBrush.id] || activeBrush.name;
  const previewBrushId = rocketBrush?.id || activeBrush.id;
  const sizeValue = displayBrushSize(settings);

  const leaveEraser = () => {
    if (setTool && (tool === 'eraser' || tool === 'select' || tool === 'pointer')) setTool('brush');
  };

  const openDockPanel = (id: 'brushes' | 'size') => {
    haptics.trigger('light');
    closeColorStudio();
    toggleSheet(id);
  };

  return (
    <>
      <button
        type="button"
        data-bottom-dock-button="true"
        data-testid="dock-brush"
        data-active={openSheet === 'brushes' ? 'true' : 'false'}
        {...(setBrushSettings ? flip : {})}
        aria-expanded={openSheet === 'brushes'}
        onClick={() => {
          leaveEraser();
          openDockPanel('brushes');
        }}
        className="zd-btn zd-dock-cell"
        aria-label={`Brush: ${brushLabel}`}
        title={`Brush: ${brushLabel}`}
      >
        {/* A tiny stroke of the chosen brush: tells it apart from the Draw tool and shows which brush is on. */}
        <span className="zd-brush-mini" style={hideSize ? { color: activeColor } : undefined}><BrushStrokePreview brushId={previewBrushId} lookUrl={hideSize && hasLookTexture ? (settings.previewUrl || settings.matcapUrl) : undefined} /></span>
        <AppIcon name="brush-shape" className="zd-brush-icon" />
        <span className="zd-label">Brush</span>
      </button>

      <button
        type="button"
        data-bottom-dock-button="true"
        data-testid="dock-color"
        data-active={isColorStudioOpen ? 'true' : 'false'}
        onClick={() => {
          haptics.trigger('light');
          leaveEraser();
          closeSheet();
          window.dispatchEvent(new Event('remix3d:color-studio-wheel'));
          onOpenColorStudio?.();
        }}
        className="zd-btn zd-dock-cell"
        aria-label="Colour"
        title="Colour Studio"
      >
        <span
          className="zd-swatch"
          style={{
            background: brushLookPicture(settings)
              ? `url(${brushLookPicture(settings)}) center/cover no-repeat`
              : hasLookTexture
              ? `url(${settings.previewUrl || settings.matcapUrl}) center/cover no-repeat`
              : activeColor,
            boxShadow: settings.materialType === 'glow' ? `0 0 10px ${activeColor}` : undefined,
          }}
        />
        <span className="zd-label">Colour</span>
      </button>

      {!hideSize && <button
        type="button"
        data-bottom-dock-button="true"
        data-testid="dock-size"
        data-active={openSheet === 'size' ? 'true' : 'false'}
        aria-expanded={openSheet === 'size'}
        onClick={() => {
          leaveEraser();
          openDockPanel('size');
        }}
        className="zd-btn zd-dock-cell"
        aria-label={`Line size ${sizeValue}`}
        title="Size"
      >
        <span className="zd-size-dot" aria-hidden="true">
          <span
            style={{
              width: Math.max(4, Math.min(16, Math.round(4 + sizeValue / 8))),
              height: Math.max(4, Math.min(16, Math.round(4 + sizeValue / 8))),
            }}
          />
        </span>
        <span className="zd-size-value">{sizeValue}</span>
        <span className="zd-label">Size<span className="zd-size-inline"> {sizeValue}</span></span>
      </button>}
    </>
  );
};
