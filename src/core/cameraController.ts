/**
 * @license
 * Camera Controller
 *
 * Dedicated controller for 3D viewpoint management, spherical orbit controls,
 * pan, zoom, field-of-view, projection toggles, and perfect view alignment.
 */

import * as THREE from 'three';
import { PerfectViewInfo, PerfectViewType, SavedView } from '../types';
import { publishCameraPose } from './telemetryStore';

/**
 * A normal perspective camera that can switch to a true flat (parallel) projection. Everything
 * that reads fov / aspect / position keeps working; only the projection matrix changes. In flat
 * mode the picture is exactly as big as the perspective one is at the orbit target, and size no
 * longer changes with distance.
 */
class FlatCapableCamera extends THREE.PerspectiveCamera {
  public flat = false;
  public flatDistance = 6.4;

  public override updateProjectionMatrix(): void {
    if (!this.flat) {
      super.updateProjectionMatrix();
      return;
    }
    const halfH = (Math.max(0.01, this.flatDistance) * Math.tan(THREE.MathUtils.degToRad(this.fov / 2))) / (this.zoom || 1);
    const halfW = halfH * this.aspect;
    this.projectionMatrix.makeOrthographic(-halfW, halfW, halfH, -halfH, this.near, this.far);
    this.projectionMatrixInverse.copy(this.projectionMatrix).invert();
  }
}

// Rays from a flat camera start on the near plane and all run the same way. The stock
// Raycaster only knows the two stock camera types, so teach it ours once.
const _stockSetFromCamera = THREE.Raycaster.prototype.setFromCamera;
THREE.Raycaster.prototype.setFromCamera = function (this: THREE.Raycaster, coords: THREE.Vector2, camera: THREE.Camera): void {
  if ((camera as FlatCapableCamera).flat === true) {
    this.ray.origin.set(coords.x, coords.y, -1).unproject(camera);
    this.ray.direction.set(0, 0, -1).transformDirection(camera.matrixWorld);
    (this as unknown as { camera: THREE.Camera }).camera = camera;
    return;
  }
  _stockSetFromCamera.call(this, coords, camera);
};

const _panForward = new THREE.Vector3();
const _panRight = new THREE.Vector3();
const _panUp = new THREE.Vector3();
const _cameraOffset = new THREE.Vector3();
const _viewDirScratch = new THREE.Vector3();
const MAX_CAMERA_RADIUS = 2000;

// Canonical view axes for perfect-view detection
const _AXIS_FRONT = new THREE.Vector3(0, 0, -1);
const _AXIS_BACK = new THREE.Vector3(0, 0, 1);
const _AXIS_TOP = new THREE.Vector3(0, -1, 0);
const _AXIS_BOTTOM = new THREE.Vector3(0, 1, 0);
const _AXIS_RIGHT = new THREE.Vector3(-1, 0, 0);
const _AXIS_LEFT = new THREE.Vector3(1, 0, 0);

export interface CameraControllerOptions {
  width: number;
  height: number;
  onDirty?: () => void;
  onCameraChange?: (spherical: { radius: number; theta: number; phi: number }) => void;
  onProjectionChange?: (mode: 'perspective' | 'orthographic', fov: number) => void;
}

export class CameraController {
  public camera: THREE.PerspectiveCamera;
  public cameraTarget: THREE.Vector3 = new THREE.Vector3(-0.08, 0.42, 0);
  public cameraSpherical: THREE.Spherical = new THREE.Spherical(6.4, 1.44, -0.58);
  public targetSpherical: THREE.Spherical = new THREE.Spherical(6.4, 1.44, -0.58);
  public targetPosition: THREE.Vector3 = new THREE.Vector3(-0.08, 0.42, 0);

  public navigatorSensitivity: number = 1.0;
  public projectionMode: 'perspective' | 'orthographic' = 'perspective';
  public savedPerspectiveFov: number = 45;

