// Caller supplies an upright preview. The full-resolution photo stays with
// the reader. Never submit a review proposal for automatic rectification.
// The deadline includes module startup. On a busy device even a strong page
// can take over a second. Editing and scanning remain independent of this
// background check and callers can still cancel or set a shorter deadline.
const maxWaitMs = 2000;
export function detectInWorker(input, { signal, timeoutMs = maxWaitMs, transfer = false } = {}) {
  const started = performance.now();
  return new Promise((resolve) => {
    let worker, timer;
    const finish = (result) => {
      worker?.terminate();
      clearTimeout(timer);
      signal?.removeEventListener("abort", cancel);
      resolve({
        ...result,
        elapsedMs: performance.now() - started,
        autoCorners: result.accepted ? result.corners : null,
      });
    };
    const fail = (reason) =>
      finish({ status: "rejected", reason, accepted: false, score: 0, corners: null });
    const cancel = () => fail("aborted");
    if (signal?.aborted) return cancel();
    const { width, height, data } = input ?? {};
    if (
      ![width, height].every((n) => Number.isInteger(n) && n >= 64 && n <= 640) ||
      !(data instanceof Uint8ClampedArray) ||
      data.length !== width * height * 4 ||
      data.buffer.byteLength !== data.byteLength ||
      !(data.buffer instanceof ArrayBuffer)
    ) {
      return fail("invalid-preview");
    }
    try {
      worker = new globalThis.Worker(new URL("./worker.js", import.meta.url), { type: "module" });
      signal?.addEventListener("abort", cancel, { once: true });
      timer = setTimeout(() => fail("timeout"), Math.min(maxWaitMs, Math.max(0, timeoutMs)));
      worker.onmessage = ({ data }) => finish(data);
      worker.onerror = () => fail("worker-error");
      worker.onmessageerror = () => fail("worker-error");
      worker.postMessage({ width, height, data }, transfer ? [data.buffer] : []);
    } catch {
      fail("unavailable");
    }
  });
}
