import * as THREE from 'three';
import type { StrokePoint } from '../types';

/**
 * Mirror on X, Y and Z together. Any mix of the three straight planes through the middle of the
 * scene can be on. Two axes make 4 copies of a line, three axes make 8: copy number `index` is
 * flipped on the axes whose bit is set in `index` (bit 0 = first axis in the list, and so on).
 * Copy 0 is always the line as drawn.
 */
export type MirrorAxisName = 'x' | 'y' | 'z';

let activeAxes: MirrorAxisName[] = [];

export const getMultiMirrorAxes = (): MirrorAxisName[] => activeAxes;

export const setMultiMirrorAxes = (axes: MirrorAxisName[]): void => {
  const order: MirrorAxisName[] = ['x', 'y', 'z'];
  activeAxes = order.filter((a) => axes.includes(a));
};

/** How many copies a line gets while axes are on (1 line + its mirrors); 0 when no axes are set. */
export const multiMirrorCount = (): number => (activeAxes.length > 0 ? 1 << activeAxes.length : 0);

/** Flips one stroke point for copy number `index`, in place. */
export const flipPointForCopy = (p: StrokePoint, index: number): void => {
  for (let bit = 0; bit < activeAxes.length; bit++) {
    if (!(index & (1 << bit))) continue;
    const a = activeAxes[bit];
    p.position[a] = -p.position[a];
    p.normal[a] = -p.normal[a];
  }
};

// ---- Guide planes for the axes after the first one (the first uses the normal mirror guide) ----

let extraGroup: THREE.Group | null = null;

const clearExtraGuides = () => {
  if (!extraGroup) return;
  extraGroup.traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.geometry) m.geometry.dispose();
    if (m.material) (m.material as THREE.Material).dispose();
  });
  extraGroup.parent?.remove(extraGroup);
  extraGroup = null;
};

/** Forget the axes and remove the extra guide planes (a custom plane or Off takes over). */
export const clearMultiMirror = (): void => {
  activeAxes = [];
  clearExtraGuides();
};

/** Shows one plane per axis after the first, in the same look as the normal mirror guide. */
export const showExtraMirrorGuides = (guideRoot: THREE.Group, axes: MirrorAxisName[]): void => {
  clearExtraGuides();
  if (axes.length < 2) return;
  extraGroup = new THREE.Group();
  extraGroup.name = 'MultiMirrorGuides';
  for (const axis of axes.slice(1)) {
    const mat = new THREE.MeshStandardMaterial({
      color: 0x818cf8,
      emissive: 0x4f46e5,
      emissiveIntensity: 0.2,
      roughness: 0.2,
      metalness: 0.1,
      transparent: true,
      opacity: 0.4,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2.5, 2.5, 8, 8), mat);
    mesh.renderOrder = 4;
    const grid = new THREE.GridHelper(2.5, 10, 0xa5b4fc, 0x6366f1);
    grid.rotation.x = Math.PI / 2;
    mesh.add(grid);
    const n = new THREE.Vector3(axis === 'x' ? 1 : 0, axis === 'y' ? 1 : 0, axis === 'z' ? 1 : 0);
    mesh.lookAt(n);
    extraGroup.add(mesh);
  }
  guideRoot.add(extraGroup);
};
