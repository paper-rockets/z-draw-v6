import React, { useEffect } from 'react';
import { QuietShell } from '../../shell/QuietShell';
import { APP_LAYOUT, editorColourVars, menuStyleVars } from './appLayout';
import { isReadableMenuColour, menuLookIsDark, MENU_COLOURS_EVENT, readMenuColours } from '../../shell/customTheme';
import { LayoutToolbar } from './LayoutToolbar';
import { BottomDock } from './BottomDock';
import { PaintCluster } from './PaintCluster';
import { PaintStrip } from './PaintStrip';
import { ProPanel,ProPanelProps } from './ProPanel';
import { ProRail } from './ProRail';

import '../../shell/shell-menus.css';
import '../../shell/shell-seethrough.css';
import '../../shell/shell.css';
import './ProResponsive.css';
import '../../shell/shell-boxes.css';

export type ProShellProps = ProPanelProps & {
  /** Owner 2026-11-18: true once Dark is picked in Settings > Look > Theme; bars and menus then use the dark look. */
  darkLook?: boolean;
  onOpenIllumination?: () => void;
  isIlluminationOpen?: boolean;
  isModalActive?: boolean;
  onUndo?: () => void;
  onRedo?: () => void;
  canUndo?: boolean;
  canRedo?: boolean;
  fingerDraw?: boolean;
  onToggleFingerDraw?: (val: boolean) => void;
  isStylusDetected?: boolean;
  isColorStudioOpen?: boolean;
  showPlane?: boolean;
  onTogglePlane?: (visible?: boolean) => void;
  canvasFormat?: 'portrait' | 'square' | 'landscape' | 'custom';
  onCanvasFormatChange?: (format: 'portrait' | 'square' | 'landscape') => void;
  canvasOpacity?: number;
  onCanvasTransparencyChange?: (percent: number) => void;
};

