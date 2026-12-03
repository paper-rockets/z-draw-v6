import React, { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { subscribeFps, getFps } from '../core/telemetryStore';

interface FpsCounterProps {
  uiScale?: number;
}

/**
 * Pro Mode FPS & Input Lag Diagnostics Counter.
 *
 * Provides both a compact badge and a full multi-line debug mode showing:
 * - now: Current frame rate with idle/resting detection.
 * - draw: Active drawing frame rate while pen/finger touches screen.
 * - lag: Real-time input latency (ms) from pointer movement to frame render (the input line).
 *
 * Click to toggle between compact pill and full 3-line debug diagnostics.
 */
const FpsCounterComponent: React.FC<FpsCounterProps> = ({ uiScale = 1.0 }) => {
  const fps = useSyncExternalStore(subscribeFps, getFps, getFps);
  const [lagMs, setLagMs] = useState<number>(0);
  const [activeFps, setActiveFps] = useState<number>(0);
  const [isExpanded, setIsExpanded] = useState<boolean>(() => {
    try {
      return localStorage.getItem('remix3d_pro_debug_mode') === 'true';
    } catch {
      return false;
    }
  });

  const pendingInputAt = useRef<number | null>(null);
  const isDown = useRef<boolean>(false);
  const smoothedLag = useRef<number>(0);
  const rafId = useRef<number | null>(null);

  useEffect(() => {
    if (!isExpanded) return;
    const onDown = () => {
      isDown.current = true;
      pendingInputAt.current = performance.now();
    };
    const onMove = () => {
      if (isDown.current && pendingInputAt.current === null) {
        pendingInputAt.current = performance.now();
      }
    };
    const onUp = () => {
      isDown.current = false;
      pendingInputAt.current = null;
    };

    const opts = { capture: true, passive: true } as AddEventListenerOptions;
    window.addEventListener('pointerdown', onDown, opts);
    window.addEventListener('pointermove', onMove, opts);
    window.addEventListener('pointerup', onUp, opts);
    window.addEventListener('pointercancel', onUp, opts);

    const tick = () => {
      const t = pendingInputAt.current;
      if (t !== null) {
        const sample = performance.now() - t;
        pendingInputAt.current = null;
        smoothedLag.current = smoothedLag.current * 0.8 + sample * 0.2;
        setLagMs(smoothedLag.current);
      }
      if (isDown.current) {
        setActiveFps(getFps());
      }
      rafId.current = requestAnimationFrame(tick);
    };
    rafId.current = requestAnimationFrame(tick);

    return () => {
      window.removeEventListener('pointerdown', onDown, opts);
      window.removeEventListener('pointermove', onMove, opts);
      window.removeEventListener('pointerup', onUp, opts);
      window.removeEventListener('pointercancel', onUp, opts);
      if (rafId.current !== null) cancelAnimationFrame(rafId.current);
      onUp();
    };
  }, [isExpanded]);

  const resting = !isDown.current;
  const handleToggle = () => {
    const next = !isExpanded;
    setIsExpanded(next);
    try { localStorage.setItem('remix3d_pro_debug_mode', String(next)); } catch { /* this visit only */ }
  };

  return (
    <div
      style={{
        transform: uiScale !== 1.0 ? `scale(${uiScale})` : undefined,
        transformOrigin: 'bottom right',
        right: 'max(12px, env(safe-area-inset-right))',
        bottom: 'calc(var(--zd-safe-bottom, env(safe-area-inset-bottom, 0px)) + 12px)',
      }}
      className="fixed z-20 pointer-events-auto select-none"
      data-testid="fps-counter"
    >
      <button
        type="button"
        onClick={handleToggle}
        aria-expanded={isExpanded}
        title={isExpanded ? 'Hide frame rate details' : 'Show frame rate details'}
        style={{
          minWidth: 'unset',
          minHeight: 'unset',
          background: 'var(--zd-ed-bg, var(--app-bg))',
          color: 'var(--zd-ed-fg, var(--app-fg))',
          border: '1px solid var(--zd-ed-line, var(--app-border))',
        }}
        className={`text-right font-mono text-menu-label rounded-xl cursor-pointer select-none active:opacity-70 ${isExpanded ? 'p-2.5 min-w-[130px]' : 'px-2.5 py-1.5'}`}
      >
        {isExpanded ? (
          <div className="flex flex-col gap-1 leading-tight text-right">
            <div className="flex items-center justify-between pb-1 mb-0.5 border-b border-neutral-300/40 dark:border-neutral-700/40">
              <span className="text-menu-tiny font-semibold tracking-wider uppercase opacity-60">PRO DEBUG</span>
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
            </div>
            <div className="flex items-baseline justify-between gap-3">
              <span className="opacity-60">now</span>
              <div className="flex items-baseline gap-1">
                <span className={`font-bold tabular-nums ${resting ? 'opacity-60' : ''}`}>{fps}</span>
                <span className="opacity-50 text-menu-tiny">{resting ? 'fps · resting' : 'fps'}</span>
              </div>
            </div>
            <div className="flex items-baseline justify-between gap-3">
              <span className="opacity-60">draw</span>
              <div className="flex items-baseline gap-1">
                <span className="font-bold tabular-nums">{activeFps || '--'}</span>
                <span className="opacity-50 text-menu-tiny">fps</span>
              </div>
            </div>
            <div className="flex items-baseline justify-between gap-3">
              <span className="font-semibold opacity-90">lag</span>
              <div className="flex items-baseline gap-1">
                <span className="font-bold tabular-nums">{lagMs ? lagMs.toFixed(0) : '--'}</span>
                <span className="opacity-70 text-menu-tiny">ms (input)</span>
              </div>
            </div>
          </div>
        ) : (
          <span className="font-bold tabular-nums">{fps} FPS</span>
        )}
      </button>
    </div>
  );
};

export const FpsCounter = React.memo(FpsCounterComponent);
