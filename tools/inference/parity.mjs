import assert from "node:assert/strict";
import { createReadStream } from "node:fs";
import { readFile, readdir, stat } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, resolve, sep } from "node:path";
import { chromium } from "playwright";

async function memoryProbe(browser) {
  if (process.platform !== "linux" || !process.argv.includes("--memory")) {
    return { stop() {} };
  }
  // Sample only the isolated test browser. Includes browser overhead and
  // shared pages, and cannot measure dedicated GPU or iOS memory.
  const connection = await browser.newBrowserCDPSession();
  const peak = {};
  async function sample() {
    const { processInfo } = await connection.send("SystemInfo.getProcessInfo");
    await Promise.all(
      processInfo
        .filter((p) => ["renderer", "GPU"].includes(p.type))
        .map(async (p) => {
          const status = await readFile("/proc/" + p.id + "/status", "utf8").catch(() => "");
          const kib = Number(/VmRSS:\s+(\d+)/.exec(status)?.[1] || 0);
          peak[p.type] = Math.max(peak[p.type] || 0, Math.ceil(kib / 1024));
        }),
    );
  }
  await sample();
  const baseline = { ...peak };
  const timer = setInterval(() => sample().catch(() => {}), 100);
  timer.unref();
  return {
    async stop() {
      clearInterval(timer);
      await connection.detach();
      console.log("Largest process RSS in MiB", { baseline, peak });
    },
  };
}

