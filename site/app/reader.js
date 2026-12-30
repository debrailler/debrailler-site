import { tables } from "./engine/decoder/translation.js";
import * as engine from "./inference/index.js";
import * as packs from "./offline/index.js";

export const languages = tables.map(({ id, label, language }) => ({ id, label, lang: language }));
export const getStatus = packs.getStatus;

let current;
let operation;
let warmRequest = 0;
const translations = new Set();

export async function dispose() {
  warmRequest++;
  operation?.abort();
  for (const cancel of translations) cancel();
  operation = undefined;
  current = undefined;
  await engine.dispose();
}

export async function clear(reader) {
  await dispose();
  return packs.clear(reader);
}

export async function prewarm(reader) {
  if (operation) return;
  // A mode change or Retake can dispose the reader during the pack lookup.
  const request = ++warmRequest;
  const urls = await packs.openReader(reader).catch(() => null);
  if (!urls || operation || request !== warmRequest) return;
  engine.prewarm(reader, { urls });
}

// Use URLs from the controlling worker so the model and decoder can't drift
// apart when another tab downloads a new version.
export async function prepare(reader, options = {}) {
  if (current && current.reader !== reader) await dispose();
  const pack = await packs.prepare(reader, options);
  options.signal?.throwIfAborted();
  if (!pack.ready || !pack.urls) throw new Error("Please download the reader again.");
  current = { reader, urls: pack.urls };
  return pack;
}

// A failed module import stays rejected for the lifetime of its realm.
// Keep translation disposable so reinstalling in a sibling tab can recover
// immediately, even when a table was evicted between OCR and translation.
function decode(action, cells, language) {
  const worker = new Worker(new URL("./translation-worker.js", import.meta.url), {
    type: "module",
  });
  const signal = operation?.signal;
  let cancel, timeout;
  return new Promise((resolve, reject) => {
    cancel = () => reject(signal?.reason || new DOMException("Cancelled", "AbortError"));
    translations.add(cancel);
    signal?.addEventListener("abort", cancel, { once: true });
    const fail = () => reject(new Error("Translation unavailable."));
    timeout = setTimeout(fail, 60_000);
    worker.onerror = worker.onmessageerror = fail;
    worker.onmessage = ({ data }) => (data.error ? fail() : resolve(data.value));
    worker.postMessage({ action, cells, language, urls: current.urls });
  }).finally(() => {
    translations.delete(cancel);
    clearTimeout(timeout);
    signal?.removeEventListener("abort", cancel);
    worker.terminate();
  });
}

const defaultLanguage = "englishUncontracted";

export async function translate(cells, language = defaultLanguage) {
  if (!current) throw new Error("Open a reader to translate this result.");
  return decode("translate", cells, language);
}

// Translate every line under the same explicit table. Suggestions are requested
// separately, after displaying this result, and cannot change its text.
export async function translateResult(cells, language = defaultLanguage) {
  return { text: await translate(cells, language), language };
}

export async function suggestCode(cells, language) {
  if (!current) return null;
  return decode("suggest", cells, language);
}

