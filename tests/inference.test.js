import assert from "node:assert/strict";
import test from "node:test";
import { recognize } from "../site/app/inference/index.js";
import { documentTensor } from "../site/app/inference/tensor.js";
import { sceneTensor } from "../site/app/inference/scene.js";
import { cpuThreads, outputShape } from "../site/app/inference/models.js";

test("Document rejects unknown page sides before reading a photo", async () => {
  for (const side of ["both", "front", "auto", null, 1]) {
    await assert.rejects(recognize("document", null, { side }), /Invalid page side/);
  }
});

test("Document uses normalized planar RGB on a 1024 tile", () => {
  const size = 1024 ** 2;
  const source = new Uint8Array(size * 3);
  source.set([7, 13, 255], 3 * (size - 1));
  const data = documentTensor(source);
  assert.deepEqual(
    [data[size - 1], data[2 * size - 1], data[3 * size - 1]],
    [Math.fround(7 / 255), Math.fround(13 / 255), 1],
  );
  assert.throws(() => documentTensor(source.subarray(1)));
  assert.deepEqual(outputShape("printed", 1024, 1024), [1, 9, 256, 256]);
  assert.deepEqual(outputShape("stage1", 1280, 1280), [1, 5, 33600]);
  assert.throws(() => outputShape("stage1", 1024, 1024));
});

// Golden vectors from Debrailler iOS NaturalSceneImageTests.swift (MIT).
const raster = {
  width: 4,
  height: 3,
  data: Uint8Array.from({ length: 48 }, (_, i) =>
    i % 4 === 3 ? 255 : (i - Math.floor(i / 4)) * 7,
  ),
};
const crop = { x0: 1, y0: 1, x1: 4, y1: 3 };
function pixels(model, view, width, height, resizedWidth, resizedHeight, scale, box = crop) {
  const padX = Math.floor((width - resizedWidth) / 2);
  const padY = Math.floor((height - resizedHeight) / 2);
  const canvas = { width, height, resizedWidth, resizedHeight, padX, padY, scale };
  const image = sceneTensor(raster, { model, canvas, view, crop: box });
  return (x, y) =>
    [0, 1, 2].map((c) => Math.round(image[c * width * height + y * width + x] * 255));
}

test("Signs Stage 1 area and fixed-point linear interpolation match golden RGB", () => {
  const reduced = pixels("stage1", "orig", 2, 2, 2, 2, 0.5, { x0: 0, y0: 0, x1: 4, y1: 3 });
  assert.deepEqual(reduced(0, 0), [38, 46, 52]);
  assert.deepEqual(reduced(1, 1), [192, 200, 206]);
  const enlarged = pixels("stage1", "orig", 6, 6, 6, 4, 2);
  assert.deepEqual(enlarged(0, 0), [114, 114, 114]);
  assert.deepEqual(enlarged(0, 1), [105, 112, 119]);
  assert.deepEqual(enlarged(3, 3), [194, 201, 208]);
});

test("Signs view flips precede cubic resize, constant and replicated borders", () => {
  const factorized = pixels("factorized", "hflip", 640, 256, 18, 12, 6);
  assert.deepEqual(factorized(310, 122), [114, 114, 114]);
  assert.deepEqual(factorized(311, 122), [140, 147, 154]);
  assert.deepEqual(factorized(320, 128), [173, 180, 187]);
  const hybrid = pixels("hybrid", "vflip", 512, 160, 18, 12, 6);
  assert.deepEqual(hybrid(0, 0), [196, 203, 210]);
  assert.deepEqual(hybrid(511, 159), [140, 147, 154]);
});

