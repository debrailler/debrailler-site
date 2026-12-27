import { chromium, devices, expect } from "@playwright/test";
import { once } from "node:events";
import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { resolve } from "node:path";
import { createInterface } from "node:readline";

export const gpu = process.env.PWA_GPU === "1";
const flags = [
  "--enable-unsafe-webgpu",
  "--ignore-gpu-blocklist",
  "--enable-gpu",
  "--enable-features=Vulkan",
  "--use-angle=vulkan",
  "--disable-vulkan-surface",
];
const launchOptions = gpu
  ? {
      channel: "chromium",
      args: flags,
      ignoreDefaultArgs: ["--enable-unsafe-swiftshader"],
    }
  : { args: ["--disable-webgpu"] };

export const fixtures = {
  document: "site/assets/images/field-page.webp",
  signs: "site/assets/images/field-canberra.webp",
};

export function readerStatus(page, reader) {
  return page.evaluate(async (mode) => (await import("/app/reader.js")).getStatus(mode), reader);
}

// Downloads include the FP32 fallback. A successful scan reads only the selected precision.
export function modelFiles(reader, { fp16 }, includeFallback = false) {
  const names = reader === "document" ? ["printed"] : ["stage1", "factorized", "hybrid"];
  const base = names.map((name) => name + ".onnx");
  if (!fp16) return base;
  const half = names.map((name) => name + ".fp16.onnx");
  return includeFallback ? [...base, ...half] : half;
}

export async function preview({
  candidate = process.env.PWA_CANDIDATE === "1",
  viewport = { width: 390, height: 844 },
  deviceScaleFactor = 1,
  mobile = false,
  beforeNavigation,
} = {}) {
  const profile = await mkdtemp(resolve("node_modules", ".pwa-test-"));
  let server;
  async function start(useCandidate, port = "0") {
    const args = ["tools/pwa/preview.py", "--port", port];
    if (process.env.PWA_NO_ISOLATION === "1") args.push("--portable");
    server = spawn("python3", args, {
      stdio: ["ignore", "pipe", "inherit"],
      env: { ...process.env, PWA_CANDIDATE: useCandidate ? "1" : "0" },
    });
    const reader = createInterface({ input: server.stdout });
    return new Promise((resolve, reject) => {
      reader.once("line", (message) => resolve(new URL(message.slice(5)).origin));
      server.once("error", reject);
      server.once("exit", () => reject(new Error("Start failed. Run npm run build:pwa first.")));
    });
  }
  const baseURL = await start(candidate);
  let context;
  const unsafeRequests = [];
  const downloads = [];
  const runtime = new Set();
  const failures = [];

  async function stop() {
    if (server.exitCode !== null || server.signalCode !== null) return;
    const stopped = once(server, "exit");
    server.kill();
    await stopped;
  }

  return {
    downloads,
    runtime,
    failures,
    baseURL,
    async upgrade() {
      await stop();
      expect(await start(true, new URL(baseURL).port)).toBe(baseURL);
    },
    async open(offline = false) {
      // Reopen the same profile in a new browser process. The origin is
      // physically stopped before offline startup, including for SW fetches.
      await context?.close();
      if (offline) await stop();
      context = await chromium.launchPersistentContext(profile, {
        ...launchOptions,
        baseURL,
        offline,
        viewport,
        deviceScaleFactor,
        ...(mobile
          ? { isMobile: true, hasTouch: true, userAgent: devices["Pixel 7"].userAgent }
          : {}),
      });
      context.on("request", (request) => {
        const { origin, protocol, pathname, search } = new URL(request.url());
        if (protocol === "blob:" || protocol === "data:") return;
        if (origin !== baseURL || request.method() !== "GET" || search || request.postData()) {
          unsafeRequests.push(request.resourceType());
        }
        const file = pathname.split("/").at(-1);
        if (file.startsWith("ort") || file.endsWith(".onnx")) runtime.add(file);
        if (request.headers()["x-debrailler-download"]) downloads.push(file);
      });
      context.on("weberror", () => failures.push("page exception"));
      const page = context.pages()[0];
      page.on("crash", () => failures.push("crash"));
      page.setDefaultTimeout(30_000);
      await beforeNavigation?.(page, offline);
      if (!offline) {
        await page.goto("/");
        await expect(page.locator("a.open-app").first()).toBeVisible();
        expect(downloads).toEqual([]);
        await page.locator("a.open-app").first().click();
      } else {
        const response = await page.goto("/app/");
        expect(response.fromServiceWorker()).toBe(true);
      }
      await expect(page.locator("#reader")).toBeVisible();
      await expect(page.locator("#readiness")).toHaveText(
        offline ? /ready offline|needs a connection|finish setup/i : /· |ready offline/i,
      );
      const info = await page.evaluate(async (hardware) => {
        const startup = performance.now();
        let a = await navigator.gpu?.requestAdapter();
        if (!a && hardware) {
          await new Promise((resolve) => setTimeout(resolve, 350));
          a = await navigator.gpu?.requestAdapter();
        }
        return {
          browser: navigator.userAgent,
          adapter: a && {
            vendor: a.info.vendor,
            arch: a.info.architecture,
            software: a.info.isFallbackAdapter,
          },
          startMs: Math.round(startup),
          online: navigator.onLine,
          isolated: globalThis.crossOriginIsolated,
        };
      }, gpu);
      console.log("Reader startup", info);
      if (gpu) expect(info.adapter?.software).toBe(false);
      expect(info.online).toBe(!offline);
      expect(info.isolated).toBe(process.env.PWA_NO_ISOLATION !== "1");
      return page;
    },
    async close() {
      await context?.close();
      await stop();
      await rm(profile, { recursive: true, force: true });
      expect(unsafeRequests).toEqual([]);
      expect(failures).toEqual([]);
    },
  };
}

