import { test, expect } from "@playwright/test";

test("both readers share the sample and the accessible transcript", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const requests = [];
  page.on("request", (request) => requests.push(request.url()));
  await page.goto("/");
  const sample = page.getByLabel("Try your own text");
  await expect(sample).toHaveValue("Hello, world!");
  await sample.fill("Room 204!");
  await expect(page.locator("#printed")).toHaveText("Room 204!");
  await expect(page.locator("#play")).toHaveText("First step");
  await page.locator("#play").click();
  await expect(page.locator("#caption")).toHaveText("Straighten the page.");
  await page.locator("#play").click();
  await expect(page.locator("#heatmap")).toHaveCSS("opacity", "1");
  await expect(page.locator("#tiles rect")).toHaveCount(6);
  await page.getByRole("radio", { name: "Signs" }).check();
  await expect(page.locator("#legend")).toHaveText("Room 204!");
  await page.getByRole("button", { name: "Locate" }).click();
  await expect(page.locator("#crop")).toHaveCSS("opacity", "1");
  await page.getByRole("button", { name: "Cells" }).click();
  await expect(page.locator("#cell-outlines")).toHaveCSS("opacity", "1");
  await page.getByRole("button", { name: "Skip to output" }).click();
  const view = page.getByRole("button", { name: "View Braille" });
  await expect(view).toHaveAttribute("aria-haspopup", "dialog");
  await view.press("Enter");
  await expect(page.getByRole("dialog")).toBeVisible();
  await expect(page.locator("#raw")).toHaveText("⠠⠗⠕⠕⠍⠀⠼⠃⠚⠙⠖");
  await expect(page.locator("#decoded")).toHaveText("Room 204!");
  await page.keyboard.press("Escape");
  await expect(view).toBeFocused();
  await view.click();
  await page.getByRole("button", { name: "Close" }).click();
  await expect(page.getByRole("dialog")).toBeHidden();
  expect(requests.some((url) => url.includes("three.mjs"))).toBe(false);
});

test("invalid input clears both renderers and Reset restores the sample", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  const input = page.locator("#sample");
  await input.fill("a".repeat(49));
  await expect(page.locator("#counter")).toHaveText("Over limit");
  await expect(input).toHaveAttribute("aria-invalid", "true");
  await expect(page.locator("#raw")).toBeEmpty();
  await expect(page.locator("#printed")).toBeEmpty();
  await expect(page.locator("#caps circle")).toHaveCount(0);
  await expect(page.locator(".stages button:disabled")).toHaveCount(5);
  await expect(page.locator("#skip")).toBeDisabled();
  await expect(page.locator("#play")).toBeDisabled();
  await input.fill("hello🌿");
  await expect(page.locator("#message")).toContainText("A–Z");
  await page.locator("#reset").click();
  await expect(input).toBeFocused();
  await expect(input).toHaveValue("Hello, world!");
  await expect(page.locator("#play")).toBeEnabled();
  await expect(page.locator("#message")).toBeEmpty();
});

test("WebGL holds the opening on pause and restores the camera on skip", async ({ page }) => {
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  await page.goto("/");
  await expect(page.locator(".webgl #paper")).toBeVisible();
  for (const reader of ["doc", "signs"]) {
    await page.locator("#" + reader).check();
    await expect(page.locator(".camera")).toHaveClass(/opening/);
    await page.locator("#play").click();
    await expect(page.locator("#play")).toHaveText("Continue");
    const mount = page.locator("#stack");
    const held = await mount.evaluate((element) => element.style.transform);
    expect(held).not.toBe("");
    await page.setViewportSize({ width: 1280, height: 940 });
    expect(await mount.evaluate((element) => element.style.transform)).toBe(held);
    await page.locator("#play").click();
    await expect(page.locator("#play")).toHaveText("Pause");
    await page.locator("#skip").click();
    await expect(page.locator(".camera")).not.toHaveClass(/opening/);
    expect(await mount.evaluate((element) => element.style.transform)).toBe("");
    await expect(page.locator("#play")).toHaveText("Replay demo");
  }
  await page.locator("#play").click();
  await expect(page.locator(".camera")).toHaveClass(/opening/);
  await page.locator("#sample").fill("Test");
  await expect(page.locator(".camera")).not.toHaveClass(/opening/);
  await page.locator("#reduce").check();
  await expect(page.locator("#paper")).toBeHidden();
  await expect(page.locator("#relief")).toBeVisible();
  await expect(page.locator("#play")).toHaveText("First step");
  await page.locator("#reduce").uncheck();
  await expect(page.locator("#paper")).toBeVisible();
  expect(errors).toEqual([]);
});

