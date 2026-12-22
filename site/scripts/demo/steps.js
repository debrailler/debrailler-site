// A step ID is also the CSS data-stage value for the scene.
const output = { id: "output", label: "Output", caption: "Turn the cells into text." };

export const readers = {
  document: {
    name: "Document",
    steps: [
      { id: "orient", label: "Orient", caption: "Straighten the page.", durationMs: 1850 },
      {
        id: "heatmap",
        label: "Heatmap",
        caption: "Find likely dots in each tile.",
        durationMs: 1900,
      },
      { id: "fit-grid", label: "Fit grid", caption: "Align the dots in rows.", durationMs: 1950 },
      { id: "decode", label: "Decode", caption: "Read each six-dot cell.", durationMs: 2100 },
      output,
    ],
  },
  signs: {
    name: "Signs",
    steps: [
      { id: "scene", label: "Scene", caption: "Frame the whole sign.", durationMs: 1850 },
      { id: "locate", label: "Locate", caption: "Locate the Braille.", durationMs: 1900 },
      { id: "crop", label: "Crop", caption: "Isolate the raised dots.", durationMs: 1950 },
      { id: "cells", label: "Cells", caption: "Combine two cell readings.", durationMs: 2100 },
      output,
    ],
  },
};

// Describe the same measurements and layout used by the SVG and WebGL views.
export function describeStep(step, result) {
  const count = (n, term) => `${n} ${term}${n === 1 ? "" : "s"}`;
  const dots = count(result.points.length, "dot");
  const rows = count(result.cells.length, "row");
  const layout = `${count(result.cells.flat().length, "cell")} in ${rows}`;
  switch (step.id) {
    case "orient":
      return `An embossed sheet with ${layout} straightens.`;
    case "scene":
      return `A wall plaque shows “${result.text}” above ${layout}.`;
    case "heatmap":
      return `The heatmap highlights ${dots} across ${result.tiles.length} tiles.`;
    case "locate":
      return "A box surrounds the Braille below the printed label.";
    case "crop":
      return "The view zooms in on the dots and excludes the printed label.";
    case "fit-grid":
      return `Grid lines align ${layout}.`;
    case "decode":
    case "cells":
      return `${step.caption} The outlines group ${dots} into ${layout}.`;
    case "output":
      return `Decoded text “${result.text}” from ${layout}. Choose View Braille for dot positions.`;
  }
}
