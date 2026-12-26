import { expect, test } from "@playwright/test";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createInterface } from "node:readline";
import { mkdir, writeFile } from "node:fs/promises";
import { setTimeout as pause } from "node:timers/promises";
import { choose, fixtures, gpu, preview } from "./preview.js";

const metrics = ["rss", "largest", "gpu", "total", "pss", "vram"];
const peak = (rows) =>
  Object.fromEntries(
    metrics.map((k) => {
      const data = rows.map((row) => row[k]).filter(Number.isFinite);
      return [k, data.length ? Math.round(Math.max(...data)) : null];
    }),
  );
// Only process types and IDs for this isolated browser go to the sampler.
async function probe(page) {
  const cdp = await page.context().browser().newBrowserCDPSession();
  const sampler = spawn("python3", ["tests/pwa/memory.py"], { stdio: ["pipe", "pipe", "inherit"] });
  const ended = once(sampler, "exit");
  const rows = [];
  createInterface({ input: sampler.stdout }).on("line", (line) => rows.push(JSON.parse(line)));
  const start = performance.now();
  let stage = "blank",
    pending;
  async function read() {
    const { processInfo } = await cdp.send("SystemInfo.getProcessInfo");
    sampler.stdin.write(
      JSON.stringify([
        stage,
        Math.round(performance.now() - start),
        processInfo.map((p) => [p.id, p.type]),
      ]) + "\n",
    );
  }
  const timer = setInterval(() => {
    pending ??= read().finally(() => (pending = undefined));
  }, 40);
  await read();
  await pause(320);
  return {
    stage(name) {
      stage = name;
    },
    async finish() {
      clearInterval(timer);
      await pending;
      await read();
      sampler.stdin.end();
      const [status] = await ended;
      expect(status).toBe(0);
      await cdp.detach();
      const phases = [...new Set(rows.map((r) => r.phase))];
      const gaps = rows
        .slice(1)
        .map((r, i) => r.ms - rows[i].ms)
        .sort((a, b) => a - b);
      const summary = {
        before: peak(rows.filter((r) => r.phase === "blank")),
        peak: peak(rows),
        end: peak(rows.slice(-3)),
        interval: gaps[Math.floor(gaps.length / 2)],
        maxGap: gaps.at(-1),
        phases: Object.fromEntries(phases.map((n) => [n, peak(rows.filter((r) => r.phase === n))])),
      };
      console.log("Memory MiB", summary);
      return { rows, summary };
    },
  };
}

async function installTrace(page) {
  await page.addInitScript(() => {
    const sw = globalThis.navigator.serviceWorker;
    const doc = globalThis.document;
    const clock = () => Math.round(performance.now());
    const events = [];
    globalThis.flow = events;
    events.push({ type: "initial", ms: clock(), controlled: !!sw.controller });
    sw.addEventListener("controllerchange", () =>
      events.push({ type: "controller", ms: clock(), controlled: !!sw.controller }),
    );
    let previous;
    new globalThis.MutationObserver(() => {
      const status = doc.getElementById("readiness")?.textContent;
      if (!status || previous === status) return;
      previous = status;
      events.push({ type: "status", ms: clock(), status, controlled: !!sw.controller });
    }).observe(doc, { subtree: true, childList: true, characterData: true });
    const Original = globalThis.Worker;
    globalThis.Worker = class extends Original {
      constructor(url, opts) {
        super(url, opts);
        const file = String(url);
        this.kind = file.endsWith("/inference/worker.js") ? "ocr" : null;
        if (file.endsWith("/geometry/worker.js")) this.kind = "geometry";
        if (!this.kind) return;
        events.push({ type: "start", ms: clock(), kind: this.kind });
        this.addEventListener("message", ({ data }) => {
          if (this.kind === "geometry") {
            events.push({
              type: "proposal",
              ms: clock(),
              accepted: data?.accepted === true,
              elapsed: data?.computeMs,
              scratch: data?.scratchBytes,
            });
          } else if (data?.result) {
            events.push({ type: "output", ms: clock(), backend: data.result.backend });
          }
        });
      }
      postMessage(input, ...args) {
        if (this.kind === "ocr") {
          events.push({
            type: "input",
            ms: clock(),
            reader: input.reader,
            backend: input.backend,
            threads: input.threads,
            size: input.size,
            crop: !!input.corners,
          });
        } else if (this.kind === "geometry") {
          events.push({ type: "pixels", ms: clock(), bytes: input.data.byteLength });
        }
        super.postMessage(input, ...args);
      }
      terminate() {
        super.terminate();
        if (this.kind) events.push({ type: "stop", ms: clock(), kind: this.kind });
        this.kind = null;
      }
    };
  });
}
const events = (page) => page.evaluate(() => globalThis.flow);

