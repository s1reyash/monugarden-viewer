// Showroom pieces 1 and 2 (data-driven uprights, viewer/stone.js + upright.js): the specs, the drawn geometry, the granite shader, the
// pictures, the ground patches, the scan nodes they replace, and the swap how-to. No browser needed.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, statSync, existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const V = (...p) => path.join(ROOT, ...p);
const read = (f) => readFileSync(f, "utf8");
const json = (f) => JSON.parse(read(f));
const threeURL = pathToFileURL(V("vendor", "three", "three.module.js")).href;
const b64 = (src) => "data:text/javascript;base64," + Buffer.from(src).toString("base64");   // the sources hold quotes: base64 keeps a specifier whole
const U = await import(pathToFileURL(V("upright.js")).href);
const stoneSrc = read(V("stone.js")).replace(/from 'three'/g, `from '${threeURL}'`).replace(/from '\.\/cruz\.js'/g, `from '${pathToFileURL(V("cruz.js")).href}'`)
  .replace(/from '\.\/upright\.js'/g, `from '${pathToFileURL(V("upright.js")).href}'`);
const S = await import(b64(stoneSrc));
const buildsSrc = read(V("builds.js")).replace(/from 'three'/g, `from '${threeURL}'`).replace(/from '\.\/cruz\.js'/g, `from '${pathToFileURL(V("cruz.js")).href}'`)
  .replace(/from '\.\/stone\.js'/g, `from '${b64(stoneSrc)}'`);
const B = await import(b64(buildsSrc));
const THREE = await import(threeURL);
const ROWS = json(V("data", "showroom.json")).displays;
const P1 = ROWS.find((d) => d.id === "angel_wing_scan"), P2 = ROWS.find((d) => d.id === "upright_19412");
const webpSize = (f) => {   // [width, height] from the RIFF header (VP8 / VP8L / VP8X)
  const b = readFileSync(f), c = b.toString("ascii", 12, 16);
  if (c === "VP8X") return [1 + b.readUIntLE(24, 3), 1 + b.readUIntLE(27, 3)];
  if (c === "VP8L") { const v = b.readUInt32LE(21); return [1 + (v & 0x3fff), 1 + ((v >>> 14) & 0x3fff)]; }
  return [b.readUInt16LE(26) & 0x3fff, b.readUInt16LE(28) & 0x3fff];
};
const tex = () => new THREE.Texture();
const texturesFor = (b) => Object.fromEntries(Object.keys(U.uprightFiles(b)).map((k) => [k, tex()]));

test("p1: the two slots keep their ids, positions and views; names, heights and builds are the new pieces (W x D x H, inches)", () => {
  assert.equal(P1.label, "Horseshoe upright with vases"); assert.equal(P1.design, "Horseshoe upright \u00b7 Georgia Grey \u00b7 rock-pitch base \u00b7 two vases");
  assert.equal(P2.label, "Bahama Blue serpentine companion"); assert.equal(P2.design, "Companion upright \u00b7 Bahama Blue \u00b7 rock-pitch base \u00b7 two vases");
  assert.deepEqual(P1.position, [-12.45, -8.45, 0]); assert.deepEqual(P2.position, [12.45, -8.45, 0]);
  assert.equal(P1.viewNode, "view_angel_wing_scan"); assert.equal(P2.viewNode, "view_upright_19412");
  const a = P1.build, b = P2.build;
  assert.deepEqual([a.die.w, a.die.d, a.die.h, a.die.top.shape], [22, 6, 24, "horseshoe"]);
  assert.deepEqual([a.base.w, a.base.d, a.base.h, a.base.finish], [36, 12, 6, "rockpitch"]);
  assert.deepEqual([a.foundation.w, a.foundation.d, a.foundation.h], [42, 18, 4]);
  assert.equal(a.granite, "georgia_grey"); assert.equal(a.vases.length, 2);
  for (const v of a.vases) assert.deepEqual([v.shape, v.bottom, v.top, v.h], ["tapered", 4, 5, 9]);
  assert.deepEqual(a.vases.map((v) => v.x), [-14.5, 14.5]);
  assert.deepEqual([b.die.w, b.die.d, b.die.h, b.die.top.shape], [48, 8, 28, "serpentine"]);
  assert.deepEqual([b.base.w, b.base.d, b.base.h, b.base.finish, b.base.margin], [66, 14, 8, "ptpm", 2]);
  assert.equal(b.granite, "bahama_blue"); assert.equal(b.vases.length, 2);
  for (const v of b.vases) assert.deepEqual([v.shape, v.w, v.h], ["round", 6, 10]);
  assert.ok(Math.abs(P1.topZ - 30 * 0.0254) < 0.001 && Math.abs(P2.topZ - 36 * 0.0254) < 0.001, "topZ = base + die");
  assert.ok(P1.hotspot[2] > P1.topZ && P2.hotspot[2] > P2.topZ && P1.lookAt[2] < P1.topZ && P2.lookAt[2] < P2.topZ);
  assert.equal(b.front, "front.webp"); assert.equal(b.back, "back.webp"); assert.equal(a.front, "front.webp"); assert.equal(a.back, undefined, "piece 1: front etching only");
  assert.ok(!/\bfound(er|ing)\b/i.test(JSON.stringify([a, b])));
});

