import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { Axis3d, Minus, Move3d } from 'lucide-react';
import type { TransformTargetScope } from '../../types';
import { tactileTargetKey } from '../TactileGizmo/tactileAdapter';
import { mountDotNavigator } from './mountDotNavigator';
import { mountMultiGizmo } from './multi/mountMultiGizmo';
import { mountSheetGizmo } from './multi/mountSheetGizmo';
import type { DotController, DotMode, DotPort, DotState } from './types';
import { setDotChoice, type DotChoice } from './dotGizmoStore';
import { DotPickBar } from './DotPickBar';
import { pickDockRow } from './pickDock';
import { createPortal } from 'react-dom';
import { APP_LAYOUT } from '../pro/appLayout';
import './dotGizmo.css';

export interface DotGizmoHostProps {
  engine: any | null;
  /** Move / Turn / Size switch the app to the Select tool so a tap on a line, model or sheet picks it; View goes back to drawing. */
  setTool?: (tool: any) => void;
  variant: Extract<DotChoice, 'dot' | 'dot2' | 'multi'>;
  targetScope?: TransformTargetScope;
  hidden?: boolean;
}

const MODE_INFO: Record<DotMode, { word: string; colour: string; what: string }> = {
  orbit: { word: 'VIEW', colour: '#a9a69f', what: 'Turns the camera. Your drawing stays put.' },
  move: { word: 'MOVE', colour: '#3fd0e8', what: 'Moving' },
  turn: { word: 'TURN', colour: '#f0a030', what: 'Turning' },
  size: { word: 'SIZE', colour: '#6cc070', what: 'Resizing' },
};
const SCOPE_NAME: Record<string, string> = { selected_strokes: 'the picked lines', model: 'the model', guide: 'the guide', strokes: 'the lines', sheet: 'the sheet', active_layer: 'the layer', all: 'everything' };

type PingPort = DotPort & { ping(): void };

/** Axis line colours, the same as the tripod's discs (appearance.js). */
/** How far each axis line reaches from the middle of the picked thing, in screen pixels. */
const AXIS_REACH = 110;
const AXIS_LINES: Record<'dot' | 'dot2', { v: [number, number, number]; col: string }[]> = {
  dot: [{ v: [1, 0, 0], col: '#e8697c' }, { v: [0, 1, 0], col: '#84c94f' }, { v: [0, 0, 1], col: '#5e9ff0' }],
  dot2: [{ v: [1, 0, 0], col: '#2f80c4' }, { v: [0, 1, 0], col: '#e0822a' }, { v: [0, 0, 1], col: '#3f9a62' }],
};

const DOT_PLACE_KEY = 'zd.dot.place';
/** Owner 2026-10-26: the gizmo can be shrunk to one small button; remembered. */
const DOT_MIN_KEY = 'zd.dot.min';
/** Owner 2026-11-18 (Spetchpad clip, "just build it"): arrows and rings on the picked thing instead of the discs; remembered. */
const DOT_ON_SHEET_KEY = 'zd.dot.onSheet';
const HOLD_TO_MOVE_MS = 450;
/** The middle of the tripod, in its 300 x 300 drawing units, where a hold picks the whole Dot up. */
const HUB_HOLD_RADIUS = 30;

/** Keeps the whole tripod on screen for the given distances from the right and bottom edges. */
function clampPlace(svg: SVGSVGElement, place: { right: number; bottom: number }) {
  const r = svg.getBoundingClientRect();
  const half = r.width / 2;
  // Owner 2026-10-24: keeping only the middle on screen let half the tripod hang off the left edge.
  // Its balls and arrows reach up to about 0.63 of the half-width from the middle as it turns.
  const reach = Math.max(20, half * 0.66);
  return {
    right: Math.min(Math.max(place.right, reach - half), window.innerWidth - half - reach),
    // Owner 2026-11-21 ('it doesn't let me bring it any lower'): the drag / minimise buttons moved to the top bar (2026-11-19),
    // so the tripod may now come down until its middle is 60 px above the bottom edge.
    bottom: Math.min(Math.max(place.bottom, Math.min(0, 60 - half)), window.innerHeight - half - reach),
  };
}

