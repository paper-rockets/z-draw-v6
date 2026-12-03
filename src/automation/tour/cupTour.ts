import * as THREE from 'three';
import { SampleModelFactory } from '../../core/sampleModels';
import { CURATED_BRUSHES, applyCuratedBrush } from '../../presets/curatedBrushes';
import { TourDirector } from './tourDirector';
import type { TourStep } from './tourSteps';
import { catBrush, hideGuides, look } from './catTour';

// A second drawing for the tour player: an iced coffee cup in 3D vector style
// (tapered paper cup, cardboard sleeve with thin ink lines, coffee and ice inside).

const CUP = { yBot: -1.5, yTop: 1.3, rBot: 0.72, rTop: 1.0 };
const COLOUR = {
  cup: '#e6d5d0',
  sleeve: '#c58b55',
  ink: '#46365a',
  coffee: '#5a3220',
  iceTop: '#d7eef7',
  iceSide: '#a9d0e2',
};

const radiusAt = (y: number) => CUP.rBot + ((y - CUP.yBot) / (CUP.yTop - CUP.yBot)) * (CUP.rTop - CUP.rBot);

/** A point on the cup's side: angle 0 faces the front view, negative goes round to the cup's left (x < 0). */
const onCup = (angleDeg: number, y: number, out = 1) => {
  const a = THREE.MathUtils.degToRad(angleDeg);
  const r = radiusAt(y) * out;
  return new THREE.Vector3(r * Math.sin(a), y, r * Math.cos(a));
};

/** Bottom-to-top stroke up the side of the cup. */
const upStroke = (angle: number, y0: number, y1: number) =>
  Array.from({ length: 6 }, (_, i) => onCup(angle, y0 + ((y1 - y0) * i) / 5));

/** Part of a ring round the cup at height y, from angle a0 to a1. */
const ringStroke = (y: number, a0: number, a1: number, n = 14) =>
  Array.from({ length: n }, (_, i) => onCup(a0 + ((a1 - a0) * i) / (n - 1), y));

const angles = (from: number, to: number, step: number) => {
  const out: number[] = [];
  for (let a = from; step < 0 ? a >= to - 1e-6 : a <= to + 1e-6; a += step) out.push(a);
  return out;
};

/** The three views the round parts are painted from (angle ranges on the cup's left; the mirror does the right). */
const VIEWS: [number, number, number][] = [
  [0, 4, -64],
  [-Math.PI / 2, -56, -124],
  [Math.PI, -116, -184],
];

/** Paints a band of the cup all the way round with bottom-to-top strokes, turning the view as it goes. */
async function paintRound(d: TourDirector, y0: number, y1: number, ms: number) {
  for (const [theta, a0, a1] of VIEWS) {
    await look(d, theta, 1.3);
    await strokes(d, angles(a0 - 4, a1, -8).map((a) => upStroke(a, y0, y1)), ms);
  }
  await look(d, 0, 1.3);
}

const pickBrush = async (d: TourDirector, id: string) => {
  let picked = false;
  if (await d.tap('dock-brush', false)) {
    await d.wait(400);
    picked = await d.tap(`brush-${id}`, false);
    await d.wait(250);
    d.closeMenus();
  }
  if (!picked) {
    const brush = CURATED_BRUSHES.find((b) => b.id === id);
    if (brush) d.setBrushWith((prev) => applyCuratedBrush(brush, prev));
    await d.wait(100);
  }
};

const strokes = async (d: TourDirector, list: THREE.Vector3[][], ms: number) => {
  for (const s of list) await d.strokeWorld(s, ms);
};

/** Shows the Add menu, then adds a guide shape the same way its buttons do. */
async function addGuide(d: TourDirector, buttonId: string, make: () => THREE.Object3D, name: string) {
  if (await d.tap('dock-add')) {
    await d.wait(500);
    const btn = d.find(buttonId);
    if (btn) d.spotEl(btn);
    await d.wait(700);
    d.closeMenus();
  }
  const obj = make();
  d.engine.addPrimitiveToScene(obj, name);
  return obj;
}

