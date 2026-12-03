import React, { useEffect, useRef, useState } from 'react';
import { Eye, Lightbulb, Play, Sun, Rotate3d } from 'lucide-react';
import type { StudioEngine } from '../../core/studioEngine';
import { BrushSettings, TransformTargetScope } from '../../types';
import { haptics } from '../../utils/haptics';
import { AppIcon, type AppIconName } from '../common/AppIcon';
import { getTransformHostCommandInfo, runTransformHostCommand } from '../TactileGizmo/tactileCommands';
import { closeSheet, getSceneTab, openSceneTab, toggleSheet, useOpenSheet, useSceneTab } from '../studio/panelStore';

/**
 * Step 3 bricks of layout-studio/MAIN-APP-PLAN.md for the placed toolbar (LayoutToolbar.tsx): each is the control
 * the app already has elsewhere. Pressure and Opacity = the Brush panel's; Steadiness = Line help's "Line response
 * strength"; Focus = View > Focus; Duplicate and Clear selection = the Select panel's.
 */
export interface ExtraBrickContext {
  settings: BrushSettings;
  setBrushSettings?: React.Dispatch<React.SetStateAction<BrushSettings>>;
  engine?: StudioEngine | null;
  targetScope: TransformTargetScope;
  onSelectTargetScope?: (scope: TransformTargetScope) => void;
  autoSelect?: boolean;
}

export const EXTRA_BRICK_KEYS = ['pressure', 'opacity', 'steady', 'focus', 'duplicate', 'clear', 'replay', 'look', 'light', 'camera'] as const;

/** A slider brick, like the Size brick. */
const rangeBrick = (testId: string, label: string, icon: AppIconName, value: number, min: number, max: number, step: number,
  shown: string, onChange: (value: number) => void) => (
  <label className="zd-applayout-size" title={`${label} ${shown}`}>
    <AppIcon name={icon} />
    <input type="range" min={min} max={max} step={step} value={value} data-testid={testId}
      aria-label={label} onChange={(event) => onChange(Number(event.target.value))} />
    <span className="zd-applayout-num" aria-hidden="true">{shown}</span>
  </label>
);

/** word: the short word shown under the icon when it differs from the full name (the full name stays for screen readers). */
const button = (testId: string, label: string, icon: React.ReactNode, onClick: () => void, extra: Record<string, unknown> = {}, word = label) => (
  <button type="button" data-testid={testId} className="zd-btn zd-rail-btn" aria-label={label} title={label} onClick={onClick} {...extra}>
    {icon}
    <span className="zd-label">{word}</span>
  </button>
);


/**
 * Duplicate (owner 2026-11-01: "the Copy button does nothing and gives no feedback"): greyed out while nothing is picked,
 * and a short "Duplicated" note beside it after a copy, because the copy sits exactly on top of the original.
 */
const DuplicateBrick: React.FC<{ engine?: StudioEngine | null; targetScope: TransformTargetScope }> = ({ engine, targetScope }) => {
  const scopeRef = useRef(targetScope);
  scopeRef.current = targetScope;
  const [canCopy, setCanCopy] = useState(false);
  const [note, setNote] = useState<{ text: string; side: 'left' | 'right' } | null>(null);
  const noteTimer = useRef(0);
  useEffect(() => {
    if (!engine) { setCanCopy(false); return undefined; }
    const host = { engine, getScope: () => scopeRef.current, onUndo: () => undefined, onRedo: () => undefined };
    let lastRevision = -1;
    const refresh = () => { lastRevision = engine.getSelectionRevision(); setCanCopy(getTransformHostCommandInfo('duplicate', host).enabled); };
    refresh();
    const poll = window.setInterval(() => { if (engine.getSelectionRevision() !== lastRevision) refresh(); }, 300);
    window.addEventListener('STUDIO_SELECTION_TARGET_CHANGED', refresh);
    return () => { window.clearInterval(poll); window.removeEventListener('STUDIO_SELECTION_TARGET_CHANGED', refresh); };
  }, [engine, targetScope]);
  useEffect(() => () => window.clearTimeout(noteTimer.current), []);
  const duplicate = (event: React.MouseEvent<HTMLButtonElement>) => {
    haptics.trigger('medium');
    const count = engine ? engine.cloneSelection(targetScope) : 0;
    const box = event.currentTarget.getBoundingClientRect();
    setNote({ text: count > 0 ? 'Duplicated' : 'Nothing to duplicate', side: box.left + box.width / 2 < window.innerWidth / 2 ? 'right' : 'left' });
    window.clearTimeout(noteTimer.current);
    noteTimer.current = window.setTimeout(() => setNote(null), 1400);
  };
  const label = canCopy ? 'Duplicate the selection' : 'Duplicate (select something first)';
  return (
    <>
      <button type="button" data-testid="layout-duplicate" className="zd-btn zd-rail-btn" aria-label={label} title={label}
        disabled={!canCopy} onClick={duplicate}>
        <AppIcon name="duplicate" />
        <span className="zd-label">Duplicate</span>
      </button>
      {note && <span className="zd-applayout-note" data-side={note.side} role="status">{note.text}</span>}
    </>
  );
};

/** Opacity (owner 2026-11-13, option B): a tap opens the one-slider Opacity menu beside it. Owner 2026-11-19: no number;
 *  the bar icon itself fades with the opacity (LiveValueIcon in LayoutToolbar.tsx). */
