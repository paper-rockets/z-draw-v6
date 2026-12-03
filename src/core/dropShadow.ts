import * as THREE from 'three';
import type { StrokeDescriptor } from '../types';

/**
 * Owner 2026-11-18 ("no true visual reference when you're rotating"): a soft shadow straight down under the
 * drawing, on the floor. Lines close to the floor cast a darker, sharper shadow, lines high above a fainter,
 * softer one, so turning the view shows where the drawing sits and how high it is.
 *
 * How: each line's own points are dropped straight down onto a small picture (2D canvas), blurred more the
 * higher they are, and the picture is laid on a plane on the floor. The lines' shaders shape them on the graphics
 * card, so the points are used instead of rendering the meshes. It is only redrawn when the lines change
 * (checked a few times a second), never just because the view turns.
 */
const RES = 512;
const KEY = 'zd.dropShadow';
/** Height bands: each band is drawn once and blurred once (higher = lighter and softer). */
const BANDS = 4;
export const DROP_SHADOW_EVENT = 'zd:drop-shadow';

/** On unless turned off (Project > Display). */
export const readDropShadowSetting = (): boolean => {
  try { return localStorage.getItem(KEY) !== '0'; } catch { return true; }
};
export const writeDropShadowSetting = (on: boolean): void => {
  try { localStorage.setItem(KEY, on ? '1' : '0'); } catch { /* not remembered */ }
  window.dispatchEvent(new Event(DROP_SHADOW_EVENT));
};

type StrokeEntry = { descriptor: StrokeDescriptor; meshes: THREE.Mesh[] };
type Line = { xs: Float32Array; zs: Float32Array; ys: Float32Array; width: number };

const shown = (obj: THREE.Object3D): boolean => {
  for (let o: THREE.Object3D | null = obj; o; o = o.parent) if (!o.visible) return false;
  return true;
};

export class DropShadow {
  readonly group = new THREE.Group();
  private readonly plane: THREE.Mesh;
  private readonly canvas = document.createElement('canvas');
  private readonly band = document.createElement('canvas');
  private readonly texture: THREE.CanvasTexture;
  private readonly point = new THREE.Vector3();
  private enabled = readDropShadowSetting();
  private lastKey = '';
  private lastCheck = -Infinity;

