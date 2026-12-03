import * as THREE from 'three';
import { AnimatedShaderEffect } from './core/animatedShaders';
import { SkyPresetName, SkySettings } from './core/proceduralSky';
import { SnapMagnetMode } from './core/snapping';

export type { SkyPresetName, SkySettings, SnapMagnetMode };

export type ToolType = 'brush' | 'uv_brush' | 'eraser' | 'eyedropper' | 'brush_picker' | 'paint_picker' | 'free_brush' | 'spatial_brush' | 'liquify' | 'pointer' | 'select';

export interface BrushPreset {
  id: string;
  name: string;
  description: string;
  category: 'ink' | 'tubes' | 'pbr' | 'glow_fx' | 'decals' | 'custom';
  profile: StrokeProfile;
  materialType: MaterialType;
  shaderEffect?: AnimatedShaderEffect;
  size: number;
  opacity: number;
  roughness: number;
  metalness: number;
  emissiveIntensity?: number;
  patternType: PatternType;
  patternScale?: number;
  patternIntensity?: number;
  smoothingAlgorithm: SmoothingAlgorithm;
  smoothingStrength: number;
  spatialJitterEnabled?: boolean;
  jitterStrength?: number;
  straightLineMode?: boolean;
  color?: string;
  archSegments?: number;
  domeFactor?: number;
  isCustom?: boolean;
}

export interface PaintPreset {
  id: string;
  name: string;
  color: string;
  materialType: MaterialType;
  roughness: number;
  metalness: number;
  emissiveIntensity: number;
  opacity: number;
  shaderEffect?: AnimatedShaderEffect;
  category?: string;
}


export interface HolisticStrokeDNA {
  colorHex: string;
  colorLinear: [number, number, number];
  size: number;
  opacity: number;
  materialType: MaterialType;
  shaderEffect?: AnimatedShaderEffect;
  roughness: number;
  metalness: number;
  emissiveIntensity: number;
  profile: StrokeProfile;
  patternType: PatternType;
  patternScale: number;
  patternIntensity: number;
  pressure?: number;
  strokeId?: string;
  layerId?: string;
  sourceType: 'stroke' | 'model_mesh' | 'pixel_framebuffer';
  timestamp: number;
}

export type SymmetryMode = 'none' | 'mirror_x' | 'mirror_y' | 'mirror_z' | 'custom_plane' | 'radial_4x' | 'radial_8x';

export type LiquifyMode = 'push' | 'pinch' | 'inflate' | 'comb';

export interface LiquifySettings {
  mode: LiquifyMode;
  brushRadius: number; // 0.05 to 1.5
  influenceStrength: number; // 0.05 to 2.0
}

export interface CustomMirrorConfig {
  planeOrigin: [number, number, number];
  planeNormal: [number, number, number];
  visible: boolean;
}

export interface CustomMirrorPlane {
  enabled: boolean;
  origin: { x: number; y: number; z: number };
  normal: { x: number; y: number; z: number };
  rotation: { x: number; y: number; z: number }; // degrees Euler
  visible: boolean;
  opacity: number;
}

export interface BentGuideConfig {
  id: string;
  name: string;
  points: THREE.Vector3[];
  width: number;
  opacity: number;
  visible: boolean;
  manifoldMesh?: THREE.Mesh;
  tension?: number; // 0.0 (uniform) to 1.0 (chordal/tight) Catmull-Rom tension
  divisions?: number; // Catmull-Rom curve sample resolution (8 to 128)
  twist?: number; // Swept bank twist angle in degrees (-180 to 180)
  profileCurve?: 'ribbon' | 'arc' | 'uchannel' | 'pipe';
}

export interface LoftSurfaceConfig {
  id: string;
  name: string;
  curves: THREE.Vector3[][];
  divisionsU: number;
  divisionsV: number;
  tension: number;
  opacity: number;
  visible: boolean;
  color?: string | number;
  finish?: string;
  wireframe?: boolean;
  manifoldMesh?: THREE.Mesh;
  isBaked?: boolean;
}

