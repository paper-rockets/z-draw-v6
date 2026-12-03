import React, { useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { Eye } from 'lucide-react';
import './focus-mode.css';

/**
 * Focus mode (owner 2026-10-26): hides every box, menu and the gizmo so only the drawing shows.
 * Turned on from View > Focus mode; one small button in the bottom-left corner brings everything back.
 * Not remembered: a fresh start always shows the tools.
 */
let on = false;
const listeners = new Set<() => void>();

export const setFocusMode = (next: boolean): void => {
  on = next;
  if (next) document.documentElement.dataset.focus = 'on';
  else delete document.documentElement.dataset.focus;
  listeners.forEach((l) => l());
};

export const useFocusMode = (): boolean =>
  useSyncExternalStore((l) => { listeners.add(l); return () => { listeners.delete(l); }; }, () => on, () => false);

/** The one button left on screen in focus mode. */
export const FocusExit: React.FC = () => {
  const focus = useFocusMode();
  if (!focus) return null;
  return createPortal(
    <button type="button" className="zd-focus-exit" data-testid="focus-exit" aria-label="Show the tools" title="Show the tools" onClick={() => setFocusMode(false)}>
      <Eye size={22} strokeWidth={1.8} />
    </button>,
    document.body,
  );
};
