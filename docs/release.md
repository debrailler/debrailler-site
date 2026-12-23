# Release notes

## Reading accuracy

Research maintains the methods and results for the [paired reader benchmarks](https://github.com/debrailler/debrailler-research/blob/main/docs/COMPARISON.md) and [two single-page ChatGPT comparisons](https://github.com/debrailler/debrailler-research/blob/main/docs/CHATGPT_COMPARISON.md). Keep the comparison photos private. When results change, review the static tables in [index.html](../site/index.html) and the [benchmark checks](../tests/browser/benchmarks.spec.js) together. The browser only contacts GitHub when a visitor follows a link.

## Private preview

Serve only `site/` on [loopback](../README.md#preview) or behind HTTP Basic authentication. Keep the entire hosted preview protected, including metadata and images. The homepage allows indexing once public. During review, anonymous requests should return HTTP 401.

All three pages have canonical URLs under `https://debrailler.heyimjenya.dev/`. The [privacy](../site/privacy/index.html) and [support](../site/support/index.html) drafts carry `noindex` and stay out of the [sitemap](../site/sitemap.xml). The [robots file](../site/robots.txt) only points to the sitemap. Preserve any server-level rules and review [search and training crawler controls](https://developers.openai.com/api/docs/bots) independently before launch.

The homepage identifies the site with [WebSite structured data](https://developers.google.com/search/docs/appearance/site-names). Keep the title, description and sharing tags in sync with the visible product information. The [discovery checks](../tests/browser/discovery.spec.js) read the pages with JavaScript off.

## Before publishing

- Run [the checks](../README.md#checks) and [manual review](demo.md#manual-review) at the root and under the intended hosting path.
- Check the GitHub links while signed out. Core and Research are private during review. Agree on public destinations for the source and both benchmark methods before launch. Review the claims about availability, benchmarks and app privacy.
- Keep the approved email in one place at `support/#support-email`. The privacy page links to `support/#contact`. Confirm mailbox monitoring and support handling with the owner.
- Finalize the publisher and effective date. Verify hosting logs and support handling, including providers, purposes, recipients, retention and deletion. Once each draft is approved, review its notice and indexing policy together. Include only public, indexable canonical URLs in the sitemap and update the tests.
- Keep the [photo credits](sources.md#photo-and-reading-credits). The remaining [depicted-work question](sources.md#depicted-works) concerns the Austin planter’s design. Keep the private original. For public use, document the basis for retaining it or get owner approval to replace or omit the example. If changed, update the display files, reading, credits and hashes together.
- Keep the disabled placeholder free of Apple artwork until the app is available and use of the [official badge](https://developer.apple.com/app-store/marketing/guidelines/) is authorized. At that point, verify the listing URL and update the preview checks with the change.

## After an approved public launch

Check for HTTP 200 without credentials on the canonical homepage, `robots.txt`, `sitemap.xml` and the [share image](../site/assets/images/debrailler-social.png). Check for conflicting `X-Robots-Tag` headers or crawler rules, verify the draft status of both footer links and confirm the share card renders on the intended platforms.
