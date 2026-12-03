/**
 * Brush presets of the open project (Feather-style "Brush Preset"). A tiny store with listeners:
 * the list is saved inside the project file and the autosave (engineProject.ts), and reset for a new project.
 */
import { useSyncExternalStore } from 'react';
import type { BrushSettings } from '../types';
import { BrushPresetEntry, makeStarterPresets } from './starterBrushes';

export type { BrushPresetEntry } from './starterBrushes';

/** Sent on window when the person changes the list, so the autosave runs. */
export const BRUSH_PRESETS_CHANGED_EVENT = 'zd:brush-presets-changed';
const LEGACY_KEY = 'zd.myBrushes';
const LEGACY_COPIED_KEY = 'zd.myBrushes.copied';

type Listener = () => void;

let presets: BrushPresetEntry[] = makeStarterPresets();
const listeners = new Set<Listener>();

function notify(): void {
  for (const listener of listeners) {
    try {
      listener();
    } catch (e) {
      console.warn('Brush preset listener error:', e);
    }
  }
}

export function getBrushPresets(): BrushPresetEntry[] {
  return presets;
}

/** Replaces the list. `save` true = the person changed it, so ask for an autosave. */
export function setBrushPresets(next: BrushPresetEntry[], save = true): void {
  presets = next;
  notify();
  if (save && typeof window !== 'undefined') window.dispatchEvent(new Event(BRUSH_PRESETS_CHANGED_EVENT));
}

export function subscribeBrushPresets(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useBrushPresets(): BrushPresetEntry[] {
  return useSyncExternalStore(subscribeBrushPresets, getBrushPresets, getBrushPresets);
}

/** A new or empty project: back to the starter brushes. */
export function resetBrushPresetsToStarters(): void {
  setBrushPresets(makeStarterPresets(), false);
}

/** Checks a list read from a project file; anything unreadable is dropped. */
function cleanList(raw: unknown): BrushPresetEntry[] {
  if (!Array.isArray(raw)) return [];
  const out: BrushPresetEntry[] = [];
  for (const item of raw) {
    if (!item || typeof item.id !== 'string') continue;
    const name = typeof item.name === 'string' ? item.name : 'Brush';
    if (typeof item.starterId === 'string') out.push({ id: item.id, name, starterId: item.starterId });
    else if (item.settings && typeof item.settings === 'object') out.push({ id: item.id, name, settings: item.settings });
  }
  return out;
}

/** The list for the project file. */
export function exportBrushPresets(): BrushPresetEntry[] {
  return presets.map((entry) => ({ ...entry }));
}

/** A project was opened: its own list, or the starters when it was saved before presets existed. */
export function importBrushPresets(raw: unknown): void {
  setBrushPresets(Array.isArray(raw) ? cleanList(raw) : makeStarterPresets(), false);
}

export function newPresetId(): string {
  return `bp${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;
}

/** Everything that makes the brush look like it does, without the live texture object (not storable). */
export function snapshotBrush(settings: BrushSettings): Partial<BrushSettings> {
  const { matcapTexture: _texture, ...plain } = settings;
  return JSON.parse(JSON.stringify(plain));
}

/** One time only: brushes saved on this device (old "My brushes") are added to the open project's list. */
export function adoptLegacyMyBrushes(): void {
  try {
    if (localStorage.getItem(LEGACY_COPIED_KEY)) return;
    const raw = JSON.parse(localStorage.getItem(LEGACY_KEY) || '[]');
    localStorage.setItem(LEGACY_COPIED_KEY, '1');
    const old = cleanList(raw).filter((entry) => entry.settings);
    if (old.length === 0) return;
    const known = new Set(presets.map((entry) => entry.id));
    const added = old.filter((entry) => !known.has(entry.id));
    if (added.length > 0) setBrushPresets([...presets, ...added]);
  } catch (_) {}
}