/** Dot and Dot 2 (the tripod): drives the real engine through the same begin / transform / end calls as the Tactile joystick. */
export const DotGizmoHost: React.FC<DotGizmoHostProps> = ({ engine, setTool, variant, targetScope = 'none', hidden = false }) => {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const ctlRef = useRef<DotController | null>(null);
  // Owner 2026-10-21: like the sandbox, Dot holds the sheet whenever nothing else is picked; a tapped line or model takes over, letting go hands back to the sheet.
  // Owner 2026-11-21: with nothing picked the ball must not move the sheet (or anything): it moves the camera instead.
  const heldScope = targetScope as TransformTargetScope;
  const holdingSheet = targetScope === 'none';
  const scopeRef = useRef(heldScope);
  scopeRef.current = heldScope;
  const realScopeRef = useRef(targetScope);
  realScopeRef.current = targetScope;
  const [mode, setMode] = useState<DotMode>('orbit');
  // The multi gizmo (Crown & Crescent) does move / turn / size / view all at once; this is what is under the finger or being done.
  const [status, setStatus] = useState<{ mode: DotMode; text: string }>({ mode: 'orbit', text: '' });
  const multi = variant === 'multi';
  const modeRef = useRef<DotMode>('orbit');
  modeRef.current = mode;
  const [turnSnap, setTurnSnap] = useState(45);
  const turnSnapRef = useRef(turnSnap);
  turnSnapRef.current = turnSnap;
  const [picked, setPicked] = useState(false);
  // The switch beside Minimise: tap = arrows and rings on the picked thing (or back to the discs); hold = the other one
  // only while held.
  const [onSheet, setOnSheet] = useState(() => { try { return localStorage.getItem(DOT_ON_SHEET_KEY) === '1'; } catch { return false; } });
  const [peek, setPeek] = useState(false);
  const onPicked = multi && onSheet !== peek;
  // Owner 2026-11-21: while drawing with a finger, the tripod stays on screen as the view gimbal even when the arrows
  // and rings are on the picked thing, so both show. Viewport sets html[data-finger-draw].
  const [fingerDraw, setFingerDraw] = useState(() => typeof document !== 'undefined' && document.documentElement.dataset.fingerDraw === 'true');
  useEffect(() => {
    const el = document.documentElement;
    const obs = new MutationObserver(() => setFingerDraw(el.dataset.fingerDraw === 'true'));
    obs.observe(el, { attributes: true, attributeFilter: ['data-finger-draw'] });
    setFingerDraw(el.dataset.fingerDraw === 'true');
    return () => obs.disconnect();
  }, []);
  const viewToo = onPicked && fingerDraw;
  const onPickedRef = useRef(onPicked);
  onPickedRef.current = onPicked;
  const sheetSvgRef = useRef<SVGSVGElement | null>(null);
  // Owner 2026-10-21: the Dot can be put anywhere. Hold its middle, then drag. Kept as distances from the right and bottom edges.
  const boxRef = useRef<HTMLDivElement | null>(null);
  const labelRef = useRef<HTMLDivElement | null>(null);
  const gripRef = useRef<HTMLButtonElement | null>(null);
  const toolsRef = useRef<HTMLDivElement | null>(null);
  // Minimised: where the small button sits (it takes the middle of the tripod's place), or null when the tripod shows.
  const [minAt, setMinAt] = useState<{ right: number; bottom: number } | null>(() => {
    try {
      const p = JSON.parse(localStorage.getItem(DOT_MIN_KEY) || 'null');
      return p && Number.isFinite(p.right) && Number.isFinite(p.bottom) ? p : null;
    } catch { return null; }
  });
  const min = minAt !== null;
  // The small button's middle when it is tapped: the tripod comes back centred there (wherever it was dragged).
  const comeBackAtRef = useRef<{ right: number; bottom: number } | null>(null);
  const setMin = (next: boolean) => {
    let at: { right: number; bottom: number } | null = null;
    const svg = svgRef.current;
    if (!next && minAt) comeBackAtRef.current = { right: minAt.right + 22, bottom: minAt.bottom + 22 };
    if (next && svg) {
      const r = svg.getBoundingClientRect();
      const clamp = (v: number, most: number) => Math.min(Math.max(v, 8), most);
      at = { right: clamp(window.innerWidth - (r.left + r.width / 2) - 22, window.innerWidth - 52), bottom: clamp(window.innerHeight - (r.top + r.height / 2) - 22, window.innerHeight - 52) };
    }
    setMinAt(at);
    try { localStorage.setItem(DOT_MIN_KEY, JSON.stringify(at)); } catch (_) {}
  };
  const [place, setPlace] = useState<{ right: number; bottom: number } | null>(() => {
    try {
      const p = JSON.parse(localStorage.getItem(DOT_PLACE_KEY) || 'null');
      return p && Number.isFinite(p.right) && Number.isFinite(p.bottom) ? p : null;
    } catch { return null; }
  });

  const port = useMemo<PingPort | null>(() => {
    if (!engine) return null;
    const box = new THREE.Box3();
    const scopeNow = (): TransformTargetScope => {
      const s = scopeRef.current;
      return s === 'none' || engine.getSelectionBox(s, box).isEmpty() ? 'none' : s;
    };
    let gestureScope: TransformTargetScope = 'none';
    let gestureMode = 'orbit';
    const listeners = new Set<() => void>();
    const read = (): DotState => {
      const scope = scopeNow();
      const camera = engine.getCamera() as THREE.Camera;
      let selection: DotState['selection'] = null;
      if (scope !== 'none') {
        const c = engine.getSelectionCenter(scope) as THREE.Vector3;
        selection = { position: c.clone(), quaternion: new THREE.Quaternion(), scale: new THREE.Vector3(1, 1, 1) };
      }
      return { camera, selection, viewportHeight: window.innerHeight, distance: engine.cameraSpherical.radius };
    };
    return {
      read,
      subscribe: (redraw) => { listeners.add(redraw); return () => { listeners.delete(redraw); }; },
      begin: (info) => { gestureMode = info.mode; gestureScope = info.mode === 'orbit' ? 'none' : scopeNow(); if (gestureScope !== 'none') engine.beginTransform?.(gestureScope); },
      transform: (delta) => {
        if (gestureScope !== 'none') { engine.applyTransformMatrix(delta, gestureScope); engine.markDirty?.(); return; }
        if (gestureMode === 'orbit') return;
        // Nothing picked: move / turn drive the camera, the other way round so the picture follows the finger.
        const pos = new THREE.Vector3(), quat = new THREE.Quaternion(), sc = new THREE.Vector3();
        delta.decompose(pos, quat, sc);
        const sph = engine.cameraSpherical;
        if (pos.lengthSq() > 0) engine.cameraTarget.sub(pos);
        const e = new THREE.Euler().setFromQuaternion(quat, 'YXZ');
        const phi = Math.min(Math.PI - 1e-4, Math.max(1e-4, sph.phi + e.x));
        engine.setCameraView(sph.theta - e.y, phi, sph.radius, true);
      },
      orbit: (yaw, pitch) => {
        const sph = engine.cameraSpherical;
        const phi = Math.min(Math.PI - 1e-4, Math.max(1e-4, sph.phi - pitch));
        engine.setCameraView(sph.theta + yaw, phi, sph.radius, true);
      },
      face: (dir) => {
        const sph = engine.cameraSpherical;
        engine.setCameraView(Math.atan2(dir.x, dir.z), Math.acos(Math.min(1, Math.max(-1, dir.y))), sph.radius, false);
      },
      commit: () => { if (gestureScope !== 'none') engine.endTransform?.(); gestureScope = 'none'; },
      cancel: () => { if (gestureScope !== 'none') engine.cancelTransform?.(); gestureScope = 'none'; },
      ping: () => listeners.forEach((l) => l()),
    };
  }, [engine]);

  useEffect(() => {
    if (!engine || !port || hidden || !svgRef.current) return undefined;
    // The sheet's own turn (or a picked model's), so the arrows point along it; lines use the room's X / Y / Z.
    const orientation = () => {
      const s = scopeRef.current;
      const obj = s === 'sheet' ? engine.drawingPlaneMesh
        : s === 'model' && engine.activeSelectedModelId ? engine.scene?.getObjectByProperty('uuid', engine.activeSelectedModelId) : null;
      return obj ? obj.getWorldQuaternion(new THREE.Quaternion()) : new THREE.Quaternion();
    };
    if (onPicked && !viewToo) { svgRef.current.innerHTML = ''; svgRef.current.style.pointerEvents = 'none'; }
    const ctl = onPicked && sheetSvgRef.current
      ? mountSheetGizmo(sheetSvgRef.current, port, {
        turnSnapDegrees: turnSnapRef.current, orientation,
        viewRect: () => (engine.getRenderer().domElement as HTMLCanvasElement).getBoundingClientRect(),
        onStatus: (m, text) => setStatus((old) => (old.mode === m && old.text === text ? old : { mode: m, text })),
      })
      : variant === 'multi'
      ? mountMultiGizmo(svgRef.current, port, { turnSnapDegrees: turnSnapRef.current, onStatus: (m, text) => setStatus((old) => (old.mode === m && old.text === text ? old : { mode: m, text })) })
      : mountDotNavigator(svgRef.current, port, {
        variant: variant === 'dot2' ? 'dot2' : 'dot', mode: 'orbit', space: 'world', turnSnapDegrees: turnSnapRef.current,
        onModeChange: (m) => { setMode(m); setTool?.(m === 'orbit' ? 'brush' : 'select'); },
      });
    ctlRef.current = ctl;
    // Both at once (finger drawing): the tripod only turns the view; it never sees the picked thing.
    const viewCtl = viewToo
      ? mountMultiGizmo(svgRef.current, { ...port, read: () => ({ ...port.read(), selection: null }) }, { turnSnapDegrees: turnSnapRef.current })
      : null;
    // the navigator sets its own 290 px size on the svg; the app makes it twice as big (same as the sandbox),
    // times the layout studio's Gizmo size while the placed toolbar is on
    const svgSize = APP_LAYOUT ? `calc(min(580px, 84vw, 50vh) * ${APP_LAYOUT.gizmoScale})` : 'min(580px, 84vw, 50vh)';
    svgRef.current.style.width = svgSize;
    svgRef.current.style.height = svgSize;
    setMode('orbit');
    let raf = 0;
    let last = '', hadPick = false;
    const box = new THREE.Box3();
    const loop = () => {
      const sph = engine.cameraSpherical;
      const scope = scopeRef.current;
      const has = scope !== 'none' && !engine.getSelectionBox(scope, box).isEmpty();
      const mid = has ? (engine.getSelectionCenter(scope) as THREE.Vector3).toArray().map((v) => v.toFixed(3)).join(',') : '';
      const key = `${sph.theta.toFixed(3)},${sph.phi.toFixed(3)},${sph.radius.toFixed(2)}|${has ? tactileTargetKey(engine, scope) : ''}|${mid}`;
      if (key !== last) {
        last = key; port.ping(); setPicked(has);
        // Tapping something means you want to move it: the tripod goes straight to Move. The sheet Dot holds on its own does not count, so Dot still opens on View.
        const tapped = has && realScopeRef.current !== 'none';
        if (variant !== 'multi' && tapped && !hadPick && modeRef.current === 'orbit') { ctl.setOptions({ mode: 'move' }); setMode('move'); }
        hadPick = tapped;
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => { cancelAnimationFrame(raf); ctl.dispose(); viewCtl?.dispose(); ctlRef.current = null; };
  }, [engine, port, hidden, variant, onPicked, viewToo]);

  // Owner 2026-11-21: the Crown rests at 75 % and grows to full size while touched (CSS reads data-touch).
  // Set one frame after the touch so the gizmo's own hit test still sees the resting size.
  useEffect(() => {
    const box = boxRef.current;
    if (!box || hidden || !multi) return undefined;
    let timer = 0, raf = 0;
    const down = () => { window.clearTimeout(timer); cancelAnimationFrame(raf); raf = requestAnimationFrame(() => { box.dataset.touch = 'yes'; }); };
    const up = () => { cancelAnimationFrame(raf); window.clearTimeout(timer); timer = window.setTimeout(() => { delete box.dataset.touch; }, 350); };
    box.addEventListener('pointerdown', down, true);
    window.addEventListener('pointerup', up, true);
    window.addEventListener('pointercancel', up, true);
    return () => {
      box.removeEventListener('pointerdown', down, true);
      window.removeEventListener('pointerup', up, true);
      window.removeEventListener('pointercancel', up, true);
      window.clearTimeout(timer); cancelAnimationFrame(raf); delete box.dataset.touch;
    };
  }, [hidden, multi, min, engine]);

  // Owner 2026-10-21: while something is picked, its three axis lines run through its middle right across the screen.
  const linesRef = useRef<SVGSVGElement | null>(null);
  const linesOnRef = useRef(false);
  useEffect(() => {
    const svg = linesRef.current;
    if (!engine || hidden || !svg) return undefined;
    const lines = Array.from(svg.querySelectorAll('line')) as SVGLineElement[];
    const grads = Array.from(svg.querySelectorAll('linearGradient')) as SVGLinearGradientElement[];
    const axes = AXIS_LINES[variant === 'dot2' ? 'dot2' : 'dot'];
    const box = new THREE.Box3();
    let raf = 0;
    const draw = () => {
      raf = requestAnimationFrame(draw);
      const scope = scopeRef.current;
      const on = linesOnRef.current && scope !== 'none' && !engine.getSelectionBox(scope, box).isEmpty();
      svg.style.display = on ? '' : 'none';
      if (!on) return;
      const camera = engine.getCamera() as THREE.Camera;
      const r = (engine.getRenderer().domElement as HTMLCanvasElement).getBoundingClientRect();
      const mid = (engine.getSelectionCenter(scope) as THREE.Vector3).clone();
      const toScreen = (v: THREE.Vector3) => { const q = v.clone().project(camera); return { x: r.left + (q.x + 1) / 2 * r.width, y: r.top + (1 - q.y) / 2 * r.height, front: q.z < 1 }; };
      const a = toScreen(mid);
      axes.forEach((axis, i) => {
        const l = lines[i];
        const b = toScreen(mid.clone().addScaledVector(new THREE.Vector3(...axis.v), 0.5));
        let dx = b.x - a.x, dy = b.y - a.y; const len = Math.hypot(dx, dy);
        if (!a.front || len < 0.5) { l.style.display = 'none'; return; }
        // Owner 2026-10-21 ("too much"): short lines that fade out, not right across the screen.
        dx /= len; dy /= len;
        const x1 = a.x - dx * AXIS_REACH, y1 = a.y - dy * AXIS_REACH, x2 = a.x + dx * AXIS_REACH, y2 = a.y + dy * AXIS_REACH;
        l.setAttribute('x1', String(x1)); l.setAttribute('y1', String(y1));
        l.setAttribute('x2', String(x2)); l.setAttribute('y2', String(y2));
        const g = grads[i];
        g.setAttribute('x1', String(x1)); g.setAttribute('y1', String(y1));
        g.setAttribute('x2', String(x2)); g.setAttribute('y2', String(y2));
        g.querySelectorAll('stop').forEach((st) => st.setAttribute('stop-color', axis.col));
        l.style.display = '';
      });
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [engine, hidden, variant]);

  // Hold the middle still, then drag: the whole Dot follows the finger. Listens on the box in the capture
  // phase, so while the Dot is being carried the tripod itself never sees the drag.
  useEffect(() => {
    const box = boxRef.current, svg = svgRef.current;
    if (hidden || !engine || !box || !svg) return undefined;
    let hold: { id: number; x: number; y: number; timer: number } | null = null;
    let carry: { id: number; offRight: number; offBottom: number; place: { right: number; bottom: number } } | null = null;
    const nearHub = (e: PointerEvent) => {
      const r = svg.getBoundingClientRect();
      if (!r.width) return false;
      const x = ((e.clientX - r.left) / r.width) * 300 - 150, y = ((e.clientY - r.top) / r.height) * 300 - 150;
      return Math.hypot(x, y) <= HUB_HOLD_RADIUS;
    };
    const stopHold = () => { if (hold) window.clearTimeout(hold.timer); hold = null; };
    const down = (e: PointerEvent) => {
      if (carry || hold || !nearHub(e)) return;
      const start = { id: e.pointerId, x: e.clientX, y: e.clientY };
      hold = {
        ...start,
        timer: window.setTimeout(() => {
          hold = null;
          ctlRef.current?.setOptions({}); // drops the tripod's own gesture (no mode change, nothing moved)
          const b = box.getBoundingClientRect();
          carry = { id: start.id, offRight: b.right - start.x, offBottom: b.bottom - start.y, place: { right: window.innerWidth - b.right, bottom: window.innerHeight - b.bottom } };
          try { svg.setPointerCapture(start.id); } catch (_) {}
          box.dataset.carrying = 'yes';
          navigator.vibrate?.(20);
        }, HOLD_TO_MOVE_MS),
      };
    };
    const move = (e: PointerEvent) => {
      if (hold && e.pointerId === hold.id && Math.hypot(e.clientX - hold.x, e.clientY - hold.y) > 6) stopHold();
      if (!carry || e.pointerId !== carry.id) return;
      e.stopPropagation();
      if (e.cancelable) e.preventDefault();
      carry.place = clampPlace(svg, {
        right: window.innerWidth - (e.clientX + carry.offRight),
        bottom: window.innerHeight - (e.clientY + carry.offBottom),
      });
      box.style.right = `${carry.place.right}px`;
      box.style.setProperty('--zd-dot-shift', `${Math.max(0, 72 - carry.place.right)}px`);
      box.style.bottom = `${carry.place.bottom}px`;
    };
    const up = (e: PointerEvent) => {
      if (hold && e.pointerId === hold.id) stopHold();
      if (!carry || e.pointerId !== carry.id) return;
      e.stopPropagation();
      const done = carry.place;
      carry = null;
      delete box.dataset.carrying;
      try { svg.releasePointerCapture(e.pointerId); } catch (_) {}
      try { gripRef.current?.releasePointerCapture(e.pointerId); } catch (_) {}
      setPlace(done);
      try { localStorage.setItem(DOT_PLACE_KEY, JSON.stringify(done)); } catch (_) {}
    };
    // Owner 2026-10-26 ("easier to move"): the handle under the tripod carries it at once, no hold needed.
    const grip = gripRef.current;
    const gripDown = (e: PointerEvent) => {
      if (carry || !grip) return;
      stopHold();
      e.stopPropagation();
      if (e.cancelable) e.preventDefault();
      const b = box.getBoundingClientRect();
      carry = { id: e.pointerId, offRight: b.right - e.clientX, offBottom: b.bottom - e.clientY, place: { right: window.innerWidth - b.right, bottom: window.innerHeight - b.bottom } };
      try { grip.setPointerCapture(e.pointerId); } catch (_) {}
      box.dataset.carrying = 'yes';
    };
    grip?.addEventListener('pointerdown', gripDown);
    box.addEventListener('pointerdown', down, true);
    box.addEventListener('pointermove', move, true);
    box.addEventListener('pointerup', up, true);
    box.addEventListener('pointercancel', up, true);
    return () => {
      stopHold();
      grip?.removeEventListener('pointerdown', gripDown);
      box.removeEventListener('pointerdown', down, true);
      box.removeEventListener('pointermove', move, true);
      box.removeEventListener('pointerup', up, true);
      box.removeEventListener('pointercancel', up, true);
    };
  }, [engine, hidden, min]);

  // A remembered place still has to fit this screen (it may have turned, or be a different device).
  // Runs again once the engine is there: before that the tripod is not on the page, so a place saved on a
  // wider layout (908 px before 2026-10-23) was never pulled back and the tripod sat off the left edge.
  useEffect(() => {
    const svg = svgRef.current;
    if (!place || !svg || !engine || min) return undefined;
    const fit = () => {
      if (!svg.getBoundingClientRect().width) return;
      const next = clampPlace(svg, place);
      if (next.right !== place.right || next.bottom !== place.bottom) setPlace(next);
    };
    fit();
    window.addEventListener('resize', fit);
    // The tripod grows from 230 to 580 px when something is picked (and animates there). It is pinned by
    // its right and bottom edges, so it grows to the left and up: check again whenever its size changes.
    const watch = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(fit) : null;
    watch?.observe(svg);
    return () => {
      window.removeEventListener('resize', fit);
      watch?.disconnect();
    };
  }, [place, hidden, engine, min]);

  // Owner 2026-11-19 ("move all of these combined together up there"): the Snap row, Minimise and the gear sit in the
  // top bar (pickDock.ts, row 2), so the old code that placed them under the gizmo is gone.

  // Back from minimised: measure the tripod now it shows again and put its middle where the small button was.
  useLayoutEffect(() => {
    const at = comeBackAtRef.current, svg = svgRef.current;
    if (min || !at || !svg) return;
    comeBackAtRef.current = null;
    const half = svg.getBoundingClientRect().width / 2;
    const back = clampPlace(svg, { right: at.right - half, bottom: at.bottom - half });
    setPlace(back);
    try { localStorage.setItem(DOT_PLACE_KEY, JSON.stringify(back)); } catch (_) {}
  }, [min]);

  // Keep the label on screen: the box can sit past the right edge, so slide the label left by the overflow.
  useLayoutEffect(() => {
    const label = labelRef.current;
    if (!label) return;
    label.style.transform = '';
    const r = label.getBoundingClientRect();
    const over = r.right - (window.innerWidth - 8);
    const left = 8 - r.left;
    const shift = over > 0 ? -over : left > 0 ? left : 0;
    if (shift) label.style.transform = `translateX(${shift}px)`;
  });

  if (hidden || !engine) return null;
  // Copy / Paste use the app's line clipboard (picked lines, or the active layer when no lines are picked).
  const copyPicked = () => {
    const ids = scopeRef.current === 'selected_strokes' ? engine.getSelectedStrokeIds?.() : null;
    if (ids?.length) engine.strokePipeline.copyStrokeIds(ids); else engine.strokePipeline.copyStrokes(engine.activeLayerId);
  };
  const pastePicked = () => { if (engine.strokePipeline.pasteStrokes(engine.activeLayerId) > 0) engine.setSelectedStrokes?.(engine.strokePipeline.lastPastedIds); };
  // Owner 2026-10-21: with nothing picked of your own (only the sheet held) the tripod fades back and shows no label or menus.
  const shown = picked && !holdingSheet;
  linesOnRef.current = shown && !min;
  const info = MODE_INFO[multi ? status.mode : mode];
  // A tapped sheet comes through as scope 'model' with the canvas selected: say "the sheet", not "the model".
  const sheetPicked = heldScope === 'model' && !!(engine as { isCanvasSelected?: () => boolean }).isCanvasSelected?.();
  const target = sheetPicked ? 'the sheet' : (SCOPE_NAME[heldScope] ?? 'your drawing');
  const say = mode === 'orbit' ? info.what : picked ? `${info.what} ${target}` : 'Nothing picked';
  const dockRow2 = pickDockRow(2);
  const snapBtn = (name: string, deg: number) => (
    <button key={name} type="button" className="zd-dot-b" aria-pressed={turnSnap === deg}
      onClick={() => { setTurnSnap(deg); ctlRef.current?.setOptions({ turnSnapDegrees: deg }); }}>{name}</button>
  );
  return (
    <>
    <svg ref={linesRef} className="zd-dot-axes" data-testid="dot-axis-lines" style={{ display: 'none' }}>
      <defs>
        {[0, 1, 2].map((i) => (
          <linearGradient key={i} id={`zd-axis-fade-${i}`} gradientUnits="userSpaceOnUse">
            <stop offset="0" stopOpacity={0} /><stop offset="0.5" stopOpacity={0.55} /><stop offset="1" stopOpacity={0} />
          </linearGradient>
        ))}
      </defs>
      {[0, 1, 2].map((i) => <line key={i} strokeWidth={2} strokeLinecap="round" stroke={`url(#zd-axis-fade-${i})`} />)}
    </svg>
    {multi && (
      <svg ref={sheetSvgRef} className="zd-sheet-gizmo" data-testid="sheet-gizmo" data-on={onPicked && shown && !min ? 'yes' : 'no'} />
    )}
    <div ref={boxRef} className="zd-dot-box" data-testid="dot-gizmo-box" data-picked={shown ? 'yes' : 'no'} data-busy={multi && status.text ? 'yes' : 'no'} data-multi={multi ? 'yes' : 'no'} data-min={min ? 'yes' : 'no'}
      style={minAt ?? (place ? ({ right: place.right, bottom: place.bottom, '--zd-dot-shift': `${Math.max(0, 72 - place.right)}px` } as React.CSSProperties) : undefined)}>
      {min && (
        <button type="button" className="zd-dot-restore" data-testid="dot-restore" aria-label="Show the gizmo (drag to move)" title="Show the gizmo (drag to move)"
          // Owner 2026-10-26: the small button can be dragged anywhere; a tap without dragging brings the gizmo back.
          onPointerDown={(e) => {
            if (!minAt) return;
            const btn = e.currentTarget;
            const start = { x: e.clientX, y: e.clientY, right: minAt.right, bottom: minAt.bottom };
            let moved = false;
            let at = minAt;
            try { btn.setPointerCapture(e.pointerId); } catch (_) {}
            // Owner 2026-10-26 ("barely moves"): listen on the whole window, so the button keeps following
            // even when the finger slides off it before the capture takes hold.
            const id = e.pointerId;
            const onMove = (ev: PointerEvent) => {
              if (ev.pointerId !== id) return;
              if (!moved && Math.hypot(ev.clientX - start.x, ev.clientY - start.y) < 6) return;
              moved = true;
              const clamp = (v: number, most: number) => Math.min(Math.max(v, 8), most);
              at = { right: clamp(start.right - (ev.clientX - start.x), window.innerWidth - 52), bottom: clamp(start.bottom - (ev.clientY - start.y), window.innerHeight - 52) };
              setMinAt(at);
            };
            const onUp = (ev: PointerEvent) => {
              if (ev.pointerId !== id) return;
              window.removeEventListener('pointermove', onMove, true);
              window.removeEventListener('pointerup', onUp, true);
              window.removeEventListener('pointercancel', onUp, true);
              if (moved) { try { localStorage.setItem(DOT_MIN_KEY, JSON.stringify(at)); } catch (_) {} }
              else setMin(false);
            };
            window.addEventListener('pointermove', onMove, true);
            window.addEventListener('pointerup', onUp, true);
            window.addEventListener('pointercancel', onUp, true);
          }}>
          <Axis3d size={24} strokeWidth={1.8} />
        </button>
      )}
      <div className="zd-dot-label" ref={labelRef}>
        {/* Owner 2026-11-18 ("Remove text"): the multi gizmo shows no "Moves the sheet" label; only the live
            status while a finger is on a part (e.g. turning) still shows. */}
        {shown && !onPicked && (!multi || status.text) && (
          <>
        <div className="zd-dot-chip" style={{ borderColor: info.colour }} data-testid="dot-label">
          <span className="zd-dot-dot" style={{ background: info.colour }} />
          {!multi && <b style={{ color: info.colour }}>{info.word}</b>}
          <span>{multi ? status.text : say}</span>
        </div>
        {!multi && <div className="zd-dot-hint">{mode === 'orbit' ? 'Tap the middle to move the view' : holdingSheet ? 'Tap a line or model to move that instead' : 'Tap empty space to go back to the sheet'}</div>}
          </>
        )}
      </div>
      <div className="zd-dot-stage">
        <svg ref={svgRef} viewBox="0 0 300 300" className="zd-dot-svg" />
      </div>
    </div>
    <DotPickBar engine={engine} scope={heldScope} shown={shown} />
    {shown && !min && dockRow2 && createPortal(<>
        {/* Owner 2026-11-18 ("Move under"): the Snap row sits under the gizmo, above Minimise. */}
        {(multi || mode === 'turn') && (
          <div className="zd-dot-row zd-dot-snap-under" data-testid="dot-snap-row"><span className="zd-dot-snaplab">Snap</span>{snapBtn('Free', 0)}{snapBtn('45°', 45)}{snapBtn('90°', 90)}</div>
        )}
        {(
          <div ref={toolsRef} className="zd-dot-tools">
            {multi && (
              <button type="button" className="zd-dot-tool" data-testid="dot-on-sheet" aria-pressed={onSheet}
                aria-label="Arrows on the picked thing" title="Arrows on the picked thing (hold to peek)"
                onPointerDown={(e) => {
                  const id = e.pointerId;
                  let held = false;
                  const timer = window.setTimeout(() => { held = true; setPeek(true); }, HOLD_TO_MOVE_MS);
                  const done = (ev: PointerEvent) => {
                    if (ev.pointerId !== id) return;
                    window.clearTimeout(timer);
                    window.removeEventListener('pointerup', done, true);
                    window.removeEventListener('pointercancel', done, true);
                    if (held) { setPeek(false); return; }
                    if (ev.type === 'pointercancel') return;
                    setOnSheet((was) => { try { localStorage.setItem(DOT_ON_SHEET_KEY, was ? '0' : '1'); } catch (_) {} return !was; });
                  };
                  window.addEventListener('pointerup', done, true);
                  window.addEventListener('pointercancel', done, true);
                }}>
                <Move3d size={20} strokeWidth={1.8} />
              </button>
            )}
            {/* Owner 2026-10-30: no move button; hold the middle of the gizmo and drag to move it. */}
            <button type="button" className="zd-dot-tool" data-testid="dot-minimise" aria-label="Minimise the gizmo" title="Minimise the gizmo" onClick={() => setMin(true)}>
              <Minus size={20} strokeWidth={1.8} />
            </button>
          </div>
        )}
    </>, dockRow2)}

    </>
  );
};
