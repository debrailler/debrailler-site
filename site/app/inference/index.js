import { inspect } from "./image.js";
import { cpuThreads, runtimeFiles } from "./models.js";

let defaults = {};
let active;
let idle;
let warm;
let threadedFailure = false;

function releaseIdle() {
  if (!idle) return;
  document.removeEventListener("visibilitychange", stopIdle);
  globalThis.removeEventListener("pagehide", stopIdle);
  const { worker, timer } = idle;
  clearTimeout(timer);
  idle = undefined;
  return worker;
}

function stopIdle() {
  releaseIdle()?.terminate();
}

function releaseWarm() {
  if (!warm) return;
  document.removeEventListener("visibilitychange", onWarmVisibility);
  globalThis.removeEventListener("pagehide", stopWarm);
  const { worker, timer } = warm;
  clearTimeout(timer);
  warm = undefined;
  return worker;
}

function stopWarm() {
  releaseWarm()?.terminate();
}

function onWarmVisibility() {
  if (document.hidden) stopWarm();
}

function warmCacheKey({ reader, backend, variant, urls, threads }) {
  return JSON.stringify([reader, backend, variant, urls, threads]);
}

function workerError(data) {
  return Object.assign(new Error(data.error), { retry: data.retry, asset: data.asset });
}

// During review, prepare only the first session. Signs never has to keep a
// detector and a cell reader resident together. Avoid speculative allocation
// on mobile devices or when the memory estimate is missing.
export function prewarm(reader, { backend = "auto", urls = {} } = {}) {
  if (active || document.hidden) return;
  const variant = ["jspi", "webgpu"].find((v) => runtimeFiles(v).every((k) => urls[k]));
  const gpu = backend !== "wasm" && variant && navigator.gpu;
  let threads = 1;
  if (reader === "signs") {
    const count = cpuThreads(
      navigator,
      globalThis.crossOriginIsolated && typeof SharedArrayBuffer !== "undefined",
    );
    if (count === 1 || !(navigator.deviceMemory > 4)) return;
    if (!gpu) {
      if (threadedFailure || variant || !runtimeFiles("wasm").every((k) => urls[k])) return;
      threads = count;
    }
  } else if (reader !== "document" || !gpu) return;
  const config = { backend: gpu ? "webgpu" : "wasm", variant, urls, threads };
  const key = warmCacheKey({ reader, ...config });
  if (warm?.key === key) {
    clearTimeout(warm.timer);
    warm.timer = setTimeout(stopWarm, 15_000);
    return;
  }
  stopWarm();
  stopIdle();
  let worker;
  try {
    worker = new Worker(new URL("./worker.js", import.meta.url), { type: "module" });
  } catch {
    return;
  }
  const entry = {
    key,
    worker,
    timer: setTimeout(stopWarm, 15_000),
  };
  warm = entry;
  document.addEventListener("visibilitychange", onWarmVisibility);
  globalThis.addEventListener("pagehide", stopWarm, { once: true });
  worker.onmessage = ({ data }) => {
    if (warm !== entry) return;
    if (threads > 1 && data.retry === "wasm") {
      // Retake can discard this warmup before Translate observes the failure.
      threadedFailure = true;
      stopWarm();
    } else if (data.retry === "fp32" || (reader === "signs" && data.retry === "wasm")) {
      // Keep only the failure until Translate or the prewarm timeout. A
      // rejected warmup must not repeat the same model on the first scan.
      worker.terminate();
      entry.worker = undefined;
      entry.error = workerError(data);
    } else if (data.error || data.warmed === false) stopWarm();
  };
  worker.onerror = worker.onmessageerror = () => {
    if (warm === entry) stopWarm();
  };
  worker.postMessage({ warm: reader, ...config, warmKey: key });
}

// A new multithreaded worker can allocate a second WebAssembly shared heap
// before the browser reclaims the old one. Briefly reuse the empty worker
// on consecutive scans with the same installed reader.
function takeWorker(key, warmKey) {
  if (warmKey && warm?.key === warmKey) {
    const error = warm.error;
    const worker = releaseWarm();
    if (error) throw error;
    worker.onmessage = worker.onerror = worker.onmessageerror = null;
    stopIdle();
    return worker;
  }
  stopWarm();
  if (key && idle?.key === key) return releaseIdle();
  stopIdle();
  return new Worker(new URL("./worker.js", import.meta.url), { type: "module" });
}

export async function init(options = {}) {
  defaults = { ...options };
}

export function releaseInactiveWorkers() {
  stopWarm();
  stopIdle();
}

export async function dispose() {
  active?.abort();
  releaseInactiveWorkers();
  defaults = {};
}

