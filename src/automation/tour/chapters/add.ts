import { isShown, type TourDirector } from '../tourDirector';
import { TourChapter, closeAll, peek, pointAt, press } from './types';

/** How many things sit in the scene when the chapter starts, so we know what the chapter added. */
let baseline = 0;

const modelCount = (d: TourDirector) => d.engine.getModelRoot().children.length;

/** The Add menu, if it is open right now. */
const addMenuOpen = () => {
  const el = document.querySelector('[data-testid="panel-create"]');
  return !!el && isShown(el);
};

/** Opens the Add menu (Add is a toggle, so it is pressed only when the menu is closed). */
const openAdd = async (d: TourDirector) => {
  if (!addMenuOpen()) {
    await press(d, 'dock-add');
    await d.wait(600);
  }
};

/** A tile in the Add menu. The tiles share one action, so they are told apart by their value. */
const addTile = (action: string, value: string): HTMLElement | null => {
  const tiles = document.querySelectorAll(
    `[data-testid="panel-create"] [data-action="${action}"][data-choice-value="${JSON.stringify(value).replace(/"/g, '\\"')}"]`,
  );
  return (Array.from(tiles).find((el) => isShown(el)) as HTMLElement | undefined) ?? null;
};

const pressTile = async (d: TourDirector, action: string, value: string) => {
  const ok = await d.tapEl(addTile(action, value));
  if (!ok) console.warn('Guided tour: missing Add menu tile ' + action + ' ' + value);
  return ok;
};

/** Library and Pictures open their own panel in place of the Add menu. closeAll leaves it open, so press its own Close. */
const closeBoards = async (d: TourDirector) => {
  for (const id of ['panel-model-library', 'reference-board']) {
    const x = document.querySelector(`[data-testid="${id}"] [data-close="true"]`) as HTMLElement | null;
    if (x && isShown(x)) {
      await d.tapEl(x, false);
      await d.wait(300);
    }
  }
  await closeAll();
};

/** Takes back whatever the chapter added, with Undo. */
const takeBack = async (d: TourDirector) => {
  for (let i = 0; i < 4 && modelCount(d) > baseline; i++) {
    if (!(await press(d, 'tool-undo'))) return;
    await d.wait(500);
  }
};

export const ADD_CHAPTER: TourChapter = {
  id: 'add',
  title: 'Add things',
  blurb: 'Put shapes, models and pictures in the scene.',
  art: 'add',
  setup: async (d) => {
    baseline = modelCount(d);
  },
  steps: [
    {
      id: 'add-menu',
      title: 'The Add button',
      text: 'Add opens a menu to put things into the scene: shapes, 3D models and pictures.',
      needs: 'dock-add',
      show: (d) => peek(d, 'dock-add', 3200),
      tryIt: { kind: 'tap', target: 'dock-add' },
      tryText: 'Tap Add to open its menu.',
      after: async () => {
        await closeAll();
      },
    },
    {
      id: 'add-shape',
      title: 'Add a shape',
      text: 'Tap a shape and it appears in the scene. It is a solid form you can paint on.',
      needs: 'dock-add',
      show: async (d) => {
        await openAdd(d);
        await pressTile(d, 'add.model_primitive', 'sphere');
        await d.wait(1800);
        d.spot(null);
        await takeBack(d);
        await d.wait(400);
        await closeAll();
        d.setTool('brush');
      },
      watchFirst: true,
      beforeTry: (d) => openAdd(d),
      tryIt: { kind: 'tap', target: 'action:add.model_primitive' },
      tryText: 'Tap any shape in the menu.',
      after: async (d) => {
        await d.wait(600);
        await takeBack(d);
        await closeAll();
        d.setTool('brush');
      },
    },
    {
      id: 'add-library',
      title: 'Ready-made models',
      text: 'Library holds 3D models that come with the app. Tap one to put it in your scene.',
      needs: 'dock-add',
      show: async (d) => {
        await openAdd(d);
        if (await pressTile(d, 'add.file', 'library')) await d.wait(3200);
        d.spot(null);
        await closeBoards(d);
        await d.wait(300);
      },
    },
    {
      id: 'add-picture',
      title: 'A picture to trace',
      text: 'Pictures adds a picture you can trace over. Upload picks one from your device.',
      needs: 'dock-add',
      show: async (d) => {
        await openAdd(d);
        if (await pressTile(d, 'add.file', 'reference')) {
          await d.wait(700);
          // Only pointed at: Upload would open the device's file window.
          await pointAt(d, 'action:reference.upload');
          await d.wait(2200);
        }
        d.spot(null);
        await closeBoards(d);
        d.setTool('brush');
        await d.wait(300);
      },
    },
  ],
};

