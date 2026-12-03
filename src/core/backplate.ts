import * as THREE from 'three';

/**
 * A picture fixed to the screen behind everything that is drawn (Paper Rockets "backplate").
 * It is a full-screen quad at the far depth, drawn first, so lines and models sit in front.
 */
export class Backplate {
  private mesh: THREE.Mesh | null = null;
  private texture: THREE.Texture | null = null;
  private dataUrl: string | null = null;
  /** Bumped by every set/clear, so a picture that finishes loading late can tell it was replaced or removed. */
  private generation = 0;
  private readonly screen = new THREE.Vector2(1, 1);

  constructor(private readonly scene: THREE.Scene, private readonly onChange: () => void) {}

  public isOn(): boolean {
    return this.mesh !== null;
  }

  /** The picture as a data URL, so it can be saved in the project file. */
  public getDataUrl(): string | null {
    return this.dataUrl;
  }

  /** The full-screen quad (the cutout pass shows it in its background step). */
  public getMesh(): THREE.Mesh | null {
    return this.mesh;
  }

  /** Shows a picture (data URL) as the backplate, covering the whole screen. */
  public async set(dataUrl: string): Promise<void> {
    const generation = ++this.generation;
    const texture = await new THREE.TextureLoader().loadAsync(dataUrl);
    // Removed or replaced while this picture was loading: drop it, never bring it back.
    if (generation !== this.generation) { texture.dispose(); return; }
    texture.colorSpace = THREE.SRGBColorSpace;
    this.clear();
    this.generation = generation;
    const img = texture.image as { width: number; height: number };
    const uniforms = {
      uMap: { value: texture },
      uImageAspect: { value: img.width / Math.max(1, img.height) },
      uScreen: { value: this.screen },
    };
    const material = new THREE.ShaderMaterial({
      uniforms,
      depthTest: false,
      depthWrite: false,
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 1.0, 1.0); }',
      fragmentShader: [
        'uniform sampler2D uMap; uniform float uImageAspect; uniform vec2 uScreen; varying vec2 vUv;',
        'void main(){',
        '  float screenAspect = uScreen.x / max(uScreen.y, 1.0);',
        '  vec2 uv = vUv - 0.5;',
        '  if (screenAspect > uImageAspect) uv.y *= uImageAspect / screenAspect; else uv.x *= screenAspect / uImageAspect;',
        '  gl_FragColor = texture2D(uMap, uv + 0.5);',
        '  #include <colorspace_fragment>',
        '}',
      ].join('\n'),
    });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material);
    mesh.name = 'Backplate';
    mesh.frustumCulled = false;
    mesh.renderOrder = -1000;
    mesh.raycast = () => {};
    mesh.onBeforeRender = (renderer) => renderer.getSize(this.screen);
    this.scene.add(mesh);
    this.mesh = mesh;
    this.texture = texture;
    this.dataUrl = dataUrl;
    this.onChange();
  }

  public clear(): void {
    this.generation++;
    if (this.mesh) {
      this.scene.remove(this.mesh);
      this.mesh.geometry.dispose();
      (this.mesh.material as THREE.Material).dispose();
    }
    this.texture?.dispose();
    this.mesh = null;
    this.texture = null;
    this.dataUrl = null;
    this.onChange();
  }
}
