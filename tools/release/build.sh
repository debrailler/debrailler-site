#!/usr/bin/env bash
# Build the committed Site in a fresh checkout. Publish no files until its archive passes.
set -euo pipefail
umask 022
export LC_ALL=C.UTF-8 TZ=UTC GIT_NO_REPLACE_OBJECTS=1
cd "$(dirname "$0")/../.."
assets=$(realpath "${1:?Usage: bash tools/release/build.sh CORE_ASSETS NEW_OUTPUT_DIRECTORY}")
output=$(realpath -m "${2:?Specify a new output directory}")
[[ ! -e "$output" ]] || { echo "Output already exists" >&2; exit 1; }
export DEBRAILLER_CORE="$(realpath "${DEBRAILLER_CORE:-$HOME/projects/debrailler-core}")"
export DEBRAILLER_IOS="$(realpath "${DEBRAILLER_IOS:-$HOME/projects/debrailler-ios}")"
git diff --quiet HEAD -- || { echo "Commit Site changes before building" >&2; exit 1; }
sha=$(git rev-parse HEAD)
test "$(node -p 'process.versions.node')" = "24.14.1" || { echo "Use Node 24.14.1" >&2; exit 1; }
scratch=$(mktemp -d)
trap 'rm -rf -- "$scratch"' EXIT
git clone --quiet --no-local --depth 1 --no-tags . "$scratch/site"
cd "$scratch/site"
test "$(git rev-parse HEAD)" = "$sha"
python3 tools/release/inputs.py "$assets" --stage "$scratch/data"
export DEBRAILLER_MODELS_DIR="$scratch/models" DEBRAILLER_WASM_CACHE="$scratch/decoder"
# Optional download cache only. bootstrap.sh hashes each archive before extracting it.
if [[ -n "${DEBRAILLER_SDK_ARCHIVES:-}" ]]; then
  mkdir "$DEBRAILLER_WASM_CACHE"
  cp "$DEBRAILLER_SDK_ARCHIVES"/{emsdk.tar.gz,opencv.tar.gz,rust-std.tar.xz,swift-linux.tar.gz,swift-sdk.tar.gz} "$DEBRAILLER_WASM_CACHE/"
fi

uv venv --python 3.13.14 "$scratch/export"
uv pip sync --python "$scratch/export/bin/python" --torch-backend=cpu --only-binary=:all: tools/release/requirements.txt
"$scratch/export/bin/python" tools/inference/export.py --core "$DEBRAILLER_CORE" \
  --research "$assets/debrailler-model-source-v0.2.0-rc.2.zip" \
  --checkpoints "$scratch/data/pytorch" --document "$scratch/data/onnx/HybridBraille.onnx" \
  --out "$DEBRAILLER_MODELS_DIR"

npm ci --no-fund --no-audit
unset PWA_CANDIDATE PWA_GPU PWA_NO_ISOLATION
echo "Compiling the readers and creating the offline pack at $sha"
npm run build:pwa > "$scratch/build.log" 2>&1 || { tail -100 "$scratch/build.log"; exit 1; }
tail -6 "$scratch/build.log"
python3 -B tools/release/package.py "$assets"

bundle="$scratch/downloads"
mkdir "$bundle"
name="debrailler-site-$sha.tar.gz"
tar --sort=name --format=gnu --owner=0 --group=0 --numeric-owner --mtime=@0 \
  --mode=u+rwX,go+rX,go-w -C node_modules/.pwa-preview -cf - . | gzip -n -9 > "$bundle/$name"
(cd "$bundle" && sha256sum "$name" > SHA256SUMS && sha256sum --check SHA256SUMS)
candidate=node_modules/.pwa-candidate
mkdir "$candidate"
tar -xzf "$bundle/$name" -C "$candidate"
(cd "$candidate"/app/generated/offline/packs/* && sha256sum --check SHA256SUMS)
npm exec -- playwright install --only-shell chromium
npm exec -- playwright test --config tools/release/playwright.config.js
mkdir "$output"
cp "$bundle/$name" "$bundle/SHA256SUMS" "$output/"
(cd "$output" && sha256sum --check SHA256SUMS && cat SHA256SUMS)
