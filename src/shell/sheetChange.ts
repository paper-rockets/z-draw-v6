import * as THREE from 'three';
import type { StudioEngine } from '../core/studioEngine';
import { setWorldPose } from '../core/sheets';
import { haptics } from '../utils/haptics';
import { freeArea } from './freeArea';

/**
 * Changing a sheet by its marks (owner 2026-11-30: "in Z Sketch 3D ... double tap and you can rotate resize etc, bring that in").
 * The same marks and drags as Sketch 3D (concepts/sketch-lab/main.js startSheetDrag / moveSheetDrag):
 *   drag the paper           the sheet slides across its own flat
 *   dot on an edge           that edge moves; the opposite edge stays put
 *   curve by a corner        sideways turns it like a door, up or down tilts it
 *   curve right of the sheet spins it like a picture frame (not on a flat sheet)
 *   pin in the middle        nearer or further away
 *   arrow by the middle      left or right only (not in Sketch 3D; owner 2026-11-30 'move left and right also')
 * Lines already drawn stay where they are, as everywhere else in this app. One drag is one Undo step.
 */

export type MarkKind = 'edge' | 'corner' | 'spin' | 'pin' | 'side';
export type Hit = { kind: MarkKind; i: number } | { kind: 'paper'; i: 0 };
/** A mark's place in the world. */
export type Mark = { kind: MarkKind; i: number; P: THREE.Vector3 };

/** Edge dots: right, left, top, bottom as (across, up). */
const EDGES: [number, number][] = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const TURN_PER_PX = 0.6; // degrees of turn for each pixel dragged

/** Snap an angle (radians): copied from Sketch 3D sheet-helpers.js snapTurnRad (15 light, 45 / 90 firm). */
export function snapTurnRad(rad: number): number {
  const deg = (rad * 180) / Math.PI;
  const n15 = Math.round(deg / 15) * 15;
  const n45 = Math.round(deg / 45) * 45;
  if (Math.abs(deg - n45) < 6) return (n45 * Math.PI) / 180;
  if (Math.abs(deg - n15) < 3) return (n15 * Math.PI) / 180;
  return (Math.round(deg) * Math.PI) / 180;
}

/** The sheet in the world: its middle, its across / up directions, the side facing you and its half sizes. */
export function sheetFrame(engine: StudioEngine, sheet: THREE.Mesh) {
  sheet.updateWorldMatrix(true, false);
  if (!sheet.geometry.boundingBox) sheet.geometry.computeBoundingBox();
  const box = sheet.geometry.boundingBox!;
  const centre = sheet.getWorldPosition(new THREE.Vector3());
  const quaternion = sheet.getWorldQuaternion(new THREE.Quaternion());
  const size = sheet.getWorldScale(new THREE.Vector3());
  const across = new THREE.Vector3(1, 0, 0).applyQuaternion(quaternion);
  const up = new THREE.Vector3(0, 1, 0).applyQuaternion(quaternion);
  const normal = new THREE.Vector3(0, 0, 1).applyQuaternion(quaternion);
  const toEye = engine.getCamera().getWorldPosition(new THREE.Vector3()).sub(centre);
  const facing = normal.dot(toEye) < 0 ? -1 : 1;
  return {
    centre, quaternion, across, up, normal, facing,
    halfW: ((box.max.x - box.min.x) / 2) * Math.abs(size.x),
    halfH: ((box.max.y - box.min.y) / 2) * Math.abs(size.y),
  };
}

export const toScreen = (engine: StudioEngine, p: THREE.Vector3) => {
  const r = engine.container.getBoundingClientRect();
  const q = p.clone().project(engine.getCamera());
  return { x: r.left + ((q.x + 1) / 2) * r.width, y: r.top + ((1 - q.y) / 2) * r.height, front: q.z < 1 };
};

