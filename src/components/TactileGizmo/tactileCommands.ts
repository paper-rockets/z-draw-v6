// The ONE route for the transform commands (Duplicate, Delete, Undo, Views...). Select > Transform and
// View > Camera run them through runTransformHostCommand. The gizmo page keeps a private demo scene, so
// its PaperRocketsGizmo.command() calls are also turned into real engine operations here, never the demo.
// Commands with no real counterpart are switched off with a plain reason (never a silent "success").
// Move / turn / size gestures are NOT here: they travel as state changes through tactileAdapter.applyDiff.
import * as THREE from 'three';
import type { TransformTargetScope } from '../../types';
import { applyExactTransform, type ExactTransformRequest } from '../TransformGizmos/exactTransform';
import { isValidScope } from '../TransformGizmos/paperRocketsTransformRouter';

type Requires = 'none' | 'selection' | 'model' | 'lines' | 'unsupported';

export type TransformHostCommandName =
  | 'duplicate'
  | 'delete'
  | 'centre'
  | 'flip-x'
  | 'flip-y'
  | 'undo'
  | 'redo'
  | 'dropToGround'
  | 'cameraToSelection'
  | 'viewFront'
  | 'viewSide'
  | 'viewTop'
  | 'toggleProjection'
  | 'mirrorDuplicate'
  | 'faceCamera'
  | 'cardinalAlign'
  | 'stamp'
  | 'mirrorAxisX'
  | 'mirrorAxisY'
  | 'mirrorAxisZ'
  | 'sculptPush'
  | 'sculptPinch'
  | 'sculptInflate'
  | 'sculptSmooth';

export interface HostCommandInfo {
  /** Plain command name. */
  name: string;
  requires: Requires;
  enabled: boolean;
  /** Plain-words reason when disabled; empty when enabled. */
  reason: string;
}

export interface CommandHost {
  engine: any;
  /** The same checked selection scope the move/turn route uses ('none' when nothing is selected). */
  getScope: () => TransformTargetScope;
  onUndo: () => void;
  onRedo: () => void;
}

interface Def {
  name: TransformHostCommandName;
  requires: Requires;
  /** Reason shown while the requirement is not met. */
  needs: string;
  run: (h: CommandHost, scope: TransformTargetScope) => void;
}

const aboutCenter = (center: THREE.Vector3, m: THREE.Matrix4) =>
  new THREE.Matrix4().makeTranslation(center.x, center.y, center.z).multiply(m).multiply(new THREE.Matrix4().makeTranslation(-center.x, -center.y, -center.z));

/** One real transform as one undo step. Empty selections never get here. */
const transformOnce = (h: CommandHost, scope: TransformTargetScope, matrix: THREE.Matrix4) => {
  const e = h.engine;
  e.beginTransform(scope);
  e.transformController.applyTransformMatrix(matrix, scope);
  e.endTransform();
};

const UNSUPPORTED = 'Not connected to your drawing yet';
const DEFS: Def[] = [
  { name: 'duplicate', requires: 'selection', needs: 'Select something first', run: (h, s) => { h.engine.cloneSelection(s); } },
  { name: 'delete', requires: 'selection', needs: 'Select something first', run: (h, s) => { h.engine.deleteSelection(s); } },
  { name: 'centre', requires: 'selection', needs: 'Select something first', run: (h, s) => {
    const c = h.engine.getSelectionCenter(s) as THREE.Vector3;
    transformOnce(h, s, new THREE.Matrix4().makeTranslation(-c.x, -c.y, -c.z));
  } },
  { name: 'flip-x', requires: 'selection', needs: 'Select something first', run: (h, s) =>
    transformOnce(h, s, aboutCenter(h.engine.getSelectionCenter(s), new THREE.Matrix4().makeScale(-1, 1, 1))) },
  { name: 'flip-y', requires: 'selection', needs: 'Select something first', run: (h, s) =>
    transformOnce(h, s, aboutCenter(h.engine.getSelectionCenter(s), new THREE.Matrix4().makeScale(1, -1, 1))) },
  { name: 'undo', requires: 'none', needs: '', run: (h) => h.onUndo() },
  { name: 'redo', requires: 'none', needs: '', run: (h) => h.onRedo() },
  { name: 'dropToGround', requires: 'model', needs: 'Select a 3D object first', run: (h) => h.engine.snapActiveToGround('model') },
  { name: 'cameraToSelection', requires: 'selection', needs: 'Select something first', run: (h, s) => {
    const c = h.engine.getSelectionCenter(s) as THREE.Vector3;
    h.engine.setTargetPosition(c.x, c.y, c.z);
  } },
  { name: 'viewFront', requires: 'none', needs: '', run: (h) => h.engine.snapToView('front') },
  { name: 'viewSide', requires: 'none', needs: '', run: (h) => h.engine.snapToView('right') },
  { name: 'viewTop', requires: 'none', needs: '', run: (h) => h.engine.snapToView('top') },
  { name: 'toggleProjection', requires: 'none', needs: '', run: (h) => { h.engine.toggleProjectionMode(); } },
  { name: 'mirrorDuplicate', requires: 'lines', needs: 'Mirror copy works on drawn lines: select lines first', run: (h, s) => { h.engine.cloneSelectionMirrored(s, 'x'); } },
  // Honest "not connected" items: the real app has no matching operation.
  { name: 'faceCamera', requires: 'unsupported', needs: UNSUPPORTED, run: () => undefined },
  { name: 'cardinalAlign', requires: 'unsupported', needs: UNSUPPORTED, run: () => undefined },
  { name: 'stamp', requires: 'unsupported', needs: UNSUPPORTED, run: () => undefined },
  { name: 'mirrorAxisX', requires: 'unsupported', needs: 'Use Mirror in the main menu', run: () => undefined },
  { name: 'mirrorAxisY', requires: 'unsupported', needs: 'Use Mirror in the main menu', run: () => undefined },
  { name: 'mirrorAxisZ', requires: 'unsupported', needs: 'Use Mirror in the main menu', run: () => undefined },
  { name: 'sculptPush', requires: 'unsupported', needs: 'Shape sculpting is not connected (Liquify works on lines)', run: () => undefined },
  { name: 'sculptPinch', requires: 'unsupported', needs: 'Shape sculpting is not connected (Liquify works on lines)', run: () => undefined },
  { name: 'sculptInflate', requires: 'unsupported', needs: 'Shape sculpting is not connected (Liquify works on lines)', run: () => undefined },
  { name: 'sculptSmooth', requires: 'unsupported', needs: 'Shape sculpting is not connected (Liquify works on lines)', run: () => undefined },
];

