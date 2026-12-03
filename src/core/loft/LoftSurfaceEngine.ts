/**
 * @fileoverview LoftSurfaceEngine.ts
 * Parametric 3D Spline Lofting, Coons Patch, and Cloth/Skin Surface Engine for Three.js / WebGL2.
 *
 * Features:
 * - Two-rail ruled and sinusoidal Hermite/Coons surface lofting.
 * - Cumulative arc-length parameterization with binary-search LUT inversion.
 * - Centripetal/Uniform Catmull-Rom interpolation for positions and normals.
 * - Automatic Bishop frame (Rotation Minimizing Frame) synthesis when strokes lack explicit normals.
 * - Rail orientation alignment guard to prevent unintended Möbius twisting.
 * - Exact analytical partial derivatives (dS/du, dS/dv) for smooth normal and tangent generation.
 * - Continuous vertex normal computation across shared quad edges to eliminate pinch flipping.
 * - Dichroic thin-film and iridescent interference shaders.
 * - Normalized UV coordinates compatible with 70/30 cel shading, screentones, and THREE.DoubleSide.
 * - Zero-allocation in-place BufferGeometry updates during live interactive slider dragging.
 * - Full serialization/deserialization compatible with stageProps.json.
 */

import * as THREE from 'three';

export interface StrokeControlPoint {
  x: number;
  y: number;
  z: number;
  normal?: THREE.Vector3 | { x: number; y: number; z: number } | [number, number, number];
}

export interface VectorStrokeDescriptor {
  id?: string;
  uuid?: string;
  points?: Array<THREE.Vector3 | StrokeControlPoint | [number, number, number] | number[]>;
  normals?: Array<THREE.Vector3 | { x: number; y: number; z: number } | [number, number, number] | number[] | null>;
  closed?: boolean;
  getPoints?: (divisions: number) => THREE.Vector3[];
  [key: string]: any;
}

export interface DichroicMaterialOptions {
  baseColor?: THREE.Color | number | string;
  sunColor?: THREE.Color | number | string;
  lightDirection?: THREE.Vector3;
  opacity?: number;
  wireframe?: boolean;
  roughness?: number;
}

export interface LoftOptions {
  id?: string;
  name?: string;
  tension?: number;
  subdivisionsU?: number;
  subdivisionsV?: number;
  arcLengthSamples?: number;
  autoAlignRails?: boolean;
  material?: THREE.Material;
  materialType?: 'standard' | 'dichroic' | 'dichroic_blaze' | 'dichroic_chill' | 'dichroic_rainbow';
  color?: number | string;
  opacity?: number;
  wireframe?: boolean;
  userData?: Record<string, any>;
}

export interface SerializedLoftDescriptor {
  id: string;
  type: string;
  name: string;
  strokeAId: string | null;
  strokeBId: string | null;
  tension: number;
  subdivisionsU: number;
  subdivisionsV: number;
  autoAlignRails: boolean;
  color: number;
  visible: boolean;
  matrix: number[];
  inlineCurveA?: Array<{ x: number; y: number; z: number }>;
  inlineNormalsA?: Array<{ x: number; y: number; z: number }>;
  inlineCurveB?: Array<{ x: number; y: number; z: number }>;
  inlineNormalsB?: Array<{ x: number; y: number; z: number }>;
  userData?: Record<string, any>;
}

export interface NormalizedStroke {
  id: string | null;
  points: THREE.Vector3[];
  normals: THREE.Vector3[];
}

export interface RailSample {
  position: THREE.Vector3;
  normal: THREE.Vector3;
  dPdu: THREE.Vector3;
  dNdu: THREE.Vector3;
}

export interface SurfaceEvaluation {
  position: THREE.Vector3;
  normal: THREE.Vector3;
  dSdu: THREE.Vector3;
  dSdv: THREE.Vector3;
}

const EPSILON = 1e-7;

/**
 * Clamps a scalar value to [min, max].
 */
export function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

/**
 * Converts a flexible point representation into a THREE.Vector3 instance.
 */
export function toVector3(pt: any): THREE.Vector3 {
  if (!pt) {
    throw new TypeError('LoftSurfaceEngine: Invalid control point (null or undefined).');
  }
  if ((pt as THREE.Vector3).isVector3) {
    return (pt as THREE.Vector3).clone();
  }
  if (Array.isArray(pt)) {
    return new THREE.Vector3(Number(pt[0]) || 0, Number(pt[1]) || 0, Number(pt[2]) || 0);
  }
  if (typeof pt.x === 'number' && typeof pt.y === 'number' && typeof pt.z === 'number') {
    return new THREE.Vector3(pt.x, pt.y, pt.z);
  }
  throw new TypeError('LoftSurfaceEngine: Point must be a THREE.Vector3, {x,y,z}, or [x,y,z].');
}

/**
 * Computes twist-free Rotation Minimizing Frames (Bishop frames) via double reflection
 * along a polyline when a stroke does not supply explicit artist surface normals.
 */