function makeCupGuide() {
  const geom = new THREE.CylinderGeometry(CUP.rTop, CUP.rBot, CUP.yTop - CUP.yBot, 64, 12, true);
  geom.computeVertexNormals();
  const mesh = new THREE.Mesh(geom, new THREE.MeshStandardMaterial({ color: 0xe2e4ea, roughness: 0.4, side: THREE.DoubleSide }));
  const group = new THREE.Group();
  group.add(mesh);
  return group;
}

/** Two strokes across one face of an ice cube (corner order a-b-c-d round the face). */
const faceStrokes = (c: THREE.Vector3[]) => {
  const lerp = (p: THREE.Vector3, q: THREE.Vector3, t: number) => p.clone().lerp(q, t);
  return [0.3, 0.7].map((t) => [lerp(c[0], c[3], t), lerp(c[0], c[3], t).lerp(lerp(c[1], c[2], t), 0.5), lerp(c[1], c[2], t)]);
};

const ICE = [
  { p: [-0.25, 1.02, 0.1], r: [0.3, 0.6, 0.1], s: 0.22 },
  { p: [0.3, 1.0, -0.15], r: [-0.2, -0.5, 0.25], s: 0.2 },
  { p: [0.05, 1.08, 0.42], r: [0.15, 0.9, -0.2], s: 0.18 },
];

