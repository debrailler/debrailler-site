# Web reader verification

These are local checks on Manjaro Linux x86-64, a Ryzen 7 5800X3D, 32 GiB of RAM and an RTX 5080. Use the results to reproduce this build and locate slow stages. The repeatable checks use two [existing site photos](sources.md#photo-and-reading-credits). The memory test also used one approved high-resolution page in place. These examples cannot establish accuracy or latency on phones.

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

### Measuring the whole reader on Linux

Use the [flow test](../tests/pwa/flow.spec.js) to measure a clean visit starting on the homepage, installing both readers, ordinary and forced reloads, and the import, preview, translation, result and clear controls. The second part uses a fresh Chromium process with the same profile, networking disabled **and** the HTTP server stopped. It alternates Document and Signs, checks the repeated readings and samples for 9.5 seconds after the final clear, beyond the eight-second threaded-worker idle timeout. A dedicated test profile avoids accessing an existing browser.

```sh
PWA_FLOW=1 npm run test:pwa -- flow.spec.js
VK_DRIVER_FILES=/usr/share/vulkan/icd.d/nvidia_icd.json PWA_GPU=1 PWA_FLOW=1 npm run test:pwa -- flow.spec.js
```

Run each backend separately. Set `PWA_CANDIDATE=1` to use a staged build. For a pre-geometry build, run the same harness with `PWA_FLOW_BASELINE=1` and allow a minute for the old forced-reload timeout. The default run uses the two site photos. To additionally compare the full and confirmed outline on a known, clearly bounded page, set `PWA_FLOW_PAGE` to an approved local high-resolution English photograph with an accepted proposal. Keep the path and image private. The test keeps the original on the first scan and adjusts then restores one handle before applying the suggestion on the second. For exact local validation, `PWA_FLOW_FULL` and `PWA_FLOW_CROPPED` can hold SHA-256 digests of the corresponding reference cells, one newline, then the translated text, encoded as UTF-8. The trace contains sizes, events and counts. It excludes the photo, file path, cell content and translation. Inspect `node_modules/.pwa-flow/` after the run.

The [sampler](../tests/pwa/memory.py) reads Linux process counters for the dedicated browser processes reported by Chromium’s DevTools protocol. Each row records the sum of renderer RSS, the largest individual renderer RSS, GPU process RSS, all reported browser processes’ RSS and separate NVIDIA framebuffer use. It targets 40 ms intervals. RSS can count shared memory more than once. PSS apportions shared pages among processes and is sampled every 250 ms and at phase changes. Missing measurements show as null. Independent peaks need not occur at the same instant. A short peak may go unobserved.

For NVIDIA device 0, the sampler uses NVML, the driver library behind `nvidia-smi`. It keeps only the test browser’s graphics and compute PIDs and counts each PID once. This includes display and browser allocations. It cannot isolate a single neural network’s usage. The GPU process’s CPU memory is already included in all-process RSS. **Do not add RSS, PSS and GPU allocation figures.** The browser numbers exclude the server, Playwright runner, sampler and processes outside the browser’s reported list. Physical phone limits and iOS termination thresholds remain unknown.

The app accepts up to 32 MiB of encoded data, 50 million image pixels and a longest edge of 16,000 px. Without a scaled bitmap the preview fallback stops at 16 million pixels. Review uses a canvas up to 960 px on the long side. The detector accepts an oriented RGBA thumbnail up to 640 × 640 (1,638,400 bytes), with at most 3,657,520 bytes of typed-array scratch space. The worker also uses engine and JavaScript memory. Recognition caps its source raster at 3,072 px on the long side and 6,291,456 pixels. Image codecs may allocate larger temporary buffers while decoding.

## Exact payload

For the current release, pack, decoder source kit, installation sizes and memory measurements, see the [integrated runtime checks](pwa-runtime-validation.md#integrated-runtime-checks). The release table and browser results below document the earlier Asyncify build.

The reviewed build started at site `e863e2faf80689c4b9c417de83ab12b63afb675f`. The [inference record](pwa-inference.md#model-provenance-and-staging) pins the Core and Research revisions, four model hashes and export tools. The [decoder record](../tools/wasm/README.md#build) pins Core, iOS, Swift, OpenCV, Rust, Emscripten and Liblouis. The local Core `v0.2.0-rc.2` checksum list had SHA-256 `563482c851c2efb22aa93e84a1da997b7df5fafe42107b09f7e18d7356d08a0e`. The [native comparison](../tests/pwa/native.py) checks the source, Linux decoder and Document ONNX archives individually before compiling them in temporary storage.

Two successive builds with Node 24.14.1 and npm 11.11.0 produced the same identifiers. All 15 pack files and their manifest passed `sha256sum --check`.

| Item                                                                                                              | SHA-256                                                            |
| ----------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| App release                                                                                                       | `15296f5239f3c386aef10b805041e8625fa9c51c22e9389d484be1fe40719fa9` |
| Pack version                                                                                                      | `795a8e56b8ea1fcf6918e2aba289d2279289dfb70a970115b3cc26d47654e6c6` |
| Manifest file                                                                                                     | `e36f5ff938487f824656526cdf53c1319afd6c90866145d95d4e7e7de7f8448c` |
| Liblouis source kit                                                                                               | `11a9aad0f8a71d0ec3ebb3c1f6efb2582ce25e331daa9ae6b6c59d816a060d68` |
| Decoder notices                                                                                                   | `795f6c47ab256f7db66740e6711bc6cedab8aacff9aae6bf99ef6e0d914577fd` |
| [ORT Web 1.31.1 third-party notices](https://github.com/microsoft/onnxruntime/blob/v1.31.1/ThirdPartyNotices.txt) | `143764b952fdb1a7c69ce653bfba74a7744d6a8a573bfb73e235fba356c83de3` |

The 49 files listed in the shell index totaled 3,591,984 bytes, including notices, the source kit and the versioned manifest. The table gives uncompressed pack bytes in addition to that shell. Transfer sizes depend on the host. The UI rounds up to whole decimal MB and subtracts verified assets already present.

| Installed readers               |  ONNX bytes | WASM including models | WebGPU including models and WASM fallback |
| ------------------------------- | ----------: | --------------------: | ----------------------------------------: |
| Document                        |  31,639,740 |            59,693,768 |                                88,565,705 |
| Signs                           | 111,940,861 |           133,826,534 |                               162,698,471 |
| Both, shared files counted once | 143,580,601 |           171,634,629 |                               200,506,566 |

The release input is a private directory of four verified exports. The [static build](../tools/pwa/build.mjs) stages exactly one copy of each in `node_modules/.pwa-preview/app/generated/offline/packs/<version>/`. At runtime the app requests the matching same-origin `/app/generated/offline/packs/<version>/<file>` after **Download** or **Download & translate**. Document requests `printed.onnx`. Signs requests `stage1.onnx`, `factorized.onnx` and `hybrid.onnx`. In either installation order the shared runtime and decoder objects are reused. The [offline guide](offline.md) describes the 1 MiB block checks, atomic receipt, cancellation, retry, quota, version changes and eviction.

CPU requests only `ort.wasm.min.mjs` and the plain `ort-wasm-simd-threaded.mjs` and `.wasm` pair from ORT Web 1.31.1. The earlier GPU build added `ort.webgpu.min.mjs` and the matching Asyncify pair. New installations on compatible hardware use `ort.jspi.min.mjs` and its matching JSPI pair. The browser test checks the actual requested filenames. No CDN, general-purpose JSEP runtime, unversioned copies of the models or second reader downloads are required to scan one photo.

## Browser results

The development checks passed with 34 Node tests, 80 Chromium tests and nine separate decoder tests. The integrated checks covered both CPU and WebGPU, including native parity, GPU recovery and a process restart without a server. A separate portable run covered the first Signs install and the paired Document comparison.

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

The animated switch was compared with release `aa094945b926846158cd0b1dd68e4378e567acb99f0ce981407696bbab9a40d4` at `c6ba3b1bf7ae2151df58e42d1169fd501b411e69`. With normal motion, 96 of 362 frames showed the indicator moving. The labels and controls moved 0 px in both directions. The eight runs had zero reported shifts, including recent input. The reduced-motion run had no transition. We also checked the rendered frames and dragged the styled scrollbars with a mouse. The keyboard and touch tests scrolled Settings and the guide in English, Russian, German and Simplified Chinese. These used Chromium’s touch simulation. The guide remained available after a cold offline restart.

In the prior page-mode update, the model version and all 15 payload files, including the compiled decoder, stayed unchanged. The updated JavaScript and source archive went into the shell. Each decoder JavaScript module in the refreshed source archive matched its served counterpart byte for byte. The notices did not change.

The first integrated reader used release `724a77dae723aee60a84ed22fef9a38aff0b6cf69be1a351b7c6d2f6572544ca` at `2a7af67bd9db4d9ce51c789ff690a9ff7f664e62`. The current shell can reuse that entire original model pack. The update test installs both readers from the previous preview, lets the new worker activate after leaving the reader, stops the test server and relaunches Chromium offline. It checks that every changed shell file can be read, then reads both photos again with no additional model download. The preferences test starts from an empty profile, chooses Signs, dark appearance and reduced motion, downloads only Signs, then restarts offline. It checks the stored defaults, reads the museum sign, and checks that the two copy confirmations appear and clear independently. A test clipboard receives the results without touching the operator's clipboard. No photo or scan text belongs in preferences.

In a separate offline desktop check, the user-adjusted page outline survived a German interface change and browser Back. The eight-line Russian text and raw cells remained identical when switching the result view between German, Russian, simplified Chinese and English. The interface language and chosen Braille code are independent.

### Camera and corner adjustment

The [reader UI tests](../tests/browser/reader-ui.spec.js) use a canvas stream in Chromium without accessing a physical camera. They check permission cancellation, denial and retry, stream cleanup, keyboard focus and the native file picker fallback. The full-screen view keeps the entire feed visible and uses the visual viewport during pinch zoom. Tests cover 320 and 390 CSS pixels in both orientations, simulated safe areas, 200% text and 2× pinch zoom.

The 2.5× loupe samples the oriented preview into a temporary 180 × 180 canvas, cleared on dismissal. A synthetic JPEG encodes source coordinates in its red and green channels. The test checks a magnified pixel after EXIF orientation, an off-center drag, a manual quarter turn and fine adjustments. Check the real permission prompt, camera framing, VoiceOver and focus appearance separately on iOS.

### Page type and language selection

New Document scans default to **Single-sided** when no valid page type is saved. Earlier versions also stored **Not set** when other preferences changed. Those records are indistinguishable from an explicit **Not set**, so all three valid saved values are retained. The Settings option **Document page type** and the review selector **Page type** pass the same option to Core. `unknown`, `single` and `double` map to `DB_SIDE_UNKNOWN = 0`, `DB_SIDE_SINGLE = 1` and `DB_SIDE_DOUBLE = 2`. These match the pinned iOS recognizer. They affect how Core estimates dot spacing and separates dots from impressions on the back. Photograph each face of a double-sided sheet separately. Signs always uses unknown mode. Changing the default during a review leaves that scan intact.

The paired test uses the real page-type selector, records the Document worker’s side and call count and compares the full reading to native Linux Core on identical pixels. All three modes produced the same text on this exercise. Unknown and Single-sided each used 38 model calls. Double-sided used 28. The test checks orientation, retry, raw cells and Russian print independently. This photo alone cannot establish general double-sided accuracy.

The reader uses one code for the whole transcript, then checks for an alternate code locally. A saved code takes priority. New installations and old Auto preferences start with the browser’s language when supported, otherwise English (uncontracted). The pinned iOS app starts with Russian. As in iOS `PageTextView`, changing the code on a result leaves the saved default intact. Dismissal in the browser silences suggestions for the current scan.

The web reader uses the same twelve code choices and native Chinese decoder. Apple’s language recognizer and dictionaries are unavailable in the browser. Local vocabulary and common letter groups provide heuristic scores. A score of 0.85 does not mean an 85% probability. Each sample needs a score of at least 0.80 with a lead of at least 0.15 over any runner-up scoring 0.55 or more. Identical readings across grades retain the matching selection or favor the uncontracted grade. Competing translations can still prevent a suggestion.

The opening sample covers 80 characters after leading blanks. Suggestions for pages with at least 240 characters can also use nonoverlapping middle and final samples of up to 80 characters each. Only the opening sample is used in the decoder’s automatic mode. A weak opening can be rescued by two independently confident readings of the same code. A tied opening stays unresolved. Later samples exclude fragments at word boundaries and need at least 32 nonblank cells. A sample with unresolved cells cannot corroborate another reading.

English and French whole-word contractions can make random cells look like familiar words. On long pages these readings need support from another sample. If the opening has unresolved cells or fewer than 90% of its nonblank characters are letters, both later samples must corroborate it. The 32-cell and 90% checks are conservative heuristics for prose. Short signs, symbol-heavy text, mixed codes and ambiguous grades may get no hint. The decoder tests cover these decisions with synthetic passages. Recheck both correct suggestions and false positives on fresh pages before changing the thresholds.

The offline test starts from a saved German code, scans the Russian worksheet, accepts the Russian suggestion, manually chooses English, dismisses the suggestion and verifies the unchanged raw cells and saved preference. It checks one model request for that page, the four-cell sign with no suggestion, and both full translations of a mixed-language transcript. The guide and settings tests cover all four interface languages, keyboard scrolling and focus restoration.

## Document outlines and hard reloads

The geometry worker runs only on a Document preview. Signs bypasses it. A strong suggestion can fill the editor. An uncertain one appears dashed. The original stays selected until **Apply** or **Done**. Late suggestions cannot replace user edits. Cancelling, switching readers or starting a scan terminates a pending worker.

The default deadline for this background check now uses the existing two-second cap, including worker startup. A CPU-constrained WebKit replay took over one second even with all four sides strongly supported. The previous 650 ms deadline could discard those results. The [browser test](../tests/pwa/geometry-fit.spec.js) delays a real worker response on a generated sheet and checks both the preview and an edit made before the response arrives. This timing check cannot establish the cause of an individual phone failure.

### Navigation to usable status

Chromium’s hard reload bypassed the service worker on the network navigation. The old registration was active, but the page had no controller and the code waited 60 seconds for an activation that had already happened. The new version compares the current release index and asks the matching active worker to reclaim the tab. The app then checks the shell, saved receipt and required file metadata. A changed release still installs normally. A second tab on the old version can block activation. The hard-refreshed tab explains the wait and checks the cache again when the other tab closes.

The navigation measurements below use Chromium DevTools `Page.reload` with `ignoreCache: true` for Ctrl+Shift+R and `false` for an ordinary reload. The test confirms both the navigation response source and the controller state. Numbers are milliseconds from navigation to a DOM status change. First visit ends at the download size. All other columns end at offline readiness, except the two prior hard reloads, which ended in an error.

| Backend            | First visit | Normal | Hard before | Hard after, control / ready | Normal again | Cold offline |
| ------------------ | ----------: | -----: | ----------: | --------------------------: | -----------: | -----------: |
| WebGPU             |         244 |     57 |      60,045 |                     73 / 86 |           56 |           73 |
| WASM, four threads |         615 |     38 |      60,048 |                     53 / 65 |           41 |           63 |

An ordinary offline launch works with the server stopped. A forced offline navigation can fail in Chromium before the app runs. The same-tab online test read the sign directly after the forced reload without network pack transfers. The separate upgrade test moved from `8131421` to the new release during the forced navigation. In these runs, control and readiness took 1,170 and 1,181 ms on CPU and 2,707 and 2,716 ms on WebGPU. On the next forced reload, readiness took 60 and 70 ms respectively. The browser fetched the new shell. In each hard-refreshed tab both readers worked and all four ONNX responses (143,580,601 bytes) came from the worker, with no model transfer from the server. For comparison, a separate single-thread WASM test without isolation headers reached cached status in 64 ms. The sign took 5.60 seconds and the same page took 96.38 seconds with other tests running. These are desktop measurements.

### Full browser memory in MiB

These are single runs on Linux, one backend at a time. The initial value is the renderer total on a blank page in that process. The near-end value is the maximum of its final three samples. The last sample can differ when Chromium releases a large allocation. Online includes a homepage visit, both downloads, two ordinary reloads and one forced reload. Only the updated online path also scans the sign after control returns. The cold offline process then reads the site page, the sign, a 3,075,429-byte 3024 × 4032 photo, the sign again and the site page again. The updated offline path adds a second scan of the same high-resolution page after editing and confirming its outline. This extra scan and browser memory reuse affect peak comparisons. Differences between these runs cannot be attributed to the detector alone.

| Backend and process                  | Renderer start | Renderer peak | Near-end RSS | Largest renderer | Browser RSS peak | Browser PSS peak | NVIDIA peak |
| ------------------------------------ | -------------: | ------------: | -----------: | ---------------: | ---------------: | ---------------: | ----------: |
| WebGPU, previous offline             |            173 |           996 |          404 |              925 |             1764 |             1177 |         478 |
| WebGPU, updated online               |            172 |          1051 |          471 |              979 |             1818 |             1190 |         358 |
| WebGPU, updated offline              |            174 |          1011 |          416 |              939 |             1766 |             1168 |         478 |
| WASM, four threads, previous offline |             71 |          1359 |          621 |             1359 |             1772 |             1472 |          12 |
| WASM, four threads, updated online   |             70 |           760 |          759 |              760 |             1198 |              893 |          55 |
| WASM, four threads, updated offline  |             71 |          1451 |          628 |             1451 |             1868 |             1560 |          12 |

The offline runs checked that all reader workers closed. The last renderer totals were 409 MiB on WebGPU and 283 MiB on CPU, compared with 404 MiB and 273 MiB on the previous build. CPU memory fell from 628 to 283 MiB in the last 60 ms of observation. The end of the online trace follows a reload immediately, without the idle period. Browser RSS includes the GPU process’s host memory. The NVIDIA column is separate device memory. Even a CPU-only recognition run has a browser graphics process. Host RSS of the GPU process peaked at 415 MiB in the WebGPU runs and 274 MiB in the CPU runs. The median sampling interval was 40 ms. The longest observed interval on the updated version was 50 ms. PSS uses the slower interval described above. The two browser modes use different Chromium executables and renderer process counts.

### High-resolution page

The source photo would take 46.5 MiB as a single full-resolution RGBA buffer. Recognition received a 2172 × 2896 raster request. The detector used a 480 × 640 thumbnail (1,228,800 RGBA bytes) and reported 2,794,000 scratch bytes. The table uses the summed renderer RSS peak for each phase, in MiB. The time runs from Translate to a result. It excludes opening the photo and checking the proposed outline.

| Backend and selection             | Import and preview | Detection | Corner controls | Translate | Result | After clear | Seconds |
| --------------------------------- | -----------------: | --------: | --------------: | --------: | -----: | ----------: | ------: |
| WebGPU, previous full             |                453 |         — |               — |       996 |    436 |         404 |    2.63 |
| WebGPU, keep original             |                454 |       420 |             418 |       991 |    859 |         409 |    2.58 |
| WebGPU, apply outline             |                461 |       425 |             422 |       857 |    704 |         419 |    2.51 |
| WASM, four threads, previous full |                676 |         — |               — |      1127 |    721 |         700 |   18.87 |
| WASM, four threads, keep original |                670 |       649 |             649 |      1123 |    713 |         700 |   18.99 |
| WASM, four threads, apply outline |                755 |       722 |             721 |      1063 |    666 |         665 |   15.97 |

The local test compared raw cells and English uncontracted text against the corresponding full-image and accepted-outline readings from the earlier benchmark. Both matched exactly on both backends. It passed no crop on **Keep original**, passed corners only after confirmation, and recorded geometry termination before OCR. All monitored workers closed before the final idle sample. Ending RSS can include the browser’s reserved heaps and shared pages. This cannot establish that longer runs will always fit in memory.

The whole-process measurements include browser infrastructure. During Document installation the renderer total peaked at 390 MiB on WebGPU and 285 MiB on CPU. Installing Signs second reached 429 and 313 MiB respectively. The cached hard reload itself peaked at 414 and 320 MiB. On the subsequent cold offline restart, the ready screen reached 238 and 130 MiB. The first site-page read took 2.65 s on WebGPU and 24.16 s on CPU. The first sign took 2.11 s and 1.89 s respectively. Both repeated exactly after the high-resolution reads.

The largest renderer totals came from sign recognition, on the forced-reload tab for WebGPU and the repeated offline sign for CPU. Keeping the 12 MP original gave a recognition peak within 5 MiB of the previous scan on each backend, using rounded values. The detector itself took about 55–65 ms on this page. The worker’s full lifetime was 62–71 ms. The four geometry workers and six recognition workers each started and stopped once per offline test sequence, with no overlap. No geometry worker started on Signs. The new worker and UI added 31,942 uncompressed shell bytes. The model pack, decoder payload, source archive and notices stayed identical.

The four frozen geometry tests also passed against the final candidate modules. On 32 synthetic sheets, the maximum distance from an expected corner was below 0.00426 in normalized coordinates. Occlusion, a clipped page, dense patterns, an aborted worker and a timeout never silently selected an outline. These are synthetic checks. They do not establish accuracy on new photos.

At 320 px, the pending message occupied one line and the final outline warning wrapped to a second line in three languages, moving Translate down 21 px in the first draft. Reserving space for the localized message eliminated this movement across all four languages at 320, 390, 840 and 1280 px. The reader switch also passed its separate 375-frame check, with 96 frames of animation, zero movement of persistent controls and no layout-shift entries. Both themes at mobile and desktop widths passed the offline keyboard, manual-edit and automated accessibility checks for each language.

## Earlier timing measurements

These samples are from the previous reader at `8131421` with concurrent CPU and GPU testing. They include local filesystem, cache and browser overhead. The UI timer starts on Translate with the pack already installed. Startup here measures the time from the reader navigation to observing a usable readiness message, excluding browser process launch. Cold offline means a fresh process with saved site data, no server and networking disabled.

| Chromium configuration | Online startup | Cold offline startup | Document online / offline | Signs online / offline | Offline adjusted page |
| ---------------------- | -------------: | -------------------: | ------------------------: | ---------------------: | --------------------: |
| Four-thread WASM       |         927 ms |                78 ms |           28.52 / 28.22 s |          2.38 / 1.94 s |               24.57 s |
| Hardware WebGPU        |         366 ms |               121 ms |             3.59 / 3.24 s |          2.98 / 2.96 s |                3.27 s |

An earlier build with the same model pack served without isolation took 92.03 s for an online Document read with one CPU thread in the paired native test. No physical phone ran this check.

The following samples came from the instrumented recognition test, with Document installed first. The WebGPU rows are from `8131421`. The CPU rows are from the original build using the same model pack. Setup includes the local transfer, verification and cache writes. The hash column is a subset of setup. The remaining columns measure one scan after installation. ORT session and inference times sum all model calls. The total includes image preparation, decoding, translation and other worker costs. Localhost transfer timings say little about an internet connection.

| Reader and backend     |  Setup |   Hash | Cached model load | Session creation | ORT inference | Scan total |
| ---------------------- | -----: | -----: | ----------------: | ---------------: | ------------: | ---------: |
| Document, four threads | 321 ms |  59 ms |             82 ms |           228 ms |     24,818 ms |  25,980 ms |
| Signs, four threads    | 491 ms | 112 ms |            278 ms |           236 ms |      1,178 ms |   1,879 ms |
| Document, WebGPU       | 466 ms |  94 ms |             84 ms |           763 ms |      1,019 ms |   2,927 ms |
| Signs, WebGPU          | 549 ms | 120 ms |            279 ms |         1,154 ms |        347 ms |   2,057 ms |

## Memory and remaining checks

The separate repeat-scan harness samples aggregate renderer RSS every 100 ms. On the new version the 23-scan WebGPU run started at 235 MiB, peaked at 939 MiB and finished at 356 MiB. All 23 workers terminated, with at most one active at a time. Shared pages may count more than once and short peaks can be missed. These numbers exclude device-local GPU memory. At `8131421`, across 23 WebGPU scans, 23 reader workers started and closed. The sampled total rose from 237 MiB to a peak of 976 MiB, finishing at 350 MiB. The [inference measurements](pwa-inference.md#desktop-measurements) use the largest individual renderer instead.

Earlier 23-scan WebGPU runs peaked at 947 MiB, 944 MiB and 932 MiB. A separate five-scan four-thread run peaked at 977 MiB. The three consecutive Document scans reused one worker, then changing readers twice created two more. All three workers closed after disposal. The browser reported two workers briefly during a switch. Instrumentation showed the app called terminate before constructing the replacement, with at most one unterminated reader worker at a time on both backends. These checks cover worker lifetimes. They cannot establish exactly when the browser reclaims every allocation.

Before release, check a physical phone for Home Screen installation, storage after a restart, offline camera capture, assistive technology, memory pressure and repeated full-resolution scans. Unknown memory and mobile devices use one CPU thread when running WASM. Expect this to take longer. The Simplified Chinese settings return Pinyin without the optional Hanzi dictionary. Automatic language selection and suggestions can miss or misidentify text. Check important results with the original.

Keep this build private. The prior model receipts cover the named Core and iOS artifacts. A public web release still needs a decision on the exported model files, a license review and the [publication checks](release.md#before-publishing), including the privacy publisher and effective date.
