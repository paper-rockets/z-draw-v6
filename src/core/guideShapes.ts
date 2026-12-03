// Plain data and helpers for the 3D guides (the logic itself lives in guideController.ts).
import * as THREE from 'three';
import { GuideShape, PrimitiveTopologyConfig } from '../types';

/** Tells the Layers list (and anything else showing guides) that the list or a state changed. */
export const GUIDES_CHANGED_EVENT = 'zd:guides-changed';

export const GUIDE_SHAPES: { id: GuideShape; name: string; segments: number }[] = [
  { id: 'cube', name: 'Cube', segments: 1 },
  { id: 'pyramid', name: 'Pyramid', segments: 1 },
  { id: 'sphere', name: 'Sphere', segments: 8 },
  { id: 'tube', name: 'Tube', segments: 8 },
];
export const GUIDE_SEGMENTS_MIN = 1;
export const GUIDE_SEGMENTS_MAX = 32;

export function guideTopology(shape: GuideShape, segments: number): PrimitiveTopologyConfig {
  const n = Math.max(GUIDE_SEGMENTS_MIN, Math.min(GUIDE_SEGMENTS_MAX, Math.round(segments)));
  const base = { tubeRadius: 0.2, wireframeOverlay: true } as const;
  switch (shape) {
    case 'cube':
      return { ...base, type: 'box', radius: 0.5, width: 1, height: 1, depth: 1, radialSegments: n, heightSegments: n };
    case 'pyramid':
      return { ...base, type: 'pyramid', radius: 0.75, height: 1.2, radialSegments: 4, heightSegments: n };
    case 'sphere':
      return { ...base, type: 'sphere', radius: 0.6, height: 1.2, radialSegments: Math.max(3, n * 2), heightSegments: Math.max(2, n) };
    case 'tube':
      return { ...base, type: 'tube', radius: 0.5, height: 1.2, radialSegments: Math.max(3, n * 2), heightSegments: Math.max(1, Math.round(n / 2)) };
  }
}

/** Distance along the ray of the line point nearest to it (where the pen would touch the line). */
export function distanceOfNearestPoint(ray: THREE.Ray, points: { position: THREE.Vector3 }[]): number {
  let bestPerp = Infinity;
  let bestT = 0;
  const v = new THREE.Vector3();
  for (const p of points) {
    v.copy(p.position).sub(ray.origin);
    const t = v.dot(ray.direction);
    const perp = v.addScaledVector(ray.direction, -t).length();
    if (perp < bestPerp) { bestPerp = perp; bestT = t; }
  }
  return bestT;
}
