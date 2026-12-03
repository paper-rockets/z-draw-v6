/** Pure maths for the movable left brush cluster. No DOM, so it can be tested on its own. */
export interface RailBounds {
  /** Highest allowed top edge (px). */
  min: number;
  /** Lowest allowed bottom edge (px). */
  max: number;
}

/** Fraction (0..1) from a stored value; anything else means "default placement" (null). */
export const sanitizeRailFraction = (value: unknown): number | null => {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  return Math.min(1, Math.max(0, value));
};

/** Top edge (px) of the cluster. null fraction = centred between the bounds. */
export const railTopFor = (fraction: number | null, bounds: RailBounds, height: number): number => {
  const travel = Math.max(0, bounds.max - bounds.min - height);
  if (travel === 0) return bounds.min;
  const t = fraction === null ? 0.5 : Math.min(1, Math.max(0, fraction));
  return bounds.min + travel * t;
};

/** Fraction that puts the cluster's top edge at `top` (clamped). */
export const railFractionFor = (top: number, bounds: RailBounds, height: number): number => {
  const travel = Math.max(0, bounds.max - bounds.min - height);
  if (travel === 0) return 0.5;
  return Math.min(1, Math.max(0, (top - bounds.min) / travel));
};
