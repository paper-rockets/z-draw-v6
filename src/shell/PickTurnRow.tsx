import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import * as THREE from 'three';
import type { TransformTargetScope } from '../types';
import { MenuStrip } from '../components/menuKit/MenuStrip';
import { MenuButton } from '../components/menuKit/MenuButton';
import { tactileTargetKey } from '../components/TactileGizmo/tactileAdapter';
import { groundHeight } from './toGround';
import { freeArea } from './freeArea';
import { acrossFromFinger } from './angleSpot';

/**
 * Owner 2026-11-30 (picture of Sketch 3D's bar: Turn 90, Tip, Align, Turn, 45, Size; "apply to anything picked"):
 * the same six turn controls for whatever is picked (sheet, lines, plants, a model), then Clone and Delete (owner
 * 2026-11-30). It sits just under the picked bar at the top, clear of the dial. Every press or drag is one Undo step.
 *  - Turn 90: side on, then flat, then back where it started (Sketch 3D's Front, Side, Flat).
 *  - Tip: Turn 90 turns round the end of the last line drawn.
 *  - Align: the view looks square at what is picked.
 *  - Turn / Size: drag round the picked thing to turn it, or away from / towards its middle to size it. A tap ends it.
 *  - 45: Turn's snap, 45, 90 or Free.
 */
type Snap = 45 | 90 | 'free';
type Act = 'turn' | 'size' | null;
type Op = { axis: THREE.Vector3; angle: number; pivot: THREE.Vector3 } | { move: THREE.Vector3 };
type Cycle = { step: 0 | 1 | 2; rev: number; yawPivot: THREE.Vector3; axis: THREE.Vector3; pivot: THREE.Vector3; lift: number };

const UP = new THREE.Vector3(0, 1, 0);
const GLIDE_MS = 240;
const RAD = Math.PI / 180;
const SNAPS: Snap[] = [45, 90, 'free'];
const snapLabel = (s: Snap) => (s === 'free' ? 'Free' : `${s}°`);

/** Copied from Sketch 3D (concepts/sketch-lab/sheet-helpers.js, snapTurnRad). */
function snapTurnRad(rad: number, mode: Snap): number {
  if (mode === 'free') return rad;
  const deg = rad / RAD;
  if (mode === 90) {
    const n90 = Math.round(deg / 90) * 90;
    return (Math.abs(deg - n90) < 12 ? n90 : deg) * RAD;
  }
  const n15 = Math.round(deg / 15) * 15;
  const n45 = Math.round(deg / 45) * 45;
  if (Math.abs(deg - n45) < 6) return n45 * RAD;
  if (Math.abs(deg - n15) < 3) return n15 * RAD;
  return Math.round(deg) * RAD;
}

const opMatrix = (op: Op, t: number): THREE.Matrix4 => {
  if ('move' in op) return new THREE.Matrix4().makeTranslation(op.move.x * t, op.move.y * t, op.move.z * t);
  const p = op.pivot;
  return new THREE.Matrix4().makeTranslation(p.x, p.y, p.z)
    .multiply(new THREE.Matrix4().makeRotationAxis(op.axis, op.angle * t))
    .multiply(new THREE.Matrix4().makeTranslation(-p.x, -p.y, -p.z));
};
/** The ops one after another, each part way (t). */
const opsMatrix = (ops: Op[], t: number) => ops.reduce((m, op) => opMatrix(op, t).multiply(m), new THREE.Matrix4());

// Kept while the app runs, like Sketch 3D's switches.
let tipOn = false;
let snap: Snap = 45;
const cycles = new Map<string, Cycle>();

