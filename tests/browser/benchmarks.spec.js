import { test, expect } from "@playwright/test";

// Each pair shares a denominator. The two counts correspond to the 2% and 5% cutoffs.
const benchmarks = [
  {
    label: "Documents · Angelina · cells",
    total: 50,
    rows: [
      { reader: "Debrailler v4", size: "7.83M", counts: [30, 38] },
      { reader: "brailletools", size: "5.22M", counts: [20, 30] },
    ],
  },
  {
    label: "Signs · NSCR full photos · cells",
    total: 112,
    rows: [
      { reader: "Debrailler v4", size: "25.62M", counts: [65, 67] },
      { reader: "DotNeuralNet YOLOv8m", size: "25.91M", counts: [18, 18] },
    ],
  },
  {
    label: "Signs · NSCR English crops · text",
    total: 29,
    rows: [
      { reader: "Debrailler v4", size: "16.74M", counts: [27, 27] },
      { reader: "BrailleQwen-2B", size: "2.21B", counts: [29, 29] },
    ],
  },
  {
    label: "BrailleBench Grade 1 · English text",
    total: 215,
    rows: [
      { reader: "Debrailler v4", size: "25.62M", counts: [123, 128] },
      { reader: "BrailleQwen-2B", size: "2.21B", counts: [190, 194] },
    ],
  },
];

function parameters(size) {
  const multiplier = size.endsWith("B") ? 1e9 : 1e6;
  return Math.round(Number.parseFloat(size) * multiplier);
}

function higherRate(count, total, otherCount, otherTotal) {
  return count * otherTotal > otherCount * total;
}

test("pairs compare exact fractions and normalize millions and billions", () => {
  expect(parameters("1.00B")).toBe(parameters("1000M"));
  expect(higherRate(1, 2, 2, 4)).toBe(false);
  expect(higherRate(2, 4, 1, 2)).toBe(false);
});

test("the table preserves reader sizes, raw counts and separate cutoff winners", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  const table = page.locator("table.scores");
  await expect(table.locator('th[scope="col"]')).toHaveText([
    "Benchmark",
    "Reader · parameters",
    "Reads under 2% ↑",
    "Reads under 5% ↑",
  ]);
  await expect(table.locator("#reader")).toHaveAttribute(
    "aria-label",
    "Reader · parameters. Bold indicates fewer parameters in this pair.",
  );
  await expect(table.locator("caption")).toHaveText(
    "Blank or failed reads miss both cutoffs. For the 29 NSCR English samples, both readers got the same crops because BrailleQwen is designed to read cropped Braille, not locate it in a scene. See the benchmark notes for dataset overlap and how we scored each test.",
  );
  await expect(table.locator("tbody")).toHaveCount(benchmarks.length);
  await expect(table.locator(".smaller")).toHaveCount(4);
  await expect(table.locator("td strong, td b, th .check, th.higher, th.other-higher")).toHaveCount(
    0,
  );
  for (const [index, { label, total, rows }] of benchmarks.entries()) {
    const group = table.locator("tbody").nth(index);
    await expect(group.locator('th[scope="rowgroup"]')).toHaveText(label);
    await expect(group.locator("tr")).toHaveCount(2);
    for (const [position, { reader, size, counts }] of rows.entries()) {
      const other = rows[1 - position];
      const row = group.locator("tr").nth(position);
      const heading = row.locator('th[scope="row"]');
      await expect(heading).toHaveText(`${reader} · ${size}`);
      const smaller = parameters(size) < parameters(other.size);
      await expect(heading.locator("strong.smaller")).toHaveText(smaller ? [size] : []);
      await expect(row.locator("td")).toHaveCount(2);

      for (const [column, count] of counts.entries()) {
        const cell = row.locator("td").nth(column);
        const percentage = count === total ? "100" : ((100 * count) / total).toFixed(1);
        const wins = higherRate(count, total, other.counts[column], total);
        const check = wins && reader.startsWith("Debrailler");
        const bold = wins && !check;
        await expect(cell.locator(".count")).toHaveText(`(${count}/${total})`);
        const prefix = bold ? "Higher rate in this pair. " : "";
        await expect(cell.locator(".rate")).toHaveText(`${prefix}${percentage}%`);
        const classes = await cell.evaluate((node) => [...node.classList]);
        expect(classes.includes("higher")).toBe(check);
        expect(classes.includes("other-higher")).toBe(bold);
        await expect(cell.locator(".check")).toHaveCount(Number(check));
        await expect(cell.locator('[aria-label="Higher rate in this pair"]')).toHaveCount(
          Number(check),
        );
        await expect(cell.locator(".sr")).toHaveText(bold ? ["Higher rate in this pair."] : []);
      }
    }
  }
});
