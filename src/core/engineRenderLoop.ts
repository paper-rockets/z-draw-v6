// Part of StudioEngine, moved out of studioEngine.ts to keep that file small.
// Each function runs as an engine method: studioEngine.ts calls it with .call(this, ...).
import { hasMovingWater, updateBotanical, syncBotanicalLight } from './botanicalStrokes';
import { hasInsects, updateInsects } from './insectStrokes';
import type { StudioEngine } from './studioEngine';
import * as THREE from 'three';
import { globalShaderRegistry } from './animatedShaders';
import { resolvePixelRatio } from '../utils/deviceProfile';
import { syncPlainAppRocketUniforms } from './paperrockets/plainAppUniforms';
import { drawPickedOutline } from './pickedOutline';
import { setGlowHaloRedraw } from './paperrockets/glowHalo';


/**
 * Resizes the swapchain and dependent render targets.
 *
 * ResizeObserver can fire many times per frame during an orientation change or
 * on-screen-keyboard animation, and each reallocation of the offscreen targets
 * is a multi-megabyte GPU allocation. Requests are coalesced into a single
 * apply on the next animation frame.
 */
export function flushPendingResize(this: StudioEngine): void {
  if (!this.pendingResize) return;
  if (this.resizeRafId !== null) {
    cancelAnimationFrame(this.resizeRafId);
    this.resizeRafId = null;
  }
  const pending = this.pendingResize;
  this.pendingResize = null;
  if (!pending) return;
  this.applyResize(pending.width, pending.height);
}

export function resize(this: StudioEngine, width: number, height: number): void {
  if (!width || !height) return;
  if (this.pendingResize) {
    this.pendingResize.width = width;
    this.pendingResize.height = height;
  } else {
    this.pendingResize = { width, height };
  }
  if (this.resizeRafId !== null) return;

  this.resizeRafId = requestAnimationFrame(() => {
    this.resizeRafId = null;
    const pending = this.pendingResize;
    this.pendingResize = null;
    if (!pending) return;
    this.applyResize(pending.width, pending.height);
  });
}

export function applyResize(this: StudioEngine, width: number, height: number): void {
  if (!width || !height || this.isContextLost) return;
  this.camera.aspect = width / height;
  this.camera.updateProjectionMatrix();
  if (this.fastRaycaster) {
    this.fastRaycaster.setViewport(width, height);
  }
  // Re-clamp the pixel ratio: browser zoom and multi-display moves change DPR.
  this.renderer.setPixelRatio(resolvePixelRatio(this.profile));
  this.renderer.setSize(width, height);
  if (this.postEngine) {
    this.postEngine.setSize(width, height);
  }
  if (this.progressiveRayTracer) {
    this.progressiveRayTracer.setSize(width, height);
  }
  this.refreshRect();
  this.markDirty();
}

