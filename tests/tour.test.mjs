// Clearer navigation: guided tour bar (step counter + stop name, Prev / Guide me / Next, Auto, Walk, Labels), minimap, and
// path stops that no longer look like displays. Pure logic from viewer/tour.js runs here; main.js / index.html / style.css get source checks.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { VIEWER } from "../tools/validate_graph.mjs";
import { tourOrder, stepIndex, autoTick, nearestStop, caption, mapFrame, bearing, pickOnMap, AUTO_S, NEAR_STOP_M, MAP_PICK_PX } from "../tour.js";

const read = (rel) => readFileSync(path.join(VIEWER, rel), "utf8");
const ESTATE = JSON.parse(read("data/showroom.json"));
const ROSARY = JSON.parse(read("scenes/rosary/data/showroom.json"));
const MAIN = read("main.js"), HTML = read("index.html"), CSS = read("style.css");
const byIdOf = (D) => Object.fromEntries(D.displays.map((d) => [d.id, { ...d, title: d.title ?? d.label }]));

test("tour order: `tour` array when given (unknown and repeated ids dropped), else displays[] order", () => {
  for (const D of [ESTATE, ROSARY]) assert.deepEqual(tourOrder(D), D.displays.map((d) => d.id));
  const D = { displays: [{ id: "a" }, { id: "b" }, { id: "c" }], tour: ["c", "zz", "a", "c", 5] };
  assert.deepEqual(tourOrder(D), ["c", "a"]);
  assert.deepEqual(tourOrder({ ...D, tour: ["nope"] }), ["a", "b", "c"], "an all-bad tour falls back to displays[]");
  assert.deepEqual(tourOrder({}), []);
});

test("Prev / Next: wrap at both ends; with nothing open Next = first and Prev = last", () => {
  const o = ["a", "b", "c"];
  assert.equal(stepIndex(o, null, 1), "a"); assert.equal(stepIndex(o, null, -1), "c");
  assert.equal(stepIndex(o, "a", 1), "b"); assert.equal(stepIndex(o, "c", 1), "a"); assert.equal(stepIndex(o, "a", -1), "c");
  assert.equal(stepIndex(o, "unknown", 1), "a"); assert.equal(stepIndex([], null, 1), null);
});

test("Auto: moves on after AUTO_S seconds on a display, never while fading, walking or in the overview", () => {
  assert.ok(AUTO_S >= 5 && AUTO_S <= 15, "a stop stays up long enough to look at");
  let s = { on: true, t: 0, due: false };
  for (let i = 0; i < Math.round((AUTO_S - 0.5) * 10); i++) s = autoTick(s, 0.1, { viewing: true, fading: false });
  assert.equal(s.due, false, "not yet");
  s = autoTick(s, 0.6, { viewing: true, fading: false }); assert.equal(s.due, true); assert.equal(s.t, 0, "clock restarts");
  const mid = { on: true, t: AUTO_S - 0.1, due: false };
  assert.equal(autoTick(mid, 1, { viewing: true, fading: true }).due, false, "a fade holds the clock");
  assert.equal(autoTick(mid, 1, { viewing: true, fading: true }).t, mid.t);
  assert.equal(autoTick(mid, 1, { viewing: false, fading: false }).due, false, "walking or overview: no advance");
  assert.equal(autoTick({ on: false, t: 99, due: false }, 1, { viewing: true, fading: false }).due, false, "off stays off");
});

test("caption: a display, a walk on the paths and the overview each read differently", () => {
  const order = tourOrder(ESTATE), byId = byIdOf(ESTATE), d = ESTATE.displays[2];
  const v = caption({ mode: "viewing", active: d.id, order, byId, near: null });
  assert.equal(v.kind, "display"); assert.equal(v.step, `3 / ${order.length}`); assert.equal(v.title, d.title ?? d.label); assert.equal(v.sub, d.design ?? "");
  const w = caption({ mode: "nav", active: null, order, byId, near: ESTATE.markers[0] });
  assert.equal(w.kind, "walk"); assert.equal(w.title, `Near ${ESTATE.markers[0].title}`);
  assert.equal(caption({ mode: "nav", active: null, order, byId, near: null }).title, "Garden paths");
  const o = caption({ mode: "overview", active: null, order, byId, near: null });
  assert.equal(o.kind, "overview"); assert.equal(o.step, `${order.length} displays`);
  assert.equal(new Set([v.kind, w.kind, o.kind]).size, 3);
});

