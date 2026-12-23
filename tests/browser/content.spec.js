import { test, expect } from "@playwright/test";

test.use({ contextOptions: { reducedMotion: "reduce" } });

test("skip and navigation links focus the target headings", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator("h1")).toHaveAccessibleName("Read Braille from a photo");
  const skip = page.getByRole("link", { name: /skip to main/i });
  await page.keyboard.press("Tab");
  await expect(skip).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("main").getByRole("heading", { level: 1 })).toBeFocused();
  await page.keyboard.press("Tab");
  const download = page.locator("#demo").getByRole("link", { name: "Download for iPhone" });
  await expect(download).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("radio", { name: "Document" })).toBeFocused();
  await download.press("Enter");
  await expect(page).toHaveURL(/#store-title$/);
  await expect(page.locator("#store-title")).toBeFocused();
  await expect(page.locator("#store-title")).toBeInViewport();
  const nav = page.getByRole("banner").getByRole("navigation", { name: "Main" });
  for (const link of await nav.locator('a[href^="#"]').all()) {
    await link.press("Enter");
    const target = page.locator(await link.getAttribute("href"));
    await expect(target).toHaveRole("heading");
    await expect(target).toBeFocused();
    await expect(target).toBeInViewport();
  }
  await page
    .getByRole("contentinfo")
    .getByRole("link", { name: /back to demo/i })
    .press("Enter");
  await expect(page.locator("h1")).toBeFocused();
});

test("the preview keeps the store inactive", async ({ page }) => {
  await page.goto("/");
  const store = page.locator(".store");
  await expect(store).toHaveAttribute("data-app-store-url", "");
  const downloads = page.getByRole("link", { name: "Download for iPhone" });
  await expect(downloads).toHaveCount(2);
  for (const link of await downloads.all()) {
    await expect(link).toHaveAttribute("href", "#store-title");
    await expect(link).toHaveAccessibleDescription(/preview only.*not yet available/i);
  }
  const walkthrough = page.locator("#modes");
  const action = walkthrough.getByRole("link", { name: "Download for iPhone" });
  await action.press("Enter");
  await expect(page.locator("#store-title")).toBeFocused();
  await expect(page.locator("#store-status")).toBeInViewport();
  await expect(store.locator("button")).toBeDisabled();
  await expect(store.locator("button")).toHaveAttribute("aria-describedby", "store-status");
  await expect(store.getByRole("button")).toHaveAccessibleDescription(/preview/i);
  await expect(store.locator("a, [href]")).toHaveCount(0);
  await expect(store.locator("img")).toHaveAttribute("src", "assets/icons/BrailleD.png");
  expect(await store.innerHTML()).not.toMatch(/apple\.com||badge\.|data:/i);
  expect(await page.content()).not.toMatch(/apps\.apple\.com/);
});

