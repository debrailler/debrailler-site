import { AxeBuilder } from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { fileURLToPath } from "node:url";

const photo = fileURLToPath(new URL("../../site/assets/images/field-page.webp", import.meta.url));

// This test module is only intercepted in Playwright. No result or test hook
// is supplied by the production UI. Real model tests run in the PWA suite.
const reader = `
  export const languages = [
    {id:"englishUncontracted",label:"English (uncontracted)",lang:"en"},
    {id:"russian",label:"Russian",lang:"ru"}
  ];
  const packs = new Set();
  window.scans = [];
  window.events = [];
  export async function getStatus(mode) {
    if(window.holdStatus) await new Promise(resolve=>window.resumeStatus=resolve);
    return {ready:packs.has(mode),removable:packs.has(mode),bytes:9000000,cachedBytes:packs.size?1000000:0,backend:window.packBackend};
  }
  export async function prepare(mode,{signal,onProgress}) {
    window.events.push("prepare");
    onProgress({phase:"download",loaded:1,total:2});
    signal.throwIfAborted();
    if (window.noSpace) throw new DOMException("quota","QuotaExceededError");
    packs.add(mode);
  }
  export async function clear(mode) {packs.delete(mode)}
  export async function dispose() {}
  export async function recognize(mode,file,options) {
    window.events.push("scan");
    const {signal,onProgress,language,rotation,corners}=options;
    window.scans.push({mode,rotation,corners,language,bytes:file.size,side:options.side});
    if (!packs.has(mode)) throw new Error("Missing reader");
    if(window.scanBackend) onProgress({phase:"load",backend:"webgpu"});
    onProgress({phase:"inference",loaded:3,total:4,backend:window.scanBackend});
    if (window.wait) await new Promise((resolve,reject) => signal.addEventListener("abort",()=>reject(signal.reason)));
    if(window.empty)return {cells:"⠀"};
    const cells="⠁⠃";
    return {cells,...await translateResult(cells,language)};
  }
  export async function translateResult(cells,language) {
    if(window.holdTranslation) await new Promise(resolve=>window.resumeTranslation=resolve);
    return {text:language==="russian"?"аб":"ab",language};
  }
  export async function suggestCode(cells,language) {
    if(window.holdSuggestion) await new Promise(resolve=>window.resumeSuggestion=resolve);
    if(window.suggestionError) throw new Error("No suggestion available");
    return language!=="russian"?"russian":null;
  }
`;

async function open(page) {
  await page.route("**/app/reader.js", (route) =>
    route.fulfill({ contentType: "text/javascript", body: reader }),
  );
  await page.goto("/app/");
  await expect(page.getByRole("button", { name: "Download", exact: true })).toBeVisible();
  await page.evaluate(() => globalThis.document.fonts.ready);
}

async function check(page) {
  expect(
    await page.evaluate(() => globalThis.document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(page.viewportSize().width);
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

async function importPhoto(page) {
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Import photo" }).press("Enter");
  await (await chooser).setFiles(photo);
  await expect(page.getByRole("heading", { name: "Check your photo" })).toBeFocused();
}

for (const width of [320, 1280]) {
  test("reader, review, results and keyboard controls at " + width, async ({ page }) => {
    await page.setViewportSize({ width, height: 820 });
    const requests = [];
    page.on("request", (request) => requests.push([request.method(), request.url()]));
    await open(page);
    await check(page);
    await page.keyboard.press("Tab");
    await page.keyboard.press("Enter");
    await expect(page.getByRole("heading", { name: "Read Braille" })).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(page.getByRole("radio", { name: "Document" })).toBeFocused();
    await page.keyboard.press("ArrowRight");
    await expect(page.getByRole("radio", { name: "Signs" })).toBeChecked();
    await page.keyboard.press("ArrowLeft");
    const origin = new URL(page.url()).origin;
    const through = requests.length;
    await importPhoto(page);
    expect(await page.evaluate(() => globalThis.events)).toEqual([]);
    expect(
      await page.locator("#preview").evaluate((preview) => Math.max(preview.width, preview.height)),
    ).toBeLessThanOrEqual(960);
    await page.locator("#code").selectOption("englishUncontracted");
    await page.getByRole("button", { name: "Rotate" }).press("Enter");
    await page.getByRole("button", { name: "Adjust corners" }).press("Space");
    const topLeft = page.getByRole("button", { name: "Top left corner" });
    await expect(topLeft).toBeFocused();
    await page.locator("#reset-corners").press("Enter");
    await topLeft.press("Shift+ArrowRight");
    await page.locator("#precision summary").press("Space");
    await page.getByRole("button", { name: "Move down" }).click();
    await check(page);
    await page.getByRole("button", { name: "Done" }).press("Enter");
    await page.getByRole("button", { name: "Download & translate" }).press("Enter");
    await expect(page.getByRole("heading", { name: "Translation" })).toBeFocused();
    expect(await page.evaluate(() => globalThis.events)).toEqual(["prepare", "scan"]);
    expect(await page.evaluate(() => globalThis.scans)).toMatchObject([
      {
        mode: "document",
        language: "englishUncontracted",
        rotation: 90,
        side: "single",
        corners: [
          { x: 0.05, y: 0.01 },
          { x: 1, y: 0 },
          { x: 1, y: 1 },
          { x: 0, y: 1 },
        ],
      },
    ]);
    await expect(page.locator("#text")).toHaveText("ab");
    await page.getByRole("button", { name: "Switch to Russian" }).press("Enter");
    await expect(page.locator("#text")).toHaveText("аб");
    await expect(page.locator("#text")).toHaveAttribute("lang", "ru");
    await expect(page.getByRole("combobox", { name: "Braille code" })).toHaveValue("russian");
    expect(await page.evaluate(() => globalThis.scans.length)).toBe(1);
    await page.locator("#raw summary").press("Space");
    await expect(page.locator("#cells")).toHaveText("⠁⠃");
    await check(page);
    await page.getByRole("button", { name: "New scan" }).press("Enter");
    await expect(page.locator("#readiness")).toHaveText("Document reader ready offline");
    await expect(page.locator("#text")).toBeEmpty();
    await expect(page.locator("#cells")).toBeEmpty();
    await expect(page.locator("#preview")).toHaveAttribute("width", "1");
    expect(
      requests
        .slice(through)
        .filter(
          ([method, url]) =>
            !(
              method === "GET" &&
              [origin + "/app/geometry/worker.js", origin + "/app/geometry/detector.js"].includes(
                url,
              )
            ) &&
            !url.startsWith("blob:") &&
            !url.includes("/assets/fonts/"),
        ),
    ).toEqual([]);
  });
}

test("capture and import use distinct native pickers, failed photos are retryable", async ({
  page,
}) => {
  await page.addInitScript(() => Object.defineProperty(navigator, "maxTouchPoints", { value: 5 }));
  await open(page);
  await expect(page.locator("#camera")).toHaveAttribute("accept", "image/*");
  await expect(page.locator("#camera")).toHaveAttribute("capture", "environment");
  await expect(page.locator("#file")).not.toHaveAttribute("capture");
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Take photo" }).click();
  const camera = await chooser;
  expect(await camera.element().getAttribute("id")).toBe("camera");
  await camera.setFiles({
    name: "broken.png",
    mimeType: "image/png",
    buffer: Buffer.from("broken"),
  });
  await expect(page.getByRole("alert")).toContainText("Couldn’t open");
  await page.getByRole("radio", { name: "Signs" }).check();
  await importPhoto(page);
  await expect(page.getByRole("button", { name: "Adjust corners" })).toBeHidden();
  await page.evaluate(() => {
    globalThis.empty = true;
  });
  await page.locator("#scan").click();
  await expect(page.getByRole("alert")).toContainText("No Braille");
  await page.evaluate(() => {
    globalThis.empty = false;
  });
  await page.getByRole("button", { name: "Translate sign" }).click();
  await expect(page.locator("#text")).toHaveText("ab");
  expect(await page.evaluate(() => globalThis.scans[1])).toMatchObject({
    mode: "signs",
    rotation: 0,
    corners: null,
  });
});

test("home leaves directly when idle and protects a photo, crop draft and result", async ({
  page,
}) => {
  await page.goto("/");
  await open(page);
  const home = page.locator(".brand");
  await home.press("Enter");
  await expect(page).toHaveURL("/");
  await page.locator("a.open-app").first().click();
  await expect(page.locator("#prepare")).toBeVisible();
  await importPhoto(page);
  await page.locator("#adjust").click();
  const handle = page.getByRole("button", { name: "Top left corner" });
  await handle.press("ArrowRight");
  const position = await handle.getAttribute("style");
  await home.press("Enter");
  await expect(page.locator("#stay")).toBeFocused();
  await expect(page.locator("#home")).toHaveAccessibleDescription(/photo and translation/);
  await check(page);
  await page.keyboard.press("Escape");
  await expect(home).toBeFocused();
  await expect(page.locator("#corners")).toBeVisible();
  await expect(handle).toHaveAttribute("style", position);
  await page.locator("#done").click();
  await page.locator("#page-side").selectOption("double");
  await page.locator("#mode label").last().click();
  await page.locator("#code").selectOption("russian");
  await page.locator("#scan").click();
  await expect(page.locator("#text")).toHaveText("аб");

  // Online can still mean that the origin is unreachable.
  await page.route("/", (route) => route.abort(), { times: 1 });
  await home.click();
  await page.locator("#leave").click();
  await expect(page.locator("#home-offline")).toBeVisible();
  await page.locator("#stay").click();
  await expect(home).toBeFocused();
  await expect(page.locator("#text")).toHaveText("аб");
  expect(await page.evaluate(() => globalThis.scans.length)).toBe(1);

  await home.click();
  await page.locator("#leave").click();
  await expect(page).toHaveURL("/");
  await page.goBack();
  await expect(page.locator("#capture")).toBeVisible();
  // Chrome can restore form controls after the reader has applied the saved defaults.
  await expect(page.locator("#mode input:checked")).toHaveValue("document");
  await expect(page.locator("#code")).toHaveValue("englishUncontracted");
  await expect(page.locator("#page-side")).toHaveValue("single");
  await expect(page.locator("#cells")).toBeEmpty();
  await expect(page.locator("#preview")).toHaveAttribute("width", "1");
});

test("staying during a delayed home check prevents late navigation", async ({ page }) => {
  await open(page);
  await importPhoto(page);
  let resume;
  const response = new Promise((resolve) => (resume = resolve));
  await page.route("/", async (route) => {
    await response;
    await route.continue();
  });
  await page.locator(".brand").click();
  const request = page.waitForRequest((r) => new URL(r.url()).pathname === "/");
  await page.locator("#leave").click();
  const pending = await request;
  const failed = page.waitForEvent("requestfailed", (r) => r === pending);
  await page.locator("#stay").click();
  resume();
  await failed;
  await expect(page.locator(".brand")).toBeFocused();
  await expect(page.locator("#scan")).toBeVisible();
});

test("cancel one in-flight scan, retry and remove the downloaded reader", async ({ page }) => {
  await open(page);
  await page.evaluate(() => {
    globalThis.noSpace = true;
  });
  await page.locator("#prepare").click();
  await expect(page.getByRole("alert")).toContainText("space");
  await page.evaluate(() => {
    globalThis.noSpace = false;
    globalThis.wait = true;
  });
  await page.locator("#prepare").click();
  await expect(page.locator("#readiness")).toContainText("ready offline");
  await importPhoto(page);
  await page.locator("#scan").click();
  await expect(page.getByRole("progressbar")).toHaveAttribute("value", "3");
  await expect(page.locator("#scan")).toBeDisabled();
  const stop = page.getByRole("button", { name: "Cancel" });
  await expect(stop).toBeFocused();
  await expect(page.locator("#busy:modal")).toBeVisible();
  const logo = await page.locator(".brand img").boundingBox();
  await page.mouse.click(logo.x + 10, logo.y + 10);
  await expect(page.locator("#home")).toBeHidden();
  await expect(stop).toBeVisible();
  await stop.press("Enter");
  await expect(page.locator("#status")).toHaveText("Cancelled.");
  await page.evaluate(() => {
    globalThis.wait = false;
  });
  await page.locator("#scan").click();
  await expect(page.locator("#text")).toHaveText("ab");
  await expect(page.locator("#status")).toBeEmpty();
  await page.locator("#again").click();
  await page.locator("#remove").click();
  await page.getByRole("button", { name: "Remove reader" }).press("Enter");
  await expect(page.locator("#readiness")).toContainText("9 MB");
  await expect(page.locator("#remove")).toBeHidden();
});

test("CPU fallback is explained only for the reader or scan using it", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 820 });
  await page.addInitScript(() => {
    globalThis.packBackend = "webgpu";
    Object.defineProperty(navigator, "gpu", { value: undefined, configurable: true });
  });
  await open(page);
  const notice = page.locator("#cpu-note");
  const scanning = page.locator("#cpu-scan-note");
  await expect(notice).toBeVisible(); // Installed GPU files do not mean WebGPU is available now.
  for (const [language, text] of [
    ["de", /Ohne GPU-Beschleunigung/],
    ["zh", /没有 GPU 加速/],
    ["ru", /Режим CPU\. Без ускорения на GPU/],
    ["en", /Without GPU acceleration/],
  ]) {
    await page.locator("#preferences").click();
    await page.locator("#language").selectOption(language);
    await page.locator("#back").click();
    await expect(notice).toHaveText(text);
    await check(page);
  }
  await page.emulateMedia({ colorScheme: "dark" });
  await expect(page.locator("html")).toHaveClass(/dark/);
  await expect(notice).toBeVisible();
  expect(
    (await new AxeBuilder({ page }).include("#cpu-note").withRules(["color-contrast"]).analyze())
      .violations,
  ).toEqual([]);
  await page.evaluate(() => {
    Object.defineProperty(navigator, "gpu", { value: {}, configurable: true });
    globalThis.packBackend = "wasm";
  });
  await page.getByRole("radio", { name: "Signs" }).check();
  await expect(page.locator("#readiness")).toContainText("Signs reader");
  await expect(notice).toBeVisible(); // CPU-only pack even on a GPU-capable window.
  const footerY = () => page.locator("footer").evaluate((el) => el.getBoundingClientRect().top);
  const cpuFooter = await footerY();
  await page.evaluate(() => {
    globalThis.packBackend = "webgpu";
  });
  await page.getByRole("radio", { name: "Document" }).check();
  await expect(page.locator("#readiness")).toContainText("Document reader");
  await expect(notice).toBeHidden();
  await expect(page.locator("#scan")).toHaveAttribute("aria-describedby", "readiness");
  expect(await footerY()).toBe(cpuFooter);
  await importPhoto(page);
  await expect(notice).toHaveCSS("display", "none");
  await page.evaluate(() => {
    globalThis.scanBackend = "wasm";
    globalThis.wait = true;
  });
  await page.locator("#scan").click();
  await expect(page.locator("#busy")).toBeVisible();
  await expect(scanning).toBeVisible(); // The actual retry can use CPU even with a GPU plan.
  await page.getByRole("button", { name: "Cancel" }).click();
  await expect(page.locator("#busy")).toBeHidden();
  await expect(scanning).toBeHidden();
  await expect(notice).toBeHidden();
});

