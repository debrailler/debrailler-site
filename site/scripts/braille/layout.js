import { encode, validate } from "./codec.js";

export const WIDTH = 660;
export const HEIGHT = 408;
// Cell spacing in multiples of the distance between two dots.
export const PITCH_X = 2.64;
export const PITCH_Y = 4.25;

const surfaces = {
  document: {
    minColumns: 8,
    aspect: 3.2,
    width: 496,
    height: 232,
    maxStep: 51,
    centerY: HEIGHT / 2,
  },
  signs: { minColumns: 14, aspect: 5, width: 526, height: 142, maxStep: 42, centerY: 264 },
};

/**
 * @typedef {{x: number, y: number}} Point
 * @typedef {Point & {id: string, row: number, column: number, bit: number}} Dot
 * @typedef {{length: number, hard: boolean, spaceAfter: boolean}} RowHint
 * @typedef {Point & {step: number, rows: RowHint[]}} Layout
 * @typedef {{dots: Dot[], layout: Layout, mode: "document" | "signs"}} Page
 */

function wordWidth(groups, start) {
  let width = 0;
  for (let index = start; index < groups.length && groups[index][0] !== 0; index++) {
    width += groups[index].length;
  }
  return width;
}

function wrapLine(groups, columns) {
  // A hard break starts a new transcript line, even when the line is blank.
  let row = { masks: [], hard: true, spaceAfter: false };
  const rows = [row];
  for (const [index, group] of groups.entries()) {
    const startsWord = index > 0 && groups[index - 1][0] === 0;
    const word = startsWord ? wordWidth(groups, index) : 0;
    const remaining = columns - row.masks.length;
    if (group.length > remaining || (word <= columns && word > remaining)) {
      // Preserve a wrapped space without drawing an extra column.
      if (row.masks.at(-1) === 0) {
        row.masks.pop();
        row.spaceAfter = true;
      }
      row = { masks: [], hard: false, spaceAfter: false };
      rows.push(row);
    }
    row.masks.push(...group);
  }
  return rows;
}

function fitRows(rows, surface) {
  const columns = Math.max(...rows.map((row) => row.masks.length));
  const spanX = (columns - 1) * PITCH_X + 1;
  const spanY = (rows.length - 1) * PITCH_Y + 2;
  const margin = 1.3;
  const step = Math.min(
    surface.maxStep,
    surface.width / (spanX + margin),
    surface.height / (spanY + margin),
  );
  return {
    x: (WIDTH - spanX * step) / 2,
    y: surface.centerY - (spanY * step) / 2,
    step,
    rows: rows.map(({ masks, hard, spaceAfter }) => ({ length: masks.length, hard, spaceAfter })),
  };
}

function placeDots(rows, layout) {
  const dots = [];
  for (const [row, line] of rows.entries()) {
    for (const [column, mask] of line.masks.entries()) {
      for (let bit = 0; bit < 6; bit++) {
        if (!(mask & (1 << bit))) continue;
        dots.push({
          id: `${row}-${column}-${bit}`,
          row,
          column,
          bit,
          x: layout.x + layout.step * (PITCH_X * column + Math.floor(bit / 3)),
          y: layout.y + layout.step * (PITCH_Y * row + (bit % 3)),
        });
      }
    }
  }
  return dots;
}

/**
 * @param {string} text
 * @param {"document" | "signs"} mode
 * @returns {Page} Coordinates and layout hints. Recognition never receives the input text.
 */
export function emboss(text, mode = "document") {
  if (!Object.hasOwn(surfaces, mode)) throw new Error("Choose Document or Signs");
  const error = validate(text);
  if (error) throw new Error(error);

  const surface = surfaces[mode];
  const lines = text.split("\n").map(encode);
  const cellCount = lines.flat(2).length;
  const columns = Math.max(surface.minColumns, Math.ceil(Math.sqrt(cellCount * surface.aspect)));
  const rows = lines.flatMap((line) => wrapLine(line, columns));
  const layout = fitRows(rows, surface);
  return { dots: placeDots(rows, layout), layout, mode };
}
