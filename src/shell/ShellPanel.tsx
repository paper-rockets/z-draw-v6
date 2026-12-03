import { CircleDot, Compass, Eye, FileText, Keyboard, MoreHorizontal, Settings, TriangleRight, Wrench } from 'lucide-react';
import { ChevronLeft, Eraser, FlipHorizontal2, Layers, MousePointer2, Paintbrush, Plus, X } from '../icons/approvedIcons';
import React,{ useEffect,useRef,useState } from 'react';
import { useMenuPlace } from './menuPlace';
import { closeSheet,openSheetId,SheetId,useNavigatorCoveredByPanel,useOpenSheet } from '../components/studio/panelStore';
import {
readStudioDockPreferences,
STUDIO_DOCK_EVENT,
StudioDockPreferences,
} from '../components/studio/studioDockPreferences';
import { useDismissibleSurface } from '../hooks/useDismissibleSurface';
import { haptics } from '../utils/haptics';

/** Menus opened from another menu get a Back button that returns to it (Settings -> Project, and so on). */
const BACK_TO: Partial<Record<string, Exclude<SheetId, null>>> = {
  view: 'project',
  more: 'project',
  settings: 'project',
  help: 'project',
  moretools: 'more',
  shortcuts: 'moretools',
};
/** New layout: View sits in the Scene panel and Shortcuts in Help, so Back goes there. */
const QUIET_BACK_TO: Partial<Record<string, Exclude<SheetId, null>>> = {
  ...BACK_TO,
  view: undefined,
  shortcuts: 'help',
};


/** Buttons that open panels carry this attribute so their own click can toggle. */
export const SHELL_TRIGGER_SELECTOR = '[data-shell-trigger], [data-pro-rail-button], [data-bottom-dock-button]';

const PANEL_TRIGGER: Record<string,string> = {erase:'tool-erase',select:'tool-select',deform:'tool-mirror',create:'dock-add',layers:'top-layers',brushes:'dock-brush',size:'strip-size',opacity:'strip-opacity',shapes:'tool-draw',where:'dock-where-sheet'};

/** A curved sheet, same as the bottom bar's Surface icon. */
const SurfaceIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M3 16C6 10 8 6 12 4L22 7C18 10 15 14 14 20C10 18 7 17 3 16Z" />
  </svg>
);

/** Title-row icon for each menu (menus not listed show the title alone). */
const PANEL_ICON: Partial<Record<string, React.ReactNode>> = {
  erase: <Eraser />,
  brushes: <Paintbrush />,
  size: <CircleDot strokeWidth={1.8} />,
  opacity: <CircleDot strokeWidth={1.8} />,
  where: <SurfaceIcon />,
  shapes: <TriangleRight strokeWidth={1.8} />,
  create: <Plus strokeWidth={1.8} />,
  layers: <Layers strokeWidth={1.8} />,
  view: <Eye strokeWidth={1.8} />,
  more: <MoreHorizontal strokeWidth={1.8} />,
  project: <FileText strokeWidth={1.8} />,
  select: <MousePointer2 strokeWidth={1.8} />,
  settings: <Settings strokeWidth={1.8} />,
  moretools: <Wrench strokeWidth={1.8} />,
  shortcuts: <Keyboard strokeWidth={1.8} />,
  deform: <FlipHorizontal2 strokeWidth={1.8} />,
};


export interface ShellPanelProps {
  id: Exclude<SheetId, null>;
  title: string;
  subtitle?: string;
  /** left: beside the tool rail. right: under the header buttons. project: under the project name. */
  anchor?: 'left' | 'right' | 'project';
  size?: 'compact' | 'standard' | 'wide';
  /** Phone: keep the sheet short so the upper canvas stays usable. */
  short?: boolean;
  /** Close when the pointer lands outside the panel (default true). */
  dismissOnOutside?: boolean;
  onClose?: () => void;
  children: React.ReactNode;
  testId?: string;
  customHead?: React.ReactNode;
  /** A tab row under the title bar that does not scroll (Scene panel). */
  tabs?: React.ReactNode;
}

/**
 * The one floating-panel frame of the shell. Header and close button stay fixed;
 * content scrolls and always opens at the top.
 */
