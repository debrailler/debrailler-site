import { hardwareAdapter, canSuspend } from "../inference/adapter.js";

globalThis.onmessage = async ({ data }) => {
  if (!data.urls) {
    try {
      // Validate i32.const 0 followed by i8x16.splat. ORT requires SIMD.
      const simd = Uint8Array.of(
        0,
        97,
        115,
        109,
        1,
        0,
        0,
        0,
        1,
        5,
        1,
        96,
        0,
        1,
        123,
        3,
        2,
        1,
        0,
        10,
        8,
        1,
        6,
        0,
        65,
        0,
        253,
        15,
        11,
      );
      if (!WebAssembly.validate(simd) || !WebAssembly.instantiateStreaming) throw new Error();
      const canvas = new OffscreenCanvas(1, 1);
      const ctx = canvas.getContext("2d");
      const bitmap = await createImageBitmap(ctx.getImageData(0, 0, 1, 1));
      ctx.drawImage(bitmap, 0, 0);
      bitmap.close();
      globalThis.postMessage("supported");
    } catch {
      globalThis.postMessage("unsupported");
      return;
    }
  }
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
