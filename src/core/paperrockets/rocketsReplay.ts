import * as THREE from 'three';
import type { StudioEngine } from '../studioEngine';

/**
 * Replay for drawings that are stored as a few big line batches (an opened PaperRockets drawing,
 * or any project opened with thousands of lines). Nothing is rebuilt: each batch keeps its lines in
 * the order they were drawn, so "the first N lines of this batch" is just a draw range from 0 to the
 * end of line N. Lines kept as their own mesh are shown / hidden. restore() puts every draw range
 * and every visible flag back exactly as it was.
 */

interface Item {
  /** Index of the batch (chunk) this line lives in, or -1 for a line with its own meshes. */
  chunk: number;
  /** End of the line inside the chunk's index buffer. */
  end: number;
  count: number;
  start: number;
  meshes?: THREE.Mesh[];
}

interface SavedChunk {
  mesh: THREE.Mesh;
  rangeStart: number;
  rangeCount: number;
}

export class RocketsReplay {
  readonly total: number;
  private applied = 0;
  private ends: number[];
  private partialChunk = -1;

  private constructor(
    private items: Item[],
    private chunks: SavedChunk[],
    private meshState: Map<THREE.Mesh, boolean>,
  ) {
    this.total = items.length;
    this.ends = new Array(chunks.length).fill(0);
  }

  /** Returns null when the drawing has no batched lines (the normal replay then handles it). */
  static create(engine: StudioEngine): RocketsReplay | null {
    const bm = engine.strokePipeline?.batchManager;
    if (!bm) return null;
    const items: Item[] = [];
    const chunks: SavedChunk[] = [];
    const chunkOf = new Map<THREE.Mesh, number>();
    const meshState = new Map<THREE.Mesh, boolean>();
    let batched = 0;
    for (const [id, entry] of engine.strokes) {
      const span = entry.batchId ? bm.getStrokeSpan(id) : null;
      if (span) {
        if (!span.mesh.visible) continue;
        let ci = chunkOf.get(span.mesh);
        if (ci === undefined) {
          const dr = span.mesh.geometry.drawRange;
          ci = chunks.length;
          chunks.push({ mesh: span.mesh, rangeStart: dr.start, rangeCount: dr.count });
          chunkOf.set(span.mesh, ci);
        }
        items.push({ chunk: ci, end: span.indexStart + span.indexCount, count: span.indexCount, start: span.indexStart });
        batched++;
      } else {
        const meshes = entry.meshes.filter((m) => m && m.visible);
        if (meshes.length === 0) continue;
        for (const m of meshes) meshState.set(m, m.visible);
        items.push({ chunk: -1, end: 0, count: 0, start: 0, meshes });
      }
    }
    if (batched === 0 || items.length === 0) return null;
    const rk = new RocketsReplay(items, chunks, meshState);
    rk.reset();
    return rk;
  }

  /** Hides every line. */
  private reset(): void {
    this.ends.fill(0);
    this.applied = 0;
    this.partialChunk = -1;
    for (const c of this.chunks) c.mesh.geometry.setDrawRange(0, 0);
    for (const it of this.items) if (it.meshes) for (const m of it.meshes) m.visible = false;
  }

  /** Shows the first floor(progress) lines, and the next one part of the way along. Cheap to call every frame. */
  apply(progress: number): number {
    const p = Math.max(0, Math.min(this.total, progress));
    const n = Math.floor(p);
    const frac = p - n;
    const touched = new Set<number>();
    if (n < this.applied) {
      this.reset();
      for (let c = 0; c < this.chunks.length; c++) touched.add(c);
    }
    for (let i = this.applied; i < n; i++) {
      const it = this.items[i];
      if (it.chunk >= 0) {
        if (it.end > this.ends[it.chunk]) this.ends[it.chunk] = it.end;
        touched.add(it.chunk);
      } else if (it.meshes) {
        for (const m of it.meshes) m.visible = true;
      }
    }
    this.applied = n;
    if (this.partialChunk >= 0) {
      touched.add(this.partialChunk);
      this.partialChunk = -1;
    }
    // The line being drawn right now grows along its length.
    let growing: Item | null = null;
    if (n < this.total) {
      growing = this.items[n];
      if (growing.chunk >= 0) {
        touched.add(growing.chunk);
        this.partialChunk = growing.chunk;
      } else if (growing.meshes && frac > 0) {
        for (const m of growing.meshes) m.visible = true;
      }
    }
    for (const ci of touched) {
      let end = this.ends[ci];
      if (growing && growing.chunk === ci && frac > 0) {
        const part = Math.max(3, Math.floor((growing.count * frac) / 3) * 3);
        end = Math.max(end, growing.start + part);
      }
      this.chunks[ci].mesh.geometry.setDrawRange(0, end);
    }
    return n;
  }

  /** Total triangles-worth of indices currently drawn (for tests). */
  drawnIndexCount(): number {
    return this.chunks.reduce((a, c) => a + (c.mesh.geometry.drawRange.count === Infinity ? 0 : c.mesh.geometry.drawRange.count), 0);
  }

  restore(): void {
    for (const c of this.chunks) c.mesh.geometry.setDrawRange(c.rangeStart, c.rangeCount);
    for (const [m, v] of this.meshState) m.visible = v;
  }
}
