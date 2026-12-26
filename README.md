# Debrailler landing page

This private review site uses static HTML, CSS and vanilla JavaScript. The browser only needs the files in [site/](site/). Previewing it requires no build, account, API key or package install.

## Preview

From the repository root, run

```sh
python3 -m http.server 4173 --bind 127.0.0.1 --directory site
```

Open [the local preview](http://127.0.0.1:4173/) and try `Room 204!` in **Document** and **Signs**. Stop the server with Ctrl+C. Use HTTP so the browser can load ES modules.

The illustration simulates recognition from typed text. It runs locally and keeps samples in memory. The walkthrough illustrates both readers. **Open the web app** takes you to the [photo reader](site/app/) at `/app/`.

## Where to make changes

| To change                                         | Start here                                    |
| ------------------------------------------------- | --------------------------------------------- |
| Page copy, screenshots or benchmark values        | [index.html](site/index.html)                 |
| Layout, colors or responsive rules                | [styles/](site/styles/)                       |
| Motion preferences and startup                    | [main.js](site/scripts/main.js)               |
| Reader labels, captions and durations             | [steps.js](site/scripts/demo/steps.js)        |
| Input, playback or SVG annotations                | [demo/](site/scripts/demo/)                   |
| Braille rules, wrapping or simulated measurements | [braille/](site/scripts/braille/)             |
| Dot timing, camera, shaders or WebGL fallback     | [rendering/](site/scripts/rendering/)         |
| Walkthrough and comparison tabs                   | [tabs.js](site/scripts/tabs.js)               |
| Full-size photos and screenshots                  | [enlargement.js](site/scripts/enlargement.js) |

The demo passes a sample through `emboss()` and `recognize()`. The SVG diagram and the optional Three.js renderer share the same page coordinates. Step IDs in JavaScript select the matching `data-stage` styles in [scene.css](site/styles/scene.css).

## Checks

Run `npm test` with Node.js 18 or newer for the dependency-free Braille, timing and asset tests.

For the full development suite, use Node.js 24, npm and Python 3.

```sh
npm ci
npx playwright install chromium
npm run check
```

`npm run check` runs ESLint, Prettier, the Node tests and the Chromium suite. Playwright starts its own loopback server on port 4174. It checks keyboard navigation, focus, reflow and accessible names. The development-only axe scans cover the default and alternate panels and both dialogs. The static site loads no test dependencies. Use `npm run test:browser` for browser tests alone and `npm run format` to format the source. Review screenshot differences before updating the reference images.

## Further reading

- [Demo behavior and manual checks](docs/demo.md)
- [Content sources, screenshot provenance and vendor licenses](docs/sources.md)
- [Benchmark conventions and release checklist](docs/release.md)

## License

The site code is licensed under the [MIT License](LICENSE). See [content sources and third-party assets](docs/sources.md) for the separate licenses and credits for bundled libraries, fonts and artwork.
