/** Shared behavior math. No DOM, engine, renderer or live model dependencies. */
export const MIN_SCALE = 0.15;
export const MAX_SCALE = 5;
export function stretchScale(value, logDelta) {
  const magnitude = Math.abs(value) * Math.exp(Math.max(-20, Math.min(20, logDelta)));
  return Math.sign(value || 1) * Math.max(MIN_SCALE, Math.min(MAX_SCALE, magnitude));
}
export function uniformScale(values, logDelta) {
  const magnitude = values.map(Math.abs);
  // Existing out-of-range models remain selectable; scaling cannot worsen that range.
  const lower = Math.min(1, Math.max(...magnitude.map(v => MIN_SCALE / Math.max(v, 1e-12))));
  const upper = Math.max(1, Math.min(...magnitude.map(v => MAX_SCALE / Math.max(v, 1e-12))));
  const ratio = Math.max(lower, Math.min(upper, Math.exp(Math.max(-20, Math.min(20, logDelta)))));
  return values.map(v => v * ratio);
}
export function planeAxes(right, up) {
  const dominant = vector => ['x', 'y', 'z'][vector.reduce((best, value, i) => Math.abs(value) > Math.abs(vector[best]) ? i : best, 0)];
  return { horizontal: dominant(right), vertical: dominant(up) };
}
export function isDoubleTap(previous, current) {
  return !!previous && current.time - previous.time < 300 &&
    Math.hypot(current.x - previous.x, current.y - previous.y) < 24;
}
export function accumulateAngle(previous, accumulated, next) {
  let delta = next - previous;
  while (delta > Math.PI) delta -= Math.PI * 2;
  while (delta < -Math.PI) delta += Math.PI * 2;
  return accumulated + delta;
}
export function validatePose(pose) {
  const vector = (value, size) => Array.isArray(value) && value.length === size && value.every(Number.isFinite);
  if (!pose || !vector(pose.position, 3) || !vector(pose.quaternion, 4) || !vector(pose.scale, 3) ||
      pose.scale.some(v => Math.abs(v) < 1e-12) || Math.hypot(...pose.quaternion) < 1e-12) {
    throw new TypeError('Expected a finite position, nonzero quaternion, and nonzero scale');
  }
}
