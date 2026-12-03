/**
 * InputManager.js
 * Production 3D Navigation, Multi-Touch Gesture Multiplexer, and High-Frequency Stylus Engine
 * Engineered for Three.js / WebGL2 workflows (PaperRockets 3D architecture)
 */

import * as THREE from 'three';

const CARDINAL_AXES = [
  { name: '+X (Right)', dir: new THREE.Vector3(1, 0, 0), defaultUp: new THREE.Vector3(0, 1, 0) },
  { name: '-X (Left)', dir: new THREE.Vector3(-1, 0, 0), defaultUp: new THREE.Vector3(0, 1, 0) },
  { name: '+Y (Top)', dir: new THREE.Vector3(0, 1, 0), defaultUp: new THREE.Vector3(0, 0, -1) },
  { name: '-Y (Bottom)', dir: new THREE.Vector3(0, -1, 0), defaultUp: new THREE.Vector3(0, 0, 1) },
  { name: '+Z (Front)', dir: new THREE.Vector3(0, 0, 1), defaultUp: new THREE.Vector3(0, 1, 0) },
  { name: '-Z (Back)', dir: new THREE.Vector3(0, 0, -1), defaultUp: new THREE.Vector3(0, 1, 0) },
];

const ORTHOGONAL_UPS = [
  new THREE.Vector3(0, 1, 0),
  new THREE.Vector3(0, -1, 0),
  new THREE.Vector3(1, 0, 0),
  new THREE.Vector3(-1, 0, 0),
  new THREE.Vector3(0, 0, 1),
  new THREE.Vector3(0, 0, -1),
];

export class InputManager {
  /**
   * @param {HTMLCanvasElement} canvas - Target WebGL canvas element
   * @param {THREE.PerspectiveCamera | THREE.OrthographicCamera} camera - Active Three.js camera
   * @param {THREE.Vector3} [target=new THREE.Vector3()] - 3D look-at pivot target
   * @param {Object} [options={}] - Optional configuration & WebGLRenderer reference
   */
  constructor(canvas, camera, target = new THREE.Vector3(), options = {}) {
    if (!canvas || !camera) {
      throw new Error('InputManager requires both a valid HTMLCanvasElement and a THREE.Camera.');
    }

    this.canvas = canvas;
    this.camera = camera;
    this.target = target.clone();
    this.renderer = options.renderer || null;

    // Configuration
    this.config = {
      minFov: 15,
      maxFov: 110,
      minDistance: 0.1,
      maxDistance: 1000,
      orbitSphereScale: 0.85,
      zoomSensitivity: 0.0015,
      fovSensitivity: 0.15,
      doubleTapDelayMs: 280,
      doubleTapSlopPx: 24,
      barrelAction: options.barrelAction || 'eraser', // 'eraser' | 'eyedropper'
      allowMouseDraw: options.allowMouseDraw !== undefined ? Boolean(options.allowMouseDraw) : true,
      allowTouchDraw: options.allowTouchDraw !== undefined ? Boolean(options.allowTouchDraw) : true,
    };

    // Callbacks
    this._strokeStartCallbacks = new Set();
    this._strokeMoveCallbacks = new Set();
    this._strokeEndCallbacks = new Set();
    this._cameraChangeCallbacks = new Set();

    // Raycaster & High-DPI Stroke Picking Setup
    this.raycaster = new THREE.Raycaster();
    this._updateRaycasterDPI();

    // Virtual Orbit Sphere
    const initialDistance = Math.max(
      this.camera.position.distanceTo(this.target),
      this.config.minDistance
    );
    this.orbitSphere = new THREE.Sphere(
      this.target.clone(),
      initialDistance * this.config.orbitSphereScale
    );

    // Projection State (Perspective <-> Orthographic)
    this.isOrthographic = Boolean(this.camera.isOrthographicCamera);
    this._fov = this.camera.isPerspectiveCamera ? this.camera.fov : 50;

    // Active Pointers & Gesture State
    this._touchPointers = new Map(); // pointerId -> { x, y, startX, startY, time }
    this._activeStylusId = null;
    this._isDrawing = false;
    this._activeStrokeTool = 'pen'; // 'pen' | 'eraser' | 'eyedropper'

    // Mouse / Trackball State
    this._mouseState = {
      active: false,
      button: -1,
      prevX: 0,
      prevY: 0,
      lastClickTime: 0,
      lastClickButton: -1,
      lastClickX: 0,
      lastClickY: 0,
    };

    // Multi-Touch Gesture State
    this._gestureState = {
      mode: 'none', // 'none' | 'orbit' | 'pan-pinch' | 'fov'
      prevCentroid: new THREE.Vector2(),
      prevSpread: 0,
      maxTouchCountInGesture: 0,
      gestureStartTime: 0,
      movedBeyondSlop: false,
      lastTapTimeByFingers: { 1: 0, 3: 0 },
      lastTapCentroid: new THREE.Vector2(),
    };

    // Reusable Scratch Math Objects (Zero-GC Hot Path)
    this._ndc = new THREE.Vector2();
    this._orbitStartVec = new THREE.Vector3();
    this._orbitCurrVec = new THREE.Vector3();
    this._orbitQuat = new THREE.Quaternion();
    this._scratchVecA = new THREE.Vector3();
    this._scratchVecB = new THREE.Vector3();
    this._scratchRight = new THREE.Vector3();
    this._scratchUp = new THREE.Vector3();

    // Cardinal Snap Animation Handle
    this._snapRafId = null;

    // Hardware & Environment Setup
    this._abortController = new AbortController();
    this._enforceEdgeNavigationProtection();
    this._configureWideGamutDisplayP3();
    this._bindEvents();
  }

