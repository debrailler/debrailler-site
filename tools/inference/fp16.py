"""Deterministically derive FP16 WebGPU ONNX models from the four verified FP32 exports.

Runs backbone/neck/head convolutions and FPN Resize ops natively in FP16 for
WebGPU devices exposing `shader-f16`, keeping output tensors in FP32 so the
decoder contracts stay unchanged. For `printed.fp16.onnx`, fuses ImageNet
normalization into the WebGPU RGB8 compute shader and accepts NHWC FP16 input
so ORT's NHWC LayoutTransformer cancels the input Transpose, Cast, Sub, and Div.
"""

import argparse
import hashlib
from pathlib import Path
import warnings

import numpy as np
import onnx
from onnx import TensorProto, helper, numpy_helper
import onnxruntime as ort
from onnxconverter_common import float16

MODELS = ("printed", "stage1", "factorized", "hybrid")
IMAGENET_MEAN = np.array([0.485, 0.456, 0.406], dtype=np.float32)
IMAGENET_STD = np.array([0.229, 0.224, 0.225], dtype=np.float32)


def digest(path: Path) -> str:
    with path.open("rb") as file:
        return hashlib.file_digest(file, "sha256").hexdigest()


def restore_resize_aux_fp32(
    converted: onnx.ModelProto, original: onnx.ModelProto, resize_aux: set[str]
) -> None:
    """Keep Resize auxiliary inputs (roi/scales) in FP32 while Resize itself runs in FP16."""
    orig_inits = {t.name: t for t in original.graph.initializer}
    for i, init in enumerate(converted.graph.initializer):
        if init.name in resize_aux and init.name in orig_inits:
            converted.graph.initializer[i].CopyFrom(orig_inits[init.name])
    producers = {out: node for node in converted.graph.node for out in node.output}
    for node in converted.graph.node:
        if node.op_type != "Resize":
            continue
        for idx in range(1, len(node.input)):
            inp = node.input[idx]
            if not inp:
                continue
            prod = producers.get(inp)
            if prod is not None and prod.op_type == "Cast":
                node.input[idx] = prod.input[0]
                if prod in converted.graph.node:
                    converted.graph.node.remove(prod)
            elif prod is not None and prod.op_type == "Constant":
                for attr in prod.attribute:
                    if attr.name == "value" and attr.t.data_type == TensorProto.FLOAT16:
                        arr = numpy_helper.to_array(attr.t).astype(np.float32)
                        attr.t.CopyFrom(numpy_helper.from_array(arr, name=attr.t.name))
    live_aux = {
        inp
        for node in converted.graph.node
        if node.op_type == "Resize"
        for inp in node.input[1:]
        if inp
    }
    for vi in list(converted.graph.value_info):
        if vi.name in resize_aux or vi.name in live_aux:
            converted.graph.value_info.remove(vi)


def ensure_fp32_outputs(model: onnx.ModelProto) -> None:
    """Fix onnxconverter_common inserting a trailing Cast(to=FP16) after blocked tail nodes."""
    producers = {out: node for node in model.graph.node for out in node.output}
    for out in model.graph.output:
        if out.type.tensor_type.elem_type == TensorProto.FLOAT:
            continue
        node = producers.get(out.name)
        if node is not None and node.op_type == "Cast":
            src = node.input[0]
            upstream = producers.get(src)
            if upstream is not None:
                for i, name in enumerate(upstream.output):
                    if name == src:
                        upstream.output[i] = out.name
                model.graph.node.remove(node)
                out.type.tensor_type.elem_type = TensorProto.FLOAT
                continue
        raise ValueError(f"Output {out.name!r} is not FP32 after conversion")


