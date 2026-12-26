import { tables, suggestTable, translate as backTranslate } from "./engine/decoder/index.js";
import * as engine from "./inference/index.js";
import * as packs from "./offline/index.js";

export const languages = tables.map(({ id, label, language }) => ({ id, label, lang: language }));
export const getStatus = packs.getStatus;

let current;
let operation;

export async function dispose() {
  operation?.abort();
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

const defaultLanguage = "englishUncontracted";

export async function translate(cells, language = defaultLanguage) {
  if (!current) throw new Error("Open a reader to translate this result.");
  return backTranslate(cells, language, current.urls);
}

// Translate every line under the same explicit table. Suggestions are requested
// separately, after displaying this result, and cannot change its text.
export async function translateResult(cells, language = defaultLanguage) {
  return { text: await translate(cells, language), language };
}

export async function suggestCode(cells, language) {
  if (!current) return null;
  return suggestTable(cells, language, current.urls);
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
    const status = await getStatus(reader, { backend });
    active.throwIfAborted();
    if (!status.ready) throw new Error("Download the reader before translating.");
    if (!current) await prepare(reader, { signal: active, backend, onProgress });
    active.throwIfAborted();
    const { urls } = current;
    const start = performance.now();
    const {
      braille: cells,
      backend: used,
      side,
      quarterTurns,
      orientationRetried,
      timings,
    } = await engine.recognize(reader, file, {
      signal: active,
      urls,
      backend,
      side: options.side,
      rotation: options.rotation,
      corners: options.corners,
      onProgress,
    });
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
  } finally {
    signal?.removeEventListener("abort", cancel);
    if (operation === controller) operation = undefined;
  }
}
