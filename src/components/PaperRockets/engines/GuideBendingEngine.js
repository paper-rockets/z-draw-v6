/**
 * GuideBendingGizmo.js
 * Standalone 3D Guide Bending Gizmo for 3D / Z Draw V4
 * 
 * Look: the shared ring look (gizmoLook.js), owner's pick 2026-10-30.
 *
 * Anatomy & Visual Mechanics:
 * - 3D Guide Spine Rail: thin pale solid line along the guide edge
 * - Extruded 3D Translucent Guide Surface:
 *     Double-sided, faint pale fill, depthWrite: false
 *     Thin pale grid lines across the curved sheet
 *     Thin pale outline
 * - Bending Handle: white ring with a center dot and a "Bend" label
 * - Dynamic Surface Lofting:
 *     Dragging puck modulates the spine curve (P0, P1, P2) in real time
 *     Lofts surface strip along spine with real-time normal evaluation
 * - Surface Snapping for Conformal 3D Drawing on the bent guide
 */

import * as THREE from 'three';
import { INK_HEX, makeRingHandle } from './gizmoLook.js';

export class GuideBendingGizmo {
  constructor(scene, camera, renderer, container) {
    this.scene = scene;
    this.camera = camera;
    this.renderer = renderer;
    this.container = container || document.body;

    // Spline Control Knots for the Spine (P0 start, P1 midpoint, P2 end)
    this.knots = [
      new THREE.Vector3(-3.2, 2.6, 0.0), // P0: Top-left
      new THREE.Vector3(-1.4, 2.2, 0.4), // P1: Arch crest
      new THREE.Vector3(1.2, 0.0, 0.8)   // P2: Ground terminal (active handle)
    ];

    // Guide Extrusion Width (ribbon depth)
    this.guideDepth = 2.4;
    this.depthDirection = new THREE.Vector3(0, 0, -1);

    // Root Group
    this.guideGroup = new THREE.Group();
    this.guideGroup.name = 'GuideBendingGroup';
    this.scene.add(this.guideGroup);

    // Interaction State
    this.isDraggingPuck = false;
    this.dragKnotIndex = 2; // P2 by default as in reference screenshot
    this.dragPlane = new THREE.Plane();
    this.raycaster = new THREE.Raycaster();
    this.mouseNDC = new THREE.Vector2();

    this._build3DMeshes();
    this._createDOMOverlay();
    this._bindPointerEvents();

    // Callbacks
    this.onBendChange = null;
  }

  _build3DMeshes() {
    // 1. Translucent Lofted Guide Surface Mesh
    this.surfaceMesh = new THREE.Mesh(
      new THREE.BufferGeometry(),
      new THREE.MeshBasicMaterial({
        color: INK_HEX,
        transparent: true,
        opacity: 0.12,
        side: THREE.DoubleSide,
        depthWrite: false,
        depthTest: true
      })
    );
    this.surfaceMesh.renderOrder = 80;
    this.guideGroup.add(this.surfaceMesh);

    // 2. Wireframe Isocurves across sheet
    this.isocurvesGroup = new THREE.Group();
    this.isocurvesGroup.name = 'Isocurves';
    this.guideGroup.add(this.isocurvesGroup);

    // 3. Pale solid rail along the guide edge
    this.orangeBaseLine = new THREE.Line(
      new THREE.BufferGeometry(),
      new THREE.LineBasicMaterial({
        color: INK_HEX,
        linewidth: 2,
        transparent: true,
        opacity: 0.95
      })
    );
    this.orangeBaseLine.renderOrder = 92;
    this.guideGroup.add(this.orangeBaseLine);

    // 4. Spine line (kept for the rail's shape; hidden so the rail reads as one clean line)
    this.dashedSpineLine = new THREE.Line(
      new THREE.BufferGeometry(),
      new THREE.LineDashedMaterial({
        color: INK_HEX,
        dashSize: 0.14,
        gapSize: 0.1,
        linewidth: 2,
        transparent: true,
        opacity: 0.95
      })
    );
    this.dashedSpineLine.renderOrder = 95;
    this.dashedSpineLine.visible = false;
    this.guideGroup.add(this.dashedSpineLine);

    // 5. Thin pale outline around the guide sheet
    this.perimeterLine = new THREE.Line(
      new THREE.BufferGeometry(),
      new THREE.LineBasicMaterial({
        color: INK_HEX,
        transparent: true,
        opacity: 0.7
      })
    );
    this.perimeterLine.renderOrder = 90;
    this.guideGroup.add(this.perimeterLine);

    this._rebuildGuideGeometry();
  }