test("Signs shares resize geometry across views without reusing crop pixels", () => {
  const width = 13,
    height = 11;
  const data = Uint8ClampedArray.from(
    { length: width * height * 4 },
    (_, i) => (i * 73 + 29) % 256,
  );
  const buffer = new Float32Array(20 * 16 * 3);
  for (const [model, sw, sh, w, h] of [
    ["hybrid", 9, 7, 5, 4], // area with partial source pixels
    ["factorized", 10, 8, 5, 4], // 2x reduction uses half-up rounding
    ["stage1", 5, 4, 12, 9], // linear
    ["factorized", 5, 4, 12, 9], // same dimensions, cubic
    ["hybrid", 7, 3, 5, 5], // area-linear
  ]) {
    const canvas = {
      width: 20,
      height: 16,
      resizedWidth: w,
      resizedHeight: h,
      padX: 2,
      padY: 3,
      scale: Math.min(w / sw, h / sh),
    };
    for (const x0 of [0, 3]) {
      const crop = { x0, y0: 1, x1: x0 + sw, y1: 1 + sh };
      for (const view of ["orig", "hflip", "vflip"]) {
        const flipped = data.slice();
        for (let y = 0; y < sh; y++) {
          for (let x = 0; x < sw; x++) {
            const sx = view === "hflip" ? sw - x - 1 : x;
            const sy = view === "vflip" ? sh - y - 1 : y;
            const src = 4 * ((sy + 1) * width + x0 + sx);
            flipped.set(data.subarray(src, src + 4), 4 * ((y + 1) * width + x0 + x));
          }
        }
        const expected = sceneTensor(
          { width, height, data: flipped },
          { model, canvas, crop, view: "orig" },
        );
        const actual = sceneTensor({ width, height, data }, { model, canvas, crop, view }, buffer);
        assert.equal(actual, buffer);
        // OpenCV INTER_LINEAR and INTER_CUBIC at (3, 3) in the same 12 x 9 resize.
        // Both tensors above share the coefficient cache, so check an independent pixel.
        if (w === 12 && x0 === 0 && view === "orig") {
          const index = (canvas.padY + 3) * canvas.width + canvas.padX + 3;
          const rgb = [0, 1, 2].map((c) =>
            Math.round(actual[c * canvas.width * canvas.height + index] * 255),
          );
          assert.deepEqual(rgb, model === "stage1" ? [229, 47, 119] : [244, 44, 117]);
        }
        assert.deepEqual(actual, expected);
      }
    }
  }
});

import { rasterSize, rectify } from "../site/app/inference/image.js";

test("Bound decoded pixels and reject unreasonable source dimensions", () => {
  assert.deepEqual(rasterSize(480, 257), { width: 480, height: 257 });
  for (const [w, h] of [
    [3024, 4032],
    [8000, 6000],
    [12000, 750],
  ]) {
    const { width, height } = rasterSize(w, h);
    assert.ok(width * height <= 6 * 1024 * 1024 && Math.max(width, height) <= 3072);
    assert.ok(Math.abs(width - (height * w) / h) <= Math.max(1, w / h));
  }
  for (const [w, h] of [
    [1, 17000],
    [0, 2],
    [8000, 8000],
  ])
    assert.throws(() => rasterSize(w, h));
});

test("Perspective correction validates winding and preserves the full frame", () => {
  const data = new Uint8ClampedArray(100 * 60 * 4);
  for (let y = 0; y < 60; y++)
    for (let x = 0; x < 100; x++) data.set([x, y, 0, 255], (y * 100 + x) * 4);
  const source = { data, width: 100, height: 60 };
  const frame = [
    { x: 0, y: 0 },
    { x: 1, y: 0 },
    { x: 1, y: 1 },
    { x: 0, y: 1 },
  ];
  assert.equal(rectify(source, frame), source);
  assert.throws(() => rectify(source, frame.toReversed()));
  const cropped = rectify(source, [
    { x: 0.2, y: 0.1 },
    { x: 0.8, y: 0.1 },
    { x: 0.9, y: 0.9 },
    { x: 0.1, y: 0.9 },
  ]);
  assert.deepEqual([...cropped.data.slice(0, 4)], [20, 6, 0, 255]);
  assert.deepEqual([...cropped.data.slice(-4)], [89, 53, 0, 255]);
  assert.ok(cropped.width * cropped.height <= 6000);
});

