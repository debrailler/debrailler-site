// Run from the site root before generating the offline manifest.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync, writeFileSync, mkdirSync, copyFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const tools = fileURLToPath(new URL(".", import.meta.url));
const site = resolve(tools, "../../site/app");
const cache = resolve(process.env.DEBRAILLER_WASM_CACHE || join(tools, ".build"));
const output = join(site, "generated/decoder");
const files = [
  "document.mjs",
  "document.wasm",
  "louis.mjs",
  "louis.wasm",
  "scene.wasm",
  "NOTICE.txt",
  "source.tar.gz",
];
const stamp = join(cache, "complete.json");
const artifact = (file) => join(cache, "out", file);

function digest(paths) {
  const hash = createHash("sha256");
  for (const path of paths) hash.update(readFileSync(path));
  return hash.digest("hex");
}
function inputs() {
  const ext = /\.(cpp|sh|mjs|swift|py|txt)$/u;
  const scripts = readdirSync(tools)
    .filter((f) => ext.test(f))
    .sort()
    .map((f) => join(tools, f));
  const engine = join(site, "engine/decoder");
  return digest([
    ...scripts,
    ...readdirSync(engine)
      .filter((f) => f.endsWith(".js"))
      .sort()
      .map((f) => join(engine, f)),
  ]);
}
const recipe = inputs();

function current() {
  try {
    const previous = JSON.parse(readFileSync(stamp, "utf8"));
    return previous.recipe === recipe && previous.result === digest(files.map(artifact));
  } catch {
    return false;
  }
}

if (process.argv.includes("--rebuild") || !current()) {
  mkdirSync(cache, { recursive: true });
  const result = spawnSync("bash", [join(tools, "bootstrap.sh")], { cwd: cache, stdio: "inherit" });
  if (result.status !== 0) throw result.error || new Error("Decoder compilation failed.");
  writeFileSync(stamp, JSON.stringify({ recipe, result: digest(files.map(artifact)) }));
}
mkdirSync(output, { recursive: true });
for (const f of files) copyFileSync(artifact(f), join(output, f));
console.log("Staged " + files.length + " local decoder files.");
