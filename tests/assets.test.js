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
  "sign-start.webp": "334df8e7c071aedbed70821696a83e6a65ed0a40ca626d5ba1af997e711d8132",
  "sign-review.webp": "90e82795de2aede4ccdd5d9bd4488981e970bc5468b4a493a300799e53efb322",
  "sign-result.webp": "1c81d0d542fd85decbb07333bdf44bed21da3e3998be69a14e3bbe3be8617cc1",
  "document-start.webp": "1ff46234002c943214abcf7ae9bd33c56a59a3a025c43a0ee738e42df6052ad2",
  "document-review.webp": "02b1fb284ddb38b52037fe793239656be0dfb5ddec63649a495852b2e2ee8910",
  "document-result.webp": "03215a1465d705eecacd34b095411bc5971222dc833b984c37d0ca8644bb87f9",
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
