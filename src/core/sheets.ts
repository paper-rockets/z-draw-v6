import * as THREE from 'three';
import { makeSheetDots, setSheetDotsLook } from './sheetDots';

/**
 * Drawing sheets: flat surfaces that float in space like sheets of paper.
 * The engine keeps one ACTIVE sheet (the one the next line lands on); the
 * others stay in the scene as faint outlines. Lines drawn on a sheet stay
 * where they are when the sheet is moved afterwards.
 *
 * Every sheet is a mesh named 'DrawingPlaneCanvas' with userData.isDrawingPlane,
 * so all older code that recognises "the drawing canvas" keeps working.
 */

export const SHEET_NAME = 'DrawingPlaneCanvas';

export type SheetAppearance = 'grid' | 'paper';

export interface SavedSheet {
  id: string;
  position: [number, number, number];
  quaternion: [number, number, number, number];
  scale: [number, number, number];
  width: number;
  height: number;
  appearance: SheetAppearance;
  visible: boolean;
  active: boolean;
  isDefaultCanvas?: boolean;
  /** Picture traced on this sheet (data URL). */
  picture?: string;
  pictureOpacity?: number;
}

export interface SheetPose {
  position: THREE.Vector3;
  quaternion: THREE.Quaternion;
}

export const isSheet = (o: THREE.Object3D | null | undefined): o is THREE.Mesh =>
  !!o && (o as THREE.Mesh).isMesh === true && (o.userData?.isDrawingPlane === true || o.name === SHEET_NAME);

