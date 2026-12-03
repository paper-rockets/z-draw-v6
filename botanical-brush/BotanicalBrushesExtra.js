import * as THREE from 'three';
import {
  createFoliageBlobGeometry,
  createCloverLeafGeometry,
  createSmoothPebbleGeometry,
  createDragonflyBodyGeometry,
  createDragonflyWingsGeometry,
  createReedBladeGeometry,
  createFernFrondGeometry,
  createWaterRippleRingGeometry
} from './BotanicalGeometriesExtra.js';
import {
  createExtraBotanicalMaterial,
  createDragonflyMaterial,
  createWaterRippleMaterial
} from './BotanicalMaterialsExtra.js';

// ============================================================================
// COLOUR SETS (4 per brush, 4 hex colours each)
// ============================================================================
export const EXTRA_BOTANICAL_COLOR_SETS = {
  pebbles_and_stones: [
    { name: 'River Grey', colors: ['#4c5459', '#6e787f', '#98a1a8', '#c2c9ce'] },
    { name: 'Warm Sandstone', colors: ['#6e503b', '#997255', '#c29b7a', '#e3c5a8'] },
    { name: 'Mossy Slate', colors: ['#37423d', '#52635b', '#768c7d', '#9eb59e'] },
    { name: 'Creek Blush', colors: ['#5e494b', '#876d6f', '#b39896', '#d9c5c1'] }
  ],
  dragonfly: [
    { name: 'Pond Azure', colors: ['#17375e', '#2b7bbb', '#7ad1f5', '#e3f7ff'] },
    { name: 'Meadow Darner', colors: ['#1e4226', '#3d8c40', '#8cd96c', '#eefce8'] },
    { name: 'Amber Skimmer', colors: ['#4d2514', '#b8531c', '#f29f38', '#fff1d6'] },
    { name: 'Ruby Glider', colors: ['#4a1521', '#a82339', '#eb5e6c', '#ffe6ea'] }
  ],
  water_ripples: [
    { name: 'Clear Pond', colors: ['#4a8ca8', '#7ac1db', '#bae8f5', '#f2fcff'] },
    { name: 'Jade Stream', colors: ['#3b7d6e', '#6cb8a3', '#ace3d1', '#eefcf7'] },
    { name: 'Golden Reflection', colors: ['#527885', '#8ab0ab', '#f2d091', '#fff8e6'] },
    { name: 'Twilight Pool', colors: ['#3e4e78', '#687eb5', '#a6bce8', '#eef3ff'] }
  ]
};

// ============================================================================
// REGISTRY ENTRIES
// ============================================================================
export const EXTRA_BOTANICAL_BRUSH_REGISTRY = [
  {
    id: 'botanical_pebbles_and_stones',
    name: 'Pebbles and Stones',
    hint: 'Places smooth, rounded river stones that sit still in the wind.',
    variety: 'pebbles_and_stones',
    category: 'Ground Cover',
    defaultSize: 0.055
  },
  {
    id: 'botanical_dragonfly',
    name: 'Dragonfly',
    hint: 'Sends darting dragonflies with fluttering wings hovering above your line.',
    variety: 'dragonfly',
    category: 'Sky and Water',
    defaultSize: 0.065
  },
  {
    id: 'botanical_water_ripples',
    name: 'Water Ripples',
    hint: 'Spreads shimmering concentric water rings that expand and drift.',
    variety: 'water_ripples',
    category: 'Sky and Water',
    defaultSize: 0.08
  }
];

// ============================================================================
// CACHED GEOMETRIES (built once, reused across strokes)
// ============================================================================
let _geoCache = null;
export function getExtraGeometries() {
  if (!_geoCache) {
    _geoCache = {
      blob: createFoliageBlobGeometry(),
      clover: createCloverLeafGeometry(),
      pebble: createSmoothPebbleGeometry(),
      dragonflyBody: createDragonflyBodyGeometry(),
      dragonflyWings: createDragonflyWingsGeometry(),
      reedBlade: createReedBladeGeometry(),
      fernFrond: createFernFrondGeometry(),
      waterRippleRing: createWaterRippleRingGeometry()
    };
  }
  return _geoCache;
}

