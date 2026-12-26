// Core braille-document::OnnxTileProvider supplies packed RGB8, not RGBA.
export function documentTensor(bytes, tensor = new Float32Array(3 * 1024 * 1024)) {
  const size = 1024 * 1024;
  if (bytes.length !== size * 3 || tensor.length !== size * 3) throw new RangeError("Invalid tile");
  for (let i = 0, j = 0; i < size; i++) {
    tensor[i] = bytes[j++] / 255;
    tensor[i + size] = bytes[j++] / 255;
    tensor[i + size * 2] = bytes[j++] / 255;
  }
  return tensor;
}
