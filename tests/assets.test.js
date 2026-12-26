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
  "sign-start.webp": "17796177624a23887411e05d388f06535b6709d0461317f918daecef79618b2b",
  "sign-review.webp": "92cb5b4423c95b9036aed1922d376f4cb12873c413987004de85cc613d53991d",
  "sign-result.webp": "22c555b9090693897d7d311d00f617c3ba13cd065c8dba0703ccca7d9c5b3394",
  "document-start.webp": "627ae8919bc94aab6157fa0ffbe4dfa0d35a8b74de4bb1d9293f9de61f105458",
  "document-review.webp": "f7eecca1f9a20cc881a5ad095a851765ae875130625489ef7bc66a07f870a64e",
  "document-result.webp": "abc1075098882062dab6c59aba7b33fe2dec7357ba876ceefa010bdc84247f0b",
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
