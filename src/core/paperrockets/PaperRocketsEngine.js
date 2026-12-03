/**
 * @fileoverview PaperRocketsEngine.js
 * Unified 3D Vector Drawing Engine & Orchestrator for PaperRockets.
 * 
 * Integrates:
 * - GeometryEngine: Bishop-framed parametric ribbon extrusion & 6 brush profiles
 * - PaperRocketsRenderer: 6-pass WebGL2 MRT compositor with 70/30 cel-shading, screentones & bloom
 * - InputManager: 240Hz stylus pressure/tilt, virtual trackball orbit & gesture multiplexer
 * - PaperRocketsSerializer: Binary delta-compressed .rockets container export & import
 */

import * as THREE from 'three';
import { GeometryEngine, VectorStroke, BrushType } from './GeometryEngine.js';
import { PaperRocketsRenderer } from './PaperRocketsRenderer.js';
import { InputManager } from './InputManager.js';
import { exportPaperRocketsFile, parsePaperRocketsFile, StrokeFlags } from './PaperRocketsSerializer.js';

export class PaperRocketsEngine {
  /**
   * @param {HTMLCanvasElement} canvas
   * @param {Object} [options]
   */
  constructor(canvas, options = {}) {
    if (!canvas) throw new Error('PaperRocketsEngine requires a canvas element.');
    this.canvas = canvas;
    this.options = {
      backgroundColor: options.backgroundColor || 0x141418,
      groundGrid: options.groundGrid !== false,
      draftMSAA: options.draftMSAA ?? 4,
      presentationMSAA: options.presentationMSAA ?? 16,
      ...options
    };

    // 1. Scene & Camera Setup
    this.scene = new THREE.Scene();
    this.target = new THREE.Vector3(0, 0, 0);

    const aspect = (canvas.clientWidth || 1024) / (canvas.clientHeight || 768);
    this.camera = new THREE.PerspectiveCamera(45, aspect, 0.05, 500.0);
    this.camera.position.set(2.5, 2.0, 3.5);
    this.camera.lookAt(this.target);

    // 2. Lighting Setup for 70/30 Cel-Shading
    this.lightDirection = new THREE.Vector3(0.5, 0.8, 0.6).normalize();
    this.ambientLight = new THREE.AmbientLight(0xffffff, 0.4);
    this.scene.add(this.ambientLight);

    // 3. Ground Reference Grid
    this.gridHelper = null;
    if (this.options.groundGrid) {
      this._createGroundGrid();
    }

    // 4. Renderer Setup (6-pass MRT pipeline)
    this.renderer = new PaperRocketsRenderer(canvas, {
      width: canvas.clientWidth || 1024,
      height: canvas.clientHeight || 768,
      pixelRatio: Math.min(window.devicePixelRatio || 1, 2),
      backgroundColor: new THREE.Color(this.options.backgroundColor),
      draftMSAA: this.options.draftMSAA,
      presentationMSAA: this.options.presentationMSAA
    });

    // 5. Input Manager Setup
    this.input = new InputManager(canvas, this.camera, this.target, {
      renderer: this.renderer.renderer,
      allowMouseDraw: true
    });

    // 6. Drawing Tool State
    this.toolState = {
      mode: 'draw', // 'draw' | 'orbit'
      brushType: BrushType.POINTY,
      color: new THREE.Color(0x38bdf8),
      colorArray: [0.22, 0.74, 0.97, 1.0],
      baseRadius: 0.045,
      opacity: 1.0,
      materialType: 0, // 0: 70/30 Standard, 1: Marker, 2: Screentone, 3: Glow, 4: Shadow
      screentoneScale: 6.0,
      glowMultiplier: 3.5,
      shadowColor: new THREE.Color(0x1e293b),
      smoothingTension: 0.5,
      subdivisions: 6,
      drawingPlaneNormal: new THREE.Vector3(0, 0, 1),
      drawingPlanePoint: new THREE.Vector3(0, 0, 0)
    };

    // 7. Stroke Data Storage & Meshes
    this.strokes = []; // Array of { stroke: VectorStroke, mesh: THREE.Mesh, points: [] }
    this.undoStack = [];
    this.redoStack = [];

    // Live Stroke Building State
    this._activeStrokePoints = [];
    this._activeStrokeMesh = null;
    this._activeVectorStroke = null;

    // Raycast Plane for 3D Drawing
    this._drawingPlane = new THREE.Plane();
    this._raycaster = new THREE.Raycaster();
    this._hitPoint = new THREE.Vector3();

    // 8. Event Callbacks
    this._strokeChangeListeners = new Set();
    this._wireInputEvents();

    // 9. Animation & Render Loop
    this._isRunning = true;
    this._rafId = null;
    this._stats = { fps: 60, strokeCount: 0, vertexCount: 0, lastTime: performance.now(), frames: 0 };
    this._startLoop();

    // Handle Resize
    this._onResize = () => this._handleResize();
    window.addEventListener('resize', this._onResize);
    this._handleResize();
  }

