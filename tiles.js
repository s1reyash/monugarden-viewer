// Full-garden quality upgrade: the estate garden as baked tiles (Cycles lightmaps), streamed nearest-first.
//  * Each tile: PB_env / PB_ground = Cycles diffuse bakes (albedo x direct+indirect), unlit x K.  PM_* monuments and the
//    two scans: MeshStandard + Cycles irradiance lightmap, realtime diffuse stripped; reflections only (per-tile probe).
//  * Legacy (CI-pinned) garden geometry is discarded per fragment inside every loaded tile box, so the old garden shows
//    until its tile arrives and nothing doubles up.
//  * All 11 tree types: 8-view Cycles imposters (legacy crossed-quad billboards are skipped).
//  * Near-camera 3D grass per tile (only for tiles within reach), coloured by that tile's ground bake.
//  * Phones (device rule below): half-res textures (_lo), fewer blades, no reflection probes.
// Issue #32 changes against the pilot: device rule (tileSet), every failure is logged once and skipped (never stops the viewer),
// next tile = nearest to the CURRENT camera or to a requested display, progress callbacks, seeded grass, relative URLs in one helper.
import * as THREE from 'three';
const SRGB = THREE.SRGBColorSpace;
const BEGIN = THREE.ShaderChunk.lights_fragment_begin;
const cutA = BEGIN.indexOf('IncidentLight directLight;'), cutB = BEGIN.indexOf('#if defined( RE_IndirectDiffuse )');
const BEGIN_BAKED = (BEGIN.slice(0, cutA) + 'IncidentLight directLight;\n' + BEGIN.slice(cutB))
  .replace('vec3 irradiance = getAmbientLightIrradiance( ambientLightColor );', 'vec3 irradiance = vec3( 0.0 );')
  .replace('irradiance += getHemisphereLightIrradiance( hemisphereLights[ i ], geometryNormal );', '')
  .replace('irradiance += getLightProbeIrradiance( lightProbe, geometryNormal );', '');
const MAPS_BAKED = THREE.ShaderChunk.lights_fragment_maps
  .replace('iblIrradiance += getIBLIrradiance( geometryNormal );', '')
  .replace('irradiance += lightMapIrradiance;', 'irradiance += lightMapIrradiance;\n\t\tlmSpecOcc = mix( 0.45, 1.0, smoothstep( 0.8, 7.0, dot( lightMapIrradiance, vec3( 0.3333 ) ) ) );')
  + '\n#if defined( RE_IndirectSpecular )\n\tradiance *= lmSpecOcc;\n#endif\n';
