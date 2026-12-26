import { expect, test } from "@playwright/test";

const home = "https://debrailler.heyimjenya.dev/";
test.use({ javaScriptEnabled: false });

test("the sitemap lists only indexable canonical pages and internal links resolve", async ({
  page,
  request,
}) => {
  const robots = await request.get("/robots.txt");
  expect((await robots.text()).trim()).toBe("Sitemap: " + home + "sitemap.xml");
  const sitemap = await request.get("/sitemap.xml");
  const urls = await page.evaluate(
    (xml) => {
      const doc = new globalThis.DOMParser().parseFromString(xml, "application/xml");
      const namespace = "http://www.sitemaps.org/schemas/sitemap/0.9";
      return Array.from(doc.getElementsByTagNameNS(namespace, "loc"), (el) => el.textContent);
    },
    await sitemap.text(),
  );
  expect(urls).toEqual([home]);

  const ids = new Map();
  const links = [];
  for (const path of ["/", "/privacy/", "/support/"]) {
    const canonical = new URL(path, home).href;
    await page.goto(path);
    await expect(page.locator("head link[rel=canonical]")).toHaveAttribute("href", canonical);
    await expect(page.locator("head meta[name=description]")).toHaveAttribute(
      "content",
      /Debrailler/,
    );
    const directives = await page
      .locator("meta[name=robots]")
      .evaluateAll((tags) => tags.map((tag) => tag.content).join(","));
    expect(/\b(noindex|none)\b/i.test(directives)).toBe(!urls.includes(canonical));
    ids.set(path, await page.locator("[id]").evaluateAll((items) => items.map((item) => item.id)));
    links.push(
      ...(await page
        .locator("a[href]")
        .evaluateAll((items) =>
          items
            .filter((a) => a.origin === globalThis.location.origin)
            .map((a) => [a.pathname, a.hash.slice(1)]),
        )),
    );
  }
  for (const [path, fragment] of links) {
    if (path === "/app/" || path.startsWith("/assets/")) {
      expect((await request.head(path)).ok(), path).toBe(true);
    } else {
      expect(ids.has(path), path).toBe(true);
      if (fragment) expect(ids.get(path)).toContain(fragment);
    }
  }
});

test("search and sharing metadata describe the static homepage and a real local image", async ({
  page,
  request,
}) => {
  await page.goto("/");
  const title = await page.title();
  const meta = (key) =>
    page
      .locator('head meta[name="' + key + '"], head meta[property="' + key + '"]')
      .getAttribute("content");
  const description = await meta("description");
  expect(title).toMatch(/Debrailler.*Braille.*browser/);
  expect(description).toMatch(/browser.*offline after.*download/);
  const script = page.locator('head script[type="application/ld+json"]');
  expect(JSON.parse(await script.textContent())).toEqual({
    "@context": "https://schema.org",
    "@type": "WebSite",
    name: await meta("og:site_name"),
    url: home,
    inLanguage: "en",
  });
  expect(await meta("og:site_name")).toBe("Debrailler");
  expect(await meta("og:type")).toBe("website");
  expect(await meta("og:url")).toBe(home);
  expect(await meta("twitter:card")).toBe("summary_large_image");
  for (const prefix of ["og:", "twitter:"]) {
    expect(await meta(prefix + "title")).toBe(title);
    expect(await meta(prefix + "description")).toBe(description);
  }
  const image = new URL(await meta("og:image"));
  expect(image.origin).toBe(new URL(home).origin);
  expect(await meta("twitter:image")).toBe(image.href);
  expect(await meta("og:image:alt")).toMatch(/embossed sheet of Braille/);
  expect(await meta("twitter:image:alt")).toBe(await meta("og:image:alt"));
  const file = await request.get(image.pathname);
  expect(file.headers()["content-type"]).toBe(await meta("og:image:type"));
  const dimensions = await page.evaluate(async (path) => {
    const img = new globalThis.Image();
    img.src = path;
    await img.decode();
    return [img.naturalWidth, img.naturalHeight];
  }, image.pathname);
  expect(dimensions).toEqual([
    Number(await meta("og:image:width")),
    Number(await meta("og:image:height")),
  ]);
  expect(dimensions).toEqual([1200, 630]);
});

for (const prefix of ["", "debrailler-site/"]) {
  test(
    "every app link at /" + prefix + " opens the reader in this tab without a script redirect",
    async ({ page, baseURL }) => {
      const root = baseURL + prefix;
      if (prefix) {
        // Serve the same files at a nested base, keeping the browser's real document URL.
        await page.route(root + "**", async (route) => {
          const response = await route.fetch({
            url: baseURL + route.request().url().slice(root.length),
          });
          return route.fulfill({ response });
        });
      }
      for (const [path, count] of [
        ["", 4],
        ["support/", 1],
      ]) {
        await page.goto(root + path);
        const links = page.getByRole("link", { name: "Open the web app", exact: true });
        await expect(links).toHaveCount(count);
        for (let i = 0; i < count; i++) {
          const link = links.nth(i);
          await expect(link).not.toHaveAttribute("target");
          const [response] = await Promise.all([
            page.waitForResponse(root + "app/"),
            link.press("Enter"),
          ]);
          expect(response.status()).toBe(200);
          await expect(page).toHaveURL(root + "app/");
          await expect(page).toHaveTitle(/Debrailler/);
          await expect(page.locator('link[rel="manifest"]')).toHaveCount(1);
          await page.goBack();
          await expect(page).toHaveURL(root + path);
        }
      }
    },
  );
}