// Failure and cancellation always terminate this worker before any retry.
async function attempt(payload, signal, onProgress) {
  signal.throwIfAborted();
  const key =
    payload.threads > 1 ? JSON.stringify([payload.reader, payload.threads, payload.urls]) : null;
  const warmKey = warm ? warmCacheKey(payload) : null;
  const worker = takeWorker(key, warmKey);
  const message = warmKey ? { ...payload, warmKey } : payload;
  let reusable = false;
  let cancel;
  let timeout;
  try {
    return await new Promise((resolve, reject) => {
      // The finally block terminates the worker before control returns to the caller.
      cancel = () => reject(signal.reason);
      signal.addEventListener("abort", cancel, { once: true });
      const watch = () => {
        clearTimeout(timeout);
        timeout = setTimeout(
          () =>
            reject(
              Object.assign(new DOMException("Reader stopped responding.", "TimeoutError"), {
                retry: "wasm",
              }),
            ),
          payload.backend === "wasm" && payload.threads === 1 ? 180_000 : 60_000,
        );
      };
      watch();
      worker.onmessage = ({ data }) => {
        watch();
        if (data.warmed !== undefined) return;
        if (data.progress) {
          try {
            onProgress?.(data.progress);
          } catch (error) {
            reject(error);
          }
        } else if (data.error) reject(workerError(data));
        else {
          // ORT can silently drop to one thread if the worker cannot share
          // WASM memory. Keep its valid result but do not retain or retry that pool.
          if (key && data.result?.timings?.threads === 1) threadedFailure = true;
          // Without a RAM estimate, free the shared heap while the user reads.
          reusable = !!key && !threadedFailure && navigator.deviceMemory !== undefined;
          resolve(data.result);
        }
      };
      worker.onerror = () =>
        reject(Object.assign(new Error("Reader failed to start."), { retry: "wasm" }));
      worker.onmessageerror = () => reject(new Error("Reader returned an invalid result."));
      worker.postMessage(message);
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
    onModelError,
    rotation = 0,
    corners = null,
    side = "unknown",
  } = { ...defaults, ...options };
  if (!["document", "signs"].includes(reader) || !["auto", "webgpu", "wasm"].includes(backend)) {
    throw new TypeError("Invalid reader or backend");
  }
  // Core's DB_SIDE_UNKNOWN, DB_SIDE_SINGLE, DB_SIDE_DOUBLE. A saved page
  // preference must never change recognition of signs.
  const pageSide = reader === "document" ? side : "unknown";
  const sideId = ["unknown", "single", "double"].indexOf(pageSide);
  if (sideId < 0) throw new TypeError("Invalid page side.");
  signal?.throwIfAborted();
  if (active) throw new Error("Finish the current scan first.");
  const operation = new AbortController();
  active = operation;
  const cancel = () => {
    releaseInactiveWorkers();
    operation.abort();
  };
  signal?.addEventListener("abort", cancel, { once: true });
  try {
    const size = await inspect(image, operation.signal);
    const payload = { reader, image, size, rotation, corners, urls, side: sideId };
    async function run(config) {
      try {
        const result = await attempt({ ...payload, ...config }, operation.signal, (progress) =>
          onProgress?.({ ...progress, backend: config.backend }),
        );
        return { ...result, side: pageSide };
      } catch (error) {
        operation.signal.throwIfAborted();
        if (error.asset) onModelError?.(error.asset);
        throw error;
      }
    }
    // A pack contains one optional GPU triplet. A failed provider only
    // retries with installed files, and every attempt owns a fresh worker.
    const variant = ["jspi", "webgpu"].find((v) => runtimeFiles(v).every((k) => urls[k]));
    const hadGpu = backend !== "wasm" && !!variant;
    if (hadGpu && navigator.gpu) {
      for (const fp32Only of [false, true]) {
        // Restart the whole scan, including any earlier Signs stages.
        const models = fp32Only
          ? Object.fromEntries(
              Object.entries(urls).filter(([file]) => !file.endsWith(".fp16.onnx")),
            )
          : urls;
        try {
          return await run({ backend: "webgpu", variant, threads: 1, urls: models });
        } catch (error) {
          if (!error.retry) throw error;
          if (error.retry !== "fp32") break;
        }
      }
    }
    // Isolated origins can use SIMD with a bounded thread pool. On any failure
    // the recovery path always gets a fresh, single-thread, WASM-only worker.
    const threads = cpuThreads(
      navigator,
      globalThis.crossOriginIsolated && typeof SharedArrayBuffer !== "undefined",
    );
    if (!hadGpu && !threadedFailure && threads > 1) {
      const accelerated = { backend: "wasm", threads };
      try {
        return await run(accelerated);
      } catch (error) {
        if (!error.retry) throw error;
        // Avoid repeatedly allocating a shared heap after a worker failure.
        // Keep the downgrade only for this page, across New scan and reader changes.
        threadedFailure = true;
      }
    }
    return await run({ backend: "wasm", threads: 1 });
  } finally {
    signal?.removeEventListener("abort", cancel);
    if (active === operation) active = undefined;
  }
}
