import * as THREE from 'three';
import { copyPose, transformDelta, unitsPerPixel, snap } from '../math';
import type { DotController, DotMode, DotOptions, DotPort, SelectionPose } from '../types';
import { AXES } from './multiHandles';

/** Owner 2026-11-18 (Spetchpad clip): the gizmo can sit ON the picked thing instead of beside it. Three arrows slide it
 *  along its own directions, three part-rings turn it about them. The arrows are true 3D (they follow the sheet's own
 *  turn); the rings stay flat on the screen so they are easy to grab from any angle. The part under the finger lights up.
 *  Same DotPort (begin / transform / commit) and the same Snap as the Crown & Crescent discs; drawn into a full-screen svg. */

type Part = { kind: 'move' | 'turn'; i: number };
interface Gesture {
  id: number; part: Part; x: number; y: number; startAngle: number; begun: boolean; deg: number;
  dir: THREE.Vector3; screen: { ux: number; uy: number; len: number }; worldLen: number; depth: number;
  start: SelectionPose; previous: SelectionPose; finger: { x: number; y: number }; text: string;
}
interface Drawn {
  c: { x: number; y: number };
  arrows: ({ i: number; dir: THREE.Vector3; x1: number; y1: number; x2: number; y2: number; ux: number; uy: number; len: number; depth: number } | null)[];
  worldLen: number; ringR: number; k: number;
}

/** Where each part-ring sits around the middle (screen angles, y down): Z upper left, X upper right, Y at the bottom. */
const RING_MID = [-Math.PI / 4, Math.PI / 2, (-3 * Math.PI) / 4];
const RING_HALF = (52 * Math.PI) / 180;
const f = (n: number) => n.toFixed(1);

export interface SheetGizmoOptions extends DotOptions {
  /** World orientation of the picked thing (the sheet's own turn); identity = the room's X / Y / Z. */
  orientation?: () => THREE.Quaternion;
  /** Where the 3D view sits on the page (it need not fill the window). */
  viewRect?: () => DOMRect;
}

