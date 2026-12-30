import { expect, test } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { gpu, modelFiles, preview, readerStatus, scan } from "./preview.js";

async function build(directory) {
  const index = await readFile(
    "node_modules/" + directory + "/app/generated/offline/index.js",
    "utf8",
  );
  return JSON.parse(index.trim().slice("self.DEBRAILLER = ".length, -1));
}

test("a shell update reuses the installed models on a cold offline restart", async () => {
  test.skip(process.env.PWA_UPDATE !== "1", "Build a different shell with PWA_CANDIDATE=1 first.");
  const current = await build(".pwa-preview");
  const next = await build(".pwa-candidate");
  expect(next.release).not.toBe(current.release);
  if (next.manifest.version !== current.manifest.version) {
    for (const name of [
      ...new Set([...Object.values(current.manifest.readers).flat(), ...current.manifest.gpu]),
    ]) {
      expect(next.manifest.files[name].sha256).toBe(current.manifest.files[name].sha256);
    }
    expect(next.manifest.jspi).toHaveLength(3);
  }
  const app = await preview({ candidate: false });
  try {
    const page = await app.open();
    const models = [];
    for (const reader of ["document", "signs"]) {
      await page
        .locator('input[name=reader][value="' + reader + '"]')
        .locator("..")
        .click();
      await expect(page.locator("#readiness")).toHaveText(new RegExp(reader + " reader .*MB", "i"));
      await page.locator("#prepare").click();
      await expect(page.locator("#readiness")).toContainText("ready offline");
      models.push(...modelFiles(reader, await readerStatus(page, reader), true));
    }
    const count = app.downloads.length;
    expect(app.downloads.filter((name) => name.endsWith(".onnx")).sort()).toEqual(models.sort());
    // A previous Not set choice must survive the new Single-sided default.
    await page.locator("#preferences").click();
    await page.locator("#default-code").selectOption("german");
    await page.locator("#default-side").selectOption("double");
    await page.locator("#default-side").selectOption("unknown");
    await page.locator('#themes [value="dark"]').locator("..").click();
    await page.keyboard.press("Escape");
    await expect(page.locator("#settings")).toBeHidden();
    // Replace only this test's temporary HTTP server. Keep the same origin.
    await app.upgrade();
    await page.evaluate(async () => {
      const registration = await navigator.serviceWorker.ready;
      await registration.update();
    });
    await expect
      .poll(() => page.evaluate(async () => !!(await navigator.serviceWorker.ready).waiting))
      .toBe(true);
    await page.goto("/");
    const updatedCache = "debrailler:/app/:shell:" + next.release;
    await expect
      .poll(() =>
        page.evaluate(async () =>
          (await globalThis.caches.keys()).filter((name) =>
            name.startsWith("debrailler:/app/:shell:"),
          ),
        ),
      )
      .toEqual([updatedCache]);
    const offline = await app.open(true);
    await expect(offline.locator("#readiness")).toContainText("ready offline");
    await expect(offline.locator("html")).toHaveAttribute("data-theme", "dark");
    await offline.locator("#preferences").click();
    await expect(offline.locator("#default-code")).toHaveValue("german");
    await expect(offline.locator("#default-side")).toHaveValue("unknown");
    await offline.locator("#back").click();
    await offline.locator("#open-guide").click();
    await expect(offline.locator("#guide")).toBeVisible();
    await offline.keyboard.press("Escape");
    await expect(offline.locator("#open-guide")).toBeFocused();
    const missing = await offline.evaluate(
      async (files) => {
        const result = [];
        for (const path of files) {
          const response = await fetch(path, { cache: "no-store" });
          if (!response.ok) result.push(path);
        }
        return result;
      },
      Object.keys(next.shell).filter((key) => next.shell[key] !== current.shell[key]),
    );
    expect(missing).toEqual([]);
    for (const reader of ["signs", "document"]) {
      const output = await scan(offline, reader, reader === "document");
      if (reader === "signs") {
        expect(output.text.toLowerCase()).toBe("mate");
        expect(output.cells).toBe("⠍⠁⠞⠑");
      } else {
        expect(output.text.toLowerCase()).toContain("алфавит");
        expect(output.cells.split("\n")).toHaveLength(8);
      }
      await offline.locator("#again").click();
    }
    expect(app.downloads.length).toBe(count);
  } finally {
    await app.close();
  }
});

