import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const html = fs.readFileSync(new URL("../index.html", import.meta.url), "utf8");
const css = fs.readFileSync(new URL("../style.css", import.meta.url), "utf8");

test("Displays list and tour caption announce updates via aria-live", () => {
  assert.match(html, /<ol[^>]*id="list"[^>]*aria-live="polite"/);
  assert.match(html, /<div[^>]*class="cap"[^>]*aria-live="polite"/);
});

test("Displays list and tour bar buttons have visible focus-visible ring", () => {
  assert.match(css, /#list li button:focus-visible/);
  assert.match(css, /#tour button:focus-visible/);
  assert.match(css, /\.btn:focus-visible/);
});
