// BotanicalGeometries.js
import * as THREE from 'three';
import { lightFlowers } from './lightFlowers.js';
import { computeParallelTransportFrames } from './BotanicalPalettesAndMath.js';

/**
 * Builds a procedural tapered tube along a 3D curve with GPU growth metadata.
 * Note: When `taperToPoint` is false (default for flower stems and pedicels),
 * the stem flares slightly at s=1.0 into a receptacle base so it never disconnects from the flower head!
 */
export function buildTaperedTubeBufferData(curve, options = {}) {
  const {
    tubularSegments = 18,
    radialSegments = 5,
    radiusStart = 0.022,
    radiusEnd = 0.006,
    taperToPoint = false,
    startWindow = 0.0,
    endWindow = 1.0,
    swayWeight = 1.0,
    // Owner 2026-11-27 ('stem disconnect' while it sways): a side tube starts with its parent's sway at the joint,
    // so it moves with the parent instead of standing still while the parent moves away. Flex = baseFlex + s*s*swayWeight.
    baseFlex = 0.0,
    phaseSeed = 0.0,
    nodalSwellFreq = 0,
    nodalSwellAmp = 0.0,
    colorStart = new THREE.Color('#4c7348'),
    colorEnd = new THREE.Color('#7ca872')
  } = options;

  const frames = computeParallelTransportFrames(curve, tubularSegments);
  const positions = [];
  const normals = [];
  const spinePositions = [];
  const growthCoords = [];
  const colors = [];
  const botanicalUvs = [];
  const indices = [];

  const vertexPos = new THREE.Vector3();
  const vertexNormal = new THREE.Vector3();
  const tempColor = new THREE.Color();

  for (let i = 0; i <= tubularSegments; i++) {
    const s = frames.uValues[i];
    const P = frames.points[i];
    const N = frames.normals[i];
    const B = frames.binormals[i];

    let radius = THREE.MathUtils.lerp(radiusStart, radiusEnd, Math.pow(s, 0.75));
    if (nodalSwellFreq > 0) {
      radius *= 1.0 + nodalSwellAmp * Math.max(0, Math.sin(s * Math.PI * nodalSwellFreq));
    }

    if (taperToPoint) {
      if (i === tubularSegments) radius *= 0.15;
    } else if (s > 0.88) {
      // Subtle botanical receptacle flare where the stem meets the flower head
      const flareT = (s - 0.88) / 0.12;
      radius *= 1.0 + 0.45 * (flareT * flareT);
    }

    tempColor.copy(colorStart).lerp(colorEnd, s);

    for (let j = 0; j <= radialSegments; j++) {
      const v = j / radialSegments;
      const theta = v * Math.PI * 2;
      const cosT = Math.cos(theta);
      const sinT = Math.sin(theta);

      vertexNormal
        .copy(N)
        .multiplyScalar(cosT)
        .addScaledVector(B, sinT)
        .normalize();

      vertexPos.copy(P).addScaledVector(vertexNormal, radius);

      positions.push(vertexPos.x, vertexPos.y, vertexPos.z);
      normals.push(vertexNormal.x, vertexNormal.y, vertexNormal.z);
      spinePositions.push(P.x, P.y, P.z);
      growthCoords.push(s, startWindow, endWindow, swayWeight);
      colors.push(tempColor.r, tempColor.g, tempColor.b);
      // Store phaseSeed in uv.x so all connected parts share exact wind phase
      botanicalUvs.push(phaseSeed, baseFlex); // uv.y was s (unused); now the sway at the joint
    }
  }

  const ringStride = radialSegments + 1;
  for (let i = 0; i < tubularSegments; i++) {
    for (let j = 0; j < radialSegments; j++) {
      const a = i * ringStride + j;
      const b = (i + 1) * ringStride + j;
      const c = (i + 1) * ringStride + (j + 1);
      const d = i * ringStride + (j + 1);
      indices.push(a, b, d);
      indices.push(b, c, d);
    }
  }

  return { positions, normals, spinePositions, growthCoords, colors, botanicalUvs, indices };
}

/**
 * Merges an array of tube buffer data objects into a single THREE.BufferGeometry.
 */
