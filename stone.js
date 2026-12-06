// Stone primitives (rock-pitch band, die, vases, PTPM base) and the data-driven upright: a die on a base with vases, granite swatches
// tiled at true scale. builds.js keeps the CRUZ special case and the registry; every other upright is a `build` object in
// data/showroom.json (kind "upright") that this file draws from inches. See viewer/docs/ADDING-A-PIECE.md.
// Units inside a build: inches (x right as you face it, y up, z toward the front), scaled to metres on the group.
import * as THREE from 'three';
import { CRUZ, IN, dieOutline, inset } from './cruz.js';
import { GRANITE_TILE_IN, uprightOutline, uprightProblems, uprightSize, uprightFiles, artOf, uprightSolids } from './upright.js';
export { GRANITE_TILE_IN, uprightOutline, uprightProblems, uprightSize, uprightFiles, artOf, uprightSolids };
export { IN };

// value noise in [0, 1], seeded (the same stone every load)
function noise2(seed) {
  const h = (x, y) => { let n = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 2147483647); n = Math.imul(n ^ (n >>> 13), 1274126177); return ((n ^ (n >>> 16)) >>> 0) / 4294967296; };
  const s = (t) => t * t * (3 - 2 * t);
  return (x, y) => { const xi = Math.floor(x), yi = Math.floor(y), fx = s(x - xi), fy = s(y - yi);
    const a = h(xi, yi), b = h(xi + 1, yi), c = h(xi, yi + 1), d = h(xi + 1, yi + 1);
    return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy; };
}

// Rock-pitch band: four faces of a w x h x d block (no top, no bottom), each a grid pushed in and out of the w x d line by a seeded
// noise (up to `bulge` inches either way, as pitched stone sits on the sawn line), none at the top edge where it meets the polished
// margin (so margin and pitch share one outer face, no lip) and none within `edge` of a vertical corner so the faces meet). UV: u along the face in inches / uLen, v = y / h.
export function rockBand(w, h, d, { bulge = 0.55, edge = 0.5, seed = 7, step = 0.75, uLen = w } = {}) {
  const n1 = noise2(seed), n2 = noise2(seed + 11);
  const P = [], N = [], U = [], I = [];
  const faces = [   // origin, along (unit), out (unit), length
    { o: [-w / 2, 0, d / 2], a: [1, 0, 0], n: [0, 0, 1], L: w, u0: 0 },
    { o: [w / 2, 0, -d / 2], a: [-1, 0, 0], n: [0, 0, -1], L: w, u0: 0 },
    { o: [w / 2, 0, d / 2], a: [0, 0, -1], n: [1, 0, 0], L: d, u0: 0 },
    { o: [-w / 2, 0, -d / 2], a: [0, 0, 1], n: [-1, 0, 0], L: d, u0: w - d },
  ];
  faces.forEach((f, fi) => {
    const nx = Math.max(2, Math.round(f.L / step)), ny = Math.max(2, Math.round(h / step)), base = P.length / 3;
    for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) {
      const s = (i / nx) * f.L, y = (j / ny) * h;
      const taper = Math.min(1, s / edge, (f.L - s) / edge) * Math.min(1, (h - y) / 0.9);
      const g = 0.65 * n1(s * 0.42 + fi * 31, y * 0.55) + 0.35 * n2(s * 1.3 + fi * 17, y * 1.6);
      const out = bulge * taper * (2 * g - 1);
      P.push(f.o[0] + f.a[0] * s + f.n[0] * out, y, f.o[2] + f.a[2] * s + f.n[2] * out);
      N.push(...f.n); U.push((f.u0 + s) / uLen, y / h);
    }
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const q = base + j * (nx + 1) + i;
      I.push(q, q + 1, q + nx + 1, q + 1, q + nx + 2, q + nx + 1);
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2)); g.setIndex(I); g.computeVertexNormals();
  return g;
}

