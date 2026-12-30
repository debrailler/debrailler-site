"""Audit the staged in-memory descriptors with the independent ONNX parser.

Run after the normal private build. Use the pinned conversion
requirements. Never writes models, external files, images or tensor data.
"""

from hashlib import sha256
from pathlib import Path
import subprocess

import onnx

from fp16 import convert_graph


ROOT = Path(__file__).resolve().parents[2]
ASSETS = ROOT / "site/app/generated/inference"
DESCRIPTOR = """
import fs from "node:fs";
import { externalGraph } from "./site/app/inference/graph.js";
const name = process.argv[1];
const model = fs.readFileSync("site/app/generated/inference/" + name + ".onnx");
process.stdout.write(await externalGraph(name, model));
"""


def require(valid, name):
    if not valid:
        raise ValueError(f"External data mismatch for {name}")


def verify_detector(graph):
    pools = [node for node in graph.node if node.op_type == "GlobalAveragePool"]
    if len(pools) != 4:
        raise ValueError(f"Expected four stage1 attention pools, found {len(pools)}")
    casts = [node for node in graph.node if node.op_type == "Cast"]
    for pool in pools:
        before, = (node for node in casts if node.output[0] == pool.input[0])
        after, = (node for node in casts if node.input[0] == pool.output[0])
        targets = [a.i for node in (before, after) for a in node.attribute if a.name == "to"]
        if targets != [onnx.TensorProto.FLOAT, onnx.TensorProto.FLOAT16]:
            raise ValueError(f"Expected FP32 pooling between FP16 activations at {pool.name}")


def verify(name):
    file = name + ".onnx"
    data = (ASSETS / file).read_bytes()
    original = onnx.load_from_string(data)
    if name.endswith(".fp16"):
        base = name.removesuffix(".fp16")
        derived = convert_graph(ASSETS / f"{base}.onnx", base)
        if derived.SerializeToString() != data:
            raise ValueError(f"Cannot reproduce {file} from the staged FP32 model")
        if base == "stage1":
            verify_detector(original.graph)
    encoded = subprocess.check_output(
        ["node", "--input-type=module", "-e", DESCRIPTOR, name], cwd=ROOT
    )
    graph = onnx.load_from_string(encoded)
    previous_end = 0
    count = 0
    for before, after in zip(
        original.graph.initializer, graph.graph.initializer, strict=True
    ):
        if not after.external_data:
            require(before == after and len(before.raw_data) < 256, name)
            continue
        fields = {entry.key: entry.value for entry in after.external_data}
        require(after.data_location == onnx.TensorProto.EXTERNAL, name)
        require(len(fields) == len(after.external_data) == 3, name)
        require(fields["location"] == file, name)
        start = int(fields["offset"])
        length = int(fields["length"])
        end = start + length
        require(previous_end <= start and length >= 256 and end <= len(data), name)
        require(data[start:end] == before.raw_data, name)
        previous_end = end
        count += 1

    # Resolve every checked range with ONNX itself. It writes the implicit
    # DEFAULT enum explicitly, so restore its original wire presence.
    onnx.external_data_helper.load_external_data_for_model(graph, str(ASSETS))
    for tensor in graph.graph.initializer:
        if tensor.HasField("data_location") and tensor.data_location == onnx.TensorProto.DEFAULT:
            tensor.ClearField("data_location")
    require(count > 0 and graph == original, name)
    print(file, count, len(encoded), sha256(encoded).hexdigest())


if __name__ == "__main__":
    for model in (
        "printed",
        "stage1",
        "factorized",
        "hybrid",
        "printed.fp16",
        "stage1.fp16",
        "factorized.fp16",
        "hybrid.fp16",
    ):
        verify(model)
