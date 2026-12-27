import { test } from "node:test";
import assert from "node:assert/strict";
import { runtimeFiles, weights } from "../site/app/inference/models.js";
import { externalGraph } from "../site/app/inference/graph.js";
import { hasJspi, canSuspend } from "../site/app/inference/adapter.js";

test("each runtime resolves a distinct matching triplet", () => {
  const variants = ["wasm", "webgpu", "jspi"].flatMap(runtimeFiles);
  assert.equal(variants.length, 9);
  assert.equal(new Set(variants).size, 9);
  assert.deepEqual(runtimeFiles("jspi"), [
    "ort.jspi.min.mjs",
    "ort-wasm-simd-threaded.jspi.mjs",
    "ort-wasm-simd-threaded.jspi.wasm",
  ]);
  assert.ok(runtimeFiles("wasm").every((key) => !/asyncify|jspi|jsep|webgpu/.test(key)));
  assert.throws(() => runtimeFiles("unknown"));
  for (const base of ["printed", "stage1", "factorized", "hybrid"]) {
    const [fp32Size] = weights[base];
    const [fp16Size, fp16Sri] = weights[base + ".fp16"];
    assert.ok(fp16Size > 0 && fp16Size < fp32Size * 0.55);
    assert.match(fp16Sri, /^sha256-[A-Za-z0-9+/]{43}=$/);
  }
});

test("JSPI needs both APIs and must actually suspend", async () => {
  assert.equal(hasJspi({ Suspending() {} }), false);
  assert.equal(hasJspi({ promising() {} }), false);
  assert.equal(await canSuspend(), hasJspi());
});

test("invalid, missing, truncated and pre-externalized model inputs are refused", async () => {
  const malformed = [
    [],
    [58, 3, 42],
    [58, 127],
    [58, 1, 22],
    [58, 4, 42, 2, 74, 127],
    [58, 4, 42, 2, 106, 0],
    [58, 4, 42, 2, 112, 1],
    [58, 4, 42, 2, 74, 0],
    [58, 8, 42, 6, 74, 1, 0, 74, 1, 0],
    [58, 0, 58, 0],
    [58, 128, 128, 128, 128, 128, 1],
    [58, 2, 42, 0],
    [58, 2, 42, 1],
  ];
  for (const bytes of malformed)
    await assert.rejects(externalGraph("stage1", Uint8Array.from(bytes)), /Invalid reader graph/);
  await assert.rejects(externalGraph("stage1", undefined));
  await assert.rejects(externalGraph("../foreign", new Uint8Array()));
});
