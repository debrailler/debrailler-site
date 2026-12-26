import { expect, test } from "@playwright/test";
import { preview, scan } from "./preview.js";

test("settings persist through a cold start and offline copying keeps controls in place", async () => {
  const app = await preview({ mobile: true });
  try {
    const page = await app.open();
    await page.locator("#preferences").press("Enter");
    const settings = page.locator("#settings");
    await expect(settings).toBeVisible();
    await page.locator("#default-reader").selectOption("signs");
    await page.locator("#default-code").selectOption("englishUncontracted");
    await page.locator('#themes [value="dark"]').locator("..").click();
    await page.locator("#reduce").press("Space");
    await page.locator('[data-pack="signs"] button').click();
    await expect(page.locator("#signs-state")).toContainText(/ready offline/i);
    await page.keyboard.press("Escape");
    await expect(settings).toBeHidden();
    await expect(page.locator("#preferences")).toBeFocused();
    expect(app.downloads).not.toContain("printed.onnx");
    const count = app.downloads.length;

    const offline = await app.open(true);
    await expect(offline.locator('input[value="signs"]')).toBeChecked();
    await expect(offline.locator("#readiness")).toContainText("ready offline");
    await expect(offline.locator("html")).toHaveAttribute("data-theme", "dark");
    await expect(offline.locator("html")).toHaveClass(/reduce-motion/);
    await offline.locator("#preferences").click();
    await expect(offline.locator("#reduce")).toBeChecked();
    await expect(offline.locator("#default-reader")).toHaveValue("signs");
    await expect(offline.locator("#default-code")).toHaveValue("englishUncontracted");
    await offline.goBack();
    await expect(offline.locator("#settings")).toBeHidden();
    await expect(offline.locator("#preferences")).toBeFocused();

    const reading = await scan(offline, "signs");
    expect(reading.text.toLowerCase()).toBe("mate");
    expect(reading.cells).toBe("⠍⠁⠞⠑");
    // Keep the developer's OS clipboard intact. The image, model, decoder,
    // translated result and both button handlers are real.
    await offline.evaluate(() => {
      globalThis.copies = [];
      Object.defineProperty(navigator, "clipboard", {
        value: { writeText: async (text) => globalThis.copies.push(text) },
      });
    });
    const text = offline.locator('[data-copy="text"]');
    const cells = offline.locator('[data-copy="cells"]');
    const position = () => offline.locator("#again").evaluate((button) => button.offsetTop);
    const y = await position();
    await text.click();
    await expect(text).toHaveAttribute("data-copied", "true");
    await expect(cells).not.toHaveAttribute("data-copied", "true");
    await cells.click();
    await expect(cells).toHaveAttribute("data-copied", "true");
    await expect(text).toHaveAttribute("data-copied", "true");
    expect(await position()).toBe(y);
    expect(await offline.evaluate(() => globalThis.copies)).toEqual([reading.text, reading.cells]);
    await expect(text).not.toHaveAttribute("data-copied", "true", { timeout: 3000 });
    await expect(cells).not.toHaveAttribute("data-copied", "true", { timeout: 3000 });
    expect(await position()).toBe(y);
    await offline.locator("#preferences").click();
    await expect(offline.locator("#storage-lock")).toBeVisible();
    await offline.locator("#back").click();
    await expect(offline.locator("#cells")).toHaveText(reading.cells);
    await offline.locator(".brand").click();
    await expect(offline.locator("#text")).toHaveText(reading.text);
    const saved = await offline.evaluate(() => JSON.stringify(globalThis.localStorage));
    expect(saved).not.toContain(reading.text);
    expect(saved).not.toContain(reading.cells);
    await offline.locator("#again").click();
    await offline.locator('footer a[href="./notices/"]').click();
    await expect(offline.getByRole("heading", { level: 1 })).toContainText("licenses");
    await expect(offline.locator("html")).toHaveAttribute("data-theme", "dark");
    await offline.getByRole("link", { name: "Back to the reader" }).click();
    await expect(offline.locator("#readiness")).toContainText("Signs reader ready offline");
    expect(app.downloads).toHaveLength(count);
  } finally {
    await app.close();
  }
});