export const ShellPanel: React.FC<ShellPanelProps> = ({
  id,
  title,
  subtitle,
  anchor = 'left',
  size = 'standard',
  short = false,
  dismissOnOutside = true,
  onClose,
  children,
  testId,
  customHead,
  tabs,
}) => {
  const open = useOpenSheet() === id;
  const backTo = ((QUIET_BACK_TO))[id];
  const navigatorTuckedAway = useNavigatorCoveredByPanel() && open;
  const panelRef = useRef<HTMLElement | null>(null);
  const [dockPreferences, setDockPreferences] = useState<StudioDockPreferences>(readStudioDockPreferences);
  useMenuPlace(panelRef, open, PANEL_TRIGGER[id] ?? 'top-project');

  useEffect(() => {
    const onDockChange = (event: Event) => {
      const next = (event as CustomEvent<StudioDockPreferences>).detail;
      setDockPreferences(next ?? readStudioDockPreferences());
    };
    window.addEventListener(STUDIO_DOCK_EVENT, onDockChange);
    return () => window.removeEventListener(STUDIO_DOCK_EVENT, onDockChange);
  }, []);

  const close = () => {
    onClose?.();
    closeSheet();
  };

  useDismissibleSurface({
    isOpen: open && dismissOnOutside,
    onClose: close,
    surfaceRef: panelRef,
    ignoreSelector: `${SHELL_TRIGGER_SELECTOR}, [data-keep-panels]`,
  });

  // Owner 2026-10-30: while a slider in the Scene panel (sky, sun, clouds...) is held, the panel fades out so the scene
  // behind it can be seen; it comes back when the finger lets go.
  useEffect(() => {
    if (!open || id !== 'layers') return;
    const panel = panelRef.current;
    if (!panel) return;
    const onDown = (e: PointerEvent) => {
      const el = e.target as HTMLElement | null;
      if (el instanceof HTMLInputElement && el.type === 'range') panel.dataset.peek = 'true';
    };
    const onUp = () => { delete panel.dataset.peek; };
    panel.addEventListener('pointerdown', onDown);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    return () => {
      panel.removeEventListener('pointerdown', onDown);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      delete panel.dataset.peek;
    };
  }, [open, id]);

  if (!open) return null;

  const titleId = `zd-panel-title-${id}`;

  return (
    <section
      ref={panelRef as React.RefObject<HTMLElement>}
      role="dialog"
      aria-modal="false"
      aria-labelledby={titleId}
      className="zd-panel"
      data-sheet-id={id}
      data-testid={testId ?? `panel-${id}`}
      data-anchor={anchor}
      data-size={size === 'standard' ? undefined : size}
      data-short={short ? 'true' : undefined}
      data-dock-position={dockPreferences.position}
    >
      <header className="zd-panel-head">
        {customHead ? (
          customHead
        ) : (
          <>
            {backTo ? (
              <button
                type="button"
                className="zd-btn zd-panel-back"
                data-testid="panel-back"
                aria-label="Back"
                title="Back"
                onClick={() => {
                  haptics.trigger('light');
                  openSheetId(backTo);
                }}
              >
                <ChevronLeft strokeWidth={1.8} />
              </button>
            ) : (
              PANEL_ICON[id] && <span className="zd-panel-icon" aria-hidden="true">{PANEL_ICON[id]}</span>
            )}
            <div style={{ minWidth: 0 }}>
              <h2 id={titleId} className="zd-panel-title">{title}</h2>
              {subtitle && <span className="zd-panel-subtitle">{subtitle}</span>}
            </div>
            {navigatorTuckedAway && (
              <button
                type="button"
                className="zd-btn zd-panel-view"
                data-testid="panel-show-view-controls"
                aria-label="View controls: close this panel and show the 3D navigator"
                title="Close this panel and show the 3D navigator"
                onClick={() => {
                  haptics.trigger('light');
                  close();
                }}
              >
                <Compass strokeWidth={1.8} />
                <span>View controls</span>
              </button>
            )}
          </>
        )}
        <button
          type="button"
          className="zd-btn zd-panel-close"
          data-testid="panel-close"
          aria-label={`Close ${title}`}
          title="Close"
          onClick={() => {
            haptics.trigger('light');
            close();
          }}
        >
          <X strokeWidth={1.8} />
        </button>
      </header>
      {tabs && <div className="zd-panel-tabs">{tabs}</div>}
      <div className="zd-panel-body studio-scroll">{children}</div>
    </section>
  );
};

/** A plain on/off switch with a 44px+ touch area. */
export const ShellSwitch: React.FC<{
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
  disabled?: boolean;
}> = ({ checked, onChange, label, disabled = false }) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    aria-label={label}
    disabled={disabled}
    className="zd-btn zd-switch"
    onClick={() => {
      haptics.trigger('light');
      onChange(!checked);
    }}
  />
);
