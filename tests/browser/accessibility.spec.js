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

test("private drafts work at the root and under a project path without external requests", async ({
  page,
  baseURL,
}) => {
  await page.goto("/");
  await expect(page.locator('a[href*="privacy/"], a[href*="support/"]')).toHaveCount(0);

  for (const prefix of ["", "debrailler-site/"]) {
    const root = baseURL + prefix;
    const unexpected = [];
    // Serve the same static directory under either URL without changing the browser's base.
    await page.route("**/*", (route) => {
      const url = route.request().url();
      if (url.startsWith(root)) return route.continue({ url: baseURL + url.slice(root.length) });
      unexpected.push(url);
      return route.abort();
    });
    await page.setViewportSize({ width: prefix ? 320 : 1280, height: 800 });
    for (const name of ["privacy", "support"]) {
      const response = await page.goto(root + name + "/");
      expect(response.ok()).toBe(true);
      await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
      await expect(page.locator("script, form, a[href^='mailto:']")).toHaveCount(0);
      await page.keyboard.press("Tab");
      await page.keyboard.press("Enter");
      const title = page.getByRole("heading", { level: 1 });
      await expect(title).toBeFocused();
      await expect(title).toHaveAccessibleName(new RegExp(name, "i"));
      await page.evaluate(() => globalThis.document.fonts.ready);
      await checkAccessibility(page);
      expect(
        await page.evaluate(() => globalThis.document.documentElement.scrollWidth),
      ).toBeLessThanOrEqual(page.viewportSize().width);
    }
    await page.getByRole("link", { name: "Privacy" }).click();
    await expect(page).toHaveURL(root + "privacy/");
    await page.getByRole("main").getByRole("link").click();
    await expect(page).toHaveURL(root + "support/#contact");
    await expect(page.locator("#support-email")).toBeVisible();
    expect(unexpected).toEqual([]);
    await page.unroute("**/*");
  }
});
