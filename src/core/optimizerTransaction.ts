import * as THREE from 'three';
import { materialsOf, textureSlots } from './optimizerStats';
import type { Plan } from './optimizerTypes';
type RecordObject = Record<string, unknown>;
interface Patch { object: RecordObject; key: string; before: unknown; after: unknown }

/** Reference/version checks; pause painting and direct array edits while running. */
export function makeGuard(plan: Plan): () => void {
  const tests: Array<() => boolean> = [];
  for (const n of plan.nodes) {
    const children = n.children.slice(), parent = n.parent;
    tests.push(() => n.parent === parent && n.children.length === children.length &&
      children.every((c, i) => n.children[i] === c));
    const mesh = n as THREE.Mesh;
    if (mesh.geometry) {
      const geometry = mesh.geometry, material = mesh.material, list = materialsOf(n);
      tests.push(() => mesh.geometry === geometry && mesh.material === material &&
        list.length === materialsOf(n).length && list.every((m, i) => materialsOf(n)[i] === m));
    }
  }
  for (const job of plan.geometries) {
    const g = job.source, index = g.index, start = g.drawRange.start, count = g.drawRange.count;
    const groups = g.groups.map(x => ({ ...x })), entries = Object.entries(g.attributes);
    tests.push(() => g.index === index && g.drawRange.start === start && g.drawRange.count === count &&
      g.groups.length === groups.length && groups.every((v, i) => {
        const x = g.groups[i]; return x.start === v.start && x.count === v.count && x.materialIndex === v.materialIndex;
      }) && Object.keys(g.attributes).length === entries.length && entries.every(([k, a]) => g.attributes[k] === a));
    for (const [, a] of entries.concat(index ? [['__index', index]] : [])) {
      const storage = 'isInterleavedBufferAttribute' in a ? a.data : a;
      const array = storage.array, version = storage.version;
      tests.push(() => storage.array === array && storage.version === version);
    }
    tests.push(() => job.meshes.every(m => m.geometry === job.source));
  }
  for (const m of plan.materials) {
    const version = m.version; tests.push(() => m.version === version);
    for (const [key, t] of textureSlots(m)) {
      const image = t.image, source = t.source, version = t.version, sourceVersion = source.version;
      tests.push(() => (m as unknown as RecordObject)[key] === t && t.source === source &&
        t.image === image && t.version === version && source.version === sourceVersion);
    }
  }
  return () => {
    if (tests.some(t => !t())) throw new Error('The model changed while it was being lightened. Pause editing and try again.');
  };
}
export function commit(plan: Plan, geometries: Map<THREE.BufferGeometry, THREE.BufferGeometry>,
  materials: Map<THREE.Material, THREE.Material>): void {
  const patches: Patch[] = [];
  const seen = new WeakMap<object, Set<string>>();
  const add = (object: object, key: string, after: unknown) => {
    const record = object as RecordObject;
    if (record[key] === after || seen.get(object)?.has(key)) return;
    if (!seen.has(object)) seen.set(object, new Set());
    seen.get(object)!.add(key);
    const desc = Object.getOwnPropertyDescriptor(object, key);
    if (!desc || !('value' in desc) || !desc.writable) throw new Error('A model property cannot be replaced safely. The model was kept.');
    patches.push({ object: record, key, before: record[key], after });
  };
  const replaceMaterial = (value: unknown): unknown => {
    if (Array.isArray(value)) {
      const next = value.map(m => materials.get(m as THREE.Material) || m);
      return next.some((m, i) => m !== value[i]) ? next : value;
    }
    return materials.get(value as THREE.Material) || value;
  };
  for (const mesh of plan.meshes) {
    const geometry = geometries.get(mesh.geometry);
    if (geometry) add(mesh, 'geometry', geometry);
    add(mesh, 'material', replaceMaterial(mesh.material));
    for (const key of ['originalMaterial', '__originalMaterial']) {
      if (key in mesh.userData) add(mesh.userData, key, replaceMaterial(mesh.userData[key]));
    }
  }
  // No await, callback, event, dispose or renderer call in this transaction.
  let applied = 0;
  try { for (const p of patches) { p.object[p.key] = p.after; applied++; } }
  catch (error) {
    for (let i = applied - 1; i >= 0; i--) patches[i].object[patches[i].key] = patches[i].before;
    throw error;
  }
}
