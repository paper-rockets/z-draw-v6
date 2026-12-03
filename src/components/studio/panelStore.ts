/**
 * Studio panel coordinator.
 *
 * The zone law allows exactly one bottom sheet open at a time — opening one closes
 * any other. That is a single global fact, not per-component state, so it lives in
 * a tiny pub/sub rather than a React context that would
 * re-render the whole Studio tree on every open and close.
 */

import { useSyncExternalStore } from 'react';

/** Pro-mode rail modes. Each corresponds to one contextual panel. */
export type ProMode = 'select' | 'draw' | 'create' | 'deform' | 'layers';

/** Every sheet or panel the Studio can raise. Add here, not as a loose string. */
export type SheetId =
  | 'erase'
  | 'colour'
  | 'size'
  | 'opacity'
  | 'fx'
  | 'brushes'
  | 'brush-editor'
  | 'shapes'
  | 'settings'
  | 'where'
  | 'project'
  | 'view'
  | 'camera'
  | 'more'
  | 'moretools'
  | 'shortcuts'
  | 'help'
  | ProMode
  | null;

/** Destinations inside the single shared More tools area. */
export type MoreToolId =
  | 'mannequins'
  | 'guides'
  | 'loft'
  | 'liquify'
  | 'reference'
  | 'lighting'
  | 'ar'
  | 'tour'
  | 'shortcuts'
  | 'keypad'
  | 'mirror'
  | 'smooth'
  | 'clay'
  | 'harmony';

type Listener = () => void;

let openSheet: SheetId = null;
let studioShelfOpen = false;
let moreToolsHighlight: MoreToolId | null = null;
const listeners = new Set<Listener>();

function notify(): void {
  for (const listener of listeners) {
    try {
      listener();
    } catch (e) {
      console.warn('Sheet listener error:', e);
    }
  }
}

export function getOpenSheet(): SheetId {
  return openSheet;
}

/** Opening a sheet implicitly closes whichever one was open. */
export function openSheetId(id: Exclude<SheetId, null>): void {
  if (openSheet === id) return;
  openSheet = id;
  notify();
}

export function closeSheet(): void {
  if (openSheet === null) return;
  openSheet = null;
  notify();
}

/** Tapping the button of an already-open sheet closes it. */
export function toggleSheet(id: Exclude<SheetId, null>): void {
  if (openSheet === id) closeSheet();
  else openSheetId(id);
}

export function subscribeSheet(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useOpenSheet(): SheetId {
  return useSyncExternalStore(subscribeSheet, getOpenSheet, getOpenSheet);
}

/** Floating tool shelves also occlude navigation controls. */
export function setStudioShelfOpen(open: boolean): void {
  if (studioShelfOpen === open) return;
  studioShelfOpen = open;
  notify();
}

export function useStudioShelfOpen(): boolean {
  return useSyncExternalStore(subscribeSheet, () => studioShelfOpen, () => false);
}

/**
 * Every occasional-tool launcher routes here, so there is exactly one More tools
 * area. The optional destination is highlighted when the area opens.
 */
export function openMoreTools(highlight: MoreToolId | null = null): void {
  // New layout: there is no More tools list; a named tool opens straight away.
  if (highlight && runTool(highlight)) return;
  moreToolsHighlight = highlight;
  openSheet = 'moretools';
  notify();
}

let toolRunners: Partial<Record<MoreToolId, () => void>> | null = null;

/**
 * The occasional tools (lights, bend, mirror plane, studios...) registered once by
 * MoreToolsPanel, so any menu can open one directly without passing callbacks around.
 * Set to null while the tool launchers are unmounted.
 */
export function setToolRunners(runners: Partial<Record<MoreToolId, () => void>> | null): void {
  toolRunners = runners;
}

/** Opens one occasional tool. Returns false when no runner is registered for it. */
export function runTool(id: MoreToolId): boolean {
  const run = toolRunners?.[id];
  if (!run) return false;
  run();
  return true;
}

export function useMoreToolsHighlight(): MoreToolId | null {
  return useSyncExternalStore(subscribeSheet, () => moreToolsHighlight, () => null);
}

let addPanelNotice: string | null = null;

/** Opens Add with a short explanation at the top (e.g. Guide Rail chosen with no guide yet). */
export function openAddWithNotice(notice: string | null): void {
  addPanelNotice = notice;
  openSheet = 'create';
  notify();
}

export function useAddPanelNotice(): string | null {
  return useSyncExternalStore(subscribeSheet, () => (openSheet === 'create' ? addPanelNotice : null), () => null);
}

/** Clears the Add notice once Add closes, so the next ordinary visit shows none. */
subscribeSheet(() => {
  if (openSheet !== 'create' && addPanelNotice !== null) addPanelNotice = null;
});

let navigatorCoveredByPanel = false;

/**
 * True while an open panel sits where the 3D navigator lives, so the navigator
 * is temporarily tucked away. The panel then offers a View controls button.
 */
export function setNavigatorCoveredByPanel(covered: boolean): void {
  if (navigatorCoveredByPanel === covered) return;
  navigatorCoveredByPanel = covered;
  notify();
}

export function useNavigatorCoveredByPanel(): boolean {
  return useSyncExternalStore(subscribeSheet, () => navigatorCoveredByPanel, () => false);
}

/** New layout: the Scene panel's tabs. "view" is its own sheet that shows the same tab row. */
export type SceneTab = 'groups' | 'pictures' | 'scene' | 'view';
let sceneTab: SceneTab = 'groups';

export function getSceneTab(): SceneTab {
  return sceneTab;
}

/** Shows one Scene tab, opening the Scene panel (or the View sheet) as needed. */
export function openSceneTab(tab: SceneTab): void {
  sceneTab = tab === 'pictures' ? 'groups' : tab; // Pictures tab removed (owner 2026-11-17): Layers only
  openSheet = tab === 'view' ? 'view' : 'layers';
  notify();
}

export function useSceneTab(): SceneTab {
  return useSyncExternalStore(subscribeSheet, () => sceneTab, () => 'groups');
}
