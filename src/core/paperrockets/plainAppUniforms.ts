import * as THREE from 'three';
import { paperrocketsUniforms } from './paperrocketsMaterial';

const size = new THREE.Vector2();
const rgb = new THREE.Color();

/**
 * Outside an opened PaperRockets drawing nothing feeds the line shader's screen uniforms.
 * Patterns need the real screen size, and Cutout needs the real background to show through
 * (without this it painted default white and patterns came out as noise).
 */
export function syncPlainAppRocketUniforms(scene: THREE.Scene, renderer: THREE.WebGLRenderer): void {
  const u = paperrocketsUniforms;
  renderer.getDrawingBufferSize(size);
  u.uResolution.value.copy(size);

  const bg = scene.background as THREE.Color | THREE.Texture | null;
  u.uBackplateOn.value = 0;
  u.uBackplateRaw.value = 0;
  if (bg && (bg as THREE.Color).isColor) {
    (bg as THREE.Color).getRGB(rgb, THREE.SRGBColorSpace);
    u.uBackColor.value.set(rgb.r, rgb.g, rgb.b);
  } else if (bg && (bg as THREE.Texture).isTexture && !(bg as THREE.CubeTexture).isCubeTexture
    && (bg as THREE.Texture).mapping === THREE.UVMapping) {
    u.uBackplate.value = bg as THREE.Texture;
    u.uBackplateOn.value = 1;
    u.uBackplateRaw.value = 1;
  } else {
    // A sky or an unusual background: fall back to the colour the renderer clears to
    renderer.getClearColor(rgb);
    rgb.getRGB(rgb, THREE.SRGBColorSpace);
    u.uBackColor.value.set(rgb.r, rgb.g, rgb.b);
  }
}
