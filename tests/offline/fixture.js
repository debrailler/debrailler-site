import { cp, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildOffline } from "../../tools/offline/build.mjs";

const decoder = [
  "louis.mjs",
  "louis.wasm",
  "scene.wasm",
  "document.mjs",
  "document.wasm",
  "NOTICE.txt",
  "source.tar.gz",
];
const inference = [
  "ort.wasm.min.mjs",
  "ort-wasm-simd-threaded.mjs",
  "ort-wasm-simd-threaded.wasm",
  "ort.jspi.min.mjs",
  "ort-wasm-simd-threaded.jspi.mjs",
  "ort-wasm-simd-threaded.jspi.wasm",
  "ort.webgpu.min.mjs",
  "ort-wasm-simd-threaded.asyncify.mjs",
  "ort-wasm-simd-threaded.asyncify.wasm",
  "printed.onnx",
  "stage1.onnx",
  "factorized.onnx",
  "hybrid.onnx",
  "printed.fp16.onnx",
  "stage1.fp16.onnx",
  "factorized.fp16.onnx",
  "hybrid.fp16.onnx",
];

// Test the exact deployment layout with synthetic bytes, even on a checkout
// where no private reader weights or SDKs have been staged.
export async function fixture() {
  const root = await mkdtemp(join(tmpdir(), "debrailler-offline-"));
  const app = join(root, "app");
  for (const path of [
    "app/offline",
    "app/inference/adapter.js",
    "app/sw.js",
    "app/manifest.webmanifest",
    "app/icons",
    "styles/base.css",
    "assets/fonts",
    "assets/icons/BrailleD.png",
  ]) {
    await cp(join("site", path), join(root, path), { recursive: true });
  }
  await writeFile(join(root, "index.html"), "<title>Home</title>");
  await writeFile(
    join(app, "index.html"),
    '<title>Reader</title><link rel="manifest" href="./manifest.webmanifest"><script type="module" src="./offline/index.js"></script>',
  );
  for (const [dir, names] of Object.entries({ decoder, inference })) {
    const path = join(app, "generated", dir);
    await mkdir(path, { recursive: true });
    for (const name of names) {
      // Cross two hash boundaries with a non-aligned final block.
      const bytes = name === "printed.onnx" ? Buffer.alloc(2 * 1024 * 1024 + 17, 7) : name;
      await writeFile(join(path, name), bytes);
    }
  }
  const index = await buildOffline(app);
  return { root, app, ...index, remove: () => rm(root, { recursive: true, force: true }) };
}
