import { outputShape, runtimeFiles, weights } from "./models.js";

function asset(urls, file) {
  const url = new URL(urls[file] || "", import.meta.url);
  if (!urls[file] || url.origin !== globalThis.location.origin || !/^https?:$/.test(url.protocol)) {
    throw new Error("Missing local reader asset");
  }
  return url.href;
}

async function load(urls, model) {
  const [size, integrity] = weights[model];
  const response = await fetch(asset(urls, model + ".onnx"), {
    mode: "same-origin",
    redirect: "error",
    integrity,
  });
  if (!response.ok) throw new Error("Model unavailable");
  const buffer = await response.arrayBuffer();
  if (buffer.byteLength !== size) throw new Error("Incomplete model");
  return new Uint8Array(buffer);
}

// A runtime belongs to one worker and owns at most one session, even during a model switch.
export async function createRuntime(backend, urls, timings, threads = 1) {
  const gpu = backend === "webgpu";
  let adapter;
  if (gpu) {
    const choose = () => navigator.gpu?.requestAdapter({ powerPreference: "high-performance" });
    adapter = await choose();
    if (!adapter && navigator.gpu) {
      // A cold browser can expose navigator.gpu before its GPU process is ready.
      await new Promise((resolve) => setTimeout(resolve, 350));
      adapter = await choose();
    }
    const info = adapter?.info;
    if (
      !adapter ||
      adapter.isFallbackAdapter ||
      info?.isFallbackAdapter ||
      /swiftshader|llvmpipe|software/i.test([info?.architecture, info?.description].join(" "))
    ) {
      throw new Error("Hardware WebGPU is unavailable");
    }
  }
  const [entry, mjs, wasm] = runtimeFiles(backend).map((file) => asset(urls, file));
  const ort = await import(entry);
  ort.env.wasm.numThreads = gpu || !globalThis.crossOriginIsolated ? 1 : threads;
  timings.threads = ort.env.wasm.numThreads;
  ort.env.wasm.proxy = false;
  ort.env.wasm.wasmPaths = { mjs, wasm };
  ort.env.logLevel = "error";
  let device;
  let provider = "wasm";
  let lost = false;
  if (gpu) {
    device = await adapter.requestDevice();
    device.lost.then(() => {
      lost = true;
    });
    device.addEventListener("uncapturederror", () => {
      lost = true;
    });
    ort.env.webgpu.adapter = adapter;
    provider = { name: "webgpu", device, preferredLayout: "NHWC" };
  }

  let session;
  let active;
  async function release() {
    if (session) await session.release();
    session = undefined;
    active = undefined;
  }
  async function select(model) {
    if (active === model) return;
    await release();
    const before = performance.now();
    const bytes = await load(urls, model);
    const start = performance.now();
    timings.loadMs += start - before;
    session = await ort.InferenceSession.create(bytes, {
      executionProviders: [provider],
      graphOptimizationLevel: "all",
      enableCpuMemArena: false,
      enableMemPattern: !gpu && model !== "stage1",
      executionMode: "sequential",
    });
    // The pinned ORT web adapter has copied this buffer into its own heap.
    // Avoid waiting for a GC cycle before the next arm or the first big tile.
    bytes.buffer.transfer?.(0);
    timings.threads = ort.env.wasm.numThreads;
    timings.sessionMs += performance.now() - start;
    const output = model === "printed" ? "probabilities" : "predictions";
    if (session.inputNames.join() !== "rgb" || session.outputNames.join() !== output) {
      throw new Error("Unexpected model interface");
    }
    active = model;
  }
  async function run(model, data, width, height) {
    const expected = outputShape(model, width, height);
    if (data.length !== 3 * width * height) throw new Error("Invalid RGB input");
    await select(model);
    const rgb = new ort.Tensor("float32", data, [1, 3, height, width]);
    let tensor;
    try {
      const start = performance.now();
      const outputs = await session.run({ rgb });
      timings.inferenceMs += performance.now() - start;
      timings.runs++;
      if (lost) throw new Error("Graphics device lost");
      tensor = outputs[session.outputNames[0]];
      if (tensor?.type !== "float32" || tensor.dims.join() !== expected.join()) {
        throw new Error("Invalid model result");
      }
      const result = tensor.data;
      const boxes = expected.length === 3 ? 4 * expected[2] : 0;
      for (let i = 0; i < result.length; i++) {
        const value = result[i];
        if (!Number.isFinite(value) || (i >= boxes && (value < 0 || value > 1))) {
          throw new Error("Invalid model output value");
        }
      }
      return result;
    } finally {
      tensor?.dispose();
      rgb.dispose();
    }
  }
  return {
    run,
    select,
    async dispose() {
      try {
        await release();
      } finally {
        device?.destroy();
      }
    },
  };
}
