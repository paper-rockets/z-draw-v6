import React, { useEffect, useState } from 'react';
import { VisualPointer } from '../visualPointer';
import { PointerVisualState } from '../types';
import { getCurrentDeviceTarget } from '../uiMap';
import { TourCaption } from './tourDirector';
import './guidedTour.css';

interface GuidedTourOverlayProps {
  caption: TourCaption | null;
  spot: Element | null;
  pointer: PointerVisualState | null;
  step: number;
  total: number;
  finishing: boolean;
  onSkip: () => void;
  onStop: () => void;
}

const EDGE = 12;
const GAP = 14;
// Above this size the lit-up thing is a menu, not a button: it gets a soft outline, not ripples.
const BIG = 120;

type Box = { left: number; top: number; right: number; bottom: number; width: number; height: number };

// Open menus the bubble must not cover (the bottom-bar menus pop up above their button).
const OPEN_MENUS = '.zd-panel, .mk-frame, [data-testid="panel-color"]';

const toBox = (r: DOMRect): Box => ({ left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height });

/**
 * Follows the lit-up button every frame, so the ripples stay on it while menus slide open.
 * Also returns the area the bubble must keep clear of: the button plus any open menu.
 */
export function useSpotLayout(el: Element | null) {
  const [layout, setLayout] = useState<{ rect: Box; clear: Box } | null>(null);
  useEffect(() => {
    if (!el) {
      setLayout(null);
      return;
    }
    let raf = 0;
    let last = '';
    const tick = () => {
      const rect = toBox(el.getBoundingClientRect());
      const clear = { ...rect };
      document.querySelectorAll(OPEN_MENUS).forEach((m) => {
        const r = m.getBoundingClientRect();
        if (r.width < 1 || r.height < 1) return;
        clear.left = Math.min(clear.left, r.left);
        clear.top = Math.min(clear.top, r.top);
        clear.right = Math.max(clear.right, r.right);
        clear.bottom = Math.max(clear.bottom, r.bottom);
      });
      clear.width = clear.right - clear.left;
      clear.height = clear.bottom - clear.top;
      const key = [rect.left, rect.top, rect.width, rect.height, clear.top, clear.bottom].map((v) => v | 0).join(',');
      if (key !== last) {
        last = key;
        setLayout({ rect, clear });
      }
      raf = requestAnimationFrame(tick);
    };
    tick();
    return () => cancelAnimationFrame(raf);
  }, [el]);
  return layout;
}

/**
 * Where the small bubble goes: beside the lit-up button (and clear of any open menu) on whichever
 * side has more room. The tail points at the button only when the bubble sits right next to it.
 */
export function placeBubble(layout: { rect: Box; clear: Box } | null) {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const width = Math.min(vw >= 900 ? 300 : 270, vw - EDGE * 2);
  const free = { top: 64 } as const;
  if (!layout) return { width, style: { left: (vw - width) / 2, ...free }, tail: null as null | { side: 'up' | 'down'; x: number } };
  const { rect, clear } = layout;
  const cx = rect.left + rect.width / 2;
  const left = Math.max(EDGE, Math.min(vw - width - EDGE, cx - width / 2));
  const tailX = Math.max(18, Math.min(width - 18, cx - left));
  const above = clear.top;
  const below = vh - clear.bottom;
  if (Math.max(above, below) < 150) return { width, style: { left, ...free }, tail: null };
  if (above >= below) {
    const tail = clear.top >= rect.top - 1 ? { side: 'down' as const, x: tailX } : null;
    return { width, style: { left, bottom: vh - clear.top + GAP }, tail };
  }
  const tail = clear.bottom <= rect.bottom + 1 ? { side: 'up' as const, x: tailX } : null;
  return { width, style: { left, top: clear.bottom + GAP }, tail };
}

export const GuidedTourOverlay: React.FC<GuidedTourOverlayProps> = ({ caption, spot, pointer, step, total, finishing, onSkip, onStop }) => {
  const layout = useSpotLayout(spot);
  const rect = layout?.rect ?? null;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onStop();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onStop]);

  const big = rect ? rect.width > BIG || rect.height > BIG : false;
  const bubble = placeBubble(layout);

  return (
    <div className="zd-tour" role="dialog" aria-label="Guided tour" aria-live="polite">
      {/* Catches stray taps so they cannot spoil the tour while it plays. */}
      <div className="zd-tour-block" onPointerDown={(e) => e.preventDefault()} />
      {rect && big && (
        <div className="zd-tour-outline" style={{ left: rect.left - 4, top: rect.top - 4, width: rect.width + 8, height: rect.height + 8 }} />
      )}
      {rect && !big && (
        <div
          className="zd-tour-ripple"
          style={{
            left: rect.left + rect.width / 2,
            top: rect.top + rect.height / 2,
            // Sized from the short side, so wide bottom-bar buttons get a ring, not a halo over the screen.
            ['--zd-tour-r' as string]: `${Math.min(30, Math.min(rect.width, rect.height) / 2 + 6)}px`,
          }}
        >
          <span />
          <span />
        </div>
      )}
      {pointer && <VisualPointer state={{ ...pointer, callout: null }} deviceTarget={getCurrentDeviceTarget()} />}
      {caption && (
        <section
          key={finishing ? 'finishing' : step}
          className="zd-tour-card"
          style={{
            ...bubble.style,
            width: bubble.width,
            // Grows out of its tail, so it reads as coming from the button it points at.
            ['--zd-tour-origin' as string]: bubble.tail ? `${bubble.tail.x}px ${bubble.tail.side === 'down' ? '100%' : '0'}` : '50% 0',
          }}
          data-testid="tour-card"
        >
          {bubble.tail && (
            <span className={`zd-tour-tail zd-tour-tail-${bubble.tail.side}`} style={{ left: bubble.tail.x }} aria-hidden="true" />
          )}
          <p className="zd-tour-text">
            <b className="zd-tour-title">{finishing ? 'Putting your drawing back.' : caption.title}</b>{' '}
            {finishing ? '' : caption.text}
          </p>
          <div className="zd-tour-foot">
            <span className="zd-tour-count" data-testid="tour-count">{step} of {total}</span>
            <button type="button" className="zd-tour-btn" data-book-id="guided-tour.stop-tour" data-book-kind="button" data-action="tour.stop" data-testid="tour-stop" onClick={onStop} disabled={finishing}>
              Stop
            </button>
            <button type="button" className="zd-tour-btn zd-tour-btn-main" data-book-id="guided-tour.next-tour" data-book-kind="button" data-action="tour.next" data-testid="tour-skip" onClick={onSkip} disabled={finishing}>
              {step >= total ? 'Finish' : 'Next'}
            </button>
          </div>
        </section>
      )}
    </div>
  );
};
