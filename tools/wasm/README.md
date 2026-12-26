# Local readers and translation

The browser adapters live in `site/app/engine/decoder/`. The only inputs from a photograph are in-memory RGBA pixels and model predictions. The modules fetch code and compiled tables from the local origin. They do not send pixels, predictions or text. The inference worker owns the reader, admits one page at a time and releases its WebAssembly memory when terminated.

## Build

Run on Linux x86_64 with Node 24, Bash, curl, Git, Python 3, CMake, Ninja, GNU tar, flock and Rust 1.94.1 installed via rustup. Install the Rust docs component too. Core's notice collector verifies the standard-library license bundle. The first build uses approximately 7 GiB of local cache and downloads the toolchains below. No model or dataset is needed.

```sh
export DEBRAILLER_CORE="$HOME/projects/debrailler-core"
export DEBRAILLER_IOS="$HOME/projects/debrailler-ios"
node tools/wasm/build.mjs
```

These defaults can be overridden with paths to local Git clones containing the exact commits below. The build reads Git objects and never checks out or builds inside either source repository. Use `DEBRAILLER_WASM_CACHE` to reuse a cache directory, defaulting to `tools/wasm/.build`. Use a path without spaces. Use `DEBRAILLER_JOBS` for the OpenCV build, defaulting to six jobs. A warm build verifies a digest of the recipe and all seven files before staging. Pass `--rebuild` to recompile. Staged outputs belong in `site/app/generated/decoder/` outside version control. Run the offline builder last to hash and cache these outputs.

- [Core f67b567](https://github.com/debrailler/debrailler-core/tree/f67b567a60414d3c4077d3c14d0a7d609d023ea9) supplies the locked Rust `braille-ffi` crate, printed C++ reader and settings. The build links OpenCV 5.0.0 compiled for Wasm SIMD with Emscripten 4.0.21. Asyncify suspends the native stack at the existing tile-provider callback so ORT can return a promise. The adapter only copies each returned probability tensor once. `document.mjs` and `document.wasm` belong to Document.
- [iOS 0ef5962](https://github.com/debrailler/debrailler-ios/tree/0ef596227fa4cfdb5b587f23996eb33804ba9e1b) supplies NaturalSceneCore, the scene calibration, ChineseBrailleDecoder, Liblouis 3.39.0 and 33 transitive table files. Swift 6.2 compiles the scene and Chinese readers together into `scene.wasm`. The bridge substitutes frozen settings for Foundation JSON loading, uses WASI math and omits the unavailable optional Hanzi lexicon. It keeps only sparse cells between passes and groups all factorized windows before the hybrid windows to avoid reloading models per region. The iOS scene decoding, view fusion, stitching, ensemble and transcript functions run unchanged.
- Both readers need `scene.wasm`, `louis.mjs` and `louis.wasm` for multilingual translation. The standalone Liblouis build embeds all tables in its own Wasm. `NOTICE.txt` and `source.tar.gz` include license information and a rebuildable source kit. Keep them linked in the reader credits and available offline. See [RELINK.txt](RELINK.txt).
- The archive checksums, exact source revisions and toolchain URLs are in [bootstrap.sh](bootstrap.sh). No package-lock change or public deployment is part of this step.

## Worker API

```js
import {
  readDocument,
  readSigns,
  translate,
  suggestTable,
  detectTable,
} from "./engine/decoder/index.js";

const page = await readDocument(imageData, {
  urls,
  predict: predictPrintedTile,
  onProgress,
  side: 0,
  orientation: -1,
  fullSheet: false,
});
const signs = await readSigns(imageData, { urls, predict: predictScene, onProgress });
const { language, detection } = await detectTable(page.text, "englishUncontracted", urls);
const text = await translate(page.text, language, urls);
const suggestion = await suggestTable(signs.text, "englishUncontracted", urls);
```

Pass `urls` as the installed pack's mapping of basenames to same-origin URLs. The default resolves sibling generated assets for local testing. Use MIME type `application/wasm` and allow `wasm-unsafe-eval` for WebAssembly compilation under a restrictive CSP. Progress is a fraction between zero and one.

- `readDocument` expects upright RGBA8 bytes in `{width,height,data}`. `side` is 0 for unknown, 1 for single-sided or 2 for double-sided. `orientation` is -1 for automatic half-turn detection or 0–3 clockwise quarter turns. `predict(rgb)` receives a borrowed packed RGB8 1024 × 1024 tile, valid only until the promise settles. Return a Float32Array of 9 × 256 × 256 CHW sigmoid probabilities. Reject the promise on cancellation or failure.
- `decodeDocument({maps,canonicalWidth,canonicalHeight,width,height,nativePitch,urls})` invokes the Rust printed base decoder on unpadded 9 × ceil(canonicalHeight/4) × ceil(canonicalWidth/4) maps. Use the full reader for photographs.
- `readSigns` expects `{width,height}`. The inference caller supplies a function `predict({model,crop,canvas,view,length})` that prepares its raster using the supplied integer bounds, padding, size and scale. The models are `stage1`, `factorized` and `hybrid`. Views are `orig`, `hflip` and `vflip`. Return a Float32Array with the specified length and channel-major layout, respectively 5 × anchors, 11 × anchors and 9 × 40 × 128.
- All successful reads return `{text,lines,width,height,cells,dots,quarterTurns,orientationRetried}`. Each cell supplies `center`, six-dot `dots`, `line`, `col`, `side`, `score` and an optional scene `box`. Coordinates refer to the supplied raster. Empty detection returns empty text. Invalid tensors and inference failures reject the read.
- `tables` lists the twelve native code IDs, ISO language codes and labels. Both Simplified Chinese settings explicitly use their corresponding Pinyin output, matching the public iOS source without a licensed dictionary. Use `suggestTable` for a manual selection. It can recommend a different table without changing the translation.
- `detectTable(cells, fallbackId, urls)` chooses the code to use for automatic translation. When evidence is uncertain, it returns the specified fallback and a reason. If two grades produce the same complete reading, `detection.equivalentGrades` is true. Report the code used without claiming to have identified the grade. The web uses a compact local vocabulary, Russian letter patterns and the Chinese decoder. It preserves the native sample size and confidence thresholds. It can miss unfamiliar phrases and does not use Apple’s language recognizer or system dictionaries.

## Verification

Run the following from the site root after the build. The browser test requires Playwright Chromium from the site development dependencies. Native comparisons also use the host C and C++ compilers and OpenCV 5 development files available through `pkg-config opencv5`.

```sh
node --test tools/wasm/test/decoder.test.mjs tools/wasm/test/browser.test.mjs
bash tools/wasm/test/native.sh
node --test tools/wasm/test/parity.test.mjs
bash tools/wasm/test/relink.sh
```

The tests use synthetic probability maps, public iOS translation fixtures and seven synthetic sign cells. They compare complete native and browser pages across automatic and all four forced orientations, replay the same FP32 sign tensors through native Swift, and compare Unicode output for every code and each isolated six-dot cell. The Chromium test repeats the browser entry points offline after loading and checks request destinations and counts. Testing these fixtures alone does not measure optical recognition accuracy or phone memory usage.
