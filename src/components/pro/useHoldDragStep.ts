import React, { useRef } from 'react';
import { haptics } from '../../utils/haptics';

const HOLD_MS = 350;
const MOVE_CANCEL_PX = 10;
const STEP_PX = 28;

/**
 * Feather's "tap and hold, then drag up or down" on a panel button: after the hold, every
 * 28 px of travel steps once (up = previous, down = next). A plain tap still clicks; a hold
 * that flipped swallows the click that follows it.
 */
export function useHoldDragStep(onStep: (step: number) => void) {
  const press = useRef<{ id: number; y: number; timer: number; held: boolean; lastY: number; flipped: boolean } | null>(null);
  const swallowClick = useRef(false);

  const end = () => {
    if (press.current) window.clearTimeout(press.current.timer);
    press.current = null;
  };

  return {
    onPointerDown: (event: React.PointerEvent<HTMLElement>) => {
      end();
      swallowClick.current = false;
      const state = { id: event.pointerId, y: event.clientY, lastY: event.clientY, timer: 0, held: false, flipped: false };
      const target = event.currentTarget;
      state.timer = window.setTimeout(() => {
        state.held = true;
        haptics.trigger('medium');
        try { target.setPointerCapture(state.id); } catch (_) {}
      }, HOLD_MS);
      press.current = state;
    },
    onPointerMove: (event: React.PointerEvent<HTMLElement>) => {
      const state = press.current;
      if (!state || state.id !== event.pointerId) return;
      if (!state.held) {
        if (Math.abs(event.clientY - state.y) > MOVE_CANCEL_PX) end();
        return;
      }
      const steps = Math.trunc((event.clientY - state.lastY) / STEP_PX);
      if (steps !== 0) {
        state.lastY += steps * STEP_PX;
        state.flipped = true;
        haptics.trigger('light');
        onStep(steps);
      }
    },
    onPointerUp: () => {
      if (press.current?.held) swallowClick.current = true;
      end();
    },
    onPointerCancel: end,
    onClickCapture: (event: React.MouseEvent<HTMLElement>) => {
      if (!swallowClick.current) return;
      swallowClick.current = false;
      event.preventDefault();
      event.stopPropagation();
    },
    onContextMenu: (event: React.MouseEvent<HTMLElement>) => event.preventDefault(),
  };
}
