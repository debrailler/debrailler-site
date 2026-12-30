import { expect, test } from "@playwright/test";
import { choose, gpu, importPhoto, preview, readerStatus, scan } from "./preview.js";

// Faults are confined to the disposable test profile's copy of the shell.
// The published worker contains no environment overrides or test hooks.
async function inject(page, path, prefix) {
  return page.evaluate(
    async ({ path, prefix }) => {
      const cache = await globalThis.caches.open(
        (await globalThis.caches.keys()).find((name) => name.includes(":shell:")),
      );
      const response = await cache.match(path);
      const source = await response.text();
      await cache.put(path, new Response(prefix + "\n" + source, { headers: response.headers }));
    },
    { path, prefix },
  );
}

async function install(page, reader = "signs") {
  await choose(page, reader);
  await page.locator("#prepare").click();
  await expect(page.locator("#readiness")).toContainText("ready offline");
  return readerStatus(page, reader);
}

async function corruptModel(page, file) {
  await page.evaluate(async (file) => {
    const { manifest, cacheName } = await (await import("/app/offline/worker.js")).readBuild();
    const cache = await globalThis.caches.open(cacheName);
    const key = "objects/" + manifest.files[file].sha256;
    const saved = await cache.match(key);
    const data = new Uint8Array(await saved.arrayBuffer());
    data[23] ^= 17;
    await cache.put(key, new Response(data, { headers: saved.headers }));
  }, file);
}

async function record(page, includeTranslation = false) {
  await page.evaluate((trackTranslation) => {
    const Original = globalThis.Worker;
    const events = (globalThis.testEvents = []);
    globalThis.Worker = class extends Original {
      constructor(url, options) {
        super(url, options);
        this.reader = String(url).endsWith("/inference/worker.js");
        if (this.reader)
          this.addEventListener("message", ({ data }) => {
            if (data.warmed) globalThis.readerReady = true;
            if (data.result)
              events.push([
                data.result.timings.runtime,
                data.result.timings.runs,
                data.result.timings.threads,
              ]);
          });
      }
      postMessage(data, ...rest) {
        // Count each backend attempt once even if Translate adopts a review worker.
        if (this.reader && !this.warming) events.push(data.variant || data.backend);
        if (trackTranslation && ["warm", "translate"].includes(data.action))
          events.push(data.action);
        this.warming = !!data.warm;
        super.postMessage(data, ...rest);
      }
      terminate() {
        if (this.reader) events.push("end");
        super.terminate();
      }
    };
  }, includeTranslation);
}

async function checkRead(page, expected) {
  await record(page);
  const result = await scan(page, "signs");
  expect(result.cells).toBe("⠍⠁⠞⠑");
  expect(result.text.toLowerCase()).toBe("mate");
  expect(await page.evaluate(() => globalThis.testEvents)).toEqual(expected);
  await expect.poll(() => page.workers().length).toBe(0);
}

async function recordDesktop(page) {
  await page.evaluate(() => {
    Object.defineProperty(navigator, "deviceMemory", { value: 8 });
    Object.defineProperty(navigator, "hardwareConcurrency", { value: 8 });
  });
  await record(page);
}

test("Signs review prepares only the detector, releases on Retake and reuses it on Translate", async () => {
  test.skip(process.env.PWA_NO_ISOLATION === "1", "Requires an isolated desktop");
  const app = await preview();
  try {
    const { variant: backend } = await install(await app.open());
    const count = app.downloads.length;
    const page = await app.open(true);
    await recordDesktop(page);
    app.runtime.clear();
    const events = () => page.evaluate(() => globalThis.testEvents);
    await importPhoto(page, "signs");
    await expect.poll(events).toEqual([backend]);
    await page.locator("#retake").click();
    await expect.poll(() => page.workers().length).toBe(0);
    await expect.poll(events).toEqual([backend, "end"]);

    await page.evaluate(() => {
      globalThis.testEvents.length = 0;
      globalThis.readerReady = false;
    });
    app.runtime.clear();
    await importPhoto(page, "signs");
    await page.waitForFunction(() => globalThis.readerReady);
    expect([...app.runtime].filter((f) => f.endsWith(".onnx"))).toEqual([
      expect.stringMatching(/^stage1(\.fp16)?\.onnx$/),
    ]);
    await page.locator("#scan").click();
    await expect(page.locator("#cells")).toHaveText("⠍⠁⠞⠑");
    await expect(page.locator("#text")).toHaveText(/mate/i);
    await page.locator("#again").click();
    await expect.poll(() => page.workers().length).toBe(0);
    expect(await events()).toEqual([backend, [backend, 7, expect.any(Number)], "end"]);
    expect(app.downloads).toHaveLength(count);
  } finally {
    await app.close();
  }
});

