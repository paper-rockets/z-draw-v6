import { SkyGround, type GroundKind } from './skyGround';
import { renderModelThumbnail } from './modelThumbnail';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { computeBoundsTree, disposeBoundsTree, acceleratedRaycast } from 'three-mesh-bvh';
import {
  BrushSettings,
  Layer,
  LayerBlendMode,
  ModelMetadata,
  StrokeDescriptor,
  StrokePoint,
  SymmetryMode,
  ToolType,
  LightingPreset,
  PostProcessSettings,
  TransformJoystickMode,
  TransformTargetScope,
  PerfectViewInfo,
  PerfectViewType,
  GPUInfo,
  ModelDisplayMode,
  Guide3D,
  LiquifySettings,
  CustomMirrorPlane,
  BentGuideConfig,
  LoftSurfaceConfig,
  HolisticStrokeDNA,
  LoadedModelInfo,
  ProjectSaveData,
  SavedPrimitive,
  PackedModel,
  ActiveGuideReference,
  SelectionSummary,
} from '../types';
import {
  DEFAULT_SHAPE_SNAP_TOLERANCE, ShapeSnapResult, SnapOptions, fitStraightLine,
} from './shapeSnapping';
import { RefitOptions } from './strokeFitting';

import { ConformalBeadGenerator } from './conformalBeadGenerator';
import { MaterialCache } from './materialCache';
import { UVPaintingEngine } from './uvPaintingEngine';
import { PostProcessingEngine } from './postProcessingEngine';
import { ProgressiveRayTracer } from './ProgressiveRayTracer';
import { PathTracingProgressInfo, SavedView, SmoothingAlgorithm } from '../types';
import { SampleModelFactory } from './sampleModels';
import { modelLoader } from './modelLoader';
import { resolveAssetUrl } from '../utils/assetUrl';
import { StrokeSmoother } from './strokeSmoother';
import { ProceduralSkyEngine, SkyPresetName, SkySettings } from './proceduralSky';
import { VolumetricLiquifyEngine } from './liquifyEngine';
import { LoftGuideEngine } from './loftEngine';
import { ScaffoldingEngine } from './scaffoldingEngine';
import { XREngine } from './xrEngine';
import { MediaCaptureController } from './mediaCaptureController';
import {
  CollisionGuideMeshConfig,
  ScaffoldProxyType,
  ScaffoldRenderMode,
  PrimitiveTopologyConfig,
} from '../types';
import { setModelSource } from './modelPacking';
import { ProjectSerializationState } from './projectSerializer';
import { CameraController } from './cameraController';
import { Backplate } from './backplate';
import { PlanePreset } from './sheetPresets';
import { LightingController, StudioLightingState } from './lightingController';
import { TransformController } from './transformController';
import { LiveCameraManager } from './liveCameraManager';
import { StrokePipeline } from './strokePipeline';
import { modelNormalization } from './modelNormalization';
import { GuideController, GuideRemoveEntry } from './guideController';
import {
  SavedSheet, SheetPose,
} from './sheets';
import { getQualityProfile, resolvePixelRatio, QualityProfile } from '../utils/deviceProfile';
import { isDiagnosticsEnabled } from '../utils/diagnostics';
import { FastSurfaceRaycaster } from './FastSurfaceRaycaster';
import { HistoryCarry } from './historyCarry';
import * as SheetOps from './engineSheets';
import {
  _pA, _pB, _pC, _nA, _nB, _nC, _localHit, _baryCoord, _interpolatedNorm, _invObjMatrix, _cameraOffset,
  _viewDirScratch, _panForward, _panRight, _panUp, _AXIS_FRONT, _AXIS_BACK, _AXIS_TOP, _AXIS_BOTTOM,
  _AXIS_RIGHT, _AXIS_LEFT, _SEAM_JITTER,
} from './engineScratch';
import * as SelectionOps from './engineSelection';
import * as SelectionEditOps from './engineSelectionEdit';
import * as ModelSetupOps from './engineModelSetup';
import * as LoaderOps from './engineLoaders';
import * as RaycastOps from './engineRaycast';
import * as StrokeStartOps from './engineStrokeStart';
import * as StrokePointOps from './engineStrokePoint';
import * as StrokeEndOps from './engineStrokeEnd';
import * as HistoryOps from './engineHistory';
import * as LayerOps from './engineLayers';
import * as SceneOps from './engineScene';
import * as ProjectOps from './engineProject';
import * as RenderLoopOps from './engineRenderLoop';
import * as CutoutPassOps from './engineCutoutPass';
import * as ModelDisplayOps from './engineModelDisplay';
import * as CaptureOps from './engineCapture';
import * as GuideOps from './engineGuides';
import * as DisposeOps from './engineDispose';
import * as ClayOps from './engineClay';
import type { ClayInScene, ClayStroke } from './clay/clayInScene';
import { resetBrushPresetsToStarters } from '../presets/brushPresetStore';
import { DropShadow } from './dropShadow';


// Patch Three.js geometry and mesh prototypes with BVH accelerated raycasting
try {
  (THREE.BufferGeometry.prototype as any).computeBoundsTree = computeBoundsTree;
  (THREE.BufferGeometry.prototype as any).disposeBoundsTree = disposeBoundsTree;
  THREE.Mesh.prototype.raycast = acceleratedRaycast;
} catch (e) {
  console.warn('BVH raycast acceleration setup notice:', e);
}

/**
 * Result of a surface or spatial-plane raycast.
 *
 * Instances are pooled per engine and mutated in place, so the vectors are only
 * valid until the next raycast. Anything stored beyond that (stroke points,
 * undo history) must clone them first.
 */
export interface RaycastResult {
  hit: boolean;
  point: THREE.Vector3;
  worldPoint: THREE.Vector3;
  normal: THREE.Vector3;
  worldNormal: THREE.Vector3;
  uv?: THREE.Vector2;
  mesh?: THREE.Mesh;
  distance?: number;
}

export type UnifiedHistoryEntry =
  | GuideRemoveEntry
  /** Owner 2026-11-20: a Material put on the models (Colour > Material > Apply to Model) is one Undo step. */
  | { kind: 'model-material'; changes: { mesh: THREE.Mesh; before: THREE.Material | THREE.Material[]; after: THREE.Material | THREE.Material[] }[]; timestamp: number }
  | {
      kind: 'sheet-transform';
      sheet: THREE.Mesh;
      before: SheetOps.SheetUndoPose;
      after: SheetOps.SheetUndoPose;
      timestamp: number;
    }
  | {
      kind: 'sheet-add' | 'sheet-remove';
      sheet: THREE.Mesh;
      timestamp: number;
    }
  | {
      kind: 'plane-rotation';
      before: [number, number, number, number];
      after: [number, number, number, number];
      timestamp: number;
    }
  | {
      kind: 'stroke-edit';
      before: StrokeDescriptor[];
      after: StrokeDescriptor[];
      timestamp: number;
    }
  | {
      kind: 'stroke';
      action: { type: 'create' | 'erase'; strokes: StrokeDescriptor[] };
      timestamp: number;
    }
  | {
      kind: 'transform';
      scope: TransformTargetScope;
      inverseMatrix: THREE.Matrix4;
      forwardMatrix: THREE.Matrix4;
      layerId?: string;
      strokeIds?: string[];
      modelId?: string;
      timestamp: number;
    }
  | {
      kind: 'uv';
      timestamp: number;
    }
  | {
      /** Clay strokes made in Clay (Project > Clay studio); dropped from Undo when Clay ends. */
      kind: 'clay';
      strokes: ClayStroke[];
      timestamp: number;
    }
  | {
      kind: 'primitive';
      /** Older entries omitted this and represent creation. */
      action?: 'create' | 'delete';
      objectId: string;
      object: THREE.Object3D;
      timestamp: number;
    };

export type { StudioLightingState };

declare global {
  interface Window {
    RayEngine?: {
      screenToWorld: (clientX: number, clientY: number, isSpatial?: boolean, depth?: number) => StrokePoint | null;
      checkHover: (clientX: number, clientY: number) => boolean;
      refreshRect: () => DOMRect;
      raycastModel: (screenX: number, screenY: number) => any;
      loadGLTF: (url: string, name?: string) => Promise<void>;
    };
  }
}

export class StudioEngine {
  container: HTMLElement;
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  public cameraController!: CameraController;
  get camera(): THREE.PerspectiveCamera { return this.cameraController.camera; }
  set camera(c: THREE.PerspectiveCamera) { this.cameraController.camera = c; }
  raycaster: THREE.Raycaster;
  public fastRaycaster: FastSurfaceRaycaster;
  beadGenerator: ConformalBeadGenerator;
  materialCache: MaterialCache;
  strokeSmoother: StrokeSmoother = new StrokeSmoother();
  strokeSequenceIndex: number = 0;
  lastHitMesh: THREE.Mesh | null = null;
  public uvEngine: UVPaintingEngine;
  public postEngine: PostProcessingEngine;
  public postProcessing?: PostProcessingEngine;
  public progressiveRayTracer?: ProgressiveRayTracer;
  public onPathTracingProgress?: (info: PathTracingProgressInfo) => void;
  public skyEngine: ProceduralSkyEngine;
  public liquifyEngine: VolumetricLiquifyEngine;
  public loftEngine: LoftGuideEngine;
  public scaffoldingEngine: ScaffoldingEngine;
  public xrEngine: XREngine;
  public liveCamera: LiveCameraManager;
  public guideController!: GuideController;
  mediaCaptureController: MediaCaptureController;
  savedEngineSceneBackground: THREE.Color | THREE.Texture | null = null;
  hasSavedEngineSceneBackground = false;
  activeLiveCameraTexture: THREE.Texture | null = null;

  readonly transparencyDiagnosticsEnabled = isDiagnosticsEnabled();
  rayEngineApi: any = null;
  public isAutoOrbitActive: boolean = false;
  autoOrbitSpeed: number = 0.012;
  gpuTimerExt: any = null;
  gpuActiveQuery: WebGLQuery | null = null;
  gpuQueryTimeMs: number = 0;
  cpuFrameTimeMs: number = 0;
  totalDrawCalls: number = 0;
  totalTriangles: number = 0;

  // Visual & Lighting
  private ambientIntensity: number = 0.5;
  private directionalIntensity: number = 1.0;
  private modelColor: string = '#ffffff';
  private modelRoughness: number = 0.5;
  private modelMetalness: number = 0.0;
  modelOpacity: number = 1.0;
  modelWireframeOpacity: number = 0.0;
  isModelVisible: boolean = true;

  // Groups
  modelRoot: THREE.Group;
  strokeRoot: THREE.Group;
  worldStrokeRoot: THREE.Group;
  cutoutRoot: THREE.Group;
  worldCutoutRoot: THREE.Group;
  cutoutOutlineVisible: boolean = false;
  cutoutOutlineMaterial: THREE.LineDashedMaterial = new THREE.LineDashedMaterial({
    color: 0x22d3ee,
    dashSize: 0.08,
    gapSize: 0.04,
    scale: 1,
    transparent: true,
    opacity: 0.7,
    depthTest: false,
    depthWrite: false,
  });
  helperRoot: THREE.Group;
  private lightsRoot: THREE.Group;
  guideColliderMeshes: Map<string, THREE.Mesh> = new Map();
  dracoLoader: DRACOLoader | null = null;
  modelDisplayMode: ModelDisplayMode = 'texture';

  // Model & Mesh references
  targetMeshes: THREE.Mesh[] = [];
  activeModelName: string = 'Drawing Canvas';
  public activeModelId: string | null = null;
  modelMetadata: ModelMetadata = {
    name: 'Drawing Canvas',
    vertexCount: 0,
    triangleCount: 0,
    meshCount: 0,
    dimensions: new THREE.Vector3(0, 0, 0),
    hasUVs: false,
  };

  // Camera Orbit State
  /** Live navigation state shared with the precision navigator. */
  public get cameraTarget(): THREE.Vector3 { return this.cameraController.cameraTarget; }
  public get cameraSpherical(): THREE.Spherical { return this.cameraController.cameraSpherical; }
  get targetSpherical(): THREE.Spherical { return this.cameraController.targetSpherical; }
  get targetPosition(): THREE.Vector3 { return this.cameraController.targetPosition; }

  // Active Stroke State & Pipeline
  public strokePipeline!: StrokePipeline;
  /** Set while Clay is on (Project > Clay studio): pen strokes then become clay. */
  public clay: ClayInScene | null = null;
  isDrawing: boolean = false;
  get activePoints(): StrokePoint[] { return this.strokePipeline.activePoints; }
  set activePoints(pts: StrokePoint[]) { this.strokePipeline.activePoints = pts; }
  get activeStrokeMeshes(): THREE.Mesh[] { return this.strokePipeline.activeStrokeMeshes; }
  set activeStrokeMeshes(m: THREE.Mesh[]) { this.strokePipeline.activeStrokeMeshes = m; }
  activeLayerId: string = 'layer_base_1';
  activeLayerOpacity: number = 1.0;
  strokes: Map<string, { descriptor: StrokeDescriptor; meshes: THREE.Mesh[]; batchId?: string }> = new Map();
  drawingLocked = false;

  /** Every line's meshes, oldest first (the order they were drawn). Used by the replay. */
  public getStrokeMeshGroups(): THREE.Mesh[][] {
    const list = Array.from(this.strokes.values(), (entry) => entry.meshes);
    const batched = this.strokePipeline?.batchManager?.getBatchMeshes?.() ?? [];
    if (batched.length > 0) {
      list.push(batched);
    }
    return list;
  }

  /** While true, startStroke does nothing (the replay locks drawing; the view still turns). */
  public setDrawingLocked(locked: boolean): void {
    this.drawingLocked = locked;
  }

  public isDrawingLocked(): boolean {
    return this.drawingLocked;
  }
  undoStack: Array<{ type: 'create' | 'erase'; strokes: StrokeDescriptor[] }> = [];
  redoStack: Array<{ type: 'create' | 'erase'; strokes: StrokeDescriptor[] }> = [];
  historyUndoStack: UnifiedHistoryEntry[] = [];
  historyRedoStack: UnifiedHistoryEntry[] = [];
  get activeStrokeBatch(): StrokeDescriptor[] { return this.strokePipeline.activeStrokeBatch; }
  set activeStrokeBatch(b: StrokeDescriptor[]) { this.strokePipeline.activeStrokeBatch = b; }
  get activeVacuumPurgedBatch(): StrokeDescriptor[] { return this.strokePipeline.activeVacuumPurgedBatch; }
  set activeVacuumPurgedBatch(b: StrokeDescriptor[]) { this.strokePipeline.activeVacuumPurgedBatch = b; }
  lastScreenCoords: { x: number; y: number } | null = null;
  lastCapturePoint: StrokePoint | null = null;
  isOverAir: boolean = false;
  currentDrawingDepth: number = 0;
  lastSurfaceWorldPoint: THREE.Vector3 = new THREE.Vector3();
  public get selectedStrokeId(): string | null { return this.strokePipeline.selectedStrokeId; }
  public set selectedStrokeId(id: string | null) { this.strokePipeline.selectedStrokeId = id; }
  public get clipboardStrokes(): StrokeDescriptor[] { return this.strokePipeline.clipboardStrokes; }
  public set clipboardStrokes(c: StrokeDescriptor[]) { this.strokePipeline.clipboardStrokes = c; }

