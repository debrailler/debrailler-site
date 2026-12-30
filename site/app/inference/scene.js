// Port of NaturalSceneImage.swift, Debrailler iOS 0ef5962 (MIT).
// The detector and both cell readers expect OpenCV-style uint8 interpolation.
const f = Math.fround;
const normalized = Float32Array.from({ length: 256 }, (_, i) => i / 255);
const clamp = (x, hi) => Math.max(0, Math.min(x, hi));

function even(x) {
  const lo = Math.floor(x);
  return x - lo === 0.5 ? lo + (lo & 1) : Math.round(x);
}

function cubic(t) {
  const a = -0.75;
  const u = f(1 - t),
    v = f(1 + t);
  const left = f(-4 * a + v * f(8 * a + v * f(-5 * a + a * v)));
  const peak = (x) => f(1 + x * f(x * f(-(a + 3) + (a + 2) * x)));
  const middle = peak(t),
    right = peak(u);
  return [left, middle, right, f(f(f(1 - left) - middle) - right)];
}

// All three views, and often several consecutive windows, use the same
// coefficients. Retain one pair of axes, never the source pixels.
const axes = [];
function axis(source, destination, filter, horizontal) {
  const slot = horizontal ? 0 : 1;
  const last = axes[slot];
  if (last?.source === source && last.destination === destination && last.filter === filter)
    return last;
  const ratio = source / destination;
  // Area taps partition the source, with at most one extra tap per boundary.
  const length = filter === "area" ? source + destination : destination * 4;
  const indices = new Int32Array(length);
  const weights = new Float32Array(length);
  const offsets = new Int32Array(destination + 1);
  let count = 0;
  const append = (i, w) => {
    indices[count] = clamp(i, source - 1);
    weights[count++] = w;
  };
  for (let out = 0; out < destination; out++) {
    if (filter === "area") {
      const start = out * ratio,
        end = start + ratio;
      for (let i = Math.floor(start); i < Math.min(source, Math.ceil(end)); i++) {
        const overlap = Math.min(end, i + 1) - Math.max(start, i);
        if (overlap > 0.001) append(i, overlap / Math.min(ratio, source - start));
      }
    } else {
      const center = f((out + 0.5) * ratio - 0.5);
      let base = Math.floor(center),
        t = f(center - base);
      if (filter === "areaLinear") {
        base = Math.floor(out * ratio);
        const phase = f(out + 1 - (base + 1) / ratio);
        t = phase <= 0 ? 0 : phase - Math.floor(phase);
      }
      if (filter !== "cubic" && horizontal && (base < 0 || base >= source - 1)) {
        append(base, 1);
      } else {
        const weights = filter === "cubic" ? cubic(t) : [f(1 - t), t];
        for (let i = 0; i < weights.length; i++) {
          append(base + i - (filter === "cubic" ? 1 : 0), even(weights[i] * 2048) / 2048);
        }
      }
    }
    offsets[out + 1] = count;
  }
  axes[slot] = { source, destination, filter, offsets, indices, weights };
  return axes[slot];
}

