/**
 * sheetRects.ts
 * Drawing sheets for the WebGPU path tracer (RAYTRACE_PLAN.md Step 1).
 * Each sheet goes to the GPU as a flat matte rectangle: centre + two half-edge
 * vectors + paper colour, 64 bytes each (matches WGSL struct SheetRect).
 */

import * as THREE from 'three';

export interface SheetRectInput {
  center: [number, number, number];
  /** Centre to the middle of the right edge (half the width, along the sheet). */
  halfU: [number, number, number];
  /** Centre to the middle of the top edge (half the height, along the sheet). */
  halfV: [number, number, number];
  color: [number, number, number];
}

export const SHEET_RECT_BYTES = 64;

/** Packs sheets into the 64-byte-per-sheet layout. Always at least one slot so the binding is never empty. */
export function packSheetRects(sheets: SheetRectInput[]): ArrayBuffer {
  const data = new ArrayBuffer(Math.max(1, sheets.length) * SHEET_RECT_BYTES);
  const f32 = new Float32Array(data);
  sheets.forEach((s, i) => {
    const base = i * 16;
    f32.set(s.center, base + 0);
    f32.set(s.halfU, base + 4);
    f32.set(s.halfV, base + 8);
    f32.set(s.color, base + 12);
  });
  return data;
}

/**
 * Turns the app's sheet meshes (PlaneGeometry in local XY) into rectangles.
 * `space` is the inverse of the frame the lines are given in, so sheets and
 * lines line up (pass strokeRoot.matrixWorld inverted; identity = world).
 */
export function sheetRectsFromMeshes(meshes: THREE.Mesh[], space?: THREE.Matrix4): SheetRectInput[] {
  const out: SheetRectInput[] = [];
  const m = new THREE.Matrix4();
  meshes.forEach((mesh) => {
    if (!mesh.visible) return;
    const size = mesh.userData.sheetSize as { width: number; height: number } | undefined;
    const params = (mesh.geometry as THREE.PlaneGeometry).parameters;
    const width = size?.width ?? params?.width;
    const height = size?.height ?? params?.height;
    if (!width || !height) return;

    mesh.updateWorldMatrix(true, false);
    m.copy(mesh.matrixWorld);
    if (space) m.premultiply(space);

    const c = new THREE.Vector3(0, 0, 0).applyMatrix4(m);
    const u = new THREE.Vector3(width / 2, 0, 0).applyMatrix4(m).sub(c);
    const v = new THREE.Vector3(0, height / 2, 0).applyMatrix4(m).sub(c);

    // Paper colour when the owner set one, otherwise plain white paper.
    const color = new THREE.Color(mesh.userData.canvasColor || '#ffffff');
    out.push({
      center: [c.x, c.y, c.z],
      halfU: [u.x, u.y, u.z],
      halfV: [v.x, v.y, v.z],
      color: [color.r, color.g, color.b],
    });
  });
  return out;
}
