import { download, corrupt } from "./download.js";
import { readBuild } from "./worker.js";
export { initOffline } from "./worker.js";
export { observeInstall, promptInstall, requestPersistence } from "./install.js";

const scope = new URL("../", import.meta.url);
const objectKey = (sha) => new URL("objects/" + sha, scope).href;
const receiptKey = (reader) => new URL("active/" + reader, scope).href;

const checks = {};
function probe(data = {}, signal) {
  signal?.throwIfAborted();
  return new Promise((resolve, reject) => {
    let worker;
    const cancel = () => done(null, signal.reason);
    let fallback = data.urls ? { variant: "wasm", f16: false } : "unsupported";
    const timer = setTimeout(() => done(fallback), data.urls ? 20000 : 5000);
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
      worker.onmessage = ({ data }) => {
        if (data === "supported") fallback = { variant: "wasm", f16: false };
        else if (typeof data === "string")
          done(data === "unsupported" ? data : { variant: data, f16: false });
        else done(data);
      };
      worker.onerror = (event) => {
        event.preventDefault();
        done(fallback);
      };
      worker.onmessageerror = () => done(fallback);
      worker.postMessage(data);
    } catch {
      done(fallback);
    }
  });
}

async function capabilities(discover) {
  // A verified reader never needs to wait for hardware discovery at
  // startup. Only look for a GPU when choosing a runtime to download.
  const key = discover || checks.gpu ? "gpu" : "cpu";
  const available =
    typeof Worker === "function" &&
    typeof createImageBitmap === "function" &&
    typeof OffscreenCanvas === "function" &&
    globalThis.WebAssembly &&
    document.createElement("canvas").getContext("2d") &&
    (await (checks[key] ??= probe({ discover })));
  if (!available || available === "unsupported") {
    delete checks[key];
    throw new DOMException("This browser cannot run the reader.", "NotSupportedError");
  }
  return available;
}

