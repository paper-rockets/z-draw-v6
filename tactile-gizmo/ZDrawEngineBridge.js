/**
 * @fileoverview ZDrawEngineBridge.js
 * Universal bi-directional bridge connecting Paper Rockets Gizmos to Z Draw V4 engines
 * (StudioEngine, PaperRocketsEngine, or standalone fallback).
 */

import * as THREE from 'three';

export class ZDrawEngineBridge {
  constructor(targetEngine = null, localFallbackGroup = null, camera = null, options = {}) {
    this.options = options;
    this.engine = targetEngine || (options.autoDetect === false ? null : this.detectParentEngine());
    this.fallbackGroup = localFallbackGroup;
    this.camera = camera;
    this.scope = 'active_layer';
    this.activeAxis = null;
    this.inTransform = false;

    // Listen for cross-frame messages if embedded inside an iframe in Z Draw V4
    if (typeof window !== 'undefined') {
      window.addEventListener('message', (e) => this.handleMessage(e));
    }
  }

  detectParentEngine() {
    if (typeof window === 'undefined') return null;
    if (window.engine) return window.engine;
    if (window.studioEngine) return window.studioEngine;
    if (window.parent && window.parent !== window) {
      if (window.parent.engine) return window.parent.engine;
      if (window.parent.studioEngine) return window.parent.studioEngine;
    }
    return null;
  }

  setEngine(engine) {
    this.engine = engine;
  }

  setFallbackGroup(group, camera) {
    this.fallbackGroup = group;
    if (camera) this.camera = camera;
  }

  beginTransform(scope) {
    this.inTransform = true;
    const targetScope = scope || this.scope;
    if (this.engine?.beginTransform) {
      this.engine.beginTransform(targetScope);
    }
    this.dispatchCustomEvent('zd:transform-start', { scope: targetScope });
  }

  endTransform() {
    this.inTransform = false;
    if (this.engine?.endTransform) {
      this.engine.endTransform();
    }
    this.dispatchCustomEvent('zd:transform-end', {});
  }

  translateAxis3D(axis, amount, isLocal = false) {
    if (this.engine?.translateAxis3D) {
      this.engine.translateAxis3D(axis, amount, this.scope);
      return;
    }
    if (this.engine?.translateWorldAxis) {
      this.engine.translateWorldAxis(axis, amount, this.scope);
      return;
    }
    // Fallback: translate local Three.js group
    if (this.fallbackGroup) {
      const vec = new THREE.Vector3(
        axis === 'x' ? amount : 0,
        axis === 'y' ? amount : 0,
        axis === 'z' ? amount : 0
      );
      if (isLocal) {
        vec.applyQuaternion(this.fallbackGroup.quaternion);
      }
      this.fallbackGroup.position.add(vec);
    }
    this.dispatchCustomEvent('zd:transform-move', { type: 'translate', axis, amount });
  }

  translateScreenSpace(dx, dy) {
    if (this.engine?.translateScreenSpace) {
      this.engine.translateScreenSpace(dx, dy, this.scope);
      return;
    }
    // Fallback: translate in camera plane
    if (this.fallbackGroup && this.camera) {
      const right = new THREE.Vector3();
      const up = new THREE.Vector3();
      this.camera.matrixWorld.extractBasis(right, up, new THREE.Vector3());
      const move = right.clone().multiplyScalar(dx).add(up.clone().multiplyScalar(dy));
      this.fallbackGroup.position.add(move);
    }
    this.dispatchCustomEvent('zd:transform-move', { type: 'screen-translate', dx, dy });
  }

  rotateWorldAxis(axis, radians) {
    if (this.engine?.rotateWorldAxis) {
      this.engine.rotateWorldAxis(axis, radians, this.scope);
      return;
    }
    if (this.engine?.rotateAxis3D) {
      this.engine.rotateAxis3D(axis, radians, this.scope);
      return;
    }
    // Fallback: rotate around world axis
    if (this.fallbackGroup) {
      const worldAxis = new THREE.Vector3(
        axis === 'x' ? 1 : 0,
        axis === 'y' ? 1 : 0,
        axis === 'z' ? 1 : 0
      );
      const q = new THREE.Quaternion().setFromAxisAngle(worldAxis, radians);
      this.fallbackGroup.quaternion.premultiply(q);
    }
    this.dispatchCustomEvent('zd:transform-move', { type: 'rotate', axis, radians });
  }

