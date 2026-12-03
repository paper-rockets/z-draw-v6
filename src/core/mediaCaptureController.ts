import * as THREE from 'three';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import { OBJExporter } from 'three/examples/jsm/exporters/OBJExporter.js';
import { STLExporter } from 'three/examples/jsm/exporters/STLExporter.js';
import { PLYExporter } from 'three/examples/jsm/exporters/PLYExporter.js';
import { USDZExporter } from 'three/examples/jsm/exporters/USDZExporter.js';
import { StrokeDescriptor } from '../types';
import { CameraPose, FRAMES_PER_SECOND, poseAtFrame, sequenceLength } from './cameraSequence';
import { MediaRecorderService } from './mediaRecorderService';
import { encodeGif } from './gifEncoder';
import { ensureGeometryLinearVertexColors } from './colorMath';

export interface MediaCaptureControllerOptions {
  getCanvas: () => HTMLCanvasElement;
  renderScene: (target?: THREE.WebGLRenderTarget | null) => void;
  getCursorDecalVisible: () => boolean;
  setCursorDecalVisible: (visible: boolean) => void;
  getCutoutOutlineVisible: () => boolean;
  setCutoutOutlineVisible: (visible: boolean) => void;
  getStrokes: () => Map<string, { descriptor: StrokeDescriptor; meshes: THREE.Mesh[] }>;
  getCameraSpherical: () => { theta: number; phi: number; radius: number };
  setCameraView: (theta: number, phi: number, radius: number, instant: boolean) => void;
  /** Full camera place (look-at point, turn, lens), for the camera shots video. */
  getCameraPose?: () => CameraPose;
  setCameraPose?: (pose: CameraPose) => void;
  getModelRoot?: () => THREE.Object3D;
  getStrokeRoot?: () => THREE.Object3D;
}

export type TimelapseCamera = 'still' | 'sweep' | 'orbit';

/** 'auto' gives each stroke ~0.15s, between 5s and 120s. */
export function resolveTimelapseDuration(duration: number | 'auto', strokeCount: number): number {
  if (duration === 'auto') return Math.min(120, Math.max(5, Math.round(strokeCount * 0.15) + 2));
  return duration;
}

export class MediaCaptureController {
  private options: MediaCaptureControllerOptions;

  constructor(options: MediaCaptureControllerOptions) {
    this.options = options;
  }

  /**
   * Capture high-res screenshot
   */
  public captureSnapshot(): string {
    const prevCursor = this.options.getCursorDecalVisible();
    const prevCutout = this.options.getCutoutOutlineVisible();

    this.options.setCursorDecalVisible(false);
    this.options.setCutoutOutlineVisible(false);
    this.options.renderScene(null);

    const canvas = this.options.getCanvas();
    const dataUrl = canvas.toDataURL('image/png');

    this.options.setCursorDecalVisible(prevCursor);
    this.options.setCutoutOutlineVisible(prevCutout);
    return dataUrl;
  }

  /**
   * Small JPEG of the view, drawn straight after a render so it also works
   * without preserveDrawingBuffer. Returns null when the view has no size.
   */
  public capturePreview(maxSide: number): string | null {
    const canvas = this.options.getCanvas();
    if (!canvas.width || !canvas.height) return null;
    const prevCursor = this.options.getCursorDecalVisible();
    const prevCutout = this.options.getCutoutOutlineVisible();
    this.options.setCursorDecalVisible(false);
    this.options.setCutoutOutlineVisible(false);
    this.options.renderScene(null);
    const k = Math.min(1, maxSide / Math.max(canvas.width, canvas.height));
    const out = document.createElement('canvas');
    out.width = Math.max(1, Math.round(canvas.width * k));
    out.height = Math.max(1, Math.round(canvas.height * k));
    const ctx = out.getContext('2d');
    if (ctx) {
      // The view can be see-through; JPEG has no see-through, so lay the workspace colour under it.
      const back = getComputedStyle(canvas.parentElement || document.body).backgroundColor;
      ctx.fillStyle = back && back !== 'rgba(0, 0, 0, 0)' && back !== 'transparent' ? back : '#e8ecf1';
      ctx.fillRect(0, 0, out.width, out.height);
      ctx.drawImage(canvas, 0, 0, out.width, out.height);
    }
    this.options.setCursorDecalVisible(prevCursor);
    this.options.setCutoutOutlineVisible(prevCutout);
    return ctx ? out.toDataURL('image/jpeg', 0.85) : null;
  }

