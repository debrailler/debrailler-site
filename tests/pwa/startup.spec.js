import { expect, test } from "@playwright/test";
import { choose, preview, scan } from "./preview.js";

test("a hard reload recovers control before offering an installed reader", async () => {
  const update = process.env.PWA_UPDATE === "1";
  const app = await preview(update ? { candidate: false } : {});
  try {
    const page = await app.open();
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Page.enable");
    await page.addInitScript(() => {
      const state = (globalThis.startup = {
        controlled: !!navigator.serviceWorker.controller,
      });
      navigator.serviceWorker.getRegistration().then((registration) => {
        state.active = registration?.active?.state;
      });
      navigator.serviceWorker.addEventListener("controllerchange", () => {
        state.controlMs = Math.round(performance.now());
      });
      const observer = new globalThis.MutationObserver(() => {
        const message = globalThis.document.querySelector("#readiness")?.textContent;
        if (!message || /Checking/.test(message)) return;
        state.status = message;
        state.ms = Math.round(performance.now());
        state.worker = navigator.serviceWorker.controller?.scriptURL;
        observer.disconnect();
      });
      observer.observe(globalThis.document, {
        childList: true,
        subtree: true,
        characterData: true,
      });
    });

    async function reload(hard, installed) {
      const count = app.downloads.length;
      app.runtime.clear();
      const navigation = page.waitForResponse((res) => res.request().isNavigationRequest());
      const loaded = page.waitForEvent("load");
      await cdp.send("Page.reload", { ignoreCache: hard });
      await loaded;
      await page.waitForFunction(() => globalThis.startup?.status, null, { timeout: 10_000 });
      const state = await page.evaluate(() => globalThis.startup);
      const response = await navigation;
      const fromWorker = response.fromServiceWorker();
      console.log("Navigation to reader status", { hard, fromWorker, ...state });
      expect(fromWorker).toBe(!hard);
      expect(state.active).toBe("activated");
      expect(state.controlled).toBe(!hard);
      expect(state.worker).toBe(app.baseURL + "/app/sw.js");
      expect(state.status).toMatch(
        installed ? /Document reader ready offline/ : /Document reader · .* MB/,
      );
      expect(app.runtime.size).toBe(0);
      expect(app.downloads.length).toBe(count);
    }
    async function install(reader) {
      await choose(page, reader);
      await page.locator("#prepare").click();
      await expect(page.locator("#readiness")).toContainText("ready offline");
    }

    if (!update) await reload(true, false);
    await install("document");
    await reload(false, true);
    if (!update) await reload(true, true);
    await install("signs");
    const count = app.downloads.length;
    const shells = () =>
      page.evaluate(async () =>
        (await globalThis.caches.keys()).filter((key) => key.startsWith("debrailler:/app/:shell:")),
      );
    const assets = [];
    page.context().on("response", (response) => {
      const { pathname } = new URL(response.url());
      if (!pathname.includes("/generated/offline/packs/") || pathname.endsWith("manifest.json"))
        return;
      assets.push({
        name: pathname.split("/").at(-1),
        bytes: Number(response.headers()["content-length"]),
        fromWorker: response.fromServiceWorker(),
      });
    });
    const previous = await shells();
    if (update) await app.upgrade();
    await reload(true, true);
    if (update) {
      await expect.poll(shells).toHaveLength(1);
      expect(await shells()).not.toEqual(previous);
    }
    // Exercise both worker and model fetches in the bypassed tab itself.
    expect(assets).toEqual([]);
    const sign = await scan(page, "signs");
    expect(sign.text.toLowerCase()).toBe("mate");

    await page.locator("#again").click();
    const document = await scan(page, "document");
    expect(document.text.toLowerCase()).toContain("алфавит");
    const models = assets.filter((asset) => asset.name.endsWith(".onnx"));
    console.log("Model responses after forced reload", models);
    expect([...new Set(models.map((model) => model.name))].sort()).toEqual([
      "factorized.onnx",
      "hybrid.onnx",
      "printed.onnx",
      "stage1.onnx",
    ]);
    expect(assets.every((asset) => asset.fromWorker && asset.bytes > 0)).toBe(true);
    await reload(false, true);
    await reload(true, true);

    // Same profile, new process, server physically stopped.
    const offline = await app.open(true);
    await expect(offline.locator("#readiness")).toContainText("ready offline");
    expect(app.downloads.length).toBe(count);
  } finally {
    await app.close();
  }
});

for (const width of [320, 390]) {
  test("cold mobile launch reserves header and reader space at " + width, async () => {
    const app = await preview({
      mobile: true,
      viewport: { width, height: 844 },
      beforeNavigation: async (page) => {
        const cdp = await page.context().newCDPSession(page);
        await cdp.send("Network.emulateNetworkConditionsByRule", {
          offline: false,
          matchedNetworkConditions: [
            {
              urlPattern: "*/app/*",
              latency: 60,
              downloadThroughput: 625000,
              uploadThroughput: 625000,
            },
          ],
        });
        await page.addInitScript(() => {
          if (globalThis.location.pathname !== "/app/") return;
          const shifts = (globalThis.shifts = []);
          new globalThis.PerformanceObserver((list) =>
            shifts.push(...list.getEntries().map((e) => e.value)),
          ).observe({ type: "layout-shift", buffered: true });
          const positions = (globalThis.positions = new Set());
          function sample() {
            const footer = globalThis.document.querySelector("footer");
            if (footer && globalThis.getComputedStyle(footer).visibility === "visible")
              positions.add(footer.getBoundingClientRect().y);
            globalThis.requestAnimationFrame(sample);
          }
          sample();
        });
      },
    });
    try {
      const page = await app.open();
      await page.evaluate(async () => {
        await globalThis.document.fonts.ready;
        await new Promise((resolve) =>
          globalThis.requestAnimationFrame(() => globalThis.requestAnimationFrame(resolve)),
        );
      });
      const trace = await page.evaluate(() => ({
        positions: [...globalThis.positions],
        shifts: globalThis.shifts,
      }));
      console.log("Cold mobile layout", width, trace);
      expect(trace.positions).toHaveLength(1);
      expect(trace.shifts).toEqual([]);
    } finally {
      await app.close();
    }
  });
}
