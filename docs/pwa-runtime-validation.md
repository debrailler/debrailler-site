# Reader runtime validation

## What changed

WebGPU can run ONNX Runtime Web 1.31.1 through WebAssembly JavaScript Promise Integration (JSPI). The installer checks the adapter in a disposable dedicated worker. JSPI requires both APIs and a working WebAssembly round trip through a suspending import. A second, time-limited worker tests a four-value ReLU with CPU placement disabled before the selected GPU triplet enters the receipt. The older Asyncify triplet is available for hardware without JSPI. Only one GPU triplet is requested per install. Each GPU plan includes the separate plain WASM fallback.

A scan opens the current receipt. The previous worker terminates before a GPU failure retries on one CPU thread. GPU loss cannot start an extra download. On a one-thread Signs read, the nested detector receives one transferred tensor at a time. The parent releases the detector and terminates its worker before creating the region reader. If a browser refuses subworkers during startup, the original sequential path remains available with its higher memory cost. Failure after transfer ends that read. Cancellation removes the whole worker tree. The desktop pool keeps its existing short reuse window.

Each verified ONNX export doubles as its own external-data file. The field walker in `site/app/inference/graph.js` rewrites large initializers in memory. It checks field boundaries and refuses pre-existing outside references. Both the size and SHA-256 of each derived descriptor are pinned in the checked shell. The original model is checked by SRI before this step. No model conversion, reduced precision, extra descriptor download or second copy of the weights is required in the pack. The worker passes `externalData` at session creation and releases the two byte buffers afterwards. Recheck this lifetime assumption on every ORT upgrade.

## Private build and verification

Follow [the inference setup](pwa-inference.md) and [decoder instructions](../tools/wasm/README.md) first. Preserve a private preview built from `1a8138578b9cc31ca533e501b85b253a463be6aa` for the changed-pack tests. Set `DEBRAILLER_MODELS_DIR` to the four approved exports. Use Python with ONNX 1.24.0 for the independent graph check.

```sh
export PWA_CANDIDATE=1
npm run build:pwa
(cd node_modules/.pwa-candidate/app/generated/offline/packs/* && sha256sum --check SHA256SUMS)
python3 tools/inference/verify_graphs.py
npm test
npx playwright test --config tests/browser offline.spec.js --workers=1
PWA_GPU=0 npm run test:pwa -- runtime.spec.js
PWA_GPU=1 npm run test:pwa -- runtime.spec.js
PWA_GPU=0 PWA_UPDATE=1 npm run test:pwa -- upgrade.spec.js
PWA_GPU=1 PWA_UPDATE=1 npm run test:pwa -- upgrade.spec.js startup.spec.js
PWA_GPU=1 PWA_STRESS=1 npm run test:pwa -- performance.spec.js reader.spec.js
PWA_GPU=0 PWA_STRESS=short npm run test:pwa -- performance.spec.js
node tools/inference/parity.mjs --isolated
node tools/inference/parity.mjs --gpu --isolated
node tools/inference/parity.mjs --jspi --isolated
node tools/inference/parity.mjs --jspi --isolated --e2e
node tools/inference/parity.mjs --gpu --isolated --recovery
```

The GPU cases require a genuine hardware adapter. Use the Linux GPU and RC2 reference configuration in [the validation guide](pwa-validation.md). The local tests use an isolated temporary Chromium profile and a stopped loopback server for cold offline launches. They check for unexpected origins, methods and request bodies. Profile sign and document reads serially.

The independent checker resolved 674 ranges and compared each reconstructed model with the original parsed by ONNX. Printed used 164 ranges, stage 1 and factorized used 173 each, and hybrid used 164. Repackaging the pinned Liblouis sources and the decoder adapter reproduced the 56-entry `source.tar.gz` with SHA-256 `11a9aad0f8a71d0ec3ebb3c1f6efb2582ce25e331daa9ae6b6c59d816a060d68`. The separate [ORT notice](../site/app/notices/inference.txt) and third-party notices are included in the offline shell.

Pack `aef7e52e430fd2f82abaa851686a8907b945b849a177ebec877aea9c2cec3baf` contains four original ONNX files. The table gives unique asset bytes for a clean installation. Shell assets, storage overhead and any retained objects from earlier receipts are separate.

| Reader   |   Plain CPU | With Asyncify |   With JSPI |
| -------- | ----------: | ------------: | ----------: |
| Document |  59,693,768 |    88,565,705 |  77,736,652 |
| Signs    | 133,826,534 |   162,698,471 | 151,869,418 |
| Both     | 171,634,629 |   200,506,566 | 189,677,513 |

Direct comparison against native inputs and ONNX outputs used six tensors on each runtime. The largest absolute probability difference was 0.00000504 for both GPU variants and 0.00000817 on CPU, rounded up. Corresponding maximum box-coordinate differences were 0.03086 and 0.03550. The GPU provider can place individual operators on CPU for the real networks. The small installation check alone disables CPU fallback. Both synthetic image formats recovered all 30 expected cells. A lossless site-page replay against pinned Linux RC2 Core and Liblouis produced zero raw-cell and print edits across unknown, single-sided and double-sided settings. Orientation decisions matched, with 38, 38 and 28 invocations respectively.

