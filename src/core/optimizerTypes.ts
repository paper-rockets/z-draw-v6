import type * as THREE from 'three';

export interface OptimiseOptions {
  triangleBudget: number;
  maxTextureSize: number;
  onProgress?: (fraction: number, step: string) => void;
  signal?: AbortSignal;
  /** Composite shape/attribute error, relative to mesh extent. Default 0.01. */
  maxError?: number;
  /** Estimated extra working memory, not a browser memory guarantee. Default 256 MiB. */
  maxWorkingBytes?: number;
}
export const DEFAULT_BUDGETS = {
  lowPower: { triangleBudget: 250_000, maxTextureSize: 1024 },
  normal: { triangleBudget: 1_000_000, maxTextureSize: 2048 },
} as const;
export interface ModelStats {
  /** Triangles across all mesh uses, including instances and hidden parts. */
  triangles: number;
  /** Vertices across distinct geometries, counted once when shared. */
  vertices: number;
  meshes: number;
  materials: number;
  textures: number;
  geometryBytes: number;
  textureBytes: number;
  /** Geometry storage plus estimated GPU texture storage, NOT file size or total RAM. */
  estimatedBytes: number;
  maxTextureSize: number;
  unknownTextureSizes: number;
  drawCalls: number;
}
export interface OptimiseReport {
  before: ModelStats;
  after: ModelStats;
  durationMs: number;
  warnings: string[];
  changed: boolean;
  budgetMet: boolean;
}
export type NumericArray = Float32Array | Float64Array | Uint32Array | Int32Array |
  Uint16Array | Int16Array | Uint8Array | Int8Array | Uint8ClampedArray;
export interface PackedAttribute {
  name: string;
  array: NumericArray;
  itemSize: number;
  normalized: boolean;
  gpuType: number;
}
export interface GeometryInput {
  attributes: PackedAttribute[];
  index: Uint32Array | null;
  groups: Array<{ start: number; count: number; materialIndex?: number }>;
  target: number;
  maxError: number;
}
export interface GeometryOutput {
  attributes: PackedAttribute[];
  index: Uint16Array | Uint32Array;
  groups: GeometryInput['groups'];
  box: [number, number, number, number, number, number];
  error: number;
  saved: boolean;
}
export interface GeometryJob {
  source: THREE.BufferGeometry;
  meshes: THREE.Mesh[];
  triangles: number;
  target: number;
  bytes: number;
  safe: boolean;
}
export interface Plan {
  nodes: THREE.Object3D[];
  meshes: THREE.Mesh[];
  geometries: GeometryJob[];
  protectedMaterials: Set<THREE.Material>;
  materials: Set<THREE.Material>;
  warnings: Set<string>;
}
