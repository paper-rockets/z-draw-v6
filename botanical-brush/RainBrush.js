// RainBrush.js
// Procedural Rain and Rain Puddles brush for Three.js r0.187.
// Supports both 'toon' (default) and 'real' looks switched via uToon uniform on shared geometry.
// 3 instanced draw calls (puddles, splash crowns, falling rain streaks), no precision statements in shaders, and
// linear->sRGB output via #include <colorspace_fragment>.
// Owner 2026-11-30: the Toon puddles match the Toon Water brush (its colours, light net, lace and white rim).
import * as THREE from 'three';
import { TOON_WATER_PALETTES, WATER_NET_GLSL, waterClock, waterNetTexture } from './ToonWaterBrush.js';

// Which Toon Water colours each rain palette's toon puddles use.
const RAIN_WATER_LOOK = { summerShower: 'rainPuddle', springMist: 'ghibliPond', stormCloud: 'crystalSpring', goldenSunshower: 'summerStream' };

// ============================================================================
// PALETTES
// ============================================================================

// Streak colours were white / pale grey; the owner could not see the rain on a light background (2026-11-28), so they
// are rain-blue now, which reads on light and dark backgrounds.
export const RAIN_PALETTES = {
  summerShower: {
    name: 'Summer Shower',
    puddleDeep: '#3c8ec7',
    puddleBody: '#62b6e5',
    puddleRim: '#dff6ff',
    rippleColor: '#ffffff',
    streakToon: '#7fc4f2',
    streakReal: '#7d9db8'
  },
  springMist: {
    name: 'Spring Mist',
    puddleDeep: '#3594a6',
    puddleBody: '#5cc2cc',
    puddleRim: '#e0fbff',
    rippleColor: '#f7fdff',
    streakToon: '#7fd3d8',
    streakReal: '#7fa5ab'
  },
  stormCloud: {
    name: 'Storm Cloud',
    puddleDeep: '#345882',
    puddleBody: '#5885b3',
    puddleRim: '#cfe4f7',
    rippleColor: '#eef6ff',
    streakToon: '#7ea3d6',
    streakReal: '#6f87a1'
  },
  goldenSunshower: {
    name: 'Golden Sunshower',
    puddleDeep: '#458bb5',
    puddleBody: '#70b8db',
    puddleRim: '#fff7e3',
    rippleColor: '#fffdf2',
    streakToon: '#96cbe8',
    streakReal: '#93a6b0'
  }
};

export const RAIN_PALETTE_NAMES = Object.keys(RAIN_PALETTES);

// ============================================================================
// DETERMINISTIC RNG & CURVE SAMPLING
// ============================================================================

