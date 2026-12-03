/**
 * @fileoverview GeometryEngine.js
 * High-performance 3D parametric vector stroke engine for PaperRockets.
 * Generates continuous 4-vertex diamond/box tubular ribbons from 3D stylus paths.
 */

export const BrushType = Object.freeze({
  POINTY: 'POINTY',
  RECT: 'RECT',
  CUBE: 'CUBE',
  MARKER: 'MARKER',
  RIBBON: 'RIBBON',
  WIDEBRUSH: 'WIDEBRUSH',
});

const EPSILON = 1e-6;

/**
 * Clamps a scalar value to [min, max].
 * @param {number} val
 * @param {number} min
 * @param {number} max
 * @returns {number}
 */
function clamp(val, min, max) {
  return val < min ? min : val > max ? max : val;
}

/**
 * Converts RGB in [0, 1] to HSV where H is in [0, 360) and S, V are in [0, 1].
 * @param {number} r
 * @param {number} g
 * @param {number} b
 * @returns {[number, number, number]}
 */
function rgbToHsv(r, g, b) {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;

  let h = 0;
  const s = max === 0 ? 0 : d / max;
  const v = max;

  if (d > EPSILON) {
    switch (max) {
      case r:
        h = (g - b) / d + (g < b ? 6 : 0);
        break;
      case g:
        h = (b - r) / d + 2;
        break;
      case b:
        h = (r - g) / d + 4;
        break;
    }
    h *= 60.0;
  }

  return [h, s, v];
}

/**
 * Converts HSV (H in [0, 360), S in [0, 1], V in [0, 1]) back to RGB in [0, 1].
 * @param {number} h
 * @param {number} s
 * @param {number} v
 * @returns {[number, number, number]}
 */
function hsvToRgb(h, s, v) {
  if (s <= 0.0) {
    return [v, v, v];
  }

  const wrappedH = ((h % 360.0) + 360.0) % 360.0;
  const sector = wrappedH / 60.0;
  const i = Math.floor(sector);
  const f = sector - i;
  const p = v * (1.0 - s);
  const q = v * (1.0 - s * f);
  const t = v * (1.0 - s * (1.0 - f));

  switch (i % 6) {
    case 0: return [v, t, p];
    case 1: return [q, v, p];
    case 2: return [p, v, t];
    case 3: return [p, q, v];
    case 4: return [t, p, v];
    default: return [v, p, q];
  }
}

/**
 * Container for 3D stylus control points, physical metadata, and brush configuration.
 */
export class VectorStroke {
  /**
   * @param {Object} [options]
   * @param {string} [options.brushType=BrushType.POINTY] - Active parametric profile.
   * @param {number} [options.baseRadius=0.05] - Base brush radius r.
   * @param {Array<Object>} [options.points=[]] - Initial array of control points.
   */
  constructor({
    brushType = BrushType.POINTY,
    baseRadius = 0.05,
    points = [],
  } = {}) {
    if (!BrushType[brushType]) {
      throw new Error(`Invalid brushType "${brushType}". Must be one of: ${Object.keys(BrushType).join(', ')}`);
    }

    this.brushType = brushType;
    this.baseRadius = Math.max(EPSILON, Number(baseRadius));
    this.points = [];

    for (let i = 0; i < points.length; i++) {
      this.addPoint(points[i]);
    }
  }

