#!/usr/bin/env bash
# Native oracles. Run after building the WASM bundle.
set -euo pipefail
testdir="$(dirname "$(realpath "$0")")"
cd "${DEBRAILLER_WASM_CACHE:-$testdir/../.build}"
mkdir -p reference
export RUSTUP_TOOLCHAIN=1.94.1
cargo build -j3 --locked --release --manifest-path core/core/Cargo.toml -p braille-ffi
python3 "$testdir/../printed-tiles.py" core/native/printed printed_opt_ref
g++ -std=c++17 -O2 -I. -Icore/core/braille-ffi/include $(pkg-config --cflags opencv5) \
  "$testdir/native.cpp" printed_opt_ref/*.cpp core/core/target/release/libbraille_ffi.a \
  -lopencv_geometry -lopencv_imgproc -lopencv_core -o reference/document
rm -rf printed_opt_ref

export LD_LIBRARY_PATH="$PWD/swift-compat${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}"
lib="$PWD/ios/Vendor/Liblouis/liblouis"
echo "module CLouis { header \"$lib/include/liblouis.h\" export * }" > reference/module.modulemap
ln -sfn "$PWD/ios/Sources/BrailleTranslation/Resources/Tables" reference/Tables
(cd reference && cc -O2 -I"$lib/include" -I"$lib" -c "$lib"/*.c)
swift-6.2-RELEASE-ubuntu24.04/usr/bin/swiftc -O -Ireference -parse-as-library \
  "$testdir/Native.swift" "$testdir/../Bridge.swift" ios/Sources/NaturalSceneCore/*.swift \
  ios/Sources/BrailleTranslation/BrailleTranslator.swift bridge/ChineseBraille.swift \
  reference/*.o -o reference/ios
