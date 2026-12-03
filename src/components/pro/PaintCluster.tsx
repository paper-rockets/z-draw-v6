import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { GripHorizontal } from 'lucide-react';
import {
  readStudioDockPreferences,
  STUDIO_DOCK_EVENT,
  StudioDockPreferences,
  writeStudioDockPreferences,
} from '../studio/studioDockPreferences';
import { railFractionFor, railTopFor, RailBounds } from './railGeometry';
import { writeBarsSide } from '../../shell/barsSide';
import { RAIL_MOVED_EVENT, setRailAdjusting, setRailPreview, useRailAdjusting, useRailPreview } from './railStore';

const MARGIN = 8;

/** Measures the safe vertical travel from the real header, bottom strip and viewport. */
const measureBounds = (cluster: HTMLElement): RailBounds => {
  const rect = cluster.getBoundingClientRect();
  let min = MARGIN;
  document.querySelectorAll<HTMLElement>('.zd-header-left, [data-testid="quiet-header"]').forEach((el) => {
    const r = el.getBoundingClientRect();
    if (r.width > 0 && r.left < rect.right && r.right > rect.left) min = Math.max(min, r.bottom + MARGIN);
  });
  let max = window.innerHeight - MARGIN;
  const dock = document.querySelector<HTMLElement>('.paperrocket-bottom-dock .zd-dock');
  if (dock) {
    const r = dock.getBoundingClientRect();
    if (r.width > 0 && r.left < rect.right && r.right > rect.left) max = Math.min(max, r.top - MARGIN);
  }
  return { min, max: Math.max(max, min) };
};

export interface PaintClusterProps {
  children: React.ReactNode;
  theme?: 'light' | 'dark';
}

/**
 * The left brush column plus Undo / Redo as ONE movable cluster. The vertical position is a fraction
 * (0 = highest safe spot, 1 = lowest) kept in the dock preferences, so it survives resizes and UI scale.
 */
