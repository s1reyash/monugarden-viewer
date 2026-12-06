// Estate Garden Showroom – interactive viewer (Street View nav on the node graph: drop in, hop, look 360°; fade engage of displays, ?d= deep links; ?walk=1 is a hidden hook for the old walk; rev11: CALLAHAN 18138 cross rebuilt from vendor drawing; rev10: South Court, water, ambient audio, wildlife). Static, no build step. three.js r170 vendored in ./vendor.
// Data: data/showroom.json (displays + node graph `nodes`/`edges`, Blender coords), assets/bake_meta.json, assets/trees.json.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RGBELoader } from 'three/addons/loaders/RGBELoader.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { CSS2DRenderer, CSS2DObject } from 'three/addons/renderers/CSS2DRenderer.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { setupExtras } from './extras.js';
import { setupTiles, tileSet, halveTexture } from './tiles.js';
import { addBuilds } from './builds.js';   // real displays built from shop drawings (rows with a `build` object in showroom.json)   // issue #32: estate garden as baked tiles (never loaded for other scenes)
import { tourOrder, stepIndex, autoTick, nearestStop, caption, mapFrame, bearing, pickOnMap } from './tour.js';   // guided tour bar + minimap (pure logic)
import { photoFromQuery, photoKey } from './photo.js';   // photo mode: hide every overlay for a clean frame (pure logic)

const Q = new URLSearchParams(location.search);
let photo = false;   // photo mode state (set from ?photo, the Photo button or the P key; see setPhoto)
if (Q.has('guides')) document.documentElement.classList.add('guides');   // outlines the 44 px arrow / marker hit boxes
// embedded on an organization's own site (/embed/v/?org=<id>): its name, full screen and the Ask form. Only loaded then.
if (Q.has('org')) import('./embed-cta.js').then((m) => m.setupEmbed(Q)).catch(() => {});
// Scenes: ?scene=<key> picks a registry entry (key only, never used in a URL or HTML); unknown/empty -> estate (paths unchanged).
const SCENES = {
  estate: { dir: '', glb: 'garden_web.glb', extras: true },
  rosary: { dir: 'scenes/rosary/', glb: 'rosary_web.glb', extras: false, title: 'St. Francis Rosary Garden', sub: 'interactive preview · rosary-v2-1' },
};
const SCENE_KEY = Q.get('scene') ?? '';
const SCENE = Object.hasOwn(SCENES, SCENE_KEY) ? SCENES[SCENE_KEY] : SCENES.estate;
const A = (f) => SCENE.dir + 'assets/' + f;
const $ = (id) => document.getElementById(id);
if (SCENE.title) {   // non-default scene: title + header from the registry (DOM text only); estate keeps index.html as is
  document.title = SCENE.title + ' · ' + SCENE.sub;
  const hd = document.querySelector('#bar .title'), sp = hd.querySelector('span') ?? document.createElement('span');
  sp.textContent = SCENE.sub; hd.replaceChildren(document.createTextNode(SCENE.title + ' '), sp);
}
// Blender (x east, y north, z up) -> three.js (x, y up, z = -north)
const B = (p, z) => new THREE.Vector3(p[0], z ?? p[2] ?? 0, -p[1]);

const [DATA, BAKE, TREES] = await Promise.all([SCENE.dir + 'data/showroom.json', A('bake_meta.json'), A('trees.json')]
  .map((u) => fetch(u).then((r) => (r.ok ? r.json() : null)).catch(() => null)));
const EYE = DATA.eyeHeight;

// ---------- renderer / scene ----------
const ESTATE = SCENE === SCENES.estate;
const TILE_MODE = ESTATE ? tileSet(Q) : 'off';   // device rule, checked once (tiles.js)
// phones (the 'lo' tile set): lighter drawing. The light is baked into the tiles, so no live shadows; no edge smoothing; 1x resolution.
const LITE = TILE_MODE === 'lo';
const renderer = new THREE.WebGLRenderer({ antialias: !LITE, powerPreference: 'high-performance', preserveDrawingBuffer: Q.has('debug') });
renderer.setPixelRatio(Math.min(devicePixelRatio, LITE ? 1 : 2));
renderer.setSize(innerWidth, innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
// look (issue #32, estate only): ACES, exposure 0.62, light fog (?agx restores AgX); every other scene keeps AgX, exposure 1.0, no fog
renderer.toneMapping = ESTATE && !Q.has('agx') ? THREE.ACESFilmicToneMapping : THREE.AgXToneMapping;
renderer.toneMappingExposure = +(Q.get('exposure') || (ESTATE ? 0.62 : 1.0));
renderer.shadowMap.enabled = !LITE; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
$('app').appendChild(renderer.domElement);
const labels = new CSS2DRenderer(); labels.setSize(innerWidth, innerHeight);
Object.assign(labels.domElement.style, { position: 'fixed', inset: '0', pointerEvents: 'none' }); labels.domElement.id = 'labels';   // photo mode hides #labels (every tag and label)
$('app').appendChild(labels.domElement);

const scene = new THREE.Scene();
if (ESTATE) scene.fog = new THREE.Fog(0xc8d5e2, 45, 650);   // mild aerial perspective
const camera = new THREE.PerspectiveCamera(55, innerWidth / innerHeight, 0.05, 12000);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true; controls.dampingFactor = 0.08; controls.enablePan = false;

const tl = new THREE.TextureLoader();
// half: on phones (LITE) the picture is redrawn at half width and height once loaded (a quarter of the memory); desktop unchanged
const tex = (u, srgb = true, rep = false, half = false) => { const t = tl.load(u, half && LITE ? halveTexture : undefined); if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  if (rep) t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = renderer.capabilities.getMaxAnisotropy(); return t; };

// ---------- sky / horizon: Cycles equirect render of everything beyond ~150 m (ridges, tree belts, clouds, haze) ----------
{
  const t = tex(A(BAKE?.pano?.file || 'horizon_pano.jpg'), true, false, true);
  const m = new THREE.ShaderMaterial({ uniforms: { map: { value: t } }, side: THREE.BackSide, depthWrite: false, toneMapped: false,
    vertexShader: 'varying vec3 vD; void main(){ vD = position; vec4 p = projectionMatrix * modelViewMatrix * vec4(position,1.); gl_Position = p.xyww; }',
    fragmentShader: `uniform sampler2D map; varying vec3 vD;
      void main(){ vec3 d = normalize(vD); vec2 uv = vec2(atan(d.z, d.x) / 6.2831853 + 0.5, asin(clamp(d.y,-1.,1.)) / 3.1415927 + 0.5);
      gl_FragColor = texture2D(map, uv);
      #include <colorspace_fragment>
      }` });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(10000, 64, 32), m); sky.renderOrder = -10; sky.frustumCulled = false;
  sky.onBeforeRender = () => sky.position.copy(camera.position); scene.add(sky);
}
// ---------- image-based light from the same CC0 HDRI used in Cycles + matching sun ----------
new RGBELoader().load(A(BAKE?.env?.file || 'env_1k.hdr'), (hdr) => {
  hdr.mapping = THREE.EquirectangularReflectionMapping;
  const pm = new THREE.PMREMGenerator(renderer); scene.environment = pm.fromEquirectangular(hdr).texture; hdr.dispose();
  scene.environmentRotation.y = THREE.MathUtils.degToRad(-(BAKE?.env?.hdriRotZdeg || 0));
  scene.environmentIntensity = 0.85;
});
const sunDir = B(DATA.sun.directionBlender).normalize();           // direction light travels
const sun = new THREE.DirectionalLight(0xfff0d8, 2.6);
sun.position.copy(sunDir).multiplyScalar(-90).add(new THREE.Vector3(0, 0, 6)); sun.target.position.set(0, 0, 6);
Object.assign(sun.shadow.camera, { left: -44, right: 44, top: 50, bottom: -50, near: 1, far: 220 });
sun.shadow.mapSize.set(3072, 3072); sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.03; sun.castShadow = !LITE;
scene.add(sun, sun.target, new THREE.HemisphereLight(0xbfd6ff, 0x5a6b3a, 0.25));

// ---------- ground: Cycles top-down bake of lawn, paths, beds, flowers, aprons (includes baked shadows) ----------
const LEGACY = [];   // the old garden (ground + GLB): the only objects tiles.js hides under a loaded tile
if (BAKE?.ground) {
  const g = BAKE.ground, w = g.xMax - g.xMin, h = g.yMax - g.yMin;
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: tex(A(g.file), true, false, true), toneMapped: false }));
  mesh.rotation.x = -Math.PI / 2; mesh.position.set((g.xMin + g.xMax) / 2, 0.0, -(g.yMin + g.yMax) / 2); scene.add(mesh);
  // surrounding lawn out to where the panorama takes over
  const lt = tex(A('lawn_tile.jpg'), true, true); lt.wrapS = lt.wrapT = THREE.MirroredRepeatWrapping; lt.repeat.set(36, 36);
  const ring = new THREE.Mesh(new THREE.CircleGeometry(180, 96), new THREE.MeshBasicMaterial({ map: lt, toneMapped: false, polygonOffset: true, polygonOffsetFactor: 2, polygonOffsetUnits: 2 }));
  ring.rotation.x = -Math.PI / 2; ring.position.set(0, -0.01, -10); scene.add(ring); LEGACY.push(mesh, ring);
}

