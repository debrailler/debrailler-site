// Core braille-document::OnnxTileProvider supplies packed RGB8, not RGBA.
const inv255 = Float32Array.from({ length: 256 }, (_, i) => i / 255);

export function documentTensor(bytes, tensor = new Float32Array(3 * 1024 * 1024)) {
  const size = 1024 * 1024;
  if (bytes.length !== size * 3 || tensor.length !== size * 3) throw new RangeError("Invalid tile");
  const gOffset = size;
  const bOffset = size * 2;
  for (let i = 0, j = 0; i < size; i++, j += 3) {
    tensor[i] = inv255[bytes[j]];
    tensor[i + gOffset] = inv255[bytes[j + 1]];
    tensor[i + bOffset] = inv255[bytes[j + 2]];
  }
  return tensor;
}
