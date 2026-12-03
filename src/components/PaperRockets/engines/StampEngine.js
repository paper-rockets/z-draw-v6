/**
 * StampEngine.js
 * Standalone Stamp Tool & Barrel Roll Dial Gizmo for 3D / Z Draw V4
 * 
 * Look: the shared ring look (gizmoLook.js), owner's pick 2026-10-30.
 *
 * Anatomy & Visual Mechanics:
 * - Surface Raycasting & 3D Stamp Placement
 * - In-Scene Barrel Roll Rotation Dial:
 *     1. White ring handle with a center dot under the stylus contact point
 *     2. Thin dashed dial circle around it with a marker that turns with the angle
 *     3. 15-degree magnetic angular snapping
 *     4. The handle's label shows the angle (e.g. "45°")
 * - Plain dark "Done" button just under the dial
 */

import * as THREE from 'three';
import { INK, labelStyle, makeRingHandle } from './gizmoLook.js';

export class StampEngine {
  constructor(scene, camera, renderer, container) {
    this.scene = scene;
    this.camera = camera;
    this.renderer = renderer;
    this.container = container || document.body;

    // Active Stamp State
    this.isPlacing = false;
    this.isRotating = false;
    this.currentAngle = 0; // in radians
    this.snapAngleStep = Math.PI / 12; // 15 degrees
    this.stampPosition = new THREE.Vector3(0, 0, 0);
    this.stampNormal = new THREE.Vector3(0, 1, 0);

    // Active Preview Mesh Group
    this.previewGroup = new THREE.Group();
    this.previewGroup.name = 'StampPreviewGroup';
    this.scene.add(this.previewGroup);

    // Committed Stamps Group
    this.stampedInstancesGroup = new THREE.Group();
    this.stampedInstancesGroup.name = 'StampedInstancesGroup';
    this.scene.add(this.stampedInstancesGroup);

    // Asset Generator
    this.currentAssetType = 'music_stand'; // 'music_stand' | 'violin' | 'star'
    this._buildPreviewAsset();

    // DOM Overlays for Barrel Roll Gizmo
    this._createDOMOverlay();

    // Stamped history stack
    this.stampHistory = [];

    this.raycaster = new THREE.Raycaster();
    this.groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    this.placementEnabled = true;
    this._bindPointerEvents();

    // Callbacks
    this.onAngleChange = null;
    this.onStampCommitted = null;
  }

