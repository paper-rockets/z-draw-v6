import * as THREE from 'three';
import { StudioEngine } from './studioEngine';
import { RocketsReplay } from './paperrockets/rocketsReplay';

/**
 * Replay you can spin: every line disappears, then the lines grow back one by one in the order
 * they were drawn, each from its start to its end. Nothing is changed in the drawing itself:
 * only what is shown. The view stays free (fingers, mouse, navigator), drawing is locked, and
 * Stop puts every line back exactly as it was.
 */

export type ReplaySpeed = 1 | 2 | 4;

export interface ReplayState {
  status: 'playing' | 'paused' | 'done';
  shown: number;
  total: number;
  speed: ReplaySpeed;
  autoTurn: boolean;
}

interface Saved {
  mesh: THREE.Mesh;
  visible: boolean;
  start: number;
  count: number;
  /** Elements the mesh draws when complete: its own draw range, or the whole buffer, or the instance count. */
  full: number;
  instanced: boolean;
}

/** About 30 seconds at normal speed, however many lines there are. */
const TARGET_TOTAL_MS = 30000;
const GAP_MS = 70;

const fullCount = (mesh: THREE.Mesh): { full: number; instanced: boolean } => {
  if ((mesh as THREE.InstancedMesh).isInstancedMesh) return { full: (mesh as THREE.InstancedMesh).count, instanced: true };
  const g = mesh.geometry as THREE.BufferGeometry;
  const n = g.index ? g.index.count : g.attributes.position?.count ?? 0;
  return { full: n, instanced: false };
};

export class StrokeReplay {
  private groups: Saved[][] = [];
  private durations: number[] = [];
  /** Set when the drawing is stored as big line batches (an opened PaperRockets drawing): see rocketsReplay.ts. */
  private rk: RocketsReplay | null = null;
  private unitMs = 30;
  private raf = 0;
  private clock = 0;
  private last = 0;
  private state: ReplayState = { status: 'playing', shown: 0, total: 0, speed: 1, autoTurn: false };

  constructor(private engine: StudioEngine, private onChange: (state: ReplayState) => void) {}

  /** Returns false when there is nothing to replay. */
  start(): boolean {
    this.stopLoop();
    this.restore();
    this.rk = RocketsReplay.create(this.engine);
    if (this.rk) {
      // Every real line gets its turn: about 30 seconds in all, never faster than 2 ms a line.
      this.unitMs = THREE.MathUtils.clamp(TARGET_TOTAL_MS / this.rk.total, 2, 350);
      this.groups = [];
      this.engine.setDrawingLocked(true);
      this.engine.markDirty();
      this.clock = 0;
      this.state = { ...this.state, status: 'playing', shown: 0, total: this.rk.total };
      this.emit();
      this.last = performance.now();
      this.raf = requestAnimationFrame(this.tick);
      return true;
    }
    const groups = this.engine.getStrokeMeshGroups();
    this.groups = groups
      .map((meshes) =>
        meshes
          .filter((m) => m && m.visible)
          .map((mesh) => {
            const g = mesh.geometry as THREE.BufferGeometry;
            const { full: buffer, instanced } = fullCount(mesh);
            // Line buffers are made bigger than the line; the draw range says how much is used.
            const used = instanced ? buffer : Math.max(0, Math.min(g.drawRange.count, buffer - g.drawRange.start));
            return { mesh, visible: mesh.visible, start: g.drawRange.start, count: g.drawRange.count, full: used, instanced };
          })
      )
      .filter((g) => g.length > 0);
    if (this.groups.length === 0) return false;

    // Longer lines take longer to draw, within limits, then everything is scaled to the target length.
    const raw = this.groups.map((g) => THREE.MathUtils.clamp(Math.max(...g.map((s) => s.full)) * 0.9, 260, 1500));
    const sum = raw.reduce((a, b) => a + b, 0) + GAP_MS * raw.length;
    const scale = sum > TARGET_TOTAL_MS ? TARGET_TOTAL_MS / sum : 1;
    this.durations = raw.map((d) => Math.max(60, d * scale));

    for (const g of this.groups) for (const s of g) s.mesh.visible = false;
    this.engine.setDrawingLocked(true);
    this.engine.markDirty();
    this.clock = 0;
    this.state = { ...this.state, status: 'playing', shown: 0, total: this.groups.length };
    this.emit();
    this.last = performance.now();
    this.raf = requestAnimationFrame(this.tick);
    return true;
  }

  pause() {
    if (this.state.status !== 'playing') return;
    this.state = { ...this.state, status: 'paused' };
    this.emit();
  }

  resume() {
    if (this.state.status !== 'paused') return;
    this.state = { ...this.state, status: 'playing' };
    this.last = performance.now();
    this.emit();
  }

  setSpeed(speed: ReplaySpeed) {
    this.state = { ...this.state, speed };
    this.emit();
  }

  setAutoTurn(on: boolean) {
    this.state = { ...this.state, autoTurn: on };
    this.emit();
  }

  /** Ends the replay and shows every line again, exactly as before. */
  stop() {
    this.stopLoop();
    this.restore();
    this.rk = null;
    this.groups = [];
    this.engine.setDrawingLocked(false);
    this.engine.markDirty();
  }

  private stopLoop() {
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0;
  }

  private restore() {
    this.rk?.restore();
    for (const g of this.groups) {
      for (const s of g) {
        s.mesh.visible = s.visible;
        if (s.instanced) (s.mesh as THREE.InstancedMesh).count = s.full;
        else (s.mesh.geometry as THREE.BufferGeometry).setDrawRange(s.start, s.count);
      }
    }
  }

  private emit() {
    this.onChange({ ...this.state });
  }

  private tick = (now: number) => {
    const dt = Math.min(100, now - this.last);
    this.last = now;
    // The loop keeps running while paused or done, so the slow turn and the free view stay live.
    if (this.state.autoTurn && this.state.status !== 'paused') {
      this.engine.orbitCamera(-0.00035 * dt, 0);
    }
    if (this.state.status === 'playing') {
      this.clock += dt * this.state.speed;
      this.apply();
    }
    this.engine.markDirty();
    this.raf = requestAnimationFrame(this.tick);
  };

  /** Shows every line whose turn has come, the current one only part of the way along. */
  private apply() {
    if (this.rk) {
      const shown = this.rk.apply(this.clock / this.unitMs);
      if (shown !== this.state.shown) {
        this.state = { ...this.state, shown };
        if (shown >= this.rk.total) this.state.status = 'done';
        this.emit();
      }
      return;
    }
    let t = this.clock;
    let shown = 0;
    for (let i = 0; i < this.groups.length; i++) {
      const d = this.durations[i];
      const f = t <= 0 ? 0 : Math.min(1, t / d);
      for (const s of this.groups[i]) {
        if (f <= 0) {
          s.mesh.visible = false;
          continue;
        }
        s.mesh.visible = s.visible;
        if (s.instanced) {
          (s.mesh as THREE.InstancedMesh).count = Math.max(1, Math.ceil(s.full * f));
        } else {
          const g = s.mesh.geometry as THREE.BufferGeometry;
          const n = f >= 1 ? s.count : Math.max(3, Math.floor((s.full * f) / 3) * 3);
          g.setDrawRange(s.start, n);
        }
      }
      if (f >= 1) shown++;
      t -= d + GAP_MS;
    }
    if (shown !== this.state.shown) {
      this.state = { ...this.state, shown };
      if (shown >= this.groups.length) this.state.status = 'done';
      this.emit();
    }
  }
}
