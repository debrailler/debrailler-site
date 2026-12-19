# Debrailler landing page

This private review copy runs locally. Everything needed by the browser is in `dist/`. No build, account, API key, package download or external service is needed to preview it.

## Preview

From the repository root, run

```sh
python3 -m http.server 4173 --bind 127.0.0.1 --directory dist
```

Open [the local preview](http://127.0.0.1:4173/) in a browser. Use Ctrl+C in the terminal to stop it. A loopback server is needed for ES modules. Double-clicking the HTML file will not load the demo reliably.

Try `Room 204!` in **Document** and select **Heatmap**, **Fit grid**, **Decode** and **Output**. Switch to **Signs** to see the same text on a mounted plaque. Choose **Locate**, **Crop** and **Cells** to follow the region reader. **View Braille** opens the transcript in a dialog. Close it with Escape or **Close**. **Replay demo** starts over, and **Reset** restores the original text. Switch on **Reduce motion** below the step controls to step manually. The system preference also applies.

## Scope of the illustration

The demo accepts up to 48 characters across four lines. It covers English A–Z and a–z, digits, spaces, line breaks and `. , ; : ! ? ' -`. Each uppercase letter has an indicator. This simplified example omits contractions, language selection and other transcription rules.

`recognition.mjs` generates dot coordinates, adds small deterministic offsets to simulate measured candidates, fits a regular grid, decodes six-bit cells and converts the resulting masks to text. The Document example projects and straightens a sheet, then groups candidate peaks by tile. Signs builds a scene, finds a region around the simulated dots and combines two synthetic measurements in crop coordinates. The demo knows the rough spacing, row lengths, hard breaks and spaces at soft wraps. It does not process a photo, run the app models or measure their performance. Typed samples stay in memory in this tab.

`demo.mjs` handles playback, interaction and the SVG view. `renderer.mjs` draws a paper or plaque substrate with instanced, tangent-continuous raised dots and contact shading with Three.js on WebGL 2 devices. The scene, mounting wall, right-angle corner and plaque use a common CSS 3D transform with the annotation layer. A change of view keeps the wall and sign aligned. The renderer caps its resolution and schedules frames for changes. A shaded SVG keeps the same controls working without WebGL, after context loss and with reduced motion.

`reveal.mjs` schedules just the newly raised dots across the sheet or sign. A replay or a change of reader starts a fresh reveal. The two 3D scenes use reproducible, spatially shuffled starts without rearranging any input to recognition. Each dot stays in the mesh throughout. A vertex shader progressively lifts the center of a flat surface patch and rounds its shoulders. The rim stays seated. Surface normals, highlights and the light cast across the page change with the geometry. The SVG diagram is static, with no scale or opacity reveal. Up to 61 starts are spaced 60–96 ms apart, with an eased 320 ms rise. Denser text shares those starts among small groups. The scheduled duration is capped at 3.92 seconds. WebGL paces late frames and stops requesting frames when settled. Reduced motion renders the completed static SVG immediately.

## Checks

Run `node test.mjs` with Node.js 18 or newer. The tests cover exact Braille samples, invalid characters, line wrapping, number indicators, randomized round trips and a changed detection that must alter the output. For visual review, check a narrow phone, desktop, high zoom, keyboard navigation, reduced motion and a WebGL 2 device. Compare the raw cells and decoded text in **Braille & text**.

The header, footer and favicon share a 192-pixel lossless PNG resized from the iOS app icon `BrailleD.png`. The paper fibers are procedurally generated. The language table uses excerpts from the iOS translation tests. The app settings refer to translating Braille, independently of the interface language. In both scan modes, the app first translates with the saved code. It checks a sample of up to 80 Unicode scalars and skips samples with fewer than eight raised cells or fewer than three distinct patterns. A strong alternative can trigger a suggestion. Switching takes a tap and applies only to that result. Simplified Chinese needs the optional Jieba dictionary and otherwise falls back to Pinyin. No model weights or timing estimates are included.

The offline and data collection copy describes the iPhone app. It is based on the app privacy manifest, on-device recognition code and owner confirmation. A hosting service can log website requests. The GitHub organization links are ordinary external links, with no embeds, remote fonts or analytics. Those links require a network connection when opened. The local demo does not send user-entered text anywhere.

## Camera to text

The local `walkthrough.mjs` carousel starts with Signs. It advances every 11 seconds while visible, outside hover and keyboard focus. Use **Pause** to stop it or select either walkthrough directly. A manual selection keeps rotation paused until you choose **Play** and leave the controls. Both motion preferences disable automatic rotation. The inactive slide is inert and hidden from screen readers. The fallback without JavaScript displays both sequences in full.

### Signs

The three light-mode images in `dist/sign-{start,review,result}.webp` are from one live scan in the dedicated Debrailler iOS simulator. The installed simulator build used the Signs models and English (uncontracted). Its raw output was `⠼⠁⠁⠃` and its translated output was `112`. The scanner, review and result images were captured by an external UI test with no transcript injection. Screens were resized proportionally from 1170 × 2532 to 780 × 1688 and converted to WebP. There were no substitutions in the interface.

The photo in the review screen is [Braille numbers 112.jpg](https://commons.wikimedia.org/wiki/File:Braille_numbers_112.jpg) by Immanuel Giel, [CC0 1.0 Universal](https://creativecommons.org/publicdomain/zero/1.0/). The file's own license section states CC0. The 3 August 2025 revision shows plain raised numbers and dots, with no visible people, logos or separate artwork. This is a direct Commons source, separate from the optional research downloads.

- [Original JPEG](https://upload.wikimedia.org/wikipedia/commons/3/37/Braille_numbers_112.jpg) at 4096 × 3072, 3,977,134 bytes, SHA-256 `5decf333f245e92cddb91ef3a713d2ee369199a66433d071cbdf36969e9f32ef`
- Simulator input JPEG at 960 × 720, resized with ImageMagick, metadata stripped, quality 78, SHA-256 `f354d414e7f7e6dc4b0e447cf0da2652ae9be260dee50e5a6f58d9066cf2b8fc`

### Document

The three light-mode images in `dist/document-{start,review,result}.webp` are from one run of the real Document reader in the dedicated iOS simulator. The external UI test selected Document / Book Page, imported the full tabletop photo through Photos, used Adjust corners to frame the upper sheet and tapped Translate page with the Russian Braille code selected. The result shows the Russian alphabet and the exercise beneath it. The full-frame attempt picked up an extra line. After adjusting the lower edge, the eight lines of raw Braille matched the existing reference. This walkthrough does not measure accuracy across other images.

The source is an owner-approved project photo of a Russian Braille exercise on a wooden table, matched by digest to the reviewed 42-photo inventory. The photo was proportionally resized without cropping, metadata was removed, and recognition ran locally. The separate CC0 dedication applies only to the Signs source. The 1170 × 2532 captures were proportionally resized to 780 × 1688 using cwebp at quality 88. No transcript was injected or edited.

- Reviewed JPEG SHA-256 `b0c495d6514131c9ab63b2a35dc0f4e25c82ab0ce8ec2598f40c29f70d7fadfa`
- Intermediate 1536 × 2048 JPEG, quality 80, SHA-256 `b9c061e43a2c8a4953ac6c85ad1837ca9f83f6f1d767eb79675207ba8d59b474`
- Simulator JPEG at 1200 × 1600, SHA-256 `d224e2ab69fffd3c0a8fbfe468c9158c053b64d0664057857c4b8d690bf3f5b1`

The preview includes the six optimized screenshots only. Select a screen to see it at full resolution. The tests verify all six file hashes. Keep the original photos and simulator test bundles outside the website.

## Dependencies

The bundled `dist/vendor/three.mjs` uses Three.js 0.180.0 under the MIT license. The required notices are beside it. Fraunces, DM Sans and Noto Serif are served locally with their SIL Open Font Licenses in `dist/fonts/`. All six translated samples use the same text face, `examples.woff2`, a WOFF2 subset of Noto Serif Regular 2.015. The subset covers the full Russian alphabet and all sample glyphs including `й`, `ñ`, `ǐ` and `ǎ`. Its copyright line matches the accompanying OFL.

The [GitHub brand guide](https://brand.github.com/foundations/logo) permits the Invertocat on links to GitHub profiles and projects. The four GitHub buttons use the original `GitHub Logos/SVG/GitHub_Invertocat_Black_Clearspace.svg` from [GitHub’s download](https://brand.github.com/GitHub_Logos.zip), saved unchanged as `dist/github-invertocat.svg`. Its SHA-256 is `b5e2f4b3f953f075de7016faa952d6ce3ec7492aa7b32408505ec25857962d89`. GitHub and the Invertocat are trademarks of GitHub, Inc. The mark is decorative beside the link text. Debrailler uses its own app icon for every brand placement.

To reproduce the Three.js subset in an isolated build folder, install `three@0.180.0` and `esbuild@0.25.11`. Copy `three-exports.mjs` there and run the following command using that folder's installed esbuild. Normalize line endings to LF, trim trailing whitespace from the generated shader lines, and copy the output and Three.js license to `dist/vendor/` after testing.

```sh
./node_modules/.bin/esbuild three-exports.mjs --bundle --format=esm --minify --legal-comments=inline --outfile=three.mjs
```

## Reading accuracy

The eight approved aggregate rows are static HTML. For each benchmark and cutoff, the higher rate gets a green check when Debrailler leads and a bold percentage when another reader leads. Sample counts stay regular. A bold parameter count marks the smaller model in that pair, independently of either cutoff. Tests normalize millions and billions before comparing. The tests compare exact fractions. A tie leaves both cells unmarked. Each pair shares a benchmark, unit and denominator. For each read the error rate must be strictly below the indicated cutoff. Blank or failed reads miss both cutoffs. The first two groups score raw Braille cells. The last two score English text characters. Their inputs and protocols differ. These results do not establish performance on unseen images.

The Research repository is the link target for the approved caption until `docs/COMPARISON.md` is available on its main branch. Before release, verify the notes and update the caption link to that file. Keep the separate Research and organization links. The page does not fetch data, models or scripts from GitHub.

## Future release

Serve only `dist/`. Relative URLs work at the domain root and under `/debrailler-site/`. This checkout has no deployment workflow, hosting manifest, domain or DNS configuration.

The App Store control is deliberately disabled and labeled **Preview only**. The [App Store Marketing Artwork License Agreement](https://developer.apple.com/app-store/marketing/guidelines/) limits the artwork to apps available for download and active program membership. Keep the placeholder free of Apple artwork until authorization and availability are verified. Then use the unmodified official badge and a verified destination. Review the indexing policy and app copy, and add verified privacy and support destinations before publishing.