async function reload(page, hard) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Page.enable");
  const nav = page.waitForNavigation({ waitUntil: "load" });
  await cdp.send("Page.reload", { ignoreCache: hard });
  const response = await nav;
  await page.waitForFunction(
    () =>
      /ready offline|unavailable/i.test(
        globalThis.document.getElementById("readiness")?.textContent,
      ),
    null,
    { timeout: 70000 },
  );
  const trace = await events(page);
  await cdp.detach();
  console.log("Reload", { hard, viaWorker: response.fromServiceWorker(), trace });
  expect(response.fromServiceWorker()).toBe(!hard);
  return { hard, trace };
}
const highResolution = process.env.PWA_FLOW_PAGE;
const baseline = process.env.PWA_FLOW_BASELINE === "1";
const backend = gpu ? "webgpu" : "wasm";

async function capture(page, memory, mode, label, { accepted = false, large = false } = {}) {
  memory.stage(label + " choose");
  await choose(page, mode);
  await expect(page.locator("#readiness")).toContainText("ready offline");
  const chooser = page.waitForEvent("filechooser");
  await page.locator("#import").click();
  const picker = await chooser;
  const from = (await events(page)).length;
  memory.stage(label + " preview");
  const imported = Date.now();
  await picker.setFiles(large ? highResolution : fixtures[mode]);
  await expect(page.locator("#preview")).toBeVisible();
  const previewMs = Date.now() - imported;
  const geometry = mode === "document" && !baseline;
  if (geometry) {
    memory.stage(label + " detection");
    await expect(page.locator("#edge-status")).toHaveAttribute(
      "data-state",
      /^(accepted|review|rejected)$/,
    );
    if (large) await expect(page.locator("#edge-status")).toHaveAttribute("data-state", "accepted");
  }
  const readyMs = Date.now() - imported;
  if (large && geometry) {
    memory.stage(label + " corners");
    await page.locator("#adjust").click();
    await expect(page.locator("#review")).toHaveAttribute("data-outline", "suggested");
    if (!accepted) {
      await page.locator("#undo-crop").click();
      await expect(page.locator("#review")).toHaveAttribute("data-outline", "original");
    }
  }
  if (accepted) {
    const handle = page.getByRole("button", { name: "Top left corner", exact: true });
    const points = () => page.locator("#outline polygon").getAttribute("points");
    const before = await points();
    await handle.press("ArrowRight");
    expect(await points()).not.toBe(before);
    await handle.press("ArrowLeft");
    await page.locator("#done").click();
  }
  await page
    .locator("#code")
    .selectOption(mode === "document" && !large ? "russian" : "englishUncontracted");
  await expect(page.locator("#scan")).toBeEnabled();
  await pause(200);
  memory.stage(label + " translate");
  const started = Date.now();
  await page.locator("#scan").click();
  await page.waitForFunction(
    () =>
      !globalThis.document.getElementById("result").hidden ||
      !!globalThis.document.getElementById("error").textContent,
    null,
    { timeout: 240000 },
  );
  const ms = Date.now() - started;
  memory.stage(label + " result");
  await expect(page.locator("#error")).toBeEmpty();
  const raw = await page.locator("#cells").textContent();
  const text = await page.locator("#text").textContent();
  const history = (await events(page)).slice(from);
  const input = history.find((e) => e.type === "input");
  const output = history.find((e) => e.type === "output");
  expect(input?.backend).toBe(backend);
  expect(output?.backend).toBe(backend);
  expect(input.crop).toBe(accepted);
  expect(history.some((e) => e.kind === "geometry" && e.type === "start")).toBe(geometry);
  if (!large) {
    expect(text.toLowerCase()).toContain(mode === "document" ? "алфавит" : "mate");
    if (mode === "signs") expect(raw).toBe("⠍⠁⠞⠑");
  } else {
    expect(raw.length > 0 && text.length > 0).toBe(true);
    const expected = accepted ? process.env.PWA_FLOW_CROPPED : process.env.PWA_FLOW_FULL;
    if (expected) {
      const { createHash } = await import("node:crypto");
      const hash = createHash("sha256")
        .update(raw + "\n" + text)
        .digest("hex");
      expect(hash === expected, "Raw cells and translation match the local benchmark").toBe(true);
    }
  }
  console.log("Scan", { label, ms, previewMs, readyMs, characters: text.length, history });
  await pause(350);
  memory.stage(label + " clear");
  await page.locator("#again").click();
  await expect(page.locator("#readiness")).toContainText("ready offline");
  await pause(160);
  return { ms, previewMs, readyMs, raw, text };
}