async function refuseSharedHeap(page) {
  await inject(
    page,
    "inference/worker.js",
    `globalThis.addEventListener("message", ({ data }) => {
        if (data.threads > 1) {
          WebAssembly.Memory = class { constructor() { throw new RangeError("Shared heap refused"); } };
        }
      });`,
  );
}

test("a failed threaded Signs prewarm stays downgraded across Retake offline", async () => {
  test.skip(gpu || process.env.PWA_NO_ISOLATION === "1");
  const app = await preview();
  try {
    await install(await app.open());
    const count = app.downloads.length;
    const page = await app.open(true);
    await recordDesktop(page);
    await refuseSharedHeap(page);
    const events = () => page.evaluate(() => globalThis.testEvents);
    await importPhoto(page, "signs");
    await expect.poll(events).toEqual(["wasm", "end"]);
    await page.locator("#retake").click();
    await importPhoto(page, "signs");
    // Wait for the pack lookup before checking that no new pool was started.
    await page.evaluate(async () => (await import("/app/reader.js")).prewarm("signs"));
    expect(await events()).toEqual(["wasm", "end"]);
    await page.locator("#scan").click();
    await expect(page.locator("#text")).toHaveText(/mate/i);
    expect(await events()).toEqual(["wasm", "end", "wasm", ["wasm", 7, 1], "end"]);
    await expect.poll(() => page.workers().length).toBe(0);
    expect(app.downloads).toHaveLength(count);
  } finally {
    await app.close();
  }
});

test("cancelling while queued for the scan lock releases the warm detector before retry", async () => {
  test.skip(process.env.PWA_NO_ISOLATION === "1", "Requires an isolated desktop");
  const app = await preview();
  try {
    const { variant } = await install(await app.open());
    const count = app.downloads.length;
    const page = await app.open(true);
    await recordDesktop(page);
    await importPhoto(page, "signs");
    await page.waitForFunction(() => globalThis.readerReady);
    await page.evaluate(() => {
      navigator.locks.request(
        "debrailler:scan:/app/",
        () =>
          new Promise((release) => {
            globalThis.releaseLock = release;
          }),
      );
    });
    await page.locator("#scan").click();
    await page.waitForFunction(async () =>
      (await navigator.locks.query()).pending.some(
        (lock) => lock.name === "debrailler:scan:/app/" && lock.mode === "shared",
      ),
    );
    await page.locator("#cancel").click();
    await expect(page.locator("#scan")).toBeEnabled();
    expect(await page.evaluate(() => globalThis.testEvents)).toEqual([variant, "end"]);
    await expect.poll(() => page.workers().length, { timeout: 5000 }).toBe(0);
    await page.evaluate(() => globalThis.releaseLock());
    await page.locator("#scan").click();
    await expect(page.locator("#text")).toHaveText(/mate/i);
    expect(app.downloads).toHaveLength(count);
  } finally {
    await app.close();
  }
});

test("Signs with unknown memory waits for inference to finish before starting translation", async () => {
  const app = await preview();
  try {
    const page = await app.open();
    await install(page);
    await page.evaluate(() => {
      Object.defineProperty(navigator, "deviceMemory", { value: undefined });
    });
    await record(page, true);
    await importPhoto(page, "signs");
    await page.evaluate(async () => (await import("/app/reader.js")).prewarm("signs"));
    expect(await page.evaluate(() => globalThis.testEvents)).toEqual([]);
    await expect.poll(() => page.workers().length).toBe(0);
    await page.locator("#scan").click();
    await expect(page.locator("#cells")).toHaveText("⠍⠁⠞⠑");
    await expect(page.locator("#text")).toHaveText(/mate/i);
    expect(await page.evaluate(() => globalThis.testEvents.slice(-2))).toEqual([
      "end",
      "translate",
    ]);
    expect(await page.evaluate(() => globalThis.testEvents)).not.toContain("warm");
    await expect.poll(() => page.workers().length).toBe(0);
  } finally {
    await app.close();
  }
});