export interface ReferenceImageItem {
  id: string;
  name: string;
  url?: string;
  dataUrl?: string;
  opacity: number;
  scale: number;
  rotation?: number; // Degrees Euler
  position?: { x: number; y: number };
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  aspectRatio?: number;
  locked?: boolean;
  clickThrough?: boolean; // Tracing mode - pointer events pass directly to 3D canvas
  blendMode?: 'normal' | 'multiply' | 'screen' | 'difference';
  pinnedToScreen?: boolean;
  pinned?: boolean;
  visible?: boolean;
  grayscale?: boolean;
  invert?: boolean;
  flipH?: boolean;
  flipV?: boolean;
}

export type ScaffoldRenderMode = 'ghost' | 'wireframe' | 'solid' | 'invisible';
export type ScaffoldProxyType = 'mannequin_torso' | 'head_sphere' | 'car_chassis' | 'cylinder_limb' | 'dome_column' | 'capsule';

export interface CollisionGuideMeshConfig {
  id: string;
  name: string;
  mesh?: THREE.Object3D;
  visible: boolean;
  renderMode: ScaffoldRenderMode;
  opacity: number;
  colorHex: string;
  locked: boolean;
  isCollisionOnly: boolean;
  transform: {
    position: [number, number, number];
    rotation: [number, number, number]; // degrees
    scale: [number, number, number];
  };
  source: 'imported' | 'primitive_proxy';
  proxyType?: ScaffoldProxyType;
  vertexCount?: number;
  triangleCount?: number;
  /** Feather-style 3-state cube: draw on it, just show it, or hide it. Missing = draw. */
  state?: GuideState;
  /** True once the guide sits in the Layers resources list ("Surfaces"). */
  saved?: boolean;
  /** False while a new primitive guide still waits for Done / Cancel. */
  confirmed?: boolean;
  /** How to build it again (saved with the project, Recall). Imported shapes have none. */
  recipe?: GuideRecipe;
}

export type GuideState = 'draw' | 'show' | 'hide';
export type GuideShape = 'cube' | 'pyramid' | 'sphere' | 'tube';
export type GuideRecipe =
  | { kind: 'primitive'; shape: GuideShape; segments: number }
  | { kind: 'proxy'; proxyType: ScaffoldProxyType };

export interface SavedGuide {
  id: string;
  name: string;
  recipe: GuideRecipe;
  state: GuideState;
  opacity: number;
  colorHex: string;
  position: [number, number, number];
  rotation: [number, number, number]; // degrees
  scale: [number, number, number];
}

export interface PrimitiveTopologyConfig {
  type: 'sphere' | 'cylinder' | 'torus' | 'cone' | 'capsule' | 'box' | 'plane' | 'pyramid' | 'tube';
  radialSegments: number;
  heightSegments: number;
  tubularSegments?: number;
  radius: number;
  height: number;
  width?: number;
  depth?: number;
  tubeRadius?: number;
  wireframeOverlay: boolean;
}

export interface NumpadTarget {
  id: string;
  title: string;
  value: number;
  min: number;
  max: number;
  step: number;
  unit: string;
  /** Screen box of the panel holding the value; the keypad opens beside it. */
  anchor?: { left: number; top: number; right: number; bottom: number };
  onConfirm: (val: number) => void;
}

export interface ARSessionState {
  isSupported: boolean;
  isActive: boolean;
  hasHitTest: boolean;
  elevation: number;
  scale: number;
}

export type LightingPreset = 'studio' | 'daylight' | 'neon' | 'sunset' | 'clay_neutral';

export type MaterialType =
  | 'shaded'
  | 'shadeless'
  | 'glow'
  | 'cutout'
  | 'animated_fx'
  | 'matcap'
  | 'watercolor_living'
  | 'impasto_oil'
  | 'holographic_foil';

export type StrokeProfile = 'tube' | 'ribbon' | 'marker' | 'conformal';

export type PatternType = 'none' | 'dot' | 'line' | 'cross' | 'terrazzo' | 'stipple';

