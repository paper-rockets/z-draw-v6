import * as THREE from 'three';
import type { StudioEngine } from './studioEngine';

/**
 * The scene's own (global) X / Y / Z axes as three thin lines through the middle: red, green, blue.
 * Shown all the time (faint) by Project menu > View > Global axis, and flashed briefly when a mirror axis is turned on.
 */
export type WorldAxis = 'x' | 'y' | 'z';

const KEY = 'zd.worldAxes';
const COLOUR: Record<WorldAxis, number> = { x: 0xe5484d, y: 0x46a758, z: 0x3e63dd };
const DIRECTION: Record<WorldAxis, THREE.Vector3> = {
  x: new THREE.Vector3(1, 0, 0),
  y: new THREE.Vector3(0, 1, 0),
  z: new THREE.Vector3(0, 0, 1),
};
const HALF_LENGTH = 3;
const RADIUS = 0.012;
const FLASH_MS = 900;

interface AxisLines { root: THREE.Group; meshes: Record<WorldAxis, THREE.Mesh>; always: boolean; flashUntil: Record<WorldAxis, number>; frame: number }
const lines = new WeakMap<StudioEngine, AxisLines>();

function linesFor(engine: StudioEngine): AxisLines {
  let found = lines.get(engine);
  if (found) return found;
  const root = new THREE.Group();
  root.name = 'world-axes';
  const meshes = {} as Record<WorldAxis, THREE.Mesh>;
  for (const axis of ['x', 'y', 'z'] as WorldAxis[]) {
    const mesh = new THREE.Mesh(
      new THREE.CylinderGeometry(RADIUS, RADIUS, HALF_LENGTH * 2, 8),
      new THREE.MeshBasicMaterial({ color: COLOUR[axis], transparent: true, depthTest: false, depthWrite: false, toneMapped: false }),
    );
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), DIRECTION[axis]);
    mesh.renderOrder = 999;
    mesh.visible = false;
    // Never part of a drawing: rays and picking skip it.
    mesh.raycast = () => {};
    root.add(mesh);
    meshes[axis] = mesh;
  }
  engine.scene.add(root);
  found = { root, meshes, always: false, flashUntil: { x: 0, y: 0, z: 0 }, frame: 0 };
  lines.set(engine, found);
  return found;
}

function refresh(engine: StudioEngine): void {
  const state = linesFor(engine);
  const now = performance.now();
  let animating = false;
  for (const axis of ['x', 'y', 'z'] as WorldAxis[]) {
    const mesh = state.meshes[axis];
    const left = state.flashUntil[axis] - now;
    const material = mesh.material as THREE.MeshBasicMaterial;
    if (state.always) {
      // Owner 2026-10-30: "way too visible" when left on; a faint guide (the mirror flash below stays strong).
      mesh.visible = true;
      material.opacity = 0.3;
    } else if (left > 0) {
      mesh.visible = true;
      material.opacity = Math.min(1, left / (FLASH_MS * 0.5));
      animating = true;
    } else {
      mesh.visible = false;
    }
  }
  engine.markDirty();
  if (animating && !state.frame) {
    state.frame = requestAnimationFrame(() => { state.frame = 0; refresh(engine); });
  }
}

// Owner 2026-10-30: "only on if I turn it on". The switch is no longer remembered: every start is off.
let axesOn = false;

export const readWorldAxesSetting = (): boolean => axesOn;

/** Project menu > View > Global axis: the three lines stay on screen until switched off (not remembered). */
export function setWorldAxesVisible(engine: StudioEngine | null | undefined, on: boolean): void {
  axesOn = on;
  if (!engine) return;
  linesFor(engine).always = on;
  refresh(engine);
}

/** At engine start: forget the old remembered choice (it kept the lines on after a reload) and start off. */
export function syncWorldAxes(engine: StudioEngine): void {
  try { localStorage.removeItem(KEY); } catch { /* nothing stored */ }
  setWorldAxesVisible(engine, axesOn);
}

/** Shows the given axes for under a second, then fades them out. */
export function flashWorldAxes(engine: StudioEngine | null | undefined, axes: WorldAxis[]): void {
  if (!engine || axes.length === 0) return;
  const state = linesFor(engine);
  const until = performance.now() + FLASH_MS;
  for (const axis of axes) state.flashUntil[axis] = until;
  refresh(engine);
}
