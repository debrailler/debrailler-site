# Local browser inference

Use the app through `site/app/reader.js`. Pass a concrete `language` code ID to `recognize`. The reader translates the entire transcript with that table. After showing the result, call `suggestCode(cells, language)` to get an optional alternate code. Only on explicit selection, call `translateResult(cells, language)` with the new code to retranslate the original cells without another model run. The lower-level `site/app/inference/index.js` API has no UI dependencies.

```js
import { recognize, dispose } from "./inference/index.js";

const { braille, backend, timings } = await recognize("document", photo, {
  urls: pack.urls,
  backend: "auto",
  onProgress: ({ phase, loaded, total }) => update(phase, loaded, total),
  signal,
  rotation: 0,
  side: "unknown",
  corners: null,
});
await dispose();
```

- The reader is `document` or `signs`. A photo is a local File, Blob or bounded ImageData. Rotation is clockwise in 90-degree increments after EXIF. Optional reviewed corners are normalized `{x,y}` points in clockwise order from top left in this rotated frame. A missing outline keeps the entire frame. Framing a single sheet can matter when a second page is visible.
- Document accepts `side: "unknown"`, `"single"` or `"double"`. These pass the corresponding native page type to the decoder on both backends. Signs always uses `"unknown"`. The returned `quarterTurns` and `orientationRetried` report the decoder’s orientation decision after any user rotation.
- `init(options)` optionally sets defaults. The first read starts the worker. `dispose()` cancels any current read and resets the defaults. The worker emits raw multiline Braille, backend, cell count, raster dimensions and local timings. Timings split image preparation, model read and integrity checks, session creation, and inference across all calls. No photo, result, input tensor, hardware identifier or timing is sent anywhere.
- The worker accepts only same-origin asset URLs from the pack, with an additional pinned SHA-256 integrity check for each model. The default `auto` mode uses WebGPU only when the hardware adapter and GPU assets are available. A new install selects ORT Web’s JSPI entry and matching pair after a worker suspension test, or the WebGPU entry and Asyncify pair on hardware without JSPI. It runs a small GPU-only operator before committing the selection. The reader reopens the installed plan on every scan. CPU uses the separate `/wasm` entry and plain SIMD pair. Neither path uses a CDN or ORT's proxy worker.
- CPU is single-threaded on ordinary origins. On a cross-origin isolated page with shared memory, the CPU path uses at most half the reported cores, capped at four. The thread pool requires a desktop reporting more than 4 GiB. Unknown memory, phones and tablets including iPadOS desktop mode stay on one thread. A failed accelerated attempt terminates before a fresh single-thread WASM retry. Serve COOP and COEP on the app and preserve COEP when serving worker scripts from caches.
- One-thread Signs runs the detector in a child worker. Only the current tensor is transferred. The parent waits for detector release and terminates the child before loading the region reader. If startup is blocked, the same sequential detector runs in the parent. GPU and desktop pool lifetimes are unchanged.
- Each original model remains a single file. After the model fetch passes SRI, `graph.js` derives a small ONNX external-data descriptor from its protobuf field boundaries. It pins the descriptor length and SHA-256 independently. ONNX Runtime reads the initializer ranges directly from that original verified model during session creation. The worker drops both buffers after creation. See [runtime validation](pwa-runtime-validation.md) for the verification procedure and measured limits.
- An encoded input is limited to 32 MiB, 50 million source pixels and 16,000 pixels on either axis. Request a browser resize to at most 3072 pixels on the long edge and 6,291,456 pixels total before canvas readback. The browser's own image codec may still allocate a source-sized buffer. Rectification cannot increase the raster area. Only one scan and one model session are active at once. Release the session before fetching the next model. GPU and single-thread workers terminate immediately after each scan. To avoid a second shared heap during consecutive scans, a threaded CPU worker may stay idle for eight seconds after releasing the session and clearing the raster. It terminates on page hide, reader or pack change, failure, cancellation or disposal.
- Document uses Core's full native page pipeline via the decoder adapter, passing packed 1024² RGB8 tiles through normalized planar FP32 `rgb` and returning nine 256² `probabilities` planes. Signs uses the Swift scene decoder's crops and three views with quantized interpolation and per-arm padding. The region model supports 960 and 1280 square input, then the factorized and hybrid readers run in sequence. All three expose FP32 `predictions`.

## Model provenance and staging

Run `npm ci` before staging under `node_modules`. For a normal local build, point `DEBRAILLER_MODELS_DIR` at a verified directory with the four files below, then run `node tools/inference/build.mjs` before building the offline manifest. The default is `node_modules/.inference/models`. The output is `site/app/generated/inference/`. Do not commit generated models, decoder binaries, private photos or labels.

