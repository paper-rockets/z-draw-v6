// Geometry and shader artwork from the owner-supplied Sketchbook Insect System demo.
// Kept local: no CDN, texture downloads or demo UI.
import * as THREE from "three";
    const PALETTES = {
      pastel: {
        name: 'Meadow Pastel',
        butterflies: ['#ff7b9c', '#ffd166', '#4cc9f0', '#b5838d', '#ff9f1c', '#a78bfa'],
        bees: ['#fbbf24', '#f59e0b', '#fcd34d'],
        fireflies: ['#d9f99d', '#bef264', '#fde047']
      },
      monarch: {
        name: 'Warm Monarch',
        butterflies: ['#f97316', '#facc15', '#ea580c', '#fb923c', '#fde047', '#ef4444'],
        bees: ['#f59e0b', '#fbbf24', '#d97706'],
        fireflies: ['#fde047', '#facc15', '#bef264']
      },
      morpho: {
        name: 'Azure Morpho',
        butterflies: ['#0ea5e9', '#38bdf8', '#6366f1', '#2dd4bf', '#60a5fa', '#818cf8'],
        bees: ['#fbbf24', '#fcd34d', '#f59e0b'],
        fireflies: ['#a7f3d0', '#bef264', '#5eead4']
      },
      sakura: {
        name: 'Sakura Blossom',
        butterflies: ['#f472b6', '#fb7185', '#f9a8d4', '#fda4af', '#e879f9', '#fef08a'],
        bees: ['#fcd34d', '#fbbf24', '#f59e0b'],
        fireflies: ['#fef08a', '#d9f99d', '#fbcfe8']
      }
    };

    // Helper: clamp & lerp
    const clamp = (val, min, max) => Math.max(min, Math.min(max, val));
    const lerp = (a, b, t) => a + (b - a) * t;

    /**
     * ============================================================================
     * 1. PROCEDURAL GEOMETRY BUILDERS (ULTRA-LIGHTWEIGHT)
     * ============================================================================
     */
    class InsectGeometryBuilder {
      /**
       * Builds a bespoke, multi-faceted low-poly butterfly geometry:
       * - Separate sculpted Forewings (`aWingRole = 1.0`) with swept costal margin & rounded apex
       * - Separate sculpted Hindwings (`aWingRole = 2.0`) with scalloped/swallowtail contour
       * - Tapered Head, Thorax, and Abdomen body (`aWingRole = 0.0`, `aWingSide = 0.0`)
       * - Delicate V-shaped clubbed Antennae (`aWingRole = 0.0`, `aWingSide = 0.0`)
       *
       * Attributes:
       * - `uv`: Polar/fan wing coordinates where u = 0 (thorax hinge) -> 1 (outer margin),
       *         v = 0 (trailing/posterior edge) -> 1 (leading/anterior edge).
       * - `aWingSide`: -1.0 (left), +1.0 (right), 0.0 (rigid body & antennae)
       * - `aWingRole`: 0.0 (body/antennae), 1.0 (forewing), 2.0 (hindwing)
       */
      static createButterflyGeometry() {
        const positions = [];
        const uvs = [];
        const wingSides = [];
        const wingRoles = [];
        const indices = [];
        let vertexCount = 0;

        // 1. Sculpted Swept Forewings (aWingRole = 1.0)
        // Fan grid: 5 radial steps (u) x 7 angular steps (v)
        const addForewing = (side) => {
          const uSteps = 5;
          const vSteps = 7;
          const baseIdx = vertexCount;

          for (let iv = 0; iv <= vSteps; iv++) {
            const v = iv / vSteps; // 0 = inner trailing margin, 1 = swept costal leading edge
            // Sweep angle from slightly backward (-0.12 rad) to forward apex (+0.96 rad)
            const theta = lerp(-0.12, 0.96, v);
            // Wing span profile: longest near the swept upper apex (v ~ 0.72)
            const spanProfile = 0.62 + 0.38 * Math.sin(Math.pow(v, 0.75) * Math.PI * 0.92);

            for (let iu = 0; iu <= uSteps; iu++) {
              const u = iu / uSteps; // 0 = thorax hinge, 1 = outer margin
              const r = u * spanProfile;

              const x = side * (0.032 + r * Math.cos(theta) * 0.92);
              const z = 0.08 + r * Math.sin(theta) * 0.86 + (v - 0.4) * 0.06 * u;
              // Gentle aerodynamic 3D camber arch
              const y = 0.014 + Math.sin(u * Math.PI) * 0.042 + Math.sin(v * Math.PI) * 0.014 * u;

              positions.push(x, y, z);
              uvs.push(u, v);
              wingSides.push(side);
              wingRoles.push(1.0);
              vertexCount++;
            }
          }

          for (let iv = 0; iv < vSteps; iv++) {
            for (let iu = 0; iu < uSteps; iu++) {
              const i0 = baseIdx + iv * (uSteps + 1) + iu;
              const i1 = i0 + 1;
              const i2 = baseIdx + (iv + 1) * (uSteps + 1) + iu;
              const i3 = i2 + 1;
              if (side > 0) {
                indices.push(i0, i1, i2, i1, i3, i2);
              } else {
                indices.push(i0, i2, i1, i1, i2, i3);
              }
            }
          }
        };

        // 2. Sculpted Scalloped / Swallowtail Hindwings (aWingRole = 2.0)
        // Fan grid: 5 radial steps (u) x 7 angular steps (v)
        const addHindwing = (side) => {
          const uSteps = 5;
          const vSteps = 7;
          const baseIdx = vertexCount;

          for (let iv = 0; iv <= vSteps; iv++) {
            const v = iv / vSteps; // 0 = inner anal margin near abdomen, 1 = anterior margin under forewing
            const theta = lerp(-1.26, -0.04, v);
            // Elongated lower lobe around v ~ 0.28 to support swallowtail & ocelli
            const tailBump = Math.exp(-Math.pow((v - 0.26) / 0.16, 2.0)) * 0.16;
            const spanProfile = 0.56 + 0.22 * Math.sin(v * Math.PI) + tailBump;

            for (let iu = 0; iu <= uSteps; iu++) {
              const u = iu / uSteps;
              const r = u * spanProfile;

              const x = side * (0.028 + r * Math.cos(theta) * 0.86);
              const z = -0.02 + r * Math.sin(theta) * 0.88;
              // Slightly beneath forewing at the overlap to prevent z-fighting
              const y = -0.005 + Math.sin(u * Math.PI) * 0.032;

              positions.push(x, y, z);
              uvs.push(u, v);
              wingSides.push(side);
              wingRoles.push(2.0);
              vertexCount++;
            }
          }

          for (let iv = 0; iv < vSteps; iv++) {
            for (let iu = 0; iu < uSteps; iu++) {
              const i0 = baseIdx + iv * (uSteps + 1) + iu;
              const i1 = i0 + 1;
              const i2 = baseIdx + (iv + 1) * (uSteps + 1) + iu;
              const i3 = i2 + 1;
              if (side > 0) {
                indices.push(i0, i1, i2, i1, i3, i2);
              } else {
                indices.push(i0, i2, i1, i1, i2, i3);
              }
            }
          }
        };

        addForewing(-1.0);
        addForewing(1.0);
        addHindwing(-1.0);
        addHindwing(1.0);

        // 3. Tapered Low-Poly Body (Head + Thorax + Segmented Abdomen, aWingRole = 0.0)
        // Profile rings along Z from tail (-0.46) to head (+0.34)
        const bodyRings = [
          { z: -0.46, rx: 0.008, ry: 0.008, y: -0.010 }, // Tail tip
          { z: -0.34, rx: 0.030, ry: 0.028, y: -0.004 }, // Rear abdomen
          { z: -0.16, rx: 0.036, ry: 0.034, y:  0.002 }, // Mid abdomen
          { z: -0.02, rx: 0.028, ry: 0.028, y:  0.008 }, // Waist (petiole)
          { z:  0.10, rx: 0.048, ry: 0.046, y:  0.016 }, // Plump thorax
          { z:  0.22, rx: 0.032, ry: 0.032, y:  0.020 }, // Neck
          { z:  0.30, rx: 0.040, ry: 0.038, y:  0.026 }, // Head
          { z:  0.35, rx: 0.006, ry: 0.006, y:  0.026 }  // Head front tip
        ];
        const radialSegs = 6;
        const bodyBaseIdx = vertexCount;

        for (let r = 0; r < bodyRings.length; r++) {
          const ring = bodyRings[r];
          const vNorm = r / (bodyRings.length - 1);
          for (let s = 0; s <= radialSegs; s++) {
            const phi = (s / radialSegs) * Math.PI * 2;
            const x = Math.cos(phi) * ring.rx;
            const y = ring.y + Math.sin(phi) * ring.ry;
            positions.push(x, y, ring.z);
            uvs.push(0.5, vNorm);
            wingSides.push(0.0);
            wingRoles.push(0.0);
            vertexCount++;
          }
        }

        for (let r = 0; r < bodyRings.length - 1; r++) {
          for (let s = 0; s < radialSegs; s++) {
            const i0 = bodyBaseIdx + r * (radialSegs + 1) + s;
            const i1 = i0 + 1;
            const i2 = bodyBaseIdx + (r + 1) * (radialSegs + 1) + s;
            const i3 = i2 + 1;
            indices.push(i0, i1, i2, i1, i3, i2);
          }
        }

        // 4. Delicate V-Shaped Curved Antennae with Clubbed Tips (aWingRole = 0.0)
        const addAntenna = (side) => {
          const aBase = vertexCount;
          const segs = 4;
          for (let i = 0; i <= segs; i++) {
            const t = i / segs;
            // Sweeps forward (+z), upward (+y), and outward (side * x) with a graceful curl
            const ax = side * (0.018 + Math.pow(t, 1.3) * 0.16);
            const ay = 0.042 + Math.sin(t * Math.PI * 0.65) * 0.11;
            const az = 0.31 + t * 0.25;
            // Clubbed tip at t = 1.0
            const halfWidth = (t > 0.75 ? 0.012 : 0.005) * side;

            positions.push(ax - halfWidth, ay, az);
            uvs.push(0.0, 1.0);
            wingSides.push(0.0);
            wingRoles.push(0.0);

            positions.push(ax + halfWidth, ay + 0.006, az);
            uvs.push(0.0, 1.0);
            wingSides.push(0.0);
            wingRoles.push(0.0);
            vertexCount += 2;
          }
          for (let i = 0; i < segs; i++) {
            const j = aBase + i * 2;
            indices.push(j, j + 1, j + 2, j + 1, j + 3, j + 2);
          }
        };

        addAntenna(-1.0);
        addAntenna(1.0);

        const geo = new THREE.BufferGeometry();
        geo.setIndex(indices);
        geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
        geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
        geo.setAttribute('aWingSide', new THREE.Float32BufferAttribute(wingSides, 1));
        geo.setAttribute('aWingRole', new THREE.Float32BufferAttribute(wingRoles, 1));
        geo.computeVertexNormals();
        return geo;
      }

      /**
       * Builds a cute, chubby rounded bee geometry + two tiny semi-transparent wings
       * in a SINGLE BufferGeometry:
       * - `aPart = 0.0`: Rounded striped bumblebee body
       * - `aPart = -1.0`: Left teardrop wing
       * - `aPart = +1.0`: Right teardrop wing
       */
      static createBeeGeometry() {
        const positions = [];
        const normals = [];
        const uvs = [];
        const partAttr = [];
        const indices = [];
        let vertexCount = 0;

        // 1. Chubby low-poly ellipsoid body (8 radial segments x 6 rings)
        const radialSegs = 8;
        const heightSegs = 6;
        const rx = 0.19, ry = 0.18, rz = 0.25;

        for (let y = 0; y <= heightSegs; y++) {
          const v = y / heightSegs;
          const theta = v * Math.PI;
          const sinTheta = Math.sin(theta);
          const cosTheta = Math.cos(theta);

          for (let x = 0; x <= radialSegs; x++) {
            const u = x / radialSegs;
            const phi = u * Math.PI * 2;
            const nx = Math.cos(phi) * sinTheta;
            const ny = Math.sin(phi) * sinTheta;
            const nz = cosTheta;

            // Slightly plumper rear abdomen
            const plump = 1.0 - 0.08 * nz;
            positions.push(nx * rx * plump, ny * ry * plump, nz * rz);
            normals.push(nx, ny, nz);
            uvs.push(u, v);
            partAttr.push(0.0); // 0.0 = Body
            vertexCount++;
          }
        }

        for (let y = 0; y < heightSegs; y++) {
          for (let x = 0; x < radialSegs; x++) {
            const i0 = y * (radialSegs + 1) + x;
            const i1 = i0 + 1;
            const i2 = (y + 1) * (radialSegs + 1) + x;
            const i3 = i2 + 1;
            indices.push(i0, i1, i2, i1, i3, i2);
          }
        }

        // 2. Two cute teardrop wings mounted on the top thorax (y = 0.16, z = 0.03)
        const addBeeWing = (side) => {
          const baseIdx = vertexCount;
          const hingeX = side * 0.06;
          const hingeY = 0.165;
          const hingeZ = 0.04;
          const wingW = side * 0.30;
          const wingL = 0.22;

          // Quad for wing so fragment shader can cut a smooth teardrop
          const wingPts = [
            [hingeX,         hingeY,        hingeZ + wingL * 0.35, 0.0, 1.0],
            [hingeX + wingW, hingeY + 0.03, hingeZ + wingL * 0.45, 1.0, 1.0],
            [hingeX,         hingeY,        hingeZ - wingL * 0.65, 0.0, 0.0],
            [hingeX + wingW, hingeY + 0.03, hingeZ - wingL * 0.55, 1.0, 0.0]
          ];

          for (const p of wingPts) {
            positions.push(p[0], p[1], p[2]);
            normals.push(0, 1, 0);
            uvs.push(p[3], p[4]);
            partAttr.push(side); // -1.0 or +1.0 = Wing
            vertexCount++;
          }

          indices.push(baseIdx, baseIdx + 1, baseIdx + 2, baseIdx + 1, baseIdx + 3, baseIdx + 2);
        };

        addBeeWing(-1.0);
        addBeeWing(1.0);

        const geo = new THREE.BufferGeometry();
        geo.setIndex(indices);
        geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
        geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
        geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
        geo.setAttribute('aPart', new THREE.Float32BufferAttribute(partAttr, 1));
        return geo;
      }
    }

    /**
     * ============================================================================
     * 2. CUSTOM GLSL SHADERS (STYLIZED STORYBOOK MATERIALS)
     * ============================================================================
     */
    const ButterflyShader = {
      vertexShader: `
        attribute float aWingSide; // -1.0 = left, +1.0 = right, 0.0 = body/antennae
        attribute float aWingRole; // 0.0 = body/antennae, 1.0 = forewing, 2.0 = hindwing
        attribute vec3 aColorPrimary;
        attribute vec3 aColorSecondary;
        // aPhase: x = accumulated wingPhase, y = flapAmplitude (1.0=flap, 0.06=glide, 0.10=perch),
        //         z = baseDihedral (0.12=flap, 0.36=glide V-pose, 1.22=perched folded), w = patternId (0..3)
        attribute vec4 aPhase;

        uniform float uTime;
        uniform float uAnimationIntensity;
        uniform float uGlobalSize;

        varying vec2 vUv;
        varying float vWingRole;
        varying vec3 vColorPrimary;
        varying vec3 vColorSecondary;
        varying float vPatternId;
        varying vec3 vWorldNormal;
        varying vec3 vViewDir;

        void main() {
          vUv = uv;
          vWingRole = aWingRole;
          vColorPrimary = aColorPrimary;
          vColorSecondary = aColorSecondary;
          vPatternId = aPhase.w;

          vec3 pos = position;
          vec3 norm = normal;

          float wingPhase = aPhase.x;
          float flapAmp = aPhase.y;
          float baseDihedral = aPhase.z;

          // Asymmetric upstroke/downstroke wave at the thorax root
          float rootSin = sin(wingPhase);
          float rootWave = rootSin + 0.22 * sin(2.0 * wingPhase - 0.55);

          if (aWingRole > 0.5) {
            float side = aWingSide;
            // Subtle aerodynamic phase lag: forewing leads hindwing, leading edge leads trailing margin
            float roleLag = (aWingRole > 1.5) ? 0.26 : 0.0;
            float chordLag = (1.0 - uv.y) * 0.22 + uv.x * 0.14;
            float localPhase = wingPhase - (roleLag + chordLag) * flapAmp;

            float s1 = sin(localPhase);
            // Brisk, powerful downstroke & graceful sweeping recovery upstroke
            float asymStroke = s1 + 0.22 * sin(2.0 * localPhase - 0.55);

            float flapAngle = baseDihedral + asymStroke * 0.88 * flapAmp;

            // Dynamic spanwise arch/camber wave during stroke
            pos.y += sin(uv.x * 3.14159) * (-asymStroke * 0.045 * flapAmp);

            // Rotate wing smoothly around the thorax hinge (x = side * 0.028, y = 0.01)
            vec2 hinge = vec2(side * 0.028, 0.01);
            vec2 relXY = pos.xy - hinge;

            float c = cos(flapAngle);
            float s = sin(flapAngle) * side;

            pos.x = hinge.x + relXY.x * c - relXY.y * s;
            pos.y = hinge.y + relXY.x * s + relXY.y * c;

            vec2 rotNormXY = vec2(
              norm.x * c - norm.y * s,
              norm.x * s + norm.y * c
            );
            norm.xy = rotNormXY;
          }

          pos *= uGlobalSize;

          // Authentic vertical body counter-bobbing synchronized with each wing downstroke
          pos.y += (-rootWave * 0.068 * flapAmp) * uGlobalSize;

          vec4 worldPosition = modelMatrix * instanceMatrix * vec4(pos, 1.0);
          vWorldNormal = normalize(mat3(modelMatrix * instanceMatrix) * norm);
          vViewDir = normalize(cameraPosition - worldPosition.xyz);
          gl_Position = projectionMatrix * viewMatrix * worldPosition;
        }
      `,
      fragmentShader: `
        uniform float uSunIntensity;
        varying vec2 vUv;
        varying float vWingRole;
        varying vec3 vColorPrimary;
        varying vec3 vColorSecondary;
        varying float vPatternId;
        varying vec3 vWorldNormal;
        varying vec3 vViewDir;

        void main() {
          // 1. Sculpted Body & Clubbed Antennae Rendering
          if (vWingRole < 0.5) {
            vec3 charcoal = vec3(0.14, 0.11, 0.13);
            // Subtle warm segmentation bands along abdomen
            float segBand = smoothstep(0.3, 0.7, sin(vUv.y * 38.0)) * 0.06;
            vec3 bodyCol = (charcoal + segBand) * (0.62 + 0.38 * uSunIntensity);
            gl_FragColor = vec4(bodyCol, 1.0);
            return;
          }

          // 2. Organic Hand-Illustrated Wing Silhouette Cutout in (u, v) Fan Space
          // u: 0 (hinge) -> 1 (outer margin), v: 0 (posterior/inner edge) -> 1 (anterior/leading edge)
          float u = vUv.x;
          float v = vUv.y;

          // Round the leading & trailing corners near the outer tip
          float cornerRound = pow(clamp(1.0 - pow(abs(v - 0.52) * 1.96, 3.2), 0.0, 1.0), 0.28);
          float edgeU = 0.88 * cornerRound + 0.06;

          if (vWingRole > 1.5) {
            // Hindwing: scalloped waves + swallowtail tail extension at v ~ 0.26
            float hasTail = (vPatternId > 1.5) ? 1.0 : 0.35;
            float tailPeak = exp(-pow((v - 0.26) / 0.085, 2.0)) * 0.11 * hasTail;
            float scallop = sin(v * 34.0) * 0.022 * smoothstep(0.1, 0.9, v);
            edgeU = 0.85 * cornerRound + tailPeak + scallop + 0.04;
          } else {
            // Forewing: swept apex with delicate outer margin scalloping
            float scallop = sin(v * 38.0) * 0.014 * smoothstep(0.08, 0.88, v);
            edgeU = 0.90 * cornerRound + scallop + 0.04;
          }

          // Clean alpha-cutout along outer margin and soft taper at trailing/leading edges
          if (u > edgeU || v < 0.015 || v > 0.985) discard;

          // Normalized radial position from wing base (0.0) to outer scalloped edge (1.0)
          float rNorm = clamp(u / edgeU, 0.0, 1.0);
          float distToMargin = edgeU - u;

          // Common Venation Structure: central discal cell + branching radial veins
          float veinFreq = (vWingRole < 1.5) ? 22.0 : 18.0;
          float radialVein = smoothstep(0.86, 0.98, cos(v * veinFreq)) * smoothstep(0.12, 0.92, rNorm);
          float cellCross = smoothstep(0.022, 0.004, abs(rNorm - 0.44)) * step(0.25, v) * step(v, 0.78);
          float veins = clamp(radialVein + cellCross * 0.85, 0.0, 1.0);

          vec3 darkInk = vec3(0.13, 0.10, 0.12);
          vec3 creamPearl = vec3(0.99, 0.97, 0.91);
          vec3 wingCol = vColorPrimary;

          // ==================================================================
          // 4 DISTINCT ILLUSTRATED WING PATTERN ARCHETYPES
          // ==================================================================
          if (vPatternId < 0.5) {
            // ARCHETYPE 0: MONARCH / MARIGOLD
            // Rich warm base gradient + pale sub-apical forewing windows + pearl-dotted dark border
            wingCol = mix(vColorPrimary, vColorSecondary, smoothstep(0.15, 0.78, rNorm));

            // Warm cream sub-apical patches near forewing apex
            if (vWingRole < 1.5) {
              float apexWindow = smoothstep(0.52, 0.68, v) * smoothstep(0.92, 0.76, v)
                               * smoothstep(0.55, 0.65, rNorm) * smoothstep(0.86, 0.76, rNorm);
              wingCol = mix(wingCol, creamPearl, apexWindow * 0.85);
            }

            // Bold dark venation
            wingCol = mix(wingCol, darkInk, veins * 0.78);

            // Charcoal scalloped outer border
            float borderMask = smoothstep(0.76, 0.82, rNorm);
            wingCol = mix(wingCol, darkInk, borderMask);

            // Double row of cream pearl dots inside the dark margin
            float dotV = abs(fract(v * 7.0) - 0.5);
            float dot1 = smoothstep(0.22, 0.12, length(vec2((rNorm - 0.86) * 3.8, dotV)));
            float dot2 = smoothstep(0.18, 0.09, length(vec2((rNorm - 0.93) * 4.2, abs(fract(v * 7.0 + 0.5) - 0.5))));
            wingCol = mix(wingCol, creamPearl, clamp(dot1 + dot2, 0.0, 1.0) * borderMask);

          } else if (vPatternId < 1.5) {
            // ARCHETYPE 1: MORPHO AZURE
            // Deep velvet base -> electric iridescent azure -> dark border with crisp white marginal flecks
            float irid = pow(1.0 - abs(dot(vWorldNormal, vViewDir)), 1.4);
            vec3 iridTint = mix(vColorPrimary, vColorSecondary * 1.25, clamp(rNorm * 0.7 + irid * 0.55, 0.0, 1.0));
            // Velvet basal shading near body hinge
            wingCol = mix(vec3(0.09, 0.12, 0.26), iridTint, smoothstep(0.08, 0.32, rNorm));

            // Subtle dark veins
            wingCol = mix(wingCol, darkInk, veins * 0.35);

            // Sub-marginal pale chevron band
            float chev = smoothstep(0.03, 0.008, abs(rNorm - 0.74 + abs(fract(v * 6.0) - 0.5) * 0.05));
            wingCol = mix(wingCol, creamPearl, chev * 0.45);

            // Dark velvet scalloped outer border + white marginal flecks
            float borderMask = smoothstep(0.78, 0.84, rNorm);
            wingCol = mix(wingCol, darkInk, borderMask);
            float fleck = smoothstep(0.18, 0.08, length(vec2((rNorm - 0.90) * 4.5, abs(fract(v * 8.0) - 0.5))));
            wingCol = mix(wingCol, vec3(0.96, 0.99, 1.0), fleck * borderMask);

          } else if (vPatternId < 2.5) {
            // ARCHETYPE 2: SAKURA SWALLOWTAIL
            // Soft cream-blush inner wing -> rose petals -> dual hindwing eye-spots (ocelli)
            wingCol = mix(creamPearl, vColorPrimary, smoothstep(0.18, 0.75, rNorm));
            wingCol = mix(wingCol, vColorSecondary, smoothstep(0.55, 0.88, rNorm) * 0.65);

            // Delicate rose-charcoal veins
            wingCol = mix(wingCol, darkInk, veins * 0.25);

            if (vWingRole < 1.5) {
              // Forewing charcoal costal bars & dark swept apex
              float costalBars = smoothstep(0.75, 0.88, v) * smoothstep(0.3, 0.7, sin(rNorm * 28.0)) * (1.0 - rNorm);
              float darkApex = smoothstep(0.72, 0.88, rNorm) * smoothstep(0.45, 0.85, v);
              wingCol = mix(wingCol, darkInk, clamp(costalBars * 0.65 + darkApex * 0.85, 0.0, 1.0));
            } else {
              // Hindwing dual decorative eye-spots (ocelli)
              vec2 oc1 = vec2(0.62, 0.34);
              vec2 oc2 = vec2(0.58, 0.68);
              float d1 = length((vec2(rNorm, v) - oc1) * vec2(1.2, 1.0));
              float d2 = length((vec2(rNorm, v) - oc2) * vec2(1.3, 1.0));
              float d = min(d1, d2);

              float outerRing = smoothstep(0.13, 0.105, d);
              float irisRing  = smoothstep(0.105, 0.085, d);
              float pupilCore = smoothstep(0.068, 0.050, d);
              float glint     = smoothstep(0.026, 0.012, length(vec2(rNorm, v) - (d1 < d2 ? oc1 : oc2) - vec2(0.02, 0.02)));

              wingCol = mix(wingCol, darkInk, outerRing);
              wingCol = mix(wingCol, vColorSecondary * 1.15, irisRing);
              wingCol = mix(wingCol, vec3(0.08, 0.09, 0.20), pupilCore);
              wingCol = mix(wingCol, vec3(1.0), glint);
            }

            // Thin crisp dark scalloped rim
            float borderMask = smoothstep(0.84, 0.90, rNorm);
            wingCol = mix(wingCol, darkInk, borderMask);

          } else {
            // ARCHETYPE 3: SUNBURST TIGER SWALLOWTAIL
            // Warm butter-yellow core + coral-orange band + tiger stripes + hindwing eye-spot
            wingCol = mix(vColorSecondary, vColorPrimary, smoothstep(0.42, 0.78, rNorm));

            // Tiger stripes across anterior wing cell
            float tigerStripe = smoothstep(0.55, 0.82, sin(rNorm * 26.0))
                              * smoothstep(0.28, 0.65, v)
                              * smoothstep(0.75, 0.55, rNorm);
            wingCol = mix(wingCol, darkInk, tigerStripe * 0.75 + veins * 0.32);

            // Classic hindwing tail eye-spot
            if (vWingRole > 1.5) {
              vec2 oc = vec2(0.66, 0.28);
              float d = length((vec2(rNorm, v) - oc) * vec2(1.2, 1.0));
              wingCol = mix(wingCol, darkInk, smoothstep(0.12, 0.095, d));
              wingCol = mix(wingCol, vec3(0.92, 0.25, 0.32), smoothstep(0.095, 0.075, d));
              wingCol = mix(wingCol, vec3(0.08, 0.10, 0.22), smoothstep(0.06, 0.042, d));
              wingCol = mix(wingCol, creamPearl, smoothstep(0.022, 0.01, length(vec2(rNorm, v) - oc - vec2(0.018, 0.018))));
            }

            // Dark scalloped margin with bright yellow lunules (crescent spots)
            float borderMask = smoothstep(0.78, 0.84, rNorm);
            wingCol = mix(wingCol, darkInk, borderMask);
            float lunule = smoothstep(0.19, 0.10, length(vec2((rNorm - 0.89) * 4.2, abs(fract(v * 6.0) - 0.5))));
            wingCol = mix(wingCol, creamPearl, lunule * borderMask);
          }

          // Subtle root vignette where wing meets the thorax
          wingCol *= smoothstep(0.0, 0.14, rNorm) * 0.24 + 0.76;

          // Storybook lighting + warm backlit vellum translucency
          vec3 sunDir = normalize(vec3(0.45, 0.82, 0.35));
          float ndl = abs(dot(vWorldNormal, sunDir));
          float backlit = pow(clamp(1.0 - abs(dot(vWorldNormal, vViewDir)), 0.0, 1.0), 1.6) * 0.22;
          float hemi = 0.55 + 0.45 * abs(vWorldNormal.y);
          float lightFactor = mix(0.48, 1.06, uSunIntensity) * (0.78 + 0.24 * hemi + 0.15 * ndl + backlit);

          gl_FragColor = vec4(wingCol * lightFactor, 1.0);
        }
      `
    };

    const BeeShader = {
      vertexShader: `
        attribute float aPart; // 0.0 = body, -1.0 = left wing, +1.0 = right wing
        attribute vec3 aBeeColor;
        attribute vec4 aBeeData; // x: phaseOffset, y: buzzSpeed, z: scaleVar, w: stripeOffset

        uniform float uTime;
        uniform float uAnimationIntensity;
        uniform float uGlobalSize;

        varying float vPart;
        varying vec2 vUv;
        varying vec3 vLocalPos;
        varying vec3 vWorldNormal;
        varying vec3 vBeeColor;

        void main() {
          vPart = aPart;
          vUv = uv;
          vLocalPos = position;
          vBeeColor = aBeeColor;

          float scale = uGlobalSize * aBeeData.z;
          vec3 pos = position;
          vec3 norm = normal;

          // High-frequency wing buzz around the thorax hinge
          if (abs(aPart) > 0.5) {
            float side = sign(aPart);
            vec3 hinge = vec3(side * 0.06, 0.165, 0.04);
            vec3 rel = pos - hinge;

            float buzzPhase = uTime * aBeeData.y * uAnimationIntensity + aBeeData.x;
            float flap = sin(buzzPhase) * 0.75 + 0.35;
            float c = cos(flap);
            float s = sin(flap) * side;

            vec3 rotRel = vec3(
              rel.x * c - rel.y * s,
              rel.x * s + rel.y * c,
              rel.z - sin(buzzPhase) * 0.04
            );
            pos = hinge + rotRel;
          }

          pos *= scale;
          // Rapid subtle hover hum
          pos.y += sin(uTime * 16.0 * uAnimationIntensity + aBeeData.x) * 0.018 * scale;

          vec4 worldPosition = modelMatrix * instanceMatrix * vec4(pos, 1.0);
          vWorldNormal = normalize(mat3(modelMatrix * instanceMatrix) * norm);
          gl_Position = projectionMatrix * viewMatrix * worldPosition;
        }
      `,
      fragmentShader: `
        uniform float uSunIntensity;
        varying float vPart;
        varying vec2 vUv;
        varying vec3 vLocalPos;
        varying vec3 vWorldNormal;
        varying vec3 vBeeColor;

        void main() {
          // 1. Semi-transparent Teardrop Wings
          if (abs(vPart) > 0.5) {
            // Shape teardrop from UV (u=0 at hinge, u=1 at tip)
            float u = vUv.x;
            float v = vUv.y;
            float widthAtU = sin(pow(u, 0.65) * 3.14159);
            float distY = abs(v - 0.5) * 2.0;
            if (distY > widthAtU) discard;

            float edge = smoothstep(widthAtU * 0.7, widthAtU, distY);
            vec3 wingCol = mix(vec3(0.95, 0.98, 1.0), vec3(0.78, 0.88, 0.98), edge);
            float light = mix(0.55, 1.0, uSunIntensity);
            gl_FragColor = vec4(wingCol * light, 0.68);
            return;
          }

          // 2. Cute Rounded Striped Bee Body
          // Normalized Z from -1 (tail) to +1 (head)
          float zn = clamp(vLocalPos.z / 0.25, -1.0, 1.0);

          // Espresso brown & warm honey gold stripes
          vec3 espresso = vec3(0.16, 0.11, 0.09);
          vec3 honey = vBeeColor;

          // Head at front (zn > 0.52), stinger tip at back (zn < -0.68), 3 stripes in middle
          float stripeWave = sin(zn * 15.5);
          float isYellow = smoothstep(-0.15, 0.15, stripeWave);
          isYellow *= step(zn, 0.52) * step(-0.68, zn);

          vec3 bodyCol = mix(espresso, honey, isYellow);

          // Soft storybook shading + warm fuzzy rim light
          vec3 lightDir = normalize(vec3(0.4, 0.85, 0.3));
          float ndl = dot(vWorldNormal, lightDir) * 0.5 + 0.5;
          float rim = pow(1.0 - abs(vWorldNormal.y), 2.0) * 0.22;

          float ambient = mix(0.42, 0.95, uSunIntensity);
          vec3 finalCol = bodyCol * (ambient * (0.65 + 0.45 * ndl)) + vec3(1.0, 0.9, 0.6) * rim * uSunIntensity;

          gl_FragColor = vec4(finalCol, 1.0);
        }
      `
    };

    const FireflyShader = {
      vertexShader: `
        attribute vec4 aPhase; // x: phaseOffset, y: blinkSpeed, z: sizeMult, w: brightnessBoost
        attribute vec3 aColor;

        uniform float uTime;
        uniform float uAnimationIntensity;
        uniform float uGlobalSize;
        uniform float uNightFactor; // 0.35 in daylight, 1.0 at dusk/night
        uniform float uPixelRatio;

        varying vec3 vColor;
        varying float vPulse;

        void main() {
          vColor = aColor;

          // Organic intermittent blinking: smooth swell with quiet intervals
          float t = uTime * aPhase.y * uAnimationIntensity + aPhase.x;
          float primaryWave = sin(t) * 0.5 + 0.5;
          float secondaryGate = sin(t * 0.37 + aPhase.x * 2.1) * 0.5 + 0.5;
          float pulse = pow(primaryWave, 3.2) * smoothstep(0.18, 0.75, secondaryGate);

          // Keep a faint warm ember core so they remain readable even between blinks
          vPulse = mix(0.12, 1.0, pulse) * mix(0.55, 1.25, uNightFactor);

          vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mvPosition;

          // Distance-attenuated point size that swells gently with the glow pulse
          float baseSize = 28.0 * uGlobalSize * aPhase.z * (0.65 + 0.55 * vPulse);
          gl_PointSize = clamp(baseSize * uPixelRatio * (8.0 / -mvPosition.z), 4.0, 96.0);
        }
      `,
      fragmentShader: `
        varying vec3 vColor;
        varying float vPulse;

        void main() {
          vec2 uv = gl_PointCoord * 2.0 - 1.0;
          float r = length(uv);
          if (r > 1.0) discard;

          // Bright creamy core + soft yellow-green/amber radial halo
          float core = exp(-r * r * 11.0);
          float halo = exp(-r * r * 2.6) * (1.0 - r * r);

          vec3 col = mix(vColor, vec3(1.0, 0.99, 0.88), core * 0.85);
          float alpha = clamp((core * 1.1 + halo * 0.85) * vPulse, 0.0, 1.0);

          gl_FragColor = vec4(col, alpha);
        }
      `
    };


export { PALETTES, InsectGeometryBuilder, ButterflyShader, BeeShader, FireflyShader };
