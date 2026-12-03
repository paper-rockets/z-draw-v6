import React from 'react';
import { createPortal } from 'react-dom';
import { haptics } from '../../utils/haptics';
import { StudioEngine } from '../../core/studioEngine';
import { GUIDES_CHANGED_EVENT } from '../../core/guideShapes';
import { ActiveGuideReference, ToolType, TransformTargetScope } from '../../types';
import { MENU_BOOK } from '../menuKit/book';
import { BookMenuItems, type BookMenuItem, type ResolvedBookMenu } from '../menuKit/BookMenuItems';
import { MenuStrip } from '../menuKit/MenuStrip';
import { MenuFrame } from '../menuKit/MenuFrame';

export interface GuideControlBarProps {
  activeGuide: ActiveGuideReference | null;
  engine: StudioEngine | null;
  targetScope: TransformTargetScope;
  onSelectTargetScope: (scope: TransformTargetScope) => void;
  isGizmoActive: boolean;
  onToggleGizmo: () => void;
  onOpenBentGuide: () => void;
  onOpenScaffolding: () => void;
  setTool: (tool: ToolType) => void;
  onGuideDone?: () => void;
  theme?: 'light' | 'dark';
}

const initialBar = MENU_BOOK.getState('guide-bar');
const initialScaffold = MENU_BOOK.getState('guide-options-scaffold');
const initialBent = MENU_BOOK.getState('guide-options-bent');
if (!initialBar || !initialScaffold || !initialBent) throw new Error('GuideControlBar: guide book states are missing.');

