import React, { useState, useEffect, useCallback, useRef, lazy, Suspense, useMemo } from 'react';
import * as THREE from 'three';
import {
  ToolType,
  BrushSettings,
  SymmetryMode,
  Layer,
  LightingPreset,
  PostProcessSettings,
  PerfectViewInfo,
  PerfectViewType,
  GPUInfo,
  SkyPresetName,
  ModelDisplayMode,
  ModelMetadata,
  GizmoMode,
  ActiveControllerType,
  ProjectSaveData,
  PathTracingProgressInfo,
} from './types';
import { LINE_LOOK_KEYS, type LineLook } from './core/engineHistory';
import { StudioEngine } from './core/studioEngine';
import { POST_SETTINGS_RESTORED_EVENT } from './core/engineProject';
import { ProjectValidationError, validateProjectData } from './core/projectValidation';
import { Viewport } from './components/Viewport';
import { ScreenCenterCrosshair } from './components/ScreenCenterCrosshair';
import { TactileGizmoHost } from './components/TactileGizmo/TactileGizmoHost';
import { SelectArrowsHost } from './components/SelectArrows/SelectArrowsHost';
import { PuckGizmoHost } from './components/PuckGizmo/PuckGizmoHost';
import { DialGizmoHost } from './components/DialGizmo/DialGizmoHost';
import { isDialChoice, useDotChoice } from './components/DotGizmo/dotGizmoStore';
import { SheetChangeMarks } from './shell/SheetChangeMarks';
import { useSheetChange } from './shell/sheetChangeStore';
import { useTactileGizmoOn } from './components/TactileGizmo/tactileGizmoStore';
import { setPaperRocketsChoice } from './components/PaperRockets/paperRocketsStore';
import { useSheetTurning } from './shell/sheetTurnStore';
import { JoystickNavigator, type NavigatorLayout } from './components/TransformNavigator/JoystickNavigator';
import { SpatialGizmoHost } from './components/SpatialGizmo/SpatialGizmoHost';
import { GizmoOptionsHost } from './components/pro/GizmoOptionsHost';
import { useGizmoPicked } from './components/DotGizmo/useGizmoPicked';
import { useSpatialGizmoOn } from './components/SpatialGizmo/spatialGizmoStore';
import { FpsCounter } from './components/FpsCounter';
import { DeferredPanel } from './components/DeferredPanel';
import { publishCameraPose, publishFps } from './core/telemetryStore';
import { useHasOnboarded, setHasOnboarded, getHasOnboarded } from './core/onboardingStore';
import { FirstStrokeHint } from './components/studio/FirstStrokeHint';
import { ProShell } from './components/pro/ProShell';
import { APP_LAYOUT } from './components/pro/appLayout';
import { GuideControlBar } from './components/studio/GuideControlBar';
import { useOpenSheet, useStudioShelfOpen, openSheetId, closeSheet, toggleSheet, openMoreTools, setNavigatorCoveredByPanel } from './components/studio/panelStore';
import { HelpPanel, MoreToolsPanel, ShortcutsPanel } from './shell/MoreToolsPanel';
import { StudioToolsHost } from './shell/StudioToolsHost';
import { BrushDebugHost } from './components/TestTools/BrushDebugPage';
import { PaperRocketsHost } from './components/PaperRockets/PaperRocketsHost';
import { APPLY_COLOUR_EVENT, OPEN_COLOUR_EVENT } from './shell/colourStudioNavigation';
import { useRightMenuOpen } from './shell/menuPlace';
import { installInputOwner } from './shell/inputOwner';
import { installKeypadTracking, rememberKeypadTarget, resolveKeypadTarget } from './shell/keypadTarget';
import { displayBrushSize, worldSizeFromDisplay } from './shell/brushSize';
import { StudioTopStrip } from './components/studio/StudioTopStrip';
import { StudioSettingsSheet } from './components/studio/StudioSettingsSheet';
import { CUSTOM_BG_EVENT, readCustomBg, readThemePicked, writeThemePicked } from './shell/customTheme';
import { WorkLossDecisionSheet } from './components/WorkLossDecisionSheet';

const StudioImporter = lazy(() =>
  import('./components/studio/StudioImporter').then((m) => ({ default: m.StudioImporter }))
);
import { ShapesSheet } from './components/studio/ShapesSheet';
import { DeviceSimulatorFrame } from './components/DeviceSimulatorFrame';
import { Compass } from 'lucide-react';
import { CameraRecoveryPill } from './components/CameraRecoveryPill';
import { ResetViewButton } from './shell/ResetViewButton';
import { AutoSaveToast, AutoSaveStatus } from './components/AutoSaveToast';
import {
  checkStoragePersistence,
  requestStoragePersistence,
  getStorageEstimate,
  saveAutoSaveProject,
  loadAutoSaveProject,
  hasAutoSaveProject,
  clearAutoSaveProject,
  saveProjectSession,
  StorageEstimateInfo,
  AutoSaveMetaInfo,
} from './utils/storagePermission';

import { AppModalHost } from './components/modals/AppModalHost';
import { NumpadModal } from './components/NumpadModal';
import { useAppShortcuts } from './hooks/useAppShortcuts';
import { CURATED_BRUSHES, applyCuratedBrush } from './presets/curatedBrushes';
import { PAPERROCKETS_BRUSHES, applyPaperRocketsBrush } from './presets/paperrocketsBrushes';
import { isBotanicalBrush } from './presets/botanicalBrushes';
import { useAppAutoSave } from './hooks/useAppAutoSave';
import { haptics } from './utils/haptics';
import { setGlobalSoundEnabled } from './utils/audio';
import { isDiagnosticsEnabled } from './utils/diagnostics';
import { PlatformBridge, type SaveFolderResult } from './core/platformBridge';

import { DebugTestPanel } from '@debug-panel';
import {
  LiquifySettings,
  NumpadTarget,
  HolisticStrokeDNA,
  ReferenceImageItem,
  LoadedModelInfo,
  TransformTargetScope,
  SavedProjectSession,
  ActiveGuideReference,
} from './types';
import { DemoRunner } from './automation/demoRunner';
import { VisualPointer } from './automation/visualPointer';
import { DemoFloatingBar } from './automation/DemoFloatingBar';
import { CUP_STEPS } from './automation/tour/cupTour';
import { TOUR_STEPS } from './automation/tour/tourSteps';
import { useGuidedTour, type GuidedTourDeps } from './automation/tour/useGuidedTour';
import { useTourGuide } from './automation/tour/useTourGuide';
import { TourGuideOverlay } from './automation/tour/TourGuideOverlay';
import { GuidedTourOverlay } from './automation/tour/GuidedTourOverlay';
import { ReplayHost } from './shell/ReplayBar';
import { SavedViewsHost } from './shell/SavedViews';
import { GestureGuideHost } from './shell/GestureGuide';
import { ShotPlayerHost } from './shell/ShotPlayer';
import { DemoScene, DeviceTarget, PointerVisualState } from './automation/types';
import { ALL_DEMOS } from './automation/demos';
import { getCurrentDeviceTarget } from './automation/uiMap';


const DEFAULT_BRUSH_SETTINGS: BrushSettings = {
  // With the default 1.5× ribbon width this reads as 10 in the brush-size UI.
  size: 0.01,
  opacity: 1.0,
  color: '#000000',
  solidColor: '#000000',
  roughness: 0.8,
  metalness: 0.0,
  emissiveIntensity: 0.0,
  // First launch: Feather's default tip (rect) with Flat (shadeless) paint, no setup needed.
  brushPresetId: 'rocket_rect',
  rocketShape: 'RECT',
  rocketMaterial: { type: 'FLAT', pattern: 0 },
  activeLookName: 'Flat Paint',
  pressureSensitivity: true,
  archSegments: 5,
  domeFactor: 0.2,
  surfaceOffset: 0.002,
  taperLength: 0.05,
  stencilMasking: false,
  autoRecalculateNormals: true,
  smoothingAlgorithm: 'streamline',
  smoothingStrength: 0.85,
  materialType: 'shadeless',
  profile: 'conformal',
  patternType: 'none',
  patternScale: 4.0,
  patternIntensity: 1.0,
  patternAngle: 45,
  patternContrast: 1.0,
  chiselAngle: 45,
  aspectRatio: 3.5,
  brushShape: 'wide_flat',
  brushWidthMultiplier: 1.5,
  straightLineMode: false,
  magneticEndpointSnapping: true,
  // Live glide is the default. Release-time refitting is deliberately opt-in:
  // artists should never see a finished stroke change shape after lifting a pen.
  shapeSnapping: false,
  shapeSnapTolerance: undefined,
  predictiveLevel: 3,
  shapeRecognition: false,
  angleSnapping: true,
  steadyStrokeLevel: 0,
  magnetMode: 'none',
  magnetRadius: 0.05,
};

type UiTheme = 'light' | 'grey' | 'mid' | 'dark';

type CanvasPreset = 'portrait' | 'square' | 'landscape';
type CanvasFormat = CanvasPreset | 'custom';

const CANVAS_FORMATS: Record<CanvasPreset, { width: number; height: number }> = {
  portrait: { width: 2.7, height: 3.6 },
  square: { width: 3.2, height: 3.2 },
  landscape: { width: 3.6, height: 2.7 },
};

const BRUSH_PRESET_STORAGE_KEY = 'paperrocket_last_brush_preset';
const CANVAS_PRESET_STORAGE_KEY = 'paperrocket_last_canvas_preset';

interface CanvasPreferences {
  appearance: 'grid' | 'paper';
  format: CanvasFormat;
  width: number;
  height: number;
  opacity: number;
  color: string;
}

const DEFAULT_CANVAS_PREFERENCES: CanvasPreferences = {
  appearance: 'grid',
  format: 'landscape',
  ...CANVAS_FORMATS.landscape,
  opacity: 1,
  color: '#ffffff',
};

const readCanvasPreferences = (): CanvasPreferences => {
  try {
    const stored = JSON.parse(localStorage.getItem(CANVAS_PRESET_STORAGE_KEY) || 'null');
    if (!stored || typeof stored !== 'object') return DEFAULT_CANVAS_PREFERENCES;
    const format: CanvasFormat = ['portrait', 'square', 'landscape', 'custom'].includes(stored.format)
      ? stored.format
      : 'landscape';
    return {
      appearance: stored.appearance === 'paper' ? 'paper' : 'grid',
      format,
      width: Number.isFinite(stored.width) ? Math.min(8, Math.max(1, stored.width)) : DEFAULT_CANVAS_PREFERENCES.width,
      height: Number.isFinite(stored.height) ? Math.min(8, Math.max(1, stored.height)) : DEFAULT_CANVAS_PREFERENCES.height,
      opacity: Number.isFinite(stored.opacity) ? Math.min(1, Math.max(0, stored.opacity)) : 1,
      color: typeof stored.color === 'string' && /^#[0-9a-f]{6}$/i.test(stored.color) ? stored.color : '#ffffff',
    };
  } catch (_) {
    return DEFAULT_CANVAS_PREFERENCES;
  }
};

const MATERIAL_LABELS: Partial<Record<BrushSettings['materialType'], string>> = {
  shadeless: 'Flat Paint',
  shaded: 'Lit',
  glow: 'Glow',
  cutout: 'Cutout',
  animated_fx: 'FX',
  matcap: 'Material',
};

/** Keep repeated menu controls as views of one canonical brush state. */
const synchronizeBrushSettings = (previous: BrushSettings, next: BrushSettings): BrushSettings => {
  if (next === previous) return previous;
  const synchronized = { ...next };
  if (next.insectKind && (next.brushPresetId !== 'insect_' + next.insectKind || next.materialType !== 'shadeless')) synchronized.insectKind = undefined;
  // Owner 2026-10-22: picking another brush, shader or look kept drawing flowers. Flowers only while a flower brush is picked.
  if (next.botanicalVariety && (!isBotanicalBrush(next.brushPresetId) || next.materialType !== 'watercolor_living')) synchronized.botanicalVariety = undefined;
  const colorChanged = next.color !== previous.color;
  const solidColorChanged = next.solidColor !== previous.solidColor;

  if (colorChanged && !solidColorChanged) synchronized.solidColor = next.color;
  if (solidColorChanged && !colorChanged && next.solidColor) synchronized.color = next.solidColor;

  if (next.materialType !== previous.materialType && next.activeLookName === previous.activeLookName) {
    synchronized.activeLookName = MATERIAL_LABELS[next.materialType] || next.activeLookName;
  }

  if (next.materialType !== 'matcap' && next.materialType !== 'animated_fx') {
    if (synchronized.matcapUrl || synchronized.previewUrl || synchronized.customShader || synchronized.shaderEffect) {
      synchronized.matcapUrl = undefined;
      synchronized.previewUrl = undefined;
      synchronized.customShader = undefined;
      synchronized.shaderEffect = undefined;
    }
  }

  return synchronized;
};

const readLastBrushPreset = (): BrushSettings => {
  try {
    const stored = JSON.parse(localStorage.getItem(BRUSH_PRESET_STORAGE_KEY) || 'null');
    if (stored && typeof stored === 'object') {
      const restored = synchronizeBrushSettings(DEFAULT_BRUSH_SETTINGS, {
        ...DEFAULT_BRUSH_SETTINGS,
        ...stored,
        size: Number.isFinite(stored.size)
          ? Math.min(0.3, Math.max(0.001, stored.size))
          : DEFAULT_BRUSH_SETTINGS.size,
        // Owner 2026-11-22 ('when I try to draw it makes a ruler'): the ruler never comes back from an earlier visit.
        straightLineMode: false,
      });
      // Brush types are Feather tip shapes now: an old ready-made brush comes back as the rect tip.
      if (!restored.rocketShape && !restored.botanicalVariety && !restored.insectKind) {
        return applyPaperRocketsBrush(PAPERROCKETS_BRUSHES[1], restored);
      }
      return restored;
    }
  } catch (_) {}
  return DEFAULT_BRUSH_SETTINGS;
};