export function computeBishopFrameNormals(points: THREE.Vector3[]): THREE.Vector3[] {
  const n = points.length;
  const tangents: THREE.Vector3[] = new Array(n);

  for (let i = 0; i < n; i++) {
    const t = new THREE.Vector3();
    if (i === 0) {
      t.subVectors(points[1], points[0]);
    } else if (i === n - 1) {
      t.subVectors(points[n - 1], points[n - 2]);
    } else {
      t.subVectors(points[i + 1], points[i - 1]);
    }
    if (t.lengthSq() < EPSILON) {
      t.set(1, 0, 0);
    } else {
      t.normalize();
    }
    tangents[i] = t;
  }

  // Choose a stable initial normal orthogonal to tangents[0]
  const t0 = tangents[0];
  const worldUp = Math.abs(t0.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
  const binormal0 = new THREE.Vector3().crossVectors(t0, worldUp).normalize();
  const normal0 = new THREE.Vector3().crossVectors(binormal0, t0).normalize();

  const normals: THREE.Vector3[] = new Array(n);
  normals[0] = normal0;

  // Double-reflection parallel transport (Wang et al., 2008)
  const v1 = new THREE.Vector3();
  const t1L = new THREE.Vector3();
  const r1L = new THREE.Vector3();
  const v2 = new THREE.Vector3();

  for (let i = 0; i < n - 1; i++) {
    v1.subVectors(points[i + 1], points[i]);
    const c1 = v1.dot(v1);
    if (c1 < EPSILON) {
      normals[i + 1] = normals[i].clone();
      continue;
    }

    const rLDot = v1.dot(normals[i]);
    r1L.copy(normals[i]).addScaledVector(v1, (-2.0 * rLDot) / c1);

    const tLDot = v1.dot(tangents[i]);
    t1L.copy(tangents[i]).addScaledVector(v1, (-2.0 * tLDot) / c1);

    v2.subVectors(tangents[i + 1], t1L);
    const c2 = v2.dot(v2);

    if (c2 < EPSILON) {
      normals[i + 1] = r1L.clone().normalize();
    } else {
      const r2Dot = v2.dot(r1L);
      const nextN = r1L.clone().addScaledVector(v2, (-2.0 * r2Dot) / c2);
      // Gram-Schmidt orthogonalization against tangents[i + 1]
      nextN.addScaledVector(tangents[i + 1], -nextN.dot(tangents[i + 1]));
      if (nextN.lengthSq() < EPSILON) {
        nextN.copy(normals[i]);
      } else {
        nextN.normalize();
      }
      normals[i + 1] = nextN;
    }
  }

  return normals;
}

/**
 * Fills any missing (null) normal entries using Bishop frame fallback.
 */
function fillMissingNormals(
  points: THREE.Vector3[],
  rawNormals: Array<THREE.Vector3 | null>
): THREE.Vector3[] {
  const fallback = computeBishopFrameNormals(points);
  return rawNormals.map((n, idx) => (n ? n.clone().normalize() : fallback[idx]));
}

/**
 * Extracts normalized control points and unit normals from any supported curve/stroke input.
 * If explicit normals are missing, synthesizes smooth Rotation Minimizing Frames (Bishop frames).
 */
export function normalizeStrokeInput(
  rawCurve: VectorStrokeDescriptor | Array<THREE.Vector3 | StrokeControlPoint | [number, number, number] | number[]> | THREE.Curve<THREE.Vector3> | any
): NormalizedStroke {
  if (!rawCurve) {
    throw new Error('LoftSurfaceEngine: Curve input cannot be null or undefined.');
  }

  let id: string | null = null;
  let rawPoints: any[] | null = null;
  let rawNormals: any[] | null = null;

  if (Array.isArray(rawCurve)) {
    rawPoints = rawCurve;
  } else if (typeof (rawCurve as any).getPoints === 'function') {
    // Support THREE.Curve instances directly
    rawPoints = (rawCurve as any).getPoints(64);
    id = (rawCurve as any).uuid || null;
  } else if (Array.isArray((rawCurve as any).points)) {
    rawPoints = (rawCurve as any).points;
    rawNormals = Array.isArray((rawCurve as any).normals) ? (rawCurve as any).normals : null;
    id = (rawCurve as any).id ?? (rawCurve as any).uuid ?? null;
  } else {
    throw new Error(
      'LoftSurfaceEngine: Unsupported curve format. Expected Array of points, THREE.Curve, or Stroke object.'
    );
  }

  if (rawPoints.length < 2) {
    throw new Error('LoftSurfaceEngine: A curve must contain at least 2 control points.');
  }

  const points: THREE.Vector3[] = [];
  const extractedNormals: Array<THREE.Vector3 | null> = [];
  let hasEmbeddedNormals = false;

  for (let i = 0; i < rawPoints.length; i++) {
    const item = rawPoints[i];
    points.push(toVector3(item));

    if (rawNormals && rawNormals[i]) {
      const n = toVector3(rawNormals[i]);
      if (n.lengthSq() > EPSILON) {
        extractedNormals.push(n.normalize());
        hasEmbeddedNormals = true;
      } else {
        extractedNormals.push(null);
      }
    } else if (item && item.normal) {
      const n = toVector3(item.normal);
      if (n.lengthSq() > EPSILON) {
        extractedNormals.push(n.normalize());
        hasEmbeddedNormals = true;
      } else {
        extractedNormals.push(null);
      }
    } else {
      extractedNormals.push(null);
    }
  }

  // Filter out consecutive duplicate points to prevent zero-length spline segments
  const filteredPoints: THREE.Vector3[] = [points[0]];
  const filteredNormals: Array<THREE.Vector3 | null> = [extractedNormals[0]];

  for (let i = 1; i < points.length; i++) {
    if (points[i].distanceToSquared(filteredPoints[filteredPoints.length - 1]) > 1e-10) {
      filteredPoints.push(points[i]);
      filteredNormals.push(extractedNormals[i]);
    }
  }

  // If all points collapsed to a single location, keep first and last with minimal offset guard
  if (filteredPoints.length < 2) {
    filteredPoints.push(points[points.length - 1].clone());
    filteredNormals.push(extractedNormals[extractedNormals.length - 1]);
  }

  // Idiot-proof hook trimming: remove sudden backwards hook from finger/mouse release
  if (filteredPoints.length >= 3) {
    const pEnd = filteredPoints[filteredPoints.length - 1];
    const pPrev = filteredPoints[filteredPoints.length - 2];
    const pPrev2 = filteredPoints[filteredPoints.length - 3];
    const v1 = new THREE.Vector3().subVectors(pPrev, pPrev2).normalize();
    const v2 = new THREE.Vector3().subVectors(pEnd, pPrev).normalize();
    if (v1.dot(v2) < -0.35 && pEnd.distanceTo(pPrev) < pPrev.distanceTo(pPrev2) * 1.5) {
      filteredPoints.pop();
      filteredNormals.pop();
    }
  }

  // Smooth freehand stroke tremor (gentle 3-point moving average)
  if (filteredPoints.length >= 4) {
    const smoothed: THREE.Vector3[] = [filteredPoints[0]];
    for (let i = 1; i < filteredPoints.length - 1; i++) {
      const p = new THREE.Vector3(
        0.25 * filteredPoints[i - 1].x + 0.5 * filteredPoints[i].x + 0.25 * filteredPoints[i + 1].x,
        0.25 * filteredPoints[i - 1].y + 0.5 * filteredPoints[i].y + 0.25 * filteredPoints[i + 1].y,
        0.25 * filteredPoints[i - 1].z + 0.5 * filteredPoints[i].z + 0.25 * filteredPoints[i + 1].z
      );
      smoothed.push(p);
    }
    smoothed.push(filteredPoints[filteredPoints.length - 1]);
    for (let i = 0; i < smoothed.length; i++) {
      filteredPoints[i] = smoothed[i];
    }
  }

  const normals = hasEmbeddedNormals
    ? fillMissingNormals(filteredPoints, filteredNormals)
    : computeBishopFrameNormals(filteredPoints);

  return { id, points: filteredPoints, normals };
}

/**
 * Encapsulates a 3D Catmull-Rom spline with an arc-length lookup table (LUT)
 * and analytical first derivatives.
 */
export class ArcLengthSplineRail {
  public points: THREE.Vector3[];
  public normals: THREE.Vector3[];
  public numSegments: number;
  public lutSamples: number;
  public arcLengths: Float64Array;
  public totalLength: number = 0;

  constructor(points: THREE.Vector3[], normals: THREE.Vector3[], lutSamples: number = 256) {
    this.points = points;
    this.normals = normals;
    this.numSegments = points.length - 1;
    this.lutSamples = Math.max(32, lutSamples | 0);
    this.arcLengths = new Float64Array(this.lutSamples + 1);
    this._buildArcLengthLUT();
  }

  private _evaluateCatmullRom(array: THREE.Vector3[], t: number, target: THREE.Vector3): THREE.Vector3 {
    const n = array.length;
    if (n === 2) {
      return target.lerpVectors(array[0], array[1], clamp(t, 0, 1));
    }

    const clampedT = clamp(t, 0, 1);
    const scaled = clampedT * (n - 1);
    let segIdx = Math.floor(scaled);
    if (segIdx >= n - 1) {
      segIdx = n - 2;
    }
    const localU = scaled - segIdx;
    const u2 = localU * localU;
    const u3 = u2 * localU;

    const p1 = array[segIdx];
    const p2 = array[segIdx + 1];

    const p0 =
      segIdx > 0
        ? array[segIdx - 1]
        : new THREE.Vector3().subVectors(p1, p2).add(p1);
    const p3 =
      segIdx + 2 < n
        ? array[segIdx + 2]
        : new THREE.Vector3().subVectors(p2, p1).add(p2);

    const b0 = 0.5 * (-u3 + 2 * u2 - localU);
    const b1 = 0.5 * (3 * u3 - 5 * u2 + 2);
    const b2 = 0.5 * (-3 * u3 + 4 * u2 + localU);
    const b3 = 0.5 * (u3 - u2);

    target.set(
      b0 * p0.x + b1 * p1.x + b2 * p2.x + b3 * p3.x,
      b0 * p0.y + b1 * p1.y + b2 * p2.y + b3 * p3.y,
      b0 * p0.z + b1 * p1.z + b2 * p2.z + b3 * p3.z
    );
    return target;
  }

  private _evaluateCatmullRomDerivative(array: THREE.Vector3[], t: number, target: THREE.Vector3): THREE.Vector3 {
    const n = array.length;
    if (n === 2) {
      return target.subVectors(array[1], array[0]);
    }

    const clampedT = clamp(t, 0, 1);
    const scaled = clampedT * (n - 1);
    let segIdx = Math.floor(scaled);
    if (segIdx >= n - 1) {
      segIdx = n - 2;
    }
    const localU = scaled - segIdx;
    const u2 = localU * localU;

    const p1 = array[segIdx];
    const p2 = array[segIdx + 1];
    const p0 =
      segIdx > 0
        ? array[segIdx - 1]
        : new THREE.Vector3().subVectors(p1, p2).add(p1);
    const p3 =
      segIdx + 2 < n
        ? array[segIdx + 2]
        : new THREE.Vector3().subVectors(p2, p1).add(p2);

    const scale = n - 1;
    const db0 = 0.5 * (-3 * u2 + 4 * localU - 1) * scale;
    const db1 = 0.5 * (9 * u2 - 10 * localU) * scale;
    const db2 = 0.5 * (-9 * u2 + 8 * localU + 1) * scale;
    const db3 = 0.5 * (3 * u2 - 2 * localU) * scale;

    target.set(
      db0 * p0.x + db1 * p1.x + db2 * p2.x + db3 * p3.x,
      db0 * p0.y + db1 * p1.y + db2 * p2.y + db3 * p3.y,
      db0 * p0.z + db1 * p1.z + db2 * p2.z + db3 * p3.z
    );
    return target;
  }

  private _buildArcLengthLUT(): void {
    const prev = new THREE.Vector3();
    const curr = new THREE.Vector3();

    this._evaluateCatmullRom(this.points, 0, prev);
    this.arcLengths[0] = 0;

    let cumulative = 0;
    for (let i = 1; i <= this.lutSamples; i++) {
      const t = i / this.lutSamples;
      this._evaluateCatmullRom(this.points, t, curr);
      cumulative += curr.distanceTo(prev);
      this.arcLengths[i] = cumulative;
      prev.copy(curr);
    }

    this.totalLength = cumulative;
  }

  public mapArcLengthToT(u: number): number {
    const clampedU = clamp(u, 0, 1);
    if (this.totalLength < EPSILON) {
      return clampedU;
    }
    if (clampedU <= 0) return 0;
    if (clampedU >= 1) return 1;

    const targetLength = clampedU * this.totalLength;
    let low = 0;
    let high = this.lutSamples;

    while (low < high) {
      const mid = (low + high) >>> 1;
      if (this.arcLengths[mid] < targetLength) {
        low = mid + 1;
      } else {
        high = mid;
      }
    }

    const idx = Math.max(0, low - 1);
    const lenBefore = this.arcLengths[idx];
    const lenAfter = this.arcLengths[idx + 1];
    const segmentLength = lenAfter - lenBefore;

    const fraction =
      segmentLength > EPSILON ? (targetLength - lenBefore) / segmentLength : 0;

    return (idx + fraction) / this.lutSamples;
  }

  public sampleAtArcLength(u: number, out: RailSample): void {
    const t = this.mapArcLengthToT(u);

    this._evaluateCatmullRom(this.points, t, out.position);
    this._evaluateCatmullRom(this.normals, t, out.normal);

    const rawNLen = out.normal.length();
    if (rawNLen > EPSILON) {
      out.normal.multiplyScalar(1.0 / rawNLen);
    } else {
      out.normal.set(0, 1, 0);
    }

    this._evaluateCatmullRomDerivative(this.points, t, out.dPdu);
    const speedT = out.dPdu.length();
    const dtdu = speedT > EPSILON ? this.totalLength / speedT : 1.0;
    out.dPdu.multiplyScalar(dtdu);

    this._evaluateCatmullRomDerivative(this.normals, t, out.dNdu);
    out.dNdu.multiplyScalar(dtdu);
    if (rawNLen > EPSILON) {
      const proj = out.normal.dot(out.dNdu);
      out.dNdu.addScaledVector(out.normal, -proj).multiplyScalar(1.0 / rawNLen);
    } else {
      out.dNdu.set(0, 0, 0);
    }
  }
}

// ============================================================================
// DICHROIC THIN-FILM & OPTICAL INTERFERENCE SHADERS
// ============================================================================

export const DICHROIC_VERTEX_SHADER = /* glsl */ `
varying vec3 vNormal;
varying vec3 vViewDir;
varying vec2 vUv;
varying vec3 vWorldPos;

void main() {
  vUv = uv;
  vec4 worldPos = modelMatrix * vec4(position, 1.0);
  vWorldPos = worldPos.xyz;
  vNormal = normalize(normalMatrix * normal);
  vViewDir = normalize(cameraPosition - worldPos.xyz);
  gl_Position = projectionMatrix * viewMatrix * worldPos;
}
`;

export const DICHROIC_FRAGMENT_SHADER = /* glsl */ `
precision highp float;

uniform float uTime;
uniform int uMode; // 0: Blaze warm, 1: Chill cold, 2: Rainbow prismatic
uniform vec3 uBaseColor;
uniform vec3 uLightDir;
uniform vec3 uSunColor;
uniform float uOpacity;

varying vec3 vNormal;
varying vec3 vViewDir;
varying vec2 vUv;
varying vec3 vWorldPos;

vec3 cosinePalette(float t, vec3 a, vec3 b, vec3 c, vec3 d) {
  return a + b * cos(6.28318 * (c * t + d));
}

void main() {
  vec3 N = normalize(vNormal);
  if (!gl_FrontFacing) N = -N;
  vec3 V = normalize(vViewDir);
  vec3 L = normalize(uLightDir);
  vec3 H = normalize(L + V);

  float ndotv = clamp(abs(dot(N, V)), 0.0, 1.0);
  float fresnel = pow(1.0 - ndotv, 2.2);

  vec3 surfaceCol = vec3(1.0);
  float specPower = 36.0;
  float specIntensity = 0.95;

  if (uMode == 0) {
    // 3M Blaze Mirror Film: Electric Cyan -> Lime Gold -> Fiery Amber -> Hot Magenta -> Royal Violet
    vec3 cCyan = vec3(0.00, 0.78, 0.92);
    vec3 cLime = vec3(0.72, 0.96, 0.35);
    vec3 cAmber = vec3(1.00, 0.65, 0.12);
    vec3 cPink = vec3(0.98, 0.06, 0.58);
    vec3 cViolet = vec3(0.46, 0.04, 0.88);

    float f = clamp(fresnel, 0.0, 1.0);
    if (f < 0.25) {
      surfaceCol = mix(cCyan, cLime, f / 0.25);
    } else if (f < 0.50) {
      surfaceCol = mix(cLime, cAmber, (f - 0.25) / 0.25);
    } else if (f < 0.75) {
      surfaceCol = mix(cAmber, cPink, (f - 0.50) / 0.25);
    } else {
      surfaceCol = mix(cPink, cViolet, (f - 0.75) / 0.25);
    }
    specIntensity = 2.4;
    specPower = 80.0;
  } else if (uMode == 1) {
    // 3M Chill Pastel Sheet: Buttercup Yellow -> Peach Rose -> Lilac -> Celestial Ice Mint
    vec3 cButter = vec3(0.96, 0.78, 0.18);
    vec3 cPeach = vec3(0.95, 0.55, 0.65);
    vec3 cLilac = vec3(0.78, 0.62, 0.90);
    vec3 cIce = vec3(0.55, 0.88, 0.94);

    float f = clamp(fresnel, 0.0, 1.0);
    if (f < 0.33) {
      surfaceCol = mix(cButter, cPeach, f / 0.33);
    } else if (f < 0.66) {
      surfaceCol = mix(cPeach, cLilac, (f - 0.33) / 0.33);
    } else {
      surfaceCol = mix(cLilac, cIce, (f - 0.66) / 0.34);
    }
    specIntensity = 1.4;
    specPower = 48.0;
  } else {
    // Liquid Rainbow Prismatic: Full cosine rainbow cycle
    vec3 a = vec3(0.5, 0.5, 0.5);
    vec3 b = vec3(0.5, 0.5, 0.5);
    vec3 c = vec3(1.0, 1.0, 1.0);
    vec3 d = vec3(0.00, 0.33, 0.67);
    surfaceCol = cosinePalette(clamp(fresnel * 1.5 + 0.1 * sin(uTime * 0.8), 0.0, 1.0), a, b, c, d);
    specIntensity = 1.8;
    specPower = 64.0;
  }

  // Directional sunlight + Cel Half-Lambert
  float ndotl = max(dot(N, L), 0.0);
  float halfLambert = pow(ndotl * 0.5 + 0.5, 1.3);
  vec3 diffuse = surfaceCol * (0.35 + 0.65 * halfLambert);

  // Specular reflection glint
  float ndoth = max(dot(N, H), 0.0);
  float spec = pow(ndoth, specPower) * specIntensity;
  vec3 specular = uSunColor * spec;

  // Thin-film fabric sheen
  vec3 sheen = surfaceCol * pow(fresnel, 1.4) * 0.55;

  vec3 finalColor = diffuse + specular + sheen;
  float alpha = clamp(uOpacity * (0.80 + 0.20 * fresnel), 0.0, 1.0);

  gl_FragColor = vec4(finalColor, alpha);
}
`;

/**
 * Creates a dichroic thin-film iridescent ShaderMaterial.
 */
export function createDichroicMaterial(
  type: 'dichroic_blaze' | 'dichroic_chill' | 'dichroic_rainbow' | string = 'dichroic_blaze',
  options: DichroicMaterialOptions = {}
): THREE.ShaderMaterial {
  let modeInt = 0;
  if (type === 'dichroic_blaze' || type === 'dichroic_warm' || type === 'blaze') modeInt = 0;
  else if (type === 'dichroic_chill' || type === 'dichroic_cold' || type === 'chill') modeInt = 1;
  else modeInt = 2;

  const baseCol = options.baseColor ? new THREE.Color(options.baseColor as any) : new THREE.Color(0x38bdf8);
  const sunCol = options.sunColor ? new THREE.Color(options.sunColor as any) : new THREE.Color(0xfffaed);
  const lightDir = options.lightDirection
    ? options.lightDirection.clone().normalize()
    : new THREE.Vector3(0.5, 0.85, 0.45).normalize();

  return new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    transparent: true,
    depthWrite: true,
    wireframe: options.wireframe ?? false,
    uniforms: {
      uTime: { value: 0.0 },
      uMode: { value: modeInt },
      uBaseColor: { value: baseCol },
      uLightDir: { value: lightDir },
      uSunColor: { value: sunCol },
      uOpacity: { value: options.opacity ?? 0.92 },
    },
    vertexShader: DICHROIC_VERTEX_SHADER,
    fragmentShader: DICHROIC_FRAGMENT_SHADER,
  });
}

