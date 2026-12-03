import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import type { TransformTargetScope } from '../../types';
import { createDial, type Dial, type DialHooks, type DialOptions, type DialScale } from './dial';
import { createDialPort } from './dialPort';
import { setDotChoice, useDialSkin, type DialChoice, type DialSkin } from '../DotGizmo/dotGizmoStore';
import { DotPickBar } from '../DotGizmo/DotPickBar';
import { useGizmoPicked } from '../DotGizmo/useGizmoPicked';
import { APP_LAYOUT } from '../pro/appLayout';
import { freeArea } from '../../shell/freeArea'; // the dial stays inside what the toolbars leave free, bottom right unless dragged
import './dial.css';
import '../DotGizmo/dotGizmo.css';
import './dialGizmo.css';

/** Dial 4, 6 and 7 (owner 2026-11-26): the app's gizmo, in place of the Crown. One dial code (dial.ts, copied from
 *  Gizmos/all-gizmos/src/v3/dial.ts) and one connection (dialPort.ts); the three differ only in these looks. */
const LOOKS: Record<DialChoice, Partial<DialOptions>> = {
  dial4: { pillLook: 'tri' },    // triangles and one purple ring
  dial6: { ringLook: 'd1' },     // three colour arcs
  dial7: { ringLook: 'd6' },     // thin colour arcs with X Y Z letters
};

/** Version 2 (owner 2026-11-26, pictures of the dials "designed exactly like this"): the pictures' colours for the move side
 *  (Dial 4 blue, Dial 6 amber, Dial 7 teal); the camera side stays green. Version 1 keeps green camera, purple move. */
const ACCENT: Record<DialSkin, Record<DialChoice, Partial<Record<'view' | 'shape', string>>>> = {
  v1: { dial4: { view: '#5ab56f', shape: '#8f7cf7' }, dial6: { view: '#5ab56f', shape: '#8f7cf7' }, dial7: { view: '#5ab56f', shape: '#8f7cf7' } },
  v2: { dial4: { view: '#5ab56f', shape: '#5d8fdc' }, dial6: { view: '#5ab56f', shape: '#5aa9e6' }, dial7: { view: '#5ab56f', shape: '#4fb3b3' } },
};

const DIAL_NAME: Record<DialChoice, string> = { dial4: 'Dial 4', dial6: 'Dial 6', dial7: 'Dial 7' };

/** Owner 2026-11-26 ("we need to add scale + light mode picker", picked "hold the three dots"): the dial's own fan gives
 *  Small / Medium / Large / Light / Dark, kept in the browser. Sizes in the same proportion as the dial's own sandbox. */
const SCALES: Record<DialScale, number> = { s: 0.81, m: 1, l: 1.25 };
const SCALE_KEY = 'zd.dial.scale';
const LOOK_KEY = 'zd.dial.look';
const stored = (key: string): string | null => { try { return window.localStorage.getItem(key); } catch { return null; } };
const store = (key: string, value: string) => { try { window.localStorage.setItem(key, value); } catch { /* not kept */ } };
const storedScale = (): DialScale => { const v = stored(SCALE_KEY); return v === 's' || v === 'l' ? v : 'm'; };
/** The look picked on the dial; until one is picked the dial follows the app. */
const storedLook = (): 'light' | 'dark' | null => { const v = stored(LOOK_KEY); return v === 'light' || v === 'dark' ? v : null; };

/** The dial's width: its own medium size, smaller on a small window. A phone lays the page out much wider than its screen
 *  (index.html), so there the dial takes just over half of the short side to stay finger sized. Times the picked size and the
 *  layout studio's Gizmo size. */
const dialWidth = (scale: DialScale) => {
  const phone = navigator.maxTouchPoints > 0 && Math.min(window.screen.width, window.screen.height) <= 600;
  const base = phone ? Math.min(window.innerWidth, window.innerHeight) * 0.55 : Math.min(260, window.innerWidth * 0.7, window.innerHeight * 0.45);
  return Math.round(base * SCALES[scale] * (APP_LAYOUT?.gizmoScale ?? 1));
};

