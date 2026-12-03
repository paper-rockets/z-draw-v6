import React from 'react';
import { BrushSettings } from '../../types';
import { haptics } from '../../utils/haptics';
import './myBrushes.css';

/** "My brushes": the owner's own saved brush looks. Stored on this device only (localStorage 'zd.myBrushes'). */
export const MY_BRUSHES_KEY = 'zd.myBrushes';
export const MY_BRUSHES_MAX = 6; // owner 2026-11-15: 6 saved brushes
const LONG_PRESS_MS = 500;
const MOVE_CANCEL_PX = 10;

interface SavedBrush {
  id: string;
  name: string;
  settings: Partial<BrushSettings>;
}

const readSaved = (): SavedBrush[] => {
  try {
    const raw = JSON.parse(localStorage.getItem(MY_BRUSHES_KEY) || '[]');
    if (!Array.isArray(raw)) return [];
    return raw
      .filter((item) => item && typeof item.id === 'string' && item.settings && typeof item.settings === 'object')
      .slice(0, MY_BRUSHES_MAX)
      .map((item) => ({ id: item.id, name: typeof item.name === 'string' ? item.name : 'Brush', settings: item.settings }));
  } catch (_) {
    return [];
  }
};

const writeSaved = (list: SavedBrush[]) => {
  try {
    localStorage.setItem(MY_BRUSHES_KEY, JSON.stringify(list));
  } catch (_) {}
};

/** Everything that makes the brush look like it does, without the live texture object (not storable). */
const snapshot = (settings: BrushSettings): Partial<BrushSettings> => {
  const { matcapTexture: _texture, ...plain } = settings;
  return JSON.parse(JSON.stringify(plain));
};

export interface MyBrushesProps {
  settings: BrushSettings;
  setBrushSettings?: React.Dispatch<React.SetStateAction<BrushSettings>>;
  setTool?: (tool: 'brush') => void;
  /** Name shown for a new save, e.g. the current brush name. */
  defaultName: string;
}

export const MyBrushes: React.FC<MyBrushesProps> = ({ settings, setBrushSettings, setTool, defaultName }) => {
  const [saved, setSaved] = React.useState<SavedBrush[]>(readSaved);
  const [menuFor, setMenuFor] = React.useState<string | null>(null);
  const [renaming, setRenaming] = React.useState<string | null>(null);
  const [draftName, setDraftName] = React.useState('');
  const press = React.useRef<{ id: string; x: number; y: number; timer: number; fired: boolean } | null>(null);

  const update = (next: SavedBrush[]) => {
    setSaved(next);
    writeSaved(next);
  };

  const saveCurrent = () => {
    haptics.trigger('light');
    const entry: SavedBrush = {
      id: `mb${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`,
      name: defaultName || 'Brush',
      settings: snapshot(settings),
    };
    // Full list: the oldest one makes room.
    update([...saved, entry].slice(-MY_BRUSHES_MAX));
  };

  const apply = (item: SavedBrush) => {
    haptics.trigger('medium');
    setBrushSettings?.((previous) => ({ ...previous, ...(item.settings as BrushSettings) }));
    setTool?.('brush');
  };

  const clearPress = () => {
    if (press.current) window.clearTimeout(press.current.timer);
    press.current = null;
  };

  const onDown = (event: React.PointerEvent, item: SavedBrush) => {
    clearPress();
    const state = { id: item.id, x: event.clientX, y: event.clientY, fired: false, timer: 0 };
    state.timer = window.setTimeout(() => {
      state.fired = true;
      haptics.trigger('medium');
      setMenuFor(item.id);
    }, LONG_PRESS_MS);
    press.current = state;
  };

  const onMove = (event: React.PointerEvent) => {
    const state = press.current;
    if (!state || state.fired) return;
    if (Math.hypot(event.clientX - state.x, event.clientY - state.y) > MOVE_CANCEL_PX) clearPress();
  };

  const onUp = (item: SavedBrush) => {
    const state = press.current;
    if (!state || state.id !== item.id) return;
    const wasLong = state.fired;
    clearPress();
    if (!wasLong) apply(item);
  };

  const menuItem = saved.find((item) => item.id === menuFor) || null;

  return (
    <div className="zd-mybrushes" data-testid="mybrush-row">
      <button type="button" className="zd-btn zd-link-row zd-mybrushes-save" data-testid="mybrush-save" onClick={saveCurrent}>
        <span>Save this brush</span>
        <span className="zd-mybrushes-count">{saved.length}/{MY_BRUSHES_MAX}</span>
      </button>
      {saved.length > 0 && (
        <div className="zd-mybrushes-list" role="group" aria-label="My brushes">
          {saved.map((item, index) => {
            const colour = item.settings.color || item.settings.solidColor || '#000000';
            return (
              <button
                key={item.id}
                type="button"
                className="zd-mybrushes-item"
                data-testid={`mybrush-item-${index + 1}`}
                data-id={item.id}
                aria-label={item.name}
                title={item.name}
                onPointerDown={(event) => onDown(event, item)}
                onPointerMove={onMove}
                onPointerUp={() => onUp(item)}
                onPointerCancel={clearPress}
                onPointerLeave={clearPress}
                onContextMenu={(event) => event.preventDefault()}
              >
                <span className="zd-mybrushes-dot" style={{ background: colour, opacity: Math.max(0.35, item.settings.opacity ?? 1) }} />
                <span className="zd-mybrushes-name">{item.name}</span>
              </button>
            );
          })}
        </div>
      )}
      {menuItem && (
        <div className="zd-mybrushes-menu" role="menu" data-testid="mybrush-menu" aria-label={`${menuItem.name} options`}>
          {renaming === menuItem.id ? (
            <>
              <input
                className="zd-mybrushes-input"
                data-testid="mybrush-rename-input"
                value={draftName}
                maxLength={24}
                autoFocus
                aria-label="Brush name"
                onChange={(event) => setDraftName(event.target.value)}
              />
              <button type="button" className="zd-btn zd-mybrushes-btn" data-testid="mybrush-rename-ok"
                onClick={() => {
                  const name = draftName.trim() || menuItem.name;
                  update(saved.map((item) => (item.id === menuItem.id ? { ...item, name } : item)));
                  setRenaming(null);
                  setMenuFor(null);
                }}>Save name</button>
            </>
          ) : (
            <>
              <button type="button" role="menuitem" className="zd-btn zd-mybrushes-btn" data-testid="mybrush-rename"
                onClick={() => { setDraftName(menuItem.name); setRenaming(menuItem.id); }}>Rename</button>
              <button type="button" role="menuitem" className="zd-btn zd-mybrushes-btn" data-testid="mybrush-delete"
                onClick={() => { update(saved.filter((item) => item.id !== menuItem.id)); setMenuFor(null); }}>Delete</button>
            </>
          )}
          <button type="button" className="zd-btn zd-mybrushes-btn" data-testid="mybrush-menu-close"
            onClick={() => { setRenaming(null); setMenuFor(null); }}>Close</button>
        </div>
      )}
    </div>
  );
};