test("losing the WebGL context leaves a working diagram until restoration", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator(".webgl #paper")).toBeVisible();
  const context = await page
    .locator("#paper")
    .evaluateHandle((canvas) => canvas.getContext("webgl2").getExtension("WEBGL_lose_context"));
  await context.evaluate((extension) => extension.loseContext());
  await expect(page.locator("#relief")).toBeVisible();
  await expect(page.locator(".camera")).not.toHaveClass(/opening/);
  await page.locator("#skip").click();
  await expect(page.locator("#printed")).toHaveText("Hello, world!");
  await context.evaluate((extension) => extension.restoreContext());
  await expect(page.locator(".webgl #paper")).toBeVisible();
});

test("the SVG demo advances, pauses on selection and resumes without WebGL", async ({ page }) => {
  await page.addInitScript(() => {
    globalThis.HTMLCanvasElement.prototype.getContext = () => null;
  });
  await page.clock.install();
  await page.goto("/");
  await expect(page.locator("#play")).toHaveText("Pause");
  await expect(page.locator("#relief")).toBeVisible();
  await page.clock.fastForward(1900);
  await expect(page.locator("#visual")).toHaveAttribute("data-stage", "heatmap");
  await page.locator('[data-step="fit-grid"]').click();
  await page.clock.fastForward(20000);
  await expect(page.locator("#play")).toHaveText("Continue");
  await expect(page.locator("#visual")).toHaveAttribute("data-stage", "fit-grid");
  await page.locator("#play").click();
  await page.clock.runFor(4100);
  await expect(page.locator("#visual")).toHaveAttribute("data-stage", "output");
  await expect(page.locator("#play")).toHaveText("Replay demo");
});

test("the system motion setting respects an existing manual preference", async ({ page }) => {
  await page.goto("/");
  await page.locator("#reduce").check();
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect(page.locator("#reduce")).toBeDisabled();
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await expect(page.locator("#reduce")).toBeEnabled();
  await expect(page.locator("#reduce")).toBeChecked();
  await expect(page.locator("body")).toHaveClass(/reduce-motion/);
});

test("mobile diagrams match the reviewed document and sign views", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 900 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  await page.locator("#sample").fill("Room 204!");
  await page.locator('[data-step="heatmap"]').click();
  await expect(page.locator("#scene")).toHaveScreenshot("heatmap.png");
  await page.locator("#signs").check();
  await page.locator('[data-step="cells"]').click();
  await expect(page.locator("#scene")).toHaveScreenshot("cells.png");
});

test("the scene resumes automatic playback after scrolling, but preserves a manual pause", async ({
  page,
}) => {
  await page.addInitScript(() => {
    globalThis.HTMLCanvasElement.prototype.getContext = () => null;
  });
  await page.clock.install();
  await page.goto("/");
  const play = page.locator("#play");
  const stage = page.locator("#visual");
  await expect(play).toHaveText("Pause");
  await page.locator("#languages").scrollIntoViewIfNeeded();
  await expect(play).toHaveText("Play demo");
  await page.clock.fastForward(12000);
  await expect(stage).toHaveAttribute("data-stage", "orient");
  await page.locator("#scene").scrollIntoViewIfNeeded();
  await expect(play).toHaveText("Pause");
  await page.clock.fastForward(1900);
  await expect(stage).toHaveAttribute("data-stage", "heatmap");

  await play.click();
  await page.locator("#languages").scrollIntoViewIfNeeded();
  await page.locator("#scene").scrollIntoViewIfNeeded();
  await page.clock.fastForward(12000);
  await expect(stage).toHaveAttribute("data-stage", "heatmap");
  await expect(play).toHaveText("Continue");
});

test("a late Three.js import cannot restart a demo after reduced motion is enabled", async ({
  page,
}) => {
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  await page.route("**/rendering/renderer.js", async (route) => {
    await gate;
    await route.continue();
  });
  const pending = page.waitForRequest("**/rendering/renderer.js");
  await page.goto("/");
  await pending;
  await expect(page.locator("#play")).toHaveText("Pause");
  await expect(page.locator("#relief")).toBeVisible();
  await page.locator("#reduce").check();
  const loaded = page.waitForResponse("**/vendor/three.mjs");
  release();
  await loaded;
  await expect(page.locator("#paper")).toBeHidden();
  await expect(page.locator("#visual")).toHaveAttribute("data-stage", "output");
  await expect(page.locator("#play")).toHaveText("First step");
});
