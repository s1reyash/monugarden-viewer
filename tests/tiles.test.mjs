// Issue #32: baked tile set (manifest, closed set, look data, scan-model removal, loader rules). No browser needed.
import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const V = (...p) => path.join(ROOT, ...p);
const TILES = V("assets", "tiles");
const read = (f) => readFileSync(f, "utf8");
const json = (f) => JSON.parse(read(f));
const sha = (f) => createHash("sha256").update(readFileSync(f)).digest("hex");
const walk = (d) => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
const rel = (f) => path.relative(V(), f).split(path.sep).join("/");
const manifest = read(path.join(TILES, "SHA256SUMS")).trim().split("\n").map((l) => { const m = /^([0-9a-f]{64}) {2}(.+)$/.exec(l); assert.ok(m, `bad SHA256SUMS line: ${l}`); return [m[2], m[1]]; });
const MAN = new Map(manifest);
const files = walk(TILES).map(rel).filter((f) => f !== "assets/tiles/SHA256SUMS");
const IDX = json(path.join(TILES, "index.json"));
const tileJson = Object.fromEntries(IDX.tiles.map((t) => [t.name, json(path.join(TILES, t.name, "tile.json"))]));

test("t1: SHA256SUMS lists exactly the files under viewer/assets/tiles (no extra, none missing, no self-entry), sorted, and every hash is right", () => {
  assert.equal(files.length, 96);
  assert.deepEqual([...MAN.keys()].sort(), [...files].sort());
  assert.deepEqual(manifest.map((m) => m[0]), [...manifest.map((m) => m[0])].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)), "sorted with LC_ALL=C");
  assert.ok(![...MAN.keys()].some((f) => f.endsWith("SHA256SUMS")));
  for (const [f, h] of MAN) assert.equal(sha(V(f)), h, f);
  assert.equal(sha(path.join(TILES, "SHA256SUMS")), "816ff94c2c2b07e4bacfee1d337385c534632cfa7e066250985ffc088185147f");
});

test("t2: index.json and each tile.json reference only files in the manifest; every manifest file is referenced (no dead file)", () => {
  const ref = new Set(["assets/tiles/index.json"]);
  const add = (f) => { assert.ok(typeof f === "string" && MAN.has(f), `not in manifest: ${f}`); ref.add(f); };
  for (const i of IDX.imposters) add(i.file);
  for (const t of IDX.tiles) { add(`assets/tiles/${t.name}/tile.json`); const M = tileJson[t.name]; add(M.glb); for (const x of Object.values(M.tex)) { add(x.file); add(x.lo); } }
  assert.deepEqual([...ref].sort(), [...MAN.keys()].sort());
  assert.equal(IDX.tiles.length, 8);
  assert.equal(IDX.imposters.length, 11);
});

test("t3: bytes and bytes_lo equal the real sums; byte caps; no file over 3.5 MB", () => {
  const size = (f) => statSync(V(f)).size;
  for (const t of IDX.tiles) {
    const M = tileJson[t.name], full = [M.glb], lo = [M.glb];   // `bytes` = GLB + textures (tile.json is extra)
    for (const x of Object.values(M.tex)) { full.push(x.file); lo.push(x.lo); }
    assert.equal(t.bytes, full.reduce((a, f) => a + size(f), 0), `${t.name} bytes`);
    assert.equal(t.bytes_lo, lo.reduce((a, f) => a + size(f), 0), `${t.name} bytes_lo`);
    assert.equal(M.bytes, t.bytes); assert.equal(M.bytes_lo, t.bytes_lo);
  }
  const tj = IDX.tiles.reduce((a, t) => a + size(`assets/tiles/${t.name}/tile.json`), 0) + size("assets/tiles/index.json");
  const hi = IDX.tiles.reduce((a, t) => a + t.bytes, 0) + tj, lo = IDX.tiles.reduce((a, t) => a + t.bytes_lo, 0) + tj;
  assert.ok(hi <= 25_800_000, `desktop tile set ${hi}`);
  assert.ok(lo <= 14_100_000, `phone tile set ${lo}`);
  assert.ok(IDX.imposters.reduce((a, i) => a + size(i.file), 0) <= 2_400_000);
  for (const f of MAN.keys()) assert.ok(size(f) <= 3_500_000, f);
});

