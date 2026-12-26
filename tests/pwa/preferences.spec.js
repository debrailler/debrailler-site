import { expect, test } from "@playwright/test";
import { fixtures, preview, scan } from "./preview.js";

test("settings persist through a cold start and offline copying keeps controls in place", async () => {
  const app = await preview({ mobile: true });
  try {
    const page = await app.open();
    await page.locator("#preferences").press("Enter");
    const settings = page.locator("#settings");
    await expect(settings).toBeVisible();
    await page.locator("#default-reader").selectOption("signs");
    await page.locator("#default-code").selectOption("englishUncontracted");
    await page.locator('#themes [value="dark"]').locator("..").click();
    await page.locator("#reduce").press("Space");
    await page.locator('[data-pack="signs"] button').click();
    await expect(page.locator("#signs-state")).toContainText(/ready offline/i);
    await page.keyboard.press("Escape");
    await expect(settings).toBeHidden();
    await expect(page.locator("#preferences")).toBeFocused();
    expect(app.downloads).not.toContain("printed.onnx");
    const count = app.downloads.length;

    const offline = await app.open(true);
    await expect(offline.locator('input[value="signs"]')).toBeChecked();
    await expect(offline.locator("#readiness")).toContainText("ready offline");
    await expect(offline.locator("html")).toHaveAttribute("data-theme", "dark");
    await expect(offline.locator("html")).toHaveClass(/reduce-motion/);
    await offline.locator("#preferences").click();
    await expect(offline.locator("#reduce")).toBeChecked();
    await expect(offline.locator("#default-reader")).toHaveValue("signs");
    await expect(offline.locator("#default-code")).toHaveValue("englishUncontracted");
    await offline.goBack();
    await expect(offline.locator("#settings")).toBeHidden();
    await expect(offline.locator("#preferences")).toBeFocused();

    const reading = await scan(offline, "signs");
    expect(reading.text.toLowerCase()).toBe("mate");
    expect(reading.cells).toBe("⠍⠁⠞⠑");
    // Keep the developer's OS clipboard intact. The image, model, decoder,
    // translated result and both button handlers are real.
    await offline.evaluate(() => {
      globalThis.copies = [];
      Object.defineProperty(navigator, "clipboard", {
        value: { writeText: async (text) => globalThis.copies.push(text) },
      });
    });
    const text = offline.locator('[data-copy="text"]');
    const cells = offline.locator('[data-copy="cells"]');
    const position = () => offline.locator("#again").evaluate((button) => button.offsetTop);
    const y = await position();
    await text.click();
    await expect(text).toHaveAttribute("data-copied", "true");
    await expect(cells).not.toHaveAttribute("data-copied", "true");
    await cells.click();
    await expect(cells).toHaveAttribute("data-copied", "true");
    await expect(text).toHaveAttribute("data-copied", "true");
    expect(await position()).toBe(y);
    expect(await offline.evaluate(() => globalThis.copies)).toEqual([reading.text, reading.cells]);
    await expect(text).not.toHaveAttribute("data-copied", "true", { timeout: 3000 });
    await expect(cells).not.toHaveAttribute("data-copied", "true", { timeout: 3000 });
    expect(await position()).toBe(y);
    await offline.locator("#preferences").click();
    await expect(offline.locator("#storage-lock")).toBeVisible();
    await offline.locator("#back").click();
    await expect(offline.locator("#cells")).toHaveText(reading.cells);
    await offline.locator(".brand").click();
    await expect(offline.locator("#home-offline")).toBeVisible();
    await expect(offline.locator("#leave")).toBeHidden();
    await offline.locator("#stay").click();
    await expect(offline.locator(".brand")).toBeFocused();
    await expect(offline.locator("#text")).toHaveText(reading.text);
    const saved = await offline.evaluate(() => JSON.stringify(globalThis.localStorage));
    expect(saved).not.toContain(reading.text);
    expect(saved).not.toContain(reading.cells);
    const opened = offline.context().waitForEvent("page");
    await offline.locator("footer a").press("Enter");
    const licenses = await opened;
    await expect(licenses.getByRole("heading", { level: 1 })).toContainText("licenses");
    await expect(licenses.locator("html")).toHaveAttribute("data-theme", "dark");
    expect(await licenses.evaluate(() => globalThis.opener)).toBeNull();
    await licenses.close();
    await expect(offline.locator("#text")).toHaveText(reading.text);
    await offline.locator("#edit").click();
    await offline.locator("#return").press("Enter");
    await expect(offline.locator("#cells")).toHaveText(reading.cells);
    await offline.locator("#again").click();
    await expect(offline.locator("#readiness")).toContainText("Signs reader ready offline");
    expect(app.downloads).toHaveLength(count);
  } finally {
    await app.close();
  }
});

