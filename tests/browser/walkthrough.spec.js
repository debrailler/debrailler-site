import { test, expect } from "@playwright/test";

test("walkthrough rotation waits for visibility, focus and explicit consent after selection", async ({
  page,
}) => {
  await page.clock.install();
  await page.goto("/");
  const signs = page.locator("#walk-signs");
  const documentSlide = page.locator("#walk-document");
  await page.clock.fastForward(12000);
  await expect(signs).toHaveAttribute("aria-hidden", "false");
  await expect(documentSlide).toHaveJSProperty("inert", true);

  await page.locator("#modes").evaluate((node) => globalThis.scrollTo(0, node.offsetTop - 48));
  await page.mouse.move(1, 1);
  await page.locator("#cycle").focus();
  await page.clock.fastForward(12000);
  await expect(signs).toHaveAttribute("aria-hidden", "false");
  await page.locator("#cycle").blur();
  await page.clock.fastForward(11000);
  await expect(signs).toHaveJSProperty("inert", true);
  await expect(documentSlide).toHaveAttribute("aria-hidden", "false");

  await page.locator('[data-walk="signs"]').click();
  await expect(page.locator("#cycle")).toHaveText("Play");
  await page.mouse.move(1, 1);
  await page.locator('[data-walk="signs"]').blur();
  await page.clock.fastForward(12000);
  await expect(signs).toHaveJSProperty("inert", false);
  await page.locator("#cycle").click();
  await page.locator("#cycle").blur();
  await page.clock.fastForward(12000);
  await expect(signs).toHaveAttribute("aria-hidden", "false");
  await page.mouse.move(1, 1);
  await page.clock.fastForward(11000);
  await expect(documentSlide).toHaveJSProperty("inert", false);
});