test("a worker without JSPI installs only Asyncify and plain CPU and reads from a cold offline process", async () => {
  test.skip(!gpu);
  const app = await preview();
  try {
    const page = await app.open();
    await inject(
      page,
      "offline/probe.js",
      'Object.defineProperty(WebAssembly,"promising",{value:undefined});',
    );
    await page.reload();
    expect((await install(page)).variant).toBe("webgpu");
    expect(app.downloads.some((f) => f.includes("jspi"))).toBe(false);
    expect(app.downloads).toContain("ort-wasm-simd-threaded.asyncify.wasm");
    const count = app.downloads.length;
    const offline = await app.open(true);
    await checkRead(offline, ["webgpu", ["webgpu", 7, 1], "end"]);
    expect(app.downloads).toHaveLength(count);
  } finally {
    await app.close();
  }
});

for (const [fault, prefix] of [
  [
    "JSPI disabled in scan worker",
    'Object.defineProperty(WebAssembly,"promising",{value:undefined});',
  ],
  [
    "device loss",
    `const request=GPUAdapter.prototype.requestDevice;
    GPUAdapter.prototype.requestDevice=async function(...args){
      const device=await request.apply(this,args);
      const submit=device.queue.submit.bind(device.queue);
      device.queue.submit=(...commands)=>{
        submit(...commands);device.destroy();
      };
      return device;
    };`,
  ],
  ["GPU unavailable in scan worker", 'Object.defineProperty(navigator,"gpu",{value:undefined});'],
]) {
  test("JSPI offline recovery on " + fault, async () => {
    test.skip(!gpu);
    const app = await preview();
    try {
      const page = await app.open();
      expect((await install(page)).variant).toBe("jspi");
      expect(app.downloads.some((f) => f.includes("asyncify"))).toBe(false);
      const count = app.downloads.length;
      const offline = await app.open(true);
      await inject(offline, "inference/worker.js", prefix);
      await checkRead(offline, ["jspi", "end", "wasm", ["wasm", 7, 1], "end"]);
      expect(app.downloads).toHaveLength(count);
    } finally {
      await app.close();
    }
  });
}

for (const [fault, prefix] of [
  ["blocked", 'globalThis.Worker=class{constructor(){throw new Error("Subworkers unavailable")}};'],
  [
    "timeout",
    `const later=globalThis.setTimeout;
   globalThis.setTimeout=(fn,n,...args)=>later(fn,n===30000?5:n,...args);
   globalThis.Worker=class extends Worker{postMessage(){}};`,
  ],
]) {
  test("single-thread Signs recovers when its detector is " + fault, async () => {
    test.skip(gpu);
    const app = await preview({ mobile: true });
    try {
      const status = await install(await app.open());
      expect(status.variant).toBe("wasm");
      const offline = await app.open(true);
      await inject(offline, "inference/worker.js", prefix);
      await checkRead(offline, ["wasm", ["wasm", 7, 1], "end"]);
      expect([...app.runtime].some((f) => /webgpu|asyncify|jspi/.test(f))).toBe(false);
    } finally {
      await app.close();
    }
  });
}

test("cancelling a nested detector scan closes both workers, then a fresh offline scan succeeds", async () => {
  test.skip(gpu);
  const app = await preview({ mobile: true });
  try {
    await install(await app.open());
    const offline = await app.open(true);
    await importPhoto(offline, "signs");
    const detector = offline.waitForEvent("worker", (w) => w.url().endsWith("/detector-worker.js"));
    await offline.locator("#scan").click();
    await detector;
    await offline.locator("#cancel").click();
    await expect(offline.locator("#busy")).not.toBeVisible();
    await expect.poll(() => offline.workers().length).toBe(0);
    await expect(offline.locator("#result")).not.toBeVisible();
    await record(offline);
    await offline.locator("#scan").click();
    await expect(offline.locator("#cells")).toHaveText("⠍⠁⠞⠑");
    expect(await offline.evaluate(() => globalThis.testEvents)).toEqual([
      "wasm",
      ["wasm", 7, 1],
      "end",
    ]);
    await expect.poll(() => offline.workers().length).toBe(0);
  } finally {
    await app.close();
  }
});

