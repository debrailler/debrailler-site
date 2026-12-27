# Debrailler web reader

Debrailler reads photographs of embossed pages and signs in your browser. The reader runs on the device, with no account, inference service or API key. Download each reader once to scan offline.

## Preview

On a machine with a completed build, run `npm run preview`. Open [the website](http://127.0.0.1:4173/) and choose **Open the web app**, or visit [the reader](http://127.0.0.1:4173/app/) directly. Stop the server with Ctrl+C.

1. Choose **Document** for an embossed page or **Signs** for a sign or package. Select **Download** and wait for **ready offline**.
2. **Import photo**, **Take photo** or use **Open live camera**. The book icon opens the offline scan guide.
3. For Document, check the page outline, especially on overlapping sheets. **Adjust corners** lets you drag, use arrow keys or make fine adjustments. The full photo stays selected until you apply a suggestion or choose **Done**. Use **Reset** then **Done** to restore it.
4. Choose the page type and Braille code. Document defaults to **Single-sided**. For **Double-sided**, photograph each face separately. Choose **Not set** if unsure. Translate the photo. Changing codes translates the same cells again without rescanning. **Settings** saves defaults for future scans.

On iPhone or iPad, use Safari’s **Share → Add to Home Screen**. Download readers from the installed app because it can have separate storage. Open it normally when offline. A forced reload can require a network connection. If an update is waiting, finish the scan and close other reader tabs. Choose **Update acceleration** in Settings when offered.

## Build

Homepage-only edits need Python 3. Run `python3 -m http.server 4173 --bind 127.0.0.1 --directory site`. Try `Room 204!` in the illustration. It simulates recognition from typed text and keeps samples in the tab.

For the full reader, use Linux x86-64, Node 24, npm, Git, Python 3 and the [decoder prerequisites](tools/wasm/README.md#build). The build reads pinned commits from local Core and iOS clones and needs [four verified model exports](docs/pwa-inference.md#model-provenance-and-staging). Keep these inputs outside `node_modules`, which `npm ci` replaces. Install uv and Python 3.13 to derive missing FP16 files.

```sh
npm ci
export DEBRAILLER_MODELS_DIR=/absolute/path/to/verified/onnx
export DEBRAILLER_CORE=/absolute/path/to/debrailler-core
export DEBRAILLER_IOS=/absolute/path/to/debrailler-ios
npm run build:pwa
npm run preview
```

Rebuild after reader changes so the files and integrity index agree. The loopback server serves `node_modules/.pwa-preview/` with isolation headers. Use `npm run preview -- --portable` to test without them. See the [release checklist](docs/release.md) before sharing any output.

## Development

- The [reader UI](site/app/ui/) calls [reader.js](site/app/reader.js). Processing lives in [geometry](site/app/geometry/), [inference](site/app/inference/) and [decoders](site/app/engine/decoder/). [Offline setup](site/app/offline/) and the [service worker](site/app/sw.js) manage installations.
- Edit the [homepage](site/index.html), [styles](site/styles/) and [demo scripts](site/scripts/). The SVG and WebGL views share the same Braille coordinates.
- See [model lineage and runtime](docs/pwa-inference.md), [testing and measurements](docs/pwa-validation.md) and [asset credits](docs/sources.md).

## Checks

After `npm ci`, run `npx playwright install chromium` and `npm run check` for lint, formatting, unit tests and Chromium checks. After a full build, run `npm run test:decoder` and `npm run test:pwa` to test real scans and offline restarts.

## License

The site code uses the [MIT License](LICENSE). Keep the [software and model notices](site/app/notices/index.html), [Liblouis source kit and relinking instructions](tools/wasm/RELINK.txt) and [asset licenses and credits](docs/sources.md) with their respective materials.
