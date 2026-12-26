#!/usr/bin/env bash
set -euo pipefail
export SOURCE_DATE_EPOCH=1774483200
emcmake cmake -S opencv-5.0.0 -B cv -G Ninja \
  -DCMAKE_BUILD_TYPE=Release -DCMAKE_CXX_FLAGS="-fexceptions -msimd128 -ffile-prefix-map=$PWD=/build" -DCMAKE_C_FLAGS="-msimd128 -ffile-prefix-map=$PWD=/build" \
  -DBUILD_LIST=core,imgproc,geometry -DBUILD_SHARED_LIBS=OFF -DBUILD_TESTS=OFF -DBUILD_PERF_TESTS=OFF \
  -DBUILD_EXAMPLES=OFF -DBUILD_opencv_apps=OFF -DBUILD_opencv_js=OFF -DBUILD_opencv_world=OFF \
  -DWITH_IPP=OFF -DWITH_OPENCL=OFF -DWITH_PTHREADS_PF=OFF -DWITH_ITT=OFF -DWITH_LAPACK=OFF \
  -DWITH_EIGEN=OFF -DWITH_QUIRC=OFF -DWITH_JPEG=OFF -DWITH_PNG=OFF -DWITH_TIFF=OFF -DWITH_OPENEXR=OFF \
  -DWITH_WEBP=OFF -DWITH_ADE=OFF -DWITH_PROTOBUF=OFF -DWITH_FLATBUFFERS=OFF -DWITH_KLEIDICV=OFF \
  -DCPU_BASELINE= -DCPU_DISPATCH= -DWITH_OPENJPEG=OFF -DWITH_JS=OFF -DBUILD_ZLIB=ON -DOPENCV_DOWNLOAD_PATH="$PWD/downloads" -DCMAKE_POLICY_VERSION_MINIMUM=3.5
# Do not ship machine-specific paths or a host build timestamp.
python3 - <<'PY'
from pathlib import Path
p = Path("cv/modules/core/version_string.inc")
p.write_text('"OpenCV 5.0.0 / WebAssembly SIMD / Core, Geometry and Imgproc"\n')
PY
cmake --build cv -j"${DEBRAILLER_JOBS:-6}"
