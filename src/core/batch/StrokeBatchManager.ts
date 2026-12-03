import * as THREE from 'three';
import type { BrushSettings, LayerBlendMode } from '../../types';

export interface BatchedStrokeEntry {
  strokeId: string;
  batchId: string;
  layerId: string;
  boundingBox: THREE.Box3;
  vertexStart: number;
  vertexCount: number;
  indexStart: number;
  indexCount: number;
  renderOrder: number;
  isCutout: boolean;
  unbatched: boolean;
}

export interface StrokeBatchChunk {
  batchId: string;
  layerId: string;
  materialKey: string;
  material: THREE.Material | THREE.Material[];
  sampleSettings: BrushSettings;
  parentGroup: THREE.Group;
  mesh: THREE.Mesh;
  boundingBox: THREE.Box3;
  entries: Map<string, BatchedStrokeEntry>;
  /** Sorted array for O(log N) binary search from raycast faceIndex -> strokeId */
  faceToStrokeMap: Array<{ triStart: number; triEnd: number; strokeId: string }>;
  dirtyUnbatchedCount: number;
}

interface PendingStrokeGeometry {
  strokeId: string;
  layerId: string;
  geometry: THREE.BufferGeometry;
  boundingBox: THREE.Box3;
  renderOrder: number;
  isCutout: boolean;
}

interface PendingBucket {
  bucketKey: string;
  layerId: string;
  materialKey: string;
  material: THREE.Material | THREE.Material[];
  sampleSettings: BrushSettings;
  parentGroup: THREE.Group;
  visible: boolean;
  items: PendingStrokeGeometry[];
}

export interface StrokeBatchManagerOptions {
  maxStrokesPerChunk?: number;
  maxVerticesPerChunk?: number;
  batchThreshold?: number;
  onStrokeUnbatched?: (strokeId: string, meshes: THREE.Mesh[]) => void;
  attachCutoutOutline?: (mesh: THREE.Mesh) => void;
}

type TypedArray =
  | Float32Array
  | Float64Array
  | Int8Array
  | Uint8Array
  | Uint8ClampedArray
  | Int16Array
  | Uint16Array
  | Int32Array
  | Uint32Array;

type TypedArrayConstructor = new (length: number) => TypedArray;

function markBufferSubRangeUpdated(attr: THREE.BufferAttribute, start: number, count: number): void {
  if (typeof (attr as any).addUpdateRange === 'function') {
    (attr as any).addUpdateRange(start, count);
  } else if ('updateRange' in attr) {
    (attr as any).updateRange = { offset: start, count };
  }
  attr.needsUpdate = true;
}

export class StrokeBatchManager {
  private maxStrokesPerChunk: number;
  private maxVerticesPerChunk: number;
  public readonly batchThreshold: number;
  private onStrokeUnbatched?: (strokeId: string, meshes: THREE.Mesh[]) => void;
  private attachCutoutOutline?: (mesh: THREE.Mesh) => void;

  private chunks = new Map<string, StrokeBatchChunk>();
  private strokeToChunk = new Map<string, string>();
  private pendingBuckets = new Map<string, PendingBucket>();
  private batchCounter = 0;

  public isBulkLoading = false;

  constructor(options: StrokeBatchManagerOptions = {}) {
    this.maxStrokesPerChunk = options.maxStrokesPerChunk ?? 1500;
    this.maxVerticesPerChunk = options.maxVerticesPerChunk ?? 150_000;
    this.batchThreshold = options.batchThreshold ?? 250;
    this.onStrokeUnbatched = options.onStrokeUnbatched;
    this.attachCutoutOutline = options.attachCutoutOutline;
  }

  public beginBulkBatch(): void {
    this.isBulkLoading = true;
  }