/** World length of one screen pixel at a point. */
export const worldPerPixel = (engine: StudioEngine, at: THREE.Vector3) => {
  const right = new THREE.Vector3(1, 0, 0).applyQuaternion(engine.getCamera().getWorldQuaternion(new THREE.Quaternion()));
  const a = toScreen(engine, at), b = toScreen(engine, at.clone().add(right));
  return 1 / Math.max(1e-3, Math.hypot(b.x - a.x, b.y - a.y));
};

const rayAt = (engine: StudioEngine, x: number, y: number) => {
  const r = engine.container.getBoundingClientRect();
  const ray = new THREE.Raycaster();
  ray.setFromCamera(new THREE.Vector2(((x - r.left) / r.width) * 2 - 1, -((y - r.top) / r.height) * 2 + 1), engine.getCamera());
  return ray;
};

/** Not in Sketch 3D, which has no side bars: a mark under a bar or off the screen stops where the finger can reach it. */
const EDGE_KEEP = 22;
function keepReachable(engine: StudioEngine, marks: Mark[]) {
  const e = freeArea('.zd-pick-bar'), r = engine.container.getBoundingClientRect(), camera = engine.getCamera();
  const put = (m: Mark, x: number, y: number) => {
    const cx = Math.min(Math.max(x, e.left + EDGE_KEEP), window.innerWidth - e.right - EDGE_KEEP);
    const cy = Math.min(Math.max(y, e.top + EDGE_KEEP), window.innerHeight - e.bottom - EDGE_KEEP);
    const z = m.P.clone().project(camera).z;
    m.P.set(((cx - r.left) / r.width) * 2 - 1, 1 - ((cy - r.top) / r.height) * 2, z).unproject(camera);
  };
  const inside = (s: { x: number; y: number }) => s.x >= e.left + EDGE_KEEP && s.x <= window.innerWidth - e.right - EDGE_KEEP && s.y >= e.top + EDGE_KEEP && s.y <= window.innerHeight - e.bottom - EDGE_KEEP;
  let moved = false;
  for (const m of marks) {
    const s = toScreen(engine, m.P);
    if (s.front && !inside(s)) { put(m, s.x, s.y); moved = true; }
  }
  // Both held in at the edge: the spin curve moves up, clear of the right dot.
  const dot = marks.find((m) => m.kind === 'edge' && m.i === 0), spin = marks.find((m) => m.kind === 'spin');
  if (!moved || !dot || !spin) return;
  const a = toScreen(engine, dot.P), b = toScreen(engine, spin.P);
  if (a.front && b.front && Math.hypot(a.x - b.x, a.y - b.y) < 44 && !inside({ x: b.x + 2, y: b.y })) put(spin, b.x, a.y - 56);
}

/** Sketch 3D main.js sheetExtras + sheetMarks: world points of the edge dots, corner curves, spin curve and middle pin. */
export function sheetMarks(engine: StudioEngine, sheet: THREE.Mesh): { marks: Mark[]; centre: THREE.Vector3 } {
  const f = sheetFrame(engine, sheet), c = f.centre;
  const at = (a: number, b: number) => c.clone().addScaledVector(f.across, a * f.halfW).addScaledVector(f.up, b * f.halfH);
  const k = worldPerPixel(engine, c) * 13;
  const corner = (sa: number, top: boolean) => at(sa, -1).addScaledVector(f.across, sa * k).addScaledVector(f.up, top ? f.halfH * 2 + k : -k * 0.25);
  const marks: Mark[] = EDGES.map(([a, b], i) => ({ kind: 'edge', i, P: at(a, b) }));
  [corner(-1, true), corner(1, true), corner(1, false), corner(-1, false)].forEach((P, i) => marks.push({ kind: 'corner', i, P }));
  if (Math.abs(f.normal.y) < 0.9) marks.push({ kind: 'spin', i: 0, P: at(1, 0).addScaledVector(f.across, k * 2.4) }); // spin like a picture frame
  marks.push({ kind: 'pin', i: 0, P: c.clone().addScaledVector(f.normal, f.facing * worldPerPixel(engine, c) * 40) });
  // Left / right arrow: below the middle, or above it when the pin points down. Not when the sheet is seen nearly edge on.
  const px = worldPerPixel(engine, c), sc = toScreen(engine, c), sa = toScreen(engine, c.clone().addScaledVector(f.across, px * 40));
  if (Math.hypot(sa.x - sc.x, sa.y - sc.y) > 10) {
    const camUp = new THREE.Vector3(0, 1, 0).applyQuaternion(engine.getCamera().getWorldQuaternion(new THREE.Quaternion()));
    const pinDown = toScreen(engine, marks[marks.length - 1].P).y - sc.y > 8;
    marks.push({ kind: 'side', i: 0, P: c.clone().addScaledVector(camUp, px * (pinDown ? 44 : -44)) });
  }
  keepReachable(engine, marks);
  return { marks, centre: c };
}

