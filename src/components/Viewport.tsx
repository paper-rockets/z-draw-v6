import React, { useEffect, useRef, useState, useCallback } from 'react';
import {
  BrushSettings,
  Layer,
  ModelMetadata,
  SymmetryMode,
  ToolType,
  LightingPreset,
  LiquifySettings,
  NumpadTarget,
  TransformTargetScope,
} from '../types';
import { StudioEngine } from '../core/studioEngine';
import { applyMirrorAxis, currentMirrorAxis, type MirrorAxis } from './pro/mirrorAxis';
import { createSheetGestures } from '../shell/sheetGestures';
import type * as THREE from 'three';
import { closeSheetChange, getSheetChange, openSheetChange } from '../shell/sheetChangeStore';
import { hitSheet, startSheetDrag, type SheetDrag } from '../shell/sheetChange';
import { showSheetChangeTip } from '../shell/SheetChangeMarks';
import { acrossFromFinger } from '../shell/angleSpot';
import { syncWorldAxes } from '../core/worldAxes';
import { pinOrbitPoint, readPinSetting, syncShowOrbit, ORBIT_SETTINGS_EVENT } from './gestures/orbitPin';
import { createDoubleTapView } from './gestures/doubleTapView';
import { PenTail, PEN_PREDICTION_EVENT, readPenPrediction } from './penTail';
import { SelectionActionBar, SelectionInfo } from './pro/SelectionActionBar';
import { openMoreTools, openSheetId, getOpenSheet, closeSheet } from './studio/panelStore';
import { requestStampStart, startStamp } from './gestures/stampTool';
import { SelectionFrame } from './pro/SelectionFrame';
import { RotateCw, Maximize2, Compass, Eye, ShieldAlert, Cpu, Hand, ZoomIn, ZoomOut, Move, Touchpad, Box, Camera } from 'lucide-react';
import { Paintbrush, PenTool, Layers, Pipette, Trash2 } from '../icons/approvedIcons';
import { LIGHT_PICKED_EVENT } from './pro/LightEditorBookPanel';
import { updateSheetPen } from '../core/sheetDots';

// Pen held on the glass this long, moving no more than this, opens the Brush size popup.
const PEN_HOLD_MS = 500;
const PEN_HOLD_SLOP_PX = 8;
// One finger held still on the view (not drawing) pins the turn point there.
const FINGER_HOLD_MS = 600;
const FINGER_HOLD_SLOP_PX = 8;

interface ViewportProps {
  keyboardEnabled?: boolean;
  tool: ToolType;
  onSelectTool?: (tool: ToolType) => void;
  brushSettings: BrushSettings;
  onUpdateBrushSettings?: (settings: Partial<BrushSettings>) => void;
  activeLayer: Layer;
  layers: Layer[];
  symmetry: SymmetryMode;
  onSelectSymmetry?: (sym: SymmetryMode) => void;
  lightingPreset: LightingPreset;
  showWireframe: boolean;
  showGrid: boolean;
  onEngineReady: (engine: StudioEngine) => void;
  onColorPick?: (hex: string) => void;
  onUndo?: () => void;
  onRedo?: () => void;
  canUndo?: boolean;
  canRedo?: boolean;
  cameraInteracting: boolean;
  setCameraInteracting: (val: boolean) => void;
  fingerPenMode?: boolean;
  onToggleFingerPenMode?: (enabled: boolean) => void;
  liquifySettings?: LiquifySettings;
  onOpenColorPanel?: () => void;
  onOpenNumpad?: (target: NumpadTarget) => void;
  disableContextMenu?: boolean;
  onToggleDisableContextMenu?: () => void;
  theme?: 'light' | 'dark';
  onStylusDetected?: (detected: boolean) => void;
  selectionMode?: 'pointer' | 'lasso' | 'unpick';
  targetScope?: TransformTargetScope;
  onSelectTargetScope?: (scope: TransformTargetScope) => void;
  onSelectLayer?: (layerId: string) => void;
  onSelectModel?: (modelId: string | null) => void;
  /** What a one-finger or mouse drag on the selection does. */
  transformMode?: 'move' | 'rotate' | 'look' | 'scale';
  /** Auto select: a tap decides for itself what it picked, and a tap on nothing lets go. */
  autoSelect?: boolean;
  onSetAutoSelect?: (next:boolean)=>void;
  /** Keeps a model that was dragged downwards sitting on the ground instead of sinking in. */
  keepModelsOnGround?: boolean;
  /** Shows the selection frame outside the Select tool, e.g. while the controller is in Move. */
  showSelectionFrame?: boolean;
}

/** One pointer gesture of the Select tool, from press to release. */
type SelectGesture =
  | { kind: 'idle' }
  | { kind: 'pending'; pointerId: number; startX: number; startY: number; lastX: number; lastY: number; onSelection: boolean }
  | { kind: 'transform'; pointerId: number; lastX: number; lastY: number; action: 'move' | 'turn' | 'scale' }
  | { kind: 'camera'; pointerId: number; lastX: number; lastY: number; pan: boolean }
  | { kind: 'lasso'; pointerId: number; points: { x: number; y: number }[] }
  | { kind: 'unpick'; pointerId: number }
  | { kind: 'pinch'; onSelection: boolean; lastDist: number; lastAngle: number; lastMidX: number; lastMidY: number }
  /** A pinch ended while a finger is still down; ignore it until it lifts. */
  | { kind: 'finished' };

const DRAG_THRESHOLD_MOUSE = 5;
const DRAG_THRESHOLD_TOUCH = 10;
/** How close a tap must land to a thin line to pick it. */
const PICK_RADIUS_MOUSE = 14;
const PICK_RADIUS_TOUCH = 28;