export const ProShell: React.FC<ProShellProps> = (props) => {

  const Wrap = (QuietShell);
  useEffect(() => {
    if (!APP_LAYOUT) return;
    const root = document.documentElement;
    const style = menuStyleVars(APP_LAYOUT.menuStyle);
    const layout = APP_LAYOUT;
    let applied: string[] = [];
    const applyColours = () => {
      // Owner 2026-11-21: all menu colour presets show in every theme, dark ones too. So the menu's words follow the
      // chosen menu background (light words on a dark menu, dark words on a light one), not the app theme.
      const colours = readMenuColours(props.darkLook ? 'dark' : 'layout');
      const dark = menuLookIsDark(colours, Boolean(props.darkLook));
      const base = editorColourVars(layout.colours, dark ? 'dark' : undefined);
      Object.entries({ ...base, ...style }).forEach(([name, value]) => root.style.setProperty(name, value));
      applied.forEach(name => { if (!(name in base) && !(name in style)) root.style.removeProperty(name); });
      applied = Object.keys({ ...base, ...style });
      root.dataset.editorTheme = dark ? 'dark' : layout.colours.theme;
      root.style.setProperty('--zd-ed-bg', isReadableMenuColour(colours.background, base['--zd-ed-fg']) ? colours.background : base['--zd-ed-bg']);
      root.style.setProperty('--zd-ed-surface', isReadableMenuColour(colours.surface, base['--zd-ed-fg']) ? colours.surface : base['--zd-ed-surface']);
    };
    root.dataset.appLayout = 'on';
    applyColours();
    window.addEventListener(MENU_COLOURS_EVENT, applyColours);
    return () => {
      window.removeEventListener(MENU_COLOURS_EVENT, applyColours);
      delete root.dataset.appLayout;
      delete root.dataset.editorTheme;
      applied.forEach(name => root.style.removeProperty(name));
    };
  }, [props.darkLook]);
  // Toolbar placed from layout-studio/app-layout.json; the usual toolbar stays when the file is missing.
  if (APP_LAYOUT) {
    return (
      <Wrap>
        <ProPanel {...props} />
        <LayoutToolbar
          layout={APP_LAYOUT}
          engine={props.engine}
          autoSelect={props.autoSelect}
          theme={props.theme}
          tool={props.tool}
          setTool={props.setTool}
          isModalActive={props.isModalActive}
          onUndo={props.onUndo}
          onRedo={props.onRedo}
          canUndo={props.canUndo}
          canRedo={props.canRedo}
          brushSettings={props.brushSettings}
          setBrushSettings={props.setBrushSettings}
          selectionMode={props.selectionMode}
          onSelectSelectionMode={props.onSelectSelectionMode}
          onOpenColorStudio={props.onOpenColorStudio}
          isColorStudioOpen={props.isColorStudioOpen}
          activeGuide={props.activeGuide}
          targetScope={props.targetScope}
          onSelectTargetScope={props.onSelectTargetScope}
          showPlane={props.showPlane}
          onTogglePlane={props.onTogglePlane}
          fingerDraw={props.fingerDraw}
          onToggleFingerDraw={props.onToggleFingerDraw}
          isStylusDetected={props.isStylusDetected}
          canvasFormat={props.canvasFormat}
          onCanvasFormatChange={props.onCanvasFormatChange}
          canvasAppearance={props.canvasAppearance}
          canvasColor={props.canvasColor}
          onCanvasColorChange={props.onCanvasColorChange}
          onCanvasAppearanceChange={props.onCanvasAppearanceChange}
          canvasWidth={props.canvasWidth}
          canvasHeight={props.canvasHeight}
          onCanvasSizeChange={props.onCanvasSizeChange}
          canvasOpacity={props.canvasOpacity}
          onCanvasTransparencyChange={props.onCanvasTransparencyChange}
        />
      </Wrap>
    );
  }
  return (
    <Wrap>
      <ProPanel {...props} />
      <ProRail
        theme={props.theme}
        tool={props.tool}
        setTool={props.setTool}
        isModalActive={props.isModalActive}
        onUndo={props.onUndo}
        onRedo={props.onRedo}
        canUndo={props.canUndo}
        canRedo={props.canRedo}
        quietPart={('tools')}
        brushSettings={props.brushSettings}
        setBrushSettings={props.setBrushSettings}
        onOpenClipboard={props.onOpenClipboard}
        onOpenBentGuide={props.onOpenBentGuide}
        selectionMode={props.selectionMode}
        onSelectSelectionMode={props.onSelectSelectionMode}
      />
      {((
        <PaintCluster theme={props.theme}>
        <PaintStrip
          theme={props.theme}
          tool={props.tool}
          setTool={props.setTool}
          brushSettings={props.brushSettings}
          setBrushSettings={props.setBrushSettings}
          onOpenColorStudio={props.onOpenColorStudio}
          isColorStudioOpen={props.isColorStudioOpen}
          isModalActive={props.isModalActive}
        />
        <ProRail
          theme={props.theme}
          tool={props.tool}
          setTool={props.setTool}
          isModalActive={props.isModalActive}
          onUndo={props.onUndo}
          onRedo={props.onRedo}
          canUndo={props.canUndo}
          canRedo={props.canRedo}
          quietPart="history"
        />
        </PaintCluster>
      ))}
      <BottomDock
        theme={props.theme}
        tool={props.tool}
        setTool={props.setTool}
        brushSettings={props.brushSettings}
        setBrushSettings={props.setBrushSettings}
        onOpenColorStudio={props.onOpenColorStudio}
        isColorStudioOpen={props.isColorStudioOpen}
        engine={props.engine}
        activeGuide={props.activeGuide}
        targetScope={props.targetScope}
        onSelectTargetScope={props.onSelectTargetScope}
        isModalActive={props.isModalActive}
        onOpenNumpad={props.onOpenNumpad}
        showPlane={props.showPlane}
        onTogglePlane={props.onTogglePlane}
        fingerDraw={props.fingerDraw}
        onToggleFingerDraw={props.onToggleFingerDraw}
        isStylusDetected={props.isStylusDetected}
        onOpenBentGuide={props.onOpenBentGuide}
        canvasFormat={props.canvasFormat}
        onCanvasFormatChange={props.onCanvasFormatChange}
        canvasOpacity={props.canvasOpacity}
        onCanvasTransparencyChange={props.onCanvasTransparencyChange}
        canvasColor={props.canvasColor}
        onCanvasColorChange={props.onCanvasColorChange}
        canvasAppearance={props.canvasAppearance}
        onCanvasAppearanceChange={props.onCanvasAppearanceChange}
        canvasWidth={props.canvasWidth}
        canvasHeight={props.canvasHeight}
        onCanvasSizeChange={props.onCanvasSizeChange}
      />
    </Wrap>
  );
};
