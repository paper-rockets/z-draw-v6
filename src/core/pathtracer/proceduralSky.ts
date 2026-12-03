/**
 * proceduralSky.ts
 * Sky + sun for the WebGPU path tracer (RAYTRACE_PLAN.md Step 2).
 *
 * Day parts of Wanderlust II's procedural sky (src/shaders/atmosphere/proceduralSky.js),
 * rewritten from TSL into WGSL: 3-colour gradient, sun disc + glow, warm horizon rim and the
 * domain-warped cloud layer. Stars, Milky Way, storm and the moving time are left out (a still
 * picture needs none of them). Also the sun light: one shadow ray toward the sun at each matte hit.
 *
 * The WGSL below is pasted into PATH_TRACER_WGSL, so it can use `uniforms`, `trace_bvh`,
 * `capsules`, `sheets` and the random helpers from there.
 */

import * as THREE from 'three';

export interface SkySettings {
  /** Wanderlust sky on; off = the old dim studio gradient. */
  enabled: boolean;
  /** Sky shows behind the drawing; off = dark background, the sky only lights it. */
  background: boolean;
  /** Sun lights the drawing (shadow rays). */
  sunLight: boolean;
  clouds: boolean;
  /** Noise layers in the clouds: 2 on the tablet, 4 on PC. */
  cloudOctaves: number;
  /** Direction toward the sun, in the tracer's frame. */
  sunDir: [number, number, number];
  /** Which way is up for the sky, in the tracer's frame. */
  up: [number, number, number];
  zenith: string;
  mid: string;
  horizon: string;
  sunColor: string;
  cloudColor: string;
  cloudShadowColor: string;
  gradientPower: number;
  gradientMidOffset: number;
  horizonGlow: number;
  duskFactor: number;
  cloudCoverage: number;
  cloudEdge: number;
  cloudOpacity: number;
  /** Sun light strength on a surface facing it. */
  sunStrength: number;
  /** Sun size for soft shadow edges, in radians. */
  sunSoftness: number;
  /** Overall sky brightness. */
  skyStrength: number;
  /** How much the sky lights the drawing, on top of skyStrength (1 = as bright as it looks). */
  skyLight: number;
}

/** Wanderlust II golden-dusk defaults (owner's choice, RAYTRACE_PLAN.md question 2). */
export const DEFAULT_SKY: SkySettings = {
  enabled: true,
  background: true,
  sunLight: true,
  clouds: true,
  cloudOctaves: 4,
  sunDir: [0.0, 0.5, -0.866],
  up: [0, 1, 0],
  zenith: '#2a5090',
  mid: '#c85078',
  horizon: '#ffa07a',
  sunColor: '#ffaa00',
  cloudColor: '#fffaec',
  cloudShadowColor: '#8ca4c8',
  gradientPower: 1.2,
  gradientMidOffset: 0.22,
  horizonGlow: 0.45,
  duskFactor: 1.0,
  cloudCoverage: 0.45,
  cloudEdge: 0.06,
  cloudOpacity: 1.0,
  sunStrength: 4.0,
  sunSoftness: 0.02,
  skyStrength: 1.0,
  skyLight: 0.5,
};

/**
 * Sun direction (from the Studio Lights ball light) and world up, turned into the frame the
 * tracer's lines are in (`space` = strokeRoot.matrixWorld inverted; identity = world).
 */
export function skyFrameFromScene(
  sunLight: THREE.DirectionalLight | null | undefined,
  space?: THREE.Matrix4
): Pick<SkySettings, 'sunDir' | 'up'> {
  const sun = new THREE.Vector3(...DEFAULT_SKY.sunDir);
  if (sunLight) {
    sunLight.updateWorldMatrix(true, false);
    sunLight.target.updateWorldMatrix(true, false);
    const from = new THREE.Vector3().setFromMatrixPosition(sunLight.matrixWorld);
    const to = new THREE.Vector3().setFromMatrixPosition(sunLight.target.matrixWorld);
    if (from.distanceToSquared(to) > 1e-8) sun.copy(from).sub(to);
  }
  const up = new THREE.Vector3(0, 1, 0);
  if (space) {
    sun.transformDirection(space);
    up.transformDirection(space);
  }
  sun.normalize();
  return { sunDir: [sun.x, sun.y, sun.z], up: [up.x, up.y, up.z] };
}

