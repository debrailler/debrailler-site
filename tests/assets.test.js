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
  "sign-start.webp": "82d4e2d31766b73f9d98414bf76147ba018ce559681d74cfa591f7d2cf6bb18c",
  "sign-review.webp": "89eda6442843170c1f83e3e51f1e44ebad421dbe0284468f70b3519b696030f0",
  "sign-result.webp": "822d22b88be263149d7bf5124f5b94950721a504a53a3490e5755cfe69306f45",
  "document-start.webp": "853dd964de9d0c383ed2824dec8958c4e6c4a60f88651a5edeb352a2d6c9265c",
  "document-review.webp": "2493582400159c66475765a6e0f6332ec85d4d3b60c9370c917320b729b06b13",
  "document-result.webp": "61770a2d9d00075a56b9b90f8db6b47cea132cc7c8becd4ff536f0b18462d723",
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
