// Owner 2026-12-01 ('make it more realistic, more game ready, add time of day, morning, noon, dusk and night with fireflies'):
// the light of the living meadow (meadow-day.html). One set of values for plants, ground, trees and sky. This page only.
import * as THREE from 'three';

export const FIREFLY_LIGHTS = 6;
const C = (hex: string) => new THREE.Color(hex);

/** Everything the shaders read. Shared by reference, so one change reaches every plant. */
export const day = {
  dayKeyDir: { value: new THREE.Vector3(0.4, 0.8, 0.4).normalize() },
  daySunDir: { value: new THREE.Vector3(0.4, 0.8, 0.4).normalize() },
  dayMoonDir: { value: new THREE.Vector3(0.45, 0.5, -0.75).normalize() },
  dayKey: { value: C('#ffffff') },
  daySky: { value: C('#9fc4ea') },
  dayGround: { value: C('#55663a') },
  dayTop: { value: C('#3f7fd0') },
  dayHorizon: { value: C('#cfe4f2') },
  dayGlow: { value: C('#ffd9a0') },
  dayNight: { value: 0 },
  dayMist: { value: 0 },
  dayClouds: { value: 0.5 },
  dayExposure: { value: 1 },
  dayTime: { value: 0 },
  dayShadowMap: { value: null as THREE.Texture | null },
  dayShadowMatrix: { value: new THREE.Matrix4() },
  dayShadowOn: { value: 1 },
  // toon shader (owner 2026-12-01 'can we add back the few toon shaders'): how much of the light is in painted steps, and how hard their edges are
  dayStep: { value: 0.6 }, dayHard: { value: 0 },
  // more toon shaders (owner 2026-12-01 'can we add a few additional toon shaders', after the styles of his GLB_Toon_Studio.html,
  // written new for this light): 0 the steps above, 1 Flat, 2 Anime, 3 3-Step, 4 Painted
  dayStyle: { value: 0 },
  dayFlies: { value: Array.from({ length: FIREFLY_LIGHTS }, () => new THREE.Vector4(0, -50, 0, 0)) },
};
export type DayUniforms = typeof day;

// hour, sky above, sky at the horizon, light, light strength, fill from above, fill from below, glow round the sun, night, mist, clouds, exposure
type Key = [number, string, string, string, number, string, string, string, number, number, number, number];
const KEYS: Key[] = [
  [0, '#08122c', '#1b3160', '#a8c0ff', 0.95, '#324a86', '#14242c', '#2a4a86', 1, 0.25, 0.25, 1.3],
  [4.6, '#0a1530', '#23365c', '#8fb0ff', 0.5, '#2a3f70', '#101e26', '#4a5a90', 0.9, 0.6, 0.3, 1.12],
  [5.8, '#33507f', '#f0a184', '#ffb48a', 0.75, '#6f86b4', '#39423a', '#ff9d6a', 0.25, 1, 0.5, 1.05],
  [6.8, '#5c9ee0', '#fbe3c2', '#ffd6a0', 2.5, '#a4bede', '#68744a', '#ffcf8c', 0, 0.6, 0.55, 1.04],
  [9.5, '#3f88dc', '#d8ecf6', '#fff0d2', 2.7, '#a9c8ea', '#66753f', '#fff0c8', 0, 0.15, 0.55, 0.98],
  [12.5, '#2f7edb', '#cbe5f6', '#fff8e8', 3.0, '#b2d0f0', '#6c7c42', '#ffffff', 0, 0.05, 0.6, 0.95],
  [16, '#4389d4', '#e6e6d8', '#ffe9c0', 2.6, '#aac4e0', '#6a7040', '#ffe2a8', 0, 0.1, 0.55, 0.98],
  [18.6, '#5a78bc', '#f8b48a', '#ffa65c', 2.5, '#a8a2c4', '#6e6250', '#ff9a50', 0, 0.3, 0.62, 1.08],
  [19.3, '#3c4a8c', '#ee8a80', '#ff7c5c', 1.2, '#8c84b8', '#4c4450', '#ff6450', 0.3, 0.4, 0.55, 1.12],
  [20.1, '#151f4a', '#5a4a80', '#8f9ae8', 0.45, '#3e4a86', '#1a2430', '#8a4a80', 0.85, 0.4, 0.4, 1.14],
  [21.2, '#0a1633', '#20386a', '#a8c0ff', 0.95, '#364f8a', '#16262e', '#34508c', 1, 0.3, 0.3, 1.3],
  [24, '#08122c', '#1b3160', '#a8c0ff', 0.95, '#324a86', '#14242c', '#2a4a86', 1, 0.25, 0.25, 1.3],
];
const a1 = new THREE.Color(), b1 = new THREE.Color();

