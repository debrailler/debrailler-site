/* global window, caches */
import { expect, test } from "@playwright/test";
import { createServer } from "node:http";
import { readFile, writeFile } from "node:fs/promises";
import { extname, join, resolve, sep } from "node:path";
import { buildOffline } from "../../tools/offline/build.mjs";
import { fixture } from "../offline/fixture.js";

const mime = {
  ".js": "text/javascript",
  ".html": "text/html",
  ".webmanifest": "application/manifest+json",
  ".png": "image/png",
};
let site;
let server;
let url;
let fetched;
let corrupt;

test.beforeEach(async ({ page }) => {
  site = await fixture();
  fetched = [];
  corrupt = "";
  server = createServer(async (req, res) => {
    try {
      const path = new URL(req.url, "http://localhost").pathname;
      const file = resolve(site.root, "." + path + (path.endsWith("/") ? "index.html" : ""));
      if (!file.startsWith(site.root + sep)) throw new Error();
      const contents = await readFile(file);
      if (req.headers["x-debrailler-download"]) fetched.push(path.split("/").pop());
      if (corrupt && path.endsWith(corrupt)) contents[contents.length - 1] ^= 1;
      res.setHeader("Content-Type", mime[extname(file)] ?? "application/octet-stream");
      if (path.startsWith("/app/")) {
        res.setHeader("Cross-Origin-Opener-Policy", "same-origin");
        res.setHeader("Cross-Origin-Embedder-Policy", "require-corp");
      }
      res.end(contents);
    } catch {
      res.writeHead(404).end();
    }
  });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  url = "http://127.0.0.1:" + server.address().port + "/app/";
  await page.goto(url);
  await load(page);
});
test.afterEach(async () => {
  server.close();
  server.closeAllConnections();
  await site.remove();
});

async function load(page) {
  await page.evaluate(async () => {
    window.api = await import("./offline/index.js");
    await window.api.initOffline();
  });
}

function status(page, reader = "document") {
  return page.evaluate((reader) => window.api.getStatus(reader, { backend: "wasm" }), reader);
}
function prepare(page, reader = "document") {
  return page.evaluate((reader) => window.api.prepare(reader, { backend: "wasm" }), reader);
}

test("only the chosen reader is cached and a new tab can open and load every file offline", async ({
  page,
  context,
}) => {
  expect((await status(page)).ready).toBe(false);
  expect(fetched).toEqual([]);
  const prepared = await prepare(page);
  expect(prepared.ready).toBe(true);
  expect(fetched).toEqual(site.manifest.readers.document);
  expect(await status(page, "signs")).toMatchObject({ ready: false, removable: false });
  expect((await status(page, "signs")).cachedBytes).toBeGreaterThan(0);
  await page.close();
  await context.setOffline(true);
  const reopened = await context.newPage();
  await reopened.goto(url + "?from=home");
  await load(reopened);
  expect((await status(reopened)).ready).toBe(true);
  const warm = await prepare(reopened);
  expect(warm.timings.files).toEqual([]);
  expect(await reopened.evaluate(() => globalThis.crossOriginIsolated)).toBe(true);
  // Simulate the same verified bytes saved by a previous nonisolated release.
  await reopened.evaluate(async (sha) => {
    const cache = await caches.open("debrailler:/app/:assets");
    const key = "./objects/" + sha;
    const cached = await cache.match(key);
    const headers = new Headers(cached.headers);
    headers.delete("Cross-Origin-Embedder-Policy");
    headers.delete("Cross-Origin-Resource-Policy");
    await cache.put(key, new Response(cached.body, { headers }));
  }, site.manifest.files["ort-wasm-simd-threaded.mjs"].sha256);
  const bytes = await reopened.evaluate(async (urls) => {
    let count = 0;
    for (const url of Object.values(urls)) {
      const response = await fetch(url);
      if (!response.ok) throw new Error("Missing file");
      if (
        response.headers.get("Cross-Origin-Embedder-Policy") !== "require-corp" ||
        response.headers.get("Cross-Origin-Resource-Policy") !== "same-origin"
      )
        throw new Error("Missing isolation headers");
      count += (await response.arrayBuffer()).byteLength;
    }
    return count;
  }, warm.urls);
  expect(bytes).toBe(warm.bytes);
  expect(fetched).toEqual(site.manifest.readers.document);
  await context.setOffline(false);
  await reopened.goto(new URL("../", url).href);
  expect(await reopened.evaluate(() => !!navigator.serviceWorker.controller)).toBe(false);
});

