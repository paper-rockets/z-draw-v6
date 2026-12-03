import React, { useCallback, useEffect, useRef, useState } from 'react';
import { mountTactileAdapter } from './tactileAdapter';
import { TACTILE_GIZMO_CONFIG as CFG } from './tactileGizmoConfig';
import { useTactileGizmoOn } from './tactileGizmoStore';
import './tactileGizmo.css';
import type { TransformTargetScope } from '../../types';

export interface TactileGizmoHostProps {
  engine: any | null;
  hidden?: boolean;
  targetScope?: TransformTargetScope;
  onUndo?: () => void;
  onRedo?: () => void;
}

const POS_KEY = 'zd_tactile_gizmo_pos';
type Offset = { x: number; y: number };

const readOffset = (): Offset => {
  try {
    const v = JSON.parse(window.localStorage.getItem(POS_KEY) || 'null');
    if (v && Number.isFinite(v.x) && Number.isFinite(v.y)) return { x: v.x, y: v.y };
  } catch { /* storage unavailable: home corner */ }
  return { x: 0, y: 0 };
};

/** Biggest size (up to the cap) at which a box of this size still fits between the header, the left strip and the bottom row. */
const fitScale = (width: number, height: number, cap: number): number => {
  const h = (window.innerHeight - CFG.bottom - CFG.topClear) / height;
  const w = (window.innerWidth - CFG.right - CFG.leftClear) / width;
  return Math.max(CFG.minScale, Math.min(cap, h, w));
};

/** Keep the whole box on screen, wherever the person dragged it. */
const clampOffset = (o: Offset, width: number, height: number, scale: number): Offset => {
  const m = 4;
  const left0 = window.innerWidth - CFG.right - width * scale;
  const top0 = window.innerHeight - CFG.bottom - height * scale;
  return {
    x: Math.min(CFG.right - m, Math.max(m - left0, o.x)),
    y: Math.min(CFG.bottom - m, Math.max(m - top0, o.y)),
  };
};

/** Tactile gizmo: a small dot at the bottom right turns it on or off. While on, it takes the place of the app navigator. */
export const TactileGizmoHost: React.FC<TactileGizmoHostProps> = ({ engine, hidden = false, targetScope = 'none', onUndo, onRedo }) => {
  const on = useTactileGizmoOn();
  const targetScopeRef = useRef(targetScope);
  targetScopeRef.current = targetScope;
  const undoRef = useRef(onUndo);
  undoRef.current = onUndo;
  const redoRef = useRef(onRedo);
  redoRef.current = onRedo;
  const boxRef = useRef<HTMLDivElement | null>(null);
  const [panelOpen, setPanelOpen] = useState(false);
  const [panelH, setPanelH] = useState<number | null>(null);
  const [offset, setOffset] = useState<Offset>(readOffset);
  const [, setTick] = useState(0);
  const dims = useRef({ width: CFG.width, height: CFG.height, scale: 1 });

  useEffect(() => {
    const onResize = () => setTick((n) => n + 1);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const saveOffset = useCallback((o: Offset) => {
    try { window.localStorage.setItem(POS_KEY, JSON.stringify(o)); } catch { /* ignore */ }
  }, []);

  const onMove = useCallback((dx: number, dy: number) => {
    setOffset((prev) => {
      const next = clampOffset({ x: prev.x + dx, y: prev.y + dy }, dims.current.width, dims.current.height, dims.current.scale);
      saveOffset(next);
      return next;
    });
  }, [saveOffset]);

  const onMoveReset = useCallback(() => { setOffset({ x: 0, y: 0 }); saveOffset({ x: 0, y: 0 }); }, [saveOffset]);

  useEffect(() => {
    if (!engine || !on || hidden || !boxRef.current) return undefined;
    const mounted = mountTactileAdapter(engine, boxRef.current, { getScope: () => targetScopeRef.current, onUndo: () => undoRef.current?.(), onRedo: () => redoRef.current?.(), onPanelChange: setPanelOpen, onPanelSize: setPanelH, onMove, onMoveReset });
    return () => { mounted.stop(); setPanelOpen(false); setPanelH(null); };
  }, [engine, on, hidden, onMove, onMoveReset]);

  if (hidden || !engine) return null;
  const menuWidth = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--zd-menu-m')) || 320;
  const width = panelOpen ? Math.min(menuWidth, window.innerWidth - CFG.right - 8) : CFG.width;
  // Open menus retain the Colour text size; only the body scrolls on a short screen.
  const height = panelOpen ? Math.min(window.innerHeight - CFG.bottom - CFG.topClear, Math.max(CFG.height, panelH ?? CFG.panelHeight)) : CFG.height;
  const scale = panelOpen ? 1 : fitScale(width, height, CFG.maxScale);
  dims.current = { width, height, scale };
  // While an option panel is open it always sits in the home corner so it can never be cut off.
  const o = panelOpen ? { x: 0, y: 0 } : clampOffset(offset, width, height, scale);
  return (
    <>
      {on && (
        <div
          ref={boxRef}
          className="zd-tg-box"
          style={{ right: CFG.right, bottom: CFG.bottom, width, height, transform: `translate(${o.x}px, ${o.y}px) scale(${scale})` }}
          data-testid="tactile-gizmo-box"
        />
      )}
    </>
  );
};