// ---------- garden architecture, hedges, conservatory, monuments (GLB) ----------
const boxUV = (mesh, size) => {   // world-space box projection (glTF can't carry Blender's world-mapped textures)
  const g = mesh.geometry; mesh.updateWorldMatrix(true, false);
  const p = g.attributes.position, n = g.attributes.normal; if (!p || !n) return;
  const uv = new Float32Array(p.count * 2), v = new THREE.Vector3(), nn = new THREE.Vector3(), nm = new THREE.Matrix3().getNormalMatrix(mesh.matrixWorld);
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i).applyMatrix4(mesh.matrixWorld); nn.fromBufferAttribute(n, i).applyMatrix3(nm);
    const ax = Math.abs(nn.x), ay = Math.abs(nn.y), az = Math.abs(nn.z);
    let u, w; if (ay >= ax && ay >= az) { u = v.x; w = v.z; } else if (ax >= az) { u = v.z; w = v.y; } else { u = v.x; w = v.y; }
    uv[2 * i] = u / size; uv[2 * i + 1] = w / size;
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
};
const speckle = (hex, contrast = 0.35, s = 512, fleck = 0.03) => {      // procedural granite crystal texture (sRGB canvas)
  const c = document.createElement('canvas'); c.width = c.height = s; const x = c.getContext('2d');
  const col = new THREE.Color(hex); x.fillStyle = '#' + col.getHexString(); x.fillRect(0, 0, s, s);
  for (let i = 0; i < s * s / 7; i++) { const k = Math.random(); const l = k < 0.5 ? 1 - contrast * Math.random() : 1 + contrast * 2.2 * Math.random();
    const cc = col.clone().multiplyScalar(l); if (Math.random() < fleck) cc.setRGB(0.85, 0.85, 0.85);
    x.fillStyle = '#' + cc.getHexString(); const r = 0.6 + Math.random() * 1.8; x.fillRect(Math.random() * s, Math.random() * s, r, r); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; return t;
};
const swirl = (hex, swirlHex, pol) => {   // Paradiso-type: dark brown/black ground with copper-red flowing swirls
  const t = speckle(hex, pol ? 0.2 : 0.35, 512, 0.01), c = t.image, x = c.getContext('2d'), s = c.width; x.globalAlpha = 0.46; x.filter = 'blur(2px)';
  const sc = new THREE.Color(swirlHex); if (!pol) sc.multiplyScalar(1.3);
  for (let i = 0; i < 18; i++) { x.strokeStyle = '#' + sc.clone().multiplyScalar(0.6 + Math.random() * 0.8).getHexString(); x.lineWidth = 2 + Math.random() * 9;
    x.beginPath(); let px = Math.random() * s, py = Math.random() * s; x.moveTo(px, py);
    for (let k = 0; k < 4; k++) { const nx = px + (Math.random() - 0.5) * s * 0.7, ny = py + (Math.random() - 0.3) * s * 0.5; x.bezierCurveTo(px + (Math.random() - .5) * 200, py + (Math.random() - .5) * 200, nx + (Math.random() - .5) * 200, ny, nx, ny); px = nx; py = ny; }
    x.stroke(); }
  x.filter = 'none'; x.globalAlpha = 1; t.needsUpdate = true; return t;
};
const marbleTex = () => { const t = speckle(0xd8d8d4, 0.08, 512, 0), c = t.image, x = c.getContext('2d'), s = c.width; x.filter = 'blur(1.5px)';
  for (let i = 0; i < 14; i++) { x.globalAlpha = 0.18 + Math.random() * 0.25; x.strokeStyle = '#8a8d92'; x.lineWidth = 0.6 + Math.random() * 2.2; x.beginPath();
    let px = Math.random() * s, py = 0; x.moveTo(px, py); while (py < s) { px += (Math.random() - 0.5) * 60; py += 20 + Math.random() * 40; x.lineTo(px, py); } x.stroke(); }
  x.filter = 'none'; x.globalAlpha = 1; t.needsUpdate = true; return t; };
const pbrTex = (id) => ({ map: tex(`assets/tex/${id}_diff_1k.jpg`, true, true, true), normalMap: tex(`assets/tex/${id}_nor_gl_1k.jpg`, false, true, true),
  roughnessMap: tex(`assets/tex/${id}_rough_1k.jpg`, false, true, true) });
const MATS = {};
// the garden wall's brick and stone; the shop buildings (shops3d.js) use the very same materials
const brickMat = () => (MATS.brick ??= new THREE.MeshStandardMaterial({ ...pbrTex('red_brick_03'), roughness: 1 }));
const limeMat = () => (MATS.lime ??= new THREE.MeshStandardMaterial({ ...pbrTex('white_sandstone_blocks_02'), color: new THREE.Color(0.95, 0.93, 0.88), roughness: 1 }));
const hedgeSide = tex('assets/hedge_tile.jpg', true, true); hedgeSide.wrapS = hedgeSide.wrapT = THREE.MirroredRepeatWrapping;
const glassMat = new THREE.MeshStandardMaterial({ color: 0xeef6f4, roughness: 0.04, metalness: 0, transparent: true, opacity: 0.14, depthWrite: false, envMapIntensity: 1.6, side: THREE.DoubleSide });
function fixMaterial(o) {
  const m = o.material, n = m.name || '';
  if (n.startsWith('MAT_water')) return;                       // replaced by animated water in extras.js
  if (n.startsWith('MAT_bed_soil')) { MATS.soil ??= new THREE.MeshStandardMaterial({ color: 0x3a2a1e, roughness: 1 }); o.material = MATS.soil; return; }
  if (n.startsWith('MAT_marble')) { MATS.marble ??= new THREE.MeshPhysicalMaterial({ map: marbleTex(), roughness: 0.3, clearcoat: 0.25, clearcoatRoughness: 0.2, envMapIntensity: 0.9 });
    boxUV(o, 0.9); o.material = MATS.marble; return; }
  if (n.startsWith('MAT_boxwood')) {
    MATS.box ??= new THREE.MeshStandardMaterial({ map: hedgeSide, color: 0xffffff, roughness: 0.85, envMapIntensity: 0.5 });
    boxUV(o, 0.8); o.material = MATS.box; return;
  }
  if (n.startsWith('MAT_brick_wall')) { boxUV(o, 1.2); o.material = brickMat(); return; }
  if (n.startsWith('MAT_limestone_cap')) { boxUV(o, 1.4); o.material = limeMat(); return; }
  if (n.startsWith('MAT_conservatory_floor')) { MATS.floor ??= new THREE.MeshStandardMaterial({ ...pbrTex('terracotta_floor_tiles'), color: new THREE.Color(0.8, 0.7, 0.67), roughness: 0.9 }); boxUV(o, 1.6); o.material = MATS.floor; return; }
  if (n.startsWith('MAT_glass')) { o.material = glassMat; o.castShadow = false; return; }
  if (n.startsWith('MAT_granite_')) {
    const key = n; if (!MATS[key]) {
      const pol = n.includes('POLISHED'), honed = n.includes('HONED');
      // granite colours from the Blender SPEC (linear); glTF only carries the procedural textures as flat bakes
      const G = { georgia_grey: [0.19, 0.19, 0.195], light_gray_strip: [0.27, 0.27, 0.28], light_gray: [0.24, 0.24, 0.25], pale_gray_statue: [0.24, 0.24, 0.25], paradiso: [0.022, 0.014, 0.011], vizag_blue: [0.014, 0.019, 0.032], jet_black: [0.008, 0.008, 0.008], barre_gray: [0.22, 0.22, 0.23], india_red: [0.20, 0.05, 0.035], salisbury_pink: [0.50, 0.33, 0.30], blue_pearl: [0.03, 0.035, 0.045] };
      const k = Object.keys(G).find((g) => n.includes(g)); const base = k ? new THREE.Color().setRGB(...G[k], THREE.LinearSRGBColorSpace) : m.color.clone();
      if (n.includes('SAWN')) base.multiplyScalar(1.15);
      const geo = k === 'georgia_grey'; // rev11 CALLAHAN 18138: frosted sides / rock pitch / lettering read lighter than the polish
      if (geo && !pol) base.multiplyScalar(n.includes('LETTERING') ? 2.1 : n.includes('ROCK') ? 1.5 : 1.4);
      const map = n.includes('paradiso') ? swirl(base.getHex(), 0x6e2611, pol) : speckle(base.getHex(), geo ? (pol ? 0.42 : 0.3) : pol ? 0.35 : 0.5, 512, geo ? 0.07 : 0.03);
      const mm = new THREE.MeshPhysicalMaterial({ map, roughness: pol ? 0.07 : honed ? 0.45 : geo && n.includes('ROCK') ? 0.9 : 0.78,
        metalness: 0, clearcoat: pol ? 0.6 : 0, clearcoatRoughness: 0.05, envMapIntensity: pol ? 1.25 : 0.6 });
      mm.map.repeat.set(1.5, 1.5); if (k === 'blue_pearl') { mm.sheen = 0.4; mm.sheenColor = new THREE.Color(0.3, 0.4, 0.6); } MATS[key] = mm; }
    boxUV(o, 0.6); o.material = MATS[key]; return;
  }
  if (m.isMeshStandardMaterial || m.isMeshPhysicalMaterial) {
    if (m.transmission > 0) { o.material = glassMat; o.castShadow = false; return; }
    if (m.alphaMap || m.transparent && m.map) { m.alphaTest = 0.5; m.transparent = false; m.side = THREE.DoubleSide; }
  }
}
const gltf = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
const loadTxt = $('loadtxt');
const root = await new Promise((res, rej) => gltf.load(A(SCENE.glb), (g) => res(g.scene), (e) => {
  if (e.total) loadTxt.textContent = `Loading garden… ${Math.round(100 * e.loaded / e.total)}%`; }, rej));
root.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; fixMaterial(o); } });
scene.add(root); LEGACY.push(root);
let extras;   // water, fountain audio and doves use estate coordinates: estate only
if (SCENE.extras) extras = setupExtras({ scene, camera, root, Q });
else { extras = { update() {} }; $('btnSound').style.display = 'none'; document.querySelector('#menu .credits').style.display = 'none'; }
// real displays (estate): drawn from their shop drawing in place of the placeholder stone (removed from the old model; cut from each tile as it loads)
const BUILDS = ESTATE ? addBuilds({ scene, legacyRoot: root, displays: DATA.displays, tex, lite: LITE, tilesOn: TILE_MODE !== 'off' }) : null;

// ---------- trees: crossed-quad billboards rendered in Cycles (shadows already in the ground bake) ----------
// Types drawn as 8-view imposters by tiles.js skip this (no PNG download); if an imposter fails, its type comes back here.
function addLegacyTrees(only) {
  if (!TREES) return;
  for (const [tn, T] of Object.entries(TREES.types)) {
    if (only && !only.has(tn)) continue;
    const inst = TREES.instances.filter((i) => i.type === tn); if (!inst.length) continue;
    const q1 = new THREE.PlaneGeometry(1, 1), q2 = q1.clone().rotateY(Math.PI / 2);
    const geo = new THREE.BufferGeometry(); // merge two quads
    const pos = [...q1.attributes.position.array, ...q2.attributes.position.array], uv = [...q1.attributes.uv.array, ...q2.attributes.uv.array];
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.setIndex([...q1.index.array, ...q2.index.array.map((i) => i + 4)]); geo.translate(0, 0.5, 0);
    const mat = new THREE.MeshBasicMaterial({ map: tex(A(T.file)), alphaTest: 0.45, side: THREE.DoubleSide, toneMapped: false });
    const im = new THREE.InstancedMesh(geo, mat, inst.length), M4 = new THREE.Matrix4(), qq = new THREE.Quaternion();
    inst.forEach((i, k) => { const s = T.size * i.scale; qq.setFromAxisAngle(new THREE.Vector3(0, 1, 0), THREE.MathUtils.degToRad(i.rotZdeg));
      const p = B(i.pos); p.y += T.bottomOffset * i.scale; M4.compose(p, qq, new THREE.Vector3(s, s, s)); im.setMatrixAt(k, M4); });
    im.frustumCulled = false; scene.add(im);
  }
}
// ---------- baked tiles (estate): nearest tile first (loads right after the loading screen closes), the legacy garden shows wherever a tile has not arrived ----------
const tileStatus = $('tilestatus');
let PILOT = { impTypes: new Set(), tick() {}, prioritize() {}, startImposters() {}, state: null };
if (TILE_MODE !== 'off') {
  let focus = null;   // ?d=<id> deep link: its tile is the first one
  { const d0 = Q.get('d'); const dd = d0 !== null && /^[a-z0-9_]{1,64}$/.test(d0) ? DATA.displays.find((x) => x.id === d0) : null; if (dd) focus = B(dd.position); }
  try {
    PILOT = await setupTiles({ scene, renderer, camera, gltf, TREES, Q, mode: TILE_MODE, focus, legacy: LEGACY, builds: BUILDS,
      progress: (t) => { if (!$('loading').classList.contains('done')) loadTxt.textContent = t; },
      status: (t, done) => { tileStatus.textContent = t; tileStatus.classList.add('on'); if (done) setTimeout(() => { tileStatus.classList.remove('on'); tileStatus.textContent = ''; }, 2000); },
      onImposterFail: (type) => { addLegacyTrees(new Set([type])); } });
  } catch (e) { console.error('tiles: setup failed', e?.message || e); }
}
addLegacyTrees(TREES ? new Set(Object.keys(TREES.types).filter((t) => !PILOT.impTypes.has(t))) : null);
window.__tiles = PILOT.state;

