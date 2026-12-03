// The land and sky of the Living Meadow page, in one place so the Plant Sets page can show the same land
// (owner 2026-12-01 'i dont see options in sandbox to pull the terrain view', 'Yes, add the switch'). Sandbox only.
import * as THREE from 'three';
import { groundMaterial, skyMaterial } from './dayLight';

/** Flat out to this far from the middle (where you plant), hills beyond. */
export const FLAT = 13;
export const hill = (x: number, z: number) => {
  const r = Math.hypot(x, z), out = THREE.MathUtils.smoothstep(r, FLAT, 70);
  return out * (4.5 + 3.4 * Math.sin(x * 0.055 + 1.3) + 3.1 * Math.sin(z * 0.047 + 0.4) + 2.2 * Math.sin((x + z) * 0.09)) + THREE.MathUtils.smoothstep(r, 60, 150) * 9;
};

export function buildSky(): THREE.Mesh {
  const sky = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 3), skyMaterial());
  sky.frustumCulled = false; sky.renderOrder = -10;
  return sky;
}

export function buildGround(): THREE.Mesh {
  const rings = 46, spokes = 96, pos: number[] = [], idx: number[] = [];
  for (let i = 0; i <= rings; i++) for (let k = 0; k <= spokes; k++) {
    const r = 170 * Math.pow(i / rings, 2.2), a = (k / spokes) * Math.PI * 2, x = Math.cos(a) * r, z = Math.sin(a) * r;
    pos.push(x, hill(x, z) - 0.006, z);
    if (i < rings && k < spokes) { const q = i * (spokes + 1) + k, n = q + spokes + 1; idx.push(q, q + 1, n, q + 1, n + 1, n); }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
  const m = new THREE.Mesh(g, groundMaterial()); m.frustumCulled = false; m.renderOrder = -5;
  return m;
}