export type SmoothingAlgorithm = 'none' | 'streamline' | 'exponential' | 'lazy';

export type RenderMode = 'draft' | 'render';

export type ModelDisplayMode = 'clay' | 'texture';

export type AppTheme = 'light' | 'slate' | 'charcoal' | 'oled' | 'sand';

export type GizmoMode = 'Standard' | 'Compact' | 'Minimal' | 'Hidden' | 'tabbed' | 'dual' | 'trackball' | 'lexical' | 'off';

export interface Guide3D {
  id?: string;
  type?: 'plane' | 'cylinder' | 'sphere';
  rotation?: { x: number; y: number; z: number };
  originPoint?: { x: number; y: number; z: number; pressure?: number };
  opacity: number;
}

export interface StrokePoint {
  position: THREE.Vector3;     // 3D world hit position (with elevation bias applied)
  normal: THREE.Vector3;       // Smooth surface or camera-facing normal
  surfaceOffset: number;       // Base offset applied (0.002 or 0.004)
  pressure: number;            // Stylus pressure (0.0 to 1.0, default 0.5 for mouse)
  tangent?: THREE.Vector3;     // Direction of stroke motion
  binormal?: THREE.Vector3;    // Cross product of tangent and normal (Bishop frame)
  jitter?: THREE.Vector3;      // Spatial jitter deformation vector
  jitterFactor?: number;       // Per-point jitter scale
  colorLinear?: [number, number, number]; // Linear RGB vertex color
  uv?: THREE.Vector2;          // UV coordinate on underlying 3D model (if UV painting)
  hitMeshId?: string;          // Identifier of intersected mesh
  isSurfaceHit: boolean;       // True if snapped to mesh, false if drawn in air
  time: number;                // Timestamp (performance.now())
  rayDistance?: number;        // Distance along ray from camera to surface hit point
}

/** The 22 Brush Studio brushes (owner 2026-11-22: 'add all of these brushes plus ours'), ported from the owner's
 *  brush lab demo. src/core/labBrushGeometry.ts builds the line; src/presets/labBrushes.ts holds the brushes. */
export type LabBrushKind = 'tube' | 'ribbon' | 'impasto' | 'wash' | 'grain' | 'spray' | 'particles' | 'bristles' | 'hatch' | 'leaves';
export interface LabBrushParams {
  kind: LabBrushKind;
  depth: number;     // tube / impasto: thickness against width, 0.025 to 1
  twist: number;     // turns of the flat side along the line, -2 to 2
  grain: number;     // rough edges and gaps, 0 to 1
  spacing: number;   // distance between dots, hatch lines and leaves, 0 to 1
  scatter: number;   // how far dots and bristles spread, 0 to 1
  taper: number;     // thin ends, 0 to 1
  emission: number;  // glow, 0 to 4
  unlit?: boolean;   // flat colour, no lighting
  alpha?: number;    // the brush's own see-through (Watercolor 0.36, Highlighter 0.36...), times the Opacity setting
  width?: number;    // the brush's own width against the bar size (a pen is thin, a highlighter wide), 1 = as the bar says
}