  /* ==========================================================================
   * PUBLIC API
   * ========================================================================== */

  onStrokeStart(callback) {
    if (typeof callback === 'function') this._strokeStartCallbacks.add(callback);
    return () => this._strokeStartCallbacks.delete(callback);
  }

  onStrokeMove(callback) {
    if (typeof callback === 'function') this._strokeMoveCallbacks.add(callback);
    return () => this._strokeMoveCallbacks.delete(callback);
  }

  onStrokeEnd(callback) {
    if (typeof callback === 'function') this._strokeEndCallbacks.add(callback);
    return () => this._strokeEndCallbacks.delete(callback);
  }

  onCameraChange(callback) {
    if (typeof callback === 'function') this._cameraChangeCallbacks.add(callback);
    return () => this._cameraChangeCallbacks.delete(callback);
  }

  /**
   * High-DPI Stroke Raycast Helper
   * Scales Line2 picking tolerance dynamically with current devicePixelRatio.
   * @param {number} clientX - Screen X coordinate
   * @param {number} clientY - Screen Y coordinate
   * @param {THREE.Object3D[]} strokeObjects - Array of Line2 / Mesh objects
   * @returns {THREE.Intersection[]}
   */
  pickStrokes(clientX, clientY, strokeObjects) {
    this._updateRaycasterDPI();
    this._clientToNDC(clientX, clientY, this._ndc);
    this.raycaster.setFromCamera(this._ndc, this.camera);
    return this.raycaster.intersectObjects(strokeObjects, true);
  }

  /**
   * "Perfect View" Cardinal Snap
   * Identifies the closest canonical axis (+X, -X, +Y, -Y, +Z, -Z) and
   * interpolates camera position and orientation over 15 frames using smoothstep easing.
   */
  animateToPerfectView() {
    this._cancelSnapAnimation();

    const offset = this._scratchVecA.subVectors(this.camera.position, this.target);
    const distance = Math.max(offset.length(), this.config.minDistance);
    const currentDir = offset.clone().normalize();

    // 1. Find closest cardinal direction
    let bestAxis = CARDINAL_AXES[4]; // Default +Z
    let maxDot = -Infinity;

    for (let i = 0; i < CARDINAL_AXES.length; i++) {
      const axis = CARDINAL_AXES[i];
      const dot = currentDir.dot(axis.dir);
      if (dot > maxDot) {
        maxDot = dot;
        bestAxis = axis;
      }
    }

    // 2. Determine optimal canonical up vector (prevents unwanted roll on +Y/-Y poles)
    const currentUp = this.camera.up.clone().normalize();
    let targetUp = bestAxis.defaultUp.clone();

    if (Math.abs(bestAxis.dir.y) > 0.9) {
      let bestUpDot = -Infinity;
      for (let i = 0; i < ORTHOGONAL_UPS.length; i++) {
        const candidateUp = ORTHOGONAL_UPS[i];
        if (Math.abs(candidateUp.dot(bestAxis.dir)) < 0.01) {
          const d = currentUp.dot(candidateUp);
          if (d > bestUpDot) {
            bestUpDot = d;
            targetUp.copy(candidateUp);
          }
        }
      }
    }

    // 3. Compute start and target transforms
    const startDir = currentDir.clone();
    const endDir = bestAxis.dir.clone();
    const startQuat = this.camera.quaternion.clone();

    const lookMatrix = new THREE.Matrix4().lookAt(
      endDir.clone().multiplyScalar(distance).add(this.target),
      this.target,
      targetUp
    );
    const endQuat = new THREE.Quaternion().setFromRotationMatrix(lookMatrix);

    const totalFrames = 15;
    let currentFrame = 0;

    const step = () => {
      currentFrame++;
      const t = Math.min(currentFrame / totalFrames, 1.0);
      // Smoothstep easing: 3t^2 - 2t^3
      const smoothT = t * t * (3.0 - 2.0 * t);

      // Slerp orientation quaternion
      this.camera.quaternion.slerpQuaternions(startQuat, endQuat, smoothT);

      // Rotate position along geodesic arc around target
      const interpDir = new THREE.Vector3()
        .lerpVectors(startDir, endDir, smoothT)
        .normalize();

      this.camera.position.copy(this.target).addScaledVector(interpDir, distance);
      this.camera.up.set(0, 1, 0).applyQuaternion(this.camera.quaternion);
      this.camera.updateMatrixWorld();

      this._syncOrbitSphere();
      this._emitCameraChange({ type: 'cardinal-snap', axis: bestAxis.name, progress: t });

      if (currentFrame < totalFrames) {
        this._snapRafId = requestAnimationFrame(step);
      } else {
        this.camera.up.copy(targetUp);
        this.camera.lookAt(this.target);
        this.camera.updateMatrixWorld();
        this._snapRafId = null;
      }
    };

    this._snapRafId = requestAnimationFrame(step);
  }

