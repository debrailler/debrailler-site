// Private experiment. Input is already upright; coordinates are pixel centers
// relative to the preview's center until the final normalized output.
const radians = Math.PI / 180;
const clamp = (v) => Math.max(0, Math.min(1, v));
const nAngles = 180;
const radius = 1;
const maxLines = 32;
const maxPeaks = 96;

// Favor neutral paper over colored tabletops. Two separable box passes
// suppress fine dot shadows before voting for long edges.
function smooth({ width: w, height: h, data }, alloc) {
  const image = alloc(Float32Array, w * h);
  const tmp = alloc(Float32Array, w * h);
  for (let p = 0; p < w * h; ++p) {
    const i = p * 4;
    const r = data[i],
      g = data[i + 1],
      b = data[i + 2];
    image[p] = 0.25 * r + 0.6 * g + 0.15 * b - 0.5 * (Math.max(r, g, b) - Math.min(r, g, b));
  }
  for (let pass = 0; pass < 2; ++pass) {
    for (let y = 0; y < h; ++y) {
      const base = y * w;
      let sum = 0;
      for (let x = -radius; x <= radius; ++x) sum += image[base + Math.max(0, x)];
      for (let x = 0; x < w; ++x) {
        tmp[base + x] = sum / (2 * radius + 1);
        sum +=
          image[base + Math.min(w - 1, x + radius + 1)] - image[base + Math.max(0, x - radius)];
      }
    }
    for (let x = 0; x < w; ++x) {
      let sum = 0;
      for (let y = -radius; y <= radius; ++y) sum += tmp[x + w * Math.max(0, y)];
      for (let y = 0; y < h; ++y) {
        image[x + y * w] = sum / (2 * radius + 1);
        sum += tmp[x + w * Math.min(h - 1, y + radius + 1)] - tmp[x + w * Math.max(0, y - radius)];
      }
    }
  }
  return image;
}

// Gradient-directed Hough transform, one-degree bins and two-pixel rho.
// Only local maxima vote. Saturating weights let a faint straight boundary
// compete against much higher-contrast embossing and tabletop texture.
function peaks(image, w, h, alloc) {
  const half = Math.ceil(Math.hypot(w, h) / 4) + 2;
  const stride = 2 * half + 1;
  const votes = alloc(Uint32Array, stride * nAngles);
  const xs = alloc(Float32Array, nAngles),
    ys = alloc(Float32Array, nAngles);
  for (let a = 0; a < nAngles; ++a) {
    xs[a] = Math.cos(a * radians);
    ys[a] = Math.sin(a * radians);
  }
  let edges = 0;
  for (let y = 3; y < h - 3; ++y) {
    for (let x = 3, p = y * w + 3; x < w - 3; ++x, ++p) {
      const dx = image[p + 1] - image[p - 1],
        dy = image[p + w] - image[p - w];
      const mag = dx * dx + dy * dy;
      if (mag < 2.25) continue;
      const step = Math.abs(dx) >= Math.abs(dy) ? 1 : w;
      const a1 = image[p - step + 1] - image[p - step - 1],
        b1 = image[p - step + w] - image[p - step - w];
      const a2 = image[p + step + 1] - image[p + step - 1],
        b2 = image[p + step + w] - image[p + step - w];
      if (mag <= a1 * a1 + b1 * b1 || mag < a2 * a2 + b2 * b2) continue;
      ++edges;
      const angle = Math.round(Math.atan2(dy, dx) / radians) + 2 * nAngles;
      const wt = 1 + Math.min(4, Math.floor(Math.sqrt(mag) / 6));
      const u = (x + 0.5 - w / 2) / 2,
        v = (y + 0.5 - h / 2) / 2;
      for (let i = -10; i <= 10; ++i) {
        const a = (angle + i) % nAngles;
        votes[a * stride + half + Math.round(xs[a] * u + ys[a] * v)] += wt;
      }
    }
  }
  const threshold = Math.max(20, Math.min(w, h) * 0.11, (edges / stride) * 0.8);
  const result = [];
  for (let angle = 0; angle < nAngles; ++angle) {
    for (let bin = 1; bin < stride - 1; ++bin) {
      const i = angle * stride + bin;
      const n = votes[i];
      if (n < threshold || n <= votes[i - 1] || n < votes[i + 1]) continue;
      const before = angle ? i - stride : nAngles * stride - bin - 1;
      const after = angle < nAngles - 1 ? i + stride : stride - bin - 1;
      if (n < votes[before] || n <= votes[after]) continue;
      if (result.length === maxPeaks && n <= result[maxPeaks - 1].n) continue;
      const line = { nx: xs[angle], ny: ys[angle], d: (bin - half) * 2, n };
      let j = result.length;
      while (j > 0 && result[j - 1].n < n) --j;
      result.splice(j, 0, line);
      if (result.length > maxPeaks) result.pop();
    }
  }
  return result;
}

