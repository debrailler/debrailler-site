// Probe in a dedicated worker. A window can expose a different set of capabilities.
export function hasJspi(wasm = globalThis.WebAssembly) {
  return typeof wasm?.Suspending === "function" && typeof wasm.promising === "function";
}

export async function hardwareAdapter() {
  if (!navigator.gpu) return;
  const request = () => navigator.gpu.requestAdapter({ powerPreference: "high-performance" });
  let adapter = await request();
  if (!adapter) {
    // A cold browser can expose navigator.gpu before its GPU process is ready.
    await new Promise((resolve) => setTimeout(resolve, 350));
    adapter = await request();
  }
  const info = adapter?.info;
  if (
    !adapter ||
    adapter.isFallbackAdapter ||
    info?.isFallbackAdapter ||
    /swiftshader|llvmpipe|software/i.test([info?.architecture, info?.description].join(" "))
  )
    return;
  return adapter;
}

// Import an async (i32) -> i32 function and invoke it from an exported Wasm
// wrapper. Merely detecting the two API properties misses disabled or partial
// implementations. There is no downloaded code or caller input in this test.
export async function canSuspend() {
  if (!hasJspi()) return false;
  try {
    const bytes = Uint8Array.of(
      0,
      97,
      115,
      109,
      1,
      0,
      0,
      0,
      1,
      6,
      1,
      96,
      1,
      127,
      1,
      127,
      2,
      7,
      1,
      1,
      109,
      1,
      102,
      0,
      0,
      3,
      2,
      1,
      0,
      7,
      5,
      1,
      1,
      103,
      0,
      1,
      10,
      8,
      1,
      6,
      0,
      32,
      0,
      16,
      0,
      11,
    );
    const f = new WebAssembly.Suspending(async (value) => value + 1);
    const { instance } = await WebAssembly.instantiate(bytes, { m: { f } });
    return (await WebAssembly.promising(instance.exports.g)(41)) === 42;
  } catch {
    return false;
  }
}