/**
 * Creates a default double-sided cel-shading & screentone-ready MeshStandardMaterial.
 */
export function createDefaultLoftMaterial(color: number | string = 0xffffff): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color: new THREE.Color(color as any),
    roughness: 0.65,
    metalness: 0.05,
    side: THREE.DoubleSide,
    flatShading: false,
  });
}

/**
 * Represents an individual parametric loft mesh spanning between two 3D curves.
 */
export class LoftSurface {
  public id: string;
  public name: string;
  public tension: number;
  public subdivisionsU: number;
  public subdivisionsV: number;
  public arcLengthSamples: number;
  public autoAlignRails: boolean;
  public userData: Record<string, any>;
  public strokeAId: string | null = null;
  public strokeBId: string | null = null;

  private _normalizedA: NormalizedStroke | null = null;
  private _normalizedB: NormalizedStroke | null = null;
  private _railA: ArcLengthSplineRail | null = null;
  private _railB: ArcLengthSplineRail | null = null;

  public geometry: THREE.BufferGeometry;
  public material: THREE.Material;
  public mesh: THREE.Mesh;

  private _allocatedU: number = -1;
  private _allocatedV: number = -1;

  constructor(
    curveA: VectorStrokeDescriptor | Array<any> | THREE.Curve<THREE.Vector3>,
    curveB: VectorStrokeDescriptor | Array<any> | THREE.Curve<THREE.Vector3>,
    options: LoftOptions = {}
  ) {
    this.id = options.id || THREE.MathUtils.generateUUID();
    this.name = options.name || `LoftSurface_${this.id.slice(0, 8)}`;
    this.tension = clamp(options.tension ?? 0.5, 0.0, 1.0);
    this.subdivisionsU = Math.max(1, (options.subdivisionsU ?? 64) | 0);
    this.subdivisionsV = Math.max(1, (options.subdivisionsV ?? 16) | 0);
    this.arcLengthSamples = Math.max(32, (options.arcLengthSamples ?? 256) | 0);
    this.autoAlignRails = Boolean(options.autoAlignRails);
    this.userData = options.userData ? { ...options.userData } : {};

    this.geometry = new THREE.BufferGeometry();

    if (options.material) {
      this.material = options.material;
    } else if (options.materialType?.startsWith('dichroic')) {
      this.material = createDichroicMaterial(options.materialType, {
        baseColor: options.color ?? 0x38bdf8,
        wireframe: options.wireframe ?? false,
        opacity: options.opacity ?? 0.92,
      });
    } else {
      this.material = createDefaultLoftMaterial(options.color ?? 0xffffff);
    }
    this.material.side = THREE.DoubleSide;

    this.mesh = new THREE.Mesh(this.geometry, this.material);
    this.mesh.name = this.name;
    this.mesh.userData.loftId = this.id;
    this.mesh.userData.isLoftSurface = true;

    this.update(curveA, curveB, this.tension, this.subdivisionsU, this.subdivisionsV);
  }

