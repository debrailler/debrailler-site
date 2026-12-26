import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { copyFile, lstat, mkdir, mkdtemp, rename, rm } from "node:fs/promises";
import { dirname, join, relative, resolve } from "node:path";
import { gzipSync } from "node:zlib";
import { readFile, writeFile } from "node:fs/promises";
import { buildOffline } from "../offline/build.mjs";

// The local site/ tree includes unversioned staging inputs. Publish only one
// immutable pack and the complete tracked site. Never copy a checkout wholesale.
const { manifest, manifestPath, release, shell } = await buildOffline();
// Assemble and exercise a candidate without disturbing an open loopback preview.
const output =
  process.env.PWA_CANDIDATE === "1" ? "node_modules/.pwa-candidate" : "node_modules/.pwa-preview";
const files = new Set(
  execFileSync("git", ["ls-files", "-z", "--", "site/"], { encoding: "utf8" })
    .split("\0")
    .filter(Boolean)
    .map((path) => relative("site", path)),
);
if (
  [...files].some((path) => path.startsWith("app/generated/") || /\.(onnx|pt|wasm)$/.test(path))
) {
  throw new Error("Keep generated model and runtime payloads out of Git.");
}

const folder = join("app", dirname(manifestPath));
files.add("app/generated/offline/index.js");
files.add("app/generated/decoder/NOTICE.txt");
files.add("app/generated/decoder/source.tar.gz");
files.add(join(folder, "manifest.json"));
files.add(join(folder, "SHA256SUMS"));
const checksums = new Map();
for (const { path, sha256 } of Object.values(manifest.files)) {
  const name = join(folder, path);
  files.add(name);
  checksums.set(name, sha256);
}
for (const [path, integrity] of Object.entries(shell)) {
  const name = join("app", path);
  if (path.startsWith("generated/fonts/")) files.add(name);
  if (!files.has(name)) throw new Error("Untracked app shell input: " + name);
  checksums.set(name, Buffer.from(integrity.slice(7), "base64").toString("hex"));
}

const temp = await mkdtemp(output + "-");
try {
  for (const file of files) {
    const source = join("site", file);
    const dest = join(temp, file);
    if (relative(temp, dest).startsWith("..") || !(await lstat(source)).isFile()) {
      throw new Error("Invalid static asset: " + file);
    }
    await mkdir(dirname(dest), { recursive: true });
    await copyFile(source, dest);
    // Keep originals for identity requests, integrity checks and hosts
    // without precompressed content negotiation.
    if (/\.(?:html|css|m?js|json|webmanifest|svg|txt)$/.test(file)) {
      const original = await readFile(dest);
      if (original.length >= 512) await writeFile(dest + ".gz", gzipSync(original, { level: 9 }));
    }
    if (checksums.has(file)) {
      const digest = createHash("sha256");
      for await (const chunk of createReadStream(dest)) digest.update(chunk);
      if (digest.digest("hex") !== checksums.get(file))
        throw new Error("Changed during build: " + file);
    }
  }
  await rm(output, { recursive: true, force: true });
  await rename(temp, output);
} finally {
  await rm(temp, { recursive: true, force: true });
}

console.log("Private local preview", resolve(output), "release", release);
console.log("Pack", manifest.version);
const bytes = (keys) => keys.reduce((sum, key) => sum + manifest.files[key].bytes, 0);
const together = [...new Set(Object.values(manifest.readers).flat())];
for (const [name, keys] of Object.entries({ ...manifest.readers, both: together })) {
  console.log(
    name,
    "WASM",
    bytes(keys),
    "bytes, with Asyncify WebGPU",
    bytes([...keys, ...manifest.gpu]),
    "bytes, with JSPI WebGPU",
    bytes([...keys, ...manifest.jspi]),
    "bytes",
  );
}
