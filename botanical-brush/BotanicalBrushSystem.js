// BotanicalBrushSystem.js
import * as THREE from 'three';
import {
  SeededRandom,
  BOTANICAL_PALETTES,
  jitterColor,
  computeParallelTransportFrames
} from './BotanicalPalettesAndMath.js';
import {
  BotanicalGeometryLibrary,
  buildTaperedTubeBufferData,
  mergeTubeDataToGeometry
} from './BotanicalGeometries.js';
import {
  createTubeBotanicalMaterial,
  createInstancedFoliageMaterial
} from './BotanicalMaterials.js';
import {
  paintPebblesAndStones,
  paintDragonfly,
  paintWaterRipples,
  EXTRA_BOTANICAL_BRUSH_REGISTRY,
  EXTRA_BOTANICAL_COLOR_SETS,
  updateExtraStrokeGrowth
} from './BotanicalBrushesExtra.js';
import { paintOrchid } from './OrchidBrush.js';
import { leftOutFlowers } from './leftOutFlowers.js';
import { paintLightMeadow, paintLightVine, paintSummerFlowers } from './LightMeadow.js';
import { paintNewFlower } from './NewFlowers.js';
import { lightFlowers } from './lightFlowers.js';
import { paintMeadowField } from './MeadowFieldBrush.js';
import { paintBankFill } from './BankFillBrush.js';
import { paintToonWildflowerField } from './ToonWildflowerField.js';
import { paintSummerMeadowField } from './SummerMeadowBrush.js';
import { paintToonWater } from './ToonWaterBrush.js';
import { paintGoldenWheatField, paintDandelionPatch } from './ToonNaturePack.js';
import { paintFlock } from './FlockBrush.js';
import { paintFlowerPack } from './ToonFlowerPack.js';
import { paintGardenPack } from './ToonGardenPack.js';
import { paintRain } from './RainBrush.js';
import {
  paintRockGarden,
  paintFernFronds,
  paintCloverField,
  paintReedBed,
  paintSteppingStones
} from './BotanicalBrushesMore.js';

const DELETED_PLANTS = new Set(['orchid_bloom', 'ghibli_grass', 'ghibli_tree_copse', 'mossy_log', 'bushy_shrub', 'blossom_branch', 'pine_sprigs', 'mushrooms', 'moss_and_clover', 'floating_lilies', 'cattails']);

const UP_VECTOR = new THREE.Vector3(0, 1, 0);

export class BotanicalBrushSystem {
  constructor(container, config = {}) {
    this.container = container;
    this.rootGroup = new THREE.Group();
    this.rootGroup.name = 'BotanicalBrushRoot';
    if (this.container) {
      this.container.add(this.rootGroup);
    }

    this.geometryLibrary = new BotanicalGeometryLibrary();
    this.strokes = new Map();
    this.placedBlossoms = []; // Scene-wide 3D blossom spheres for crown-shyness anti-clipping
    this._nextId = 1;

    const isMobileOrTablet =
      typeof navigator !== 'undefined' &&
      (/Android|webOS|iPhone|iPad|iPod|SM-P61/i.test(navigator.userAgent) ||
        navigator.maxTouchPoints > 1);

    this.isPlaying = true;
    this.isFrozen = false;
    this.qualityScale = config.qualityScale ?? (isMobileOrTablet ? 0.80 : 1.0);

    this.sharedUniforms = {
      uTime: { value: 0.0 },
      uWindDir: { value: new THREE.Vector3(1.0, 0.0, 0.35).normalize() },
      uWindStrength: { value: config.windStrength ?? 0.45 },
      uSunDirection: { value: new THREE.Vector3(0.55, 0.85, 0.45).normalize() },
      uSunColor: { value: new THREE.Color('#fff8eb') },
      uSkyColor: { value: new THREE.Color('#f0f6f2') },
      uGroundColor: { value: new THREE.Color('#80947b') },
      // Multiplies the (otherwise unlit) grass: white = the old flat look.
      uLitTint: { value: new THREE.Color(1, 1, 1) }
    };

    this.flowerDefaults = {
      // 'wildflower' | 'daisy' | 'bellflower' | 'cluster' | 'tulip' | 'poppy' | 'orchid' | 'mixed'
      flowerType: 'mixed',
      size: 1.0,
      density: 1.0,
      palette: 'meadowStorybook',
      variation: 0.35,
      growthSpeed: 0.85,
      windStrength: 0.45
    };

    this.vineDefaults = {
      stemThickness: 1.0,
      leafDensity: 1.0,
      branchDensity: 0.65,
      flowerDensity: 0.55,
      palette: 'meadowStorybook',
      growthSpeed: 0.55,
      windStrength: 0.45
    };
  }

  // ============================================================================
  // PUBLIC API — FLOWER BRUSH
  // ============================================================================

  createFlower(position, options = {}) {
    const posVec = new THREE.Vector3(position.x, position.y, position.z);
    const normalVec = options.normal
      ? new THREE.Vector3(options.normal.x, options.normal.y, options.normal.z).normalize()
      : new THREE.Vector3(0, 1, 0);

    return this.paintFlowers([{ position: posVec, normal: normalVec }], {
      ...options,
      singlePlant: true
    });
  }

  paintFlowers(points, options = {}) {
    if (!points || points.length === 0) return null;

    const mergedOpts = { ...this.flowerDefaults, ...options };
    const seed = mergedOpts.seed ?? Math.floor(Math.random() * 2147483647);
    const rng = new SeededRandom(seed);
    const id = mergedOpts.id ?? `flower_stroke_${this._nextId++}`;

    const normalizedPts = points.map((pt) => {
      if (pt.position) {
        return {
          position: new THREE.Vector3(pt.position.x, pt.position.y, pt.position.z),
          normal: pt.normal
            ? new THREE.Vector3(pt.normal.x, pt.normal.y, pt.normal.z).normalize()
            : new THREE.Vector3(0, 1, 0)
        };
      }
      return {
        position: new THREE.Vector3(pt.x, pt.y, pt.z),
        normal: mergedOpts.normal
          ? new THREE.Vector3(mergedOpts.normal.x, mergedOpts.normal.y, mergedOpts.normal.z).normalize()
          : new THREE.Vector3(0, 1, 0)
      };
    });

    const plantings = this._sampleFlowerPlantingsAlongStroke(normalizedPts, mergedOpts, rng);

    const strokeGroup = new THREE.Group();
    strokeGroup.name = id;

    const tubeDataList = [];
    const instanceBuckets = {
      wildflowerPetal: [],
      daisyPetal: [],
      bellCorolla: [],
      clusterPetal: [],
      tulipTepal: [],
      poppyPetal: [],
      orchidPetal: [],
      orchidLip: [],
      leafLanceolate: [],
      leafTulip: [],
      flowerCenter: [],
      calyxBud: [],
      calyxCup: []
    };

    const paletteObj = BOTANICAL_PALETTES[mergedOpts.palette] || BOTANICAL_PALETTES.meadowStorybook;
    const totalPlants = Math.max(1, plantings.length);
    const strokeBlossomSpheres = [];

    plantings.forEach((plant, idx) => {
      const strokeProgress = totalPlants > 1 ? idx / (totalPlants - 1) : 0.0;
      const plantWindowStart = strokeProgress * 0.50;
      const plantWindowEnd = plantWindowStart + 0.50;

      this._buildSingleProceduralFlower({
        strokeId: id,
        plant,
        options: mergedOpts,
        paletteObj,
        rng,
        plantWindowStart,
        plantWindowEnd,
        tubeDataList,
        instanceBuckets,
        strokeBlossomSpheres
      });
    });

    const materials = [];
    const meshes = [];

    if (tubeDataList.length > 0) {
      const stemGeo = mergeTubeDataToGeometry(tubeDataList);
      const stemMat = createTubeBotanicalMaterial(this.sharedUniforms);
      stemMat.uniforms.uGrowth.value = mergedOpts.initialGrowth ?? 0.0;
      const stemMesh = new THREE.Mesh(stemGeo, stemMat);
      strokeGroup.add(stemMesh);
      materials.push(stemMat);
      meshes.push(stemMesh);
    }

    for (const [geomKey, instances] of Object.entries(instanceBuckets)) {
      if (instances.length === 0) continue;
      const isLeaf = geomKey.startsWith('leaf') || geomKey === 'calyxCup';
      const isCenter = geomKey === 'flowerCenter';
      const instMesh = this._createBatchedInstancedMesh(
        this.geometryLibrary.geometries[geomKey],
        instances,
        { isLeaf, isCenter, initialGrowth: mergedOpts.initialGrowth ?? 0.0 }
      );
      strokeGroup.add(instMesh);
      materials.push(instMesh.material);
      meshes.push(instMesh);
    }

    this.rootGroup.add(strokeGroup);

    const strokeRecord = {
      id,
      type: 'flowers',
      seed,
      points: normalizedPts.map((p) => ({
        position: p.position.toArray(),
        normal: p.normal.toArray()
      })),
      options: { ...mergedOpts },
      group: strokeGroup,
      materials,
      meshes,
      blossomSpheres: strokeBlossomSpheres,
      growth: mergedOpts.initialGrowth ?? 0.0,
      growthSpeed: mergedOpts.growthSpeed ?? 0.85,
      resetGrowth: () => this.resetGrowth(id)
    };

    this.strokes.set(id, strokeRecord);
    return strokeRecord;
  }

  // ============================================================================
  // PUBLIC API — GROWING VINES BRUSH
  // ============================================================================