function similar(a, b) {
  const dot = a.nx * b.nx + a.ny * b.ny;
  return Math.abs(dot) > 0.998 && Math.abs(a.d - Math.sign(dot) * b.d) < 5;
}

// Refit the supporting ridge in line coordinates (t along the line, s
// normal to it). The second pass trims points that only grazed the first.
function refine(line, image, w, h) {
  const extent = Math.ceil(Math.hypot(w, h) / 2);
  let { nx, ny, d } = line;
  for (const band of [5, 3]) {
    let tSum = 0,
      sSum = 0,
      tt = 0,
      ts = 0;
    let weight = 0;
    for (let t = -extent; t <= extent; t += 2) {
      const x = w / 2 + d * nx - t * ny,
        y = h / 2 + d * ny + t * nx;
      if (x < -band || x > w + band || y < -band || y > h + band) continue;
      let peak = 1.35,
        bestS = 0;
      for (let s = -band; s <= band; ++s) {
        const ix = Math.floor(x + nx * s),
          iy = Math.floor(y + ny * s);
        if (ix < 2 || ix >= w - 2 || iy < 2 || iy >= h - 2) continue;
        const p = iy * w + ix;
        const dx = image[p + 1] - image[p - 1],
          dy = image[p + w] - image[p - w];
        const strength =
          (Math.abs(dx * nx + dy * ny) - Math.abs(dx * ny - dy * nx)) * (1 - 0.06 * Math.abs(s));
        if (strength > peak) {
          peak = strength;
          bestS = (ix + 0.5 - x) * nx + (iy + 0.5 - y) * ny;
        }
      }
      if (peak === 1.35) continue;
      const wt = Math.min(1, peak / 4);
      weight += wt;
      tSum += wt * t;
      sSum += wt * bestS;
      tt += wt * t * t;
      ts += wt * t * bestS;
    }
    if (weight < Math.min(w, h) * 0.05) return null;
    const den = tt - (tSum * tSum) / weight;
    if (den < weight * 100) return null;
    const m = (ts - (tSum * sSum) / weight) / den;
    const scale = Math.sqrt(1 + m * m);
    d = (d + (sSum - m * tSum) / weight) / scale;
    [nx, ny] = [(nx + m * ny) / scale, (ny - m * nx) / scale];
  }
  return { nx, ny, d };
}

function intersect(a, b) {
  const det = a.nx * b.ny - a.ny * b.nx;
  if (Math.abs(det) < 0.56) return null;
  return { x: (a.d * b.ny - a.ny * b.d) / det, y: (a.nx * b.d - a.d * b.nx) / det };
}

// Sample each line once, even in cluttered scenes with many possible
// page combinations. Each sample stores signed local edge strength and
// independent evidence of sustained contrast across the boundary.
const strideT = 3;
function profile(line, image, w, h, alloc) {
  const { nx, ny, d } = line;
  const half = Math.ceil(Math.hypot(w, h) / (2 * strideT)) + 1;
  const values = alloc(Float32Array, 2 * half + 1);
  const strong = alloc(Uint8Array, 2 * half + 1);
  for (let index = 0; index < values.length; ++index) {
    const t = (index - half) * strideT;
    const x = w / 2 + nx * d - ny * t,
      y = h / 2 + ny * d + nx * t;
    if (x < 0 || x > w || y < 0 || y > h) continue;
    let best = 0;
    for (let s = -2; s <= 2; ++s) {
      let gx = 0,
        gy = 0,
        n = 0;
      // Average along the tangent: dots break up, but a narrow paper
      // shadow often persists for many pixels even on other white sheets.
      for (let k = -3; k <= 3; ++k) {
        const ix = Math.floor(x + nx * s - ny * k),
          iy = Math.floor(y + ny * s + nx * k);
        if (ix < 1 || ix >= w - 1 || iy < 1 || iy >= h - 1) continue;
        const p = iy * w + ix;
        gx += image[p + 1] - image[p - 1];
        gy += image[p + w] - image[p - w];
        ++n;
      }
      if (n < 5) continue;
      const grad = gx * nx + gy * ny;
      const aligned = (Math.abs(grad) - Math.abs(gx * ny - gy * nx)) / n;
      if (aligned > Math.abs(best)) best = Math.sign(grad) * aligned;
    }
    values[index] = Math.sign(best) * clamp((Math.abs(best) - 0.65) / 1.85);
    if (Math.abs(best) < 4) continue;
    let difference = 0,
      n = 0;
    for (let k = -3; k <= 3; ++k) {
      const x0 = Math.floor(x - nx * 6 - ny * k),
        y0 = Math.floor(y - ny * 6 + nx * k);
      const x1 = Math.floor(x + nx * 6 - ny * k),
        y1 = Math.floor(y + ny * 6 + nx * k);
      if (Math.min(x0, x1, y0, y1) < 0 || Math.max(x0, x1) >= w || Math.max(y0, y1) >= h) continue;
      difference += image[y1 * w + x1] - image[y0 * w + x0];
      ++n;
    }
    if (n >= 5 && (Math.sign(best) * difference) / n > 12) strong[index] = 1;
  }
  return { half, values, strong };
}

