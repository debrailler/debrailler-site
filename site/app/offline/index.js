import { download } from "./download.js";
import { readBuild } from "./worker.js";
export { initOffline } from "./worker.js";
export { observeInstall, promptInstall, requestPersistence } from "./install.js";

const scope = new URL("../", import.meta.url);
const objectKey = (sha) => new URL("objects/" + sha, scope).href;
const receiptKey = (reader) => new URL("active/" + reader, scope).href;

let adapterCheck;
async function hasGpu() {
  try {
    const adapter = await navigator.gpu?.requestAdapter({ powerPreference: "high-performance" });
    if (!adapter || adapter.info?.isFallbackAdapter || adapter.isFallbackAdapter) return false;
    return !/swiftshader|llvmpipe|software/i.test(
      [adapter.info?.architecture, adapter.info?.description].join(" "),
    );
  } catch {
    return false;
  }
}

async function detectGpu() {
  if (!navigator.gpu) return false;
  if (await hasGpu()) return true;
  // Give the browser a chance to start its GPU process before choosing a
  // CPU-only download for this visit.
  await new Promise((resolve) => setTimeout(resolve, 350));
  return hasGpu();
}

// Serialize writes, including across tabs where Web Locks are available.
let pending = Promise.resolve();
function write(task, signal) {
  if (navigator.locks)
    return navigator.locks.request("debrailler:" + scope.pathname, { signal }, task);
  const next = pending.then(task);
  pending = next.catch(() => {});
  return next;
}

async function receipt(cache, reader) {
  const saved = await cache.match(receiptKey(reader));
  if (saved?.status !== 200) return;
  // A truncated or invalid receipt cannot certify this installation. Leave
  // verified objects in place so an explicit retry can reuse them.
  const value = await saved.json().catch(() => undefined);
  if (typeof value?.gpu === "boolean" && Array.isArray(value.hashes)) return value;
}

async function present(cache, file) {
  const response = await cache.match(objectKey(file.sha256));
  if (!response) return false;
  const valid =
    response.status === 200 &&
    !!response.body &&
    response.headers.get("Content-Type") === file.type &&
    response.headers.get("X-Debrailler-SHA256") === file.sha256 &&
    response.headers.get("Content-Length") === String(file.bytes);
  await response.body?.cancel();
  return valid;
}

async function inspect(reader, backend, repair) {
  const { manifest, cacheName, shellReady, pack } = await readBuild(repair);
  if (!Object.hasOwn(manifest.readers, reader)) throw new TypeError("Unknown reader");
  const cache = await caches.open(cacheName);
  const [saved, other] = await Promise.all([
    receipt(cache, reader),
    receipt(cache, reader === "signs" ? "document" : "signs"),
  ]);
  // Changing only the other reader does not invalidate this one's checked assets.
  const current =
    !!saved &&
    manifest.readers[reader].every((key) => saved.hashes.includes(manifest.files[key].sha256));
  let removable = !!saved;
  let gpu = backend === "webgpu";
  if (backend === "auto") {
    // Hardware discovery may briefly return null during a cold browser launch.
    // Always return the installed runtime URLs. The inference worker chooses
    // the provider at scan time, with WASM available even after a GPU failure.
    gpu = current ? saved.gpu : await (adapterCheck ??= detectGpu());
  }
  const keys = [...manifest.readers[reader]];
  if (gpu) keys.push(...manifest.gpu);
  const urls = {};
  const missing = [];
  let bytes = 0;
  let cachedBytes = 0;
  for (const key of keys) {
    const file = manifest.files[key];
    urls[key] = new URL(file.path, pack).href;
    bytes += file.bytes;
    if (await present(cache, file)) {
      cachedBytes += file.bytes;
      if (!other?.hashes.includes(file.sha256)) removable = true;
    } else missing.push(key);
  }
  const ready =
    shellReady &&
    current &&
    !missing.length &&
    keys.every((key) => saved.hashes.includes(manifest.files[key].sha256));
  const status = {
    ready,
    removable,
    bytes,
    cachedBytes,
    version: manifest.version,
    backend: gpu ? "webgpu" : "wasm",
  };
  return { status, cache, manifest, gpu, keys, urls, missing };
}

export async function getStatus(reader, { backend = "auto" } = {}) {
  return (await inspect(reader, backend, false)).status;
}

async function checkSpace(needed) {
  const estimate = await navigator.storage?.estimate?.().catch(() => undefined);
  if (estimate && estimate.quota - estimate.usage < needed) {
    throw new DOMException(
      "Free some storage or remove another reader, then retry.",
      "QuotaExceededError",
    );
  }
}

// Only collect obsolete objects after a successful commit. The active worker
// owns one manifest until all of its clients have exited. Keep both receipts
// (including a previous release of the other reader) and in-progress files.
async function collect(cache, manifest, removed = []) {
  const keep = new Set();
  for (const reader of Object.keys(manifest.readers)) {
    const saved = await receipt(cache, reader);
    for (const hash of saved?.hashes ?? []) keep.add(objectKey(hash));
  }
  for (const file of Object.values(manifest.files)) {
    if (!removed.includes(file.sha256)) keep.add(objectKey(file.sha256));
  }
  for (const { url } of await cache.keys()) {
    if (url.startsWith(objectKey("")) && !keep.has(url)) await cache.delete(url);
  }
}

export function prepare(reader, { onProgress, signal, backend = "auto" } = {}) {
  return write(async () => {
    signal?.throwIfAborted();
    const started = performance.now();
    const { status, cache, manifest, keys, urls, missing, gpu } = await inspect(
      reader,
      backend,
      true,
    );
    const timings = { checkMs: performance.now() - started, files: [] };
    const total = status.bytes;
    let loaded = status.cachedBytes;
    const progress = (file, count = 0) =>
      onProgress?.({ phase: "download", file, loaded: loaded + count, total });
    progress(missing[0]);
    if (missing.length) await checkSpace(total - loaded);
    for (const key of missing) {
      signal?.throwIfAborted();
      const file = manifest.files[key];
      const timing = await download(cache, objectKey(file.sha256), urls[key], file, {
        signal,
        progress: (count) => progress(key, count),
      });
      timings.files.push(timing);
      loaded += file.bytes;
    }
    signal?.throwIfAborted();
    if (!status.ready) {
      const hashes = keys.map((key) => manifest.files[key].sha256);
      // A single atomic receipt is the commit point. Failed writes leave the
      // previous release and every completed, verified object available.
      for (const key of keys) {
        if (!(await present(cache, manifest.files[key]))) {
          throw new Error("The browser removed a reader file. Free some storage, then retry.");
        }
      }
      signal?.throwIfAborted();
      await cache.put(
        receiptKey(reader),
        Response.json({ version: manifest.version, gpu, hashes }),
      );
      await collect(cache, manifest);
    }
    timings.elapsedMs = performance.now() - started;
    return { ...status, ready: true, removable: true, cachedBytes: total, urls, timings };
  }, signal);
}

export function clear(reader) {
  return write(async () => {
    const { cache, manifest } = await inspect(reader, "wasm", false);
    await cache.delete(receiptKey(reader));
    const removed = [...manifest.readers[reader], ...manifest.gpu].map(
      (key) => manifest.files[key].sha256,
    );
    await collect(cache, manifest, removed);
  });
}