// Keep four horizontal rows, enough for all bicubic taps. Write channels directly
// to the reusable model input buffer instead of materializing another full crop.
export function sceneTensor(raster, { model, canvas, crop, view }, buffer) {
  const { width, height, resizedWidth: w, resizedHeight: h, padX, padY, scale } = canvas;
  const { x0, y0, x1, y1 } = crop;
  const sw = x1 - x0,
    sh = y1 - y0;
  if (
    x0 < 0 ||
    y0 < 0 ||
    x1 > raster.width ||
    y1 > raster.height ||
    sw <= 0 ||
    sh <= 0 ||
    w <= 0 ||
    h <= 0 ||
    padX < 0 ||
    padY < 0 ||
    padX + w > width ||
    padY + h > height
  ) {
    throw new RangeError("Invalid sign crop");
  }
  let filter = model === "stage1" ? "linear" : "cubic";
  if (scale < 1) filter = w <= sw && h <= sh ? "area" : "areaLinear";
  const linear = filter === "linear" || filter === "areaLinear";
  const area = filter === "area";
  const halve = area && sw === 2 * w && sh === 2 * h;
  const xt = axis(sw, w, filter, true);
  const yt = axis(sh, h, filter, false);
  const step = view === "hflip" ? -4 : 4;
  const left = step < 0 ? x1 - 1 : x0;
  const pixels = new Uint8ClampedArray(3 * w);
  const keys = [-1, -1, -1, -1];
  const rows = keys.map(() => new Float32Array(w * 3));
  const sum = new Float32Array(w * 3);
  const end = Math.floor((3 * w - 1) / 4) * 4;
  const size = width * height;
  const output = buffer || new Float32Array(3 * size);
  if (output.length !== size * 3) throw new RangeError("Invalid sign input buffer");
  const replicate = model === "hybrid";
  if (!replicate) output.fill(114 / 255);

  function rowAt(sy) {
    const slot = sy % 4;
    const row = rows[slot];
    if (keys[slot] === sy) return row;
    keys[slot] = sy;
    const begin = ((y0 + sy) * raster.width + left) * 4;
    const data = raster.data;
    for (let x = 0; x < w; x++) {
      let red = 0,
        green = 0,
        blue = 0;
      const stop = xt.offsets[x + 1];
      for (let i = xt.offsets[x]; i < stop; i++) {
        const src = begin + xt.indices[i] * step;
        const weight = xt.weights[i];
        red = f(red + data[src] * weight);
        green = f(green + data[src + 1] * weight);
        blue = f(blue + data[src + 2] * weight);
      }
      row[x * 3] = red;
      row[x * 3 + 1] = green;
      row[x * 3 + 2] = blue;
    }
    return row;
  }

  for (let y = 0; y < h; y++) {
    sum.fill(0);
    const start = yt.offsets[y],
      stop = yt.offsets[y + 1];
    for (let i = start; i < stop; i++) {
      const tap = filter === "cubic" ? stop - 1 - (i - start) : i;
      const index = yt.indices[tap],
        weight = yt.weights[tap];
      const row = rowAt(view === "vflip" ? sh - 1 - index : index);
      if (linear) {
        for (let k = 0; k < sum.length; k++)
          sum[k] += (Math.floor(row[k] * 128) * (weight * 2048)) >> 16;
      } else {
        // The vectorized area filter rounds its products before addition.
        const split = area ? end : 0;
        for (let k = 0; k < split; k++) sum[k] += f(row[k] * weight);
        for (let k = split; k < sum.length; k++) sum[k] += row[k] * weight;
      }
    }
    // Uint8ClampedArray uses ties-to-even and saturates to the RGB8 range.
    if (linear) {
      for (let i = 0; i < sum.length; i++) pixels[i] = Math.floor((sum[i] + 2) / 4);
    } else if (halve) {
      for (let i = 0; i < sum.length; i++) pixels[i] = Math.floor(sum[i] + 0.5);
    } else pixels.set(sum);
    for (let c = 0; c < 3; c++) {
      const dest = c * size + (y + padY) * width + padX;
      for (let x = 0; x < w; x++) output[dest + x] = normalized[pixels[3 * x + c]];
      if (replicate) {
        output.fill(output[dest], dest - padX, dest);
        output.fill(output[dest + w - 1], dest + w, dest - padX + width);
      }
    }
  }
  if (replicate) {
    for (let c = 0; c < 3; c++) {
      const start = c * size + padY * width;
      const last = start + (h - 1) * width;
      for (let j = c * size; j < start; j += width) output.copyWithin(j, start, start + width);
      for (let j = last + width; j < (c + 1) * size; j += width)
        output.copyWithin(j, last, last + width);
    }
  }
  return output;
}