function support(a, b, line) {
  const {
    nx,
    ny,
    samples: { half, values, strong },
  } = line;
  const from = (a.y * nx - a.x * ny) / strideT + half;
  const to = (b.y * nx - b.x * ny) / strideT + half;
  let sum = 0,
    head = 0,
    tail = 0,
    polarity = 0,
    steps = 0,
    left = 0,
    right = 0,
    near = 0,
    far = 0;
  const count = 40;
  for (let i = 0; i < count; ++i) {
    const j = Math.round(from + ((to - from) * (i + 0.5)) / count);
    const value = Math.abs(values[j]);
    sum += value;
    polarity += values[j];
    steps += strong[j];
    if (i < 12 && value > 0.45) ++near;
    if (i >= count - 12 && value > 0.45) ++far;
    if (i < 7) {
      head += value;
      left += strong[j];
    }
    if (i >= count - 7) {
      tail += value;
      right += strong[j];
    }
  }
  return {
    supported: Math.min(near, far) >= 2,
    strong: steps / count,
    strength: sum / count,
    head: head / 7,
    tail: tail / 7,
    left,
    right,
    polarity: (Math.sign(from - to) * polarity) / count,
  };
}

// Check the two incident lines again, independently of the Hough votes.
// Fit normal offsets against distance from the proposed intersection.
// A weak, curved or poorly constrained extension gives an unstable intercept.
function projectionError(a, b, gap, image, w, h) {
  const length = Math.hypot(a.x - b.x, a.y - b.y);
  const nx = (b.y - a.y) / length,
    ny = (a.x - b.x) / length;
  let n = 0,
    x = 0,
    y = 0,
    xy = 0,
    xx = 0,
    yy = 0;
  for (let i = 0; i < 32; i++) {
    const t = gap + ((1 - gap) * (i + 0.5)) / 32;
    const px = a.x + t * (b.x - a.x) + w / 2,
      py = a.y + t * (b.y - a.y) + h / 2;
    let strongest = 4,
      best = 0;
    for (let j = -4; j <= 4; j++) {
      const ix = Math.floor(px + nx * j),
        iy = Math.floor(py + ny * j);
      if (ix < 1 || ix >= w - 1 || iy < 1 || iy >= h - 1) continue;
      const p = iy * w + ix;
      const value = Math.abs(
        (image[p + 1] - image[p - 1]) * nx + (image[p + w] - image[p - w]) * ny,
      );
      if (value <= strongest) continue;
      strongest = value;
      best = (ix + 0.5 - px) * nx + (iy + 0.5 - py) * ny;
    }
    if (strongest <= 4) continue;
    n++;
    x += t;
    y += best;
    xy += t * best;
    xx += t * t;
    yy += best * best;
  }
  // Bound the projected offset by its magnitude plus twice the fitted
  // intercept standard error. Distances here are in preview pixels.
  const spread = n * xx - x * x;
  if (n < 20 || spread <= 0) return Infinity;
  const slope = (n * xy - x * y) / spread;
  const offset = (y - slope * x) / n;
  const variance = Math.max(0, yy - slope * xy - offset * y) / (n - 2);
  return Math.abs(offset) + 2 * Math.sqrt((variance * xx) / spread);
}

