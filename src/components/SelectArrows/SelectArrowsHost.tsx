import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import type { TransformTargetScope } from '../../types';
import { tactileTargetKey } from '../TactileGizmo/tactileAdapter';
import {
  ARROW, BOX, COLORS, GRAB, TILT_R, TURN_R, UP, along, arrowLine, distToPolyline, distToSegment, frameFor,
  project, ringAngle, ringPoints, type Frame, type Part, type Pt, type View,
} from './arrowsMath';

// The small arrows tool for the real Select tool: thin arrows move along one line, the flat ring turns,
// the standing ring leans, the middle square sizes. All at once, no mode buttons. Drawn flat on a see-through
// canvas from the real camera; every part has a wide invisible grab zone for fingers.
export interface SelectArrowsHostProps {
  engine: any | null;
  targetScope?: TransformTargetScope;
  hidden?: boolean;
}

const DEG = Math.PI / 180;
const REST: Record<Part, number> = { X: 0.9, Y: 0.9, Z: 0.9, turn: 0.85, tilt: 0.85, size: 0.9 };
const PARTS: Part[] = ['X', 'Y', 'Z', 'turn', 'tilt', 'size'];
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const aboutCenter = (c: THREE.Vector3, m: THREE.Matrix4) =>
  new THREE.Matrix4().makeTranslation(c.x, c.y, c.z).multiply(m).multiply(new THREE.Matrix4().makeTranslation(-c.x, -c.y, -c.z));

interface Drag {
  id: number; part: Part; x0: number; y0: number; c0: THREE.Vector3; frame: Frame; dir?: THREE.Vector3;
  last: number | null; sum: number; applied: number; scope: TransformTargetScope; key: string | null;
}

