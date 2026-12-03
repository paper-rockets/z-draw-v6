import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { createPortal } from 'react-dom';
import { pickDockRow } from './pickDock';
import type { TransformTargetScope } from '../../types';
import { MenuStrip } from '../menuKit/MenuStrip';
import { MenuButton } from '../menuKit/MenuButton';
import { toGround } from '../../shell/toGround';
import { PickTurnRow } from '../../shell/PickTurnRow';

/** Owner 2026-10-22: Copy / Paste / Delete like the sandbox row, but placed smarter: a small bar that floats
 *  just above whatever is picked and follows it (below it when there is no room above). Lines get
 *  Copy and Paste (once something is copied). Delete is in the turn row under it (owner 2026-11-30, PickTurnRow.tsx).
 *  Owner 2026-11-30: everything picked, the sheet too, gets To ground. While the sheet's change marks show
 *  (SheetChangeMarks.tsx draws this same bar) it also has Done. */
const GAP = 14;
const MARKS_GAP = 64; // clear of the sheet's change marks
const TOP_KEEP = 64; // stay clear of the top tool bar

export const DotPickBar: React.FC<{ engine: any; scope: TransformTargetScope; shown: boolean; onDone?: () => void }> = ({ engine, scope, shown, onDone }) => {
  const barRef = useRef<HTMLElement | null>(null);
  const scopeRef = useRef(scope);
  scopeRef.current = scope;
  const lines = scope === 'selected_strokes';
  const sheet = scope === 'sheet' || (scope === 'model' && !!engine.isCanvasSelected?.());
  const model = scope === 'model' && !sheet;
  const on = shown && (lines || model || sheet);
  const gapRef = useRef(GAP);
  gapRef.current = onDone ? MARKS_GAP : GAP;
  const onRef = useRef(on);
  onRef.current = on;
  const [canPaste, setCanPaste] = useState(false);
  // Owner 2026-11-01 ("the Copy button gives no feedback"): the button says "Copied" / "Pasted" for a moment.
  const [flash, setFlash] = useState<'copy' | 'paste' | null>(null);
  const flashTimer = useRef(0);
  const showFlash = (which: 'copy' | 'paste') => { setFlash(which); window.clearTimeout(flashTimer.current); flashTimer.current = window.setTimeout(() => setFlash(null), 1400); };
  useEffect(() => () => window.clearTimeout(flashTimer.current), []);
  useEffect(() => { setCanPaste((engine.strokePipeline?.clipboardStrokes?.length ?? 0) > 0); }, [engine, on, scope]);

  useEffect(() => {
    const bar = barRef.current;
    if (!bar) return undefined;
    const box = new THREE.Box3();
    const corner = new THREE.Vector3();
    let raf = 0;
    const place = () => {
      raf = requestAnimationFrame(place);
      // Owner 2026-10-26 ("Delete does nothing"): with no single model picked the target is "All 3D models",
      // where Duplicate and Delete have nothing to act on, so the bar stays hidden.
      const noModel = scopeRef.current === 'model' && !engine.activeSelectedModelId;
      if (!onRef.current || noModel || engine.getSelectionBox(scopeRef.current, box).isEmpty()) { bar.style.display = 'none'; return; }
      const camera = engine.getCamera() as THREE.Camera;
      const r = (engine.getRenderer().domElement as HTMLCanvasElement).getBoundingClientRect();
      let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity, front = 0;
      for (let i = 0; i < 8; i++) {
        corner.set(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z).project(camera);
        if (corner.z >= 1) continue;
        front++;
        const x = r.left + (corner.x + 1) / 2 * r.width, y = r.top + (1 - corner.y) / 2 * r.height;
        minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y);
      }
      if (!front) { bar.style.display = 'none'; return; }
      bar.style.display = '';
      // Owner 2026-11-19: in the top bar (pickDock.ts) it no longer follows the picked thing.
      if (bar.closest('.zd-pick-dock')) { if (bar.style.transform) bar.style.transform = ''; return; }
      const w = bar.offsetWidth, h = bar.offsetHeight;
      let y = minY - gapRef.current - h;
      if (y < TOP_KEEP) y = Math.min(maxY + gapRef.current, window.innerHeight - h - 8);
      const x = Math.min(Math.max((minX + maxX) / 2 - w / 2, 8), window.innerWidth - w - 8);
      bar.style.transform = `translate(${Math.round(x)}px, ${Math.round(Math.max(y, TOP_KEEP))}px)`;
    };
    raf = requestAnimationFrame(place);
    return () => cancelAnimationFrame(raf);
  }, [engine]);

  const copy = () => {
    const ids = engine.getSelectedStrokeIds?.() ?? [];
    if (ids.length && engine.strokePipeline.copyStrokeIds(ids) > 0) { setCanPaste(true); showFlash('copy'); }
  };
  const paste = () => { if (engine.strokePipeline.pasteStrokes(engine.activeLayerId) > 0) { engine.setSelectedStrokes?.(engine.strokePipeline.lastPastedIds); showFlash('paste'); } };
  const ground = () => toGround(engine, scopeRef.current);

  const values = { 'selection-kind': lines ? 'lines' : sheet ? 'sheet' : 'model', 'sheet-changing': !!onDone, 'selection-ready': true, 'clipboard-state': canPaste ? 'ready' : 'empty', 'copy-label': flash === 'copy' ? 'Copied' : 'Copy', 'paste-label': flash === 'paste' ? 'Pasted' : 'Paste' };
  const dockRow = pickDockRow(1);
  const body = (
    <div onPointerDown={(e) => e.stopPropagation()} style={{ display: 'contents' }}>
      {/* Owner 2026-11-30: Sketch 3D's turn row (Turn 90, Tip, Align, Turn, 45, Size) for anything picked. */}
      <PickTurnRow engine={engine} scope={scope} on={on} />
      <MenuStrip ref={barRef} className="zd-pick-bar" style={{ display: 'none' }} testId="dot-pick-bar" bookId="copy-paste-delete-bar" menuId="copy-paste-delete-bar" bookValues={values} aria-label="What you can do with what is picked">
        {lines && <MenuButton bookId="copy-paste-delete-bar.copy-selection" action="selection.copy" testId="pick-copy" label={flash === 'copy' ? 'Copied' : 'Copy'} onClick={copy} />}
        {lines && canPaste && <MenuButton bookId="copy-paste-delete-bar.paste-selection" action="selection.paste" testId="pick-paste" label={flash === 'paste' ? 'Pasted' : 'Paste'} onClick={paste} />}
        {/* Owner 2026-10-31 (duplicates D5): no Duplicate here; the toolbar's Duplicate button and the on-canvas strip have it. */}
        <MenuButton bookId="copy-paste-delete-bar.to-ground" action="selection.to-ground" testId="pick-ground" label="Snap to ground" onClick={ground} />
        {onDone && <MenuButton bookId="copy-paste-delete-bar.sheet-done" action="selection.sheet-done" testId="pick-sheet-done" label="Done" onClick={onDone} />}
      </MenuStrip>
    </div>
  );
  return dockRow ? createPortal(body, dockRow) : body;
};