// Protect the plan from the moment it is resolved until the scan worker
// releases its files. Use a separate lock so downloads can still proceed.
const usage = "debrailler:scan:" + scope.pathname;
export function withReader(reader, options, scan) {
  const run = async () => scan(await openReader(reader, options));
  return navigator.locks
    ? navigator.locks.request(usage, { mode: "shared", signal: options.signal }, run)
    : run();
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
  if (
    typeof value?.gpu === "boolean" &&
    Array.isArray(value.hashes) &&
    value.hashes.every((hash) => typeof hash === "string" && /^[a-f0-9]{64}$/.test(hash))
  )
    return value;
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
  const fp16Keys = manifest.fp16?.[reader] ?? [];
  const groups = { wasm: [], webgpu: manifest.gpu, jspi: manifest.jspi };
  const recorded = (keys) =>
    !!saved && keys.every((key) => saved.hashes.includes(manifest.files[key].sha256));
  const current = recorded(core);
  // Match old receipts by their actual object hashes, even across a change
  // of manifest version. The CPU set must always stand on its own.
  const installed =
    saved?.gpu && ["jspi", "webgpu"].find((v) => groups[v]?.length && recorded(groups[v]));
  const installedF16 = Boolean(installed && fp16Keys.length && recorded(fp16Keys));
  let removable = !!saved;
  const urls = {};
  const missing = [];
  let bytes = 0;
  let cachedBytes = 0;
  async function inspectKeys(keys) {
    const checks = await Promise.all(
      keys.map((key) => present(cache, manifest.files[key]).then((ok) => [key, ok])),
    );
    for (const [key, ok] of checks) {
      const file = manifest.files[key];
      urls[key] = new URL(file.path, pack).href;
      bytes += file.bytes;
      if (ok) {
        cachedBytes += file.bytes;
        if (!other?.hashes.includes(file.sha256)) removable = true;
      } else missing.push(key);
    }
  }
  await inspectKeys(core);
  const cpuBytes = bytes;
  const cpuMissing = missing.length;
  const discover = backend === "webgpu" || (backend === "auto" && !current && cpuMissing > 0);
  const available = await capabilities(discover);
  let variant = "wasm";
  let f16 = false;
  if (backend === "auto" && current) {
    variant = installed || "wasm";
    f16 = installedF16;
  } else if (discover && groups[available.variant]) {
    variant = available.variant;
    f16 = Boolean(available.f16 && fp16Keys.length);
  }
  const cpuReady = current && !cpuMissing;
  const gpuRuntimeKeys = groups[variant];
  await inspectKeys(gpuRuntimeKeys);
  const runtimeBytes = bytes;
  const runtimeCached = cachedBytes;
  const runtimeMissing = missing.length;
  if (f16) await inspectKeys(fp16Keys);
  // An evicted optional file must not strand the complete CPU installation
  // (or an otherwise complete FP32 GPU installation).
  if (backend === "auto" && cpuReady && missing.length) {
    if (f16 && runtimeMissing === 0) {
      for (const key of fp16Keys) delete urls[key];
      bytes = runtimeBytes;
      cachedBytes = runtimeCached;
      missing.length = 0;
      f16 = false;
    } else {
      for (const key of [...gpuRuntimeKeys, ...(f16 ? fp16Keys : [])]) delete urls[key];
      bytes = cachedBytes = cpuBytes;
      missing.length = 0;
      variant = "wasm";
      f16 = false;
    }
  }
  const keys = [...core, ...groups[variant], ...(f16 ? fp16Keys : [])];
  const ready = shellReady && !missing.length && recorded(keys);
  const status = {
    ready,
    canPrepare: shellReady && !cpuMissing,
    removable,
    bytes,
    cachedBytes,
    version: manifest.version,
    backend: variant === "wasm" ? "wasm" : "webgpu",
    variant,
    fp16: f16,
  };
  return { status, cache, manifest, keys, urls, missing, cpuMissing, current, saved };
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

async function freeSpace() {
  const estimate = await navigator.storage?.estimate?.().catch(() => undefined);
  return estimate ? estimate.quota - estimate.usage : Infinity;
}

// Remove superseded triplets only after replacement. Keep interrupted
// downloads, every referenced hash (including legacy receipts) and files
// that another tab could still be using.
async function collect(cache, manifest, removed) {
  const unused = new Set(removed);
  for (const reader of Object.keys(manifest.readers)) {
    const saved = await receipt(cache, reader);
    for (const hash of saved?.hashes ?? []) unused.delete(hash);
  }
  for (const hash of unused) await cache.delete(objectKey(hash));
}

async function commit(reader, plan, keys, variant, signal, fp16 = false) {
  const { cache, manifest, saved } = plan;
  const checks = await Promise.all(
    keys.map((key) => {
      const file = manifest.files[key];
      return present(cache, file).then((ok) => [file.sha256, ok]);
    }),
  );
  const hashes = [];
  for (const [sha256, ok] of checks) {
    if (!ok) throw new Error("The browser removed a reader file. Free some storage, then retry.");
    hashes.push(sha256);
  }
  signal?.throwIfAborted();
  await cache.put(
    receiptKey(reader),
    Response.json({
      version: manifest.version,
      gpu: variant !== "wasm",
      variant,
      fp16,
      hashes,
    }),
  );
  // Collection is best effort. Without cross-tab locks, retain old objects.
  if (saved && navigator.locks) {
    await navigator.locks
      .request(usage, () => collect(cache, manifest, saved.hashes))
      .catch(() => {});
  }
}

export function prepare(reader, { onProgress, signal, backend = "auto" } = {}) {
  return write(async () => {
    signal?.throwIfAborted();
    const started = performance.now();
    const plan = await inspect(reader, backend, true);
    const { status, cache, manifest, keys, urls, missing, cpuMissing, current, saved } = plan;
    const timings = { checkMs: performance.now() - started, files: [] };
    const total = status.bytes;
    let loaded = status.cachedBytes;
    let phase = "download";
    const progress = (file, count = 0) =>
      onProgress?.({ phase, file, loaded: loaded + count, total });
    let space = missing.length ? await freeSpace() : Infinity;
    async function fetchFiles(files) {
      const needed = files.reduce((sum, key) => sum + manifest.files[key].bytes, 0);
      if (needed > space)
        throw new DOMException("Free some storage and retry.", "QuotaExceededError");
      space -= needed;
      for (const key of files) {
        signal?.throwIfAborted();
        const file = manifest.files[key];
        timings.files.push(
          await download(cache, objectKey(file.sha256), urls[key], file, {
            signal,
            progress: (count) => progress(key, count),
          }),
        );
        loaded += file.bytes;
      }
    }
    const finish = ({ status, urls }) => {
      timings.elapsedMs = performance.now() - started;
      return {
        ...status,
        ready: true,
        removable: true,
        canPrepare: true,
        cachedBytes: status.bytes,
        urls,
        timings,
      };
    };
    progress(missing[0]);
    signal?.throwIfAborted();
    if (status.ready) return finish(plan);
    await fetchFiles(missing.slice(0, cpuMissing));
    const cpu = manifest.readers[reader];
    if (status.variant === "wasm") {
      await commit(reader, plan, cpu, "wasm", signal);
      return finish(plan);
    }

    // A brand new reader is usable before the first optional byte arrives.
    // Never replace a previous generation or downgrade a working GPU reader
    // with an intermediate receipt during an upgrade.
    if (!saved) await commit(reader, plan, cpu, "wasm", signal);
    if (!saved || current) phase = "accelerate";
    let failure;
    try {
      await fetchFiles(missing.slice(cpuMissing));
      const verified = await probe({ variant: status.variant, f16: status.fp16, urls }, signal);
      if (verified?.variant === status.variant) {
        const fp16Keys = manifest.fp16?.[reader] ?? [];
        const activeKeys = verified.f16 ? keys : keys.filter((key) => !fp16Keys.includes(key));
        await commit(reader, plan, activeKeys, status.variant, signal, Boolean(verified.f16));
        return finish(await inspect(reader, "auto", false));
      }
    } catch (error) {
      signal?.throwIfAborted();
      if (backend !== "auto") throw error;
      failure = error;
    }
    // A failed probe or automatic download can fall back only to a
    // complete, verified installation. Never invent a ready CPU status.
    const previous = await inspect(reader, "auto", false);
    signal?.throwIfAborted();
    if (!previous.status.ready) throw failure ?? new Error("Acceleration unavailable.");
    return finish(previous);
  }, signal);
}

export function clear(reader) {
  return write(async () => {
    const { manifest, cacheName } = await readBuild();
    const cache = await caches.open(cacheName);
    const saved = await receipt(cache, reader);
    const removed = [
      ...manifest.readers[reader],
      ...(manifest.fp16?.[reader] ?? []),
      ...manifest.gpu,
      ...(manifest.jspi || []),
    ].map((key) => manifest.files[key].sha256);
    removed.push(...(saved?.hashes ?? []));
    await cache.delete(receiptKey(reader));
    const remove = () => collect(cache, manifest, removed);
    if (navigator.locks) await navigator.locks.request(usage, remove);
    else await remove();
  });
}

// Keep the receipt and sibling objects. Losing an optional FP16 model leaves
// the FP32 installation ready. An explicit repair downloads only missing files.
export function checkModel(reader, key) {
  return write(async () => {
    const { manifest, cacheName } = await readBuild(false);
    if (
      (!manifest.readers[reader]?.includes(key) && !manifest.fp16?.[reader]?.includes(key)) ||
      !key.endsWith(".onnx")
    )
      return;
    const file = manifest.files[key];
    const cache = await caches.open(cacheName);
    const url = objectKey(file.sha256);
    const response = await cache.match(url);
    if (response?.body && (await corrupt(response, file))) await cache.delete(url);
  });
}