// Veto a trim through visible texture. The removed strip must look like
// an empty margin. Skip the outer paper edge and keep a guard inside the cut.
function clearMargin(fit, image, w, h) {
  const { points, inside, index, step } = fit;
  const j = (index - step + 4) % 4;
  let count = 0,
    texture = 0;
  const length = Math.hypot(points[index].x - points[j].x, points[index].y - points[j].y);
  for (let k = 9; k < length - 9; k += 2) {
    const p = along(points[index], points[j], k / length);
    const q = along(inside[index], inside[j], k / length);
    const width = Math.hypot(q.x - p.x, q.y - p.y);
    for (let r = 7; r < width + 4; r += 2) {
      const x = Math.floor(p.x + w / 2 + ((q.x - p.x) * r) / width);
      const y = Math.floor(p.y + h / 2 + ((q.y - p.y) * r) / width);
      if (x < 4 || x >= w - 4 || y < 4 || y >= h - 4) continue;
      const i = y * w + x;
      const val = Math.abs(
        image[i] - (image[i - 3] + image[i + 3] + image[i - 3 * w] + image[i + 3 * w]) / 4,
      );
      if (val > 8) return false;
      if (val > 4) texture++;
      count++;
    }
  }
  return count >= 32 && texture <= count * 0.005;
}

const along = (a, b, t) => ({ x: a.x + t * (b.x - a.x), y: a.y + t * (b.y - a.y) });
const triangle = (a, b, c) => Math.abs((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x));

// Cut a narrow strip in the plane of the paper. Move both ends of one
// boundary so the two pairs of page edges retain their vanishing points.
// Moving just the missing corner would shear the remaining Braille.
function inset(points, i, step, t) {
  const k = (j) => (i + step * j + 4) % 4;
  const [a, b, c, d] = [0, 1, 2, 3].map((j) => points[k(j)]);
  // Homogeneous weights of the four vertices are proportional to the
  // areas opposite each vertex. Reuse the same rectified horizontal
  // coordinate on the far edge, allowing for perspective foreshortening.
  const u = t * triangle(b, c, d) * triangle(a, b, d);
  const v = (1 - t) * triangle(a, c, d) * triangle(a, b, c);
  const s = u / (u + v);
  if (!Number.isFinite(s) || s > 0.09) return null;
  const result = points.slice();
  result[i] = along(a, b, t);
  result[k(3)] = along(d, c, s);
  return result;
}

// Infer one intersection only, never a missing side. Measure support up to
// the sensor boundary, without treating off-frame pixels as votes.
function fitCorner(points, index, segments, w, h, area) {
  const a = points[index];
  const axis = Math.abs(a.x) > w / 2 ? "x" : "y";
  const extent = axis === "x" ? w / 2 : h / 2;
  const gap = Math.abs(a[axis]) - extent;
  if (gap > 0.09 * Math.min(w, h) || area < 0.32) return null;
  const inFrame = points
    .filter((p) => p !== a)
    .every((p) => Math.abs(p.x) <= w / 2 - 4 && Math.abs(p.y) <= h / 2 - 4);
  if (!inFrame) return null;
  const toward = (step) => points[(index + step + 4) % 4];
  const span = (step) => Math.abs(toward(step)[axis] - a[axis]);
  const fraction = (step) => gap / span(step);
  const step = fraction(1) < fraction(-1) ? 1 : -1;
  // Retain at least 60% of each side for fitting. Only sacrifice a
  // narrow paper margin, leaving one pixel inside the sensor border.
  const t = (gap + 1) / span(step);
  if (t > 0.085 || fraction(-step) > 0.4) return null;
  const sides = [];
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4;
    const first = i === index ? along(a, points[j], fraction(1)) : points[i];
    const last = j === index ? along(a, points[i], fraction(-1)) : points[j];
    if (Math.hypot(first.x - last.x, first.y - last.y) < 0.35 * Math.min(w, h)) return null;
    const side = support(first, last, segments[i]);
    if (
      side.strength < 0.8 ||
      side.polarity < 0.7 ||
      side.strong < 0.6 ||
      Math.min(side.head, side.tail) < 0.55
    )
      return null;
    if (i !== index && (side.left < 3 || side.head < 0.6)) return null;
    if (j !== index && (side.right < 3 || side.tail < 0.6)) return null;
    sides.push(side);
  }
  const mean = (k) => sides.reduce((sum, side) => sum + side[k], 0) / 4;
  const score = (mean("strength") + mean("strong") + mean("polarity")) / 3;
  if (score < 0.85) return null;
  const inside = inset(points, index, step, t);
  if (!inside) return null;
  const normalized = ({ x, y }) => ({ x: x / w + 0.5, y: y / h + 0.5 });
  return {
    corners: inside.map(normalized),
    score,
    step,
    index,
    points,
    inside,
    gaps: [fraction(1), fraction(-1)],
  };
}

