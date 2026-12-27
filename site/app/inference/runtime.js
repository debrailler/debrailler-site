import { externalGraph } from "./graph.js";
import { hardwareAdapter, hasJspi } from "./adapter.js";
import { outputShape, runtimeFiles, weights } from "./models.js";
import { documentTensor } from "./tensor.js";

function asset(urls, file) {
  const url = new URL(urls[file] || "", import.meta.url);
  if (!urls[file] || url.origin !== globalThis.location.origin || !/^https?:$/.test(url.protocol)) {
    throw new Error("Missing local reader asset");
  }
  return url.href;
}

async function load(urls, key) {
  const [size, integrity] = weights[key];
  const response = await fetch(asset(urls, key + ".onnx"), {
    mode: "same-origin",
    redirect: "error",
    integrity,
  });
  if (!response.ok) throw new Error("Model unavailable");
  const buffer = await response.arrayBuffer();
  if (buffer.byteLength !== size) throw new Error("Incomplete model");
  return new Uint8Array(buffer);
}

const RGB8_TO_PLANAR_WGSL = `
@group(0) @binding(0) var<storage, read> src: array<u32>;
@group(0) @binding(1) var<storage, read_write> dst: array<f32>;
const PIXELS: u32 = 1048576u;
const INV255: f32 = 1.0 / 255.0;
@compute @workgroup_size(256)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
  let g = gid.x;
  if (g >= PIXELS / 4u) { return; }
  let w0 = src[g * 3u];
  let w1 = src[g * 3u + 1u];
  let w2 = src[g * 3u + 2u];
  let p = g * 4u;
  dst[p] = f32(w0 & 255u) * INV255;
  dst[p + PIXELS] = f32((w0 >> 8u) & 255u) * INV255;
  dst[p + PIXELS * 2u] = f32((w0 >> 16u) & 255u) * INV255;
  dst[p + 1u] = f32((w0 >> 24u) & 255u) * INV255;
  dst[p + 1u + PIXELS] = f32(w1 & 255u) * INV255;
  dst[p + 1u + PIXELS * 2u] = f32((w1 >> 8u) & 255u) * INV255;
  dst[p + 2u] = f32((w1 >> 16u) & 255u) * INV255;
  dst[p + 2u + PIXELS] = f32((w1 >> 24u) & 255u) * INV255;
  dst[p + 2u + PIXELS * 2u] = f32(w2 & 255u) * INV255;
  dst[p + 3u] = f32((w2 >> 8u) & 255u) * INV255;
  dst[p + 3u + PIXELS] = f32((w2 >> 16u) & 255u) * INV255;
  dst[p + 3u + PIXELS * 2u] = f32((w2 >> 24u) & 255u) * INV255;
}
`;

// Pure-CNN static-shape models (zero CPU EP fallbacks) can bind persistent GPU
// buffers and replay captured command graphs across repeated tiles/windows.
const staticDims = {
  printed: [1024, 1024],
  hybrid: [512, 160],
};

