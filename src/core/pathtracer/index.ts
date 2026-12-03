export {
  WebGPUPathTracer,
  MaterialType,
  PathTracerMaterialType,
  isWebGPUAvailable,
  isWebGPUSupported,
  PATH_TRACER_WGSL,
  TONEMAP_WGSL,
} from './WebGPUPathTracer';
export { packSheetRects, sheetRectsFromMeshes } from './sheetRects';
export type { SheetRectInput } from './sheetRects';
export { DEFAULT_SKY, skyFrameFromScene } from './proceduralSky';
export type { SkySettings } from './proceduralSky';

export type {
  PathTracerCamera,
  WebGPUPathTracerOptions,
  CapsulePrimitive,
  InternalBVHNode,
  StrokeInput,
  MaterialTypeValue,
} from './WebGPUPathTracer';