  rotateScreenSpace(radians) {
    if (this.engine?.rotateScreenSpace) {
      this.engine.rotateScreenSpace(radians, this.scope);
      return;
    }
    // Fallback: rotate around camera forward view direction
    if (this.fallbackGroup && this.camera) {
      const forward = new THREE.Vector3();
      this.camera.getWorldDirection(forward);
      const q = new THREE.Quaternion().setFromAxisAngle(forward, radians);
      this.fallbackGroup.quaternion.premultiply(q);
    }
    this.dispatchCustomEvent('zd:transform-move', { type: 'screen-rotate', radians });
  }

  rotateTrackball(dx, dy) {
    if (this.engine?.rotateTrackball) {
      this.engine.rotateTrackball(dx, dy, this.scope);
      return;
    }
    // Fallback: apply trackball to camera if available
    if (this.camera) {
      // Rotate camera around target
      this.dispatchCustomEvent('zd:camera-orbit', { dx, dy });
    }
  }

  scaleAxis(axis, ratio) {
    if (this.engine?.scaleAxis) {
      this.engine.scaleAxis(axis, ratio, this.scope);
      return;
    }
    if (this.engine?.scaleAxis3D) {
      this.engine.scaleAxis3D(ratio, this.scope);
      return;
    }
    // Fallback: scale fallback object
    if (this.fallbackGroup) {
      if (axis === 'uniform') {
        this.fallbackGroup.scale.multiplyScalar(ratio);
      } else {
        this.fallbackGroup.scale[axis] *= ratio;
      }
    }
    this.dispatchCustomEvent('zd:transform-move', { type: 'scale', axis, ratio });
  }

  undo() {
    if (this.engine?.undo) this.engine.undo();
    this.dispatchCustomEvent('zd:undo', {});
  }

  redo() {
    if (this.engine?.redo) this.engine.redo();
    this.dispatchCustomEvent('zd:redo', {});
  }

  snapView(axisLabel) {
    if (this.engine?.snapView) {
      this.engine.snapView(axisLabel);
      return;
    }
    if (this.engine?.jumpToAxis) {
      this.engine.jumpToAxis(axisLabel);
      return;
    }
    this.dispatchCustomEvent('zd:camera-snap', { axis: axisLabel });
  }

  getReadout() {
    if (this.engine?.getModelRoot) {
      const o = this.engine.getModelRoot();
      const e = new THREE.Euler().setFromQuaternion(o.quaternion, 'XYZ');
      return {
        move: [o.position.x, o.position.y, o.position.z],
        turn: [THREE.MathUtils.radToDeg(e.x), THREE.MathUtils.radToDeg(e.y), THREE.MathUtils.radToDeg(e.z)],
        size: [o.scale.x, o.scale.y, o.scale.z]
      };
    }
    if (this.fallbackGroup) {
      const o = this.fallbackGroup;
      const e = new THREE.Euler().setFromQuaternion(o.quaternion, 'XYZ');
      return {
        move: [o.position.x, o.position.y, o.position.z],
        turn: [THREE.MathUtils.radToDeg(e.x), THREE.MathUtils.radToDeg(e.y), THREE.MathUtils.radToDeg(e.z)],
        size: [o.scale.x, o.scale.y, o.scale.z]
      };
    }
    return { move: [0, 0, 0], turn: [0, 0, 0], size: [1, 1, 1] };
  }

  dispatchCustomEvent(name, detail) {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent(name, { detail }));
      if (this.options.emitToParent !== false && window.parent && window.parent !== window) {
        window.parent.postMessage({ type: name, detail }, '*');
      }
    }
  }

  handleMessage(e) {
    const data = e.data;
    if (!data || typeof data !== 'object') return;
    if (data.type === 'zd:attach-engine' && this.options.autoAttach !== false) {
      this.setEngine(window.engine || window.parent.engine);
    }
  }
}
