import { expect, test } from "@playwright/test";
import { preview } from "./preview.js";

test("a single clipped corner stays opt-in through import, rotation and cancel", async () => {
  const app = await preview();
  try {
    const page = await app.open();
    const png = await page.evaluate(() => {
      const canvas = globalThis.document.createElement("canvas");
      canvas.width = 480;
      canvas.height = 640;
      const ctx = canvas.getContext("2d");
      ctx.fillStyle = "#444";
      ctx.fillRect(0, 0, 480, 640);
      ctx.fillStyle = "#eee";
      ctx.beginPath();
      ctx.moveTo(82, 38);
      ctx.lineTo(424, 71);
      ctx.lineTo(405, 583);
      ctx.lineTo(-24, 562);
      ctx.closePath();
      ctx.fill();
      return canvas.toDataURL().split(",")[1];
    });
    const picker = page.waitForEvent("filechooser");
    await page.locator("#import").click();
    await (
      await picker
    ).setFiles({ name: "sheet.png", mimeType: "image/png", buffer: Buffer.from(png, "base64") });
    const review = page.locator("#review");
    const polygon = page.locator("#outline polygon");
    for (let i = 0; i < 4; i++) {
      await expect(page.locator("#edge-status")).toHaveAttribute("data-state", "review");
      await expect(review).toHaveAttribute("data-outline", "original");
      await page.locator("#adjust").click();
      await expect(review).toHaveAttribute("data-outline", "original");
      await page.locator("#preview-outline").click();
      await expect(review).toHaveAttribute("data-outline", "uncertain");
      expect(
        await polygon.evaluate((el) => globalThis.getComputedStyle(el).strokeDasharray),
      ).not.toBe("none");
      if (i === 3) break;
      await page.locator("#undo-crop").click();
      await expect(review).toHaveAttribute("data-outline", "original");
      await page.locator("#rotate").click();
    }
    await page.locator("#done").click();
    await expect(review).toHaveAttribute("data-outline", "applied");
    expect(app.downloads).toEqual([]);
    expect(app.runtime.size).toBe(0);
  } finally {
    await app.close();
  }
});
