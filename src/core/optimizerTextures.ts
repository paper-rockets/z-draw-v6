import * as THREE from 'three';
import { abortable, breathe, checkAbort } from './optimizerAsync';
import { supportedMaterial } from './optimizerPlan';
import { textureSize, textureSlots } from './optimizerStats';
import type { Plan } from './optimizerTypes';

export interface TextureStage {
  materials: Map<THREE.Material, THREE.Material>;
  textures: Map<THREE.Texture, THREE.Texture>;
  canvases: HTMLCanvasElement[];
  bytes: number;
}
export function emptyTextureStage(): TextureStage {
  return { materials: new Map(), textures: new Map(), canvases: [], bytes: 0 };
}
function canResize(t: THREE.Texture): boolean {
  if (t.constructor !== THREE.Texture && t.constructor !== THREE.CanvasTexture) return false;
  if (t.isRenderTargetTexture || t.mipmaps.length || t.type !== THREE.UnsignedByteType ||
    t.format !== THREE.RGBAFormat || t.mapping !== THREE.UVMapping || t.onUpdate) return false;
  const image: unknown = t.image;
  return (typeof HTMLImageElement !== 'undefined' && image instanceof HTMLImageElement) ||
    (typeof HTMLCanvasElement !== 'undefined' && image instanceof HTMLCanvasElement) ||
    (typeof ImageBitmap !== 'undefined' && image instanceof ImageBitmap) ||
    (typeof OffscreenCanvas !== 'undefined' && image instanceof OffscreenCanvas);
}
function newTexture(t: THREE.Texture, canvas: HTMLCanvasElement): THREE.Texture {
  // Texture.clone() shares Source and increments its version. Avoid it during staging.
  const copy = new THREE.Texture(canvas, t.mapping as THREE.Mapping, t.wrapS, t.wrapT, t.magFilter,
    t.minFilter, t.format as THREE.PixelFormat, t.type, t.anisotropy, t.colorSpace as THREE.ColorSpace);
  copy.name = t.name; copy.channel = t.channel;
  copy.offset.copy(t.offset); copy.repeat.copy(t.repeat); copy.center.copy(t.center);
  copy.rotation = t.rotation; copy.matrixAutoUpdate = t.matrixAutoUpdate; copy.matrix.copy(t.matrix);
  copy.generateMipmaps = t.generateMipmaps; copy.premultiplyAlpha = t.premultiplyAlpha;
  // Bitmap upload ignores Texture.flipY. Canvas upload doesn't.
  copy.flipY = typeof ImageBitmap !== 'undefined' && t.image instanceof ImageBitmap ? false : t.flipY;
  copy.unpackAlignment = t.unpackAlignment; copy.userData = t.userData; copy.needsUpdate = true;
  return copy;
}
export async function stageTextures(plan: Plan, size: number, memory: number, stage: TextureStage,
  signal?: AbortSignal, progress?: (value: number) => void): Promise<void> {
  const textures = new Set<THREE.Texture>();
  for (const mat of plan.materials) if (!plan.protectedMaterials.has(mat) && supportedMaterial(mat)) {
    for (const [, t] of textureSlots(mat)) textures.add(t);
  }
  let done = 0;
  for (const t of textures) {
    checkAbort(signal);
    const [w, h] = textureSize(t);
    if (Math.max(w, h) > size) {
      if (!canResize(t) || !w || !h) plan.warnings.add('A compressed, live, custom or special texture was kept.');
      else if (typeof createImageBitmap !== 'function' || typeof document === 'undefined') {
        plan.warnings.add('This browser cannot resize these textures safely in the background. They were kept.');
      } else {
        const ratio = size / Math.max(w, h);
        const width = Math.max(1, Math.round(w * ratio)), height = Math.max(1, Math.round(h * ratio));
        const cost = w * h * 4 + width * height * 12;
        if (cost + stage.bytes > memory) plan.warnings.add('A texture needed too much temporary memory and was kept.');
        else {
          const bitmap = await abortable(createImageBitmap(t.image as ImageBitmapSource, {
            resizeWidth: width, resizeHeight: height, resizeQuality: 'high',
            colorSpaceConversion: 'none', premultiplyAlpha: 'none', imageOrientation: 'from-image',
          }), signal, image => image.close());
          try {
            checkAbort(signal);
            const canvas = document.createElement('canvas');
            canvas.width = width; canvas.height = height; stage.canvases.push(canvas);
            const ctx = canvas.getContext('2d', { alpha: true });
            if (!ctx) throw new Error('The browser could not prepare a smaller texture.');
            ctx.drawImage(bitmap, 0, 0);
            ctx.getImageData(0, 0, 1, 1); // Check CORS cleanliness before committing.
            stage.textures.set(t, newTexture(t, canvas)); stage.bytes += width * height * 4;
          } finally { bitmap.close(); }
        }
      }
    }
    progress?.(++done / Math.max(1, textures.size)); await breathe(signal);
  }
  for (const mat of plan.materials) {
    if (plan.protectedMaterials.has(mat) || !supportedMaterial(mat)) continue;
    const changed = textureSlots(mat).filter(([, t]) => stage.textures.has(t));
    if (!changed.length) continue;
    const copy = mat.clone();
    for (const [key, t] of changed) (copy as unknown as Record<string, unknown>)[key] = stage.textures.get(t)!;
    stage.materials.set(mat, copy);
  }
}
export function discardTextures(stage: TextureStage): void {
  stage.materials.forEach(m => m.dispose()); stage.textures.forEach(t => t.dispose());
  stage.canvases.forEach(c => { c.width = 1; c.height = 1; });
  stage.materials.clear(); stage.textures.clear(); stage.canvases.length = 0;
}
