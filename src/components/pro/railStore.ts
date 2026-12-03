import { useSyncExternalStore } from 'react';

/**
 * Small shared state for the movable left brush cluster. Kept apart from the engine and App state:
 * - "adjusting": the temporary Move toolbar mode (drag handle visible).
 * - "preview": a live slider value from Preferences, shown before it is saved.
 * Anything anchored to the cluster (the colour menu) listens for RAIL_MOVED_EVENT and re-places itself.
 */
export const RAIL_MOVED_EVENT = 'zd:rail-moved';

type Listener = () => void;
const listeners = new Set<Listener>();

let adjusting = false;
let preview: number | null = null;

const notify = () => listeners.forEach((listener) => listener());

const subscribe = (listener: Listener) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};

export const setRailAdjusting = (value: boolean): void => {
  if (adjusting === value) return;
  adjusting = value;
  notify();
};

export const setRailPreview = (value: number | null): void => {
  if (preview === value) return;
  preview = value;
  notify();
};

export const useRailAdjusting = (): boolean => useSyncExternalStore(subscribe, () => adjusting, () => false);
export const useRailPreview = (): number | null => useSyncExternalStore(subscribe, () => preview, () => null);