// ---------- node graph (Street View hops; ?walk=1 routing). Data-driven: only DATA.nodes and DATA.edges ----------
// node: [x, y] Blender m (camera at eyeHeight) or [x, y, z] (z = camera height). edge: [a, b] = two-way link;
// {"from": a, "to": b, "oneWay": true} = one-way link a -> b. Malformed edges and unknown endpoints are skipped (tools/validate_graph.mjs fails them in CI).
const NODES = Object.fromEntries(Object.entries(DATA.nodes).map(([k, p]) => [k, new THREE.Vector3(p[0], p[2] ?? EYE, -p[1])]));
// shop buildings (DATA.shops, shops3d.js): their stand points stay shut (no link, arrow, drop or map pick) until that store is on and built
const SHOP_ROWS = Array.isArray(DATA.shops) ? DATA.shops.filter((r) => r && typeof r.id === 'string' && Array.isArray(r.nodes)) : [];
const SHUT = new Set(SHOP_ROWS.flatMap((r) => r.nodes));
let NODE_IDS = [], NAV_DATA = DATA;   // open stand points; DATA with only those (minimap picks)
const ADJ = new Map();   // id -> [linked ids] (out-links)
function buildAdj() {
  ADJ.clear(); NODE_IDS = Object.keys(NODES).filter((id) => !SHUT.has(id));
  const link = (a, b) => { if (a === b || !Object.hasOwn(NODES, a) || !Object.hasOwn(NODES, b) || SHUT.has(a) || SHUT.has(b)) return; const l = ADJ.get(a) ?? []; if (!l.includes(b)) l.push(b); ADJ.set(a, l); };
  for (const e of Array.isArray(DATA.edges) ? DATA.edges : []) {
    if (Array.isArray(e) && e.length === 2) { link(e[0], e[1]); link(e[1], e[0]); }
    else if (e && typeof e === 'object' && e.oneWay === true) link(e.from, e.to);
  }
  NAV_DATA = SHUT.size ? { ...DATA, nodes: Object.fromEntries(NODE_IDS.map((id) => [id, DATA.nodes[id]])) } : DATA;
}
buildAdj();
let dijkstraCalls = 0;   // test hook: Street View hops never route
function dijkstra(src, dst, count = true) {
  if (count) dijkstraCalls++;
  const dist = { [src]: 0 }, prev = {}, open = new Set([src]);
  while (open.size) { let u = null; for (const n of open) if (u === null || dist[n] < dist[u]) u = n; open.delete(u);
    if (u === dst) break;
    for (const v of ADJ.get(u) || []) { const d = dist[u] + NODES[u].distanceTo(NODES[v]); if (d < (dist[v] ?? Infinity)) { dist[v] = d; prev[v] = u; open.add(v); } } }
  if (dist[dst] === undefined) return null; const path = [dst]; while (path[0] !== src) path.unshift(prev[path[0]]); return { path, cost: dist[dst] };
}
// polyline with filleted corners: stays inside the validated corridor (fillet <= 0.7 m, always on the two edges' clear band)
function filleted(points, r = 0.7) {
  const cp = new THREE.CurvePath();
  let cur = points[0].clone();
  for (let i = 1; i < points.length - 1; i++) {
    const a = points[i - 1], b = points[i], c = points[i + 1];
    const rr = Math.min(r, a.distanceTo(b) * 0.45, b.distanceTo(c) * 0.45);
    const p1 = b.clone().add(a.clone().sub(b).setLength(rr)), p2 = b.clone().add(c.clone().sub(b).setLength(rr));
    if (cur.distanceTo(p1) > 1e-4) cp.add(new THREE.LineCurve3(cur, p1));
    cp.add(new THREE.QuadraticBezierCurve3(p1, b.clone(), p2)); cur = p2;
  }
  cp.add(new THREE.LineCurve3(cur, points[points.length - 1].clone()));
  return cp;
}
const ease = (t) => t * t * (3 - 2 * t);
const DISPLAYS = DATA.displays;
const byId = Object.fromEntries(DISPLAYS.map((d) => [d.id, d]));

// ---------- hotspots + menu ----------
const list = $('list');
const mk = (tag, cls, txt) => { const e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; };   // DOM text only, never HTML strings
const isMobile = () => matchMedia('(max-width: 700px)').matches;
const setMenu = (open) => { $('menu').classList.toggle('closed', !open); for (const b of ['btnMenu', 'btnMenuM']) $(b).setAttribute('aria-expanded', String(open)); };
const toggleMenu = () => setMenu($('menu').classList.contains('closed'));
for (const d of DISPLAYS) {
  const el = mk('div', 'hot'); el.dataset.id = d.id;
  d.title ??= d.label;
  el.append(mk('div', 'lbl', d.title), mk('div', 'pin'), mk('div', 'dot'));
  el.addEventListener('pointerdown', (e) => e.stopPropagation());
  el.addEventListener('click', (e) => { e.stopPropagation(); goTo(d.id); });
  const o = new CSS2DObject(el); o.position.copy(B(d.hotspot)); scene.add(o); d.el = el;
  const li = mk('li'), btn = mk('button'); btn.append(mk('b', null, d.title), mk('small', null, d.design)); li.append(btn);
  btn.onclick = () => { goTo(d.id); if (isMobile()) setMenu(false); }; list.appendChild(li); d.li = btn;
}
$('btnMenu').onclick = toggleMenu; $('btnMenuM').onclick = toggleMenu;
setMenu(!isMobile());   // phones: menu closed by default
$('btnOverview').onclick = () => back();   // engage started at a Street View node: back to that node; otherwise the overview
$('btnSkip').onclick = () => { if (anim) anim.t = anim.dur; };
for (const [b, f] of [['btnPrev', () => prev()], ['btnNext', () => next()], ['btnPrevM', () => prev()], ['btnNextM', () => next()]]) $(b).onclick = f;
const status = (s) => { const el = $('status'); el.textContent = s || ''; el.classList.toggle('on', !!s); };

// ---------- shop buildings (estate): the Gift Shop and Accessories as walk-in lodges by the south gate (shops3d.js) ----------
// Built after the garden is on screen, one per store whose catalog says it is on. Inside, a tap on an item opens its card (giftshop.js showItem).
let SHOPS3D = [], inShop = null, hoverItem = null, shopHalo = null;   // built lodges; the one the camera is in; the item under the mouse; its gold ring
const shopTip = mk('div', 'shopTip'); shopTip.id = 'shopTip'; shopTip.hidden = true; shopTip.setAttribute('aria-hidden', 'true'); document.body.append(shopTip);
const shopAt = (p) => SHOPS3D.find((s) => s.inside(p)) ?? null;
const cents$ = (c) => '$' + (c / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
function shopItemAt(p, guide) {   // client px -> { shop, product, box } for an item on a shelf of the shop you stand in (an arrow under p wins)
  if (WALK || !p || mode !== 'nav' || fadePending || hop || !inShop || guide) return null;
  _ndc.set((p.x / innerWidth) * 2 - 1, -(p.y / innerHeight) * 2 + 1); ray.setFromCamera(_ndc, camera);
  const r = inShop.pick(ray.ray, camera.position); return r && { shop: inShop, product: r.product, box: r.box };
}
function updateShopHover() {   // mouse only: gold ring under the item, its name and price by the pointer
  const it = ptr && !photo ? shopItemAt(ptr, guideHover) : null; hoverItem = it;
  shopHalo?.showAt(it ? it.box : null);
  if (!it) { shopTip.hidden = true; return; }
  cursor.visible = false; renderer.domElement.style.cursor = 'pointer';
  shopTip.textContent = it.product.name + (it.shop.priced && Number.isFinite(it.product.cents) ? ' · ' + cents$(it.product.cents) : '');
  shopTip.style.left = Math.min(ptr.x + 14, innerWidth - 240) + 'px'; shopTip.style.top = Math.max(ptr.y - 34, 8) + 'px'; shopTip.hidden = false;
}
function openShop(row) {   // a store's building is up: open its stand points to the paths, the arrows and the minimap
  for (const n of row.nodes) SHUT.delete(n);
  buildAdj(); nextMemo.clear(); arrowsFor = undefined; mapKey = ''; if (MAP) drawMapBase();
}
function goShop(row) {   // the store's button: walk in (fade to the stand point inside the door, facing the shelves). false: no building, or already in it
  const s = SHOPS3D.find((x) => x.row === row);
  if (!s || WALK || !Object.hasOwn(NODES, row.inside) || SHUT.has(row.inside) || (mode === 'nav' && inShop === s)) return false;
  setAuto(false); want = null; back0 = null; PILOT.prioritize(NODES[row.inside]);
  const dir = B(row.center, NODES[row.inside].y).sub(NODES[row.inside]).setY(0); if (dir.lengthSq() > 1e-8) dir.normalize().setY(-0.2);
  fadeTo(() => { enterNav(row.inside, dir, false); status(`${row.title} · tap an item to see it`); });
  return true;
}
let PHOTOS_P = null;   // data/shop_photos.json (the product photos on the shelves, viewer/tools/make_shop_photos.py), loaded once for both stores
const shopPhotos = () => (PHOTOS_P ??= fetch('data/shop_photos.json').then((r) => (r.ok ? r.json() : null)).catch(() => null));
async function openStore(cat, store, setup) {   // giftshop.js panel first (button, list, item card); then the building, when this scene has one for the store
  const row = ESTATE && !WALK ? SHOP_ROWS.find((r) => r.store === store) : null;
  const api = setup(row ? () => goShop(row) : undefined);
  if (!api || !row) return;
  const [S3, PH] = await Promise.all([import('./shops3d.js'), shopPhotos()]);
  const ph = PH?.stores?.[store], photos = ph && typeof ph.file === 'string' && /^assets\/shop\/[a-z]+\.webp$/.test(ph.file) ? { ...ph, url: ph.file } : null;   // no photos: the simple shapes
  const lodge = S3.buildLodge(row, cat, { doc: document, anisotropy: Math.min(4, renderer.capabilities.getMaxAnisotropy()), mats: { brick: brickMat, lime: limeMat }, lite: LITE, photos });
  lodge.api = api; lodge.priced = cat.mode === 'preview' || cat.mode === 'test';
  if (!shopHalo) { shopHalo = S3.makeHalo(); scene.add(shopHalo); }
  scene.add(lodge.group); SHOPS3D.push(lodge); openShop(row);
}

// (scan displays: the angel wing and the Horn upright are baked into tiles W2 and E2; no separate scan GLBs)

// ---------- camera state machine ----------
const OV = { pos: B(DATA.overview.position), target: B(DATA.overview.target) };
let mode = 'overview', active = null, anim = null;      // anim: {segs:[{curve,dur,look}], i, t, ...}
const WALK = Q.has('walk') && Q.get('walk') === '1';   // ?walk=1: hidden hook for the old walk navigation (Street View off); default: Street View nav + fade engage
const DEG = THREE.MathUtils.degToRad;
function setOverviewControls() {
  Object.assign(controls, { minDistance: 12, maxDistance: 95, maxPolarAngle: DEG(78), minAzimuthAngle: -Infinity, maxAzimuthAngle: Infinity, enableZoom: true, enableRotate: true });
  controls.target.copy(OV.target);
}
// view pose of a display: camera at its viewNode (eye height, same conversion as the walk graph), target = lookAt.
// Optional additive override d.view = { pos: [x, y(, z)] Blender m (z defaults to eyeHeight), minDist, maxDist, minAzimuth, maxAzimuth (deg, three.js OrbitControls azimuth) }.
function poseFor(d) {
  const v = d.view, p = v?.pos;
  return { pos: Array.isArray(p) ? new THREE.Vector3(p[0], p[2] ?? EYE, -p[1]) : NODES[d.viewNode].clone(), target: B(d.lookAt) };
}
function setViewControls(d, pose) {   // pose given (fade / deep link): widen the 86° polar limit just enough that the data pose itself is never clamped
  const v = d.view ?? {}, num = (x, def) => (Number.isFinite(x) ? x : def);
  controls.target.copy(B(d.lookAt));
  let polar = DEG(86);
  if (pose) { const o = pose.pos.clone().sub(pose.target), r = o.length(); if (r > 1e-6) polar = Math.max(polar, Math.acos(THREE.MathUtils.clamp(o.y / r, -1, 1)) + 1e-4); }
  Object.assign(controls, { minDistance: num(v.minDist, 1.0), maxDistance: num(v.maxDist, 7), maxPolarAngle: polar,
    minAzimuthAngle: Number.isFinite(v.minAzimuth) ? DEG(v.minAzimuth) : -Infinity, maxAzimuthAngle: Number.isFinite(v.maxAzimuth) ? DEG(v.maxAzimuth) : Infinity, enableZoom: true, enableRotate: true });
}
camera.position.copy(OV.pos); setOverviewControls(); camera.lookAt(OV.target);

function highlight(id) { for (const d of DISPLAYS) { d.el.classList.toggle('active', d.id === id); d.li.classList.toggle('active', d.id === id); } }
function lookDirFor(seg, u, d) { // look ahead along the path, turning toward the stone over the last 5 m
  const L = seg.curve.getLength(); const ahead = seg.curve.getPointAt(Math.min(1, u + 3 / Math.max(L, 3)));
  const here = seg.curve.getPointAt(u); if (ahead.distanceTo(here) < 0.2) ahead.copy(here).add(seg.endDir || new THREE.Vector3(0, 0, -1));
  ahead.y = EYE - 0.15;
  if (!d) return ahead;
  const rem = (1 - u) * L, w = seg.final ? ease(THREE.MathUtils.clamp(1 - rem / 5, 0, 1)) : 0;
  return ahead.lerp(B(d.lookAt), w);
}
function startNodeFromHere() {
  // where are we on the graph? viewing -> that display's node; walking -> cheaper of last-passed / next node; overview -> entry gate
  if (mode === 'viewing' && active) return { node: byId[active].viewNode, lead: [] };
  if (mode === 'walking' && anim?.route) {
    const pos = camera.position.clone(); let best = null;
    for (const n of anim.route) { const d = pos.distanceTo(NODES[n]); if (!best || d < best.d) best = { n, d }; }
    return { node: best.n, lead: [pos] };
  }
  return null;
}
function walkGoTo(id) {   // ?walk=1 only: unchanged rev11 walk (fly down to the gate, Dijkstra walk along the paths)
  const d = byId[id]; if (!d) return;
  const from = startNodeFromHere();
  const segs = []; let srcNode, lead = [];
  const camNow = camera.position.clone(), tgtNow = controls.target.clone();
  if (!from) { // from overview: glide down to just outside the gate, then walk in through it
    srcNode = DATA.entryNode; const g = NODES[srcNode];
    const out1 = g.clone().add(new THREE.Vector3(0, 4.5, 9)), out2 = g.clone().add(new THREE.Vector3(0, 0.1, 3.2));
    const fly = new THREE.CubicBezierCurve3(camNow, camNow.clone().lerp(out1, 0.55).setY(Math.max(out1.y, camNow.y * 0.6)), out2.clone().setY(EYE + 1.2).add(new THREE.Vector3(0, 0, 3)), out2);
    segs.push({ curve: fly, dur: 3.4, look: (u) => tgtNow.clone().lerp(g.clone().add(new THREE.Vector3(0, -0.2, -6)), ease(Math.min(1, u * 1.3))) });
    lead = [out2];
  } else { srcNode = from.node; lead = from.lead; if (mode === 'viewing') lead = [camNow.distanceTo(NODES[srcNode]) > 0.05 ? camNow : NODES[srcNode]]; }
  const r = srcNode === d.viewNode ? { path: [srcNode] } : dijkstra(srcNode, d.viewNode);
  if (!r) { status('No route found'); return; }
  const pts = [...lead.map((p) => p.clone()), ...r.path.map((n) => NODES[n].clone())].filter((p, i, a) => i === 0 || p.distanceTo(a[i - 1]) > 0.05);
  if (pts.length < 2) pts.unshift(camNow.clone());
  const curve = filleted(pts); const L = curve.getLength();
  const seg = { curve, dur: Math.max(1.6, L / DATA.walkSpeed + 1.2), final: true, look: null };
  seg.look = (u) => lookDirFor(seg, u, d);
  segs.push(seg);
  anim = { segs, i: 0, t: 0, route: r.path, dest: id, startQuat: camera.quaternion.clone() };
  mode = 'walking'; active = id; controls.enabled = false; highlight(id);
  $('btnOverview').disabled = false; $('btnSkip').hidden = false;
  status(`Walking to ${d.title} · ${Math.round(L)} m along the paths`);
  for (const x of DISPLAYS) x.el.classList.toggle('dim', x.id !== id);
}
function walkGoOverview() {   // ?walk=1 only: unchanged fly-out
  const camNow = camera.position.clone(), tgtNow = controls.target.clone();
  const up = camNow.clone().setY(Math.max(camNow.y, 6) + 6);
  const curve = new THREE.CubicBezierCurve3(camNow, up, OV.pos.clone().lerp(up, 0.3), OV.pos.clone());
  anim = { segs: [{ curve, dur: 3.0, look: (u) => tgtNow.clone().lerp(OV.target, ease(u)) }], i: 0, t: 0, route: null, dest: null };
  mode = 'flying-out'; active = null; controls.enabled = false; highlight(null); status('');
  for (const x of DISPLAYS) x.el.classList.remove('dim');
}
const lookM = new THREE.Matrix4(), qTarget = new THREE.Quaternion();
function step(dt) {
  if (!anim) return;
  const s = anim.segs[anim.i]; anim.t = Math.min(s.dur, anim.t + dt);
  const u = ease(anim.t / s.dur); const p = s.curve.getPointAt(u); camera.position.copy(p);
  const look = s.look(u); lookM.lookAt(p, look, camera.up); qTarget.setFromRotationMatrix(lookM);
  camera.quaternion.slerp(qTarget, 1 - Math.exp(-dt * (anim.i === 0 && anim.t < 0.5 ? 6 : 9)));
  if (anim.t >= s.dur) {
    camera.quaternion.copy(qTarget);
    if (anim.i < anim.segs.length - 1) { anim.i++; anim.t = 0; return; }
    const dest = anim.dest; anim = null; $('btnSkip').hidden = true;
    if (dest) { mode = 'viewing'; setViewControls(byId[dest]); controls.enabled = true; controls.update(); status(`${byId[dest].title} · ${byId[dest].design} — drag to orbit, scroll to zoom`); setTimeout(() => status(''), 4500); }
    else { mode = 'overview'; setOverviewControls(); controls.enabled = true; controls.update(); $('btnOverview').disabled = true; }
  }
}
renderer.domElement.addEventListener('pointerdown', () => { if (WALK && mode === 'viewing') status(''); });   // fade mode keeps the n / N status
addEventListener('resize', () => { camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); renderer.setSize(innerWidth, innerHeight); labels.setSize(innerWidth, innerHeight); });
const clock = new THREE.Clock();
let fixedDt = Q.has('fixeddt') ? +Q.get('fixeddt') : 0;      // headless capture: deterministic time step
// Depth precision grows with the near plane: inside a lodge nothing is closer than about 0.5 m, so the near plane moves out (0.05 -> 0.15 m),
// which makes the depth buffer 3 times finer there (label cards, shelf boards and glass stay apart on 16-bit-depth phones too). Outside, 0.05 as before.
const NEAR = 0.05, NEAR_SHOP = 0.15, setNear = (n) => { if (camera.near !== n) { camera.near = n; camera.updateProjectionMatrix(); } };
const _hp = new THREE.Vector3();
function cullLabels() {   // on the ground, only label displays within ~24 m (CSS labels would otherwise show through walls); none from inside a shop
  for (const d of DISPLAYS) { let hide = false;
    if (mode !== 'overview' && mode !== 'flying-out' && d.id !== active) { _hp.copy(B(d.hotspot)); hide = !!inShop || _hp.distanceTo(camera.position) > 24; }
    d.el.classList.toggle('hidden', hide); } }
