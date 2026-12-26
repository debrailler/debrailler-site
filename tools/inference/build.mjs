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

if (pkg.version !== "1.31.1") throw new Error("Expected onnxruntime-web 1.31.1");
for (const [key, [bytes, integrity]] of Object.entries(weights)) {
  const path = join(models, key + ".onnx");
  if (!(await stat(path).catch(() => null))?.isFile()) {
    throw new Error(
      "Missing " + key + ".onnx. Set DEBRAILLER_MODELS_DIR (see docs/pwa-inference.md).",
    );
  }
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  if ("sha256-" + hash.digest("base64") !== integrity || (await stat(path)).size !== bytes) {
    throw new Error("Wrong model for " + key);
  }
}
await mkdir(target, { recursive: true });
for (const key of Object.keys(weights)) {
  const file = key + ".onnx";
  const source = join(models, file);
  await externalGraph(key, await readFile(source));
  if (source !== join(target, file)) await copyFile(source, join(target, file));
}
for (const backend of ["wasm", "webgpu", "jspi"]) {
  const files = runtimeFiles(backend);
  const external = pkg.exports["./" + backend].import["onnxruntime-web-use-extern-wasm"];
  if (external !== "./dist/" + files[0]) throw new Error("Unexpected ORT entry point");
  for (const file of files) await copyFile(join(dist, file), join(target, file));
}