test("p2: a spec is checked (die on the base, vases on the base clear of the die, base on the foundation); bad ones say why", () => {
  assert.deepEqual(U.uprightProblems(P1.build), []); assert.deepEqual(U.uprightProblems(P2.build), []);
  const bad = (f) => { const b = structuredClone(P1.build); f(b); return U.uprightProblems(b).join("; "); };
  assert.match(bad((b) => { b.die.w = 40; }), /wider or deeper than the base/);
  assert.match(bad((b) => { b.vases[0].x = -17; }), /hangs over the base end/);
  assert.match(bad((b) => { b.vases[0].x = -12; }), /touches the die/);
  assert.match(bad((b) => { b.foundation.w = 30; }), /foundation is smaller/);
  assert.match(bad((b) => { b.die.top.shape = "gothic"; }), /unknown die top/);
  assert.match(bad((b) => { b.base.finish = "polished"; }), /base\.finish/);
  assert.match(bad((b) => { b.die.h = 0; }), /die\.h/);
  assert.throws(() => S.buildUpright(Object.assign(structuredClone(P1.build), { die: { w: 99, d: 6, h: 24 } }), texturesFor(P1.build)), /upright spec/);
  assert.deepEqual(U.uprightSize(P1.build), [36, 12, 30]); assert.deepEqual(U.uprightSize(P2.build), [66, 14, 36]);
});

test("p3: outlines: the horseshoe is a round head with legs, the serpentine rises from its ends to a flat crest; both closed, counter-clockwise, to the die size", () => {
  const area = (p) => { let s = 0; for (let i = 0; i < p.length; i++) { const [x0, y0] = p[i], [x1, y1] = p[(i + 1) % p.length]; s += x0 * y1 - x1 * y0; } return s / 2; };
  const h = U.uprightOutline(P1.build.die), s = U.uprightOutline(P2.build.die);
  for (const [o, d] of [[h, P1.build.die], [s, P2.build.die]]) {
    assert.ok(area(o) > 0, "counter-clockwise");
    const xs = o.map((p) => p[0]), ys = o.map((p) => p[1]);
    assert.ok(Math.abs(Math.max(...xs) - d.w / 2) < 1e-6 && Math.abs(Math.min(...xs) + d.w / 2) < 1e-6, "widest = die.w");
    assert.ok(Math.abs(Math.max(...ys) - d.h) < 1e-6 && Math.min(...ys) === 0, "tallest = die.h, sits on 0");
    for (const [x, y] of o) assert.ok(o.some(([qx, qy]) => Math.abs(qx + x) < 1e-6 && Math.abs(qy - y) < 1e-6), "symmetric");
  }
  // horseshoe: the head is a circle of radius w/2 whose centre is h - w/2 up; below the widest point the legs come in
  const R = 11, yc = 24 - R;
  for (const [x, y] of h) if (y > yc - 3) assert.ok(Math.abs(Math.hypot(x, y - yc) - R) < 1e-6, `round head at ${x},${y}`);
  const legs = h.filter(([, y]) => y < 1e-9).map((p) => Math.abs(p[0])); assert.ok(Math.max(...legs) < 11 && Math.max(...legs) > 9.5, "legs a little narrower than the head");
  // serpentine: the end is 19" tall, the crest 28" over a flat 10" wide, rising monotonically from each end
  const right = s.filter(([x, y]) => x > 0 && y > 0).sort((a, b) => b[0] - a[0]);
  assert.ok(Math.abs(right[0][1] - 19) < 1e-6 && Math.abs(right[right.length - 1][1] - 28) < 1e-6);
  for (let i = 1; i < right.length; i++) assert.ok(right[i][1] >= right[i - 1][1] - 1e-9, "rises toward the crest");
  assert.ok(s.filter(([, y]) => Math.abs(y - 28) < 1e-6).every(([x]) => Math.abs(x) <= 5 + 1e-6), "flat crest 10\" wide");
});

