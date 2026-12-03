// Part of StudioEngine, moved out of studioEngine.ts to keep that file small.
// Each function runs as an engine method: studioEngine.ts calls it with .call(this, ...).
import type { StudioEngine } from './studioEngine';
import { GPUInfo, LiquifySettings } from '../types';
import { normalizeHexColor } from './materialCache';
import { webgpuPipeline } from './webgpuPipeline';

/**
 * Export Combined Scene to GLB
 */
export async function exportGLB(this: StudioEngine): Promise<Blob> {
  return this.mediaCaptureController.exportGLB();
}

/**
 * Export Combined Scene to STL, PLY or USDZ
 */
export function exportMesh(this: StudioEngine, kind: 'stl' | 'ply' | 'usdz'): Promise<Blob> {
  return this.mediaCaptureController.exportMesh(kind);
}

/**
 * Export Combined Scene to OBJ
 */
export function exportOBJ(this: StudioEngine): string {
  return this.mediaCaptureController.exportOBJ();
}

/**
 * Capture high-res screenshot
 */
export function captureSnapshot(this: StudioEngine): string {
  return this.mediaCaptureController.captureSnapshot();
}

/** Small JPEG of the current view (for the board's "3D drawing" card). */
export function capturePreview(this: StudioEngine, maxSide: number = 720): string | null {
  return this.mediaCaptureController.capturePreview(maxSide);
}

/**
 * Records a 360-degree turntable spin video around the active model/drawing
 */
export async function recordTurntableVideo(this: StudioEngine, options: {
  durationSec?: number;
  fps?: number;
  bitrate?: number;
  onProgress?: (progress: number) => void;
  signal?: AbortSignal;
} = {}): Promise<{ blob: Blob; mimeType: string; extension: string }> {
  return this.mediaCaptureController.recordTurntableVideo(options);
}

/**
 * Makes a looping GIF of one full turn round the orbit point.
 */
export async function recordGif(this: StudioEngine, options: {
  frames?: number;
  width?: number;
  onProgress?: (progress: number) => void;
  signal?: AbortSignal;
} = {}): Promise<{ blob: Blob; mimeType: string; extension: string }> {
  return this.mediaCaptureController.recordGif(options);
}

/**
 * Records the camera gliding through the camera shots (View > Camera shots), once.
 */
export async function recordSequenceVideo(this: StudioEngine, options: {
  speed?: number;
  fps?: number;
  bitrate?: number;
  onProgress?: (progress: number) => void;
  signal?: AbortSignal;
} = {}): Promise<{ blob: Blob; mimeType: string; extension: string }> {
  return this.mediaCaptureController.recordSequenceVideo(this.getCameraShots(), options);
}

/**
 * Records a stroke-by-stroke timelapse reconstruction video
 */
export async function recordTimelapseVideo(this: StudioEngine, options: {
  durationSec?: number | 'auto';
  camera?: 'still' | 'sweep' | 'orbit';
  fps?: number;
  bitrate?: number;
  onProgress?: (progress: number) => void;
  signal?: AbortSignal;
} = {}): Promise<{ blob: Blob; mimeType: string; extension: string }> {
  return this.mediaCaptureController.recordTimelapseVideo(options);
}

/**
 * Test hook: draws one frame and reads the 3D view's pixels back straight
 * away. Screenshots taken over the debug connection miss the WebGL canvas in
 * the Android WebView, and without preserveDrawingBuffer (low-power mode) the
 * canvas reads back blank later on, so the read has to follow the draw.
 * The rectangle is in CSS pixels; every `step`-th pixel is kept.
 * Returns RGBA rows top to bottom.
 */
export function captureViewPixels(
  this: StudioEngine,
  x: number,
  y: number,
  width: number,
  height: number,
  step: number = 1
): { width: number; height: number; data: Uint8Array } | null {
  const canvas = this.renderer.domElement;
  const rect = canvas.getBoundingClientRect();
  if (rect.width === 0 || rect.height === 0) return null;
  const scale = canvas.width / rect.width;
  const px = Math.max(0, Math.floor((x - rect.left) * scale));
  const py = Math.max(0, Math.floor((y - rect.top) * scale));
  const pw = Math.min(canvas.width - px, Math.ceil(width * scale));
  const ph = Math.min(canvas.height - py, Math.ceil(height * scale));
  if (pw <= 0 || ph <= 0) return null;

  this.flushPendingResize();
  this.updateCameraPosition();
  if (this.postEngine) this.postEngine.render(performance.now() * 0.001);
  else this.renderer.render(this.scene, this.camera);

  const gl = this.renderer.getContext();
  this.renderer.setRenderTarget(null);
  const raw = new Uint8Array(pw * ph * 4);
  // WebGL rows start at the bottom of the canvas.
  gl.readPixels(px, canvas.height - py - ph, pw, ph, gl.RGBA, gl.UNSIGNED_BYTE, raw);

  const s = Math.max(1, Math.floor(step * scale));
  const outW = Math.ceil(pw / s);
  const outH = Math.ceil(ph / s);
  const data = new Uint8Array(outW * outH * 4);
  for (let oy = 0; oy < outH; oy++) {
    const srcRow = ph - 1 - oy * s;
    for (let ox = 0; ox < outW; ox++) {
      const si = (srcRow * pw + ox * s) * 4;
      const di = (oy * outW + ox) * 4;
      data[di] = raw[si];
      data[di + 1] = raw[si + 1];
      data[di + 2] = raw[si + 2];
      data[di + 3] = 255;
    }
  }
  return { width: outW, height: outH, data };
}

