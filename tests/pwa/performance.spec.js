import { expect, test } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { fixtures, gpu, preview } from "./preview.js";

async function observeMemory(page) {
  // One dedicated browser profile. Sum renderer RSS (shared pages may be
  // counted more than once). This does not measure GPU memory or mobile jetsam.
  const cdp = await page.context().browser().newBrowserCDPSession();
  let peak = 0;
  let sampling = false;
  async function sample() {
    const { processInfo } = await cdp.send("SystemInfo.getProcessInfo");
    const renderers = processInfo.filter((p) => p.type === "renderer");
    const rss = await Promise.all(
      renderers.map(async ({ id }) => {
        const proc = await readFile("/proc/" + id + "/status", "utf8").catch(() => "");
        return Number(proc.match(/VmRSS:\s+(\d+)/)?.[1] || 0);
      }),
    );
    const mib = Math.round(rss.reduce((a, b) => a + b, 0) / 1024);
    peak = Math.max(peak, mib);
    return mib;
  }
  const timer = setInterval(async () => {
    if (sampling) return;
    sampling = true;
    try {
      await sample();
    } finally {
      sampling = false;
    }
  }, 100);
  return {
    sample,
    stop() {
      clearInterval(timer);
      return peak;
    },
  };
}

async function setup(page, reader) {
  const { bytes, timings } = await page.evaluate(async (mode) => {
    const { prepare } = await import("/app/reader.js");
    const { bytes, timings } = await prepare(mode);
    return { bytes, timings };
  }, reader);
  const added = timings.files.reduce((sum, file) => sum + file.bytes, 0);
  const verifyMs = timings.files.reduce((sum, file) => sum + file.verifyMs, 0);
  console.log("Prepare", { reader, bytes, added, verifyMs, elapsedMs: timings.elapsedMs });
}

const stress = process.env.PWA_STRESS;
test("measure recognition and worker lifetime over repeated photos and reader changes", async () => {
  test.skip(
    !["1", "short"].includes(stress),
    "Set PWA_STRESS=1 to run the extended memory check on Linux.",
  );
  test.setTimeout(1800000);
  const app = await preview();
  let memory;
  try {
    const page = await app.open();
    memory = await observeMemory(page);
    const before = await memory.sample();
    await setup(page, "document");
    await setup(page, "signs");
    const count = app.downloads.length;
    const raw = {};
    for (const [reader, path] of Object.entries(fixtures))
      raw[reader] = (await readFile(path)).toString("base64");
    let opened = 0;
    let closed = 0;
    let peakReported = 0;
    // Chromium can report the new worker before reporting a previously
    // terminated one as closed. Check the synchronous call order independently
    // and still require each browser-reported worker to close.
    await page.evaluate(() => {
      const active = new Set();
      const Base = globalThis.Worker;
      const stats = { created: 0, peak: 0, terminated: 0 };
      globalThis.readerWorkerStats = stats;
      globalThis.Worker = class extends Base {
        constructor(url, options) {
          super(url, options);
          if (String(url).endsWith("/inference/worker.js")) {
            active.add(this);
            stats.created++;
            stats.peak = Math.max(stats.peak, active.size);
          }
        }
        terminate() {
          super.terminate();
          if (active.delete(this)) stats.terminated++;
        }
      };
    });
    page.on("worker", (worker) => {
      // ORT may use additional WASM compute threads inside this worker.
      if (!worker.url().endsWith("/inference/worker.js")) return;
      opened++;
      peakReported = Math.max(peakReported, opened - closed);
      worker.on("close", () => closed++);
    });
    const after = [];
    const sequence = [
      "document",
      "document",
      "document",
      ...Array.from({ length: stress === "short" ? 2 : 20 }, (_, i) =>
        i % 2 ? "document" : "signs",
      ),
    ];
    let reuses = 0;
    for (const [i, reader] of sequence.entries()) {
      const previous = opened;
      const result = await page.evaluate(
        async ({ reader, frame }) => {
          const api = await import("/app/reader.js");
          const file = new Blob([Uint8Array.fromBase64(frame)], { type: "image/webp" });
          const language = reader === "document" ? "russian" : "englishUncontracted";
          const { cells, text, backend, timings } = await api.recognize(reader, file, { language });
          return {
            backend,
            timings,
            characters: cells.length,
            valid: text.toLowerCase().includes(reader === "document" ? "алфавит" : "mate"),
          };
        },
        { reader, frame: raw[reader] },
      );
      expect(result.valid).toBe(true);
      expect(result.backend).toBe(gpu ? "webgpu" : "wasm");
      // Threaded WASM can keep an empty worker briefly after session
      // release, but switching reader must end that worker first.
      const threaded = result.timings.threads > 1;
      if (threaded && sequence[i - 1] === reader && previous === opened) reuses++;
      else expect(opened).toBe(previous + 1);
      await expect.poll(() => opened - closed).toBe(threaded ? 1 : 0);
      const mib = await memory.sample();
      after.push(mib);
      console.log("Read", { reader, ...result, rendererMiB: mib });
    }
    await page.evaluate(async () => (await import("/app/reader.js")).dispose());
    await expect.poll(() => page.workers().length).toBe(0);
    expect(opened).toBe(sequence.length - reuses);
    expect(closed).toBe(opened);
    const lifetimes = await page.evaluate(() => globalThis.readerWorkerStats);
    expect(lifetimes).toEqual({ created: opened, peak: 1, terminated: opened });
    expect(app.downloads.length).toBe(count);
    console.log("Stress", {
      opened,
      closed,
      reuses,
      lifetimes,
      peakReported,
      before,
      after,
      peak: memory.stop(),
    });
  } finally {
    memory?.stop();
    await app.close();
  }
});

test("a failed GPU worker terminates before real CPU inference starts", async () => {
  test.skip(!gpu, "Set PWA_GPU=1 on hardware WebGPU.");
  const app = await preview();
  try {
    const page = await app.open();
    const frame = (await readFile(fixtures.signs)).toString("base64");
    const result = await page.evaluate(async (frame) => {
      const { prepare } = await import("/app/offline/index.js");
      const { recognize } = await import("/app/inference/index.js");
      const { urls } = await prepare("signs", { backend: "webgpu" });
      // Intentionally provide a non-module in place of the GPU entry. The
      // fallback reads the real verified CPU runtime and all three models.
      urls[urls["ort.jspi.min.mjs"] ? "ort.jspi.min.mjs" : "ort.webgpu.min.mjs"] = new URL(
        "/app/manifest.webmanifest",
        globalThis.location.href,
      ).href;
      const events = [];
      const Original = globalThis.Worker;
      globalThis.Worker = class extends Original {
        postMessage(input, ...rest) {
          this.backend = input.backend;
          events.push("run " + this.backend);
          super.postMessage(input, ...rest);
        }
        terminate() {
          events.push("end " + this.backend);
          super.terminate();
        }
      };
      try {
        const image = new Blob([Uint8Array.fromBase64(frame)], { type: "image/webp" });
        const { backend, cells } = await recognize("signs", image, { urls });
        return { backend, events, matched: cells === "⠍⠁⠞⠑" };
      } finally {
        globalThis.Worker = Original;
      }
    }, frame);
    expect(result).toEqual({
      backend: "wasm",
      matched: true,
      events: ["run webgpu", "end webgpu", "run wasm", "end wasm"],
    });
  } finally {
    await app.close();
  }
});