export function startLoop(this: StudioEngine): void {
  const loop = (time: number) => {
    this.animationFrameId = requestAnimationFrame(loop);
    if (this.isContextLost) return;

    // FPS tracking. The counter is advanced where the frame is actually
    // rendered (below), not here, so the readout reflects drawn frames rather
    // than rAF callbacks - with frame pacing the two are no longer the same.
    const dt = time - this.lastTime;
    this.fpsTimer += dt;
    if (this.fpsTimer >= 500) {
      this.fps = Math.round((this.frameCount * 1000) / this.fpsTimer);
      this.frameCount = 0;
      this.fpsTimer = 0;
      if (this.onFpsUpdate) {
        this.onFpsUpdate(this.fps);
      }
    }
    this.lastTime = time;

    // --- Frame pacing -------------------------------------------------
    // Camera damping settles asymptotically, so also treat "camera still
    // converging" as activity. Once the scene has been fully static for
    // idleAfterMs the loop drops to idleFps, which is what keeps a fanless
    // tablet out of thermal throttling during long idle periods.
    if (this.isAutoOrbitActive) {
      this.cameraController.orbitCamera(this.autoOrbitSpeed, 0);
      this.isDirty = true;
    }
    const cameraSettling = this.isCameraSettling();
    if (cameraSettling || this.isDirty || this.isDrawing || this.isAutoOrbitActive) {
      this.lastActivityTime = time;
      this.isDirty = false;
    }
    // Animated looks (shader brushes) must keep moving while the pen is up, but at a
    // steady 30 fps cap so a fanless tablet does not run flat out.
    const animated = this.hasAnimatedContent || hasInsects() || hasMovingWater() || globalShaderRegistry.hasMaterialsIn(this.scene, time) || !!this.skyEngine?.isAnimating();
    const pastIdle = this.idleFrameIntervalMs > 0 && time - this.lastActivityTime > this.profile.idleAfterMs;
    const isIdle = !animated && pastIdle;
    let interval = isIdle ? this.idleFrameIntervalMs : this.minFrameIntervalMs;
    // Nothing changed for a while: redraw only about 4 times a second (any touch or change
    // wakes it at once, see lastActivityTime above). Path tracing needs frames to converge.
    if (isIdle) {
      const ps = this.postEngine?.getSettings();
      if (!(ps?.renderMode === 'render' && ps?.rayTracing)) interval = Math.max(interval, 250);
    }
    if (animated && pastIdle) interval = Math.max(interval, 33);
    if (!this.isDrawing && interval > 0 && time - this.lastRenderTime < interval * 0.75) {
      return;
    }
    this.lastRenderTime = time;

    this.flushPendingResize();

    this.updateCameraPosition();

    if (this.onCameraChange) {
      // Reused payload: the loop must not allocate.
      this.cameraChangePayload.radius = this.cameraSpherical.radius;
      this.cameraChangePayload.theta = this.cameraSpherical.theta;
      this.cameraChangePayload.phi = this.cameraSpherical.phi;
      this.onCameraChange(this.cameraChangePayload);
    }

    // Check for Perfect View changes and notify subscribers
    const pvInfo = this.getPerfectView();
    if (
      pvInfo.isPerfect !== this.lastPerfectViewInfo.isPerfect ||
      pvInfo.view !== this.lastPerfectViewInfo.view ||
      pvInfo.depthAxis !== this.lastPerfectViewInfo.depthAxis
    ) {
      this.lastPerfectViewInfo.isPerfect = pvInfo.isPerfect;
      this.lastPerfectViewInfo.view = pvInfo.view;
      this.lastPerfectViewInfo.depthAxis = pvInfo.depthAxis;
      if (this.onViewChange) {
        // Copy on the change edge only: subscribers store this in React state,
        // which compares by reference and would ignore a mutated scratch object.
        this.onViewChange({
          isPerfect: pvInfo.isPerfect,
          view: pvInfo.view,
          depthAxis: pvInfo.depthAxis,
        });
      }
    }

    // Update animated shader effect uniforms (uTime, uLightDirection, uResolution) without per-frame allocations
    let lightDir: THREE.Vector3 | undefined;
    if (this.dirLight1) {
      this.loopLightDir.copy(this.dirLight1.position).normalize();
      lightDir = this.loopLightDir;
    }
    let res: THREE.Vector2 | undefined;
    if (this.container) {
      this.loopResolution.set(this.container.clientWidth, this.container.clientHeight);
      res = this.loopResolution;
    }
    globalShaderRegistry.update(time * 0.001, lightDir, res);

    syncBotanicalLight(this.getStudioLightingState?.());
    if (updateBotanical(Math.min(dt, 100) * 0.001, true)) this.isDirty = true;
    updateInsects(Math.min(dt, 100) * 0.001);

    // Update procedural sky dome
    if (this.skyEngine) {
      this.skyEngine.update(dt * 0.001, this.camera);
    }

    // Update live device camera background
    if (this.liveCamera && this.liveCamera.getState().isActive) {
      const camTex = this.liveCamera.getVideoTexture();
      if (camTex) {
        const w = this.container?.clientWidth || window.innerWidth;
        const h = this.container?.clientHeight || window.innerHeight;
        this.liveCamera.updateTextureAspect(w, h);
        if (!this.hasSavedEngineSceneBackground) {
          this.savedEngineSceneBackground = this.scene.background;
          this.hasSavedEngineSceneBackground = true;
        }
        this.activeLiveCameraTexture = camTex;
        this.scene.background = camTex;
      }
    } else if (this.hasSavedEngineSceneBackground) {
      if (this.scene.background === this.activeLiveCameraTexture) {
        this.scene.background = this.savedEngineSceneBackground;
      }
      this.savedEngineSceneBackground = null;
      this.hasSavedEngineSceneBackground = false;
      this.activeLiveCameraTexture = null;
    }

    // The board's opaque surface covers the view after its entrance finishes.
    // Keep resize/camera/shader updates above for direct captures and video,
    // but avoid all ordinary GPU passes until the board starts leaving.
    if (this.viewportCovered) return;
    this.frameCount++;

    const gl = this.transparencyDiagnosticsEnabled ? this.renderer.getContext() : null;
    if (gl && this.gpuTimerExt && typeof WebGL2RenderingContext !== 'undefined' && gl instanceof WebGL2RenderingContext) {
      if (this.gpuActiveQuery) {
        try {
          const available = gl.getQueryParameter(this.gpuActiveQuery, gl.QUERY_RESULT_AVAILABLE);
          const disjoint = gl.getParameter(this.gpuTimerExt.GPU_DISJOINT_EXT);
          if (available && !disjoint) {
            const timeNs = gl.getQueryParameter(this.gpuActiveQuery, gl.QUERY_RESULT);
            this.gpuQueryTimeMs = timeNs / 1_000_000;
            gl.deleteQuery(this.gpuActiveQuery);
            this.gpuActiveQuery = null;
          }
        } catch (_) {}
      }
    }

    let renderQuery: WebGLQuery | null = null;
    if (gl && this.gpuTimerExt && !this.gpuActiveQuery && typeof WebGL2RenderingContext !== 'undefined' && gl instanceof WebGL2RenderingContext) {
      try {
        renderQuery = gl.createQuery();
        if (renderQuery) {
          gl.beginQuery(this.gpuTimerExt.TIME_ELAPSED_EXT, renderQuery);
        }
      } catch (_) {}
    }

    if (this.transparencyDiagnosticsEnabled) {
      this.renderer.info.autoReset = false;
      this.renderer.info.reset();
    }

    const t0 = this.transparencyDiagnosticsEnabled ? performance.now() : 0;
    syncLineShadows(this, time);
    this.dropShadow?.update(time);
    setGlowHaloRedraw(this);
    if (this.paperrocketsBeforeRender) this.paperrocketsBeforeRender(this.camera);
    else syncPlainAppRocketUniforms(this.scene, this.renderer);
    const postSettings = this.postEngine?.getSettings();
    const useRayTracing = postSettings?.renderMode === 'render' && postSettings?.rayTracing;

    if (useRayTracing) {
      const tracer = this.ensureRayTracer();
      const cameraSettling = this.isCameraSettling();
      if (this.isDrawing || cameraSettling) {
        tracer.reset();
      }
      tracer.render(this.renderer, this.scene, this.camera);
      if (this.onPathTracingProgress) {
        const frames = tracer.accumulatedFrames;
        const maxF = tracer.maxAccumulatedFrames;
        this.onPathTracingProgress({
          samples: frames,
          maxSamples: maxF,
          converged: frames >= maxF,
          isStationary: !this.isDrawing && !cameraSettling,
        });
      }
    } else if (this.postEngine) {
      this.postEngine.render(time * 0.001);
    } else {
      this.renderer.render(this.scene, this.camera);
    }
    if (!useRayTracing) drawPickedOutline(this);
    if (this.transparencyDiagnosticsEnabled) {
      this.cpuFrameTimeMs = performance.now() - t0;
      this.totalDrawCalls = this.renderer.info.render.calls;
      this.totalTriangles = this.renderer.info.render.triangles;
    }

    if (renderQuery && gl && typeof WebGL2RenderingContext !== 'undefined' && gl instanceof WebGL2RenderingContext) {
      try {
        gl.endQuery(this.gpuTimerExt.TIME_ELAPSED_EXT);
        this.gpuActiveQuery = renderQuery;
      } catch (_) {}
    }
  };

  this.animationFrameId = requestAnimationFrame(loop);
}