  createVine(points, options = {}) {
    if (!points || points.length < 2) return null;

    const mergedOpts = { ...this.vineDefaults, ...options };
    const seed = mergedOpts.seed ?? Math.floor(Math.random() * 2147483647);
    const rng = new SeededRandom(seed);
    const id = mergedOpts.id ?? `vine_stroke_${this._nextId++}`;

    const rawSamples = points.map((p) => {
      if (p.position) {
        return {
          position: new THREE.Vector3(p.position.x, p.position.y, p.position.z),
          normal: p.normal
            ? new THREE.Vector3(p.normal.x, p.normal.y, p.normal.z).normalize()
            : new THREE.Vector3(0, 1, 0)
        };
      }
      return {
        position: new THREE.Vector3(p.x, p.y, p.z),
        normal: new THREE.Vector3(0, 1, 0)
      };
    });

    const cleanSamples = [rawSamples[0]];
    for (let i = 1; i < rawSamples.length; i++) {
      if (rawSamples[i].position.distanceToSquared(cleanSamples[cleanSamples.length - 1].position) > 0.0004) {
        cleanSamples.push(rawSamples[i]);
      }
    }
    if (cleanSamples.length < 2) {
      cleanSamples.push({
        position: cleanSamples[0].position.clone().add(new THREE.Vector3(0, 0.35, 0)),
        normal: cleanSamples[0].normal.clone()
      });
    }

    const baseRadius = 0.024 * THREE.MathUtils.clamp(mergedOpts.stemThickness, 0.25, 3.0);
    const tipRadius = Math.max(0.0035, baseRadius * 0.16);
    const surfaceClearance = baseRadius * 1.5 + 0.018;

    const liftedPts = cleanSamples.map((s) =>
      s.position.clone().addScaledVector(s.normal, surfaceClearance)
    );

    const baseCurve = new THREE.CatmullRomCurve3(liftedPts, false, 'centripetal', 0.5);
    const totalLength = Math.max(0.15, baseCurve.getLength());
    const controlCount = Math.max(6, Math.min(40, Math.ceil(totalLength * 5.0)));

    const getSurfaceNormalAt = (u) => {
      const fIdx = THREE.MathUtils.clamp(u, 0, 1) * (cleanSamples.length - 1);
      const i0 = Math.floor(fIdx);
      const i1 = Math.min(cleanSamples.length - 1, i0 + 1);
      return cleanSamples[i0].normal
        .clone()
        .lerp(cleanSamples[i1].normal, fIdx - i0)
        .normalize();
    };

    const organicControlPts = [];
    for (let idx = 0; idx <= controlCount; idx++) {
      const u = idx / controlCount;
      const pt = baseCurve.getPointAt(u);
      const tangent = baseCurve.getTangentAt(u).normalize();
      const surfN = getSurfaceNormalAt(u);

      const lateralDir = new THREE.Vector3().crossVectors(tangent, surfN);
      if (lateralDir.lengthSq() < 0.001) lateralDir.set(1, 0, 0);
      lateralDir.normalize();

      const endpointPin = Math.sin(u * Math.PI);
      const lateralWave = Math.sin(u * totalLength * 5.0 + rng.range(0, 6.28)) * 0.022 * endpointPin;
      const outwardArch = Math.abs(Math.cos(u * totalLength * 4.0)) * 0.015 * endpointPin;

      organicControlPts.push(
        pt.addScaledVector(lateralDir, lateralWave).addScaledVector(surfN, outwardArch)
      );
    }

    const vineCurve = new THREE.CatmullRomCurve3(organicControlPts, false, 'centripetal', 0.5);
    const tubularSegments = Math.max(20, Math.min(120, Math.ceil(totalLength * 16 * this.qualityScale)));

    const paletteObj = BOTANICAL_PALETTES[mergedOpts.palette] || BOTANICAL_PALETTES.meadowStorybook;
    const stemBaseHex = rng.pick(paletteObj.stems);
    const stemColorStart = jitterColor(stemBaseHex, rng, 0.02, 0.05, -0.02);
    const stemColorEnd = jitterColor(stemBaseHex, rng, 0.02, 0.06, 0.12);

    const tubeDataList = [];
    const instanceBuckets = {
      leafCordate: [],
      wildflowerPetal: [],
      flowerCenter: [],
      calyxBud: [],
      calyxCup: []
    };

    const mainStemEndWindow = 0.80;
    const vinePhaseSeed = rng.range(0, 10);
    const vineSwayWeight = 0.35;

    tubeDataList.push(
      buildTaperedTubeBufferData(vineCurve, {
        tubularSegments,
        radialSegments: 5,
        radiusStart: baseRadius,
        radiusEnd: tipRadius,
        taperToPoint: true,
        startWindow: 0.0,
        endWindow: mainStemEndWindow,
        swayWeight: vineSwayWeight,
        phaseSeed: vinePhaseSeed,
        nodalSwellFreq: Math.max(4, Math.round(totalLength * 4.5)),
        nodalSwellAmp: 0.12,
        colorStart: stemColorStart,
        colorEnd: stemColorEnd
      })
    );

    const nodeSamples = Math.max(12, Math.ceil(totalLength * 15));
    const vineFrames = computeParallelTransportFrames(vineCurve, nodeSamples, cleanSamples[0].normal);

    const computeHemisphereOutDir = (tangent, surfNormal, angleInHemisphere) => {
      const outN = surfNormal.clone().projectOnPlane(tangent);
      if (outN.lengthSq() < 0.001) outN.copy(surfNormal);
      outN.normalize();
      const sideB = new THREE.Vector3().crossVectors(tangent, outN).normalize();
      return outN
        .clone()
        .multiplyScalar(Math.cos(angleInHemisphere))
        .addScaledVector(sideB, Math.sin(angleInHemisphere))
        .normalize();
    };

    // 2. Alternating vine leaves
    const effectiveLeafDensity = THREE.MathUtils.clamp(mergedOpts.leafDensity * this.qualityScale, 0, 2.5);
    const leafCount = Math.floor(totalLength * 8.2 * effectiveLeafDensity);

    for (let i = 0; i < leafCount; i++) {
      const s = THREE.MathUtils.clamp((i + 0.5 + rng.range(-0.2, 0.2)) / Math.max(1, leafCount), 0.04, 0.96);
      const frame = this._interpolateFrameAt(vineFrames, s);
      const surfN = getSurfaceNormalAt(s);

      const sideSign = i % 2 === 0 ? 1 : -1;
      const hemiAngle = sideSign * rng.range(0.32, 1.15);
      const outDir = computeHemisphereOutDir(frame.tangent, surfN, hemiAngle);

      const startW = s * mainStemEndWindow;
      const endW = Math.min(0.96, startW + 0.16);
      const sizeDecay = 1.0 - 0.45 * Math.pow(s, 1.4);
      const leafScale = rng.range(0.16, 0.25) * sizeDecay * (0.75 + 0.25 * mergedOpts.stemThickness);

      this._addLeafInstance({
        bucket: instanceBuckets.leafCordate,
        origin: frame.point.clone().addScaledVector(outDir, baseRadius * (1.0 - 0.65 * s) * 0.7),
        stemTangent: frame.tangent,
        outDir,
        upNormal: surfN,
        scale: leafScale,
        startW,
        endW,
        anchorPos: frame.point,
        swayFactor: (s * s) * vineSwayWeight,
        phaseSeed: vinePhaseSeed,
        paletteObj,
        rng
      });
    }

    // 3. Branching tendrils & lateral shoots
    const effectiveBranchDensity = THREE.MathUtils.clamp(mergedOpts.branchDensity * this.qualityScale, 0, 2.2);
    const branchNodeCount = Math.floor(totalLength * 3.2 * effectiveBranchDensity);

    for (let i = 0; i < branchNodeCount; i++) {
      const s = THREE.MathUtils.clamp((i + 0.6 + rng.range(-0.2, 0.2)) / Math.max(1, branchNodeCount), 0.1, 0.88);
      const frame = this._interpolateFrameAt(vineFrames, s);
      const surfN = getSurfaceNormalAt(s);
      const sideSign = i % 2 === 0 ? -1 : 1;
      const sideDir = computeHemisphereOutDir(frame.tangent, surfN, sideSign * rng.range(0.35, 1.05));

      const nodeGrowthStart = s * mainStemEndWindow + 0.02;
      const parentRadiusAtNode = THREE.MathUtils.lerp(baseRadius, tipRadius, Math.pow(s, 0.75));

      if (rng.next() < 0.62) {
        const tendrilCurve = this._buildHelicalTendrilCurve(
          frame.point,
          frame.tangent,
          sideDir,
          surfN,
          rng.range(0.15, 0.26) * (1.0 - 0.35 * s),
          rng
        );
        tubeDataList.push(
          buildTaperedTubeBufferData(tendrilCurve, {
            tubularSegments: 14,
            radialSegments: 4,
            radiusStart: parentRadiusAtNode * 0.45,
            radiusEnd: 0.002,
            taperToPoint: true,
            startWindow: nodeGrowthStart,
            endWindow: Math.min(0.95, nodeGrowthStart + 0.18),
            swayWeight: 0.55,
            baseFlex: (s * s) * vineSwayWeight,
            phaseSeed: vinePhaseSeed,
            colorStart: stemColorStart,
            colorEnd: stemColorEnd
          })
        );
      } else {
        const branchLen = rng.range(0.18, 0.32) * (1.0 - 0.4 * s);
        const branchCurve = this._buildLateralBranchCurve(frame.point, frame.tangent, sideDir, surfN, branchLen, rng);
        const branchEndW = Math.min(0.92, nodeGrowthStart + 0.16);
        const branchSway = 0.5;

        tubeDataList.push(
          buildTaperedTubeBufferData(branchCurve, {
            tubularSegments: 8,
            radialSegments: 4,
            radiusStart: parentRadiusAtNode * 0.6,
            radiusEnd: tipRadius * 0.7,
            taperToPoint: true,
            startWindow: nodeGrowthStart,
            endWindow: branchEndW,
            swayWeight: branchSway,
            baseFlex: (s * s) * vineSwayWeight,
            phaseSeed: vinePhaseSeed,
            colorStart: stemColorStart,
            colorEnd: stemColorEnd
          })
        );

        const branchFrames = computeParallelTransportFrames(branchCurve, 4, surfN);
        for (const subS of [0.55, 0.92]) {
          const bf = this._interpolateFrameAt(branchFrames, subS);
          this._addLeafInstance({
            bucket: instanceBuckets.leafCordate,
            origin: bf.point,
            stemTangent: bf.tangent,
            outDir: computeHemisphereOutDir(bf.tangent, surfN, rng.range(-0.7, 0.7)),
            upNormal: surfN,
            scale: rng.range(0.12, 0.17) * (1.0 - 0.3 * s),
            startW: THREE.MathUtils.lerp(nodeGrowthStart, branchEndW, subS),
            endW: Math.min(0.98, branchEndW + 0.10),
            anchorPos: bf.point,
            swayFactor: (s * s) * vineSwayWeight + (subS * subS) * branchSway,
            phaseSeed: vinePhaseSeed,
            paletteObj,
            rng
          });
        }
      }
    }

    // 4. Vine Flower Buds & Blossoms
    const effectiveFlowerDensity = THREE.MathUtils.clamp(mergedOpts.flowerDensity * this.qualityScale, 0, 2.2);
    const blossomCount = Math.floor(totalLength * 2.6 * effectiveFlowerDensity);

    for (let i = 0; i < blossomCount; i++) {
      const s = THREE.MathUtils.clamp((i + 0.5 + rng.range(-0.2, 0.2)) / Math.max(1, blossomCount), 0.10, 0.92);
      const frame = this._interpolateFrameAt(vineFrames, s);
      const surfN = getSurfaceNormalAt(s);
      const outDir = computeHemisphereOutDir(frame.tangent, surfN, rng.range(-0.6, 0.6));

      const pedicelLen = rng.range(0.08, 0.14);
      const p0 = frame.point.clone();
      const p1 = p0.clone().addScaledVector(outDir, pedicelLen * 0.55).addScaledVector(frame.tangent, pedicelLen * 0.2);
      const p2 = p1.clone().addScaledVector(outDir, pedicelLen * 0.55).addScaledVector(surfN, pedicelLen * 0.28);
      const headAxis = p2.clone().sub(p1).normalize();
      const p2Extended = p2.clone().addScaledVector(headAxis, 0.01);
      const pedicelCurve = new THREE.CatmullRomCurve3([p0, p1, p2Extended]);

      const pedicelStartW = s * mainStemEndWindow + 0.04;
      const pedicelEndW = Math.min(0.84, pedicelStartW + 0.10);
      const pedicelSway = 0.45;
      rng.range(0, 10); // (kept so the rest of the vine stays the same)
      const pedicelPhase = vinePhaseSeed;
      const pedicelBase = (s * s) * vineSwayWeight;

      tubeDataList.push(
        buildTaperedTubeBufferData(pedicelCurve, {
          tubularSegments: 5,
          radialSegments: 4,
          radiusStart: baseRadius * 0.32,
          radiusEnd: baseRadius * 0.22,
          taperToPoint: false,
          startWindow: pedicelStartW,
          endWindow: pedicelEndW,
          swayWeight: pedicelSway,
          baseFlex: pedicelBase,
          phaseSeed: pedicelPhase,
          colorStart: stemColorStart,
          colorEnd: stemColorEnd
        })
      );

      if (rng.next() < 0.24) {
        this._addBudInstance({
          bucket: instanceBuckets.calyxBud,
          origin: p2,
          axis: headAxis,
          scale: rng.range(0.06, 0.085),
          startW: pedicelEndW,
          endW: Math.min(0.96, pedicelEndW + 0.12),
          anchorPos: p2Extended,
          swayFactor: pedicelBase + pedicelSway,
          phaseSeed: pedicelPhase,
          paletteObj,
          rng
        });
      } else {
        const bloomStartW = Math.max(pedicelEndW, rng.range(0.74, 0.85));
        const bloomEndW = Math.min(1.0, bloomStartW + rng.range(0.14, 0.24));
        const flowerColorSpec = rng.pick(paletteObj.flowers);

        this._assembleWildflowerHead({
          origin: p2,
          axis: headAxis,
          scale: rng.range(0.14, 0.19),
          startW: bloomStartW,
          endW: bloomEndW,
          stemAnchor: p2Extended,
          swayFactor: pedicelBase + pedicelSway,
          phaseSeed: pedicelPhase,
          flowerColorSpec,
          paletteObj,
          petalBucket: instanceBuckets.wildflowerPetal,
          centerBucket: instanceBuckets.flowerCenter,
          calyxBucket: instanceBuckets.calyxCup,
          rng
        });
      }
    }

    const strokeGroup = new THREE.Group();
    strokeGroup.name = id;
    const materials = [];
    const meshes = [];

    if (tubeDataList.length > 0) {
      const vineGeo = mergeTubeDataToGeometry(tubeDataList);
      const vineMat = createTubeBotanicalMaterial(this.sharedUniforms);
      vineMat.uniforms.uGrowth.value = mergedOpts.initialGrowth ?? 0.0;
      const vineMesh = new THREE.Mesh(vineGeo, vineMat);
      strokeGroup.add(vineMesh);
      materials.push(vineMat);
      meshes.push(vineMesh);
    }

    for (const [geomKey, instances] of Object.entries(instanceBuckets)) {
      if (instances.length === 0) continue;
      const isLeaf = geomKey.startsWith('leaf') || geomKey === 'calyxCup';
      const isCenter = geomKey === 'flowerCenter';
      const instMesh = this._createBatchedInstancedMesh(
        this.geometryLibrary.geometries[geomKey],
        instances,
        { isLeaf, isCenter, initialGrowth: mergedOpts.initialGrowth ?? 0.0 }
      );
      strokeGroup.add(instMesh);
      materials.push(instMesh.material);
      meshes.push(instMesh);
    }

    this.rootGroup.add(strokeGroup);

    const strokeRecord = {
      id,
      type: 'vine',
      seed,
      points: cleanSamples.map((s) => ({
        position: s.position.toArray(),
        normal: s.normal.toArray()
      })),
      options: { ...mergedOpts },
      group: strokeGroup,
      materials,
      meshes,
      blossomSpheres: [],
      growth: mergedOpts.initialGrowth ?? 0.0,
      growthSpeed: mergedOpts.growthSpeed ?? 0.55,
      resetGrowth: () => this.resetGrowth(id)
    };

    this.strokes.set(id, strokeRecord);
    return strokeRecord;
  }

  // ============================================================================
  // PUBLIC API — ANIMATION, WIND, LIFECYCLE & SERIALIZATION
  // ============================================================================

  /**
   * Lets the plants follow the scene's sun. `lit` false puts back the built-in sun.
   * dir = direction towards the light, colour = hex string, strength = 1 for the app's default brightness.
   */
  setSceneSun(lit, dir, colorHex, strength = 1) {
    const u = this.sharedUniforms;
    if (!lit || !dir) {
      u.uSunDirection.value.set(0.55, 0.85, 0.45).normalize();
      u.uSunColor.value.set('#fff8eb');
      u.uLitTint.value.setRGB(1, 1, 1);
      return;
    }
    u.uSunDirection.value.set(dir.x, dir.y, dir.z).normalize();
    const k = THREE.MathUtils.clamp(strength, 0.3, 1.5);
    u.uSunColor.value.set(colorHex || '#fff8eb').multiplyScalar(k);
    // Grass has no surface normals: it takes the sun's colour and how high the sun is.
    const elevation = 0.55 + 0.45 * THREE.MathUtils.clamp(u.uSunDirection.value.y, 0, 1);
    const tint = new THREE.Color(colorHex || '#fff8eb').multiplyScalar(k * elevation);
    u.uLitTint.value.setRGB(Math.min(1.15, tint.r), Math.min(1.15, tint.g), Math.min(1.15, tint.b));
  }

  setWind(direction, strength) {
    if (direction) {
      this.sharedUniforms.uWindDir.value.set(direction.x, direction.y, direction.z);
      if (this.sharedUniforms.uWindDir.value.lengthSq() > 0.0001) {
        this.sharedUniforms.uWindDir.value.normalize();
      }
    }
    if (typeof strength === 'number') {
      this.sharedUniforms.uWindStrength.value = THREE.MathUtils.clamp(strength, 0.0, 2.5);
    }
  }

  update(deltaTime) {
    if (this.isFrozen) return;
    const dt = Math.min(Math.max(0.0, deltaTime), 0.1);
    this.sharedUniforms.uTime.value += dt;

    if (!this.isPlaying) return;

    for (const stroke of this.strokes.values()) {
      if (typeof stroke.update === 'function') {
        stroke.update(dt);
      } else if (stroke.growth < 1.0) {
        stroke.growth = Math.min(1.0, stroke.growth + dt * stroke.growthSpeed);
        for (const mat of stroke.materials) {
          if (mat.uniforms && mat.uniforms.uGrowth) {
            mat.uniforms.uGrowth.value = stroke.growth;
          }
        }
      }
    }
  }

  play() {
    this.isPlaying = true;
    this.isFrozen = false;
  }

  pause() {
    this.isPlaying = false;
  }

  freeze() {
    this.isFrozen = true;
  }

  resetGrowth(strokeId = null) {
    const targets = strokeId
      ? [this.strokes.get(strokeId)].filter(Boolean)
      : Array.from(this.strokes.values());

    for (const stroke of targets) {
      if (typeof stroke.setGrowth === 'function') {
        stroke.setGrowth(0.0);
      } else {
        stroke.growth = 0.0;
        for (const mat of stroke.materials) {
          if (mat.uniforms && mat.uniforms.uGrowth) {
            mat.uniforms.uGrowth.value = 0.0;
          }
        }
      }
    }
    this.isPlaying = true;
    this.isFrozen = false;
  }

