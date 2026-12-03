import { isShown, type TourDirector } from '../tourDirector';
import { TourChapter, closeAll, findButton, pointAt, press } from './types';

/** Points of the line the chapter draws. It sits low, so the card does not cover it. */
const LINE: [number, number][] = [[-1.2, 1.0], [-0.5, 0.7], [0.3, 1.1], [1.1, 0.8]];
/** A spot right on that line, to tap. */
const ON_LINE: [number, number] = [-0.5, 0.7];

const selectIsOn = () => findButton('tool-select')?.getAttribute('aria-pressed') === 'true';

/** True while something is picked (the bar with the Actions button is on screen). */
const somethingPicked = () => !!findButton('select-workspace');

/** The Actions menu, if it is open right now. */
const actionsOpen = () => {
  const el = document.querySelector('[data-testid="selection-workspace"]');
  return !!el && isShown(el);
};

/** Makes sure Select is the tool in use (it is pressed only when it is not, because pressing it again just shuts its menu). */
const ensureSelect = async (d: TourDirector) => {
  if (!selectIsOn()) {
    await press(d, 'tool-select');
    await d.wait(500);
  }
  // On a phone the Select menu sits over the sheet.
  await closeAll();
  d.spot(null);
};

/** Makes sure the line is picked. */
const ensurePicked = async (d: TourDirector) => {
  await ensureSelect(d);
  if (!somethingPicked()) {
    await d.canvasTap(ON_LINE);
    await d.wait(900);
  }
};

/** Shuts the Actions menu by pressing Actions again. */
const closeActions = async (d: TourDirector) => {
  if (actionsOpen()) {
    await press(d, 'select-workspace', false);
    await d.wait(400);
  }
};

/** Back to a plain sheet: menu shut, nothing picked, Draw picked. */
const tidy = async (d: TourDirector) => {
  await closeActions(d);
  await closeAll();
  d.spot(null);
  d.setTool('brush');
  await d.wait(400);
};

export const SELECT_CHAPTER: TourChapter = {
  id: 'select',
  title: 'Select and move',
  blurb: 'Pick something you drew, then move or copy it.',
  art: 'select',
  setup: async (d) => {
    await d.stroke(LINE, 1200);
    await d.wait(400);
  },
  steps: [
    {
      id: 'select-tool',
      title: 'The Select tool',
      text: 'Select lets you pick things you drew, so you can change them.',
      needs: 'tool-select',
      show: async (d) => {
        await press(d, 'tool-select');
        await d.wait(2600);
        d.spot(null);
        await closeAll();
      },
      tryIt: { kind: 'tap', target: 'tool-select' },
      tryText: 'Tap Select.',
      after: async () => {
        await closeAll();
      },
    },
    {
      id: 'select-pick',
      title: 'Pick a line',
      text: 'With Select on, tap a line. It turns blue, and a bar at the top shows what is picked.',
      needs: 'tool-select',
      show: async (d) => {
        await ensureSelect(d);
        await d.canvasTap(ON_LINE);
        await d.wait(2200);
      },
    },
    {
      id: 'select-move',
      title: 'Move it',
      text: 'Press on the picked line and drag. It moves with your pen.',
      needs: 'tool-select',
      show: async (d) => {
        await ensurePicked(d);
        await d.canvasDrag(ON_LINE, [0.5, 0.2], 1300);
        await d.wait(1200);
        // Put the line back where it was.
        await press(d, 'tool-undo', false);
        await d.wait(900);
        d.spot(null);
      },
    },
    {
      id: 'select-actions',
      title: 'Copy or delete',
      text: 'Actions in the top bar holds Copy, Duplicate and Delete for what is picked.',
      needs: 'tool-select',
      show: async (d) => {
        await ensurePicked(d);
        await press(d, 'select-workspace');
        await d.wait(1200);
        await pointAt(d, 'action:selection.duplicate');
        await d.wait(900);
        await pointAt(d, 'action:selection.delete');
        await d.wait(1200);
        d.spot(null);
        await tidy(d);
      },
      tryIt: { kind: 'tap', target: 'select-workspace' },
      tryText: 'Tap Actions to see what you can do.',
      beforeTry: async (d) => {
        await ensurePicked(d);
      },
      after: async (d) => {
        await tidy(d);
      },
    },
  ],
};
