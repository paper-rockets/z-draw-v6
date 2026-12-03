// The open sea: Super Water's GPU FFT waves (three wave fields of 250 / 47 / 9 m), driven by two
// plain numbers like Water Pro: wind speed (m/s) and peak wavelength (m).
// Mesh: rings around the camera, small cells close by, big cells far away, out to the horizon.
import * as THREE from 'three';
import { createFFTOcean, PROFILES, CASCADES } from '../../js/fft-ocean.js';
import { createOceanMaterial } from './ocean-material.js';

const G = 9.81;
// JONSWAP: the peak frequency depends on wind and fetch. Pick the fetch that puts the peak at the
// wavelength asked for.  w_p = 22 (g^2/(U F))^(1/3)  and  lambda = 2 pi g / w_p^2
export function fetchFor(wind, peak) {
  const wp = Math.sqrt(2*Math.PI*G/peak);
  return G*G/(wind*Math.pow(wp/22, 3));
}

// ring mesh: `seg` cells around, rings growing by the same ratio so cells stay square
function ringGeometry(seg, r0 = 0.3, rMax = 9000) {
  const grow = 1 + 2*Math.PI/seg, radii = [0];
  for (let r = r0; r < rMax; r *= grow) radii.push(r);
  radii.push(rMax);
  const pos = new Float32Array(radii.length*seg*3), idx = [];
  radii.forEach((r, i) => {
    for (let j = 0; j < seg; j++) {
      const a = j/seg*Math.PI*2 + (i % 2)*Math.PI/seg;
      pos.set([Math.cos(a)*r, 0, Math.sin(a)*r], (i*seg + j)*3);
    }
  });
  for (let i = 0; i < radii.length - 1; i++) for (let j = 0; j < seg; j++) {
    const a = i*seg + j, b = i*seg + (j + 1) % seg, c = (i + 1)*seg + j, d = (i + 1)*seg + (j + 1) % seg;
    idx.push(a, b, c, b, d, c);   // counter-clockwise seen from above (faces up)
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setIndex(idx);
  return geo;
}

export function createOcean(renderer, { quality, terrainTex, mapSize, foamTex, wakeTex, sky }) {
  const profiles = structuredClone(PROFILES);
  const P = profiles.ocean;
  P.scale = 1.0; P.chop = 1.3; P.spread = 4;
  const uStorm = { value: 0 };                     // spectrum = 'calm' slot only (we set it directly)
  let fft = createFFTOcean(renderer, { uStorm }, { size: quality.fft, profiles, anisotropy: quality.aniso ?? 1 });
  const material = createOceanMaterial({ terrainTex, mapSize, foamTex, wakeTex, sky });
  const u = material.uniforms;
  u.uL.value.set(...CASCADES);
  const detail = q => { if (q.fade) u.uFade.value.set(...q.fade); if (q.flat) u.uFlat.value = q.flat; };
  detail(quality);
  const mesh = new THREE.Mesh(ringGeometry(quality.seg), material);
  mesh.frustumCulled = false;
  mesh.renderOrder = 0;

  let wind = 15, peak = 47, swell = 0, pending = 0;
  function applySpectrum() {
    const fetch = Math.min(Math.max(fetchFor(wind, peak), 500), 2e6);
    P.calm = { wind, fetch }; P.storm = { wind, fetch };
    // swell: long smooth waves from far away, about 2.3x the wind waves' length, coming in 35 degrees
    // off the wind; tall but gentle, so they lift the sea (and the ship) without extra whitecaps
    P.swell = { height: swell, length: THREE.MathUtils.clamp(peak*2.3, 70, 220), angle: 0.6, spread: 14 };
    // whitecaps: a calm sea only foams on the very steepest folds, a gale foams everywhere
    const w = THREE.MathUtils.clamp((wind - 5)/20, 0, 1);
    // (foam where the surface squeezes below this; 1 = flat, lower = folding over)
    P.foamCalm = P.foamStorm = 0.6 + 0.27*w;
    P.foamLife = [1.2 + 1.8*w, 1.2 + 1.8*w];
    fft.rebuild();
  }
  function setWaves(newWind, newPeak, newSwell = swell) {
    wind = newWind; peak = newPeak; swell = newSwell;
    clearTimeout(pending); pending = setTimeout(applySpectrum, 60);   // slider drags: rebuild once
  }
  function setQuality(q) {
    fft.setSize(q.fft, q.aniso ?? 1); detail(q);
    mesh.geometry.dispose(); mesh.geometry = ringGeometry(q.seg);
  }
  function update(t, dt, camera) {
    fft.update(t, dt);
    for (let c = 0; c < 3; c++) { u['tDisp' + c].value = fft.disp[c]; u['tSlope' + c].value = fft.slope[c]; }
    u.uTime.value = t;
    mesh.position.set(camera.position.x, 0, camera.position.z);
  }
  applySpectrum();
  return {
    mesh, material, uniforms: u, setWaves, setQuality, update,
    // wave shape for the editor: chop (crest sharpness) works at once; spread needs rebuild()
    shape: P, rebuild: () => fft.rebuild(),
    get wind() { return wind; }, get peak() { return peak; }, get swell() { return swell; },
    // CPU wave height (strongest 256 waves) for floating things and the camera
    heightAt: (x, z, t) => fft.heightAt(x, z, t, 0),
    // the same, but where the drawn (sideways-pushed) surface really is: for the boat's floating points
    surfaceAt: (x, z, t) => fft.surfaceAt(x, z, t, 0),
  };
}