export interface BrushSettings {
  /** Brush Studio brush (owner 2026-11-22). Unset = the app's own line shapes. */
  labBrush?: LabBrushParams;
  size: number; // in world or screen relative units (0.01 to 0.5)
  opacity: number; // 0.05 to 1.0
  color: string; // hex
  solidColor?: string; // authored solid paint hex
  activeLookName?: string; // display name for active paint/look preset
  roughness: number;
  metalness: number;
  emissiveIntensity: number;
  pressureSensitivity: boolean;
  archSegments: number; // default 5 (conformal arched cross-section)
  domeFactor: number; // dome height multiplier (e.g. 0.2)
  surfaceOffset: number; // base offset to prevent coplanar z-fighting (e.g. 0.002)
  strokeSequenceIndex?: number; // Progressive sequence index to eliminate coplanar stroke z-fighting
  taperLength: number; // legacy line-brush taper fraction
  brushEndTaper?: number; // fraction of the stroke tapered at the end (and at the start when brushStartTaper is unset)
  brushStartTaper?: number; // brush editor 2026-11-21: fraction tapered at the start; unset = same as brushEndTaper
  brushTipStretch?: number; // brush editor 2026-11-21: tip width against thickness, 0.25 to 4 (1 = as the brush was made)
  stencilMasking: boolean;
  autoRecalculateNormals?: boolean; // Toggle automatic mesh normal recalculation after drawing
  // Spatial Jitter & Ribbon Vertex Deformation
  spatialJitterEnabled?: boolean;
  jitterStrength?: number; // 0.0 to 1.0
  jitterFrequency?: number; // 1 to 20
  jitterAxis?: 'normal' | 'binormal' | 'omnidirectional';
  // Smoothing & Latency Optimization
  smoothingAlgorithm: SmoothingAlgorithm;
  smoothingStrength: number; // 0.0 to 1.0
  // Core Material Type & Profile
  materialType: MaterialType;
  shaderEffect?: AnimatedShaderEffect; // 27 animated GLSL shader effects
  animatedEffect?: AnimatedShaderEffect; // alias for shaderEffect
  matcapUrl?: string; // Data URL or asset path for MatCap
  lookTint?: string; // Hex the MatCap picture is multiplied by (Shaders tab Tint); white or unset = as painted
  litFinish?: string; // Name of the Lit finish (Material tab, Lit collection): drawn as a lit physical material that reacts to the scene lights
  previewUrl?: string; // Data URL or asset path for shader / matcap preview indicator
  matcapTexture?: THREE.Texture; // Cached CanvasTexture / Texture instance
  customShader?: {
    id?: string;
    name?: string;
    vertexShader?: string;
    fragmentShader?: string;
    uniforms?: Record<string, any>;
  };
  profile: StrokeProfile;
  // Procedural Surface Pattern
  patternType: PatternType;
  patternScale: number; // 1 to 20
  patternIntensity: number; // 0 to 1
  patternAngle: number; // 0 to 360
  patternContrast: number; // 0.5 to 3.0
  // Marker / Chisel & Brush Shape parameters
  chiselAngle: number; // 0 to 180 degrees
  aspectRatio: number; // width to thickness ratio (e.g. 3.5)
  brushShape?: 'round' | 'wide_flat' | 'chisel' | 'square' | 'line';
  brushWidthMultiplier?: number; // 1.0 to 6.0; included in the effective 1-100 brush size
  brushAngle?: number; // 0 to 180 degrees stamp rotation
  straightLineMode?: boolean; // locks stroke to straight line from start to current point
  magneticEndpointSnapping?: boolean; // magnetically connects start and end to nearby existing stroke endpoints/corners
  brushPresetId?: string; // Identifier of equipped preset (e.g. 'spatial_pipe', 'streamline_ink', etc.)
  // Raycasting & Surface Snapping Parameters
  raycastSampleDensity?: 'standard' | 'high' | 'ultra'; // Sub-step raycast resolution (16, 32, 48)
  doubleSidedRaycast?: boolean; // Ensure single-sided & back-facing polygons do not skip
  airGapTolerance?: number; // Distance threshold before stroke splits across occlusions
  barycentricNormals?: boolean; // Smooth barycentric normal interpolation
  raycastSeamBridging?: boolean; // Micro-jitter raycast fallback across geometry seams
  // Surface Magnet Snapping (BVH Pen Magnet)
  magnetMode?: SnapMagnetMode; // 'none' | 'vertex' | 'edge' | 'vertex_and_edge'
  magnetRadius?: number; // Snap radius in meters/units (0.01 to 0.20, default 0.05)
  // Eraser & Drafting Snapping Extensions (Phase 3)
  shapeSnapping?: boolean; // Predictive Stroke master switch
  shapeSnapTolerance?: number; // Geometric fitting confidence threshold (0.1 to 0.5)
  predictiveLevel?: number; // Predictive Stroke level 1-5: higher smooths more; 4+ recognizes shapes
  shapeRecognition?: boolean; // Predictive Stroke extra: replace a stroke with the shape it meant
  angleSnapping?: boolean; // Align a recognised line or box to 0/45 degrees
  steadyStrokeLevel?: number; // Steady Stroke offset between cursor and stroke, 0-200 (0 = off)
  // Spatial Independence vs Surface Snapping
  surfaceTarget?: 'sheet' | 'model'; // Which surface catches the pen; independent of visibility.
  drawingMode?: 'surface' | 'spatial_3d'; // 'surface' = snaps to 3D model, 'spatial_3d' = free 3D air drawing
  spatialDepth?: number; // Distance plane for free 3D drawing
  stickAndAirDraw?: boolean; // Toggle: stick to surface and draw in air at same time
  // PaperRockets 3D stroke geometry & material profile
  rocketShape?: 'POINTY' | 'RECT' | 'CUBE' | 'MARKER' | 'WIDEBRUSH' | 'RIBBON';
  chosenMaterial?: 'FLAT' | 'SHADED' | 'GLOW'; // the Material picked in the Colour menu; stays when another brush is tapped
  rocketMaterial?: { type: 'FLAT' | 'SHADED' | 'GLOW' | 'CUTOUT'; pattern: number; density?: number; rotation?: number; contrast?: number; glow?: number };
  botanicalVariety?: string;
  /** Fixed seed so a flora stroke grows the same way after save/load/redo. */
  botanicalSeed?: number;
  /** One animated insect per gesture; the points describe its flight path. */
  insectKind?: 'butterfly' | 'bee' | 'firefly';
  insectPalette?: 'pastel' | 'monarch' | 'morpho' | 'sakura';
  insectSeed?: number;
  /** Living brushes (Colour > Living): colour set, how full and how fast plants grow; insect flight and wing speed. */
  botanicalPalette?: string;
  /** Meadow brushes (owner 2026-11-27): 'real' or 'toon' look; unset = the brush's own look. */
  botanicalLook?: 'real' | 'toon';
  /** Toon Water (owner 2026-11-30): 'puddle' or 'pond' (shown as Lake); unset = Auto, decided by the drawn shape. */
  botanicalWater?: 'puddle' | 'pond';
  /** Bank brush (owner 2026-11-30): 'meadow' = grass with flowers; unset = grass only. */
  botanicalBank?: 'meadow';
  botanicalDensity?: number;
  botanicalGrowth?: number;
  insectSpeed?: number;
  insectFlutter?: number;
}