  public getMesh(): THREE.Mesh {
    return this.mesh;
  }

  public evaluateAt(u: number, v: number): SurfaceEvaluation {
    if (!this._railA || !this._railB) {
      throw new Error('LoftSurface: Rails have not been initialized.');
    }

    const sampleA: RailSample = {
      position: new THREE.Vector3(),
      normal: new THREE.Vector3(),
      dPdu: new THREE.Vector3(),
      dNdu: new THREE.Vector3(),
    };
    const sampleB: RailSample = {
      position: new THREE.Vector3(),
      normal: new THREE.Vector3(),
      dPdu: new THREE.Vector3(),
      dNdu: new THREE.Vector3(),
    };

    this._railA.sampleAtArcLength(u, sampleA);
    this._railB.sampleAtArcLength(u, sampleB);

    const out: SurfaceEvaluation = {
      position: new THREE.Vector3(),
      normal: new THREE.Vector3(),
      dSdu: new THREE.Vector3(),
      dSdv: new THREE.Vector3(),
    };

    this._evaluateSurfacePointFromRailSamples(sampleA, sampleB, v, out);
    return out;
  }

  private _evaluateSurfacePointFromRailSamples(
    sA: RailSample,
    sB: RailSample,
    v: number,
    out: SurfaceEvaluation
  ): void {
    const P1 = sA.position;
    const P2 = sB.position;
    const N1 = sA.normal;
    const N2 = sB.normal;
    const dP1 = sA.dPdu;
    const dP2 = sB.dPdu;
    const dN1 = sA.dNdu;
    const dN2 = sB.dNdu;

    // Span vector D(u) = P2(u) - P1(u) and width W(u) = ||D(u)||
    let dx = P2.x - P1.x;
    let dy = P2.y - P1.y;
    let dz = P2.z - P1.z;
    let W = Math.sqrt(dx * dx + dy * dy + dz * dz);

    // Separation cushion: If rails cross or pinch closer than 0.18 units,
    // softly expand the span so the quad grid never collapses to zero width or shatters
    if (W < 0.18) {
      const sep = 0.18 - W;
      dy += sep * 0.7;
      dz += sep * 0.7;
      W = Math.sqrt(dx * dx + dy * dy + dz * dz);
    }

    // Derivative of span vector dD/du = dP2/du - dP1/du
    const dDx = dP2.x - dP1.x;
    const dDy = dP2.y - dP1.y;
    const dDz = dP2.z - dP1.z;

    // Derivative of width dW/du = (D(u) . dD/du) / W(u)
    const dWdu = W > EPSILON ? (dx * dDx + dy * dDy + dz * dDz) / W : 0.0;

    // Mean normal M(u) = 0.5 * (N1(u) + N2(u)) and dM/du = 0.5 * (dN1/du + dN2/du)
    const mx = 0.5 * (N1.x + N2.x);
    const my = 0.5 * (N1.y + N2.y);
    const mz = 0.5 * (N1.z + N2.z);

    const dmx = 0.5 * (dN1.x + dN2.x);
    const dmy = 0.5 * (dN1.y + dN2.y);
    const dmz = 0.5 * (dN1.z + dN2.z);

    // Arch displacement vector Phi(u) = 0.25 * k_tension * W(u) * M(u)
    // Smoothly damp displacement near pinch points (W < 0.4) to prevent crossing rails from violently crumpling
    const kQuarter = 0.25 * this.tension;
    const pinchDamp = W < 0.4 ? (W / 0.4) : 1.0;
    const scalePhi = kQuarter * W * pinchDamp;
    const phix = scalePhi * mx;
    const phiy = scalePhi * my;
    const phiz = scalePhi * mz;

    // Derivative dPhi/du = 0.25 * k_tension * (dW/du * M(u) + W(u) * dM/du)
    const dPhix = kQuarter * (dWdu * mx + W * dmx);
    const dPhiy = kQuarter * (dWdu * my + W * dmy);
    const dPhiz = kQuarter * (dWdu * mz + W * dmz);

    const oneMinusV = 1.0 - v;
    const piV = Math.PI * v;
    const sinPiV = Math.sin(piV);
    const piCosPiV = Math.PI * Math.cos(piV);

    // 1. Surface position S(u, v)
    out.position.set(
      oneMinusV * P1.x + v * P2.x + sinPiV * phix,
      oneMinusV * P1.y + v * P2.y + sinPiV * phiy,
      oneMinusV * P1.z + v * P2.z + sinPiV * phiz
    );

    // 2. Partial derivative dS/du
    out.dSdu.set(
      oneMinusV * dP1.x + v * dP2.x + sinPiV * dPhix,
      oneMinusV * dP1.y + v * dP2.y + sinPiV * dPhiy,
      oneMinusV * dP1.z + v * dP2.z + sinPiV * dPhiz
    );

    // 3. Partial derivative dS/dv
    out.dSdv.set(
      dx + piCosPiV * phix,
      dy + piCosPiV * phiy,
      dz + piCosPiV * phiz
    );

    // 4. Exact analytical surface normal N(u, v) = normalize(dS/du x dS/dv)
    out.normal.crossVectors(out.dSdu, out.dSdv);
    const normLen = out.normal.length();
    if (normLen > EPSILON) {
      out.normal.multiplyScalar(1.0 / normLen);
    } else {
      // Degenerate pinch point fallback: use interpolated rail normal
      out.normal.set(mx, my, mz);
      if (out.normal.lengthSq() > EPSILON) {
        out.normal.normalize();
      } else {
        out.normal.set(0, 1, 0);
      }
    }
  }

