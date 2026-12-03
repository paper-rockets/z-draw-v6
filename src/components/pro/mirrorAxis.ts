import type { SymmetryMode } from '../../types';
import type { StudioEngine } from '../../core/studioEngine';
import { getMultiMirrorAxes } from '../../core/multiMirror';
import { flashWorldAxes } from '../../core/worldAxes';

/** Mirror X / Y / Z: any mix of the three straight planes through the middle of the scene,
 *  shown as guides. The Mirror menu and the stylus quick menu both use this, so they always agree. */
export type MirrorAxis = 'x' | 'y' | 'z';

const AXIS_NORMAL: Record<MirrorAxis, { x: number; y: number; z: number }> = {
  x: { x: 1, y: 0, z: 0 },
  y: { x: 0, y: 1, z: 0 },
  z: { x: 0, y: 0, z: 1 },
};

/** Turns the mirror on for a set of axes (empty = off) and tells the app the new symmetry. */
export const applyMirrorAxes = (
  engine: StudioEngine | null | undefined,
  axes: MirrorAxis[],
  onSelectSymmetry?: (mode: SymmetryMode) => void,
) => {
  if (axes.length === 0) {
    engine?.toggleCustomMirrorPlane(false);
    onSelectSymmetry?.('none');
    return;
  }
  const before = currentMirrorAxes(engine);
  engine?.setMirrorAxes(axes);
  onSelectSymmetry?.('custom_plane'); // the lines drawn from now on get their mirrored copies
  flashWorldAxes(engine, axes.filter((a) => !before.includes(a))); // the axis that was just turned on flashes red / green / blue
};

/** Turns the mirror on for one axis (or off with null). */
export const applyMirrorAxis = (
  engine: StudioEngine | null | undefined,
  axis: MirrorAxis | null,
  onSelectSymmetry?: (mode: SymmetryMode) => void,
) => applyMirrorAxes(engine, axis ? [axis] : [], onSelectSymmetry);

/** Which of X / Y / Z the mirror is on now (any mix), if it is the straight planes through the middle. */
export const currentMirrorAxes = (engine: StudioEngine | null | undefined, symmetry?: SymmetryMode): MirrorAxis[] => {
  if (!engine?.customMirrorEnabled || (symmetry !== undefined && symmetry !== 'custom_plane')) return [];
  const multi = getMultiMirrorAxes();
  if (multi.length > 0) return [...multi];
  if (engine.customMirrorOrigin.lengthSq() > 1e-8) return [];
  const n = engine.customMirrorNormal;
  for (const axis of ['x', 'y', 'z'] as MirrorAxis[]) {
    const a = AXIS_NORMAL[axis];
    if (Math.abs(Math.abs(n.x * a.x + n.y * a.y + n.z * a.z) - 1) < 1e-4) return [axis];
  }
  return [];
};

/** The one axis the mirror is on, or null when it is off, a custom plane, or several axes. */
export const currentMirrorAxis = (engine: StudioEngine | null | undefined, symmetry?: SymmetryMode): MirrorAxis | null => {
  const axes = currentMirrorAxes(engine, symmetry);
  return axes.length === 1 ? axes[0] : null;
};
