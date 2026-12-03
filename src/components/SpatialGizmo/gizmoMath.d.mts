import type { Pose } from './SpatialGizmo.d.ts';
export const MIN_SCALE: number;
export const MAX_SCALE: number;
export function stretchScale(value: number, logDelta: number): number;
export function uniformScale(values: number[], logDelta: number): number[];
export function planeAxes(right: number[], up: number[]): { horizontal: 'x' | 'y' | 'z'; vertical: 'x' | 'y' | 'z' };
export function isDoubleTap(previous: { time: number; x: number; y: number } | null, current: { time: number; x: number; y: number }): boolean;
export function validatePose(pose: Pose): void;
export function accumulateAngle(previous: number, accumulated: number, next: number): number;
