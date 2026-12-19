// Uncontracted English subset for the illustration. Bits 0–5 represent dots 1–6.
const letters = "abcdefghijklmnopqrstuvwxyz";
const digits = "1234567890";
// prettier-ignore
const letterMasks = [
  1, 3, 9, 25, 17, 11, 27, 19, 10, 26, 5, 7, 13,
  29, 21, 15, 31, 23, 14, 30, 37, 39, 58, 45, 61, 53,
];
const punctuation = { " ": 0, ",": 2, ";": 6, ":": 18, ".": 50, "!": 22, "?": 38, "'": 4, "-": 36 };
const NUMBER = 60;
const LETTER = 48;
const CAPITAL = 32;

const symbols = new Map(letterMasks.map((mask, index) => [mask, letters[index]]));
for (const [symbol, mask] of Object.entries(punctuation)) symbols.set(mask, symbol);

export const MAX_CHARACTERS = 48;

export function validate(text) {
  if (!text.length) return "Type a few words.";
  if (text.length > MAX_CHARACTERS) return `Use up to ${MAX_CHARACTERS} characters.`;
  if (text.split("\n").length > 4) return "Use up to four lines.";
  if (!/^[a-zA-Z0-9 .,;:!?'\n-]*$/.test(text)) return "Use A–Z, 0–9 or . , ; : ! ? ' -";
  if (!text.trim()) return "Add a letter, digit or mark.";
  return "";
}

function isNumberSeparator(character) {
  return character === "," || character === ".";
}

/** Return one group per character so wrapping never separates a prefix from its cell. */
export function encode(line) {
  let numeric = false;
  return [...line].map((character) => {
    const digit = digits.indexOf(character);
    if (digit !== -1) {
      const mask = letterMasks[digit];
      const group = numeric ? [mask] : [NUMBER, mask];
      numeric = true;
      return group;
    }

    const index = letters.indexOf(character.toLowerCase());
    if (index === -1) {
      if (!isNumberSeparator(character)) numeric = false;
      return [punctuation[character]];
    }

    // Lowercase a–j share their masks with digits and need a prefix after a number.
    const needsLetterSign = numeric && index < digits.length;
    numeric = false;
    const mask = letterMasks[index];
    if (character !== letters[index]) return [CAPITAL, mask];
    if (needsLetterSign) return [LETTER, mask];
    return [mask];
  });
}

export function translate(masks) {
  let numeric = false;
  let capitalize = false;
  let text = "";

  for (const mask of masks) {
    if (mask === NUMBER || mask === LETTER || mask === CAPITAL) {
      numeric = mask === NUMBER;
      if (mask === CAPITAL) capitalize = true;
      continue;
    }

    const symbol = symbols.get(mask);
    if (symbol === undefined) throw new Error("Unrecognized cell");
    const digit = letters.indexOf(symbol);
    if (numeric && digit >= 0 && digit < digits.length) {
      text += digits[digit];
    } else {
      text += capitalize ? symbol.toUpperCase() : symbol;
      if (!isNumberSeparator(symbol)) numeric = false;
    }
    capitalize = false;
  }
  return text;
}

export function toBraille(masks) {
  return masks.map((mask) => String.fromCodePoint(0x2800 + mask)).join("");
}