test("p4: the drawn pieces are the drawn size, stand on the ground, die and vases inside the base, no skipped parts", () => {
  for (const [row, nVase, base] of [[P1, 2, "rock"], [P2, 2, "ptpm"]]) {
    const b = row.build, { group, polished } = S.buildUpright(b, texturesFor(b), "BUILD_" + row.id);
    assert.equal(group.name, "BUILD_" + row.id);
    const bb = new THREE.Box3().setFromObject(group), sz = bb.getSize(new THREE.Vector3()), IN = 0.0254;
    const [w, d, h] = U.uprightSize(b);
    assert.ok(Math.abs(sz.x - w * IN) < 0.45 * 2 * IN && Math.abs(sz.z - d * IN) < 0.45 * 2 * IN && Math.abs(sz.y - h * IN) < 0.002, `${row.id} size ${sz.toArray()}`);
    assert.ok(Math.abs(bb.min.y) < 1e-6, "sits on the ground");
    const meshes = (n) => group.children.filter((o) => o.name === n);
    assert.equal(meshes("piece_die").length, 1); assert.equal(meshes("piece_vase").length, nVase); assert.equal(meshes("piece_vase_hole").length, nVase);
    assert.ok(base === "rock" ? meshes("piece_base").length === 1 && meshes("piece_base_top").length === 1 : meshes("piece_base").length === 1 && Array.isArray(meshes("piece_base")[0].material));
    for (const n of ["piece_die", "piece_vase"]) for (const o of meshes(n)) {
      o.geometry.computeBoundingBox(); const gb = o.geometry.boundingBox;
      assert.ok(gb.min.x >= -b.base.w / 2 && gb.max.x <= b.base.w / 2 && gb.min.z >= -b.base.d / 2 && gb.max.z <= b.base.d / 2, `${n} inside the base top`);
      assert.ok(gb.min.y >= b.base.h - 1e-6, `${n} stands on the base`);
    }
    const die = meshes("piece_die")[0]; die.geometry.computeBoundingBox();
    assert.ok(Math.abs(die.geometry.boundingBox.max.y - (b.base.h + b.die.h)) < 1e-6 && Math.abs(die.geometry.boundingBox.max.x - b.die.w / 2) < 1e-6, "die: the drawn width and height");
    assert.ok(Math.abs(die.geometry.boundingBox.max.z - b.die.d / 2) < 1e-6, "die: the drawn depth");
    for (const o of meshes("piece_vase")) { o.geometry.computeBoundingBox(); const g = o.geometry.boundingBox; assert.ok(Math.abs(g.max.y - g.min.y - b.vases[0].h) < 1e-6, "vase height"); }
    let tris = 0; group.traverse((o) => { if (o.isMesh) tris += (o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count) / 3; });
    assert.ok(tris > 1500 && tris < 16000, `${row.id}: ${tris} triangles`);
    assert.equal(polished.length, row.id === "upright_19412" ? 5 : 4, "polished + rock + sawn (+ the etched faces): they take the tile's reflections");
  }
  const t1 = S.buildUpright(P1.build, texturesFor(P1.build)).group.children.find((o) => o.name === "piece_die");
  assert.equal(t1.material[0].name, "granite_front"); assert.equal(t1.material[1].name, "granite_polished", "no back picture on piece 1: plain polished granite");
  const t2 = S.buildUpright(P2.build, texturesFor(P2.build)).group.children.find((o) => o.name === "piece_die");
  assert.equal(t2.material[0].name, "granite_front"); assert.equal(t2.material[1].name, "granite_back");
  // base: polished top and 2" margin over the pitch (PTPM) on piece 2
  const pt = S.buildUpright(P2.build, texturesFor(P2.build)).group.children.find((o) => o.name === "piece_base");
  assert.deepEqual(pt.geometry.groups.map((g) => g.materialIndex), [0, 1]); assert.equal(pt.material[0].name, "granite_polished"); assert.equal(pt.material[1].name, "granite_rockpitch");
});

