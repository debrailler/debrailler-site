// SPDX-License-Identifier: MIT
#include <braille_ffi.h>
#include <emscripten.h>
#include <cstdlib>

static constexpr char settings[] =
#include "settings.inc"
;

// Keep one native stack alive while awaiting an ORT worker's promise. Errors
// cross the C boundary as the existing nonzero tile-provider status.
EM_ASYNC_JS(int, inferTile, (const uint8_t *input, float *maps), {
    return await Module['infer'](input, maps);
});
EM_JS(void, updateProgress, (double fraction), {
    Module['progress'](fraction);
});

extern "C" {
EMSCRIPTEN_KEEPALIVE int readPage(const uint8_t *rgba, int width, int height, int side, int fullSheet,
                                   int turns, DBResult *output) {
    *output = db_read_printed_oriented(
        rgba, size_t(width) * height * 4, width, height, side, fullSheet, turns, settings,
        [](void *, const uint8_t *input, float *maps) { return inferTile(input, maps); },
        [](void *, double fraction) { updateProgress(fraction); }, nullptr);
    return output->status;
}

EMSCRIPTEN_KEEPALIVE int decodeMaps(const float *maps, size_t count, int cw, int ch,
                                    int width, int height, double pitch, DBResult *output) {
    *output = db_decode_printed_base(maps, count, cw, ch, width, height, pitch);
    return output->status;
}
}