export const SelectArrowsHost: React.FC<SelectArrowsHostProps> = ({ engine, targetScope = 'none', hidden = false }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const scopeRef = useRef(targetScope);
  scopeRef.current = targetScope;

  useEffect(() => {
    const cv = canvasRef.current;
    if (!engine || hidden || !cv) return undefined;
    const dom: HTMLCanvasElement = engine.getRenderer().domElement;
    const ctx = cv.getContext('2d');
    if (!ctx) return undefined;
    let dead = false, raf = 0;
    let center: THREE.Vector3 | null = null, centerAt = 0, centerKey: string | null = null;
    let frame: Frame | null = null, drag: Drag | null = null, note = '', noteUntil = 0, lastDraw = '';
    const box = new THREE.Box3();

    const view = (): View => {
      const r = dom.getBoundingClientRect();
      return { camera: engine.getCamera(), left: r.left, top: r.top, width: r.width, height: r.height };
    };
    const scopeNow = (): TransformTargetScope => {
      const s = scopeRef.current;
      return s === 'none' ? 'none' : engine.getSelectionBox(s, box).isEmpty() ? 'none' : s;
    };
    /** The middle of what is picked; re-read about 4 times a second (reading a big pick every frame would cost). */
    const middle = (): THREE.Vector3 | null => {
      const scope = scopeNow();
      if (scope === 'none') { center = null; centerKey = null; return null; }
      const key = tactileTargetKey(engine, scope);
      const now = performance.now();
      if (!center || key !== centerKey) { center = engine.getSelectionCenter(scope).clone(); centerKey = key; centerAt = now; frame = null; }
      else if (!drag && now - centerAt > 250) { center = engine.getSelectionCenter(scope).clone(); centerAt = now; }
      return center;
    };

    interface Layout { arrows: Partial<Record<Part, { a: Pt; b: Pt; tip: Pt }>>; turn: Pt[]; tilt: Pt[]; mid: Pt }
    const layout = (v: View, c: THREE.Vector3, f: Frame): Layout | null => {
      const mid = project(v, c);
      if (!mid) return null;
      const arrows: Layout['arrows'] = {};
      (['X', 'Y', 'Z'] as const).forEach((p) => { const l = arrowLine(v, c, f[p]); if (l) arrows[p] = l; });
      const e = new THREE.Vector3().crossVectors(f.fwd, UP).normalize();
      return {
        arrows, mid,
        turn: ringPoints(v, c, TURN_R, new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 0, 1)),
        tilt: ringPoints(v, c, TILT_R, UP, e),
      };
    };
    const pick = (x: number, y: number): Part | null => {
      const c = middle();
      if (!c) return null;
      const v = view(), f = frameFor(v, c, frame ?? undefined);
      const L = layout(v, c, f);
      if (!L) return null;
      const p = { x, y };
      if (Math.hypot(x - L.mid.x, y - L.mid.y) <= GRAB + 2) return 'size';
      let best: Part | null = null, bd = GRAB;
      const test = (part: Part, d: number) => { if (d <= bd) { bd = d; best = part; } };
      (['X', 'Y', 'Z'] as const).forEach((a) => { const l = L.arrows[a]; if (l) test(a, distToSegment(p, l.a, l.tip)); });
      test('turn', distToPolyline(p, L.turn));
      test('tilt', distToPolyline(p, L.tilt));
      return best;
    };

    const say = (t: string) => { note = t; noteUntil = performance.now() + 1200; };
    const stopEvent = (e: Event) => { e.preventDefault(); e.stopImmediatePropagation(); };

    const onDown = (e: PointerEvent) => {
      if (drag || e.target !== dom || (e.pointerType === 'mouse' && e.button !== 0)) return;
      const part = pick(e.clientX, e.clientY);
      if (!part) return;
      const scope = scopeNow();
      const c = middle();
      if (scope === 'none' || !c) return;
      stopEvent(e);
      try { dom.setPointerCapture(e.pointerId); } catch { /* pointer already gone */ }
      const v = view();
      const f = frame = frameFor(v, c);
      const d: Drag = { id: e.pointerId, part, x0: e.clientX, y0: e.clientY, c0: c.clone(), frame: f, last: null, sum: 0, applied: part === 'size' ? 1 : 0, scope, key: tactileTargetKey(engine, scope) };
      if (part === 'X' || part === 'Y' || part === 'Z') { d.dir = f[part]; d.last = along(v, d.dir, d.c0, e.clientX, e.clientY); }
      if (part === 'turn') d.last = ringAngle(v, d.c0, UP, new THREE.Vector3(0, 0, 1), new THREE.Vector3(1, 0, 0), e.clientX, e.clientY);
      if (part === 'tilt') d.last = ringAngle(v, d.c0, f.fwd, UP, new THREE.Vector3().crossVectors(f.fwd, UP), e.clientX, e.clientY);
      drag = d;
      engine.beginTransform?.(scope);
    };
    const apply = (m: THREE.Matrix4) => { engine.applyTransformMatrix(m, drag!.scope); engine.markDirty?.(); };
    const onMove = (e: PointerEvent) => {
      const d = drag;
      if (!d || d.id !== e.pointerId) return;
      stopEvent(e);
      if (tactileTargetKey(engine, d.scope) !== d.key) { finish(false); return; }
      const v = view(), { part } = d;
      if (d.dir) {
        const t = along(v, d.dir, d.c0, e.clientX, e.clientY);
        if (t === null || d.last === null) return;
        apply(new THREE.Matrix4().makeTranslation(d.dir.x * (t - d.last), d.dir.y * (t - d.last), d.dir.z * (t - d.last)));
        d.sum += t - d.last; d.last = t;
        center = d.c0.clone().addScaledVector(d.dir, d.sum);
        say(`${part === 'Y' ? 'Up' : part === 'Z' ? 'Push' : 'Along'} ${d.sum.toFixed(2)} m`);
      } else if (part === 'turn' || part === 'tilt') {
        const a = part === 'turn'
          ? ringAngle(v, d.c0, UP, new THREE.Vector3(0, 0, 1), new THREE.Vector3(1, 0, 0), e.clientX, e.clientY)
          : ringAngle(v, d.c0, d.frame.fwd, UP, new THREE.Vector3().crossVectors(d.frame.fwd, UP), e.clientX, e.clientY);
        if (a === null || d.last === null) return;
        d.sum += wrap(a - d.last); d.last = a;
        // clicks every 15 degrees (of the turn so far)
        let target = d.sum;
        const step = Math.round(target / (15 * DEG)) * 15 * DEG;
        if (Math.abs(target - step) < 3 * DEG) target = step;
        const axis = part === 'turn' ? UP : d.frame.fwd;
        apply(aboutCenter(d.c0, new THREE.Matrix4().makeRotationAxis(axis, target - d.applied)));
        d.applied = target;
        say(`${part === 'turn' ? 'Turn' : 'Lean'} ${Math.round(target / DEG)}°`);
      } else {
        let s = Math.pow(1.006, (e.clientX - d.x0) - (e.clientY - d.y0));
        if (Math.abs(s - 1) < 0.04) s = 1;
        s = Math.max(0.05, Math.min(20, s));
        apply(aboutCenter(d.c0, new THREE.Matrix4().makeScale(s / d.applied, s / d.applied, s / d.applied)));
        d.applied = s;
        say(`Size ${Math.round(s * 100)}%`);
      }
    };
    const finish = (commit: boolean) => {
      if (!drag) return;
      const d = drag;
      drag = null;
      if (commit) engine.endTransform?.(); else engine.cancelTransform?.();
      try { dom.releasePointerCapture(d.id); } catch { /* already released */ }
      centerAt = 0; frame = null;
      engine.markDirty?.();
    };
    const onUp = (e: PointerEvent) => { if (drag && drag.id === e.pointerId) { stopEvent(e); finish(e.type === 'pointerup'); } };

    const draw = () => {
      raf = requestAnimationFrame(draw);
      if (dead) return;
      const c = middle();
      const v = view();
      const dpr = window.devicePixelRatio || 1;
      const w = Math.round(window.innerWidth * dpr), h = Math.round(window.innerHeight * dpr);
      if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; lastDraw = ''; }
      let key = 'off';
      if (c) {
        const m = v.camera.matrixWorld.elements, p = v.camera.projectionMatrix.elements;
        key = [c.x, c.y, c.z, m[12], m[13], m[14], m[0], m[5], m[10], m[1], m[2], m[4], m[6], p[0], p[5], drag?.part ?? '', note].map((n) => typeof n === 'number' ? n.toFixed(4) : n).join(',');
      }
      if (note && performance.now() > noteUntil && !drag) note = '';
      if (key === lastDraw) return;
      lastDraw = key;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);
      if (!c) return;
      const f = frameFor(v, c, drag ? drag.frame : undefined);
      if (!drag) frame = null;
      const L = layout(v, c, f);
      if (!L) return;
      const alpha = (part: Part) => (!drag ? REST[part] : drag.part === part ? 1 : 0.15);
      ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      for (const part of PARTS) {
        ctx.globalAlpha = alpha(part);
        ctx.strokeStyle = ctx.fillStyle = COLORS[part];
        if (part === 'X' || part === 'Y' || part === 'Z') {
          const l = L.arrows[part];
          if (!l) continue;
          ctx.lineWidth = 2.2;
          ctx.beginPath(); ctx.moveTo(l.a.x, l.a.y); ctx.lineTo(l.b.x, l.b.y); ctx.stroke();
          const ang = Math.atan2(l.tip.y - l.b.y, l.tip.x - l.b.x), hw = 4;
          ctx.beginPath();
          ctx.moveTo(l.tip.x, l.tip.y);
          ctx.lineTo(l.b.x + Math.cos(ang + Math.PI / 2) * hw, l.b.y + Math.sin(ang + Math.PI / 2) * hw);
          ctx.lineTo(l.b.x + Math.cos(ang - Math.PI / 2) * hw, l.b.y + Math.sin(ang - Math.PI / 2) * hw);
          ctx.closePath(); ctx.fill();
        } else if (part === 'turn' || part === 'tilt') {
          const pts = part === 'turn' ? L.turn : L.tilt;
          ctx.lineWidth = 2.2;
          ctx.beginPath(); pts.forEach((q, i) => (i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y))); ctx.stroke();
        } else {
          ctx.fillRect(L.mid.x - BOX / 2, L.mid.y - BOX / 2, BOX, BOX);
          ctx.globalAlpha = alpha(part) * 0.9;
          ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 1;
          ctx.strokeRect(L.mid.x - BOX / 2, L.mid.y - BOX / 2, BOX, BOX);
        }
      }
      ctx.globalAlpha = 1;
      if (note) {
        ctx.font = '600 13px system-ui, sans-serif';
        ctx.textAlign = 'center';
        const tx = L.mid.x, ty = L.mid.y + TURN_R + 26;
        ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(255,255,255,0.9)'; ctx.strokeText(note, tx, ty);
        ctx.fillStyle = '#1b1c1f'; ctx.fillText(note, tx, ty);
      }
      void ARROW;
    };

    window.addEventListener('pointerdown', onDown, true);
    window.addEventListener('pointermove', onMove, true);
    window.addEventListener('pointerup', onUp, true);
    window.addEventListener('pointercancel', onUp, true);
    raf = requestAnimationFrame(draw);
    // for the headless checks: where is the middle and which part is under a spot
    (window as any).__selectArrows = { pick, middle: () => { const c = middle(); return c ? project(view(), c) : null; }, busy: () => !!drag };
    return () => {
      dead = true;
      cancelAnimationFrame(raf);
      finish(false);
      window.removeEventListener('pointerdown', onDown, true);
      window.removeEventListener('pointermove', onMove, true);
      window.removeEventListener('pointerup', onUp, true);
      window.removeEventListener('pointercancel', onUp, true);
      delete (window as any).__selectArrows;
    };
  }, [engine, hidden]);

  if (hidden || !engine) return null;
  return <canvas ref={canvasRef} data-testid="select-arrows" style={{ position: 'fixed', inset: 0, width: '100vw', height: '100vh', pointerEvents: 'none', zIndex: 41 }} />;
};
