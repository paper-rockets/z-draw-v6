// Brush Studio brushes (owner 2026-11-22: 'I want to add all of these brushes plus ours', the 22 brushes of the owner's
// brush lab demo, audit-feedback/menu-overhaul/capture-brush-studio/phone/lab/index.html, function makeStroke).
// The lab drew each line as several three.js objects (meshes, point sprites, line segments, instanced leaves). The app keeps
// one mesh per line (undo, rubbing out, picking, saving and batching all expect that), so every kind is built here into ONE
// indexed geometry: position, normal, uv and an RGBA colour per corner. Dots and hatch lines become small flat shapes that
// face the sheet; leaves become small flattened balls. The look comes from labBrushMaterial (same file).
// Owner said yes to these new line shapes on 2026-11-22 00:5x ("all these brushes should be added").
import * as THREE from 'three';
import type { BrushSettings, LabBrushKind, LabBrushParams, StrokePoint } from '../types';

const TAU = Math.PI * 2;

interface LabPoint { v: THREE.Vector3; n: THREE.Vector3; pressure: number }
interface Frame { p: THREE.Vector3; tangent: THREE.Vector3; side: THREE.Vector3; up: THREE.Vector3; dist: number; pressure: number }

/** Repeatable random numbers (the lab's rng): the same line always rebuilds the same way. */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => { s = (Math.imul(1664525, s) + 1013904223) >>> 0; return s / 4294967296; };
}
const noise = (x: number) => Math.sin(x * 127.1 + 311.7) * 0.5 + Math.sin(x * 43.7 + 91.1) * 0.5;

/** A seed from where the line starts, so redrawing, undo and loading a saved drawing give the same dots and bristles. */
function seedOf(points: StrokePoint[]): number {
  const p = points[0].position;
  return ((Math.round(p.x * 1e4) * 73856093) ^ (Math.round(p.y * 1e4) * 19349663) ^ (Math.round(p.z * 1e4) * 83492791)) >>> 0;
}

/** Points every `step` along the line (the lab's resample), keeping pressure and facing. */
function resample(points: StrokePoint[], step: number, pen: boolean): LabPoint[] {
  const press = (p: StrokePoint) => (pen ? Math.min(1, 0.3 + 1.4 * Math.max(0.04, p.pressure ?? 0.5)) : 1);
  const facing = (p: StrokePoint) => (p.normal && p.normal.lengthSq() > 1e-8 ? p.normal.clone().normalize() : new THREE.Vector3(0, 0, 1));
  const out: LabPoint[] = [{ v: points[0].position.clone(), n: facing(points[0]), pressure: press(points[0]) }];
  let remain = 0;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1], b = points[i], d = a.position.distanceTo(b.position);
    if (d < 1e-7) continue;
    let t = (step - remain) / d;
    while (t <= 1) {
      out.push({ v: a.position.clone().lerp(b.position, t), n: facing(a).lerp(facing(b), t).normalize(), pressure: THREE.MathUtils.lerp(press(a), press(b), t) });
      t += step / d;
    }
    remain = (remain + d) % step;
  }
  const last = points[points.length - 1];
  if (out[out.length - 1].v.distanceTo(last.position) > step * 0.1) out.push({ v: last.position.clone(), n: facing(last), pressure: press(last) });
  return out;
}

/** Direction, side and up at every point (the lab's frames): side lies in the sheet, up faces out of it. */
function framesOf(points: LabPoint[], twist: number): Frame[] {
  const out: Frame[] = [];
  let dist = 0;
  let prevSide: THREE.Vector3 | null = null;
  for (let i = 0; i < points.length; i++) {
    const p = points[i].v;
    const tangent = points[Math.min(i + 1, points.length - 1)].v.clone().sub(points[Math.max(i - 1, 0)].v);
    if (tangent.lengthSq() < 1e-14) tangent.set(1, 0, 0);
    tangent.normalize();
    let side = new THREE.Vector3().crossVectors(points[i].n, tangent);
    if (side.lengthSq() < 1e-10) side = prevSide ? prevSide.clone() : new THREE.Vector3(0, 1, 0);
    side.normalize();
    if (prevSide && side.dot(prevSide) < 0) side.negate();
    prevSide = side.clone();
    if (twist) side.applyAxisAngle(tangent, twist * Math.PI * (i / Math.max(1, points.length - 1) - 0.5));
    const up = new THREE.Vector3().crossVectors(tangent, side).normalize();
    if (i) dist += p.distanceTo(points[i - 1].v);
    out.push({ p, tangent, side, up, dist, pressure: points[i].pressure });
  }
  return out;
}