  /**
   * Appends a validated 3D control point with stylus metadata to the stroke.
   * @param {Object} pt
   * @param {Array<number>|Float32Array} pt.position - [x, y, z] in world space.
   * @param {Array<number>|Float32Array} [pt.normal=[0, 1, 0]] - [nx, ny, nz] orientation vector.
   * @param {number} [pt.pressure=0.5] - Stylus pressure in [0.0, 1.0].
   * @param {Array<number>|Float32Array} [pt.tilt=[0, 0]] - [tiltX, tiltY] in radians.
   * @param {Array<number>|Float32Array} [pt.color=[1, 1, 1, 1]] - [r, g, b, a] in [0.0, 1.0].
   * @returns {VectorStroke}
   */
  addPoint({
    position,
    normal = [0, 1, 0],
    pressure = 0.5,
    tilt = [0, 0],
    color = [1, 1, 1, 1],
  }) {
    if (!position || position.length < 3) {
      throw new Error('Control point requires a 3D position [x, y, z].');
    }

    // Normalize input normal vector; fallback to +Y if degenerate
    let nx = Number(normal[0] ?? 0);
    let ny = Number(normal[1] ?? 1);
    let nz = Number(normal[2] ?? 0);
    const nLen = Math.hypot(nx, ny, nz);
    if (nLen > EPSILON) {
      nx /= nLen;
      ny /= nLen;
      nz /= nLen;
    } else {
      nx = 0;
      ny = 1;
      nz = 0;
    }

    this.points.push({
      position: [Number(position[0]), Number(position[1]), Number(position[2])],
      normal: [nx, ny, nz],
      pressure: clamp(Number(pressure), 0.0, 1.0),
      tilt: [Number(tilt[0] ?? 0), Number(tilt[1] ?? 0)],
      color: [
        clamp(Number(color[0] ?? 1), 0.0, 1.0),
        clamp(Number(color[1] ?? 1), 0.0, 1.0),
        clamp(Number(color[2] ?? 1), 0.0, 1.0),
        clamp(Number(color[3] ?? 1), 0.0, 1.0),
      ],
    });

    return this;
  }

  /**
   * Deep-clones the stroke instance.
   * @returns {VectorStroke}
   */
  clone() {
    return new VectorStroke({
      brushType: this.brushType,
      baseRadius: this.baseRadius,
      points: this.points.map((pt) => ({
        position: [...pt.position],
        normal: [...pt.normal],
        pressure: pt.pressure,
        tilt: [...pt.tilt],
        color: [...pt.color],
      })),
    });
  }
}

/**
 * Core Procedural Vector Geometry Engine.
 */
export class GeometryEngine {
  /**
   * Evaluates width W(i), height H(i), and vertex color/alpha modulation for point i.
   *
   * @param {string} brushType - Brush profile identifier.
   * @param {number} r - Base brush radius.
   * @param {number} i - Current control point index.
   * @param {number} N - Total number of control points in stroke.
   * @param {number} p - Stylus pressure p_i in [0.0, 1.0].
   * @param {Array<number>} baseColor - [r, g, b, a] at point i.
   * @returns {{ width: number, height: number, color: [number, number, number, number] }}
   */
  static evaluateBrushProfile(brushType, r, i, N, p, baseColor) {
    let width = 0.0;
    let height = 0.0;
    let cr = baseColor[0];
    let cg = baseColor[1];
    let cb = baseColor[2];
    let ca = baseColor[3];

    switch (brushType) {
      case BrushType.POINTY: {
        // W(i) = -4.0 * r * (i * (i - (N - 1))) / ((N - 1)^2)
        const denom = (N - 1) * (N - 1);
        width = denom > 0 ? (-4.0 * r * (i * (i - (N - 1)))) / denom : 0.0;
        height = width * 0.25;
        break;
      }

      case BrushType.RECT: {
        // W(i) = 2.0 * r * p_i, H(i) = W(i) * 0.5
        width = 2.0 * r * p;
        height = width * 0.5;
        break;
      }

      case BrushType.CUBE: {
        // W(i) = r * p_i, H(i) = r * p_i
        width = r * p;
        height = r * p;
        break;
      }

      case BrushType.MARKER: {
        // W(i) = clamp(r * p_i, 0.0075, 0.30), H(i) = 0.0025
        // alpha_i = clamp(p_i, 0.10, 0.95)
        width = clamp(r * p, 0.0075, 0.30);
        height = 0.0025;
        ca = clamp(p, 0.10, 0.95);
        break;
      }

      case BrushType.RIBBON: {
        // W(i) = 0.005, H(i) = r * p_i
        // Hue_i = (BaseHue + p_i * 60.0) mod 360.0
        width = 0.005;
        height = r * p;
        const [baseHue, s, v] = rgbToHsv(cr, cg, cb);
        const shiftedHue = (baseHue + p * 60.0) % 360.0;
        const [nr, ng, nb] = hsvToRgb(shiftedHue, s, v);
        cr = nr;
        cg = ng;
        cb = nb;
        break;
      }

      case BrushType.WIDEBRUSH: {
        // W(i) = clamp(r * 4.0 * p_i, 0.30, 2.40), H(i) = 0.015
        width = clamp(r * 4.0 * p, 0.30, 2.40);
        height = 0.015;
        break;
      }

      default:
        throw new Error(`Unsupported brush profile: ${brushType}`);
    }

    return {
      width,
      height,
      color: [cr, cg, cb, ca],
    };
  }