test("a corrupted local model cannot create a session or silently redownload", async () => {
  test.skip(gpu);
  const app = await preview({ mobile: true });
  try {
    await install(await app.open());
    const count = app.downloads.length;
    const offline = await app.open(true);
    await corruptModel(offline, "stage1.onnx");
    await importPhoto(offline, "signs");
    await offline.locator("#scan").click();
    await expect(offline.locator("#error")).not.toBeEmpty();
    await expect(offline.locator("#result")).not.toBeVisible();
    expect(
      await offline.evaluate(
        async () => (await (await import("/app/reader.js")).getStatus("signs")).ready,
      ),
    ).toBe(false);
    expect(app.downloads).toHaveLength(count);
    await expect.poll(() => offline.workers().length).toBe(0);
  } finally {
    await app.close();
  }
});

// Exercise the optional model path even on hardware without shader-f16.
// The probe still has to execute on a real GPU. Only override the reader's
// feature check, leaving ORT's device negotiation and FP32 kernels intact.
async function installFp16(page, reader) {
  await inject(
    page,
    "offline/probe.js",
    `
    const send = globalThis.postMessage.bind(globalThis);
    globalThis.postMessage = data => send(data?.variant === "jspi" ? {...data, f16: true} : data);
  `,
  );
  await page.reload();
  expect(await install(page, reader)).toMatchObject({ variant: "jspi", fp16: true });
}

const selectFp16 = `
  const has = GPUSupportedFeatures.prototype.has;
  GPUSupportedFeatures.prototype.has = function(feature) {
    if (feature !== "shader-f16") return has.call(this, feature);
    GPUSupportedFeatures.prototype.has = has;
    return true;
  };
`;

test("a corrupt optional Document model falls back offline and repair downloads only that model", async () => {
  test.skip(!gpu);
  const app = await preview();
  try {
    const page = await app.open();
    await installFp16(page, "document");
    const count = app.downloads.length;
    await page.context().setOffline(true);
    await corruptModel(page, "printed.fp16.onnx");
    await inject(page, "inference/worker.js", selectFp16);
    app.runtime.clear();
    await record(page);
    await importPhoto(page, "document");
    await expect.poll(() => page.evaluate(() => globalThis.testEvents)).toEqual(["jspi", "end"]);
    await page.locator("#scan").click();
    await expect(page.locator("#text")).toContainText("алфавит");
    await expect(page.locator("#cells")).toContainText("⠁⠇⠋⠁⠺⠊⠞");
    expect([...app.runtime].filter((file) => file.endsWith(".onnx"))).toEqual([
      "printed.fp16.onnx",
      "printed.onnx",
    ]);
    expect(await page.evaluate(() => globalThis.testEvents)).toEqual([
      "jspi",
      "end",
      "jspi",
      ["jspi", 17, 1],
      "end",
    ]);
    const status = () => readerStatus(page, "document");
    expect(await status()).toMatchObject({ ready: true, variant: "jspi", fp16: false });
    expect(app.downloads).toHaveLength(count);
    await page.context().setOffline(false);
    await page.locator("#again").click();
    await page.locator("#preferences").click();
    await page.locator('[data-pack="document"] [data-accelerate]').click();
    await expect.poll(status).toMatchObject({ ready: true, fp16: true });
    expect(app.downloads.slice(count)).toEqual(["printed.fp16.onnx"]);
  } finally {
    await app.close();
  }
});