const DEFAULT_POST_SETTINGS: PostProcessSettings = {
  renderMode: 'draft',
  toonShading: false,
  toonSteps: 3,
  bloom: true,
  bloomIntensity: 0.6,
  bloomRadius: 0.8,
  bloomThreshold: 0.9,
  // A camera-like default: make muted artwork read richly without clipping
  // colours that are already saturated.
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

const DEFAULT_LAYERS: Layer[] = [
  {
    id: 'layer_base_1',
    name: 'Layer 1',
    visible: true,
    locked: false,
    opacity: 1.0,
    blendMode: 'normal',
    strokeIds: [],
  },
];

export function App() {
  const [engine, setEngine] = useState<StudioEngine | null>(null);
  // The chosen look. Grey and Mid are light-family themes: components that only know
  // light/dark receive 'light', and the shell tokens switch to grey.
  const [uiTheme, setUiTheme] = useState<UiTheme>(() => {
    try {
      const saved = localStorage.getItem('mody_theme');
      if (saved === 'dark' || saved === 'light' || saved === 'grey' || saved === 'mid') return saved;
    } catch (_) {}
    return 'dark';
  });
  const theme: 'light' | 'dark' = uiTheme === 'dark' ? 'dark' : 'light';
  const setTheme = setUiTheme;

  // Owner 2026-10-31: the bottom-right Test tools dot menu is gone. It switched the Paper Rockets tools off at
  // start; that stays. (Its stylesheet also hid the older test dots; that rule now lives in layout-quiet-view.css.)
  useEffect(() => { setPaperRocketsChoice('off'); }, []);

  useEffect(() => {
    try {
      localStorage.setItem('mody_theme', uiTheme);
    } catch (_) {}
    if (typeof document !== 'undefined') {
      document.documentElement.classList.toggle('dark', theme === 'dark');
      document.documentElement.classList.toggle('light', theme === 'light');
      document.documentElement.classList.toggle('ui-grey', uiTheme === 'grey' || uiTheme === 'mid');
      document.body.className = `overflow-hidden select-none ${theme}`;
    }
    if (engine) {
      engine.setTheme(theme);
      engine.setWorkspaceTone(uiTheme);
    }
  }, [uiTheme, theme, engine]);

  // Custom theme (owner 2026-10-26): the person's own background colour, set from Settings > Look > Theme.
  const [customBg, setCustomBg] = useState<string | null>(readCustomBg);
  useEffect(() => {
    const on = (event: Event) => setCustomBg((event as CustomEvent<string | null>).detail ?? null);
    window.addEventListener(CUSTOM_BG_EVENT, on);
    return () => window.removeEventListener(CUSTOM_BG_EVENT, on);
  }, []);
  // Owner 2026-11-01 ("the editor has all these greys, why aren't they applied"): the drawing background starts as the
  // editor's background colour (layout-studio/app-layout.json colours.background). Owner 2026-11-01 (yes): once a
  // Light / Grey / Mid / Dark theme is picked in Settings > Look > Theme, that theme's colour is used; Custom wins over both.
  const [themePicked, setThemePicked] = useState<boolean>(readThemePicked);
  useEffect(() => {
    engine?.setCustomBackdrop(customBg ?? (themePicked ? null : APP_LAYOUT?.colours.background ?? null));
  }, [engine, customBg, themePicked]);

  const openSheet = useOpenSheet();
  

  // Pen owns input while it draws; resting palms never move the scene.
  useEffect(() => installInputOwner(), []);
  // The exact-value keypad fills the last number box the user tapped.
  useEffect(() => installKeypadTracking(), []);
  const studioShelfOpen = useStudioShelfOpen();

  // The navigator must never sit under a panel. When an open panel would cover
  // it, the navigator's own temporary-hide is used and it returns when the panel closes.
  const [panelCoversNavigator, setPanelCoversNavigator] = useState(false);
  useEffect(() => {
    if (!openSheet) {
      setPanelCoversNavigator(false);
      return;
    }
    let frame = 0;
    const measure = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const panel = document.querySelector<HTMLElement>('.zd-panel');
        const dock = document.getElementById('nv-dock');
        if (!panel || !dock) {
          setPanelCoversNavigator(false);
          return;
        }
        const p = panel.getBoundingClientRect();
        // offset* ignores the hide transform, so this measures where the navigator lives.
        const n = { left: dock.offsetLeft, top: dock.offsetTop, right: dock.offsetLeft + dock.offsetWidth, bottom: dock.offsetTop + dock.offsetHeight };
        setPanelCoversNavigator(p.left < n.right && p.right > n.left && p.top < n.bottom && p.bottom > n.top);
      });
    };
    measure();
    const panel = document.querySelector<HTMLElement>('.zd-panel');
    const observer = typeof ResizeObserver !== 'undefined' && panel ? new ResizeObserver(measure) : null;
    if (observer && panel) observer.observe(panel);
    window.addEventListener('resize', measure);
    return () => {
      cancelAnimationFrame(frame);
      observer?.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [openSheet]);
  const hasOnboarded = useHasOnboarded();
  const [showPerformanceStats, setShowPerformanceStats] = useState(() => {
    try { return localStorage.getItem('zd.fps-counter') === '1'; } catch { return false; }
  });
  const toggleFpsCounter = (visible: boolean) => {
    setShowPerformanceStats(visible);
    try { localStorage.setItem('zd.fps-counter', visible ? '1' : '0'); } catch { /* this visit only */ }
  };
  const [showStudioNavigator, setShowStudioNavigator] = useState<boolean>(() => {
    try {
      const savedCtrl = localStorage.getItem('mody_active_controller');
      if (savedCtrl === 'hidden') return true; // Fix restart lockout: default to active on app restart
      const navVisible = localStorage.getItem('paperrocket_show_navigator');
      if (navVisible !== null) return navVisible === 'true';
    } catch (_) {}
    return true;
  });
  const [isModelImporterOpen, setIsModelImporterOpen] = useState<boolean>(false);
  const [tool, setTool] = useState<ToolType>('brush');
  const [brushSettings, setBrushSettingsState] = useState<BrushSettings>(readLastBrushPreset);
  const setBrushSettings = useCallback<React.Dispatch<React.SetStateAction<BrushSettings>>>((action) => {
    setBrushSettingsState((previous) => {
      const next = typeof action === 'function'
        ? (action as (value: BrushSettings) => BrushSettings)(previous)
        : action;
      return synchronizeBrushSettings(previous, next);
    });
  }, []);
  // With Select on and lines picked, changing the colour, size, see-through or material (Colour menu) changes the picked lines too.
  const lineLookOf = (s: BrushSettings): LineLook => Object.fromEntries(LINE_LOOK_KEYS.map((key) => [key, s[key]])) as LineLook;
  const lineLookSig = JSON.stringify(lineLookOf(brushSettings));
  const lookSeenRef = useRef({ color: brushSettings.color, solidColor: brushSettings.solidColor, size: brushSettings.size, opacity: brushSettings.opacity, look: lineLookSig });
  useEffect(() => {
    const seen = lookSeenRef.current;
    const patch: { color?: string; solidColor?: string; size?: number; opacity?: number; look?: LineLook } = {};
    if (seen.color !== brushSettings.color) patch.color = brushSettings.color;
    if (seen.solidColor !== brushSettings.solidColor && brushSettings.solidColor) patch.solidColor = brushSettings.solidColor;
    if (seen.size !== brushSettings.size) patch.size = brushSettings.size;
    if (seen.opacity !== brushSettings.opacity) patch.opacity = brushSettings.opacity;
    if (seen.look !== lineLookSig) {
      const was = JSON.parse(seen.look) as Record<string, unknown>;
      const now = lineLookOf(brushSettings) as Record<string, unknown>;
      const changed = Object.fromEntries(Object.entries(now).filter(([key, value]) => JSON.stringify(value) !== JSON.stringify(was[key])));
      if (Object.keys(changed).length) patch.look = changed as LineLook;
    }
    lookSeenRef.current = { color: brushSettings.color, solidColor: brushSettings.solidColor, size: brushSettings.size, opacity: brushSettings.opacity, look: lineLookSig };
    if (!engine || (tool !== 'select' && tool !== 'pointer') || Object.keys(patch).length === 0) return;
    if (patch.color === undefined && patch.solidColor !== undefined) patch.color = brushSettings.color;
    engine.restyleSelectedStrokes(patch);
  }, [brushSettings.color, brushSettings.solidColor, brushSettings.size, brushSettings.opacity, lineLookSig, engine, tool]);
  useEffect(() => {
    try {
      // The shader text is plain strings, so it is kept: otherwise a reload leaves 'animated_fx' with no shader and the line draws as fire.
      const { matcapTexture: _texture, ...serializablePreset } = brushSettings;
      localStorage.setItem(BRUSH_PRESET_STORAGE_KEY, JSON.stringify(serializablePreset));
    } catch (_) {}
  }, [brushSettings]);
  useEffect(() => {
    const on = (e: Event) => {
      const hex = (e as CustomEvent<{ hex: string }>).detail?.hex;
      if (hex) setBrushSettings((prev) => ({ ...prev, color: hex }));
    };
    window.addEventListener(APPLY_COLOUR_EVENT, on);
    return () => window.removeEventListener(APPLY_COLOUR_EVENT, on);
  }, [setBrushSettings]);
  const [postSettings, setPostSettings] = useState<PostProcessSettings>(DEFAULT_POST_SETTINGS);
  const [pathTracingProgress, setPathTracingProgress] = useState<PathTracingProgressInfo | null>(null);
  // A project was opened: take its saved Picture Quality settings (missing = defaults).
  useEffect(() => {
    const on = (e: Event) => setPostSettings({ ...DEFAULT_POST_SETTINGS, ...((e as CustomEvent).detail || {}) });
    window.addEventListener(POST_SETTINGS_RESTORED_EVENT, on);
    return () => window.removeEventListener(POST_SETTINGS_RESTORED_EVENT, on);
  }, []);

  useEffect(() => {
    if (!engine) return;
    engine.setPostProcessSettings(postSettings);
  }, [engine, postSettings]);
  const [symmetry, setSymmetry] = useState<SymmetryMode>('none');
  const [layers, setLayers] = useState<Layer[]>(DEFAULT_LAYERS);
  const [activeLayerId, setActiveLayerId] = useState<string>(DEFAULT_LAYERS[0].id);

  // Model & Sky Environment State
  const [activeModelName, setActiveModelName] = useState<string>('Drawing Canvas');
  const [modelMetadata, setModelMetadata] = useState<ModelMetadata | null>(null);

  // Safe Debug/Test Mode state (Gated by native build authorization)
  const [isDebugPanelOpen, setIsDebugPanelOpen] = useState(false);
  const [debugAuthorized, setDebugAuthorized] = useState(false);
  const debugPointerTelemetryRef = useRef({
    lastType: 'none',
    lastPressure: 0,
    eventCount: 0,
    maxPressure: 0,
  });

  useEffect(() => {
    if (typeof __IS_DEBUG_BUILD__ !== 'undefined' && __IS_DEBUG_BUILD__) {
      import('@debug-bridge').then((mod) => {
        mod.authorize().then((auth) => {
          setDebugAuthorized(auth);
        });
      });
    }
  }, []);

  // Interactive AI Demonstration System
  const [activeDemoScene, setActiveDemoScene] = useState<DemoScene | null>(null);
  const [demoTargetDevice, setDemoTargetDevice] = useState<DeviceTarget>(() => getCurrentDeviceTarget());
  const [isDemoPaused, setIsDemoPaused] = useState(false);
  const [demoStepInfo, setDemoStepInfo] = useState<{ step: number; total: number; desc?: string }>({ step: 0, total: 0 });
  const [pointerVisualState, setPointerVisualState] = useState<PointerVisualState>({
    visible: false,
    x: 600,
    y: 400,
    isDown: false,
    isDragging: false,
    pointerType: 'mouse',
    ripple: false,
    rippleKey: 0,
    secondaryTouch: null,
    callout: null,
  });
  const demoRunnerRef = useRef<DemoRunner | null>(null);

  // Fullscreen state
  const [isFullscreen, setIsFullscreen] = useState(() => {
    if (typeof document === 'undefined') return false;
    return Boolean(document.fullscreenElement);
  });

  const toggleFullscreen = useCallback(async () => {
    if (typeof document === 'undefined') return;
    const doc = document as any;
    const docEl = document.documentElement as any;
    try {
      if (!document.fullscreenElement) {
        if (docEl.requestFullscreen) await docEl.requestFullscreen();
        else if (docEl.webkitRequestFullscreen) await docEl.webkitRequestFullscreen();
        setIsFullscreen(true);
      } else {
        if (doc.exitFullscreen) await doc.exitFullscreen();
        else if (doc.webkitExitFullscreen) await doc.webkitExitFullscreen();
        setIsFullscreen(false);
      }
    } catch (e) {
      console.warn('Fullscreen toggle:', e);
    }
  }, []);

  const [lightingPreset, setLightingPreset] = useState<LightingPreset>('clay_neutral');
  const [gizmoMode, setGizmoMode] = useState<GizmoMode>(() => {
    try {
      const savedCtrl = localStorage.getItem('mody_active_controller');
      if (savedCtrl === 'hidden') return 'Standard';
    } catch (_) {}
    return 'Standard';
  });
  const [activeController, setActiveController] = useState<ActiveControllerType>(() => {
    try {
      const saved = localStorage.getItem('mody_active_controller');
      if (saved === 'navigator' || saved === 'tactile' || saved === 'both') {
        return saved as ActiveControllerType;
      }
    } catch (_) {}
    return 'tactile';
  });

  const handleControllerChange = (ctrl: ActiveControllerType) => {
    setActiveController(ctrl);
    try {
      localStorage.setItem('mody_active_controller', ctrl);
    } catch (_) {}
    if (ctrl === 'hidden') {
      setGizmoMode('Hidden');
      setShowStudioNavigator(false);
      try {
        localStorage.setItem('paperrocket_show_navigator', 'false');
      } catch (_) {}
    } else {
      setGizmoMode('Standard');
      setShowStudioNavigator(true);
      try {
        localStorage.setItem('paperrocket_show_navigator', 'true');
      } catch (_) {}
    }
  };

  const handleToggleNavigator = (show: boolean) => {
    setShowStudioNavigator(show);
    try {
      localStorage.setItem('paperrocket_show_navigator', String(show));
    } catch (_) {}
    if (show) {
      setActiveController('navigator');
      setGizmoMode('Standard');
      try {
        localStorage.setItem('mody_active_controller', 'navigator');
      } catch (_) {}
    } else {
      setActiveController('hidden');
      setGizmoMode('Hidden');
      try {
        localStorage.setItem('mody_active_controller', 'hidden');
      } catch (_) {}
    }
  };

  const handleToggleGizmo = () => {
    const isCurrentlyHidden = gizmoMode === 'Hidden' || activeController === 'hidden' || !showStudioNavigator;
    if (isCurrentlyHidden) {
      setGizmoMode('Standard');
      setActiveController('navigator');
      setShowStudioNavigator(true);
      try {
        localStorage.setItem('mody_active_controller', 'navigator');
        localStorage.setItem('paperrocket_show_navigator', 'true');
      } catch (_) {}
    } else {
      setGizmoMode('Hidden');
      setActiveController('hidden');
      setShowStudioNavigator(false);
      try {
        localStorage.setItem('mody_active_controller', 'hidden');
        localStorage.setItem('paperrocket_show_navigator', 'false');
      } catch (_) {}
    }
  };

  const [navigatorStyle, setNavigatorStyle] = useState<NavigatorLayout>(() => {
    try {
      const saved = localStorage.getItem('paperrocket_nav_style');
      if (saved === 'disc' || saved === 'petal' || saved === 'collar') return saved;
    } catch (_) {}
    return 'sphere';
  });

  const [pendingWorkLoss, setPendingWorkLoss] = useState<{
    title: string;
    description: string;
    actionLabel: string;
    action: () => Promise<void> | void;
  } | null>(null);
  const [workLossBusy, setWorkLossBusy] = useState<boolean>(false);

  const handleNavigatorStyleChange = (style: NavigatorLayout) => {
    setNavigatorStyle(style);
    // Explicitly restore visibility and controller state whenever a layout is picked
    setActiveController('navigator');
    setGizmoMode('Standard');
    setShowStudioNavigator(true);
    try {
      localStorage.setItem('paperrocket_nav_style', style);
      localStorage.setItem('mody_active_controller', 'navigator');
      localStorage.setItem('paperrocket_show_navigator', 'true');
    } catch (_) {}
  };

  const [isSoundEnabled, setIsSoundEnabled] = useState<boolean>(() => {
    try {
      localStorage.setItem('mody_sound_enabled', 'false');
    } catch (_) {}
    return false;
  });

  const handleToggleSound = () => {
    setIsSoundEnabled((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('mody_sound_enabled', String(next));
      } catch (_) {}
      haptics.setAudioFeedbackEnabled(next);
      setGlobalSoundEnabled(next);
      return next;
    });
  };

  // Global UI Scale: a saved choice wins; otherwise grow the interface on large screens so it
  // stays as readable as on a 1334x800 tablet.
  const computeAutoUiScale = () => {
    if (typeof window === 'undefined') return 1;
    const fit = Math.min(window.innerWidth / 1334, window.innerHeight / 800);
    // Follow the screen at half its rate, between 85% and 140%: smaller windows get a
    // more compact UI, big monitors a bit larger, never huge. Touch targets keep their
    // 44px minimum regardless (index.css).
    return Math.max(0.85, Math.min(1.4, Math.round((1 + (fit - 1) * 0.5) * 20) / 20));
  };
  // The zoom in / zoom out menu control is gone, so a leftover saved choice must not apply.
  useEffect(() => {
    try { localStorage.removeItem('mody_global_ui_scale'); } catch (_) {}
  }, []);
  const [autoUiScale, setAutoUiScale] = useState<number>(computeAutoUiScale);
  const uiScale = autoUiScale;

  const [isNarrowScreen, setIsNarrowScreen] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth < 840 : false
  );

  useEffect(() => {
    const handleResize = () => {
      setIsNarrowScreen(window.innerWidth < 840);
      setAutoUiScale(computeAutoUiScale());
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  useEffect(() => {
    document.documentElement.style.setProperty('--remix-ui-scale', uiScale.toString());
  }, [uiScale]);

  const [perfectView, setPerfectView] = useState<PerfectViewInfo>({
    isPerfect: false,
    view: null,
    depthAxis: null,
  });

  const [crosshairActive, setCrosshairActive] = useState<boolean>(false);
  const [crosshairAction, setCrosshairAction] = useState<string>('');
  const [crosshairValue, setCrosshairValue] = useState<string>('');

  const [showWireframe, setShowWireframe] = useState<boolean>(false);
  const [showGrid, setShowGrid] = useState<boolean>(true);
  const [canUndo, setCanUndo] = useState<boolean>(false);
  const [canRedo, setCanRedo] = useState<boolean>(false);
  const [cameraInteracting, setCameraInteracting] = useState<boolean>(false);
  const [gpuInfo, setGpuInfo] = useState<GPUInfo>({
    backend: 'webgl2',
    adapterName: 'Universal GPU Device',
    vendor: 'Universal GPU Device',
    architecture: 'Universal Raster Pipeline',
    isWebGPUSupported: false,
    maxTextureDimension2D: 4096,
    computeSupport: false,
    powerPreference: 'high-performance',
  });

  // Modals & Panels
  const [isModelsOpen, setIsModelsOpen] = useState<boolean>(false);
  const [modelDisplayMode, setModelDisplayMode] = useState<ModelDisplayMode>('texture');
  const [isModelVisible, setIsModelVisible] = useState<boolean>(true);
  const [isExportOpen, setIsExportOpen] = useState<boolean>(false);
  const [isSessionModalOpen, setIsSessionModalOpen] = useState<boolean>(false);
  const [isIlluminationOpen, setIsIlluminationOpen] = useState<boolean>(false);
  // The Light button on the left strip asks for Studio Lights by event.
  useEffect(() => {
    // Owner 2026-11-15: only one menu open at a time, so opening Studio Lights closes any menu that is open.
    const open = () => { closeSheet(); setIsIlluminationOpen(true); };
    // Studio light button on the right bar (owner 2026-11-15): tap opens, tap again closes.
    const toggle = () => setIsIlluminationOpen((was) => { if (!was) closeSheet(); return !was; });
    window.addEventListener('remix3d:open-lights', open);
    window.addEventListener('remix3d:toggle-lights', toggle);
    return () => { window.removeEventListener('remix3d:open-lights', open); window.removeEventListener('remix3d:toggle-lights', toggle); };
  }, []);
  // ...and the other way round: opening any menu closes Studio Lights.
  useEffect(() => { if (openSheet) setIsIlluminationOpen(false); }, [openSheet]);
  // Tells the Studio light button whether the window is open, so it can show as pressed.
  useEffect(() => {
    (window as unknown as { __zdLightsOpen?: boolean }).__zdLightsOpen = isIlluminationOpen;
    window.dispatchEvent(new CustomEvent('remix3d:lights-state', { detail: isIlluminationOpen }));
  }, [isIlluminationOpen]);
  const [isMoreMenuOpen, setIsMoreMenuOpen] = useState<boolean>(false);
  const [windowDragOver, setWindowDragOver] = useState<boolean>(false);

  // Sprint 1-5 Spatial Editing & Hardware States
  // Remembered across launches. Off unless turned on (owner 2026-10-24): one finger moves the view,
  // the pen draws; Settings > Draw with finger turns finger drawing on.
  const [fingerPenMode, setFingerPenModeState] = useState<boolean>(() => {
    try {
      return localStorage.getItem('remix3d_finger_draw') === 'true';
    } catch {
      return false;
    }
  });
  const setFingerPenMode = useCallback((on: boolean) => {
    setFingerPenModeState(on);
    try {
      localStorage.setItem('remix3d_finger_draw', String(on));
    } catch {}
  }, []);
  const [navigatorSensitivity, setNavigatorSensitivity] = useState<number>(1.0);

  useEffect(() => {
    engine?.setNavigatorSensitivity(navigatorSensitivity);
  }, [engine, navigatorSensitivity]);
  const [projectionMode, setProjectionMode] = useState<'perspective' | 'orthographic'>('perspective');
  const [isStylusDetected, setIsStylusDetected] = useState<boolean>(false);
  const [isLiquifyOpen, setIsLiquifyOpen] = useState<boolean>(false);
  const [isCompareActive, setIsCompareActive] = useState<boolean>(false);
  const [liquifySettings, setLiquifySettings] = useState<LiquifySettings>({
    mode: 'push',
    brushRadius: 0.25,
    influenceStrength: 0.6,
  });
  const [isDecimateOpen, setIsDecimateOpen] = useState<boolean>(false);
  const [isBentGuideOpen, setIsBentGuideOpen] = useState<boolean>(false);
  const [isScaffoldingOpen, setIsScaffoldingOpen] = useState<boolean>(false);
  const [numpadTarget, setNumpadTarget] = useState<NumpadTarget | null>(null);
  const openNumpadFrom = useCallback((target: NumpadTarget) => setNumpadTarget(rememberKeypadTarget(target)), []);
  const [showPlane, setShowPlane] = useState<boolean>(true);
  const initialCanvasPreferences = useMemo(readCanvasPreferences, []);
  const [canvasAppearance, setCanvasAppearance] = useState<'grid' | 'paper'>(initialCanvasPreferences.appearance);
  useEffect(() => {
    const sync = (event: Event) => setCanvasAppearance((event as CustomEvent<'grid' | 'paper'>).detail);
    window.addEventListener('zd:plane-appearance', sync);
    return () => window.removeEventListener('zd:plane-appearance', sync);
  }, []);
  const [canvasFormat, setCanvasFormat] = useState<CanvasFormat>(initialCanvasPreferences.format);
  const [canvasWidth, setCanvasWidth] = useState(initialCanvasPreferences.width);
  const [canvasHeight, setCanvasHeight] = useState(initialCanvasPreferences.height);
  const [canvasOpacity, setCanvasOpacity] = useState(initialCanvasPreferences.opacity);
  const [canvasColor, setCanvasColor] = useState(initialCanvasPreferences.color);

  useEffect(() => {
    try {
      localStorage.setItem(CANVAS_PRESET_STORAGE_KEY, JSON.stringify({
        appearance: canvasAppearance,
        format: canvasFormat,
        width: canvasWidth,
        height: canvasHeight,
        opacity: canvasOpacity,
        color: canvasColor,
      } satisfies CanvasPreferences));
    } catch (_) {}
  }, [canvasAppearance, canvasColor, canvasFormat, canvasHeight, canvasOpacity, canvasWidth]);

  // Phase 4 Stage Assets & Reference Clipboard States
  const [isClipboardOpen, setIsClipboardOpen] = useState<boolean>(false);
  const [referenceImages, setReferenceImages] = useState<ReferenceImageItem[]>([]);

  // Dev Settings: Disable Right-Click Radial Menu
  const [disableContextMenu, setDisableContextMenu] = useState<boolean>(() => {
    try {
      return localStorage.getItem('remix3d_disable_context_menu') === 'true';
    } catch {
      return false;
    }
  });

  const handleToggleDisableContextMenu = useCallback(() => {
    setDisableContextMenu((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('remix3d_disable_context_menu', String(next));
      } catch {}
      return next;
    });
  }, []);

  const handleToggleProjection = useCallback(() => {
    if (!engine) return;
    const nextMode = engine.toggleProjectionMode();
    setProjectionMode(nextMode);
  }, [engine]);

  // Phase 3 Color Studio, Holistic DNA & Shape Snapping States
  // The colour menu has no Keep open pin any more, so it never starts open.
  const [isColorStudioOpen, setIsColorStudioOpen] = useState<boolean>(false);
  // The Colour menu is not a sheet, so it is checked here: Colour and Studio Lights never stay open together.
  useEffect(() => { if (isColorStudioOpen && isIlluminationOpen) setIsIlluminationOpen(false); }, [isColorStudioOpen]);
  useEffect(() => { if (isIlluminationOpen && isColorStudioOpen) setIsColorStudioOpen(false); }, [isIlluminationOpen]);
  const [colorStudioAllowsWorkspaceInteraction, setColorStudioAllowsWorkspaceInteraction] = useState<boolean>(() => {
    try {
      return localStorage.getItem('remix3d.colorStudioMini') === 'true';
    } catch {
      return false;
    }
  });
  useEffect(() => {
    const open = () => { closeSheet(); setIsColorStudioOpen(true); };
    window.addEventListener(OPEN_COLOUR_EVENT, open);
    return () => window.removeEventListener(OPEN_COLOUR_EVENT, open);
  }, []);
  const [activeDNA, setActiveDNA] = useState<HolisticStrokeDNA | null>(null);
  const [snappedShapeNotice, setSnappedShapeNotice] = useState<string | null>(null);

  // Auto-collapse open panels when stroke starts on canvas
  useEffect(() => {
    const handleStrokeStarted = () => {
      if ((openSheet === 'layers')) {
        return;
      }
      closeSheet();
      if (!colorStudioAllowsWorkspaceInteraction) {
        setIsColorStudioOpen(false);
      }
    };
    window.addEventListener('STUDIO_STROKE_STARTED', handleStrokeStarted);
    return () => window.removeEventListener('STUDIO_STROKE_STARTED', handleStrokeStarted);
  }, [colorStudioAllowsWorkspaceInteraction, openSheet]);

  const isInitialMountRef = React.useRef<boolean>(true);

  // Multi-Model & Target Scope State
  const [loadedModels, setLoadedModels] = useState<LoadedModelInfo[]>([]);
  const [activeModelId, setActiveModelId] = useState<string | null>(null);
  const [targetScope, setTargetScope] = useState<TransformTargetScope>('none');
  // Auto select: a tap picks whatever it landed on and a tap on nothing lets
  // go, so there is no "what am I selecting" step before touching the artwork.
  // Always on at the start (owner 2026-11-30, 'clicking on the sheet, nothing happens'): an older version could save
  // it as off, no screen can switch it back on any more, and then no tap picked anything.
  const [autoSelect, setAutoSelect] = useState<boolean>(true);
  // Models sit on the ground when you let go of them instead of sinking in.
  const [keepModelsOnGround, setKeepModelsOnGround] = useState<boolean>(() => {
    try {
      return localStorage.getItem('remix3d.keepModelsOnGround') !== 'false';
    } catch {
      return true;
    }
  });
  const [selectionMode, setSelectionMode] = useState<'pointer' | 'lasso' | 'unpick'>('pointer');
  const [navigatorTransformMode, setNavigatorTransformMode] = useState<'move' | 'rotate' | 'look' | 'scale'>('look');
  const [activeGuide, setActiveGuide] = useState<ActiveGuideReference | null>(null);

  // Storage Permission & Bulletproof IndexedDB Auto-Save Hook
  const {
    autoSaveStatus,
    lastSavedTime,
    isStoragePersistent,
    storageEstimate,
    autoSaveMeta,
    handleRequestStoragePermission,
    handleRestoreAutoSave,
    handleClearAutoSave,
    triggerAutoSave,
    flushAutoSave,
    recoveryCopies,
    handleRecoverCopy,
    startupChoice,
    continueLastDrawing,
    startNewDrawing,
  } = useAppAutoSave({
    engine,
    layers,
    activeModelName,
    lightingPreset,
    brushSettings,
    tool,
    setActiveModelName,
    setActiveModelId,
    setLayers,
    setActiveLayerId,
    setLightingPreset,
    setShowGrid,
    setShowPlane,
    setShowWireframe,
    referenceImages,
    setReferenceImages,
  });

  // Reference Board pictures are saved with the drawing.
  const referenceSaveReadyRef = useRef(false);
  useEffect(() => {
    if (!referenceSaveReadyRef.current) { referenceSaveReadyRef.current = true; return; }
    triggerAutoSave('references');
  }, [referenceImages, triggerAutoSave]);

  // "Put in 3D to trace": the picture becomes a new drawing sheet and lines land on it.
  useEffect(() => {
    const onPictureToSheet = (event: Event) => {
      const url = (event as CustomEvent<{ url?: string }>).detail?.url;
      if (!engine || !url) return;
      if (!showPlane) setShowPlane(engine.toggleDrawingPlane(true));
      void engine.addPictureSheet(url).then((sheet) => {
        if (!sheet) return;
        setBrushSettings((previous) => (previous.drawingMode === 'surface' ? previous : { ...previous, drawingMode: 'surface' }));
        setTool('brush');
      });
    };
    window.addEventListener('zd:picture-to-sheet', onPictureToSheet);
    return () => window.removeEventListener('zd:picture-to-sheet', onPictureToSheet);
  }, [engine, showPlane]);

  // Group 9 (owner 2026-11-01): adding a 3D model switches the pen to "On model" by itself.
  useEffect(() => {
    if (!engine) return;
    const onModelAdded = () => {
      setShowPlane(engine.toggleDrawingPlane(false));
      setBrushSettings((previous) => ({ ...previous, drawingMode: 'surface', surfaceTarget: 'model', stickAndAirDraw: false }));
    };
    window.addEventListener('zd:model-added', onModelAdded);
    return () => window.removeEventListener('zd:model-added', onModelAdded);
  }, [engine]);

  const activeLayer = layers.find((l) => l.id === activeLayerId) || layers[0];

  useEffect(() => {
    if (typeof __IS_DEBUG_BUILD__ !== 'undefined' && __IS_DEBUG_BUILD__ && debugAuthorized && engine) {
      (window as any).__V22_TEST_API__ = {
        getStrokeCount: () => {
          try {
            return engine.getStrokeCount?.() ?? 0;
          } catch {
            return 0;
          }
        },
        getCameraPose: () => {
          const cam = engine.getCamera();
          if (!cam) return null;
          return {
            x: Number(cam.position.x.toFixed(3)),
            y: Number(cam.position.y.toFixed(3)),
            z: Number(cam.position.z.toFixed(3)),
          };
        },
        snapView: async (view: 'isometric' | 'front' | 'right' | 'top') => {
          if (view === 'isometric') {
            engine.resetCamera(true);
            engine.snapToView('isometric', true);
          } else {
            engine.snapToView(view, true);
          }
          await new Promise((resolve) => setTimeout(resolve, 50));
          const cam = engine.getCamera();
          if (!cam) return null;
          const perfect = engine.getPerfectView?.();
          return {
            pose: {
              x: Number(cam.position.x.toFixed(3)),
              y: Number(cam.position.y.toFixed(3)),
              z: Number(cam.position.z.toFixed(3)),
            },
            perfectView: perfect?.view ?? null,
          };
        },
        resetView: async () => {
          engine.resetCamera(true);
          await new Promise((resolve) => setTimeout(resolve, 50));
          const cam = engine.getCamera();
          if (!cam) return null;
          const perfect = engine.getPerfectView?.();
          return {
            pose: {
              x: Number(cam.position.x.toFixed(3)),
              y: Number(cam.position.y.toFixed(3)),
              z: Number(cam.position.z.toFixed(3)),
            },
            perfectView: perfect?.view ?? null,
          };
        },
        addTestStroke: () => {
          try {
            return engine.addDebugTestStroke?.(brushSettings, activeLayerId || undefined) ?? -1;
          } catch (e) {
            console.error('addTestStroke error:', e);
          }
          return -1;
        },
        eraseTestStroke: () => {
          try {
            return engine.eraseDebugTestStroke?.() === true;
          } catch (e) {
            console.error('eraseTestStroke error:', e);
            return false;
          }
        },
        testShaderEffects: async (requestedEffects?: string[]) => {
          const effects = requestedEffects?.length ? requestedEffects : [
            'fire', 'ocean_wave', 'anime_cel', 'galaxy', 'lava', 'jelly', 'hologram', 'electric_arc',
          ];
          const errors: Array<{ effect: string; error: string }> = [];
          const rendered: string[] = [];
          for (const effect of effects) {
            try {
              engine.addDebugTestStroke?.({ ...brushSettings, shaderEffect: effect as any, animatedEffect: effect as any }, activeLayerId || undefined);
              const renderer = engine.getRenderer?.();
              if (renderer) {
                renderer.compile(engine.getScene(), engine.getCamera());
                if (renderer.getContext().isContextLost()) throw new Error('WebGL context lost');
              }
              rendered.push(effect);
            } catch (error: any) {
              errors.push({ effect, error: String(error?.message || error) });
            }
          }
          const strokeCount = engine.getStrokeCount?.() ?? 0;
          engine.clearAllStrokes();
          return { requested: effects, rendered, errors, strokeCount, contextLost: engine.getRenderer?.()?.getContext().isContextLost() === true };
        },
        testModels: async (requestedModels?: string[]) => {
          const fixtures = [
            { id: 'debug_box_fixture', variant: 'box' as const },
            { id: 'debug_sphere_fixture', variant: 'sphere' as const },
          ];
          const requested = requestedModels?.length ? new Set(requestedModels) : null;
          const modelFixtures = requested ? fixtures.filter((fixture) => requested.has(fixture.id)) : fixtures;
          const results: Array<{ id: string; name?: string; meshCount?: number; vertexCount?: number; ok: boolean; error?: string }> = [];
          for (const fixture of modelFixtures) {
            try {
              const metadata = engine.setDebugModelFixture?.(fixture.variant);
              if (!metadata) throw new Error('Debug model fixture unavailable');
              results.push({ id: fixture.id, name: metadata.name, meshCount: metadata.meshCount, vertexCount: metadata.vertexCount, ok: metadata.meshCount > 0 });
            } catch (error: any) {
              results.push({ id: fixture.id, ok: false, error: String(error?.message || error) });
            }
          }
          // Return the assertion before resetting the scene. A model teardown
          // can trigger renderer/resource disposal on older WebViews; doing
          // that work on the next turn keeps the bridge response bounded.
          const response = { results, allOk: results.every((result) => result.ok) };
          setTimeout(() => {
            try { engine.clearModel(true, false); } catch (_) { /* debug cleanup only */ }
          }, 0);
          return response;
        },
        testDrawErase: () => {
          const before = engine.getStrokeCount?.() ?? 0;
          const afterDraw = engine.addDebugTestStroke?.(brushSettings, activeLayerId || undefined) ?? before;
          const erased = engine.eraseDebugTestStroke?.() === true;
          const afterErase = engine.getStrokeCount?.() ?? afterDraw;
          return { before, afterDraw, erased, afterErase, drawIncreased: afterDraw > before, eraseDecreased: erased && afterErase < afterDraw };
        },
        openModal: (modal: string) => {
          if (modal === 'more') return false;
          else if (modal === 'export') setIsExportOpen(true);
          else if (modal === 'illumination') setIsIlluminationOpen(true);
          else if (modal === 'sessions') setIsSessionModalOpen(true);
          else if (modal === 'color') setIsColorStudioOpen(true);
          return true;
        },
        closeModal: () => {
          setIsExportOpen(false);
          setIsIlluminationOpen(false);
          setIsSessionModalOpen(false);
          setIsColorStudioOpen(false);
          return true;
        },
        inspectOpenModal: () => {
          const dialog = document.querySelector('[role="dialog"]') as HTMLElement | null;
          if (!dialog) return { found: false };
          const titleEl = dialog.querySelector('h1, h2, h3, [id*="title"]') as HTMLElement | null;
          const titleText = titleEl ? (titleEl.textContent || '').trim() : '';
          const closeBtn = dialog.querySelector('button[aria-label*="Close"], button[aria-label*="close"], button:has(svg.lucide-x)') as HTMLElement | null;
          let closeBtnWidth = 0;
          let closeBtnHeight = 0;
          if (closeBtn) {
            const rect = closeBtn.getBoundingClientRect();
            closeBtnWidth = Math.round(rect.width);
            closeBtnHeight = Math.round(rect.height);
          }
          const scrollable = dialog.scrollHeight >= dialog.clientHeight || dialog.querySelector('.overflow-y-auto, [class*="scroll"]') !== null;
          const backdrop = document.querySelector('.fixed.inset-0, [aria-hidden="true"].bg-black') !== null;
          return {
            found: true,
            title: titleText,
            closeBtnWidth,
            closeBtnHeight,
            closeBtnValid: closeBtnWidth >= 44 && closeBtnHeight >= 44,
            isScrollable: scrollable,
            hasBackdrop: backdrop,
          };
        },
        getAutoSaveStatus: () => autoSaveStatus,
        saveTestProject: async () => {
          await triggerAutoSave('debug_test');
          return { status: autoSaveStatus };
        },
        setOfflineSimulation: async (enabled: boolean) => {
          const state = (window as any).__V22_TEST_SIMULATION_STATE__;
          if (!state) throw new Error('Debug simulation state unavailable');
          state.simulateOffline = Boolean(enabled);
          return {
            enabled: state.simulateOffline,
            onlineState: state.simulateOffline ? 'offline' : (navigator.onLine ? 'online' : 'offline'),
          };
        },
        getPointerTelemetry: () => ({ ...debugPointerTelemetryRef.current }),
        resetPointerTelemetry: () => {
          debugPointerTelemetryRef.current = {
            lastType: 'none',
            lastPressure: 0,
            eventCount: 0,
            maxPressure: 0,
          };
          return true;
        },
        exportGlbData: async () => {
          let debugShaderStrokeAdded = false;
          try {
            // Add one deterministic animated-FX stroke so this assertion
            // proves ShaderMaterial colors were converted to portable COLOR_0
            // data, rather than merely finding a normal PBR material.
            const before = engine.getStrokeCount?.() ?? 0;
            engine.addDebugTestStroke?.({
              ...brushSettings,
              materialType: 'animated_fx',
              shaderEffect: 'fire',
              animatedEffect: 'fire',
            }, activeLayerId || undefined);
            debugShaderStrokeAdded = (engine.getStrokeCount?.() ?? before) > before;
            const glb = await engine.exportGLB?.();
            if (!glb) return { success: false, reason: 'No GLB returned' };
            const bytes = new Uint8Array(await glb.arrayBuffer());
            const magic = bytes.slice(0, 4);
            const magicStr = String.fromCharCode(...magic);
            let bakedColorMaterials = 0;
            try {
              const jsonLength = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(12, true);
              const jsonText = new TextDecoder().decode(bytes.slice(20, 20 + jsonLength)).trim();
              const document = JSON.parse(jsonText);
              bakedColorMaterials = (document.materials || []).filter((material: any) =>
                Array.isArray(material?.pbrMetallicRoughness?.baseColorFactor)
              ).length;
              const bakedVertexColorPrimitives = (document.meshes || []).flatMap((mesh: any) => mesh.primitives || [])
                .filter((primitive: any) => primitive?.attributes?.COLOR_0 !== undefined).length;
              return {
                success: true,
                byteLength: bytes.byteLength,
                magic: magicStr,
                isValidGlb: magicStr === 'glTF',
                bakedColorMaterials,
                bakedVertexColorPrimitives,
                hasBakedColors: bakedColorMaterials > 0 && bakedVertexColorPrimitives > 0,
              };
            } catch (_) {
              bakedColorMaterials = 0;
            }
            return {
              success: true,
              byteLength: bytes.byteLength,
              magic: magicStr,
              isValidGlb: magicStr === 'glTF',
              bakedColorMaterials,
              bakedVertexColorPrimitives: 0,
              hasBakedColors: bakedColorMaterials > 0,
            };
          } catch (err: any) {
            return { success: false, reason: err?.message };
          } finally {
            if (debugShaderStrokeAdded) {
              try { engine.eraseDebugTestStroke?.(); } catch (_) { /* debug cleanup only */ }
            }
          }
        },
        exportPngData: () => {
          try {
            const canvas = engine.getRenderer?.()?.domElement;
            if (!canvas) return { success: false, reason: 'No canvas' };
            const dataUrl = canvas.toDataURL('image/png');
            return {
              success: true,
              dataUrlLength: dataUrl.length,
              isValidPng: dataUrl.startsWith('data:image/png;base64,'),
            };
          } catch (err: any) {
            return { success: false, reason: err?.message };
          }
        },
        getSystemInfo: async () => {
          const simulatedOffline = Boolean((window as any).__V22_TEST_SIMULATION_STATE__?.simulateOffline);
          return {
            onLine: navigator.onLine,
            simulatedOffline,
            onlineState: simulatedOffline ? 'offline' : (navigator.onLine ? 'online' : 'offline'),
            viewportWidth: window.innerWidth,
            viewportHeight: window.innerHeight,
            orientation: window.innerWidth > window.innerHeight ? 'landscape' : 'portrait',
          };
        },
      };

      const handleDebugPointer = (event: PointerEvent) => {
        const pressure = Number.isFinite(event.pressure) ? event.pressure : 0;
        const telemetry = debugPointerTelemetryRef.current;
        telemetry.lastType = event.pointerType || 'unknown';
        telemetry.lastPressure = Number(pressure.toFixed(3));
        telemetry.eventCount += 1;
        telemetry.maxPressure = Math.max(telemetry.maxPressure, pressure);
      };
      window.addEventListener('pointerdown', handleDebugPointer, { passive: true });
      window.addEventListener('pointermove', handleDebugPointer, { passive: true });

      const interval = setInterval(() => {
        let strokeCount = 0;
        try {
          strokeCount = engine.getStrokeCount?.() || 0;
        } catch (_) {}
        const cam = engine.getCamera();
        const pose = cam ? `${cam.position.x.toFixed(2)},${cam.position.y.toFixed(2)},${cam.position.z.toFixed(2)}` : 'none';
        import('@debug-bridge').then((mod) => {
          mod.emitTelemetry({
            strokeCount,
            cameraPose: pose,
            autoSaveStatus,
            activeTool: tool,
          });
        });
      }, 1000);
      return () => {
        clearInterval(interval);
        window.removeEventListener('pointerdown', handleDebugPointer);
        window.removeEventListener('pointermove', handleDebugPointer);
        delete (window as any).__V22_TEST_API__;
        delete (window as any).__V22_TEST_RESULTS__;
      };
    }
  }, [debugAuthorized, engine, autoSaveStatus, tool, activeLayerId, triggerAutoSave]);

  useEffect(() => {
    if (import.meta.env.DEV || (typeof __IS_DEBUG_BUILD__ !== 'undefined' && __IS_DEBUG_BUILD__)) {
      let probeLastError: string | null = null;
      const onError = (event: ErrorEvent) => {
        probeLastError = String(event.error?.message || event.message || event);
      };
      const onRejection = (event: PromiseRejectionEvent) => {
        probeLastError = String(event.reason?.message || event.reason || 'Unhandled rejection');
      };
      window.addEventListener('error', onError);
      window.addEventListener('unhandledrejection', onRejection);

      const frameTimes: number[] = [];
      let animId: number;
      const onFrame = (now: number) => {
        frameTimes.push(now);
        const cutoff = now - 2000;
        while (frameTimes.length > 0 && frameTimes[0] < cutoff) {
          frameTimes.shift();
        }
        animId = requestAnimationFrame(onFrame);
      };
      animId = requestAnimationFrame(onFrame);

      (window as any).__remix3dProbe = {
        cursorScreenPos: () => {
          return engine?.getCursorScreenPos?.() ?? { x: 0, y: 0, visible: false };
        },
        strokeCount: () => {
          return engine?.getStrokeCount?.() ?? 0;
        },
        cutoutCount: () => {
          return engine?.getCutoutCount?.() ?? 0;
        },
        fps: () => {
          if (frameTimes.length < 2) return 60;
          const elapsedSec = (frameTimes[frameTimes.length - 1] - frameTimes[0]) / 1000;
          return elapsedSec > 0 ? Math.round(frameTimes.length / elapsedSec) : 60;
        },
        memoryMB: () => {
          const mem = (performance as any)?.memory;
          return mem?.usedJSHeapSize ? Math.round(mem.usedJSHeapSize / (1024 * 1024)) : null;
        },
        lastError: () => probeLastError,
        // Pixels of the 3D view (CSS rect), base64 RGBA; see captureViewPixels.
        captureView: (x: number, y: number, width: number, height: number, step = 1) => {
          const shot = engine?.captureViewPixels(x, y, width, height, step);
          if (!shot) return null;
          let bin = '';
          for (let i = 0; i < shot.data.length; i += 0x8000) {
            bin += String.fromCharCode.apply(null, shot.data.subarray(i, i + 0x8000) as unknown as number[]);
          }
          return { width: shot.width, height: shot.height, b64: btoa(bin) };
        },
        // Same result as tapping a colour swatch: plain paint in that colour.
        setColor: (hex: string) => {
          setBrushSettings((prev) => {
            const materialType = prev.materialType === 'shaded' ? 'shaded' : 'shadeless';
            return {
              ...prev,
              color: hex,
              solidColor: hex,
              materialType,
              shaderEffect: undefined,
              customShader: undefined,
              matcapUrl: undefined,
              previewUrl: undefined,
              matcapTexture: undefined,
              activeLookName: materialType === 'shaded' ? 'Lit' : 'Flat Paint',
            };
          });
          return true;
        },
        selectBrush: (id: string) => {
          const preset = CURATED_BRUSHES.find((b) => b.id === id);
          if (preset) {
            setBrushSettings((prev) => applyCuratedBrush(preset, prev));
            setTool('brush');
            return true;
          }
          return false;
        },
      };

      return () => {
        cancelAnimationFrame(animId);
        window.removeEventListener('error', onError);
        window.removeEventListener('unhandledrejection', onRejection);
        delete (window as any).__remix3dProbe;
      };
    }
  }, [engine, setBrushSettings, setTool]);

  useEffect(() => {
    if (!engine) return;
    setActiveGuide(engine.getActiveGuide());
    return engine.subscribeActiveGuideChange((guide) => {
      setActiveGuide(guide);
      if (guide) {
        setTargetScope('guide');
        setGizmoMode('Standard');
        setActiveController('navigator');
        setShowStudioNavigator(true);
      }
    });
  }, [engine]);

  useEffect(() => {
    const handleModelsChanged = (e: any) => {
      if (e.detail && Array.isArray(e.detail)) {
        setLoadedModels(e.detail);
      }
      if (engine) {
        const selId = engine.getActiveSelectedModelId();
        if (selId) setActiveModelId(selId);
      }
    };
    window.addEventListener('MODELS_CHANGED', handleModelsChanged);
    return () => window.removeEventListener('MODELS_CHANGED', handleModelsChanged);
  }, [engine]);

  const brushSettingsRef = useRef(brushSettings);
  brushSettingsRef.current = brushSettings;
  const activeLayerRef = useRef(activeLayer);
  activeLayerRef.current = activeLayer;
  const symmetryRef = useRef(symmetry);
  symmetryRef.current = symmetry;

  /** Lets go of everything. Used when leaving the Select tool. */
  const handleClearSelection = useCallback(() => {
    engine?.setSelectedStrokes([]);
    engine?.setActiveSelectedModel(null);
    if (autoSelect) setTargetScope('none');
  }, [engine, autoSelect]);

  /**
   * Switching away from Select lets go of the selection, so the frame and the
   * action bar do not hang around over a drawing that is being worked on.
   */
  const handleSetTool = useCallback((next: ToolType) => {
    setTool((prev) => {
      if ((prev === 'select' || prev === 'pointer') && next !== 'select' && next !== 'pointer') {
        queueMicrotask(handleClearSelection);
      }
      return next;
    });
  }, [handleClearSelection]);

  // Liquify ends one of two ways: keep the changes, or put the lines back.
  // Compare is switched off first so Apply never keeps the "original" preview.
  const finishLiquify = useCallback((keep: boolean) => {
    if (!engine) return;
    engine.setLiquifyCompare(false);
    setIsCompareActive(false);
    if (keep) engine.commitLiquify();
    else engine.discardLiquify();
    setIsLiquifyOpen(false);
    handleSetTool('brush');
  }, [engine, handleSetTool]);

  // Closing the Liquify panel by any route (its close button, another panel)
  // keeps the changes, like every other panel; Discard is the way back.
  const liquifyPanelShownRef = useRef(false);
  useEffect(() => {
    if (!isLiquifyOpen) {
      liquifyPanelShownRef.current = false;
      return;
    }
    if (openSheet === 'deform') {
      liquifyPanelShownRef.current = true;
    } else if (liquifyPanelShownRef.current) {
      finishLiquify(true);
    }
  }, [isLiquifyOpen, openSheet, finishLiquify]);

  useEffect(() => {
    const handleAutoTargetSurface = () => {
      const conformalBrush = CURATED_BRUSHES.find((b) => b.id === 'conformal_bead');
      if (conformalBrush) {
        setBrushSettings((prev) => applyCuratedBrush(conformalBrush, prev));
        handleSetTool('brush');
      }
    };
    window.addEventListener('remix3d:auto-target-surface', handleAutoTargetSurface);
    return () => window.removeEventListener('remix3d:auto-target-surface', handleAutoTargetSurface);
  }, [handleSetTool]);

  // Guided tour (More > More tools > Help). It draws on a clean canvas and then puts the
  // owner's drawing back; the older demos below get the same protection.
  const tourToolRef = useRef(tool);
  tourToolRef.current = tool;
  const tourLayersRef = useRef({ layers, activeLayerId });
  tourLayersRef.current = { layers, activeLayerId };
  const tourDeps: GuidedTourDeps = {
    engine,
    projectName: activeModelName,
    getLayers: () => tourLayersRef.current.layers,
    getActiveLayer: () => activeLayerRef.current,
    getActiveLayerId: () => tourLayersRef.current.activeLayerId,
    setActiveLayerId,
    getTool: () => tourToolRef.current,
    setTool: (t) => handleSetTool(t),
    getBrushSettings: () => brushSettingsRef.current,
    setBrushSettings: (fn) => setBrushSettings(fn),
    getSymmetry: () => symmetryRef.current,
    setSymmetry,
    loadSession: (session) => handleLoadNamedSession(session),
    flushAutoSave,
    closeAllModals: () => {
      setIsColorStudioOpen(false);
    },
  };
  const guidedTour = useGuidedTour(tourDeps);
  // Guided tour (2026-11-22): chapter list, opened from the Help menu or with ?tour=1 in the address.
  const tourGuide = useTourGuide(tourDeps, guidedTour.protectWork);
  const demoRestoreRef = useRef<(() => Promise<void>) | null>(null);
  const demoRestoreTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const restoreAfterDemo = useCallback((delayMs: number) => {
    if (demoRestoreTimerRef.current) clearTimeout(demoRestoreTimerRef.current);
    demoRestoreTimerRef.current = setTimeout(() => {
      demoRestoreTimerRef.current = null;
      const restore = demoRestoreRef.current;
      demoRestoreRef.current = null;
      void restore?.();
    }, delayMs);
  }, []);

  const handlePlayDemo = useCallback(async (scene: DemoScene, target: DeviceTarget): Promise<void> => {
    if (!engine) return;
    // The demos clear the canvas: keep the owner's drawing safe and bring it back afterwards.
    if (demoRestoreTimerRef.current) {
      clearTimeout(demoRestoreTimerRef.current);
      demoRestoreTimerRef.current = null;
    }
    if (!demoRestoreRef.current) demoRestoreRef.current = await guidedTour.protectWork();
    setDemoTargetDevice(target);
    setActiveDemoScene(scene);
    setIsDemoPaused(false);
    setDemoStepInfo({ step: 1, total: scene.steps.length, desc: scene.title });

    const runner = new DemoRunner({
      engine,
      setTool: (t) => handleSetTool(t),
      setBrushSettings: (fn) => setBrushSettings(fn),
      getBrushSettings: () => brushSettingsRef.current,
      getActiveLayer: () => activeLayerRef.current,
      getSymmetry: () => symmetryRef.current,
      onUpdatePointer: (st) => setPointerVisualState(st),
      onStepChange: (step, total, desc) => setDemoStepInfo({ step, total, desc }),
      onSceneComplete: () => {
        setActiveDemoScene(null);
        setIsDemoPaused(false);
        // Leave the finished demo on screen for a moment, then bring the owner's drawing back.
        restoreAfterDemo(3000);
      },
      deviceTarget: target,
    });

    demoRunnerRef.current = runner;
    return runner.playScene(scene);
  }, [engine, handleSetTool, guidedTour.protectWork, restoreAfterDemo]);

  useEffect(() => {
    (window as any).__REMIX_PLAY_DEMO__ = async (idOrNumber: string | number, target: DeviceTarget = 'desktop') => {
      const demo = ALL_DEMOS.find((d) => d.id === idOrNumber || d.number === idOrNumber);
      if (!demo) {
        console.error('Demo not found:', idOrNumber);
        return;
      }
      return handlePlayDemo(demo, target);
    };
    (window as any).__REMIX_ALL_DEMOS__ = ALL_DEMOS;
    // Tests: plays a drawing script through the guided-tour player (no button yet).
    (window as any).__REMIX_PLAY_SCRIPT__ = (name: string) => guidedTour.start(name === 'cup' ? CUP_STEPS : name === 'cat' ? TOUR_STEPS : undefined);
  }, [handlePlayDemo, guidedTour.start]);

  const rocketLoaderRef = useRef<((bytes: Uint8Array | number[], opts?: { load?: boolean; plain?: boolean }) => Promise<unknown>) | null>(null);

  // Reads a .rockets or 3D drawing file's bytes and loads into project.
  useEffect(() => {
    const loadDrawing = async (bytes: Uint8Array | number[], opts: { load?: boolean; plain?: boolean } = {}) => {
      const { importPaperRockets, paperrocketsToProject } = await import('./core/paperrockets/paperrocketsImport');
      const result = await importPaperRockets(bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes));
      (window as any).__ZD_ROCKETS_LAST__ = result;
      if (opts.load && engine) {
        const project = paperrocketsToProject(result);
        await engine.importProjectData(project);
        if (project.layers.length > 0) {
          setLayers(project.layers);
          setActiveLayerId(project.layers[0].id);
        }
        // PaperRockets stage (background, sun, toon, shadows, fog); plain view skips it.
        const { PaperRocketsStage } = await import('./core/paperrockets/paperrocketsStage');
        const w = window as any;
        if (!w.__ZD_ROCKETS_STAGE__ || w.__ZD_ROCKETS_STAGE_ENGINE__ !== engine) {
          w.__ZD_ROCKETS_STAGE__?.clear();
          w.__ZD_ROCKETS_STAGE__ = new PaperRocketsStage(engine);
          w.__ZD_ROCKETS_STAGE_ENGINE__ = engine;
        }
        engine.paperrocketsStage = w.__ZD_ROCKETS_STAGE__;
        if (opts.plain) w.__ZD_ROCKETS_STAGE__.clear();
        else await w.__ZD_ROCKETS_STAGE__.apply(result.file);
        if (!opts.plain) engine.warmLineBatchHitTrees(); // so the first "On model" touch does not freeze
        if (opts.plain) {
          const plain = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, side: THREE.DoubleSide });
          for (let pass = 0; pass < 20; pass++) {
            await new Promise((r) => setTimeout(r, 500));
            let swapped = 0;
            engine.getStrokeMeshGroups().forEach((meshes) => meshes.forEach((m) => {
              if (m.material !== plain) { m.material = plain; m.renderOrder = 10; swapped++; }
            }));
            (engine as any).markDirty?.();
            if (swapped === 0 && pass > 0) break;
          }
        }
      }
      return result.counts;
    };
    (window as any).__ZD_IMPORT_ROCKETS__ = loadDrawing;
    rocketLoaderRef.current = loadDrawing;
  }, [engine]);

  // Projects menu > "Open PaperRockets file": replaces the drawing with the 3D drawing, look, and camera.
  const handleOpenRocketFile = useCallback(async (fileOrSource: File | { url: string; name: string }): Promise<boolean> => {
    try {
      let bytes: Uint8Array;
      let filename: string;
      if (fileOrSource instanceof File) {
        bytes = new Uint8Array(await fileOrSource.arrayBuffer());
        filename = fileOrSource.name;
      } else {
        filename = fileOrSource.name;
        const res = await fetch(fileOrSource.url);
        if (!res.ok) throw new Error(`HTTP ${res.status} fetching drawing sample`);
        bytes = new Uint8Array(await res.arrayBuffer());
      }
      await rocketLoaderRef.current?.(bytes, { load: true });
      // Owner 2026-11-20 ('Yes, remove shapes'): the 3D drawing replaces the whole drawing, so shapes from the
      // drawing before (e.g. a Cylinder) go too; they used to stay in the scene and cost draw calls.
      engine?.restorePrimitives([]);
      const title = ((window as any).__ZD_ROCKETS_LAST__?.file?.title as string | undefined) || filename.replace(/\.(rockets|fea)$/i, '');
      setActiveModelName(title);
      (window as any).__ZD_ROCKETS_STAGE__?.setTitle?.(title); // kept in the saved project, shown again on reopen
      haptics.trigger('success');
      return true;
    } catch (err) {
      console.error('Failed to open drawing file:', err);
      alert('Could not open this 3D drawing file. Check that it is a complete file.');
      return false;
    }
  }, [engine]);

  const handleStopDemo = useCallback(() => {
    if (demoRunnerRef.current) {
      demoRunnerRef.current.stop();
      demoRunnerRef.current = null;
    }
    setActiveDemoScene(null);
    setIsDemoPaused(false);
    restoreAfterDemo(0);
  }, [restoreAfterDemo]);

  const handleTogglePauseDemo = useCallback(() => {
    if (!demoRunnerRef.current) return;
    if (isDemoPaused) {
      demoRunnerRef.current.resume();
      setIsDemoPaused(false);
    } else {
      demoRunnerRef.current.pause();
      setIsDemoPaused(true);
    }
  }, [isDemoPaused]);

  const handleSkipDemoStep = useCallback(() => {
    if (demoRunnerRef.current) {
      demoRunnerRef.current.skip();
    }
  }, []);

  const handleSelectModel = useCallback((modelId: string | null) => {
    setActiveModelId(modelId);
    if (engine) {
      engine.setActiveSelectedModel(modelId);
    }
  }, [engine]);

  const handleSelectLayer = useCallback((layerId: string) => {
    setActiveLayerId(layerId);
    if (engine) {
      engine.setActiveLayer(layerId);
    }
  }, [engine]);

  const handleSetAutoSelect = useCallback((next: boolean) => {
    setAutoSelect(next);
    // Going back to Auto starts from a clean slate: the next tap decides.
    if (next) {
      engine?.setSelectedStrokes([]);
      engine?.setActiveSelectedModel(null);
      setTargetScope('none');
    }
  }, [engine]);

  const handleSetKeepModelsOnGround = useCallback((next: boolean) => {
    setKeepModelsOnGround(next);
    try {
      localStorage.setItem('remix3d.keepModelsOnGround', String(next));
    } catch {}
  }, []);


  const handleSelectTargetScope = useCallback((scope: TransformTargetScope) => {
    setTargetScope(scope);
    // Choosing "3D models" with nothing picked yet picks the last model, so
    // the frame and controller show something to move straight away.
    if (scope === 'model' && engine && !engine.getActiveSelectedModelId() && activeModelId) {
      engine.setActiveSelectedModel(activeModelId);
    }
  }, [engine, activeModelId]);

  const handleEngineReady = useCallback((inst: StudioEngine) => {
    setEngine(inst);
    inst.setSkyPreset('off');
    inst.setTheme(theme);
    inst.setWorkspaceTone(uiTheme);
    inst.setGrid(showGrid);
    inst.setupDefaultDrawingPlane();
    inst.setDrawingCanvasSize(canvasWidth, canvasHeight);
    inst.setDrawingCanvasOpacity(canvasOpacity);
    inst.setDrawingCanvasColor(canvasColor);
    inst.setDrawingPlaneAppearance(canvasAppearance);
    inst.toggleDrawingPlane(true);
    inst.setPostProcessSettings(DEFAULT_POST_SETTINGS);
    setGpuInfo(inst.getGPUInfo());
    setLoadedModels(inst.getLoadedModels());
    inst.onModelsChanged = (models) => {
      setLoadedModels(models);
      if (models.length > 0 && !activeModelId) {
        setActiveModelId(models[0].id);
      }
    };
    inst.onGPUInfoUpdate = (info) => {
      setGpuInfo(info);
    };
    inst.onPathTracingProgress = (info) => {
      setPathTracingProgress(info);
    };
    // FPS and camera pose arrive every frame. They go to the telemetry store, not
    // React state - FpsCounter and any pose consumer subscribe as leaves, so a
    // 60 fps stream never re-renders this component tree.
    inst.onFpsUpdate = (f) => {
      publishFps(f);
    };
    inst.onProjectionChange = (mode) => {
      setProjectionMode(mode);
    };
    inst.onHistoryChange = (u, r) => {
      setCanUndo(u);
      setCanRedo(r);
      if (u && !getHasOnboarded()) {
        setHasOnboarded(true);
      }
    };
    inst.onMetadataUpdate = (meta) => {
      setModelMetadata(meta);
      setActiveModelName(meta.name);
    };
    inst.onViewChange = (pv) => {
      setPerfectView(pv);
    };
    inst.onCameraChange = (sph) => {
      // sph is a pooled object owned by the engine; only its numbers are read.
      publishCameraPose(sph.radius, sph.theta, sph.phi);
    };
    inst.onAutoSaveTrigger = (reason) => {
      triggerAutoSave(reason === 'model_loaded' ? 'model' : 'changes');
    };
    inst.onDNAInjected = (dna: HolisticStrokeDNA) => {
      setActiveDNA(dna);
      setBrushSettings((prev) => ({
        ...prev,
        color: dna.colorHex,
        size: dna.size,
        opacity: dna.opacity,
        roughness: dna.roughness,
        metalness: dna.metalness,
        emissiveIntensity: dna.emissiveIntensity,
        materialType: dna.materialType,
        profile: dna.profile,
        patternType: dna.patternType,
        patternScale: dna.patternScale,
        patternIntensity: dna.patternIntensity,
        shaderEffect: dna.shaderEffect,
      }));
    };
    inst.onShapeSnapped = (result) => {
      const typeLabels: Record<string, string> = {
        line: 'Straight Line',
        circle: 'Perfect Circle',
        ellipse: 'Clean Ellipse',
        arc: 'Circular Arc',
        triangle: 'Triangle',
        rectangle: 'Rectangle',
        polygon: 'Closed Polygon',
      };
      const shapeType = result.detectedShape;
      const label = typeLabels[shapeType] || shapeType;
      setSnappedShapeNotice(`Snapped to ${label} (${Math.round(result.confidence * 100)}% fit)`);
      setTimeout(() => {
        setSnappedShapeNotice((cur) => (cur?.includes(label) ? null : cur));
      }, 2400);
    };
  }, [triggerAutoSave, activeModelId, theme, uiTheme, showGrid, canvasAppearance, canvasColor, canvasHeight, canvasOpacity, canvasWidth]);

  // Watch layer modifications for auto-save
  useEffect(() => {
    if (isInitialMountRef.current) {
      isInitialMountRef.current = false;
      return;
    }
    triggerAutoSave('layers');
  }, [layers, triggerAutoSave]);

  // Theme changes only the app's look; paint, canvas and effects are untouched.
  const handleToggleTheme = () => {
    setTheme(theme === 'light' ? 'dark' : 'light');
  };

  const handleSetTheme = (newTheme: UiTheme) => {
    setTheme(newTheme);
    setThemePicked(true);
    writeThemePicked();
  };

  // Full Project State Save (.remix3d JSON file)
  const handleSaveProject = useCallback(async () => {
    if (!engine) return;
    const projectData = engine.exportProjectData(activeModelName || 'Remix 3D Project', layers);
    const jsonStr = JSON.stringify(projectData, null, 2);
    const filename = `${(projectData.name || 'Remix3D_Project').replace(/\s+/g, '_')}_${Date.now()}.remix3d`;
    await PlatformBridge.saveModelFile(filename, jsonStr, [
      { name: 'Remix 3D Project', extensions: ['remix3d', 'json'] },
    ]);
    PlatformBridge.triggerHaptic('success');
  }, [engine, layers, activeModelName]);

  // Save current project session directly to a folder chosen by the user
  const handleSaveProjectToFolder = useCallback(async (customName?: string): Promise<SaveFolderResult | null> => {
    if (!engine) throw new Error('The drawing is still loading. Please try again.');
    const nameToUse = (typeof customName === 'string' && customName.trim()) ? customName.trim() : (activeModelName || 'Remix 3D Project');
    const projectData = engine.exportProjectData(nameToUse, layers);
    const jsonStr = JSON.stringify(projectData, null, 2);
    const filename = `${(projectData.name || 'Remix3D_Project').replace(/\s+/g, '_')}_${Date.now()}.remix3d`;
    const result = await PlatformBridge.saveFileToChosenFolder(filename, jsonStr, [
      { name: 'Remix 3D Project', extensions: ['remix3d', 'json'] },
      { name: 'All Files', extensions: ['*'] },
    ]);
    if (result?.success) {
      PlatformBridge.triggerHaptic('success');
    }
    return result;
  }, [engine, layers, activeModelName]);

  // Full Project State Load (.remix3d JSON file)
  const handleLoadProject = useCallback((file: File) => {
    if (!engine) return;
    const reader = new FileReader();
    reader.onload = async (e) => {
      try {
        const content = e.target?.result as string;
        const projectData: unknown = JSON.parse(content);
        validateProjectData(projectData);
        await engine.importProjectData(projectData);
        if (projectData.layers && projectData.layers.length > 0) {
          setLayers(projectData.layers);
          setActiveLayerId(projectData.layers[0].id);
        }
        if (projectData.lightingPreset) {
          setLightingPreset(projectData.lightingPreset);
        }
        if (projectData.showGrid !== undefined) {
          setShowGrid(projectData.showGrid);
        }
        if (projectData.showWireframe !== undefined) {
          setShowWireframe(projectData.showWireframe);
        }
        if (projectData.activeModelName || projectData.name) {
          setActiveModelName(projectData.activeModelName || projectData.name);
        }
        if (projectData.activeModelId) {
          setActiveModelId(projectData.activeModelId);
        }
        if (projectData.showPlane !== undefined) {
          setShowPlane(projectData.showPlane);
        }
        haptics.trigger('success');
      } catch (err) {
        console.error('Failed to parse .remix3d project file:', err);
        alert(err instanceof ProjectValidationError ? err.message : 'Could not open this project file. Check that it is a complete .remix3d project.');
      }
    };
    reader.readAsText(file);
  }, [engine]);

  // Save named project session to local IndexedDB storage
  const handleSaveNamedSession = useCallback(async (name: string) => {
    if (!engine) return;
    const projectData = engine.exportProjectData(name, layers);
    let thumbnail: string | undefined;
    try {
      thumbnail = engine.captureSnapshot();
    } catch (_) {}
    const session: SavedProjectSession = {
      id: `session_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      name: name || activeModelName || 'Untitled Session',
      timestamp: Date.now(),
      created: Date.now(),
      thumbnail,
      strokeCount: projectData.strokes?.length || 0,
      layerCount: layers.length,
      activeModelName,
      projectData,
    };
    await saveProjectSession(session);
    haptics.trigger('success');
  }, [engine, layers, activeModelName]);

  const testStateRef = useRef({ layers, activeLayerId, autoSaveStatus });
  testStateRef.current = { layers, activeLayerId, autoSaveStatus };

  // Automated Testing / Robot Tester Hook
  useEffect(() => {
    if (!isDiagnosticsEnabled()) return;
    const testApi = {
      getEngine: () => engine,
      getBrushSettings: () => brushSettingsRef.current,
      setTheme: handleSetTheme,
      setTool,
      setBrushSettings,
      openSheet: (sheet: any) => openSheetId(sheet),
      toggleSheet: (sheet: any) => toggleSheet(sheet),
      openModal: (modalName: string) => {
        switch (modalName) {
          case 'settings': toggleSheet('settings'); break;
          case 'sessions': setIsSessionModalOpen(true); break;
          case 'illumination': setIsIlluminationOpen(true); break;
          case 'models': setIsModelsOpen(true); break;
          case 'importer': setIsModelImporterOpen(true); break;
          case 'colorStudio': setIsColorStudioOpen(true); break;
          case 'renderSettings': openSheetId('settings'); window.dispatchEvent(new Event('zd:settings-picture')); break; // Picture quality is Settings > Picture now
          case 'export': setIsExportOpen(true); break;
          case 'deform':
          case 'curveDecimate': setIsDecimateOpen(true); break;
          case 'bentGuide': setIsBentGuideOpen(true); break;
          case 'scaffolding': setIsScaffoldingOpen(true); break;
          case 'clipboard': setIsClipboardOpen(true); break;
          case 'dna': case 'dna-model': case 'dna-screen': setActiveDNA({
            sourceType: modalName === 'dna-model' ? 'model_mesh' : modalName === 'dna-screen' ? 'pixel_framebuffer' : 'stroke',
            colorHex: '#38bdf8',
            size: 0.04,
            opacity: 1.0,
            roughness: 0.3,
            metalness: 0.2,
            emissiveIntensity: 0.5,
            materialType: 'shaded',
            profile: 'tube',
            patternType: 'none',
            patternScale: 1.0,
            patternIntensity: 1.0,
            shaderEffect: 'none',
            timestamp: Date.now()
          }); break;
        }
      },
      closeAllModals: () => {
        setPendingWorkLoss(null);
        closeSheet();
        setIsSessionModalOpen(false);
        setIsIlluminationOpen(false);
        setIsModelsOpen(false);
        setIsModelImporterOpen(false);
        setIsColorStudioOpen(false);
        setIsExportOpen(false);
        setIsDecimateOpen(false);
        setIsBentGuideOpen(false);
        setIsLiquifyOpen(false);
        setIsScaffoldingOpen(false);
        setActiveDNA(null);
        setIsClipboardOpen(false);
      },
      getActiveGuide: () => activeGuide,
      getTargetScope: () => targetScope,
      getSymmetry: () => symmetryRef.current,
      setTargetScope: (scope: any) => handleSelectTargetScope(scope),
      // Layers, groups and autosave, for the ship-readiness tests.
      getLayers: () => testStateRef.current.layers,
      setLayers: (next: any) => setLayers(next),
      getActiveLayerId: () => testStateRef.current.activeLayerId,
      setActiveLayerId: (id: string) => setActiveLayerId(id),
      getAutoSaveStatus: () => testStateRef.current.autoSaveStatus,
      flushAutoSave: () => flushAutoSave(),
    };
    (window as any).__testApp = testApi;
    return () => {
      if ((window as any).__testApp === testApi) delete (window as any).__testApp;
    };
  }, [engine, handleSetTheme, setTool, setBrushSettings, activeGuide, targetScope, handleSelectTargetScope, flushAutoSave]);

  // 1-Tap Quick Save (Ctrl+S / Top Bar Quick Save button)
  const handleQuickSave = useCallback(async () => {
    if (!engine) return;
    const name = activeModelName ? `${activeModelName} Project` : 'Quick Project';
    await handleSaveNamedSession(name);
    const notice = 'Project saved with full undo history';
    setSnappedShapeNotice(notice);
    setTimeout(() => {
      setSnappedShapeNotice((cur) => (cur === notice ? null : cur));
    }, 2200);
  }, [engine, activeModelName, handleSaveNamedSession]);
  // The placed toolbar's Save brick asks for the same quick save by event.
  useEffect(() => {
    const save = () => { void handleQuickSave(); };
    window.addEventListener('zd:quick-save', save);
    return () => window.removeEventListener('zd:quick-save', save);
  }, [handleQuickSave]);

  const handleBeforeReplace = useCallback((modelName: string, action: () => Promise<void>) => {
    setPendingWorkLoss({
      title: `Replace Scene with "${modelName}"?`,
      description: 'This model will replace everything in your current scene. You can save your project first, or continue without saving.',
      actionLabel: 'Replace Scene',
      action,
    });
  }, []);

  const handleBeforeDestructiveAction = useCallback((title: string, description: string, actionLabel: string, action: () => Promise<void> | void) => {
    setPendingWorkLoss({
      title,
      description,
      actionLabel,
      action,
    });
  }, []);
  const handleClearCanvas = useCallback(() => {
    handleBeforeDestructiveAction(
      'Clear drawing?',
      'This removes every line, model, added shape, layer and sky, and goes back to the starting look.',
      'Clear drawing',
      async () => {
        // Owner 2026-10-22: Clear leaves nothing behind (a sphere used to stay).
        // Owner 2026-10-26: nothing of an opened drawing stays either: its layers and its name go back to the start.
        await engine?.newBlankScene();
        setSymmetry('none'); // the mirror goes off with the drawing (owner 2026-11-01)
        setLayers(DEFAULT_LAYERS.map((layer) => ({ ...layer, strokeIds: [] })));
        setActiveLayerId(DEFAULT_LAYERS[0].id);
        setActiveModelName('Drawing Canvas');
        triggerAutoSave('canvas_cleared');
      }
    );
  }, [engine, handleBeforeDestructiveAction, triggerAutoSave]);

  const handleWorkLossSave = useCallback(async () => {
    if (!pendingWorkLoss) return;
    setWorkLossBusy(true);
    try {
      const defaultName = activeModelName ? `${activeModelName} (Auto-Saved)` : 'Session (Auto-Saved)';
      await handleSaveNamedSession(defaultName);
      const action = pendingWorkLoss.action;
      setPendingWorkLoss(null);
      await action();
    } catch (err) {
      console.error('Failed to save before replacement:', err);
    } finally {
      setWorkLossBusy(false);
    }
  }, [pendingWorkLoss, activeModelName, handleSaveNamedSession]);

  const handleWorkLossReplace = useCallback(async () => {
    if (!pendingWorkLoss) return;
    setWorkLossBusy(true);
    try {
      const action = pendingWorkLoss.action;
      setPendingWorkLoss(null);
      await action();
    } catch (err) {
      console.error('Failed to proceed with replacement:', err);
    } finally {
      setWorkLossBusy(false);
    }
  }, [pendingWorkLoss]);

  const handleWorkLossCancel = useCallback(() => {
    if (workLossBusy) return;
    setPendingWorkLoss(null);
  }, [workLossBusy]);

  // Load named project session from local IndexedDB storage
  const handleLoadNamedSession = useCallback(async (session: SavedProjectSession) => {
    if (!engine || !session?.projectData) return;
    await engine.importProjectData(session.projectData);
    if (session.projectData.layers && session.projectData.layers.length > 0) {
      setLayers(session.projectData.layers);
      setActiveLayerId(session.projectData.layers[0].id);
    }
    if (session.projectData.lightingPreset) {
      setLightingPreset(session.projectData.lightingPreset);
    }
    if (session.projectData.showGrid !== undefined) {
      setShowGrid(session.projectData.showGrid);
    }
    if (session.projectData.showWireframe !== undefined) {
      setShowWireframe(session.projectData.showWireframe);
    }
    if (session.projectData.activeModelName || session.name) {
      setActiveModelName(session.projectData.activeModelName || session.name);
    }
    if (session.projectData.activeModelId) {
      setActiveModelId(session.projectData.activeModelId);
    }
    if (session.projectData.showPlane !== undefined) {
      setShowPlane(session.projectData.showPlane);
    }
    haptics.trigger('success');
  }, [engine]);


  // Sync grid toggle
  const handleToggleGrid = () => {
    const next = !showGrid;
    setShowGrid(next);
    engine?.toggleGrid(next);
  };

  // Sync drawing plane toggle
  const handleTogglePlane = (visible?: boolean) => {
    if (engine) {
      const next = engine.toggleDrawingPlane(typeof visible === 'boolean' ? visible : undefined);
      setShowPlane(next);
    } else {
      setShowPlane((prev) => typeof visible === 'boolean' ? visible : !prev);
    }
  };

  const handleCanvasFormatChange = useCallback((format: CanvasPreset) => {
    setCanvasFormat(format);
    const dimensions = CANVAS_FORMATS[format];
    setCanvasWidth(dimensions.width);
    setCanvasHeight(dimensions.height);
    engine?.setDrawingCanvasSize(dimensions.width, dimensions.height);
  }, [engine]);

  const handleCanvasSizeChange = useCallback((width: number, height: number) => {
    const safeWidth = Math.min(8, Math.max(1, width));
    const safeHeight = Math.min(8, Math.max(1, height));
    setCanvasFormat('custom');
    setCanvasWidth(safeWidth);
    setCanvasHeight(safeHeight);
    engine?.setDrawingCanvasSize(safeWidth, safeHeight);
  }, [engine]);

  const handleCanvasTransparencyChange = useCallback((transparency: number) => {
    const nextTransparency = Math.min(100, Math.max(0, transparency));
    const opacity = 1 - nextTransparency / 100;
    setCanvasOpacity(opacity);
    engine?.setDrawingCanvasOpacity(opacity);
  }, [engine]);

  const handleCanvasColorChange = useCallback((color: string) => {
    setCanvasColor(color);
    engine?.setDrawingCanvasColor(color);
  }, [engine]);

  const handleCanvasAppearanceChange = useCallback((appearance: 'grid' | 'paper') => {
    setCanvasAppearance(appearance);
    engine?.setDrawingPlaneAppearance(appearance);
  }, [engine]);

  // Cycle lighting presets
  const handleCycleLighting = () => {
    const presets: LightingPreset[] = ['studio', 'daylight', 'neon', 'sunset', 'clay_neutral'];
    const idx = presets.indexOf(lightingPreset);
    const next = presets[(idx + 1) % presets.length];
    setLightingPreset(next);
    engine?.setLightingPreset(next);
  };

  const handleResetCamera = () => {
    engine?.snapToView('isometric');
  };

  const handleUndo = useCallback(() => {
    engine?.undo();
  }, [engine]);

  const handleRedo = useCallback(() => {
    engine?.redo(layers);
  }, [engine, layers]);

  const [clipboardCount, setClipboardCount] = useState(0);

  const handleCopyStrokes = useCallback(() => {
    if (!engine) return;
    const count = engine.copyStrokes(activeLayerId);
    setClipboardCount(count);
    triggerAutoSave('curves_copied');
  }, [engine, activeLayerId, triggerAutoSave]);

  const handlePasteStrokes = useCallback(() => {
    if (!engine) return;
    const pasted = engine.pasteStrokes(activeLayerId);
    if (pasted > 0) {
      triggerAutoSave('curves_pasted');
    }
  }, [engine, activeLayerId, triggerAutoSave]);

  const handleClearLayerStrokes = useCallback(
    (layerId: string) => {
      engine?.deleteLayerStrokes(layerId);
    },
    [engine]
  );

  const handleMergeLayerDown = useCallback(
    (topLayerId: string) => {
      const topIdx = layers.findIndex((l) => l.id === topLayerId);
      if (topIdx < 0 || topIdx >= layers.length - 1) return;
      const bottomLayer = layers[topIdx + 1];
      const topLayer = layers[topIdx];

      engine?.mergeLayerDown(topLayer.id, bottomLayer.id, topLayer.opacity, topLayer.blendMode || 'normal');

      // Remove merged top layer from state
      setLayers((prev) => prev.filter((l) => l.id !== topLayerId));

      if (activeLayerId === topLayerId) {
        setActiveLayerId(bottomLayer.id);
      }
    },
    [engine, layers, activeLayerId]
  );

  // A group is a folder: lines are never drawn onto it. When a group (or a layer that no longer
  // exists) is active, drawing moves to a real layer: the group's first layer, or a new one inside it.
  useEffect(() => {
    const active = layers.find((l) => l.id === activeLayerId);
    if (active && active.type !== 'group') return;
    if (!active) {
      const fallback = layers.find((l) => l.type !== 'group');
      if (fallback) setActiveLayerId(fallback.id);
      return;
    }
    const isInside = (l: Layer) => {
      const seen = new Set<string>();
      for (let p = l.parentId; p && !seen.has(p); p = layers.find((x) => x.id === p)?.parentId) {
        if (p === active.id) return true;
        seen.add(p);
      }
      return false;
    };
    const child = layers.find((l) => l.type !== 'group' && isInside(l));
    if (child) {
      setActiveLayerId(child.id);
      return;
    }
    const newId = 'layer_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    setLayers((prev) => {
      const at = prev.findIndex((l) => l.id === active.id);
      const layer: Layer = {
        id: newId,
        name: `Layer ${prev.filter((l) => l.type !== 'group').length + 1}`,
        type: 'layer',
        visible: true,
        locked: false,
        opacity: 1,
        blendMode: 'normal',
        strokeIds: [],
        parentId: active.id,
      };
      const next = [...prev];
      next.splice(at + 1, 0, layer);
      return next;
    });
    setActiveLayerId(newId);
  }, [layers, activeLayerId]);

  // Sync layers state (opacities, visibility, GPU blend modes) to engine
  useEffect(() => {
    if (!engine) return;
    engine.syncLayers(layers);
    const active = layers.find((l) => l.id === activeLayerId);
    if (active && active.type !== 'group') {
      engine.setActiveLayer(activeLayerId, active.opacity);
    }
  }, [engine, layers, activeLayerId]);

  // Global Drag & Drop for 3D Models
  useEffect(() => {
    const handleDragOver = (e: DragEvent) => {
      e.preventDefault();
      setWindowDragOver(true);
    };

    const handleDragLeave = (e: DragEvent) => {
      // Check if left window
      if (e.clientX <= 0 || e.clientY <= 0 || e.clientX >= window.innerWidth || e.clientY >= window.innerHeight) {
        setWindowDragOver(false);
      }
    };

    const handleDrop = async (e: DragEvent) => {
      e.preventDefault();
      setWindowDragOver(false);
      if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length > 0) {
        const file = e.dataTransfer.files[0];
        if (file && engine) {
          try {
            const buffer = await file.arrayBuffer();
            // Dropping a file adds it to the scene; it never wipes the drawing without asking
            await engine.loadGLTF(buffer, file.name, undefined, 'add');
            setActiveModelName(file.name);
          } catch (err) {
            console.warn('Failed to load dropped 3D file directly:', err);
          }
        }
      }
    };

    window.addEventListener('dragover', handleDragOver);
    window.addEventListener('dragleave', handleDragLeave);
    window.addEventListener('drop', handleDrop);

    return () => {
      window.removeEventListener('dragover', handleDragOver);
      window.removeEventListener('dragleave', handleDragLeave);
      window.removeEventListener('drop', handleDrop);
    };
  }, [engine]);

  // Studio Lights opens from its own bar button (owner 2026-11-15), so the bars stay up while it is open.
  const isToolbarHidingModal =
    isModelImporterOpen ||
    isModelsOpen ||
    isSessionModalOpen ||
    isExportOpen ||
    isBentGuideOpen ||
    isDecimateOpen ||
    isClipboardOpen ||
    isScaffoldingOpen ||
    isLiquifyOpen;
  const isNonColorModalActive = isIlluminationOpen || isToolbarHidingModal;

  // A color editor may block drawing without removing the workspace tools.
  const isAnyModalActive = isNonColorModalActive ||
    (isColorStudioOpen && !colorStudioAllowsWorkspaceInteraction);

  // Global Keyboard Shortcuts (Ctrl+Z, Ctrl+Y, Ctrl+S, brush size, tools)
  const canvasShortcutsEnabled = !isAnyModalActive && !startupChoice &&
    !pendingWorkLoss && !numpadTarget && !activeDemoScene;
  useAppShortcuts({
    enabled: canvasShortcutsEnabled,
    handleUndo,
    handleRedo,
    handleCopyStrokes,
    handlePasteStrokes,
    handleQuickSave,
    setTool,
    setBrushSettings,
  });

  // A panel that tucks the navigator away offers a View controls button instead.
  const tactileOn = useTactileGizmoOn();
  const sheetTurning = useSheetTurning();
  const sheetChanging = useSheetChange() !== null;
  const spatialOn = useSpatialGizmoOn();
  const dotChoice = useDotChoice();
  // Menus from the right toolbar would sit over the gizmo, so it hides while one is open (owner 2026-10-30, Codex F06).
  const rightMenuOpen = useRightMenuOpen();
  // Select and Liquify stay open while you work on the canvas, and picked things need the gizmo to move, so they keep it.
  // View keeps it too (owner 2026-10-31, "show live"): picking Puck / Crown / Collar / Spatial there shows that navigator straight away.
  // Owner 2026-11-01: the Puck, Collar and Spatial gizmos stay hidden until something is picked (the Crown does the same itself).
  const gizmoPicked = useGizmoPicked(engine, (sheetTurning ? 'sheet' : targetScope) as TransformTargetScope);
  // Owner 2026-11-03 (menu overhaul, Select book): the gizmo hides while the Select menu is open.
  const gizmoCovered = Boolean(isAnyModalActive) || (rightMenuOpen && openSheet !== 'view' && !(openSheet === 'deform' && isLiquifyOpen));
  const navigatorWanted = gizmoMode !== 'Hidden' && activeController !== 'hidden' && showStudioNavigator && !isAnyModalActive && !tactileOn && !spatialOn && dotChoice === 'off';
  useEffect(() => {
    setNavigatorCoveredByPanel(panelCoversNavigator && navigatorWanted);
  }, [panelCoversNavigator, navigatorWanted]);

  return (
    <DeviceSimulatorFrame>
      <div
        className="paperrocket-ui relative w-full h-full overflow-hidden select-none"
        data-ui-theme={uiTheme}
      >
      {/* Main 3D Viewport */}
      <Viewport
        keyboardEnabled={canvasShortcutsEnabled}
        tool={tool}
        selectionMode={selectionMode}
        targetScope={targetScope}
        onSelectTargetScope={handleSelectTargetScope}
        autoSelect={autoSelect}
        onSetAutoSelect={handleSetAutoSelect}
        keepModelsOnGround={keepModelsOnGround}
        onSelectLayer={handleSelectLayer}
        onSelectModel={handleSelectModel}
        transformMode={navigatorTransformMode}
        showSelectionFrame={
          navigatorTransformMode !== 'look' &&
          gizmoMode !== 'Hidden' &&
          activeController !== 'hidden' &&
          showStudioNavigator
        }
        onSelectTool={handleSetTool}
        brushSettings={brushSettings}
        onUpdateBrushSettings={(newSettings) =>
          setBrushSettings((prev) => ({ ...prev, ...newSettings }))
        }
        activeLayer={activeLayer}
        layers={layers}
        symmetry={symmetry}
        onSelectSymmetry={setSymmetry}
        lightingPreset={lightingPreset}
        showWireframe={showWireframe}
        showGrid={showGrid}
        onEngineReady={handleEngineReady}
        onColorPick={(hex) => {
          setBrushSettings((prev) => ({
            ...prev,
            color: hex,
            solidColor: hex,
            materialType: 'shadeless',
            shaderEffect: undefined,
            customShader: undefined,
            matcapUrl: undefined,
            previewUrl: undefined,
            matcapTexture: undefined,
            activeLookName: 'Flat Paint',
          }));
          handleSetTool('brush');
        }}
        onUndo={handleUndo}
        onRedo={handleRedo}
        canUndo={canUndo}
        canRedo={canRedo}
        cameraInteracting={cameraInteracting}
        setCameraInteracting={setCameraInteracting}
        fingerPenMode={fingerPenMode}
        onToggleFingerPenMode={setFingerPenMode}
        liquifySettings={liquifySettings}
        onOpenColorPanel={() => setIsColorStudioOpen(true)}
        disableContextMenu={disableContextMenu}
        onToggleDisableContextMenu={handleToggleDisableContextMenu}
        theme={theme}
        onStylusDetected={setIsStylusDetected}
        onOpenNumpad={openNumpadFrom}
      />

      {/* Top Strip (Studio Workspace Surface) */}
      <StudioTopStrip
        engine={engine}
        targetScope={targetScope}
        onOpenTour={() => void tourGuide.openTour()}
        projectName={activeModelName}
        autoSaveStatus={autoSaveStatus}
        lastSavedTime={lastSavedTime}
        onRetrySave={triggerAutoSave}
        onUndo={handleUndo}
        onRedo={handleRedo}
        canUndo={canUndo}
        canRedo={canRedo}
        theme={theme}
        onOpenIllumination={() => setIsIlluminationOpen(true)}
        onOpenSessions={() => setIsSessionModalOpen(true)}
        onSaveProject={triggerAutoSave}
        onOpenExport={() => setIsExportOpen(true)}
        onToggleTheme={handleToggleTheme}
        showGrid={showGrid}
        onToggleGrid={handleToggleGrid}
        showPlane={showPlane}
        onTogglePlane={handleTogglePlane}
        navigatorStyle={navigatorStyle}
        onNavigatorStyleChange={handleNavigatorStyleChange}
        isGizmoActive={gizmoMode !== 'Hidden' && activeController !== 'hidden' && showStudioNavigator}
        onToggleGizmo={handleToggleGizmo}
        onMoreOpenChange={setIsMoreMenuOpen}
        canvasFormat={canvasFormat}
        onCanvasFormatChange={handleCanvasFormatChange}
        canvasWidth={canvasWidth}
        canvasHeight={canvasHeight}
        onCanvasSizeChange={handleCanvasSizeChange}
        canvasTransparency={Math.round((1 - canvasOpacity) * 100)}
        canvasAppearance={canvasAppearance}
        onCanvasAppearanceChange={handleCanvasAppearanceChange}
        onCanvasTransparencyChange={handleCanvasTransparencyChange}
        canvasColor={canvasColor}
        onCanvasColorChange={handleCanvasColorChange}
        onClearCanvas={handleClearCanvas}
        isStylusDetected={isStylusDetected}
      />

      {/* Developer & Test Panel (Exclusively rendered when native debug is authorized) */}
      {typeof __IS_DEBUG_BUILD__ !== 'undefined' && __IS_DEBUG_BUILD__ && debugAuthorized && DebugTestPanel && (
        <Suspense fallback={null}>
          <DebugTestPanel
            open={isDebugPanelOpen}
            onClose={() => setIsDebugPanelOpen(false)}
            engine={engine}
            theme={theme}
            onToggleTheme={handleToggleTheme}
            lastAutoSaveTime={lastSavedTime}
            lastAutoSaveResult={autoSaveStatus}
            currentTool={tool}
          />
        </Suspense>
      )}

      {/* Omnipresent Safety & Recovery Anchor: "Lost? Tap to return to artwork" */}
      <CameraRecoveryPill engine={engine} theme={theme} />
      {!tactileOn && !spatialOn && <ResetViewButton engine={engine} />}

      {/* Shared 3D Model Importer */}
      <DeferredPanel active={isModelImporterOpen}>
        <StudioImporter
          isOpen={isModelImporterOpen}
          engine={engine}
          onClose={() => setIsModelImporterOpen(false)}
          onSaved={(n) => setActiveModelName(n)}
          theme={theme}
          onBeforeReplace={handleBeforeReplace}
        />
      </DeferredPanel>

      {/* Studio Workspace Shell */}
      {(() => {
        return null;
      })()}
      <ProShell
        isModalActive={Boolean(isToolbarHidingModal)}
        theme={theme}
        darkLook={themePicked && uiTheme === 'dark' && !customBg}
        engine={engine}
        tool={tool}
        setTool={handleSetTool}
        onUndo={handleUndo}
        onRedo={handleRedo}
        canUndo={canUndo}
        canRedo={canRedo}
        fingerDraw={fingerPenMode}
        onToggleFingerDraw={setFingerPenMode}
        isStylusDetected={isStylusDetected}
        isColorStudioOpen={isColorStudioOpen}
        brushSettings={brushSettings}
            setBrushSettings={setBrushSettings}
            isGizmoActive={gizmoMode !== 'Hidden' && activeController !== 'hidden' && showStudioNavigator}
            onToggleGizmo={handleToggleGizmo}
            targetScope={targetScope}
            onSelectTargetScope={handleSelectTargetScope}
            autoSelect={autoSelect}
            onSetAutoSelect={handleSetAutoSelect}
            keepModelsOnGround={keepModelsOnGround}
            onSetKeepModelsOnGround={handleSetKeepModelsOnGround}
            selectionMode={selectionMode}
            onSelectSelectionMode={setSelectionMode}
            transformMode={navigatorTransformMode}
            onSelectTransformMode={setNavigatorTransformMode}
            activeGuide={activeGuide}
            onOpenColorStudio={() => {
              closeSheet();
              setIsColorStudioOpen(true);
            }}
            activeModelName={activeModelName}
            modelDisplayMode={modelDisplayMode}
            onSetModelDisplayMode={(mode) => {
              setModelDisplayMode(mode);
              engine?.setModelDisplayMode(mode);
            }}
            onOpenModelLibrary={() => {
              closeSheet();
              setIsModelsOpen(true);
            }}
            onOpenImporter={() => {
              closeSheet();
              setIsModelImporterOpen(true);
            }}
            liquifySettings={liquifySettings}
            setLiquifySettings={setLiquifySettings}
            isLiquifyOpen={isLiquifyOpen}
            onOpenLiquify={() => {
              handleSetTool('liquify');
              setIsLiquifyOpen(true);
              engine?.startLiquifySession();
            }}
            isCompareActive={isCompareActive}
            onToggleCompare={(active) => {
              setIsCompareActive(active);
              engine?.setLiquifyCompare(active);
            }}
            onApplyLiquify={() => finishLiquify(true)}
            onCancelLiquify={() => finishLiquify(false)}
            onSelectSymmetry={setSymmetry}
            onOpenBentGuide={() => {
              closeSheet();
              setIsBentGuideOpen(true);
            }}
            onOpenScaffolding={() => {
              closeSheet();
              setIsScaffoldingOpen(true);
            }}
            onOpenClipboard={() => {
              closeSheet();
              setIsClipboardOpen(true);
            }}
            onOpenDecimate={() => {
              closeSheet();
              setIsDecimateOpen(true);
            }}
            layers={layers}
            setLayers={setLayers}
            activeLayerId={activeLayerId}
            setActiveLayerId={setActiveLayerId}
            onClearLayerStrokes={handleClearLayerStrokes}
            onMergeLayerDown={handleMergeLayerDown}
            onBeforeDestructiveAction={handleBeforeDestructiveAction}
            onOpenIllumination={() => {
              closeSheet();
              setIsIlluminationOpen(true);
            }}
            isIlluminationOpen={isIlluminationOpen}
            onOpenNumpad={openNumpadFrom}
            showPlane={showPlane}
            onTogglePlane={handleTogglePlane}
            referenceImages={referenceImages}
            setReferenceImages={setReferenceImages}
            showGrid={showGrid}
            onToggleGrid={handleToggleGrid}
            canvasColor={canvasColor}
            onCanvasColorChange={handleCanvasColorChange}
            canvasFormat={canvasFormat}
            onCanvasFormatChange={handleCanvasFormatChange}
            canvasOpacity={canvasOpacity}
            onCanvasTransparencyChange={handleCanvasTransparencyChange}
            canvasAppearance={canvasAppearance}
            onCanvasAppearanceChange={handleCanvasAppearanceChange}
            canvasWidth={canvasWidth}
            canvasHeight={canvasHeight}
            onCanvasSizeChange={handleCanvasSizeChange}
          />

      {/* First-Stroke Teaching Hint (Non-modal, non-blocking) */}
      <FirstStrokeHint
        brushSettings={brushSettings}
        activeGuide={activeGuide}
        theme={theme}
        hidden={Boolean(isAnyModalActive || openSheet !== null || activeDemoScene !== null)}
      />

      {/* FPS & Input Lag Diagnostics Counter */}
      {showPerformanceStats && (
        <FpsCounter uiScale={uiScale} />
      )}

      {/* Dynamic Screen Center Crosshair Reticle */}
      <ScreenCenterCrosshair
        active={crosshairActive}
        mode="3d"
        actionLabel={crosshairAction}
        valueLabel={crosshairValue}
      />


      {/* Owner 2026-10-20: the Navigator dot menu is gone; the Tactile gizmo is always the gizmo. Lights live in Look > Studio Lights.
          The Paper Rockets tools (src/components/PaperRockets) are kept on disk but no longer mounted. */}
        {/* Turn in the sheet bar points the joystick at the drawing sheet. */}
        {/* REDO_PLAN step 5: when something is picked (strokes, model, sheet) the small arrows tool takes over; the joystick stays for the whole drawing. The arrows' lean ring is the stand-in for sheet tilt until the owner picks a tilt control. */}
        <TactileGizmoHost targetScope={sheetTurning ? 'sheet' : targetScope} onUndo={handleUndo} onRedo={handleRedo} engine={engine} hidden={gizmoCovered || dotChoice !== 'off' || sheetTurning || targetScope === 'selected_strokes' || targetScope === 'model' || targetScope === 'sheet'} />
        <SelectArrowsHost targetScope={sheetTurning ? 'sheet' : targetScope} engine={engine} hidden={gizmoCovered || dotChoice !== 'off'} />
        {dotChoice === 'puck' && <PuckGizmoHost engine={engine} targetScope={sheetTurning ? 'sheet' : targetScope} hidden={gizmoCovered || gizmoMode === 'Hidden' || activeController === 'hidden' || !showStudioNavigator || !gizmoPicked} />}
        {/* Owner 2026-11-26: Dial 4, 6 or 7 is the gizmo (View > Navigator); the "3D navigator" switch shows and hides it. */}
        {isDialChoice(dotChoice) && <DialGizmoHost engine={engine} variant={dotChoice} theme={theme} targetScope={sheetTurning ? 'sheet' : targetScope} hidden={gizmoCovered || sheetChanging || gizmoMode === 'Hidden' || activeController === 'hidden' || !showStudioNavigator} />}
        {/* Owner 2026-11-30: double tap a sheet for its change marks; whatever is picked shows its height on the ground. */}
        <SheetChangeMarks engine={engine} />
        {/* Owner 2026-10-30: the old Joystick navigator (collar layout) is a choice again (Project menu > View > Navigator). */}
        {dotChoice === 'collar' && engine && !gizmoCovered && gizmoPicked && (
          <JoystickNavigator
            engine={engine}
            theme={theme}
            layout="collar"
            targetScope={sheetTurning ? 'sheet' : targetScope}
            onSelectTargetScope={handleSelectTargetScope}
            layers={layers}
            activeLayerId={activeLayerId}
            onSelectLayer={setActiveLayerId}
          />
        )}
        {(dotChoice === 'multi' || dotChoice === 'collar' || dotChoice === 'spatial') && (
          <GizmoOptionsHost engine={engine} targetScope={sheetTurning ? 'sheet' : targetScope} kind={dotChoice === 'multi' ? 'crown' : dotChoice} hidden={gizmoCovered || (dotChoice !== 'multi' && !gizmoPicked)} />
        )}
        {((spatialOn && dotChoice === 'off') || dotChoice === 'spatial') && (
          <SpatialGizmoHost
            engine={engine}
            targetScope={targetScope}
            hidden={gizmoCovered || !gizmoPicked}
            onUndo={handleUndo}
            onRedo={handleRedo}
          />
        )}


      {/* 3D Guide On-Canvas HUD Control Bar */}
      <GuideControlBar
        activeGuide={activeGuide}
        engine={engine}
        targetScope={targetScope}
        onSelectTargetScope={handleSelectTargetScope}
        isGizmoActive={gizmoMode !== 'Hidden' && activeController !== 'hidden' && showStudioNavigator}
        onToggleGizmo={handleToggleGizmo}
        onOpenBentGuide={() => setIsBentGuideOpen(true)}
        onOpenScaffolding={() => setIsScaffoldingOpen(true)}
        setTool={handleSetTool}
        onGuideDone={() => {
          // Owner 2026-10-31: no extra toast; the "Drawing on ..." pill already says it and the toast sat on top of it.
        }}
        theme={theme}
      />

      {/* All Deferred Modals & Overlays Host */}
      <AppModalHost
        engine={engine}
        theme={theme}
        postSettings={postSettings}
        setPostSettings={setPostSettings}
        gpuInfo={gpuInfo}
        pathTracingProgress={pathTracingProgress}
        isModelsOpen={isModelsOpen}
        setIsModelsOpen={setIsModelsOpen}
        activeModelName={activeModelName}
        handleBeforeReplace={handleBeforeReplace}
        isExportOpen={isExportOpen}
        setIsExportOpen={setIsExportOpen}
        isSessionModalOpen={isSessionModalOpen}
        setIsSessionModalOpen={setIsSessionModalOpen}
        handleSaveNamedSession={handleSaveNamedSession}
        handleLoadNamedSession={handleLoadNamedSession}
        handleSaveProjectToFolder={handleSaveProjectToFolder}
        handleSaveProject={handleSaveProject}
        handleLoadProject={handleLoadProject}
        handleOpenRocketFile={handleOpenRocketFile}
        isIlluminationOpen={isIlluminationOpen}
        setIsIlluminationOpen={setIsIlluminationOpen}
        isDecimateOpen={isDecimateOpen}
        setIsDecimateOpen={setIsDecimateOpen}
        isBentGuideOpen={isBentGuideOpen}
        setIsBentGuideOpen={setIsBentGuideOpen}
        isScaffoldingOpen={isScaffoldingOpen}
        setIsScaffoldingOpen={setIsScaffoldingOpen}
        isClipboardOpen={isClipboardOpen}
        setIsClipboardOpen={setIsClipboardOpen}
        referenceImages={referenceImages}
        setReferenceImages={setReferenceImages}
        setSymmetry={setSymmetry}
        isColorStudioOpen={isColorStudioOpen}
        setIsColorStudioOpen={setIsColorStudioOpen}
        pickedLines={engine && (tool === 'select' || tool === 'pointer') ? engine.getSelectedStrokeIds().length : 0}
        onColorStudioInteractionModeChange={setColorStudioAllowsWorkspaceInteraction}
        brushSettings={brushSettings}
        setBrushSettings={setBrushSettings}
        setTool={handleSetTool}
        activeDNA={activeDNA}
        setActiveDNA={setActiveDNA}
        onOpenNumpad={openNumpadFrom}
        snappedShapeNotice={snappedShapeNotice}
        windowDragOver={windowDragOver}
      />

      {/* Consolidated Shared Settings Sheet (Preferences) */}
      <StudioSettingsSheet
        theme={theme}
        keepModelsOnGround={keepModelsOnGround}
        onSetKeepModelsOnGround={handleSetKeepModelsOnGround}
        skyCoversTheme={Boolean(engine && engine.getSkySavedState().preset !== 'off')}
        onOpenProjects={() => { closeSheet(); setIsSessionModalOpen(true); }}
        uiTheme={uiTheme}
        onSetTheme={handleSetTheme}
        isStylusDetected={isStylusDetected}
        uiScale={uiScale}
        fingerDraw={fingerPenMode}
        onToggleFingerDraw={setFingerPenMode}
        disableContextMenu={disableContextMenu}
        onToggleDisableContextMenu={handleToggleDisableContextMenu}
        soundEnabled={isSoundEnabled}
        onToggleSound={handleToggleSound}
        isStoragePersistent={isStoragePersistent}
        onRequestStoragePermission={handleRequestStoragePermission}
        storageEstimate={storageEstimate}
        autoSaveMeta={autoSaveMeta}
        onRestoreAutoSave={handleRestoreAutoSave}
        recoveryCopies={recoveryCopies}
        onRecoverCopy={handleRecoverCopy}
        showStats={showPerformanceStats}
        onToggleStats={toggleFpsCounter}
        onOpenTour={() => void tourGuide.openTour()}
        postSettings={postSettings}
        setPostSettings={setPostSettings}
        onRecalculateNormals={() => engine?.recalculateMeshNormals()}
        pathTracingProgress={pathTracingProgress}
      />

      <PaperRocketsHost engine={engine} hidden={Boolean(isAnyModalActive)} symmetry={symmetry} onSelectSymmetry={setSymmetry} />
      <BrushDebugHost engine={engine} brushSettings={brushSettings} layerId={activeLayerId} />

      <StudioToolsHost engine={engine} startColour={typeof brushSettings.color === 'string' && brushSettings.color.startsWith('#') && brushSettings.color.length === 7 ? brushSettings.color : undefined} />

      {/* The single shared home for occasional tools. */}
      <MoreToolsPanel
        hasLines={openSheet === 'moretools' && (engine?.getStrokeCount?.() ?? 0) > 0}
        onOpenScaffolding={() => setIsScaffoldingOpen(true)}
        onOpenBentGuide={() => setIsBentGuideOpen(true)}
        onOpenLiquify={() => {
          handleSetTool('liquify');
          setIsLiquifyOpen(true);
          engine?.startLiquifySession();
        }}
        onOpenClipboard={() => setIsClipboardOpen(true)}
        onOpenIllumination={() => setIsIlluminationOpen(true)}
        onOpenTour={() => void tourGuide.openTour()}
        onOpenKeypad={() => {
          void resolveKeypadTarget(() => ({
            id: 'brush-size',
            title: 'Brush size',
            value: displayBrushSize(brushSettings),
            min: 1,
            max: 100,
            step: 1,
            unit: '',
            onConfirm: (value) => setBrushSettings((prev) => ({ ...prev, size: worldSizeFromDisplay(value, prev) })),
          })).then(setNumpadTarget);
        }}
        onOpenSmoothLines={() => setIsDecimateOpen(true)}
      />
      <ShortcutsPanel />
      <HelpPanel />

      {/* Plain-language stroke assistance: predictive cleanup, ruler, and smoothing. */}
      <ShapesSheet brushSettings={brushSettings} setBrushSettings={setBrushSettings} theme={theme} />

      {/* Auto-Save Status Notification Toast */}
      <AutoSaveToast
        status={autoSaveStatus}
        lastSaved={lastSavedTime}
        isPersistent={isStoragePersistent}
        theme={theme}
      />

      {/* Work-Loss Decision Modal (Save & Replace / Replace / Cancel) */}
      {pendingWorkLoss && (
        <WorkLossDecisionSheet
          isOpen={Boolean(pendingWorkLoss)}
          title={pendingWorkLoss.title}
          description={pendingWorkLoss.description}
          actionLabel={pendingWorkLoss.actionLabel}
          theme={theme}
          busy={workLossBusy}
          onSave={handleWorkLossSave}
          onReplace={handleWorkLossReplace}
          onCancel={handleWorkLossCancel}
          hideSaveOption={pendingWorkLoss.actionLabel === 'Clear Canvas'}
        />
      )}

      {/* Precision On-Screen Numeric Keypad Modal */}
      <NumpadModal
        target={numpadTarget}
        onClose={() => setNumpadTarget(null)}
      />

      {/* Interactive AI Demonstration System Components */}
      <VisualPointer state={pointerVisualState} deviceTarget={demoTargetDevice} />

      {activeDemoScene && (
        <DemoFloatingBar
          title={activeDemoScene.title}
          stepText={`Step ${demoStepInfo.step} of ${demoStepInfo.total}`}
          isPaused={isDemoPaused}
          onTogglePause={handleTogglePauseDemo}
          onSkip={handleSkipDemoStep}
          onStop={handleStopDemo}
          isFullscreen={isFullscreen}
          onToggleFullscreen={toggleFullscreen}
        />
      )}

      <ReplayHost engine={engine} />
      <SavedViewsHost engine={engine} />
      <GestureGuideHost />
      <ShotPlayerHost engine={engine} />

      {guidedTour.active && (
        <GuidedTourOverlay
          caption={guidedTour.caption}
          spot={guidedTour.spot}
          pointer={guidedTour.pointer}
          step={guidedTour.step}
          total={guidedTour.total}
          finishing={guidedTour.finishing}
          onSkip={guidedTour.skip}
          onStop={guidedTour.stop}
        />
      )}
      <TourGuideOverlay t={tourGuide} />


      </div>
    </DeviceSimulatorFrame>
  );
}

export default App;
