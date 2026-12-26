#!/usr/bin/env bash
set -euo pipefail
tools="$(dirname "$(realpath "$0")")"
python3 "$tools/scene.py"
exports=()
for symbol in scene_begin scene_step scene_end allocate release chinese; do
    exports+=(-Xlinker "--export=$symbol")
done
# Drop per-build module hashes. Otherwise an unchanged Swift module invalidates both offline packs.
bash "$tools/swift.sh" -Xfrontend -disable-incremental-llvm-codegen "${exports[@]}" -module-name SceneBridge "$tools/Bridge.swift" bridge/*.swift -o "$1/scene.wasm"
