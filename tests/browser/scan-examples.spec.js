import { expect, test } from "@playwright/test";

const readings = [
  "The courtyard connecting the two museums…",
  "алфавит",
  "mate",
  "Piscina De La Plaza De Santa María",
];
const titles = [
  "Garden basin in Austin",
  "Braille homework",
  "National Museum of Australia",
  "Roman pool plaque in Lugo",
];
const images = ["austin", "page", "canberra", "lugo"];

test("four selected readings, correct credits and unchanged section order", async ({ page }) => {
  await page.goto("/");
  const photos = page.getByRole("region", { name: "Braille you run into." });
  const order = await page.locator("main > section").evaluateAll((nodes) => nodes.map((n) => n.id));
  expect(order.indexOf("scan-examples")).toBe(order.indexOf("modes") + 1);
  expect(order.indexOf("languages")).toBe(order.indexOf("scan-examples") + 1);
  expect(order.indexOf("before-you-scan")).toBe(order.indexOf("comparison") + 1);
  await expect(photos.locator("h3")).toHaveText(titles);
  await expect(photos.locator(".field-line")).toHaveText(
    "There are cathedrals everywhere for those with the fingers to feel.",
  );
  await expect(photos.locator(".field-bottom, .photo-choices")).toHaveCount(0);
  await expect(photos.getByRole("button")).toHaveCount(2);
  await expect(photos.locator(".read-text")).toHaveText(readings);
  await expect(photos.locator(".photo-credit a[rel~=license]")).toHaveText([
    "CC0 1.0",
    "CC BY-SA 2.5",
    "CC BY-SA 3.0",
  ]);
  await expect(photos).not.toContainText("on Linux");
  await expect(photos).toContainText("iOS simulator");
  await expect(photos.locator("#photo-lugo .read-dots")).toContainText("⠨⠙⠑ ⠨⠇⠁ ⠨⠏⠇⠁⠵⠁");
  await expect(photos.locator("#photo-lugo .photo-credit")).toContainText("Cropped and resized");
  for (const [index, k] of images.entries()) {
    const f = photos.locator("figure").nth(index);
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
    await expect(photos.locator("[data-announcement]")).toHaveText(
      "Photo " + (index + 1) + " of 4. " + titles[index] + ". " + readings[index],
    );
    await expect(photos.locator(".photo-index")).toHaveText("0" + (index + 1) + " / 04");
    await expect(photos.locator(".photo-slide:not([inert]) .read-text")).toHaveText(
      readings[index],
    );
    await expect(photos.getByRole("figure")).toHaveCount(1);
    await expect(photos.getByRole("figure")).toHaveAccessibleName(titles[index]);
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
  await photos.getByRole("link", { name: /Enlarge photo/ }).press("ArrowLeft");
  await check(1);
  await expect(next).toBeFocused();
  await expect(photos.locator("[data-announcement]")).toContainText(readings[1]);
  const active = photos.getByRole("link", { name: /Enlarge photo/ });
  await active.focus();
  await active.press("Enter");
  await expect(page).toHaveURL(/\/assets\/images\/field-page\.webp$/);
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
  const link = photos.getByRole("link", { name: /Enlarge photo/ });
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
  const guide = page.getByRole("region", { name: "Before you scan." });
  await expect(guide.getByRole("listitem")).toHaveCount(4);
  await expect(guide.locator("details,summary")).toHaveCount(0);
  for (const phrase of [
    "Document / Book Page",
    "from the top edge",
    "Fit all four corners",
    "parallel",
    "Sign / Packaging",
    "matching Braille code",
    "Import from Photos",
    "translates offline",
  ])
    await expect(guide).toContainText(phrase);
  await expect(guide).toContainText("No connection?");
  await expect(guide).not.toContainText("In airplane mode?");
  await expect(guide.locator("img[alt='']")).toHaveCount(4);
  const photos = page.locator("#scan-examples");
  await expect(photos.locator(".read-text")).toHaveText(readings);
  await expect(photos.getByRole("figure")).toHaveCount(4);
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
