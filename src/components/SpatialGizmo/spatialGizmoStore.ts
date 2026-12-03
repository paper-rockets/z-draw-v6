import { useSyncExternalStore } from 'react';

/** Spatial gizmo on or off. The dot menu that turned it on was removed (2026-10-20), so it always starts off. */
const KEY = 'zd_spatial_gizmo';
const read = (): boolean => false;

let current = typeof window === 'undefined' ? false : read();
const listeners = new Set<() => void>();

export const setSpatialGizmoOn = (next: boolean): void => {
  current = next;
  try { window.localStorage.setItem(KEY, next ? 'on' : 'off'); } catch { /* ignore */ }
  listeners.forEach((l) => l());
};

export const useSpatialGizmoOn = (): boolean =>
  useSyncExternalStore((l) => { listeners.add(l); return () => { listeners.delete(l); }; }, () => current, () => false);
