import { optimiseGeometry } from './optimizerAlgorithm';
import type { GeometryInput } from './optimizerTypes';
// No DOM, SharedArrayBuffer, renderer, network or changes to the input model in this worker.
const scope = self as unknown as {
  onmessage: ((event: MessageEvent<GeometryInput>) => void) | null;
  postMessage: (message: unknown, transfer?: Transferable[]) => void;
};
scope.onmessage = event => {
  void optimiseGeometry(event.data, step => scope.postMessage({ step })).then(result => {
    const buffers = result.attributes.map(a => a.array.buffer as ArrayBuffer);
    buffers.push(result.index.buffer as ArrayBuffer);
    scope.postMessage({ result }, [...new Set(buffers)]);
  }).catch((error: unknown) => scope.postMessage({ error: error instanceof Error ? error.message : 'Mesh processing failed.' }));
};
