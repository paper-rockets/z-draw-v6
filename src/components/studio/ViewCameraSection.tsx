import React, { useEffect, useMemo, useState } from 'react';
import { Square } from 'lucide-react';
import type { StudioEngine } from '../../core/studioEngine';
import type { TransformTargetScope } from '../../types';
import { ShellSwitch } from '../../shell/ShellPanel';
import { haptics } from '../../utils/haptics';
import { getTransformHostCommandInfo, runTransformHostCommand, type TransformHostCommandName } from '../TactileGizmo/tactileCommands';

interface Props {
  engine: StudioEngine | null;
  targetScope: TransformTargetScope;
}

/** View > Camera: the camera commands both gizmos used to carry in their own menu. */
export const ViewCameraSection: React.FC<Props> = ({ engine, targetScope }) => {
  const [, setTick] = useState(0);
  const [note, setNote] = useState('');
  useEffect(() => {
    if (!note) return undefined;
    const t = window.setTimeout(() => setNote(''), 2500);
    return () => window.clearTimeout(t);
  }, [note]);
  const host = useMemo(() => ({ engine, getScope: () => targetScope, onUndo: () => undefined, onRedo: () => undefined }), [engine, targetScope]);

  const command = (name: TransformHostCommandName, label: string, title?: string, nothingMessage?: string) => {
    const info = engine ? getTransformHostCommandInfo(name, host) : { enabled: false, reason: '' };
    // A button with a message stays tappable when it cannot run: it says why instead of doing nothing.
    const soft = Boolean(nothingMessage) && Boolean(engine);
    return (
      <button
        type="button"
        className="zd-btn zd-transform-btn"
        disabled={!soft && !info.enabled}
        aria-disabled={soft && !info.enabled ? true : undefined}
        style={soft && !info.enabled ? { opacity: 0.5 } : undefined}
        title={info.reason || title || label}
        data-testid={`view-camera-${name}`}
        onClick={() => {
          haptics.trigger('light');
          if (soft && !info.enabled) { setNote(nothingMessage ?? ''); return; }
          runTransformHostCommand(name, host);
          setTick((t) => t + 1);
        }}
      >
        {label}
      </button>
    );
  };

  const flat = engine?.getProjectionMode() === 'orthographic';

  return (
    <div className="zd-view-camera" role="group" aria-label="Camera" data-testid="view-camera">
      {/* Owner 2026-10-26: one row of five, no "Camera" label, to keep View short. */}
      <div className="zd-transform-grid">
        {command('viewFront', 'Front')}
        {command('viewSide', 'Side')}
        {command('viewTop', 'Top')}
        {command('cameraToSelection', 'Focus', 'Focus selection: move the camera to look at the selection (the artwork does not move)', 'Pick a line or model first')}
        <button
          type="button"
          className="zd-btn zd-transform-btn"
          disabled={!engine}
          data-testid="view-camera-reset"
          aria-label="Reset view"
          title="Reset view: back to the default angle and zoom"
          onClick={() => { haptics.trigger('medium'); engine?.resetCamera(true); }}
        >
          Reset
        </button>
      </div>
      {note && <p role="status" className="zd-dialog-note" data-testid="view-camera-note">{note}</p>}
      <div className="zd-row" style={{ cursor: 'default' }}>
        <Square className="zd-row-icon" strokeWidth={1.7} />
        <span className="zd-row-text"><span className="zd-row-title">Flat view (no depth)</span></span>
        <div style={{ flex: '0 0 auto' }}>
          <ShellSwitch
            checked={Boolean(flat)}
            label="Flat view"
            onChange={() => { engine?.toggleProjectionMode(); setTick((t) => t + 1); }}
          />
        </div>
      </div>
    </div>
  );
};
