// Playwright routes serve checked-in synthetic test inputs and local decoder
// artifacts in an isolated browser. No external computer or model is needed.
import { test } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";

test("Chromium loads only local modules, then translates and rereads offline", async (t) => {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const context = await browser.newContext();
  const page = await context.newPage();
  const origin = "http://localhost:8112";
  const requests = [];
  await context.route("**/*", (route) => {
    const request = route.request();
    const url = new URL(request.url());
    requests.push([request.method(), url.origin, url.pathname]);
    if (url.origin !== origin || request.method() !== "GET") return route.abort();
    if (url.pathname === "/")
      return route.fulfill({
        contentType: "text/html",
        body: "<!doctype html><title>Reader test</title>",
        headers: {
          "Content-Security-Policy": "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'",
        },
      });
    if (url.pathname === "/fixtures.js")
      return route.fulfill({ path: fileURLToPath(new URL("fixtures.js", import.meta.url)) });
    if (!/^\/app\/(?:engine|generated)\/decoder\/[\w-]+\.(?:js|mjs|wasm)$/u.test(url.pathname))
      return route.abort();
    return route.fulfill({
      path: fileURLToPath(new URL("../../../site" + url.pathname, import.meta.url)),
      contentType: url.pathname.endsWith(".wasm") ? "application/wasm" : "text/javascript",
    });
  });
  await page.goto(origin);
  const run = () =>
    page.evaluate(async () => {
      const api = await import("/app/engine/decoder/index.js");
      const { page, printed, scene, signage, translations } = await import("/fixtures.js");
      const urls = Object.fromEntries(
        ["document.mjs", "document.wasm", "louis.mjs", "louis.wasm", "scene.wasm"].map((f) => [
          f,
          "/app/generated/decoder/" + f,
        ]),
      );
      const maps = printed();
      const document = await api.readDocument(page, {
        urls,
        side: 1,
        orientation: 2,
        predict: async () => maps,
      });
      const signs = await api.readSigns(scene, { urls, predict: signage });
      for (const [id, input, expected] of translations) {
        if ((await api.translate(input, id, urls)) !== expected) throw new Error(id + " mismatch");
      }
      return [
        document.text,
        document.quarterTurns,
        signs.text,
        await api.translate(signs.text, "englishUncontracted", urls),
        (await api.detectTable("⠹ ⠊⠎ ⠍⠽ ⠋⠌ ⠁⠞⠞⠑⠍⠏⠞", "russian", urls)).language,
        (await api.detectTable("⠍⠁⠞⠑", "spanish", urls)).detection.reason,
      ];
    });
  const first = await run();
  assert.deepEqual(first, [
    "⠋⠋⠋⠋⠋\n⠙⠙⠙⠙⠙\n⠋⠋⠋⠋⠋",
    2,
    "⠇⠊⠃⠗⠁⠗⠽",
    "library",
    "englishContracted",
    "short",
  ]);
  const count = requests.length;
  await context.setOffline(true);
  assert.deepEqual(await run(), first);
  assert.equal(requests.length, count);
  assert.ok(requests.every(([method, host]) => method === "GET" && host === origin));
  assert.equal(requests.filter(([, , p]) => p.endsWith(".wasm")).length, 3);
});