test("offline suggestions respect the saved code and reuse all cells without another scan", async () => {
  const app = await preview({ viewport: { width: 1024, height: 720 } });
  try {
    const online = await app.open();
    await online.locator("#preferences").click();
    await expect(online.locator("#default-code")).toHaveValue("englishUncontracted");
    await online.locator("#default-code").selectOption("german");
    await expect(online.locator("#default-side")).toHaveValue("single");
    await online.locator("#default-side").selectOption("double");
    for (const reader of ["document", "signs"]) {
      await online.locator('[data-pack="' + reader + '"] button').click();
      await expect(online.locator("#" + reader + "-state")).toContainText(/ready offline/i);
    }
    const count = app.downloads.length;
    const page = await app.open(true);
    await page.locator("#preferences").click();
    await expect(page.locator("#default-side")).toHaveValue("double");
    await expect(page.locator("#default-code")).toHaveValue("german");
    await page.keyboard.press("Escape");
    await page.evaluate(() => {
      const post = globalThis.Worker.prototype.postMessage;
      globalThis.sent = [];
      globalThis.Worker.prototype.postMessage = function (data, ...args) {
        if (data?.reader) globalThis.sent.push([data.reader, data.side]);
        return post.call(this, data, ...args);
      };
    });
    const picker = page.waitForEvent("filechooser");
    await page.locator("#import").click();
    await (await picker).setFiles(fixtures.document);
    await expect(page.locator("#code")).toBeVisible();
    await expect(page.locator("#code")).toHaveValue("german");
    await expect(page.locator("#page-side")).toHaveValue("double");
    await page.locator("#open-guide").press("Enter");
    await expect(page.locator("#guide")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.locator("#open-guide")).toBeFocused();
    await expect(page.locator("#page-side")).toHaveValue("double");
    await page.locator("#scan").click();
    await expect(page.locator("#result")).toBeVisible({ timeout: 240_000 });
    const code = page.locator("#code");
    const suggestion = page.getByRole("button", { name: "Switch to Russian" });
    await expect(suggestion).toBeVisible();
    await expect(code).toHaveValue("german");
    await expect(page.locator("#text")).toHaveAttribute("lang", "de");
    const original = await page.locator("#text").textContent();
    const cells = await page.locator("#cells").textContent();
    const matchesTable = (language) =>
      page.evaluate(async (language) => {
        const { translate } = await import("/app/reader.js");
        const raw = globalThis.document.getElementById("cells").textContent;
        return (
          globalThis.document.getElementById("text").textContent ===
          (await translate(raw, language))
        );
      }, language);
    expect(await matchesTable("german")).toBe(true);
    await suggestion.press("Enter");
    await expect(page.locator("#title")).toBeFocused();
    await expect(code).toHaveValue("russian");
    await expect(page.locator("#text")).toContainText("алфавит");
    expect(await matchesTable("russian")).toBe(true);
    await code.selectOption("englishUncontracted");
    await expect(page.locator("#text")).toHaveAttribute("lang", "en");
    expect(await matchesTable("englishUncontracted")).toBe(true);
    // Suggestion lookup follows translation in a separate worker. A key
    // press on a still-hidden button would go to the focused code picker.
    await expect(suggestion).toBeVisible();
    await page.locator("#dismiss-suggestion").press("Enter");
    await expect(page.locator("#title")).toBeFocused();
    await expect(suggestion).toBeHidden();
    await code.selectOption("german");
    await expect(page.locator("#text")).toHaveText(original);
    await page.locator("#open-guide").click();
    await page.locator("#close-guide").click();
    expect((await page.locator("#cells").textContent()) === cells).toBe(true);
    await expect(suggestion).toBeHidden();
    await page.locator("#again").click();
    await expect(code).toHaveValue("german");
    const sign = await scan(page, "signs", false, { code: "englishUncontracted" });
    expect(sign.text.toLowerCase()).toBe("mate");
    expect(sign.cells).toBe("⠍⠁⠞⠑");
    await expect(page.locator("#suggestion")).toBeHidden();
    // Native Swift/Liblouis translations of one mixed two-line transcript.
    // Both lines must use the one selected table, regardless of word evidence.
    const mixed = await page.evaluate(async () => {
      const { translateResult, suggestCode } = await import("/app/reader.js");
      const cells = "⠓⠑⠇⠇⠕ ⠺⠕⠗⠇⠙\n⠏⠗⠊⠺⠑⠞ ⠍⠊⠗";
      const english = await translateResult(cells, "englishUncontracted");
      const russian = await translateResult(cells, "russian");
      return [english.text, russian.text, await suggestCode(cells, "englishUncontracted")];
    });
    expect(mixed).toEqual(["hello world\npriwet mir", "хелло ворлд\nпривет мир", null]);
    expect(await page.evaluate(() => globalThis.sent)).toEqual([
      ["document", 2],
      ["signs", 0],
    ]);
    expect(app.downloads.length).toBe(count);
  } finally {
    await app.close();
  }
});

