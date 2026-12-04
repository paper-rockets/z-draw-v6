// Engine-independent handoff boundary. This module never discovers or calls an engine.
const modes = ['flat', '3D'];
const subModes = ['joystick', 'dial', 'ball'];
const clone = value => JSON.parse(JSON.stringify(value));
function vector(value, size, name) {
  if (!Array.isArray(value) || value.length !== size || !value.every(Number.isFinite)) {
    throw new TypeError(`${name} must contain ${size} finite numbers`);
  }
  return [...value];
}
export function validateGizmoState(value) {
  if (!value || !modes.includes(value.mode) || !subModes.includes(value.subMode)) throw new TypeError('Invalid gizmo mode');
  if (!['world', 'local'].includes(value.coordinateFrame)) throw new TypeError('Invalid coordinate frame');
  const model = value.model, camera = value.camera;
  if (!model || !camera || typeof model.visible !== 'boolean') throw new TypeError('Missing model/camera state');
  const quaternion = vector(model.quaternion, 4, 'quaternion');
  if (Math.hypot(...quaternion) < 1e-10) throw new TypeError('Quaternion must have a nonzero length');
  const scale = vector(model.scale, 3, 'scale');
  if (scale.some(n => n === 0)) throw new TypeError('Scale must be nonzero');
  if (![camera.yaw, camera.pitch, camera.radius].every(Number.isFinite) || camera.radius <= 0) throw new TypeError('Invalid camera state');
  const projection = camera.projection ?? 'perspective', fov = camera.fov ?? 40;
  if (!['perspective','orthographic'].includes(projection) || !Number.isFinite(fov) || fov<10 || fov>120) throw new TypeError('Invalid projection or field of view');
  return {
    mode: value.mode, subMode: value.subMode, coordinateFrame: value.coordinateFrame,
    model: { position: vector(model.position, 3, 'position'), quaternion, scale, visible: model.visible },
    camera: { yaw: camera.yaw, pitch: camera.pitch, radius: camera.radius, target: vector(camera.target, 3, 'camera target'), projection, fov },
    pivot: vector(value.pivot, 3, 'pivot')
  };
}

export function createGizmoPort({ readState, writeState, now = () => performance.now() }) {
  let previous = validateGizmoState(readState());
  let previousKey = JSON.stringify(previous);
  let disposed = false, transaction = null, releasedAt = null, changedAt = now(), nextId = 1;
  const subscribers = new Set();
  const assertLive = () => { if (disposed) throw new Error('Gizmo port is disposed'); };
  const emit = (type, detail) => {
    const event = { type, version: 1, ...detail };
    for (const listener of [...subscribers]) {
      try { listener(clone(event)); } catch (error) { console.error('Gizmo subscriber failed', error); }
    }
  };
  const api = {
    version: 1,
    getState() { assertLive(); return validateGizmoState(readState()); },
    setState(value) {
      assertLive();
      const state = validateGizmoState(value);
      if (transaction) throw new Error('Cannot replace state during a local gesture');
      writeState(clone(state));
      previous = validateGizmoState(readState());
      previousKey = JSON.stringify(previous);
      emit('statechange', { source: 'host', state: previous, transactionId: null });
    },
    subscribe(listener) {
      assertLive();
      if (typeof listener !== 'function') throw new TypeError('Listener must be a function');
      subscribers.add(listener);
      return () => subscribers.delete(listener);
    },
    beginGesture() {
      assertLive();
      if (transaction) api.finishGesture();
      transaction = nextId++;
      releasedAt = null;
      changedAt = now();
      emit('gesturestart', { transactionId: transaction, state: api.getState() });
    },
    updateGesture(gesture) {
      assertLive();
      if (!transaction) throw new Error('Gesture update requires an active gesture');
      if (!gesture || typeof gesture.kind !== 'string') throw new TypeError('Invalid gesture update');
      changedAt = now();
      emit('gestureupdate', { transactionId: transaction, gesture, state: api.getState() });
    },
    releaseGesture() { if (!disposed && transaction) releasedAt = now(); },
    cancelGesture() {
      if (!transaction || disposed) return;
      const id = transaction;
      transaction = null; releasedAt = null;
      emit('gesturecancel', { transactionId: id, state: api.getState() });
    },
    finishGesture() {
      if (!transaction || disposed) return;
      api.poll();
      if (!transaction) return;
      const id = transaction;
      transaction = null; releasedAt = null;
      emit('gestureend', { transactionId: id, state: api.getState() });
    },
    action(name) { assertLive(); emit('action', { name, state: api.getState(), transactionId: transaction }); },
    poll() {
      if (disposed) return;
      const state = validateGizmoState(readState());
      const key = JSON.stringify(state);
      if (key !== previousKey) {
        previous = state; previousKey = key; changedAt = now();
        emit('statechange', { source: 'local', state, transactionId: transaction });
      }
      if (transaction && releasedAt !== null && now() - Math.max(changedAt, releasedAt) >= 160) {
        const id = transaction;
        transaction = null; releasedAt = null;
        emit('gestureend', { transactionId: id, state });
      }
    },
    dispose() { if (disposed) return; api.finishGesture(); disposed = true; subscribers.clear(); }
  };
  return api;
}
