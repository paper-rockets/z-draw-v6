// Shared helpers and reusable scratch objects for StudioEngine and its split-out parts (moved from studioEngine.ts).
import * as THREE from 'three';
import { RefitOptions } from './strokeFitting';

/**
 * Predictive Stroke levels 1 to 5. Each step decimates a little harder, allows
 * the fitted curve to sit a little further from the drawn samples, and averages
 * over a wider window first -- so level 1 keeps almost every wiggle and level 5
 * keeps only the gesture.
 */
export const REFIT_LEVELS: RefitOptions[] = [
  { simplifyRatio: 0.006, errorRatio: 0.004, smoothRatio: 0.004, cornerAngle: THREE.MathUtils.degToRad(68) },
  { simplifyRatio: 0.010, errorRatio: 0.006, smoothRatio: 0.008, cornerAngle: THREE.MathUtils.degToRad(68) },
  { simplifyRatio: 0.014, errorRatio: 0.009, smoothRatio: 0.013, cornerAngle: THREE.MathUtils.degToRad(68) },
  { simplifyRatio: 0.020, errorRatio: 0.013, smoothRatio: 0.019, cornerAngle: THREE.MathUtils.degToRad(68) },
  { simplifyRatio: 0.028, errorRatio: 0.020, smoothRatio: 0.027, cornerAngle: THREE.MathUtils.degToRad(68) },
];

// Reusable scratch objects for high-performance zero-allocation raycasting
export const _pA = new THREE.Vector3();
export const _pB = new THREE.Vector3();
export const _pC = new THREE.Vector3();
export const _nA = new THREE.Vector3();
export const _nB = new THREE.Vector3();
export const _nC = new THREE.Vector3();
export const _localHit = new THREE.Vector3();
export const _baryCoord = new THREE.Vector3();
export const _interpolatedNorm = new THREE.Vector3();
export const _invObjMatrix = new THREE.Matrix4();
export const _camDirScratch = new THREE.Vector3();

// Additional scratch objects shared by the per-frame loop and the raycast hot path.
// Every one of these replaces an allocation that previously happened per frame or
// per pointer sample (raycastModel runs up to 48x per pointer move while drawing).
export const _ndcScratch = new THREE.Vector2();
export const _cameraOffset = new THREE.Vector3();
export const _viewDirScratch = new THREE.Vector3();
export const _worldNormalScratch = new THREE.Vector3();

/** Pixel distance from (px, py) to the segment (ax, ay)-(bx, by). */
/** Smallest outline that wraps a set of screen points (Andrew's monotone chain). */
export const convexHull2D = (input: { x: number; y: number }[]): { x: number; y: number }[] => {
  if (input.length < 4) return input;
  const pts = [...input].sort((a, b) => (a.x === b.x ? a.y - b.y : a.x - b.x));
  const cross = (o: { x: number; y: number }, a: { x: number; y: number }, b: { x: number; y: number }) =>
    (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const half = (source: { x: number; y: number }[]) => {
    const out: { x: number; y: number }[] = [];
    for (const p of source) {
      while (out.length >= 2 && cross(out[out.length - 2], out[out.length - 1], p) <= 0) out.pop();
      out.push(p);
    }
    out.pop();
    return out;
  };
  const hull = [...half(pts), ...half([...pts].reverse())];
  return hull.length >= 3 ? hull : input;
};

export function distanceToSegment(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  const t = lenSq > 0 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq)) : 0;
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}
export const _worldPointScratch = new THREE.Vector3();
export const _localPointScratch = new THREE.Vector3();
export const _localNormalScratch = new THREE.Vector3();
export const _invModelMatrix = new THREE.Matrix4();
export const _planeNormalScratch = new THREE.Vector3();
export const _planeCenterScratch = new THREE.Vector3();
export const _planeScratch = new THREE.Plane();
export const _rayHitScratch = new THREE.Vector3();
export const _uvScratch = new THREE.Vector2();
export const _panForward = new THREE.Vector3();
export const _panRight = new THREE.Vector3();
export const _panUp = new THREE.Vector3();
export const _cursorUp = new THREE.Vector3(0, 0, 1);
export const _cursorQuat = new THREE.Quaternion();
export const _cursorNormal = new THREE.Vector3();
export const _tipScreen = new THREE.Vector3();
export const _tipEdge = new THREE.Vector3();
export const _tipRight = new THREE.Vector3();

// Canonical view axes for perfect-view detection (previously reallocated every frame).
export const _AXIS_FRONT = new THREE.Vector3(0, 0, -1);
export const _AXIS_BACK = new THREE.Vector3(0, 0, 1);
export const _AXIS_TOP = new THREE.Vector3(0, -1, 0);
export const _AXIS_BOTTOM = new THREE.Vector3(0, 1, 0);
export const _AXIS_RIGHT = new THREE.Vector3(-1, 0, 0);
export const _AXIS_LEFT = new THREE.Vector3(1, 0, 0);

// Seam-bridging micro-jitter offsets, hoisted out of the raycast miss path.
export const _SEAM_JITTER: ReadonlyArray<readonly [number, number]> = [
  [0.0018, 0],
  [-0.0018, 0],
  [0, 0.0018],
  [0, -0.0018],
  [0.00126, 0.00126],
  [-0.00126, -0.00126],
];
