import * as THREE from 'three';
import {
  EXTRA_BOTANICAL_COLOR_SETS,
  InstanceCollector,
  getExtraGeometries,
  createSeededRandom,
  resolveBrushColors,
  resolveBrushSize,
  buildCurveSamples,
  jitterColor,
  finalizeExtraStroke
} from './BotanicalBrushesExtra.js';
import { createExtraBotanicalMaterial } from './BotanicalMaterialsExtra.js';

// ============================================================================
// 8 more brushes, built from the same smooth shapes as the first eight.
// Each brush is a short recipe: layers of one shape, scattered along the line.
// ============================================================================

Object.assign(EXTRA_BOTANICAL_COLOR_SETS, {
  rock_garden: [
    { name: 'Garden Granite', colors: ['#5b6166', '#848c92', '#a9b0b5', '#4f7a3c'] },
    { name: 'Warm Boulders', colors: ['#6e503b', '#9a7458', '#c4a081', '#6f8f3c'] },
    { name: 'Mossy Slate', colors: ['#37423d', '#52635b', '#768c7d', '#5fa047'] },
    { name: 'Pink Granite', colors: ['#6d5557', '#9a7b7c', '#c5a9a7', '#7aa14b'] }
  ],
  fern_fronds: [
    { name: 'Forest Fern', colors: ['#1d4a2a', '#34753c', '#5ba44f', '#9bd36c'] },
    { name: 'Bright Fern', colors: ['#2b5a26', '#4e9435', '#81c748', '#c3ec7a'] },
    { name: 'Shady Fern', colors: ['#193b36', '#2c6356', '#4f8f78', '#8ec4a8'] },
    { name: 'Autumn Fern', colors: ['#4a3a1a', '#7a6a28', '#b09a3a', '#e0c460'] }
  ],
  clover_field: [
    { name: 'Lucky Clover', colors: ['#214d2e', '#357a46', '#5da662', '#9ed48a'] },
    { name: 'Spring Clover', colors: ['#2a5a2a', '#4a9a40', '#7acb5a', '#c2ee8a'] },
    { name: 'Meadow Clover', colors: ['#2f4f26', '#557f34', '#86ae48', '#cfe27a'] },
    { name: 'Dusk Clover', colors: ['#1f4640', '#37766a', '#5ea593', '#a2d6c4'] }
  ],
  reed_bed: [
    { name: 'Green Reeds', colors: ['#285934', '#4e8c45', '#7fb55a', '#b9dd80'] },
    { name: 'Golden Reeds', colors: ['#525928', '#8c8a3b', '#c2b556', '#ebdc8c'] },
    { name: 'Misty Reeds', colors: ['#1f473e', '#3c7868', '#66a58e', '#a8d6c0'] },
    { name: 'Autumn Reeds', colors: ['#5a4a20', '#957a36', '#c9a850', '#f0d47c'] }
  ],
  stepping_stones: [
    { name: 'River Grey', colors: ['#4c5459', '#6e787f', '#98a1a8', '#c2c9ce'] },
    { name: 'Sandstone', colors: ['#6e503b', '#997255', '#c29b7a', '#e3c5a8'] },
    { name: 'Garden Slate', colors: ['#37423d', '#52635b', '#768c7d', '#9eb59e'] },
    { name: 'Pink Flagstone', colors: ['#5e494b', '#876d6f', '#b39896', '#d9c5c1'] }
  ]
});

export const MORE_BOTANICAL_BRUSH_REGISTRY = [
  { id: 'botanical_rock_garden', name: 'Rock Garden', hint: 'Sets big smooth boulders with little moss caps.', variety: 'rock_garden', category: 'Ground Cover', defaultSize: 0.05 },
  { id: 'botanical_fern_fronds', name: 'Fern Fronds', hint: 'Fans out low, arching fern leaves.', variety: 'fern_fronds', category: 'Ground Cover', defaultSize: 0.05 },
  { id: 'botanical_clover_field', name: 'Clover Field', hint: 'Scatters a carpet of three-leaf clovers.', variety: 'clover_field', category: 'Ground Cover', defaultSize: 0.05 },
  { id: 'botanical_reed_bed', name: 'Reed Bed', hint: 'Grows thick swaying water reeds, no cattail heads.', variety: 'reed_bed', category: 'Sky and Water', defaultSize: 0.05 },
  { id: 'botanical_stepping_stones', name: 'Stepping Stones', hint: 'Lays flat round stones along a path.', variety: 'stepping_stones', category: 'Ground Cover', defaultSize: 0.05 }
];

