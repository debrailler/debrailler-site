# Release checklist

## Reading accuracy

Research maintains the methods and results for the [paired reader benchmarks](https://github.com/debrailler/debrailler-research/blob/main/docs/COMPARISON.md) and [two single-page ChatGPT comparisons](https://github.com/debrailler/debrailler-research/blob/main/docs/CHATGPT_COMPARISON.md). Keep the comparison photos private. When results change, review the static tables in [index.html](../site/index.html) and the [benchmark checks](../tests/browser/benchmarks.spec.js) together. The browser only contacts GitHub when a visitor follows a link.

## Private preview

Use the [local build](../README.md#build). On an authorized private host, serve only `node_modules/.pwa-preview/` over HTTPS. Protect the entire origin with Basic authentication, including metadata, workers, packs and notices. Send `Cache-Control: private, no-store` and bypass shared caches. After authenticated access, repeat anonymous requests to `/app/`, `/app/sw.js` and a versioned ONNX file. Require 401 and `WWW-Authenticate`. Reviewers can save the models and use the offline cache after disconnecting.

## Static hosting

- Stage `app/generated/offline/packs/<version>/` intact on the same origin. Check `SHA256SUMS`. Never replace bytes under an existing version. Retain prior packs for open tabs and rollback. Include the matching decoder `NOTICE.txt`, `source.tar.gz` and [all reader notices](../site/app/notices/index.html).
- Switch the site, shell, `app/sw.js`, manifest and `app/generated/offline/index.js` together. Revalidate unversioned paths. Roll back the matching set together. Serve original files with HTTP 200, no HTML fallbacks or rewriting. Allow the same-origin `X-Debrailler-Download` request header. Never put credentials in the app.
- Follow the [preview server](../tools/pwa/preview.py) for MIME types, directory indexes, CSP and camera permissions. Scope the worker to `/app/`, excluding the homepage, privacy and support. Keep the app free of analytics and third-party injections. For threaded CPU reads send `Cross-Origin-Opener-Policy: same-origin`, `Cross-Origin-Embedder-Policy: require-corp` and `Cross-Origin-Resource-Policy: same-origin` on all reader routes and worker scripts.
- Keep the original files when using precompressed sidecars. Return the original MIME type, `Content-Encoding: gzip` and `Vary: Accept-Encoding`. Check decompressed bytes against the originals. Serve the source archive as a downloadable gzip file without additional encoding.

## Check a local update

Keep the previous build in `node_modules/.pwa-preview/`. Stage the new shell separately with compatible reader files. The tests install both readers, replace the server on the same origin, wait for the worker and restart offline. Recheck installed readers, preferences, interrupted updates, removal and rollback.

```sh
PWA_CANDIDATE=1 npm run build:pwa
(cd node_modules/.pwa-candidate/app/generated/offline/packs/* && sha256sum --check SHA256SUMS)
PWA_CANDIDATE=1 PWA_UPDATE=1 npm run test:pwa -- upgrade.spec.js startup.spec.js
```

## Before publishing

- Confirm separate approval for distributing web exports and FP16 derivatives. The existing model receipts cover the named Core and iOS artifacts. Review licenses, the [source kit](../tools/wasm/RELINK.txt), [photo credits](sources.md#photo-and-reading-credits) and Austin artwork credit. Update a changed photo, its reading, credits and hash together. Review repository history before changing visibility. Removing files from the current revision leaves earlier commits intact.
- Check privacy and support details with the owner, including publisher, effective date, hosting logs, support handling, providers, purposes, recipients, retention and deletion. Keep the approved email at `support/#support-email` and the privacy contact link to `support/#contact`. Confirm mailbox monitoring.
- Verify canonical URLs, page titles, sharing tags, WebSite data and signed-out GitHub links to source and benchmark methods. Keep iPhone, research and browser results clearly labeled. Review server and crawler rules. Keep privacy and support at `noindex` until launch review. Include only public, indexable canonical URLs in the sitemap.
- Run the [checks](pwa-validation.md) at the root and intended hosting path. Confirm marketing pages request no models and every **Open the web app** link, including Support, opens the local reader in the same tab. Check site-data removal, reinstallation and both offline scans. Verify request destinations and that photos and results stay local.
- Test physical Safari and Home Screen installation, camera permissions, cold offline startup, suspension, storage pressure and repeated full-resolution scans. Include Signs on Asyncify without JSPI. Check [the WebKit memory issue](https://github.com/microsoft/onnxruntime/issues/33563) when updating ORT.
- Target WCAG 2.2 AA. Check keyboard navigation, focus restoration, VoiceOver on iPhone and Mac, narrow screens, 200% text, 400% zoom, forced colors, reduced motion and SVG fallback. Try both demo modes and check that typing and autoplay leave speech uninterrupted. Verify dialog controls, gallery and table labels, dot numbers and language changes without relying on color.

## After an approved public launch

Check for HTTP 200 without credentials on the canonical homepage, `robots.txt`, `sitemap.xml` and the [share image](../site/assets/images/debrailler-social.png). Check for conflicting `X-Robots-Tag` headers or crawler rules, verify both footer links and confirm the share card renders on the intended platforms.