/** One growing geometry: corners with RGBA colour, and triangles. */
class Builder {
  pos: number[] = []; uv: number[] = []; col: number[] = []; idx: number[] = [];
  constructor(private rgb: THREE.Color) {}
  get count() { return this.pos.length / 3; }
  vert(p: THREE.Vector3, u: number, v: number, alpha: number, shade = 1): number {
    this.pos.push(p.x, p.y, p.z); this.uv.push(u, v);
    this.col.push(this.rgb.r * shade, this.rgb.g * shade, this.rgb.b * shade, Math.max(0, Math.min(1, alpha)));
    return this.count - 1;
  }
  tri(a: number, b: number, c: number) { this.idx.push(a, b, c); }
  /** A flat four-corner shape (dots, hatch lines). */
  quad(c: THREE.Vector3, ax: THREE.Vector3, ay: THREE.Vector3, alpha: number) {
    const a = this.vert(c.clone().sub(ax).sub(ay), 0, 0, alpha), b = this.vert(c.clone().add(ax).sub(ay), 1, 0, alpha);
    const d = this.vert(c.clone().add(ax).add(ay), 1, 1, alpha), e = this.vert(c.clone().sub(ax).add(ay), 0, 1, alpha);
    this.tri(a, b, d); this.tri(a, d, e);
  }
}

interface Ctx { s: LabBrushParams; size: number; opacity: number; startTaper: number; endTaper: number; r: () => number; b: Builder }

/** Half width at frame i (the lab's widths, plus the Brush Studio start / end taper sliders). */
function halfWidth(ctx: Ctx, f: Frame[], i: number, sizeScale = 1, taperOverride?: number) {
  const n = f.length, t = i / Math.max(1, n - 1);
  const taper = taperOverride ?? ctx.s.taper;
  let w = 1 - taper * Math.max(Math.pow(1 - t, 8), Math.pow(t, 8));
  const total = f[n - 1].dist || 1, at = f[i].dist / total;
  const end = (d: number, len: number) => (len > 0 && d < len ? Math.max(0.08, Math.sin((d / len) * Math.PI * 0.5)) : 1);
  w *= Math.min(end(at, ctx.startTaper), end(1 - at, ctx.endTaper));
  return ctx.size * sizeScale * 0.5 * Math.max(0.08, w) * f[i].pressure;
}

/** Tube, impasto or flat ribbon along the frames (the lab's meshGeo). */
function band(ctx: Ctx, f: Frame[], kind: 'tube' | 'ribbon' | 'impasto', o: { offset?: number; scale?: number; alpha?: number; depth?: number; sizeScale?: number; taper?: number } = {}) {
  const { b, s } = ctx;
  const offset = o.offset ?? 0, scale = o.scale ?? 1, alpha = o.alpha ?? ctx.opacity, depth = o.depth ?? s.depth;
  const sides = kind === 'ribbon' ? 2 : kind === 'impasto' ? 12 : 8;
  const start = b.count;
  const along = Math.max(1e-6, ctx.size * 3);
  for (let i = 0; i < f.length; i++) {
    const q = f[i], w = halfWidth(ctx, f, i, o.sizeScale ?? 1, o.taper) * scale;
    for (let j = 0; j < sides; j++) {
      let side: number, up: number;
      if (kind === 'ribbon') { side = j === 0 ? -w : w; up = 0; }
      else {
        const a = (j / sides) * TAU;
        const bump = kind === 'impasto' ? 1 + s.grain * 0.19 * noise(i * 0.41 + j * 1.17) : 1;
        side = Math.cos(a) * w * bump; up = Math.sin(a) * w * Math.max(0.025, depth) * bump;
      }
      const p = q.p.clone().addScaledVector(q.side, side + offset * w).addScaledVector(q.up, up);
      b.vert(p, q.dist / along, j / (sides - 1), alpha);
    }
    if (i) {
      for (let j = 0; j < (kind === 'ribbon' ? 1 : sides); j++) {
        const a = start + (i - 1) * sides + j, bb = start + (i - 1) * sides + ((j + 1) % sides);
        const c = start + i * sides + j, d = start + i * sides + ((j + 1) % sides);
        if (kind === 'ribbon') { b.tri(a, c, bb); b.tri(bb, c, d); } else { b.tri(a, bb, c); b.tri(bb, d, c); }
      }
    }
  }
  if (kind !== 'ribbon' && f.length > 1) {
    const last = start + (f.length - 1) * sides;
    for (let j = 1; j < sides - 1; j++) { b.tri(start, start + j + 1, start + j); b.tri(last, last + j, last + j + 1); }
  }
}

