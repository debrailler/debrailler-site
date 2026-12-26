import { test, expect } from "@playwright/test";

test("only manual selection changes the walkthrough, including after scrolling and a motion preference change", async ({
  page,
}) => {
  await page.clock.install();
  await page.goto("/#modes");
  const story = page.locator("#modes");
  const controls = story.getByRole("tablist", { name: /walkthrough/ });
  const signs = controls.getByRole("tab", { name: "Signs" });
  const doc = controls.getByRole("tab", { name: "Document" });
  await expect(controls.getByRole("tab")).toHaveCount(2);
  async function verify(active) {
    const other = active === "signs" ? "document" : "signs";
    await expect(controls.getByRole("tab", { selected: true })).toHaveAttribute(
      "aria-controls",
      "walk-" + active,
    );
    await expect(story.getByRole("tabpanel")).toHaveAccessibleName(new RegExp(active, "i"));
    await expect(story.locator("#walk-" + active)).toBeVisible();
    await expect(story.locator("#walk-" + other)).toBeHidden();
    await expect(story.locator("#walk-" + other)).toHaveJSProperty("inert", true);
    await expect(story.getByRole("button", { name: /enlarge/i })).toHaveCount(3);
  }
  await story.scrollIntoViewIfNeeded();
  await page.mouse.move(1, 1);
  await page.clock.fastForward(12000);
  await verify("signs");
  await signs.press("ArrowRight");
  await expect(doc).toBeFocused();
  await doc.blur();
  await page.mouse.move(1, 1);
  await page.clock.fastForward(36000);
  await verify("document");
  await page.locator("#languages").scrollIntoViewIfNeeded();
  await page.emulateMedia({ reducedMotion: "reduce" });
  await story.scrollIntoViewIfNeeded();
  await page.clock.fastForward(12000);
  await verify("document");
  await doc.press("Home");
  await verify("signs");
  await signs.press("End");
  await expect(doc).toBeFocused();
  await doc.press("ArrowRight");
  await expect(signs).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(story.getByRole("link", { name: "Open the web app" })).toBeFocused();
  await page.keyboard.press("Tab");
  const opener = story.getByRole("button", { name: /enlarge/i }).first();
  await expect(opener).toBeFocused();
  await page.keyboard.press("Space");
  const dialog = page.getByRole("dialog");
  await expect(dialog).toHaveAccessibleName(/sign/i);
  await expect(dialog.getByRole("img")).toHaveAccessibleName(
    await opener.locator("img").getAttribute("alt"),
  );
  await expect(dialog.getByRole("button", { name: "Close" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(opener).toBeFocused();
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
      await story.locator('[id="tab-' + mode + '"]').click();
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

test("the web app link follows the tabs on wide screens and the three steps on narrow screens", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/#modes");
  await page.evaluate(() => globalThis.document.fonts.ready);
  const story = page.locator("#modes");
  const action = story.getByRole("link", { name: "Open the web app" });
  const tabs = story.getByRole("tablist");
  const screens = await story.getByRole("button", { name: /enlarge/i }).all();
  await expect(story.locator(".open-app")).toHaveCount(1);
  for (const width of [320, 390, 515, 1024, 1040, 1280]) {
    await page.setViewportSize({ width, height: 844 });
    const steps = await story.locator(".walkthroughs").boundingBox();
    const controls = await tabs.boundingBox();
    const box = await action.boundingBox();
    const wide = width >= 1040;
    expect(box.height).toBeGreaterThanOrEqual(44);
    if (wide) {
      expect(box.x).toBeCloseTo(controls.x, 1);
      expect(box.y).toBeGreaterThan(controls.y + controls.height);
      expect(box.x + box.width).toBeLessThan(steps.x);
      expect(box.y + box.height).toBeLessThan(steps.y + steps.height);
    } else {
      expect(box.y).toBeGreaterThanOrEqual(steps.y + steps.height);
    }
    await story.getByRole("tab", { selected: true }).focus();
    const credits = await story.locator("#walk-signs .screen-note a").all();
    const order = wide ? [action, ...screens, ...credits] : [...screens, ...credits, action];
    for (const target of order) {
      await page.keyboard.press("Tab");
      await expect(target).toBeFocused();
    }
  }
});
