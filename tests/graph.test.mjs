// Issue #20 AC 1-2: the Street View node graph in both showroom.json files, validated in CI (unit-tests job).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { SCENES, VIEWER, validateScene, validateGraph, loadMask, parseNpy, duplicateKeys, parseEdge } from "../tools/validate_graph.mjs";

const read = (rel) => readFileSync(path.join(VIEWER, rel), "utf8");
const ESTATE = JSON.parse(read("data/showroom.json"));
const ROSARY = JSON.parse(read("scenes/rosary/data/showroom.json"));
const MASK = loadMask(path.join(VIEWER, "tools"));
const clone = (x) => structuredClone(x);
const has = (errors, re) => errors.some((e) => re.test(e));

// a small valid graph on real walkable estate cells (east pool walk, x = 2.35: the committed pool_1_* stand points)
const mini = () => ({
  entryNode: "a",
  nodes: { a: [2.35, -45.4], b: [2.35, -44.0], c: [2.35, -42.0] },
  edges: [["a", "b"], ["b", "c"]],
  displays: [{ id: "x", viewNode: "c" }],
});

for (const s of SCENES) {
  test(`${s.label}: committed graph passes every rule`, () => {
    const r = validateScene(s);
    assert.deepEqual(r.errors, [], r.errors.join("\n"));
    assert.equal(r.stats.reachable, r.stats.nodes, "every node reachable from entryNode");
    if (s.label === "estate") assert.equal(r.maskUsed, "tools/walkmask.npy", "estate checks the committed walk mask");
    else assert.equal(r.maskUsed, null, "rosary: no committed rosary mask -> connectivity fallback");
  });
}

test("rosary fallback: every view_* node and every display viewNode is reachable from entryNode", () => {
  const r = validateGraph(ROSARY, { label: "rosary" });
  assert.deepEqual(r.errors, []);
  const views = Object.keys(ROSARY.nodes).filter((id) => id.startsWith("view_"));
  assert.ok(views.length >= ROSARY.displays.length, "rosary has its view nodes");
  const broken = clone(ROSARY);
  const v = views[0];
  broken.edges = broken.edges.filter((e) => !(Array.isArray(e) && e.includes(v)));   // cut the view node off
  const r2 = validateGraph(broken, { label: "rosary" });
  assert.ok(has(r2.errors, new RegExp(`orphan`)), r2.errors.join("\n"));
});

test("walk mask: .npy header and walkmask.json grid agree with build_graph.py / walk_mask.py", () => {
  assert.equal(MASK.res, 0.1); assert.equal(MASK.x0, -17); assert.equal(MASK.y0, -52);
  assert.equal(MASK.ny, 860); assert.equal(MASK.nx, 340);
  assert.ok(MASK.data.every((v) => v <= 2), "cell values are 0, 1 or 2");
  assert.throws(() => parseNpy(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10])), /not a \.npy/);
});

test("fixture: a valid mini graph passes, with the mask", () => {
  const r = validateGraph(mini(), { mask: MASK });
  assert.deepEqual(r.errors, []);
});

test("fixture: an orphan node fails (rule 2), unless listed as an allowed exception", () => {
  const g = mini(); g.nodes.lonely = [0, -40.0];
  assert.ok(has(validateGraph(g).errors, /rule 2: node "lonely" is an orphan/));
  assert.ok(!has(validateGraph(g, { allowOrphans: ["lonely"] }).errors, /rule 2/));
});

test("fixture: a dangling edge fails (rule 4)", () => {
  const g = mini(); g.edges.push(["c", "ghost"]);
  assert.ok(has(validateGraph(g).errors, /rule 4: .*"ghost" is not a node/));
});

test("fixture: links are two-way pairs or explicit one-way objects (rule 3)", () => {
  const ok = mini(); ok.nodes.d = [2.35, -40.0]; ok.edges.push({ from: "c", to: "d", oneWay: true }, { from: "d", to: "c", oneWay: true });
  assert.deepEqual(validateGraph(ok, { mask: MASK }).errors, []);
  assert.equal(validateGraph(ok).stats.oneWay, 2);
  for (const bad of [{ from: "a", to: "c" }, { from: "a", to: "c", oneWay: "yes" }, ["a"], ["a", "b", "c"], "a-b", null, ["a", "a"]]) {
    const g = mini(); g.edges.push(bad);
    assert.ok(has(validateGraph(g).errors, /rule 3/), `rejects ${JSON.stringify(bad)}`);
  }
  assert.deepEqual(parseEdge(["a", "b"]), { from: "a", to: "b", oneWay: false });
  assert.deepEqual(parseEdge({ from: "a", to: "b", oneWay: true }), { from: "a", to: "b", oneWay: true });
});

