import { externalGraph } from "./graph.js";
import { hardwareAdapter, hasJspi } from "./adapter.js";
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
export async function createRuntime(backend, urls, timings, threads = 1, variant = backend) {
  const gpu = backend === "webgpu";
  if (variant === "jspi" && !hasJspi()) throw new Error("JSPI unavailable in this worker");
  const adapter = gpu ? await hardwareAdapter() : null;
  if (gpu && !adapter) throw new Error("Hardware WebGPU is unavailable");
  timings.runtime = variant;
  const [entry, mjs, wasm] = runtimeFiles(variant).map((file) => asset(urls, file));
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
    const bytes = await load(urls, model).catch((error) => {
      throw Object.assign(error, { asset: model + ".onnx" });
    });
    const start = performance.now();
    timings.loadMs += start - before;
    let graph;
    try {
      graph = await externalGraph(model, bytes);
      session = await ort.InferenceSession.create(graph, {
        externalData: [{ path: model + ".onnx", data: bytes }],
        executionProviders: [provider],
        graphOptimizationLevel: "all",
        enableCpuMemArena: false,
        enableMemPattern: !gpu && model !== "stage1",
        executionMode: "sequential",
      });
    } finally {
      // This pinned ORT unmounts external files when create() finishes.
      graph?.buffer.transfer?.(0);
      bytes.buffer.transfer?.(0);
    }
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
    async checkGpu() {
      if (!gpu || session) throw new Error("Invalid GPU check");
      // A single untrained Relu on four literals. IR 9, opset 17, f32[4].
      const graph = Uint8Array.from(
        atob(
          "CAk6NgoMCgF4EgF5IgRSZWx1EgR0ZXN0Wg8KAXgSCgoICAESBAoCCARiDwoBeRIKCggIARIECgIIBEICEBE=",
        ),
        (c) => c.charCodeAt(0),
      );
      session = await ort.InferenceSession.create(graph, {
        executionProviders: [provider],
        // Exercise the same readback path as the real models, with CPU
        // placement disallowed for this single known GPU operator.
        extra: { session: { disable_cpu_ep_fallback: "1" } },
        enableCpuMemArena: false,
        executionMode: "sequential",
      });
      const x = new ort.Tensor("float32", Float32Array.of(-2, 1, 0, 3), [4]);
      let y;
      try {
        ({ y } = await session.run({ x }));
        if (y.data.join() !== "0,1,0,3" || lost) throw new Error("GPU verification failed");
      } finally {
        y?.dispose();
        x.dispose();
      }
    },
    async dispose() {
      try {
        await release();
      } finally {
        device?.destroy();
      }
    },
  };
}