  /**
   * Cleans up all DOM listeners, animation frames, and CSS overrides.
   */
  dispose() {
    this._cancelSnapAnimation();
    this._abortController.abort();

    this._touchPointers.clear();
    this._strokeStartCallbacks.clear();
    this._strokeMoveCallbacks.clear();
    this._strokeEndCallbacks.clear();
    this._cameraChangeCallbacks.clear();

    if (this._prevCanvasStyle) {
      Object.assign(this.canvas.style, this._prevCanvasStyle);
    }
    if (this.canvas.parentElement && this._prevParentStyle) {
      Object.assign(this.canvas.parentElement.style, this._prevParentStyle);
    }
  }

  /* ==========================================================================
   * 1. VIRTUAL ORBIT SPHERE RAYCASTING
   * ========================================================================== */

  _syncOrbitSphere() {
    this.orbitSphere.center.copy(this.target);
    const dist = Math.max(
      this.camera.position.distanceTo(this.target),
      this.config.minDistance
    );
    this.orbitSphere.radius = dist * this.config.orbitSphereScale;
  }

  /**
   * Projects screen coordinates (clientX, clientY) onto the virtual 3D sphere centered at target.
   * Includes tangent-rim fallback so dragging outside the sphere silhouette remains continuous.
   */
  _projectOnVirtualSphere(clientX, clientY, outUnitVector) {
    this._syncOrbitSphere();
    this._clientToNDC(clientX, clientY, this._ndc);
    this.raycaster.setFromCamera(this._ndc, this.camera);

    const ray = this.raycaster.ray;
    const hit = this._scratchVecA;
    const intersected = ray.intersectSphere(this.orbitSphere, hit);

    if (intersected) {
      outUnitVector.subVectors(hit, this.orbitSphere.center).normalize();
    } else {
      // Fallback: project onto closest point on ray, then normalize onto sphere surface
      ray.closestPointToPoint(this.orbitSphere.center, hit);
      outUnitVector.subVectors(hit, this.orbitSphere.center).normalize();
    }

    return outUnitVector;
  }

  _beginTrackballOrbit(clientX, clientY) {
    this._cancelSnapAnimation();
    this._projectOnVirtualSphere(clientX, clientY, this._orbitStartVec);
  }

  _updateTrackballOrbit(clientX, clientY) {
    this._projectOnVirtualSphere(clientX, clientY, this._orbitCurrVec);

    // Calculate quaternion rotation from current hit to start hit so camera orbits naturally
    this._orbitQuat.setFromUnitVectors(this._orbitCurrVec, this._orbitStartVec);

    // Rotate camera offset vector and up vector by the quaternion
    const offset = this._scratchVecB.subVectors(this.camera.position, this.target);
    offset.applyQuaternion(this._orbitQuat);
    this.camera.up.applyQuaternion(this._orbitQuat).normalize();

    this.camera.position.copy(this.target).add(offset);
    this.camera.lookAt(this.target);
    this.camera.updateMatrixWorld();

    // Re-sample start vector under updated camera to guarantee zero drift
    this._projectOnVirtualSphere(clientX, clientY, this._orbitStartVec);
    this._emitCameraChange({ type: 'orbit' });
  }

  /* ==========================================================================
   * 2. HIGH-DPI STROKE PICKING & camera TRANSFORMS
   * ========================================================================== */

  _updateRaycasterDPI() {
    const dpr = (typeof window !== 'undefined' && window.devicePixelRatio) || 1.0;
    this.raycaster.params.Line2 = { threshold: 5.0 * dpr };
    this.raycaster.params.Mesh = { threshold: 0.075 };
  }