test("cancel, checksum failure, retry, eviction and removing one reader", async ({ page }) => {
  const name = await page.evaluate(async () => {
    const controller = new AbortController();
    try {
      await window.api.prepare("document", {
        backend: "wasm",
        signal: controller.signal,
        onProgress: ({ file }) => {
          if (file === "printed.onnx") controller.abort();
        },
      });
    } catch (error) {
      return error.name;
    }
  });
  expect(name).toBe("AbortError");
  const incomplete = await status(page);
  expect(incomplete.ready).toBe(false);
  expect(incomplete.bytes - incomplete.cachedBytes).toBe(site.manifest.files["printed.onnx"].bytes);
  corrupt = "printed.onnx";
  await expect(prepare(page)).rejects.toThrow(/checksum/);
  expect((await status(page)).ready).toBe(false);
  corrupt = "";
  expect((await prepare(page)).timings.files).toHaveLength(1);
  expect((await prepare(page, "signs")).timings.files).toHaveLength(3);
  await page.evaluate(() => window.api.clear("signs"));
  expect((await status(page)).ready).toBe(true);
  expect(await status(page, "signs")).toMatchObject({ ready: false, removable: false });
  await page.evaluate(async (sha) => {
    const cache = await caches.open("debrailler:/app/:assets");
    await cache.delete("./objects/" + sha);
  }, site.manifest.files["louis.wasm"].sha256);
  expect((await status(page)).ready).toBe(false);
  const retry = await prepare(page);
  expect(retry.timings.files.map((file) => file.file)).toEqual(["louis.wasm"]);
});

test("an interrupted update keeps the prior verified generation", async ({ page, context }) => {
  const first = await prepare(page);
  const hash = site.manifest.files["printed.onnx"].sha256;
  await writeFile(join(site.app, "generated/inference/printed.onnx"), "version two");
  const next = await buildOffline(site.app);
  await page.evaluate(async () => {
    const registration = await navigator.serviceWorker.ready;
    await registration.update();
  });
  await expect
    .poll(() => page.evaluate(async () => !!(await navigator.serviceWorker.ready).waiting))
    .toBe(true);
  expect((await status(page)).version).toBe(first.version);
  await page.close();
  const fresh = await context.newPage();
  await fresh.goto(new URL("../", url).href);
  await expect
    .poll(() =>
      fresh.evaluate(async (release) => {
        const shells = (await caches.keys()).filter((name) =>
          name.startsWith("debrailler:/app/:shell:"),
        );
        return shells.length === 1 && shells[0].endsWith(release);
      }, next.release),
    )
    .toBe(true);
  await fresh.goto(url);
  await load(fresh);
  expect((await status(fresh)).version).toBe(next.manifest.version);
  corrupt = "printed.onnx";
  await expect(prepare(fresh)).rejects.toThrow(/checksum/);
  const previous = () =>
    fresh.evaluate(async (hash) => {
      const cache = await caches.open("debrailler:/app/:assets");
      const saved = await cache.match("./active/document");
      return {
        version: (await saved.json()).version,
        exists: !!(await cache.match("./objects/" + hash)),
      };
    }, hash);
  expect(await previous()).toEqual({ version: first.version, exists: true });
  corrupt = "";
  expect((await prepare(fresh)).timings.files).toHaveLength(1);
  expect(await previous()).toEqual({ version: next.manifest.version, exists: false });
});

test("quota failure is retryable, and a deferred install prompt is used once", async ({ page }) => {
  await page.evaluate(() => {
    navigator.storage.estimate = async () => ({ quota: 100, usage: 99 });
  });
  await expect(prepare(page)).rejects.toThrow(/storage/);
  expect(fetched).toEqual([]);
  expect((await status(page)).ready).toBe(false);
  const result = await page.evaluate(async () => {
    let calls = 0;
    let state;
    const stop = window.api.observeInstall((value) => {
      state = value;
    });
    const event = new Event("beforeinstallprompt", { cancelable: true });
    event.prompt = () => {
      calls++;
    };
    event.userChoice = Promise.resolve({ outcome: "accepted" });
    window.dispatchEvent(event);
    const available = state.available;
    const accepted = await window.api.promptInstall();
    await window.api.promptInstall();
    window.dispatchEvent(new Event("appinstalled"));
    stop();
    return { calls, available, accepted, installed: state.installed };
  });
  expect(result).toEqual({ calls: 1, available: true, accepted: true, installed: true });
});