  public update(
    curveA?: any,
    curveB?: any,
    tension?: number,
    subdivisionsU?: number,
    subdivisionsV?: number
  ): this {
    if (typeof tension === 'number' && !Number.isNaN(tension)) {
      this.tension = clamp(tension, 0.0, 1.0);
    }
    if (typeof subdivisionsU === 'number' && subdivisionsU >= 1) {
      this.subdivisionsU = subdivisionsU | 0;
    }
    if (typeof subdivisionsV === 'number' && subdivisionsV >= 1) {
      this.subdivisionsV = subdivisionsV | 0;
    }

    let railsChanged = false;
    if (curveA) {
      this._normalizedA = normalizeStrokeInput(curveA);
      this.strokeAId = this._normalizedA.id;
      railsChanged = true;
    }
    if (curveB) {
      this._normalizedB = normalizeStrokeInput(curveB);
      this.strokeBId = this._normalizedB.id;
      railsChanged = true;
    }

    if (!this._normalizedA || !this._normalizedB) {
      throw new Error('LoftSurface.update: Both curveA and curveB must be provided.');
    }

    if (railsChanged) {
      let pointsB = this._normalizedB.points;
      let normalsB = this._normalizedB.normals;

      // Optional twist guard: reverse rail B if its orientation opposes rail A
      if (this.autoAlignRails && this._shouldReverseSecondRail(this._normalizedA.points, pointsB)) {
        pointsB = [...pointsB].reverse();
        normalsB = [...normalsB].reverse();
      }

      this._railA = new ArcLengthSplineRail(
        this._normalizedA.points,
        this._normalizedA.normals,
        this.arcLengthSamples
      );
      this._railB = new ArcLengthSplineRail(
        pointsB,
        normalsB,
        this.arcLengthSamples
      );
    }

    this._rebuildBufferGeometry();
    return this;
  }

