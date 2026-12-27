"""Apply benchmark-verified mobile tile-pruning optimizations to a staged printed-reader copy.

Benchmarked across 119 labeled pages (32 private, 6 negative, 81 public) plus field-page.webp
against the production printed checkpoint:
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
    views.write_text(vtext)

    # 3. Cap tile overlap at 128 px (half of 256 px) to eliminate redundant tile strips on large pages
    #    while preserving document-settings.json compatibility with Rust db_printed_settings_match.
    reader = dst / "reader.cpp"
    reader.write_text(
        replace_once(
            reader.read_text(),
            "doc.reader.tile_overlap_px",
            "std::min(doc.reader.tile_overlap_px, 128)",
            "tile overlap cap",
        )
    )


if __name__ == "__main__":
    main()