  _panCamera(deltaPixelsX, deltaPixelsY) {
    this._cancelSnapAnimation();
    const rect = this.canvas.getBoundingClientRect();
    if (rect.height === 0) return;

    const distance = this.camera.position.distanceTo(this.target);
    let worldUnitsPerPixel;

    if (this.isOrthographic) {
      worldUnitsPerPixel = (this.camera.top - this.camera.bottom) / (this.camera.zoom * rect.height);
    } else {
      const vFovRad = THREE.MathUtils.degToRad(this._fov);
      const frustumHeight = 2.0 * distance * Math.tan(vFovRad * 0.5);
      worldUnitsPerPixel = frustumHeight / rect.height;
    }

    this._scratchRight.setFromMatrixColumn(this.camera.matrixWorld, 0).normalize();
    this._scratchUp.setFromMatrixColumn(this.camera.matrixWorld, 1).normalize();

    const panOffset = this._scratchVecA
      .copy(this._scratchRight)
      .multiplyScalar(-deltaPixelsX * worldUnitsPerPixel)
      .addScaledVector(this._scratchUp, deltaPixelsY * worldUnitsPerPixel);

    this.camera.position.add(panOffset);
    this.target.add(panOffset);
    this.camera.updateMatrixWorld();
    this._syncOrbitSphere();

    this._emitCameraChange({ type: 'pan' });
  }

  _dollyZoom(scaleFactor) {
    this._cancelSnapAnimation();
    const offset = this._scratchVecA.subVectors(this.camera.position, this.target);
    const currentDist = offset.length();
    const nextDist = THREE.MathUtils.clamp(
      currentDist * scaleFactor,
      this.config.minDistance,
      this.config.maxDistance
    );

    offset.normalize().multiplyScalar(nextDist);
    this.camera.position.copy(this.target).add(offset);
    this.camera.updateMatrixWorld();

    if (this.isOrthographic) {
      this._syncOrthographicFrustum(nextDist);
    }

    this._syncOrbitSphere();
    this._emitCameraChange({ type: 'zoom', distance: nextDist });
  }

  _adjustFov(deltaDegrees) {
    this._cancelSnapAnimation();
    this._fov = THREE.MathUtils.clamp(
      this._fov + deltaDegrees,
      this.config.minFov,
      this.config.maxFov
    );

    if (!this.isOrthographic) {
      this.camera.fov = this._fov;
      this.camera.updateProjectionMatrix();
    } else {
      const dist = this.camera.position.distanceTo(this.target);
      this._syncOrthographicFrustum(dist);
    }

    this._emitCameraChange({ type: 'fov', fov: this._fov });
  }

  /**
   * Seamlessly toggles between Perspective and Orthographic projection
   * while matching the frustum cross-section at the current target distance.
   */
  toggleProjectionMode() {
    this._cancelSnapAnimation();
    const rect = this.canvas.getBoundingClientRect();
    const aspect = rect.width / Math.max(rect.height, 1);
    const distance = Math.max(this.camera.position.distanceTo(this.target), this.config.minDistance);

    this.isOrthographic = !this.isOrthographic;

    if (this.isOrthographic) {
      this.camera.isPerspectiveCamera = false;
      this.camera.isOrthographicCamera = true;
      this._syncOrthographicFrustum(distance, aspect);
    } else {
      this.camera.isOrthographicCamera = false;
      this.camera.isPerspectiveCamera = true;
      this.camera.fov = this._fov;
      this.camera.aspect = aspect;
      this.camera.projectionMatrix.makePerspective(
        -distance * Math.tan(THREE.MathUtils.degToRad(this._fov * 0.5)) * aspect,
        distance * Math.tan(THREE.MathUtils.degToRad(this._fov * 0.5)) * aspect,
        distance * Math.tan(THREE.MathUtils.degToRad(this._fov * 0.5)),
        -distance * Math.tan(THREE.MathUtils.degToRad(this._fov * 0.5)),
        this.camera.near,
        this.camera.far
      );
      this.camera.projectionMatrixInverse.copy(this.camera.projectionMatrix).invert();
    }

    this._emitCameraChange({
      type: 'projection-toggle',
      projection: this.isOrthographic ? 'orthographic' : 'perspective',
    });
  }

  _syncOrthographicFrustum(distance, explicitAspect = null) {
    const rect = this.canvas.getBoundingClientRect();
    const aspect = explicitAspect || rect.width / Math.max(rect.height, 1);
    const halfHeight = distance * Math.tan(THREE.MathUtils.degToRad(this._fov * 0.5));
    const halfWidth = halfHeight * aspect;

    this.camera.left = -halfWidth;
    this.camera.right = halfWidth;
    this.camera.top = halfHeight;
    this.camera.bottom = -halfHeight;
    this.camera.zoom = 1.0;

    this.camera.projectionMatrix.makeOrthographic(
      this.camera.left,
      this.camera.right,
      this.camera.top,
      this.camera.bottom,
      this.camera.near,
      this.camera.far
    );
    this.camera.projectionMatrixInverse.copy(this.camera.projectionMatrix).invert();
  }

  /* ==========================================================================
   * 3. GESTURE MULTIPLEXER & 4. S-PEN / APPLE PENCIL INTEGRATION
   * ========================================================================== */