export interface PostProcessSettings {
  renderMode: RenderMode;
  toonShading: boolean;
  toonSteps: number; // 2 to 6
  bloom: boolean;
  bloomIntensity: number; // 0.1 to 3.0
  bloomRadius: number; // 0.1 to 1.5
  bloomThreshold: number; // 0.0 to 1.0
  /**
   * Perceptual colour lift applied by the final compositor. Unlike a plain
   * saturation control, this protects colours which are already vivid and
   * gives the biggest lift to naturally muted paint and textures.
   */
  vibrance: number; // 0.0 to 0.6
  dof: boolean;
  dofFocusDistance: number; // 0.5 to 10.0
  dofAperture: number; // 0.001 to 0.05 (blur amount for the artistic model, as a fraction of picture height)
  // Thin-lens depth of field (all optional; the engine falls back to the defaults below).
  dofAutofocus?: boolean; // focus on whatever is at the centre of the picture (default true)
  dofRange?: number; // scene units kept sharp around the focus distance (default 0.4)
  dofThinLens?: boolean; // true: real lens maths (focal length + f-stop); false: artistic (default false)
  dofFocalLength?: number; // mm, 20 to 300 (default 135)
  dofFNumber?: number; // f-stop, 0.7 to 16 (default 1.2)
  dofSamples?: number; // 8 to 64 gather samples (default 32)
  dofMaxRadius?: number; // biggest blur radius as a fraction of picture height (default 0.05)
  bokehGain?: number; // 0 to 3, extra weight for bright spots (default 0.6)
  bokehThreshold?: number; // 0 to 1, how bright a spot must be (default 0.6)
  bokehPower?: number; // 0.2 to 2, how fast the boost grows (default 0.5)
  grain: boolean;
  grainIntensity: number; // 0.02 to 0.4
  pixelation: boolean;
  pixelSize: number; // 2 to 16
  rayTracing: boolean;
  contactShadowSharpness: number; // 0.5 to 2.5
  denoiser: boolean;
  rayTracingSamples?: number; // 24 to 96 samples (default 48)
  antiAliasing?: boolean; // Edge smoothing anti-aliasing (MSAA / FXAA)
  volumetricFog?: boolean; // Volumetric God Rays / Atmospheric Fog
  volumetricFogDensity?: number; // Fog extinction / scattering density
  volumetricFogAnisotropy?: number; // Henyey-Greenstein scattering anisotropy
}

