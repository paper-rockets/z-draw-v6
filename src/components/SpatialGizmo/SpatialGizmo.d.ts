import type { PerspectiveCamera, OrthographicCamera } from 'three';
import type { PaperRocketsGesture } from '../TransformGizmos/paperRocketsTransformRouter';
export type Vec3 = [number, number, number];
export interface Pose {
  position: Vec3;
  /** Quaternion in Three.js x, y, z, w order. */
  quaternion: [number, number, number, number];
  scale: Vec3;
}
export type Command = 'undo' | 'redo' | 'reset-view' | 'duplicate' | 'flip-horizontal' | 'flip-vertical' | 'delete';
export interface GizmoState {
  selection?: { id: string; pose: Pose } | null;
  camera?: PerspectiveCamera | OrthographicCamera;
  /** Camera distance to orbit target, in scene units. */
  distance?: number;
  /** Height of the host viewport in CSS pixels. */
  viewportHeight?: number;
  yaw?: number;
  pitch?: number;
  mode?: '2d' | '3d';
  canUndo?: boolean;
  canRedo?: boolean;
  /** Reset transforms to this pose. Defaults to the world origin, identity rotation, unit scale. */
  resetPose?: Pose;
}
export interface Transaction { transactionId: number; selectionId: string | null; action: string; pose: Pose | null }
export type GizmoEvent =
  | (Transaction & { type: 'transform-start' })
  | (Transaction & { type: 'transform-update'; gesture: PaperRocketsGesture })
  | (Transaction & { type: 'transform-end' | 'transform-cancel'; changed: boolean })
  | { type: 'command'; command: Command; selectionId: string | null }
  | { type: 'view-request'; yaw: number; pitch: number }
  | { type: 'mode-change'; mode: '2d' | '3d' }
  | { type: 'guide'; guide: { kind: 'axis' | 'rotation'; origin: Vec3; direction: Vec3; color: number } | null };
export interface GizmoController {
  setState(state: GizmoState): void;
  cancel(): void;
  dispose(): void;
}
export function mountSpatialGizmo(container: HTMLElement, options?: {
  initialState?: GizmoState;
  onEvent?: (event: GizmoEvent) => void;
}): GizmoController;
