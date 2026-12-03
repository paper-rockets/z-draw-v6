import * as THREE from 'three';
import type { BrushSettings, StrokePoint } from '../types';
import type { StudioEngine } from './studioEngine';
import { StrokeSmoother } from './strokeSmoother';
import { drawnWidth } from '../shell/brushSize';

/**
 * Brush editor preview (owner 2026-11-21: "an actual editor for the brush", picked "own page, big preview").
 * Draws one sample line with the app's own line builder (beadGenerator) and the app's own line material
 * (materialCache), in a small scene of its own, into a picture for the editor. The sample is never added to
 * the drawing, so it is not saved, undone or exported.
 *
 * The sample hand path is a gentle S with a little hand shake, run through the app's own smoothing
 * (StrokeSmoother with the brush's Smoothing), so the Steadiness sliders show too. Pen pressure, when on,
 * rises and falls along the line like a real pen.
 */
const SAMPLES = 90;
const SPAN = 1.6; // across the picture, in the smoother's screen units (-0.8 .. 0.8)

function handPath(settings: BrushSettings): { x: number; y: number; pressure: number }[] {
  const smoother = new StrokeSmoother();
  const algorithm = settings.smoothingAlgorithm || 'streamline';
  const strength = settings.smoothingStrength ?? 0.55;
  const out: { x: number; y: number; pressure: number }[] = [];
  for (let i = 0; i < SAMPLES; i++) {
    const t = i / (SAMPLES - 1);
    const x = -SPAN / 2 + t * SPAN;
    // Gentle S plus a fixed hand shake (same every time, so only the sliders change the picture).
    const y = Math.sin(t * Math.PI * 2) * 0.24 + Math.sin(i * 1.7) * 0.003 + Math.sin(i * 4.3 + 1) * 0.0015;
    const pressure = settings.pressureSensitivity ? 0.25 + 0.75 * Math.sin(Math.min(1, t * 1.15) * Math.PI) ** 0.8 : 1;
    out.push(smoother.processPoint(x, y, pressure, algorithm, strength, i * 8));
  }
  return out;
}

let target: THREE.WebGLRenderTarget | null = null;

/**
 * Renders the sample line for `settings` and returns the picture (width x height pixels), or null when the
 * app's 3D view is not ready. `background` is the colour behind the line.
 */
export function renderBrushPreview(engine: StudioEngine, settings: BrushSettings, width: number, height: number, background: string): ImageData | null {
  const renderer = engine.renderer;
  if (!renderer || renderer.getContext().isContextLost() || width < 2 || height < 2) return null;

  const path = handPath(settings);
  // Owner 2026-11-22 (phone picture of Brush Studio: 'nothing shows up'): the sample was 1.2 long for a line about
  // 0.035 wide, so every brush showed as a hairline. The view is now framed on the brush: the line is about one
  // eighth of the sample long, so its grain, dots, bristles or clay shape fill the preview.
  const wide = drawnWidth(settings, settings.size) * (settings.labBrush?.width ?? 1)
    * (['spray', 'particles', 'leaves'].includes(settings.labBrush?.kind ?? '') ? 1.6 : 1);
  const length = Math.max(0.02, wide * 8);
  const scale = length / SPAN;
  const points: StrokePoint[] = path.map((p, i) => ({
    position: new THREE.Vector3(p.x * scale, p.y * scale, 0),
    normal: new THREE.Vector3(0, 0, 1),
    surfaceOffset: 0,
    pressure: p.pressure,
    isSurfaceHit: false,
    time: i * 8,
  }));
  const lineSettings: BrushSettings = { ...settings, drawingMode: 'spatial_3d', stickAndAirDraw: false, strokeSequenceIndex: 0 };
  const geometry = engine.beadGenerator.generateGeometry(points, lineSettings, []);
  const material = engine.materialCache.getStrokeMaterial(lineSettings, false, 1);
  const mesh = new THREE.Mesh(geometry, material);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(background);
  scene.environment = engine.scene.environment;
  scene.add(new THREE.HemisphereLight(0xffffff, 0x8a8a8a, 1.4));
  const sun = new THREE.DirectionalLight(0xffffff, 1.8);
  sun.position.set(1.5, 2.5, 4);
  scene.add(sun);
  scene.add(mesh);

  // Frame the sample line. Normally the view stays fixed, so Width and Tip width visibly change the line;
  // a line too big for that view (a very wide brush) makes the view step back until all of it shows.
  const aspect = width / height;
  const camera = new THREE.PerspectiveCamera(30, aspect, 0.01, 100);
  geometry.computeBoundingBox();
  const box = geometry.boundingBox ?? new THREE.Box3();
  const halfX = Math.max(length * 0.56, Math.abs(box.min.x), Math.abs(box.max.x)) * 1.06;
  const halfY = Math.max(length * 0.56 / aspect, Math.abs(box.min.y), Math.abs(box.max.y)) * 1.12;
  const tanHalf = Math.tan(THREE.MathUtils.degToRad(15));
  const distance = Math.max(halfX / (tanHalf * aspect), halfY / tanHalf) + Math.max(0, box.max.z);
  camera.position.set(0, 0, distance);
  camera.lookAt(0, 0, 0);

  if (!target || target.width !== width || target.height !== height) {
    target?.dispose();
    target = new THREE.WebGLRenderTarget(width, height, { depthBuffer: true });
    target.texture.colorSpace = THREE.SRGBColorSpace;
  }
  const previous = renderer.getRenderTarget();
  const previousClear = renderer.getClearColor(new THREE.Color());
  const previousAlpha = renderer.getClearAlpha();
  const pixels = new Uint8Array(width * height * 4);
  try {
    renderer.setRenderTarget(target);
    renderer.clear();
    renderer.render(scene, camera);
    renderer.readRenderTargetPixels(target, 0, 0, width, height, pixels);
  } finally {
    renderer.setRenderTarget(previous);
    renderer.setClearColor(previousClear, previousAlpha);
    geometry.dispose();
    engine.markDirty();
  }
  // WebGL rows run bottom to top; a picture runs top to bottom.
  const image = new ImageData(width, height);
  const row = width * 4;
  for (let y = 0; y < height; y++) image.data.set(pixels.subarray((height - 1 - y) * row, (height - y) * row), y * row);
  // See-through lines blend their alpha into the picture too; the picture itself is always solid
  // (owner 2026-11-21: the preview was 'barely visible' because the page showed through it).
  for (let i = 3; i < image.data.length; i += 4) image.data[i] = 255;
  return image;
}
