import React, { useEffect, useState } from 'react';
import {
  readStudioDockPreferences,
  STUDIO_DOCK_EVENT,
  StudioDockPreferences,
  writeStudioDockPreferences,
} from '../studio/studioDockPreferences';
import { closeSheet } from '../studio/panelStore';
import { setRailAdjusting, setRailPreview } from './railStore';

const useSavedPosition = (): number | null => {
  const [value, setValue] = useState<number | null>(() => readStudioDockPreferences().paintRailVerticalPosition);
  useEffect(() => {
    const onChange = (event: Event) => {
      const next = (event as CustomEvent<StudioDockPreferences>).detail;
      if (next) setValue(next.paintRailVerticalPosition);
    };
    window.addEventListener(STUDIO_DOCK_EVENT, onChange);
    return () => window.removeEventListener(STUDIO_DOCK_EVENT, onChange);
  }, []);
  return value;
};

/** Top-to-bottom slider. Moves the toolbar live; the value is saved when the finger or key is released. */
export const ToolbarPositionSlider: React.FC = () => {
  const saved = useSavedPosition();
  const [live, setLive] = useState<number | null>(null);
  const shown = Math.round((live ?? saved ?? 0.5) * 100);

  const commit = () => {
    if (live === null) return;
    writeStudioDockPreferences({ ...readStudioDockPreferences(), paintRailVerticalPosition: live });
    setLive(null);
    setRailPreview(null);
  };
  useEffect(() => () => setRailPreview(null), []);

  return (
    <input
      type="range"
      className="zd-range"
      min={0}
      max={100}
      step={1}
      value={shown}
      aria-label="Toolbar position, top to bottom"
      data-testid="toolbar-position-slider"
      style={{ width: 140 }}
      onChange={(event) => {
        const next = Number(event.target.value) / 100;
        setLive(next);
        setRailPreview(next);
      }}
      onPointerUp={commit}
      onKeyUp={commit}
      onBlur={commit}
    />
  );
};

export const MoveToolbarButton: React.FC = () => (
  <button
    type="button"
    className="zd-btn"
    data-testid="toolbar-move"
    style={{ minHeight: 44, padding: '0 14px', borderRadius: 12, background: 'var(--zd-inset)', fontSize: 'var(--text-menu-label)', fontWeight: 600 }}
    onClick={() => {
      setRailAdjusting(true);
      closeSheet();
    }}
  >
    Move
  </button>
);

export const ResetToolbarButton: React.FC = () => {
  const saved = useSavedPosition();
  return (
    <button
      type="button"
      className="zd-btn"
      data-testid="toolbar-reset"
      disabled={saved === null}
      style={{ minHeight: 44, padding: '0 14px', borderRadius: 12, background: 'var(--zd-inset)', fontSize: 'var(--text-menu-label)', fontWeight: 600, opacity: saved === null ? 0.45 : 1 }}
      onClick={() => {
        setRailPreview(null);
        writeStudioDockPreferences({ ...readStudioDockPreferences(), paintRailVerticalPosition: null });
      }}
    >
      Reset
    </button>
  );
};
