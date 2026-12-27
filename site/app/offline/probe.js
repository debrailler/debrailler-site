import { hardwareAdapter, canSuspend } from "../inference/adapter.js";

globalThis.onmessage = async ({ data }) => {
  if (!data.urls) {
    try {
      // A function returning v128 from i32.const 0 followed by i8x16.splat.
      // prettier-ignore
      const simd = Uint8Array.of(
        0, 97, 115, 109, 1, 0, 0, 0, // WASM header
        1, 5, 1, 96, 0, 1, 123,     // type
        3, 2, 1, 0,                 // function
        10, 8, 1, 6, 0, 65, 0, 253, 15, 11, // code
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
  let f16 = false;
  let runtime;
  try {
    if (data.urls) {
      // An explicit install has cached the selected triplet. Require an
      // actual GPU result before certifying that optional runtime.
      const { createRuntime } = await import("../inference/runtime.js");
      if (data.f16) {
        try {
          runtime = await createRuntime("webgpu", data.urls, {}, 1, data.variant);
          await runtime.checkGpu(true);
          variant = data.variant;
          f16 = true;
        } catch {
          await runtime?.dispose().catch(() => {});
          runtime = undefined;
        }
      }
      if (variant === "wasm") {
        runtime = await createRuntime("webgpu", data.urls, {}, 1, data.variant);
        await runtime.checkGpu(false);
        variant = data.variant;
      }
    } else if (data.discover) {
      const adapter = await hardwareAdapter();
      if (adapter) {
        // Discover before download with neither a model nor a runtime.
        variant = (await canSuspend()) ? "jspi" : "webgpu";
        f16 = Boolean(adapter.features?.has("shader-f16"));
      }
    }
  } catch {
    // Driver or policy refusal leaves the plain CPU reader available.
    variant = "wasm";
    f16 = false;
  } finally {
    await runtime?.dispose().catch(() => {
      variant = "wasm";
      f16 = false;
    });
  }
  globalThis.postMessage({ variant, f16 });
  globalThis.close();
};
