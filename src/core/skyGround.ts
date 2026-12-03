import * as THREE from 'three';

export type GroundKind = 'none' | 'grass' | 'sand';

/** Tint for the ground under each sky, so a sunset ground is warm and a night ground is dark. */
const SKY_TINT: Record<string, number> = {
  'clear-day': 0xffffff,
  'sunset-dusk': 0xffc8a0,
  'misty-dawn': 0xd8dcd8,
  'midnight-stars': 0x2c3248,
  'rain-storm': 0x7a828c,
  'cyber-aurora': 0x4a5a70,
  off: 0xffffff,
};

/** Plain flat colours (no texture). */
const FLAT_COLOURS: Record<Exclude<GroundKind, 'none'>, number> = {
  grass: 0x6b9a4a,
  sand: 0xd2bd90,
};

/** Soft edge: opaque near the middle, fading to nothing so the ground melts into the sky haze. */
function makeFadeTexture(): THREE.CanvasTexture {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  grad.addColorStop(0, '#fff');
  grad.addColorStop(0.45, '#fff');
  grad.addColorStop(1, '#000');
  g.fillStyle = grad;
  g.fillRect(0, 0, size, size);
  return new THREE.CanvasTexture(c);
}

/** A big flat disc under the scene (plain colour, no custom shader, so it works on every GPU). */
export class SkyGround {
  private mesh: THREE.Mesh | null = null;
  private material: THREE.MeshBasicMaterial | null = null;
  private fade: THREE.Texture | null = null;
  private kind: GroundKind = 'none';

  constructor(private scene: THREE.Scene) {}

  getKind(): GroundKind { return this.kind; }

  set(kind: GroundKind, skyPresetId: string): void {
    this.kind = kind;
    if (kind === 'none') {
      if (this.mesh) this.mesh.visible = false;
      return;
    }
    if (!this.mesh) {
      this.fade = makeFadeTexture();
      this.material = new THREE.MeshBasicMaterial({
        alphaMap: this.fade,
        transparent: true,
        fog: false,
        depthWrite: false,
        toneMapped: false,
      });
      const geo = new THREE.CircleGeometry(900, 48);
      geo.rotateX(-Math.PI / 2);
      this.mesh = new THREE.Mesh(geo, this.material);
      this.mesh.name = 'SkyGround';
      this.mesh.renderOrder = -900; // after the sky dome, before everything else
      this.mesh.frustumCulled = false;
      this.mesh.raycast = () => {};
      // Just under the grid and the ground shadow, so neither flickers against it
      this.mesh.position.y = -1.22;
      this.scene.add(this.mesh);
    }
    this.material!.map = null;
    this.material!.color.setHex(FLAT_COLOURS[kind]).multiply(new THREE.Color(SKY_TINT[skyPresetId] ?? 0xffffff));
    this.material!.needsUpdate = true;
    this.mesh.visible = true;
  }

  dispose(): void {
    if (this.mesh) {
      this.scene.remove(this.mesh);
      this.mesh.geometry.dispose();
    }
    this.material?.dispose();
    this.fade?.dispose();
    this.mesh = null;
  }
}
