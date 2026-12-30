import { test, expect } from "@playwright/test";
import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import { choose, fixtures, gpu, modelFiles, preview, readerStatus, scan } from "./preview.js";

async function install(page, reader) {
  await choose(page, reader);
  await page.locator("#prepare").click();
  await expect(page.locator("#readiness")).toContainText("ready offline");
  const info = await readerStatus(page, reader);
  expect(info.backend).toBe(gpu ? "webgpu" : "wasm");
  if (gpu) await expect(page.locator("#cpu-note")).toBeHidden();
  else await expect(page.locator("#cpu-note")).toBeVisible();
  expect(info.cachedBytes).toBe(info.bytes);
  console.log("Verified pack", reader, info);
  return info;
}

test("the installable reader fetches only the requested runtime and Signs models", async () => {
  const app = await preview();
  try {
    const page = await app.open();
    const cdp = await page.context().newCDPSession(page);
    await expect(page.locator('link[rel="manifest"]')).toHaveAttribute(
      "crossorigin",
      "use-credentials",
    );
    const manifest = await cdp.send("Page.getAppManifest");
    expect(manifest.errors).toEqual([]);
    expect(manifest.url).toBe(app.baseURL + "/app/manifest.webmanifest");
    const icons = await page.evaluate(async ({ icons }) => {
      return Promise.all(
        icons.map(async ({ src, sizes, purpose }) => {
          const response = await fetch(src);
          const bitmap = await globalThis.createImageBitmap(await response.blob());
          const actual = bitmap.width + "x" + bitmap.height;
          bitmap.close();
          return [purpose || "any", sizes, actual, response.headers.get("content-type")];
        }),
      );
    }, JSON.parse(manifest.data));
    expect(icons).toEqual([
      ["any", "192x192", "192x192", "image/png"],
      ["any", "512x512", "512x512", "image/png"],
      ["maskable", "512x512", "512x512", "image/png"],
    ]);
    const install = await cdp.send("Page.getInstallabilityErrors");
    expect(install.installabilityErrors).toEqual([]);
    await expect(page.locator("#install")).toBeVisible();
    expect(app.runtime.size).toBe(0);
    // Import before downloading. The user must explicitly choose Download & translate.
    const sign = await scan(page, "signs");
    expect(sign.text.toLowerCase()).toBe("mate");
    expect(sign.cells).toBe("⠍⠁⠞⠑");
    const plan = await readerStatus(page, "signs");
    const expected = [
      ...modelFiles("signs", plan, true),
      "ort.wasm.min.mjs",
      "ort-wasm-simd-threaded.mjs",
      "ort-wasm-simd-threaded.wasm",
    ];
    if (gpu) {
      if (plan.variant === "jspi")
        expected.push(
          "ort.jspi.min.mjs",
          "ort-wasm-simd-threaded.jspi.mjs",
          "ort-wasm-simd-threaded.jspi.wasm",
        );
      else
        expected.push(
          "ort.webgpu.min.mjs",
          "ort-wasm-simd-threaded.asyncify.mjs",
          "ort-wasm-simd-threaded.asyncify.wasm",
        );
    }
    expect([...app.runtime].sort()).toEqual(expected.sort());
  } finally {
    await app.close();
  }
});

test("open from the website, install two packs, then relaunch without a server", async () => {
  const app = await preview();
  try {
    let page = await app.open();
    await expect(page.locator("#install")).toBeVisible();
    expect(app.downloads).toEqual([]);
    const documentPlan = await install(page, "document");
    expect(app.downloads).toContain("printed.onnx");
    expect(app.downloads).toContain("ort.wasm.min.mjs");
    expect(app.downloads).toContain("ort-wasm-simd-threaded.wasm");
    expect(app.downloads.some((f) => /stage1|hybrid|factorized/.test(f))).toBe(false);
    expect(app.downloads.some((f) => /asyncify|webgpu|jsep|jspi/.test(f))).toBe(gpu);
    const doc = await scan(page, "document");
    expect(doc.text.toLowerCase()).toContain("алфавит");
    await page.locator("#again").click();
    const signsPlan = await install(page, "signs");
    expect(app.downloads.filter((f) => f.endsWith(".onnx")).sort()).toEqual(
      [
        ...modelFiles("document", documentPlan, true),
        ...modelFiles("signs", signsPlan, true),
      ].sort(),
    );
    expect(new Set(app.downloads).size).toBe(app.downloads.length);
    const sign = await scan(page, "signs");
    expect(sign.text.toLowerCase()).toBe("mate");
    expect(sign.cells).toBe("⠍⠁⠞⠑");
    const count = app.downloads.length;
    page = await app.open(true);
    await expect(page.locator("#readiness")).toContainText("ready offline");
    for (const [reader, expected] of [
      ["document", doc],
      ["signs", sign],
    ]) {
      const actual = await scan(page, reader);
      expect(actual.cells === expected.cells && actual.text === expected.text).toBe(true);
      await page.locator("#again").click();
    }
    await page.locator("#remove").click();
    await page.locator("#delete").click();
    await expect(page.locator("#readiness")).toContainText("needs a connection");
    await expect(page.locator("#remove")).toBeHidden();
    await choose(page, "document");
    await expect(page.locator("#readiness")).toContainText("ready offline");
    const cropped = await scan(page, "document", true);
    expect(cropped.cells.split("\n").length).toBe(8);
    expect(cropped.text.toLowerCase()).toContain("алфавит");
    expect(app.downloads.length).toBe(count);
    const opened = page.context().waitForEvent("page");
    await page.locator("footer a").click();
    const licenses = await opened;
    await expect(licenses.getByRole("heading", { level: 1 })).toContainText("licenses");
    for (const link of await licenses.getByRole("link").all()) {
      // Exclude the app's index navigation alias when checking file bodies.
      const href = await link.getAttribute("href");
      if (href !== "../" && !href.endsWith("-OFL.txt"))
        expect(await licenses.evaluate(async (url) => (await fetch(url)).ok, href)).toBe(true);
    }
    for (const name of ["DM Sans", "Fraunces"]) {
      await licenses.getByRole("link", { name }).click();
      await expect(licenses.locator("body")).toContainText("SIL OPEN FONT LICENSE");
      await licenses.goBack();
    }
  } finally {
    await app.close();
  }
});

