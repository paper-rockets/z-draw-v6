// Time of day + preset -> sun/moon, sky colours, lights, haze and water colours.
// Sky colours are keyed by how high the sun is, then tinted by the preset.
import * as THREE from 'three';

// [sun height (sine of elevation), zenith, horizon, light colour, light strength, glow]
const KEYS = [
  [-0.35, '#050b1c', '#15223a', '#a8bce6', 0.7, '#000000'],   // night (moonlight)
  [-0.08, '#101a3a', '#4a4c6c', '#a8b4dc', 0.55, '#3a1a20'],   // dusk
  [0.0, '#1d2a52', '#f08a52', '#ff8a4a', 1.2, '#b0451c'],      // sunset
  [0.12, '#2c4f8c', '#f2b98a', '#ffc28a', 2.2, '#7a3a14'],     // golden hour
  [0.35, '#2b5ea8', '#a9c6e0', '#fff3e0', 3.0, '#120a04'],     // morning / afternoon
  [0.9, '#2156a8', '#9cc2e6', '#fffaf2', 3.3, '#000000'],      // noon
];
const c = s => new THREE.Color(s);
const KC = KEYS.map(([e, z, h, l, k, g]) => ({ e, z: c(z), h: c(h), l: c(l), k, g: c(g) }));

export function sunDirection(hour, out = new THREE.Vector3()) {
  const a = (hour - 6)/12*Math.PI;                 // 6:00 rise, 18:00 set
  const elev = THREE.MathUtils.clamp(Math.sin(a)*1.05, -1, 1), az = a*0.9 + 0.6;
  return out.set(Math.cos(az)*Math.cos(Math.asin(elev)), elev, -Math.sin(az)).normalize();
}

export function applyAtmosphere({ hour, preset, clouds, sky, ocean, lights, scene, renderer }) {
  const sun = sunDirection(hour);
  const night = sun.y < -0.05;
  // the moon takes over at night, on the opposite side
  const light = night ? sun.clone().negate().setY(Math.max(-sun.y, 0.25)).normalize() : sun;
  const e = THREE.MathUtils.clamp(sun.y, KC[0].e, KC[KC.length - 1].e);
  let i = 0; while (i < KC.length - 2 && e > KC[i + 1].e) i++;
  const A = KC[i], B = KC[i + 1], t = (e - A.e)/(B.e - A.e);
  const tint = c(preset.skyTint), gloom = Math.max(preset.gloom, THREE.MathUtils.smoothstep(clouds, 0.6, 1.0));
  const grey = new THREE.Color().lerpColors(A.h, B.h, t).multiply(tint);
  const lum = grey.r*0.3 + grey.g*0.55 + grey.b*0.15;
  const u = sky;
  u.uZenith.value.lerpColors(A.z, B.z, t).multiply(tint).lerp(new THREE.Color(lum*0.7, lum*0.74, lum*0.8), gloom*0.75);
  u.uHorizon.value.lerpColors(A.h, B.h, t).multiply(tint).lerp(new THREE.Color(lum*0.9, lum*0.93, lum*0.97), gloom*0.8);
  // heavy cloud: the whole sky gets darker, not just greyer
  u.uZenith.value.multiplyScalar(1 - 0.5*gloom); u.uHorizon.value.multiplyScalar(1 - 0.42*gloom);
  u.uGlow.value.lerpColors(A.g, B.g, t).multiplyScalar(1 - gloom);
  const strength = (A.k + (B.k - A.k)*t)*(1 - gloom*0.72);
  u.uSunColor.value.lerpColors(A.l, B.l, t).lerp(c('#d8dde2'), gloom*0.6).multiplyScalar(strength);
  u.uSunDir.value.copy(light);
  u.uSunSize.value = 1 - gloom*0.9;
  u.uCloudCover.value = clouds;
  const day = THREE.MathUtils.smoothstep(sun.y, -0.15, 0.2);
  u.uCloudColor.value.set(1, 1, 1).multiplyScalar(0.15 + 0.85*day).lerp(u.uHorizon.value, 0.25);
  u.uCloudDark.value.copy(u.uHorizon.value).multiplyScalar(0.55 + 0.2*day).lerp(c('#4a5560').multiplyScalar(0.1 + 0.9*day), gloom*0.7);
  u.uStars.value = THREE.MathUtils.smoothstep(-sun.y, 0.0, 0.25);

  // lights for the ship and island (standard materials)
  lights.sun.position.copy(light).multiplyScalar(500);
  lights.sun.color.copy(u.uSunColor.value).multiplyScalar(1/Math.max(strength, 1e-3));
  lights.sun.intensity = strength*0.9;
  lights.hemi.color.copy(u.uZenith.value).lerp(u.uHorizon.value, 0.5);
  lights.hemi.groundColor.copy(c(preset.deep));
  lights.hemi.intensity = 0.9 + 1.2*day;
  // water
  const o = ocean.uniforms;
  o.uDeep.value.set(preset.deep); o.uScatter.value.set(preset.scatter); o.uShallow.value.set(preset.shallow);
  o.uAmbient.value.copy(u.uZenith.value).lerp(u.uHorizon.value, 0.55).multiplyScalar(0.9);
  o.uFog.value = preset.fog;
  o.uFoamAmount.value = preset.foam;
  scene.fog.color.copy(u.uHorizon.value);
  scene.fog.density = 1/preset.fog;
  renderer.toneMappingExposure = preset.exposure;
  return { sun, light, night };
}