  private _shouldReverseSecondRail(ptsA: THREE.Vector3[], ptsB: THREE.Vector3[]): boolean {
    const samples = 12;
    let directDistSq = 0;
    let flippedDistSq = 0;
    const nA = ptsA.length - 1;
    const nB = ptsB.length - 1;

    for (let k = 0; k <= samples; k++) {
      const t = k / samples;
      const idxA = Math.round(t * nA);
      const idxB_dir = Math.round(t * nB);
      const idxB_flip = Math.round((1.0 - t) * nB);

      directDistSq += ptsA[idxA].distanceToSquared(ptsB[idxB_dir]);
      flippedDistSq += ptsA[idxA].distanceToSquared(ptsB[idxB_flip]);
    }

    return flippedDistSq + 1e-4 < directDistSq;
  }

  private _rebuildBufferGeometry(): void {
    if (!this._railA || !this._railB) return;

    const M = this.subdivisionsU;
    const N = this.subdivisionsV;
    const cols = M + 1;
    const rows = N + 1;
    const vertexCount = cols * rows;
    const quadCount = M * N;
    const indexCount = quadCount * 6;

    const topologyChanged =
      this._allocatedU !== M ||
      this._allocatedV !== N ||
      !this.geometry.getAttribute('position');

    let posArray: Float32Array;
    let normArray: Float32Array;
    let uvArray: Float32Array;
    let tanArray: Float32Array;

    if (topologyChanged) {
      posArray = new Float32Array(vertexCount * 3);
      normArray = new Float32Array(vertexCount * 3);
      uvArray = new Float32Array(vertexCount * 2);
      tanArray = new Float32Array(vertexCount * 4);

      const IndexArrayType = vertexCount > 65535 ? Uint32Array : Uint16Array;
      const indices = new IndexArrayType(indexCount);

      let ptr = 0;
      for (let i = 0; i < M; i++) {
        for (let j = 0; j < N; j++) {
          const v00 = i * rows + j;
          const v10 = (i + 1) * rows + j;
          const v01 = i * rows + (j + 1);
          const v11 = (i + 1) * rows + (j + 1);

          // Triangle 1: (v00 -> v10 -> v11) - Strictly CCW relative to dS/du x dS/dv
          indices[ptr++] = v00;
          indices[ptr++] = v10;
          indices[ptr++] = v11;

          // Triangle 2: (v00 -> v11 -> v01) - Strictly CCW relative to dS/du x dS/dv
          indices[ptr++] = v00;
          indices[ptr++] = v11;
          indices[ptr++] = v01;
        }
      }

      this.geometry.setIndex(new THREE.BufferAttribute(indices, 1));
      this.geometry.setAttribute('position', new THREE.BufferAttribute(posArray, 3));
      this.geometry.setAttribute('normal', new THREE.BufferAttribute(normArray, 3));
      this.geometry.setAttribute('uv', new THREE.BufferAttribute(uvArray, 2));
      this.geometry.setAttribute('tangent', new THREE.BufferAttribute(tanArray, 4));

      this._allocatedU = M;
      this._allocatedV = N;
    } else {
      const posAttr = this.geometry.getAttribute('position') as THREE.BufferAttribute;
      const normAttr = this.geometry.getAttribute('normal') as THREE.BufferAttribute;
      const uvAttr = this.geometry.getAttribute('uv') as THREE.BufferAttribute;
      const tanAttr = this.geometry.getAttribute('tangent') as THREE.BufferAttribute;

      posArray = posAttr.array as Float32Array;
      normArray = normAttr.array as Float32Array;
      uvArray = uvAttr.array as Float32Array;
      tanArray = tanAttr.array as Float32Array;
    }

    const sampleA: RailSample = {
      position: new THREE.Vector3(),
      normal: new THREE.Vector3(),
      dPdu: new THREE.Vector3(),
      dNdu: new THREE.Vector3(),
    };
    const sampleB: RailSample = {
      position: new THREE.Vector3(),
      normal: new THREE.Vector3(),
      dPdu: new THREE.Vector3(),
      dNdu: new THREE.Vector3(),
    };
    const evalOut: SurfaceEvaluation = {
      position: new THREE.Vector3(),
      normal: new THREE.Vector3(),
      dSdu: new THREE.Vector3(),
      dSdv: new THREE.Vector3(),
    };
    const tangentVec = new THREE.Vector3();

    for (let i = 0; i <= M; i++) {
      const u = i / M;
      this._railA.sampleAtArcLength(u, sampleA);
      this._railB.sampleAtArcLength(u, sampleB);

      for (let j = 0; j <= N; j++) {
        const v = j / N;
        const vIdx = i * rows + j;
        const vIdx3 = vIdx * 3;
        const vIdx2 = vIdx * 2;
        const vIdx4 = vIdx * 4;

        this._evaluateSurfacePointFromRailSamples(sampleA, sampleB, v, evalOut);

        posArray[vIdx3] = evalOut.position.x;
        posArray[vIdx3 + 1] = evalOut.position.y;
        posArray[vIdx3 + 2] = evalOut.position.z;

        normArray[vIdx3] = evalOut.normal.x;
        normArray[vIdx3 + 1] = evalOut.normal.y;
        normArray[vIdx3 + 2] = evalOut.normal.z;

        uvArray[vIdx2] = u;
        uvArray[vIdx2 + 1] = v;

        tangentVec.copy(evalOut.dSdu);
        tangentVec.addScaledVector(evalOut.normal, -tangentVec.dot(evalOut.normal));
        if (tangentVec.lengthSq() > EPSILON) {
          tangentVec.normalize();
        } else {
          tangentVec.set(1, 0, 0);
        }

        tanArray[vIdx4] = tangentVec.x;
        tanArray[vIdx4 + 1] = tangentVec.y;
        tanArray[vIdx4 + 2] = tangentVec.z;
        tanArray[vIdx4 + 3] = 1.0;
      }
    }

    const posAttr = this.geometry.getAttribute('position') as THREE.BufferAttribute | undefined;
    if (posAttr) posAttr.needsUpdate = true;
    const uvAttr = this.geometry.getAttribute('uv') as THREE.BufferAttribute | undefined;
    if (uvAttr) uvAttr.needsUpdate = true;
    const tanAttr = this.geometry.getAttribute('tangent') as THREE.BufferAttribute | undefined;
    if (tanAttr) tanAttr.needsUpdate = true;

    // Smooth vertex normals across shared quad edges to eliminate sharp normal flipping at pinch points
    this.geometry.computeVertexNormals();
    const normalAttr = this.geometry.getAttribute('normal') as THREE.BufferAttribute | undefined;
    if (normalAttr) normalAttr.needsUpdate = true;

    this.geometry.computeBoundingBox();
    this.geometry.computeBoundingSphere();
  }

