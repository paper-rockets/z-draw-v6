import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { Move, RotateCw, Maximize2, Axis3d, Settings2 } from 'lucide-react';
import type { StudioEngine } from '../../core/studioEngine';
import type { TransformTargetScope } from '../../types';
import { DotPickBar } from '../DotGizmo/DotPickBar';
import { MENU_BOOK } from '../menuKit/book';
import { BookMenuItems, type BookMenuItem, type ResolvedBookMenu } from '../menuKit/BookMenuItems';
import { MenuFrame } from '../menuKit/MenuFrame';
import { useMenuPlace, useClearOfActions } from '../../shell/menuPlace';
import { useDismissibleSurface } from '../../hooks/useDismissibleSurface';
import { GizmoOptionsBook } from '../pro/GizmoOptionsBook';
import { unitsPerPixel } from '../DotGizmo/math';
import { puckTransform, type PuckAxis, type PuckAction } from './puckMath';
import './puckGizmo.css';

type Props = { engine: StudioEngine | null; targetScope: TransformTargetScope; hidden?: boolean };
type Tray = 'tools' | 'axes' | 'options' | null;
type Drag = {
  id: number; x: number; y: number; startX: number; startY: number; action: PuckAction;
  scope: TransformTargetScope; key: string; begun: boolean; moved: boolean; holding: boolean;
  axis: PuckAxis; pivot: THREE.Vector3; camera: THREE.Camera; k: number;
  total: THREE.Matrix4; place: { right: number; bottom: number }; theta: number; phi: number;
};
const NAMES: Record<string, string> = { selected_strokes: 'Picked lines', active_layer: 'Picked layer',
  model: 'Picked model', guide: 'Picked guide', sheet: 'Drawing sheet', all: 'Everything', strokes: 'All lines' };
const STORE = 'zd.puck.position';
const readPlace = () => { try { const p = JSON.parse(localStorage.getItem(STORE) || 'null');
  if (p && Number.isFinite(p.right) && Number.isFinite(p.bottom)) return p;
} catch {} return { right: 80, bottom: 100 }; };
const fit = (p: { right: number; bottom: number }) => ({
  right: Math.max(76, Math.min(p.right, Math.max(76, window.innerWidth - 212))),
  bottom: Math.max(12, Math.min(p.bottom, Math.max(12, window.innerHeight - 318))),
});
const distanceText = (m: number) => Math.abs(m) < 1 ? `${m >= 0 ? '+' : '−'}${Math.round(Math.abs(m) * 1000)} mm`
  : `${m >= 0 ? '+' : '−'}${Math.abs(m).toFixed(2)} m`;