/** First uniform word of the sky block (byte 112, right after the camera block). */
export const SKY_UNIFORM_WORD = 28;
/** Whole uniform buffer size with the sky block. */
export const PATH_TRACER_UNIFORM_BYTES = 304;

const SKY_ON = 1;
const SKY_BACKGROUND = 2;
const SKY_SUN = 4;
const SKY_CLOUDS = 8;

const setLinear = (f32: Float32Array, at: number, hex: string) => {
  // THREE.Color takes sRGB hex and stores linear, as Wanderlust's uniforms do
  const c = new THREE.Color(hex);
  f32[at] = c.r;
  f32[at + 1] = c.g;
  f32[at + 2] = c.b;
};

const setDir = (f32: Float32Array, at: number, v: [number, number, number]) => {
  const len = Math.hypot(v[0], v[1], v[2]) || 1;
  f32[at] = v[0] / len;
  f32[at + 1] = v[1] / len;
  f32[at + 2] = v[2] / len;
};

/** Writes the sky block into the uniform data (layout = the sky fields of PathTracerUniforms). */
export function writeSkyUniforms(data: ArrayBuffer, sky: SkySettings): void {
  const f32 = new Float32Array(data);
  const u32 = new Uint32Array(data);
  const w = SKY_UNIFORM_WORD;
  const flags =
    (sky.enabled ? SKY_ON : 0) |
    (sky.background ? SKY_BACKGROUND : 0) |
    (sky.sunLight ? SKY_SUN : 0) |
    (sky.clouds ? SKY_CLOUDS : 0);

  setDir(f32, w + 0, sky.sunDir);
  u32[w + 3] = flags;
  setLinear(f32, w + 4, sky.zenith);
  f32[w + 7] = sky.sunStrength;
  setLinear(f32, w + 8, sky.mid);
  f32[w + 11] = sky.gradientPower;
  setLinear(f32, w + 12, sky.horizon);
  f32[w + 15] = sky.gradientMidOffset;
  setLinear(f32, w + 16, sky.sunColor);
  f32[w + 19] = sky.horizonGlow;
  setLinear(f32, w + 20, sky.cloudColor);
  f32[w + 23] = sky.cloudCoverage;
  setLinear(f32, w + 24, sky.cloudShadowColor);
  f32[w + 27] = sky.cloudEdge;
  setDir(f32, w + 28, sky.up);
  u32[w + 31] = Math.max(2, Math.min(4, Math.round(sky.cloudOctaves)));
  f32[w + 32] = sky.duskFactor;
  f32[w + 33] = sky.cloudOpacity;
  f32[w + 34] = sky.sunSoftness;
  f32[w + 35] = sky.skyStrength;
  f32[w + 36] = sky.skyLight;
}

/** Sky fields of PathTracerUniforms, pasted after `sheetCount`/`_pad1`. */
export const SKY_UNIFORM_FIELDS_WGSL = /* wgsl */ `
    sunDir: vec3f,
    skyFlags: u32,
    skyZenith: vec3f,
    sunStrength: f32,
    skyMid: vec3f,
    gradientPower: f32,
    skyHorizon: vec3f,
    gradientMidOffset: f32,
    sunColor: vec3f,
    horizonGlow: f32,
    cloudColor: vec3f,
    cloudCoverage: f32,
    cloudShadowColor: vec3f,
    cloudEdge: f32,
    skyUp: vec3f,
    cloudOctaves: u32,
    duskFactor: f32,
    cloudOpacity: f32,
    sunSoftness: f32,
    skyStrength: f32,
    skyLight: f32,
    _skyPad0: f32,
    _skyPad1: f32,
    _skyPad2: f32,
`;