test("nearest path stop: within NEAR_STOP_M only, from the markers list", () => {
  for (const D of [ESTATE, ROSARY]) {
    for (const m of D.markers) assert.equal(nearestStop(D.nodes[m.node], D.markers, D.nodes)?.node, m.node, `standing on ${m.node} names it`);
  }
  const far = [1e4, 1e4];
  assert.equal(nearestStop(far, ESTATE.markers, ESTATE.nodes), null);
  assert.ok(NEAR_STOP_M >= 8 && NEAR_STOP_M <= 20);
});

test("minimap frame: every stand point and display lands inside the square, north up, and round-trips", () => {
  for (const D of [ESTATE, ROSARY]) {
    const F = mapFrame(D, 180, 12);
    for (const p of [...Object.values(D.nodes), ...D.displays.map((d) => d.position)]) {
      const q = F.toMap(p); assert.ok(q[0] >= 11.9 && q[0] <= 168.1 && q[1] >= 11.9 && q[1] <= 168.1, `inside: ${q}`);
      const b = F.fromMap(q); assert.ok(Math.hypot(b[0] - p[0], b[1] - p[1]) < 1e-6, "round trip");
    }
    const n = F.toMap([0, 10]), s = F.toMap([0, -10]); assert.ok(n[1] < s[1], "north is up");
    const e = F.toMap([10, 0]), w = F.toMap([-10, 0]); assert.ok(e[0] > w[0], "east is right");
  }
  assert.equal(mapFrame({}, 180), null);
});

test("minimap heading and taps: bearing is compass-style; a tap near a display opens it, elsewhere picks the nearest stand point", () => {
  assert.equal(bearing(0, 1), 0); assert.ok(Math.abs(bearing(1, 0) - Math.PI / 2) < 1e-12, "east = +90°"); assert.ok(Math.abs(Math.abs(bearing(0, -1)) - Math.PI) < 1e-12);
  for (const D of [ESTATE, ROSARY]) {
    const F = mapFrame(D, 180, 12), d = D.displays[0], q = F.toMap(d.position);
    const hit = pickOnMap(F, q, D); assert.equal(hit.kind, "display");
    assert.ok(Math.hypot(...[0, 1].map((k) => F.toMap(D.displays.find((x) => x.id === hit.id).position)[k] - q[k])) <= MAP_PICK_PX);
    const nodeId = Object.keys(D.nodes).find((id) => D.displays.every((x) => { const m = F.toMap(x.position), r = F.toMap(D.nodes[id]); return Math.hypot(m[0] - r[0], m[1] - r[1]) > MAP_PICK_PX; }));
    assert.deepEqual(pickOnMap(F, F.toMap(D.nodes[nodeId]), D), { kind: "node", id: nodeId });
    assert.equal(pickOnMap(F, [-5, 20], D), null); assert.equal(pickOnMap(F, [20, 999], D), null);
  }
});

test("index.html: tour bar and phone bar carry every control, ids unique, and every $('id') in main.js exists", () => {
  for (const id of ["tour", "btnPrev", "btnGuide", "btnNext", "btnAuto", "btnWalk", "btnLabels", "tourStep", "tourTitle", "tourSub", "tourKind",
    "navbar", "btnPrevM", "btnAutoM", "btnMenuM", "btnWalkM", "btnNextM", "tourStepM", "tourTitleM", "tourKindM", "mapbox", "minimap"]) assert.match(HTML, new RegExp(`id="${id}"`), id);
  const ids = [...HTML.matchAll(/id="([^"]+)"/g)].map((m) => m[1]); assert.equal(new Set(ids).size, ids.length, "ids are unique");
  const used = new Set([...MAIN.matchAll(/\$\('([A-Za-z0-9_]+)'\)/g)].map((m) => m[1]));
  for (const pre of ["tourKind", "tourStep", "tourTitle"]) for (const s of ["", "M"]) used.add(pre + s);
  for (const id of used) assert.ok(ids.includes(id), `main.js uses #${id}`);
  assert.ok(!/<button id="btnPrev"[^>]*class="[^"]*desk/.test(HTML) && !/class="actions">[\s\S]*btnPrev[\s\S]*<\/header>/.test(HTML), "Prev / Next moved out of the header into the tour bar");
});