  public onDirty?: () => void;
  public onCameraChange?: (spherical: { radius: number; theta: number; phi: number }) => void;
  public onProjectionChange?: (mode: 'perspective' | 'orthographic', fov: number) => void;

  private perfectViewScratch: PerfectViewInfo = {
    isPerfect: false,
    view: null,
    depthAxis: null,
  };

  /**
   * Width / height of the view, or 1 while the page has no size yet (opened hidden or in the
   * background). Dividing by a zero size gave "not a number" and the camera never recovered.
   */
  private safeAspect(): number {
    const aspect = this.camera.aspect;
    return Number.isFinite(aspect) && aspect > 0 ? aspect : 1;
  }

  /**
   * Distance that frames the drawing sheet with a margin. On a tall phone screen the sheet is
   * 2.7 wide, so the width decides: the old 3.6/aspect made it fill the screen edge to edge and
   * left no room to see or move around it. Wide screens keep 6.4.
   */
  private defaultRadius(): number {
    return Math.max(6.4, 4.7 / this.safeAspect());
  }

  constructor(options: CameraControllerOptions) {
    const aspect = options.width > 0 && options.height > 0 ? options.width / options.height : 1;
    this.camera = new FlatCapableCamera(45, aspect, 0.05, 2000);
    this.cameraSpherical.radius = this.targetSpherical.radius = this.defaultRadius();
    this.onDirty = options.onDirty;
    this.onCameraChange = options.onCameraChange;
    this.onProjectionChange = options.onProjectionChange;
    this.updateCameraPosition();
  }

  public markDirty(): void {
    this.onDirty?.();
  }

  public getCamera(): THREE.PerspectiveCamera {
    return this.camera;
  }

  public setNavigatorSensitivity(s: number): void {
    this.navigatorSensitivity = Math.max(0.1, Math.min(5.0, s));
  }

  public getNavigatorSensitivity(): number {
    return this.navigatorSensitivity;
  }

  public orbit(deltaX: number, deltaY: number, clampAzimuth: boolean = false): void {
    if (!Number.isFinite(deltaX + deltaY)) return;
    const rotSpeed = 0.006 * this.navigatorSensitivity;
    this.targetSpherical.theta -= deltaX * rotSpeed;
    this.targetSpherical.phi -= deltaY * rotSpeed;

    const eps = 0.01;
    this.targetSpherical.phi = Math.max(eps, Math.min(Math.PI - eps, this.targetSpherical.phi));
    if (clampAzimuth) {
      this.targetSpherical.theta = Math.max(-1.40, Math.min(1.40, this.targetSpherical.theta));
    }
    this.markDirty();
  }

  public orbitNavigator(deltaX: number, deltaY: number, clampAzimuth: boolean = false): void {
    const speed = 0.02 * this.navigatorSensitivity;
    this.cameraSpherical.theta -= deltaX * speed;
    this.cameraSpherical.phi = Math.max(
      0.01,
      Math.min(Math.PI - 0.01, this.cameraSpherical.phi - deltaY * speed)
    );
    if (clampAzimuth) {
      this.cameraSpherical.theta = Math.max(-1.40, Math.min(1.40, this.cameraSpherical.theta));
    }
    this.targetSpherical.theta = this.cameraSpherical.theta;
    this.targetSpherical.phi = this.cameraSpherical.phi;
    this.markDirty();
  }

  public pan(deltaX: number, deltaY: number): void {
    if (!Number.isFinite(deltaX + deltaY)) return;
    const panSpeed = 0.0025 * (this.cameraSpherical.radius / 3.0);
    const forward = this.camera.getWorldDirection(_panForward);
    const right = _panRight.crossVectors(forward, this.camera.up).normalize();
    const up = _panUp.crossVectors(right, forward).normalize();

    this.targetPosition.addScaledVector(right, -deltaX * panSpeed);
    this.targetPosition.addScaledVector(up, deltaY * panSpeed);
    this.markDirty();
  }

