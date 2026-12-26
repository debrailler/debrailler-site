#!/usr/bin/env bash
# Verify what a recipient gets, independent of the original source checkouts.
set -euo pipefail
tools="$(dirname "$(realpath "$0")")/.."
cache="${DEBRAILLER_WASM_CACHE:-$tools/.build}"
artifacts="$tools/../../site/app/generated/decoder"
tmp="$(mktemp -d)"
trap 'rm -rf -- "$tmp"' EXIT
export EMSDK_QUIET=1
source "$cache/emsdk-4.0.21/emsdk_env.sh"
tar xf "$artifacts/source.tar.gz" -C "$tmp"
cd "$tmp/debrailler-liblouis"
mkdir -p app/generated/decoder
bash louis.sh "$PWD" "$PWD/app/generated/decoder"
cmp app/generated/decoder/louis.wasm "$artifacts/louis.wasm"
cmp app/generated/decoder/louis.mjs "$artifacts/louis.mjs"
node --input-type=module <<'JS'
import assert from "node:assert/strict";
import {translate} from "./app/engine/decoder/index.js";
assert.equal(await translate("⠃","englishContracted"), "but");
JS
