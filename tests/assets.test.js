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

const illustrations = {
  "sign-start.webp": "bc4b903c9809fd801b7a49686621a32451a1bab3e67cb69fa1f350052f41412b",
  "sign-review.webp": "30140f0a9b1bc81a3958dad2b22d46dd06ad452af25c18bcf8534a3b9026b60e",
  "sign-result.webp": "b1a26796b074af3766d41024a1d6de414b8bd452e9e4469ef00cde11ee231fd2",
  "document-start.webp": "89cbf6d88234e16696719fcb79a6eedb4676ba1e5191c83e11cfaa82e632cb62",
  "document-review.webp": "ba6fda59745a0fb8bbfe059da6d3e793ac0a0f207e6ce451e05e15765918ab81",
  "document-result.webp": "e53362ae1f2fe3196dd6ab7511ae8ee7ee7ba515fa6de9915c79c93e2b1a8ed8",
};

for (const [file, hash] of Object.entries(illustrations)) {
  test(`${file} matches the walkthrough illustration`, () => {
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
