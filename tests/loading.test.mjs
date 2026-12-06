import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const html = fs.readFileSync(new URL("../index.html", import.meta.url), "utf8");
const css = fs.readFileSync(new URL("../style.css", import.meta.url), "utf8");

test("loading overlay and progress bar exist and respect prefers-reduced-motion", () => {
  assert.match(html, /id="loadingOverlay"/);
  assert.match(html, /id="loadingFill"/);
  assert.match(css, /#loadingOverlay/);
  assert.match(css, /prefers-reduced-motion:\s*reduce/);
});
