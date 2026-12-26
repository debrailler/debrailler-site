#!/usr/bin/env bash
set -euo pipefail
export RUSTUP_TOOLCHAIN=1.94.1
sdk="$PWD/rust-std-1.94.1-wasm32-unknown-emscripten/rust-std-wasm32-unknown-emscripten"
export CARGO_TARGET_WASM32_UNKNOWN_EMSCRIPTEN_RUSTFLAGS="--sysroot=$sdk -C panic=abort -C target-feature=+simd128 --remap-path-prefix=${CARGO_HOME:-$HOME/.cargo}=/cargo --remap-path-prefix=$PWD=/build"
cargo build --manifest-path core/core/Cargo.toml --release --locked --target wasm32-unknown-emscripten --package braille-ffi -j3
notices=$(mktemp -d)
trap 'rm -rf -- "$notices"' EXIT
python3 core/Scripts/rust_notices.py --output "$notices/licenses" --target wasm32-unknown-emscripten
mkdir -p rust-notices
cp -R "$notices/licenses/." rust-notices/
