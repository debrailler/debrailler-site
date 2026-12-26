"""Read a dedicated Chromium's CDP process list. No file or tab contents."""
import ctypes as c
import json
from pathlib import Path
import sys
import time


class Process(c.Structure):
    # nvmlProcessInfo_v2_t
    _fields_ = [
        ("pid", c.c_uint),
        ("bytes", c.c_ulonglong),
        ("instance", c.c_uint),
        ("compute", c.c_uint),
    ]


def graphics_monitor():
    # Use the driver interface behind nvidia-smi. Graphics clients (including
    # WebGPU) do not necessarily appear in --query-compute-apps.
    try:
        lib = c.CDLL("libnvidia-ml.so.1")
        device = c.c_void_p()
        if lib.nvmlInit_v2() or lib.nvmlDeviceGetHandleByIndex_v2(0, c.byref(device)):
            return None
        queries = [lib.nvmlDeviceGetGraphicsRunningProcesses_v2,
                   lib.nvmlDeviceGetComputeRunningProcesses_v2]
    except (OSError, AttributeError):
        return None

    def read(pids):
        usage = {}
        for query in queries:
            items = (Process * 256)()
            count = c.c_uint(len(items))
            if query(device, c.byref(count), items):
                return None
            for item in items[:count.value]:
                if item.pid in pids:
                    if item.bytes == 2**64 - 1:
                        return None
                    usage[item.pid] = max(usage.get(item.pid, 0), item.bytes)
        return sum(usage.values()) / 2**20
    return read


def kib(pid, filename, field):
    try:
        for line in (Path("/proc") / str(pid) / filename).read_text().splitlines():
            if line.startswith(field + ":"):
                return int(line.split()[1])
    except (FileNotFoundError, ProcessLookupError, PermissionError):
        pass
    return None


graphics = graphics_monitor()
last_pss = -1
last_phase = None
for packet in sys.stdin:
    phase, elapsed, processes = json.loads(packet)
    renderers = []
    gpu, total, pss = 0, 0, 0
    now = time.monotonic()
    sample_pss = now - last_pss >= 0.25 or phase != last_phase
    last_phase = phase
    for pid, kind in processes:
        rss = kib(pid, "status", "VmRSS")
        if rss is None:
            continue
        total += rss
        if kind == "renderer":
            renderers.append(rss)
        elif kind == "GPU":
            gpu += rss
        if sample_pss and pss is not None:
            value = kib(pid, "smaps_rollup", "Pss")
            pss = None if value is None else pss + value
    if sample_pss:
        last_pss = now
    device = graphics({pid for pid, _ in processes}) if graphics else None
    print(json.dumps({
        "phase": phase, "ms": elapsed, "renderers": len(renderers),
        "rss": sum(renderers) / 1024, "largest": max(renderers, default=0) / 1024,
        "gpu": gpu / 1024, "total": total / 1024,
        "pss": pss / 1024 if sample_pss and pss else None, "vram": device,
    }), flush=True)