test("the full scan guide remains localized offline and usable by keyboard", async () => {
  const app = await preview({ viewport: { width: 960, height: 540 } });
  try {
    const online = await app.open();
    await online.locator("#prepare").click();
    await expect(online.locator("#readiness")).toContainText("ready offline");
    const count = app.downloads.length;
    const page = await app.open(true);
    const guide = page.locator("#guide");
    const open = page.locator("#open-guide");
    const settings = page.locator("#settings");
    const scroll = (dialog) => dialog.evaluate((el) => el.scrollTop);
    let english;
    for (const locale of ["en", "de", "ru", "zh"]) {
      await page.locator("#preferences").press("Enter");
      await page.locator("#language").selectOption(locale);
      await page.locator("#back").press("Home");
      await expect.poll(() => scroll(settings)).toBe(0);
      await page.keyboard.press("PageDown");
      await expect.poll(() => scroll(settings)).toBeGreaterThan(20);
      await page.keyboard.press("Escape");
      await expect(settings).toBeHidden();
      await open.press("Enter");
      await expect(guide).toBeVisible();
      await expect(page.locator("#close-guide")).toBeFocused();
      await expect(guide.locator("img")).toHaveJSProperty("naturalWidth", 600);
      const parts = await guide.locator("h2,h3,p,#guide-done").allTextContents();
      expect(parts.length).toBeGreaterThan(10);
      if (locale === "en") {
        english = parts;
        await expect(guide).toContainText("from the top edge");
      } else {
        expect(parts).toHaveLength(english.length);
        for (const [i, paragraph] of parts.entries()) {
          expect(paragraph.trim()).not.toBe("");
          expect(paragraph.trim()).not.toBe(english[i].trim());
        }
      }
      await page.keyboard.press("PageDown");
      await expect.poll(() => scroll(guide)).toBeGreaterThan(20);
      await page.locator("#guide-done").press("Enter");
      await expect(guide).toBeHidden();
      await expect(open).toBeFocused();
    }
    expect(app.downloads.length).toBe(count);
  } finally {
    await app.close();
  }
});
