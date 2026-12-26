// Synthetic white raster and channel-major model outputs, shared with the JS test.
#include <braille_ffi.h>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <vector>

static const char settings[] =
#include "settings.inc"
;
int main(int argc, char **argv) {
    constexpr size_t width = 128, height = 129;
    std::vector<uint8_t> pixels(width * height * 4, 255);
    std::vector<float> maps(9 * 256 * 256);
    if (argc != 2 || std::fread(maps.data(), sizeof(float), maps.size(), stdin) != maps.size()) return 1;
    DBResult result = db_read_printed_oriented(
        pixels.data(), pixels.size(), width, height, DB_SIDE_SINGLE, 0, std::atoi(argv[1]), settings,
        [](void *ptr, const uint8_t *, float *target) {
            std::memcpy(target, ptr, 9 * 256 * 256 * sizeof(float));
            return 0;
        }, nullptr, maps.data());
    if (result.text) std::puts(result.text);
    db_printed_text_free(result.text);
    return result.status;
}
