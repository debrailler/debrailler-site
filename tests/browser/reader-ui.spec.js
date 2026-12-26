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
    return {ready:packs.has(mode),removable:packs.has(mode),bytes:9000000,cachedBytes:packs.size?1000000:0};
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
    window.scans.push({mode,rotation,corners,language,bytes:file.size});
    if (!packs.has(mode)) throw new Error("Missing reader");
    onProgress({phase:"inference",loaded:3,total:4});
    if (window.wait) await new Promise((resolve,reject) => signal.addEventListener("abort",()=>reject(signal.reason)));
    return window.empty ? {cells:"⠀"} : {cells:"⠁⠃", text:"ab", suggestion:"russian"};
  }
  export async function translate(cells) {return cells === "⠁⠃" ? "аб" : "";}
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
    const through = requests.length;
    await importPhoto(page);
    expect(await page.evaluate(() => globalThis.events)).toEqual([]);
    expect(
      await page.locator("#preview").evaluate((preview) => Math.max(preview.width, preview.height)),
    ).toBeLessThanOrEqual(960);
    await page.getByRole("button", { name: "Rotate" }).press("Enter");
    await page.getByRole("button", { name: "Adjust corners" }).press("Space");
    const topLeft = page.getByRole("button", { name: "Top left corner" });
    await expect(topLeft).toBeFocused();
    await page.keyboard.press("Shift+ArrowRight");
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
        corners: [
          { x: 0.05, y: 0.01 },
          { x: 1, y: 0 },
          { x: 1, y: 1 },
          { x: 0, y: 1 },
        ],
      },
    ]);
    await expect(page.locator("#text")).toHaveText("ab");
    await page.getByRole("button", { name: "Try Russian" }).press("Enter");
    await expect(page.locator("#text")).toHaveText("аб");
    await expect(page.locator("#text")).toHaveAttribute("lang", "ru");
    await expect(page.getByRole("combobox", { name: "Braille code" })).toHaveValue("russian");
    expect(await page.evaluate(() => globalThis.scans.length)).toBe(1);
    await page.locator("summary").press("Space");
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
        .filter(([, url]) => !url.startsWith("blob:") && !url.includes("/assets/fonts/")),
    ).toEqual([]);
  });
}

test("capture and import use distinct native pickers, failed photos are retryable", async ({
  page,
}) => {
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
  await expect(page.locator("#scan")).toBeHidden();
  await expect(page.getByRole("button", { name: "Cancel" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.locator("#status")).toHaveText("Cancelled.");
  await page.evaluate(() => {
    globalThis.wait = false;
  });
  await page.locator("#scan").click();
  await expect(page.locator("#text")).toHaveText("ab");
  await page.locator("#again").click();
  await page.locator("#remove").click();
  await page.getByRole("button", { name: "Remove reader" }).press("Enter");
  await expect(page.locator("#readiness")).toContainText("9 MB");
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
  const install = page.getByRole("button", { name: "Add to Home Screen" });
  await install.press("Enter");
  await expect(page.getByRole("dialog")).toContainText("Share");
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
    if (name === "Braille") await page.locator("summary").click();
    await page.getByRole("button", { name: "Copy " + name }).click();
    await page.getByRole("button", { name: "Share " + name }).click();
  }
  expect(await page.evaluate(() => globalThis.copied)).toEqual(["ab", "⠁⠃"]);
  expect(await page.evaluate(() => globalThis.shared)).toEqual([{ text: "ab" }, { text: "⠁⠃" }]);
});

test("capture stops the live track before recognition", async ({ page }) => {
  await page.addInitScript(() => {
    const canvas = globalThis.document.createElement("canvas");
    const stream = canvas.captureStream(1);
    globalThis.navigator.mediaDevices.getUserMedia = async () => stream;
    const track = stream.getVideoTracks()[0];
    const stop = track.stop.bind(track);
    track.stop = () => {
      globalThis.events.push("stop");
      stop();
    };
    globalThis.ImageCapture = class {
      takePhoto() {
        return new Promise((resolve) => canvas.toBlob(resolve));
      }
    };
    globalThis.HTMLVideoElement.prototype.play = async () => {};
  });
  await open(page);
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
  await page.getByRole("button", { name: "Install app" }).click();
  expect(await page.evaluate(() => globalThis.prompts)).toBe(1);
  await expect(page.locator("#install")).toBeHidden();
  await expect(page.getByRole("dialog")).toBeHidden();
});

test("removing one reader leaves shared assets and its sibling ready", async ({ page }) => {
  await open(page);
  await page.locator("#prepare").click();
  await expect(page.locator("#readiness")).toContainText("ready offline");
  const signs = page.getByRole("radio", { name: "Signs" });
  await signs.check();
  await expect(page.locator("#readiness")).toContainText("Signs reader · 8 MB");
  await expect(page.locator("#remove")).toBeHidden();
  await page.locator("#prepare").click();
  await expect(page.locator("#readiness")).toContainText("Signs reader ready offline");
  await page.locator("#remove").click();
  await page.getByRole("button", { name: "Remove reader" }).click();
  await expect(page.locator("#readiness")).toContainText("Signs reader · 8 MB");
  await expect(page.locator("#remove")).toBeHidden();
  await page.getByRole("radio", { name: "Document" }).check();
  await expect(page.locator("#readiness")).toContainText("Document reader ready offline");
});

test("camera denial returns to the native picker and import controls", async ({ page }) => {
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
  await expect(page.getByRole("button", { name: "Take photo" })).toBeVisible();
  await importPhoto(page);
  await expect(page.getByRole("alert")).toBeEmpty();
});

test("a dragged page corner follows rotation and page exit clears image and result", async ({
  page,
}) => {
  await open(page);
  await importPhoto(page);
  await page.locator("#adjust").click();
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
