/**
 * @fileoverview paperrocketsShapes.js
 * PaperRockets 6 stroke profiles: every stroke is a 4-corner polygon tube,
 * one ring of 4 corners per point, with flat caps at both ends.
 * Implements Bishop parallel-transport frame calculation and custom profile offsets.
 * Ported verbatim from E:\Z Current Projects\Z Draw V4\src\core\paperrockets\paperrocketsShapes.ts
 */

import * as THREE from 'three';

export const ROCKET_CLOSED_DISTANCE = 0.001;

const SLIDER_MIN = 0.0025, SLIDER_MAX = 0.15;     // radius range of the size slider
const MARKER_MIN = 0.0075, MARKER_MAX = 0.3;      // MARKER and RIBBON width range
const WIDE_MIN = 0.3, WIDE_MAX = 2.4, WIDE_THICK = 0.015;
const X_AXIS = new THREE.Vector3(1, 0, 0);
const ZERO = new THREE.Vector3();

const getVec = (p) => (p && p.position ? p.position : p) || ZERO;
const getNorm = (p) => (p && p.normal ? p.normal : p) || ZERO;

export const isClosedLoop = (pts) =>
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
function tangentAt(pts, i, closed, out) {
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
export const pointyRadius = (i, n, r) => (-4 * r * i * (i - (n - 1))) / (n - 1) ** 2;

function flatStripSize(radius, min, max) {
  const o = (radius - SLIDER_MIN) / (SLIDER_MAX - SLIDER_MIN);
  const width = min + (max - min) * o;
  const thick = parseFloat((0.0025 + 0.0125 * o).toFixed(6));
  return { width, thick, flat: Math.sqrt(Math.max(0, width * width - thick * thick)) };
}

function rgbToHsv(r, g, b) {
  const R = r / 255, G = g / 255, B = b / 255;
  const max = Math.max(R, G, B), min = Math.min(R, G, B), d = max - min;
  let h = 0;
  if (d > 0) {
    if (max === R) h = 60 * (((G - B) / d) % 6);
    else if (max === R) h = 60 * ((B - R) / d + 2);
    else h = 60 * ((R - G) / d + 4);
  }
  if (h < 0) h += 360;
  return { h, s: max === 0 ? 0 : d / max, v: max };
}

function hsvToRgb(h, s, v) {
  const c = v * s, x = c * (1 - Math.abs(((h / 60) % 2) - 1)), m = v - c;
  const [r, g, b] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
  return [(r + m) * 255, (g + m) * 255, (b + m) * 255];
}

// RIBBON colour: hue turned by pressure (a full pressure turns it all the way round).
export function ribbonHue(rgb, pressure) {
  const hsv = rgbToHsv(rgb[0], rgb[1], rgb[2]);
  return hsvToRgb((hsv.h + pressure * 360) % 360, hsv.s, hsv.v);
}

// Caps: fan of 2 triangles at each end. Sides: 2 triangles per ring edge between neighbouring rings.
export function rocketIndices(pointCount) {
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

export function buildRocketData(s) {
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

  const n0 = s.normals && s.normals.length > 0 ? getNorm(s.normals[0]) : null;
  if (n0 && n0.lengthSq() > 1e-6) _up.copy(n0);
  else _up.set(0, 1, 0);

  let minX = Infinity, minY = Infinity, minZ = Infinity;
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
  let along = 0;

  for (let i = 0; i < n; i++) {
    const curPt = getVec(pts[i]);
    if (i > 0) along += curPt.distanceTo(getVec(pts[i - 1]));

    tangentAt(pts, i, closed, _scratchT);

    const ptObj = pts[i];
    const pr = ptObj && typeof ptObj.pressure === 'number'
      ? ptObj.pressure
      : (s.pressures && s.pressures.length > 0 ? (s.pressures[i] ?? 1) : 1);

    if (isDiamond) {
      _scratchSide.crossVectors(_scratchT, _up);
      if (_scratchSide.lengthSq() < 1e-8) _scratchSide.crossVectors(_scratchT, X_AXIS);
      _up.crossVectors(_scratchSide, _scratchT).normalize();

      const r = isPointy && (!s.pressures || s.pressures.length === 0) ? pointyRadius(i, n, radius) : radius;
      const rFinal = r * pr;

      for (let k = 0; k < 4; k++) {
        _scratchD.copy(_up).applyAxisAngle(_scratchT, (Math.PI * 2 * k) / 4).multiplyScalar(rFinal);
        if (k === 0) { _c0.addVectors(curPt, _scratchD); _f0.copy(_up).applyAxisAngle(_scratchT, Math.PI / 4).normalize(); }
        else if (k === 1) { _c1.addVectors(curPt, _scratchD); _f1.copy(_up).applyAxisAngle(_scratchT, Math.PI / 4 + (Math.PI * 2) / 4).normalize(); }
        else if (k === 2) { _c2.addVectors(curPt, _scratchD); _f2.copy(_up).applyAxisAngle(_scratchT, Math.PI / 4 + (Math.PI * 4) / 4).normalize(); }
        else { _c3.addVectors(curPt, _scratchD); _f3.copy(_up).applyAxisAngle(_scratchT, Math.PI / 4 + (Math.PI * 6) / 4).normalize(); }
      }
    } else {
      if (!s.normals || s.normals.length <= 1) {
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
      const l = ratio * pBox;
      const dist = boxRadius * (Math.sqrt(l * l + 1) / Math.sqrt(ratio * ratio + 1));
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

    const baseV = i * 4;
    const base3 = baseV * 3;
    const base4 = baseV * 4;

    const baseColor = s.rgba || [255, 255, 255, 1];
    let rgb = [baseColor[0], baseColor[1], baseColor[2]];
    if (s.shape === 'RIBBON' && pr !== 1) {
      rgb = ribbonHue(rgb, pr);
    }
    const aByte = Math.round((baseColor[3] ?? 1) * 255);

    for (let k = 0; k < 4; k++) {
      const v = baseV + k;
      const v3 = v * 3;
      const v4 = v * 4;
      const ck = k === 0 ? _c0 : k === 1 ? _c1 : k === 2 ? _c2 : _c3;
      const fk = k === 0 ? _f0 : k === 1 ? _f1 : k === 2 ? _f2 : _f3;

      positions[v3] = ck.x;
      positions[v3 + 1] = ck.y;
      positions[v3 + 2] = ck.z;

      normals[v3] = fk.x;
      normals[v3 + 1] = fk.y;
      normals[v3 + 2] = fk.z;

      normalUp[v3] = _up.x;
      normalUp[v3 + 1] = _up.y;
      normalUp[v3 + 2] = _up.z;

      normalSide[v3] = _scratchSide.x;
      normalSide[v3 + 1] = _scratchSide.y;
      normalSide[v3 + 2] = _scratchSide.z;

      colors[v4] = rgb[0];
      colors[v4 + 1] = rgb[1];
      colors[v4 + 2] = rgb[2];
      colors[v4 + 3] = aByte;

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

export function buildPaperRocketsGeometry(geom, points, settings = {}) {
  const shape = settings.shape || 'RIBBON';
  if (!points || points.length < 2) {
    geom.setDrawRange(0, 0);
    return geom;
  }
  const colorHex = settings.color || '#14b8a6';
  _scratchColor.set(colorHex);
  const rgba = [
    Math.round(_scratchColor.r * 255),
    Math.round(_scratchColor.g * 255),
    Math.round(_scratchColor.b * 255),
    settings.opacity ?? 1
  ];

  const data = buildRocketData({
    shape,
    size: settings.size || 0.12,
    points,
    normals: points,
    pressures: [],
    rgba,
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
  geom.boundingSphere = data.boundingBox.getBoundingSphere(geom.boundingSphere ?? new THREE.Sphere());
  return geom;
}