export const GuideControlBar: React.FC<GuideControlBarProps> = (props) => {
  // Owner 2026-11-21: the handles show as soon as a guide is picked (App sets the guide scope), so no Move handles button here.
  const { activeGuide, engine, setTool, onGuideDone, theme = 'dark' } = props;
  const [isDrawingOnGuide, setIsDrawingOnGuide] = React.useState(false);
  const [optionsOpen, setOptionsOpen] = React.useState(false);
  const [, refresh] = React.useReducer((n: number) => n + 1, 0);
  const barRef = React.useRef<HTMLElement | null>(null);
  const optionsRef = React.useRef<HTMLElement | null>(null);
  const anchorRef = React.useRef<DOMRect | null>(null);

  React.useEffect(() => { setIsDrawingOnGuide(false); setOptionsOpen(false); }, [activeGuide?.id]);
  React.useEffect(() => {
    window.addEventListener(GUIDES_CHANGED_EVENT, refresh);
    return () => window.removeEventListener(GUIDES_CHANGED_EVENT, refresh);
  }, []);
  // Owner 2026-11-21 ('can't close menu by tapping in air'): a Select tap on empty space (Viewport sends ZD_AIR_TAP) closes
  // Options first; next it finishes a new guide (same as the old Done: draw on it) or lets go of a guide already placed.
  const airTapRef = React.useRef<() => boolean>(() => false);
  React.useEffect(() => {
    const onAirTap = (e: Event) => {
      const detail = (e as CustomEvent<{ handled: boolean }>).detail;
      if (detail && !detail.handled && airTapRef.current()) detail.handled = true;
    };
    window.addEventListener('ZD_AIR_TAP', onAirTap);
    return () => window.removeEventListener('ZD_AIR_TAP', onAirTap);
  }, []);

  const scaffold = activeGuide?.type === 'scaffold' && engine ? engine.guideController.getScaffoldGuide(activeGuide.id) : null;
  const isScaffold = activeGuide?.type === 'scaffold';
  const primitive = scaffold?.recipe?.kind === 'primitive' ? scaffold.recipe : null;
  const bent = activeGuide?.type === 'bent' && engine ? engine.getBentGuides().find((guide) => guide.id === activeGuide.id) : null;
  const currentOpacity = scaffold?.opacity ?? bent?.opacity ?? 0.5;
  const guideName = activeGuide?.name ?? '';
  const guideType = activeGuide?.type ?? 'scaffold';
  const guideShape = bent ? 'bent' : primitive ? 'primitive' : 'scaffold';
  const values = {
    'guide.name': guideName, 'guide.type': guideType, 'guide.shape': guideShape,
    'guide-opacity': Math.round(currentOpacity * 100), 'guide-segments': primitive?.segments ?? 8,
    'guide-profile': bent?.profileCurve ?? 'ribbon', 'guide-width': bent ? Math.round(bent.width * 100) : 35,
    'guide-tightness': Math.round((bent?.tension ?? 0.5) * 100), 'guide-density': bent?.divisions ?? 64, 'guide-twist': bent?.twist ?? 0,
  };
  const resolved = optionsOpen
    ? MENU_BOOK.getState(bent ? 'guide-options-bent' : 'guide-options-scaffold', values) ?? (bent ? initialBent : initialScaffold)
    : MENU_BOOK.getState('guide-bar', values) ?? initialBar;

  React.useLayoutEffect(() => {
    const panel = optionsRef.current;
    const anchor = anchorRef.current;
    if (!optionsOpen || !panel || !anchor) return;
    const place = () => {
      const rect = panel.getBoundingClientRect();
      const gap = 16;
      const left = Math.max(8, Math.min(anchor.left, window.innerWidth - rect.width - 8));
      const top = Math.max(8, Math.min(anchor.top - rect.height - gap, window.innerHeight - rect.height - 8));
      panel.style.left = `${left}px`;
      panel.style.top = `${top}px`;
    };
    place();
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(place) : undefined;
    observer?.observe(panel);
    window.addEventListener('resize', place);
    return () => { observer?.disconnect(); window.removeEventListener('resize', place); };
  }, [optionsOpen, resolved]);

  if (!activeGuide || !engine) {
    airTapRef.current = () => false;
    return null;
  }

  const getFreshScaffold = () => engine.guideController.getScaffoldGuide(activeGuide.id);
  const updateOpacity = (percent: number) => {
    const value = Math.max(0, Math.min(1, percent / 100));
    if (isScaffold) engine.guideController.setGuideOpacity(activeGuide.id, value);
    else engine.updateBentGuideParameters(activeGuide.id, { opacity: value });
    refresh();
  };
  const removeGuide = () => {
    if (isScaffold) engine.guideController.closeGuide(activeGuide.id);
    else engine.removeActiveGuide();
    setOptionsOpen(false);
    refresh();
  };
  const saveGuide = () => {
    if (isScaffold) engine.guideController.saveGuide(activeGuide.id);
    else engine.setActiveGuide(null);
    setOptionsOpen(false);
    refresh();
  };
  const drawOnGuide = () => {
    if (isDrawingOnGuide) { setIsDrawingOnGuide(false); return; }
    haptics.trigger('success');
    engine.currentDrawingMode = 'surface';
    if (isScaffold) engine.guideController.confirmGuide(activeGuide.id);
    setTool('brush');
    setIsDrawingOnGuide(true);
    onGuideDone?.();
  };
  const dismissGuide = () => {
    haptics.trigger('light');
    const current = getFreshScaffold();
    if (isScaffold && current?.confirmed === false) engine.guideController.closeGuide(activeGuide.id);
    else engine.setActiveGuide(null);
    setIsDrawingOnGuide(false);
    setOptionsOpen(false);
  };
  airTapRef.current = () => {
    if (optionsOpen) { setOptionsOpen(false); return true; }
    if (isScaffold && !isDrawingOnGuide && getFreshScaffold()?.confirmed === false) { drawOnGuide(); return true; }
    dismissGuide();
    return true;
  };

  const onAction = (action: string, value: unknown, item: BookMenuItem) => {
    switch (action) {
      case 'guide.save': saveGuide(); break;
      case 'guide.delete': removeGuide(); break;
      case 'guide.opacity': updateOpacity(Number(value)); break;
      case 'guide.segments': if (primitive) { engine.guideController.setGuideSegments(activeGuide.id, Number(value)); refresh(); } break;
      case 'guide.profile': if (bent) { engine.updateBentGuideParameters(activeGuide.id, { profileCurve: value as NonNullable<typeof bent.profileCurve> }); refresh(); } break;
      case 'guide.width': if (bent) { engine.updateBentGuideParameters(activeGuide.id, { width: Number(value) / 100 }); refresh(); } break;
      case 'guide.tightness': if (bent) { engine.updateBentGuideParameters(activeGuide.id, { tension: Number(value) / 100 }); refresh(); } break;
      case 'guide.density': if (bent) { engine.updateBentGuideParameters(activeGuide.id, { divisions: Number(value) }); refresh(); } break;
      case 'guide.twist': if (bent) { engine.updateBentGuideParameters(activeGuide.id, { twist: Number(value) }); refresh(); } break;
      default: throw new Error(`GuideControlBar: no live handler for ${action} (${item.bookId}).`);
    }
  };
  const navigate = (destination: string) => {
    if (destination !== 'guide-workspace') throw new Error(`GuideControlBar: unsupported guide destination ${destination}.`);
    anchorRef.current = barRef.current?.getBoundingClientRect() ?? null;
    setOptionsOpen(true);
  };
  const body = (
    <>
      {!optionsOpen && <MenuStrip ref={barRef} bookId={resolved.id} menuId={resolved.menuId} testId="guide-control-bar"
        bookValues={values} title={resolved.title} icon={resolved.icon} style={{ position: 'fixed', left: '50%', bottom: 'calc(82px + env(safe-area-inset-bottom))', transform: 'translateX(-50%)', zIndex: 40 }}>
        <BookMenuItems items={resolved.items} resolved={resolved} onAction={onAction} onNavigate={(go) => navigate(go)} />
      </MenuStrip>}
      {optionsOpen && createPortal(<MenuFrame ref={optionsRef} bookId={resolved.id} menuId={resolved.menuId} testId="guide-options-panel" bookValues={values}
        title={resolved.title} icon={resolved.icon} onClose={() => setOptionsOpen(false)} style={{ position: 'fixed', left: 8, top: 8, zIndex: 60 }}>
        <div className="m-content" data-theme={theme}>
          <BookMenuItems items={resolved.items} resolved={resolved} onAction={onAction} onNavigate={(go) => navigate(go)} />
        </div>
      </MenuFrame>, document.body)}
      {isDrawingOnGuide && <span className="sr-only" role="status">Drawing on {guideName}</span>}
    </>
  );
  return createPortal(<div data-guide-control-root="true">{body}</div>, document.body);
};
