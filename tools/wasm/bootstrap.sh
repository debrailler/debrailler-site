#!/usr/bin/env bash
# Linux x86_64. All SDKs and source snapshots are private to the build cache.
set -euo pipefail
# Keep concurrent local builds from writing to the same SDK or module.
exec 9>.build.lock
flock 9
tools="$(dirname "$(realpath "$0")")"
core=f67b567a60414d3c4077d3c14d0a7d609d023ea9
ios=0ef596227fa4cfdb5b587f23996eb33804ba9e1b

snapshot() {
  local repo="$1" sha="$2" dir="$3"
  shift 3
  mkdir -p "$dir"
  git -C "$repo" archive "$sha" "$@" | tar -xf - -C "$dir"
}
snapshot "${DEBRAILLER_CORE:-$HOME/projects/debrailler-core}" "$core" core \
  core native/printed Sources/DebraillerInference/Resources Scripts/rust_notices.py Scripts/rust-1.94.1-supplement.txt LICENSE
snapshot "${DEBRAILLER_IOS:-$HOME/projects/debrailler-ios}" "$ios" ios \
  Sources/NaturalSceneCore Sources/BrailleTranslation Sources/PageRectification/Resources/reader-settings.json Vendor/Liblouis LICENSE

sdk() {
  local name="$1" digest="$2" url="$3" installed="$4"
  if [[ ! -f "$name" ]]; then
    curl -fsSL --retry 3 "$url" -o "$name.part"
    echo "$digest  $name.part" | sha256sum --check
    mv "$name.part" "$name"
  fi
  echo "$digest  $name" | sha256sum --check
  if [[ ! -e "$installed" ]]; then tar xf "$name"; fi
}
sdk emsdk.tar.gz af986f9594c68df24a9dc70ba9849eec1e9fbe8ddc2e797d5458cadb58b335b7 \
  https://codeload.github.com/emscripten-core/emsdk/tar.gz/refs/tags/4.0.21 emsdk-4.0.21/emsdk
sdk opencv.tar.gz b0528f5a1d379d59d4701cb28c36e22214cc51cf64594e5b56f2d3e6c0233095 \
  https://codeload.github.com/opencv/opencv/tar.gz/refs/tags/5.0.0 opencv-5.0.0/CMakeLists.txt
sdk rust-std.tar.xz 0eeaa7e1472d08f41f936c166a3f7b461e37457ff092d9bb6aa43a2289ecff77 \
  https://static.rust-lang.org/dist/2026-03-26/rust-std-1.94.1-wasm32-unknown-emscripten.tar.xz rust-std-1.94.1-wasm32-unknown-emscripten/install.sh
sdk swift-linux.tar.gz 8e3d63a3371caad495e694414b9b9a22c5f68c6473077406c7296472a41bc077 \
  https://download.swift.org/swift-6.2-release/ubuntu2404/swift-6.2-RELEASE/swift-6.2-RELEASE-ubuntu24.04.tar.gz swift-6.2-RELEASE-ubuntu24.04/usr/bin/swiftc
sdk swift-sdk.tar.gz fe4e8648309fce86ea522e9e0d1dc48e82df6ba6e5743dbf0c53db8429fb5224 \
  https://download.swift.org/swift-6.2-release/wasm/swift-6.2-RELEASE/swift-6.2-RELEASE_wasm.artifactbundle.tar.gz swift-6.2-RELEASE_wasm.artifactbundle/info.json
if [[ ! -x emsdk-4.0.21/upstream/emscripten/emcc ]]; then
  (cd emsdk-4.0.21 && ./emsdk install 4.0.21 && ./emsdk activate 4.0.21)
fi
export EMSDK_QUIET=1
source emsdk-4.0.21/emsdk_env.sh

mkdir -p out
bash "$tools/rust.sh"
bash "$tools/opencv.sh"
bash "$tools/document.sh" "$PWD/out"
bash "$tools/scene.sh" "$PWD/out"
bash "$tools/louis.sh" "$PWD/ios" "$PWD/out"
python3 "$tools/package.py" "$core" "$ios"
