import { load, stringResult } from "./modules.js";

function dimensions(width, height, maxPixels = 52000000) {
  if (
    ![width, height].every((x) => Number.isInteger(x) && x > 0 && x <= 16384) ||
    width * height > maxPixels
  )
    throw new RangeError("Invalid image dimensions.");
}

function verifyTensor(values, length) {
  if (!(values instanceof Float32Array) || values.length !== length)
    throw new TypeError("Unexpected model output shape.");
}

function page(result) {
  return {
    ...result,
    text: result.lines.join("\n"),
    quarterTurns: result.quarterTurns ?? 0,
    orientationRetried: Boolean(result.orientationRetried),
  };
}

const busy = new WeakSet();

export async function readSigns({ width, height }, { urls, predict, onProgress = () => {} }) {
  dimensions(width, height);
  const m = await load("scene", urls);
  if (busy.has(m)) throw new Error("The sign reader is already running.");
  busy.add(m);
  try {
    let next = JSON.parse(stringResult(m, m.scene_begin(width, height)));
    while (next.model) {
      onProgress(next.progress);
      const values = await predict(next);
      verifyTensor(values, next.length);
      for (let i = 0; i < values.length; i++) {
        if (!Number.isFinite(values[i])) throw new Error("Invalid scene predictions.");
      }
      const p = m.allocate(values.byteLength);
      try {
        new Float32Array(m.memory.buffer, p, values.length).set(values);
        next = JSON.parse(stringResult(m, m.scene_step(p, values.length)));
      } finally {
        m.release(p);
      }
    }
    onProgress(1);
    return {
      ...next,
      width,
      height,
      lines: next.text ? next.text.split("\n") : [],
      dots: [],
      quarterTurns: 0,
      orientationRetried: false,
    };
  } finally {
    m.scene_end();
    busy.delete(m);
  }
}

// A DBResult owns a C string, allocated by Rust for sparse maps and by C++
// for the full page. Use its matching release function even on errors.
async function documentCall(input, urls, operation, configure) {
  const m = await load("document", urls);
  if (busy.has(m)) throw new Error("The document reader is already running.");
  busy.add(m);
  let p, text;
  try {
    p = m._malloc(input.byteLength + 8);
    if (!p) throw new RangeError("Insufficient memory to read this image.");
    const start = p + 8;
    const heap = input instanceof Float32Array ? m.HEAPF32 : m.HEAPU8;
    heap.set(input, start / heap.BYTES_PER_ELEMENT);
    const status = await configure(m, start, p);
    text = m.HEAPU32[(p + 4) >>> 2];
    if (m.failure) throw m.failure;
    if (!text) throw new Error("Empty document result.");
    const message = m.UTF8ToString(text);
    if (status !== 0) throw new Error(message);
    return page(JSON.parse(message));
  } finally {
    if (text) {
      if (operation === "maps") m._db_text_free(text);
      else m._db_printed_text_free(text);
    }
    if (p) m._free(p);
    m.infer = m.progress = m.failure = undefined;
    busy.delete(m);
  }
}

export function decodeDocument({
  maps,
  canonicalWidth,
  canonicalHeight,
  width,
  height,
  nativePitch,
  urls,
}) {
  dimensions(width, height);
  dimensions(canonicalWidth, canonicalHeight, 16777216);
  verifyTensor(maps, 9 * Math.ceil(canonicalWidth / 4) * Math.ceil(canonicalHeight / 4));
  return documentCall(maps, urls, "maps", (m, start, p) =>
    m._decodeMaps(
      start,
      maps.length,
      canonicalWidth,
      canonicalHeight,
      width,
      height,
      nativePitch,
      p,
    ),
  );
}

export function readDocument(
  { width, height, data },
  { urls, predict, onProgress = () => {}, side = 0, orientation = -1, fullSheet = false },
) {
  dimensions(width, height);
  if (
    !(data instanceof Uint8Array || data instanceof Uint8ClampedArray) ||
    data.length !== width * height * 4
  )
    throw new TypeError("Expected packed RGBA8 pixels.");
  if (
    ![0, 1, 2].includes(side) ||
    ![-1, 0, 1, 2, 3].includes(orientation) ||
    typeof predict !== "function"
  )
    throw new TypeError("Invalid document reader options.");
  return documentCall(data, urls, "page", (m, start, p) => {
    m.progress = (fraction) => {
      try {
        onProgress(fraction);
      } catch (error) {
        m.failure = error;
      }
    };
    m.infer = async (input, maps) => {
      try {
        if (m.failure) return 1;
        const dest = m.HEAPF32.subarray(maps >>> 2, (maps >>> 2) + 9 * 256 * 256);
        const values = await predict(m.HEAPU8.subarray(input, input + 1024 * 1024 * 3), dest);
        if (values !== dest) {
          verifyTensor(values, 9 * 256 * 256);
          dest.set(values);
        }
        return 0;
      } catch (error) {
        m.failure = error;
        return 1;
      }
    };
    return m.ccall(
      "readPage",
      "number",
      Array(7).fill("number"),
      [start, width, height, side, Number(fullSheet), orientation, p],
      { async: true },
    );
  });
}
