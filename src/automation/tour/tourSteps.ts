import * as THREE from 'three';
import { CURATED_BRUSHES, applyCuratedBrush } from '../../presets/curatedBrushes';
import { TourDirector } from './tourDirector';
import { openSheetId } from '../../components/studio/panelStore';
import { CAT, CAT_BODY, CAT_HEAD, CAT_PAW, CAT_TAIL_Z } from './catRecipe';
import { CAT_COLOUR, EAR_SHEET, TAIL_SHEET, addBall, catBrush, fitSheet, hideGuides, look, paint } from './catTour';

export interface TourStep {
  id: string;
  title: string;
  text: string;
  /** Skip the whole step when this button is not on screen (for example on a phone). Never used on steps that draw the cat. */
  needs?: string;
  run: (d: TourDirector) => Promise<void>;
}

// The tour draws a cat, worked out from the "Cute Cat" model (Fayme Wong, CC-BY-4.0):
// flat parts on sheets, round parts painted on simple 3D guide shapes.

const closeColour = async (d: TourDirector) => {
  const close = document.querySelector('[data-testid="panel-color"] [data-testid="panel-close"]') as HTMLElement | null;
  if (!(await d.tapEl(close, false))) d.closeMenus();
};

/**
 * Picks a brush in the Brush menu and closes it. A brush that is not in the short list
 * (or a screen without the menu) is picked the same way the menu would pick it.
 */
const pickBrush = async (d: TourDirector, id: string, spotlight = true) => {
  let picked = false;
  if (await d.tap('dock-brush', spotlight)) {
    await d.wait(500);
    picked = await d.tap(`brush-${id}`, spotlight);
    await d.wait(300);
    d.closeMenus();
  }
  if (!picked) {
    const brush = CURATED_BRUSHES.find((b) => b.id === id);
    if (brush) d.setBrushWith((prev) => applyCuratedBrush(brush, prev));
    await d.wait(100);
  }
};

const TAIL_POINT = new THREE.Vector3(...CAT.tail[0][Math.floor(CAT.tail[0].length * 0.75)]);
const STRAY: THREE.Vector3[] = [new THREE.Vector3(1.0, -1.62, CAT_TAIL_Z), new THREE.Vector3(1.15, -1.5, CAT_TAIL_Z), new THREE.Vector3(1.3, -1.6, CAT_TAIL_Z)];
const RUB: THREE.Vector3[] = [new THREE.Vector3(1.0, -1.5, CAT_TAIL_Z), new THREE.Vector3(1.3, -1.62, CAT_TAIL_Z)];