  /**
   * Generates a GPU-ready 4-vertex tubular quad mesh from a VectorStroke.
   *
   * @param {VectorStroke} stroke
   * @returns {{
   *   positions: Float32Array,
   *   normals: Float32Array,
   *   colors: Float32Array,
   *   uvs: Float32Array,
   *   indices: Uint32Array
   * }}
   */
  static generateStrokeMesh(stroke) {
    if (!stroke || !Array.isArray(stroke.points) || stroke.points.length < 2) {
      return {
        positions: new Float32Array(0),
        normals: new Float32Array(0),
        colors: new Float32Array(0),
        uvs: new Float32Array(0),
        indices: new Uint32Array(0),
      };
    }

    const pts = stroke.points;
    const N = pts.length;
    const r = stroke.baseRadius;
    const brushType = stroke.brushType;

    const vertexCount = N * 4;
    const indexCount = (N - 1) * 24;

    const positions = new Float32Array(vertexCount * 3);
    const normals = new Float32Array(vertexCount * 3);
    const colors = new Float32Array(vertexCount * 4);
    const uvs = new Float32Array(vertexCount * 2);
    const indices = new Uint32Array(indexCount);

    // Precompute cumulative arc lengths for uniform longitudinal U parameterization
    const arcLengths = new Float32Array(N);
    let totalLength = 0.0;
    for (let i = 1; i < N; i++) {
      const p0 = pts[i - 1].position;
      const p1 = pts[i].position;
      totalLength += Math.hypot(p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]);
      arcLengths[i] = totalLength;
    }

    // Track previous binormal & tangent to stabilize frame if T_i and N_i become collinear
    let prevBx = 1.0, prevBy = 0.0, prevBz = 0.0;
    let prevTx = 0.0, prevTy = 0.0, prevTz = 1.0;

    const ringV = [0.0, 0.25, 0.5, 0.75];

