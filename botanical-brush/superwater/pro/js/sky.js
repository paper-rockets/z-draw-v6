// Sky: one shared colour function (SKY_GLSL) used by the sky dome AND by the water's reflection,
// so sea and sky always meet with no line. Clouds are a flat layer high up, drawn only on the dome
// (the water gets a cheap darkening for cloud cover instead of tracing clouds).
// Portable: SKY_GLSL is plain GLSL with only the uniforms listed in SKY_UNIFORMS.
import * as THREE from 'three';
import { SAFE_HASH_GLSL } from './water-glsl.js';

export const SKY_UNIFORMS = {
  uSunDir: { value: new THREE.Vector3(0.3, 0.5, -0.8).normalize() },
  uSunColor: { value: new THREE.Color(1, 0.95, 0.85) },   // light colour * strength (sun or moon)
  uZenith: { value: new THREE.Color(0.18, 0.38, 0.7) },
  uHorizon: { value: new THREE.Color(0.62, 0.74, 0.86) },
  uGlow: { value: new THREE.Color(0, 0, 0) },              // warm band toward the sun (dawn / sunset)
  uSunSize: { value: 1 },                                   // 0 hides the disc (overcast)
  uCloudCover: { value: 0.35 },
  uCloudColor: { value: new THREE.Color(1, 1, 1) },
  uCloudDark: { value: new THREE.Color(0.5, 0.55, 0.62) },
  uFlash: { value: 0 },                                     // lightning 0..1
  uSkyTime: { value: 0 },
  uStars: { value: 0 },
};

export const SKY_GLSL = /* glsl */`
uniform vec3 uSunDir, uSunColor, uZenith, uHorizon, uGlow, uCloudColor, uCloudDark;
uniform float uSunSize, uCloudCover, uFlash, uSkyTime, uStars;
// sky colour in direction d (no clouds). Below the horizon it keeps the horizon colour.
vec3 skyColor(vec3 d){
  float y = max(d.y, 0.0);
  vec3 col = mix(uHorizon, uZenith, pow(1.0 - exp(-y*4.0), 1.2));
  float side = 0.5 + 0.5*dot(normalize(d.xz + 1e-4), normalize(uSunDir.xz + 1e-4));
  col += uGlow * side*side*side * exp(-y*5.0);
  float mu = max(dot(d, uSunDir), 0.0);
  col += uSunColor * (pow(mu, 8.0)*0.06 + pow(mu, 64.0)*0.18) * uSunSize;
  // overcast: the whole sky goes towards the cloud underside colour
  col = mix(col, uCloudDark*1.15, smoothstep(0.55, 1.0, uCloudCover)*0.85);
  return col + vec3(0.55, 0.6, 0.75)*uFlash;
}
${SAFE_HASH_GLSL}
#ifdef SAFE_HASH
float skyHash(vec2 p){ return safeHash(p); }
#else
float skyHash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7)))*43758.5453); }
#endif
float skyNoise(vec2 p){
  vec2 i = floor(p), f = fract(p); f = f*f*(3.0 - 2.0*f);
  return mix(mix(skyHash(i), skyHash(i + vec2(1, 0)), f.x), mix(skyHash(i + vec2(0, 1)), skyHash(i + vec2(1, 1)), f.x), f.y);
}
// cloud layer: returns rgb = cloud colour, a = cover
vec4 skyClouds(vec3 d){
  if (d.y < 0.01 || uCloudCover < 0.02) return vec4(0.0);
  vec2 p = d.xz/(d.y + 0.08)*1.6 + vec2(uSkyTime*0.006, uSkyTime*0.002);
  float n = 0.0, a = 0.5, f = 1.0;
  int oct = uSkyTime < -1e9 ? 0 : 5;           // loop count the compiler cannot know (fast compile)
  for (int i = 0; i < oct; i++){ n += a*skyNoise(p*f); f *= 2.03; a *= 0.5; p += vec2(3.1, 1.7); }
  // (a heavy cover gets softer edges: one grey ceiling with darker lumps, not hard blobs)
  float c = smoothstep(1.0 - uCloudCover, 1.0 - uCloudCover + 0.35 + 0.45*smoothstep(0.6, 1.0, uCloudCover), n);
  c *= smoothstep(0.01, 0.12, d.y);
  // lit side toward the sun, darker thick middles, silver edges
  float mu = max(dot(d, uSunDir), 0.0);
  vec3 col = mix(uCloudColor, uCloudDark, smoothstep(0.3, 1.0, c)*0.8);
  col += uSunColor * pow(mu, 12.0) * (1.0 - c) * 0.6 * uSunSize;
  return vec4(col + vec3(0.8, 0.85, 1.0)*uFlash*0.8, c);
}`;

// safeHash: phone-safe noise (Pro); Toon keeps the old one
export function createSky({ safeHash = false } = {}) {
  const mat = new THREE.ShaderMaterial({ defines: safeHash ? { SAFE_HASH: '' } : {},
    uniforms: SKY_UNIFORMS,
    vertexShader: /* glsl */`varying vec3 vDir;
      void main(){ vDir = position; vec4 p = projectionMatrix*modelViewMatrix*vec4(position, 1.0); gl_Position = p.xyww; }`,
    fragmentShader: /* glsl */`varying vec3 vDir;
      ${SKY_GLSL}
      void main(){
        vec3 d = normalize(vDir);
        vec3 col = skyColor(d);
        float mu = dot(d, uSunDir);
        col += uSunColor * smoothstep(0.9993, 0.9997, mu) * 6.0 * uSunSize;     // sun / moon disc
        if (uStars > 0.0 && d.y > 0.0){
          vec3 g = floor(d*260.0);                      // cells on the sphere: no rows
          float s = step(0.9965, skyHash(g.xy + g.z*17.13))*smoothstep(0.5, 0.0, length(fract(d*260.0) - 0.5));
          col += vec3(s)*uStars*smoothstep(0.0, 0.3, d.y)*(1.0 - uCloudCover);
        }
        vec4 cl = skyClouds(d);
        col = mix(col, cl.rgb, cl.a);
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
    side: THREE.BackSide, depthWrite: false,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(9000, 48, 24), mat);
  mesh.frustumCulled = false; mesh.renderOrder = -10;
  return mesh;
}
