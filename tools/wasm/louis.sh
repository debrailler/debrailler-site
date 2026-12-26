#!/usr/bin/env bash
set -euo pipefail
# Source root mirrors the iOS checkout. Keep the library replaceable independently.
cd "$1"
lib=Vendor/Liblouis/liblouis
emcc "$lib"/*.c -I"$lib/include" -I"$lib" -O3 -Wno-ignored-attributes -flto --no-entry \
  --embed-file Sources/BrailleTranslation/Resources/Tables@/tables \
  -sMODULARIZE -sEXPORT_ES6 -sENVIRONMENT=web,worker,node -sDYNAMIC_EXECUTION=0 \
  -sALLOW_MEMORY_GROWTH -sSTACK_SIZE=1048576 -sINITIAL_MEMORY=8388608 \
  -sEXPORTED_FUNCTIONS=_malloc,_free,_lou_backTranslate,_lou_free,_lou_checkTable \
  -sEXPORTED_RUNTIME_METHODS=HEAPU8,HEAPU32,HEAP32 -o "$2/louis.mjs"
