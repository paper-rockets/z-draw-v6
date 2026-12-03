import React, { useEffect, useRef, useState } from 'react';
import type { StudioEngine } from '../../core/studioEngine';
import type { SymmetryMode } from '../../types';
import { MOUNTERS, type AxisKey, type Mounted } from './adapters';
import { setPaperRocketsChoice, usePaperRocketsChoice, type PaperRocketsChoice } from './paperRocketsStore';
import './paperRockets.css';

export interface PaperRocketsHostProps {
  engine: StudioEngine | null;
  hidden?: boolean;
  /** The app's current symmetry. The mirror gizmo turns on the custom plane and puts this back when it is switched off. */
  symmetry?: SymmetryMode;
  onSelectSymmetry?: (mode: SymmetryMode) => void;
}

const LABELS: { id: PaperRocketsChoice; label: string; hint: string }[] = [
  { id: 'off', label: 'Off', hint: '' },
  { id: 'orbit', label: 'Orbit point', hint: 'Press and hold on the drawing to set the camera pivot.' },
  { id: 'light', label: 'Light sphere', hint: 'Drag the ball to aim the studio light.' },
  { id: 'mirror', label: 'Mirror plane', hint: 'Drag a plane handle to move the mirror. Pick X, Y or Z below.' },
  { id: 'draw', label: 'Draw shape', hint: 'Draw, then hold still: it snaps to a line, curve or circle.' },
  { id: 'liquify', label: 'Liquify', hint: 'Drag the round handle to push your strokes around.' },
  { id: 'stamp', label: 'Stamp', hint: 'Tap to place a stand, turn it with the dial, press Done.' },
  { id: 'guide', label: 'Bend guide', hint: 'Drag the round handle to bend the guide.' },
];

export const PaperRocketsHost: React.FC<PaperRocketsHostProps> = ({ engine, hidden = false, symmetry, onSelectSymmetry }) => {
  const choice = usePaperRocketsChoice();
  const [menuOpen, setMenuOpen] = useState(false);
  const [camera, setCamera] = useState<unknown>(null);
  const [axes, setAxes] = useState<AxisKey[]>([]);
  const mountedRef = useRef<Mounted | null>(null);
  const symmetryRef = useRef({ symmetry, onSelectSymmetry });
  symmetryRef.current = { symmetry, onSelectSymmetry };

  // The app swaps cameras when the view goes flat or orthographic: remount so the gizmo follows the live one.
  useEffect(() => {
    if (!engine || choice === 'off' || hidden) return undefined;
    const id = window.setInterval(() => {
      const cam = engine.getCamera();
      setCamera((prev: unknown) => (prev === cam ? prev : cam));
    }, 400);
    return () => window.clearInterval(id);
  }, [engine, choice, hidden]);

  useEffect(() => {
    if (!engine || choice === 'off' || hidden) return undefined;
    const cam = engine.getCamera();
    // Strokes only mirror across the custom plane when the app's symmetry is set to it.
    const previousSymmetry = symmetryRef.current.symmetry;
    if (choice === 'mirror') symmetryRef.current.onSelectSymmetry?.('custom_plane');
    const mounted = MOUNTERS[choice]({ engine, scene: engine.getScene(), camera: cam, renderer: engine.getRenderer() });
    mountedRef.current = mounted;
    setAxes(mounted.mirror ? mounted.mirror.active() : []);
    let raf = 0;
    const loop = () => {
      mounted.tick?.();
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(raf);
      mounted.stop();
      mountedRef.current = null;
      if (choice === 'mirror' && symmetryRef.current.symmetry === 'custom_plane') {
        symmetryRef.current.onSelectSymmetry?.(previousSymmetry && previousSymmetry !== 'custom_plane' ? previousSymmetry : 'none');
      }
    };
  }, [engine, choice, hidden, camera]);

  if (hidden || !engine) return null;
  const current = LABELS.find((l) => l.id === choice);

  return (
    <div className="zd-pr-switch" data-testid="paper-rockets-switch">
      <button
        type="button"
        className="zd-pr-dot"
        aria-label="Paper Rockets gizmos"
        aria-expanded={menuOpen}
        title="Paper Rockets gizmos"
        data-active={choice !== 'off' ? 'true' : 'false'}
        onClick={() => setMenuOpen((v) => !v)}
      >
        <span />
      </button>
      {menuOpen && (
        <div className="zd-pr-menu" role="menu" aria-label="Paper Rockets gizmos">
          {LABELS.map((item) => (
            <button
              key={item.id}
              type="button"
              role="menuitemradio"
              aria-checked={choice === item.id}
              data-testid={`paper-rockets-pick-${item.id}`}
              onClick={() => { setPaperRocketsChoice(item.id); setMenuOpen(false); }}
            >
              {item.label}
            </button>
          ))}
        </div>
      )}
      {choice !== 'off' && current && (
        <div className="zd-pr-hint" data-testid="paper-rockets-hint">{current.hint}</div>
      )}
      {choice === 'mirror' && (
        <div className="zd-pr-axes" data-testid="paper-rockets-axes">
          {(['x', 'y', 'z'] as AxisKey[]).map((a) => (
            <button
              key={a}
              type="button"
              aria-pressed={axes.includes(a)}
              data-testid={`paper-rockets-axis-${a}`}
              onClick={() => {
                mountedRef.current?.mirror?.toggle(a);
                setAxes(mountedRef.current?.mirror?.active() ?? []);
              }}
            >
              {a.toUpperCase()}
            </button>
          ))}
        </div>
      )}
    </div>
  );
};