test("only deliberate backdrop clicks close the top dialog and preserve settings", async ({
  page,
}) => {
  await open(page);
  await page.locator("#preferences").click();
  const settings = page.locator("#settings");
  await page.locator("#default-side").selectOption("double");
  await page.getByRole("button", { name: "Download Signs" }).click();
  const remove = page.getByRole("button", { name: "Remove Signs" });
  await remove.click();
  await expect(page.locator("#confirm")).toBeVisible();
  await page.mouse.click(4, 4);
  await expect(remove).toBeFocused();
  await expect(page.locator("#signs-state")).toHaveText("Ready offline");
  const box = await settings.boundingBox();
  await page.mouse.move(box.x + 5, box.y + 50);
  await page.mouse.down();
  await page.mouse.move(4, 4);
  await page.mouse.up();
  await expect(settings).toBeVisible();
  await page.mouse.click(4, 4);
  await expect(page.locator("#preferences")).toBeFocused();
  await expect(page.locator("#page-side")).toHaveValue("double");
  for (const [trigger, name] of [
    ["open-guide", "guide"],
    ["install", "instructions"],
  ]) {
    const button = page.locator("#" + trigger);
    await button.click();
    await expect(page.locator("#" + name)).toBeVisible();
    await page.mouse.click(4, 4);
    await expect(button).toBeFocused();
  }
});

test("iOS gives manual Home Screen instructions and standalone mode stays quiet", async ({
  browser,
}) => {
  const context = await browser.newContext({
    userAgent: "iPhone AppleWebKit Mobile Safari",
    viewport: { width: 375, height: 720 },
  });
  const page = await context.newPage();
  await open(page);
  const install = page.getByRole("button", { name: "Install", exact: true });
  await install.press("Enter");
  await expect(page.getByRole("dialog")).toContainText("Share, choose Add to Home Screen");
  await expect(page.locator("#instructions")).toContainText(
    "download Document and Signs in Settings",
  );
  await check(page);
  await page.keyboard.press("Escape");
  await expect(install).toBeFocused();
  await page.addInitScript(() =>
    Object.defineProperty(globalThis.navigator, "standalone", { value: true }),
  );
  await page.reload();
  await expect(page.locator("#reader")).not.toHaveAttribute("hidden");
  await expect(install).toBeHidden();
  await context.close();
});

test("copy and share only selected text or raw cells, never photo files", async ({ page }) => {
  await page.addInitScript(() => {
    const nav = globalThis.navigator;
    globalThis.shared = [];
    globalThis.copied = [];
    Object.defineProperty(nav, "share", { value: async (data) => globalThis.shared.push(data) });
    Object.defineProperty(nav, "clipboard", {
      value: { writeText: async (value) => globalThis.copied.push(value) },
    });
  });
  await open(page);
  await importPhoto(page);
  await page.locator("#scan").click();
  for (const name of ["text", "Braille"]) {
    if (name === "Braille") await page.locator("#raw summary").click();
    await page.getByRole("button", { name: "Copy " + name }).click();
    await page.getByRole("button", { name: "Share " + name }).click();
  }
  expect(await page.evaluate(() => globalThis.copied)).toEqual(["ab", "⠁⠃"]);
  expect(await page.evaluate(() => globalThis.shared)).toEqual([{ text: "ab" }, { text: "⠁⠃" }]);
});