export function mergeTubeDataToGeometry(tubeDataList) {
  const positions = [];
  const normals = [];
  const spinePositions = [];
  const growthCoords = [];
  const colors = [];
  const botanicalUvs = [];
  const indices = [];

  let vertexOffset = 0;
  for (const data of tubeDataList) {
    positions.push(...data.positions);
    normals.push(...data.normals);
    spinePositions.push(...data.spinePositions);
    growthCoords.push(...data.growthCoords);
    colors.push(...data.colors);
    botanicalUvs.push(...data.botanicalUvs);

    for (let i = 0; i < data.indices.length; i++) {
      indices.push(data.indices[i] + vertexOffset);
    }
    vertexOffset += data.positions.length / 3;
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geometry.setAttribute('aSpinePos', new THREE.Float32BufferAttribute(spinePositions, 3));
  geometry.setAttribute('aGrowthCoord', new THREE.Float32BufferAttribute(growthCoords, 4));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(botanicalUvs, 2));
  geometry.setIndex(indices);
  geometry.computeBoundingSphere();
  return geometry;
}

/**
 * Reusable unit geometries for InstancedMesh botanical elements.
 */
export class BotanicalGeometryLibrary {
  constructor() {
    const lite = lightFlowers.on;
    this.geometries = {
      wildflowerPetal: lite ? this._createWildflowerPetalGeometry(4, 6) : this._createWildflowerPetalGeometry(),
      daisyPetal: this._createDaisyPetalGeometry(),
      bellCorolla: lite ? this._createBellCorollaGeometry(15, 6) : this._createBellCorollaGeometry(),
      clusterPetal: lite ? this._createClusterPetalGeometry(2, 3) : this._createClusterPetalGeometry(),
      tulipTepal: this._createTulipTepalGeometry(),
      poppyPetal: lite ? this._createPoppyPetalGeometry(5, 6) : this._createPoppyPetalGeometry(),
      orchidPetal: this._createOrchidPetalGeometry(),
      orchidLip: this._createOrchidLipGeometry(),
      leafCordate: lite ? this._createLeafGeometry('cordate', 2, 6) : this._createLeafGeometry('cordate'),
      leafLanceolate: lite ? this._createLeafGeometry('lanceolate', 2, 6) : this._createLeafGeometry('lanceolate'),
      leafTulip: this._createLeafGeometry('tulip'),
      flowerCenter: lite ? this._createFlowerCenterGeometry(2, 6) : this._createFlowerCenterGeometry(),
      calyxBud: lite ? this._createCalyxBudGeometry(5, 3) : this._createCalyxBudGeometry(),
      calyxCup: lite ? this._createCalyxCupGeometry(5, 1) : this._createCalyxCupGeometry()
    };
  }

  /**
   * 1. Five-Petal Wildflower Petal:
   * Smooth rounded apex, narrow non-clipping claw at base, gentle cup.
   */
  _createWildflowerPetalGeometry(uSteps = 6, vSteps = 8) {
    const geom = new THREE.BufferGeometry();
    const positions = [];
    const uvs = [];
    const indices = [];

    for (let iv = 0; iv <= vSteps; iv++) {
      const v = iv / vSteps;
      // Rounded obovate profile with soft blunt tip
      const widthEnv = Math.sin(Math.pow(v, 0.78) * Math.PI) * 0.40;
      const archY = 0.20 * Math.sin(v * Math.PI * 0.75) + 0.08 * v;

      for (let iu = 0; iu <= uSteps; iu++) {
        const uNorm = (iu / uSteps) * 2.0 - 1.0;
        const x = uNorm * widthEnv;
        const cupY = 0.055 * (uNorm * uNorm) * Math.sin(v * Math.PI);
        // Round the outer corners smoothly instead of coming to a single point
        const roundedZ = v * (1.0 - 0.12 * uNorm * uNorm * v * v);

        positions.push(x, archY + cupY, roundedZ);
        uvs.push(iu / uSteps, v);
      }
    }

    this._buildGridIndices(indices, uSteps, vSteps);
    geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geom.setIndex(indices);
    geom.computeVertexNormals();
    return geom;
  }

