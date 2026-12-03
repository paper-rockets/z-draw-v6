import * as THREE from 'three';

export type PuckAxis = 'screen' | 'x' | 'y' | 'z';
export type PuckAction = 'move' | 'rotate' | 'resize' | 'free' | 'view' | 'place';
export const axisVector = (axis: PuckAxis, camera: THREE.Camera) => axis === 'screen'
  ? camera.getWorldDirection(new THREE.Vector3()).normalize()
  : new THREE.Vector3(axis === 'x' ? 1 : 0, axis === 'y' ? 1 : 0, axis === 'z' ? 1 : 0);
export const about = (pivot: THREE.Vector3, matrix: THREE.Matrix4) => new THREE.Matrix4()
  .makeTranslation(pivot.x, pivot.y, pivot.z).multiply(matrix)
  .multiply(new THREE.Matrix4().makeTranslation(-pivot.x, -pivot.y, -pivot.z));

/** Total, not incremental, transforms. A drag's result is independent of event rate. */
export function puckTransform(action: PuckAction, axis: PuckAxis, dx: number, dy: number,
  camera: THREE.Camera, pivot: THREE.Vector3, pixelScale: number, snapDegrees: number,
  scaleAxis: PuckAxis | 'all' | 'width' | 'height' = 'all') {
  const right = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0).normalize();
  const up = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 1).normalize();
  const vector = axisVector(axis, camera);
  let value = 0;
  let matrix = new THREE.Matrix4();
  if (action === 'move') {
    const delta = new THREE.Vector3();
    if (axis === 'screen') delta.addScaledVector(right, dx * pixelScale).addScaledVector(up, -dy * pixelScale);
    else {
      const vx = vector.dot(right), vy = -vector.dot(up), length = Math.hypot(vx, vy);
      value = length > 0.2 ? (dx * vx + dy * vy) * pixelScale / (length * length) : -dy * pixelScale;
      delta.copy(vector).multiplyScalar(value);
    }
    if (axis === 'screen') value = delta.length();
    matrix.makeTranslation(delta.x, delta.y, delta.z);
  } else if (action === 'rotate') {
    value = dx * 0.012;
    if (snapDegrees > 0) { const step = THREE.MathUtils.degToRad(snapDegrees); value = Math.round(value / step) * step; }
    matrix = about(pivot, new THREE.Matrix4().makeRotationAxis(vector, value));
  } else if (action === 'resize') {
    value = Math.max(0.05, Math.min(20, Math.exp((dx - dy) * 0.007)));
    const scale = new THREE.Matrix4().makeScale(
      scaleAxis === 'all' || scaleAxis === 'x' ? value : 1,
      scaleAxis === 'all' || scaleAxis === 'y' ? value : 1,
      scaleAxis === 'all' || scaleAxis === 'z' ? value : 1);
    if (scaleAxis === 'width' || scaleAxis === 'height') {
      const basis = new THREE.Matrix4().makeBasis(right, up, camera.getWorldDirection(new THREE.Vector3()).negate().normalize());
      scale.copy(basis).multiply(new THREE.Matrix4().makeScale(scaleAxis === 'width' ? value : 1, scaleAxis === 'height' ? value : 1, 1)).multiply(basis.clone().invert());
    }
    matrix = about(pivot, scale);
  } else if (action === 'free') {
    const q = new THREE.Quaternion().setFromAxisAngle(up, dx * 0.008)
      .multiply(new THREE.Quaternion().setFromAxisAngle(right, dy * 0.008));
    matrix = about(pivot, new THREE.Matrix4().makeRotationFromQuaternion(q));
  }
  return { matrix, value };
}
