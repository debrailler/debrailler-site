import { test } from "node:test";
import assert from "node:assert/strict";
import {
  decodeDocument,
  readDocument,
  readSigns,
  suggestTable,
  tables,
  translate,
} from "../../../site/app/engine/decoder/index.js";
import { page, printed, scene, signage, translations, alphabet } from "./fixtures.js";

test("Core sparse maps keep the missing cell and repair the contested word start", async () => {
  // Same sparse recto support case as braille-ffi/tests/bridge.rs.
  const maps = new Float32Array(9 * 112 * 24);
  const at = (ch, y, x) => (ch * 24 + y) * 112 + x;
  for (let slot = 0; slot < 15; slot++) {
    if (slot === 7) continue;
    const x = 6 + 7 * slot,
      y = slot === 8 ? 9 : 12;
    maps[at(2, y, x)] = 0.9;
    for (let j = y - 1; j <= y + 1; j++)
      for (let i = x - 1; i <= x + 1; i++) {
        maps[at(slot === 8 ? 4 : 3, j, i)] = 1;
        if (slot === 8) maps[at(5, j, i)] = 1;
      }
  }
  const decode = () =>
    decodeDocument({
      width: 448,
      height: 96,
      canonicalWidth: 448,
      canonicalHeight: 96,
      nativePitch: 12,
      maps,
    });
  assert.equal((await decode()).lines.length, 2);
  for (const y of [9, 12]) maps[at(0, y, 61)] = 0.9;
  const result = await decode();
  assert.equal(result.text, "⠁⠁⠁⠁⠁⠁⠁ ⠃⠁⠁⠁⠁⠁⠁");
  assert.deepEqual(result.cells[7].center, [248, 48]);
  maps[0] = NaN;
  await assert.rejects(decode(), /invalid probabilities/iu);
});

test("Async printed provider propagates cancellation and accepts another scan", async () => {
  let calls = 0;
  await assert.rejects(
    readDocument(page, {
      predict: async () => {
        calls++;
        throw new Error("cancelled");
      },
    }),
    /cancelled/u,
  );
  assert.equal(calls, 1);
  await assert.rejects(readDocument(page, { predict: async () => new Float32Array(8) }), /shape/u);
  const maps = printed();
  for (const orientation of [0, 2]) {
    const progress = [];
    const result = await readDocument(page, {
      side: 1,
      orientation,
      predict: async (rgb) => {
        assert.equal(rgb.length, 3 * 1024 * 1024);
        return maps;
      },
      onProgress: (f) => progress.push(f),
    });
    assert.equal(result.text, "⠙⠙⠙⠙⠙");
    assert.equal(result.quarterTurns, orientation);
    assert.equal(result.cells.length, 5);
    assert.ok(progress.length && progress.every((v, i) => !i || v >= progress[i - 1]));
  }
});

test("Swift scene reader schedules views by model and preserves raw geometry", async () => {
  const names = [];
  const result = await readSigns(scene, {
    predict: async (request) => {
      names.push(request.model);
      return signage(request);
    },
  });
  assert.deepEqual(names, [
    "stage1",
    "factorized",
    "factorized",
    "factorized",
    "hybrid",
    "hybrid",
    "hybrid",
  ]);
  assert.equal(result.text, "⠇⠊⠃⠗⠁⠗⠽");
  assert.deepEqual(
    result.cells.map((c) => c.dots),
    [7, 10, 3, 23, 1, 23, 61],
  );
  assert.equal(await translate(result.text, "englishUncontracted"), "library");
  await assert.rejects(
    readSigns(scene, { predict: ({ length }) => new Float32Array(length).fill(NaN) }),
    /Invalid scene/u,
  );
  const passes = [];
  const empty = await readSigns(scene, {
    predict: ({ length, model, canvas }) => {
      if (model === "stage1") passes.push(canvas.width);
      return new Float32Array(length);
    },
  });
  assert.deepEqual(passes, [960, 1280]);
  assert.equal(empty.text, "");
});

test("All twelve native codes, layout, contractions and unknown cells", async () => {
  assert.equal(tables.length, 12);
  assert.equal(new Set(tables.map((t) => t.language)).size, 6);
  for (const [id, input, expected] of translations)
    assert.equal(await translate(input, id), expected, id);
  for (const { id } of tables) {
    const lines = (await translate(alphabet, id)).split("\n");
    assert.equal(lines.length, 63, id);
    assert.ok(
      lines.every((x) => x.trim() && !/[\p{Co}\p{Cc}]/u.test(x)),
      id,
    );
  }
  await assert.rejects(translate("⠃", "unsupported"), /Unknown/u);
  await assert.rejects(
    translate("⠃", "englishUncontracted", { "louis.wasm": "https://example.invalid/x" }),
    /local/u,
  );
});

test("Suggestions preserve same-grade readings and abstain for uncertain samples", async () => {
  const sign = "⠕⠾ ⠑⠎⠞ ⠇⠁ ⠎⠕⠗⠞⠊⠑ ⠙⠑ ⠎⠑⠉⠕⠥⠗⠎ ⠷ ⠛⠁⠥⠉⠓⠑";
  assert.equal(await suggestTable(sign, "russian"), "frenchUncontracted");
  assert.equal(await suggestTable(sign, "frenchContracted"), null);
  for (const id of ["frenchContracted", "spanish", "englishContracted"]) {
    const [, raw] = translations.find((t) => t[0] === id);
    assert.equal(await suggestTable(raw, "englishUncontracted"), id);
  }
  for (const raw of ["", "⠼⠁", "⠎⠕⠗⠞⠊⠑", "⠼⠁⠃⠉⠙⠑⠋⠛⠓⠊⠚", "⠁".repeat(16)]) {
    assert.equal(await suggestTable(raw, "englishUncontracted"), null);
  }
});
