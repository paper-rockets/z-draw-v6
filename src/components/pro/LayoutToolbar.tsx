import { LightEditorBookPanel } from './LightEditorBookPanel';
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { isSheet } from '../../core/sheets';
import { Eye, Menu as MenuIcon, Save } from 'lucide-react';
import { haptics } from '../../utils/haptics';
import { BrushSettings, ToolType, TransformTargetScope } from '../../types';
import { AppIcon } from '../common/AppIcon';
import { closeSheet, getSceneTab, openSceneTab, toggleSheet, useOpenSheet } from '../studio/panelStore';
import { BrickMenu } from './BrickMenu';
import { MENU_BOOK } from '../menuKit/book';
import { SheetLookBox, type BottomDockProps } from './BottomDock';
import { DockPanels } from './DockPanels';
import { usePlacement } from './usePlacement';
import { renderExtraBrick } from './layoutExtraBricks';
import type { StudioEngine } from '../../core/studioEngine';
import { displayBrushSize, worldSizeFromDisplay } from '../../shell/brushSize';
import { ProRail, ProRailProps } from './ProRail';
import { AppLayout, pickScreen, placeBars, isPlaced } from './appLayout';
import { LAYOUT_SLOT_EVENT, saveIntoActiveSlot, readMovedBars, writeMovedBars } from '../../shell/savedLayouts';
import { EditorIcon, hasEditorIcon } from './editorIcons';
import { LiveValueIcon } from './LiveValueIcon';
import { brushLookPicture } from '../../presets/brushLookPicture';
import { applyBarWords } from '../../shell/barWords';
import { useHoldDragStep } from './useHoldDragStep';
import { BRUSH_MENU_IDS } from './PaintButtons';
import { applyPaperRocketsBrush, stepPaperRocketsBrush } from '../../presets/paperrocketsBrushes';
import { BAR_SIZE_EVENT, barFactor } from '../../shell/appSize';
import './layoutToolbar.css';

applyBarWords();

export type LayoutToolbarProps = Omit<ProRailProps, 'quietPart' | 'renderPlaced'>
  & Pick<BottomDockProps, 'activeGuide' | 'targetScope' | 'onSelectTargetScope' | 'showPlane' | 'onTogglePlane' | 'fingerDraw' | 'onToggleFingerDraw' | 'isStylusDetected'
    | 'canvasAppearance' | 'onCanvasAppearanceChange' | 'canvasWidth' | 'canvasHeight' | 'onCanvasSizeChange' | 'canvasOpacity' | 'onCanvasTransparencyChange' | 'canvasFormat' | 'onCanvasFormatChange' | 'canvasColor' | 'onCanvasColorChange'> & {
  layout: AppLayout;
  engine?: StudioEngine | null;
  autoSelect?: boolean;
  onOpenColorStudio?: () => void;
  isColorStudioOpen?: boolean;
};

/** Gives each toolbar brick's control its menu-book identity (toolbar-bars.<side>-toolbar-bricks.<brick key>). */
const stampBookIds = (nav: HTMLElement | null, side: 'left' | 'right') => {
  if (!nav) return;
  const keys = Array.from(nav.querySelectorAll('.zd-applayout-brick')).map((b) => b.getAttribute('data-key'));
  const history = keys.length > 0 && keys.every((k) => k === 'undo' || k === 'redo');
  const group = `toolbar-bars.${history ? 'history' : side}-toolbar-bricks`;
  nav.setAttribute('data-book-id', group);
  nav.querySelectorAll<HTMLElement>('.zd-applayout-brick').forEach((brick) => {
    const key = brick.getAttribute('data-key');
    const control = brick.querySelector<HTMLElement>('button,input,[role="slider"]');
    if (!key || !control) return;
    control.setAttribute('data-book-id', `${group}.${key}`);
    control.setAttribute('data-item', group);
    control.setAttribute('data-list-value', key);
    control.setAttribute('data-action', 'layout.brick.activate');
  });
};
const closeColorStudio = () => window.dispatchEvent(new Event('remix3d:close-color-studio'));

// Bricks drawn with the editor's own icon: plain buttons only (Colour keeps its swatch, sliders keep their slider).
const editorIconShown = (brick: { key: string; kind: string; icon?: string }): brick is { key: string; kind: string; icon: string } =>
  brick.kind === 'button' && hasEditorIcon(brick.icon) && brick.key !== 'panel' && brick.key !== 'custom';

