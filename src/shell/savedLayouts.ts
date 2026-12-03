/**
 * Saved layouts on this device (owner 2026-11-01): three slots (Phone, Tablet, Other). Each keeps the App size and which side bars are
 * swiped away. Picking a slot applies it at once; changing App size or swiping a bar saves into the slot in use, so the next visit
 * opens the same way. A device that has never chosen starts on Phone or Tablet by its screen size.
 */
import { readAppSize, writeAppSize, readBarSize, writeBarSize, type AppSize } from './appSize';

export type MovedBars = Record<string, { x: 'left' | 'right'; y: number }>;
export interface LayoutSlot { appSize: AppSize; barSize?: AppSize; away: string[]; moved?: MovedBars }
interface Store { active: number; slots: LayoutSlot[] }
export const SLOT_NAMES = ['Phone', 'Tablet', 'Other'] as const;
export const LAYOUT_SLOT_EVENT = 'zd:layout-slot';
const KEY = 'zd_layout_slots';
const AWAY_KEY = 'zd.bars.away';
const MOVED_KEY = 'zd.bars.moved';
export const readMovedBars = (): MovedBars => { try { const v = JSON.parse(localStorage.getItem(MOVED_KEY) || '{}'); return v && typeof v === 'object' ? v : {}; } catch { return {}; } };
export const writeMovedBars = (m: MovedBars) => { try { localStorage.setItem(MOVED_KEY, JSON.stringify(m)); } catch { /* storage unavailable */ } };

const readAway = (): string[] => { try { const v = JSON.parse(localStorage.getItem(AWAY_KEY) || '[]'); return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : []; } catch { return []; } };
const writeAway = (away: string[]) => { try { localStorage.setItem(AWAY_KEY, JSON.stringify(away)); } catch { /* storage unavailable */ } };

const firstStore = (): Store => {
  const small = Math.min(window.innerWidth, window.innerHeight) < 600;
  const here: LayoutSlot = { appSize: readAppSize(), barSize: readBarSize(), away: readAway(), moved: readMovedBars() };
  const slots: LayoutSlot[] = [0, 1, 2].map(() => ({ ...here, away: [...here.away] }));
  return { active: small ? 0 : 1, slots };
};

const read = (): Store => {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (raw && Array.isArray(raw.slots) && raw.slots.length === 3 && Number.isInteger(raw.active)) return raw as Store;
  } catch { /* fall through to a first store */ }
  return firstStore();
};
const write = (s: Store) => { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* storage unavailable: lasts this visit only */ } };

export const activeSlot = (): number => read().active;

/** Apply a slot: App size and swiped-away bars, then tell the open menus. */
export const chooseSlot = (index: number): void => {
  const store = read();
  const slot = store.slots[index]; if (!slot) return;
  store.active = index; write(store);
  writeAppSize(slot.appSize);
  writeBarSize(slot.barSize ?? slot.appSize);
  writeAway(slot.away);
  writeMovedBars(slot.moved ?? {});
  window.dispatchEvent(new Event(LAYOUT_SLOT_EVENT));
};

/** Keep the slot in use in step with what the owner just changed. */
export const saveIntoActiveSlot = (): void => {
  const store = read();
  store.slots[store.active] = { appSize: readAppSize(), barSize: readBarSize(), away: readAway(), moved: readMovedBars() };
  write(store);
};

/** Put every bar back where the layout file placed it (and bring back swiped-away bars). */
export const resetBars = (): void => { writeMovedBars({}); writeAway([]); saveIntoActiveSlot(); window.dispatchEvent(new Event(LAYOUT_SLOT_EVENT)); };