function candidate(A, B, C, D, w, h, fits) {
  const pts = [intersect(A, C), intersect(A, D), intersect(B, D), intersect(B, C)];
  let turn = 0,
    area = 0,
    angle = 0,
    minSide = Infinity,
    maxSide = 0;
  let outside;
  for (const p of pts) {
    if (!p) return null;
    if (Math.abs(p.x) > w / 2 || Math.abs(p.y) > h / 2) {
      if (!fits || outside || (Math.abs(p.x) > w / 2 && Math.abs(p.y) > h / 2)) return null;
      outside = p;
    }
  }
  for (let i = 0; i < 4; ++i) {
    const a = pts[i],
      b = pts[(i + 1) % 4],
      c = pts[(i + 2) % 4];
    const dx = b.x - a.x,
      dy = b.y - a.y;
    const cross = dx * (c.y - b.y) - dy * (c.x - b.x);
    if (cross * turn < 0 || cross === 0) return null;
    turn = cross;
    area += a.x * b.y - a.y * b.x;
    const len = Math.sqrt(dx * dx + dy * dy);
    minSide = Math.min(minSide, len);
    maxSide = Math.max(maxSide, len);
    angle += Math.abs(cross) / (len * Math.hypot(c.x - b.x, c.y - b.y));
  }
  area = Math.abs(area) / (2 * w * h);
  if (area < 0.145 || minSide < 0.23 * Math.min(w, h) || minSide < 0.32 * maxSide || angle < 3.28)
    return null;
  const segments = turn < 0 ? [B, D, A, C] : [A, D, B, C];
  if (turn < 0) pts.reverse();
  let start = 0;
  for (let i = 1; i < 4; i++) {
    if (pts[i].x + pts[i].y < pts[start].x + pts[start].y) start = i;
  }
  const points = pts.slice(start).concat(pts.slice(0, start));
  if (outside) {
    if (angle < 3.7 || minSide < 0.45 * maxSide) return null;
    const fit = fitCorner(
      points,
      points.indexOf(outside),
      segments.slice(start).concat(segments.slice(0, start)),
      w,
      h,
      area,
    );
    if (fit) fits.push(fit);
    return null;
  }
  const sides = [];
  let sum = 0,
    min = 1,
    polarity = 0;
  for (let i = 0; i < 4; i++) {
    const side = support(points[i], points[(i + 1) % 4], segments[(i + start) % 4]);
    if (side.strength < 0.2) return null;
    sum += side.strength;
    polarity += side.polarity;
    min = Math.min(min, side.strength);
    sides.push(side);
  }
  let uncertainCorner;
  let visible = 0,
    confirmed = 0,
    margin = Infinity;
  const corners = points.map(({ x, y }, i) => {
    if (Math.min(sides[i].left, sides[(i + 3) % 4].right) >= 3) confirmed++;
    if (Math.min(sides[i].head, sides[(i + 3) % 4].tail) >= 0.45) visible++;
    else uncertainCorner = i;
    margin = Math.min(margin, w / 2 - Math.abs(x), h / 2 - Math.abs(y));
    return { x: x / w + 0.5, y: y / h + 0.5 };
  });
  const strong = Math.min(...sides.map((s) => s.strong));
  const score =
    (0.27 * sum) / 4 +
    0.18 * min +
    0.2 * Math.sqrt(area) +
    (0.09 * angle) / 4 +
    (0.1 * visible) / 4 +
    (0.1 * Math.abs(polarity)) / 4 +
    0.06 * strong;
  return {
    corners,
    score,
    strong,
    confirmed,
    visible,
    uncertainCorner: visible === 3 ? uncertainCorner : undefined,
    supported: sides.every((s) => s.supported),
    margin,
    min,
    mean: sum / 4,
    polarity: Math.abs(polarity) / 4,
    area,
  };
}

function different(a, b) {
  return a.corners.some((p, i) => Math.hypot(p.x - b.corners[i].x, p.y - b.corners[i].y) > 0.07);
}