  public queueGeometryForBatch(params: {
    strokeId: string;
    layerId: string;
    geometry: THREE.BufferGeometry;
    material: THREE.Material | THREE.Material[];
    settings: BrushSettings;
    parentGroup: THREE.Group;
    renderOrder: number;
    visible: boolean;
    isCutout: boolean;
    strokeRadius?: number;
  }): void {
    const {
      strokeId,
      layerId,
      geometry,
      material,
      settings,
      parentGroup,
      renderOrder,
      visible,
      isCutout,
      strokeRadius = 0.01,
    } = params;

    if (!geometry.boundingBox) geometry.computeBoundingBox();
    const bbox = geometry.boundingBox ? geometry.boundingBox.clone() : new THREE.Box3();
    bbox.expandByScalar(Math.max(strokeRadius, 1e-4));

    const matSingle = Array.isArray(material) ? material[0] : material;
    const materialKey =
      (matSingle as any)?.userData?.rocketMaterialKey ??
      (matSingle as any)?.uuid ??
      'default_mat';
    const isTransparent = (matSingle as any)?.transparent === true;
    const bucketKey = `${parentGroup.uuid}::${layerId}::${materialKey}::${isTransparent ? 'T' : 'O'}::${isCutout ? 'C' : 'S'}`;

    let bucket = this.pendingBuckets.get(bucketKey);
    if (!bucket) {
      bucket = {
        bucketKey,
        layerId,
        materialKey,
        material,
        sampleSettings: settings,
        parentGroup,
        visible,
        items: [],
      };
      this.pendingBuckets.set(bucketKey, bucket);
    }

    bucket.items.push({
      strokeId,
      layerId,
      geometry,
      boundingBox: bbox,
      renderOrder,
      isCutout,
    });
  }

  /**
   * Merges all queued stroke geometries into chunked BufferGeometries, adds chunk meshes
   * to their target scene groups, and disposes the temporary individual BufferGeometries.
   */
  public flushBulkBatch(): Map<string, string> {
    const assignments = new Map<string, string>();

    for (const bucket of this.pendingBuckets.values()) {
      let slice: PendingStrokeGeometry[] = [];
      let sliceVerts = 0;

      for (const item of bucket.items) {
        const pos = item.geometry.getAttribute('position');
        const verts = pos ? pos.count : 0;
        if (verts === 0) {
          item.geometry.dispose();
          continue;
        }

        const fullByCount = slice.length >= this.maxStrokesPerChunk;
        const fullByVerts = slice.length > 0 && sliceVerts + verts > this.maxVerticesPerChunk;

        if (fullByCount || fullByVerts) {
          const chunk = this.buildChunk(bucket, slice);
          if (chunk) {
            for (const s of slice) assignments.set(s.strokeId, chunk.batchId);
          }
          slice = [];
          sliceVerts = 0;
        }

        slice.push(item);
        sliceVerts += verts;
      }

      if (slice.length > 0) {
        const chunk = this.buildChunk(bucket, slice);
        if (chunk) {
          for (const s of slice) assignments.set(s.strokeId, chunk.batchId);
        }
      }
    }

    this.pendingBuckets.clear();
    this.isBulkLoading = false;
    return assignments;
  }

