// Photo mode: one switch hides every overlay so a clean frame of any stone can be captured. Off by default.
// Pure logic from viewer/photo.js runs here; main.js / index.html / style.css get source checks.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { VIEWER } from "../tools/validate_graph.mjs";
import { PHOTO_HIDE, photoFromQuery, photoKey } from "../photo.js";

const read = (rel) => readFileSync(path.join(VIEWER, rel), "utf8");
const MAIN = read("main.js"), HTML = read("index.html"), CSS = read("style.css");
const q = (s) => new URLSearchParams(s);

test("?photo: on for photo, photo=1, true, on; off by default and for anything else", () => {
  for (const s of ["?photo", "?photo=", "?photo=1", "?photo=true", "?photo=ON", "?d=mercer&photo=1"]) assert.equal(photoFromQuery(q(s)), true, s);
  for (const s of ["", "?d=mercer", "?photo=0", "?photo=false", "?photo=off", "?photos=1", "?photo=yes2"]) assert.equal(photoFromQuery(q(s)), false, s);
  assert.equal(photoFromQuery(null), false);
});

test("keys: P toggles, Esc only turns it off, modifiers and other keys do nothing", () => {
  assert.equal(photoKey({ key: "p" }, false), "toggle");
  assert.equal(photoKey({ key: "P" }, true), "toggle");
  assert.equal(photoKey({ key: "Escape" }, true), "exit");
  assert.equal(photoKey({ key: "Escape" }, false), null, "Esc does nothing when photo mode is off");
  for (const mod of ["altKey", "ctrlKey", "metaKey"]) assert.equal(photoKey({ key: "p", [mod]: true }, false), null, mod);
  for (const k of ["a", "d", "w", "s", "ArrowLeft", "ArrowRight", "o"]) assert.equal(photoKey({ key: k }, true), null, k);
});

test("style.css hides every overlay id under html.photo; each id exists (labels gets its id in main.js)", () => {
  assert.deepEqual([...PHOTO_HIDE].sort(), ["bar", "labels", "mapbox", "menu", "navbar", "status", "tilestatus", "tour"]);
  const rule = CSS.match(/([^{}]*)\{display:none!important\}\s*$/);
  assert.ok(rule, "photo rule is the last rule in style.css");
  const sels = rule[1].split("\n").pop().split(",").map((x) => x.trim());
  for (const id of PHOTO_HIDE) {
    assert.ok(sels.includes(`.photo #${id}`), `.photo #${id} hidden`);
    if (id === "labels") assert.ok(MAIN.includes("labels.domElement.id = 'labels'"), "label layer gets id labels");
    else assert.ok(HTML.includes(`id="${id}"`), `index.html has #${id}`);
  }
});

test("index.html: Photo button in the header (desktop only), off by default; the menu hint explains P, Esc and ?photo=1", () => {
  const btn = HTML.match(/<button id="btnPhoto"[^>]*>[^<]*<\/button>/);
  assert.ok(btn, "btnPhoto present");
  assert.match(btn[0], /class="btn ghost desk"/);
  assert.match(btn[0], /aria-pressed="false"/);
  const header = HTML.match(/<header id="bar">[\s\S]*?<\/header>/)[0];
  assert.ok(header.includes('id="btnPhoto"'), "button sits in the header");
  assert.match(HTML, /<li><b>Photo<\/b>[^<]*P key[\s\S]*?Esc[\s\S]*?<code>\?photo=1<\/code>/);
});

test("touch screens: a faint Exit photo button, outside every hidden overlay, shown only in photo mode and wired to turn it off", () => {
  const btn = HTML.match(/<button id="btnPhotoExit"[^>]*>[^<]*<\/button>/);
  assert.ok(btn, "btnPhotoExit present");
  assert.match(btn[0], /aria-label="Exit photo mode"/);
  for (const id of PHOTO_HIDE) {
    const m = HTML.match(new RegExp(`<([a-z]+) id="${id}"[\\s\\S]*?<\\/\\1>`));
    if (m) assert.ok(!m[0].includes("btnPhotoExit"), `not inside #${id}`);
  }
  assert.ok(!PHOTO_HIDE.includes("btnPhotoExit"));
  assert.match(CSS, /#btnPhotoExit\{display:none;/, "hidden by default");
  const touch = CSS.match(/@media \(hover:none\),\(pointer:coarse\)\{\.photo #btnPhotoExit\{display:block\}\}/);
  assert.ok(touch, "shown only in photo mode on touch screens");
  const base = CSS.match(/#btnPhotoExit\{display:none;[^}]*\}/)[0];
  assert.match(base, /opacity:\.45/, "faint");
  assert.match(base, /min-width:44px;min-height:44px/, "44 px tap target");
  assert.match(base, /top:[^;]*;right:/, "top-right corner");
  assert.ok(MAIN.includes("$('btnPhotoExit').onclick = () => setPhoto(false);"));
});

test("main.js: photo mode starts from ?photo only, hides the ground guides each frame, never writes ?photo into the link, and exposes a test hook", () => {
  assert.ok(MAIN.includes("import { photoFromQuery, photoKey } from './photo.js'"));
  assert.match(MAIN, /let photo = false;/, "off by default");
  assert.ok(MAIN.includes("setPhoto(photoFromQuery(Q));"), "start state from the link");
  assert.ok(MAIN.includes("updateGuides(); if (photo) hideGuides();"), "guides hidden after they are placed, before render");
  const hide = MAIN.match(/function hideGuides\(\) \{[\s\S]*?\n\}/)[0];
  for (const s of ["cursor.visible = false", "a.group.visible = a.hit.visible = false", "m.vis = false", "m.group.visible = false", "m.hit.visible = false"]) assert.ok(hide.includes(s), s);
  const set = MAIN.match(/function setPhoto\(on\) \{[\s\S]*?\n\}/)[0];
  assert.ok(set.includes("classList.toggle('photo', photo)"));
  assert.ok(!/searchParams\.(set|append)\(/.test(set) && !/photo=1/.test(set), "never writes photo=1 into the address");
  assert.ok(set.includes("if (!photo)") && set.includes("u.searchParams.delete('photo')"), "turning it off drops ?photo");
  assert.ok(set.includes("history.replaceState") && !set.includes("pushState"), "replaceState only");
  assert.ok(!/searchParams\.(set|append)\('photo'/.test(MAIN), "no other code writes photo into the address");
  assert.ok(MAIN.includes("const pk = photoKey(e, photo);"), "keys wired");
  assert.ok(MAIN.indexOf("const pk = photoKey(e, photo);") < MAIN.indexOf("if (mode === 'nav' && !WALK) {\n    if (/^Arrow"), "photo keys handled before nav keys");
  assert.ok(MAIN.includes("setPhoto, get photo() { return photo; }"), "window.viewer hook");
  assert.ok(MAIN.indexOf("let photo = false;") < MAIN.indexOf("const frame = "), "declared before frame can run");
});
