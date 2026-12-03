import React from 'react';
import { BrushSettings } from '../../types';
import { haptics } from '../../utils/haptics';
import {
  adoptLegacyMyBrushes, newPresetId, setBrushPresets, snapshotBrush, useBrushPresets,
} from '../../presets/brushPresetStore';
import { BrushPresetEntry, applyStarterPreset, presetDotColour } from '../../presets/starterBrushes';
import { BrushStrokePreview } from '../studio/BrushStrokePreview';
import './brushPresetDrawer.css';

const LONG_PRESS_MS = 500;
const MOVE_CANCEL_PX = 10;

export interface BrushPresetDrawerProps {
  open: boolean;
  onClose: () => void;
  settings: BrushSettings;
  setBrushSettings?: React.Dispatch<React.SetStateAction<BrushSettings>>;
  setTool?: (tool: 'brush') => void;
  /** Name for a new preset, e.g. the current brush type name. */
  defaultName: string;
}

/** Feather-style Brush Preset list: slides out from the left edge. The list belongs to the open project. */
export const BrushPresetDrawer: React.FC<BrushPresetDrawerProps> = ({ open, onClose, settings, setBrushSettings, setTool, defaultName }) => {
  const presets = useBrushPresets();
  const [selected, setSelected] = React.useState<string[]>([]);
  const press = React.useRef<{ id: string; x: number; y: number; timer: number; fired: boolean } | null>(null);

  // Brushes saved on this device before presets lived in the project are copied in once.
  React.useEffect(() => { adoptLegacyMyBrushes(); }, []);
  // Keep only selections that still exist (a different project may have been opened).
  React.useEffect(() => {
    setSelected((current) => {
      const next = current.filter((id) => presets.some((entry) => entry.id === id));
      return next.length === current.length ? current : next;
    });
  }, [presets]);
  React.useEffect(() => { if (!open) setSelected([]); }, [open]);

  const clearPress = () => {
    if (press.current) window.clearTimeout(press.current.timer);
    press.current = null;
  };
  React.useEffect(() => clearPress, []);

  const addCurrent = () => {
    haptics.trigger('light');
    const entry: BrushPresetEntry = { id: newPresetId(), name: defaultName || 'Brush', settings: snapshotBrush(settings) };
    setBrushPresets([...presets, entry]);
  };

  const load = (entry: BrushPresetEntry) => {
    haptics.trigger('medium');
    if (entry.starterId) {
      const starterId = entry.starterId;
      setBrushSettings?.((previous) => applyStarterPreset(starterId, previous) || previous);
    } else if (entry.settings) {
      setBrushSettings?.((previous) => ({ ...previous, ...(entry.settings as BrushSettings) }));
    }
    setTool?.('brush');
  };

  const toggleSelected = (id: string) => {
    setSelected((current) => (current.includes(id) ? current.filter((item) => item !== id) : [...current, id]));
  };

  const deleteSelected = () => {
    haptics.trigger('medium');
    setBrushPresets(presets.filter((entry) => !selected.includes(entry.id)));
    setSelected([]);
  };

  const onDown = (event: React.PointerEvent, entry: BrushPresetEntry) => {
    clearPress();
    const state = { id: entry.id, x: event.clientX, y: event.clientY, fired: false, timer: 0 };
    state.timer = window.setTimeout(() => {
      state.fired = true;
      haptics.trigger('medium');
      setSelected((current) => (current.includes(entry.id) ? current : [...current, entry.id]));
    }, LONG_PRESS_MS);
    press.current = state;
  };

  const onMove = (event: React.PointerEvent) => {
    const state = press.current;
    if (!state || state.fired) return;
    if (Math.hypot(event.clientX - state.x, event.clientY - state.y) > MOVE_CANCEL_PX) clearPress();
  };

  const onUp = (entry: BrushPresetEntry) => {
    const state = press.current;
    if (!state || state.id !== entry.id) return;
    const wasLong = state.fired;
    clearPress();
    if (wasLong) return;
    // While something is selected a tap selects / unselects; otherwise it loads the preset.
    if (selected.length > 0) toggleSelected(entry.id);
    else load(entry);
  };

  if (!open) return null;

  return (
    <aside className="zd-presets" data-testid="preset-drawer" aria-label="Brush presets">
      <div className="zd-presets-head">
        <span className="zd-presets-title">Brush presets</span>
        {selected.length > 0 && (
          <button type="button" className="zd-btn zd-presets-trash" data-testid="preset-delete" aria-label={`Delete ${selected.length} selected`} onClick={deleteSelected}>
            Delete {selected.length}
          </button>
        )}
      </div>
      <button type="button" className="zd-btn zd-presets-add" data-testid="preset-add" onClick={addCurrent}>
        <span aria-hidden="true">+</span>
        <span>Add brush preset</span>
      </button>
      <div className="zd-presets-list" role="list">
        {presets.map((entry, index) => {
          const isSelected = selected.includes(entry.id);
          return (
            <button
              key={entry.id}
              type="button"
              role="listitem"
              className="zd-presets-item"
              data-testid={`preset-item-${index + 1}`}
              data-id={entry.id}
              data-selected={isSelected ? 'true' : undefined}
              aria-pressed={isSelected}
              title={entry.name}
              onPointerDown={(event) => onDown(event, entry)}
              onPointerMove={onMove}
              onPointerUp={() => onUp(entry)}
              onPointerCancel={clearPress}
              onPointerLeave={clearPress}
              onContextMenu={(event) => event.preventDefault()}
            >
              {entry.starterId
                // Starters keep the colour in use, so they show the stroke shape in that colour.
                ? <span className="zd-presets-stroke" style={{ color: settings.color || settings.solidColor || '#2b2b2b' }}><BrushStrokePreview brushId={entry.starterId} /></span>
                : <span className="zd-presets-dot" style={{ background: presetDotColour(entry), opacity: Math.max(0.35, entry.settings?.opacity ?? 1) }} />}
              <span className="zd-presets-name">{entry.name}</span>
            </button>
          );
        })}
      </div>
      <button type="button" className="zd-presets-tab" data-testid="preset-tab" aria-label="Close brush presets" onClick={onClose}>
        <span aria-hidden="true">{'‹'}</span>
      </button>
    </aside>
  );
};