test("old page settings preserve every saved side, with single for missing or invalid values", async ({
  page,
}) => {
  await open(page);
  for (const [saved, expected] of [
    [{ theme: "dark" }, "single"],
    [{ side: "automatic" }, "single"],
    [{ side: "single" }, "single"],
    [{ side: "double" }, "double"],
    [{ side: "unknown" }, "unknown"],
  ]) {
    await page.evaluate(
      (prefs) => globalThis.localStorage.setItem("debrailler.reader", JSON.stringify(prefs)),
      saved,
    );
    await page.reload();
    await importPhoto(page);
    await expect(page.locator("#page-side")).toHaveValue(expected);
    await page.locator("#preferences").click();
    const side = page.locator("#default-side");
    await expect(side).toHaveValue(expected);
    // A settings change while reviewing affects the next photo only.
    await side.selectOption(expected === "unknown" ? "double" : "unknown");
    await page.locator("#back").click();
    await page.locator("#scan").click();
    await expect(page.locator("#result")).toBeVisible();
    expect(await page.evaluate(() => globalThis.scans[0].side)).toBe(expected);
    await page.locator("#again").click();
    await expect(page.locator("#page-side")).toHaveValue(
      expected === "unknown" ? "double" : "unknown",
    );
  }
});

test("focus handoffs keep native keyboard rings and quiet pointer-initiated transitions", async ({
  page,
}) => {
  // Model an engine which paints focus after scripted focus() even when
  // a pointer started the action. Leave native :focus-visible rules intact.
  await page.route("**/styles/base.css", async (route) => {
    const response = await route.fetch();
    await route.fulfill({
      response,
      body: ":focus {outline: 2px solid red}\n" + (await response.text()),
    });
  });
  await open(page);
  const title = page.locator("#title");
  const cancel = page.locator("#cancel");
  await page.locator("#preferences").click();
  await expect(page.locator("#back")).toBeFocused();
  await expect(page.locator("#back")).toHaveCSS("outline-style", "none");
  await page.keyboard.press("Escape");
  await expect(page.locator("#preferences")).toBeFocused();
  await expect(page.locator("#preferences")).toHaveCSS("outline-width", "3px");
  const pick = page.waitForEvent("filechooser");
  await page.locator("#import").click();
  await (await pick).setFiles(photo);
  await expect(title).toBeFocused();
  await expect(title).toHaveCSS("outline-style", "none");
  await page.evaluate(() => {
    globalThis.wait = true;
  });
  await page.locator("#scan").click();
  await expect(cancel).toBeFocused();
  await expect(cancel).toHaveCSS("outline-style", "none");
  await page.keyboard.press("Escape");
  await expect(title).toBeFocused();
  await expect(title).toHaveCSS("outline-width", "3px");
  await page.locator("#scan").press("Enter");
  await expect(cancel).toBeFocused();
  await expect(cancel).toHaveCSS("outline-width", "3px");
  await cancel.click();
  await expect(title).toBeFocused();
  await expect(title).toHaveCSS("outline-style", "none");
  await page.evaluate(() => {
    globalThis.wait = false;
  });
  await page.locator("#scan").click();
  await expect(title).toHaveText("Translation");
  await expect(title).toBeFocused();
  await expect(title).toHaveCSS("outline-style", "none");
});

async function cameraStream(page) {
  await page.addInitScript(() => {
    globalThis.tracks = [];
    globalThis.navigator.mediaDevices.getUserMedia = async () => {
      const canvas = globalThis.document.createElement("canvas");
      const stream = canvas.captureStream(2);
      const [track] = stream.getVideoTracks();
      track.getCapabilities = () => ({ torch: true });
      globalThis.tracks.push(track);
      const stop = track.stop.bind(track);
      track.stop = () => {
        globalThis.events.push("stop");
        stop();
      };
      if (globalThis.pending)
        await new Promise((resolve) => {
          globalThis.grant = resolve;
        });
      const ctx = canvas.getContext("2d");
      ctx.fillStyle = "#888";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      globalThis.frame = canvas;
      return stream;
    };
    globalThis.ImageCapture = class {
      async takePhoto() {
        if (globalThis.failCapture) throw new Error("No still");
        return new Promise((resolve) => globalThis.frame.toBlob(resolve));
      }
    };
  });
  await open(page);
}

test.describe("full-screen live camera", () => {
  test.use({
    hasTouch: true,
    isMobile: true,
    viewport: { width: 390, height: 844 },
    reducedMotion: "reduce",
  });
  test("touch, keyboard, viewport changes and real stream cleanup", async ({ page }) => {
    await cameraStream(page);
    const live = page.locator("#live");
    const dialog = page.getByRole("dialog", { name: "Live camera" });
    const close = dialog.getByRole("button", { name: "Cancel" });
    const shutter = dialog.getByRole("button", { name: "Take photo" });
    await live.tap();
    await expect(close).toBeFocused();
    await expect(close).toHaveCSS("outline-style", "none");
    await expect(shutter).toBeEnabled();
    await expect(dialog.getByRole("button")).toHaveCount(2);
    await expect(page.locator("#guidance")).toContainText("four corners");
    await expect(dialog.locator("video")).toHaveCSS("object-fit", "contain");
    await check(page);
    const cdp = await page.context().newCDPSession(page);
    for (const [width, height, insets] of [
      [390, 844, { top: 47, bottom: 34 }],
      [320, 568, {}],
      [844, 390, { left: 47, right: 47, bottom: 21 }],
      [568, 320, {}],
    ]) {
      await page.setViewportSize({ width, height });
      await cdp.send("Emulation.setSafeAreaInsetsOverride", { insets });
      for (const size of ["100%", "200%"]) {
        await page.evaluate((font) => {
          globalThis.document.documentElement.style.fontSize = font;
        }, size);
        expect(await dialog.boundingBox()).toEqual({ x: 0, y: 0, width, height });
        const exit = await close.boundingBox();
        const shot = await shutter.boundingBox();
        expect(exit.x).toBeGreaterThanOrEqual(insets.left || 0);
        expect(exit.y).toBeGreaterThanOrEqual(insets.top || 0);
        expect(shot.x + shot.width).toBeLessThanOrEqual(width - (insets.right || 0));
        expect(shot.y + shot.height).toBeLessThanOrEqual(height - (insets.bottom || 0));
        for (const target of [close, shutter, page.locator("#guidance"), dialog.locator("video")]) {
          await expect(target).toBeInViewport({ ratio: 1 });
        }
        expect(await dialog.evaluate((el) => [el.scrollWidth, el.scrollHeight])).toEqual([
          width,
          height,
        ]);
      }
    }
    await page.evaluate(() => {
      globalThis.document.documentElement.style.fontSize = "";
    });
    await cdp.send("Emulation.setPageScaleFactor", { pageScaleFactor: 2 });
    for (const [width, height] of [
      [320, 568],
      [568, 320],
    ]) {
      await page.setViewportSize({ width, height });
      await expect
        .poll(async () =>
          dialog.evaluate((el) => {
            const vp = globalThis.visualViewport;
            const rect = el.getBoundingClientRect();
            return [vp.scale, rect.width - vp.width, rect.height - vp.height];
          }),
        )
        .toEqual([2, 0, 0]);
      for (const target of [close, shutter]) await expect(target).toBeInViewport({ ratio: 1 });
    }
    await cdp.send("Emulation.setPageScaleFactor", { pageScaleFactor: 1 });
    await close.tap();
    await expect(live).toBeFocused();
    await expect(live).toHaveCSS("outline-style", "none");
    await live.press("Enter");
    await expect(shutter).toBeEnabled();
    await expect(close).toBeFocused();
    await expect(close).toHaveCSS("outline-style", "solid");
    await page.keyboard.press("Tab");
    await expect(shutter).toBeFocused();
    await expect(shutter).toHaveCSS("outline-style", "solid");
    await page.keyboard.press("Escape");
    await expect(live).toBeFocused();
    await expect(live).toHaveCSS("outline-style", "solid");
    expect(await page.evaluate(() => globalThis.tracks.map((t) => t.readyState))).toEqual([
      "ended",
      "ended",
    ]);
  });
});

test("cancelling permission, a late stream, failed capture, retry and page exit", async ({
  page,
}) => {
  await cameraStream(page);
  const live = page.locator("#live");
  const shutter = page.locator("#shutter");
  const tracks = () => page.evaluate(() => globalThis.tracks.map((track) => track.readyState));
  await page.evaluate(() => {
    globalThis.pending = true;
  });
  await live.click();
  await expect(page.locator("#guidance")).toContainText("Waiting");
  await expect(shutter).toBeDisabled();
  await page.locator("#close-camera").click();
  await page.evaluate(() => {
    globalThis.pending = false;
    globalThis.failCapture = true;
  });
  await live.click();
  await expect(shutter).toBeEnabled();
  await page.evaluate(() => globalThis.grant());
  await expect.poll(tracks).toEqual(["ended", "live"]);
  await shutter.click();
  await expect(page.locator("#error")).toBeFocused();
  await expect.poll(tracks).toEqual(["ended", "ended"]);
  await page.locator("#mode label").last().click();
  await live.click();
  await expect(shutter).toBeEnabled();
  await expect(page.locator("#guidance")).toContainText("whole line");
  await page.evaluate(() => globalThis.tracks.at(-1).dispatchEvent(new globalThis.Event("ended")));
  await expect(page.locator("#error")).toBeFocused();
  await live.click();
  await expect(shutter).toBeEnabled();
  await expect(page.locator("#error")).toBeEmpty();
  await page.evaluate(() => globalThis.dispatchEvent(new globalThis.Event("pagehide")));
  await expect(page.locator("#viewfinder")).toBeHidden();
  await expect.poll(tracks).toEqual(["ended", "ended", "ended", "ended"]);
  await expect(page.locator("#import")).toBeEnabled();
});

