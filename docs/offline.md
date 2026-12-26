# Offline reader

Open `/app/` over HTTPS or loopback HTTP. Choose Document or Signs and tap Download. Wait for **ready offline** before disconnecting. Chrome can offer its native install prompt on a button press. On iPhone and iPad, use Share and Add to Home Screen in Safari. For a first online test, Safari alone is enough. If you want both readers offline in the Home Screen app, install it first, launch it from the new icon and download Document and Signs in its Settings. Confirm both show ready offline there because the installed app may have separate storage.

## Building the static files

Use the approved local exports described in [the inference notes](pwa-inference.md) and the [decoder build](../tools/wasm/README.md). Keep weights, SDKs and private artifacts out of Git. The install and maskable PNGs are 512 px renderings of the original 1024 px iOS artwork. The maskable version keeps a 24 px border of mirrored paper around the 464 px design. The 192 px icon is unchanged.

```sh
# In a separate clean checkout, point to verified inputs outside node_modules.
# The model directory must contain printed, stage1, factorized and hybrid .onnx files.
export DEBRAILLER_MODELS_DIR=/path/to/verified/models
# The decoder cache contains complete.json and out/ from the pinned build.
export DEBRAILLER_WASM_CACHE=/path/to/verified/decoder-cache
npm ci
npm run build:pwa
(cd node_modules/.pwa-preview/app/generated/offline/packs/* && sha256sum --check SHA256SUMS)
npm run preview
```