/**
 * The main-page toolbar placed from layout-studio/app-layout.json (owner 2026-10-30: only the file's
 * controls show; Tools opens Add, Scene and Light; Mirror is its own brick since 2026-11-01). Buttons are the same ones as the usual toolbar,
 * and each brick opens the panel or runs the command that already exists (layout-studio/MAIN-APP-PLAN.md step 1).
 */
export const LayoutToolbar: React.FC<LayoutToolbarProps> = ({
  layout, engine = null, autoSelect = true, onOpenColorStudio, isColorStudioOpen = false,
  activeGuide = null, targetScope = 'all', onSelectTargetScope, showPlane = false, onTogglePlane,
  fingerDraw = true, onToggleFingerDraw, isStylusDetected = false,
  canvasFormat = 'landscape', onCanvasFormatChange,
  canvasAppearance = 'grid', onCanvasAppearanceChange, canvasColor, onCanvasColorChange, canvasWidth = 2.7, canvasHeight = 3.6, onCanvasSizeChange,
  canvasOpacity = 1, onCanvasTransparencyChange, ...rail
}) => {
  const ref = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  // The one small pop-up open from a brick: the Tools list, the Brush size slider or the sheet's look and size.
  const [popup, setPopup] = useState<'tools' | 'brushsize' | 'sheetlook-onsheet' | 'sheetlook-sheet' | 'placepick' | null>(null);
  const toolsOpen = popup === 'tools';
  const toolsMenu = MENU_BOOK.getState('tools-list')!;
  const openSheet = useOpenSheet();
  const { tool, setTool, brushSettings, setBrushSettings, isModalActive = false, theme = 'dark' } = rail;

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => setSize(prev => (prev.width === el.clientWidth && prev.height === el.clientHeight
      ? prev : { width: el.clientWidth, height: el.clientHeight }));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // The pop-up closes on a tap anywhere else, Escape, or when a menu opens.
  useEffect(() => {
    if (!popup) return;
    const onDown = (event: PointerEvent) => {
      const target=event.target instanceof Element?event.target:null;
      if(target?.closest(`[data-layout-pop="${popup}"]`))return;
      // SheetTurnRing is portaled to document.body; keep the Sheet book mounted while it is dragged.
      if(popup.startsWith('sheetlook-')&&target?.closest('.zd-sheet-ring'))return;
      setPopup(null);
    };
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') setPopup(null); };
    window.addEventListener('pointerdown', onDown, true);
    window.addEventListener('keydown', onKey);
    return () => { window.removeEventListener('pointerdown', onDown, true); window.removeEventListener('keydown', onKey); };
  }, [popup]);
  useEffect(() => { if (openSheet) setPopup(null); }, [openSheet]);

  const settings = brushSettings || ({ color: '#000000', size: 0.03, opacity: 1, profile: 'tube' } as BrushSettings);
  const colour = settings.color || settings.solidColor || '#000000';
  const lookUrl = brushLookPicture(settings) ?? ((settings.materialType === 'matcap' || settings.materialType === 'animated_fx') ? (settings.previewUrl || settings.matcapUrl) : undefined);
  const sizeValue = displayBrushSize(settings);
  const leaveEraser = () => {
    if (setTool && (tool === 'eraser' || tool === 'select' || tool === 'pointer')) setTool('brush' as ToolType);
  };
  // Colour and size keep Select on while lines are picked, so the change goes to those lines (App.tsx restyles them).
  const linesPicked = () => (tool === 'select' || tool === 'pointer') && (engine?.getSelectedStrokeIds().length ?? 0) > 0;
  const leaveEraserUnlessPicked = () => { if (!linesPicked()) leaveEraser(); };
  // Owner 2026-11-18: with lines picked, choosing a brush in the Brush menu changes those lines and keeps Select on
  // (same as Colour), instead of switching back to drawing.
  const setToolUnlessPicked = setTool ? (next: ToolType) => { if (next === 'brush' && linesPicked()) return; setTool(next); } : undefined;
  // Hold the Brush button, then drag up or down: steps through the tip-shape brushes in the Brush menu (same as PaintButtons).
  const brushFlip = useHoldDragStep((step) => {
    setBrushSettings?.((prev) => applyPaperRocketsBrush(stepPaperRocketsBrush(prev.rocketShape ? prev.brushPresetId : undefined, step, BRUSH_MENU_IDS), prev));
    setTool?.('brush' as ToolType);
  });
  const setLineSize = (value: number) => {
    leaveEraserUnlessPicked();
    setBrushSettings?.(prev => ({ ...prev, size: worldSizeFromDisplay(value, prev) }));
  };

  // Owner 2026-11-20: 'On model' with no model drew nowhere. It is greyed out until a model is in the scene (the sheet is not one).
  const modelCount = () => engine ? engine.modelRoot.children.filter((c) => c !== engine.strokeRoot && c !== engine.cutoutRoot && !isSheet(c) && c.name !== 'DrawingPlaneCanvas').length : 0;
  const [hasModel, setHasModel] = useState(() => modelCount() > 0);
  useEffect(() => {
    const check = () => setHasModel(modelCount() > 0);
    check();
    window.addEventListener('MODELS_CHANGED', check);
    window.addEventListener('MODEL_LOADED', check);
    return () => { window.removeEventListener('MODELS_CHANGED', check); window.removeEventListener('MODEL_LOADED', check); };
  }, [engine]);
  // In air / Sheet / On model: the same choice as the usual bottom bar (BottomDock PlacementChoice).
  const { placement, selectPlacement } = usePlacement({ settings, setBrushSettings, setTool, activeGuide, targetScope: targetScope as TransformTargetScope, onSelectTargetScope });
  const where = {
    air: { pick: () => selectPlacement('space'), on: placement === 'space', icon: 'air', label: 'In air', hint: 'In the air: draw freely in space' },
    onsheet: { pick: () => { onTogglePlane?.(true); selectPlacement('sheet'); }, on: placement === 'sheet' || (placement === 'surface' && showPlane),
      icon: 'sheet', label: 'Sheet', hint: 'Sheet: draw on the drawing sheet' },
    onmodel: { pick: () => { onTogglePlane?.(false); selectPlacement('surface'); }, on: placement === 'surface' && !showPlane,
      icon: 'surface', label: 'On model', hint: 'On model: draw on models' },
  } as const;
  // Owner 2026-11-13: the one "Where you draw" button (Sheet brick with no separate In air / On model bricks) shows the icon of the
  // place picked now, not always the sheet. Editor icon names: air, sheet, on-model.
  const placeNow = where.air.on ? 'air' : where.onmodel.on ? 'onmodel' : 'onsheet';
  const brickIcon = (brick: { key: string; icon: string }): string =>
    brick.key === 'onsheet' && !isPlaced('air') && !isPlaced('onmodel') ? ({ air: 'air', onsheet: 'sheet', onmodel: 'on-model' } as const)[placeNow] : brick.icon;

  // The sheet's look and size box opens beside the brick that was tapped (Sheet, or the Sheet look brick).
  const toggleSheetLook = (from: 'onsheet' | 'sheet') => {
    if (popup === `sheetlook-${from}`) { setPopup(null); return; }
    if (!showPlane || placement !== 'sheet') where.onsheet.pick();
    closeSheet();
    setPopup(`sheetlook-${from}`);
  };
  // Centred over the brick and kept on screen (the box is up to 300 px wide, wider than a phone's bottom bar).
  const sheetLook = (from: 'onsheet' | 'sheet', height: number, openUp: boolean, brickX: number, brickW: number) => {
    if (popup !== `sheetlook-${from}` || !showPlane) return null;
    return <SheetLookBox engine={engine} appearance={canvasAppearance} onAppearanceChange={onCanvasAppearanceChange}
      canvasColor={canvasColor} onCanvasColorChange={onCanvasColorChange}
      width={canvasWidth} height={canvasHeight} onSizeChange={onCanvasSizeChange}
      seeThrough={Math.round((1 - canvasOpacity) * 100)} onSeeThroughChange={onCanvasTransparencyChange}
      onHideSheet={onTogglePlane ? () => onTogglePlane(false) : undefined} canvasFormat={canvasFormat}
      onCanvasFormatChange={onCanvasFormatChange} isStylusDetected={isStylusDetected}
      onClose={() => setPopup(null)} keepOpenOn={`[data-layout-pop="sheetlook-${from}"]`} />;
  };

  // Bar size changed in Settings: place the bars again.
  const [, setBarSizeTick] = useState(0);
  useEffect(() => {
    const again = () => setBarSizeTick((n) => n + 1);
    window.addEventListener(BAR_SIZE_EVENT, again);
    return () => window.removeEventListener(BAR_SIZE_EVENT, again);
  }, []);
  // Bars swiped away (remembered on this device).
  const [awayBars, setAwayBars] = useState<string[]>(() => { try { return JSON.parse(localStorage.getItem('zd.bars.away') || '[]'); } catch { return []; } });
  const swipeStart = useRef<{ x: number; y: number; key: string; swiped: boolean } | null>(null);
  const setBarAway = (key: string, away: boolean) => setAwayBars((old) => {
    const next = away ? Array.from(new Set([...old, key])) : old.filter((k) => k !== key);
    try { localStorage.setItem('zd.bars.away', JSON.stringify(next)); } catch { /* storage unavailable */ }
    window.setTimeout(saveIntoActiveSlot, 0); // the saved layout in use keeps the new state
    return next;
  });
  // Picking a saved layout in Settings changes which bars are away.
  useEffect(() => {
    const reload = () => { try { setAwayBars(JSON.parse(localStorage.getItem('zd.bars.away') || '[]')); } catch { setAwayBars([]); } };
    window.addEventListener(LAYOUT_SLOT_EVENT, reload);
    return () => window.removeEventListener(LAYOUT_SLOT_EVENT, reload);
  }, []);
  // Movable bars (owner 2026-11-01): hold a bar, then drag it; on letting go it snaps to the nearest side edge and the spot is remembered
  // (menus open beside the bar wherever it is). Each saved layout keeps its own.
  const [moved, setMoved] = useState<Record<string, { x: 'left' | 'right'; y: number }>>(readMovedBars);
  const [live, setLive] = useState<{ key: string; left: number; top: number } | null>(null);
  useEffect(() => {
    const reload = () => setMoved(readMovedBars());
    window.addEventListener(LAYOUT_SLOT_EVENT, reload);
    return () => window.removeEventListener(LAYOUT_SLOT_EVENT, reload);
  }, []);
  const placedRaw = size.width > 0 ? placeBars(pickScreen(layout, size.width, size.height), size.width, size.height) : [];
  const bars = (() => {
    // Bars that were not moved stay where the layout put them; a moved bar snaps to its side and steps inward past any bar in its way.
    const out = placedRaw.map((bar) => ({ ...bar }));
    const fixed = out.filter((bar) => !moved[bar.bricks[0].brick.id]);
    const taken = [...fixed];
    out.forEach((bar, i) => {
      const m = moved[bar.bricks[0].brick.id];
      if (!m) return;
      // Owner 2026-11-29 ('stick the edges'): a moved bar snaps flush to the side, like the bars in the layout.
      const top = Math.max(0, Math.min(size.height - bar.height, m.y * size.height));
      let left = m.x === 'left' ? 0 : size.width - bar.width;
      const hit = () => taken.find((o) => o !== bar && top < o.top + o.height + 4 && top + bar.height + 4 > o.top && left < o.left + o.width + 8 && left + bar.width + 8 > o.left);
      for (let guard = 0, o = hit(); o && guard < 4; guard++, o = hit()) left = m.x === 'left' ? o.left + o.width + 10 : o.left - bar.width - 10;
      out[i] = { ...bar, left, top }; taken.push(out[i]);
    });
    return out;
  })();

  return (
    <div ref={ref} className="zd-applayout" style={{ '--zd-bar-k': barFactor() } as React.CSSProperties} data-theme={theme} data-hidden={isModalActive ? 'true' : 'false'} data-testid="app-layout-toolbar">
      <ProRail
        {...rail}
        quietPart="placed"
        renderPlaced={(buttons) => {
          const control = (key: string, height: number, openUp: boolean, alignRight: boolean, brickX: number, brickW: number, column = false): React.ReactNode => {
            switch (key) {
              case 'draw': case 'select':
                return buttons[key];
              case 'erase': case 'undo': case 'redo':
                return buttons[key];
              case 'project':
                return (
                  <button type="button" data-testid="layout-project" data-shell-trigger="true"
                    data-active={openSheet === 'project' ? 'true' : 'false'} aria-expanded={openSheet === 'project'}
                    className="zd-btn zd-rail-btn" aria-label="Main menu" title="Menu"
                    onClick={() => { haptics.trigger('light'); toggleSheet('project'); }}>
                    <MenuIcon strokeWidth={1.35} />
                    <span className="zd-label">Menu</span>
                  </button>
                );
              case 'colour':
                return (
                  <button type="button" data-testid="dock-color" data-active={isColorStudioOpen ? 'true' : 'false'}
                    className="zd-btn zd-rail-btn" aria-label="Colour" title="Colour Studio"
                    onClick={() => {
                      haptics.trigger('light');
                      leaveEraserUnlessPicked();
                      closeSheet();
                      window.dispatchEvent(new Event('remix3d:color-studio-wheel'));
                      onOpenColorStudio?.();
                    }}>
                    <span className="zd-swatch" style={{
                      background: lookUrl ? `url(${lookUrl}) center/cover no-repeat` : colour,
                      boxShadow: settings.materialType === 'glow' ? `0 0 10px ${colour}` : undefined,
                    }} />
                    <span className="zd-label">Colour</span>
                  </button>
                );
              case 'size':
                return (
                  <label className="zd-applayout-size" title={`Line size ${sizeValue}`}>
                    <AppIcon name="size" />
                    <input type="range" min={1} max={100} step={1} value={sizeValue} data-testid="layout-size"
                      aria-label="Line size" onChange={(event) => setLineSize(Number(event.target.value))} />
                    <span className="zd-applayout-num" aria-hidden="true">{sizeValue}</span>
                  </label>
                );
              case 'brushsize':
                // The same size control as Size, as a small pop-up beside the button.
                return (
                  <div className="zd-applayout-tools" data-layout-pop="brushsize">
                    <button type="button" data-testid="layout-brushsize" data-shell-trigger="true" className="zd-btn zd-rail-btn zd-applayout-valbtn"
                      data-active={openSheet === 'size' ? 'true' : 'false'} aria-expanded={openSheet === 'size'}
                      aria-label={`Brush size ${sizeValue}`} title={`Brush size ${sizeValue}`}
                      onClick={() => { haptics.trigger('light'); closeColorStudio();setPopup(null);toggleSheet('size'); }}>
                      <AppIcon name="size" />
                      <span className="zd-label">Brush size</span>
                    </button>
                  </div>
                );
              case 'brush':
                // The full Brush panel (DockPanels, mounted below), as the usual left column opens it.
                return (
                  <button type="button" data-testid="layout-brush" data-shell-trigger="true"
                    data-active={openSheet === 'brushes' ? 'true' : 'false'} aria-expanded={openSheet === 'brushes'}
                    {...(setBrushSettings ? brushFlip : {})}
                    className="zd-btn zd-rail-btn" aria-label="Brush" title="Brush"
                    onClick={() => { haptics.trigger('light'); closeColorStudio(); leaveEraserUnlessPicked(); toggleSheet('brushes'); }}>
                    <AppIcon name="brush-shape" />
                    <span className="zd-label">Brush</span>
                  </button>
                );
              case 'air': case 'onsheet': case 'onmodel': {
                // Owner 2026-11-01 (Sketchbook layout): with no separate In air / On model buttons, the one drawing-place button shows the
                // current place and opens a small row to choose In air, Sheet or On model (tap Sheet again for its look and size).
                if (key === 'onsheet' && !isPlaced('air') && !isPlaced('onmodel')) {
                  const now = where.air.on ? 'air' : where.onmodel.on ? 'onmodel' : 'onsheet';
                  const open = popup === 'placepick';
                  const placeMenu = MENU_BOOK.getState('drawing-place-pop-up', { drawingPlace: now, hasModel })!;
                  return (
                    <div className="zd-applayout-tools" data-layout-pop={open ? 'placepick' : 'sheetlook-onsheet'}>
                      <button type="button" data-testid="layout-place" data-place={now} aria-pressed={true} aria-expanded={open}
                        className="zd-btn zd-rail-btn zd-applayout-setting" aria-label={`Draw ${where[now].label.toLowerCase()}: change where you draw`} title="Where you draw: in air, on the sheet, or on a model"
                        onClick={() => { haptics.trigger('light'); closeColorStudio(); if (!open) closeSheet(); setPopup(open ? null : 'placepick'); }}>
                        <AppIcon name={where[now].icon} />
                        <span className="zd-label">{where[now].label}</span>
                      </button>
                      {open && (
                        <BrickMenu menu={placeMenu} onClose={() => setPopup(null)} onNavigate={() => undefined}
                          onAction={(_action, value) => {
                            haptics.trigger('light');
                            const k = value as 'air' | 'onsheet' | 'onmodel';
                            if (k === 'onsheet' && where.onsheet.on) { setPopup(null); toggleSheetLook('onsheet'); } else { where[k].pick(); setPopup(null); }
                          }} />
                      )}
                      {sheetLook('onsheet', height, openUp, brickX, brickW)}
                    </div>
                  );
                }
                const w = where[key];
                const pick = (
                  <button type="button" data-testid={`layout-${key}`} aria-pressed={w.on} className="zd-btn zd-rail-btn zd-applayout-setting"
                    aria-label={w.label} title={key === 'onsheet' ? 'Sheet: draw on the drawing sheet; shows its look and size' : w.hint}
                    aria-expanded={key === 'onsheet' ? popup === 'sheetlook-onsheet' : undefined}
                    onClick={() => { closeColorStudio(); if (key === 'onsheet') toggleSheetLook('onsheet'); else w.pick(); }}>
                    <AppIcon name={w.icon} />
                    <span className="zd-label">{w.label}</span>
                  </button>
                );
                if (key !== 'onsheet') return pick;
                return (
                  <div className="zd-applayout-tools" data-layout-pop="sheetlook-onsheet">
                    {pick}{sheetLook('onsheet', height, openUp, brickX, brickW)}
                  </div>
                );
              }
              case 'sheet':
                // The sheet's look and size (same box as Sheet options).
                return (
                  <div className="zd-applayout-tools" data-layout-pop="sheetlook-sheet">
                    <button type="button" data-testid="layout-sheet" className="zd-btn zd-rail-btn"
                      data-active={popup === 'sheetlook-sheet' ? 'true' : 'false'} aria-expanded={popup === 'sheetlook-sheet'}
                      aria-label="Sheet look and size" title="Sheet look and size"
                      onClick={() => { haptics.trigger('light'); closeColorStudio(); toggleSheetLook('sheet'); }}>
                      <AppIcon name="sheet" />
                      <span className="zd-label">Sheet</span>
                    </button>
                    {sheetLook('sheet', height, openUp, brickX, brickW)}
                  </div>
                );
              case 'save':
                // Owner 2026-11-01 (group 7): Save is in the Project menu now; an old layout's Save brick draws nothing.
                return null;
              case 'view':
                return (
                  <button type="button" data-testid="layout-view" data-shell-trigger="true"
                    data-active={openSheet === 'camera' ? 'true' : 'false'} aria-expanded={openSheet === 'camera'}
                    className="zd-btn zd-rail-btn" aria-label="View" title="View"
                    onClick={() => { haptics.trigger('light'); closeColorStudio(); toggleSheet('camera'); }}>
                    <Eye strokeWidth={1.6} />
                    <span className="zd-label">View</span>
                  </button>
                );
              case 'scene': case 'add': case 'mirror':
                return buttons[key];
              case 'tools':
                return (
                  <div className="zd-applayout-tools" data-layout-tools="true" data-layout-pop="tools">
                    <button type="button" data-testid="layout-tools" className="zd-btn zd-rail-btn"
                      data-active={toolsOpen ? 'true' : 'false'} aria-expanded={toolsOpen}
                      aria-label="Tools" title="Tools: Light, Look"
                      onClick={() => { haptics.trigger('light'); closeColorStudio(); closeSheet(); setPopup(open => (open === 'tools' ? null : 'tools')); }}>
                      <AppIcon name="menu" />
                      <span className="zd-label">Tools</span>
                    </button>
                    {toolsOpen && (
                      <BrickMenu menu={toolsMenu} testId="layout-tools-list" closeTestId="layout-tools-close" onClose={() => setPopup(null)}
                        onAction={() => undefined}
                        onNavigate={(go) => {
                          haptics.trigger('light');
                          setPopup(null);
                          window.dispatchEvent(new Event('remix3d:close-color-studio'));
                          if (go === 'tools-studio-lights') window.dispatchEvent(new Event('remix3d:open-lights'));
                          else if (getSceneTab() === 'scene' && openSheet === 'layers') closeSheet();
                          else openSceneTab('scene');
                        }} />
                    )}
                  </div>
                );
              case 'panel': case 'custom':
                // Backing panel: only the bar's own shape. New button: nothing until the owner says what it does.
                return null;
              default:
                return renderExtraBrick(key, { settings, setBrushSettings, engine, targetScope: targetScope as TransformTargetScope, onSelectTargetScope, autoSelect });
            }
          };
          return bars.map((bar) => {
            // Swipe to hide (owner 2026-11-01, Sketchbook layout): a bar at the left or right edge slides off when swiped toward that edge;
            // a small tab stays at the edge, tap it or swipe back to bring the bar back.
            const barKey = bar.bricks[0].brick.id;
            const edge: 'left' | 'right' | null = bar.left <= 40 ? 'left' : (bar.left + bar.width >= size.width - 40 ? 'right' : null);
            const away = !!edge && awayBars.includes(barKey);
            const slide = edge === 'left' ? -(bar.left + bar.width + 12) : (size.width - bar.left + 12);
            // Owner 2026-11-29 ('stick the edges'): a side of the bar that touches the screen edge shows no border and has square
            // corners (data-flush, layoutToolbar.css). The 1 px border stays (see-through there), so the buttons stay centred;
            // it is counted below so the bar does not run off the screen.
            const free = live?.key !== barKey;
            const flush = {
              left: free && bar.left <= 1, right: free && bar.left + bar.width >= size.width - 1,
              top: free && bar.top <= 1, bottom: free && bar.top + bar.height >= size.height - 1,
            };
            const atX = flush.left ? 0 : flush.right ? size.width - bar.width - 2 : bar.left;
            const atY = flush.top ? 0 : flush.bottom ? size.height - bar.height - 2 : bar.top;
            return (
            <React.Fragment key={barKey}>
            <nav className="zd-applayout-bar" aria-label="Toolbar" ref={(el) => stampBookIds(el, bar.left + bar.width / 2 < size.width / 2 ? 'left' : 'right')}
              data-book-kind="list" data-action="layout.brick.activate"
              data-flush={Object.entries(flush).filter(([, on]) => on).map(([side]) => side).join(' ') || undefined}
              data-edge={edge ?? undefined} data-away={away ? 'true' : undefined} data-moving={live?.key === barKey ? 'true' : undefined}
              onPointerDown={(e) => {
                if ((e.target as Element).closest('input,select,textarea,[role="slider"]')) return;
                const st = { x: e.clientX, y: e.clientY, key: barKey, swiped: false, moving: false }; swipeStart.current = st;
                let lastLeft = bar.left, lastTop = bar.top;
                // Hold still for a moment: the bar can then be dragged (moving).
                const timer = window.setTimeout(() => { st.moving = true; st.swiped = true; haptics.trigger('medium'); setLive({ key: barKey, left: lastLeft, top: lastTop }); }, 450);
                // Listen on the window: the finger leaves the bar while swiping or moving.
                const move = (ev: PointerEvent) => {
                  const dx = ev.clientX - st.x, dy = ev.clientY - st.y;
                  if (st.moving) {
                    lastLeft = Math.max(0, Math.min(size.width - bar.width, bar.left + dx)); lastTop = Math.max(0, Math.min(size.height - bar.height, bar.top + dy));
                    setLive({ key: barKey, left: lastLeft, top: lastTop }); return;
                  }
                  if (Math.hypot(dx, dy) > 12) window.clearTimeout(timer);
                  if (st.swiped || !edge) return;
                  if (Math.abs(dx) > ((edge === 'left' ? flush.left : flush.right) ? 20 : 40) && Math.abs(dx) > Math.abs(dy) * 1.5 && (edge === 'left' ? dx < 0 : dx > 0)) { st.swiped = true; setBarAway(barKey, true); }
                };
                const up = () => {
                  window.clearTimeout(timer);
                  window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up);
                  if (st.moving) {
                    const next = { ...readMovedBars(), [barKey]: { x: (lastLeft + bar.width / 2 < size.width / 2 ? 'left' : 'right') as 'left' | 'right', y: lastTop / size.height } };
                    writeMovedBars(next); setMoved(next); setLive(null); window.setTimeout(saveIntoActiveSlot, 0);
                  }
                  window.setTimeout(() => { if (swipeStart.current === st) swipeStart.current = null; }, 0);
                };
                window.addEventListener('pointermove', move); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up);
              }}
              onClickCapture={(e) => { if (swipeStart.current?.swiped) { e.stopPropagation(); e.preventDefault(); } }}
              style={{ left: live?.key === barKey ? live.left : flush.right ? undefined : atX, top: live?.key === barKey ? live.top : flush.bottom ? undefined : atY,
                // Owner 2026-11-30 ('a pixel or 2 spacing under'): hang from the edge itself, so a rounded screen size leaves no line.
                right: flush.right ? 0 : undefined, bottom: flush.bottom ? 0 : undefined, width: bar.width, height: bar.height, borderRadius: bar.radius,
                transform: away ? `translateX(${slide}px)` : undefined, pointerEvents: away ? 'none' : undefined }}>
              {bar.bricks.map(({ brick, left, top, width, height }) => (
                <div key={brick.id} className="zd-applayout-brick" data-key={brick.key}
                  data-editor-icon={editorIconShown(brick) ? 'true' : undefined}
                  style={{ left, top, width, height, '--zd-brick-r': `${(brick.radius ?? 10) * (height / brick.h)}px` } as React.CSSProperties}>
                  {control(brick.key, height, bar.top + bar.height / 2 > size.height / 2, bar.left + bar.width / 2 > size.width / 2, bar.left + left, width, bar.height > bar.width * 1.5)}
                  {/* The editor's own icon for this brick, 72% of the brick like the editor (the button's own icon is hidden).
                      Owner 2026-11-19 ('less space, more compact'): buttons 70 -> 60 px in app-layout.json and the icon share
                      53% -> 72%, so the icons keep their size and the empty space round them goes. */}
                  {/* Owner 2026-11-19 ('remove the numbers; make it auto adjust'): Brush size and Opacity show no number;
                      their icons show the value (the dot grows with the size, the half fill fades with the opacity). */}
                  {(brick.key === 'brushsize' || brick.key === 'opacity') && editorIconShown(brick) ? (
                    <LiveValueIcon name={brickIcon(brick)} kind={brick.key} value={brick.key === 'brushsize' ? sizeValue : Math.round((settings.opacity ?? 1) * 100)}
                      style={{ width: Math.min(width, height) * 0.72, height: Math.min(width, height) * 0.72 }} />
                  ) : editorIconShown(brick) && <EditorIcon name={brickIcon(brick)} className="zd-applayout-icon"
                    style={{ width: Math.min(width, height) * 0.72, height: Math.min(width, height) * 0.72 }} />}
                </div>
              ))}
            </nav>
            {away && edge && (
              <button type="button" className="zd-applayout-tab" data-edge={edge} aria-label="Show the toolbar"
                data-book-id="toolbar-swipe-tab.show-toolbar" data-book-kind="button" data-action="layout.toolbar.restore"
                style={{ top: bar.top + bar.height / 2 - 36, [edge]: 0 }}
                onClick={() => setBarAway(barKey, false)}
                onPointerDown={(e) => { swipeStart.current = { x: e.clientX, y: e.clientY, key: barKey, swiped: false }; }}
                onPointerMove={(e) => { const st = swipeStart.current; if (!st || st.key !== barKey) return; const dx = e.clientX - st.x; if (edge === 'left' ? dx > 30 : dx < -30) { swipeStart.current = null; setBarAway(barKey, false); } }}>
                <span aria-hidden="true" />
              </button>
            )}
            </React.Fragment>
            );
          });
        }}
      />
      <DockPanels tool={tool} setTool={setToolUnlessPicked} settings={settings} setBrushSettings={setBrushSettings} engine={engine}
        activeGuide={activeGuide} targetScope={targetScope} onSelectTargetScope={onSelectTargetScope}
        fingerDraw={fingerDraw} onToggleFingerDraw={onToggleFingerDraw} isStylusDetected={isStylusDetected} />
      {/* Tap a light's dot in the scene: its editor (owner 2026-11-14). */}
      <LightEditorBookPanel getEngine={() => engine} />
    </div>
  );
};
