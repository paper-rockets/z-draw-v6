/**
 * LiquifyGizmo.js
 * Standalone 3D Liquify Volume Sphere Gizmo for 3D / Z Draw V4
 * 
 * Look: the shared ring look (gizmoLook.js), owner's pick 2026-10-30.
 *
 * Anatomy & Visual Mechanics:
 * - Two thin pale circles facing the camera:
 *     1. Outer Falloff Ring (R_outer), dashed
 *     2. Inner Core Ring (R_inner), solid
 *     3. Equator Ellipse: faint perspective ring showing 3D spatial orientation
 * - Center handle: white ring with a center dot and a "Push" label
 * - Volumetric Cosine Smoothstep Deformation:
 *     w(d) = 1.0 (d <= R_inner)
 *     w(d) = 0.5 * (1 + cos(pi * (d - R_inner) / (R_outer - R_inner))) (R_inner < d <= R_outer)
 *     w(d) = 0.0 (d > R_outer)
 */

import * as THREE from 'three';
import { INK_HEX, makeRingHandle } from './gizmoLook.js';

export class LiquifyGizmo {
  constructor(scene, camera, renderer, container) {
    this.scene = scene;
    this.camera = camera;
    this.renderer = renderer;
    this.container = container || document.body;

    // Gizmo parameters
    this.center = new THREE.Vector3(0, 0.4, 0);
    this.radiusOuter = 1.8;
    this.coreRatio = 0.52; // R_inner = R_outer * 0.52
    this.strength = 1.0;
    this.isActive = true;

    // Dragging state
    this.isDragging = false;
    this.dragStartCenter = new THREE.Vector3();
    this.dragStartPointer = new THREE.Vector2();
    this.dragPlane = new THREE.Plane();
    this.raycaster = new THREE.Raycaster();
    this.mouseNDC = new THREE.Vector2();

    // 3D Visual Object Group
    this.gizmoGroup = new THREE.Group();
    this.gizmoGroup.name = 'LiquifyGizmoGroup';
    this.scene.add(this.gizmoGroup);

    this._createDOMOverlay();
    this._build3DMeshes();
    this._bindPointerEvents();

    // Target deformable objects cache: Array of { mesh: THREE.Mesh, originalPositions: Float32Array }
    this.deformableObjects = [];

    // Callbacks
    this.onDeform = null;
    this.onCommit = null;
    this.onReset = null;
  }

  _build3DMeshes() {
    const ringSegments = 64;

    // 1. Outer Circle (R_outer)
    const outerGeo = new THREE.BufferGeometry();
    const outerPts = [];
    for (let i = 0; i <= ringSegments; i++) {
      const theta = (i / ringSegments) * Math.PI * 2;
      outerPts.push(new THREE.Vector3(Math.cos(theta), Math.sin(theta), 0));
    }
    outerGeo.setFromPoints(outerPts);
    const outerMat = new THREE.LineDashedMaterial({
      color: INK_HEX,
      dashSize: 0.06,
      gapSize: 0.05,
      transparent: true,
      opacity: 0.8,
      depthTest: false
    });
    this.outerRing = new THREE.Line(outerGeo, outerMat);
    this.outerRing.computeLineDistances();
    this.outerRing.renderOrder = 100;
    this.gizmoGroup.add(this.outerRing);

    // 2. Inner Core Circle (R_inner)
    const innerGeo = new THREE.BufferGeometry();
    const innerPts = [];
    for (let i = 0; i <= ringSegments; i++) {
      const theta = (i / ringSegments) * Math.PI * 2;
      innerPts.push(new THREE.Vector3(Math.cos(theta), Math.sin(theta), 0));
    }
    innerGeo.setFromPoints(innerPts);
    const innerMat = new THREE.LineBasicMaterial({
      color: INK_HEX,
      transparent: true,
      opacity: 0.85,
      depthTest: false
    });
    this.innerRing = new THREE.Line(innerGeo, innerMat);
    this.innerRing.renderOrder = 101;
    this.gizmoGroup.add(this.innerRing);

    // 3. Equator Perspective Ellipse
    const equatorGeo = new THREE.BufferGeometry();
    const equatorPts = [];
    for (let i = 0; i <= ringSegments; i++) {
      const theta = (i / ringSegments) * Math.PI * 2;
      equatorPts.push(new THREE.Vector3(Math.cos(theta), 0, Math.sin(theta)));
    }
    equatorGeo.setFromPoints(equatorPts);
    const equatorMat = new THREE.LineBasicMaterial({
      color: INK_HEX,
      depthTest: false,
      transparent: true,
      opacity: 0.3
    });
    this.equatorRing = new THREE.Line(equatorGeo, equatorMat);
    this.equatorRing.renderOrder = 99;
    this.gizmoGroup.add(this.equatorRing);

    this._updateMeshTransforms();
  }