  setQualityScale(scale) {
    this.qualityScale = THREE.MathUtils.clamp(scale, 0.35, 1.5);
  }

  updateStroke(strokeId, newPoints = null, newOptions = {}) {
    const existing = this.strokes.get(strokeId);
    if (!existing) return null;

    const pts = newPoints ?? existing.points;
    const opts = {
      ...existing.options,
      ...newOptions,
      id: existing.id,
      seed: newOptions.seed ?? existing.seed,
      initialGrowth: newOptions.initialGrowth ?? existing.growth
    };

    this.removeStroke(strokeId);
    return existing.type === 'vine' ? this.createVine(pts, opts) : this.paintFlowers(pts, opts);
  }

  // Banks give way to water: whenever the water on screen (or a bank) is added, removed or moved, each bank takes the
  // plants standing in water away and gives the others back. True when something changed.
  syncBanks() {
    let banks = null;
    for (const s of this.strokes.values()) if (s.type === 'bank_fill') (banks ??= []).push(s);
    if (!banks) return false;
    const shown = (o) => { for (; o; o = o.parent) { if (!o.visible) return false; if (o.isScene) return true; } return false; };
    const waters = [];
    let key = '';
    for (const s of this.strokes.values()) {
      if (s.type !== 'toon_water' || !shown(s.group)) continue;
      s.group.updateWorldMatrix(true, false);
      waters.push(s);
      key += `${s.id}:${s.group.matrixWorld.elements.join(',')};`;
    }
    let ready = null; // worked out only on the frames where a bank really has to be redone
    let changed = false;
    for (const bank of banks) {
      bank.group.updateWorldMatrix(true, false);
      const k = `${key}|${bank.group.matrixWorld.elements.join(',')}`;
      if (k === bank.waterKey) continue;
      bank.waterKey = k;
      ready ??= waters.map((s) => ({ sample: s.sample, bounds: s.bounds, inverse: s.group.matrixWorld.clone().invert() }));
      bank.applyWater(ready);
      changed = true;
    }
    return changed;
  }

  removeStroke(strokeId) {
    const stroke = this.strokes.get(strokeId);
    if (!stroke) return;

    this.rootGroup.remove(stroke.group);
    if (Array.isArray(stroke.meshes)) {
      for (const mesh of stroke.meshes) {
      if (mesh.geometry && !Object.values(this.geometryLibrary.geometries).includes(mesh.geometry)) {
        mesh.geometry.dispose();
      }
    }
    }
    for (const mat of stroke.materials) {
      mat.dispose();
    }
    this.placedBlossoms = this.placedBlossoms.filter((b) => b.strokeId !== strokeId);
    this.strokes.delete(strokeId);
  }

  clearAll() {
    for (const id of Array.from(this.strokes.keys())) {
      this.removeStroke(id);
    }
    this.placedBlossoms = [];
  }

  toJSON() {
    const strokesData = [];
    for (const stroke of this.strokes.values()) {
      strokesData.push({
        id: stroke.id,
        type: stroke.type,
        seed: stroke.seed,
        points: stroke.points,
        options: stroke.options,
        growth: stroke.growth
      });
    }
    return {
      version: 3,
      windDirection: this.sharedUniforms.uWindDir.value.toArray(),
      windStrength: this.sharedUniforms.uWindStrength.value,
      strokes: strokesData
    };
  }

  fromJSON(data, { replayGrowth = false } = {}) {
    if (!data || !Array.isArray(data.strokes)) return;
    this.clearAll();

    if (data.windDirection) {
      this.setWind(new THREE.Vector3().fromArray(data.windDirection), data.windStrength ?? 0.45);
    }

    for (const item of data.strokes) {
      const opts = {
        ...item.options,
        id: item.id,
        seed: item.seed,
        initialGrowth: replayGrowth ? 0.0 : (item.growth ?? 1.0)
      };

      const pts = item.points.map((ptObj) =>
        Array.isArray(ptObj)
          ? new THREE.Vector3().fromArray(ptObj)
          : {
              position: new THREE.Vector3().fromArray(ptObj.position),
              normal: new THREE.Vector3().fromArray(ptObj.normal || [0, 1, 0])
            }
      );

      if (item.type === 'vine') {
        this.createVine(pts, opts);
      } else {
        this.paintFlowers(pts, opts);
      }
    }
  }

  dispose() {
    this.clearAll();
    this.geometryLibrary.dispose();
    if (this.container && this.rootGroup.parent === this.container) {
      this.container.remove(this.rootGroup);
    }
  }

  // ============================================================================
  // INTERNAL PROCEDURAL BUILDERS
  // ============================================================================

  _sampleFlowerPlantingsAlongStroke(normalizedPts, options, rng) {
    if (options.singlePlant || normalizedPts.length === 1) {
      return [
        {
          position: normalizedPts[0].position.clone(),
          normal: normalizedPts[0].normal.clone(),
          leanBias: new THREE.Vector3()
        }
      ];
    }

    const pts = [normalizedPts[0]];
    for (let i = 1; i < normalizedPts.length; i++) {
      if (normalizedPts[i].position.distanceToSquared(pts[pts.length - 1].position) > 0.0009) {
        pts.push(normalizedPts[i]);
      }
    }
    if (pts.length === 1) {
      return [{ position: pts[0].position.clone(), normal: pts[0].normal.clone(), leanBias: new THREE.Vector3() }];
    }

    const curve = new THREE.CatmullRomCurve3(pts.map((p) => p.position), false, 'centripetal', 0.5);
    const arcLen = curve.getLength();
    const effectiveDensity = THREE.MathUtils.clamp(options.density * this.qualityScale, 0.2, 2.8);
    // A field (owner 2026-11-20) plants about 2.6x as many flowers, spread about 3.4x as wide, a little closer together.
    const field = options.field ? 1 : 0;
    const count = Math.max(2, Math.ceil(arcLen * 2.6 * effectiveDensity * (field ? 2.6 : 1)));
    const scatterRadius = 0.18 * (0.5 + options.variation) * options.size * (field ? 3.4 : 1);
    const minRootSpacing = 0.28 * options.size * (field ? 0.75 : 1);

    const plantings = [];
    for (let i = 0; i < count; i++) {
      const u = THREE.MathUtils.clamp((i + 0.5 + rng.range(-0.28, 0.28)) / count, 0.0, 1.0);
      const posOnCurve = curve.getPointAt(u);
      const tangent = curve.getTangentAt(u).normalize();

      const floatIdx = u * (pts.length - 1);
      const idx0 = Math.floor(floatIdx);
      const idx1 = Math.min(pts.length - 1, idx0 + 1);
      const interpNormal = pts[idx0].normal.clone().lerp(pts[idx1].normal, floatIdx - idx0).normalize();

      const sideVec = new THREE.Vector3().crossVectors(tangent, interpNormal);
      if (sideVec.lengthSq() < 0.001) sideVec.set(1, 0, 0);
      sideVec.normalize();

      const altSign = i % 2 === 0 ? 1 : -1;
      const lateralOffset = altSign * rng.range(0.05, scatterRadius);
      const forwardOffset = rng.range(-scatterRadius * 0.25, scatterRadius * 0.25);
      const candidatePos = posOnCurve
        .clone()
        .addScaledVector(sideVec, lateralOffset)
        .addScaledVector(tangent, forwardOffset);

      const leanBias = new THREE.Vector3();
      for (const prev of plantings) {
        const diff = candidatePos.clone().sub(prev.position);
        const dist = diff.length();
        if (dist < minRootSpacing && dist > 0.0001) {
          const pushDir = diff.projectOnPlane(interpNormal).normalize();
          candidatePos.addScaledVector(pushDir, minRootSpacing - dist);
          leanBias.addScaledVector(pushDir, 0.22);
        }
      }

      plantings.push({
        position: candidatePos,
        normal: interpNormal,
        leanBias
      });
    }

    return plantings;
  }

  /**
   * 3D Crown-Shyness Solver: pushes a new flower apex away from all existing blossom heads
   * in the scene so petals never slice into adjacent flowers!
   */
  _resolveCrownCollision(apexPos, headRadius, growDir, strokeId, strokeBlossomSpheres) {
    const resolvedPos = apexPos.clone();
    const tiltBias = new THREE.Vector3();

    for (let iter = 0; iter < 2; iter++) {
      for (const existing of this.placedBlossoms) {
        const diff = resolvedPos.clone().sub(existing.center);
        const dist = diff.length();
        const minAllowed = (headRadius + existing.radius) * 1.08;
        if (dist < minAllowed) {
          const pushDir =
            dist > 0.0001
              ? diff.clone().normalize()
              : new THREE.Vector3(1, 0.2, 0).normalize();
          // Push primarily horizontally/laterally so stem height stays natural
          pushDir.y *= 0.35;
          if (pushDir.lengthSq() < 0.001) pushDir.set(1, 0, 0);
          pushDir.normalize();

          const pushDist = minAllowed - dist;
          resolvedPos.addScaledVector(pushDir, pushDist);
          tiltBias.addScaledVector(pushDir, 0.32);
        }
      }
    }

    const record = { strokeId, center: resolvedPos.clone(), radius: headRadius };
    this.placedBlossoms.push(record);
    if (strokeBlossomSpheres) strokeBlossomSpheres.push(record);

    return { resolvedPos, tiltBias };
  }

