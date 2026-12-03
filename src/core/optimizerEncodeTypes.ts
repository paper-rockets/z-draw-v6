import type { GeometryInput } from './optimizerTypes';
export type PropertyValue = string | number | boolean | number[];
export interface ResourceDescription {
  type: string;
  values: Record<string, PropertyValue>;
  colors: Record<string, number[]>;
  vectors: Record<string, number[]>;
  maps: Record<string, number>;
}
export interface EncodeInput {
  nodes: Array<{ parent: number; mesh: boolean; name: string; matrix: number[];
    visible: boolean; geometry: number; materials: number[]; arrayMaterial: boolean }>;
  geometries: GeometryInput[];
  materials: ResourceDescription[];
  textures: Array<{ image: ImageBitmap; values: Record<string, PropertyValue>; matrix: number[];
    offset: number[]; repeat: number[]; center: number[] }>;
}