  public zoom(deltaDistance: number): void {
    if (!Number.isFinite(deltaDistance)) return;
    const zoomSpeed = 0.0015;
    // Scale by e^(k*d) rather than (1 + k*d): zooming in then out by the same
    // amount must land back where it started. Two-finger gestures arrive one
    // finger at a time, so each touch frame is a small in/out pair; the old
    // linear step shrank the distance on every pair and panning crept inwards.
    this.targetSpherical.radius *= Math.exp(deltaDistance * zoomSpeed);
    this.targetSpherical.radius = Math.max(0.4, Math.min(MAX_CAMERA_RADIUS, this.targetSpherical.radius));
    this.markDirty();
  }

  public getCameraSpherical(): { radius: number; theta: number; phi: number } {
    return {
      radius: this.cameraSpherical.radius,
      theta: this.cameraSpherical.theta,
      phi: this.cameraSpherical.phi,
    };
  }

  public orbitCamera(deltaTheta: number, deltaPhi: number, clampAzimuth: boolean = false): void {
    this.targetSpherical.theta += deltaTheta;
    this.targetSpherical.phi += deltaPhi;
    const eps = 0.001;
    this.targetSpherical.phi = Math.max(eps, Math.min(Math.PI - eps, this.targetSpherical.phi));
    if (clampAzimuth) {
      this.targetSpherical.theta = Math.max(-1.40, Math.min(1.40, this.targetSpherical.theta));
    }
    this.markDirty();
  }

  public setCameraView(theta: number, phi: number, radius?: number, instant: boolean = false, clampAzimuth: boolean = false): void {
    this.targetSpherical.theta = clampAzimuth ? Math.max(-1.40, Math.min(1.40, theta)) : theta;
    this.targetSpherical.phi = Math.max(0.001, Math.min(Math.PI - 0.001, phi));
    if (radius !== undefined) {
      this.targetSpherical.radius = radius;
    }
    if (instant) {
      this.cameraSpherical.theta = this.targetSpherical.theta;
      this.cameraSpherical.phi = this.targetSpherical.phi;
      if (radius !== undefined) this.cameraSpherical.radius = radius;
      this.updateCameraPosition();
    }
    this.markDirty();
  }

  public zoomCamera(deltaRadius: number): void {
    this.targetSpherical.radius = Math.max(0.4, Math.min(MAX_CAMERA_RADIUS, this.targetSpherical.radius + deltaRadius));
    this.markDirty();
  }

  public resetView(modelDimensions?: THREE.Vector3, isDrawingCanvas: boolean = false, instant: boolean = false): void {
    if (isDrawingCanvas) {
      this.targetSpherical.radius = this.defaultRadius();
      this.targetSpherical.phi = 1.44;
      this.targetSpherical.theta = -0.58;
      this.targetPosition.set(-0.08, 0.42, 0);
    } else if (modelDimensions) {
      const maxDim = Math.max(modelDimensions.x, modelDimensions.y, modelDimensions.z, 1.0);
      this.targetSpherical.radius = maxDim * 2.2;
      this.targetSpherical.theta = Math.PI / 4;
      this.targetSpherical.phi = Math.PI / 2.3;
      this.targetPosition.set(0, 0, 0);
    } else {
      this.targetSpherical.radius = this.defaultRadius();
      this.targetSpherical.phi = 1.44;
      this.targetSpherical.theta = -0.58;
      this.targetPosition.set(-0.08, 0.42, 0);
    }
    if (instant) {
      this.cameraSpherical.copy(this.targetSpherical);
      this.cameraTarget.copy(this.targetPosition);
      this.updateCameraPosition();
    }
    this.markDirty();
  }