  _buildSingleProceduralFlower({
    strokeId,
    plant,
    options,
    paletteObj,
    rng,
    plantWindowStart,
    plantWindowEnd,
    tubeDataList,
    instanceBuckets,
    strokeBlossomSpheres
  }) {
    const varAmount = THREE.MathUtils.clamp(options.variation ?? 0.35, 0.0, 1.0);
    const scaleJitter = 1.0 + rng.range(-0.22, 0.26) * varAmount;
    const flowerSize = Math.max(0.25, options.size * scaleJitter);

    const varieties = ['wildflower', 'daisy', 'bellflower', 'cluster', 'tulip', 'poppy', 'orchid'];
    const flowerType =
      options.flowerType === 'mixed'
        // options.flowerTypes (owner 2026-11-27, 'as light as possible'): a mix limited to these kinds, so a meadow's
        // brush flowers are all painted in ONE batch instead of one batch per kind.
        ? rng.pick(Array.isArray(options.flowerTypes) && options.flowerTypes.length ? options.flowerTypes.filter((v) => varieties.includes(v)) : varieties.filter((v) => !leftOutFlowers.has(v)))
        : varieties.includes(options.flowerType)
        ? options.flowerType
        : 'wildflower';

    const stemHeight = rng.range(0.50, 0.78) * flowerSize;
    const surfNormal = plant.normal.clone();
    // Embed stem root slightly below surface contact point (-0.018) so stems never float above curved ground
    const rootPos = plant.position.clone().addScaledVector(surfNormal, -0.018);

    const growDir = surfNormal
      .clone()
      .lerp(UP_VECTOR, 0.65)
      .add(plant.leanBias || new THREE.Vector3())
      .normalize();

    const randomAzimuth = rng.range(0, Math.PI * 2);
    const ortho1 = new THREE.Vector3(Math.cos(randomAzimuth), 0, Math.sin(randomAzimuth))
      .projectOnPlane(growDir)
      .normalize();

    const bendAmount = stemHeight * rng.range(0.12, 0.24) * (0.4 + varAmount);

    let p0 = rootPos.clone();
    let p1, p2, p3, p4;

    if (flowerType === 'bellflower') {
      p1 = rootPos.clone().addScaledVector(growDir, stemHeight * 0.38).addScaledVector(ortho1, -bendAmount * 0.12);
      p2 = rootPos.clone().addScaledVector(growDir, stemHeight * 0.78).addScaledVector(ortho1, bendAmount * 0.35);
      p3 = rootPos.clone().addScaledVector(growDir, stemHeight * 1.04).addScaledVector(ortho1, bendAmount * 1.25);
      p4 = rootPos.clone().addScaledVector(growDir, stemHeight * 0.96).addScaledVector(ortho1, bendAmount * 2.10);
    } else if (flowerType === 'orchid') {
      // Graceful arching Orchid raceme
      p1 = rootPos.clone().addScaledVector(growDir, stemHeight * 0.42).addScaledVector(ortho1, bendAmount * 0.2);
      p2 = rootPos.clone().addScaledVector(growDir, stemHeight * 0.82).addScaledVector(ortho1, bendAmount * 0.85);
      p3 = rootPos.clone().addScaledVector(growDir, stemHeight * 1.05).addScaledVector(ortho1, bendAmount * 1.65);
    } else if (flowerType === 'tulip') {
      const tulipBend = bendAmount * 0.4;
      p1 = rootPos.clone().addScaledVector(growDir, stemHeight * 0.35).addScaledVector(ortho1, tulipBend * 0.4);
      p2 = rootPos.clone().addScaledVector(growDir, stemHeight * 0.72).addScaledVector(ortho1, tulipBend * 0.75);
      p3 = rootPos.clone().addScaledVector(growDir, stemHeight * 1.02).addScaledVector(ortho1, tulipBend * 0.6);
    } else {
      p1 = rootPos.clone().addScaledVector(growDir, stemHeight * 0.36).addScaledVector(ortho1, bendAmount * 0.5);
      p2 = rootPos.clone().addScaledVector(growDir, stemHeight * 0.72).addScaledVector(ortho1, bendAmount * 0.85);
      p3 = rootPos.clone().addScaledVector(growDir, stemHeight).addScaledVector(ortho1, bendAmount * 0.65);
    }

    // Apply 3D Crown-Shyness collision avoidance at the flower head apex so blossoms never clip into each other!
    const headRadiusMap = {
      wildflower: 0.18,
      daisy: 0.22,
      bellflower: 0.18,
      cluster: 0.22,
      tulip: 0.14,
      poppy: 0.21,
      orchid: 0.22
    };
    const headRadius = (headRadiusMap[flowerType] || 0.18) * flowerSize;
    const rawApex = p4 || p3;
    const { resolvedPos, tiltBias } = this._resolveCrownCollision(
      rawApex,
      // options.crownSpacing (owner 2026-11-27): meadows ask for more room between heads so flowers of different
      // kinds do not overlap; default 1 = as before.
      headRadius * (options.crownSpacing ?? 1),
      growDir,
      strokeId,
      strokeBlossomSpheres
    );

    const apexShift = resolvedPos.clone().sub(rawApex);
    if (p4) {
      p2.addScaledVector(apexShift, 0.35);
      p3.addScaledVector(apexShift, 0.75);
      p4.copy(resolvedPos);
    } else {
      p1.addScaledVector(apexShift, 0.25);
      p2.addScaledVector(apexShift, 0.65);
      p3.copy(resolvedPos);
    }

    const stemPoints = p4 ? [p0, p1, p2, p3, p4] : [p0, p1, p2, p3];
    const stemBaseCurve = new THREE.CatmullRomCurve3(stemPoints, false, 'centripetal', 0.5);
    const stemFrames = computeParallelTransportFrames(stemBaseCurve, 10);

    const apexPos = stemFrames.points[stemFrames.points.length - 1].clone();
    const apexTangent = stemFrames.tangents[stemFrames.tangents.length - 1]
      .clone()
      .addScaledVector(tiltBias, 0.35)
      .normalize();

    // Extend tube end 0.012 *into* the flower receptacle so there is NEVER a visible gap
    const stemPointsExtended = [...stemPoints];
    stemPointsExtended[stemPointsExtended.length - 1] = apexPos
      .clone()
      .addScaledVector(apexTangent, 0.012 * flowerSize);
    const stemCurve = new THREE.CatmullRomCurve3(stemPointsExtended, false, 'centripetal', 0.5);
    const stemEndPoint = stemPointsExtended[stemPointsExtended.length - 1];

    const stemSpan = plantWindowEnd - plantWindowStart;
    const stemEndW = plantWindowStart + stemSpan * 0.55;

    const stemHex = rng.pick(paletteObj.stems);
    const stemColorStart = jitterColor(stemHex, rng, 0.02, 0.05, -0.02);
    const stemColorEnd = jitterColor(stemHex, rng, 0.02, 0.05, 0.10);
    const stemBaseRadius = (flowerType === 'tulip' || flowerType === 'orchid' ? 0.017 : 0.014) * flowerSize;
    const stemTipRadius = (flowerType === 'tulip' ? 0.0085 : 0.006) * flowerSize;

    // Shared sway weight and phase seed for this entire stem + flower head so they move as one unit!
    const stemSwayWeight = 0.65 * flowerSize;
    const stemPhaseSeed = rng.range(0, 10);

    tubeDataList.push(
      buildTaperedTubeBufferData(stemCurve, {
        tubularSegments: lightFlowers.on ? 8 : 14,
        radialSegments: lightFlowers.on ? 4 : 5,
        radiusStart: stemBaseRadius,
        radiusEnd: stemTipRadius,
        taperToPoint: false,
        startWindow: plantWindowStart,
        endWindow: stemEndW,
        swayWeight: stemSwayWeight,
        phaseSeed: stemPhaseSeed,
        colorStart: stemColorStart,
        colorEnd: stemColorEnd
      })
    );

    // Stem foliage
    if (flowerType === 'tulip' || flowerType === 'orchid') {
      const numBasal = 2;
      for (let il = 0; il < numBasal; il++) {
        const leafS = 0.06 + il * 0.10;
        const lf = this._interpolateFrameAt(stemFrames, leafS);
        const leafAngle = il * Math.PI + rng.range(-0.35, 0.35);
        const outDir = lf.normal
          .clone()
          .multiplyScalar(Math.cos(leafAngle))
          .addScaledVector(lf.binormal, Math.sin(leafAngle))
          .normalize();

        const leafStartW = THREE.MathUtils.lerp(plantWindowStart, stemEndW, leafS);
        const leafEndW = Math.min(plantWindowEnd, leafStartW + stemSpan * 0.35);
        const leafScale = (flowerType === 'orchid' ? rng.range(0.22, 0.28) : rng.range(0.26, 0.35)) * flowerSize;

        this._addTulipLeafInstance({
          bucket: instanceBuckets.leafTulip,
          origin: lf.point,
          stemTangent: lf.tangent,
          outDir,
          scale: leafScale,
          startW: leafStartW,
          endW: leafEndW,
          anchorPos: lf.point,
          swayFactor: (leafS * leafS) * stemSwayWeight,
          phaseSeed: stemPhaseSeed,
          paletteObj,
          rng
        });
      }
    } else {
      const leafCount = rng.int(1, 2);
      for (let il = 0; il < leafCount; il++) {
        const leafS = THREE.MathUtils.clamp(0.22 + il * 0.25 + rng.range(-0.05, 0.05), 0.15, 0.65);
        const lf = this._interpolateFrameAt(stemFrames, leafS);
        const leafAngle = il * 2.5 + rng.range(-0.4, 0.4);
        const outDir = lf.normal
          .clone()
          .multiplyScalar(Math.cos(leafAngle))
          .addScaledVector(lf.binormal, Math.sin(leafAngle))
          .normalize();

        const leafStartW = THREE.MathUtils.lerp(plantWindowStart, stemEndW, leafS);
        const leafEndW = Math.min(plantWindowEnd, leafStartW + stemSpan * 0.30);

        this._addLeafInstance({
          bucket: instanceBuckets.leafLanceolate,
          origin: lf.point,
          stemTangent: lf.tangent,
          outDir,
          upNormal: growDir,
          scale: rng.range(0.15, 0.22) * flowerSize * (1.0 - 0.25 * leafS),
          startW: leafStartW,
          endW: leafEndW,
          anchorPos: lf.point,
          swayFactor: (leafS * leafS) * stemSwayWeight,
          phaseSeed: stemPhaseSeed,
          paletteObj,
          rng
        });
      }
    }

    const flowerColorSpec = rng.pick(paletteObj.flowers);
    const bloomStartW = stemEndW - stemSpan * 0.06;
    const bloomEndW = plantWindowEnd;

    if (flowerType === 'wildflower') {
      this._assembleWildflowerHead({
        origin: apexPos,
        axis: apexTangent,
        scale: 0.21 * flowerSize,
        startW: bloomStartW,
        endW: bloomEndW,
        stemAnchor: stemEndPoint,
        swayFactor: stemSwayWeight,
        phaseSeed: stemPhaseSeed,
        flowerColorSpec,
        paletteObj,
        petalBucket: instanceBuckets.wildflowerPetal,
        centerBucket: instanceBuckets.flowerCenter,
        calyxBucket: instanceBuckets.calyxCup,
        rng
      });
    } else if (flowerType === 'daisy') {
      this._assembleDaisyHead({
        origin: apexPos,
        axis: apexTangent,
        scale: 0.24 * flowerSize,
        startW: bloomStartW,
        endW: bloomEndW,
        stemAnchor: stemEndPoint,
        swayFactor: stemSwayWeight,
        phaseSeed: stemPhaseSeed,
        flowerColorSpec,
        paletteObj,
        petalBucket: instanceBuckets.daisyPetal,
        centerBucket: instanceBuckets.flowerCenter,
        calyxBucket: instanceBuckets.calyxCup,
        rng
      });
    } else if (flowerType === 'bellflower') {
      // Companion bud along the arch at s = 0.72
      const budS = 0.72;
      const budFrame = this._interpolateFrameAt(stemFrames, budS);
      const budPedicelEnd = budFrame.point
        .clone()
        .addScaledVector(ortho1, 0.075 * flowerSize)
        .addScaledVector(growDir, 0.02 * flowerSize);
      const budSway = (budS * budS) * stemSwayWeight;

      tubeDataList.push(
        buildTaperedTubeBufferData(new THREE.CatmullRomCurve3([budFrame.point, budPedicelEnd]), {
          tubularSegments: lightFlowers.on ? 2 : 4,
          radialSegments: lightFlowers.on ? 3 : 4,
          radiusStart: stemTipRadius,
          radiusEnd: stemTipRadius * 0.65,
          taperToPoint: false,
          startWindow: THREE.MathUtils.lerp(plantWindowStart, stemEndW, budS),
          endWindow: stemEndW,
          swayWeight: 0,
          baseFlex: budSway,
          phaseSeed: stemPhaseSeed,
          colorStart: stemColorStart,
          colorEnd: stemColorEnd
        })
      );
      this._addBudInstance({
        bucket: instanceBuckets.calyxBud,
        origin: budPedicelEnd,
        axis: budPedicelEnd.clone().sub(budFrame.point).normalize(),
        scale: 0.075 * flowerSize,
        startW: bloomStartW,
        endW: bloomEndW,
        anchorPos: budPedicelEnd,
        swayFactor: budSway,
        phaseSeed: stemPhaseSeed,
        paletteObj,
        rng
      });

      this._assembleBellflowerHead({
        origin: apexPos,
        axis: apexTangent,
        outwardDir: ortho1,
        scale: 0.22 * flowerSize,
        startW: bloomStartW,
        endW: bloomEndW,
        stemAnchor: stemEndPoint,
        swayFactor: stemSwayWeight,
        phaseSeed: stemPhaseSeed,
        flowerColorSpec,
        paletteObj,
        bellBucket: instanceBuckets.bellCorolla,
        calyxBucket: instanceBuckets.calyxCup,
        centerBucket: instanceBuckets.flowerCenter,
        rng
      });
    } else if (flowerType === 'cluster') {
      this._assembleClusteredBlossoms({
        origin: apexPos,
        axis: apexTangent,
        normal: stemFrames.normals[stemFrames.normals.length - 1],
        binormal: stemFrames.binormals[stemFrames.binormals.length - 1],
        scale: flowerSize,
        stemTipRadius,
        startW: bloomStartW,
        endW: bloomEndW,
        swayFactor: stemSwayWeight,
        phaseSeed: stemPhaseSeed,
        stemColorStart,
        stemColorEnd,
        flowerColorSpec,
        paletteObj,
        tubeDataList,
        petalBucket: instanceBuckets.clusterPetal,
        centerBucket: instanceBuckets.flowerCenter,
        budBucket: instanceBuckets.calyxBud,
        calyxBucket: instanceBuckets.calyxCup,
        rng
      });
    } else if (flowerType === 'tulip') {
      this._assembleTulipHead({
        origin: apexPos,
        axis: apexTangent,
        scale: 0.24 * flowerSize,
        startW: bloomStartW,
        endW: bloomEndW,
        stemAnchor: stemEndPoint,
        swayFactor: stemSwayWeight,
        phaseSeed: stemPhaseSeed,
        flowerColorSpec,
        paletteObj,
        tepalBucket: instanceBuckets.tulipTepal,
        centerBucket: instanceBuckets.flowerCenter,
        calyxBucket: instanceBuckets.calyxCup,
        rng
      });
    } else if (flowerType === 'poppy') {
      this._assemblePoppyHead({
        origin: apexPos,
        axis: apexTangent,
        scale: 0.21 * flowerSize,
        startW: bloomStartW,
        endW: bloomEndW,
        stemAnchor: stemEndPoint,
        swayFactor: stemSwayWeight,
        phaseSeed: stemPhaseSeed,
        flowerColorSpec,
        paletteObj,
        petalBucket: instanceBuckets.poppyPetal,
        centerBucket: instanceBuckets.flowerCenter,
        calyxBucket: instanceBuckets.calyxCup,
        rng
      });
    } else if (flowerType === 'orchid') {
      this._assembleOrchidRaceme({
        stemFrames,
        outwardDir: ortho1,
        scale: flowerSize,
        stemTipRadius,
        plantWindowStart,
        stemEndW,
        bloomStartW,
        bloomEndW,
        stemSwayWeight,
        stemPhaseSeed,
        stemColorStart,
        stemColorEnd,
        flowerColorSpec,
        paletteObj,
        tubeDataList,
        orchidPetalBucket: instanceBuckets.orchidPetal,
        orchidLipBucket: instanceBuckets.orchidLip,
        centerBucket: instanceBuckets.flowerCenter,
        budBucket: instanceBuckets.calyxBud,
        calyxBucket: instanceBuckets.calyxCup,
        rng
      });
    }
  }

  /**
   * Adds a green Calyx Receptacle Cup that connects the stem tip into the underside of the flower head.
   */
  _addCalyxReceptacle({ calyxBucket, origin, headQuat, scale, startW, endW, stemAnchor, swayFactor, phaseSeed, paletteObj, rng }) {
    if (!calyxBucket) return;
    const leafSpec = rng.pick(paletteObj.leaves);
    calyxBucket.push({
      matrix: new THREE.Matrix4().compose(
        origin,
        headQuat,
        new THREE.Vector3(scale, scale, scale)
      ),
      colorBase: jitterColor(leafSpec.base, rng, 0.02, 0.04, -0.02),
      colorTip: jitterColor(leafSpec.tip, rng, 0.02, 0.04, 0.04),
      growthWindow: [startW, THREE.MathUtils.lerp(startW, endW, 0.5), 0.25, phaseSeed],
      stemAnchor: [stemAnchor.x, stemAnchor.y, stemAnchor.z, swayFactor]
    });
  }

  /**
   * Variety 1: Five-Petal Wildflower
   */
  _assembleWildflowerHead({
    origin,
    axis,
    scale,
    startW,
    endW,
    stemAnchor,
    swayFactor,
    phaseSeed,
    flowerColorSpec,
    paletteObj,
    petalBucket,
    centerBucket,
    calyxBucket,
    rng
  }) {
    const petalCount = 5;
    const baseColor = jitterColor(flowerColorSpec.base, rng, 0.03, 0.05, 0.04);
    const centerColor = jitterColor(flowerColorSpec.center, rng, 0.02, 0.05, 0.06);
    const headQuat = new THREE.Quaternion().setFromUnitVectors(UP_VECTOR, axis);

    this._addCalyxReceptacle({
      calyxBucket,
      origin,
      headQuat,
      scale: scale * 0.42,
      startW,
      endW,
      stemAnchor,
      swayFactor,
      phaseSeed,
      paletteObj,
      rng
    });

    centerBucket.push({
      matrix: new THREE.Matrix4().compose(
        origin,
        headQuat,
        new THREE.Vector3(scale * 0.46, scale * 0.46, scale * 0.46)
      ),
      colorBase: centerColor.clone().multiplyScalar(0.82),
      colorTip: centerColor,
      growthWindow: [startW, THREE.MathUtils.lerp(startW, endW, 0.55), 0.15, phaseSeed],
      stemAnchor: [stemAnchor.x, stemAnchor.y, stemAnchor.z, swayFactor]
    });

    for (let i = 0; i < petalCount; i++) {
      const yaw = (i / petalCount) * Math.PI * 2 + rng.range(-0.06, 0.06);
      const cupPitch = -0.14 - (i % 2) * 0.07;
      const localQuat = new THREE.Quaternion().setFromEuler(new THREE.Euler(cupPitch, yaw, 0, 'YXZ'));
      const worldQuat = headQuat.clone().multiply(localQuat);

      const radialOffset = new THREE.Vector3(Math.sin(yaw), 0.01, Math.cos(yaw))
        .applyQuaternion(headQuat)
        .multiplyScalar(scale * 0.12);
      const attachPos = origin.clone().add(radialOffset);

      const pScale = scale * rng.range(0.94, 1.06);
      const pStart = startW + (i / petalCount) * (endW - startW) * 0.16;

      petalBucket.push({
        matrix: new THREE.Matrix4().compose(attachPos, worldQuat, new THREE.Vector3(pScale, pScale, pScale)),
        colorBase: baseColor,
        colorTip: jitterColor(flowerColorSpec.tip, rng, 0.02, 0.04, 0.04),
        growthWindow: [pStart, endW, 1.15, phaseSeed],
        stemAnchor: [stemAnchor.x, stemAnchor.y, stemAnchor.z, swayFactor]
      });
    }
  }

