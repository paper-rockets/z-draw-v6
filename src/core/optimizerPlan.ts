import * as THREE from 'three';
import { breathe } from './optimizerAsync';
import { geometryBytes, materialsOf, triangleCount } from './optimizerStats';
import type { GeometryJob, Plan } from './optimizerTypes';

export function supportedMaterial(m: THREE.Material): boolean {
  const names = new Set(['MeshStandardMaterial', 'MeshPhysicalMaterial', 'MeshBasicMaterial',
    'MeshLambertMaterial', 'MeshPhongMaterial', 'MeshToonMaterial', 'MeshNormalMaterial', 'MeshMatcapMaterial']);
  return names.has(m.type) && m.onBeforeCompile === THREE.Material.prototype.onBeforeCompile;
}
function unsafeGeometry(mesh: THREE.Mesh): string | undefined {
  const g = mesh.geometry;
  if (mesh.type !== 'Mesh' || (mesh as THREE.SkinnedMesh).isSkinnedMesh) return 'Skinned, instanced or special mesh parts were kept.';
  if (Object.keys(g.morphAttributes).length || mesh.morphTargetInfluences?.length) return 'Parts with changing shapes were kept.';
  if (g.type === 'InstancedBufferGeometry') return 'Instanced geometry was kept.';
  const total = g.index?.count ?? g.getAttribute('position')?.count ?? 0;
  if (g.drawRange.start !== 0 || (Number.isFinite(g.drawRange.count) && g.drawRange.count !== total)) {
    return 'Parts with a partial draw range were kept.';
  }
  const allowed = /^(position|normal|tangent|color|uv|uv1|uv2|uv3)$/;
  for (const [name, a] of Object.entries(g.attributes)) {
    if (!allowed.test(name) || a.count !== g.getAttribute('position')?.count ||
      !Number.isInteger(a.count) || a.itemSize < 1 || a.itemSize > 4 ||
      ('isFloat16BufferAttribute' in a && a.isFloat16BufferAttribute) ||
      ('isGLBufferAttribute' in a && a.isGLBufferAttribute) ||
      ('isInstancedBufferAttribute' in a && a.isInstancedBufferAttribute)) return 'Parts with special vertex data were kept.';
  }
  const pos = g.getAttribute('position');
  if (!pos || pos.itemSize !== 3 || pos.normalized || !(pos.array instanceof Float32Array)) {
    return 'Parts without ordinary 32-bit positions were kept.';
  }
  if (g.index && (!(g.index.array instanceof Uint16Array || g.index.array instanceof Uint32Array) || g.index.itemSize !== 1)) {
    return 'Parts with an unusual triangle index were kept.';
  }
  if (!total || total % 3) return 'Parts with incomplete triangle data were kept.';
  const groups = g.groups;
  if (groups.length > 128) return 'Parts with more than 128 material sections were kept to limit working memory.';
  if (groups.length) {
    let end = 0;
    for (const group of groups) {
      if (group.start !== end || group.count <= 0 || group.count % 3 || group.start % 3 ||
        !Number.isInteger(group.count) || !Number.isInteger(group.materialIndex ?? 0)) {
        return 'Parts with overlapping, empty or incomplete material sections were kept.';
      }
      end += group.count;
    }
    if (end !== total) return 'Parts with gaps in their material sections were kept.';
  }
  return undefined;
}
export function workingEstimate(g: THREE.BufferGeometry): number {
  const n = g.getAttribute('position')?.count || 0;
  // Copies, exact-weld tables, attribute metrics, compact output and WASM scratch.
  // This is a conservative heuristic, not an allocator-enforced RAM limit.
  return geometryBytes(g) * 3 + n * 64 + triangleCount(g) * 48 + 16 * 1024 * 1024;
}
export async function makePlan(root: THREE.Object3D, budget: number, memory: number,
  signal?: AbortSignal): Promise<Plan> {
  const plan: Plan = { nodes: [], meshes: [], geometries: [], materials: new Set(),
    protectedMaterials: new Set(), warnings: new Set() };
  const jobs = new Map<THREE.BufferGeometry, GeometryJob>();
  const protectedGeometry = new Set<THREE.BufferGeometry>();
  const stack = [root];
  while (stack.length) {
    const node = stack.pop()!;
    plan.nodes.push(node);
    for (const child of node.children) stack.push(child);
    if (node.animations.length) plan.warnings.add('A model with animation clips was kept, including its textures.');
    const materials = materialsOf(node);
    materials.forEach(m => plan.materials.add(m));
    const mesh = node as THREE.Mesh;
    if (mesh.isMesh) {
      plan.meshes.push(mesh);
      let job = jobs.get(mesh.geometry);
      if (!job) {
        job = { source: mesh.geometry, meshes: [], triangles: triangleCount(mesh.geometry),
          target: triangleCount(mesh.geometry), bytes: workingEstimate(mesh.geometry), safe: true };
        jobs.set(mesh.geometry, job);
      }
      job.meshes.push(mesh);
      const issue = unsafeGeometry(mesh);
      if (issue) { job.safe = false; plan.warnings.add(issue); }
      if (materials.some(m => !supportedMaterial(m))) {
        job.safe = false; plan.warnings.add('Parts with custom materials or shader changes were kept.');
      }
    } else if ((node as THREE.Line).geometry) {
      protectedGeometry.add((node as THREE.Line).geometry);
      materials.forEach(m => plan.protectedMaterials.add(m));
      plan.warnings.add('Lines and point clouds were kept.');
    }
    if (plan.nodes.length % 128 === 0) await breathe(signal);
  }
  const animated = plan.nodes.some(n => n.animations.length > 0);
  for (const job of jobs.values()) {
    if (animated || protectedGeometry.has(job.source)) job.safe = false;
    if (job.bytes > memory) {
      job.safe = false;
      plan.warnings.add('A mesh needed too much temporary memory and was kept. Try lightening that mesh on a computer first.');
    }
    if (!job.safe) for (const mesh of job.meshes) {
      materialsOf(mesh).forEach(m => plan.protectedMaterials.add(m));
    }
    plan.geometries.push(job);
  }
  if (animated) plan.materials.forEach(m => plan.protectedMaterials.add(m));
  const uses = (j: GeometryJob) => j.meshes.reduce((sum, m) => sum +
    ((m as THREE.InstancedMesh).isInstancedMesh ? (m as THREE.InstancedMesh).count : 1), 0);
  const fixed = plan.geometries.filter(j => !j.safe).reduce((s, j) => s + j.triangles * uses(j), 0);
  const candidates = plan.geometries.filter(j => j.safe);
  const minimum = candidates.reduce((s, j) => s + Math.min(j.triangles, 64) * uses(j), 0);
  const adjustable = candidates.reduce((s, j) => s + Math.max(0, j.triangles - 64) * uses(j), 0);
  const ratio = Math.min(1, Math.max(0, budget - fixed - minimum) / Math.max(1, adjustable));
  for (const j of candidates) j.target = Math.min(j.triangles,
    Math.min(j.triangles, 64) + Math.floor(Math.max(0, j.triangles - 64) * ratio));
  return plan;
}
