import * as THREE from 'three';

export type PlanePreset = 'ground' | 'front' | 'side';

/** Direction the face of a drawing sheet looks for each Paper Rockets plane (ground, front, side). */
export function presetFacing(kind: PlanePreset): THREE.Vector3 {
  if (kind === 'ground') return new THREE.Vector3(0, 1, 0);
  if (kind === 'side') return new THREE.Vector3(1, 0, 0);
  return new THREE.Vector3(0, 0, 1);
}

/** Turn that makes a sheet (whose face looks along +Z) face the preset direction. */
export function presetQuaternion(kind: PlanePreset): THREE.Quaternion {
  return new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), presetFacing(kind));
}