  /**
   * Variety 2: Meadow Daisy
   */
  _assembleDaisyHead({
    origin,
    axis,
    scale,
    startW,
    endW,
    stemAnchor,
    swayFactor,
    phaseSeed,
    flowerColorSpec,
    paletteObj,
    petalBucket,
    centerBucket,
    calyxBucket,
    rng
  }) {
    const headQuat = new THREE.Quaternion().setFromUnitVectors(UP_VECTOR, axis);
    const discRadius = scale * 0.64;

    this._addCalyxReceptacle({
      calyxBucket,
      origin,
      headQuat,
      scale: discRadius * 0.85,
      startW,
      endW,
      stemAnchor,
      swayFactor,
      phaseSeed,
      paletteObj,
      rng
    });

    const centerColorTip = jitterColor(flowerColorSpec.center, rng, 0.02, 0.06, 0.06);
    const centerColorBase = centerColorTip.clone().multiplyScalar(0.75);

    centerBucket.push({
      matrix: new THREE.Matrix4().compose(
        origin,
        headQuat,
        new THREE.Vector3(discRadius, discRadius * 0.88, discRadius)
      ),
      colorBase: centerColorBase,
      colorTip: centerColorTip,
      growthWindow: [startW, THREE.MathUtils.lerp(startW, endW, 0.5), 0.15, phaseSeed],
      stemAnchor: [stemAnchor.x, stemAnchor.y, stemAnchor.z, swayFactor]
    });

    const rayCount = 16;
    const baseColor = jitterColor(flowerColorSpec.base, rng, 0.02, 0.05, 0.06);
    const tipColor = jitterColor(flowerColorSpec.tip, rng, 0.02, 0.05, 0.08);

    for (let i = 0; i < rayCount; i++) {
      const ringIndex = i % 2;
      const yaw = (i / rayCount) * Math.PI * 2 + rng.range(-0.04, 0.04);
      const pitch = ringIndex === 0 ? -0.06 : 0.04;

      const localQuat = new THREE.Quaternion().setFromEuler(new THREE.Euler(pitch, yaw, 0, 'YXZ'));
      const worldQuat = headQuat.clone().multiply(localQuat);

      const radialOffset = new THREE.Vector3(Math.sin(yaw), ringIndex * 0.02, Math.cos(yaw))
        .applyQuaternion(headQuat)
        .multiplyScalar(discRadius * 0.34);
      const attachPos = origin.clone().add(radialOffset);

      const pLen = scale * rng.range(0.94, 1.08) * (ringIndex === 0 ? 1.0 : 0.93);
      const pStart = startW + ((i % 6) / 6) * (endW - startW) * 0.2;

      petalBucket.push({
        matrix: new THREE.Matrix4().compose(attachPos, worldQuat, new THREE.Vector3(pLen, pLen, pLen)),
        colorBase: baseColor,
        colorTip: tipColor,
        growthWindow: [pStart, endW, 1.15, phaseSeed],
        stemAnchor: [stemAnchor.x, stemAnchor.y, stemAnchor.z, swayFactor]
      });
    }
  }

  /**
   * Variety 3: Graceful Nodding Bellflower
   */
  _assembleBellflowerHead({
    origin,
    axis,
    outwardDir,
    scale,
    startW,
    endW,
    stemAnchor,
    swayFactor,
    phaseSeed,
    flowerColorSpec,
    paletteObj,
    bellBucket,
    calyxBucket,
    centerBucket,
    rng
  }) {
    const bellDir = outwardDir
      .clone()
      .multiplyScalar(0.75)
      .addScaledVector(UP_VECTOR, -0.62)
      .addScaledVector(axis, 0.25)
      .normalize();

    const headQuat = new THREE.Quaternion().setFromUnitVectors(UP_VECTOR, bellDir);
    const baseColor = jitterColor(flowerColorSpec.base, rng, 0.03, 0.06, 0.02);
    const tipColor = jitterColor(flowerColorSpec.tip, rng, 0.03, 0.06, 0.08);

    this._addCalyxReceptacle({
      calyxBucket,
      origin,
      headQuat,
      scale: scale * 0.55,
      startW,
      endW,
      stemAnchor,
      swayFactor,
      phaseSeed,
      paletteObj,
      rng
    });

    bellBucket.push({
      matrix: new THREE.Matrix4().compose(
        origin,
        headQuat,
        new THREE.Vector3(scale * 0.88, scale * 0.96, scale * 0.88)
      ),
      colorBase: baseColor,
      colorTip: tipColor,
      growthWindow: [startW, endW, 0.45, phaseSeed],
      stemAnchor: [stemAnchor.x, stemAnchor.y, stemAnchor.z, swayFactor]
    });

    const stigmaPos = origin.clone().addScaledVector(bellDir, scale * 0.42);
    const centerColor = jitterColor(flowerColorSpec.center, rng);
    centerBucket.push({
      matrix: new THREE.Matrix4().compose(
        stigmaPos,
        headQuat,
        new THREE.Vector3(scale * 0.28, scale * 0.55, scale * 0.28)
      ),
      colorBase: centerColor,
      colorTip: centerColor.clone().multiplyScalar(1.15),
      growthWindow: [startW + (endW - startW) * 0.25, endW, 0.1, phaseSeed],
      stemAnchor: [stemAnchor.x, stemAnchor.y, stemAnchor.z, swayFactor]
    });
  }

  /**
   * Variety 4: Delicate Clustered Blossoms (Locked per-pedicel anchors so florets never detach!)
   */
  _assembleClusteredBlossoms({
    origin,
    axis,
    normal,
    binormal,
    scale,
    stemTipRadius,
    startW,
    endW,
    swayFactor,
    phaseSeed,
    stemColorStart,
    stemColorEnd,
    flowerColorSpec,
    paletteObj,
    tubeDataList,
    petalBucket,
    centerBucket,
    budBucket,
    calyxBucket,
    rng
  }) {
    const branchCount = 6;
    const span = endW - startW;
    const pedicelEndW = startW + span * 0.42;
    const floretEndW = endW;

    for (let b = 0; b < branchCount; b++) {
      const isCenterFloret = b === 0;
      const angle = ((b - 1) / (branchCount - 1)) * Math.PI * 2 + rng.range(-0.08, 0.08);
      const spreadRadius = isCenterFloret ? 0.0 : rng.range(0.15, 0.19) * scale;
      const pedicelHeight = (isCenterFloret ? 0.16 : rng.range(0.11, 0.14)) * scale;

      const radialDir = isCenterFloret
        ? normal.clone()
        : normal
            .clone()
            .multiplyScalar(Math.cos(angle))
            .addScaledVector(binormal, Math.sin(angle))
            .normalize();

      const p0 = origin.clone();
      const p1 = p0
        .clone()
        .addScaledVector(axis, pedicelHeight * 0.55)
        .addScaledVector(radialDir, spreadRadius * 0.55);
      const p2 = p0
        .clone()
        .addScaledVector(axis, pedicelHeight)
        .addScaledVector(radialDir, spreadRadius);

      const floretAxis = p2.clone().sub(p1).normalize();
      const p2Extended = p2.clone().addScaledVector(floretAxis, 0.008 * scale);

      const pedicelCurve = new THREE.CatmullRomCurve3([p0, p1, p2Extended]);
      tubeDataList.push(
        buildTaperedTubeBufferData(pedicelCurve, {
          tubularSegments: lightFlowers.on ? 2 : 6,
          radialSegments: lightFlowers.on ? 3 : 4,
          radiusStart: stemTipRadius * 0.85,
          radiusEnd: stemTipRadius * 0.55,
          taperToPoint: false,
          startWindow: startW,
          endWindow: pedicelEndW,
          // move with the stem top (owner 2026-11-27: branches came apart from the stem while swaying)
          swayWeight: 0,
          baseFlex: swayFactor,
          phaseSeed,
          colorStart: stemColorStart,
          colorEnd: stemColorEnd
        })
      );

      if (b === branchCount - 1 && rng.next() < 0.35) {
        this._addBudInstance({
          bucket: budBucket,
          origin: p2,
          axis: floretAxis,
          scale: 0.07 * scale,
          startW: pedicelEndW,
          endW: floretEndW,
          anchorPos: p2Extended,
          swayFactor,
          phaseSeed,
          paletteObj,
          rng
        });
        continue;
      }

      const headQuat = new THREE.Quaternion().setFromUnitVectors(UP_VECTOR, floretAxis);
      const floretScale = rng.range(0.088, 0.105) * scale;
      const baseColor = jitterColor(flowerColorSpec.base, rng, 0.03, 0.05, 0.04);
      const tipColor = jitterColor(flowerColorSpec.tip, rng, 0.03, 0.05, 0.06);
      const centerColor = jitterColor(flowerColorSpec.center, rng);

      this._addCalyxReceptacle({
        calyxBucket,
        origin: p2,
        headQuat,
        scale: floretScale * 0.45,
        startW: pedicelEndW,
        endW: floretEndW,
        stemAnchor: p2Extended,
        swayFactor,
        phaseSeed,
        paletteObj,
        rng
      });

      centerBucket.push({
        matrix: new THREE.Matrix4().compose(
          p2,
          headQuat,
          new THREE.Vector3(floretScale * 0.42, floretScale * 0.42, floretScale * 0.42)
        ),
        colorBase: centerColor.clone().multiplyScalar(0.82),
        colorTip: centerColor,
        growthWindow: [pedicelEndW, THREE.MathUtils.lerp(pedicelEndW, floretEndW, 0.6), 0.15, phaseSeed],
        stemAnchor: [p2Extended.x, p2Extended.y, p2Extended.z, swayFactor]
      });

      const numPetals = 5;
      for (let ip = 0; ip < numPetals; ip++) {
        const yaw = (ip / numPetals) * Math.PI * 2;
        const pitch = -0.10 - (ip % 2) * 0.06;
        const localQuat = new THREE.Quaternion().setFromEuler(new THREE.Euler(pitch, yaw, 0, 'YXZ'));
        const worldQuat = headQuat.clone().multiply(localQuat);

        const radialOffset = new THREE.Vector3(Math.sin(yaw), 0.01, Math.cos(yaw))
          .applyQuaternion(headQuat)
          .multiplyScalar(floretScale * 0.12);

        petalBucket.push({
          matrix: new THREE.Matrix4().compose(
            p2.clone().add(radialOffset),
            worldQuat,
            new THREE.Vector3(floretScale, floretScale, floretScale)
          ),
          colorBase: baseColor,
          colorTip: tipColor,
          growthWindow: [
            pedicelEndW + (b / branchCount) * (floretEndW - pedicelEndW) * 0.22,
            floretEndW,
            1.1,
            phaseSeed
          ],
          stemAnchor: [p2Extended.x, p2Extended.y, p2Extended.z, swayFactor]
        });
      }
    }
  }

  /**
   * Variety 5: Cupped Tulip (Concentric Inner & Outer Cylindrical-Shell Whorls — Zero Clipping!)
   */
  _assembleTulipHead({
    origin,
    axis,
    scale,
    startW,
    endW,
    stemAnchor,
    swayFactor,
    phaseSeed,
    flowerColorSpec,
    paletteObj,
    tepalBucket,
    centerBucket,
    calyxBucket,
    rng
  }) {
    const headQuat = new THREE.Quaternion().setFromUnitVectors(UP_VECTOR, axis);
    const baseColor = jitterColor(flowerColorSpec.base, rng, 0.025, 0.06, 0.04);
    const tipColor = jitterColor(flowerColorSpec.tip, rng, 0.025, 0.06, 0.08);
    const centerColor = jitterColor(flowerColorSpec.center, rng);

    this._addCalyxReceptacle({
      calyxBucket,
      origin,
      headQuat,
      scale: scale * 0.36,
      startW,
      endW,
      stemAnchor,
      swayFactor,
      phaseSeed,
      paletteObj,
      rng
    });

    centerBucket.push({
      matrix: new THREE.Matrix4().compose(
        origin.clone().addScaledVector(axis, scale * 0.08),
        headQuat,
        new THREE.Vector3(scale * 0.34, scale * 0.62, scale * 0.34)
      ),
      colorBase: centerColor.clone().multiplyScalar(0.82),
      colorTip: centerColor,
      growthWindow: [startW, THREE.MathUtils.lerp(startW, endW, 0.55), 0.15, phaseSeed],
      stemAnchor: [stemAnchor.x, stemAnchor.y, stemAnchor.z, swayFactor]
    });

    // 3 inner tepals (radius 0.94) + 3 outer tepals at 60° offset (radius 1.09) wrapping concentrically outside!
    for (let i = 0; i < 6; i++) {
      const isOuter = i >= 3;
      const whorlIdx = i % 3;
      const yaw = (whorlIdx / 3) * Math.PI * 2 + (isOuter ? Math.PI / 3 : 0);

      const localQuat = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, yaw, 0, 'YXZ'));
      const worldQuat = headQuat.clone().multiply(localQuat);

      const radialScale = scale * (isOuter ? 1.09 : 0.94);
      const heightScale = scale * (isOuter ? 1.06 : 1.10);
      const tStart = startW + (i / 6) * (endW - startW) * 0.18;