// Pre-warm a disposable translation worker during inference so compiling
// louis.wasm and loading the selected table overlaps with model execution.
// Always terminate on completion, error or abort so no worker lingers and
// sibling-tab table evictions recover immediately on a fresh realm.
function createWarmTranslator(language, urls, signal) {
  let worker;
  let ready;
  let warmDone = false;
  let failed = false;
  let cancel;
  let timeout;
  const close = () => {
    clearTimeout(timeout);
    if (cancel) signal?.removeEventListener("abort", cancel);
    cancel = undefined;
    if (worker) {
      worker.onmessage = worker.onerror = worker.onmessageerror = null;
      worker.terminate();
      worker = undefined;
    }
  };
  return {
    start() {
      if (worker || failed || signal?.aborted) return;
      try {
        worker = new Worker(new URL("./translation-worker.js", import.meta.url), {
          type: "module",
        });
      } catch {
        failed = true;
        return;
      }
      ready = new Promise((resolve) => {
        const fail = () => {
          failed = true;
          close();
          resolve(false);
        };
        cancel = () => {
          failed = true;
          close();
          resolve(false);
        };
        signal?.addEventListener("abort", cancel, { once: true });
        timeout = setTimeout(fail, 60_000);
        worker.onerror = worker.onmessageerror = fail;
        worker.onmessage = ({ data }) => {
          clearTimeout(timeout);
          if (data?.warmed) {
            warmDone = true;
            resolve(true);
          } else fail();
        };
        worker.postMessage({ action: "warm", language, urls });
      });
    },
    async translate(cells) {
      if (ready && !warmDone && !failed) await ready;
      signal?.throwIfAborted();
      if (!worker || failed || !warmDone) return decode("translate", cells, language);
      const activeWorker = worker;
      let abortCancel;
      let timer;
      try {
        return await new Promise((resolve, reject) => {
          abortCancel = () => reject(signal?.reason || new DOMException("Cancelled", "AbortError"));
          translations.add(abortCancel);
          signal?.addEventListener("abort", abortCancel, { once: true });
          const fail = () => reject(new Error("Translation unavailable."));
          timer = setTimeout(fail, 60_000);
          activeWorker.onerror = activeWorker.onmessageerror = fail;
          activeWorker.onmessage = ({ data }) => (data.error ? fail() : resolve(data.value));
          activeWorker.postMessage({ action: "translate", cells, language, urls });
        });
      } finally {
        translations.delete(abortCancel);
        clearTimeout(timer);
        signal?.removeEventListener("abort", abortCancel);
        close();
      }
    },
    close,
  };
}

export async function recognize(reader, file, options = {}) {
  const { signal, onProgress, language = defaultLanguage, backend = "auto" } = options;
  signal?.throwIfAborted();
  if (!operation && current && current.reader !== reader) {
    await dispose();
    signal?.throwIfAborted();
  }
  if (operation) throw new Error("Finish the current scan first.");
  const controller = new AbortController();
  warmRequest++;
  operation = controller;
  const cancel = () => {
    if (operation !== controller) return;
    // The scan may still be waiting for the pack lock, before engine.recognize.
    engine.releaseInactiveWorkers();
    controller.abort();
  };
  signal?.addEventListener("abort", cancel, { once: true });
  const active = controller.signal;
  const failedModels = new Set();

  const start = performance.now();
  async function scan(urls) {
    active.throwIfAborted();
    current = { reader, urls };
    // On memory-constrained WebKit, starting Liblouis alongside the Signs
    // detector can exhaust WASM memory when the region reader starts.
    // With a low or unknown budget, translate after the scan worker exits.
    const warmTranslation = reader !== "signs" || navigator.deviceMemory > 4;
    const translator = createWarmTranslator(language, urls, active);
    try {
      const {
        cells,
        backend: used,
        side,
        quarterTurns,
        orientationRetried,
        timings,
      } = await engine.recognize(reader, file, {
        ...options,
        signal: active,
        urls,
        onModelError: (asset) => failedModels.add(asset),
        onProgress(progress) {
          if (warmTranslation && progress?.phase === "inference") translator.start();
          onProgress?.(progress);
        },
      });
      active.throwIfAborted();
      if (!/[\u2801-\u28ff]/u.test(cells))
        throw new Error("No Braille found. Check the framing and lighting, then try again.");

      onProgress?.({ phase: "translate", loaded: 0, total: 1 });
      const translationStart = performance.now();
      // Even if the table cannot translate the page, the user can inspect
      // raw cells, copy them, or try a different code without another scan.
      const translation = await translator
        .translate(cells)
        .then((text) => ({ text, language }))
        .catch(() => ({ text: "", language }));
      active.throwIfAborted();
      const end = performance.now();
      return {
        cells,
        ...translation,
        backend: used,
        side,
        quarterTurns,
        orientationRetried,
        timings: { ...timings, translationMs: end - translationStart, totalMs: end - start },
      };
    } finally {
      translator.close();
    }
  }

  try {
    // Resolve the verified files on every scan and protect them through
    // the first translation, including the lazy Liblouis import.
    return await packs.withReader(reader, { backend, signal: active }, scan);
  } finally {
    // Release the scan lock before taking the cache write lock, even when
    // fallback succeeded. Only a confirmed checksum mismatch evicts a model.
    for (const asset of failedModels) await packs.checkModel(reader, asset).catch(() => {});
    signal?.removeEventListener("abort", cancel);
    if (operation === controller) operation = undefined;
  }
}
