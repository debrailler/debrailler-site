// SHA-256 digests in Subresource Integrity format. Never choose a model by filename alone.
export const weights = {
  printed: [31639740, "sha256-cGBW9TAXY/pqSTB09iQUsREs2OZbECPJRVFs8TewPNI="],
  stage1: [40288197, "sha256-gwW228awTgqQA33mebPvd9eWkd9d195BnLJd8evyN6s="],
  factorized: [40295874, "sha256-GJ/R8sdUJvWpfq5owsqdeP4iH9RaWcg1teej+gXCyVU="],
  hybrid: [31356790, "sha256-DGJuuTPLS88OneYx3k09rerrYFUqI3bMt5WZAqYR7/w="],
  "printed.fp16": [15771392, "sha256-j15IjQXbQVxPnq9ACmnWDWsTBOFmcx3k+qzT/pl/Wnk="],
  "stage1.fp16": [20312032, "sha256-prSHR3zk52mv5anD8ayjTLmq+DGBDyxI5qgJ0Xsd56g="],
  "factorized.fp16": [20285697, "sha256-RBwDlqpBQ2FXPoZMqEaOt8Lc3f+EtckC3PY39Vmvre0="],
  "hybrid.fp16": [15715000, "sha256-VACLRbVq+YLvi+gmIIBJM5vaWmmOh0M0HyFOyBkwmNY="],
};

export function runtimeFiles(backend) {
  if (!["wasm", "webgpu", "jspi"].includes(backend)) throw new TypeError("Unknown runtime");
  const suffix = { wasm: "", webgpu: ".asyncify", jspi: ".jspi" };
  const name = "ort-wasm-simd-threaded" + suffix[backend];
  return ["ort." + backend + ".min.mjs", name + ".mjs", name + ".wasm"];
}

export function outputShape(model, width, height) {
  if (model === "printed" && width === 1024 && height === 1024) return [1, 9, 256, 256];
  if (model === "hybrid" && width === 512 && height === 160) return [1, 9, 40, 128];
  if (model === "factorized" && width === 640 && height === 256) return [1, 11, 3360];
  if (model === "stage1" && width === height && [960, 1280].includes(width)) {
    return [1, 5, 21 * (width / 32) ** 2];
  }
  throw new Error("Invalid reader input shape");
}

// Isolation and shared memory are checked by the caller. Keep touch tablets,
// including iPads reporting a desktop platform, out of the threaded path.
export function cpuThreads(device, isolated) {
  const { deviceMemory, hardwareConcurrency, maxTouchPoints, userAgentData } = device;
  if (!isolated || !Number.isInteger(hardwareConcurrency) || hardwareConcurrency < 4) return 1;
  const agent = device.userAgent || "";
  const mobile = userAgentData?.mobile || /android|mobile|iphone|ipad|ipod|tablet/i.test(agent);
  const macTouch = maxTouchPoints > 1 && /mac/i.test(device.platform || agent);
  if (mobile || macTouch) return 1;

  // Firefox omits deviceMemory. Require a recognizable, non-touch desktop
  // and budget only a quarter of its logical CPUs. Unknown devices stay at one.
  if (deviceMemory === undefined) {
    const desktop =
      maxTouchPoints === 0 &&
      /^(Linux x86_64|Win32|MacIntel)$/.test(device.platform) &&
      /Gecko\/\d+ Firefox\//.test(agent) &&
      /X11; Linux x86_64|Windows NT .+Win64|Macintosh/.test(agent);
    if (!desktop || hardwareConcurrency < 8) return 1;
    return hardwareConcurrency >= 16 ? 4 : 2;
  }

  if (!Number.isFinite(deviceMemory) || deviceMemory <= 4) return 1;
  const cap = deviceMemory >= 16 && hardwareConcurrency >= 16 ? 8 : 4;
  return Math.min(cap, Math.floor(hardwareConcurrency / 2));
}