  /* ==========================================================================
   * GROUND GRID
   * ========================================================================== */

  _createGroundGrid() {
    const size = 10;
    const divisions = 20;
    const grid = new THREE.GridHelper(size, divisions, 0x334155, 0x1e293b);
    grid.position.y = -0.001;
    grid.material = new THREE.RawShaderMaterial({
      glslVersion: THREE.GLSL3,
      vertexShader: `
        in vec3 position;
        uniform mat4 modelViewMatrix;
        uniform mat4 projectionMatrix;
        void main() {
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        precision highp float;
        layout(location = 0) out vec4 gColor;
        layout(location = 1) out vec4 gBloom;
        void main() {
          gColor = vec4(0.25, 0.3, 0.42, 0.6);
          gBloom = vec4(0.0);
        }
      `,
      transparent: true,
      depthWrite: false
    });
    this.scene.add(grid);
    this.gridHelper = grid;
  }

  /* ==========================================================================
   * INPUT WIRING
   * ========================================================================== */

  _wireInputEvents() {
    this.input.onStrokeStart((payload) => this._onInputStrokeStart(payload));
    this.input.onStrokeMove((payload) => this._onInputStrokeMove(payload));
    this.input.onStrokeEnd((payload) => this._onInputStrokeEnd(payload));
  }

  _updateDrawingPlane() {
    // Plane faces the camera and passes through pivot target
    const normal = new THREE.Vector3();
    this.camera.getWorldDirection(normal).negate();
    this._drawingPlane.setFromNormalAndCoplanarPoint(normal, this.target);
  }

  _projectScreenToDrawingPlane(ndcX, ndcY) {
    this._raycaster.setFromCamera(new THREE.Vector2(ndcX, ndcY), this.camera);
    if (this._raycaster.ray.intersectPlane(this._drawingPlane, this._hitPoint)) {
      return this._hitPoint.clone();
    }
    // Fallback: point along ray at target distance
    const dist = this.camera.position.distanceTo(this.target);
    return this._raycaster.ray.origin.clone().add(this._raycaster.ray.direction.clone().multiplyScalar(dist));
  }

  _onInputStrokeStart(payload) {
    if (this.toolState.mode === 'orbit' && payload.pointerType !== 'pen') {
      return;
    }

    this._updateDrawingPlane();
    const worldPos = this._projectScreenToDrawingPlane(payload.ndcX, payload.ndcY);

    const normal = new THREE.Vector3();
    this.camera.getWorldDirection(normal).negate();

    const pressure = payload.pressure || 0.5;
    const tilt = [payload.tiltX || 0, payload.tiltY || 0];

    const pt = {
      position: [worldPos.x, worldPos.y, worldPos.z],
      normal: [normal.x, normal.y, normal.z],
      pressure: pressure,
      tilt: tilt,
      color: [...this.toolState.colorArray]
    };

    this._activeStrokePoints = [pt];

    // Create live VectorStroke
    this._activeVectorStroke = new VectorStroke({
      brushType: this.toolState.brushType,
      baseRadius: this.toolState.baseRadius,
      points: this._activeStrokePoints,
      color: this.toolState.colorArray
    });

    // Create stroke material
    const material = PaperRocketsRenderer.createStrokeMaterial({
      color: this.toolState.color,
      opacity: this.toolState.opacity,
      lightDirection: this.lightDirection,
      shadowColor: this.toolState.shadowColor,
      brushMaterial: this.toolState.materialType,
      screentoneScale: this.toolState.screentoneScale,
      glowMultiplier: this.toolState.glowMultiplier
    });

    const geometry = new THREE.BufferGeometry();
    this._activeStrokeMesh = new THREE.Mesh(geometry, material);
    this._activeStrokeMesh.frustumCulled = false;
    this.scene.add(this._activeStrokeMesh);
  }