def use_nhwc_fp16_input(converted: onnx.ModelProto, original: onnx.ModelProto) -> None:
    """Replace printed's Cast -> Sub(mean) -> Div(std) with NHWC FP16 input -> Transpose.

    ORT WebGPU's NHWC LayoutTransformer wraps Conv_0 in Transpose(0,2,3,1) and its
    TransposeOptimizer cancels Transpose(0,3,1,2) + Transpose(0,2,3,1), eliminating
    the input Transpose, Cast, Sub, and Div kernels completely.
    """
    orig_inits = {t.name: numpy_helper.to_array(t) for t in original.graph.initializer}
    mean = orig_inits.get("reader.img_mean")
    std = orig_inits.get("reader.img_std")
    if mean is None or std is None:
        raise ValueError("Missing reader.img_mean / reader.img_std initializers")
    if not (np.allclose(mean.ravel(), IMAGENET_MEAN) and np.allclose(std.ravel(), IMAGENET_STD)):
        raise ValueError("Unexpected ImageNet normalization constants in printed.onnx")

    nodes = list(converted.graph.node)
    if (
        len(nodes) < 4
        or [n.op_type for n in nodes[:4]] != ["Cast", "Sub", "Div", "Conv"]
        or nodes[0].input != ["rgb"]
        or nodes[1].input[1] != "reader.img_mean"
        or nodes[2].input[1] != "reader.img_std"
    ):
        raise ValueError("Unexpected printed.fp16.onnx input prefix")

    div_out = nodes[2].output[0]
    removed_tensors = {nodes[0].output[0], nodes[1].output[0], div_out}
    del converted.graph.node[0:3]
    converted.graph.node.insert(
        0,
        helper.make_node(
            "Transpose",
            inputs=["rgb"],
            outputs=[div_out],
            name="rgb_nhwc_to_nchw",
            perm=[0, 3, 1, 2],
        ),
    )
    for init in list(converted.graph.initializer):
        if init.name in ("reader.img_mean", "reader.img_std"):
            converted.graph.initializer.remove(init)
    for vi in list(converted.graph.value_info):
        if vi.name in removed_tensors:
            converted.graph.value_info.remove(vi)

    inp = converted.graph.input[0]
    inp.type.tensor_type.elem_type = TensorProto.FLOAT16
    dims = inp.type.tensor_type.shape.dim
    dims[0].dim_value, dims[1].dim_value, dims[2].dim_value, dims[3].dim_value = 1, 1024, 1024, 3


def convert_graph(source: Path, name: str) -> onnx.ModelProto:
    model = onnx.load(str(source))
    # Allow Resize to execute in native FP16 NHWC (eliminating 6 Cast + 6 Transpose ops
    # in the FPN), while keeping Resize's roi/scales constants in FP32 per ONNX spec.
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

    op_block = [op for op in float16.DEFAULT_OP_BLOCK_LIST if op != "Resize"]
    if name == "stage1":
        # At 320 x 320 even the divisor exceeds FP16 range on WebGPU.
        op_block.append("GlobalAveragePool")
    with warnings.catch_warnings():
        warnings.simplefilter("ignore", UserWarning)
        converted = float16.convert_float_to_float16(
            model,
            min_positive_val=0,
            max_finite_val=65504.0,
            keep_io_types=True,
            disable_shape_infer=False,
            op_block_list=op_block,
            node_block_list=node_block or None,
        )

    restore_resize_aux_fp32(converted, model, resize_aux)
    ensure_fp32_outputs(converted)
    if name == "printed":
        use_nhwc_fp16_input(converted, model)

    for node in converted.graph.node:
        node.ClearField("metadata_props")
        node.doc_string = ""
    onnx.checker.check_model(converted)
    return converted


def convert_model(source: Path, target: Path, name: str) -> tuple[int, str]:
    converted = convert_graph(source, name)
    target.parent.mkdir(parents=True, exist_ok=True)
    tmp = target.with_suffix(".onnx.tmp")
    onnx.save(converted, str(tmp))
    # Verify ORT parses the model and enforces exact input/output contracts.
    session = ort.InferenceSession(str(tmp), providers=["CPUExecutionProvider"])
    expected_in = ["tensor(float16)"] if name == "printed" else ["tensor(float)"]
    if [i.type for i in session.get_inputs()] != expected_in:
        raise ValueError(f"Expected {expected_in} input for {name}, got {[i.type for i in session.get_inputs()]}")
    if [o.type for o in session.get_outputs()] != ["tensor(float)"]:
        raise ValueError(f"Expected FP32 output for {name}, got {[o.type for o in session.get_outputs()]}")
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