// Die: the drawn outline extruded `depth` with a small polished bevel (the outline is inset by the bevel, so the silhouette is the
// drawing). Groups: 0 = front face, 1 = back face, 2 = edges and top. Face UV: u = (x + w/2) / w as seen from that side, v = y / top.
export function dieGeometry(outline = dieOutline(0.25), D = CRUZ.die, bevel = 0.12) {
  const shape = new THREE.Shape(inset(outline, bevel).map(([x, y]) => new THREE.Vector2(x, y)));
  const depth = D.d - 2 * bevel;
  const g = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelOffset: 0, bevelSegments: 2, curveSegments: 1 });
  g.translate(0, 0, -depth / 2);
  const p = g.attributes.position, uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) { const x = p.getX(i), z = p.getZ(i); uv[2 * i] = (z >= 0 ? x + D.w / 2 : D.w / 2 - x) / D.w; uv[2 * i + 1] = p.getY(i) / D.top; }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  const caps = g.groups[0], front = [], back = [], sides = [];
  for (let t = 0; t < p.count / 3; t++) {
    const i0 = 3 * t, inCaps = i0 >= caps.start && i0 < caps.start + caps.count;
    (inCaps ? (p.getZ(i0) > 0 ? front : back) : sides).push(i0, i0 + 1, i0 + 2);
  }
  g.setIndex([...front, ...back, ...sides]); g.clearGroups();
  g.addGroup(0, front.length, 0); g.addGroup(front.length, back.length, 1); g.addGroup(front.length + back.length, sides.length, 2);
  return g;
}

// Tapered vase (square, bottom b, top t, height h), with a dark opening on top. Centred on x = 0, z = 0, sits on y = 0.
export function vaseGeometry(V = CRUZ.vase) {
  const g = new THREE.BoxGeometry(1, V.h, 1).translate(0, V.h / 2, 0), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) { const s = p.getY(i) > V.h / 2 ? V.top : V.bottom; p.setX(i, p.getX(i) * s); p.setZ(i, p.getZ(i) * s); }
  g.computeVertexNormals(); return g;
}

// PTPM base as ONE block of granite (Nick, Dec 3: "the PM is polished into the rock-pitch, not 2 separate pieces stacked"):
// one mesh, the same w x d outer faces all the way down, polished top and `margin` band along the top of the sides (group 0),
// rock pitch below it (group 1) starting exactly on the band's line, so there is no lip, step or seam between them.
export function ptpmBase(w, d, h, margin, rockOpts) {
  const band = new THREE.BoxGeometry(w, margin, d).translate(0, h - margin / 2, 0);
  const keep = band.groups.filter((gr) => gr.materialIndex !== 3);   // drop the bottom face: inside the block
  const bi = []; for (const gr of keep) for (let i = gr.start; i < gr.start + gr.count; i++) bi.push(band.index.getX(i));
  const rock = rockBand(w, h - margin, d, rockOpts), n = band.attributes.position.count;
  const cat = (k, sz) => new THREE.Float32BufferAttribute([...band.attributes[k].array, ...rock.attributes[k].array], sz);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', cat('position', 3)); geo.setAttribute('normal', cat('normal', 3)); geo.setAttribute('uv', cat('uv', 2));
  const ri = Array.from(rock.index.array, (i) => i + n);
  geo.setIndex([...bi, ...ri]); geo.addGroup(0, bi.length, 0); geo.addGroup(bi.length, ri.length, 1);
  band.dispose(); rock.dispose();
  return geo;
}