/** Graphite, charcoal, airbrush and particles (the lab's pointCloud): small round flat dots facing out of the sheet. */
function dots(ctx: Ctx, f: Frame[], kind: 'grain' | 'spray' | 'particles') {
  const { b, s, r } = ctx;
  const n = Math.max(3, Math.floor(kind === 'grain' ? 11 + s.grain * 19 : kind === 'spray' ? 13 : 4));
  const stride = Math.max(1, Math.floor(f.length / 1400));
  for (let i = 0; i < f.length; i += stride) {
    const q = f[i], w = halfWidth(ctx, f, i);
    for (let j = 0; j < n; j++) {
      const a = r() * TAU, rad = Math.sqrt(r()) * w * (kind === 'spray' ? 1.6 : 1);
      const c = q.p.clone().addScaledVector(q.side, Math.cos(a) * rad).addScaledVector(q.up, Math.sin(a) * rad * (kind === 'particles' ? 1 : 0.15))
        .addScaledVector(q.tangent, (r() - 0.5) * w * 0.55);
      const d = ctx.size * (kind === 'grain' ? 0.09 + r() * 0.1 : kind === 'spray' ? 0.3 + r() * 0.48 : 0.09 + r() * 0.18) * (1 + s.scatter * 0.65) * 0.5;
      const alpha = (kind === 'spray' ? 0.14 + r() * 0.3 : 0.35 + r() * 0.65) * ctx.opacity;
      b.quad(c, q.side.clone().multiplyScalar(d), q.tangent.clone().multiplyScalar(d), alpha);
    }
  }
}

/** Dry brush and 3D bristles (the lab's bristles): thirteen thin hairs side by side. */
function bristles(ctx: Ctx, f: Frame[]) {
  const { s, r } = ctx;
  for (let j = 0; j < 13; j++) {
    const alpha = ctx.opacity * (0.5 + r() * 0.5);
    const ff = f.map((q, i) => ({ ...q, p: q.p.clone().addScaledVector(q.side, noise(i * 0.035 + j * 12) * s.scatter * ctx.size * 0.13).addScaledVector(q.up, Math.sin(j * 3.1 + i * 0.15) * ctx.size * 0.035) }));
    band(ctx, ff, 'ribbon', { offset: (j / 12 - 0.5) * 19, scale: 0.1 + r() * 0.035, alpha });
  }
}

/** Hatching (the lab's hatch): short slanted strokes across the line. */
function hatch(ctx: Ctx, f: Frame[]) {
  const { b, s } = ctx;
  const every = Math.max(1, Math.round(2 + s.spacing * 4));
  const thick = ctx.size * 0.06;
  for (let i = 0; i < f.length; i += every) {
    const q = f[i], w = halfWidth(ctx, f, i);
    const a = q.p.clone().addScaledVector(q.side, -w).addScaledVector(q.tangent, -w * 0.55);
    const c = q.p.clone().addScaledVector(q.side, w).addScaledVector(q.tangent, w * 0.55);
    const dir = c.clone().sub(a), across = new THREE.Vector3().crossVectors(q.up, dir).normalize().multiplyScalar(thick * 0.5);
    b.quad(a.clone().add(c).multiplyScalar(0.5), dir.multiplyScalar(0.5), across, ctx.opacity);
  }
}

