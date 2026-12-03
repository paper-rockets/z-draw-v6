import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import * as THREE from 'three';
import type { StudioEngine } from '../core/studioEngine';

type Spot = { x: number; y: number; r: number };
const BAND_PX = 26;

/**
 * While Turn is on: a faint ring around the middle of the drawing sheet.
 * Drag the ring = spin the sheet in its own surface; drag inside = move it.
 * Does the same as the joystick, one undo step per drag.
 */
export function SheetTurnRing({ engine }: { engine: StudioEngine }) {
  const [spot, setSpot] = useState<Spot | null>(null);
  const drag = useRef<{ id: number; kind: 'spin' | 'move'; x: number; y: number; angle: number; cx: number; cy: number } | null>(null);

  // Follows the sheet on screen (only while Turn is on).
  useEffect(() => {
    let frame = 0;
    const corner = new THREE.Vector3();
    const update = () => {
      const sheet = engine.getDrawingPlane();
      const box = engine.container.getBoundingClientRect();
      if (sheet?.visible) {
        sheet.updateMatrixWorld(true);
        if (!sheet.geometry.boundingBox) sheet.geometry.computeBoundingBox();
        const b = sheet.geometry.boundingBox!;
        const camera = engine.getCamera();
        const toScreen = (v: THREE.Vector3) => {
          const p = v.applyMatrix4(sheet.matrixWorld).project(camera);
          return { x: box.left + (p.x + 1) * box.width / 2, y: box.top + (1 - p.y) * box.height / 2 };
        };
        const c = toScreen(corner.set(0, 0, 0));
        const pts = [[b.min.x, b.min.y], [b.max.x, b.min.y], [b.max.x, b.max.y], [b.min.x, b.max.y]].map(([x, y]) => toScreen(corner.set(x, y, 0)));
        const w = Math.max(...pts.map((p) => p.x)) - Math.min(...pts.map((p) => p.x));
        const h = Math.max(...pts.map((p) => p.y)) - Math.min(...pts.map((p) => p.y));
        const r = THREE.MathUtils.clamp(Math.min(w, h) * 0.32, 56, 140);
        const next = { x: c.x, y: c.y, r };
        setSpot((old) => old && Math.abs(old.x - next.x) < 0.5 && Math.abs(old.y - next.y) < 0.5 && Math.abs(old.r - next.r) < 0.5 ? old : next);
      } else setSpot(null);
      frame = requestAnimationFrame(update);
    };
    frame = requestAnimationFrame(update);
    const stop = () => { if (drag.current) { engine.endTransform(); drag.current = null; } };
    window.addEventListener('blur', stop);
    return () => { cancelAnimationFrame(frame); window.removeEventListener('blur', stop); stop(); };
  }, [engine]);

  if (!spot) return null;
  return createPortal(
    <div
      className="zd-sheet-ring"
      data-testid="sheet-turn-ring"
      style={{ left: spot.x - spot.r, top: spot.y - spot.r, width: spot.r * 2, height: spot.r * 2 }}
      aria-label="Drag the ring to spin the sheet, drag inside to move it"
      onPointerDown={(event) => {
        if (drag.current) return;
        event.preventDefault();
        event.stopPropagation();
        const dist = Math.hypot(event.clientX - spot.x, event.clientY - spot.y);
        drag.current = { id: event.pointerId, kind: dist > spot.r - BAND_PX ? 'spin' : 'move', x: event.clientX, y: event.clientY,
          angle: Math.atan2(event.clientY - spot.y, event.clientX - spot.x), cx: spot.x, cy: spot.y };
        event.currentTarget.setPointerCapture(event.pointerId);
        engine.beginTransform('sheet');
      }}
      onPointerMove={(event) => {
        const d = drag.current;
        if (!d || d.id !== event.pointerId) return;
        if (d.kind === 'spin') {
          const angle = Math.atan2(event.clientY - d.cy, event.clientX - d.cx);
          const delta = Math.atan2(Math.sin(angle - d.angle), Math.cos(angle - d.angle));
          d.angle = angle;
          engine.spinActiveSheet(delta);
        } else {
          engine.translateScreenExact(event.clientX - d.x, event.clientY - d.y, 'sheet');
          d.x = event.clientX;
          d.y = event.clientY;
        }
      }}
      onPointerUp={(event) => {
        if (!drag.current || drag.current.id !== event.pointerId) return;
        drag.current = null;
        engine.endTransform();
      }}
      onPointerCancel={() => {
        if (!drag.current) return;
        drag.current = null;
        engine.cancelTransform();
      }}
    >
      <span className="zd-sheet-ring-band" aria-hidden="true" />
      <span className="zd-sheet-ring-dot" aria-hidden="true" />
    </div>,
    document.body,
  );
}
