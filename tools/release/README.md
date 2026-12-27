# Static Site archive

From a clean Site commit on Linux x86-64, use Node 24.14.1, uv 0.12.23, Python 3.11+, the [decoder prerequisites](../wasm/README.md#build) and Playwright's Chromium system libraries. Allow at least 12 GiB on the temporary volume. The build downloads SDKs and dependencies. It reads pinned Git objects from `DEBRAILLER_CORE` and `DEBRAILLER_IOS` (default clones under `~/projects/`).

```sh
# Start with the complete verified Core release directory, including SHA256SUMS.
bash tools/release/build.sh /path/to/core-assets /path/to/new-downloads
cd /path/to/new-downloads
sha256sum --check SHA256SUMS
mkdir www
tar -xzf debrailler-site-*.tar.gz -C www
cat www/build.json
```

Use a new output directory for each build. Compare the archives with `cmp` for two builds of the same commit. To stage the assets from GitHub instead, run `python3 tools/release/inputs.py /path/to/core-assets --download published` first. Use `--download draft` only for private review with existing authorized GitHub CLI access. Published mode checks the actual tag commit. Draft mode checks the release ID and target because the tag may not exist yet.

The builder verifies the pinned checksum list, exact asset set, model archive members and source revisions. It copies Document ONNX, exports three Signs models from the frozen source and checkpoints and derives four FP16 models. The Site build verifies all eight against `models.js`. It compiles fresh decoders, checks the Liblouis source kit and reopens the extracted reader offline in Chromium with the server stopped. Only the tested archive and its checksum leave the temporary checkout.

## GitHub Actions

Run **Build static Site** manually on `main`. Choose **draft** only in the private Site repository. Private inputs need an already authorized `DEBRAILLER_INPUTS_READ` Actions secret with access to the Core release (including its draft if selected) and read access to both source repositories. The Site token alone cannot read those private repositories. Without that identity, use the staged command above. Once the inputs are public, choose **published**. Download the run artifact and unpack the outer ZIP before verifying the checksum.

The workflow has read-only repository permissions. Creating a release, approving distribution of the web models and deploying to a host are separate decisions. Keep private builds access-controlled.

## Self-hosting

Serve the extracted tree at the HTTPS origin root with directory indexes. Preserve `/app/` as the worker scope. Serve `.js` and `.mjs` as `text/javascript`, `.wasm` as `application/wasm`, `.onnx` as `application/octet-stream` and `.webmanifest` as `application/manifest+json`. For negotiated gzip sidecars preserve the original type, `Content-Encoding: gzip` and `Vary: Accept-Encoding`. Serve `source.tar.gz` as a downloadable gzip archive.

Apply `Cross-Origin-Opener-Policy: same-origin`, `Cross-Origin-Embedder-Policy: require-corp` and `Cross-Origin-Resource-Policy: same-origin` across `/app/`, including worker scripts. Revalidate mutable files with `Cache-Control: no-cache`, especially HTML, `build.json`, `/app/sw.js` and `/app/generated/offline/index.js`. Only `/app/generated/offline/packs/<hash>/` can use `max-age=31536000, immutable`. Keep private caches private. Preserve the CSP, notices and relinking sources. Disable response rewriting and analytics.
