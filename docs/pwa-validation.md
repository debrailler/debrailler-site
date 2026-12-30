# Testing the reader

Run the [development checks](../README.md#checks) and [full build](../README.md#build) first. Use a clean browser profile for manual checks. The integration suite uses a temporary loopback origin and its own Chromium profile.

## Browser and model checks

```sh
(cd node_modules/.pwa-preview/app/generated/offline/packs/* && sha256sum --check SHA256SUMS)
uv run --no-project --isolated --python 3.13 --with-requirements tools/inference/requirements.txt \
  python tools/inference/verify_graphs.py
npm run test:decoder
npm run test:pwa
PWA_NO_ISOLATION=1 npm run test:pwa -- --grep 'installable reader'
VK_DRIVER_FILES=/usr/share/vulkan/icd.d/nvidia_icd.json PWA_GPU=1 npm run test:pwa
```

Choose the Vulkan ICD for your hardware. The [GPU harness](../tests/pwa/preview.js) excludes software adapters. The [graph audit](../tools/inference/verify_graphs.py) checks every external initializer range and uses ONNX to reconstruct all eight models. It also reproduces each FP16 export byte for byte and checks the casts around all four Signs detector pools. See [decoder verification](../tools/wasm/README.md#verification) for the native Swift and C++ comparisons and Liblouis relink test.

- Start at the homepage, install both readers, import the [example photos](sources.md#photo-and-reading-credits), then stop the server and reopen the same profile offline. Compare every raw cell and translated character. Canberra should read `⠍⠁⠞⠑` and `mate`. The Russian exercise has an extra sheet below it. Raising both lower corners by 11 percentage points isolates eight lines including `алфавит`.
- When upgrading from the previous FP16 Signs detector on the same GPU runtime, reopen the updated shell offline first. The reader should stay ready using FP32. Reconnect and use Settings → Signs → Update acceleration. Only `stage1.fp16.onnx` should download (20,312,032 bytes, displayed as 21 MB). Check that an interrupted update preserves the old receipt, then retry and confirm the new model and another offline scan. The Document reader and Signs cell models need no replacement.
- [Runtime tests](../tests/pwa/runtime.spec.js) inject faults in disposable profiles. Check cancellation, timeout, lost devices, corrupt models, session rejection and the order of worker termination. Only explicit repair may download a replacement. Forcing FP16 selection on a desktop tests recovery. Confirm successful FP16 inference separately on hardware with `shader-f16`.
- For the paired Document test, set `DEBRAILLER_RC2` to the verified Core RC2 archive directory, `DEBRAILLER_IOS` to its companion iOS clone and `PWA_PYTHON` to Python 3.11+ with NumPy and OpenCV. Install C/C++ compilers and development files for `pkg-config opencv5`. Run `npm run test:pwa -- reader.spec.js`, then repeat with `PWA_GPU=1`. The [reference](../tests/pwa/native.py) checks three archive hashes and uses the same browser-decoded pixels. Compare raw cells, Russian print, orientation and retry for all page types. The unmodified reference uses 38, 38 and 28 calls. The browser uses 17 in each case on this fixture.

## Tensor parity

With a native Core shared library exposing the printed reader C ABI, matching settings and Python with NumPy, Pillow and ONNX Runtime, generate the synthetic PNG, rotated JPEG and reference tensors. Compare FP32 inputs and outputs, then run the full readers. The optional `DEBRAILLER_PAGE_REFERENCE` points to authorized local labels for the upper sheet. Keep labels outside the served tree.

```sh
python tools/inference/reference.py --models "$DEBRAILLER_MODELS_DIR" \
  --out node_modules/.inference/fixtures --native "$NATIVE_READER_SO" \
  --settings "$DEBRAILLER_CORE/Sources/DebraillerInference/Resources/document-settings.json"
node tools/inference/parity.mjs --isolated
node tools/inference/parity.mjs --gpu --isolated
node tools/inference/parity.mjs --jspi --isolated
node tools/inference/parity.mjs --jspi --isolated --e2e --repeat
node tools/inference/parity.mjs --gpu --isolated --recovery
```

## Performance and memory

Run each backend separately on Linux. Add `PWA_GPU=1` for hardware WebGPU or `PWA_NO_ISOLATION=1` for single-thread CPU. Record browser version, hardware, precision, runtime, cold or warm state and photo dimensions.

```sh
PWA_FLOW=1 npm run test:pwa -- flow.spec.js
PWA_STRESS=1 npm run test:pwa -- performance.spec.js
PWA_LAYOUT=1 npm run test:pwa -- layout.spec.js
```

The [flow test](../tests/pwa/flow.spec.js) covers installation, reload, scan, clear and 9.5 seconds of idle time. Optional `PWA_FLOW_PAGE` adds a local full-resolution page with a known outline. `PWA_FLOW_FULL` and `PWA_FLOW_CROPPED` accept SHA-256 hashes of UTF-8 cells, a newline and the translation. Inspect `node_modules/.pwa-flow/` and `node_modules/.pwa-layout/`. Stress runs three Document scans and 20 reader switches. Set `PWA_STRESS=short` for two switches. Check that the previous worker terminates before its replacement and no workers remain after disposal.

The [Linux sampler](../tests/pwa/memory.py) targets 40 ms intervals for RSS and 250 ms for proportional set size (PSS), plus phase changes. Short peaks can be missed. RSS can double-count shared pages. Keep browser PSS, renderer RSS and GPU device allocation separate. Desktop figures cannot establish phone memory limits.

## Benchmark evidence

An on-device iOS PWA check reported Document about 11.5 s before optimization and 3.0 s warm afterward, and Signs 1.33 s. The [tile-pruning evaluation](../tools/wasm/printed-tiles.py) covered 32 private pages, 81 public pages and six negatives. In unknown-side mode, character error rate changed from 1.69% to 1.59% on the private set and 0.41% to 0.42% on the public set. Average calls fell from 25.7 to 17.0 and 35.0 to 16.8 respectively. Keep the timing and accuracy comparisons separate.

Earlier FP32 measurements used Chromium 149 on Linux, Ryzen 7 5800X3D, 32 GiB RAM and an RTX 5080. The comparison below predates pruning. With the same images before and after the runtime update, all 16 pairs matched in cells and print. Seconds sum Translate to result. Peaks cover installation through cleanup.

| Runtime            | Scans | Model calls per build | Peak renderer RSS, MiB | Peak Chromium PSS, MiB |     Total seconds |
| ------------------ | ----: | --------------------: | ---------------------: | ---------------------: | ----------------: |
| WebGPU             |     9 |                   621 |        1,003.8 → 738.7 |        1,188.4 → 915.7 |   25.479 → 21.212 |
| WASM, one thread   |     4 |                   172 |          754.1 → 650.4 |          865.7 → 742.8 | 104.917 → 105.086 |
| WASM, four threads |     3 |                    38 |        1,096.4 → 971.8 |      1,207.5 → 1,085.5 |   19.543 → 19.593 |

The GPU route used five sign reads and four page reads including a full 12 MP page and its crop. The CPU routes alternated signs and a clipped page. One earlier full-page GPU replay dropped a one-cell row and its newline. Forty later instrumented reads matched. Keep exact repeat comparisons enabled.

In a separate comparison across six scenes, all 31 scan pairs matched in cells and print over 2,771 model calls per build. On three original sign JPEGs and a 12 MP page, single-thread renderer RSS peaked at 778.1 → 684.6 MiB against a 700 MiB goal, while total time rose from 203.173 to 205.359 s. Four-thread reader switches reached 1,016.4 MiB. A separate GPU stress run on the smaller site images peaked at 635 MiB and closed all 23 workers.

Earlier six-tensor FP32 checks found maximum absolute probability differences of 0.00000504 on GPU and 0.00000817 on CPU, and box differences of 0.03086 and 0.03550. In a separate geometry check, the maximum normalized corner error was below 0.00426 on 32 synthetic sheets. These fixture results do not estimate accuracy on new photographs.

Repeat the JSPI tensor check across fresh browser sessions. On Linux with Chromium 149 and NVIDIA Blackwell, identical FP32 inputs intermittently exceeded the score or box tolerance, including on the original optimized reader and with graph capture disabled. Investigate these differences separately from end-to-end text matches.
