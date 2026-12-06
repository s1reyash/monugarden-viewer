// Issue #21: Street View next-node arrows + floor markers. Data rules for the `markers` field in both showroom.json files, and source rules for viewer/main.js.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { VIEWER, validateGraph } from "../tools/validate_graph.mjs";

const read = (rel) => readFileSync(path.join(VIEWER, rel), "utf8");
const ESTATE = JSON.parse(read("data/showroom.json"));
const ROSARY = JSON.parse(read("scenes/rosary/data/showroom.json"));
const MAIN = read("main.js");
const d2 = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const ids = (D) => D.markers.map((m) => m.node);
const minDisplayDist = (D, n) => Math.min(...D.displays.flatMap((d) => [d2(D.nodes[n], d.position), d2(D.nodes[n], d.hotspot)]));

const ESTATE_REQUIRED = ["sgate", "court_axis_-24.8", "dfront_0", "gate", "main_-9.5", "plaza_0", "fore_door", "aisle_c"];

test("both scenes: markers are additive id rows that pass the graph validator", () => {
  for (const [label, D] of [["estate", ESTATE], ["rosary", ROSARY]]) {
    const r = validateGraph(D, { label });
    assert.deepEqual(r.errors.filter((e) => /rule 6/.test(e)), [], r.errors.join("\n"));
    assert.ok(Array.isArray(D.markers) && D.markers.length >= 8, `${label}: markers present`);
    assert.equal(D.teleportDots, undefined, "no teleportDots hop list");
    assert.equal(new Set(ids(D)).size, D.markers.length, "no repeated node");
  }
});

test("validator: bad marker rows fail (unknown node, repeat, no title, teleportDots, not an array)", () => {
  const base = () => ({ entryNode: "a", nodes: { a: [0, 0], b: [1, 0] }, edges: [["a", "b"]], displays: [] });
  const bad = (patch) => validateGraph({ ...base(), ...patch }).errors.join("\n");
  assert.match(bad({ markers: [{ node: "zz", title: "x" }] }), /rule 6.*not a node/);
  assert.match(bad({ markers: [{ node: "a", title: "x" }, { node: "a", title: "y" }] }), /rule 6.*repeats/);
  assert.match(bad({ markers: [{ node: "a" }] }), /rule 6.*title/);
  assert.match(bad({ markers: ["a"] }), /rule 6.*object/);
  assert.match(bad({ markers: { a: 1 } }), /rule 6.*array/);
  assert.match(bad({ teleportDots: [] }), /rule 6.*teleportDots/);
  assert.deepEqual(validateGraph({ ...base(), markers: [{ node: "b", title: "B" }] }).errors, []);
});

test("estate: every required marker node is marked; none is a display viewNode; each is >= 3 m from a display (one listed exception)", () => {
  for (const n of ESTATE_REQUIRED) assert.ok(ids(ESTATE).includes(n), `estate marker ${n}`);
  const viewNodes = new Set(ESTATE.displays.map((d) => d.viewNode));
  const EXCEPTION = { plaza_0: 2.3 };   // required by the issue (5.2) yet 2.30 m from KURZ: listed in the PR body
  for (const n of ids(ESTATE)) {
    assert.ok(!viewNodes.has(n), `${n} is not a viewNode`);
    const m = minDisplayDist(ESTATE, n);
    if (Object.hasOwn(EXCEPTION, n)) assert.ok(Math.abs(m - EXCEPTION[n]) < 0.01, `${n} exception distance`); else assert.ok(m >= 3, `${n} is ${m.toFixed(2)} m from a display`);
  }
});

test("rosary: markers = sgate + g_ nodes >= 3 m from every display, plaza 5-8 m south of the cross, one per mystery / reading / tower", () => {
  const titles = Object.fromEntries(ROSARY.markers.map((m) => [m.title, m.node]));
  for (const t of ["Garden entry", "Plaza", "Luminous Mysteries", "Glorious Mysteries", "Sorrowful Mysteries", "Joyful Mysteries", "Psalm 23", "John 11", "St. Joseph", "Blessed Virgin"]) assert.ok(titles[t], `rosary marker ${t}`);
  assert.equal(titles["Garden entry"], "sgate");
  const viewNodes = new Set(ROSARY.displays.map((d) => d.viewNode)), by = Object.fromEntries(ROSARY.displays.map((d) => [d.id, d]));
  for (const n of ids(ROSARY)) { assert.ok(n === "sgate" || n.startsWith("g_"), `${n} is sgate or a g_ node`); assert.ok(!viewNodes.has(n)); assert.ok(minDisplayDist(ROSARY, n) >= 3, `${n} >= 3 m from every display`); }
  const plaza = ROSARY.nodes[titles.Plaza], pd = d2(plaza, [0, 0]);
  assert.ok(plaza[1] < 0 && pd >= 5 && pd <= 8.2, `plaza ${pd.toFixed(2)} m from the cross, south`);
  const stone = { "Luminous Mysteries": "g600_luminous", "Glorious Mysteries": "g100_glorious", "Sorrowful Mysteries": "g700_sorrowful", "Joyful Mysteries": "g1200_joyful", "Psalm 23": "f234_psalm23", "John 11": "f244_john11", "St. Joseph": "t401_stjoseph", "Blessed Virgin": "t1001_bvm" };
  for (const [t, id] of Object.entries(stone)) assert.ok(d2(ROSARY.nodes[titles[t]], by[id].position) >= 3, `${t} marker >= 3 m from ${id}`);
  assert.ok(ROSARY.nodes[titles["St. Joseph"]][0] < 0 && ROSARY.nodes[titles["Blessed Virgin"]][0] > 0, "St. Joseph on the west path, Blessed Virgin on the east path");
});

test("main.js: no hard-coded neighbour list, marker ids, Blender coordinates for markers, or teleportDots; walk hook stays out of the UI", () => {
  assert.ok(!/teleportDots/.test(MAIN), "no teleportDots in main.js");
  for (const id of new Set([...ESTATE_REQUIRED, ...ids(ESTATE), ...ids(ROSARY)])) assert.ok(!MAIN.includes(`'${id}'`) && !MAIN.includes(`"${id}"`) && !MAIN.includes("`" + id + "`"), `main.js does not name marker node ${id} as a literal`);
  assert.match(MAIN, /DATA\.markers/, "markers come from DATA.markers");
  assert.match(MAIN, /ADJ\.get\(node\)/, "arrows come from the graph links");
  const ui = read("index.html") + read("style.css");
  assert.ok(!/walk=1|\?walk/.test(ui), "?walk=1 is not in index.html or style.css");
  const links = [...read("docs/VIEWER.md").matchAll(/\]\(([^)]*)\)|href=["']([^"']*)/g)].map((m) => m[1] ?? m[2]);
  assert.ok(!links.some((l) => /walk/i.test(l)), "no README link carries the walk hook");
});

test("main.js: 44 px hit boxes, 14 px disc rule, 0.22-0.28 m rest radius, 55-30 degree pinch share the nav constants", () => {
  assert.match(MAIN, /GUIDE_HIT = 44/); assert.match(MAIN, /MARK_PX = 14/); assert.match(MAIN, /MARK_R = 0\.25/); assert.match(MAIN, /MARK_CAP = 0\.45/);
  assert.match(MAIN, /NAV_FOV = \[30, 55\]/); assert.match(MAIN, /pinch\.fov0 \* pinch\.d0 \/ span\(\), NAV_FOV\[0\], NAV_FOV\[1\]/);
});
