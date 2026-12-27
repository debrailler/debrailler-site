import { expect, test } from "@playwright/test";
import { choose, gpu, importPhoto, preview, scan } from "./preview.js";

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

async function install(page) {
  await choose(page, "signs");
  await page.locator("#prepare").click();
  await expect(page.locator("#readiness")).toContainText("ready offline");
  return page.evaluate(async () => (await import("/app/reader.js")).getStatus("signs"));
}

async function record(page) {
  await page.evaluate(() => {
    const Original = globalThis.Worker;
    const events = (globalThis.testEvents = []);
    globalThis.Worker = class extends Original {
      constructor(url, options) {
        super(url, options);
        this.reader = String(url).endsWith("/inference/worker.js");
        if (this.reader)
          this.addEventListener("message", ({ data }) => {
            if (data.result)
              events.push([
                data.result.timings.runtime,
                data.result.timings.runs,
                data.result.timings.threads,
              ]);
          });
      }
      postMessage(data, ...rest) {
        if (this.reader) events.push(data.variant || data.backend);
        super.postMessage(data, ...rest);
      }
      terminate() {
        if (this.reader) events.push("end");
        super.terminate();
      }
    };
  });
}

async function checkRead(page, expected) {
  await record(page);
  const result = await scan(page, "signs");
  expect(result.cells).toBe("⠍⠁⠞⠑");
  expect(result.text.toLowerCase()).toBe("mate");
  expect(await page.evaluate(() => globalThis.testEvents)).toEqual(expected);
  await expect.poll(() => page.workers().length).toBe(0);
}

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
    await offline.evaluate(async () => {
      const { manifest, cacheName } = await (await import("/app/offline/worker.js")).readBuild();
      const cache = await globalThis.caches.open(cacheName);
      const key = "objects/" + manifest.files["stage1.onnx"].sha256;
      const saved = await cache.match(key);
      const data = new Uint8Array(await saved.arrayBuffer());
      data[23] ^= 17;
      await cache.put(key, new Response(data, { headers: saved.headers }));
    });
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
    expect(plan).toMatchObject({ variant: "wasm", ready: true, bytes: 59693868 });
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