export const PaintCluster: React.FC<PaintClusterProps> = ({ children, theme = 'dark' }) => {
  const ref = useRef<HTMLDivElement>(null);
  const [saved, setSaved] = useState<number | null>(() => readStudioDockPreferences().paintRailVerticalPosition);
  const [dragFraction, setDragFraction] = useState<number | null>(null);
  const [layout, setLayout] = useState<{ top: number; maxHeight: number | null; ready: boolean }>({ top: 0, maxHeight: null, ready: false });
  const [tick, setTick] = useState(0);
  const adjusting = useRailAdjusting();
  const preview = useRailPreview();
  const drag = useRef<{ offset: number; id: number } | null>(null);
  const raf = useRef(0);
  const fractionRef = useRef<number | null>(null);

  const fraction = dragFraction ?? preview ?? saved;
  fractionRef.current = fraction;

  // Saved preference changes (Preferences slider, Reset, other tabs).
  useEffect(() => {
    const onChange = (event: Event) => {
      const next = (event as CustomEvent<StudioDockPreferences>).detail;
      if (next) setSaved(next.paintRailVerticalPosition);
    };
    window.addEventListener(STUDIO_DOCK_EVENT, onChange);
    return () => window.removeEventListener(STUDIO_DOCK_EVENT, onChange);
  }, []);

  // Remeasure whenever anything that changes the safe travel changes.
  useEffect(() => {
    const bump = () => setTick((value) => value + 1);
    window.addEventListener('resize', bump);
    window.addEventListener('orientationchange', bump);
    document.addEventListener('fullscreenchange', bump);
    const vv = window.visualViewport;
    vv?.addEventListener('resize', bump);
    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(bump);
      if (ref.current) observer.observe(ref.current);
      document.querySelectorAll('.zd-header-left, .paperrocket-bottom-dock .zd-dock, .zd-qtools').forEach((el) => observer?.observe(el));
    }
    return () => {
      window.removeEventListener('resize', bump);
      window.removeEventListener('orientationchange', bump);
      document.removeEventListener('fullscreenchange', bump);
      vv?.removeEventListener('resize', bump);
      observer?.disconnect();
    };
  }, []);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const bounds = measureBounds(el);
    // The button-size setting uses CSS zoom. `scrollHeight` remains in unzoomed CSS
    // pixels, while the safe bounds are screen pixels. Convert between those units
    // so a 200% paint rail stays inside the screen instead of starting below it.
    // Measured, so it also covers App size's page zoom on PCs (index.html), not only the button-size setting.
    const rootScale = el.offsetHeight > 0 ? el.getBoundingClientRect().height / el.offsetHeight : 1;
    // scrollHeight is the natural height even when we have limited the visible height.
    const natural = el.scrollHeight * rootScale;
    const available = bounds.max - bounds.min;
    const scrolls = natural > available;
    const height = scrolls ? available : natural;
    const top = railTopFor(fraction, bounds, height) / rootScale;
    const maxHeight = scrolls ? available / rootScale : null;
    setLayout((prev) => (
      prev.ready && Math.abs(prev.top - top) < 0.5 && prev.maxHeight === maxHeight
        ? prev
        : { top, maxHeight, ready: true }
    ));
  }, [fraction, tick, adjusting]);

  // Anything anchored to the cluster (the colour menu) follows it.
  useLayoutEffect(() => {
    window.dispatchEvent(new Event(RAIL_MOVED_EVENT));
  }, [layout.top, layout.maxHeight]);

  const endDrag = useCallback(() => {
    drag.current = null;
    cancelAnimationFrame(raf.current);
    setDragFraction(null);
  }, []);

  // Escape: cancel a drag (restoring the last saved spot) or leave Move toolbar mode.
  useEffect(() => {
    if (!adjusting) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if (drag.current) endDrag();
      else setRailAdjusting(false);
    };
    const onBlur = () => endDrag();
    window.addEventListener('keydown', onKey);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('blur', onBlur);
    };
  }, [adjusting, endDrag]);

  useEffect(() => () => { setRailAdjusting(false); setRailPreview(null); cancelAnimationFrame(raf.current); }, []);

  const onGripDown = (event: React.PointerEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    const el = ref.current;
    if (!el) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { offset: event.clientY - el.getBoundingClientRect().top, id: event.pointerId };
  };
  const onGripMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const el = ref.current;
    if (!drag.current || !el) return;
    event.stopPropagation();
    const y = event.clientY;
    cancelAnimationFrame(raf.current);
    raf.current = requestAnimationFrame(() => {
      if (!drag.current || !ref.current) return;
      const bounds = measureBounds(ref.current);
      const height = Math.min(ref.current.scrollHeight, bounds.max - bounds.min);
      setDragFraction(railFractionFor(y - drag.current.offset, bounds, height));
    });
  };
  const onGripUp = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!drag.current) return;
    event.stopPropagation();
    cancelAnimationFrame(raf.current);
    const final = fractionRef.current;
    drag.current = null;
    setDragFraction(null);
    // Dropped on the other half of the screen: all bars snap to that side.
    writeBarsSide(event.clientX > window.innerWidth / 2 ? 'right' : 'left');
    if (final !== null && final !== saved) {
      writeStudioDockPreferences({ ...readStudioDockPreferences(), paintRailVerticalPosition: final });
    }
  };

  return (
    <div
      ref={ref}
      className="zd-qcluster"
      data-theme={theme}
      data-adjusting={adjusting ? 'true' : 'false'}
      data-scroll={layout.maxHeight !== null ? 'true' : 'false'}
      data-testid="paint-cluster"
      style={{
        top: layout.top,
        maxHeight: layout.maxHeight ?? undefined,
        visibility: layout.ready ? 'visible' : 'hidden',
      }}
    >
      {adjusting && (
        <div className="zd-qcluster-adjust">
          <div
            className="zd-qcluster-grip"
            role="slider"
            tabIndex={0}
            aria-label="Move toolbar up or down, or drag across to the other side"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round((fraction ?? 0.5) * 100)}
            data-testid="paint-cluster-grip"
            onPointerDown={onGripDown}
            onPointerMove={onGripMove}
            onPointerUp={onGripUp}
            onPointerCancel={endDrag}
            onLostPointerCapture={endDrag}
            onKeyDown={(event) => {
              const step = event.shiftKey ? 0.1 : 0.02;
              const current = fraction ?? 0.5;
              let next: number | null = null;
              if (event.key === 'ArrowUp') next = Math.max(0, current - step);
              if (event.key === 'ArrowDown') next = Math.min(1, current + step);
              if (next === null) return;
              event.preventDefault();
              writeStudioDockPreferences({ ...readStudioDockPreferences(), paintRailVerticalPosition: next });
            }}
          >
            <GripHorizontal strokeWidth={1.6} />
          </div>
          <button type="button" className="zd-btn zd-qcluster-done" onClick={() => setRailAdjusting(false)} data-testid="paint-cluster-done">
            Done
          </button>
        </div>
      )}
      {children}
    </div>
  );
};
