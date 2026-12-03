import { useSyncExternalStore } from 'react';

/** Quiet layout: the Guide button (top right) opens one panel holding Sheet, Surface / In the air and the guide tools. */
let open = false;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

export const setGuidePanel = (next: boolean) => {
  if (open === next) return;
  open = next;
  emit();
};
export const toggleGuidePanel = () => setGuidePanel(!open);

export const useGuidePanel = (): boolean =>
  useSyncExternalStore(
    (cb) => { listeners.add(cb); return () => { listeners.delete(cb); }; },
    () => open,
    () => false,
  );
