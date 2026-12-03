// PaperRockets stroke shader:
// - FLAT: plain colour. GLOW: radiant self-illuminated line.
// - SHADED: directional sun + ambient background fill light;
//   light calculates against top face or side face (cut-face look);
//   result = 70% lit + 30% ambient base. Toon = 3 stepped bands + hard shadow.
// - Patterns 1-5 screen-space procedural textures (dot, line, cross, terrazzo, stippled dot).
// - CUTOUT: reveals backplate canvas or background color through the stroke.
import * as THREE from 'three';
import type { BrushSettings } from '../../types';
import { attachGlowHalo } from './glowHalo';

// Shared by all PaperRockets materials; the stage fills these in.
export const paperrocketsUniforms = {
  uSunDir: { value: new THREE.Vector3(0, 1, 0) },
  uSunColor: { value: new THREE.Vector3(1, 1, 1) },
  uAmbient: { value: new THREE.Vector3(1, 1, 1) },
  uRender: { value: 1 },
  uToon: { value: 0 },
  uShadowOn: { value: 0 },
  uShadowMap: { value: null as THREE.Texture | null },
  uShadowMatrix: { value: new THREE.Matrix4() },
  uShadowMapSize: { value: new THREE.Vector2(2048, 2048) },
  uFogOn: { value: 0 },
  uFogNear: { value: 1 },
  uFogFar: { value: 100 },
  uFogColor: { value: new THREE.Vector3(1, 1, 1) },
  uResolution: { value: new THREE.Vector2(1, 1) },
  uBackColor: { value: new THREE.Vector3(1, 1, 1) },
  uBackplate: { value: null as THREE.Texture | null },
  uBackplateOn: { value: 0 },
  uBackplateAspect: { value: new THREE.Vector2(1, 1) },
  /** 1 = the picture is the scene's own background and is sampled straight by screen position (plain app). */
  uBackplateRaw: { value: 0 },
};

const vertex = /* glsl */`
attribute vec4 color;
attribute vec3 normalUp;
attribute vec3 normalSide;
attribute float upDown;
varying vec4 vColor;
varying vec3 vNormalUp;
varying vec3 vNormalSide;
varying float vUpDown;
varying vec4 vShadowCoord;
varying float vFogDepth;
varying vec3 vGlowNormal;
varying vec3 vGlowWorld;
uniform mat4 uShadowMatrix;
void main() {
  vec4 world = modelMatrix * vec4(position, 1.0);
  vec4 mv = viewMatrix * world;
  gl_Position = projectionMatrix * mv;
  vGlowNormal = mat3(modelMatrix) * normal;
  vGlowWorld = world.xyz;
  vColor = color;
  vNormalUp = normalize(mat3(modelMatrix) * normalUp);
  vNormalSide = normalize(mat3(modelMatrix) * normalSide);
  vUpDown = upDown;
  vShadowCoord = uShadowMatrix * world;
  vFogDepth = -mv.z;
}
`;