  _onInputStrokeMove(payload) {
    if (!this._activeVectorStroke || !this._activeStrokeMesh) return;

    const worldPos = this._projectScreenToDrawingPlane(payload.ndcX, payload.ndcY);
    const lastPt = this._activeStrokePoints[this._activeStrokePoints.length - 1];

    // Distance threshold to avoid zero-length segments
    const dx = worldPos.x - lastPt.position[0];
    const dy = worldPos.y - lastPt.position[1];
    const dz = worldPos.z - lastPt.position[2];
    if (dx * dx + dy * dy + dz * dz < 0.00002) return;

    const normal = new THREE.Vector3();
    this.camera.getWorldDirection(normal).negate();

    const pressure = payload.pressure || 0.5;
    const tilt = [payload.tiltX || 0, payload.tiltY || 0];

    this._activeStrokePoints.push({
      position: [worldPos.x, worldPos.y, worldPos.z],
      normal: [normal.x, normal.y, normal.z],
      pressure: pressure,
      tilt: tilt,
      color: [...this.toolState.colorArray]
    });

    // Smooth points when >= 4 points
    let pointsToExtrude = this._activeStrokePoints;
    if (this._activeStrokePoints.length >= 4) {
      pointsToExtrude = GeometryEngine.smoothPoints(
        this._activeStrokePoints,
        this.toolState.smoothingTension,
        this.toolState.subdivisions
      );
    }

    this._activeVectorStroke.points = pointsToExtrude;

    // Generate mesh buffers
    const strokeMesh = GeometryEngine.generateStrokeMesh(this._activeVectorStroke);
    this._updateBufferGeometry(this._activeStrokeMesh.geometry, strokeMesh);
  }

  _onInputStrokeEnd(payload) {
    if (!this._activeVectorStroke || !this._activeStrokeMesh) return;

    if (this._activeStrokePoints.length < 2) {
      // Discard accidental clicks / zero length
      this.scene.remove(this._activeStrokeMesh);
      if (this._activeStrokeMesh.geometry) this._activeStrokeMesh.geometry.dispose();
      this._activeStrokePoints = [];
      this._activeStrokeMesh = null;
      this._activeVectorStroke = null;
      return;
    }

    // Final smooth
    const finalPoints = this._activeStrokePoints.length >= 4
      ? GeometryEngine.smoothPoints(this._activeStrokePoints, this.toolState.smoothingTension, this.toolState.subdivisions)
      : this._activeStrokePoints;

    this._activeVectorStroke.points = finalPoints;
    const strokeMesh = GeometryEngine.generateStrokeMesh(this._activeVectorStroke);
    this._updateBufferGeometry(this._activeStrokeMesh.geometry, strokeMesh);

    // Compute bounding box
    const bounds = GeometryEngine.computeBounds(this._activeVectorStroke);

    const record = {
      stroke: this._activeVectorStroke,
      mesh: this._activeStrokeMesh,
      rawPoints: [...this._activeStrokePoints],
      smoothedPoints: finalPoints,
      bounds: bounds,
      toolState: { ...this.toolState }
    };

    this.strokes.push(record);
    this.undoStack.push({ type: 'add', record });
    this.redoStack = [];

    this._activeStrokePoints = [];
    this._activeStrokeMesh = null;
    this._activeVectorStroke = null;

    this._notifyChange();
  }

