// Part of StudioEngine, moved out of studioEngine.ts to keep that file small.
// Each function runs as an engine method: studioEngine.ts calls it with .call(this, ...).
import type { StudioEngine, UnifiedHistoryEntry } from './studioEngine';
import * as THREE from 'three';
import { PlanePreset, presetQuaternion } from './sheetPresets';
import { SavedSheet, SheetAppearance, SheetPose, applyActiveLook, applyInactiveLook, buildAirGhost, buildSheetMesh, faceCameraQuaternion, isNearSheetBorder, isSheet, sheetScreenDistance, setSheetPicture, setWorldPose, shrinkPicture, smartSheetPose } from './sheets';

/** Where a sheet is, for undo. `scale` is there only when its size matters (sheet marks resize). */
export type SheetUndoPose = { position: [number, number, number]; quaternion: [number, number, number, number]; scale?: [number, number, number] };

export function getDrawingPlane(this: StudioEngine): THREE.Mesh | null {
  return this.drawingPlaneMesh;
}

export function setDrawingPlaneRotation(this: StudioEngine, quaternion: [number, number, number, number]): void {
  const plane = this.drawingPlaneMesh;
  if (!plane) return;
  plane.quaternion.fromArray(quaternion).normalize();
  plane.updateMatrixWorld(true);
  this.markDirty();
}

export function commitDrawingPlaneRotation(this: StudioEngine, before: [number, number, number, number]): void {
  const plane = this.drawingPlaneMesh;
  if (!plane) return;
  this.commitSheetTransform({ position: plane.position.toArray() as [number, number, number], quaternion: [...before] });
}

/** Every drawing sheet in the scene, in the order they were made. */
export function getSheets(this: StudioEngine): THREE.Mesh[] {
  return this.modelRoot.children.filter(isSheet) as THREE.Mesh[];
}

/** Count, which one is active (1-based) and whether it carries a picture. */
export function getSheetInfo(this: StudioEngine): { count: number; index: number; hasPicture: boolean; pictureOpacity: number } {
  const sheets = this.getSheets();
  const active = this.drawingPlaneMesh;
  return {
    count: sheets.length,
    index: active ? sheets.indexOf(active) + 1 : 0,
    hasPicture: Boolean(active?.userData.pictureTexture),
    pictureOpacity: active?.userData.pictureOpacity ?? 0.6,
  };
}

export function notifySheetsChanged(this: StudioEngine): void {
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('zd:sheets-changed'));
}

/** Makes `sheet` the one lines land on; the rest turn into faint outlines and stop catching the pen. */
export function setActiveSheet(this: StudioEngine, sheet: THREE.Mesh | null): void {
  const sheets = this.getSheets();
  const next = sheet && sheets.includes(sheet) ? sheet : sheets[sheets.length - 1] || null;
  this.drawingPlaneMesh = next;
  this.targetMeshes = this.targetMeshes.filter((m) => !isSheet(m));
  if (next && next.visible) this.targetMeshes.push(next);
  sheets.forEach((s) => {
    if (s === next) applyActiveLook(s, (s.userData.planeAppearance as SheetAppearance) || 'grid');
    else applyInactiveLook(s);
  });
  this.markDirty();
  this.notifyModelsChanged();
  this.notifySheetsChanged();
}

/** Steps to the next (or previous) sheet. */
export function cycleActiveSheet(this: StudioEngine, step: 1 | -1 = 1): void {
  const sheets = this.getSheets();
  if (sheets.length < 2) return;
  const at = this.drawingPlaneMesh ? sheets.indexOf(this.drawingPlaneMesh) : -1;
  this.setActiveSheet(sheets[(at + step + sheets.length) % sheets.length]);
}

/**
 * The visible sheet under a screen point (normalized -1..1), active or not.
 * `radiusPx` also accepts a sheet whose outline is that close on screen (a sheet seen edge-on).
 */