  /**
   * Records a 360-degree turntable spin video around the active model/drawing
   */
  public async recordTurntableVideo(options: {
    durationSec?: number;
    fps?: number;
    bitrate?: number;
    onProgress?: (progress: number) => void;
    signal?: AbortSignal;
  } = {}): Promise<{ blob: Blob; mimeType: string; extension: string }> {
    const durationSec = options.durationSec ?? 6;
    const fps = options.fps ?? 60;
    const recorder = new MediaRecorderService();

    const canvas = this.options.getCanvas();
    const started = recorder.startRecording(canvas, fps, options.bitrate);
    if (!started) {
      throw new Error('Canvas video recording is not supported in this browser environment.');
    }

    const prevCursor = this.options.getCursorDecalVisible();
    const prevCutout = this.options.getCutoutOutlineVisible();
    this.options.setCursorDecalVisible(false);
    this.options.setCutoutOutlineVisible(false);

    const origSpherical = this.options.getCameraSpherical();
    const origTheta = origSpherical.theta;
    const origPhi = origSpherical.phi;
    const origRadius = origSpherical.radius;

    const totalFrames = Math.max(30, Math.round(durationSec * fps));
    const frameIntervalMs = 1000 / fps;

    try {
      for (let f = 0; f <= totalFrames; f++) {
        if (options.signal?.aborted) {
          recorder.cancelRecording();
          throw new Error('Turntable recording aborted');
        }

        const t = f / totalFrames;
        const currentTheta = origTheta + t * Math.PI * 2;
        this.options.setCameraView(currentTheta, origPhi, origRadius, true);
        this.options.renderScene(null);

        if (options.onProgress) {
          options.onProgress(Math.min(100, Math.round(t * 100)));
        }

        await new Promise((r) => setTimeout(r, frameIntervalMs));
      }

      const result = await recorder.stopRecording();
      return result;
    } finally {
      // Restore camera & decorations
      this.options.setCameraView(origTheta, origPhi, origRadius, true);
      this.options.setCursorDecalVisible(prevCursor);
      this.options.setCutoutOutlineVisible(prevCutout);
      this.options.renderScene(null);
    }
  }

  /**
   * Makes a looping GIF of one full turn round the orbit point (the same spin as the turntable video).
   */
  public async recordGif(options: {
    frames?: number;
    width?: number;
    onProgress?: (progress: number) => void;
    signal?: AbortSignal;
  } = {}): Promise<{ blob: Blob; mimeType: string; extension: string }> {
    const canvas = this.options.getCanvas();
    if (!canvas.width || !canvas.height) throw new Error('The view has no size.');
    const frameCount = Math.max(8, options.frames ?? 48);
    const width = Math.max(64, Math.min(options.width ?? 480, canvas.width));
    const height = Math.max(1, Math.round((canvas.height * width) / canvas.width));
    const flat = document.createElement('canvas');
    flat.width = width;
    flat.height = height;
    const ctx = flat.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new Error('Could not make the GIF.');
    // A GIF cannot be see-through here: lay the workspace colour under the view, as the shot pictures do.
    const back = getComputedStyle(canvas.parentElement || document.body).backgroundColor;
    const fill = back && back !== 'rgba(0, 0, 0, 0)' && back !== 'transparent' ? back : '#e8ecf1';

    const prevCursor = this.options.getCursorDecalVisible();
    const prevCutout = this.options.getCutoutOutlineVisible();
    this.options.setCursorDecalVisible(false);
    this.options.setCutoutOutlineVisible(false);
    const { theta, phi, radius } = this.options.getCameraSpherical();
    const frames: Uint8ClampedArray[] = [];
    try {
      for (let f = 0; f < frameCount; f++) {
        if (options.signal?.aborted) throw new Error('GIF recording aborted');
        this.options.setCameraView(theta + (f / frameCount) * Math.PI * 2, phi, radius, true);
        this.options.renderScene(null);
        ctx.fillStyle = fill;
        ctx.fillRect(0, 0, width, height);
        ctx.drawImage(canvas, 0, 0, width, height);
        frames.push(ctx.getImageData(0, 0, width, height).data);
        options.onProgress?.(Math.round(((f + 1) / frameCount) * 90));
        await new Promise((r) => setTimeout(r, 0));
      }
    } finally {
      this.options.setCameraView(theta, phi, radius, true);
      this.options.setCursorDecalVisible(prevCursor);
      this.options.setCutoutOutlineVisible(prevCutout);
      this.options.renderScene(null);
    }
    const blob = encodeGif(frames, width, height, 6);
    options.onProgress?.(100);
    return { blob, mimeType: 'image/gif', extension: 'gif' };
  }

