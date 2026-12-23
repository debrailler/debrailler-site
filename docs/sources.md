# Content sources and third-party assets

## App icon and translation examples

The header, footer and favicon share a 192-pixel lossless PNG resized from the iOS app icon `BrailleD.png`. The paper fibers are procedurally generated. The language table uses excerpts from the iOS translation tests. The app settings refer to translating Braille, independently of the interface language. In both scan modes, the app first translates with the saved code. It checks a sample of up to 80 Unicode scalars and skips samples with fewer than eight raised cells or fewer than three distinct patterns. A strong alternative can trigger a suggestion. Switching takes a tap and applies only to that result. Simplified Chinese needs the optional Jieba dictionary and otherwise falls back to Pinyin. No model weights are included. See [benchmark sources](release.md#reading-accuracy) for the two private comparison pages and paired results.

The offline and data collection copy describes the iPhone app. It is based on the app privacy manifest, on-device recognition code and owner confirmation. A hosting service can log website requests. The GitHub organization links are ordinary external links, with no embeds, remote fonts or analytics. Those links require a network connection when opened. The local demo does not send user-entered text anywhere.

## Camera to text

### Signs

The three light-mode images in `site/assets/images/sign-{start,review,result}.webp` are from one live scan in the dedicated Debrailler iOS simulator. The installed simulator build used the Signs models and English (uncontracted). Its raw output was `⠼⠁⠁⠃` and its translated output was `112`. The scanner, review and result images were captured by an external UI test with no transcript injection. Screens were resized proportionally from 1170 × 2532 to 780 × 1688 and converted to WebP. There were no substitutions in the interface.

The photo in the review screen is [Braille numbers 112.jpg](https://commons.wikimedia.org/wiki/File:Braille_numbers_112.jpg) by Immanuel Giel, [CC0 1.0 Universal](https://creativecommons.org/publicdomain/zero/1.0/). The file's own license section states CC0. The 3 August 2025 revision shows plain raised numbers and dots, with no visible people, logos or separate artwork. This is a direct Commons source, separate from the optional research downloads.

- [Original JPEG](https://upload.wikimedia.org/wikipedia/commons/3/37/Braille_numbers_112.jpg) at 4096 × 3072, 3,977,134 bytes, SHA-256 `5decf333f245e92cddb91ef3a713d2ee369199a66433d071cbdf36969e9f32ef`
- Simulator input JPEG at 960 × 720, resized with ImageMagick, metadata stripped, quality 78, SHA-256 `f354d414e7f7e6dc4b0e447cf0da2652ae9be260dee50e5a6f58d9066cf2b8fc`

### Document

The three light-mode images in `site/assets/images/document-{start,review,result}.webp` are from one run of the real Document reader in the dedicated iOS simulator. The external UI test selected Document / Book Page, imported the full tabletop photo through Photos, used Adjust corners to frame the upper sheet and tapped Translate page with the Russian Braille code selected. The result shows the Russian alphabet and the exercise beneath it. The full-frame attempt picked up an extra line. After adjusting the lower edge, the eight lines of raw Braille matched the existing reference. This walkthrough does not measure accuracy across other images.

The source is an owner-approved project photo of a Russian Braille exercise on a wooden table, matched by digest to the reviewed 42-photo inventory. The photo was proportionally resized without cropping, metadata was removed, and recognition ran locally. The separate CC0 dedication applies only to the Signs source. The 1170 × 2532 captures were proportionally resized to 780 × 1688 using cwebp at quality 88. No transcript was injected or edited.

- Reviewed JPEG SHA-256 `b0c495d6514131c9ab63b2a35dc0f4e25c82ab0ce8ec2598f40c29f70d7fadfa`
- Intermediate 1536 × 2048 JPEG, quality 80, SHA-256 `b9c061e43a2c8a4953ac6c85ad1837ca9f83f6f1d767eb79675207ba8d59b474`
- Simulator JPEG at 1200 × 1600, SHA-256 `d224e2ab69fffd3c0a8fbfe468c9158c053b64d0664057857c4b8d690bf3f5b1`

The walkthrough includes six optimized screenshots. Select a screen to see it at full resolution. The tests verify all six file hashes. Keep the original photos and simulator test bundles outside the website.

### Share image

The [1200 × 630 share card](../site/assets/images/debrailler-social.png) uses the Debrailler icon, local DM Sans and the complete Signs review and result screens above. The sign photo in the review screen is by Immanuel Giel (CC0). The page references this PNG in Open Graph and X metadata only.

## Dependencies

The bundled `site/vendor/three.mjs` uses Three.js 0.180.0 under the MIT license. The required notices are beside it. Fraunces, DM Sans and Noto Serif are served locally with their SIL Open Font Licenses in `site/assets/fonts/`. All six translated samples use the same text face, `examples.woff2`, a WOFF2 subset of Noto Serif Regular 2.015. The subset covers the full Russian alphabet and all sample glyphs including `й`, `ñ`, `ǐ` and `ǎ`. Its copyright line matches the accompanying OFL.

The [GitHub brand guide](https://brand.github.com/foundations/logo) permits the Invertocat on links to GitHub profiles and projects. The GitHub links, including the shared comparison methodology link, use the original `GitHub Logos/SVG/GitHub_Invertocat_Black_Clearspace.svg` from [GitHub’s download](https://brand.github.com/GitHub_Logos.zip), saved unchanged as `site/assets/icons/github-invertocat.svg`. Its SHA-256 is `b5e2f4b3f953f075de7016faa952d6ce3ec7492aa7b32408505ec25857962d89`. GitHub and the Invertocat are trademarks of GitHub, Inc. The mark is decorative beside the link text. Debrailler uses its own app icon for every brand placement.

To reproduce the Three.js subset in an isolated build folder, install `three@0.180.0` and `esbuild@0.25.11`. Copy `tools/three-exports.mjs` there and run the following command using that folder's installed esbuild. Normalize line endings to LF, trim trailing whitespace from the generated shader lines, and copy the output and Three.js license to `site/vendor/` after testing.

```sh
./node_modules/.bin/esbuild three-exports.mjs --bundle --format=esm --minify --legal-comments=inline --outfile=three.mjs
```

## Braille in the world

The carousel has four manually selected examples. Open a photograph in the same enlargement dialog as the walkthrough screenshots. Use the arrow buttons, horizontal swipes or Left, Right, Home and End. Without JavaScript all four figures remain in order. Reduced motion disables the entrance transition. The iPhone walkthrough above the gallery is separate.

### Photo and reading credits

1. **Garden basin in Austin.** [Braille basin - Austin, Texas - DSC09177.jpg](https://commons.wikimedia.org/w/index.php?title=File:Braille_basin_-_Austin,_Texas_-_DSC09177.jpg&oldid=1183697048) by Daderot, Wikimedia Commons. The photographer released the image under [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/). The opening excerpt reads “The courtyard connecting the two museums…” in contracted English (`en-ueb-g2.ctb`). The ellipsis marks the end of the excerpt. Full-frame display resized from 4508 × 2777 to 1680 × 1035.
2. **Braille homework.** The same approved tabletop photograph and iOS simulator run documented under Document above. The excerpt `⠁⠇⠋⠁⠺⠊⠞` reads `алфавит`. The existing display file is unchanged.
3. **National Museum of Australia, Canberra.** [NationalMuseumOfAustraliaBrailleOnExteriorPanelsMate.jpg](https://commons.wikimedia.org/w/index.php?title=File:NationalMuseumOfAustraliaBrailleOnExteriorPanelsMate.jpg&oldid=1041090944) by AYArktos, Wikimedia Commons. The original and the resized display version are under [CC BY-SA 2.5 Generic](https://creativecommons.org/licenses/by-sa/2.5/). The four cells `⠍⠁⠞⠑` read `mate` in uncontracted English (`en-ueb-g1.ctb`). Full frame resized from 2048 × 1536 to 1480 × 1110.
4. **Roman pool plaque in Lugo.** [Lugo 05-07.JPG](https://commons.wikimedia.org/w/index.php?title=File:Lugo_05-07.JPG&oldid=1183037363) by P.Lameiro, Wikimedia Commons. The original and this cropped display adaptation are under [CC BY-SA 3.0 Unported](https://creativecommons.org/licenses/by-sa/3.0/). The first line reads `Piscina De La Plaza De Santa María` in Spanish (`es-g1.ctb`). The reader received the original 4272 × 2848 photo. The display crop retains all eight Braille lines, removing QR codes above and institutional marks below. It spans 4272 × 1758 pixels from (0, 824), resized to 2100 × 864.

The three Commons images were converted to WebP and stripped of metadata. The active photographs use contain framing. Photo-specific terms apply separately from the site code license. No endorsement is implied.

### Depicted works

The gallery pairs each photograph with a short reading to teach how Braille appears in everyday settings. This limited educational purpose and the local provisions below do not establish worldwide clearance.

- **Austin.** The planter appears to be part of a commissioned artwork. The [city collection](https://data.austintexas.gov/widgets/uuk6-933w?mobile_redirect=true) credits Hawkeye Glenn and Lizzie Martinez for _Formation, language, memory_ (2010) at the Joseph and Susanna Dickinson Hannig Museum. The [panel minutes, pp. 3–4](https://services.austintexas.gov/edims/document.cfm?id=139889#page=4) describe the courtyard’s steel planter and Braille inscription. Daderot’s CC0 dedication covers the photo. The Commons PD-text tag addresses the factual inscription alone. [17 USC § 120(a)](https://www.copyright.gov/title17/92chap1.html#120) concerns architectural works. We found no separate grant for expressive features of the planter design visible in the photo. Keep the private image unchanged.
- **Canberra.** The [museum](https://www.nma.gov.au/visit/the-museum-building) describes the Braille as part of its permanent exterior. [Australia’s Copyright Act, §§ 65–66 and 68](https://www.legislation.gov.au/C1968A00063/2024-12-11/2024-12-11/text/1/epub/OEBPS/document_1/document_1.html) supports photography of buildings and qualifying permanent public artworks and publication of those photographs. The reading is one ordinary word, `mate`.
- **Lugo.** The [city guide](https://turismosostible.lugo.gal/es/o-legado-romano-e-relixioso-de-lugo/) locates the Roman pool in Plaza de Santa María. [Article 35(2)](https://www.boe.es/buscar/act.php?id=BOE-A-1996-8930#a35) of [Spain’s copyright law](https://www.boe.es/eli/es/rdlg/1996/04/12/1) supports photographing and sharing images of works permanently installed in public squares, as the plaque appears to be. The reading gives only its factual title.

### Reading evidence

The basin, museum and plaque are examples from the Signs reader running on Linux. The three reads used full, unaltered Commons originals with their orientation applied. Each original matched the recorded Wikimedia SHA-1. The local v4 clean release candidate ran on Linux CPU with the region detector and fused factorized and hybrid cell readers. Liblouis back-translated the emitted cells with the iOS app’s tables listed above. No iPhone validation or unseen-set accuracy claim is made for these three readings. The browser only presents the selected outputs.

The Austin and Canberra cells matched the reference. Lugo had one disputed cell. On an enlarged view of the first line, the cell after the third word’s capital indicator has dots 1, 2 and 3 only, at approximately x = 1435 and y = 1270, 1300, 1330 in the original. The upper-right site is empty. The following word, Plaza, has an upper-right dot at the corresponding site in its P. This supports the reader’s `⠨⠇⠁` (La), where the reference says `⠨⠏⠁` (Pa). The reference remains unchanged.

| Original or pinned component | SHA-256                                                            |
| ---------------------------- | ------------------------------------------------------------------ |
| Commons 53119307             | `8fa9d3fe30acf7491ccdf9e3fe5fd0c67b0374e2c7a9c20b88b13280370fe152` |
| Commons 857807               | `db54edcdc9c0dff77dec7afa7e58335043efd81216748fca51c89b70fc99532a` |
| Commons 32216126             | `4c1cf2abec04fb6805a3aa616ed75c0ed589c2beebf3c6e9426034c54cb7fd5e` |
| Reader settings              | `ba8cf39d7c0714fb83197361d5a5a168c050840d29cb60d677b87869ce5e54cf` |
| Stage 1 region detector      | `93c7c43f8fda0f11f50002fee20065d17a71d61862d675452085a5bef07f29de` |
| Stage 2 factorized reader    | `a2efb42dfbd14ef0b787a01aab99edff6d0394726a3299048ae59ffa7cd5b707` |
| Stage 2 hybrid reader        | `0439d9c91b9a79bd67f7e76e1320bb89b83f97eab3ace8f12652a31ebcf17b86` |

The asset tests pin all four display copies. Private inference files and comparison photos are excluded.

## Illustrated scan guide

The four static SVGs adapt the lighting, framing, sign and translation compositions in Debrailler’s `ScanGuide` and `PaperArtwork` at iOS revision `5bf10c059636ea38d640762007ddf8d3111d4486`. Their page uses the guide’s four lines of Braille and the door plaque spells `exit`. The pictograms and letterforms are original SVG paths. No SF Symbols, platform fonts or screenshots are embedded. Adjacent headings and instructions carry the meaning without the graphics, JavaScript or motion.
