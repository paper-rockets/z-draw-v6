// PaperRockets 6 stroke profiles: every stroke is a 4-corner polygon tube,
// one ring of 4 corners per point, with flat caps at both ends.
// Implements Bishop parallel-transport frame calculation and custom profile offsets.
// Fully optimized for zero heap vector allocations on massive models.
import * as THREE from 'three';
import type { BrushSettings, StrokePoint } from '../../types';

export type RocketShapeName = 'POINTY' | 'RECT' | 'CUBE' | 'MARKER' | 'WIDEBRUSH' | 'RIBBON';

export const ROCKET_CLOSED_DISTANCE = 0.001;

const SLIDER_MIN = 0.0025, SLIDER_MAX = 0.15;     // radius range of the size slider
const MARKER_MIN = 0.0075, MARKER_MAX = 0.3;      // MARKER and RIBBON width range
const WIDE_MIN = 0.3, WIDE_MAX = 2.4, WIDE_THICK = 0.015;
const X_AXIS = new THREE.Vector3(1, 0, 0);
const Y_AXIS = new THREE.Vector3(0, 1, 0);

/** Brush editor (owner 2026-11-21): tip shape, how wide the line is against how thick (1 = as the brush was made). */
export function tipStretchOf(settings: BrushSettings): number {
  return Math.max(0.25, Math.min(4, settings.brushTipStretch ?? 1));
}
const ZERO = new THREE.Vector3();

export interface RocketStrokeInput {
  shape: RocketShapeName;
  size: number;                     // stroke size; half of it is the radius
  points: (THREE.Vector3 | StrokePoint)[];
  normals: (THREE.Vector3 | StrokePoint)[];         // saved facing, one per point
  pressures: number[];              // empty when the stroke has no pen pressure
  rgba: [number, number, number, number]; // r,g,b 0-255, alpha 0-1
  /** Brush editor (owner 2026-11-21): width at each point (taper), 1 = full. Unset = full everywhere. */
  widthScale?: number[];
  /** Brush editor (owner 2026-11-21): tip width against thickness, 1 = as the shape was made. */
  stretch?: number;
}

export interface RocketGeometryData {
  positions: Float32Array;          // 4 corners per point
  normals: Float32Array;            // corner facing
  colors: Uint8Array;               // RGBA 0-255 per corner
  normalUp: Float32Array;           // for cut-face lighting
  normalSide: Float32Array;
  upDown: Uint8Array;               // 0 for corners 0-1, 1 for corners 2-3
  uvs: Float32Array;
  indices: Uint32Array;
  boundingBox: THREE.Box3;
}

const getVec = (p: any): THREE.Vector3 => (p && p.position ? p.position : p) || ZERO;
const getNorm = (p: any): THREE.Vector3 => (p && p.normal ? p.normal : p) || ZERO;

export const isClosedLoop = (pts: (THREE.Vector3 | StrokePoint)[]) =>
  pts.length >= 2 && getVec(pts[0]).distanceTo(getVec(pts[pts.length - 1])) <= ROCKET_CLOSED_DISTANCE;

const _tBack = new THREE.Vector3();
const _tFwd = new THREE.Vector3();
const _scratchSide = new THREE.Vector3();
const _scratchT = new THREE.Vector3();
const _scratchD = new THREE.Vector3();
const _scratchFlatUp = new THREE.Vector3();
const _up = new THREE.Vector3();

const _c0 = new THREE.Vector3();
const _c1 = new THREE.Vector3();
const _c2 = new THREE.Vector3();
const _c3 = new THREE.Vector3();
const _f0 = new THREE.Vector3();
const _f1 = new THREE.Vector3();
const _f2 = new THREE.Vector3();
const _f3 = new THREE.Vector3();
const _scratchColor = new THREE.Color();

