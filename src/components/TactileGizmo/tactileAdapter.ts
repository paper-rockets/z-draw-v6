// Plugs the Tactile gizmo (an iframe page with its own small scene) into the REAL drawing engine.
// The gizmo reports plain-data state changes. Each change is turned into the engine's own
// transform calls, so selection scope and undo keep working. Nothing here edits the gizmo page.
import * as THREE from 'three';
import type { TransformTargetScope } from '../../types';
import { TACTILE_GIZMO_CONFIG as CFG } from './tactileGizmoConfig';
import { watchTokens } from './tactileTokens';
import { installHostCommands, type CommandRoute } from './tactileCommands';
import { dispatchGesture, type PaperRocketsGesture } from '../TransformGizmos/paperRocketsTransformRouter';

type V3 = [number, number, number];
interface GState {
  model: { position: V3; quaternion: [number, number, number, number]; scale: V3 };
  camera: { yaw: number; pitch: number; radius: number };
}
interface GEvent { type: string; source?: string; state: GState; gesture?: PaperRocketsGesture }
interface GSequence {
  setHooks(h: Record<string, (...a: any[]) => void>): void;
  setShots(list: unknown[], selected?: number): void;
  pause(): void;
  isPlaying(): boolean;
  getSelected(): number;
}
interface GPort {
  getState(): GState & Record<string, unknown>;
  setState(s: unknown): void;
  subscribe(l: (e: GEvent) => void): () => void;
}

/**
 * Stable identity for the exact transform target under the Tactile gizmo.
 * A scope name alone is not enough for selections whose contents can change
 * while a pointer is held down.
 */
export function tactileTargetKey(engine: any, scope: TransformTargetScope): string | null {
  if (scope === 'none') return null;
  if (scope === 'model') return engine.activeSelectedModelId ? `model:${engine.activeSelectedModelId}` : null;
  if (scope === 'selected_strokes') {
    const ids = [...(engine.getSelectedStrokeIds?.() ?? [])].sort();
    return ids.length ? `selected_strokes:${ids.join('|')}` : null;
  }
  if (scope === 'active_layer') {
    const layerId = engine.getActiveLayerId?.();
    return layerId ? `active_layer:${layerId}` : null;
  }
  if (scope === 'sheet') {
    const sheet = engine.getDrawingPlane?.();
    return sheet ? `sheet:${sheet.uuid}` : null;
  }
  return scope;
}

const AXES = ['x', 'y', 'z'] as const;
const EPS = 1e-7;

export interface TactileMount { stop(): void }

export interface TactileCallbacks {
  /** The same selection that the app highlights, read live without remounting the iframe. */
  getScope?: () => TransformTargetScope;
  /** The app's own Undo / Redo (commands from the gizmo page must use the app's history). */
  onUndo?: () => void;
  onRedo?: () => void;
  /** The camera timeline opened or closed (the box needs to be taller while it is open). */
  onPanelChange?: (open: boolean) => void;
  /** The open timeline's real height in gizmo pixels (null when it is closed). */
  onPanelSize?: (height: number | null) => void;
  /** The person dragged the wheel's background: move the whole box by this much (screen pixels). */
  onMove?: (dx: number, dy: number) => void;
  /** The gizmo was reset: put the box back in its home corner. */
  onMoveReset?: () => void;
}

