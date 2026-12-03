import * as THREE from 'three';

/**
 * A small picture of one model on its own (no drawing, grid or sky), seen three-quarters from the front
 * in soft studio light. Uses the app's own renderer, drawing into an off-screen picture, so no second
 * WebGL context is opened (that matters on the tablet). Returns a PNG data URL, or null if it fails.
 */
export function renderModelThumbnail(
  renderer: THREE.WebGLRenderer,
  object: THREE.Object3D,
  size = 256,
  background = '#2c2c2e'
): string | null {
  const box = new THREE.Box3().setFromObject(object);
  if (box.isEmpty()) return null;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(background);
  scene.add(new THREE.HemisphereLight(0xffffff, 0x404048, 1.6));
  const key = new THREE.DirectionalLight(0xffffff, 2.2);
  key.position.set(3, 5, 4);
  scene.add(key);

  // Shares geometry and materials with the original, so nothing is copied in memory
  const copy = object.clone(true);
  scene.add(copy);

  const centre = box.getCenter(new THREE.Vector3());
  const radius = Math.max(box.getSize(new THREE.Vector3()).length() / 2, 1e-3);
  const camera = new THREE.PerspectiveCamera(35, 1, radius / 100, radius * 100);
  const distance = (radius / Math.sin(THREE.MathUtils.degToRad(35) / 2)) * 1.05;
  camera.position.copy(centre).add(new THREE.Vector3(0.75, 0.55, 1).normalize().multiplyScalar(distance));
  camera.lookAt(centre);

  const target = new THREE.WebGLRenderTarget(size, size, { samples: 4 });
  target.texture.colorSpace = THREE.SRGBColorSpace;
  const previousTarget = renderer.getRenderTarget();
  const previousAutoClear = renderer.autoClear;
  try {
    renderer.autoClear = true;
    renderer.setRenderTarget(target);
    renderer.render(scene, camera);
    const pixels = new Uint8Array(size * size * 4);
    renderer.readRenderTargetPixels(target, 0, 0, size, size, pixels);

    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    const image = ctx.createImageData(size, size);
    // WebGL rows run bottom-up; the picture runs top-down
    for (let y = 0; y < size; y++) {
      const from = (size - 1 - y) * size * 4;
      image.data.set(pixels.subarray(from, from + size * 4), y * size * 4);
    }
    ctx.putImageData(image, 0, 0);
    return canvas.toDataURL('image/png');
  } catch (err) {
    console.warn('Model thumbnail failed:', err);
    return null;
  } finally {
    renderer.setRenderTarget(previousTarget);
    renderer.autoClear = previousAutoClear;
    target.dispose();
    scene.remove(copy);
  }
}