  _createDOMOverlay() {
    this.handle = makeRingHandle({ label: 'Bend', interactive: true });
    this.puckContainer = this.handle.el;
    this.puckContainer.id = 'guideBendPuck';
    this.puckContainer.style.zIndex = '1000';

    this.container.appendChild(this.puckContainer);

    this._updatePuckPosition();
  }

  _bindPointerEvents() {
    this._onDown = (e) => {
      e.preventDefault();
      e.stopPropagation();
      this._pointerId = e.pointerId;
      this.startDragging(e.clientX, e.clientY);
    };
    this._onMove = (e) => {
      if (this.isDraggingPuck && e.pointerId === this._pointerId) this.drag(e.clientX, e.clientY);
    };
    this._onUp = (e) => {
      if (this.isDraggingPuck && e.pointerId === this._pointerId) this.stopDragging();
    };
    this.puckContainer.style.touchAction = 'none';
    this.puckContainer.addEventListener('pointerdown', this._onDown);
    window.addEventListener('pointermove', this._onMove);
    window.addEventListener('pointerup', this._onUp);
    window.addEventListener('pointercancel', this._onUp);
  }

  setGuideDepth(d) {
    this.guideDepth = d;
    this._rebuildGuideGeometry();
  }

  setEnabled(on) {
    this.guideGroup.visible = on;
    this.puckContainer.style.display = on ? 'flex' : 'none';
    if (!on && this.isDraggingPuck) this.stopDragging();
  }

  _rebuildGuideGeometry() {
    // 1. Evaluate smooth quadratic Bezier curve along knots
    const curve = new THREE.QuadraticBezierCurve3(this.knots[0], this.knots[1], this.knots[2]);
    const segments = 40;
    const spinePoints = curve.getPoints(segments);

    // 2. Extrude spine points along depthDirection to create lofted surface
    const vertices = [];
    const indices = [];
    const depthVec = this.depthDirection.clone().multiplyScalar(this.guideDepth);

    for (let i = 0; i <= segments; i++) {
      const pSpine = spinePoints[i];
      const pBack = pSpine.clone().add(depthVec);

      vertices.push(pSpine.x, pSpine.y, pSpine.z);
      vertices.push(pBack.x, pBack.y, pBack.z);

      if (i < segments) {
        const base = i * 2;
        indices.push(base, base + 1, base + 2);
        indices.push(base + 1, base + 3, base + 2);
      }
    }

    if (this.surfaceMesh.geometry) this.surfaceMesh.geometry.dispose();
    const surfaceGeo = new THREE.BufferGeometry();
    surfaceGeo.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
    surfaceGeo.setIndex(indices);
    surfaceGeo.computeVertexNormals();
    this.surfaceMesh.geometry = surfaceGeo;

    // 3. Update Spine lines (Orange Baseline + Dashed Black Line)
    this.orangeBaseLine.geometry.dispose();
    this.orangeBaseLine.geometry = new THREE.BufferGeometry().setFromPoints(spinePoints);

    this.dashedSpineLine.geometry.dispose();
    this.dashedSpineLine.geometry = new THREE.BufferGeometry().setFromPoints(spinePoints);
    this.dashedSpineLine.computeLineDistances();

    // 4. Update Perimeter Line Loop (Spine -> Far edge -> Back edge -> Near edge)
    const backSpinePoints = spinePoints.map(p => p.clone().add(depthVec));
    const perimeterPoints = [
      ...spinePoints,
      backSpinePoints[backSpinePoints.length - 1],
      ...backSpinePoints.slice().reverse(),
      spinePoints[0]
    ];
    this.perimeterLine.geometry.dispose();
    this.perimeterLine.geometry = new THREE.BufferGeometry().setFromPoints(perimeterPoints);
    this.perimeterLine.computeLineDistances();

    // 5. Update Surface Isocurve Grid Lines
    while (this.isocurvesGroup.children.length > 0) {
      const child = this.isocurvesGroup.children[0];
      if (child.geometry) child.geometry.dispose();
      this.isocurvesGroup.remove(child);
    }

    const isoMat = new THREE.LineBasicMaterial({
      color: INK_HEX,
      transparent: true,
      opacity: 0.3
    });

    // Cross ribs along spine
    const numRibs = 8;
    for (let r = 1; r < numRibs; r++) {
      const idx = Math.floor((r / numRibs) * segments);
      const p0 = spinePoints[idx];
      const p1 = p0.clone().add(depthVec);
      const ribGeo = new THREE.BufferGeometry().setFromPoints([p0, p1]);
      this.isocurvesGroup.add(new THREE.Line(ribGeo, isoMat));
    }

    // Longitudinal isocurves
    [0.33, 0.66].forEach(factor => {
      const longPts = spinePoints.map(p => p.clone().add(depthVec.clone().multiplyScalar(factor)));
      const longGeo = new THREE.BufferGeometry().setFromPoints(longPts);
      this.isocurvesGroup.add(new THREE.Line(longGeo, isoMat));
    });

    this._updatePuckPosition();
  }