export function mountTactileAdapter(engine: any, host: HTMLElement, cb: TactileCallbacks = {}): TactileMount {
  const onPanelChange = cb.onPanelChange;
  const frame = document.createElement('iframe');
  frame.title = 'Tactile gizmo';
  frame.className = 'zd-tg-frame';
  frame.setAttribute('data-testid', 'tactile-gizmo-frame');
  let port: GPort | null = null;
  let unsub: (() => void) | null = null;
  let last: GState | null = null;
  let inGesture = false;
  let semanticGestureSeen = false;
  let gestureScope: TransformTargetScope = 'none';
  let gestureTarget: string | null = null;
  /** Closes the open transform exactly once (release, cancel, blur, selection change, teardown). */
  const closeGesture = (commit = true) => {
    if (!inGesture) return;
    inGesture = false;
    if (gestureScope !== 'none') {
      if (commit) engine.endTransform?.();
      else engine.cancelTransform?.();
    }
    gestureScope = 'none';
    gestureTarget = null;
    semanticGestureSeen = false;
  };
  const currentTarget = (): string | null => {
    return tactileTargetKey(engine, selectedScope());
  };
  const selectedScope = (): TransformTargetScope => {
    const scope = cb.getScope?.() ?? 'none';
    if (scope === 'model' && !engine.activeSelectedModelId) return 'none';
    if (scope === 'selected_strokes' && !engine.getSelectedStrokeIds?.().length) return 'none';
    if (scope === 'sheet' && !engine.getDrawingPlane?.()) return 'none';
    return scope;
  };
  let dead = false;
  let timer = 0;
  let observer: MutationObserver | null = null;
  let resizer: ResizeObserver | null = null;

  const snap = (s: GState): GState => JSON.parse(JSON.stringify(s));

  const applyDiff = (cur: GState) => {
    if (!last) { last = snap(cur); return; }
    const prev = last;
    last = snap(cur);
    if (inGesture && currentTarget() !== gestureTarget) { closeGesture(false); last = snap(cur); return; }
    const scope = inGesture ? gestureScope : selectedScope();
    const wrap = !inGesture;
    if (wrap && scope !== 'none') engine.beginTransform?.(scope);

    if (scope !== 'none') {
      const sens = engine.getNavigatorSensitivity?.() ?? 1;

      // ── Position delta → semantic move gesture ──
      const posDelta = new THREE.Vector3(
        (cur.model.position[0] - prev.model.position[0]) * CFG.unitScale * sens,
        (cur.model.position[1] - prev.model.position[1]) * CFG.unitScale * sens,
        (cur.model.position[2] - prev.model.position[2]) * CFG.unitScale * sens,
      );
      if (posDelta.lengthSq() > EPS * EPS) {
        // The tactile gizmo reports world-space position deltas.
        // Map to 2D screen-space gesture using camera's right/up vectors.
        const cam = engine.getCamera?.();
        if (cam) {
          const right = new THREE.Vector3(1, 0, 0).applyQuaternion(cam.quaternion);
          const up = new THREE.Vector3(0, 1, 0).applyQuaternion(cam.quaternion);
          const screenDx = posDelta.dot(right);
          const screenDy = -posDelta.dot(up);
          dispatchGesture(engine, { kind: 'move-2d', dx: screenDx, dy: screenDy, locked: false }, scope);
        } else {
          // Fallback: apply directly via matrix (keeps existing behavior when no camera)
          const m = new THREE.Matrix4().makeTranslation(posDelta.x, posDelta.y, posDelta.z);
          engine.transformController.applyTransformMatrix(m, scope);
        }
      }

      // ── Quaternion delta → rotation gesture ──
      const qa = new THREE.Quaternion(...prev.model.quaternion).normalize();
      const qb = new THREE.Quaternion(...cur.model.quaternion).normalize();
      const dq = qb.multiply(qa.invert());
      if (dq.w < 0) { dq.x *= -1; dq.y *= -1; dq.z *= -1; dq.w *= -1; }
      const angle = 2 * Math.acos(Math.min(1, dq.w));
      if (angle > 1e-5) {
        const sinHalf = Math.sqrt(Math.max(1e-12, 1 - dq.w * dq.w));
        const axis = new THREE.Vector3(dq.x, dq.y, dq.z).divideScalar(sinHalf).normalize();
        // Determine if this is primarily a screen-space (2D) or world-axis (3D) rotation.
        // Use the camera view normal to determine if it's mostly a roll.
        const cam = engine.getCamera?.();
        let dispatched = false;
        if (cam) {
          const viewNormal = new THREE.Vector3(0, 0, 1).applyQuaternion(cam.quaternion);
          const viewDot = Math.abs(viewNormal.dot(axis));
          if (viewDot > 0.7) {
            // Mostly a view-axis rotation → 2D screen-space rotate
            const signedAngle = viewNormal.dot(axis) >= 0 ? angle : -angle;
            dispatchGesture(engine, { kind: 'rotate-2d', radians: signedAngle * sens, locked: false }, scope);
            dispatched = true;
          }
        }
        if (!dispatched) {
          // 3D trackball rotation: encode as dx/dy screen deltas
          // Use the rotation angle scaled as trackball dx/dy
          dispatchGesture(engine, { kind: 'trackball', dx: angle * sens * 100, dy: 0 }, scope);
        }
      }

      // ── Scale delta → scale gesture ──
      const ratio = [0, 1, 2].map((i) => cur.model.scale[i] / (prev.model.scale[i] || 1));
      if (ratio.some((r) => Math.abs(r - 1) > 1e-6)) {
        const uniform = Math.abs(ratio[0] - ratio[1]) < 1e-6 && Math.abs(ratio[1] - ratio[2]) < 1e-6;
        if (uniform) {
          dispatchGesture(engine, { kind: 'scale-2d', axis: 'uniform', factor: ratio[0], locked: false }, scope);
        } else {
          AXES.forEach((a, i) => {
            if (Math.abs(ratio[i] - 1) > 1e-6) {
              const axisKey = a === 'x' ? 'width' : a === 'y' ? 'height' : 'uniform';
              if (axisKey !== 'uniform') {
                dispatchGesture(engine, { kind: 'scale-2d', axis: axisKey as 'width' | 'height', factor: ratio[i], locked: false }, scope);
              } else {
                // z scale: fall back to scaleAxis directly (no semantic for z-only scale in 2D)
                engine.scaleAxis(a, ratio[i], scope);
              }
            }
          });
        }
      }
    }
    if (wrap && scope !== 'none') engine.endTransform?.();

    // camera
    const dy = (cur.camera.yaw - prev.camera.yaw) * CFG.orbitScale;
    const dp = (cur.camera.pitch - prev.camera.pitch) * CFG.orbitScale;
    const dr = cur.camera.radius / (prev.camera.radius || 1);
    if (Math.abs(dy) > 1e-6 || Math.abs(dp) > 1e-6 || Math.abs(dr - 1) > 1e-6) {
      const sph = engine.cameraSpherical;
      const phi = Math.min(Math.PI - 1e-4, Math.max(1e-4, sph.phi - dp));
      engine.setCameraView(sph.theta + dy, phi, sph.radius * dr, true);
    }
  };

  // Keep the gizmo's camera facing the same way as the app's camera.
  const syncFromApp = () => {
    if (!port || dead) return;
    // Manual camera input pauses a playing sequence immediately.
    if (seq?.isPlaying() && cameraMovedByHand()) { seq.pause(); }
    // The selection changed or vanished mid-drag: stop transforming right away.
    if (inGesture && currentTarget() !== gestureTarget) { closeGesture(false); return; }
    if (inGesture) return;
    try {
      const sph = engine.cameraSpherical;
      const st = port.getState() as any;
      const yaw = sph.theta;
      const pitch = Math.PI / 2 - sph.phi;
      const turn = Math.atan2(Math.sin(yaw - st.camera.yaw), Math.cos(yaw - st.camera.yaw));
      if (Math.abs(turn) > 0.002 || Math.abs(pitch - st.camera.pitch) > 0.002) {
        st.camera.yaw = st.camera.yaw + turn;
        st.camera.pitch = Math.max(-Math.PI / 2 + 1e-4, Math.min(Math.PI / 2 - 1e-4, pitch));
        port.setState(st);
      }
    } catch { /* the gizmo is busy: try again next time */ }
  };

  let stopTokens: (() => void) | undefined;
  let removeFinish: (() => void) | undefined;
  let seq: GSequence | null = null;
  let commands: CommandRoute | null = null;
  let stopShots: (() => void) | undefined;
  /** What the sequence last set the app camera to (read back from the camera, so clamping is included). */
  let lastPose: { theta: number; phi: number; radius: number; target: number[] } | null = null;
  const readCamera = () => {
    const c = engine.cameraController;
    return { theta: c.targetSpherical.theta, phi: c.targetSpherical.phi, radius: c.targetSpherical.radius, target: [c.targetPosition.x, c.targetPosition.y, c.targetPosition.z] };
  };
  /** True when someone moved the camera by hand since the sequence last set it. */
  const cameraMovedByHand = (): boolean => {
    if (!lastPose) return false;
    const now = readCamera();
    const turn = Math.atan2(Math.sin(now.theta - lastPose.theta), Math.cos(now.theta - lastPose.theta));
    return Math.abs(turn) > 1e-3 || Math.abs(now.phi - lastPose.phi) > 1e-3
      || Math.abs(now.radius - lastPose.radius) > 1e-3 * Math.max(1, lastPose.radius)
      || now.target.some((v, i) => Math.abs(v - lastPose!.target[i]) > 1e-3);
  };
  frame.addEventListener('load', () => {
    if (dead) return;
    stopTokens?.();
    try { stopTokens = watchTokens(frame); } catch { /* the gizmo keeps its fallback colours */ }
    try {
      const w = frame.contentWindow as any;
      const api = w.TactileGizmo || w.PaperRocketsGizmo;
      if (!api?.port) throw new Error('Tactile gizmo did not start');
      port = api.port as GPort;
      last = snap(port.getState());
      unsub = port.subscribe((e) => {
        if (dead) return;
        if (e.type === 'gesturestart') { closeGesture(false); inGesture = true; semanticGestureSeen = false; gestureScope = selectedScope(); gestureTarget = currentTarget(); last = snap(e.state); if (gestureScope !== 'none') engine.beginTransform?.(gestureScope); }
        else if (e.type === 'gestureupdate' && e.gesture) {
          semanticGestureSeen = true;
          if (inGesture && currentTarget() !== gestureTarget) { closeGesture(false); return; }
          if (inGesture && gestureScope !== 'none') dispatchGesture(engine, e.gesture, gestureScope);
          last = snap(e.state);
        }
        else if (e.type === 'statechange' && e.source === 'local' && !semanticGestureSeen) applyDiff(e.state);
        else if (e.type === 'statechange' && e.source === 'local') last = snap(e.state);
        else if (e.type === 'statechange') last = snap(e.state);
        else if (e.type === 'gestureend') { if (inGesture && !semanticGestureSeen) applyDiff(e.state); closeGesture(true); last = snap(e.state); }
        else if (e.type === 'gesturecancel') { closeGesture(false); last = snap(e.state); }
      });
      timer = window.setInterval(syncFromApp, 150);
      // Commands the page sends by name (exact values, views...): one real engine operation each, never the page's demo scene.
      commands = installHostCommands(w.document as Document, api, {
        engine, getScope: selectedScope,
        onUndo: () => (cb.onUndo ? cb.onUndo() : engine.undo()),
        onRedo: () => (cb.onRedo ? cb.onRedo() : undefined),
      });
      // One shot list for everything: the project's camera shots. The page only shows and plays them.
      seq = (api.sequence as GSequence | undefined) ?? null;
      if (seq) {
        let pendingSelect: number | undefined;
        const push = () => { seq?.setShots(engine.getCameraShots(), pendingSelect); pendingSelect = undefined; };
        seq.setHooks({
          started: () => { lastPose = null; },
          add: () => { engine.addCameraShot(); pendingSelect = engine.getCameraShots().length - 1; push(); },
          replace: (i: number) => { pendingSelect = i; engine.replaceCameraShot(i); },
          remove: (i: number) => { pendingSelect = Math.max(0, i - 1); engine.removeCameraShot(i); },
          earlier: (i: number) => { pendingSelect = Math.max(0, i - 1); engine.moveCameraShot(i, -1); },
          later: (i: number) => { pendingSelect = i + 1; engine.moveCameraShot(i, 1); },
          applyPose: (pose: { theta: number; phi: number; radius: number; target: number[]; fov: number; flat: boolean }) => {
            // Someone moved the camera since the last frame: stop playing and leave their view alone.
            if (seq?.isPlaying() && cameraMovedByHand()) { seq.pause(); return; }
            // Sets the live camera AND the smoothing target together, so nothing springs back.
            engine.cameraController.applyViewState(pose, true);
            lastPose = readCamera();
            // The gizmo's own camera is about to follow: do not apply that move a second time.
            if (last) last.camera = { yaw: pose.theta, pitch: Math.PI / 2 - pose.phi, radius: pose.radius };
          },
        });
        const onShots = () => push();
        window.addEventListener('zd:shots-changed', onShots);
        stopShots = () => window.removeEventListener('zd:shots-changed', onShots);
        push();
      }
      // Lost focus, hidden tab or a cancelled touch: finish the gesture so no transform stays open.
      const finish = () => closeGesture(false);
      w.addEventListener('blur', finish);
      w.addEventListener('pointercancel', finish);
      w.addEventListener('lostpointercapture', finish);
      document.addEventListener('visibilitychange', finish);
      removeFinish = () => { try { w.removeEventListener('blur', finish); w.removeEventListener('pointercancel', finish); w.removeEventListener('lostpointercapture', finish); } catch { /* gone */ } document.removeEventListener('visibilitychange', finish); };
      // The gizmo's camera timeline needs more room than the wheel: tell the host so it can make the box taller.
      const doc = w.document as Document;
      let panelOpen = false;
      // How tall the open timeline really is, so the host can size the box to it.
      const measure = () => {
        if (!panelOpen) return;
        const bar = doc.querySelector('.timeline-bar.show') as HTMLElement | null;
        let h = 0;
        if (bar) {
          const wheel = doc.querySelector('.gizmo-card') as HTMLElement | null;
          const m = parseFloat(getComputedStyle(bar).marginTop) + parseFloat(getComputedStyle(bar).marginBottom);
          h = (wheel?.offsetHeight ?? 400) + bar.getBoundingClientRect().height + m;
        }
        if (h > 0) cb.onPanelSize?.(Math.ceil(h));
      };
      resizer = new ResizeObserver(measure);
      doc.querySelectorAll('.timeline-bar').forEach((el) => resizer?.observe(el));
      observer = new MutationObserver(() => {
        const open = Boolean(doc.querySelector('.timeline-bar.show'));
        if (open !== panelOpen) { panelOpen = open; onPanelChange?.(open); if (!open) cb.onPanelSize?.(null); }
        // Measure again a few times while the timeline settles (fonts load, the box grows), so it never ends up cut off.
        if (open) [0, 80, 250, 600].forEach((ms) => window.setTimeout(measure, ms));
      });
      observer.observe(doc.body, { attributes: true, attributeFilter: ['class'], subtree: true });
    } catch (err) { console.error('[tactile-gizmo]', err); }
  });

  frame.addEventListener('gz-move', (e) => { const d = (e as CustomEvent).detail; cb.onMove?.(d.dx, d.dy); });
  frame.addEventListener('gz-move-reset', () => cb.onMoveReset?.());

  frame.src = CFG.src;
  host.appendChild(frame);

  return {
    stop() {
      dead = true;
      window.clearInterval(timer);
      observer?.disconnect();
      stopTokens?.();
      resizer?.disconnect();
      removeFinish?.();
      stopShots?.();
      commands?.dispose();
      closeGesture(false);
      try { unsub?.(); (port as any)?.dispose?.(); } catch { /* already gone */ }
      frame.remove();
    },
  };
}