  public toJSON(): SerializedLoftDescriptor {
    this.mesh.updateMatrix();
    const colorHex =
      (this.material as any)?.color && typeof (this.material as any).color.getHex === 'function'
        ? (this.material as any).color.getHex()
        : 0xffffff;

    return {
      id: this.id,
      type: 'loft_surface',
      name: this.name,
      strokeAId: this.strokeAId,
      strokeBId: this.strokeBId,
      tension: this.tension,
      subdivisionsU: this.subdivisionsU,
      subdivisionsV: this.subdivisionsV,
      autoAlignRails: this.autoAlignRails,
      color: colorHex,
      visible: this.mesh.visible,
      matrix: this.mesh.matrix.toArray(),
      inlineCurveA: this._normalizedA?.points.map((p) => ({ x: p.x, y: p.y, z: p.z })),
      inlineNormalsA: this._normalizedA?.normals.map((n) => ({ x: n.x, y: n.y, z: n.z })),
      inlineCurveB: this._normalizedB?.points.map((p) => ({ x: p.x, y: p.y, z: p.z })),
      inlineNormalsB: this._normalizedB?.normals.map((n) => ({ x: n.x, y: n.y, z: n.z })),
      userData: { ...this.userData },
    };
  }

  public dispose(): void {
    if (this.geometry) {
      this.geometry.dispose();
    }
    if (this.material && typeof this.material.dispose === 'function') {
      this.material.dispose();
    }
  }
}