  _updatePuckPosition() {
    if (!this.puckContainer) return;
    const activeKnot = this.knots[this.dragKnotIndex];
    const screenCoord = this._toScreenCoord(activeKnot);
    this.puckContainer.style.left = `${screenCoord.x}px`;
    this.puckContainer.style.top = `${screenCoord.y}px`;
  }

  startDragging(clientX, clientY) {
    this.isDraggingPuck = true;
    this.puckContainer.style.cursor = 'grabbing';
    this.handle.press(true);

    // Construct interaction plane passing through active knot facing camera
    const knotWorld = this.knots[this.dragKnotIndex];
    const camDir = new THREE.Vector3();
    this.camera.getWorldDirection(camDir);
    this.dragPlane.setFromNormalAndCoplanarPoint(camDir.negate(), knotWorld);
  }

  drag(clientX, clientY) {
    if (!this.isDraggingPuck) return;

    const rect = this.renderer.domElement.getBoundingClientRect();
    this.mouseNDC.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    this.mouseNDC.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(this.mouseNDC, this.camera);

    const intersection = new THREE.Vector3();
    if (this.raycaster.ray.intersectPlane(this.dragPlane, intersection)) {
      // Update terminal knot
      this.knots[this.dragKnotIndex].copy(intersection);

      // Dynamically relax / adjust midpoint knot P1 to preserve a natural organic arc
      const p0 = this.knots[0];
      const p2 = this.knots[2];
      const mid = new THREE.Vector3().addVectors(p0, p2).multiplyScalar(0.5);
      // Bow upward proportional to chord length
      const chord = new THREE.Vector3().subVectors(p2, p0);
      const bow = chord.length() * 0.35;
      this.knots[1].set(mid.x + 0.2, mid.y + bow, mid.z);

      this._rebuildGuideGeometry();

      if (this.onBendChange) {
        this.onBendChange(this.knots);
      }
    }
  }

  stopDragging() {
    if (!this.isDraggingPuck) return;
    this.isDraggingPuck = false;
    this.puckContainer.style.cursor = 'grab';
    this.handle.press(false);
  }

  resetGuide() {
    this.knots = [
      new THREE.Vector3(-3.2, 2.6, 0.0),
      new THREE.Vector3(-1.4, 2.2, 0.4),
      new THREE.Vector3(1.2, 0.0, 0.8)
    ];
    this._rebuildGuideGeometry();
    if (this.onBendChange) {
      this.onBendChange(this.knots);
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
    this._updatePuckPosition();
  }

  destroy() {
    window.removeEventListener('pointermove', this._onMove);
    window.removeEventListener('pointerup', this._onUp);
    window.removeEventListener('pointercancel', this._onUp);
    if (this.puckContainer && this.puckContainer.parentNode) {
      this.puckContainer.parentNode.removeChild(this.puckContainer);
    }
    if (this.guideGroup && this.guideGroup.parent) {
      this.guideGroup.parent.remove(this.guideGroup);
    }
  }
}
