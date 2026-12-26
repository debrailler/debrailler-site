import { inspect } from "./image.js";
import { runtimeFiles } from "./models.js";

let defaults = {};
let active;

export async function init(options = {}) {
  defaults = { ...options };
}

export async function dispose() {
  active?.abort();
  defaults = {};
}

// One short-lived worker per attempt bounds the lifetime of ORT and decoder
// linear memories. GPU failure and cancellation must tear down the old heap
// before a CPU worker, or a new photo, can allocate another session.
async function attempt(payload, signal, onProgress) {
  signal.throwIfAborted();
  const worker = new Worker(new URL("./worker.js", import.meta.url), { type: "module" });
  let cancel;
  let timeout;
  try {
    return await new Promise((resolve, reject) => {
      cancel = () => {
        worker.terminate();
        reject(signal.reason);
      };
      signal.addEventListener("abort", cancel, { once: true });
      const watch = () => {
        if (payload.backend !== "webgpu" && payload.threads === 1) return;
        clearTimeout(timeout);
        timeout = setTimeout(
          () => reject(Object.assign(new Error("Reader stopped responding."), { retry: true })),
          60000,
        );
      };
      watch();
      worker.onmessage = ({ data }) => {
        watch();
        if (data.progress) {
          try {
            onProgress?.(data.progress);
          } catch (error) {
            reject(error);
          }
        } else if (data.error) reject(Object.assign(new Error(data.error), { retry: data.retry }));
        else resolve(data.result);
      };
      worker.onerror = () =>
        reject(Object.assign(new Error("Reader failed to start."), { retry: true }));
      worker.onmessageerror = () => reject(new Error("Reader returned an invalid result."));
      worker.postMessage(payload);
    });
  } finally {
    clearTimeout(timeout);
    signal.removeEventListener("abort", cancel);
    worker.terminate();
  }
}

export async function recognize(reader, image, options = {}) {
  const {
    backend = "auto",
    signal,
    urls = {},
    onProgress,
    rotation = 0,
    corners = null,
  } = { ...defaults, ...options };
  if (!["document", "signs"].includes(reader) || !["auto", "webgpu", "wasm"].includes(backend)) {
    throw new TypeError("Invalid reader or backend");
  }
  signal?.throwIfAborted();
  if (active) throw new Error("Finish the current scan first.");
  const operation = new AbortController();
  active = operation;
  const cancel = () => operation.abort();
  signal?.addEventListener("abort", cancel, { once: true });
  try {
    const size = await inspect(image, operation.signal);
    const payload = { reader, image, size, rotation, corners, urls };
    const gpu =
      backend !== "wasm" && navigator.gpu && runtimeFiles("webgpu").every((key) => urls[key]);
    // Isolated origins can use SIMD with a bounded thread pool. On any failure
    // the recovery path always gets a fresh, single-thread, WASM-only worker.
    const lowMemory = navigator.deviceMemory && navigator.deviceMemory <= 4;
    const threads =
      !lowMemory && globalThis.crossOriginIsolated && typeof SharedArrayBuffer !== "undefined"
        ? Math.max(1, Math.min(4, Math.floor((navigator.hardwareConcurrency || 2) / 2)))
        : 1;
    if (gpu || threads > 1) {
      const accelerated = gpu ? { backend: "webgpu", threads: 1 } : { backend: "wasm", threads };
      try {
        return await attempt({ ...payload, ...accelerated }, operation.signal, onProgress);
      } catch (error) {
        operation.signal.throwIfAborted();
        if (!error.retry) throw error;
      }
    }
    return await attempt({ ...payload, backend: "wasm", threads: 1 }, operation.signal, onProgress);
  } finally {
    signal?.removeEventListener("abort", cancel);
    if (active === operation) active = undefined;
  }
}