/** Botanical (the lab's leaves): a thin stem with leaves on alternating sides. */
function leaves(ctx: Ctx, f: Frame[]) {
  const { b, s, r } = ctx;
  band(ctx, f, 'tube', { sizeScale: 0.1, depth: 0.85, taper: 0.4 });
  const every = Math.max(1, Math.round(s.spacing * 3));
  const spots = f.filter((_, i) => i % every === 0);
  const LAT = 5, LON = 8;
  spots.forEach((q, i) => {
    const w = halfWidth(ctx, f, f.indexOf(q));
    const dir = q.side.clone().multiplyScalar(i % 2 ? 1 : -1).addScaledVector(q.tangent, 0.55 + r() * 0.5).normalize();
    const centre = q.p.clone().addScaledVector(dir, w * 0.8);
    const zAxis = q.up.clone(), xAxis = new THREE.Vector3().crossVectors(dir, zAxis).normalize();
    const rx = w * 0.42, ry = w * (0.8 + r() * 0.35), rz = w * 0.075, shade = 0.7 + r() * 0.45;
    const start = b.count;
    for (let la = 0; la <= LAT; la++) {
      const th = (la / LAT) * Math.PI, y = Math.cos(th), ring = Math.sin(th);
      for (let lo = 0; lo <= LON; lo++) {
        const ph = (lo / LON) * TAU;
        const p = centre.clone().addScaledVector(dir, y * ry).addScaledVector(xAxis, Math.cos(ph) * ring * rx).addScaledVector(zAxis, Math.sin(ph) * ring * rz);
        b.vert(p, lo / LON, la / LAT, ctx.opacity, shade);
      }
    }
    for (let la = 0; la < LAT; la++) for (let lo = 0; lo < LON; lo++) {
      const a = start + la * (LON + 1) + lo, c = a + LON + 1;
      b.tri(a, c, a + 1); b.tri(a + 1, c, c + 1);
    }
  });
}

/** Builds a Brush Studio line into `geom` (called by ConformalBeadGenerator.updateBufferGeometry). */
export function buildLabBrushGeometry(geom: THREE.BufferGeometry, rawPoints: StrokePoint[], settings: BrushSettings): THREE.BufferGeometry {
  const s = settings.labBrush;
  if (!s || !rawPoints.length) { geom.setDrawRange(0, 0); return geom; }
  let points = rawPoints;
  if (points.length === 1) points = [points[0], { ...points[0], position: points[0].position.clone().add(new THREE.Vector3(0.0005, 0, 0)) }];
  const size = Math.max(1e-4, settings.size * (s.width ?? 1));
  const step = Math.max(size * 0.03, size * (s.kind === 'leaves' ? 0.36 : 0.12 + s.spacing * 0.16));
  const pts = resample(points, step, settings.pressureSensitivity !== false);
  if (pts.length < 2) { geom.setDrawRange(0, 0); return geom; }
  const f = framesOf(pts, s.twist);
  const endTaper = Math.max(0, Math.min(0.35, settings.brushEndTaper ?? 0));
  const ctx: Ctx = {
    s, size, opacity: Math.max(0.02, Math.min(1, s.alpha ?? 1)), r: rng(seedOf(rawPoints)),
    startTaper: settings.brushStartTaper === undefined ? endTaper : Math.max(0, Math.min(0.35, settings.brushStartTaper)), endTaper,
    b: new Builder(new THREE.Color(settings.color || '#000000')),
  };
  const kind: LabBrushKind = s.kind;
  if (kind === 'tube' || kind === 'ribbon' || kind === 'impasto') {
    band(ctx, f, kind);
    if (s.emission > 0) band(ctx, f, 'tube', { scale: 1.7, alpha: 0.12, depth: 1 });
  } else if (kind === 'wash') {
    for (let i = 0; i < 3; i++) band(ctx, f, 'ribbon', { offset: (i - 1) * 0.12, scale: 1.12 - i * 0.16, alpha: ctx.opacity * (i === 0 ? 0.48 : 0.31) });
  } else if (kind === 'grain' || kind === 'spray' || kind === 'particles') dots(ctx, f, kind);
  else if (kind === 'bristles') bristles(ctx, f);
  else if (kind === 'hatch') hatch(ctx, f);
  else if (kind === 'leaves') leaves(ctx, f);

  const b = ctx.b;
  for (const name of Object.keys(geom.attributes)) if (!['position', 'uv', 'color', 'normal'].includes(name)) geom.deleteAttribute(name);
  geom.setAttribute('position', new THREE.Float32BufferAttribute(b.pos, 3));
  geom.setAttribute('uv', new THREE.Float32BufferAttribute(b.uv, 2));
  geom.setAttribute('color', new THREE.Float32BufferAttribute(b.col, 4));
  geom.setIndex(new THREE.BufferAttribute(new Uint32Array(b.idx), 1));
  geom.computeVertexNormals();
  geom.setDrawRange(0, b.idx.length);
  geom.computeBoundingBox();
  geom.boundingSphere = (geom.boundingBox ?? new THREE.Box3()).getBoundingSphere(geom.boundingSphere ?? new THREE.Sphere());
  return geom;
}

