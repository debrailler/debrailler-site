"""Private reference for the Document replay. Accept a lossless RGBA frame on stdin.

Requires Linux x86-64, Python 3.11+, NumPy, OpenCV, pkg-config, cc and c++.
Use only the checked RC2 binaries and the specified iOS revision. Never serve
these archives or copy source frames or transcripts to the site.
"""
import ctypes as c
import hashlib
import json
import os
from pathlib import Path
import shlex
import subprocess
import sys
import tempfile
import zipfile

import cv2
import numpy as np


IOS = "0ef596227fa4cfdb5b587f23996eb33804ba9e1b"
ARCHIVES = {
    "debrailler-core-source.zip": "c5c988aeb1e6b20c2d5d6d11bc64758d49f199100da1f143fb6570383859768f",
    "debrailler-decoder-x86_64-unknown-linux-gnu.zip": "195efee0a68feafabc051b4dcf5ad14ea9d20a7f8145d86866927e12e4b3a93b",
    "debrailler-document-onnx-v0.2.0-rc.2.zip": "66064d635231f65dbbb190e92c34abbecf5284fa7fcc3a1f39b57037a2361589",
}


def compile_reference(dest):
    root, ios = Path(os.environ["DEBRAILLER_RC2"]), Path(os.environ["DEBRAILLER_IOS"])
    for filename, digest in ARCHIVES.items():
        with (root / filename).open("rb") as stream:
            if hashlib.file_digest(stream, "sha256").hexdigest() != digest:
                raise ValueError(f"Incorrect RC2 file: {filename}")
            stream.seek(0)
            with zipfile.ZipFile(stream) as archive:
                archive.extractall(dest)
    src = dest / "debrailler-core/native/printed"
    binary = dest / "debrailler-decoder-x86_64-unknown-linux-gnu"
    flags = subprocess.check_output(["pkg-config", "--cflags", "--libs", "opencv5"], text=True)
    subprocess.run([
        "c++", "-std=c++17", "-O2", "-fPIC", "-shared", "-Wl,-z,defs",
        *sorted(src.glob("*.cpp")), "-I", binary / "include", binary / "lib/libbraille_ffi.a",
        *shlex.split(flags), "-ldl", "-lpthread", "-o", dest / "reader.so",
    ], check=True)
    with tempfile.TemporaryFile(dir=dest) as stream:
        subprocess.run(["git", "-C", ios, "archive", "--format=zip", IOS,
                        "Vendor/Liblouis/liblouis", "Sources/BrailleTranslation/Resources/Tables"],
                       stdout=stream, check=True)
        with zipfile.ZipFile(stream) as archive:
            archive.extractall(dest)
    louis = dest / "Vendor/Liblouis/liblouis"
    subprocess.run(["cc", "-O2", "-fPIC", "-shared", "-Wl,-z,defs",
                    "-I", louis, "-I", louis / "include", *sorted(louis.glob("*.c")),
                    "-o", dest / "louis.so"], check=True)


class Result(c.Structure):
    _fields_ = [("status", c.c_int32), ("text", c.c_void_p)]


def read_page(work, rgba, side=0):
    if side not in (0, 1, 2):
        raise ValueError("Unknown Document side mode")
    settings = work / "debrailler-decoder-x86_64-unknown-linux-gnu/document-settings.json"
    native = c.CDLL(str(work / "reader.so"))
    tile_fn = c.CFUNCTYPE(c.c_int32, c.c_void_p, c.POINTER(c.c_uint8), c.POINTER(c.c_float))
    read = native.db_read_printed_oriented
    read.restype = Result
    read.argtypes = [c.c_void_p, c.c_size_t, c.c_int, c.c_int, c.c_int, c.c_int,
                     c.c_int, c.c_char_p, tile_fn, c.c_void_p, c.c_void_p]
    native.db_printed_text_free.argtypes = [c.c_void_p]
    native.db_printed_text_free.restype = None
    net = cv2.dnn.readNetFromONNX(str(work / "onnx/HybridBraille.onnx"))
    net.setPreferableBackend(cv2.dnn.DNN_BACKEND_OPENCV)
    net.setPreferableTarget(cv2.dnn.DNN_TARGET_CPU)
    tiles = 0

    @tile_fn
    def predict(_, rgb, out):
        nonlocal tiles
        try:
            tile = np.ctypeslib.as_array(rgb, shape=(1024, 1024, 3))
            tensor = np.ascontiguousarray(tile.transpose(2, 0, 1)[None], dtype=np.float32)
            net.setInput(tensor * np.float32(1 / 255))
            maps = net.forward()
            if maps.shape != (1, 9, 256, 256) or not np.isfinite(maps).all():
                return 1
            np.ctypeslib.as_array(out, shape=maps.shape)[:] = maps
            tiles += 1
            return 0
        except Exception:
            return 1

    h, w, _ = rgba.shape
    result = read(rgba.ctypes.data, rgba.size, w, h, side, 0, -1,
                  settings.read_bytes(), predict, None, None)
    try:
        if result.status or not result.text or not tiles:
            raise RuntimeError(f"Native status {result.status} after {tiles} tiles")
        page = json.loads(c.string_at(result.text))
        return page, tiles
    finally:
        native.db_printed_text_free(result.text)


def translate_russian(work, lines):
    louis = c.CDLL(str(work / "louis.so"))
    table = work / "Sources/BrailleTranslation/Resources/Tables/ru-litbrl.ctb"

    def translate_line(line):
        if not line:
            return ""
        # As in BrailleTranslator.swift, blank cells represent ASCII spaces.
        cells = (c.c_uint32 * len(line))(*map(ord, line.replace(" ", "⠀")))
        capacity = (len(line) + 1) * 32
        output = (c.c_uint32 * capacity)()
        n, used = c.c_int(len(line)), c.c_int(capacity)
        ok = louis.lou_backTranslateString(os.fsencode(table), cells, c.byref(n),
                                            output, c.byref(used), None, None, 4 | 64)
        if ok != 1 or n.value != len(line) or not 0 <= used.value < capacity:
            raise RuntimeError("Incomplete native translation")
        text = "".join(map(chr, output[:used.value]))
        return text.rstrip(" ") + " " * (len(line) - len(line.rstrip(" ⠀")))

    return "\n".join(map(translate_line, lines))


if __name__ == "__main__":
    cv2.setNumThreads(2)
    image = cv2.imdecode(np.frombuffer(sys.stdin.buffer.read(), np.uint8), cv2.IMREAD_UNCHANGED)
    frame = cv2.cvtColor(image, cv2.COLOR_BGRA2RGBA)
    with tempfile.TemporaryDirectory(dir="node_modules") as directory:
        work = Path(directory).resolve()
        compile_reference(work)

        def reference(side):
            page, tiles = read_page(work, frame, side)
            lines = page["lines"]
            return {"cells": "\n".join(lines), "text": translate_russian(work, lines),
                    "quarterTurns": page.get("quarterTurns", 0),
                    "orientationRetried": bool(page.get("orientationRetried", False)),
                    "tiles": tiles, "opencv": cv2.__version__, "rgba": hashlib.sha256(frame).hexdigest()}

        choice = sys.argv[1] if len(sys.argv) > 1 else "0"
        # Match DB_SIDE_UNKNOWN, DB_SIDE_SINGLE and DB_SIDE_DOUBLE in braille_ffi.h.
        print(json.dumps([reference(i) for i in range(3)] if choice == "all" else reference(int(choice))))