// ---------- the data-driven upright ----------
// A `build` object with kind "upright" (data/showroom.json). All sizes are inches, W x D x H.
//   { kind: 'upright', dir: 'assets/displays/<piece>/', granite: 'georgia_grey',
//     die:  { w, d, h, top: { shape: 'horseshoe', spring: 25 } | { shape: 'serpentine', end: 18, flat: 8 } | { shape: 'flat' }, finish: 'polished' },
//     base: { w, d, h, finish: 'rockpitch' | 'ptpm', margin: 2 },      // rockpitch: all four sides pitched, sawn top; ptpm: polished top and margin, pitch below
//     foundation: { w, d, h },                                         // below the ground: not drawn, checked against the base
//     vases: [{ shape: 'tapered' | 'round', x, bottom, top, h }],       // x from the middle (negative = left as you face the stone), sitting on the base
//     front: 'front.webp', back: 'back.webp',                           // optional etch pictures in `dir` (see ART below); a string, or { file, mode }
//     clear, ground }                                                   // as for CRUZ (builds.js)
// ---- granite: the TMS swatch of the stone (polish, frost, rough), world-scale, never stretched ----
// Every face reads the swatch by its position in inches (the face's dominant axis picks the plane), `tile` inches to a repeat (12: the
// swatches are 12 in squares) with mirrored seams. The etch picture (uv 0..1 over the die) lights the frost swatch where it is light.
const ART_MODES = { art: 0, render: 1 };
function graniteMaterial(T, { finish, art = null, name, tile = GRANITE_TILE_IN }) {
  const pol = finish === 'polished';
  const m = new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: pol ? 0.07 : finish === 'sawn' ? 0.7 : 0.9, metalness: 0, clearcoat: pol ? 0.55 : 0, clearcoatRoughness: 0.05,
    envMapIntensity: pol ? 1.1 : 0.5, name });
  const tex = pol ? T.g_polish : T.g_rough;
  const key = 'granite-' + (art ? 'art' : 'plain');
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uGran = { value: tex }; sh.uniforms.uFrost = { value: T.g_frost }; sh.uniforms.uArt = { value: art?.map ?? null };
    sh.uniforms.uTile = { value: tile }; sh.uniforms.uMode = { value: art ? ART_MODES[art.mode] ?? 0 : 0 };
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vGP;\nvarying vec3 vGN;\nvarying vec2 vArtUv;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGP = position; vGN = normal; vArtUv = uv;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
uniform sampler2D uGran; uniform sampler2D uFrost; uniform sampler2D uArt; uniform float uTile; uniform int uMode;
varying vec3 vGP; varying vec3 vGN; varying vec2 vArtUv;
vec2 granUv() { vec3 a = abs(vGN); vec2 p = (a.z >= a.x && a.z >= a.y) ? vGP.xy : (a.x >= a.y ? vGP.zy : vGP.xz); return p / uTile; }`)
      .replace('#include <map_fragment>', `vec2 gUv = granUv();