const frame = (dt) => { step(dt); hopStep(dt); extras.update(dt); PILOT.tick(); inShop = shopAt(camera.position); cullLabels(); setNear(inShop ? NEAR_SHOP : NEAR); if (controls.enabled) controls.update(); if (mode === 'nav') standAt(navPos);
  updateCursor(); updateShopHover(); updateGuides(); if (photo) hideGuides(); updateTour(dt); renderer.render(scene, camera); labels.render(scene, camera); };
// ---------- navigation (default: fade out, set the pose, fade in; no camera travel) ----------
const fadeEl = $('fade');
let fadeMs = matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 350, fadeGen = 0, fading = false, want = null;   // want: last requested id (null = overview / Street View)
let fadePending = false;   // a fade is running and has not applied its pose yet (Street View hops wait for it)
const setFadeMs = (ms) => { fadeMs = Math.max(0, Math.round(+ms) || 0); fadeEl.style.transitionDuration = fadeMs / 1000 + 's'; if (!fadeMs) fadeEl.classList.remove('on'); };
setFadeMs(fadeMs);
function fadeTo(apply) {   // last pick wins: an older fade never applies its pose; transitionend + setTimeout fallback, so the overlay always clears
  const g = ++fadeGen;
  if (!fadeMs) { fading = false; fadePending = false; fadeEl.classList.remove('on'); apply(); frame(0); return; }   // reduced motion / setFadeMs(0): direct cut
  fading = true; fadePending = true;
  const after = (fn) => {
    let done = false, t = 0;
    const go = (e) => { if (done || (e && (e.target !== fadeEl || e.propertyName !== 'opacity'))) return;
      done = true; clearTimeout(t); fadeEl.removeEventListener('transitionend', go); if (g === fadeGen) fn(); };
    fadeEl.addEventListener('transitionend', go); t = setTimeout(go, fadeMs + 120);
    return go;
  };
  const opaque = fadeEl.classList.contains('on') && +getComputedStyle(fadeEl).opacity >= 0.999;
  const out = after(() => {
    fadePending = false; apply(); frame(0);   // one frame at the final pose under the black overlay (also renders with ?manual, where no loop runs)
    fadeEl.classList.remove('on'); after(() => { fading = false; });
  });
  fadeEl.classList.add('on'); if (opaque) out();
}
const ORDER = tourOrder(DATA);   // `tour` in showroom.json, else the displays[] order
const getD = (id) => (typeof id === 'string' && Object.hasOwn(byId, id) ? byId[id] : null);
function setUrlD(id) {   // replaceState only (no history entries); keeps scene, walk and all other params; overview drops d
  try { const u = new URL(location.href); if (id) u.searchParams.set('d', id); else u.searchParams.delete('d');
    if (u.href !== location.href) history.replaceState(history.state, '', u); } catch { /* sandboxed history: ignore */ }
}
function dimOthers(id) { for (const x of DISPLAYS) x.el.classList.toggle('dim', !!id && x.id !== id); }
function placeCamera(pos, target) {
  controls._sphericalDelta?.set(0, 0, 0); controls._panOffset?.set(0, 0, 0); if ('_scale' in controls) controls._scale = 1;   // drop orbit momentum
  camera.position.copy(pos); controls.target.copy(target); camera.lookAt(target); controls.enabled = true; controls.update();
}
function showDisplay(d) {   // set the final view pose directly (fade apply, deep link)
  leaveNav();
  const p = poseFor(d); setViewControls(d, p); placeCamera(p.pos, p.target);
  anim = null; mode = 'viewing'; active = d.id; highlight(d.id); dimOthers(d.id); if (!$('menu').classList.contains('closed')) d.li.scrollIntoView?.({ block: 'nearest' });
  $('btnOverview').disabled = false; $('btnSkip').hidden = true;
  const n = ORDER.indexOf(d.id); status(`${d.title} · ${d.design}` + (n >= 0 ? ` · ${n + 1} / ${ORDER.length}` : '')); setUrlD(d.id); syncBack();
}
function showOverview() {
  leaveNav();
  setOverviewControls(); placeCamera(OV.pos, OV.target);
  anim = null; mode = 'overview'; active = null; highlight(null); dimOthers(null);
  $('btnOverview').disabled = true; $('btnSkip').hidden = true; status(''); setUrlD(null); syncBack();
}
function goTo(id) {
  const d = getD(id); if (!d) return;
  PILOT.prioritize(B(d.position));   // its tile loads next if it is not loaded yet
  if (!WALK && want === null) back0 = mode === 'nav' && navNode !== null ? { node: hop ? hop.to : navNode, dir: controls.target.clone().sub(camera.position) } : null;   // engage from a Street View node: remember it for Back
  want = d.id;
  if (WALK) { walkGoTo(d.id); setUrlD(d.id); } else fadeTo(() => showDisplay(d));
}
function goOverview() {
  want = null; back0 = null;
  if (WALK) { walkGoOverview(); setUrlD(null); } else fadeTo(showOverview);
}
function back() {   // btnOverview: engage that started at a Street View node -> that node (mode nav); anything else -> overview
  if (!WALK && want !== null && back0 && Object.hasOwn(NODES, back0.node)) { const r = back0; want = null; back0 = null; fadeTo(() => enterNav(r.node, r.dir)); return; }
  goOverview();
}
function stepOrder(k) {   // wraps at both ends; from the overview Next = first, Prev = last
  const id = stepIndex(ORDER, want, k); if (id) goTo(id);
}
const next = () => stepOrder(1), prev = () => stepOrder(-1);

