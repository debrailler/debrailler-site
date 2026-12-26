# Debrailler web reader

Debrailler reads photographs of embossed pages and signs on the device. Open the reader at `/app/`. Its service worker, WebAssembly decoders, ONNX Runtime and model packs are served as static files. The app needs no account, inference service or API key. Model downloads and updates require a connection. A ready reader can scan offline.

## Preview

On a machine with a completed build, run `npm run preview` from the repository root. Open [the website](http://127.0.0.1:4173/) and choose **Open the web app**, or go directly to [the reader](http://127.0.0.1:4173/app/). Use **Document** for an embossed page or **Signs** for a sign or package. Select **Download**, wait for **ready offline**, then import a photo. The book icon opens the **Scan guide** offline. On supported devices, **Open live camera** shows a full-screen preview. Use the round shutter to take a photo or the close button to cancel. If access fails, check camera permissions and try again, or use **Import photo**. **Take photo** opens the built-in camera picker on mobile. Stop the local server with Ctrl+C.

Document checks a small preview for page edges on the device. Circles mark a clear outline. Diamonds and a dashed line mark an uncertain one. Open **Adjust corners** to inspect or move the corners. Drag a corner to magnify it, or use the arrow keys or **Fine adjustments** for small steps. The full photo stays selected until you choose **Apply** or confirm a manual crop with **Done**. Review every edge, especially when a photo contains overlapping pages. Use **Reset** and **Done** to return to the full photo.

The selected Braille code applies to the entire scan. A suggested switch translates the same cells again only if you accept. Choose a default for future scans in **Settings**. Document starts with **Single-sided** unless you’ve saved a different **Document page type** in Settings. Choose **Double-sided** for embossing on both sides and photograph each face separately. Choose **Not set** if you’re unsure. Changing **Page type** in review affects only that scan.

For a new checkout use Linux x86-64, Node 24, npm, Git, Python 3 and the [decoder prerequisites](tools/wasm/README.md#build). Point `DEBRAILLER_MODELS_DIR` at the four [verified local exports](docs/pwa-inference.md#model-provenance-and-staging). Keep this source outside `node_modules`, which `npm ci` replaces. The build reads the pinned Core and iOS Git objects from their local clones. The first compilation needs toolchain downloads. Run the following from the repository root.

```sh
npm ci
export DEBRAILLER_MODELS_DIR=/absolute/path/to/verified/onnx
export DEBRAILLER_CORE="$HOME/projects/debrailler-core"
export DEBRAILLER_IOS="$HOME/projects/debrailler-ios"
npm run build:pwa
npm run preview
```

The build produces `node_modules/.pwa-preview/` with one checked version of the model packs. Rebuild after changing reader files so the worker and its integrity index agree. The loopback server sets isolation headers for the reader. Use `npm run preview -- --portable` to test an origin without those headers. See [private review and deployment](docs/release.md#private-preview) before sharing any artifacts.

For homepage-only edits, `python3 -m http.server 4173 --bind 127.0.0.1 --directory site` works without a build. Try `Room 204!` in the illustration. It simulates recognition from typed text and keeps samples in memory. Use the full preview for camera input, downloads, real scans and offline checks.

## Where to make changes

| To change                                         | Start here                                                |
| ------------------------------------------------- | --------------------------------------------------------- |
| Reader interface and camera                       | [app/ui/](site/app/ui/)                                   |
| Model setup, translation and scan workflow        | [reader.js](site/app/reader.js)                           |
| Document outline suggestions                      | [geometry/](site/app/geometry/)                           |
| Neural networks and image processing              | [inference/](site/app/inference/)                         |
| Page decoding, signs and translation tables       | [decoder/](site/app/engine/decoder/)                      |
| Downloads, installation and the service worker    | [offline/](site/app/offline/) and [sw.js](site/app/sw.js) |
| Page copy, screenshots or benchmark values        | [index.html](site/index.html)                             |
| Layout, colors or responsive rules                | [styles/](site/styles/)                                   |
| Motion preferences and startup                    | [main.js](site/scripts/main.js)                           |
| Reader labels, captions and durations             | [steps.js](site/scripts/demo/steps.js)                    |
| Input, playback or SVG annotations                | [demo/](site/scripts/demo/)                               |
| Braille rules, wrapping or simulated measurements | [braille/](site/scripts/braille/)                         |
| Dot timing, camera, shaders or WebGL fallback     | [rendering/](site/scripts/rendering/)                     |
| Walkthrough and comparison tabs                   | [tabs.js](site/scripts/tabs.js)                           |
| Full-size photos and screenshots                  | [enlargement.js](site/scripts/enlargement.js)             |

The demo passes a sample through `emboss()` and `recognize()`. The SVG diagram and the optional Three.js renderer share the same page coordinates. Step IDs in JavaScript select the matching `data-stage` styles in [scene.css](site/styles/scene.css).

## Checks

Run `npm test` with Node 24 for the Braille, inference, offline packaging and asset tests.

For the full development suite, use Node.js 24, npm and Python 3.

```sh
npm ci
npx playwright install chromium
npm run check
```

`npm run check` runs ESLint, Prettier, the Node tests and the Chromium suite. Playwright starts its own loopback server on port 4174. It checks keyboard navigation, focus, reflow and accessible names. The development-only axe scans cover the default and alternate panels and both dialogs. The static site loads no test dependencies. Use `npm run test:browser` for browser tests alone and `npm run format` to format the source. Review screenshot differences before updating the reference images.

The regular suite uses synthetic inputs and controlled test doubles for isolated UI and download failures. Run `npm run test:pwa` after the full build to exercise the actual readers from the website, restart the browser with the server stopped and scan again. The [verification guide](docs/pwa-validation.md) covers native parity, WebGPU and memory tests.

## Further reading

- [Inference and model provenance](docs/pwa-inference.md)
- [Decoder build and relinking](tools/wasm/README.md)
- [Pack layout, installation and storage](docs/offline.md)
- [Demo behavior and manual checks](docs/demo.md)
- [Content sources, screenshot provenance and vendor licenses](docs/sources.md)
- [Benchmark conventions and release checklist](docs/release.md)

## License

The site code is licensed under the [MIT License](LICENSE). The browser reader includes [separate software and model notices](site/app/notices/index.html). Its source kit for replacing Liblouis is part of every complete build. See [content sources and third-party assets](docs/sources.md) for the separate licenses and credits for bundled libraries, fonts and artwork.