  /**
   * Records the camera gliding through the given camera shots, in their order, once (the same path the shot player plays).
   * `speed` 2 makes it twice as fast.
   */
  public async recordSequenceVideo(shots: CameraPose[], options: {
    speed?: number;
    fps?: number;
    bitrate?: number;
    onProgress?: (progress: number) => void;
    signal?: AbortSignal;
  } = {}): Promise<{ blob: Blob; mimeType: string; extension: string }> {
    const getPose = this.options.getCameraPose;
    const setPose = this.options.setCameraPose;
    if (!getPose || !setPose) throw new Error('Camera shots video is not available.');
    if (shots.length < 2) throw new Error('Add at least two camera shots first.');
    const fps = options.fps ?? 60;
    const speed = options.speed && options.speed > 0 ? options.speed : 1;
    const recorder = new MediaRecorderService();
    const started = recorder.startRecording(this.options.getCanvas(), fps, options.bitrate);
    if (!started) throw new Error('Canvas video recording is not supported in this browser environment.');

    const prevCursor = this.options.getCursorDecalVisible();
    const prevCutout = this.options.getCutoutOutlineVisible();
    this.options.setCursorDecalVisible(false);
    this.options.setCutoutOutlineVisible(false);
    const origPose = getPose();

    // One frame of the shot path is 1/60 s; the recording takes as many frames as it needs at `fps`.
    const pathFrames = sequenceLength(shots.length);
    const totalFrames = Math.max(30, Math.round((pathFrames / FRAMES_PER_SECOND / speed) * fps));
    const frameIntervalMs = 1000 / fps;
    try {
      for (let f = 0; f <= totalFrames; f++) {
        if (options.signal?.aborted) {
          recorder.cancelRecording();
          throw new Error('Sequence recording aborted');
        }
        const t = f / totalFrames;
        const pose = poseAtFrame(shots, t * pathFrames);
        if (pose) setPose(pose);
        this.options.renderScene(null);
        options.onProgress?.(Math.min(100, Math.round(t * 100)));
        await new Promise((r) => setTimeout(r, frameIntervalMs));
      }
      return await recorder.stopRecording();
    } finally {
      setPose(origPose);
      this.options.setCursorDecalVisible(prevCursor);
      this.options.setCutoutOutlineVisible(prevCutout);
      this.options.renderScene(null);
    }
  }

