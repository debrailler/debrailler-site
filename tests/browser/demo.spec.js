import { test, expect } from "@playwright/test";

test("both readers share the sample and the accessible transcript", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const requests = [];
  page.on("request", (request) => requests.push(request.url()));
  await page.goto("/");
  await expect(page.locator(".webgl #paper")).toBeVisible();
  await expect(page.locator("#relief")).toBeHidden();
  const sample = page.getByLabel("Try your own text");
  await expect(sample).toHaveValue("Hello, world!");
  await sample.fill("Room 204!");
  await expect(page.locator("#printed")).toHaveText("Room 204!");
  await expect(page.locator("#play")).toHaveText("First step");
  await page.locator("#play").click();
  await expect(page.locator("#scene")).toHaveAccessibleName(/Document.*Step 1 of 5.*Orient/);
  await page.locator("#play").click();
  await expect(page.locator("#heatmap")).toHaveCSS("opacity", "1");
  await expect(page.locator("#tiles rect")).toHaveCount(6);
  await page.getByRole("radio", { name: "Signs" }).check();
  await expect(page.locator("#legend")).toHaveText("Room 204!");
  await page.getByRole("button", { name: "Locate" }).click();
  await expect(page.locator("#crop")).toHaveCSS("opacity", "1");
  await page.getByRole("button", { name: "Cells" }).click();
  await expect(page.locator("#cell-outlines")).toHaveCSS("opacity", "1");
  await page.getByRole("button", { name: "Output", exact: true }).click();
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
  expect(requests.some((url) => url.includes("three.mjs"))).toBe(true);
});

test("each reader describes its stages, cell positions and decoded text without animation", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  const demo = page.locator("#demo");
  const scene = demo.getByRole("img");
  const status = demo.locator("#announce");
  const sample = demo.getByRole("textbox", { name: /own text/i });
  await expect(status).toHaveRole("status");
  await expect(status).toBeEmpty();
  await sample.fill("a b\nA");
  await expect(status).toBeEmpty();
  await expect(scene).toHaveAccessibleName(/5 cells in 2 rows/);
  const steps = demo.getByRole("group", { name: /scan steps/i });
  for (const reader of ["Document", "Signs"]) {
    if (reader === "Signs") {
      await demo.getByRole("radio", { name: "Document" }).press("ArrowRight");
      await expect(demo.getByRole("radio", { name: reader })).toBeChecked();
      await expect(status).toContainText(reader);
    }
    const play = demo.locator("#play");
    for (let i = 1; i <= 5; i++) {
      await play.press("Space");
      const active = steps.getByRole("button", { pressed: true });
      await expect(active).toHaveAccessibleName(/\S/);
      const label = await active.innerText();
      await expect(status).toContainText(reader + ". Step " + i + " of 5. " + label);
      await expect(scene).toHaveAccessibleName(await status.innerText());
      if (i === 2 && reader === "Document")
        await expect(status).toContainText("5 dots across 6 tiles");
      if (i === 4) await expect(status).toContainText("5 dots into 5 cells in 2 rows");
    }
    await expect(status).toContainText("a b A");
    await page.keyboard.press("Tab");
    await expect(demo.getByRole("checkbox", { name: "Reduce motion" })).toBeDisabled();
    for (const step of await steps.getByRole("button").all()) {
      await expect(step).toBeFocused();
      await page.keyboard.press("Tab");
    }
    const view = demo.getByRole("button", { name: /View Braille/ });
    await expect(view).toBeFocused();
    await page.keyboard.press("Enter");
    const dialog = page.getByRole("dialog", { name: /Braille.*text/i });
    await expect(dialog.getByRole("button", { name: "Close" })).toBeFocused();
    await expect(dialog.locator("#raw")).toHaveText("⠁⠀⠃\n⠠⠁");
    await page.keyboard.press("Tab");
    if (!(await dialog.locator("details").evaluate((node) => node.open)))
      await page.keyboard.press("Enter");
    await expect(dialog.getByRole("listitem")).toHaveText([
      /Dot 1.*blank.*Dots 1, 2/,
      /Dot 6.*Dot 1/,
    ]);
    await page.keyboard.press("Escape");
    await expect(view).toBeFocused();
  }
});