export interface PathTracingProgressInfo {
  samples: number;
  maxSamples: number;
  converged: boolean;
  isStationary: boolean;
}

export interface StrokeDescriptor {
  id: string;
  layerId: string;
  tool: ToolType;
  points: StrokePoint[];
  settings: BrushSettings;
  symmetryIndex?: number;
  isUVStroke?: boolean;
  createdAt: number;
}

export type LayerBlendMode = 'normal' | 'multiply' | 'screen' | 'overlay' | 'add' | 'subtract';

export interface Layer {
  id: string;
  name: string;
  visible: boolean;
  locked: boolean;
  opacity: number;
  blendMode?: LayerBlendMode;
  strokeIds: string[];
  type?: 'layer' | 'group';
  parentId?: string | null;
  children?: string[]; // IDs of child items if type === 'group'
  collapsed?: boolean;
  colorTag?: string; // Optional UI color indicator for layer organization
}

export interface ModelMetadata {
  name: string;
  vertexCount: number;
  triangleCount: number;
  meshCount: number;
  dimensions: THREE.Vector3;
  hasUVs: boolean;
}

export interface ViewportState {
  isPainting: boolean;
  isPanningOrOrbiting: boolean;
  fps: number;
  zoomLevel: number;
  activeModelName: string;
  showWireframe: boolean;
  showNormals: boolean;
  showGrid: boolean;
  lightingPreset: LightingPreset;
  renderMode: RenderMode;
}

export type TransformJoystickMode = '2d' | '3d';

/**
 * What move / turn / resize acts on. 'selected_strokes' is the set of lines
 * picked by tap or lasso; 'strokes' (every line in the scene) is kept for
 * saved undo history.
 */
/** 'sheet' = the active drawing sheet (Turn in the sheet bar points the joystick at it). */
export type TransformTargetScope = 'none' | 'all' | 'strokes' | 'active_layer' | 'model' | 'guide' | 'selected_strokes' | 'sheet';

/** The one description of the current selection shared by the frame, panel and controller. */
export interface SelectionSummary {
  scope: TransformTargetScope;
  label: string;
  detail: string;
  isEmpty: boolean;
}

export interface ActiveGuideReference {
  type: 'bent' | 'scaffold';
  id: string;
  name: string;
}

export type PerfectViewType = 'front' | 'back' | 'top' | 'bottom' | 'left' | 'right' | 'isometric' | null;

export interface PerfectViewInfo {
  isPerfect: boolean;
  view: PerfectViewType;
  depthAxis: 'x' | 'y' | 'z' | null;
}

export interface GPUInfo {
  backend: 'webgl' | 'webgl2' | 'webgpu';
  adapterName: string;
  vendor: string;
  architecture: string;
  isWebGPUSupported: boolean;
  maxTextureDimension2D: number;
  computeSupport: boolean;
  powerPreference: string;
  driverVersion?: string;
  msaaTier?: number;
}

export type SupportedModelFormat =
  | 'glb'
  | 'gltf'
  | 'obj'
  | 'fbx'
  | '3ds'
  | 'stl'
  | 'ply'
  | 'dae';

