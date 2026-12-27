"""Identify the complete static tree and keep the original model notices with it."""
import json
from pathlib import Path
import subprocess
import sys
import tarfile
from zipfile import ZipFile

from inputs import CORE, IOS, RELEASE, SUMS, TAG, require

site = Path("node_modules/.pwa-preview")
app = site / "app"
index = (app / "generated/offline/index.js").read_text()
data = json.loads(index.removeprefix("self.DEBRAILLER = ").removesuffix(";\n"))
manifest = data["manifest"]
pack = manifest["version"]
require(data["manifestPath"] == f"generated/offline/packs/{pack}/manifest.json"
        and manifest == json.loads((app / data["manifestPath"]).read_text()), "Wrong offline manifest")
models = {f"{role}{suffix}.onnx" for role in ("printed", "stage1", "factorized", "hybrid")
          for suffix in ("", ".fp16")}
require({name for name in manifest["files"] if name.endswith(".onnx")} == models,
        "Expected four FP32 and four FP16 models")
for name in ("generated/decoder/NOTICE.txt", "generated/decoder/source.tar.gz",
             "notices/index.html", "notices/inference.txt", "notices/ONNX-ThirdPartyNotices.txt",
             "notices/Apache-2.0.txt", "notices/MIT.txt"):
    require(name in data["shell"] and (app / name).stat().st_size, f"Missing offline notice: {name}")
decoder = app / "generated/decoder"
notice = (decoder / "NOTICE.txt").read_text()
require(CORE in notice and IOS in notice, "Wrong decoder revision")
with tarfile.open(decoder / "source.tar.gz") as kit:
    for source in (app / "engine/decoder").glob("*.js"):
        member = "debrailler-liblouis/" + str(source.relative_to(site))
        require(kit.extractfile(member).read() == source.read_bytes(), "Stale decoder source")
    for path, name in [("RELINK.txt", "README.txt"), ("louis.sh", "louis.sh")]:
        require(kit.extractfile("debrailler-liblouis/" + name).read() == (Path("tools/wasm") / path).read_bytes(),
                f"Stale {name}")

notices = site / "model-notices"
with ZipFile(Path(sys.argv[1]) / f"debrailler-model-source-{TAG}.zip") as archive:
    for name in ("NOTICES.md", "MODEL-NOTICE.md", "MODEL-UPSTREAM-NOTICES.txt", "TRAINING-INPUTS.md",
                 "LICENSE-APACHE-2.0.txt", "LICENSE-MIT.txt", "TIMM-LICENSE.txt"):
        archive.extract(name, notices)
(notices / "README.txt").write_text(
    f"Original model notices from Debrailler Core {TAG}. The web reader uses the original "
    "Document ONNX, three Signs ONNX exports from the matching checkpoints and four "
    "FP16 conversions for WebGPU. See tools/inference in the Site revision in /build.json.\n"
)
marker = {
    "site": subprocess.check_output(["git", "rev-parse", "HEAD"], text=True).strip(),
    "core": CORE, "ios": IOS, "coreTag": TAG, "coreReleaseId": RELEASE,
    "coreChecksumsSha256": SUMS, "reader": data["release"], "pack": pack,
}
(site / "build.json").write_text(json.dumps(marker, indent=2) + "\n")
print(json.dumps(marker))
