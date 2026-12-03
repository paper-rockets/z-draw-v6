import { isShown, type TourDirector } from '../tourDirector';
import { TourChapter, closeAll, findButton, peek, press } from './types';

/** The little tabs at the top of the Sheet menu (they have no test id or action, so they are found by their menu book id). */
const sheetTab = (page: 'look' | 'operations') =>
  (Array.from(document.querySelectorAll(`[data-testid="sheet-menu"] [data-item="sheet.sheet-task-tabs"][data-go="${page}"]`)) as HTMLElement[])
    .find((el) => el.getClientRects().length > 0) ?? null;

const menuShown = () => Array.from(document.querySelectorAll('[data-testid="sheet-menu"]')).some((el) => isShown(el));

/** Opens the Sheet menu the way a person does: the Sheet button, then Sheet again. Leaves it on the page asked for. */
async function openSheetMenu(d: TourDirector, page: 'look' | 'operations') {
  if (!menuShown()) {
    // The "Where you draw" choices may already be open (a watcher's turn can leave them), and pressing Sheet then would shut them.
    if (!findButton('place-onsheet')) {
      await press(d, 'layout-place');
      await d.wait(500);
    }
    await press(d, 'place-onsheet');
    await d.wait(700);
  }
  if (sheetTab(page)?.getAttribute('aria-pressed') !== 'true') {
    if (!(await d.tapEl(sheetTab(page)))) console.warn('Guided tour: missing Sheet menu tab ' + page);
    await d.wait(600);
  }
}

/** Shuts the Sheet menu with its own close button. */
async function closeSheetMenu(d: TourDirector) {
  const close = document.querySelector('[data-testid="sheet-menu"] [data-close]') as HTMLElement | null;
  if (close && menuShown()) await d.tapEl(close, false);
  // The "Where you draw" choices have their own close button.
  const pickClose = document.querySelector('[data-close][aria-label="Close Where you draw"]') as HTMLElement | null;
  if (pickClose) await d.tapEl(pickClose, false);
  d.spot(null);
  await d.wait(300);
}

/** Back to what a fresh canvas has: one sheet, standing, the menus shut, Draw picked. */
async function tidy(d: TourDirector) {
  while (d.engine.getSheetInfo().count > 1) {
    if (!d.engine.deleteActiveSheet()) break;
  }
  d.engine.setActiveSheetPlane('front');
  await closeSheetMenu(d);
  await closeAll();
  d.setTool('brush');
}

export const SHEETS_CHAPTER: TourChapter = {
  id: 'sheets',
  title: 'Sheets',
  blurb: 'Draw on a flat sheet standing in 3D, and move it.',
  art: 'sheet',
  steps: [
    {
      id: 'sheets-where',
      title: 'Where you draw',
      text: 'The Sheet button picks where lines go: in the air, on the sheet, or on a model.',
      needs: 'layout-place',
      show: (d) => peek(d, 'layout-place', 2800),
      tryIt: { kind: 'tap', target: 'layout-place' },
      tryText: 'Tap Sheet to see the choices.',
      after: async (d) => {
        await closeAll();
        await closeSheetMenu(d);
      },
    },
    {
      id: 'sheets-menu',
      title: 'The sheet menu',
      text: 'Tap Sheet again. Look sets the grid, size and colour. Place moves and turns it.',
      needs: 'layout-place',
      show: async (d) => {
        await openSheetMenu(d, 'look');
        await d.wait(1800);
        await openSheetMenu(d, 'operations');
        await d.wait(1800);
        await closeSheetMenu(d);
      },
    },
    {
      id: 'sheets-turn',
      title: 'Turn the sheet',
      text: 'Floor lays the sheet flat. Front stands it up. The sheet swings to its new place.',
      needs: 'layout-place',
      show: async (d) => {
        await openSheetMenu(d, 'operations');
        await press(d, 'action:sheet.plane.ground');
        await d.wait(1200);
        await press(d, 'action:sheet.plane.front');
        await d.wait(1000);
        await tidy(d);
      },
      watchFirst: true,
      beforeTry: (d) => openSheetMenu(d, 'operations'),
      tryIt: { kind: 'tap', target: 'action:sheet.plane.ground' },
      tryText: 'Tap Floor to lay the sheet flat.',
      after: async (d) => {
        await d.wait(900);
        await tidy(d);
      },
    },
    {
      id: 'sheets-new',
      title: 'A new sheet',
      text: 'New sheet adds one more to draw on. Next jumps to the following sheet.',
      needs: 'layout-place',
      show: async (d) => {
        await openSheetMenu(d, 'operations');
        await press(d, 'action:sheet.add');
        await d.wait(1800);
        await tidy(d);
      },
      watchFirst: true,
      beforeTry: (d) => openSheetMenu(d, 'operations'),
      tryIt: { kind: 'tap', target: 'action:sheet.add' },
      tryText: 'Tap New sheet to add one more.',
      after: async (d) => {
        await d.wait(900);
        await tidy(d);
      },
    },
  ],
};
