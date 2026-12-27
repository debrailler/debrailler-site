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

// Converts packed 8-bit RGB directly into ImageNet-normalized NHWC float16
// (2 half-floats per u32 via core-WGSL pack2x16float — no shader-f16 WGSL
// extension needed). 4 pixels (3 u32 reads) -> 12 f16s (6 coalesced u32 writes).
const RGB8_TO_NHWC_F16_WGSL = `
@group(0) @binding(0) var<storage, read> src: array<u32>;
@group(0) @binding(1) var<storage, read_write> dst: array<u32>;
const QUADS: u32 = 262144u;
const SR: f32 = 1.0 / (255.0 * 0.229);
const SG: f32 = 1.0 / (255.0 * 0.224);
const SB: f32 = 1.0 / (255.0 * 0.225);
const BR: f32 = -0.485 / 0.229;
const BG: f32 = -0.456 / 0.224;
const BB: f32 = -0.406 / 0.225;
@compute @workgroup_size(256)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
  let g = gid.x;
  if (g >= QUADS) { return; }
  let w0 = src[g * 3u];
  let w1 = src[g * 3u + 1u];
  let w2 = src[g * 3u + 2u];
  let r0 = f32(w0 & 255u) * SR + BR;
  let g0 = f32((w0 >> 8u) & 255u) * SG + BG;
  let b0 = f32((w0 >> 16u) & 255u) * SB + BB;
  let r1 = f32((w0 >> 24u) & 255u) * SR + BR;
  let g1 = f32(w1 & 255u) * SG + BG;
  let b1 = f32((w1 >> 8u) & 255u) * SB + BB;
  let r2 = f32((w1 >> 16u) & 255u) * SR + BR;
  let g2 = f32((w1 >> 24u) & 255u) * SG + BG;
  let b2 = f32(w2 & 255u) * SB + BB;
  let r3 = f32((w2 >> 8u) & 255u) * SR + BR;
  let g3 = f32((w2 >> 16u) & 255u) * SG + BG;
  let b3 = f32((w2 >> 24u) & 255u) * SB + BB;
  let o = g * 6u;
  dst[o] = pack2x16float(vec2<f32>(r0, g0));
  dst[o + 1u] = pack2x16float(vec2<f32>(b0, r1));
  dst[o + 2u] = pack2x16float(vec2<f32>(g1, b1));
  dst[o + 3u] = pack2x16float(vec2<f32>(r2, g2));
  dst[o + 4u] = pack2x16float(vec2<f32>(b2, r3));
  dst[o + 5u] = pack2x16float(vec2<f32>(g3, b3));
}
`;

// Pure-CNN static-shape models (zero CPU EP fallbacks) can bind persistent GPU
// buffers and replay captured command graphs across repeated tiles/windows.
const staticDims = {
  printed: [1024, 1024],
  hybrid: [512, 160],
};