  _bindEvents() {
    const signal = this._abortController.signal;
    const opts = { passive: false, signal };

    this.canvas.addEventListener('pointerdown', (e) => this._onPointerDown(e), opts);
    this.canvas.addEventListener('pointermove', (e) => this._onPointerMove(e), opts);
    this.canvas.addEventListener('pointerup', (e) => this._onPointerUp(e), opts);
    this.canvas.addEventListener('pointercancel', (e) => this._onPointerCancel(e), opts);
    this.canvas.addEventListener('wheel', (e) => this._onWheel(e), opts);
    this.canvas.addEventListener('contextmenu', (e) => e.preventDefault(), opts);

    if (typeof window !== 'undefined') {
      window.addEventListener('resize', () => this._updateRaycasterDPI(), { signal });
    }
  }

  _onPointerDown(event) {
    event.preventDefault();
    this.canvas.setPointerCapture?.(event.pointerId);

    // --- ROUTE A: Stylus Input (Apple Pencil / Samsung S-Pen) ---
    if (event.pointerType === 'pen') {
      // Palm Rejection: Abort any active touch navigation immediately
      if (this._touchPointers.size > 0) {
        this._touchPointers.clear();
        this._gestureState.mode = 'none';
      }

      this._activeStylusId = event.pointerId;
      this._isDrawing = true;
      this._activeStrokeTool = this._detectSPenBarrelButton(event)
        ? this.config.barrelAction
        : 'pen';

      const payload = this._extractStylusSample(event);
      this._emitStrokeStart(payload);
      return;
    }

    // Ignore touch/mouse inputs while stylus is actively drawing (strict palm rejection)
    if (this._activeStylusId !== null) return;

    // --- ROUTE B: Mouse Input ---
    if (event.pointerType === 'mouse') {
      this._handleMouseDown(event);
      return;
    }

    // --- ROUTE C: Multi-Touch Input (1, 2, or 3 Fingers) ---
    if (event.pointerType === 'touch') {
      this._handleTouchDown(event);
    }
  }

  _onPointerMove(event) {
    event.preventDefault();

    // --- ROUTE A: Stylus Move (with 240Hz Coalesced Events extraction) ---
    if (event.pointerType === 'pen' && event.pointerId === this._activeStylusId && this._isDrawing) {
      if (this._detectSPenBarrelButton(event)) {
        this._activeStrokeTool = this.config.barrelAction;
      }

      const coalesced = typeof event.getCoalescedEvents === 'function'
        ? event.getCoalescedEvents()
        : [event];

      const samples = coalesced.length > 0 ? coalesced : [event];
      for (let i = 0; i < samples.length; i++) {
        this._emitStrokeMove(this._extractStylusSample(samples[i]));
      }
      return;
    }

    if (this._activeStylusId !== null) return;

    // --- ROUTE B: Mouse Move ---
    if (event.pointerType === 'mouse' && this._mouseState.active) {
      this._handleMouseMove(event);
      return;
    }

    // --- ROUTE C: Touch Move ---
    if (event.pointerType === 'touch' && this._touchPointers.has(event.pointerId)) {
      this._handleTouchMove(event);
    }
  }

  _onPointerUp(event) {
    event.preventDefault();
    if (this.canvas.hasPointerCapture?.(event.pointerId)) {
      this.canvas.releasePointerCapture(event.pointerId);
    }

    // --- ROUTE A: Stylus Up ---
    if (event.pointerType === 'pen' && event.pointerId === this._activeStylusId) {
      const payload = this._extractStylusSample(event);
      this._isDrawing = false;
      this._activeStylusId = null;
      this._activeStrokeTool = 'pen';
      this._emitStrokeEnd(payload);
      return;
    }

    // --- ROUTE B: Mouse Up ---
    if (event.pointerType === 'mouse') {
      this._handleMouseUp(event);
      return;
    }

    // --- ROUTE C: Touch Up ---
    if (event.pointerType === 'touch') {
      this._handleTouchUp(event);
    }
  }

  _onPointerCancel(event) {
    if (event.pointerId === this._activeStylusId) {
      const payload = this._extractStylusSample(event);
      payload.cancelled = true;
      this._isDrawing = false;
      this._activeStylusId = null;
      this._emitStrokeEnd(payload);
    }
    this._touchPointers.delete(event.pointerId);
    if (this._touchPointers.size === 0) {
      this._gestureState.mode = 'none';
    }
    if (event.pointerType === 'mouse') {
      this._mouseState.active = false;
    }
  }

  _onWheel(event) {
    event.preventDefault();
    const zoomFactor = Math.exp(event.deltaY * this.config.zoomSensitivity);
    this._dollyZoom(zoomFactor);
  }

  /* ==========================================================================
   * MOUSE MULTIPLEXER HANDLERS
   * ========================================================================== */