const evaluateCommand = (d: Def, host: CommandHost): { enabled: boolean; reason: string } => {
  const scope = host.getScope();
  const hasSel = isValidScope(host.engine, scope);
  switch (d.requires) {
    case 'none': return { enabled: true, reason: '' };
    case 'selection': return hasSel ? { enabled: true, reason: '' } : { enabled: false, reason: d.needs };
    case 'model': return scope === 'model' && hasSel ? { enabled: true, reason: '' } : { enabled: false, reason: d.needs };
    case 'lines': return hasSel && (scope === 'selected_strokes' || scope === 'active_layer')
      ? { enabled: true, reason: '' }
      : { enabled: false, reason: d.needs };
    default: return { enabled: false, reason: d.needs };
  }
};

/** Shared command status used by both transform gizmos. */
export function getTransformHostCommandInfo(name: TransformHostCommandName, host: CommandHost): HostCommandInfo {
  const def = DEFS.find((candidate) => candidate.name === name);
  if (!def) throw new Error(`Unknown transform command: ${name}`);
  return { name: def.name, requires: def.requires, ...evaluateCommand(def, host) };
}

/** Runs one real app command through the same route for Tactile and Spatial. */
export function runTransformHostCommand(name: TransformHostCommandName, host: CommandHost): boolean {
  const def = DEFS.find((candidate) => candidate.name === name);
  if (!def || !evaluateCommand(def, host).enabled) return false;
  def.run(host, host.getScope());
  return true;
}

/** Page command names (PaperRocketsGizmo.command) that are forwarded to the same host operations. */
const PAGE_COMMAND: Record<string, TransformHostCommandName> = {
  dropToGround: 'dropToGround', recenter: 'cameraToSelection', mirrorDuplicate: 'mirrorDuplicate',
  faceCamera: 'faceCamera', cardinalAlign: 'cardinalAlign', stamp: 'stamp',
};
const PAGE_VIEW: Record<string, TransformHostCommandName> = { z: 'viewFront', x: 'viewSide', y: 'viewTop' };

export interface CommandRoute {
  dispose(): void;
}

/** Sends the gizmo page's PaperRocketsGizmo.command() calls to the real app instead of its demo scene. */
export function installHostCommands(doc: Document, api: any, host: CommandHost): CommandRoute {
  const hint = (text: string) => {
    const el = doc.getElementById('wheelStatusText');
    if (el && text) el.textContent = text;
  };

  const execute = (name: TransformHostCommandName) => {
    const state = getTransformHostCommandInfo(name, host);
    if (!state.enabled) { hint(state.reason); return; }
    runTransformHostCommand(name, host);
  };

  const original = api.command?.bind(api);
  if (original) {
    api.command = (name: string, args: unknown[] = []) => {
      if (name === 'numeric') {
        if (!applyExactTransform(host.engine, host.getScope(), args[0] as ExactTransformRequest)) {
          throw new Error('Select something first');
        }
        return null;
      }
      if (name === 'getStatus') {
        const s = original(name, args);
        return { ...s, projection: host.engine.getProjectionMode(), symmetry: [] };
      }
      const command = name === 'snapView' ? PAGE_VIEW[String(args[0])] : PAGE_COMMAND[name];
      if (command) { execute(command); return null; }
      if (name === 'setProjection') { host.engine.setProjectionMode(args[0] === 'orthographic' ? 'orthographic' : 'perspective'); return null; }
      if (name === 'setSymmetry' || name === 'setSculptMode') { hint(UNSUPPORTED); return null; }
      return original(name, args);
    };
  }

  return { dispose() { if (original) api.command = original; } };
}
