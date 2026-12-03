import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import * as THREE from 'three';
import type { StudioEngine } from '../core/studioEngine';
import { DotPickBar } from '../components/DotGizmo/DotPickBar';
import { sheetFrame, sheetMarks, toScreen, worldPerPixel } from './sheetChange';
import { closeSheetChange, useSheetChange } from './sheetChangeStore';
import '../components/DotGizmo/dotGizmo.css';
import './sheetChange.css';

/** The words while a mark is dragged (Viewport sends them): by the finger, or for a turn centred on x / y, away from it. */
export const SHEET_CHANGE_TIP = 'zd:sheet-change-tip';
export type SheetChangeTip = { text: string; x: number; y: number; across?: boolean } | null;
export const showSheetChangeTip = (tip: SheetChangeTip) => window.dispatchEvent(new CustomEvent(SHEET_CHANGE_TIP, { detail: tip }));

/** Copied from Z Sketch 3D concepts/sketch-lab/main.js (marks, turnMarks, pinMark, pinBase, pinLine), owner 2026-11-30. */
const CALM = 0x5f7f96;
function buildMarks() {
  const root = new THREE.Group();
  root.name = 'SheetChangeMarks';
  const V = () => new THREE.Vector3();
  const calmMat = new THREE.MeshBasicMaterial({ color: CALM, depthTest: false, transparent: true, toneMapped: false });
  const ringMat = new THREE.MeshBasicMaterial({ color: 0xf4ecdc, depthTest: false, transparent: true, opacity: 0.95, toneMapped: false });
  const dotted = () => {
    const g = new THREE.Group();
    const ring = new THREE.Mesh(new THREE.CircleGeometry(1.28, 20), ringMat); ring.renderOrder = 23;
    const dot = new THREE.Mesh(new THREE.CircleGeometry(1, 20), calmMat); dot.renderOrder = 24;
    g.add(ring, dot); root.add(g); return g;
  };
  const marks = [0, 1, 2, 3].map(dotted);
  const turnMarks = [0, 1, 2, 3, 4].map(() => { // four corners, then spin
    const g = new THREE.Group(), arc = new THREE.Mesh(new THREE.RingGeometry(5.8, 7.6, 20, 1, -1.1, 2.2), calmMat); arc.renderOrder = 24;
    g.add(arc); root.add(g); return { g, arc };
  });
  const pinMark = dotted();
  // The left / right arrow (ours): a thin bar with a head at each end, light edge behind it.
  const sideMark = new THREE.Group();
  const arrow = (g: number) => {
    const s = new THREE.Shape();
    const pts = [[-16, 0], [-9, 5], [-9, 0.9], [9, 0.9], [9, 5], [16, 0], [9, -5], [9, -0.9], [-9, -0.9], [-9, -5]];
    pts.forEach(([x, y], i) => { const X = x + Math.sign(x) * (Math.abs(x) > 10 ? g * 1.8 : -g), Y = y + Math.sign(y) * (Math.abs(y) > 2 ? g * 1.6 : g); if (i) s.lineTo(X, Y); else s.moveTo(X, Y); });
    return new THREE.ShapeGeometry(s);
  };
  const sideRing = new THREE.Mesh(arrow(1.2), ringMat), sideArrow = new THREE.Mesh(arrow(0), calmMat);
  sideRing.renderOrder = 23; sideArrow.renderOrder = 24;
  sideMark.add(sideRing, sideArrow); root.add(sideMark);
  const pinBase = new THREE.Mesh(new THREE.CircleGeometry(1, 16), calmMat);
  pinBase.renderOrder = 24; root.add(pinBase);
  const pinLine = new THREE.Line(new THREE.BufferGeometry().setFromPoints([V(), V()]), new THREE.LineBasicMaterial({ color: CALM, depthTest: false, transparent: true, toneMapped: false }));
  pinLine.renderOrder = 23; root.add(pinLine);
  root.traverse((o) => { o.frustumCulled = false; o.raycast = () => {}; });
  return { root, marks, turnMarks, pinMark, pinBase, pinLine, sideMark };
}
type Marks = ReturnType<typeof buildMarks>;

