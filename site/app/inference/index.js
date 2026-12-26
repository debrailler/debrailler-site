import { inspect } from "./image.js";
import { cpuThreads, runtimeFiles } from "./models.js";

let defaults = {};
let active;
let idle;

function stopIdle() {
  if (!idle) return;
  document.removeEventListener("visibilitychange", stopIdle);
  globalThis.removeEventListener("pagehide", stopIdle);
  idle.worker.terminate();
  clearTimeout(idle.timer);
  idle = undefined;
}

// A new multithreaded worker can allocate a second WebAssembly shared heap
// before the browser reclaims the old one. Briefly reuse the empty worker
// on consecutive scans with the same installed reader.
function takeWorker(key) {
  if (key && idle?.key === key) {
    document.removeEventListener("visibilitychange", stopIdle);
    globalThis.removeEventListener("pagehide", stopIdle);
    clearTimeout(idle.timer);
    const worker = idle.worker;
    idle = undefined;
    return worker;
  }
  stopIdle();
  return new Worker(new URL("./worker.js", import.meta.url), { type: "module" });
}

export async function init(options = {}) {
  defaults = { ...options };
}

export async function dispose() {
  active?.abort();
  stopIdle();
  defaults = {};
}

// Failure and cancellation always terminate this worker before any retry.
async function attempt(payload, signal, onProgress) {
  signal.throwIfAborted();
  const key =
    payload.threads > 1 ? JSON.stringify([payload.reader, payload.threads, payload.urls]) : null;
  const worker = takeWorker(key);
  let reusable = false;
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
        else {
          reusable = !!key;
          resolve(data.result);
        }
      };
      worker.onerror = () =>
        reject(Object.assign(new Error("Reader failed to start."), { retry: true }));
      worker.onmessageerror = () => reject(new Error("Reader returned an invalid result."));
      worker.postMessage(payload);
    });
  } finally {
    clearTimeout(timeout);
    signal.removeEventListener("abort", cancel);
    if (reusable && !signal.aborted && !document.hidden) {
      worker.onmessage = worker.onerror = worker.onmessageerror = null;
      idle = { key, worker, timer: setTimeout(stopIdle, 8000) };
      document.addEventListener("visibilitychange", stopIdle, { once: true });
      globalThis.addEventListener("pagehide", stopIdle, { once: true });
    } else worker.terminate();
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
  const cancel = () => {
    stopIdle();
    operation.abort();
  };
  signal?.addEventListener("abort", cancel, { once: true });
  try {
    const size = await inspect(image, operation.signal);
    const payload = { reader, image, size, rotation, corners, urls };
    const gpu =
      backend !== "wasm" && navigator.gpu && runtimeFiles("webgpu").every((key) => urls[key]);
    // Isolated origins can use SIMD with a bounded thread pool. On any failure
    // the recovery path always gets a fresh, single-thread, WASM-only worker.
    const threads = cpuThreads(
      navigator,
      globalThis.crossOriginIsolated && typeof SharedArrayBuffer !== "undefined",
    );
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