  private buildChunk(bucket: PendingBucket, items: PendingStrokeGeometry[]): StrokeBatchChunk | null {
    let totalVertices = 0;
    let totalIndices = 0;

    const attrSpecs = new Map<
      string,
      { itemSize: number; arrayType: TypedArrayConstructor; normalized: boolean }
    >();

    for (const item of items) {
      const geom = item.geometry;
      const pos = geom.getAttribute('position');
      if (!pos || pos.count === 0) continue;

      totalVertices += pos.count;
      const idx = geom.getIndex();
      totalIndices += idx ? idx.count : pos.count;

      for (const [name, attr] of Object.entries(geom.attributes)) {
        if (attr instanceof THREE.BufferAttribute && !attrSpecs.has(name)) {
          attrSpecs.set(name, {
            itemSize: attr.itemSize,
            arrayType: attr.array.constructor as TypedArrayConstructor,
            normalized: attr.normalized,
          });
        }
      }
    }

    if (totalVertices === 0 || totalIndices === 0) {
      for (const item of items) item.geometry.dispose();
      return null;
    }

    const mergedAttrs = new Map<
      string,
      {
        array: TypedArray;
        spec: { itemSize: number; arrayType: TypedArrayConstructor; normalized: boolean };
      }
    >();

    for (const [name, spec] of attrSpecs.entries()) {
      mergedAttrs.set(name, {
        array: new spec.arrayType(totalVertices * spec.itemSize),
        spec,
      });
    }

    const useUint32 = totalVertices > 65535;
    const mergedIndices = useUint32
      ? new Uint32Array(totalIndices)
      : new Uint16Array(totalIndices);

    const batchId = `stroke_batch_${++this.batchCounter}`;
    const entries = new Map<string, BatchedStrokeEntry>();
    const faceToStrokeMap: Array<{ triStart: number; triEnd: number; strokeId: string }> = [];
    const chunkBox = new THREE.Box3();

    let vertexOffset = 0;
    let indexOffset = 0;

    for (const item of items) {
      const geom = item.geometry;
      const pos = geom.getAttribute('position');
      if (!pos || pos.count === 0) {
        geom.dispose();
        continue;
      }

      const vertCount = pos.count;
      const vertexStart = vertexOffset;
      const indexStart = indexOffset;

      for (const [attrName, target] of mergedAttrs.entries()) {
        const srcAttr = geom.getAttribute(attrName) as THREE.BufferAttribute | undefined;
        const itemSize = target.spec.itemSize;
        const destOffset = vertexStart * itemSize;

        if (srcAttr) {
          target.array.set(srcAttr.array as ArrayLike<number>, destOffset);
        } else if (attrName === 'color') {
          target.array.fill(1, destOffset, destOffset + vertCount * itemSize);
        }
      }

      const srcIndex = geom.getIndex();
      let indexCount = 0;
      if (srcIndex) {
        const srcArr = srcIndex.array;
        indexCount = srcIndex.count;
        for (let i = 0; i < indexCount; i++) {
          mergedIndices[indexOffset++] = srcArr[i] + vertexStart;
        }
      } else {
        indexCount = vertCount;
        for (let i = 0; i < indexCount; i++) {
          mergedIndices[indexOffset++] = vertexStart + i;
        }
      }

      vertexOffset += vertCount;

      if (indexCount > 0) {
        faceToStrokeMap.push({
          triStart: Math.floor(indexStart / 3),
          triEnd: Math.floor((indexStart + indexCount) / 3),
          strokeId: item.strokeId,
        });
      }

      chunkBox.union(item.boundingBox);

      entries.set(item.strokeId, {
        strokeId: item.strokeId,
        batchId,
        layerId: item.layerId,
        boundingBox: item.boundingBox,
        vertexStart,
        vertexCount: vertCount,
        indexStart,
        indexCount,
        renderOrder: item.renderOrder,
        isCutout: item.isCutout,
        unbatched: false,
      });

      this.strokeToChunk.set(item.strokeId, batchId);

      // Free individual geometry now that its data is merged in chunk arrays
      geom.dispose();
    }

    const mergedGeometry = new THREE.BufferGeometry();
    for (const [attrName, target] of mergedAttrs.entries()) {
      mergedGeometry.setAttribute(
        attrName,
        new THREE.BufferAttribute(target.array, target.spec.itemSize, target.spec.normalized)
      );
    }
    mergedGeometry.setIndex(new THREE.BufferAttribute(mergedIndices, 1));
    mergedGeometry.boundingBox = chunkBox.clone();
    mergedGeometry.computeBoundingSphere();

    const batchMesh = new THREE.Mesh(mergedGeometry, bucket.material);
    batchMesh.name = batchId;
    batchMesh.visible = bucket.visible;
    batchMesh.renderOrder = items[0]?.renderOrder ?? 10;

    const isCutout = items[0]?.isCutout ?? false;
    if (isCutout) {
      batchMesh.castShadow = false;
      batchMesh.receiveShadow = false;
    }

    batchMesh.userData = {
      isStrokeBatch: true,
      batchId,
      layerId: bucket.layerId,
      isCutout,
    };

    bucket.parentGroup.add(batchMesh);

    const chunk: StrokeBatchChunk = {
      batchId,
      layerId: bucket.layerId,
      materialKey: bucket.materialKey,
      material: bucket.material,
      sampleSettings: bucket.sampleSettings,
      parentGroup: bucket.parentGroup,
      mesh: batchMesh,
      boundingBox: chunkBox,
      entries,
      faceToStrokeMap,
      dirtyUnbatchedCount: 0,
    };

    this.chunks.set(batchId, chunk);
    return chunk;
  }

  /**
   * Resolves a Three.js Raycaster intersection on a batch mesh back to its `strokeId` in O(log N).
   */
  public resolveStrokeIdFromIntersection(intersection: THREE.Intersection): string | null {
    const obj = intersection.object;
    if (!obj?.userData?.isStrokeBatch) return null;

    const batchId = obj.userData.batchId as string;
    const chunk = this.chunks.get(batchId);
    if (!chunk || intersection.faceIndex == null) return null;

    const targetTri = intersection.faceIndex;
    const list = chunk.faceToStrokeMap;

    let low = 0;
    let high = list.length - 1;
    while (low <= high) {
      const mid = (low + high) >>> 1;
      const item = list[mid];
      if (targetTri < item.triStart) {
        high = mid - 1;
      } else if (targetTri >= item.triEnd) {
        low = mid + 1;
      } else {
        const entry = chunk.entries.get(item.strokeId);
        return entry && !entry.unbatched ? item.strokeId : null;
      }
    }
    return null;
  }