The previous pack `795a8e56b8ea1fcf6918e2aba289d2279289dfb70a970115b3cc26d47654e6c6` shares the CPU, Asyncify and model hashes. Both old reader types work offline with the new shell. On compatible hardware, Settings offers **Update acceleration**. A legacy Asyncify install needs 18,042,884 additional bytes for JSPI, shared across both readers. Its receipt changes only after the new worker check succeeds. A missing optional GPU object leaves a complete CPU install usable. Each scan resolves fresh URLs so another tab can upgrade without invalidating the open tab.

## Paired readings

The reference was the private revision above. Five route comparisons used the runtime from private shell `850ccba45b96c45f4098fd3e3ddabe2d5ece36e4de91284e4288216361388ca4`. The final shell `faaaa0f069130d2b965b19328b88acaf9cbb780a54823d43c20ac5d9bd8577f9` was built twice with identical release and pack IDs. The measured runtime build used the same models, input sizes, decoder, translation, browser settings and UI actions. Subsequent Settings and rollback changes affect explicit upgrades. Each row used a fresh profile, both reader installations, a process restart with the server off, then the same ordered reads. Time sums Translate clicks to visible results, excluding installation and preview. Values show baseline → candidate.

| Route                       | Reads | Model calls per build |  Renderer RSS MiB |   Browser PSS MiB |           Seconds |
| --------------------------- | ----: | --------------------: | ----------------: | ----------------: | ----------------: |
| GPU, mixed                  |     8 |                   597 |     964.0 → 721.6 |   1,149.5 → 894.4 |   24.813 → 19.076 |
| GPU, originals              |     4 |                   530 |   1,005.1 → 737.3 |   1,182.7 → 907.4 |   14.932 → 12.208 |
| WASM, one thread            |     5 |                   529 |     760.8 → 648.5 |     827.3 → 752.5 | 214.653 → 211.133 |
| WASM, one thread, originals |     4 |                   530 |     778.1 → 684.6 |     870.9 → 756.3 | 203.173 → 205.359 |
| WASM, four threads          |     7 |                   543 |   1,090.6 → 958.1 | 1,212.2 → 1,069.0 |   69.654 → 66.245 |
| WASM, four threads, switch  |     3 |                    42 | 1,149.2 → 1,016.4 | 1,198.0 → 1,117.2 |   24.752 → 22.460 |

The mixed GPU route used Canberra twice, Austin, Lugo, Canberra, the site page, and a 12 MP page both whole and with the reviewed outline. The originals route used the three source JPEGs and an additional 12 MP page. These are nine files across six scenes. The first one-thread route used the first four sign reads and the whole 12 MP page. The additional one-thread originals route used the same four inputs as GPU originals, with the final Settings and rollback changes present. Four threads used the first five sign reads, the whole page, then Canberra. The short switch repeated Canberra around the page. The input digests, raster dimensions, backend, thread count, model call count, raw Braille and translated text matched for all 31 pairs, totaling 2,771 invocations per build. No worker remained after the idle check on any route. Agreement with a baseline does not establish transcription accuracy.

The slowest aggregate change was a 1.08% increase on one-thread originals. Within that route, original Canberra took 5.128 → 5.454 seconds, a 6.4% increase on that individual read. Austin and Lugo took 42.893 → 43.750 and 99.333 → 101.619 seconds. Their sampled renderer peaks fell from 693.0 to 547.8 and 736.5 to 605.0 MiB. The final page took 55.819 → 54.536 seconds and produced the highest one-thread peak, only 15.4 MiB below the 700 MiB goal. These are single paired runs. Small timing differences can reflect normal variation.

The first and repeated Canberra scans took 2.614 and 2.492 seconds on Asyncify, then 1.672 and 1.567 seconds on JSPI. Aggregate GPU session setup for the mixed route fell from 8.376 to 4.849 seconds. One-thread session setup rose from 1.599 to 2.545 seconds over five reads. The first two one-thread scans took 5.201 and 5.136 seconds, up from 5.014 and 5.001. The harder signs dominated the total. The 23-scan GPU stress test reported 23 workers created and terminated with one reader active at a time. A separate cold offline flow including a reviewed 12 MP crop reached 735 MiB renderer RSS and 897 MiB browser PSS.

Five consecutive four-thread reads used three reader workers, with two same-reader reuses. All three received termination calls. Browser worker-close notifications briefly lagged construction on a reader switch. The sampled renderer peak in this separate run was 900 MiB. Verify memory reclamation independently of worker API call order.

The test machine was Manjaro Linux, Ryzen 7 5800X3D, 32 GiB RAM, RTX 5080, headless Chromium 149. GPU tests used hardware Vulkan. One-thread tests used desktop Chromium with a Pixel 7 profile and WebGPU disabled. Linux process sampling used `tests/pwa/memory.py` with median intervals of 24 ms for summed renderer RSS and 121 ms for Chromium process PSS. Short peaks can be missed. RSS can double-count shared pages. Device allocation sampled via NVML peaked at 673.5 MiB on both GPU builds. These measures overlap and cannot be summed.

Desktop four-thread switching still exceeded 1 GiB on the baseline and approached it on the candidate. Unknown-memory devices and phones remain on one CPU thread without hardware acceleration. The measurements provide no iPhone memory limit or assurance against jetsam. Test physical Safari and installed mode with device pressure, large camera images, repeated reader switches, interrupted installs, app suspension and cold offline launches before release.