  _buildPreviewAsset() {
    // Clear previous preview
    while (this.previewGroup.children.length > 0) {
      this.previewGroup.remove(this.previewGroup.children[0]);
    }

    if (this.currentAssetType === 'music_stand') {
      // 3D Sheet Music Stand with open score book (matching Tripod screenshot)
      const standGroup = new THREE.Group();

      const darkMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.5 });
      const bookMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.3 });
      const inkMat = new THREE.MeshBasicMaterial({ color: 0x0f172a });

      // Vertical Stand Pole
      const poleGeo = new THREE.CylinderGeometry(0.04, 0.04, 1.2, 12);
      const pole = new THREE.Mesh(poleGeo, darkMat);
      pole.position.y = 0.6;
      pole.castShadow = true;
      standGroup.add(pole);

      // Tripod Base (3 angled legs)
      for (let i = 0; i < 3; i++) {
        const theta = (i / 3) * Math.PI * 2;
        const legGeo = new THREE.CylinderGeometry(0.03, 0.02, 0.65, 8);
        const leg = new THREE.Mesh(legGeo, darkMat);
        leg.position.set(Math.cos(theta) * 0.22, 0.15, Math.sin(theta) * 0.22);
        leg.rotation.x = Math.sin(theta) * 0.5;
        leg.rotation.z = -Math.cos(theta) * 0.5;
        standGroup.add(leg);
      }

      // Music Desk Plaque (slanted at 45 deg)
      const deskGeo = new THREE.BoxGeometry(0.7, 0.5, 0.04);
      const desk = new THREE.Mesh(deskGeo, darkMat);
      desk.position.set(0, 1.2, 0.05);
      desk.rotation.x = -Math.PI / 4;
      desk.castShadow = true;
      standGroup.add(desk);

      // Open Score Book Pages
      const pageGeo = new THREE.BoxGeometry(0.32, 0.44, 0.015);
      const leftPage = new THREE.Mesh(pageGeo, bookMat);
      leftPage.position.set(-0.17, 1.22, 0.075);
      leftPage.rotation.x = -Math.PI / 4;
      leftPage.rotation.y = 0.08;
      standGroup.add(leftPage);

      const rightPage = new THREE.Mesh(pageGeo, bookMat);
      rightPage.position.set(0.17, 1.22, 0.075);
      rightPage.rotation.x = -Math.PI / 4;
      rightPage.rotation.y = -0.08;
      standGroup.add(rightPage);

      // Black Staff / Musical notes lines on book
      [-0.12, 0, 0.12].forEach(yOff => {
        const lineGeo = new THREE.PlaneGeometry(0.24, 0.02);
        const line1 = new THREE.Mesh(lineGeo, inkMat);
        line1.position.set(-0.17, 1.22 + yOff * 0.7, 0.085);
        line1.rotation.x = -Math.PI / 4;
        standGroup.add(line1);

        const line2 = new THREE.Mesh(lineGeo, inkMat);
        line2.position.set(0.17, 1.22 + yOff * 0.7, 0.085);
        line2.rotation.x = -Math.PI / 4;
        standGroup.add(line2);
      });

      this.previewGroup.add(standGroup);
    } else if (this.currentAssetType === 'star') {
      const pts = [];
      for (let i = 0; i < 10; i++) {
        const r = i % 2 === 0 ? 0.4 : 0.17;
        const a = (i / 10) * Math.PI * 2 + Math.PI / 2;
        pts.push(new THREE.Vector2(Math.cos(a) * r, Math.sin(a) * r));
      }
      const geo = new THREE.ExtrudeGeometry(new THREE.Shape(pts), { depth: 0.08, bevelEnabled: false });
      const star = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: 0xfbbf24, roughness: 0.4 }));
      star.position.set(0, 0.45, 0);
      this.previewGroup.add(star);
    } else if (this.currentAssetType === 'violin') {
      const wood = new THREE.MeshStandardMaterial({ color: 0x92400e, roughness: 0.35 });
      const dark = new THREE.MeshStandardMaterial({ color: 0x1c1917, roughness: 0.6 });
      const violin = new THREE.Group();
      const lower = new THREE.Mesh(new THREE.SphereGeometry(0.2, 24, 16), wood);
      lower.scale.set(1, 1.1, 0.28);
      lower.position.y = -0.12;
      const upper = new THREE.Mesh(new THREE.SphereGeometry(0.15, 24, 16), wood);
      upper.scale.set(1, 1, 0.28);
      upper.position.y = 0.15;
      const neck = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.5, 0.04), dark);
      neck.position.y = 0.5;
      violin.add(lower, upper, neck);
      violin.position.y = 0.5;
      this.previewGroup.add(violin);
    }

    this.previewGroup.visible = false;
  }

  _createDOMOverlay() {
    // 1. Barrel Roll Dial Container
    this.dialContainer = document.createElement('div');
    this.dialContainer.id = 'barrelRollDial';
    this.dialContainer.style.cssText = `
      position: absolute;
      top: 0;
      left: 0;
      transform: translate(-50%, -50%);
      pointer-events: none;
      z-index: 1000;
      display: none;
      align-items: center;
      justify-content: center;
    `;

    // Thin dashed dial circle with a marker that turns with the angle (drawn under the handle)
    this.arcArrow = document.createElement('div');
    this.arcArrow.style.cssText = `
      width: 96px;
      height: 96px;
      position: absolute;
      top: 50%;
      left: 50%;
      transform: translate(-50%, -50%);
      pointer-events: none;
      transition: transform 0.05s ease-out;
    `;
    this.arcArrow.innerHTML = `
      <svg width="96" height="96" viewBox="0 0 96 96" fill="none">
        <circle cx="48" cy="48" r="40" stroke="rgba(0,0,0,0.35)" stroke-width="3" stroke-dasharray="3 6" fill="none"/>
        <circle cx="48" cy="48" r="40" stroke="${INK}" stroke-width="1.5" stroke-dasharray="3 6" fill="none"/>
        <circle cx="88" cy="48" r="5" fill="${INK}" stroke="rgba(0,0,0,0.35)" stroke-width="1"/>
      </svg>
    `;
    this.dialContainer.appendChild(this.arcArrow);

    // White ring handle under the stylus; its label shows the angle
    this.handle = makeRingHandle({ label: '0°', interactive: true });
    this.touchPuck = this.handle.el;
    this.dialContainer.appendChild(this.touchPuck);
    this.angleBadge = this.handle.label;

    // 2. Plain dark "Done" button just under the dial, so it never sits on the app's bottom tool bar
    this.donePill = document.createElement('button');
    this.donePill.id = 'stampDonePill';
    this.donePill.style.cssText = `
      position: absolute;
      top: 58px;
      left: 0;
      transform: translateX(-50%);
      pointer-events: auto;
      ${labelStyle()}
      font-size: 14px;
      padding: 9px 28px;
      border-radius: 8px;
      cursor: pointer;
      display: none;
      align-items: center;
      z-index: 1000;
    `;
    this.donePill.textContent = 'Done';
    this.donePill.addEventListener('click', () => {
      this.commitStamp();
    });

    this.dialContainer.appendChild(this.donePill);
    this.container.appendChild(this.dialContainer);
  }

  _bindPointerEvents() {
    // Tap on the canvas (not a drag) places the stamp where the ray hits the scene or the ground
    this._onCanvasDown = (e) => { this._tapStart = { x: e.clientX, y: e.clientY }; };
    this._onCanvasUp = (e) => {
      const s0 = this._tapStart;
      this._tapStart = null;
      if (!s0 || !this.placementEnabled || this.isPlacing) return;
      if (Math.hypot(e.clientX - s0.x, e.clientY - s0.y) > 6) return;
      const rect = this.renderer.domElement.getBoundingClientRect();
      const ndc = new THREE.Vector2(
        ((e.clientX - rect.left) / rect.width) * 2 - 1,
        -((e.clientY - rect.top) / rect.height) * 2 + 1
      );
      this.raycaster.setFromCamera(ndc, this.camera);
      const hits = this.raycaster.intersectObjects(this.scene.children, true).filter((h) =>
        h.object.isMesh && h.object.visible &&
        !this._isInside(h.object, this.previewGroup) && !this._isInside(h.object, this.stampedInstancesGroup)
      );
      if (hits.length > 0) {
        const n = hits[0].face ? hits[0].face.normal.clone().transformDirection(hits[0].object.matrixWorld) : undefined;
        this.startPlacement(hits[0].point, n);
        return;
      }
      const p = new THREE.Vector3();
      if (this.raycaster.ray.intersectPlane(this.groundPlane, p)) this.startPlacement(p);
    };
    this._onDialDown = (e) => {
      e.preventDefault();
      e.stopPropagation();
      this._pointerId = e.pointerId;
      this.startRotating(e.clientX, e.clientY);
    };
    this._onMove = (e) => {
      if (this.isRotating && e.pointerId === this._pointerId) this.rotate(e.clientX, e.clientY);
    };
    this._onUp = (e) => {
      if (this.isRotating && e.pointerId === this._pointerId) this.stopRotating();
    };
    this.touchPuck.style.touchAction = 'none';
    this.renderer.domElement.addEventListener('pointerdown', this._onCanvasDown);
    this.renderer.domElement.addEventListener('pointerup', this._onCanvasUp);
    this.touchPuck.addEventListener('pointerdown', this._onDialDown);
    window.addEventListener('pointermove', this._onMove);
    window.addEventListener('pointerup', this._onUp);
    window.addEventListener('pointercancel', this._onUp);
  }

  _isInside(obj, root) {
    for (let o = obj; o; o = o.parent) if (o === root) return true;
    return false;
  }

  setEnabled(on) {
    this.placementEnabled = on;
    if (!on && this.isPlacing) {
      this.isPlacing = false;
      this.isRotating = false;
      this.previewGroup.visible = false;
      this.dialContainer.style.display = 'none';
      this.donePill.style.display = 'none';
    }
  }

  startPlacement(worldPos, normal = new THREE.Vector3(0, 1, 0)) {
    this.isPlacing = true;
    this.stampPosition.copy(worldPos);
    this.stampNormal.copy(normal);
    this.currentAngle = 0;

    this.previewGroup.position.copy(this.stampPosition);
    this.previewGroup.rotation.set(0, 0, 0);
    this.previewGroup.visible = true;

    // Show Barrel Roll Dial
    const screenPos = this._toScreenCoord(this.stampPosition);
    this.dialContainer.style.display = 'flex';
    this.dialContainer.style.left = `${screenPos.x}px`;
    this.dialContainer.style.top = `${screenPos.y}px`;

    // Show Done Pill
    this.donePill.style.display = 'flex';

    this._updateRotationUI();
  }

  startRotating(clientX, clientY) {
    this.isRotating = true;
    this.touchPuck.style.cursor = 'grabbing';
    this.handle.press(true);
    this.rotCenter = this._toScreenCoord(this.stampPosition);
  }

  rotate(clientX, clientY) {
    if (!this.isRotating) return;

    const dx = clientX - this.rotCenter.x;
    const dy = clientY - this.rotCenter.y;
    let rad = Math.atan2(dy, dx);

    // Magnetic angular snapping at 15 degrees
    const snappedRad = Math.round(rad / this.snapAngleStep) * this.snapAngleStep;
    if (Math.abs(rad - snappedRad) < 0.1) {
      rad = snappedRad;
    }

    this.currentAngle = rad;
    this.previewGroup.rotation.y = -rad;

    this._updateRotationUI();

    if (this.onAngleChange) {
      this.onAngleChange(this.currentAngle, (-this.currentAngle * 180) / Math.PI);
    }
  }

  stopRotating() {
    this.isRotating = false;
    this.touchPuck.style.cursor = 'grab';
    this.handle.press(false);
  }

  _updateRotationUI() {
    const deg = Math.round(((-this.currentAngle * 180) / Math.PI) % 360);
    const displayDeg = deg < 0 ? deg + 360 : deg;
    this.angleBadge.textContent = `${displayDeg}°`;
    this.arcArrow.style.transform = `translate(-50%, -50%) rotate(${this.currentAngle}rad)`;
  }

  commitStamp() {
    if (!this.isPlacing) return;

    // Clone preview into permanent scene instance
    const clone = this.previewGroup.clone(true);
    clone.visible = true;
    this.stampedInstancesGroup.add(clone);
    this.stampHistory.push(clone);

    // Hide preview & gizmo
    this.isPlacing = false;
    this.isRotating = false;
    this.previewGroup.visible = false;
    this.dialContainer.style.display = 'none';
    this.donePill.style.display = 'none';

    if (this.onStampCommitted) {
      this.onStampCommitted(clone, { position: this.stampPosition.clone(), rotation: -this.currentAngle });
    }
  }

  undo() {
    if (this.stampHistory.length > 0) {
      const last = this.stampHistory.pop();
      this.stampedInstancesGroup.remove(last);
      return true;
    }
    return false;
  }

  clearAll() {
    while (this.stampedInstancesGroup.children.length > 0) {
      this.stampedInstancesGroup.remove(this.stampedInstancesGroup.children[0]);
    }
    this.stampHistory.length = 0;
  }

  _toScreenCoord(worldPos) {
    const v = worldPos.clone().project(this.camera);
    const rect = this.renderer.domElement.getBoundingClientRect();
    return {
      x: ((v.x + 1) * 0.5) * rect.width + rect.left,
      y: ((-v.y + 1) * 0.5) * rect.height + rect.top
    };
  }

  update() {
    if (this.isPlacing) {
      const screenPos = this._toScreenCoord(this.stampPosition);
      this.dialContainer.style.left = `${screenPos.x}px`;
      this.dialContainer.style.top = `${screenPos.y}px`;
    }
  }

  destroy() {
    this.renderer.domElement.removeEventListener('pointerdown', this._onCanvasDown);
    this.renderer.domElement.removeEventListener('pointerup', this._onCanvasUp);
    window.removeEventListener('pointermove', this._onMove);
    window.removeEventListener('pointerup', this._onUp);
    window.removeEventListener('pointercancel', this._onUp);
    if (this.dialContainer && this.dialContainer.parentNode) {
      this.dialContainer.parentNode.removeChild(this.dialContainer);
    }
    if (this.donePill && this.donePill.parentNode) {
      this.donePill.parentNode.removeChild(this.donePill);
    }
    if (this.previewGroup && this.previewGroup.parent) {
      this.previewGroup.parent.remove(this.previewGroup);
    }
    if (this.stampedInstancesGroup && this.stampedInstancesGroup.parent) {
      this.stampedInstancesGroup.parent.remove(this.stampedInstancesGroup);
    }
  }
}
