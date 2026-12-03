import * as THREE from 'three';
import type { BrushSettings } from '../../types';
import { MaterialCache } from '../materialCache';
import { globalShaderRegistry } from '../animatedShaders';
import { buildClayMesh } from './clayMesh';
import { createClayLibraryMaterial } from './clayMaterial';

/** One pen stroke turned into clay: 12 numbers per piece (start + size, end + carve, colour). */
export interface ClayStroke { id: number; pieces: Float32Array }

export interface ClayLook { radius: number; smoothness: number; carve: boolean; materialId: string }

/**
 * Clay sculpted right in the drawing (Project > Clay studio). The app's own pen makes each stroke,
 * so it lands where a line would (in the air, on the sheet or on a model); when the pen lifts, the
 * stroke becomes clay pieces and every piece is melted together into one smooth model in the scene.
 * There is no piece limit: the shape is built on the processor, not in a fixed-size GPU list.
 */
export class ClayInScene {
  readonly group = new THREE.Group();
  look: ClayLook = { radius: 0.15, smoothness: 0.25, carve: false, materialId: '' };
  private strokes: ClayStroke[] = [];
  private nextId = 1;
  private mesh: THREE.Mesh | null = null;
  private cache = new MaterialCache();
  private finish: THREE.Material | null = null;
  private listeners = new Set<() => void>();
  private lookFor: { from: BrushSettings; radius: number; carve: boolean; out: BrushSettings } | null = null;

  constructor(private hooks: { addTarget: (mesh: THREE.Mesh) => void; removeTarget: (mesh: THREE.Mesh) => void; changed: () => void }) {
    this.group.name = 'ClayInProgress';
  }

  get pieceCount(): number { return this.strokes.reduce((n, s) => n + s.pieces.length / 12, 0); }
  get hasClay(): boolean { return this.mesh !== null; }

  onChange(fn: () => void): () => void { this.listeners.add(fn); return () => this.listeners.delete(fn); }

  /** How the pen line looks while drawing: a plain tube as thick as the clay, see-through when carving. */
  strokeLook(settings: BrushSettings): BrushSettings {
    const cached = this.lookFor;
    if (cached && cached.from === settings && cached.radius === this.look.radius && cached.carve === this.look.carve) return cached.out;
    const out: BrushSettings = {
      ...settings, size: this.look.radius, opacity: this.look.carve ? 0.35 : 1, solidColor: settings.color,
      profile: 'tube', materialType: 'shaded', shaderEffect: undefined, animatedEffect: undefined, customShader: undefined,
      matcapUrl: undefined, patternType: 'none', pressureSensitivity: false, brushShape: 'round', brushWidthMultiplier: 1,
    };
    this.lookFor = { from: settings, radius: this.look.radius, carve: this.look.carve, out };
    return out;
  }

  setLook(next: Partial<ClayLook>): void {
    const smoothChanged = next.smoothness !== undefined && next.smoothness !== this.look.smoothness;
    const finishChanged = next.materialId !== undefined && next.materialId !== this.look.materialId;
    this.look = { ...this.look, ...next };
    if (finishChanged) this.setFinish(this.look.materialId);
    if (smoothChanged || finishChanged) this.rebuild();
    else this.emit();
  }

  /** Turns finished pen paths into clay. Returns the new strokes, for Undo. */
  addStrokes(paths: Array<{ points: THREE.Vector3[]; colour: string }>): ClayStroke[] {
    const made: ClayStroke[] = [];
    for (const path of paths) {
      const stroke = this.toStroke(path.points, path.colour);
      if (stroke) { this.strokes.push(stroke); made.push(stroke); }
    }
    if (made.length) this.rebuild();
    return made;
  }

  removeStrokes(strokes: ClayStroke[]): void {
    const gone = new Set(strokes.map((s) => s.id));
    this.strokes = this.strokes.filter((s) => !gone.has(s.id));
    this.rebuild();
  }

  restoreStrokes(strokes: ClayStroke[]): void {
    const have = new Set(this.strokes.map((s) => s.id));
    this.strokes.push(...strokes.filter((s) => !have.has(s.id)));
    // Pieces melt together in the order they were made, so keep that order.
    this.strokes.sort((a, b) => a.id - b.id);
    this.rebuild();
  }

  /** Hands the finished clay model over (Done). The clay here is then empty. */
  takeMesh(): THREE.Mesh | null {
    const mesh = this.mesh;
    if (!mesh) return null;
    this.group.remove(mesh);
    this.hooks.removeTarget(mesh);
    if (mesh.material === this.finish && this.finish) {
      const own = this.finish.clone();
      if (own instanceof THREE.ShaderMaterial) globalShaderRegistry.register(own);
      mesh.material = own;
      mesh.userData.clayMaterialPresetId = this.look.materialId;
    }
    this.mesh = null;
    this.strokes = [];
    return mesh;
  }

  dispose(): void {
    this.dropMesh();
    this.strokes = [];
    if (this.finish instanceof THREE.ShaderMaterial) globalShaderRegistry.unregister(this.finish);
    this.cache.clear();
    this.finish = null;
    this.listeners.clear();
  }

  private toStroke(points: THREE.Vector3[], colour: string): ClayStroke | null {
    if (!points.length) return null;
    const { radius, carve } = this.look;
    const spacing = Math.max(0.02, radius * 0.35);
    const kept = [points[0]];
    for (const p of points) if (p.distanceTo(kept[kept.length - 1]) >= spacing) kept.push(p);
    const last = points[points.length - 1];
    if (kept.length > 1 && kept[kept.length - 1] !== last && last.distanceTo(kept[kept.length - 1]) > spacing * 0.25) kept.push(last);
    const rgb = new THREE.Color(colour);
    const segments = kept.length === 1 ? [[kept[0], kept[0]]] : kept.slice(1).map((p, i) => [kept[i], p]);
    const pieces = new Float32Array(segments.length * 12);
    segments.forEach(([a, b], i) => {
      pieces.set([a.x, a.y, a.z, radius, b.x, b.y, b.z, carve ? 1 : 0, rgb.r, rgb.g, rgb.b, 1], i * 12);
    });
    return { id: this.nextId++, pieces };
  }

  private setFinish(id: string): void {
    if (this.finish instanceof THREE.ShaderMaterial) globalShaderRegistry.unregister(this.finish);
    this.finish = id ? createClayLibraryMaterial(id, this.cache) : null;
    if (this.finish instanceof THREE.ShaderMaterial) globalShaderRegistry.register(this.finish);
  }

  private dropMesh(): void {
    if (!this.mesh) return;
    this.group.remove(this.mesh);
    this.hooks.removeTarget(this.mesh);
    this.mesh.geometry.dispose();
    if (this.mesh.material !== this.finish) (this.mesh.material as THREE.Material).dispose();
    this.mesh = null;
  }

  private rebuild(): void {
    this.dropMesh();
    const count = this.pieceCount;
    if (count) {
      const capsules = new Float32Array(count * 12);
      let at = 0;
      for (const s of this.strokes) { capsules.set(s.pieces, at); at += s.pieces.length; }
      try {
        const mesh = buildClayMesh({ capsules, count, smoothness: this.look.smoothness, showBase: false, time: 0 }, 64);
        if (this.finish) { (mesh.material as THREE.Material).dispose(); mesh.material = this.finish; }
        this.mesh = mesh;
        this.group.add(mesh);
        this.hooks.addTarget(mesh);
      } catch {
        // Everything was carved away: nothing to show.
      }
    }
    this.hooks.changed();
    this.emit();
  }

  private emit(): void { this.listeners.forEach((fn) => fn()); }
}
