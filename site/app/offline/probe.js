import { hardwareAdapter, canSuspend } from "../inference/adapter.js";

globalThis.onmessage = async ({ data }) => {
  let variant = "wasm";
  let runtime;
  try {
    if (data.urls) {
      // An explicit install has cached the selected triplet. Require an
      // actual GPU result before certifying that optional runtime.
      const { createRuntime } = await import("../inference/runtime.js");
      runtime = await createRuntime("webgpu", data.urls, {}, 1, data.variant);
      await runtime.checkGpu();
      variant = data.variant;
    } else if (await hardwareAdapter()) {
      // Discover before download with neither a model nor a runtime.
      variant = (await canSuspend()) ? "jspi" : "webgpu";
    }
  } catch {
    // Driver or policy refusal leaves the plain CPU reader available.
  } finally {
    await runtime?.dispose().catch(() => {
      variant = "wasm";
    });
  }
  globalThis.postMessage(variant);
  globalThis.close();
};
