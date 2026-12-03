import * as THREE from 'three';
import type { DotMode, SelectionPose } from '../types';

/** The "Crown & Crescent" gizmo (owner's dot_multi_function_gizmo (2) page, sandbox tab 20): the maths below is copied from that page. */
export interface Axis { n: string; back: string; v: [number, number, number]; col: string }
export const AXES: Axis[] = [
  { n: 'X', back: '-X', v: [1, 0, 0], col: '#df6c75' },
  { n: 'Y', back: '-Y', v: [0, 1, 0], col: '#7ec850' },
  { n: 'Z', back: '-Z', v: [0, 0, 1], col: '#5ea1e6' },
];

export interface Handle {
  a: Axis;
  i: number;
  sign: 1 | -1;
  dir: THREE.Vector3;
  p: { x: number; y: number; angleRad: number; angleDeg: number; depth: number; len: number; rad: number };
}

export type Zone = 'hub-size' | 'hub-orbit' | 'move' | 'disc' | 'turn' | 'back-dot' | 'orbit';
export interface Hit { zone: Zone; axisIndex: number | null; sign: number; handle: Handle | null; label: string; mode: DotMode }

export const DISC_R = 20.5;
const ARM_RADIUS = 56;

/** Where each of the six arm ends lands in the gizmo's 300 x 300 drawing, seen from the camera. */
export function computeHandles(camera: THREE.Camera, _selection: SelectionPose | null): Handle[] {
  const invCamQ = camera.quaternion.clone().invert();
  const handles: Handle[] = [];
  AXES.forEach((axis, i) => {
    const baseDir = new THREE.Vector3(...axis.v);
    ([1, -1] as const).forEach((sign) => {
      const worldDir = baseDir.clone().multiplyScalar(sign);
      const viewDir = worldDir.clone().applyQuaternion(invCamQ);
      const xyLen = Math.hypot(viewDir.x, viewDir.y);
      // Owner 2026-11-18: an arm pointing at the camera pulled its disc onto the middle button (Z in the front view).
      // 0.77 x 56 = 43: middle button 18.2 + disc 21.5 + 3 gap, so a disc never covers the middle.
      const clampedLen = Math.max(xyLen, 0.77);
      const scale = xyLen < 1e-6 ? 0 : clampedLen / xyLen;
      const rad = ARM_RADIUS * clampedLen;
      const px = 150 + viewDir.x * ARM_RADIUS * scale;
      const py = 150 - viewDir.y * ARM_RADIUS * scale;
      const angleRad = Math.atan2(py - 150, px - 150);
      handles.push({ a: axis, i, sign, dir: worldDir, p: { x: px, y: py, angleRad, angleDeg: (angleRad * 180) / Math.PI, depth: viewDir.z, len: xyLen, rad } });
    });
  });
  spreadDiscs(handles);
  return handles;
}

const DISC_GAP = 3;
const wrapAngle = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/** Owner 2026-10-25: two plus-side discs (e.g. X and Z) must never sit on top of each other. When two would touch, turn them
 *  apart round the middle (each keeps its distance from the middle) until a small gap shows. Only the picture and hit areas move. */
function spreadDiscs(handles: Handle[]) {
  const pos = handles.filter((h) => h.sign > 0);
  const minDist = 2 * DISC_R + DISC_GAP;
  for (let pass = 0; pass < 6; pass++) {
    let moved = false;
    for (let a = 0; a < pos.length; a++) {
      for (let b = a + 1; b < pos.length; b++) {
        const A = pos[a].p, B = pos[b].p;
        const ra = Math.hypot(A.x - 150, A.y - 150), rb = Math.hypot(B.x - 150, B.y - 150);
        if (ra < 6 || rb < 6 || Math.hypot(A.x - B.x, A.y - B.y) >= minDist) continue;
        const r = (ra + rb) / 2;
        const need = 2 * Math.asin(Math.min(1, minDist / (2 * r)));
        const diff = wrapAngle(B.angleRad - A.angleRad);
        const dir = diff >= 0 ? 1 : -1;
        const push = (need - Math.abs(diff)) / 2 + 0.01;
        A.angleRad -= dir * push;
        B.angleRad += dir * push;
        for (const p of [A, B]) {
          const rr = Math.hypot(p.x - 150, p.y - 150);
          p.x = 150 + Math.cos(p.angleRad) * rr;
          p.y = 150 + Math.sin(p.angleRad) * rr;
          p.angleDeg = (p.angleRad * 180) / Math.PI;
        }
        moved = true;
      }
    }
    if (!moved) break;
  }
}

/** Which part of the gizmo is under a point of its 300 x 300 drawing (null = nothing). The small inner size wedge is gone: the middle sizes. */
export function hitTest(pt: { x: number; y: number }, handles: Handle[]): Hit | null {
  const distCenter = Math.hypot(pt.x - 150, pt.y - 150);
  if (distCenter <= 12.8) return { zone: 'hub-size', axisIndex: null, sign: 1, handle: null, label: 'SIZE · UNIFORM', mode: 'size' };
  if (distCenter <= DISC_R) return { zone: 'hub-orbit', axisIndex: null, sign: 1, handle: null, label: 'VIEW · ORBIT RING', mode: 'orbit' };

  const posArms = handles.filter((h) => h.sign > 0).sort((a, b) => b.p.depth - a.p.depth);
  for (const h of posArms) {
    const { x, y, angleRad, len } = h.p;
    const dx = pt.x - x;
    const dy = pt.y - y;
    const dDisc = Math.hypot(dx, dy);
    const localForward = dx * Math.cos(-angleRad) - dy * Math.sin(-angleRad);
    const localSide = dx * Math.sin(-angleRad) + dy * Math.cos(-angleRad);
    if (len > 0.22 && localForward >= 18 && localForward <= 39 && Math.abs(localSide) <= 13.5) {
      return { zone: 'move', axisIndex: h.i, sign: 1, handle: h, label: `MOVE ${h.a.n}`, mode: 'move' };
    }
    if (dDisc <= DISC_R) return { zone: 'disc', axisIndex: h.i, sign: 1, handle: h, label: `MOVE ${h.a.n} · TAP=VIEW`, mode: 'move' };
    if (len > 0.28 && dDisc > DISC_R && dDisc <= 34 && localForward > -17 && localForward < 18) {
      return { zone: 'turn', axisIndex: h.i, sign: 1, handle: h, label: `TURN ${h.a.n}`, mode: 'turn' };
    }
  }
  const negArms = handles.filter((h) => h.sign < 0).sort((a, b) => b.p.depth - a.p.depth);
  for (const h of negArms) {
    if (Math.hypot(pt.x - h.p.x, pt.y - h.p.y) <= 13.5) return { zone: 'back-dot', axisIndex: h.i, sign: -1, handle: h, label: `VIEW ${h.a.back}`, mode: 'orbit' };
  }
  if (distCenter <= 122) return { zone: 'orbit', axisIndex: null, sign: 1, handle: null, label: 'VIEW · ORBIT', mode: 'orbit' };
  return null;
}
