"""Deterministically derive FP16 WebGPU ONNX models from the four verified FP32 exports.

Keeps model I/O (`rgb`, `probabilities`/`predictions`) in FP32 so the decoder and
tensor contracts remain unchanged, while running all backbone/neck/head
convolutions in native FP16 for WebGPU devices exposing `shader-f16`.
"""

import argparse
import hashlib
from pathlib import Path
import warnings

import onnx
from onnxconverter_common import float16

MODELS = ("printed", "stage1", "factorized", "hybrid")


def digest(path: Path) -> str:
    with path.open("rb") as file:
        return hashlib.file_digest(file, "sha256").hexdigest()


def convert_model(source: Path, target: Path, name: str) -> tuple[int, str]:
    model = onnx.load(str(source))
    # Keep Resize auxiliary inputs (roi/scales) in FP32 per ONNX spec, and keep
    # detector anchor/box-decode tails in FP32 to preserve coordinate accuracy.
    resize_aux = {
        inp for node in model.graph.node if node.op_type == "Resize" for inp in node.input[1:] if inp
    }
    node_block = [
        node.name for node in model.graph.node if any(out in resize_aux for out in node.output)
    ]
    if name in ("stage1", "factorized"):
        head_fp32 = [
            node.name
            for node in model.graph.node
            if node.name.startswith("/head/")
            and not any(
                node.name.startswith(prefix)
                for prefix in ("/head/cls_convs", "/head/reg_convs", "/head/cls_preds")
            )
        ]
        node_block = list(dict.fromkeys(head_fp32 + node_block))

    with warnings.catch_warnings():
        warnings.simplefilter("ignore", UserWarning)
        converted = float16.convert_float_to_float16(
            model,
            min_positive_val=0,
            max_finite_val=65504.0,
            keep_io_types=True,
            disable_shape_infer=False,
            node_block_list=node_block or None,
        )

    for node in converted.graph.node:
        node.ClearField("metadata_props")
        node.doc_string = ""
    onnx.checker.check_model(converted)
    target.parent.mkdir(parents=True, exist_ok=True)
    tmp = target.with_suffix(".onnx.tmp")
    onnx.save(converted, str(tmp))
    tmp.replace(target)
    return target.stat().st_size, digest(target)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--src", type=Path, required=True, help="Directory with FP32 .onnx models")
    parser.add_argument("--out", type=Path, required=True, help="Output directory for .fp16.onnx")
    args = parser.parse_args()
    for name in MODELS:
        src = args.src / f"{name}.onnx"
        dst = args.out / f"{name}.fp16.onnx"
        size, sha = convert_model(src, dst, name)
        print(f"{name}.fp16.onnx {size} {sha}", flush=True)


if __name__ == "__main__":
    main()