Open [the reader](http://127.0.0.1:4173/app/) or follow a landing page CTA. The final build step calls `buildOffline()` in [build.mjs](../tools/offline/build.mjs) after inference and decoder staging. It lists exact reader byte totals for CPU and GPU. `SHA256SUMS` covers the manifest and every pack file. The manifest directory name hashes the canonical build contents before the version field is added. Every file entry has its exact byte length, full SHA-256 in hex, and ordered SHA-256 digests in base64 for 1 MiB blocks, including the final short block.

## Static hosting checklist

1. Use only the checked preview output under `node_modules/.pwa-preview/`. The Git checkout includes build inputs and is unsuitable for upload. Keep trial deployments private. Confirm distribution permissions before any public release. The reader needs no runtime GitHub or CDN access. A private GitHub branch or release URL requires authorization and may redirect. Never embed credentials or personal access tokens in the app.
2. Stage `app/generated/offline/packs/<version>/` intact on the app origin. Verify its checksums before publishing the rest. Never overwrite an existing version with different bytes. Retain prior directories for open readers and rollback. Include `app/generated/decoder/NOTICE.txt`, the corresponding source archive and all app notices.
3. Switch the rest of the site together, including `app/sw.js`, `app/generated/offline/index.js`, the manifest and the shell. Revalidate unversioned paths, especially both worker scripts. Serve original bytes without rewriting or HTML fallbacks. Use JavaScript MIME types for JS and MJS, `application/wasm` for WASM and `application/manifest+json` for the web manifest. Return 200 for complete files. Allow the same-origin `X-Debrailler-Download` request header. A private preview can use existing same-origin credentials. Keep shared proxies from caching private responses.
4. Support HTTPS, the `/app/` directory index, and the worker's default scope. Leave the marketing root outside its scope. For threaded CPU execution, serve all app paths including the worker and pack with `Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Embedder-Policy: require-corp`. To roll back, restore the matching shell and index together with the previous pack. Test a new browser profile as well as an upgrade before switching anything public.

For a private deployment, protect the entire origin including the manifest, worker scripts, notices and versioned reader files. Send `Cache-Control: private, no-store` and bypass shared proxy and CDN caches. Omit `public` and `s-maxage` on protected responses. After authenticated use, repeat GET requests for `/app/`, `/app/sw.js` and one versioned ONNX file without credentials. With Basic Auth each should still return 401 and `WWW-Authenticate`. A login page with a 200 status is unsuitable for asset requests. The manifest uses credentialed fetches. The service worker and reader requests use the same origin. Safari may prompt again in a new browser session or in an installed app. The local offline cache remains available on that device without contacting the server.

A stalled browser lookup, registration or update offers Retry after ten seconds without completing that step. Installation and activation have separate waits for worker state changes. Retry rechecks the installation without fetching a reader pack. If the browser itself is still blocked, reopen the app or restart the browser before trying again. Preserve site data to retain installed readers.

The build also creates deterministic gzip sidecars for text files of at least 512 bytes. The local preview serves them to clients accepting gzip. On a static host with precompressed file support, enable gzip negotiation (for example, `gzip_static on` with `gzip_vary on` on nginx). Return `Content-Encoding: gzip`, `Vary: Accept-Encoding` and the original MIME type. Keep identity files alongside the sidecars. Other hosts can serve originals or compress dynamically. Verify both responses decompress to the same bytes. Serve the Liblouis source archive as a downloadable gzip file with no extra content encoding.

## Storage and updates

The worker installs only the checked shell, manifest, icon, fonts and credits. It never caches arbitrary requests, photos, results or uploads. The server sees requests for static resources. The app does not send telemetry.

`getStatus(reader)` checks the active worker, its shell, a committed receipt and every required cache entry. `prepare(reader, {signal, onProgress})` returns the verified absolute URLs, byte counts and local phase timings. A hardware WebGPU reader includes its WASM fallback. CPU-only clients skip the WebGPU runtime. Both include the appropriate decoder and translation tables.

Before offering a download, the reader checks module workers, canvas drawing, bitmap decoding and WASM SIMD. A worker checks the hardware adapter and a real WebAssembly promise round trip. The chosen GPU triplet must run an ONNX Runtime smoke test before the receipt includes it. JSPI and Asyncify are alternatives. Only a manual install or repair can download assets. A new shell reuses compatible old CPU and Asyncify receipts by SHA-256 even if the pack version changes. The active plan is checked again for each scan. A missing GPU file leaves the CPU reader usable, and a failed scan on the installed GPU runtime retries in a fresh CPU worker.

An explicit `prepare(reader, {backend: "webgpu"})` stages only missing objects for the preferred variant, inside the reader write lock. A failed optional upgrade preserves the previous usable receipt. `openReader(reader)` is read-only. A model rejected by SRI is checked against the manifest blocks before discarding a damaged cache entry. See [runtime validation](pwa-runtime-validation.md) for byte totals and upgrade tests.

Downloads are sequential. A single stream feeds Cache Storage with backpressure after block verification. No clone, tee, parallel digest buffer or persistent HTTP cache copy is needed. A completed file has one cache key per SHA-256 across readers and versions. An interrupted file is discarded. Retrying reuses completed files. On a fresh installation the CPU files get their own space check and atomic receipt first. The optional GPU files are then checked and committed separately. Cancellation during this second step keeps the CPU reader. A missing receipt with all CPU files cached can be restored using **Finish setup** offline. Quota estimates are advisory. The browser can decline persistence or evict data. Free storage, remove an unused reader or reconnect and retry. Removing a reader keeps assets used by the other installed reader.

The new worker waits until older tabs close. A failed pack update preserves the last verified receipt and files for rollback. The new shell requires its own compatible assets before declaring readiness. After a successful replacement the reader collects obsolete assets after active scans finish, preserving both receipts. Browsers without Web Locks retain old assets until manual removal. Readiness checks use stored verification metadata and presence. They do not rehash entire models on every UI refresh.

## Reloading and updating

For offline use, open the installed app or navigate to `/app/` normally. Chromium’s forced reload (Ctrl+Shift+R) asks the server for the page even if the reader is installed. Offline, that navigation can fail before the app runs. Reopen the app normally. An error on a forced navigation does not mean the browser deleted the models.

On a forced online reload the registration can be active while the page has no controller. The worker checks the same-origin release index against its installed copy before reclaiming the page. A different release goes through the normal worker update process. If you see a waiting update, finish any scans and close the other reader tabs. The updated tab rechecks readiness automatically. A reader is eligible for **ready offline** only after its controller, shell, receipt and required objects pass their checks. A normal controlled startup needs no network response. The browser can still check for worker updates in the background.

Startup checks each object's stored verification headers, MIME type and length. Model fetches also use the pinned SHA-256 integrity values at recognition time. Runtime startup and model reads happen separately from the status check. A new installation without a saved reader may take an extra 350 ms to retry hardware discovery before showing a download size.

## Verification

`npm test` checks deterministic generation and immutability. `npx playwright test --config tests/browser offline.spec.js` uses temporary synthetic bytes and a loopback server to exercise streaming, corruption, cancellation, quota, concurrent tabs, eviction, upgrades, install events, reader removal and cold opening a new tab offline. Run the integrated PWA tests against a full build for browser-process restart and actual inference. Test real iOS installation and storage separately on a device.

Run `npm run test:pwa -- startup.spec.js` on the complete local preview to exercise Chromium’s normal and forced navigation, verify model responses during real scans in the same tab, and reopen the profile offline with the server stopped. For an upgrade, keep the previous build in `node_modules/.pwa-preview`, stage the new shell with the same pack using `PWA_CANDIDATE=1 node tools/pwa/build.mjs`, and run `PWA_UPDATE=1 npm run test:pwa -- startup.spec.js upgrade.spec.js`. The tests use private temporary origins. Their timing and byte counts stay in the test process.