test("parallel tabs share downloads and a missing shell entry revokes offline readiness", async ({
  page,
  context,
}) => {
  const other = await context.newPage();
  await other.goto(url);
  await load(other);
  const packs = await Promise.all([prepare(other), prepare(page)]);
  expect(packs.flatMap((pack) => pack.timings.files)).toHaveLength(
    site.manifest.readers.document.length,
  );
  expect(fetched).toEqual(site.manifest.readers.document);
  await page.evaluate(async (release) => {
    const cache = await caches.open("debrailler:/app/:shell:" + release);
    await cache.delete("./manifest.webmanifest");
  }, site.release);
  expect((await status(other)).ready).toBe(false);
  expect((await prepare(other)).timings.files).toHaveLength(0);
  expect((await status(page)).ready).toBe(true);
});

// Tiny synthetic files cannot execute ORT. Model only the two worker replies
// here. The full PWA tests exercise both real worker probes and the GPU.
async function selectProbe(page, variant = "webgpu", smoke = variant) {
  await page.evaluate(
    ({ variant, smoke }) => {
      const Real = globalThis.Worker;
      globalThis.Worker = class {
        constructor(url, opts) {
          if (!String(url).endsWith("/offline/probe.js")) return new Real(url, opts);
        }
        postMessage(job) {
          queueMicrotask(() => this.onmessage({ data: job.urls ? smoke : variant }));
        }
        terminate() {}
      };
    },
    { variant, smoke },
  );
}

test("enabling GPU adds only its runtime and keeps offline CPU fallback", async ({ page }) => {
  await selectProbe(page);
  const cpu = await prepare(page);
  const gpu = await page.evaluate(() => window.api.prepare("document", { backend: "webgpu" }));
  expect(gpu.bytes).toBeGreaterThan(cpu.bytes);
  await page.reload();
  await load(page);
  const reopened = await page.evaluate(async () => {
    Object.defineProperty(navigator, "gpu", { value: { requestAdapter: async () => null } });
    return window.api.prepare("document");
  });
  expect(reopened.urls).toEqual(gpu.urls);
  expect(reopened.timings.files).toHaveLength(0);
  expect(gpu.timings.files.map((file) => file.file)).toEqual(site.manifest.gpu);
  expect((await status(page)).ready).toBe(true);
  expect(fetched).toEqual([...site.manifest.readers.document, ...site.manifest.gpu]);
});