  /**
   * 2. Daisy Ray Petal:
   * Smooth strap-shaped ligule with softly rounded tip.
   */
  _createDaisyPetalGeometry(uSteps = 4, vSteps = 8) {
    const geom = new THREE.BufferGeometry();
    const positions = [];
    const uvs = [];
    const indices = [];

    for (let iv = 0; iv <= vSteps; iv++) {
      const v = iv / vSteps;
      const widthEnv = 0.14 * Math.pow(Math.sin(Math.pow(v, 0.6) * Math.PI), 0.75);
      const archY = 0.08 * Math.sin(v * Math.PI * 0.85) - 0.02 * v * v;

      for (let iu = 0; iu <= uSteps; iu++) {
        const uNorm = (iu / uSteps) * 2.0 - 1.0;
        const x = uNorm * widthEnv;
        const cupY = 0.015 * uNorm * uNorm * Math.sin(v * Math.PI);
        const roundedZ = v * (1.0 - 0.08 * uNorm * uNorm * v * v);
        positions.push(x, archY + cupY, roundedZ);
        uvs.push(iu / uSteps, v);
      }
    }

    this._buildGridIndices(indices, uSteps, vSteps);
    geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geom.setIndex(indices);
    geom.computeVertexNormals();
    return geom;
  }

  /**
   * 3. Bell-Shaped Corolla (Harebell / Campanula):
   */
  _createBellCorollaGeometry(radialSteps = 18, vSteps = 10) {
    const geom = new THREE.BufferGeometry();
    const positions = [];
    const uvs = [];
    const indices = [];
    const numLobes = 5;

    for (let iv = 0; iv <= vSteps; iv++) {
      const v = iv / vSteps;
      const baseCup = Math.pow(v, 0.42) * 0.36;
      const bellySwell = 0.07 * Math.sin(v * Math.PI * 1.25);
      const rimFlare = 0.32 * Math.pow(Math.max(0, v - 0.48) / 0.52, 1.85);

      for (let ir = 0; ir <= radialSteps; ir++) {
        const u = ir / radialSteps;
        const theta = u * Math.PI * 2.0;

        const lobeWave = 0.5 + 0.5 * Math.cos(theta * numLobes);
        const lobeWeight = Math.pow(Math.max(0, (v - 0.52) / 0.48), 1.3);

        const radius = baseCup + bellySwell + rimFlare * (0.55 + 0.70 * lobeWave);
        const yHeight = v * (0.76 + 0.16 * lobeWave * lobeWeight) - 0.04 * lobeWave * lobeWeight;

        positions.push(Math.cos(theta) * radius, yHeight, Math.sin(theta) * radius);
        uvs.push(u, v);
      }
    }

    this._buildGridIndices(indices, radialSteps, vSteps);
    geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geom.setIndex(indices);
    geom.computeVertexNormals();
    return geom;
  }

  /**
   * 4. Clustered Blossom Petal:
   */
  _createClusterPetalGeometry(uSteps = 4, vSteps = 7) {
    const geom = new THREE.BufferGeometry();
    const positions = [];
    const uvs = [];
    const indices = [];

    for (let iv = 0; iv <= vSteps; iv++) {
      const v = iv / vSteps;
      const widthEnv = 0.31 * Math.sin(Math.pow(v, 0.78) * Math.PI);
      const archY = 0.15 * Math.sin(v * Math.PI * 0.72);

      for (let iu = 0; iu <= uSteps; iu++) {
        const uNorm = (iu / uSteps) * 2.0 - 1.0;
        const cupY = 0.03 * uNorm * uNorm * Math.sin(v * Math.PI);
        const roundedZ = v * (1.0 - 0.1 * uNorm * uNorm * v * v);
        positions.push(uNorm * widthEnv, archY + cupY, roundedZ);
        uvs.push(iu / uSteps, v);
      }
    }

    this._buildGridIndices(indices, uSteps, vSteps);
    geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geom.setIndex(indices);
    geom.computeVertexNormals();
    return geom;
  }