  /**
   * Fast two-level AABB filter (chunk box -> stroke box) returning candidate batched strokeIds
   * whose bounding box intersects `ray` expanded by `radiusWorld`.
   */
  public getBatchedStrokesIntersectingRay(ray: THREE.Ray, radiusWorld: number): string[] {
    const candidates: string[] = [];
    const expandedBox = new THREE.Box3();

    for (const chunk of this.chunks.values()) {
      if (!chunk.mesh.visible) continue;
      expandedBox.copy(chunk.boundingBox).expandByScalar(radiusWorld);
      if (!ray.intersectsBox(expandedBox)) continue;

      for (const entry of chunk.entries.values()) {
        if (entry.unbatched) continue;
        expandedBox.copy(entry.boundingBox).expandByScalar(radiusWorld);
        if (ray.intersectsBox(expandedBox)) {
          candidates.push(entry.strokeId);
        }
      }
    }
    return candidates;
  }

  /**
   * Extracts a single stroke from its batch chunk into a standalone `THREE.Mesh`, mounts it
   * to the scene, zeros out its triangles in the batch index buffer, and notifies `StrokePipeline`.
   */
  public unbatchStroke(strokeId: string): THREE.Mesh[] | null {
    const batchId = this.strokeToChunk.get(strokeId);
    if (!batchId) return null;

    const chunk = this.chunks.get(batchId);
    if (!chunk) return null;

    const entry = chunk.entries.get(strokeId);
    if (!entry || entry.unbatched) return null;

    entry.unbatched = true;
    chunk.dirtyUnbatchedCount++;
    this.strokeToChunk.delete(strokeId);

    const chunkGeom = chunk.mesh.geometry;
    const standaloneGeom = new THREE.BufferGeometry();

    // 1. Slice vertex attributes for this stroke
    for (const [attrName, attr] of Object.entries(chunkGeom.attributes)) {
      if (!(attr instanceof THREE.BufferAttribute)) continue;
      const itemSize = attr.itemSize;
      const start = entry.vertexStart * itemSize;
      const end = (entry.vertexStart + entry.vertexCount) * itemSize;
      const slicedArray = (attr.array as TypedArray).slice(start, end);
      standaloneGeom.setAttribute(
        attrName,
        new THREE.BufferAttribute(slicedArray, itemSize, attr.normalized)
      );
    }

    // 2. Slice indices (rebased to 0) and zero out the range in the batch mesh
    const chunkIndexAttr = chunkGeom.getIndex();
    if (chunkIndexAttr) {
      const chunkIdxArr = chunkIndexAttr.array as Uint16Array | Uint32Array;
      const standaloneIdxArr =
        entry.vertexCount > 65535
          ? new Uint32Array(entry.indexCount)
          : new Uint16Array(entry.indexCount);

      const vStart = entry.vertexStart;
      const iStart = entry.indexStart;
      const iCount = entry.indexCount;

      for (let i = 0; i < iCount; i++) {
        standaloneIdxArr[i] = chunkIdxArr[iStart + i] - vStart;
        chunkIdxArr[iStart + i] = 0; // Degenerate triangle hides it in batch mesh
      }

      standaloneGeom.setIndex(new THREE.BufferAttribute(standaloneIdxArr, 1));
      markBufferSubRangeUpdated(chunkIndexAttr, iStart, iCount);
    }

    standaloneGeom.boundingBox = entry.boundingBox.clone();
    standaloneGeom.computeBoundingSphere();

    const mesh = new THREE.Mesh(standaloneGeom, chunk.material);
    mesh.visible = chunk.mesh.visible;
    mesh.renderOrder = entry.renderOrder;
    if (entry.isCutout) {
      mesh.castShadow = false;
      mesh.receiveShadow = false;
      mesh.userData = { ...mesh.userData, isCutout: true };
      this.attachCutoutOutline?.(mesh);
    }

    chunk.parentGroup.add(mesh);

    const meshes = [mesh];
    this.onStrokeUnbatched?.(strokeId, meshes);

    if (chunk.dirtyUnbatchedCount >= chunk.entries.size) {
      this.disposeChunk(chunk.batchId);
    }

    return meshes;
  }

