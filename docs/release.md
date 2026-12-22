# Release notes

## Reading accuracy

Research maintains the methods and results for the [paired reader benchmarks](https://github.com/debrailler/debrailler-research/blob/main/docs/COMPARISON.md) and [two single-page ChatGPT comparisons](https://github.com/debrailler/debrailler-research/blob/main/docs/CHATGPT_COMPARISON.md). Keep the comparison photos private. When results change, review the static tables in [index.html](../site/index.html) and the [benchmark checks](../tests/browser/benchmarks.spec.js) together. The browser only contacts GitHub when a visitor follows a link.

## Private preview

Serve only `site/`. Keep indexing disabled and the store preview inactive. There is no deployment workflow, hosting manifest, domain or DNS configuration. Verify the [photo and artwork rights](sources.md#photo-and-reading-credits) before public use.

## Before publishing

- Run [the checks](../README.md#checks) and [manual review](demo.md#manual-review) at the root and under the intended hosting path.
- Verify that the linked repositories and method documents are publicly readable. Review the indexing policy and the claims about availability, benchmarks and app privacy.
- Add approved privacy and support destinations. Confirm any public contact address with the owner.
- Keep the disabled placeholder free of Apple artwork until the app is available and use of the [official badge](https://developer.apple.com/app-store/marketing/guidelines/) is authorized. At that point, verify the listing URL and update the preview checks with the change.
