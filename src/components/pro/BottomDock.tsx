import React, { useCallback, useEffect, useState } from 'react';
import { StudioEngine } from '../../core/studioEngine';
import { ShellTabs } from '../../shell/ShellTabs';
import { ActiveGuideReference,BrushSettings,NumpadTarget,ToolType,TransformTargetScope } from '../../types';

import { DockPanels } from './DockPanels';
import { PlacementChoice } from './PlacementChoice';
import { usePlacement } from './usePlacement';
import {SheetBook} from './SheetBook';

export interface BottomDockProps {
  theme?: 'light' | 'dark';
  tool?: ToolType;
  setTool?: (tool: ToolType) => void;
  brushSettings?: BrushSettings;
  setBrushSettings?: React.Dispatch<React.SetStateAction<BrushSettings>>;
  onOpenColorStudio?: () => void;
  isColorStudioOpen?: boolean;
  engine?: StudioEngine | null;
  activeGuide?: ActiveGuideReference | null;
  targetScope?: TransformTargetScope;
  onSelectTargetScope?: (scope: TransformTargetScope) => void;
  isModalActive?: boolean;
  onOpenNumpad?: (target: NumpadTarget) => void;
  showPlane?: boolean;
  onTogglePlane?: (visible?: boolean) => void;
  fingerDraw?: boolean;
  onToggleFingerDraw?: (val: boolean) => void;
  isStylusDetected?: boolean;
  onOpenBentGuide?: () => void;
  /** New layout: the drawing sheet's shape is chosen in the Guides panel. */
  canvasFormat?: 'portrait' | 'square' | 'landscape' | 'custom';
  onCanvasFormatChange?: (format: 'portrait' | 'square' | 'landscape') => void;
  /** 0..1; the sheet bar's close button slides it (see-through). */
  canvasOpacity?: number;
  onCanvasTransparencyChange?: (percent: number) => void;
  /** Sheet look and size: the box a second tap on the Sheet button opens (owner 2026-10-30, moved from Look). */
  canvasAppearance?: 'grid' | 'paper';
  onCanvasAppearanceChange?: (appearance: 'grid' | 'paper') => void;
  canvasWidth?: number;
  canvasHeight?: number;
  onCanvasSizeChange?: (width: number, height: number) => void;
  canvasColor?: string;
  onCanvasColorChange?: (color: string) => void;
}

interface SheetLookBoxProps {
  engine?: StudioEngine | null;
  appearance: 'grid' | 'paper';
  onAppearanceChange?: (appearance: 'grid' | 'paper') => void;
  width: number;
  height: number;
  onSizeChange?: (width: number, height: number) => void;
  seeThrough: number;
  onSeeThroughChange?: (percent: number) => void;
  onHideSheet?: () => void;
  canvasFormat?: 'portrait' | 'square' | 'landscape' | 'custom';
  onCanvasFormatChange?: (format: 'portrait' | 'square' | 'landscape') => void;
  isStylusDetected?: boolean;
  onClose: () => void;
  /** A tap on these does not close the box (the button that opens it). */
  keepOpenOn?: string;
  canvasColor?: string;
  onCanvasColorChange?: (color: string) => void;
}

/** Book-backed Sheet look page, opened beside either Sheet entry point. */
export const SheetLookBox: React.FC<SheetLookBoxProps> = props => <SheetBook isOpen {...props} />;

export const BottomDock: React.FC<BottomDockProps> = ({
  theme = 'dark',
  tool,
  setTool,
  brushSettings,
  setBrushSettings,
  onOpenColorStudio,
  isColorStudioOpen = false,
  engine,
  activeGuide = null,
  targetScope = 'all',
  onSelectTargetScope,
  isModalActive = false,
  showPlane = false,
  onTogglePlane,
  fingerDraw = true,
  onToggleFingerDraw,
  isStylusDetected = false,
  onOpenBentGuide,
  canvasFormat = 'landscape',
  onCanvasFormatChange,
  canvasOpacity = 1,
  onCanvasTransparencyChange,
  canvasAppearance = 'grid',
  canvasColor,
  onCanvasColorChange,
  onCanvasAppearanceChange,
  canvasWidth = 2.7,
  canvasHeight = 3.6,
  onCanvasSizeChange,
}) => {
  const [lookOpen, setLookOpen] = useState(false);
  const closeLook = useCallback(() => setLookOpen(false), []);
  useEffect(() => { if (!showPlane) setLookOpen(false); }, [showPlane]);
  
  // New layout: Brush, Colour and Size live in the left strip (PaintStrip), not here.
  const settings: BrushSettings = brushSettings || ({
    color: '#000000',
    size: 0.03,
    opacity: 1.0,
    profile: 'tube',
  } as BrushSettings);

  const { placement, selectPlacement } = usePlacement({ settings, setBrushSettings, setTool, activeGuide, targetScope: targetScope as TransformTargetScope, onSelectTargetScope });
  

  return (
    <>
      {(tool !== 'eraser') && tool !== 'select' && tool !== 'pointer' && (
        <div className="zd-qmodes-dock" data-hidden={isModalActive ? 'true' : 'false'}>
          {lookOpen && showPlane && !isModalActive && (
            <SheetLookBox
              engine={engine}
              appearance={canvasAppearance}
              canvasColor={canvasColor}
              onCanvasColorChange={onCanvasColorChange}
              onAppearanceChange={onCanvasAppearanceChange}
              width={canvasWidth}
              height={canvasHeight}
              onSizeChange={onCanvasSizeChange}
              seeThrough={Math.round((1 - canvasOpacity) * 100)}
              onSeeThroughChange={onCanvasTransparencyChange}
              onHideSheet={onTogglePlane ? () => onTogglePlane(false) : undefined}
              canvasFormat={canvasFormat}
              onCanvasFormatChange={onCanvasFormatChange}
              isStylusDetected={isStylusDetected}
              onClose={closeLook}
            />
          )}
          <PlacementChoice iconOnly placement={placement} hasGuide={!!activeGuide} onSelect={selectPlacement} showPlane={showPlane} onTogglePlane={onTogglePlane}
            onSheetAgain={() => setLookOpen((open) => !open)} />
        </div>
      )}

      {/* Sheet operations are now available in the book opened by tapping Sheet again. */}


      <DockPanels
        tool={tool}
        setTool={setTool}
        settings={settings}
        setBrushSettings={setBrushSettings}
        engine={engine}
        activeGuide={activeGuide}
        targetScope={targetScope}
        onSelectTargetScope={onSelectTargetScope}
        fingerDraw={fingerDraw}
        onToggleFingerDraw={onToggleFingerDraw}
        isStylusDetected={isStylusDetected}
      />
    </>
  );
};
