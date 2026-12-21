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

const screens = {
  "document-start.webp": "c96f705b3db9c48e7b5d9a12c9ca9005a764080c315ec6595e3513e20fc380c0",
  "document-review.webp": "bd5da0ab15b07295c2ae1f14f3ffc1ca5c6d2c5f6f4cd76f5d745529b0eeb1c1",
  "document-result.webp": "71b32df2369b1d83217227d3d22e19f26eae650512ae76edf5589f1e8c8edbc8",
  "sign-start.webp": "3acd6a062a669a48b95fc2ce1e2198bcc15b1b5285ce91f34dce4e646d2a291e",
  "sign-review.webp": "5f873d63a38b38c2e84eb3606a9add9bba88ad4ae7c5ad28336934ea5b431785",
  "sign-result.webp": "3c356a8bad6fdddc0e6e44f60cd65e2067312cb9407b68f72bda13973621abfc",
};

for (const [file, hash] of Object.entries(screens)) {
  test(`${file} matches the reviewed app screenshot`, () => {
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