/** Sun and moon by the clock: up on the right, high behind you at noon, down on the left. */
export function setClock(hour: number): { up: number } {
  const t = ((hour % 24) + 24) % 24, i = KEYS.findIndex((k, n) => n > 0 && t <= k[0]), k = KEYS[i - 1], n = KEYS[i];
  const f = THREE.MathUtils.smootherstep(t, k[0], n[0]), mix = (x: number, y: number) => x + (y - x) * f;
  const colour = (target: THREE.Color, at: 1 | 2 | 3 | 5 | 6 | 7) => target.copy(a1.set(k[at])).lerp(b1.set(n[at]), f);
  colour(day.dayTop.value, 1); colour(day.dayHorizon.value, 2); colour(day.dayKey.value, 3).multiplyScalar(mix(k[4], n[4]));
  colour(day.daySky.value, 5); colour(day.dayGround.value, 6); colour(day.dayGlow.value, 7);
  day.dayNight.value = mix(k[8], n[8]); day.dayMist.value = mix(k[9], n[9]); day.dayClouds.value = mix(k[10], n[10]); day.dayExposure.value = mix(k[11], n[11]);
  const a = ((t - 6) / 13.2) * Math.PI, high = Math.sin(a);
  const inDay = t > 4.8 && t < 20.2;
  day.daySunDir.value.set(Math.cos(a) * 0.36, inDay ? high * 0.95 : -0.4, -0.78 + 1.35 * Math.max(0, high)).normalize();
  // the moon takes over as the light once the sun is gone; in between the light is so weak that nobody sees the hand-over
  const m = ((t + 24 - 18.5) % 24) / 12;
  day.dayMoonDir.value.set(0.42 - m * 0.95, 0.07 + 0.1 * Math.sin(Math.min(1, Math.max(0, m)) * Math.PI), -0.8).normalize();
  const sunUp = THREE.MathUtils.smoothstep(day.daySunDir.value.y, -0.08, 0.05);
  day.dayKeyDir.value.copy(day.dayMoonDir.value).lerp(day.daySunDir.value, sunUp);
  day.dayKeyDir.value.y = Math.max(0.2, day.dayKeyDir.value.y);
  day.dayKeyDir.value.normalize();
  return { up: sunUp };
}