export interface Saved3DModel {
  id: string;
  name: string;
  originalName: string;
  originalFormat: string;
  originalSize: number;
  compressedSize: number;
  savedDate: number;
  thumbnail: string;
  blob: ArrayBuffer;
  triangleCount: number;
  vertexCount: number;
  meshCount: number;
  materialCount: number;
  dimensions: { x: number; y: number; z: number };
  dracoCompressed: boolean;
  isBaked: boolean;
  quantizationBits?: {
    position: number;
    normal: number;
    uv: number;
  };
}

export interface ModelTransformConfig {
  rotation: { x: number; y: number; z: number }; // degrees
  scale: { x: number; y: number; z: number };
  uniformScale: boolean;
  upAxis: 'y' | 'z';
  centerOrigin: boolean;
  snapFloor: boolean;
  bakeTransforms: boolean;
}

export interface DracoCompressionConfig {
  enabled: boolean;
  compressionLevel: number; // 1 - 10
  positionQuantization: number; // 8 - 16
  normalQuantization: number; // 6 - 12
  uvQuantization: number; // 6 - 12
  colorQuantization: number; // 6 - 10
}

export interface MeshSimplificationConfig {
  enabled: boolean;
  targetRatio: number; // 0.1 to 1.0 (e.g. 0.5 = 50% triangles)
  maxError: number; // allowable geometric error (e.g. 0.01 to 0.05)
  lockBorder: boolean; // keep boundary edges locked to prevent seam cracks
}

export interface SubmeshInfo {
  id: string;
  name: string;
  triangles: number;
  vertices: number;
  materialName: string;
  visible: boolean;
}

export interface ModelInspectionData {
  name: string;
  format: string;
  originalBytes: number;
  triangleCount: number;
  vertexCount: number;
  meshCount: number;
  materialCount: number;
  dimensions: { x: number; y: number; z: number };
  submeshes: SubmeshInfo[];
}

export interface ConversionResult {
  id: string;
  name: string;
  originalBytes: number;
  convertedBytes: number;
  reductionPercentage: number;
  durationMs: number;
  glbBlob: Blob;
  glbArrayBuffer: ArrayBuffer;
  thumbnail: string;
  inspection: ModelInspectionData;
  savedModel: Saved3DModel;
}

export interface Vector3D {
  x: number;
  y: number;
  z: number;
}

export interface TranslationEventPayload {
  x: number;
  y: number;
  z: number;
  normalizedX: number;
  normalizedY: number;
  normalizedZ: number;
  deltaX: number;
  deltaY: number;
  deltaZ: number;
  source: string;
  timestamp: number;
}

export interface RotationEventPayload {
  rx: number;
  ry: number;
  rz: number;
  deltaAngle: number;
  axis: 'x' | 'y' | 'z' | 'trackball' | '2d-plane';
  source: string;
  timestamp: number;
}

export interface ScaleEventPayload {
  sx: number;
  sy: number;
  sz: number;
  uniform: number;
  deltaScale: number;
  handle: 'scale-x' | 'scale-y' | 'scale-uniform';
  source: string;
  timestamp: number;
}

export interface LoadedModelInfo {
  id: string;
  name: string;
  meshCount: number;
  visible: boolean;
  isDrawingPlane: boolean;
}

export type ActiveControllerType = 'navigator' | 'tactile' | 'both' | 'hidden';

/** A named camera position the person can jump back to. */
export interface SavedView {
  id: string;
  name: string;
  target: [number, number, number];
  radius: number;
  theta: number;
  phi: number;
  fov: number;
  flat: boolean;
  /** Camera shots only: small JPEG picture of the view when the shot was taken (old projects have none). */
  thumb?: string;
}

// An opened PaperRockets drawing's look (background, sun, toon shading, shadows, fog), kept so a reopened
// project looks the same and "On model" still lands on its lines (owner 2026-10-27).
export interface SavedPaperRocketsStage {
  title: string;
  stage: any;
  pictures: Record<string, string>; // path -> base64, only the backplate picture
  bounds: [number, number, number, number]; // centre x, y, z and radius
}