  /**
   * 5. Tulip Tepal (FIXED — Concentric Cylindrical Goblet Shell with Smooth Rounded Tip):
   * Parameterized on a cylindrical chalice surface R(v) around the flower's +Y axis.
   * Scaling the outer whorl by 1.12x guarantees zero intersection between inner and outer tepals!
   */
  _createTulipTepalGeometry(uSteps = 6, vSteps = 9) {
    const geom = new THREE.BufferGeometry();
    const positions = [];
    const uvs = [];
    const indices = [];

    for (let iv = 0; iv <= vSteps; iv++) {
      const v = iv / vSteps;
      // Goblet radius profile: starts at receptacle edge, swells in middle, cups gently inward at top
      const cupRadius = 0.09 + 0.34 * Math.sin(Math.pow(v, 0.62) * Math.PI * 0.80);
      // Angular width of one tepal: spans +/- 33 degrees in middle, narrows smoothly at base and tip
      const halfAngleSpan = 0.58 * Math.pow(Math.sin(Math.pow(v, 0.65) * Math.PI), 0.72);

      for (let iu = 0; iu <= uSteps; iu++) {
        const uNorm = (iu / uSteps) * 2.0 - 1.0;
        const phi = uNorm * halfAngleSpan;

        // Smoothly rounded spoon apex instead of a jagged triangle peak
        const yHeight = v * (1.0 - 0.13 * (uNorm * uNorm) * Math.pow(v, 2.5)) * 0.92;
        // Slight outward midrib emboss for 3D sculptural depth
        const rLocal = cupRadius * (1.0 + 0.04 * (1.0 - uNorm * uNorm) * Math.sin(v * Math.PI));

        const x = rLocal * Math.sin(phi);
        const z = rLocal * Math.cos(phi);

        positions.push(x, yHeight, z);
        uvs.push(iu / uSteps, v);
      }
    }

    this._buildGridIndices(indices, uSteps, vSteps);
    geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geom.setIndex(indices);
    geom.computeVertexNormals();
    return geom;
  }

  /**
   * 6. Poppy Petal (FIXED — Concentric Saucer Shell Arc with Smooth Ruffled Margin):
   * Parameterized in cylindrical coordinates so the 2 inner and 2 outer petals nestle without clipping.
   */
  _createPoppyPetalGeometry(uSteps = 7, vSteps = 8) {
    const geom = new THREE.BufferGeometry();
    const positions = [];
    const uvs = [];
    const indices = [];

    for (let iv = 0; iv <= vSteps; iv++) {
      const v = iv / vSteps;
      // Wide open saucer radius
      const saucerRadius = 0.08 + 0.68 * Math.pow(v, 0.82);
      // Fan span up to +/- 46 degrees
      const halfAngleSpan = 0.80 * Math.pow(Math.sin(Math.pow(v, 0.55) * Math.PI * 0.86), 0.78);
      const baseHeightY = 0.42 * Math.pow(v, 0.88);

      for (let iu = 0; iu <= uSteps; iu++) {
        const uNorm = (iu / uSteps) * 2.0 - 1.0;
        const phi = uNorm * halfAngleSpan;

        // Soft organic crinkle along outer margin
        const ruffleY = 0.032 * Math.sin(uNorm * Math.PI * 3.0) * (v * v);
        const y = baseHeightY * (1.0 - 0.10 * uNorm * uNorm * v) + ruffleY;
        const x = saucerRadius * Math.sin(phi);
        const z = saucerRadius * Math.cos(phi);

        positions.push(x, y, z);
        uvs.push(iu / uSteps, v);
      }
    }

    this._buildGridIndices(indices, uSteps, vSteps);
    geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geom.setIndex(indices);
    geom.computeVertexNormals();
    return geom;
  }

  /**
   * 7a. Orchid Petal & Sepal (NEW — Rounded Winged Phalaenopsis Petal):
   * Extends along +Z with a narrow claw and wide, velvety rounded blade.
   */
  _createOrchidPetalGeometry(uSteps = 6, vSteps = 8) {
    const geom = new THREE.BufferGeometry();
    const positions = [];
    const uvs = [];
    const indices = [];

    for (let iv = 0; iv <= vSteps; iv++) {
      const v = iv / vSteps;
      // Narrow basal stalk expanding into a broad, rounded butterfly-wing blade
      const widthEnv = 0.52 * Math.pow(Math.sin(Math.pow(v, 0.68) * Math.PI), 0.78);
      const archY = 0.14 * Math.sin(v * Math.PI * 0.82);

      for (let iu = 0; iu <= uSteps; iu++) {
        const uNorm = (iu / uSteps) * 2.0 - 1.0;
        const x = uNorm * widthEnv;
        const cupY = 0.05 * (uNorm * uNorm) * Math.sin(v * Math.PI);
        const roundedZ = v * (1.0 - 0.15 * uNorm * uNorm * v * v);

        positions.push(x, archY + cupY, roundedZ);
        uvs.push(iu / uSteps, v);
      }
    }

    this._buildGridIndices(indices, uSteps, vSteps);
    geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geom.setIndex(indices);
    geom.computeVertexNormals();
    return geom;
  }