export const DAY_GLSL = /* glsl */ `
uniform vec3 dayKeyDir, daySunDir, dayMoonDir, dayKey, daySky, dayGround, dayTop, dayHorizon, dayGlow;
uniform float dayNight, dayMist, dayClouds, dayExposure, dayTime, dayShadowOn, dayStep, dayHard, dayStyle;
uniform sampler2D dayShadowMap;
uniform mat4 dayShadowMatrix;
uniform vec4 dayFlies[${FIREFLY_LIGHTS}];
float dayHash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float dayNoise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(dayHash(i), dayHash(i + vec2(1, 0)), f.x), mix(dayHash(i + vec2(0, 1)), dayHash(i + vec2(1, 1)), f.x), f.y); }
float dayFbm(vec2 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 4; i++) { s += a * dayNoise(p); p = p * 2.03 + 17.7; a *= 0.5; } return s; }
float dayFbm2(vec2 p) { return 0.64 * dayNoise(p) + 0.36 * dayNoise(p * 2.03 + 17.7); }
/** 1 in the light, 0 in the shade of the plants. Soft edge; fades out at the rim of the shadow picture. */
float dayShade(vec3 p, vec3 n) {
  if (dayShadowOn < 0.5) return 1.0;
  vec4 c = dayShadowMatrix * vec4(p + n * 0.012 + dayKeyDir * 0.02, 1.0);
  vec2 e = abs(c.xy - 0.5);
  float rim = smoothstep(0.5, 0.42, max(e.x, e.y));
  if (rim <= 0.0 || c.z > 1.0) return 1.0;
  float s = 0.0;
  float turn = dayHash(gl_FragCoord.xy) * 6.283;
  mat2 r = mat2(cos(turn), -sin(turn), sin(turn), cos(turn));
  for (int i = 0; i < 4; i++) {
    float a = float(i) * 2.4, d = sqrt((float(i) + 0.5) / 4.0) * 0.0016;
    s += step(c.z - 0.0008, textureLod(dayShadowMap, c.xy + r * vec2(cos(a), sin(a)) * d, 0.0).r);
  }
  return mix(1.0, s / 4.0, rim);
}
float dayCloudShade(vec3 p) { return 1.0 - dayClouds * 0.5 * smoothstep(0.5, 0.72, dayFbm2(p.xz * 0.06 + dayTime * vec2(0.022, 0.009))) * (1.0 - dayNight); }
vec3 dayFog(vec3 col, vec3 p) {
  vec3 to = p - cameraPosition; float d = length(to); to /= max(d, 1e-4);
  float toSun = pow(max(dot(to, daySunDir), 0.0), 6.0) * (1.0 - dayNight);
  vec3 air = mix(mix(dayHorizon, dayTop, 0.3), dayGlow, toSun * 0.5);
  float f = 1.0 - exp(-pow(d * (0.011 + 0.008 * dayMist), 1.5));
  // low mist in the early morning and at night, lying in drifts near the ground
  float low = dayMist * (1.0 - exp(-d * 0.05)) * exp(-max(p.y, 0.0) * 1.5) * smoothstep(0.25, 0.8, dayNoise(p.xz * 0.16 + dayTime * 0.03));
  return mix(col, air, clamp(f + low * 0.55, 0.0, 1.0));
}
vec3 dayTone(vec3 c) { c *= dayExposure * 0.62; c = (c * (2.51 * c + 0.03)) / (c * (2.43 * c + 0.59) + 0.14); return clamp(c, 0.0, 1.0); }
float dayGrain(vec3 p) { // soft blotches for the Painted look
  vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  float a = dot(i, vec3(1.0, 57.0, 113.0));
  vec4 lo = fract(sin(vec4(a, a + 1.0, a + 57.0, a + 58.0)) * 43758.5453), hi = fract(sin(vec4(a + 113.0, a + 114.0, a + 170.0, a + 171.0)) * 43758.5453);
  vec4 m = mix(lo, hi, f.z); vec2 r = mix(m.xy, m.zw, f.y);
  return mix(r.x, r.y, f.x);
}
vec3 dayLit(vec3 base, vec3 n, vec3 v, vec3 p, float thin, float ao, float shine) {
  vec3 L = dayKeyDir;
  float nl = dot(n, L), shade = dayShade(p, n) * dayCloudShade(p);
  float wrap = clamp((nl + 0.35) / 1.35, 0.0, 1.0);
  // painted steps, softened: still the toon look, but round
  float steps = 0.42 * smoothstep(mix(0.1, 0.19, dayHard), mix(0.3, 0.21, dayHard), wrap) + 0.58 * smoothstep(mix(0.42, 0.59, dayHard), mix(0.78, 0.61, dayHard), wrap);
  float lit = mix(wrap * wrap, steps, dayStep);
  float halfL = nl * 0.5 + 0.5, cool = 0.0, edge = 1.0;
  if (dayStyle > 4.5) { lit = smoothstep(0.18, 0.82, halfL); cool = 0.75; edge = 1.8; }                                              // Ghibli: wide soft light, cool blue shadows, glowing rim
  else if (dayStyle > 3.5) { lit = smoothstep(0.35, 0.7, halfL + dayGrain(p * 9.0) * 0.16 - 0.08); cool = 0.5; }                        // Painted: a soft, slightly uneven edge
  else if (dayStyle > 2.5) { lit = 0.5 * smoothstep(0.38, 0.41, halfL) + 0.5 * smoothstep(0.68, 0.71, halfL); cool = 0.3; }        // 3-Step: shadow, middle, light
  else if (dayStyle > 1.5) { lit = smoothstep(0.47, 0.53, halfL); cool = 1.0; edge = 2.4; }                                        // Anime: one clean edge, cool shadows, bright rim
  else if (dayStyle > 0.5) { lit = 0.62; thin = 0.0; edge = 0.0; shine = 0.0; ao = mix(ao, 1.0, 0.7); }                            // Flat: colour only
  vec3 fill = mix(dayGround, daySky, n.y * 0.5 + 0.5) * ao * mix(vec3(1.0), vec3(0.86, 0.94, 1.14), cool * (1.0 - lit));
  // owner 2026-12-01 'barely see any diff': in the toon looks the sky fill is cut and the sun counts more, so the lit / shadow split shows on the flowers
  float toonK = dayStyle > 1.5 ? 1.0 : dayStep * 0.6;
  vec3 col = base * (fill * mix(1.05, 0.55, toonK) + dayKey * lit * mix(0.62, 1.1, toonK) * shade);
  // light shining through petals and leaves
  float through = thin * (0.32 * clamp(-nl + 0.35, 0.0, 1.0) + 0.85 * pow(max(dot(-v, L), 0.0), 5.0)) * mix(1.0, 0.35, toonK);
  col += base * base * vec3(1.35, 1.2, 0.8) * dayKey * through * mix(0.45, 1.0, shade);
  float nv = clamp(abs(dot(n, v)), 0.0, 1.0);
  col += (base * 0.6 + 0.12) * mix(daySky * 0.5, dayKey, 0.35) * pow(1.0 - nv, 3.0) * 0.28 * edge * ao * mix(0.5, 1.0, shade);
  col += dayKey * shine * pow(max(dot(n, normalize(L + v)), 0.0), 34.0) * shade;
  if (dayNight > 0.05) for (int i = 0; i < ${FIREFLY_LIGHTS}; i++) { vec3 to = dayFlies[i].xyz - p; float d = dot(to, to); col += base * vec3(1.0, 0.86, 0.32) * dayFlies[i].w * (0.5 + 0.5 * max(dot(n, normalize(to + vec3(0.0, 1e-3, 0.0))), 0.0)) / (1.0 + d * 26.0); }
  return col;
}
`;

