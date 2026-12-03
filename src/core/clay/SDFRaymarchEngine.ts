/**
 * SDFRaymarchEngine.ts
 * Real-time WebGL2 Signed Distance Field (SDF) Sphere-Tracing & Organic Clay Sculpting Engine.
 */

import * as THREE from 'three';
import { buildClayMesh } from './clayMesh';

const VERTEX_SHADER_SOURCE = `#version 300 es
precision highp float;

out vec2 vUv;

void main() {
  // Full-screen oversized triangle (eliminates 2x2 quad diagonal overshading)
  vec2 vertices[3] = vec2[3](
    vec2(-1.0, -1.0),
    vec2( 3.0, -1.0),
    vec2(-1.0,  3.0)
  );
  vec2 pos = vertices[gl_VertexID];
  vUv = pos * 0.5 + 0.5;
  gl_Position = vec4(pos, 0.0, 1.0);
}
`;

const FRAGMENT_SHADER_SOURCE = `#version 300 es
precision highp float;

in vec2 vUv;
out vec4 fragColor;

#define MAX_CAPSULES 128
#define MAX_STEPS 96
#define MAX_DIST 50.0
#define SURF_DIST 0.0012

// 16-byte aligned std140 UBO structure (48 bytes per capsule)
struct CapsuleData {
  vec4 p0_radius; // .xyz = start point a, .w = radius r
  vec4 p1_op;     // .xyz = end point b, .w = boolean op (0.0 = smin union, 1.0 = ssub carve)
  vec4 color;     // .xyz = linear RGB, .w = unused
};

layout(std140) uniform CapsuleBlock {
  CapsuleData uCapsules[MAX_CAPSULES];
};

uniform int uCapsuleCount;
uniform float uSmoothness;
uniform float uTime;
uniform vec2 uResolution;
uniform int uShowBaseClay;
uniform vec4 uBoundingSphere; // .xyz = center, .w = radius (acceleration culling)

// Camera uniforms
uniform vec3 uCamPos;
uniform vec3 uCamForward;
uniform vec3 uCamRight;
uniform vec3 uCamUp;
uniform float uTanHalfFov;

// ============================================================================
// 1. CORE DISTANCE FIELD PRIMITIVES
// ============================================================================

// Sphere: sdSphere(p, r) = length(p) - r
float sdSphere(vec3 p, float r) {
  return length(p) - r;
}

// Capsule (Line segment with radius):
// sdCapsule(p, a, b, r) = || p - a - (b - a) * clamp(((p - a) . (b - a)) / ||b - a||^2, 0.0, 1.0) || - r
float sdCapsule(vec3 p, vec3 a, vec3 b, float r) {
  vec3 pa = p - a;
  vec3 ba = b - a;
  float baba = max(dot(ba, ba), 1e-6);
  float h = clamp(dot(pa, ba) / baba, 0.0, 1.0);
  return length(pa - ba * h) - r;
}

// Rounded Box: sdRoundBox(p, b, r)
float sdRoundBox(vec3 p, vec3 b, float r) {
  vec3 q = abs(p) - b;
  return length(max(q, 0.0)) + min(max(q.x, max(q.y, q.z)), 0.0) - r;
}

// Torus: sdTorus(p, t)
float sdTorus(vec3 p, vec2 t) {
  vec2 q = vec2(length(p.xz) - t.x, p.y);
  return length(q) - t.y;
}

// ============================================================================
// 2. SMOOTH BOOLEAN BLENDING OPERATORS
// ============================================================================

// Polynomial Smooth Minimum (smin)
float smin(float a, float b, float k) {
  float kSafe = max(k, 0.0001);
  float h = max(kSafe - abs(a - b), 0.0) / kSafe;
  return min(a, b) - h * h * kSafe * (1.0 / 4.0);
}

// Smooth Subtraction (Carving holes into clay)
float ssub(float d1, float d2, float k) {
  float kSafe = max(k, 0.0001);
  float h = clamp(0.5 - 0.5 * (d2 + d1) / kSafe, 0.0, 1.0);
  return mix(d2, -d1, h) + kSafe * h * (1.0 - h);
}

// Color-aware Polynomial Smooth Minimum: returns vec4(blendedRGB, sminDist)
vec4 sminColor(vec4 a, vec4 b, float k) {
  float kSafe = max(k, 0.0001);
  float h = clamp(0.5 + 0.5 * (b.w - a.w) / kSafe, 0.0, 1.0);
  float d = mix(b.w, a.w, h) - kSafe * h * (1.0 - h);
  vec3 col = mix(b.rgb, a.rgb, h);
  return vec4(col, d);
}

// Color-aware Smooth Subtraction (carves d1 from d2 while tinting the carved cavity)
vec4 ssubColor(vec4 d1, vec4 d2, float k) {
  float kSafe = max(k, 0.0001);
  float h = clamp(0.5 - 0.5 * (d2.w + d1.w) / kSafe, 0.0, 1.0);
  float d = mix(d2.w, -d1.w, h) + kSafe * h * (1.0 - h);
  vec3 col = mix(d2.rgb, d1.rgb, h);
  return vec4(col, d);
}

// 2D rotation helper
mat2 rot2D(float angle) {
  float s = sin(angle);
  float c = cos(angle);
  return mat2(c, -s, s, c);
}

// ============================================================================
// 3. SCENE SDF EVALUATION (GEOMETRY & MATERIAL)
// ============================================================================

// Pure distance field evaluation used in tight loops (raymarching, shadows, normals, AO)
float map(vec3 p) {
  float d = MAX_DIST;
  float k = uSmoothness;

  if (uShowBaseClay == 1) {
    // Organic rounded clay pedestal
    float dBox = sdRoundBox(p - vec3(0.0, -0.55, 0.0), vec3(0.95, 0.35, 0.95), 0.22);

    // Tilted torus melting into pedestal
    vec3 pTorus = p - vec3(0.0, 0.15, 0.0);
    pTorus.xy *= rot2D(0.35 * sin(uTime * 0.5));
    pTorus.yz *= rot2D(0.45);
    float dTorus = sdTorus(pTorus, vec2(0.72, 0.24));

    // Orbiting metaball droplet fusing smoothly
    vec3 blobPos = vec3(
      sin(uTime * 1.1) * 0.85,
      0.25 + cos(uTime * 1.5) * 0.35,
      cos(uTime * 0.9) * 0.85
    );
    float dSphere = sdSphere(p - blobPos, 0.38);

    // Smooth boolean unions
    d = smin(dBox, dTorus, k);
    d = smin(d, dSphere, k);

    // Smooth boolean subtraction (carving an organic cavity into the volume)
    vec3 carvePos = vec3(
      cos(uTime * 0.8) * 0.55,
      0.15 + sin(uTime * 1.2) * 0.25,
      sin(uTime * 0.8) * 0.55
    );
    float dCarve = sdSphere(p - carvePos, 0.44);
    d = ssub(dCarve, d, k * 0.85);
  }

  // Interactive user-drawn 3D capsules
  for (int i = 0; i < MAX_CAPSULES; i++) {
    if (i >= uCapsuleCount) break;
    vec4 p0r = uCapsules[i].p0_radius;
    vec4 p1op = uCapsules[i].p1_op;
    float dCap = sdCapsule(p, p0r.xyz, p1op.xyz, p0r.w);

    if (p1op.w < 0.5) {
      d = (d >= MAX_DIST - 1.0) ? dCap : smin(d, dCap, k);
    } else {
      d = ssub(dCap, d, k);
    }
  }

  return d;
}

// Evaluates blended surface color at hit point
vec3 mapColor(vec3 p) {
  vec4 res = vec4(0.82, 0.46, 0.34, MAX_DIST); // Warm terracotta clay default
  float k = uSmoothness;

  if (uShowBaseClay == 1) {
    float dBox = sdRoundBox(p - vec3(0.0, -0.55, 0.0), vec3(0.95, 0.35, 0.95), 0.22);
    res = vec4(0.78, 0.42, 0.32, dBox);

    vec3 pTorus = p - vec3(0.0, 0.15, 0.0);
    pTorus.xy *= rot2D(0.35 * sin(uTime * 0.5));
    pTorus.yz *= rot2D(0.45);
    float dTorus = sdTorus(pTorus, vec2(0.72, 0.24));
    res = sminColor(res, vec4(0.88, 0.64, 0.42, dTorus), k);

    vec3 blobPos = vec3(
      sin(uTime * 1.1) * 0.85,
      0.25 + cos(uTime * 1.5) * 0.35,
      cos(uTime * 0.9) * 0.85
    );
    float dSphere = sdSphere(p - blobPos, 0.38);
    res = sminColor(res, vec4(0.35, 0.72, 0.68, dSphere), k);

    vec3 carvePos = vec3(
      cos(uTime * 0.8) * 0.55,
      0.15 + sin(uTime * 1.2) * 0.25,
      sin(uTime * 0.8) * 0.55
    );
    float dCarve = sdSphere(p - carvePos, 0.44);
    res = ssubColor(vec4(0.92, 0.32, 0.38, dCarve), res, k * 0.85);
  }

  for (int i = 0; i < MAX_CAPSULES; i++) {
    if (i >= uCapsuleCount) break;
    vec4 p0r = uCapsules[i].p0_radius;
    vec4 p1op = uCapsules[i].p1_op;
    vec3 col = uCapsules[i].color.rgb;
    float dCap = sdCapsule(p, p0r.xyz, p1op.xyz, p0r.w);

    if (p1op.w < 0.5) {
      res = (res.w >= MAX_DIST - 1.0) ? vec4(col, dCap) : sminColor(res, vec4(col, dCap), k);
    } else {
      res = ssubColor(vec4(col, dCap), res, k);
    }
  }

  return res.rgb;
}

// ============================================================================
// 4. TETRAHEDRAL ANALYTIC NORMALS, SOFT SHADOWS & AMBIENT OCCLUSION
// ============================================================================

// 4-point tetrahedron normal reconstruction using vec2(1.0, -1.0) permutations
vec3 calcNormal(vec3 p) {
  const float h = 0.0006;
  const vec2 k = vec2(1.0, -1.0);
  return normalize(
    k.xyy * map(p + k.xyy * h) +
    k.yyx * map(p + k.yyx * h) +
    k.yxy * map(p + k.yxy * h) +
    k.xxx * map(p + k.xxx * h)
  );
}

// Distance Field Soft Shadows (optimized step count with early occlusion termination)
float calcSoftshadow(vec3 ro, vec3 rd, float mint, float maxt, float k) {
  float res = 1.0;
  float t = mint;
  for (int i = 0; i < 20; i++) {
    float h = map(ro + rd * t);
    res = min(res, k * h / t);
    t += clamp(h, 0.04, 0.35);
    if (res < 0.04 || t > maxt) break;
  }
  return clamp(res, 0.0, 1.0);
}

// Distance Field Ambient Occlusion (5-tap normal march)
float calcAO(vec3 pos, vec3 nor) {
  float occ = 0.0;
  float sca = 1.0;
  for (int i = 0; i < 5; i++) {
    float h = 0.015 + 0.11 * float(i) / 4.0;
    float d = map(pos + h * nor);
    occ += (h - d) * sca;
    sca *= 0.95;
    if (occ > 0.35) break;
  }
  return clamp(1.0 - 2.8 * occ, 0.0, 1.0) * (0.5 + 0.5 * nor.y);
}

// ============================================================================
// 5. SPHERE TRACER LOOP & PHYSICAL CLAY SHADING
// ============================================================================

float raymarch(vec3 ro, vec3 rd) {
  float t = 0.0;
  for (int i = 0; i < MAX_STEPS; i++) {
    vec3 p = ro + rd * t;
    float d = map(p);
    if (abs(d) < SURF_DIST) return t;
    t += d;
    if (t >= MAX_DIST) break;
  }
  return -1.0;
}

// Ground plane analytical intersection for shadow catching at y = -0.95
float intersectGround(vec3 ro, vec3 rd, float planeY) {
  if (rd.y >= -1e-4) return -1.0;
  return (planeY - ro.y) / rd.y;
}

void main() {
  // Normalized screen coordinates (-1 to +1, aspect-corrected)
  vec2 ndc = vUv * 2.0 - 1.0;
  ndc.x *= uResolution.x / max(uResolution.y, 1.0);

  vec3 ro = uCamPos;
  vec3 rd = normalize(
    uCamForward +
    ndc.x * uTanHalfFov * uCamRight +
    ndc.y * uTanHalfFov * uCamUp
  );

  // Studio background gradient
  vec3 bgCol = mix(vec3(0.08, 0.09, 0.12), vec3(0.16, 0.18, 0.23), clamp(vUv.y, 0.0, 1.0));
  vec3 col = bgCol;

  float tClay = raymarch(ro, rd);
  float tGround = intersectGround(ro, rd, -0.95);

  vec3 keyLightDir = normalize(vec3(0.65, 0.85, 0.55));
  vec3 fillLightDir = normalize(vec3(-0.7, 0.35, -0.4));

  // Determine closest surface (SDF clay volume vs shadow-catching studio floor)
  if (tClay > 0.0 && (tGround < 0.0 || tClay < tGround)) {
    vec3 pos = ro + rd * tClay;
    vec3 nor = calcNormal(pos);
    vec3 viewDir = -rd;
    vec3 albedo = mapColor(pos);

    // Physical soft shadow & cavity AO
    float shadow = calcSoftshadow(pos + nor * 0.003, keyLightDir, 0.02, 12.0, 12.0);
    float ao = calcAO(pos, nor);

    // Key light (warm studio sun)
    float difKey = max(dot(nor, keyLightDir), 0.0);
    vec3 halfVec = normalize(keyLightDir + viewDir);
    float specKey = pow(max(dot(nor, halfVec), 0.0), 28.0) * 0.22;

    // Warm subsurface scattering approximation (wrap lighting + thickness transmission)
    float wrap = clamp((dot(nor, keyLightDir) + 0.45) / 1.45, 0.0, 1.0);
    float sssThickness = clamp(map(pos - nor * 0.18) / 0.18, 0.0, 1.0);
    vec3 sss = albedo * vec3(1.0, 0.45, 0.25) * wrap * (1.0 - sssThickness) * 0.32;

    // Cool sky fill & Fresnel rim light (gives warm clay tactile sheen)
    float difFill = max(dot(nor, fillLightDir), 0.0) * 0.28;
    float fresnel = pow(1.0 - max(dot(nor, viewDir), 0.0), 4.0);

    vec3 lin = vec3(0.0);
    lin += albedo * vec3(1.05, 0.96, 0.88) * difKey * shadow;
    lin += vec3(1.0, 0.95, 0.9) * specKey * shadow;
    lin += sss * (0.35 + 0.65 * shadow);
    lin += albedo * vec3(0.55, 0.68, 0.90) * difFill * ao;
    lin += albedo * vec3(0.20, 0.22, 0.28) * ao;
    lin += vec3(0.45, 0.52, 0.65) * fresnel * ao * 0.45;

    // Exponential distance fog
    float fog = exp(-0.0018 * tClay * tClay);
    col = mix(bgCol, lin, fog);
  } else if (tGround > 0.0 && tGround < MAX_DIST) {
    // Matte studio floor with bounded soft SDF shadows and ambient occlusion
    vec3 pos = ro + rd * tGround;
    vec3 nor = vec3(0.0, 1.0, 0.0);
    float radialFade = exp(-0.06 * dot(pos.xz, pos.xz));

    // Bounded shadow and AO calculation: skip for distant floor pixels
    float shadow = 1.0;
    float ao = 1.0;
    if (dot(pos.xz, pos.xz) < 16.0) {
      shadow = calcSoftshadow(pos + nor * 0.004, keyLightDir, 0.02, 8.0, 10.0);
      ao = calcAO(pos, nor);
    }

    vec3 floorBase = mix(bgCol, vec3(0.18, 0.20, 0.25), radialFade);
    vec3 floorLit = floorBase * (0.35 + 0.65 * shadow) * (0.4 + 0.6 * ao);

    float fog = exp(-0.0025 * tGround * tGround);
    col = mix(bgCol, floorLit, fog);
  }

  // ACES Filmic Tone Mapping & Gamma Correction (sRGB)
  col = (col * (2.51 * col + 0.03)) / (col * (2.43 * col + 0.59) + 0.14);
  col = pow(clamp(col, 0.0, 1.0), vec3(1.0 / 2.2));

  fragColor = vec4(col, 1.0);
}
`;