test("p5: granite is read by position in inches (world scale, 12\" a repeat, mirrored seams), never by the mesh's own UVs, so it can't be stretched", () => {
  const T = texturesFor(P2.build); const { group } = S.buildUpright(P2.build, T);
  for (const k of ["g_polish", "g_frost", "g_rough"]) assert.equal(T[k].wrapS, THREE.MirroredRepeatWrapping, k);
  assert.equal(S.GRANITE_TILE_IN, 12);
  const plain = group.children.find((o) => o.name === "piece_vase").material, etched = group.children.find((o) => o.name === "piece_die").material[0];
  for (const m of [plain, etched]) {
    const sh = { uniforms: {}, vertexShader: THREE.ShaderLib.physical.vertexShader, fragmentShader: THREE.ShaderLib.physical.fragmentShader };
    m.onBeforeCompile(sh, null);
    assert.equal(sh.uniforms.uTile.value, 12);
    assert.match(sh.vertexShader, /vGP = position;/); assert.match(sh.fragmentShader, /return p \/ uTile;/);
    assert.match(sh.fragmentShader, /texture2D\(uGran, gUv\)\.rgb;/);
    assert.ok(!sh.fragmentShader.includes("#include <map_fragment>"), "the map chunk is replaced");
  }
  const sh = { uniforms: {}, vertexShader: THREE.ShaderLib.physical.vertexShader, fragmentShader: THREE.ShaderLib.physical.fragmentShader };
  etched.onBeforeCompile(sh, null);
  assert.match(sh.fragmentShader, /texture2D\(uArt, vArtUv\)/); assert.match(sh.fragmentShader, /float roughnessFactor = mix\(roughness, 0\.8, etch\);/);
  assert.match(sh.fragmentShader, /material\.clearcoat \*= 1\.0 - etch;/);
  const sp = { uniforms: {}, vertexShader: THREE.ShaderLib.physical.vertexShader, fragmentShader: THREE.ShaderLib.physical.fragmentShader };
  plain.onBeforeCompile(sp, null); assert.ok(!sp.fragmentShader.includes("uArt, vArtUv"), "plain granite has no picture lookup");
  assert.notEqual(plain.customProgramCacheKey(), etched.customProgramCacheKey());
  // the vase is a 6" round: its top must be one swatch width at most, so 12 in of stone = 1 repeat (spot check of the uv-free path: positions are inches)
  const vg = group.children.find((o) => o.name === "piece_vase").geometry; vg.computeBoundingBox();
  assert.ok(vg.boundingBox.max.x - vg.boundingBox.min.x <= 6 + 1e-6);
});

test("p6: the pictures: granite swatches 12\" squares (WebP), etch pictures at the die's aspect, ground patches on the tile's pixel grid inside its core", () => {
  for (const g of ["georgia_grey", "bahama_blue"]) for (const k of ["polish", "frost", "rough"]) {
    const f = V("assets", "granite", g, k + ".webp"); const [w, h] = webpSize(f); assert.equal(w, h, `${g}/${k} is a square swatch`); assert.ok(w >= 512 && statSync(f).size < 300 * 1024, `${g}/${k}`);
  }
  for (const row of [P1, P2]) {
    const b = row.build, files = U.uprightFiles(b);
    for (const [k, url] of Object.entries(files)) {
      const f = V(url); assert.ok(existsSync(f), `${row.id}: ${url}`);
      if (k === "front" || k === "back") { const [w, h] = webpSize(f); assert.ok(Math.abs(w / h - b.die.w / b.die.h) < 0.01, `${url} is ${w}x${h}: the die front is ${b.die.w}:${b.die.h}`); }
    }
    assert.ok(statSync(V(b.dir + "ground.webp")).size < 200 * 1024);
    const tile = row.build.dropNodes[0].split("_")[1], M = json(V("assets", "tiles", tile, "tile.json")), g = b.ground, G = M.tex.ground;
    assert.ok(g[0] >= M.core[0] && g[1] <= M.core[1] && g[2] >= M.core[2] && g[3] <= M.core[3], `${row.id} patch inside tile ${tile}`);
    const pxm = G.w / (M.ground.xMax - M.ground.xMin), py = (v) => (v - M.ground.xMin) * pxm;
    assert.ok(Math.abs(py(g[0]) - Math.round(py(g[0]))) < 0.02 && Math.abs(py(g[1]) - Math.round(py(g[1]))) < 0.02, "patch edges on the ground bake's pixel grid");
    const [w, h] = webpSize(V(b.dir + "ground.webp")); assert.ok(Math.abs(w - (g[1] - g[0]) * pxm) < 0.05 && Math.abs(h - (g[3] - g[2]) * pxm) < 1.1, `one patch pixel = one bake pixel (${w}x${h})`);
    // the patch covers the stone's footprint and its shadow
    const [px, pyy] = row.position; assert.ok(px > g[0] + 1 && px < g[1] - 1 && pyy > g[2] + 1 && pyy < g[3] - 1);
    // the scan node this piece replaces is in that tile's model and is named like the tile's scan
    const glb = readFileSync(V(M.glb), "latin1");
    for (const n of b.dropNodes) { assert.ok(glb.includes(`"name":"${n}"`), `${n} is a node of ${M.glb}`); assert.ok(Object.keys(M.scans).some((s) => `T_${tile}_${s.slice(4)}` === n), `${n} is one of the tile's scans`); }
  }
});

