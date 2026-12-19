import { toBraille, translate } from "./codec.js";
import { WIDTH, HEIGHT, PITCH_X, PITCH_Y } from "./layout.js";

// Deterministic offsets stand in for the camera model. Only the measured
// coordinates go into the grid fit, never the dot IDs or cell labels.
function detect(dots, step) {
  return dots.map(({ x, y }, index) => ({
    x: x + step * (0.105 + 0.102 * Math.sin(6.7 * index + 0.2)),
    y: y + step * (-0.084 + 0.103 * Math.cos(8.5 * index + 2)),
  }));
}

const perspective = 0.00031;
function project({ x, y }) {
  const scale = 1 / (1 + perspective * y);
  return { x: (x + 0.09 * y) * scale, y: y * scale };
}

function straighten({ x, y }) {
  const scale = 1 / (1 - perspective * y);
  return { x: (x - 0.09 * y) * scale, y: y * scale };
}

function measureDocument(dots, step) {
  const outline = [
    { x: 0, y: 0 },
    { x: WIDTH, y: 0 },
    { x: WIDTH, y: HEIGHT },
    { x: 0, y: HEIGHT },
  ].map(project);
  if (outline[1].x <= outline[0].x || outline[2].y <= outline[1].y) {
    throw new Error("Sheet orientation unavailable");
  }

  const upright = dots.map(project).map(straighten);
  const width = WIDTH / 3;
  const height = HEIGHT / 2;
  const tiles = [];
  for (let y = 0; y < HEIGHT; y += height) {
    for (let x = 0; x < WIDTH; x += width) {
      const members = upright.filter(
        (point) => point.x >= x && point.x < x + width && point.y >= y && point.y < y + height,
      );
      tiles.push({ x, y, width, height, peaks: detect(members, step) });
    }
  }
  return { points: tiles.flatMap((tile) => tile.peaks), tiles, outline };
}

function measureSign(dots, step) {
  // Find the plaque in scene coordinates, then measure relative to the crop.
  const scale = 0.68;
  const left = 134;
  const top = 61;
  const scene = dots.map((dot) => ({ x: left + scale * dot.x, y: top + scale * dot.y }));
  const padding = scale * (step * 0.75 + 12);
  function bounds(axis) {
    const values = scene.map((point) => point[axis]);
    return [Math.min(...values) - padding, Math.max(...values) + padding];
  }
  const [minX, maxX] = bounds("x");
  const [minY, maxY] = bounds("y");
  const region = {
    x: (minX - left) / scale,
    y: (minY - top) / scale,
    width: (maxX - minX) / scale,
    height: (maxY - minY) / scale,
  };
  const crop = scene.map((point) => ({ x: (point.x - minX) / scale, y: (point.y - minY) / scale }));

  // Combine two synthetic readings and return to page coordinates.
  const first = detect(crop, step);
  const second = crop.map((point, index) => ({
    x: point.x - step * 0.12 * Math.sin(index * 3.8),
    y: point.y + step * 0.16 * Math.cos(index * 4.7),
  }));
  const points = first.map((point, index) => ({
    x: region.x + (point.x + second[index].x) / 2,
    y: region.y + (point.y + second[index].y) / 2,
  }));
  return { points, region, crop };
}

function nearestSite(value, pitch, size) {
  const cell = Math.round((value - (size - 1) / 2) / pitch);
  const offset = Math.round(value - cell * pitch);
  return cell * pitch + Math.max(0, Math.min(size - 1, offset));
}

function mean(values) {
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

// Alternate between assigning each measurement to a grid site and fitting
// a straight line through the assignments. A single site can't determine spacing.
function fitAxis(values, origin, step, pitch, size) {
  const center = mean(values);
  for (let pass = 0; pass < 3; pass++) {
    const sites = values.map((value) => nearestSite((value - origin) / step, pitch, size));
    const averageSite = mean(sites);
    let variance = 0;
    let covariance = 0;
    for (const [index, site] of sites.entries()) {
      variance += (site - averageSite) ** 2;
      covariance += (site - averageSite) * (values[index] - center);
    }
    if (variance > 0.05) step = covariance / variance;
    origin = center - step * averageSite;
  }
  return { origin, step };
}

export function fitGrid(points, layout) {
  return {
    x: fitAxis(
      points.map((point) => point.x),
      layout.x,
      layout.step,
      PITCH_X,
      2,
    ),
    y: fitAxis(
      points.map((point) => point.y),
      layout.y,
      layout.step,
      PITCH_Y,
      3,
    ),
  };
}

function locateDot(point, grid) {
  const x = (point.x - grid.x.origin) / grid.x.step;
  const y = (point.y - grid.y.origin) / grid.y.step;
  const column = Math.round((x - 0.5) / PITCH_X);
  const row = Math.round((y - 1) / PITCH_Y);
  const dx = Math.round(x - column * PITCH_X);
  const dy = Math.round(y - row * PITCH_Y);
  if (dx < 0 || dx > 1 || dy < 0 || dy > 2) throw new Error("Candidate outside fitted grid");
  return { row, column, bit: dx * 3 + dy };
}

export function decode(points, grid, rows) {
  const cells = rows.map((row) => new Array(row.length).fill(0));
  for (const point of points) {
    const { row, column, bit } = locateDot(point, grid);
    if (cells[row]?.[column] === undefined) throw new Error("Candidate outside fitted grid");
    cells[row][column] |= 1 << bit;
  }

  // Rejoin soft wraps before translating so numeric mode survives a wrap.
  const lines = [];
  for (const [index, row] of rows.entries()) {
    if (row.hard) lines.push([]);
    lines.at(-1).push(...cells[index]);
    if (row.spaceAfter) lines.at(-1).push(0);
  }
  return { cells, raw: lines.map(toBraille).join("\n"), text: lines.map(translate).join("\n") };
}

/** @param {import("./layout.js").Page} page */
export function recognize({ mode, dots, layout }) {
  const measure = mode === "signs" ? measureSign : measureDocument;
  const measurements = measure(dots, layout.step);
  const grid = fitGrid(measurements.points, layout);
  return { ...measurements, grid, ...decode(measurements.points, grid, layout.rows) };
}

// Include empty cells in the crop. Leading whitespace can put the first
// detected dot far to the right of the first column.
export function cropView({ grid, cells, region }) {
  const columns = Math.max(...cells.map((row) => row.length));
  const left = Math.min(region.x, grid.x.origin - 0.8 * grid.x.step);
  const top = Math.min(region.y, grid.y.origin - 0.8 * grid.y.step);
  const right = Math.max(
    region.x + region.width,
    grid.x.origin + ((columns - 1) * PITCH_X + 1.8) * grid.x.step,
  );
  const bottom = Math.max(
    region.y + region.height,
    grid.y.origin + ((cells.length - 1) * PITCH_Y + 2.8) * grid.y.step,
  );
  const zoom = Math.min(2.08, 620 / (right - left), 310 / (bottom - top));
  return {
    zoom,
    offsetX: (((WIDTH - left - right) / 2) * zoom) / WIDTH,
    offsetY: (((HEIGHT - top - bottom) / 2) * zoom) / HEIGHT,
  };
}
