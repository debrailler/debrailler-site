import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { copyFile, mkdir, readFile, stat } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { externalGraph } from "../../site/app/inference/graph.js";
import { runtimeFiles, weights } from "../../site/app/inference/models.js";

const root = fileURLToPath(new URL("../../", import.meta.url));
const target = join(root, "site/app/generated/inference");
const models = resolve(
  process.env.DEBRAILLER_MODELS_DIR || join(root, "node_modules/.inference/models"),
);
const dist = dirname(fileURLToPath(import.meta.resolve("onnxruntime-web/wasm")));
const pkg = JSON.parse(await readFile(join(dist, "../package.json"), "utf8"));

async function verifyModel(key, path) {
  const [bytes, integrity] = weights[key];
  const info = await stat(path).catch(() => null);
  if (!info?.isFile()) return false;
  if (info.size !== bytes) return false;
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return "sha256-" + hash.digest("base64") === integrity;
}

if (pkg.version !== "1.31.1") throw new Error("Expected onnxruntime-web 1.31.1");
const baseModels = Object.keys(weights).filter((key) => !key.endsWith(".fp16"));
const fp16Models = Object.keys(weights).filter((key) => key.endsWith(".fp16"));
for (const key of baseModels) {
  const path = join(models, key + ".onnx");
  if (!(await stat(path).catch(() => null))?.isFile()) {
    throw new Error(
      "Missing " + key + ".onnx. Set DEBRAILLER_MODELS_DIR (see docs/pwa-inference.md).",
    );
  }
  if (!(await verifyModel(key, path))) throw new Error("Wrong model for " + key);
}
await mkdir(target, { recursive: true });
for (const key of baseModels) {
  const file = key + ".onnx";
  const source = join(models, file);
  await externalGraph(key, await readFile(source));
  if (source !== join(target, file)) await copyFile(source, join(target, file));
}

// Reuse pre-generated FP16 models from DEBRAILLER_MODELS_DIR or target; derive
// deterministically from the verified FP32 models when absent.
let needFp16 = false;
for (const key of fp16Models) {
  const file = key + ".onnx";
  const fromModels = join(models, file);
  const dest = join(target, file);
  if (await verifyModel(key, dest)) continue;
  if (await verifyModel(key, fromModels)) {
    if (fromModels !== dest) await copyFile(fromModels, dest);
  } else needFp16 = true;
}
if (needFp16) {
  const script = join(root, "tools/inference/fp16.py");
  const uv = spawnSync(
    "uv",
    [
      "run",
      "--with",
      "onnx",
      "--with",
      "onnxruntime",
      "--with",
      "onnxconverter-common",
      "--with",
      "numpy",
      "python3",
      script,
      "--src",
      target,
      "--out",
      target,
    ],
    { stdio: "inherit" },
  );
  if (uv.status !== 0) {
    const py = spawnSync("python3", [script, "--src", target, "--out", target], {
      stdio: "inherit",
    });
    if (py.status !== 0) throw new Error("Failed to derive FP16 ONNX models.");
  }
}
for (const key of fp16Models) {
  const dest = join(target, key + ".onnx");
  if (!(await verifyModel(key, dest))) throw new Error("Wrong FP16 model for " + key);
  await externalGraph(key, await readFile(dest));
}
for (const backend of ["wasm", "webgpu", "jspi"]) {
  const files = runtimeFiles(backend);
  const external = pkg.exports["./" + backend].import["onnxruntime-web-use-extern-wasm"];
  if (external !== "./dist/" + files[0]) throw new Error("Unexpected ORT entry point");
  for (const file of files) await copyFile(join(dist, file), join(target, file));
}