function createRng(seedInput) {
  let s = 2166136261 >>> 0;
  if (typeof seedInput === 'number' && Number.isFinite(seedInput)) {
    s = (Math.floor(seedInput * 1000003) ^ 0x9e3779b9) >>> 0;
  } else if (typeof seedInput === 'string') {
    for (let i = 0; i < seedInput.length; i++) {
      s = Math.imul(s ^ seedInput.charCodeAt(i), 16777619) >>> 0;
    }
  }
  if (s === 0) s = 1337;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function sampleCurve(points) {
  const valid = [];
  if (Array.isArray(points)) {
    for (let i = 0; i < points.length; i++) {
      const p = points[i];
      if (p && p.position) {
        valid.push({
          position: new THREE.Vector3(p.position.x, p.position.y, p.position.z),
          normal: new THREE.Vector3(p.normal?.x ?? 0, p.normal?.y ?? 1, p.normal?.z ?? 0).normalize()
        });
      } else if (p && typeof p.x === 'number') {
        valid.push({ position: new THREE.Vector3(p.x, p.y, p.z), normal: new THREE.Vector3(0, 1, 0) });
      }
    }
  }
  if (valid.length === 0) {
    valid.push({ position: new THREE.Vector3(0, 0, 0), normal: new THREE.Vector3(0, 1, 0) });
  }
  if (valid.length === 1) {
    const p0 = valid[0];
    const off = Math.abs(p0.normal.x) > 0.9 ? new THREE.Vector3(0, 0.05, 0) : new THREE.Vector3(0.05, 0, 0);
    valid.push({ position: p0.position.clone().add(off), normal: p0.normal.clone() });
  }

  const cum = [0];
  let totalLength = 0;
  for (let i = 1; i < valid.length; i++) {
    totalLength += valid[i].position.distanceTo(valid[i - 1].position);
    cum.push(totalLength);
  }
  totalLength = Math.max(0.0001, totalLength);

  return {
    totalLength,
    isPoint: totalLength < 0.06,
    sampleAt(u) {
      const target = THREE.MathUtils.clamp(u, 0, 1) * totalLength;
      let idx = 0;
      while (idx < cum.length - 2 && cum[idx + 1] < target) idx++;
      const d0 = cum[idx];
      const d1 = cum[idx + 1];
      const frac = d1 > d0 ? (target - d0) / (d1 - d0) : 0;
      const a = valid[idx];
      const b = valid[idx + 1];

      const position = new THREE.Vector3().lerpVectors(a.position, b.position, frac);
      const normal = new THREE.Vector3().lerpVectors(a.normal, b.normal, frac).normalize();
      const tangent = new THREE.Vector3().subVectors(b.position, a.position);
      if (tangent.lengthSq() < 1e-8) tangent.set(1, 0, 0);
      else tangent.normalize();

      const bitangent = new THREE.Vector3().crossVectors(normal, tangent);
      if (bitangent.lengthSq() < 1e-8) bitangent.set(0, 0, 1);
      else bitangent.normalize();
      tangent.crossVectors(bitangent, normal).normalize();

      return { position, normal, tangent, bitangent };
    }
  };
}

function resolvePalette(paletteOpt) {
  if (typeof paletteOpt === 'string') {
    if (RAIN_PALETTES[paletteOpt]) return RAIN_PALETTES[paletteOpt];
    const lower = paletteOpt.toLowerCase();
    for (const k of RAIN_PALETTE_NAMES) {
      if (RAIN_PALETTES[k].name.toLowerCase() === lower) return RAIN_PALETTES[k];
    }
  }
  if (typeof paletteOpt === 'number') {
    return RAIN_PALETTES[RAIN_PALETTE_NAMES[Math.abs(Math.floor(paletteOpt)) % RAIN_PALETTE_NAMES.length]];
  }
  return RAIN_PALETTES.summerShower;
}

function normalizeScale(options) {
  const raw = typeof options.size === 'number' && options.size > 0 ? options.size : 1.0;
  return raw < 0.25 ? raw / 0.05 : raw;
}

function getSharedUniforms(system) {
  const s = system?.sharedUniforms;
  return {
    uTime: waterClock, // keeps falling while the plants rest (owner 2026-11-30)
    uWindDir: s?.uWindDir ?? { value: new THREE.Vector3(0.94, 0.0, 0.34).normalize() },
    uWindStrength: s?.uWindStrength ?? { value: 0.45 },
    uSunDirection: s?.uSunDirection ?? { value: new THREE.Vector3(0.55, 0.85, 0.45).normalize() },
    uSunColor: s?.uSunColor ?? { value: new THREE.Color('#ffecd0') },
    uSkyColor: s?.uSkyColor ?? { value: new THREE.Color('#f0f6f2') },
    uGroundColor: s?.uGroundColor ?? { value: new THREE.Color('#80947b') },
    uLitTint: s?.uLitTint ?? { value: new THREE.Color(1, 1, 1) }
  };
}

// ============================================================================
// CACHED BASE GEOMETRIES (ZERO DEGENERATE TRIANGLES)
// ============================================================================

let _rainGeos = null;

function getRainGeometries() {
  if (_rainGeos) return _rainGeos;
  _rainGeos = {
    puddle: buildPuddleDiscGeometry(),      // 16 triangles
    splash: buildSplashCrownGeometry(),     // 21 triangles
    streak: buildRainStreakGeometry()       // 2 triangles
  };
  return _rainGeos;
}

/** 16-segment radial fan in XZ plane facing +Y (16 triangles, radius 1.12 so wavy edge never clips) */
function buildPuddleDiscGeometry() {
  const segs = 16;
  const radius = 1.12;
  const pos = [0, 0, 0];
  const norm = [0, 1, 0];
  const uv = [0.5, 0.5];
  const idx = [];

  for (let i = 0; i < segs; i++) {
    const a = (i / segs) * Math.PI * 2;
    const c = Math.cos(a);
    const s = Math.sin(a);
    pos.push(c * radius, 0, s * radius);
    norm.push(0, 1, 0);
    uv.push(0.5 + c * 0.5, 0.5 + s * 0.5);
  }

  // Counter-clockwise when viewed from +Y so geometric normals face +Y
  for (let i = 0; i < segs; i++) {
    const a = 1 + i;
    const b = 1 + ((i + 1) % segs);
    idx.push(0, b, a);
  }

  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(norm, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}

/** Tiny 5-prong flaring splash crown (15 tris) + central 3-sided rebound droplet (6 tris) = 21 tris */
function buildSplashCrownGeometry() {
  const pos = [];
  const uv = [];
  const part = [];
  const idx = [];

  const pushV = (x, y, z, u, v, pId) => {
    pos.push(x, y, z);
    uv.push(u, v);
    part.push(pId);
  };

  // 5 outward-flaring splash prongs arranged around a circle
  const prongs = 5;
  for (let i = 0; i < prongs; i++) {
    const a = (i / prongs) * Math.PI * 2;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const tx = -sa;
    const tz = ca;

    const r0 = 0.24;
    const r1 = 0.62;
    const r2 = 0.96;
    const hw0 = 0.16;
    const hw1 = 0.11;

    const base = pos.length / 3;
    pushV(ca * r0 - tx * hw0, 0.00, sa * r0 - tz * hw0, 0.0, 0.0, 0.0);
    pushV(ca * r0 + tx * hw0, 0.00, sa * r0 + tz * hw0, 1.0, 0.0, 0.0);
    pushV(ca * r1 - tx * hw1, 0.42, sa * r1 - tz * hw1, 0.1, 0.55, 0.0);
    pushV(ca * r1 + tx * hw1, 0.42, sa * r1 + tz * hw1, 0.9, 0.55, 0.0);
    pushV(ca * r2,            0.84, sa * r2,            0.5, 1.0, 0.0);

    idx.push(
      base + 0, base + 1, base + 3,
      base + 0, base + 3, base + 2,
      base + 2, base + 3, base + 4
    );
  }

  // Central rebound water droplet (3-sided bipyramid, 6 triangles, centered at y = 0.80)
  const dBase = pos.length / 3;
  const topIdx = dBase;
  const botIdx = dBase + 1;
  pushV(0, 1.04, 0, 0.5, 1.0, 1.0);
  pushV(0, 0.56, 0, 0.5, 0.0, 1.0);
  for (let k = 0; k < 3; k++) {
    const a = (k / 3) * Math.PI * 2 + 0.35;
    pushV(Math.cos(a) * 0.16, 0.80, Math.sin(a) * 0.16, k / 3, 0.5, 1.0);
  }
  for (let k = 0; k < 3; k++) {
    const e0 = dBase + 2 + k;
    const e1 = dBase + 2 + ((k + 1) % 3);
    idx.push(topIdx, e1, e0);
    idx.push(botIdx, e0, e1);
  }

  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('aSplashPart', new THREE.Float32BufferAttribute(part, 1));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** Unit billboard quad for one rain streak (2 triangles) */
function buildRainStreakGeometry() {
  const g = new THREE.BufferGeometry();
  g.setAttribute(
    'position',
    new THREE.Float32BufferAttribute([
      -0.5, 0.0, 0.0,
       0.5, 0.0, 0.0,
       0.5, 1.0, 0.0,
      -0.5, 1.0, 0.0
    ], 3)
  );
  g.setAttribute(
    'uv',
    new THREE.Float32BufferAttribute([
      0.0, 0.0,
      1.0, 0.0,
      1.0, 1.0,
      0.0, 1.0
    ], 2)
  );
  g.setIndex([0, 1, 2, 0, 2, 3]);
  return g;
}

// ============================================================================
// SHADER MATERIALS (SHARED UNIFORMS, uToon SWITCH, NO PRECISION LINES)
// ============================================================================

function createPuddleMaterial(shared, growthUniform, toonVal, pal) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: shared.uTime,
      uSunDirection: shared.uSunDirection,
      uSunColor: shared.uSunColor,
      uSkyColor: shared.uSkyColor,
      uGroundColor: shared.uGroundColor,
      uLitTint: shared.uLitTint,
      uGrowth: growthUniform,
      uToon: { value: toonVal },
      uPuddleDeep: { value: pal.puddleDeep.clone() },
      uPuddleBody: { value: pal.puddleBody.clone() },
      uPuddleRim: { value: pal.puddleRim.clone() },
      uRippleColor: { value: pal.rippleColor.clone() },
      uWaterShallow: { value: new THREE.Color(pal.water.shallow) },
      uWaterMid: { value: new THREE.Color(pal.water.mid) },
      uWaterDeep: { value: new THREE.Color(pal.water.deep) },
      uWaterFoam: { value: new THREE.Color(pal.water.foam) },
      tNet: { value: waterNetTexture() }
    },
    precision: 'highp', // both halves: the app draws in mediump, and the light net needs the finer numbers
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
      attribute vec4 aInstGrowth;   // x: startW, y: endW, z: seed, w: phaseBase
      attribute vec4 aPuddleShape;  // x: lobe2Amp, y: lobe3Amp, z: lobePhase, w: rippleRate
      attribute vec4 aDropA;        // xy: drop0 xz, zw: drop1 xz
      attribute vec4 aDropB;        // xy: drop2 xz, z: tintShift, w: unused

      uniform float uGrowth;

      varying vec2 vLocalXZ;
      varying vec4 vGrowthMeta;
      varying vec4 vShape;
      varying vec4 vDropA;
      varying vec4 vDropB;
      varying vec3 vWorldNormal;
      varying vec3 vWorldTangent;
      varying vec3 vWorldBitangent;
      varying vec3 vViewDir;
      varying float vGrow;
      varying float vRadius;

      vec3 safeNorm(vec3 v, vec3 fb) {
        float l = length(v);
        return l > 1e-5 ? v / l : fb;
      }

      vec3 transformNormalSafe(mat3 m, vec3 n) {
        vec3 c0 = cross(m[1], m[2]);
        vec3 c1 = cross(m[2], m[0]);
        vec3 c2 = cross(m[0], m[1]);
        float detSign = dot(m[0], c0) < 0.0 ? -1.0 : 1.0;
        vec3 res = (mat3(c0, c1, c2) * n) * detSign;
        return safeNorm(res, n);
      }

      void main() {
        float startW = aInstGrowth.x;
        float endW = max(startW + 0.001, aInstGrowth.y);
        float rawG = clamp((uGrowth - startW) / (endW - startW), 0.0, 1.0);
        float g = rawG * rawG * (3.0 - 2.0 * rawG);
        vGrow = g;

        if (g <= 0.001) {
          gl_Position = vec4(0.0, 0.0, 2.0, 1.0);
          return;
        }

        // Puddle spreads out smoothly from a small wet dot
        float spread = mix(0.06, 1.0, g);
        vec3 localP = vec3(position.x * spread, position.y, position.z * spread);
        vec4 worldPos = modelMatrix * (instanceMatrix * vec4(localP, 1.0));

        mat3 combinedMat = mat3(modelMatrix) * mat3(instanceMatrix);
        vec3 wN = transformNormalSafe(combinedMat, vec3(0.0, 1.0, 0.0));
        vec3 wT = safeNorm(combinedMat * vec3(1.0, 0.0, 0.0), vec3(1.0, 0.0, 0.0));
        vec3 wB = safeNorm(cross(wN, wT), vec3(0.0, 0.0, 1.0));

        vLocalXZ = position.xz;
        vRadius = length(instanceMatrix[0].xyz); // puddle size in metres
        vGrowthMeta = aInstGrowth;
        vShape = aPuddleShape;
        vDropA = aDropA;
        vDropB = aDropB;
        vWorldNormal = wN;
        vWorldTangent = wT;
        vWorldBitangent = wB;
        vViewDir = cameraPosition - worldPos.xyz;

        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uSunDirection;
      uniform vec3 uSunColor;
      uniform vec3 uSkyColor;
      uniform vec3 uGroundColor;
      uniform vec3 uLitTint;
      uniform float uToon;
      uniform vec3 uPuddleDeep;
      uniform vec3 uPuddleBody;
      uniform vec3 uPuddleRim;
      uniform vec3 uRippleColor;
      uniform vec3 uWaterShallow;
      uniform vec3 uWaterMid;
      uniform vec3 uWaterDeep;
      uniform vec3 uWaterFoam;

      varying vec2 vLocalXZ;
      varying vec4 vGrowthMeta;
      varying vec4 vShape;
      varying vec4 vDropA;
      varying vec4 vDropB;
      varying vec3 vWorldNormal;
      varying vec3 vWorldTangent;
      varying vec3 vWorldBitangent;
      varying vec3 vViewDir;
      varying float vGrow;
      varying float vRadius;

      ${WATER_NET_GLSL}

      void evalRipple(vec2 p, vec2 center, float phase, float rate, float edgeMask, float width, inout float maxRing, inout vec2 grad) {
        float cyc = fract(uTime * rate + phase);
        vec2 dp = p - center;
        float dist = length(dp);
        float ringR = 0.025 + cyc * 0.44;
        float fade = smoothstep(0.0, 0.08, cyc) * smoothstep(1.0, 0.60, cyc);

        float d1 = (dist - ringR) / width;
        float ring1 = exp(-d1 * d1);

        float ring2R = max(0.0, ringR - 0.11);
        float d2 = (dist - ring2R) / (width * 1.25);
        float ring2 = exp(-d2 * d2) * smoothstep(0.24, 0.42, cyc) * 0.45;

        float val = (ring1 + ring2) * fade * edgeMask;
        maxRing = max(maxRing, val);

        if (dist > 0.002) {
          float slope = (d1 * ring1 + d2 * ring2 * 0.5) * fade * edgeMask;
          grad += (dp / dist) * slope * 0.24;
        }
      }

      void main() {
        if (vGrow <= 0.001) discard;

        vec2 p = vLocalXZ;
        float ang = atan(p.y, p.x);
        float seed = vGrowthMeta.z;
        float bound = 0.76
          + vShape.x * cos(ang * 2.0 + vShape.z)
          + vShape.y * sin(ang * 3.0 - vShape.z * 1.35)
          + 0.045 * cos(ang * 5.0 + seed * 12.566);

        float r = length(p);
        float edgeDist = bound - r;
        if (edgeDist < -0.02) discard;

        float inside = uToon > 0.5
          ? smoothstep(-0.012, 0.024, edgeDist)
          : smoothstep(-0.016, 0.080, edgeDist);
        if (inside < 0.01) discard;

        float edgeMask = smoothstep(0.01, 0.10, edgeDist) * smoothstep(0.65, 1.0, vGrow);
        float rate = vShape.w;
        float ph0 = vGrowthMeta.w;
        float ringW = mix(0.036, 0.020, uToon);

        float rippleSum = 0.0;
        vec2 rippleGrad = vec2(0.0);
        evalRipple(p, vDropA.xy, ph0,          rate, edgeMask, ringW, rippleSum, rippleGrad);
        evalRipple(p, vDropA.zw, ph0 + 0.3333, rate, edgeMask, ringW, rippleSum, rippleGrad);
        evalRipple(p, vDropB.xy, ph0 + 0.6667, rate, edgeMask, ringW, rippleSum, rippleGrad);

        vec3 L = normalize(uSunDirection);
        vec3 V = normalize(vViewDir);
        vec3 col;
        float alpha;

        if (uToon > 0.5) {
          // Toon look, the same water as the Toon Water brush: painted depth colour, light net, lace foam and a
          // scalloped white rim, with this puddle's raindrop rings on top.
          float cell = clamp(vRadius * 0.45, 0.012, 0.16);
          vec2 local = p * vRadius + seed * 3.1; // metres
          float t = uTime * 1.6;
          vec2 pm = local - vec2(0.06, 0.02) * cell * t;
          float d = edgeDist * vRadius;

          float depth01 = clamp(edgeDist / 0.68 + (wNoise(pm / cell * 0.5) - 0.5) * 0.12, 0.0, 1.0);
          col = mix(uWaterShallow, uWaterMid, smoothstep(0.05, 0.45, depth01));
          col = mix(col, uWaterDeep, smoothstep(0.35, 1.0, depth01) * 0.55);

          float netK = mix(0.75, 0.42, depth01) * smoothstep(0.15, 0.6, wNoise(pm / cell * 0.45 + vec2(t * 0.06, 0.0)) * 0.7 + wNoise(pm / cell * 1.3) * 0.3);
          col = mix(col, mix(col, vec3(0.92, 1.0, 0.98), 0.8), lightNet(pm, cell, t, 0.085) * netK);

          float sd = d / (cell * 0.5);
          float bumps = scallop(local, cell * 0.4) + wNoise(local / cell * 1.1 + vec2(t * 0.15, 0.0)) * 0.5;
          float rim = 1.0 - aaStep((0.10 + 0.34 * bumps) * 0.55, sd);
          float pieces = smoothstep(0.3, 0.6, wNoise(local / cell * 0.7 + vec2(t * 0.05, 3.0)));
          float amt = 0.5 * (1.0 - smoothstep(0.1, 1.7, sd)) * mix(0.35, 1.0, pieces);
          vec4 laceN = netAt(pm, cell * 0.62, t * 0.5);
          float lace = foamLaceAt(laceN, 1.0, amt) * (1.0 - smoothstep(0.3, 0.7, fwidth(laceN.r)));
          col = mix(col, mix(mix(col, uWaterFoam, 0.82), uWaterFoam, smoothstep(0.3, 0.6, amt)), lace);
          col = mix(col, uWaterFoam, rim);

          // Crisp white expanding ripple rings
          float crispRing = smoothstep(0.26, 0.60, rippleSum);
          col = mix(col, uRippleColor, crispRing * 0.94);

          alpha = mix(0.72, 0.97, smoothstep(0.0, 0.4, depth01));
          alpha = inside * max(alpha, max(max(lace, rim), crispRing * 0.94)) * smoothstep(0.0, 0.25, vGrow);
        } else {
          // Real look: sky reflection with Fresnel, soft bright meniscus edge, softer glossy ripples
          vec3 N = normalize(vWorldNormal + vWorldTangent * rippleGrad.x + vWorldBitangent * rippleGrad.y);
          if (!gl_FrontFacing) N = -N;
          float ndv = clamp(abs(dot(N, V)), 0.0, 1.0);
          float fresnel = 0.04 + 0.96 * pow(1.0 - ndv, 4.0);

          // water tint from the palette: with only the near-white sky colour the puddles came out beige (2026-11-28)
          vec3 wetGround = mix(uGroundColor * vec3(0.36, 0.40, 0.44), uPuddleDeep * 0.75, 0.6);
          vec3 skyRefl = mix(uSkyColor * vec3(0.86, 0.93, 1.04), uPuddleBody, 0.5);
          col = mix(wetGround, skyRefl, clamp(0.34 + fresnel * 0.66, 0.0, 1.0));
          col *= 0.95 + 0.10 * vDropB.z;

          vec3 H = normalize(L + V);
          float spec = pow(max(dot(N, H), 0.0), 68.0) * 0.85;
          col += uSunColor * spec;

          float rimBand = smoothstep(0.0, 0.045, edgeDist) * (1.0 - smoothstep(0.055, 0.145, edgeDist));
          col = mix(col, mix(uSkyColor, uSunColor, 0.25) * 1.12, rimBand * 0.40);
          col = mix(col, mix(uSkyColor, vec3(1.0), 0.52), rippleSum * 0.56);

          col *= uLitTint;
          alpha = inside * clamp(0.46 + fresnel * 0.34 + rippleSum * 0.24 + rimBand * 0.15, 0.0, 0.90) * smoothstep(0.0, 0.25, vGrow);
        }

        gl_FragColor = vec4(col, alpha);
        #include <colorspace_fragment>
      }
    `
  });
}

function createSplashMaterial(shared, growthUniform, toonVal, pal) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: shared.uTime,
      uSunDirection: shared.uSunDirection,
      uSunColor: shared.uSunColor,
      uSkyColor: shared.uSkyColor,
      uLitTint: shared.uLitTint,
      uGrowth: growthUniform,
      uToon: { value: toonVal },
      uPuddleBody: { value: pal.puddleBody.clone() },
      uRippleColor: { value: pal.rippleColor.clone() }
    },
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
      attribute float aSplashPart; // 0: crown prong, 1: central rebound droplet
      attribute vec4 aInstGrowth;  // x: startW, y: endW, z: phase, w: rate

      uniform float uTime;
      uniform float uGrowth;

      varying vec3 vWorldNormal;
      varying vec3 vViewDir;
      varying float vUvY;
      varying float vAlpha;

      vec3 transformNormalSafe(mat3 m, vec3 n) {
        vec3 c0 = cross(m[1], m[2]);
        vec3 c1 = cross(m[2], m[0]);
        vec3 c2 = cross(m[0], m[1]);
        float detSign = dot(m[0], c0) < 0.0 ? -1.0 : 1.0;
        vec3 res = (mat3(c0, c1, c2) * n) * detSign;
        float len = length(res);
        return len > 1e-6 ? res / len : normalize(n);
      }

      void main() {
        float startW = aInstGrowth.x;
        float endW = max(startW + 0.001, aInstGrowth.y);
        float rawG = clamp((uGrowth - startW) / (endW - startW), 0.0, 1.0);
        float g = rawG * rawG * (3.0 - 2.0 * rawG);

        // Splash lasts 38% of the drop cycle; with 3 drops staggered by 1/3 cycle per puddle,
        // at least one crown is always mid-pop even when frozen at any instant.
        float cyc = fract(uTime * aInstGrowth.w + aInstGrowth.z);
        float s = cyc / 0.38;

        if (g <= 0.001 || s >= 1.0) {
          gl_Position = vec4(0.0, 0.0, 2.0, 1.0);
          vAlpha = 0.0;
          return;
        }

        vec3 localP;
        if (aSplashPart < 0.5) {
          // Flaring 5-prong splash crown pops up and opens outward
          float crownH = pow(max(0.0, sin(s * 3.14159)), 0.72);
          float crownR = 0.52 + 0.68 * smoothstep(0.0, 0.85, s);
          localP = vec3(position.x * crownR, position.y * crownH, position.z * crownR) * g;
          vAlpha = smoothstep(0.0, 0.12, s) * smoothstep(1.0, 0.65, s) * g;
        } else {
          // Tiny central rebound bead hops slightly after impact
          float ds = clamp((s - 0.12) / 0.88, 0.0, 1.0);
          float hop = sin(ds * 3.14159);
          float dSc = smoothstep(0.0, 0.18, ds) * smoothstep(1.0, 0.72, ds) * g;
          vec3 rel = position - vec3(0.0, 0.80, 0.0);
          localP = vec3(rel.x * dSc, rel.y * dSc + (0.24 + 0.92 * hop) * g, rel.z * dSc);
          vAlpha = dSc;
        }

        vec4 worldPos = modelMatrix * (instanceMatrix * vec4(localP, 1.0));
        mat3 combinedMat = mat3(modelMatrix) * mat3(instanceMatrix);
        vWorldNormal = transformNormalSafe(combinedMat, normal);
        vViewDir = cameraPosition - worldPos.xyz;
        vUvY = uv.y;

        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uSunDirection;
      uniform vec3 uSunColor;
      uniform vec3 uSkyColor;
      uniform vec3 uLitTint;
      uniform float uToon;
      uniform vec3 uPuddleBody;
      uniform vec3 uRippleColor;

      varying vec3 vWorldNormal;
      varying vec3 vViewDir;
      varying float vUvY;
      varying float vAlpha;

      void main() {
        if (vAlpha <= 0.01) discard;

        vec3 N = normalize(vWorldNormal);
        if (!gl_FrontFacing) N = -N;
        vec3 L = normalize(uSunDirection);
        vec3 V = normalize(vViewDir);

        vec3 col;
        float alpha;

        if (uToon > 0.5) {
          // Crisp 2-band cel splash crown: pale sky shadow to crisp white highlight
          float ndl = dot(N, L);
          float litBand = smoothstep(-0.10, 0.10, ndl);
          vec3 shadowCol = mix(uPuddleBody, uRippleColor, 0.52);
          col = mix(shadowCol, uRippleColor, max(litBand, smoothstep(0.45, 0.90, vUvY)));
          col *= mix(vec3(1.0), uSunColor * 1.04, 0.18) * uLitTint;
          alpha = vAlpha * 0.90;
        } else {
          // Soft translucent glossy water splash catching sky and sun glint
          vec3 H = normalize(L + V);
          float ndv = clamp(abs(dot(N, V)), 0.0, 1.0);
          float fresnel = 0.25 + 0.75 * pow(1.0 - ndv, 2.5);
          float spec = pow(max(dot(N, H), 0.0), 36.0) * 0.75;
          col = mix(uSkyColor * 0.95, vec3(1.0), 0.45 + 0.35 * vUvY) + uSunColor * spec;
          col *= uLitTint;
          alpha = vAlpha * (0.48 + 0.28 * fresnel);
        }

        gl_FragColor = vec4(col, alpha);
        #include <colorspace_fragment>
      }
    `
  });
}

