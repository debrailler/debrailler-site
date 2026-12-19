import { test } from "node:test";
import assert from "node:assert/strict";
import { validate, encode, translate } from "../site/scripts/braille/codec.js";
import { emboss, WIDTH, HEIGHT, PITCH_X, PITCH_Y } from "../site/scripts/braille/layout.js";
import { recognize, decode, fitGrid, cropView } from "../site/scripts/braille/recognition.js";
import { samples, readers } from "./samples.js";

test("rejects empty, unsupported and out-of-bounds samples", () => {
  for (const input of [
    "",
    " ",
    "\n\n\n\ns",
    "abc🌿",
    "あ",
    "ç",
    "a".repeat(49),
    "<script>",
    "x\ty",
  ]) {
    assert.ok(validate(input));
    assert.throws(() => emboss(input));
  }
  assert.throws(() => emboss("a", "packaging"), /Choose Document or Signs/);
  assert.throws(() => translate([63]), /Unrecognized cell/);
});

for (const mode of readers) {
  test(`${mode} produces exact Unicode cells and the original text`, () => {
    for (const [sample, raw] of samples) {
      const result = recognize(emboss(sample, mode));
      assert.equal(result.raw, raw);
      assert.equal(result.text, sample);
      if (mode === "signs") {
        assert.ok(result.region && !result.tiles);
      } else {
        assert.equal(result.tiles.length, 6);
        assert.ok(result.outline && !result.region);
      }
    }
  });

  test(`${mode} preserves numbers, blank lines and spaces across wraps`, () => {
    const cases = [
      "T".repeat(48),
      "0a".repeat(24),
      "A\nB\nC\nD",
      "a",
      "...",
      "3.5a",
      "5,000-1.6",
      "1 2",
      "123abc",
      "?",
      "A B c 2.5a\n\nX",
      "Hello",
      "HI!",
      "1..A3",
      " \nfoo\n  bar\n ",
    ];
    for (const text of cases) assert.equal(recognize(emboss(text, mode)).text, text);
  });

  test(`${mode} decodes the measured dots even when they disagree with the input`, () => {
    const page = emboss("b", mode);
    const changed = recognize(page).points.slice(0, 1);
    const grid = fitGrid(changed, page.layout);
    assert.equal(decode(changed, grid, page.layout.rows).text, "a");
    assert.throws(
      () => decode([{ x: -100, y: -100 }], grid, page.layout.rows),
      /outside fitted grid/,
    );
  });
}

function checkCrop(result) {
  const { zoom, offsetX, offsetY } = cropView(result);
  const { x, y } = result.grid;
  for (const [row, cells] of result.cells.entries()) {
    for (const column of cells.keys()) {
      for (const dx of [-0.66, 1.66]) {
        const left = x.origin + x.step * (column * PITCH_X + dx);
        assert.ok(Math.abs((left - WIDTH / 2) * zoom + offsetX * WIDTH) < 310);
      }
      for (const dy of [-0.66, 2.66]) {
        const top = y.origin + y.step * (row * PITCH_Y + dy);
        assert.ok(Math.abs((top - HEIGHT / 2) * zoom + offsetY * HEIGHT) < 155);
      }
    }
  }
}

test("the sign crop includes cells on blank lines and at the edges", () => {
  for (const text of [
    "a",
    "a              ",
    "            b",
    "   a\n  b\n      ",
    "\n\n\nA",
    "X".repeat(48),
  ]) {
    checkCrop(recognize(emboss(text, "signs")));
  }
});

function checkMeasurements(page, result) {
  for (const { x, y } of page.dots) {
    assert.ok(x > 0 && x < WIDTH && y > 0 && y < HEIGHT);
  }
  if (page.mode === "document") {
    const peakCount = result.tiles.reduce((sum, tile) => sum + tile.peaks.length, 0);
    assert.equal(peakCount, page.dots.length);
    return;
  }
  checkCrop(result);
  assert.equal(result.crop.length, page.dots.length);
  const { x, y, width, height } = result.region;
  for (const point of result.points) {
    assert.ok(point.x > x && point.x < x + width);
    assert.ok(point.y > y && point.y < y + height);
  }
}

test("23,968 deterministic round trips through both simulated readers", () => {
  let seed = 89;
  function random(limit) {
    seed = (1664525 * seed + 1013904223) >>> 0;
    return seed % limit;
  }
  const chars = "abcdefghijklmnopqrstuvwxyz ABCDEFGHIJKLMNOPQRSTUVWXYZ 1234567890.,;:!?'-\n";
  let tested = 0;
  for (let trial = 0; trial < 12000; trial++) {
    const text = Array.from({ length: 1 + random(48) }, () => chars[random(chars.length)]).join("");
    if (validate(text)) continue;
    const expected = text
      .split("\n")
      .map((line) =>
        encode(line)
          .flat()
          .map((mask) => String.fromCodePoint(0x2800 + mask))
          .join(""),
      )
      .join("\n");
    for (const mode of readers) {
      const page = emboss(text, mode);
      const result = recognize(page);
      checkMeasurements(page, result);
      assert.equal(result.text, text);
      assert.equal(result.raw, expected);
      tested++;
    }
  }
  assert.equal(tested, 23968);
});