/** Gives a plant of the toon kind this page's light, and returns the material that draws it into the shadow picture. */
export function lightPlant(material: THREE.ShaderMaterial): THREE.ShaderMaterial {
  const out = 'gl_FragColor = vec4(finalCol, 1.0);';
  if (!material.fragmentShader.includes(out)) throw new Error('not a toon plant');
  Object.assign(material.uniforms, day);
  // a stem that does not arch keeps its head on (the arch is worked out apart from where the head turns)
  material.vertexShader = material.vertexShader.replace('aInstMorph.y * h * h', '0.0');
  material.fragmentShader = material.fragmentShader
    .replace('void main() {', `${DAY_GLSL}\nvoid main() {`)
    .replace(out, `
      float dayThin = partId < 0.5 ? 0.45 : partId < 2.5 ? 0.9 : partId < 3.5 ? 0.1 : 0.7;
      float dayAo = partId < 0.5 ? mix(0.5, 1.0, smoothstep(0.0, 0.5, flex)) * mix(0.8, 1.0, shadeBias) : mix(0.62, 1.0, shadeBias);
      vec3 dayP = cameraPosition - vViewDir;
      gl_FragColor = vec4(dayTone(dayFog(dayLit(baseCol, N, V, dayP, dayThin, dayAo, partId < 0.5 ? 0.1 : 0.05), dayP)), 1.0);`);
  material.needsUpdate = true;
  return new THREE.ShaderMaterial({ uniforms: material.uniforms, vertexShader: material.vertexShader, side: THREE.DoubleSide, colorWrite: false, fragmentShader: 'varying float vGrowth; void main() { if (vGrowth <= 0.001) discard; gl_FragColor = vec4(1.0); }' });
}

const PLAIN_VERTEX = /* glsl */ `
varying vec3 vP, vN; varying vec3 vTint; varying float vAo;
#ifdef HAS_AO
attribute float aAo; attribute vec3 aTint;
#endif
void main() {
  mat4 m = modelMatrix;
  #ifdef USE_INSTANCING
    m = modelMatrix * instanceMatrix;
  #endif
  vec4 p = m * vec4(position, 1.0); vP = p.xyz; vN = normalize(mat3(m) * normal); vAo = 1.0; vTint = vec3(1.0);
  #ifdef HAS_AO
    vAo = aAo; vTint = aTint;
  #endif
  #ifdef USE_INSTANCING_COLOR
    vTint *= instanceColor;
  #endif
  gl_Position = projectionMatrix * viewMatrix * p;
}`;