test("profile the complete reader flow in a dedicated Linux Chromium process", async () => {
  test.skip(
    process.env.PWA_FLOW !== "1",
    "Use PWA_FLOW=1 for the local Linux process and GPU memory report.",
  );
  test.setTimeout(1800000);
  const results = {};
  let memory;
  const app = await preview({
    viewport: { width: 1280, height: 900 },
    beforeNavigation: async (page, offline) => {
      memory = await probe(page);
      await installTrace(page);
      memory.stage(offline ? "cold offline" : "homepage");
      let initial = !offline;
      page.on("framenavigated", (frame) => {
        if (initial && frame === page.mainFrame() && frame.url().endsWith("/app/")) {
          initial = false;
          memory.stage("launch");
        }
      });
    },
  });
  try {
    const page = await app.open();
    const first = await events(page);
    for (const reader of ["document", "signs"]) {
      memory.stage("install " + reader);
      await choose(page, reader);
      await page.locator("#prepare").click();
      await expect(page.locator("#readiness")).toContainText("ready offline");
      memory.stage("ready " + reader);
      await pause(450);
    }
    const count = app.downloads.length;
    const reloads = [];
    // A direct fetch to the pack URL could succeed while bypassing the
    // integrity-checked cache. Check the response source as well as the
    // download count, then translate in the bypassed tab itself.
    const bypassed = [];
    page.context().on("response", (response) => {
      const url = new URL(response.url());
      if (url.pathname.includes("/generated/offline/packs/") && !response.fromServiceWorker())
        bypassed.push(url.pathname.split("/").at(-1));
    });
    for (const hard of [false, true, false]) {
      memory.stage(hard ? "hard reload" : "normal reload");
      const run = await reload(page, hard);
      reloads.push(run);
      if (!(hard && baseline)) {
        expect(run.trace.at(-1).status).toContain("ready offline");
        expect(run.trace.at(-1).controlled).toBe(true);
      }
      if (hard && !baseline) {
        expect(run.trace[0].controlled).toBe(false);
        await capture(page, memory, "signs", "hard reload sign");
        expect(app.downloads.length).toBe(count);
        expect(bypassed).toEqual([]);
      }
      await pause(350);
    }
    results.online = { ...(await memory.finish()), first, reloads };
    memory = null;
    const p = await app.open(true);
    const readings = {};
    const timings = {};
    async function read(mode, label, options) {
      const { raw, text, ...times } = await capture(p, memory, mode, label, options);
      const key = options?.large ? label : mode;
      const value = { raw, text };
      if (readings[key]) expect(JSON.stringify(value) === JSON.stringify(readings[key])).toBe(true);
      readings[key] = value;
      timings[label] = times;
    }
    await read("document", "first page");
    await read("signs", "first sign");
    if (highResolution) {
      await read("document", "12 MP original", { large: true });
      if (!baseline) await read("document", "12 MP accepted", { large: true, accepted: true });
    }
    await read("signs", "repeat sign");
    await read("document", "repeat page");
    memory.stage("idle");
    await pause(9500);
    await expect.poll(() => p.workers().length).toBe(0);
    const history = await events(p);
    const live = new Set();
    for (const e of history) {
      if (e.type === "start") {
        expect(live.size, "No overlapping reader and geometry workers").toBe(0);
        live.add(e.kind);
      }
      if (e.type === "stop") expect(live.delete(e.kind)).toBe(true);
    }
    expect(live.size).toBe(0);
    expect(app.downloads.length).toBe(count);
    results.offline = { ...(await memory.finish()), history, timings };
    memory = null;
    const root = "node_modules/.pwa-flow/";
    await mkdir(root, { recursive: true });
    const name = (baseline ? "before-" : "after-") + backend + ".json";
    await writeFile(root + name, JSON.stringify(results), { mode: 0o600 });
    console.log("Saved", root + name);
  } finally {
    await memory?.finish();
    await app.close();
  }
});
