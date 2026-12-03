import * as THREE from 'three';
import type { SelectionPose } from './types';
export const modes = ['orbit','move','turn','size'] as const;
export const snap = (value:number, step:number) => step > 0 ? Math.round(value / step) * step : value;
export function copyPose(p:SelectionPose):SelectionPose {
  return {position:p.position.clone(),quaternion:p.quaternion.clone(),scale:p.scale.clone()};
}
export function poseMatrix(p:SelectionPose) { return new THREE.Matrix4().compose(p.position,p.quaternion,p.scale); }
export function transformDelta(previous:SelectionPose,next:SelectionPose) {
  return poseMatrix(next).multiply(poseMatrix(previous).invert());
}
export function unitsPerPixel(camera:THREE.Camera,distance:number,height:number,orthoHeight?:number) {
  if (!(height>0)) throw Error('Dot navigator requires a positive host viewport height.');
  if ((camera as THREE.OrthographicCamera).isOrthographicCamera) {
    const c=camera as THREE.OrthographicCamera;
    return (orthoHeight ?? ((c.top-c.bottom)/c.zoom))/height;
  }
  const c=camera as THREE.PerspectiveCamera;
  return 2*Math.tan(THREE.MathUtils.degToRad(c.getEffectiveFOV()))*distance/height;
}
