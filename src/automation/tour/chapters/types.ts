import { isShown, type TourDirector } from '../tourDirector';
import { closeSheet } from '../../../components/studio/panelStore';

/**
 * Guided tour (2026-11-22). The tour is cut into chapters, one small file each.
 * A chapter is a list of steps; a step names the real button it is about (its test id), so when
 * a button moves or a menu changes, only that step's few lines need editing.
 */

/** What the watcher has to do in "Try it yourself" for the step to count as done. */
export type TryIt =
  | { kind: 'tap'; target: string }
  | { kind: 'strokes' }
  | { kind: 'erase' }
  | { kind: 'turn' }
  | { kind: 'zoom' };

export interface SampleStep {
  id: string;
  title: string;
  /** What the card says while the move is shown. */
  text: string;
  /** Skip the step when this button is not on the screen (for example on a phone). A button name, see selectorOf. */
  needs?: string;
  /** Plays the move on the real app. */
  show: (d: TourDirector) => Promise<void>;
  tryIt?: TryIt;
  /** What the card says when it is the watcher's turn. */
  tryText?: string;
  /**
   * With "Try it yourself" on, a tap step normally skips `show` and only points at the button.
   * Set this when the move needs to be seen first (more than one press, or something that changes).
   */
  watchFirst?: boolean;
  /** Gets the screen ready for the watcher's turn, for example opens the menu the row is in. */
  beforeTry?: (d: TourDirector) => Promise<void>;
  /** Tidies up after the watcher's turn (close the menu they opened, pick Draw again). */
  after?: (d: TourDirector) => Promise<void> | void;
}

export interface TourChapter {
  id: string;
  title: string;
  blurb: string;
  /** Which small picture the chapter card shows. The first three move; the others are a plain icon for now. */
  art: 'draw' | 'brush' | 'look' | 'sheet' | 'add' | 'select' | 'layers' | 'light' | 'mirror' | 'save' | 'moves' | 'show';
  /** Gets the canvas ready before the first step (for example a few lines to look at). */
  setup?: (d: TourDirector) => Promise<void>;
  steps: SampleStep[];
}

/** Panels that the usual "close the open menu" does not reach: each is shut with its own close button. */
const OWN_CLOSE_BUTTONS = [
  '[data-testid="panel-color"] [data-testid="panel-close"]',
  '[data-testid="panel-model-library"] [data-close="true"]',
  '[data-testid="reference-board"] [data-close="true"]',
  '[data-testid="sheet-menu"] [data-close]',
  '[data-close][aria-label="Close Where you draw"]',
];

/** Closes whatever menu is open: the colour picker, the model library, the picture board and the sheet menu included. */
export const closeAll = async () => {
  for (const selector of OWN_CLOSE_BUTTONS) {
    const close = document.querySelector(selector) as HTMLElement | null;
    if (close && close.getBoundingClientRect().width > 2) close.click();
  }
  closeSheet();
};

/**
 * A button's name is one of two things:
 * - its test id, for example 'tool-draw' (the data-testid on the button), or
 * - for a row inside a menu, its action from the menu book, written 'action:project.open_help'
 *   (the data-action every menu kit row carries). Many menu rows have no test id, so use this.
 */
export const selectorOf = (name: string) =>
  name.startsWith('action:') ? `[data-action="${name.slice(7)}"]` : `[data-testid="${name}"]`;

/** The button with that name, if it is on the screen right now. */
export const findButton = (name: string): HTMLElement | null =>
  (Array.from(document.querySelectorAll(selectorOf(name))).find((el) => isShown(el)) as HTMLElement | undefined) ?? null;

/** Presses a real button. A button that is not there is a loud warning, so a moved button is noticed. */
export async function press(d: TourDirector, name: string, spotlight?: boolean): Promise<boolean> {
  const ok = await d.tapEl(findButton(name), spotlight);
  if (!ok) console.warn('Guided tour: missing button ' + name);
  return ok;
}

/** Lights the button, taps it so its menu really opens, waits, then closes the menu again. */
export const peek = async (d: TourDirector, name: string, holdMs = 2400) => {
  if (!(await press(d, name))) {
    await d.wait(2000);
    return;
  }
  await d.wait(holdMs);
  await closeAll();
  d.spot(null);
  await d.wait(300);
};

/** Moves the hand to a button and lights it, without pressing it. */
export const pointAt = async (d: TourDirector, name: string) => {
  const el = d.spotEl(findButton(name));
  if (!el) {
    console.warn('Guided tour: missing button ' + name);
    return;
  }
  const r = el.getBoundingClientRect();
  await d.moveTo(r.left + r.width / 2, r.top + r.height / 2, 700);
  await d.wait(500);
};
