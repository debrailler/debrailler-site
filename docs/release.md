# Release notes

## Reading accuracy

Research maintains the methods and results for the [paired reader benchmarks](https://github.com/debrailler/debrailler-research/blob/main/docs/COMPARISON.md) and [two single-page ChatGPT comparisons](https://github.com/debrailler/debrailler-research/blob/main/docs/CHATGPT_COMPARISON.md). Keep the comparison photos private. When results change, review the static tables in [index.html](../site/index.html) and the [benchmark checks](../tests/browser/benchmarks.spec.js) together. The browser only contacts GitHub when a visitor follows a link.

## Private preview

Run [the full local preview](../README.md#preview). For an authorized private host, serve only the contents of `node_modules/.pwa-preview/` over HTTPS. Protect the entire preview with HTTP Basic authentication, including metadata, workers, models and notices. During review, anonymous requests should return HTTP 401. Treat access to the private host as access to a downloadable copy of the models. The existing model approvals cover their named Core and iOS uses. Get a distinct decision on the web payload and license review before any release.

Follow [the static hosting checklist](offline.md#static-hosting-checklist). Match [the local server](../tools/pwa/preview.py) on `/app/` and its descendants, including the directory index and worker entry points. Set `Cross-Origin-Opener-Policy: same-origin`, `Cross-Origin-Embedder-Policy: require-corp` and `Cross-Origin-Resource-Policy: same-origin`. Keep camera permission limited to this origin. Preserve the reader CSP and do not inject analytics, transformations or third-party resources. Isolation allows a bounded WASM thread pool. On hosts without isolation, the CPU reader runs on one thread. Keep the homepage, privacy and support routes outside the service worker scope.

The homepage, privacy and support pages have canonical URLs under `https://debrailler.heyimjenya.dev/`. The [privacy](../site/privacy/index.html) and [support](../site/support/index.html) pages carry `noindex` and stay out of the [sitemap](../site/sitemap.xml). The [robots file](../site/robots.txt) only points to the sitemap. Preserve any server-level rules and review [search and training crawler controls](https://developers.openai.com/api/docs/bots) independently before launch.

The homepage identifies the site with [WebSite structured data](https://developers.google.com/search/docs/appearance/site-names). Keep the title, description and sharing tags in sync with the visible product information. The [discovery checks](../tests/browser/discovery.spec.js) read the pages with JavaScript off.

## Check a local update

To test a shell change while the existing loopback preview stays open, keep the current build in place and use the same verified model and decoder inputs. The candidate uses `node_modules/.pwa-candidate/`. The upgrade test expects different app releases with the same model version. It runs on its own temporary port, installs both readers from the old build, waits for the new worker, stops the test server and reopens both readers offline.

```sh
PWA_CANDIDATE=1 npm run build:pwa
(cd node_modules/.pwa-candidate/app/generated/offline/packs/* && sha256sum --check SHA256SUMS)
PWA_CANDIDATE=1 PWA_UPDATE=1 npm run test:pwa
```

After verifying the candidate, a local Linux preview can switch the two directories atomically with `mv --exchange --no-copy -T node_modules/.pwa-candidate node_modules/.pwa-preview` on a supporting filesystem. The same command swaps them back. This leaves the prior preview intact until another candidate build. If a browser still shows the previous reader, let it check for updates online, finish any current scan, close all open reader tabs and reopen the app. The update keeps compatible downloaded readers.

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