  // QuickShape / Hold-to-Snap Interactive Gesture State
  holdToSnapTimer: any = null;
  quickShapeActive: boolean = false;
  quickShapeResult: ShapeSnapResult | null = null;
  quickShapeBasePoints: StrokePoint[] | null = null;
  quickShapeCenter: THREE.Vector3 | null = null;
  quickShapeAnchorScreen: { x: number; y: number } | null = null;
  quickShapeInitialDist: number = 0.05;
  quickShapeInitialAngle: number = 0.0;
  /** Where the pen really was, before the Steady Stroke tether held it back. */
  lastRawScreen: { x: number; y: number; pressure: number } | null = null;
  /** Magnetic snap anchor for the active stroke start point */
  activeStrokeSnappedStart: THREE.Vector3 | null = null;

  // Brush Visual Projection Decal
  cursorDecal: THREE.Mesh;

  // Lighting Controller
  public lightingController!: LightingController;
  /** Soft shadow straight down under the drawing (owner 2026-11-18); see dropShadow.ts. */
  public dropShadow: DropShadow | null = null;
  public get gridHelper(): THREE.GridHelper | null { return this.lightingController.gridHelper; }
  public get hemiLight(): THREE.HemisphereLight { return this.lightingController.hemiLight; }
  public get dirLight1(): THREE.DirectionalLight { return this.lightingController.dirLight1; }
  public get dirLight2(): THREE.DirectionalLight { return this.lightingController.dirLight2; }
  public get ambientLight(): THREE.AmbientLight { return this.lightingController.ambientLight; }
  public get studioGroundMesh(): THREE.Mesh | null { return this.lightingController.studioGroundMesh; }
  public get studioBackdropTexture(): THREE.CanvasTexture | null { return this.lightingController.studioBackdropTexture; }
  public get currentStudioTheme(): 'light' | 'dark' { return this.lightingController.currentStudioTheme; }
  public get studioLightingState(): StudioLightingState { return this.lightingController.studioLightingState; }

  // Animation & Rendering Loop Optimizations
  animationFrameId: number | null = null;
  /** Set while a PaperRockets drawing's stage is shown; runs before each drawn frame. */
  public paperrocketsStage: { clear(): void; getSaved?(): import('../types').SavedPaperRocketsStage | null; applySaved?(saved: import('../types').SavedPaperRocketsStage): Promise<void> } | null = null;
  public paperrocketsBeforeRender: ((camera: THREE.Camera) => void) | null = null;
  lastTime: number = performance.now();
  fps: number = 60;
  frameCount: number = 0;
  fpsTimer: number = 0;
  isDirty: boolean = true;
  loopLightDir: THREE.Vector3 = new THREE.Vector3();
  loopResolution: THREE.Vector2 = new THREE.Vector2();

  // Adaptive quality profile & frame pacing
  profile: QualityProfile;
  minFrameIntervalMs: number = 0;
  idleFrameIntervalMs: number = 0;
  lastRenderTime: number = 0;
  lastActivityTime: number = performance.now();
  hasAnimatedContent: boolean = false;
  isContextLost: boolean = false;
  viewportCovered: boolean = false;
  resizeRafId: number | null = null;
  pendingResize: { width: number; height: number } | null = null;

  // Reused raycast scratch: rebuilt in place instead of reallocated per sample.
  raycastTargetScratch: THREE.Mesh[] = [];
  intersectScratch: THREE.Intersection[] = [];
  raycastResult: RaycastResult = {
    hit: false,
    point: new THREE.Vector3(),
    worldPoint: new THREE.Vector3(),
    normal: new THREE.Vector3(),
    worldNormal: new THREE.Vector3(),
    uv: undefined,
    mesh: undefined,
    distance: 0,
  };

  // Reused per-frame payloads so the render loop allocates nothing.
  cameraChangePayload = { radius: 0, theta: 0, phi: 0 };
  private perfectViewScratch: PerfectViewInfo = { isPerfect: false, view: null, depthAxis: null };

  // Bound listeners retained so dispose() can actually remove them.
  handleWindowResize = (): void => {
    this.refreshRect();
  };
  handleWindowScroll = (): void => {
    this.refreshRect();
  };
  handleContextLost = (event: Event): void => {
    // Preventing the default tells the browser we intend to restore the context.
    event.preventDefault();
    this.isContextLost = true;
    if (this.animationFrameId !== null) {
      cancelAnimationFrame(this.animationFrameId);
      this.animationFrameId = null;
    }
    console.warn('WebGL context lost - rendering paused until restore.');
  };
  handleContextRestored = (): void => {
    this.isContextLost = false;
    try {
      this.renderer.setPixelRatio(resolvePixelRatio(this.profile));
      this.renderer.shadowMap.enabled = this.profile.shadows;
      this.renderer.shadowMap.type = this.profile.shadowMapType;
      if (this.container) {
        this.resize(this.container.clientWidth, this.container.clientHeight);
      }
      this.materialCache.clear();
      this.scene.environment = null;
      this.ensureBaselineLighting();
    } catch (e) {
      console.warn('WebGL context restore notice:', e);
    }
    this.markDirty();
    if (this.animationFrameId === null) {
      this.startLoop();
    }
    console.info('WebGL context restored - rendering resumed.');
  };

  // Transform Controller
  public transformController!: TransformController;
  public get transformActiveScope(): TransformTargetScope { return this.transformController.transformActiveScope; }
  public set transformActiveScope(s: TransformTargetScope) { this.transformController.transformActiveScope = s; }
  public get currentTransformTotalMatrix(): THREE.Matrix4 { return this.transformController.currentTransformTotalMatrix; }
  public get transformUndoStack() { return this.transformController.transformUndoStack; }
  public get customMirrorOrigin(): THREE.Vector3 { return this.guideController.customMirrorOrigin; }
  public get customMirrorNormal(): THREE.Vector3 { return this.guideController.customMirrorNormal; }
  public get customMirrorEnabled(): boolean { return this.guideController.customMirrorEnabled; }
  public get activeGuide(): ActiveGuideReference | null { return this.guideController.activeGuide; }
  public set activeGuide(guide: ActiveGuideReference | null) { this.guideController.setActiveGuide(guide); }
  lastPerfectViewInfo: PerfectViewInfo = {
    isPerfect: false,
    view: null,
    depthAxis: null,
  };

  // GPU Hardware & WebGPU Telemetry
  public gpuInfo: GPUInfo = {
    backend: 'webgl2',
    adapterName: 'Hardware Accelerated WebGL2',
    vendor: 'Standard GPU Vendor',
    architecture: 'Universal High-Performance Pipeline',
    isWebGPUSupported: false,
    maxTextureDimension2D: 4096,
    computeSupport: false,
    powerPreference: 'high-performance',
  };

  // Callbacks
  public onFpsUpdate?: (fps: number) => void;
  public onMetadataUpdate?: (meta: ModelMetadata) => void;
  public onHistoryChange?: (canUndo: boolean, canRedo: boolean) => void;
  public onViewChange?: (viewInfo: PerfectViewInfo) => void;
  public onGPUInfoUpdate?: (info: GPUInfo) => void;
  public onCameraChange?: (spherical: { radius: number; theta: number; phi: number }) => void;
  public onAutoSaveTrigger?: (reason?: string) => void;
  public onShapeSnapped?: (result: ShapeSnapResult) => void;
  public onDNAInjected?: (dna: HolisticStrokeDNA) => void;
  public onModelsChanged?: (models: LoadedModelInfo[]) => void;


  private get navigatorSensitivity(): number { return this.cameraController.navigatorSensitivity; }
  currentLayers: Layer[] = [];
  activeLayerBlendMode: LayerBlendMode = 'normal';

  activeSelectedModelId: string | null = null;
  activeSelectedLayerId: string | null = null;
  /** Lines picked by tap or lasso; the target of the 'selected_strokes' scope. */
  selectedStrokeIds: string[] = [];
  /** What the frame and gizmo act on, told by SelectionFrame (pickedOutline.ts). */
  outlineScope: TransformTargetScope | null = null;
  /** Bumped whenever what is selected changes (not when it moves; see getSelectionRevision). */
  selectionChangeCount = 0;
  readonly selectionBoxScratch = new THREE.Box3();
  readonly selectionCornerScratch = new THREE.Vector3();
  readonly selectionShapeMatrix = new THREE.Matrix4();
  readonly selectionShapeBox = new THREE.Box3();
  readonly selectionShapeVec = new THREE.Vector3();
  readonly selectionShapeQuat = new THREE.Quaternion();
  readonly selectionShapeQuatInv = new THREE.Quaternion();
  guideHelperMesh: THREE.Mesh | null = null;
  cachedRect: DOMRect | null = null;
  /** The ACTIVE drawing sheet: where the next surface line lands. Other sheets live in modelRoot too. */
  drawingPlaneMesh: THREE.Mesh | null = null;
  /** Faint outline showing where an Open Air line lands, visible only while drawing one. */
  airGhost: THREE.Group | null = null;
  public get generatedEnvTexture(): THREE.Texture | null { return this.lightingController.generatedEnvTexture; }
  public set generatedEnvTexture(t: THREE.Texture | null) { this.lightingController.generatedEnvTexture = t; }
  /**
   * Whether the procedural sky dome may be shown. Low-power devices start with it
   * off - it is a full-screen procedural shader pass - but the user can re-enable
   * it explicitly from the Skybox panel via setSkyPreset().
   */
  skyEnabled: boolean = true;

  constructor(container: HTMLElement) {
    this.container = container;

    // 0. Resolve the adaptive quality profile once. Every renderer, engine and
    // material decision below reads from it so a low-power tablet never pays for
    // desktop-class fill rate, VRAM or shader precision.
    const profile = getQualityProfile();
    this.profile = profile;

    // 1. WebGL Renderer with Stencil Buffer & Depth Preservation
    this.renderer = new THREE.WebGLRenderer({
      antialias: profile.antialias,
      stencil: true, // Required for stencil masking pipeline
      // Kept on every device (owner 2026-10-22: a tablet screenshot turned the whole page black
      // when the low-power profile dropped it; the canvas only redraws when something changes).
      preserveDrawingBuffer: true,
      powerPreference: profile.powerPreference,
      // highp fragment math stalls the Mali/Adreno ALUs; mediump is ample for
      // the shading this app performs.
      precision: profile.precision,
      failIfMajorPerformanceCaveat: false,
    });
    this.renderer.setSize(container.clientWidth, container.clientHeight);
    this.renderer.setPixelRatio(resolvePixelRatio(profile));
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    this.renderer.toneMappingExposure = 1.0;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.autoClear = true;
    this.renderer.autoClearStencil = true;
    this.renderer.setClearColor(0x242629, 1.0);
    this.renderer.sortObjects = true;

    // Shadow policy: off entirely on low-power hardware (a single depth pass over
    // the model doubles draw calls for a barely visible result at 1.0 DPR).
    this.renderer.shadowMap.enabled = profile.shadows;
    this.renderer.shadowMap.type = profile.shadowMapType;
    this.renderer.shadowMap.autoUpdate = profile.shadows;

    this.renderer.domElement.setAttribute('role', 'region');
    this.renderer.domElement.setAttribute('aria-label', '3D Drawing Canvas');
    this.renderer.domElement.setAttribute('aria-description', 'Drag with stylus, mouse, or touch to draw in 3D space.');
    this.renderer.domElement.tabIndex = 0;
    container.appendChild(this.renderer.domElement);

    // Frame pacing derived from the profile.
    this.minFrameIntervalMs = profile.targetFps > 0 ? 1000 / profile.targetFps : 0;
    this.idleFrameIntervalMs = profile.idleFps > 0 ? 1000 / profile.idleFps : 0;

    // Cache viewport bounding rect
    this.refreshRect();
    window.addEventListener('resize', this.handleWindowResize);
    window.addEventListener('scroll', this.handleWindowScroll, true);

    // WebGL context loss recovery (common on memory-pressured Android tablets when
    // the app is backgrounded or another GPU-heavy tab claims the context).
    this.renderer.domElement.addEventListener('webglcontextlost', this.handleContextLost, false);
    this.renderer.domElement.addEventListener('webglcontextrestored', this.handleContextRestored, false);

    // Run asynchronous WebGPU and GPU hardware detection
    this.detectGPUHardware();

    // 2. Scene Hierarchy (Default Dark Slate Studio Theme)
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x242629);

    // 3. Camera Controller
    this.cameraController = new CameraController({
      width: container.clientWidth,
      height: container.clientHeight,
      onDirty: () => this.markDirty(),
      onCameraChange: (spherical) => {
        this.cameraChangePayload.radius = spherical.radius;
        this.cameraChangePayload.theta = spherical.theta;
        this.cameraChangePayload.phi = spherical.phi;
        this.onCameraChange?.(this.cameraChangePayload);
      },
      onProjectionChange: (mode, fov) => this.onProjectionChange?.(mode, fov),
    });
    this.updateCameraPosition();

    // 4. Groups with explicit render queue
    this.helperRoot = new THREE.Group();
    this.helperRoot.renderOrder = 1;

    this.modelRoot = new THREE.Group();
    this.modelRoot.renderOrder = 2; // Model renders first, writes depth and stencil

    this.cutoutRoot = new THREE.Group();
    this.cutoutRoot.name = 'cutoutRoot';
    this.cutoutRoot.renderOrder = 0; // Cutout depth pre-pass draws before models
    this.modelRoot.add(this.cutoutRoot);

    this.strokeRoot = new THREE.Group();
    this.strokeRoot.renderOrder = 5; // Stroke geometry renders with depthTest=true, depthWrite=false

    // Attach strokes directly as child of modelRoot so surface strokes stay locked to the model in 3D space
    this.modelRoot.add(this.strokeRoot);

    this.worldCutoutRoot = new THREE.Group();
    this.worldCutoutRoot.name = 'worldCutoutRoot';
    this.worldCutoutRoot.renderOrder = 0;
    this.scene.add(this.worldCutoutRoot);

    // Dedicated world-space stroke root for mid-air drawings (independent of model movements)
    this.worldStrokeRoot = new THREE.Group();
    this.worldStrokeRoot.renderOrder = 5;
    this.scene.add(this.worldStrokeRoot);

    this.lightsRoot = new THREE.Group();

    this.scene.add(this.helperRoot);
    this.scene.add(this.modelRoot);
    this.scene.add(this.lightsRoot);

