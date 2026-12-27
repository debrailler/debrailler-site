"""Resolve the pinned Core release and verify files before using any model code."""
import argparse
import hashlib
import json
from pathlib import Path
import subprocess
from zipfile import ZipFile

REPO = "repos/debrailler/debrailler-core"
RELEASE = 493377460
TAG = "v0.2.0-rc.2"
CORE = "f67b567a60414d3c4077d3c14d0a7d609d023ea9"
IOS = "0ef596227fa4cfdb5b587f23996eb33804ba9e1b"
SUMS = "563482c851c2efb22aa93e84a1da997b7df5fafe42107b09f7e18d7356d08a0e"
ASSETS = {
    "SHA256SUMS": 923402631,
    "braille-core-0.1.0.crate": 923402629,
    f"debrailler-checkpoints-four-{TAG}.zip": 923402609,
    "debrailler-core-source.zip": 923402602,
    f"debrailler-coreml-four-{TAG}.zip": 923402632,
    "debrailler-decoder-aarch64-apple-darwin.zip": 923402720,
    "debrailler-decoder-x86_64-unknown-linux-gnu.zip": 923402706,
    f"debrailler-document-onnx-{TAG}.zip": 923402715,
    f"debrailler-model-source-{TAG}.zip": 923402877,
}


def require(ok, message):
    if not ok:
        raise SystemExit(message)


def api(path):
    return json.loads(subprocess.check_output(["gh", "api", f"{REPO}/{path}"]))


def download(folder, draft):
    # Draft releases are invisible to the releases/tags endpoint.
    release = api(f"releases/{RELEASE}" if draft else f"releases/tags/{TAG}")
    require(release["id"] == RELEASE and release["draft"] is draft and
            release["tag_name"] == TAG and release["target_commitish"] == CORE,
            "Unexpected Core release")
    if not draft:
        ref = api(f"git/ref/tags/{TAG}")["object"]
        while ref["type"] == "tag":
            ref = api("git/tags/" + ref["sha"])["object"]
        require(ref["type"] == "commit" and ref["sha"] == CORE, "Wrong Core tag commit")
    assets = release["assets"]
    require(len(assets) == len(ASSETS) and
            {a["name"]: a["id"] for a in assets if a["state"] == "uploaded"} == ASSETS,
            "Unexpected Core release assets")
    folder.mkdir()
    for name, asset_id in ASSETS.items():
        with (folder / name).open("xb") as dest:
            subprocess.run(["gh", "api", "-H", "Accept: application/octet-stream",
                            f"{REPO}/releases/assets/{asset_id}"], stdout=dest, check=True)


def checksums(data):
    lines = data.decode().splitlines()
    result = {}
    for line in lines:
        digest, name = line.split("  ", 1)
        require(name not in result, f"Duplicate file: {name}")
        result[name] = digest
    return result


def verify(folder):
    files = list(folder.iterdir())
    require(all(p.is_file() and not p.is_symlink() for p in files) and
            {p.name for p in files} == ASSETS.keys(), "Unexpected staged files")
    data = (folder / "SHA256SUMS").read_bytes()
    require(hashlib.sha256(data).hexdigest() == SUMS, "Wrong Core SHA256SUMS")
    entries = checksums(data)
    require(entries.keys() == ASSETS.keys() - {"SHA256SUMS"}, "Wrong Core checksum membership")
    for name, digest in entries.items():
        with (folder / name).open("rb") as file:
            require(hashlib.file_digest(file, "sha256").hexdigest() == digest, f"Bad hash: {name}")


def stage(folder, dest):
    for group, manifest in [("model-source", "SOURCE-SHA256SUMS"),
                            ("checkpoints-four", "checkpoints-four-SHA256SUMS"),
                            ("document-onnx", "document-onnx-SHA256SUMS")]:
        with ZipFile(folder / f"debrailler-{group}-{TAG}.zip") as archive:
            entries = checksums(archive.read(manifest))
            require(sorted(archive.namelist()) == sorted([manifest, *entries]), f"Bad {group} members")
            for name, digest in entries.items():
                with archive.open(name) as file:
                    require(hashlib.file_digest(file, "sha256").hexdigest() == digest, f"Bad hash: {name}")
                if name.startswith(("pytorch/data/", "onnx/")):
                    archive.extract(name, dest)


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("assets", type=Path)
    action = cli.add_mutually_exclusive_group(required=True)
    action.add_argument("--download", choices=("draft", "published"))
    action.add_argument("--stage", type=Path)
    args = cli.parse_args()
    if args.download:
        download(args.assets, args.download == "draft")
    verify(args.assets)
    if args.stage:
        stage(args.assets, args.stage)
    print(f"Verified Core {TAG} at {CORE}, {len(ASSETS)} release assets")
