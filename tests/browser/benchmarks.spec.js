import { test, expect } from "@playwright/test";

// Each pair shares exact character and input denominators.
const benchmarks = [
  {
    title: "Documents · Angelina",
    total: 50,
    chars: 15341,
    unit: "pages",
    rows: [
      {
        reader: "Debrailler v4 (ours)",
        ours: true,
        size: "7.83M",
        edits: 542,
        underTwo: 31,
      },
      {
        reader: "brailletools",
        ours: false,
        size: "5.22M",
        edits: 1226,
        underTwo: 20,
      },
    ],
  },
  {
    title: "Signs · NSCR full photos",
    total: 112,
    chars: 1107,
    unit: "scenes",
    rows: [
      {
        reader: "Debrailler v4 (ours)",
        ours: true,
        size: "25.62M",
        edits: 144,
        underTwo: 65,
      },
      {
        reader: "DotNeuralNet YOLOv8m",
        ours: false,
        size: "25.91M",
        edits: 434,
        underTwo: 18,
      },
    ],
  },
  {
    title: "Signs · NSCR English",
    total: 36,
    chars: 270,
    unit: "exact",
    rows: [
      {
        reader: "Debrailler v4 (ours)",
        ours: true,
        size: "25.62M",
        edits: 14,
        underTwo: 30,
      },
      {
        reader: "Stage 1 + BrailleQwen-2B",
        ours: false,
        size: "2.22B",
        edits: 11,
        underTwo: 30,
      },
    ],
  },
];

function parameters(size) {
  const multiplier = size.endsWith("B") ? 1e9 : 1e6;
  return Math.round(Number.parseFloat(size) * multiplier);
}

function higherRate(num, den, otherNum, otherDen) {
  return num * otherDen > otherNum * den;
}

function tiedRate(num, den, otherNum, otherDen) {
  return num * otherDen === otherNum * den;
}

test("pairs compare exact fractions and normalize millions and billions", () => {
  expect(parameters("1.00B")).toBe(parameters("1000M"));
  expect(higherRate(1, 2, 2, 4)).toBe(false);
  expect(tiedRate(1, 2, 2, 4)).toBe(true);
});

test("the table preserves reader highlights, exact fractions, checks, and tie dashes", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  const table = page.locator("table.scores");
  await expect(table.getByRole("columnheader")).toHaveCount(4);
  await expect(table.getByRole("columnheader", { name: /character accuracy/i })).toBeVisible();
  await expect(table.getByRole("columnheader", { name: /less than 2%/ })).toBeVisible();
  await expect(page.locator("#benchmark-notes a")).toHaveAttribute(
    "href",
    "https://github.com/debrailler/debrailler-research/blob/main/docs/COMPARISON.md",
  );
  await expect(table.locator("tbody")).toHaveCount(benchmarks.length);
  await expect(table.locator("tr.ours")).toHaveCount(benchmarks.length);
  await expect(table.locator(".smaller")).toHaveCount(benchmarks.length);
  await expect(
    table.locator("td strong, td b, th .check, th .dash, th.higher, th.tied"),
  ).toHaveCount(0);

  for (const [index, { title, total, chars, unit, rows }] of benchmarks.entries()) {
    const group = table.locator("tbody").nth(index);
    const groupHeader = group.locator('th[scope="rowgroup"]');
    await expect(groupHeader.locator(".bench-title")).toHaveText(title);
    await expect(groupHeader).toContainText(String(total));
    await expect(groupHeader.locator(".bench-pill")).toHaveText(/\S/);
    await expect(group.locator("tr")).toHaveCount(2);

    for (const [position, rowSpec] of rows.entries()) {
      const other = rows[1 - position];
      const row = group.locator("tr").nth(position);
      const rowClasses = await row.evaluate((node) => [...node.classList]);
      expect(rowClasses.includes("ours")).toBe(rowSpec.ours);

      const heading = row.locator('th[scope="row"]');
      await expect(heading.locator(".reader-name")).toHaveText(rowSpec.reader);
      const smaller = parameters(rowSpec.size) < parameters(other.size);
      await expect(heading.locator("strong.smaller")).toHaveText(smaller ? [rowSpec.size] : []);
      if (smaller) await expect(heading).toHaveAccessibleName(/fewer parameters/i);
      await expect(row.getByRole("cell")).toHaveCount(2);

      // Column 0: Char accuracy (100% - pooled CER)
      const accCell = row.locator("td").nth(0);
      const accWins = higherRate(chars - rowSpec.edits, chars, chars - other.edits, chars);
      const accTied = tiedRate(chars - rowSpec.edits, chars, chars - other.edits, chars);
      const accPct = ((100 * (chars - rowSpec.edits)) / chars).toFixed(1);
      const cerPct = ((100 * rowSpec.edits) / chars).toFixed(1);
      await expect(accCell.locator(".rate")).toHaveText(`${accPct}%`);
      await expect(accCell.locator(".count")).toHaveText(`${cerPct}% CER`);
      const accClasses = await accCell.evaluate((node) => [...node.classList]);
      expect(accClasses.includes("higher")).toBe(accWins);
      expect(accClasses.includes("tied")).toBe(accTied);
      await expect(accCell.locator(".check")).toHaveCount(Number(accWins));
      await expect(accCell.locator(".dash")).toHaveCount(Number(accTied));

      // Column 1: Reads <2% err
      const u2Cell = row.locator("td").nth(1);
      const u2Wins = higherRate(rowSpec.underTwo, total, other.underTwo, total);
      const u2Tied = tiedRate(rowSpec.underTwo, total, other.underTwo, total);
      const u2Pct = ((100 * rowSpec.underTwo) / total).toFixed(1);
      await expect(u2Cell.locator(".rate")).toHaveText(`${u2Pct}%`);
      await expect(u2Cell.locator(".count")).toHaveText(`${rowSpec.underTwo} / ${total} ${unit}`);
      const u2Classes = await u2Cell.evaluate((node) => [...node.classList]);
      expect(u2Classes.includes("higher")).toBe(u2Wins);
      expect(u2Classes.includes("tied")).toBe(u2Tied);
      await expect(u2Cell.locator(".check")).toHaveCount(Number(u2Wins));
      await expect(u2Cell.locator(".dash")).toHaveCount(Number(u2Tied));
    }
  }
});

