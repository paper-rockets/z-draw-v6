/**
 * OrbitTargetReticle.js
 * PaperRockets 3D Viewport "Set Orbit Point" In-Viewport Gizmo
 * 
 * Features:
 * - Screen-space scale compensated white ring & center dot (shared look, gizmoLook.js)
 * - 500ms Tap-and-hold detector: the ring fills round as you hold, with a "Hold" label
 * - Smooth camera pivot glide (controls.target.lerp) without angle jumps
 */

import * as THREE from 'three';
import { INK, INK_HEX, makeRingHandle } from './gizmoLook.js';

export class OrbitTargetReticle {
  constructor(scene, camera, renderer, controls, container) {
    this.scene = scene;
    this.camera = camera;
    this.renderer = renderer;
    this.controls = controls;
    this.container = container || document.body;

    this.holdThresholdMs = 500;
    this._progressR = 15.5; // sits exactly on the 34px ring's 3px border
    this.isHolding = false;
    this.startTime = 0;
    this.holdTimer = null;
    this.pointerStart = { x: 0, y: 0 };
    this.raycaster = new THREE.Raycaster();
    this.onPivotChange = null;

    this._build3DMesh();
    this._createDOMOverlay();
    this._bindEvents();

    // Keep the reticle facing the camera and a steady size on screen
    const loop = () => {
      this.update();
      this._loopId = requestAnimationFrame(loop);
    };
    this._loopId = requestAnimationFrame(loop);
  }

  _build3DMesh() {
    this.reticleGroup = new THREE.Group();
    this.reticleGroup.name = 'PaperRocketsOrbitReticleGroup';
    this.reticleGroup.visible = false;
    this.scene.add(this.reticleGroup);

    const ringGeo = new THREE.RingGeometry(0.09, 0.11, 48);
    const ringMat = new THREE.MeshBasicMaterial({
      color: INK_HEX,
      side: THREE.DoubleSide,
      depthTest: false,
      transparent: true,
      opacity: 0.95
    });
    const ring = new THREE.Mesh(ringGeo, ringMat);

    const dotGeo = new THREE.CircleGeometry(0.024, 24);
    const dotMat = new THREE.MeshBasicMaterial({
      color: INK_HEX,
      depthTest: false,
      transparent: true,
      opacity: 0.95
    });
    const dot = new THREE.Mesh(dotGeo, dotMat);

    this.reticleGroup.add(ring);
    this.reticleGroup.add(dot);
  }

  _createDOMOverlay() {
    const handle = makeRingHandle({ label: 'Hold' });
    this.overlay = handle.el;
    this.overlay.style.position = 'fixed';
    this.overlay.style.display = 'none';
    this.overlay.style.zIndex = '9999';
    // The ring starts faint and fills round in white while you hold
    handle.ring.style.borderColor = 'rgba(242, 239, 232, 0.3)';
    this.dot = handle.dot;

    this.svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    this.svg.setAttribute('width', '34');
    this.svg.setAttribute('height', '34');
    this.svg.style.cssText = 'position: absolute; transform: rotate(-90deg); pointer-events: none;';

    this.circle = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
    this.circle.setAttribute('cx', '17');
    this.circle.setAttribute('cy', '17');
    this.circle.setAttribute('r', `${this._progressR}`);
    this.circle.setAttribute('fill', 'none');
    this.circle.setAttribute('stroke', INK);
    this.circle.setAttribute('stroke-width', '3');
    this.circle.setAttribute('stroke-dasharray', `${2 * Math.PI * this._progressR}`);
    this.circle.setAttribute('stroke-dashoffset', `${2 * Math.PI * this._progressR}`);
    this.circle.setAttribute('stroke-linecap', 'round');
    this.svg.appendChild(this.circle);

    this.overlay.insertBefore(this.svg, this.dot);
    this.container.appendChild(this.overlay);
  }

  _bindEvents() {
    this._onPointerDown = this._handlePointerDown.bind(this);
    this._onPointerMove = this._handlePointerMove.bind(this);
    this._onPointerUp = this._cancelHold.bind(this);

    const dom = this.renderer.domElement;
    dom.addEventListener('pointerdown', this._onPointerDown);
    window.addEventListener('pointermove', this._onPointerMove);
    window.addEventListener('pointerup', this._onPointerUp);
    window.addEventListener('pointercancel', this._onPointerUp);
  }

