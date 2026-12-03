import type { TourStep } from './tourSteps';
import type { TourDirector } from './tourDirector';

// Short guided tour (owner 2026-11-14): the basics only, each step lights a real button on the current screen.
// Button test ids as the toolbar really has them (checked with scripts/menu-overhaul/list-layout-ids.mjs).

const closeColour = async (d: TourDirector) => {
  const close = document.querySelector('[data-testid="panel-color"] [data-testid="panel-close"]') as HTMLElement | null;
  if (!(await d.tapEl(close, false))) d.closeMenus();
};

/** Lights the button, taps it so its menu really opens, waits, then closes the menu again. */
const peek = async (d: TourDirector, testId: string, closeIt?: (d: TourDirector) => Promise<void>) => {
  if (!(await d.tap(testId))) {
    d.spot(testId);
    await d.wait(2200);
    return;
  }
  await d.wait(2400);
  if (closeIt) await closeIt(d);
  else d.closeMenus();
  await d.wait(300);
};

export const BASICS_STEPS: TourStep[] = [
  {
    id: 'basics-welcome',
    title: 'Quick tour',
    text: 'A short look at the main buttons. Your own drawing is put away and comes back at the end.',
    run: async (d) => {
      d.spot(null);
      await d.wait(3000);
    },
  },
  {
    id: 'basics-draw',
    title: 'Draw',
    text: 'It is on the left bar. Put the pen on the sheet and draw a line.',
    needs: 'tool-draw',
    run: async (d) => {
      await d.tap('tool-draw');
      d.spot(null);
      await d.stroke([[-1.2, -0.6], [-0.6, -1.0], [0.2, -0.7], [0.9, -0.9], [1.3, -0.4]], 1600);
      await d.wait(300);
    },
  },
  {
    id: 'basics-brush',
    title: 'Brush',
    text: 'Opens the list of brushes. Pick one and its name shows next to the heading.',
    needs: 'layout-brush',
    run: async (d) => {
      await peek(d, 'layout-brush');
    },
  },
  {
    id: 'basics-colour',
    title: 'Colour',
    text: 'Opens the colour picker. Pick a colour and your next lines use it.',
    needs: 'dock-color',
    run: async (d) => {
      await peek(d, 'dock-color', closeColour);
      d.spot(null);
      await d.stroke([[-1.2, 0.2], [-0.3, 0.6], [0.5, 0.3], [1.3, 0.7]], 1500);
    },
  },
  {
    id: 'basics-size',
    title: 'Size and opacity',
    text: 'The two small buttons under Sheet set how thick and how see-through the line is.',
    needs: 'layout-brushsize',
    run: async (d) => {
      await peek(d, 'layout-brushsize');
      if (d.find('layout-opacity')) await peek(d, 'layout-opacity');
    },
  },
  {
    id: 'basics-erase',
    title: 'Erase',
    text: 'Removes lines. Rub across one, then go back to Draw.',
    needs: 'tool-erase',
    run: async (d) => {
      await d.tap('tool-erase');
      d.spot(null);
      await d.stroke([[-1.4, 0.45], [1.4, 0.45]], 1100, 'eraser');
      await d.tap('tool-draw', false);
    },
  },
  {
    id: 'basics-sheet',
    title: 'Where you draw',
    text: 'The Sheet button chooses where lines go: in the air, on the sheet or on a model. Lines only draw on the sheet, not in the empty grey.',
    needs: 'layout-place',
    run: async (d) => {
      await peek(d, 'layout-place');
    },
  },
  {
    id: 'basics-add',
    title: 'Add',
    text: 'Puts shapes, models and lights in the scene. Tap a light to change it.',
    needs: 'dock-add',
    run: async (d) => {
      await peek(d, 'dock-add');
    },
  },
  {
    id: 'basics-layers',
    title: 'Layers',
    text: 'Keeps parts of the drawing apart so you can hide or move one.',
    needs: 'top-layers',
    run: async (d) => {
      await peek(d, 'top-layers');
    },
  },
  {
    id: 'basics-view',
    title: 'View',
    text: 'View (bottom left) turns the camera to the front, side or top. Project > Replay plays your drawing back. Double tap empty space for a straight view, then press Back.',
    needs: 'layout-camera',
    run: async (d) => {
      await peek(d, 'layout-camera');
    },
  },
];
