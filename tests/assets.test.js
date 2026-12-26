import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";

// Original artwork, reviewed social image, reader screenshots and field photos.
const hashes = {
  "icons/github-invertocat.svg": "b5e2f4b3f953f075de7016faa952d6ce3ec7492aa7b32408505ec25857962d89",
  "images/debrailler-social.png":
    "0c551ba15062f3b4242e22981d94babdfb19d038a31484ff1db941f41ed43fa9",
  "images/sign-start.webp": "17796177624a23887411e05d388f06535b6709d0461317f918daecef79618b2b",
  "images/sign-review.webp": "92cb5b4423c95b9036aed1922d376f4cb12873c413987004de85cc613d53991d",
  "images/sign-result.webp": "22c555b9090693897d7d311d00f617c3ba13cd065c8dba0703ccca7d9c5b3394",
  "images/document-start.webp": "627ae8919bc94aab6157fa0ffbe4dfa0d35a8b74de4bb1d9293f9de61f105458",
  "images/document-review.webp": "222d43f9ff1999ab80ba45bad781cf8d5978a3f6979f6951bb234d8524db1ce9",
  "images/document-result.webp": "13099a80d805d562843d5062b34fefec4e00d38f0f88680597fc8b3d45098922",
  "images/field-page.webp": "b11d4718669ea07549817c6953033d26f7f64b598d9caf9318431e1bede6f772",
  "images/field-austin.webp": "ef5413a45677e93a8d86674c3233199cb98597aa0e4b87405e18c335195b9bcc",
  "images/field-canberra.webp": "369bc6c1b75d22582b0b74ffdc2152ba3cf104951d90af1aab4c020610a4ee52",
  "images/field-lugo.webp": "e185441b05ec41d23591e64dcf2afd7e8992bff455114272cc08feb38dca68ad",
};

test("published artwork matches the reviewed files", () => {
  for (const [path, expected] of Object.entries(hashes)) {
    const file = readFileSync(new URL(`../site/assets/${path}`, import.meta.url));
    assert.equal(createHash("sha256").update(file).digest("hex"), expected, path);
  }
});
