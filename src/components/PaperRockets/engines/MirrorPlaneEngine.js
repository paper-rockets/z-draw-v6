/**
 * MirrorPlaneEngine.js
 * Standalone Bilateral Mirror & Symmetry Plane Gizmo Engine for 3D / Z Draw V4
 * 
 * Features:
 * - 3 Orthogonal Mirror Planes (YZ, XZ, XY)
 * - Look: the shared ring look (gizmoLook.js), owner's pick 2026-10-30:
 *     Faint pale quad (depthWrite: false) with a thin pale outline
 *     Thin dashed pale normal line through the symmetry origin
 *     White ring handle with a center dot and a "Slide X / Y / Z" label, for off-center planes
 *   (The per-axis colours in AXIS_CONFIG are kept as data only; the planes no longer use them.)
 * - Multi-Mirror Support (Single, Dual, Triple simultaneous symmetry)
 * - Householder Reflection Pipeline for live 3D stroke mirroring:
 *     P' = P - 2 * ((P - P0) . n) * n
 */

import * as THREE from 'three';
import { INK_HEX, makeRingHandle } from './gizmoLook.js';

export const AXIS_CONFIG = {
  x: {
    id: 'x',
    name: 'YZ Plane (X-Normal)',
    color: '#ff7085',
    colorHex: 0xff7085,
    normal: new THREE.Vector3(1, 0, 0),
    rotation: new THREE.Euler(0, Math.PI / 2, 0), // facing X
    defaultOffset: 0.0
  },
  y: {
    id: 'y',
    name: 'XZ Plane (Y-Normal)',
    color: '#34d399',
    colorHex: 0x34d399,
    normal: new THREE.Vector3(0, 1, 0),
    rotation: new THREE.Euler(-Math.PI / 2, 0, 0), // facing Y
    defaultOffset: 0.0
  },
  z: {
    id: 'z',
    name: 'XY Plane (Z-Normal)',
    color: '#818cf8',
    colorHex: 0x818cf8,
    normal: new THREE.Vector3(0, 0, 1),
    rotation: new THREE.Euler(0, 0, 0), // facing Z
    defaultOffset: 0.0
  }
};

export class MirrorPlaneEngine {
  constructor(scene, camera, renderer) {
    this.scene = scene;
    this.camera = camera;
    this.renderer = renderer;

    // Active axes state: set of 'x', 'y', 'z'
    this.activeAxes = new Set(['x']); // X active by default as in reference screenshot

    // Offsets along normals
    this.offsets = {
      x: 0.0,
      y: 0.0,
      z: 0.0
    };

    // Plane dimensional size
    this.planeSize = { width: 5.5, height: 4.2 };

    // Root group in Three.js scene
    this.group = new THREE.Group();
    this.group.name = 'MirrorPlaneGroup';
    this.scene.add(this.group);

    // Plane sub-objects cache
    this.planes = {};

    // Interactive translation handle state
    this.isDraggingHandle = false;
    this.draggedAxis = null;
    this.dragStartNormalDist = 0;
    this.dragPlane = new THREE.Plane();
    this.raycaster = new THREE.Raycaster();
    this.mouseNDC = new THREE.Vector2();
    this._parentQuat = new THREE.Quaternion();

    // Callbacks
    this.onOffsetChange = null;
    this.onActiveAxesChange = null;
    this.onDragEnd = null;

    // Build visual representations
    this._initVisualPlanes();
    this._updatePlanesVisibilityAndPosition();
  }