test("the comparison headings share a type scale while the examples stay under Reading accuracy", async ({
  page,
}) => {
  await page.goto("/");
  const results = page.getByRole("heading", { name: "Reading accuracy", level: 2 });
  const examples = page.getByRole("heading", { name: "Why not just ask ChatGPT?", level: 3 });
  for (const width of [390, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    for (const property of ["font-size", "font-weight", "letter-spacing", "line-height"]) {
      const expected = await results.evaluate(
        (el, key) => globalThis.getComputedStyle(el).getPropertyValue(key),
        property,
      );
      await expect(examples).toHaveCSS(property, expected);
    }
  }
});

test("only explicit links leave the site", async ({ page, baseURL }) => {
  const requests = [];
  await page.addInitScript(() => {
    globalThis.cspViolations = [];
    globalThis.document.addEventListener("securitypolicyviolation", (event) => {
      globalThis.cspViolations.push([event.effectiveDirective, event.blockedURI]);
    });
  });
  await page.route("**/*", (route) => {
    const url = route.request().url();
    if (url.startsWith(baseURL)) return route.continue();
    requests.push(url);
    return route.abort();
  });
  await page.goto("/");
  await page.getByRole("textbox").fill("Room 204!");
  await page.getByRole("radio", { name: "Signs" }).check();
  await page.evaluate(async () => {
    const images = Array.from(globalThis.document.images);
    for (const image of images) image.loading = "eager";
    await Promise.all(images.map((image) => image.decode()));
    await globalThis.document.fonts.ready;
  });
  expect(requests).toEqual([]);
  expect(await page.evaluate(() => globalThis.cspViolations)).toEqual([]);
  const org = "https://github.com/debrailler";
  for (const url of [org, org + "/debrailler-core", org + "/debrailler-research"]) {
    await expect(page.locator('a[href="' + url + '"]').first()).toHaveAccessibleName(/\S/);
  }
  for (const link of await page.locator("a.github").all()) {
    await expect(link).toHaveAttribute("rel", /noreferrer/);
    await expect(link.locator("img")).toHaveAttribute("alt", "");
  }
});

test("only external websites open in new tabs, with advance notice", async ({ page }) => {
  await page
    .context()
    .route("https://**/*", (route) =>
      route.fulfill({ contentType: "text/html", body: "External site" }),
    );
  await page.goto("/");
  const initial = page.url();
  for (const link of await page.locator("a[href]").all()) {
    const destination = new URL(await link.getAttribute("href"), initial);
    if (!/^https?:$/.test(destination.protocol) || destination.origin === new URL(initial).origin) {
      await expect(link).not.toHaveAttribute("target", "_blank");
      continue;
    }
    await expect(link).toHaveAttribute("target", "_blank");
    await expect(link).toHaveAttribute("rel", /\bexternal noopener noreferrer\b/);
    await expect(link).toHaveAttribute("aria-describedby", /\bnew-tab\b/);
  }
  const credit = page.getByRole("link", { name: /artwork record/ });
  await expect(credit).toHaveAccessibleDescription(
    /Hawkeye Glenn and Lizzie Martinez.*Opens in a new tab/,
  );
  const [tab] = await Promise.all([page.waitForEvent("popup"), credit.press("Enter")]);
  await tab.waitForLoadState();
  await expect(tab).toHaveURL(await credit.getAttribute("href"));
  expect(await tab.evaluate(() => globalThis.opener === null)).toBe(true);
  expect(await tab.evaluate(() => globalThis.document.referrer)).toBe("");
  await expect(page).toHaveURL(initial);
  await tab.close();
});

test("translated examples retain their language and content", async ({ page }) => {
  await page.goto("/");
  const languages = page.locator("#languages");
  await expect(languages.getByRole("columnheader")).toHaveCount(3);
  await expect(languages.getByRole("rowheader")).toHaveCount(6);
  for (const lang of ["fr", "de", "ru", "es", "zh-Latn-pinyin"]) {
    await expect(languages.locator('td[lang="' + lang + '"]')).toHaveText(/\S/);
  }
  await expect(languages.locator('td[lang="ru"]')).toHaveText("трамвай");
  await expect(languages.locator('td[lang="zh-Latn-pinyin"]')).toHaveText("nǐhǎo");
});

test("all six linked screenshots have captions, attribution and the correct sequence", async ({
  page,
}) => {
  await page.goto("/");
  const story = page.locator("#modes");
  await expect(story).toContainText("Immanuel Giel");
  await expect(story).toContainText("CC0");
  for (const mode of ["signs", "document"]) {
    await expect(story.locator(`[id="tab-${mode}"]`)).toHaveAttribute(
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
  await page.evaluate(() => globalThis.document.fonts.ready);
  // Main clips decorative 3D layers. Check its contents too, since the page
  // width alone cannot catch controls or table values running off the edge.
  for (const scale of [100, 200]) {
    await page.evaluate((size) => {
      globalThis.document.documentElement.style.fontSize = size + "%";
    }, scale);
    for (const width of [320, 390, 768, 800, 1024, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      const overflow = await page
        .locator("body, main, button, .scores, .mini-scores, .photo-slides, .rate, .count")
        .evaluateAll((nodes) =>
          nodes
            .filter((node) => {
              if (globalThis.getComputedStyle(node).visibility === "hidden") return false;
              const box = node.getBoundingClientRect();
              return (
                box.left < -1 ||
                box.right > globalThis.innerWidth + 1 ||
                (node.tagName !== "BUTTON" && node.scrollWidth > node.clientWidth + 1)
              );
            })
            .map((node) => [
              node.id || node.className || node.tagName,
              node.clientWidth,
              node.scrollWidth,
              node.getBoundingClientRect().right,
            ]),
        );
      expect.soft(overflow, width + "px at " + scale + "% text").toEqual([]);
    }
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

test("Core link stays accessible and aligned without scripts", async ({ browser, baseURL }) => {
  const page = await browser.newPage({ javaScriptEnabled: false });
  await page.goto(baseURL + "#developers");
  const core = page.locator("#developers");
  await expect(core).toHaveRole("complementary");
  await expect(core.getByRole("heading", { level: 3 })).toHaveAccessibleName(/Core|Debrailler/);
  await expect(core.locator("svg[aria-hidden=true][focusable=false]")).toHaveCount(1);
  const link = core.getByRole("link", { name: /Debrailler Core/ });
  await expect(link).toHaveAttribute("href", "https://github.com/debrailler/debrailler-core");
  await expect(link).toHaveAttribute("rel", "external noopener noreferrer");
  await link.focus();
  await expect(link).toBeFocused();
  for (const width of [320, 390, 768, 1280, 1680]) {
    await page.setViewportSize({ width, height: 900 });
    const band = await core.boundingBox();
    const store = page.locator(".store .frame");
    for (const edge of ["padding-top", "padding-bottom"]) {
      const padding = await store.evaluate(
        (el, prop) => globalThis.getComputedStyle(el).getPropertyValue(prop),
        edge,
      );
      await expect(core).toHaveCSS(edge, padding);
    }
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

test("the phone header stays in place while scripts load and still works if they fail", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route("**/scripts/main.js", (route) => route.abort());
  await page.goto("/");
  const fallback = page.getByRole("link", { name: "Menu" });
  await expect(fallback).toBeVisible();
  const top = (await page.getByRole("main").boundingBox()).y;
  await fallback.press("Enter");
  await page.getByRole("link", { name: "Languages" }).press("Enter");
  await expect(page.locator("#languages-title")).toBeFocused();
  await page.unroute("**/scripts/main.js");
  await page.goto("/");
  await expect(page.getByRole("button", { name: "Menu" })).toBeVisible();
  expect((await page.getByRole("main").boundingBox()).y).toBe(top);
});

test("the phone menu opens, dismisses, and passes focus to the photo heading", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  const menu = page.getByRole("button", { name: "Menu" });
  const photos = page
    .getByRole("navigation", { name: "Main" })
    .getByRole("link", { name: "Photos" });
  await expect(photos).toBeHidden();
  await menu.press("Enter");
  await expect(page.getByRole("button", { name: "Close", exact: true })).toHaveAttribute(
    "aria-expanded",
    "true",
  );
  await expect(photos).toBeVisible();
  await photos.press("Escape");
  await expect(menu).toBeFocused();
  await expect(photos).toBeHidden();
  await menu.press("Space");
  await photos.press("Enter");
  await expect(page.locator("#scan-examples-title")).toBeFocused();
  await expect(menu).toHaveAttribute("aria-expanded", "false");
});

test("mobile navigation is a single list with full-width targets and a working Close button", async ({
  page,
}) => {
  await page.goto("/");
  const header = page.getByRole("banner");
  const nav = header.getByRole("navigation");
  const toggle = header.getByRole("button");
  for (const width of [320, 390, 515]) {
    await page.setViewportSize({ width, height: 844 });
    await toggle.click();
    await expect(toggle).toHaveAccessibleName("Close");
    const links = nav.getByRole("link");
    await expect(links).toHaveText(["Inside the app", "Photos", "Languages", "Results", "GitHub"]);
    const bounds = await nav.boundingBox();
    expect(bounds.x).toBeGreaterThanOrEqual(0);
    expect(bounds.x + bounds.width).toBeLessThanOrEqual(width);
    let bottom = bounds.y;
    for (const link of await links.all()) {
      const box = await link.boundingBox();
      expect(box.x).toBeCloseTo(bounds.x, 1);
      expect(box.width).toBeCloseTo(bounds.width, 1);
      expect(box.y).toBeGreaterThanOrEqual(bottom);
      expect(box.height).toBeGreaterThanOrEqual(44);
      bottom = box.y + box.height;
    }
    await toggle.click();
    await expect(toggle).toHaveAccessibleName("Menu");
    await expect(nav).toBeHidden();
  }
  await page.setViewportSize({ width: 1280, height: 900 });
  await expect(toggle).toBeHidden();
  await expect(nav).toBeVisible();
  const first = await nav.getByRole("link").first().boundingBox();
  const last = await nav.getByRole("link").last().boundingBox();
  expect(first.y).toBeCloseTo(last.y, 1);
});

test("GitHub opens separately and returns keyboard focus to the mobile menu", async ({ page }) => {
  await page
    .context()
    .route("https://github.com/**", (route) =>
      route.fulfill({ contentType: "text/html", body: "GitHub" }),
    );
  await page.setViewportSize({ width: 515, height: 844 });
  await page.goto("/");
  const toggle = page.getByRole("banner").getByRole("button");
  await toggle.press("Enter");
  await page.keyboard.press("Tab");
  const nav = page.getByRole("navigation", { name: "Main" });
  await expect(nav.getByRole("link").first()).toBeFocused();
  const github = nav.getByRole("link", { name: "GitHub" });
  await expect(github).toHaveAccessibleDescription(/Opens in a new tab/);
  const [tab] = await Promise.all([page.waitForEvent("popup"), github.press("Enter")]);
  await expect(tab).toHaveURL("https://github.com/debrailler");
  await tab.close();
  await expect(nav).toBeHidden();
  await expect(toggle).toBeFocused();
});