| File            |    Bytes | SHA-256                                                          |
| --------------- | -------: | ---------------------------------------------------------------- |
| printed.onnx    | 31639740 | 706056f5301763fa6a493074f62414b1112cd8e65b1023c945516cf137b03cd2 |
| stage1.onnx     | 40288197 | 8305b6dbc6b04e0a90037de679b3ef77d79691df5dd7de419cb25df1ebf237ab |
| factorized.onnx | 40295874 | 189fd1f2c75426f5a97eae68c2ca9d78fe221fd45a59c835b5e7a3fa05c2c955 |
| hybrid.onnx     | 31356790 | 0c626eb933cb4bcf0e9de631de4d3dadeaeb60552a2376ccb7959902a611effc |

For a fresh export, supply the existing local Core and Research Git repositories, a checkpoint root containing `data/clean-retrain`, and the verified Document ONNX file. The script reads frozen objects from Core `f67b567a60414d3c4077d3c14d0a7d609d023ea9` and Research `87110866eeae17c1b695a5e7afde35c691af2e12`. It checks checkpoint digests and approval receipts before loading weights. The Core ONNX is staged unchanged. The three Signs ONNX files are new local exports from the same checkpoints as the iOS Core ML receipts. The existing approvals cover Core and iOS. Public web distribution of the new artifacts requires separate review.

Tested with Python 3.13, Torch 2.15.0, timm 1.0.32, NumPy 2.5.4, ONNX 1.23.2, onnxscript 0.7.2, onnxruntime 1.32.0 and Pillow 13.0.0. Use the same export versions to reproduce file digests. The exporter uses TorchScript tracing for dynamic detector anchors at opset 18. It validates every output element on seeded inputs at each supported resolution against eager PyTorch and writes `validation.json` next to the files. A hash mismatch stops the build.

```sh
python tools/inference/export.py --core "$CORE" --research "$RESEARCH" \
  --checkpoints "$CHECKPOINT_ROOT" --document "$HYBRID_BRAILLE_ONNX" \
  --out node_modules/.inference/models
node tools/inference/build.mjs
```

## Parity checks

The reference script uses the synthetic embossed tile from Core's MIT test and creates a small PNG plus an EXIF-rotated JPEG. Provide a locally built Linux shared library exposing Core's printed reader C ABI and the matching document settings. The native callback records the first packed tile, NCHW input and complete output for comparison. No external dataset is needed.

```sh
node --test tests/inference.test.js
python tools/inference/reference.py --models "${DEBRAILLER_MODELS_DIR:-node_modules/.inference/models}" \
  --out node_modules/.inference/fixtures --native "$NATIVE_READER_SO" \
  --settings "$CORE/Sources/DebraillerInference/Resources/document-settings.json"
node tools/inference/parity.mjs
node tools/inference/parity.mjs --gpu
# With the companion decoder sources and generated decoder installed
node tools/inference/parity.mjs --e2e
node tools/inference/parity.mjs --e2e --isolated
node tools/inference/parity.mjs --e2e --gpu --repeat
node tools/inference/parity.mjs --gpu --isolated --recovery
```

The loopback-only browser harness uses Playwright Chromium. The GPU test targets this Linux setup with Chromium Vulkan flags. Use `VK_DRIVER_FILES` for another local Vulkan ICD. The GPU test fails if the engine falls back. Recovery deliberately breaks the GPU runtime URL and model checksum after checking cancellation. The optional Linux `--memory` flag samples peak RSS for the largest renderer and GPU processes every 100 ms. This includes browser overhead and shared pages and excludes device-local VRAM. It cannot establish an iPhone memory budget.

For an authorized local evaluation, `DEBRAILLER_PAGE_REFERENCE` can point at the existing JSON labels for the approved tabletop photo. The harness frames the upper sheet of `field-page.webp` and compares its eight lines after mapping Braille blanks to spaces. The file stays in the Node process. The test only reports counts. These fixture comparisons do not estimate general reader accuracy.

## Desktop measurements

These are local implementation checks on Manjaro Linux, Chromium 149, Ryzen 7 5800X3D, 32 GiB RAM and an RTX 5080. They do not predict phone performance. No physical iPhone or Safari measurement is available.

- The 38-tile site page took about 2.4–4.2 seconds with WebGPU, 26–31 seconds on four isolated CPU threads and 93–100 seconds on one CPU thread in separate runs. These include image preparation and local model loading. Browser startup, installation and translation are excluded.
- During five consecutive isolated CPU scans, peak sampled RSS of the largest renderer reached 1,106 MiB before reuse of the threaded worker. In a separate run with reuse, the second consecutive page peaked at 569 MiB, and switching readers still reached 1,007 MiB across these tests. GPU tests reached 747 MiB in a renderer. These sampled process figures are not hard limits. Load and garbage collection varied between runs.
- The upper-sheet crop matched all eight labeled lines with blank normalization on all three paths. The unframed image includes an extra sheet. One early GPU run returned a different total cell count on that frame. Later consecutive GPU runs matched each other. Do not treat the unframed image as an eight-line test.
