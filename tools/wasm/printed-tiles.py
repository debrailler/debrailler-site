"""Apply benchmark-verified mobile tile-pruning optimizations to a staged printed-reader copy.

The original three optimizations were benchmarked on field-page.webp and
119 labeled inputs (32 private, 6 negative, 81 public) using the printed checkpoint:
  - Private (unknown): CER 1.69% -> 1.59% (-11 edits, p90 5.95% -> 5.10%), 0 pages >1 pp, 0 neg FP
  - Private (double):  -71 edits better; Private (single): 0 delta
  - Public  (unknown): CER 0.41% -> 0.42% (+1 edit / ~30.5k chars, p90 1.10% -> 1.01%), 0 pages >1 pp
  - Tile count: Private avg 25.7 -> 17.0 (-34%), Public avg 35.0 -> 16.8 (-52%), field-page 38 -> 17 (-55%)
"""

from pathlib import Path
import shutil
import sys


def replace_once(text: str, old: str, new: str, label: str) -> str:
    if text.count(old) != 1:
        raise SystemExit(f"Expected exactly 1 match for {label}, found {text.count(old)}")
    return text.replace(old, new, 1)


def main() -> None:
    src = Path(sys.argv[1])
    dst = Path(sys.argv[2])
    if dst.exists():
        shutil.rmtree(dst)
    shutil.copytree(src, dst)

    # 1. Early-exit probePitch when 1x scale already scores confidently (>= 0.60 across >= 2 regions).
    pitch = dst / "pitch.cpp"
    pitch.write_text(
        replace_once(
            pitch.read_text(),
            """    for (int f = 0; f < 3; f++) {
        for (int flip = 0; flip <= (side != DB_SIDE_DOUBLE); flip++) {""",
            """    for (int f = 0; f < 3; f++) {
        if (f > 0 && scores[0] >= 0.60 && (scores[0] >= 1.0 - cfg.min_gain || regions[0] >= 2)) {
            break;
        }
        for (int flip = 0; flip <= (side != DB_SIDE_DOUBLE); flip++) {
            if (f == 0 && flip == 1 && scores[0] >= 0.60 &&
                (scores[0] >= 1.0 - cfg.min_gain || regions[0] >= 2)) {
                break;
            }""",
            "probePitch loop",
        )
    )

    # 2. Gate vertical reflection pass to pages without clear top-lit majority (f.above < 0.55),
    #    and use the 2 complementary fusion views {0.8x, 1.0x mirror} in combine().
    views = dst / "views.cpp"
    vtext = views.read_text()
    vtext = replace_once(
        vtext,
        """    for (auto [scale, mirror] : std::array<std::pair<double, bool>, 4>{{{doc.fusion.medium_scale, false},
                                                                        {doc.fusion.small_scale, true},
                                                                        {1., true},
                                                                        {doc.fusion.large_scale, false}}}) {""",
        """    for (auto [scale, mirror] : std::array<std::pair<double, bool>, 2>{{{doc.fusion.medium_scale, false},
                                                                        {1., true}}}) {""",
        "combine views",
    )
    vtext = replace_once(
        vtext,
        "cv::pow(total[ch] / 5, 1. / 3, total[ch]);",
        "cv::pow(total[ch] / 3, 1. / 3, total[ch]);",
        "combine cubic divisor",
    )
    vtext = replace_once(
        vtext,
        """        } else if (side != DB_SIDE_DOUBLE &&
                   (f.above < 1 - r.mixed_minority || f.coherence < r.reflect_coherence)) {""",
        """        } else if (side != DB_SIDE_DOUBLE && f.above < 0.55) {""",
        "reflection lighting gate",
    )

    # 3. Cap overlap at 128 px while preserving Core's settings and ABI.
    reader = dst / "reader.cpp"
    rtext = replace_once(
        reader.read_text(),
        "doc.reader.tile_overlap_px",
        "std::min(doc.reader.tile_overlap_px, 128)",
        "tile overlap cap",
    )

    # 4. For modest rasters, let the first full view verify the estimated pitch.
    # A probe mosaic can miss sparse text entirely. Reuse this view even when
    # the usual probes run, provided they confirm the same pitch.
    header = dst / "reader.hpp"
    old = "readViews(const cv::Mat &rgb, double initial, PitchChoice choice,"
    new = "readViews(const cv::Mat &rgb, double initial, cv::Mat gray, const Predict &tile,"
    header.write_text(replace_once(header.read_text(), old, new, "view declaration"))
    vtext = replace_once(vtext, old, new, "view definition")
    rtext = replace_once(
        rtext,
        """            auto choice = probePitch(image, gray, initial, side, tile, doc.probe);
            gray.release();
            report(.25);
            return readViews(image, initial, choice, side, doc, odds,""",
        """            return readViews(image, initial, std::move(gray), tile, side, doc, odds,""",
        "defer pitch probes",
    )
    vtext = replace_once(
        vtext,
        """    double pitch = choice.pitch;
    auto native = resizePage(rgb, pitch, doc.reader.max_edge_px);
    auto maps = forward(native);""",
        """    cv::Mat native;
    Maps maps;
    PitchChoice choice{initial, 0};
    // Keep probes first for very coarse pitch estimates (a single tile)
    // and for large rasters. Bound speculative work to a 2 x 3 tile grid.
    constexpr int stride = DB_TILE_RGB_SIZE - 128;
    const double scaleAtPitch = 16. / initial;
    const double longEdge = std::max(rgb.cols, rgb.rows) * scaleAtPitch;
    const double shortEdge = std::min(rgb.cols, rgb.rows) * scaleAtPitch;
    bool confident = false;
    if (longEdge > DB_TILE_RGB_SIZE + 4 && shortEdge <= DB_TILE_RGB_SIZE + stride - 4 &&
        longEdge <= DB_TILE_RGB_SIZE + 2 * stride - 4) {
        native = resizePage(rgb, initial, doc.reader.max_edge_px);
        maps = forward(native);
        // Require strong bits even in the bottom decile, plus a clear majority
        // of dot neighbors at the expected spacing. Otherwise probe all scales.
        auto peaks = cellsAt(maps, doc.fusion.center_floor);
        confident = peaks.quality.size() >= 24 && quantile(peaks.quality, .1) >= .65 &&
                    geometryScore(maps, cfg).value_or(0) >= .55;
    }
    if (!confident) choice = probePitch(rgb, gray, initial, side, tile, cfg);
    gray.release();
    progress(.25);
    double pitch = choice.pitch;
    if (native.empty() || pitch != initial) {
        maps = {};
        native.release();
        native = resizePage(rgb, pitch, doc.reader.max_edge_px);
        maps = forward(native);
    }""",
        "reuse the base view",
    )
    # 5. A double-sided page can produce strong but inverted cells from the
    # opposite face. Only consider a lower retry cutoff on explicitly single-
    # sided pages with good geometry and consistent top lighting.
    header.write_text(
        replace_once(
            header.read_text(),
            "    bool registered = false;",
            "    bool registered = false;\n    bool clearFront = false;",
            "orientation guard",
        )
    )
    vtext = replace_once(
        vtext,
        "    page.verificationSign = mixed ? sign : 0;",
        """    page.verificationSign = mixed ? sign : 0;
    page.clearFront = side == DB_SIDE_SINGLE && confident && magnified && !view.reflected &&
                      field && field->above >= .95;""",
        "single-face evidence",
    )
    views.write_text(vtext)

    rtext = replace_once(
        rtext,
        "static bool diverse(const Page &page)",
        "static bool diverse(const Page &page, int minimum = minOrientationPatterns)",
        "orientation diversity threshold",
    )
    rtext = replace_once(
        rtext,
        "std::count(seen.begin(), seen.end(), true) >= minOrientationPatterns",
        "std::count(seen.begin(), seen.end(), true) >= minimum",
        "orientation pattern count",
    )
    rtext = replace_once(
        rtext,
        "if (initial < std::log(confidentUpright) * page.cells.size()) {",
        """bool strong = page.clearFront && page.cells.size() >= 3 * minOrientationCells &&
                      diverse(page, 3 * minOrientationPatterns) &&
                      std::all_of(page.cells.begin(), page.cells.end(), [](const Cell &c) { return c.score >= .6; });
        if (initial < std::log(strong ? 2. : confidentUpright) * page.cells.size()) {""",
        "confidence for upright pages",
    )
    reader.write_text(rtext)


if __name__ == "__main__":
    main()
