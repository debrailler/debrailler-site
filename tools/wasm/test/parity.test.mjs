import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import {
  readDocument,
  readSigns,
  tables,
  translate,
} from "../../../site/app/engine/decoder/index.js";
import { page, printed, scene, signage, translations, alphabet } from "./fixtures.js";

function native(name, input, ...args) {
  const cwd = resolve(
    process.env.DEBRAILLER_WASM_CACHE || fileURLToPath(new URL("../.build/", import.meta.url)),
  );
  return JSON.parse(execFileSync("reference/" + name, args.map(String), { cwd, input }));
}
test("Native C++/Rust and WASM return identical printed pages for the same FP32 maps", async () => {
  const maps = printed();
  for (const orientation of [-1, 0, 1, 2, 3]) {
    const expected = native("document", maps, orientation);
    const result = await readDocument(page, { side: 1, orientation, predict: async () => maps });
    assert.deepEqual(result, {
      ...expected,
      text: expected.lines.join("\n"),
      orientationRetried: Boolean(expected.orientationRetried),
    });
  }
});
test("Native iOS and Swift/WASI agree on raw sign output and boxes", async () => {
  const tensors = [];
  const { text, cells } = await readSigns(scene, {
    predict: (request) => {
      const values = signage(request);
      tensors.push(Buffer.from(values.buffer));
      return values;
    },
  });
  assert.deepEqual(
    { text, cells },
    native("ios", Buffer.concat(tensors), scene.width, scene.height),
  );
});
test("Native Swift/Liblouis, iOS Chinese and browser results match code by code", async () => {
  const cases = [...translations, ...tables.map((t) => [t.id, alphabet])];
  const outputs = native("ios", JSON.stringify(cases));
  for (const [i, [id, input]] of cases.entries())
    assert.equal(await translate(input, id), outputs[i], id);
});
