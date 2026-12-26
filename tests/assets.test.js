import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";

function assetHash(path) {
  const file = readFileSync(new URL(`../site/assets/${path}`, import.meta.url));
  return createHash("sha256").update(file).digest("hex");
}

test("the GitHub icon is the original artwork", () => {
  assert.equal(
    assetHash("icons/github-invertocat.svg"),
    "b5e2f4b3f953f075de7016faa952d6ce3ec7492aa7b32408505ec25857962d89",
  );
});

test("the share card matches the reviewed browser illustration", () => {
  assert.equal(
    assetHash("images/debrailler-social.png"),
    "0c551ba15062f3b4242e22981d94babdfb19d038a31484ff1db941f41ed43fa9",
  );
});

const screens = {
  "sign-start.webp": "7320bbe3c449634961301f3a15975acfd7d5e93cfecc4f8e4529dacc89e5ade9",
  "sign-review.webp": "f7d93bf588759b25ecd50da5050bbf1e793dac6fddcd8ba073272b833c2e70f6",
  "sign-result.webp": "9f79e4ca0ef71bed6a862f2a526435e712e5809eb02379e12d1c6b94054c5820",
  "document-start.webp": "fa20456895f857b982c25994a714a09cc652dbcbb19b22839de8bd1e81c71b01",
  "document-review.webp": "6d5939b26c3620ac77d9302e968a4d8f27396ce80aeb824d4802f3ee8eade0ba",
  "document-result.webp": "20b9fb95363a7c21439fb9f9ba742b0fb7d1dd63199e778d4f70e9b9e0f302ec",
};

for (const [file, hash] of Object.entries(screens)) {
  test(`${file} matches the web app screenshot`, () => {
    assert.equal(assetHash(`images/${file}`), hash);
  });
}

const fieldPhotos = {
  "field-page.webp": "b11d4718669ea07549817c6953033d26f7f64b598d9caf9318431e1bede6f772",
  "field-austin.webp": "ef5413a45677e93a8d86674c3233199cb98597aa0e4b87405e18c335195b9bcc",
  "field-canberra.webp": "369bc6c1b75d22582b0b74ffdc2152ba3cf104951d90af1aab4c020610a4ee52",
  "field-lugo.webp": "e185441b05ec41d23591e64dcf2afd7e8992bff455114272cc08feb38dca68ad",
};
for (const [file, hash] of Object.entries(fieldPhotos)) {
  test(`${file} matches the reviewed carousel display copy`, () => {
    assert.equal(assetHash(`images/${file}`), hash);
  });
}
