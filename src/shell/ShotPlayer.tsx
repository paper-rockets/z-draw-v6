import React, { useCallback, useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { StudioEngine } from '../core/studioEngine';
import { SavedView } from '../types';
import { closeSheet } from '../components/studio/panelStore';
import { LoopMode, FRAMES_PER_SECOND, advance, poseAtFrame, sequenceLength, shotFrame } from '../core/cameraSequence';
import { ShotStrip } from './ShotStrip';
import { BookMenuItems, type BookMenuItem } from '../components/menuKit/BookMenuItems';
import { MENU_BOOK } from '../components/menuKit/book';
import { MenuStrip } from '../components/menuKit/MenuStrip';
import './shotPlayer.css';

/** Window event that opens the camera shot player (sent by View > Camera shots). */
export const SHOTS_OPEN_EVENT = 'zd:shots-open';

const readOption = (key: string): boolean => {
  try { return localStorage.getItem(key) === '1'; } catch { return false; }
};
const writeOption = (key: string, on: boolean): void => {
  try { localStorage.setItem(key, on ? '1' : '0'); } catch { /* the choice just is not remembered */ }
};
const deg = (rad: number) => Math.round((rad * 180) / Math.PI);

const SPEEDS = [0.5, 1, 2] as const;

/**
 * Small floating player at the bottom. It has its own list of shots (not the saved views); it glides the camera
 * through them on a smooth curve. Owns its own state, App only places it.
 */
export const ShotPlayerHost: React.FC<{ engine: StudioEngine | null }> = ({ engine }) => {
  const [open, setOpen] = useState(false);
  const [shots, setShots] = useState<SavedView[]>([]);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState<(typeof SPEEDS)[number]>(1);
  const [mode, setMode] = useState<LoopMode>('loop');
  const [frame, setFrame] = useState(0);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [selecting, setSelecting] = useState(false);
  const selectedIdsRef = useRef<string[]>([]);
  const selectingRef = useRef(false);
  const updateSelectedIds = (next: string[] | ((current: string[]) => string[])) => {
    const resolved = typeof next === 'function' ? next(selectedIdsRef.current) : next;
    selectedIdsRef.current = resolved;
    setSelectedIds(resolved);
  };
  const setSelectionMode = (next: boolean) => {
    selectingRef.current = next;
    setSelecting(next);
  };
  const [thirds, setThirds] = useState(() => readOption('zd.shots.thirds'));
  const [info, setInfo] = useState(() => readOption('zd.shots.info'));
  const [infoText, setInfoText] = useState('');
  const frameRef = useRef(0);
  const dirRef = useRef<1 | -1>(1);
  const trackRef = useRef<HTMLDivElement>(null);
  /** Where playback last put the camera; if the camera is somewhere else, someone moved it by hand. */
  const appliedRef = useRef<{ theta: number; phi: number; radius: number; target: number[] } | null>(null);
  const readCam = useCallback(() => {
    const c = engine!.cameraController;
    return { theta: c.targetSpherical.theta, phi: c.targetSpherical.phi, radius: c.targetSpherical.radius, target: [c.targetPosition.x, c.targetPosition.y, c.targetPosition.z] };
  }, [engine]);
  const movedByHand = useCallback(() => {
    const a = appliedRef.current;
    if (!a || !engine) return false;
    const n = readCam();
    const turn = Math.atan2(Math.sin(n.theta - a.theta), Math.cos(n.theta - a.theta));
    return Math.abs(turn) > 1e-3 || Math.abs(n.phi - a.phi) > 1e-3 || Math.abs(n.radius - a.radius) > 1e-3 * Math.max(1, a.radius)
      || n.target.some((v, i) => Math.abs(v - a.target[i]) > 1e-3);
  }, [engine, readCam]);

  const refresh = useCallback(() => setShots(engine ? [...engine.getCameraShots()] : []), [engine]);
  const length = sequenceLength(shots.length);

  const show = useCallback((f: number) => {
    frameRef.current = f;
    setFrame(f);
    const pose = poseAtFrame(shots, f);
    if (pose && engine) { engine.cameraController.applyViewState(pose, true); appliedRef.current = readCam(); }
  }, [shots, engine]);

  useEffect(() => {
    const onOpen = () => { closeSheet(); refresh(); setOpen(true); };
    window.addEventListener(SHOTS_OPEN_EVENT, onOpen);
    window.addEventListener('zd:shots-changed', refresh);
    return () => {
      window.removeEventListener(SHOTS_OPEN_EVENT, onOpen);
      window.removeEventListener('zd:shots-changed', refresh);
    };
  }, [refresh]);

  useEffect(() => {
    if (!open) { setPlaying(false); setSelectionMode(false); appliedRef.current = null; return; }
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  useEffect(() => {
    // Edits and project loads invalidate the old playback position.
    setPlaying(false);
    frameRef.current = 0;
    setFrame(0);
      updateSelectedIds((ids) => {
      const kept = ids.filter((id) => shots.some((shot) => shot.id === id));
        return kept.length > 0 || selectingRef.current ? kept : (shots[0] ? [shots[0].id] : []);
    });
    if (shots.length === 0) setSelectionMode(false);
  }, [shots]);

  useEffect(() => {
    if (!playing || !open) return;
    if (shots.length < 2) { setPlaying(false); return; }
    let raf = 0;
    let last = performance.now();
    const tick = (now: number) => {
      // Manual camera input pauses playback immediately.
      if (movedByHand()) { setPlaying(false); return; }
      const delta = ((now - last) / 1000) * FRAMES_PER_SECOND * speed;
      last = now;
      const next = advance(frameRef.current, dirRef.current, delta, length, mode);
      dirRef.current = next.direction;
      show(next.frame);
      if (next.ended) { setPlaying(false); return; }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing, open, speed, mode, length, shots.length, show, movedByHand]);

  useEffect(() => {
    if (!open || !info || !engine) return;
    const read = () => {
      const v = engine.cameraController.getViewState();
      const eye = new THREE.Vector3(...v.target).add(new THREE.Vector3().setFromSpherical(new THREE.Spherical(v.radius, v.phi, v.theta)));
      const n = (x: number) => x.toFixed(2);
      setInfoText(`Position ${n(eye.x)}, ${n(eye.y)}, ${n(eye.z)}  |  Turn ${deg(v.theta)} deg  |  Tilt ${deg(v.phi)} deg  |  Lens ${Math.round(v.fov)}`);
    };
    read();
    const timer = window.setInterval(read, 100);
    return () => window.clearInterval(timer);
  }, [open, info, engine]);

  const scrub = (clientX: number) => {
    const el = trackRef.current;
    if (!el || length <= 0) return;
    const r = el.getBoundingClientRect();
    show(Math.max(0, Math.min(1, (clientX - r.left) / r.width)) * length);
  };

  const jumpToShot = (index: number) => {
    const next = Math.max(0, Math.min(shots.length - 1, index));
    if (!shots[next]) return;
    setPlaying(false);
    updateSelectedIds([shots[next].id]);
    show(shotFrame(next));
  };

  if (!open || !engine) return null;
  const canPlay = shots.length >= 2;
  const stateId = playing
    ? 'camera-shots-playing'
    : selecting && selectedIds.length > 1
    ? 'camera-shots-multi-select'
    : canPlay && frame >= length
    ? 'camera-shots-done'
    : shots.length >= 2
    ? 'camera-shots-with-shots'
    : shots.length
    ? 'camera-shots-one'
    : 'camera-shots-bar';
  const resolved = MENU_BOOK.getState(stateId, {
    shots: shots.map((shot, index) => ({ id: shot.id, name: shot.name, words: String(index + 1), ariaLabel: `Shot ${index + 1}`, fov: shot.fov ?? 50, flat: Boolean(shot.flat) })),
    'shots.count': shots.length,
    'shots.canPlay': canPlay,
    'shots.playing': playing,
    'shots.speed': speed,
    'shots.loopMode': mode,
    'shots.progress': length ? Math.round((frame / length) * 100) / 100 : 0,
    'shots.thirds': thirds,
    'shots.info': info,
    'shots.cameraInfo': infoText,
    'shots.selecting': selecting,
    'shots.selectedCount': `${selectedIds.length} picked. Tap more shots to add or remove them.`,
    'shots.hasSelection': selectedIds.length > 0,
    'shots.canMoveEarlier': shots.findIndex(shot => selectedIds.includes(shot.id)) > 0,
    'shots.canMoveLater': selectedIds.length > 0 && !selectedIds.includes(shots[shots.length - 1]?.id),
    'shots.oneSelected': selectedIds.length === 1,
    'shots.hasShots': shots.length > 0,
    'shots.playLabel': playing ? 'Pause' : 'Play',
  });
  if (!resolved) throw new Error('ShotPlayerHost: camera-shots book state is missing.');
  const playerItems = resolved.items.filter((item) => [
    'shot-options', 'shot-thirds-grid', 'shot-camera-info', 'shot-camera-readout',
    'shot-play-pause', 'shot-speed', 'shot-loop-mode', 'shot-add', 'shot-remove-last', 'shot-timeline',
    
  ].includes(item.id) || (!shots.length && item.id === 'shot-list')).map((item) => {
    const testId: Record<string, string> = {
      'shot-thirds-grid': 'opt-thirds', 'shot-camera-info': 'opt-info',
      'shot-play-pause': 'shots-play', 'shot-speed': 'shots-speed',
      'shot-loop-mode': 'shots-loop', 'shot-add': 'shots-add',
      'shot-remove-last': 'shots-remove', 'shot-timeline': 'shots-progress', 'shot-close': 'shots-close',
      'shot-selection-count': 'shot-count',
    };
    if (item.id === 'shot-speed' && Array.isArray(item.choices)) {
      return { ...item, testId: testId[item.id], choices: item.choices.map((choice: Record<string, unknown>) => ({ ...choice, testId: `shots-speed-${choice.value}` })) };
    }
    return testId[item.id] ? { ...item, testId: testId[item.id] } : item;
  });
  const onBookAction = (action: string, value: unknown, item?: BookMenuItem) => {
    switch (action) {
      case 'camera.shots.thirds': {
        const next = Boolean(value); writeOption('zd.shots.thirds', next); setThirds(next); return;
      }
      case 'camera.shots.info': {
        const next = Boolean(value); writeOption('zd.shots.info', next); setInfo(next); return;
      }
      case 'camera.shots.togglePlayback':
        appliedRef.current = null;
        if (!playing && frameRef.current >= length) show(0);
        dirRef.current = 1; setPlaying(!playing); return;
      case 'camera.shots.speed': setSpeed(Number(value) as (typeof SPEEDS)[number]); return;
      case 'camera.shots.loopMode': setMode(value as LoopMode); return;
      case 'camera.shots.add': setSelectionMode(false); updateSelectedIds([engine.addCameraShot().id]); return;
      case 'camera.shots.removeLast': setPlaying(false); engine.removeLastCameraShot(); return;
      case 'camera.shots.scrub': setPlaying(false); show(Number(value) * length); return;
      case 'camera.shots.close': setSelectionMode(false); updateSelectedIds(selectedIdsRef.current.slice(0, 1)); setOpen(false); return;
      default: throw new Error(`ShotPlayerHost: unhandled book action "${action}" on ${item?.id ?? 'unknown item'}.`);
    }
  };

  return (
    <>
    {thirds && <div className="zd-thirds" data-testid="thirds-grid" aria-hidden="true" />}
    {info && <div className="zd-cam-info" data-testid="camera-info" role="status">{infoText}</div>}
    <MenuStrip
      bookId={resolved.id}
      menuId={resolved.menuId}
      bookValues={resolved.values}
      surface={resolved.surface}
      title={resolved.title}
      icon={resolved.icon}
      role="region"
      aria-label="Camera shots"
      testId="shots-card"
      style={{ position: 'fixed', zIndex: 60, left: '50%', bottom: 'calc(var(--zd-safe-bottom, 0px) + 16px)', transform: 'translateX(-50%)', width: 'min(var(--zd-menu-wide, 560px), calc(100vw - 24px))', maxHeight: 'calc(100vh - 96px)' }}
    >
      <BookMenuItems items={playerItems} resolved={resolved} onAction={onBookAction}
        onNavigate={(go) => { throw new Error(`ShotPlayerHost: unexpected navigation "${go}".`); }} />
      {canPlay && (
        <div ref={trackRef} className="zd-shots-track" data-testid="shots-track"
          onPointerDown={(e) => { (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); setPlaying(false); scrub(e.clientX); }}
          onPointerMove={(e) => { if (e.buttons) scrub(e.clientX); }}>
          {shots.map((v, i) => (
            <span key={v.id} className="zd-shots-dot" style={{ left: `${(shotFrame(i) / length) * 100}%` }} title={v.name} />
          ))}
          <span className="zd-shots-handle" data-testid="shots-handle" style={{ left: `${(Math.min(frame, length) / length) * 100}%` }} />
        </div>
      )}
      {shots.length > 0 && (
        <ShotStrip shots={shots} selectedIds={selectedIds} selecting={selecting}
          onPick={(i) => {
            if (!selectingRef.current) { jumpToShot(i); return; }
            const id = shots[i].id;
            const next = selectedIdsRef.current.includes(id)
              ? selectedIdsRef.current.filter((x) => x !== id)
              : [...selectedIdsRef.current, id];
            updateSelectedIds(next);
            if (next.length === 0) setSelectionMode(false);
          }}
          onHold={(i) => {
            setPlaying(false);
            const wasSelecting = selectingRef.current;
            const id = shots[i].id;
            setSelectionMode(true);
            updateSelectedIds((ids) => wasSelecting ? (ids.includes(id) ? ids : [...ids, id]) : [id]);
          }}
          onReplace={(i) => engine.replaceCameraShot(i)}
          onMove={(d) => engine.moveCameraShots(selectedIds, d)}
          onDelete={() => {
            setPlaying(false);
            const lastGone = Math.max(...shots.map((v, i) => (selectedIds.includes(v.id) ? i : -1)));
            const after = shots.slice(lastGone + 1).find((v) => !selectedIds.includes(v.id));
            const stay = shots.filter((v) => !selectedIds.includes(v.id));
            const nextId = after?.id ?? stay[stay.length - 1]?.id;
            setSelectionMode(false);
            updateSelectedIds(nextId ? [nextId] : []);
            engine.removeCameraShots(selectedIds);
          }} />
      )}
      <BookMenuItems items={resolved.items.filter(item => item.id === 'shot-close')} resolved={resolved} onAction={onBookAction}
        onNavigate={(go) => { throw new Error(`ShotPlayerHost: unexpected navigation "${go}".`); }} />
    </MenuStrip>
    </>
  );
};