// Direction of travel at point i: average of the two neighbouring segment directions.
function tangentAt(pts: (THREE.Vector3 | StrokePoint)[], i: number, closed: boolean, out: THREE.Vector3) {
  const n = pts.length;
  const p0 = getVec(pts[0]);
  const pi = getVec(pts[i]);
  if (i === 0) {
    if (closed) {
      _tBack.subVectors(p0, getVec(pts[n >= 2 ? n - 2 : n - 1])).normalize();
      _tFwd.subVectors(getVec(pts[1]), p0).normalize();
      return out.addVectors(_tFwd, _tBack).normalize();
    }
    return out.subVectors(getVec(pts[1]), p0).normalize();
  }
  if (i === n - 1) {
    if (closed) {
      _tBack.subVectors(pi, getVec(pts[i - 1])).normalize();
      _tFwd.subVectors(p0, pi).normalize();
      return out.addVectors(_tFwd, _tBack).normalize();
    }
    return out.subVectors(pi, getVec(pts[i - 1])).normalize();
  }
  _tBack.subVectors(pi, getVec(pts[i - 1])).normalize();
  _tFwd.subVectors(getVec(pts[i + 1]), pi).normalize();
  return out.addVectors(_tFwd, _tBack).normalize();
}

// Width of a POINTY line: 0 at both ends, full radius in the middle.
export const pointyRadius = (i: number, n: number, r: number) => (-4 * r * i * (i - (n - 1))) / (n - 1) ** 2;

function flatStripSize(radius: number, min: number, max: number) {
  const o = (radius - SLIDER_MIN) / (SLIDER_MAX - SLIDER_MIN);
  const width = min + (max - min) * o;
  const thick = parseFloat((0.0025 + 0.0125 * o).toFixed(6));
  return { width, thick, flat: Math.sqrt(Math.max(0, width * width - thick * thick)) };
}

/**
 * How wide a stroke of this shape looks across the surface for a stroke size (no pen pressure).
 * Same maths as buildRocketData; the size bar uses it so one bar number gives one line width.
 */
export function rocketFullWidth(shape: RocketShapeName, size: number): number {
  if (shape === 'POINTY' || shape === 'RECT') return size;
  const radius = Math.max(SLIDER_MIN, Math.min(SLIDER_MAX, size / 2));
  let boxRadius = radius;
  let ratio = 1;
  if (shape === 'MARKER') {
    const m = flatStripSize(radius, MARKER_MIN, MARKER_MAX);
    boxRadius = m.width;
    ratio = m.flat / m.thick;
  } else if (shape === 'RIBBON') {
    const m = flatStripSize(radius, MARKER_MIN, MARKER_MAX);
    boxRadius = m.width;
    ratio = m.thick / Math.max(m.flat, 1e-9);
  } else if (shape === 'WIDEBRUSH') {
    const o = (radius - SLIDER_MIN) / (SLIDER_MAX - SLIDER_MIN);
    const width = WIDE_MIN + (WIDE_MAX - WIDE_MIN) * o;
    boxRadius = width;
    ratio = Math.sqrt(Math.max(0, width * width - WIDE_THICK * WIDE_THICK)) / WIDE_THICK;
  }
  // The Colour ribbon stands on its edge, so it shows about one strip width (measured on screen).
  if (shape === 'RIBBON') return 1.1 * boxRadius;
  const ang = Math.atan(ratio);
  return 2 * boxRadius * Math.max(Math.sin(ang), Math.cos(ang));
}

function rgbToHsv(r: number, g: number, b: number) {
  const R = r / 255, G = g / 255, B = b / 255;
  const max = Math.max(R, G, B), min = Math.min(R, G, B), d = max - min;
  let h = 0;
  if (d > 0) {
    if (max === R) h = 60 * (((G - B) / d) % 6);
    else if (max === G) h = 60 * ((B - R) / d + 2);
    else h = 60 * ((R - G) / d + 4);
  }
  if (h < 0) h += 360;
  return { h, s: max === 0 ? 0 : d / max, v: max };
}

function hsvToRgb(h: number, s: number, v: number): [number, number, number] {
  const c = v * s, x = c * (1 - Math.abs(((h / 60) % 2) - 1)), m = v - c;
  const [r, g, b] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
  return [(r + m) * 255, (g + m) * 255, (b + m) * 255];
}

// RIBBON colour: hue turned by pressure (a full pressure turns it all the way round).
export function ribbonHue(rgb: [number, number, number], pressure: number): [number, number, number] {
  const hsv = rgbToHsv(rgb[0], rgb[1], rgb[2]);
  return hsvToRgb((hsv.h + pressure * 360) % 360, hsv.s, hsv.v);
}