export interface SDFRaymarchOptions {
  smoothness?: number;
  brushRadius?: number;
  brushColor?: [number, number, number] | number[] | string | { r: number; g: number; b: number };
  enableDrawing?: boolean;
  showBaseClay?: boolean;
  resolutionScale?: number;
}

export interface SDFCameraDescriptor {
  position?: [number, number, number] | number[] | { x: number; y: number; z: number };
  target?: [number, number, number] | number[] | { x: number; y: number; z: number };
  up?: [number, number, number] | number[] | { x: number; y: number; z: number };
  fov?: number;
}

export interface SDFUniformLocations {
  uCapsuleCount: WebGLUniformLocation | null;
  uSmoothness: WebGLUniformLocation | null;
  uTime: WebGLUniformLocation | null;
  uResolution: WebGLUniformLocation | null;
  uShowBaseClay: WebGLUniformLocation | null;
  uCamPos: WebGLUniformLocation | null;
  uCamForward: WebGLUniformLocation | null;
  uCamRight: WebGLUniformLocation | null;
  uCamUp: WebGLUniformLocation | null;
  uTanHalfFov: WebGLUniformLocation | null;
}

export class SDFRaymarchEngine {
  public canvas: HTMLCanvasElement;
  public gl: WebGL2RenderingContext;

