# Release notes

## Reading accuracy

Research maintains the methods and results for the [paired reader benchmarks](https://github.com/debrailler/debrailler-research/blob/main/docs/COMPARISON.md) and [two single-page ChatGPT comparisons](https://github.com/debrailler/debrailler-research/blob/main/docs/CHATGPT_COMPARISON.md). Keep the comparison photos private. When results change, review the static tables in [index.html](../site/index.html) and the [benchmark checks](../tests/browser/benchmarks.spec.js) together. The browser only contacts GitHub when a visitor follows a link.

## Private preview

Serve only `site/`. Keep indexing disabled and the store preview inactive. There is no deployment workflow, hosting manifest, domain or DNS configuration. Verify the [photo and artwork rights](sources.md#photo-and-reading-credits) before public use.

Open the [privacy draft](../site/privacy/index.html) at `privacy/` and the [support draft](../site/support/index.html) at `support/` under the [preview URL](../README.md#preview). The homepage omits both links. Anyone who can access the server can still visit either path. Keep the preview on loopback.

## Before publishing

- Run [the checks](../README.md#checks) and [manual review](demo.md#manual-review) at the root and under the intended hosting path.
- Verify that the linked repositories and method documents are publicly readable. Review the indexing policy and the claims about availability, benchmarks and app privacy.
- Confirm the public base URL and monitored support/privacy mailbox with the owner. Replace `#support-email` on the support page once and test delivery. Keep the privacy link pointing to `support/#contact`.
- Finalize the publisher and effective date. Verify hosting logs and support handling, including providers, purposes, recipients, retention and deletion. Remove the draft notices and update the homepage links and preview tests only after approval.
- Review [gallery rights](sources.md#photo-and-reading-credits) separately from photo credits. For the Austin planter, keep the image and excerpt if documented permission or an applicable exception covers the artwork and inscription. If unresolved, get owner approval to substitute a cleared photo with its own verified reading or omit the example. Exclude any uncleared display file from the public artifact, update credits and hash checks, and retest the gallery. Keep the private original.
- Keep the disabled placeholder free of Apple artwork until the app is available and use of the [official badge](https://developer.apple.com/app-store/marketing/guidelines/) is authorized. At that point, verify the listing URL and update the preview checks with the change.

## GitHub Pages after explicit release approval

Use a reviewed snapshot of the contents of `site/` at the root of a dedicated publishing branch, with `.nojekyll` alongside `index.html`. No build is needed. In [Pages settings](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site), choose **Deploy from a branch**, that branch and **/(root)**. Future pushes to that branch publish changes. Leave Pages off during private review. Verify the homepage, `privacy/`, `support/` and local assets at the approved HTTPS base URL.