diffuseColor.rgb = texture2D(uGran, gUv).rgb;
float etch = 0.0;
${art ? `{ vec3 a = texture2D(uArt, vArtUv).rgb; float l = dot(a, vec3(0.3333));
  etch = smoothstep(0.1, 0.55, l);
  if (uMode == 1) diffuseColor.rgb = a * 0.85; else diffuseColor.rgb = mix(diffuseColor.rgb, texture2D(uFrost, gUv).rgb * 1.5, etch); }` : ''}`);
    if (art) sh.fragmentShader = sh.fragmentShader
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(roughness, 0.8, etch);')
      .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\n#ifdef USE_CLEARCOAT\n material.clearcoat *= 1.0 - etch;\n#endif');
  };
  m.customProgramCacheKey = () => key;
  return m;
}

// a round vase: a straight or slightly tapered cup, the opening dark
function roundVaseGeometry(v) {
  const rb = (v.bottom ?? v.w) / 2, rt = (v.top ?? v.w) / 2, h = v.h;
  const g = new THREE.CylinderGeometry(rt, rb, h, 36, 1, true).translate(0, h / 2, 0);
  const cap = new THREE.CircleGeometry(rb, 36).rotateX(Math.PI / 2).translate(0, 0, 0);   // bottom, facing down
  return mergeGeos([g, cap]);
}
function mergeGeos(list) {   // tiny merge for position/normal/uv, non-indexed
  const P = [], N = [], U = [];
  for (const g0 of list) { const g = g0.index ? g0.toNonIndexed() : g0; P.push(...g.attributes.position.array); N.push(...g.attributes.normal.array); U.push(...g.attributes.uv.array); }
  const o = new THREE.BufferGeometry(); o.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); o.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); o.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
  return o;
}

/** Draws an upright from its spec. T: the textures of uprightFiles (g_polish, g_frost, g_rough, front?, back?). Returns { group, polished }. */
export function buildUpright(b, T, name = 'BUILD_upright') {
  const bad = uprightProblems(b); if (bad.length) throw new Error('upright spec: ' + bad.join('; '));
  for (const k of ['g_polish', 'g_frost', 'g_rough']) if (T[k]) T[k].wrapS = T[k].wrapT = THREE.MirroredRepeatWrapping;
  const g = new THREE.Group(); g.name = name;
  const Bs = b.base, D = b.die, fr = artOf(b.front), bk = artOf(b.back);
  const pol = graniteMaterial(T, { finish: 'polished', name: 'granite_polished' });
  const rock = graniteMaterial(T, { finish: 'rough', name: 'granite_rockpitch' }), sawn = graniteMaterial(T, { finish: 'sawn', name: 'granite_sawn' });
  const front = fr && T.front ? graniteMaterial(T, { finish: 'polished', art: { map: T.front, mode: fr.mode }, name: 'granite_front' }) : pol;
  const back = bk && T.back ? graniteMaterial(T, { finish: 'polished', art: { map: T.back, mode: bk.mode }, name: 'granite_back' }) : pol;
  const hole = new THREE.MeshStandardMaterial({ color: new THREE.Color().setRGB(0.004, 0.004, 0.004, THREE.LinearSRGBColorSpace), roughness: 1, name: 'granite_vase_hole' });
  const add = (geo, mat, n) => { const m = new THREE.Mesh(geo, mat); m.name = n; g.add(m); return m; };
  // base: pitched all round (sawn top), or PTPM: polished top and margin over pitch, as one block
  if (Bs.finish === 'ptpm') add(ptpmBase(Bs.w, Bs.d, Bs.h, Bs.margin ?? 2, { bulge: 0.4 }), [pol, rock], 'piece_base');
  else { const band = rockBand(Bs.w, Bs.h, Bs.d, { bulge: 0.4, seed: b.seed ?? 7 });
    add(band, rock, 'piece_base'); add(new THREE.PlaneGeometry(Bs.w, Bs.d).rotateX(-Math.PI / 2).translate(0, Bs.h, 0), sawn, 'piece_base_top'); }
  // die: front, back, then edges and top
  const outline = uprightOutline(D);
  add(dieGeometry(outline, { w: D.w, d: D.d, top: D.h }).translate(0, Bs.h, 0), [front, back, pol], 'piece_die');
  for (const v of b.vases || []) {
    const round = v.shape === 'round', top = v.top ?? v.w, bottom = v.bottom ?? v.w;
    const geo = round ? roundVaseGeometry(v) : vaseGeometry({ top, bottom, h: v.h });
    add(geo.translate(v.x, Bs.h, 0), pol, 'piece_vase');
    const open = round ? new THREE.CircleGeometry(top / 2 - 0.45, 36).rotateX(-Math.PI / 2) : new THREE.PlaneGeometry(top - 0.9, top - 0.9).rotateX(-Math.PI / 2);
    add(open.translate(v.x, Bs.h + v.h + 0.01, 0), hole, 'piece_vase_hole');
  }
  g.scale.setScalar(IN);
  return { group: g, polished: [pol, rock, sawn, ...(front !== pol ? [front] : []), ...(back !== pol ? [back] : [])] };
}