// Caps: fan of 2 triangles at each end. Sides: 2 triangles per ring edge between neighbouring rings.
export function rocketIndices(pointCount: number): Uint32Array {
  if (pointCount < 2) return new Uint32Array(0);
  const total = 12 + (pointCount - 1) * 24;
  const indices = new Uint32Array(total);
  let idx = 0;
  indices[idx++] = 0; indices[idx++] = 2; indices[idx++] = 1;
  indices[idx++] = 0; indices[idx++] = 3; indices[idx++] = 2;
  for (let ring = 0; ring < pointCount - 1; ring++) {
    const base = ring * 4;
    for (let a = 0; a < 4; a++) {
      const b = (a + 1) % 4;
      indices[idx++] = base + a;
      indices[idx++] = base + b;
      indices[idx++] = base + 4 + a;
      indices[idx++] = base + b;
      indices[idx++] = base + 4 + b;
      indices[idx++] = base + 4 + a;
    }
  }
  const last = (pointCount - 1) * 4;
  indices[idx++] = last; indices[idx++] = last + 1; indices[idx++] = last + 2;
  indices[idx++] = last; indices[idx++] = last + 2; indices[idx++] = last + 3;
  return indices;
}

export function buildRocketData(s: RocketStrokeInput): RocketGeometryData {
  const pts = s.points;
  const n = pts.length;
  const vCount = n * 4;
  const positions = new Float32Array(vCount * 3);
  const normals = new Float32Array(vCount * 3);
  const normalUp = new Float32Array(vCount * 3);
  const normalSide = new Float32Array(vCount * 3);
  const colors = new Uint8Array(vCount * 4);
  const upDown = new Uint8Array(vCount);
  const uvs = new Float32Array(vCount * 2);

  const radius = s.size / 2;
  const isRect = s.shape === 'RECT';
  const isPointy = s.shape === 'POINTY';
  const isDiamond = isRect || isPointy;

  let boxRadius = radius;
  let ratio = 1;
  let usePressuresForBox = false;

  if (!isDiamond) {
    if (s.shape === 'CUBE') {
      ratio = 1;
      usePressuresForBox = true;
    } else if (s.shape === 'MARKER') {
      const m = flatStripSize(radius, MARKER_MIN, MARKER_MAX);
      boxRadius = m.width;
      ratio = m.flat / m.thick;
    } else if (s.shape === 'RIBBON') {
      const m = flatStripSize(radius, MARKER_MIN, MARKER_MAX);
      boxRadius = m.width;
      ratio = m.thick / Math.max(m.flat, 1e-9);
    } else if (s.shape === 'WIDEBRUSH') {
      const o = (radius - SLIDER_MIN) / (SLIDER_MAX - SLIDER_MIN);
      const width = WIDE_MIN + (WIDE_MAX - WIDE_MIN) * o;
      boxRadius = width;
      ratio = Math.sqrt(Math.max(0, width * width - WIDE_THICK * WIDE_THICK)) / WIDE_THICK;
      usePressuresForBox = true;
    }
  }

  const p0 = getVec(pts[0]);
  const pn = getVec(pts[n - 1]);
  const closed = n >= 2 && p0.distanceTo(pn) <= ROCKET_CLOSED_DISTANCE;

  const n0 = s.normals.length > 0 ? getNorm(s.normals[0]) : null;
  if (n0 && n0.lengthSq() > 1e-6) _up.copy(n0);
  else _up.set(0, 1, 0);

  let minX = Infinity, minY = Infinity, minZ = Infinity;
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
  let along = 0;

  for (let i = 0; i < n; i++) {
    const curPt = getVec(pts[i]);
    if (i > 0) along += curPt.distanceTo(getVec(pts[i - 1]));

    tangentAt(pts, i, closed, _scratchT);

    const ptObj = pts[i] as any;
    const pr = ptObj && typeof ptObj.pressure === 'number'
      ? ptObj.pressure
      : (s.pressures.length > 0 ? (s.pressures[i] ?? 1) : 1);

    const ws = s.widthScale ? (s.widthScale[i] ?? 1) : 1;
    const stretch = s.stretch ?? 1;
    if (isDiamond) {
      _scratchSide.crossVectors(_scratchT, _up);
      if (_scratchSide.lengthSq() < 1e-8) _scratchSide.crossVectors(_scratchT, X_AXIS);
      _up.crossVectors(_scratchSide, _scratchT).normalize();

      const r = isPointy && s.pressures.length === 0 ? pointyRadius(i, n, radius) : radius;
      const rFinal = r * pr * ws;

      for (let k = 0; k < 4; k++) {
        _scratchD.copy(_up).applyAxisAngle(_scratchT, (Math.PI * 2 * k) / 4).multiplyScalar(k % 2 === 1 ? rFinal * stretch : rFinal);
        if (k === 0) { _c0.addVectors(curPt, _scratchD); _f0.copy(_up).applyAxisAngle(_scratchT, Math.PI / 4).normalize(); }
        else if (k === 1) { _c1.addVectors(curPt, _scratchD); _f1.copy(_up).applyAxisAngle(_scratchT, Math.PI / 4 + (Math.PI * 2) / 4).normalize(); }
        else if (k === 2) { _c2.addVectors(curPt, _scratchD); _f2.copy(_up).applyAxisAngle(_scratchT, Math.PI / 4 + (Math.PI * 4) / 4).normalize(); }
        else { _c3.addVectors(curPt, _scratchD); _f3.copy(_up).applyAxisAngle(_scratchT, Math.PI / 4 + (Math.PI * 6) / 4).normalize(); }
      }
    } else {
      if (s.normals.length <= 1) {
        _scratchSide.crossVectors(_scratchT, _up);
        if (_scratchSide.lengthSq() < 1e-8) _scratchSide.crossVectors(_scratchT, X_AXIS);
        _up.crossVectors(_scratchSide, _scratchT).normalize();
      } else if (s.normals.length === n) {
        _up.copy(getNorm(s.normals[i]));
      } else {
        const a = Math.floor(i / 3), m = i % 3;
        const na = getNorm(s.normals[Math.min(a, s.normals.length - 1)]);
        const nb = getNorm(s.normals[Math.min(a + 1, s.normals.length - 1)]);
        if (m === 0) _up.copy(na); else _up.lerpVectors(na, nb, m / 3);
      }
      _up.normalize();

      const pBox = usePressuresForBox ? pr : 1;
      const l = ratio * pBox * stretch;
      const dist = ws * boxRadius * (Math.sqrt(l * l + 1) / Math.sqrt(ratio * ratio + 1));
      const ang = Math.atan(l);
      _scratchFlatUp.copy(_scratchT).cross(_up).cross(_scratchT).normalize();

      for (let k = 0; k < 4; k++) {
        const sign = k % 2 === 0 ? -1 : 1;
        _scratchD.copy(_scratchFlatUp).applyAxisAngle(_scratchT, sign * ang + (k > 1 ? Math.PI : 0)).multiplyScalar(dist);
        if (k === 0) { _c0.addVectors(curPt, _scratchD); _f0.copy(_up).normalize(); }
        else if (k === 1) { _c1.addVectors(curPt, _scratchD); _f1.copy(_up).applyAxisAngle(_scratchT, (Math.PI * 2) / 4).normalize(); }
        else if (k === 2) { _c2.addVectors(curPt, _scratchD); _f2.copy(_up).applyAxisAngle(_scratchT, (Math.PI * 4) / 4).normalize(); }
        else { _c3.addVectors(curPt, _scratchD); _f3.copy(_up).applyAxisAngle(_scratchT, (Math.PI * 6) / 4).normalize(); }
      }
    }

    let rCol = s.rgba[0], gCol = s.rgba[1], bCol = s.rgba[2];
    if (s.shape === 'RIBBON') {
      const hsv = rgbToHsv(rCol, gCol, bCol);
      const rgb = hsvToRgb((hsv.h + pr * 360) % 360, hsv.s, hsv.v);
      rCol = rgb[0]; gCol = rgb[1]; bCol = rgb[2];
    }
    const alphaVal = s.shape === 'MARKER' ? s.rgba[3] * pr : s.rgba[3];
    const aCol = Math.round(alphaVal * 255);

    for (let k = 0; k < 4; k++) {
      const v = i * 4 + k;
      const v3 = v * 3;
      const ck = k === 0 ? _c0 : k === 1 ? _c1 : k === 2 ? _c2 : _c3;
      const fk = k === 0 ? _f0 : k === 1 ? _f1 : k === 2 ? _f2 : _f3;
      const fu = k < 2 ? _f0 : _f2;
      const fs = (k === 0 || k === 3) ? _f3 : _f1;

      positions[v3] = ck.x;
      positions[v3 + 1] = ck.y;
      positions[v3 + 2] = ck.z;

      normals[v3] = fk.x;
      normals[v3 + 1] = fk.y;
      normals[v3 + 2] = fk.z;

      normalUp[v3] = fu.x;
      normalUp[v3 + 1] = fu.y;
      normalUp[v3 + 2] = fu.z;

      normalSide[v3] = fs.x;
      normalSide[v3 + 1] = fs.y;
      normalSide[v3 + 2] = fs.z;

      const v4 = v * 4;
      colors[v4] = rCol;
      colors[v4 + 1] = gCol;
      colors[v4 + 2] = bCol;
      colors[v4 + 3] = aCol;

      upDown[v] = k < 2 ? 0 : 1;

      const v2 = v * 2;
      uvs[v2] = along;
      uvs[v2 + 1] = k / 3;

      if (ck.x < minX) minX = ck.x; if (ck.x > maxX) maxX = ck.x;
      if (ck.y < minY) minY = ck.y; if (ck.y > maxY) maxY = ck.y;
      if (ck.z < minZ) minZ = ck.z; if (ck.z > maxZ) maxZ = ck.z;
    }
  }

  if (closed && n >= 2) {
    const lastBase = (n - 1) * 4 * 3;
    for (let k = 0; k < 4; k++) {
      const src = k * 3;
      const dst = lastBase + k * 3;
      positions[dst] = positions[src];
      positions[dst + 1] = positions[src + 1];
      positions[dst + 2] = positions[src + 2];
    }
  }

  const bbox = new THREE.Box3(
    new THREE.Vector3(minX === Infinity ? 0 : minX, minY === Infinity ? 0 : minY, minZ === Infinity ? 0 : minZ),
    new THREE.Vector3(maxX === -Infinity ? 0 : maxX, maxY === -Infinity ? 0 : maxY, maxZ === -Infinity ? 0 : maxZ)
  );

  return {
    positions,
    normals,
    colors,
    normalUp,
    normalSide,
    upDown,
    uvs,
    indices: rocketIndices(n),
    boundingBox: bbox
  };
}

