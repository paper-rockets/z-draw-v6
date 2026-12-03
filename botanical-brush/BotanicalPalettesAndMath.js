// BotanicalPalettesAndMath.js
import * as THREE from 'three';

/**
 * Deterministic 32-bit PRNG (Mulberry32) for reproducible strokes and serialization.
 */
export class SeededRandom {
  constructor(seed = 1337) {
    this.seed = (seed >>> 0) || 1;
  }

  next() {
    let t = (this.seed += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  range(min, max) {
    return min + (max - min) * this.next();
  }

  nextFloat(min = 0, max = 1) {
    return this.range(min, max);
  }

  int(min, max) {
    return Math.floor(this.range(min, max + 1));
  }

  pick(array) {
    return array[Math.floor(this.next() * array.length)];
  }
}

/**
 * Curated painterly botanical palettes with bright, luminouscenters,
 * two-tone petal gradients, poppy eye blotches, and orchid lip accents.
 */
export const BOTANICAL_PALETTES = {
  meadowStorybook: {
    name: 'Meadow Storybook',
    stems: ['#588250', '#4d7548', '#668f5c'],
    leaves: [
      { base: '#4d7849', tip: '#8ec27e' },
      { base: '#578550', tip: '#9ccf8a' },
      { base: '#456e45', tip: '#80b074' }
    ],
    flowers: [
      { base: '#d95f69', tip: '#fad4d6', center: '#f5b942', blotch: '#3b1d26', lip: '#b83253' },
      { base: '#6382c7', tip: '#d7e6fc', center: '#f7d154', blotch: '#2b3966', lip: '#485aa8' },
      { base: '#e8b44c', tip: '#fff7db', center: '#d9722b', blotch: '#5c2c12', lip: '#c95924' },
      { base: '#a06eb5', tip: '#f0dff7', center: '#f7c54d', blotch: '#3c214a', lip: '#7d3894' },
      { base: '#e3563e', tip: '#ffab8c', center: '#e8a838', blotch: '#2b1615', lip: '#9e2a2b' }
    ]
  },
  cottagePastel: {
    name: 'Cottage Pastel',
    stems: ['#5e8562', '#527856', '#6c946e'],
    leaves: [
      { base: '#547d59', tip: '#96c295' },
      { base: '#608a64', tip: '#a6d1a3' }
    ],
    flowers: [
      { base: '#e88b7f', tip: '#ffefeb', center: '#eba83b', blotch: '#592e29', lip: '#c95563' },
      { base: '#de87a8', tip: '#fdf0f5', center: '#f0c351', blotch: '#522638', lip: '#b5487a' },
      { base: '#7ba3cc', tip: '#ebf3fc', center: '#f2da61', blotch: '#2c425e', lip: '#4f74a8' },
      { base: '#e0c98a', tip: '#ffffff', center: '#d6952f', blotch: '#57421b', lip: '#c97a38' }
    ]
  },
  twilightBotanica: {
    name: 'Twilight Botanica',
    stems: ['#456e61', '#3b6155', '#527d6f'],
    leaves: [
      { base: '#3d665a', tip: '#78a897' },
      { base: '#487366', tip: '#88baa6' }
    ],
    flowers: [
      { base: '#5668b5', tip: '#c2d0fa', center: '#f7cf6d', blotch: '#1e2547', lip: '#3b438c' },
      { base: '#9e5084', tip: '#f2cae5', center: '#fae878', blotch: '#36152c', lip: '#70245c' },
      { base: '#d45964', tip: '#fad7da', center: '#eba842', blotch: '#3b1217', lip: '#992638' },
      { base: '#5f9c95', tip: '#d2f2ee', center: '#f0bc51', blotch: '#1f403c', lip: '#38736c' }
    ]
  },
  goldenHerbarium: {
    name: 'Golden Herbarium',
    stems: ['#697a4a', '#5a6b3e', '#798c58'],
    leaves: [
      { base: '#5d6e42', tip: '#9fb579' },
      { base: '#6c7d4f', tip: '#b0c789' }
    ],
    flowers: [
      { base: '#db562e', tip: '#fac49e', center: '#ebb042', blotch: '#2b140d', lip: '#942911' },
      { base: '#e08f2b', tip: '#faebb9', center: '#b85d25', blotch: '#45220d', lip: '#b35412' },
      { base: '#dec06b', tip: '#fcf9eb', center: '#c97a2b', blotch: '#4f3314', lip: '#a86420' },
      { base: '#a35043', tip: '#f2bcb1', center: '#f0be4d', blotch: '#381712', lip: '#75241c' }
    ]
  }
};

/**
 * Sanitizes hex strings and applies subtle organic HSV pigment variation.
 */
export function jitterColor(hexString, rng, hueShift = 0.02, satShift = 0.05, lightShift = 0.05) {
  let cleanHex = '#fff8eb';
  if (typeof hexString === 'string') {
    const match = hexString.match(/#[0-9a-fA-F]{6}/);
    if (match) cleanHex = match[0];
  }
  const color = new THREE.Color(cleanHex);
  const hsl = { h: 0, s: 0, l: 0 };
  color.getHSL(hsl);
  hsl.h = (hsl.h + rng.range(-hueShift, hueShift) + 1.0) % 1.0;
  hsl.s = THREE.MathUtils.clamp(hsl.s + rng.range(-satShift, satShift), 0.18, 0.95);
  hsl.l = THREE.MathUtils.clamp(hsl.l + rng.range(-lightShift, lightShift), 0.22, 0.96);
  color.setHSL(hsl.h, hsl.s, hsl.l);
  return color;
}

/**
 * Computes twist-free Parallel Transport (Bishop) Frames along a THREE.Curve.
 */
export function computeParallelTransportFrames(curve, segments, initialNormal = null) {
  const points = [];
  const tangents = [];
  const normals = [];
  const binormals = [];
  const uValues = [];

  for (let i = 0; i <= segments; i++) {
    const u = i / segments;
    uValues.push(u);
    points.push(curve.getPointAt(u));
    tangents.push(curve.getTangentAt(u).normalize());
  }

  const t0 = tangents[0];
  const n0 = new THREE.Vector3();
  if (initialNormal && initialNormal.lengthSq() > 0.001) {
    n0.copy(initialNormal).projectOnPlane(t0);
  }
  if (n0.lengthSq() < 0.001) {
    const up = Math.abs(t0.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
    n0.crossVectors(t0, up);
  }
  n0.normalize();
  const b0 = new THREE.Vector3().crossVectors(t0, n0).normalize();

  normals.push(n0);
  binormals.push(b0);

  const rotAxis = new THREE.Vector3();
  const quat = new THREE.Quaternion();

  for (let i = 1; i <= segments; i++) {
    const prevT = tangents[i - 1];
    const curT = tangents[i];
    const nextN = normals[i - 1].clone();

    rotAxis.crossVectors(prevT, curT);
    const sinAngle = rotAxis.length();
    if (sinAngle > 1e-5) {
      rotAxis.normalize();
      const cosAngle = THREE.MathUtils.clamp(prevT.dot(curT), -1, 1);
      quat.setFromAxisAngle(rotAxis, Math.atan2(sinAngle, cosAngle));
      nextN.applyQuaternion(quat);
    }
    nextN.projectOnPlane(curT).normalize();
    const nextB = new THREE.Vector3().crossVectors(curT, nextN).normalize();

    normals.push(nextN);
    binormals.push(nextB);
  }

  return { points, tangents, normals, binormals, uValues };
}
