import { expect, test } from "@playwright/test";

const readings = [
  "The courtyard connecting the two museums…",
  "алфавит",
  "mate",
  "Piscina De La Plaza De Santa María",
];
const images = ["austin", "page", "canberra", "lugo"];

test("the four readings retain their photo credits and local display files", async ({ page }) => {
  await page.goto("/");
  const photos = page.locator("#scan-examples");
  await expect(photos).toHaveRole("region");
  await expect(photos).toHaveAccessibleName(/Braille/);
  await expect(photos.locator(".read-text")).toHaveText(readings);
  const artwork = photos.getByRole("link", { name: /Formation, language, memory/ });
  await expect(artwork).toHaveAccessibleDescription(/Hawkeye Glenn and Lizzie Martinez/);
  await expect(artwork).toHaveAttribute(
    "href",
    "https://publicartarchive.org/art/formation-language-memory/d131be7e",
  );
  await expect(photos.getByRole("link", { name: /CC0 1\.0.*photograph/ })).toBeVisible();
  await expect(photos.locator(".photo-credit a[rel~=license]")).toHaveText([
    "CC0 1.0",
    "CC BY-SA 2.5",
    "CC BY-SA 3.0",
  ]);
  await expect(photos.locator("#photo-lugo .read-dots")).toContainText("⠨⠙⠑ ⠨⠇⠁ ⠨⠏⠇⠁⠵⠁");
  await expect(photos.locator("#photo-lugo .photo-credit")).toContainText("Cropped and resized");
  for (const [index, k] of images.entries()) {
    const f = photos.locator("figure").nth(index);
    await expect(f.locator("h3")).toHaveText(/\S/);
    await expect(f.locator(".read-text")).toHaveAttribute("lang", ["en", "ru", "en", "es"][index]);
    await expect(f.locator(".photo-open")).toHaveAttribute(
      "href",
      "assets/images/field-" + k + ".webp",
    );
    await expect(f.locator(".photo-open img")).toHaveAttribute("alt", /.+/);
    await expect(f.locator(".photo-open img")).toHaveCSS("object-fit", "contain");
  }
});