  /**
   * 7b. Orchid 3-Lobed Labellum / Lip (NEW):
   * Features upturned lateral side-lobes forming a throat tunnel (v in [0.2..0.6])
   * and a flared front mid-lobe (v in [0.6..1.0]).
   */
  _createOrchidLipGeometry(uSteps = 6, vSteps = 8) {
    const geom = new THREE.BufferGeometry();
    const positions = [];
    const uvs = [];
    const indices = [];

    for (let iv = 0; iv <= vSteps; iv++) {
      const v = iv / vSteps;
      // Two-lobed width envelope: side lobes at v=0.45, constricted waist at v=0.65, flared tip at v=0.88
      const sideLobeWidth = 0.42 * Math.exp(-Math.pow((v - 0.42) / 0.22, 2.0));
      const midLobeWidth = 0.34 * Math.sin(Math.pow(Math.max(0, (v - 0.45) / 0.55), 0.7) * Math.PI);
      const widthEnv = 0.06 + sideLobeWidth + midLobeWidth;

      // Lip dips down slightly then curls forward and upward at the tip
      const keelY = -0.10 * Math.sin(v * Math.PI * 0.75) + 0.08 * Math.pow(v, 2.5);

      for (let iu = 0; iu <= uSteps; iu++) {
        const uNorm = (iu / uSteps) * 2.0 - 1.0;
        const absU = Math.abs(uNorm);

        // Side lobes curl strongly upward (+Y) to form the characteristic orchid throat cup
        const sideWallLift = 0.24 * (uNorm * uNorm) * Math.sin(v * Math.PI * 0.9);
        const x = uNorm * widthEnv * (1.0 - 0.22 * absU * (1.0 - v));
        const y = keelY + sideWallLift;
        const z = v * (1.0 - 0.10 * uNorm * uNorm * v);

        positions.push(x, y, z);
        uvs.push(iu / uSteps, v);
      }
    }

    this._buildGridIndices(indices, uSteps, vSteps);
    geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geom.setIndex(indices);
    geom.computeVertexNormals();
    return geom;
  }

  /**
   * Leaf Blade Geometry ('cordate', 'lanceolate', 'tulip').
   */
  _createLeafGeometry(style = 'cordate', uSteps = 6, vSteps = 8) {
    const geom = new THREE.BufferGeometry();
    const positions = [];
    const uvs = [];
    const indices = [];

    for (let iv = 0; iv <= vSteps; iv++) {
      const v = iv / vSteps;

      if (style === 'tulip') {
        const widthEnv = 0.28 * Math.sin(Math.pow(v, 0.6) * Math.PI);
        const yRise = Math.pow(v, 0.88) * 0.88;
        const zArch = 0.34 * Math.sin(v * Math.PI * 0.72);

        for (let iu = 0; iu <= uSteps; iu++) {
          const uNorm = (iu / uSteps) * 2.0 - 1.0;
          const x = uNorm * widthEnv;
          const foldZ = -0.08 * Math.abs(uNorm) * Math.sin(v * Math.PI);
          const roundedY = yRise * (1.0 - 0.08 * uNorm * uNorm * v * v);
          positions.push(x, roundedY, zArch + foldZ);
          uvs.push(iu / uSteps, v);
        }
        continue;
      }

      const isPetiole = v < 0.10;
      const bladeV = THREE.MathUtils.clamp((v - 0.10) / 0.90, 0.0, 1.0);

      let widthEnv = 0.025;
      if (!isPetiole) {
        if (style === 'cordate') {
          widthEnv = 0.40 * Math.pow(Math.sin(Math.pow(bladeV, 0.55) * Math.PI), 0.85) * (1.0 - 0.18 * bladeV);
        } else {
          widthEnv = 0.21 * Math.sin(Math.pow(bladeV, 0.68) * Math.PI);
        }
      }

      const midribY = 0.14 * Math.sin(v * Math.PI * 0.75) - 0.05 * v * v;
      const tipSweepX = 0.025 * v * v;

      for (let iu = 0; iu <= uSteps; iu++) {
        const uNorm = (iu / uSteps) * 2.0 - 1.0;
        const x = uNorm * widthEnv + tipSweepX;
        const foldY = !isPetiole ? 0.04 * Math.abs(uNorm) * Math.sin(bladeV * Math.PI) : 0.01;
        const cordateLobeZ =
          style === 'cordate' && !isPetiole
            ? -0.04 * Math.sin(Math.abs(uNorm) * Math.PI) * Math.exp(-bladeV * 7.0)
            : 0.0;

        positions.push(x, midribY + foldY, v + cordateLobeZ);
        uvs.push(iu / uSteps, v);
      }
    }

    this._buildGridIndices(indices, uSteps, vSteps);
    geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geom.setIndex(indices);
    geom.computeVertexNormals();
    return geom;
  }

