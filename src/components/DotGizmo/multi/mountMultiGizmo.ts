import * as THREE from 'three';
import { copyPose, transformDelta, unitsPerPixel, snap } from '../math';
import type { DotController, DotMode, DotOptions, DotPort, SelectionPose } from '../types';
import { hitTest, type Handle, type Hit } from './multiHandles';
import { buildMultiSvg, type FocusState } from './multiRender';

let instanceCount = 0;
const AXIS_NAMES = ['x', 'y', 'z'] as const;
const clamp = THREE.MathUtils.clamp;

interface Gesture {
  id: number; x: number; y: number; lastX: number; lastY: number;
  hit: Hit; zone: 'move' | 'turn' | 'size' | 'orbit';
  handles: Handle[]; startPt: { x: number; y: number }; startAngle: number;
  moved: boolean; begun: boolean; currentDeg: number;
  start: SelectionPose | null; previous: SelectionPose | null; k: number;
}

const resolveZone = (hit: Hit): Gesture['zone'] =>
  hit.zone === 'disc' || hit.zone === 'move' ? 'move' : hit.zone === 'turn' ? 'turn' : hit.zone === 'hub-size' ? 'size' : 'orbit';

/** The "Crown & Crescent" gizmo from sandbox tab 20, driving the real engine through the same DotPort as the old tripod:
 *  drag a disc or its outer arrow = Move along that axis, drag the curved arrow = Turn about that axis, drag the middle = Size,
 *  drag the middle's ring or a small back dot = turn the view, tap a disc or dot = snap the view to that axis. */