  _updateBufferGeometry(geometry, strokeMesh) {
    geometry.setAttribute('position', new THREE.BufferAttribute(strokeMesh.positions, 3));
    geometry.setAttribute('normal', new THREE.BufferAttribute(strokeMesh.normals, 3));
    geometry.setAttribute('uv', new THREE.BufferAttribute(strokeMesh.uvs, 2));
    geometry.setAttribute('color', new THREE.BufferAttribute(strokeMesh.colors, 4));
    geometry.setIndex(new THREE.BufferAttribute(strokeMesh.indices, 1));
    geometry.computeBoundingSphere();
    geometry.attributes.position.needsUpdate = true;
    geometry.attributes.normal.needsUpdate = true;
    geometry.attributes.uv.needsUpdate = true;
    geometry.attributes.color.needsUpdate = true;
  }

  /* ==========================================================================
   * PUBLIC ENGINE API
   * ========================================================================== */

  addStroke(points, options = {}) {
    if (!points || points.length < 2) return null;

    const brushType = options.brushType || this.toolState.brushType;
    const baseRadius = options.baseRadius || this.toolState.baseRadius;
    const color = options.color || this.toolState.color;
    const colorArray = options.colorArray || this.toolState.colorArray;
    const materialType = options.materialType !== undefined ? options.materialType : this.toolState.materialType;

    const vStroke = new VectorStroke({
      brushType: brushType,
      baseRadius: baseRadius,
      points: points,
      color: colorArray
    });

    const strokeMesh = GeometryEngine.generateStrokeMesh(vStroke);
    const bounds = GeometryEngine.computeBounds(vStroke);

    const material = PaperRocketsRenderer.createStrokeMaterial({
      color: color,
      opacity: options.opacity || 1.0,
      lightDirection: this.lightDirection,
      shadowColor: this.toolState.shadowColor,
      brushMaterial: materialType,
      screentoneScale: this.toolState.screentoneScale,
      glowMultiplier: this.toolState.glowMultiplier
    });

    const geometry = new THREE.BufferGeometry();
    this._updateBufferGeometry(geometry, strokeMesh);

    const mesh = new THREE.Mesh(geometry, material);
    mesh.frustumCulled = false;
    this.scene.add(mesh);

    const record = {
      stroke: vStroke,
      mesh: mesh,
      rawPoints: points,
      smoothedPoints: points,
      bounds: bounds,
      toolState: { ...this.toolState }
    };

    this.strokes.push(record);
    this.undoStack.push({ type: 'add', record });
    this._notifyChange();

    return record;
  }

  addDemoArtwork() {
    const pts = [];
    const count = 48;
    for (let i = 0; i <= count; i++) {
      const t = (i / count) * Math.PI * 2.0;
      const r = 0.9 + 0.25 * Math.cos(t * 3.0);
      pts.push({
        position: [Math.cos(t) * r, Math.sin(t * 2.0) * 0.35, Math.sin(t) * r],
        normal: [0, 1, 0],
        pressure: 0.35 + 0.55 * Math.sin((i / count) * Math.PI),
        tilt: [0.1 * Math.cos(t), 0.1 * Math.sin(t)],
        color: [0.22, 0.74, 0.97, 1.0]
      });
    }

    const smoothed = GeometryEngine.smoothPoints(pts, 0.5, 6);
    return this.addStroke(smoothed, {
      brushType: BrushType.RIBBON,
      baseRadius: 0.055,
      color: new THREE.Color(0x38bdf8),
      colorArray: [0.22, 0.74, 0.97, 1.0],
      materialType: 0
    });
  }

  setMode(mode) {
    this.toolState.mode = mode === 'orbit' ? 'orbit' : 'draw';
    this.input.config.allowMouseDraw = this.toolState.mode === 'draw';
    this.input.config.allowTouchDraw = this.toolState.mode === 'draw';
  }

