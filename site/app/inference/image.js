// The RGBA raster, rectified page and model input must fit in one tab.
const maxEdge = 3072;
const maxArea = 6 * 1024 * 1024;
const invalid = () => new Error("Choose a smaller, readable image.");

export function rasterSize(w, h) {
  if (![w, h].every((n) => Number.isInteger(n) && n > 0 && n <= 16000) || w * h > 50000000)
    throw new Error("This photo is too large. Try a smaller copy.");
  const scale = Math.min(1, maxEdge / Math.max(w, h), Math.sqrt(maxArea / (w * h)));
  return { width: Math.max(1, Math.floor(w * scale)), height: Math.max(1, Math.floor(h * scale)) };
}

// The browser reports display dimensions after EXIF orientation, including
// HEIC where supported. Release this URL before allocating the model.
export async function inspect(image, signal) {
  if (!(image instanceof Blob)) {
    if (!(image instanceof ImageData) || image.width * image.height > maxArea) throw invalid();
    return rasterSize(image.width, image.height);
  }
  return withPhoto(image, signal);
}

export async function withPhoto(image, signal, read) {
  signal.throwIfAborted();
  if (
    !image.size ||
    image.size > 32 * 1024 * 1024 ||
    (image.type && !/^image\/(jpeg|png|webp|heic|heif|avif|bmp|gif|tiff)$/i.test(image.type))
  )
    throw new Error("Choose a photo under 32 MB, such as a JPEG or PNG.");
  const probe = new Image();
  probe.decoding = "async";
  const url = URL.createObjectURL(image);
  let cancel;
  try {
    await new Promise((resolve, reject) => {
      cancel = () => reject(signal.reason);
      signal.addEventListener("abort", cancel, { once: true });
      probe.onload = resolve;
      probe.onerror = () => reject(new Error("Couldn’t open this photo. Try a JPEG or PNG."));
      probe.src = url;
    });
    const size = rasterSize(probe.naturalWidth, probe.naturalHeight);
    return read ? await read(probe) : size;
  } finally {
    signal.removeEventListener("abort", cancel);
    probe.removeAttribute("src");
    URL.revokeObjectURL(url);
  }
}

export async function rasterize(image, size, rotation, corners) {
  if (![0, 90, 180, 270].includes(rotation)) throw new Error("Invalid rotation");
  const { width: w, height: h } = size;
  if (image instanceof ImageData && !rotation && image.width === w && image.height === h) {
    return rectify(image, corners);
  }
  const sideways = rotation % 180 !== 0;
  const canvas = new OffscreenCanvas(sideways ? h : w, sideways ? w : h);
  const ctx = canvas.getContext("2d", {
    willReadFrequently: true,
    alpha: false,
    colorSpace: "srgb",
  });
  if (!ctx) throw invalid();
  let bitmap;
  try {
    bitmap = await createImageBitmap(image, {
      imageOrientation: "from-image",
      resizeWidth: w,
      resizeHeight: h,
      resizeQuality: "high",
    });
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.translate(canvas.width / 2, canvas.height / 2);
    ctx.rotate((rotation * Math.PI) / 180);
    ctx.drawImage(bitmap, -w / 2, -h / 2, w, h);
    bitmap.close();
    return rectify(ctx.getImageData(0, 0, canvas.width, canvas.height), corners);
  } finally {
    bitmap?.close();
    canvas.width = canvas.height = 1;
  }
}

const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const unit = (n) => Number.isFinite(n) && n >= 0 && n <= 1;

// Inverse homography from the unit square into the user-reviewed upright photo.
// Match PageRectifier.swift's average edge lengths and source-area cap.
export function rectify(source, corners) {
  if (!corners) return source;
  const { width: w, height: h, data: pixels } = source;
  if (corners.length !== 4 || !corners.every(({ x, y }) => unit(x) && unit(y))) throw invalid();
  if (corners.every(({ x, y }, i) => x === Number(i === 1 || i === 2) && y === Number(i >= 2)))
    return source;
  const points = corners.map(({ x, y }) => ({ x: x * w, y: y * h }));
  const lengths = points.map((a, i) => {
    const b = points[(i + 1) % 4],
      c = points[(i + 2) % 4];
    const turn = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
    const edge = distance(a, b);
    if (edge < 8.25 || turn <= Math.max(edge, distance(b, c), distance(a, c))) {
      throw new Error("Keep all four corners apart and in order.");
    }
    return edge;
  });
  const tw = Math.round((lengths[0] + lengths[2]) / 2) + 1;
  const th = Math.round((lengths[1] + lengths[3]) / 2) + 1;
  const scale = Math.min(1, Math.sqrt((w * h) / (tw * th)), Math.max(w, h) / Math.max(tw, th));
  const width = Math.max(1, Math.floor(tw * scale)),
    height = Math.max(1, Math.floor(th * scale));
  const [a, b, c, d] = points;
  const dx = b.x - c.x,
    dy = b.y - c.y,
    ex = d.x - c.x,
    ey = d.y - c.y;
  const sx = a.x - b.x + c.x - d.x,
    sy = a.y - b.y + c.y - d.y;
  const determinant = dx * ey - dy * ex;
  const u = (sx * ey - sy * ex) / determinant,
    v = (dx * sy - dy * sx) / determinant;
  const ax = b.x * (1 + u) - a.x,
    bx = d.x * (1 + v) - a.x;
  const ay = b.y * (1 + u) - a.y,
    by = d.y * (1 + v) - a.y;
  const data = new Uint8ClampedArray(width * height * 4);
  const wMax = w - 1;
  const hMax = h - 1;
  const stride = 4 * w;
  for (let y = 0; y < height; y++) {
    const j = (y + 0.5) / height;
    const bxj = bx * j + a.x;
    const byj = by * j + a.y;
    const jv = j * v + 1;
    let target = 4 * y * width;
    for (let x = 0; x < width; x++) {
      const i = (x + 0.5) / width;
      const invDiv = 1 / (i * u + jv);
      let px = (ax * i + bxj) * invDiv - 0.5;
      let py = (ay * i + byj) * invDiv - 0.5;
      if (px < 0) px = 0;
      else if (px > wMax) px = wMax;
      if (py < 0) py = 0;
      else if (py > hMax) py = hMax;
      const left = px | 0;
      const top = py | 0;
      const xr = px - left;
      const yr = py - top;
      const iy = 1 - yr;
      const ix = 1 - xr;
      const w00 = iy * ix;
      const w01 = iy * xr;
      const w10 = yr * ix;
      const w11 = yr * xr;
      const p = 4 * (top * w + left);
      const q = left < wMax ? p + 4 : p;
      const down = top < hMax ? stride : 0;
      const pd = p + down;
      const qd = q + down;
      data[target] = w00 * pixels[p] + w01 * pixels[q] + w10 * pixels[pd] + w11 * pixels[qd];
      data[target + 1] =
        w00 * pixels[p + 1] + w01 * pixels[q + 1] + w10 * pixels[pd + 1] + w11 * pixels[qd + 1];
      data[target + 2] =
        w00 * pixels[p + 2] + w01 * pixels[q + 2] + w10 * pixels[pd + 2] + w11 * pixels[qd + 2];
      data[target + 3] = 255;
      target += 4;
    }
  }
  return { width, height, data };
}