if (!BEGIN_BAKED.includes('vec3( 0.0 );') || !MAPS_BAKED.includes('lmSpecOcc')) console.warn('tiles: shader patch did not apply');
function bakedLit(m, lm, K, channel) {
  m.lightMap = lm; m.lightMapIntensity = Math.PI * K; lm.channel = channel;
  m.onBeforeCompile = (sh) => { sh.fragmentShader = sh.fragmentShader
    .replace('#include <lights_fragment_begin>', 'float lmSpecOcc = 1.0;\n' + BEGIN_BAKED).replace('#include <lights_fragment_maps>', MAPS_BAKED); };
  m.customProgramCacheKey = () => 'baked-lm'; m.needsUpdate = true;
}
// ---- legacy clip: discard fragments inside loaded tile boxes (three coords: x, -y_blender) ----
const MAXT = 16;
const CLIP = { uTB: { value: Array.from({ length: MAXT }, () => new THREE.Vector4(1e9, 1e9, 1e9, 1e9)) }, uTN: { value: 0 } };
// Only the legacy objects main.js hands in (garden GLB root + ground) are clipped, never the rest of the scene; a mesh marked
// userData.noTileClip (extras.js water inside the GLB) is skipped too, so water and wildlife stay where tiles load.
export function clipLegacy(roots) {
  const seen = new Set();
  for (const root of roots) root?.traverse((o) => { if (!o.isMesh || o.userData.noTileClip || o.material?.isShaderMaterial) return;
    for (const m of [o.material].flat()) { if (!m || seen.has(m)) continue; seen.add(m);
      const prev = m.onBeforeCompile, prevKey = m.customProgramCacheKey?.bind(m);
      m.onBeforeCompile = (sh, r) => { prev?.call(m, sh, r); sh.uniforms.uTB = CLIP.uTB; sh.uniforms.uTN = CLIP.uTN;
        sh.vertexShader = 'varying vec3 vTW;\n' + sh.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\n vTW = (modelMatrix * vec4(transformed, 1.0)).xyz;'
          .replace('modelMatrix * vec4(transformed', `modelMatrix * ${sh.vertexShader.includes('USE_INSTANCING') ? '' : ''}vec4(transformed`));
        sh.fragmentShader = `varying vec3 vTW; uniform vec4 uTB[${MAXT}]; uniform int uTN;\n` + sh.fragmentShader.replace('void main() {',
          `void main() {\n for (int i = 0; i < ${MAXT}; i++) { if (i >= uTN) break; vec4 b = uTB[i]; if (vTW.x > b.x && vTW.x < b.y && -vTW.z > b.z && -vTW.z < b.w && vTW.y < 30.0) discard; }`); };
      m.customProgramCacheKey = () => (prevKey ? prevKey() : '') + '|tileclip'; m.needsUpdate = true; } });
}
// Once a loaded tile fully covers a legacy mesh (its whole bounding box inside the loaded tile boxes and under the clip height,
// so the clip above already discards every pixel of it), the mesh is removed and its geometry, materials and textures freed
// unless something still in the scene uses them. Partly covered meshes stay (clipped). Children of a removed mesh are kept.
const CLIP_Y = 30;
function covered(bb, boxes) {   // bb: Box3 (three coords); boxes: Vector4(xMin, xMax, yMin, yMax) in x / -z, as uTB
  if (bb.isEmpty() || bb.max.y >= CLIP_Y) return false;
  const x0 = bb.min.x, x1 = bb.max.x, y0 = -bb.max.z, y1 = -bb.min.z;
  // split the box at every tile edge that crosses it; the middle of every piece must sit inside a loaded tile box
  const mids = (a, b, k) => { const c = [...new Set([a, b, ...boxes.flatMap((q) => [q[k[0]], q[k[1]]]).filter((v) => v > a && v < b)])].sort((p, q) => p - q);
    return c.length === 1 ? c : c.slice(1).map((v, i) => (v + c[i]) / 2); };
  const xs = mids(x0, x1, 'xy'), ys = mids(y0, y1, 'zw');
  return xs.every((cx) => ys.every((cy) => boxes.some((q) => cx > q.x && cx < q.y && cy > q.z && cy < q.w)));
}
const texturesOf = (m) => [...Object.values(m).filter((v) => v?.isTexture), ...Object.values(m.uniforms || {}).map((u) => u?.value).filter((v) => v?.isTexture)];
export function dropCoveredLegacy(scene, roots, boxes) {
  const bb = new THREE.Box3(), hit = [];
  for (const root of roots) root?.traverse((o) => { if (!o.isMesh || !o.parent || o.isInstancedMesh || o.isSkinnedMesh || o.userData.noTileClip || o.material?.isShaderMaterial) return;
    const g = o.geometry; if (!g.boundingBox) g.computeBoundingBox(); o.updateWorldMatrix(true, false);   // the mesh's own geometry, not its children
    if (covered(bb.copy(g.boundingBox).applyMatrix4(o.matrixWorld), boxes)) hit.push(o); });
  if (!hit.length) return { meshes: 0, textures: 0 };
  const geos = new Set(), mats = new Set();
  for (const o of hit) { for (const c of [...o.children]) o.parent.attach(c); o.removeFromParent(); geos.add(o.geometry); for (const m of [o.material].flat()) if (m) mats.add(m); }
  const usedG = new Set(), usedM = new Set(), usedT = new Set();
  scene.traverse((o) => { if (o.geometry) usedG.add(o.geometry); for (const m of [o.material].flat()) if (m) { usedM.add(m); for (const t of texturesOf(m)) usedT.add(t); } });
  let textures = 0; const usedS = new Set([...usedT].map((t) => t.source));   // glTF textures can share one image (source)
  for (const g of geos) if (!usedG.has(g)) g.dispose();
  for (const m of mats) if (!usedM.has(m)) { for (const t of texturesOf(m)) if (!usedT.has(t)) { usedT.add(t); t.dispose(); textures++;
    if (!usedS.has(t.source)) { usedS.add(t.source); t.image?.close?.(); t.image = null; } }   // close(): an ImageBitmap frees its pixels now, not at GC
    m.dispose(); }
  return { meshes: hit.length, textures };
}
// Phones: a picture is redrawn at half width and height before it reaches the GPU (a quarter of the memory; no new files to download).
// An ImageBitmap original is closed at once so its pixels are freed now, not at GC.
export function halfImage(img) {
  const w = img?.width, h = img?.height; if (!w || !h || (w <= 64 && h <= 64)) return img;
  const c = document.createElement('canvas'); c.width = Math.ceil(w / 2); c.height = Math.ceil(h / 2);
  const x = c.getContext('2d'); if (!x) return img;
  x.imageSmoothingEnabled = true; x.imageSmoothingQuality = 'high'; x.drawImage(img, 0, 0, c.width, c.height); img.close?.(); return c;
}
export function halveTexture(t) { if (t?.image) { t.image = halfImage(t.image); t.needsUpdate = true; } return t; }
function halveModelTextures(g) {   // every picture inside a tile model (the two scans), once per shared image
  const done = new Set();
  g.traverse((o) => { for (const m of [o.material].flat()) if (m) for (const t of texturesOf(m)) if (!done.has(t.source)) { done.add(t.source); halveTexture(t); } });
}
// Device rule (issue #32 D3): checked once at start. Returns 'off' | 'lo' | 'hi'.
// The bake holds the fountain's falling-water sheets and jet as solid surfaces, and Cycles bakes clear water near black.
// extras.js draws that water live (see-through streaks, userData.liveSheet), so a tile's baked copy showed as black drums behind it.
// A tile's env material now skips (discards) a pixel only when all of these hold: it sits on the wall of a live sheet (an upright
// cylinder taken from the sheet's world box), within its height, on an upright face, and its baked colour is near black.
// Stone in the same place (bowl lips, the column, the finial) is lit in the bake, so it stays.
const MAXS = 4;
const SHEETS = { uSA: { value: Array.from({ length: MAXS }, () => new THREE.Vector4()) }, uSB: { value: Array.from({ length: MAXS }, () => new THREE.Vector4()) }, uSN: { value: 0 } };
export function sheetsOf(roots) {   // live water sheets under these roots -> [{ x, z, r, y0, y1 }] (three coords)
  const out = [], bb = new THREE.Box3();
  for (const r of roots) r.traverse((o) => { if (!o.isMesh || !o.userData.liveSheet) return;
    o.updateWorldMatrix(true, false); if (!o.geometry.boundingBox) o.geometry.computeBoundingBox(); bb.copy(o.geometry.boundingBox).applyMatrix4(o.matrixWorld);
    out.push({ x: (bb.min.x + bb.max.x) / 2, z: (bb.min.z + bb.max.z) / 2, r: Math.max(bb.max.x - bb.min.x, bb.max.z - bb.min.z) / 2, y0: bb.min.y, y1: bb.max.y }); });
  return out;
}
export function setSheets(list) {
  const n = Math.min(list.length, MAXS); if (list.length > MAXS) console.warn(`tiles: ${list.length} live water sheets, only ${MAXS} cut from the bake`);
  for (let i = 0; i < n; i++) { const s = list[i]; SHEETS.uSA.value[i].set(s.x, s.z, s.r, 0); SHEETS.uSB.value[i].set(s.y0, s.y1, 0, 0); }
  SHEETS.uSN.value = n; return n;
}
export const SHEET_DARK = 0.003;   // linear baked value (before x K); the black water bakes at <= ~0.001, lit stone at >= ~0.004
export function cutBakedSheets(m) {   // m: a tile's env MeshBasicMaterial (map = bake, color = K)
  const K = m.color.r;
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, SHEETS, { uSK: { value: SHEET_DARK * K } });
    sh.vertexShader = 'varying vec3 vSW;\n' + sh.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\n  vSW = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = `varying vec3 vSW;\nuniform vec4 uSA[${MAXS}];\nuniform vec4 uSB[${MAXS}];\nuniform int uSN;\nuniform float uSK;\n` + sh.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
  { vec3 fn = normalize(cross(dFdx(vSW), dFdy(vSW))); bool dark = max(max(diffuseColor.r, diffuseColor.g), diffuseColor.b) < uSK;
    if (dark && abs(fn.y) < 0.5) for (int i = 0; i < ${MAXS}; i++) { if (i >= uSN) break; float r = length(vSW.xz - uSA[i].xy);
      if (vSW.y >= uSB[i].x && vSW.y <= uSB[i].y && r >= 0.85 * uSA[i].z - 0.01 && r <= 1.08 * uSA[i].z + 0.01) discard; } }`);
  };
  m.customProgramCacheKey = () => 'bakedsheet';
  return m;
}
// Real displays (builds.js) replace a placeholder that is baked into a tile's monument mesh: every PM_* triangle whose centre lies
// in one of the `boxes` (Blender metres [xMin, xMax, yMin, yMax], below 3 m) is dropped from the index. Returns the count.
export function cutBoxes(g, boxes) {
  if (!boxes?.length) return 0;
  let cut = 0; const v = new THREE.Vector3(), c = new THREE.Vector3();
  g.updateWorldMatrix(true, true);
  g.traverse((o) => {
    if (!o.isMesh || !/^PM_/.test(o.material?.name || '')) return;
    const geo = o.geometry, p = geo.attributes.position, idx = geo.index, n = idx ? idx.count : p.count, keep = [];
    for (let t = 0; t < n; t += 3) {
      c.set(0, 0, 0);
      for (let k = 0; k < 3; k++) c.add(v.fromBufferAttribute(p, idx ? idx.getX(t + k) : t + k));
      c.multiplyScalar(1 / 3).applyMatrix4(o.matrixWorld);
      const x = c.x, y = -c.z, hit = c.y < 3 && boxes.some((b) => x > b[0] && x < b[1] && y > b[2] && y < b[3]);
      if (hit) cut++; else for (let k = 0; k < 3; k++) keep.push(idx ? idx.getX(t + k) : t + k);
    }
    if (keep.length < n) { geo.setIndex(keep); for (const gr of geo.groups) gr.count = Math.min(gr.count, keep.length - gr.start); }
  });
  return cut;
}
// A real display that replaces a lidar scan (builds.js `dropNodes`): the scan's node, by name, is removed from the tile model (with its
// geometry and pictures). Returns the set of names found. The tile files themselves never change (CI pins their hashes).
export function dropNodes(g, names) {
  const found = new Set();
  for (const n of names || []) {
    const o = g.getObjectByName(n); if (!o) continue;
    found.add(n); o.removeFromParent();
    o.traverse((m) => { if (!m.isMesh) return; m.geometry?.dispose(); for (const mat of [].concat(m.material || [])) { for (const k of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'emissiveMap']) mat[k]?.dispose?.(); mat.dispose?.(); } });
  }
  return found;
}
export function tileSet(Q, env = globalThis) {
  const t = Q.get('tiles');
  if (t === 'off' || Q.has('notiles')) return 'off';
  if (t === 'hi') return 'hi';
  if (t === 'lo' || Q.has('lo')) return 'lo';
  const mm = (q) => { try { return !!env.matchMedia?.(q).matches; } catch { return false; } };
  const nav = env.navigator || {};
  if (mm('(pointer: coarse)') || mm('(max-width: 700px)') || nav.connection?.saveData === true) return 'lo';
  if (typeof nav.deviceMemory === 'number' && nav.deviceMemory <= 4) return 'lo';
  return 'hi';
}
const TU = (p) => 'assets/tiles/' + p;   // D9: every tile URL is relative to the viewer page, through this one helper
class Logged extends Error {}              // already reported with one console.error line
const fail = (what, e) => { console.error('tiles: failed', what, e?.message || e || ''); return new Logged(what); };
const getJSON = async (f) => { try { const r = await fetch(f); if (!r.ok) throw new Error('HTTP ' + r.status); return await r.json(); } catch (e) { throw e instanceof Logged ? e : fail(f, e); } };
const nextFrame = () => new Promise((r) => requestAnimationFrame(() => r()));
const hash = (str) => { let h = 2166136261; for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };
const rng = (seed) => () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

// ctx: { scene, renderer, camera, gltf, TREES, Q, mode: 'lo'|'hi', legacy: Object3D[] (clipped under tiles), focus?: Vector3, progress?(text), status?(text|null), onImposterFail?(type),
//        builds?: { clear: [box], drop: [node name], polished: [{ x, y, mats }], patches: [{ bounds, mesh, tex }] } (builds.js: placeholders cut out, real displays share the tile's reflections and ground) }
export async function setupTiles(ctx) {
  const { scene, renderer, camera, gltf, TREES, Q } = ctx;
  const phone = ctx.mode === 'lo';
  const state = { tiles: [], loaded: 0, settled: 0, total: 0, order: [], failed: [], legacyFreed: { meshes: 0, textures: 0 }, grassOn: !Q.has('nograss'), mode: ctx.mode, want: ctx.focus ? ctx.focus.clone() : null, loading: null };
  const noop = { impTypes: new Set(), state, rest: Promise.resolve(), tick() {}, prioritize() {}, startImposters: async () => {} };
  let IDX;
  try { IDX = await getJSON(TU('index.json')); if (!Array.isArray(IDX?.tiles)) throw new Error('bad index'); }
  catch (e) { if (!(e instanceof Logged)) fail(TU('index.json'), e); return noop; }
  const aniso = renderer.capabilities.getMaxAnisotropy();
  const ld = (f, half = false) => new Promise((res, rej) => new THREE.TextureLoader().load(f, (t) => { t.colorSpace = SRGB; t.flipY = false; t.anisotropy = aniso; if (half) halveTexture(t); res(t); }, undefined, () => rej(fail(f))));
  clipLegacy(ctx.legacy || []);
  state.sheets = setSheets(sheetsOf(ctx.legacy || []));   // live fountain water: its black baked copy is skipped in each tile
  const imposters = (IDX.imposters || []).filter((imp) => imp?.type && imp.file && [...(TREES?.instances || []).filter((i) => i.type === imp.type), ...(imp.extra || [])].length);
  const impTypes = new Set(imposters.map((i) => i.type));
  state.total = IDX.tiles.length;
  const say = (t) => ctx.progress?.(t);
  const focus = () => state.want || camera.position;
  const pending = [...IDX.tiles];
  const pickNext = () => { const f = focus(); let bi = -1, bd = Infinity;
    pending.forEach((t, i) => { const d = dist2(t.core, f); if (d < bd) { bd = d; bi = i; } }); return bi < 0 ? null : pending.splice(bi, 1)[0]; };
  const settle = (t, ok) => { state.settled++; if (!ok) state.failed.push(t.name);
    if (state.want && dist2(t.core, state.want) === 0) state.want = null;   // the requested spot is covered (or its tile failed): back to nearest-to-camera
    ctx.status?.(`Improving quality… ${state.settled} / ${state.total}`, state.settled >= state.total); };
  const loadOne = async (t) => {
    state.order.push(t.name); state.loading = t.name;
    const M = await getJSON(TU(t.name + '/tile.json'));
    const T = M.tex, pick = (n) => (phone ? T[n].lo : T[n].file);
    const names = ['env_combined', 'ground', 'mon_albedo', 'mon_irr'].filter((n) => T[n]); let texDone = 0, glbPct = 0;
    const show = () => say(`Loading garden detail ${t.name}… model ${glbPct}%, pictures ${texDone} / ${names.length}`); show();
    const need = (n) => (T[n] ? ld(pick(n)).then((x) => { texDone++; show(); return x; }) : null);
    const [g, tEnv, tGround, tAlb, tIrr] = await Promise.all([
      new Promise((res, rej) => gltf.load(M.glb, (x) => res(x.scene), (e) => { if (e.total) { const p = Math.round(100 * e.loaded / e.total); if (p !== glbPct) { glbPct = p; show(); } } }, (e) => rej(fail(M.glb, e)))),
      need('env_combined'), need('ground'), need('mon_albedo'), need('mon_irr')]);
    if (phone) halveModelTextures(g);   // phones: the scans' own pictures at half size (tile pictures already use the _lo set)
    try { state.cut = (state.cut || 0) + cutBoxes(g, ctx.builds?.clear); } catch (e) { console.error('tiles: placeholder cut failed', t.name, e?.message || e); }
    const dropped = dropNodes(g, ctx.builds?.drop);
    const scanLM = {};
    for (const [sc, n] of Object.entries(M.scans || {})) { if (dropped.has('T_' + t.name + '_' + sc.slice(4))) continue; try { scanLM['T_' + t.name + '_' + sc.slice(4)] = { tex: await ld(pick(n)), K: T[n].K }; } catch (e) { if (!(e instanceof Logged)) fail(pick(n), e); } }
    const polished = [];
    const mats = {};
    g.traverse((o) => {
      if (!o.isMesh) return; o.castShadow = false; o.receiveShadow = false;
      const m = o.material, n = m.name || '';
      if (n.startsWith('PB_env')) o.material = mats.env ??= cutBakedSheets(new THREE.MeshBasicMaterial({ map: tEnv, color: new THREE.Color().setScalar(T.env_combined.K), side: THREE.DoubleSide }));
      else if (n.startsWith('PB_ground')) o.material = mats.ground ??= new THREE.MeshBasicMaterial({ map: tGround, color: new THREE.Color().setScalar(T.ground.K) });
      else if (n.startsWith('PM_')) { const k = n.split('.')[0];
        if (!mats[k]) { const mm = m.clone(); mm.map = tAlb; mm.color.set(0xffffff); bakedLit(mm, tIrr, T.mon_irr.K, 0); mm.envMapIntensity = k.includes('polished') ? 1.0 : 0.5; mats[k] = mm; if (k.includes('polished')) polished.push(mm); }
        o.material = mats[k]; }
      else { // scan (Horn / angel): own textures on uv0, lightmap on uv1
        let p = o; while (p && !scanLM[p.name]) p = p.parent; const L = p && scanLM[p.name];
        if (L?.tex) { bakedLit(m, L.tex, L.K, 1); polished.push(m); }
        if (m.map && m.transparent) { m.alphaTest = 0.5; m.transparent = false; m.side = THREE.DoubleSide; }
      }
    });
    scene.add(g);
    const c = M.core; CLIP.uTB.value[state.loaded].set(c[0], c[1], c[2], c[3]); state.loaded++; CLIP.uTN.value = state.loaded;
    const inCore = (x, y) => x >= c[0] && x < c[1] && y >= c[2] && y < c[3];
    for (const b of ctx.builds?.polished || []) if (inCore(b.x, b.y)) polished.push(...b.mats);   // a real display here: this tile's reflections
    for (const p of ctx.builds?.patches || []) if (inCore((p.bounds[0] + p.bounds[1]) / 2, (p.bounds[2] + p.bounds[3]) / 2)) p.mesh.visible = true;
    try { const d = dropCoveredLegacy(scene, ctx.legacy || [], CLIP.uTB.value.slice(0, state.loaded)); state.legacyFreed.meshes += d.meshes; state.legacyFreed.textures += d.textures; }
    catch (e) { console.error('tiles: freeing the old garden failed', e?.message || e); }
    const rec = { name: t.name, core: c, group: g, grass: null, polished, meta: M, groundImg: tGround?.image };
    state.tiles.push(rec);
    try { if (!phone && !Q.has('noprobe')) addProbe(renderer, scene, rec); } catch (e) { console.error('tiles: probe failed', t.name, e?.message || e); }
    try { if (state.grassOn && rec.groundImg) rec.grass = addGrass(ctx, rec, phone ? 8000 : 30000); } catch (e) { console.error('tiles: grass failed', t.name, e?.message || e); }
  };
  const runOne = async (t) => { let ok = false;
    try { await loadOne(t); ok = true; } catch (e) { if (!(e instanceof Logged)) fail(t.name, e); }
    state.loading = null; settle(t, ok); return ok; };
  // the one tile nearest to the start camera / ?d= display loads first; the rest stream one at a time, nearest to the CURRENT camera
  // (not awaited: the loading screen would pass 30 s on Fast 4G; the legacy garden shows until the tile arrives)
  const first = pickNext(), firstP = first ? runOne(first) : Promise.resolve();
  const rest = (async () => { await firstP; await nextFrame(); for (let t; (t = pickNext()); ) { await runOne(t); await nextFrame(); } })();
  const tick = () => { for (const r of state.tiles) if (r.grass) r.grass.visible = dist2(r.core, camera.position) < 22 * 22; };
  const prioritize = (p) => { state.want = p ? p.clone() : null; };   // a goTo / teleport: the tile at p loads next
  const startImposters = async () => { await nextFrame();   // after the first frame
    for (const imp of imposters) addImposter(ctx, imp, ld).catch((e) => { if (!(e instanceof Logged)) fail(imp.file, e); ctx.onImposterFail?.(imp.type); }); };
  return { impTypes, state, rest, firstP, tick, prioritize, startImposters };
}
function dist2(c, p) { const x = p.x, y = -p.z; const dx = Math.max(c[0] - x, 0, x - c[1]), dy = Math.max(c[2] - y, 0, y - c[3]); return dx * dx + dy * dy; }
// ---- reflections: one cube probe per tile (rendered once, at stone height, after the tile loads) ----
function addProbe(renderer, scene, rec) {
  const c = rec.core, rt = new THREE.WebGLCubeRenderTarget(256, { type: THREE.HalfFloatType });
  const cc = new THREE.CubeCamera(0.1, 400, rt); cc.position.set((c[0] + c[1]) / 2, 1.0, -(c[2] + c[3]) / 2); scene.add(cc);
  const pm = new THREE.PMREMGenerator(renderer);
  requestAnimationFrame(() => { const tm = renderer.toneMapping; renderer.toneMapping = THREE.NoToneMapping; cc.update(renderer, scene); renderer.toneMapping = tm;
    const env = pm.fromCubemap(rt.texture).texture; for (const m of rec.polished) { m.envMap = env; m.needsUpdate = true; } rt.dispose(); pm.dispose(); scene.remove(cc); });
}
// ---- imposters: one 8-view atlas per tree type; rejects (after one console.error) when the atlas fails, so the caller can restore the legacy cards ----
async function addImposter(ctx, imp, ld) {
  const { scene, TREES } = ctx;
  const inst = [...(TREES?.instances || []).filter((i) => i.type === imp.type), ...(imp.extra || [])]; if (!inst.length) return;
  const at = await ld(imp.file, ctx.mode === 'lo');   // phones: half-size atlas
  {
      at.flipY = true; at.needsUpdate = true; at.generateMipmaps = true; at.minFilter = THREE.LinearMipmapLinearFilter;
      const geo = new THREE.InstancedBufferGeometry(); const q = new THREE.PlaneGeometry(1, 1); q.translate(0, 0.5, 0);
      geo.index = q.index; geo.setAttribute('position', q.attributes.position); geo.setAttribute('uv', q.attributes.uv);
      const off = new Float32Array(inst.length * 4), rot = new Float32Array(inst.length);
      inst.forEach((i, k) => { off.set([i.pos[0], i.pos[2] || 0, -i.pos[1], (i.scale || 1) / (imp.baseScale || 1)], k * 4); rot[k] = THREE.MathUtils.degToRad(i.rotZdeg ?? imp.rotZdeg ?? 0) - (imp.rotZ || 0); });
      geo.setAttribute('aOff', new THREE.InstancedBufferAttribute(off, 4)); geo.setAttribute('aRot', new THREE.InstancedBufferAttribute(rot, 1)); geo.instanceCount = inst.length;
      const mat = new THREE.ShaderMaterial({ uniforms: { atlas: { value: at }, size: { value: imp.size }, K: { value: 6.0 }, ...THREE.UniformsLib.fog }, fog: true,
        vertexShader: `attribute vec4 aOff; attribute float aRot; uniform float size; varying vec2 vUv; varying float vAng;
          #include <fog_pars_vertex>
          void main(){ vec3 c = aOff.xyz; float s = size * aOff.w; vec3 toCam = cameraPosition - c; toCam.y = 0.0; toCam = normalize(toCam);
            vec3 right = vec3(-toCam.z, 0.0, toCam.x); vec3 p = c + right * position.x * s + vec3(0.0, position.y * s, 0.0);
            vAng = atan(-toCam.z, toCam.x) - aRot; vUv = uv; vec4 mvPosition = viewMatrix * vec4(p, 1.0); gl_Position = projectionMatrix * mvPosition;
            #include <fog_vertex>
          }`,
        fragmentShader: `uniform sampler2D atlas; uniform float K; varying vec2 vUv; varying float vAng;
          #include <fog_pars_fragment>
          vec4 frame(float k){ k = mod(k, 8.0); vec2 o = vec2(mod(k, 4.0), 1.0 - floor(k / 4.0)) * vec2(0.25, 0.5); return texture2D(atlas, o + vUv * vec2(0.25, 0.5)); }
          void main(){ float f = mod(vAng / 0.78539816, 8.0); float k0 = floor(f); float t = f - k0;
            vec4 c = mix(frame(k0), frame(k0 + 1.0), smoothstep(0.25, 0.75, t));
            if (c.a < 0.5) discard; vec3 col = c.rgb * K * 0.62; float l = dot(col, vec3(0.2126, 0.7152, 0.0722)); col = max(mix(vec3(l), col, 1.9), 0.0);
            gl_FragColor = vec4(col, 1.0);
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
            #include <fog_fragment>
          }`, side: THREE.DoubleSide });
      const mesh = new THREE.Mesh(geo, mat); mesh.frustumCulled = false; scene.add(mesh);
  }
}
// ---- better near grass: 9-blade clumps, curved 3-segment blades, root darkening, tip lightening, hue jitter, wind ----
function addGrass(ctx, rec, COUNT) {
  const { scene } = ctx; const img = rec.groundImg, G = rec.meta.ground, K = rec.meta.tex.ground.K;
  const N = 1024, cv = document.createElement('canvas'); cv.width = cv.height = N; const cx = cv.getContext('2d', { willReadFrequently: true });
  cx.drawImage(img, 0, 0, N, N);
  const w = G.xMax - G.xMin, h = G.yMax - G.yMin;
  for (const p of ctx.builds?.patches || []) { const im = p.tex?.image, b = p.bounds; if (!im?.width) continue;   // a real display's ground patch (old shadow gone)
    try { cx.drawImage(im, (b[0] - G.xMin) / w * N, (G.yMax - b[3]) / h * N, (b[1] - b[0]) / w * N, (b[3] - b[2]) / h * N); } catch { /* not drawable: keep the bake */ } }
  const px = cx.getImageData(0, 0, N, N).data, pos = [], col = [], R = rng(hash(rec.name)), rnd = (a, b) => a + R() * (b - a);
  let tries = 0;
  while (pos.length / 4 < COUNT && tries++ < COUNT * 8) {
    const u = R(), v = R(); const ix = Math.min(N - 1, u * N | 0), iy = Math.min(N - 1, v * N | 0);
    const k = (iy * N + ix) * 4, r = px[k], g = px[k + 1], b = px[k + 2];
    if (!(g > r * 1.08 && g > b * 1.25 && g > 14)) continue;     // lawn pixels only (pads, paths, soil, flowers excluded)
    pos.push(G.xMin + u * w, 0, -(G.yMax - v * h), rnd(0, 6.283)); col.push(r / 255, g / 255, b / 255);
  }
  const P = [], H = [], I = [];
  for (let j = 0; j < 9; j++) { const a = j * 2.4 + rnd(0, 0.6), d = rnd(0.0, 0.04), bx = Math.cos(a) * d, bz = Math.sin(a) * d;
    const hgt = rnd(0.05, 0.13), wd = rnd(0.0035, 0.0065), lean = rnd(0.015, 0.05), la = a + rnd(-0.7, 0.7), ra = a + 1.57, rx = Math.cos(ra), rz = Math.sin(ra), base = P.length / 3;
    for (let s = 0; s <= 3; s++) { const t = s / 3, ww = wd * (1 - t * 0.85), off = lean * t * t;
      const x = bx + Math.cos(la) * off, z = bz + Math.sin(la) * off, y = hgt * t;
      P.push(x - rx * ww, y, z - rz * ww, x + rx * ww, y, z + rz * ww); H.push(t, t); }
    for (let s = 0; s < 3; s++) { const q = base + s * 2; I.push(q, q + 1, q + 2, q + 1, q + 3, q + 2); } }
  const geo = new THREE.InstancedBufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); geo.setAttribute('hfac', new THREE.Float32BufferAttribute(H, 1)); geo.setIndex(I);
  geo.setAttribute('aPos', new THREE.InstancedBufferAttribute(new Float32Array(pos), 4));
  geo.setAttribute('aCol', new THREE.InstancedBufferAttribute(new Float32Array(col), 3)); geo.instanceCount = pos.length / 4;
  const mat = new THREE.ShaderMaterial({ side: THREE.DoubleSide, uniforms: { t: { value: 0 }, fade: { value: 15 } },
    vertexShader: `attribute vec4 aPos; attribute vec3 aCol; attribute float hfac; uniform float t; uniform float fade; varying vec3 vC; varying float vH; varying float vJ;
      void main(){ float c = cos(aPos.w), s = sin(aPos.w); vec3 p = vec3(c * position.x - s * position.z, position.y, s * position.x + c * position.z);
        float dist = distance(cameraPosition.xz, aPos.xz); float k = 1.0 - smoothstep(fade * 0.55, fade, dist); p *= k;
        float wv = sin(t * 1.6 + aPos.x * 0.8 + aPos.z * 0.6) + 0.4 * sin(t * 3.1 + aPos.x * 2.3);
        p.x += hfac * hfac * 0.014 * wv; p.z += hfac * hfac * 0.008 * wv;
        vC = aCol; vH = hfac; vJ = fract(sin(dot(aPos.xz, vec2(12.9898, 78.233))) * 43758.5453);
        gl_Position = projectionMatrix * viewMatrix * vec4(aPos.xyz + p, 1.0); }`,
    fragmentShader: `varying vec3 vC; varying float vH; varying float vJ;
      void main(){ vec3 lin = pow(vC, vec3(2.2)) * ${K.toFixed(1)};
        vec3 hue = mix(vec3(0.92, 1.0, 0.85), vec3(1.12, 1.05, 0.78), vJ);                 // blade-to-blade hue jitter (fresh vs dry)
        vec3 c = lin * hue * mix(0.42, 1.0, smoothstep(0.0, 0.55, vH)) * mix(1.0, 1.28, smoothstep(0.6, 1.0, vH));   // root shade, sunlit tip
        gl_FragColor = vec4(c, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }` });
  const m = new THREE.Mesh(geo, mat); m.frustumCulled = false; m.visible = false; scene.add(m);
  const clock = new THREE.Clock(); m.onBeforeRender = () => { mat.uniforms.t.value = clock.getElapsedTime(); };
  return m;
}