const patterns = /* glsl */`
#if PATTERN == 1
  float patternAt(vec2 st, float f) { float d = length(st - 0.5); return smoothstep(d, d + 150.0 / 1024.0, f); }
#elif PATTERN == 2
  float patternAt(vec2 st, float f) { float d = abs(st.x - 0.5); return smoothstep(d - 50.0 / 1024.0, d + 50.0 / 1024.0, f); }
#elif PATTERN == 3
  float patternAt(vec2 st, float f) {
    vec2 s = vec2(0.5) - vec2(f) * 0.5;
    vec2 q = smoothstep(s - vec2(50.0 / 1024.0), s + vec2(50.0 / 1024.0), st);
    return 1.0 - q.x * q.y;
  }
#elif PATTERN == 4
  vec2 cellRand(vec2 p) {
    vec3 a = fract(p.xyx * vec3(123.34, 234.34, 345.65));
    a += dot(a, a + 34.45);
    return fract(vec2(a.x * a.y, a.y * a.z));
  }
  vec3 chips(vec2 uv) {
    vec2 id = floor(uv), gv = fract(uv), centre = vec2(0.0), best = vec2(0.0);
    float minD = 8.0, h = 0.0;
    for (float y = -1.0; y <= 1.0; y++) for (float x = -1.0; x <= 1.0; x++) {
      vec2 o = vec2(x, y);
      vec2 n = 0.5 + sin(cellRand(id + o) * 1232.0) * 0.5;
      float d = length(o + n - gv);
      if (d < minD) { centre = o + n - gv; h = n.x; minD = d; best = o; }
    }
    float edge = 8.0;
    for (float y = -2.0; y <= 2.0; y++) for (float x = -2.0; x <= 2.0; x++) {
      vec2 o = best + vec2(x, y);
      vec2 n = 0.5 + sin(cellRand(id + o) * 1232.0) * 0.5;
      vec2 r = o + n - gv;
      if (dot(centre - r, centre - r) > 0.01) edge = min(edge, dot(0.5 * (centre + r), normalize(r - centre)));
    }
    return vec3(minD, edge, h);
  }
  float patternAt(vec2 st, float f) {
    vec3 big = chips(12.32 + 2.0 * st);
    if (big.z < f) return smoothstep(0.05, 0.06, big.y) * big.z / f;
    float midD = f * 0.3 + 0.2;
    vec3 mid = chips(12.32 + 5.0 * st);
    if (mid.z < midD) return smoothstep(0.05, 0.06, mid.y) * mid.z / midD;
    float smallD = 0.2 - f * 0.1;
    vec3 sm = chips(12.32 + 10.0 * st);
    if (sm.z < smallD) return smoothstep(0.05, 0.06, sm.y) * sm.z / smallD;
    return 0.0;
  }
#elif PATTERN == 5
  vec2 dotRand(vec2 p) { p = vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3))); return fract(sin(p) * 183.5453); }
  vec2 dotCell(vec2 st) {
    vec2 n = floor(st), f = fract(st);
    vec3 m = vec3(8.0);
    for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
      vec2 g = vec2(float(i), float(j));
      vec2 o = dotRand(n + g);
      vec2 r = g - f + o;
      float d = dot(r, r);
      if (d < m.x) m = vec3(d, o);
    }
    return vec2(sqrt(m.x), m.y + m.z);
  }
  float patternAt(vec2 st, float f) {
    vec2 c = dotCell(12.0 + st);
    float size = 0.5 + 0.5 * (0.5 + 0.5 * cos(c.y * 2.0 * PI));
    return 1.0 - smoothstep(0.2 * f * size, (0.21 + 0.09 * (f - 0.2) / 3.05) * f * size, c.x);
  }
#endif
`;

const shadowChunk = /* glsl */`
uniform float uShadowOn;
uniform sampler2D uShadowMap;
uniform vec2 uShadowMapSize;
varying vec4 vShadowCoord;
float sunShadow() {
  if (uShadowOn < 0.5) return 1.0;
  vec3 c = vShadowCoord.xyz / vShadowCoord.w;
  c.z -= 0.001;
  if (c.x < 0.0 || c.x > 1.0 || c.y < 0.0 || c.y > 1.0 || c.z > 1.0) return 1.0;
  vec2 t = 1.0 / uShadowMapSize;
  #define TAP(x, y) step(c.z, texture2D(uShadowMap, c.xy + vec2(x, y) * t).r)
  float s = TAP(-1.0, -1.0) + TAP(0.0, -1.0) + TAP(1.0, -1.0)
    + TAP(-0.5, -0.5) + TAP(0.0, -0.5) + TAP(0.5, -0.5)
    + TAP(-1.0, 0.0) + TAP(-0.5, 0.0) + TAP(0.0, 0.0) + TAP(0.5, 0.0) + TAP(1.0, 0.0)
    + TAP(-0.5, 0.5) + TAP(0.0, 0.5) + TAP(0.5, 0.5)
    + TAP(-1.0, 1.0) + TAP(0.0, 1.0) + TAP(1.0, 1.0);
  return s / 17.0;
}
`;

