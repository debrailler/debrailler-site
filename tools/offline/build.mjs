import { createHash } from "node:crypto";
import { constants } from "node:fs";
import { copyFile, mkdir, open, readdir, readFile, rename, writeFile } from "node:fs/promises";
import { extname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

import { runtimeFiles } from "../../site/app/inference/models.js";

const runtime = runtimeFiles("wasm");
const gpu = runtimeFiles("webgpu");
const jspi = runtimeFiles("jspi");
const common = ["louis.mjs", "louis.wasm", "scene.wasm"];
const documentDecoder = ["document.mjs", "document.wasm"];
const readers = {
  document: [...runtime, ...common, ...documentDecoder, "printed.onnx"],
  signs: [...runtime, ...common, "stage1.onnx", "factorized.onnx", "hybrid.onnx"],
};
const fp16 = {
  document: ["printed.fp16.onnx"],
  signs: ["stage1.fp16.onnx", "factorized.fp16.onnx", "hybrid.fp16.onnx"],
};
const types = {
  ".wasm": "application/wasm",
  ".mjs": "text/javascript",
  ".onnx": "application/octet-stream",
};
const blockSize = 1024 * 1024;
const hash = (data, format = "hex") => createHash("sha256").update(data).digest(format);

async function describe(path, name) {
  const handle = await open(path, "r");
  try {
    const { size: bytes } = await handle.stat();
    if (!bytes) throw new Error("Empty reader asset: " + name);
    const digest = createHash("sha256");
    const buffer = Buffer.allocUnsafe(blockSize);
    const chunks = [];
    let offset = 0;
    while (offset < bytes) {
      const length = Math.min(blockSize, bytes - offset);
      let count = 0;
      while (count < length) {
        const { bytesRead } = await handle.read(buffer, count, length - count);
        if (!bytesRead) throw new Error("Truncated asset: " + name);
        count += bytesRead;
      }
      const data = buffer.subarray(0, length);
      digest.update(data);
      chunks.push(hash(data, "base64"));
      offset += length;
    }
    return {
      path: name,
      bytes,
      type: types[extname(name)],
      sha256: digest.digest("hex"),
      blockSize,
      chunks,
    };
  } finally {
    await handle.close();
  }
}

async function shellPaths(app, dir = "") {
  const paths = [];
  for (const entry of await readdir(join(app, dir), { withFileTypes: true })) {
    if (entry.name.startsWith(".")) continue;
    const path = join(dir, entry.name);
    if (path === "generated" || path === "sw.js") continue;
    if (entry.isDirectory()) paths.push(...(await shellPaths(app, path)));
    else if (entry.isFile() && /\.(?:html|css|m?js|webmanifest|svg|png|txt|woff2?)$/.test(path)) {
      paths.push(path);
    }
  }
  return paths;
}

export async function buildOffline(app = resolve("site/app")) {
  const output = join(app, "generated/offline");
  const files = {};
  const inputs = new Map();
  for (const key of new Set([
    ...Object.values(readers).flat(),
    ...Object.values(fp16).flat(),
    ...gpu,
    ...jspi,
  ])) {
    const decoder = [...common, ...documentDecoder].includes(key);
    const path = join(app, "generated", decoder ? "decoder" : "inference", key);
    inputs.set(key, path);
    files[key] = await describe(path, key);
  }
  const contents = { readers, fp16, gpu, jspi, files };
  const version = hash(JSON.stringify(contents));
  const folder = "generated/offline/packs/" + version;
  const manifest = { version, ...contents };
  await mkdir(join(app, folder), { recursive: true });
  for (const [key, source] of inputs) {
    // A rebuild can replace the staging files in place. Never hard-link them
    // into an immutable release.
    const dest = join(app, folder, key);
    await copyFile(source, dest + ".tmp", constants.COPYFILE_FICLONE);
    await rename(dest + ".tmp", dest);
  }
  const manifestPath = folder + "/manifest.json";
  await writeFile(join(app, manifestPath), JSON.stringify(manifest) + "\n");
  const sums = [...inputs.keys()].map((key) => files[key].sha256 + "  " + key);
  sums.push(hash(await readFile(join(app, manifestPath))) + "  manifest.json");
  await writeFile(join(app, folder, "SHA256SUMS"), sums.join("\n") + "\n");

  // Top-level navigations outside the worker scope bypass its cache.
  const licenses = ["DM-Sans-OFL.txt", "Fraunces-OFL.txt"];
  await mkdir(join(app, "generated/fonts"), { recursive: true });
  for (const name of licenses)
    await copyFile(join(app, "../assets/fonts", name), join(app, "generated/fonts", name));
  const paths = [
    ...(await shellPaths(app)),
    manifestPath,
    "generated/decoder/NOTICE.txt",
    "generated/decoder/source.tar.gz",
    ...licenses.map((name) => "generated/fonts/" + name),
    "../assets/icons/BrailleD.png",
    "../styles/base.css",
    ...["sans", "sans-bold", "book", "book-italic"].map(
      (font) => "../assets/fonts/" + font + ".ttf",
    ),
  ];
  if (!paths.includes("index.html")) throw new Error("Missing reader entry point");
  const shell = {};
  for (const path of paths.sort()) {
    shell[path] = "sha256-" + hash(await readFile(join(app, path)), "base64");
  }
  const release = hash(JSON.stringify(shell) + hash(await readFile(join(app, "sw.js"))));
  const index = { release, shell, manifestPath, manifest };
  // Publish the worker's entry point last.
  await writeFile(join(output, "index.tmp"), "self.DEBRAILLER = " + JSON.stringify(index) + ";\n");
  await rename(join(output, "index.tmp"), join(output, "index.js"));
  return index;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { manifest, manifestPath } = await buildOffline();
  console.log("Reader pack", manifestPath);
  const bytes = (keys) => keys.reduce((sum, key) => sum + manifest.files[key].bytes, 0);
  for (const [reader, keys] of Object.entries(manifest.readers)) {
    console.log(
      reader,
      "WASM",
      bytes(keys),
      "bytes, with Asyncify WebGPU",
      bytes([...keys, ...manifest.gpu]),
      "bytes, with JSPI WebGPU",
      bytes([...keys, ...manifest.jspi]),
      "bytes",
    );
  }
}
