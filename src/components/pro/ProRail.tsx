import { Palette, Sun } from '@phosphor-icons/react';
import React, { useEffect, useState } from 'react';
import { BrushSettings,ToolType } from '../../types';
import { haptics } from '../../utils/haptics';
import { closeSheet,getSceneTab,openSceneTab,openSheetId,useOpenSheet } from '../studio/panelStore';

import { EraserMode,readEraserMode,ERASER_MODE_EVENT } from '../../core/eraserMode';
import { AppIcon } from '../common/AppIcon';
import { EraseBookPanel } from './EraseBookPanel';

export interface ProRailProps {
  theme?: 'light' | 'dark';
  tool?: ToolType;
  setTool?: (tool: ToolType) => void;
  isModalActive?: boolean;
  onUndo?: () => void;
  onRedo?: () => void;
  canUndo?: boolean;
  canRedo?: boolean;
  /** Quiet layout only: render just the top-right tools or just the Undo/Redo pair (default: both). */
  quietPart?: 'tools' | 'history' | 'pen' | 'all' | 'placed';
  /** quietPart 'placed' (layout-studio layout): the buttons by name, placed by the caller. */
  renderPlaced?: (buttons: Record<'draw' | 'erase' | 'select' | 'undo' | 'redo' | 'mirror' | 'add' | 'scene' | 'light' | 'look', React.ReactNode>) => React.ReactNode;
  brushSettings?: BrushSettings;
  setBrushSettings?: React.Dispatch<React.SetStateAction<BrushSettings>>;
  /** Kept for callers; Reference pictures now open from the Add panel. */
  onOpenClipboard?: () => void;
  /** Quiet layout: the 3D Guide (Bend Path) button, first in the top-right row. */
  onOpenBentGuide?: () => void;
  /** Select's twin: tap Select again to switch between Tap and Lasso. */
  selectionMode?: 'pointer' | 'lasso' | 'unpick';
  onSelectSelectionMode?: (mode: 'pointer' | 'lasso' | 'unpick') => void;
}

/**
 * The five always-visible actions: Draw, Erase, Select, then Undo, Redo.
 * Tablet and desktop: a labelled column on the left. Phone: a strip under the header.
 * New layout (data-layout=quiet): tool groups top right (Draw/Erase/Select, Guide/Mirror/Assist, Layers)
 * and Undo/Redo in their own small island.
 */
