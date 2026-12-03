import React, { useEffect, useState } from 'react';
import { MenuIcon } from '../menuKit/MenuIcon';
import type { StudioEngine } from '../../core/studioEngine';
import type { TransformTargetScope } from '../../types';
import { GizmoOptionsBook } from './GizmoOptionsBook';
import { createPortal } from 'react-dom';
import { pickDockRow } from '../DotGizmo/pickDock';
import './gizmoOptions.css';

type Props = { engine: StudioEngine | null; targetScope: TransformTargetScope; kind: 'crown' | 'collar' | 'spatial'; hidden?: boolean };
const GEAR = 44;
const ANCHOR: Record<Props['kind'], string> = { crown: '.zd-dot-tools', collar: '.jn-wrap', spatial: '' };

/** Group 6 (owner 2026-11-01, T10): the same "Transform options" menu the Puck opens (views, move / turn / resize numbers, stamp),
 *  opened from a gear next to the Crown, Collar and Spatial gizmos so every gizmo gives the same menu. */
export function GizmoOptionsHost({ engine, targetScope, kind, hidden = false }: Props) {
  const [open, setOpen] = useState(false);
  const [waiting, setWaiting] = useState(false);
  const [at, setAt] = useState<{ left?: number; right?: number; bottom: number }>({ right: 12, bottom: 260 });
  useEffect(() => {
    const place = () => {
      // The Crown and its gear stay hidden until something is picked (owner 2026-11-01).
      if (kind === 'crown') setWaiting(document.querySelector('.zd-dot-box')?.getAttribute('data-picked') === 'no');
      const el = ANCHOR[kind] ? document.querySelector(ANCHOR[kind]) : null;
      const r = el?.getBoundingClientRect();
      // The 3D guide bar (Move handles / Done / Cancel) must stay tappable: lift the gear clear above it when they would overlap.
      const guide = document.querySelector<HTMLElement>('[data-testid="guide-control-bar"]')?.getBoundingClientRect();
      const clear = (start: { left?: number; right?: number; bottom: number }) => {
        // A tall toolbar column on the right must not sit under the gear: move the gear to its left.
        let pos = start;
        for (const bar of document.querySelectorAll<HTMLElement>('.zd-applayout-bar')) {
          const br = bar.getBoundingClientRect();
          if (br.height <= br.width * 1.5 || br.left + br.width / 2 < window.innerWidth / 2 || pos.right === undefined) continue;
          const top = window.innerHeight - pos.bottom - GEAR;
          if (top < br.bottom && top + GEAR > br.top && window.innerWidth - pos.right - GEAR < br.right && window.innerWidth - pos.right > br.left)
            pos = { ...pos, right: window.innerWidth - br.left + 8 };
        }
        if (!guide || guide.width < 1 || guide.height < 1) return pos;
        const x1 = pos.left ?? window.innerWidth - (pos.right ?? 0) - GEAR;
        const top = window.innerHeight - pos.bottom - GEAR;
        const hit = x1 < guide.right && x1 + GEAR > guide.left && top < guide.bottom && top + GEAR > guide.top;
        return hit ? { ...pos, bottom: window.innerHeight - guide.top + 8 } : pos;
      };
      if (!r || r.height < 20) { setAt(clear({ right: 12, bottom: 260 })); return; }
      if (kind === 'crown') { setAt(clear({ left: Math.min(window.innerWidth - 56, r.right + 8), bottom: Math.max(8, window.innerHeight - r.bottom) })); return; } // beside the minimise button
      const bottom = Math.min(window.innerHeight - 56, Math.max(60, window.innerHeight - r.top + 6));
      setAt(clear(kind === 'collar' ? { left: Math.max(8, r.left), bottom } : { right: Math.max(8, window.innerWidth - r.right), bottom }));
    };
    place(); const t = window.setInterval(place, 400);
    return () => window.clearInterval(t);
  }, [kind]);
  // Its own menu can sit on the right, which counts as a covering menu and sets `hidden`: keep the gear and menu while open or the page loops.
  if ((hidden && !open) || !engine || waiting) return null;
  const scope = targetScope === 'none' || (targetScope === 'model' && engine.isCanvasSelected()) ? 'sheet' : targetScope;
  // Owner 2026-11-18 ("I don't think it does anything"): with the sheet picked the menu only said "Change sheet size in
  // Sheet controls", so the gear is not shown for the sheet. Lines and models keep it.
  if (scope === 'sheet') return null;
  // Owner 2026-11-19: beside the Crown gizmo the gear sits in the top bar (pickDock.ts, row 2) with Snap and Minimise.
  const dockRow = kind === 'crown' ? pickDockRow(2) : null;
  const gear = (
      <button type="button" className="zd-gizmo-gear" data-testid="gizmo-options-gear" data-book-id="gizmo-gear.gear-options" data-book-kind="pills" data-choice="0" data-choice-value="&quot;options&quot;" data-item="gizmo-gear.gear-options" data-go="transform-options" aria-label="Transform options" aria-expanded={open}
        style={dockRow ? undefined : { left: at.left, right: at.right, bottom: at.bottom }} onClick={() => setOpen((v) => !v)}>
        <MenuIcon name="settings" style={{ width: 20, height: 20 }} />
      </button>);
  return (
    <>
      {dockRow ? createPortal(gear, dockRow) : gear}
      <GizmoOptionsBook open={open} onClose={() => setOpen(false)} engine={engine} scope={scope}
        stateId={`${kind}-gizmo-menu`} />
    </>
  );
}
