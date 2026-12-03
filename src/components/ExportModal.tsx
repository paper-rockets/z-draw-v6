import React, { useState, useEffect, useRef } from 'react';
import * as THREE from 'three';
import { StudioEngine } from '../core/studioEngine';
import { ModelStorage } from '../core/modelStorage';
import { Saved3DModel } from '../types';

import { PlatformBridge } from '../core/platformBridge';
import { isVideoRecordingSupported } from '../core/mediaRecorderService';
import { WebGPUPathTracer, isWebGPUSupported, sheetRectsFromMeshes, skyFrameFromScene } from '../core/pathtracer';
import { isLowPowerDevice } from '../utils/deviceProfile';
import { ImageFormat, ImageSize, loadImageExportChoice, saveImageExportChoice, renderImageBlob } from './export/imageExportSettings';
import { MenuFrame } from './menuKit/MenuFrame';
import { BookMenuItems, type BookMenuItem, type ResolvedBookMenu } from './menuKit/BookMenuItems';
import { MENU_BOOK } from './menuKit/book';
import { useMenuPlace } from '../shell/menuPlace';
import { useDismissibleSurface } from '../hooks/useDismissibleSurface';

interface ExportModalProps {
  engine: StudioEngine | null;
  onClose: () => void;
  activeModelName: string;
  theme?: 'light' | 'dark';
  onOpenProjects?: () => void;
}

// Owner 2026-10-30: Image export saves exactly what is on screen. The sky / cloud / sun choices and the Ultra Raytraced
// Render are hidden (set true to bring them back).
const SHOW_RAYTRACE_OPTIONS = false;