export const CUP_STEPS: TourStep[] = [
  {
    id: 'cup-start',
    title: 'An iced coffee',
    text: 'A paper cup with a cardboard sleeve: a guide shape, colour, then ink lines.',
    run: async (d) => {
      d.spot(null);
      await look(d, 0, 1.3, 600);
      d.engine.toggleDrawingPlane(false);
      await d.tap('tool-draw', false);
      await d.wait(2500);
    },
  },
  {
    id: 'cup-guide',
    title: 'A shape to paint on',
    text: 'Add a cup-shaped guide: wider at the top, open at the top.',
    run: async (d) => {
      const obj = await addGuide(d, 'create-primitive-cylinder', makeCupGuide, 'Cup guide');
      obj.position.set(0, (CUP.yTop + CUP.yBot) / 2, 0);
      obj.updateMatrixWorld(true);
      d.engine.markDirty();
      await d.tap('tool-draw', false);
      await pickBrush(d, 'streamline_ink');
      d.spot(null);
      await d.wait(800);
    },
  },
  {
    id: 'cup-body',
    title: 'Paint the cup',
    text: 'Long strokes from the bottom to the top, all the way round. Mirror paints the other half.',
    run: async (d) => {
      d.spot(null);
      d.setSymmetry('mirror_x');
      await pickBrush(d, 'conformal_bead');
      catBrush(d, COLOUR.cup, 0.12);
      await d.wait(150);
      await paintRound(d, CUP.yBot + 0.04, CUP.yTop - 0.04, 450);
    },
  },
  {
    id: 'cup-sleeve',
    title: 'The sleeve',
    text: 'Cardboard brown over the middle of the cup.',
    run: async (d) => {
      d.spot(null);
      catBrush(d, COLOUR.sleeve, 0.12);
      await d.wait(150);
      await paintRound(d, -0.5, 0.7, 380);
    },
  },
  {
    id: 'cup-ink',
    title: 'Ink lines',
    text: 'Fine Pen for the rim, the edges of the sleeve, the base and the ridges of the cardboard.',
    run: async (d) => {
      d.spot(null);
      await pickBrush(d, 'drafting_wire');
      catBrush(d, COLOUR.ink, 0.007);
      await d.wait(150);
      const ringYs = [CUP.yTop - 0.02, CUP.yTop - 0.14, 0.7, -0.5, CUP.yBot + 0.03];
      for (const [theta, a0, a1] of VIEWS) {
        await look(d, theta, 1.3);
        await strokes(d, ringYs.map((y) => ringStroke(y, a0 + 4, a1 - 4, 10)), 500);
        await strokes(d, angles(a0 - 4, a1, -10).map((a) => upStroke(a, -0.48, 0.68)), 280);
      }
    },
  },
  {
    id: 'cup-coffee',
    title: 'Coffee inside',
    text: 'A flat sheet lying inside the cup, coloured in going round and round.',
    run: async (d) => {
      d.spot(null);
      if (await d.tap('sheetbar-new')) {
        await d.wait(400);
      } else {
        d.engine.addSheet();
      }
      d.engine.fitActiveSheet(new THREE.Vector3(0, 0.95, 0), new THREE.Vector3(0, 1, 0), 2.4, 2.4);
      await look(d, 0, 0.1);
      await pickBrush(d, 'streamline_ink');
      catBrush(d, COLOUR.coffee, 0.13);
      await d.wait(150);
      // Straight strokes side by side across the coffee, from the middle out (the mirror does the other side).
      const R = 0.9;
      for (let z = -0.78; z <= 0.8; z += 0.15) {
        const half = Math.sqrt(Math.max(0, R * R - z * z));
        const line = Array.from({ length: 5 }, (_, i) => new THREE.Vector3(-(half * i) / 4, 0.95, z));
        await d.strokeWorld(line, 380);
      }
    },
  },
  {
    id: 'cup-ice',
    title: 'Ice cubes',
    text: 'Cube guides for the ice. Light blue on top, a darker blue on the sides.',
    run: async (d) => {
      d.spot(null);
      d.setSymmetry('none');
      const cubes: THREE.Object3D[] = [];
      for (let i = 0; i < ICE.length; i++) {
        const c = ICE[i];
        const make = () => SampleModelFactory.createCube();
        const obj = i === 0 ? await addGuide(d, 'create-primitive-cube', make, 'Cube') : make();
        if (i > 0) d.engine.addPrimitiveToScene(obj, 'Cube');
        obj.position.set(c.p[0], c.p[1], c.p[2]);
        obj.rotation.set(c.r[0], c.r[1], c.r[2]);
        obj.scale.setScalar(c.s / 1.6 * 2);
        obj.updateMatrixWorld(true);
        cubes.push(obj);
      }
      d.engine.markDirty();
      await d.tap('tool-draw', false);
      await pickBrush(d, 'streamline_ink');
      await look(d, 0.5, 0.7);
      const cam = d.engine.cameraController.camera.getWorldPosition(new THREE.Vector3());
      for (const obj of cubes) {
        // The three faces of each cube that look toward the view: the top one light, the others darker.
        const faces = [
          { n: new THREE.Vector3(0, 1, 0), c: [[-1, 1, -1], [1, 1, -1], [1, 1, 1], [-1, 1, 1]] },
          { n: new THREE.Vector3(0, 0, 1), c: [[-1, 1, 1], [1, 1, 1], [1, -1, 1], [-1, -1, 1]] },
          { n: new THREE.Vector3(1, 0, 0), c: [[1, 1, 1], [1, 1, -1], [1, -1, -1], [1, -1, 1]] },
          { n: new THREE.Vector3(-1, 0, 0), c: [[-1, 1, -1], [-1, 1, 1], [-1, -1, 1], [-1, -1, -1]] },
          { n: new THREE.Vector3(0, 0, -1), c: [[1, 1, -1], [-1, 1, -1], [-1, -1, -1], [1, -1, -1]] },
          { n: new THREE.Vector3(0, -1, 0), c: [[-1, -1, 1], [1, -1, 1], [1, -1, -1], [-1, -1, -1]] },
        ].map((f) => {
          const n = f.n.clone().transformDirection(obj.matrixWorld);
          const corners = f.c.map(([x, y, z]) => new THREE.Vector3(x * 0.78, y * 0.78, z * 0.78).applyMatrix4(obj.matrixWorld));
          const centre = corners.reduce((s, p) => s.add(p), new THREE.Vector3()).multiplyScalar(0.25);
          return { n, corners, facing: n.dot(cam.clone().sub(centre).normalize()) };
        }).filter((f) => f.facing > 0.25).sort((a, b) => b.n.y - a.n.y);
        for (let i = 0; i < faces.length; i++) {
          catBrush(d, i === 0 ? COLOUR.iceTop : COLOUR.iceSide, 0.05);
          await d.wait(120);
          await strokes(d, faceStrokes(faces[i].corners), 350);
        }
      }
    },
  },
  {
    id: 'cup-finished',
    title: 'Done',
    text: 'Put the guides away and turn it round. Toon shading gives it the flat painted look.',
    run: async (d) => {
      d.spot(null);
      await look(d, 0.4, 1.15, 900);
      hideGuides(d);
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
];