  /** Turns the view to look at a box and backs off until the whole box fits the screen (tall or wide). */
  public frameBox(box: THREE.Box3, instant: boolean = false): void {
    if (box.isEmpty()) return;
    const size = box.getSize(new THREE.Vector3());
    const centre = box.getCenter(new THREE.Vector3());
    const vfov = THREE.MathUtils.degToRad(this.camera.fov);
    const hfov = 2 * Math.atan(Math.tan(vfov / 2) * this.camera.aspect);
    const halfSide = Math.max(size.x, size.z) / 2;
    const radius = Math.max(
      size.y / 2 / Math.tan(vfov / 2),
      halfSide / Math.tan(hfov / 2)
    ) * 1.5 + halfSide;
    this.targetPosition.copy(centre);
    this.targetSpherical.radius = Math.max(radius, 0.5);
    if (instant) {
      this.cameraSpherical.copy(this.targetSpherical);
      this.cameraTarget.copy(this.targetPosition);
      this.updateCameraPosition();
    }
    this.markDirty();
  }

  public resetCamera(instant: boolean = false): void {
    // A reset must always work, even from a broken state: restore the lens and the
    // up direction too, and jump straight there when the current pose is unusable.
    this.camera.up.set(0, 1, 0);
    this.savedPerspectiveFov = 45;
    if (this.projectionMode !== 'perspective') this.setProjectionMode('perspective');
    this.setFov(45);
    const broken = !Number.isFinite(this.cameraSpherical.radius + this.cameraSpherical.theta + this.cameraSpherical.phi)
      || !Number.isFinite(this.cameraTarget.x + this.cameraTarget.y + this.cameraTarget.z);
    this.resetView(undefined, false, instant || broken);
  }

  public setTargetPosition(x: number, y: number, z: number): void {
    this.targetPosition.set(x, y, z);
    this.markDirty();
  }

  public getFov(): number {
    return this.camera.fov;
  }

  public setFov(fov: number): void {
    const clamped = Math.max(10, Math.min(110, fov));
    this.camera.fov = clamped;
    this.camera.updateProjectionMatrix();
    this.onProjectionChange?.(this.projectionMode, clamped);
  }

  public adjustFov(delta: number): number {
    this.setFov(this.camera.fov + delta);
    return this.camera.fov;
  }

  public getProjectionMode(): 'perspective' | 'orthographic' {
    return this.projectionMode;
  }

  public setProjectionMode(mode: 'perspective' | 'orthographic'): void {
    this.projectionMode = mode;
    // Flat = a real parallel projection (size never changes with distance). The lens angle only
    // sets how big the picture is, so it stays as it is and the view does not jump.
    const cam = this.camera as FlatCapableCamera;
    cam.flat = mode === 'orthographic';
    cam.flatDistance = this.cameraSpherical.radius;
    cam.updateProjectionMatrix();
    this.onProjectionChange?.(this.projectionMode, this.camera.fov);
  }

  public toggleProjectionMode(): 'perspective' | 'orthographic' {
    const nextMode = this.projectionMode === 'perspective' ? 'orthographic' : 'perspective';
    this.setProjectionMode(nextMode);
    return nextMode;
  }

  /** The camera as a saved view (where it is heading, so a view saved mid-move is the end point). */
  public getViewState(): Omit<SavedView, 'id' | 'name'> {
    return {
      target: [this.targetPosition.x, this.targetPosition.y, this.targetPosition.z],
      radius: this.targetSpherical.radius,
      theta: this.targetSpherical.theta,
      phi: this.targetSpherical.phi,
      fov: this.camera.fov,
      flat: this.projectionMode === 'orthographic',
    };
  }

