import type * as THREE from 'three';
export type DotVariant = 'dot' | 'dot2';
export type DotMode = 'orbit' | 'move' | 'turn' | 'size';
export type DotSpace = 'world' | 'local';
export interface SelectionPose {
  /** World-space selection pivot and aggregate orientation/scale; snapshots, not live objects. */
  position: THREE.Vector3;
  quaternion: THREE.Quaternion;
  scale: THREE.Vector3;
}
export interface DotState {
  camera: THREE.Camera;
  selection: SelectionPose | null;
  /** Host viewport height in CSS pixels, not the gizmo height. */
  viewportHeight: number;
  /** Distance from camera to orbit target, in world units. */
  distance: number;
  /** Orthographic camera height in world units, including zoom. */
  orthographicHeight?: number;
}
export interface GestureInfo { mode: DotMode; axis: 'x' | 'y' | 'z' | null; }
export interface DotPort {
  read(): DotState;
  /** Subscribe to camera/selection changes. Must return an unsubscribe function. */
  subscribe(redraw: () => void): () => void;
  begin(info: GestureInfo): void;
  /** Incremental world-space matrix; apply via the host's transform API, never directly to stroke meshes. */
  transform(delta: THREE.Matrix4): void;
  /** Incremental radians: yaw positive to the right, pitch positive upward. */
  orbit(deltaYaw: number, deltaPitch: number): void;
  /** Unit world-space direction from orbit target toward camera. Host animates if desired. */
  face(direction: THREE.Vector3): void;
  commit(): void;
  /** Host must restore the state captured at begin, including camera when applicable. */
  cancel(): void;
  readout?(message: string): void;
  /** Optional host-owned controls; absent callbacks hide the corresponding shortcut. */
  editPivot?(): void;
  openOptions?(): void;
}
export interface DotOptions {
  variant?: DotVariant;
  mode?: DotMode;
  space?: DotSpace;
  moveSnap?: number;
  turnSnapDegrees?: number;
  onModeChange?(mode: DotMode): void;
  /** The multi gizmo (Crown & Crescent) reports what is under the finger / being done, e.g. 'TURN X · +45°'; empty text = idle. */
  onStatus?(mode: DotMode, text: string): void;
}
export interface DotController {
  setOptions(options: DotOptions): void;
  refresh(): void;
  dispose(): void;
}
