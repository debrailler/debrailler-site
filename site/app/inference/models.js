// SHA-256 digests in Subresource Integrity format. Never choose a model by filename alone.
export const weights = {
  printed: [31639740, "sha256-cGBW9TAXY/pqSTB09iQUsREs2OZbECPJRVFs8TewPNI="],
  stage1: [40288197, "sha256-gwW228awTgqQA33mebPvd9eWkd9d195BnLJd8evyN6s="],
  factorized: [40295874, "sha256-GJ/R8sdUJvWpfq5owsqdeP4iH9RaWcg1teej+gXCyVU="],
  hybrid: [31356790, "sha256-DGJuuTPLS88OneYx3k09rerrYFUqI3bMt5WZAqYR7/w="],
  "printed.fp16": [15773699, "sha256-gRQo9mLN4XCPBeWF8nssMUxHh2oc5fK6Gbfaf4Rsftk="],
  "stage1.fp16": [20310719, "sha256-r45RV6lTU4JNcNPW6evOcZqdDDxwUNYIdAceYOod1Vw="],
  "factorized.fp16": [20287431, "sha256-tGihwivR66qfhv9KNcP/8FGKTVvdhaVpE/j2vHZoO6U="],
  "hybrid.fp16": [15717088, "sha256-0PKo+o+BQN6k6TI5bOdUHj+pq3jDMqncNIqETj67E9Y="],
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

// deviceMemory can be missing on mobile Safari. Treat unknown memory and
// desktop-style iPad identifiers conservatively even on isolated origins.
export function cpuThreads(device, isolated) {
  const { deviceMemory, hardwareConcurrency, maxTouchPoints, userAgentData } = device;
  if (
    !isolated ||
    !Number.isFinite(deviceMemory) ||
    deviceMemory <= 4 ||
    !Number.isInteger(hardwareConcurrency) ||
    hardwareConcurrency < 4
  )
    return 1;
  const agent = device.userAgent || "";
  const mobile = userAgentData?.mobile || /android|mobile|iphone|ipad|ipod/i.test(agent);
  const macTouch = maxTouchPoints > 1 && /mac/i.test(device.platform || agent);
  if (mobile || macTouch) return 1;
  return Math.min(4, Math.floor(hardwareConcurrency / 2));
}
