import { test, expect } from "@playwright/test";

test("only manual selection changes the walkthrough, including after scrolling and a motion preference change", async ({
  page,
}) => {
  await page.clock.install();
  await page.goto("/#modes");
  const story = page.locator("#modes");
  const controls = story.getByRole("group", { name: "Choose a walkthrough" });
  const signs = controls.getByRole("button", { name: "Signs" });
  const doc = controls.getByRole("button", { name: "Document" });
  await expect(controls.getByRole("button")).toHaveCount(2);
  async function verify(active) {
    const other = active === "signs" ? "document" : "signs";
    await expect(story.locator("[aria-pressed=true]")).toHaveAttribute("data-walk", active);
    await expect(story.locator("#walk-" + active)).toBeVisible();
    await expect(story.locator("#walk-" + other)).toBeHidden();
    await expect(story.locator("#walk-" + other)).toHaveJSProperty("inert", true);
    await expect(story.getByRole("link")).toHaveCount(3);
  }
  await story.scrollIntoViewIfNeeded();
  await page.mouse.move(1, 1);
  await page.clock.fastForward(12000);
  await verify("signs");
  await doc.press("Enter");
  await expect(doc).toBeFocused();
  await expect(story.getByRole("status")).toHaveText("Document walkthrough selected.");
  await doc.blur();
  await page.mouse.move(1, 1);
  await page.clock.fastForward(36000);
  await verify("document");
  await page.locator("#languages").scrollIntoViewIfNeeded();
  await page.emulateMedia({ reducedMotion: "reduce" });
  await story.scrollIntoViewIfNeeded();
  await page.clock.fastForward(12000);
  await verify("document");
  await signs.press("Space");
  await verify("signs");
  await page.keyboard.press("Tab");
  await expect(doc).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(story.getByRole("link").first()).toBeFocused();
});

test("three numbered stages stay connected at desktop and phone sizes without a layout jump", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/#modes");
  const story = page.locator("#modes");
  await story.evaluate(async (root) => {
    await Promise.all([...root.querySelectorAll("img")].map((img) => img.decode()));
    await globalThis.document.fonts.ready;
  });
  for (const width of [320, 390, 768, 1280]) {
    await page.setViewportSize({ width, height: 844 });
    const height = (await story.boundingBox()).height;
    for (const mode of ["document", "signs"]) {
      await story.locator('[data-walk="' + mode + '"]').click();
      const numbers = await story
        .locator("#walk-" + mode + " .step-number span")
        .evaluateAll((nodes) =>
          nodes.map((n) => {
            const b = n.getBoundingClientRect();
            return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
          }),
        );
      const along = width < 768 ? "y" : "x",
        across = width < 768 ? "x" : "y";
      for (const i of [1, 2]) {
        expect(numbers[i][along]).toBeGreaterThan(numbers[i - 1][along]);
        expect(numbers[i][across]).toBeCloseTo(numbers[0][across], 0);
      }
      expect((await story.boundingBox()).height).toBe(height);
      expect(await story.evaluate((root) => root.getAnimations({ subtree: true }).length)).toBe(0);
    }
  }
});