/** One pointer owns one engine transaction; UI tool selection never creates a history entry. */
export function PuckGizmoHost({ engine, targetScope, hidden: coveredByApp = false }: Props) {
  const [tray, setTray] = useState<Tray>(null);
  const [optionsState, setOptionsState] = useState('puck-gizmo-menu');
  const [sharedTransformOpen, setSharedTransformOpen] = useState(false);
  // Its own options menu opens on the right and counts as a covering menu: stay up while it is open or the menu closes itself.
  const hidden = coveredByApp && tray !== 'options' && !sharedTransformOpen;
  const [action, setAction] = useState<PuckAction>('move');
  const [axis, setAxis] = useState<PuckAxis>('screen');
  const [space, setSpace] = useState(false);
  const [snap, setSnap] = useState(0);
  const [pivot, setPivot] = useState<'selection' | 'orbit'>('selection');
  const [scaleAxis, setScaleAxis] = useState<PuckAxis | 'all' | 'width' | 'height'>('all');
  const [place, setPlace] = useState(readPlace);
  const [min, setMin] = useState(false);
  const [readout, setReadout] = useState('');
  const [picked, setPicked] = useState(false);
  const [busy, setBusy] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const optionsFrame = useRef<HTMLElement>(null);
  const pad = useRef<HTMLButtonElement>(null);
  const drag = useRef<Drag | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latest = useRef({ tray, action, axis, space, snap, pivot, place, scaleAxis });
  latest.current = { tray, action, axis, space, snap, pivot, place, scaleAxis };
  const scope = targetScope === 'none' || (targetScope === 'model' && engine?.isCanvasSelected()) ? 'sheet' : targetScope;
  const scopeRef = useRef(scope); scopeRef.current = scope;
  const engineRef = useRef(engine); engineRef.current = engine;
  const clearTimer = () => { if (timer.current) clearTimeout(timer.current); timer.current = null; };
  const keyOf = (e: StudioEngine, s: TransformTargetScope) => `${s}|${e.activeLayerId}|${e.getActiveSelectedModelId() || ''}|${e.getSelectedStrokeIds().join(',')}|${e.getActiveGuide()?.id || ''}`;
  const finish = (cancel: boolean) => {
    clearTimer(); const d = drag.current; drag.current = null;
    if (d && engineRef.current) {
      if (d.begun) cancel ? engineRef.current.cancelTransform() : engineRef.current.endTransform();
      if (cancel && d.action === 'view') engineRef.current.setCameraView(d.theta, d.phi, engineRef.current.cameraSpherical.radius, true);
      if (d.action === 'place' && !cancel) { try { localStorage.setItem(STORE, JSON.stringify(latest.current.place)); } catch {} }
    }
    setBusy(false); setReadout('');
  };
  const close = () => { finish(true); setTray(null); setSharedTransformOpen(false); setAction('move'); };

  useEffect(() => {
    const resize = () => setPlace(p => fit(p)); resize();
    window.addEventListener('resize', resize);
    return () => window.removeEventListener('resize', resize);
  }, []);
  useEffect(() => {
    const stop = () => finish(true);
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape' && (drag.current || latest.current.tray)) { e.stopPropagation(); close(); pad.current?.focus(); } };
    const outside = (e: PointerEvent) => { if (latest.current.tray && !box.current?.contains(e.target as Node) && !optionsFrame.current?.contains(e.target as Node)) close(); };
    window.addEventListener('blur', stop); window.addEventListener('keydown', key);
    window.addEventListener('pointerdown', outside);
    return () => { stop(); window.removeEventListener('blur', stop); window.removeEventListener('keydown', key); window.removeEventListener('pointerdown', outside); };
  }, [engine]);
  useMenuPlace(optionsFrame, tray === 'options', 'puck-options');
  useClearOfActions(() => box.current?.querySelector<HTMLElement>('.zd-puck-tray') ?? null, [tray, min]);
  useDismissibleSurface({ isOpen: tray === 'options', onClose: () => setTray(null), surfaceRef: optionsFrame,
    ignoreSelector: '[data-shell-trigger],[data-pro-rail-button],[data-bottom-dock-button],.zd-applayout-bar,[data-keep-panels]' });
  useEffect(() => { finish(true); setTray(null); setSharedTransformOpen(false); setAction('move'); }, [targetScope, hidden]);
  useEffect(() => {
    if (!engine || hidden) return;
    const bounds = new THREE.Box3();
    const refresh = () => {
      const d = drag.current;
      if (d && d.key !== keyOf(engine, scopeRef.current)) { finish(true); setTray(null); setAction('move'); }
      const has = scopeRef.current !== 'none' && !engine.getSelectionBox(scopeRef.current, bounds).isEmpty();
      setPicked(has && targetScope !== 'none' && (scopeRef.current !== 'model' || !!engine.getActiveSelectedModelId()));
    };
    refresh(); const poll = window.setInterval(refresh, 150);
    return () => clearInterval(poll);
  }, [engine, targetScope, hidden]);

  const down = (e: React.PointerEvent, forced?: PuckAction) => {
    if (!engine || drag.current || e.button !== 0) return;
    e.preventDefault(); e.stopPropagation();
    const state = latest.current;
    const a = forced || state.action;
    if (a !== 'view' && a !== 'place' && scope === 'model' && !engine.getActiveSelectedModelId()) { setReadout('Pick a model to transform'); return; }
    const camera = engine.getCamera(); camera.updateMatrixWorld();
    const bounds = engine.getSelectionBox(scope, new THREE.Box3());
    if (a !== 'view' && a !== 'place' && bounds.isEmpty()) { setReadout('Pick something to transform'); return; }
    if (a === 'resize' && scope === 'sheet') { setReadout('Change sheet size in Sheet controls'); return; }
    const centre = engine.getSelectionCenter(scope).clone();
    const r = engine.getRenderer().domElement.getBoundingClientRect();
    const d: Drag = { id: e.pointerId, x: e.clientX, y: e.clientY, startX: e.clientX, startY: e.clientY,
      action: a, scope, key: keyOf(engine, scope), begun: false, moved: false, holding: false,
      axis: state.space ? state.axis : 'screen', pivot: state.pivot === 'orbit' ? engine.targetPosition.clone() : centre,
      camera: camera.clone(), k: unitsPerPixel(camera, Math.max(0.05, camera.position.distanceTo(centre)), r.height),
      total: new THREE.Matrix4(), place: { ...state.place }, theta: engine.cameraSpherical.theta, phi: engine.cameraSpherical.phi };
    drag.current = d;
    e.currentTarget.setPointerCapture(e.pointerId);
    if (!forced && a === 'move') timer.current = setTimeout(() => {
      if (drag.current !== d || d.moved) return;
      d.holding = true; setTray('tools'); setReadout(''); navigator.vibrate?.(12);
    }, 420);
    else setTray(null);
  };

  const move = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!engine || !d || d.id !== e.pointerId) return;
    e.preventDefault(); e.stopPropagation();
    if (keyOf(engine, scope) !== d.key) { close(); return; }
    if (d.holding) {
      const item = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>('[data-choice-value]');
      let choice: string | undefined;
      try { choice = item?.dataset.choiceValue ? String(JSON.parse(item.dataset.choiceValue)) : undefined; } catch { choice = undefined; }
      if (!choice) return;
      if (choice === 'axis') { setTray('axes'); return; }
      if (choice === 'x' || choice === 'y' || choice === 'z' || choice === 'screen') {
        d.axis = choice; setAxis(choice); setSpace(choice !== 'screen'); d.action = 'move';
      } else { d.action = choice as PuckAction; }
      if (d.action === 'resize' && d.scope === 'sheet') { finish(true); setReadout('Change sheet size in Sheet controls'); return; }
      d.holding = false; d.x = e.clientX; d.y = e.clientY; setAction(d.action); setTray(null); return;
    }
    const dx = e.clientX - d.x, dy = e.clientY - d.y;
    if (Math.hypot(dx, dy) > 2.5) clearTimer();
    if (!d.moved && Math.hypot(dx, dy) < 5) return;
    clearTimer(); d.moved = true; setBusy(true);
    if (d.action === 'place') { setPlace(fit({ right: d.place.right - dx, bottom: d.place.bottom - dy })); setReadout('Reposition control'); return; }
    if (d.action === 'view') {
      engine.setCameraView(d.theta - dx * 0.006, Math.max(0.02, Math.min(Math.PI - 0.02, d.phi - dy * 0.006)), engine.cameraSpherical.radius, true);
      setReadout('Rotate view'); return;
    }
    if (!d.begun) { engine.beginTransform(d.scope); d.begun = true; }
    const result = puckTransform(d.action, d.axis, dx, dy, d.camera, d.pivot, d.k, latest.current.snap, latest.current.scaleAxis);
    const delta = result.matrix.clone().multiply(d.total.clone().invert());
    engine.applyTransformMatrix(delta, d.scope); engine.markDirty(); d.total.copy(result.matrix);
    const suffix = d.axis === 'screen' ? '' : ` ${d.axis.toUpperCase()}`;
    setReadout(d.action === 'move' ? `Move${suffix} · ${distanceText(result.value)}` : d.action === 'rotate'
      ? `Rotate${suffix} · ${Math.round(THREE.MathUtils.radToDeg(result.value))}°` : d.action === 'resize'
      ? `Resize · ${Math.round(result.value * 100)}%` : 'Free turn');
  };
  const up = (e: React.PointerEvent) => {
    const d = drag.current; if (!d || d.id !== e.pointerId) return;
    e.stopPropagation(); const holding = d.holding;
    finish(false);
    if (!holding) { setAction('move'); setTray(null); }
  };
  const choose = (a: PuckAction) => { setAction(a); setTray(null); setReadout(a === 'rotate' ? 'Drag sideways to rotate' : a === 'resize' ? 'Drag to resize' : a === 'view' ? 'Drag to rotate view' : 'Drag to reposition control'); pad.current?.focus(); };
  const chooseAxis = (a: PuckAxis) => { setAxis(a); setSpace(a !== 'screen'); setTray(null); setAction('move'); pad.current?.focus(); };
  const keyboard = (e: React.KeyboardEvent, forced?: PuckAction) => {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setTray(t => t ? null : 'tools'); return; }
    if (!engine || !['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return;
    e.preventDefault();
    if (scope === 'model' && !engine.getActiveSelectedModelId()) { setReadout('Pick a model to transform'); return; }
    if (scope === 'sheet' && (forced === 'resize' || e.altKey || action === 'resize')) { setReadout('Change sheet size in Sheet controls'); return; }
    if (engine.getSelectionBox(scope, new THREE.Box3()).isEmpty()) return;
    const a = forced || (e.altKey ? 'resize' : e.shiftKey ? 'rotate' : action);
    const dx = e.key === 'ArrowLeft' ? -5 : e.key === 'ArrowRight' ? 5 : 0;
    const dy = e.key === 'ArrowUp' ? -5 : e.key === 'ArrowDown' ? 5 : 0;
    if (a === 'place') { setPlace(p => fit({ right: p.right - dx, bottom: p.bottom - dy })); return; }
    if (a === 'view') { engine.orbitNavigator(dx, dy); return; }
    const camera = engine.getCamera(); camera.updateMatrixWorld();
    const p = pivot === 'orbit' ? engine.targetPosition.clone() : engine.getSelectionCenter(scope).clone();
    const k = unitsPerPixel(camera, camera.position.distanceTo(p), engine.getRenderer().domElement.getBoundingClientRect().height);
    const turn = a === 'rotate' && snap > 0 ? Math.sign(dx || -dy) * THREE.MathUtils.degToRad(snap) / 0.012 : dx || -dy;
    const m = puckTransform(a, space ? axis : 'screen', a === 'rotate' ? turn : dx, dy, camera, p, k, snap, scaleAxis);
    engine.beginTransform(scope); engine.applyTransformMatrix(m.matrix, scope); engine.endTransform(); engine.markDirty();
  };
  if (!engine || hidden) return null;
  const label = targetScope === 'none' ? 'Drawing sheet' : engine.isCanvasSelected() && scope === 'model' ? 'Picked sheet' : NAMES[scope] || 'Picked artwork';
  const bookValues = { 'rotation-snap': snap, 'transform-pivot': pivot, 'resize-axis': scaleAxis,
    'puck-action': action === 'resize' ? 'resize' : 'rotate', 'puck-axis': space ? axis : 'screen',
    'pad-mode': action === 'free' || action === 'view' || action === 'place' ? action : '',
    puckTab: ({ 'puck-gizmo-move': 'move', 'puck-gizmo-resize': 'resize', 'puck-gizmo-more': 'more' } as Record<string, string>)[optionsState] || 'rotate' };
  const optionsMenu = MENU_BOOK.getState(optionsState, bookValues) as ResolvedBookMenu | null;
  const toolsMenu = MENU_BOOK.getState('puck-tools-tray', bookValues) as ResolvedBookMenu | null;
  const axesMenu = MENU_BOOK.getState('puck-axis-tray', bookValues) as ResolvedBookMenu | null;
  if (!optionsMenu || !toolsMenu || !axesMenu) throw new Error('PuckGizmoHost: missing Puck menu-book state.');
  const onPuckAction = (actionId: string, value: unknown, item: BookMenuItem) => {
    switch (actionId) {
      case 'puck.rotationSnap': setSnap(Number(value)); return;
      case 'puck.pivot': setPivot(String(value) as typeof pivot); return;
      case 'puck.resizeAxis': setScaleAxis(String(value) as typeof scaleAxis); return;
      case 'puck.action': choose(String(value) as PuckAction); return;
      case 'puck.axis': chooseAxis(String(value) as PuckAxis); return;
      case 'puck.freeTurn': choose('free'); return;
      case 'puck.rotateView': choose('view'); return;
      case 'puck.reposition': choose('place'); return;
      case 'puck.minimise': setTray(null); setMin(true); return;
      default: throw new Error(`PuckGizmoHost: no handler for ${actionId} (${item.bookId}).`);
    }
  };
  return <>
    <div ref={box} className="zd-puck" data-testid="puck-gizmo" data-picked={picked} data-busy={busy} data-min={min}
      style={{ right: place.right, bottom: place.bottom }} onPointerDown={e => e.stopPropagation()}
      onContextMenu={e => { e.preventDefault(); finish(true); setTray('options'); }}>
      {min ? <button type="button" className="zd-puck-restore" aria-label="Restore transform control" onClick={() => setMin(false)}><Move size={23} /></button> : <>
        <output className="zd-puck-readout" aria-live="polite" aria-atomic="true">{readout || (tray ? label : '')}</output>
        {tray === 'tools' && <div className="zd-puck-tray mk-frame" role="group" aria-label="Transform tools"><div className="m-content">
          <BookMenuItems items={toolsMenu.items} resolved={toolsMenu} onAction={onPuckAction}
            onNavigate={go => { if (go === 'puck-axis-tray') setTray('axes'); else throw new Error(`PuckGizmoHost: unexpected tools navigation ${go}.`); }} />
        </div></div>}
        {tray === 'axes' && <div className="zd-puck-tray zd-puck-axes mk-frame" role="group" aria-label="Movement and rotation axis"><div className="m-content">
          <BookMenuItems items={axesMenu.items} resolved={axesMenu} onAction={onPuckAction}
            onNavigate={go => { throw new Error(`PuckGizmoHost: unexpected axis navigation ${go}.`); }} />
        </div></div>}
        <div className="zd-puck-body">
          <button ref={pad} type="button" className="zd-puck-pad" data-testid="puck-pad"
            aria-label={`Transform ${label.toLowerCase()}. Drag to ${action === 'move' ? 'move' : action}. Hold or press Enter for tools. Arrow keys move, Shift rotates, Alt resizes.`}
            aria-expanded={!!tray} onClick={e => { if (e.detail === 0) setTray(t => t ? null : 'tools'); }}
            onPointerDown={e => down(e)} onPointerMove={move} onPointerUp={up}
            onPointerCancel={() => finish(true)} onLostPointerCapture={() => { if (drag.current) finish(true); }} onKeyDown={keyboard}>
            {action === 'rotate' || action === 'free' || action === 'view' ? <RotateCw size={30} strokeWidth={1.6} /> : action === 'resize' ? <Maximize2 size={30} strokeWidth={1.6} /> : <Move size={32} strokeWidth={1.6} />}
          </button>
          {space && <span className="zd-puck-axis-mark" data-axis={axis}>{axis.toUpperCase()}</span>}
          <button type="button" className="zd-puck-size" data-testid="puck-size" aria-label="Resize selection. Drag diagonally, or use arrow keys."
            aria-disabled={scope === 'sheet'} title={scope === 'sheet' ? 'Change sheet size in Sheet controls' : 'Drag to resize'}
            onPointerDown={e => down(e, 'resize')} onPointerMove={move} onPointerUp={up}
            onPointerCancel={() => finish(true)} onLostPointerCapture={() => { if (drag.current) finish(true); }}
            onKeyDown={e => keyboard(e, 'resize')}>
            <Maximize2 size={24} strokeWidth={1.8} aria-hidden="true" />
          </button>
        </div>
        <button type="button" className="zd-puck-space" data-testid="puck-space" aria-pressed={space}
          aria-label={space ? 'Use screen directions' : 'Use 3D axes'} onClick={() => { finish(true); setSpace(!space); if (!space) { setAxis(axis === 'screen' ? 'x' : axis); setTray('axes'); } else setTray(null); setAction('move'); }}>
          {space ? `3D · ${axis.toUpperCase()}` : 'Screen'}
        </button>
        <button type="button" className="zd-puck-access" data-testid="puck-options" aria-label="Transform options" onClick={() => { setOptionsState('puck-gizmo-menu'); setTray('options'); }}><Settings2 size={17} /></button>
      </>}
    </div>
    {tray === 'options' && <MenuFrame ref={optionsFrame} bookId={optionsMenu.id} menuId={optionsMenu.menuId} testId="puck-options-menu"
      title={optionsMenu.title} icon={optionsMenu.icon} surface={optionsMenu.surface} bookValues={optionsMenu.values} onClose={() => setTray(null)}>
      <div className="m-content"><BookMenuItems items={optionsMenu.items} resolved={optionsMenu} onAction={onPuckAction}
        onNavigate={go => {
          if (go === 'puck-transform-options') { setTray(null); setSharedTransformOpen(true); return; }
          if (go.startsWith('puck-gizmo-')) { setOptionsState(go); return; }
          throw new Error(`PuckGizmoHost: unexpected options navigation ${go}.`);
        }} /></div>
    </MenuFrame>}
    {sharedTransformOpen && <GizmoOptionsBook open onClose={() => setSharedTransformOpen(false)} engine={engine} scope={scope}
      stateId="puck-transform-options" triggerTestId="puck-options" />}
    <DotPickBar engine={engine} scope={scope} shown={picked && !min && tray !== 'options'} />
  </>;
}