  /** Glides the camera to a saved view (or jumps when instant). */
  public applyViewState(view: Omit<SavedView, 'id' | 'name'>, instant: boolean = false): void {
    const ok = [...view.target, view.radius, view.theta, view.phi, view.fov].every((n) => Number.isFinite(n));
    if (!ok) return;
    const wantFlat = view.flat === true;
    if (wantFlat !== (this.projectionMode === 'orthographic')) {
      this.setProjectionMode(wantFlat ? 'orthographic' : 'perspective');
    }
    this.setFov(view.fov);
    this.targetPosition.set(view.target[0], view.target[1], view.target[2]);
    this.targetSpherical.set(
      Math.max(0.4, Math.min(MAX_CAMERA_RADIUS, view.radius)),
      Math.max(0.001, Math.min(Math.PI - 0.001, view.phi)),
      view.theta
    );
    if (instant) {
      this.cameraSpherical.copy(this.targetSpherical);
      this.cameraTarget.copy(this.targetPosition);
      this.updateCameraPosition();
    }
    this.markDirty();
  }

  public snapToView(view: PerfectViewType, instant: boolean = false): void {
    const radius = Math.max(this.targetSpherical.radius, 2.0);
    switch (view) {
      case 'front':
        this.targetSpherical.set(radius, Math.PI / 2, 0);
        break;
      case 'back':
        this.targetSpherical.set(radius, Math.PI / 2, Math.PI);
        break;
      case 'top':
        this.targetSpherical.set(radius, 0.001, 0);
        break;
      case 'bottom':
        this.targetSpherical.set(radius, Math.PI - 0.001, 0);
        break;
      case 'right':
        this.targetSpherical.set(radius, Math.PI / 2, Math.PI / 2);
        break;
      case 'left':
        this.targetSpherical.set(radius, Math.PI / 2, -Math.PI / 2);
        break;
      case 'isometric':
        this.targetSpherical.set(radius, Math.PI / 2.3, Math.PI / 4);
        break;
    }
    if (instant) {
      this.cameraSpherical.copy(this.targetSpherical);
      this.cameraTarget.copy(this.targetPosition);
      this.updateCameraPosition();
    }
    this.markDirty();
  }

  /** Looks straight at a drawing sheet: the camera goes to the side of the sheet it is already on, along the sheet's normal. */
  public snapToPlane(center: THREE.Vector3, normal: THREE.Vector3): void {
    const n = normal.clone().normalize();
    const toCam = this.camera.position.clone().sub(center);
    if (n.dot(toCam) < 0) n.negate();
    const radius = Math.max(this.targetSpherical.radius, 2.0);
    this.targetPosition.copy(center);
    this.targetSpherical.setFromVector3(n.multiplyScalar(radius));
    this.targetSpherical.phi = Math.min(Math.max(this.targetSpherical.phi, 0.001), Math.PI - 0.001);
    this.markDirty();
  }

  public snapToNearestCardinalView(): PerfectViewType {
    const dir = this.camera.getWorldDirection(_viewDirScratch).normalize();
    const axes: { view: PerfectViewType; dir: THREE.Vector3 }[] = [
      { view: 'front', dir: _AXIS_FRONT },
      { view: 'back', dir: _AXIS_BACK },
      { view: 'top', dir: _AXIS_TOP },
      { view: 'bottom', dir: _AXIS_BOTTOM },
      { view: 'right', dir: _AXIS_RIGHT },
      { view: 'left', dir: _AXIS_LEFT },
    ];
    let bestView: PerfectViewType = 'front';
    let bestDot = -Infinity;
    for (const a of axes) {
      const d = dir.dot(a.dir);
      if (d > bestDot) {
        bestDot = d;
        bestView = a.view;
      }
    }
    this.snapToView(bestView, false);
    return bestView;
  }

