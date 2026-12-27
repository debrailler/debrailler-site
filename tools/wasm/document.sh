#!/usr/bin/env bash
set -euo pipefail
out="$1"
source_dir="$(dirname "$(realpath "$0")")"
python3 -c 'from pathlib import Path; import json; print(json.dumps(Path("core/Sources/DebraillerInference/Resources/document-settings.json").read_text()))' > settings.inc
python3 "$source_dir/printed-tiles.py" core/native/printed printed_opt
em++ -ffile-prefix-map="$PWD"=/build -std=c++17 -O3 -msimd128 -fexceptions -ffunction-sections -fdata-sections \
    -Icore/core/braille-ffi/include -I. -Icv \
    -Iopencv-5.0.0/modules/{core,imgproc,geometry}/include \
    "$source_dir/document.cpp" printed_opt/*.cpp \
    core/core/target/wasm32-unknown-emscripten/release/libbraille_ffi.a \
    cv/lib/libopencv_{imgproc,geometry,core}.a cv/3rdparty/lib/libzlib.a \
    --no-entry -sMODULARIZE -sEXPORT_ES6 -sENVIRONMENT=web,worker,node -sDYNAMIC_EXECUTION=0 \
    -sEXPORTED_FUNCTIONS=_malloc,_free,_db_text_free,_db_printed_text_free \
    -sEXPORTED_RUNTIME_METHODS=ccall,UTF8ToString,HEAPU8,HEAPU32,HEAPF32 \
    -sALLOW_MEMORY_GROWTH -sMEMORY_GROWTH_GEOMETRIC_CAP=16777216 -sMEMORY_GROWTH_GEOMETRIC_STEP=0.1 -sSTACK_SIZE=2097152 -sASYNCIFY -sASYNCIFY_STACK_SIZE=65536 \
    -o "$out/document.mjs"