  constructor(
    private readonly strokes: () => Map<string, StrokeEntry>,
    private readonly floorY: () => number,
    private readonly onChanged: () => void,
    scene: THREE.Scene,
    /** Owner 2026-11-20: the shadow falls away from the studio light (Light menu ball), and the Light menu's Floor shadow switch turns it off. */
    private readonly light: () => { direction: { x: number; y: number; z: number }; floorShadow: boolean; realShadows?: boolean } = () => ({ direction: { x: 0, y: 1, z: 0 }, floorShadow: true }),
  ) {
    this.canvas.width = this.canvas.height = RES;
    this.band.width = this.band.height = RES;
    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.generateMipmaps = true;
    this.texture.minFilter = THREE.LinearMipmapLinearFilter;
    this.texture.anisotropy = 4;
    this.group.name = 'DropShadowGroup';
    // Lies flat, facing up; canvas top edge = the far (-z) side.
    const geometry = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    this.plane = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ map: this.texture, transparent: true, opacity: 0.7, depthWrite: false, toneMapped: false }));
    this.plane.name = 'DropShadow';
    this.plane.renderOrder = 1;
    this.plane.raycast = () => {};
    this.group.add(this.plane);
    this.group.visible = false;
    scene.add(this.group);
    window.addEventListener(DROP_SHADOW_EVENT, this.onSetting);
  }

  private readonly onSetting = () => {
    this.enabled = readDropShadowSetting();
    this.lastKey = '';
    if (!this.enabled && this.group.visible) this.group.visible = false;
    this.onChanged();
  };

  /** Called before each frame; redraws the shadow only when the lines changed. */
  update(time: number): void {
    if (!this.enabled) return;
    if (time - this.lastCheck < 250) return;
    this.lastCheck = time;
    const light = this.light();
    // Owner 2026-11-20 ('still have these odd shadows'): where the lines already cast real shadows from the light, this
    // painted shadow only added a second, darker blur under them. It now stands in only when real shadows are off.
    if (!light.floorShadow || light.realShadows) {
      if (this.group.visible) { this.group.visible = false; this.onChanged(); }
      this.lastKey = '';
      return;
    }
    // Direction the shadow slides per unit of height: away from the light. A low light is held at about 70 degrees
    // from straight up, so shadows never run off to the horizon.
    const d = light.direction;
    const len = Math.hypot(d.x, d.y, d.z) || 1;
    const up = Math.max(0.35, d.y / len);
    const slideX = -(d.x / len) / up, slideZ = -(d.z / len) / up;

    const entries = this.strokes();
    // A running number, not a long text: cheap even with thousands of lines.
    let key = entries.size;
    let k = 1;
    const used: { entry: StrokeEntry; mesh: THREE.Mesh }[] = [];
    entries.forEach((entry, id: string) => {
      const mesh = entry.meshes[0];
      if (!mesh || !shown(mesh) || entry.descriptor.points.length === 0 || entry.descriptor.settings.materialType === 'cutout') return;
      mesh.updateWorldMatrix(true, false);
      const m = mesh.matrixWorld.elements;
      k++;
      let h = entry.descriptor.points.length + id.length * 7;
      for (let c = 0; c < id.length; c += 3) h = (h * 31 + id.charCodeAt(c)) % 1000003;
      key += k * (h + m[12] * 1013 + m[13] * 2027 + m[14] * 3049 + m[0] * 401 + m[5] * 409 + m[2] * 419 + m[8] * 421 + m[10] * 431);
      used.push({ entry, mesh });
    });
    const floor = this.floorY();
    const fullKey = `${key.toFixed(4)}|${k}|${floor.toFixed(3)}|${slideX.toFixed(2)},${slideZ.toFixed(2)}`;
    if (fullKey === this.lastKey) return;
    this.lastKey = fullKey;
    this.draw(used, floor, slideX, slideZ);
  }

  private draw(used: { entry: StrokeEntry; mesh: THREE.Mesh }[], floor: number, slideX = 0, slideZ = 0): void {
    const lines: Line[] = [];
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity, maxY = -Infinity;
    for (const { entry, mesh } of used) {
      const pts = entry.descriptor.points;
      const xs = new Float32Array(pts.length), ys = new Float32Array(pts.length), zs = new Float32Array(pts.length);
      for (let i = 0; i < pts.length; i++) {
        const p = this.point.copy(pts[i].position).applyMatrix4(mesh.matrixWorld);
        const h = Math.max(0, p.y - floor);
        p.x += slideX * h; p.z += slideZ * h; // where the light ray through this point meets the floor
        xs[i] = p.x; ys[i] = p.y; zs[i] = p.z;
        if (p.y <= floor) continue; // under the floor: no shadow on it
        if (p.x < minX) minX = p.x; if (p.x > maxX) maxX = p.x;
        if (p.z < minZ) minZ = p.z; if (p.z > maxZ) maxZ = p.z;
        if (p.y > maxY) maxY = p.y;
      }
      lines.push({ xs, ys, zs, width: Math.max(0.012, (entry.descriptor.settings.size || 0.03) * 1.2) });
    }
    if (!Number.isFinite(minX)) {
      if (this.group.visible) { this.group.visible = false; this.onChanged(); }
      return;
    }
    const height = Math.max(0.5, maxY - floor);
    const pad = 0.25 + 0.25 * height;
    const size = Math.max(1, maxX - minX + pad * 2, maxZ - minZ + pad * 2);
    const cx = (minX + maxX) / 2, cz = (minZ + maxZ) / 2;
    const left = cx - size / 2, top = cz - size / 2;
    const scale = RES / size; // pixels per world unit

    const ctx = this.canvas.getContext('2d')!;
    const bandCtx = this.band.getContext('2d')!;
    ctx.clearRect(0, 0, RES, RES);
    ctx.lineCap = bandCtx.lineCap = 'round';
    ctx.lineJoin = bandCtx.lineJoin = 'round';
    for (let band = 0; band < BANDS; band++) {
      const from = (band / BANDS) * height, to = ((band + 1) / BANDS) * height;
      bandCtx.clearRect(0, 0, RES, RES);
      bandCtx.strokeStyle = '#000';
      let any = false;
      for (const line of lines) {
        bandCtx.lineWidth = Math.max(9, line.width * scale); // thin lines still leave a readable mark
        bandCtx.beginPath();
        let open = false;
        for (let i = 0; i < line.xs.length; i++) {
          const h = line.ys[i] - floor;
          const inBand = h > 0 && h >= from && (h < to || band === BANDS - 1);
          if (!inBand) { open = false; continue; }
          const px = (line.xs[i] - left) * scale, py = (line.zs[i] - top) * scale;
          if (!open) { bandCtx.moveTo(px, py); if (line.xs.length === 1 || i === line.xs.length - 1) bandCtx.lineTo(px + 0.01, py); open = true; any = true; }
          else bandCtx.lineTo(px, py);
        }
        bandCtx.stroke();
      }
      if (!any) continue;
      const mid = (from + to) / 2 / height; // 0 = at the floor, 1 = the highest line
      ctx.globalAlpha = 1 - 0.4 * mid;
      ctx.filter = `blur(${(0.8 + 3.5 * mid).toFixed(1)}px)`;
      ctx.drawImage(this.band, 0, 0);
    }
    ctx.filter = 'none';
    ctx.globalAlpha = 1;
    this.texture.needsUpdate = true;
    this.group.position.set(cx, floor + 0.004, cz);
    this.plane.scale.set(size, 1, size);
    this.group.visible = true;
    this.onChanged(); // the new shadow must reach the screen even while the view is still
  }

  dispose(): void {
    window.removeEventListener(DROP_SHADOW_EVENT, this.onSetting);
    this.group.parent?.remove(this.group);
    this.texture.dispose();
    (this.plane.material as THREE.Material).dispose();
    this.plane.geometry.dispose();
  }
}
