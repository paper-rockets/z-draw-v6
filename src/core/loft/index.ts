export {
  LoftSurfaceEngine,
  LoftSurface,
  normalizeStrokeInput,
  computeBishopFrameNormals,
  ArcLengthSplineRail,
  createDichroicMaterial,
  createDefaultLoftMaterial,
  clamp,
  toVector3,
  DICHROIC_VERTEX_SHADER,
  DICHROIC_FRAGMENT_SHADER,
} from './LoftSurfaceEngine';

export type {
  StrokeControlPoint,
  VectorStrokeDescriptor,
  DichroicMaterialOptions,
  LoftOptions,
  SerializedLoftDescriptor,
  NormalizedStroke,
  RailSample,
  SurfaceEvaluation,
} from './LoftSurfaceEngine';