  _handleMouseDown(event) {
    const now = performance.now();
    const dt = now - this._mouseState.lastClickTime;
    const dist = Math.hypot(
      event.clientX - this._mouseState.lastClickX,
      event.clientY - this._mouseState.lastClickY
    );

    // Check Double-Click (Left = 0 -> Cardinal Snap, Right = 2 -> Projection Toggle)
    if (
      dt <= this.config.doubleTapDelayMs &&
      dist <= this.config.doubleTapSlopPx &&
      event.button === this._mouseState.lastClickButton
    ) {
      this._mouseState.lastClickTime = 0;
      if (event.button === 0) {
        this.animateToPerfectView();
        return;
      }
      if (event.button === 2) {
        this.toggleProjectionMode();
        return;
      }
    }

    this._mouseState.lastClickTime = now;
    this._mouseState.lastClickButton = event.button;
    this._mouseState.lastClickX = event.clientX;
    this._mouseState.lastClickY = event.clientY;

    this._mouseState.active = true;
    this._mouseState.button = event.button;
    this._mouseState.prevX = event.clientX;
    this._mouseState.prevY = event.clientY;

    if (event.button === 0) {
      if (this.config.allowMouseDraw && !event.altKey) {
        this._isDrawing = true;
        this._emitStrokeStart(this._extractStylusSample(event));
      } else {
        this._beginTrackballOrbit(event.clientX, event.clientY);
      }
    } else if (event.button === 2) {
      this._beginTrackballOrbit(event.clientX, event.clientY);
    }
  }

  _handleMouseMove(event) {
    const dx = event.clientX - this._mouseState.prevX;
    const dy = event.clientY - this._mouseState.prevY;
    this._mouseState.prevX = event.clientX;
    this._mouseState.prevY = event.clientY;

    if (this._isDrawing && this._mouseState.button === 0) {
      this._emitStrokeMove(this._extractStylusSample(event));
      return;
    }

    switch (this._mouseState.button) {
      case 0: // Left-Click Drag -> Orbit
        this._updateTrackballOrbit(event.clientX, event.clientY);
        break;
      case 1: // Middle-Click Drag -> Screen-Space Pan
        this._panCamera(dx, dy);
        break;
      case 2: // Right-Click Drag -> Dynamic FOV Adjustment
        this._adjustFov(dy * this.config.fovSensitivity);
        break;
      default:
        break;
    }
  }

  _handleMouseUp(event) {
    if (this._isDrawing && this._mouseState.button === 0) {
      this._isDrawing = false;
      this._emitStrokeEnd(this._extractStylusSample(event));
    }
    this._mouseState.active = false;
    this._mouseState.button = -1;
  }

  /* ==========================================================================
   * MULTI-TOUCH MULTIPLEXER HANDLERS (1, 2, AND 3 FINGERS)
   * ========================================================================== */

  _handleTouchDown(event) {
    const now = performance.now();

    if (this._touchPointers.size === 0) {
      this._gestureState.maxTouchCountInGesture = 0;
      this._gestureState.gestureStartTime = now;
      this._gestureState.movedBeyondSlop = false;
    }

    this._touchPointers.set(event.pointerId, {
      x: event.clientX,
      y: event.clientY,
      startX: event.clientX,
      startY: event.clientY,
      time: now,
    });

    const count = this._touchPointers.size;
    this._gestureState.maxTouchCountInGesture = Math.max(
      this._gestureState.maxTouchCountInGesture,
      count
    );

    this._reconfigureTouchGestureMode();
  }

  _handleTouchMove(event) {
    const ptr = this._touchPointers.get(event.pointerId);
    if (!ptr) return;

    ptr.x = event.clientX;
    ptr.y = event.clientY;

    if (
      Math.hypot(ptr.x - ptr.startX, ptr.y - ptr.startY) >
      this.config.doubleTapSlopPx * 0.5
    ) {
      this._gestureState.movedBeyondSlop = true;
    }

    const count = this._touchPointers.size;

    if (count === 1 && this._gestureState.mode === 'draw') {
      // 1-Finger Drag in Draw Mode: Emit 3D stroke path
      this._emitStrokeMove(this._extractStylusSample(event));
    } else if (count === 1 && this._gestureState.mode === 'orbit') {
      // 1-Finger Drag in Orbit Mode: Virtual Trackball Orbit
      this._updateTrackballOrbit(ptr.x, ptr.y);
    } else if (count === 2 && this._gestureState.mode === 'pan-pinch') {
      // 2-Finger Pinch + Drag: Simultaneous Smooth Zoom & Screen-Space Pan
      const { centroid, spread } = this._computeTouchMetrics();

      const dx = centroid.x - this._gestureState.prevCentroid.x;
      const dy = centroid.y - this._gestureState.prevCentroid.y;
      this._panCamera(dx, dy);

      if (this._gestureState.prevSpread > 1.0 && spread > 1.0) {
        const pinchRatio = this._gestureState.prevSpread / spread;
        this._dollyZoom(pinchRatio);
      }

      this._gestureState.prevCentroid.copy(centroid);
      this._gestureState.prevSpread = spread;
    } else if (count === 3 && this._gestureState.mode === 'fov') {
      // 3-Finger Drag: Dynamic Field of View (15 deg to 110 deg)
      const { centroid } = this._computeTouchMetrics();
      const dy = centroid.y - this._gestureState.prevCentroid.y;
      this._adjustFov(dy * this.config.fovSensitivity);
      this._gestureState.prevCentroid.copy(centroid);
    }
  }