const _mat = new THREE.Matrix4();
const _pos = new THREE.Vector3();
const _quat = new THREE.Quaternion();
const _quatExtra = new THREE.Quaternion();
const _scale = new THREE.Vector3();
const _euler = new THREE.Euler();
const _up = new THREE.Vector3(0, 1, 0);
const _colA = new THREE.Color();
const _colB = new THREE.Color();
const _dir = new THREE.Vector3();

/**
 * Layer fields (all sizes are fractions of the brush size):
 *  geo, mat {tr, wind}, count [min,max] per step, lat, fwd (spread), lift [min,max],
 *  w [min,max] width, h (height as a multiple of width) [min,max], lean, fan (outward tilt, spins blades round),
 *  stack {n, step, shrink} (repeat upward, smaller each time), base, tip (colour numbers), flex, unfurl, startAdd
 */
function paintRecipe(system, points, options, key, defaultSize, seed, stepMul, maxSteps, layers) {
  const rng = createSeededRandom(options.seed ?? seed);
  // options.sizeScale: a plain multiplier of the brush's own size, any value (options.size under 0.25 is read as metres).
  const size = typeof options.sizeScale === 'number' ? defaultSize * options.sizeScale : resolveBrushSize(defaultSize, options.size);
  const density = THREE.MathUtils.clamp(options.density ?? 1.0, 0.4, 2.0);
  const colors = resolveBrushColors(key, options.palette);
  const curve = buildCurveSamples(points);
  const geos = getExtraGeometries();
  const uGrowth = { value: options.initialGrowth ?? 0.0 };

  const stepDist = Math.max(0.012, size * stepMul / Math.sqrt(density));
  const steps = Math.max(2, Math.min(maxSteps, Math.ceil(curve.totalLength / stepDist)));

  const mats = layers.map((L) => createExtraBotanicalMaterial(system.sharedUniforms, uGrowth, { translucency: L.mat.tr, windMultiplier: L.mat.wind }));
  const collectors = layers.map(() => new InstanceCollector());

  for (let i = 0; i < steps; i++) {
    const u = steps === 1 ? 0.5 : i / (steps - 1);
    const sample = curve.sampleAt(u);
    const taper = layers.taper ? Math.sin(u * Math.PI) * 0.3 + 0.7 : 1;

    layers.forEach((L, li) => {
      const n = Math.max(1, Math.round((L.count[0] + rng() * (L.count[1] - L.count[0])) * density));
      for (let c = 0; c < n; c++) {
        const stackN = L.stack ? L.stack.n : 1;
        const topBase = rng() * 0.5;
        const spreadLat = (rng() - 0.5) * size * L.lat;
        const spreadFwd = (rng() - 0.5) * size * L.fwd;
        const lean = L.lean ?? 0.1;
        _dir.copy(sample.normal)
          .addScaledVector(sample.bitangent, (rng() - 0.5) * lean * 2)
          .addScaledVector(sample.tangent, (rng() - 0.5) * lean * 2)
          .normalize();
        const w0 = size * taper * (L.w[0] + rng() * (L.w[1] - L.w[0]));
        const hRatio = L.h[0] + rng() * (L.h[1] - L.h[0]);
        const lift0 = size * (L.lift[0] + rng() * (L.lift[1] - L.lift[0]));
        const yaw0 = L.fan ? (c / n) * Math.PI * 2 + (rng() - 0.5) * 0.45 : rng() * Math.PI * 2;

        for (let k = 0; k < stackN; k++) {
          const shrink = L.stack ? 1 - k * L.stack.shrink : 1;
          const w = w0 * shrink;
          _pos.copy(sample.position)
            .addScaledVector(sample.bitangent, spreadLat)
            .addScaledVector(sample.tangent, spreadFwd)
            .addScaledVector(_dir, lift0 + (L.stack ? k * L.stack.step * size : 0));

          _quat.setFromUnitVectors(_up, _dir);
          _euler.set(L.fan ? L.fan[0] + rng() * L.fan[1] : (rng() - 0.5) * 0.12, yaw0 + k * 0.7, L.fan ? 0 : (rng() - 0.5) * 0.12);
          // fan blades tilt outward: spin round the up line first, then tilt
          if (L.fan) {
            _quatExtra.setFromEuler(new THREE.Euler(0, yaw0, 0));
            _quat.multiply(_quatExtra);
            _quatExtra.setFromEuler(new THREE.Euler(L.fan[0] + rng() * L.fan[1], 0, 0));
            _quat.multiply(_quatExtra);
          } else {
            _quat.multiply(_quatExtra.setFromEuler(_euler));
          }
          _scale.set(w * (L.wx ?? 1), w * hRatio * (L.hFixed ? 1 : 1), w * (L.wz ?? 1));
          _mat.compose(_pos, _quat, _scale);

          const bCol = jitterColor(_colA, colors[L.base], rng, 0.04);
          const tCol = jitterColor(_colB, colors[Math.min(3, L.tip + (rng() < (L.tipMix ?? 0) ? 1 : 0))], rng, 0.05);
          const startW = Math.min(0.86, u * 0.62 + (L.startAdd ?? 0) + k * 0.03 + topBase * 0.06);
          collectors[li].add(_mat, bCol, tCol, startW, Math.min(1.0, startW + 0.24), L.unfurl ?? 0.3, rng(), sample.position, L.flex ?? 0.4);
        }
      }
    });
  }

  const group = new THREE.Group();
  layers.forEach((L, li) => {
    const mesh = collectors[li].toInstancedMesh(geos[L.geo], mats[li]);
    if (mesh) group.add(mesh);
  });
  return finalizeExtraStroke(system, group, options, mats);
}