    // 5. Tooling & Engines
    this.raycaster = new THREE.Raycaster();
    this.fastRaycaster = new FastSurfaceRaycaster(this.camera);
    this.fastRaycaster.setViewport(container.clientWidth || 1, container.clientHeight || 1);
    this.beadGenerator = new ConformalBeadGenerator();
    this.beadGenerator.coordinateRoot = this.modelRoot;
    this.materialCache = new MaterialCache();
    this.uvEngine = new UVPaintingEngine(profile.uvPaintResolution, profile.uvHistoryDepth);
    this.uvEngine.setRenderer(this.renderer);
    this.liquifyEngine = new VolumetricLiquifyEngine(this.beadGenerator);
    this.loftEngine = new LoftGuideEngine();
    this.scene.add(this.loftEngine.getGuideRoot());
    this.scaffoldingEngine = new ScaffoldingEngine();
    this.scene.add(this.scaffoldingEngine.getScaffoldRoot());
    this.guideController = new GuideController({
      loftEngine: this.loftEngine,
      scaffoldingEngine: this.scaffoldingEngine,
      getCamera: () => this.camera,
      getCameraTarget: () => this.cameraTarget,
      getStrokes: () => this.strokes,
      getActiveLayerId: () => this.activeLayerId,
      addPrimitiveToScene: (mesh, name) => this.addPrimitiveToScene(mesh, name),
      markDirty: () => this.markDirty(),
      pushHistory: (entry) => { this.historyUndoStack.push(entry); this.historyRedoStack = []; this.notifyHistory(); },
    });
    this.xrEngine = new XREngine({
      renderer: this.renderer,
      helperRoot: this.helperRoot,
      modelRoot: this.modelRoot,
      onDirty: () => this.markDirty(),
    });
    this.postEngine = new PostProcessingEngine(
      this.renderer,
      this.scene,
      this.camera,
      container.clientWidth,
      container.clientHeight
    );
    this.postEngine.setSceneRenderer((target) => this.renderScene(target));

    // 6. Lighting and Studio Stage Controller
    this.lightingController = new LightingController({
      scene: this.scene,
      helperRoot: this.helperRoot,
      renderer: this.renderer,
      profile: this.profile,
      onDirty: () => this.markDirty(),
      onSetModelDisplayMode: (mode) => this.setModelDisplayMode(mode),
      onApplySkyPresetIfEnabled: (preset) => this.applySkyPresetIfEnabled(preset),
      getSkyEngine: () => this.skyEngine,
    });
    this.postEngine.setDirectionalLight(this.lightingController.dirLight1);
    this.lightingController.addedLights.onChange = () => this.onAutoSaveTrigger?.('added_lights');
    const floorPoint = new THREE.Vector3();
    this.dropShadow = new DropShadow(() => this.strokes,
      () => { const grid = this.lightingController.gridHelper; return grid ? grid.getWorldPosition(floorPoint).y : -1.2; },
      () => this.markDirty(), this.scene,
      () => {
        // The real key light (it is kept a little above the floor), so the shadow matches what the Light ball shows.
        const key = this.lightingController.dirLight1;
        const state = this.lightingController.getStudioLightingState();
        return { direction: key ? { x: key.position.x, y: key.position.y, z: key.position.z } : state.direction, floorShadow: state.shadowFloor !== false,
          realShadows: this.renderer.shadowMap.enabled && state.lineShadows !== false && !!key?.castShadow };
      });
 
    // 7. Transform Controller
    this.transformController = new TransformController({
      modelRoot: this.modelRoot,
      strokeRoot: this.strokeRoot,
      getTargetMeshes: () => this.targetMeshes,
      getStrokes: () => this.strokes,
      getActiveLayerId: () => this.activeLayerId,
      getSelectedStrokeIds: () => this.selectedStrokeIds,
      getActiveSelectedModelId: () => this.activeSelectedModelId,
      getDrawingPlaneMesh: () => this.drawingPlaneMesh,
      getCamera: () => this.camera,
      getCameraTarget: () => this.cameraTarget,
      getContainer: () => this.container,
      getNavigatorSensitivity: () => this.navigatorSensitivity,
      markDirty: () => this.markDirty(),
      notifyHistory: () => this.notifyHistory(),
      pushHistoryUndo: (entry) => this.historyUndoStack.push(entry),
      clearHistoryRedo: () => { this.historyRedoStack = []; },
      getActiveGuideMesh: () => this.getActiveGuideMesh(),
      getGuideRoot: () => this.loftEngine.getGuideRoot(),
      getScaffoldRoot: () => this.scaffoldingEngine.getScaffoldRoot(),
    });

    // 8. Stroke Pipeline
    this.strokePipeline = new StrokePipeline({
      strokes: this.strokes,
      strokeRoot: this.strokeRoot,
      worldStrokeRoot: this.worldStrokeRoot,
      cutoutRoot: this.cutoutRoot,
      worldCutoutRoot: this.worldCutoutRoot,
      isCutoutOutlineVisible: () => this.cutoutOutlineVisible,
      helperRoot: this.helperRoot,
      getCamera: () => this.camera,
      getRaycaster: () => this.raycaster,
      getTargetMeshes: () => this.targetMeshes,
      getActiveLayerId: () => this.activeLayerId,
      getActiveLayerOpacity: () => this.activeLayerOpacity,
      getLayerState: (layerId: string) => this.getEffectiveLayerState(layerId),
      getShieldDistance: (ray) => this.guideController.shieldDistance(ray),
      materialCache: this.materialCache,
      beadGenerator: this.beadGenerator,
      getCustomMirrorOrigin: () => this.customMirrorOrigin,
      getCustomMirrorNormal: () => this.customMirrorNormal,
      sampleColorAtScreen: (screenX, screenY, clientX, clientY) => this.sampleColorAtScreen(screenX, screenY, clientX, clientY),
      raycastModel: (screenX, screenY, settings) => this.raycastModel(screenX, screenY, settings),
      onDNAInjected: (dna) => this.onDNAInjected?.(dna),
      onAutoSaveTrigger: (reason) => this.onAutoSaveTrigger?.(reason),
      notifyHistory: () => this.notifyHistory(),
      markDirty: () => this.markDirty(),
      nextStrokeSequence: () => ++this.strokeSequenceIndex,
      pushUndoAction: (action) => {
        this.historyUndoStack.push({
          kind: 'stroke',
          action,
          timestamp: Date.now(),
        });
      },
      clearRedoStacks: () => {
        this.redoStack = [];
        this.historyRedoStack = [];
      },
      resetActiveDrawingState: () => {
        this.isDrawing = false;
        this.lastScreenCoords = null;
        this.lastCapturePoint = null;
        this.isOverAir = false;
        this.lastHitMesh = null;
        this.strokeSmoother.reset();
      },
      filterHistoryForLayer: (layerId) => {
        this.undoStack = this.undoStack.filter((batch) => !batch.strokes.some((s) => s.layerId === layerId));
        this.redoStack = this.redoStack.filter((batch) => !batch.strokes.some((s) => s.layerId === layerId));
      },
    });

    // Sky engine initialized with off by default for clean white studio background
    this.skyEngine = new ProceduralSkyEngine(this.scene);
    this.skyEngine.setLights(
      this.lightingController.dirLight1,
      this.lightingController.ambientLight,
      this.lightingController.dirLight2
    );
    this.skyEnabled = false;
    this.skyEngine.applyPreset('off');
    // Every sky change redraws, even in an otherwise idle scene, and the studio light follows the sky's sun.
    this.skyEngine.setChangeListener(() => { this.syncStudioLightFromSky(); this.markDirty(); });

    // Live Camera & AR Passthrough Engine
    this.liveCamera = new LiveCameraManager();