/**
 * Lit lines (Shaded colour, shaders, 3D brushes) cast shadows when Studio Lights > Lines cast shadows is on; lines whose
 * material uses the scene light also receive them (owner 2026-11-20).
 * Flat lines ignore light, so they never do; cutouts never do. Checked twice a second, so new and batched
 * lines pick it up without touching every place that makes a line.
 */
let lastLineShadowSync = -Infinity;
let lastLineShadowFlag: boolean | null = null;
function syncLineShadows(engine: StudioEngine, time: number): void {
  const on = engine.lightingController?.studioLightingState?.lineShadows !== false;
  if (on === lastLineShadowFlag && time - lastLineShadowSync < 500) return;
  lastLineShadowSync = time;
  lastLineShadowFlag = on;
  const apply = (obj: THREE.Object3D) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;
    const mat = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
    const lit = Boolean(mat) && !(mat as THREE.MeshBasicMaterial).isMeshBasicMaterial;
    const cast = on && lit && !mesh.userData?.isCutout;
    if (mesh.castShadow !== cast) { mesh.castShadow = cast; engine.markDirty?.(); }
    // Owner 2026-11-20 ('sure'): lit lines also RECEIVE shadows (from other lines and models), on the same switch.
    // Only materials that use the scene light can show them (not matcap pictures, flat or shader lines).
    const m2 = mat as any;
    const receive = cast && Boolean(m2?.isMeshStandardMaterial || m2?.isMeshLambertMaterial || m2?.isMeshPhongMaterial || m2?.isMeshToonMaterial);
    if (mesh.receiveShadow !== receive) { mesh.receiveShadow = receive; if (m2) m2.needsUpdate = true; engine.markDirty?.(); }
  };
  engine.strokeRoot.traverse(apply);
  engine.worldStrokeRoot.traverse(apply);
}

