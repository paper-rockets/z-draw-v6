import * as THREE from 'three';
import { optimiseModel } from './modelOptimizer';
import { encodeOptimisedGLB } from './optimizerEncode';
import { checkAbort } from './optimizerAsync';
import { makePlan } from './optimizerPlan';
import { commit, makeGuard } from './optimizerTransaction';
import { materialsOf, textureSlots } from './optimizerStats';
import type { OptimiseOptions, OptimiseReport } from './optimizerTypes';

/** Stronger adapter: prepare AND encode before touching the real model. Static PBR models only.
 * Register returned glb with setModelSource, then call setModelObject, never in reverse. */
export async function lightenAndEncode(root: THREE.Object3D, options: OptimiseOptions): Promise<{
  report: OptimiseReport; glb: ArrayBuffer;
}> {
  const started = performance.now();
  const plan = await makePlan(root, options.triangleBudget, options.maxWorkingBytes ?? 256 * 1024 * 1024, options.signal);
  const guard = makeGuard(plan), copies = new Map<THREE.Object3D, THREE.Object3D>();
  for (const n of plan.nodes) {
    const mesh = n as THREE.Mesh;
    // No JSON/userData cloning (Z Draw caches Material objects there).
    const copy = mesh.isMesh ? new THREE.Mesh(mesh.geometry, mesh.material) : new THREE.Group();
    if (mesh.isMesh && mesh.type !== 'Mesh') throw new Error('Use the original file for skinned, instanced or special models.');
    if (!mesh.isMesh && !['Group', 'Object3D', 'Scene'].includes(n.type)) throw new Error('Use the original file for this special model object.');
    copy.name = n.name; copy.visible = n.visible; copy.animations = n.animations;
    copy.position.copy(n.position); copy.quaternion.copy(n.quaternion); copy.scale.copy(n.scale);
    copy.matrix.copy(n.matrix); copy.matrixAutoUpdate = n.matrixAutoUpdate;
    copies.set(n, copy);
  }
  for (const n of plan.nodes) for (const child of n.children) copies.get(n)!.add(copies.get(child)!);
  const candidate = copies.get(root)!;
  // Root placement is packed by modelPacking.ts; don't bake it twice into saved bytes.
  candidate.position.set(0, 0, 0); candidate.quaternion.identity(); candidate.scale.set(1, 1, 1);
  candidate.matrix.identity(); candidate.matrixAutoUpdate = false;
  let attached = false;
  try {
  const report = await optimiseModel(candidate, { ...options, onProgress: (f, s) => options.onProgress?.(f * 0.8, s) });
  checkAbort(options.signal); guard();
  try { options.onProgress?.(0.82, 'Preparing the saved model'); } catch { /* UI only. */ }
  const glb = await encodeOptimisedGLB(candidate, options);
  checkAbort(options.signal); guard();
  const geometries = new Map<THREE.BufferGeometry, THREE.BufferGeometry>();
  const materials = new Map<THREE.Material, THREE.Material>();
  for (const old of plan.meshes) {
    const copy = copies.get(old)! as THREE.Mesh;
    if (old.geometry !== copy.geometry) geometries.set(old.geometry, copy.geometry);
    materialsOf(old).forEach((m, i) => { if (m !== materialsOf(copy)[i]) materials.set(m, materialsOf(copy)[i]); });
  }
  commit(plan, geometries, materials);
  attached = true;
  report.durationMs = performance.now() - started;
  try { options.onProgress?.(1, 'Lighter model and saved file ready'); } catch { /* UI only. */ }
  return { report, glb };
  } finally {
    if (!attached) {
      const oldGeometry = new Set(plan.meshes.map(m => m.geometry));
      const oldMaterials = new Set([...plan.materials]);
      const oldTextures = new Set([...plan.materials].flatMap(m => textureSlots(m).map(([, t]) => t)));
      const disposed = new Set<object>();
      for (const node of copies.values()) {
        const mesh = node as THREE.Mesh;
        if (mesh.geometry && !oldGeometry.has(mesh.geometry) && !disposed.has(mesh.geometry)) {
          mesh.geometry.dispose(); disposed.add(mesh.geometry);
        }
        for (const material of materialsOf(node)) if (!oldMaterials.has(material) && !disposed.has(material)) {
          for (const [, texture] of textureSlots(material)) if (!oldTextures.has(texture) && !disposed.has(texture)) {
            texture.dispose(); disposed.add(texture);
            if (typeof HTMLCanvasElement !== 'undefined' && texture.image instanceof HTMLCanvasElement) {
              texture.image.width = 1; texture.image.height = 1;
            }
          }
          material.dispose(); disposed.add(material);
        }
      }
    }
  }
}