    for (let i = 0; i < N; i++) {
      const curr = pts[i];
      const P = curr.position;

      // 1. Compute normalized tangent vector T_i
      // First point: P_1 - P_0 | Last point: P_{N-1} - P_{N-2} | Interior: P_{i+1} - P_{i-1}
      const pPrev = i === 0 ? pts[0].position : pts[i - 1].position;
      const pNext = i === N - 1 ? pts[N - 1].position : pts[i + 1].position;

      let tx = pNext[0] - pPrev[0];
      let ty = pNext[1] - pPrev[1];
      let tz = pNext[2] - pPrev[2];
      const tLen = Math.hypot(tx, ty, tz);

      if (tLen > EPSILON) {
        tx /= tLen;
        ty /= tLen;
        tz /= tLen;
        prevTx = tx;
        prevTy = ty;
        prevTz = tz;
      } else {
        tx = prevTx;
        ty = prevTy;
        tz = prevTz;
      }

      // Apply stylus tilt perturbation to stored normal N_i before cross product
      let nx = curr.normal[0];
      let ny = curr.normal[1];
      let nz = curr.normal[2];

      const [tiltX, tiltY] = curr.tilt;
      if (Math.abs(tiltX) > EPSILON || Math.abs(tiltY) > EPSILON) {
        // Perturb stored normal slightly by stylus tilt angles and re-normalize
        nx += Math.sin(tiltX) * 0.25;
        nz += Math.sin(tiltY) * 0.25;
        const tiltedLen = Math.hypot(nx, ny, nz);
        if (tiltedLen > EPSILON) {
          nx /= tiltedLen;
          ny /= tiltedLen;
          nz /= tiltedLen;
        }
      }

      // 2. Compute binormal vector B_i = normalize(T_i x N_i)
      let bx = ty * nz - tz * ny;
      let by = tz * nx - tx * nz;
      let bz = tx * ny - ty * nx;
      let bLen = Math.hypot(bx, by, bz);

      // Collinearity guard (Bishop parallel transport fallback if T_i || N_i)
      if (bLen <= EPSILON) {
        // Project previous binormal onto plane orthogonal to T_i
        const dotBT = prevBx * tx + prevBy * ty + prevBz * tz;
        bx = prevBx - dotBT * tx;
        by = prevBy - dotBT * ty;
        bz = prevBz - dotBT * tz;
        bLen = Math.hypot(bx, by, bz);

        if (bLen <= EPSILON) {
          // Absolute fallback using minimal cardinal axis
          if (Math.abs(tx) < 0.9) {
            bx = 0.0;
            by = tz;
            bz = -ty;
          } else {
            bx = -tz;
            by = 0.0;
            bz = tx;
          }
          bLen = Math.hypot(bx, by, bz);
        }
      }

      bx /= bLen;
      by /= bLen;
      bz /= bLen;

      prevBx = bx;
      prevBy = by;
      prevBz = bz;

      // 3. Re-orthogonalize normal vector N_i' = B_i x T_i
      let npx = by * tz - bz * ty;
      let npy = bz * tx - bx * tz;
      let npz = bx * ty - by * tx;
      const npLen = Math.hypot(npx, npy, npz);
      if (npLen > EPSILON) {
        npx /= npLen;
        npy /= npLen;
        npz /= npLen;
      }

      // Evaluate parametric profile for point i
      const { width: W, height: H, color: rgba } = GeometryEngine.evaluateBrushProfile(
        brushType,
        r,
        i,
        N,
        curr.pressure,
        curr.color
      );

      // 4. Construct the 4 ring vertices:
      // V_0 = P_i + B_i * W(i)
      // V_1 = P_i + N_i' * H(i)
      // V_2 = P_i - B_i * W(i)
      // V_3 = P_i - N_i' * H(i)
      const ringOffsets = [
        [bx * W, by * W, bz * W],
        [npx * H, npy * H, npz * H],
        [-bx * W, -by * W, -bz * W],
        [-npx * H, -npy * H, -npz * H],
      ];

      const ringNormals = [
        [bx, by, bz],
        [npx, npy, npz],
        [-bx, -by, -bz],
        [-npx, -npy, -npz],
      ];

      const u = totalLength > EPSILON ? arcLengths[i] / totalLength : i / (N - 1);
      const baseVertex = i * 4;

      for (let k = 0; k < 4; k++) {
        const vIdx = baseVertex + k;
        const pOff = vIdx * 3;
        const cOff = vIdx * 4;
        const uvOff = vIdx * 2;

        positions[pOff] = P[0] + ringOffsets[k][0];
        positions[pOff + 1] = P[1] + ringOffsets[k][1];
        positions[pOff + 2] = P[2] + ringOffsets[k][2];

        normals[pOff] = ringNormals[k][0];
        normals[pOff + 1] = ringNormals[k][1];
        normals[pOff + 2] = ringNormals[k][2];

        colors[cOff] = rgba[0];
        colors[cOff + 1] = rgba[1];
        colors[cOff + 2] = rgba[2];
        colors[cOff + 3] = rgba[3];

        uvs[uvOff] = u;
        uvs[uvOff + 1] = ringV[k];
      }
    }

