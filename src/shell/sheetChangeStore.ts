import { useSyncExternalStore } from 'react';
import type * as THREE from 'three';

/** The sheet whose change marks are showing (double tap on a sheet, owner 2026-11-30), or null. */
let target: THREE.Mesh | null = null;
const listeners = new Set<() => void>();
const set = (next: THREE.Mesh | null) => { if (target === next) return; target = next; listeners.forEach((l) => l()); };

export const openSheetChange = (sheet: THREE.Mesh): void => set(sheet);
export const closeSheetChange = (): void => set(null);
export const getSheetChange = (): THREE.Mesh | null => target;
export const useSheetChange = (): THREE.Mesh | null =>
  useSyncExternalStore((l) => { listeners.add(l); return () => { listeners.delete(l); }; }, () => target, () => null);
