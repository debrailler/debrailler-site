import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { buildOffline } from "../tools/offline/build.mjs";
import { fixture } from "./offline/fixture.js";

test("the pack is immutable, deterministic and separate from the shell", async (t) => {
  const site = await fixture();
  t.after(site.remove);
  const { manifest, shell, app } = site;
  assert.deepEqual(await buildOffline(app), {
    manifest,
    release: site.release,
    manifestPath: site.manifestPath,
    shell,
  });
  assert.equal(
    Object.keys(shell).some((path) => /\.(wasm|onnx)$/.test(path)),
    false,
  );
  assert.equal(manifest.files["printed.onnx"].chunks.length, 3);
  assert.equal(new Set([...manifest.gpu, ...manifest.jspi]).size, 6);
  assert.ok(manifest.jspi.every((f) => f.includes("jspi")));
  assert.equal(Object.keys(manifest.files).filter((f) => f.endsWith(".onnx")).length, 8);
  assert.deepEqual(manifest.fp16.document, ["printed.fp16.onnx"]);
  assert.deepEqual(manifest.fp16.signs, [
    "stage1.fp16.onnx",
    "factorized.fp16.onnx",
    "hybrid.fp16.onnx",
  ]);
  const changed = join(app, "generated/inference/ort.jspi.min.mjs");
  const original = await readFile(changed);
  await writeFile(changed, "changed JSPI module");
  assert.notEqual((await buildOffline(app)).manifest.version, manifest.version);
  await writeFile(changed, original);
  assert.ok(!manifest.readers.signs.includes("printed.onnx"));
  assert.ok(!manifest.readers.document.includes("stage1.onnx"));
  const folder = join(app, dirname(site.manifestPath));
  for (const file of Object.values(manifest.files)) {
    const contents = await readFile(join(folder, file.path));
    assert.equal(file.bytes, contents.length);
    assert.equal(file.sha256, createHash("sha256").update(contents).digest("hex"));
  }
  await writeFile(join(app, "generated/decoder/scene.wasm"), "changed");
  assert.notEqual((await buildOffline(app)).manifest.version, manifest.version);
  assert.equal(await readFile(join(folder, "scene.wasm"), "utf8"), "scene.wasm");
  await writeFile(join(app, "generated/decoder/louis.wasm"), "");
  await assert.rejects(buildOffline(app), /Empty reader asset/);
});
