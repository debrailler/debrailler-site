"""Assemble the actual module notices and a reproducible Liblouis source kit."""
import gzip
import io
from pathlib import Path
import re
import sys
import tarfile

tools = Path(__file__).resolve().parent
engine = tools.parents[1] / "site/app/engine/decoder"
ios = Path("ios")
resources = ios / "Sources/BrailleTranslation/Resources"
em = Path("emsdk-4.0.21/upstream/emscripten")
cv = Path("opencv-5.0.0")
out = Path("out")
core_sha, ios_sha = sys.argv[1:]
notices = [f"""Debrailler browser readers
Copyright (c) 2026 Debrailler Contributors

Back-translation uses Liblouis 3.39.0 under the GNU LGPL version 2.1 or later.
Download source.tar.gz beside this file for the corresponding sources, tables,
and instructions for rebuilding and using a modified library. You may modify
the work for your own use and reverse engineer it to debug those modifications.

Core (Rust / C++) {core_sha}
https://github.com/debrailler/debrailler-core
iOS (Swift / Liblouis / calibration) {ios_sha}
https://github.com/debrailler/debrailler-ios
The WebAssembly adapters compile the iOS scene and Chinese readers with a
static settings initializer and without the optional Hanzi dictionary.
Swift 6.2 and WASI, Rust 1.94.1, Emscripten 4.0.21 and OpenCV 5.0.0.
"""]

def notice(label, path):
    notices.append(f"\n===== {label} =====\n\n{path.read_text().strip()}\n")

notice("Liblouis", resources / "Liblouis-NOTICES.txt")
notice("LGPL 2.1", resources / "Liblouis-LICENSE.txt")
notice("Debrailler Core and iOS", ios / "LICENSE")
assert (ios / "LICENSE").read_bytes() == Path("core/LICENSE").read_bytes()
notice("OpenCV", cv / "LICENSE")
notices.append((cv / "modules/core/include/opencv2/core.hpp").read_text().split("//M*/")[0] + "//M*/\n")
notice("OpenCV bundled zlib", cv / "3rdparty/zlib/LICENSE")
notice("Swift runtime", Path("swift-6.2-RELEASE-ubuntu24.04/usr/share/swift/LICENSE.txt"))
for filename in ["LICENSE", "AUTHORS", "system/lib/libc/musl/COPYRIGHT", "system/lib/libcxx/CREDITS.TXT",
                 "system/lib/compiler-rt/LICENSE.TXT", "system/lib/libcxxabi/LICENSE.TXT",
                 "system/lib/libcxx/LICENSE.TXT"]:
    notice(f"Emscripten / {filename}", em / filename)
# Preserve upstream copyright pages in plain-text form, with no active HTML.
for path in sorted(Path("rust-notices").rglob("*")):
    if path.is_file():
        notice(str(path).replace("rust-ios/", "rust-wasm/"), path)
(out / "NOTICE.txt").write_text("\n".join(notices))

tables = {f.name: f for f in (resources / "Tables").iterdir()}
roots = re.findall(r'"([^"]+\.(?:ctb|utb))"', (engine / "translation.js").read_text())
visited = set()
def visit(name):
    if name not in visited:
        visited.add(name)
        for inc in re.findall(r"^\s*include\s+(\S+)", tables[name].read_text(), re.M):
            visit(inc)
for name in roots:
    visit(name)
if len(roots) != 8 or visited != set(tables) or len(tables) != 33:
    raise SystemExit("Check transitive Liblouis includes before packaging")

sources = {
    "README.txt": tools / "RELINK.txt",
    "louis.sh": tools / "louis.sh",
    "LICENSE": ios / "LICENSE",
    "Liblouis-LICENSE.txt": resources / "Liblouis-LICENSE.txt",
    "Liblouis-NOTICES.txt": resources / "Liblouis-NOTICES.txt",
}
for root in [ios / "Vendor/Liblouis", resources / "Tables"]:
    for file in root.rglob("*"):
        if file.is_file():
            sources[file.relative_to(ios).as_posix()] = file
for path in engine.glob("*.js"):
    sources["app/engine/decoder/" + path.name] = path

with (out / "source.tar.gz").open("wb") as target, gzip.GzipFile(
        filename="", mode="wb", fileobj=target, mtime=0) as compressed, tarfile.open(
        mode="w", fileobj=compressed) as archive:
    for name, file in sorted(sources.items()):
        data = file.read_bytes()
        info = tarfile.TarInfo("debrailler-liblouis/" + name)
        info.size = len(data)
        archive.addfile(info, io.BytesIO(data))
for filename in ["document.wasm", "document.mjs", "scene.wasm", "louis.wasm", "louis.mjs", "NOTICE.txt"]:
    if str(Path.home()).encode() in (out / filename).read_bytes():
        raise SystemExit(f"Remove local host paths from {filename}")
