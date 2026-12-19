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
