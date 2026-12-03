import React, { useMemo, useState } from 'react';
import { ChevronDown } from '../../icons/approvedIcons';
import type { StudioEngine } from '../../core/studioEngine';
import type { TransformTargetScope } from '../../types';
import { haptics } from '../../utils/haptics';
import { getTransformHostCommandInfo, runTransformHostCommand, type TransformHostCommandName } from '../TactileGizmo/tactileCommands';
import { applyExactTransform, type ExactTransformAxis, type ExactTransformKind } from '../TransformGizmos/exactTransform';

const DEFAULT_VALUE: Record<ExactTransformKind, string> = { distance: '0.50 m', angle: '45°', scale: '1.50×' };
const DEFAULT_AXIS: Record<ExactTransformKind, ExactTransformAxis> = { distance: 'x', angle: 'screen', scale: 'uniform' };
const KIND_LABEL: Record<ExactTransformKind, string> = { distance: 'Move by', angle: 'Rotate by', scale: 'Scale by' };

const AXES: Record<ExactTransformKind, { value: ExactTransformAxis; label: string }[]> = {
  distance: [{ value: 'x', label: 'X' }, { value: 'y', label: 'Y' }, { value: 'z', label: 'Z' }],
  angle: [{ value: 'x', label: 'X' }, { value: 'y', label: 'Y' }, { value: 'z', label: 'Z' }, { value: 'screen', label: 'Screen' }],
  scale: [{ value: 'x', label: 'X' }, { value: 'y', label: 'Y' }, { value: 'z', label: 'Z' }, { value: 'uniform', label: 'All' }],
};

interface Props {
  engine: StudioEngine | null;
  targetScope: TransformTargetScope;
  /** Shown open (Select with something picked, MAIN-APP-PLAN.md step 2). */
  startOpen?: boolean;
}

/** Select > Transform: the object commands both gizmos used to carry in their own menu. One tap = one undo step. */
export const SelectTransformSection: React.FC<Props> = ({ engine, targetScope, startOpen = false }) => {
  const [open, setOpen] = useState(startOpen);
  const [kind, setKind] = useState<ExactTransformKind>('distance');
  const [axis, setAxis] = useState<ExactTransformAxis>('x');
  const [value, setValue] = useState(DEFAULT_VALUE.distance);
  const [error, setError] = useState('');
  const [, setTick] = useState(0);

  const host = useMemo(() => ({ engine, getScope: () => targetScope, onUndo: () => undefined, onRedo: () => undefined }), [engine, targetScope]);

  const command = (name: TransformHostCommandName, label: string, title?: string) => {
    const info = engine ? getTransformHostCommandInfo(name, host) : { enabled: false, reason: '' };
    return (
      <button
        type="button"
        className="zd-btn zd-transform-btn"
        disabled={!info.enabled}
        title={info.reason || title || label}
        data-testid={`select-transform-${name}`}
        onClick={() => { haptics.trigger('medium'); runTransformHostCommand(name, host); setTick((t) => t + 1); }}
      >
        {label}
      </button>
    );
  };

  const chooseKind = (next: ExactTransformKind) => {
    setKind(next); setAxis(DEFAULT_AXIS[next]); setValue(DEFAULT_VALUE[next]); setError('');
  };

  const apply = () => {
    if (!engine) return;
    try {
      if (!applyExactTransform(engine, targetScope, { kind, axis, value })) { setError('Select something first'); return; }
      haptics.trigger('medium');
      setError('');
      setTick((t) => t + 1);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Enter a valid value');
    }
  };

  return (
    <div className="zd-select-transform" data-testid="select-transform">
      <button type="button" aria-expanded={open} onClick={() => setOpen((v) => !v)} className="zd-btn zd-link-row" data-testid="select-transform-toggle">
        <span>Transform</span>
        <ChevronDown className={`w-4 h-4 transition-transform duration-150 ${open ? 'rotate-180' : ''}`} aria-hidden="true" />
      </button>
      {open && (
        <div className="zd-transform-body">
          <div className="zd-transform-grid">
            {command('centre', 'Centre at origin', 'Move the selected artwork to the middle of the world')}
            {command('flip-x', 'Flip horizontal')}
            {command('flip-y', 'Flip vertical')}
          </div>
          <div className="zd-transform-seg" role="group" aria-label="Exact transform type">
            {(['distance', 'angle', 'scale'] as const).map((item) => (
              <button key={item} type="button" className="zd-btn" aria-pressed={kind === item} onClick={() => chooseKind(item)}>{KIND_LABEL[item]}</button>
            ))}
          </div>
          <div className="zd-transform-seg" role="group" aria-label="Exact transform axis">
            {AXES[kind].map((item) => (
              <button key={item.value} type="button" className="zd-btn" aria-pressed={axis === item.value} onClick={() => { setAxis(item.value); setError(''); }}>{item.label}</button>
            ))}
          </div>
          <div className="zd-transform-exact">
            <input
              value={value}
              inputMode="decimal"
              aria-label="Exact transform value"
              onChange={(event) => { setValue(event.target.value); setError(''); }}
              onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); apply(); } }}
            />
            <button type="button" className="zd-btn zd-transform-apply" onClick={apply}>Apply</button>
          </div>
          <p className="zd-select-hint">Units: m, cm, mm · degrees · × or %</p>
          {error && <p className="zd-transform-error" role="alert">{error}</p>}
        </div>
      )}
    </div>
  );
};
