import { WIDTH, HEIGHT, PITCH_X, PITCH_Y } from "../braille/layout.js";

/**
 * @typedef {object} RevealPlan
 * @property {number[]} delays Start time in ms for each dot, or -1 for a retained dot.
 * @property {number} duration Total duration in ms, including camera travel.
 * @property {number} [rise] Opening rise time in ms.
 * @property {number} [interval] Time between batches of edited dots in ms.
 * @property {{x: number, y: number, span: number}} [focus] Close-up relative to page center.
 */

// Delays in ms for dots 1–6 in the three featured cells. Recognition order
// stays fixed, so a delay always belongs to the dot at the same index.
const closeUpCues = [
  [682, 775, 989, 510, 451, 917],
  [218, 0, 594, 315, 383, 540],
  [850, 679, 1020, 945, 755, 886],
];
const PULL_START = 1650;
const PULL_DURATION = 1130;

// Prefer a well-filled cell near the center with neighbors on both sides.
function signColumn(dots, row, length) {
  const counts = new Array(length).fill(0);
  for (const dot of dots) {
    if (dot.row === row) counts[dot.column]++;
  }
  const middle = (length - 1) / 2;
  function score(column) {
    const neighbors = (counts[column - 1] ?? 0) + (counts[column + 1] ?? 0);
    return 3 * counts[column] + neighbors - Math.abs(column - middle) / length;
  }
  let best = Math.floor(middle);
  for (const [column, count] of counts.entries()) {
    if (count && score(column) > score(best)) best = column;
  }
  return best;
}

function firstDot({ layout, dots, mode }) {
  const { rows, step, x, y } = layout;
  const row = Math.floor(rows.length / 2);
  const length = rows[row].length;
  const column =
    mode === "signs" && length
      ? signColumn(dots, row, length)
      : Math.max(0, Math.floor((length - 1) / 2));

  // If the center lands on whitespace, use the nearest occupied site.
  const targetX = x + column * PITCH_X * step;
  const targetY = y + (row * PITCH_Y + 1) * step;
  const distance = (dot) => Math.hypot(dot.x - targetX, dot.y - targetY);
  return dots.reduce((best, dot) => (distance(best) <= distance(dot) ? best : dot));
}

/**
 * @param {import("../braille/layout.js").Page} page
 * @returns {RevealPlan}
 */
export function planOpening(page) {
  const first = firstDot(page);
  const { step } = page.layout;
  let left = first.x;
  let right = first.x;
  const delays = page.dots.map((dot, index) => {
    const stagger = 510 + ((index * 137) % 510);
    const offset = dot.column - first.column;
    if (dot.row !== first.row || Math.abs(offset) > 1) return stagger;
    left = Math.min(left, dot.x);
    right = Math.max(right, dot.x);
    if (dot === first) return 0;
    return closeUpCues[offset + 1][dot.bit] || stagger;
  });

  // Center visible dots on the plaque, including half-filled cells.
  const sign = page.mode === "signs";
  const centerX = sign ? (left + right) / 2 : first.x + (0.32 - Math.floor(first.bit / 3)) * step;
  const centerY = first.y + ((sign ? 0.85 : 1.11) - (first.bit % 3)) * step;
  return {
    delays,
    rise: 620,
    duration: PULL_START + PULL_DURATION,
    focus: { x: centerX - WIDTH / 2, y: centerY - HEIGHT / 2, span: 7.35 * step },
  };
}

export function pullProgress(elapsedMs) {
  const t = Math.max(0, Math.min(1, (elapsedMs - PULL_START) / PULL_DURATION));
  return t * t * t * (10 + t * (6 * t - 15));
}

// Edits use a shorter rise and keep the full page in view.
export const EDIT_RISE = 320;
const STAGGER_SPAN = 3600;
const MIN_INTERVAL = 60;
const MAX_INTERVAL = 96;

/**
 * @param {import("../braille/layout.js").Page} page
 * @param {Set<string>} previousIds
 * @returns {RevealPlan}
 */
export function planReveal(page, previousIds = new Set()) {
  // A delay of -1 means the dot is already raised.
  const delays = new Array(page.dots.length).fill(-1);
  const pool = [];
  let seed = page.mode === "signs" ? 233 : 527;
  for (const [index, dot] of page.dots.entries()) {
    if (previousIds.has(dot.id)) continue;
    pool.push(index);
    for (const char of dot.id) seed = Math.imul(seed ^ char.charCodeAt(0), 16777619);
  }

  // Seed the shuffle by layout so repeating an edit gives the same animation.
  function pick() {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return Math.floor((seed / 2 ** 32) * pool.length);
  }

  const total = pool.length;
  const batches = Math.min(total, 1 + Math.floor(STAGGER_SPAN / MIN_INTERVAL));
  const interval = Math.min(MAX_INTERVAL, STAGGER_SPAN / Math.max(1, batches - 1));
  let prior;
  let lastDelay = 0;
  for (let count = 0; count < total; count++) {
    let choice = pick();
    // Try to separate consecutive starts by at least four dot spacings.
    for (let attempt = 0; prior && pool.length > 1 && attempt < 5; attempt++) {
      const candidate = page.dots[pool[choice]];
      if (Math.hypot(candidate.x - prior.x, candidate.y - prior.y) >= page.layout.step * 4) break;
      choice = pick();
    }
    const index = pool[choice];
    pool[choice] = pool.at(-1);
    pool.pop();
    prior = page.dots[index];
    lastDelay = Math.floor((count * batches) / total) * interval;
    delays[index] = lastDelay;
  }
  return { delays, interval, duration: total ? lastDelay + EDIT_RISE : 0 };
}
