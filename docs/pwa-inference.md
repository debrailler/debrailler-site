# Reader models

## Model provenance and staging

Set `DEBRAILLER_MODELS_DIR` to a directory with the four FP32 files below. The default is `node_modules/.inference/models`. Run `node tools/inference/build.mjs` after `npm ci`, or use the [full build](../README.md#build). The builder verifies file sizes, SHA-256 digests and derived graph descriptors before packaging. Keep weights, checkpoints, photos and labels out of Git.

| File            |    Bytes | SHA-256                                                          |
| --------------- | -------: | ---------------------------------------------------------------- |
| printed.onnx    | 31639740 | 706056f5301763fa6a493074f62414b1112cd8e65b1023c945516cf137b03cd2 |
| stage1.onnx     | 40288197 | 8305b6dbc6b04e0a90037de679b3ef77d79691df5dd7de419cb25df1ebf237ab |
| factorized.onnx | 40295874 | 189fd1f2c75426f5a97eae68c2ca9d78fe221fd45a59c835b5e7a3fa05c2c955 |
| hybrid.onnx     | 31356790 | 0c626eb933cb4bcf0e9de631de4d3dadeaeb60552a2376ccb7959902a611effc |

The same directory can supply verified `*.fp16.onnx` files. If any are missing or fail verification in both the input and staging directories, the builder runs [fp16.py](../tools/inference/fp16.py) in a fresh Python 3.13 environment using the [pinned requirements](../tools/inference/requirements.txt). The builder checks all eight [model pins](../site/app/inference/models.js) and [descriptor pins](../site/app/inference/graph.js) even on a warm build. To reproduce the conversion independently, choose a separate empty output directory.

```sh
uv run --no-project --isolated --python 3.13 --with-requirements tools/inference/requirements.txt \
  python tools/inference/fp16.py --src "$DEBRAILLER_MODELS_DIR" --out node_modules/.inference/derived
```

The converter preserves FP32 outputs. The half-precision Document model takes normalized NHWC input from the RGB8 compute shader. Signs uses FP32 inputs. In `stage1.fp16.onnx`, the four attention `GlobalAveragePool` operations cast their inputs to FP32 and return their results to FP16. This prevents overflow in the spatial reductions on WebGPU. The largest map has 320 × 320 entries per channel, more than the FP16 finite limit of 65,504. Both retain their original decoder interfaces. The FP16 models are optional for a reader installation.

## Export from checkpoints

For a fresh export, supply the existing local Core and Research Git repositories, a checkpoint root containing `data/clean-retrain`, and the verified Document ONNX file. The script reads frozen objects from Core `f67b567a60414d3c4077d3c14d0a7d609d023ea9` and Research `87110866eeae17c1b695a5e7afde35c691af2e12`. It checks checkpoint digests and approval receipts before loading weights. The Core ONNX is staged unchanged. The three Signs ONNX files are new local exports from the same checkpoints as the iOS Core ML receipts. The existing approvals cover Core and iOS. Public web distribution of the new artifacts requires separate review.

Tested with Python 3.13, Torch 2.15.0, timm 1.0.32, NumPy 2.5.4, ONNX 1.23.2, onnxscript 0.7.2, onnxruntime 1.32.0 and Pillow 13.0.0. Use the same export versions to reproduce file digests. The exporter uses TorchScript tracing for dynamic detector anchors at opset 18. It validates every output element on seeded inputs at each supported resolution against eager PyTorch and writes `validation.json` next to the files. A hash mismatch stops the build.

```sh
python tools/inference/export.py --core "$CORE" --research "$RESEARCH" \
  --checkpoints "$CHECKPOINT_ROOT" --document "$HYBRID_BRAILLE_ONNX" \
  --out node_modules/.inference/models
DEBRAILLER_MODELS_DIR=node_modules/.inference/models node tools/inference/build.mjs
```

## Running a scan

[reader.js](../site/app/reader.js) opens the installed pack, runs recognition and translates all cells with the selected code. Changing the code calls `translateResult` on those cells. [Decoder interfaces and native sources](../tools/wasm/README.md) describe the page and scene inputs.

- Installation verifies 1 MiB blocks before committing each object by SHA-256. A fresh reader gets a complete CPU installation first. A worker tests WebGPU, JSPI suspension and precision support. The reader uses one matching ONNX Runtime Web 1.31.1 GPU runtime, JSPI or Asyncify, alongside plain WASM.
- The worker checks model integrity on every load. It builds an ONNX external-data descriptor in memory, pointing into the same verified file. Release both buffers after session creation and recheck this lifetime on ORT upgrades. One scan owns one active model session at a time.
- A failed FP16 model load or session retries the whole scan on FP32 WebGPU, then on one WASM thread if necessary. Device loss goes to WASM. Each retry starts in a fresh worker. A missing required model needs explicit repair. The reader rechecks suspect files against their block hashes before discarding damaged objects. Scanning never downloads replacements.
- CPU scans require isolation and shared memory to run multiple threads. Desktops reporting more than 4 GiB use up to half their logical processors, capped at four threads or eight with at least 16 GiB and 16 logical processors. Desktop Firefox without a RAM estimate uses two threads from eight logical processors and four from 16, only on recognized non-touch desktops. Phones, tablets, other unknown-memory devices and low-memory devices stay on one. A retryable threaded failure switches the page to single-thread CPU until reload. Cancelling a scan does not trigger this downgrade. With a RAM estimate, the threaded worker can stay idle for eight seconds after clearing the raster and releasing its session. Without an estimate the worker terminates immediately after returning the result. Single-thread Signs releases its nested detector before the region reader starts. If the browser reports 4 GiB of RAM or less or omits the estimate, Signs starts Liblouis after inference to limit concurrent WASM allocations.
- Encoded input is limited to 32 MiB, 50 million pixels and 16,000 pixels per edge. Recognition uses at most 3,072 pixels on the long edge and 6,291,456 pixels total. Browser image codecs can allocate more. See [testing](pwa-validation.md) for native comparisons and memory checks.