  setBrushType(type) {
    if (BrushType[type]) {
      this.toolState.brushType = BrushType[type];
    }
  }

  setColor(hexColor) {
    const col = new THREE.Color(hexColor);
    this.toolState.color = col;
    this.toolState.colorArray = [col.r, col.g, col.b, this.toolState.opacity];
  }

  setBaseRadius(radius) {
    this.toolState.baseRadius = Math.max(0.005, Math.min(1.0, radius));
  }

  setOpacity(opacity) {
    this.toolState.opacity = Math.max(0.05, Math.min(1.0, opacity));
    this.toolState.colorArray[3] = this.toolState.opacity;
  }

  setMaterialMode(materialType) {
    // 0: Standard 70/30, 1: Marker, 2: Screentone, 3: Glow
    this.toolState.materialType = materialType;
  }

  setScreentoneScale(scale) {
    this.toolState.screentoneScale = Math.max(1.0, Math.min(50.0, scale));
  }

  setPresentationMode(enabled) {
    if (enabled) {
      this.renderer.setPresentationMode();
    } else {
      this.renderer.setDraftMode();
    }
  }

  undo() {
    if (this.undoStack.length === 0) return;
    const action = this.undoStack.pop();
    if (action.type === 'add') {
      const idx = this.strokes.indexOf(action.record);
      if (idx !== -1) {
        this.strokes.splice(idx, 1);
        this.scene.remove(action.record.mesh);
        this.redoStack.push(action);
        this._notifyChange();
      }
    }
  }

  redo() {
    if (this.redoStack.length === 0) return;
    const action = this.redoStack.pop();
    if (action.type === 'add') {
      this.strokes.push(action.record);
      this.scene.add(action.record.mesh);
      this.undoStack.push(action);
      this._notifyChange();
    }
  }

  clear() {
    if (this.strokes.length === 0) return;
    for (const record of this.strokes) {
      this.scene.remove(record.mesh);
      if (record.mesh.geometry) record.mesh.geometry.dispose();
      if (record.mesh.material) record.mesh.material.dispose();
    }
    this.strokes = [];
    this.undoStack = [];
    this.redoStack = [];
    this._notifyChange();
  }

  snapView(direction) {
    // 'front' | 'back' | 'top' | 'bottom' | 'right' | 'left'
    this.input.snapToCardinalView(direction, 400);
  }

  resetView() {
    this.target.set(0, 0, 0);
    this.camera.position.set(2.5, 2.0, 3.5);
    this.camera.lookAt(this.target);
    this.input.target.copy(this.target);
    this.input.orbitSphere.center.copy(this.target);
    this.input.orbitSphere.radius = this.camera.position.distanceTo(this.target) * 0.85;
  }

  frameView() {
    if (this.strokes.length === 0) {
      this.resetView();
      return;
    }

    let minX = Infinity, minY = Infinity, minZ = Infinity;
    let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;

    for (const s of this.strokes) {
      const b = s.bounds;
      if (!b) continue;
      minX = Math.min(minX, b.min[0]);
      minY = Math.min(minY, b.min[1]);
      minZ = Math.min(minZ, b.min[2]);
      maxX = Math.max(maxX, b.max[0]);
      maxY = Math.max(maxY, b.max[1]);
      maxZ = Math.max(maxZ, b.max[2]);
    }

    const center = new THREE.Vector3((minX + maxX) * 0.5, (minY + maxY) * 0.5, (minZ + maxZ) * 0.5);
    const size = Math.max(maxX - minX, maxY - minY, maxZ - minZ, 0.5);

    this.target.copy(center);
    this.input.target.copy(center);

    const dir = this.camera.position.clone().sub(this.target).normalize();
    this.camera.position.copy(center).add(dir.multiplyScalar(size * 2.0));
    this.camera.lookAt(this.target);

    this.input.orbitSphere.center.copy(this.target);
    this.input.orbitSphere.radius = this.camera.position.distanceTo(this.target) * 0.85;
  }