test("the two-tab ChatGPT callout stays inside comparison with verified print-accuracy rows, failure cross, and switcher", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  const callout = page.locator("#comparison aside#chatgpt-example");
  const ruTab = callout.getByRole("tab", { name: /Russian/ });
  const enTab = callout.getByRole("tab", { name: /English/ });
  const ruPanel = callout.locator("#example-ru");
  const enPanel = callout.locator("#example-en");

  await expect(callout.getByRole("tab")).toHaveText([
    "English · clipped corner",
    "Russian · full page",
  ]);
  await expect(enTab).toHaveAttribute("aria-selected", "true");
  await expect(ruTab).toHaveAttribute("aria-selected", "false");
  await expect(enPanel).toBeVisible();
  await expect(ruPanel).toBeHidden();
  await expect(enPanel).toHaveAccessibleName("English · clipped corner");
  await expect(enPanel).toContainText("confirmed the suggested outline without moving any corners");

  // Check print accuracy against each page's edit counts, including the refused read.
  for (const [panel, total, edits] of [
    [enPanel, 624, [1, 1, 127]],
    [ruPanel, 800, [0, 0, null]],
  ]) {
    for (const [index, count] of edits.entries()) {
      const cell = panel.locator("tbody tr").nth(index).locator("td").first();
      if (count === null) {
        await expect(cell.locator(".rate")).toHaveText("0%");
      } else {
        const percent = ((100 * (total - count)) / total).toFixed(1);
        await expect(cell.locator(".rate")).toHaveText(percent + "%");
        await expect(cell.locator(".count")).toContainText(String(count) + " / " + total);
      }
    }
  }

  const enTable = enPanel.locator("table.mini-scores");
  await expect(enTable.locator("tbody tr")).toHaveCount(3);
  await expect(enTable.locator("tbody tr.ours")).toHaveCount(1);

  const enRow0 = enTable.locator("tbody tr").nth(0);
  await expect(enRow0.locator(".reader-name")).toHaveText("Debrailler v4 (ours)");
  await expect(enRow0.locator(".reader-spec")).toHaveText("7.83M · rectified");
  await expect(enRow0.locator("td").nth(1)).toHaveClass(/higher/);
  await expect(enRow0.locator("td").nth(1).locator(".rate")).toHaveText("< 1 s");
  await expect(enRow0.locator("td").nth(1).locator(".count")).toHaveText("13 tiles");
  await expect(enRow0.locator(".runs-title")).toHaveText("Offline in browser");
  await expect(enRow0.locator("td").nth(1).locator(".check")).toHaveCount(1);

  const enRow1 = enTable.locator("tbody tr").nth(1);
  for (const row of [enRow0, enRow1]) {
    const accuracy = row.locator("td").first();
    await expect(accuracy).toHaveClass(/tied/);
    await expect(accuracy.locator(".dash")).toHaveAccessibleName("Tied accuracy in this example");
  }
  await expect(enRow1.locator("td").nth(1).locator(".rate")).toHaveText("> 7 min");

  const enRow2 = enTable.locator("tbody tr").nth(2);
  await expect(enRow2.locator("td").nth(1).locator(".rate")).toHaveText("> 13 min");

  await ruTab.click();
  await expect(ruTab).toHaveAttribute("aria-selected", "true");
  await expect(enTab).toHaveAttribute("aria-selected", "false");
  await expect(ruPanel).toBeVisible();
  await expect(enPanel).toBeHidden();

  // Russian full page with the suggested corners accepted before Translate.
  const ruTable = ruPanel.locator("table.mini-scores");
  await expect(ruTable.locator('th[scope="col"]')).toHaveCount(4);
  await expect(ruTable.locator("tbody tr")).toHaveCount(3);
  await expect(ruTable.locator("tbody tr.ours")).toHaveCount(1);

  const ruRow0 = ruTable.locator("tbody tr").nth(0);
  await expect(ruRow0.locator(".reader-name")).toHaveText("Debrailler v4 (ours)");
  await expect(ruRow0.locator(".reader-spec")).toContainText("auto-rectified");
  await expect(ruRow0.locator("td").nth(0)).toHaveClass(/tied/);
  await expect(ruRow0.locator("td").nth(0).locator(".dash")).toHaveCount(1);
  await expect(ruRow0.locator("td").nth(1)).toHaveClass(/higher/);
  await expect(ruRow0.locator("td").nth(1).locator(".rate")).toHaveText("< 1 s");
  await expect(ruRow0.locator("td").nth(1).locator(".count")).toHaveText("15 tiles");
  await expect(ruRow0.locator(".runs-title")).toHaveText("Offline in browser");
  await expect(ruRow0.locator("td").nth(1).locator(".check")).toHaveCount(1);

  const ruRow1 = ruTable.locator("tbody tr").nth(1);
  await expect(ruRow1.locator("td").nth(0)).toHaveClass(/tied/);
  await expect(ruRow1.locator("td").nth(0).locator(".dash")).toHaveCount(1);
  await expect(ruRow1.locator("td").nth(1).locator(".rate")).toHaveText("> 4 min");

  const ruRow2 = ruTable.locator("tbody tr").nth(2);
  await expect(ruRow2.locator("td").nth(0)).toHaveClass(/fail/);
  await expect(ruRow2.locator("td").nth(0).locator(".cross")).toHaveAccessibleName(/failed/i);
  await expect(ruRow2.locator("td").nth(1).locator(".rate")).toHaveText("> 2 min");

  const methods = callout.locator('a[href$="/CHATGPT_COMPARISON.md"]');
  await expect(methods).toHaveAccessibleName(/\S/);
  await expect(methods).toHaveAttribute(
    "href",
    "https://github.com/debrailler/debrailler-research/blob/main/docs/CHATGPT_COMPARISON.md",
  );
  await expect(methods).toBeVisible();
  await ruTab.press("ArrowLeft");
  await expect(enTab).toHaveAttribute("aria-selected", "true");
  await expect(methods).toBeVisible();
  await page.keyboard.press("Tab");
  await expect(enPanel).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(methods).toBeFocused();

  // Switching tabs keeps both the table top position and callout height completely stable
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await enTab.press("End");
    await expect(ruTab).toBeFocused();
    await expect(ruPanel).toBeVisible();
    await expect(ruTab).toHaveAttribute("tabindex", "0");
    await expect(enTab).toHaveAttribute("tabindex", "-1");
    const ruTableBox = await ruTable.boundingBox();
    const ruCalloutBox = await callout.boundingBox();
    await ruTab.press("Home");
    await expect(enTab).toBeFocused();
    await expect(enPanel).toBeVisible();
    await expect(enTab).toHaveAttribute("tabindex", "0");
    await expect(ruTab).toHaveAttribute("tabindex", "-1");
    const enTableBox = await enTable.boundingBox();
    const enCalloutBox = await callout.boundingBox();
    expect(Math.abs(enTableBox.y - ruTableBox.y)).toBeLessThan(1);
    expect(Math.abs(enCalloutBox.height - ruCalloutBox.height)).toBeLessThan(1);
    await enTab.press("ArrowRight");
    await expect(ruTab).toBeFocused();
    await ruTab.press("ArrowRight");
    await expect(enTab).toBeFocused();
  }
});

test("both ChatGPT comparison examples remain visible without JavaScript", async ({
  browser,
  baseURL,
}) => {
  const page = await browser.newPage({ javaScriptEnabled: false });
  await page.goto(baseURL);
  await expect(page.locator("#chatgpt-example .callout-controls")).toBeHidden();
  await expect(page.locator("#chatgpt-example .callout-panel").first()).toHaveId("example-en");
  await expect(page.locator("#example-en")).toBeVisible();
  await expect(page.locator("#example-ru")).toBeVisible();
  await page.close();
});