export const newSheetId = () => `sheet_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;

/** Builds the sheet surface plus its border and grid. No texture: plain colour is enough. */
export function buildSheetMesh(width: number, height: number): THREE.Mesh {
  const geometry = new THREE.PlaneGeometry(width, height, 32, 32);
  geometry.computeVertexNormals();
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();

  const material = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.85,
    metalness: 0.05,
    side: THREE.DoubleSide,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = SHEET_NAME;
  mesh.userData.isDrawingPlane = true;
  mesh.userData.sheetId = newSheetId();
  mesh.userData.sheetSize = { width, height };
  mesh.castShadow = false;
  mesh.receiveShadow = false; // owner 2026-10-22: line shadows made a grainy hatch on the sheet

  const border = new THREE.LineSegments(
    new THREE.EdgesGeometry(geometry),
    new THREE.LineBasicMaterial({ color: 0xa1a1aa, transparent: true, opacity: 0.4 })
  );
  border.name = 'DrawingPlaneWireframe';
  border.raycast = () => {};
  mesh.add(border);

  // Owner 2026-11-28: faint dots that light up near the pen (from Z Sketch 3D) instead of grid lines.
  mesh.add(makeSheetDots(width, height, 0.225));
  return mesh;
}

/** Puts a picture on a sheet. The picture shows at its own colours, not shaded by the lights. */
export function setSheetPicture(sheet: THREE.Mesh, texture: THREE.Texture, dataUrl: string, opacity = 0.6): void {
  texture.colorSpace = THREE.SRGBColorSpace;
  sheet.userData.picture = dataUrl;
  sheet.userData.pictureOpacity = opacity;
  sheet.userData.pictureTexture = texture;
}

/** Sheet colours: plain light grey normally, blue only while the sheet is the selected object (owner 2026-10-24). */
const SHEET_PLAIN_ON_DARK = { fill: '#e4e4e7', line: '#d4d4d8' };
/** Owner 2026-11-01 (T16): on a light backdrop the light grey sheet lines nearly vanished; they turn dark grey there. */
const SHEET_PLAIN_ON_LIGHT = { fill: '#3f3f46', line: '#52525b' };
let SHEET_PLAIN = SHEET_PLAIN_ON_DARK;
let onLightBackdrop = false;
export const setSheetOnLightBackdrop = (light: boolean): void => { onLightBackdrop = light; SHEET_PLAIN = light ? SHEET_PLAIN_ON_LIGHT : SHEET_PLAIN_ON_DARK; };
const SHEET_SELECTED = { fill: '#4b98ff', line: '#5299e9' };
const sheetColours = (sheet: THREE.Mesh) => (sheet.userData.selected ? SHEET_SELECTED : SHEET_PLAIN);

/** The look of the sheet you are drawing on. */
export function applyActiveLook(sheet: THREE.Mesh, appearance: SheetAppearance): void {
  const colours = sheetColours(sheet);
  const selected = !!sheet.userData.selected;
  const material = sheet.material as THREE.MeshStandardMaterial;
  const border = sheet.getObjectByName('DrawingPlaneWireframe') as THREE.LineSegments | undefined;
  const borderMat = border?.material as THREE.LineBasicMaterial | undefined;
  const grid = sheet.getObjectByName('DrawingPlaneGrid') as THREE.LineSegments | undefined;
  const picture = sheet.userData.pictureTexture as THREE.Texture | undefined;
  sheet.userData.planeAppearance = appearance;

  if (picture) {
    material.map = null;
    material.color.set('#000000');
    material.emissive.set('#ffffff');
    material.emissiveMap = picture;
    material.emissiveIntensity = 1;
    material.opacity = sheet.userData.pictureOpacity ?? 0.6;
    material.transparent = material.opacity < 0.999;
    material.depthWrite = !material.transparent;
    material.toneMapped = false;
    material.needsUpdate = true;
    if (grid) grid.visible = false;
    if (borderMat) {
      borderMat.color.set(colours.line);
      borderMat.opacity = selected ? 0.8 : 0.5;
      borderMat.transparent = true;
      borderMat.depthWrite = false;
      borderMat.toneMapped = false;
      borderMat.needsUpdate = true;
    }
    return;
  }

  const isGrid = appearance === 'grid';
  material.emissiveMap = null;
  material.color.set(isGrid ? '#000000' : sheet.userData.canvasColor || '#ffffff');
  material.emissive.set(isGrid ? colours.fill : '#000000');
  material.emissiveIntensity = 1;
  material.opacity = isGrid ? 0.05 : sheet.userData.canvasOpacity ?? 1;
  material.transparent = material.opacity < 0.999;
  material.depthWrite = !material.transparent;
  material.toneMapped = !isGrid;
  material.needsUpdate = true;
  if (borderMat) {
    borderMat.color.set(selected ? SHEET_SELECTED.line : isGrid ? SHEET_PLAIN.line : '#a1a1aa');
    borderMat.opacity = selected ? 0.8 : isGrid ? 0.45 : Math.min(0.4, material.opacity * 0.4);
    borderMat.transparent = true;
    borderMat.depthWrite = false;
    borderMat.toneMapped = false;
    borderMat.needsUpdate = true;
  }
  if (grid) {
    grid.visible = isGrid;
    setSheetDotsLook(grid, colours.line, selected ? 0.18 : onLightBackdrop ? 0.32 : 0.14);
  }
}

/** Sheets you are not drawing on: just a faint outline (pictures stay faintly visible). */
export function applyInactiveLook(sheet: THREE.Mesh): void {
  const material = sheet.material as THREE.MeshStandardMaterial;
  const border = sheet.getObjectByName('DrawingPlaneWireframe') as THREE.LineSegments | undefined;
  const borderMat = border?.material as THREE.LineBasicMaterial | undefined;
  const grid = sheet.getObjectByName('DrawingPlaneGrid');
  const picture = sheet.userData.pictureTexture as THREE.Texture | undefined;
  if (picture) {
    material.emissiveMap = picture;
    material.color.set('#000000');
    material.emissive.set('#ffffff');
    // Pictures stay readable as floating references while you draw elsewhere.
    material.opacity = (sheet.userData.pictureOpacity ?? 0.6) * 0.75;
  } else {
    material.emissiveMap = null;
    material.color.set('#000000');
    material.emissive.set(sheetColours(sheet).fill);
    material.opacity = 0.012;
  }
  material.transparent = true;
  material.depthWrite = false;
  material.toneMapped = false;
  material.needsUpdate = true;
  if (grid) grid.visible = false;
  if (borderMat) {
    borderMat.color.set(sheetColours(sheet).line);
    borderMat.opacity = 0.16;
    borderMat.transparent = true;
    borderMat.depthWrite = false;
    borderMat.needsUpdate = true;
  }
}

/**
 * Where a new sheet goes: through the point the view is centred on, facing you.
 * Looking roughly level gives an upright sheet; looking steeply down (or up)
 * gives a flat one like a table top. Returns a WORLD pose.
 */
export function smartSheetPose(camera: THREE.Camera, center: THREE.Vector3): SheetPose & { flat: boolean } {
  const forward = camera.getWorldDirection(new THREE.Vector3());
  const level = new THREE.Vector3(forward.x, 0, forward.z);
  if (level.lengthSq() < 1e-6) {
    // Straight down or up: use the camera's own up direction to orient the sheet.
    level.set(0, 1, 0).applyQuaternion(camera.getWorldQuaternion(new THREE.Quaternion()));
    level.y = 0;
    if (level.lengthSq() < 1e-6) level.set(0, 0, -1);
  }
  level.normalize();
  const flat = Math.abs(forward.y) > Math.sin(THREE.MathUtils.degToRad(50));

  const z = new THREE.Vector3();
  const y = new THREE.Vector3();
  if (flat) {
    z.set(0, forward.y < 0 ? 1 : -1, 0); // faces the camera
    y.copy(level); // top edge points away from you
  } else {
    z.copy(level).negate(); // faces the camera
    y.set(0, 1, 0);
  }
  const x = new THREE.Vector3().crossVectors(y, z).normalize();
  y.crossVectors(z, x).normalize();
  const quaternion = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
  return { position: center.clone(), quaternion, flat };
}

/** Same idea, used for "Face me": keeps the sheet where it is and turns it toward the camera. */
export function faceCameraQuaternion(camera: THREE.Camera, center: THREE.Vector3): THREE.Quaternion {
  return smartSheetPose(camera, center).quaternion;
}

/** Converts a world pose to the parent's local space and applies it. */
export function setWorldPose(sheet: THREE.Object3D, pose: SheetPose): void {
  const parent = sheet.parent;
  if (parent) {
    parent.updateMatrixWorld(true);
    const inv = new THREE.Matrix4().copy(parent.matrixWorld).invert();
    sheet.position.copy(pose.position).applyMatrix4(inv);
    const parentQ = parent.getWorldQuaternion(new THREE.Quaternion());
    sheet.quaternion.copy(parentQ.invert().multiply(pose.quaternion));
  } else {
    sheet.position.copy(pose.position);
    sheet.quaternion.copy(pose.quaternion);
  }
  sheet.updateMatrixWorld(true);
}

/** Screen corners of a sheet in container pixels, or null when part of it is behind the camera. */
export function sheetScreenCorners(sheet: THREE.Mesh, camera: THREE.Camera, width: number, height: number): THREE.Vector2[] | null {
  sheet.updateMatrixWorld(true);
  if (!sheet.geometry.boundingBox) sheet.geometry.computeBoundingBox();
  const box = sheet.geometry.boundingBox!;
  const out: THREE.Vector2[] = [];
  const corners = [
    [box.min.x, box.min.y], [box.max.x, box.min.y], [box.max.x, box.max.y], [box.min.x, box.max.y],
  ];
  for (const [cx, cy] of corners) {
    const p = new THREE.Vector3(cx, cy, 0).applyMatrix4(sheet.matrixWorld).project(camera);
    if (p.z > 1 || p.z < -1) return null;
    out.push(new THREE.Vector2((p.x + 1) * 0.5 * width, (1 - p.y) * 0.5 * height));
  }
  return out;
}

function distanceToSegment(px: number, py: number, a: THREE.Vector2, b: THREE.Vector2): number {
  const dx = b.x - a.x, dy = b.y - a.y;
  const len = dx * dx + dy * dy;
  const t = len > 0 ? Math.max(0, Math.min(1, ((px - a.x) * dx + (py - a.y) * dy) / len)) : 0;
  return Math.hypot(px - (a.x + t * dx), py - (a.y + t * dy));
}

/** True when a screen point (container pixels) is on or near the sheet's border. */
export function isNearSheetBorder(
  sheet: THREE.Mesh, camera: THREE.Camera, width: number, height: number, px: number, py: number, tolerance: number
): boolean {
  if (!sheet.visible) return false;
  const corners = sheetScreenCorners(sheet, camera, width, height);
  if (!corners) return false;
  // Seen nearly edge-on, the sheet is a thin line across the view: grabbing it there
  // would steal ordinary camera drags, so only a sheet with real area on screen can be grabbed.
  let area = 0;
  for (let i = 0; i < 4; i++) {
    const a = corners[i], b = corners[(i + 1) % 4];
    area += a.x * b.y - b.x * a.y;
  }
  if (Math.abs(area) / 2 < width * height * 0.03) return false;
  let best = Infinity;
  for (let i = 0; i < 4; i++) best = Math.min(best, distanceToSegment(px, py, corners[i], corners[(i + 1) % 4]));
  return best <= tolerance;
}

/**
 * How far a screen point (container pixels) is from a sheet's outline on screen: 0 inside it.
 * Seen edge-on a sheet is only a thin line, which a tap ray slips past; this still finds it.
 */
export function sheetScreenDistance(
  sheet: THREE.Mesh, camera: THREE.Camera, width: number, height: number, px: number, py: number
): number {
  if (!sheet.visible) return Infinity;
  const corners = sheetScreenCorners(sheet, camera, width, height);
  if (!corners) return Infinity;
  let sign = 0, inside = true, best = Infinity;
  for (let i = 0; i < 4; i++) {
    const a = corners[i], b = corners[(i + 1) % 4];
    best = Math.min(best, distanceToSegment(px, py, a, b));
    const cross = (b.x - a.x) * (py - a.y) - (b.y - a.y) * (px - a.x);
    if (cross !== 0) {
      if (sign === 0) sign = Math.sign(cross);
      else if (Math.sign(cross) !== sign) inside = false;
    }
  }
  return inside && sign !== 0 ? 0 : best;
}

/** Faint camera-facing outline that shows where an Open Air line lands. */
export function buildAirGhost(): THREE.Group {
  const group = new THREE.Group();
  group.name = 'OpenAirGhostSheet';
  group.userData.isHelper = true;
  const fill = new THREE.Mesh(
    new THREE.PlaneGeometry(1, 1),
    new THREE.MeshBasicMaterial({ color: '#4b98ff', transparent: true, opacity: 0.035, depthWrite: false, side: THREE.DoubleSide, toneMapped: false })
  );
  fill.raycast = () => {};
  fill.userData.isHelper = true;
  const edge = new THREE.LineSegments(
    new THREE.EdgesGeometry(new THREE.PlaneGeometry(1, 1)),
    new THREE.LineBasicMaterial({ color: '#5299e9', transparent: true, opacity: 0.35, depthWrite: false, toneMapped: false })
  );
  edge.raycast = () => {};
  group.add(fill, edge);
  group.visible = false;
  group.renderOrder = 1;
  return group;
}

/** Shrinks a picture to at most `maxSide` pixels so saves and tablet memory stay small. */
export function shrinkPicture(dataUrl: string, maxSide = 1600): Promise<{ dataUrl: string; image: HTMLImageElement | HTMLCanvasElement; aspect: number }> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const w = img.naturalWidth || 1, h = img.naturalHeight || 1;
      const scale = Math.min(1, maxSide / Math.max(w, h));
      if (scale >= 1) { resolve({ dataUrl, image: img, aspect: w / h }); return; }
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(w * scale);
      canvas.height = Math.round(h * scale);
      canvas.getContext('2d')?.drawImage(img, 0, 0, canvas.width, canvas.height);
      const png = dataUrl.startsWith('data:image/png');
      resolve({ dataUrl: canvas.toDataURL(png ? 'image/png' : 'image/jpeg', 0.9), image: canvas, aspect: w / h });
    };
    img.onerror = () => reject(new Error('Picture could not be read'));
    img.src = dataUrl;
  });
}