/**
 * Draws the scene using Paper Rockets-style single-pass Painter's Order forward rendering.
 * Each stroke's renderOrder rises with its drawing order, so newer strokes layer on top.
 */
export function renderScene(this: StudioEngine, target: THREE.WebGLRenderTarget | null): void {
  this.flushPendingResize();
  const hasCutouts =
    this.cutoutRoot.children.length > 0 || this.worldCutoutRoot.children.length > 0;
  if (hasCutouts) {
    this.renderSceneWithCutoutPass(target);
    return;
  }
  this.renderer.setRenderTarget(target);
  this.renderer.render(this.scene, this.camera);
}

/**
 * True while the damped camera has not yet converged on its target pose.
 * Used by the frame pacer so easing motion is never throttled mid-flight.
 */
export function isCameraSettling(this: StudioEngine): boolean {
  return this.cameraController.isCameraSettling();
}

/**
 * Declares that the scene contains continuously animating content (animated
 * shaders, procedural sky motion). While true the idle pacer stays disengaged.
 */
export function setHasAnimatedContent(this: StudioEngine, active: boolean): void {
  this.hasAnimatedContent = active;
  this.markDirty();
}

/** Pauses ordinary GPU passes while an opaque board covers the viewport. */
export function setViewportCovered(this: StudioEngine, covered: boolean): void {
  if (this.viewportCovered === covered) return;
  this.viewportCovered = covered;
  if (!covered) {
    // Draw promptly when the exit transition begins; explicit captures render
    // independently and are never blocked by this flag.
    this.lastRenderTime = 0;
    this.markDirty();
  }
}
