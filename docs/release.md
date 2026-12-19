# Release notes

## Reading accuracy

The six approved aggregate rows (three paired cohorts) are static HTML. Debrailler rows are labeled `(ours)` and highlighted with a left accent bar. For each benchmark and column, a green check marks the higher score symmetrically regardless of reader, and a yellow dash marks an exact tie. A bold parameter count marks the smaller model in that pair. Tests normalize millions and billions and compare exact fractions. Each pair shares a benchmark, unit, character total, and input count. The first column reports pooled character accuracy (`100% − pooled CER`, with pooled CER underneath); the second reports strict `<2%` error pass rate (`50 × edits < reference length`). Blank or failed reads cost full reference deletions and miss the cutoff. The first two groups score raw six-dot Braille cells; the third scores English text on 36 full-scene NSCR English signs using shared Debrailler Stage-1 crops. The BrailleBench Grade 1 supplement stays in the research repository’s benchmark notes. These results do not establish performance on unseen images.

The Research repository is the link target for the approved caption until `docs/COMPARISON.md` is available on its main branch. Before release, verify the notes and update the caption link to that file. Keep the separate Research and organization links. The page does not fetch data, models or scripts from GitHub.

Below the paired benchmark table, a compact callout (`#chatgpt-example`) illustrates a single-page comparison against ChatGPT (`GPT-6.2 xhigh`, with and without Python code tools, web search off, 20 Dec 2026) on one private 23-line hand-embossed English page (`644` Braille cells, `624` print characters). Debrailler ran unrectified end-to-end on the same `3072 × 4080` photo (`24` tiles; `0.6 s` local GPU, `5.3 s` 4-thread CPU ONNX). The private photo itself is not published.

## Future release

Serve only `site/`. Relative URLs work at the domain root and under `/debrailler-site/`. This checkout has no deployment workflow, hosting manifest, domain or DNS configuration.

The App Store control is deliberately disabled and labeled **Preview only**. The [App Store Marketing Artwork License Agreement](https://developer.apple.com/app-store/marketing/guidelines/) limits the artwork to apps available for download and active program membership. Keep the placeholder free of Apple artwork until authorization and availability are verified. Then use the unmodified official badge and a verified destination. Review the indexing policy and app copy, and add verified privacy and support destinations before publishing.
