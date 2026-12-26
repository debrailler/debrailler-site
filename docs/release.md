# Release notes

## Reading accuracy

Research maintains the methods and results for the [paired reader benchmarks](https://github.com/debrailler/debrailler-research/blob/main/docs/COMPARISON.md) and [two single-page ChatGPT comparisons](https://github.com/debrailler/debrailler-research/blob/main/docs/CHATGPT_COMPARISON.md). Keep the comparison photos private. When results change, review the static tables in [index.html](../site/index.html) and the [benchmark checks](../tests/browser/benchmarks.spec.js) together. The browser only contacts GitHub when a visitor follows a link.

## Private preview

Serve only `site/` on [loopback](../README.md#preview) or behind HTTP Basic authentication. Keep the entire hosted preview protected, including metadata and images. The homepage allows indexing once public. During review, anonymous requests should return HTTP 401.

The homepage, privacy and support pages have canonical URLs under `https://debrailler.heyimjenya.dev/`. The [privacy](../site/privacy/index.html) and [support](../site/support/index.html) pages carry `noindex` and stay out of the [sitemap](../site/sitemap.xml). The [robots file](../site/robots.txt) only points to the sitemap. Preserve any server-level rules and review [search and training crawler controls](https://developers.openai.com/api/docs/bots) independently before launch.

The homepage identifies the site with [WebSite structured data](https://developers.google.com/search/docs/appearance/site-names). Keep the title, description and sharing tags in sync with the visible product information. The [discovery checks](../tests/browser/discovery.spec.js) read the pages with JavaScript off.

## Before publishing

- Run [the checks](../README.md#checks) and [manual review](demo.md#manual-review) at the root and under the intended hosting path.
- Check the GitHub links while signed out. Core and Research are private during review. Agree on public destinations for the source and both benchmark methods before launch. Label the original iPhone timings and research runs separately from any future browser measurements. Review the claims about availability, benchmarks and app privacy.
- Keep the approved email in one place at `support/#support-email`. The privacy page links to `support/#contact`. Confirm mailbox monitoring and support handling with the owner.
- Finalize the publisher and effective date. Verify hosting logs and support handling, including providers, purposes, recipients, retention and deletion. Keep `noindex` on both pages until launch and review each page’s indexing policy then. Include only public, indexable canonical URLs in the sitemap and update the tests.
- Keep the [photo credits](sources.md#photo-and-reading-credits). Preserve the approved Austin artwork credit alongside the photograph. If an example changes, update its display file, reading, credits and hash together.
- Check every **Open the web app** link with the real app present, including from Support and under a nested base path. Each must land on the local `app/` route in the same tab. Verify the app separately with JavaScript enabled, including a model download, an offline reload and a scan in each reader. The marketing pages should load without requesting any model files.
- Keep the offline setup, photo handling, supported codes and install instructions consistent with the web app. Verify that only site and model requests reach the host while scanning. Test clearing site data and downloading a reader again.

## After an approved public launch

Check for HTTP 200 without credentials on the canonical homepage, `robots.txt`, `sitemap.xml` and the [share image](../site/assets/images/debrailler-social.png). Check for conflicting `X-Robots-Tag` headers or crawler rules, verify both footer links and confirm the share card renders on the intended platforms.