      tepalBucket.push({
        matrix: new THREE.Matrix4().compose(
          origin,
          worldQuat,
          new THREE.Vector3(radialScale, heightScale, radialScale)
        ),
        colorBase: baseColor,
        colorTip: tipColor,
        growthWindow: [tStart, endW, 0.45, phaseSeed],
        stemAnchor: [stemAnchor.x, stemAnchor.y, stemAnchor.z, swayFactor]
      });
    }
  }

  /**
   * Variety 6: Crinkled Poppy (Concentric Inner & Outer Saucer Shells + Golden-Pollen Capsule)
   */
  _assemblePoppyHead({
    origin,
    axis,
    scale,
    startW,
    endW,
    stemAnchor,
    swayFactor,
    phaseSeed,
    flowerColorSpec,
    paletteObj,
    petalBucket,
    centerBucket,
    calyxBucket,
    rng
  }) {
    const headQuat = new THREE.Quaternion().setFromUnitVectors(UP_VECTOR, axis);
    const baseColor = jitterColor(flowerColorSpec.base, rng, 0.02, 0.06, 0.03);
    const tipColor = jitterColor(flowerColorSpec.tip, rng, 0.02, 0.06, 0.06);
    const podColor = new THREE.Color('#6a995e');

    this._addCalyxReceptacle({
      calyxBucket,
      origin,
      headQuat,
      scale: scale * 0.42,
      startW,
      endW,
      stemAnchor,
      swayFactor,
      phaseSeed,
      paletteObj,
      rng
    });

    // Golden-rimmed stamen cushion + light sage seed pod crown
    centerBucket.push({
      matrix: new THREE.Matrix4().compose(
        origin.clone().addScaledVector(axis, scale * 0.04),
        headQuat,
        new THREE.Vector3(scale * 0.42, scale * 0.44, scale * 0.42)
      ),
      colorBase: podColor.clone().multiplyScalar(0.8),
      colorTip: new THREE.Color('#f2c94c'),
      growthWindow: [startW, THREE.MathUtils.lerp(startW, endW, 0.55), 0.15, phaseSeed],
      stemAnchor: [stemAnchor.x, stemAnchor.y, stemAnchor.z, swayFactor]
    });

    // 4 concentric saucer petals: 2 inner (i=1,3) nestled cleanly inside 2 outer (i=0,2)
    for (let i = 0; i < 4; i++) {
      const isInner = i % 2 === 1;
      const yaw = (i / 4) * Math.PI * 2;
      const localQuat = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, yaw, 0, 'YXZ'));
      const worldQuat = headQuat.clone().multiply(localQuat);

      const radialScale = scale * (isInner ? 0.92 : 1.04);
      const heightScale = scale * (isInner ? 1.06 : 0.94);
      const pStart = startW + (i / 4) * (endW - startW) * 0.16;

      // Negative code (-0.85) activates the Poppy eye blotch + halo in the shader
      petalBucket.push({
        matrix: new THREE.Matrix4().compose(
          origin,
          worldQuat,
          new THREE.Vector3(radialScale, heightScale, radialScale)
        ),
        colorBase: baseColor,
        colorTip: tipColor,
        growthWindow: [pStart, endW, -0.85, phaseSeed],
        stemAnchor: [stemAnchor.x, stemAnchor.y, stemAnchor.z, swayFactor]
      });
    }
  }

  /**
   * Variety 7: Arching Orchid Raceme (NEW — 2 Bilateral Phalaenopsis Blossoms + Terminal Bud)
   */
  _assembleOrchidRaceme({
    stemFrames,
    outwardDir,
    scale,
    stemTipRadius,
    plantWindowStart,
    stemEndW,
    bloomStartW,
    bloomEndW,
    stemSwayWeight,
    stemPhaseSeed,
    stemColorStart,
    stemColorEnd,
    flowerColorSpec,
    paletteObj,
    tubeDataList,
    orchidPetalBucket,
    orchidLipBucket,
    centerBucket,
    budBucket,
    calyxBucket,
    rng
  }) {
    // Place 2 bilateral orchid blooms along the upper arch (s = 0.68 and s = 0.94) + terminal bud at s = 1.0
    const nodePositions = [0.68, 0.94];

    nodePositions.forEach((nodeS, idx) => {
      const nf = this._interpolateFrameAt(stemFrames, nodeS);
      const sideSign = idx % 2 === 0 ? 1 : -1;
      const pedicelDir = outwardDir
        .clone()
        .multiplyScalar(0.75)
        .addScaledVector(nf.binormal, sideSign * 0.38)
        .addScaledVector(UP_VECTOR, 0.25)
        .normalize();

      const pedicelLen = (idx === 0 ? 0.11 : 0.09) * scale;
      const p0 = nf.point.clone();
      const p1 = p0.clone().addScaledVector(pedicelDir, pedicelLen * 0.55);
      const p2 = p0.clone().addScaledVector(pedicelDir, pedicelLen);
      const p2Extended = p2.clone().addScaledVector(pedicelDir, 0.01 * scale);

      const nodeSway = (nodeS * nodeS) * stemSwayWeight;
      const pedicelStart = THREE.MathUtils.lerp(plantWindowStart, stemEndW, nodeS);

      tubeDataList.push(
        buildTaperedTubeBufferData(new THREE.CatmullRomCurve3([p0, p1, p2Extended]), {
          tubularSegments: 5,
          radialSegments: 4,
          radiusStart: stemTipRadius * 0.85,
          radiusEnd: stemTipRadius * 0.55,
          taperToPoint: false,
          startWindow: pedicelStart,
          endWindow: stemEndW,
          swayWeight: 0,
          baseFlex: nodeSway,
          phaseSeed: stemPhaseSeed,
          colorStart: stemColorStart,
          colorEnd: stemColorEnd
        })
      );

      const bloomScale = (idx === 0 ? 0.19 : 0.165) * scale;
      this._assembleSingleOrchidBlossom({
        origin: p2,
        faceDir: pedicelDir,
        scale: bloomScale,
        startW: bloomStartW + idx * 0.06,
        endW: bloomEndW,
        stemAnchor: p2Extended,
        swayFactor: nodeSway,
        phaseSeed: stemPhaseSeed,
        flowerColorSpec,
        paletteObj,
        orchidPetalBucket,
        orchidLipBucket,
        centerBucket,
        calyxBucket,
        rng
      });
    });

    // Terminal unopened orchid bud at the tip of the arching raceme (s = 1.0)
    const apexPt = stemFrames.points[stemFrames.points.length - 1];
    const apexTan = stemFrames.tangents[stemFrames.tangents.length - 1];
    this._addBudInstance({
      bucket: budBucket,
      origin: apexPt,
      axis: apexTan,
      scale: 0.08 * scale,
      startW: bloomStartW + 0.08,
      endW: bloomEndW,
      anchorPos: apexPt,
      swayFactor: stemSwayWeight,
      phaseSeed: stemPhaseSeed,
      paletteObj,
      rng
    });
  }

  _assembleSingleOrchidBlossom({
    origin,
    faceDir,
    scale,
    startW,
    endW,
    stemAnchor,
    swayFactor,
    phaseSeed,
    flowerColorSpec,
    paletteObj,
    orchidPetalBucket,
    orchidLipBucket,
    centerBucket,
    calyxBucket,
    rng
  }) {
    // Build orthonormal basis where +Y is faceDir (outward from flower throat),
    // -Z is dorsal (top of orchid), +Z is ventral (bottom labellum lip), and X is left/right wings
    const forwardY = faceDir.clone().normalize();
    const rightX = new THREE.Vector3().crossVectors(UP_VECTOR, forwardY);
    if (rightX.lengthSq() < 0.001) rightX.set(1, 0, 0);
    rightX.normalize();
    const dorsalUp = new THREE.Vector3().crossVectors(forwardY, rightX).normalize();
    const ventralDown = dorsalUp.clone().negate();

    // Basis matrix where local +Y = forwardY (throat axis), local +Z = ventralDown (180° lip), local -Z = dorsalUp (0° dorsal sepal)
    const headBasis = new THREE.Matrix4().makeBasis(rightX, forwardY, ventralDown);
    const headQuat = new THREE.Quaternion().setFromRotationMatrix(headBasis);

    this._addCalyxReceptacle({
      calyxBucket,
      origin,
      headQuat,
      scale: scale * 0.35,
      startW,
      endW,
      stemAnchor,
      swayFactor,
      phaseSeed,
      paletteObj,
      rng
    });

    const sepalBase = jitterColor(flowerColorSpec.base, rng, 0.02, 0.04, 0.06);
    const sepalTip = jitterColor(flowerColorSpec.tip, rng, 0.02, 0.04, 0.08);
    const wingBase = jitterColor(flowerColorSpec.base, rng, 0.02, 0.05, 0.03);
    const wingTip = jitterColor(flowerColorSpec.tip, rng, 0.02, 0.05, 0.09);
    const lipColor = jitterColor(flowerColorSpec.lip || flowerColorSpec.base, rng, 0.02, 0.08, -0.04);

    // 1. Three Outer Sepals (Dorsal at yaw = PI, two Lateral Sepals at yaw = +/- 0.72 rad from ventral)
    const sepalAngles = [Math.PI, 0.72, -0.72];
    sepalAngles.forEach((yaw, idx) => {
      const localQuat = new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.18, yaw, 0, 'YXZ'));
      const worldQuat = headQuat.clone().multiply(localQuat);
      orchidPetalBucket.push({
        matrix: new THREE.Matrix4().compose(
          origin,
          worldQuat,
          new THREE.Vector3(scale * 0.65, scale * 0.85, scale * 0.92)
        ),
        colorBase: sepalBase,
        colorTip: sepalTip,
        growthWindow: [startW + idx * 0.02, endW, 1.05, phaseSeed],
        stemAnchor: [stemAnchor.x, stemAnchor.y, stemAnchor.z, swayFactor]
      });
    });

    // 2. Two Broad Butterfly-Wing Lateral Petals (yaw = +/- 1.72 rad, positioned slightly forward of sepals)
    const wingAngles = [1.72, -1.72];
    const wingOrigin = origin.clone().addScaledVector(forwardY, scale * 0.03);
    wingAngles.forEach((yaw, idx) => {
      const localQuat = new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.04, yaw, 0, 'YXZ'));
      const worldQuat = headQuat.clone().multiply(localQuat);
      orchidPetalBucket.push({
        matrix: new THREE.Matrix4().compose(
          wingOrigin,
          worldQuat,
          new THREE.Vector3(scale * 1.08, scale * 1.0, scale * 1.02)
        ),
        colorBase: wingBase,
        colorTip: wingTip,
        growthWindow: [startW + 0.04 + idx * 0.02, endW, 1.15, phaseSeed],
        stemAnchor: [stemAnchor.x, stemAnchor.y, stemAnchor.z, swayFactor]
      });
    });

    // 3. Sculpted 3-Lobed Orchid Labellum / Lip at bottom (yaw = 0, code = -3.1 activates Orchid spotted throat in shader!)
    const lipOrigin = origin.clone().addScaledVector(forwardY, scale * 0.05);
    const lipLocalQuat = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.22, 0, 0, 'YXZ'));
    const lipWorldQuat = headQuat.clone().multiply(lipLocalQuat);

    orchidLipBucket.push({
      matrix: new THREE.Matrix4().compose(
        lipOrigin,
        lipWorldQuat,
        new THREE.Vector3(scale * 0.88, scale * 0.88, scale * 0.85)
      ),
      colorBase: lipColor,
      colorTip: wingTip,
      growthWindow: [startW + 0.06, endW, -3.1, phaseSeed],
      stemAnchor: [stemAnchor.x, stemAnchor.y, stemAnchor.z, swayFactor]
    });

    // 4. Central Orchid Column (Gynostemium) tucked above the lip throat
    const colColor = new THREE.Color('#fff9e6');
    centerBucket.push({
      matrix: new THREE.Matrix4().compose(
        lipOrigin,
        headQuat,
        new THREE.Vector3(scale * 0.24, scale * 0.52, scale * 0.24)
      ),
      colorBase: lipColor,
      colorTip: colColor,
      growthWindow: [startW + 0.05, endW, 0.15, phaseSeed],
      stemAnchor: [stemAnchor.x, stemAnchor.y, stemAnchor.z, swayFactor]
    });
  }

  _addLeafInstance({
    bucket,
    origin,
    stemTangent,
    outDir,
    upNormal = UP_VECTOR,
    scale,
    startW,
    endW,
    anchorPos,
    swayFactor,
    phaseSeed,
    paletteObj,
    rng
  }) {
    const leafForward = outDir
      .clone()
      .multiplyScalar(0.75)
      .addScaledVector(stemTangent, 0.30)
      .addScaledVector(upNormal, 0.25)
      .normalize();

    const leafRight = new THREE.Vector3().crossVectors(upNormal, leafForward);
    if (leafRight.lengthSq() < 0.001) {
      leafRight.crossVectors(stemTangent, leafForward);
    }
    leafRight.normalize();
    const leafUp = new THREE.Vector3().crossVectors(leafForward, leafRight).normalize();

    const rotMat = new THREE.Matrix4().makeBasis(leafRight, leafUp, leafForward);
    const rollQuat = new THREE.Quaternion().setFromAxisAngle(leafForward, rng.range(-0.2, 0.2));
    const finalQuat = new THREE.Quaternion().setFromRotationMatrix(rotMat).premultiply(rollQuat);

    const leafSpec = rng.pick(paletteObj.leaves);
    const anc = anchorPos || origin;
    bucket.push({
      matrix: new THREE.Matrix4().compose(origin, finalQuat, new THREE.Vector3(scale, scale, scale)),
      colorBase: jitterColor(leafSpec.base, rng, 0.02, 0.05, 0.04),
      colorTip: jitterColor(leafSpec.tip, rng, 0.02, 0.05, 0.06),
      growthWindow: [startW, endW, 1.15, phaseSeed],
      stemAnchor: [anc.x, anc.y, anc.z, swayFactor]
    });
  }

  _addTulipLeafInstance({
    bucket,
    origin,
    stemTangent,
    outDir,
    scale,
    startW,
    endW,
    anchorPos,
    swayFactor,
    phaseSeed,
    paletteObj,
    rng
  }) {
    const leafRight = new THREE.Vector3().crossVectors(stemTangent, outDir).normalize();
    const leafForward = new THREE.Vector3().crossVectors(leafRight, stemTangent).normalize();
    const rotMat = new THREE.Matrix4().makeBasis(leafRight, stemTangent, leafForward);
    const finalQuat = new THREE.Quaternion().setFromRotationMatrix(rotMat);

    const leafSpec = rng.pick(paletteObj.leaves);
    const anc = anchorPos || origin;
    bucket.push({
      matrix: new THREE.Matrix4().compose(origin, finalQuat, new THREE.Vector3(scale, scale * 1.12, scale)),
      colorBase: jitterColor(leafSpec.base, rng, 0.02, 0.05, 0.02),
      colorTip: jitterColor(leafSpec.tip, rng, 0.02, 0.05, 0.06),
      growthWindow: [startW, endW, 0.55, phaseSeed],
      stemAnchor: [anc.x, anc.y, anc.z, swayFactor]
    });
  }

  _addBudInstance({
    bucket,
    origin,
    axis,
    scale,
    startW,
    endW,
    anchorPos,
    swayFactor,
    phaseSeed,
    paletteObj,
    rng
  }) {
    const headQuat = new THREE.Quaternion().setFromUnitVectors(UP_VECTOR, axis);
    const leafSpec = rng.pick(paletteObj.leaves);
    const flowerSpec = rng.pick(paletteObj.flowers);
    const anc = anchorPos || origin;

    bucket.push({
      matrix: new THREE.Matrix4().compose(origin, headQuat, new THREE.Vector3(scale, scale * 1.35, scale)),
      colorBase: jitterColor(leafSpec.base, rng, 0.02, 0.05, 0.02),
      colorTip: jitterColor(flowerSpec.base, rng, 0.03, 0.05, 0.08),
      growthWindow: [startW, endW, 0.3, phaseSeed],
      stemAnchor: [anc.x, anc.y, anc.z, swayFactor]
    });
  }

  _buildHelicalTendrilCurve(origin, tangent, sideDir, surfNormal, length, rng) {
    const axisDir = sideDir
      .clone()
      .multiplyScalar(0.72)
      .addScaledVector(tangent, 0.35)
      .addScaledVector(surfNormal, 0.35)
      .normalize();
    const binormal = new THREE.Vector3().crossVectors(tangent, axisDir).normalize();

    const coilTurns = rng.range(2.0, 3.2);
    const numPts = 14;
    const pts = [];

    for (let i = 0; i <= numPts; i++) {
      const t = i / numPts;
      const angle = t * Math.PI * 2.0 * coilTurns;
      const coilRadius = Math.sin(t * Math.PI) * length * 0.2 * Math.sqrt(t);

      const p = origin
        .clone()
        .addScaledVector(axisDir, t * length)
        .addScaledVector(tangent, Math.cos(angle) * coilRadius)
        .addScaledVector(binormal, Math.sin(angle) * coilRadius);
      pts.push(p);
    }

    return new THREE.CatmullRomCurve3(pts);
  }

  _buildLateralBranchCurve(origin, tangent, sideDir, surfNormal, length, rng) {
    const p0 = origin.clone();
    const dir = sideDir
      .clone()
      .multiplyScalar(0.6)
      .addScaledVector(tangent, 0.45)
      .addScaledVector(surfNormal, 0.25)
      .normalize();
    const p1 = p0.clone().addScaledVector(dir, length * 0.55).addScaledVector(surfNormal, 0.02);
    const p2 = p1.clone().addScaledVector(dir, length * 0.48).addScaledVector(surfNormal, rng.range(0.01, 0.04));
    return new THREE.CatmullRomCurve3([p0, p1, p2]);
  }

  _interpolateFrameAt(frames, s) {
    const maxIdx = frames.points.length - 1;
    const fIdx = THREE.MathUtils.clamp(s, 0, 1) * maxIdx;
    const i0 = Math.floor(fIdx);
    const i1 = Math.min(maxIdx, i0 + 1);
    const alpha = fIdx - i0;

    return {
      point: frames.points[i0].clone().lerp(frames.points[i1], alpha),
      tangent: frames.tangents[i0].clone().lerp(frames.tangents[i1], alpha).normalize(),
      normal: frames.normals[i0].clone().lerp(frames.normals[i1], alpha).normalize(),
      binormal: frames.binormals[i0].clone().lerp(frames.binormals[i1], alpha).normalize()
    };
  }

  // ============================================================================
  // PUBLIC API — FLORA 3D LIVING BRUSH MODES
  // Garden (vines + blossoms), Vine (winding foliage), Blossoms (dense clusters)
  // ============================================================================

  paintFloraGarden(points, options = {}) {
    return this.createVine(points, {
      ...options,
      stemThickness: (options.size ?? 1.0) * 1.05,
      leafDensity: (options.density ?? 1.0) * 1.20,
      branchDensity: (options.density ?? 1.0) * 0.85,
      flowerDensity: (options.density ?? 1.0) * 0.75,
      palette: options.palette ?? 'meadowStorybook'
    });
  }

  paintFloraVine(points, options = {}) {
    return this.createVine(points, {
      ...options,
      stemThickness: (options.size ?? 1.0) * 0.95,
      leafDensity: (options.density ?? 1.0) * 1.40,
      branchDensity: (options.density ?? 1.0) * 0.90,
      flowerDensity: 0.0,
      palette: options.palette ?? 'meadowStorybook'
    });
  }

  paintFloraBlossoms(points, options = {}) {
    return this.paintFlowers(points, {
      ...options,
      flowerType: 'cluster',
      density: (options.density ?? 1.0) * 1.35,
      size: (options.size ?? 1.0) * 0.92,
      palette: options.palette ?? 'meadowStorybook'
    });
  }

  // ============================================================================
  // UNIFIED STROKE DISPATCHER
  // ============================================================================

  // Owner 2026-11-27 ('with the extra brushes, and tall grass, can we improve the Meadow and grass brushes'): each
  // meadow / grass stroke also gets a few of the engine's other plants, picked from its seed: tall grass and reeds, ferns,
  // clover, moss, now and then mushrooms or pebbles. They are painted by their own brush code along the same stroke, then
  // moved into the meadow's group so they grow, erase and save as one stroke. options.extras === false turns them off.
  _withMeadowExtras(res, points, options = {}, grassOnly = false) {
    const mainId = res?.strokeRecord?.id ?? options.id;
    const main = res?.strokeRecord ?? this.strokes.get(mainId);
    if (!res?.group || !main || options.extras === false) return res;
    const rng = new SeededRandom(((main.seed ?? options.seed ?? 1) * 7919 + 13) >>> 0);
    const size = options.size ?? 1.0;
    const density = options.density ?? 1.0;
    // [variety, size x, amount x, chance]
    // Sizes measured against a Meadow (0.6 tall at size 0.9): reeds are 3.4 tall on their own, ferns 0.7, mushrooms 0.45.
    // Tall grass = the Reed Bed blades (Ghibli Grass was tried and left out: wide flat triangles).
    // Owner 2026-11-28 ('remove tall grass from all'): tall grass off too (chance 0), so no extras are mixed in now.
    const TALL = [['reed_bed', 0.17, grassOnly ? 1.0 : 0.55, 0]];
    // Owner 2026-11-27 ('why is there a 3d looking base instead of the textured terrain'): moss is off (chance 0). Its solid
    // dark mounds sat on top of the textured ground. The entry stays so the other extras keep the same random picks.
    // Owner 2026-11-27 ('remove all that are in the Not In The App yet section, except tall grass'): ferns, clover, moss,
    // mushrooms and pebbles are all off (chance 0); only the tall grass is still mixed in.
    const LOW = [['fern_fronds', 0.32, 0.35, 0], ['clover_field', 1.0, 0.5, 0], [null, 0.8, 0.3, 0],
      [null, 0.3, 0.12, 0], ['pebbles_and_stones', 0.6, 0.2, 0]];
    const picks = [...TALL, ...LOW].filter((e) => rng.next() < e[3]).slice(0, grassOnly ? 5 : 4);
    const subs = [];
    picks.forEach(([variety, sizeMul, amount], k) => {
      const subId = `${mainId}_extra_${k}`;
      let sub = null;
      try {
        const r = this.paintStrokeByMode(variety, points, {
          id: subId, seed: ((main.seed ?? 1) + 101 * (k + 1)) >>> 0, // never under 0.25: the extra brushes read a smaller number as a size in metres, not a multiplier
          size: Math.max(0.25, size * sizeMul * (0.9 + rng.next() * 0.25)),
          sizeScale: size * sizeMul * (0.85 + rng.next() * 0.3), // reeds, ferns, clover use this (no 0.25 floor)
          density: density * amount * (0.8 + rng.next() * 0.5), initialGrowth: options.initialGrowth,
          ...(options.growthSpeed !== undefined ? { growthSpeed: options.growthSpeed } : {})
        });
        sub = this.strokes.get(subId) ?? r?.strokeRecord ?? null;
      } catch (e) { sub = null; }
      if (!sub?.group) return;
      this.strokes.delete(subId);
      sub.group.parent?.remove(sub.group);
      res.group.add(sub.group);
      if (Array.isArray(main.meshes)) for (const m of sub.meshes || []) main.meshes.push(m);
      if (Array.isArray(main.materials)) for (const m of sub.materials || []) main.materials.push(m);
      for (const b of this.placedBlossoms) if (b.strokeId === subId) b.strokeId = mainId;
      subs.push(sub);
    });
    if (!subs.length) return res;
    const growSub = (sub, g) => {
      if (typeof sub.setGrowth === 'function') { sub.setGrowth(g); return; }
      sub.growth = g;
      for (const mat of sub.materials || []) if (mat.uniforms?.uGrowth) mat.uniforms.uGrowth.value = g;
    };
    const mainUpdate = typeof main.update === 'function' ? main.update.bind(main) : null;
    const mainSet = typeof main.setGrowth === 'function' ? main.setGrowth.bind(main) : null;
    main.update = (dt) => {
      if (mainUpdate) mainUpdate(dt);
      else if (main.growth < 1.0) { main.growth = Math.min(1.0, main.growth + dt * (main.growthSpeed ?? 1)); for (const mat of main.materials || []) if (mat.uniforms?.uGrowth) mat.uniforms.uGrowth.value = main.growth; }
      for (const sub of subs) {
        if (typeof sub.update === 'function') sub.update(dt);
        else if (sub.growth < 1.0) growSub(sub, Math.min(1.0, sub.growth + dt * (sub.growthSpeed ?? 1)));
      }
    };
    main.setGrowth = (g) => {
      if (mainSet) mainSet(g);
      else { main.growth = g; for (const mat of main.materials || []) if (mat.uniforms?.uGrowth) mat.uniforms.uGrowth.value = g; }
      for (const sub of subs) growSub(sub, g);
    };
    return res;
  }

  paintStrokeByMode(mode, points, options = {}) {
    // Owner 2026-11-30 ('DELETE, COMPLETELY'): these plants are deleted. An old drawing that used one gets nothing there
    // (an unknown name would otherwise grow the default flowers).
    if (DELETED_PLANTS.has(String(mode).replace(/^botanical_/, ''))) return { group: new THREE.Group() };
    // Owner 2026-12-01: 'bunch_<flower>' grows it in bunches, 'lone_<flower>' one by one; both without grass.
    const laid = /^(bunch|lone)_(.+)$/.exec(String(mode));
    if (laid) { mode = laid[2]; options = { ...options, layout: laid[1] }; if (mode.startsWith('from_summer_')) return paintSummerFlowers(this, points, { ...options, summer: mode.slice(12) }); }
    switch (mode) {
      case 'wildflower':
      case 'daisy':
      case 'bellflower':
      case 'cluster':
      case 'tulip':
      case 'poppy':
      case 'orchid':
        return this.paintFlowers(points, { ...options, flowerType: mode });
      case 'orchid_spray':
        return paintOrchid(this, points, options, 'cluster');
      case 'orchid_sprig':
        return paintOrchid(this, points, options, 'sprig');
      case 'orchid_stem':
        return paintOrchid(this, points, options, 'stem');
      // Owner 2026-11-20: 'field of flowers' = every flower kind, planted wide and full.
      case 'field':
        return this.paintFlowers(points, { ...options, flowerType: 'mixed', field: true });
      case 'mixed':
      case 'garden':
        return this.paintFlowers(points, { ...options, flowerType: 'mixed' });
      case 'vine':
      case 'living_vine':
        return this.createVine(points, options);
      case 'flora_garden':
        return this.paintFloraGarden(points, options);
      case 'flora_vine':
        return this.paintFloraVine(points, options);
      case 'flora_blossoms':
        return this.paintFloraBlossoms(points, options);

      case 'botanical_pebbles_and_stones':
      case 'pebbles_and_stones':
        return paintPebblesAndStones(this, points, options);

      case 'botanical_dragonfly':
      case 'dragonfly':
        return paintDragonfly(this, points, options);

      case 'botanical_water_ripples':
      case 'water_ripples':
        return paintWaterRipples(this, points, options);

      case 'botanical_rock_garden':
      case 'rock_garden':
        return paintRockGarden(this, points, options);

      case 'meadow_field':
      case 'botanical_meadow_field':
        return this._withMeadowExtras(paintMeadowField(this, points, options), points, options, false);

      // Owner 2026-11-27: two more meadows from the other AI, side by side with Meadow for comparison.
      case 'toon_wildflower_field':
      case 'botanical_toon_wildflower_field':
        return this._withMeadowExtras(paintToonWildflowerField(this, points, options), points, options, false);
      case 'summer_meadow_field':
      case 'botanical_summer_meadow_field':
        return this._withMeadowExtras(paintSummerMeadowField(this, points, options), points, options, false);
      // Owner 2026-11-30: one flower of a meadow on its own (test page only).
      case 'from_meadow_daisy': return paintMeadowField(this, points, { ...options, onlyFlower: 'daisy' });
      case 'from_meadow_poppy': return paintMeadowField(this, points, { ...options, onlyFlower: 'poppy' });
      case 'from_toon_poppy': return paintToonWildflowerField(this, points, { ...options, onlyFlower: 'poppy' });
      case 'from_toon_daisy': return paintToonWildflowerField(this, points, { ...options, onlyFlower: 'daisy' });
      case 'from_toon_wildflower': return paintToonWildflowerField(this, points, { ...options, onlyFlower: 'wildflower' });
      // Owner 2026-12-01: rebuilt meadows and vines (LightMeadow.js, sandbox only).
      case 'light_meadow': return paintLightMeadow(this, points, { ...options, mix: 'meadow' });
      case 'light_toon': return paintLightMeadow(this, points, { ...options, mix: 'toon' });
      case 'light_summer': return paintLightMeadow(this, points, { ...options, mix: 'summer' });
      case 'light_grass': return paintLightMeadow(this, points, { ...options, mix: 'grass' });
      case 'light_ground': return paintLightMeadow(this, points, { ...options, mix: 'ground' });
      case 'light_wheat': return paintLightMeadow(this, points, { ...options, mix: 'wheat' });
      case 'light_clover': return paintLightMeadow(this, points, { ...options, mix: 'clover' });
      case 'light_fern': return paintLightMeadow(this, points, { ...options, mix: 'fern' });
      case 'light_spring': return paintLightMeadow(this, points, { ...options, mix: 'spring' });
      case 'light_canada': return paintLightMeadow(this, points, { ...options, mix: 'canada' });
      case 'light_wood': return paintLightMeadow(this, points, { ...options, mix: 'wood' });
      case 'light_dandelion': return paintLightMeadow(this, points, { ...options, mix: 'dandelion' });
      case 'light_sunflower': return paintLightMeadow(this, points, { ...options, mix: 'sunflower' });
      case 'light_lavender': return paintLightMeadow(this, points, { ...options, mix: 'lavender' });
      case 'light_tulip': return paintLightMeadow(this, points, { ...options, mix: 'tulip' });
      case 'light_prairie': return paintLightMeadow(this, points, { ...options, mix: 'prairie' });
      case 'light_alpine': return paintLightMeadow(this, points, { ...options, mix: 'alpine' });
      case 'light_bluewood': return paintLightMeadow(this, points, { ...options, mix: 'bluewood' });
      case 'light_cottage': return paintLightMeadow(this, points, { ...options, mix: 'cottage' });
      case 'light_autumn': return paintLightMeadow(this, points, { ...options, mix: 'autumn' });
      case 'light_moon': return paintLightMeadow(this, points, { ...options, mix: 'moon' });
      case 'light_lupine': return paintLightMeadow(this, points, { ...options, mix: 'lupine' });
      case 'light_harvest': return paintLightMeadow(this, points, { ...options, mix: 'harvest' });
      case 'light_iris': return paintLightMeadow(this, points, { ...options, mix: 'iris' });
      case 'vine_rose': return paintLightVine(this, points, { ...options, vine: 'rose' });
      case 'vine_cornflower': return paintLightVine(this, points, { ...options, vine: 'cornflower' });
      case 'vine_daisy': return paintLightVine(this, points, { ...options, vine: 'daisy' });
      case 'vine_mixed': return paintLightVine(this, points, { ...options, vine: 'mixed' });
      case 'vine_leafy': return paintLightVine(this, points, { ...options, vine: 'leafy' });
      // Owner 2026-12-01: new flowers (NewFlowers.js, sandbox only).
      case 'new_daffodil': return paintNewFlower(this, points, { ...options, flower: 'daffodil' });
      case 'new_anemone': return paintNewFlower(this, points, { ...options, flower: 'anemone' });
      case 'new_coneflower': return paintNewFlower(this, points, { ...options, flower: 'coneflower' });
      case 'new_susan': return paintNewFlower(this, points, { ...options, flower: 'susan' });
      case 'new_dahlia': return paintNewFlower(this, points, { ...options, flower: 'dahlia' });
      case 'new_hibiscus': return paintNewFlower(this, points, { ...options, flower: 'hibiscus' });
      case 'new_crocus': return paintNewFlower(this, points, { ...options, flower: 'crocus' });
      case 'new_snowdrop': return paintNewFlower(this, points, { ...options, flower: 'snowdrop' });
      case 'new_pansy': return paintNewFlower(this, points, { ...options, flower: 'pansy' });
      case 'new_calla': return paintNewFlower(this, points, { ...options, flower: 'calla' });
      case 'new_allium': return paintNewFlower(this, points, { ...options, flower: 'allium' });
      case 'new_bleeding': return paintNewFlower(this, points, { ...options, flower: 'bleeding' });
      case 'new_trillium': return paintNewFlower(this, points, { ...options, flower: 'trillium' });
      case 'new_fireweed': return paintNewFlower(this, points, { ...options, flower: 'fireweed' });
      case 'new_columbine': return paintNewFlower(this, points, { ...options, flower: 'columbine' });
      case 'new_harebell': return paintNewFlower(this, points, { ...options, flower: 'harebell' });
      case 'new_woodlily': return paintNewFlower(this, points, { ...options, flower: 'woodlily' });
      case 'new_aster': return paintNewFlower(this, points, { ...options, flower: 'aster' });
      case 'new_paintbrush': return paintNewFlower(this, points, { ...options, flower: 'paintbrush' });
      case 'new_bunchberry': return paintNewFlower(this, points, { ...options, flower: 'bunchberry' });
      case 'new_dandelion': return paintNewFlower(this, points, { ...options, flower: 'dandelion' });
      case 'new_sunflower': return paintNewFlower(this, points, { ...options, flower: 'sunflower' });
      case 'new_rose': return paintNewFlower(this, points, { ...options, flower: 'rose' });
      case 'new_peony': return paintNewFlower(this, points, { ...options, flower: 'peony' });
      case 'new_lily': return paintNewFlower(this, points, { ...options, flower: 'lily' });
      case 'new_iris': return paintNewFlower(this, points, { ...options, flower: 'iris' });
      case 'new_foxglove': return paintNewFlower(this, points, { ...options, flower: 'foxglove' });
      case 'new_bluebell': return paintNewFlower(this, points, { ...options, flower: 'bluebell' });
      case 'new_tulip': return paintNewFlower(this, points, { ...options, flower: 'tulip' });
      case 'new_marguerite': return paintNewFlower(this, points, { ...options, flower: 'marguerite' });
      case 'new_lace': return paintNewFlower(this, points, { ...options, flower: 'lace' });
      case 'new_lavender': return paintNewFlower(this, points, { ...options, flower: 'lavender' });
      case 'new_lupine': return paintNewFlower(this, points, { ...options, flower: 'lupine' });
      case 'new_forgetmenot': return paintNewFlower(this, points, { ...options, flower: 'forgetmenot' });
      // Owner 2026-12-01: each Summer Meadow flower and colour on its own (sandbox only).
      case 'from_summer_daisy': return paintSummerMeadowField(this, points, { ...options, onlyFlower: 'daisy', onlyColor: 0 });
      case 'from_summer_golden': return paintSummerMeadowField(this, points, { ...options, onlyFlower: 'buttercup', onlyColor: 0 });
      case 'from_summer_apricot': return paintSummerMeadowField(this, points, { ...options, onlyFlower: 'buttercup', onlyColor: 1 });
      case 'from_summer_rose': return paintSummerMeadowField(this, points, { ...options, onlyFlower: 'buttercup', onlyColor: 2 });
      case 'from_summer_cornflower': return paintSummerMeadowField(this, points, { ...options, onlyFlower: 'buttercup', onlyColor: 3 });
      case 'from_summer_field_poppy': return paintSummerMeadowField(this, points, { ...options, onlyFlower: 'poppy', onlyColor: 0 });
      case 'from_summer_coral_poppy': return paintSummerMeadowField(this, points, { ...options, onlyFlower: 'poppy', onlyColor: 1 });
      case 'from_summer_crimson_poppy': return paintSummerMeadowField(this, points, { ...options, onlyFlower: 'poppy', onlyColor: 2 });
      case 'from_summer_lace': return paintSummerMeadowField(this, points, { ...options, onlyFlower: 'umbel', onlyColor: 0 });
      // Owner 2026-11-27: grass-only versions of Meadow and Toon Meadow (ground, grass, oats / plumes; no flowers).
      case 'meadow_grass':
        return this._withMeadowExtras(paintMeadowField(this, points, { ...options, grassOnly: true }), points, options, true);
      case 'toon_grass':
        return this._withMeadowExtras(paintToonWildflowerField(this, points, { ...options, grassOnly: true }), points, options, true);
      // Owner 2026-11-27: flat grass ground only (textured patch, no 3D blades and no extras), as a fill.
      case 'grass_ground':
        return paintMeadowField(this, points, { ...options, groundOnly: true });
      // Owner 2026-11-30: Bank = the drawn shape filled with grass (or meadow) that gives way to water (BankFillBrush.js).
      case 'bank_fill':
        return paintBankFill(this, points, options);
      // Owner 2026-11-28: butterflies / birds from the other AI (botanical-brush/FlockBrush.js). The app does not pass
      // a kind, so birds get their own variety name.
      // Owner 2026-11-28: the other AI's remade 16 flowers and 9 garden flowers, on the plant test page only for now.
      case 'pack_wildflower': return paintFlowerPack(this, points, { ...options, flowerKind: 'wildflower' });
      case 'pack_daisy': return paintFlowerPack(this, points, { ...options, flowerKind: 'daisy' });
      case 'pack_tulip': return paintFlowerPack(this, points, { ...options, flowerKind: 'tulip' });
      case 'pack_field': return paintFlowerPack(this, points, { ...options, flowerKind: 'field' });
      case 'pack_garden': return paintFlowerPack(this, points, { ...options, flowerKind: 'garden' });
      case 'pack_orchid': return paintFlowerPack(this, points, { ...options, flowerKind: 'orchid' });
      case 'pack_orchid_spray': return paintFlowerPack(this, points, { ...options, flowerKind: 'orchid_spray' });
      case 'pack_orchid_sprig': return paintFlowerPack(this, points, { ...options, flowerKind: 'orchid_sprig' });
      case 'pack_orchid_stem': return paintFlowerPack(this, points, { ...options, flowerKind: 'orchid_stem' });
      case 'pack_vine': return paintFlowerPack(this, points, { ...options, flowerKind: 'vine' });
      case 'pack_flora_vine': return paintFlowerPack(this, points, { ...options, flowerKind: 'flora_vine' });
      case 'pack_flora_garden': return paintFlowerPack(this, points, { ...options, flowerKind: 'flora_garden' });
      case 'pack_flora_blossoms': return paintFlowerPack(this, points, { ...options, flowerKind: 'flora_blossoms' });
      case 'garden_sunflower': return paintGardenPack(this, points, { ...options, gardenKind: 'sunflower' });
      case 'garden_rose': return paintGardenPack(this, points, { ...options, gardenKind: 'rose' });
      case 'garden_lily': return paintGardenPack(this, points, { ...options, gardenKind: 'lily' });
      case 'garden_iris': return paintGardenPack(this, points, { ...options, gardenKind: 'iris' });
      case 'garden_foxglove': return paintGardenPack(this, points, { ...options, gardenKind: 'foxglove' });
      case 'garden_peony': return paintGardenPack(this, points, { ...options, gardenKind: 'peony' });
      case 'garden_bluebell': return paintGardenPack(this, points, { ...options, gardenKind: 'bluebell' });
      case 'garden_cottage': return paintGardenPack(this, points, { ...options, gardenKind: 'cottage' });
      case 'flock':
      case 'botanical_flock':
        return paintFlock(this, points, options);
      case 'flock_birds':
        return paintFlock(this, points, { ...options, flockKind: 'birds' });
      // Owner 2026-11-28: rain and puddles from the other AI (botanical-brush/RainBrush.js).
      case 'rain':
      case 'botanical_rain':
        return paintRain(this, points, options);
      case 'rain_only':
        return paintRain(this, points, { ...options, puddles: false });
      case 'puddles_only':
        return paintRain(this, points, { ...options, rain: false });
      case 'golden_wheat':
      case 'botanical_golden_wheat':
        return paintGoldenWheatField(this, points, options);
      case 'dandelion_patch':
      case 'botanical_dandelion_patch':
        return paintDandelionPatch(this, points, options);
      // Owner 2026-11-27: cartoon water from the other AI (puddle / pond / stream from the stroke's shape).
      case 'toon_water':
      case 'botanical_toon_water':
        return paintToonWater(this, points, options);

      case 'botanical_fern_fronds':
      case 'fern_fronds':
        return paintFernFronds(this, points, options);

      case 'botanical_clover_field':
      case 'clover_field':
        return paintCloverField(this, points, options);

      case 'botanical_reed_bed':
      case 'reed_bed':
        return paintReedBed(this, points, options);

      case 'botanical_stepping_stones':
      case 'stepping_stones':
        return paintSteppingStones(this, points, options);
      default:
        return this.paintFlowers(points, options);
    }
  }

  _createBatchedInstancedMesh(baseGeometry, instances, { isLeaf, isCenter, initialGrowth }) {
    const count = instances.length;
    const material = createInstancedFoliageMaterial(this.sharedUniforms, {
      isLeaf,
      isCenter,
      translucency: isLeaf ? 0.48 : 0.82
    });
    material.uniforms.uGrowth.value = initialGrowth;

    const instMesh = new THREE.InstancedMesh(baseGeometry, material, count);
    instMesh.frustumCulled = false;

    const colorBaseArr = new Float32Array(count * 3);
    const colorTipArr = new Float32Array(count * 3);
    const growthWinArr = new Float32Array(count * 4);
    const stemAnchorArr = new Float32Array(count * 4);

    for (let i = 0; i < count; i++) {
      const item = instances[i];
      instMesh.setMatrixAt(i, item.matrix);

      colorBaseArr[i * 3 + 0] = item.colorBase.r;
      colorBaseArr[i * 3 + 1] = item.colorBase.g;
      colorBaseArr[i * 3 + 2] = item.colorBase.b;

      colorTipArr[i * 3 + 0] = item.colorTip.r;
      colorTipArr[i * 3 + 1] = item.colorTip.g;
      colorTipArr[i * 3 + 2] = item.colorTip.b;

      growthWinArr[i * 4 + 0] = item.growthWindow[0];
      growthWinArr[i * 4 + 1] = item.growthWindow[1];
      growthWinArr[i * 4 + 2] = item.growthWindow[2];
      growthWinArr[i * 4 + 3] = item.growthWindow[3];

      stemAnchorArr[i * 4 + 0] = item.stemAnchor[0];
      stemAnchorArr[i * 4 + 1] = item.stemAnchor[1];
      stemAnchorArr[i * 4 + 2] = item.stemAnchor[2];
      stemAnchorArr[i * 4 + 3] = item.stemAnchor[3];
    }

    instMesh.instanceMatrix.needsUpdate = true;

    const batchGeo = baseGeometry.clone();
    batchGeo.setAttribute('aColorBase', new THREE.InstancedBufferAttribute(colorBaseArr, 3));
    batchGeo.setAttribute('aColorTip', new THREE.InstancedBufferAttribute(colorTipArr, 3));
    batchGeo.setAttribute('aGrowthWindow', new THREE.InstancedBufferAttribute(growthWinArr, 4));
    batchGeo.setAttribute('aStemAnchor', new THREE.InstancedBufferAttribute(stemAnchorArr, 4));
    instMesh.geometry = batchGeo;

    return instMesh;
  }
}
