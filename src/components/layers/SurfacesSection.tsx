import React, { useEffect, useReducer } from 'react';
import { Cube, EyeSlash } from '@phosphor-icons/react';
import { Trash } from '../../icons/approvedIcons';
import { StudioEngine } from '../../core/studioEngine';
import { GUIDES_CHANGED_EVENT } from '../../core/guideShapes';
import { GuideState } from '../../types';

// Feather's resources list keeps saved 3D guides as "Surface" rows with a 3-state cube.
const NEXT: Record<GuideState, GuideState> = { draw: 'show', show: 'hide', hide: 'draw' };
const WORDS: Record<GuideState, string> = { draw: 'Draw on it', show: 'Just show', hide: 'Hidden' };

export const SurfacesSection: React.FC<{ engine: StudioEngine | null }> = ({ engine }) => {
  const [, refresh] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    window.addEventListener(GUIDES_CHANGED_EVENT, refresh);
    return () => window.removeEventListener(GUIDES_CHANGED_EVENT, refresh);
  }, []);

  const saved = engine?.guideController.getSavedGuides() ?? [];
  if (!engine || saved.length === 0) return null;

  return (
    <div data-testid="surfaces-section">
      <div className="zd-group-label">Surfaces</div>
      <ul className="zd-qlayers-list">
        {saved.map((g) => {
          const state: GuideState = g.state ?? 'draw';
          return (
            <li key={g.id} className="zd-layer-row" data-surface-id={g.id} data-surface-state={state}>
              <div className="zd-layer-main">
                <button
                  type="button"
                  className="zd-layer-btn"
                  data-surface-action="state"
                  title={`${WORDS[state]} (tap for ${WORDS[NEXT[state]]})`}
                  aria-label={`${g.name}: ${WORDS[state]}. Tap for ${WORDS[NEXT[state]]}`}
                  onClick={() => engine.guideController.setGuideState(g.id, NEXT[state])}
                >
                  {state === 'hide' ? <EyeSlash weight="light" size={20} /> : <Cube weight={state === 'draw' ? 'fill' : 'light'} size={20} />}
                </button>
                <button
                  type="button"
                  className="zd-layer-name"
                  data-surface-action="edit"
                  style={{ background: 'none', border: 0, textAlign: 'left', cursor: 'pointer', color: 'inherit', flex: 1 }}
                  title="Pick this guide to move it and draw on it"
                  onClick={() => engine.guideController.activateGuide(g.id)}
                >
                  {g.name}
                  <span style={{ display: 'block', fontSize: 11, opacity: 0.6 }}>{WORDS[state]}</span>
                </button>
                <button
                  type="button"
                  className="zd-layer-btn"
                  data-surface-action="delete"
                  title="Remove guide"
                  aria-label={`Remove ${g.name}`}
                  style={{ color: '#ef4444' }}
                  onClick={() => engine.guideController.deleteSavedGuide(g.id)}
                >
                  <Trash weight="light" size={18} />
                </button>
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
};
