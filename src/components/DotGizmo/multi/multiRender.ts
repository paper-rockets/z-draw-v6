import * as THREE from 'three';
import type { SelectionPose } from '../types';
import { computeHandles, DISC_R, type Handle } from './multiHandles';

/** Drawing of the "Crown & Crescent" gizmo (sandbox tab 20, copied from the owner's page). Solid shapes only.
 *  Owner changes on top of the page: no small inner size wedge, no thin ring around the middle arrows, middle drawn last and
 *  fully solid, turn arrow a tad wider, no tick marks while turning. */
export interface FocusState { zone: string; axisIndex: number | null; sign: number; currentDeg?: number | null }
export interface MultiDrawOptions {
  filterId: string;
  camera: THREE.Camera;
  selection: SelectionPose | null;
  hover: FocusState | null;
  active: FocusState | null;
}

const INK = '#f2ede6';
const f = (n: number) => n.toFixed(2);

function solidArcPath(cx: number, cy: number, r: number, aStart: number, aEnd: number) {
  const x1 = cx + Math.cos(aStart) * r, y1 = cy + Math.sin(aStart) * r;
  const x2 = cx + Math.cos(aEnd) * r, y2 = cy + Math.sin(aEnd) * r;
  const largeArc = Math.abs(aEnd - aStart) > Math.PI ? 1 : 0;
  const sweep = aEnd > aStart ? 1 : 0;
  return `M ${f(x1)} ${f(y1)} A ${f(r)} ${f(r)} 0 ${largeArc} ${sweep} ${f(x2)} ${f(y2)}`;
}

function turnArcWithArrow(cx: number, cy: number, r: number, aStart: number, aEnd: number, color: string, strokeW: number) {
  const dirSign = aEnd > aStart ? 1 : -1;
  const endX = cx + Math.cos(aEnd) * r, endY = cy + Math.sin(aEnd) * r;
  const tangentAngle = aEnd + dirSign * (Math.PI / 2);
  const tipLen = 7.6, halfW = 5.6;
  const tx = endX + Math.cos(tangentAngle) * (tipLen * 0.55), ty = endY + Math.sin(tangentAngle) * (tipLen * 0.55);
  const bx = endX - Math.cos(tangentAngle) * (tipLen * 0.45), by = endY - Math.sin(tangentAngle) * (tipLen * 0.45);
  const nx = Math.cos(tangentAngle + Math.PI / 2) * halfW, ny = Math.sin(tangentAngle + Math.PI / 2) * halfW;
  return `<path d="${solidArcPath(cx, cy, r, aStart, aEnd)}" fill="none" stroke="${color}" stroke-width="${strokeW}" stroke-linecap="round"/>`
    + `<polygon points="${f(tx)},${f(ty)} ${f(bx + nx)},${f(by + ny)} ${f(bx - nx)},${f(by - ny)}" fill="${color}"/>`;
}

/** White ring round the disc being turned plus the angle pill (the tick marks of the page are not drawn). */
function turnFeedback(h: Handle, deg: number | null) {
  const { x, y, angleRad } = h.p;
  const ringR = DISC_R + 4.2;
  let out = `<g pointer-events="none"><circle cx="${f(x)}" cy="${f(y)}" r="${f(ringR)}" fill="none" stroke="${INK}" stroke-width="2.6"/>`;
  if (deg !== null) {
    const label = `${deg >= 0 ? '+' : ''}${Math.round(deg)}°`;
    const a = angleRad - 0.95;
    out += `<g transform="translate(${(x + Math.cos(a) * 44).toFixed(1)} ${(y + Math.sin(a) * 44).toFixed(1)})">`
      + `<rect x="-24" y="-12" width="48" height="24" rx="8" fill="#1b1d21" stroke="#4a4c53" stroke-width="1.4"/>`
      + `<text x="0" y="1" text-anchor="middle" dominant-baseline="central" fill="${INK}" font-size="12" font-weight="700">${label}</text></g>`;
  }
  return `${out}</g>`;
}

function positiveArm(h: Handle, isBack: boolean, focus: FocusState | null, active: FocusState | null) {
  const mine = (s: FocusState | null) => !!s && s.axisIndex === h.i && s.sign === h.sign;
  const focusZone = mine(focus) ? focus!.zone : null;
  const col = h.a.col;
  const { x, y, angleRad, angleDeg, len } = h.p;
  let svg = `<g>`;
  const stemActive = focusZone === 'move' || focusZone === 'disc';
  svg += `<line x1="150" y1="150" x2="${f(x)}" y2="${f(y)}" stroke="${col}" stroke-width="${stemActive ? 3.8 : 3.0}" stroke-linecap="round"/>`;
  // outer solid arrow cap (Move)
  if (len > 0.22) {
    const isMoveFocus = focusZone === 'move' || focusZone === 'disc';
    const outerBase = DISC_R + 2.2, outerLen = isMoveFocus ? 14.5 : 12.2, outerHalfW = isMoveFocus ? 9.5 : 8.2;
    svg += `<g transform="translate(${f(x)} ${f(y)}) rotate(${angleDeg.toFixed(1)})"><polygon points="${f(outerBase + outerLen)},0 ${f(outerBase)},${f(-outerHalfW)} ${f(outerBase)},${f(outerHalfW)}" fill="${col}" stroke="${isMoveFocus ? INK : 'none'}" stroke-width="1.6" stroke-linejoin="round"/></g>`;
  }
  // curved side arrow (Turn)
  if (len > 0.28) {
    const isTurnFocus = focusZone === 'turn';
    svg += turnArcWithArrow(x, y, DISC_R + 6.8, angleRad + 0.55, angleRad + 1.85, isTurnFocus ? INK : col, isTurnFocus ? 4.6 : 3.8);
  }
  // main solid disc with its letter
  const big = focusZone === 'disc' || focusZone === 'move';
  svg += `<circle cx="${f(x)}" cy="${f(y)}" r="${f(big ? DISC_R * 1.05 : DISC_R)}" fill="${col}" stroke="${big ? INK : '#262522'}" stroke-width="${big ? 2.4 : 1.4}"/>`;
  svg += `<text x="${f(x)}" y="${f(y + 0.6)}" text-anchor="middle" dominant-baseline="central" font-size="13.5" font-weight="700" fill="#ffffff" pointer-events="none">${h.a.n}</text>`;
  if (focusZone === 'turn') {
    const deg = active && active.zone === 'turn' && mine(active) && active.currentDeg !== undefined ? (active.currentDeg ?? null) : null;
    svg += turnFeedback(h, deg);
  }
  return `${svg}</g>`;
}