const fragment = /* glsl */`
#include <common>
varying vec4 vColor;
varying vec3 vNormalUp;
varying vec3 vNormalSide;
varying float vUpDown;
varying float vFogDepth;
varying vec3 vGlowNormal;
varying vec3 vGlowWorld;
uniform float uGlow;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uAmbient;
uniform float uRender;
uniform float uToon;
uniform float uFogOn;
uniform float uFogNear;
uniform float uFogFar;
uniform vec3 uFogColor;
uniform vec2 uResolution;
uniform vec3 uBackColor;
uniform sampler2D uBackplate;
uniform float uBackplateOn;
uniform vec2 uBackplateAspect;
uniform float uBackplateRaw;
uniform float uOpacity;
uniform vec3 uPattern;
${patterns}
${shadowChunk}

float maxPart(vec3 c) { return max(max(c.r, c.g), c.b); }

void main() {
  vec4 base = vColor;
  if (uRender < 0.5) {
    if (uFogOn > 0.5) base.rgb = mix(base.rgb, uFogColor, smoothstep(uFogNear, uFogFar, vFogDepth));
    gl_FragColor = sRGBTransferEOTF(vec4(base.rgb, base.a * uOpacity));
    #include <colorspace_fragment>
    return;
  }
#if CUTOUT
  if (uBackplateOn > 0.5) {
    vec2 uv = gl_FragCoord.xy / uResolution;
    if (uBackplateRaw < 0.5) {
      float wa = uResolution.y / uResolution.x;
      uv.x = wa > 1.0 ? (uv.x - 0.5) / wa + 0.5 : uv.x;
      uv.y = wa < 1.0 ? (uv.y - 0.5) * wa + 0.5 : uv.y;
      uv = uv * uBackplateAspect + (1.0 - uBackplateAspect) / 2.0;
    }
    base = vec4(sRGBTransferOETF(texture2D(uBackplate, uv)).rgb, 1.0);
  } else {
    base = vec4(uBackColor, 1.0);
  }
#else
  #if PATTERN
    float longest = max(uResolution.x, uResolution.y);
    vec2 uv = gl_FragCoord.xy / uResolution;
    float aspect = uResolution.y / uResolution.x;
    if (aspect > 1.0) uv.x = (uv.x - 0.5) / aspect + 0.5; else uv.y = (uv.y - 0.5) * aspect + 0.5;
    float density = uPattern.x, angle = uPattern.y, contrast = uPattern.z, f = 0.0, pixel = 1.0;
    #if PATTERN == 1
      pixel = 12.0 + 8.0 * density; f = 0.25 + 0.35 * density; angle += 45.0;
    #elif PATTERN == 2
      pixel = 12.0 - 6.0 * density; f = 0.075 + 0.15 * density;
    #elif PATTERN == 3
      pixel = 12.0 - 6.0 * density; f = 0.75 - 0.375 * density;
    #elif PATTERN == 4
      pixel = 45.0 - 15.0 * density; f = density;
    #elif PATTERN == 5
      pixel = 100.0 + 600.0 * density; f = 0.2 + 3.05 * density;
    #endif
    float rad = angle * PI / 180.0;
    vec2 p = uv - 0.5;
    vec2 st = vec2(p.x * cos(rad) - p.y * sin(rad), p.x * sin(rad) + p.y * cos(rad)) + 0.5;
    #if PATTERN <= 3
      st = fract(st * (longest / pixel));
    #else
      st = st * pixel;
    #endif
    float amount = patternAt(st, f);
    #if PATTERN == 1
      // Halftone screentone: the picked colour's dots on a pale tint of the same colour (was black, which hid the colour)
      vec3 paper = mix(base.rgb, vec3(1.0), 0.8);
      base.rgb = mix(base.rgb, paper, amount * abs(contrast));
    #else
      base.rgb = mix(base.rgb, contrast > 0.0 ? vec3(0.0) : vec3(1.0), amount * abs(contrast));
    #endif
  #endif
  #if SHADED
    vec3 n = (vUpDown < 0.0001 || vUpDown > 0.9999) ? vNormalUp : vNormalSide;
    float shadow = sunShadow();
    float dotNL = clamp(dot(normalize(n), uSunDir), 0.0, 1.0);
    if (uToon > 0.5) {
      shadow = step(0.5, shadow);
      dotNL = floor((dotNL + 1.0 / 6.0) * 3.0) / 3.0;
    }
    dotNL *= shadow;
    float dirInflu = dotNL * maxPart(uSunColor);
    float ambiValue = maxPart(uAmbient * 0.5);
    float ambiMul = clamp(ambiValue / max(dirInflu + ambiValue, 1e-5), 0.0, 1.0);
    vec3 lit = dotNL * uSunColor * base.rgb + base.rgb * uAmbient * 0.5 * ambiMul;
    base.rgb = lit * 0.7 + base.rgb * 0.3;
  #endif
  #if GLOW
    // Cheap glow, no extra pass or triangles: the tube faces the eye in its middle and turns away at its rim.
    // Rim = brighter body colour, middle = hot white core. Strength 0 leaves the flat colour untouched.
    float facing = abs(dot(normalize(vGlowNormal), normalize(cameraPosition - vGlowWorld)));
    // Wide white-hot middle, rim kept as a deep saturated colour: the colour still shows on a light background, where white cannot.
    // A flat face (Marker, Wide brush, Ribbon) faces the eye all over and has no rim: its normal does not change across it, so it only gets a gentle lift.
    float roundness = smoothstep(0.005, 0.05, length(fwidth(normalize(vGlowNormal))));
    float core = smoothstep(0.3, 0.9, facing) * min(1.0, uGlow * 1.4) * mix(0.3, 1.0, roundness);
    float peak = max(base.r, max(base.g, base.b));
    vec3 rim = mix(vec3(peak), base.rgb, 1.0 + 0.5 * uGlow);
    base.rgb = mix(clamp(rim, 0.0, 1.0), vec3(1.0), core);
  #endif
#endif
  if (uFogOn > 0.5) base.rgb = mix(base.rgb, uFogColor, smoothstep(uFogNear, uFogFar, vFogDepth));
  gl_FragColor = sRGBTransferEOTF(vec4(base.rgb, base.a * uOpacity));
  #include <colorspace_fragment>
}
`;