for (const both of [false, true]) {
  test(
    "offline Signs retries a rejected FP16 session on FP32" + (both ? " then WASM" : ""),
    async () => {
      test.skip(!gpu);
      const app = await preview();
      try {
        await installFp16(await app.open(), "signs");
        const count = app.downloads.length;
        const offline = await app.open(true);
        const entry = await offline.evaluate(
          async () =>
            (await (await import("/app/offline/index.js")).openReader("signs"))["ort.jspi.min.mjs"],
        );
        await inject(
          offline,
          "inference/worker.js",
          selectFp16 +
            `
        import { InferenceSession } from ${JSON.stringify(entry)};
        const create = InferenceSession.create;
        InferenceSession.create = function(graph, options) {
          if (${both} || options.externalData[0].path.endsWith(".fp16.onnx")) {
            throw new Error("Session rejected");
          }
          return create.call(this, graph, options);
        };
      `,
        );
        app.runtime.clear();
        const final = both ? "wasm" : "jspi";
        await checkRead(offline, [
          "jspi",
          "end",
          ...(both ? ["jspi", "end"] : []),
          final,
          [final, 7, 1],
          "end",
        ]);
        expect([...app.runtime].filter((file) => file.endsWith(".onnx"))).toEqual([
          "stage1.fp16.onnx",
          "stage1.onnx",
          "factorized.onnx",
          "hybrid.onnx",
        ]);
        expect(await readerStatus(offline, "signs")).toMatchObject({ ready: true, fp16: true });
        expect(app.downloads).toHaveLength(count);
      } finally {
        await app.close();
      }
    },
  );
}

test("a worker that cannot initialize its GPU certifies only a cold-startable CPU reader", async () => {
  test.skip(!gpu);
  const app = await preview({ mobile: true });
  try {
    const page = await app.open();
    await inject(
      page,
      "offline/probe.js",
      'GPUAdapter.prototype.requestDevice=async()=>{throw new Error("No device")};',
    );
    await page.reload();
    const status = await install(page);
    expect(status.variant).toBe("wasm");
    expect(app.downloads).toContain("ort.jspi.min.mjs");
    expect(app.downloads.some((f) => f.includes("asyncify"))).toBe(false);
    const count = app.downloads.length;
    const offline = await app.open(true);
    app.runtime.clear();
    await checkRead(offline, ["wasm", ["wasm", 7, 1], "end"]);
    expect([...app.runtime].some((f) => /webgpu|asyncify|jspi/.test(f))).toBe(false);
    expect(app.downloads).toHaveLength(count);
  } finally {
    await app.close();
  }
});

for (const [fault, prefix] of [
  [
    "detached input",
    `const post=Worker.prototype.postMessage;
    Worker.prototype.postMessage=function(job,...rest){
      if(job.input)job.input.buffer.transfer(0);
      post.call(this,job,...rest);
    };`,
  ],
  [
    "detector prediction timeout",
    `const later=globalThis.setTimeout;
   globalThis.setTimeout=(fn,n,...args)=>later(fn,n===180000?5:n,...args);
   const post=Worker.prototype.postMessage;
   Worker.prototype.postMessage=function(job,...rest){
     if(!job.input)post.call(this,job,...rest);
   };`,
  ],
  [
    "wrong descriptor digest",
    `const digest=crypto.subtle.digest.bind(crypto.subtle);
    crypto.subtle.digest=(algorithm,bytes)=>bytes.byteLength===112067 ?
       Promise.resolve(new Uint8Array(32).buffer):digest(algorithm,bytes);`,
  ],
]) {
  test("one-thread Signs fails closed and releases all workers on " + fault, async () => {
    test.skip(gpu);
    const app = await preview({ mobile: true });
    try {
      await install(await app.open());
      const count = app.downloads.length;
      const offline = await app.open(true);
      await inject(offline, "inference/worker.js", prefix);
      if (fault === "wrong descriptor digest")
        await inject(offline, "inference/detector-worker.js", prefix);
      await importPhoto(offline, "signs");
      await offline.locator("#scan").click();
      await expect(offline.locator("#error")).not.toBeEmpty();
      await expect(offline.locator("#result")).not.toBeVisible();
      await expect.poll(() => offline.workers().length).toBe(0);
      expect(app.downloads).toHaveLength(count);
    } finally {
      await app.close();
    }
  });
}