/** main.js frame loop + showSheetExtras: every mark faces you and keeps its size on screen. */
function showMarks(engine: StudioEngine, sheet: THREE.Mesh, k: Marks) {
  const camera = engine.getCamera(), x = sheetMarks(engine, sheet);
  const turn = camera.getWorldQuaternion(new THREE.Quaternion()), c = toScreen(engine, x.centre);
  const face = (o: THREE.Object3D, P: THREE.Vector3, size: number) => { o.visible = true; o.position.copy(P); o.quaternion.copy(turn); o.scale.setScalar(worldPerPixel(engine, P) * size); };
  k.turnMarks[4].g.visible = false; // no spin curve on a flat sheet
  k.sideMark.visible = false; // none when the sheet is seen edge on
  for (const m of x.marks) {
    if (m.kind === 'edge') face(k.marks[m.i], m.P, 4.5);
    else if (m.kind === 'pin') {
      face(k.pinMark, m.P, 4.5);
      face(k.pinBase, x.centre, 2.2);
      const a = k.pinLine.geometry.attributes.position as THREE.BufferAttribute;
      a.setXYZ(0, x.centre.x, x.centre.y, x.centre.z); a.setXYZ(1, m.P.x, m.P.y, m.P.z); a.needsUpdate = true;
    } else if (m.kind === 'side') {
      face(k.sideMark, m.P, 1);
      const f = sheetFrame(engine, sheet), s = toScreen(engine, x.centre.clone().addScaledVector(f.across, worldPerPixel(engine, x.centre) * 40));
      k.sideMark.rotateZ(Math.atan2(-(s.y - c.y), s.x - c.x));
    } else {
      const t = k.turnMarks[m.kind === 'spin' ? 4 : m.i], s = toScreen(engine, m.P);
      face(t.g, m.P, 1);
      t.arc.rotation.z = Math.atan2(-(s.y - c.y), s.x - c.x);
    }
  }
  k.root.userData.at = Object.fromEntries(x.marks.map((m) => [`${m.kind}-${m.i}`, toScreen(engine, m.P)])); // read by check-sheet-marks.mjs
}

/**
 * The marks on a sheet after a double tap (see sheetChange.ts) with its bar: To ground, Done. They are only drawn here;
 * Viewport.tsx reads the finger, so the pen can still draw straight through them.
 */
export function SheetChangeMarks({ engine }: { engine: StudioEngine | null }) {
  const sheet = useSheetChange();
  const [tip, setTip] = useState<SheetChangeTip>(null);

  useEffect(() => {
    const on = (event: Event) => setTip((event as CustomEvent<SheetChangeTip>).detail);
    window.addEventListener(SHEET_CHANGE_TIP, on);
    return () => window.removeEventListener(SHEET_CHANGE_TIP, on);
  }, []);

  useEffect(() => {
    if (!engine || !sheet) { setTip(null); return undefined; }
    const k = buildMarks();
    const home = ((engine as any).helperRoot ?? engine.scene) as THREE.Object3D;
    home.add(k.root);
    let raf = 0, last = '';
    const follow = () => {
      // Hidden, deleted or another sheet taken in hand: the marks go away.
      if (!sheet.parent || !sheet.visible || engine.getDrawingPlane() !== sheet) { closeSheetChange(); return; }
      raf = requestAnimationFrame(follow);
      const camera = engine.getCamera();
      camera.updateMatrixWorld();
      sheet.updateWorldMatrix(true, false);
      const key = [...camera.matrixWorld.elements, ...camera.projectionMatrix.elements, ...sheet.matrixWorld.elements, engine.container.clientWidth, engine.container.clientHeight].map((n) => n.toFixed(4)).join();
      if (key === last) return;
      last = key;
      showMarks(engine, sheet, k);
      engine.markDirty();
    };
    follow();
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') closeSheetChange(); };
    window.addEventListener('keydown', onKey);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('keydown', onKey);
      home.remove(k.root);
      k.root.traverse((o) => { const d = o as THREE.Mesh; d.geometry?.dispose(); (d.material as THREE.Material | undefined)?.dispose(); });
      engine.markDirty();
    };
  }, [engine, sheet]);

  if (!engine || !sheet) return null;
  // Settings' App size zooms the whole page; the words are placed in real screen pixels, as the finger is read.
  const zoom = parseFloat(document.documentElement.style.zoom) || 1;
  const unzoom = zoom === 1 ? undefined : ({ zoom: 1 / zoom } as React.CSSProperties);
  return (
    <>
      {tip && createPortal(<div className="zd-sheetmarks-tip" data-across={tip.across ? '' : undefined} role="status" style={{ left: tip.x, top: tip.y, ...unzoom }}>{tip.text}</div>, document.body)}
      <DotPickBar engine={engine} scope="sheet" shown onDone={closeSheetChange} />
    </>
  );
}
