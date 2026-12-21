import { test, expect } from "@playwright/test";

test.use({ reducedMotion: "reduce" });

test("the approved sections, examples and disabled store preview remain in place", async ({
  page,
}) => {
  await page.goto("/");
  const sections = await page
    .locator("main > section")
    .evaluateAll((nodes) =>
      nodes.map(
        (node) =>
          node.id || node.getAttribute("aria-label") || node.getAttribute("aria-labelledby"),
      ),
    );
  expect(sections).toEqual([
    "demo",
    "Privacy and source code",
    "modes",
    "scan-examples",
    "languages",
    "store-title",
    "comparison",
    "before-you-scan",
  ]);
  await expect(page.locator('td[lang="ru"]')).toHaveText("трамвай");
  await expect(page.locator('td[lang="zh-Latn-pinyin"]')).toHaveText("nǐhǎo");
  await expect(page.locator("#languages")).toContainText(
    "Tap the suggestion to switch for this scan.",
  );

  await expect(page.locator("#languages")).not.toContainText("In English, a single");
  await expect(page.locator(".principles")).toContainText(
    "Debrailler for iPhone is open source under the MIT license. Browse the code on GitHub.",
  );
  await expect(page.locator(".principles")).not.toContainText("private while");
  const store = page.locator(".store");
  await expect(store.locator("button")).toBeDisabled();
  await expect(store.locator("button")).toHaveAttribute("aria-describedby", "store-status");
  await expect(store.locator("#store-status")).toHaveText("Preview only");
  await expect(store.locator("a, [href]")).toHaveCount(0);
  await expect(store.locator("img")).toHaveAttribute("src", "assets/icons/BrailleD.png");
  expect(await store.innerHTML()).not.toMatch(/apple\.com||badge\.|data:/i);
  expect(await page.content()).not.toMatch(/apps\.apple\.com|Grade 2|v3\.5|15\.16%|2\.28%/);
});

test("only explicit links leave the site", async ({ page, baseURL }) => {
  const requests = [];
  page.on("request", (request) => requests.push(request.url()));
  await page.goto("/");
  await page.evaluate(async () => {
    const images = Array.from(globalThis.document.images);
    for (const image of images) image.loading = "eager";
    await Promise.all(images.map((image) => image.decode()));
    await globalThis.document.fonts.ready;
  });
  expect(requests.filter((url) => !url.startsWith(baseURL))).toEqual([]);
  const org = "https://github.com/debrailler";
  const links = page.locator("a.github");
  const destinations = await links.evaluateAll((nodes) => nodes.map((link) => link.href));
  const core = org + "/debrailler-core";
  const research = org + "/debrailler-research";
  const methods = research + "/blob/main/docs/CHATGPT_COMPARISON.md";
  expect(destinations).toEqual([org, org, research, core, methods, org]);
  await expect(page.locator('img[src="assets/icons/github-invertocat.svg"]')).toHaveCount(6);
  const labels = {
    [org]: "GitHub",
    [research]: "Research repo",
    [core]: "Explore Debrailler Core on GitHub",
    [methods]: "How we ran these tests",
  };
  for (const [index, href] of destinations.entries()) {
    const link = links.nth(index);
    await expect(link).toContainText(labels[href]);
    await expect(link.locator("img")).toHaveAttribute("src", "assets/icons/github-invertocat.svg");
    await expect(link.locator("img")).toHaveAttribute("alt", "");
    await expect(link.locator('span[aria-hidden="true"]')).toHaveText("↗");
  }
});

test("all six linked screenshots have captions, attribution and the correct sequence", async ({
  page,
}) => {
  await page.goto("/");
  const story = page.locator("#modes");
  await expect(story.locator("#cycle,.flow-arrow")).toHaveCount(0);
  await expect(story).toContainText("project photo of a Braille exercise on a wooden table");
  await expect(story).toContainText("Immanuel Giel, Wikimedia Commons (CC0)");
  await expect(story.locator("img")).toHaveCount(6);
  expect(await story.innerHTML()).not.toMatch(
    /illustrated sample|Library sign|library\.jpg|document\.webp/,
  );
  for (const mode of ["signs", "document"]) {
    await expect(story.locator(`[data-walk="${mode}"]`)).toHaveAttribute(
      "aria-controls",
      "walk-" + mode,
    );
    const panel = story.locator("#walk-" + mode);
    await expect(panel.locator(".step-number")).toHaveText(["1", "2", "3"]);
    const prefix = mode === "signs" ? "sign" : "document";
    for (const [index, step] of ["start", "review", "result"].entries()) {
      const file = `assets/images/${prefix}-${step}.webp`;
      const link = panel.locator("li a").nth(index);
      await expect(link).toHaveAttribute("href", file);
      await expect(link.locator("img")).toHaveAttribute("src", file);
      await expect(link.locator("img")).not.toHaveAttribute("alt", "");
    }
  }
});

test("the page fits a narrow phone, tablet and desktop without horizontal scrolling", async ({
  page,
}) => {
  await page.goto("/");
  for (const width of [320, 390, 768, 800, 1024, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    const pageWidth = await page.locator("body").evaluate((body) => body.scrollWidth);
    expect(pageWidth).toBeLessThanOrEqual(width);
  }
});

test("both walkthroughs remain available without JavaScript", async ({ browser, baseURL }) => {
  const page = await browser.newPage({ javaScriptEnabled: false });
  await page.goto(baseURL);
  await expect(page.locator(".walk-controls")).toBeHidden();
  await expect(page.locator("#walk-signs")).toBeVisible();
  await expect(page.locator("#walk-document")).toBeVisible();
  await page.close();
});

test("Core sits between the scores and the shared comparison, even without scripts", async ({
  browser,
  baseURL,
}) => {
  const page = await browser.newPage({ javaScriptEnabled: false });
  await page.goto(baseURL + "#developers");
  const core = page.getByRole("complementary", { name: "Build with Debrailler", exact: true });
  await expect(core).toBeVisible();
  await expect(
    page.locator("#comparison > table.scores + #developers + #chatgpt-example"),
  ).toHaveCount(1);
  await expect(core.getByRole("heading", { level: 3 })).toHaveText("Build with Debrailler");
  await expect(core).toContainText("portable ONNX model for documents");
  await expect(core.locator("svg[aria-hidden=true][focusable=false]")).toHaveCount(1);
  const link = core.getByRole("link", { name: "Explore Debrailler Core on GitHub", exact: true });
  await expect(link).toHaveAttribute("href", "https://github.com/debrailler/debrailler-core");
  await expect(link).toHaveAttribute("rel", "external noreferrer");
  await link.focus();
  await expect(link).toBeFocused();
  for (const width of [320, 390, 768, 1280, 1680]) {
    await page.setViewportSize({ width, height: 900 });
    const band = await core.boundingBox();
    const table = await page.locator("#comparison > .scores").boundingBox();
    const heading = await core.getByRole("heading").boundingBox();
    const art = await core.locator("svg").boundingBox();
    const callout = await page.locator("#chatgpt-example").boundingBox();
    expect(band.x).toBe(0);
    expect(band.width).toBe(width);
    expect(heading.x).toBeCloseTo(table.x, 0);
    expect(callout.x).toBeCloseTo(table.x, 0);
    if (width >= 768) expect(art.x + art.width).toBeCloseTo(table.x + table.width, 0);
    const box = await link.boundingBox();
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(width);
    expect(box.height).toBeGreaterThanOrEqual(44);
  }
  await page.close();
});