export function pickSheetAt(this: StudioEngine, ndcX: number, ndcY: number, radiusPx = 0): THREE.Mesh | null {
  const sheets = this.getSheets().filter((s) => s.visible);
  if (sheets.length === 0) return null;
  this.raycaster.setFromCamera(new THREE.Vector2(ndcX, ndcY), this.camera);
  const hit = this.raycaster.intersectObjects(sheets, false)[0];
  if (hit) return hit.object as THREE.Mesh;
  let best: THREE.Mesh | null = null;
  let bestDist = radiusPx;
  for (const sheet of sheets) {
    const d = this.sheetDistanceAt(sheet, ndcX, ndcY);
    if (d <= bestDist) { bestDist = d; best = sheet; }
  }
  return best;
}

/** Screen distance in pixels from a point (normalized -1..1) to a sheet's outline. */
export function sheetDistanceAt(this: StudioEngine, sheet: THREE.Mesh, ndcX: number, ndcY: number): number {
  const w = this.container.clientWidth, h = this.container.clientHeight;
  return sheetScreenDistance(sheet, this.camera, w, h, (ndcX + 1) * 0.5 * w, (1 - ndcY) * 0.5 * h);
}

/** True when a point in container pixels lies on or near the active sheet's border. */
export function isNearActiveSheetBorder(this: StudioEngine, px: number, py: number, tolerancePx = 30): boolean {
  const sheet = this.drawingPlaneMesh;
  if (!sheet) return false;
  return isNearSheetBorder(sheet, this.camera, this.container.clientWidth, this.container.clientHeight, px, py, tolerancePx);
}

export function addSheetToScene(this: StudioEngine, sheet: THREE.Mesh): void {
  this.modelRoot.add(sheet);
  try { this.fastRaycaster.updateMeshBVH(sheet); } catch (_) {}
}

/** Puts a removed sheet back (undo of delete, redo of add) and makes it active. */
export function attachSheet(this: StudioEngine, sheet: THREE.Mesh): void {
  if (!sheet.parent) this.addSheetToScene(sheet);
  this.setActiveSheet(sheet);
}

/** Takes a sheet out of the scene but keeps it for undo. */
export function detachSheet(this: StudioEngine, sheet: THREE.Mesh): void {
  if (sheet.parent) sheet.parent.remove(sheet);
  this.targetMeshes = this.targetMeshes.filter((m) => m !== sheet);
  if (this.activeSelectedModelId === sheet.uuid) this.setActiveSelectedModel(null);
  this.setActiveSheet(this.drawingPlaneMesh === sheet ? null : this.drawingPlaneMesh);
}

export function pushSheetHistory(this: StudioEngine, entry: UnifiedHistoryEntry): void {
  this.historyUndoStack.push(entry);
  this.historyRedoStack = [];
  this.redoStack = [];
  this.notifyHistory();
  this.markDirty();
}

/** Default size of a new sheet, grown or shrunk with how far away the view is. */
export function newSheetScale(this: StudioEngine, center: THREE.Vector3): number {
  const camPos = this.camera.getWorldPosition(new THREE.Vector3());
  return THREE.MathUtils.clamp(camPos.distanceTo(center) / 7.85, 0.35, 3);
}

/**
 * New sheet: placed through the point the view is centred on, facing you
 * (upright, or flat when you look steeply down). It becomes the active sheet.
 */
export function addSheet(this: StudioEngine): THREE.Mesh {
  const center = this.cameraTarget.clone();
  const pose = smartSheetPose(this.camera, center);
  const k = this.newSheetScale(center);
  const sheet = pose.flat ? buildSheetMesh(3.6 * k, 2.7 * k) : buildSheetMesh(2.7 * k, 3.6 * k);
  this.placeNewSheet(sheet, pose);
  applyActiveLook(sheet, 'grid');
  this.addSheetToScene(sheet);
  this.setActiveSheet(sheet);
  this.pushSheetHistory({ kind: 'sheet-add', sheet, timestamp: Date.now() });
  return sheet;
}

