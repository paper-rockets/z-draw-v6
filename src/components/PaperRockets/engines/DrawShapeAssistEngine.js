/**
 * DrawShapeAssistGizmo.js
 * Standalone Draw Shape Hold-to-Assist Gizmo for 3D / Z Draw V4
 * 
 * Look: the shared ring look (gizmoLook.js), owner's pick 2026-10-30.
 *
 * Mechanics:
 * - 350ms Hold Detection after finishing stroke without pointer release
 * - Automatic geometric classification:
 *     Straight Line: Chord deviation < epsilon
 *     Curved Line: Single-inflection arc -> Quadratic Bezier
 *     Circle / Loop: Start/End distance < threshold
 * - Dynamic parameter modulation during pointer slide:
 *     Curvature: Adjusts sagitta height perpendicular to chord
 *     Endpoint: Adjusts line length with 15-degree magnetic angle snapping
 *     Circle size: Adjusts radius
 * - Screen-space HUD:
 *     White ring with a center dot under the pen, labelled "Curvature", "Endpoint" or "Circle size"
 *     A second small ring marks the circle's center in Circle size mode
 */

import * as THREE from 'three';
import { makeRingHandle } from './gizmoLook.js';

export class DrawShapeAssistGizmo {
  constructor(scene, camera, renderer, container) {
    this.scene = scene;
    this.camera = camera;
    this.renderer = renderer;
    this.container = container || document.body;

    // State
    this.isActive = false;
    this.shapeType = null; // 'curve' | 'line' | 'circle'
    this.holdTimer = null;
    this.holdThresholdMs = 350;
    this.minStrokePoints = 6;

    // Stroke points
    this.rawPoints = []; // [{x, y, z, screenX, screenY}]
    this.p0 = new THREE.Vector3(); // Start
    this.p1 = new THREE.Vector3(); // End
    this.apex = new THREE.Vector3(); // Curve apex
    this.center = new THREE.Vector3(); // Circle center
    this.radius = 1.0;
    this.sagittaHeight = 0.0;
    this.chordNormal = new THREE.Vector3(0, 1, 0);

    // Three.js visual meshes
    this.strokeGroup = new THREE.Group();
    this.strokeGroup.name = 'DrawShapeAssistGroup';
    this.scene.add(this.strokeGroup);

    this.activeStrokeMesh = null;
    this.strokeWidth = 0.045;
    this.strokeColor = 0x111827; // Ink black

    // DOM Overlay Elements for Gizmo HUD
    this._createDOMOverlay();

    // Drawing plane (world XY by default); strokes are projected onto it
    this.drawPlane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);
    this.raycaster = new THREE.Raycaster();
    this.enabled = true;
    this._drawing = false;
    this._bindPointerEvents();

