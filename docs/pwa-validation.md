# Web reader verification

These are local checks on Manjaro Linux x86-64, a Ryzen 7 5800X3D, 32 GiB of RAM and an RTX 5080. Use the results to reproduce this build and locate slow stages. They cover two [existing site photos](sources.md#photo-and-reading-credits) and do not estimate accuracy or latency on phones.

## Repeat the checks

Follow the [build instructions](../README.md#preview) first. Use Node 24, npm and the locked Playwright Chromium build. The integrated tests serve the checked output on a temporary loopback port. Each uses a clean browser profile and removes it afterward. The tests never send images to the preview server. Browser screenshots, video and traces are off by default.

```sh
npm run check
npm run test:decoder
(cd node_modules/.pwa-preview/app/generated/offline/packs/* && sha256sum --check SHA256SUMS)
npm run test:pwa
PWA_NO_ISOLATION=1 npm run test:pwa -- --grep 'installable reader'
PWA_STRESS=short npm run test:pwa -- --grep 'measure recognition'
```

To enable a paired native run, set `DEBRAILLER_RC2` to the directory containing the private Core RC2 archives and `DEBRAILLER_IOS` to the local iOS Git checkout. Use Python 3.11 or later with NumPy and OpenCV, plus a C/C++ toolchain and `pkg-config opencv5`. To exercise WebGPU, choose the actual hardware Vulkan ICD and a Chromium build with GPU support. The [Linux test launch flags](../tests/pwa/preview.js) only apply to the test process. Do not change everyday browser settings.

```sh
export DEBRAILLER_RC2=/absolute/path/to/verified/candidate
export DEBRAILLER_IOS="$HOME/projects/debrailler-ios"
export PWA_PYTHON=/absolute/path/to/python
npm run test:pwa -- reader.spec.js
PWA_NO_ISOLATION=1 npm run test:pwa -- --grep 'paired Linux Core'
VK_DRIVER_FILES=/usr/share/vulkan/icd.d/nvidia_icd.json PWA_GPU=1 PWA_STRESS=1 npm run test:pwa
```

`PWA_STRESS=1` runs three consecutive Document scans followed by 20 reader changes. `short` keeps the first three scans and switches to Signs and back. The harness counts creation and termination calls, waits for the browser to close all workers on disposal and checks that no pack downloads recur. Chromium can report the old worker's closure after reporting the new one. The harness records that peak independently. Nested WASM compute threads are separate from reader workers.

## Exact payload

The reviewed build started at site `e863e2faf80689c4b9c417de83ab12b63afb675f`. The [inference record](pwa-inference.md#model-provenance-and-staging) pins the Core and Research revisions, four model hashes and export tools. The [decoder record](../tools/wasm/README.md#build) pins Core, iOS, Swift, OpenCV, Rust, Emscripten and Liblouis. The local Core `v0.2.0-rc.2` checksum list had SHA-256 `563482c851c2efb22aa93e84a1da997b7df5fafe42107b09f7e18d7356d08a0e`. The [native comparison](../tests/pwa/native.py) checks the source, Linux decoder and Document ONNX archives individually before compiling them in temporary storage.

Two successive builds with Node 24.14.1 and npm 11.11.0 produced the same identifiers. All 15 pack files and their manifest passed `sha256sum --check`.

| Item                                                                                                              | SHA-256                                                            |
| ----------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| App release                                                                                                       | `aa094945b926846158cd0b1dd68e4378e567acb99f0ce981407696bbab9a40d4` |
| Pack version                                                                                                      | `795a8e56b8ea1fcf6918e2aba289d2279289dfb70a970115b3cc26d47654e6c6` |
| Manifest file                                                                                                     | `e36f5ff938487f824656526cdf53c1319afd6c90866145d95d4e7e7de7f8448c` |
| Liblouis source kit                                                                                               | `a520fae9ae12ffb92d9da0b96607e8b8d646d3a5abc403f00c25832b80d3a073` |
| Decoder notices                                                                                                   | `795f6c47ab256f7db66740e6711bc6cedab8aacff9aae6bf99ef6e0d914577fd` |
| [ORT Web 1.31.1 third-party notices](https://github.com/microsoft/onnxruntime/blob/v1.31.1/ThirdPartyNotices.txt) | `143764b952fdb1a7c69ce653bfba74a7744d6a8a573bfb73e235fba356c83de3` |

The 45 files listed in the shell index totaled 3,532,408 bytes, including notices, the source kit and the versioned manifest. The table gives uncompressed pack bytes in addition to that shell. Transfer sizes depend on the host. The UI rounds up to whole decimal MB and subtracts verified assets already present.

| Installed readers               |  ONNX bytes | WASM including models | WebGPU including models and WASM fallback |
| ------------------------------- | ----------: | --------------------: | ----------------------------------------: |
| Document                        |  31,639,740 |            59,693,768 |                                88,565,705 |
| Signs                           | 111,940,861 |           133,826,534 |                               162,698,471 |
| Both, shared files counted once | 143,580,601 |           171,634,629 |                               200,506,566 |

The release input is a private directory of four verified exports. The [static build](../tools/pwa/build.mjs) stages exactly one copy of each in `node_modules/.pwa-preview/app/generated/offline/packs/<version>/`. At runtime the app requests the matching same-origin `/app/generated/offline/packs/<version>/<file>` after **Download** or **Download & translate**. Document requests `printed.onnx`. Signs requests `stage1.onnx`, `factorized.onnx` and `hybrid.onnx`. In either installation order the shared runtime and decoder objects are reused. The [offline guide](offline.md) describes the 1 MiB block checks, atomic receipt, cancellation, retry, quota, version changes and eviction.

CPU requests only `ort.wasm.min.mjs` and the plain `ort-wasm-simd-threaded.mjs` and `.wasm` pair from ORT Web 1.31.1. GPU adds `ort.webgpu.min.mjs` and the matching Asyncify pair. The browser test checks the actual requested filenames. No CDN, general-purpose JSEP runtime, unversioned copies of the models or second reader downloads are required to scan one photo.

## Browser results

The development checks passed with 33 Node tests, 70 Chromium tests and six separate decoder tests. The integrated checks covered both CPU and WebGPU, including native parity, GPU recovery and a process restart without a server. A separate portable run covered the first Signs install and the paired Document comparison.

Chromium 149 reported no manifest or installability errors on loopback. The Linux WebGPU run used the NVIDIA Blackwell adapter with `isFallbackAdapter` false. The GPU test also supplied an invalid GPU module URL and verified that the GPU worker terminated before a single-threaded WASM worker opened and read the sign.

From the homepage, the tests opened the app, downloaded each pack, used the import picker and checked the raw cells as well as print. They stopped the server and closed Chromium, then relaunched it with the same profile offline. Both readers reproduced their online readings, the license and source links remained available, and removing Signs left Document ready. While scanning, the browser checks found no external requests, query strings, request bodies or non-GET traffic. The separate offline tests inject bad hashes, cancellation, quota failures, partial installs, eviction and failed upgrades.

- On the entire `field-page.webp`, the native and browser readers both saw an extra line on a sheet underneath. With the identical browser-decoded RGBA input, the 38-tile Linux Core and Liblouis Russian reference had **zero raw-cell edits and zero translated-text edits** against four-thread CPU, single-thread CPU and WebGPU. The reference used OpenCV DNN 5.0.0 and native OpenCV development files 5.1.0. The comparison includes spaces and line breaks.
- Raising both lower corners by 11 percentage points with the keyboard excluded the lower sheet. The offline result had eight lines including `алфавит`. The separate [screenshot framing](sources.md) also isolates that upper sheet.
- For `field-canberra.webp`, English uncontracted produced `⠍⠁⠞⠑` and `mate`. This checks an existing reading. A physical iOS reader did not run as part of this test.

## Interface update

The reader checks cover the two mobile-sized viewports and two desktop widths used to reproduce a brief jump on reader changes. Use the previous preview and a [separately staged update](release.md#check-a-local-update). Normal motion stays enabled. Trigger both a click and the keyboard's Right Arrow. The test records the actual text ranges, element bounds, computed colors, opacity and visibility on consecutive animation frames, plus the browser's layout-shift entries including those marked `hadRecentInput`. It compares persistent controls and excludes natural differences in photo and result height.

```sh
PWA_CANDIDATE=1 PWA_LAYOUT=1 npm run test:pwa -- layout.spec.js
PWA_CANDIDATE=1 PWA_UPDATE=1 npm run test:pwa -- upgrade.spec.js preferences.spec.js
```

Inspect the JSON files in `node_modules/.pwa-layout/<release>/`. Before the update, all 16 observed shifts followed recent input and would be omitted by a cumulative layout shift score. At 840 px, the heading and both labels moved vertically by 23.78 px. At 1280 px they moved 8.94 px. At 320 px the camera button moved 24.31 px. The change in label weight also moved the start of Document by 2.30 px and Signs by 1.38 px in the hardware Chromium run. After the update, the eight traces contained 361 animation frames with zero layout-shift entries. The header, heading, two tab labels and camera button moved 0 px on either axis in these traces. The test also recorded text weight, color and opacity. A separate filmstrip check covered the tab transition.

The original app release was `724a77dae723aee60a84ed22fef9a38aff0b6cf69be1a351b7c6d2f6572544ca` at `2a7af67bd9db4d9ce51c789ff690a9ff7f664e62`. The new shell reuses the entire original model pack. The update test installs both readers from the previous preview, lets the new worker activate after leaving the reader, stops the test server and relaunches Chromium offline. It checks that every changed shell file can be read, then reads both photos again with no additional model download. The preferences test starts from an empty profile, chooses Signs, dark appearance and reduced motion, downloads only Signs, then restarts offline. It checks the stored defaults, reads the museum sign, and checks that the two copy confirmations appear and clear independently. A test clipboard receives the results without touching the operator's clipboard. No photo or scan text belongs in preferences.

In a separate offline desktop check, the user-adjusted page outline survived a German interface change and browser Back. The eight-line Russian text and raw cells remained identical when switching the result view between German, Russian, simplified Chinese and English. The interface language and chosen Braille code are independent.

## Measured times

These samples are from the updated reader with concurrent CPU and GPU testing. They include local filesystem, cache and browser overhead. The UI timer starts on Translate with the pack already installed. Startup here measures the time from the reader navigation to observing a usable readiness message, excluding browser process launch. Cold offline means a fresh process with saved site data, no server and networking disabled.

| Chromium configuration | Online startup | Cold offline startup | Document online / offline | Signs online / offline | Offline adjusted page |
| ---------------------- | -------------: | -------------------: | ------------------------: | ---------------------: | --------------------: |
| Four-thread WASM       |         861 ms |                70 ms |           24.95 / 25.51 s |          2.22 / 2.11 s |               27.14 s |
| Hardware WebGPU        |         366 ms |               103 ms |             2.93 / 2.96 s |          2.41 / 2.47 s |                2.79 s |

After the update with both readers already installed, the offline WebGPU run started in 81 ms and took 2.07 s for Signs and 2.42 s for the adjusted page. The prior build used the identical model pack and inference pipeline. Its portable server without isolation took 92.03 s for an online Document read with one CPU thread in the paired native test. No physical phone ran this check.

The following samples came from the original instrumented recognition test, with Document installed first. Setup includes the local transfer, verification and cache writes. The hash column is a subset of setup. The remaining columns measure one scan after installation. ORT session and inference times sum all model calls. The total includes image preparation, decoding, translation and other worker costs. Localhost transfer timings say little about an internet connection.

| Reader and backend     |  Setup |   Hash | Cached model load | Session creation | ORT inference | Scan total |
| ---------------------- | -----: | -----: | ----------------: | ---------------: | ------------: | ---------: |
| Document, four threads | 321 ms |  59 ms |             82 ms |           228 ms |     24,818 ms |  25,980 ms |
| Signs, four threads    | 491 ms | 112 ms |            278 ms |           236 ms |      1,178 ms |   1,879 ms |
| Document, WebGPU       | 455 ms |  92 ms |             86 ms |           713 ms |        921 ms |   2,759 ms |
| Signs, WebGPU          | 527 ms | 120 ms |            289 ms |         1,197 ms |        375 ms |   2,177 ms |

## Memory and remaining checks

The Linux harness samples aggregate renderer RSS every 100 ms. Shared pages may count more than once and short peaks can be missed. These numbers exclude device-local GPU memory. Across 23 WebGPU scans, 23 reader workers started and closed. The sampled total rose from 237 MiB to a peak of 947 MiB, finishing at 362 MiB. The [inference measurements](pwa-inference.md#desktop-measurements) use the largest individual renderer instead.

Earlier 23-scan WebGPU runs peaked at 944 MiB and 932 MiB. A separate five-scan four-thread run peaked at 977 MiB. The three consecutive Document scans reused one worker, then changing readers twice created two more. All three workers closed after disposal. The browser reported two workers briefly during a switch. Instrumentation showed the app called terminate before constructing the replacement, with at most one unterminated reader worker at a time on both backends. These checks cover worker lifetimes. They cannot establish exactly when the browser reclaims every allocation.

Before release, check a physical phone for Home Screen installation, storage after a restart, offline camera capture, assistive technology, memory pressure and repeated full-resolution scans. Unknown memory and mobile devices use one CPU thread when running WASM. Expect this to take longer. The Simplified Chinese settings return Pinyin without the optional Hanzi dictionary. Language suggestions use a compact local vocabulary.

Keep this build private. The prior model receipts cover the named Core and iOS artifacts. A public web release still needs a decision on the exported model files, a license review and the [publication checks](release.md#before-publishing), including the privacy publisher and effective date.