export const TOUR_STEPS: TourStep[] = [
  {
    id: 'welcome',
    title: 'Welcome',
    text: 'Watch a cat being drawn in 3D, one stroke at a time, with the real tools. Your own drawing is put away and comes back at the end.',
    run: async (d) => {
      d.spot(null);
      await look(d, 0, 1.45, 600);
      fitSheet(d, ...EAR_SHEET);
      await d.wait(3200);
    },
  },
  {
    id: 'draw',
    title: 'Draw',
    text: 'Pick Draw and draw on the sheet with Fine Pen, a thin ink line. Mirror is on, so one ear makes two.',
    run: async (d) => {
      await d.tap('tool-draw');
      await d.wait(300);
      d.spot(null);
      d.setSymmetry('mirror_x');
      await pickBrush(d, 'drafting_wire', false);
      catBrush(d, CAT_COLOUR.line, 0.012);
      await d.wait(150);
      await paint(d, 'earLine', 1800);
      await d.wait(400);
    },
  },
  {
    id: 'brush',
    title: 'Brush',
    text: 'Flat Ribbon paints wide, flat colour, like a marker.',
    run: async (d) => {
      await pickBrush(d, 'streamline_ink');
      d.spot(null);
    },
  },
  {
    id: 'colour',
    title: 'Colour',
    text: 'Tap Colour and pick one. Colour in by going round the shape.',
    run: async (d) => {
      if (await d.tap('dock-color')) {
        await d.wait(700);
        await closeColour(d);
      }
      d.spot(null);
      catBrush(d, CAT_COLOUR.orange, 0.09);
      await d.wait(150);
      await paint(d, 'earFill', 1100);
    },
  },
  {
    id: 'size',
    title: 'Size',
    text: 'Open Brush and slide Size for a thinner or wider line. A thinner white line for inside the ear.',
    run: async (d) => {
      if (await d.tap('dock-brush')) {
        await d.wait(500);
        const slider = document.querySelector('input.zd-range[aria-label="Brush size"]') as HTMLInputElement | null;
        if (slider) await d.slide(slider, Number(slider.value) || 10, 20, 800);
        await d.wait(300);
        d.closeMenus();
      }
      d.spot(null);
      catBrush(d, CAT_COLOUR.white, 0.05);
      await d.wait(150);
      await paint(d, 'earInner', 900);
    },
  },
  {
    id: 'sheets',
    title: 'More sheets',
    text: 'Add a sheet further back for the tail. Round Brush makes a real 3D tube.',
    run: async (d) => {
      if (await d.tap('sheetbar-new')) {
        await d.wait(500);
      } else {
        d.engine.addSheet();
      }
      fitSheet(d, ...TAIL_SHEET);
      await pickBrush(d, 'spatial_pipe', false);
      d.spot(null);
      d.setSymmetry('none');
      catBrush(d, CAT_COLOUR.orange, 0.11);
      await d.wait(150);
      await paint(d, 'tail', 1500);
      catBrush(d, CAT_COLOUR.white, 0.118);
      await d.wait(150);
      await paint(d, 'tailTip', 800);
    },
  },
  {
    id: 'turn',
    title: 'Walk around it',
    text: 'Drag one finger on empty space to turn the view. The ears and tail are flat drawings floating in 3D.',
    run: async (d) => {
      d.spot(null);
      await d.orbit(1.0, 0.15, 2000);
      await d.wait(700);
      await look(d, 0, 1.45, 1500);
    },
  },
  {
    id: 'shapes',
    title: 'Shapes to paint on',
    text: 'Add a ball from Add. Paint on simple 3D shapes and round parts come out really round.',
    run: async (d) => {
      await addBall(d, CAT_HEAD, true);
      await d.wait(500);
      await addBall(d, CAT_BODY, true);
      await addBall(d, CAT_PAW, false);
      await d.tap('tool-draw', false);
      await pickBrush(d, 'streamline_ink', false);
      d.spot(null);
      await d.wait(600);
    },
  },
  {
    id: 'paint-front',
    title: 'Paint round the shape',
    text: 'Each stroke wraps round the ball. Mirror paints the right half while you paint the left.',
    run: async (d) => {
      d.spot(null);
      d.setSymmetry('mirror_x');
      catBrush(d, CAT_COLOUR.orange, 0.2);
      await d.wait(150);
      await paint(d, 'headFront', 650);
      await paint(d, 'bodyFront', 650);
    },
  },
  {
    id: 'paint-around',
    title: 'Turn and keep painting',
    text: 'Turn the view to reach the side and the back, then paint there too.',
    run: async (d) => {
      d.spot(null);
      await look(d, -Math.PI / 2);
      await paint(d, 'headSide', 600);
      await paint(d, 'bodySide', 600);
      await look(d, Math.PI);
      await paint(d, 'headBack', 600);
      await paint(d, 'bodyBack', 600);
    },
  },
  {
    id: 'shadow',
    title: 'A shadow colour',
    text: 'A darker orange underneath makes the cat look solid.',
    run: async (d) => {
      d.spot(null);
      await look(d, -Math.PI / 2, 2.0);
      catBrush(d, CAT_COLOUR.shadow, 0.15);
      await d.wait(150);
      await paint(d, 'headShadow', 900);
      await paint(d, 'bodyShadow', 900);
    },
  },
  {
    id: 'patches',
    title: 'White patches',
    text: 'White for the face, the tummy and the paws, painted over the orange. Flat colour (no shading) keeps white clean.',
    run: async (d) => {
      d.spot(null);
      await look(d, 0);
      catBrush(d, CAT_COLOUR.white, 0.13, { materialType: 'shadeless' });
      await d.wait(150);
      await paint(d, 'faceWhite', 600);
      await paint(d, 'belly', 600);
      catBrush(d, CAT_COLOUR.white, 0.08, { materialType: 'shadeless' });
      await d.wait(150);
      await paint(d, 'paw', 550);
    },
  },
  {
    id: 'face',
    title: 'The face',
    text: 'Thin dark lines for the eyes, Chisel Marker for the pink cheeks, then the mouth.',
    run: async (d) => {
      d.spot(null);
      catBrush(d, CAT_COLOUR.eye, 0.02);
      await d.wait(150);
      await paint(d, 'eye', 900);
      await pickBrush(d, 'chisel_marker');
      d.spot(null);
      catBrush(d, CAT_COLOUR.pink, 0.03);
      await d.wait(150);
      await paint(d, 'blush', 1000);
      await pickBrush(d, 'streamline_ink', false);
      catBrush(d, CAT_COLOUR.red, 0.03);
      await d.wait(150);
      await paint(d, 'mouth', 300);
      await pickBrush(d, 'drafting_wire', false);
      catBrush(d, CAT_COLOUR.eye, 0.009);
      await d.wait(150);
      await paint(d, 'mouthLine', 900);
    },
  },
  {
    id: 'undo',
    title: 'Undo and Redo',
    text: 'Undo takes the last line away, Redo brings it back. A two-finger tap also undoes.',
    needs: 'tool-undo',
    run: async (d) => {
      await d.tap('tool-undo');
      await d.wait(1000);
      await d.tap('tool-redo');
      await d.wait(900);
    },
  },
  {
    id: 'erase',
    title: 'Erase',
    text: 'Pick Erase and rub over a line to take it away.',
    needs: 'tool-erase',
    run: async (d) => {
      d.setSymmetry('none');
      d.spot(null);
      await d.strokeWorld(STRAY, 700);
      await d.wait(400);
      await d.tap('tool-erase');
      await d.wait(300);
      d.spot(null);
      const pts = RUB.map((p) => d.worldToScreen(p));
      await d.strokeScreenPoints(pts, 800, 'eraser');
      await d.wait(700);
      await d.tap('tool-draw', false);
    },
  },
  {
    id: 'select',
    title: 'Select and move',
    text: 'Pick Select and tap a line. The navigator switches to Move: drag to move it.',
    needs: 'tool-select',
    run: async (d) => {
      await d.tap('tool-select');
      await d.wait(500);
      d.spot(null);
      await d.tapWorld(TAIL_POINT);
      await d.wait(700);
      d.spotEl(document.getElementById('nv-dock'));
      await d.wait(1200);
      d.spot(null);
      await d.dragWorld(TAIL_POINT, 40, -30, 1100);
      await d.wait(700);
      // Put the tail back.
      await d.tap('tool-undo', false);
      await d.wait(600);
      await d.tap('tool-draw', false);
    },
  },
  {
    id: 'navigator',
    title: 'The navigator',
    text: 'This ball shows which way is up. Drag it to turn the view, or tap an arrow to look straight along it.',
    run: async (d) => {
      const nv = d.spotEl(document.getElementById('nv-dock'));
      if (nv) {
        const r = nv.getBoundingClientRect();
        await d.moveTo(r.left + r.width / 2, r.top + r.height / 2);
      }
      await d.wait(3600);
    },
  },
  {
    id: 'layers',
    title: 'Layers',
    text: 'Keep parts of a drawing apart, so you can hide or move them on their own.',
    needs: 'top-layers',
    run: async (d) => {
      await d.tap('top-layers');
      await d.wait(2400);
      d.closeMenus();
    },
  },
  {
    id: 'where',
    title: 'Where to draw',
    text: 'Draw on the sheet, on 3D shapes, or freely in the air.',
    needs: 'dock-where-sheet',
    run: async (d) => {
      // The choice sits in the bottom strip: light it up without changing where the cat is drawn.
      const el = d.spot('dock-where-sheet');
      if (el) {
        const r = el.getBoundingClientRect();
        await d.moveTo(r.left + r.width / 2, r.top + r.height / 2);
      }
      await d.wait(2800);
    },
  },
  {
    id: 'assist',
    title: 'Assist',
    text: 'Hold the Draw button to open the Draw menu. It smooths shaky lines and can make perfectly straight ones.',
    needs: 'tool-draw',
    run: async (d) => {
      // Line help opens when the Draw button is held: show the pointer on Draw, then open the panel.
      const el = d.spot('tool-draw');
      if (el) {
        const r = el.getBoundingClientRect();
        await d.moveTo(r.left + r.width / 2, r.top + r.height / 2);
      }
      openSheetId('shapes');
      await d.wait(2400);
      d.closeMenus();
    },
  },
  {
    id: 'board',
    title: 'Board',
    text: 'Pin pictures and notes beside your drawing, like a pinboard.',
    needs: 'top-home',
    run: async (d) => {
      // The Home button opens the board; light it up without leaving the drawing.
      const el = d.spot('top-home');
      if (el) {
        const r = el.getBoundingClientRect();
        await d.moveTo(r.left + r.width / 2, r.top + r.height / 2);
      }
      await d.wait(2800);
    },
  },
  {
    id: 'export',
    title: 'Export',
    text: 'Save a picture, a video or a 3D file to share.',
    needs: 'top-project',
    run: async (d) => {
      // Export is a row in the Project menu: open the menu, light the row, close the menu.
      await d.tap('top-project');
      const el = d.spot('project-export');
      if (el) {
        const r = el.getBoundingClientRect();
        await d.moveTo(r.left + r.width / 2, r.top + r.height / 2);
      }
      await d.wait(2800);
      d.closeMenus();
    },
  },
  {
    id: 'quick-menu',
    title: 'Quick menu',
    text: 'Hold the pen still on the screen for half a second, or press the pen button, to open the quick menu.',
    run: async (d) => {
      d.spot(null);
      await d.canvasHoldMenu([-1.3, 0.9], 800);
      await d.wait(2800);
      const backdrop = document.querySelector('.fixed.inset-0.z-50.font-sans');
      backdrop?.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true }));
      await d.wait(400);
    },
  },
  {
    id: 'finished',
    title: 'A cat in 3D',
    text: 'Put the sheets and shapes away and only the drawing is left. Toon shading gives it a painted cartoon look.',
    run: async (d) => {
      d.spot(null);
      await look(d, 0, 1.45, 900);
      hideGuides(d);
      // Toon shading for the show only; the owner's own render settings come straight back.
      const before = d.engine.getPostProcessSettings();
      try {
        d.engine.setPostProcessSettings({ renderMode: 'render', toonShading: true, toonSteps: 3 });
        await d.wait(600);
        await d.orbit(Math.PI * 2, 0, 7000);
        await d.wait(800);
      } finally {
        d.engine.setPostProcessSettings(before);
      }
    },
  },
  {
    id: 'end',
    title: 'That is the tour',
    text: 'Your own drawing comes back now, just as you left it.',
    run: async (d) => {
      d.spot(null);
      d.hidePointer();
      await d.wait(2400);
    },
  },
];