export const ExportModal: React.FC<ExportModalProps> = ({
  engine,
  onClose,
  activeModelName,
}) => {
  const [section, setSection] = useState<'image' | 'model' | 'video' | null>(null);
  const menuRef = useRef<HTMLElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [exporting, setExporting] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [recordingType, setRecordingType] = useState<'turntable' | 'timelapse' | 'sequence' | 'gif' | null>(null);
  const [shotCount, setShotCount] = useState(0);
  const [videoQuality, setVideoQuality] = useState<number>(8_000_000);
  const [videoFps, setVideoFps] = useState<number>(60);
  const [recordingProgress, setRecordingProgress] = useState<number | null>(null);
  const [turntableDuration, setTurntableDuration] = useState<number>(6);
  const [timelapseDuration, setTimelapseDuration] = useState<number | 'auto'>(8);
  const [timelapseCamera, setTimelapseCamera] = useState<'still' | 'sweep' | 'orbit'>('still');
  const [webGpuAvailable, setWebGpuAvailable] = useState<boolean>(false);
  const [pathTracerProgress, setPathTracerProgress] = useState<number | null>(null);
  // Ultra Raytraced Render sky choices
  const [skyOn, setSkyOn] = useState<'sunset' | 'dim'>('sunset');
  const [skyBackground, setSkyBackground] = useState<'show' | 'dark'>('show');
  const [cloudAmount, setCloudAmount] = useState<'none' | 'few' | 'some' | 'many'>('some');
  const [sunLevel, setSunLevel] = useState<'soft' | 'normal' | 'strong'>('normal');
  const [glassLight, setGlassLight] = useState<'on' | 'off'>('on');
  const abortControllerRef = useRef<AbortController | null>(null);
  const [imgChoice] = useState(loadImageExportChoice);
  const [imgFormat, setImgFormat] = useState<ImageFormat>(imgChoice.format);
  const [imgSize, setImgSize] = useState<ImageSize>(imgChoice.size);
  useEffect(() => saveImageExportChoice({ format: imgFormat, size: imgSize }), [imgFormat, imgSize]);

  useEffect(() => {
    if (!engine) return;
    const update = () => setShotCount(engine.getCameraShots().length);
    update();
    window.addEventListener('zd:shots-changed', update);
    return () => window.removeEventListener('zd:shots-changed', update);
  }, [engine]);

  const busy = Boolean(exporting || recordingType);
  useEffect(() => () => abortControllerRef.current?.abort(), []);
  useMenuPlace(menuRef, true, 'top-project');
  useDismissibleSurface({ isOpen: true, onClose, surfaceRef: menuRef,
    ignoreSelector: '[data-shell-trigger],[data-pro-rail-button],[data-bottom-dock-button],[data-keep-panels]' });

  useEffect(() => {
    let isMounted = true;
    isWebGPUSupported()
      .then((supported) => {
        if (isMounted) setWebGpuAvailable(supported);
      })
      .catch(() => {
        if (isMounted) setWebGpuAvailable(false);
      });
    return () => {
      isMounted = false;
    };
  }, []);


  const handleExportGLB = async () => {
    if (!engine) return;
    setSuccess(null);
    setError(null);
    setExporting('glb');
    try {
      const blob = await engine.exportGLB();
      const savedPath = await PlatformBridge.saveModelFile(
        `${activeModelName.replace(/\s+/g, '_')}_painted.glb`,
        blob,
        [{ name: 'GLB 3D Model', extensions: ['glb'] }]
      );
      if (savedPath) {
        PlatformBridge.triggerHaptic('success');
        setSuccess('GLB export completed successfully!');
      }
    } catch (e: any) {
      console.error(e);
      setError('Could not save. Please try again.');
    } finally {
      setExporting(null);
    }
  };

  // Group 7 (owner 2026-11-01): more formats beside GLB and OBJ: STL (3D printing), PLY, USDZ (Apple).
  const handleExportMesh = async (kind: 'stl' | 'ply' | 'usdz') => {
    if (!engine) return;
    setSuccess(null);
    setError(null);
    setExporting(kind);
    try {
      const blob = await engine.exportMesh(kind);
      const savedPath = await PlatformBridge.saveModelFile(
        `${activeModelName.replace(/\s+/g, '_')}_painted.${kind}`,
        blob,
        [{ name: `${kind.toUpperCase()} 3D model`, extensions: [kind] }]
      );
      if (savedPath) {
        PlatformBridge.triggerHaptic('success');
        setSuccess(`${kind.toUpperCase()} export completed successfully!`);
      }
    } catch (e: any) {
      console.error(e);
      setError('Could not save. Please try again.');
    } finally {
      setExporting(null);
    }
  };

  const handleExportOBJ = async () => {
    if (!engine) return;
    setSuccess(null);
    setError(null);
    setExporting('obj');
    try {
      const text = engine.exportOBJ();
      const savedPath = await PlatformBridge.saveModelFile(
        `${activeModelName.replace(/\s+/g, '_')}_painted.obj`,
        text,
        [{ name: 'OBJ 3D model', extensions: ['obj'] }]
      );
      if (savedPath) {
        PlatformBridge.triggerHaptic('success');
        setSuccess('OBJ export completed successfully!');
      }
    } catch (e: any) {
      console.error(e);
      setError('Could not save. Please try again.');
    } finally {
      setExporting(null);
    }
  };

  const handleExportUVTexture = async () => {
    if (!engine) return;
    setSuccess(null);
    setError(null);
    setExporting('uv');
    try {
      const dataUrl = engine.uvEngine.exportPNG();
      const res = await fetch(dataUrl);
      const blob = await res.blob();
      const savedPath = await PlatformBridge.saveModelFile(
        `${activeModelName.replace(/\s+/g, '_')}_texture_2048.png`,
        blob,
        [{ name: 'PNG picture', extensions: ['png'] }]
      );
      if (savedPath) {
        PlatformBridge.triggerHaptic('success');
        setSuccess('Painted surface image exported!');
      }
    } catch (e: any) {
      console.error(e);
      setError('Could not save. Please try again.');
    } finally {
      setExporting(null);
    }
  };

  const handleCaptureSnapshot = async () => {
    if (!engine) return;
    setSuccess(null);
    setError(null);
    setExporting('snapshot');
    try {
      const blob = await renderImageBlob(engine, imgFormat, imgSize);
      const savedPath = await PlatformBridge.saveModelFile(
        `${activeModelName.replace(/\s+/g, '_')}_studio_render.${imgFormat}`,
        blob,
        [{ name: 'Studio Render', extensions: [imgFormat] }]
      );
      if (savedPath) {
        PlatformBridge.triggerHaptic('success');
        setSuccess('Studio render snapshot captured!');
      }
    } catch (e: any) {
      console.error(e);
      setError('Could not save. Please try again.');
    } finally {
      setExporting(null);
    }
  };

  const handleCapturePathTracerRender = async () => {
    if (!engine) return;
    const ac = new AbortController();
    abortControllerRef.current = ac;
    setSuccess(null);
    setError(null);
    setExporting('pathtracer');
    setPathTracerProgress(0);

    try {
      const pathTracer = new WebGPUPathTracer({
        maxBounces: 2,
        exposure: 1.15,
        envIntensity: 0.6,
        // Glass caustics: bright light patterns under glass lines; fewer photons on the tablet
        caustics: glassLight === 'on',
        causticPhotons: isLowPowerDevice() ? 40000 : 150000,
        // Wanderlust II sky: 2 cloud noise layers on the tablet, 4 on PC
        sky: {
          enabled: skyOn === 'sunset',
          background: skyBackground === 'show',
          clouds: cloudAmount !== 'none',
          cloudCoverage: { none: 0.45, few: 0.3, some: 0.45, many: 0.6 }[cloudAmount],
          sunStrength: { soft: 2.5, normal: 4, strong: 6 }[sunLevel],
          cloudOctaves: isLowPowerDevice() ? 2 : 4,
        },
      });

      const offscreenCanvas = document.createElement('canvas');
      const width = engine.renderer ? engine.renderer.domElement.width : 1024;
      const height = engine.renderer ? engine.renderer.domElement.height : 1024;
      offscreenCanvas.width = Math.min(2048, Math.max(800, width));
      offscreenCanvas.height = Math.min(2048, Math.max(600, height));

      await pathTracer.init(offscreenCanvas);

      const strokes: any[] = [];
      if (engine.strokes) {
        engine.strokes.forEach(({ descriptor }) => {
          if (descriptor) {
            strokes.push(descriptor);
          }
        });
      }

      pathTracer.setStrokes(strokes);

      // Sheets, camera, sun and sky in the same frame as the line points, so they line up
      const lineSpace = engine.strokeRoot
        ? engine.strokeRoot.matrixWorld.clone().invert()
        : undefined;
      if (engine.getSheets) {
        pathTracer.setSheets(sheetRectsFromMeshes(engine.getSheets(), lineSpace));
      }

      if (engine.camera) {
        pathTracer.setCameraFromThree(engine.camera, engine.cameraTarget);
        if (lineSpace) {
          const toLines = (p: [number, number, number]) =>
            new THREE.Vector3(...p).applyMatrix4(lineSpace).toArray() as [number, number, number];
          pathTracer.setCamera({
            position: toLines(pathTracer.camera.position),
            target: toLines(pathTracer.camera.target),
            up: new THREE.Vector3(...pathTracer.camera.up).transformDirection(lineSpace).toArray() as [number, number, number],
          });
        }
      }

      pathTracer.setSky(skyFrameFromScene(engine.dirLight1, lineSpace));

      const TOTAL_SAMPLES = 64;
      const dataUrl = await pathTracer.renderProgressive(
        TOTAL_SAMPLES,
        (progress) => {
          setPathTracerProgress(Math.round(progress * 100));
        },
        ac.signal
      );

      pathTracer.dispose();

      const res = await fetch(dataUrl);
      const blob = await res.blob();
      const savedPath = await PlatformBridge.saveModelFile(
        `${activeModelName.replace(/\s+/g, '_')}_ultra_raytrace.png`,
        blob,
        [{ name: 'Ultra Raytraced PNG (WebGPU Path Tracer)', extensions: ['png'] }]
      );
      if (savedPath) {
        PlatformBridge.triggerHaptic('success');
        setSuccess('Ultra raytraced render (WebGPU) exported successfully!');
      }
    } catch (e: any) {
      if (e?.message !== 'Raytrace render aborted') {
        console.error(e);
        setError(e?.message || 'Could not save raytraced render. Please try again.');
      }
    } finally {
      setExporting(null);
      setPathTracerProgress(null);
      abortControllerRef.current = null;
    }
  };

  const handleSaveToLibrary = async () => {
    if (!engine) return;
    setSuccess(null);
    setError(null);
    setExporting('storage');
    try {
      const glbBlob = await engine.exportGLB();
      const arrayBuffer = await glbBlob.arrayBuffer();
      const snapshot = engine.captureSnapshot();
      const meta = (engine as any).getModelMetadata?.() || {
        triangleCount: 0,
        vertexCount: 0,
        meshCount: 1,
        materialCount: 1,
        dimensions: { x: 1, y: 1, z: 1 },
      };

      const savedModel: Saved3DModel = {
        id: `model_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        name: `${activeModelName}_painted`,
        originalName: activeModelName,
        originalFormat: 'glb',
        originalSize: arrayBuffer.byteLength,
        compressedSize: arrayBuffer.byteLength,
        savedDate: Date.now(),
        thumbnail: snapshot,
        blob: arrayBuffer,
        triangleCount: meta.triangleCount || 0,
        vertexCount: meta.vertexCount || 0,
        meshCount: meta.meshCount || 1,
        materialCount: meta.materialCount || 1,
        dimensions: meta.dimensions || { x: 1, y: 1, z: 1 },
        dracoCompressed: false,
        isBaked: true,
      };

      await ModelStorage.saveModel(savedModel);
      PlatformBridge.triggerHaptic('success');
      setSuccess('Model & Auto Preview saved to your library!');
    } catch (e: any) {
      console.error(e);
      setError('Could not save. Please try again.');
    } finally {
      setExporting(null);
    }
  };

  const handleRecordTurntable = async () => {
    if (!engine) return;
    const ac = new AbortController();
    abortControllerRef.current = ac;
    setSuccess(null);
    setError(null);
    setRecordingType('turntable');
    setRecordingProgress(0);
    try {
      const result = await engine.recordTurntableVideo({
        durationSec: turntableDuration,
        fps: videoFps,
        bitrate: videoQuality,
        onProgress: (p) => setRecordingProgress(p / 100),
        signal: ac.signal,
      });
      const ext = result.extension || 'webm';
      const filename = `${activeModelName.replace(/\s+/g, '_')}_360_turntable.${ext}`;
      const savedPath = await PlatformBridge.saveModelFile(
        filename,
        result.blob,
        [{ name: `Video (${ext.toUpperCase()})`, extensions: [ext] }]
      );
      if (savedPath) {
        PlatformBridge.triggerHaptic('success');
        setSuccess('360° Turntable video exported successfully!');
      }
    } catch (e: any) {
      if (e?.message !== 'Turntable recording aborted') {
        console.error(e);
      setError('Could not save. Please try again.');
      }
    } finally {
      setRecordingType(null);
      setRecordingProgress(null);
      abortControllerRef.current = null;
    }
  };

  const handleRecordGif = async () => {
    if (!engine) return;
    const ac = new AbortController();
    abortControllerRef.current = ac;
    setSuccess(null);
    setError(null);
    setRecordingType('gif');
    setRecordingProgress(0);
    try {
      const result = await engine.recordGif({ onProgress: (p) => setRecordingProgress(p / 100), signal: ac.signal });
      const filename = `${activeModelName.replace(/\s+/g, '_')}_360.gif`;
      const savedPath = await PlatformBridge.saveModelFile(filename, result.blob, [{ name: 'GIF picture', extensions: ['gif'] }]);
      if (savedPath) {
        PlatformBridge.triggerHaptic('success');
        setSuccess('GIF exported successfully!');
      }
    } catch (e: any) {
      if (e?.message !== 'GIF recording aborted') {
        console.error(e);
        setError('Could not make the GIF. Please try again.');
      }
    } finally {
      setRecordingType(null);
      setRecordingProgress(null);
      abortControllerRef.current = null;
    }
  };

  const handleRecordSequence = async () => {
    if (!engine) return;
    const ac = new AbortController();
    abortControllerRef.current = ac;
    setSuccess(null);
    setError(null);
    setRecordingType('sequence');
    setRecordingProgress(0);
    try {
      const result = await engine.recordSequenceVideo({
        fps: videoFps,
        bitrate: videoQuality,
        onProgress: (p) => setRecordingProgress(p / 100),
        signal: ac.signal,
      });
      const ext = result.extension || 'webm';
      const filename = `${activeModelName.replace(/\s+/g, '_')}_camera_shots.${ext}`;
      const savedPath = await PlatformBridge.saveModelFile(
        filename,
        result.blob,
        [{ name: `Video (${ext.toUpperCase()})`, extensions: [ext] }]
      );
      if (savedPath) {
        PlatformBridge.triggerHaptic('success');
        setSuccess('Camera shots video exported successfully!');
      }
    } catch (e: any) {
      if (e?.message !== 'Sequence recording aborted') {
        console.error(e);
        setError('Could not save. Please try again.');
      }
    } finally {
      setRecordingType(null);
      setRecordingProgress(null);
      abortControllerRef.current = null;
    }
  };

  const handleRecordTimelapse = async () => {
    if (!engine) return;
    const ac = new AbortController();
    abortControllerRef.current = ac;
    setSuccess(null);
    setError(null);
    setRecordingType('timelapse');
    setRecordingProgress(0);
    try {
      const result = await engine.recordTimelapseVideo({
        durationSec: timelapseDuration,
        camera: timelapseCamera,
        fps: videoFps,
        bitrate: videoQuality,
        onProgress: (p) => setRecordingProgress(p / 100),
        signal: ac.signal,
      });
      const ext = result.extension || 'webm';
      const filename = `${activeModelName.replace(/\s+/g, '_')}_creation_timelapse.${ext}`;
      const savedPath = await PlatformBridge.saveModelFile(
        filename,
        result.blob,
        [{ name: `Video (${ext.toUpperCase()})`, extensions: [ext] }]
      );
      if (savedPath) {
        PlatformBridge.triggerHaptic('success');
        setSuccess('Stroke-by-stroke timelapse video exported successfully!');
      }
    } catch (e: any) {
      if (e?.message !== 'Timelapse recording aborted') {
        console.error(e);
      setError('Could not save. Please try again.');
      }
    } finally {
      setRecordingType(null);
      setRecordingProgress(null);
      abortControllerRef.current = null;
    }
  };

  const handleCancelRecording = () => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }
  };

  const stateId = recordingType ? 'export-recording' : section === 'image' ? 'export-image' : section === 'model' ? 'export-3d-file' : section === 'video' ? 'export-video' : 'export';
  const resolved = MENU_BOOK.getState(stateId, {
    format: imgFormat,
    size: imgSize,
    quality: ({ 4_000_000: 'low', 8_000_000: 'standard', 16_000_000: 'high', 30_000_000: 'max' } as Record<number, string>)[videoQuality],
    frameRate: String(videoFps),
    cameraShotCount: shotCount,
    turntableLength: String(turntableDuration),
    timelapseLength: String(timelapseDuration),
    timelapseCamera,
    videoSupported: isVideoRecordingSupported(),
    recordingType: recordingType === 'sequence' ? 'camera shots' : recordingType === 'gif' ? 'GIF' : recordingType || '',
    progress: Math.round((recordingProgress || 0) * 100),
  }) as ResolvedBookMenu | null;
  if (!resolved) throw new Error(`ExportModal: menu book state "${stateId}" is missing.`);

  const onAction = (action: string, value: unknown, item: BookMenuItem) => {
    switch (action) {
      case 'export.save_to_model_library': void handleSaveToLibrary(); return;
      case 'export.image.format': setImgFormat(value === 'jpg' ? 'jpg' : 'png'); return;
      case 'export.image.size': setImgSize(value as ImageSize); return;
      case 'export.image.snapshot': void handleCaptureSnapshot(); return;
      case 'export.image.painted_texture': void handleExportUVTexture(); return;
      case 'export.model.glb': void handleExportGLB(); return;
      case 'export.model.obj': void handleExportOBJ(); return;
      case 'export.model.stl': void handleExportMesh('stl'); return;
      case 'export.model.ply': void handleExportMesh('ply'); return;
      case 'export.video.quality': {
        const bitrate = ({ low: 4_000_000, standard: 8_000_000, high: 16_000_000, max: 30_000_000 } as Record<string, number>)[String(value)];
        if (!bitrate) throw new Error(`ExportModal: unknown video quality "${String(value)}".`);
        setVideoQuality(bitrate); return;
      }
      case 'export.video.frame_rate': setVideoFps(Number(value)); return;
      case 'export.video.record_shots': void handleRecordSequence(); return;
      case 'export.video.gif': void handleRecordGif(); return;
      case 'export.video.turntable_length': setTurntableDuration(Number(value)); return;
      case 'export.video.record_turntable': void handleRecordTurntable(); return;
      case 'export.video.timelapse_length': setTimelapseDuration(value === 'auto' ? 'auto' : Number(value)); return;
      case 'export.video.timelapse_camera':
        if (value !== 'still' && value !== 'sweep' && value !== 'orbit') throw new Error(`ExportModal: unknown timelapse camera "${String(value)}".`);
        setTimelapseCamera(value); return;
      case 'export.video.record_timelapse': void handleRecordTimelapse(); return;
      case 'export.video.cancel_recording': handleCancelRecording(); return;
      default: throw new Error(`ExportModal: unexpected action "${action}" at ${item.bookId}.`);
    }
  };

  const decorate = (item: BookMenuItem): BookMenuItem => {
    if (item.kind === 'row-group' && item.items) return { ...item, items: item.items.map(decorate) };
    if (stateId === 'export' && busy) return { ...item, disabled: true };
    if (item.id === 'save-to-model-library' && !engine) return { ...item, disabled: true };
    if (item.id === 'camera-shots-open') return { ...item, disabled: busy };
    if (item.id === 'record-camera-shots') return { ...item, disabled: busy || !engine || shotCount < 2 || !isVideoRecordingSupported() };
    if (item.id === 'record-turntable' || item.id === 'record-timelapse') return { ...item, disabled: busy || !engine || !isVideoRecordingSupported() };
    if (item.id === 'save-gif') return { ...item, disabled: busy || !engine };
    if (item.kind === 'button' && stateId !== 'export' && stateId !== 'export-recording') return { ...item, disabled: busy || !engine };
    if ((item.id === 'image-format' || item.id === 'image-size' || item.id === 'video-quality' || item.id === 'frame-rate' || item.id === 'turntable-length' || item.id === 'timelapse-length' || item.id === 'timelapse-camera') && busy) return { ...item, disabled: true };
    return item;
  };
  const items = resolved.items.map(decorate);

  return (
    <MenuFrame ref={menuRef} bookId={resolved.id} menuId={resolved.menuId} testId="export-modal-dialog"
      bookValues={resolved.values} title={resolved.title} icon={resolved.icon} surface={resolved.surface}
      back={Boolean(section)} onBack={section ? () => setSection(null) : undefined} onClose={onClose}>
      {success && <p className="m-note" role="status">{success}</p>}
      {error && <p className="m-note" role="alert">{error}</p>}
      {recordingType && <progress className="m-progress" aria-label="Recording progress" value={recordingProgress || 0} max={1} />}
      {exporting && exporting !== 'pathtracer' && <p className="m-note" role="status">Saving…</p>}
      <BookMenuItems items={items} resolved={resolved} onAction={onAction} onNavigate={go => {
        if (go === 'image' && !busy) { setSection('image'); return; }
        if (go === 'model' && !busy) { setSection('model'); return; }
        if (go === 'video' && !busy) { setSection('video'); return; }
        // Owner 2026-12-02: the Camera shots row moved here from the Display menu; it opens the same camera-shots strip.
        if (go === 'camera-shots' && !busy) { onClose(); window.dispatchEvent(new Event('zd:shots-open')); return; }
        throw new Error(`ExportModal: unexpected or unavailable navigation "${go}".`);
      }} />
    </MenuFrame>
  );
};