    // Callbacks
    this.onShapeSnapped = null;
    this.onShapeCommitted = null;
    this.onShapeCanceled = null;
  }

  _createDOMOverlay() {
    // White ring under the pen; its label names what the slide changes
    const handle = makeRingHandle({ label: 'Curvature' });
    this.hudElement = handle.el;
    this.hudElement.id = 'drawShapeAssistHud';
    this.hudElement.style.zIndex = '1000';
    this.hudElement.style.display = 'none';
    this.badgeLabel = handle.label;
    this.touchPuck = handle.ring;

    // Second small ring (no label) on the circle's center in Circle size mode
    this.centerPuck = makeRingHandle().el;
    this.centerPuck.id = 'circleCenterPuck';
    this.centerPuck.style.zIndex = '999';
    this.centerPuck.style.display = 'none';

    this.container.appendChild(this.hudElement);
    this.container.appendChild(this.centerPuck);
  }

  _worldFromClient(clientX, clientY) {
    const rect = this.renderer.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1
    );
    this.raycaster.setFromCamera(ndc, this.camera);
    const p = new THREE.Vector3();
    return this.raycaster.ray.intersectPlane(this.drawPlane, p) ? p : null;
  }

  _bindPointerEvents() {
    const el = this.renderer.domElement;
    this._onDown = (e) => {
      if (!this.enabled || (e.pointerType === 'mouse' && e.button !== 0)) return;
      const w = this._worldFromClient(e.clientX, e.clientY);
      if (!w) return;
      this._drawing = true;
      this._pointerId = e.pointerId;
      try { el.setPointerCapture(e.pointerId); } catch (_) {}
      this.startStroke(w, e.clientX, e.clientY);
    };
    this._onMove = (e) => {
      if (!this._drawing || e.pointerId !== this._pointerId) return;
      const w = this._worldFromClient(e.clientX, e.clientY);
      if (w) this.addPoint(w, e.clientX, e.clientY);
    };
    this._onUp = (e) => {
      if (!this._drawing || e.pointerId !== this._pointerId) return;
      this._drawing = false;
      this.finishStroke();
    };
    el.style.touchAction = 'none';
    el.addEventListener('pointerdown', this._onDown);
    el.addEventListener('pointermove', this._onMove);
    el.addEventListener('pointerup', this._onUp);
    el.addEventListener('pointercancel', this._onUp);
  }

  setEnabled(on) {
    this.enabled = on;
    if (!on && this._drawing) {
      this._drawing = false;
      this.cancelAssist();
    }
  }

  /**
   * Called when a pointer down begins a new drawing stroke.
   */
  startStroke(worldPt, screenX, screenY) {
    this.cancelAssist();
    this.rawPoints = [{ pt: worldPt.clone(), screenX, screenY, time: performance.now() }];

    // Prepare active stroke mesh
    const mat = new THREE.MeshBasicMaterial({
      color: this.strokeColor,
      side: THREE.DoubleSide
    });
    this.activeStrokeMesh = new THREE.Mesh(new THREE.BufferGeometry(), mat);
    this.strokeGroup.add(this.activeStrokeMesh);
  }

  /**
   * Called on pointer move while drawing.
   */
  addPoint(worldPt, screenX, screenY) {
    if (this.isActive) {
      // Already in assist mode -> user is sliding to adjust parameters!
      this.updateParameter(worldPt, screenX, screenY);
      return;
    }

    // Accumulate raw point
    const last = this.rawPoints[this.rawPoints.length - 1];
    if (!last || last.pt.distanceTo(worldPt) > 0.02) {
      this.rawPoints.push({ pt: worldPt.clone(), screenX, screenY, time: performance.now() });
      this._rebuildRawRibbonGeometry();

      // Reset hold timer on motion
      this._resetHoldTimer();
    }
  }

  _resetHoldTimer() {
    if (this.holdTimer) clearTimeout(this.holdTimer);

    if (this.rawPoints.length >= this.minStrokePoints) {
      const lastPt = this.rawPoints[this.rawPoints.length - 1];
      this.holdTimer = setTimeout(() => {
        this.triggerSnap(lastPt.screenX, lastPt.screenY);
      }, this.holdThresholdMs);
    }
  }

  /**
   * Evaluates the raw stroke geometry and snaps into Line, Arc, or Circle.
   */
  triggerSnap(screenX, screenY) {
    if (this.rawPoints.length < this.minStrokePoints) return;

    this.isActive = true;
    const n = this.rawPoints.length;
    this.p0.copy(this.rawPoints[0].pt);
    this.p1.copy(this.rawPoints[n - 1].pt);

    const startEndDist = this.p0.distanceTo(this.p1);

    // 1. Check for Circle/Loop (Start and End points meet)
    if (startEndDist < 0.35 && n > 12) {
      this.shapeType = 'circle';
      this._fitCircle();
    } else {
      // 2. Measure deviation from chord line (p0 -> p1)
      const chord = new THREE.Vector3().subVectors(this.p1, this.p0);
      const chordLen = chord.length();
      const chordDir = chord.clone().normalize();

      let maxDeviation = 0;
      let maxDevPt = this.p0.clone();
      let maxDevIndex = 0;

      for (let i = 1; i < n - 1; i++) {
        const v = new THREE.Vector3().subVectors(this.rawPoints[i].pt, this.p0);
        const proj = chordDir.clone().multiplyScalar(v.dot(chordDir));
        const perp = new THREE.Vector3().subVectors(v, proj);
        const dev = perp.length();
        if (dev > maxDeviation) {
          maxDeviation = dev;
          maxDevPt.copy(this.rawPoints[i].pt);
          maxDevIndex = i;
        }
      }

      const ratio = maxDeviation / Math.max(chordLen, 0.001);

      if (ratio < 0.07) {
        // Flat -> Snap to Straight Line
        this.shapeType = 'line';
        this._fitStraightLine();
      } else {
        // Curved -> Snap to Quadratic Arc
        this.shapeType = 'curve';
        this._fitCurve(maxDevPt);
      }
    }

    this._showHUD(screenX, screenY);

    if (this.onShapeSnapped) {
      this.onShapeSnapped(this.shapeType);
    }
  }

  _fitStraightLine() {
    this.badgeLabel.textContent = 'Endpoint';
    this._setArrowMode('horizontal');
    this._rebuildLineGeometry(this.p0, this.p1);
  }

  _fitCurve(apexPt) {
    this.badgeLabel.textContent = 'Curvature';
    this._setArrowMode('horizontal');

    // Midpoint of chord
    const mid = new THREE.Vector3().addVectors(this.p0, this.p1).multiplyScalar(0.5);
    // Chord vector and normal
    const chord = new THREE.Vector3().subVectors(this.p1, this.p0);
    const chordDir = chord.clone().normalize();

    // Normal vector pointing towards apex
    const v = new THREE.Vector3().subVectors(apexPt, mid);
    const proj = chordDir.clone().multiplyScalar(v.dot(chordDir));
    this.chordNormal.subVectors(v, proj).normalize();
    this.sagittaHeight = v.length();

    this.apex.copy(mid).add(this.chordNormal.clone().multiplyScalar(this.sagittaHeight));
    this._rebuildCurveGeometry(this.p0, this.apex, this.p1);
  }

  _fitCircle() {
    this.badgeLabel.textContent = 'Circle size';
    this._setArrowMode('diagonal');

    // Compute centroid as center
    this.center.set(0, 0, 0);
    this.rawPoints.forEach(p => this.center.add(p.pt));
    this.center.divideScalar(this.rawPoints.length);

    // Radius from center to current pointer tip
    this.radius = this.p1.distanceTo(this.center);
    this._rebuildCircleGeometry(this.center, this.radius);
  }

  _setArrowMode(mode) {
    // Circle size mode also marks the circle's center
    this.centerPuck.style.display = mode === 'horizontal' ? 'none' : 'flex';
  }

  _showHUD(screenX, screenY) {
    this.hudElement.style.display = 'flex';
    this.hudElement.style.left = `${screenX}px`;
    this.hudElement.style.top = `${screenY}px`;

    if (this.shapeType === 'circle') {
      // Position center puck
      const centerScreen = this._toScreenCoord(this.center);
      this.centerPuck.style.left = `${centerScreen.x}px`;
      this.centerPuck.style.top = `${centerScreen.y}px`;
    }
  }

  /**
   * Modulates parameters when user slides pointer after hold.
   */
  updateParameter(worldPt, screenX, screenY) {
    if (!this.isActive) return;

    this.hudElement.style.left = `${screenX}px`;
    this.hudElement.style.top = `${screenY}px`;

    if (this.shapeType === 'curve') {
      // Slide adjusts curvature sagitta
      const mid = new THREE.Vector3().addVectors(this.p0, this.p1).multiplyScalar(0.5);
      const chord = new THREE.Vector3().subVectors(this.p1, this.p0);
      const chordDir = chord.clone().normalize();

      const delta = new THREE.Vector3().subVectors(worldPt, mid);
      // Project delta along chordNormal
      const dist = delta.dot(this.chordNormal);
      this.sagittaHeight = dist;

      this.apex.copy(mid).add(this.chordNormal.clone().multiplyScalar(this.sagittaHeight));
      this._rebuildCurveGeometry(this.p0, this.apex, this.p1);
    } else if (this.shapeType === 'line') {
      // Slide adjusts endpoint with 15-deg magnetic snapping (in the drawing plane)
      const d = new THREE.Vector3().subVectors(worldPt, this.p0);
      const len = d.length();
      const step = Math.PI / 12;
      const ang = Math.atan2(d.y, d.x);
      const snapped = Math.round(ang / step) * step;
      if (Math.abs(ang - snapped) < 0.06 && len > 0) {
        d.set(Math.cos(snapped) * len, Math.sin(snapped) * len, d.z);
      }
      this.p1.copy(this.p0).add(d);
      this._rebuildLineGeometry(this.p0, this.p1);
    } else if (this.shapeType === 'circle') {
      // Slide adjusts radius
      this.radius = Math.max(0.08, this.center.distanceTo(worldPt));
      this._rebuildCircleGeometry(this.center, this.radius);

      const centerScreen = this._toScreenCoord(this.center);
      this.centerPuck.style.left = `${centerScreen.x}px`;
      this.centerPuck.style.top = `${centerScreen.y}px`;
    }
  }

  /**
   * Pointer released -> Finalize stroke into scene.
   */
  finishStroke() {
    if (this.holdTimer) {
      clearTimeout(this.holdTimer);
      this.holdTimer = null;
    }

    if (this.isActive) {
      // Finalized shape
      const committedMesh = this.activeStrokeMesh;
      const committedType = this.shapeType;
      this.activeStrokeMesh = null;
      this.cancelAssist();

      if (this.onShapeCommitted) {
        this.onShapeCommitted(committedType, committedMesh);
      }
      return committedMesh;
    }

    // Normal stroke completed without hold
    const committedMesh = this.activeStrokeMesh;
    this.activeStrokeMesh = null;
    this.rawPoints = [];
    return committedMesh;
  }

  cancelAssist() {
    this.isActive = false;
    this.shapeType = null;
    if (this.holdTimer) {
      clearTimeout(this.holdTimer);
      this.holdTimer = null;
    }
    this.hudElement.style.display = 'none';
    this.centerPuck.style.display = 'none';
  }

  // -------------------------------------------------------------
  // GEOMETRY GENERATORS (Extruded Camera-Facing 3D Ribbons)
  // -------------------------------------------------------------

  _rebuildRawRibbonGeometry() {
    if (this.rawPoints.length < 2 || !this.activeStrokeMesh) return;
    const pts = this.rawPoints.map(p => p.pt);
    this._setMeshRibbon(this.activeStrokeMesh, pts, this.strokeWidth);
  }

  _rebuildLineGeometry(p0, p1) {
    const pts = [p0, p1];
    this._setMeshRibbon(this.activeStrokeMesh, pts, this.strokeWidth);
  }

  _rebuildCurveGeometry(p0, apex, p1) {
    // Generate smooth quadratic Bezier curve samples
    const curve = new THREE.QuadraticBezierCurve3(p0, apex, p1);
    const pts = curve.getPoints(36);
    this._setMeshRibbon(this.activeStrokeMesh, pts, this.strokeWidth);
  }

  _rebuildCircleGeometry(center, radius) {
    const pts = [];
    const segments = 48;
    for (let i = 0; i <= segments; i++) {
      const theta = (i / segments) * Math.PI * 2;
      pts.push(new THREE.Vector3(
        center.x + Math.cos(theta) * radius,
        center.y + Math.sin(theta) * radius,
        center.z
      ));
    }
    this._setMeshRibbon(this.activeStrokeMesh, pts, this.strokeWidth);
  }

  _setMeshRibbon(mesh, points, width) {
    if (!mesh || points.length < 2) return;

    const vertices = [];
    const indices = [];

    for (let i = 0; i < points.length; i++) {
      const p = points[i];
      let tangent = new THREE.Vector3();
      if (i === 0) {
        tangent.subVectors(points[1], points[0]).normalize();
      } else if (i === points.length - 1) {
        tangent.subVectors(points[i], points[i - 1]).normalize();
      } else {
        tangent.subVectors(points[i + 1], points[i - 1]).normalize();
      }

      const toCam = this.camera.position.clone().sub(p).normalize();
      const side = new THREE.Vector3().crossVectors(tangent, toCam).normalize().multiplyScalar(width / 2);

      const vLeft = p.clone().add(side);
      const vRight = p.clone().sub(side);

      vertices.push(vLeft.x, vLeft.y, vLeft.z);
      vertices.push(vRight.x, vRight.y, vRight.z);

      if (i < points.length - 1) {
        const base = i * 2;
        indices.push(base, base + 1, base + 2);
        indices.push(base + 1, base + 3, base + 2);
      }
    }

    if (mesh.geometry) mesh.geometry.dispose();

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    mesh.geometry = geo;
  }

  _toScreenCoord(worldPos) {
    const v = worldPos.clone().project(this.camera);
    const rect = this.renderer.domElement.getBoundingClientRect();
    return {
      x: ((v.x + 1) * 0.5) * rect.width + rect.left,
      y: ((-v.y + 1) * 0.5) * rect.height + rect.top
    };
  }

  destroy() {
    const el = this.renderer.domElement;
    el.removeEventListener('pointerdown', this._onDown);
    el.removeEventListener('pointermove', this._onMove);
    el.removeEventListener('pointerup', this._onUp);
    el.removeEventListener('pointercancel', this._onUp);
    this.cancelAssist();
    if (this.hudElement && this.hudElement.parentNode) {
      this.hudElement.parentNode.removeChild(this.hudElement);
    }
    if (this.centerPuck && this.centerPuck.parentNode) {
      this.centerPuck.parentNode.removeChild(this.centerPuck);
    }
    if (this.strokeGroup && this.strokeGroup.parent) {
      this.strokeGroup.parent.remove(this.strokeGroup);
    }
  }
}