export function mountSheetGizmo(svg: SVGSVGElement, port: DotPort, initial: SheetGizmoOptions = {}): DotController {
  let options = { turnSnapDegrees: 45, ...initial } as SheetGizmoOptions & { turnSnapDegrees: number };
  let disposed = false;
  let hover: Part | null = null;
  let gesture: Gesture | null = null;
  const listeners = new AbortController();
  const status = (mode: DotMode, text: string) => options.onStatus?.(mode, text);
  const touchy = () => window.matchMedia('(pointer: coarse)').matches;

  /** Screen place of the middle, the three arrows and the ring size, from the camera and the picked thing now. */
  const measure = (): Drawn | null => {
    const state = port.read();
    if (!state.selection) return null;
    const camera = state.camera;
    camera.updateMatrixWorld();
    const r = options.viewRect?.() ?? new DOMRect(0, 0, window.innerWidth, window.innerHeight);
    const w = r.width, h = r.height;
    const toScreen = (v: THREE.Vector3) => { const q = v.clone().project(camera); return { x: r.left + (q.x + 1) / 2 * w, y: r.top + (1 - q.y) / 2 * h, front: q.z < 1 && q.z > -1 }; };
    const mid = state.selection.position;
    const c = toScreen(mid);
    if (!c.front) return null;
    // Phones lay the app out wider than the screen (the S25 at 631 for 384), so a fixed size came out small there:
    // on touch the arrows reach a fifth of the view's width, never less than 104.
    const reach = touchy() ? Math.max(104, Math.min(w, h) * 0.2) : 88;
    // World length that shows as `reach` pixels at the middle's distance; arrows pointing at you come out shorter.
    const camPos = camera.getWorldPosition(new THREE.Vector3());
    const dist = (camera as THREE.OrthographicCamera).isOrthographicCamera ? state.distance : camPos.distanceTo(mid);
    // (unitsPerPixel in math.ts uses the whole field of view; the true size per pixel uses half of it.)
    const pc = camera as THREE.PerspectiveCamera;
    const perPx = pc.isPerspectiveCamera ? (2 * Math.tan(THREE.MathUtils.degToRad(pc.getEffectiveFOV()) / 2) * dist) / h : unitsPerPixel(camera, dist, h, state.orthographicHeight);
    const worldLen = perPx * reach;
    const q = options.orientation?.() ?? new THREE.Quaternion();
    const toCam = camPos.clone().sub(mid).normalize();
    const arrows = AXES.map((a, i) => {
      const dir = new THREE.Vector3(...a.v).applyQuaternion(q).normalize();
      const tip = toScreen(mid.clone().addScaledVector(dir, worldLen));
      const dx = tip.x - c.x, dy = tip.y - c.y, len = Math.hypot(dx, dy);
      if (len < 18 || !tip.front) return null; // pointing straight at you: nothing to grab
      const ux = dx / len, uy = dy / len, gap = Math.min(16, len * 0.3);
      return { i, dir, x1: c.x + ux * gap, y1: c.y + uy * gap, x2: tip.x, y2: tip.y, ux, uy, len, depth: dir.dot(toCam) };
    });
    return { c, arrows, worldLen, ringR: reach * 0.64, k: reach / 88 };
  };

  const ringArc = (cx: number, cy: number, r: number, i: number) => {
    const a1 = RING_MID[i] - RING_HALF, a2 = RING_MID[i] + RING_HALF;
    return `M ${f(cx + Math.cos(a1) * r)} ${f(cy + Math.sin(a1) * r)} A ${f(r)} ${f(r)} 0 0 1 ${f(cx + Math.cos(a2) * r)} ${f(cy + Math.sin(a2) * r)}`;
  };

  const draw = () => {
    if (disposed) return;
    const m = measure();
    if (!m) { svg.innerHTML = ''; return; }
    const big = touchy();
    const lineW = 5 * m.k, hitW = (big ? 30 : 24) * m.k, head = 13 * m.k;
    const lit = (p: Part) => (gesture && gesture.part.kind === p.kind && gesture.part.i === p.i) || (!gesture && hover && hover.kind === p.kind && hover.i === p.i);
    let out = '<defs><filter id="zd-sg-glow" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="3.2"/></filter></defs>';
    AXES.forEach((a, i) => {
      const on = lit({ kind: 'turn', i });
      const d = ringArc(m.c.x, m.c.y, m.ringR, i);
      const dim = gesture && !on ? 0.35 : on ? 1 : 0.78;
      if (on) out += `<path d="${d}" fill="none" stroke="${a.col}" stroke-width="${lineW + 7}" stroke-linecap="round" opacity="0.45" filter="url(#zd-sg-glow)"/>`;
      out += `<path d="${d}" fill="none" stroke="${a.col}" stroke-width="${on ? lineW + 2 : lineW}" stroke-linecap="round" opacity="${dim}"/>`;
      out += `<path d="${d}" fill="none" stroke="transparent" stroke-width="${hitW}" stroke-linecap="round" data-kind="turn" data-i="${i}" style="pointer-events:stroke;cursor:grab"/>`;
    });
    m.arrows.forEach((ar) => {
      if (!ar) return;
      const a = AXES[ar.i];
      const on = lit({ kind: 'move', i: ar.i });
      const dim = gesture && !on ? 0.35 : 1;
      const bx = ar.x2 - ar.ux * head, by = ar.y2 - ar.uy * head;
      const nx = -ar.uy * head * 0.55, ny = ar.ux * head * 0.55;
      if (on) out += `<line x1="${f(ar.x1)}" y1="${f(ar.y1)}" x2="${f(bx)}" y2="${f(by)}" stroke="${a.col}" stroke-width="${lineW + 7}" stroke-linecap="round" opacity="0.45" filter="url(#zd-sg-glow)"/>`;
      out += `<line x1="${f(ar.x1)}" y1="${f(ar.y1)}" x2="${f(bx)}" y2="${f(by)}" stroke="${a.col}" stroke-width="${on ? lineW + 2 : lineW}" stroke-linecap="round" opacity="${dim}"/>`;
      out += `<polygon points="${f(ar.x2)},${f(ar.y2)} ${f(bx + nx)},${f(by + ny)} ${f(bx - nx)},${f(by - ny)}" fill="${a.col}" opacity="${dim}"/>`;
      out += `<line x1="${f(ar.x1)}" y1="${f(ar.y1)}" x2="${f(ar.x2)}" y2="${f(ar.y2)}" stroke="transparent" stroke-width="${hitW}" stroke-linecap="round" data-kind="move" data-i="${ar.i}" style="pointer-events:stroke;cursor:grab"/>`;
    });
    out += `<circle cx="${f(m.c.x)}" cy="${f(m.c.y)}" r="4.5" fill="#fff" stroke="#252525" stroke-width="1.6"/>`;
    if (gesture && gesture.part.kind === 'turn') {
      // The white dot under the finger while turning, kept on the ring.
      const ang = Math.atan2(gesture.finger.y - m.c.y, gesture.finger.x - m.c.x);
      out += `<circle cx="${f(m.c.x + Math.cos(ang) * m.ringR)}" cy="${f(m.c.y + Math.sin(ang) * m.ringR)}" r="${f(7.5 * m.k)}" fill="#fff" stroke="#252525" stroke-width="1.6"/>`;
    }
    if (gesture && gesture.text) {
      // What is being done, just above the gizmo (the gizmo's own label sits far away with the discs gone).
      const fs = 13 * Math.min(1.4, m.k), pw = gesture.text.length * fs * 0.62 + 22, ph = fs + 14;
      const vw = svg.clientWidth || window.innerWidth;
      let x = Math.min(Math.max(m.c.x - pw / 2, 8), vw - pw - 8);
      const y = Math.max(8, m.c.y - m.ringR - 18 * m.k - ph);
      // Owner 2026-11-18: the pill sat under a side bar. It steps sideways until it is clear of every bar.
      const origin = svg.getBoundingClientRect();
      for (let pass = 0; pass < 3; pass++) {
        for (const bar of document.querySelectorAll<HTMLElement>('.zd-applayout-bar')) {
          const r = bar.getBoundingClientRect();
          if (r.width === 0 || r.height === 0) continue;
          const l = r.left - origin.left, rr = r.right - origin.left, t = r.top - origin.top, b = r.bottom - origin.top;
          if (x < rr + 8 && x + pw > l - 8 && y < b + 8 && y + ph > t - 8) x = l + (rr - l) / 2 > x + pw / 2 ? l - pw - 8 : rr + 8;
        }
      }
      x = Math.min(Math.max(x, 8), vw - pw - 8);
      out += `<g data-testid="sheet-gizmo-status"><rect x="${f(x)}" y="${f(y)}" width="${f(pw)}" height="${f(ph)}" rx="${f(ph / 2)}" fill="#e9e9e7" stroke="rgba(0,0,0,0.12)"/>`
        + `<text x="${f(x + pw / 2)}" y="${f(y + ph / 2)}" text-anchor="middle" dominant-baseline="central" font-size="${f(fs)}" font-weight="600" fill="#252525" font-family="Geist, system-ui, sans-serif">${gesture.text}</text></g>`;
    }
    svg.innerHTML = out;
  };

  const partOf = (e: Event): Part | null => {
    const el = e.target instanceof Element ? e.target.closest('[data-kind]') : null;
    if (!el) return null;
    return { kind: el.getAttribute('data-kind') === 'turn' ? 'turn' : 'move', i: Number(el.getAttribute('data-i')) };
  };
  const release = () => { const g = gesture; gesture = null; if (g && svg.hasPointerCapture(g.id)) svg.releasePointerCapture(g.id); status('orbit', ''); draw(); };
  const cancel = () => { if (!gesture) return; try { if (gesture.begun) port.cancel(); } finally { release(); } };

  const down = (e: PointerEvent) => {
    if (gesture || e.button !== 0) return;
    const part = partOf(e); if (!part) return;
    const state = port.read(); const m = measure();
    if (!state.selection || !m) return;
    const ar = m.arrows[part.i];
    const q = options.orientation?.() ?? new THREE.Quaternion();
    const dir = ar?.dir ?? new THREE.Vector3(...AXES[part.i].v).applyQuaternion(q).normalize();
    const camPos = state.camera.getWorldPosition(new THREE.Vector3());
    gesture = {
      id: e.pointerId, part, x: e.clientX, y: e.clientY, begun: false, deg: 0,
      startAngle: Math.atan2(e.clientY - m.c.y, e.clientX - m.c.x),
      dir, screen: ar ? { ux: ar.ux, uy: ar.uy, len: ar.len } : { ux: 1, uy: 0, len: 1 }, worldLen: m.worldLen,
      depth: dir.dot(camPos.sub(state.selection.position).normalize()),
      start: copyPose(state.selection), previous: copyPose(state.selection), finger: { x: e.clientX, y: e.clientY }, text: '',
    };
    svg.setPointerCapture(e.pointerId); e.preventDefault(); e.stopPropagation(); draw();
  };

  const move = (e: PointerEvent) => {
    const g = gesture;
    if (!g) {
      if (e.pointerType === 'touch') return;
      const p = partOf(e);
      if ((p?.kind ?? '') !== (hover?.kind ?? '') || p?.i !== hover?.i) { hover = p; draw(); }
      return;
    }
    if (e.pointerId !== g.id) return;
    const dx = e.clientX - g.x, dy = e.clientY - g.y;
    if (!g.begun && Math.hypot(dx, dy) < 4) return;
    if (!g.begun) { port.begin({ mode: g.part.kind, axis: (['x', 'y', 'z'] as const)[g.part.i] }); g.begun = true; }
    g.finger = { x: e.clientX, y: e.clientY };
    const next = copyPose(g.start);
    const name = AXES[g.part.i].n;
    let text = '';
    if (g.part.kind === 'move') {
      const meters = ((dx * g.screen.ux + dy * g.screen.uy) / Math.max(8, g.screen.len)) * g.worldLen;
      next.position.addScaledVector(g.dir, meters);
      text = `MOVE ${name} · ${meters >= 0 ? '+' : ''}${meters.toFixed(2)} m`;
    } else {
      const m = measure(); if (!m) return;
      let d = Math.atan2(e.clientY - m.c.y, e.clientX - m.c.x) - g.startAngle;
      while (d > Math.PI) d -= Math.PI * 2;
      while (d < -Math.PI) d += Math.PI * 2;
      // Screen angles grow clockwise; a turn about an axis that points at you shows anticlockwise.
      let deg = -THREE.MathUtils.radToDeg(d) * (g.depth >= 0 ? 1 : -1);
      if (options.turnSnapDegrees > 0) deg = snap(deg, options.turnSnapDegrees);
      else { const near = snap(deg, 15); if (Math.abs(deg - near) < 2.8) deg = near; }
      g.deg = deg;
      next.quaternion.premultiply(new THREE.Quaternion().setFromAxisAngle(g.dir, THREE.MathUtils.degToRad(deg)));
      text = `TURN ${name} · ${deg >= 0 ? '+' : ''}${Math.round(deg)}°`;
    }
    port.transform(transformDelta(g.previous, next)); g.previous = next; g.text = text;
    status(g.part.kind, text); port.readout?.(text); draw();
  };

  const end = (e: PointerEvent) => {
    const g = gesture; if (!g || e.pointerId !== g.id) return;
    try { if (g.begun) port.commit(); } finally { release(); }
  };

  svg.setAttribute('aria-label', 'Move and turn arrows on the picked thing');
  const sig = { signal: listeners.signal };
  svg.addEventListener('pointerdown', down, sig); svg.addEventListener('pointermove', move, sig); svg.addEventListener('pointerup', end, sig);
  svg.addEventListener('pointercancel', cancel, sig); svg.addEventListener('lostpointercapture', cancel, sig);
  svg.addEventListener('pointerleave', () => { if (!gesture && hover) { hover = null; draw(); } }, sig);
  window.addEventListener('keydown', (e) => { if (e.key === 'Escape') cancel(); }, sig);
  const unsubscribe = port.subscribe(draw); draw();
  return {
    setOptions(next) { cancel(); options = { ...options, ...next }; draw(); },
    refresh: draw,
    dispose() { if (disposed) return; try { cancel(); } finally { disposed = true; listeners.abort(); unsubscribe(); svg.innerHTML = ''; } },
  };
}
