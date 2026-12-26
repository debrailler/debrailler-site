// Same code IDs and file set as BrailleTranslator.swift. No optional Hanzi
// dictionary is distributed in the pinned source release.
import { load, stringResult } from "./modules.js";

const codes = [
  ["russian", "ru", "Russian", "ru-litbrl.ctb"],
  ["englishUncontracted", "en", "English (uncontracted)", "en-ueb-g1.ctb"],
  ["englishContracted", "en", "English (contracted)", "en-ueb-g2.ctb"],
  ["german", "de", "German (uncontracted)", "de-g0-detailed.utb"],
  ["germanPartiallyContracted", "de", "German (partially contracted)", "de-g1-detailed.ctb"],
  ["frenchUncontracted", "fr", "French (uncontracted)", "fr-bfu-comp6.utb"],
  ["frenchContracted", "fr", "French (contracted)", "fr-bfu-g2.ctb"],
  ["spanish", "es", "Spanish", "es-g1.ctb"],
  ["chinesePinyin", "zh", "Chinese (Pinyin)", 0],
  ["chineseSimplified", "zh", "Chinese (Simplified unavailable, Pinyin fallback)", 2],
  ["chineseTwoCellPinyin", "zh", "Chinese two-cell (Pinyin)", 1],
  [
    "chineseTwoCellSimplified",
    "zh",
    "Chinese two-cell (Simplified unavailable, Pinyin fallback)",
    3,
  ],
];

export const tables = Object.freeze(
  codes.map(([id, language, label]) => Object.freeze({ id, language, label })),
);

export async function chinese(text, mode, urls) {
  const m = await load("scene", urls);
  const bytes = new TextEncoder().encode(text);
  const p = m.allocate(bytes.length);
  try {
    new Uint8Array(m.memory.buffer, p, bytes.length).set(bytes);
    return stringResult(m, m.chinese(p, bytes.length, mode));
  } finally {
    m.release(p);
  }
}

export async function translate(text, tableId, urls) {
  const code = codes.find(([id]) => id === tableId);
  if (!code) throw new RangeError("Unknown Braille code.");
  if (typeof text !== "string") throw new TypeError("Expected Unicode Braille.");
  const file = code[3];
  if (typeof file === "number") return chinese(text, file, urls);
  const m = await load("louis", urls);
  const path = new TextEncoder().encode("/tables/" + file + "\0");
  const p = m._malloc(path.length);
  if (!p) throw new RangeError("Unable to allocate a translation table path.");
  try {
    m.HEAPU8.set(path, p);
    // dotsIO interprets an ASCII space as a dot. Preserve non-Braille spans,
    // including newlines, and supply blank cells to the table instead.
    return text.replace(/[ \u2800-\u28ff]+/gu, (run) => backTranslate(m, p, run));
  } finally {
    m._free(p);
  }
}

function backTranslate(m, path, run) {
  const count = run.length;
  if (count > 200000) throw new RangeError("This Braille line is too long.");
  const capacity = (count + 1) * 32;
  // One allocation per run, including the two in/out counts and source offsets.
  const p = m._malloc((2 + count + 2 * capacity) * 4);
  if (!p) throw new RangeError("Insufficient memory to translate this line.");
  try {
    const source = (p >>> 2) + 2,
      output = source + count,
      offsets = output + capacity;
    const input = m.HEAPU32;
    input[source - 2] = count;
    input[source - 1] = capacity;
    for (let i = 0; i < count; i++) input[source + i] = run[i] === " " ? 0x2800 : run.charCodeAt(i);
    const dotsIO = 4,
      ucBrl = 64;
    const ok = m._lou_backTranslate(
      path,
      source * 4,
      p,
      output * 4,
      p + 4,
      0,
      0,
      0,
      offsets * 4,
      0,
      dotsIO | ucBrl,
    );
    // The library may have grown memory while compiling a table.
    const heap = m.HEAPU32;
    const written = heap[source - 1];
    if (ok !== 1 || heap[source - 2] !== count || written >= capacity)
      throw new Error("Incomplete Braille translation.");
    let result = "";
    for (let i = 0; i < written;) {
      const position = heap[offsets + i];
      if (position >= count) throw new Error("Invalid translation source position.");
      let piece = "";
      do {
        piece += String.fromCodePoint(heap[output + i++]);
      } while (i < written && heap[offsets + i] === position);
      if (/^\\[0-8]+\/$/u.test(piece) || /[\p{Cc}\p{Cf}\p{Co}\p{Cn}]/u.test(piece)) {
        const stop = Math.min(
          count,
          Math.max(position + 1, i < written ? heap[offsets + i] : count),
        );
        for (let j = position; j < stop; j++) result += String.fromCodePoint(heap[source + j]);
      } else result += piece;
    }
    if (!result.trim() && /[\u2801-\u28ff]/u.test(run)) return run.replaceAll("⠀", " ");
    let end = count;
    while (end > 0 && heap[source + end - 1] === 0x2800) end--;
    while (result.endsWith(" ")) result = result.slice(0, -1);
    return result + " ".repeat(count - end);
  } finally {
    m._free(p);
  }
}