// ============================================================================
// SEEDED RANDOM & STROKE SAMPLING HELPERS
// ============================================================================
export function createSeededRandom(seedInput) {
  let s = 2166136261 >>> 0;
  if (typeof seedInput === 'number' && Number.isFinite(seedInput)) {
    s = (Math.floor(seedInput * 1000003) ^ 0x9E3779B9) >>> 0;
  } else if (typeof seedInput === 'string') {
    for (let i = 0; i < seedInput.length; i++) {
      s = Math.imul(s ^ seedInput.charCodeAt(i), 16777619) >>> 0;
    }
  }
  if (s === 0) s = 1337;
  return function () {
    s = (s + 0x6D2B79F5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function resolveBrushColors(brushKey, paletteOption) {
  const sets = EXTRA_BOTANICAL_COLOR_SETS[brushKey] || EXTRA_BOTANICAL_COLOR_SETS.pebbles_and_stones;
  let hexList = sets[0].colors;

  if (Array.isArray(paletteOption) && paletteOption.length >= 3) {
    hexList = paletteOption;
  } else if (typeof paletteOption === 'number') {
    hexList = sets[Math.abs(Math.floor(paletteOption)) % sets.length].colors;
  } else if (typeof paletteOption === 'string') {
    const lower = paletteOption.toLowerCase();
    const match = sets.find(s => s.name.toLowerCase() === lower || lower.includes(s.name.toLowerCase()));
    if (match) hexList = match.colors;
  } else if (paletteOption && Array.isArray(paletteOption.colors)) {
    hexList = paletteOption.colors;
  }

  return hexList.map(h => (h instanceof THREE.Color ? h.clone() : new THREE.Color(h)));
}

export function resolveBrushSize(defaultSize, sizeOption) {
  if (typeof sizeOption !== 'number' || sizeOption <= 0) return defaultSize;
  if (sizeOption >= 0.25) return defaultSize * sizeOption;
  return sizeOption;
}

export function buildCurveSamples(points) {
  const valid = [];
  if (Array.isArray(points)) {
    for (let i = 0; i < points.length; i++) {
      const p = points[i];
      if (p && p.position) {
        valid.push({
          position: p.position.clone(),
          normal: (p.normal ? p.normal.clone() : new THREE.Vector3(0, 1, 0)).normalize()
        });
      }
    }
  }
  if (valid.length === 0) {
    valid.push({ position: new THREE.Vector3(0, 0, 0), normal: new THREE.Vector3(0, 1, 0) });
  }
  if (valid.length === 1) {
    const p0 = valid[0];
    const offset = new THREE.Vector3(0.02, 0, 0);
    if (Math.abs(p0.normal.x) > 0.9) offset.set(0, 0.02, 0);
    valid.push({ position: p0.position.clone().add(offset), normal: p0.normal.clone() });
  }

  const cumDist = [0];
  let totalLength = 0;
  for (let i = 1; i < valid.length; i++) {
    totalLength += valid[i].position.distanceTo(valid[i - 1].position);
    cumDist.push(totalLength);
  }

  return {
    points: valid,
    totalLength: Math.max(0.0001, totalLength),
    sampleAt(u) {
      const target = Math.max(0, Math.min(1, u)) * totalLength;
      let idx = 0;
      while (idx < cumDist.length - 2 && cumDist[idx + 1] < target) idx++;
      const d0 = cumDist[idx];
      const d1 = cumDist[idx + 1];
      const frac = d1 > d0 ? (target - d0) / (d1 - d0) : 0;

      const a = valid[idx];
      const b = valid[idx + 1];
      const pos = new THREE.Vector3().lerpVectors(a.position, b.position, frac);
      const normal = new THREE.Vector3().lerpVectors(a.normal, b.normal, frac).normalize();
      const tangent = new THREE.Vector3().subVectors(b.position, a.position);
      if (tangent.lengthSq() < 1e-8) tangent.set(1, 0, 0);
      else tangent.normalize();

      const bitangent = new THREE.Vector3().crossVectors(normal, tangent);
      if (bitangent.lengthSq() < 1e-8) {
        bitangent.set(0, 0, 1);
      } else {
        bitangent.normalize();
      }
      tangent.crossVectors(bitangent, normal).normalize();

      return { position: pos, normal, tangent, bitangent, u: Math.max(0, Math.min(1, u)) };
    }
  };
}

// ============================================================================
// INSTANCED LAYER BUILDER
// ============================================================================
export class InstanceCollector {
  constructor() {
    this.matrices = [];
    this.colorBases = [];
    this.colorTips = [];
    this.growthWindows = [];
    this.stemAnchors = [];
    this.count = 0;
  }

  add(matrix, colorBase, colorTip, startW, endW, unfurlAngle, phaseSeed, anchorVec3, flexWeight) {
    const e = matrix.elements;
    for (let i = 0; i < 16; i++) this.matrices.push(e[i]);
    this.colorBases.push(colorBase.r, colorBase.g, colorBase.b);
    this.colorTips.push(colorTip.r, colorTip.g, colorTip.b);
    this.growthWindows.push(startW, endW, unfurlAngle, phaseSeed);
    this.stemAnchors.push(anchorVec3.x, anchorVec3.y, anchorVec3.z, flexWeight);
    this.count++;
  }

  toInstancedMesh(baseGeometry, material) {
    if (this.count === 0) return null;
    const instGeo = baseGeometry.clone();
    instGeo.setAttribute('aColorBase', new THREE.InstancedBufferAttribute(new Float32Array(this.colorBases), 3));
    instGeo.setAttribute('aColorTip', new THREE.InstancedBufferAttribute(new Float32Array(this.colorTips), 3));
    instGeo.setAttribute('aGrowthWindow', new THREE.InstancedBufferAttribute(new Float32Array(this.growthWindows), 4));
    instGeo.setAttribute('aStemAnchor', new THREE.InstancedBufferAttribute(new Float32Array(this.stemAnchors), 4));

    const mesh = new THREE.InstancedMesh(instGeo, material, this.count);
    mesh.instanceMatrix.array.set(this.matrices);
    mesh.instanceMatrix.needsUpdate = true;
    mesh.frustumCulled = false;
    return mesh;
  }
}

const _mat = new THREE.Matrix4();
const _pos = new THREE.Vector3();
const _quat = new THREE.Quaternion();
const _quatExtra = new THREE.Quaternion();
const _scale = new THREE.Vector3();
const _euler = new THREE.Euler();
const _up = new THREE.Vector3(0, 1, 0);
const _colA = new THREE.Color();
const _colB = new THREE.Color();

export function jitterColor(target, source, rng, amount = 0.05) {
  target.copy(source);
  target.offsetHSL((rng() - 0.5) * amount, (rng() - 0.5) * amount, (rng() - 0.5) * amount);
  return target;
}

/**
 * Registers a stroke into system.strokes (supports Map, Array, or Object)
 * and provides a lightweight growth update hook on both the record and group.userData.
 */
export function finalizeExtraStroke(system, group, options, materials) {
  const id = options && options.id !== undefined ? options.id : THREE.MathUtils.generateUUID();
  const growthSpeed = THREE.MathUtils.clamp(options && options.growthSpeed !== undefined ? options.growthSpeed : 1.0, 0.2, 2.5);
  const initialGrowth = THREE.MathUtils.clamp(options && options.initialGrowth !== undefined ? options.initialGrowth : 0.0, 0.0, 1.0);
  const uGrowth = materials[0].uniforms.uGrowth;
  uGrowth.value = initialGrowth;

  const strokeRecord = {
    id,
    type: 'extra',
    group,
    materials,
    meshes: group.children.slice(),
    uGrowth,
    growth: initialGrowth,
    growthSpeed,
    isGrowing: initialGrowth < 1.0,
    update(dt) {
      if (this.uGrowth.value < 1.0) {
        this.uGrowth.value = Math.min(1.0, this.uGrowth.value + dt * 0.65 * this.growthSpeed);
        this.growth = this.uGrowth.value;
        this.isGrowing = this.uGrowth.value < 1.0;
      }
    },
    setGrowth(val) {
      this.uGrowth.value = THREE.MathUtils.clamp(val, 0.0, 1.0);
      this.growth = this.uGrowth.value;
      this.isGrowing = this.uGrowth.value < 1.0;
    },
    resetGrowth() {
      this.setGrowth(0.0);
    },
    dispose() {
      group.traverse(obj => {
        if (obj.isInstancedMesh && obj.geometry) obj.geometry.dispose();
      });
      for (let i = 0; i < materials.length; i++) materials[i].dispose();
    }
  };

  group.name = `botanical_stroke_${id}`;
  group.userData.strokeId = id;
  group.userData.uGrowth = uGrowth;
  group.userData.growthSpeed = growthSpeed;
  group.userData.strokeRecord = strokeRecord;
  group.userData.update = dt => strokeRecord.update(dt);
  group.userData.setGrowth = val => strokeRecord.setGrowth(val);

  if (system && system.rootGroup) {
    system.rootGroup.add(group);
  }

  if (system && system.strokes) {
    if (typeof system.strokes.set === 'function') {
      system.strokes.set(id, strokeRecord);
    } else if (Array.isArray(system.strokes)) {
      system.strokes.push(strokeRecord);
    } else if (typeof system.strokes === 'object') {
      system.strokes[id] = strokeRecord;
    }
  }

  return { group, strokeRecord };
}

/**
 * Optional helper if your BotanicalBrushSystem needs a single call in its update(dt) loop
 * to advance uGrowth on any growing extra strokes.
 */
export function updateExtraStrokeGrowth(system, dt) {
  if (!system || !system.strokes) return;
  if (typeof system.strokes.forEach === 'function') {
    system.strokes.forEach(s => {
      if (s && typeof s.update === 'function') s.update(dt);
    });
  } else if (typeof system.strokes === 'object') {
    for (const key in system.strokes) {
      const s = system.strokes[key];
      if (s && typeof s.update === 'function') s.update(dt);
    }
  }
}

// ============================================================================
// 6. PEBBLES AND STONES (Smooth rounded stones in varied tones; ZERO wind)
// ============================================================================
export function paintPebblesAndStones(system, points, options = {}) {
  const rng = createSeededRandom(options.seed ?? 606);
  const size = resolveBrushSize(0.264, options.size);
  const density = THREE.MathUtils.clamp(options.density ?? 1.0, 0.4, 2.0);
  const colors = resolveBrushColors('pebbles_and_stones', options.palette);
  const curve = buildCurveSamples(points);
  const geos = getExtraGeometries();

  const uGrowth = { value: options.initialGrowth ?? 0.0 };
  // windMultiplier: 0.0 guarantees stones sit completely still regardless of wind strength
  const stoneMat = createExtraBotanicalMaterial(system.sharedUniforms, uGrowth, {
    translucency: 0.08,
    windMultiplier: 0.0
  });

  const stones = new InstanceCollector();

  const stepDist = Math.max(0.014, size * 0.68 / Math.sqrt(density));
  const stepCount = Math.max(2, Math.min(150, Math.ceil(curve.totalLength / stepDist)));

  for (let i = 0; i < stepCount; i++) {
    const u = stepCount === 1 ? 0.5 : i / (stepCount - 1);
    const sample = curve.sampleAt(u);

    const stonesHere = Math.max(1, Math.round((1.8 + rng() * 2.4) * density));
    for (let s = 0; s < stonesHere; s++) {
      const isHero = s === 0 && rng() < 0.75;
      const spread = isHero ? (rng() - 0.5) * size * 0.35 : (rng() - 0.5) * size * 1.35;
      const fwd = (rng() - 0.5) * size * 0.75;

      _pos.copy(sample.position)
        .addScaledVector(sample.bitangent, spread)
        .addScaledVector(sample.tangent, fwd);

      _quat.setFromUnitVectors(_up, sample.normal);
      _euler.set((rng() - 0.5) * 0.18, rng() * Math.PI * 2, (rng() - 0.5) * 0.18);
      _quat.multiply(_quatExtra.setFromEuler(_euler));

      const baseR = size * (isHero ? 0.44 + rng() * 0.24 : 0.16 + rng() * 0.24);
      _scale.set(
        baseR * (0.85 + rng() * 0.45),
        baseR * (0.48 + rng() * 0.35),
        baseR * (0.80 + rng() * 0.40)
      );
      _mat.compose(_pos, _quat, _scale);

      const toneIdx = Math.floor(rng() * 3);
      const baseCol = jitterColor(_colA, colors[toneIdx], rng, 0.03);
      const topCol = jitterColor(_colB, colors[Math.min(3, toneIdx + 1)], rng, 0.03);

      const startW = u * 0.68 + s * 0.03 + rng() * 0.05;
      // flexWeight = 0.0 and unfurlAngle = 0.0 so stones rise cleanly without bending or swaying
      stones.add(_mat, baseCol, topCol, startW, Math.min(1.0, startW + 0.20), 0.0, rng(), _pos, 0.0);
    }
  }

  const group = new THREE.Group();
  const stoneMesh = stones.toInstancedMesh(geos.pebble, stoneMat);
  if (stoneMesh) group.add(stoneMesh);

  return finalizeExtraStroke(system, group, options, [stoneMat]);
}

// ============================================================================
// 7. DRAGONFLY (Darting & hovering aerial helper with rapid gossamer wingbeat)
// ============================================================================
export function paintDragonfly(system, points, options = {}) {
  const rng = createSeededRandom(options.seed ?? 707);
  const size = resolveBrushSize(0.489, options.size);
  const density = THREE.MathUtils.clamp(options.density ?? 1.0, 0.4, 2.0);
  const colors = resolveBrushColors('dragonfly', options.palette);
  const curve = buildCurveSamples(points);
  const geos = getExtraGeometries();

  const uGrowth = { value: options.initialGrowth ?? 0.0 };
  const bodyMat = createDragonflyMaterial(system.sharedUniforms, uGrowth, false);
  const wingMat = createDragonflyMaterial(system.sharedUniforms, uGrowth, true);

  const bodies = new InstanceCollector();
  const wings = new InstanceCollector();

  const spacing = Math.max(0.035, size * 1.65 / density);
  const count = Math.max(1, Math.min(45, Math.ceil(curve.totalLength / spacing)));

  for (let i = 0; i < count; i++) {
    const u = count === 1 ? 0.5 : i / (count - 1);
    const sample = curve.sampleAt(u);

    const altitude = size * (0.65 + rng() * 0.85);
    const latOffset = (rng() - 0.5) * size * 1.1;

    _pos.copy(sample.position)
      .addScaledVector(sample.normal, altitude)
      .addScaledVector(sample.bitangent, latOffset);

    // Orient along stroke tangent with a slight natural bank/yaw variation
    const lookTarget = _pos.clone()
      .add(sample.tangent)
      .addScaledVector(sample.bitangent, (rng() - 0.5) * 0.7);
    _mat.lookAt(lookTarget, _pos, sample.normal);
    _quat.setFromRotationMatrix(_mat);

    const dfScale = size * (0.65 + rng() * 0.30);
    _scale.set(dfScale, dfScale, dfScale);
    _mat.compose(_pos, _quat, _scale);

    const bodyBase = jitterColor(_colA, colors[0], rng, 0.04);
    const bodyTip = jitterColor(_colB, colors[1], rng, 0.04);
    const wingBase = jitterColor(_colA, colors[2], rng, 0.03);
    const wingTip = jitterColor(_colB, colors[3], rng, 0.02);

    const startW = u * 0.65 + rng() * 0.08;
    const endW = Math.min(1.0, startW + 0.25);
    const hoverRadius = 0.28 + rng() * 0.25; // stored in aGrowthWindow.z
    const phaseSeed = rng();

    bodies.add(_mat, bodyBase, bodyTip, startW, endW, hoverRadius, phaseSeed, _pos, 0.65);
    wings.add(_mat, wingBase, wingTip, startW, endW, hoverRadius, phaseSeed, _pos, 0.65);
  }

  const group = new THREE.Group();
  const bodyMesh = bodies.toInstancedMesh(geos.dragonflyBody, bodyMat);
  const wingMesh = wings.toInstancedMesh(geos.dragonflyWings, wingMat);
  if (bodyMesh) group.add(bodyMesh);
  if (wingMesh) group.add(wingMesh);

  return finalizeExtraStroke(system, group, options, [bodyMat, wingMat]);
}

// ============================================================================
// 10. WATER RIPPLES (Concentric expanding pond rings that shimmer and drift)
// ============================================================================
export function paintWaterRipples(system, points, options = {}) {
  const rng = createSeededRandom(options.seed ?? 1010);
  const size = resolveBrushSize(0.3, options.size);
  const density = THREE.MathUtils.clamp(options.density ?? 1.0, 0.4, 2.0);
  const colors = resolveBrushColors('water_ripples', options.palette);
  const curve = buildCurveSamples(points);
  const geos = getExtraGeometries();

  const uGrowth = { value: options.initialGrowth ?? 0.0 };
  const rippleMat = createWaterRippleMaterial(system.sharedUniforms, uGrowth);

  const rings = new InstanceCollector();

  const centerStep = Math.max(0.024, size * 0.95 / Math.sqrt(density));
  const centerCount = Math.max(2, Math.min(95, Math.ceil(curve.totalLength / centerStep)));

  for (let i = 0; i < centerCount; i++) {
    const u = centerCount === 1 ? 0.5 : i / (centerCount - 1);
    const sample = curve.sampleAt(u);

    const dropCentersHere = Math.max(1, Math.round((0.9 + rng() * 1.1) * density));
    for (let c = 0; c < dropCentersHere; c++) {
      const lat = (rng() - 0.5) * size * 1.15;
      const fwd = (rng() - 0.5) * size * 0.65;
      // Lift 1.5mm above water surface so ripples never z-fight with the canvas plane
      const centerPos = sample.position.clone()
        .addScaledVector(sample.bitangent, lat)
        .addScaledVector(sample.tangent, fwd)
        .addScaledVector(sample.normal, 0.0015 + c * 0.0008);

      const ringQuat = new THREE.Quaternion().setFromUnitVectors(_up, sample.normal);
      _euler.set(0, rng() * Math.PI * 2, 0);
      ringQuat.multiply(_quatExtra.setFromEuler(_euler));

      const maxRadius = size * (0.52 + rng() * 0.42);
      _scale.set(maxRadius, maxRadius, maxRadius);
      _mat.compose(centerPos, ringQuat, _scale);

      const basePeriodOffset = rng();
      const phaseSeed = rng();
      const startW = u * 0.65 + rng() * 0.06;
      const endW = Math.min(1.0, startW + 0.22);

      // 3 staggered concentric wave rings per drop center (spaced 1/3 cycle apart)
      for (let w = 0; w < 3; w++) {
        const cycleOffset = (basePeriodOffset + w / 3.0) % 1.0;
        const slopeCol = jitterColor(_colA, w === 0 ? colors[0] : colors[1], rng, 0.03);
        const crestCol = jitterColor(_colB, w === 2 ? colors[3] : colors[2], rng, 0.03);

        rings.add(_mat, slopeCol, crestCol, startW, endW, cycleOffset, phaseSeed + w * 0.19, centerPos, 0.35);
      }
    }
  }

  const group = new THREE.Group();
  const ringMesh = rings.toInstancedMesh(geos.waterRippleRing, rippleMat);
  if (ringMesh) group.add(ringMesh);

  return finalizeExtraStroke(system, group, options, [rippleMat]);
}