// ---------- Material ----------

/** Alpha pictures the lab made on canvases: a soft round dot, a grainy dot, and grainy ribbon edges. */
const textures = new Map<string, THREE.Texture>();
function grainPicture(key: string, draw: (x: number, y: number, r: () => number) => number, w: number, h: number, repeatX: boolean): THREE.Texture {
  const hit = textures.get(key);
  if (hit) return hit;
  const data = new Uint8Array(w * h * 4), r = rng(361);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const a = Math.round(Math.max(0, Math.min(1, draw(x, y, r))) * 255), i = (y * w + x) * 4;
    data[i] = data[i + 1] = data[i + 2] = a; data[i + 3] = 255;
  }
  const t = new THREE.DataTexture(data, w, h, THREE.RGBAFormat);
  t.wrapS = repeatX ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true;
  t.needsUpdate = true;
  textures.set(key, t);
  return t;
}
const softDot = () => grainPicture('soft', (x, y) => Math.pow(Math.max(0, 1 - Math.hypot(x - 31.5, y - 31.5) / 32), 2.4), 64, 64, false);
const grainyDot = () => grainPicture('grainy', (x, y, r) => { const a = Math.max(0, 1 - Math.hypot(x - 31.5, y - 31.5) / 32); return Math.pow(a, 0.6) * (r() > 0.31 ? 1 : r() * 0.25); }, 64, 64, false);
function edgeGrain(grain: number, wash: boolean): THREE.Texture {
  const g = Math.round(grain * 10) / 10;
  return grainPicture(`edge${g}${wash ? 'w' : ''}`, (_x, y, r) => {
    const e = Math.min(y, 63 - y), n = r();
    let a = 1 - g * 0.65 + n * g * 0.65;
    a *= Math.min(1, e / (1 + g * 7 + 3 * n));
    if (wash) a *= 0.6 + 0.4 * Math.sin(y * 0.27) ** 2;
    return a;
  }, 256, 64, true);
}

const materials = new Map<string, THREE.Material>();
/** The look of a Brush Studio line: its colours come from the corners, so one material serves every colour. */
export function getLabBrushMaterial(settings: BrushSettings, layerOpacity = 1): THREE.Material {
  const s = settings.labBrush!;
  const map = s.kind === 'grain' ? 'grainy' : s.kind === 'spray' || s.kind === 'particles' ? 'soft'
    : (s.kind === 'ribbon' && s.grain > 0.05) || s.kind === 'bristles' ? `edge${Math.round(s.grain * 10)}` : s.kind === 'wash' ? `wash${Math.round(s.grain * 10)}` : '';
  const flat = Boolean(s.unlit) || ['wash', 'grain', 'spray', 'particles', 'hatch'].includes(s.kind);
  const opacity = Math.max(0.01, Math.min(1, (settings.opacity ?? 1) * layerOpacity));
  const seeThrough = opacity < 0.999 || !!map || s.emission > 0 || (s.alpha ?? 1) < 0.999 || ['wash', 'bristles'].includes(s.kind);
  const glow = s.emission > 0 ? new THREE.Color(settings.color || '#000000') : null;
  const key = [s.kind, map, flat ? 'f' : `l${(settings.roughness ?? 0.65).toFixed(2)}m${(settings.metalness ?? 0).toFixed(2)}`, glow ? `g${glow.getHexString()}${s.emission}` : '', seeThrough ? 't' : 'o', opacity.toFixed(3)].join('|');
  const hit = materials.get(key);
  if (hit) return hit;
  const alphaMap = map === 'grainy' ? grainyDot() : map === 'soft' ? softDot() : map.startsWith('edge') ? edgeGrain(s.grain, false) : map.startsWith('wash') ? edgeGrain(s.grain, true) : null;
  const common = { vertexColors: true, transparent: seeThrough, opacity, side: THREE.DoubleSide, depthWrite: !seeThrough, alphaMap, alphaTest: alphaMap ? 0.02 : 0 };
  const mat = flat ? new THREE.MeshBasicMaterial(common)
    : new THREE.MeshStandardMaterial({ ...common, roughness: settings.roughness ?? 0.65, metalness: settings.metalness ?? 0, emissive: glow ?? new THREE.Color(0x000000), emissiveIntensity: s.emission });
  mat.name = `lab-brush:${s.kind}`;
  materials.set(key, mat);
  return mat;
}
