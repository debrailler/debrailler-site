import assert from "node:assert/strict";
import { expect, test } from "@playwright/test";
import { choose, fixtures, preview, scan } from "../../tests/pwa/preview.js";

// Render embossed dots from Core's synthetic ONNX test. No sample photos or model doubles.
async function photo(page, rows) {
  const data = await page.evaluate((rows) => {
    const canvas = new globalThis.OffscreenCanvas(480, 257);
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "rgb(206,198,181)";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height);
    rows.forEach((text, row) => {
      [...text].forEach((ch, col) => {
        for (let bit = 0; bit < 6; bit++) {
          if (!(ch.charCodeAt(0) & (1 << bit))) continue;
          const x = 44 + 40 * col + 16 * Math.floor(bit / 3);
          const y = (rows.length === 1 ? 108 : 40) + 72 * row + 16 * (bit % 3);
          for (let dy = -7; dy <= 7; dy++) {
            for (let dx = -7; dx <= 7; dx++) {
              const spot = (v) => Math.exp(-(dx * dx + v * v) / 10);
              const relief = Math.round(48 * spot(dy + 3) - 86 * spot(dy - 3));
              const index = ((y + dy) * canvas.width + x + dx) * 4;
              for (let i = 0; i < 3; i++) pixels.data[index + i] += relief;
            }
          }
        }
      });
    });
    ctx.putImageData(pixels, 0, 0);
    return canvas
      .convertToBlob()
      .then(async (blob) => new Uint8Array(await blob.arrayBuffer()).toBase64());
  }, rows);
  return { name: "synthetic.png", mimeType: "image/png", buffer: Buffer.from(data, "base64") };
}

test("both real readers scan synthetic images after an offline restart", async () => {
  let workerRequests = 0;
  const sockets = [];
  const app = await preview({
    candidate: true,
    beforeNavigation: async (page) => {
      const context = page.context();
      context.on("request", (request) => {
        if (request.serviceWorker()) workerRequests++;
      });
      await context.routeWebSocket("**", (ws) => {
        sockets.push(ws.url());
        ws.close();
      });
    },
  });
  try {
    let page = await app.open();
    const inputs = {
      document: ["⠁⠃⠉⠙⠑⠋⠛⠓⠊⠚", "⠅⠇⠍⠝⠕⠏⠟⠗⠎⠞", "⠥⠧⠭⠽⠵⠯⠿⠷⠮⠾"],
      signs: ["⠃⠗⠁⠊⠇⠇⠑"],
    };
    for (const [reader, rows] of Object.entries(inputs)) {
      fixtures[reader] = await photo(page, rows);
      await choose(page, reader);
      await page.locator("#prepare").click();
      await expect(page.locator("#readiness")).toContainText("ready offline", { timeout: 90000 });
    }
    const count = app.downloads.length;
    page = await app.open(true);
    for (const reader of Object.keys(inputs)) {
      const result = await scan(page, reader, false, { code: "englishUncontracted" });
      assert.equal(result.cells, inputs[reader].join("\n"));
      if (reader === "signs") assert.equal(result.text, "braille");
      else assert(result.text.startsWith("abcdefghij\nklmnopqrst\nuvxyz"));
      await page.locator("#again").click();
    }
    for (const name of ["NOTICE.txt", "source.tar.gz"]) {
      assert(
        await page.evaluate(async (file) => (await fetch("./generated/decoder/" + file)).ok, name),
      );
    }
    console.log("Service worker requests", workerRequests);
    assert(workerRequests > 0);
    assert.equal(app.downloads.length, count);
    assert.deepEqual(sockets, []);
  } finally {
    await app.close();
  }
});
