import { tables } from "./engine/decoder/translation.js";
import * as engine from "./inference/index.js";
import * as packs from "./offline/index.js";

export const languages = tables.map(({ id, label, language }) => ({ id, label, lang: language }));
export const getStatus = packs.getStatus;

let current;
let operation;
const translations = new Set();

export async function dispose() {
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

export async function recognize(reader, file, options = {}) {
  const { signal, onProgress, language = defaultLanguage, backend = "auto" } = options;
  signal?.throwIfAborted();
  if (operation) throw new Error("Finish the current scan first.");
  if (current && current.reader !== reader) await dispose();
  const controller = new AbortController();
  operation = controller;
  const cancel = () => controller.abort();
  signal?.addEventListener("abort", cancel, { once: true });
  const active = controller.signal;

  try {
    // Never start an unrequested download on a photo import. A cold offline
    // launch must recover the verified URLs again, even if the UI is ready.
    const start = performance.now();
    const result = await packs.withReader(reader, { backend, signal: active }, async (urls) => {
      active.throwIfAborted();
      current = { reader, urls };
      return engine.recognize(reader, file, {
        signal: active,
        urls,
        backend,
        side: options.side,
        rotation: options.rotation,
        corners: options.corners,
        onProgress,
      });
    });
    const {
      braille: cells,
      backend: used,
      side,
      quarterTurns,
      orientationRetried,
      timings,
    } = result;
    active.throwIfAborted();
    if (!/[\u2801-\u28ff]/u.test(cells))
      throw new Error("No Braille found. Check the framing and lighting, then try again.");

    onProgress?.({ phase: "translate", loaded: 0, total: 1 });
    const translationStart = performance.now();
    // Even if the table cannot translate the page, the user can inspect
    // raw cells, copy them, or try a different code without another scan.
    const translation = await translateResult(cells, language).catch(() => ({
      text: "",
      language,
    }));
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
  } catch (error) {
    if (error.asset) await packs.checkModel(reader, error.asset).catch(() => {});
    throw error;
  } finally {
    signal?.removeEventListener("abort", cancel);
    if (operation === controller) operation = undefined;
  }
}