/**
 * Puts the active sheet at an exact spot and size (used by the guided tour right after it adds a sheet):
 * `facing` is the direction its face looks, sizes are in drawing units.
 */
export function fitActiveSheet(this: StudioEngine, center: THREE.Vector3, facing: THREE.Vector3, width: number, height: number): void {
  const sheet = this.drawingPlaneMesh;
  if (!sheet) return;
  const quaternion = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), facing.clone().normalize());
  const worldCenter = center.clone().applyMatrix4(this.modelRoot.matrixWorld);
  setWorldPose(sheet, { position: worldCenter, quaternion });
  const size = sheet.userData.sheetSize || { width: 2.7, height: 3.6 };
  sheet.scale.set(width / size.width, height / size.height, 1);
  sheet.updateMatrixWorld(true);
  try { this.fastRaycaster.updateMeshBVH(sheet); } catch (_) {}
  this.markDirty();
}

/** A sheet with a picture on it, to trace over. */
export async function addPictureSheet(this: StudioEngine, dataUrl: string): Promise<THREE.Mesh | null> {
  try {
    const picture = await shrinkPicture(dataUrl);
    const texture = new THREE.Texture(picture.image as any);
    texture.needsUpdate = true;
    const center = this.cameraTarget.clone();
    const pose = smartSheetPose(this.camera, center);
    const k = this.newSheetScale(center);
    const height = (picture.aspect >= 1 ? 2.4 : 3.2) * k;
    const sheet = buildSheetMesh(Math.min(height * picture.aspect, 5 * k), height);
    setSheetPicture(sheet, texture, picture.dataUrl, 0.6);
    this.placeNewSheet(sheet, pose);
    applyActiveLook(sheet, 'paper');
    this.addSheetToScene(sheet);
    this.setActiveSheet(sheet);
    this.pushSheetHistory({ kind: 'sheet-add', sheet, timestamp: Date.now() });
    return sheet;
  } catch (err) {
    console.warn('Could not put the picture on a sheet:', err);
    return null;
  }
}

/** Places a new sheet; a sheet in exactly the same spot is nudged toward you so both stay visible. */
export function placeNewSheet(this: StudioEngine, sheet: THREE.Mesh, pose: SheetPose): void {
  this.modelRoot.add(sheet);
  // Same flat plane as an existing sheet (even if shifted sideways) counts as a clash.
  const normal = new THREE.Vector3(0, 0, 1).applyQuaternion(pose.quaternion);
  const clash = this.getSheets().some((s) => s !== sheet &&
    Math.abs(normal.dot(pose.position.clone().sub(s.getWorldPosition(new THREE.Vector3())))) < 0.05 &&
    s.getWorldQuaternion(new THREE.Quaternion()).angleTo(pose.quaternion) < 0.05);
  if (clash) {
    const toward = new THREE.Vector3(0, 0, 1).applyQuaternion(pose.quaternion);
    pose.position.addScaledVector(toward, 0.5);
  }
  setWorldPose(sheet, pose);
  this.modelRoot.remove(sheet);
}

/**
 * Clone (owner 2026-11-30): a copy of the active sheet (its size, look and picture, not the lines drawn on it), a little
 * to the right and toward you. It becomes the active sheet, and the picked one if the old one was. One undo step.
 */
