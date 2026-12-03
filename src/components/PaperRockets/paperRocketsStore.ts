import { useSyncExternalStore } from 'react';

/** Which Paper Rockets gizmo is on. 'off' = none. Kept in this browser only. */
export type PaperRocketsChoice = 'off' | 'orbit' | 'light' | 'mirror' | 'draw' | 'liquify' | 'stamp' | 'guide';
const KEY = 'zd_paper_rockets';
const VALID: PaperRocketsChoice[] = ['off', 'orbit', 'light', 'mirror', 'draw', 'liquify', 'stamp', 'guide'];

const read = (): PaperRocketsChoice => {
  try {
    const v = window.localStorage.getItem(KEY) as PaperRocketsChoice | null;
    if (v && VALID.includes(v)) return v;
  } catch { /* storage unavailable: default */ }
  return 'off';
};

let current: PaperRocketsChoice = typeof window === 'undefined' ? 'off' : read();
const listeners = new Set<() => void>();

export const setPaperRocketsChoice = (next: PaperRocketsChoice): void => {
  current = next;
  try { window.localStorage.setItem(KEY, next); } catch { /* ignore */ }
  listeners.forEach((l) => l());
};

export const usePaperRocketsChoice = (): PaperRocketsChoice =>
  useSyncExternalStore((l) => { listeners.add(l); return () => { listeners.delete(l); }; }, () => current, () => 'off');