  _handleTouchUp(event) {
    if (this._isDrawing && this._gestureState.mode === 'draw') {
      this._isDrawing = false;
      this._emitStrokeEnd(this._extractStylusSample(event));
    }

    const { centroid } = this._computeTouchMetrics();
    this._touchPointers.delete(event.pointerId);

    const remaining = this._touchPointers.size;

    // Evaluate Multi-Finger Tap / Double-Tap when all fingers lift
    if (remaining === 0) {
      const now = performance.now();
      const tapDuration = now - this._gestureState.gestureStartTime;
      const fingerCount = this._gestureState.maxTouchCountInGesture;

      if (!this._gestureState.movedBeyondSlop && tapDuration < this.config.doubleTapDelayMs) {
        if (fingerCount === 1 || fingerCount === 3) {
          const prevTapTime = this._gestureState.lastTapTimeByFingers[fingerCount] || 0;
          const distFromLastTap = centroid.distanceTo(this._gestureState.lastTapCentroid);

          if (
            now - prevTapTime <= this.config.doubleTapDelayMs &&
            distFromLastTap <= this.config.doubleTapSlopPx * 2.0
          ) {
            this._gestureState.lastTapTimeByFingers[fingerCount] = 0;
            if (fingerCount === 1 && !this.config.allowTouchDraw) {
              // 1-Finger Double Tap -> "Perfect View" Cardinal Snap
              this.animateToPerfectView();
            } else if (fingerCount === 3) {
              // 3-Finger Double Tap -> Toggle Perspective / Orthographic
              this.toggleProjectionMode();
            }
          } else {
            this._gestureState.lastTapTimeByFingers[fingerCount] = now;
            this._gestureState.lastTapCentroid.copy(centroid);
          }
        }
      }

      this._gestureState.mode = 'none';
    } else {
      // Seamlessly transition gesture mode if remaining fingers stay down
      this._reconfigureTouchGestureMode(event);
    }
  }

  _reconfigureTouchGestureMode(event) {
    const count = this._touchPointers.size;
    const { centroid, spread } = this._computeTouchMetrics();

    if (count === 1) {
      if (this.config.allowTouchDraw) {
        this._gestureState.mode = 'draw';
        this._isDrawing = true;
        const ptr = Array.from(this._touchPointers.values())[0];
        const sample = event ? this._extractStylusSample(event) : {
          clientX: ptr.x, clientY: ptr.y, pressure: 0.5, tiltX: 0, tiltY: 0, tool: 'pen'
        };
        this._emitStrokeStart(sample);
      } else {
        this._gestureState.mode = 'orbit';
        this._beginTrackballOrbit(centroid.x, centroid.y);
      }
    } else if (count === 2) {
      if (this._isDrawing) {
        this._isDrawing = false;
        this._emitStrokeEnd({ cancelled: true });
      }
      this._gestureState.mode = 'pan-pinch';
      this._gestureState.prevCentroid.copy(centroid);
      this._gestureState.prevSpread = spread;
    } else if (count === 3) {
      if (this._isDrawing) {
        this._isDrawing = false;
        this._emitStrokeEnd({ cancelled: true });
      }
      this._gestureState.mode = 'fov';
      this._gestureState.prevCentroid.copy(centroid);
    } else {
      this._gestureState.mode = 'none';
    }
  }

  _computeTouchMetrics() {
    const count = this._touchPointers.size;
    if (count === 0) {
      return { centroid: new THREE.Vector2(), spread: 0 };
    }

    let sumX = 0;
    let sumY = 0;
    for (const ptr of this._touchPointers.values()) {
      sumX += ptr.x;
      sumY += ptr.y;
    }
    const centroid = new THREE.Vector2(sumX / count, sumY / count);

    let totalDist = 0;
    for (const ptr of this._touchPointers.values()) {
      totalDist += Math.hypot(ptr.x - centroid.x, ptr.y - centroid.y);
    }

    return {
      centroid,
      spread: totalDist / count,
    };
  }

  /* ==========================================================================
   * 4. STYLUS HARDWARE EXTRACTION, EDGE PROTECTION & DISPLAY P3
   * ========================================================================== */

  /**
   * Detects Samsung S-Pen barrel button press (`event.buttons === 2` or `event.button === 5`)
   * as well as W3C standard pen eraser bitmask (`event.buttons === 32`).
   */
  _detectSPenBarrelButton(event) {
    return (
      event.buttons === 2 ||
      event.button === 5 ||
      (event.buttons & 2) === 2 ||
      (event.buttons & 32) === 32
    );
  }