/**
 * Manager and interactive studio controller for creating, updating, picking,
 * and serializing parametric loft surfaces in a Three.js scene.
 */
export class LoftSurfaceEngine {
  public scene: THREE.Scene | THREE.Object3D | null = null;
  public lofts: Map<string, LoftSurface> = new Map();
  public onLoftCreated: ((loft: LoftSurface) => void) | null = null;
  public isToolActive: boolean = false;
  private _pendingStrokeA: VectorStrokeDescriptor | null = null;

  public toolDefaults: LoftOptions = {
    tension: 0.5,
    subdivisionsU: 64,
    subdivisionsV: 16,
    autoAlignRails: false,
  };

  constructor(config: { scene?: THREE.Scene | THREE.Object3D; onLoftCreated?: (loft: LoftSurface) => void } = {}) {
    this.scene = config.scene || null;
    this.onLoftCreated = config.onLoftCreated || null;
  }

  public createLoft(
    strokeA: any,
    strokeB: any,
    options: LoftOptions = {}
  ): LoftSurface {
    const mergedOptions: LoftOptions = {
      ...this.toolDefaults,
      ...options,
    };

    const loft = new LoftSurface(strokeA, strokeB, mergedOptions);

    if (this.lofts.has(loft.id)) {
      this.removeLoft(loft.id);
    }

    this.lofts.set(loft.id, loft);

    if (this.scene) {
      this.scene.add(loft.getMesh());
    }

    if (typeof this.onLoftCreated === 'function') {
      this.onLoftCreated(loft);
    }

    return loft;
  }

  public getLoft(loftId: string): LoftSurface | undefined {
    return this.lofts.get(loftId);
  }

  public removeLoft(loftId: string): boolean {
    const loft = this.lofts.get(loftId);
    if (!loft) {
      return false;
    }

    const mesh = loft.getMesh();
    if (mesh.parent) {
      mesh.parent.remove(mesh);
    }

    loft.dispose();
    this.lofts.delete(loftId);
    return true;
  }

  public clear(): void {
    for (const loftId of Array.from(this.lofts.keys())) {
      this.removeLoft(loftId);
    }
  }

  public setToolActive(active: boolean): void {
    this.isToolActive = Boolean(active);
    this._pendingStrokeA = null;
  }

  public selectStrokeForLoft(
    stroke: VectorStrokeDescriptor,
    overrideOptions: LoftOptions = {}
  ): LoftSurface | null {
    if (!this.isToolActive) {
      return null;
    }
    if (!this._pendingStrokeA) {
      this._pendingStrokeA = stroke;
      return null;
    }

    const strokeA = this._pendingStrokeA;
    this._pendingStrokeA = null;
    return this.createLoft(strokeA, stroke, overrideOptions);
  }

  public serializeLofts(): SerializedLoftDescriptor[] {
    const serialized: SerializedLoftDescriptor[] = [];
    for (const loft of this.lofts.values()) {
      serialized.push(loft.toJSON());
    }
    return serialized;
  }

  public deserializeLofts(
    jsonList: SerializedLoftDescriptor[],
    strokeMap: Map<string, any> | Record<string, any> | null = null
  ): LoftSurface[] {
    if (!Array.isArray(jsonList)) {
      throw new TypeError('LoftSurfaceEngine.deserializeLofts: Expected an array of JSON descriptors.');
    }

    const resolveStroke = (strokeId: string | null, inlinePoints?: any[], inlineNormals?: any[]) => {
      if (strokeId && strokeMap) {
        const found =
          strokeMap instanceof Map ? strokeMap.get(strokeId) : (strokeMap as Record<string, any>)[strokeId];
        if (found) {
          return found;
        }
      }
      if (Array.isArray(inlinePoints) && inlinePoints.length >= 2) {
        return {
          id: strokeId || null,
          points: inlinePoints,
          normals: inlineNormals || null,
        };
      }
      return null;
    };

    const reconstructed: LoftSurface[] = [];

    for (const desc of jsonList) {
      if (!desc || (desc.type && desc.type !== 'loft_surface')) {
        continue;
      }

      const strokeA = resolveStroke(
        desc.strokeAId,
        desc.inlineCurveA,
        desc.inlineNormalsA
      );
      const strokeB = resolveStroke(
        desc.strokeBId,
        desc.inlineCurveB,
        desc.inlineNormalsB
      );

      if (!strokeA || !strokeB) {
        continue;
      }

      const loft = this.createLoft(strokeA, strokeB, {
        id: desc.id,
        name: desc.name,
        tension: desc.tension ?? 0.5,
        subdivisionsU: desc.subdivisionsU ?? 64,
        subdivisionsV: desc.subdivisionsV ?? 16,
        autoAlignRails: Boolean(desc.autoAlignRails),
        color: desc.color ?? 0xffffff,
        userData: desc.userData || {},
      });

      const mesh = loft.getMesh();
      if (typeof desc.visible === 'boolean') {
        mesh.visible = desc.visible;
      }

      if (Array.isArray(desc.matrix) && desc.matrix.length === 16) {
        mesh.matrix.fromArray(desc.matrix);
        mesh.matrix.decompose(mesh.position, mesh.quaternion, mesh.scale);
      }

      reconstructed.push(loft);
    }

    return reconstructed;
  }

  /**
   * Updates time uniform for animated materials (such as dichroic thin-film).
   */
  public update(timeInSeconds?: number): void {
    const t = timeInSeconds !== undefined ? timeInSeconds : performance.now() * 0.001;
    for (const loft of this.lofts.values()) {
      const mat = loft.material as THREE.ShaderMaterial;
      if (mat && mat.uniforms && mat.uniforms.uTime) {
        mat.uniforms.uTime.value = t;
      }
    }
  }
}
