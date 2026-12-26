import { download, corrupt } from "./download.js";
import { readBuild } from "./worker.js";
export { initOffline } from "./worker.js";
export { observeInstall, promptInstall, requestPersistence } from "./install.js";

const scope = new URL("../", import.meta.url);
const objectKey = (sha) => new URL("objects/" + sha, scope).href;
const receiptKey = (reader) => new URL("active/" + reader, scope).href;

let adapterCheck;
function probe(data = {}, signal) {
  signal?.throwIfAborted();
  return new Promise((resolve, reject) => {
    let worker;
    const cancel = () => done(null, signal.reason);
    const timer = setTimeout(() => done("wasm"), data.urls ? 20000 : 3000);
    function done(value, error) {
      clearTimeout(timer);
      signal?.removeEventListener("abort", cancel);
      worker?.terminate();
      if (error) reject(error);
      else resolve(value);
    }
    signal?.addEventListener("abort", cancel, { once: true });
    try {
      worker = new Worker(new URL("./probe.js", import.meta.url), { type: "module" });
      worker.onmessage = ({ data }) => done(data);
      worker.onerror = (event) => {
        event.preventDefault();
        done("wasm");
      };
      worker.onmessageerror = () => done("wasm");
      worker.postMessage(data);
    } catch {
      done("wasm");
    }
  });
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
  const core = manifest.readers[reader];
  const groups = { wasm: [], webgpu: manifest.gpu, jspi: manifest.jspi };
  const recorded = (keys) =>
    !!saved && keys.every((key) => saved.hashes.includes(manifest.files[key].sha256));
  const current = recorded(core);
  // Match old receipts by their actual object hashes, even across a change
  // of manifest version. The CPU set must always stand on its own.
  const installed =
    saved?.gpu && ["jspi", "webgpu"].find((v) => groups[v]?.length && recorded(groups[v]));
  let variant = "wasm";
  if (backend === "auto" && current) variant = installed || "wasm";
  else if (backend !== "wasm") {
    const available = await (adapterCheck ??= probe());
    if (groups[available]) variant = available;
  }
  let removable = !!saved;
  const urls = {};
  const missing = [];
  let bytes = 0;
  let cachedBytes = 0;
  async function inspectKeys(keys) {
    for (const key of keys) {
      const file = manifest.files[key];
      urls[key] = new URL(file.path, pack).href;
      bytes += file.bytes;
      if (await present(cache, file)) {
        cachedBytes += file.bytes;
        if (!other?.hashes.includes(file.sha256)) removable = true;
      } else missing.push(key);
    }
  }
  await inspectKeys(core);
  const cpuBytes = bytes;
  const cpuReady = current && !missing.length;
  await inspectKeys(groups[variant]);
  // An evicted optional file must not strand the complete CPU installation.
  if (backend === "auto" && cpuReady && missing.length) {
    for (const key of groups[variant]) delete urls[key];
    bytes = cachedBytes = cpuBytes;
    missing.length = 0;
    variant = "wasm";
  }
  const keys = [...core, ...groups[variant]];
  const ready = shellReady && !missing.length && recorded(keys);
  const status = {
    ready,
    removable,
    bytes,
    cachedBytes,
    version: manifest.version,
    backend: variant === "wasm" ? "wasm" : "webgpu",
    variant,
  };
  return { status, cache, manifest, keys, urls, missing, cpuBytes, installed };
}

// Resolve on every scan. A sibling tab may have replaced a receipt, and
// opening a photo must never turn missing files into an automatic download.
export async function openReader(reader, { backend = "auto" } = {}) {
  const { status, urls } = await inspect(reader, backend, false);
  if (!status.ready) throw new Error("Download the reader before translating.");
  return urls;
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
    const { status, cache, manifest, keys, urls, missing, cpuBytes, installed } = await inspect(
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
      if (status.variant !== "wasm" && (status.variant !== installed || missing.length)) {
        const result = await probe({ variant: status.variant, urls }, signal);
        if (result !== status.variant) {
          // A failed optional upgrade must not downgrade a working offline
          // installation. Recheck it in case storage was evicted mid-probe.
          if (installed && installed !== status.variant) {
            const previous = await inspect(reader, "auto", false);
            signal?.throwIfAborted();
            if (previous.status.ready) {
              timings.elapsedMs = performance.now() - started;
              return { ...previous.status, urls: previous.urls, timings };
            }
          }
          // Do not advertise or request a second GPU runtime after failure.
          for (const key of keys.splice(manifest.readers[reader].length)) delete urls[key];
          status.variant = "wasm";
          status.backend = "wasm";
          status.bytes = cpuBytes;
        }
      }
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
        Response.json({
          version: manifest.version,
          gpu: status.variant !== "wasm",
          variant: status.variant,
          hashes,
        }),
      );
      await collect(cache, manifest);
    }
    timings.elapsedMs = performance.now() - started;
    return { ...status, ready: true, removable: true, cachedBytes: status.bytes, urls, timings };
  }, signal);
}

export function clear(reader) {
  return write(async () => {
    const { cache, manifest } = await inspect(reader, "wasm", false);
    await cache.delete(receiptKey(reader));
    const removed = [...manifest.readers[reader], ...manifest.gpu, ...(manifest.jspi || [])].map(
      (key) => manifest.files[key].sha256,
    );
    await collect(cache, manifest, removed);
  });
}

// Keep the receipt and sibling objects. The missing file revokes readiness,
// and an explicit repair downloads only this object.
export function checkModel(reader, key) {
  return write(async () => {
    const { manifest, cacheName } = await readBuild(false);
    if (!manifest.readers[reader]?.includes(key) || !key.endsWith(".onnx")) return;
    const file = manifest.files[key];
    const cache = await caches.open(cacheName);
    const url = objectKey(file.sha256);
    const response = await cache.match(url);
    if (response?.body && (await corrupt(response, file))) await cache.delete(url);
  });
}
