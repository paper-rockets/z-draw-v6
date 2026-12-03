import { useEffect, useRef } from 'react';
import { mountSpatialGizmo } from './SpatialGizmo';
import type { GizmoController, GizmoState, GizmoEvent } from './SpatialGizmo';

/** React wrapper for the spatial transform gizmo. */
export function SpatialGizmoView({ state, onEvent }: {
  state: GizmoState;
  onEvent: (event: GizmoEvent) => void;
}) {
  const element = useRef<HTMLDivElement>(null);
  const controller = useRef<GizmoController | null>(null);
  const callback = useRef(onEvent);
  const currentState = useRef(state);
  callback.current = onEvent;
  currentState.current = state;
  useEffect(() => {
    if (!element.current) return;
    const tool = mountSpatialGizmo(element.current, {
      initialState: currentState.current,
      onEvent: event => callback.current(event),
    });
    controller.current = tool;
    return () => { tool.dispose(); controller.current = null; };
  }, []);
  useEffect(() => { controller.current?.setState(state); }, [state]);
  return <div ref={element} style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }} />;
}
