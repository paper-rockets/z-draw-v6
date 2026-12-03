// Geometry for the small arrows tool: where its parts sit on screen, and which part a finger is on.
// Everything is drawn flat (2D) from the real 3D camera, so the tool costs almost nothing per frame.
import * as THREE from 'three';

export type Part = 'X' | 'Y' | 'Z' | 'turn' | 'tilt' | 'size';
export interface Pt { x: number; y: number }
export interface View { camera: THREE.Camera; left: number; top: number; width: number; height: number }

// sizes in screen pixels
export const GAP = 8, ARROW = 40, TIP = 10, TURN_R = 74, TILT_R = 56, GRAB = 14, BOX = 8, MIN_ARROW = 16;
export const COLORS: Record<Part, string> = { X: '#e5484d', Y: '#46c46e', Z: '#3e8ef7', turn: '#8a9099', tilt: '#8a9099', size: '#2b2d31' };

export const UP = new THREE.Vector3(0, 1, 0);

export function project(v: View, p: THREE.Vector3): Pt | null {
  const n = p.clone().project(v.camera);
  if (n.z > 1 || n.z < -1) return null;
  return { x: v.left + (n.x + 1) / 2 * v.width, y: v.top + (1 - n.y) / 2 * v.height };
}

/** World length of one screen pixel at the distance of point c. */
export function unitsPerPx(v: View, c: THREE.Vector3): number {
  const cam = v.camera as THREE.PerspectiveCamera & THREE.OrthographicCamera;
  if (cam.isOrthographicCamera) return (cam.top - cam.bottom) / (cam.zoom || 1) / v.height;
  const d = cam.getWorldPosition(new THREE.Vector3()).distanceTo(c);
  return 2 * d * Math.tan(THREE.MathUtils.degToRad(cam.fov) / 2) / v.height;
}

/** The ray under a screen spot. */
export function rayAt(v: View, x: number, y: number, ray = new THREE.Raycaster()): THREE.Ray {
  ray.setFromCamera(new THREE.Vector2((x - v.left) / v.width * 2 - 1, -((y - v.top) / v.height) * 2 + 1), v.camera);
  return ray.ray;
}

/** How far along the line base + t * dir the finger is (closest point to the finger's ray), or null. */
export function along(v: View, dir: THREE.Vector3, base: THREE.Vector3, x: number, y: number): number | null {
  const r = rayAt(v, x, y), w = base.clone().sub(r.origin);
  const b = dir.dot(r.direction), den = 1 - b * b;
  return den < 1e-4 ? null : (b * r.direction.dot(w) - dir.dot(w)) / den;
}

/** Angle of the finger around axis through base (axis unit), measured in the ring plane from `zero` toward `quarter`. */
export function ringAngle(v: View, base: THREE.Vector3, axis: THREE.Vector3, zero: THREE.Vector3, quarter: THREE.Vector3, x: number, y: number): number | null {
  const hit = rayAt(v, x, y).intersectPlane(new THREE.Plane(axis, -axis.dot(base)), new THREE.Vector3());
  if (!hit) return null;
  hit.sub(base);
  return Math.atan2(hit.dot(quarter), hit.dot(zero));
}

/** The tool's directions for the current view: arrows are flipped to point right / toward the viewer. */
export interface Frame { X: THREE.Vector3; Y: THREE.Vector3; Z: THREE.Vector3; fwd: THREE.Vector3 }
export function frameFor(v: View, c: THREE.Vector3, keep?: Frame): Frame {
  if (keep) return keep;
  const m = v.camera.matrixWorld;
  const right = new THREE.Vector3().setFromMatrixColumn(m, 0);
  const toCam = v.camera.getWorldPosition(new THREE.Vector3()).sub(c);
  const X = new THREE.Vector3(1, 0, 0), Z = new THREE.Vector3(0, 0, 1);
  if (X.dot(right) < 0) X.negate();
  if (Z.dot(toCam) < 0) Z.negate();
  // horizontal forward of the camera: the lean ring turns around it
  const fwd = new THREE.Vector3(toCam.x, 0, toCam.z);
  if (fwd.lengthSq() < 1e-8) fwd.set(0, 0, 1);
  fwd.normalize().negate();
  return { X, Y: UP.clone(), Z, fwd };
}

/** Screen polyline of an arrow: from just off the middle to the tip. */
export function arrowLine(v: View, c: THREE.Vector3, dir: THREE.Vector3): { a: Pt; b: Pt; tip: Pt } | null {
  const o = project(v, c);
  if (!o) return null;
  const k = unitsPerPx(v, c);
  const s = project(v, c.clone().addScaledVector(dir, k * 100));
  if (!s) return null;
  let dx = s.x - o.x, dy = s.y - o.y;
  const len = Math.hypot(dx, dy) / 100; // 1 = full length, 0 = pointing straight at the camera
  if (len < 1e-3) { dx = 0; dy = 1; } else { dx /= len * 100; dy /= len * 100; }
  const l = Math.max(MIN_ARROW, ARROW * Math.min(1, len));
  const at = (d: number): Pt => ({ x: o.x + dx * d, y: o.y + dy * d });
  return { a: at(GAP), b: at(GAP + l), tip: at(GAP + l + TIP) };
}

/** Screen points of a ring of radius r (pixels at the middle's distance) around axis, in the plane spanned by e1, e2. */
export function ringPoints(v: View, c: THREE.Vector3, r: number, e1: THREE.Vector3, e2: THREE.Vector3, n = 72): Pt[] {
  const k = unitsPerPx(v, c) * r, out: Pt[] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n * Math.PI * 2;
    const p = project(v, c.clone().addScaledVector(e1, Math.cos(t) * k).addScaledVector(e2, Math.sin(t) * k));
    if (p) out.push(p);
  }
  return out;
}

export function distToSegment(p: Pt, a: Pt, b: Pt): number {
  const dx = b.x - a.x, dy = b.y - a.y, l2 = dx * dx + dy * dy;
  const t = l2 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2)) : 0;
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}
export function distToPolyline(p: Pt, pts: Pt[]): number {
  let best = Infinity;
  for (let i = 1; i < pts.length; i++) best = Math.min(best, distToSegment(p, pts[i - 1], pts[i]));
  return best;
}