  /**
   * Records a stroke-by-stroke timelapse reconstruction video
   */
  public async recordTimelapseVideo(options: {
    /** Video length in seconds, or 'auto' to fit the length to the stroke count. */
    durationSec?: number | 'auto';
    /** still = fixed view, sweep = slow 60° turn, orbit = one full 360° turn. */
    camera?: TimelapseCamera;
    fps?: number;
    bitrate?: number;
    onProgress?: (progress: number) => void;
    signal?: AbortSignal;
  } = {}): Promise<{ blob: Blob; mimeType: string; extension: string }> {
    const fps = options.fps ?? 60;
    const camera = options.camera ?? 'still';
    const recorder = new MediaRecorderService();

    const canvas = this.options.getCanvas();
    const started = recorder.startRecording(canvas, fps, options.bitrate);
    if (!started) {
      throw new Error('Canvas video recording is not supported in this browser environment.');
    }

    const prevCursor = this.options.getCursorDecalVisible();
    const prevCutout = this.options.getCutoutOutlineVisible();
    this.options.setCursorDecalVisible(false);
    this.options.setCutoutOutlineVisible(false);

    const strokesMap = this.options.getStrokes();
    const strokeEntries = Array.from(strokesMap.values());
    const totalStrokes = strokeEntries.length;
    const durationSec = resolveTimelapseDuration(options.durationSec ?? 8, totalStrokes);

    const orig = this.options.getCameraSpherical();
    // Total camera turn over the whole video (radians).
    const turn = camera === 'orbit' ? Math.PI * 2 : camera === 'sweep' ? Math.PI / 3 : 0;

    // Timeline: short blank start, strokes appear, then the finished drawing is held.
    const totalFrames = Math.max(30, Math.round(durationSec * fps));
    const blankFrames = Math.round(fps * 0.25);
    const holdFrames = Math.min(Math.round(fps * 1.0), Math.floor(totalFrames * 0.2));
    const buildFrames = Math.max(1, totalFrames - blankFrames - holdFrames);
    const frameIntervalMs = 1000 / fps;

    try {
      // Hide all stroke meshes initially
      for (const entry of strokeEntries) {
        for (const m of entry.meshes) {
          m.visible = false;
        }
      }

      let shown = 0;
      for (let f = 0; f <= totalFrames; f++) {
        if (options.signal?.aborted) {
          recorder.cancelRecording();
          throw new Error('Timelapse recording aborted');
        }

        // Reveal every stroke due by this frame (several per frame on big drawings),
        // so the video always matches the chosen length.
        const buildT = Math.min(1, Math.max(0, (f - blankFrames) / buildFrames));
        const due = Math.round(buildT * totalStrokes);
        while (shown < due) {
          for (const m of strokeEntries[shown].meshes) m.visible = true;
          shown++;
        }

        if (turn !== 0) {
          // Ease in/out so the camera starts and stops gently; a full orbit turns at an even speed.
          const t = f / totalFrames;
          const eased = camera === 'orbit' ? t : 0.5 - 0.5 * Math.cos(Math.PI * t);
          const offset = camera === 'orbit' ? eased * turn : (eased - 0.5) * turn;
          this.options.setCameraView(orig.theta + offset, orig.phi, orig.radius, true);
        }
        this.options.renderScene(null);

        if (options.onProgress) {
          options.onProgress(Math.min(100, Math.round((f / totalFrames) * 100)));
        }

        await new Promise((r) => setTimeout(r, frameIntervalMs));
      }

      const result = await recorder.stopRecording();
      return result;
    } finally {
      // Ensure all strokes are restored to visible and the camera is back where it was
      for (const entry of strokeEntries) {
        for (const m of entry.meshes) {
          m.visible = true;
        }
      }
      if (turn !== 0) this.options.setCameraView(orig.theta, orig.phi, orig.radius, true);
      this.options.setCursorDecalVisible(prevCursor);
      this.options.setCutoutOutlineVisible(prevCutout);
      this.options.renderScene(null);
    }
  }

  /**
   * Export Combined Scene to GLB
   */
  public async exportGLB(): Promise<Blob> {
    const exportScene = new THREE.Scene();

    const modelRoot = this.options.getModelRoot ? this.options.getModelRoot() : null;
    if (modelRoot) {
      const modelClone = modelRoot.clone(true);
      this.prepareExportMaterials(modelClone);
      exportScene.add(modelClone);
    }

    const strokeRoot = this.options.getStrokeRoot ? this.options.getStrokeRoot() : null;
    if (strokeRoot) {
      const strokeClone = strokeRoot.clone(true);
      this.prepareExportMaterials(strokeClone);
      exportScene.add(strokeClone);
    }

    const exporter = new GLTFExporter();
    return new Promise((resolve, reject) => {
      exporter.parse(
        exportScene,
        (gltf) => {
          const blob = new Blob([gltf as ArrayBuffer], { type: 'model/gltf-binary' });
          resolve(blob);
        },
        reject,
        { binary: true }
      );
    });
  }

