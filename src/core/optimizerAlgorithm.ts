import { MeshoptSimplifier } from 'meshoptimizer/simplifier';
import { copyVertices, metric, weld } from './optimizerWeld';
import type { GeometryInput, GeometryOutput } from './optimizerTypes';

export async function optimiseGeometry(input: GeometryInput,
  step: (s: string) => void = () => {}): Promise<GeometryOutput> {
  if (!MeshoptSimplifier.supported) throw new Error('WebAssembly mesh processing is unavailable in this browser.');
  await MeshoptSimplifier.ready;
  step('Joining identical vertices');
  const { attributes, indices } = weld(input);
  const positions = attributes.find(a => a.name === 'position')!.array as Float32Array;
  const originalVertices = input.attributes.find(a => a.name === 'position')!.array.length / 3;
  const groups = input.groups.length ? input.groups : [{ start: 0, count: indices.length, materialIndex: 0 }];
  const { values, weights } = metric(attributes);
  step('Keeping shape and surface detail');
  const pieces: Uint32Array[] = [];
  const resultGroups: GeometryInput['groups'] = [];
  let offset = 0;
  let error = 0;
  for (const group of groups) {
    const source = indices.subarray(group.start, group.start + group.count);
    // Keep at least one triangle in each section. Never drop a material section.
    const target = Math.max(3, Math.min(source.length,
      Math.floor((input.target * 3 * group.count / indices.length) / 3) * 3));
    let output = source;
    if (target < source.length) {
      const result = weights.length ? MeshoptSimplifier.simplifyWithAttributes(source, positions, 3,
        values, weights.length, weights, null, target, input.maxError, ['LockBorder', 'Sparse']) :
        MeshoptSimplifier.simplify(source, positions, 3, target, input.maxError, ['LockBorder', 'Sparse']);
      output = result[0]; error = Math.max(error, result[1]);
    }
    if (!output.length || output.length % 3) throw new Error('The simplifier returned incomplete triangles.');
    pieces.push(output);
    if (input.groups.length) resultGroups.push({ start: offset, count: output.length, materialIndex: group.materialIndex });
    offset += output.length;
  }
  step('Removing unused vertices');
  const finalIndices = new Uint32Array(offset);
  let cursor = 0;
  for (const piece of pieces) { finalIndices.set(piece, cursor); cursor += piece.length; }
  // compactMesh mutates indices into compact order, while returning old -> new.
  const [remap, count] = MeshoptSimplifier.compactMesh(finalIndices);
  const oldIndices = new Uint32Array(count);
  for (let i = 0; i < remap.length; i++) if (remap[i] !== 0xffffffff) oldIndices[remap[i]] = i;
  const compacted = copyVertices(attributes, oldIndices);
  const pos = compacted.find(a => a.name === 'position')!.array;
  const box: GeometryOutput['box'] = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
  for (let i = 0; i < pos.length; i += 3) for (let c = 0; c < 3; c++) {
    box[c] = Math.min(box[c], pos[i + c]); box[c + 3] = Math.max(box[c + 3], pos[i + c]);
  }
  const index = count <= 65536 ? new Uint16Array(finalIndices) : finalIndices;
  const oldBytes = input.attributes.reduce((s, a) => s + a.array.byteLength, input.index?.byteLength || 0);
  const newBytes = compacted.reduce((s, a) => s + a.array.byteLength, index.byteLength);
  return { attributes: compacted, index, box, groups: resultGroups, error,
    saved: offset < indices.length || count < originalVertices || newBytes < oldBytes };
}