test("capture stops the live track before recognition", async ({ page }) => {
  await cameraStream(page);
  await page.getByRole("button", { name: "Open live camera" }).click();
  const camera = page.getByRole("dialog", { name: "Live camera" });
  await camera.getByRole("button", { name: "Take photo" }).click();
  await expect(camera).toBeHidden();
  await page.locator("#scan").click();
  await expect(page.locator("#text")).toHaveText("ab");
  expect(await page.evaluate(() => globalThis.events)).toEqual(["stop", "prepare", "scan"]);
});

test("the browser install prompt only opens on request", async ({ page }) => {
  await open(page);
  await page.evaluate(() => {
    const prompt = new globalThis.Event("beforeinstallprompt", { cancelable: true });
    globalThis.prompts = 0;
    prompt.prompt = async () => globalThis.prompts++;
    prompt.userChoice = Promise.resolve({ outcome: "accepted" });
    globalThis.dispatchEvent(prompt);
  });
  expect(await page.evaluate(() => globalThis.prompts)).toBe(0);
  await page.getByRole("button", { name: "Install", exact: true }).click();
  expect(await page.evaluate(() => globalThis.prompts)).toBe(1);
  await expect(page.locator("#install")).toBeHidden();
  await expect(page.getByRole("dialog")).toBeHidden();
});

test("desktop camera denial keeps Import photo primary", async ({ page }) => {
  await page.addInitScript(() => {
    globalThis.ImageCapture = class {
      takePhoto() {}
    };
    globalThis.navigator.mediaDevices.getUserMedia = async () => {
      throw new globalThis.DOMException("Denied", "NotAllowedError");
    };
  });
  await open(page);
  await page.getByRole("button", { name: "Open live camera" }).click();
  await expect(page.getByRole("dialog")).toBeHidden();
  await expect(page.getByRole("alert")).toBeFocused();
  await expect(page.locator("#take")).toBeHidden();
  await expect(page.locator("#import")).toHaveClass("primary");
  await importPhoto(page);
  await expect(page.getByRole("alert")).toBeEmpty();
});

test("the loupe samples the oriented photo through drag, rotation, pinch zoom and fine moves", async ({
  browser,
}) => {
  const page = await browser.newPage({
    isMobile: true,
    hasTouch: true,
    viewport: { width: 320, height: 568 },
    reducedMotion: "reduce",
  });
  try {
    await open(page);
    // Red encodes source X and green encodes Y. Insert EXIF Orientation 6
    // (90° clockwise), then also rotate via the reader's own control.
    const jpeg = Buffer.from(
      await page.evaluate(() => {
        const canvas = globalThis.document.createElement("canvas");
        canvas.width = 480;
        canvas.height = 320;
        const ctx = canvas.getContext("2d");
        const image = ctx.createImageData(480, 320);
        for (let y = 0; y < 320; y++)
          for (let x = 0; x < 480; x++) {
            image.data.set([(x * 255) / 480, (y * 255) / 320, 0, 255], (y * 480 + x) * 4);
          }
        ctx.putImageData(image, 0, 0);
        return canvas.toDataURL("image/jpeg", 1).split(",")[1];
      }),
      "base64",
    );
    const orientation = Buffer.from(
      "ffe100224578696600004d4d002a00000008000101120003000000010006000000000000",
      "hex",
    );
    await page.locator("#file").setInputFiles({
      name: "oriented.jpg",
      mimeType: "image/jpeg",
      buffer: Buffer.concat([jpeg.subarray(0, 2), orientation, jpeg.subarray(2)]),
    });
    const loupe = page.locator("#loupe");
    const preview = page.locator("#preview");
    await page.locator("#adjust").click();
    await page.locator("#reset-corners").click();
    await expect(preview).toHaveAttribute("width", "320");
    await expect(loupe).toBeHidden();
    await preview.scrollIntoViewIfNeeded();
    const rect = await preview.boundingBox();
    const cdp = await page.context().newCDPSession(page);
    const touch = (type, x, y) =>
      cdp.send("Input.dispatchTouchEvent", {
        type,
        touchPoints:
          type === "touchEnd"
            ? []
            : [{ x: rect.x + x * rect.width + 10, y: rect.y + y * rect.height + 7 }],
      });
    const sample = async (rotated) => {
      await expect(loupe).toBeVisible();
      await expect(loupe).toHaveAttribute("aria-hidden", "true");
      await expect(loupe).toHaveCSS("pointer-events", "none");
      await expect
        .poll(() =>
          loupe.evaluate((lens, turned) => {
            const doc = globalThis.document;
            const vp = globalThis.visualViewport;
            const box = lens.getBoundingClientRect();
            const view = doc.querySelector("#preview").getBoundingClientRect();
            const handle = doc
              .querySelector('#outline [aria-pressed="true"]')
              .getBoundingClientRect();
            const cx = handle.left + handle.width / 2,
              cy = handle.top + handle.height / 2;
            if (
              box.left < vp.offsetLeft ||
              box.top < vp.offsetTop ||
              box.right > vp.offsetLeft + vp.width ||
              box.bottom > vp.offsetTop + vp.height
            )
              return "outside";
            if (
              Math.hypot(box.left + box.width / 2 - cx, box.top + box.height / 2 - cy) <
              box.width / 2 + 30
            )
              return "obstructed";
            // Sample away from the reticle. The expected source position is
            // derived independently from the displayed handle and 2.5x scale.
            const x = (cx - view.left + (box.width * 0.25) / 2.5) / view.width;
            const y = (cy - view.top + (box.height * 0.15) / 2.5) / view.height;
            const [r, g] = lens
              .getContext("2d")
              .getImageData(lens.width * 0.75, lens.height * 0.65, 1, 1).data;
            const [u, v] = turned ? [1 - x, 1 - y] : [y, 1 - x];
            return Math.max(Math.abs(r - u * 255), Math.abs(g - v * 255));
          }, rotated),
        )
        .toBeLessThan(5);
    };
    // Chromium clips automatically. Check the actual source passed to
    // drawImage too, since Safari stretches an out-of-bounds sample.
    await loupe.evaluate((lens) => {
      const ctx = lens.getContext("2d");
      const draw = ctx.drawImage.bind(ctx);
      ctx.drawImage = (image, ...args) => {
        globalThis.sample = args;
        draw(image, ...args);
      };
    });
    await expect(page.locator("#outline button").first()).toHaveCSS("user-select", "none");
    await touch("touchStart", 0, 0);
    await sample(false);
    const [sx, sy, , , dx, dy, w, h] = await page.evaluate(() => globalThis.sample);
    expect([sx, sy, dx, dy, w, h]).toEqual([0, 0, 45, 45, 45, 45]);
    await touch("touchMove", 0.24, 0.26);
    await sample(false);
    await touch("touchEnd");
    await expect(loupe).toBeHidden();
    await page.locator("#done").click();
    await page.locator("#rotate").click();
    await page.locator("#adjust").click();
    const handle = page.getByRole("button", { name: "Top right corner" });
    await cdp.send("Emulation.setPageScaleFactor", { pageScaleFactor: 2 });
    await handle.evaluate((el) => el.scrollIntoView({ block: "center", inline: "center" }));
    await handle.press("Shift+ArrowLeft");
    await sample(true);
    await cdp.send("Emulation.setPageScaleFactor", { pageScaleFactor: 1 });
    await page.evaluate(() => {
      globalThis.document.documentElement.style.fontSize = "200%";
    });
    await page.locator("#precision summary").click();
    await page.getByRole("button", { name: "Move down" }).click();
    await sample(true);
    await expect(loupe).toBeHidden();
    await expect(loupe).toHaveAttribute("width", "1");
    await page.locator("#done").click();
    await page.locator("#scan").click();
    await expect(page.locator("#result")).toBeVisible();
    const corner = await page.evaluate(() => globalThis.scans[0].corners[1]);
    expect(corner.x).toBeCloseTo(0.69, 2);
    expect(corner.y).toBeCloseTo(0.25, 2);
  } finally {
    await page.context().close();
  }
});

test("a dragged page corner follows rotation and page exit clears image and result", async ({
  page,
}) => {
  await open(page);
  await importPhoto(page);
  await page.locator("#adjust").click();
  await page.locator("#reset-corners").click();
  const bounds = await page.locator("#preview").boundingBox();
  await page.mouse.move(bounds.x, bounds.y);
  await page.mouse.down();
  await page.mouse.move(bounds.x + bounds.width * 0.1, bounds.y + bounds.height * 0.2, {
    steps: 5,
  });
  await page.mouse.up();
  await page.locator("#done").click();
  await page.locator("#rotate").click();
  await page.locator("#scan").click();
  await expect(page.locator("#text")).toHaveText("ab");
  const topRight = await page.evaluate(() => globalThis.scans[0].corners[1]);
  expect(topRight.x).toBeCloseTo(0.8, 1);
  expect(topRight.y).toBeCloseTo(0.1, 1);
  await page.evaluate(() => globalThis.dispatchEvent(new globalThis.Event("pagehide")));
  await expect(page.locator("#preview")).toHaveAttribute("height", "1");
  await expect(page.locator("#cells")).toBeEmpty();
  await expect(page.locator("#text")).toBeEmpty();
});