function rgbaFromSettings(settings: BrushSettings): [number, number, number, number] {
  _scratchColor.set(settings.solidColor || settings.color);
  return [Math.round(_scratchColor.r * 255), Math.round(_scratchColor.g * 255), Math.round(_scratchColor.b * 255), settings.opacity ?? 1];
}

const PAPERROCKETS_PATTERNS = new Set(['dot', 'line', 'cross', 'terrazzo', 'stipple']);

/**
 * The PaperRockets shape a stroke is built with, or null for app geometry.
 * App brushes drawn with the PaperRockets shader (Anime Toon, the pattern brushes)
 * need its geometry too: the shader reads color/normalUp/normalSide/upDown and is one-sided.
 */
export function paperrocketsShapeFor(settings: BrushSettings): NonNullable<BrushSettings['rocketShape']> | null {
  // A shader, matcap or glow look needs rounded surface angles to show its colours; the flat Paper Rockets
  // ribbon has almost none, so those looks are built with the round stroke shape instead.
  if (settings.materialType === 'animated_fx' || settings.materialType === 'matcap' || settings.materialType === 'glow') return null;
  if (settings.rocketShape) return settings.rocketShape;
  if (settings.brushPresetId === 'paperrockets_anime_toon') return 'RECT';
  if (settings.patternType && PAPERROCKETS_PATTERNS.has(settings.patternType)) return 'RECT';
  return null;
}

