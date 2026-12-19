# Release notes

## Reading accuracy

The eight approved aggregate rows are static HTML. For each benchmark and cutoff, the higher rate gets a green check when Debrailler leads and a bold percentage when another reader leads. Sample counts stay regular. A bold parameter count marks the smaller model in that pair, independently of either cutoff. Tests normalize millions and billions before comparing. The tests compare exact fractions. A tie leaves both cells unmarked. Each pair shares a benchmark, unit and denominator. For each read the error rate must be strictly below the indicated cutoff. Blank or failed reads miss both cutoffs. The first two groups score raw Braille cells. The last two score English text characters. Their inputs and protocols differ. These results do not establish performance on unseen images.

The Research repository is the link target for the approved caption until `docs/COMPARISON.md` is available on its main branch. Before release, verify the notes and update the caption link to that file. Keep the separate Research and organization links. The page does not fetch data, models or scripts from GitHub.

## Future release

Serve only `site/`. Relative URLs work at the domain root and under `/debrailler-site/`. This checkout has no deployment workflow, hosting manifest, domain or DNS configuration.

The App Store control is deliberately disabled and labeled **Preview only**. The [App Store Marketing Artwork License Agreement](https://developer.apple.com/app-store/marketing/guidelines/) limits the artwork to apps available for download and active program membership. Keep the placeholder free of Apple artwork until authorization and availability are verified. Then use the unmodified official badge and a verified destination. Review the indexing policy and app copy, and add verified privacy and support destinations before publishing.
