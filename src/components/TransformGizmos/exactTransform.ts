import * as THREE from 'three';
import type { StudioEngine } from '../../core/studioEngine';
import type { TransformTargetScope } from '../../types';
import { isValidScope } from './paperRocketsTransformRouter';

export type ExactTransformKind = 'distance' | 'angle' | 'scale';
export type ExactTransformAxis = 'x' | 'y' | 'z' | 'screen' | 'uniform';

export interface ExactTransformRequest {
  kind: ExactTransformKind;
  axis: ExactTransformAxis;
  value: string;
}

/** Matches the Tactile gizmo's accepted units and defaults. */
export function parseExactTransformValue(value: string, kind: ExactTransformKind): number {
  const match = String(value).trim().match(/^([+-]?(?:\d+(?:\.\d*)?|\.\d+))\s*(mm|cm|m|deg|°|x|×|%)?$/i);
  if (!match) throw new TypeError('Enter a number with m, cm, mm, degrees, x or %');
  const amount = Number(match[1]);
  const unit = (match[2] || '').toLowerCase();
  if (!Number.isFinite(amount)) throw new TypeError('Number must be finite');

  if (kind === 'distance') {
    if (unit && !['m', 'cm', 'mm'].includes(unit)) throw new TypeError('Distance needs m, cm or mm');
    return amount * ({ mm: 0.001, cm: 0.01, m: 1, '': 1 }[unit] as number);
  }
  if (kind === 'angle') {
    if (unit && !['deg', '°'].includes(unit)) throw new TypeError('Angle needs degrees');
    return amount * Math.PI / 180;
  }
  if (unit && !['x', '×', '%'].includes(unit)) throw new TypeError('Scale needs x or %');
  const factor = unit === '%' ? amount / 100 : amount;
  if (factor <= 0) throw new RangeError('Scale must be positive');
  return factor;
}

/** Applies one exact transform as one undo step. */
export function applyExactTransform(
  engine: StudioEngine,
  scope: TransformTargetScope,
  request: ExactTransformRequest,
): boolean {
  if (!isValidScope(engine, scope)) return false;
  const amount = parseExactTransformValue(request.value, request.kind);

  if (request.kind === 'distance' && !['x', 'y', 'z'].includes(request.axis)) {
    throw new TypeError('Move needs an X, Y or Z axis');
  }
  if (request.kind === 'angle' && !['x', 'y', 'z', 'screen'].includes(request.axis)) {
    throw new TypeError('Rotate needs X, Y, Z or Screen');
  }
  if (request.kind === 'scale' && !['x', 'y', 'z', 'uniform'].includes(request.axis)) {
    throw new TypeError('Scale needs X, Y, Z or All');
  }

  engine.beginTransform(scope);
  try {
    const center = engine.getSelectionCenter(scope);
    const vector = new THREE.Vector3(request.axis === 'x' ? 1 : 0, request.axis === 'y' ? 1 : 0, request.axis === 'z' ? 1 : 0);
    const matrix = new THREE.Matrix4();
    if (request.kind === 'distance') {
      vector.multiplyScalar(amount);
      matrix.makeTranslation(vector.x, vector.y, vector.z);
    } else if (request.kind === 'angle') {
      if (request.axis === 'screen') engine.getCamera().getWorldDirection(vector);
      matrix.makeRotationAxis(vector.normalize(), amount);
    } else {
      matrix.makeScale(
        request.axis === 'x' || request.axis === 'uniform' ? amount : 1,
        request.axis === 'y' || request.axis === 'uniform' ? amount : 1,
        request.axis === 'z' || request.axis === 'uniform' ? amount : 1,
      );
    }
    const transform = request.kind === 'distance' ? matrix : new THREE.Matrix4()
      .makeTranslation(center.x, center.y, center.z).multiply(matrix)
      .multiply(new THREE.Matrix4().makeTranslation(-center.x, -center.y, -center.z));
    engine.applyTransformMatrix(transform, scope);
    engine.endTransform();
    engine.markDirty();
    return true;
  } catch (error) {
    engine.cancelTransform();
    throw error;
  }
}
