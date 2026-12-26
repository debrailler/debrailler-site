import { expect, test } from "@playwright/test";
import { createHash } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { choose, importPhoto, preview } from "./preview.js";

const destination = "node_modules/.pwa-screens";
// Fit both page and code controls plus the footer in the Document review.
// Retain the existing walkthrough dimensions on the homepage.
const viewport = { width: 514, height: 1151 };

async function capture(page, cdp, filename) {
  await page.mouse.move(0, 0);
  await page.evaluate(async () => {
    await globalThis.document.fonts.ready;
    await Promise.allSettled(
      globalThis.document
        .getAnimations()
        .filter((a) => Number.isFinite(a.effect?.getComputedTiming().endTime))
        .map((a) => a.finished),
    );
    globalThis.scrollTo(0, 0);
  });
  await expect.poll(() => page.evaluate(() => globalThis.scrollY)).toBe(0);
  const { data } = await cdp.send("Page.captureScreenshot", {
    format: "webp",
    quality: 90,
    captureBeyondViewport: true,
    clip: { x: 0, y: 0, ...viewport, scale: 936 / viewport.width },
  });
  const bytes = Buffer.from(data, "base64");
  await writeFile(destination + "/" + filename, bytes);
  console.log(filename, createHash("sha256").update(bytes).digest("hex"));
}

// Use the photo handles to frame the upper sheet, leaving the visible
// lower edge of the other sheet out of the reading.
async function frame(page) {
  await page.locator("#adjust").click();
  const points = [
    ["Top left", 0.08, 0.03],
    ["Top right", 0.93, 0.035],
    ["Bottom right", 0.96, 0.875],
    ["Bottom left", 0.04, 0.88],
  ];
  for (const [name, x, y] of points) {
    const handle = page.getByRole("button", { name: name + " corner", exact: true });
    await handle.scrollIntoViewIfNeeded();
    const start = await handle.boundingBox();
    const image = await page.locator("#preview").boundingBox();
    await page.mouse.move(start.x + start.width / 2, start.y + start.height / 2);
    await page.mouse.down();
    await page.mouse.move(image.x + x * image.width, image.y + y * image.height, { steps: 8 });
    await page.mouse.up();
  }
  await page.locator("#done").click();
}

// Screenshots are opt-in. Only the two approved photos already present on
// the site are used. Review new files before updating any published assets.
for (const reader of ["document", "signs"]) {
  test("capture offline " + reader + " walkthrough", async () => {
    test.skip(process.env.PWA_SCREENS !== "1", "Opt in with PWA_SCREENS=1.");
    const app = await preview({ viewport, deviceScaleFactor: 2, mobile: true });
    try {
      await mkdir(destination, { recursive: true });
      const online = await app.open();
      await choose(online, reader);
      await online.locator("#prepare").click();
      await expect(online.locator("#readiness")).toContainText("ready offline");
      const count = app.downloads.length;
      const page = await app.open(true);
      const cdp = await page.context().newCDPSession(page);
      const prefix = reader === "document" ? "document" : "sign";
      await choose(page, reader);
      await expect(page.locator("#readiness")).toContainText("ready offline");
      await capture(page, cdp, prefix + "-start.webp");
      await importPhoto(page, reader, {
        code: reader === "document" ? "auto" : "englishUncontracted",
      });
      if (reader === "document") await frame(page);
      await expect(page.locator("#scan")).toBeEnabled();
      await capture(page, cdp, prefix + "-review.webp");
      await page.locator("#scan").click();
      await expect(page.locator("#result")).toBeVisible({ timeout: 240_000 });
      if (reader === "document") {
        await expect(page.locator("#detection")).toHaveText("Detected Russian.");
        await expect(page.locator("#text")).toContainText("алфавит");
        expect((await page.locator("#cells").textContent()).split("\n")).toHaveLength(8);
      } else {
        await expect(page.locator("#text")).toHaveText("mate");
        await page.locator("#raw summary").click();
        await expect(page.locator("#cells")).toHaveText("⠍⠁⠞⠑");
      }
      await capture(page, cdp, prefix + "-result.webp");
      expect(app.downloads.length).toBe(count);
    } finally {
      await app.close();
    }
  });
}
