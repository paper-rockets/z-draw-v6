import { useEffect, useState } from 'react';
import * as THREE from 'three';
import type { StudioEngine } from '../../core/studioEngine';
import type { TransformTargetScope } from '../../types';

/** True while something is picked (same rule as the Crown and the Puck). The Puck, Collar and Spatial gizmos stay hidden until then (owner 2026-11-01). */
export function useGizmoPicked(engine: StudioEngine | null, targetScope: TransformTargetScope): boolean {
  const [picked, setPicked] = useState(false);
  useEffect(() => {
    if (!engine) { setPicked(false); return; }
    const box = new THREE.Box3();
    const check = () => {
      const scope = targetScope === 'none' || (targetScope === 'model' && engine.isCanvasSelected()) ? 'sheet' : targetScope;
      const has = !engine.getSelectionBox(scope, box).isEmpty();
      setPicked(has && targetScope !== 'none' && (scope !== 'model' || !!engine.getActiveSelectedModelId()));
    };
    check();
    const id = window.setInterval(check, 150);
    return () => window.clearInterval(id);
  }, [engine, targetScope]);
  return picked;
}