test("capability failures prevent setup before any model download", async () => {
  const app = await preview();
  try {
    const page = await app.open();
    for (const name of ["Worker", "OffscreenCanvas", "createImageBitmap"]) {
      const other = await page.context().newPage();
      await other.addInitScript(
        (name) => Object.defineProperty(globalThis, name, { value: undefined }),
        name,
      );
      await other.goto("/app/");
      await expect(other.locator("#readiness")).toContainText("browser");
      await expect(other.locator("#prepare")).toBeHidden();
      await expect(
        other.evaluate(async () => (await import("/app/reader.js")).prepare("signs")),
      ).rejects.toThrow(/browser/);
      await other.close();
    }
    expect(app.downloads).toEqual([]);
  } finally {
    await app.close();
  }
});

test("a sibling can remove and restore Liblouis after a failed first import", async () => {
  const app = await preview();
  try {
    const page = await app.open();
    const other = await page.context().newPage();
    await other.goto("/app/");
    await page.evaluate(async () =>
      (await import("/app/reader.js")).prepare("document", { backend: "wasm" }),
    );
    await other.evaluate(async () => (await import("/app/reader.js")).clear("document"));
    const translate = () =>
      page.evaluate(async () =>
        (await import("/app/reader.js")).translate("⠃", "englishContracted"),
      );
    await expect(translate()).rejects.toThrow(/unavailable/);
    await other.evaluate(async () =>
      (await import("/app/reader.js")).prepare("document", { backend: "wasm" }),
    );
    const count = app.downloads.length;
    await page.context().setOffline(true);
    expect(await translate()).toBe("but");
    expect(app.downloads).toHaveLength(count);
  } finally {
    await app.close();
  }
});

test("the single-thread watchdog resets on progress and releases a hung reader for offline retry", async () => {
  test.skip(gpu);
  const app = await preview({ mobile: true });
  try {
    await install(await app.open());
    const page = await app.open(true);
    await importPhoto(page, "signs");
    await page.clock.install();
    await page.evaluate(() => {
      const Base = globalThis.Worker;
      globalThis.Worker = class extends Base {
        postMessage(input, ...args) {
          if (input?.reader) {
            globalThis.Worker = Base;
            globalThis.notifyProgress = () =>
              this.onmessage({ data: { progress: { phase: "inference", loaded: 0.5, total: 1 } } });
          } else super.postMessage(input, ...args);
        }
      };
    });
    await page.locator("#scan").click();
    await page.waitForFunction(() => !!globalThis.notifyProgress);
    await page.clock.fastForward(120000);
    await page.evaluate(() => globalThis.notifyProgress());
    await page.clock.fastForward(120000);
    await expect(page.locator("#busy")).toBeVisible();
    await expect(page.locator("#cpu-scan-note")).toBeVisible();
    await expect(page.locator("#patience")).toBeHidden();
    await page.clock.fastForward(61000);
    await expect(page.locator("#error")).toContainText("stopped responding");
    await expect.poll(() => page.workers().length).toBe(0);
    await page.locator("#scan").click();
    await expect(page.locator("#text")).toHaveText(/mate/i);
  } finally {
    await app.close();
  }
});

test("failed first JSPI download still boots and scans Document on CPU after an offline restart", async () => {
  test.skip(!gpu);
  const app = await preview();
  try {
    const page = await app.open();
    await page.evaluate(() => {
      const fetch = globalThis.fetch;
      globalThis.fetch = (url, options) =>
        String(url).endsWith("jspi.wasm")
          ? Promise.reject(new Error("interrupted"))
          : fetch(url, options);
    });
    await page.locator("#prepare").click();
    await expect(page.locator("#readiness")).toContainText("ready offline");
    expect(app.downloads).toContain("ort.jspi.min.mjs");
    const count = app.downloads.length;
    const offline = await app.open(true);
    const plan = await offline.evaluate(async () =>
      (await import("/app/reader.js")).getStatus("document"),
    );
    expect(plan).toMatchObject({ variant: "wasm", ready: true, bytes: 59699212 });
    const result = await scan(offline, "document");
    expect(result.text).toContain("алфавит");
    expect(app.downloads).toHaveLength(count);
  } finally {
    await app.close();
  }
});