test("a hard reload waits for a second tab using the previous version", async () => {
  test.skip(process.env.PWA_UPDATE !== "1", "Run with an older preview and a new candidate.");
  const app = await preview({ candidate: false });
  try {
    const page = await app.open();
    await page.locator("#prepare").click();
    await expect(page.locator("#readiness")).toContainText("ready offline");
    const count = app.downloads.length;
    const previous = await page.context().newPage();
    await previous.goto(app.baseURL + "/app/");
    await expect(previous.locator("#readiness")).toContainText("ready offline");
    await app.upgrade();
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Page.enable");
    const nav = page.waitForNavigation({ waitUntil: "load" });
    await cdp.send("Page.reload", { ignoreCache: true });
    expect((await nav).fromServiceWorker()).toBe(false);
    await expect(page.locator("#readiness")).toContainText("other reader tabs", { timeout: 12000 });
    expect(await page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(false);
    await expect(page.locator("#prepare")).toBeHidden();
    await expect(page.locator("#scan")).toBeDisabled();
    await expect(previous.locator("#readiness")).toContainText("ready offline");
    await previous.close();
    await expect(page.locator("#readiness")).toContainText("ready offline", { timeout: 6000 });
    expect(await page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
    expect(app.downloads.length).toBe(count);
  } finally {
    await app.close();
  }
});

test("one installed Signs pack survives a real pack-version upgrade and a sibling GPU migration", async () => {
  test.skip(process.env.PWA_UPDATE !== "1", "Requires a legacy preview and staged candidate.");
  const previous = await build(".pwa-preview");
  const next = await build(".pwa-candidate");
  test.skip(next.manifest.version === previous.manifest.version, "Identical packs");
  const app = await preview({ candidate: false });
  try {
    const initial = await app.open();
    await initial.locator('input[name=reader][value="signs"]').locator("..").click();
    await expect(initial.locator("#readiness")).toContainText(/Signs reader .*MB/);
    await initial.locator("#prepare").click();
    await expect(initial.locator("#readiness")).toContainText("ready offline");
    const count = app.downloads.length;
    const before = await app.open(true);
    const expected = await scan(before, "signs");
    await before.locator("#again").click();
    await app.upgrade();
    await before.context().setOffline(false);
    await before.evaluate(async () => {
      await (await navigator.serviceWorker.ready).update();
    });
    await expect
      .poll(() => before.evaluate(async () => !!(await navigator.serviceWorker.ready).waiting))
      .toBe(true);
    await before.goto("/");
    await expect
      .poll(() => before.evaluate(() => globalThis.caches.keys()))
      .toContain("debrailler:/app/:shell:" + next.release);
    const after = await app.open(true);
    const current = await scan(after, "signs");
    expect([current.cells, current.text]).toEqual([expected.cells, expected.text]);
    expect(app.downloads).toHaveLength(count);
    await after.locator("#again").click();
    if (!gpu) return;
    const active = await readerStatus(after, "signs");
    expect(active.backend).toBe("webgpu");
    await app.upgrade();
    await after.context().setOffline(false);
    const other = await after.context().newPage();
    await other.goto(app.baseURL + "/app/");
    await other.locator("#preferences").click();
    const update = other.locator('[data-pack="signs"] [data-accelerate]');
    const plan = await other.evaluate(async () =>
      (await import("/app/reader.js")).getStatus("signs", { backend: "webgpu" }),
    );
    // A previous JSPI installation can need just one replacement FP16 file.
    const installed = new Set(app.downloads.map((key) => previous.manifest.files[key].sha256));
    const wanted = [...next.manifest.jspi, ...(plan.fp16 ? next.manifest.fp16.signs : [])];
    const added = wanted.filter((key) => !installed.has(next.manifest.files[key].sha256));
    if (!added.length) {
      expect(active).toMatchObject({ variant: "jspi", fp16: plan.fp16 });
      await expect(update).toHaveCount(0);
      return;
    }
    const bytes = added.reduce((sum, key) => sum + next.manifest.files[key].bytes, 0);
    await expect(update).toContainText(`Update acceleration (${Math.ceil(bytes / 1000000)} MB)`);
    await expect(other.locator("#signs-state")).toHaveText("Ready offline");
    await update.click();
    await expect
      .poll(() => readerStatus(other, "signs"))
      .toMatchObject({ variant: "jspi", fp16: plan.fp16 });
    await expect(update).toHaveCount(0);
    const kept = [...next.manifest.readers.signs, ...wanted].map(
      (key) => next.manifest.files[key].sha256,
    );
    const old = [...installed].filter((hash) => !kept.includes(hash));
    expect(
      await other.evaluate(async (hashes) => {
        const cache = await globalThis.caches.open("debrailler:/app/:assets");
        return (await cache.keys()).some((r) => hashes.includes(r.url.split("/").pop()));
      }, old),
    ).toBe(false);
    await expect(other.locator("#storage-error")).toBeEmpty();
    expect(app.downloads.slice(count)).toEqual(added);
    await other.close();
    app.runtime.clear();
    await after.context().setOffline(true);
    const migrated = await scan(after, "signs");
    expect([migrated.cells, migrated.text]).toEqual([expected.cells, expected.text]);
    expect([...app.runtime]).toContain("ort.jspi.min.mjs");
    expect([...app.runtime].some((name) => name.includes("asyncify"))).toBe(false);
    const offline = await app.open(true);
    expect((await scan(offline, "signs")).cells).toBe(expected.cells);
    expect(app.downloads.slice(count)).toEqual(added);
  } finally {
    await app.close();
  }
});