export const ProRail: React.FC<ProRailProps> = ({
  theme = 'dark',
  tool,
  setTool,
  isModalActive = false,
  onUndo,
  onRedo,
  canUndo = false,
  canRedo = false,
  quietPart = 'all',
  brushSettings,
  setBrushSettings,
  selectionMode = 'pointer',
  onSelectSelectionMode,
  renderPlaced,
}) => {
  const openSheet = useOpenSheet();
  
  const closeColorStudio = () => window.dispatchEvent(new Event('remix3d:close-color-studio'));

  const [eraserMode, setEraserModeState] = useState<EraserMode>(readEraserMode);
  useEffect(() => {
    const sync = () => setEraserModeState(readEraserMode());
    window.addEventListener(ERASER_MODE_EVENT, sync);
    window.addEventListener('storage', sync);
    return () => { window.removeEventListener(ERASER_MODE_EVENT, sync); window.removeEventListener('storage', sync); };
  }, []);
  const isCutout = brushSettings?.materialType === 'cutout' && tool === 'brush';
  const isErase = tool === 'eraser' || isCutout;
  const isDraw = !isErase && (tool === 'brush' || tool === 'free_brush' || tool === 'eyedropper' || tool === 'brush_picker');
  const isSelect = openSheet === 'select' || tool === 'select' || tool === 'pointer';

  const shapeOn = brushSettings?.shapeRecognition === true;
  const eraseWhole = !isCutout && eraserMode === 'whole';
  const lassoOn = isSelect && selectionMode === 'lasso';
  const unpickOn = isSelect && selectionMode === 'unpick';

  // Press and hold (about half a second) runs the long-press action; a short tap runs the tap action.
  const holdTimer = React.useRef<number | null>(null);
  const held = React.useRef(false);
  const press = (onTap: () => void, onHold: () => void) => ({
    onPointerDown: () => {
      held.current = false;
      if (holdTimer.current) window.clearTimeout(holdTimer.current);
      holdTimer.current = window.setTimeout(() => {
        holdTimer.current = null;
        held.current = true;
        haptics.trigger('medium');
        onHold();
      }, 480);
    },
    onPointerUp: () => { if (holdTimer.current) { window.clearTimeout(holdTimer.current); holdTimer.current = null; } },
    onPointerLeave: () => { if (holdTimer.current) { window.clearTimeout(holdTimer.current); holdTimer.current = null; } },
    onPointerCancel: () => { if (holdTimer.current) { window.clearTimeout(holdTimer.current); holdTimer.current = null; } },
    onContextMenu: (e: React.MouseEvent) => e.preventDefault(),
    onClick: () => {
      if (held.current) { held.current = false; return; }
      haptics.trigger('light');
      onTap();
    },
  });

  // Leaving Cutout puts the brush back on a plain flat paint look.
  const leaveCutout = () => {
    if (brushSettings?.materialType === 'cutout') setBrushSettings?.(prev => ({ ...prev, materialType: 'shadeless', activeLookName: 'Flat Paint', shaderEffect: undefined, customShader: undefined, matcapUrl: undefined, matcapTexture: undefined, previewUrl: undefined }));
  };

  const drawBtn = (
    <button
      type="button"
      data-pro-rail-button="true"
      data-testid="tool-draw"
      data-active={isDraw && !isSelect ? 'true' : 'false'}
      data-twin={shapeOn ? 'shape' : 'draw'}
      aria-pressed={isDraw && !isSelect}
      data-bar-role="tool"
      aria-expanded={openSheet === 'shapes'}
      {...press(
        () => {
          closeColorStudio();
          // Placed toolbar (owner 2026-10-31: "you click and it opens to the side"): a tap picks Draw and opens
          // Line help beside it, like Erase; a tap while Line help is open closes it.
          if (quietPart === 'placed') {
            if (openSheet === 'shapes') { closeSheet(); return; }
            if (!isDraw || isSelect) { leaveCutout(); setTool?.('brush'); }
            openSheetId('shapes');
            return;
          }
          if (isDraw && !isSelect) {
            // Second tap on Draw = its twin, Shape (rough strokes snap to clean lines and shapes).
            setBrushSettings?.(prev => ({ ...prev, shapeRecognition: !prev.shapeRecognition }));
          } else {
            leaveCutout();
            setTool?.('brush');
          }
          // Switching tools closes whatever menu is open, so no button stays lit.
          if (openSheet) closeSheet();
        },
        () => {
          closeColorStudio();
          if (!isDraw || isSelect) { leaveCutout(); setTool?.('brush'); }
          openSheetId('shapes'); // Line help
        },
      )}
      className="zd-btn zd-rail-btn"
      aria-label={shapeOn ? 'Draw: Shape on' : 'Draw'}
      title={shapeOn ? 'Shape is on: rough lines and circles snap clean. Tap Draw to turn off. Hold for the Draw menu.' : 'Draw. Tap again for Shape (snaps rough lines clean). Hold for the Draw menu.'}
    >
      {(<AppIcon name="pen" />)}
      <span className="zd-label">{shapeOn ? 'Shape' : 'Draw'}</span>
    </button>
  );

  const eraseBtn = (
    <button
      type="button"
      data-pro-rail-button="true"
      data-testid="tool-erase"
      data-active={isErase ? 'true' : 'false'}
      data-twin={isCutout ? 'cutout' : eraseWhole ? 'whole' : 'part'}
      aria-pressed={isErase}
      data-bar-role="tool"
      aria-expanded={openSheet === 'erase'}
      {...press(
        () => {
          closeColorStudio();
          // Tap = pick Erase and show its choices (Whole line / Part of a line / Cutout brush); tap again closes them.
          if (openSheet === 'erase') { closeSheet(); return; }
          if (!isErase) setTool?.('eraser');
          openSheetId('erase');
        },
        () => {
          closeColorStudio();
          if (!isErase) setTool?.('eraser');
          openSheetId('erase'); // Part of a line / Whole line / Cutout
        },
      )}
      className="zd-btn zd-rail-btn"
      aria-label={isCutout ? 'Erase: Cutout' : eraseWhole ? 'Erase: Whole line' : 'Erase: Part of a line'}
      title="Erase. Tap for options."
    >
      {(<AppIcon name="erase" />)}
      <span className="zd-label">{isCutout ? 'Cutout' : isErase && eraseWhole ? 'Whole' : 'Erase'}</span>
    </button>
  );

  const selectBtn = (
    <button
      type="button"
      data-pro-rail-button="true"
      data-testid="tool-select"
      data-active={isSelect ? 'true' : 'false'}
      data-twin={unpickOn ? 'deselect' : lassoOn ? 'lasso' : 'tap'}
      aria-pressed={isSelect}
      data-bar-role="tool"
      aria-expanded={openSheet === 'select'}
      {...press(
        () => {
          closeColorStudio();
          // Placed toolbar: a tap picks Select and opens its menu; a tap while the menu is open closes it.
          if (quietPart === 'placed') {
            if (openSheet === 'select') { closeSheet(); return; }
            setTool?.('select');
            openSheetId('select');
            return;
          }
          if (isSelect) {
            // Second tap on Select = Deselect (drag over picked lines to let go of them); another tap goes back to Select.
            onSelectSelectionMode?.(selectionMode === 'unpick' ? 'pointer' : 'unpick');
            setTool?.('select');
          } else {
            setTool?.('select');
            openSheetId('select');
          }
        },
        () => {
          closeColorStudio();
          if (!isSelect) setTool?.('select');
          if (openSheet === 'select') closeSheet(); else openSheetId('select'); // what can be picked
        },
      )}
      className="zd-btn zd-rail-btn"
      aria-label={unpickOn ? 'Select: Deselect' : lassoOn ? 'Select: Lasso' : 'Select'}
      title="Select. Tap again to Deselect (drag over picked lines). Hold for the Select menu, where Lasso is."
    >
      {(<AppIcon name="select" />)}
      <span className="zd-label">{unpickOn ? 'Deselect' : lassoOn ? 'Lasso' : 'Select'}</span>
    </button>
  );

  const undoBtn = onUndo && (
    <button
      type="button"
      data-pro-rail-button="true"
      data-testid="tool-undo"
      onClick={() => {
        haptics.trigger('light');
        onUndo();
      }}
      disabled={!canUndo}
      className="zd-btn zd-rail-btn"
      aria-label="Undo"
      title="Undo (Ctrl+Z)"
    >
      {(<AppIcon name="undo" />)}
      <span className="zd-label">Undo</span>
    </button>
  );

  const redoBtn = onRedo && (
    <button
      type="button"
      data-pro-rail-button="true"
      data-testid="tool-redo"
      onClick={() => {
        haptics.trigger('light');
        onRedo();
      }}
      disabled={!canRedo}
      className="zd-btn zd-rail-btn"
      aria-label="Redo"
      title="Redo (Ctrl+Y)"
    >
      {(<AppIcon name="redo" />)}
      <span className="zd-label">Redo</span>
    </button>
  );

  // Guide, Mirror, Assist and Layers open the same panels the dock and header open today.
  const sheetBtn = (
    id: 'create' | 'deform' | 'shapes' | 'layers',
    testId: string,
    label: string,
    hint: string,
    icon: React.ReactNode,
  ) => {
    // Scene is two sheets that share one tab row (Layers / Pictures / Look, and View).
    const isOpen = openSheet === id && !(id === 'layers' && getSceneTab() === 'scene');
    return (
    <button
      type="button"
      data-pro-rail-button="true"
      data-testid={testId}
      data-shell-trigger="true"
      data-active={isOpen ? 'true' : 'false'}
      aria-pressed={isOpen}
      aria-expanded={isOpen}
      onClick={() => {
        haptics.trigger('light');
        closeColorStudio();
        // Look is its own Tools row now (owner 2026-11-01): from Look, Scene switches to Layers instead of closing.
        if (isOpen) closeSheet();
        else if (id === 'layers') openSceneTab(getSceneTab() === 'scene' ? 'groups' : getSceneTab());
        else openSheetId(id);
      }}
      className="zd-btn zd-rail-btn"
      aria-label={label}
      title={hint}
    >
      {icon}
      <span className="zd-label">{label}</span>
    </button>
    );
  };

  const lightBtn = (
    <button
      type="button"
      data-testid="strip-lights"
      className="zd-btn zd-rail-btn"
      aria-label="Studio Lights"
      title="Studio Lights"
      onClick={() => {
        haptics.trigger('light');
        window.dispatchEvent(new Event('remix3d:close-color-studio'));
        window.dispatchEvent(new Event('remix3d:open-lights'));
      }}
    >
      <Sun size={22} weight="light" className="zd-qlight-sun" aria-hidden="true" />
      <span className="zd-label">Light</span>
    </button>
  );

  // Scene > Look moved into Tools (owner 2026-11-01): opens the Look settings as their own menu.
  const lookOpen = openSheet === 'layers' && getSceneTab() === 'scene';
  const lookBtn = (
    <button
      type="button"
      data-testid="tools-look"
      data-shell-trigger="true"
      data-active={lookOpen ? 'true' : 'false'}
      className="zd-btn zd-rail-btn"
      aria-label="Look"
      title="Look: sky, ground and scene look"
      onClick={() => {
        haptics.trigger('light');
        closeColorStudio();
        if (lookOpen) closeSheet();
        else openSceneTab('scene');
      }}
    >
      <Palette size={22} weight="light" aria-hidden="true" />
      <span className="zd-label">Look</span>
    </button>
  );

  const erasePanel = <EraseBookPanel
    eraserMode={eraserMode}
    isCutout={isCutout}
    onEraserModeChange={setEraserModeState}
    brushSettings={brushSettings}
    setBrushSettings={setBrushSettings}
    setTool={setTool}
  />;

  if (quietPart === 'placed') {
    return (
      <>
        {renderPlaced?.({
          draw: drawBtn,
          erase: eraseBtn,
          select: selectBtn,
          undo: undoBtn,
          redo: redoBtn,
          mirror: sheetBtn('deform', 'tool-mirror', 'Mirror', 'Mirror', <AppIcon name="mirror" />),
          add: sheetBtn('create', 'dock-add', 'Add', 'Add: shapes, models and reference pictures', <AppIcon name="add" />),
          scene: sheetBtn('layers', 'top-layers', 'Layers', 'Layers', <AppIcon name="layers" />),
          light: lightBtn,
          look: lookBtn,
        })}
        {erasePanel}
      </>
    );
  }

    return (
      <>
        {quietPart === 'pen' && (
          <nav aria-label="Pen" data-theme={theme} data-hidden={isModalActive ? 'true' : 'false'} className="zd-qpen">
            {drawBtn}
          </nav>
        )}
        {quietPart !== 'history' && quietPart !== 'pen' && (
        <nav
          aria-label="Drawing tools"
          data-theme={theme}
          data-hidden={isModalActive ? 'true' : 'false'}
          className="zd-qtools"
        >
          <div className="zd-qgroup">
            {/* Feather's Tool Menu starts with Draw (owner 2026-10-28: moved here from the left column). */}
            {drawBtn}
            {eraseBtn}
            {selectBtn}
            {sheetBtn('deform', 'tool-mirror', 'Mirror', 'Mirror', <AppIcon name="mirror" />)}
            {sheetBtn('create', 'dock-add', 'Add', 'Add: shapes, models and reference pictures', <AppIcon name="add" />)}
            {sheetBtn('layers', 'top-layers', 'Layers', 'Layers', <AppIcon name="layers" />)}
            {lightBtn}
          </div>
        </nav>
        )}
        {(quietPart === 'tools' || quietPart === 'all') && erasePanel}
        {quietPart !== 'tools' && quietPart !== 'pen' && (undoBtn || redoBtn) && (
          <nav
            aria-label="History"
            data-theme={theme}
            data-hidden={isModalActive ? 'true' : 'false'}
            className="zd-qhistory"
          >
            {undoBtn}
            {redoBtn}
          </nav>
        )}
      </>
    );
};