/** Sketch 3D main.js nearSheetExtra, then nearMark (same order, same reach), else the paper, else null. */
export function hitSheet(engine: StudioEngine, sheet: THREE.Mesh, x: number, y: number, touch: boolean): Hit | null {
  const { marks } = sheetMarks(engine, sheet);
  const at = (m: Mark) => { const s = toScreen(engine, m.P); return s.front ? Math.hypot(s.x - x, s.y - y) : 1e9; };
  const bd = touch ? 28 : 16;
  for (const kind of ['pin', 'spin', 'corner'] as MarkKind[]) {
    const m = marks.find((q) => q.kind === kind && at(q) < bd);
    if (m) return { kind, i: m.i };
  }
  let best: Hit | null = null, bestDist = touch ? 30 : 16;
  for (const m of marks) {
    if (m.kind !== 'edge' && m.kind !== 'side') continue;
    const d = at(m);
    if (d < bestDist) { bestDist = d; best = { kind: m.kind, i: m.i }; }
  }
  if (best) return best;
  return rayAt(engine, x, y).intersectObject(sheet, false).length ? { kind: 'paper', i: 0 } : null;
}

export interface SheetDrag {
  /** Returns the words to show while dragging ("Turned 30°"). */
  move(x: number, y: number): string | null;
  /** A turning drag: the sheet's middle on screen (the angle is shown across it from the finger). Otherwise null. */
  turnsAbout: { x: number; y: number } | null;
  end(cancel: boolean): void;
}

