import { checkAbort } from './optimizerAsync';
import type { GeometryInput, GeometryOutput } from './optimizerTypes';

declare const __OPTIMIZER_WORKER_SOURCE__: string | undefined;

/** A fresh worker per mesh releases the WASM high-water allocation between meshes. */
export function processGeometry(input: GeometryInput, signal?: AbortSignal,
  onStep?: (step: string) => void): Promise<GeometryOutput> {
  checkAbort(signal);
  return new Promise((resolve, reject) => {
    let worker: Worker;
    let url: string | undefined;
    try {
      if (typeof __OPTIMIZER_WORKER_SOURCE__ === 'string') {
        url = URL.createObjectURL(new Blob([__OPTIMIZER_WORKER_SOURCE__], { type: 'text/javascript' }));
        worker = new Worker(url, { type: 'module' });
      } else {
        worker = new Worker(new URL('./optimizer.worker.ts', import.meta.url), { type: 'module' });
      }
    } catch {
      if (url) URL.revokeObjectURL(url);
      reject(new Error('The model worker could not start. Check the app’s worker and security settings.'));
      return;
    }
    const cleanup = () => {
      clearTimeout(timeout); worker.terminate();
      signal?.removeEventListener('abort', abort);
      if (url) URL.revokeObjectURL(url);
    };
    const fail = (error: Error) => { cleanup(); reject(error); };
    const abort = () => fail(new DOMException('Model lightening was cancelled.', 'AbortError'));
    const timeout = setTimeout(() => fail(new Error('This mesh took more than three minutes. The model was kept.')), 180_000);
    signal?.addEventListener('abort', abort, { once: true });
    worker.onmessage = (event: MessageEvent<{ step?: string; error?: string; result?: GeometryOutput }>) => {
      if (event.data.step) { try { onStep?.(event.data.step); } catch { /* UI cannot break processing. */ } return; }
      if (event.data.error || !event.data.result) {
        fail(new Error(event.data.error || 'The model worker returned no result.')); return;
      }
      cleanup(); resolve(event.data.result);
    };
    worker.onerror = event => { event.preventDefault(); fail(new Error('The model worker stopped. The model was kept.')); };
    worker.onmessageerror = () => fail(new Error('The model worker could not return its result.'));
    const buffers = input.attributes.map(a => a.array.buffer as ArrayBuffer);
    if (input.index) buffers.push(input.index.buffer as ArrayBuffer);
    try { worker.postMessage(input, [...new Set(buffers)]); } catch (error) { fail(error as Error); }
  });
}