test("playback and motion sit together and the transcript preserves a paused step", async ({
  page,
}) => {
  await page.goto("/");
  const play = page.locator("#play");
  const motion = page.locator(".motion-option");
  const view = page.getByRole("button", { name: "View Braille" });
  const steps = page.locator(".stages button");
  await expect(steps.locator('svg[aria-hidden="true"]')).toHaveCount(5);
  await page.getByRole("button", { name: "Fit grid" }).press("Enter");
  await expect(play).toHaveText("Continue");
  await view.press("Enter");
  await expect(page.locator("#decoded")).toHaveText("Hello, world!");
  await page.keyboard.press("Escape");
  await expect(view).toBeFocused();
  await expect(page.locator("#visual")).toHaveAttribute("data-stage", "fit-grid");
  await expect(play).toHaveText("Continue");
  await play.focus();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("checkbox", { name: "Reduce motion" })).toBeFocused();
  for (const width of [320, 390, 768, 1024, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    const a = await play.boundingBox();
    const b = await motion.boundingBox();
    expect(Math.abs(a.y + a.height / 2 - b.y - b.height / 2)).toBeLessThan(1);
    for (const label of await steps.locator(".step-label").all()) {
      const lines = await label.evaluate(
        (el) => el.offsetHeight / parseFloat(globalThis.getComputedStyle(el).lineHeight),
      );
      expect(lines).toBeLessThan(1.1);
    }
    for (const element of [play, motion, view, ...(await steps.all())]) {
      const box = await element.boundingBox();
      expect(Math.min(box.height, box.width)).toBeGreaterThanOrEqual(44);
    }
  }
});

test("invalid input clears both renderers and Reset restores the sample", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  const input = page.locator("#sample");
  await input.fill("a".repeat(49));
  await expect(page.locator("#counter")).toHaveText("Over limit");
  await expect(input).toHaveAttribute("aria-invalid", "true");
  await expect(page.locator("#raw")).toBeEmpty();
  await expect(page.locator("#scene")).not.toHaveAccessibleName(/Hello/);
  await expect(page.locator("#announce")).toBeEmpty();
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
    // Start and pause in one page task: actionability checks can outlast the opening on SwiftShader.
    const opening = await page.locator("#" + reader).evaluate((radio) => {
      const document = radio.ownerDocument;
      if (radio.checked) document.getElementById("reset").click();
      else radio.click();
      const started = document.querySelector(".camera").classList.contains("opening");
      document.getElementById("play").click();
      return started;
    });
    expect(opening).toBe(true);
    await expect(page.locator("#play")).toHaveText("Continue");
    const mount = page.locator("#stack");
    const held = await mount.evaluate((element) => element.style.transform);
    expect(held).not.toBe("");
    await page.setViewportSize({ width: 1280, height: 940 });
    expect(await mount.evaluate((element) => element.style.transform)).toBe(held);
    await page.locator("#play").click();
    await expect(page.locator("#play")).toHaveText("Pause");
    await page.getByRole("button", { name: "Skip to output" }).click();
    await expect(page.locator(".camera")).not.toHaveClass(/opening/);
    expect(await mount.evaluate((element) => element.style.transform)).toBe("");
    await expect(page.locator("#play")).toHaveText("Replay demo");
  }
  await page.locator("#play").click();
  await expect(page.locator(".camera")).toHaveClass(/opening/);
  await page.locator("#sample").fill("Test");
  await expect(page.locator(".camera")).not.toHaveClass(/opening/);
  const selected = await page.locator("#visual").getAttribute("data-stage");
  await page.locator("#reduce").check();
  await expect(page.locator("#paper")).toBeVisible();
  await expect(page.locator("#relief")).toBeHidden();
  await expect(page.locator("#visual")).toHaveAttribute("data-stage", selected);
  await expect(page.locator("#play")).toHaveText(
    selected === "output" ? "First step" : "Next step",
  );
  await page.locator("#reduce").uncheck();
  await expect(page.locator("#paper")).toBeVisible();
  expect(errors).toEqual([]);
});

