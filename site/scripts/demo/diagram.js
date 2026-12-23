import { WIDTH, HEIGHT, PITCH_X, PITCH_Y } from "../braille/layout.js";
import { cropView } from "../braille/recognition.js";

const SVG_NAMESPACE = "http://www.w3.org/2000/svg";

function appendShape(parent, type, attributes) {
  const shape = document.createElementNS(SVG_NAMESPACE, type);
  for (const [name, value] of Object.entries(attributes)) shape.setAttribute(name, value);
  parent.append(shape);
  return shape;
}

// The static view follows the same projection as the relaxed WebGL page.
// Keep the original SVG coordinates for all flat measurement stages.
function project(x, y) {
  const u = (2 * x) / WIDTH - 1;
  const v = 1 - (2 * y) / HEIGHT;
  const wave = Math.sin(3.28 * u - 0.22);
  return [(WIDTH / 2) * (1 + 0.91 * u + 0.06 * v), (HEIGHT / 2) * (1 - 0.7 * v + 0.245 * wave)];
}

const edge = Array.from({ length: 97 }, (_, i) => (i * WIDTH) / 96);
const outline = [
  ...edge.map((x) => project(x, 0)),
  ...edge.reverse().map((x) => project(x, HEIGHT)),
];
document.getElementById("curved-sheet").setAttribute("d", "M" + outline.join("L") + "Z");

// Keep existing SVG nodes across edits. This shaded diagram is visible
// whenever WebGL is unavailable or reduced motion is enabled.
function drawDots(group, dots, radius, fill, shadow = false) {
  while (group.childElementCount > dots.length) group.lastElementChild.remove();
  for (const [index, dot] of dots.entries()) {
    const circle = group.children[index] ?? appendShape(group, "circle", {});
    const [x, y] = project(dot.x, dot.y);
    circle.style.setProperty("--bend", `translate(${x - dot.x}px, ${y - dot.y}px)`);
    circle.setAttribute("fill", `url(#${fill})`);
    circle.setAttribute("cx", shadow ? dot.x + radius * 0.12 : dot.x);
    circle.setAttribute("cy", shadow ? dot.y + radius * 0.14 : dot.y);
    circle.setAttribute("r", shadow ? radius * 1.15 : radius);
  }
}

function drawTiles(tiles, radius) {
  const outlines = document.getElementById("tiles");
  const heatmap = document.getElementById("heatmap");
  for (const { x, y, width, height, peaks } of tiles) {
    appendShape(outlines, "rect", { x, y, width, height });
    for (const point of peaks) {
      appendShape(heatmap, "circle", { cx: point.x, cy: point.y, r: radius * 1.94 });
    }
  }
}

function drawCrop(result) {
  const crop = document.getElementById("crop");
  const { x, y, width, height } = result.region;
  appendShape(crop, "path", {
    "fill-rule": "evenodd",
    fill: "#001423",
    opacity: 0.42,
    d: `M0 0H${WIDTH}V${HEIGHT}H0Z M${x} ${y}h${width}v${height}h-${width}Z`,
  });
  appendShape(crop, "rect", { x, y, width, height, rx: 4, stroke: "#96eced", "stroke-width": 3.8 });
  const { zoom, offsetX, offsetY } = cropView(result);
  const mount = document.getElementById("stack");
  mount.style.setProperty("--zoom", zoom);
  mount.style.setProperty("--offset-x", `${100 * offsetX}%`);
  mount.style.setProperty("--offset-y", `${100 * offsetY}%`);
}

function drawCell(group, mask, column, row, grid) {
  const { x, y } = grid;
  const left = column * PITCH_X;
  const top = row * PITCH_Y;
  const width = x.step * 2.32;
  appendShape(group, "rect", {
    x: x.origin + (left - 0.66) * x.step,
    y: y.origin + (top - 0.66) * y.step,
    width,
    height: y.step * 3.32,
    rx: width * 0.14,
    "stroke-width": Math.min(1.9, width * 0.075),
  });
  // Occupied sites come from the decoded mask, including any detection errors.
  for (let bit = 0; bit < 6; bit++) {
    const occupied = (mask & (1 << bit)) !== 0;
    appendShape(group, "circle", {
      cx: x.origin + (left + Math.floor(bit / 3)) * x.step,
      cy: y.origin + (top + (bit % 3)) * y.step,
      r: Math.min(x.step, y.step) * (occupied ? 0.31 : 0.15),
      class: occupied ? "candidate occupied" : "candidate",
    });
  }
}

function drawGrid({ points, grid, cells }, radius) {
  const rings = document.getElementById("ring-marks");
  const outlines = document.getElementById("cell-outlines");
  for (const point of points) {
    appendShape(rings, "circle", {
      cx: point.x,
      cy: point.y,
      r: radius * 1.33,
      "stroke-width": Math.min(2.4, radius * 0.35),
    });
  }

  const x = (site) => grid.x.origin + grid.x.step * site;
  const y = (site) => grid.y.origin + grid.y.step * site;
  const columns = Math.max(...cells.map((row) => row.length));
  const right = x((columns - 1) * PITCH_X + 1.6);
  const bottom = y((cells.length - 1) * PITCH_Y + 2.6);
  let axes = "";
  for (let column = 0; column < columns; column++) {
    for (const offset of [0, 1]) axes += `M${x(column * PITCH_X + offset)} ${y(-0.6)}V${bottom}`;
  }
  for (const [row, masks] of cells.entries()) {
    for (const offset of [0, 1, 2]) axes += `M${x(-0.6)} ${y(row * PITCH_Y + offset)}H${right}`;
    masks.forEach((mask, column) => drawCell(outlines, mask, column, row, grid));
  }
  appendShape(document.getElementById("grid-lines"), "path", { d: axes });
}

function drawLegend(text) {
  const legend = document.getElementById("legend");
  legend.textContent = text.replace(/\s+/g, " ").trim();
  legend.setAttribute("font-size", Math.min(72, 810 / Math.max(1, legend.textContent.length)));
  legend.removeAttribute("textLength");
  if (text && legend.getComputedTextLength() > 510) {
    legend.setAttribute("textLength", 510);
    legend.setAttribute("lengthAdjust", "spacingAndGlyphs");
  }
}

export function drawDiagram(page, result) {
  const radius = page.layout.step * 0.409;
  const sign = page.mode === "signs";
  drawLegend(sign && result ? result.text : "");
  drawDots(document.getElementById("shade"), page.dots, radius, "shadow", true);
  drawDots(document.getElementById("caps"), page.dots, radius, sign ? "metal" : "dome");

  for (const layer of document.querySelectorAll(".overlay > g")) layer.replaceChildren();
  if (!result) return;
  if (sign) drawCrop(result);
  else drawTiles(result.tiles, radius);
  drawGrid(result, radius);
}