export type RocketMaterialKind = 'FLAT' | 'SHADED' | 'GLOW' | 'CUTOUT';

/** Glow strength a Glow line starts with (the Colour panel's Glow slider, 0-1). */
export const GLOW_DEFAULT = 0.7;

export function paperrocketsIsSeeThrough(settings: BrushSettings, layerOpacity = 1): boolean {
  const shape = settings.rocketShape;
  return (settings.opacity ?? 1) < 1 || layerOpacity < 1 || (shape === 'MARKER' && !!settings.pressureSensitivity);
}

const pool = new Map<string, THREE.ShaderMaterial>();

export function getPaperRocketsMaterial(settings: BrushSettings, layerOpacity = 1, doubleSided = false): THREE.ShaderMaterial {
  const fm = settings.rocketMaterial || { type: 'SHADED' as const, pattern: 0 };
  const kind: RocketMaterialKind = fm.type;
  const pattern = kind === 'FLAT' || kind === 'SHADED' ? fm.pattern || 0 : 0;
  const see = paperrocketsIsSeeThrough(settings, layerOpacity);
  const props = pattern ? [fm.density ?? 0, fm.rotation ?? 0, fm.contrast ?? 0] : [0, 0, 0];
  // Glow strength in 5 % steps so a slider drag makes at most 21 materials.
  const glow = kind === 'GLOW' ? Math.round(Math.min(1, Math.max(0, fm.glow ?? GLOW_DEFAULT)) * 20) / 20 : 0;
  const key = `${kind}|${pattern}|${see}|${layerOpacity.toFixed(3)}|${props.map((v) => v.toFixed(4)).join(',')}|${glow}|${doubleSided ? 'ds' : 'fs'}`;
  const hit = pool.get(key);
  if (hit) return hit;
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      ...paperrocketsUniforms,
      uOpacity: { value: layerOpacity },
      uPattern: { value: new THREE.Vector3(props[0], props[1], props[2]) },
      uGlow: { value: glow },
    },
    vertexShader: vertex,
    fragmentShader: fragment,
    defines: { SHADED: kind === 'SHADED' ? 1 : 0, CUTOUT: kind === 'CUTOUT' ? 1 : 0, GLOW: kind === 'GLOW' ? 1 : 0, PATTERN: pattern },
    side: doubleSided ? THREE.DoubleSide : THREE.FrontSide,
    transparent: see,
    depthWrite: true,
    toneMapped: false,
  });
  if (see) {
    mat.blending = THREE.CustomBlending;
    mat.blendSrc = THREE.SrcAlphaFactor;
    mat.blendDst = THREE.OneMinusSrcAlphaFactor;
    mat.blendSrcAlpha = THREE.OneFactor;
    mat.blendDstAlpha = THREE.OneMinusSrcAlphaFactor;
  }
  mat.userData.rocketKind = kind;
  if (kind === 'GLOW') attachGlowHalo(mat, glow, layerOpacity);
  mat.userData.rocketMaterialKey = key;
  pool.set(key, mat);
  return mat;
}

export function isPaperRocketsMaterial(m: THREE.Material | THREE.Material[] | undefined): m is THREE.ShaderMaterial {
  return !!m && !Array.isArray(m) && !!(m as THREE.Material).userData?.rocketKind;
}

export function makePaperRocketsGroundMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: paperrocketsUniforms,
    vertexShader: /* glsl */`
      uniform mat4 uShadowMatrix;
      varying vec4 vShadowCoord;
      varying float vFogDepth;
      void main() {
        vec4 world = modelMatrix * vec4(position, 1.0);
        vec4 mv = viewMatrix * world;
        gl_Position = projectionMatrix * mv;
        vShadowCoord = uShadowMatrix * world;
        vFogDepth = -mv.z;
      }`,
    fragmentShader: /* glsl */`
      ${shadowChunk}
      varying float vFogDepth;
      uniform float uFogOn;
      uniform float uFogNear;
      uniform float uFogFar;
      uniform vec3 uFogColor;
      void main() {
        float mask = 1.0 - sunShadow();
        if (mask < 0.01) discard;
        vec3 c = uFogOn > 0.5 ? mix(vec3(0.0), uFogColor, smoothstep(uFogNear, uFogFar, vFogDepth)) : vec3(0.0);
        gl_FragColor = sRGBTransferEOTF(vec4(c, mask * 0.5));
        #include <colorspace_fragment>
      }`,
    side: THREE.DoubleSide,
    transparent: true,
    depthWrite: true,
    toneMapped: false,
  });
}
