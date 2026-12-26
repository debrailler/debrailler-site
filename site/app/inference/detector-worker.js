import { createRuntime } from "./runtime.js";

// This worker owns only the dynamic detector. It receives tensors, never the
// original image or page raster. The caller waits for release before continuing.
const timings = { loadMs: 0, sessionMs: 0, inferenceMs: 0, runs: 0 };
let runtime;
globalThis.onmessage = async ({ data }) => {
  try {
    if (data.finish) {
      await runtime?.dispose();
      globalThis.postMessage({ finished: true });
      globalThis.close();
      return;
    }
    if (data.urls) {
      runtime = await createRuntime("wasm", data.urls, timings, 1);
      await runtime.select("stage1");
      globalThis.postMessage({ ready: true });
      return;
    }
    const { input, width, height } = data;
    const output = await runtime.run("stage1", input, width, height);
    globalThis.postMessage({ output, timings }, [output.buffer]);
  } catch (error) {
    globalThis.postMessage({
      error: error.message || "Unable to run sign detection.",
      asset: error.asset,
    });
  }
};