export function detect(input) {
  const started = performance.now();
  // Exact typed-array allocation count. Small JS objects and engine storage
  // are separate and are not included in scratchBytes.
  let scratchBytes = 0;
  const alloc = (type, n) => {
    const array = new type(n);
    scratchBytes += array.byteLength;
    return array;
  };
  const { width: w, height: h, data } = input ?? {};
  function finish(status, reason, best = null, extra = {}) {
    return {
      corners: best?.corners ?? null,
      score: best?.score ?? 0,
      accepted: status === "accepted",
      reason,
      status,
      computeMs: performance.now() - started,
      inputBytes: data?.byteLength ?? 0,
      scratchBytes,
      ...extra,
    };
  }
  if (
    ![w, h].every((v) => Number.isInteger(v) && v >= 64 && v <= 640) ||
    !(data instanceof Uint8ClampedArray) ||
    data.length !== w * h * 4
  )
    return finish("rejected", "invalid-preview");
  const image = smooth(input, alloc);
  const lines = [];
  for (const peak of peaks(image, w, h, alloc)) {
    if (lines.some((other) => similar(other, peak))) continue;
    const line = refine(peak, image, w, h);
    if (!line || lines.some((other) => similar(other, line))) continue;
    lines.push(line);
    if (lines.length === maxLines) break;
  }
  if (lines.length < 4) return finish("rejected", "too-few-edges");
  for (const line of lines) line.samples = profile(line, image, w, h, alloc);
  // Opposite sides are approximately parallel and separated. Intersect
  // two pairs. Rank closed pages separately from single-corner fits.
  const pairs = [];
  for (let i = 0; i < lines.length; i++)
    for (let j = i + 1; j < lines.length; j++) {
      const a = lines[i],
        b = lines[j];
      const dot = a.nx * b.nx + a.ny * b.ny;
      if (Math.abs(dot) < 0.81 || Math.abs(a.d - Math.sign(dot) * b.d) < 0.21 * Math.min(w, h))
        continue;
      pairs.push([a, b]);
    }
  const ranked = [],
    fits = [];
  for (let i = 0; i < pairs.length; ++i)
    for (let j = i + 1; j < pairs.length; ++j) {
      const [a, b] = pairs[i],
        [c, d] = pairs[j];
      if (Math.abs(a.nx * c.nx + a.ny * c.ny) > 0.76) continue;
      const page = candidate(a, b, c, d, w, h, ranked.length || fits.length >= 2 ? null : fits);
      if (!page) continue;
      if (ranked.length === 16 && ranked[15].score >= page.score) continue;
      let k = ranked.length;
      while (k > 0 && ranked[k - 1].score < page.score) --k;
      ranked.splice(k, 0, page);
      if (ranked.length > 16) ranked.pop();
    }
  // Keep the best proposal for analysis. Only the accepted branch permits
  // prefilling. Never infer a whole missing edge.
  const best = ranked[0];
  // An in-frame page always wins. Two plausible clipped outlines are
  // ambiguous. A unique fit can only be previewed after an explicit tap.
  if (!best && fits.length === 1) {
    const fit = fits[0];
    const { points, index, gaps } = fit;
    const a = points[index];
    if (
      projectionError(a, points[(index + 1) % 4], gaps[0], image, w, h) < 3 &&
      projectionError(a, points[(index + 3) % 4], gaps[1], image, w, h) < 3 &&
      clearMargin(fit, image, w, h)
    )
      return finish("review", "fitted-edge", fit, { uncertainCorner: index });
  }
  if (!best) return finish("rejected", "no-closed-page");
  const rival = ranked.find((other) => different(best, other));
  const gap = best.score - (rival?.score ?? 0);
  const metrics = {
    gap,
    edgeMin: best.min,
    edgeMean: best.mean,
    visible: best.visible,
    confirmed: best.confirmed,
    area: best.area,
    strong: best.strong,
    polarity: best.polarity,
  };
  if (best.margin < 3) return finish("rejected", "clipped", best, metrics);
  if (
    !best.supported ||
    best.min < 0.44 ||
    best.mean < 0.66 ||
    best.visible < 3 ||
    best.score < 0.68
  )
    return finish("rejected", "weak-evidence", best, metrics);
  if (gap < 0.045) return finish("review", "competing-pages", best, metrics);
  if (best.visible < 4)
    return finish("review", "inferred-corner", best, {
      ...metrics,
      uncertainCorner: best.uncertainCorner,
    });
  if (
    best.confirmed < 4 ||
    best.strong < 0.5 ||
    best.min < 0.68 ||
    best.score < 0.79 ||
    best.polarity < 0.5 ||
    best.margin < 7
  )
    return finish("review", "uncertain-boundary", best, metrics);
  return finish("accepted", "four-supported-sides", best, metrics);
}