test("fixture: one-way links count only one way for reachability", () => {
  const g = mini(); g.nodes.d = [0, -40.0]; g.edges.push({ from: "d", to: "c", oneWay: true });   // d can leave, never be reached
  assert.ok(has(validateGraph(g).errors, /connectivity: node "d" is not reachable/));
});

test("fixture: ids are unique non-empty strings (rule 1), checked on the raw JSON text", () => {
  const text = '{"entryNode":"a","nodes":{"a":[0,-45.6],"b":[0,-44],"a":[0,-42]},"edges":[["a","b"]]}';
  assert.deepEqual(duplicateKeys(text), [{ path: "nodes", key: "a" }]);
  assert.ok(has(validateGraph(JSON.parse(text), { rawText: text }).errors, /rule 1: duplicate node id "a"/));
  const g = mini(); g.nodes[""] = [0, -40.0]; g.edges.push(["c", ""]);
  assert.ok(has(validateGraph(g).errors, /rule 1: node id must be a non-empty string/));
  const h = mini(); h.nodes.b = [0, "x"];
  assert.ok(has(validateGraph(h).errors, /stand point must be/));
});

test("fixture: nodes and edges off the walkable mask fail (rule 5)", () => {
  const g = mini(); g.nodes.lawn = [-12.0, -45.0]; g.edges.push(["a", "lawn"]);   // South Court lawn / beds, not a path
  const r = validateGraph(g, { mask: MASK });
  assert.ok(has(r.errors, /rule 5: node "lawn" .* cell value [02]/), r.errors.join("\n"));
  assert.ok(has(r.errors, /rule 5: edge #\d+ a -> lawn leaves the walkable mask/), r.errors.join("\n"));
  const far = mini(); far.nodes.out = [500, 500]; far.edges.push(["c", "out"]);
  assert.ok(has(validateGraph(far, { mask: MASK }).errors, /outside the walk mask/));
});

test("fixture: a missing entryNode or display viewNode fails", () => {
  const g = mini(); g.entryNode = "nope"; g.displays[0].viewNode = "gone";
  const e = validateGraph(g).errors;
  assert.ok(has(e, /entryNode "nope" is not a node/)); assert.ok(has(e, /viewNode "gone" is not a node/));
});

test("in-memory break of the real estate graph: orphan + dangling edge fail, original still passes", () => {
  const g = clone(ESTATE);
  g.nodes.orphan_probe = clone(g.nodes[g.entryNode]);
  g.edges.push([g.entryNode, "missing_probe"]);
  const e = validateGraph(g, { mask: MASK, label: "estate-broken" }).errors;
  assert.ok(has(e, /rule 2: node "orphan_probe" is an orphan/), e.join("\n"));
  assert.ok(has(e, /rule 4: .*"missing_probe" is not a node/), e.join("\n"));
  assert.deepEqual(validateGraph(ESTATE, { mask: MASK }).errors, []);
});

test("AC 1: one graph, no teleportDots, main.js reads DATA.nodes / DATA.edges with no hard-coded hop names or coordinates", () => {
  for (const D of [ESTATE, ROSARY]) assert.ok(!("teleportDots" in D), "no parallel hop list");
  const src = read("main.js");
  assert.match(src, /DATA\.nodes/); assert.match(src, /DATA\.edges/);
  const literals = new Set([...src.matchAll(/'([^'\\\n]*)'|"([^"\\\n]*)"/g)].map((m) => m[1] ?? m[2]));
  for (const D of [ESTATE, ROSARY]) {
    const named = Object.keys(D.nodes).filter((id) => literals.has(id));
    assert.deepEqual(named, [], "node ids appear as string literals in main.js");
  }
  assert.ok(!/teleportDots/.test(src));
});

test("AC 4-5 / 7 static guards in main.js: no auto-rotate, no pan, no innerHTML, cursor is a runtime mesh", () => {
  const src = read("main.js");
  assert.ok(!/autoRotate\s*[:=]\s*true/.test(src), "autoRotate never true");
  assert.ok(!/enablePan\s*[:=]\s*true/.test(src), "pan never enabled");
  assert.ok(!/innerHTML|insertAdjacentHTML|outerHTML/.test(src), "DOM text only");
  assert.match(src, /new THREE\.RingGeometry\(/, "cursor ring built in JS");
  assert.ok(!/new THREE\.Raycaster\(\)[\s\S]{0,400}intersectObjects?\(/.test(src), "no mesh-raycast engage");
});
