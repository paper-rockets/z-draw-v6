// @ts-nocheck
/**
 * @fileoverview PaperRockets Engine Module for Z Draw V4
 * Self-contained 3D vector drawing and rendering subsystem.
 */

export { PaperRocketsEngine } from './PaperRocketsEngine.js';
export { GeometryEngine, VectorStroke, BrushType } from './GeometryEngine.js';
export { PaperRocketsRenderer } from './PaperRocketsRenderer.js';
export { InputManager } from './InputManager.js';
export {
  PaperRocketsSerializer,
  exportPaperRocketsFile,
  parsePaperRocketsFile,
  PaperRocketsFormatError,
  BrushType as SerializerBrushType,
  StrokeFlags
} from './PaperRocketsSerializer.js';

export * from './paperrocketsShapes';
export * from './paperrocketsMaterial';
export * from './paperrocketsStage';
export * from './paperrocketsImport';
export * from './paperrocketsParse';
export * from './lz4Decompress';
