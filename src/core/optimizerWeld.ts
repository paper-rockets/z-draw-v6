import type { GeometryInput, NumericArray, PackedAttribute } from './optimizerTypes';

/** Exact-byte welding across EVERY preserved attribute. Never weld across UV/hard-normal seams. */
export function weld(input: GeometryInput): { attributes: PackedAttribute[]; indices: Uint32Array } {
  const n = input.attributes.find(a => a.name === 'position')!.array.length / 3;
  for (const a of input.attributes) {
    if (a.array.length !== n * a.itemSize) throw new Error('A vertex attribute has the wrong length.');
    for (let i = 0; i < a.array.length; i++) {
      if (!Number.isFinite(a.array[i])) throw new Error('The model contains an invalid vertex value.');
    }
  }
  let size = 1;
  while (size < n * 1.5) size *= 2;
  const table = new Uint32Array(size);
  const remap = new Uint32Array(n);
  const representatives = new Uint32Array(n);
  const bytes = input.attributes.map(a => new Uint8Array(a.array.buffer, a.array.byteOffset, a.array.byteLength));
  const strides = input.attributes.map(a => a.itemSize * a.array.BYTES_PER_ELEMENT);
  let unique = 0;
  for (let v = 0; v < n; v++) {
    let hash = 2166136261;
    for (let a = 0; a < bytes.length; a++) {
      const offset = v * strides[a];
      for (let k = 0; k < strides[a]; k++) hash = Math.imul(hash ^ bytes[a][offset + k], 16777619);
    }
    let slot = hash & (size - 1);
    for (;;) {
      if (!table[slot]) {
        table[slot] = v + 1; remap[v] = unique; representatives[unique++] = v; break;
      }
      const old = table[slot] - 1;
      let same = true;
      for (let a = 0; a < bytes.length && same; a++) {
        const stride = strides[a];
        for (let k = 0; k < stride; k++) if (bytes[a][v * stride + k] !== bytes[a][old * stride + k]) { same = false; break; }
      }
      if (same) { remap[v] = remap[old]; break; }
      slot = (slot + 1) & (size - 1);
    }
  }
  const source = input.index;
  const indices = new Uint32Array(source?.length ?? n);
  for (let i = 0; i < indices.length; i++) {
    const old = source ? source[i] : i;
    if (old >= n) throw new Error('A triangle refers to a missing vertex.');
    indices[i] = remap[old];
  }
  if (unique === n) return { attributes: input.attributes, indices };
  return { attributes: copyVertices(input.attributes, representatives.subarray(0, unique)), indices };
}
export function copyVertices(attributes: PackedAttribute[], oldIndices: Uint32Array): PackedAttribute[] {
  return attributes.map(a => {
    const Constructor = a.array.constructor as { new(length: number): NumericArray };
    const array = new Constructor(oldIndices.length * a.itemSize);
    for (let v = 0; v < oldIndices.length; v++) for (let k = 0; k < a.itemSize; k++) {
      array[v * a.itemSize + k] = a.array[oldIndices[v] * a.itemSize + k];
    }
    return { ...a, array };
  });
}
export function metric(attributes: PackedAttribute[]): { values: Float32Array; weights: number[] } {
  const selected = attributes.filter(a => a.name !== 'position');
  const weights: number[] = [];
  for (const a of selected) for (let k = 0; k < a.itemSize; k++) weights.push(
    a.name === 'normal' || a.name === 'tangent' ? 0.5 : a.name === 'color' ? 1 : 0.5);
  const n = attributes.find(a => a.name === 'position')!.array.length / 3;
  const values = new Float32Array(n * weights.length);
  for (let v = 0; v < n; v++) {
    let offset = v * weights.length;
    for (const a of selected) for (let k = 0; k < a.itemSize; k++) {
      let value = a.array[v * a.itemSize + k];
      if (a.normalized) {
        if (a.array instanceof Uint8Array || a.array instanceof Uint8ClampedArray) value /= 255;
        else if (a.array instanceof Int8Array) value = Math.max(value / 127, -1);
        else if (a.array instanceof Uint16Array) value /= 65535;
        else if (a.array instanceof Int16Array) value = Math.max(value / 32767, -1);
        else if (a.array instanceof Uint32Array) value /= 4294967295;
        else if (a.array instanceof Int32Array) value = Math.max(value / 2147483647, -1);
      }
      values[offset++] = value;
    }
  }
  if (weights.length > 32) throw new Error('The model has too many vertex attributes to simplify safely.');
  return { values, weights };
}
