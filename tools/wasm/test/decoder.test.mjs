import { test } from "node:test";
import assert from "node:assert/strict";
import {
  decodeDocument,
  detectTable,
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
    assert.equal(result.text, "⠋⠋⠋⠋⠋\n⠙⠙⠙⠙⠙\n⠋⠋⠋⠋⠋");
    assert.equal(result.quarterTurns, orientation);
    assert.equal(result.cells.length, 15);
    assert.ok(progress.length && progress.every((v, i) => !i || v >= progress[i - 1]));
  }
});

test("Document reuses a reliable pitch view and keeps the half-turn for ambiguous pages", async () => {
  // A flat 196 x 100 frame uses the fallback pitch of 2. Its canonical view
  // has two tiles. Give only that view a signal, with two rows per tile.
  const frame = { width: 196, height: 100, data: new Uint8Array(196 * 100 * 4).fill(255) };
  const blank = new Float32Array(9 * 256 * 256);
  // Twelve distinct patterns with upright evidence between 2:1 and 4:1.
  const masks = [49, 55, 11, 4, 29, 2, 36, 26, 50, 30, 39, 6];
  async function scan(patterns, { side = 1, peak = 1, spacing = 4 } = {}) {
    const maps = blank.slice();
    for (const y of [20, 36]) {
      for (const [col, mask] of patterns.entries()) {
        const x = 68 + col * 10;
        for (let j = y - 1; j <= y + 1; j++)
          for (let i = x - 1; i <= x + 1; i++)
            maps[(2 * 256 + j) * 256 + i] = j === y && i === x ? 1 : 0.6;
        for (let b = 0; b < 6; b++) {
          if (!(mask & (1 << b))) continue;
          const dy = spacing * ((b % 3) - 1);
          maps[(y + dy) * 256 + x + (b < 3 ? -spacing : spacing) / 2] = 1;
          for (let j = y - 1; j <= y + 1; j++)
            for (let i = x - 1; i <= x + 1; i++) maps[((3 + b) * 256 + j) * 256 + i] = 1;
        }
      }
    }
    // Vary only the first cell in the first tile. Keep its neighbors below the peak.
    const first = maps.slice();
    if (peak < 1) {
      for (let y = 19; y <= 21; y++)
        for (let x = 67; x <= 69; x++)
          first[(2 * 256 + y) * 256 + x] = y === 20 && x === 68 ? peak : 0.5;
    }
    const tiles = [first, maps];
    let calls = 0;
    const checkpoints = [];
    const result = await readDocument(frame, {
      side,
      predict: async () => tiles[calls++] ?? blank,
      onProgress: () => checkpoints.push(calls),
    });
    return { result, calls, checkpoints };
  }
  // Confidence alone can be misleading on inverted pages. Without clear
  // lighting evidence keep the half-turn, even for long, diverse output.
  const ambiguous = await scan(masks);
  assert.equal(ambiguous.result.cells.length, 48);
  assert.equal(ambiguous.result.orientationRetried, true);
  assert.equal(ambiguous.calls, 20);
  assert.equal(ambiguous.checkpoints[0], 2);

  // Strong bit scores alone cannot confirm a pitch that is off by 2x.
  const wrongSpacing = await scan(masks, { spacing: 2 });
  assert.equal(wrongSpacing.checkpoints[0], 10);
  const empty = await scan([]);
  assert.equal(empty.result.text, "");
  // No reliable geometry. Keep all eight pitch probes and both fusion
  // views, and use the original two tiles exactly once.
  assert.equal(empty.checkpoints[0], 10);
  assert.equal(empty.calls, 14);

  // A consistent top-to-bottom light gradient supports the fast path only
  // with an explicit single-sided choice and enough distinct patterns.
  const row = frame.width * 4;
  for (let y = 0; y < frame.height; y++) frame.data.fill(255 - y * 2, y * row, (y + 1) * row);
  const lit = await scan(masks);
  assert.equal(lit.result.text, ambiguous.result.text);
  assert.equal(lit.result.orientationRetried, false);
  assert.equal(lit.calls, 5);
  for (const peak of [0.59, 0.6]) {
    const { result } = await scan(masks, { peak });
    assert.equal(result.cells[0].score, peak);
    assert.equal(result.cells.length, 48);
    assert.equal(result.text, lit.result.text);
    assert.equal(result.orientationRetried, peak < 0.6);
  }
  const unknown = await scan(masks, { side: 0 });
  assert.equal(unknown.result.orientationRetried, true);
  const repeated = await scan(masks.map(() => 29));
  assert.equal(repeated.result.orientationRetried, true);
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

test("Auto chooses a supported reading from local evidence across all six languages", async () => {
  const examples = [
    ...translations.filter(([id]) =>
      ["englishContracted", "frenchContracted", "germanPartiallyContracted", "spanish"].includes(
        id,
      ),
    ),
    ["chinesePinyin", "⠝⠓⠖⠄ ⠝⠓⠖⠄⠝⠓⠖⠄ ⠝⠓⠖⠄", "nǐhǎo nǐhǎonǐhǎo nǐhǎo"],
    ["russian", "⠏⠗⠊⠺⠑⠞ ⠍⠊⠗", "привет мир"],
    // Isolated letters are not English or French whole-word contractions.
    ["russian", "⠁ ⠃ ⠺ ⠛ ⠙ ⠑ ⠡ ⠚ ⠵ ⠊ ⠯ ⠅", "а б в г д е ё ж з и й к"],
    [
      "russian",
      "⠥⠟⠑⠝⠊⠅⠊ ⠊⠵⠥⠟⠁⠳⠞ ⠏⠗⠁⠺⠊⠇⠁ ⠟⠞⠑⠝⠊⠫ ⠊ ⠏⠊⠱⠥⠞ ⠥⠏⠗⠁⠚⠝⠑⠝⠊⠫ ⠝⠁ ⠕⠞⠙⠑⠇⠾⠝⠮⠓ ⠎⠞⠗⠁⠝⠊⠉⠁⠓",
      "ученики изучают правила чтения и пишут упражнения на отдельных страницах",
    ],
  ];
  for (const [id, cells, text] of examples) {
    // A supported preferred code can be positively identified too.
    for (const preferred of ["englishUncontracted", id]) {
      const { language, detection } = await detectTable("\n⠀ " + cells, preferred);
      assert.equal(language, id);
      assert.equal(detection.reason, "detected");
      assert.equal(detection.fallback, false);
      assert.ok(detection.confidence >= 0.8 && detection.confidence <= 1);
      assert.equal(await translate(cells, language), text);
    }
  }
});

test("Auto reports equivalent grades, never infers a grade from the language", async () => {
  const hello = "⠓⠑⠇⠇⠕ ⠺⠕⠗⠇⠙";
  const ambiguous = hello + " ⠃ ⠉";
  for (const preferred of ["englishUncontracted", "englishContracted"]) {
    const { language, detection } = await detectTable(hello, preferred);
    assert.equal(language, preferred);
    assert.equal(detection.equivalentGrades, true);
    assert.equal(await translate(hello, language), "hello world");

    for (const cells of [ambiguous, (hello + "\n").repeat(7) + "⠃ ⠉"]) {
      const result = await detectTable(cells, preferred);
      assert.equal(result.language, preferred);
      assert.equal(result.detection.fallback, true);
      assert.equal(result.detection.reason, "ambiguous");
    }
  }
  assert.equal(await translate(ambiguous, "englishUncontracted"), "hello world b c");
  assert.equal(await translate(ambiguous, "englishContracted"), "hello world but can");
});

test("Auto falls back visibly for sparse, numeric, unsupported and uncertain readings", async () => {
  for (const [cells, reason] of [
    ["\n⠀ ⠍⠁⠞⠑", "short"],
    ["⠁".repeat(18), "short"],
    ["⠼⠁⠃⠉⠙⠑⠋⠛⠓⠊⠚", "uncertain"],
    ["⠃ ⠉ ⠙ ⠑ ⠋ ⠛ ⠓ ⠊ ⠚", "uncertain"],
    ["⠓⠑⠇⠇⠕ ⠺⠕⠗⠇⠙ ⣿", "uncertain"],
    ["⠓⠑⠇⠇⠕ ⠺⠕⠗⠇⠙ other", "uncertain"],
    // A dangling indicator leaves a raw cell even under the leading code.
    ["⠹ ⠊⠎ ⠍⠽ ⠋⠌ ⠁⠞⠞⠑⠍⠏⠞ ⠐", "uncertain"],
  ]) {
    const { language, detection } = await detectTable(cells, "german");
    assert.equal(language, "german");
    assert.equal(detection.fallback, true);
    assert.equal(detection.reason, reason);
  }
  // A plausible alternative can still be too weak for an automatic switch.
  const partial = "⠮ ⠙⠕⠕⠗ ⠯ ⠎⠑⠁⠞";
  assert.equal(await suggestTable(partial, "russian"), "englishContracted");
  assert.equal((await detectTable(partial, "russian")).detection.reason, "uncertain");
  await assert.rejects(detectTable("⠃", "auto"), /Unknown Braille code/u);
});

test("suggestions use language evidence across the sample without guessing a conflicting grade", async () => {
  // Synthetic prose with topic words before any common function words.
  const english = "⠞⠓⠊⠝⠅⠊⠝⠛ ⠁⠃⠕⠥⠞ ⠥⠝⠥⠎⠥⠁⠇ ⠊⠙⠑⠁⠎ ⠺⠊⠞⠓ ⠞⠓⠑ ⠉⠓⠊⠇⠙⠗⠑⠝ ⠁⠞ ⠎⠉⠓⠕⠕⠇";
  const german = "⠅⠊⠝⠙⠑⠗ ⠋⠊⠝⠙⠑⠝ ⠅⠇⠑⠊⠝⠑ ⠎⠉⠓⠁⠉⠓⠞⠑⠇⠝ ⠥⠝⠙ ⠇⠑⠎⠑⠝ ⠙⠊⠑ ⠃⠇⠁⠥⠑⠝ ⠎⠉⠓⠊⠇⠙⠑⠗";
  assert.equal(await suggestTable(english, "russian"), "englishUncontracted");
  assert.equal(await suggestTable(english, "englishContracted"), null);
  assert.equal(await suggestTable(german, "russian"), "german");
  assert.equal(await suggestTable(german, "germanPartiallyContracted"), null);
  for (const raw of ["⠓⠑⠇⠇⠕ ⠺⠕⠗⠇⠙ ⠃ ⠉", "⠓⠑⠇⠇⠕ ⠺⠕⠗⠇⠙\n⠏⠗⠊⠺⠑⠞ ⠍⠊⠗", "⠓⠑⠇⠇⠕ ⠺⠕⠗⠇⠙ ⣿"])
    assert.equal(await suggestTable(raw, "spanish"), null);
});

test("long pages can recover a suggestion from two independent passages after a heading", async () => {
  const heading = "⠼⠁⠃⠉⠙⠑⠋⠛⠓⠊⠚ ".repeat(6).padEnd(80);
  const passage = (line) => (line + "\n").repeat(Math.floor(80 / (line.length + 1))).padEnd(80);
  // Synthetic classroom sentences and contracted examples from the decoder fixtures.
  const russian = passage(
    "⠥⠟⠑⠝⠊⠅⠊ ⠊⠵⠥⠟⠁⠳⠞ ⠏⠗⠁⠺⠊⠇⠁ ⠟⠞⠑⠝⠊⠫ ⠊ ⠏⠊⠱⠥⠞ ⠥⠏⠗⠁⠚⠝⠑⠝⠊⠫ ⠝⠁ ⠕⠞⠙⠑⠇⠾⠝⠮⠓ ⠎⠞⠗⠁⠝⠊⠉⠁⠓",
  );
  const english = passage("⠓⠑⠇⠇⠕ ⠺⠕⠗⠇⠙");
  const contracted = passage(translations.find(([id]) => id === "englishContracted")[1]);
  const second = passage("⠏⠕⠎⠇⠑ ⠥⠗⠕⠅⠕⠺ ⠍⠮ ⠵⠁⠯⠙⠡⠍ ⠺ ⠃⠊⠃⠇⠊⠕⠞⠑⠅⠥ ⠵⠁ ⠝⠕⠺⠕⠯ ⠅⠝⠊⠛⠕⠯ ⠙⠇⠫ ⠝⠁⠱⠑⠛⠕ ⠅⠇⠁⠎⠎⠁⠲");
  const raw = "\n⠀ " + heading + russian + second;
  assert.equal((await detectTable(raw, "german")).detection.fallback, true);
  const hint = await detectTable(raw, "german", undefined, { automatic: false });
  assert.equal(hint.language, "russian");
  assert.equal(hint.detection.confidence, 0.85);
  assert.equal(await suggestTable(raw, "russian"), null);
  assert.equal(await suggestTable(heading + english + english, "englishContracted"), null);
  for (const id of [
    "englishContracted",
    "frenchContracted",
    "germanPartiallyContracted",
    "spanish",
  ]) {
    const body = passage(translations.find(([code]) => code === id)[1]);
    assert.equal(await suggestTable(heading + body + body, "russian"), id);
  }
  for (const ambiguous of [
    heading + russian + heading,
    heading + russian + english,
    russian + english + english,
    heading + english + contracted,
    contracted + heading + heading,
    heading + english + "⠓⠑⠇⠇⠕ ⠺⠕⠗⠇⠙".padEnd(80),
    heading + english + english.slice(0, -1) + "⣿",
  ])
    assert.equal(await suggestTable(ambiguous, "german"), null);
});

test("random six-dot cells cannot establish prose through accidental word signs", async () => {
  let seed = 16963;
  function random() {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return seed / 4294967296;
  }
  for (let i = 0; i < 32; ++i) {
    const cells = Array.from({ length: 400 }, () =>
      random() < 0.18 ? " " : String.fromCodePoint(0x2801 + Math.floor(63 * random())),
    ).join("");
    assert.equal(await suggestTable(cells, "spanish"), null);
  }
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
