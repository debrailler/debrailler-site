// Entirely synthetic, including the public "library" example from the iOS README.
export const page = {
  width: 128,
  height: 129,
  data: new Uint8ClampedArray(128 * 129 * 4).fill(255),
};
export function printed() {
  const maps = new Float32Array(9 * 256 * 256);
  for (let x = 10; x < 60; x += 10) {
    for (let dy = 17; dy <= 19; dy++)
      for (let dx = x - 1; dx <= x + 1; dx++) {
        maps[(2 * 256 + dy) * 256 + dx] = dx === x && dy === 18 ? 0.98 : 0.6;
        for (const bit of [0, 1, 3]) maps[((3 + bit) * 256 + dy) * 256 + dx] = 1;
      }
  }
  return maps;
}

export const scene = { width: 320, height: 100 };
export function signage({ model, canvas: c, view, length }) {
  const result = new Float32Array(length);
  if (model === "stage1")
    [480, 480, 900, 240, 0.98].forEach((v, i) => (result[(length / 5) * i] = v));
  if (model === "factorized") {
    [7, 10, 3, 23, 1, 23, 61].forEach((mask, i) => {
      let x = 58 + i * 32;
      if (view === "hflip") x = scene.width - x;
      let order = [0, 1, 2, 3, 4, 5];
      if (view === "hflip") order = [3, 4, 5, 0, 1, 2];
      if (view === "vflip") order = [2, 1, 0, 5, 4, 3];
      [
        x * c.scale + c.padX,
        50 * c.scale + c.padY,
        19 * c.scale,
        30 * c.scale,
        0.95,
        ...order.map((b) => (mask >> b) & 1),
      ].forEach((v, ch) => (result[(ch * length) / 11 + i] = v));
    });
  }
  return result;
}

export const translations = [
  ["russian", "\n⠼⠋\n\n⠎⠊⠝⠊⠯ ⠞⠗⠁⠍⠺⠁⠯⠂\n⠘⠏⠑⠞⠗  ⠼⠁⠃⠉\n", "\n6\n\nсиний трамвай,\nПетр  123\n"],
  ["englishUncontracted", "⠇⠊⠃⠗⠁⠗⠽", "library"],
  ["englishUncontracted", "⣿ ⠁\n⠠\n⠃ ⣿", "⣿ a\n⠠\nb ⣿"],
  ["englishUncontracted", "⠀ ⠁⠀ ⠃ \n⠀⠉⠀\n", "  a  b \n c \n"],
  ["englishUncontracted", "⠃\n😀\0⠁", "b\n😀\0a"],
  ["englishContracted", "⠹ ⠊⠎ ⠍⠽ ⠋⠌ ⠁⠞⠞⠑⠍⠏⠞", "this is my first attempt"],
  ["german", "⠨⠁⠝⠝⠁ ⠓⠁⠞ ⠼⠁⠃ ⠨⠃⠳⠉⠓⠑⠗⠄", "Anna hat 12 Bücher."],
  [
    "germanPartiallyContracted",
    "⠓⠡⠎ ⠓⠣⠞⠑ ⠍⠩⠝ ⠊⠹ ⠱⠥⠇⠑ ⠾⠩⠝ ⠓⠌⠎⠑⠗ ⠇⠬⠃⠑",
    "haus heute mein ich schule stein häuser liebe",
  ],
  ["frenchUncontracted", "⠿⠞⠿⠂ ⠋⠗⠮⠗⠑⠂ ⠋⠣⠞⠑⠂ ⠯⠁⠂ ⠉⠪⠥⠗", "été, frère, fête, ça, cœur"],
  ["frenchContracted", "⠃⠚ ⠡ ⠇ ⠍⠬⠙⠑", "bonjour tout le monde"],
  ["spanish", "⠊⠝⠋⠕⠗⠍⠁⠉⠊⠬⠝ ⠑⠝ ⠑⠎⠏⠁⠻⠕⠇", "información en español"],
  ["chinesePinyin", "⠝⠓⠖⠄\n⠼⠚⠑", "nǐhǎo\n05"],
  ["chineseSimplified", "⠝⠓⠖⠄\n⠼⠚⠑", "nǐhǎo\n05"],
  ["chineseTwoCellPinyin", "⠋ ⠼⠚⠑", "shì 05"],
  ["chineseTwoCellSimplified", "⠋ ⠼⠚⠑", "shì 05"],
];
export const alphabet = Array.from({ length: 63 }, (_, i) => String.fromCodePoint(0x2801 + i)).join(
  "\n",
);
