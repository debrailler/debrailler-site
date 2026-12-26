// Load only the reader's local immutable assets. Workers own their module
// instances. Terminating a worker releases its complete linear memory.
const local = new URL(import.meta.url);
const modules = new Map();

function asset(file, urls) {
  const url = new URL(urls?.[file] ?? "../../generated/decoder/" + file, local);
  if (url.protocol !== local.protocol || url.origin !== local.origin) {
    throw new Error("The decoder needs local assets.");
  }
  return url.href;
}

export async function load(name, urls) {
  const wasm = asset(name + ".wasm", urls);
  const entry = name === "scene" ? null : asset(name + ".mjs", urls);
  const key = wasm + "|" + entry;
  if (!modules.has(key)) {
    const promise = entry
      ? import(entry).then(({ default: create }) =>
          create({ locateFile: () => wasm, printErr: () => {} }),
        )
      : swift(wasm);
    modules.set(key, promise);
    promise.catch(() => modules.delete(key));
  }
  return modules.get(key);
}

// A reactor with no process arguments, files, environment, logging or sockets.
// Swift needs a random seed for its dictionary hash tables.
async function swift(wasm) {
  const badFile = () => 8; // WASI EBADF
  const unsupported = () => 52; // WASI ENOSYS
  function empty(count, size) {
    const view = new DataView(memory.buffer);
    view.setUint32(count, 0, true);
    view.setUint32(size, 0, true);
    return 0;
  }
  const imports = {
    wasi_snapshot_preview1: {
      args_get: () => 0,
      args_sizes_get: empty,
      environ_get: () => 0,
      environ_sizes_get: empty,
      fd_close: badFile,
      fd_fdstat_get: badFile,
      fd_prestat_get: badFile,
      fd_prestat_dir_name: badFile,
      fd_read: badFile,
      fd_seek: badFile,
      fd_write: badFile,
      path_open: badFile,
      poll_oneoff: unsupported,
      clock_res_get: unsupported,
      clock_time_get: unsupported,
      proc_exit: () => {
        throw new Error("The scene decoder stopped.");
      },
      random_get(ptr, count) {
        crypto.getRandomValues(new Uint8Array(memory.buffer, ptr, count));
        return 0;
      },
    },
  };
  let instance;
  if (local.protocol === "file:") {
    const { readFile } = await import("node:fs/promises");
    ({ instance } = await WebAssembly.instantiate(await readFile(new URL(wasm)), imports));
  } else {
    const response = await fetch(wasm, { mode: "same-origin", redirect: "error" });
    if (!response.ok) throw new Error("Scene decoder unavailable.");
    ({ instance } = await WebAssembly.instantiateStreaming(response, imports));
  }
  const memory = instance.exports.memory;
  instance.exports._initialize();
  return instance.exports;
}

export function stringResult(module, ptr) {
  if (!ptr) throw new Error("Invalid decoder output.");
  try {
    const buffer = module.memory.buffer;
    const length = new DataView(buffer).getUint32(ptr, true);
    return new TextDecoder("utf-8", { fatal: true }).decode(
      new Uint8Array(buffer, ptr + 4, length),
    );
  } finally {
    module.release(ptr);
  }
}
