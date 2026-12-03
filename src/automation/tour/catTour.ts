import * as THREE from 'three';
import { SampleModelFactory } from '../../core/sampleModels';
import { BrushSettings } from '../../types';
import { Ball, CAT, CAT_EAR_Z, CAT_TAIL_Z, P3 } from './catRecipe';
import { TourDirector } from './tourDirector';

/** The cat's colours, picked from the model's own colours. */
export const CAT_COLOUR = {
  orange: '#f7b25a',
  shadow: '#e08b3a',
  white: '#ffffff',
  line: '#6b3a1e',
  eye: '#2b1d16',
  pink: '#f07c8a',
  red: '#d9434e',
};

const v3 = (p: P3) => new THREE.Vector3(p[0], p[1], p[2]);

/** One brush look for the cat: no pen-pressure thinning, light smoothing, no snapping to other line ends. */
export function catBrush(d: TourDirector, colour: string, size: number, extra: Partial<BrushSettings> = {}) {
  d.setBrush({
    color: colour,
    solidColor: colour,
    size,
    opacity: 1,
    pressureSensitivity: false,
    smoothingStrength: 0.2,
    magneticEndpointSnapping: false,
    ...extra,
  });
}

/** Draws a group of strokes from the recipe, each one a real pen stroke landing on whatever is under it. */
export async function paint(d: TourDirector, group: keyof typeof CAT | string, msPerStroke = 650) {
  for (const s of CAT[group] ?? []) {
    await d.strokeWorld(s.map(v3), msPerStroke);
  }
}

/** Looks at the cat from a direction: theta 0 = front, -PI/2 = the cat's left side, PI = back. */
export async function look(d: TourDirector, theta: number, phi = 1.45, ms = 1500) {
  const rect = document.querySelector('[data-zd-canvas]')?.getBoundingClientRect();
  const aspect = rect && rect.height > 0 ? rect.width / rect.height : 1;
  // Far enough that the whole cat (about 3.2 tall, 2.6 wide) fits with room round it.
  const radius = Math.max(6, 3.4 / (0.83 * Math.min(aspect, 1)));
  d.lookAt(new THREE.Vector3(0, -0.05, 0));
  await d.view(theta, phi, radius, ms);
}

/** Puts the active sheet where the recipe wants it, facing the front. */
export function fitSheet(d: TourDirector, centre: P3, width: number, height: number) {
  d.engine.fitActiveSheet(v3(centre), new THREE.Vector3(0, 0, 1), width, height);
}

export const EAR_SHEET: [P3, number, number] = [[0, 0.85, CAT_EAR_Z], 3.0, 1.7];
export const TAIL_SHEET: [P3, number, number] = [[0.7, -1.05, CAT_TAIL_Z], 1.3, 1.3];

/**
 * Adds a guide ball through the real Add menu (when it is on screen), then shapes it to the recipe.
 * The ball is what the colour gets painted on, so round parts come out really round.
 */
export async function addBall(d: TourDirector, ball: Ball, viaMenu: boolean) {
  const root = d.engine.getModelRoot();
  const before = new Set(root.children.map((c) => c.uuid));
  let added = false;
  if (viaMenu && (await d.tap('dock-add'))) {
    await d.wait(600);
    added = await d.tap('create-primitive-sphere');
    await d.wait(400);
    d.closeMenus();
  }
  if (!added) {
    const mesh = SampleModelFactory.createSphere();
    mesh.userData.primitiveKind = 'sphere';
    d.engine.addPrimitiveToScene(mesh, 'Sphere');
  }
  const obj = root.children.find((c) => !before.has(c.uuid));
  if (!obj) return;
  obj.position.copy(v3(ball.c));
  obj.scale.copy(v3(ball.r));
  obj.updateMatrixWorld(true);
  d.engine.markDirty();
}

/** The finished cat on its own: guide shapes and sheets put away, only the drawing left. */
export function hideGuides(d: TourDirector) {
  d.engine.toggleModelVisibility(false);
  d.engine.markDirty();
}