function createRainStreakMaterial(shared, growthUniform, toonVal, pal) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: shared.uTime,
      uWindDir: shared.uWindDir,
      uWindStrength: shared.uWindStrength,
      uSunColor: shared.uSunColor,
      uSkyColor: shared.uSkyColor,
      uLitTint: shared.uLitTint,
      uGrowth: growthUniform,
      uToon: { value: toonVal },
      uStreakToon: { value: pal.streakToon.clone() },
      uStreakReal: { value: pal.streakReal.clone() }
    },
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
      attribute vec4 aRainMeta;  // x: phase, y: fallSpeed, z: fallHeight, w: streakLen
      attribute vec4 aRainStyle; // x: startW, y: endW, z: width, w: brightness

      uniform float uTime;
      uniform vec3 uWindDir;
      uniform float uWindStrength;
      uniform float uGrowth;
      uniform float uToon;

      varying vec2 vUv;
      varying float vAlpha;
      varying float vBright;

      vec3 safeNorm(vec3 v, vec3 fb) {
        float l = length(v);
        return l > 1e-5 ? v / l : fb;
      }

      void main() {
        float startW = aRainStyle.x;
        float endW = max(startW + 0.001, aRainStyle.y);
        float rawG = clamp((uGrowth - startW) / (endW - startW), 0.0, 1.0);
        float g = rawG * rawG * (3.0 - 2.0 * rawG);

        if (g <= 0.001) {
          gl_Position = vec4(0.0, 0.0, 2.0, 1.0);
          vAlpha = 0.0;
          return;
        }

        float phase = aRainMeta.x;
        float speed = aRainMeta.y;
        float fallHeight = aRainMeta.z;
        float streakLen = aRainMeta.w;

        // Independent loop per streak: 0 at top of shower, 1 at ground
        float cyc = fract(uTime * speed + phase);

        // Fade in cleanly at top and fade out just above ground
        float topFade = smoothstep(0.0, 0.14, cyc);
        float botFade = smoothstep(1.0, 0.88, cyc);
        vAlpha = topFade * botFade * g;
        vBright = aRainStyle.w;
        vUv = uv;

        if (vAlpha <= 0.005) {
          gl_Position = vec4(0.0, 0.0, 2.0, 1.0);
          return;
        }

        // Ground landing anchor and surface up direction from instanceMatrix
        vec3 worldBase = (modelMatrix * (instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0))).xyz;
        mat3 combinedMat = mat3(modelMatrix) * mat3(instanceMatrix);
        vec3 upDir = safeNorm(combinedMat * vec3(0.0, 1.0, 0.0), vec3(0.0, 1.0, 0.0));

        // Project wind perpendicular to surface up so streaks slant naturally along the breeze
        vec3 rawWind = length(uWindDir) > 0.001 ? normalize(uWindDir) : vec3(0.94, 0.0, 0.34);
        vec3 wDir = safeNorm(rawWind - upDir * dot(rawWind, upDir), vec3(1.0, 0.0, 0.0));
        float slant = clamp(uWindStrength, 0.0, 2.5) * 0.30;

        // Drop starts upwind at fallHeight and lands right on worldBase at cyc = 1
        vec3 axisVec = upDir - wDir * slant;
        vec3 streakUp = safeNorm(axisVec, upDir);
        vec3 dropHead = worldBase + axisVec * (fallHeight * (1.0 - cyc));
        vec3 spinePos = dropHead + streakUp * (position.y * streakLen);

        // Camera-facing cylindrical billboard around streakUp so streaks read from every angle
        vec3 toCam = cameraPosition - spinePos;
        vec3 side = safeNorm(cross(streakUp, toCam), vec3(1.0, 0.0, 0.0));

        // Real look uses thinner streaks than toon look
        float width = aRainStyle.z * mix(0.8, 1.0, uToon); // real was 0.58: too thin to see
        vec3 worldPos = spinePos + side * (position.x * width);

        gl_Position = projectionMatrix * viewMatrix * vec4(worldPos, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uSunColor;
      uniform vec3 uSkyColor;
      uniform vec3 uLitTint;
      uniform float uToon;
      uniform vec3 uStreakToon;
      uniform vec3 uStreakReal;

      varying vec2 vUv;
      varying float vAlpha;
      varying float vBright;

      void main() {
        if (vAlpha <= 0.005) discard;

        float across = abs(vUv.x * 2.0 - 1.0);
        float lenMask = smoothstep(0.0, 0.14, vUv.y) * smoothstep(1.0, 0.10, vUv.y);
        vec3 col;
        float alpha;

        if (uToon > 0.5) {
          // Clean crisp white anime rain streaks
          float edge = smoothstep(1.0, 0.45, across);
          col = mix(uStreakToon, uSunColor * 1.08, 0.10) * uLitTint;
          alpha = edge * lenMask * vAlpha * (0.80 + 0.18 * vBright);
        } else {
          // Thinner, greyer, softly feathered realistic rain streaks
          float edge = smoothstep(1.0, 0.15, across);
          col = mix(uStreakReal, uSkyColor, 0.12) * (0.88 + 0.18 * vBright) * uLitTint;
          alpha = edge * lenMask * vAlpha * (0.62 + 0.20 * vBright);
        }

        if (alpha < 0.01) discard;
        gl_FragColor = vec4(col, alpha);
        #include <colorspace_fragment>
      }
    `
  });
}

// ============================================================================
// INSTANCE BUCKETS & FINALIZER
// ============================================================================

class PuddleBucket {
  constructor() {
    this.matrices = [];
    this.growth = [];
    this.shape = [];
    this.dropA = [];
    this.dropB = [];
    this.count = 0;
  }

  add(mat, startW, endW, seed, phaseBase, lobe2, lobe3, lobePhase, rate, d0x, d0z, d1x, d1z, d2x, d2z, tintShift) {
    const e = mat.elements;
    for (let i = 0; i < 16; i++) this.matrices.push(e[i]);
    this.growth.push(startW, endW, seed, phaseBase);
    this.shape.push(lobe2, lobe3, lobePhase, rate);
    this.dropA.push(d0x, d0z, d1x, d1z);
    this.dropB.push(d2x, d2z, tintShift, 0);
    this.count++;
  }

  build(baseGeo, material) {
    if (this.count === 0) return null;
    const geo = baseGeo.clone();
    geo.setAttribute('aInstGrowth', new THREE.InstancedBufferAttribute(new Float32Array(this.growth), 4));
    geo.setAttribute('aPuddleShape', new THREE.InstancedBufferAttribute(new Float32Array(this.shape), 4));
    geo.setAttribute('aDropA', new THREE.InstancedBufferAttribute(new Float32Array(this.dropA), 4));
    geo.setAttribute('aDropB', new THREE.InstancedBufferAttribute(new Float32Array(this.dropB), 4));

    const mesh = new THREE.InstancedMesh(geo, material, this.count);
    mesh.instanceMatrix.array.set(this.matrices);
    mesh.instanceMatrix.needsUpdate = true;
    mesh.frustumCulled = false;
    return mesh;
  }
}

class SplashBucket {
  constructor() {
    this.matrices = [];
    this.growth = [];
    this.count = 0;
  }

  add(mat, startW, endW, phase, rate) {
    const e = mat.elements;
    for (let i = 0; i < 16; i++) this.matrices.push(e[i]);
    this.growth.push(startW, endW, phase, rate);
    this.count++;
  }

  build(baseGeo, material) {
    if (this.count === 0) return null;
    const geo = baseGeo.clone();
    geo.setAttribute('aInstGrowth', new THREE.InstancedBufferAttribute(new Float32Array(this.growth), 4));

    const mesh = new THREE.InstancedMesh(geo, material, this.count);
    mesh.instanceMatrix.array.set(this.matrices);
    mesh.instanceMatrix.needsUpdate = true;
    mesh.frustumCulled = false;
    return mesh;
  }
}

class StreakBucket {
  constructor() {
    this.matrices = [];
    this.meta = [];
    this.style = [];
    this.count = 0;
  }

  add(mat, phase, fallSpeed, fallHeight, streakLen, startW, endW, width, brightness) {
    const e = mat.elements;
    for (let i = 0; i < 16; i++) this.matrices.push(e[i]);
    this.meta.push(phase, fallSpeed, fallHeight, streakLen);
    this.style.push(startW, endW, width, brightness);
    this.count++;
  }

  build(baseGeo, material) {
    if (this.count === 0) return null;
    const geo = baseGeo.clone();
    geo.setAttribute('aRainMeta', new THREE.InstancedBufferAttribute(new Float32Array(this.meta), 4));
    geo.setAttribute('aRainStyle', new THREE.InstancedBufferAttribute(new Float32Array(this.style), 4));

    const mesh = new THREE.InstancedMesh(geo, material, this.count);
    mesh.instanceMatrix.array.set(this.matrices);
    mesh.instanceMatrix.needsUpdate = true;
    mesh.frustumCulled = false;
    return mesh;
  }
}

function finalizeRainStroke(system, type, seedNum, group, meshes, materials, uGrowth, options, speedBase = 0.65) {
  const id = options.id !== undefined ? options.id : THREE.MathUtils.generateUUID();
  const growthSpeed = THREE.MathUtils.clamp(options.growthSpeed ?? 1.0, 0.2, 2.5);

  const strokeRecord = {
    id,
    type,
    seed: seedNum,
    group,
    materials,
    meshes,
    uGrowth,
    growth: uGrowth.value,
    growthSpeed,
    isGrowing: uGrowth.value < 1.0,
    update(dt) {
      if (this.uGrowth.value < 1.0) {
        this.uGrowth.value = Math.min(1.0, this.uGrowth.value + dt * speedBase * this.growthSpeed);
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
      for (const m of meshes) m.geometry?.dispose();
      for (const mat of materials) mat.dispose();
    }
  };

  group.name = `botanical_stroke_${id}`;
  group.userData.strokeId = id;
  group.userData.strokeRecord = strokeRecord;
  group.userData.update = (dt) => strokeRecord.update(dt);
  group.userData.setGrowth = (v) => strokeRecord.setGrowth(v);

  if (system?.rootGroup) system.rootGroup.add(group);
  if (system?.strokes?.set) system.strokes.set(id, strokeRecord);

  return { group, strokeRecord };
}

// ============================================================================
// PUBLIC API — paintRain(system, points, options)
// ============================================================================

const _vUp = new THREE.Vector3(0, 1, 0);
const _m = new THREE.Matrix4();
const _mSplash = new THREE.Matrix4();
const _p = new THREE.Vector3();
const _pSplash = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _qYaw = new THREE.Quaternion();
const _s = new THREE.Vector3();
const _e = new THREE.Euler();

export function paintRain(system, points, options = {}) {
  const seedNum = typeof options.seed === 'number' && Number.isFinite(options.seed)
    ? Math.floor(options.seed)
    : Math.floor(Math.random() * 2147483647);
  const rng = createRng(seedNum);

  const palRaw = resolvePalette(options.palette);
  const hueShift = (rng() - 0.5) * 0.025;
  const pal = {
    puddleDeep: new THREE.Color(palRaw.puddleDeep).offsetHSL(hueShift, 0, 0),
    puddleBody: new THREE.Color(palRaw.puddleBody).offsetHSL(hueShift, 0, 0),
    puddleRim: new THREE.Color(palRaw.puddleRim),
    rippleColor: new THREE.Color(palRaw.rippleColor),
    streakToon: new THREE.Color(palRaw.streakToon),
    streakReal: new THREE.Color(palRaw.streakReal),
    water: TOON_WATER_PALETTES[RAIN_WATER_LOOK[RAIN_PALETTE_NAMES.find((k) => RAIN_PALETTES[k] === palRaw)] ?? 'rainPuddle']
  };

  const scaleMul = normalizeScale(options);
  const quality = system?.qualityScale ?? 1.0;
  const density = THREE.MathUtils.clamp((options.density ?? 1.0) * quality, 0.35, 2.0);
  const toonVal = options.look === 'real' ? 0.0 : 1.0;
  const showPuddles = options.puddles !== false;
  const showRain = options.rain !== false;

  const curve = sampleCurve(points);
  const geos = getRainGeometries();
  const shared = getSharedUniforms(system);
  const uGrowth = { value: THREE.MathUtils.clamp(options.initialGrowth ?? 0.0, 0, 1) };

  const puddles = new PuddleBucket();
  const splashes = new SplashBucket();
  const streaks = new StreakBucket();

  const bandHalfW = 0.25 * scaleMul; // 0.5 m wide rain band at size 1.0
  const rainHeight = 1.60 * scaleMul; // 1.6 m tall rain column at size 1.0

  // --------------------------------------------------------------------------
  // 1. PUDDLES + SYNCHRONIZED SPLASH CROWNS
  // --------------------------------------------------------------------------
  if (showPuddles) {
    const maxPuddles = quality < 0.9 ? 14 : 18;
    const targetPuddles = curve.isPoint
      ? 1
      : Math.max(2, Math.min(maxPuddles, Math.round((curve.totalLength / (0.34 * scaleMul)) * Math.sqrt(density))));

    const placed = [];

    for (let i = 0; i < targetPuddles; i++) {
      const u = curve.isPoint
        ? 0.5
        : THREE.MathUtils.clamp((i + 0.5 + (rng() - 0.5) * 0.22) / targetPuddles, 0.06, 0.94);
      const smp = curve.sampleAt(u);

      const side = (i % 2 === 0 ? 1 : -1) * (0.08 + rng() * 0.09) * scaleMul;
      const latOff = curve.isPoint ? 0 : side;
      _p.copy(smp.position)
        .addScaledVector(smp.bitangent, latOff)
        .addScaledVector(smp.normal, 0.0025 * scaleMul);

      let radius = (curve.isPoint ? 0.22 + rng() * 0.04 : 0.125 + rng() * 0.055) * scaleMul;

      // Enforce non-overlapping puddles (prevents stacked transparent layers)
      let fits = true;
      for (let j = 0; j < placed.length; j++) {
        const dist = _p.distanceTo(placed[j].pos);
        const maxR = dist / 0.94 - placed[j].r;
        if (maxR < radius) radius = maxR;
        if (radius < 0.085 * scaleMul) {
          fits = false;
          break;
        }
      }
      if (!fits) continue;
      placed.push({ pos: _p.clone(), r: radius });

      const yaw = rng() * Math.PI * 2;
      _q.setFromUnitVectors(_vUp, smp.normal);
      _qYaw.setFromEuler(_e.set(0, yaw, 0, 'YXZ'));
      _q.multiply(_qYaw);
      _s.set(radius, 1.0, radius);
      _m.compose(_p, _q, _s);

      const lobe2 = 0.07 + rng() * 0.07;
      const lobe3 = 0.04 + rng() * 0.05;
      const lobePhase = rng() * Math.PI * 2;
      const rate = 0.72 + rng() * 0.28;
      const phaseBase = rng();
      const puddleSeed = rng();
      const tintShift = rng();

      // Puddles grow first (spreading from small dots during uGrowth 0.0..0.58)
      const startW = (curve.isPoint ? 0.0 : u * 0.28);
      const endW = startW + 0.30;

      // Pick 3 drop impact points inside the puddle interior (radius <= 0.34, always inside bound >= 0.52)
      const drops = [];
      for (let k = 0; k < 3; k++) {
        const a = (k / 3) * Math.PI * 2 + lobePhase * 0.5 + (rng() - 0.5) * 0.55;
        const dr = 0.10 + rng() * 0.22;
        drops.push({ x: Math.cos(a) * dr, z: Math.sin(a) * dr });
      }

      puddles.add(
        _m,
        startW, endW, puddleSeed, phaseBase,
        lobe2, lobe3, lobePhase, rate,
        drops[0].x, drops[0].z,
        drops[1].x, drops[1].z,
        drops[2].x, drops[2].z,
        tintShift
      );

      // 3 splash crowns locked to the exact same 3 drop centers and cycle phases
      const splashStartW = endW;
      const splashEndW = Math.min(1.0, splashStartW + 0.24);
      const crownScale = (0.024 + rng() * 0.008) * scaleMul;

      for (let k = 0; k < 3; k++) {
        _pSplash.set(drops[k].x, 0.0, drops[k].z).applyMatrix4(_m);
        _qYaw.setFromEuler(_e.set(0, rng() * Math.PI * 2, 0, 'YXZ'));
        const qCrown = new THREE.Quaternion().setFromUnitVectors(_vUp, smp.normal).multiply(_qYaw);
        _s.set(crownScale, crownScale * 1.15, crownScale);
        _mSplash.compose(_pSplash, qCrown, _s);
        splashes.add(_mSplash, splashStartW, splashEndW, phaseBase + k * 0.3333, rate);
      }
    }
  }

  // --------------------------------------------------------------------------
  // 2. FALLING RAIN STREAKS
  // --------------------------------------------------------------------------
  if (showRain) {
    const maxStreaks = quality < 0.9 ? 220 : 320;
    const streakCount = curve.isPoint
      ? Math.max(12, Math.round(28 * density))
      : Math.max(18, Math.min(maxStreaks, Math.round((curve.totalLength / (0.015 * scaleMul)) * density)));

    for (let i = 0; i < streakCount; i++) {
      // Golden-ratio progression for u and phase eliminates visible rows or waves
      const u = curve.isPoint
        ? 0.5
        : (i + 0.2 + rng() * 0.6) / streakCount;
      const smp = curve.sampleAt(THREE.MathUtils.clamp(u, 0, 1));

      if (curve.isPoint) {
        const ang = rng() * Math.PI * 2;
        const rad = Math.sqrt(rng()) * bandHalfW;
        _p.copy(smp.position)
          .addScaledVector(smp.tangent, Math.cos(ang) * rad)
          .addScaledVector(smp.bitangent, Math.sin(ang) * rad);
      } else {
        const lat = (rng() * 2.0 - 1.0) * bandHalfW;
        const fwd = (rng() - 0.5) * 0.06 * scaleMul;
        _p.copy(smp.position)
          .addScaledVector(smp.bitangent, lat)
          .addScaledVector(smp.tangent, fwd);
      }

      _q.setFromUnitVectors(_vUp, smp.normal);
      _s.set(1, 1, 1);
      _m.compose(_p, _q, _s);

      const phase = (i * 0.6180339887 + rng() * 0.15) % 1.0;
      const fallSpeed = 1.05 + rng() * 0.45;
      const fallHeight = rainHeight * (0.92 + rng() * 0.16);
      const streakLen = (0.15 + rng() * 0.09) * scaleMul;
      const width = (0.0085 + rng() * 0.0035) * scaleMul;
      const brightness = rng();

      // Rain fades in after puddles start spreading
      const startW = 0.38 + (curve.isPoint ? rng() * 0.16 : u * 0.24);
      const endW = Math.min(1.0, startW + 0.28);

      streaks.add(_m, phase, fallSpeed, fallHeight, streakLen, startW, endW, width, brightness);
    }
  }

  // --------------------------------------------------------------------------
  // 3. BUILD MESHES & FINALIZE STROKE
  // --------------------------------------------------------------------------
  const group = new THREE.Group();
  const meshes = [];
  const materials = [];

  if (puddles.count > 0) {
    const puddleMat = createPuddleMaterial(shared, uGrowth, toonVal, pal);
    const puddleMesh = puddles.build(geos.puddle, puddleMat);
    if (puddleMesh) {
      puddleMesh.renderOrder = -1;
      group.add(puddleMesh);
      meshes.push(puddleMesh);
      materials.push(puddleMat);
    } else {
      puddleMat.dispose();
    }
  }

  if (splashes.count > 0) {
    const splashMat = createSplashMaterial(shared, uGrowth, toonVal, pal);
    const splashMesh = splashes.build(geos.splash, splashMat);
    if (splashMesh) {
      splashMesh.renderOrder = 1;
      group.add(splashMesh);
      meshes.push(splashMesh);
      materials.push(splashMat);
    } else {
      splashMat.dispose();
    }
  }

  if (streaks.count > 0) {
    const streakMat = createRainStreakMaterial(shared, uGrowth, toonVal, pal);
    const streakMesh = streaks.build(geos.streak, streakMat);
    if (streakMesh) {
      streakMesh.renderOrder = 2;
      group.add(streakMesh);
      meshes.push(streakMesh);
      materials.push(streakMat);
    } else {
      streakMat.dispose();
    }
  }

  return finalizeRainStroke(system, 'rain', seedNum, group, meshes, materials, uGrowth, options, 0.65);
}
