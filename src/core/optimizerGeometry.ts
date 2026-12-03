import * as THREE from 'three';
import { breathe } from './optimizerAsync';
import type { GeometryInput, GeometryOutput, NumericArray, PackedAttribute } from './optimizerTypes';

export async function packGeometry(g: THREE.BufferGeometry, target: number,
  maxError: number, signal?: AbortSignal): Promise<GeometryInput> {
  const attributes: PackedAttribute[] = [];
  for (const [name, a] of Object.entries(g.attributes)) {
    const Constructor = a.array.constructor as { new(length: number): NumericArray };
    const array = new Constructor(a.count * a.itemSize);
    if ('isInterleavedBufferAttribute' in a) {
      const source = a.data.array;
      for (let start = 0; start < a.count; start += 8192) {
        const end = Math.min(start + 8192, a.count);
        for (let i = start; i < end; i++) for (let c = 0; c < a.itemSize; c++) {
          array[i * a.itemSize + c] = source[i * a.data.stride + a.offset + c];
        }
        await breathe(signal);
      }
    } else {
      const src = new Uint8Array(a.array.buffer, a.array.byteOffset, a.array.byteLength);
      const dst = new Uint8Array(array.buffer);
      for (let i = 0; i < src.length; i += 524288) {
        dst.set(src.subarray(i, i + 524288), i);
        await breathe(signal);
      }
    }
    attributes.push({ name, array, itemSize: a.itemSize, normalized: a.normalized,
      gpuType: 'gpuType' in a ? a.gpuType : THREE.FloatType });
  }
  let index: Uint32Array | null = null;
  if (g.index) {
    index = new Uint32Array(g.index.count);
    for (let i = 0; i < index.length; i += 65536) {
      index.set(g.index.array.subarray(i, i + 65536), i);
      await breathe(signal);
    }
  }
  return { attributes, index, groups: g.groups.map(v => ({ ...v })), target, maxError };
}
export function unpackGeometry(output: GeometryOutput, source: THREE.BufferGeometry): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.name = source.name;
  // Keep metadata references: no JSON copy, circular-data failure or giant main-thread copy.
  g.userData = source.userData;
  for (const a of output.attributes) {
    const attr = new THREE.BufferAttribute(a.array, a.itemSize, a.normalized);
    attr.gpuType = a.gpuType as THREE.AttributeGPUType;
    const old = source.getAttribute(a.name);
    attr.name = old.name;
    if ('usage' in old) attr.setUsage(old.usage);
    g.setAttribute(a.name, attr);
  }
  g.setIndex(new THREE.BufferAttribute(output.index, 1));
  output.groups.forEach(group => g.addGroup(group.start, group.count, group.materialIndex));
  const b = output.box;
  g.boundingBox = new THREE.Box3(new THREE.Vector3(b[0], b[1], b[2]), new THREE.Vector3(b[3], b[4], b[5]));
  const center = g.boundingBox.getCenter(new THREE.Vector3());
  g.boundingSphere = new THREE.Sphere(center, center.distanceTo(g.boundingBox.max));
  // Deliberately do not carry boundsTree: it describes the old triangles.
  return g;
}
