import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { StudioEngine } from '../../core/studioEngine';
import type { TransformTargetScope } from '../../types';
import { SpatialGizmoView } from './SpatialGizmoView';
import type { GizmoEvent, GizmoState, Pose } from './SpatialGizmo';
import { beginGesture, dispatchGesture, endGesture, isValidScope } from '../TransformGizmos/paperRocketsTransformRouter';

export interface SpatialGizmoHostProps {
  engine: StudioEngine | null;
  targetScope?: TransformTargetScope;
  hidden?: boolean;
  onUndo?: () => void;
  onRedo?: () => void;
}

export const SpatialGizmoHost: React.FC<SpatialGizmoHostProps> = ({
  engine,
  targetScope = 'all',
  hidden = false,
  onUndo,
  onRedo,
}) => {
  const [gizmoMode, setGizmoMode] = useState<'2d' | '3d'>('3d');
  const [engineTick, setEngineTick] = useState(0);
  const inGestureRef = useRef(false);
  const noOpGestureRef = useRef(false);
  const gestureTargetRef = useRef<string | null>(null);

  useEffect(() => {
    let animId = 0;
    let lastSpherical = '';
    const checkCamera = () => {
      if (engine?.cameraSpherical) {
        const sph = engine.cameraSpherical;
        const key = `${sph.theta.toFixed(3)},${sph.phi.toFixed(3)},${sph.radius.toFixed(2)}`;
        if (key !== lastSpherical) {
          lastSpherical = key;
          setEngineTick((tick) => tick + 1);
        }
      }
      animId = requestAnimationFrame(checkCamera);
    };
    animId = requestAnimationFrame(checkCamera);
    return () => cancelAnimationFrame(animId);
  }, [engine]);

  useEffect(() => () => {
    if (engine && inGestureRef.current) engine.cancelTransform();
    inGestureRef.current = false;
  }, [engine]);

  const activePose = useMemo<Pose>(() => {
    if (!engine) return { position: [0, 0, 0], quaternion: [0, 0, 0, 1], scale: [1, 1, 1] };
    const center = engine.getSelectionCenter(targetScope);
    const selected = targetScope === 'model' && engine.activeSelectedModelId
      ? engine.modelRoot.getObjectByProperty('uuid', engine.activeSelectedModelId)
      : null;
    const quaternion = selected?.getWorldQuaternion(new THREE.Quaternion()) ?? new THREE.Quaternion();
    const scale = selected?.getWorldScale(new THREE.Vector3()) ?? new THREE.Vector3(1, 1, 1);
    return {
      position: [center.x, center.y, center.z],
      quaternion: [quaternion.x, quaternion.y, quaternion.z, quaternion.w],
      scale: [scale.x, scale.y, scale.z],
    };
  }, [engine, targetScope, engineTick]);

  const handleEvent = useCallback((event: GizmoEvent) => {
    if (!engine) return;
    const scope = targetScope as TransformTargetScope;
    const targetKey = () => scope === 'model'
      ? engine.activeSelectedModelId
      : scope === 'selected_strokes'
        ? [...engine.getSelectedStrokeIds()].sort().join('|')
        : scope === 'active_layer' ? `active_layer:${engine.getActiveLayerId()}` : scope;
    if (event.type === 'transform-start') {
      if (!isValidScope(engine, scope)) { noOpGestureRef.current = true; return; }
      if (inGestureRef.current) engine.cancelTransform();
      noOpGestureRef.current = false;
      inGestureRef.current = true;
      gestureTargetRef.current = targetKey();
      beginGesture(engine, scope);
      return;
    }
    if (event.type === 'transform-update') {
      if (noOpGestureRef.current || !inGestureRef.current || !event.gesture) return;
      if (!isValidScope(engine, scope) || targetKey() !== gestureTargetRef.current) {
        engine.cancelTransform();
        inGestureRef.current = false;
        gestureTargetRef.current = null;
        return;
      }
      dispatchGesture(engine, event.gesture, scope);
      engine.markDirty();
      return;
    }
    if (event.type === 'transform-end') {
      if (noOpGestureRef.current) { noOpGestureRef.current = false; return; }
      if (inGestureRef.current) {
        if (targetKey() === gestureTargetRef.current) endGesture(engine);
        else engine.cancelTransform();
      }
      inGestureRef.current = false;
      gestureTargetRef.current = null;
      engine.markDirty();
      setEngineTick((tick) => tick + 1);
      return;
    }
    if (event.type === 'transform-cancel') {
      if (!noOpGestureRef.current && inGestureRef.current) engine.cancelTransform();
      noOpGestureRef.current = false;
      inGestureRef.current = false;
      gestureTargetRef.current = null;
      engine.markDirty();
      setEngineTick((tick) => tick + 1);
      return;
    }
    if (event.type === 'view-request') {
      engine.setCameraView(event.yaw, Math.PI / 2 - event.pitch, engine.cameraSpherical.radius, false);
      setEngineTick((tick) => tick + 1);
    } else if (event.type === 'mode-change') {
      setGizmoMode(event.mode);
    }
  }, [engine, targetScope]);

  const gizmoState = useMemo<GizmoState>(() => {
    if (!engine) return { mode: gizmoMode, viewportHeight: window.innerHeight };
    const sph = engine.cameraSpherical;
    return {
      selection: { id: targetScope || 'active_target', pose: activePose },
      camera: engine.getCamera() as THREE.PerspectiveCamera | THREE.OrthographicCamera,
      distance: sph.radius,
      viewportHeight: window.innerHeight,
      yaw: sph.theta,
      pitch: Math.PI / 2 - sph.phi,
      mode: gizmoMode,
    };
  }, [engine, targetScope, activePose, gizmoMode, engineTick]);

  if (hidden || !engine) return null;
  return (
    <>
      <div className="zd-spatial-gizmo-host" data-testid="spatial-gizmo-host"
        style={{ position: 'fixed', inset: 0, pointerEvents: 'none', zIndex: 40 }}>
        <SpatialGizmoView state={gizmoState} onEvent={handleEvent} />
      </div>
    </>
  );
};