  /**
   * Converts runtime-only shader materials into portable, static color data.
   */
  private prepareExportMaterials(root: THREE.Object3D): void {
    root.traverse((child) => {
      const mesh = child as THREE.Mesh;
      if (!mesh.isMesh || !mesh.geometry || !mesh.material) return;
      mesh.geometry = mesh.geometry.clone();

      const bakeShaderMaterial = (source: THREE.Material): THREE.Material => {
        const src = source as any;
        const shader = src.isShaderMaterial === true;
        let color = new THREE.Color(0xffffff);
        if (src.color?.isColor) {
          color.copy(src.color);
        }
        if (shader && src.uniforms) {
          const candidate = src.uniforms.uColor?.value
            || src.uniforms.u_color?.value
            || src.uniforms.u_tint?.value;
          if (candidate?.isColor) color.copy(candidate);
          else if (candidate?.isVector3) color.setRGB(
            THREE.MathUtils.clamp(candidate.x, 0, 1),
            THREE.MathUtils.clamp(candidate.y, 0, 1),
            THREE.MathUtils.clamp(candidate.z, 0, 1),
          );
          const position = mesh.geometry.getAttribute('position');
          if (position && !mesh.geometry.getAttribute('color')) {
            const encodedColor = color.clone().convertLinearToSRGB();
            const colors = new Float32Array(position.count * 3);
            for (let i = 0; i < position.count; i++) {
              colors[i * 3] = encodedColor.r;
              colors[i * 3 + 1] = encodedColor.g;
              colors[i * 3 + 2] = encodedColor.b;
            }
            mesh.geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
            ensureGeometryLinearVertexColors(mesh.geometry);
          }
          return new THREE.MeshBasicMaterial({
            color: 0xffffff,
            vertexColors: !!mesh.geometry.getAttribute('color'),
            transparent: src.transparent === true || Number(src.opacity ?? 1) < 1,
            opacity: Number(src.opacity ?? 1),
            side: src.side ?? THREE.DoubleSide,
            depthTest: src.depthTest !== false,
            depthWrite: src.depthWrite !== false,
          });
        }

        const cloned = source.clone();
        if ('map' in src && src.map) (cloned as any).map = src.map;
        return cloned;
      };

      if (Array.isArray(mesh.material)) {
        mesh.material = mesh.material.map((material) => bakeShaderMaterial(material));
      } else {
        mesh.material = bakeShaderMaterial(mesh.material);
      }
    });
  }

  /** The models and strokes together in a fresh scene, for the extra export formats (group 7, owner 2026-11-01). */
  private exportScene(): THREE.Scene {
    const exportScene = new THREE.Scene();
    const modelRoot = this.options.getModelRoot ? this.options.getModelRoot() : null;
    if (modelRoot) exportScene.add(modelRoot.clone(true));
    const strokeRoot = this.options.getStrokeRoot ? this.options.getStrokeRoot() : null;
    if (strokeRoot) exportScene.add(strokeRoot.clone(true));
    return exportScene;
  }

  /** STL (3D printing), PLY (point and mesh tools) and USDZ (Apple) as a file blob. */
  public async exportMesh(kind: 'stl' | 'ply' | 'usdz'): Promise<Blob> {
    const scene = this.exportScene();
    if (kind === 'stl') {
      const data = new STLExporter().parse(scene, { binary: true }) as DataView;
      return new Blob([data as unknown as BlobPart], { type: 'model/stl' });
    }
    if (kind === 'ply') {
      const data = await new Promise<ArrayBuffer | string | null>((resolve) => { new PLYExporter().parse(scene, (result) => resolve(result), { binary: true }); });
      return new Blob([(data ?? '') as BlobPart], { type: 'application/octet-stream' });
    }
    const usdz = await new USDZExporter().parseAsync(scene);
    return new Blob([usdz as unknown as BlobPart], { type: 'model/vnd.usdz+zip' });
  }

  /**
   * Export Combined Scene to OBJ
   */
  public exportOBJ(): string {
    const exportScene = new THREE.Scene();
    const modelRoot = this.options.getModelRoot ? this.options.getModelRoot() : null;
    if (modelRoot) {
      exportScene.add(modelRoot.clone(true));
    }
    const strokeRoot = this.options.getStrokeRoot ? this.options.getStrokeRoot() : null;
    if (strokeRoot) {
      exportScene.add(strokeRoot.clone(true));
    }

    const exporter = new OBJExporter();
    return exporter.parse(exportScene);
  }
}
