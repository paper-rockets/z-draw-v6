import { useSyncExternalStore } from 'react';

/** Owner 2026-11-26 ("ONLY THE 3 NEW DIALS, REST IS REPLACED"): the app's gizmo is Dial 4, 6 or 7, chosen in Project menu > View >
 *  Navigator. The other names stay only because the old gizmo files (kept on disk, no longer mounted in the app) still use them. */
export type DialChoice = 'dial4' | 'dial6' | 'dial7';
export type DotChoice = DialChoice | 'off' | 'dot' | 'dot2' | 'multi' | 'collar' | 'spatial' | 'puck';

const DIALS: DialChoice[] = ['dial4', 'dial6', 'dial7'];
export const isDialChoice = (v: unknown): v is DialChoice => DIALS.includes(v as DialChoice);

const KEY = 'zd_dot_gizmo2';
/** Link ?gizmo=dial4 / dial6 / dial7 picks a dial and it is remembered. Anything saved from before the dials loads as Dial 4. */
const read = (): DotChoice => {
  try {
    const q = new URLSearchParams(window.location.search).get('gizmo');
    if (isDialChoice(q)) { window.localStorage.setItem(KEY, q); return q; }
    const v = window.localStorage.getItem(KEY);
    if (isDialChoice(v)) return v;
  } catch { /* storage unavailable: Dial 4 */ }
  return 'dial4';
};

let current: DotChoice = typeof window === 'undefined' ? 'off' : read();
const listeners = new Set<() => void>();

export const setDotChoice = (next: DotChoice): void => {
  current = next;
  try { window.localStorage.setItem(KEY, next); } catch { /* ignore */ }
  listeners.forEach((l) => l());
};

export const useDotChoice = (): DotChoice =>
  useSyncExternalStore((l) => { listeners.add(l); return () => { listeners.delete(l); }; }, () => current, () => 'off' as DotChoice);

/** Owner 2026-11-26 (pictures of the dials, "a second version ... designed exactly like this, only the 3 in app"): each of
 *  Dial 4 / 6 / 7 can wear Version 1 (as built) or Version 2 (the pictures' look). Same dial code, only the look changes.
 *  Picked in Project > View > Dial look, or with the link ?dialskin=v2. */
export type DialSkin = 'v1' | 'v2';
const SKIN_KEY = 'zd.dial.skin';
const readSkin = (): DialSkin => {
  try {
    const q = new URLSearchParams(window.location.search).get('dialskin');
    if (q === 'v1' || q === 'v2') { window.localStorage.setItem(SKIN_KEY, q); return q; }
    return window.localStorage.getItem(SKIN_KEY) === 'v1' ? 'v1' : 'v2';   // owner 2026-11-27 "we'll use the flat color ones": Version 2 by default
  } catch { return 'v2'; }
};
let skin: DialSkin = typeof window === 'undefined' ? 'v2' : readSkin();
const skinListeners = new Set<() => void>();
export const setDialSkin = (next: DialSkin): void => {
  skin = next;
  try { window.localStorage.setItem(SKIN_KEY, next); } catch { /* ignore */ }
  skinListeners.forEach((l) => l());
};
export const useDialSkin = (): DialSkin =>
  useSyncExternalStore((l) => { skinListeners.add(l); return () => { skinListeners.delete(l); }; }, () => skin, () => 'v2' as DialSkin);