export function groundMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { ...day }, vertexShader: PLAIN_VERTEX, fragmentShader: `${DAY_GLSL}
    varying vec3 vP, vN;
    void main() {
      float big = dayFbm(vP.xz * 0.22), mid = dayFbm(vP.xz * 1.7 + 9.0), fine = dayNoise(vP.xz * vec2(26.0, 31.0)) * 0.6 + dayNoise(vP.xz * vec2(71.0, 63.0)) * 0.4;
      vec3 base = mix(vec3(0.045, 0.1, 0.018), vec3(0.115, 0.19, 0.03), smoothstep(0.25, 0.7, big * 0.6 + mid * 0.4));
      base = mix(base, vec3(0.19, 0.2, 0.05), smoothstep(0.52, 0.8, mid) * 0.35);
      base *= 1.3;
      float far = smoothstep(16.0, 60.0, length(vP.xz));
      base *= mix(0.7 + 0.5 * fine, 1.0, smoothstep(6.0, 22.0, distance(vP, cameraPosition)));
      base = mix(base, vec3(0.06, 0.12, 0.045), far * 0.6);
      vec3 n = normalize(vN), v = normalize(cameraPosition - vP);
      gl_FragColor = vec4(dayTone(dayFog(dayLit(base, n, v, vP, 0.0, 0.85, 0.0), vP)), 1.0);
      #include <colorspace_fragment>
    }` });
}
export function treeMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { ...day }, defines: { HAS_AO: '' }, vertexShader: PLAIN_VERTEX, fragmentShader: `${DAY_GLSL}
    varying vec3 vP, vN, vTint; varying float vAo;
    void main() {
      vec3 n = normalize(vN), v = normalize(cameraPosition - vP), base = vTint * (0.82 + 0.36 * dayNoise(vP.xz * 5.0 + vP.y * 7.0));
      gl_FragColor = vec4(dayTone(dayFog(dayLit(base, n, v, vP, 0.35, vAo, 0.0), vP)), 1.0);
      #include <colorspace_fragment>
    }` });
}
export function skyMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { ...day }, side: THREE.BackSide, depthWrite: false, depthTest: false,
    vertexShader: 'varying vec3 vD; void main() { vD = position; vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0); gl_Position = p.xyww; }',
    fragmentShader: `${DAY_GLSL}
    varying vec3 vD;
    void main() {
      vec3 d = normalize(vD); float h = max(d.y, 0.0);
      vec3 col = mix(dayHorizon, dayTop, pow(smoothstep(-0.02, 0.62, h), 0.62));
      float s = max(dot(d, daySunDir), 0.0), sunUp = smoothstep(-0.12, 0.02, daySunDir.y);
      col += dayGlow * sunUp * (0.55 * pow(s, 9.0) * (1.0 - h * 0.6) + 0.5 * pow(s, 90.0));
      col += vec3(1.0, 0.93, 0.78) * 9.0 * smoothstep(0.99965, 0.99985, s) * sunUp;
      // stars, the moon
      if (dayNight > 0.02) {
        vec3 q = d * 210.0, cell = floor(q); float r = dayHash(cell.xy + cell.z * 37.1);
        vec3 c = fract(q) - 0.5; float star = step(0.975, r) * smoothstep(0.36, 0.0, length(c)) * (0.55 + 0.45 * sin(dayTime * (1.0 + r * 3.0) + r * 900.0));
        col += vec3(0.85, 0.92, 1.0) * star * 2.6 * dayNight * smoothstep(0.02, 0.3, h);
        float band = smoothstep(0.35, 0.0, abs(dot(d, normalize(vec3(0.5, 0.45, 0.7))))) * dayFbm(d.xz * 5.0 + d.y * 3.0);
        col += vec3(0.2, 0.26, 0.45) * band * 0.35 * dayNight * h;
        float m = dot(d, dayMoonDir); float disc = smoothstep(0.99955, 0.99966, m);
        vec2 mp = d.xy * 70.0; float sea = smoothstep(0.42, 0.72, dayFbm2(mp * 1.3 + 4.0)); col = mix(col, vec3(1.0, 0.97, 0.88) * mix(1.25, 0.62, sea), disc * dayNight);
        col += vec3(0.4, 0.5, 0.75) * (0.28 * pow(max(m, 0.0), 260.0) + 0.1 * pow(max(m, 0.0), 22.0)) * dayNight;
      }
      // clouds: thin painted drifts
      if (d.y > 0.015) {
        vec2 u = d.xz / (d.y + 0.16) * 1.15 + dayTime * vec2(0.006, 0.0025);
        float c = dayFbm(u * 1.3), k = smoothstep(0.62 - dayClouds * 0.16, 0.86, c + 0.18 * dayFbm(u * 4.3)) * smoothstep(0.015, 0.2, d.y);
        float edge = dayFbm(u * 1.3 + daySunDir.xz * 0.16);
        vec3 lit = mix(mix(dayHorizon, dayTop, 0.35) * 0.82, dayKey * 0.34 + dayHorizon * 0.55, clamp(0.5 + (c - edge) * 3.2, 0.0, 1.0));
        lit += dayGlow * pow(s, 12.0) * 0.5 * sunUp;
        col = mix(col, mix(lit, dayTop * 1.6, dayNight * 0.6), k * mix(0.82, 0.3, dayNight));
      }
      gl_FragColor = vec4(dayTone(col * 1.12), 1.0);
      #include <colorspace_fragment>
    }` });
}