export const PickTurnRow: React.FC<{ engine: any; scope: TransformTargetScope; on: boolean }> = ({ engine, scope, on }) => {
  const barRef = useRef<HTMLElement | null>(null);
  const scopeRef = useRef(scope);
  scopeRef.current = scope;
  const [, redraw] = useState(0);
  const [act, setAct] = useState<Act>(null);
  const busy = useRef(false);
  const [label, setLabel] = useState<{ text: string; x: number; y: number; across: boolean } | null>(null);
  const drag = useRef<{ id: number; x: number; y: number; cx: number; cy: number; a0: number; d0: number; moved: boolean; pivot: THREE.Vector3; axis: THREE.Vector3; done: THREE.Matrix4 } | null>(null);

  useEffect(() => { if (!on) setAct(null); }, [on]);
  // Delete greys out for the last sheet: look again when sheets come and go or something else is picked.
  useEffect(() => {
    const again = () => redraw((n) => n + 1);
    const events = ['zd:sheets-changed', 'STUDIO_SELECTION_TARGET_CHANGED'];
    events.forEach((name) => window.addEventListener(name, again));
    return () => events.forEach((name) => window.removeEventListener(name, again));
  }, []);

  // Just under the picked bar at the top (clear of the dial), in the middle of what the toolbars leave free.
  useEffect(() => {
    const bar = barRef.current;
    if (!bar) return undefined;
    let raf = 0;
    const box = new THREE.Box3();
    const place = () => {
      raf = requestAnimationFrame(place);
      // As the picked bar: nothing to act on (no single model picked, an empty pick) hides it.
      const s = scopeRef.current;
      const noModel = s === 'model' && !engine.activeSelectedModelId && !engine.isCanvasSelected?.();
      if (!on || noModel || s === 'none' || engine.getSelectionBox(s, box).isEmpty()) { bar.style.display = 'none'; return; }
      bar.style.display = '';
      const dock = document.querySelector<HTMLElement>('.zd-pick-dock');
      const d = dock && !dock.hidden ? dock.getBoundingClientRect() : null;
      const edge = freeArea();
      const top = d && d.height ? d.bottom + 6 : edge.top + 8;
      // It sits above the side bars, so it may use the whole width (centred like the picked bar).
      const room = window.innerWidth - 16;
      const w = bar.offsetWidth;
      const fit = w > room ? Math.max(0.6, room / w) : 1;
      const x = window.innerWidth / 2 - (w * fit) / 2;
      bar.style.transformOrigin = '0 0';
      bar.style.transform = `translate(${Math.round(Math.max(8, x))}px, ${Math.round(top)}px)${fit < 1 ? ` scale(${fit.toFixed(2)})` : ''}`;
    };
    raf = requestAnimationFrame(place);
    return () => cancelAnimationFrame(raf);
  }, [on]);

  const isSheet = () => scopeRef.current === 'sheet' || (scopeRef.current === 'model' && !!engine.isCanvasSelected?.());
  const target = (): TransformTargetScope | null => {
    const s = scopeRef.current;
    if (s === 'none' || engine.getSelectionBox(s, new THREE.Box3()).isEmpty()) return null;
    return s;
  };
  const revision = (): number => engine.transformController?.revision ?? 0;

  /** The end of the last line drawn, for Tip. */
  const tipPoint = (): THREE.Vector3 | null => {
    const all = [...(engine.strokes as Map<string, any>).values()];
    for (let i = all.length - 1; i >= 0; i--) {
      const pts = all[i]?.descriptor?.points;
      if (pts?.length) { const p = pts[pts.length - 1].position; return new THREE.Vector3(p.x, p.y, p.z); }
    }
    return null;
  };

  /** One Undo step: the ops glide in over a quarter second. */
  const glide = (s: TransformTargetScope, ops: Op[], after?: () => void) => {
    busy.current = true;
    engine.beginTransform(s);
    let done = new THREE.Matrix4();
    const start = performance.now();
    const step = (now: number) => {
      const t = Math.min(1, (now - start) / GLIDE_MS), eased = 1 - Math.pow(1 - t, 3);
      const want = opsMatrix(ops, eased);
      engine.applyTransformMatrix(want.clone().multiply(done.clone().invert()), s);
      engine.markDirty?.();
      done = want;
      if (t < 1) { requestAnimationFrame(step); return; }
      engine.endTransform();
      busy.current = false;
      after?.();
    };
    requestAnimationFrame(step);
  };

  const turn90 = () => {
    const s = target();
    if (!s || busy.current) return;
    const key = tactileTargetKey(engine, s) ?? s;
    let c = cycles.get(key);
    if (c && c.rev !== revision()) c = undefined; // something else moved it since: start again
    const centre = () => (engine.getSelectionCenter(s) as THREE.Vector3).clone();
    const pivotNow = () => (tipOn && tipPoint()) || centre();
    const save = (next: Cycle) => () => { next.rev = revision(); cycles.set(key, next); };
    if (!c || c.step === 0) {
      const yawPivot = pivotNow();
      glide(s, [{ axis: UP, angle: Math.PI / 2, pivot: yawPivot }], save({ step: 1, rev: 0, yawPivot, axis: new THREE.Vector3(), pivot: new THREE.Vector3(), lift: 0 }));
    } else if (c.step === 1) {
      // Lay it down round its width (a sheet's own width line; anything else the same line, turned with it).
      const axis = isSheet() && engine.drawingPlaneMesh
        ? new THREE.Vector3(1, 0, 0).applyQuaternion(engine.drawingPlaneMesh.getWorldQuaternion(new THREE.Quaternion())).normalize()
        : new THREE.Vector3(0, 0, -1);
      const pivot = pivotNow();
      const lay: Op = { axis, angle: -Math.PI / 2, pivot };
      // Keep it out of the ground (Sketch 3D lifts a sheet that would go under its floor).
      const box = engine.getSelectionBox(s, new THREE.Box3()) as THREE.Box3;
      const m = opMatrix(lay, 1);
      let low = Infinity;
      for (let i = 0; i < 8; i++) low = Math.min(low, new THREE.Vector3(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z).applyMatrix4(m).y);
      const lift = Math.max(0, groundHeight(engine) - low);
      glide(s, lift > 0 ? [lay, { move: new THREE.Vector3(0, lift, 0) }] : [lay], save({ ...c, step: 2, axis, pivot, lift }));
    } else {
      const ops: Op[] = [];
      if (c.lift > 0) ops.push({ move: new THREE.Vector3(0, -c.lift, 0) });
      ops.push({ axis: c.axis, angle: Math.PI / 2, pivot: c.pivot }, { axis: UP, angle: -Math.PI / 2, pivot: c.yawPivot });
      glide(s, ops, save({ ...c, step: 0 }));
    }
  };

  const align = () => {
    const s = target();
    if (!s) return;
    if (isSheet()) { engine.faceActiveSheetView(); return; }
    // Square on: the picked thing's own side (a model) or the world's side nearest to the way the view looks now.
    const view = engine.getCamera().getWorldDirection(new THREE.Vector3());
    const model = s === 'model' && engine.activeSelectedModelId ? engine.scene?.getObjectByProperty('uuid', engine.activeSelectedModelId) : null;
    const q = model ? model.getWorldQuaternion(new THREE.Quaternion()) : new THREE.Quaternion();
    const axes = [new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1)].map((a) => a.applyQuaternion(q));
    const best = axes.reduce((b, a) => (Math.abs(a.dot(view)) > Math.abs(b.dot(view)) ? a : b));
    engine.cameraController.snapToPlane(engine.getSelectionCenter(s), best);
    engine.markDirty?.();
  };

  /** Clone: the app's own Duplicate (a sheet, lines or a model); the copy is the picked one. One Undo step. */
  const clone = () => {
    const s = target();
    if (!s || busy.current) return;
    setAct(null);
    engine.cloneSelection(s);
    engine.markDirty?.();
  };

  /** Delete (moved here from the picked bar, owner 2026-11-30): a sheet, lines or a model. One Undo step. */
  const remove = () => {
    const s = target();
    if (!s || busy.current) return;
    setAct(null);
    if (isSheet()) engine.deleteActiveSheet(); else engine.deleteSelection(s);
    engine.markDirty?.();
  };
  const lastSheet = isSheet() && (engine.getSheets?.().length ?? 0) < 2;

  const nextSnap = () => { snap = SNAPS[(SNAPS.indexOf(snap) + 1) % SNAPS.length]; redraw((n) => n + 1); };
  const toggleTip = () => { tipOn = !tipOn; redraw((n) => n + 1); };
  const pickAct = (a: Act) => setAct((cur) => (cur === a ? null : a));

  // Turn / Size: a sheet over the picture takes the drag (a tap ends it).
  const screenOf = (p: THREE.Vector3) => {
    const r = (engine.getRenderer().domElement as HTMLCanvasElement).getBoundingClientRect();
    const v = p.clone().project(engine.getCamera());
    return { x: r.left + (v.x + 1) / 2 * r.width, y: r.top + (1 - v.y) / 2 * r.height };
  };
  const down = (e: React.PointerEvent<HTMLDivElement>) => {
    const s = target();
    if (!s || drag.current || busy.current) return;
    const pivot = (engine.getSelectionCenter(s) as THREE.Vector3).clone();
    const c = screenOf(pivot);
    const view = engine.getCamera().getWorldDirection(new THREE.Vector3());
    let axis = view.clone();
    if (isSheet() && engine.drawingPlaneMesh) {
      axis = new THREE.Vector3(0, 0, 1).applyQuaternion(engine.drawingPlaneMesh.getWorldQuaternion(new THREE.Quaternion())).normalize();
      if (axis.dot(view) < 0) axis.negate();
    }
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY, cx: c.x, cy: c.y, a0: Math.atan2(e.clientY - c.y, e.clientX - c.x), d0: Math.max(12, Math.hypot(e.clientX - c.x, e.clientY - c.y)), moved: false, pivot, axis, done: new THREE.Matrix4() };
  };
  const move = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    if (!d.moved) {
      if (Math.hypot(e.clientX - d.x, e.clientY - d.y) < 6) return;
      d.moved = true;
      engine.beginTransform(scopeRef.current);
    }
    let want: THREE.Matrix4, text: string;
    if (act === 'turn') {
      let a = Math.atan2(e.clientY - d.cy, e.clientX - d.cx) - d.a0;
      a = snapTurnRad(Math.atan2(Math.sin(a), Math.cos(a)), snap);
      want = opMatrix({ axis: d.axis, angle: a, pivot: d.pivot }, 1);
      text = `${Math.round(a / RAD)}°`;
    } else {
      const k = Math.max(0.1, Math.min(10, Math.round((Math.hypot(e.clientX - d.cx, e.clientY - d.cy) / d.d0) * 20) / 20));
      const p = d.pivot;
      want = new THREE.Matrix4().makeTranslation(p.x, p.y, p.z).multiply(new THREE.Matrix4().makeScale(k, k, k)).multiply(new THREE.Matrix4().makeTranslation(-p.x, -p.y, -p.z));
      text = `${k.toFixed(2)} x`;
    }
    engine.applyTransformMatrix(want.clone().multiply(d.done.clone().invert()), scopeRef.current);
    engine.markDirty?.();
    d.done = want;
    // Turning: the angle goes to the other side of the picked thing, away from the finger. Size stays by the finger.
    const at = act === 'turn' ? acrossFromFinger({ x: e.clientX, y: e.clientY }, { x: d.cx, y: d.cy }) : { x: e.clientX + 14, y: e.clientY - 34 };
    setLabel({ text, ...at, across: act === 'turn' });
  };
  const up = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    drag.current = null;
    setLabel(null);
    if (d.moved) engine.endTransform();
    else tapped.current = true;
  };
  // A tap without a drag: back to normal. Done on the click (not the finger lifting), so the click lands here and does not
  // go on to the picture and un-pick the thing.
  const tapped = useRef(false);
  const click = () => { if (tapped.current) { tapped.current = false; setAct(null); } };

  const values = { 'selection-ready': true, 'snap-label': snapLabel(snap) };
  // Settings' App size zooms the whole page; the words are placed in real screen pixels, as the finger is read.
  const zoom = parseFloat(document.documentElement.style.zoom) || 1;
  return createPortal(
    <>
      {on && act && (
        <div data-testid="pick-turn-drag" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onClick={click}
          style={{ position: 'fixed', inset: 0, zIndex: 38, touchAction: 'none', cursor: act === 'turn' ? 'grab' : 'nwse-resize' }} />
      )}
      {label && (
        <div className="zd-pick-turn-tag" data-testid="pick-turn-tag" style={{ position: 'fixed', left: label.x, top: label.y, transform: label.across ? 'translate(-50%, -50%)' : undefined, zIndex: 45, pointerEvents: 'none', ...(zoom === 1 ? null : { zoom: 1 / zoom }) }}>{label.text}</div>
      )}
      <div onPointerDown={(e) => e.stopPropagation()} style={{ display: 'contents' }}>
        <MenuStrip ref={barRef} className="zd-pick-bar zd-pick-turn-row" style={{ display: 'none', position: 'fixed', left: 0, top: 0, zIndex: 41 }} testId="pick-turn-row" bookId="pick-turn-row" menuId="pick-turn-row" bookValues={values} aria-label="Turn and size what is picked">
          <MenuButton bookId="pick-turn-row.turn-90" action="selection.turn-90" testId="pick-turn-90" icon="opt-turn90" label="Turn 90" onClick={turn90} />
          <MenuButton bookId="pick-turn-row.tip" action="selection.turn-tip" testId="pick-turn-tip" icon="opt-tip" label="Tip" primary={tipOn} onClick={toggleTip} />
          <MenuButton bookId="pick-turn-row.align" action="selection.align-view" testId="pick-turn-align" icon="opt-align" label="Align" onClick={align} />
          <MenuButton bookId="pick-turn-row.turn" action="selection.turn-drag" testId="pick-turn-turn" icon="opt-turn" label="Turn" primary={act === 'turn'} onClick={() => pickAct('turn')} />
          <MenuButton bookId="pick-turn-row.turn-snap" action="selection.turn-snap" testId="pick-turn-snap" icon="opt-snap" label={snapLabel(snap)} onClick={nextSnap} />
          <MenuButton bookId="pick-turn-row.size" action="selection.size-drag" testId="pick-turn-size" icon="opt-size" label="Size" primary={act === 'size'} onClick={() => pickAct('size')} />
          <MenuButton bookId="pick-turn-row.clone" action="selection.duplicate" testId="pick-turn-clone" icon="duplicate" label="Clone" onClick={clone} />
          <MenuButton bookId="pick-turn-row.delete-selection" action="selection.delete" testId="pick-delete" icon="trash" label="Delete" disabled={lastSheet} aria-label={lastSheet ? 'Delete (the last sheet stays)' : undefined} onClick={remove} />
        </MenuStrip>
      </div>
    </>,
    document.body,
  );
};