  _initVisualPlanes() {
    ['x', 'y', 'z'].forEach((axisKey) => {
      const cfg = AXIS_CONFIG[axisKey];
      const planeGroup = new THREE.Group();
      planeGroup.name = `MirrorPlane_${axisKey}`;

      // 1. Faint pale quad
      const geometry = new THREE.PlaneGeometry(this.planeSize.width, this.planeSize.height);
      const material = new THREE.MeshBasicMaterial({
        color: INK_HEX,
        transparent: true,
        opacity: 0.08,
        side: THREE.DoubleSide,
        depthWrite: false,
        depthTest: true
      });
      const quad = new THREE.Mesh(geometry, material);
      quad.renderOrder = 90;
      planeGroup.add(quad);

      // 2. Thin pale outline
      const halfW = this.planeSize.width / 2;
      const halfH = this.planeSize.height / 2;
      const borderPoints = [
        new THREE.Vector3(-halfW, -halfH, 0),
        new THREE.Vector3(halfW, -halfH, 0),
        new THREE.Vector3(halfW, halfH, 0),
        new THREE.Vector3(-halfW, halfH, 0),
        new THREE.Vector3(-halfW, -halfH, 0)
      ];
      const borderGeo = new THREE.BufferGeometry().setFromPoints(borderPoints);
      const borderMat = new THREE.LineBasicMaterial({
        color: INK_HEX,
        transparent: true,
        opacity: 0.75,
        depthTest: true
      });
      const borderLine = new THREE.Line(borderGeo, borderMat);
      borderLine.renderOrder = 95;
      planeGroup.add(borderLine);

      // 3. Normal Guide Ray piercing center
      const rayLen = 2.4;
      const rayPoints = [
        new THREE.Vector3(0, 0, -rayLen),
        new THREE.Vector3(0, 0, rayLen)
      ];
      const rayGeo = new THREE.BufferGeometry().setFromPoints(rayPoints);
      const rayMat = new THREE.LineDashedMaterial({
        color: INK_HEX,
        dashSize: 0.08,
        gapSize: 0.08,
        transparent: true,
        opacity: 0.6
      });
      const normalRay = new THREE.Line(rayGeo, rayMat);
      normalRay.computeLineDistances();
      normalRay.renderOrder = 94;
      planeGroup.add(normalRay);

      // 4. Center Repositioning Puck Handle
      const puckGroup = new THREE.Group();
      puckGroup.name = `Puck_${axisKey}`;

      // White ring
      // Sized to match the 34px DOM rings of the other gizmos at updateScale's scale
      const ringGeo = new THREE.RingGeometry(0.2, 0.245, 48);
      const ringMat = new THREE.MeshBasicMaterial({
        color: INK_HEX,
        side: THREE.DoubleSide,
        depthTest: false
      });
      const ringMesh = new THREE.Mesh(ringGeo, ringMat);
      puckGroup.add(ringMesh);

      // Faint dark inside, so the ring reads on a light plane
      const coreGeo = new THREE.CircleGeometry(0.2, 32);
      const coreMat = new THREE.MeshBasicMaterial({
        color: 0x141412,
        transparent: true,
        opacity: 0.25,
        side: THREE.DoubleSide,
        depthTest: false
      });
      const coreMesh = new THREE.Mesh(coreGeo, coreMat);
      puckGroup.add(coreMesh);

      // Center dot
      const dotGeo = new THREE.CircleGeometry(0.043, 16);
      const dotMat = new THREE.MeshBasicMaterial({
        color: INK_HEX,
        side: THREE.DoubleSide,
        depthTest: false
      });
      const dotMesh = new THREE.Mesh(dotGeo, dotMat);
      dotMesh.position.z = 0.005;
      puckGroup.add(dotMesh);

      // Invisible larger hit area for easy touch / drag
      const hitGeo = new THREE.CircleGeometry(0.35, 16);
      const hitMat = new THREE.MeshBasicMaterial({ visible: false });
      const hitMesh = new THREE.Mesh(hitGeo, hitMat);
      hitMesh.name = `Hit_${axisKey}`;
      puckGroup.add(hitMesh);

      puckGroup.renderOrder = 99;
      planeGroup.add(puckGroup);

      // Apply default rotation so the plane's normal points correctly
      planeGroup.rotation.copy(cfg.rotation);

      this.group.add(planeGroup);

      // "Slide X" label beside the ring (screen space; placed each frame in updateScale)
      const label = makeRingHandle({ label: `Slide ${axisKey.toUpperCase()}`, ring: false });
      label.el.style.position = 'fixed';
      label.el.style.zIndex = '900';
      label.el.style.display = 'none';
      document.body.appendChild(label.el);

      this.planes[axisKey] = {
        group: planeGroup,
        quad,
        borderLine,
        normalRay,
        puckGroup,
        hitMesh,
        labelEl: label.el,
        config: cfg
      };
    });
  }

  _updatePlanesVisibilityAndPosition() {
    ['x', 'y', 'z'].forEach((axisKey) => {
      const planeObj = this.planes[axisKey];
      const isActive = this.activeAxes.has(axisKey);
      planeObj.group.visible = isActive;

      if (isActive) {
        // Position according to offset along the normal
        const offset = this.offsets[axisKey];
        const normal = AXIS_CONFIG[axisKey].normal;
        planeObj.group.position.copy(normal).multiplyScalar(offset);
      }
    });
  }

  /**
   * Toggles an axis on or off.
   * If allowMulti is false, only one axis can be active at a time.
   */
  toggleAxis(axisKey, allowMulti = false) {
    if (!['x', 'y', 'z'].includes(axisKey)) return;

    if (allowMulti) {
      if (this.activeAxes.has(axisKey)) {
        this.activeAxes.delete(axisKey);
      } else {
        this.activeAxes.add(axisKey);
      }
    } else {
      if (this.activeAxes.has(axisKey) && this.activeAxes.size === 1) {
        // Clicking already active single axis deactivates all (turns off mirror)
        this.activeAxes.clear();
      } else {
        this.activeAxes.clear();
        this.activeAxes.add(axisKey);
      }
    }

    this._updatePlanesVisibilityAndPosition();
    if (this.onActiveAxesChange) {
      this.onActiveAxesChange(Array.from(this.activeAxes));
    }
  }