export function cloneActiveSheet(this: StudioEngine): THREE.Mesh | null {
  const from = this.drawingPlaneMesh;
  if (!from) return null;
  const size = from.userData.sheetSize || { width: 2.7, height: 3.6 };
  const sheet = buildSheetMesh(size.width, size.height);
  for (const key of ['planeAppearance', 'canvasColor', 'canvasOpacity', 'picture', 'pictureOpacity', 'pictureTexture']) {
    if (from.userData[key] !== undefined) sheet.userData[key] = from.userData[key];
  }
  sheet.scale.copy(from.scale);
  from.updateWorldMatrix(true, false);
  const position = from.getWorldPosition(new THREE.Vector3());
  const quaternion = from.getWorldQuaternion(new THREE.Quaternion());
  const across = new THREE.Vector3(1, 0, 0).applyQuaternion(quaternion);
  const toward = new THREE.Vector3(0, 0, 1).applyQuaternion(quaternion);
  const eye = this.camera.getWorldPosition(new THREE.Vector3()).sub(position);
  if (toward.dot(eye) < 0) toward.negate();
  if (across.dot(new THREE.Vector3(1, 0, 0).applyQuaternion(this.camera.getWorldQuaternion(new THREE.Quaternion()))) < 0) across.negate();
  const width = size.width * from.getWorldScale(new THREE.Vector3()).x;
  position.addScaledVector(across, width * 0.25).addScaledVector(toward, 0.3);
  this.modelRoot.add(sheet);
  setWorldPose(sheet, { position, quaternion });
  this.modelRoot.remove(sheet);
  const picked = this.activeSelectedModelId === from.uuid;
  applyActiveLook(sheet, (sheet.userData.planeAppearance as SheetAppearance) || 'grid');
  this.addSheetToScene(sheet);
  this.setActiveSheet(sheet);
  if (picked) this.setActiveSelectedModel(sheet.uuid);
  this.pushSheetHistory({ kind: 'sheet-add', sheet, timestamp: Date.now() });
  return sheet;
}

/** Removes the active sheet (one undo step). The last sheet is never deleted; hide it instead. */
export function deleteActiveSheet(this: StudioEngine): boolean {
  const sheet = this.drawingPlaneMesh;
  if (!sheet || this.getSheets().length < 2) return false;
  this.detachSheet(sheet);
  this.pushSheetHistory({ kind: 'sheet-remove', sheet, timestamp: Date.now() });
  return true;
}

/** Turns the active sheet to face you where it stands (one undo step). */
export function faceActiveSheetToCamera(this: StudioEngine): void {
  const sheet = this.drawingPlaneMesh;
  if (!sheet) return;
  const before = this.getActiveSheetPose();
  const worldPos = sheet.getWorldPosition(new THREE.Vector3());
  setWorldPose(sheet, { position: worldPos, quaternion: faceCameraQuaternion(this.camera, worldPos) });
  this.markDirty();
  if (before) this.commitSheetTransform(before);
}

/** Turns the active sheet onto the ground, front or side plane, keeping its centre. */
export function setActiveSheetPlane(this: StudioEngine, kind: PlanePreset): void {
  const sheet = this.drawingPlaneMesh;
  if (!sheet) return;
  const before = this.getActiveSheetPose();
  const worldPos = sheet.getWorldPosition(new THREE.Vector3());
  setWorldPose(sheet, { position: worldPos, quaternion: presetQuaternion(kind) });
  try { this.fastRaycaster.updateMeshBVH(sheet); } catch (_) {}
  this.markDirty();
  if (before) this.commitSheetTransform(before);
}

export function setActiveSheetPictureOpacity(this: StudioEngine, opacity: number): void {
  const sheet = this.drawingPlaneMesh;
  if (!sheet?.userData.pictureTexture) return;
  sheet.userData.pictureOpacity = THREE.MathUtils.clamp(opacity, 0.05, 1);
  applyActiveLook(sheet, (sheet.userData.planeAppearance as SheetAppearance) || 'paper');
  this.markDirty();
  this.onAutoSaveTrigger?.('sheet_picture');
}

/** Position and turn of the active sheet, for undo. */
export function getActiveSheetPose(this: StudioEngine): SheetUndoPose | null {
  const sheet = this.drawingPlaneMesh;
  if (!sheet) return null;
  return {
    position: sheet.position.toArray() as [number, number, number],
    quaternion: sheet.quaternion.toArray() as [number, number, number, number],
    scale: sheet.scale.toArray() as [number, number, number],
  };
}