  public maxCapsules: number = 128;
  public capsuleCount: number = 0;
  public smoothness: number;
  public brushRadius: number;
  public brushColor: [number, number, number] | number[] | string | { r: number; g: number; b: number };
  public drawOperation: number = 0; // 0 = smin fusion, 1 = ssub carving
  public showBaseClay: boolean;
  public resolutionScale: number;
  public startTime: number;

  public cameraState: {
    position: [number, number, number];
    target: [number, number, number];
    up: [number, number, number];
    fov: number;
    forward: [number, number, number];
    right: [number, number, number];
    orthoUp: [number, number, number];
    tanHalfFov: number;
  };

  public capsuleBufferData: Float32Array;
  public uboDirty: boolean = true;

  public program!: WebGLProgram;
  public vao!: WebGLVertexArrayObject;
  public capsuleUbo!: WebGLBuffer;
  public uniforms!: SDFUniformLocations;

  private _lastClientWidth: number = 0;
  private _lastClientHeight: number = 0;
  private _ringIndex: number = 0;
  private _isDrawing: boolean = false;
  public navigationMode: 'draw' | 'turn' | 'move' = 'draw';
  private _cameraDrag: { id: number; x: number; y: number; mode: 'turn' | 'move' } | null = null;
  private _onWheel: ((e: WheelEvent) => void) | null = null;
  private _lastDrawPoint: [number, number, number] | null = null;
  private _drawPlaneDistance: number = 3.8;
  private _onPointerDown: ((e: PointerEvent) => void) | null = null;
  private _onPointerMove: ((e: PointerEvent) => void) | null = null;
  private _onPointerUp: ((e: PointerEvent) => void) | null = null;