/**
 * Brush editor (owner 2026-11-21): taper and wobble for tip-shape lines, the same rules as the other lines
 * (conformalBeadGenerator): start / end taper as a share of the line, wobble as a sideways wave along it.
 * Lines without these settings come back unchanged.
 */
function shapeRocketPoints(points: StrokePoint[], settings: BrushSettings): { points: StrokePoint[]; widthScale?: number[] } {
  const end = Math.max(0, Math.min(0.35, settings.brushEndTaper ?? 0));
  const start = settings.brushStartTaper === undefined ? end : Math.max(0, Math.min(0.35, settings.brushStartTaper));
  const wobble = settings.jitterStrength ?? (settings.spatialJitterEnabled ? 0.25 : 0);
  if (start <= 0 && end <= 0 && wobble <= 0.001) return { points };
  const along: number[] = [0];
  for (let i = 1; i < points.length; i++) along.push(along[i - 1] + points[i].position.distanceTo(points[i - 1].position));
  const total = along[along.length - 1] || 1;
  const one = (distance: number, length: number) =>
    length > 0 && distance < length ? Math.max(0.08, Math.sin((distance / length) * Math.PI * 0.5)) : 1;
  const widthScale = points.map((_, i) => Math.min(one(along[i] / total, start), one(1 - along[i] / total, end)));
  if (wobble <= 0.001) return { points, widthScale };
  const freq = settings.jitterFrequency ?? 8;
  const tangent = new THREE.Vector3();
  const side = new THREE.Vector3();
  const shaped = points.map((p, i) => {
    const a = points[Math.max(0, i - 1)].position;
    const b = points[Math.min(points.length - 1, i + 1)].position;
    tangent.subVectors(b, a);
    const n = p.normal && p.normal.lengthSq() > 1e-8 ? p.normal : Y_AXIS;
    side.crossVectors(tangent, n);
    if (side.lengthSq() < 1e-12) return p;
    side.normalize();
    const phase = along[i] * freq;
    const offset = Math.cos(phase * 19.1 + Math.sin(phase * 11.3)) * wobble * settings.size * 0.5 * widthScale[i];
    return { ...p, position: p.position.clone().addScaledVector(side, offset) };
  });
  return { points: shaped, widthScale };
}