export function applySheetPose(this: StudioEngine, sheet: THREE.Mesh, pose: SheetUndoPose): void {
  sheet.position.fromArray(pose.position);
  sheet.quaternion.fromArray(pose.quaternion).normalize();
  if (pose.scale) sheet.scale.fromArray(pose.scale);
  sheet.updateMatrixWorld(true);
  if (sheet.parent && this.drawingPlaneMesh !== sheet) this.setActiveSheet(sheet);
  this.markDirty();
}

/** Records one undo step for a sheet move/turn/resize that started at `before`. */
export function commitSheetTransform(this: StudioEngine, before: SheetUndoPose): void {
  const sheet = this.drawingPlaneMesh;
  const after = this.getActiveSheetPose();
  if (!sheet || !after) return;
  const resized = !!before.scale && sheet.scale.distanceTo(new THREE.Vector3().fromArray(before.scale)) > 1e-5;
  const moved = sheet.position.distanceTo(new THREE.Vector3().fromArray(before.position)) > 1e-5 ||
    sheet.quaternion.angleTo(new THREE.Quaternion().fromArray(before.quaternion)) > 1e-5;
  if (!moved && !resized) return;
  // The size is part of the step only when this step changed it: undoing a move never undoes Tall / Square / Wide.
  const keep = (p: SheetUndoPose): SheetUndoPose => (resized ? p : { position: p.position, quaternion: p.quaternion });
  this.pushSheetHistory({ kind: 'sheet-transform', sheet, before: keep(before), after: keep(after), timestamp: Date.now() });
}

/** Slides the active sheet with a finger: it follows the finger and keeps its distance from you. */
export function moveActiveSheetByPixels(this: StudioEngine, dxPx: number, dyPx: number): void {
  const sheet = this.drawingPlaneMesh;
  if (!sheet) return;
  const w = this.container.clientWidth || 1, h = this.container.clientHeight || 1;
  const world = sheet.getWorldPosition(new THREE.Vector3());
  const ndc = world.clone().project(this.camera);
  ndc.x += (dxPx * 2) / w;
  ndc.y -= (dyPx * 2) / h;
  const next = ndc.unproject(this.camera);
  setWorldPose(sheet, { position: next, quaternion: sheet.getWorldQuaternion(new THREE.Quaternion()) });
  this.markDirty();
}

/**
 * Two-finger turn of the active sheet: `twist` spins it on the screen,
 * `rollX`/`rollY` (pixels) tip it like rolling a ball, `pull` (pixels) brings it nearer.
 */
export function turnActiveSheet(this: StudioEngine, twist: number, rollX: number, rollY: number, pull: number): void {
  const sheet = this.drawingPlaneMesh;
  if (!sheet) return;
  const camQ = this.camera.getWorldQuaternion(new THREE.Quaternion());
  const right = new THREE.Vector3(1, 0, 0).applyQuaternion(camQ);
  const up = new THREE.Vector3(0, 1, 0).applyQuaternion(camQ);
  const back = new THREE.Vector3(0, 0, 1).applyQuaternion(camQ);
  const k = Math.PI / 360;
  const delta = new THREE.Quaternion().setFromAxisAngle(back, -twist)
    .multiply(new THREE.Quaternion().setFromAxisAngle(right, rollY * k))
    .multiply(new THREE.Quaternion().setFromAxisAngle(up, rollX * k));
  const worldQ = delta.multiply(sheet.getWorldQuaternion(new THREE.Quaternion()));
  const pos = sheet.getWorldPosition(new THREE.Vector3());
  if (pull !== 0) {
    const camPos = this.camera.getWorldPosition(new THREE.Vector3());
    const dist = camPos.distanceTo(pos);
    const step = pull * dist * 0.0015;
    const nextDist = THREE.MathUtils.clamp(dist - step, 1.2, 200);
    const away = pos.clone().sub(camPos).normalize();
    pos.copy(camPos).addScaledVector(away, nextDist);
  }
  setWorldPose(sheet, { position: pos, quaternion: worldQ });
  this.markDirty();
}

