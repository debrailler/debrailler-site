"""Generate only synthetic fixtures and CPU reference tensors. No dataset dependency."""

import argparse
import ctypes as c
import json
import math
from pathlib import Path

import numpy as np
import onnxruntime as ort
from PIL import Image, ImageOps

EXPECTED = "⠁⠃⠉⠙⠑⠋⠛⠓⠊⠚\n⠅⠇⠍⠝⠕⠏⠟⠗⠎⠞\n⠥⠧⠭⠽⠵⠯⠿⠷⠮⠾"


def synthetic_tile():
    # Core f67b567 core/braille-document/tests/onnx.rs (MIT).
    tile = np.empty((1024, 1024, 3), dtype=np.uint8)
    tile[:] = [206, 198, 181]
    for row, bottom in enumerate([0, 4, 36]):
        for col, pattern in enumerate([1, 3, 9, 25, 17, 11, 27, 19, 10, 26]):
            for bit in range(6):
                if not (pattern | bottom) & (1 << bit):
                    continue
                x, y = 44 + 40 * col + 16 * (bit // 3), 40 + 72 * row + 16 * (bit % 3)
                for dy in range(-7, 8):
                    for dx in range(-7, 8):
                        def spot(v):
                            return math.exp(-(dx * dx + v * v) / 10)
                        relief = round(48 * spot(dy + 3) - 86 * spot(dy - 3))
                        tile[y + dy, x + dx] = tile[y + dy, x + dx].astype(int) + relief
    return tile


class Result(c.Structure):
    _fields_ = [("status", c.c_int32), ("text", c.c_void_p)]


def native(args, path, session):
    library = c.CDLL(str(args.native.resolve()))
    callback = c.CFUNCTYPE(c.c_int32, c.c_void_p, c.POINTER(c.c_uint8), c.POINTER(c.c_float))
    read = library.db_read_printed_oriented
    read.restype = Result
    read.argtypes = [c.c_void_p, c.c_size_t] + [c.c_int32] * 5 + [
        c.c_char_p, callback, c.c_void_p, c.c_void_p]
    library.db_printed_text_free.argtypes = [c.c_void_p]
    raster = np.asarray(ImageOps.exif_transpose(Image.open(path)).convert("RGBA"))
    tiles = 0

    @callback
    def predict(_, rgb, probabilities):
        nonlocal tiles
        packed = np.ctypeslib.as_array(rgb, shape=(1024, 1024, 3))
        data = np.ascontiguousarray(packed.transpose(2, 0, 1)[None], dtype="f") / 255
        output, = session.run(["probabilities"], {"rgb": data})
        if not tiles and path.suffix == ".png":
            packed.tofile(args.out / "native.rgb")
            data.tofile(args.out / "native.input")
            output.tofile(args.out / "native.output")
        np.ctypeslib.as_array(probabilities, shape=output.shape)[:] = output
        tiles += 1
        return 0

    result = read(raster.ctypes.data, raster.nbytes, raster.shape[1], raster.shape[0],
                  0, 0, -1, args.settings.read_bytes(), predict, None, None)
    value = c.string_at(result.text)
    library.db_printed_text_free(result.text)
    if result.status:
        raise RuntimeError(value)
    page = json.loads(value)
    assert "\n".join(page["lines"]) == EXPECTED
    assert len(page["cells"]) == 30
    print(path.name, tiles, "tiles,", len(page["cells"]), "cells,", len(page["dots"]), "dots")


def main(args):
    ort.disable_telemetry_events()
    args.out.mkdir(parents=True, exist_ok=True)
    tile = synthetic_tile()
    tile.tofile(args.out / "tile.rgb")
    page = Image.fromarray(tile[:257, :480])
    png, jpeg = args.out / "page.png", args.out / "rotated.jpg"
    page.save(png)
    orientation = Image.Exif()
    orientation[274] = 6
    page.transpose(Image.Transpose.ROTATE_90).save(jpeg, quality=95, exif=orientation)
    opts = ort.SessionOptions()
    opts.intra_op_num_threads = 2
    for model, shape in [("printed", (1024, 1024)), ("stage1", (960, 960)),
                         ("stage1", (1280, 1280)), ("factorized", (256, 640)),
                         ("hybrid", (160, 512))]:
        session = ort.InferenceSession(str(args.models / (model + ".onnx")), opts,
                                       providers=["CPUExecutionProvider"])
        if model == "printed":
            data = np.ascontiguousarray(tile.transpose(2, 0, 1)[None], dtype="f") / 255
            if args.native:
                for path in [png, jpeg]:
                    native(args, path, session)
        else:
            data = (np.arange(3 * shape[0] * shape[1], dtype=np.uint32) * 73 % 251)
            data = data.reshape((1, 3, *shape)).astype("f") / 255
        name = "probabilities" if model == "printed" else "predictions"
        output, = session.run([name], {"rgb": data})
        output.tofile(args.out / f"{model}-{shape[1]}.output")
        print(model, shape, name, output.shape)
        del session


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--models", type=Path, required=True)
    cli.add_argument("--out", type=Path, required=True)
    cli.add_argument("--native", type=Path)
    cli.add_argument("--settings", type=Path)
    main(cli.parse_args())