    // 8. 3D Brush Cursor Decal Ring: refined hairline reticle
    const cursorGeom = new THREE.RingGeometry(0.94, 1.0, 48);
    const cursorMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.45,
      depthTest: true,
      depthWrite: false,
    });
    this.cursorDecal = new THREE.Mesh(cursorGeom, cursorMat);
    this.cursorDecal.renderOrder = 10;
    this.cursorDecal.visible = false;
    this.scene.add(this.cursorDecal);

    this.mediaCaptureController = new MediaCaptureController({
      getCanvas: () => this.renderer.domElement,
      renderScene: (target) => this.renderScene(target ?? null),
      getCursorDecalVisible: () => this.cursorDecal?.visible ?? false,
      setCursorDecalVisible: (v) => {
        if (this.cursorDecal) this.cursorDecal.visible = v;
      },
      getCutoutOutlineVisible: () => this.cutoutOutlineVisible,
      setCutoutOutlineVisible: (v) => this.setCutoutOutlineVisible(v),
      getStrokes: () => this.strokes,
      getCameraSpherical: () => ({
        theta: this.cameraController.cameraSpherical.theta,
        phi: this.cameraController.cameraSpherical.phi,
        radius: this.cameraController.cameraSpherical.radius,
      }),
      setCameraView: (theta, phi, radius, instant) =>
        this.cameraController.setCameraView(theta, phi, radius, instant),
      getCameraPose: () => this.cameraController.getViewState(),
      setCameraPose: (pose) => this.cameraController.applyViewState(pose, true),
      getModelRoot: () => this.modelRoot,
      getStrokeRoot: () => this.strokeRoot,
    });

    // 9. Attach global RayEngine interface for 100% interoperability
    if (typeof window !== 'undefined') {
      if (this.transparencyDiagnosticsEnabled) {
        (window as any).__STUDIO_ENGINE__ = this;
      }
      this.rayEngineApi = {
        screenToWorld: (clientX: number, clientY: number, isSpatial: boolean = false, depth: number = 6.0) =>
          this.screenToWorld(clientX, clientY, isSpatial, depth),
        checkHover: (clientX: number, clientY: number) => this.checkHover(clientX, clientY),
        refreshRect: () => this.refreshRect(),
        raycastModel: (screenX: number, screenY: number) => this.raycastModel(screenX, screenY),
        loadGLTF: (url: string, name?: string) => this.loadGLTF(url, name || 'Custom Model'),
      };
      window.RayEngine = this.rayEngineApi;
      (window as any).studioEngine = this;
      (window as any).THREE = THREE;
    }

    // 10. Start with Default Drawing Plane on Canvas Load
    this.setupDefaultDrawingPlane();

    // 11. WebGL2 timing is diagnostics-only; normal rendering does not create
    // or poll timer queries every frame.
    if (this.transparencyDiagnosticsEnabled) {
      try {
        const gl = this.renderer.getContext();
        if (typeof WebGL2RenderingContext !== 'undefined' && gl instanceof WebGL2RenderingContext) {
          this.gpuTimerExt = gl.getExtension('EXT_disjoint_timer_query_webgl2');
        }
      } catch (_) {}
    }

    // 13. Start Render Loop
    this.startLoop();
  }

  /**
   * Refreshes and returns the cached viewport DOMRect
   */
  public refreshRect(): DOMRect {
    if (this.container) {
      this.cachedRect = this.container.getBoundingClientRect();
    } else {
      this.cachedRect = new DOMRect(0, 0, window.innerWidth, window.innerHeight);
    }
    return this.cachedRect;
  }

  public screenToWorld(
    clientX: number,
    clientY: number,
    isSpatial: boolean = false,
    spatialDepth: number = 6.0,
  ): StrokePoint | null {
    return RaycastOps.screenToWorld.call(this, clientX, clientY, isSpatial, spatialDepth);
  }

  public checkHover(clientX: number, clientY: number): boolean { return RaycastOps.checkHover.call(this, clientX, clientY); }
  getDRACOLoader(): DRACOLoader { return LoaderOps.getDRACOLoader.call(this); }

  public getModelMetadata(): ModelMetadata {
    return { ...this.modelMetadata };
  }

  /**
   * Debug-only inspection hook used by the Android test bridge.  Keeping the
   * count on the engine (rather than reaching into a removed stroke-manager
   * abstraction) makes the assertion reflect the source of truth.
   */
  public getStrokeCount(): number {
    return this.strokes.size;
  }

  public getStrokeIds(): string[] {
    return [...this.strokes.keys()];
  }

  public getCutoutCount(): number {
    let count = 0;
    if (this.cutoutRoot) {
      count += this.cutoutRoot.children.length;
    }
    if (this.worldCutoutRoot) {
      count += this.worldCutoutRoot.children.length;
    }
    return count;
  }

  public getCursorScreenPos(): { x: number; y: number; visible: boolean } { return RaycastOps.getCursorScreenPos.call(this); }

  /** Removes the newest stroke through the normal selection/delete path. */
  public eraseDebugTestStroke(): boolean {
    const lastId = this.getStrokeIds().at(-1);
    if (!lastId) return false;
    this.selectStroke(lastId);
    return this.deleteSelectedStroke();
  }

  public setDebugModelFixture(variant: 'box' | 'sphere'): ModelMetadata { return LoaderOps.setDebugModelFixture.call(this, variant); }

  /**
   * Inserts a deterministic, valid stroke for device/integration tests.
   * This deliberately uses the same descriptor -> mesh pipeline as restored
   * projects, so it exercises material and geometry creation without relying
   * on a particular screen coordinate or model raycast hit.
   */
  public addDebugTestStroke(settings: BrushSettings, layerId?: string): number {
    const resolvedLayerId = layerId || this.activeLayerId || this.currentLayers[0]?.id || 'layer_base_1';
    const layer = this.currentLayers.find((candidate) => candidate.id === resolvedLayerId);
    this.activeLayerId = resolvedLayerId;
    this.activeLayerOpacity = layer?.opacity ?? 1;

    const center = this.cameraTarget.clone();
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(this.camera.quaternion).normalize();
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(this.camera.quaternion).normalize();
    const normal = this.camera.getWorldDirection(new THREE.Vector3()).negate().normalize();
    const now = performance.now();
    const points: StrokePoint[] = [-1, 0, 1].map((step) => ({
      position: center.clone().addScaledVector(right, step * 0.14).addScaledVector(up, Math.sin(step * 0.5) * 0.03),
      normal: normal.clone(),
      surfaceOffset: settings.surfaceOffset || 0.0045,
      pressure: 0.75,
      isSurfaceHit: false,
      time: now + (step + 1) * 8,
    }));
    const descriptor: StrokeDescriptor = {
      id: `debug_test_stroke_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      layerId: resolvedLayerId,
      tool: 'brush',
      points,
      settings: { ...settings, drawingMode: 'spatial_3d' },
      createdAt: Date.now(),
    };

    this.recreateStrokeFromDescriptor(descriptor);
    this.historyUndoStack.push({ kind: 'stroke', action: { type: 'create', strokes: [descriptor] }, timestamp: Date.now() });
    this.redoStack = [];
    this.historyRedoStack = [];
    this.notifyHistory();
    this.markDirty();
    return this.strokes.size;
  }

  public loadPresetModel(
    presetId: string,
    initialDisplayMode?: ModelDisplayMode,
    loadMode: 'add' | 'clear' = 'clear',
  ): Promise<void> {
    return LoaderOps.loadPresetModel.call(this, presetId, initialDisplayMode, loadMode);
  }

  public setModelObject(
    obj: THREE.Object3D,
    name: string,
    modelDef?: any,
    loadMode: 'add' | 'clear' = 'clear',
  ): void {
    return ModelSetupOps.setModelObject.call(this, obj, name, modelDef, loadMode);
  }

  /**
   * Direct 3D mesh loader alias for procedural shapes & CAD primitives
   */
  public loadDirectObject3D(obj: THREE.Object3D, name: string): void {
    this.setModelObject(obj, name);
  }

  public addPrimitiveToScene(obj: THREE.Object3D, name: string, options?: { keepPlace?: boolean }): void { return LoaderOps.addPrimitiveToScene.call(this, obj, name, options); }
  public snapActiveToGround(targetScope: TransformTargetScope = 'model'): void { return ModelSetupOps.snapActiveToGround.call(this, targetScope); }
  public liftOntoGround(targetScope: TransformTargetScope = 'model'): boolean { return ModelSetupOps.liftOntoGround.call(this, targetScope); }
  public deleteActiveSelection(): boolean { return SelectionOps.deleteActiveSelection.call(this); }
  public selectLayer(layerId: string | null): void { return SelectionOps.selectLayer.call(this, layerId); }

  // ==========================================
  // SELECTION (shared by the frame, Select panel and navigator)
  // ==========================================

  notifySelectionTargetChanged(): void { return SelectionOps.notifySelectionTargetChanged.call(this); }
  refreshSelectionHighlight(): void { return SelectionOps.refreshSelectionHighlight.call(this); }
  public getSelectionRevision(): number { return SelectionOps.getSelectionRevision.call(this); }
  public setSelectedStrokes(ids: string[]): void { return SelectionOps.setSelectedStrokes.call(this, ids); }

  backplate: Backplate | null = null;

  /** Picture behind everything (Stage panel > Backplate). Pass null to remove it. Saved in the project file. */
  public async setBackplate(dataUrl: string | null): Promise<void> {
    if (!this.backplate) this.backplate = new Backplate(this.scene, () => { this.markDirty(); if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('zd:background-changed')); });
    if (dataUrl) await this.backplate.set(dataUrl);
    else this.backplate.clear();
  }

  /**
   * A new blank scene: removes the drawing, every model and shape, and the background picture, and
   * brings back an empty sheet. Callers ask the person first (use the work-protection flow).
   * Clear canvas (clearAllStrokes) is different: it removes lines only.
   */
  public async newBlankScene(): Promise<void> {
    this.cancelStroke();
    // Owner 2026-10-26: Clear leaves nothing of an opened PaperRockets drawing (its background, sun, toon, fog, shadow floor).
    this.paperrocketsStage?.clear();
    this.clearAllStrokes();
    this.clearModel(true, false);
    resetBrushPresetsToStarters(); // a new project starts with the starter brush presets
    for (const g of this.getScaffolds()) this.removeScaffold(g.id); // no 3D guide is left over
    this.guideController.removeAllBentGuides(); // bent guides too (they stayed after Clear)
    this.toggleCustomMirrorPlane(false); // the mirror planes (X / Y / Z) go too (owner 2026-11-01: they stayed after Clear)
    this.lightingController.addedLights.clear();
    this.guideController.clearSavedGuides();
    await this.setBackplate(null);
    // Back to the plain default look: no sky, no ground, the theme's own backdrop, the sheet shown, the starting view
    this.setSkyPreset('off');
    this.setSkyGround('none');
    this.lightingController.applyStudioBackdrop(this.lightingController.currentStudioTheme);
    this.toggleDrawingPlane(true);
    this.resetCamera(true);
    this.markDirty();
  }

  public hasBackplate(): boolean {
    return !!this.backplate?.isOn();
  }

  public getBackplateDataUrl(): string | null {
    return this.backplate?.getDataUrl() ?? null;
  }

  public invertStrokeSelection(): number { return SelectionOps.invertStrokeSelection.call(this); }
  public getSelectedStrokeIds(): string[] { return SelectionOps.getSelectedStrokeIds.call(this); }
  public getSelectionBox(scope: TransformTargetScope, out?: THREE.Box3): THREE.Box3 { return SelectionOps.getSelectionBox.call(this, scope, out); }

  public getSelectionScreenRect(
    scope: TransformTargetScope,
  ): { x: number; y: number; width: number; height: number } | null {
    return SelectionOps.getSelectionScreenRect.call(this, scope);
  }

  public getSelectionScreenShape(
    scope: TransformTargetScope,
  ): ReturnType<typeof SelectionOps.getSelectionScreenShape> {
    return SelectionOps.getSelectionScreenShape.call(this, scope);
  }

  pushObjectCorners(object: THREE.Object3D, out: THREE.Vector3[]): void { return SelectionOps.pushObjectCorners.call(this, object, out); }
  pushLineCorners(descriptors: StrokeDescriptor[], out: THREE.Vector3[]): void { return SelectionOps.pushLineCorners.call(this, descriptors, out); }
  public getSelectionSummary(scope: TransformTargetScope): SelectionSummary { return SelectionOps.getSelectionSummary.call(this, scope); }

  public pickSelectable(
    ndcX: number,
    ndcY: number,
    radiusPx: number,
  ): | { type: 'stroke'; id: string; layerId: string } | { type: 'model'; id: string } | { type: 'canvas'; id: string } | { type: 'guide'; id: string } | null {
    return SelectionEditOps.pickSelectable.call(this, ndcX, ndcY, radiusPx);
  }

  public isCanvasSelected(): boolean { return SelectionEditOps.isCanvasSelected.call(this); }

  public findStrokeAt(ndcX: number, ndcY: number, radiusPx: number, onlyIds?: string[]): string | null {
    return SelectionEditOps.findStrokeAt.call(this, ndcX, ndcY, radiusPx, onlyIds);
  }

  findStrokeNearScreenPoint(
    ndcX: number,
    ndcY: number,
    radiusPx: number,
    onlyIds?: string[],
  ): string | null {
    return SelectionEditOps.findStrokeNearScreenPoint.call(this, ndcX, ndcY, radiusPx, onlyIds);
  }

  public deleteSelection(scope: TransformTargetScope): number { return SelectionEditOps.deleteSelection.call(this, scope); }
  public cloneSelection(scope: TransformTargetScope): number { return SelectionEditOps.cloneSelection.call(this, scope); }

  public cloneSelectionMirrored(
    scope: TransformTargetScope,
    axis: 'x' | 'y' | 'z',
  ): number {
    return SelectionEditOps.cloneSelectionMirrored.call(this, scope, axis);
  }

  public lassoSelect(
    polygon2D: { x: number; y: number }[],
    scope: TransformTargetScope,
  ): { type: 'stroke' | 'model' | 'none'; count: number; ids: string[] } {
    return SelectionEditOps.lassoSelect.call(this, polygon2D, scope);
  }

  /**
   * Check if user has active drawing strokes on canvas or models
   */
  public hasActiveDrawings(): boolean {
    return this.strokes.size > 0;
  }

  public loadGLTF(
    bufferOrUrl: ArrayBuffer | string,
    name: string,
    modelDef?: any,
    loadMode: 'add' | 'clear' = 'clear',
  ): Promise<void> {
    return LoaderOps.loadGLTF.call(this, bufferOrUrl, name, modelDef, loadMode);
  }

  keepModelSource<T>(
    source: Parameters<typeof setModelSource>[1],
    load: () => Promise<T>,
  ): Promise<T> {
    return LoaderOps.keepModelSource.call(this, source, load);
  }

  loadGLTFObject(
    bufferOrUrl: ArrayBuffer | string,
    name: string,
    modelDef?: any,
    loadMode: 'add' | 'clear' = 'clear',
  ): Promise<void> {
    return LoaderOps.loadGLTFObject.call(this, bufferOrUrl, name, modelDef, loadMode);
  }

  public loadOBJ(textOrUrl: string, name: string): Promise<void> { return LoaderOps.loadOBJ.call(this, textOrUrl, name); }

  public loadUniversalFiles(
    files: FileList | File[],
    customName?: string,
    loadMode: 'add' | 'clear' = 'clear',
    detail?: LoaderOps.ImportDetail,
  ): Promise<{ name: string; bytes: number; reduction: number; scene?: THREE.Group; metadata?: any; lighten?: LoaderOps.LightenOutcome; }> {
    return LoaderOps.loadUniversalFiles.call(this, files, customName, loadMode, detail);
  }

  loadUniversalFileObjects(
    files: File[],
    customName?: string,
    loadMode: 'add' | 'clear' = 'clear',
    detail?: LoaderOps.ImportDetail,
  ): Promise<{ name: string; bytes: number; reduction: number; scene?: THREE.Group; metadata?: any; lighten?: LoaderOps.LightenOutcome; }> {
    return LoaderOps.loadUniversalFileObjects.call(this, files, customName, loadMode, detail);
  }

  public raycastSpatialPlane(
    screenX: number,
    screenY: number,
    depthOffset: number = 0,
  ): RaycastResult {
    return RaycastOps.raycastSpatialPlane.call(this, screenX, screenY, depthOffset);
  }

  isStrokeDescendant(obj: THREE.Object3D): boolean { return RaycastOps.isStrokeDescendant.call(this, obj); }
  collectRaycastTargets(surfaceTarget?: 'sheet' | 'model'): THREE.Mesh[] { return RaycastOps.collectRaycastTargets.call(this, surfaceTarget); }
  warmLineBatchHitTrees(): void { RaycastOps.warmLineBatchHitTrees.call(this); }

  public raycastModel(
    screenX: number,
    screenY: number,
    settings?: BrushSettings,
  ): RaycastResult | null {
    return RaycastOps.raycastModel.call(this, screenX, screenY, settings);
  }

  public updateCursor(
    screenX: number,
    screenY: number,
    brushSize: number,
    settings?: BrushSettings,
    tool?: ToolType,
  ): void {
    return RaycastOps.updateCursor.call(this, screenX, screenY, brushSize, settings, tool);
  }

  public getActiveStrokeTip(
    settings: BrushSettings,
  ): { x: number; y: number; widthPx: number } | null {
    return RaycastOps.getActiveStrokeTip.call(this, settings);
  }

  public hideCursor(): void { return RaycastOps.hideCursor.call(this); }

  getStabilization(
    settings: BrushSettings,
  ): { algorithm: SmoothingAlgorithm; strength: number; tetherRadius: number; predictiveOn: boolean; predictiveLevel: number; recognizeShapes: boolean; angleSnapping: boolean; tolerance: number; } {
    return StrokeStartOps.getStabilization.call(this, settings);
  }

  getSnapOptions(angleSnapping: boolean): SnapOptions { return StrokeStartOps.getSnapOptions.call(this, angleSnapping); }

  public findNearestStrokeEndpoint(
    point: THREE.Vector3,
    maxDistance: number = 0.12,
    layerId?: string,
  ): THREE.Vector3 | null {
    return StrokeStartOps.findNearestStrokeEndpoint.call(this, point, maxDistance, layerId);
  }

  refitActiveStroke(level: number): void { return StrokeStartOps.refitActiveStroke.call(this, level); }

  public startStroke(
    screenX: number,
    screenY: number,
    settings: BrushSettings,
    tool: ToolType,
    layer: Layer,
    pressure: number = 1.0,
    symmetry: SymmetryMode = 'none',
  ): void {
    this.linesAtStrokeStart = this.strokes.size;
    return StrokeStartOps.startStroke.call(this, screenX, screenY, this.clayLook(settings, tool), tool, layer, pressure, symmetry);
  }
  /** Lines before the stroke began (-1 = no stroke); a drawing stroke that added none touched nothing to draw on. */
  private linesAtStrokeStart = -1;

  /** In Clay, drawing tools show a clay tube while the stroke is drawn. */
  private clayLook(settings: BrushSettings, tool: ToolType): BrushSettings {
    return this.clay && (tool === 'brush' || tool === 'free_brush' || tool === 'spatial_brush') ? this.clay.strokeLook(settings) : settings;
  }

  public startClay(): ClayInScene { return ClayOps.startClay.call(this); }
  public stopClay(keep: boolean): THREE.Mesh | null { return ClayOps.stopClay.call(this, keep); }
  strokesToClay(): boolean { return ClayOps.strokesToClay.call(this); }

  addStrokeMesh(
    mesh: THREE.Mesh,
    settings: BrushSettings,
    strokeParent: THREE.Group,
  ): void {
    return StrokeStartOps.addStrokeMesh.call(this, mesh, settings, strokeParent);
  }

  public addStrokePoint(
    screenX: number,
    screenY: number,
    settings: BrushSettings,
    tool: ToolType,
    pressure: number = 1.0,
    symmetry: SymmetryMode = 'none',
    skipGeometryUpdate: boolean = false,
    isCoalescedPoint: boolean = false,
  ): void {
    return StrokePointOps.addStrokePoint.call(this, screenX, screenY, this.clayLook(settings, tool), tool, pressure, symmetry, skipGeometryUpdate, isCoalescedPoint);
  }

  public addStrokePointsBatch(
    points: Array<{ x: number; y: number; pressure: number }>,
    settings: BrushSettings,
    tool: ToolType,
    symmetry: SymmetryMode = 'none',
  ): void {
    return StrokePointOps.addStrokePointsBatch.call(this, points, this.clayLook(settings, tool), tool, symmetry);
  }

  commitActiveSegment(
    settings: BrushSettings,
    tool: ToolType,
    tidy: boolean = false,
    symmetry: SymmetryMode = 'none',
  ): void {
    return StrokePointOps.commitActiveSegment.call(this, settings, tool, tidy, symmetry);
  }

  public endStroke(
    settings: BrushSettings,
    tool: ToolType,
    layerId: string,
    symmetry: SymmetryMode = 'none',
  ): void {
    const wasDrawing = this.isDrawing;
    const before = this.linesAtStrokeStart;
    this.linesAtStrokeStart = -1;
    StrokeEndOps.endStroke.call(this, this.clayLook(settings, tool), tool, layerId, symmetry);
    // Owner 2026-11-20: 'I'm drawing nowhere and not getting any feedback'. Viewport shows a short note.
    if (wasDrawing && before >= 0 && (tool === 'brush' || tool === 'free_brush') && this.strokes.size === before && typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('zd:stroke-missed', { detail: { onModel: settings.surfaceTarget === 'model' && settings.drawingMode !== 'spatial_3d' } }));
    }
  }

  public snapActiveStroke(
    settings: BrushSettings,
    symmetry: SymmetryMode = 'none',
  ): ShapeSnapResult | null {
    return StrokeEndOps.snapActiveStroke.call(this, settings, symmetry);
  }

  eraseAt(screenX: number, screenY: number, radiusWorld: number): void { return StrokeEndOps.eraseAt.call(this, screenX, screenY, radiusWorld); }

  public purgeStrokesIntersecting(
    screenX: number,
    screenY: number,
    radiusWorld: number = 0.05,
  ): StrokeDescriptor[] {
    return StrokeEndOps.purgeStrokesIntersecting.call(this, screenX, screenY, radiusWorld);
  }

  public sampleHolisticDNA(
    screenX: number,
    screenY: number,
    clientX?: number,
    clientY?: number,
  ): HolisticStrokeDNA {
    return StrokeEndOps.sampleHolisticDNA.call(this, screenX, screenY, clientX, clientY);
  }

  public cancelStroke(): void { return StrokeEndOps.cancelStroke.call(this); }

  updateActiveStrokeGeometry(
    settings: BrushSettings,
    symmetry: SymmetryMode,
  ): void {
    return StrokeEndOps.updateActiveStrokeGeometry.call(this, settings, symmetry);
  }

  applySymmetry(
    points: StrokePoint[],
    symmetry: SymmetryMode,
    index: number,
  ): StrokePoint[] {
    return StrokeEndOps.applySymmetry.call(this, points, symmetry, index);
  }

  getSymmetryCount(symmetry: SymmetryMode): number { return StrokeEndOps.getSymmetryCount.call(this, symmetry); }
  public undo(): boolean { return HistoryOps.undo.call(this); }
  public redo(layers: Layer[]): boolean { return HistoryOps.redo.call(this, layers); }
  public setActiveLayer(layerId: string, opacity: number = 1.0): void { return LayerOps.setActiveLayer.call(this, layerId, opacity); }
  public getActiveLayerId(): string { return LayerOps.getActiveLayerId.call(this); }

  public getEffectiveLayerState(
    layerId: string,
    layers: Layer[] = this.currentLayers,
  ): { visible: boolean; opacity: number; locked: boolean; blendMode: LayerBlendMode } {
    return LayerOps.getEffectiveLayerState.call(this, layerId, layers);
  }

  static effectiveState(layer: Layer, layerMap: Map<string, Layer>): { visible: boolean; opacity: number; locked: boolean; blendMode: LayerBlendMode } {
    let curr: Layer | undefined = layer;
    let visible = layer.visible;
    let opacity = layer.opacity;
    let locked = layer.locked;
    const visited = new Set<string>();
    while (curr && curr.parentId && !visited.has(curr.parentId)) {
      visited.add(curr.parentId);
      const parent = layerMap.get(curr.parentId);
      if (!parent) break;
      visible = visible && parent.visible;
      opacity = opacity * parent.opacity;
      locked = locked || parent.locked;
      curr = parent;
    }
    return { visible, opacity, locked, blendMode: layer.blendMode || 'normal' };
  }

  public syncLayers(layers: Layer[]): void { return LayerOps.syncLayers.call(this, layers); }

  public mergeLayerDown(
    topLayerId: string,
    bottomLayerId: string,
    topOpacity: number,
    topBlendMode: LayerBlendMode = 'normal',
  ): void {
    return LayerOps.mergeLayerDown.call(this, topLayerId, bottomLayerId, topOpacity, topBlendMode);
  }

  public clearAllStrokes(): void { return LayerOps.clearAllStrokes.call(this); }
  public setDrawingCanvasSize(width: number, height: number): void { return LayerOps.setDrawingCanvasSize.call(this, width, height); }
  public setDrawingCanvasOpacity(opacity: number): void { return LayerOps.setDrawingCanvasOpacity.call(this, opacity); }
  public setDrawingCanvasColor(color: string): void { return LayerOps.setDrawingCanvasColor.call(this, color); }
  public setDrawingPlaneAppearance(appearance: 'grid' | 'paper'): void { return LayerOps.setDrawingPlaneAppearance.call(this, appearance); }
  public deleteLayerStrokes(layerId: string): void { return LayerOps.deleteLayerStrokes.call(this, layerId); }
  public recalculateMeshNormals(layerId?: string): number { return LayerOps.recalculateMeshNormals.call(this, layerId); }

  public clearModel(
    restoreDrawingPlane: boolean = false,
    preserveStrokes: boolean = false,
  ): void {
    return SceneOps.clearModel.call(this, restoreDrawingPlane, preserveStrokes);
  }

  public setDrawingPlaneVisible(visible: boolean): void { return SceneOps.setDrawingPlaneVisible.call(this, visible); }
  targetMeshesWith(plane: THREE.Mesh): THREE.Mesh[] { return SceneOps.targetMeshesWith.call(this, plane); }

  public setupDefaultDrawingPlane(
    width: number = 3.6,
    height: number = 2.7,
    position: THREE.Vector3 = new THREE.Vector3(0, 0, 0),
  ): THREE.Mesh {
    return SceneOps.setupDefaultDrawingPlane.call(this, width, height, position);
  }

  public notifyModelsChanged(): void { return SceneOps.notifyModelsChanged.call(this); }
  public getLoadedModels(): LoadedModelInfo[] { return SceneOps.getLoadedModels.call(this); }
  public setActiveSelectedModel(modelId: string | null): void { return SceneOps.setActiveSelectedModel.call(this, modelId); }
  public getActiveSelectedModelId(): string | null { return SceneOps.getActiveSelectedModelId.call(this); }
  public getDrawingPlane(): THREE.Mesh | null { return SheetOps.getDrawingPlane.call(this); }
  public setDrawingPlaneRotation(quaternion: [number, number, number, number]): void { return SheetOps.setDrawingPlaneRotation.call(this, quaternion); }
  public commitDrawingPlaneRotation(before: [number, number, number, number]): void { return SheetOps.commitDrawingPlaneRotation.call(this, before); }

  // ==========================================
  // DRAWING SHEETS (several sheets, one active)
  // ==========================================

  public getSheets(): THREE.Mesh[] { return SheetOps.getSheets.call(this); }
  public getSheetInfo(): { count: number; index: number; hasPicture: boolean; pictureOpacity: number } { return SheetOps.getSheetInfo.call(this); }
  notifySheetsChanged(): void { return SheetOps.notifySheetsChanged.call(this); }
  public setActiveSheet(sheet: THREE.Mesh | null): void { return SheetOps.setActiveSheet.call(this, sheet); }
  public cycleActiveSheet(step: 1 | -1 = 1): void { return SheetOps.cycleActiveSheet.call(this, step); }
  public pickSheetAt(ndcX: number, ndcY: number, radiusPx = 0): THREE.Mesh | null { return SheetOps.pickSheetAt.call(this, ndcX, ndcY, radiusPx); }
  sheetDistanceAt(sheet: THREE.Mesh, ndcX: number, ndcY: number): number { return SheetOps.sheetDistanceAt.call(this, sheet, ndcX, ndcY); }
  public isNearActiveSheetBorder(px: number, py: number, tolerancePx = 30): boolean { return SheetOps.isNearActiveSheetBorder.call(this, px, py, tolerancePx); }
  addSheetToScene(sheet: THREE.Mesh): void { return SheetOps.addSheetToScene.call(this, sheet); }
  attachSheet(sheet: THREE.Mesh): void { return SheetOps.attachSheet.call(this, sheet); }
  detachSheet(sheet: THREE.Mesh): void { return SheetOps.detachSheet.call(this, sheet); }
  pushSheetHistory(entry: UnifiedHistoryEntry): void { return SheetOps.pushSheetHistory.call(this, entry); }
  newSheetScale(center: THREE.Vector3): number { return SheetOps.newSheetScale.call(this, center); }
  public addSheet(): THREE.Mesh { return SheetOps.addSheet.call(this); }

  public fitActiveSheet(
    center: THREE.Vector3,
    facing: THREE.Vector3,
    width: number,
    height: number,
  ): void {
    return SheetOps.fitActiveSheet.call(this, center, facing, width, height);
  }

  public addPictureSheet(dataUrl: string): Promise<THREE.Mesh | null> { return SheetOps.addPictureSheet.call(this, dataUrl); }
  placeNewSheet(sheet: THREE.Mesh, pose: SheetPose): void { return SheetOps.placeNewSheet.call(this, sheet, pose); }
  public deleteActiveSheet(): boolean { return SheetOps.deleteActiveSheet.call(this); }
  public cloneActiveSheet(): THREE.Mesh | null { return SheetOps.cloneActiveSheet.call(this); }
  public faceActiveSheetToCamera(): void { return SheetOps.faceActiveSheetToCamera.call(this); }
  public setActiveSheetPlane(kind: PlanePreset): void { return SheetOps.setActiveSheetPlane.call(this, kind); }
  public setActiveSheetPictureOpacity(opacity: number): void { return SheetOps.setActiveSheetPictureOpacity.call(this, opacity); }

  public getActiveSheetPose(
  ): SheetOps.SheetUndoPose | null {
    return SheetOps.getActiveSheetPose.call(this);
  }

  applySheetPose(
    sheet: THREE.Mesh,
    pose: SheetOps.SheetUndoPose,
  ): void {
    return SheetOps.applySheetPose.call(this, sheet, pose);
  }

  public commitSheetTransform(
    before: SheetOps.SheetUndoPose,
  ): void {
    return SheetOps.commitSheetTransform.call(this, before);
  }

  public moveActiveSheetByPixels(dxPx: number, dyPx: number): void { return SheetOps.moveActiveSheetByPixels.call(this, dxPx, dyPx); }
  /** Where the sheet was when a joystick / Turn gesture on it began (for its one undo step). */
  sheetTransformBefore: { position: [number, number, number]; quaternion: [number, number, number, number] } | null = null;
  public spinActiveSheet(radians: number): void { return SheetOps.spinActiveSheet.call(this, radians); }

  public turnActiveSheet(
    twist: number,
    rollX: number,
    rollY: number,
    pull: number,
  ): void {
    return SheetOps.turnActiveSheet.call(this, twist, rollX, rollY, pull);
  }

  showAirGhost(depthOffset: number): void { return SheetOps.showAirGhost.call(this, depthOffset); }
  hideAirGhost(): void { return SheetOps.hideAirGhost.call(this); }
  exportSheets(): SavedSheet[] { return SheetOps.exportSheets.call(this); }
  restoreSheets(saved: SavedSheet[]): Promise<void> { return SheetOps.restoreSheets.call(this, saved); }
  hasUserSheets(): boolean { return SheetOps.hasUserSheets.call(this); }

  public getModelRoot(): THREE.Group {
    return this.modelRoot;
  }

  public getStrokeRoot(): THREE.Group {
    return this.strokeRoot;
  }

  public toggleDrawingPlane(visible?: boolean): boolean { return SceneOps.toggleDrawingPlane.call(this, visible); }

  /**
   * Copies stroke curves belonging to the target layer (or all curves) to memory clipboard
   */
  public copyStrokes(layerId?: string): number {
    return this.strokePipeline.copyStrokes(layerId);
  }

  /**
   * Pastes copied curves with a subtle spatial offset into the scene and registers into Undo history
   */
  public pasteStrokes(
    targetLayerId?: string,
    offset: THREE.Vector3 = new THREE.Vector3(0.08, 0.08, 0.02)
  ): number {
    return this.strokePipeline.pasteStrokes(targetLayerId, offset);
  }

  public getClipboardCount(): number {
    return this.strokePipeline.getClipboardCount();
  }

  public setNavigatorSensitivity(s: number): void {
    this.cameraController.setNavigatorSensitivity(s);
  }

  public getNavigatorSensitivity(): number {
    return this.cameraController.getNavigatorSensitivity();
  }

  /**
   * Raycast against stroke meshes to select a stroke by pointer
   */
  public raycastStroke(screenX: number, screenY: number): string | null {
    return this.strokePipeline.raycastStroke(screenX, screenY);
  }

  /**
   * Set currently selected stroke and highlight it
   */
  public selectStroke(strokeId: string | null): StrokeDescriptor | null {
    return this.strokePipeline.selectStroke(strokeId);
  }

  public getSelectedStrokeId(): string | null {
    return this.strokePipeline.getSelectedStrokeId();
  }

  public getSelectedStroke(): StrokeDescriptor | null {
    return this.strokePipeline.getSelectedStroke();
  }

  public deleteSelectedStroke(): boolean {
    const deleted = this.strokePipeline.deleteSelectedStroke();
    return deleted;
  }

  public getLayersSnapshot(): Layer[] {
    return this.currentLayers;
  }

  /**
   * Recreates a stroke mesh from its descriptor and registers it
   */
  public recreateStrokeFromDescriptor(desc: StrokeDescriptor): void {
    this.strokePipeline.recreateStrokeFromDescriptor(desc);
    if (!this.strokePipeline.batchManager.isBulkLoading) {
    }
  }

  getSerializationState(): ProjectSerializationState { return ProjectOps.getSerializationState.call(this); }

  public exportProjectData(
    projectName: string = 'Remix 3D Project',
    explicitLayers?: Layer[],
  ): ProjectSaveData {
    return ProjectOps.exportProjectData.call(this, projectName, explicitLayers);
  }

  // V3 Project Board: the engine only carries it so every save (autosave, file, session) keeps it.
  projectBoard: ProjectSaveData['board'] = undefined;

  public getProjectBoard(): ProjectSaveData['board'] { return ProjectOps.getProjectBoard.call(this); }
  public setProjectBoard(board: ProjectSaveData['board']): void { return ProjectOps.setProjectBoard.call(this, board); }

  // Shapes added from the Add panel are built in code, not loaded from a file,
  // so a save only needs their kind and where they sit.
  static readonly PRIMITIVE_FACTORIES: Record<string, () => THREE.Object3D | null> = {
    cube: () => SampleModelFactory.createCube(),
    sphere: () => SampleModelFactory.createSphere(),
    cylinder: () => SampleModelFactory.createCylinder(),
    plane: () => SampleModelFactory.createDrawingPlane(),
  };

  exportPrimitives(): SavedPrimitive[] { return ProjectOps.exportPrimitives.call(this); }
  restorePrimitives(primitives: SavedPrimitive[]): void { return ProjectOps.restorePrimitives.call(this, primitives); }
  restorePackedModel(packed: PackedModel, loadMode: 'add' | 'clear'): Promise<void> { return ProjectOps.restorePackedModel.call(this, packed, loadMode); }
  public exportProjectFile(filename: string = 'project.remix3d'): void { return ProjectOps.exportProjectFile.call(this, filename); }
  public keepHistory(): HistoryCarry { return HistoryOps.keepHistory.call(this); }
  public putHistoryBack(kept: HistoryCarry): void { return HistoryOps.putHistoryBack.call(this, kept); }
  public importProjectData(project: ProjectSaveData): Promise<void> { return ProjectOps.importProjectData.call(this, project); }
  public isCanvasOnly(): boolean { return ProjectOps.isCanvasOnly.call(this); }

  public orbit(deltaX: number, deltaY: number): void {
    this.cameraController.orbit(deltaX, deltaY);
  }

  /** Direct gimbal input in logical pixels, matching the reference navigator. */
  public orbitNavigator(deltaX: number, deltaY: number): void {
    this.cameraController.orbitNavigator(deltaX, deltaY);
  }

  public pan(deltaX: number, deltaY: number): void {
    this.cameraController.pan(deltaX, deltaY);
  }

  public zoom(deltaDistance: number): void {
    this.cameraController.zoom(deltaDistance);
  }

  public getCameraSpherical(): { radius: number; theta: number; phi: number } {
    return this.cameraController.getCameraSpherical();
  }

  public orbitCamera(deltaTheta: number, deltaPhi: number): void {
    this.cameraController.orbitCamera(deltaTheta, deltaPhi);
  }

  public setCameraView(theta: number, phi: number, radius?: number, instant: boolean = false): void {
    this.cameraController.setCameraView(theta, phi, radius, instant);
  }

  public zoomCamera(deltaRadius: number): void {
    this.cameraController.zoomCamera(deltaRadius);
  }

  public updateGuide(guide: Guide3D | null): void { return GuideOps.updateGuide.call(this, guide); }

  /** Picture of the model loaded last, on its own (no drawing, grid or sky), for the library. */
  public renderLastModelThumbnail(size = 256): string | null {
    const models = this.modelRoot.children.filter((c) => c.name !== 'cutoutRoot' && !c.userData?.isDrawingPlane && c.name !== 'DrawingPlaneCanvas' && c.name !== '');
    const last = models[models.length - 1];
    return last && this.renderer ? renderModelThumbnail(this.renderer, last, size) : null;
  }

  /** Picture of a library model without putting it in the scene (used to make the library's preview pictures). */
  public async renderPresetThumbnail(presetId: string, size = 256): Promise<string | null> {
    const found = SampleModelFactory.getPresets().find((p) => p.id === presetId);
    if (!found || !this.renderer) return null;
    let object: THREE.Object3D;
    if (found.file || found.remoteUrl) {
      const res = await modelLoader.loadFromUrl(resolveAssetUrl(found.file || found.remoteUrl!), found.name);
      object = res.scene;
    } else {
      object = found.createMesh ? found.createMesh() : SampleModelFactory.createFallbackModelForPreset(found);
    }
    return renderModelThumbnail(this.renderer, object, size);
  }

  /** Frames everything loaded as a model (not the drawing canvas) so a new model fills the screen. */
  public frameModels(): void {
    const box = new THREE.Box3();
    this.modelRoot.children.forEach((child) => {
      if (child.userData?.isDrawingPlane || child.name === 'DrawingPlaneCanvas') return;
      box.expandByObject(child);
    });
    this.cameraController.frameBox(box);
  }

  public resetView(): void {
    this.cameraController.resetView(
      this.modelMetadata?.dimensions,
      this.activeModelName === 'Drawing Canvas' || !!this.drawingPlaneMesh
    );
  }

  public setTargetPosition(x: number, y: number, z: number): void {
    this.cameraController.setTargetPosition(x, y, z);
  }

  public raycastWorldPoint(screenX: number, screenY: number): THREE.Vector3 | null { return RaycastOps.raycastWorldPoint.call(this, screenX, screenY); }

  // ==========================================
  // TRANSFORM JOYSTICK & SPATIAL ENGINE
  // ==========================================

  /**
   * Calculates the geometric bounding center of the targeted selection (model, strokes, or active layer)
   */
  public getSelectionCenter(scope: TransformTargetScope = 'all'): THREE.Vector3 {
    return this.transformController.getSelectionCenter(scope);
  }

  /**
   * Computes the 3D world anchor that corresponds precisely to the exact screen center crosshair
   */
  public getScreenCenterWorldAnchor(targetCenter?: THREE.Vector3): THREE.Vector3 {
    return this.transformController.getScreenCenterWorldAnchor(targetCenter);
  }

  /**
   * Begins a continuous transformation gesture, tracking undo state
   */
  public beginTransform(scope: TransformTargetScope = 'all'): void {
    this.sheetTransformBefore = scope === 'sheet' ? this.getActiveSheetPose() : null;
    this.transformController.beginTransform(scope);
  }

  /**
   * Concludes a transformation gesture and commits undo state
   */
  public endTransform(): void {
    this.transformController.endTransform();
    if (this.transformController.transformActiveScope === 'sheet') SheetOps.finishSheetTransform.call(this, this.sheetTransformBefore);
    this.sheetTransformBefore = null;
  }

  /** Reverts the active transform gesture without adding it to history. */
  public cancelTransform(): void {
    this.transformController.cancelTransform();
    this.sheetTransformBefore = null;
  }

  /**
   * Applies an arbitrary 4x4 matrix transformation across target meshes, strokes, and descriptors
   */
  public applyTransformMatrix(
    matrix: THREE.Matrix4,
    scope: TransformTargetScope = 'all',
    targets?: { layerId?: string; strokeIds?: string[]; modelId?: string }
  ): void {
    this.transformController.applyTransformMatrix(matrix, scope, targets);
  }

  /** Moves the selection so it stays under the finger or cursor. */
  public translateScreenExact(deltaScreenX: number, deltaScreenY: number, scope: TransformTargetScope): void {
    this.transformController.translateScreenExact(deltaScreenX, deltaScreenY, scope);
  }

  /** Moves the selection with the pointer between two normalized screen positions. */
  public dragSelection(fromNdcX: number, fromNdcY: number, toNdcX: number, toNdcY: number, scope: TransformTargetScope): void {
    this.transformController.dragSelection(fromNdcX, fromNdcY, toNdcX, toNdcY, scope);
  }

  /** Spins the selection about its own center, around the line of sight. */
  public rotateAroundViewAxis(deltaAngleRad: number, scope: TransformTargetScope): void {
    this.transformController.rotateAroundViewAxis(deltaAngleRad, scope);
  }

  /**
   * 2D Screen-Space Planar Translation:
   * Moves selection parallel to the current camera view plane with 1:1 screen-to-world mapping.
   */
  public translateScreenSpace(
    deltaScreenX: number,
    deltaScreenY: number,
    scope: TransformTargetScope = 'all',
    isLocked: boolean = false
  ): void {
    this.transformController.translateScreenSpace(deltaScreenX, deltaScreenY, scope, isLocked);
  }

  /**
   * 2D Screen-Space Scaling:
   * Anchored precisely to the exact center of the screen (crosshair).
   */
  public scaleScreenSpace(
    scaleFactorX: number,
    scaleFactorY: number,
    scope: TransformTargetScope = 'all',
    isLocked: boolean = false
  ): void {
    this.transformController.scaleScreenSpace(scaleFactorX, scaleFactorY, scope, isLocked);
  }

  /**
   * 2D Screen-Center Rotation:
   * Spins selection around the screen's center crosshair along the view axis.
   */
  public rotateScreenSpace(
    deltaAngleRad: number,
    scope: TransformTargetScope = 'all',
    isLocked: boolean = false
  ): void {
    this.transformController.rotateScreenSpace(deltaAngleRad, scope, isLocked);
  }

  /**
   * 3D Global Absolute Translation:
   * Dragging Red (X), Green (Y), or Blue (Z) moves object strictly along global axis.
   */
  public translateWorldAxis(
    axis: 'x' | 'y' | 'z',
    deltaWorld: number,
    scope: TransformTargetScope = 'all'
  ): void {
    this.transformController.translateWorldAxis(axis, deltaWorld, scope);
  }

  /**
   * 3D Global Axis Rotation:
   * Rotating Red (X), Green (Y), or Blue (Z) arcs spins around the object's geometric center.
   */
  public rotateWorldAxis(
    axis: 'x' | 'y' | 'z',
    deltaAngleRad: number,
    scope: TransformTargetScope = 'all',
    isLocked: boolean = false
  ): void {
    this.transformController.rotateWorldAxis(axis, deltaAngleRad, scope, isLocked);
  }

  /**
   * 3D Trackball Rotation:
   * Dragging central sphere enables freeform, non-linear rotation around object geometric center.
   */
  public rotateTrackball(
    deltaX: number,
    deltaY: number,
    scope: TransformTargetScope = 'all'
  ): void {
    this.transformController.rotateTrackball(deltaX, deltaY, scope);
  }

  /**
   * 2D Translation on the Existing Plane Surface:
   * Moves targeted plane or selection strictly along its local surface axes
   * (Up/Down along local Y, Left/Right along local X).
   */
  public translateOnPlane(
    deltaX: number,
    deltaY: number,
    scope: TransformTargetScope = 'all'
  ): void {
    this.transformController.translateOnPlane(deltaX, deltaY, scope);
  }

  /**
   * 2D Rotation on the Existing Plane Surface:
   * Rotates targeted plane or selection around its face normal (in-plane spin).
   */
  public rotateOnPlane(
    deltaAngleRad: number,
    scope: TransformTargetScope = 'all',
    isLocked: boolean = false
  ): void {
    this.transformController.rotateOnPlane(deltaAngleRad, scope, isLocked);
  }

  /**
   * Aligns targeted drawing plane surface directly facing the current camera
   */
  public alignSurfaceToCamera(scope: TransformTargetScope = 'all'): void {
    this.transformController.alignSurfaceToCamera(scope);
  }

  /**
   * Sets exact surface orientation (pitch and roll angles in degrees)
   */
  public setSurfaceOrientation(pitchDeg: number, rollDeg: number, scope: TransformTargetScope = 'all'): void {
    this.transformController.setSurfaceOrientation(pitchDeg, rollDeg, scope);
  }

  /**
   * Translates targeted objects along a specific 3D axis (wrapper for translateWorldAxis)
   */
  public translateAxis3D(
    axis: 'x' | 'y' | 'z',
    deltaWorld: number,
    scope: TransformTargetScope = 'all'
  ): void {
    this.transformController.translateAxis3D(axis, deltaWorld, scope);
  }

  /**
   * Rotates targeted objects along a specific 3D axis (wrapper for rotateWorldAxis)
   */
  public rotateAxis3D(
    axis: 'x' | 'y' | 'z',
    deltaAngleRad: number,
    scope: TransformTargetScope = 'all',
    isLocked: boolean = false
  ): void {
    this.transformController.rotateAxis3D(axis, deltaAngleRad, scope, isLocked);
  }

  /**
   * Scales targeted objects along a specific axis ('x', 'y', 'z') or 'uniform'
   * around the selection centroid.
   * If isLocked is true, enforces uniform proportions.
   */
  public scaleAxis(
    axis: 'x' | 'y' | 'z' | 'uniform',
    factor: number,
    scope: TransformTargetScope = 'all',
    isLocked: boolean = false
  ): void {
    this.transformController.scaleAxis(axis, factor, scope, isLocked);
  }

  /**
   * Scales targeted objects uniformly or along an axis around selection center
   */
  public scaleAxis3D(
    factor: number,
    scope: TransformTargetScope = 'all'
  ): void {
    this.transformController.scaleAxis3D(factor, scope);
  }

  /**
   * Snaps model bottom bounding box to ground plane (Y = 0)
   */
  public snapModelToGround(): void {
    this.transformController.snapModelToGround();
  }

  /**
   * Detects if the current camera view has snapped to a "Perfect View" (orthographic elevation).
   * Identifies the depth axis to allow automatic UI collapse and prevent Z plotting errors.
   */
  public getPerfectView(): PerfectViewInfo {
    return this.cameraController.getPerfectView();
  }

  public getCamera(): THREE.PerspectiveCamera {
    return this.cameraController.getCamera();
  }

  public getScene(): THREE.Scene {
    return this.scene;
  }

  public getRenderer(): THREE.WebGLRenderer {
    return this.renderer;
  }

  public get onProjectionChange(): ((mode: 'perspective' | 'orthographic', fov: number) => void) | undefined {
    return this.cameraController.onProjectionChange;
  }
  public set onProjectionChange(cb: ((mode: 'perspective' | 'orthographic', fov: number) => void) | undefined) {
    this.cameraController.onProjectionChange = cb;
  }

  public getFov(): number {
    return this.cameraController.getFov();
  }

  public setFov(fov: number): void {
    this.cameraController.setFov(fov);
  }

  public adjustFov(delta: number): number {
    return this.cameraController.adjustFov(delta);
  }

  /**
   * Pin the turn point (finger held on the drawing). Looks for a line, sheet or the ground grid
   * under the given spot (container pixels); if found, the view glides so that spot is in the
   * middle and every turn goes around it. Held on empty space, the turn point goes back to the
   * middle of the active sheet. Returns 'pinned', 'reset' or 'none' (nothing changed).
   */
  public pinTurnPoint(clientX: number, clientY: number): 'pinned' | 'reset' | 'none' {
    const rect = this.container.getBoundingClientRect();
    if (!(rect.width > 0 && rect.height > 0)) return 'none';
    const ndc = new THREE.Vector2(((clientX - rect.left) / rect.width) * 2 - 1, -(((clientY - rect.top) / rect.height) * 2 - 1));
    this.raycaster.setFromCamera(ndc, this.camera);
    let best: THREE.Vector3 | null = null;
    let bestDist = Infinity;
    const targets: THREE.Object3D[] = [this.strokeRoot, ...this.getSheets().filter((s) => s.visible)];
    const hit = this.raycaster.intersectObjects(targets, true).find((h) => h.object.visible);
    if (hit) {
      best = hit.point.clone();
      bestDist = hit.distance;
    }
    if (this.gridHelper?.visible) {
      const ground = this.raycaster.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), new THREE.Vector3());
      if (ground) {
        const d = ground.distanceTo(this.raycaster.ray.origin);
        if (d < bestDist && d < 60) {
          best = ground;
          bestDist = d;
        }
      }
    }
    if (best) {
      this.cameraController.setTargetPosition(best.x, best.y, best.z);
      return 'pinned';
    }
    const sheet = this.drawingPlaneMesh;
    const home = sheet ? sheet.getWorldPosition(new THREE.Vector3()) : new THREE.Vector3(-0.08, 0.42, 0);
    this.cameraController.setTargetPosition(home.x, home.y, home.z);
    return 'reset';
  }

  // SAVED VIEWS: named camera positions, kept in the project file.
  savedViews: SavedView[] = [];

  public getSavedViews(): SavedView[] {
    return this.savedViews;
  }

  setSavedViews(views: SavedView[]): void {
    this.savedViews = views.filter(
      (v) => v && typeof v.id === 'string' && Array.isArray(v.target) && v.target.length === 3
    );
    if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('zd:views-changed'));
  }

  /** Saves where the camera is now under a name (saved viewpoints and camera angles). */
  public saveCurrentView(name?: string): SavedView {
    const view: SavedView = {
      id: 'view_' + Date.now() + '_' + Math.random().toString(36).substring(2, 6),
      name: (name && name.trim()) || `View ${this.savedViews.length + 1}`,
      ...this.cameraController.getViewState(),
    };
    this.setSavedViews([...this.savedViews, view]);
    this.onAutoSaveTrigger?.('saved_views');
    return view;
  }

  /** Where the camera is now, so it can be put back later (used by the straight-view badge). */
  public getCameraViewState(): Omit<SavedView, 'id' | 'name'> {
    return this.cameraController.getViewState();
  }

  public applyCameraViewState(view: Omit<SavedView, 'id' | 'name'>, instant: boolean = false): void {
    this.cameraController.applyViewState(view, instant);
  }

  public goToSavedView(id: string, instant: boolean = false): boolean {
    const view = this.savedViews.find((v) => v.id === id);
    if (!view) return false;
    this.cameraController.applyViewState(view, instant);
    return true;
  }

  public renameSavedView(id: string, name: string): void {
    const clean = name.trim();
    if (!clean) return;
    this.setSavedViews(this.savedViews.map((v) => (v.id === id ? { ...v, name: clean } : v)));
    this.onAutoSaveTrigger?.('saved_views');
  }

  public deleteSavedView(id: string): void {
    this.setSavedViews(this.savedViews.filter((v) => v.id !== id));
    this.onAutoSaveTrigger?.('saved_views');
  }

  // CAMERA SHOTS: the camera shot player's own list (not the saved views), kept in the project file.
  cameraShots: SavedView[] = [];

  public getCameraShots(): SavedView[] {
    return this.cameraShots;
  }

  setCameraShots(shots: SavedView[]): void {
    this.cameraShots = shots.filter(
      (v) => v && typeof v.id === 'string' && Array.isArray(v.target) && v.target.length === 3
    );
    if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('zd:shots-changed'));
  }

  /** Adds where the camera is now as the next camera shot. */
  public addCameraShot(): SavedView {
    const shot: SavedView = {
      id: 'shot_' + Date.now() + '_' + Math.random().toString(36).substring(2, 6),
      name: `Shot ${this.cameraShots.length + 1}`,
      ...this.cameraController.getViewState(),
    };
    const thumb = this.capturePreview(160);
    if (thumb) shot.thumb = thumb;
    this.setCameraShots([...this.cameraShots, shot]);
    this.onAutoSaveTrigger?.('camera_shots');
    return shot;
  }

  /** Re-captures where the camera is now into shot `index` (keeps its id and name). */
  public replaceCameraShot(index: number): void {
    const old = this.cameraShots[index];
    if (!old) return;
    const next = [...this.cameraShots];
    next[index] = { ...old, ...this.cameraController.getViewState() };
    const thumb = this.capturePreview(160);
    if (thumb) next[index].thumb = thumb;
    this.setCameraShots(next);
    this.onAutoSaveTrigger?.('camera_shots');
  }

  public removeCameraShot(index: number): void {
    if (!this.cameraShots[index]) return;
    this.setCameraShots(this.cameraShots.filter((_, i) => i !== index));
    this.onAutoSaveTrigger?.('camera_shots');
  }

  /** Moves shot `index` one place earlier (-1) or later (+1). */
  public moveCameraShot(index: number, direction: -1 | 1): void {
    const to = index + direction;
    if (!this.cameraShots[index] || to < 0 || to >= this.cameraShots.length) return;
    const next = [...this.cameraShots];
    [next[index], next[to]] = [next[to], next[index]];
    this.setCameraShots(next);
    this.onAutoSaveTrigger?.('camera_shots');
  }

  /** Deletes every shot whose id is in `ids`. */
  public removeCameraShots(ids: string[]): void {
    const gone = new Set(ids);
    if (!this.cameraShots.some((s) => gone.has(s.id))) return;
    this.setCameraShots(this.cameraShots.filter((s) => !gone.has(s.id)));
    this.onAutoSaveTrigger?.('camera_shots');
  }

  /** Moves the shots in `ids` one place earlier (-1) or later (+1) together; they keep their order among themselves. */
  public moveCameraShots(ids: string[], direction: -1 | 1): void {
    const picked = new Set(ids);
    const next = [...this.cameraShots];
    const order = next.map((_, i) => i).filter((i) => picked.has(next[i].id));
    if (direction === 1) order.reverse();
    // A group already touching the end it is moving towards stays where it is.
    if (order.some((i) => i + direction < 0 || i + direction >= next.length)) return;
    let moved = false;
    for (const i of order) {
      const to = i + direction;
      if (picked.has(next[to].id)) continue;
      [next[i], next[to]] = [next[to], next[i]];
      moved = true;
    }
    if (!moved) return;
    this.setCameraShots(next);
    this.onAutoSaveTrigger?.('camera_shots');
  }

  public removeLastCameraShot(): void {
    if (this.cameraShots.length === 0) return;
    this.setCameraShots(this.cameraShots.slice(0, -1));
    this.onAutoSaveTrigger?.('camera_shots');
  }

  public getProjectionMode(): 'perspective' | 'orthographic' {
    return this.cameraController.getProjectionMode();
  }

  public setProjectionMode(mode: 'perspective' | 'orthographic'): void {
    this.cameraController.setProjectionMode(mode);
  }

  public toggleProjectionMode(): 'perspective' | 'orthographic' {
    return this.cameraController.toggleProjectionMode();
  }

  public resetCamera(instant: boolean = false): void {
    this.cameraController.resetCamera(instant);
  }

  /** View menu "Sheet": the camera looks straight at the current drawing plane and turns around its middle. */
  public faceActiveSheetView(): boolean {
    const sheet = this.drawingPlaneMesh;
    if (!sheet) return false;
    sheet.updateWorldMatrix(true, false);
    const center = sheet.getWorldPosition(new THREE.Vector3());
    const normal = new THREE.Vector3(0, 0, 1).applyQuaternion(sheet.getWorldQuaternion(new THREE.Quaternion()));
    this.cameraController.snapToPlane(center, normal);
    return true;
  }

  /**
   * Snaps camera perspective smoothly to an exact orthographic elevation or isometric angle
   */
  public snapToView(view: PerfectViewType, instant: boolean = false): void {
    this.cameraController.snapToView(view, instant);
  }

  /**
   * Snaps camera perspective smoothly to the closest cardinal angle (Front, Back, Top, Bottom, Right, Left)
   */
  public snapToNearestCardinalView(): PerfectViewType {
    return this.cameraController.snapToNearestCardinalView();
  }

  /**
   * Smoothly orients the actual 3D model or drawing canvas plane directly (WITHOUT moving camera)
   */
  public orientModelOrSurface(view: PerfectViewType, scope: TransformTargetScope = 'all'): void {
    this.transformController.orientModelOrSurface(view, scope);
  }

  /**
   * Rotates the 3D model or drawing surface smoothly (WITHOUT moving camera)
   */
  public rotateModelOrSurface(deltaX: number, deltaY: number, scope: TransformTargetScope = 'all'): void {
    this.transformController.rotateModelOrSurface(deltaX, deltaY, scope);
  }

  /**
   * Scales the 3D model or drawing surface (WITHOUT moving camera)
   */
  public scaleModelOrSurface(scaleFactor: number, scope: TransformTargetScope = 'all'): void {
    this.transformController.scaleModelOrSurface(scaleFactor, scope);
  }

  /** Puts only the picked model back where it started, as one undo step. */
  public resetPickedModel(): boolean {
    return this.transformController.resetPickedModel();
  }

  /**
   * Switch Lighting & Environment Presets
   */
  public setLightingPreset(preset: LightingPreset): void {
    this.lightingController.setLightingPreset(preset);
  }

  public getStudioLightingState(): Readonly<StudioLightingState> {
    return this.lightingController.getStudioLightingState();
  }

  public setStudioLightingMode(mode: 'studio' | 'north' | 'softbox' | 'silhouette'): void {
    this.lightingController.setStudioLightingMode(mode);
  }

  public setStudioSoftness(softness?: number): void {
    this.lightingController.setStudioSoftness(softness);
  }

  // Owner 2026-11-17: the studio lamp and the sky's sun are ONE light (both always moved dirLight1, so with a sky on
  // they fought and the last change won). With a sky on, the Studio light controls move the sun; a sun change
  // (Light menu, sky choice, time of day) is written back into the studio light. With the sky off nothing changes:
  // the sky gives the studio back the lights it had before (proceduralSky.ts applyPreset 'off').
  private skySunLinked = false;

  private isSkySunLinked(): boolean {
    return !!this.skyEngine && this.skyEnabled && this.skyEngine.getCurrentPreset().id !== 'off';
  }

  /** Called on every sky change: the studio light state follows the light the sky has just placed. */
  private syncStudioLightFromSky(): void {
    const linked = this.isSkySunLinked();
    const light = this.lightingController.dirLight1;
    // Also once just after the sky goes off, so the window shows the light the studio got back.
    if ((linked || this.skySunLinked) && light && light.position.lengthSq() > 0) {
      const p = light.position.clone().normalize().multiplyScalar(10);
      this.lightingController.rememberStudioLight({
        direction: { x: p.x, y: p.y, z: p.z },
        intensity: light.intensity,
        color: `#${light.color.getHexString()}`,
      });
    }
    this.skySunLinked = linked;
  }

  public setStudioLightDirection(dir?: { x: number; y: number; z: number }): void {
    this.lightingController.setStudioLightDirection(dir);
    if (!dir || !this.isSkySunLinked()) return;
    const len = Math.hypot(dir.x, dir.y, dir.z) || 1;
    const elevation = (Math.asin(Math.max(-1, Math.min(1, dir.y / len))) * 180) / Math.PI;
    const azimuth = ((Math.atan2(dir.x, dir.z) * 180) / Math.PI + 360) % 360; // inverse of sphericalToCartesian
    this.skyEngine.setSunAngles(azimuth, elevation);
    // Night skies light the scene from the moon, opposite the sun: turn the sun round so the light stays where it was put.
    const p = this.lightingController.dirLight1?.position;
    if (p && p.x * dir.x + p.z * dir.z < 0) this.skyEngine.setSunAngles((azimuth + 180) % 360, elevation);
  }

  public setStudioLightIntensity(intensity?: number): void {
    this.lightingController.setStudioLightIntensity(intensity);
    if (typeof intensity === 'number' && !isNaN(intensity) && this.isSkySunLinked()) this.skyEngine.setSunIntensity(intensity);
  }

  public setStudioLightColor(colorHex?: string): void {
    this.lightingController.setStudioLightColor(colorHex);
    if (colorHex && this.isSkySunLinked()) this.skyEngine.setSunColor(colorHex);
  }

  public setStudioFloorShadow(visible: boolean): void {
    this.lightingController.setStudioFloorShadow(visible);
  }

  public setStudioGridVisible(visible: boolean): void {
    this.lightingController.setStudioGridVisible(visible);
  }


  public applyStudioBackdrop(theme: 'light' | 'dark'): void {
    this.lightingController.applyStudioBackdrop(theme);
  }

  public setTheme(theme: 'light' | 'dark'): void {
    this.lightingController.setTheme(theme);
  }

  /** Workspace backdrop colour for the Light, Grey and Dark UI themes. */
  public setWorkspaceTone(tone: 'light' | 'grey' | 'mid' | 'dark'): void {
    this.lightingController.setWorkspaceTone(tone);
  }

  /** Custom theme: the person's own background colour (null = back to the theme's colour). */
  public setCustomBackdrop(hex: string | null): void {
    this.lightingController.setCustomBackdrop(hex);
  }

  public toggleWireframe(show: boolean): void { return ModelDisplayOps.toggleWireframe.call(this, show); }

  public setWireframe(show: boolean): void {
    this.toggleWireframe(show);
  }

  public toggleGrid(show: boolean): void {
    this.lightingController.toggleGrid(show);
  }

  public setGrid(show: boolean): void {
    this.lightingController.setGrid(show);
  }

  public setModelDisplayMode(mode: ModelDisplayMode): void { return ModelDisplayOps.setModelDisplayMode.call(this, mode); }
  public setModelCustomMaterial(material: THREE.Material): void { return ModelDisplayOps.setModelCustomMaterial.call(this, material); }
  public setModelOpacity(opacity: number): void { return ModelDisplayOps.setModelOpacity.call(this, opacity); }
  public setModelWireframeOpacity(opacity: number): void { return ModelDisplayOps.setModelWireframeOpacity.call(this, opacity); }

  public getModelDisplayMode(): ModelDisplayMode {
    return this.modelDisplayMode;
  }

  public getIsModelVisible(): boolean {
    return this.isModelVisible;
  }

  public toggleModelVisibility(visible?: boolean): boolean { return ModelDisplayOps.toggleModelVisibility.call(this, visible); }
  public cloneModel(offset: THREE.Vector3 = new THREE.Vector3(1.5, 0, 0)): THREE.Object3D | null { return ModelDisplayOps.cloneModel.call(this, offset); }
  public centerModelToOrigin(): void { return ModelDisplayOps.centerModelToOrigin.call(this); }

  /**
    * Explicit sky selection from the Skybox panel. This is a deliberate user
    * action, so it re-enables the dome even on a low-power device.
    */
  public setSkyPreset(preset: SkyPresetName): void {
    this.skyEnabled = preset !== 'off';
    this.skyEngine.applyPreset(preset);
    if (this.skyGroundInst && this.skyGroundInst.getKind() !== 'none') this.setSkyGround(this.skyGroundInst.getKind());
    this.markDirty();
  }

  private skyGroundInst: SkyGround | null = null;

  /** Ground under the sky (grass or sand disc); follows the sky's tint. */
  public setSkyGround(kind: GroundKind): void {
    if (!this.skyGroundInst) this.skyGroundInst = new SkyGround(this.scene);
    this.skyGroundInst.set(kind, this.skyEnabled ? this.skyEngine.getCurrentPreset().id : 'off');
    this.markDirty();
  }

  public getSkyGroundKind(): GroundKind { return this.skyGroundInst?.getKind() ?? 'none'; }

  /** Applies a sky preset only when the dome is currently permitted. */
  private applySkyPresetIfEnabled(preset: string): void {
    if (!this.skyEngine || !this.skyEnabled) return;
    this.skyEngine.applyPreset(preset);
  }

  public setSunAngles(azimuthDeg: number, elevationDeg: number): void {
    this.skyEngine.setSunAngles(azimuthDeg, elevationDeg);
  }

  /** Sky editor (Layers > Look): hue turn in degrees, colour strength and brightness (1 = as the preset). */
  public setSkyLook(look: { hue?: number; strength?: number; brightness?: number }): void {
    this.skyEngine.setSkyLook(look);
    this.markDirty();
  }

  public setSunPositionVector(x: number, y: number, z: number): void {
    this.skyEngine.setSunPositionVector(x, y, z);
  }

  public setTimeOfDay(hours: number): void {
    this.skyEngine.setTimeOfDay(hours);
  }

  public getTimeOfDay(): number {
    return this.skyEngine.getTimeOfDay();
  }

  public setSunIntensity(intensity: number): void {
    this.skyEngine.setSunIntensity(intensity);
  }

  public setSunColor(colorHex: string): void {
    this.skyEngine.setSunColor(colorHex);
  }

  public setAmbientIntensity(intensity: number): void {
    this.skyEngine.setAmbientIntensity(intensity);
  }

  public setSunCoronaIntensity(val: number): void {
    this.skyEngine.setSunCoronaIntensity(val);
  }

  public getIlluminationState() {
    return this.skyEngine.getIlluminationState();
  }

  public setCloudCoverage(coverage: number): void {
    this.skyEngine.setCloudCoverage(coverage);
  }

  public setCloudDensity(density: number): void {
    this.skyEngine.setCloudDensity(density);
  }

  public setCloudSpeed(speed: number): void {
    this.skyEngine.setCloudSpeed(speed);
  }

  public setCloudWindAngle(degrees: number): void {
    this.skyEngine.setCloudWindAngle(degrees);
  }

  public setCloudScale(scale: number): void {
    this.skyEngine.setCloudScale(scale);
  }

  public setCloudTurbulence(turb: number): void {
    this.skyEngine.setCloudTurbulence(turb);
  }

  public setCloudOpacity(opacity: number): void {
    this.skyEngine.setCloudOpacity(opacity);
  }

  public setCloudColor(hex: string): void {
    this.skyEngine.setCloudColor(hex);
  }

  public setCloudShadow(hex: string): void {
    this.skyEngine.setCloudShadow(hex);
  }

  public setEnableClouds(enabled: boolean): void {
    this.skyEngine.setEnableClouds(enabled);
  }

  public setEnableGodRays(enabled: boolean): void {
    this.skyEngine.setEnableGodRays(enabled);
  }

  public setGodRaysIntensity(intensity: number): void {
    this.skyEngine.setGodRaysIntensity(intensity);
  }

  public setGodRaysDensity(density: number): void {
    this.skyEngine.setGodRaysDensity(density);
  }

  public setGodRaysDecay(decay: number): void {
    this.skyEngine.setGodRaysDecay(decay);
  }

  public setGodRaysColor(hex: string): void {
    this.skyEngine.setGodRaysColor(hex);
  }

  public getSkySettings(): SkySettings {
    return this.skyEngine.getSettings();
  }

  /** What the project file stores for the sky: only the choice 'off', or the preset with every override. */
  public getSkySavedState(): Partial<SkySettings> {
    return this.skyEnabled && this.skyEngine.getCurrentPreset().id !== 'off' ? this.skyEngine.getSettings() : { preset: 'off' };
  }

  /** Opening a project: a saved sky comes back as saved; a file with no sky data means Off. */
  public restoreSkyState(saved: Partial<SkySettings> | undefined): void {
    const on = !!saved && !!saved.preset && saved.preset !== 'off';
    this.skyEnabled = on;
    this.skyEngine.applySettings(saved);
    this.markDirty();
  }

  public setSkyMotion(on: boolean): void { this.skyEngine.setMotionEnabled(on); }
  public getSkyMotion(): boolean { return this.skyEngine.getMotionEnabled(); }

  public ensureBaselineLighting(): void {
    this.lightingController.ensureBaselineLighting();
  }

  public exportGLB(): Promise<Blob> { return CaptureOps.exportGLB.call(this); }
  public exportOBJ(): string { return CaptureOps.exportOBJ.call(this); }
  public exportMesh(kind: 'stl' | 'ply' | 'usdz'): Promise<Blob> { return CaptureOps.exportMesh.call(this, kind); }
  public captureSnapshot(): string { return CaptureOps.captureSnapshot.call(this); }
  public capturePreview(maxSide: number = 720): string | null { return CaptureOps.capturePreview.call(this, maxSide); }

  public recordTurntableVideo(
    options: { durationSec?: number; fps?: number; bitrate?: number; onProgress?: (progress: number) => void; signal?: AbortSignal; } = {},
  ): Promise<{ blob: Blob; mimeType: string; extension: string }> {
    return CaptureOps.recordTurntableVideo.call(this, options);
  }

  public recordGif(
    options: { frames?: number; width?: number; onProgress?: (progress: number) => void; signal?: AbortSignal; } = {},
  ): Promise<{ blob: Blob; mimeType: string; extension: string }> {
    return CaptureOps.recordGif.call(this, options);
  }

  public recordSequenceVideo(
    options: { speed?: number; fps?: number; bitrate?: number; onProgress?: (progress: number) => void; signal?: AbortSignal; } = {},
  ): Promise<{ blob: Blob; mimeType: string; extension: string }> {
    return CaptureOps.recordSequenceVideo.call(this, options);
  }

  public recordTimelapseVideo(
    options: { durationSec?: number | 'auto'; camera?: 'still' | 'sweep' | 'orbit'; fps?: number; bitrate?: number; onProgress?: (progress: number) => void; signal?: AbortSignal; } = {},
  ): Promise<{ blob: Blob; mimeType: string; extension: string }> {
    return CaptureOps.recordTimelapseVideo.call(this, options);
  }

  public flushPendingResize(): void { return RenderLoopOps.flushPendingResize.call(this); }
  public resize(width: number, height: number): void { return RenderLoopOps.resize.call(this, width, height); }
  applyResize(width: number, height: number): void { return RenderLoopOps.applyResize.call(this, width, height); }

  ensureRayTracer(): ProgressiveRayTracer {
    if (!this.progressiveRayTracer) {
      const postSettings = this.postEngine?.getSettings();
      this.progressiveRayTracer = new ProgressiveRayTracer({
        maxAccumulatedFrames: postSettings?.rayTracingSamples ?? 48,
        samplesPerFrame: 1,
      });
      if (this.container) {
        this.progressiveRayTracer.setSize(this.container.clientWidth || 1, this.container.clientHeight || 1);
      }
    }
    return this.progressiveRayTracer;
  }

  public setPostProcessSettings(settings: Partial<PostProcessSettings>): void {
    if (this.postEngine) {
      this.postEngine.updateSettings(settings);
    }
    if (settings.rayTracing !== undefined || this.progressiveRayTracer) {
      const tracer = this.ensureRayTracer();
      if (settings.rayTracing !== undefined) {
        tracer.enable(settings.rayTracing);
      }
      if (settings.rayTracingSamples !== undefined) {
        tracer.setQuality(1, settings.rayTracingSamples);
      }
      tracer.reset();
    }
    this.markDirty();
  }

  public getPostProcessSettings(): PostProcessSettings {
    return this.postEngine ? this.postEngine.getSettings() : {
      renderMode: 'draft',
      toonShading: false,
      toonSteps: 3,
      bloom: true,
      bloomIntensity: 0.6,
      bloomRadius: 0.8,
      bloomThreshold: 0.9,
      vibrance: 0.22,
      dof: false,
      dofFocusDistance: 2.5,
      dofAperture: 0.015,
      grain: false,
      grainIntensity: 0.08,
      pixelation: false,
      pixelSize: 4,
      rayTracing: false,
      contactShadowSharpness: 1.5,
      denoiser: true,
      rayTracingSamples: 48,
    };
  }

  public setVolumetricFogEnabled(enabled: boolean): void {
    if (this.lightingController?.dirLight1) {
      this.postEngine.setDirectionalLight(this.lightingController.dirLight1);
    }
    this.postEngine.setVolumetricFogEnabled(enabled, this.lightingController?.dirLight1);
    this.markDirty();
  }

  public isVolumetricFogEnabled(): boolean {
    return this.postEngine ? this.postEngine.isVolumetricFogEnabled() : false;
  }

  public getVolumetricFogPass() {
    return this.postEngine?.getVolumetricFogPass() ?? null;
  }

  updateCameraPosition(): void {
    this.cameraController.updateCameraPosition();
  }

  notifyHistory(): void { return HistoryOps.notifyHistory.call(this); }
  startLoop(): void { return RenderLoopOps.startLoop.call(this); }
  public setCutoutOutlineVisible(visible: boolean): void { return CutoutPassOps.setCutoutOutlineVisible.call(this, visible); }

  public renderSceneWithCutoutPass(
    renderTarget: THREE.WebGLRenderTarget | null,
  ): void {
    return CutoutPassOps.renderSceneWithCutoutPass.call(this, renderTarget);
  }

  renderScene(target: THREE.WebGLRenderTarget | null): void { return RenderLoopOps.renderScene.call(this, target); }
  isCameraSettling(): boolean { return RenderLoopOps.isCameraSettling.call(this); }
  public setHasAnimatedContent(active: boolean): void { return RenderLoopOps.setHasAnimatedContent.call(this, active); }
  public setViewportCovered(covered: boolean): void { return RenderLoopOps.setViewportCovered.call(this, covered); }

  public markDirty(): void {
    this.isDirty = true;
    this.progressiveRayTracer?.reset();
  }

  public captureViewPixels(
    x: number,
    y: number,
    width: number,
    height: number,
    step: number = 1,
  ): { width: number; height: number; data: Uint8Array } | null {
    return CaptureOps.captureViewPixels.call(this, x, y, width, height, step);
  }

  /** The active adaptive quality profile. */
  public getQualityProfile(): QualityProfile {
    return this.profile;
  }

  public sampleColorAtScreen(
    screenX: number,
    screenY: number,
    clientX?: number,
    clientY?: number,
  ): string {
    return CaptureOps.sampleColorAtScreen.call(this, screenX, screenY, clientX, clientY);
  }

  public detectGPUHardware(): Promise<GPUInfo> { return CaptureOps.detectGPUHardware.call(this); }
  public getGPUInfo(): GPUInfo { return CaptureOps.getGPUInfo.call(this); }

  // ==========================================
  // SPRINT 2: VOLUMETRIC LIQUIFY & CURVE DECIMATION
  // ==========================================

  public startLiquifySession(): void { return CaptureOps.startLiquifySession.call(this); }

  public applyLiquifyAtScreen(
    screenX: number,
    screenY: number,
    deltaScreenX: number,
    deltaScreenY: number,
    settings: LiquifySettings,
  ): void {
    return CaptureOps.applyLiquifyAtScreen.call(this, screenX, screenY, deltaScreenX, deltaScreenY, settings);
  }

  public setLiquifyCompare(active: boolean): void { return CaptureOps.setLiquifyCompare.call(this, active); }
  public commitLiquify(): void { return CaptureOps.commitLiquify.call(this); }
  public discardLiquify(): void { return CaptureOps.discardLiquify.call(this); }

  public decimateCurves(
    tolerance: number = 0.006,
    scope: 'layer' | 'all' = 'layer',
  ): { before: number; after: number } {
    return HistoryOps.decimateCurves.call(this, tolerance, scope);
  }

  cloneStrokePoint(point: StrokePoint): StrokePoint { return HistoryOps.cloneStrokePoint.call(this, point); }
  cloneStrokeDescriptor(desc: StrokeDescriptor): StrokeDescriptor { return HistoryOps.cloneStrokeDescriptor.call(this, desc); }
  recordStrokeEdit(before: StrokeDescriptor[], after: StrokeDescriptor[]): void { return HistoryOps.recordStrokeEdit.call(this, before, after); }
  applyStrokeEdit(target: StrokeDescriptor[], other: StrokeDescriptor[]): void { return HistoryOps.applyStrokeEdit.call(this, target, other); }
  restyleSelectedStrokes(patch: { color?: string; solidColor?: string; size?: number; opacity?: number; look?: HistoryOps.LineLook }): number { return HistoryOps.restyleSelectedStrokes.call(this, patch); }
  restoreEditedStrokes(descriptors: StrokeDescriptor[]): void { return HistoryOps.restoreEditedStrokes.call(this, descriptors); }

  // ==========================================
  // SPRINT 3: BENT 3D GUIDES & CUSTOM MIRROR PLANE
  // ==========================================

  public setCustomMirrorPlane(
    origin: { x: number; y: number; z: number },
    normal: { x: number; y: number; z: number },
    enabled: boolean,
  ): void {
    return GuideOps.setCustomMirrorPlane.call(this, origin, normal, enabled);
  }

  public toggleCustomMirrorPlane(enabled: boolean): void { return GuideOps.toggleCustomMirrorPlane.call(this, enabled); }
  /** Mirror on any mix of X / Y / Z together (empty list = off). */
  public setMirrorAxes(axes: Array<'x' | 'y' | 'z'>): void { this.guideController.setMirrorAxes(axes); }

  public getCameraOrientationForMirror(
  ): { target: { x: number; y: number; z: number }; normal: { x: number; y: number; z: number }; rotation: { x: number; y: number; z: number }; } {
    return GuideOps.getCameraOrientationForMirror.call(this);
  }

  public createPresetBentGuide(
    preset: 'wave' | 'arch' | 'spiral' | 'saddle',
    width: number = 0.35,
    opacity: number = 0.5,
  ): BentGuideConfig {
    return GuideOps.createPresetBentGuide.call(this, preset, width, opacity);
  }

  public createBentGuideFromSelectedStroke(
    width: number = 0.35,
    opacity: number = 0.5,
  ): BentGuideConfig | null {
    return GuideOps.createBentGuideFromSelectedStroke.call(this, width, opacity);
  }

  public removeBentGuide(id: string): void { return GuideOps.removeBentGuide.call(this, id); }

  public updateBentGuideParameters(
    id: string,
    params: Partial<BentGuideConfig>,
  ): BentGuideConfig | null {
    return GuideOps.updateBentGuideParameters.call(this, id, params);
  }

  public toggleBentGuideVisibility(id: string, visible: boolean): void { return GuideOps.toggleBentGuideVisibility.call(this, id, visible); }
  public getBentGuides(): BentGuideConfig[] { return GuideOps.getBentGuides.call(this); }

  // ==========================================
  // MULTI-CURVE LOFTING & SURFACE SKINNING
  // ==========================================

  public getActiveLayerCurves(): { id: string; name: string; points: THREE.Vector3[] }[] { return GuideOps.getActiveLayerCurves.call(this); }

  public createLoftedSurface(
    id: string,
    name: string,
    curves: THREE.Vector3[][],
    options: { tension?: number; divisionsU?: number; divisionsV?: number; opacity?: number; color?: string | number; finish?: string; wireframe?: boolean; } = {},
  ): LoftSurfaceConfig | null {
    return GuideOps.createLoftedSurface.call(this, id, name, curves, options);
  }

  public getLoftedSurfaces(): LoftSurfaceConfig[] { return GuideOps.getLoftedSurfaces.call(this); }
  public removeLoftedSurface(id: string): void { return GuideOps.removeLoftedSurface.call(this, id); }
  public toggleLoftedSurfaceVisibility(id: string, visible: boolean): void { return GuideOps.toggleLoftedSurfaceVisibility.call(this, id, visible); }
  public bakeLoftedSurfaceToModel(id: string, name: string): THREE.Mesh | null { return GuideOps.bakeLoftedSurfaceToModel.call(this, id, name); }

  public decimateActiveLayerCurves(
    epsilon: number,
    _preserveTopology?: boolean,
  ): any {
    return GuideOps.decimateActiveLayerCurves.call(this, epsilon, _preserveTopology);
  }

  // ==========================================
  // ACTIVE GUIDE & MANIFOLD HUD ENGINE
  // ==========================================

  public getActiveGuide(): ActiveGuideReference | null { return GuideOps.getActiveGuide.call(this); }
  public setActiveGuide(guide: ActiveGuideReference | null): void { return GuideOps.setActiveGuide.call(this, guide); }
  public subscribeActiveGuideChange(cb: (guide: ActiveGuideReference | null) => void): () => void { return GuideOps.subscribeActiveGuideChange.call(this, cb); }
  public getActiveGuideMesh(): THREE.Object3D | null { return GuideOps.getActiveGuideMesh.call(this); }
  public removeActiveGuide(): void { return GuideOps.removeActiveGuide.call(this); }

  // ==========================================
  // SCAFFOLDING & COLLISION MESH ENGINE
  // ==========================================

  public getScaffoldingEngine(): ScaffoldingEngine { return GuideOps.getScaffoldingEngine.call(this); }
  public createProxyScaffold(type: ScaffoldProxyType, name?: string): CollisionGuideMeshConfig { return GuideOps.createProxyScaffold.call(this, type, name); }

  public loadCollisionMeshFromObject(
    object: THREE.Object3D,
    name: string = 'Collision Guide',
  ): CollisionGuideMeshConfig {
    return GuideOps.loadCollisionMeshFromObject.call(this, object, name);
  }

  public removeScaffold(id: string): void { return GuideOps.removeScaffold.call(this, id); }

  public updateScaffold(
    id: string,
    updates: Partial<CollisionGuideMeshConfig>,
  ): CollisionGuideMeshConfig | null {
    return GuideOps.updateScaffold.call(this, id, updates);
  }

  public getScaffolds(): CollisionGuideMeshConfig[] { return GuideOps.getScaffolds.call(this); }

  // ==========================================
  // SPRINT 4: REFERENCE BILLBOARD & MESH GUIDE COLLIDERS
  // ==========================================

  public importImageBillboardToStage(
    imageUrl: string,
    name: string = 'Reference Image',
  ): void {
    return GuideOps.importImageBillboardToStage.call(this, imageUrl, name);
  }

  public toggleMeshGuideCollider(meshId: string, isCollider: boolean): void { return GuideOps.toggleMeshGuideCollider.call(this, meshId, isCollider); }

  // ==========================================
  // SPRINT 5: WEBXR AR BINDING & HIT-TESTING
  // ==========================================

  public startWebXRSession(): Promise<boolean> { return GuideOps.startWebXRSession.call(this); }
  public stopWebXRSession(): void { return GuideOps.stopWebXRSession.call(this); }
  public enableSimulatedARMode(enabled: boolean): void { return GuideOps.enableSimulatedARMode.call(this, enabled); }
  public setARSceneElevation(elevation: number): void { return GuideOps.setARSceneElevation.call(this, elevation); }
  public dispose(): void { return DisposeOps.dispose.call(this); }
  disposeSceneGraph(): void { return DisposeOps.disposeSceneGraph.call(this); }
}