// A runtime belongs to one worker and owns at most one session, even during a model switch.
export async function createRuntime(backend, urls, timingsRef, threads = 1, variant = backend) {
  let timings = timingsRef;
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
  let rgb8PlanarPipeline;
  let rgb8NhwcF16Pipeline;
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
    rgb8PlanarPipeline = undefined;
    rgb8NhwcF16Pipeline = undefined;
    current.lost.then(() => {
      if (device === current) lost = true;
    });
    current.addEventListener("uncapturederror", () => {
      if (device === current) lost = true;
    });
  }

  let session;
  let active;
  let activeFp16 = false;
  let activeCaptured = false;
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

  function prepareIo(model, fp16) {
    releaseIo();
    if (!gpu || !device || !Object.hasOwn(staticDims, model)) return;
    const [width, height] = staticDims[model];
    const expected = outputShape(model, width, height);
    const outLen = expected.reduce((a, b) => a * b, 1);
    const nhwcF16 = model === "printed" && fp16;
    const inBytes = 3 * width * height * (nhwcF16 ? 2 : 4);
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
      dataType: nhwcF16 ? "float16" : "float32",
      dims: nhwcF16 ? [1, height, width, 3] : [1, 3, height, width],
    });
    const outTensor = ort.Tensor.fromGpuBuffer(gpuOut, { dataType: "float32", dims: expected });
    let gpuRgb8, bindGroup, pipeline;
    if (model === "printed") {
      if (nhwcF16) {
        if (!rgb8NhwcF16Pipeline) {
          const module = device.createShaderModule({ code: RGB8_TO_NHWC_F16_WGSL });
          rgb8NhwcF16Pipeline = device.createComputePipeline({
            layout: "auto",
            compute: { module, entryPoint: "main" },
          });
        }
        pipeline = rgb8NhwcF16Pipeline;
      } else {
        if (!rgb8PlanarPipeline) {
          const module = device.createShaderModule({ code: RGB8_TO_PLANAR_WGSL });
          rgb8PlanarPipeline = device.createComputePipeline({
            layout: "auto",
            compute: { module, entryPoint: "main" },
          });
        }
        pipeline = rgb8PlanarPipeline;
      }
      gpuRgb8 = device.createBuffer({
        size: 3 * width * height,
        usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
      });
      bindGroup = device.createBindGroup({
        layout: pipeline.getBindGroupLayout(0),
        entries: [
          { binding: 0, resource: { buffer: gpuRgb8 } },
          { binding: 1, resource: { buffer: gpuIn } },
        ],
      });
    }
    io = {
      width,
      height,
      nhwcF16,
      outLen,
      outBytes,
      gpuIn,
      gpuOut,
      readback,
      inTensor,
      outTensor,
      gpuRgb8,
      bindGroup,
      pipeline,
    };
  }

  async function release() {
    releaseIo();
    device = undefined;
    rgb8PlanarPipeline = undefined;
    rgb8NhwcF16Pipeline = undefined;
    if (session) await session.release();
    session = undefined;
    active = undefined;
    activeFp16 = false;
    activeCaptured = false;
  }

  async function select(model) {
    if (active === model) return;
    await release();
    const fp16 = Boolean(hasF16 && urls[model + ".fp16.onnx"]);
    // Report the selected precision even if loading or creating the session fails.
    timings.fp16 = fp16;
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
        enableCpuMemArena: !gpu && threads > 1 && model !== "stage1",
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
    timings.graphCapture = captured;
    timings.sessionMs += performance.now() - start;
    const output = model === "printed" ? "probabilities" : "predictions";
    if (session.inputNames.join() !== "rgb" || session.outputNames.join() !== output) {
      throw new Error("Unexpected model interface");
    }
    if (device && Object.hasOwn(staticDims, model) && (captured || (model === "printed" && fp16))) {
      prepareIo(model, fp16);
    }
    active = model;
    activeFp16 = fp16;
    activeCaptured = captured;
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
      if (data instanceof Uint8Array && io.gpuRgb8 && io.pipeline) {
        device.queue.writeBuffer(io.gpuRgb8, 0, data);
        const enc = device.createCommandEncoder();
        const pass = enc.beginComputePass();
        pass.setPipeline(io.pipeline);
        pass.setBindGroup(0, io.bindGroup);
        pass.dispatchWorkgroups((width * height) / 4 / 256);
        pass.end();
        device.queue.submit([enc.finish()]);
      } else {
        if (io.nhwcF16) throw new Error("Expected RGB8 input for FP16 printed model");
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
    get deviceLost() {
      return lost;
    },
    setTimings(next) {
      timings = next;
      timings.runtime = variant;
      timings.threads = ort.env.wasm.numThreads;
      timings.fp16 = activeFp16;
      timings.graphCapture = activeCaptured;
    },
    async warmup(model) {
      await select(model);
      if (!gpu || !io || !activeCaptured || lost) return;
      const outName = session.outputNames[0];
      await session.run({ rgb: io.inTensor }, { [outName]: io.outTensor });
      if (lost) throw new Error("Graphics device lost");
    },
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
      // ORT owns the device. Release our buffers and session before worker teardown.
      await release();
      if (cpuScratch?.byteLength) cpuScratch.buffer.transfer?.(0);
      cpuScratch = undefined;
    },
  };
}