  /**
   * Extracts 4096-level continuous hardware pressure and stylus tilt angles.
   */
  _extractStylusSample(event) {
    const rect = this.canvas.getBoundingClientRect();
    const rawPressure = typeof event.pressure === 'number' ? event.pressure : 0.5;
    const clampedPressure = THREE.MathUtils.clamp(rawPressure, 0.0, 1.0);
    // Quantize / expose both normalized [0..1] and 12-bit [0..4095] hardware pressure level
    const pressureLevel4096 = Math.round(clampedPressure * 4095);

    const tiltX = typeof event.tiltX === 'number' ? event.tiltX : 0;
    const tiltY = typeof event.tiltY === 'number' ? event.tiltY : 0;

    this._clientToNDC(event.clientX, event.clientY, this._ndc);

    return {
      pointerId: event.pointerId,
      pointerType: event.pointerType,
      tool: this._activeStrokeTool, // 'pen' | 'eraser' | 'eyedropper'
      barrelPressed: this._detectSPenBarrelButton(event),
      clientX: event.clientX,
      clientY: event.clientY,
      localX: event.clientX - rect.left,
      localY: event.clientY - rect.top,
      ndcX: this._ndc.x,
      ndcY: this._ndc.y,
      pressure: clampedPressure,
      pressureLevel4096,
      tiltX,
      tiltY,
      twist: event.twist || 0,
      timeStamp: event.timeStamp || performance.now(),
      originalEvent: event,
    };
  }

  /**
   * Enforces CSS `touch-action: none` and `overscroll-behavior: none` on the canvas
   * and its parent container to prevent Android edge back-swipe gestures from cancelling strokes.
   */
  _enforceEdgeNavigationProtection() {
    this._prevCanvasStyle = {
      touchAction: this.canvas.style.touchAction,
      overscrollBehavior: this.canvas.style.overscrollBehavior,
      userSelect: this.canvas.style.userSelect,
      webkitUserSelect: this.canvas.style.webkitUserSelect,
      webkitTouchCallout: this.canvas.style.webkitTouchCallout,
    };

    this.canvas.style.touchAction = 'none';
    this.canvas.style.overscrollBehavior = 'none';
    this.canvas.style.userSelect = 'none';
    this.canvas.style.webkitUserSelect = 'none';
    this.canvas.style.webkitTouchCallout = 'none';

    const parent = this.canvas.parentElement;
    if (parent) {
      this._prevParentStyle = {
        touchAction: parent.style.touchAction,
        overscrollBehavior: parent.style.overscrollBehavior,
      };
      parent.style.touchAction = 'none';
      parent.style.overscrollBehavior = 'none';
    }
  }

  /**
   * Checks `window.matchMedia('(color-gamut: p3)').matches` and configures WebGL
   * and Three.js renderer for Display P3 wide-gamut rendering on AMOLED / Retina displays.
   */
  _configureWideGamutDisplayP3() {
    if (typeof window === 'undefined' || !window.matchMedia) return;

    const supportsP3 = window.matchMedia('(color-gamut: p3)').matches;
    this.supportsDisplayP3 = supportsP3;

    if (!supportsP3) return;

    // 1. Configure WebGL2RenderingContext drawingBufferColorSpace directly
    const gl =
      this.renderer?.getContext?.() ||
      this.canvas.getContext('webgl2') ||
      this.canvas.getContext('webgl');

    if (gl && 'drawingBufferColorSpace' in gl) {
      try {
        gl.drawingBufferColorSpace = 'display-p3';
      } catch (_) {
        // Fallback silently if browser locks color space after context creation
      }
    }

    // 2. Configure Three.js WebGLRenderer outputColorSpace if provided
    if (this.renderer && 'outputColorSpace' in this.renderer && THREE.DisplayP3ColorSpace) {
      this.renderer.outputColorSpace = THREE.DisplayP3ColorSpace;
    }
  }

  /* ==========================================================================
   * INTERNAL UTILITIES & EVENT EMITTERS
   * ========================================================================== */

  _clientToNDC(clientX, clientY, outVec2) {
    const rect = this.canvas.getBoundingClientRect();
    const width = Math.max(rect.width, 1);
    const height = Math.max(rect.height, 1);
    outVec2.x = ((clientX - rect.left) / width) * 2.0 - 1.0;
    outVec2.y = -((clientY - rect.top) / height) * 2.0 + 1.0;
    return outVec2;
  }

  _cancelSnapAnimation() {
    if (this._snapRafId !== null) {
      cancelAnimationFrame(this._snapRafId);
      this._snapRafId = null;
    }
  }

  _emitStrokeStart(payload) {
    for (const cb of this._strokeStartCallbacks) cb(payload);
  }

  _emitStrokeMove(payload) {
    for (const cb of this._strokeMoveCallbacks) cb(payload);
  }

  _emitStrokeEnd(payload) {
    for (const cb of this._strokeEndCallbacks) cb(payload);
  }

  _emitCameraChange(eventInfo) {
    const state = {
      ...eventInfo,
      camera: this.camera,
      target: this.target,
      fov: this._fov,
      isOrthographic: this.isOrthographic,
    };
    for (const cb of this._cameraChangeCallbacks) cb(state);
  }
}

export default InputManager;