  setAxisActive(axisKey, active) {
    if (active) {
      this.activeAxes.add(axisKey);
    } else {
      this.activeAxes.delete(axisKey);
    }
    this._updatePlanesVisibilityAndPosition();
    if (this.onActiveAxesChange) {
      this.onActiveAxesChange(Array.from(this.activeAxes));
    }
  }

  isAxisActive(axisKey) {
    return this.activeAxes.has(axisKey);
  }

  getActiveAxes() {
    return Array.from(this.activeAxes);
  }

  setOffset(axisKey, value) {
    if (this.offsets[axisKey] !== undefined) {
      this.offsets[axisKey] = value;
      this._updatePlanesVisibilityAndPosition();
      if (this.onOffsetChange) {
        this.onOffsetChange(axisKey, value);
      }
    }
  }

  getOffset(axisKey) {
    return this.offsets[axisKey] || 0.0;
  }

  resetOffsets() {
    this.offsets.x = 0.0;
    this.offsets.y = 0.0;
    this.offsets.z = 0.0;
    this._updatePlanesVisibilityAndPosition();
    if (this.onOffsetChange) {
      ['x', 'y', 'z'].forEach(k => this.onOffsetChange(k, 0.0));
    }
  }

  /**
   * Screen-space scale compensation for the translation puck handles
   * so they stay crisp and touch-friendly at any camera distance.
   */
  updateScale(camera, viewportHeight) {
    const vFov = (camera.fov * Math.PI) / 180.0;
    const rect = this.renderer.domElement.getBoundingClientRect();
    ['x', 'y', 'z'].forEach((axisKey) => {
      const planeObj = this.planes[axisKey];
      const worldPos = new THREE.Vector3();
      planeObj.puckGroup.getWorldPosition(worldPos);
      const ndc = worldPos.clone().project(camera);
      const shown = this.group.visible && planeObj.group.visible && ndc.z < 1;
      planeObj.labelEl.style.display = shown ? 'flex' : 'none';
      if (!shown) return;

      planeObj.labelEl.style.left = `${((ndc.x + 1) * 0.5) * rect.width + rect.left}px`;
      planeObj.labelEl.style.top = `${((-ndc.y + 1) * 0.5) * rect.height + rect.top}px`;

      // Turn the ring to face the camera, so it reads as a round ring like the other gizmos
      planeObj.group.getWorldQuaternion(this._parentQuat);
      planeObj.puckGroup.quaternion.copy(this._parentQuat.invert()).multiply(camera.quaternion);

      const dist = camera.position.distanceTo(worldPos);
      const factor = (200.0 * dist * Math.tan(vFov / 2.0)) / (viewportHeight || 800);
      const clampedScale = Math.max(0.4, Math.min(2.5, factor * 0.7));
      planeObj.puckGroup.scale.set(clampedScale, clampedScale, clampedScale);
    });
  }

  /**
   * Reflects a 3D point across an active mirror axis.
   * Householder Reflection Formula:
   *   P' = P - 2 * ((P - P0) . n) * n
   */
  reflectPointAcrossAxis(point, axisKey) {
    const cfg = AXIS_CONFIG[axisKey];
    if (!cfg) return point.clone();

    const normal = cfg.normal;
    const offset = this.offsets[axisKey];
    // P0 is the plane anchor point (offset along normal)
    const p0 = normal.clone().multiplyScalar(offset);

    // delta = P - P0
    const delta = point.clone().sub(p0);
    // distAlongNormal = delta . normal
    const distAlongNormal = delta.dot(normal);

    // P' = P - 2 * distAlongNormal * normal
    const reflected = point.clone().sub(normal.clone().multiplyScalar(2 * distAlongNormal));
    return reflected;
  }

  /**
   * Computes all reflected points for a given point across all currently active axes.
   * Supports single reflection (1 child), dual reflection (3 children), and triple reflection (7 children).
   */
  getReflectedPoints(point) {
    const active = Array.from(this.activeAxes);
    if (active.length === 0) return [];

    let reflectedSets = [point.clone()];

    active.forEach((axisKey) => {
      const newSets = [];
      reflectedSets.forEach((pt) => {
        newSets.push(this.reflectPointAcrossAxis(pt, axisKey));
      });
      reflectedSets = reflectedSets.concat(newSets);
    });

    // Remove the original point (the first element) so we only return true reflections
    return reflectedSets.slice(1);
  }