test("Reported memory and mobile safeguards limit CPU inference", () => {
  const desktop = {
    deviceMemory: 8,
    hardwareConcurrency: 16,
    platform: "Linux x86_64",
    userAgent: "Mozilla/5.0 (X11; Linux x86_64)",
  };
  assert.equal(cpuThreads(desktop, true), 4);
  assert.equal(cpuThreads({ ...desktop, hardwareConcurrency: 5 }, true), 2);
  assert.equal(cpuThreads(desktop, false), 1);
  for (const override of [
    { deviceMemory: undefined },
    { deviceMemory: 4 },
    { deviceMemory: null },
    { hardwareConcurrency: undefined },
    { userAgentData: { mobile: true } },
    { userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0)" },
    { userAgent: "Mozilla/5.0 (Linux; Android 15)" },
    {
      platform: "MacIntel",
      userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X)",
      maxTouchPoints: 5,
    },
  ])
    assert.equal(cpuThreads({ ...desktop, ...override }, true), 1);
});

test("Desktop Firefox with no RAM estimate gets a smaller, isolated CPU budget", () => {
  const firefox = {
    hardwareConcurrency: 16,
    platform: "Linux x86_64",
    maxTouchPoints: 0,
    userAgent: "Mozilla/5.0 (X11; Linux x86_64; rv:151.0) Gecko/20100101 Firefox/151.0",
  };
  assert.equal(cpuThreads(firefox, true), 4);
  assert.equal(cpuThreads(firefox, false), 1);
  assert.equal(cpuThreads({ ...firefox, hardwareConcurrency: 8 }, true), 2);
  assert.equal(cpuThreads({ ...firefox, hardwareConcurrency: 12 }, true), 2);
  for (const [platform, os] of [
    ["Win32", "Windows NT 10.0; Win64; x64"],
    ["MacIntel", "Macintosh; Intel Mac OS X 10.15"],
  ]) {
    const userAgent = firefox.userAgent.replace("X11; Linux x86_64", os);
    assert.equal(cpuThreads({ ...firefox, platform, userAgent }, true), 4);
  }
  for (const override of [
    { deviceMemory: 4 },
    { deviceMemory: null },
    { deviceMemory: NaN },
    { hardwareConcurrency: 4 },
    { hardwareConcurrency: 7 },
    { hardwareConcurrency: 8.5 },
    { maxTouchPoints: 1 },
    { maxTouchPoints: undefined },
    { platform: "Linux armv8l" },
    { platform: undefined },
    { userAgentData: { mobile: true } },
    { userAgent: "Mozilla/5.0 (Android 15; Tablet; rv:151.0) Gecko/151.0 Firefox/151.0" },
    { userAgent: "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/149.0 Safari/537.36" },
    { platform: "MacIntel", userAgent: "Mozilla/5.0 (Macintosh) AppleWebKit/605.1 Safari/605.1" },
    { platform: "MacIntel", maxTouchPoints: 5, userAgent: "Mozilla/5.0 (Macintosh) FxiOS/151.0" },
  ])
    assert.equal(cpuThreads({ ...firefox, ...override }, true), 1);
});

test("Only a large reported CPU and memory budget lifts the four-thread cap", () => {
  const roomy = { deviceMemory: 16, hardwareConcurrency: 16 };
  assert.equal(cpuThreads(roomy, true), 8);
  assert.equal(cpuThreads({ ...roomy, hardwareConcurrency: 64 }, true), 8);
  assert.equal(cpuThreads({ ...roomy, hardwareConcurrency: 12 }, true), 4);
  assert.equal(cpuThreads({ ...roomy, deviceMemory: 8 }, true), 4);
  assert.equal(cpuThreads({ ...roomy, userAgent: "Android 15" }, true), 1);
  assert.equal(cpuThreads(roomy, false), 1);
});