const OpacityBrick: React.FC<{ pct: number }> = ({ pct }) => {
  const open = useOpenSheet() === 'opacity';
  return (
    <div className="zd-applayout-tools" data-layout-pop="opacity">
      <button type="button" data-testid="layout-opacity" data-shell-trigger="true" className="zd-btn zd-rail-btn zd-applayout-valbtn"
        data-active={open ? 'true' : 'false'} aria-expanded={open}
        aria-label={`Opacity ${pct}%`} title={`Opacity ${pct}%`}
        onClick={() => { haptics.trigger('light'); toggleSheet('opacity'); }}>
        <AppIcon name="opacity" />
        <span className="zd-label">Opacity</span>
      </button>
    </div>
  );
};

/** Owner 2026-11-15: Light button opens the Look menu (sky, sun, Studio light, added lights). Tap again closes it. */
const LookBrick: React.FC = () => {
  const sheet = useOpenSheet();
  const tab = useSceneTab();
  const open = sheet === 'layers' && tab === 'scene';
  return button('layout-look', 'Light', <Sun strokeWidth={1.6} />, () => {
    haptics.trigger('light');
    window.dispatchEvent(new Event('remix3d:close-color-studio'));
    if (open || (getSceneTab() === 'scene' && sheet === 'layers')) closeSheet(); else openSceneTab('scene');
  }, { 'data-shell-trigger': 'true', 'data-active': open ? 'true' : 'false', 'aria-expanded': open });
};

/** Owner 2026-11-15: Studio light button opens the Studio Lights window (direction, colour, shadows, brightness); tap again closes it. */
const StudioLightBrick: React.FC = () => {
  const [open, setOpen] = useState(() => Boolean((window as unknown as { __zdLightsOpen?: boolean }).__zdLightsOpen));
  useEffect(() => {
    const sync = (event: Event) => setOpen(Boolean((event as CustomEvent<boolean>).detail));
    window.addEventListener('remix3d:lights-state', sync);
    return () => window.removeEventListener('remix3d:lights-state', sync);
  }, []);
  return button('layout-studio-light', 'Studio light', <Lightbulb strokeWidth={1.6} />, () => {
    haptics.trigger('light');
    window.dispatchEvent(new Event('remix3d:close-color-studio'));
    if (!open) closeSheet();
    window.dispatchEvent(new Event('remix3d:toggle-lights'));
  }, { 'data-shell-trigger': 'true', 'data-active': open ? 'true' : 'false', 'aria-expanded': open }, 'Lamp');
};

/** Owner 2026-11-15: Camera button opens the camera views (Front, Back, Left, Right, Top, Bottom, Angled). */
const CameraBrick: React.FC = () => {
  const open = useOpenSheet() === 'camera';
  return button('layout-camera', 'View', <Rotate3d strokeWidth={1.6} />, () => {
    haptics.trigger('light');
    window.dispatchEvent(new Event('remix3d:close-color-studio'));
    toggleSheet('camera');
  }, { 'data-shell-trigger': 'true', 'data-active': open ? 'true' : 'false', 'aria-expanded': open });
};

export const renderExtraBrick =(key: string, ctx: ExtraBrickContext): React.ReactNode => {
  const { settings, setBrushSettings, engine, targetScope } = ctx;
  switch (key) {
    case 'pressure': {
      const on = Boolean(settings.pressureSensitivity);
      return button('layout-pressure', `Pen pressure ${on ? 'on' : 'off'}`, <AppIcon name="pressure" />, () => {
        haptics.trigger('light');
        setBrushSettings?.((prev) => ({ ...prev, pressureSensitivity: !prev.pressureSensitivity }));
      }, { 'aria-pressed': on });
    }
    case 'opacity':
      return <OpacityBrick pct={Math.round((settings.opacity ?? 1) * 100)} />;
    case 'steady': {
      const strength = settings.smoothingStrength ?? 0.55;
      return rangeBrick('layout-steady', 'Steadiness', 'stabilizer', strength, 0, 1, 0.05, `${Math.round(strength * 100)}`,
        (value) => setBrushSettings?.((prev) => ({ ...prev, smoothingStrength: value })));
    }
    case 'focus': {
      const host = { engine, getScope: () => targetScope, onUndo: () => undefined, onRedo: () => undefined };
      // Checked on the tap, so a pick made after the last toolbar redraw still counts.
      return button('layout-focus', 'Focus: look at the selection', <Eye strokeWidth={1.6} />, () => {
        haptics.trigger('light');
        if (engine && getTransformHostCommandInfo('cameraToSelection', host).enabled) runTransformHostCommand('cameraToSelection', host);
      });
    }
    case 'replay':
      // Owner 2026-11-14: Replay drawing on the right bar (same action as View > Replay).
      return button('layout-replay', 'Replay', <Play strokeWidth={1.6} />, () => {
        haptics.trigger('light');
        window.dispatchEvent(new Event('zd:replay-start'));
      });
    case 'look':
      return <LookBrick />;
    case 'light':
      return <StudioLightBrick />;
    case 'camera':
      return <CameraBrick />;
    case 'duplicate':
      return <DuplicateBrick engine={engine} targetScope={targetScope} />;
    case 'clear':
      return button('layout-clear', 'Clear selection', <AppIcon name="deselect" />, () => {
        haptics.trigger('light');
        engine?.setSelectedStrokes([]);
        engine?.setActiveSelectedModel(null);
        if (ctx.autoSelect) ctx.onSelectTargetScope?.('none');
      });
    default:
      return null;
  }
};
