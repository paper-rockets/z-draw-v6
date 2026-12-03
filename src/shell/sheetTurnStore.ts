import { useSyncExternalStore } from 'react';

/** Turn in the sheet bar: while on, the joystick and the ring on the sheet move and turn the drawing sheet. */
let turning = false;
const listeners = new Set<() => void>();

export const setSheetTurning = (next: boolean): void => {
  if (turning === next) return;
  turning = next;
  listeners.forEach((l) => l());
};

export const isSheetTurning = (): boolean => turning;

export const useSheetTurning = (): boolean =>
  useSyncExternalStore((l) => { listeners.add(l); return () => { listeners.delete(l); }; }, () => turning, () => false);
