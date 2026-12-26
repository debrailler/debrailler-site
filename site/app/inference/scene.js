// Port of NaturalSceneImage.swift, Debrailler iOS 0ef5962 (MIT).
// The detector and both cell readers expect OpenCV-style uint8 interpolation.
const f = Math.fround;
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

function axis(source, destination, filter, flip, horizontal) {
  const ratio = source / destination;
  const taps = [];
  const offsets = [0];
  const append = (i, w) => {
    const clipped = clamp(i, source - 1);
    taps.push({ index: flip ? source - 1 - clipped : clipped, weight: f(w) });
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
    offsets.push(taps.length);
  }
  return { offsets, taps };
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
  const xt = axis(sw, w, filter, view === "hflip", true);
  const yt = axis(sh, h, filter, view === "vflip", false);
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
    row.fill(0);
    const begin = ((y0 + sy) * raster.width + x0) * 4;
    for (let x = 0; x < w; x++) {
      for (let i = xt.offsets[x]; i < xt.offsets[x + 1]; i++) {
        const { index, weight } = xt.taps[i];
        const src = begin + index * 4;
        for (let c = 0; c < 3; c++) row[3 * x + c] += raster.data[src + c] * weight;
      }
    }
    return row;
  }

  for (let y = 0; y < h; y++) {
    sum.fill(0);
    const start = yt.offsets[y],
      stop = yt.offsets[y + 1];
    for (let i = start; i < stop; i++) {
      const { index, weight } = yt.taps[filter === "cubic" ? stop - 1 - (i - start) : i];
      const row = rowAt(index);
      for (let k = 0; k < sum.length; k++) {
        if (linear) sum[k] += (Math.floor(row[k] * 128) * (weight * 2048)) >> 16;
        else if (area && k < end) sum[k] += f(row[k] * weight);
        else sum[k] += row[k] * weight;
      }
    }
    for (let c = 0; c < 3; c++) {
      const dest = c * size + (y + padY) * width + padX;
      for (let x = 0; x < w; x++) {
        const value = sum[x * 3 + c];
        let pixel = even(value);
        if (linear) pixel = Math.floor((value + 2) / 4);
        else if (halve) pixel = Math.floor(value + 0.5);
        output[dest + x] = clamp(pixel, 255) / 255;
      }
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
