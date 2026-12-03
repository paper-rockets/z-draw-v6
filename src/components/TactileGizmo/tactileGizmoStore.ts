import { useSyncExternalStore } from 'react';

/** Tactile gizmo on or off. The dot menu that turned it off was removed (2026-10-20), so it always starts on. */
const KEY = 'zd_tactile_gizmo';
const read = (): boolean => true;

let current = typeof window === 'undefined' ? true : read();
const listeners = new Set<() => void>();

export const setTactileGizmoOn = (next: boolean): void => {
  current = next;
  try { window.localStorage.setItem(KEY, next ? 'on' : 'off'); } catch { /* ignore */ }
  listeners.forEach((l) => l());
};

export const useTactileGizmoOn = (): boolean =>
  useSyncExternalStore((l) => { listeners.add(l); return () => { listeners.delete(l); }; }, () => current, () => true);