// A runtime belongs to one worker and owns at most one session, even during a model switch.
export async function createRuntime(backend, urls, timings, threads = 1, variant = backend) {
  const gpu = backend === "webgpu";
  if (variant === "jspi" && !hasJspi()) throw new Error("JSPI unavailable in this worker");
  const adapter = gpu ? await hardwareAdapter() : null;
  if (gpu && !adapter) throw new Error("Hardware WebGPU is unavailable");
  const hasF16 = Boolean(gpu && adapter.features?.has("shader-f16"));
  timings.runtime = variant;
  const [entry, mjs, wasm] = runtimeFiles(variant).map((file) => asset(urls, file));
  const ort = await import(entry);
  ort.env.wasm.numThreads = gpu || !globalThis.crossOriginIsolated ? 1 : threads;
  timings.threads = ort.env.wasm.numThreads;
  ort.env.wasm.proxy = false;
  ort.env.wasm.wasmPaths = { mjs, wasm };
  ort.env.logLevel = "error";
  let device;
  let rgb8Pipeline;
  let provider = "wasm";
  let lost = false;
  if (gpu) {
    // Let ORT create and own the DeviceId:0 GPUDevice so it negotiates
    // shader-f16, subgroups and full limits, and supports Tensor.fromGpuBuffer.
    ort.env.webgpu.adapter = adapter;
    provider = { name: "webgpu", preferredLayout: "NHWC" };
  }

  function bindDevice() {
    if (!gpu) return;
    const current = ort.env.webgpu.device;
    if (!current || current === device) return;
    device = current;
    lost = false;
    rgb8Pipeline = undefined;
    current.lost.then(() => {
      if (device === current) lost = true;
    });
    current.addEventListener("uncapturederror", () => {
      if (device === current) lost = true;
    });
  }

  let session;
  let active;
  let io;
  let cpuScratch;

  function releaseIo() {
    if (!io) return;
    io.inTensor?.dispose();
    io.outTensor?.dispose();
    io.gpuRgb8?.destroy();
    io.gpuIn?.destroy();
    io.gpuOut?.destroy();
    io.readback?.destroy();
    io = undefined;
  }

  function prepareIo(model) {
    releaseIo();
    if (!gpu || !device || !Object.hasOwn(staticDims, model)) return;
    const [width, height] = staticDims[model];
    const expected = outputShape(model, width, height);
    const outLen = expected.reduce((a, b) => a * b, 1);
    const inBytes = 3 * width * height * 4;
    const outBytes = outLen * 4;
    const gpuIn = device.createBuffer({
      size: inBytes,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST,
    });
    const gpuOut = device.createBuffer({
      size: outBytes,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST,
    });
    const readback = device.createBuffer({
      size: outBytes,
      usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
    });
    const inTensor = ort.Tensor.fromGpuBuffer(gpuIn, {
      dataType: "float32",
      dims: [1, 3, height, width],
    });
    const outTensor = ort.Tensor.fromGpuBuffer(gpuOut, { dataType: "float32", dims: expected });
    let gpuRgb8, bindGroup;
    if (model === "printed") {
      if (!rgb8Pipeline) {
        const module = device.createShaderModule({ code: RGB8_TO_PLANAR_WGSL });
        rgb8Pipeline = device.createComputePipeline({
          layout: "auto",
          compute: { module, entryPoint: "main" },
        });
      }
      gpuRgb8 = device.createBuffer({
        size: 3 * width * height,
        usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
      });
      bindGroup = device.createBindGroup({
        layout: rgb8Pipeline.getBindGroupLayout(0),
        entries: [
          { binding: 0, resource: { buffer: gpuRgb8 } },
          { binding: 1, resource: { buffer: gpuIn } },
        ],
      });
    }
    io = {
      width,
      height,
      outLen,
      outBytes,
      gpuIn,
      gpuOut,
      readback,
      inTensor,
      outTensor,
      gpuRgb8,
      bindGroup,
    };
  }

  async function release() {
    releaseIo();
    device = undefined;
    rgb8Pipeline = undefined;
    if (session) await session.release();
    session = undefined;
    active = undefined;
  }

  async function select(model) {
    if (active === model) return;
    await release();
    const fp16 = Boolean(hasF16 && urls[model + ".fp16.onnx"]);
    const key = fp16 ? model + ".fp16" : model;
    const before = performance.now();
    const bytes = await load(urls, key).catch((error) => {
      throw Object.assign(error, { asset: key + ".onnx" });
    });
    const start = performance.now();
    timings.loadMs += start - before;
    let graph;
    let captured = false;
    try {
      graph = await externalGraph(key, bytes);
      const baseOptions = {
        externalData: [{ path: key + ".onnx", data: bytes }],
        executionProviders: [provider],
        graphOptimizationLevel: "all",
        enableCpuMemArena: !gpu && model !== "stage1",
        enableMemPattern: !gpu && model !== "stage1",
        executionMode: "sequential",
      };
      if (gpu && Object.hasOwn(staticDims, model)) {
        try {
          session = await ort.InferenceSession.create(graph, {
            ...baseOptions,
            enableGraphCapture: true,
          });
          captured = true;
        } catch {
          session = await ort.InferenceSession.create(graph, baseOptions);
        }
      } else {
        session = await ort.InferenceSession.create(graph, baseOptions);
      }
      bindDevice();
    } finally {
      // This pinned ORT unmounts external files when create() finishes.
      graph?.buffer.transfer?.(0);
      bytes.buffer.transfer?.(0);
    }
    timings.threads = ort.env.wasm.numThreads;
    timings.fp16 = fp16;
    timings.graphCapture = captured;
    timings.sessionMs += performance.now() - start;
    const output = model === "printed" ? "probabilities" : "predictions";
    if (session.inputNames.join() !== "rgb" || session.outputNames.join() !== output) {
      throw new Error("Unexpected model interface");
    }
    if (captured && device) prepareIo(model);
    active = model;
  }

  function validateOutput(result, expected) {
    const boxes = expected.length === 3 ? 4 * expected[2] : 0;
    for (let i = 0; i < result.length; i++) {
      const value = result[i];
      if (!Number.isFinite(value) || (i >= boxes && (value < 0 || value > 1))) {
        throw new Error("Invalid model output value");
      }
    }
  }

  async function run(model, data, width, height, { dest, validate = true } = {}) {
    const expected = outputShape(model, width, height);
    if (data.length !== 3 * width * height) throw new Error("Invalid RGB input");
    await select(model);
    const outName = session.outputNames[0];
    if (io && io.width === width && io.height === height) {
      const start = performance.now();
      if (data instanceof Uint8Array && io.gpuRgb8 && rgb8Pipeline) {
        device.queue.writeBuffer(io.gpuRgb8, 0, data);
        const enc = device.createCommandEncoder();
        const pass = enc.beginComputePass();
        pass.setPipeline(rgb8Pipeline);
        pass.setBindGroup(0, io.bindGroup);
        pass.dispatchWorkgroups((width * height) / 4 / 256);
        pass.end();
        device.queue.submit([enc.finish()]);
      } else {
        let floats = data;
        if (data instanceof Uint8Array) {
          cpuScratch ??= new Float32Array(3 * width * height);
          floats = documentTensor(data, cpuScratch);
        }
        device.queue.writeBuffer(io.gpuIn, 0, floats);
      }
      await session.run({ rgb: io.inTensor }, { [outName]: io.outTensor });
      const copy = device.createCommandEncoder();
      copy.copyBufferToBuffer(io.gpuOut, 0, io.readback, 0, io.outBytes);
      device.queue.submit([copy.finish()]);
      await io.readback.mapAsync(GPUMapMode.READ);
      let result;
      try {
        const mapped = new Float32Array(io.readback.getMappedRange());
        if (dest && dest.length === io.outLen) {
          dest.set(mapped);
          result = dest;
        } else {
          result = Float32Array.from(mapped);
        }
      } finally {
        io.readback.unmap();
      }
      timings.inferenceMs += performance.now() - start;
      timings.runs++;
      if (lost) throw new Error("Graphics device lost");
      if (validate) validateOutput(result, expected);
      return result;
    }

    let floats = data;
    if (data instanceof Uint8Array) {
      if (cpuScratch?.length !== 3 * width * height)
        cpuScratch = new Float32Array(3 * width * height);
      floats = documentTensor(data, cpuScratch);
    }
    const rgb = new ort.Tensor("float32", floats, [1, 3, height, width]);
    let tensor;
    try {
      const start = performance.now();
      const outputs = await session.run({ rgb });
      timings.inferenceMs += performance.now() - start;
      timings.runs++;
      if (lost) throw new Error("Graphics device lost");
      tensor = outputs[outName];
      if (tensor?.type !== "float32" || tensor.dims.join() !== expected.join()) {
        throw new Error("Invalid model result");
      }
      const raw = tensor.data;
      let result = raw;
      if (dest && dest.length === raw.length) {
        dest.set(raw);
        result = dest;
      }
      if (validate) validateOutput(result, expected);
      return result;
    } finally {
      tensor?.dispose();
      rgb.dispose();
    }
  }

  return {
    run,
    select,
    async checkGpu(f16 = false) {
      if (!gpu || session) throw new Error("Invalid GPU check");
      // Untrained 4-literal Relu (IR 9, opset 17). The f16 probe wraps Relu
      // with Cast(f32->f16) and Cast(f16->f32) to verify shader-f16 execution.
      const b64 = f16
        ? "CAk6cAoZCgF4EgN4MTYiBENhc3QqCQoCdG8YCqABAgoQCgN4MTYSA3kxNiIEUmVsdQoZCgN5MTYSAXkiBENhc3QqCQoCdG8YAaABAhIEdGVzdFoPCgF4EgoKCAgBEgQKAggEYg8KAXkSCgoICAESBAoCCARCBAoAEBE="
        : "CAk6NgoMCgF4EgF5IgRSZWx1EgR0ZXN0Wg8KAXgSCgoICAESBAoCCARiDwoBeRIKCggIARIECgIIBEICEBE=";
      const graph = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
      session = await ort.InferenceSession.create(graph, {
        executionProviders: [provider],
        // Exercise the same readback path as the real models, with CPU
        // placement disallowed for these known GPU operators.
        extra: { session: { disable_cpu_ep_fallback: "1" } },
        enableCpuMemArena: false,
        executionMode: "sequential",
      });
      bindDevice();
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
        if (cpuScratch?.byteLength) cpuScratch.buffer.transfer?.(0);
        cpuScratch = undefined;
      } finally {
        device?.destroy();
      }
    },
  };
}