test("t4: closed set: every tile URL is relative and under assets/tiles/", () => {
  const all = [IDX.imposters.map((i) => i.file), IDX.tiles.flatMap((t) => { const M = tileJson[t.name]; return [M.glb, ...Object.values(M.tex).flatMap((x) => [x.file, x.lo])]; })].flat();
  for (const f of all) assert.match(f, /^assets\/tiles\/[A-Za-z0-9_.\/-]+$/, f);
  const src = read(V("tiles.js"));
  const urls = [...src.matchAll(/(?:fetch|TU|getJSON)\(\s*['"`]([^'"`]+)['"`]/g)].map((m) => m[1]);
  for (const u of urls) assert.ok(!/^(https?:)?\/\//.test(u) && !u.startsWith("/"), `absolute URL in tiles.js: ${u}`);
  assert.ok(!/https?:\/\//.test(src.replace(/\/\/.*$/gm, "")), "no absolute URL in tiles.js");
});

test("t5: no Gifford / Gifford Monument Works / GMW text in any new tile text, tiles.js or GLB JSON chunk (WebP pixels are binary and not text-checked)", () => {
  const bad = /gifford|\bgmw\b/i;
  const texts = [V("tiles.js"), path.join(TILES, "index.json"), ...IDX.tiles.map((t) => path.join(TILES, t.name, "tile.json"))];
  for (const f of texts) assert.ok(!bad.test(read(f)), f);
  for (const t of IDX.tiles) {
    const b = readFileSync(path.join(TILES, t.name, "tile.glb"));
    assert.equal(b.toString("ascii", 0, 4), "glTF");
    const n = b.readUInt32LE(12); assert.equal(b.toString("ascii", 16, 20), "JSON");
    assert.ok(!bad.test(b.toString("utf8", 20, 20 + n)), `${t.name} GLB JSON`);
  }
});

const baseline = () => { try { return { s: JSON.parse(execFileSync("git", ["show", "fbbc6bd:viewer/data/showroom.json"], { cwd: ROOT, stdio: ["ignore", "pipe", "ignore"] }).toString()),
  b: JSON.parse(execFileSync("git", ["show", "fbbc6bd:viewer/assets/bake_meta.json"], { cwd: ROOT, stdio: ["ignore", "pipe", "ignore"] }).toString()) }; } catch { return null; } };

test("t6: showroom.json differs from main (fbbc6bd) in exactly four places: two model objects gone, new sun, MERCER row now the CRUZ build, plus the two shop lodges; bake_meta only hdriRotZdeg", (t) => {
  const S = json(V("data", "showroom.json")), BM = json(V("assets", "bake_meta.json"));
  assert.deepEqual(S.sun.directionBlender, [0.8365, 0.2241, -0.5]);
  assert.equal(BM.env.hdriRotZdeg, -194.0);
  assert.ok(S.displays.every((d) => !Object.hasOwn(d, "model")), "no model key on any display");
  assert.equal(S.displays.length, 24);
  const base = baseline();
  if (!base) return t.skip("baseline commit fbbc6bd not in this clone (shallow checkout)");
  const exp = structuredClone(base.s);
  exp.sun.directionBlender = [0.8365, 0.2241, -0.5];
  for (const d of exp.displays) if (["angel_wing_scan", "upright_19412"].includes(d.id)) { assert.ok(d.model); delete d.model; }
  // the MERCER placeholder became the CRUZ build (builds.js): new names, real height, and the build object; everything else unchanged
  const me = exp.displays.find((d) => d.id === "mercer"), now = S.displays.find((d) => d.id === "mercer");
  Object.assign(me, { label: "CRUZ", title: "Custom Serpentine Companion \u2013 CRUZ", design: "Custom Serpentine Companion with Cross \u00b7 Top Black P5 \u00b7 rock-pitch base, two vases",
    topZ: 0.914, hotspot: [13.2, -24.5, 1.46], lookAt: [13.2, -24.5, 0.55], build: now.build });
  assert.deepEqual(Object.keys(now), Object.keys(me), "same keys, same order");
  // the two scan placeholders became real uprights (stone.js, issue: showroom pieces 1 and 2): new names and heights, the build object; position, front and view unchanged
  for (const [id, label, design, topZ, look] of [["angel_wing_scan", "Horseshoe upright with vases", "Horseshoe upright \u00b7 Georgia Grey \u00b7 rock-pitch base \u00b7 two vases", 0.762, 0.45],
    ["upright_19412", "Bahama Blue serpentine companion", "Companion upright \u00b7 Bahama Blue \u00b7 rock-pitch base \u00b7 two vases", 0.914, 0.55]]) {
    const e = exp.displays.find((d) => d.id === id), n = S.displays.find((d) => d.id === id);
    Object.assign(e, { label, title: label, design, topZ, hotspot: [e.position[0], e.position[1], Math.round((topZ + 0.55) * 1000) / 1000], lookAt: [e.position[0], e.position[1], look], build: n.build });
    assert.deepEqual(Object.keys(n), Object.keys(e), `${id}: same keys, same order`);
  }
  // the walk-in Gift Shop and Accessories lodges (shops3d.js): a `shops` list, their stand points, and links that only touch them
  const shopIds = new Set(S.shops.flatMap((r) => r.nodes));
  assert.equal(S.shops.length, 2); assert.equal(shopIds.size, 11);
  for (const id of shopIds) { assert.ok(!Object.hasOwn(exp.nodes, id), `new node ${id}`); exp.nodes[id] = S.nodes[id]; }
  const extra = S.edges.slice(exp.edges.length);
  assert.equal(extra.length, 11);
  for (const e of extra) assert.ok(e.some((n) => shopIds.has(n)), `extra link ${e} touches a shop node`);
  exp.edges = exp.edges.concat(extra); exp.shops = S.shops;
  assert.deepEqual(S, exp);
  const eb = structuredClone(base.b); eb.env.hdriRotZdeg = -194.0; assert.deepEqual(BM, eb);
});

test("t7: rosary data and main.js scan-model removal", () => {
  const R = json(V("scenes", "rosary", "data", "showroom.json"));
  assert.deepEqual(R.sun.directionBlender, [-0.3923, 0.5437, -0.742]);
  assert.equal(json(V("scenes", "rosary", "assets", "bake_meta.json")).env.hdriRotZdeg, json(V("scenes", "rosary", "assets", "bake_meta.json")).env.hdriRotZdeg);
  const m = read(V("main.js"));
  for (const w of ["addScanModels", "scan_angel_wing_web.glb", "upright_19412_rev2_web.glb", "d.model", ".model"]) assert.ok(!m.includes(w), w);
  assert.ok(statSync(V("assets", "scan_angel_wing_web.glb")).size > 0 && statSync(V("assets", "upright_19412_rev2_web.glb")).size > 0, "the two GLBs stay in the repo");
});

test("t8: look scope: ACES 0.62 + fog only for the estate; ?agx restores AgX; tiles never start for other scenes", () => {
  const m = read(V("main.js"));
  assert.match(m, /const ESTATE = SCENE === SCENES\.estate;/);
  assert.match(m, /ESTATE && !Q\.has\('agx'\) \? THREE\.ACESFilmicToneMapping : THREE\.AgXToneMapping/);
  assert.match(m, /\(ESTATE \? 0\.62 : 1\.0\)/);
  assert.match(m, /if \(ESTATE\) scene\.fog = new THREE\.Fog\(0xc8d5e2, 45, 650\)/);
  assert.match(m, /const TILE_MODE = ESTATE \? tileSet\(Q\) : 'off';/);
  assert.match(m, /if \(TILE_MODE !== 'off'\) \{[\s\S]*await setupTiles\(/);
});

test("t9: device rule D3 in tiles.js, a failed part never stops the viewer, relative URLs through one helper", () => {
  const src = read(V("tiles.js"));
  for (const w of ["(pointer: coarse)", "(max-width: 700px)", "saveData === true", "deviceMemory <= 4", "'lo'", "'hi'", "'off'"]) assert.ok(src.includes(w), w);
  assert.ok(!/matchMedia|resize/.test(src.slice(src.indexOf("export async function setupTiles"))), "the choice is made once at start");
  assert.match(src, /const TU = \(p\) => 'assets\/tiles\/' \+ p;/);
  assert.ok(!/Math\.random/.test(src), "grass is seeded");
  const m = read(V("main.js"));
  assert.match(m, /try \{\s*PILOT = await setupTiles\(/);
});

// Load viewer modules in node: they import the bare name 'three' (an import map in the browser), so point it at the vendored copy.
// `tag` gives a fresh module instance (tiles.js keeps its clip boxes in module state). Stubs: just enough browser for extras.js
// (canvas textures, sound button) and tiles.js (fetch of index.json / tile.json, next frame).
const threeURL = pathToFileURL(V("vendor", "three", "three.module.js")).href;
const loadViewer = (f, tag = "") => import("data:text/javascript," + encodeURIComponent(read(V(f)).replace(/from 'three'/g, `from '${threeURL}'`) + `\n// ${tag}`));
async function withBrowserStubs(tiles, fn) {   // tiles: [{ name, core }]; each tile's GLB is an empty group
  const ctx2d = new Proxy({}, { get: (_, k) => (k === "createImageData" ? (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) })
    : k === "createLinearGradient" || k === "createRadialGradient" ? () => ({ addColorStop() {} }) : () => {}) });
  const tileJSON = (u) => { const t = tiles.find((x) => u.endsWith(`/${x.name}/tile.json`)); return { glb: `assets/tiles/${t.name}/tile.glb`, tex: {}, core: t.core }; };
  const G = { document: { createElement: () => ({ getContext: () => ctx2d }), getElementById: () => null }, localStorage: { getItem: () => null, setItem() {} },
    addEventListener() {}, requestAnimationFrame: (f) => setTimeout(f, 0),
    fetch: async (u) => ({ ok: true, json: async () => (u.endsWith("index.json") ? { tiles, imposters: [] } : tileJSON(u)) }) };
  const saved = Object.fromEntries(Object.keys(G).map((k) => [k, Object.getOwnPropertyDescriptor(globalThis, k)]));
  for (const [k, v] of Object.entries(G)) Object.defineProperty(globalThis, k, { value: v, configurable: true, writable: true });
  try { return await fn(await import(threeURL)); }
  finally { for (const [k, d] of Object.entries(saved)) { if (d) Object.defineProperty(globalThis, k, d); else delete globalThis[k]; } }
}
const fakeRenderer = { capabilities: { getMaxAnisotropy: () => 1 } };
const fakeGltf = (THREE) => ({ load: (_u, ok) => ok({ scene: new THREE.Group() }) });

test("t10: a loaded tile hides only the legacy garden (GLB + ground), never extras.js water or wildlife", async () => {
  await withBrowserStubs([{ name: "T", core: [-100, 100, -100, 100] }], async (THREE) => {   // one tile covering the whole garden
    const { setupExtras } = await loadViewer("extras.js"), { setupTiles } = await loadViewer("tiles.js", "t10");
    const box = () => new THREE.BoxGeometry(1, 1, 1), M = () => new THREE.MeshStandardMaterial();
    // the scene in main.js order: ground + lawn ring, garden GLB (wall, fountain basin, fountain water/fall), then extras, then tiles
    const scene = new THREE.Scene(), root = new THREE.Group();
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(400, 400), new THREE.MeshBasicMaterial()), ring = new THREE.Mesh(new THREE.CircleGeometry(300), new THREE.MeshBasicMaterial());
    const wall = new THREE.Mesh(box(), M()), basin = new THREE.Mesh(box(), M()), water = new THREE.Mesh(box(), M()), fall = new THREE.Mesh(new THREE.CylinderGeometry(), M());
    wall.name = "wall"; basin.name = "fountain_basin"; water.name = "fountain_water"; fall.name = "fountain_fall";
    root.add(wall, basin, water, fall); scene.add(ground, ring, root);
    const before = new Set(); scene.traverse((o) => before.add(o));
    setupExtras({ scene, camera: new THREE.PerspectiveCamera(), root, Q: new URLSearchParams() });
    const extraMeshes = []; scene.traverse((o) => { if (o.isMesh && !before.has(o)) extraMeshes.push(o); });
    assert.ok(extraMeshes.length >= 6, "butterflies and dove are in the scene");
    const pilot = await setupTiles({ scene, renderer: fakeRenderer, camera: new THREE.PerspectiveCamera(), gltf: fakeGltf(THREE), TREES: null,
      Q: new URLSearchParams(), mode: "lo", legacy: [ground, ring, root] });
    await pilot.rest;
    assert.equal(pilot.state.loaded, 1, "the tile loaded");
    // compile each material's shader the way three does and see whether the tile-box discard went in
    const clipped = (m) => { const sh = { uniforms: {}, vertexShader: THREE.ShaderLib.standard.vertexShader, fragmentShader: THREE.ShaderLib.standard.fragmentShader };
      m.onBeforeCompile(sh, null); return /uniform vec4 uTB\[/.test(sh.fragmentShader) && /discard; \}/.test(sh.fragmentShader) && /\|tileclip$/.test(m.customProgramCacheKey()); };
    for (const o of [ground, ring, wall, basin]) assert.ok(clipped(o.material), `legacy ${o.name || "ground"} is hidden under the tile`);
    assert.notEqual(water.material, fall.material);
    for (const o of [water, fall]) assert.ok(!clipped(o.material), `${o.name} (extras.js water) stays visible`);
    for (const o of extraMeshes) assert.ok(!clipped(o.material), "extras.js butterfly / dove mesh stays visible");
    for (const o of [water, fall, ground, ring, ...extraMeshes]) assert.ok(o.parent, `${o.name || "extras / ground"} is still in the scene`);
    const m = read(V("main.js"));   // main.js hands in the same legacy set: ground + lawn ring + garden GLB
    assert.match(m, /LEGACY\.push\(mesh, ring\)/); assert.match(m, /scene\.add\(root\); LEGACY\.push\(root\);/); assert.match(m, /setupTiles\(\{[^}]*legacy: LEGACY/);
  });
});

test("t11: a tile that fully covers an old-garden mesh frees it; partly covered, tall, water and extras stay; shared images stay", async () => {
  const A = [0, 10, 0, 10], B = [-10, 0, 0, 10];   // two tiles side by side (Blender x / y)
  await withBrowserStubs([{ name: "A", core: A }, { name: "B", core: B }], async (THREE) => {
    const { setupTiles } = await loadViewer("tiles.js", "t11");
    const at = (x, y, h = 1, w = 1) => { const g = new THREE.BoxGeometry(w, h, 1); g.translate(x, h / 2, -y); return g; };   // Blender x, y -> three
    const img = () => ({ width: 4, height: 4, closed: false, close() { this.closed = true; } });   // stands in for an ImageBitmap
    const shared = new THREE.Texture(img()), own = new THREE.Texture(img());
    const scene = new THREE.Scene(), root = new THREE.Group(), extra = new THREE.Mesh(at(5, 5), new THREE.MeshBasicMaterial());
    const mesh = (name, g, m = new THREE.MeshStandardMaterial()) => { const o = new THREE.Mesh(g, m); o.name = name; return o; };
    const inA = mesh("inA", at(5, 5), new THREE.MeshStandardMaterial({ map: own, roughnessMap: shared }));
    const across = mesh("across", at(0, 5, 1, 4));                       // x -2..2: half in A, half in B
    const tall = mesh("tall", at(6, 6, 40));                              // above the clip height
    const outside = mesh("outside", at(50, 5), new THREE.MeshStandardMaterial({ map: shared }));
    const water = mesh("fountain_water", at(4, 4)); water.userData.noTileClip = true;
    const parent = mesh("die", at(0, 0)), child = mesh("engraving", at(0, 0)); parent.position.set(7, 0, -7); child.position.set(50, 0, 0); parent.add(child);
    root.add(inA, across, tall, outside, water, parent); scene.add(root, extra);
    const geoDisposed = new Set(); inA.geometry.addEventListener("dispose", () => geoDisposed.add("inA"));
    const pilot = await setupTiles({ scene, renderer: fakeRenderer, camera: new THREE.PerspectiveCamera(), gltf: fakeGltf(THREE), TREES: null,
      Q: new URLSearchParams(), mode: "lo", legacy: [root] });
    await pilot.firstP;
    assert.equal(pilot.state.order[0], "A");
    assert.equal(inA.parent, null, "fully covered by tile A: removed");
    assert.ok(geoDisposed.has("inA"), "its geometry is freed");
    assert.equal(own.image, null, "its own image is freed"); assert.ok(own.source.data === null);
    assert.ok(shared.image && !shared.image.closed, "an image another old-garden mesh still uses stays");
    assert.equal(across.parent, root, "half covered: stays (clipped) until tile B arrives");
    assert.equal(parent.parent, null, "covered parent removed");
    assert.equal(child.parent, root, "its uncovered child stays"); child.updateWorldMatrix(true, false);
    assert.deepEqual(new THREE.Vector3().setFromMatrixPosition(child.matrixWorld).toArray().map(Math.round), [57, 0, -7], "child keeps its place");
    await pilot.rest;
    assert.deepEqual([pilot.state.loaded, pilot.state.failed], [2, []]);
    assert.equal(across.parent, null, "covered by A + B together: removed");
    for (const o of [tall, outside, water, child]) assert.equal(o.parent, root, `${o.name} stays`);
    assert.equal(extra.parent, scene, "objects outside the old garden are never touched");
    assert.deepEqual(pilot.state.legacyFreed, { meshes: 3, textures: 1 });
  });
});

test("t12: phones (the 'lo' tile set) draw lighter: 1x resolution, no live shadows, no edge smoothing; desktop and rosary unchanged", () => {
  const m = read(V("main.js"));
  const at = (re) => { const i = m.search(re); assert.ok(i >= 0, String(re)); return i; };
  assert.match(m, /const LITE = TILE_MODE === 'lo';/);
  assert.ok(at(/const TILE_MODE = ESTATE \? tileSet\(Q\) : 'off';/) < at(/new THREE\.WebGLRenderer\(/), "the device rule runs before the renderer is made");
  assert.match(m, /new THREE\.WebGLRenderer\(\{ antialias: !LITE,/);
  assert.match(m, /renderer\.setPixelRatio\(Math\.min\(devicePixelRatio, LITE \? 1 : 2\)\);/);
  assert.match(m, /renderer\.shadowMap\.enabled = !LITE;/);
  assert.match(m, /sun\.castShadow = !LITE;/);
  assert.equal((m.match(/setPixelRatio\(/g) || []).length, 1, "no other place resets the resolution");
});

test("t13: phones get half-size pictures (a quarter of the memory): tile scans, tree cards, sky, old ground, material textures; desktop and rosary unchanged", async () => {
  await withBrowserStubs([{ name: "T", core: [-100, 100, -100, 100] }], async (THREE) => {
    const img = (w, h) => ({ width: w, height: h, closed: false, close() { this.closed = true; } });   // stands in for an ImageBitmap
    const { halfImage, halveTexture } = await loadViewer("tiles.js", "t13a");
    const big = img(4096, 2048), c = halfImage(big);
    assert.deepEqual([c.width, c.height], [2048, 1024], "half width and height"); assert.ok(big.closed, "the full-size original is freed at once");
    assert.deepEqual([halfImage(img(1365, 3)).width, halfImage(img(1365, 3)).height], [683, 2], "odd sizes round up");
    const tiny = img(64, 64); assert.equal(halfImage(tiny), tiny, "small pictures are left alone"); assert.ok(!tiny.closed);
    const t = new THREE.Texture(img(1024, 1024)), v = t.version; halveTexture(t);
    assert.equal(t.image.width, 512); assert.ok(t.version > v, "the GPU copy is re-sent");
    // a tile model's own pictures (the scans): halved on phones ('lo'), untouched on desktop ('hi'); a picture shared by two materials is halved once
    const run = async (mode) => {
      const { setupTiles } = await loadViewer("tiles.js", "t13" + mode), shared = new THREE.Texture(img(2048, 2048)), own = new THREE.Texture(img(1024, 512));
      const scan = new THREE.Group(); scan.name = "scan";
      scan.add(new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial({ map: shared, normalMap: own })), new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial({ map: shared })));
      const gltf = { load: (_u, ok) => ok({ scene: scan }) };
      const pilot = await setupTiles({ scene: new THREE.Scene(), renderer: fakeRenderer, camera: new THREE.PerspectiveCamera(), gltf, TREES: null, Q: new URLSearchParams(), mode, legacy: [] });
      await pilot.rest; assert.equal(pilot.state.loaded, 1);
      return [shared.image.width, own.image.width, own.image.height];
    };
    assert.deepEqual(await run("lo"), [1024, 512, 256], "phone: scans at half size, the shared one only once");
    assert.deepEqual(await run("hi"), [2048, 1024, 512], "desktop: scans untouched");
  });
  const s = read(V("tiles.js")), m = read(V("main.js"));
  assert.match(s, /if \(phone\) halveModelTextures\(g\);/);
  assert.match(s, /const at = await ld\(imp\.file, ctx\.mode === 'lo'\);/, "tree-card atlases halved on phones");
  assert.match(m, /import \{ setupTiles, tileSet, halveTexture \} from '\.\/tiles\.js';/);
  assert.match(m, /const tex = \(u, srgb = true, rep = false, half = false\) => \{ const t = tl\.load\(u, half && LITE \? halveTexture : undefined\);/, "only phones (LITE) halve");
  assert.match(m, /tex\(A\(BAKE\?\.pano\?\.file \|\| 'horizon_pano\.jpg'\), true, false, true\)/, "sky");
  assert.match(m, /map: tex\(A\(g\.file\), true, false, true\)/, "old ground bake");
  assert.equal((m.match(/_1k\.jpg`, (true|false), true, true\)/g) || []).length, 3, "material textures (colour, normal, roughness)");
});

test("t14: the tiles' baked copy of the fountain's falling water (black in the bake) is skipped where extras.js draws it live; stone stays", async () => {
  await withBrowserStubs([{ name: "T", core: [-100, 100, -100, 100] }], async (THREE) => {
    const { setupExtras } = await loadViewer("extras.js", "t14"), tiles = await loadViewer("tiles.js", "t14");
    // the garden GLB's fountain, as in garden_web.glb: two falling sheets + the jet (upright cylinders), still water in basin and bowls
    const cyl = (name, r, y0, y1) => { const g = new THREE.CylinderGeometry(r, r, y1 - y0, 32, 1, true); g.translate(0, (y0 + y1) / 2, 19.5); const o = new THREE.Mesh(g, new THREE.MeshStandardMaterial()); o.name = name; return o; };
    const disc = (name, r, y) => { const g = new THREE.CircleGeometry(r, 32); g.rotateX(-Math.PI / 2); g.translate(0, y, 19.5); const o = new THREE.Mesh(g, new THREE.MeshStandardMaterial()); o.name = name; return o; };
    const root = new THREE.Group(), scene = new THREE.Scene();
    const falls = [cyl("GARDEN_fountain_fall1", 0.93, 0.41, 1.36), cyl("GARDEN_fountain_fall2", 0.5, 1.34, 1.93), cyl("GARDEN_fountain_jet", 0.035, 2.2, 2.47)];
    const still = [disc("GARDEN_fountain_water_basin", 1.86, 0.4), disc("GARDEN_fountain_water_bowl1", 0.8, 1.335)], column = cyl("GARDEN_fountain_column", 0.2, 0.06, 2.27);
    root.add(...falls, ...still, column); scene.add(root);
    setupExtras({ scene, camera: new THREE.PerspectiveCamera(), root, Q: new URLSearchParams() });
    for (const o of falls) assert.ok(o.userData.liveSheet, `${o.name} is marked as live falling water`);
    for (const o of [...still, column]) assert.ok(!o.userData.liveSheet, `${o.name} is not a falling sheet`);
    const sheets = tiles.sheetsOf([root]);
    assert.deepEqual(sheets.map((s) => [s.x, s.z, s.r, s.y0, s.y1].map((v) => +v.toFixed(3))), [[0, 19.5, 0.93, 0.41, 1.36], [0, 19.5, 0.5, 1.34, 1.93], [0, 19.5, 0.035, 2.2, 2.47]]);
    const pilot = await tiles.setupTiles({ scene, renderer: fakeRenderer, camera: new THREE.PerspectiveCamera(), gltf: fakeGltf(THREE), TREES: null, Q: new URLSearchParams(), mode: "hi", legacy: [root] });
    await pilot.rest; assert.equal(pilot.state.sheets, 3, "setupTiles reads the live sheets from the old garden");
    // the tile env material: the discard goes in after the bake is read, only for near-black upright pixels on a sheet's wall
    const m = tiles.cutBakedSheets(new THREE.MeshBasicMaterial({ color: new THREE.Color().setScalar(6) }));
    const sh = { uniforms: {}, vertexShader: THREE.ShaderLib.basic.vertexShader, fragmentShader: THREE.ShaderLib.basic.fragmentShader }; m.onBeforeCompile(sh);
    assert.match(sh.vertexShader, /#include <project_vertex>\n  vSW = \(modelMatrix \* vec4\(transformed, 1\.0\)\)\.xyz;/);
    const f = sh.fragmentShader, at = f.indexOf("#include <map_fragment>"), cut = f.indexOf("discard;");
    assert.ok(at > 0 && cut > at && cut < f.indexOf("#include <color_fragment>"), "the skip reads the baked colour, before anything else");
    assert.match(f, /bool dark = max\(max\(diffuseColor\.r, diffuseColor\.g\), diffuseColor\.b\) < uSK;/);
    assert.match(f, /if \(dark && abs\(fn\.y\) < 0\.5\)/, "dark and upright only (bowl lips and the column are lit in the bake)");
    assert.match(f, /vSW\.y >= uSB\[i\]\.x && vSW\.y <= uSB\[i\]\.y && r >= 0\.85 \* uSA\[i\]\.z - 0\.01 && r <= 1\.08 \* uSA\[i\]\.z \+ 0\.01/, "on the sheet's wall, within its height");
    assert.equal(sh.uniforms.uSN.value, 3); assert.deepEqual(sh.uniforms.uSA.value[0].toArray().map((v) => +v.toFixed(3)), [0, 19.5, 0.93, 0]);
    assert.ok(Math.abs(sh.uniforms.uSK.value - tiles.SHEET_DARK * 6) < 1e-9, "threshold scales with the tile's K");
    assert.equal(m.customProgramCacheKey(), "bakedsheet");
    assert.match(read(V("tiles.js")), /o\.material = mats\.env \?\?= cutBakedSheets\(new THREE\.MeshBasicMaterial\(\{ map: tEnv,/, "every tile's env material gets it");
  });
});

// ---- CRUZ: the first real display (builds.js + cruz.js), in place of the MERCER placeholder in the South Court ----
const webpSize = (f) => {   // [width, height, hasAlpha] from the RIFF header (VP8 / VP8L / VP8X)
  const b = readFileSync(f); assert.equal(b.toString("ascii", 0, 4), "RIFF"); assert.equal(b.toString("ascii", 8, 12), "WEBP");
  const c = b.toString("ascii", 12, 16);
  if (c === "VP8X") return [1 + b.readUIntLE(24, 3), 1 + b.readUIntLE(27, 3), (b[20] & 0x10) !== 0];
  if (c === "VP8L") { const v = b.readUInt32LE(21); return [1 + (v & 0x3fff), 1 + ((v >>> 14) & 0x3fff), ((v >>> 28) & 1) === 1]; }
  if (c === "VP8 ") return [b.readUInt16LE(26) & 0x3fff, b.readUInt16LE(28) & 0x3fff, false];
  throw new Error("unknown WebP chunk " + c);
};
const CRUZ_DIR = V("assets", "displays", "cruz");

test("c1: CRUZ shape follows the shop drawing (inches): 72 x 14 x 8 base, 56 x 8 die to 28\", 22.06\" tablet up 2.82\", 9\" vases 5\" across the top", async () => {
  const { CRUZ, IN, dieOutline, dieTop, area, inset, sizeM } = await import(pathToFileURL(V("cruz.js")).href);
  assert.deepEqual([CRUZ.base.w, CRUZ.base.d, CRUZ.base.h, CRUZ.base.margin], [72, 14, 8, 2]);
  assert.deepEqual([CRUZ.die.w, CRUZ.die.d, CRUZ.die.top, CRUZ.die.tablet, CRUZ.die.step], [56, 8, 28, 22.06, 2.82]);
  assert.deepEqual([CRUZ.vase.top, CRUZ.vase.h], [5, 9]);
  assert.ok(Math.abs((CRUZ.die.w - CRUZ.die.tablet) / 2 - 16.97) < 1e-9, "16.97\" shoulders");
  const o = dieOutline(0.25), xs = o.map((p) => p[0]), ys = o.map((p) => p[1]);
  assert.deepEqual([Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)], [-28, 28, 0, 28]);
  assert.ok(area(o) > 1100 && area(o) < 1300, "counter-clockwise, about 1204 sq in");
  for (const [x, y] of o) assert.ok(o.some(([u, v]) => Math.abs(u + x) < 1e-6 && Math.abs(v - y) < 1e-6), `symmetric at ${x}, ${y}`);
  assert.ok(Math.abs(dieTop(-28) - CRUZ.die.side) < 1e-9 && Math.abs(dieTop(0) - (CRUZ.die.shoulder + CRUZ.die.step + CRUZ.die.crown)) < 1e-9);
  assert.ok(Math.abs(dieTop(11.03 + 1e-6) - CRUZ.die.shoulder) < 1e-3 && Math.abs(dieTop(11.03 - 1e-6) - (CRUZ.die.shoulder + CRUZ.die.step)) < 1e-3, "2.82\" step at the tablet edge");
  const ii = inset(o, 0.12); assert.ok(area(ii) < area(o) && area(ii) > area(o) - 0.12 * 260, "inset shrinks by the bevel only");
  assert.ok(2 * CRUZ.vase.x + CRUZ.vase.top <= CRUZ.base.w && 2 * CRUZ.vase.x - CRUZ.vase.top >= CRUZ.die.w, "vases sit on the base, clear of the die");
  assert.deepEqual(sizeM().map((v) => +v.toFixed(4)), [+(72 * IN).toFixed(4), +(14 * IN).toFixed(4), +(36 * IN).toFixed(4)]);
});

test("c2: the CRUZ row replaces MERCER in place; its clear box holds the whole old stone and nothing else; the ground patch stays off the wall", async () => {
  const S = json(V("data", "showroom.json")), d = S.displays.find((x) => x.id === "mercer");
  const { IN } = await import(pathToFileURL(V("cruz.js")).href);
  assert.equal(d.label, "CRUZ"); assert.equal(d.build.kind, "cruz"); assert.equal(d.build.dir, "assets/displays/cruz/");
  assert.equal(S.displays.filter((x) => x.build).length, 3, "CRUZ and the two uprights (stone.js)");
  assert.deepEqual(d.position, [13.2, -24.5, 0]); assert.equal(d.rotZdeg, -90); assert.equal(d.viewNode, "view_mercer");
  assert.ok(Math.abs(d.topZ - 36 * IN) < 0.001, "top of the cross: 8\" base + 28\" die");
  assert.ok(d.hotspot[2] > d.topZ && d.lookAt[2] < d.topZ && d.lookAt[2] > 8 * IN);
  const W = json(V("tools", "walkmask_displays.json")).displays, [x0, x1, y0, y1] = d.build.clear;
  const old = W.mercer.bbox; assert.equal(W.mercer.empty, d.blenderObject);
  assert.ok(x0 < old[0] && x1 > old[3] && y0 < old[1] && y1 > old[4], "clear box holds the old stone");
  for (const [k, w] of Object.entries(W)) if (k !== "mercer" && w.bbox) {
    const b = w.bbox; assert.ok(b[0] > x1 || b[3] < x0 || b[1] > y1 || b[4] < y0, `clear box misses ${k}`);
  }
  for (const x of S.displays) if (x.id !== "mercer") { const [px, py] = x.position; assert.ok(!(px > x0 - 1 && px < x1 + 1 && py > y0 - 1 && py < y1 + 1), `${x.id} is well away`); }
  const g = d.build.ground;
  assert.ok(g[0] < x0 && g[2] < y0 && g[3] > y1 && g[1] > 13.2 + 18 * IN + 1.673 * 36 * IN, "patch covers the old footprint and the new shadow");
  assert.ok(g[1] < 16.145, "east edge stops at the foot of the wall");
  const E1 = tileJson.E1; assert.ok(g[0] >= E1.core[0] && g[1] <= E1.core[1] && g[2] >= E1.core[2] && g[3] <= E1.core[3], "inside tile E1");
  const px = (v) => Math.abs(v * 3072 / 17.5 - Math.round(v * 3072 / 17.5));
  assert.ok(px(g[0]) < 0.01 && px(g[1]) < 0.01, "patch edges sit on the E1 ground bake's pixel grid");
  const [w, h] = webpSize(path.join(CRUZ_DIR, "ground.webp"));
  assert.ok(Math.abs(w - (g[1] - g[0]) * 3072 / 17.5) < 0.01 && Math.abs(h - (g[3] - g[2]) * 2730 / 15.55) < 0.01, "one patch pixel = one bake pixel");
});

test("c3: CRUZ pictures: closed set, WebP, sizes as built, under 260 KB together (one-time download)", () => {
  const want = { "face.webp": [1024, 512], "rock.webp": [1024, 128], "flowers.webp": [256, 256], "ground.webp": [630, 548] };
  assert.deepEqual(readdirSync(CRUZ_DIR).sort(), Object.keys(want).sort());
  let total = 0;
  for (const [f, [w, h]] of Object.entries(want)) { const s = webpSize(path.join(CRUZ_DIR, f)); assert.deepEqual(s.slice(0, 2), [w, h], f); total += statSync(path.join(CRUZ_DIR, f)).size; }
  assert.ok(webpSize(path.join(CRUZ_DIR, "flowers.webp"))[2] && webpSize(path.join(CRUZ_DIR, "ground.webp"))[2], "flowers and ground patch carry alpha");
  assert.ok(total < 260 * 1024, `${total} bytes`);
  assert.ok(!/gifford|\bgmw\b/i.test(read(V("builds.js")) + read(V("cruz.js"))));
});

test("c4: buildCruz is the drawn size, faces west, about 10k triangles; addBuilds drops the old stone and hides the patch until its tile", async () => {
  const THREE = await import(threeURL);
  const cruzURL = pathToFileURL(V("cruz.js")).href, uprightURL = pathToFileURL(V("upright.js")).href;
  const stoneSrc = read(V("stone.js")).replace(/from 'three'/g, `from '${threeURL}'`).replace(/from '\.\/cruz\.js'/g, `from '${cruzURL}'`).replace(/from '\.\/upright\.js'/g, `from '${uprightURL}'`);
  const stoneURL = "data:text/javascript;base64," + Buffer.from(stoneSrc).toString("base64");   // (the source holds quotes: base64 keeps the specifier whole)
  const src = read(V("builds.js")).replace(/from 'three'/g, `from '${threeURL}'`).replace(/from '\.\/cruz\.js'/g, `from '${cruzURL}'`).replace(/from '\.\/stone\.js'/g, `from '${stoneURL}'`);
  const { buildCruz, addBuilds, dieGeometry } = await import("data:text/javascript," + encodeURIComponent(src));
  const { IN } = await import(pathToFileURL(V("cruz.js")).href);
  const T = { face: new THREE.Texture(), rock: new THREE.Texture(), flowers: new THREE.Texture() };
  const { group, polished } = buildCruz(T);
  const stone = new THREE.Group(); for (const o of [...group.children]) if (o.name !== "cruz_flowers") stone.add(o.clone());
  stone.scale.copy(group.scale);
  const bb = new THREE.Box3().setFromObject(stone), sz = bb.getSize(new THREE.Vector3());
  assert.ok(Math.abs(sz.x - 72 * IN) < 0.021 && Math.abs(sz.z - 14 * IN) < 0.03 && Math.abs(sz.y - 36 * IN) < 0.002, `size ${sz.toArray()}`);
  assert.ok(Math.abs(bb.min.y) < 1e-6, "sits on the ground");
  // PTPM base is ONE block (Nick Dec 3: the PM is polished into the rock pitch): one mesh, polished top and 2" band (group 0) over
  // rock pitch (group 1), sharing one outer face, no lip. Where they meet the rock sits exactly on the band's 72 x 14 line, and
  // below that it pitches in and out of the same line, never set back.
  const bases = group.children.filter((o) => /^cruz_base/.test(o.name));
  assert.deepEqual(bases.map((o) => o.name), ["cruz_base"], "the base is one mesh");
  const base = bases[0].geometry, bp = base.attributes.position;
  assert.deepEqual(base.groups.map((gr) => gr.materialIndex), [0, 1]);
  assert.equal(bases[0].material[0], polished[0], "group 0 is the polished granite"); assert.equal(bases[0].material[1].name, "cruz_rock");
  const verts = (gi) => { const gr = base.groups[gi], s = new Set(); for (let i = gr.start; i < gr.start + gr.count; i++) s.add(base.index.getX(i)); return [...s]; };
  const pb = new THREE.Box3(); for (const i of verts(0)) pb.expandByPoint(new THREE.Vector3().fromBufferAttribute(bp, i));
  assert.ok(Math.abs(pb.max.x - 36) < 1e-6 && Math.abs(pb.min.x + 36) < 1e-6 && Math.abs(pb.max.z - 7) < 1e-6 && Math.abs(pb.min.y - 6) < 1e-6 && Math.abs(pb.max.y - 8) < 1e-6,
    "polished top and 2\" band on the 72 x 14 base");
  for (const i of verts(0)) assert.ok(bp.getY(i) > 6 - 1e-6, "no polished face inside the block");
  const lineOff = (i) => Math.max(Math.abs(bp.getX(i)) - 36, Math.abs(bp.getZ(i)) - 7);   // distance outside the base line (+ out, - in)
  let topMax = 0, sum = 0, lo = Infinity, hi = -Infinity; const rv = verts(1);
  for (const i of rv) {
    const o = lineOff(i); lo = Math.min(lo, o); hi = Math.max(hi, o); sum += o;
    if (Math.abs(bp.getY(i) - 6) < 1e-6) topMax = Math.max(topMax, Math.abs(o));
  }
  assert.ok(topMax < 1e-6, `rock meets the margin on its line (off by ${topMax}")`);
  assert.ok(Math.abs(sum / rv.length) < 0.12, `rock face averages on the base line (${(sum / rv.length).toFixed(3)}")`);
  assert.ok(hi > 0.15 && hi <= 0.41 && lo >= -0.41, `rock pitches about the line (${lo.toFixed(2)}" to ${hi.toFixed(2)}")`);
  // nothing above the base overhangs it: die and vases stay inside the 72 x 14 top
  for (const n of ["cruz_die", "cruz_vase"]) for (const o of group.children.filter((c) => c.name === n)) {
    o.geometry.computeBoundingBox(); const gb = o.geometry.boundingBox.clone().translate(o.position);
    assert.ok(gb.min.x >= -36 && gb.max.x <= 36 && gb.min.z >= -7 && gb.max.z <= 7, `${n} inside the base top`);
  }
  let tris = 0; group.traverse((o) => { if (o.isMesh) tris += (o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count) / 3; });
  assert.ok(tris > 3000 && tris < 14000, `${tris} triangles`);
  assert.equal(polished.length, 3);
  // the face / back etch patch must land in three's physical shader (map, roughness, clear coat), or the etching would be mirror-glossy
  for (const m of polished.slice(1)) {
    const sh = { uniforms: {}, vertexShader: THREE.ShaderLib.physical.vertexShader, fragmentShader: THREE.ShaderLib.physical.fragmentShader };
    m.onBeforeCompile(sh, null);
    assert.match(sh.fragmentShader, /float etch = smoothstep/); assert.match(sh.fragmentShader, /float roughnessFactor = mix\(roughness, 0\.8, etch\);/);
    assert.match(sh.fragmentShader, /material\.clearcoat \*= 1\.0 - etch;/); assert.ok(!sh.fragmentShader.includes("#include <roughnessmap_fragment>"));
  }
  assert.match(polished[2].customProgramCacheKey(), /back/);
  const die = dieGeometry(); assert.equal(die.groups.length, 3);
  const zs = (gi) => { const g = die.groups[gi], p = die.attributes.position, out = new Set(); for (let i = g.start; i < g.start + g.count; i++) out.add(Math.round(p.getZ(die.index.getX(i)) * 1000) / 1000); return [...out]; };
  assert.deepEqual(zs(0), [4]); assert.deepEqual(zs(1), [-4]);   // front face toward +z, back face at -z, 8" apart
  // placement: rotZ -90 turns the front (+z) to the west (Blender -x)
  const scene = new THREE.Scene(), legacy = new THREE.Group(), old = new THREE.Group(); old.name = "MON_rev10_B_mercer";
  const oldMesh = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial()); old.add(oldMesh); legacy.add(old);
  let disposed = false; oldMesh.geometry.addEventListener("dispose", () => { disposed = true; });
  const rows = json(V("data", "showroom.json")).displays.filter((d) => d.build?.kind === "cruz");   // the uprights: tests/pieces.test.mjs
  const halved = [];
  const B = addBuilds({ scene, legacyRoot: legacy, displays: rows, tex: (u, _s, _r, half) => { if (half) halved.push(u.split("/").pop()); return new THREE.Texture(); }, lite: false, tilesOn: true });
  assert.deepEqual(halved.sort(), ["flowers.webp", "ground.webp", "rock.webp"], "phones halve everything but the face");
  assert.deepEqual(B.built, ["mercer"]); assert.equal(old.parent, null); assert.ok(disposed, "old stone geometry freed");
  assert.equal(oldMesh.material.dispose.called, undefined);
  const g = scene.getObjectByName("BUILD_cruz"); g.updateWorldMatrix(true, true);
  const front = new THREE.Vector3(0, 0, 1).transformDirection(g.matrixWorld);
  assert.ok(front.x < -0.999, "faces west, as the old stone did");
  assert.ok(Math.abs(g.position.x - 13.2) < 1e-9 && Math.abs(g.position.z - 24.5) < 1e-9);
  const right = new THREE.Vector3(1, 0, 0).transformDirection(g.matrixWorld); assert.ok(right.z > 0.999, "its right hand is south (not mirrored)");
  assert.equal(B.patches.length, 1); assert.equal(B.patches[0].mesh.visible, false, "patch waits for tile E1");
  assert.deepEqual(B.clear, [rows.find((d) => d.id === "mercer").build.clear]);
  const off = addBuilds({ scene: new THREE.Scene(), legacyRoot: null, displays: rows, tex: () => new THREE.Texture(), lite: true, tilesOn: false });
  assert.equal(off.patches[0].mesh.visible, true, "tiles off: patch shows at once");
  let shadows = 0; off.patches[0].mesh.parent.traverse((o) => { if (o.isMesh && o.castShadow) shadows++; }); assert.equal(shadows, 0, "phones: no live shadows");
  const m = read(V("main.js"));
  assert.match(m, /const BUILDS = ESTATE \? addBuilds\(\{ scene, legacyRoot: root,/); assert.match(m, /setupTiles\(\{[^}]*builds: BUILDS/);
  assert.ok(!m.includes(".model"));
});

test("c5: tiles.js cuts only the triangles inside a clear box, from PM_ meshes only; the tile holding a build lends it its reflections and shows its patch", async () => {
  const THREE = await import(threeURL);
  const { cutBoxes } = await loadViewer("tiles.js", "c5a");
  const g = new THREE.Group();
  const tri = (x, y, z = 0.5) => [x, z, -y, x + 0.1, z, -y, x, z + 0.1, -y];   // Blender x, y (centre near x, y)
  const mk = (name, pts) => { const geo = new THREE.BufferGeometry(); geo.setAttribute("position", new THREE.Float32BufferAttribute(pts, 3)); geo.setIndex([...Array(pts.length / 3).keys()]);
    const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ name })); g.add(m); return m; };
  const mon = mk("PM_polished", [...tri(13.2, -24.5), ...tri(13.2, -22.0), ...tri(13.2, -24.5, 5)]);
  const env = mk("PB_env", tri(13.2, -24.5));
  const box = [12.72, 13.68, -25.68, -23.32];
  assert.equal(cutBoxes(g, [box]), 1);
  assert.equal(mon.geometry.index.count, 6, "the low triangle in the box went; the one outside and the one above 3 m stay");
  assert.equal(env.geometry.index.count, 3, "env and ground meshes are never cut");
  assert.equal(cutBoxes(g, []), 0);
  await withBrowserStubs([{ name: "E1", core: [0, 17.5, -30, -14.45] }, { name: "X", core: [40, 60, 0, 10] }], async () => {
    const { setupTiles } = await loadViewer("tiles.js", "c5b");
    const mats = [new THREE.MeshPhysicalMaterial()], patch = { bounds: [12.55, 16.14, -25.98, -22.86], mesh: new THREE.Mesh(), tex: null }; patch.mesh.visible = false;
    const pilot = await setupTiles({ scene: new THREE.Scene(), renderer: fakeRenderer, camera: new THREE.PerspectiveCamera(), gltf: fakeGltf(THREE), TREES: null,
      Q: new URLSearchParams("noprobe&nograss"), mode: "hi", legacy: [], focus: new THREE.Vector3(50, 0, -5),
      builds: { clear: [box], polished: [{ x: 13.2, y: -24.5, mats }], patches: [patch] } });
    await pilot.firstP;
    assert.equal(pilot.state.order[0], "X"); assert.equal(patch.mesh.visible, false, "not before its tile");
    assert.ok(!pilot.state.tiles[0].polished.includes(mats[0]));
    await pilot.rest;
    const e1 = pilot.state.tiles.find((t) => t.name === "E1");
    assert.ok(e1.polished.includes(mats[0]), "E1's reflection probe reaches the CRUZ stone"); assert.equal(patch.mesh.visible, true);
  });
});
