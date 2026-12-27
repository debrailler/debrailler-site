"""Stage the pinned Document artifact and export clean Signs weights for local testing."""

import argparse
import hashlib
import json
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import time
from zipfile import ZipFile

import numpy as np
import onnx
import onnxruntime as ort
import torch

CORE = "f67b567a60414d3c4077d3c14d0a7d609d023ea9"
RESEARCH = "87110866eeae17c1b695a5e7afde35c691af2e12"


def source(repo, revision, path):
    # The Core model-source asset also contains the original frozen Research tree.
    if revision == RESEARCH and repo.is_file():
        require(digest(repo) == "979752b27470419b5212064b85a0ae3d68ffa7ac2c2155c7b8d2e10580649415",
                "Wrong Core model-source ZIP")
        with ZipFile(repo) as archive:
            revisions = json.loads(archive.read("source/REVISIONS.json"))
            require(revisions["debrailler-research"]["revision"] == RESEARCH, "Source mismatch")
            return archive.read("source/debrailler-research/" + path)
    return subprocess.check_output(["git", "-C", repo, "show", f"{revision}:{path}"])


def digest(path):
    with path.open("rb") as file:
        return hashlib.file_digest(file, "sha256").hexdigest()


def require(condition, message):
    if not condition:
        raise ValueError(message)


def verify_receipt(core, key, model):
    fmt = "cpu_onnx" if key == "printed" else "coreml"
    spec = model[fmt]
    ref = spec["approval_receipt"]
    data = source(core, CORE, "models/" + ref["path"])
    require(hashlib.sha256(data).hexdigest() == ref["sha256"], "Bad receipt digest")
    receipt = json.loads(data)
    artifact = spec.get("file_sha256") or spec["package_tree_sha256"]
    require(receipt["decision"] == "approved" and receipt["model_id"] == key
            and receipt["license"] == "Apache-2.0" and receipt["format"] == fmt
            and receipt["artifact_sha256"] == artifact
            and receipt["checkpoint_sha256"] == model["checkpoint_sha256"], key)
    if key != "printed":
        require(receipt["corresponding_source"]["revision"] == RESEARCH, "Source mismatch")
    # These are source lineage checks. No new distribution approval is implied.
    return ref["sha256"]


def export(model, path, key, sample, checkpoint):
    dynamic = None
    if key == "stage1":
        dynamic = {"rgb": {2: "edge", 3: "edge"}, "predictions": {2: "anchors"}}
    torch.onnx.export(model, (sample,), str(path), dynamo=False, opset_version=18,
                      input_names=["rgb"], output_names=["predictions"], dynamic_axes=dynamic)
    graph = onnx.load(path)
    onnx.helper.set_model_props(graph, {
        "debrailler.checkpoint.sha256": checkpoint,
        "debrailler.recipe": "clean_room_v4",
        "debrailler.license": "Apache-2.0",
        "debrailler.role": key,
        "debrailler.revision": RESEARCH,
    })
    for node in graph.graph.node:
        node.ClearField("metadata_props")
        node.doc_string = ""
    onnx.checker.check_model(graph)
    onnx.save(graph, path)
    require(b"/home/" not in path.read_bytes(), "Local path in ONNX")


def compare(model, path, key, spec, output_shape):
    opts = ort.SessionOptions()
    opts.intra_op_num_threads = 1
    start = time.perf_counter()
    session = ort.InferenceSession(str(path), opts, providers=["CPUExecutionProvider"])
    result = {"session_ms": round(1000 * (time.perf_counter() - start), 2), "checks": []}
    name = spec["output_name"]
    require([x.name for x in session.get_inputs()] == ["rgb"], "Wrong input")
    require([x.name for x in session.get_outputs()] == [name], "Wrong output")
    for shape in spec["shapes"]:
        rgb = torch.rand(shape, generator=torch.Generator().manual_seed(42))
        ref = model(rgb).numpy()
        start = time.perf_counter()
        actual, = session.run([name], {"rgb": rgb.numpy()})
        ms = round(1000 * (time.perf_counter() - start), 2)
        require(actual.shape == output_shape(key, shape) and np.isfinite(actual).all(), key)
        det = key in ("stage1", "factorized")
        scores = slice(4 if det else 0, None)
        np.testing.assert_allclose(actual[:, scores], ref[:, scores], rtol=2e-4, atol=1e-4)
        if det:
            np.testing.assert_allclose(actual[:, :4], ref[:, :4], rtol=2e-4, atol=0.01)
        check = {"shape": list(shape), "inference_ms": ms, "output": list(actual.shape),
                 "score_max_error": float(np.max(np.abs(actual[:, scores] - ref[:, scores])))}
        if det:
            check["box_max_error"] = float(np.max(np.abs(actual[:, :4] - ref[:, :4])))
        result["checks"].append(check)
    return result


@torch.inference_mode()
def run(args, scratch):
    ort.disable_telemetry_events()
    torch.set_num_threads(1)
    manifest = json.loads(source(args.core, CORE, "models/manifest.json"))
    require(manifest["frozen_research_revision"] == RESEARCH, "Bad research pin")
    pkg = scratch / "debrailler_train"
    pkg.mkdir()
    for module in ("__init__", "clean_hybrid", "clean_yolox", "clean_rtmdet", "clean_export"):
        name = f"debrailler_train/{module}.py"
        (scratch / name).write_bytes(source(args.research, RESEARCH, name))
    sys.path.insert(0, str(scratch))
    from debrailler_train.clean_export import MODEL_SPECS, build_export_module, expected_output_shape
    results = {}
    for key in ("printed", "stage1", "factorized", "hybrid"):
        spec = MODEL_SPECS[key]
        model = manifest["models"][key]
        receipt = verify_receipt(args.core, key, model)
        point = args.checkpoints / model["checkpoint_run"]
        checksum = digest(point)
        require(checksum == model["checkpoint_sha256"], "Wrong checkpoint for " + key)
        backbone = "clean_rtmdet_s" if key in ("stage1", "factorized") else "mobilenetv4_conv_medium"
        network = build_export_module(key, backbone=backbone, checkpoint=point)
        path = scratch / f"{key}.onnx"
        if key == "printed":
            shutil.copyfile(args.document, path)
            require(digest(path) == model["cpu_onnx"]["file_sha256"], "Wrong Document release")
        else:
            export(network, path, key, torch.zeros(spec["shapes"][0]), checksum)
        validation = compare(network, path, key, spec, expected_output_shape)
        results[key] = {"sha256": digest(path), "bytes": path.stat().st_size,
                        "checkpoint": checksum, "source_receipt": receipt, **validation}
        print(key, results[key], flush=True)
        path.replace(args.out / path.name)
        del network
    report = {"core": CORE, "research": RESEARCH, "models": results,
              "torch": torch.__version__, "onnx": onnx.__version__, "onnxruntime": ort.__version__}
    (args.out / "validation.json").write_text(json.dumps(report, indent=2) + "\n")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ("core", "research", "checkpoints", "document", "out"):
        parser.add_argument("--" + name, type=Path, required=True)
    args = parser.parse_args()
    args.out.mkdir(exist_ok=True, parents=True)
    with tempfile.TemporaryDirectory(dir=args.out) as folder:
        run(args, Path(folder))
