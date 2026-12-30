// ONNX external data, reconstructed from the one SRI-verified ONNX object.
// Independent pins come from reparsing the four exports with ONNX 1.24 and
// resolving every initializer against the original byte ranges.
const pins = {
  stage1: [112067, "9eaeb7df37d3f987bed6f9fa8b54a6daac1cfa1df69eac717e18535753c59c00"],
  factorized: [111223, "c634a7d623349366aa74937126ddaa9fff5c8cb027df13561a6d4ee38c9c5a77"],
  hybrid: [55908, "7dac3a7e33dbf315abc4ab9bf314837efe24d8649a777271f6b752065c2f9016"],
  printed: [339085, "60432b3ecbf039414e55841d64a6ff023ab37c1bf9014ae42270faf269f65010"],
  "stage1.fp16": [181303, "c210c9eba160e789387e8b374c2bf0e1a60c056912d9a769f534803348686db0"],
  "factorized.fp16": [150990, "45591442671ef4d6c3a0b57012ac064f08b58aded71edf5294ae665ab4406849"],
  "hybrid.fp16": [70656, "f9b21a41948e6a12d3e35ff52691296b693f098e19c619012bee2d985fc37c53"],
  "printed.fp16": [127316, "95aa56a7ee018061645e1a5b4f01df5f7aa0601f16a6a15f02e323df2155cbb5"],
};

function check(valid) {
  if (!valid) throw new Error("Invalid reader graph");
}

function encode(n) {
  const bytes = [];
  while (n >= 128) {
    bytes.push(128 | (n & 127));
    n >>>= 7;
  }
  bytes.push(n);
  return bytes;
}

// Only walk the three containers we rewrite, leaving nodes and small constants
// byte-for-byte intact. Restrict lengths and tags to these sub-64 MiB exports.
function* fields(bytes, start, end) {
  let at = start;
  function integer() {
    let n = 0;
    for (let shift = 0; shift <= 28; shift += 7) {
      check(at < end);
      const v = bytes[at++];
      n += (v & 127) * 2 ** shift;
      if (v < 128) return n;
    }
    throw new Error("Invalid reader graph");
  }
  while (at < end) {
    const from = at;
    const tag = integer();
    check(tag >= 8 && tag <= 0xffffffff);
    const type = tag & 7;
    let data = at;
    if (type === 2) {
      const length = integer();
      data = at;
      at += length;
    } else if (type === 0) {
      for (let i = 0; ; i++) {
        check(i < 10 && at < end);
        if (bytes[at++] < 128) break;
      }
    } else if (type === 1 || type === 5) at += type === 1 ? 8 : 4;
    else throw new Error("Invalid reader graph");
    check(at <= end);
    yield { tag, from, data, end: at };
  }
}

const utf8 = new TextEncoder();
function entry(key, value) {
  const a = utf8.encode(key);
  const b = utf8.encode(String(value));
  const pair = [10, ...encode(a.length), ...a, 18, ...encode(b.length), ...b];
  return [106, ...encode(pair.length), ...pair]; // TensorProto.external_data
}

// Write into one bounded output, backfilling the two container lengths.
// Offsets are absolute positions in the actual data, never pattern matches.
export async function externalGraph(model, bytes) {
  check(
    Object.hasOwn(pins, model) &&
      bytes instanceof Uint8Array &&
      bytes.byteLength < 64 * 1024 * 1024,
  );
  const [size, expected] = pins[model];
  const graph = new Uint8Array(size + 8);
  let out = 0;
  const put = (part) => {
    check(out + part.length <= graph.length);
    graph.set(part, out);
    out += part.length;
  };
  function rewrite(start, end, depth) {
    const wanted = [58, 42, 74][depth]; // Model.graph, Graph.initializer, Tensor.raw_data
    let matched = 0;
    for (const f of fields(bytes, start, end)) {
      if (depth === 2) check(f.tag !== 106 && f.tag !== 112);
      if (f.tag !== wanted) {
        put(bytes.subarray(f.from, f.end));
        continue;
      }
      matched++;
      if (depth === 2) {
        const length = f.end - f.data;
        check(matched === 1 && length > 0 && f.data <= bytes.length - length);
        if (length < 256) put(bytes.subarray(f.from, f.end));
        else {
          put(entry("location", model + ".onnx"));
          put(entry("offset", f.data));
          put(entry("length", length));
          put([112, 1]); // TensorProto.data_location = EXTERNAL
        }
      } else {
        put([f.tag, 0, 0, 0, 0]);
        const body = out;
        rewrite(f.data, f.end, depth + 1);
        const length = encode(out - body);
        graph.copyWithin(body - 4 + length.length, body, out);
        graph.set(length, body - 4);
        out -= 4 - length.length;
      }
    }
    if (depth === 0) check(matched === 1);
  }
  rewrite(0, bytes.length, 0);
  check(out === size);
  const descriptor = graph.subarray(0, size);
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", descriptor));
  check(Array.from(hash, (n) => n.toString(16).padStart(2, "0")).join("") === expected);
  return descriptor;
}
