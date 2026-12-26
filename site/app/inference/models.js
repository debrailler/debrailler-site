// SHA-256 digests in Subresource Integrity format. Never choose a model by filename alone.
export const weights = {
  printed: [31639740, "sha256-cGBW9TAXY/pqSTB09iQUsREs2OZbECPJRVFs8TewPNI="],
  stage1: [40288197, "sha256-gwW228awTgqQA33mebPvd9eWkd9d195BnLJd8evyN6s="],
  factorized: [40295874, "sha256-GJ/R8sdUJvWpfq5owsqdeP4iH9RaWcg1teej+gXCyVU="],
  hybrid: [31356790, "sha256-DGJuuTPLS88OneYx3k09rerrYFUqI3bMt5WZAqYR7/w="],
};

export function runtimeFiles(backend) {
  const name = "ort-wasm-simd-threaded" + (backend === "webgpu" ? ".asyncify" : "");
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