function centerHub(focus: FocusState | null) {
  const isSize = focus?.zone === 'hub-size';
  const isOrbit = focus?.zone === 'hub-orbit';
  let out = `<g class="zd-multi-hub">`;
  out += `<circle cx="150" cy="150" r="18.2" fill="#262522" stroke="${isOrbit ? INK : '#6e6b64'}" stroke-width="${isOrbit ? 2.6 : 1.6}"/>`;
  // the thin inner ring is not drawn (its size area still works); purple only while sizing
  out += `<circle cx="150" cy="150" r="12.2" fill="${isSize ? '#3b3547' : 'none'}" stroke="${isSize ? '#b97cf2' : 'none'}" stroke-width="${isSize ? 2.2 : 0}"/>`;
  const iconCol = isSize ? '#b97cf2' : INK;
  out += `<g stroke="${iconCol}" fill="${iconCol}" stroke-width="1.4" stroke-linecap="round" pointer-events="none">`;
  for (let j = 0; j < 4; j++) {
    out += `<g transform="translate(150 150) rotate(${j * 90})"><line x1="0" y1="0" x2="6.8" y2="0"/><polygon stroke="none" points="8.4,0 5.0,-2.4 5.0,2.4"/></g>`;
  }
  return `${out}</g></g>`;
}

/** Invisible shapes laid over the real handle areas: they are what catches a touch, so the drawing underneath the gizmo stays free. */
function catchers(handles: Handle[], filterId: string) {
  const attr = `data-kind="catch" pointer-events="all" fill="transparent"`;
  // Owner 2026-11-20: the whole round area turns the view while a finger draws (CSS switches it on; first, so handles stay on top).
  let out = `<circle class="zd-orbit-catch" cx="150" cy="150" r="118" data-kind="catch" fill="transparent"/>`;
  out += `<circle cx="150" cy="150" r="21.5" ${attr}/>`;
  for (const h of handles) {
    if (h.sign < 0) { out += `<circle cx="${f(h.p.x)}" cy="${f(h.p.y)}" r="13.5" ${attr}/>`; continue; }
    out += `<circle cx="${f(h.p.x)}" cy="${f(h.p.y)}" r="21.5" ${attr}/>`;
    out += `<g transform="translate(${f(h.p.x)} ${f(h.p.y)}) rotate(${h.p.angleDeg.toFixed(1)})">`;
    if (h.p.len > 0.28) out += `<circle r="34" clip-path="url(#${filterId}-slab)" ${attr}/>`;
    if (h.p.len > 0.22) out += `<rect x="18" y="-13.5" width="21" height="27" ${attr}/>`;
    out += `</g>`;
  }
  return out;
}

export function buildMultiSvg(o: MultiDrawOptions) {
  o.camera.updateMatrixWorld();
  const handles = computeHandles(o.camera, o.selection);
  const sorted = [...handles].sort((a, b) => a.p.depth - b.p.depth);
  const focus = o.active ?? o.hover;
  const shadow = `url(#${o.filterId})`;
  let svg = `<defs><filter id="${o.filterId}" x="-40%" y="-40%" width="180%" height="190%"><feDropShadow dx="0" dy="1.8" stdDeviation="3" flood-color="#000" flood-opacity="0.52"/></filter>`
    + `<clipPath id="${o.filterId}-slab"><rect x="-17" y="-40" width="35" height="80"/></clipPath></defs>`;
  const back = (h: Handle, isBack: boolean) => {
    if (h.sign > 0) return positiveArm(h, isBack, focus, o.active);
    const lit = !o.active && !!focus && focus.axisIndex === h.i && focus.sign === -1;
    const r = lit ? (isBack ? 10.5 : 11) : (isBack ? 6.4 : 7);
    const op = 1;
    let s = `<circle cx="${f(h.p.x)}" cy="${f(h.p.y)}" r="${f(r)}" fill="${h.a.col}" opacity="${op}" stroke="${lit ? INK : 'none'}" stroke-width="1.6"/>`;
    if (lit) s += `<text x="${f(h.p.x)}" y="${f(h.p.y + 0.5)}" text-anchor="middle" dominant-baseline="central" font-size="9.5" font-weight="700" fill="#fff">${h.a.back}</text>`;
    return s;
  };
  svg += `<g class="zd-multi-fade" filter="${shadow}">${sorted.filter((h) => h.p.depth < -0.04).map((h) => back(h, true)).join('')}</g>`;
  svg += `<g class="zd-multi-fade" filter="${shadow}">${sorted.filter((h) => h.p.depth >= -0.04).map((h) => back(h, false)).join('')}</g>`;
  svg += `<g filter="${shadow}">${centerHub(focus)}</g>`;
  svg += catchers(handles, o.filterId);
  return { svg, handles };
}