export function mountMultiGizmo(svg: SVGSVGElement, port: DotPort, initial: DotOptions = {}): DotController {
  let options = { moveSnap: 0, turnSnapDegrees: 45, ...initial } as DotOptions & { moveSnap: number; turnSnapDegrees: number };
  const filterId = `multi-gizmo-${++instanceCount}`;
  let disposed = false;
  let hover: FocusState | null = null;
  let gesture: Gesture | null = null;
  const listeners = new AbortController();
  const status = (mode: DotMode, text: string) => options.onStatus?.(mode, text);

  const point = (e: PointerEvent) => { const m = svg.getScreenCTM(); return m ? new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse()) : null; };
  const draw = () => {
    if (disposed) return;
    const state = port.read();
    const active: FocusState | null = gesture ? { zone: gesture.hit.zone, axisIndex: gesture.hit.axisIndex, sign: gesture.hit.sign, currentDeg: gesture.currentDeg } : null;
    svg.innerHTML = buildMultiSvg({ filterId, camera: state.camera, selection: state.selection, hover, active }).svg;
  };
  const release = () => { const g = gesture; gesture = null; if (g && svg.hasPointerCapture(g.id)) svg.releasePointerCapture(g.id); status('orbit', ''); draw(); };
  const cancel = () => { if (!gesture) return; try { if (gesture.begun) port.cancel(); } finally { release(); } };

  /** Tap on a disc or back dot: the camera looks down that axis; already looking down it = the opposite side. */
  const faceAxis = (dir: THREE.Vector3, camera: THREE.Camera) => {
    const toCam = camera.getWorldDirection(new THREE.Vector3()).negate();
    const theta = Math.atan2(toCam.x, toCam.z), phi = Math.acos(clamp(toCam.y, -1, 1));
    const tTheta = Math.atan2(dir.x, dir.z), tPhi = clamp(Math.acos(clamp(dir.y, -1, 1)), 0.08, Math.PI - 0.08);
    const dTheta = Math.atan2(Math.sin(tTheta - theta), Math.cos(tTheta - theta));
    port.face(Math.hypot(dTheta, tPhi - phi) < 0.06 ? dir.clone().negate() : dir.clone());
  };

  const down = (e: PointerEvent) => {
    if (gesture || e.button !== 0) return;
    if (!(e.target instanceof Element) || !e.target.closest('[data-kind]')) return;
    const p = point(e); if (!p) return;
    const state = port.read(); state.camera.updateMatrixWorld();
    const built = buildMultiSvg({ filterId, camera: state.camera, selection: state.selection, hover: null, active: null });
    const hit = hitTest(p, built.handles);
    if (!hit || (hit.zone === 'orbit' && document.documentElement.dataset.fingerDraw !== 'true')) return;
    const h = hit.handle;
    gesture = {
      id: e.pointerId, x: e.clientX, y: e.clientY, lastX: e.clientX, lastY: e.clientY, hit, zone: resolveZone(hit),
      handles: built.handles, startPt: { x: p.x, y: p.y },
      // the page turns about the disc being grabbed
      startAngle: h ? Math.atan2(p.y - h.p.y, p.x - h.p.x) : 0,
      moved: false, begun: false, currentDeg: 0,
      start: state.selection ? copyPose(state.selection) : null, previous: state.selection ? copyPose(state.selection) : null,
      k: unitsPerPixel(state.camera, state.distance, state.viewportHeight, state.orthographicHeight),
    };
    svg.setPointerCapture(e.pointerId); e.preventDefault(); e.stopPropagation(); draw();
  };

  const move = (e: PointerEvent) => {
    const g = gesture;
    if (!g) {
      if (e.pointerType === 'touch') return;
      const p = point(e);
      const h = p ? hitTest(p, buildMultiSvg({ filterId, camera: port.read().camera, selection: null, hover: null, active: null }).handles) : null;
      hover = h && h.zone !== 'orbit' ? { zone: h.zone, axisIndex: h.axisIndex, sign: h.sign } : null;
      status(h && h.zone !== 'orbit' ? h.mode : 'orbit', h && h.zone !== 'orbit' ? h.label : '');
      draw(); return;
    }
    if (e.pointerId !== g.id) return;
    const dx = e.clientX - g.x, dy = e.clientY - g.y;
    if (!g.moved && Math.hypot(dx, dy) < 4) return;
    // Owner 2026-11-21: nothing picked = the gizmo is the view gimbal: a drag on any part of it turns the view.
    if (!g.start) g.zone = 'orbit';
    g.moved = true;
    const h = g.hit.handle;
    if (!g.begun) { port.begin({ mode: g.zone, axis: h ? AXIS_NAMES[h.i] : null }); g.begun = true; }
    const ddx = e.clientX - g.lastX, ddy = e.clientY - g.lastY;
    g.lastX = e.clientX; g.lastY = e.clientY;

    if (g.zone === 'orbit') { port.orbit(-ddx * 0.0062, ddy * 0.0062); status('orbit', 'VIEW · ORBITING'); draw(); return; }
    if (!g.start || !g.previous) return;
    const next = copyPose(g.start);
    let text = '';
    if (g.zone === 'move' && h) {
      const ux = (h.p.x - 150) / h.p.rad, uy = (h.p.y - 150) / h.p.rad;
      const meters = snap(((dx * ux + dy * uy) * g.k) / Math.max(0.32, h.p.len), options.moveSnap);
      next.position.addScaledVector(h.dir, meters);
      text = `MOVE ${h.a.n} · ${meters >= 0 ? '+' : ''}${meters.toFixed(2)} m`;
    } else if (g.zone === 'turn' && h) {
      const pt = point(e); if (!pt) return;
      let d = Math.atan2(pt.y - h.p.y, pt.x - h.p.x) - g.startAngle;
      while (d > Math.PI) d -= Math.PI * 2;
      while (d < -Math.PI) d += Math.PI * 2;
      let deg = -THREE.MathUtils.radToDeg(d) * (h.p.depth >= 0 ? 1 : -1);
      if (options.turnSnapDegrees > 0) deg = snap(deg, options.turnSnapDegrees);
      else { const near = snap(deg, 15); if (Math.abs(deg - near) < 2.8) deg = near; }
      g.currentDeg = deg;
      next.quaternion.premultiply(new THREE.Quaternion().setFromAxisAngle(h.dir.clone().normalize(), THREE.MathUtils.degToRad(deg)));
      text = `TURN ${h.a.n} · ${deg >= 0 ? '+' : ''}${Math.round(deg)}°`;
    } else if (g.zone === 'size') {
      const factor = Math.exp((-dy + dx * 0.4) * 0.0075);
      next.scale.copy(g.start.scale).multiplyScalar(factor);
      for (const c of AXIS_NAMES) next.scale[c] = clamp(next.scale[c], 0.15, 4.5);
      text = `SIZE · ${next.scale.x.toFixed(2)}×`;
    }
    port.transform(transformDelta(g.previous, next)); g.previous = next;
    status(g.zone, text); port.readout?.(text); draw();
  };

  const end = (e: PointerEvent) => {
    const g = gesture; if (!g || e.pointerId !== g.id) return;
    try {
      if (g.begun) port.commit();
      else if (g.hit.handle && (g.hit.zone === 'disc' || g.hit.zone === 'move' || g.hit.zone === 'back-dot')) faceAxis(g.hit.handle.dir, port.read().camera);
    } finally { release(); }
  };

  svg.setAttribute('viewBox', '0 0 300 300'); svg.setAttribute('aria-label', 'Move, turn and size gizmo');
  // Owner 2026-10-22 (tablet): 'the gizmo is too big' -> 290 px down to 210 px.
  svg.style.cssText = 'width:min(210px,30vw,30vh);height:min(210px,30vw,30vh);touch-action:none;overflow:visible;pointer-events:none;user-select:none;font-family:Geist,system-ui,sans-serif';
  const sig = { signal: listeners.signal };
  svg.addEventListener('pointerdown', down, sig); svg.addEventListener('pointermove', move, sig); svg.addEventListener('pointerup', end, sig);
  svg.addEventListener('pointercancel', cancel, sig); svg.addEventListener('lostpointercapture', cancel, sig);
  svg.addEventListener('pointerleave', () => { if (!gesture) { hover = null; status('orbit', ''); draw(); } }, sig);
  window.addEventListener('keydown', (e) => { if (e.key === 'Escape') cancel(); }, sig);
  const unsubscribe = port.subscribe(draw); draw();
  return {
    setOptions(next) { cancel(); options = { ...options, ...next }; draw(); },
    refresh: draw,
    dispose() { if (disposed) return; try { cancel(); } finally { disposed = true; listeners.abort(); unsubscribe(); svg.innerHTML = ''; } },
  };
}