test("p7: addBuilds draws the uprights where the rows say, hides their ground patches until their tile, hands tiles.js the scan nodes to drop", () => {
  const scene = new THREE.Scene(), asked = [];
  const rows = ROWS.filter((d) => d.build?.kind === "upright");
  const o = B.addBuilds({ scene, legacyRoot: null, displays: rows, tex: (u, _s, _r, half) => { asked.push([u, half]); return tex(); }, lite: true, tilesOn: true });
  assert.deepEqual(o.built, ["angel_wing_scan", "upright_19412"]); assert.deepEqual(o.drop, ["T_W2_angel_wing_scan", "T_E2_upright_19412_horn"]);
  assert.equal(o.patches.length, 2); assert.ok(o.patches.every((p) => p.mesh.visible === false), "patch waits for its tile");
  assert.deepEqual(o.clear, []);
  for (const [u, half] of asked) assert.equal(half, !/(front|back)\.webp$/.test(u), `${u}: phones halve swatches and ground, not the lettering`);
  assert.equal(asked.filter(([u]) => /granite\/georgia_grey/.test(u)).length, 3); assert.equal(asked.filter(([u]) => /displays\/bahama_companion\/(front|back)/.test(u)).length, 2);
  const g1 = scene.getObjectByName("BUILD_angel_wing_scan"), g2 = scene.getObjectByName("BUILD_upright_19412");
  assert.ok(g1 && g2);
  g1.updateWorldMatrix(true, true); g2.updateWorldMatrix(true, true);
  assert.ok(Math.abs(g1.position.x + 12.45) < 1e-9 && Math.abs(g1.position.z - 8.45) < 1e-9 && Math.abs(g2.position.x - 12.45) < 1e-9);
  const f1 = new THREE.Vector3(0, 0, 1).transformDirection(g1.matrixWorld), f2 = new THREE.Vector3(0, 0, 1).transformDirection(g2.matrixWorld);
  assert.ok(f1.x > 0.7 && f1.z < -0.7, "piece 1 faces north-east (Blender +x +y), as its slot does"); assert.ok(f2.x < -0.7 && f2.z < -0.7, "piece 2 faces north-west");
  let shadows = 0; g1.traverse((m) => { if (m.isMesh && m.castShadow) shadows++; }); assert.equal(shadows, 0, "phones: no live shadows");
});

test("p8: tiles.js dropNodes removes a named scan node (and frees it), reports what it found, and the scan lightmap of a dropped node is never fetched", async () => {
  const src = read(V("tiles.js")).replace(/from 'three'/g, `from '${threeURL}'`);
  const { dropNodes } = await import(b64(src));
  const root = new THREE.Group(), keep = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial()), scan = new THREE.Group(); scan.name = "T_W2_angel_wing_scan";
  const m = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial({ map: new THREE.Texture() })); scan.add(m); root.add(scan, keep);
  let freed = 0; m.geometry.addEventListener("dispose", () => freed++); m.material.addEventListener("dispose", () => freed++);
  const found = dropNodes(root, ["T_W2_angel_wing_scan", "T_nope"]);
  assert.deepEqual([...found], ["T_W2_angel_wing_scan"]); assert.equal(scan.parent, null); assert.equal(keep.parent, root); assert.equal(freed, 2);
  assert.deepEqual([...dropNodes(root, undefined)], []);
  assert.match(read(V("tiles.js")), /if \(dropped\.has\('T_' \+ t\.name \+ '_' \+ sc\.slice\(4\)\)\) continue;/);
});

test("p9: the swap how-to exists, names the files and the fields a swap touches, and the other placeholders are listed", () => {
  const d = read(V("docs", "ADDING-A-PIECE.md"));
  for (const w of ["front.webp", "back.webp", "dropNodes", "showroom.json", "make_display_ground.py", "piece_solids.mjs", "granite", "ground", "W x D x H", "T_W2_angel_wing_scan", "mode"]) assert.ok(d.includes(w), w);
  for (const id of ["kurz", "anderson", "smith", "miller", "johnson"]) assert.ok(d.includes(id), `placeholder ${id} listed`);
});
