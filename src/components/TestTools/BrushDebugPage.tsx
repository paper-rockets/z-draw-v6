import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import type { BrushSettings } from '../../types';
import type { StudioEngine } from '../../core/studioEngine';
import { BOARDS, COL_STEP, ROW_STEP, boardFrame, buildBoard, cellStart, clearBoard, drawBoard, type BoardFrame, type BoardId, type DebugBoard } from './brushDebugBoards';
import './brushDebug.css';

/** Fired by the test tools menu to open the brush debug page. ?brushdebug=1 in the address opens it too. */
export const OPEN_BRUSH_DEBUG_EVENT = 'zd:open-brush-debug';
export const openBrushDebug = (): void => { window.dispatchEvent(new Event(OPEN_BRUSH_DEBUG_EVENT)); };

interface Shown { board: DebugBoard; frame: BoardFrame; ids: string[] }

/**
 * Owner request 2026-10-30: one page that draws a test line for every brush, side by side,
 * so odd combinations (Toon, Glow, foil...) can be compared. Lines are real strokes in the scene,
 * labels follow them while the view turns. Clear removes them again.
 */
export const BrushDebugHost: React.FC<{ engine: StudioEngine | null; brushSettings: BrushSettings; layerId: string }> = ({ engine, brushSettings, layerId }) => {
  const [open, setOpen] = useState(() => {
    try { return new URLSearchParams(window.location.search).get('brushdebug') === '1'; } catch { return false; }
  });
  const [busy, setBusy] = useState<BoardId | null>(null);
  const [folded, setFolded] = useState(false);
  const [status, setStatus] = useState('Pick a board. Lines are drawn around the orbit point; turn and zoom the view to look closer.');
  const shownRef = useRef<Shown | null>(null);
  const labelsRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const on = () => setOpen(true);
    window.addEventListener(OPEN_BRUSH_DEBUG_EVENT, on);
    return () => window.removeEventListener(OPEN_BRUSH_DEBUG_EVENT, on);
  }, []);

  // Keeps the row and column labels on top of their lines while the view moves.
  useEffect(() => {
    if (!open || !engine) return undefined;
    let raf = 0;
    const v = new THREE.Vector3();
    const tick = () => {
      raf = requestAnimationFrame(tick);
      const host = labelsRef.current;
      const shown = shownRef.current;
      if (!host) return;
      if (!shown) { host.replaceChildren(); return; }
      const camera = engine.getCamera();
      const rect = engine.getRenderer().domElement.getBoundingClientRect();
      const place = (el: HTMLElement, world: THREE.Vector3) => {
        v.copy(world).project(camera);
        const hidden = v.z > 1 || v.z < -1;
        el.style.display = hidden ? 'none' : '';
        el.style.transform = `translate(${rect.left + (v.x + 1) / 2 * rect.width}px, ${rect.top + (1 - v.y) / 2 * rect.height}px)`;
      };
      const { board, frame } = shown;
      if (host.childElementCount !== board.rows.length + board.cols.length) {
        host.replaceChildren(
          ...board.rows.map((text) => Object.assign(document.createElement('span'), { className: 'zd-bd-label zd-bd-row', textContent: text })),
          ...board.cols.map((text) => Object.assign(document.createElement('span'), { className: 'zd-bd-label zd-bd-col', textContent: text })),
        );
      }
      const children = host.children;
      board.rows.forEach((_, r) => place(children[r] as HTMLElement, cellStart(frame, r, 0).addScaledVector(frame.right, -0.06)));
      board.cols.forEach((_, c) => place(children[board.rows.length + c] as HTMLElement,
        frame.origin.clone().addScaledVector(frame.right, c * COL_STEP + 0.1).addScaledVector(frame.up, ROW_STEP * 0.4)));
    };
    tick();
    return () => cancelAnimationFrame(raf);
  }, [open, engine]);

  if (!open) return null;

  const clear = () => {
    if (engine && shownRef.current) clearBoard(engine, shownRef.current.ids);
    shownRef.current = null;
  };

  const show = async (id: BoardId) => {
    if (!engine || busy) return;
    setBusy(id);
    setStatus('Drawing...');
    try {
      clear();
      const board = await buildBoard(id, brushSettings);
      const frame = boardFrame(engine, board);
      const ids = drawBoard(engine, board, frame, layerId);
      shownRef.current = { board, frame, ids };
      const failed = board.cells.length - ids.length;
      setStatus(`${ids.length} lines drawn${failed ? `, ${failed} failed (see console)` : ''}. Pressure is low at both ends of each line. Zoom out to see the column names at the top; Hide folds this panel.`);
    } catch (error: any) {
      setStatus(`Could not draw: ${String(error?.message || error)}`);
    } finally {
      setBusy(null);
    }
  };

  const close = () => { clear(); setOpen(false); };

  return (
    <>
      <div className="zd-bd-labels" ref={labelsRef} aria-hidden="true" />
      <div className="zd-bd" role="dialog" aria-label="Brush debug" data-testid="brush-debug">
        <div className="zd-bd-head">
          <strong>Brush debug</strong>
          <span>
            <button type="button" onClick={() => setFolded((v) => !v)} data-testid="brush-debug-fold">{folded ? 'Show' : 'Hide'}</button>
            <button type="button" onClick={close} data-testid="brush-debug-close">Close</button>
          </span>
        </div>
        {!folded && <>
        <div className="zd-bd-list">
          {BOARDS.map((b) => (
            <button key={b.id} type="button" data-testid={`brush-debug-${b.id}`} disabled={!engine || busy !== null}
              onClick={() => void show(b.id)}>
              {busy === b.id ? 'Drawing...' : b.label}
            </button>
          ))}
          <button type="button" data-testid="brush-debug-clear" disabled={busy !== null}
            onClick={() => { clear(); setStatus('Test lines removed.'); }}>Clear test lines</button>
        </div>
        <p className="zd-bd-status" data-testid="brush-debug-status">{status}</p>
        </>}
      </div>
    </>
  );
};