  _handlePointerDown(e) {
    if (e.button !== 0) return;
    this.pointerStart = { x: e.clientX, y: e.clientY };
    this.startTime = performance.now();
    this.isHolding = true;

    const rect = this.renderer.domElement.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    const y = -((e.clientY - rect.top) / rect.height) * 2 + 1;

    this.raycaster.setFromCamera(new THREE.Vector2(x, y), this.camera);
    const intersects = this.raycaster.intersectObjects(this.scene.children, true);
    const hit = intersects.find(i => i.object.name !== 'PaperRocketsOrbitReticleGroup' && i.point);

    this.targetPos = new THREE.Vector3();
    if (hit) {
      this.targetPos.copy(hit.point);
    } else {
      const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
      this.raycaster.ray.intersectPlane(plane, this.targetPos);
    }

    this.overlay.style.display = 'flex';
    this.overlay.style.left = `${e.clientX}px`;
    this.overlay.style.top = `${e.clientY}px`;

    const tick = () => {
      if (!this.isHolding) return;
      const elapsed = performance.now() - this.startTime;
      const p = Math.min(1.0, elapsed / this.holdThresholdMs);
      const circ = 2 * Math.PI * this._progressR;
      this.circle.setAttribute('stroke-dashoffset', `${circ * (1 - p)}`);

      if (p >= 1.0) {
        this.reticleGroup.position.copy(this.targetPos);
        this.reticleGroup.visible = true;

        if (this.controls) {
          this._glideCameraTarget(this.targetPos);
        }
        if (this.onPivotChange) {
          this.onPivotChange(this.targetPos);
        }

        this._cancelHold();
        setTimeout(() => {
          this.reticleGroup.visible = false;
        }, 1200);
      } else {
        this.holdTimer = requestAnimationFrame(tick);
      }
    };
    this.holdTimer = requestAnimationFrame(tick);
  }

  _handlePointerMove(e) {
    if (!this.isHolding) return;
    const dx = Math.abs(e.clientX - this.pointerStart.x);
    const dy = Math.abs(e.clientY - this.pointerStart.y);
    if (dx > 8 || dy > 8) {
      this._cancelHold();
    }
  }

  _cancelHold() {
    this.isHolding = false;
    this.overlay.style.display = 'none';
    if (this.holdTimer) cancelAnimationFrame(this.holdTimer);
  }

  _glideCameraTarget(newTarget) {
    const startTarget = this.controls.target.clone();
    const duration = 400;
    const startTime = performance.now();

    const glide = (now) => {
      const elapsed = now - startTime;
      const t = Math.min(1.0, elapsed / duration);
      const ease = 1 - Math.pow(1 - t, 3);
      this.controls.target.lerpVectors(startTarget, newTarget, ease);
      this.controls.update();
      if (t < 1.0) {
        requestAnimationFrame(glide);
      }
    };
    requestAnimationFrame(glide);
  }

  update() {
    if (this.reticleGroup && this.reticleGroup.visible) {
      this.reticleGroup.quaternion.copy(this.camera.quaternion);
      const dist = this.camera.position.distanceTo(this.reticleGroup.position);
      const s = dist * 0.12;
      this.reticleGroup.scale.set(s, s, s);
    }
  }

  destroy() {
    cancelAnimationFrame(this._loopId);
    this._cancelHold();
    const dom = this.renderer.domElement;
    dom.removeEventListener('pointerdown', this._onPointerDown);
    window.removeEventListener('pointermove', this._onPointerMove);
    window.removeEventListener('pointerup', this._onPointerUp);
    window.removeEventListener('pointercancel', this._onPointerUp);

    if (this.overlay && this.overlay.parentNode) {
      this.overlay.parentNode.removeChild(this.overlay);
    }
    if (this.reticleGroup && this.reticleGroup.parent) {
      this.reticleGroup.parent.remove(this.reticleGroup);
    }
  }
}