  constructor(canvas: HTMLCanvasElement, options: SDFRaymarchOptions = {}) {
    if (!canvas || !(canvas instanceof HTMLCanvasElement)) {
      throw new Error("SDFRaymarchEngine requires a valid HTMLCanvasElement.");
    }

    this.canvas = canvas;
    const gl = canvas.getContext("webgl2", {
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      powerPreference: "high-performance",
    });

    if (!gl) {
      throw new Error("WebGL2 is not supported by your browser or GPU.");
    }
    this.gl = gl;

    this.smoothness = options.smoothness ?? 0.35;
    this.brushRadius = options.brushRadius ?? 0.22;
    this.brushColor = options.brushColor ?? [0.95, 0.55, 0.25];
    this.drawOperation = 0;
    this.showBaseClay = options.showBaseClay ?? true;
    this.resolutionScale = options.resolutionScale ?? 0.75;
    this.startTime = performance.now();

    this.cameraState = {
      position: [0.0, 1.15, 3.8],
      target: [0.0, -0.05, 0.0],
      up: [0.0, 1.0, 0.0],
      fov: 45,
      forward: [0.0, -0.3, -0.95],
      right: [1.0, 0.0, 0.0],
      orthoUp: [0.0, 0.95, -0.3],
      tanHalfFov: Math.tan((45 * 0.5 * Math.PI) / 180),
    };

    // CPU-side mirror of std140 CapsuleBlock (12 floats per capsule = 48 bytes)
    this.capsuleBufferData = new Float32Array(this.maxCapsules * 12);
    this.uboDirty = true;

    this._initShaders();
    this._initBuffers();
    this.resize();

    if (options.enableDrawing !== false) {
      this._bindPointerEvents();
    }
  }

