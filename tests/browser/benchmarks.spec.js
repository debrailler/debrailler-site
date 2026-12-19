import { test, expect } from "@playwright/test";

// Each pair shares exact character and input denominators.
const benchmarks = [
  {
    title: "Documents · Angelina",
    meta: "50 unrectified photos · 6-dot cells",
    pill: "Seen by brailletools",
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
    meta: "112 full scenes · 6-dot cells",
    pill: "DotNeuralNet overlap",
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
    meta: "36 full scenes · English text",
    pill: "Shared Stage-1 crops",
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
  await expect(table.locator('th[scope="col"]')).toHaveCount(4);
  await expect(table.locator("#reader")).toHaveAttribute(
    "aria-label",
    "Reader, size and scope. Bold parameter counts indicate fewer parameters in this pair.",
  );
  await expect(table.locator("caption")).toContainText("36 full-scene NSCR English signs");
  await expect(table.locator("caption")).toContainText("BrailleBench Grade 1");
  await expect(table.locator("tbody")).toHaveCount(benchmarks.length);
  await expect(table.locator("tr.ours")).toHaveCount(benchmarks.length);
  await expect(table.locator(".smaller")).toHaveCount(benchmarks.length);
  await expect(
    table.locator("td strong, td b, th .check, th .dash, th.higher, th.tied"),
  ).toHaveCount(0);

  for (const [index, { title, meta, pill, total, chars, unit, rows }] of benchmarks.entries()) {
    const group = table.locator("tbody").nth(index);
    const groupHeader = group.locator('th[scope="rowgroup"]');
    await expect(groupHeader.locator(".bench-title")).toHaveText(title);
    await expect(groupHeader.locator(".bench-meta")).toHaveText(meta);
    await expect(groupHeader.locator(".bench-pill")).toHaveText(pill);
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
      await expect(row.locator("td")).toHaveCount(2);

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

test("the single-page ChatGPT callout stays inside comparison with verified rows and footnote", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  const callout = page.locator("#comparison aside#chatgpt-example");
  await expect(callout.locator("#chatgpt-title")).toHaveText("Why not just ask ChatGPT?");
  await expect(callout.locator(".callout-intro")).toContainText("hand-embossed English page");

  const mini = callout.locator("table.mini-scores");
  await expect(mini.locator('th[scope="col"]')).toHaveCount(4);
  await expect(mini.locator("tbody tr")).toHaveCount(3);
  await expect(mini.locator("tbody tr.ours")).toHaveCount(1);

  const row0 = mini.locator("tbody tr").nth(0);
  await expect(row0.locator(".reader-name")).toHaveText("Debrailler v4 (ours)");
  await expect(row0.locator(".reader-spec")).toContainText("unrectified");
  await expect(row0.locator("td").nth(0).locator(".rate")).toHaveText("99.5%");
  await expect(row0.locator("td").nth(1)).toHaveClass(/higher/);
  await expect(row0.locator("td").nth(1).locator(".rate")).toHaveText("0.6 s");
  await expect(row0.locator("td").nth(1).locator(".check")).toHaveCount(1);

  const row1 = mini.locator("tbody tr").nth(1);
  await expect(row1.locator(".reader-name")).toHaveText("ChatGPT (GPT-6.2 xhigh)");
  await expect(row1.locator("td").nth(0)).toHaveClass(/higher/);
  await expect(row1.locator("td").nth(0).locator(".rate")).toHaveText("99.8%");
  await expect(row1.locator("td").nth(0).locator(".check")).toHaveCount(1);
  await expect(row1.locator("td").nth(1).locator(".rate")).toHaveText("7m 29s");

  const row2 = mini.locator("tbody tr").nth(2);
  await expect(row2.locator("td").nth(0).locator(".rate")).toHaveText("80.3%");
  await expect(row2.locator("td").nth(1).locator(".rate")).toHaveText("13m 44s");

  await expect(callout.locator("p.callout-note")).toHaveCount(2);
  await expect(callout.locator("p.callout-footnote")).toContainText(
    "*GPT-6.2 with Python tools made zero dot-reading errors",
  );
});