// ---------- Street View nav: stand at a graph node, drag to look 360°, click / tap the ground to hop to one linked node ----------
const HOP_MS = 400, NAV_R = 1, NAV_FOV = [30, 55], TAP_PX = 8, CURSOR_Y = 0.03;   // glide time; look radius (camera stays locked on the node); FOV zoom range; tap vs look; cursor height above ground
let navNode = null, hop = null, back0 = null, lastHop = null, hoverHot = null, ptr = null, navHintT = 0;
const navPos = new THREE.Vector3(), GROUND = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), ray = new THREE.Raycaster(), _ndc = new THREE.Vector2();
const linked = (a, b) => a !== null && (ADJ.get(a) ?? []).includes(b);
const curNode = () => (hop ? hop.to : navNode);
const flat = (v) => new THREE.Vector2(v.x, v.z);
function syncBack() {   // phones always show the short "⟵ Back" (style.css), so the header fits next to the shop buttons
  const full = !WALK && want !== null && back0 ? '⟵ Back' : '⟵ Back to overview';
  const b = $('btnOverview'), f = b.querySelector('.full');
  if (f) f.textContent = full; else b.textContent = full;
}
function setNavControls() {   // look only: no pan, no auto-rotate, no dolly (stand point locked); grab-style drag (negative rotate speed)
  Object.assign(controls, { minDistance: NAV_R, maxDistance: NAV_R, minPolarAngle: DEG(15), maxPolarAngle: DEG(150), minAzimuthAngle: -Infinity, maxAzimuthAngle: Infinity,
    enableZoom: false, enableRotate: true, enablePan: false, autoRotate: false, rotateSpeed: -0.45 });
}
function leaveNav() {   // back to the orbit defaults used by the overview and engage (setOverviewControls / setViewControls set the rest)
  hop = null; navNode = null; clearTimeout(navHintT);
  Object.assign(controls, { minPolarAngle: 0, rotateSpeed: 1, autoRotate: false, enablePan: false });
  if (camera.fov !== 55) { camera.fov = 55; camera.updateProjectionMatrix(); }
}
function standAt(p) {   // keep the camera exactly on the stand point: move camera and target together (heading and pitch unchanged)
  const dx = p.x - camera.position.x, dy = p.y - camera.position.y, dz = p.z - camera.position.z;
  if (dx || dy || dz) { camera.position.set(p.x, p.y, p.z); controls.target.x += dx; controls.target.y += dy; controls.target.z += dz; }
}
function enterNav(id, dir, auto = false) {   // stand at node `id`, looking along `dir` (three.js vector; default: north). auto: tilt down just enough that the next arrow clears the bars
  leaveNav(); navNode = id; navPos.copy(NODES[id]); setNavControls();
  let f = dir && dir.lengthSq() > 1e-8 ? dir.clone().normalize() : new THREE.Vector3(0, 0, -1);
  if (auto) f = arrivalLook(id, f);
  placeCamera(navPos, navPos.clone().addScaledVector(f, NAV_R));
  anim = null; mode = 'nav'; active = null; highlight(null); dimOthers(null);
  $('btnOverview').disabled = false; $('btnSkip').hidden = true; setUrlD(null); syncBack();
  status('Drag to look around · tap an arrow or the path to move'); navHintT = setTimeout(() => { if (mode === 'nav') status(''); }, 4000);
}
function aligned(from, dir2) {   // linked node of `from` whose direction is closest to dir2 (x, z), within 90°; null if none
  if (dir2.lengthSq() < 1e-10) return null;
  const o = NODES[from], d = dir2.clone().normalize(); let best = null, bc = 1e-6;   // cos > 0: in front of dir2
  for (const n of ADJ.get(from) ?? []) { const v = flat(NODES[n]).sub(flat(o)); if (v.lengthSq() < 1e-10) continue;
    const c = v.normalize().dot(d); if (c > bc) { bc = c; best = n; } }
  return best;
}
function lookDir2() { return flat(controls.target.clone().sub(camera.position)); }
function groundHit(p) {   // client px -> { hit: point on the ground plane or null, dir2: horizontal bearing of the pointer ray }
  _ndc.set((p.x / innerWidth) * 2 - 1, -(p.y / innerHeight) * 2 + 1); ray.setFromCamera(_ndc, camera);
  return { hit: ray.ray.intersectPlane(GROUND, new THREE.Vector3()), dir2: flat(ray.ray.direction) };
}
function nearestNode(pt) { let best = null, bd = Infinity; for (const id of NODE_IDS) { const n = NODES[id], d = (n.x - pt.x) ** 2 + (n.z - pt.z) ** 2; if (d < bd) { bd = d; best = id; } } return best; }
function pickTarget(p) {   // what a click / tap at client px p would do (p null: look direction). Hotspots are handled by their own click.
  if (WALK || fadePending) return null;
  const gh = p && (mode === 'overview' || mode === 'nav' || mode === 'viewing') ? guideHit(p) : null;   // arrow / marker box under p (issue #21)
  if (gh && gh.kind === 'marker') {
    const gnd = NODES[gh.id].clone(); gnd.y -= EYE;
    if (mode !== 'nav') return { kind: 'drop', id: gh.id, hit: gnd, via: 'marker' };   // overview / viewing: drop into Street View at the marker (never engage)
    const from = curNode(), id = linked(from, gh.id) ? gh.id : nextToward(from, gh.id);   // nav: one #20 hop toward the marker
    return id ? { kind: 'hop', id, hit: null, via: 'marker', marker: gh.id } : null;
  }
  if (gh && gh.kind === 'arrow' && mode === 'nav') return { kind: 'hop', id: gh.id, hit: null, via: 'arrow' };
  if (mode === 'overview') { if (!p) return null; const g = groundHit(p); return g.hit ? { kind: 'drop', id: nearestNode(g.hit), hit: g.hit } : null; }
  if (mode !== 'nav') return null;
  const from = curNode(), o = NODES[from]; let dir = null;
  if (p) { const g = groundHit(p); dir = g.hit ? new THREE.Vector2(g.hit.x - o.x, g.hit.z - o.z) : g.dir2; if (dir.lengthSq() < 0.25 * 0.25) dir = g.dir2; }
  const id = aligned(from, dir ?? lookDir2());
  return id ? { kind: 'hop', id, hit: null } : null;
}
function dropTo(id, toward) {   // overview -> Street View at node id (fade; reduced motion: cut). toward: ground point to face
  if (WALK || !Object.hasOwn(NODES, id)) return false;
  PILOT.prioritize(NODES[id]);
  const dir = toward ? toward.clone().sub(camera.position).setY(0) : null;
  if (dir && dir.lengthSq() > 1e-8) dir.normalize().setY(-0.25);   // face the way you looked, slightly down so the path ahead is in view
  want = null; back0 = null; fadeTo(() => enterNav(id, dir, true)); return true;
}
function hopTo(id) {   // one hop to a linked node: straight glide HOP_MS, heading kept; reduced motion / fadeMs 0: cut. Last pick wins.
  if (WALK || mode !== 'nav' || fadePending || navNode === null || typeof id !== 'string') return false;
  if (hop && id === hop.to) return true;   // already gliding there
  // during a glide a new pick may target a link of the node being left (a correction; the glide restarts from where the camera is)
  // or a link of the node being reached (the next hop); otherwise a link of the current node
  const from = hop && linked(hop.from, id) ? hop.from : linked(curNode(), id) ? curNode() : null;
  if (from === null) return false;
  const now = performance.now();
  if (!fadeMs) { hop = null; navNode = id; navPos.copy(NODES[id]); lastHop = { from, to: id, ms: 0, plannedMs: 0, cut: true, frames: 0, maxFrameMs: 0 }; frame(0); return true; }
  hop = { from, to: id, a: navPos.clone(), b: NODES[id].clone(), t0: now, t: 0, last: now, frames: 0, maxFrameMs: 0, picks: (hop?.picks ?? 0) + 1 };
  return true;
}
function hopStep(dt) {
  if (!hop) return;
  const now = performance.now(); if (hop.frames++) hop.maxFrameMs = Math.max(hop.maxFrameMs, now - hop.last); hop.last = now;
  hop.t += dt; const u = Math.min(1, fixedDt ? hop.t / (HOP_MS / 1000) : (now - hop.t0) / HOP_MS);
  navPos.lerpVectors(hop.a, hop.b, ease(u));
  if (u >= 1) { navPos.copy(hop.b); navNode = hop.to;
    lastHop = { from: hop.from, to: hop.to, ms: Math.round(now - hop.t0), plannedMs: HOP_MS, cut: false, frames: hop.frames, maxFrameMs: Math.round(hop.maxFrameMs * 10) / 10, picks: hop.picks };
    hop = null; }
}
function navKey(k) {   // ↑ most aligned with the look direction, ↓ opposite, ← / → nearest on that side (nothing if no link there)
  const f = lookDir2(); if (f.lengthSq() < 1e-10) return;
  const dir = { ArrowUp: f, ArrowDown: f.clone().negate(), ArrowRight: new THREE.Vector2(-f.y, f.x), ArrowLeft: new THREE.Vector2(f.y, -f.x) }[k];
  const id = dir && aligned(curNode(), dir); if (id) hopTo(id);
}
function look(dYaw, dPitch) {   // keyboard look in nav: yaw (+ = left) and pitch (+ = up), clamped to the nav polar limits
  const s = new THREE.Spherical().setFromVector3(controls.target.clone().sub(camera.position));
  s.theta += dYaw; s.phi = THREE.MathUtils.clamp(s.phi - dPitch, Math.PI - controls.maxPolarAngle + 1e-3, Math.PI - controls.minPolarAngle - 1e-3); s.radius = NAV_R;
  controls.target.copy(camera.position).add(new THREE.Vector3().setFromSpherical(s));
}
// on-ground cursor (runtime mesh, no asset): ring + arrow at the next hop node; engage state (gold disc) under a hovered hotspot's display
const onTop = { transparent: true, depthWrite: false, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 };   // never z-fights the ground
const cursor = new THREE.Group(), curMat = new THREE.MeshBasicMaterial({ color: 0xffffff, opacity: 0.9, ...onTop });
const curRing = new THREE.Mesh(new THREE.RingGeometry(0.26, 0.34, 48).rotateX(-Math.PI / 2), curMat);
const curArrow = new THREE.Mesh(new THREE.ShapeGeometry(new THREE.Shape([new THREE.Vector2(0, 0.2), new THREE.Vector2(0.13, -0.06), new THREE.Vector2(0, 0), new THREE.Vector2(-0.13, -0.06)])).rotateX(-Math.PI / 2), curMat);
const curDisc = new THREE.Mesh(new THREE.CircleGeometry(0.42, 48).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xe8b04a, opacity: 0.55, ...onTop }));
for (const m of [curRing, curArrow, curDisc]) m.renderOrder = 5;
cursor.add(curRing, curArrow, curDisc); cursor.visible = false; scene.add(cursor);
let cursorState = { state: null, target: null }, engageLabel = null;
function updateCursor() {
  let st = null, id = null, pos = null, yaw = 0;
  if (!WALK && !fadePending && (mode === 'nav' || mode === 'overview')) {
    const d = hoverHot && getD(hoverHot);
    if (d) { st = 'engage'; id = d.id; pos = B(d.position, CURSOR_Y); }
    else { const t = pickTarget(ptr);
      if (t) { st = t.kind; id = t.id; pos = NODES[t.id].clone(); pos.y += CURSOR_Y - EYE;
        if (t.kind === 'hop') { const o = NODES[curNode()]; yaw = Math.atan2(-(pos.x - o.x), -(pos.z - o.z)); } else yaw = Math.atan2(-(pos.x - camera.position.x), -(pos.z - camera.position.z)); } }
  }
  cursor.visible = !!st; cursorState = { state: st, target: id };
  const eng = st === 'engage' ? id : null;   // the stone usually hides the gold disc: the label gets a gold ring too (issue #21 AC D)
  if (eng !== engageLabel) { if (engageLabel) getD(engageLabel)?.el.classList.remove('engage'); if (eng) getD(eng)?.el.classList.add('engage'); engageLabel = eng; }
  if (!st) { renderer.domElement.style.cursor = ''; return; }
  cursor.position.copy(pos); cursor.rotation.set(0, yaw, 0);
  cursor.scale.setScalar(mode === 'overview' ? THREE.MathUtils.clamp(camera.position.distanceTo(pos) / 14, 1, 6) : 1);
  curRing.visible = curArrow.visible = st !== 'engage'; curDisc.visible = st === 'engage';
  renderer.domElement.style.cursor = st === 'engage' ? '' : 'pointer';
}
// ---------- guides (issue #21): one ground arrow per link of the node you stand at (nav only) + sparse floor markers from DATA.markers ----------
// Runtime meshes only (no asset). Arrows read ADJ; markers read DATA.markers = [{ node, title }] (ids of existing nodes: a second view of the one graph, never a second hop list).
// Hit targets are 44 x 44 CSS px boxes around the projected anchor (the hidden .gh divs mirror them for tests); they are tested in screen space on a tap, so a swipe over them still looks.
const GUIDE_HIT = 44, MARK_R = 0.25, MARK_PX = 14, MARK_CAP = 0.45, MARK_CAP_OV = 1.6, MARK_Y = 0.03, MARK_FADE = [20, 40], MARK_HIDE_ACTIVE = 4, MARK_NEAR_HOT_PX = 32, ARROW_Y = 0.03;
const guideMat = (color, opacity) => new THREE.MeshBasicMaterial({ color, opacity, transparent: true, depthWrite: false, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
const unitDisc = new THREE.CircleGeometry(1, 40).rotateX(-Math.PI / 2), unitRim = new THREE.RingGeometry(0.74, 1, 40).rotateX(-Math.PI / 2);
const arrowPts = [[0, 0.17], [0.19, -0.04], [0.11, -0.12], [0, 0.02], [-0.11, -0.12], [-0.19, -0.04]].map(([x, y]) => new THREE.Vector2(x * 0.7, y * 0.7));   // chevron, tip toward -z after rotateX
const arrowFillGeo = new THREE.ShapeGeometry(new THREE.Shape(arrowPts)).rotateX(-Math.PI / 2);
const arrowRimGeo = new THREE.ShapeGeometry(new THREE.Shape(arrowPts.map((p) => p.clone().multiplyScalar(1.45).add(new THREE.Vector2(0, -0.02))))).rotateX(-Math.PI / 2);
const arrowMats = { fill: guideMat(0xffffff, 0.96), rim: guideMat(0x16301f, 0.75), hotFill: guideMat(0xe8b04a, 1) };
const hitDiv = (kind, id, title) => { const e = mk('div', 'gh'); e.dataset.kind = kind; e.dataset.id = id; if (title) e.dataset.title = title; e.setAttribute('aria-hidden', 'true'); return e; };
const MARKERS = [];   // { id, title, group, fill, rim, hit, vis, alpha, r }
{ const rows = Array.isArray(DATA.markers) ? DATA.markers : [], seen = new Set();
  rows.forEach((row, i) => {
    const id = typeof row === 'string' ? row : row?.node;
    if (typeof id !== 'string' || !Object.hasOwn(NODES, id) || seen.has(id)) { console.warn(`marker row ${i} skipped: unknown or repeated node`); return; }
    seen.add(id);
    const title = typeof row?.title === 'string' && row.title ? row.title.slice(0, 80) : id;
    const fill = new THREE.Mesh(unitDisc, guideMat(0x16301f, 0.92)), rim = new THREE.Mesh(unitRim, guideMat(0xf7f3e3, 0.95));   // path stop: green disc, cream ring (displays are gold tags)
    fill.renderOrder = 4; rim.renderOrder = 5;
    const group = new THREE.Group(); group.add(fill, rim); group.position.set(NODES[id].x, NODES[id].y - EYE + MARK_Y, NODES[id].z); group.visible = false; scene.add(group);
    const hit = new CSS2DObject(hitDiv('marker', id, title)); hit.position.copy(group.position); hit.visible = false; scene.add(hit);
    MARKERS.push({ id, title, group, fill, rim, hit, vis: false, alpha: 0, r: MARK_R });
  }); }
let arrows = [], arrowsFor = null, guideHover = null;   // arrows: { id, group, fill, hit, pos }
const arrowR = (d) => Math.min(d - 0.35, Math.max(0.45, d - 0.8));   // metres from the stand point along the link to the arrow
function setArrows(node) {
  for (const a of arrows) { scene.remove(a.group); scene.remove(a.hit); }
  arrows = []; arrowsFor = node; if (node === null) return;
  const o = NODES[node];
  for (const id of ADJ.get(node) ?? []) {
    const v = new THREE.Vector2(NODES[id].x - o.x, NODES[id].z - o.z), d = v.length(); if (d < 1e-6) continue;
    const pos = new THREE.Vector3(o.x + v.x / d * arrowR(d), o.y - EYE + ARROW_Y, o.z + v.y / d * arrowR(d));
    const fill = new THREE.Mesh(arrowFillGeo, arrowMats.fill), rim = new THREE.Mesh(arrowRimGeo, arrowMats.rim); fill.renderOrder = 7; rim.renderOrder = 6;
    const group = new THREE.Group(); group.add(rim, fill); group.position.copy(pos); group.rotation.y = Math.atan2(-v.x, -v.y); scene.add(group);
    const hit = new CSS2DObject(hitDiv('arrow', id)); hit.position.copy(pos); scene.add(hit);
    arrows.push({ id, group, fill, hit, pos });
  }
}
const _gp = new THREE.Vector3(), _pxo = { x: 0, y: 0, ok: false };
function toPx(v) { _gp.copy(v).project(camera); _pxo.x = (_gp.x + 1) / 2 * innerWidth; _pxo.y = (1 - _gp.y) / 2 * innerHeight; _pxo.ok = _gp.z > -1 && _gp.z < 1; return _pxo; }
const inBox = (q, p) => q.ok && Math.abs(q.x - p.x) <= GUIDE_HIT / 2 && Math.abs(q.y - p.y) <= GUIDE_HIT / 2;
function guideHit(p) {   // client px -> { kind: 'arrow' | 'marker', id } | null: the arrow or marker whose 44 x 44 box holds p (arrows first, then the nearest centre)
  camera.updateMatrixWorld();
  for (const list of [arrows.map((a) => ({ kind: 'arrow', id: a.id, pos: a.pos, vis: a.group.visible })), MARKERS.map((m) => ({ kind: 'marker', id: m.id, pos: m.group.position, vis: m.vis }))]) {
    let best = null, bd = Infinity;
    for (const g of list) { if (!g.vis) continue; const q = toPx(g.pos); if (!inBox(q, p)) continue; const d = (q.x - p.x) ** 2 + (q.y - p.y) ** 2; if (d < bd) { bd = d; best = g; } }
    if (best) return { kind: best.kind, id: best.id };
  }
  return null;
}
const nextMemo = new Map();
function nextToward(a, b) {   // first node of the shortest graph path a -> b (marker taps: one #20 hop toward the marker); not counted as a Street View route
  if (a === b) return null; const k = a + '\n' + b; if (nextMemo.has(k)) return nextMemo.get(k);
  const r = dijkstra(a, b, false), n = r && r.path.length > 1 ? r.path[1] : null; nextMemo.set(k, n); return n;
}
function safeBand() {   // client px between the header and the bottom bar (phones): the part of the screen nothing covers
  const bar = $('bar').getBoundingClientRect(), nb = $('navbar'), nbr = getComputedStyle(nb).display !== 'none' ? nb.getBoundingClientRect() : null;
  return { top: Math.round(bar.bottom), bottom: Math.round(nbr ? nbr.top : innerHeight) };
}
function arrivalLook(id, f) {   // arrival heading f: tilt down only as far as needed so the next arrow's near edge sits above the bottom bar (never less than the heading's own tilt); phones also turn to the next link if it is out of the picture
  const h = new THREE.Vector3(f.x, 0, f.z); if (h.lengthSq() < 1e-8) h.set(0, 0, -1); h.normalize();
  let down = f.y < 0 ? Math.asin(THREE.MathUtils.clamp(-f.y, 0, 1)) : 0;
  const nx = aligned(id, flat(h));
  if (nx && innerHeight > innerWidth) {   // portrait phone: the screen is narrow, so face the next link when it would sit outside the picture (the ring and arrow must be in reach)
    const v = flat(NODES[nx]).sub(flat(NODES[id])), half = Math.atan(Math.tan(DEG(27.5)) * innerWidth / innerHeight);
    if (v.lengthSq() > 1e-10 && Math.acos(THREE.MathUtils.clamp(v.clone().normalize().dot(flat(h).normalize()), -1, 1)) > 0.6 * half) h.set(v.x, 0, v.y).normalize();
  }
  if (nx) {
    const d = flat(NODES[nx]).distanceTo(flat(NODES[id])), rb = Math.max(0.2, arrowR(d) - 0.2);
    const fpx = 0.5 * innerHeight * camera.projectionMatrix.elements[5], beta = Math.atan((safeBand().bottom - 8 - innerHeight / 2) / fpx);
    down = Math.max(down, Math.min(DEG(50), Math.atan(EYE / rb) - beta));
  }
  return new THREE.Vector3(h.x * Math.cos(down), -Math.sin(down), h.z * Math.cos(down));
}
const _hs = new THREE.Vector3();
function updateGuides() {   // every frame: arrows for the current node (nav, not mid-hop), marker visibility / fade / size, hover highlight
  camera.updateMatrixWorld();
  const wantArrows = !WALK && mode === 'nav' && navNode !== null && !hop && !fadePending ? navNode : null;
  if (wantArrows !== arrowsFor) setArrows(wantArrows);
  for (const a of arrows) a.group.visible = a.hit.visible = true;
  const fpx = 0.5 * innerHeight * camera.projectionMatrix.elements[5], cp = camera.position, here = mode === 'nav' ? curNode() : null;
  const act = mode === 'viewing' && active ? B(byId[active].position) : null;
  let hot = null;   // projected hotspot anchors (nav / viewing): a marker near one is hidden so the monument and its label stay clear
  if (mode === 'nav' || mode === 'viewing') { hot = []; for (const d of DISPLAYS) { if (d.el.classList.contains('hidden')) continue; const q = toPx(_hs.copy(B(d.hotspot))); if (q.ok) hot.push({ x: q.x, y: q.y }); } }
  for (const m of MARKERS) {
    let vis = !WALK && (mode === 'overview' || mode === 'nav' || mode === 'viewing') && !fadePending && m.id !== here, alpha = 1;
    const gp = m.group.position, dist = Math.hypot(gp.x - cp.x, gp.y - cp.y, gp.z - cp.z);
    if (vis && mode !== 'overview') { alpha = THREE.MathUtils.clamp(1 - (dist - MARK_FADE[0]) / (MARK_FADE[1] - MARK_FADE[0]), 0, 1); if (alpha < 0.02) vis = false; }
    if (vis && act && Math.hypot(gp.x - act.x, gp.z - act.z) < MARK_HIDE_ACTIVE) vis = false;
    if (vis) { const q = toPx(gp); if (!q.ok) vis = false;
      else if (hot) for (const h of hot) { const dx = q.x - h.x, dy = q.y - h.y; if (Math.hypot(dx, dy) < MARK_NEAR_HOT_PX || (Math.abs(dx) < 62 && dy > 0 && dy < 48)) { vis = false; break; } } }
    m.vis = vis; m.group.visible = vis; m.hit.visible = vis; m.alpha = alpha;
    if (!vis) continue;
    const base = mode === 'overview' ? MARK_CAP_OV : MARK_CAP;   // drawn disc >= 14 px across at any range, up to the cap (a floor disc is seen at a grazing angle, so width is the measure)
    m.r = Math.min(base, Math.max(MARK_R, (MARK_PX / 2) * dist / fpx)); m.group.scale.set(m.r, 1, m.r);
    m.fill.material.opacity = 0.92 * alpha; m.rim.material.opacity = 0.92 * alpha;
  }
  guideHover = !fadePending && ptr && (mode === 'nav' || mode === 'overview') ? guideHit(ptr) : null;
  for (const a of arrows) a.fill.material = guideHover && guideHover.kind === 'arrow' && guideHover.id === a.id ? arrowMats.hotFill : arrowMats.fill;
}
// ---------- guided tour bar + minimap: the caption always says whether you are on a display, walking the paths, or in the overview ----------
let auto = { on: false, t: 0, due: false }, tourKey = '', showLabels = true;
const MARK_ROWS = MARKERS.map((m) => ({ node: m.id, title: m.title }));
function setAuto(on) { auto = { on: !!on, t: 0, due: false }; for (const b of ['btnAuto', 'btnAutoM']) $(b).setAttribute('aria-pressed', String(auto.on)); }
function toggleAuto() {   // on a display: carry on from it; anywhere else: start at the first display
  if (WALK || !ORDER.length) return; if (auto.on) { setAuto(false); return; }
  setAuto(true); if (want === null) goTo(ORDER[0]);
}
function guideMe() { if (WALK || !ORDER.length) return; goTo(ORDER[0]); }
function walkHere() {   // leave the tour for the paths: from a display, stand at its view point facing the stone; otherwise step in at the garden entry
  if (WALK) return; setAuto(false);
  const d = want !== null ? getD(want) : null;
  if (d && Object.hasOwn(NODES, d.viewNode)) {
    const dir = B(d.lookAt).sub(NODES[d.viewNode]).setY(0); if (dir.lengthSq() > 1e-8) dir.normalize().setY(-0.25);
    want = null; back0 = null; PILOT.prioritize(NODES[d.viewNode]); fadeTo(() => enterNav(d.viewNode, dir, false)); return;
  }
  if (mode === 'nav') return;   // already walking
  dropTo(DATA.entryNode, null);
}
function setLabels(on) {   // Labels off: only the gold headstone tags stay (names show on hover and for the open display)
  showLabels = !!on; document.documentElement.classList.toggle('nolabels', !showLabels); $('btnLabels').setAttribute('aria-pressed', String(showLabels));
  try { localStorage.setItem('mg_labels', showLabels ? 'on' : 'off'); } catch { /* storage blocked: session only */ }
}
try { showLabels = localStorage.getItem('mg_labels') !== 'off'; } catch { showLabels = true; }
setLabels(showLabels);
$('btnGuide').onclick = guideMe; $('btnLabels').onclick = () => setLabels(!showLabels);
for (const b of ['btnAuto', 'btnAutoM']) $(b).onclick = toggleAuto;
// ---------- photo mode (off by default): html.photo hides every overlay in style.css; each frame the ground ring, arrows and path stops are hidden too ----------
function hideGuides() {   // after updateCursor / updateGuides: nothing drawn on the ground, nothing tappable that cannot be seen
  cursor.visible = false; renderer.domElement.style.cursor = ''; shopHalo?.showAt(null); shopTip.hidden = true;
  for (const a of arrows) a.group.visible = a.hit.visible = false;
  for (const m of MARKERS) { m.vis = false; m.group.visible = false; m.hit.visible = false; }
}
function setPhoto(on) {   // never adds the photo parameter to the link (a copied link must not carry it); turning it off drops a ?photo the page was opened with
  photo = !!on; document.documentElement.classList.toggle('photo', photo); $('btnPhoto').setAttribute('aria-pressed', String(photo));
  if (!photo) try { const u = new URL(location.href); u.searchParams.delete('photo');
    if (u.href !== location.href) history.replaceState(history.state, '', u); } catch { /* sandboxed history: ignore */ }
}
$('btnPhoto').onclick = () => setPhoto(true);
$('btnPhotoExit').onclick = () => setPhoto(false);   // touch screens: the only way out without a keyboard (style.css shows it only in photo mode)
setPhoto(photoFromQuery(Q));
for (const b of ['btnWalk', 'btnWalkM']) $(b).onclick = walkHere;
const nearStopNow = () => { if (mode !== 'nav') return null; const n = curNode(); return n !== null && DATA.nodes[n] ? nearestStop(DATA.nodes[n], MARK_ROWS, DATA.nodes) : null; };
const tourCaption = () => (mode === 'nav' && inShop ? { kind: 'walk', step: 'Shop', title: inShop.row.title, sub: 'Tap an item to see it' }
  : caption({ mode, active, order: ORDER, byId, near: nearStopNow() }));
// minimap: a top-down plan drawn once (paths, path stops, displays); each frame only the open display and the you-are-here arrow are redrawn, and only when they change
const MAP_PX = 180, mapEl = $('minimap'), MAP = mapFrame(DATA, MAP_PX, 12), mapDpr = Math.min(devicePixelRatio || 1, 2), mapBase = document.createElement('canvas');
let mapKey = '';
const headstone = (c, x, y, w, h) => { c.beginPath(); if (c.roundRect) c.roundRect(x - w / 2, y - h / 2, w, h, [w / 2, w / 2, 1, 1]); else c.rect(x - w / 2, y - h / 2, w, h); };
function drawMapBase() {   // once, and again when a shop building opens
  const c = mapBase.getContext('2d'); c.setTransform(mapDpr, 0, 0, mapDpr, 0, 0);
  c.fillStyle = '#20392a'; c.fillRect(0, 0, MAP_PX, MAP_PX);
  for (const s of SHOPS3D) {   // the building: a roof-grey square with a gold edge
    const [cx, cy] = s.row.center, [fx, fy] = s.row.front, h = 3.4;
    c.beginPath(); [[1, 1], [1, -1], [-1, -1], [-1, 1]].forEach(([a, b], k) => { const q = MAP.toMap([cx + h * a * fx - h * b * fy, cy + h * a * fy + h * b * fx]); if (k) c.lineTo(q[0], q[1]); else c.moveTo(q[0], q[1]); });
    c.closePath(); c.fillStyle = '#5a6068'; c.fill(); c.lineWidth = 1.5; c.strokeStyle = '#e8b04a'; c.stroke(); }
  c.strokeStyle = '#d9cfaeaa'; c.lineWidth = 2.5; c.lineCap = 'round';
  for (const [a, outs] of ADJ) for (const b of outs) { if (b < a && (ADJ.get(b) ?? []).includes(a)) continue;   // two-way links once
    const p = MAP.toMap(DATA.nodes[a]), q = MAP.toMap(DATA.nodes[b]); c.beginPath(); c.moveTo(p[0], p[1]); c.lineTo(q[0], q[1]); c.stroke(); }
  for (const m of MARK_ROWS) { const p = MAP.toMap(DATA.nodes[m.node]); c.beginPath(); c.arc(p[0], p[1], 3.6, 0, 2 * Math.PI); c.fillStyle = '#16301f'; c.fill(); c.lineWidth = 2; c.strokeStyle = '#f7f3e3'; c.stroke(); }
  for (const d of DISPLAYS) { const p = MAP.toMap(d.position); headstone(c, p[0], p[1], 5, 6.5); c.fillStyle = '#e8b04a'; c.fill(); c.lineWidth = 1; c.strokeStyle = '#ffffff'; c.stroke(); }
  c.fillStyle = '#f3efe2'; c.font = 'bold 11px system-ui, sans-serif'; c.textAlign = 'center'; c.fillText('N', MAP_PX - 13, 15);
  c.beginPath(); c.moveTo(MAP_PX - 13, 18); c.lineTo(MAP_PX - 17, 26); c.lineTo(MAP_PX - 9, 26); c.closePath(); c.fill();
}
if (MAP) { for (const cv of [mapEl, mapBase]) cv.width = cv.height = Math.round(MAP_PX * mapDpr); drawMapBase(); }
else $('mapbox').hidden = true;
function drawMap() {
  if (!MAP) return;
  const cp = camera.position, t = controls.target, th = bearing(t.x - cp.x, -(t.z - cp.z));
  const key = `${mode}|${active}|${Math.round(cp.x * 4)}|${Math.round(cp.z * 4)}|${Math.round(th * 40)}`; if (key === mapKey) return; mapKey = key;
  const c = mapEl.getContext('2d'); c.setTransform(mapDpr, 0, 0, mapDpr, 0, 0); c.clearRect(0, 0, MAP_PX, MAP_PX); c.drawImage(mapBase, 0, 0, MAP_PX, MAP_PX);
  if (mode === 'viewing' && active) { const p = MAP.toMap(byId[active].position); c.beginPath(); c.arc(p[0], p[1], 7.5, 0, 2 * Math.PI); c.lineWidth = 2.5; c.strokeStyle = '#e8b04a'; c.stroke(); }
  const q = MAP.toMap([cp.x, -cp.z]), x = THREE.MathUtils.clamp(q[0], 6, MAP_PX - 6), y = THREE.MathUtils.clamp(q[1], 6, MAP_PX - 6);
  c.save(); c.translate(x, y); c.rotate(th);
  c.beginPath(); c.moveTo(0, 0); c.arc(0, 0, 22, -Math.PI / 2 - 0.45, -Math.PI / 2 + 0.45); c.closePath(); c.fillStyle = '#4fa3ff40'; c.fill();   // view cone
  c.beginPath(); c.moveTo(0, -7); c.lineTo(5, 5); c.lineTo(0, 2.5); c.lineTo(-5, 5); c.closePath(); c.fillStyle = '#4fa3ff'; c.fill(); c.lineWidth = 1.5; c.strokeStyle = '#ffffff'; c.stroke();
  c.restore();
}
mapEl.addEventListener('click', (e) => {   // tap a display: view it; tap anywhere else: stand at the nearest point on the paths
  if (WALK || !MAP || fadePending) return;
  const r = mapEl.getBoundingClientRect(), t = pickOnMap(MAP, [(e.clientX - r.left) * MAP_PX / r.width, (e.clientY - r.top) * MAP_PX / r.height], NAV_DATA); if (!t) return;
  setAuto(false);
  if (t.kind === 'display') { goTo(t.id); return; }
  if (mode === 'nav') { if (t.id === curNode()) return; const dir = controls.target.clone().sub(camera.position); want = null; back0 = null; PILOT.prioritize(NODES[t.id]); fadeTo(() => enterNav(t.id, dir, false)); }
  else dropTo(t.id, null);
});
function updateTour(dt) {   // every frame: Auto clock, the caption (on change only), Walk pressed state, the minimap
  auto = autoTick(auto, dt, { viewing: mode === 'viewing' && want !== null, fading: fading || fadePending });
  if (auto.due) next();
  else if (auto.on && want === null && !fadePending) setAuto(false);   // Walk, Back and the overview end Auto
  const cap = tourCaption(), key = `${cap.kind}|${cap.step}|${cap.title}|${cap.sub}`;
  if (key !== tourKey) { tourKey = key;
    for (const s of ['', 'M']) { $('tourKind' + s).className = 'kind k-' + cap.kind; $('tourStep' + s).textContent = cap.step; $('tourTitle' + s).textContent = cap.title; }
    $('tourSub').textContent = cap.sub;
    for (const b of ['btnWalk', 'btnWalkM']) $(b).setAttribute('aria-pressed', String(cap.kind === 'walk')); }
  drawMap();
}
// pointer: a press that moves < TAP_PX (and stays one finger) is a tap -> hop / drop; more is a look (OrbitControls) or an overview orbit
{ const down = new Map(); let g = null;
  const el = renderer.domElement;
  const fingers = new Map(); let pinch = null;   // two-finger pinch in nav: field of view 55 -> 30 deg like the wheel; the stand point never moves
  const span = () => { const [a, b] = [...fingers.values()]; return Math.hypot(a.x - b.x, a.y - b.y) || 1; };
  const endPinch = () => { if (!pinch) return; pinch = null; if (mode === 'nav') controls.enableRotate = true; };
  el.addEventListener('pointerdown', (e) => {
    if (auto.on) setAuto(false);   // the viewer took the camera: Auto stops
    if (e.isPrimary) { down.clear(); fingers.clear(); endPinch(); }   // a new gesture: drop any pointer whose up / cancel was never delivered
    if (e.pointerType === 'touch') { fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (fingers.size === 2 && mode === 'nav' && !WALK) { pinch = { d0: span(), fov0: camera.fov }; controls.enableRotate = false; } }
    down.set(e.pointerId, true);
    if (down.size === 1) g = { id: e.pointerId, x: e.clientX, y: e.clientY, max: 0, bad: e.pointerType === 'mouse' && e.button !== 0 }; else if (g) g.bad = true;
  });
  el.addEventListener('pointermove', (e) => { if (g && e.pointerId === g.id) g.max = Math.max(g.max, Math.hypot(e.clientX - g.x, e.clientY - g.y));
    if (fingers.has(e.pointerId)) { fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pinch && fingers.size === 2 && mode === 'nav') { camera.fov = THREE.MathUtils.clamp(pinch.fov0 * pinch.d0 / span(), NAV_FOV[0], NAV_FOV[1]); camera.updateProjectionMatrix(); } } });
  const end = (e, cancel) => {
    fingers.delete(e.pointerId); if (fingers.size < 2) endPinch();
    down.delete(e.pointerId);
    if (!g || e.pointerId !== g.id) return; const t = g; g = null;
    if (cancel || t.bad || down.size || Math.max(t.max, Math.hypot(e.clientX - t.x, e.clientY - t.y)) >= TAP_PX) return;
    if (document.elementFromPoint(e.clientX, e.clientY)?.closest?.('.hot')) return;   // hotspot wins (its own click engages)
    const p = { x: e.clientX, y: e.clientY }, it = shopItemAt(p);
    if (it) { hoverItem = null; it.shop.api?.showItem(it.product.id); if (e.pointerType !== 'mouse') ptr = null; return; }   // an item on a shop shelf: its card
    const tg = pickTarget(p); if (!tg) return;
    if (tg.kind === 'drop') dropTo(tg.id, tg.hit); else hopTo(tg.id);
    if (e.pointerType !== 'mouse') ptr = null;   // touch / pen: no hover, the cursor follows the look direction
  };
  el.addEventListener('pointerup', (e) => end(e, false)); el.addEventListener('pointercancel', (e) => end(e, true));
  addEventListener('pointermove', (e) => { if (e.pointerType !== 'mouse') return;   // hover: over the canvas (hop / drop target) or a marker (engage)
    const h = e.target instanceof Element ? e.target.closest('.hot') : null; hoverHot = h ? h.dataset.id : null;
    ptr = e.target === el ? { x: e.clientX, y: e.clientY } : null; });
  document.documentElement.addEventListener('pointerleave', () => { ptr = null; hoverHot = null; });
  el.addEventListener('wheel', (e) => {   // nav: wheel narrows / widens the field of view (zoom without leaving the stand point)
    if (auto.on) setAuto(false);
    if (mode !== 'nav') return; e.preventDefault();
    camera.fov = THREE.MathUtils.clamp(camera.fov * Math.exp(e.deltaY * 0.001), NAV_FOV[0], NAV_FOV[1]); camera.updateProjectionMatrix();
  }, { passive: false });
}
const inForm = (x) => x instanceof Element && (x.isContentEditable || /^(INPUT|SELECT|TEXTAREA)$/.test(x.tagName));
const LOOK_KEYS = { a: [DEG(5), 0], d: [-DEG(5), 0], w: [0, DEG(4)], s: [0, -DEG(4)] };
addEventListener('keydown', (e) => {   // nav: arrows hop, A/D yaw, W/S pitch. overview / viewing: ← / → step the order (OrbitControls has no key listeners)
  if (e.altKey || e.ctrlKey || e.metaKey || e.defaultPrevented || inForm(e.target) || inForm(document.activeElement)) return;
  const pk = photoKey(e, photo); if (pk) { e.preventDefault(); setPhoto(pk === 'toggle' ? !photo : false); return; }   // P: photo mode on / off; Esc: off
  if (mode === 'nav' && !WALK) {
    if (/^Arrow(Up|Down|Left|Right)$/.test(e.key)) { e.preventDefault(); navKey(e.key); return; }
    const l = Object.hasOwn(LOOK_KEYS, e.key.toLowerCase()) ? LOOK_KEYS[e.key.toLowerCase()] : null; if (l) { e.preventDefault(); look(l[0], l[1]); }
    return;
  }
  if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
  e.preventDefault(); if (e.key === 'ArrowRight') next(); else prev();
});
{ // deep link ?d=<id>: validated, opens directly at the pose (no fade, no walk) before the loading screen goes
  const d0 = Q.get('d'), d = d0 !== null && /^[a-z0-9_]{1,64}$/.test(d0) ? getD(d0) : null;
  if (d) { want = d.id; showDisplay(d); } else if (Q.has('d')) setUrlD(null);
}
if (!Q.has('manual')) renderer.setAnimationLoop(() => frame(fixedDt || Math.min(clock.getDelta(), 0.1)));
$('loading').classList.add('done');
// test hook (used by the headless capture script)
const v3 = (v) => [v.x, v.y, v.z];
window.viewer = { goTo, goOverview, step, tick: (dt) => extras.update(dt), renderOnce: () => frame(0), get mode() { return mode; }, get anim() { return anim; }, setFixedDt: (v) => (fixedDt = v), camera, DATA,
  next, prev, get active() { return active; }, get order() { return [...ORDER]; }, get fadeMs() { return fadeMs; }, setFadeMs, get fading() { return fading; }, controls, walk: WALK,
  // Street View (issue #20): additive
  back, hopTo, dropTo: (id) => dropTo(id, null), look: (yawDeg, pitchDeg) => look(DEG(+yawDeg || 0), DEG(+pitchDeg || 0)), hopMs: HOP_MS, tapPx: TAP_PX,
  get node() { return navNode; }, get hopping() { return hop !== null; }, get hopTarget() { return hop ? hop.to : null; }, get backNode() { return back0 ? back0.node : null; },
  get lastHop() { return lastHop && { ...lastHop }; }, get dijkstraCalls() { return dijkstraCalls; }, get fadePending() { return fadePending; },
  get cursor() { return { visible: cursor.visible, state: cursorState.state, target: cursorState.target, pos: v3(cursor.position) }; },
  neighbours: (id) => [...(ADJ.get(id === undefined ? curNode() : id) ?? [])],
  nodePos: (id) => (Object.hasOwn(NODES, id) ? v3(NODES[id]) : null),
  screenOf: (p) => { camera.updateMatrixWorld(); const s = new THREE.Vector3(...p).project(camera);   // three.js point -> client px
    return { x: (s.x + 1) / 2 * innerWidth, y: (1 - s.y) / 2 * innerHeight, onScreen: s.z < 1 && s.z > -1 && Math.abs(s.x) <= 1 && Math.abs(s.y) <= 1 }; },
  nodeScreen: (id) => (Object.hasOwn(NODES, id) ? window.viewer.screenOf([NODES[id].x, NODES[id].y - EYE, NODES[id].z]) : null),   // ground point under the node
  pick: (x, y) => { const t = pickTarget(x == null ? null : { x, y }); return t && { kind: t.kind, id: t.id, via: t.via ?? null, marker: t.marker ?? null }; },
  // issue #21 (additive): arrows, markers, hit boxes, safe band, ring box
  fov: () => camera.fov, navFov: NAV_FOV,
  guides: () => { camera.updateMatrixWorld(); const box = (el) => { const r = el.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; };
    const hitOf = (o, pos) => { const q = toPx(pos); return { cx: q.x, cy: q.y, ok: q.ok, w: GUIDE_HIT, h: GUIDE_HIT, dom: box(o.element) }; };
    return { band: safeBand(), arrows: arrows.map((a) => ({ id: a.id, visible: a.group.visible, ...hitOf(a.hit, a.pos) })),
      markers: MARKERS.map((m) => ({ id: m.id, title: m.title, visible: m.vis, alpha: m.alpha, radius: m.r, y: m.group.position.y,
        px: m.vis ? 2 * m.r * (0.5 * innerHeight * camera.projectionMatrix.elements[5]) / Math.hypot(m.group.position.x - camera.position.x, m.group.position.y - camera.position.y, m.group.position.z - camera.position.z) : 0, ...hitOf(m.hit, m.group.position) })) }; },
  ringBox: () => { camera.updateMatrixWorld(); const c = cursor.position, r = 0.34, xs = [], ys = [], vis = cursor.visible;
    for (const [dx, dz] of [[-r, -r], [r, -r], [r, r], [-r, r]]) { const q = toPx(new THREE.Vector3(c.x + dx, c.y, c.z + dz)); xs.push(q.x); ys.push(q.y); }
    return { visible: vis, x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys), cx: toPx(c).x, cy: toPx(c).y }; },
  // issue #32 (additive test hooks): scene / renderer, look settings, decoded-texture estimate, tile load state
  scene, renderer, look: () => ({ toneMapping: renderer.toneMapping, exposure: renderer.toneMappingExposure, fog: !!scene.fog, aces: renderer.toneMapping === THREE.ACESFilmicToneMapping, agx: renderer.toneMapping === THREE.AgXToneMapping }),
  memory: () => { const seen = new Set(); let bytes = 0; const add = (t) => { if (!t || !t.isTexture || seen.has(t.uuid)) return; seen.add(t.uuid); const im = t.image; if (!im) return;
      const w = im.width || im.videoWidth || (im.data ? im.width : 0), h = im.height || im.videoHeight || 0; if (w && h) bytes += w * h * 4 * (t.generateMipmaps === false ? 1 : 1.33); };
    scene.traverse((o) => { for (const m of [o.material].flat()) { if (!m) continue; for (const k of Object.keys(m)) if (m[k] && m[k].isTexture) add(m[k]);
        if (m.uniforms) for (const u of Object.values(m.uniforms)) if (u.value && u.value.isTexture) add(u.value); } });
    return { textures: renderer.info.memory.textures, geometries: renderer.info.memory.geometries, decodedMB: bytes / 1048576 }; },
  markerIds: () => MARKERS.map((m) => m.id), arrivalLook: (id, d) => v3(arrivalLook(id, new THREE.Vector3(...d).normalize())),
  // guided tour bar + minimap (additive test hooks)
  setPhoto, get photo() { return photo; },   // photo mode (additive)
  guideMe, toggleAuto, walkHere, setLabels, tour: () => ({ auto: auto.on, autoT: auto.t, labels: showLabels, caption: tourCaption() }),
  mapPick: (x, y) => pickOnMap(MAP, [x, y], NAV_DATA),
  // shop buildings (additive): built lodges with their draw calls and triangles, the store you stand in, and a tap on a shelf item by id
  shops: () => SHOPS3D.map((s) => ({ id: s.row.id, store: s.row.store, inside: s.row.inside, ...s.stats })), get inShop() { return inShop ? inShop.row.id : null; },
  shopItem: (id) => { for (const s of SHOPS3D) if (s.items.some((it) => it.product.id === id)) return !!s.api?.showItem(id); return false; } };
window.__ready = true;
// Gift Shop and Accessory store (giftshop.js): only when the server says each is on (MG_SHOP_MODE, MG_ACCESSORY_MODE); a 404 costs one tiny request.
// In the estate garden each store is also a walk-in building by the south gate (shops3d.js, DATA.shops), built only once its catalog says it is on.
(window.requestIdleCallback || ((f) => setTimeout(f, 1500)))(() => {
  fetch('/api/shop/catalog', { credentials: 'same-origin' }).then((r) => (r.ok ? r.json() : null))
    .then((cat) => cat && import('./giftshop.js').then((m) => openStore(cat, 'shop', (go) => m.setupShop(cat, Q, m.GIFT_SHOP, { go })))).catch(() => {});
  // Accessory store (same panel, demo only): only when MG_ACCESSORY_MODE is preview
  fetch('/api/shop/accessories', { credentials: 'same-origin' }).then((r) => (r.ok ? r.json() : null))
    .then((cat) => cat && import('./giftshop.js').then((m) => openStore(cat, 'acc', (go) => m.setupShop(cat, Q, m.ACCESSORIES, { go })))).catch(() => {});
});
PILOT.startImposters();   // after the first frame: the 8-view tree atlases stream in the background