  /**
   * Removes a stroke from its batch in O(1) time without creating a standalone mesh
   * (used when a stroke is deleted or cut by the partial/vacuum eraser).
   */
  public removeBatchedStroke(strokeId: string): boolean {
    const batchId = this.strokeToChunk.get(strokeId);
    if (!batchId) return false;

    const chunk = this.chunks.get(batchId);
    if (!chunk) return false;

    const entry = chunk.entries.get(strokeId);
    if (!entry || entry.unbatched) return false;

    entry.unbatched = true;
    chunk.dirtyUnbatchedCount++;
    this.strokeToChunk.delete(strokeId);

    const chunkIndexAttr = chunk.mesh.geometry.getIndex();
    if (chunkIndexAttr) {
      const arr = chunkIndexAttr.array as Uint16Array | Uint32Array;
      arr.fill(0, entry.indexStart, entry.indexStart + entry.indexCount);
      markBufferSubRangeUpdated(chunkIndexAttr, entry.indexStart, entry.indexCount);
    }

    if (chunk.dirtyUnbatchedCount >= chunk.entries.size) {
      this.disposeChunk(chunk.batchId);
    }
    return true;
  }

  /**
   * Updates visibility and material opacity/blendMode for all batch chunks in O(chunks) time.
   */
  public syncLayerStates(
    getLayerState: (layerId: string) => {
      visible: boolean;
      opacity: number;
      locked: boolean;
      blendMode: LayerBlendMode;
    } | null,
    getStrokeMaterial: (
      settings: BrushSettings,
      stickAndAirDraw: boolean,
      opacity: number,
      blendMode?: LayerBlendMode
    ) => THREE.Material | THREE.Material[]
  ): void {
    for (const chunk of this.chunks.values()) {
      const state = getLayerState(chunk.layerId);
      if (!state) continue;
      chunk.mesh.visible = state.visible;
      const mat = getStrokeMaterial(
        chunk.sampleSettings,
        true,
        state.opacity,
        state.blendMode
      );
      chunk.material = mat;
      chunk.mesh.material = mat;
    }
  }

  public setLayerVisibility(layerId: string, visible: boolean): void {
    for (const chunk of this.chunks.values()) {
      if (chunk.layerId === layerId) {
        chunk.mesh.visible = visible;
      }
    }
  }

  public deleteLayerBatches(layerId: string): void {
    for (const chunk of Array.from(this.chunks.values())) {
      if (chunk.layerId === layerId) {
        this.disposeChunk(chunk.batchId);
      }
    }
  }

  public getStats(): { totalChunks: number; totalBatchedStrokes: number } {
    return {
      totalChunks: this.chunks.size,
      totalBatchedStrokes: this.strokeToChunk.size,
    };
  }

  /** Where one batched stroke sits inside its chunk's index buffer (used by the replay). Null when not batched. */
  public getStrokeSpan(strokeId: string): { mesh: THREE.Mesh; indexStart: number; indexCount: number } | null {
    const batchId = this.strokeToChunk.get(strokeId);
    const chunk = batchId ? this.chunks.get(batchId) : undefined;
    const entry = chunk?.entries.get(strokeId);
    if (!chunk || !entry || entry.unbatched) return null;
    return { mesh: chunk.mesh, indexStart: entry.indexStart, indexCount: entry.indexCount };
  }

  public getBatchMeshes(): THREE.Mesh[] {
    const meshes: THREE.Mesh[] = [];
    for (const chunk of this.chunks.values()) {
      if (chunk.mesh.visible) {
        meshes.push(chunk.mesh);
      }
    }
    return meshes;
  }

  public disposeChunk(batchId: string): void {
    const chunk = this.chunks.get(batchId);
    if (!chunk) return;

    chunk.parentGroup.remove(chunk.mesh);
    chunk.mesh.geometry.dispose();

    for (const entry of chunk.entries.values()) {
      if (!entry.unbatched) {
        this.strokeToChunk.delete(entry.strokeId);
      }
    }
    this.chunks.delete(batchId);
  }

  public disposeAll(): void {
    for (const batchId of Array.from(this.chunks.keys())) {
      this.disposeChunk(batchId);
    }
    this.pendingBuckets.clear();
    this.strokeToChunk.clear();
    this.isBulkLoading = false;
  }
}