// Fills a stroke geometry the PaperRockets way (used by ConformalBeadGenerator).
export function buildPaperRocketsGeometry(geom: THREE.BufferGeometry, points: StrokePoint[], settings: BrushSettings): THREE.BufferGeometry {
  const shape = paperrocketsShapeFor(settings);
  if (points.length < 2 || !shape) {
    geom.setDrawRange(0, 0);
    return geom;
  }
  const shaped = shapeRocketPoints(points, settings);
  const data = buildRocketData({
    shape,
    size: settings.size,
    points: shaped.points,
    normals: shaped.points,
    pressures: [],
    rgba: rgbaFromSettings(settings),
    widthScale: shaped.widthScale,
    stretch: tipStretchOf(settings),
  });
  geom.setAttribute('position', new THREE.BufferAttribute(data.positions, 3));
  geom.setAttribute('normal', new THREE.BufferAttribute(data.normals, 3));
  geom.setAttribute('uv', new THREE.BufferAttribute(data.uvs, 2));
  geom.setAttribute('color', new THREE.BufferAttribute(data.colors, 4, true));
  geom.setAttribute('normalUp', new THREE.BufferAttribute(data.normalUp, 3));
  geom.setAttribute('normalSide', new THREE.BufferAttribute(data.normalSide, 3));
  geom.setAttribute('upDown', new THREE.BufferAttribute(data.upDown, 1));
  geom.setIndex(new THREE.BufferAttribute(data.indices, 1));
  geom.setDrawRange(0, data.indices.length);
  geom.boundingBox = data.boundingBox;
  // The geometry is refilled while drawing; keep the culling sphere in step with the box,
  // otherwise three.js keeps the tiny first-points sphere and hides the whole stroke.
  geom.boundingSphere = data.boundingBox.getBoundingSphere(geom.boundingSphere ?? new THREE.Sphere());
  return geom;
}