test("the flattened document paints distinct heatmap, grid and decode stages", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator(".webgl #paper")).toBeVisible();
  const scene = page.locator("#scene");
  const surface = scene.locator(".surface");
  await page.locator('[data-step="orient"]').click();
  await expect(surface).not.toHaveCSS("filter", "none");
  const images = [];
  for (const [step, layers] of [
    ["heatmap", { tiles: "0.54", heatmap: "1" }],
    ["fit-grid", { "grid-lines": "0.9", "ring-marks": "0.8" }],
    ["decode", { "cell-outlines": "1" }],
    ["heatmap", { tiles: "0.54", heatmap: "1" }],
  ]) {
    await page.locator(`[data-step="${step}"]`).click();
    await expect(page.locator("#visual")).toHaveAttribute("data-stage", step);
    await expect(page.locator(".camera")).not.toHaveClass(/opening/);
    await expect(page.locator("#paper")).not.toHaveClass(/bending/);
    await expect(surface).toHaveCSS("filter", "none");
    for (const id of ["tiles", "heatmap", "grid-lines", "ring-marks", "cell-outlines", "crop"]) {
      await expect(page.locator("#" + id)).toHaveCSS("opacity", layers[id] ?? "0");
    }
    // Capture the rendered graphic, not just its stage label or SVG styles.
    const image = await scene.screenshot({ animations: "disabled" });
    expect(images.at(-1)?.equals(image) ?? false).toBe(false);
    if (images.length === 2) expect(images[0].equals(image)).toBe(false);
    images.push(image);
  }
  await page.locator('[data-step="output"]').click();
  await expect(surface).not.toHaveCSS("filter", "none");
  await page.locator("#signs").check();
  for (const [step, layer, opacity] of [
    ["locate", "crop", "1"],
    ["crop", "grid-lines", "0.9"],
    ["cells", "cell-outlines", "1"],
  ]) {
    await page.locator(`[data-step="${step}"]`).click();
    await expect(page.locator("#" + layer)).toHaveCSS("opacity", opacity);
    await expect(page.locator("#heatmap")).toHaveCSS("opacity", "0");
    await expect(surface).toHaveCSS("filter", "none");
  }
});

test("losing the WebGL context leaves a working diagram until restoration", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  await expect(page.locator(".webgl #paper")).toBeVisible();
  const context = await page
    .locator("#paper")
    .evaluateHandle((canvas) => canvas.getContext("webgl2").getExtension("WEBGL_lose_context"));
  await context.evaluate((extension) => extension.loseContext());
  await expect(page.locator("#relief")).toBeVisible();
  await expect(page.locator(".camera")).not.toHaveClass(/opening/);
  await page.locator('[data-step="heatmap"]').click();
  await expect(page.locator("#heatmap")).toHaveCSS("opacity", "1");
  await expect(page.locator("#printed")).toHaveText("Hello, world!");
  await context.evaluate((extension) => extension.restoreContext());
  await expect(page.locator(".webgl #paper")).toBeVisible();
  await expect(page.locator("#relief")).toBeHidden();
  await expect(page.locator("#visual")).toHaveAttribute("data-stage", "heatmap");
  await expect(page.locator("#play")).toHaveText("Next step");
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
  await expect(page.locator("#announce")).toBeEmpty();
  await page.locator('[data-step="fit-grid"]').click();
  await page.clock.fastForward(20000);
  await expect(page.locator("#play")).toHaveText("Continue");
  await expect(page.locator("#visual")).toHaveAttribute("data-stage", "fit-grid");
  await page.locator("#play").click();
  await page.clock.runFor(4100);
  await expect(page.locator("#visual")).toHaveAttribute("data-stage", "output");
  await expect(page.locator("#play")).toHaveText("Replay demo");
  await expect(page.locator("#announce")).toContainText("Hello, world!");
});

