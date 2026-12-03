import React, { useEffect, useRef, useState } from 'react';
import type { StudioEngine } from '../../core/studioEngine';
import { TransformTargetScope } from '../../types';
import { haptics } from '../../utils/haptics';
import { startStamp, takeStampRequest } from '../gestures/stampTool';
import { IcCopy as Copy } from './StudioIcons';

/** "Stamp" in the Select panel: while on, each tap drops a copy of the picked lines where you tap. Tap again to stop. */
export const SelectStampButton: React.FC<{ engine: StudioEngine | null; targetScope: TransformTargetScope }> = ({ engine, targetScope }) => {
  const [on, setOn] = useState(false);
  const [count, setCount] = useState(0);
  const stopRef = useRef<(() => void) | null>(null);

  const stop = () => {
    stopRef.current?.();
    stopRef.current = null;
    setOn(false);
  };
  useEffect(() => () => {
    stopRef.current?.();
    stopRef.current = null;
  }, []);

  const canStamp = Boolean(engine) && (targetScope === 'selected_strokes' || targetScope === 'active_layer');
  const begin = () => {
    if (!engine || (targetScope !== 'selected_strokes' && targetScope !== 'active_layer')) return;
    setCount(0);
    stopRef.current = startStamp(engine, targetScope, setCount);
    setOn(stopRef.current !== null);
  };
  // Started from the pen quick menu: the panel mounts one render after the request.
  useEffect(() => {
    if (canStamp && takeStampRequest() && !stopRef.current) begin();
  }, [canStamp, targetScope]);

  if (!canStamp) return null;
  const toggle = () => {
    haptics.trigger('medium');
    if (on) return stop();
    begin();
  };
  return (
    <>
      <button
        type="button"
        data-testid="select-stamp"
        aria-pressed={on}
        onClick={toggle}
        className={`zd-btn zd-row zd-select-action${on ? ' zd-tab-on' : ''}`}
        title="Drop a copy of the picked lines wherever you tap"
      >
        <Copy className="w-3.5 h-3.5" />
        <span>{on ? 'Done stamping' : 'Stamp'}</span>
      </button>
      {on && <p className="zd-select-hint">Tap the sheet, a model or empty space to drop a copy{count > 0 ? ` (${count} so far)` : ''}.</p>}
    </>
  );
};
