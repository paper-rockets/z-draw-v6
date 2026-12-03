import { isShown, type TourDirector } from '../tourDirector';
import { TourChapter, closeAll, peek, press } from './types';

/** How many layers the drawing had when the chapter began its work, so the chapter can take its own away again. */
let startCount = 0;

const PANEL = '[data-testid="panel-layers"]';

const shownOf = (selector: string): HTMLElement | null =>
  (Array.from(document.querySelectorAll(selector)).find((el) => isShown(el)) as HTMLElement | undefined) ?? null;

/** The Layers menu, if it is open right now. */
const menuOpen = () => !!shownOf(PANEL);

/** The layer rows of the list page, top row first (a new layer is added at the top). */
const layerRows = () =>
  (Array.from(document.querySelectorAll(`${PANEL} [data-action="scene.layer.select"][data-active]`)) as HTMLElement[]).filter((el) => isShown(el));

/** The "Layer actions" row of the list page (a row that opens another page, so it has no action). */
const actionsRow = () => shownOf(`${PANEL} [data-go="layer-actions"]`);

/** The Visible switch of the Layer actions page. */
const visibleSwitch = () => shownOf(`${PANEL} [role="switch"][data-action="scene.layer.visibility.toggle"]`);

const backButton = () => shownOf(`${PANEL} [data-back="true"]`);

/** Opens the Layers menu (the Layers button is a toggle, so it is pressed only when the menu is closed). */
async function openLayers(d: TourDirector) {
  if (!menuOpen()) {
    await press(d, 'top-layers');
    await d.wait(600);
  }
}

/** Leaves the menu on the list page (the layers and New layer). */
async function toListPage(d: TourDirector) {
  await openLayers(d);
  if (!actionsRow() && backButton()) {
    await d.tapEl(backButton());
    await d.wait(500);
  }
}

/** Leaves the menu on the Layer actions page (Visible, Delete layer and the rest). */
async function toActionsPage(d: TourDirector) {
  await openLayers(d);
  if (!visibleSwitch()) {
    if (!(await d.tapEl(actionsRow()))) console.warn('Guided tour: missing Layer actions row');
    await d.wait(600);
  }
}

/** Opens the list page and remembers how many layers there are before the chapter adds one. */
async function openAndCount(d: TourDirector) {
  await toListPage(d);
  startCount = layerRows().length;
}

/** Shows the line again if a layer was left hidden. */
async function showAgain(d: TourDirector) {
  await toActionsPage(d);
  const sw = visibleSwitch();
  if (sw && sw.getAttribute('aria-checked') === 'false') {
    await d.tapEl(sw);
    await d.wait(500);
  }
}

/** Takes away the layers the chapter added, picks the first layer again, shuts the menu and picks Draw. */
async function tidy(d: TourDirector) {
  await toListPage(d);
  for (let i = 0; i < 4 && startCount > 0 && layerRows().length > startCount; i++) {
    // The newest layer is the top row. Pick it, open its actions and press Delete layer.
    await d.tapEl(layerRows()[0], false);
    await d.wait(500);
    await toActionsPage(d);
    await press(d, 'action:scene.layer.delete');
    await d.wait(600);
    await toListPage(d);
  }
  // The first layer is the bottom row.
  const rows = layerRows();
  const first = rows[rows.length - 1];
  if (first && first.getAttribute('data-active') !== 'true') {
    await d.tapEl(first, false);
    await d.wait(400);
  }
  d.spot(null);
  await closeAll();
  d.setTool('brush');
  await d.wait(300);
}

export const LAYERS_CHAPTER: TourChapter = {
  id: 'layers',
  title: 'Layers',
  blurb: 'Keep parts of a drawing apart, and hide one.',
  art: 'layers',
  setup: async (d) => {
    // One line on the first layer, low on the sheet, so hiding the layer visibly takes it away.
    await d.stroke([[-1.4, 1.2], [-0.5, 0.8], [0.4, 1.3], [1.4, 0.9]], 1200);
    await d.wait(300);
  },
  steps: [
    {
      id: 'layers-menu',
      title: 'The Layers button',
      text: 'Layers keep parts of a drawing apart. Open the menu to see your layers. The lit one is where you draw.',
      needs: 'top-layers',
      show: (d) => peek(d, 'top-layers', 3000),
      tryIt: { kind: 'tap', target: 'top-layers' },
      tryText: 'Tap Layers to see your layers.',
      after: async () => {
        await closeAll();
      },
    },
    {
      id: 'layers-new',
      title: 'Add a layer',
      text: 'New layer adds a clean layer on top. What you draw next goes on it, apart from the rest.',
      needs: 'top-layers',
      show: async (d) => {
        await openAndCount(d);
        await press(d, 'action:scene.layer.create');
        await d.wait(1800);
        d.spot(null);
        await tidy(d);
      },
      watchFirst: true,
      beforeTry: (d) => openAndCount(d),
      tryIt: { kind: 'tap', target: 'action:scene.layer.create' },
      tryText: 'Tap New layer to add one.',
      after: async (d) => {
        await d.wait(900);
        await tidy(d);
      },
    },
    {
      id: 'layers-hide',
      title: 'Hide a layer',
      text: 'Layer actions has a Visible switch. Turn it off and that layer disappears. Turn it on and it is back.',
      needs: 'top-layers',
      show: async (d) => {
        await toActionsPage(d);
        const sw = visibleSwitch();
        await d.tapEl(sw);
        await d.wait(1800);
        await d.tapEl(visibleSwitch());
        await d.wait(1200);
        d.spot(null);
        await tidy(d);
      },
      watchFirst: true,
      beforeTry: (d) => toActionsPage(d),
      tryIt: { kind: 'tap', target: 'action:scene.layer.visibility.toggle' },
      tryText: 'Tap the Visible switch to hide this layer.',
      after: async (d) => {
        await d.wait(900);
        await showAgain(d);
        await tidy(d);
      },
    },
  ],
};