export const Viewport: React.FC<ViewportProps> = ({
  keyboardEnabled = true,
  tool,
  onSelectTool,
  brushSettings,
  onUpdateBrushSettings,
  activeLayer,
  layers,
  symmetry,
  onSelectSymmetry,
  lightingPreset,
  showWireframe,
  showGrid,
  onEngineReady,
  onColorPick,
  onUndo,
  onRedo,
  canUndo = false,
  canRedo = false,
  cameraInteracting,
  setCameraInteracting,
  fingerPenMode: fingerDrawSetting = true,
  onToggleFingerPenMode,
  liquifySettings,
  onOpenColorPanel,
  onOpenNumpad,
  disableContextMenu = false,
  onToggleDisableContextMenu,
  theme = 'dark',
  onStylusDetected,
  selectionMode = 'pointer',
  targetScope: targetScopeProp,
  onSelectTargetScope,
  onSelectLayer,
  onSelectModel,
  transformMode = 'move',
  showSelectionFrame = false,
  autoSelect = true,
  onSetAutoSelect,
  keepModelsOnGround = true,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const engineRef = useRef<StudioEngine | null>(null);
  const [engineInstance, setEngineInstance] = useState<StudioEngine | null>(null);

  const [metadata, setMetadata] = useState<ModelMetadata | null>(null);
  const targetScope: TransformTargetScope = targetScopeProp ?? 'active_layer';
  const isSelectTool = tool === 'pointer' || tool === 'select';
  const selectGestureRef = useRef<SelectGesture>({ kind: 'idle' });
  const selectPointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const [isLassoVisible, setIsLassoVisible] = useState(false);
  const lassoPathRef = useRef<SVGPolylineElement | null>(null);
  const wheelTransformTimerRef = useRef<number | null>(null);
  const [isOrbiting, setIsOrbitingState] = useState<boolean>(false);
  const isOrbitingRef = useRef<boolean>(false);
  const setIsOrbiting = useCallback((val: boolean) => {
    isOrbitingRef.current = val;
    setIsOrbitingState(val);
  }, []);
  const [touchDist, setTouchDist] = useState<number | null>(null);
  // Owner 2026-11-20: 'the app shouldn't remember' the pen. It counts as found only once it touches the screen in this
  // visit; a reload starts fresh, and the old saved value is wiped.
  const [isStylusDetected, setIsStylusDetected] = useState<boolean>(() => {
    try { localStorage.removeItem('remix3d.hasStylus'); } catch { /* nothing saved */ }
    return false;
  });
  const [isPanMode, setIsPanMode] = useState<boolean>(false);
  // Owner 2026-11-20: someone who picks up the app and draws with a finger gets a line. Fingers only switch to moving the
  // view once a pen has touched the screen in this visit (not remembered after a restart). Draw with finger forces drawing.
  // Owner 2026-11-27 ("when app fresh open, even if no pen, and finger off, fingers draw", picked "Setting decides";
  // replaces the 2026-11-20 rule above): Settings > Draw with finger alone decides. Off = one finger turns the view from
  // the first touch, pen or no pen; on = one finger draws.
  const fingerPenMode = fingerDrawSetting;


  // Floating Navigation Pod Auto-Hide State
  const [isNavPodVisible, setIsNavPodVisible] = useState<boolean>(false);
  const navPodTimerRef = useRef<NodeJS.Timeout | null>(null);

  const showNavPod = (durationMs: number = 3000) => {
    setIsNavPodVisible(true);
    if (navPodTimerRef.current) {
      clearTimeout(navPodTimerRef.current);
    }
    navPodTimerRef.current = setTimeout(() => {
      setIsNavPodVisible(false);
    }, durationMs);
  };

  // D33: the pen button / hold opens the one shared Brush size popup (no separate radial menu).
  const openPenSizePopup = () => openSheetId('size');
  const penButtonHeldRef = useRef(false);
  const lastStylusHoverPos = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  // Hold the pen still on the glass = Brush size popup. Fallback for pens whose side button never
  // reaches the browser (Samsung keeps the S Pen button for its own Air Command).
  const penHoldRef = useRef<{ timer: ReturnType<typeof setTimeout>; x: number; y: number } | null>(null);
  const cancelPenHold = () => {
    if (!penHoldRef.current) return;
    clearTimeout(penHoldRef.current.timer);
    penHoldRef.current = null;
  };
  useEffect(() => cancelPenHold, []);
  const fingerHoldRef = useRef<{ timer: ReturnType<typeof setTimeout>; x: number; y: number } | null>(null);
  const cancelFingerHold = () => {
    if (!fingerHoldRef.current) return;
    clearTimeout(fingerHoldRef.current.timer);
    fingerHoldRef.current = null;
  };
  useEffect(() => cancelFingerHold, []);
  // Settings > Show orbit point: a ring on the spot the view turns around (the engine is made later, so look it up on each change).
  useEffect(() => {
    const onChange = () => { if (engineRef.current) syncShowOrbit(engineRef.current); };
    window.addEventListener(ORBIT_SETTINGS_EVENT, onChange);
    return () => window.removeEventListener(ORBIT_SETTINGS_EVENT, onChange);
  }, []);

  // Pen prediction tail: a short flat line from the end of the 3D line to the pen tip (see penTail.ts).
  const penTailRef = useRef<PenTail | null>(null);
  if (!penTailRef.current) penTailRef.current = new PenTail();
  const [penPrediction, setPenPrediction] = useState(readPenPrediction);
  useEffect(() => {
    const sync = () => setPenPrediction(readPenPrediction());
    window.addEventListener(PEN_PREDICTION_EVENT, sync);
    return () => window.removeEventListener(PEN_PREDICTION_EVENT, sync);
  }, []);

  // 3-Finger Gesture Feedback Toast
  const [gestureToast, setGestureToast] = useState<{ title: string; subtitle?: string } | null>(null);
  const gestureToastTimerRef = useRef<NodeJS.Timeout | null>(null);
  // Straight view badge (owner 2026-11-14): after a double tap turns the view to Front / Back / Top ..., a badge says which one and has a Back button that returns to the view you had.
  const [straightView, setStraightView] = useState<{ name: string; before: ReturnType<StudioEngine['getCameraViewState']> } | null>(null);
  const noteStraightView = (name: string, before: ReturnType<StudioEngine['getCameraViewState']>) => {
    setStraightView((prev) => ({ name, before: prev ? prev.before : before }));
  };
  // The badge goes away by itself when the view is turned off the straight side (orbit, or Reset in the View menu).
  useEffect(() => {
    if (!straightView) return;
    const since = performance.now();
    const timer = window.setInterval(() => {
      if (performance.now() - since < 1500) return; // the camera is still gliding to the straight view
      const info = engineRef.current?.getPerfectView?.();
      if (info && !info.isPerfect) setStraightView(null);
    }, 400);
    return () => window.clearInterval(timer);
  }, [straightView]);

  const lastPointerPos = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const lastNormalizedPos = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const isPointerDown = useRef<boolean>(false);
  const strokeStartTime = useRef<number>(0);
  const rightClickDragDistance = useRef<number>(0);
  const isRightClickDown = useRef<boolean>(false);

  // 1. Hardware-Isolated Stylus State & Contact Protection
  const activePenIdRef = useRef<number | null>(null);
  const isPenDrawingRef = useRef<boolean>(false);
  const lastPenEventTimeRef = useRef<number>(0);
  const [isStylusLockEnabled, setIsStylusLockEnabled] = useState<boolean>(true);

  const cursorSvgRef = useRef<SVGSVGElement | null>(null);
  const cursorGroupRef = useRef<SVGGElement | null>(null);
  const [rulerDrag, setRulerDrag] = useState<{ startX: number; startY: number; currentX: number; currentY: number; active: boolean } | null>(null);

  // Selection action bar: follows the shared selection while the Select tool is on.
  const [activeSelection, setActiveSelection] = useState<SelectionInfo | null>(null);
  const [selectionClipboardReady,setSelectionClipboardReady]=useState(false);
  const [selectionStampActive,setSelectionStampActive]=useState(false);
  const selectionStampStopRef=useRef<(()=>void)|null>(null);
  const targetScopeRef = useRef(targetScope);
  targetScopeRef.current = targetScope;
  // A tap that picks something also changes "what to select" in App, but that
  // only lands on the next render. The rest of the gesture has to move the
  // thing that was just picked, so the new scope is remembered here and used
  // until the prop catches up.
  const pendingScopeRef = useRef<TransformTargetScope | null>(null);
  const scopeNow = (): TransformTargetScope => pendingScopeRef.current ?? targetScopeRef.current;
  const setScopeNow = (scope: TransformTargetScope) => {
    pendingScopeRef.current = scope;
    onSelectTargetScope?.(scope);
  };
  useEffect(()=>{
    setSelectionClipboardReady(Boolean(engineInstance?.getClipboardCount()));
  },[engineInstance]);
  useEffect(()=>{
    if(!engineInstance)return;
    const sync=()=>setSelectionClipboardReady(Boolean(engineInstance.getClipboardCount()));
    sync();const timer=window.setInterval(sync,300);
    return()=>window.clearInterval(timer);
  },[engineInstance]);
  useEffect(()=>{
    const sync=()=>setSelectionClipboardReady(Boolean(engineRef.current?.getClipboardCount()));
    window.addEventListener('zd:clipboard-changed',sync);
    return()=>window.removeEventListener('zd:clipboard-changed',sync);
  },[]);
  useEffect(()=>{
    if(tool==='select'||tool==='pointer')return;
    selectionStampStopRef.current?.();selectionStampStopRef.current=null;setSelectionStampActive(false);
  },[tool]);
  useEffect(()=>()=>{selectionStampStopRef.current?.();selectionStampStopRef.current=null;},[]);
  useEffect(() => {
    pendingScopeRef.current = null;
  }, [targetScope]);
  const isSelectToolRef = useRef(isSelectTool);
  isSelectToolRef.current = isSelectTool;
  // Owner 2026-11-21 (finger drawing: 'can't change view or move around'; chose the gizmo): on a touch screen, while one
  // finger draws (pen, brush, eraser) or draws the Select loop, the turn ball is on screen from the start, not only after
  // the first touch. A pen touch still hides it (fingers turn the view again then).
  // Owner 2026-11-22: the gizmo shows only when no pen has been detected AND finger drawing is on.
  const fingerNeedsBall = !isStylusDetected && ((fingerPenMode && (tool === 'brush' || tool === 'free_brush' || tool === 'eraser')) || isSelectTool);
  useEffect(() => {
    const touchScreen = (typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches) || navigator.maxTouchPoints > 0;
    if (touchScreen && fingerNeedsBall) document.documentElement.dataset.fingerDraw = 'true';
    else delete document.documentElement.dataset.fingerDraw;
  }, [fingerNeedsBall]);

  useEffect(() => {
    const refresh = () => {
      const engine = engineRef.current;
      const scope = targetScopeRef.current;
      if (!engine || !isSelectToolRef.current || scope === 'all' || scope === 'guide') {
        setActiveSelection(null);
        return;
      }
      const summary = engine.getSelectionSummary(scope);
      setActiveSelection(
        summary.isEmpty || (scope === 'model' && (!engine.getActiveSelectedModelId() || engine.isCanvasSelected()))
          ? null
          : { type: scope === 'model' ? 'model' : 'stroke', id: scope, name: summary.label }
      );
    };
    refresh();
    window.addEventListener('STUDIO_SELECTION_TARGET_CHANGED', refresh);
    return () => window.removeEventListener('STUDIO_SELECTION_TARGET_CHANGED', refresh);
  }, [isSelectTool, targetScope, engineInstance]);

  const handleCloneSelection = useCallback(() => {
    const engine = engineRef.current;
    if (!engine) return;
    const sheet = targetScopeRef.current === 'sheet' || (targetScopeRef.current === 'model' && engine.isCanvasSelected());
    const count = engine.cloneSelection(targetScopeRef.current);
    if (count > 0) {
      triggerHaptic(25);
      showGestureToast('Copied', sheet ? 'Sheet duplicated' : targetScopeRef.current === 'model' ? 'Model duplicated' : `${count} line${count === 1 ? '' : 's'} duplicated`);
    }
  }, []);

  const handleInvertSelection = useCallback(() => {
    const engine = engineRef.current;
    if (!engine) return;
    const count = engine.invertStrokeSelection();
    triggerHaptic(20);
    showGestureToast('Inverted', `${count} line${count === 1 ? '' : 's'} selected`);
    window.dispatchEvent(new Event('zd:selection-made'));
  }, []);

  const handleMirrorSelection = useCallback(() => {
    const engine = engineRef.current;
    if (!engine) return;
    const count = engine.cloneSelectionMirrored(targetScopeRef.current, 'x');
    if (count > 0) {
      triggerHaptic(25);
      showGestureToast('Mirror copy', `${count} line${count === 1 ? '' : 's'} mirrored`);
    }
  }, []);

  const handleDeleteSelection = useCallback(() => {
    const engine = engineRef.current;
    if (!engine) return;
    const count = engine.deleteSelection(targetScopeRef.current);
    if (count > 0) {
      triggerHaptic(30);
      showGestureToast('Deleted', 'Undo brings it back');
    }
  }, []);

  const handleResetSelectionTransform = useCallback(() => {
    if (!engineRef.current) return;
    if (!engineRef.current.resetPickedModel()) {
      showGestureToast('Already in place', 'This model hasn’t been moved');
      return;
    }
    triggerHaptic(15);
    showGestureToast('Model put back', 'Undo moves it again');
  }, []);

  const handleDeselect = useCallback(() => {
    const engine = engineRef.current;
    if (!engine) return;
    engine.setSelectedStrokes([]);
    engine.setActiveSelectedModel(null);
    onSelectModel?.(null);
    onSelectTargetScope?.('none');
    onSelectTool?.('brush');
  }, [onSelectModel, onSelectTool, onSelectTargetScope]);

  const handleSelectionFilter=(filter:'auto'|'active_layer'|'selected_strokes'|'model'|'all'|'guide')=>{
    if(filter==='auto'){
      if(onSetAutoSelect)onSetAutoSelect(true);
      else if(!autoSelect)return;
      setScopeNow('none');
      return;
    }
    // Guide is intentionally omitted from the workspace until Select can pick guides while that filter is pinned.
    if(filter==='guide')return;
    setScopeNow(filter);
  };

  const handleSelectAllLines=()=>{
    const engine=engineRef.current;if(!engine)return;
    engine.setSelectedStrokes([]);
    const count=engine.invertStrokeSelection();
    setScopeNow('selected_strokes');onSelectTool?.('select');
    window.dispatchEvent(new Event('zd:selection-made'));
    showGestureToast('Selected',`${count} line${count===1?'':'s'}`);
  };

  const handleCopySelectedLines=()=>{
    const engine=engineRef.current;if(!engine)return;
    const ids=engine.getSelectedStrokeIds();
    const count=ids.length?engine.strokePipeline.copyStrokeIds(ids):engine.copyStrokes(engine.activeLayerId);
    setSelectionClipboardReady(count>0);
    window.dispatchEvent(new Event('zd:clipboard-changed'));
    if(count>0)engine.onAutoSaveTrigger?.('curves_copied');
  };

  const handlePasteSelectedLines=()=>{
    const engine=engineRef.current;if(!engine)return;
    const count=engine.pasteStrokes(engine.activeLayerId);
    if(count>0)engine.onAutoSaveTrigger?.('curves_pasted');
  };

  const handleStampSelectedLines=()=>{
    const engine=engineRef.current;if(!engine)return;
    if(selectionStampStopRef.current){
      selectionStampStopRef.current();selectionStampStopRef.current=null;setSelectionStampActive(false);return;
    }
    const scope=targetScopeRef.current==='active_layer'?'active_layer':'selected_strokes';
    if(scope==='selected_strokes'&&engine.getSelectedStrokeIds().length===0){showGestureToast('Pick some lines first','Then tap Stamp');return;}
    const stop=startStamp(engine,scope);
    if(!stop){showGestureToast('Could not start Stamp','Select at least one line first');return;}
    selectionStampStopRef.current=stop;setSelectionStampActive(true);
    setScopeNow('selected_strokes');onSelectTool?.('select');
  };

  const handleMirrorSelectionAxis=(axis:'x'|'y'|'z')=>{
    const engine=engineRef.current;if(!engine)return;
    const count=engine.cloneSelectionMirrored(targetScopeRef.current,axis);
    if(count>0){triggerHaptic(25);showGestureToast('Mirror copy',`${count} line${count===1?'':'s'} mirrored`);}
  };

  // Delete / Backspace removes the selection only in the active drawing workspace.
  useEffect(() => {
    if (!keyboardEnabled) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented || (e.key !== 'Delete' && e.key !== 'Backspace')) return;
      const target = e.target instanceof HTMLElement ? e.target : null;
      if (target?.closest('input, textarea, select') || target?.isContentEditable || !isSelectToolRef.current) return;
      e.preventDefault();
      handleDeleteSelection();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [keyboardEnabled, handleDeleteSelection]);

  // 2. Hardware-Isolated Touch Pointer Map (Strictly segregated from stylus)
  const touchPointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const initialPinchDistRef = useRef<number | null>(null);
  const lastTouchMidpointRef = useRef<{ x: number; y: number } | null>(null);
  // Two fingers that land far apart are two hands: they orbit the view instead of pinch-zooming.
  // Decided when the second finger lands and kept until a finger lifts, so a gesture never changes meaning mid-way.
  const twoHandOrbitRef = useRef(false);
  const TWO_HAND_MIN_SPAN_PX = 500;
  const isTwoHandSpan = (dist: number) =>
    dist >= Math.max(TWO_HAND_MIN_SPAN_PX, Math.min(window.innerWidth, window.innerHeight) * 0.5);

  // Strict Palm Rejection & Drawing Intent Locking:
  // When a drawing stroke is active (pen or intentional finger draw), reject incoming multi-touch
  // and maintain a 150ms buffer after stroke completion before enabling camera rotation.
  const activeDrawingPointerIdRef = useRef<number | null>(null);
  const drawingIntentUntilRef = useRef<number>(0);

  /**
   * Reads the first two active touch points into a fixed pair without allocating.
   * Array.from() on the pointer map ran on every sample of every pinch gesture.
   */
  const touchPairScratch = useRef<[{ x: number; y: number }, { x: number; y: number }]>([
    { x: 0, y: 0 },
    { x: 0, y: 0 },
  ]);

  const readTouchPair = useCallback((): boolean => {
    let i = 0;
    for (const pt of touchPointersRef.current.values()) {
      touchPairScratch.current[i].x = pt.x;
      touchPairScratch.current[i].y = pt.y;
      if (++i === 2) return true;
    }
    return false;
  }, []);

  // 3-Finger Gesture Tracking (Touch channel only)
  const threeFingerStartY = useRef<number | null>(null);
  const threeFingerStartX = useRef<number | null>(null);
  const threeFingerStartTime = useRef<number>(0);
  const threeFingerInitialFov = useRef<number>(45);
  const lastToastFovRef = useRef<number>(-1);
  const lastThreeFingerTapTimeRef = useRef<number>(0);
  const doubleTapViewRef = useRef(createDoubleTapView());
  const oneFingerTouchStartRef = useRef<{ time: number; x: number; y: number }>({ time: 0, x: 0, y: 0 });

  // Tells the transform gizmo something was just picked, so it can wake up and show how to move it.
  const announceSelection = () => window.dispatchEvent(new Event('zd:selection-made'));

  const showGestureToast = (title: string, subtitle?: string) => {
    if (gestureToastTimerRef.current) {
      clearTimeout(gestureToastTimerRef.current);
    }
    setGestureToast({ title, subtitle });
    gestureToastTimerRef.current = setTimeout(() => {
      setGestureToast(null);
    }, 1500);
  };

  // Owner 2026-11-20: a stroke that touched nothing to draw on says so.
  // Owner 2026-11-21 ('the message is intrusive'): only the first time in a session, then never again until the app reloads.
  const showGestureToastRef = useRef(showGestureToast);
  showGestureToastRef.current = showGestureToast;
  useEffect(() => {
    let shown = false;
    const onMissed = (e: Event) => {
      if (shown) return;
      shown = true;
      const onModel = Boolean((e as CustomEvent<{ onModel?: boolean }>).detail?.onModel);
      showGestureToastRef.current('Nothing to draw on here', onModel ? 'Draw on a model, or pick Sheet or In air' : 'Draw on the sheet, or pick In air');
    };
    window.addEventListener('zd:stroke-missed', onMissed);
    return () => window.removeEventListener('zd:stroke-missed', onMissed);
  }, []);

  const triggerHaptic = (ms: number = 15) => {
    try {
      if (typeof navigator !== 'undefined' && navigator.vibrate) {
        navigator.vibrate(ms);
      }
    } catch (_) {}
  };

  // Sheet grab (finger on the sheet's border), tap a faint sheet to draw on it, two-finger tap = undo.
  const onUndoRef = useRef(onUndo);
  onUndoRef.current = onUndo;
  /** Pointer that is moving an added light, or null. */
  const lightDragRef = useRef<number | null>(null);
  // A tap (not a drag) on a light's dot opens that light's editor (LightEditorBookPanel).
  const lightTapRef = useRef<{ id: number; x: number; y: number; t: number } | null>(null);
  const sheetGesturesRef = useRef<ReturnType<typeof createSheetGestures> | null>(null);
  const openMarksRef = useRef<((sheet: THREE.Mesh) => void) | null>(null);
  if (!sheetGesturesRef.current) {
    sheetGesturesRef.current = createSheetGestures({
      getEngine: () => engineRef.current,
      getRect: () => containerRef.current?.getBoundingClientRect(),
      toast: (title, subtitle) => showGestureToast(title, subtitle),
      haptic: (ms) => triggerHaptic(ms),
      undo: () => onUndoRef.current?.(),
      tapPick: (x, y) => {
        // While a sheet's marks show, a tap off it only puts them away.
        if (getSheetChange()) { closeSheetChange(); return; }
        tapPickRef.current?.(x, y);
      },
      sheetDoubleTap: (sheet) => openMarksRef.current?.(sheet),
      straightView: () => {
        const engine = engineRef.current;
        if (!engine) return;
        triggerHaptic(35);
        const before = engine.getCameraViewState();
        const cardinal = engine.snapToNearestCardinalView();
        noteStraightView(cardinal, before);
        showGestureToast(`Straight view: ${cardinal}`, 'Double tap two fingers again any time');
      },
      cancelFingerStroke: (pointerId) => {
        touchPointersRef.current.delete(pointerId);
        if (isPointerDown.current) {
          isPointerDown.current = false;
          engineRef.current?.cancelStroke();
        }
        setIsOrbiting(false);
      },
    });
  }

  const [liveCameraState, setLiveCameraState] = useState<{
    isActive: boolean;
    facingMode: 'user' | 'environment';
    mirrored: boolean;
  }>({ isActive: false, facingMode: 'user', mirrored: true });

  useEffect(() => {
    if (!engineInstance) return;
    const unsub = engineInstance.liveCamera.subscribe((state) => {
      setLiveCameraState({
        isActive: state.isActive,
        facingMode: state.facingMode,
        mirrored: state.mirrored,
      });
    });
    return unsub;
  }, [engineInstance]);

  const handleToggleLiveCamera = useCallback(async () => {
    if (!engineInstance) return;
    const active = await engineInstance.liveCamera.toggle();
    triggerHaptic(25);
    showGestureToast(
      active ? 'Live Camera Active' : 'Live Camera Off',
      active
        ? (engineInstance.liveCamera.getState().facingMode === 'user' ? 'Selfie Camera' : 'Rear Camera')
        : 'Returned to studio background'
    );
  }, [engineInstance]);

  const handleSwitchLiveCameraFacing = useCallback(async () => {
    if (!engineInstance) return;
    await engineInstance.liveCamera.switchFacingMode();
    triggerHaptic(20);
    const mode = engineInstance.liveCamera.getState().facingMode;
    showGestureToast('Camera Flipped', mode === 'user' ? 'Front (Selfie)' : 'Back (Environment)');
  }, [engineInstance]);

  // Initialize Three.js Studio Engine
  useEffect(() => {
    if (!containerRef.current) return;

    const engine = new StudioEngine(containerRef.current);
    engineRef.current = engine;    setEngineInstance(engine);

    engine.onMetadataUpdate = (m) => setMetadata(m);

    onEngineReady(engine);
    syncShowOrbit(engine);
    syncWorldAxes(engine);

    const resizeObserver = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const { width, height } = entry.contentRect;
        if (width > 0 && height > 0) {
          engine.resize(width, height);
        }
      }
    });

    resizeObserver.observe(containerRef.current);

    return () => {
      if (navPodTimerRef.current) clearTimeout(navPodTimerRef.current);
      resizeObserver.disconnect();
      engine.dispose();
      engineRef.current = null;
    };
  }, []);

  // Sync Layers with engine
  useEffect(() => {
    engineRef.current?.syncLayers(layers);
  }, [layers]);

  // Sync Active Layer
  useEffect(() => {
    engineRef.current?.setActiveLayer(activeLayer.id);
  }, [activeLayer.id]);

  // Sync Lighting Preset
  useEffect(() => {
    engineRef.current?.setLightingPreset(lightingPreset);
  }, [lightingPreset]);

  // Sync Theme
  useEffect(() => {
    engineRef.current?.setTheme(theme);
  }, [theme]);

  // Sync Wireframe & Grid
  useEffect(() => {
    engineRef.current?.setWireframe(showWireframe);
  }, [showWireframe]);

  useEffect(() => {
    engineRef.current?.setGrid(showGrid);
  }, [showGrid]);

  /**
   * Cached viewport rect.
   *
   * getBoundingClientRect() forces a synchronous layout. It was previously called
   * two to three times per pointer-move (coordinate conversion, nav-pod proximity
   * check, coalesced-event conversion), which on a tablet at stylus sample rates
   * is thousands of forced layouts per second. The rect only changes on resize,
   * scroll or orientation change, so it is cached and invalidated on those.
   */
  const cachedRectRef = useRef<DOMRect | null>(null);

  const refreshRect = useCallback((): DOMRect | null => {
    if (!containerRef.current) return null;
    cachedRectRef.current = containerRef.current.getBoundingClientRect();
    return cachedRectRef.current;
  }, []);

  const getRect = useCallback((): DOMRect | null => {
    return cachedRectRef.current || refreshRect();
  }, [refreshRect]);

  useEffect(() => {
    const invalidate = () => {
      cachedRectRef.current = null;
    };
    window.addEventListener('resize', invalidate);
    window.addEventListener('scroll', invalidate, true);
    window.addEventListener('orientationchange', invalidate);
    return () => {
      window.removeEventListener('resize', invalidate);
      window.removeEventListener('scroll', invalidate, true);
      window.removeEventListener('orientationchange', invalidate);
    };
  }, []);

  // Reused output for coordinate conversion: this runs on every pointer sample.
  const normalizedScratch = useRef<{ x: number; y: number }>({ x: 0, y: 0 });

  const getSafeNormalizedPoint = (clientX: number, clientY: number, rect: DOMRect) => {
    if (!Number.isFinite(clientX) || !Number.isFinite(clientY) || rect.width <= 0 || rect.height <= 0) {
      return null;
    }
    const x = ((clientX - rect.left) / rect.width) * 2 - 1;
    const y = -(((clientY - rect.top) / rect.height) * 2 - 1);
    // Android WebView can briefly emit stale coalesced coordinates while its
    // visual viewport is changing. Do not feed those outliers into a 3D stroke.
    if (!Number.isFinite(x) || !Number.isFinite(y) || Math.abs(x) > 1.02 || Math.abs(y) > 1.02) {
      return null;
    }
    return { x: Math.max(-1, Math.min(1, x)), y: Math.max(-1, Math.min(1, y)) };
  };

  // Convert client pointer coordinate to normalized device coordinates (-1 to 1).
  // The returned object is reused - read x/y immediately, do not retain it.
  const getNormalizedCoords = (e: React.PointerEvent<HTMLDivElement> | PointerEvent) => {
    const out = normalizedScratch.current;
    const rect = getRect();
    if (!rect) {
      out.x = 0;
      out.y = 0;
      return out;
    }
    // Pointer capture may keep a stroke alive after a finger leaves the canvas.
    // Clamp that final sample to the edge instead of letting a stale mobile
    // coordinate create an enormous world-space segment.
    const rawX = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    const rawY = -(((e.clientY - rect.top) / rect.height) * 2 - 1);
    out.x = Number.isFinite(rawX) ? Math.max(-1, Math.min(1, rawX)) : lastNormalizedPos.current.x;
    out.y = Number.isFinite(rawY) ? Math.max(-1, Math.min(1, rawY)) : lastNormalizedPos.current.y;
    return out;
  };

  const clearStaleTouches = () => {
    touchPointersRef.current.clear();
    initialPinchDistRef.current = null;
    lastTouchMidpointRef.current = null;
    threeFingerStartX.current = null;
    threeFingerStartY.current = null;
    if (isPointerDown.current && !isPenDrawingRef.current) {
      isPointerDown.current = false;
      engineRef.current?.cancelStroke();
    }
    setIsOrbiting(false);
  };
  const clearStaleTouchesRef = useRef(clearStaleTouches);
  clearStaleTouchesRef.current = clearStaleTouches;

  // Whole-screen safety net: when the last finger leaves the glass (or the page loses focus)
  // nothing may stay "held down", whatever pointer events did or did not arrive.
  useEffect(() => {
    const onTouchEnd = (e: TouchEvent) => {
      if (e.touches.length === 0 && touchPointersRef.current.size > 0) clearStaleTouchesRef.current();
    };
    const onHidden = () => clearStaleTouchesRef.current();
    window.addEventListener('touchend', onTouchEnd, true);
    window.addEventListener('touchcancel', onTouchEnd, true);
    window.addEventListener('blur', onHidden);
    document.addEventListener('visibilitychange', onHidden);
    return () => {
      window.removeEventListener('touchend', onTouchEnd, true);
      window.removeEventListener('touchcancel', onTouchEnd, true);
      window.removeEventListener('blur', onHidden);
      document.removeEventListener('visibilitychange', onHidden);
    };
  }, []);

  useEffect(() => {
    const onNavActive = (e: CustomEvent<{ active: boolean }>) => {
      if (e.detail?.active) {
        // Drop background viewport camera touch orbit gestures while navigator is being used,
        // but preserve active pen / brush drawing so the user can paint freely.
        touchPointersRef.current.clear();
        setIsOrbiting(false);
      }
    };
    window.addEventListener('NAVIGATOR_ACTIVE', onNavActive as EventListener);
    return () => window.removeEventListener('NAVIGATOR_ACTIVE', onNavActive as EventListener);
  }, []);

  const getFovDescription = (fov: number): string => {
    if (fov <= 25) return 'Zoomed in, flatter look';
    if (fov <= 40) return 'Close-up';
    if (fov <= 55) return 'Natural view';
    if (fov <= 75) return 'Wide view';
    return 'Extra-wide view';
  };

  // =========================================================================
  // SELECT TOOL: tap, lasso, and direct move / resize / turn
  // Mouse, finger and pen share one path. Only right / middle / Alt mouse
  // drags fall through to the camera code below.
  // =========================================================================

  const toContainerPoint = (clientX: number, clientY: number) => {
    const rect = getRect();
    return rect ? { x: clientX - rect.left, y: clientY - rect.top } : { x: clientX, y: clientY };
  };

  const isOverSelection = (engine: StudioEngine, clientX: number, clientY: number, pad: number) => {
    const scope = scopeNow();
    if (engine.getSelectionSummary(scope).isEmpty) return false;
    const r = engine.getSelectionScreenRect(scope);
    if (!r) return false;
    const p = toContainerPoint(clientX, clientY);
    return p.x >= r.x - pad && p.x <= r.x + r.width + pad && p.y >= r.y - pad && p.y <= r.y + r.height + pad;
  };

  /**
   * One finger always moves. Turning and resizing are gestures rather than
   * modes: two fingers twist to turn and pinch to resize, and on a mouse it is
   * Shift-drag to turn and the wheel to resize. Nothing to switch on first.
   */
  const dragActionForMode = (shiftKey: boolean): 'move' | 'turn' | 'scale' => (shiftKey ? 'turn' : 'move');

  /**
   * Picks what is under a tap and makes it the selection.
   *
   * With Auto on (the normal way to work) the tap decides for itself: a line
   * hands you the whole layer it is drawn on, the canvas or a model hands you
   * that object, and a tap on empty space lets go of everything. Pinning a row
   * in "What to select" by hand turns that off and keeps the old behaviour,
   * where a tap can only pick the kind of thing that is pinned.
   */
  /** Lets go of the picked line under the pointer (Deselect mode). */
  const unpickAt = (engine: StudioEngine, clientX: number, clientY: number, isTouch: boolean): void => {
    const rect = getRect();
    if (!rect) return;
    const point = getSafeNormalizedPoint(clientX, clientY, rect);
    if (!point) return;
    const picked = engine.getSelectedStrokeIds();
    if (picked.length === 0) return;
    const hit = engine.findStrokeAt(point.x, point.y, isTouch ? PICK_RADIUS_TOUCH : PICK_RADIUS_MOUSE, picked);
    if (!hit) return;
    engine.setSelectedStrokes(picked.filter((id) => id !== hit));
    engine.refreshSelectionHighlight();
    announceSelection();
    triggerHaptic(10);
  };

  const selectAtPoint = (engine: StudioEngine, clientX: number, clientY: number, isTouch: boolean, additive: boolean, forceAuto = false, fromTap = true): boolean => {
    // A finger tap always picks what it lands on, even when auto select is switched off (owner 2026-10-21).
    const auto = autoSelect || forceAuto;
    const rect = getRect();
    if (!rect) return false;
    const point = getSafeNormalizedPoint(clientX, clientY, rect);
    if (!point) return false;
    const scope = scopeNow();
    const hit = engine.pickSelectable(point.x, point.y, isTouch ? PICK_RADIUS_TOUCH : PICK_RADIUS_MOUSE);

    // A pinned row is a hard filter. In particular, a user who has pinned Lines
    // must not have a canvas tap switch them to Models (or the other way round).
    // Returning false lets the normal camera gesture continue without changing
    // either the selected object or the pinned row.
    // A tap on empty space is different: it always lets go of the selection (handled at the end), pinned or not,
    // so the canvas or a model can never get stuck selected.
    if (!auto && hit !== null) {
      if (scope === 'all') return true;
      const acceptsHit =
        (scope === 'active_layer' || scope === 'selected_strokes')
          ? hit?.type === 'stroke'
          : scope === 'model'
            ? hit?.type === 'model' || hit?.type === 'canvas'
            : false;
      if (!acceptsHit) return false;
    }

    if (hit?.type === 'stroke') {
      // A tap picks just the line that was touched (several with additive).
      // The whole layer is still picked from the pinned "Current layer" row.
      if (auto || scope === 'selected_strokes') {
        const current = scope === 'selected_strokes' ? engine.getSelectedStrokeIds() : [];
        const next = additive
          ? current.includes(hit.id) ? current.filter((id) => id !== hit.id) : [...current, hit.id]
          : [hit.id];
        engine.setActiveSelectedModel(null);
        onSelectModel?.(null);
        engine.setSelectedStrokes(next);
        setScopeNow('selected_strokes');
        // Owner 2026-11-18: no dark "line picked" tip box over the gizmo; the outline's label already says "1 line".
        if (next.length > 0) announceSelection();
      } else {
        engine.setSelectedStrokes([]);
        engine.setActiveSelectedModel(null);
        onSelectModel?.(null);
        engine.setActiveLayer(hit.layerId);
        onSelectLayer?.(hit.layerId);
        setScopeNow('active_layer');
        // The selection frame label and the action bar already name the layer; no extra toast.
        announceSelection();
      }
      triggerHaptic(15);
      return true;
    }

    if (hit?.type === 'guide') {
      // A tap on a 3D form picks it: Move handles moves, turns and stretches it, Shape changes it, the X removes it.
      engine.setSelectedStrokes([]);
      engine.setActiveSelectedModel(null);
      onSelectModel?.(null);
      engine.guideController.activateGuide(hit.id);
      setScopeNow('guide');
      showGestureToast('3D guide picked', 'Move handles to move or stretch it · X removes it');
      triggerHaptic(15);
      return true;
    }

    if (hit?.type === 'model' || hit?.type === 'canvas') {
      engine.setSelectedStrokes([]);
      engine.setActiveSelectedModel(hit.id);
      onSelectModel?.(hit.id);
      setScopeNow('model');
      // Owner 2026-11-18 ("hot mess"): no dark "Canvas selected" tip box over the gizmo; the outline's label already names it.
      announceSelection();
      triggerHaptic(15);
      return true;
    }

    // Owner 2026-11-21 ('can't close menu by tapping in air'): a tap on empty space first closes an open menu and keeps
    // what is picked; the next tap lets go. The Select menu, then the guide (its Options panel, then its bar) are asked.
    if (fromTap && getOpenSheet() === 'select') {
      closeSheet();
      triggerHaptic(8);
      return true;
    }
    const airTap = new CustomEvent<{ handled: boolean }>('ZD_AIR_TAP', { detail: { handled: false } });
    if (fromTap) window.dispatchEvent(airTap);
    if (airTap.detail.handled) {
      triggerHaptic(8);
      return true;
    }

    // Auto deselect: a tap on empty space lets go of everything, leaving the
    // next tap free to pick anything. With a row pinned by hand the pin stays
    // put and only the picked lines and model are dropped.
    const hadSomething = !engine.getSelectionSummary(scope).isEmpty;
    window.dispatchEvent(new CustomEvent('STUDIO_SELECT_MISS'));
    engine.setSelectedStrokes([]);
    if (engine.getActiveSelectedModelId()) {
      engine.setActiveSelectedModel(null);
      onSelectModel?.(null);
    }
    if (auto && scope !== 'none') {
      setScopeNow('none');
      if (hadSomething) {
        triggerHaptic(8);
        showGestureToast('Selection cleared', 'Tap anything to pick it');
      }
    }
    return false;
  };
  // Owner 2026-10-21: with a pen found, one finger turns the view and a finger tap picks the sheet (or line / model) it lands on.
  const tapPickRef = useRef<((x: number, y: number) => void) | null>(null);
  tapPickRef.current = (x, y) => {
    const engine = engineRef.current;
    if (engine && !engine.isDrawingLocked()) selectAtPoint(engine, x, y, true, false, true);
  };

  const startSelectTransform =(engine: StudioEngine, pointerId: number, x: number, y: number, action: 'move' | 'turn' | 'scale') => {
    engine.beginTransform(scopeNow());
    selectGestureRef.current = { kind: 'transform', pointerId, lastX: x, lastY: y, action };
  };

  /** Moves the selection so the point under (fromX, fromY) ends up under (toX, toY). */
  const dragSelectionBetween = (engine: StudioEngine, fromX: number, fromY: number, toX: number, toY: number) => {
    const rect = getRect();
    if (!rect || rect.width <= 0 || rect.height <= 0) return;
    const ndc = (x: number, y: number) => [((x - rect.left) / rect.width) * 2 - 1, -(((y - rect.top) / rect.height) * 2 - 1)];
    const [fx, fy] = ndc(fromX, fromY);
    const [tx, ty] = ndc(toX, toY);
    engine.dragSelection(fx, fy, tx, ty, scopeNow());
  };

  const applySelectTransform = (
    engine: StudioEngine,
    action: 'move' | 'turn' | 'scale',
    fromX: number,
    fromY: number,
    toX: number,
    toY: number
  ) => {
    if (action === 'move') dragSelectionBetween(engine, fromX, fromY, toX, toY);
    else if (action === 'turn') engine.rotateTrackball(toX - fromX, toY - fromY, scopeNow());
    else engine.scaleAxis('uniform', Math.exp(-(toY - fromY) * 0.006), scopeNow(), false);
  };

  const pinchValues = () => {
    const pts: { x: number; y: number }[] = Array.from(selectPointersRef.current.values());
    const [a, b] = pts;
    return {
      dist: Math.hypot(b.x - a.x, b.y - a.y),
      angle: Math.atan2(b.y - a.y, b.x - a.x),
      midX: (a.x + b.x) / 2,
      midY: (a.y + b.y) / 2,
    };
  };

  const updateLassoPath = (points: { x: number; y: number }[]) => {
    lassoPathRef.current?.setAttribute('points', points.map((p) => `${p.x},${p.y}`).join(' '));
  };

  const finishGesture = (engine: StudioEngine) => {
    const g = selectGestureRef.current;
    if (g.kind === 'transform' || (g.kind === 'pinch' && g.onSelection)) {
      // What people expect of a thing on a floor: let go and it sits on the
      // floor. This only ever lifts, so a model raised into the air stays up.
      // The drawing canvas is a surface you place where you like, so it is
      // never pulled back to the ground; only real models are.
      if (keepModelsOnGround && scopeNow() === 'model' && !engine.isCanvasSelected() && engine.liftOntoGround('model')) {
        showGestureToast('Set down on the ground', 'Undo puts it back');
      }
      engine.endTransform();
    }
    if (g.kind === 'lasso') setIsLassoVisible(false);
  };

  const handleSelectPointerDown = (e: React.PointerEvent<HTMLDivElement>, engine: StudioEngine): boolean => {
    if (e.pointerType === 'mouse' && (e.button === 1 || e.button === 2 || e.altKey || isPanMode)) return false;
    const isTouch = e.pointerType === 'touch';
    if (e.pointerType === 'pen') lastPenEventTimeRef.current = Date.now();
    // Palm rejection: a finger landing while the pen is down, or just after, is
    // ignored. Time-based only: the hover flag can stay set long after the pen
    // is put away, which would make every finger tap do nothing.
    if (isTouch && Date.now() - lastPenEventTimeRef.current < 500) return true;
    if (isTouch && !isStylusDetected) document.documentElement.dataset.fingerDraw = 'true'; // one finger draws the loop: the turn ball turns the view

    try {
      (e.target as HTMLElement).setPointerCapture(e.pointerId);
    } catch (_) {}
    selectPointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (selectPointersRef.current.size === 2) {
      const g = selectGestureRef.current;
      const onSelection =
        (g.kind === 'pending' && g.onSelection) || (g.kind === 'transform');
      if (g.kind === 'lasso') setIsLassoVisible(false);
      if (onSelection && g.kind !== 'transform') engine.beginTransform(scopeNow());
      const v = pinchValues();
      selectGestureRef.current = { kind: 'pinch', onSelection, lastDist: v.dist, lastAngle: v.angle, lastMidX: v.midX, lastMidY: v.midY };
      return true;
    }
    if (selectPointersRef.current.size > 2) return true;

    const isPen = e.pointerType === 'pen';
    // Owner 2026-11-20 ('what is the Select button even for?'): the pen pressed on what is picked moves it, like a finger.
    const onSelection = isOverSelection(engine, e.clientX, e.clientY, isTouch || isPen ? 16 : 6);
    if (selectionMode === 'unpick') {
      // Deselect: touching a picked line lets go of it; dragging over several lets go of each.
      selectGestureRef.current = { kind: 'unpick', pointerId: e.pointerId };
      unpickAt(engine, e.clientX, e.clientY, e.pointerType !== 'mouse');
      return true;
    }
    if (selectionMode === 'lasso' && (!onSelection || isPen)) {
      const p = toContainerPoint(e.clientX, e.clientY);
      selectGestureRef.current = { kind: 'lasso', pointerId: e.pointerId, points: [p] };
      updateLassoPath([p]);
      setIsLassoVisible(true);
      return true;
    }
    selectGestureRef.current = {
      kind: 'pending',
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      lastX: e.clientX,
      lastY: e.clientY,
      onSelection,
    };
    return true;
  };

  const handleSelectPointerMove = (e: React.PointerEvent<HTMLDivElement>, engine: StudioEngine): boolean => {
    const g = selectGestureRef.current;
    const tracked = selectPointersRef.current.get(e.pointerId);
    if (!tracked) {
      // Hover: show a move cursor over the selection.
      if (e.pointerType === 'mouse' && containerRef.current) {
        containerRef.current.style.cursor = isOverSelection(engine, e.clientX, e.clientY, 6) ? 'move' : '';
      }
      return g.kind !== 'idle';
    }
    tracked.x = e.clientX;
    tracked.y = e.clientY;

    if (g.kind === 'pinch') {
      if (selectPointersRef.current.size < 2) return true;
      const v = pinchValues();
      const dMidX = v.midX - g.lastMidX;
      const dMidY = v.midY - g.lastMidY;
      if (g.onSelection) {
        if (g.lastDist > 4 && v.dist > 4) engine.scaleAxis('uniform', Math.max(0.5, Math.min(2, v.dist / g.lastDist)), scopeNow(), false);
        let dAngle = v.angle - g.lastAngle;
        while (dAngle > Math.PI) dAngle -= Math.PI * 2;
        while (dAngle < -Math.PI) dAngle += Math.PI * 2;
        engine.rotateAroundViewAxis(dAngle, scopeNow());
        dragSelectionBetween(engine, g.lastMidX, g.lastMidY, v.midX, v.midY);
      } else {
        engine.zoom((g.lastDist - v.dist) * 2.2);
        engine.pan(dMidX * 1.2, dMidY * 1.2);
      }
      g.lastDist = v.dist;
      g.lastAngle = v.angle;
      g.lastMidX = v.midX;
      g.lastMidY = v.midY;
      return true;
    }

    if (g.kind === 'unpick' && g.pointerId === e.pointerId) {
      unpickAt(engine, e.clientX, e.clientY, e.pointerType !== 'mouse');
      return true;
    }

    if (g.kind === 'lasso' && g.pointerId === e.pointerId) {
      const p = toContainerPoint(e.clientX, e.clientY);
      const last = g.points[g.points.length - 1];
      if (Math.hypot(p.x - last.x, p.y - last.y) >= 4) {
        g.points.push(p);
        updateLassoPath(g.points);
      }
      return true;
    }

    if (g.kind === 'pending' && g.pointerId === e.pointerId) {
      const isPen = e.pointerType === 'pen';
      // Owner 2026-11-20: a pen tap wobbles a little; at 6 px it turned into a tiny loop that picked nothing.
      const threshold = isPen ? 14 : (e.pointerType === 'touch' ? DRAG_THRESHOLD_TOUCH : DRAG_THRESHOLD_MOUSE);
      if (Math.hypot(e.clientX - g.startX, e.clientY - g.startY) < threshold) return true;

      // Pen off the selection draws a loop to pick lines; pen on the selection moves it (below, like a finger).
      // Owner 2026-11-21 ('can't select but tapping'): a finger dragged from empty space draws the loop too; a finger
      // dragged from a line or form still picks and moves it. The view turns with the turn ball instead.
      const fingerOnEmpty = (() => {
        if (e.pointerType !== 'touch' || g.onSelection) return false;
        const rect = getRect();
        const point = rect ? getSafeNormalizedPoint(g.startX, g.startY, rect) : null;
        return !!point && engine.pickSelectable(point.x, point.y, PICK_RADIUS_TOUCH) === null;
      })();
      if ((isPen && !g.onSelection) || fingerOnEmpty) {
        const p1 = toContainerPoint(g.startX, g.startY);
        const p2 = toContainerPoint(e.clientX, e.clientY);
        selectGestureRef.current = { kind: 'lasso', pointerId: e.pointerId, points: [p1, p2] };
        updateLassoPath([p1, p2]);
        setIsLassoVisible(true);
        return true;
      }

      let grab = g.onSelection;
      // Grab-and-drag: pressing on something new picks it and moves it in one motion.
      if (!grab && (autoSelect || targetScope !== 'all')) {
        grab = selectAtPoint(engine, g.startX, g.startY, e.pointerType === 'touch', false, false, false);
      }
      if (grab && !engine.getSelectionSummary(scopeNow()).isEmpty) {
        startSelectTransform(engine, e.pointerId, g.startX, g.startY, dragActionForMode(e.shiftKey));
      } else {
        selectGestureRef.current = {
          kind: 'camera',
          pointerId: e.pointerId,
          lastX: g.startX,
          lastY: g.startY,
          pan: e.shiftKey || e.buttons === 4,
        };
      }
    }

    const active = selectGestureRef.current;
    if (active.kind === 'transform' && active.pointerId === e.pointerId) {
      applySelectTransform(engine, active.action, active.lastX, active.lastY, e.clientX, e.clientY);
      active.lastX = e.clientX;
      active.lastY = e.clientY;
      return true;
    }
    if (active.kind === 'camera' && active.pointerId === e.pointerId) {
      const dx = e.clientX - active.lastX;
      const dy = e.clientY - active.lastY;
      if (active.pan) engine.pan(dx * 1.2, dy * 1.2);
      else engine.orbit(dx * 1.2, dy * 1.2);
      active.lastX = e.clientX;
      active.lastY = e.clientY;
      return true;
    }
    return true;
  };

  const handleSelectPointerUp = (e: React.PointerEvent<HTMLDivElement>, engine: StudioEngine): boolean => {
    if (!selectPointersRef.current.has(e.pointerId)) return false;
    try {
      (e.target as HTMLElement).releasePointerCapture(e.pointerId);
    } catch (_) {}
    selectPointersRef.current.delete(e.pointerId);
    const g = selectGestureRef.current;
    const remaining = selectPointersRef.current.size;

    if (g.kind === 'pinch') {
      if (remaining < 2) {
        finishGesture(engine);
        selectGestureRef.current = remaining === 0 ? { kind: 'idle' } : { kind: 'finished' };
      }
      return true;
    }
    if (remaining > 0 && g.kind === 'finished') return true;

    if (g.kind === 'pending' && g.pointerId === e.pointerId && e.type !== 'pointercancel') {
      selectAtPoint(engine, g.startX, g.startY, e.pointerType === 'touch' || e.pointerType === 'pen', e.shiftKey);
    } else if (g.kind === 'lasso' && g.pointerId === e.pointerId) {
      const lassoScope = scopeNow() === 'model' ? 'model' : 'selected_strokes';
      const result = g.points.length >= 3 ? engine.lassoSelect(g.points, lassoScope) : { count: 0, type: 'none' as const };
      if (result.count > 0) {
        if (lassoScope === 'selected_strokes') setScopeNow('selected_strokes');
        else onSelectModel?.((result as { ids: string[] }).ids[0] ?? null);
        // Owner 2026-11-18: no dark tip box over the gizmo (the outline's label names what is picked).
        announceSelection();
        triggerHaptic(20);
      } else {
        showGestureToast('Nothing inside the loop', engine.paperrocketsStage ? 'A loaded picture is locked. Draw a loop around lines you drew.' : 'Draw a loop around the lines you want');
      }
    } else if (g.kind === 'transform') {
      triggerHaptic(10);
    }

    finishGesture(engine);
    if (remaining === 0) selectGestureRef.current = { kind: 'idle' };
    return true;
  };

  // Leaving the Select tool mid-gesture must not leave a transform open.
  useEffect(() => {
    if (isSelectTool) return;
    const engine = engineRef.current;
    if (engine) finishGesture(engine);
    selectGestureRef.current = { kind: 'idle' };
    selectPointersRef.current.clear();
    if (containerRef.current) containerRef.current.style.cursor = '';
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isSelectTool]);

  const drawPenTail = (e: React.PointerEvent<HTMLDivElement>, engine: StudioEngine) => {
    const tail = penTailRef.current;
    if (!tail) return;
    const lineTool = tool === 'brush' || tool === 'free_brush';
    // Off for the ruler and for Steady Stroke, where the gap between pen and line is the point.
    if (!penPrediction || !lineTool || brushSettings.straightLineMode || (brushSettings.steadyStrokeLevel ?? 0) > 0) {
      tail.clear();
      return;
    }
    const tip = engine.getActiveStrokeTip(brushSettings);
    const rect = getRect();
    if (!tip || !rect) {
      tail.clear();
      return;
    }
    const native = e.nativeEvent as PointerEvent;
    const predicted = typeof native.getPredictedEvents === 'function' ? native.getPredictedEvents() : [];
    tail.draw(
      tip,
      { x: e.clientX - rect.left, y: e.clientY - rect.top },
      predicted.map((p) => ({ x: p.clientX - rect.left, y: p.clientY - rect.top })),
      brushSettings.color,
      brushSettings.opacity ?? 1,
      tip.widthPx
    );
  };

  // A quick tap in empty space with a drawing tool lets go of the selected canvas or model (the Select tool already does this).
  const tapStartRef = useRef<{ id: number; x: number; y: number; t: number } | null>(null);

  // Sheet change marks (owner 2026-11-30, from Sketch 3D): double tap a sheet; the finger or mouse then drags the marks.
  const sheetDragRef = useRef<{ id: number; drag: SheetDrag; x: number; y: number; moved: boolean } | null>(null);
  const mouseClickRef = useRef<{ time: number; x: number; y: number } | null>(null);
  openMarksRef.current = (sheet) => {
    const engine = engineRef.current;
    if (!engine) return;
    if (engine.getDrawingPlane() !== sheet) engine.setActiveSheet(sheet);
    openSheetChange(sheet);
    triggerHaptic(25); // no toast: it would cover the To ground and Done bar
  };
  // Picking up another tool puts the marks away.
  useEffect(() => { closeSheetChange(); }, [tool]);
  const endSheetDrag = (cancel: boolean) => {
    const held = sheetDragRef.current;
    if (!held) return;
    sheetDragRef.current = null;
    held.drag.end(cancel);
    showSheetChangeTip(null);
  };
  /** True when the finger or mouse went down on the sheet or one of its marks. The pen only draws: it puts the marks away. */
  const sheetMarksDown = (e: React.PointerEvent<HTMLDivElement>, engine: StudioEngine): boolean => {
    const sheet = getSheetChange();
    if (!sheet) return false;
    if (e.pointerType === 'pen') { endSheetDrag(true); closeSheetChange(); return false; }
    const held = sheetDragRef.current;
    if (held) {
      if (held.moved) return true; // other fingers wait while a mark is being dragged
      // A second finger before anything moved: the two fingers zoom the view as usual.
      endSheetDrag(true);
      touchPointersRef.current.set(held.id, { x: held.x, y: held.y });
      return false;
    }
    if (touchPointersRef.current.size > 0 || (e.pointerType === 'mouse' && (e.button !== 0 || e.altKey))) return false;
    if (e.pointerType === 'touch' && Date.now() - lastPenEventTimeRef.current < 500) return false;
    const hit = hitSheet(engine, sheet, e.clientX, e.clientY, e.pointerType === 'touch');
    if (!hit) return false;
    try { (e.target as HTMLElement).setPointerCapture(e.pointerId); } catch (_) {}
    sheetDragRef.current = { id: e.pointerId, drag: startSheetDrag(engine, sheet, hit, e.clientX, e.clientY), x: e.clientX, y: e.clientY, moved: false };
    triggerHaptic(10);
    return true;
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    tapStartRef.current = { id: e.pointerId, x: e.clientX, y: e.clientY, t: performance.now() };
    e.preventDefault();
    refreshRect();
    const engine = engineRef.current;
    if (!engine) return;
    // A finger or pen on an added light's dot moves that light (before drawing or selecting).
    {
      const lights = engine.lightingController?.addedLights;
      const rect = getRect();
      if (lights && rect && !lightDragRef.current) {
        const c = getNormalizedCoords(e);
        const id = lights.pick(c.x, c.y, engine.camera, rect.width, rect.height, e.pointerType === 'mouse' ? 16 : 30);
        if (id !== null && lights.beginDrag(id, c.x, c.y, engine.camera)) {
          try { (e.target as HTMLElement).setPointerCapture(e.pointerId); } catch (_) {}
          lightDragRef.current = e.pointerId;
          lightTapRef.current = { id, x: e.clientX, y: e.clientY, t: performance.now() };
          triggerHaptic(15);
          return;
        }
      }
    }
    if (sheetMarksDown(e, engine)) return;
    if (isSelectTool && handleSelectPointerDown(e, engine)) return;

    // =========================================================================
    // 1. HARDWARE BRANCH: STYLUS / PEN (STRICTLY DRAWING / MANIPULATION)
    // =========================================================================
    if (e.pointerType === 'pen') {
      try {
        (e.target as HTMLElement).setPointerCapture(e.pointerId);
      } catch (_) {}

      lastPenEventTimeRef.current = Date.now();
      activePenIdRef.current = e.pointerId;
      delete document.documentElement.dataset.fingerDraw; // a pen is drawing: fingers move the view, the gizmo hides again
      touchPointersRef.current.clear(); // Drop any concurrent touch/palm touches
      setIsOrbiting(false); // Hard guarantee: stylus never triggers orbit

      setIsStylusDetected(true);
      // REDO_PLAN step 6: the first time a pen touches the screen, say once what fingers do now.
      try {
        if (localStorage.getItem('remix3d.penHintShown') !== 'true') {
          localStorage.setItem('remix3d.penHintShown', 'true');
          showGestureToast('Pen found', 'Pen draws. One finger turns the view, two fingers zoom.');
        }
      } catch (_) {}
      onStylusDetected?.(true);
      lastStylusHoverPos.current.x = e.clientX;
      lastStylusHoverPos.current.y = e.clientY;

      // S-Pen / Stylus Hardware Barrel / Side-Button Event (button 2 or buttons 2 or button 5 or buttons 32)
      // A bit mask: pen on glass plus the button reports buttons 3, not 2.
      const isStylusSideButton =
        e.button === 2 || (e.buttons & 2) !== 0 || e.button === 5 || (e.buttons & 32) !== 0;

      if (isStylusSideButton) {
        penButtonHeldRef.current = true;
        if (!disableContextMenu) {
          triggerHaptic(20);
          openPenSizePopup();
        }
        return;
      }

      const coords = getNormalizedCoords(e);
      isPenDrawingRef.current = true;
      isPointerDown.current = true;
      activeDrawingPointerIdRef.current = e.pointerId;
      strokeStartTime.current = performance.now();
      lastNormalizedPos.current.x = coords.x;
      lastNormalizedPos.current.y = coords.y;
      lastPointerPos.current.x = e.clientX;
      lastPointerPos.current.y = e.clientY;

      // Ruler / Straight Line Drag Setup
      if (brushSettings.straightLineMode) {
        setRulerDrag({
          startX: e.clientX,
          startY: e.clientY,
          currentX: e.clientX,
          currentY: e.clientY,
          active: true,
        });
      }

      // Brush DNA Picker tool (Clones complete 3D stroke DNA and returns to Brush mode)
      if (tool === 'brush_picker') {
        const dna = engine.sampleHolisticDNA(coords.x, coords.y, e.clientX, e.clientY);
        if (dna) {
          if (onUpdateBrushSettings) {
            onUpdateBrushSettings({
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
            });
          }
          if (onColorPick) {
            onColorPick(dna.colorHex);
          }
          onSelectTool?.('brush');
          triggerHaptic(30);
          showGestureToast(
            'Brush look copied',
            `${dna.colorHex} • back to Brush`
          );
        }
        return;
      }

      // Paint & Finish Eyedropper tool
      if (tool === 'paint_picker' || tool === 'eyedropper') {
        const sampledColor = engine.sampleColorAtScreen(coords.x, coords.y, e.clientX, e.clientY);
        if (sampledColor) {
          if (onColorPick) {
            onColorPick(sampledColor);
          }
          // Check if a 3D model mesh with material was hit to sample PBR finish
          const modelHit = engine.raycastModel(coords.x, coords.y);
          if (modelHit && modelHit.hit && modelHit.mesh && onUpdateBrushSettings) {
            const m = modelHit.mesh.material as any;
            if (m) {
              onUpdateBrushSettings({
                color: sampledColor,
                roughness: typeof m.roughness === 'number' ? m.roughness : brushSettings.roughness,
                metalness: typeof m.metalness === 'number' ? m.metalness : brushSettings.metalness,
              });
            }
          } else if (onUpdateBrushSettings) {
            onUpdateBrushSettings({ color: sampledColor });
          }
          triggerHaptic(25);
          showGestureToast('Paint Sampled', sampledColor.toUpperCase());
        }
        return;
      }

      // Liquify Tool
      if (tool === 'liquify') {
        engine.startLiquifySession();
        return;
      }

      // Standard Painting action
      const pressure = e.pressure > 0 ? e.pressure : 1.0;
      engine.startStroke(coords.x, coords.y, brushSettings, tool, activeLayer, pressure, symmetry);

      cancelPenHold();
      if (!disableContextMenu) {
        const pointerId = e.pointerId;
        const holdTool = tool;
        penHoldRef.current = {
          x: e.clientX,
          y: e.clientY,
          timer: setTimeout(() => {
            const hold = penHoldRef.current;
            penHoldRef.current = null;
            if (!hold || !isPenDrawingRef.current || activeDrawingPointerIdRef.current !== pointerId) return;
            isPenDrawingRef.current = false;
            isPointerDown.current = false;
            activeDrawingPointerIdRef.current = null;
            const eng = engineRef.current;
            // The eraser has already removed what it touched: keep that as a normal undo step.
            // A brush has only made a dot, which the hold did not mean: throw it away.
            if (holdTool === 'eraser') eng?.endStroke(brushSettings, holdTool, activeLayer.id, symmetry);
            else eng?.cancelStroke();
            eng?.hideCursor();
            penTailRef.current?.clear();
            setRulerDrag(null);
            triggerHaptic(20);
            openPenSizePopup();
          }, PEN_HOLD_MS),
        };
      }
      return;
    }

    // =========================================================================
    // 2. HARDWARE BRANCH: TOUCH (CAMERA NAVIGATION OR FINGER DRAWING)
    // =========================================================================
    if (e.pointerType === 'touch') {
      // Owner 2026-11-20: drawing with a finger, so one finger can no longer turn the view: show the navigation gizmo.
      if (fingerNeedsBall) document.documentElement.dataset.fingerDraw = 'true';
      const now = Date.now();
      const isPenNear =
        activePenIdRef.current !== null ||
        (now - lastPenEventTimeRef.current < 450);

      // Reject palms during pen contact and recent hover. Android may omit
      // pointerleave when the pen is put away, so hover must expire by time.
      if (isPenNear || isPenDrawingRef.current) {
        return;
      }

      // Drawing Intent Locking: Only drop touch if STYLUS/PEN was actively drawing
      if (
        isStylusDetected &&
        (activeDrawingPointerIdRef.current !== null || performance.now() < drawingIntentUntilRef.current)
      ) {
        return;
      }

      // Bezel Edge Palm Rejection: curved bezel on Galaxy S25 Ultra registers edge taps outside active canvas
      const containerBounds = containerRef.current?.getBoundingClientRect();
      if (containerBounds) {
        const edgeThreshold = 16;
        if (
          e.clientX < containerBounds.left + edgeThreshold ||
          e.clientX > containerBounds.right - edgeThreshold ||
          e.clientY < containerBounds.top + edgeThreshold ||
          e.clientY > containerBounds.bottom - edgeThreshold
        ) {
          return;
        }
      }

      const sheetGestures = sheetGesturesRef.current!;
      const drawTool = tool === 'brush' || tool === 'eraser';
      if (sheetGestures.down(e, touchPointersRef.current.size, fingerPenMode && !getSheetChange(), drawTool)) return;

      try {
        (e.target as HTMLElement).setPointerCapture(e.pointerId);
      } catch (_) {}

      // The first finger of a new gesture is the primary pointer. If fingers are still on the
      // list then, their lift was missed (leaving the window, a cancelled touch): forget them,
      // or the view stays stuck in two/three-finger mode and one finger does nothing.
      if (e.isPrimary && touchPointersRef.current.size > 0) clearStaleTouches();
      touchPointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      sheetGestures.noteTouch(e);
      const touchCount = touchPointersRef.current.size;

      // 3-Finger Gesture: track start coordinates for dynamic FOV / Projection shift
      if (touchCount === 3) {
        if (isPointerDown.current) {
          isPointerDown.current = false;
          engine.cancelStroke();
        }
        threeFingerStartY.current = e.clientY;
        threeFingerStartX.current = e.clientX;
        threeFingerStartTime.current = performance.now();
        threeFingerInitialFov.current = engine.getFov();
        setIsOrbiting(false);
        return;
      }

      // 2-Finger Multi-Touch: Pinch Zoom & Pan
      if (touchCount === 2) {
        // Two fingers down: the last finger to lift must not count as a one-finger tap.
        oneFingerTouchStartRef.current.time = 0;
        if (isPointerDown.current) {
          isPointerDown.current = false;
          engine.cancelStroke();
        }
        if (readTouchPair()) {
          const [p0, p1] = touchPairScratch.current;
          initialPinchDistRef.current = Math.hypot(p1.x - p0.x, p1.y - p0.y);
          twoHandOrbitRef.current = isTwoHandSpan(initialPinchDistRef.current);
          lastTouchMidpointRef.current = {
            x: (p0.x + p1.x) / 2,
            y: (p0.y + p1.y) / 2,
          };
        }
        setIsOrbiting(false);
        return;
      }

      // 1-Finger Touch: Selection, Finger Drawing (if fingerPenMode is ON and NO stylus is detected) or Camera Orbit
      if (touchCount === 1) {
        const coords = getNormalizedCoords(e);

        // Draw with finger (Settings) decides, even on a device that has seen a pen (owner 2026-11-18: pen mislaid,
        // the switch would not turn on). It is off unless turned on, so a pen user's palm still only moves the view.
        const allowFingerDraw = fingerPenMode && !engine.isDrawingLocked() && !getSheetChange();

        if (allowFingerDraw) {
          isPointerDown.current = true;
          strokeStartTime.current = performance.now();
          lastNormalizedPos.current.x = coords.x;
          lastNormalizedPos.current.y = coords.y;
          lastPointerPos.current.x = e.clientX;
          lastPointerPos.current.y = e.clientY;
          engine.startStroke(coords.x, coords.y, brushSettings, tool, activeLayer, 1.0, symmetry);
          setIsOrbiting(false);
        } else {
          setIsOrbiting(true);
          lastPointerPos.current.x = e.clientX;
          lastPointerPos.current.y = e.clientY;
          oneFingerTouchStartRef.current = { time: performance.now(), x: e.clientX, y: e.clientY };
          // Hold still = pin the turn point (fingers only; the pen has its own hold menu).
          cancelFingerHold();
          fingerHoldRef.current = {
            x: e.clientX,
            y: e.clientY,
            timer: setTimeout(() => {
              const hold = fingerHoldRef.current;
              fingerHoldRef.current = null;
              if (!hold || touchPointersRef.current.size !== 1) return;
              if (!readPinSetting()) return;
              const result = pinOrbitPoint(engine, hold.x, hold.y);
              if (result === 'none') return;
              triggerHaptic(30);
              showGestureToast(result === 'pinned' ? 'Turning around this point' : 'Point unpinned');
            }, FINGER_HOLD_MS),
          };
        }
      }
      return;
    }

    // =========================================================================
    // 3. HARDWARE BRANCH: MOUSE (DESKTOP WORKFLOW)
    // =========================================================================
    if (e.pointerType === 'mouse') {
      try {
        (e.target as HTMLElement).setPointerCapture(e.pointerId);
      } catch (_) {}

      if (e.button === 2) {
        isRightClickDown.current = true;
        rightClickDragDistance.current = 0;
      }

      const coords = getNormalizedCoords(e);
      const isCameraAction =
        e.button === 2 ||
        e.button === 1 ||
        e.altKey ||
        cameraInteracting ||
        isPanMode ||
        // During a replay a plain drag turns the view; nothing can be drawn.
        engine.isDrawingLocked() ||
        // While a sheet's marks show, a drag off the sheet turns the view.
        !!getSheetChange();

      if (isCameraAction) {
        setIsOrbiting(true);
        lastPointerPos.current.x = e.clientX;
        lastPointerPos.current.y = e.clientY;
        return;
      }

      isPointerDown.current = true;
      strokeStartTime.current = performance.now();
      lastNormalizedPos.current.x = coords.x;
      lastNormalizedPos.current.y = coords.y;
      lastPointerPos.current.x = e.clientX;
      lastPointerPos.current.y = e.clientY;

      // Ruler / Straight Line Drag Setup
      if (brushSettings.straightLineMode) {
        setRulerDrag({
          startX: e.clientX,
          startY: e.clientY,
          currentX: e.clientX,
          currentY: e.clientY,
          active: true,
        });
      }

      if (tool === 'brush_picker') {
        const dna = engine.sampleHolisticDNA(coords.x, coords.y, e.clientX, e.clientY);
        if (dna) {
          if (onUpdateBrushSettings) {
            onUpdateBrushSettings({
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
            });
          }
          onColorPick?.(dna.colorHex);
          onSelectTool?.('brush');
          triggerHaptic(30);
          showGestureToast('Brush look copied', `${dna.colorHex} • back to Brush`);
        }
        return;
      }

      if (tool === 'liquify') {
        engine.startLiquifySession();
        return;
      }

      engine.startStroke(coords.x, coords.y, brushSettings, tool, activeLayer, 1.0, symmetry);
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    const engine = engineRef.current;
    if (!engine) return;
    if (lightDragRef.current !== null) {
      if (lightDragRef.current === e.pointerId) {
        const c = getNormalizedCoords(e);
        engine.lightingController?.addedLights.dragTo(c.x, c.y, engine.camera);
      }
      return;
    }
    const heldMark = sheetDragRef.current;
    if (heldMark && heldMark.id === e.pointerId) {
      const words = heldMark.drag.move(e.clientX, e.clientY);
      if (words) {
        heldMark.moved = true;
        const finger = { x: e.clientX, y: e.clientY }, middle = heldMark.drag.turnsAbout;
        showSheetChangeTip(middle ? { text: words, ...acrossFromFinger(finger, middle), across: true } : { text: words, ...finger });
      }
      return;
    }
    if (isSelectTool && !isOrbitingRef.current && handleSelectPointerMove(e, engine)) return;
    // Sheet dots light up round the pen (owner 2026-11-28, from Z Sketch 3D): pen hover, mouse, or a drawing finger.
    updateSheetPen(engine.camera, tool === 'brush' && !isOrbitingRef.current ? getNormalizedCoords(e) : null);

    // Track 2D screen coordinates for cursor reticle preview (DOM-based, zero React re-renders)
    if (cursorGroupRef.current && (tool === 'brush' || tool === 'eraser') && !rulerDrag?.active) {
      // A hovering pen (not yet touching) shows no brush ring: it read as the app reacting
      // before the pen reached the glass. The ring appears on contact only.
      if (e.pointerType === 'pen' && (isPenDrawingRef.current || e.buttons === 0)) {
        if (cursorSvgRef.current) cursorSvgRef.current.style.display = 'none';
      } else if (e.pointerType === 'touch' && !fingerPenMode) {
        if (cursorSvgRef.current) cursorSvgRef.current.style.display = 'none';
      } else {
        const svg = cursorSvgRef.current;
        if (svg) svg.style.display = 'block';
        // Settings > Look > App size zooms the page: the pointer comes in screen pixels, the ring is drawn in zoomed ones.
        const r = svg?.getBoundingClientRect();
        const sx = r && r.width ? svg!.clientWidth / r.width : 1;
        const sy = r && r.height ? svg!.clientHeight / r.height : 1;
        cursorGroupRef.current.setAttribute('transform', `translate(${(e.clientX - (r?.left ?? 0)) * sx}, ${(e.clientY - (r?.top ?? 0)) * sy})`);
      }
    }
    if (rulerDrag?.active) {
      setRulerDrag((prev) => (prev ? { ...prev, currentX: e.clientX, currentY: e.clientY } : null));
    }

    // Auto-reveal camera navigation pod when cursor approaches bottom-right corner
    if (!isPointerDown.current) {
      const rect = getRect();
      if (rect) {
        const distFromRight = rect.right - e.clientX;
        const distFromBottom = rect.bottom - e.clientY;
        // Only fire when the pod is actually hidden: showNavPod sets React state
        // and resets a timer, and calling it on every hover sample re-rendered
        // this component at pointer frequency.
        if (distFromRight < 120 && distFromBottom < 220 && !isNavPodVisible) {
          showNavPod(3000);
        }
      }
    }

    // -----------------------------------------------------------------------
    // BRANCH 1: STYLUS / PEN MOVE (STRICT DRAWING, NO CAMERA INTERFERENCE)
    // -----------------------------------------------------------------------
    if (e.pointerType === 'pen') {
      // Only a pen on the glass counts as found: a hovering S Pen must not stop the finger drawing.
      if (!isStylusDetected && (e.buttons & 1)) {
        setIsStylusDetected(true);
      }
      // Only a pen touching the glass counts as "pen is near". A hovering pen sends events
      // constantly; letting those count made every finger touch look like a palm.
      if (isPenDrawingRef.current || (e.buttons & 1) !== 0) lastPenEventTimeRef.current = Date.now();
      // S Pen button pressed while hovering (no pointerdown is sent then): the browser only
      // reports it as a change in `buttons` on a move. Open the Brush size popup on the press edge.
      const penButtonNow = (e.buttons & 2) !== 0 || (e.buttons & 32) !== 0;
      const penButtonBefore = penButtonHeldRef.current;
      penButtonHeldRef.current = penButtonNow;
      if (penButtonNow && !penButtonBefore && !isPenDrawingRef.current && getOpenSheet() !== 'size' && !disableContextMenu) {
        triggerHaptic(20);
        openPenSizePopup();
        return;
      }
      // Hard lock: stylus can never orbit. Guarded so a hover sweep does not
      // dispatch a state update on every one of its samples.
      if (isOrbiting) setIsOrbiting(false);
      lastStylusHoverPos.current.x = e.clientX;
      lastStylusHoverPos.current.y = e.clientY;

      const coords = getNormalizedCoords(e);

      if (isPenDrawingRef.current && isPointerDown.current) {
        const hold = penHoldRef.current;
        if (hold && Math.hypot(e.clientX - hold.x, e.clientY - hold.y) > PEN_HOLD_SLOP_PX) cancelPenHold();
        if (tool === 'liquify') {
          const deltaScreenX = coords.x - lastNormalizedPos.current.x;
          const deltaScreenY = coords.y - lastNormalizedPos.current.y;
          if (liquifySettings && (Math.abs(deltaScreenX) > 0.0001 || Math.abs(deltaScreenY) > 0.0001)) {
            engine.applyLiquifyAtScreen(coords.x, coords.y, deltaScreenX, deltaScreenY, liquifySettings);
          }
        } else {
          // Coalesced Hardware Sampling for Sub-Pixel Precision.
          // Fed in batch straight to the engine to update geometry only once per frame.
          const native = e.nativeEvent as any;
          const rect = getRect();
          let consumedCoalesced = false;

          if (native && typeof native.getCoalescedEvents === 'function' && rect) {
            const cEvents = native.getCoalescedEvents();
            if (cEvents && cEvents.length > 0) {
              const fallbackPressure = e.pressure > 0 ? e.pressure : 1.0;
              const batch: Array<{ x: number; y: number; pressure: number }> = [];
              for (let i = 0; i < cEvents.length; i++) {
                const ev = cEvents[i];
                const point = getSafeNormalizedPoint(ev.clientX, ev.clientY, rect);
                if (!point) continue;
                const pressure = ev.pressure > 0 ? ev.pressure : fallbackPressure;
                batch.push({ ...point, pressure });
              }
              if (batch.length > 0) {
                engine.addStrokePointsBatch(batch, brushSettings, tool, symmetry);
                consumedCoalesced = true;
              }
            }
          }

          if (!consumedCoalesced) {
            const pressure = e.pressure > 0 ? e.pressure : 1.0;
            engine.addStrokePoint(coords.x, coords.y, brushSettings, tool, pressure, symmetry);
          }
        }
        // Keep the brush ring under the pen while drawing, not only on hover.
        engine.updateCursor(coords.x, coords.y, brushSettings.size, brushSettings, tool);
        drawPenTail(e, engine);

        lastNormalizedPos.current.x = coords.x;
        lastNormalizedPos.current.y = coords.y;
        lastPointerPos.current.x = e.clientX;
        lastPointerPos.current.y = e.clientY;
      } else {
        // Hovering: nothing is shown until the pen touches (see the ring note above).
        engine.hideCursor();
      }
      return;
    }

    // -----------------------------------------------------------------------
    // BRANCH 2: TOUCH MOVE (CAMERA OR FINGER DRAW)
    // -----------------------------------------------------------------------
    if (e.pointerType === 'touch') {
      if (sheetGesturesRef.current?.move(e)) return;
      if (activePenIdRef.current !== null) return;

      const p = touchPointersRef.current.get(e.pointerId);
      // A palm rejected on pointerdown stays rejected for its whole contact.
      if (!p) return;
      p.x = e.clientX;
      p.y = e.clientY;

      const touchCount = touchPointersRef.current.size;
      const fingerHold = fingerHoldRef.current;
      if (fingerHold && (touchCount !== 1 || Math.hypot(e.clientX - fingerHold.x, e.clientY - fingerHold.y) > FINGER_HOLD_SLOP_PX)) {
        cancelFingerHold();
      }

      // 3-Finger Gesture: vertical swipe changes the camera lens width
      if (touchCount === 3 && threeFingerStartY.current !== null) {
        const deltaY = e.clientY - threeFingerStartY.current;
        const newFov = Math.round(
          Math.max(10, Math.min(110, threeFingerInitialFov.current + deltaY * 0.22))
        );
        engine.setFov(newFov);
        // Only re-render the toast when the displayed integer actually changes;
        // a slow drag otherwise fires a state update per touch sample.
        if (newFov !== lastToastFovRef.current) {
          lastToastFovRef.current = newFov;
          showGestureToast(`Lens: ${newFov}°`, getFovDescription(newFov));
        }
        return;
      }

      // 2-Finger Multi-Touch: Pinch-Zoom & Pan
      if (touchCount === 2) {
        if (!readTouchPair()) return;
        const [p0, p1] = touchPairScratch.current;
        const dist = Math.hypot(p1.x - p0.x, p1.y - p0.y);
        const midX = (p0.x + p1.x) / 2;
        const midY = (p0.y + p1.y) / 2;

        // Zoom works in both modes: far-apart hands rotate AND zoom, one hand pans AND zooms.
        if (initialPinchDistRef.current !== null) {
          const deltaDist = initialPinchDistRef.current - dist;
          engine.zoom(deltaDist * 2.2);
        }
        initialPinchDistRef.current = dist;

        const lastMid = lastTouchMidpointRef.current;
        if (lastMid) {
          if (twoHandOrbitRef.current) {
            engine.orbit((midX - lastMid.x) * 1.2, (midY - lastMid.y) * 1.2);
          } else {
            engine.pan((midX - lastMid.x) * 1.2, (midY - lastMid.y) * 1.2);
          }
          lastMid.x = midX;
          lastMid.y = midY;
        } else {
          lastTouchMidpointRef.current = { x: midX, y: midY };
        }
        return;
      }

      // 1-Finger Drawing or Camera Orbit
      if (touchCount === 1) {
        const coords = getNormalizedCoords(e);
        const allowFingerDraw = fingerPenMode;
        if (allowFingerDraw && isPointerDown.current) {
          const native = e.nativeEvent as any;
          const rect = getRect();
          let consumedCoalesced = false;

          if (native && typeof native.getCoalescedEvents === 'function' && rect) {
            const cEvents = native.getCoalescedEvents();
            if (cEvents && cEvents.length > 0) {
              const batch: Array<{ x: number; y: number; pressure: number }> = [];
              for (let i = 0; i < cEvents.length; i++) {
                const ev = cEvents[i];
                const point = getSafeNormalizedPoint(ev.clientX, ev.clientY, rect);
                if (!point) continue;
                batch.push({ ...point, pressure: 1.0 });
              }
              if (batch.length > 0) {
                engine.addStrokePointsBatch(batch, brushSettings, tool, symmetry);
                consumedCoalesced = true;
              }
            }
          }

          if (!consumedCoalesced) {
            engine.addStrokePoint(coords.x, coords.y, brushSettings, tool, 1.0, symmetry);
          }
          lastNormalizedPos.current.x = coords.x;
          lastNormalizedPos.current.y = coords.y;
          lastPointerPos.current.x = e.clientX;
          lastPointerPos.current.y = e.clientY;
        } else if (isOrbitingRef.current) {
          const deltaX = e.clientX - lastPointerPos.current.x;
          const deltaY = e.clientY - lastPointerPos.current.y;
          if (isPanMode || cameraInteracting) {
            engine.pan(deltaX * 1.2, deltaY * 1.2);
          } else {
            engine.orbit(deltaX * 1.2, deltaY * 1.2);
          }
          lastPointerPos.current.x = e.clientX;
          lastPointerPos.current.y = e.clientY;
        }
      }
      return;
    }

    // -----------------------------------------------------------------------
    // BRANCH 3: MOUSE MOVE
    // -----------------------------------------------------------------------
    if (e.pointerType === 'mouse') {
      const coords = getNormalizedCoords(e);
      if (isOrbitingRef.current) {
        const deltaX = e.clientX - lastPointerPos.current.x;
        const deltaY = e.clientY - lastPointerPos.current.y;

        if (isRightClickDown.current) {
          rightClickDragDistance.current += Math.hypot(deltaX, deltaY);
        }

        if (e.buttons === 4 || e.shiftKey || isPanMode) {
          engine.pan(deltaX * 1.2, deltaY * 1.2);
        } else {
          engine.orbit(deltaX * 1.2, deltaY * 1.2);
        }

        lastPointerPos.current.x = e.clientX;
        lastPointerPos.current.y = e.clientY;
        return;
      }

      if (isPointerDown.current) {
        if (tool === 'liquify') {
          const deltaScreenX = coords.x - lastNormalizedPos.current.x;
          const deltaScreenY = coords.y - lastNormalizedPos.current.y;
          if (liquifySettings && (Math.abs(deltaScreenX) > 0.0001 || Math.abs(deltaScreenY) > 0.0001)) {
            engine.applyLiquifyAtScreen(coords.x, coords.y, deltaScreenX, deltaScreenY, liquifySettings);
          }
        } else {
          const native = e.nativeEvent as any;
          const rect = getRect();
          let consumedCoalesced = false;

          if (native && typeof native.getCoalescedEvents === 'function' && rect) {
            const cEvents = native.getCoalescedEvents();
            if (cEvents && cEvents.length > 0) {
              const batch: Array<{ x: number; y: number; pressure: number }> = [];
              for (let i = 0; i < cEvents.length; i++) {
                const ev = cEvents[i];
                const point = getSafeNormalizedPoint(ev.clientX, ev.clientY, rect);
                if (!point) continue;
                batch.push({ ...point, pressure: 1.0 });
              }
              if (batch.length > 0) {
                engine.addStrokePointsBatch(batch, brushSettings, tool, symmetry);
                consumedCoalesced = true;
              }
            }
          }

          if (!consumedCoalesced) {
            engine.addStrokePoint(coords.x, coords.y, brushSettings, tool, 1.0, symmetry);
          }
        }
        // Keep the brush ring under the pen while drawing, not only on hover.
        engine.updateCursor(coords.x, coords.y, brushSettings.size, brushSettings, tool);
        lastNormalizedPos.current.x = coords.x;
        lastNormalizedPos.current.y = coords.y;
        lastPointerPos.current.x = e.clientX;
        lastPointerPos.current.y = e.clientY;
      } else {
        engine.updateCursor(coords.x, coords.y, brushSettings.size, brushSettings, tool);
      }
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    try {
      (e.target as HTMLElement).releasePointerCapture(e.pointerId);
    } catch (_) {}

    const engine = engineRef.current;
    if (lightDragRef.current !== null) {
      if (lightDragRef.current === e.pointerId) {
        lightDragRef.current = null;
        engine?.lightingController?.addedLights.endDrag();
        const tap = lightTapRef.current; lightTapRef.current = null;
        if (tap && Math.hypot(e.clientX - tap.x, e.clientY - tap.y) < 10 && performance.now() - tap.t < 600) {
          window.dispatchEvent(new CustomEvent(LIGHT_PICKED_EVENT, { detail: { id: tap.id } }));
        }
      }
      return;
    }
    if (sheetDragRef.current?.id === e.pointerId) { endSheetDrag(e.type === 'pointercancel'); return; }
    if (engine && handleSelectPointerUp(e, engine)) return;
    // Mouse: a click off the sheet puts its marks away; a double click on a sheet with the brush opens them.
    if (engine && e.pointerType === 'mouse' && e.button === 0 && e.type === 'pointerup') {
      const start = tapStartRef.current;
      const click = !!start && start.id === e.pointerId && Math.hypot(e.clientX - start.x, e.clientY - start.y) < 5 && performance.now() - start.t < 400;
      if (click && getSheetChange()) closeSheetChange();
      else if (click && tool === 'brush') {
        const last = mouseClickRef.current;
        mouseClickRef.current = { time: performance.now(), x: e.clientX, y: e.clientY };
        const rect = getRect();
        const point = rect ? getSafeNormalizedPoint(e.clientX, e.clientY, rect) : null;
        const sheet = point && last && performance.now() - last.time < 450 && Math.hypot(e.clientX - last.x, e.clientY - last.y) < 8
          ? engine.pickSheetAt(point.x, point.y) : null;
        if (sheet && isPointerDown.current) {
          // The two clicks are not dots: this one is dropped and the first one is undone.
          mouseClickRef.current = null;
          tapStartRef.current = null;
          isPointerDown.current = false;
          engine.cancelStroke();
          onUndoRef.current?.();
          openMarksRef.current?.(sheet);
          return;
        }
      }
    }
    {
      const start = tapStartRef.current;
      tapStartRef.current = null;
      if (
        engine && start && start.id === e.pointerId &&
        Math.hypot(e.clientX - start.x, e.clientY - start.y) < 10 &&
        performance.now() - start.t < 400 &&
        engine.getActiveSelectedModelId()
      ) {
        const rect = getRect();
        const point = rect ? getSafeNormalizedPoint(e.clientX, e.clientY, rect) : null;
        if (point && engine.pickSelectable(point.x, point.y, e.pointerType === 'touch' ? PICK_RADIUS_TOUCH : PICK_RADIUS_MOUSE) === null) {
          engine.setActiveSelectedModel(null);
          onSelectModel?.(null);
        }
      }
    }
    if (rulerDrag?.active) {
      setRulerDrag(null);
    }

    // -----------------------------------------------------------------------
    // BRANCH 1: STYLUS / PEN UP
    // -----------------------------------------------------------------------
    if (e.pointerType === 'pen') {
      cancelPenHold();
      penTailRef.current?.clear();
      lastPenEventTimeRef.current = Date.now();
      if (isPenDrawingRef.current) {
        isPenDrawingRef.current = false;
        isPointerDown.current = false;
        if (tool !== 'liquify') {
          engine?.endStroke(brushSettings, tool, activeLayer.id, symmetry);
        }
      }
      activePenIdRef.current = null;
      activeDrawingPointerIdRef.current = null;
      drawingIntentUntilRef.current = performance.now() + 150;
      setIsOrbiting(false);
      return;
    }

    // -----------------------------------------------------------------------
    // BRANCH 2: TOUCH UP
    // -----------------------------------------------------------------------
    if (e.pointerType === 'touch') {
      const tracked = touchPointersRef.current.size;
      const remainingAfter = touchPointersRef.current.has(e.pointerId) ? tracked - 1 : tracked;
      if (sheetGesturesRef.current?.up(e, remainingAfter)) return;
      const endedTouch = touchPointersRef.current.get(e.pointerId);
      cancelFingerHold();

      // Check 3-finger quick tap / horizontal swipe for Perspective <-> Orthographic toggle
      if (touchPointersRef.current.size === 3 && endedTouch && threeFingerStartX.current !== null && engine) {
        const dt = performance.now() - threeFingerStartTime.current;
        const dx = endedTouch.x - threeFingerStartX.current;
        const dy = threeFingerStartY.current !== null ? endedTouch.y - threeFingerStartY.current : 0;

        const isQuickTap = dt < 350 && Math.hypot(dx, dy) < 25;
        const isHorizSwipe = Math.abs(dx) > 60 && Math.abs(dy) < 40;

        if (isQuickTap) {
          const tapGap = performance.now() - lastThreeFingerTapTimeRef.current;
          if (tapGap < 450) {
            triggerHaptic(35);
            const newMode = engine.toggleProjectionMode();
            showGestureToast(
              newMode === 'orthographic' ? 'Flat View (Ortho)' : 'Perspective View',
              newMode === 'orthographic' ? 'Depth collapsed • Isometric precision' : 'Natural depth perspective'
            );
            lastThreeFingerTapTimeRef.current = 0;
          } else {
            lastThreeFingerTapTimeRef.current = performance.now();
          }
        } else if (isHorizSwipe) {
          triggerHaptic(25);
          const newMode = engine.toggleProjectionMode();
          showGestureToast(
            newMode === 'orthographic' ? 'Flat View' : 'Depth View',
            newMode === 'orthographic' ? 'Things stay the same size far away' : 'Far things look smaller'
          );
        }
      }

      touchPointersRef.current.delete(e.pointerId);

      if (touchPointersRef.current.size === 0) {
        setIsOrbiting(false);
        // 1-finger double tap on empty space = nearest straight view, whenever a finger is not drawing.
        if (tracked === 1 && endedTouch && engine && !fingerPenMode) {
          const beforeView = engine.getCameraViewState();
          const cardinal = doubleTapViewRef.current.onFingerUp(engine, endedTouch, oneFingerTouchStartRef.current);
          if (cardinal) {
            noteStraightView(cardinal, beforeView);
            triggerHaptic(35);
            showGestureToast(`Straight view: ${cardinal}`, 'Double tap again any time');
          }
        }
        if (fingerPenMode && isPointerDown.current) {
          isPointerDown.current = false;
          if (tool !== 'liquify') {
            engine?.endStroke(brushSettings, tool, activeLayer.id, symmetry);
          }
        }
        initialPinchDistRef.current = null;
        lastTouchMidpointRef.current = null;
        threeFingerStartY.current = null;
        threeFingerStartX.current = null;
        engine?.hideCursor();
      } else if (touchPointersRef.current.size === 1) {
        const remaining = Array.from(touchPointersRef.current.values())[0] as { x: number; y: number } | undefined;
        if (remaining) {
          lastPointerPos.current.x = remaining.x;
          lastPointerPos.current.y = remaining.y;
        }
        initialPinchDistRef.current = null;
        lastTouchMidpointRef.current = null;
        isPointerDown.current = false;
      } else if (touchPointersRef.current.size === 2) {
        if (readTouchPair()) {
          const [p0, p1] = touchPairScratch.current;
          initialPinchDistRef.current = Math.hypot(p1.x - p0.x, p1.y - p0.y);
          twoHandOrbitRef.current = isTwoHandSpan(initialPinchDistRef.current);
          lastTouchMidpointRef.current = {
            x: (p0.x + p1.x) / 2,
            y: (p0.y + p1.y) / 2,
          };
        }
      }
      return;
    }

    // -----------------------------------------------------------------------
    // BRANCH 3: MOUSE UP
    // -----------------------------------------------------------------------
    if (e.pointerType === 'mouse') {
      setIsOrbiting(false);
      if (e.button === 2) {
        isRightClickDown.current = false;
      }
      if (isPointerDown.current) {
        isPointerDown.current = false;
        if (tool !== 'liquify') {
          engine?.endStroke(brushSettings, tool, activeLayer.id, symmetry);
        }
      }
    }
  };

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const engine = engineRef.current;
      // Over the selection, the wheel resizes it; one wheel burst is one undo step.
      if (engine && isSelectTool && isOverSelection(engine, e.clientX, e.clientY, 6)) {
        if (wheelTransformTimerRef.current === null) engine.beginTransform(scopeNow());
        else window.clearTimeout(wheelTransformTimerRef.current);
        engine.scaleAxis('uniform', Math.max(0.8, Math.min(1.25, Math.exp(-e.deltaY * 0.0015))), scopeNow(), false);
        wheelTransformTimerRef.current = window.setTimeout(() => {
          wheelTransformTimerRef.current = null;
          engineRef.current?.endTransform();
        }, 250);
        return;
      }
      engine?.zoom(e.deltaY * 0.8);
      showNavPod(2500);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      el.removeEventListener('wheel', onWheel);
    };
  }, [isSelectTool, scopeNow, showNavPod]);

  const handleContextMenu = (e: React.PointerEvent<HTMLDivElement> | React.MouseEvent) => {
    e.preventDefault();
    const wasDragging = rightClickDragDistance.current > 5;
    rightClickDragDistance.current = 0;
    // Right-click does not open a quick menu (owner asked). The pen button and the pen hold still do.
    void wasDragging; void disableContextMenu;
  };

  const handleZoomIn = () => {
    triggerHaptic(8);
    engineRef.current?.zoom(-120);
  };

  const handleZoomOut = () => {
    triggerHaptic(8);
    engineRef.current?.zoom(120);
  };

  const handleResetView = () => {
    triggerHaptic(12);
    engineRef.current?.resetCamera();
    showGestureToast('Camera Reset', 'Default 3D Perspective');
  };

  const handleToggleProjection = () => {
    triggerHaptic(15);
    const newMode = engineRef.current?.toggleProjectionMode();
    if (newMode) {
      showGestureToast(
        newMode === 'orthographic' ? 'Flat View' : 'Depth View',
        newMode === 'orthographic' ? 'Things stay the same size far away' : 'Far things look smaller'
      );
    }
  };

  const handleDoubleClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const engine = engineRef.current;
    if (!engine || doubleTapViewRef.current.touchedRecently() || getSheetChange()) return;
    if (e.button === 0) {
      const rect = getRect();
      const point = rect ? getSafeNormalizedPoint(e.clientX, e.clientY, rect) : null;
      const sheet = point ? engine.pickSheetAt(point.x, point.y) : null;
      if (sheet) {
        // A sheet: its marks, not a straight view. With the brush they open on the second click (pointer up, above);
        // with any other tool (owner 2026-11-30: Select, 'double click doesnt do the rotate option overlay') here,
        // unless a line was double clicked.
        if (tool !== 'brush' && engine.pickSelectable(point!.x, point!.y, PICK_RADIUS_MOUSE)?.type !== 'stroke') openMarksRef.current?.(sheet);
        return;
      }
      triggerHaptic(25);
      const cardinal = engine.snapToNearestCardinalView();
      showGestureToast(`Straight view: ${cardinal}`, 'Double click again any time');
    }
  };

  const isDark = theme === 'dark';

  return (
    <div
      ref={containerRef}
      data-zd-canvas=""
      role="region"
      aria-label="3D drawing canvas"
      tabIndex={0}
      onDoubleClick={handleDoubleClick}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      onPointerEnter={(e) => {
        // A pen that only hovers in does not count; it is found when it touches (pointer down).
        if (e.pointerType === 'pen' && (e.buttons & 1)) {
          setIsStylusDetected(true);
          onStylusDetected?.(true);
        }
      }}
      onPointerLeave={(e) => {
        penTailRef.current?.clear();
        if (cursorSvgRef.current) cursorSvgRef.current.style.display = 'none';
        engineRef.current?.hideCursor();
        if (engineRef.current) updateSheetPen(engineRef.current.camera, null);
        if (rulerDrag?.active) setRulerDrag(null);
      }}
      onContextMenu={handleContextMenu}
      className={`relative w-full h-full touch-none select-none overflow-hidden ${isSelectTool ? 'cursor-default' : 'cursor-crosshair'}`}
    >
      {/* Pen prediction tail (drawn directly, no React re-renders) */}
      <canvas
        ref={(el) => penTailRef.current?.attach(el)}
        className="absolute inset-0 w-full h-full pointer-events-none"
        style={{ zIndex: 1 }}
        aria-hidden="true"
        data-zd-pen-tail=""
      />

      {/* Dynamic 2D / Screen-Space Brush & Super Zap Vacuum Eraser Reticle Indicator (Direct DOM, zero React re-renders) */}
      {!rulerDrag?.active && (tool === 'brush' || tool === 'eraser') && (
        <svg
          ref={cursorSvgRef}
          style={{ display: 'none' }}
          className="pointer-events-none fixed inset-0 w-full h-full z-20 overflow-visible"
        >
          <g ref={cursorGroupRef}>
            {tool === 'eraser' ? (
              <g>
                <circle
                  cx={0}
                  cy={0}
                  r={Math.max(18, (brushSettings.size * 60) / 2)}
                  fill="rgba(244, 63, 94, 0.12)"
                  stroke="#f43f5e"
                  strokeWidth={2}
                  strokeDasharray="4 3"
                  className="animate-spin"
                  style={{ animationDuration: '6s' }}
                />
                <circle
                  cx={0}
                  cy={0}
                  r={3}
                  fill="#f43f5e"
                />
              </g>
            ) : (
              <g>
                <circle
                  cx={0}
                  cy={0}
                  r={Math.max(2, (brushSettings.size * 30) / 2)}
                  fill="none"
                  stroke={brushSettings.color || '#38bdf8'}
                  strokeWidth={1.5}
                  strokeDasharray="3 2"
                  className="opacity-80"
                />
                <circle
                  cx={0}
                  cy={0}
                  r={1.2}
                  fill={brushSettings.color || '#38bdf8'}
                />
              </g>
            )}
          </g>
        </svg>
      )}

      {/* The one selection highlight: frame, resize corners, turn handle and label */}
      <SelectionFrame
        engine={engineInstance}
        scope={targetScope}
        visible={isSelectTool}
        followController={showSelectionFrame}
        theme={theme}
      />

      {/* Lasso loop while it is being drawn (points are updated directly, not through React) */}
      {isLassoVisible && (
        <svg className="pointer-events-none absolute inset-0 w-full h-full z-[23] overflow-visible" aria-hidden="true">
          <polyline
            ref={lassoPathRef}
            fill={theme === 'light' ? 'rgb(8 145 178 / 0.10)' : 'rgb(34 211 238 / 0.10)'}
            stroke={theme === 'light' ? '#0891b2' : '#22d3ee'}
            strokeWidth={2}
            strokeDasharray="6 4"
            strokeLinejoin="round"
          />
        </svg>
      )}

      {/* Visual Ruler & Precision Straight-Line Drafting Overlay */}
      {rulerDrag?.active && (
        <svg className="pointer-events-none fixed inset-0 w-full h-full z-20 overflow-visible">
          <line
            x1={rulerDrag.startX}
            y1={rulerDrag.startY}
            x2={rulerDrag.currentX}
            y2={rulerDrag.currentY}
            stroke="#38bdf8"
            strokeWidth={2}
            strokeDasharray="4 3"
          />
          <circle cx={rulerDrag.startX} cy={rulerDrag.startY} r={4} fill="#38bdf8" />
          <circle cx={rulerDrag.currentX} cy={rulerDrag.currentY} r={4} fill="#38bdf8" />
          <g transform={`translate(${(rulerDrag.startX + rulerDrag.currentX) / 2}, ${(rulerDrag.startY + rulerDrag.currentY) / 2 - 14})`}>
            <rect
              x={-50}
              y={-11}
              width={100}
              height={22}
              rx={6}
              fill="rgba(15, 23, 42, 0.9)"
              stroke="#38bdf8"
              strokeWidth={1}
            />
            <text
              x={0}
              y={4}
              fill="#ffffff"
              fontSize={10}
              fontFamily="monospace"
              fontWeight="bold"
              textAnchor="middle"
            >
              {`${(Math.hypot(rulerDrag.currentX - rulerDrag.startX, rulerDrag.currentY - rulerDrag.startY) * 0.26).toFixed(1)} mm • ${Math.round((Math.atan2(rulerDrag.currentY - rulerDrag.startY, rulerDrag.currentX - rulerDrag.startX) * 180) / Math.PI)}°`}
            </text>
          </g>
        </svg>
      )}

      {/* Floating Sample DNA Banner with Clear 1-Click Exit */}
      {tool === 'brush_picker' && (
        // Owner 2026-10-30: was a white pill over the top bars; now a dark box like the others, under the top bars.
        <div className="zd-copy-hint" data-testid="copy-look-hint">
          <Pipette className="w-4 h-4" strokeWidth={1.8} />
          <span>Tap a line to copy its brush</span>
          <button
            type="button"
            onClick={() => {
              onSelectTool?.('brush');
              showGestureToast('Stopped copying a brush look', 'Back to Brush');
            }}
          >
            Cancel
          </button>
        </div>
      )}

      {straightView && (
        <div data-testid="straight-view-badge" className="absolute top-3 left-1/2 -translate-x-1/2 z-30 flex items-center gap-2 px-3 py-2 rounded-2xl bg-neutral-900 border border-neutral-700 text-white shadow-2xl" style={{ pointerEvents: 'auto' }}>
          <span className="text-sm font-bold" style={{ textTransform: 'capitalize' }}>{straightView.name} view</span>
          <button
            type="button"
            data-testid="straight-view-back"
            className="px-3 py-1 rounded-xl bg-neutral-200 text-neutral-900 text-sm font-semibold"
            style={{ touchAction: 'manipulation' }}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={() => { engineRef.current?.applyCameraViewState(straightView.before, false); setStraightView(null); }}
          >
            Back
          </button>
        </div>
      )}

      {/* 3-Finger Gesture Floating Live Toast / HUD Indicator */}
      {gestureToast && (
        <div className="zd-gesture-toast absolute top-16 left-1/2 -translate-x-1/2 z-30 pointer-events-none animate-in fade-in zoom-in-95 duration-150">
          <div className="px-4 py-2 rounded-2xl bg-neutral-900/90 border border-neutral-700 text-white shadow-2xl flex flex-col items-center justify-center text-center">
            <span className="zd-gesture-toast-title text-xs font-bold tracking-wide">
              {gestureToast.title}
            </span>
            {gestureToast.subtitle && (
              <span className="zd-gesture-toast-sub text-menu-label">{gestureToast.subtitle}</span>
            )}
          </div>
        </div>
      )}

      {/* Invisible Hover-Wakeup Zone near bottom-right corner */}
      <div
        id="viewport-nav-pod-wakeup"
        onPointerEnter={() => showNavPod(3500)}
        className="absolute bottom-0 right-0 w-28 h-72 z-10 pointer-events-auto"
        aria-hidden="true"
      />

      {/* Floating Viewport Navigation Control Pod with Smooth Auto-Hide */}
      <div
        id="viewport-camera-control-pod"
        onPointerEnter={() => {
          if (navPodTimerRef.current) clearTimeout(navPodTimerRef.current);
          setIsNavPodVisible(true);
        }}
        onPointerLeave={() => {
          showNavPod(1500);
        }}
        className={`absolute bottom-6 right-6 z-20 flex flex-col items-center gap-1.5 bg-neutral-900/90 border border-neutral-800 p-1.5 rounded-2xl shadow-xl transition-all duration-300 ease-out ${
          isNavPodVisible
            ? 'opacity-100 translate-y-0 scale-100 pointer-events-auto shadow-[0_12px_32px_rgba(0,0,0,0.6)]'
            : 'opacity-0 translate-y-3 scale-95 pointer-events-none'
        }`}
      >
        <button
          onClick={() => {
            handleZoomIn();
            showNavPod(3000);
          }}
          className="shrink-0 min-w-[44px] min-h-[44px] w-11 h-11 flex items-center justify-center rounded-xl hover:bg-neutral-800 text-neutral-300 hover:text-white transition-colors"
          title="Zoom in"
        >
          <ZoomIn className="w-4 h-4" />
        </button>
        <button
          onClick={() => {
            handleZoomOut();
            showNavPod(3000);
          }}
          className="shrink-0 min-w-[44px] min-h-[44px] w-11 h-11 flex items-center justify-center rounded-xl hover:bg-neutral-800 text-neutral-300 hover:text-white transition-colors"
          title="Zoom Out"
        >
          <ZoomOut className="w-4 h-4" />
        </button>
        <button
          onClick={() => {
            handleResetView();
            showNavPod(3000);
          }}
          className="shrink-0 min-w-[44px] min-h-[44px] w-11 h-11 flex items-center justify-center rounded-xl hover:bg-neutral-800 text-neutral-300 hover:text-white transition-colors"
          title="Reset camera view"
        >
          <Compass className="w-4 h-4" />
        </button>
        <button
          onClick={() => {
            setIsPanMode(!isPanMode);
            showNavPod(3000);
          }}
          className={`shrink-0 min-w-[44px] min-h-[44px] w-11 h-11 flex items-center justify-center rounded-xl border transition-colors duration-150 ease-out ${
            isPanMode
              ? 'bg-neutral-900 dark:bg-white border-neutral-900 dark:border-white text-white dark:text-zinc-950'
              : 'border-transparent text-neutral-400 hover:bg-neutral-800 hover:text-white'
          }`}
          title="Move view"
        >
          <Move className="w-4 h-4" />
        </button>
        <button
          onClick={() => {
            handleToggleLiveCamera();
            showNavPod(3000);
          }}
          className={`shrink-0 min-w-[44px] min-h-[44px] w-11 h-11 flex items-center justify-center rounded-xl border transition-colors duration-150 ease-out ${
            liveCameraState.isActive
              ? 'bg-emerald-600 border-emerald-500 text-white shadow-lg shadow-emerald-900/30'
              : 'border-transparent text-neutral-400 hover:bg-neutral-800 hover:text-white'
          }`}
          title={liveCameraState.isActive ? 'Turn Off Camera' : 'Live Camera (Webcam / AR background)'}
        >
          <Camera className="w-4 h-4" />
        </button>
        {liveCameraState.isActive && (
          <button
            onClick={() => {
              handleSwitchLiveCameraFacing();
              showNavPod(3000);
            }}
            className="shrink-0 min-w-[44px] min-h-[44px] w-11 h-11 flex items-center justify-center rounded-xl border border-emerald-500/40 bg-emerald-950/40 text-emerald-300 hover:bg-emerald-900/60 hover:text-white transition-colors"
            title="Flip Camera (Front / Back)"
          >
            <RotateCw className="w-4 h-4" />
          </button>
        )}
      </div>

      {/* Floating Selection Options Action Bar (Delete, Clone, Reset, Deselect, Liquify, Loft) */}
      <SelectionActionBar
        selection={activeSelection}
        onClone={handleCloneSelection}
        onDelete={handleDeleteSelection}
        onResetTransform={handleResetSelectionTransform}
        onDeselect={handleDeselect}
        onMoreTools={() => openMoreTools('liquify')}
        onMirror={handleMirrorSelection}
        onMirrorAxis={handleMirrorSelectionAxis}
        onInvert={handleInvertSelection}
        onSelectFilter={handleSelectionFilter}
        onSelectAll={handleSelectAllLines}
        onCopy={handleCopySelectedLines}
        onPaste={handlePasteSelectedLines}
        onStamp={handleStampSelectedLines}
        selectionFilter={targetScope}
        clipboardReady={selectionClipboardReady}
        guideAvailable={false}
        autoSelectAvailable={autoSelect||Boolean(onSetAutoSelect)}
        stampActive={selectionStampActive}
        mirrorAxes={['x','y','z']}
        theme={theme}
      />
    </div>
  );
};