// Share a lossless, browser-decoded image with native Core. No test frame or
// transcript is written to a log, screenshot, trace or web server.
async function nativeReference(page) {
  const input = (await readFile(fixtures.document)).toString("base64");
  const png = await page.evaluate(async (base64) => {
    const img = await globalThis.createImageBitmap(new Blob([Uint8Array.fromBase64(base64)]));
    const canvas = new globalThis.OffscreenCanvas(img.width, img.height);
    canvas.getContext("2d").drawImage(img, 0, 0);
    img.close();
    return new Uint8Array(await (await canvas.convertToBlob()).arrayBuffer()).toBase64();
  }, input);
  return new Promise((resolve, reject) => {
    const child = execFile(
      process.env.PWA_PYTHON || "python3",
      ["-B", "tests/pwa/native.py", "all"],
      { timeout: 300_000 },
      (error, stdout) => (error ? reject(error) : resolve(JSON.parse(stdout))),
    );
    child.stdin.end(Buffer.from(png, "base64"));
  });
}

function edits(a, b) {
  const row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 0; i < a.length; i++) {
    let diagonal = row[0];
    row[0]++;
    for (let j = 0; j < b.length; j++) {
      const cost = Number(a[i] !== b[j]);
      const old = row[j + 1];
      row[j + 1] = Math.min(row[j] + 1, old + 1, diagonal + cost);
      diagonal = old;
    }
  }
  return row[b.length];
}

// Observe the real inference worker. Leave inputs, outputs and the WASM
// pipeline untouched and retain only the selected mode and tile count.
async function observePages(page) {
  await page.evaluate(() => {
    const send = globalThis.Worker.prototype.postMessage;
    globalThis.pageCalls = [];
    globalThis.Worker.prototype.postMessage = function (data, ...rest) {
      if (data?.reader === "document") {
        const entry = { side: data.side };
        globalThis.pageCalls.push(entry);
        const received = ({ data }) => {
          if (data.progress || data.warmed !== undefined) return;
          this.removeEventListener("message", received);
          entry.runs = data.result?.timings.runs;
          entry.quarterTurns = data.result?.quarterTurns;
          entry.orientationRetried = data.result?.orientationRetried;
        };
        this.addEventListener("message", received);
      }
      return send.call(this, data, ...rest);
    };
  });
}

test("paired Linux Core and Liblouis reference for all three Document modes", async () => {
  test.skip(!process.env.DEBRAILLER_RC2, "Set the private RC2 and iOS paths for native parity.");
  const app = await preview();
  try {
    const page = await app.open();
    await observePages(page);
    const modes = ["unknown", "single", "double"];
    async function scanPages() {
      const readings = [];
      for (const side of modes) {
        if (readings.length) await page.locator("#again").click();
        readings.push(await scan(page, "document", false, { side }));
      }
      return readings;
    }
    const [references, actual] = await Promise.all([nativeReference(page), scanPages()]);
    const calls = await page.evaluate(() => globalThis.pageCalls);
    expect(calls).toHaveLength(modes.length);
    for (const [index, side] of modes.entries()) {
      const expected = references[index];
      const { tiles, opencv, rgba } = expected;
      expect(rgba).toBe("2117ffdd0aa9d7361048c7f9aa33b385ecf990043e641f9704af482f47d6aaba");
      const raw = edits(actual[index].cells, expected.cells);
      const text = edits(actual[index].text, expected.text);
      console.log("Native reference", {
        side,
        tiles,
        opencv,
        rgba,
        raw,
        text,
        worker: calls[index],
      });
      expect.soft({ raw, text }).toEqual({ raw: 0, text: 0 });
      // RC2 is the unmodified reference. The staged browser decoder prunes
      // redundant tiles on this fixed frame while preserving the full reading.
      expect.soft(tiles).toBe(side === "double" ? 28 : 38);
      expect.soft(calls[index]).toEqual({
        side: index,
        runs: 17,
        quarterTurns: expected.quarterTurns,
        orientationRetried: expected.orientationRetried,
      });
    }
  } finally {
    await app.close();
  }
});
