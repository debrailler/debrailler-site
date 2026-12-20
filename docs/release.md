# Release notes

## Reading accuracy

The six approved aggregate rows (three paired cohorts) are static HTML. Debrailler rows are labeled `(ours)` and highlighted with a left accent bar. For each benchmark and column, a green check marks the higher score symmetrically regardless of reader, and a yellow dash marks an exact tie. A bold parameter count marks the smaller model in that pair. Tests normalize millions and billions and compare exact fractions. Each pair shares a benchmark, unit, character total, and input count. The first column reports pooled character accuracy (`100% − pooled CER`, with pooled CER underneath); the second reports strict `<2%` error pass rate (`50 × edits < reference length`). Blank or failed reads cost full reference deletions and miss the cutoff. The first two groups score raw six-dot Braille cells; the third scores English text on 36 full-scene NSCR English signs using shared Debrailler Stage-1 crops. The BrailleBench Grade 1 supplement stays in the research repository’s benchmark notes. These results do not establish performance on unseen images.

The Research repository is the link target for the approved caption until `docs/COMPARISON.md` is available on its main branch. Before release, verify the notes and update the caption link to that file. Keep the separate Research and organization links. The page does not fetch data, models or scripts from GitHub.

Below the paired benchmark table, a compact two-tab callout (`#chatgpt-example`) illustrates two single-page comparisons against ChatGPT (`GPT-6.2 xhigh`, with and without Python code tools, web search off, 20 Dec 2026), both scored on translated print text and displaying `< 1 s` for Debrailler alongside rounded multi-minute ChatGPT times:

- **Russian · full page (E2E iPhone test · auto-rectification):** One untouched 24 MP (`4284 × 5712`) 27-line Russian page with all four corners visible (`687` Braille cells, `800` translated print characters). Debrailler ran the shipping Release app end-to-end on iPhone 15 Pro (`iPhone16,1`) with automatic four-corner detection untouched (`0 / 800` edits, `100.0%`; `0.47 s` internal pipeline across `24` tiles, `~0.75 s` external tap-to-text). ChatGPT with Python tools tied at `100.0%` (`0 / 800` edits after comma-spacing normalization) in `> 4 min`; vision-only refused after `> 2 min` (`0%`).
- **English · partial page (unrectified):** One private `3072 × 4080` 23-line hand-embossed English page with a clipped corner (`644` Braille cells, `624` translated print characters). Debrailler ran unrectified across `24` tiles (`4 / 624` print edits = `99.4%`; `0.6 s` local GPU, `5.3 s` 4-thread CPU ONNX). ChatGPT with Python tools scored `99.8%` (`1 / 624` print edit, standalone `⠦` rendered as `?` instead of `"`) in `7m 29s` (`> 7 min`); vision-only scored `79.6%` (`127 / 624` print edits after Liblouis back-translation) in `13m 44s` (`> 13 min`).

The private photos themselves are not published.

## Future release

Serve only `site/`. Relative URLs work at the domain root and under `/debrailler-site/`. This checkout has no deployment workflow, hosting manifest, domain or DNS configuration.

The App Store control is deliberately disabled and labeled **Preview only**. The [App Store Marketing Artwork License Agreement](https://developer.apple.com/app-store/marketing/guidelines/) limits the artwork to apps available for download and active program membership. Keep the placeholder free of Apple artwork until authorization and availability are verified. Then use the unmodified official badge and a verified destination. Review the indexing policy and app copy, and add verified privacy and support destinations before publishing.
