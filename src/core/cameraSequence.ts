import * as THREE from 'three';
import type { SavedView } from '../types';

/** Frames (at 60 per second) the camera glides between two shots, and rests on each shot. */
export const MOVE_FRAMES = 90;
export const HOLD_FRAMES = 30;
export const FRAMES_PER_SECOND = 60;

export type LoopMode = 'loop' | 'pingpong' | 'oneway';
export type CameraPose = Omit<SavedView, 'id' | 'name'>;

const smooth = (t: number) => t * t * (3 - 2 * t);

/** The camera's ABSOLUTE position: its look-at point plus the offset described by radius, phi and theta. */
const eyeOf = (v: CameraPose): THREE.Vector3 =>
  new THREE.Vector3(...v.target).add(new THREE.Vector3().setFromSpherical(new THREE.Spherical(v.radius, v.phi, v.theta)));

/** Total frames of one pass through all shots: each rests, and a glide joins each pair. */
export function sequenceLength(shotCount: number): number {
  if (shotCount <= 0) return 0;
  return shotCount * HOLD_FRAMES + (shotCount - 1) * MOVE_FRAMES;
}

/** Catmull-Rom style curve through p1..p2, using the neighbours p0 and p3 to bend the path. */
function curve(p0: THREE.Vector3, p1: THREE.Vector3, p2: THREE.Vector3, p3: THREE.Vector3, t: number): THREE.Vector3 {
  const c1 = p1.clone().add(p2.clone().sub(p0).multiplyScalar(1 / 6));
  const c2 = p2.clone().sub(p3.clone().sub(p1).multiplyScalar(1 / 6));
  return new THREE.CubicBezierCurve3(p1, c1, c2, p2).getPoint(t);
}

/** Where the camera is at a frame of one pass. `frame` runs from 0 to sequenceLength(n). */
export function poseAtFrame(shots: CameraPose[], frame: number): CameraPose | null {
  const n = shots.length;
  if (n === 0) return null;
  if (n === 1) return shots[0];
  const step = HOLD_FRAMES + MOVE_FRAMES;
  const f = Math.max(0, Math.min(sequenceLength(n), frame));
  const seg = Math.min(n - 2, Math.floor(f / step));
  const local = f - seg * step;
  if (local <= HOLD_FRAMES) return shots[seg];
  const t = smooth(Math.min(1, (local - HOLD_FRAMES) / MOVE_FRAMES));
  const a = shots[seg];
  const b = shots[seg + 1];
  const before = shots[Math.max(0, seg - 1)];
  const after = shots[Math.min(n - 1, seg + 2)];

  const eye = curve(eyeOf(before), eyeOf(a), eyeOf(b), eyeOf(after), t);
  const at = (s: CameraPose) => new THREE.Vector3(...s.target);
  const target = curve(at(before), at(a), at(b), at(after), t);
  const offset = eye.clone().sub(target);
  const mix = (x: number, y: number) => x + (y - x) * t;
  // A camera sitting on its target has no direction: fall back to blending the two shots' angles.
  const sph = offset.lengthSq() < 1e-8
    ? new THREE.Spherical(mix(a.radius, b.radius), mix(a.phi, b.phi), mix(a.theta, b.theta))
    : new THREE.Spherical().setFromVector3(offset);
  return {
    target: [target.x, target.y, target.z],
    radius: sph.radius,
    theta: sph.theta,
    phi: sph.phi,
    fov: mix(a.fov, b.fov),
    flat: t < 0.5 ? a.flat : b.flat,
  };
}

/** Moves a playhead by `delta` frames and applies the loop mode. Returns the new frame and direction. */
export function advance(
  frame: number,
  direction: 1 | -1,
  delta: number,
  length: number,
  mode: LoopMode
): { frame: number; direction: 1 | -1; ended: boolean } {
  let f = frame + direction * delta;
  let dir = direction;
  if (length <= 0) return { frame: 0, direction: dir, ended: true };
  if (f > length) {
    if (mode === 'loop') f = f - length;
    else if (mode === 'pingpong') { f = 2 * length - f; dir = -1; }
    else return { frame: length, direction: dir, ended: true };
  } else if (f < 0) {
    if (mode === 'pingpong') { f = -f; dir = 1; }
    else f = 0;
  }
  return { frame: Math.max(0, Math.min(length, f)), direction: dir, ended: false };
}

/** Frame at which shot `index` begins its rest, for drawing the dots on the timeline. */
export const shotFrame = (index: number): number => index * (HOLD_FRAMES + MOVE_FRAMES);