    // 5. Connect consecutive rings i and i+1 with 4 quads (8 triangles, 24 indices)
    // Outward normal is consistent with right-handed CCW front-face culling:
    // T_i x (N_i' - B_i) = B_i + N_i' (points outward from tube centerline).
    let idxCursor = 0;
    for (let i = 0; i < N - 1; i++) {
      const ringCurr = i * 4;
      const ringNext = (i + 1) * 4;

      for (let k = 0; k < 4; k++) {
        const kNext = (k + 1) & 3;

        const v00 = ringCurr + k;
        const v10 = ringNext + k;
        const v11 = ringNext + kNext;
        const v01 = ringCurr + kNext;

        // Triangle 1 (CCW outward)
        indices[idxCursor++] = v00;
        indices[idxCursor++] = v10;
        indices[idxCursor++] = v11;

        // Triangle 2 (CCW outward)
        indices[idxCursor++] = v00;
        indices[idxCursor++] = v11;
        indices[idxCursor++] = v01;
      }
    }

    return {
      positions,
      normals,
      colors,
      uvs,
      indices,
    };
  }

  /**
   * Cardinal / Catmull-Rom cubic spline interpolation for raw stylus points.
   * Interpolates position, normal (with renormalization), pressure, tilt, and color.
   *
   * @param {Array<Object>} points - Array of control point objects.
   * @param {number} [tension=0.5] - Spline tension in [0.0, 1.0] (0.5 = standard Catmull-Rom).
   * @param {number} [subdivisions=4] - Number of interpolated segments between each input pair.
   * @returns {Array<Object>} Smoothed array of control points.
   */
  static smoothPoints(points, tension = 0.5, subdivisions = 4) {
    if (!Array.isArray(points) || points.length < 2 || subdivisions <= 1) {
      return points ? points.map((pt) => ({
        position: [...pt.position],
        normal: [...(pt.normal ?? [0, 1, 0])],
        pressure: pt.pressure ?? 0.5,
        tilt: [...(pt.tilt ?? [0, 0])],
        color: [...(pt.color ?? [1, 1, 1, 1])],
      })) : [];
    }

    const n = points.length;
    const s = clamp(1.0 - tension, 0.0, 1.0); // Tangent scale factor
    const smoothed = [];

    /**
     * Evaluates a 1D Hermite/Cardinal spline segment at parameter t in [0, 1].
     */
    const cardinalInterp = (p0, p1, p2, p3, t, t2, t3) => {
      const m1 = s * (p2 - p0);
      const m2 = s * (p3 - p1);
      const h00 = 2.0 * t3 - 3.0 * t2 + 1.0;
      const h10 = t3 - 2.0 * t2 + t;
      const h01 = -2.0 * t3 + 3.0 * t2;
      const h11 = t3 - t2;
      return h00 * p1 + h10 * m1 + h01 * p2 + h11 * m2;
    };

    for (let i = 0; i < n - 1; i++) {
      // Extrapolate phantom endpoints for the first and last segments
      const p0 = i === 0 ? points[0] : points[i - 1];
      const p1 = points[i];
      const p2 = points[i + 1];
      const p3 = i + 2 < n ? points[i + 2] : points[n - 1];

      for (let step = 0; step < subdivisions; step++) {
        const t = step / subdivisions;
        const t2 = t * t;
        const t3 = t2 * t;

        // 1. Interpolate 3D position via Cardinal spline
        const px = cardinalInterp(p0.position[0], p1.position[0], p2.position[0], p3.position[0], t, t2, t3);
        const py = cardinalInterp(p0.position[1], p1.position[1], p2.position[1], p3.position[1], t, t2, t3);
        const pz = cardinalInterp(p0.position[2], p1.position[2], p2.position[2], p3.position[2], t, t2, t3);

        // 2. Smoothly interpolate and re-normalize normal vector
        let nx = cardinalInterp(p0.normal[0], p1.normal[0], p2.normal[0], p3.normal[0], t, t2, t3);
        let ny = cardinalInterp(p0.normal[1], p1.normal[1], p2.normal[1], p3.normal[1], t, t2, t3);
        let nz = cardinalInterp(p0.normal[2], p1.normal[2], p2.normal[2], p3.normal[2], t, t2, t3);
        const nLen = Math.hypot(nx, ny, nz);
        if (nLen > EPSILON) {
          nx /= nLen;
          ny /= nLen;
          nz /= nLen;
        } else {
          nx = p1.normal[0];
          ny = p1.normal[1];
          npzFallback: {
            nz = p1.normal[2];
          }
        }

        // 3. Interpolate pressure and clamp to [0.0, 1.0]
        const pressure = clamp(
          cardinalInterp(p0.pressure, p1.pressure, p2.pressure, p3.pressure, t, t2, t3),
          0.0,
          1.0
        );

        // 4. Linearly interpolate tilt and color to avoid ringing/overshoot
        const tiltX = p1.tilt[0] + (p2.tilt[0] - p1.tilt[0]) * t;
        const tiltY = p1.tilt[1] + (p2.tilt[1] - p1.tilt[1]) * t;

        const cr = clamp(p1.color[0] + (p2.color[0] - p1.color[0]) * t, 0.0, 1.0);
        const cg = clamp(p1.color[1] + (p2.color[1] - p1.color[1]) * t, 0.0, 1.0);
        const cb = clamp(p1.color[2] + (p2.color[2] - p1.color[2]) * t, 0.0, 1.0);
        const ca = clamp(p1.color[3] + (p2.color[3] - p1.color[3]) * t, 0.0, 1.0);

        smoothed.push({
          position: [px, py, pz],
          normal: [nx, ny, nz],
          pressure,
          tilt: [tiltX, tiltY],
          color: [cr, cg, cb, ca],
        });
      }
    }

    // Append final control point
    const last = points[n - 1];
    smoothed.push({
      position: [...last.position],
      normal: [...last.normal],
      pressure: last.pressure,
      tilt: [...last.tilt],
      color: [...last.color],
    });

    return smoothed;
  }

  /**
   * Computes a conservative 3D Axis-Aligned Bounding Box (AABB) and bounding sphere
   * for fast view-frustum culling without needing to generate the full vertex buffer.
   *
   * @param {VectorStroke} stroke
   * @returns {{
   *   min: Float32Array,
   *   max: Float32Array,
   *   center: Float32Array,
   *   size: Float32Array,
   *   radius: number
   * }}
   */
  static computeBounds(stroke) {
    if (!stroke || !Array.isArray(stroke.points) || stroke.points.length === 0) {
      return {
        min: new Float32Array([0, 0, 0]),
        max: new Float32Array([0, 0, 0]),
        center: new Float32Array([0, 0, 0]),
        size: new Float32Array([0, 0, 0]),
        radius: 0,
      };
    }

    const pts = stroke.points;
    const N = pts.length;
    const r = stroke.baseRadius;
    const brushType = stroke.brushType;

    let minX = Infinity, minY = Infinity, minZ = Infinity;
    let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;

    for (let i = 0; i < N; i++) {
      const pt = pts[i];
      const [x, y, z] = pt.position;
      const { width, height } = GeometryEngine.evaluateBrushProfile(
        brushType,
        r,
        i,
        N,
        pt.pressure,
        pt.color
      );

      // Conservative radial reach at slice i is max(W(i), H(i))
      const extent = Math.max(width, height);

      if (x - extent < minX) minX = x - extent;
      if (y - extent < minY) minY = y - extent;
      if (z - extent < minZ) minZ = z - extent;

      if (x + extent > maxX) maxX = x + extent;
      if (y + extent > maxY) maxY = y + extent;
      if (z + extent > maxZ) maxZ = z + extent;
    }

    const cx = 0.5 * (minX + maxX);
    const cy = 0.5 * (minY + maxY);
    const cz = 0.5 * (minZ + maxZ);

    const sx = maxX - minX;
    const sy = maxY - minY;
    const sz = maxZ - minZ;

    return {
      min: new Float32Array([minX, minY, minZ]),
      max: new Float32Array([maxX, maxY, maxZ]),
      center: new Float32Array([cx, cy, cz]),
      size: new Float32Array([sx, sy, sz]),
      radius: 0.5 * Math.hypot(sx, sy, sz),
    };
  }
}