export const SKY_WGSL = /* wgsl */ `
const SKY_ON: u32 = 1u;
const SKY_BACKGROUND: u32 = 2u;
const SKY_SUN: u32 = 4u;
const SKY_CLOUDS: u32 = 8u;

fn sky_hash(p: vec2f) -> f32 {
    return fract(sin(dot(p, vec2f(12.9898, 78.233))) * 43758.5453123);
}

fn sky_noise(p: vec2f) -> f32 {
    let i = floor(p);
    let f = fract(p);
    let u = f * f * (3.0 - 2.0 * f);
    return mix(
        mix(sky_hash(i), sky_hash(i + vec2f(1.0, 0.0)), u.x),
        mix(sky_hash(i + vec2f(0.0, 1.0)), sky_hash(i + vec2f(1.0, 1.0)), u.x),
        u.y
    );
}

// Amplitudes renormalised so 2 layers (tablet) has the same contrast as 4 (PC), as in Wanderlust
fn sky_fbm(p: vec2f) -> f32 {
    let octaves = uniforms.cloudOctaves;
    var amp = 0.5;
    var ampSum = 0.0;
    for (var i = 0u; i < octaves; i += 1u) {
        ampSum += amp;
        amp *= 0.5;
    }
    let norm = 0.9375 / ampSum;
    var lac = array<f32, 3>(2.02, 2.03, 2.01);
    var f = 0.0;
    var q = p;
    amp = 0.5;
    for (var i = 0u; i < octaves; i += 1u) {
        f += sky_noise(q) * amp * norm;
        q *= lac[min(i, 2u)];
        amp *= 0.5;
    }
    return f;
}

// Old dim studio gradient (sky off, or the dark background)
fn studio_environment(dir: vec3f) -> vec3f {
    let t = 0.5 * (dir.y + 1.0);
    let ground = vec3f(0.015, 0.015, 0.022);
    let sky = vec3f(0.05, 0.065, 0.095);
    return mix(ground, sky, t) * uniforms.envIntensity;
}

// withSunDisc = false after a matte bounce while the sun light is on (the shadow ray already
// brought that light, counting the disc again would double it)
fn sample_sky(dir: vec3f, withSunDisc: bool) -> vec3f {
    let up = uniforms.skyUp;
    let y = dot(dir, up);
    let sunDir = uniforms.sunDir;
    let sunDot = dot(dir, sunDir);

    // 3-stop vertical gradient (horizon -> mid -> zenith)
    let alt = clamp(y, 0.0, 1.0);
    let midOff = uniforms.gradientMidOffset;
    let tLower = clamp(alt / max(midOff, 0.01), 0.0, 1.0);
    let tUpper = clamp((alt - midOff) / max(1.0 - midOff, 0.01), 0.0, 1.0);
    let lowerSky = mix(uniforms.skyHorizon, uniforms.skyMid, pow(tLower, uniforms.gradientPower));
    var sky = mix(lowerSky, uniforms.skyZenith, pow(tUpper, uniforms.gradientPower));

    // Sun disc, corona and haze
    let sunFwd = clamp(sunDot, 0.0, 1.0);
    if (withSunDisc) {
        sky += smoothstep(0.9985, 0.9997, sunDot) * uniforms.sunColor * 1.5;
    }
    sky += pow(sunFwd, 96.0) * uniforms.sunColor * 0.35;
    sky += pow(sunFwd, 32.0) * uniforms.skyHorizon * 0.04;

    // Warm horizon rim
    let horizonBand = pow(clamp(1.0 - abs(y), 0.0, 1.0), 3.0);
    sky += horizonBand * uniforms.skyHorizon * uniforms.horizonGlow * uniforms.duskFactor;

    // Below the horizon: darker ground (Wanderlust has terrain there; the tracer has none)
    sky = mix(sky, uniforms.skyHorizon * 0.3, smoothstep(0.0, -0.15, y));

    // Cloud layer, only where it can show (horizonFade is 0 below y = 0.02)
    if ((uniforms.skyFlags & SKY_CLOUDS) != 0u && y > 0.02) {
        var t1: vec3f;
        var t2: vec3f;
        build_orthonormal_basis(up, &t1, &t2);
        let across = vec2f(dot(dir, t1), dot(dir, t2));
        let domeDist = 1.0 / max(y + 0.15, 0.08);
        let uv = across * domeDist * 0.45 + vec2f(14.8, 32.4);

        // Domain-warped FBM (turbulence 0 in the Wanderlust defaults)
        let q = vec2f(sky_fbm(uv), sky_fbm(uv + vec2f(5.2, 1.3)));
        let cloudNoise = sky_fbm(uv + q * 0.8);

        let low = 1.0 - uniforms.cloudCoverage;
        let high = low + max(uniforms.cloudEdge, 0.02);
        let cloudAlpha = smoothstep(low, high, cloudNoise);
        let sunClear = 1.0 - smoothstep(0.96, 0.998, sunFwd) * 0.70;
        let horizonFade = smoothstep(0.02, 0.22, y);
        let alpha = cloudAlpha * horizonFade * sunClear * uniforms.cloudOpacity;

        let sunDiffuse = clamp(sunDot * 0.5 + 0.5, 0.0, 1.0);
        let silverLining = pow(sunFwd, 4.0) * 0.4;
        let dayCloud = mix(uniforms.cloudShadowColor, uniforms.cloudColor, sunDiffuse + silverLining);
        let cloudCol = mix(dayCloud, vec3f(1.0, 0.6, 0.45), uniforms.duskFactor * 0.7);
        sky = mix(sky, cloudCol, alpha);
    }

    return sky * uniforms.skyStrength;
}

// Light arriving from a ray that left the scene
fn sample_environment(dir: vec3f, cameraPath: bool, afterMatte: bool) -> vec3f {
    let flags = uniforms.skyFlags;
    if ((flags & SKY_ON) == 0u) {
        return studio_environment(dir);
    }
    if (cameraPath && (flags & SKY_BACKGROUND) == 0u) {
        return studio_environment(dir);
    }
    let sunLightOn = (flags & SKY_SUN) != 0u;
    let sky = sample_sky(dir, !(afterMatte && sunLightOn));
    return select(sky * uniforms.skyLight, sky, cameraPath);
}

// Sun light at a matte point: one shadow ray toward a random point on the sun disc.
// Glass lets a tinted share through, unless caustics are on (then the photon map carries it); anything else blocks.
fn sample_direct_sun(hitPos: vec3f, shadingNormal: vec3f, state: ptr<function, u32>) -> vec3f {
    let flags = uniforms.skyFlags;
    if ((flags & SKY_ON) == 0u || (flags & SKY_SUN) == 0u) {
        return vec3f(0.0);
    }

    var t1: vec3f;
    var t2: vec3f;
    build_orthonormal_basis(uniforms.sunDir, &t1, &t2);
    let d = sample_unit_disk(state) * uniforms.sunSoftness;
    let wi = normalize(uniforms.sunDir + t1 * d.x + t2 * d.y);

    let cosSurface = dot(shadingNormal, wi);
    if (cosSurface <= 0.0) {
        return vec3f(0.0);
    }

    var shadowRay: Ray;
    shadowRay.origin = hitPos + shadingNormal * (EPSILON * 2.0);
    shadowRay.dir = wi;
    var transmit = vec3f(1.0);
    for (var i = 0u; i < 4u; i += 1u) {
        let h = trace_bvh(shadowRay);
        if (!h.hit) {
            return uniforms.sunColor * uniforms.sunStrength * transmit * cosSurface * INV_PI;
        }
        if ((h.primitiveIdx & SHEET_FLAG) != 0u) {
            return vec3f(0.0);
        }
        let blocker = capsules[h.primitiveIdx];
        if (blocker.materialType != MAT_DIELECTRIC) {
            return vec3f(0.0);
        }
        // With caustics on, light through glass comes from the photon map instead
        if (uniforms.causticOn != 0u) {
            return vec3f(0.0);
        }
        transmit *= mix(vec3f(1.0), clamp(blocker.color, vec3f(0.0), vec3f(1.0)), 0.5) * 0.85;
        shadowRay.origin = h.pos + wi * (EPSILON * 4.0);
    }
    return vec3f(0.0);
}
`;