/** Settings' App size zooms the whole page on a PC or tablet. */
const appZoom = () => parseFloat(document.documentElement.style.zoom) || 1;

/** The three axis lines through the middle of the picked thing, in the dial's colours (kept from the Crown). */
const AXIS_LINES: { v: [number, number, number]; col: string }[] = [
  { v: [1, 0, 0], col: '#d36b69' }, { v: [0, 1, 0], col: '#5ab56f' }, { v: [0, 0, 1], col: '#6a8bd7' },
];
const AXIS_REACH = 110;

export interface DialGizmoHostProps {
  engine: any | null;
  variant: DialChoice;
  theme: 'light' | 'dark';
  targetScope?: TransformTargetScope;
  hidden?: boolean;
}

export const DialGizmoHost: React.FC<DialGizmoHostProps> = ({ engine, variant, theme, targetScope = 'none', hidden = false }) => {
  const skin = useDialSkin();
  const hostRef = useRef<HTMLDivElement | null>(null);
  const linesRef = useRef<SVGSVGElement | null>(null);
  const dialRef = useRef<Dial | null>(null);
  const scopeRef = useRef(targetScope);
  scopeRef.current = targetScope;
  const hiddenRef = useRef(hidden);
  hiddenRef.current = hidden;
  const themeRef = useRef(theme);
  themeRef.current = theme;
  const picked = useGizmoPicked(engine, targetScope as TransformTargetScope);

  // The dial stays on the page while a menu covers it (only unseen), so its tool and place are not lost.
  useEffect(() => {
    const host = hostRef.current;
    if (!engine || !host) return undefined;
    const port = createDialPort(engine, () => scopeRef.current);
    let scale = storedScale();
    // The dial's layer is zoomed back by the App size, so the dial counts in real screen pixels, as the finger and the
    // toolbars' places are measured (owner 2026-11-29: at 125 % it sat partly off the screen). It still grows with App size.
    const sized = (id: DialScale) => Math.round(dialWidth(id) * appZoom());
    let width = sized(scale);
    let fitted = '';
    const fitHost = () => {
      const e = freeArea(), z = appZoom();
      const inset = `${e.top}px ${e.right}px ${e.bottom}px ${e.left}px`;
      const w = sized(scale);
      if (`${inset} ${z}` === fitted && w === width) return false;
      fitted = `${inset} ${z}`; width = w;
      host.style.setProperty('zoom', z === 1 ? '' : String(1 / z));
      host.style.inset = inset;
      return true;
    };
    fitHost();
    const hooks: DialHooks = {
      ...port.hooks,
      setScale: (id) => { scale = id; store(SCALE_KEY, id); width = sized(id); dialRef.current?.setSize(width); },
      lookChanged: (look) => store(LOOK_KEY, look),
      // owner 2026-11-26: hold the three dots > Dial = a second fan with Dial 4 / 6 / 7 (same choice as Project > Display > Navigator)
      dialChoices: () => (Object.keys(LOOKS) as DialChoice[]).map((id) => ({ id, label: DIAL_NAME[id], on: id === variant })),
      pickDial: (id) => { if (id !== variant && id in LOOKS) window.setTimeout(() => setDotChoice(id as DialChoice), 0); },
    };
    const dial = createDial(host, hooks, {
      set: 'full', look: storedLook() ?? themeRef.current, size: width, scale, keys: 'low', fanLook: 'b', cutFans: ['tool'], faces: ['view', 'shape'],
      // the small dial goes right into the corners (owner 2026-11-29), but not under a toolbar or its tab
      avoid: () => Array.from(document.querySelectorAll<HTMLElement>('.zd-applayout-bar, .zd-applayout-tab, [data-testid="guide-control-bar"]'), (el) => el.getBoundingClientRect()),
      accent: ACCENT[skin][variant],   // owner 2026-11-26: ring green for camera, purple for move, in dark and light (Version 1)
      skin: skin === 'v2' ? 'v2' : undefined, modeCue: true, knobFree: true,   // owner 2026-11-27: icon in the knob (camera vs move); knob never locks to an axis
      ...LOOKS[variant],
    });
    dial.setFace('shape');
    dialRef.current = dial;
    const refit = () => { if (fitHost()) dial.setSize(width); };
    const watch = window.setInterval(refit, 400);
    window.addEventListener('resize', refit);
    // Added after the dial's own listeners, so the last bit of a finger stroke is in before its Undo step closes.
    const down = () => port.press();
    const up = () => port.release();
    host.addEventListener('pointerdown', down, true);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
    return () => {
      window.clearInterval(watch);
      window.removeEventListener('resize', refit);
      host.removeEventListener('pointerdown', down, true);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      port.dispose();
      dial.destroy();
      dialRef.current = null;
    };
  }, [engine, variant, skin]);

  useEffect(() => { dialRef.current?.setLook(storedLook() ?? theme); }, [theme]);

  // While something is picked, its three axis lines run through its middle.
  useEffect(() => {
    const svg = linesRef.current;
    if (!engine || !svg) return undefined;
    const lines = Array.from(svg.querySelectorAll('line')) as SVGLineElement[];
    const grads = Array.from(svg.querySelectorAll('linearGradient')) as SVGLinearGradientElement[];
    const box = new THREE.Box3();
    let raf = 0;
    const draw = () => {
      raf = requestAnimationFrame(draw);
      const scope = scopeRef.current;
      const on = !hiddenRef.current && scope !== 'none' && !engine.getSelectionBox(scope, box).isEmpty();
      svg.style.display = on ? '' : 'none';
      if (!on) return;
      const camera = engine.getCamera() as THREE.Camera;
      const r = (engine.getRenderer().domElement as HTMLCanvasElement).getBoundingClientRect();
      const mid = (engine.getSelectionCenter(scope) as THREE.Vector3).clone();
      const toScreen = (v: THREE.Vector3) => { const q = v.clone().project(camera); return { x: r.left + (q.x + 1) / 2 * r.width, y: r.top + (1 - q.y) / 2 * r.height, front: q.z < 1 }; };
      const a = toScreen(mid);
      AXIS_LINES.forEach((axis, i) => {
        const l = lines[i];
        const b = toScreen(mid.clone().addScaledVector(new THREE.Vector3(...axis.v), 0.5));
        let dx = b.x - a.x, dy = b.y - a.y; const len = Math.hypot(dx, dy);
        if (!a.front || len < 0.5) { l.style.display = 'none'; return; }
        dx /= len; dy /= len;
        for (const el of [l, grads[i]]) {
          el.setAttribute('x1', String(a.x - dx * AXIS_REACH)); el.setAttribute('y1', String(a.y - dy * AXIS_REACH));
          el.setAttribute('x2', String(a.x + dx * AXIS_REACH)); el.setAttribute('y2', String(a.y + dy * AXIS_REACH));
        }
        grads[i].querySelectorAll('stop').forEach((st) => st.setAttribute('stop-color', axis.col));
        l.style.display = '';
      });
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [engine]);

  if (!engine) return null;
  return (
    <>
      <svg ref={linesRef} className="zd-dot-axes" data-testid="dial-axis-lines" style={{ display: 'none' }}>
        <defs>
          {[0, 1, 2].map((i) => (
            <linearGradient key={i} id={`zd-dial-axis-fade-${i}`} gradientUnits="userSpaceOnUse">
              <stop offset="0" stopOpacity={0} /><stop offset="0.5" stopOpacity={0.55} /><stop offset="1" stopOpacity={0} />
            </linearGradient>
          ))}
        </defs>
        {[0, 1, 2].map((i) => <line key={i} strokeWidth={2} strokeLinecap="round" stroke={`url(#zd-dial-axis-fade-${i})`} />)}
      </svg>
      <div ref={hostRef} className="zd-dial-host" data-testid="dial-gizmo" data-dial={variant} data-picked={picked ? 'yes' : 'no'} data-hidden={hidden ? 'yes' : 'no'} />
      {/* Copy / Paste / Delete on the picked thing (kept from the Crown). */}
      {!hidden && <DotPickBar engine={engine} scope={targetScope} shown={picked} />}
    </>
  );
};
