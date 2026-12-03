import { isShown, type TourDirector } from '../tourDirector';
import { TourChapter, closeAll, press } from './types';

/** How many strokes the sheet had when the chapter began, so the chapter can take its own lines away again. */
let startStrokes = 0;

const shownOf = (selector: string): HTMLElement | null =>
  (Array.from(document.querySelectorAll(selector)).find((el) => isShown(el)) as HTMLElement | undefined) ?? null;

/** The Mirror menu, if it is open right now. */
const mirrorOpen = () => !!shownOf('[data-testid="mirror-panel"]');

/** The X tile of the Mirror axis row (the three axis tiles share one action, so it is found by its word). */
const xTile = () =>
  (Array.from(document.querySelectorAll('[data-testid="mirror-panel"] [data-action="mirror.axis.toggle"]')) as HTMLElement[]).find(
    (el) => isShown(el) && (el.textContent || '').trim() === 'X',
  ) ?? null;

/** Opens the Mirror menu (the Mirror button is a toggle, so it is pressed only when the menu is closed). */
async function openMirror(d: TourDirector) {
  if (!mirrorOpen()) {
    await press(d, 'tool-mirror');
    await d.wait(600);
  }
}

/** The Ruler and Snap shapes switches of Line help, when that menu is open. */
const lineSwitches = () =>
  (Array.from(
    document.querySelectorAll('[data-testid="panel-shapes"] [role="switch"], [data-testid="panel-shapes"] [aria-checked]'),
  ) as HTMLElement[]).filter(
    (el) =>
      isShown(el) &&
      ['brush.straight_line.toggle', 'brush.shape_recognition.toggle'].includes(el.closest('[data-action]')?.getAttribute('data-action') || el.getAttribute('data-action') || ''),
  );

/** Switches Ruler and Snap shapes off if either one is on (the Line help menu must be open). */
async function straightOff(d: TourDirector) {
  for (const sw of lineSwitches()) {
    if (sw.getAttribute('aria-checked') === 'true') {
      await d.tapEl(sw, false);
      await d.wait(300);
    }
  }
}

/** Opens Line help by pressing Draw (it opens when Draw is already the tool in use). */
async function openLineHelp(d: TourDirector) {
  if (!shownOf('[data-testid="panel-shapes"]')) {
    await press(d, 'tool-draw');
    await d.wait(700);
  }
}

/** Takes away the lines the chapter drew, shuts the menus and picks Draw. Mirror itself is switched off by its own step. */
async function tidy(d: TourDirector) {
  await closeAll();
  d.spot(null);
  for (let i = 0; i < 6 && d.engine.getStrokeCount() > startStrokes; i++) {
    if (!(await press(d, 'tool-undo', false))) break;
    await d.wait(500);
  }
  d.spot(null);
  d.setTool('brush');
  await d.wait(300);
}

/** Turns Mirror off from its menu (the Off tile) and shuts the menu. */
async function mirrorOff(d: TourDirector) {
  await openMirror(d);
  await press(d, 'action:mirror.axis.clear');
  await d.wait(900);
}

export const MIRROR_CHAPTER: TourChapter = {
  id: 'mirror',
  title: 'Mirror and helpers',
  blurb: 'Draw one side and get the other for free, and keep lines tidy.',
  art: 'mirror',
  setup: async (d) => {
    startStrokes = d.engine.getStrokeCount();
  },
  steps: [
    {
      id: 'mirror-on',
      title: 'Mirror',
      text: 'Mirror draws a copy of your line on the other side. Pick X, then draw on the left and the right half appears too.',
      needs: 'tool-mirror',
      show: async (d) => {
        startStrokes = Math.min(startStrokes, d.engine.getStrokeCount());
        await openMirror(d);
        await d.tapEl(xTile());
        await d.wait(700);
        await closeAll();
        d.spot(null);
        await d.wait(300);
        await d.stroke([[-1.9, 1.3], [-1.4, 0.8], [-0.9, 1.2], [-0.4, 0.8]], 1400);
        await d.wait(1600);
      },
      tryIt: { kind: 'strokes' },
      tryText: 'Now you: draw a line on the left side. Watch the other side copy it.',
      after: async (d) => {
        await d.wait(900);
        await closeAll();
        d.spot(null);
      },
    },
    {
      id: 'mirror-off',
      title: 'Mirror off',
      text: 'Choose Off in the Mirror menu to go back to drawing one line at a time.',
      needs: 'tool-mirror',
      show: async (d) => {
        await mirrorOff(d);
        await closeAll();
        d.spot(null);
        await d.wait(300);
        await tidy(d);
      },
      watchFirst: true,
      beforeTry: (d) => openMirror(d),
      tryIt: { kind: 'tap', target: 'action:mirror.axis.clear' },
      tryText: 'Tap Off to switch Mirror off.',
      after: async (d) => {
        await d.wait(700);
        await tidy(d);
      },
    },
    {
      id: 'mirror-line-help',
      title: 'The Draw menu',
      text: 'The Draw menu makes shaky lines smoother with Steady hand. Ruler makes every line straight. Both are off until you turn them on.',
      needs: 'tool-draw',
      show: async (d) => {
        await openLineHelp(d);
        await d.wait(3200);
        await straightOff(d);
        d.spot(null);
        await tidy(d);
      },
      tryIt: { kind: 'tap', target: 'tool-draw' },
      tryText: 'Tap Draw to open the Draw menu.',
      after: async (d) => {
        await d.wait(600);
        await straightOff(d);
        await tidy(d);
      },
    },
  ],
};