test("copy checks have independent lifetimes, reset on repeat, and never confirm a failed write", async ({
  page,
}) => {
  await page.addInitScript(() => {
    Object.defineProperty(globalThis.navigator, "clipboard", {
      value: {
        writeText: async () => {
          if (globalThis.deny) throw new Error("denied");
          if (globalThis.holdWrite)
            await new Promise((resolve) => (globalThis.resumeWrite = resolve));
        },
      },
    });
  });
  await open(page);
  await importPhoto(page);
  await page.locator("#scan").click();
  await page.locator("#raw summary").click();
  const print = page.getByRole("button", { name: "Copy text" });
  const raw = page.getByRole("button", { name: "Copy Braille" });
  const announcement = page.locator("#copy-feedback");
  const pCheck = print.locator("svg > path");
  const rCheck = raw.locator("svg > path");
  const before = await print.boundingBox();
  await page.clock.install();
  await page.evaluate(() => {
    globalThis.holdWrite = true;
  });
  await print.press("Enter");
  await expect(pCheck).toBeHidden();
  await page.evaluate(() => {
    globalThis.holdWrite = false;
    globalThis.resumeWrite();
  });
  await expect(pCheck).toBeVisible();
  await expect(announcement).toHaveText("Text copied.");
  expect(await print.boundingBox()).toEqual(before);
  await page.clock.fastForward(480);
  await raw.press("Space");
  await expect(rCheck).toBeVisible();
  await expect(pCheck).toBeVisible();
  await expect(announcement).toHaveText("Braille copied.");
  await page.clock.fastForward(700);
  await expect(pCheck).toBeHidden();
  await expect(rCheck).toBeVisible();
  await raw.press("Enter");
  await page.clock.fastForward(650);
  await expect(rCheck).toBeVisible();
  await page.clock.fastForward(550);
  await expect(rCheck).toBeHidden();
  await page.evaluate(() => {
    globalThis.deny = true;
  });
  await print.press("Enter");
  await expect(page.locator("#text-feedback")).toContainText("Text selected");
  await expect(announcement).toBeEmpty();
  await expect(pCheck).toBeHidden();
});