test("main.js: wired to tour.js; Auto stops when the viewer takes the camera; Walk, Guide me, Labels and the minimap are hooked up", () => {
  assert.match(MAIN, /from '\.\/tour\.js'/);
  assert.match(MAIN, /const ORDER = tourOrder\(DATA\)/);
  assert.match(MAIN, /stepIndex\(ORDER, want, k\)/);
  assert.match(MAIN, /updateTour\(dt\); renderer\.render/, "the tour bar updates every frame");
  assert.match(MAIN, /pointerdown', \(e\) => \{\s*if \(auto\.on\) setAuto\(false\);/, "a press on the garden stops Auto");
  assert.match(MAIN, /wheel', \(e\) => \{[^\n]*\n\s*if \(auto\.on\) setAuto\(false\);/, "the wheel stops Auto");
  assert.match(MAIN, /else if \(auto\.on && want === null && !fadePending\) setAuto\(false\)/, "Walk, Back and the overview end Auto");
  for (const w of ["$('btnGuide').onclick = guideMe", "['btnAuto', 'btnAutoM']", "['btnWalk', 'btnWalkM']", "$('btnLabels').onclick", "mapEl.addEventListener('click'", "enterNav(d.viewNode, dir, false)"]) assert.ok(MAIN.includes(w), w);
  assert.ok(!/innerHTML|insertAdjacentHTML|outerHTML/.test(MAIN + read("tour.js")), "DOM text only");
  assert.ok(!/THREE\.(CanvasTexture|Texture)\([^)]*minimap/.test(MAIN), "the minimap is a 2D canvas, not a GPU texture");
  assert.ok(!/from 'three'|document\.|window\./.test(read("tour.js")), "tour.js stays pure");
});

test("look: displays are gold headstone tags, path stops are green rings, nothing pulses", () => {
  assert.match(CSS, /\.hot \.dot\{width:12px;height:15px;border-radius:6px 6px 2px 2px;background:#e8b04a/, "display tag is a headstone");
  assert.ok(!/animation:pulse|@keyframes pulse/.test(CSS), "no pulsing beacon (it read like a place to walk to)");
  assert.match(MAIN, /new THREE\.Mesh\(unitDisc, guideMat\(0x16301f, 0\.92\)\), rim = new THREE\.Mesh\(unitRim, guideMat\(0xf7f3e3, 0\.95\)\)/, "path stop: green disc, cream ring");
  assert.match(MAIN, /mk\('div', 'dot'\)/, "the .dot element stays (headless capture reads it)");
  assert.match(CSS, /\.nolabels \.hot:not\(\.active\):not\(:hover\) \.lbl\{display:none\}/, "Labels off keeps the tags, hides the names");
});

test("phones: 5 bottom buttons >= 44 px, tour bar hidden, minimap smaller and out of the bottom bar's way", () => {
  const phone = CSS.slice(CSS.lastIndexOf("@media (max-width:700px){"));
  assert.match(phone, /#tour\{display:none\}/);
  assert.match(phone, /#navbar \.row \.btn\{pointer-events:auto;flex:1 1 0;max-width:110px;min-width:44px;min-height:44px/);
  assert.match(phone, /#mapbox\{top:66px;bottom:auto/); assert.match(phone, /#minimap\{width:104px;height:104px\}/);
  assert.match(phone, /#status\{top:auto;bottom:calc\(112px \+ env\(safe-area-inset-bottom\)\)\}/, "status sits above the taller bottom bar");
});