export interface ProjectSaveData {
  version: string;
  name: string;
  timestamp: number;
  camera: {
    position: [number, number, number];
    target: [number, number, number];
    fov: number;
    spherical?: { radius: number; theta: number; phi: number };
  };
  layers: Layer[];
  strokes: StrokeDescriptor[];
  activeModelName?: string;
  activeModelId?: string;
  lightingPreset?: LightingPreset;
  brushSettings?: Partial<BrushSettings>;
  skySettings?: Partial<SkySettings>;
  /** Picture Quality settings (bloom, grain, pixelation, toon ...). Old projects lack it: defaults apply. */
  postSettings?: Partial<PostProcessSettings>;
  showGrid?: boolean;
  showPlane?: boolean;
  drawingPlaneTransform?: {
    position: [number, number, number];
    quaternion: [number, number, number, number];
    scale: [number, number, number];
  };
  drawingPlaneAppearance?: 'grid' | 'paper';
  showWireframe?: boolean;
  // Non-destructive history and texture state
  undoStack?: Array<{ type: 'create' | 'erase'; strokes: StrokeDescriptor[] }>;
  historyUndoStack?: any[];
  historyRedoStack?: any[];
  uvCanvases?: Record<string, string>; // layerId -> base64 PNG dataUrl
  // Shapes added from the Add panel (cube, sphere...), rebuilt on load
  primitives?: SavedPrimitive[];
  // 3D models loaded from the person's own files, file bytes included (see core/modelPacking.ts)
  models?: PackedModel[];
  // V3: every drawing sheet (position, turn, picture) and which one is active
  sheets?: import('./core/sheets').SavedSheet[];
  // Named camera positions (View > Saved views)
  savedViews?: SavedView[];
  // 3D guides kept in Layers > Pictures > Surfaces
  savedGuides?: SavedGuide[];
  // Camera shot player's own list of camera positions (View > Camera shots)
  cameraShots?: SavedView[];
  paperrocketsStage?: SavedPaperRocketsStage;
  // Backplate picture behind everything (Stage tab), as a data URL
  backplate?: string;
  // Lights added in Layers > Scene (bulb, spot, sun, neon, candle). Old projects lack it: no added lights.
  addedLights?: import('./core/addedLights').AddedLightInfo[];
  // V3: the Project Board (cards around the 3D drawing)
  board?: import('./board/boardTypes').BoardData;
  // V3: pictures on the Reference Board
  referenceImages?: ReferenceImageItem[];
  // Long values shared by many strokes (matcap images, shader code); strokes refer to them as "@asset:N"
  assets?: string[];
  // Brush presets saved with this project (Brush Preset list). Old projects lack it: the starter brushes apply.
  brushPresets?: Array<{ id: string; name: string; settings?: Partial<BrushSettings>; starterId?: string }>;
}

export interface PackedModel {
  via: 'buffer' | 'files';
  name: string;
  files: Array<{ fileName: string; data: string }>; // data = the file bytes as base64 text
  position: [number, number, number];
  quaternion: [number, number, number, number];
  scale: [number, number, number];
  visible: boolean;
}

export interface SavedPrimitive {
  kind: string;
  name: string;
  position: [number, number, number];
  quaternion: [number, number, number, number];
  scale: [number, number, number];
  visible: boolean;
  // Bridge-curve surfaces (kind 'loft'): the shape itself plus its finish, since there is no factory to rebuild it
  loft?: { positions: number[]; uvs?: number[]; index?: number[]; finish: string; color: string };
}

export interface SavedProjectSession {
  id: string;
  name: string;
  timestamp: number;
  thumbnail?: string;
  strokeCount: number;
  layerCount: number;
  activeModelName?: string;
  /** When the project was first made (older saves have none: timestamp is used). */
  created?: number;
  /** Name of the Home folder it sits in (none = not in a folder). */
  folder?: string;
  projectData: ProjectSaveData;
}




