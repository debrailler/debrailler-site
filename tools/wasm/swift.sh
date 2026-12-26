#!/usr/bin/env bash
set -euo pipefail
swift="$PWD/swift-6.2-RELEASE-ubuntu24.04/usr/bin"
sdk="$PWD/swift-6.2-RELEASE_wasm.artifactbundle/swift-6.2-RELEASE_wasm/wasm32-unknown-wasip1"
mkdir -p swift-compat
if [ ! -e /usr/lib/libncurses.so.6 ] && [ -f /usr/lib/libncursesw.so.6 ]; then
  ln -sf /usr/lib/libncursesw.so.6 swift-compat/libncurses.so.6
fi
mkdir -p "$swift/../lib/clang/17/lib/wasm32-unknown-wasip1"
ln -sf "$sdk/swift.xctoolchain/usr/lib/clang/lib/wasip1/libclang_rt.builtins-wasm32.a" "$swift/../lib/clang/17/lib/wasm32-unknown-wasip1/libclang_rt.builtins.a"
ln -sf "$swift/clang" swift-compat/clang
ln -sf "$PWD/emsdk-4.0.21/upstream/bin/wasm-ld" swift-compat/wasm-ld
export LD_LIBRARY_PATH="$PWD/swift-compat${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}"
"$swift/swiftc" -Osize -whole-module-optimization -target wasm32-unknown-wasip1 \
  -sdk "$sdk/WASI.sdk" -resource-dir "$sdk/swift.xctoolchain/usr/lib/swift_static" \
  -static-stdlib -parse-as-library -Xclang-linker -mexec-model=reactor \
  -tools-directory "$PWD/swift-compat" -Xlinker --global-base=1048576 -Xlinker -z -Xlinker stack-size=1048576 -Xlinker --strip-all "$@"