  _createDOMOverlay() {
    // White ring handle on the center, with its "Push" label (the label can be grabbed too)
    this.handle = makeRingHandle({ label: 'Push', interactive: true });
    this.hudElement = this.handle.el;
    this.hudElement.id = 'liquifyGizmoHud';
    this.hudElement.style.zIndex = '1000';
    this.touchPuck = this.hudElement;
    this.dragBadge = this.handle.label;
    this.dragBadge.style.pointerEvents = 'auto';
    this.dragBadge.style.cursor = 'grab';

    this.container.appendChild(this.hudElement);

    // Owner 2026-10-30: "cannot change the radius". A second ring on the outer circle's edge: drag it out
    // for a bigger area, in for a smaller one.
    this.sizeHandle = makeRingHandle({ label: 'Size', interactive: true });
    this.sizeHandle.el.style.zIndex = '1000';
    this.sizeHandle.el.dataset.testid = 'liquify-size';
    this.sizeHandle.label.style.pointerEvents = 'auto';
    this.container.appendChild(this.sizeHandle.el);
    this.isSizing = false;
  }

  _bindPointerEvents() {
    this._onDown = (e) => {
      if (!this.isActive) return;
      e.preventDefault();
      e.stopPropagation();
      this._pointerId = e.pointerId;
      this.startDrag(e.clientX, e.clientY);
    };
    this._onMove = (e) => {
      if (this.isDragging && e.pointerId === this._pointerId) this.drag(e.clientX, e.clientY);
    };
    this._onUp = (e) => {
      if (this.isDragging && e.pointerId === this._pointerId) this.stopDrag();
    };
    this.touchPuck.style.touchAction = 'none';
    this.dragBadge.style.touchAction = 'none';
    this.touchPuck.addEventListener('pointerdown', this._onDown);
    this.dragBadge.addEventListener('pointerdown', this._onDown);

    this._onSizeDown = (e) => {
      if (!this.isActive) return;
      e.preventDefault();
      e.stopPropagation();
      this._sizePointerId = e.pointerId;
      this.isSizing = true;
      this.sizeHandle.press(true);
      const camDir = new THREE.Vector3();
      this.camera.getWorldDirection(camDir);
      this.dragPlane.setFromNormalAndCoplanarPoint(camDir.negate(), this.center);
    };
    this._onSizeMove = (e) => {
      if (!this.isSizing || e.pointerId !== this._sizePointerId) return;
      const rect = this.renderer.domElement.getBoundingClientRect();
      this.mouseNDC.set(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
      this.raycaster.setFromCamera(this.mouseNDC, this.camera);
      const hit = new THREE.Vector3();
      if (this.raycaster.ray.intersectPlane(this.dragPlane, hit)) {
        this.setRadius(Math.min(4, hit.distanceTo(this.center)));
        if (this.onResize) this.onResize(this.radiusOuter);
      }
    };
    this._onSizeUp = (e) => {
      if (!this.isSizing || e.pointerId !== this._sizePointerId) return;
      this.isSizing = false;
      this.sizeHandle.press(false);
    };
    this.sizeHandle.el.style.touchAction = 'none';
    this.sizeHandle.el.addEventListener('pointerdown', this._onSizeDown);
    this.sizeHandle.label.addEventListener('pointerdown', this._onSizeDown);
    window.addEventListener('pointermove', this._onSizeMove);
    window.addEventListener('pointerup', this._onSizeUp);
    window.addEventListener('pointercancel', this._onSizeUp);
    window.addEventListener('pointermove', this._onMove);
    window.addEventListener('pointerup', this._onUp);
    window.addEventListener('pointercancel', this._onUp);
  }

  setEnabled(on) {
    this.isActive = on;
    this.hudElement.style.display = on ? 'flex' : 'none';
    this.sizeHandle.el.style.display = on ? 'flex' : 'none';
    if (!on) this.isSizing = false;
    this.gizmoGroup.visible = on;
    if (!on && this.isDragging) this.stopDrag();
  }

  _updateMeshTransforms() {
    this.gizmoGroup.position.copy(this.center);

    // Billboarding: outer and inner rings face the camera
    this.outerRing.quaternion.copy(this.camera.quaternion);
    this.innerRing.quaternion.copy(this.camera.quaternion);

    // Scale rings
    this.outerRing.scale.set(this.radiusOuter, this.radiusOuter, this.radiusOuter);
    const innerRadius = this.radiusOuter * this.coreRatio;
    this.innerRing.scale.set(innerRadius, innerRadius, innerRadius);
    this.equatorRing.scale.set(this.radiusOuter, this.radiusOuter, this.radiusOuter);

    // Update screen-space HUD position
    if (this.hudElement) {
      const screenCoord = this._toScreenCoord(this.center);
      this.hudElement.style.left = `${screenCoord.x}px`;
      this.hudElement.style.top = `${screenCoord.y}px`;
    }
    // The Size ring sits on the outer circle, to the right of the centre as seen on screen
    if (this.sizeHandle) {
      const right = new THREE.Vector3(1, 0, 0).applyQuaternion(this.camera.quaternion).multiplyScalar(this.radiusOuter);
      const edge = this._toScreenCoord(this.center.clone().add(right));
      this.sizeHandle.el.style.left = `${edge.x}px`;
      this.sizeHandle.el.style.top = `${edge.y}px`;
    }
  }

  setCenter(pos) {
    this.center.copy(pos);
    this._updateMeshTransforms();
  }

  setRadius(r) {
    this.radiusOuter = Math.max(0.2, r);
    this._updateMeshTransforms();
  }

  setCoreRatio(ratio) {
    this.coreRatio = Math.max(0.1, Math.min(0.9, ratio));
    this._updateMeshTransforms();
  }

  registerDeformableMesh(mesh) {
    const posAttr = mesh.geometry.attributes.position;
    if (!posAttr) return;

    // Cache original position buffer for undo / reset
    const originalPositions = new Float32Array(posAttr.array);
    this.deformableObjects.push({
      mesh,
      originalPositions,
      currentPositions: new Float32Array(posAttr.array)
    });
  }

  startDrag(clientX, clientY) {
    this.isDragging = true;
    this.dragBadge.style.cursor = 'grabbing';
    this.touchPuck.style.cursor = 'grabbing';
    this.handle.press(true);

    this.dragStartCenter.copy(this.center);
    this.dragStartPointer.set(clientX, clientY);

    // Interaction plane parallel to camera through sphere center
    const camDir = new THREE.Vector3();
    this.camera.getWorldDirection(camDir);
    this.dragPlane.setFromNormalAndCoplanarPoint(camDir.negate(), this.center);

    // Snapshot current positions at start of this stroke
    this.deformableObjects.forEach(obj => {
      obj.snapshotPositions = new Float32Array(obj.mesh.geometry.attributes.position.array);
    });
  }

  drag(clientX, clientY) {
    if (!this.isDragging) return;

    const rect = this.renderer.domElement.getBoundingClientRect();
    this.mouseNDC.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    this.mouseNDC.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(this.mouseNDC, this.camera);

    const intersection = new THREE.Vector3();
    if (this.raycaster.ray.intersectPlane(this.dragPlane, intersection)) {
      // 3D displacement delta
      const delta3D = new THREE.Vector3().subVectors(intersection, this.dragStartCenter);

      // Move gizmo center with pointer
      this.center.copy(intersection);
      this._updateMeshTransforms();

      // Apply volumetric cosine smoothstep deformation to registered stroke meshes
      this._applyDeformation(this.dragStartCenter, delta3D);

      if (this.onDeform) {
        this.onDeform(delta3D);
      }
    }
  }

  stopDrag() {
    if (!this.isDragging) return;
    this.isDragging = false;
    this.dragBadge.style.cursor = 'grab';
    this.touchPuck.style.cursor = 'grab';
    this.handle.press(false);

    // Commit current positions
    this.deformableObjects.forEach(obj => {
      obj.currentPositions = new Float32Array(obj.mesh.geometry.attributes.position.array);
    });

    if (this.onCommit) {
      this.onCommit();
    }
  }

  _applyDeformation(sphereCenter, delta3D) {
    const rOuter = this.radiusOuter;
    const rInner = this.radiusOuter * this.coreRatio;
    const range = rOuter - rInner;

    this.deformableObjects.forEach(obj => {
      const posAttr = obj.mesh.geometry.attributes.position;
      const src = obj.snapshotPositions || obj.originalPositions;
      const count = posAttr.count;

      for (let i = 0; i < count; i++) {
        const x = src[i * 3];
        const y = src[i * 3 + 1];
        const z = src[i * 3 + 2];

        // Distance from vertex to initial sphere center
        const dx = x - sphereCenter.x;
        const dy = y - sphereCenter.y;
        const dz = z - sphereCenter.z;
        const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);

        let weight = 0;
        if (dist <= rInner) {
          weight = 1.0;
        } else if (dist < rOuter) {
          // Cosine smoothstep falloff
          weight = 0.5 * (1.0 + Math.cos(Math.PI * (dist - rInner) / range));
        }

        if (weight > 0) {
          posAttr.setXYZ(
            i,
            x + delta3D.x * weight * this.strength,
            y + delta3D.y * weight * this.strength,
            z + delta3D.z * weight * this.strength
          );
        } else {
          posAttr.setXYZ(i, x, y, z);
        }
      }

      posAttr.needsUpdate = true;
      obj.mesh.geometry.computeVertexNormals();
    });
  }

  resetAll() {
    this.deformableObjects.forEach(obj => {
      const posAttr = obj.mesh.geometry.attributes.position;
      posAttr.array.set(obj.originalPositions);
      posAttr.needsUpdate = true;
      obj.mesh.geometry.computeVertexNormals();
    });
    if (this.onReset) {
      this.onReset();
    }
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
    this._updateMeshTransforms();
  }

  destroy() {
    window.removeEventListener('pointermove', this._onMove);
    window.removeEventListener('pointerup', this._onUp);
    window.removeEventListener('pointercancel', this._onUp);
    window.removeEventListener('pointermove', this._onSizeMove);
    window.removeEventListener('pointerup', this._onSizeUp);
    window.removeEventListener('pointercancel', this._onSizeUp);
    if (this.sizeHandle && this.sizeHandle.el.parentNode) this.sizeHandle.el.parentNode.removeChild(this.sizeHandle.el);
    if (this.hudElement && this.hudElement.parentNode) {
      this.hudElement.parentNode.removeChild(this.hudElement);
    }
    if (this.gizmoGroup && this.gizmoGroup.parent) {
      this.gizmoGroup.parent.remove(this.gizmoGroup);
    }
  }
}
