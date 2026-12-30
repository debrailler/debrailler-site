import { createSignRuntime } from "./detector.js";
import { preloadDecoder, readDocument, readSigns } from "../engine/decoder/index.js";
import { rasterize } from "./image.js";
import { createRuntime } from "./runtime.js";
import { documentTensor } from "./tensor.js";
import { sceneTensor } from "./scene.js";
import { outputShape } from "./models.js";

let warmState;
let warmPending;

function retryTarget(error, timings, runtime) {
  // Only retry a precision that was actually selected. A required model
  // failure also prevents WASM from running. Device loss rules out both GPU paths.
  if (timings.fp16 && !runtime?.deviceLost) return "fp32";
  if (!error.asset) return "wasm";
}

async function prewarm({ warm, backend, urls, threads, variant, warmKey }) {
  const signs = warm === "signs";
  if (!signs && (warm !== "document" || backend !== "webgpu")) return false;
  if (warmState?.key === warmKey) return true;
  if (warmState) {
    await warmState.runtime?.dispose().catch(() => {});
    warmState = undefined;
  }
  const timings = { loadMs: 0, sessionMs: 0, inferenceMs: 0, runs: 0 };
  const decoderPreload = preloadDecoder(signs ? "scene" : "document", urls).catch(() => {});
  let runtime;
  try {
    runtime = await createRuntime(backend, urls, timings, threads, variant);
    if (signs) await runtime.select("stage1");
    else await runtime.warmup("printed");
    await decoderPreload;
    warmState = { key: warmKey, runtime, decoderPreload };
    return true;
  } catch (error) {
    error.retry = retryTarget(error, timings, runtime);
    await runtime?.dispose().catch(() => {});
    throw error;
  }
}

async function recognize({
  reader,
  image,
  size,
  rotation,
  corners,
  side,
  backend,
  urls,
  threads,
  variant,
  warmKey,
}) {
  const start = performance.now();
  const timings = { loadMs: 0, sessionMs: 0, inferenceMs: 0, runs: 0 };
  const documentMode = reader === "document";
  if (warmPending) await warmPending;
  let reused = null;
  if (warmState) {
    if (warmKey && warmState.key === warmKey) {
      reused = warmState;
    } else {
      await warmState.runtime?.dispose().catch(() => {});
    }
    warmState = undefined;
  }
  // Overlap fetching and compiling document.wasm / scene.wasm with image
  // rasterization and ORT session creation instead of paying for it serially.
  const decoderPreload =
    reused?.decoderPreload ??
    preloadDecoder(documentMode ? "document" : "scene", urls).catch(() => {});
  const page = await rasterize(image, size, rotation, corners);
  timings.imageMs = performance.now() - start;
  const report = (phase, loaded = 0) =>
    globalThis.postMessage({ progress: { phase, loaded, total: 1 } });
  let runtime;
  let input, previous;
  let inferenceFailure = false;
  async function predict(request, dest) {
    const model = documentMode ? "printed" : request.model;
    const { width, height } = documentMode ? { width: 1024, height: 1024 } : request.canvas;
    outputShape(model, width, height);
    try {
      if (documentMode) {
        await runtime.select(model);
        if (backend === "webgpu") {
          // Upload raw packed RGB8 straight to the GPU WGSL shader and copy
          // readback directly into document.wasm memory (validated in WASM SIMD).
          return await runtime.run(model, request, width, height, { dest, validate: false });
        }
        if (input?.length !== 3 * width * height) {
          if (input?.byteLength) input.buffer.transfer?.(0);
          input = undefined;
        }
        input ??= new Float32Array(3 * width * height);
        documentTensor(request, input);
        return await runtime.run(model, input, width, height, { dest, validate: false });
      }
      // Both decoders finish copying each prediction before requesting the next.
      // Return the previous output storage promptly on long, multi-tile pages.
      previous?.buffer.transfer?.(0);
      previous = undefined;
      if (input?.length !== 3 * width * height) {
        if (input?.byteLength) input.buffer.transfer?.(0);
        input = undefined;
      }
      await runtime.select(model);
      input ??= new Float32Array(3 * width * height);
      sceneTensor(page, request, input);
      previous = await runtime.run(model, input, width, height);
      // A nested detector takes the buffer by transfer. Do not try to
      // detach it twice on the 1280 pass, model changes or teardown.
      if (!input.byteLength) input = undefined;
      return previous;
    } catch (error) {
      inferenceFailure = true;
      throw error;
    }
  }
  try {
    report("load");
    inferenceFailure = true;
    if (reused) {
      runtime = reused.runtime;
      runtime.setTimings(timings);
    } else {
      runtime =
        !documentMode && backend === "wasm" && threads === 1
          ? await createSignRuntime(urls, timings)
          : await createRuntime(backend, urls, timings, threads, variant);
      await runtime.select(documentMode ? "printed" : "stage1");
    }
    inferenceFailure = false;
    report("inference");
    await decoderPreload;
    const read = documentMode ? readDocument : readSigns;
    const result = await read(page, {
      urls,
      predict,
      side,
      onProgress: (value) => report("inference", value),
    });
    report("decode", 1);
    const braille = result.text;
    return {
      braille,
      cells: braille,
      quarterTurns: result.quarterTurns,
      orientationRetried: result.orientationRetried,
      cellCount: result.cells.length,
      dotCount: result.dots.length,
      width: page.width,
      height: page.height,
      backend,
      timings,
    };
  } catch (error) {
    if (inferenceFailure) error.retry = retryTarget(error, timings, runtime);
    throw error;
  } finally {
    // The raster belongs to this worker. Drop it before any idle interval.
    page.data.fill(0);
    if (input?.byteLength) input.buffer.transfer?.(0);
    previous?.buffer.transfer?.(0);
    if (threads > 1) await runtime?.dispose();
    else await runtime?.dispose().catch(() => {});
  }
}

globalThis.onmessage = async ({ data }) => {
  try {
    if (data?.warm) {
      warmPending = prewarm(data);
      globalThis.postMessage({ warmed: await warmPending });
      warmPending = undefined;
      return;
    }
    const result = await recognize(data);
    globalThis.postMessage({ result });
  } catch (error) {
    globalThis.postMessage({
      error: error.message || "Reading failed.",
      asset: error.asset,
      retry: error.retry,
    });
  }
};