export function startSheetDrag(engine: StudioEngine, sheet: THREE.Mesh, hit: Hit, x0: number, y0: number): SheetDrag {
  const before = engine.getActiveSheetPose()!;
  const f = sheetFrame(engine, sheet);
  const scale0 = sheet.scale.clone();
  const c0 = toScreen(engine, f.centre);
  const angle0 = Math.atan2(y0 - c0.y, x0 - c0.x);
  const wpp = worldPerPixel(engine, f.centre);
  const toward = f.normal.clone().multiplyScalar(f.facing);
  const tip = toScreen(engine, f.centre.clone().add(toward));
  const sv = { x: tip.x - c0.x, y: tip.y - c0.y };
  const onPlane = (x: number, y: number, plane: THREE.Plane) => rayAt(engine, x, y).ray.intersectPlane(plane, new THREE.Vector3());
  const paperPlane = new THREE.Plane().setFromNormalAndCoplanarPoint(f.normal, f.centre);
  const paper0 = onPlane(x0, y0, paperPlane);
  let corner: 'turn' | 'tilt' | null = null;
  let started = false, lastSnap = 0;

  const place = (position: THREE.Vector3, quaternion: THREE.Quaternion) => {
    setWorldPose(sheet, { position, quaternion });
    engine.markDirty();
  };
  /** A firm click each time the angle lands on a 45 degree step. */
  const feel = (rad: number) => {
    const deg = Math.round((rad * 180) / Math.PI);
    if (deg % 45 === 0 && deg !== lastSnap) haptics.trigger('snap');
    lastSnap = deg;
    return Math.abs(deg);
  };
  const turned = (axis: THREE.Vector3, rad: number) => place(f.centre, new THREE.Quaternion().setFromAxisAngle(axis, rad).multiply(f.quaternion));

  return {
    turnsAbout: hit.kind === 'spin' || hit.kind === 'corner' ? { x: c0.x, y: c0.y } : null,
    move(x, y) {
      const dx = x - x0, dy = y - y0;
      if (!started && Math.hypot(dx, dy) < 6) return null;
      started = true;
      if (hit.kind === 'spin') {
        let d = Math.atan2(y - c0.y, x - c0.x) - angle0;
        d = snapTurnRad(Math.atan2(Math.sin(d), Math.cos(d)));
        turned(toward, -d);
        return `Spun ${feel(d)}°`;
      }
      if (hit.kind === 'corner') {
        // Which way it goes is decided by the first small move.
        corner = corner ?? (Math.abs(dx) >= Math.abs(dy) ? 'turn' : 'tilt');
        const rad = snapTurnRad(THREE.MathUtils.degToRad((corner === 'turn' ? dx : dy) * TURN_PER_PX));
        if (corner === 'turn') { turned(new THREE.Vector3(0, 1, 0), rad); return `Turned ${feel(rad)}°`; }
        turned(f.across, rad * f.facing);
        return `Tilted ${feel(rad)}°`;
      }
      if (hit.kind === 'pin') {
        const L2 = sv.x * sv.x + sv.y * sv.y;
        // Looking straight at the sheet there is no "toward you" on screen: down brings it nearer, up pushes it away.
        const flatOn = Math.sqrt(L2) * wpp < 0.25;
        const t = Math.round((flatOn ? dy * wpp : (dx * sv.x + dy * sv.y) / L2) * 20) / 20;
        place(f.centre.clone().addScaledVector(toward, t), f.quaternion);
        return `${t >= 0 ? 'Nearer' : 'Further'} ${Math.abs(t).toFixed(2)}`;
      }
      if (hit.kind === 'side') {
        const now = onPlane(x, y, paperPlane);
        if (!paper0 || !now) return null;
        const t = Math.round(now.sub(paper0).dot(f.across) * 20) / 20;
        const to = f.centre.clone().addScaledVector(f.across, t);
        place(to, f.quaternion);
        return `${toScreen(engine, to).x >= c0.x ? 'Right' : 'Left'} ${Math.abs(t).toFixed(2)}`;
      }
      if (hit.kind === 'paper') {
        const now = onPlane(x, y, paperPlane);
        if (!paper0 || !now) return null;
        place(f.centre.clone().add(now.sub(paper0)), f.quaternion);
        return 'Slid';
      }
      // An edge dot: measured in the sheet's own plane, so the dot follows the finger.
      const [a, b] = EDGES[hit.i];
      const axis = (a ? f.across : f.up).clone().multiplyScalar(a || b);
      const half = a ? f.halfW : f.halfH;
      const anchor = f.centre.clone().addScaledVector(axis, -half); // the opposite edge stays
      let plane = paperPlane;
      if (Math.abs(rayAt(engine, x, y).ray.direction.dot(f.normal)) <= 0.08) { // seen edge on
        plane = new THREE.Plane().setFromNormalAndCoplanarPoint(new THREE.Vector3().crossVectors(axis, f.normal).normalize(), anchor);
      }
      // Counted from where the finger went down: a dot held in from an off-screen edge does not jump.
      const from = onPlane(x0, y0, plane), point = onPlane(x, y, plane);
      if (!from || !point) return null;
      const length = Math.max(0.2, Math.round((half * 2 + point.sub(from).dot(axis)) * 20) / 20);
      const k = length / (half * 2);
      sheet.scale.set(scale0.x * (a ? k : 1), scale0.y * (a ? 1 : k), scale0.z);
      place(anchor.clone().addScaledVector(axis, length / 2), f.quaternion);
      return `${a ? (length >= half * 2 ? 'Wider' : 'Narrower') : (length >= half * 2 ? 'Taller' : 'Lower')} ${length.toFixed(2)}`;
    },
    end(cancel) {
      if (cancel) { engine.applySheetPose(sheet, before); return; }
      if (started) engine.commitSheetTransform(before);
    },
  };
}
