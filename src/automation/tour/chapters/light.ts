import { isShown, type TourDirector } from '../tourDirector';
import { TourChapter, closeAll, peek, press } from './types';

/** The light and look settings when the chapter began its work, so the chapter can put them back. */
let start: { direction: { x: number; y: number; z: number }; intensity: number; toon: boolean } | null = null;

const BALL = '[data-menu-widget="light-direction"]';

const ball = (): HTMLElement | null =>
  (Array.from(document.querySelectorAll(BALL)).find((el) => isShown(el)) as HTMLElement | undefined) ?? null;

const toonSwitch = (): HTMLElement | null =>
  (Array.from(document.querySelectorAll('[role="switch"][data-action="look.toon.toggle"]')).find((el) => isShown(el)) as HTMLElement | undefined) ?? null;

const menuOpen = () => !!ball();

/** Opens the Light menu (the Light button is a toggle, so it is pressed only when the menu is closed). */
async function openLight(d: TourDirector) {
  if (!menuOpen()) {
    await press(d, 'layout-look');
    await d.wait(700);
  }
}

/** Real pointer events on the lit ball, the way a finger drags it. */
function fireOnBall(type: string, x: number, y: number, buttons: number) {
  ball()?.dispatchEvent(
    new PointerEvent(type, {
      pointerType: 'mouse',
      pointerId: 72,
      isPrimary: true,
      clientX: x,
      clientY: y,
      button: 0,
      buttons,
      bubbles: true,
      cancelable: true,
    }),
  );
}

/** Drags the light across the lit ball from one place to another. Places are fractions of the ball's width, 0 is the middle. */
async function dragBall(d: TourDirector, from: [number, number], to: [number, number], ms: number) {
  const el = ball();
  if (!el) {
    console.warn('Guided tour: missing the lit ball of the Light menu');
    return;
  }
  const r = el.getBoundingClientRect();
  const at = (p: [number, number]) => ({ x: r.left + r.width / 2 + p[0] * r.width, y: r.top + r.height / 2 + p[1] * r.height });
  const a = at(from);
  const b = at(to);
  d.spotEl(el);
  await d.moveTo(a.x, a.y, 700);
  fireOnBall('pointerdown', a.x, a.y, 1);
  const t0 = performance.now();
  try {
    for (;;) {
      await d.wait(30);
      const t = Math.min(1, (performance.now() - t0) / ms);
      const e = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
      const x = a.x + (b.x - a.x) * e;
      const y = a.y + (b.y - a.y) * e;
      await d.moveTo(x, y, 0);
      fireOnBall('pointermove', x, y, 1);
      if (t >= 1) break;
    }
  } finally {
    fireOnBall('pointerup', b.x, b.y, 0);
  }
  await d.wait(400);
}

/** Puts the light, its brightness and Toon shading back as they were, shuts the menu and picks Draw. */
async function tidy(d: TourDirector) {
  d.spot(null);
  const engine = d.engine;
  if (start) {
    engine.setStudioLightDirection({ ...start.direction });
    engine.setStudioLightIntensity(start.intensity);
    engine.markDirty();
    if (engine.getPostProcessSettings().toonShading !== start.toon) {
      // Press the real switch back, so the menu and the engine agree.
      await openLight(d);
      await d.tapEl(toonSwitch(), false);
      await d.wait(400);
    }
  }
  await closeAll();
  d.setTool('brush');
  await d.wait(300);
}

export const LIGHT_CHAPTER: TourChapter = {
  id: 'light',
  title: 'Light and look',
  blurb: 'Move the light and see how lines are shaded.',
  art: 'light',
  setup: async (d) => {
    const engine = d.engine;
    const state = engine.getStudioLightingState();
    start = {
      direction: { ...state.direction },
      intensity: state.intensity,
      toon: !!engine.getPostProcessSettings().toonShading,
    };
    // A thick line low on the sheet, so the shading on it can be seen. The brush is the lit Flat Ribbon.
    d.setBrush({ size: 0.16 });
    await d.wait(150);
    await d.stroke([[-1.5, 1.1], [-0.6, 0.6], [0.5, 1.2], [1.5, 0.7]], 1300);
    d.setBrush({ size: 0.06 });
    await d.wait(300);
  },
  steps: [
    {
      id: 'light-menu',
      title: 'The Light button',
      text: 'Light is the lamp over your drawing. Open its menu to move the light and change how lines look.',
      needs: 'layout-look',
      show: (d) => peek(d, 'layout-look', 3000),
      tryIt: { kind: 'tap', target: 'layout-look' },
      tryText: 'Tap Light to open its menu.',
      after: async () => {
        await closeAll();
      },
    },
    {
      id: 'light-move',
      title: 'Move the light',
      text: 'Drag on the ball to move the light. The bright spot is where the light comes from, and the shading on your line follows it.',
      needs: 'layout-look',
      show: async (d) => {
        await openLight(d);
        await d.wait(500);
        await dragBall(d, [0.28, -0.3], [-0.3, 0.1], 1500);
        await d.wait(900);
        await dragBall(d, [-0.3, 0.1], [0.3, 0.25], 1500);
        await d.wait(900);
        await tidy(d);
      },
      watchFirst: true,
      beforeTry: (d) => openLight(d),
      tryIt: { kind: 'tap', target: 'action:studio.light.direction' },
      tryText: 'Tap or drag on the ball to move the light.',
      after: async (d) => {
        await d.wait(900);
        await tidy(d);
      },
    },
    {
      id: 'light-toon',
      title: 'Toon shading',
      text: 'Toon shading turns the soft shading into flat bands of light and dark, like a cartoon. Turn it on to see.',
      needs: 'layout-look',
      show: async (d) => {
        await openLight(d);
        await press(d, 'action:look.toon.toggle');
        await d.wait(2200);
        d.spot(null);
        await tidy(d);
      },
      watchFirst: true,
      beforeTry: (d) => openLight(d),
      tryIt: { kind: 'tap', target: 'action:look.toon.toggle' },
      tryText: 'Tap Toon shading to turn it on.',
      after: async (d) => {
        await d.wait(1200);
        await tidy(d);
      },
    },
  ],
};

