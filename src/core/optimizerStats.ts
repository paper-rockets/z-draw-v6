import * as THREE from 'three';
import type { ModelStats } from './optimizerTypes';

export function materialsOf(node: THREE.Object3D): THREE.Material[] {
  const m = (node as THREE.Mesh).material;
  return Array.isArray(m) ? m : m ? [m] : [];
}
export function textureSlots(material: THREE.Material): Array<[string, THREE.Texture]> {
  const slots: Array<[string, THREE.Texture]> = [];
  for (const [key, value] of Object.entries(material)) {
    if (value && typeof value === 'object' && (value as THREE.Texture).isTexture) {
      slots.push([key, value as THREE.Texture]);
    }
  }
  return slots;
}
export function textureSize(t: THREE.Texture): [number, number] {
  const image = t.image as { width?: number; height?: number; naturalWidth?: number;
    naturalHeight?: number; videoWidth?: number; videoHeight?: number } | undefined;
  return [image?.naturalWidth || image?.videoWidth || image?.width || 0,
    image?.naturalHeight || image?.videoHeight || image?.height || 0];
}
export function triangleCount(g: THREE.BufferGeometry): number {
  return Math.floor((g.index?.count ?? g.getAttribute('position')?.count ?? 0) / 3);
}
export function geometryBytes(g: THREE.BufferGeometry): number {
  const buffers = new Set<ArrayBufferLike>();
  const add = (a: THREE.BufferAttribute | THREE.InterleavedBufferAttribute) => {
    buffers.add(('isInterleavedBufferAttribute' in a ? a.data.array : a.array).buffer);
  };
  Object.values(g.attributes).forEach(add);
  Object.values(g.morphAttributes).forEach(list => list?.forEach(add));
  if (g.index) add(g.index);
  return [...buffers].reduce((sum, b) => sum + b.byteLength, 0);
}
function textureBytes(t: THREE.Texture): number {
  if ((t as THREE.CompressedTexture).isCompressedTexture) {
    return t.mipmaps.reduce((sum, mip) => sum + ((mip as { data?: ArrayBufferView }).data?.byteLength || 0), 0);
  }
  const [w, h] = textureSize(t);
  const faces = (t as THREE.CubeTexture).isCubeTexture ? 6 : 1;
  const depth = (t.image as { depth?: number } | undefined)?.depth || 1;
  // RGBA8 estimate; float/half-float textures are larger. Explicit mip chains also occupy memory.
  const component = t.type === THREE.FloatType ? 4 : t.type === THREE.HalfFloatType ? 2 : 1;
  const mips = t.generateMipmaps || t.mipmaps.length > 1;
  return Math.ceil(w * h * depth * faces * 4 * component * (mips ? 4 / 3 : 1));
}
/** No vertex scans, bounding-box computation, matrix updates or changes to any resource. */
export function measureModel(root: THREE.Object3D): ModelStats {
  return measureWith(root);
}
export function measureWith(root: THREE.Object3D,
  replacements = new Map<THREE.BufferGeometry, THREE.BufferGeometry>(),
  materialReplacements = new Map<THREE.Material, THREE.Material>()): ModelStats {
  const stats: ModelStats = { triangles: 0, vertices: 0, meshes: 0, materials: 0,
    textures: 0, geometryBytes: 0, textureBytes: 0, estimatedBytes: 0,
    maxTextureSize: 0, unknownTextureSizes: 0, drawCalls: 0 };
  const geometries = new Set<THREE.BufferGeometry>();
  const materials = new Set<THREE.Material>();
  const textures = new Set<THREE.Texture>();
  const buffers = new Set<ArrayBufferLike>();
  const stack = [root];
  while (stack.length) {
    const node = stack.pop()!;
    for (const child of node.children) stack.push(child);
    const mesh = node as THREE.Mesh;
    if (mesh.geometry) {
      const g = replacements.get(mesh.geometry) || mesh.geometry;
      if (mesh.isMesh) {
        const n = (mesh as THREE.InstancedMesh).isInstancedMesh ? (mesh as THREE.InstancedMesh).count : 1;
        stats.triangles += triangleCount(g) * n;
        stats.meshes++;
        stats.drawCalls += Array.isArray(mesh.material) ? Math.max(1, g.groups.length) : 1;
      }
      geometries.add(g);
    }
    for (const m of materialsOf(node)) materials.add(materialReplacements.get(m) || m);
  }
  for (const g of geometries) {
    stats.vertices += g.getAttribute('position')?.count || 0;
    const add = (a: THREE.BufferAttribute | THREE.InterleavedBufferAttribute) => {
      const buffer = ('isInterleavedBufferAttribute' in a ? a.data.array : a.array).buffer;
      if (!buffers.has(buffer)) { buffers.add(buffer); stats.geometryBytes += buffer.byteLength; }
    };
    Object.values(g.attributes).forEach(add);
    Object.values(g.morphAttributes).forEach(list => list?.forEach(add));
    if (g.index) add(g.index);
  }
  for (const m of materials) {
    for (const [, t] of textureSlots(m)) textures.add(t);
    // Shader uniforms are measured where direct texture values are used, but never rewritten.
    const uniforms = (m as THREE.ShaderMaterial).uniforms;
    if (uniforms) for (const u of Object.values(uniforms)) {
      if ((u.value as THREE.Texture | undefined)?.isTexture) textures.add(u.value as THREE.Texture);
    }
  }
  for (const t of textures) {
    const [w, h] = textureSize(t);
    stats.maxTextureSize = Math.max(stats.maxTextureSize, w, h);
    if (!w || !h) stats.unknownTextureSizes++;
    stats.textureBytes += textureBytes(t);
  }
  stats.materials = materials.size;
  stats.textures = textures.size;
  stats.estimatedBytes = stats.geometryBytes + stats.textureBytes;
  return stats;
}
