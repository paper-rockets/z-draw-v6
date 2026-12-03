export function checkAbort(signal?: AbortSignal): void {
  if (signal?.aborted) throw new DOMException('Model lightening was cancelled.', 'AbortError');
}
export async function breathe(signal?: AbortSignal): Promise<void> {
  checkAbort(signal);
  await new Promise<void>(resolve => setTimeout(resolve, 0));
  checkAbort(signal);
}
/** Browser image operations cannot always be stopped, but cancellation returns immediately.
 * Dispose of a result that arrives after cancellation rather than retaining it. */
export function abortable<T>(promise: Promise<T>, signal?: AbortSignal,
  discard?: (value: T) => void): Promise<T> {
  checkAbort(signal);
  return new Promise((resolve, reject) => {
    let cancelled = false;
    const abort = () => { cancelled = true; reject(new DOMException('Model lightening was cancelled.', 'AbortError')); };
    signal?.addEventListener('abort', abort, { once: true });
    promise.then(value => {
      signal?.removeEventListener('abort', abort);
      if (cancelled) discard?.(value); else resolve(value);
    }, error => { signal?.removeEventListener('abort', abort); if (!cancelled) reject(error); });
  });
}