export function paintRockGarden(system, points, options = {}) {
  return paintRecipe(system, points, options, 'rock_garden', 0.48, 1101, 1.0, 90, [
    { geo: 'pebble', mat: { tr: 0.06, wind: 0 }, count: [1, 2], lat: 1.0, fwd: 0.8, lift: [0, 0], w: [0.5, 1.0], h: [0.85, 1.25], lean: 0.05, base: 0, tip: 1, tipMix: 0.5, flex: 0, unfurl: 0 },
    { geo: 'blob', mat: { tr: 0.3, wind: 0.15 }, count: [0, 2], lat: 1.0, fwd: 0.8, lift: [0.2, 0.45], w: [0.12, 0.26], h: [0.4, 0.6], lean: 0.1, base: 3, tip: 3, flex: 0.2, unfurl: 0.15, startAdd: 0.08 }
  ]);
}

export function paintFernFronds(system, points, options = {}) {
  return paintRecipe(system, points, options, 'fern_fronds', 0.6444, 1404, 0.62, 140, [
      { geo: 'fernFrond', mat: { tr: 0.58, wind: 1.0 }, count: [4, 7], lat: 0.38, fwd: 0.38, lift: [0, 0.02], w: [0.85, 1.35], h: [0.85, 1.2], lean: 0.12, fan: [0.35, 0.38], base: 0, tip: 2, tipMix: 0.5, flex: 1.0, unfurl: 0.75 }
  ]);
}

export function paintCloverField(system, points, options = {}) {
  return paintRecipe(system, points, options, 'clover_field', 0.234, 1505, 0.4, 220, [
    { geo: 'clover', mat: { tr: 0.65, wind: 0.8 }, count: [3, 5], lat: 1.6, fwd: 1.0, lift: [0, 0.05], w: [0.3, 0.55], h: [0.85, 1.2], lean: 0.2, base: 1, tip: 2, tipMix: 0.25, flex: 0.7, unfurl: 0.55 }
  ]);
}

export function paintReedBed(system, points, options = {}) {
  const layers = [
    { geo: 'reedBlade', mat: { tr: 0.58, wind: 1.25 }, count: [5, 8], lat: 0.9, fwd: 0.6, lift: [0, 0.02], w: [0.7, 1.1], h: [1.4, 2.4], lean: 0.12, fan: [0.06, 0.16], base: 0, tip: 2, tipMix: 0.5, flex: 1.15, unfurl: 0.55 }
  ];
  layers.taper = true;
  return paintRecipe(system, points, options, 'reed_bed', 1.872, 1606, 0.5, 150, layers);
}

export function paintSteppingStones(system, points, options = {}) {
  return paintRecipe(system, points, options, 'stepping_stones', 0.308, 1808, 1.3, 60, [
    { geo: 'pebble', mat: { tr: 0.06, wind: 0 }, count: [1, 1], lat: 0.15, fwd: 0.2, lift: [0, 0], w: [0.55, 0.75], h: [0.22, 0.32], lean: 0.02, base: 0, tip: 2, tipMix: 0.4, flex: 0, unfurl: 0 }
  ]);
}