/**
 * Sample precise hex color from stroke, UV canvas texture, or screen framebuffer
 */
export function sampleColorAtScreen(this: StudioEngine, screenX: number, screenY: number, clientX?: number, clientY?: number): string {
  // 1. Check direct 3D raycast hit
  const hit = this.raycastModel(screenX, screenY);
  if (hit && hit.hit) {
    if (hit.mesh) {
      // Match against recorded strokes
      for (const strokeData of this.strokes.values()) {
        if (strokeData.meshes.includes(hit.mesh)) {
          return normalizeHexColor(strokeData.descriptor.settings.color, '#38bdf8');
        }
      }
    }
    // Sample painted UV map
    if (hit.uv) {
      const uvSample = this.uvEngine.sampleColorAtUV(hit.uv);
      if (uvSample) return normalizeHexColor(uvSample, '#38bdf8');
    }
  }

  // 2. Read direct pixel from WebGL/WebGPU canvas framebuffer
  try {
    const gl = this.renderer.getContext();
    const dom = this.renderer.domElement;
    const rect = dom.getBoundingClientRect();
    const pixelRatio = this.renderer.getPixelRatio() || 1;

    let px = 0;
    let py = 0;

    if (typeof clientX === 'number' && typeof clientY === 'number') {
      px = Math.floor((clientX - rect.left) * pixelRatio);
      py = Math.floor((rect.height - (clientY - rect.top)) * pixelRatio); // Invert Y for WebGL
    } else {
      px = Math.floor(((screenX + 1) * 0.5) * dom.width);
      py = Math.floor(((screenY + 1) * 0.5) * dom.height);
    }

    px = Math.max(0, Math.min(dom.width - 1, px));
    py = Math.max(0, Math.min(dom.height - 1, py));

    const pixel = new Uint8Array(4);
    gl.readPixels(px, py, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);

    if (pixel[3] > 0) {
      const r = pixel[0].toString(16).padStart(2, '0');
      const g = pixel[1].toString(16).padStart(2, '0');
      const b = pixel[2].toString(16).padStart(2, '0');
      return `#${r}${g}${b}`;
    }
  } catch (_) {}

  return '#38bdf8';
}

/**
 * Hardware WebGPU & WebGL2 Graphics Pipeline Inspection
 */
export async function detectGPUHardware(this: StudioEngine): Promise<GPUInfo> {
  try {
    // First probe next-gen WebGPU hardware adapter & compute capabilities
    const webgpuInfo = await webgpuPipeline.getReadyInfo();
    if (webgpuInfo && webgpuInfo.isWebGPUSupported) {
      this.gpuInfo = { ...webgpuInfo };
      this.onGPUInfoUpdate?.(this.gpuInfo);
      return this.gpuInfo;
    }

    // Fallback: WebGL2 Driver & Capability Inspection
    const gl = this.renderer.getContext();
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const unmaskedRenderer = ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : '';
    const unmaskedVendor = ext ? gl.getParameter(ext.UNMASKED_VENDOR_WEBGL) : '';
    const maxTex = gl.getParameter(gl.MAX_TEXTURE_SIZE) || 4096;
    const isWebGL2 = typeof WebGL2RenderingContext !== 'undefined' && gl instanceof WebGL2RenderingContext;

    this.gpuInfo = {
      backend: isWebGL2 ? 'webgl2' : 'webgl',
      adapterName: unmaskedRenderer || 'High-Performance WebGL Hardware Accelerator',
      vendor: unmaskedVendor || 'GPU Device',
      architecture: isWebGL2 ? 'OpenGL ES 3.0 / WebGL 2.0 Pipeline' : 'OpenGL ES 2.0 / WebGL 1.0 Pipeline',
      isWebGPUSupported: false,
      maxTextureDimension2D: maxTex,
      computeSupport: false,
      powerPreference: 'high-performance',
      driverVersion: 'WebGL Hardware Driver',
      msaaTier: 4,
    };
    this.onGPUInfoUpdate?.(this.gpuInfo);
  } catch (e) {
    console.warn('GPU hardware detection fallback:', e);
  }

  return this.gpuInfo;
}

export function getGPUInfo(this: StudioEngine): GPUInfo {
  return this.gpuInfo;
}

/**
 * Initializes non-destructive Liquify editing session on active layer strokes
 */
export function startLiquifySession(this: StudioEngine): void {
  this.liquifyEngine.beginSession(this.strokes, this.activeLayerId);
}

/**
 * Applies real-time 3D volumetric vertex deformation
 */
export function applyLiquifyAtScreen(
  this: StudioEngine,
  screenX: number,
  screenY: number,
  deltaScreenX: number,
  deltaScreenY: number,
  settings: LiquifySettings
): void {
  this.liquifyEngine.applyDeformation(
    screenX,
    screenY,
    deltaScreenX,
    deltaScreenY,
    this.camera,
    this.strokes,
    settings,
    this.activeLayerId
  );
}

/**
 * Toggles Hold-to-Compare A/B view
 */
export function setLiquifyCompare(this: StudioEngine, active: boolean): void {
  this.liquifyEngine.toggleCompare(active, this.strokes);
}

/**
 * Commits current deformed mesh geometry into permanent stroke points and history
 */
export function commitLiquify(this: StudioEngine): void {
  this.setLiquifyCompare(false);
  const { previous, modified } = this.liquifyEngine.commitSession();
  this.recordStrokeEdit(previous, modified);
}

/**
 * Discards live deformations and restores original base state
 */
export function discardLiquify(this: StudioEngine): void {
  this.liquifyEngine.discard(this.strokes);
}