const fixture = resolve("node_modules/.inference/fixtures");
const site = resolve("site");
const forceJspi = process.argv.includes("--jspi");
const gpu = forceJspi || process.argv.includes("--gpu");
const e2e = process.argv.includes("--e2e");
const isolated = process.argv.includes("--isolated");
const types = {
  ".js": "text/javascript",
  ".mjs": "text/javascript",
  ".wasm": "application/wasm",
  ".jpg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
};
const server = createServer(async (req, res) => {
  try {
    if (isolated) {
      res.setHeader("Cross-Origin-Opener-Policy", "same-origin");
      res.setHeader("Cross-Origin-Embedder-Policy", "require-corp");
    }
    if (req.url === "/") {
      res.setHeader("Content-Type", "text/html");
      res.end('<!doctype html><link rel="icon" href="data:,"><input type="file">');
      return;
    }
    const root = req.url.startsWith("/fixtures/") ? fixture : site;
    const file = resolve(root, req.url.slice(root === fixture ? 10 : 1));
    if (!file.startsWith(root + sep) || !(await stat(file)).isFile()) throw new Error();
    res.setHeader("Content-Type", types[extname(file)] || "application/octet-stream");
    res.setHeader("Content-Length", (await stat(file)).size);
    createReadStream(file).pipe(res);
  } catch {
    res.writeHead(404).end();
  }
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const origin = "http://127.0.0.1:" + server.address().port;
let browser;
try {
  const urls = {};
  for (const dir of ["inference", "decoder"]) {
    const base = "/app/generated/" + dir + "/";
    for (const filename of await readdir(site + base).catch(() => [])) {
      // The reference tensors and error bounds are FP32. End-to-end scans
      // exercise the adapter's selected precision with the original RGB input.
      if (!e2e && filename.endsWith(".fp16.onnx")) continue;
      urls[filename] = origin + base + filename;
    }
  }
  browser = await chromium.launch(
    gpu
      ? {
          channel: "chromium",
          args: [
            "--enable-unsafe-webgpu",
            "--ignore-gpu-blocklist",
            "--enable-gpu",
            "--enable-features=Vulkan",
            "--use-angle=vulkan",
            "--disable-vulkan-surface",
          ],
          ignoreDefaultArgs: ["--enable-unsafe-swiftshader"],
          env: {
            ...process.env,
            VK_DRIVER_FILES:
              process.env.VK_DRIVER_FILES || "/usr/share/vulkan/icd.d/nvidia_icd.json",
          },
        }
      : { args: ["--disable-gpu"] },
  );
  const page = await browser.newPage();
  const requests = [];
  page.on("console", (message) => console.log(message.text().slice(0, 800)));
  page.on("pageerror", (error) => console.error(error.message));
  page.on("request", (r) => requests.push(r.url()));
  await page.goto(origin);
  if (gpu) await page.waitForTimeout(500);
  const backend = gpu ? "webgpu" : "wasm";
  if (process.argv.includes("--recovery")) {
    assert.ok(gpu);
    await page.locator("input").setInputFiles(site + "/assets/images/field-canberra.webp");
    const result = await page.evaluate(async (urls) => {
      const engine = await import("/app/inference/index.js");
      const image = globalThis.document.querySelector("input").files[0];
      const controller = new AbortController();
      const canceled = await engine
        .recognize("signs", image, {
          urls,
          signal: controller.signal,
          onProgress: () => controller.abort(),
        })
        .then(
          () => false,
          (e) => e.name === "AbortError",
        );
      const bad = {
        ...urls,
        "ort-wasm-simd-threaded.jspi.wasm": "/missing-gpu.wasm",
        "ort-wasm-simd-threaded.asyncify.wasm": "/missing-gpu.wasm",
      };
      const { backend, braille, timings } = await engine.recognize("signs", image, { urls: bad });
      const corrupt = { ...urls, "stage1.onnx": "/fixtures/page.png" };
      const refused = await engine
        .recognize("signs", image, { urls: corrupt, backend: "wasm" })
        .then(
          () => false,
          () => true,
        );
      return { canceled, backend, braille, threads: timings.threads, refused };
    }, urls);
    assert.deepEqual(result, {
      canceled: true,
      backend: "wasm",
      braille: "⠍⠁⠞⠑",
      threads: 1,
      refused: true,
    });
    assert.ok(requests.some((url) => url.endsWith("/missing-gpu.wasm")));
    assert.ok(requests.some((url) => url.endsWith("/ort-wasm-simd-threaded.wasm")));
    console.log("Abort, GPU failure, single-thread recovery and corrupt-model rejection passed");
  } else if (e2e) {
    const expected = "⠁⠃⠉⠙⠑⠋⠛⠓⠊⠚\n⠅⠇⠍⠝⠕⠏⠟⠗⠎⠞\n⠥⠧⠭⠽⠵⠯⠿⠷⠮⠾";
    const cases = [
      ["document", fixture + "/page.png", expected],
      ["document", fixture + "/rotated.jpg", expected],
      ["signs", site + "/assets/images/field-canberra.webp", "⠍⠁⠞⠑"],
      ["document", site + "/assets/images/field-page.webp", "⠁⠇⠋⠁⠺⠊⠞"],
    ];
    const referencePath = process.env.DEBRAILLER_PAGE_REFERENCE;
    if (referencePath) {
      const truth = JSON.parse(await readFile(referencePath, "utf8"));
      const corners = [
        { x: 0.08, y: 0.03 },
        { x: 0.934, y: 0.035 },
        { x: 0.95, y: 0.7 },
        { x: 0.05, y: 0.7 },
      ];
      cases.push([
        "document",
        site + "/assets/images/field-page.webp",
        truth.lines.join("\n"),
        corners,
      ]);
    }
    if (process.argv.includes("--repeat")) cases.push(cases[3], cases[3], cases[3]);
    if (process.argv.includes("--short")) cases.splice(3);
    const seen = new Map();
    const workers = [];
    page.on("worker", (worker) => {
      if (worker.url().endsWith("/inference/worker.js")) workers.push(worker);
    });
    for (const [reader, path, reference, corners] of cases) {
      const offset = requests.length;
      await page.locator("input").setInputFiles(path);
      const memory = await memoryProbe(browser);
      const result = await page.evaluate(
        async ({ urls, reader, backend, corners }) => {
          const engine = await import("/app/inference/index.js");
          const start = performance.now();
          const result = await engine.recognize(
            reader,
            globalThis.document.querySelector("input").files[0],
            { urls, backend, corners },
          );
          return { ...result, elapsed: performance.now() - start };
        },
        { urls, reader, backend, corners },
      );
      await memory.stop();
      const { braille, cells, ...stats } = result;
      if (!corners) {
        if (seen.has(path)) assert.ok(seen.get(path) === braille, "Inconsistent repeated scan");
        seen.set(path, braille);
      }
      console.log(path.split("/").pop(), stats);
      assert.equal(cells, braille);
      assert.equal(result.backend, backend);
      if (!isolated || gpu) assert.equal(result.timings.threads, 1);
      else assert.ok(result.timings.threads > 1 && result.timings.threads <= 4);
      const models = requests
        .slice(offset)
        .filter((url) => url.endsWith(".onnx"))
        .map((url) => url.split("/").pop());
      const names = reader === "document" ? ["printed"] : ["stage1", "factorized", "hybrid"];
      const suffix = stats.timings.fp16 ? ".fp16.onnx" : ".onnx";
      assert.deepEqual(
        models,
        names.map((name) => name + suffix),
      );
      if (reference === expected) {
        assert.equal(braille, expected);
        assert.equal(stats.cellCount, 30);
        assert.equal(stats.dotCount, 105);
        assert.deepEqual([stats.width, stats.height], [480, 257]);
      } else if (corners) {
        const normalize = (text) => text.replaceAll("⠀", " ");
        const actual = normalize(braille).split("\n");
        const truth = normalize(reference).split("\n");
        const matched = truth.filter((line, i) => actual[i] === line).length;
        console.log("Reference lines", matched, truth.length, "actual", actual.length);
        assert.ok(matched === truth.length && actual.length === truth.length, "Reference mismatch");
      } else {
        assert.ok(braille.includes(reference), "Missing reference reading");
      }
    }
    if (isolated && !gpu) {
      assert.equal(
        workers.length,
        process.argv.includes("--short") ? 2 : 3,
        "Consecutive scans must reuse the isolated CPU worker",
      );
    }
    await page.evaluate(async () => (await import("/app/inference/index.js")).dispose());
    const remaining = () =>
      page.workers().filter((w) => w.url().endsWith("/inference/worker.js")).length;
    const until = Date.now() + 10000;
    while (remaining() && Date.now() < until)
      await new Promise((resolve) => setTimeout(resolve, 100));
    assert.equal(remaining(), 0);
  } else {
    const observations = await page.evaluate(
      async ({ urls, backend, variant }) => {
        const { createRuntime } = await import("/app/inference/runtime.js");
        const { documentTensor } = await import("/app/inference/tensor.js");
        const timings = { loadMs: 0, sessionMs: 0, inferenceMs: 0, runs: 0 };
        const runner = await createRuntime(backend, urls, timings, 1, variant);
        const load = async (name) => (await fetch("/fixtures/" + name)).arrayBuffer();
        const results = [];
        try {
          for (const [model, w, h] of [
            ["native", 1024, 1024],
            ["printed", 1024, 1024],
            ["stage1", 960, 960],
            ["stage1", 1280, 1280],
            ["factorized", 640, 256],
            ["hybrid", 512, 160],
          ]) {
            const native = model === "native";
            let data;
            if (w === 1024) {
              data = documentTensor(new Uint8Array(await load(native ? "native.rgb" : "tile.rgb")));
              if (native) {
                const ref = new Float32Array(await load("native.input"));
                if (ref.length !== data.length || !data.every((x, i) => x === ref[i]))
                  throw new Error("NCHW mismatch");
              }
            } else {
              data = new Float32Array(3 * w * h);
              for (let i = 0; i < data.length; i++) data[i] = ((i * 73) % 251) / 255;
            }
            const before = timings.inferenceMs;
            const output = await runner.run(native ? "printed" : model, data, w, h);
            const ref = new Float32Array(
              await load((native ? model : model + "-" + w) + ".output"),
            );
            if (output.length !== ref.length) throw new Error("Shape mismatch");
            const offset = ["stage1", "factorized"].includes(model) ? (4 * w * h * 21) / 1024 : 0;
            let scores = 0,
              boxes = 0;
            for (let i = 0; i < ref.length; i++) {
              const delta = Math.abs(output[i] - ref[i]);
              if (i < offset) boxes = Math.max(boxes, delta);
              else scores = Math.max(scores, delta);
            }
            const check = { model, w, h, boxes, scores, ms: timings.inferenceMs - before };
            console.log(JSON.stringify(check));
            results.push(check);
          }
        } finally {
          await runner.dispose();
        }
        console.log(JSON.stringify(timings));
        return results;
      },
      { urls, backend, variant: forceJspi ? "jspi" : backend },
    );
    for (const { scores, boxes } of observations) {
      assert.ok(scores < 0.0002, "Probability mismatch " + scores);
      assert.ok(boxes < 0.1, "Box mismatch " + boxes);
    }
  }

  console.log("Runtime requests", [
    ...new Set(
      requests.filter((url) => url.includes("generated/")).map((url) => url.split("/").pop()),
    ),
  ]);
  assert.ok(requests.every((url) => new URL(url).origin === origin));
  const jspi = gpu && requests.some((url) => url.endsWith("/ort.jspi.min.mjs"));
  assert.ok(requests.some((url) => url.endsWith("/ort." + (jspi ? "jspi" : backend) + ".min.mjs")));
  if (forceJspi) assert.ok(jspi, "JSPI was not imported");
  const gpuSuffix = jspi ? ".jspi" : ".asyncify";
  if (!process.argv.includes("--recovery"))
    assert.ok(requests.some((url) => url.endsWith("threaded" + (gpu ? gpuSuffix : "") + ".wasm")));
  if (!gpu) assert.ok(!requests.some((url) => /jsep|asyncify|webgpu|jspi/.test(url)));
} finally {
  await browser?.close();
  server.close();
}