  public getPerfectView(): PerfectViewInfo {
    const dir = this.camera.getWorldDirection(_viewDirScratch).normalize();
    const threshold = 0.985; // ~10 degrees tolerance
    const out = this.perfectViewScratch;

    if (dir.dot(_AXIS_FRONT) > threshold) {
      out.isPerfect = true;
      out.view = 'front';
      out.depthAxis = 'z';
    } else if (dir.dot(_AXIS_BACK) > threshold) {
      out.isPerfect = true;
      out.view = 'back';
      out.depthAxis = 'z';
    } else if (dir.dot(_AXIS_TOP) > threshold) {
      out.isPerfect = true;
      out.view = 'top';
      out.depthAxis = 'y';
    } else if (dir.dot(_AXIS_BOTTOM) > threshold) {
      out.isPerfect = true;
      out.view = 'bottom';
      out.depthAxis = 'y';
    } else if (dir.dot(_AXIS_RIGHT) > threshold) {
      out.isPerfect = true;
      out.view = 'right';
      out.depthAxis = 'x';
    } else if (dir.dot(_AXIS_LEFT) > threshold) {
      out.isPerfect = true;
      out.view = 'left';
      out.depthAxis = 'x';
    } else {
      out.isPerfect = false;
      out.view = null;
      out.depthAxis = null;
    }

    return out;
  }

  public updateCameraPosition(): void {
    // Self-repair: a broken distance, angle or position would leave the view empty for good
    // (a "not a number" in the pan target never lerps back on its own).
    const bad = (v: THREE.Vector3) => !Number.isFinite(v.x + v.y + v.z);
    if (bad(this.targetPosition)) this.targetPosition.set(-0.08, 0.42, 0);
    if (bad(this.cameraTarget)) this.cameraTarget.copy(this.targetPosition);
    if (!Number.isFinite(this.targetSpherical.theta)) this.targetSpherical.theta = -0.58;
    if (!Number.isFinite(this.targetSpherical.phi)) this.targetSpherical.phi = 1.44;
    this.targetSpherical.radius = Math.max(0.4, Math.min(MAX_CAMERA_RADIUS, this.targetSpherical.radius));
    if (!Number.isFinite(this.targetSpherical.radius) || this.targetSpherical.radius <= 0) this.targetSpherical.radius = 7.85;
    if (!Number.isFinite(this.cameraSpherical.radius) || this.cameraSpherical.radius <= 0) this.cameraSpherical.radius = this.targetSpherical.radius;
    if (!Number.isFinite(this.cameraSpherical.phi)) this.cameraSpherical.phi = this.targetSpherical.phi;
    if (!Number.isFinite(this.cameraSpherical.theta)) this.cameraSpherical.theta = this.targetSpherical.theta;
    this.cameraSpherical.theta += (this.targetSpherical.theta - this.cameraSpherical.theta) * 0.15;
    this.cameraSpherical.phi += (this.targetSpherical.phi - this.cameraSpherical.phi) * 0.15;
    this.cameraSpherical.radius += (this.targetSpherical.radius - this.cameraSpherical.radius) * 0.15;

    this.cameraTarget.lerp(this.targetPosition, 0.15);

    _cameraOffset.setFromSpherical(this.cameraSpherical);
    this.camera.position.copy(this.cameraTarget).add(_cameraOffset);
    this.camera.lookAt(this.cameraTarget);
    const flatCam = this.camera as FlatCapableCamera;
    if (flatCam.flat) {
      flatCam.flatDistance = this.cameraSpherical.radius;
      flatCam.updateProjectionMatrix();
    }

    publishCameraPose(this.cameraSpherical.radius, this.cameraSpherical.theta, this.cameraSpherical.phi);
  }

  public isCameraSettling(): boolean {
    const EPS_ANGLE = 0.0004;
    const EPS_DIST = 0.0008;
    return (
      Math.abs(this.targetSpherical.theta - this.cameraSpherical.theta) > EPS_ANGLE ||
      Math.abs(this.targetSpherical.phi - this.cameraSpherical.phi) > EPS_ANGLE ||
      Math.abs(this.targetSpherical.radius - this.cameraSpherical.radius) > EPS_DIST ||
      this.cameraTarget.distanceToSquared(this.targetPosition) > EPS_DIST * EPS_DIST
    );
  }

  public resize(width: number, height: number): void {
    if (!(width > 0 && height > 0)) return;
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
  }
}