test("a missing receipt can be rebuilt offline from verified files without a download", async () => {
  const app = await preview();
  try {
    const page = await app.open();
    await page.evaluate(async () => {
      await (await import("/app/reader.js")).prepare("document", { backend: "wasm" });
      const cache = await globalThis.caches.open("debrailler:/app/:assets");
      await cache.delete("active/document");
    });
    const count = app.downloads.length;
    const offline = await app.open(true);
    await expect(offline.locator("#prepare")).toHaveText("Finish setup");
    await offline.locator("#prepare").click();
    await expect(offline.locator("#readiness")).toContainText("ready offline");
    await offline.locator("#mode label").last().click();
    await expect(offline.locator("#prepare")).toBeDisabled();
    await expect(offline.locator("#readiness")).toContainText("needs a connection");
    expect(app.downloads).toHaveLength(count);
  } finally {
    await app.close();
  }
});

test("a cancelled threaded scan can retry and a failed pool downgrades the page offline", async () => {
  test.skip(gpu || process.env.PWA_NO_ISOLATION === "1");
  const app = await preview();
  try {
    await install(await app.open());
    const count = app.downloads.length;
    const page = await app.open(true);
    await page.evaluate(() => {
      Object.defineProperties(navigator, {
        hardwareConcurrency: { value: 16 },
        deviceMemory: { value: 8 },
      });
      const events = (globalThis.poolEvents = []);
      globalThis.Worker = class extends globalThis.Worker {
        constructor(...args) {
          super(...args);
          this.addEventListener("message", ({ data }) => {
            if (!this.pool) return;
            if (data.progress?.phase === "inference") globalThis.inferenceStarted = true;
            if (data.result) events.push("read " + data.result.timings.threads);
          });
        }
        postMessage(input, ...args) {
          if (input.warm === "signs" && events.includes("read 1"))
            events.push("unexpected prewarm");
          if (input.reader && input.backend === "wasm") {
            this.pool = input.threads;
            events.push(input.threads);
          }
          super.postMessage(input, ...args);
        }
        terminate() {
          if (this.pool) events.push("end " + this.pool);
          super.terminate();
        }
      };
    });
    await importPhoto(page, "signs");
    await page.locator("#scan").click();
    await page.waitForFunction(() => globalThis.inferenceStarted);
    await page.locator("#cancel").click();
    await expect(page.locator("#scan")).toBeEnabled();
    await expect.poll(() => page.workers().length).toBe(0);
    const events = () => page.evaluate(() => globalThis.poolEvents);
    expect(await events()).toEqual([4, "end 4"]);

    await refuseSharedHeap(page);
    await page.locator("#scan").click();
    await expect(page.locator("#text")).toHaveText(/mate/i);
    const first = [4, "end 4", 4, "end 4", 1, "read 1", "end 1"];
    expect(await events()).toEqual(first);
    await page.locator("#again").click();
    await page.evaluate(async () => (await import("/app/reader.js")).prewarm("signs"));
    expect(await events()).toEqual(first);
    expect((await scan(page, "signs")).cells).toBe("⠍⠁⠞⠑");
    expect(await events()).toEqual([...first, 1, "read 1", "end 1"]);
    await expect.poll(() => page.workers().length).toBe(0);
    expect(app.downloads).toHaveLength(count);
  } finally {
    await app.close();
  }
});

test("a threaded desktop without a memory estimate releases its worker on result", async () => {
  test.skip(gpu || process.env.PWA_NO_ISOLATION === "1");
  const app = await preview();
  try {
    await install(await app.open());
    const page = await app.open(true);
    await page.evaluate(() => {
      Object.defineProperties(navigator, {
        hardwareConcurrency: { value: 16 },
        deviceMemory: { value: undefined },
        maxTouchPoints: { value: 0 },
        platform: { value: "Linux x86_64" },
        userAgent: {
          value: "Mozilla/5.0 (X11; Linux x86_64; rv:151.0) Gecko/20100101 Firefox/151.0",
        },
      });
    });
    await checkRead(page, ["wasm", ["wasm", 7, 4], "end"]);
  } finally {
    await app.close();
  }
});
