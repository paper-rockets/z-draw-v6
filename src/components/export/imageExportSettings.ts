// Export > Image: file type and picture size choices, plus the picture maker.
// The picture is drawn again at the chosen size (the 3D view is resized for one frame and put back),
// it is not a stretched screen capture.
import * as THREE from 'three';
import type { StudioEngine } from '../../core/studioEngine';

export type ImageFormat = 'png' | 'jpg';
export type ImageSize = 'screen' | '1080p' | '2k' | '4k' | 'square';

export const IMAGE_SIZES: { value: ImageSize; label: string; w: number; h: number }[] = [
  { value: 'screen', label: 'Screen', w: 0, h: 0 },
  { value: '1080p', label: '1080p', w: 1920, h: 1080 },
  { value: '2k', label: '2K', w: 2560, h: 1440 },
  { value: '4k', label: '4K', w: 3840, h: 2160 },
  { value: 'square', label: 'Square', w: 1080, h: 1080 },
];

const KEY = 'zd.exportImage';
const JPG_QUALITY = 0.92;

export function loadImageExportChoice(): { format: ImageFormat; size: ImageSize } {
  const fallback = { format: 'png' as ImageFormat, size: 'screen' as ImageSize };
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || 'null');
    const format: ImageFormat = raw?.format === 'jpg' ? 'jpg' : 'png';
    const size = IMAGE_SIZES.find((s) => s.value === raw?.size)?.value ?? 'screen';
    return { format, size };
  } catch {
    return fallback;
  }
}

export function saveImageExportChoice(choice: { format: ImageFormat; size: ImageSize }): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(choice));
  } catch {
    /* storage can be blocked: the choice just is not remembered */
  }
}

function backgroundCss(engine: StudioEngine): string {
  const bg = engine.scene.background;
  if (bg && (bg as THREE.Color).isColor) return '#' + (bg as THREE.Color).getHexString();
  const clear = new THREE.Color();
  engine.renderer.getClearColor(clear);
  return '#' + clear.getHexString();
}

/** Draws the scene at the chosen size and returns the file. Always puts the view back afterwards. */
export async function renderImageBlob(engine: StudioEngine, format: ImageFormat, size: ImageSize): Promise<Blob> {
  const choice = IMAGE_SIZES.find((s) => s.value === size) ?? IMAGE_SIZES[0];
  const renderer = engine.renderer;
  const canvas = renderer.domElement;
  engine.flushPendingResize();

  const prevSize = renderer.getSize(new THREE.Vector2());
  const prevRatio = renderer.getPixelRatio();
  const camera = engine.camera as THREE.PerspectiveCamera;
  const prevAspect = camera.aspect;
  const resize = choice.w > 0;

  const decal = (engine as any).cursorDecal as THREE.Object3D | undefined;
  const prevDecal = decal?.visible;
  if (decal) decal.visible = false;

  const out = document.createElement('canvas');
  try {
    if (resize) {
      renderer.setPixelRatio(1);
      renderer.setSize(choice.w, choice.h, false);
      camera.aspect = choice.w / choice.h;
      camera.updateProjectionMatrix();
    }
    engine.renderScene(null);
    out.width = canvas.width;
    out.height = canvas.height;
    const ctx = out.getContext('2d');
    if (!ctx) throw new Error('No 2D canvas');
    if (format === 'jpg') {
      // JPG has no see-through: lay the scene colour under the picture.
      ctx.fillStyle = backgroundCss(engine);
      ctx.fillRect(0, 0, out.width, out.height);
    }
    ctx.drawImage(canvas, 0, 0);
  } finally {
    if (resize) {
      renderer.setPixelRatio(prevRatio);
      renderer.setSize(prevSize.x, prevSize.y, false);
      camera.aspect = prevAspect;
      camera.updateProjectionMatrix();
    }
    if (decal && prevDecal !== undefined) decal.visible = prevDecal;
    engine.markDirty();
  }

  return new Promise<Blob>((resolve, reject) => {
    out.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('Could not make the picture'))),
      format === 'jpg' ? 'image/jpeg' : 'image/png',
      format === 'jpg' ? JPG_QUALITY : undefined,
    );
  });
}
