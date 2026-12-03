import * as THREE from 'three';
import { StrokePoint } from '../types';

const _a = new THREE.Vector3();

function lerpPoint(a: StrokePoint, b: StrokePoint, t: number): StrokePoint {
  const out: StrokePoint = {
    ...a,
    position: a.position.clone().lerp(b.position, t),
    normal: a.normal.clone().lerp(b.normal, t),
    surfaceOffset: a.surfaceOffset + (b.surfaceOffset - a.surfaceOffset) * t,
    pressure: a.pressure + (b.pressure - a.pressure) * t,
    time: a.time + (b.time - a.time) * t,
  };
  if (out.normal.lengthSq() < 1e-8) out.normal.copy(a.normal);
  else out.normal.normalize();
  if (a.tangent && b.tangent) {
    out.tangent = a.tangent.clone().lerp(b.tangent, t);
    if (out.tangent.lengthSq() < 1e-8) out.tangent.copy(a.tangent);
    else out.tangent.normalize();
  } else if (a.tangent) out.tangent = a.tangent.clone();
  if (a.binormal) out.binormal = a.binormal.clone();
  if (a.uv && b.uv) out.uv = a.uv.clone().lerp(b.uv, t);
  else if (a.uv) out.uv = a.uv.clone();
  if (a.colorLinear && b.colorLinear) {
    out.colorLinear = [
      a.colorLinear[0] + (b.colorLinear[0] - a.colorLinear[0]) * t,
      a.colorLinear[1] + (b.colorLinear[1] - a.colorLinear[1]) * t,
      a.colorLinear[2] + (b.colorLinear[2] - a.colorLinear[2]) * t,
    ];
  }
  return out;
}

function clonePoint(p: StrokePoint): StrokePoint {
  return {
    ...p,
    position: p.position.clone(),
    normal: p.normal.clone(),
    tangent: p.tangent?.clone(),
    binormal: p.binormal?.clone(),
    jitter: p.jitter?.clone(),
    uv: p.uv?.clone(),
    colorLinear: p.colorLinear ? [...p.colorLinear] : undefined,
  };
}

/**
 * Rubs out the part of a line near a ray. Returns null when the line is not touched, otherwise the
 * pieces that are left (each at least 2 points; fresh copies, the input is not changed).
 * Long gaps between points are filled in near the pen first, so a quick sweep cannot jump over
 * a sparse line.
 */
export function cutPointsByRay(points: StrokePoint[], ray: THREE.Ray, radius: number): StrokePoint[][] | null {
  if (points.length === 0 || !(radius > 0)) return null;
  const r2 = radius * radius;
  const near2 = (radius * 2) * (radius * 2);

  let touched = false;
  if (points.length === 1) {
    touched = ray.distanceSqToPoint(points[0].position) <= r2;
  } else {
    for (let i = 0; i < points.length - 1; i++) {
      if (ray.distanceSqToSegment(points[i].position, points[i + 1].position) <= r2) {
        touched = true;
        break;
      }
    }
  }
  if (!touched) return null;

  // Fill in points along segments that pass near the pen.
  const step = Math.max(radius * 0.6, 1e-4);
  const dense: StrokePoint[] = [];
  for (let i = 0; i < points.length; i++) {
    dense.push(points[i]);
    if (i === points.length - 1) break;
    const a = points[i];
    const b = points[i + 1];
    const len = _a.copy(a.position).distanceTo(b.position);
    if (len > step && ray.distanceSqToSegment(a.position, b.position) <= near2) {
      const n = Math.min(400, Math.ceil(len / step));
      for (let k = 1; k < n; k++) dense.push(lerpPoint(a, b, k / n));
    }
  }

  const pieces: StrokePoint[][] = [];
  let run: StrokePoint[] = [];
  const flush = () => {
    if (run.length >= 2) pieces.push(run);
    run = [];
  };
  for (let i = 0; i < dense.length; i++) {
    const p = dense[i];
    const inside = ray.distanceSqToPoint(p.position) <= r2;
    const previous = dense[i - 1];
    if (previous) {
      const previousInside = ray.distanceSqToPoint(previous.position) <= r2;
      if (inside !== previousInside) {
        // Preserve the exact edge of the cut, even for a sparse two-point line.
        // Dropping a one-point outside tail used to remove the entire tail.
        let low = 0, high = 1;
        for (let step = 0; step < 18; step++) {
          const middle = (low + high) * 0.5;
          _a.copy(previous.position).lerp(p.position, middle);
          if ((ray.distanceSqToPoint(_a) <= r2) === previousInside) low = middle;
          else high = middle;
        }
        run.push(lerpPoint(previous, p, (low + high) * 0.5));
        if (inside) flush();
      }
    }
    if (!inside) run.push(clonePoint(p));
    else flush();
  }
  flush();
  return pieces;
}