/** Turning snaps to these steps when it ends within SNAP_NEAR of one (otherwise the free angle stays). */
const SNAP_STEP = THREE.MathUtils.degToRad(15);
const SNAP_NEAR = THREE.MathUtils.degToRad(5);

/**
 * Spins the active sheet flat in its own surface, about its middle.
 * A positive angle turns it clockwise on screen (same as Math.atan2 in screen pixels).
 */
export function spinActiveSheet(this: StudioEngine, radians: number): void {
  const sheet = this.drawingPlaneMesh;
  if (!sheet || Math.abs(radians) < 1e-6) return;
  const center = sheet.getWorldPosition(new THREE.Vector3());
  const normal = new THREE.Vector3(0, 0, 1).applyQuaternion(sheet.getWorldQuaternion(new THREE.Quaternion()));
  const toCamera = this.camera.getWorldPosition(new THREE.Vector3()).sub(center);
  if (normal.dot(toCamera) < 0) normal.negate();
  const m = new THREE.Matrix4().makeTranslation(center.x, center.y, center.z)
    .multiply(new THREE.Matrix4().makeRotationAxis(normal, -radians))
    .multiply(new THREE.Matrix4().makeTranslation(-center.x, -center.y, -center.z));
  this.transformController.applyTransformMatrix(m, 'sheet');
}

/**
 * End of a joystick / Turn gesture on the sheet: angles close to a 15 degree step click onto it,
 * the pen can hit the sheet in its new place, and the move becomes one undo step.
 */
export function finishSheetTransform(this: StudioEngine, before: { position: [number, number, number]; quaternion: [number, number, number, number] } | null): void {
  const sheet = this.drawingPlaneMesh;
  if (!sheet) return;
  const worldQ = sheet.getWorldQuaternion(new THREE.Quaternion());
  const euler = new THREE.Euler().setFromQuaternion(worldQ, 'YXZ');
  // In 'YXZ' order z is the spin in the sheet's own surface (never tips it); x and y are its tilt,
  // which only clicks in when both are already close, so a spin alone never tips the sheet.
  const near = (a: number) => Math.round(a / SNAP_STEP) * SNAP_STEP;
  const close = (a: number) => Math.abs(a - near(a)) < SNAP_NEAR && Math.abs(a - near(a)) > 1e-6;
  let snapped = false;
  if (close(euler.z)) { euler.z = near(euler.z); snapped = true; }
  const tiltOff = (a: number) => Math.abs(a - near(a)) < SNAP_NEAR;
  const parentQ = sheet.parent ? sheet.parent.getWorldQuaternion(new THREE.Quaternion()) : new THREE.Quaternion();
  const normalNow = new THREE.Vector3(0, 0, 1).applyQuaternion(worldQ);
  const normalBefore = before ? new THREE.Vector3(0, 0, 1).applyQuaternion(parentQ.multiply(new THREE.Quaternion().fromArray(before.quaternion))) : normalNow;
  const tilted = normalNow.angleTo(normalBefore) > THREE.MathUtils.degToRad(0.5);
  if (tilted && tiltOff(euler.x) && tiltOff(euler.y) && (close(euler.x) || close(euler.y))) { euler.x = near(euler.x); euler.y = near(euler.y); snapped = true; }
  if (snapped) setWorldPose(sheet, { position: sheet.getWorldPosition(new THREE.Vector3()), quaternion: new THREE.Quaternion().setFromEuler(euler) });
  try { this.fastRaycaster.updateMeshBVH(sheet); } catch (_) {}
  this.markDirty();
  if (before) this.commitSheetTransform(before);
}

