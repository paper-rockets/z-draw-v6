import React, { useEffect, useState } from 'react';
import { setTactileGizmoOn, useTactileGizmoOn } from '../TactileGizmo/tactileGizmoStore';
import { setSpatialGizmoOn, useSpatialGizmoOn } from '../SpatialGizmo/spatialGizmoStore';
import { setPaperRocketsChoice } from '../PaperRockets/paperRocketsStore';
import { setDotChoice, useDotChoice } from '../DotGizmo/dotGizmoStore';
import { openBrushDebug } from './BrushDebugPage';
import './testTools.css';

/** One small dot at the bottom right: chooses one transform gizmo (Crown & Crescent, Puck, Tactile, Spatial). Only one shows at a time (owner 2026-10-30). */
export const TestToolsMenu: React.FC<{ hidden?: boolean }> = ({ hidden = false }) => {
  const tactileOn = useTactileGizmoOn();
  const spatialOn = useSpatialGizmoOn();
  const dotChoice = useDotChoice();
  const crown = dotChoice === 'multi';
  const puck = dotChoice === 'puck';
  const tactile = tactileOn && dotChoice === 'off';
  const spatial = (spatialOn && dotChoice === 'off') || dotChoice === 'spatial';
  const [open, setOpen] = useState(false);

  // Owner 2026-10-30: the extra viewport tools section is gone from this menu, so none may stay on from before.
  useEffect(() => { setPaperRocketsChoice('off'); }, []);

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  if (hidden) return null;

  const chooseTransform = (next: 'crown' | 'puck' | 'tactile' | 'spatial') => {
    setTactileGizmoOn(next === 'tactile');
    setSpatialGizmoOn(next === 'spatial');
    setDotChoice(next === 'crown' ? 'multi' : next === 'puck' ? 'puck' : 'off');
  };

  const turnEverythingOff = () => {
    setTactileGizmoOn(false);
    setSpatialGizmoOn(false);
    setDotChoice('off');
  };

  const row = (key: string, label: string, selected: boolean, onPick: () => void) => (
    <button key={key} type="button" role="menuitemradio" aria-checked={selected} data-testid={`test-tools-${key}`} onClick={() => { onPick(); setOpen(false); }}>
      {label}
    </button>
  );

  return (
    <div className="zd-tt" data-testid="test-tools">
      <button
        type="button"
        className="zd-tt-dot"
        aria-label="Navigator"
        aria-expanded={open}
        title="Navigator"
        data-testid="test-tools-dot"
        data-active={crown || puck || tactile || spatial ? 'true' : 'false'}
        onClick={() => setOpen((v) => !v)}
      >
        <span />
      </button>
      {open && (
        <div className="zd-tt-menu" role="menu" aria-label="Navigator">
          <div className="zd-tt-list">
            <div className="zd-tt-section" role="presentation">Transform</div>
            {/* Owner 2026-10-30 ("missing the original gizmo"): the Crown & Crescent, the app default, is a choice here too. */}
            {row('crown-on', 'Crown & Crescent', crown, () => chooseTransform('crown'))}
            {row('puck-on', 'Puck', puck, () => chooseTransform('puck'))}
            {row('tactile-on', 'Tactile gizmo', tactile, () => chooseTransform('tactile'))}
            {row('spatial-on', 'Spatial gizmo (dev)', spatial, () => chooseTransform('spatial'))}
            <div className="zd-tt-section" role="presentation">Debug</div>
            {row('brush-debug', 'Brush debug page', false, openBrushDebug)}
            <div className="zd-tt-section" role="presentation">Visibility</div>
            {row('all-off', 'Off', !crown && !puck && !tactile && !spatial, turnEverythingOff)}
          </div>
        </div>
      )}
    </div>
  );
};