test("reduced motion retains the same settled 3D stages without animation or context recreation", async ({
  page,
}) => {
  await page.addInitScript(() => {
    globalThis.rafCount = 0;
    globalThis.contextCount = 0;
    const request = globalThis.requestAnimationFrame.bind(globalThis);
    globalThis.requestAnimationFrame = (callback) => {
      globalThis.rafCount++;
      return request(callback);
    };
    const getContext = globalThis.HTMLCanvasElement.prototype.getContext;
    globalThis.HTMLCanvasElement.prototype.getContext = function (type, ...args) {
      if (type === "webgl2") globalThis.contextCount++;
      return getContext.call(this, type, ...args);
    };
  });
  await page.goto("/");
  await expect(page.locator(".webgl #paper")).toBeVisible();
  const reduce = page.locator("#reduce");
  const scene = page.locator("#scene");
  const stage = page.locator("#visual");
  const settled = async () => {
    // Let the browser register the new CSS pose and renderer frame before
    // checking that all transitions have finished.
    const nextPaint = () =>
      page.evaluate(
        () =>
          new Promise((resolve) =>
            globalThis.requestAnimationFrame(() => globalThis.requestAnimationFrame(resolve)),
          ),
      );
    await nextPaint();
    await page.waitForFunction(() => {
      const doc = globalThis.document;
      return (
        !doc.querySelector(".camera").classList.contains("opening") &&
        !doc.querySelector("#paper").classList.contains("bending") &&
        doc.querySelector("#scene").getAnimations({ subtree: true }).length === 0
      );
    });
    await nextPaint();
  };
  for (const [reader, steps] of [
    ["doc", ["heatmap", "decode", "output"]],
    ["signs", ["locate", "cells", "output"]],
  ]) {
    await page.locator("#" + reader).check();
    for (const step of steps) {
      await reduce.uncheck();
      await page.locator(`[data-step="${step}"]`).click();
      await settled();
      const animated = await scene.screenshot({ animations: "disabled" });
      await reduce.check();
      await expect(stage).toHaveAttribute("data-stage", step);
      await settled();
      await expect(page.locator(".webgl #paper")).toBeVisible();
      await expect(page.locator("#relief")).toBeHidden();
      const still = await scene.screenshot({ animations: "disabled" });
      expect(still.equals(animated), `${reader} ${step} keeps the same material and pose`).toBe(
        true,
      );
    }
  }
  // Manual reduced-motion navigation and edits repaint exactly when requested.
  await page.locator("#sample").fill("Room 204!");
  await expect(page.locator("#printed")).toHaveText("Room 204!");
  await page.locator("#doc").check();
  await page.locator("#play").click();
  await expect(stage).toHaveAttribute("data-stage", "orient");
  await page.locator("#play").click();
  await expect(stage).toHaveAttribute("data-stage", "heatmap");
  await scene.evaluate((el) => el.scrollIntoView({ block: "start" }));
  await settled();
  const still = await scene.screenshot();
  const counts = await page.evaluate(() => [globalThis.rafCount, globalThis.contextCount]);
  // A normal heatmap stage would advance, and a continuous render loop would
  // keep requesting frames. Neither should happen in reduced motion.
  await page.waitForTimeout(2400);
  await expect(stage).toHaveAttribute("data-stage", "heatmap");
  expect(await page.evaluate(() => [globalThis.rafCount, globalThis.contextCount])).toEqual(counts);
  expect((await scene.screenshot()).equals(still)).toBe(true);
  expect(counts[1]).toBe(1);
  await page.locator("#languages").scrollIntoViewIfNeeded();
  await scene.evaluate((el) => el.scrollIntoView({ block: "start" }));
  await settled();
  await expect(stage).toHaveAttribute("data-stage", "heatmap");
  expect((await scene.screenshot()).equals(still)).toBe(true);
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

test("mobile diagrams match the reviewed document and sign views without WebGL", async ({
  page,
}) => {
  await page.addInitScript(() => {
    globalThis.HTMLCanvasElement.prototype.getContext = () => null;
  });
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
  await page.locator('[data-step="decode"]').click();
  const loaded = page.waitForResponse("**/vendor/three.mjs");
  release();
  await loaded;
  await expect(page.locator(".webgl #paper")).toBeVisible();
  await expect(page.locator("#relief")).toBeHidden();
  await expect(page.locator("#visual")).toHaveAttribute("data-stage", "decode");
  await expect(page.locator("#play")).toHaveText("Next step");
});

test("the loaded demo can change readers without another connection", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator(".webgl #paper")).toBeVisible();
  const failed = [];
  page.on("requestfailed", (request) => failed.push(request.url()));
  await page.context().setOffline(true);
  await page.locator("#sample").fill("Room 204!");
  for (const id of ["signs", "doc"]) {
    await page.locator("#" + id).check();
    await page.locator("#skip").click();
    await expect(page.locator("#printed")).toHaveText("Room 204!");
    await page.locator("#scene").screenshot();
  }
  expect(failed).toEqual([]);
});