export async function choose(page, reader) {
  const choice = page.locator('input[name=reader][value="' + reader + '"]');
  if (!(await choice.isChecked())) await choice.locator("..").click();
  await expect(page.locator("#readiness")).toHaveText(
    new RegExp("^" + reader + " reader (· |ready offline)", "i"),
  );
}

export async function importPhoto(page, reader, { side, code } = {}) {
  await choose(page, reader);
  const picker = page.waitForEvent("filechooser");
  await page.locator("#import").click();
  await (await picker).setFiles(fixtures[reader]);
  if (side) await page.locator("#page-side").selectOption(side);
  await page
    .locator("#code")
    .selectOption(code ?? (reader === "document" ? "russian" : "englishUncontracted"));
}

export async function scan(page, reader, crop = false, choices) {
  await importPhoto(page, reader, choices);
  if (crop) {
    await page.locator("#adjust").click();
    // The keyboard crop below is measured from the full photo.
    await page.locator("#reset-corners").click();
    for (const name of ["Bottom left corner", "Bottom right corner"]) {
      const handle = page.getByRole("button", { name });
      await handle.press("Shift+ArrowUp");
      await handle.press("Shift+ArrowUp");
      await handle.press("ArrowUp");
    }
    await page.locator("#done").click();
  }
  const start = Date.now();
  await page.locator("#scan").click();
  await page.waitForFunction(
    () => {
      return (
        !globalThis.document.querySelector("#result").hidden ||
        !!globalThis.document.querySelector("#error").textContent
      );
    },
    null,
    { timeout: 240_000 },
  );
  expect(await page.locator("#error").textContent()).toBe("");
  const text = await page.locator("#text").textContent();
  await page.locator("#raw summary").click();
  const cells = await page.locator("#cells").textContent();
  console.log("UI scan", {
    reader,
    ms: Date.now() - start,
    characters: text.length,
    rawLength: cells.length,
  });
  expect(cells).toMatch(/[\u2801-\u28ff]/u);
  expect(text.length).toBeGreaterThan(0);
  return { cells, text };
}
