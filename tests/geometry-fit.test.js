import { test } from "node:test";
import assert from "node:assert/strict";
import { detect } from "../site/app/geometry/detector.js";

// Analytic projective camera. The lower left projects to (-loss, .8775).
// A constant u gives the true in-page trim, independently of the detector.
function sheet(loss, u0 = 0) {
  return [
    [u0, 0],
    [1, 0],
    [1, 1],
    [u0, 1],
  ].map(([u, v]) => {
    const z = 1 + 0.03 * u - 0.2 * v;
    return {
      x: (0.17 + 0.74 * u - (0.17 + 0.8 * loss) * v) / z,
      y: (0.06 + 0.055 * u + 0.642 * v) / z,
    };
  });
}

function rotate(points) {
  const result = points.map(({ x, y }) => ({ x: 1 - y, y: x }));
  result.unshift(result.pop());
  return result;
}

function preview(
  points,
  {
    sideways = false,
    stack = false,
    texture = false,
    dim = false,
    hide = false,
    contrast = 12,
  } = {},
) {
  const width = sideways ? 640 : 480,
    height = sideways ? 480 : 640;
  const data = new Uint8ClampedArray(4 * width * height);
  const second = stack ? sheet(0.01) : null;
  const inside = (x, y, q) =>
    q?.every(({ x: x0, y: y0 }, i) => {
      const next = q[(i + 1) % 4];
      return (next.x - x0) * (y - y0) > (next.y - y0) * (x - x0);
    });
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const u = (x + 0.5) / width,
        v = (y + 0.5) / height;
      const paper = inside(u, v, points);
      let value = 80;
      if (paper) value = dim ? 85 : 195;
      if (inside(u, v, second)) value = 248;
      if (hide && u > 0.74 && v < 0.29) value = 80;
      if (
        paper &&
        (texture || (u > 0.35 && u < 0.65 && v > 0.35 && v < 0.65)) &&
        x % 16 < 4 &&
        y % 21 < 5
      )
        value += (texture ? 36 : contrast) * (y % 21 < 2 ? -1 : 0.75);
      const p = 4 * (x + y * width);
      data[p] = data[p + 1] = data[p + 2] = value + 40 * (0.5 - v) + ((x * 7 + y * 29) % 9) - 4;
      data[p + 3] = 255;
    }
  return { width, height, data };
}

test("a short one-corner trim retains both vanishing directions in all rotations", () => {
  let worst = 0;
  for (const loss of [0.012, 0.025, 0.045, 0.065]) {
    let page = sheet(loss);
    // Solve x(u,1)=1/480, one preview pixel inside the frame.
    let expected = sheet(loss, (0.8 * (loss + 1 / 480)) / (0.74 - 0.03 / 480));
    for (let rotation = 0; rotation < 4; rotation++) {
      const input = preview(page, { sideways: rotation % 2 === 1 });
      const result = detect(input);
      assert.equal(result.status, "review");
      assert.equal(result.reason, "fitted-edge");
      assert.equal(result.uncertainCorner, (rotation + 3) % 4);
      assert.equal(result.accepted, false);
      for (const [i, p] of result.corners.entries()) {
        assert.ok(p.x > 0 && p.x < 1 && p.y > 0 && p.y < 1);
        const error = Math.hypot(
          (p.x - expected[i].x) * input.width,
          (p.y - expected[i].y) * input.height,
        );
        worst = Math.max(worst, error);
      }
      page = rotate(page);
      expected = rotate(expected);
    }
  }
  console.log("Worst fitted corner error in preview pixels", worst);
  assert.ok(worst < 3);
});

test("no new outline for a missing side, ambiguous sheet or occupied margin", () => {
  const page = sheet(0.05);
  for (const [name, points, options] of [
    ["outside two borders", [...page.slice(0, 3), { x: -0.03, y: 1.02 }]],
    ["two missing corners", [{ x: -0.03, y: 0.07 }, ...page.slice(1)]],
    ["long extrapolation", sheet(0.14)],
    ["occupied margin", page, { texture: true }],
    ["strong competing grid", page, { contrast: 36 }],
    ["stack", page, { stack: true }],
    ["hidden second corner", page, { hide: true }],
    ["low contrast", page, { dim: true }],
    ["no sheet", null],
  ]) {
    const result = detect(preview(points, options));
    assert.equal(result.accepted, false, name);
    assert.notEqual(result.reason, "fitted-edge", name);
  }
});

test("a small visible mark in the strip vetoes an otherwise stable fit", () => {
  const input = preview(sheet(0.05));
  assert.equal(detect(input).reason, "fitted-edge");
  // One mark in the paper margin, outside the proposed left boundary.
  for (let y = 165; y < 170; y++) {
    for (let x = 68; x < 72; x++) {
      const i = 4 * (y * input.width + x);
      input.data.fill(125, i, i + 3);
    }
  }
  assert.equal(detect(input).status, "rejected");
});