  /* ==========================================================================
   * FILE EXPORT & IMPORT (.rockets)
   * ========================================================================== */

  exportFile(title = 'PaperRockets Artwork') {
    const rawStrokes = this.strokes.map((s) => ({
      brushType: s.stroke.brushType,
      baseRadius: s.stroke.baseRadius,
      points: s.rawPoints.map((p) => ({
        position: p.position,
        normal: p.normal,
        pressure: p.pressure,
        tilt: p.tilt,
        color: p.color
      }))
    }));

    return exportPaperRocketsFile({
      title: title,
      strokes: rawStrokes
    });
  }

  loadFile(arrayBuffer) {
    const parsed = parsePaperRocketsFile(arrayBuffer);
    this.clear();

    if (parsed.strokes && parsed.strokes.length > 0) {
      for (const raw of parsed.strokes) {
        const vStroke = new VectorStroke({
          brushType: raw.brushType || BrushType.POINTY,
          baseRadius: raw.baseRadius || 0.04,
          points: raw.points
        });

        const strokeMesh = GeometryEngine.generateStrokeMesh(vStroke);
        const bounds = GeometryEngine.computeBounds(vStroke);

        const material = PaperRocketsRenderer.createStrokeMaterial({
          color: new THREE.Color(raw.color ? raw.color[0] : 0x38bdf8),
          opacity: 1.0,
          lightDirection: this.lightDirection,
          brushMaterial: 0
        });

        const geometry = new THREE.BufferGeometry();
        this._updateBufferGeometry(geometry, strokeMesh);

        const mesh = new THREE.Mesh(geometry, material);
        mesh.frustumCulled = false;
        this.scene.add(mesh);

        this.strokes.push({
          stroke: vStroke,
          mesh: mesh,
          rawPoints: raw.points,
          smoothedPoints: raw.points,
          bounds: bounds
        });
      }

      this._notifyChange();
      this.frameView();
    }

    return parsed;
  }

  /* ==========================================================================
   * INTERNAL ENGINE LOOP & RESIZE
   * ========================================================================== */

  _startLoop() {
    const loop = (timestamp) => {
      if (!this._isRunning) return;

      // Render 3D Scene through PaperRocketsRenderer
      this.renderer.render(this.scene, this.camera);

      // FPS and stats tracking
      this._stats.frames++;
      if (timestamp - this._stats.lastTime >= 1000) {
        this._stats.fps = this._stats.frames;
        this._stats.frames = 0;
        this._stats.lastTime = timestamp;
        this._notifyChange();
      }
      this._stats.strokeCount = this.strokes.length;

      this._rafId = requestAnimationFrame(loop);
    };

    this._rafId = requestAnimationFrame(loop);
  }

  _handleResize() {
    const parent = this.canvas.parentElement;
    const w = parent ? parent.clientWidth : (this.canvas.clientWidth || window.innerWidth || 1024);
    const h = parent ? parent.clientHeight : (this.canvas.clientHeight || window.innerHeight || 768);
    if (w > 0 && h > 0) {
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
      this.renderer.resize(w, h);
    }
  }

  _notifyChange() {
    let vertCount = 0;
    for (const s of this.strokes) {
      if (s.stroke && s.stroke.points) vertCount += s.stroke.points.length * 4;
    }
    this._stats.vertexCount = vertCount;

    for (const listener of this._strokeChangeListeners) {
      listener({
        strokeCount: this.strokes.length,
        vertexCount: vertCount,
        fps: this._stats.fps
      });
    }
  }

  onStatsChange(callback) {
    if (typeof callback === 'function') this._strokeChangeListeners.add(callback);
    return () => this._strokeChangeListeners.delete(callback);
  }

  destroy() {
    this._isRunning = false;
    if (this._rafId) cancelAnimationFrame(this._rafId);
    window.removeEventListener('resize', this._onResize);
    this.clear();
    this.input.destroy();
    this.renderer.dispose();
  }
}