test("a forced reload checks receipts and verified objects before reporting ready", async ({
  page,
}) => {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Page.enable");
  async function reload() {
    const loaded = page.waitForEvent("load");
    await cdp.send("Page.reload", { ignoreCache: true });
    await loaded;
    expect(await page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(false);
    await load(page);
    expect(await page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
    return status(page);
  }
  const first = await prepare(page);
  const count = fetched.length;
  await page.evaluate(async () => {
    const cache = await caches.open("debrailler:/app/:assets");
    await cache.put("./active/document", new Response("{"));
  });
  expect((await reload()).ready).toBe(false);
  expect((await prepare(page)).timings.files).toEqual([]);
  expect(fetched).toHaveLength(count);

  const file = site.manifest.files["printed.onnx"];
  await page.evaluate(async (sha) => {
    const cache = await caches.open("debrailler:/app/:assets");
    const url = "./objects/" + sha;
    const current = await cache.match(url);
    const headers = new Headers(current.headers);
    headers.set("X-Debrailler-SHA256", "wrong");
    await cache.put(url, new Response(current.body, { headers }));
  }, file.sha256);
  expect(await reload()).toMatchObject({ ready: false, cachedBytes: first.bytes - file.bytes });
  const url = first.urls["printed.onnx"];
  expect(await page.evaluate(async (url) => (await fetch(url)).status, url)).toBe(503);
  expect(fetched).toHaveLength(count);
  expect((await prepare(page)).timings.files.map((entry) => entry.file)).toEqual(["printed.onnx"]);
  expect((await reload()).ready).toBe(true);
  expect(fetched).toHaveLength(count + 1);

  // Even if a damaged body keeps the original metadata, the inference
  // fetch uses SRI and must reject it before the model reaches the runtime.
  const integrity = "sha256-" + Buffer.from(file.sha256, "hex").toString("base64");
  const accepted = await page.evaluate(
    async ({ key, url, integrity }) => {
      const cache = await caches.open("debrailler:/app/:assets");
      const current = await cache.match(key);
      const bytes = new Uint8Array(await current.arrayBuffer());
      bytes[0] ^= 1;
      await cache.put(key, new Response(bytes, { headers: current.headers }));
      return fetch(url, { integrity }).then(
        () => true,
        () => false,
      );
    },
    { key: "./objects/" + file.sha256, url, integrity },
  );
  expect(accepted).toBe(false);
  expect(fetched).toHaveLength(count + 1);
});

test("hard reload during a pack change keeps old clients on their checked release", async ({
  page,
  context,
}) => {
  const first = await prepare(page);
  const count = fetched.length;
  const old = await context.newPage();
  await old.goto(url);
  await load(old);
  await writeFile(join(site.app, "generated/inference/printed.onnx"), "updated model");
  const next = await buildOffline(site.app);
  const cdp = await context.newCDPSession(page);
  await cdp.send("Page.enable");
  const loaded = page.waitForEvent("load");
  await cdp.send("Page.reload", { ignoreCache: true });
  await loaded;
  const loading = load(page);
  await expect
    .poll(() => old.evaluate(async () => !!(await navigator.serviceWorker.ready).waiting))
    .toBe(true);
  expect(await status(old)).toMatchObject({ ready: true, version: first.version });
  expect(await page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(false);
  await old.close();
  await loading;
  expect(await status(page)).toMatchObject({ ready: false, version: next.manifest.version });
  expect(fetched).toHaveLength(count);
  expect((await prepare(page)).timings.files.map((entry) => entry.file)).toEqual(["printed.onnx"]);
});

test("GPU upgrade preserves the CPU receipt across corruption and abort, then repairs only missing objects", async ({
  page,
}) => {
  await selectProbe(page, "jspi");
  const cpu = await prepare(page);
  const upgrade = () => page.evaluate(() => window.api.prepare("document", { backend: "webgpu" }));
  const jspi = site.manifest.jspi;
  corrupt = jspi[1];
  await expect(upgrade()).rejects.toThrow(/checksum/);
  expect(await status(page)).toMatchObject({ ready: true, bytes: cpu.bytes, variant: "wasm" });
  corrupt = "";
  const aborted = await page.evaluate(async (file) => {
    const ctrl = new AbortController();
    try {
      await window.api.prepare("document", {
        backend: "webgpu",
        signal: ctrl.signal,
        onProgress: (p) => {
          if (p.file === file) ctrl.abort();
        },
      });
    } catch (error) {
      return error.name;
    }
  }, jspi[2]);
  expect(aborted).toBe("AbortError");
  expect((await status(page)).ready).toBe(true);
  const done = await upgrade();
  expect(done.variant).toBe("jspi");
  expect(done.timings.files.map((x) => x.file)).toEqual([jspi[2]]);
  expect(fetched.filter((x) => x.endsWith(".onnx"))).toEqual(["printed.onnx"]);
  expect(Object.keys(done.urls).filter((x) => x.includes("asyncify"))).toEqual([]);
  expect(done.bytes).toBe(cpu.bytes + jspi.reduce((n, k) => n + site.manifest.files[k].bytes, 0));
  await page.evaluate(async (sha) => {
    const cache = await caches.open("debrailler:/app/:assets");
    await cache.delete("./objects/" + sha);
  }, site.manifest.files[jspi[1]].sha256);
  const opened = await page.evaluate(() => window.api.openReader("document"));
  expect(Object.keys(opened).sort()).toEqual(Object.keys(cpu.urls).sort());
  expect((await upgrade()).timings.files.map((x) => x.file)).toEqual([jspi[1]]);
});

test("a failed GPU smoke check certifies only complete CPU assets", async ({ page }) => {
  await selectProbe(page, "jspi", "wasm");
  const result = await page.evaluate(() => window.api.prepare("signs"));
  expect(result).toMatchObject({ variant: "wasm", backend: "wasm", ready: true });
  expect(Object.keys(result.urls)).toEqual(site.manifest.readers.signs);
  expect((await status(page, "signs")).ready).toBe(true);
  expect(fetched.some((f) => f.includes("asyncify"))).toBe(false);
});

test("confirmed same-length cache corruption revokes only the failed object", async ({ page }) => {
  await prepare(page);
  const hash = site.manifest.files["printed.onnx"].sha256;
  await page.evaluate(async (sha) => {
    const cache = await caches.open("debrailler:/app/:assets");
    const key = "./objects/" + sha;
    const previous = await cache.match(key);
    const data = new Uint8Array(await previous.arrayBuffer());
    data[17] ^= 127;
    await cache.put(key, new Response(data, { headers: previous.headers }));
    await window.api.checkModel("document", "printed.onnx");
  }, hash);
  expect((await status(page)).ready).toBe(false);
  await expect(page.evaluate(() => window.api.openReader("document"))).rejects.toThrow(/Download/);
  expect((await prepare(page)).timings.files.map((x) => x.file)).toEqual(["printed.onnx"]);
});

test("insufficient space for acceleration preserves the existing CPU installation", async ({
  page,
}) => {
  await selectProbe(page, "jspi");
  const original = await prepare(page);
  await page.evaluate(() =>
    Object.defineProperty(navigator.storage, "estimate", {
      value: async () => ({ usage: 1, quota: 1 }),
    }),
  );
  await expect(
    page.evaluate(() => window.api.prepare("document", { backend: "webgpu" })),
  ).rejects.toThrow(/storage/);
  expect(await status(page)).toMatchObject({ ready: true, bytes: original.bytes });
  expect(fetched).toEqual(site.manifest.readers.document);
});

test("a failed JSPI upgrade keeps the previous verified Asyncify receipt", async ({ page }) => {
  await selectProbe(page, "webgpu");
  const previous = await page.evaluate(() => window.api.prepare("document", { backend: "webgpu" }));
  expect(previous.variant).toBe("webgpu");
  await page.reload();
  await load(page);
  await selectProbe(page, "jspi", "wasm");
  const upgraded = await page.evaluate(() => window.api.prepare("document", { backend: "webgpu" }));
  expect(upgraded.urls).toEqual(previous.urls);
  expect(upgraded.variant).toBe("webgpu");
  expect(upgraded.timings.files.map((entry) => entry.file)).toEqual(site.manifest.jspi);
  expect(await page.evaluate(() => window.api.openReader("document"))).toEqual(previous.urls);
});

for (const fault of ["quota", "corrupt", "abort"]) {
  test("fresh CPU receipt survives optional acceleration " + fault, async ({ page, context }) => {
    await selectProbe(page, "jspi");
    const { manifest } = site;
    const cpu = manifest.readers.document.reduce((sum, key) => sum + manifest.files[key].bytes, 0);
    if (fault === "corrupt") corrupt = manifest.jspi[2];
    const result = await page.evaluate(
      async ({ cpu, fault, file }) => {
        const controller = new AbortController();
        if (fault === "quota") navigator.storage.estimate = async () => ({ quota: cpu, usage: 0 });
        try {
          const pack = await window.api.prepare("document", {
            signal: controller.signal,
            onProgress: ({ file: key }) => {
              if (fault === "abort" && key === file) controller.abort();
            },
          });
          return pack.variant;
        } catch (error) {
          return error.name;
        }
      },
      { cpu, fault, file: manifest.jspi[1] },
    );
    expect(result).toBe(fault === "abort" ? "AbortError" : "wasm");
    await page.close();
    await context.setOffline(true);
    const cold = await context.newPage();
    await cold.goto(url);
    await load(cold);
    expect(await cold.evaluate(() => window.api.getStatus("document"))).toMatchObject({
      ready: true,
      variant: "wasm",
      bytes: cpu,
    });
    expect((await prepare(cold)).timings.files).toEqual([]);
    expect(fetched.filter((x) => x.endsWith(".onnx"))).toEqual(["printed.onnx"]);
  });
}

test("replaced GPU files are pruned only after the last sibling receipt and active scan release them", async ({
  page,
  context,
}) => {
  await selectProbe(page, "webgpu");
  for (const mode of ["signs", "document"])
    await page.evaluate((mode) => window.api.prepare(mode), mode);
  const other = await context.newPage();
  await other.goto(url);
  await load(other);
  await selectProbe(other, "jspi");
  const upgrade = (mode) =>
    other.evaluate((mode) => window.api.prepare(mode, { backend: "webgpu" }), mode);
  const old = () =>
    other.evaluate(
      async (hashes) => {
        const cache = await caches.open("debrailler:/app/:assets");
        return (await cache.keys()).filter((req) => hashes.includes(req.url.split("/").pop()))
          .length;
      },
      site.manifest.gpu.map((key) => site.manifest.files[key].sha256),
    );
  await upgrade("document");
  expect(await old()).toBe(3);
  await page.evaluate(
    () =>
      new Promise((start) => {
        window.scan = window.api.withReader(
          "signs",
          {},
          () =>
            new Promise((end) => {
              window.end = end;
              start();
            }),
        );
      }),
  );
  const upgrading = upgrade("signs");
  await expect
    .poll(() => other.evaluate(async () => (await window.api.getStatus("signs")).variant))
    .toBe("jspi");
  expect(await old()).toBe(3);
  await page.evaluate(() => window.end());
  await upgrading;
  expect(await old()).toBe(0);
  expect(fetched.filter((x) => x.endsWith(".onnx"))).toHaveLength(4);
});