  /**
   * Appends a 3D capsule segment to the SDF volume.
   * If the maximum GPU buffer capacity (128 capsules) is reached, it wraps around as a ring buffer.
   */
  addCapsule(
    p0: [number, number, number] | number[] | { x: number; y: number; z: number } | THREE.Vector3,
    p1: [number, number, number] | number[] | { x: number; y: number; z: number } | THREE.Vector3,
    radius: number = this.brushRadius,
    color: [number, number, number] | number[] | string | { r: number; g: number; b: number } | THREE.Color = this.brushColor,
    operation: number = this.drawOperation
  ): number {
    const a = this._normalizeVec3(p0);
    const b = this._normalizeVec3(p1);
    const rgb = this._normalizeColor(color);

    const slot =
      this.capsuleCount < this.maxCapsules
        ? this.capsuleCount++
        : (this._ringIndex = ((this._ringIndex ?? 0) + 1) % this.maxCapsules);

    const offset = slot * 12;

    // vec4 p0_radius
    this.capsuleBufferData[offset + 0] = a[0];
    this.capsuleBufferData[offset + 1] = a[1];
    this.capsuleBufferData[offset + 2] = a[2];
    this.capsuleBufferData[offset + 3] = Math.max(0.01, Number(radius));

    // vec4 p1_op
    this.capsuleBufferData[offset + 4] = b[0];
    this.capsuleBufferData[offset + 5] = b[1];
    this.capsuleBufferData[offset + 6] = b[2];
    this.capsuleBufferData[offset + 7] = operation ? 1.0 : 0.0;

    // vec4 color
    this.capsuleBufferData[offset + 8] = rgb[0];
    this.capsuleBufferData[offset + 9] = rgb[1];
    this.capsuleBufferData[offset + 10] = rgb[2];
    this.capsuleBufferData[offset + 11] = 1.0;

    this.uboDirty = true;
    return slot;
  }

  /** Capture the current clay as real, editable 3D geometry. */
  createMesh(resolution = 48): THREE.Mesh {
    return buildClayMesh({
      capsules: this.capsuleBufferData.slice(), count: this.capsuleCount,
      smoothness: this.smoothness, showBase: this.showBaseClay,
      time: (performance.now() - this.startTime) * 0.001,
    }, resolution);
  }

  setSmoothness(k: number): void {
    this.smoothness = Math.max(0.001, Number(k));
  }

  setDrawMode(mode: 'add' | 'carve' | 0 | 1): void {
    this.drawOperation = mode === "carve" || mode === 1 ? 1 : 0;
  }

  clearCapsules(): void {
    this.capsuleCount = 0;
    this._ringIndex = 0;
    this.capsuleBufferData.fill(0);
    this.uboDirty = true;
  }

  /**
   * Renders a frame of the SDF raymarching engine.
   * Compatible with Three.js Cameras (`THREE.PerspectiveCamera`, `THREE.Camera`) or plain camera descriptors.
   */
  render(camera?: THREE.Camera | SDFCameraDescriptor | null): void {
    const gl = this.gl;

    const clientW = this.canvas.clientWidth || 800;
    const clientH = this.canvas.clientHeight || 600;
    if (clientW !== this._lastClientWidth || clientH !== this._lastClientHeight) {
      this.resize();
    }

    this._updateCameraBasis(camera);

    gl.useProgram(this.program);
    gl.bindVertexArray(this.vao);

    if (this.uboDirty) {
      gl.bindBuffer(gl.UNIFORM_BUFFER, this.capsuleUbo);
      gl.bufferSubData(gl.UNIFORM_BUFFER, 0, this.capsuleBufferData);
      this.uboDirty = false;
    }

    const elapsedSeconds = (performance.now() - this.startTime) * 0.001;

    gl.uniform1i(this.uniforms.uCapsuleCount, this.capsuleCount);
    gl.uniform1f(this.uniforms.uSmoothness, this.smoothness);
    gl.uniform1f(this.uniforms.uTime, elapsedSeconds);
    gl.uniform2f(this.uniforms.uResolution, this.canvas.width, this.canvas.height);
    gl.uniform1i(this.uniforms.uShowBaseClay, this.showBaseClay ? 1 : 0);

    gl.uniform3fv(this.uniforms.uCamPos, this.cameraState.position);
    gl.uniform3fv(this.uniforms.uCamForward, this.cameraState.forward);
    gl.uniform3fv(this.uniforms.uCamRight, this.cameraState.right);
    gl.uniform3fv(this.uniforms.uCamUp, this.cameraState.orthoUp);
    gl.uniform1f(this.uniforms.uTanHalfFov, this.cameraState.tanHalfFov);

    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindVertexArray(null);
  }

  resize(): void {
    this._lastClientWidth = this.canvas.clientWidth || 800;
    this._lastClientHeight = this.canvas.clientHeight || 600;

    const scale = this.resolutionScale ?? 0.75;
    const maxDpr = 1.25;
    const dpr = Math.min(window.devicePixelRatio || 1, maxDpr) * scale;
    const width = Math.max(1, Math.floor(this._lastClientWidth * dpr));
    const height = Math.max(1, Math.floor(this._lastClientHeight * dpr));

    if (this.canvas.width !== width || this.canvas.height !== height) {
      this.canvas.width = width;
      this.canvas.height = height;
    }
    this.gl.viewport(0, 0, this.canvas.width, this.canvas.height);
  }