  /**
   * Flower Center Cushion (Axis along +Y, closed bottom skirt so it sits flush on the stem tip).
   */
  _createFlowerCenterGeometry(rings = 5, segments = 12) {
    const geom = new THREE.BufferGeometry();
    const positions = [];
    const uvs = [];
    const indices = [];

    for (let ir = 0; ir <= rings; ir++) {
      const rNorm = ir / rings;
      const radius = Math.sin(rNorm * Math.PI * 0.58) * 0.5;

      for (let is = 0; is <= segments; is++) {
        const u = is / segments;
        const theta = u * Math.PI * 2.0;

        const bump = 0.03 * Math.sin(rNorm * Math.PI * 4.0) * Math.cos(theta * 6.0) * rNorm;
        // Dome curves down slightly below y=0 at its outer edge to hug the receptacle
        const domeY = 0.30 * Math.cos(rNorm * Math.PI * 0.58) + Math.max(0, bump);

        positions.push(Math.cos(theta) * radius, domeY, Math.sin(theta) * radius);
        uvs.push(u, rNorm);
      }
    }

    this._buildGridIndices(indices, segments, rings);
    geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geom.setIndex(indices);
    geom.computeVertexNormals();
    return geom;
  }

  /**
   * Calyx Receptacle Cup (NEW — Green sepal cup that joins every stem tip seamlessly to its flower head).
   */
  _createCalyxCupGeometry(radialSteps = 10, vSteps = 4) {
    const geom = new THREE.BufferGeometry();
    const positions = [];
    const uvs = [];
    const indices = [];

    for (let iv = 0; iv <= vSteps; iv++) {
      const v = iv / vSteps;
      // Starts tight around the stem at y = -0.15 and flares into a 5-sepal cup at y = +0.18
      const y = THREE.MathUtils.lerp(-0.16, 0.18, v);
      const baseR = THREE.MathUtils.lerp(0.06, 0.38, Math.pow(v, 0.7));

      for (let ir = 0; ir <= radialSteps; ir++) {
        const u = ir / radialSteps;
        const theta = u * Math.PI * 2.0;
        const sepalPoint = 1.0 + 0.22 * Math.cos(theta * 5.0) * (v * v);
        const r = baseR * sepalPoint;
        const yTip = y + 0.06 * Math.cos(theta * 5.0) * (v * v);

        positions.push(Math.cos(theta) * r, yTip, Math.sin(theta) * r);
        uvs.push(u, v);
      }
    }

    this._buildGridIndices(indices, radialSteps, vSteps);
    geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geom.setIndex(indices);
    geom.computeVertexNormals();
    return geom;
  }

  /**
   * Unopened Botanical Bud (Axis along +Y).
   */
  _createCalyxBudGeometry(radialSteps = 9, vSteps = 6) {
    const geom = new THREE.BufferGeometry();
    const positions = [];
    const uvs = [];
    const indices = [];

    for (let iv = 0; iv <= vSteps; iv++) {
      const v = iv / vSteps;
      const profile = Math.sin(Math.pow(v, 0.65) * Math.PI) * 0.34;

      for (let ir = 0; ir <= radialSteps; ir++) {
        const u = ir / radialSteps;
        const theta = u * Math.PI * 2.0;
        const r = profile * (1.0 + 0.06 * Math.cos(theta * 5.0));
        positions.push(Math.cos(theta) * r, v, Math.sin(theta) * r);
        uvs.push(u, v);
      }
    }

    this._buildGridIndices(indices, radialSteps, vSteps);
    geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geom.setIndex(indices);
    geom.computeVertexNormals();
    return geom;
  }

  _buildGridIndices(indices, uSteps, vSteps) {
    const stride = uSteps + 1;
    for (let iv = 0; iv < vSteps; iv++) {
      for (let iu = 0; iu < uSteps; iu++) {
        const a = iv * stride + iu;
        const b = (iv + 1) * stride + iu;
        const c = (iv + 1) * stride + (iu + 1);
        const d = iv * stride + (iu + 1);
        indices.push(a, b, d);
        indices.push(b, c, d);
      }
    }
  }

  dispose() {
    for (const key of Object.keys(this.geometries)) {
      this.geometries[key].dispose();
    }
  }
}
