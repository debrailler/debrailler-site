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
      const outline = page.locator("#outline");
      await expect(outline).toHaveAttribute("data-preview", "uncertain");
      await expect(outline.locator("path")).toHaveCSS("fill", "none");
      await expect(outline.getByRole("button")).toHaveCount(0);
      const points = await polygon.getAttribute("points");
      for (const width of [320, 1280]) {
        await page.setViewportSize({ width, height: 800 });
        const offsets = await outline.evaluate((el) => {
          const rect = el.ownerDocument.getElementById("preview").getBoundingClientRect();
          const corners = el.querySelector("polygon").points;
          return Array.from(el.querySelectorAll("span"), (mark, i) => {
            const box = mark.getBoundingClientRect();
            return Math.hypot(
              box.x + box.width / 2 - rect.x - (rect.width * corners[i].x) / 100,
              box.y + box.height / 2 - rect.y - (rect.height * corners[i].y) / 100,
            );
          });
        });
        expect(offsets).toHaveLength(4);
        expect(Math.max(...offsets)).toBeLessThan(0.5);
      }
      const corner = ["Bottom left", "Top left", "Top right", "Bottom right"][i];
      await expect(page.locator("#adjust")).toHaveAccessibleDescription(
        corner + " is out of frame. Full photo selected.",
      );
      await expect(outline.locator("span.uncertain")).toHaveCount(1);
      await page.setViewportSize({ width: 320, height: 568 });
      await page.locator("#adjust").click();
      await expect(outline.locator("button.uncertain")).toHaveAccessibleName(corner + " corner");
      for (const [width, height, scale] of [
        [320, 568, 100],
        [375, 549, 200],
        [320, 566, 200],
        [568, 320, 200],
      ]) {
        await page.setViewportSize({ width, height });
        await page.evaluate(
          (n) => (globalThis.document.documentElement.style.fontSize = n + "%"),
          scale,
        );
        await page.locator("#precision summary").press("Enter");
        for (const value of ["tr", "br", "bl", "tl"]) {
          await page.locator("#corner").selectOption(value);
          await expect(outline.locator("[aria-pressed=true]")).toBeInViewport({ ratio: 1 });
          await expect(page.locator("#corner")).toBeInViewport({ ratio: 1 });
          await expect(page.locator("#moves")).toBeInViewport({ ratio: 1 });
        }
        await page.locator("#precision summary").press("Enter");
      }
      await page.evaluate(() => (globalThis.document.documentElement.style.fontSize = ""));
      await expect(polygon).toHaveAttribute("points", points);
      await expect(outline.locator("path")).not.toHaveCSS("fill", "none");
      await expect(page.locator("#done")).toHaveText("Apply");
      await expect(review).toHaveAttribute("data-outline", "uncertain");
      expect(
        await polygon.evaluate((el) => globalThis.getComputedStyle(el).strokeDasharray),
      ).not.toBe("none");
      if (i === 3) break;
      await page.locator("#undo-crop").click();
      await expect(outline).toBeHidden();
      await expect(review).toHaveAttribute("data-outline", "original");
      await page.locator("#rotate").click();
    }
    await page.locator("#done").click();
    await expect(review).toHaveAttribute("data-outline", "applied");
    await expect(page.locator("#outline")).toHaveAttribute("data-preview", "applied");
    await expect(page.locator("#outline path")).toHaveCSS("fill", "none");
    expect(app.downloads).toEqual([]);
    expect(app.runtime.size).toBe(0);
  } finally {
    await app.close();
  }
});