test("manual arrows, position, keyboard focus and full-size photo", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/#scan-examples");
  const photos = page.locator("#scan-examples");
  const prev = photos.getByRole("button", { name: "Previous photo" });
  const next = photos.getByRole("button", { name: "Next photo" });
  async function check(index) {
    const figure = photos.getByRole("figure");
    const title = await figure.getByRole("heading").innerText();
    const status = photos.locator("[data-announcement]");
    await expect(status).toHaveAttribute("aria-live", "polite");
    await expect(status).toHaveAttribute("aria-atomic", "true");
    await expect(status).toContainText("Photo " + (index + 1) + " of 4");
    await expect(status).toContainText(title);
    await expect(status).toContainText(await figure.locator(".read-label").textContent());
    await expect(status.locator("span")).toHaveText(readings[index]);
    await expect(status.locator("span")).toHaveAttribute(
      "lang",
      await figure.locator(".read-text").getAttribute("lang"),
    );
    await expect(photos.locator(".photo-index")).toHaveText("0" + (index + 1) + " / 04");
    await expect(photos.locator(".photo-slide:not([inert]) .read-text")).toHaveText(
      readings[index],
    );
    await expect(photos.getByRole("figure")).toHaveCount(1);
    await expect(photos.getByRole("figure")).toHaveAccessibleName(title);
    await expect(photos.getByRole("link", { name: /artwork record/ })).toHaveCount(
      index === 0 ? 1 : 0,
    );
  }
  await check(0);
  await prev.click();
  await check(3);
  await next.click();
  await check(0);
  await next.press("End");
  await check(3);
  await next.press("Home");
  await check(0);
  await next.press("ArrowRight");
  await check(1);
  await next.press("Enter");
  await check(2);
  await photos.getByRole("button", { name: /Enlarge photo/ }).press("ArrowLeft");
  await check(1);
  await expect(next).toBeFocused();
  await expect(photos.locator("[data-announcement]")).toContainText(readings[1]);
  const active = photos.getByRole("button", { name: /Enlarge photo/ });
  await active.focus();
  await active.press("Enter");
  const dialog = page.getByRole("dialog");
  await expect(dialog).toHaveAccessibleName(
    await photos.getByRole("figure").getByRole("heading").innerText(),
  );
  await expect(dialog.getByRole("link")).toHaveAttribute(
    "href",
    /\/assets\/images\/field-page\.webp$/,
  );
  await expect(dialog.getByRole("button", { name: "Close" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(active).toBeFocused();
  await active.press("Space");
  await dialog.getByRole("button", { name: "Close" }).press("Enter");
  await expect(active).toBeFocused();
});

test("phone swipe changes the photo without following the link and a tap still opens it", async ({
  browser,
  baseURL,
}) => {
  const page = await browser.newPage({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
    reducedMotion: "reduce",
  });
  await page.goto(baseURL + "#scan-examples");
  const photos = page.locator("#scan-examples");
  const link = photos.getByRole("button", { name: /Enlarge photo/ });
  await link.scrollIntoViewIfNeeded();
  const b = await link.boundingBox();
  const cdp = await page.context().newCDPSession(page);
  const touch = (type, x) =>
    cdp.send("Input.dispatchTouchEvent", {
      type,
      touchPoints: type === "touchEnd" ? [] : [{ x, y: b.y + b.height / 2 }],
    });
  for (const direction of [-1, 1]) {
    const x = b.x + b.width * (direction < 0 ? 0.76 : 0.24);
    await touch("touchStart", x);
    for (const dx of [12, 48, 100, 146]) await touch("touchMove", x + dx * direction);
    await touch("touchEnd");
    await expect(photos.locator(".photo-index")).toHaveText(direction < 0 ? "02 / 04" : "01 / 04");
    await expect(page).toHaveURL(/#scan-examples$/);
  }
  await link.tap();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("img")).toHaveAttribute("src", /field-austin\.webp$/);
  await dialog.getByRole("link").tap();
  await expect(page).toHaveURL(/\/assets\/images\/field-austin\.webp$/);
  await page.close();
});

test("all four frames are stable and static with reduced motion", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/#scan-examples");
  const root = page.locator("#scan-examples");
  await root.evaluate(async (el) => {
    await Promise.all([...el.querySelectorAll("img")].map((im) => im.decode()));
    await globalThis.document.fonts.ready;
  });
  for (const w of [320, 390, 768, 1280]) {
    await page.setViewportSize({ width: w, height: 844 });
    const start = await root.boundingBox();
    const controls = root.locator(".photo-controls");
    const relativeControls = async () => {
      const nav = await controls.boundingBox();
      const gallery = await root.boundingBox();
      return [nav.x - gallery.x, nav.y - gallery.y];
    };
    const startControls = await relativeControls();
    for (const button of await controls.getByRole("button").all()) {
      const box = await button.boundingBox();
      expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44);
    }
    for (let i = 0; i < 4; i++) {
      await root.locator("[data-next]").click();
      const stats = await root.evaluate((el) => [
        el.getBoundingClientRect().height,
        el.getAnimations({ subtree: true }).length,
        globalThis.document.documentElement.scrollWidth - globalThis.innerWidth,
      ]);
      expect(stats).toEqual([start.height, 0, 0]);
      expect(await relativeControls()).toEqual(startControls);
    }
  }
});

test("the illustrated guide and four photos work without scripts or motion", async ({
  browser,
  baseURL,
}) => {
  const page = await browser.newPage({ javaScriptEnabled: false, reducedMotion: "reduce" });
  await page.goto(baseURL);
  const guide = page.locator("#before-you-scan");
  await expect(guide.getByRole("listitem")).toHaveCount(4);
  for (const step of await guide.getByRole("listitem").all()) {
    await expect(step.getByRole("heading")).toHaveAccessibleName(/\S/);
    await expect(step.locator("p")).toHaveText(/\S/);
  }
  await expect(guide.locator("img[alt='']")).toHaveCount(4);
  const photos = page.locator("#scan-examples");
  await expect(photos.locator(".read-text")).toHaveText(readings);
  await expect(photos.getByRole("figure")).toHaveCount(4);
  await expect(photos.getByRole("link", { name: /enlarge/i })).toHaveCount(4);
  await expect(photos.locator(".photo-controls")).toBeHidden();
  for (const w of [320, 390, 768, 1280]) {
    await page.setViewportSize({ width: w, height: 880 });
    for (const section of [photos, guide]) {
      await section.scrollIntoViewIfNeeded();
      const report = await section.evaluate(async (root) => {
        const images = [...root.querySelectorAll("img")];
        await Promise.all(images.map((image) => image.decode()));
        const within = [...root.querySelectorAll("h2,h3,p,a,img,.read-dots")].every((el) => {
          const b = el.getBoundingClientRect();
          return b.left >= 0 && b.right <= globalThis.innerWidth + 0.1;
        });
        return [
          within,
          images.every((i) => i.naturalWidth > 0),
          root.getAnimations({ subtree: true }).length,
        ];
      });
      expect(report).toEqual([true, true, 0]);
    }
  }
  await page.close();
});