  setResolutionScale(scale: number): void {
    this.resolutionScale = Math.max(0.25, Math.min(1.5, Number(scale)));
    this.resize();
  }

  dispose(): void {
    this._unbindPointerEvents();
    const gl = this.gl;
    if (this.capsuleUbo) gl.deleteBuffer(this.capsuleUbo);
    if (this.vao) gl.deleteVertexArray(this.vao);
    if (this.program) gl.deleteProgram(this.program);
  }

  private _initShaders(): void {
    const gl = this.gl;
    const vs = this._compileShader(gl.VERTEX_SHADER, VERTEX_SHADER_SOURCE);
    const fs = this._compileShader(gl.FRAGMENT_SHADER, FRAGMENT_SHADER_SOURCE);

    const program = gl.createProgram();
    if (!program) {
      throw new Error("Failed to create WebGL program.");
    }
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);

    gl.deleteShader(vs);
    gl.deleteShader(fs);

    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      const log = gl.getProgramInfoLog(program);
      gl.deleteProgram(program);
      throw new Error(`SDFRaymarchEngine shader link error:\n${log}`);
    }

    this.program = program;

    // Bind CapsuleBlock UBO to binding point 0
    const blockIndex = gl.getUniformBlockIndex(program, "CapsuleBlock");
    gl.uniformBlockBinding(program, blockIndex, 0);

    this.uniforms = {
      uCapsuleCount: gl.getUniformLocation(program, "uCapsuleCount"),
      uSmoothness: gl.getUniformLocation(program, "uSmoothness"),
      uTime: gl.getUniformLocation(program, "uTime"),
      uResolution: gl.getUniformLocation(program, "uResolution"),
      uShowBaseClay: gl.getUniformLocation(program, "uShowBaseClay"),
      uCamPos: gl.getUniformLocation(program, "uCamPos"),
      uCamForward: gl.getUniformLocation(program, "uCamForward"),
      uCamRight: gl.getUniformLocation(program, "uCamRight"),
      uCamUp: gl.getUniformLocation(program, "uCamUp"),
      uTanHalfFov: gl.getUniformLocation(program, "uTanHalfFov"),
    };
  }

  private _compileShader(type: number, source: string): WebGLShader {
    const gl = this.gl;
    const shader = gl.createShader(type);
    if (!shader) {
      throw new Error("Failed to create shader object.");
    }
    gl.shaderSource(shader, source);
    gl.compileShader(shader);

    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      const log = gl.getShaderInfoLog(shader);
      gl.deleteShader(shader);
      throw new Error(`SDFRaymarchEngine shader compile error:\n${log}`);
    }
    return shader;
  }

  private _initBuffers(): void {
    const gl = this.gl;

    const vao = gl.createVertexArray();
    if (!vao) {
      throw new Error("Failed to create WebGL VertexArray.");
    }
    this.vao = vao;

    const ubo = gl.createBuffer();
    if (!ubo) {
      throw new Error("Failed to create WebGL Buffer.");
    }
    this.capsuleUbo = ubo;
    gl.bindBuffer(gl.UNIFORM_BUFFER, this.capsuleUbo);
    gl.bufferData(gl.UNIFORM_BUFFER, this.capsuleBufferData.byteLength, gl.DYNAMIC_DRAW);
    gl.bindBufferBase(gl.UNIFORM_BUFFER, 0, this.capsuleUbo);
  }

  private _updateCameraBasis(camera?: THREE.Camera | SDFCameraDescriptor | null): void {
    if (camera) {
      // Support Three.js PerspectiveCamera (matrixWorld & fov)
      if ('matrixWorld' in camera && (camera as any).matrixWorld?.elements) {
        const e = (camera as any).matrixWorld.elements;
        this.cameraState.position = [e[12], e[13], e[14]];
        this.cameraState.right = this._normalize3([e[0], e[1], e[2]]);
        this.cameraState.orthoUp = this._normalize3([e[4], e[5], e[6]]);
        this.cameraState.forward = this._normalize3([-e[8], -e[9], -e[10]]);
        const fov = (camera as THREE.PerspectiveCamera).fov || 45;
        this.cameraState.tanHalfFov = Math.tan((fov * 0.5 * Math.PI) / 180);
        return;
      }

      // Support plain camera object { position, target, up, fov }
      const desc = camera as SDFCameraDescriptor;
      if (desc.position) {
        this.cameraState.position = this._normalizeVec3(desc.position);
      }
      if (desc.target) {
        this.cameraState.target = this._normalizeVec3(desc.target);
      }
      if (desc.up) {
        this.cameraState.up = this._normalizeVec3(desc.up);
      }
      if (desc.fov) {
        this.cameraState.fov = desc.fov;
      }
    }

    const pos = this.cameraState.position;
    const tgt = this.cameraState.target;
    const up = this.cameraState.up;

    const forward = this._normalize3([
      tgt[0] - pos[0],
      tgt[1] - pos[1],
      tgt[2] - pos[2],
    ]);
    const right = this._normalize3(this._cross3(forward, up));
    const orthoUp = this._normalize3(this._cross3(right, forward));

    this.cameraState.forward = forward;
    this.cameraState.right = right;
    this.cameraState.orthoUp = orthoUp;
    this.cameraState.tanHalfFov = Math.tan(
      (this.cameraState.fov * 0.5 * Math.PI) / 180
    );

    this._drawPlaneDistance = Math.hypot(
      tgt[0] - pos[0],
      tgt[1] - pos[1],
      tgt[2] - pos[2]
    );
  }

  public orbitCamera(dx: number, dy: number): void {
    const target = new THREE.Vector3(...this.cameraState.target);
    const spherical = new THREE.Spherical().setFromVector3(new THREE.Vector3(...this.cameraState.position).sub(target));
    spherical.theta -= dx * 0.008;
    spherical.phi = THREE.MathUtils.clamp(spherical.phi + dy * 0.008, 0.02, Math.PI - 0.02);
    this.cameraState.position = new THREE.Vector3().setFromSpherical(spherical).add(target).toArray();
    this.cameraState.up = [0, 1, 0];
    this.uboDirty = true;
  }

  public panCamera(dx: number, dy: number): void {
    this._updateCameraBasis();
    const distance = new THREE.Vector3(...this.cameraState.position).distanceTo(new THREE.Vector3(...this.cameraState.target));
    const units = 2 * distance * this.cameraState.tanHalfFov / Math.max(1, this.canvas.clientHeight);
    for (let i = 0; i < 3; i++) {
      const delta = (-dx * this.cameraState.right[i] + dy * this.cameraState.orthoUp[i]) * units;
      this.cameraState.position[i] += delta;
      this.cameraState.target[i] += delta;
    }
    this.uboDirty = true;
  }

  public zoomCamera(factor: number): void {
    const target = new THREE.Vector3(...this.cameraState.target);
    const offset = new THREE.Vector3(...this.cameraState.position).sub(target);
    offset.setLength(THREE.MathUtils.clamp(offset.length() * factor, 0.4, 30));
    this.cameraState.position = offset.add(target).toArray();
    this._drawPlaneDistance = offset.distanceTo(target);
    this.uboDirty = true;
  }

  public frameClay(): void {
    const bounds = new THREE.Box3();
    for (let i = 0; i < this.capsuleCount; i++) {
      const offset = i * 12, radius = this.capsuleBufferData[offset + 3];
      for (const p of [offset, offset + 4]) {
        const center = new THREE.Vector3(this.capsuleBufferData[p], this.capsuleBufferData[p + 1], this.capsuleBufferData[p + 2]);
        bounds.expandByPoint(center.clone().addScalar(radius));
        bounds.expandByPoint(center.clone().addScalar(-radius));
      }
    }
    const target = bounds.isEmpty() ? new THREE.Vector3() : bounds.getCenter(new THREE.Vector3());
    const size = bounds.isEmpty() ? 2 : bounds.getSize(new THREE.Vector3()).length();
    const aspect = Math.max(0.25, this.canvas.clientWidth / Math.max(1, this.canvas.clientHeight));
    const distance = THREE.MathUtils.clamp(size * 0.65 / (this.cameraState.tanHalfFov * Math.min(1, aspect)), 1, 30);
    const direction = new THREE.Vector3(...this.cameraState.position).sub(new THREE.Vector3(...this.cameraState.target)).normalize();
    this.cameraState.target = target.toArray();
    this.cameraState.position = direction.multiplyScalar(distance).add(target).toArray();
    this._drawPlaneDistance = distance;
    this.uboDirty = true;
  }

  private _bindPointerEvents(): void {
    this._onPointerDown = (e: PointerEvent) => {
      if (this.navigationMode !== 'draw' || (e.pointerType === 'mouse' && (e.button === 1 || e.button === 2))) {
        e.preventDefault();
        this.canvas.setPointerCapture(e.pointerId);
        this._cameraDrag = { id: e.pointerId, x: e.clientX, y: e.clientY, mode: e.shiftKey || e.button === 1 || this.navigationMode === 'move' ? 'move' : 'turn' };
        return;
      }
      if (e.button !== 0 && e.pointerType === "mouse") return;
      this.canvas.setPointerCapture(e.pointerId);
      this._isDrawing = true;

      const op = e.shiftKey || e.altKey ? 1 : this.drawOperation;
      const pt = this._screenToWorldOnFocalPlane(e.clientX, e.clientY);
      this._lastDrawPoint = pt;

      this.addCapsule(pt, pt, this.brushRadius, this.brushColor, op);
    };

    this._onPointerMove = (e: PointerEvent) => {
      if (this._cameraDrag?.id === e.pointerId) {
        const drag = this._cameraDrag;
        if (drag.mode === 'turn') this.orbitCamera(e.clientX - drag.x, e.clientY - drag.y);
        else this.panCamera(e.clientX - drag.x, e.clientY - drag.y);
        drag.x = e.clientX; drag.y = e.clientY;
        return;
      }
      if (!this._isDrawing || !this._lastDrawPoint) return;

      const pt = this._screenToWorldOnFocalPlane(e.clientX, e.clientY);
      const dist = Math.hypot(
        pt[0] - this._lastDrawPoint[0],
        pt[1] - this._lastDrawPoint[1],
        pt[2] - this._lastDrawPoint[2]
      );

      const minSpacing = Math.max(0.04, this.brushRadius * 0.35);
      if (dist >= minSpacing) {
        const op = e.shiftKey || e.altKey ? 1 : this.drawOperation;
        this.addCapsule(
          this._lastDrawPoint,
          pt,
          this.brushRadius,
          this.brushColor,
          op
        );
        this._lastDrawPoint = pt;
      }
    };

    this._onPointerUp = (e: PointerEvent) => {
      if (this._cameraDrag?.id === e.pointerId) {
        this._cameraDrag = null;
        if (this.canvas.hasPointerCapture(e.pointerId)) this.canvas.releasePointerCapture(e.pointerId);
        return;
      }
      if (!this._isDrawing) return;
      this._isDrawing = false;
      this._lastDrawPoint = null;
      if (this.canvas.hasPointerCapture(e.pointerId)) {
        this.canvas.releasePointerCapture(e.pointerId);
      }
    };

    this.canvas.style.touchAction = "none";
    this.canvas.addEventListener("pointerdown", this._onPointerDown);
    this.canvas.addEventListener("pointermove", this._onPointerMove);
    this.canvas.addEventListener("pointerup", this._onPointerUp);
    this.canvas.addEventListener("pointercancel", this._onPointerUp);
    this._onWheel = e => { e.preventDefault(); if (!this._isDrawing) this.zoomCamera(Math.exp(THREE.MathUtils.clamp(e.deltaY, -200, 200) * 0.003)); };
    this.canvas.addEventListener('wheel', this._onWheel, { passive: false });
  }

  private _unbindPointerEvents(): void {
    if (!this._onPointerDown) return;
    if (this._onWheel) this.canvas.removeEventListener('wheel', this._onWheel);
    this.canvas.removeEventListener("pointerdown", this._onPointerDown);
    if (this._onPointerMove) this.canvas.removeEventListener("pointermove", this._onPointerMove);
    if (this._onPointerUp) {
      this.canvas.removeEventListener("pointerup", this._onPointerUp);
      this.canvas.removeEventListener("pointercancel", this._onPointerUp);
    }
  }

  private _screenToWorldOnFocalPlane(clientX: number, clientY: number): [number, number, number] {
    const rect = this.canvas.getBoundingClientRect();
    const u = (clientX - rect.left) / Math.max(rect.width, 1);
    const v = 1.0 - (clientY - rect.top) / Math.max(rect.height, 1);

    const aspect = rect.width / Math.max(rect.height, 1);
    const ndcX = (u * 2.0 - 1.0) * aspect;
    const ndcY = v * 2.0 - 1.0;

    const { position, forward, right, orthoUp, tanHalfFov } = this.cameraState;

    const rayDir = this._normalize3([
      forward[0] + ndcX * tanHalfFov * right[0] + ndcY * tanHalfFov * orthoUp[0],
      forward[1] + ndcX * tanHalfFov * right[1] + ndcY * tanHalfFov * orthoUp[1],
      forward[2] + ndcX * tanHalfFov * right[2] + ndcY * tanHalfFov * orthoUp[2],
    ]);

    const denom = Math.max(1e-4, this._dot3(rayDir, forward));
    const focalDistance = Math.hypot(...this.cameraState.position.map((v, i) => v - this.cameraState.target[i]));
    const t = focalDistance / denom;

    return [
      position[0] + rayDir[0] * t,
      position[1] + rayDir[1] * t,
      position[2] + rayDir[2] * t,
    ];
  }

  private _normalizeVec3(v: any): [number, number, number] {
    if (Array.isArray(v) || ArrayBuffer.isView(v)) {
      return [Number(v[0]) || 0, Number(v[1]) || 0, Number(v[2]) || 0];
    }
    if (v && typeof v === "object") {
      return [Number(v.x) || 0, Number(v.y) || 0, Number(v.z) || 0];
    }
    return [0, 0, 0];
  }

  private _normalizeColor(c: any): [number, number, number] {
    if (typeof c === "string" && c.startsWith("#")) {
      const hex = parseInt(c.slice(1), 16);
      return [
        ((hex >> 16) & 255) / 255,
        ((hex >> 8) & 255) / 255,
        (hex & 255) / 255,
      ];
    }
    if (Array.isArray(c) || ArrayBuffer.isView(c)) {
      return [Number(c[0]) ?? 1, Number(c[1]) ?? 1, Number(c[2]) ?? 1];
    }
    if (c && typeof c === "object") {
      return [Number(c.r) ?? 1, Number(c.g) ?? 1, Number(c.b) ?? 1];
    }
    return [0.95, 0.55, 0.25];
  }

  private _dot3(a: [number, number, number] | number[], b: [number, number, number] | number[]): number {
    return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  }

  private _cross3(a: [number, number, number] | number[], b: [number, number, number] | number[]): [number, number, number] {
    return [
      a[1] * b[2] - a[2] * b[1],
      a[2] * b[0] - a[0] * b[2],
      a[0] * b[1] - a[1] * b[0],
    ];
  }

  private _normalize3(v: [number, number, number] | number[]): [number, number, number] {
    const len = Math.hypot(v[0], v[1], v[2]) || 1;
    return [v[0] / len, v[1] / len, v[2] / len];
  }
}

export default SDFRaymarchEngine;