  /**
   * Raycasting test for hitting puck handle
   */
  checkHandleIntersection(clientX, clientY, domElement) {
    const rect = domElement.getBoundingClientRect();
    this.mouseNDC.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    this.mouseNDC.y = -((clientY - rect.top) / rect.height) * 2 + 1;

    this.raycaster.setFromCamera(this.mouseNDC, this.camera);

    const hitMeshes = [];
    ['x', 'y', 'z'].forEach((axisKey) => {
      const p = this.planes[axisKey];
      if (p.group.visible) {
        hitMeshes.push({ mesh: p.hitMesh, axisKey });
      }
    });

    const intersects = this.raycaster.intersectObjects(hitMeshes.map(h => h.mesh), false);
    if (intersects.length > 0) {
      const found = hitMeshes.find(h => h.mesh === intersects[0].object);
      return found ? found.axisKey : null;
    }
    return null;
  }

  startDraggingHandle(axisKey, clientX, clientY, domElement) {
    this.isDraggingHandle = true;
    this.draggedAxis = axisKey;

    const rect = domElement.getBoundingClientRect();
    this.mouseNDC.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    this.mouseNDC.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(this.mouseNDC, this.camera);

    // Construct an interaction plane that passes through the puck facing camera
    const puckWorldPos = new THREE.Vector3();
    this.planes[axisKey].puckGroup.getWorldPosition(puckWorldPos);
    
    const camDir = new THREE.Vector3();
    this.camera.getWorldDirection(camDir);
    this.dragPlane.setFromNormalAndCoplanarPoint(camDir.negate(), puckWorldPos);
  }

  dragHandle(clientX, clientY, domElement) {
    if (!this.isDraggingHandle || !this.draggedAxis) return 0;

    const rect = domElement.getBoundingClientRect();
    this.mouseNDC.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    this.mouseNDC.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(this.mouseNDC, this.camera);

    const intersection = new THREE.Vector3();
    if (this.raycaster.ray.intersectPlane(this.dragPlane, intersection)) {
      const normal = AXIS_CONFIG[this.draggedAxis].normal;
      // Project intersection onto the normal vector
      let newOffset = intersection.dot(normal);

      // Magnetic snap to 0.0 if within 0.08m
      if (Math.abs(newOffset) < 0.08) {
        newOffset = 0.0;
      }

      // Clamp within [-2.5, 2.5]
      newOffset = Math.max(-2.5, Math.min(2.5, newOffset));

      this.setOffset(this.draggedAxis, parseFloat(newOffset.toFixed(3)));
      return newOffset;
    }
    return this.offsets[this.draggedAxis];
  }

  stopDraggingHandle() {
    this.isDraggingHandle = false;
    this.draggedAxis = null;
  }

  /**
   * Makes the translation pucks draggable on the given canvas.
   * Listens in the capture phase and swallows the event when a puck is hit,
   * so camera controls on the same canvas do not also orbit.
   */
  attachPointerEvents(domElement) {
    this.detachPointerEvents();
    this._dom = domElement;
    this._onDown = (e) => {
      if (!this.group.visible) return;
      const axisKey = this.checkHandleIntersection(e.clientX, e.clientY, domElement);
      if (!axisKey) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      this._pointerId = e.pointerId;
      try { domElement.setPointerCapture(e.pointerId); } catch (_) {}
      this.startDraggingHandle(axisKey, e.clientX, e.clientY, domElement);
    };
    this._onMove = (e) => {
      if (this.isDraggingHandle && e.pointerId === this._pointerId) {
        this.dragHandle(e.clientX, e.clientY, domElement);
      }
    };
    this._onUp = (e) => {
      if (this.isDraggingHandle && e.pointerId === this._pointerId) {
        this.stopDraggingHandle();
        if (this.onDragEnd) this.onDragEnd();
      }
    };
    domElement.style.touchAction = 'none';
    domElement.addEventListener('pointerdown', this._onDown, true);
    domElement.addEventListener('pointermove', this._onMove);
    domElement.addEventListener('pointerup', this._onUp);
    domElement.addEventListener('pointercancel', this._onUp);
  }

  detachPointerEvents() {
    const d = this._dom;
    if (!d) return;
    d.removeEventListener('pointerdown', this._onDown, true);
    d.removeEventListener('pointermove', this._onMove);
    d.removeEventListener('pointerup', this._onUp);
    d.removeEventListener('pointercancel', this._onUp);
    this._dom = null;
  }

  setEnabled(on) {
    this.group.visible = on;
    if (!on && this.isDraggingHandle) {
      this.stopDraggingHandle();
      if (this.onDragEnd) this.onDragEnd();
    }
  }

  destroy() {
    this.detachPointerEvents();
    ['x', 'y', 'z'].forEach((axisKey) => this.planes[axisKey].labelEl.remove());
    if (this.group && this.group.parent) {
      this.group.parent.remove(this.group);
    }
  }
}
