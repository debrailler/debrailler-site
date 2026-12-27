import { AxeBuilder } from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

test.use({ contextOptions: { reducedMotion: "reduce" } });

async function checkAccessibility(page) {
  const { violations } = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"])
    .analyze();
  expect(
    violations.map(({ id, nodes }) => [
      id,
      nodes.map(({ target, failureSummary }) => [target, failureSummary]),
    ]),
  ).toEqual([]);
}

for (const width of [320, 1280]) {
  test("axe and benchmark associations at " + width + "px", async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/");
    await page.evaluate(() => globalThis.document.fonts.ready);
    await checkAccessibility(page);
    const results = page.locator("#comparison");
    const table = results.getByRole("table", { name: /reading accuracy/i });
    await expect(table.getByRole("columnheader")).toHaveCount(4);
    await expect(table.getByRole("rowheader")).toHaveCount(9);
    await expect(table.getByRole("cell")).toHaveCount(12);
    // Each score must reference its own reader and metric. Paired scores
    // also need the benchmark name, including in the second row on mobile.
    const mismatches = await results.locator("tbody td").evaluateAll((cells) =>
      cells
        .filter((cell) => {
          const row = cell.closest("tr");
          const group = cell.closest("tbody").querySelector("th[scope=rowgroup]");
          const reader = row.querySelector("th[scope=row]");
          const columns = cell.closest("table").querySelectorAll("th[scope=col]");
          const metric = columns[columns.length - (row.cells.length - cell.cellIndex)];
          const ids = cell.headers.split(/\s+/);
          return ![reader, metric, ...(group ? [group] : [])].every(
            (header) => header?.id && ids.includes(header.id),
          );
        })
        .map((cell) => cell.headers),
    );
    expect(mismatches).toEqual([]);
    async function checkMarkers() {
      const marks = results.locator(".check, .dash, .cross").filter({ visible: true });
      for (const mark of await marks.all()) {
        await expect(mark).toHaveRole("img");
        await expect(mark).toHaveAccessibleName(/higher|faster|tied|failed/i);
      }
    }
    await checkMarkers();

    await page.getByRole("tab", { name: "Document" }).click();
    await page.getByRole("tab", { name: /English/ }).click();
    await checkMarkers();
    await page.getByRole("button", { name: "Next photo" }).click();
    await page.getByRole("textbox").fill("invalid 🌿");
    await checkAccessibility(page);
  });
}

test("axe checks the expanded dot list and image dialog", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "View Braille" }).click();
  await page.locator("#transcript summary").click();
  await checkAccessibility(page);
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: /Enlarge photo/ }).click();
  await checkAccessibility(page);
});

for (const prefix of ["", "debrailler-site/"]) {
  test(`privacy and support work under /${prefix} without external requests`, async ({
    page,
    baseURL,
  }) => {
    const root = baseURL + prefix;
    const unexpected = [];
    // Serve the same static directory under either URL without changing the browser's base.
    await page.route("**/*", async (route) => {
      const url = route.request().url();
      if (!url.startsWith(root)) {
        unexpected.push(url);
        return route.abort();
      }
      if (!prefix) return route.continue();
      // Preserve the browser's module and stylesheet URLs for relative imports.
      const response = await route.fetch({ url: baseURL + url.slice(root.length) });
      return route.fulfill({ response });
    });
    await page.setViewportSize({ width: prefix ? 320 : 1280, height: 800 });
    for (const name of ["privacy", "support"]) {
      await page.goto(root);
      const footer = page.getByRole("navigation", { name: "Footer" });
      const label = name === "privacy" ? "Privacy Policy" : "Support";
      const link = footer.getByRole("link", { name: label, exact: true });
      await expect(link).toHaveAttribute("href", name + "/");
      await expect(link).not.toHaveAttribute("target", "_blank");
      expect((await link.boundingBox()).height).toBeGreaterThanOrEqual(44);
      const destination = root + name + "/";
      const [response] = await Promise.all([
        page.waitForResponse(destination),
        link.press("Enter"),
      ]);
      expect(response.status()).toBe(200);
      await expect(page).toHaveURL(destination);
      await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
      await expect(page.locator("script, form")).toHaveCount(0);
      await expect(page.locator('a[href^="mailto:"]')).toHaveCount(name === "support" ? 1 : 0);
      await page.keyboard.press("Tab");
      await page.keyboard.press("Enter");
      const title = page.getByRole("heading", { level: 1 });
      await expect(title).toBeFocused();
      await expect(title).toHaveAccessibleName(label);
      await expect(page.getByRole("banner")).toHaveText("Debrailler");
      await expect(
        page.getByRole("contentinfo").getByRole("link", { name: "Debrailler home" }),
      ).toHaveAttribute("href", "../");
      await page.evaluate(() => globalThis.document.fonts.ready);
      await checkAccessibility(page);
      expect(
        await page.evaluate(() => globalThis.document.documentElement.scrollWidth),
      ).toBeLessThanOrEqual(page.viewportSize().width);
    }
    await page.getByRole("link", { name: "Privacy Policy" }).click();
    await expect(page).toHaveURL(root + "privacy/");
    await page.getByRole("main").getByRole("link").click();
    await expect(page).toHaveURL(root + "support/#contact");
    await expect(page.locator("#contact")).toBeFocused();
    await page.keyboard.press("Tab");
    const email = page.locator("#support-email").getByRole("link");
    await expect(email).toBeFocused();
    await expect(email).toBeVisible();
    await expect(email).toHaveAccessibleName(/^[^\s@]+@[^\s@]+\.[^\s@]+$/);
    await expect(email).toHaveAttribute("href", "mailto:" + (await email.innerText()));
    await expect(email).not.toHaveAttribute("target", "_blank");
    await page
      .getByRole("contentinfo")
      .getByRole("link", { name: "Debrailler home" })
      .press("Enter");
    await expect(page).toHaveURL(root);
    await page.waitForLoadState();
    // The return trip to the homepage can start lazy image requests after load.
    await page.unrouteAll({ behavior: "wait" });
    expect(unexpected).toEqual([]);
  });
}