test("Settings supports keyboard selection, hardware Back, dark mode and locally saved defaults", async ({
  page,
}) => {
  await open(page);
  const preferences = page.getByRole("button", { name: "Settings" });
  await preferences.press("Enter");
  await expect(page.getByRole("dialog", { name: "Settings" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Back to reader" })).toBeFocused();
  await page.keyboard.press("Tab");
  const reader = page.getByRole("combobox", { name: "Default reader" });
  await expect(reader).toBeFocused();
  await page.keyboard.press("Space");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(reader).toHaveValue("signs");
  const code = page.getByRole("combobox", { name: "Default Braille code" });
  await code.press("Space");
  await page.keyboard.press("Escape");
  await expect(code).toBeFocused();
  await expect(code).toHaveValue("englishUncontracted");
  await code.selectOption("russian");
  await page.emulateMedia({ colorScheme: "dark" });
  await expect(page.locator("html")).toHaveClass(/dark/);
  await page.getByRole("radio", { name: "Light" }).check();
  await expect(page.locator("html")).not.toHaveClass(/dark/);
  await page.getByRole("radio", { name: "Dark" }).check();
  await page.emulateMedia({ colorScheme: "light" });
  await page.getByRole("switch", { name: "Reduce motion" }).press("Space");
  await expect(page.locator("html")).toHaveClass(/reduce-motion/);
  await check(page);
  await page.goBack();
  await expect(preferences).toBeFocused();
  await page.reload();
  await expect(page.locator("#readiness")).toContainText("Signs reader");
  await expect(page.locator("#code")).toHaveValue("russian");
  await expect(page.locator("html")).toHaveClass(/dark/);
  await expect(page.locator("html")).toHaveClass(/reduce-motion/);
  expect(
    await page
      .locator("#art")
      .evaluate((el) => globalThis.getComputedStyle(el, "::after").transitionDuration),
  ).toBe("0s");
  await importPhoto(page);
  await page.locator("#code").selectOption("englishUncontracted");
  await page.locator("#scan").click();
  await expect(page.locator("#text")).toHaveText("ab");
  await page.locator("#again").click();
  await expect(page.locator("#code")).toHaveValue("russian");
  expect(
    await page.evaluate(() =>
      Object.keys(JSON.parse(globalThis.localStorage.getItem("debrailler.reader"))).sort(),
    ),
  ).toEqual(["code", "language", "reader", "reduce", "side", "theme"]);
});

test("motion settings, translations and storage remain usable at 320 px on touch", async ({
  browser,
}) => {
  const context = await browser.newContext({
    viewport: { width: 320, height: 700 },
    userAgent: "iPhone AppleWebKit Mobile Safari",
    hasTouch: true,
    reducedMotion: "reduce",
  });
  const page = await context.newPage();
  await open(page);
  await expect(page.locator("#install")).toHaveText("Install");
  const checkHeader = async () => {
    await expect(page.locator("#preferences")).toBeInViewport({ ratio: 1 });
    expect(
      await page
        .locator("#install span")
        .evaluate((el) => el.offsetHeight / parseFloat(globalThis.getComputedStyle(el).lineHeight)),
    ).toBeLessThan(2.1);
    expect(await page.locator("#install").evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(
      true,
    );
  };
  const checkTextSize = async () => {
    const brand = await page.locator(".brand").boundingBox();
    expect(brand.height).toBeLessThanOrEqual(45);
    await checkHeader();
    await page.evaluate(() => (globalThis.document.documentElement.style.fontSize = "200%"));
    await checkHeader();
    await page.setViewportSize({ width: 640, height: 700 });
    await checkHeader();
    await page.setViewportSize({ width: 320, height: 700 });
    await page.evaluate(() => (globalThis.document.documentElement.style.fontSize = ""));
  };
  await checkTextSize();
  await page.locator("#preferences").click();
  await expect(page.locator("#settings")).toHaveCSS("animation-name", "none");
  await expect(page.locator("#language")).toHaveCSS("appearance", "none");
  await check(page);
  const download = page.getByRole("button", { name: "Download Signs" });
  await download.click();
  await expect(page.locator("#document-state")).toHaveText("8 MB remaining");
  await expect(page.locator("#signs-state")).toHaveText("Ready offline");
  await page.getByRole("button", { name: "Remove Signs" }).click();
  await page.getByRole("button", { name: "Keep reader" }).click();
  await expect(page.getByRole("button", { name: "Remove Signs" })).toBeFocused();
  await page.getByRole("button", { name: "Remove Signs" }).click();
  await page.locator("#delete").click();
  await expect(download).toBeVisible();
  for (const language of ["de", "zh", "ru"]) {
    await page.locator("#language").selectOption(language);
    await expect(page.locator("html")).toHaveAttribute(
      "lang",
      language === "zh" ? "zh-Hans" : language,
    );
    await expect(page.locator("#settings-title")).not.toHaveText("Settings");
    expect(await page.locator("#settings").evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(
      true,
    );
    await page.locator("#back").click();
    await expect(page.locator("#preferences")).toBeFocused();
    await expect(page.locator("#install")).toHaveText(
      { de: "Installieren", zh: "安装", ru: "Установить" }[language],
    );
    await checkTextSize();
    await page.locator("#preferences").click();
  }
  await page.keyboard.press("Escape");
  await expect(page.locator("#preferences")).toBeFocused();
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("lang", "ru");
  await expect(page.locator("#title")).toHaveText("Чтение Брайля");
  await context.close();
});

test("leaving settings preserves an unfinished crop, language changes preserve the recognized text", async ({
  page,
}) => {
  await open(page);
  await importPhoto(page);
  await page.locator("#adjust").click();
  await page.locator("#reset-corners").click();
  await page.getByRole("button", { name: "Top left corner" }).press("Shift+ArrowRight");
  await page.locator("#preferences").click();
  await expect(page.locator("#storage-lock")).toBeVisible();
  await expect(page.locator(".storage button:visible")).toHaveCount(0);
  await page.locator("#default-reader").selectOption("signs");
  await page.locator("#default-code").selectOption("russian");
  await page.keyboard.press("Escape");
  await expect(page.locator("#preferences")).toBeFocused();
  await expect(page.locator("#position")).toContainText("5% across");
  await page.locator("#done").click();
  await page.locator("#adjust").click();
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Escape");
  await expect(page.locator("#adjust")).toBeFocused();
  await page.locator("#scan").click();
  await expect(page.locator("#text")).toHaveText("ab");
  expect(await page.evaluate(() => globalThis.scans[0])).toMatchObject({
    mode: "document",
    language: "englishUncontracted",
    corners: [
      { x: 0.05, y: 0 },
      { x: 1, y: 0 },
      { x: 1, y: 1 },
      { x: 0, y: 1 },
    ],
  });
  await page.locator("#raw summary").click();
  await page.locator("#preferences").click();
  await page.locator("#language").selectOption("ru");
  await page.locator("#back").click();
  await expect(page.locator("#title")).toHaveText("Перевод");
  await expect(page.locator("#text")).toHaveText("ab");
  await expect(page.locator("#cells")).toHaveText("⠁⠃");
  await page.locator("#again").click();
  await expect(page.locator("#mode input:checked")).toHaveValue("signs");
  await expect(page.locator("#code")).toHaveValue("russian");
});

test("mode switching keeps labels, hint and capture controls stationary even during status checks", async ({
  page,
}) => {
  await open(page);
  for (const width of [320, 390, 840, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    const anchors = () =>
      page.evaluate(() =>
        [
          ...globalThis.document.querySelectorAll(
            "#title,#mode,#mode span,#art,#hint,#capture .primary,#readiness",
          ),
        ].map((el) => {
          const { x, y } = el.getBoundingClientRect();
          return [x, y, globalThis.getComputedStyle(el).fontWeight];
        }),
      );
    const start = await anchors();
    await page.evaluate(() => {
      globalThis.holdStatus = true;
    });
    await page.locator("#mode input[value=document]").press("ArrowRight");
    await expect(page.locator("#pack")).toHaveAttribute("aria-busy", "true");
    expect(await anchors()).toEqual(start);
    await page.evaluate(() => {
      globalThis.holdStatus = false;
      globalThis.resumeStatus();
    });
    await expect(page.locator("#readiness")).toContainText("Signs reader");
    expect(await anchors()).toEqual(start);
    await page.locator("#mode input[value=signs]").press("ArrowLeft");
    await expect(page.locator("#readiness")).toContainText("Document reader");
  }
  await page.setViewportSize({ width: 320, height: 820 });
  await importPhoto(page);
  await page.locator("#code").selectOption("englishUncontracted");
  await page.locator("#scan").click();
  await expect(page.locator("#text")).toHaveText("ab");
  const before = await page.locator("#print").boundingBox();
  await page.evaluate(() => {
    globalThis.holdTranslation = true;
  });
  await page.locator("#suggest").click();
  await expect(page.locator("#print")).toHaveAttribute("aria-busy", "true");
  await expect(page.locator("#text")).toHaveText("ab");
  expect(await page.locator("#print").boundingBox()).toEqual(before);
  await page.evaluate(() => globalThis.resumeTranslation());
  await expect(page.locator("#text")).toHaveText("аб");
  expect((await page.locator("#print").boundingBox()).y).toBe(before.y);
});

test("storage restrictions keep preferences in memory and explain the limitation", async ({
  page,
}) => {
  await page.addInitScript(() =>
    Object.defineProperty(globalThis, "localStorage", {
      get() {
        throw new Error("Blocked");
      },
    }),
  );
  await open(page);
  await page.locator("#preferences").click();
  await page.locator("#default-reader").selectOption("signs");
  await expect(page.locator("#save-warning")).toBeVisible();
  await page.locator("#back").click();
  await expect(page.locator("#readiness")).toContainText("Signs reader");
  await page.reload();
  await expect(page.locator("#readiness")).toContainText("Document reader");
});

test("saved code is used until a switch, with dismiss and manual choices local to this scan", async ({
  page,
}) => {
  await open(page);
  const code = page.locator("#code");
  await expect(page.locator("#default-code")).toHaveValue("englishUncontracted");
  await expect(
    page.locator("#code option[value=auto], #default-code option[value=auto]"),
  ).toHaveCount(0);
  await importPhoto(page);
  await page.locator("#scan").press("Enter");
  const suggestion = page.getByRole("button", { name: "Switch to Russian" });
  await expect(suggestion).toBeVisible();
  await expect(code).toHaveValue("englishUncontracted");
  await expect(page.locator("#text")).toHaveText("ab");
  await expect(page.locator("#text")).toHaveAttribute("lang", "en");
  await check(page);
  await expect(suggestion).toHaveAccessibleName("Switch to Russian Suggested from the text");
  await page.getByRole("button", { name: "Dismiss suggestion" }).press("Space");
  await expect(page.locator("#title")).toBeFocused();
  await expect(suggestion).toBeHidden();
  await expect(page.locator("#text")).toHaveText("ab");
  await code.selectOption("russian");
  await expect(page.locator("#text")).toHaveText("аб");
  await code.selectOption("englishUncontracted");
  await expect(page.locator("#text")).toHaveText("ab");
  await expect(suggestion).toBeHidden();
  await page.locator("#again").press("Enter");
  await importPhoto(page);
  await page.locator("#scan").press("Enter");
  await suggestion.press("Enter");
  await expect(page.locator("#title")).toBeFocused();
  await expect(suggestion).toBeHidden();
  await expect(page.locator("#text")).toHaveText("аб");
  await expect(page.locator("#cells")).toHaveText("⠁⠃");
  await expect(page.locator("#default-code")).toHaveValue("englishUncontracted");
  await page.locator("#again").press("Enter");
  await expect(code).toHaveValue("englishUncontracted");
  expect(await page.evaluate(() => globalThis.scans.length)).toBe(2);
});

test("late and failed suggestions cannot change the selected translation", async ({ page }) => {
  await page.addInitScript(() => {
    globalThis.localStorage.setItem("debrailler.reader", JSON.stringify({ code: "auto" }));
    globalThis.holdSuggestion = true;
  });
  await open(page);
  await importPhoto(page);
  await page.locator("#scan").press("Enter");
  await expect(page.locator("#text")).toHaveText("ab");
  await expect(page.locator("#result")).toBeVisible();
  await page.evaluate(() => {
    globalThis.holdSuggestion = false;
  });
  await page.locator("#code").selectOption("russian");
  await expect(page.locator("#text")).toHaveText("аб");
  await page.evaluate(() => {
    globalThis.resumeSuggestion();
    globalThis.suggestionError = true;
  });
  await expect(page.locator("#suggest")).toBeHidden();
  await page.locator("#code").selectOption("englishUncontracted");
  await expect(page.locator("#text")).toHaveText("ab");
  await expect(page.locator("#suggest")).toBeHidden();
  expect(await page.evaluate(() => globalThis.scans.length)).toBe(1);
});

test("suggestion controls translate without changing the chosen reading", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 820 });
  await open(page);
  await importPhoto(page);
  await page.locator("#scan").click();
  for (const [language, label, dismiss] of [
    ["ru", "Перейти на «Русский»", "Скрыть подсказку"],
    ["de", "Zu „Russisch“ wechseln", "Vorschlag ausblenden"],
    ["zh", "切换到“俄语”", "忽略建议"],
    ["en", "Switch to Russian", "Dismiss suggestion"],
  ]) {
    await page.locator("#preferences").press("Enter");
    await page.locator("#language").selectOption(language);
    await page.keyboard.press("Escape");
    await expect(page.getByRole("button", { name: label })).toBeVisible();
    await expect(page.getByRole("button", { name: dismiss })).toBeVisible();
    await expect(page.locator("#text")).toHaveText("ab");
    await expect(page.locator("#text")).toHaveAttribute("lang", "en");
    await check(page);
  }
  expect(await page.evaluate(() => globalThis.scans.length)).toBe(1);
});

test("page type follows the document default and per-scan override, never Signs", async ({
  page,
}) => {
  await open(page);
  await page.locator("#preferences").click();
  const side = page.getByRole("combobox", { name: "Document page type" });
  await expect(side).toHaveValue("single");
  await side.selectOption("double");
  await page.locator("#default-code").selectOption("russian");
  await expect(page.locator("#default-code")).toHaveValue("russian");
  await page.locator("#back").click();
  await expect(page.locator("#preferences")).toBeFocused();
  await page.reload();
  await importPhoto(page);
  await expect(page.locator("#page-side")).toHaveValue("double");
  await page.locator("#page-side").selectOption("single");
  await page.locator("#code").selectOption("englishUncontracted");
  await page.locator("#scan").click();
  await expect(page.locator("#suggest-action")).toHaveText("Switch to Russian");
  await page.locator("#suggest").press("Enter");
  await expect(page.locator("#text")).toHaveText("аб");
  await expect(page.locator("#page-side")).toBeHidden();
  await page.locator("#edit").click();
  await expect(page.locator("#page-side")).toHaveValue("single");
  await page.getByRole("radio", { name: "Signs" }).check();
  await expect(page.locator("#page-side")).toBeHidden();
  await page.locator("#scan").click();
  await expect(page.locator("#text")).toHaveText("аб");
  await page.locator("#again").click();
  await page.getByRole("radio", { name: "Document" }).check();
  await importPhoto(page);
  await expect(page.locator("#page-side")).toHaveValue("double");
  await page.locator("#scan").click();
  await expect(page.locator("#text")).toHaveText("аб");
  const scans = await page.evaluate(() => globalThis.scans);
  expect(scans[0]).toMatchObject({
    mode: "document",
    side: "single",
    language: "englishUncontracted",
  });
  expect(scans[1].mode).toBe("signs");
  expect(scans[1].side).toBeUndefined();
  expect(scans[2]).toMatchObject({ mode: "document", side: "double", language: "russian" });
});

test("the localized guide preserves a crop and result through Back, Done and Escape", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 720 });
  await open(page);
  await importPhoto(page);
  await page.locator("#adjust").click();
  await page.locator("#reset-corners").click();
  await page.getByRole("button", { name: "Top left corner" }).press("Shift+ArrowRight");
  const trigger = page.locator("#open-guide");
  await trigger.press("Enter");
  const guide = page.getByRole("dialog", { name: "Scan guide" });
  await expect(guide).toBeVisible();
  await expect(guide.getByRole("button", { name: "Back to reader" })).toBeFocused();
  await expect(guide.getByRole("listitem")).toHaveCount(4);
  await expect(guide).toContainText("from the top edge");
  await expect(guide).toContainText("flash off");
  const guideText = page.locator("#guide p");
  const english = await guideText.allTextContents();
  await expect(guide.locator("img")).toHaveJSProperty("naturalWidth", 600);
  await check(page);
  await page.goBack();
  await expect(trigger).toBeFocused();
  await expect(page.locator("#position")).toContainText("5% across");
  await page.locator("#done").click();
  await page.locator("#scan").click();
  await expect(page.locator("#text")).toHaveText("ab");
  await trigger.click();
  await page.locator("#guide-done").press("Enter");
  await expect(trigger).toBeFocused();
  await expect(page.locator("#text")).toHaveText("ab");
  for (const language of ["ru", "de", "zh"]) {
    await page.locator("#preferences").click();
    await page.locator("#language").selectOption(language);
    await page.locator("#back").click();
    await trigger.click();
    await expect(page.locator("#guide-title")).not.toHaveText("Scan guide");
    for (const [i, paragraph] of english.entries()) {
      await expect(guideText.nth(i)).not.toHaveText(paragraph);
    }
    expect(await page.locator("#guide").evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(
      true,
    );
    await page.keyboard.press("Escape");
    await expect(trigger).toBeFocused();
    await expect(page.locator("#text")).toHaveText("ab");
    await expect(page.locator("#cells")).toHaveText("⠁⠃");
  }
});

// Read the real rendered pixels across the indicator, avoiding glyphs. Pausing
// the browser's own transition makes the midpoint deterministic on slow CI.
async function checkIndicator(page, progress) {
  const mode = page.locator("#mode");
  await mode.evaluate((element, ratio) => {
    const transition = element
      .getAnimations({ subtree: true })
      .find((animation) => animation.transitionProperty === "transform");
    if (!transition) throw new Error("Missing reader switch transition");
    transition.pause();
    transition.currentTime = Number(transition.effect.getTiming().duration) * ratio;
  }, progress);
  const png = await mode.screenshot();
  return page.evaluate(async (base64) => {
    const image = await globalThis.createImageBitmap(
      new globalThis.Blob([Uint8Array.fromBase64(base64)], { type: "image/png" }),
    );
    const context = new globalThis.OffscreenCanvas(image.width, image.height).getContext("2d");
    context.drawImage(image, 0, 0);
    return [0.16, 0.5, 0.84].map(
      (x) => context.getImageData(Math.round(image.width * x), 10, 1, 1).data[0] < 100,
    );
  }, png.toString("base64"));
}

test("the pill moves, the labels stay fixed, and reduced motion skips both transitions", async ({
  page,
}) => {
  await open(page);
  await page.emulateMedia({ reducedMotion: "no-preference", colorScheme: "light" });
  const start = await page.locator("#mode span").first().boundingBox();
  await page.locator("#mode").evaluate((element) => {
    element.querySelector('[value="signs"]').click();
    for (const transition of element.getAnimations({ subtree: true })) transition.pause();
  });
  expect(await checkIndicator(page, 0)).toEqual([true, false, false]);
  expect(await checkIndicator(page, 0.19)).toEqual([false, true, false]);
  expect(await checkIndicator(page, 0.998)).toEqual([false, false, true]);
  expect(await page.locator("#mode span").first().boundingBox()).toEqual(start);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.locator("[name=reader][value=document]").press("Space");
  for (const id of ["mode", "art"])
    expect(
      await page
        .locator("#" + id)
        .evaluate((el) => globalThis.getComputedStyle(el, "::after").transitionDuration),
    ).toBe("0s");
});

async function importSheet(page, kind = "full") {
  const image = await page.evaluate((kind) => {
    const canvas = globalThis.document.createElement("canvas");
    canvas.width = 480;
    canvas.height = 640;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#38484d";
    ctx.fillRect(0, 0, 480, 640);
    if (kind !== "blank") {
      ctx.fillStyle = "#f7f6ed";
      const left = { partial: -35, border: 2, full: 50 };
      ctx.fillRect(left[kind], 70, 380, 500);
    }
    return canvas.toDataURL().split(",")[1];
  }, kind);
  await page.locator("#file").setInputFiles({
    name: "sheet.png",
    mimeType: "image/png",
    buffer: Buffer.from(image, "base64"),
  });
  await expect(page.locator("#preview")).toBeVisible();
}

test("a clear outline is only a draft until applied, rotates with edits and resets to the full image", async ({
  page,
}) => {
  await open(page);
  await importSheet(page);
  await expect(page.locator("#edge-status")).toHaveAttribute("data-state", "accepted");
  await expect(page.locator("#edge-prompt")).toBeHidden();
  const overlay = page.locator("#outline");
  await expect(overlay).toHaveAttribute("data-preview", "suggested");
  await expect(overlay.locator("span:visible")).toHaveCount(4);
  await expect(overlay.locator("path")).toHaveCSS("fill", "none");
  await expect(overlay.locator("polygon")).toHaveCSS("stroke-dasharray", "none");
  await expect(overlay.getByRole("button")).toHaveCount(0);
  const suggestion = await overlay.locator("polygon").getAttribute("points");
  const scan = async () => {
    await page.locator("#scan").click();
    await expect(page.locator("#result")).toBeVisible();
    const corners = await page.evaluate(() => globalThis.scans.at(-1).corners);
    await page.locator("#edit").click();
    return corners;
  };
  expect(await scan()).toBeNull();
  await page.locator("#adjust").press("Enter");
  await expect(page.locator("#review")).toHaveAttribute("data-outline", "suggested");
  await expect(overlay.locator("polygon")).toHaveAttribute("points", suggestion);
  await expect(overlay.locator("span:visible")).toHaveCount(0);
  await expect(overlay.locator("path")).not.toHaveCSS("fill", "none");
  await expect(page.locator("#scan")).toBeHidden();
  await expect(page.locator("#done")).toHaveText("Apply");
  await page.getByRole("button", { name: "Keep original" }).press("Enter");
  await expect(page.locator("#outline")).toBeHidden();
  await page.locator("#adjust").press("Enter");
  await page.locator("#preview-outline").press("Enter");
  await expect(page.getByRole("button", { name: "Top left corner" })).toBeFocused();
  await page.keyboard.press("Shift+ArrowRight");
  await page.locator("#done").press("Enter");
  await expect(overlay).toHaveAttribute("data-preview", "applied");
  await expect(overlay.locator("path")).toHaveCSS("fill", "none");
  const points = await scan();
  expect(points[0].x).toBeCloseTo(50 / 480 + 0.05, 2);
  await page.locator("#rotate").click();
  expect((await scan())[1]).toEqual({ x: 1 - points[0].y, y: points[0].x });
  await page.locator("#adjust").click();
  await page.locator("#reset-corners").click();
  await page.locator("#done").click();
  await expect(overlay).toBeHidden();
  expect(await scan()).toBeNull();
});

test("uncertain outlines appear before editing and need confirmation, with accessible warnings at 320 px", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 720 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await open(page);
  await importPhoto(page);
  await expect(page.locator("#edge-status")).toHaveAttribute("data-state", "review");
  const overlay = page.locator("#outline");
  await expect(overlay).toHaveAttribute("data-preview", "uncertain");
  await expect(overlay.locator("span:visible")).toHaveCount(4);
  await expect(overlay.locator("path")).toHaveCSS("fill", "none");
  await expect(overlay.locator("polygon")).not.toHaveCSS("stroke-dasharray", "none");
  const prompt = page.locator("#edge-prompt");
  await expect(prompt).toBeVisible();
  await expect(page.locator("#adjust")).toHaveAccessibleDescription(
    "Bottom right is estimated. Full photo selected.",
  );
  await check(page);
  const before = await overlay.locator("polygon").getAttribute("points");
  await page.locator("#adjust").press("Enter");
  await expect(overlay.locator("polygon")).toHaveAttribute("points", before);
  await expect(page.locator("#preview-outline")).toBeHidden();
  await expect(prompt).toBeHidden();
  await expect(page.getByRole("button", { name: "Top left corner" })).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Escape");
  await expect(overlay).toHaveAttribute("data-preview", "uncertain");
  await expect(prompt).toBeVisible();
  await expect(overlay.locator("polygon")).toHaveAttribute("points", before);
  await page.locator("#adjust").press("Enter");
  await expect(page.locator("#review")).toHaveAttribute("data-outline", "uncertain");
  await expect(page.locator("#outline polygon")).not.toHaveCSS("stroke-dasharray", "none");
  await expect(page.locator("#done")).toHaveAccessibleDescription(/Bottom right.*Check/);
  const uncertain = overlay.locator("button.uncertain");
  await expect(uncertain).toHaveAccessibleName("Bottom right corner");
  await page.keyboard.press("Tab");
  await expect(uncertain).toHaveAttribute("aria-pressed", "false");
  await expect(overlay.locator('[aria-pressed="true"]')).toHaveAccessibleName("Top right corner");
  await check(page);
  for (const language of ["ru", "de", "zh"]) {
    await page.locator("#preferences").click();
    await page.locator("#language").selectOption(language);
    await page.locator("#back").click();
    await expect(page.locator("#done")).not.toHaveText("Apply");
    await expect(page.locator("#undo-crop")).not.toHaveText("Keep original");
    await expect(page.locator("#edge-status")).not.toContainText("Check");
    expect(await page.locator("#review").evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(
      true,
    );
  }
  await page.locator("#undo-crop").click();
  await expect(page.locator("#outline")).toBeHidden();
  await expect(prompt).toBeHidden();
  await page.locator("#scan").click();
  await expect(page.locator("#result")).toBeVisible();
  expect(await page.evaluate(() => globalThis.scans[0].corners)).toBeNull();
});

test("blank and clipped photos allow manual adjustment without offering a crop", async ({
  page,
}) => {
  await open(page);
  for (const kind of ["blank", "partial", "border"]) {
    await importSheet(page, kind);
    await expect(page.locator("#edge-status")).toHaveAttribute("data-state", "rejected");
    await expect(page.locator("#edge-prompt")).toBeHidden();
    await expect(page.locator("#adjust")).toHaveAccessibleDescription(
      "No clear outline. Use the full photo or adjust corners.",
    );
    await expect(page.locator("#outline")).toBeHidden();
    await page.locator("#adjust").click();
    await expect(page.locator("#preview-outline")).toBeHidden();
    if (kind === "border") {
      await expect(page.locator("#edge-status")).toContainText("all four in view");
      await page.keyboard.press("ArrowRight");
      await page.keyboard.press("Escape");
      await expect(page.locator("#edge-status")).toContainText("Use the full photo");
      await page.locator("#scan").click();
      await expect(page.locator("#result")).toBeVisible();
      expect(await page.evaluate(() => globalThis.scans.at(-1).corners)).toBeNull();
      await page.locator("#edit").click();
      await page.locator("#adjust").click();
    }
    await page.keyboard.press("ArrowRight");
    await page.locator("#done").click();
    await page.locator("#scan").click();
    await expect(page.locator("#result")).toBeVisible();
    expect(await page.evaluate(() => globalThis.scans.at(-1).corners[0])).toEqual({
      x: 0.01,
      y: 0,
    });
    await page.locator("#again").click();
  }
});

// Hold a reply in the browser to exercise races deterministically. Production
// worker modules and the real detector are used by the tests above.
test("a late outline cannot replace edits or a new photo, run with OCR, or start on signs", async ({
  page,
}) => {
  await page.clock.install({ time: new Date("2026-01-01T00:00:00Z") });
  await page.clock.pauseAt(new Date("2026-01-01T00:00:05Z"));
  await page.addInitScript(() => {
    const jobs = (globalThis.jobs = []);
    globalThis.Worker = class {
      postMessage(input, transfer) {
        this.bounded =
          Math.max(input.width, input.height) <= 640 && transfer[0] === input.data.buffer;
        jobs.push(this);
      }
      terminate() {
        this.stopped = true;
      }
      reply() {
        this.onmessage({
          data: {
            status: "accepted",
            accepted: true,
            corners: [
              { x: 0.1, y: 0.1 },
              { x: 0.9, y: 0.1 },
              { x: 0.9, y: 0.9 },
              { x: 0.1, y: 0.9 },
            ],
          },
        });
      }
    };
  });
  await open(page);
  const pending = async () => {
    await importPhoto(page);
    await expect(page.locator("#edge-status")).toHaveAttribute("data-state", "pending");
    expect(await page.evaluate(() => globalThis.jobs.at(-1).bounded)).toBe(true);
  };
  const stopped = async () =>
    expect(await page.evaluate(() => globalThis.jobs.every((job) => job.stopped))).toBe(true);
  await pending();
  await page.locator("#adjust").press("Enter");
  await page.keyboard.press("Shift+ArrowRight");
  await page.evaluate(() => globalThis.jobs[0].reply());
  await expect(page.locator("#position")).toContainText("5% across");
  await expect(page.locator("#preview-outline")).toBeHidden();
  await page.locator("#done").press("Enter");
  await page.locator("#scan").press("Enter");
  await expect(page.locator("#result")).toBeVisible();
  expect(await page.evaluate(() => globalThis.scans[0].corners[0])).toEqual({ x: 0.05, y: 0 });
  await page.locator("#again").press("Enter");

  await pending();
  await page.locator("#rotate").press("Enter");
  expect(await page.evaluate(() => globalThis.jobs[1].stopped)).toBe(true);
  await importSheet(page);
  await expect.poll(() => page.evaluate(() => globalThis.jobs.length)).toBe(4);
  expect(await page.evaluate(() => globalThis.jobs[2].stopped)).toBe(true);
  await page.evaluate(() => globalThis.jobs[2].reply());
  await expect(page.locator("#edge-status")).toHaveAttribute("data-state", "pending");
  await page.locator("#scan").press("Enter");
  await stopped();
  await expect(page.locator("#result")).toBeVisible();
  expect(await page.evaluate(() => globalThis.scans[1].corners)).toBeNull();
  await page.locator("#again").press("Enter");

  await pending();
  await page.locator("#retake").press("Enter");
  await stopped();
  await pending();
  await page.clock.fastForward(700);
  await expect(page.locator("#edge-status")).toHaveAttribute("data-state", "pending");
  await page.clock.fastForward(1300);
  await stopped();
  await expect(page.locator("#edge-status")).toHaveAttribute("data-state", "rejected");
  await expect(page.locator("#edge-status")).toHaveText(
    "Couldn’t check edges. Set corners manually.",
  );
  await page.locator("#retake").press("Enter");
  await pending();
  await page.getByRole("radio", { name: "Document" }).press("ArrowRight");
  await stopped();
  await page.locator("#retake").press("Enter");
  await importPhoto(page);
  await expect(page.locator("#adjust")).toBeHidden();
  expect(await page.evaluate(() => globalThis.jobs.length)).toBe(7);
  await page.getByRole("radio", { name: "Signs" }).press("ArrowLeft");
  await expect(page.locator("#edge-status")).toHaveAttribute("data-state", "pending");
  await page.evaluate(() => {
    Object.defineProperty(globalThis.document, "hidden", { value: true, configurable: true });
    globalThis.document.dispatchEvent(new Event("visibilitychange"));
  });
  await stopped();
  await expect(page.locator("#edge-status")).toHaveAttribute("data-state", "cancelled");
  await expect(page.locator("#edge-status")).toHaveText(
    "Couldn’t check edges. Set corners manually.",
  );
  await page.evaluate(() => {
    Object.defineProperty(globalThis.document, "hidden", { value: false });
    globalThis.document.dispatchEvent(new Event("visibilitychange"));
  });
  await expect(page.locator("#edge-status")).toHaveAttribute("data-state", "pending");
  await page.evaluate(() => globalThis.jobs.at(-1).reply());
  await expect(page.locator("#edge-status")).toHaveAttribute("data-state", "accepted");
});

test("review keeps the translation through browser history, code changes and cancelled edits", async ({
  page,
}) => {
  await page.goto("/");
  await open(page);
  await importPhoto(page);
  await page.locator("#rotate").press("Enter");
  await page.locator("#scan").press("Enter");
  await page.locator("#edit").press("Enter");
  await expect(page.locator("#preview")).toHaveAccessibleName(/90°/);
  await page.locator("#adjust").press("Enter");
  await page.keyboard.press("ArrowRight");
  await page.goBack();
  await expect(page.locator("#adjust")).toBeFocused();
  await expect(page.locator("#return")).toBeVisible();
  await page.goForward();
  await expect(page.locator("#corners")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator("#adjust")).toBeFocused();
  await page.locator("#code").selectOption("russian");
  await page.locator("#return").press("Enter");
  await expect(page.locator("#text")).toHaveText("аб");
  await expect(page.locator("#title")).toBeFocused();
  expect(await page.evaluate(() => globalThis.scans.length)).toBe(1);
  for (const control of ["page-side", "rotate", "done"]) {
    await page.locator("#edit").click();
    if (control === "page-side") await page.locator("#page-side").selectOption("double");
    else {
      if (control === "done") {
        await page.locator("#adjust").click();
        await page.locator("#reset-corners").click();
        await page.getByRole("button", { name: "Top left corner" }).press("ArrowRight");
      }
      await page.locator("#" + control).press("Enter");
    }
    await expect(page.locator("#return")).toBeHidden();
    await expect(page.locator("#cells")).toBeEmpty();
    await page.locator("#scan").click();
  }
  expect(await page.evaluate(() => globalThis.scans.length)).toBe(4);
  await page.goto("/");
  await page.goBack();
  await expect(page.locator("#cells")).toBeEmpty();
  await expect(page.locator("#preview")).toHaveAttribute("width", "1");
});

test("walkthrough selection applies to one scan and offline downloads wait for reconnection", async ({
  page,
  context,
}) => {
  await open(page);
  for (const mode of ["signs", "document"]) {
    await page.goto("/");
    await page.locator("#tab-" + mode).press("Enter");
    await page.locator("#modes .open-app").press("Enter");
    await expect(page.locator("#mode :checked")).toHaveValue(mode);
    await expect(page).toHaveURL(/\/app\/$/);
    await importPhoto(page);
    await context.setOffline(true);
    await expect(page.locator("#readiness")).toContainText("needs a connection");
    await expect(page.locator("#scan")).toBeDisabled();
    await context.setOffline(false);
    await expect(page.locator("#scan")).toBeEnabled();
    await page.locator("#scan").click();
    await page.locator("#again").click();
    await expect(page.locator("#mode :checked")).toHaveValue("document");
  }
});

test("copy and share failures stay at the action row on a long expanded result", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => {
    const deny = async () => {
      throw new Error("denied");
    };
    Object.defineProperty(navigator, "clipboard", { value: { writeText: deny } });
    Object.defineProperty(navigator, "share", { value: deny });
  });
  await open(page);
  await importPhoto(page);
  await page.locator("#scan").click();
  await page.locator("#raw summary").click();
  await page.locator("#cells").evaluate((el) => (el.textContent = "⠃⠃⠃\n".repeat(90)));
  for (const id of ["text", "cells"]) {
    const feedback = page.locator("#" + id + "-feedback");
    for (const action of ["copy", "share"]) {
      const button = page.locator("[data-" + action + '="' + id + '"]');
      await button.press("Enter");
      await expect(feedback).toHaveText(action === "copy" ? /selected/ : /share/);
      await expect(feedback).toBeInViewport({ ratio: 1 });
      await expect(button).toBeInViewport();
      await expect(button).toBeFocused();
    }
  }
});