/** Shows the Open Air outline at the depth the line will land on. */
export function showAirGhost(this: StudioEngine, depthOffset: number): void {
  if (!this.airGhost) {
    this.airGhost = buildAirGhost();
    this.helperRoot.add(this.airGhost);
  }
  const ghost = this.airGhost;
  const normal = this.camera.getWorldDirection(new THREE.Vector3()).negate();
  const center = this.cameraTarget.clone().addScaledVector(normal, depthOffset);
  ghost.position.copy(center);
  ghost.quaternion.copy(this.camera.getWorldQuaternion(new THREE.Quaternion()));
  const camPos = this.camera.getWorldPosition(new THREE.Vector3());
  const persp = this.camera as THREE.PerspectiveCamera;
  const viewH = persp.isPerspectiveCamera
    ? 2 * camPos.distanceTo(center) * Math.tan(THREE.MathUtils.degToRad(persp.fov / 2))
    : 6;
  const aspect = (this.container.clientWidth || 1) / (this.container.clientHeight || 1);
  ghost.scale.set(viewH * 0.72 * Math.min(aspect, 1.6), viewH * 0.72, 1);
  ghost.visible = true;
  this.markDirty();
}

export function hideAirGhost(this: StudioEngine): void {
  if (this.airGhost?.visible) {
    this.airGhost.visible = false;
    this.markDirty();
  }
}

/** Data for every sheet, for the project file. */
export function exportSheets(this: StudioEngine): SavedSheet[] {
  return this.getSheets().map((sheet) => {
    const size = sheet.userData.sheetSize || { width: 2.7, height: 3.6 };
    return {
      id: sheet.userData.sheetId || sheet.uuid,
      position: sheet.position.toArray() as [number, number, number],
      quaternion: sheet.quaternion.toArray() as [number, number, number, number],
      scale: sheet.scale.toArray() as [number, number, number],
      width: size.width,
      height: size.height,
      appearance: (sheet.userData.planeAppearance as SheetAppearance) || 'grid',
      visible: sheet.visible,
      active: sheet === this.drawingPlaneMesh,
      isDefaultCanvas: Boolean(sheet.userData.isDefaultCanvas),
      picture: sheet.userData.picture,
      pictureOpacity: sheet.userData.pictureOpacity,
    };
  });
}

/** Rebuilds the saved sheets, replacing the ones on screen. */
export async function restoreSheets(this: StudioEngine, saved: SavedSheet[]): Promise<void> {
  this.getSheets().forEach((s) => this.modelRoot.remove(s));
  this.targetMeshes = this.targetMeshes.filter((m) => !isSheet(m));
  this.drawingPlaneMesh = null;
  let active: THREE.Mesh | null = null;
  for (const data of saved) {
    if (!data || !Array.isArray(data.position) || !Array.isArray(data.quaternion)) continue;
    const sheet = buildSheetMesh(data.width || 2.7, data.height || 3.6);
    sheet.userData.sheetId = data.id || sheet.userData.sheetId;
    sheet.userData.isDefaultCanvas = Boolean(data.isDefaultCanvas);
    if (data.picture) {
      try {
        const picture = await shrinkPicture(data.picture);
        const texture = new THREE.Texture(picture.image as any);
        texture.needsUpdate = true;
        setSheetPicture(sheet, texture, picture.dataUrl, data.pictureOpacity ?? 0.6);
      } catch (_) { /* a broken picture leaves a plain sheet */ }
    }
    sheet.position.fromArray(data.position);
    sheet.quaternion.fromArray(data.quaternion);
    if (Array.isArray(data.scale)) sheet.scale.fromArray(data.scale);
    sheet.visible = data.visible !== false;
    sheet.userData.planeAppearance = data.appearance || 'grid';
    this.addSheetToScene(sheet);
    if (data.active) active = sheet;
  }
  this.setActiveSheet(active);
}

/** True when the person made sheets themselves (then loading a model keeps them). */
export function hasUserSheets(this: StudioEngine): boolean {
  return this.getSheets().some((s) => !s.userData.isDefaultCanvas);
}
