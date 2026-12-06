// The Gift Shop and the Accessories store as two walk-in gate lodges just outside the South Court gate (estate garden only).
// Each `shops` row in data/showroom.json places one lodge: { id, store, title, center: [x, y], front: [fx, fy], nodes, inside, walk, shadowStopY }
// (nodes: door, in, mid, left, right stand points after the shared crossing; walk: the floor boxes tools/validate_graph.mjs accepts;
// shadowStopY: the blob shadow stops short of the garden wall, so it never shows on the courtyard side).
// main.js builds a lodge only when that store's catalog says it is on, then opens the row's stand points (`nodes`).
//
// Made for phones: one download of its own, the store's product photo picture (the brick and stone come from the garden
// walls' own materials), 9 draw calls a lodge, and the inside has its light painted in (vertex colours on a basic material, so no live light or shadow
// work indoors): two pendants, ceiling spots over each shelf unit and counter, LED strips under the shelf boards and
// daylight from the front windows. The inside is a finished shop: oak floor, rug, panelled dado, beams, crown moulding,
// walnut units with cupboards and brass-framed headers, and glass vitrines on the counters.
// The items are real-size versions of The Monument Store products (sizes from their pages), built from simple shapes
// here and merged per lodge with two matcaps (studio light baked into one small picture): one soft, one polished metal.
// Portraits on ceramic photos and the QR on a RememberTag are made-up pictures painted into the lodge's one shared
// picture with the signs, headers and price tags. That picture is 1024 px, or 512 px when `lite` is set.
// The items on the shelves are The Monument Store's own product photos (viewer/tools/make_shop_photos.py packs them,
// one picture a store; main.js passes ctx.photos): each stands in its real size with a soft shadow under it and turns
// a little toward you (up to about 50 degrees off its shelf's front), so it reads as the real thing from any stand point.
// All photos of a lodge are one mesh. An item with no photo falls back to its real-size model built here.
//
// Lodge units: metres, local frame x right (as you face the front), y up, z out of the front door.
import * as THREE from 'three';

export const LODGE = {
  W: 6.8, D: 6.8, T: 0.3,                          // footprint and wall thickness
  EAVE: 3.3, FLOOR: 0.15, CEIL: 3.15,              // wall top, inside floor and ceiling (above the ground)
  ROOF: 2.25, OVER: 0.45,                          // pyramid roof rise and overhang
  DOOR: { w: 1.5, h: 2.55 },
  WIN: { x: 2.0, w: 1.3, sill: 1.0, h: 1.55 },      // two front windows centred at x = ±2.0
  OCULUS: { y: 2.62, r: 0.3 },                     // round window high in each side wall
  UNIT: { w: 2.4, d: 0.42, h: 1.95, boards: [0.1, 0.44, 0.88, 1.32] },   // shelf boards (top faces, above the floor)
  COUNTER: { x: 2.05, w: 1.9, d: 0.55, h: 0.92 },  // two low counters under the front windows
  APRON: { w: 2.4, len: 2.05 },                    // paving from the door to the garden path
  EYE_IN: 1.75,                                    // camera height inside (eye 1.6 m above the raised floor)
};
const I = LODGE.W / 2 - LODGE.T;                   // inside half width (3.1)

// Where each category's shelves stand (local). Five bays: two tall units on the back wall, one on each side wall, two counters at the front.
export const BAYS = [
  { kind: 'unit', x: -1.35, z: -I + LODGE.UNIT.d / 2, yaw: 0 },
  { kind: 'unit', x: 1.35, z: -I + LODGE.UNIT.d / 2, yaw: 0 },
  { kind: 'unit', x: -I + LODGE.UNIT.d / 2, z: -0.35, yaw: Math.PI / 2 },
  { kind: 'unit', x: I - LODGE.UNIT.d / 2, z: -0.35, yaw: -Math.PI / 2 },
  { kind: 'counters', x: 0, z: I - LODGE.COUNTER.d / 2, yaw: Math.PI },
];
// A label card hangs this far off the surface behind it, even at its tilted edge (tools/zfight_check.mjs wants 5 mm or more): at 4 mm its top edge sat on the shelf board's face and shimmered.
export const TAG_OFF = 0.012;
const SLOTS_X = [-0.9, -0.3, 0.3, 0.9];            // four items a row on a tall unit

/** Pure: the lodge's turn about the vertical (three.js y) so that local +z points along `front` (Blender [x, y]). */
export const lodgeYaw = (row) => Math.atan2(row.front[0], -row.front[1]);
/** Pure: lodge-local (x, z) -> Blender [x, y]. */
export function toBlender(row, lx, lz) {
  const t = lodgeYaw(row), c = Math.cos(t), s = Math.sin(t);
  return [row.center[0] + lx * c + lz * s, row.center[1] + lx * s - lz * c];
}
/** Pure: lodge-local stand points (the row's nodes, in order: door, in, mid, left, right). */
export const STANDS = { door: [0, 4.5], in: [0, 1.6], mid: [0, -0.4], left: [-1.6, -0.4], right: [1.6, -0.4] };
/** Pure: the walkable areas of a lodge as Blender boxes [xMin, xMax, yMin, yMax] (0.3 m clear of walls, shelves, counters and door leaves). */
export function walkRects(row) {
  const lr = [[-2.38, 2.38, -2.38, 2.25], [-0.45, 0.45, 2.0, 3.7], [-0.9, 0.9, 3.4, 5.75]];   // floor, door, apron (local x0 x1 z0 z1)
  return lr.map(([x0, x1, z0, z1]) => {
    const a = toBlender(row, x0, z0), b = toBlender(row, x1, z1);
    const r = (v) => Math.round(v * 1000) / 1000;
    return [r(Math.min(a[0], b[0])), r(Math.max(a[0], b[0])), r(Math.min(a[1], b[1])), r(Math.max(a[1], b[1]))];
  });
}

// ---------- geometry bags: transform parts into one merged geometry per material ----------
const _p = new THREE.Vector3(), _n = new THREE.Vector3(), _wp = new THREE.Vector3(), _wn = new THREE.Vector3(), _nm = new THREE.Matrix3(), _wnm = new THREE.Matrix3();
const lin = (v) => { v = Math.max(0, v); return v < 0.04045 ? v * 0.0773993808 : Math.pow(v * 0.9478672986 + 0.0521327014, 2.4); };   // display colour -> linear
class Bag {
  constructor(world, { uv = false, color = false } = {}) { this.world = world; this.P = []; this.N = []; this.U = uv ? [] : null; this.C = color ? [] : null; _wnm.getNormalMatrix(world); this.wnm = _wnm.clone(); }
  get count() { return this.P.length / 3; }
  // geo: any BufferGeometry; M: local part matrix; uv(p, n, wp, wn, i, uvAttr) -> [u, v]; color: [r, g, b] (display) or (p, n) -> [r, g, b]
  add(geo, M, { uv, color, light } = {}) {
    const g = geo.index ? geo.toNonIndexed() : geo;
    if (!g.attributes.normal) g.computeVertexNormals();
    const pos = g.attributes.position, nor = g.attributes.normal, uva = g.attributes.uv; _nm.getNormalMatrix(M);
    for (let i = 0; i < pos.count; i++) {
      _p.fromBufferAttribute(pos, i).applyMatrix4(M); _n.fromBufferAttribute(nor, i).applyMatrix3(_nm).normalize();
      _wp.copy(_p).applyMatrix4(this.world); _wn.copy(_n).applyMatrix3(this.wnm).normalize();
      this.P.push(_wp.x, _wp.y, _wp.z); this.N.push(_wn.x, _wn.y, _wn.z);
      if (this.U) { const t = uv ? uv(_p, _n, _wp, _wn, i, uva) : uva ? [uva.getX(i), uva.getY(i)] : [0, 0]; this.U.push(t[0], t[1]); }
      if (this.C) { const c = typeof color === 'function' ? color(_p, _n) : color || [1, 1, 1]; const L = light ? light(_p, _n) : 1;
        this.C.push(lin(c[0] * L), lin(c[1] * L), lin(c[2] * L)); }
    }
    if (g !== geo) g.dispose();
  }
  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(this.N, 3));
    if (this.U) g.setAttribute('uv', new THREE.Float32BufferAttribute(this.U, 2));
    if (this.C) g.setAttribute('color', new THREE.Float32BufferAttribute(this.C, 3));
    g.computeBoundingSphere(); g.computeBoundingBox(); return g;
  }
}
const M4 = (x = 0, y = 0, z = 0, ry = 0, rx = 0, rz = 0, s = 1) => new THREE.Matrix4().compose(new THREE.Vector3(x, y, z),
  new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ')), typeof s === 'number' ? new THREE.Vector3(s, s, s) : new THREE.Vector3(...s));
// world-space box projection, as main.js does for the garden's own walls (same sizes, so the brick courses match)
const boxUV = (size) => (p, n, wp, wn) => { const ax = Math.abs(wn.x), ay = Math.abs(wn.y), az = Math.abs(wn.z);
  return ay >= ax && ay >= az ? [wp.x / size, wp.z / size] : ax >= az ? [wp.z / size, wp.y / size] : [wp.x / size, wp.y / size]; };

// ---------- the inside picture (one canvas per lodge): floor, wood, paint, the wall band, the rug, portraits, the sign, shelf headers and price tags ----------
/** Pure: the inside picture's size in px. The lite setting (phones) gets half the width and height, a quarter of the memory. */
export const atlasSize = (ctx = {}) => (ctx.lite ? 512 : 1024);
const AT = 1024;   // painted at 1024, scaled down for lite (the boxes below stay in these units)
const R = {   // canvas px boxes [x0, y0, x1, y1]
  floor: [0, 0, 512, 512], wood: [512, 0, 1024, 128], white: [520, 136, 632, 248], wall: [648, 128, 712, 512], dark: [728, 136, 792, 200],
  paint: [728, 216, 792, 280], brass: [728, 296, 792, 360], rug: [512, 256, 640, 512],
  pic: (k) => [[796, 140, 906, 276], [910, 140, 1020, 276], [796, 282, 906, 418], [910, 282, 1020, 418]][k % 4],
  qr: [796, 424, 884, 512],
  sign: [0, 512, 1024, 640],
  header: (k) => { const c = k % 3, r = Math.floor(k / 3); return [c * 341 + 2, 648 + r * 68, c * 341 + 339, 648 + r * 68 + 64]; },
  tag: (k) => { const c = k % 5, r = Math.floor(k / 5); return [c * 204 + 2, 792 + r * 56, c * 204 + 202, 792 + r * 56 + 54]; },
};
const uvBox = (b) => [b[0] / AT, 1 - b[3] / AT, b[2] / AT, 1 - b[1] / AT];
const inBox = (b) => { const [u0, v0, u1, v1] = uvBox(b); return (p, n, wp, wn, i, a) => [u0 + (a ? a.getX(i) : 0.5) * (u1 - u0), v0 + (a ? a.getY(i) : 0.5) * (v1 - v0)]; };
const atPoint = (b) => { const [u0, v0, u1, v1] = uvBox(b); const u = (u0 + u1) / 2, v = (v0 + v1) / 2; return () => [u, v]; };

const roundRect = (x, c, y0, w, h, r) => { x.beginPath(); if (x.roundRect) x.roundRect(c, y0, w, h, r); else x.rect(c, y0, w, h); };
function fitText(x, s, w, font, px) { let f = px; do { x.font = font.replace('$', f); f -= 1; } while (x.measureText(s).width > w && f > 9); if (x.measureText(s).width <= w) return s;
  let t = s; while (t.length > 1 && x.measureText(t + '…').width > w) t = t.slice(0, -1); return t + '…'; }
const PORTRAITS = [   // ceramic photo samples: background top/bottom, skin, hair, clothes (made-up people, drawn here)
  { bg: ['#d2b993', '#7e5f40'], skin: '#b48e69', hair: '#3e2b1c', cloth: '#33251a', collar: '#e8dcc4' },   // sepia
  { bg: ['#a9c0d6', '#56708c'], skin: '#e2b79c', hair: '#6e4b30', cloth: '#2c3b57', collar: '#f2f0ea' },   // colour
  { bg: ['#cfdabf', '#748b66'], skin: '#d9aa8d', hair: '#cdc6bb', cloth: '#7a2f3a', collar: '#efe3d0' },   // colour, grey hair
  { bg: ['#dededa', '#83837f'], skin: '#b9b9b5', hair: '#353535', cloth: '#262626', collar: '#efefec' },   // black and white
];
function portrait(x, [x0, y0, x1, y1], s) {
  const w = x1 - x0, h = y1 - y0, cx = (x0 + x1) / 2, el = (ex, ey, rx, ry, col) => { x.fillStyle = col; x.beginPath(); x.ellipse(ex, ey, rx, ry, 0, 0, 2 * Math.PI); x.fill(); };
  const bg = x.createLinearGradient(0, y0, 0, y1); bg.addColorStop(0, s.bg[0]); bg.addColorStop(1, s.bg[1]); x.fillStyle = bg; x.fillRect(x0 - 2, y0 - 2, w + 4, h + 4);
  el(cx, y1 + h * 0.1, w * 0.44, h * 0.4, s.cloth); x.fillStyle = s.collar; x.beginPath(); x.moveTo(cx - w * 0.1, y1 - h * 0.27); x.lineTo(cx, y1 - h * 0.12); x.lineTo(cx + w * 0.1, y1 - h * 0.27); x.fill();
  x.fillStyle = s.skin; x.fillRect(cx - w * 0.07, y0 + h * 0.52, w * 0.14, h * 0.2);
  el(cx, y0 + h * 0.36, w * 0.21, h * 0.2, s.hair); el(cx, y0 + h * 0.42, w * 0.165, h * 0.19, s.skin); el(cx, y0 + h * 0.27, w * 0.17, h * 0.08, s.hair);
  el(cx - w * 0.06, y0 + h * 0.41, w * 0.018, h * 0.012, 'rgba(40,25,15,0.65)'); el(cx + w * 0.06, y0 + h * 0.41, w * 0.018, h * 0.012, 'rgba(40,25,15,0.65)');
  el(cx, y0 + h * 0.53, w * 0.045, h * 0.01, 'rgba(120,50,40,0.45)');
  const v = x.createRadialGradient(cx, y0 + h * 0.45, w * 0.2, cx, y0 + h * 0.5, w * 0.75); v.addColorStop(0, 'rgba(0,0,0,0)'); v.addColorStop(1, 'rgba(20,10,0,0.45)'); x.fillStyle = v; x.fillRect(x0, y0, w, h);
}
function qrPattern(x, [x0, y0, x1, y1]) {   // a QR-style pattern for the RememberTag sample (decoration, not a working code)
  const n = 25, m = Math.floor((x1 - x0 - 8) / n), o = x0 + (x1 - x0 - n * m) / 2, oy = y0 + (y1 - y0 - n * m) / 2, rnd = mulberry(77);
  x.fillStyle = '#ffffff'; x.fillRect(x0, y0, x1 - x0, y1 - y0); x.fillStyle = '#111111';
  const finder = (i, j) => (i < 7 && j < 7) || (i >= n - 7 && j < 7) || (i < 7 && j >= n - 7);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) if (!finder(i, j) && rnd() < 0.48) x.fillRect(o + i * m, oy + j * m, m, m);
  for (const [i, j] of [[0, 0], [n - 7, 0], [0, n - 7]]) { x.fillRect(o + i * m, oy + j * m, 7 * m, 7 * m); x.fillStyle = '#fff'; x.fillRect(o + (i + 1) * m, oy + (j + 1) * m, 5 * m, 5 * m);
    x.fillStyle = '#111'; x.fillRect(o + (i + 2) * m, oy + (j + 2) * m, 3 * m, 3 * m); }
}

/** Paints the atlas. labels: { sign, headers: [6 strings], tags: [{ top, bottom }] x 20 }. Browser only. */
export function paintAtlas(doc, labels) {
  const c = doc.createElement('canvas'); c.width = c.height = AT; const x = c.getContext('2d');
  const rnd = mulberry(11);
  // oak plank floor (1.2 m a picture): 8 boards across, staggered joints, grain and a soft sheen
  x.fillStyle = '#3a2416'; x.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 8; i++) { const off = (i * 197) % 512, cuts = [off - 512, off, off + 512];
    for (let k = 0; k < 2; k++) { const y0 = cuts[k], y1 = cuts[k + 1], v = 0.86 + rnd() * 0.22;
      x.fillStyle = `rgb(${Math.round(152 * v)},${Math.round(104 * v)},${Math.round(64 * v)})`; x.fillRect(i * 64 + 1, Math.max(0, y0 + 1), 62, Math.min(512, y1 - 1) - Math.max(0, y0 + 1));
      for (let s = 0; s < 14; s++) { x.strokeStyle = `rgba(${rnd() < 0.5 ? '70,40,20' : '200,150,100'},${0.12 + rnd() * 0.2})`; x.lineWidth = 0.6 + rnd() * 1.4; const gx = i * 64 + 3 + rnd() * 58;
        x.beginPath(); x.moveTo(gx, Math.max(0, y0)); x.bezierCurveTo(gx + (rnd() - 0.5) * 8, y0 + 120, gx + (rnd() - 0.5) * 8, y0 + 360, gx + (rnd() - 0.5) * 6, Math.min(512, y1)); x.stroke(); } } }
  { const g = x.createLinearGradient(0, 0, 512, 512); g.addColorStop(0, 'rgba(255,240,215,0.06)'); g.addColorStop(0.5, 'rgba(255,240,215,0)'); g.addColorStop(1, 'rgba(255,240,215,0.05)'); x.fillStyle = g; x.fillRect(0, 0, 512, 512); }
  // walnut for the cabinets
  { const [x0, y0, x1, y1] = R.wood; x.fillStyle = '#6b4329'; x.fillRect(x0, y0, x1 - x0, y1 - y0);
    for (let s = 0; s < 80; s++) { x.strokeStyle = `rgba(${rnd() < 0.5 ? '36,20,10' : '150,104,66'},${0.16 + rnd() * 0.24})`; x.lineWidth = 0.6 + rnd() * 2.2; x.beginPath();
      let py = y0 + rnd() * (y1 - y0); x.moveTo(x0, py); for (let px = x0; px <= x1; px += 32) { py += (rnd() - 0.5) * 3; x.lineTo(px, py); } x.stroke(); } }
  const flat = (b, col) => { x.fillStyle = col; x.fillRect(b[0] - 6, b[1] - 6, b[2] - b[0] + 12, b[3] - b[1] + 12); };
  flat(R.white, '#ffffff'); flat(R.dark, '#16301f'); flat(R.paint, '#2e4a3b'); flat(R.brass, '#c9a35a');
  // the wall band, bottom (ground) to top (eave), one wainscot panel wide (0.775 m): skirting, panelled green dado, chair rail, limewash, picture rail, cornice
  { const [x0, y0, x1, y1] = R.wall, Hh = y1 - y0, Ww = x1 - x0, at = (m) => y1 - (m / LODGE.EAVE) * Hh;
    const band = (m0, m1, col) => { x.fillStyle = col; x.fillRect(x0 - 6, at(m1), Ww + 12, at(m0) - at(m1)); };
    band(0, LODGE.EAVE, '#efe7d6');
    for (let s = 0; s < 220; s++) { x.fillStyle = `rgba(${rnd() < 0.5 ? '255,255,250' : '170,150,120'},0.06)`; x.fillRect(x0 + rnd() * Ww, at(1.1) - rnd() * (at(1.1) - at(3.0)), 3 + rnd() * 6, 2 + rnd() * 9); }
    band(0, 0.32, '#3d2a1c'); band(0.3, 0.32, '#5a412c'); band(0.32, 1.02, '#33503f');
    const pt = at(0.94), pb = at(0.4);   // the raised panel in each bay
    x.fillStyle = '#2a4334'; x.fillRect(x0 + 7, pt, Ww - 14, pb - pt); x.fillStyle = 'rgba(255,255,255,0.18)'; x.fillRect(x0 + 7, pt, Ww - 14, 2); x.fillRect(x0 + 7, pt, 2, pb - pt);
    x.fillStyle = 'rgba(0,0,0,0.28)'; x.fillRect(x0 + 7, pb - 2, Ww - 14, 2); x.fillRect(x1 - 9, pt, 2, pb - pt);
    x.fillStyle = 'rgba(0,0,0,0.25)'; x.fillRect(x0 - 6, at(0.33), Ww + 12, 2); x.fillRect(x0 - 1, at(1.0), 2, at(0.32) - at(1.0));
    band(1.02, 1.09, '#e6d8b4'); band(1.02, 1.03, '#b9a67c'); band(2.44, 2.47, '#d6c6a2'); band(3.0, LODGE.EAVE, '#fbf8f0'); band(3.0, 3.01, '#d9ceb3');
    const gr = x.createLinearGradient(0, at(1.09), 0, at(1.5)); gr.addColorStop(0, 'rgba(60,40,20,0.12)'); gr.addColorStop(1, 'rgba(60,40,20,0)'); x.fillStyle = gr; x.fillRect(x0 - 6, at(1.5), Ww + 12, at(1.09) - at(1.5)); }
  // the rug: slate-blue wool, cream border, a gold line and a centre medallion
  { const [x0, y0, x1, y1] = R.rug, w = x1 - x0, h = y1 - y0; x.fillStyle = '#e9dfc8'; x.fillRect(x0, y0, w, h); x.fillStyle = '#2f4256'; x.fillRect(x0 + 10, y0 + 10, w - 20, h - 20);
    x.strokeStyle = '#c9a35a'; x.lineWidth = 2; x.strokeRect(x0 + 16, y0 + 16, w - 32, h - 32); x.strokeStyle = '#8a3d36'; x.lineWidth = 3; x.strokeRect(x0 + 22, y0 + 22, w - 44, h - 44);
    x.fillStyle = '#7a3b34'; x.beginPath(); x.ellipse(x0 + w / 2, y0 + h / 2, w * 0.24, h * 0.16, 0, 0, 2 * Math.PI); x.fill();
    x.strokeStyle = '#d8c18d'; x.lineWidth = 2; x.beginPath(); x.ellipse(x0 + w / 2, y0 + h / 2, w * 0.18, h * 0.12, 0, 0, 2 * Math.PI); x.stroke();
    for (let s = 0; s < 900; s++) { x.fillStyle = `rgba(${rnd() < 0.5 ? '255,255,255' : '0,0,0'},0.05)`; x.fillRect(x0 + rnd() * w, y0 + rnd() * h, 1.5, 1.5); } }
  PORTRAITS.forEach((s, k) => portrait(x, R.pic(k), s));
  qrPattern(x, R.qr);
  // sign: green board, gold rule, gold serif name
  { const [x0, y0, x1, y1] = R.sign; x.fillStyle = '#16301f'; x.fillRect(x0, y0, x1 - x0, y1 - y0);
    x.strokeStyle = '#e8b04a'; x.lineWidth = 5; x.strokeRect(x0 + 14, y0 + 12, x1 - x0 - 28, y1 - y0 - 24);
    x.fillStyle = '#f0c35c'; x.textAlign = 'center'; x.textBaseline = 'middle';
    const t = fitText(x, labels.sign, x1 - x0 - 120, 'bold $px Georgia, "Times New Roman", serif', 74); x.fillText(t, (x0 + x1) / 2, (y0 + y1) / 2 + 3); }
  // shelf headers: cream on green
  labels.headers.forEach((h, k) => { if (!h) return; const [x0, y0, x1, y1] = R.header(k);
    x.fillStyle = '#16301f'; x.fillRect(x0, y0, x1 - x0, y1 - y0); x.strokeStyle = '#e8b04a'; x.lineWidth = 2; x.strokeRect(x0 + 5, y0 + 5, x1 - x0 - 10, y1 - y0 - 10);
    x.fillStyle = '#f7f3e3'; x.textAlign = 'center'; x.textBaseline = 'middle';
    x.fillText(fitText(x, h, x1 - x0 - 30, '600 $px Georgia, "Times New Roman", serif', 34), (x0 + x1) / 2, (y0 + y1) / 2 + 2); });
  // price tags: white card, price on top, the name small below
  labels.tags.forEach((t, k) => { if (!t) return; const [x0, y0, x1, y1] = R.tag(k);
    x.fillStyle = '#fbfaf6'; roundRect(x, x0, y0, x1 - x0, y1 - y0, 6); x.fill(); x.fillStyle = '#e8b04a'; x.fillRect(x0, y0, 7, y1 - y0);
    x.fillStyle = '#16301f'; x.textAlign = 'center'; x.textBaseline = 'middle';
    x.fillText(fitText(x, t.top, x1 - x0 - 20, 'bold $px system-ui, -apple-system, "Segoe UI", sans-serif', 26), (x0 + x1) / 2 + 3, y0 + 18);
    x.fillStyle = '#4a5a50'; x.fillText(fitText(x, t.bottom, x1 - x0 - 20, '$px system-ui, -apple-system, "Segoe UI", sans-serif', 15), (x0 + x1) / 2 + 3, y0 + 41); });
  return c;
}
function mulberry(a) { return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

/** Browser only: a studio-light matcap for painted, ceramic and soft things (soft key light from the upper left, a gentle highlight, darker rim). */
function paintMatcap(doc) {
  const s = 128, c = doc.createElement('canvas'); c.width = c.height = s; const x = c.getContext('2d');
  const g = x.createRadialGradient(s * 0.38, s * 0.34, s * 0.02, s * 0.5, s * 0.5, s * 0.52);
  g.addColorStop(0, '#ffffff'); g.addColorStop(0.12, '#f4efe6'); g.addColorStop(0.55, '#c9c3b8'); g.addColorStop(0.85, '#8f897f'); g.addColorStop(1, '#5d5852');
  x.fillStyle = '#5d5852'; x.fillRect(0, 0, s, s); x.fillStyle = g; x.beginPath(); x.arc(s / 2, s / 2, s / 2, 0, 2 * Math.PI); x.fill();
  const h = x.createRadialGradient(s * 0.32, s * 0.28, 0, s * 0.32, s * 0.28, s * 0.14); h.addColorStop(0, 'rgba(255,255,255,0.7)'); h.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = h; x.fillRect(0, 0, s, s);
  const b = x.createRadialGradient(s * 0.62, s * 0.84, 0, s * 0.62, s * 0.84, s * 0.22); b.addColorStop(0, 'rgba(255,236,200,0.35)'); b.addColorStop(1, 'rgba(255,236,200,0)');   // warm bounce from the floor
  x.fillStyle = b; x.fillRect(0, 0, s, s);
  return c;
}
/** Browser only: a polished-metal matcap (dark body, a hard window highlight, a bright horizon band and a warm rim), for bronze, brass and steel. */
function paintMetalcap(doc) {
  const s = 128, c = doc.createElement('canvas'); c.width = c.height = s; const x = c.getContext('2d');
  x.fillStyle = '#1c1a17'; x.fillRect(0, 0, s, s);
  const g = x.createRadialGradient(s * 0.45, s * 0.42, s * 0.04, s * 0.5, s * 0.5, s * 0.5);
  g.addColorStop(0, '#e9e1d2'); g.addColorStop(0.3, '#8d8473'); g.addColorStop(0.62, '#3a352e'); g.addColorStop(0.86, '#24211d'); g.addColorStop(1, '#9a8e78');
  x.save(); x.beginPath(); x.arc(s / 2, s / 2, s / 2, 0, 2 * Math.PI); x.clip(); x.fillStyle = g; x.fillRect(0, 0, s, s);
  const band = x.createLinearGradient(0, s * 0.52, 0, s * 0.66); band.addColorStop(0, 'rgba(255,248,230,0)'); band.addColorStop(0.5, 'rgba(255,248,230,0.55)'); band.addColorStop(1, 'rgba(255,248,230,0)');
  x.fillStyle = band; x.fillRect(0, s * 0.52, s, s * 0.14);
  x.fillStyle = 'rgba(255,255,255,0.95)'; x.beginPath(); x.ellipse(s * 0.33, s * 0.27, s * 0.09, s * 0.05, -0.5, 0, 2 * Math.PI); x.fill();
  x.fillStyle = 'rgba(255,255,255,0.5)'; x.beginPath(); x.ellipse(s * 0.7, s * 0.3, s * 0.04, s * 0.025, 0.4, 0, 2 * Math.PI); x.fill();
  x.restore();
  return c;
}
/** Browser only: slate courses for the roof. */
function paintSlate(doc) {
  const s = 256, c = doc.createElement('canvas'); c.width = c.height = s; const x = c.getContext('2d'), rnd = mulberry(5);
  x.fillStyle = '#2b3036'; x.fillRect(0, 0, s, s);
  for (let r = 0; r < 8; r++) for (let k = 0; k < 9; k++) { const w = 32, o = r % 2 ? w / 2 : 0, v = 0.85 + rnd() * 0.3;
    x.fillStyle = `rgb(${Math.round(70 * v)},${Math.round(76 * v)},${Math.round(84 * v)})`; x.fillRect(k * w - o + 1, r * 32 + 1, w - 2, 30);
    x.fillStyle = 'rgba(0,0,0,0.35)'; x.fillRect(k * w - o + 1, r * 32 + 27, w - 2, 4); }
  return c;
}

// ---------- shared materials (made once, used by both lodges) ----------
let SHARED = null;
function shared(ctx) {
  if (SHARED) return SHARED;
  const doc = ctx.doc, canvasTex = (c, srgb = true) => { if (!c) return null; const t = new THREE.CanvasTexture(c); if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = ctx.anisotropy || 1; return t; };
  const slate = doc ? canvasTex(paintSlate(doc)) : null; if (slate) slate.wrapS = slate.wrapT = THREE.RepeatWrapping;
  SHARED = {
    brick: ctx.mats?.brick?.() || new THREE.MeshStandardMaterial({ color: 0x8a4a36, roughness: 1, name: 'lodge_brick' }),
    lime: ctx.mats?.lime?.() || new THREE.MeshStandardMaterial({ color: 0xe8e2d4, roughness: 1, name: 'lodge_stone' }),
    roof: new THREE.MeshStandardMaterial({ map: slate, color: slate ? 0xffffff : 0x40464e, roughness: 0.62, metalness: 0, envMapIntensity: 0.7, name: 'lodge_slate' }),
    glass: new THREE.MeshStandardMaterial({ color: 0xeef6f4, roughness: 0.04, metalness: 0, transparent: true, opacity: 0.16, depthWrite: false, envMapIntensity: 1.6, side: THREE.DoubleSide, name: 'lodge_glass' }),
    items: new THREE.MeshMatcapMaterial({ matcap: doc ? canvasTex(paintMatcap(doc)) : null, vertexColors: true, toneMapped: false, name: 'lodge_items' }),
    metal: new THREE.MeshMatcapMaterial({ matcap: doc ? canvasTex(paintMetalcap(doc)) : null, vertexColors: true, toneMapped: false, name: 'lodge_metal' }),
    halo: new THREE.MeshBasicMaterial({ color: 0xe8b04a, transparent: true, opacity: 0.95, depthWrite: false, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
    canvasTex,
  };
  return SHARED;
}
export function resetShared() { SHARED = null; }   // tests

// ---------- item models: The Monument Store's products at their listed sizes (inches), base on y = 0, front toward +z ----------
const IN = 0.0254;
const COL = {
  bronze: [0.78, 0.55, 0.32], dbronze: [0.5, 0.34, 0.2], gold: [0.95, 0.76, 0.36], brass: [0.8, 0.62, 0.32], silver: [0.86, 0.88, 0.9],
  leaf: [0.28, 0.5, 0.22], dleaf: [0.18, 0.36, 0.17], stem: [0.36, 0.5, 0.24], yellow: [1, 0.8, 0.16], brown: [0.4, 0.24, 0.12],
  purple: [0.52, 0.32, 0.74], violet: [0.72, 0.52, 0.9], red: [0.82, 0.12, 0.14], white: [0.97, 0.97, 0.95], cream: [0.95, 0.9, 0.8], black: [0.16, 0.16, 0.17],
  granite: [0.5, 0.5, 0.53], blue: [0.16, 0.33, 0.7], pearl: [0.95, 0.93, 0.9], orange: [0.95, 0.5, 0.15], pink: [0.95, 0.6, 0.72],
  navy: [0.15, 0.2, 0.42], green: [0.2, 0.42, 0.28], velvet: [0.1, 0.16, 0.27], card: [0.96, 0.95, 0.92],
  // powder coats, the lens colours, the plant pot
  pgrey: [0.44, 0.44, 0.46], pblack: [0.12, 0.12, 0.13], pmahog: [0.38, 0.19, 0.15], pbrown: [0.33, 0.25, 0.18],
  lensRed: [1, 0.3, 0.22], lensBlue: [0.45, 0.66, 1], lensClear: [1, 0.96, 0.86], pot: [0.24, 0.24, 0.25], soil: [0.2, 0.14, 0.1],
};
const METAL = new Set([COL.bronze, COL.dbronze, COL.gold, COL.brass, COL.silver]);   // these go to the polished-metal matcap
const P = (g, c, m) => ({ g, c, m: m || new THREE.Matrix4() });
const box = (w, h, d, x, y, z, c, ry = 0, rx = 0, rz = 0) => P(new THREE.BoxGeometry(w, h, d), c, M4(x, y, z, ry, rx, rz));
const cyl = (rt, rb, h, x, y, z, c, seg = 14, rx = 0, rz = 0) => P(new THREE.CylinderGeometry(rt, rb, h, seg, 1), c, M4(x, y, z, 0, rx, rz));
const ball = (r, x, y, z, c, sx = 1, sy = 1, sz = 1, seg = 8) => P(new THREE.SphereGeometry(r, seg, Math.max(4, seg - 2)), c, M4(x, y, z, 0, 0, 0, [sx, sy, sz]));
const blade = (r, x, y, z, c, ry, rx, sx, sy, sz, rz = 0) => P(new THREE.SphereGeometry(r, 6, 4), c, M4(x, y, z, ry, rx, rz, [sx, sy, sz]));   // a leaf or petal: a flattened ball
const lathe = (pts, c, seg = 16, y = 0) => P(new THREE.LatheGeometry(pts.map(([r, h]) => new THREE.Vector2(r, h)), seg), c, M4(0, y, 0));
const ring = (R0, r, x, y, z, c, rx = Math.PI / 2, seg = 18) => P(new THREE.TorusGeometry(R0, r, 4, seg), c, M4(x, y, z, 0, rx));
const shapeGeo = (shape, depth) => new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false, curveSegments: 10 });
function heartShape(w, h) { const s = new THREE.Shape(), a = w / 2; s.moveTo(0, 0); s.bezierCurveTo(-a * 0.2, h * 0.25, -a, h * 0.45, -a, h * 0.72); s.bezierCurveTo(-a, h * 0.95, -a * 0.45, h * 1.05, 0, h * 0.8);
  s.bezierCurveTo(a * 0.45, h * 1.05, a, h * 0.95, a, h * 0.72); s.bezierCurveTo(a, h * 0.45, a * 0.2, h * 0.25, 0, 0); return s; }
const ovalShape = (w, h) => { const s = new THREE.Shape(); s.absellipse(0, h / 2, w / 2, h / 2, 0, 2 * Math.PI, false, 0); return s; };
const rectShape = (w, h, r = 0) => { const s = new THREE.Shape(), a = w / 2; if (!r) { s.moveTo(-a, 0); s.lineTo(a, 0); s.lineTo(a, h); s.lineTo(-a, h); s.lineTo(-a, 0); return s; }
  s.moveTo(-a + r, 0); s.lineTo(a - r, 0); s.quadraticCurveTo(a, 0, a, r); s.lineTo(a, h - r); s.quadraticCurveTo(a, h, a - r, h); s.lineTo(-a + r, h); s.quadraticCurveTo(-a, h, -a, h - r); s.lineTo(-a, r); s.quadraticCurveTo(-a, 0, -a + r, 0); return s; };
const starShape = (R0, r0, n = 5, y = 0) => { const s = new THREE.Shape(); for (let k = 0; k <= 2 * n; k++) { const a = Math.PI / 2 + (k * Math.PI) / n, q = k % 2 ? r0 : R0; const px = Math.cos(a) * q, py = y + Math.sin(a) * q; if (k) s.lineTo(px, py); else s.moveTo(px, py); } return s; };
const triShape = (r, flip) => { const s = new THREE.Shape(); for (let k = 0; k <= 3; k++) { const a = (flip ? -Math.PI / 2 : Math.PI / 2) + (k * 2 * Math.PI) / 3; const px = Math.cos(a) * r, py = Math.sin(a) * r; if (k) s.lineTo(px, py); else s.moveTo(px, py); } return s; };
const plate = (shape, depth, x, y, z, c, rx = 0, ry = 0) => P(shapeGeo(shape, depth), c, M4(x, y, z, ry, rx));
// a picture part: a flat face drawn from the inside picture (portraits, the QR code); its uv is stretched over the face
function unitUV(g) { const uv = g.attributes.uv; let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity;
  for (let i = 0; i < uv.count; i++) { a = Math.min(a, uv.getX(i)); b = Math.min(b, uv.getY(i)); c = Math.max(c, uv.getX(i)); d = Math.max(d, uv.getY(i)); }
  for (let i = 0; i < uv.count; i++) uv.setXY(i, (uv.getX(i) - a) / (c - a || 1), (uv.getY(i) - b) / (d - b || 1)); return g; }
const pic = (shape, region, M) => ({ g: unitUV(new THREE.ShapeGeometry(shape, 16)), c: [1, 1, 1], m: M, a: region });
const easel = (h, c = COL.brown) => [box(0.018, h, 0.018, -0.07, h / 2, 0.02, c, 0, -0.18), box(0.018, h, 0.018, 0.07, h / 2, 0.02, c, 0, -0.18), box(0.018, h * 0.95, 0.018, 0, h * 0.46, -0.08, c, 0, 0.32), box(0.18, 0.016, 0.03, 0, h * 0.28, 0.04, c)];
const on = (M) => (q) => ({ ...q, m: M.clone().multiply(q.m) });
const bloomsOf = (id) => /sunflower/.test(id) ? [COL.yellow, COL.yellow, COL.gold] : /wildflower/.test(id) ? [COL.purple, COL.violet, COL.yellow, COL.white] : /poinsettia|christmas/.test(id) ? [COL.red, COL.red, COL.white]
  : /lily|easter/.test(id) ? [COL.white, COL.white, COL.cream] : /fall|leaf/.test(id) ? [COL.orange, COL.red, COL.brown] : [COL.pink, COL.white, COL.violet];
// one silk bloom: a ring of petals round a darker centre, facing up and a little out
function bloom(x, y, z, r, c, seed, tilt = 0.45) {
  const a0 = Math.atan2(z, x), M = M4(x, y, z, -a0 + Math.PI / 2, tilt * Math.min(1, Math.hypot(x, z) / 0.06)), out = [];
  for (let k = 0; k < 4; k++) { const a = k * 1.5708 + seed; out.push(on(M)({ ...P(new THREE.SphereGeometry(r, 5, 3), c), m: M4(Math.cos(a) * r * 0.62, 0, Math.sin(a) * r * 0.62, -a, 0, 0, [0.8, 0.2, 0.55]) })); }
  out.push({ ...ball(r * 0.36, 0, 0, 0, c === COL.yellow ? COL.brown : COL.gold, 1, 0.6, 1, 5), m: M.clone().multiply(M4(0, r * 0.08, 0, 0, 0, 0, [1, 0.6, 1])) });
  return out;
}
function bouquet(id, top = 0.3, spread = 0.09, n = 9) { const cs = bloomsOf(id), rnd = mulberry(id.length * 7 + 3), out = [cyl(0.012, 0.03, top, 0, top / 2, 0, COL.stem, 6)];
  for (let k = 0; k < n; k++) { const a = k * 2.4, r = spread * Math.sqrt((k + 0.5) / n), y = top + 0.03 * Math.cos(k);
    out.push(...bloom(Math.cos(a) * r, y, Math.sin(a) * r + 0.01, 0.03 + rnd() * 0.008, cs[k % cs.length], k)); }
  for (let k = 0; k < 6; k++) { const a = k * 1.05 + 0.4; out.push(blade(0.07, Math.cos(a) * spread * 0.9, top - 0.06, Math.sin(a) * spread * 0.9, k % 2 ? COL.leaf : COL.dleaf, -a, 0, 1, 0.12, 0.35, -0.45)); }
  return out; }
function urnBody(c, h = 0.27) { return lathe([[0.001, 0], [0.06, 0], [0.065, 0.02], [0.05, 0.035], [0.075, 0.07], [0.098, 0.13], [0.09, 0.19], [0.062, 0.225], [0.066, 0.235], [0.07, 0.242], [0.04, 0.25], [0.02, h], [0.001, h + 0.01]].map(([r, y]) => [r, y * h / 0.27]), c, 20); }
// an upright vase that mounts on a monument base: H tall, D across the rim (TMS sizes), with its mounting pad; style picks the profile
function uprightVase(H, D, c, style) {
  const r = D / 2, seg = style === 'gem' ? 8 : 18;
  const prof = style === 'tiara' ? [[0.001, 0], [r * 0.95, 0], [r * 0.95, 0.012], [r * 0.6, 0.03], [r * 0.56, 0.3], [r * 0.7, 0.62], [r * 0.95, 0.88], [r, 0.97], [r * 0.9, 1], [r * 0.8, 0.96], [0.001, 0.93]]
    : style === 'gem' ? [[0.001, 0], [r * 0.9, 0], [r * 0.9, 0.04], [r * 0.62, 0.08], [r * 0.7, 0.4], [r * 0.82, 0.75], [r, 0.95], [r, 1], [r * 0.85, 1], [0.001, 0.95]]
    : style === 'crown' ? [[0.001, 0], [r * 0.8, 0], [r * 0.8, 0.03], [r * 0.55, 0.07], [r * 0.6, 0.35], [r * 0.85, 0.62], [r * 0.95, 0.82], [r * 0.9, 0.9], [r, 0.92], [r, 0.97], [r * 0.88, 0.97], [0.001, 0.93]]
    : [[0.001, 0], [r * 0.95, 0], [r * 0.95, 0.015], [r * 0.62, 0.04], [r * 0.58, 0.35], [r * 0.66, 0.66], [r * 0.86, 0.9], [r, 0.98], [r * 0.9, 1], [r * 0.8, 0.97], [0.001, 0.94]];
  const out = [box(r * 2.4, 0.01, r * 2.4, 0, 0.005, 0, c), lathe(prof.map(([q, y]) => [q, 0.01 + y * (H - 0.01)]), c, seg)];
  if (style === 'tiara') for (let k = 0; k < 14; k++) { const a = (k / 14) * 2 * Math.PI; out.push(ball(0.0045, Math.cos(a) * r * 0.97, H * 0.93, Math.sin(a) * r * 0.97, c, 1, 1, 1, 5)); }
  if (style === 'crown') for (let k = 0; k < 8; k++) { const a = (k / 8) * 2 * Math.PI; out.push(box(0.012, 0.018, 0.006, Math.cos(a) * r * 0.98, H + 0.004, Math.sin(a) * r * 0.98, c, -a + Math.PI / 2)); }
  if (style === 'cameo') out.push(plate(ovalShape(r * 0.7, H * 0.2), 0.003, 0, H * 0.42, r * 0.6, COL.pearl, -0.08));
  return out;
}
// a flush lawn vase: the canister set in the ground, its lid ring, and the vase turned up out of it
function groundVase(H, D, c, crown) {
  const r = D / 2, out = [lathe([[0.001, 0], [r * 0.82, 0], [r * 0.85, H * 0.55], [r * 0.95, H * 0.58], [r * 1.12, H * 0.6], [r * 1.12, H * 0.63], [r * 0.82, H * 0.63], [r * 0.8, H * 0.6], [0.001, H * 0.6]], c, 24),
    lathe([[0.001, H * 0.6], [r * 0.5, H * 0.6], [r * 0.52, H * 0.75], [r * 0.62, H * 1.2], [r * 0.7, H * 1.32], [r * 0.6, H * 1.33], [0.001, H * 1.28]], c, 24)];
  if (crown) for (let k = 0; k < 8; k++) { const a = (k / 8) * 2 * Math.PI; out.push(box(0.012, 0.016, 0.006, Math.cos(a) * r * 1.08, H * 0.64, Math.sin(a) * r * 1.08, COL.gold, -a + Math.PI / 2)); }
  return out;
}
// a wall-mount vase: a back plate with a cup vase on a bracket, shown on a little stand
function wallVase(H, W, kind) {
  const c = kind === 'monarch' ? COL.bronze : COL.pblack, out = [box(W * 0.9, 0.012, 0.07, 0, 0.006, 0.01, COL.pblack), box(0.012, H * 0.7, 0.012, 0, H * 0.35, -0.03, COL.pblack, 0, 0.2)];
  const B = M4(0, 0.02, 0, 0, -0.1), q = on(B);
  out.push(q(plate(rectShape(W, H * 1.05, W * 0.12), 0.006, 0, 0, -0.012, c)));
  out.push(q({ ...lathe([[0.001, 0], [W * 0.18, 0], [W * 0.2, H * 0.08], [W * 0.17, H * 0.5], [W * 0.24, H * 0.95], [W * 0.26, H], [W * 0.001, H * 0.92]], c, 18), m: M4(0, H * 0.05, W * 0.24) }));
  if (kind === 'patriot') { out.push(q(box(W * 0.86, H * 0.18, 0.004, 0, H * 0.84, -0.004, COL.navy)));
    for (let k = 0; k < 5; k++) out.push(q(plate(starShape(H * 0.04, H * 0.016), 0.002, -W * 0.32 + k * W * 0.16, H * 0.82, -0.001, COL.white)));
    for (let k = 0; k < 3; k++) out.push(q(box(W * 0.86, H * 0.045, 0.003, 0, H * 0.66 - k * H * 0.09, -0.004, COL.red))); }
  if (kind === 'monarch') for (const s of [-1, 1]) { out.push(q(blade(W * 0.18, s * W * 0.17, H * 0.82, -0.001, COL.gold, 0, 0, 1, 0.75, 0.12, s * 0.5)), q(blade(W * 0.13, s * W * 0.13, H * 0.66, -0.001, COL.gold, 0, 0, 1, 0.75, 0.12, -s * 0.4))); }
  return out;
}
// a memorial light: the mounting base, a coloured lens in a cage, the cap, and its emblem on top
function memorialLight(id) {
  const c = COL.bronze, lens = /star|david/.test(id) ? COL.lensBlue : /greek/.test(id) ? COL.lensClear : COL.lensRed;
  const out = [lathe([[0.001, 0], [0.058, 0], [0.058, 0.012], [0.04, 0.022], [0.026, 0.05], [0.026, 0.07], [0.05, 0.08], [0.001, 0.08]], c, 20),
    cyl(0.042, 0.042, 0.11, 0, 0.135, 0, lens, 18), lathe([[0.05, 0.19], [0.056, 0.195], [0.05, 0.215], [0.034, 0.24], [0.012, 0.25], [0.001, 0.252]], c, 20)];
  for (let k = 0; k < 4; k++) { const a = k * Math.PI / 2 + Math.PI / 4; out.push(box(0.008, 0.11, 0.008, Math.cos(a) * 0.048, 0.135, Math.sin(a) * 0.048, c, -a)); }
  out.push(ring(0.047, 0.004, 0, 0.083, 0, c, Math.PI / 2, 20), ring(0.047, 0.004, 0, 0.19, 0, c, Math.PI / 2, 20));
  const top = 0.25, t = 0.006;
  if (/david/.test(id)) out.push(plate(triShape(0.03), t, 0, top + 0.03, -t / 2, COL.gold), plate(triShape(0.03, true), t, 0, top + 0.03, -t / 2, COL.gold));
  else if (/greek/.test(id)) out.push(box(0.016, 0.05, t, 0, top + 0.028, 0, COL.gold), box(0.05, 0.016, t, 0, top + 0.028, 0, COL.gold));
  else if (/orthodox/.test(id)) out.push(box(0.01, 0.07, t, 0, top + 0.035, 0, COL.gold), box(0.04, 0.01, t, 0, top + 0.05, 0, COL.gold), box(0.024, 0.008, t, 0, top + 0.062, 0, COL.gold), box(0.03, 0.008, t, 0, top + 0.016, 0, COL.gold, 0, 0, -0.4));
  else if (/cross/.test(id)) out.push(box(0.012, 0.06, t, 0, top + 0.03, 0, COL.gold), box(0.036, 0.012, t, 0, top + 0.042, 0, COL.gold));
  else out.push(ball(0.012, 0, top + 0.008, 0, COL.gold, 1, 1, 1, 10));
  return out;
}

/** Pure: the parts of one item (by product id, else by category). Each part: { g: geometry, c: [r, g, b] display colour, m: Matrix4, a?: picture box }.
 *  Unknown items get a gift box (the array is marked .fallback). */
export function itemParts(p) {
  const id = String(p.id || ''), cat = String(p.category || '');
  if (cat === 'flowers' || /spray|lily/.test(id)) {
    if (/saddle/.test(id)) { const out = [box(0.42, 0.06, 0.13, 0, 0.03, 0, COL.green)], cs = bloomsOf(id);
      for (let k = 0; k < 9; k++) { const x = -0.184 + k * 0.046; out.push(...bloom(x, 0.085 + 0.02 * Math.sin(k * 1.7), 0.015 * Math.cos(k * 2.3), 0.034, cs[k % cs.length], k, 0)); }
      for (const s of [-1, 1]) for (let k = 0; k < 3; k++) out.push(blade(0.09, s * (0.2 + k * 0.02), 0.06, (k - 1) * 0.04, k % 2 ? COL.leaf : COL.dleaf, s > 0 ? (k - 1) * 0.4 : Math.PI + (k - 1) * 0.4, 0, 1, 0.12, 0.35, -0.15));
      if (/bouquet/.test(id)) out.push(...bouquet(id, 0.22, 0.07, 6).map(on(M4(0.16, 0, 0.09))));
      return out; }
    if (/wreath/.test(id)) { const out = [...easel(0.46), ring(0.15, 0.04, 0, 0.3, 0.06, COL.dleaf, -0.18, 24)], rnd = mulberry(9);
      for (let k = 0; k < 12; k++) { const a = k * 0.524; out.push(blade(0.05, Math.cos(a) * 0.16, 0.3 + Math.sin(a) * 0.16, 0.09, k % 2 ? COL.leaf : COL.dleaf, 0, 0, 1, 0.5, 0.15, a + Math.PI / 2)); }
      for (let k = 0; k < 7; k++) { const a = k * 0.9; out.push(...bloom(0, 0, 0, 0.032, k % 3 ? COL.red : COL.white, k, 0).map(on(M4(Math.cos(a) * 0.15, 0.3 + Math.sin(a) * 0.15, 0.11, 0, Math.PI / 2 - 0.18)))); }
      for (let k = 0; k < 5; k++) { const a = k * 1.3 + 0.5; out.push(ball(0.016, Math.cos(a) * 0.17, 0.3 + Math.sin(a) * 0.17, 0.12 + rnd() * 0.01, COL.brown, 1, 1.3, 1, 6)); }
      return out; }
    return [cyl(0.05, 0.04, 0.12, 0, 0.06, 0, /lily|easter/.test(id) ? COL.white : COL.bronze, 16), ...bouquet(id, 0.3, 0.08, 9).map(on(M4(0, 0.06, 0)))];
  }
  if (cat === 'medallions') {   // bronze medallion on a velvet display stand
    const out = [box(0.16, 0.012, 0.1, 0, 0.006, 0, COL.velvet), box(0.13, 0.17, 0.012, 0, 0.09, -0.02, COL.velvet, 0, -0.22)];
    const face = M4(0, 0.1, -0.005, 0, -0.22), f = on(face);
    out.push({ ...lathe([[0.001, 0.014], [0.058, 0.014], [0.066, 0.008], [0.07, 0], [0.001, 0]], COL.bronze, 24), m: face.clone().multiply(M4(0, 0, 0, 0, Math.PI / 2)) });
    out.push(f(ring(0.062, 0.0045, 0, 0, 0.014, COL.gold, 0, 24)));
    if (/cross|fathers/.test(id)) { out.push(f(box(0.014, 0.08, 0.008, 0, 0.004, 0.018, COL.gold)), f(box(0.05, 0.014, 0.008, 0, 0.02, 0.018, COL.gold)));
      if (/herringbone/.test(id)) for (let k = 0; k < 6; k++) out.push(f(box(0.016, 0.004, 0.004, (k % 2 ? 1 : -1) * 0.004, -0.025 + k * 0.01, 0.023, COL.dbronze, 0, 0, (k % 2 ? 1 : -1) * 0.5))); }
    else if (/hands/.test(id)) out.push(f(blade(0.022, -0.008, 0, 0.016, COL.gold, 0, 0, 0.7, 1.6, 0.4)), f(blade(0.022, 0.008, 0, 0.016, COL.gold, 0, 0, 0.7, 1.6, 0.4)), f(box(0.03, 0.01, 0.006, 0, -0.035, 0.016, COL.gold)));
    else if (/mother|heart/.test(id)) out.push(f(plate(heartShape(0.06, 0.055), 0.006, 0, -0.03, 0.014, COL.gold)), f(plate(heartShape(0.03, 0.028), 0.004, 0, -0.016, 0.02, COL.dbronze)));
    else out.push(f(ring(0.035, 0.005, 0, 0, 0.016, COL.gold, 0)));
    return out;
  }
  if (cat === 'ceramic_photos') {   // porcelain plaque with a fired portrait, on a display stand
    const [sh, w, h, k] = /heart/.test(id) ? ['h', 0.1, 0.1, 2] : /round/.test(id) ? ['o', 0.09, 0.09, 1] : /rectangle/.test(id) ? ['r', 0.09, 0.12, 3] : ['o', 0.08, 0.105, 0];
    const mk = (ww, hh, r) => (sh === 'h' ? heartShape(ww, hh) : sh === 'r' ? rectShape(ww, hh, r) : ovalShape(ww, hh));
    const face = M4(0, 0.17, 0.03, 0, -0.16), f = on(face);
    const out = [...easel(0.24, COL.black), box(0.17, 0.21, 0.01, 0, 0.17, 0.02, COL.velvet, 0, -0.16)];
    out.push(f(plate(mk(w * 1.1, h * 1.1, 0.01), 0.006, 0, -h * 0.55, 0, COL.white)), f(plate(mk(w * 1.14, h * 1.14, 0.012), 0.003, 0, -h * 0.57, -0.002, COL.gold)));
    out.push(f(pic(mk(w, h, 0.008), R.pic(k), M4(0, -h / 2, 0.0065))));
    return out;
  }
  if (cat === 'upright_vases' || (cat === 'metalcraft' && /upright/.test(id))) {
    if (/tiara/.test(id)) return uprightVase(9.875 * IN, 3.125 * IN, COL.pblack, 'tiara');
    if (/gem/.test(id)) return uprightVase(9.625 * IN, 3.875 * IN, COL.pmahog, 'gem');
    if (/crown/.test(id)) return uprightVase(11.25 * IN, 4.875 * IN, COL.bronze, 'crown');
    if (/regal|cross/.test(id)) { const out = uprightVase(10 * IN, 3.5 * IN, COL.bronze, 'cameo').slice(0, 2); out.push(box(0.01, 0.06, 0.006, 0, 0.15, 0.042, COL.gold), box(0.036, 0.01, 0.006, 0, 0.165, 0.042, COL.gold)); return out; }
    if (/classic/.test(id)) return uprightVase(10 * IN, 3.5 * IN, COL.bronze, 'classic');
    return uprightVase(10 * IN, 2.875 * IN, COL.pgrey, 'cameo');
  }
  if (cat === 'ground_vases' || /flush|ground-vase|wall-mount/.test(id)) {
    if (/wall-mount/.test(id)) return /small/.test(id) ? wallVase(3.75 * IN * 1.6, 1.625 * IN * 2, 'patriot') : /monarch/.test(id) ? wallVase(6 * IN, 7 * IN * 0.6, 'monarch') : wallVase(7 * IN, 3 * IN * 1.6, 'patriot');
    if (/utility/.test(id)) return groundVase(7 * IN, 3 * IN * 1.25, COL.pblack, false);
    return groundVase(11.25 * IN, 4.875 * IN, COL.bronze, /crown/.test(id));
  }
  if (cat === 'lights' || /memorial-light/.test(id)) return memorialLight(id);
  if (cat === 'cremation') {
    if (/core-hole/.test(id)) {   // 8 in bronze cover for a 6 in core hole, propped on a stand to show the face
      const r = 4 * IN, M = M4(0, r * 0.85, 0, 0, -1.05), f = on(M);
      const out = [box(0.06, r * 0.9, 0.012, 0, r * 0.45, -0.05, COL.pblack, 0, 0.35), box(0.2, 0.01, 0.07, 0, 0.005, -0.01, COL.pblack)];
      out.push(f({ ...lathe([[0.001, 0.014], [r * 0.82, 0.014], [r * 0.9, 0.01], [r, 0.004], [r, 0], [0.001, 0]], COL.bronze, 28), m: M4(0, 0, 0, 0, Math.PI / 2) }), f(ring(r * 0.86, 0.003, 0, 0, 0.012, COL.gold, 0, 28)));
      if (/canister/.test(id)) out.push(f(cyl(3 * IN * 0.9, 3 * IN * 0.9, 0.16, 0, 0, -0.082, COL.dbronze, 24, Math.PI / 2)), f(plate(starShape(0.02, 0.009), 0.003, 0, -0.005, 0.014, COL.gold)));
      else out.push(f(cyl(0.024, 0.026, 0.02, 0, 0, 0.022, COL.gold, 18, Math.PI / 2)), f(ring(0.02, 0.003, 0, 0, 0.033, COL.dbronze, 0, 18)));
      return out; }
    const gb = /gb/.test(id), H = (gb ? 10.125 : 9.75) * IN, D = (gb ? 3.9375 : 4.125) * IN;
    const out = uprightVase(H, D, COL.bronze, 'gem').slice(1).map(on(M4(0, gb ? 0.012 : 0.03, 0)));
    if (gb) out.push(lathe([[0.001, 0], [D * 0.62, 0], [D * 0.62, 0.012], [0.001, 0.012]], COL.dbronze, 24));
    else out.push(cyl(0.012, 0.012, 0.03, 0, 0.015, 0, COL.silver, 12), ring(0.0125, 0.0018, 0, 0.008, 0, COL.silver, Math.PI / 2, 12), ring(0.0125, 0.0018, 0, 0.016, 0, COL.silver, Math.PI / 2, 12), ring(0.0125, 0.0018, 0, 0.024, 0, COL.silver, Math.PI / 2, 12));
    return out;
  }
  if (cat === 'flags_emblems') {
    if (/flag-holder/.test(id)) {   // 49 in stake with a 7 in star and a small flag, in a weighted display base
      const H = 49 * IN, out = [lathe([[0.001, 0], [0.09, 0], [0.09, 0.02], [0.07, 0.035], [0.012, 0.04], [0.001, 0.04]], COL.pblack, 20), cyl(0.0055, 0.0055, H, 0, H / 2 + 0.02, 0, COL.bronze, 8)];
      out.push(plate(starShape(3.5 * IN, 1.4 * IN), 0.006, 0, H * 0.82, 0.006, COL.bronze), ring(0.012, 0.004, 0, H * 0.82 + 0.06, 0.012, COL.gold, Math.PI / 2, 10));
      const fl = M4(0.0, H * 0.82 + 0.05, 0.02, 0, 0, -0.35), f = on(fl);
      out.push(f(cyl(0.0035, 0.0035, 0.45, 0, 0.22, 0, COL.gold, 6)), f(ball(0.007, 0, 0.45, 0, COL.gold, 1, 1, 1, 6)));
      for (let k = 0; k < 7; k++) out.push(f(box(0.22, 0.0186, 0.003, 0.112, 0.42 - k * 0.0186, 0, k % 2 ? COL.white : COL.red)));
      out.push(f(box(0.09, 0.074, 0.005, 0.048, 0.393, 0.001, COL.navy)));
      return out; }
    if (/wall-mount/.test(id)) return wallVase(3.75 * IN * 1.6, 1.625 * IN * 2, 'patriot');
    if (/emblem/.test(id)) {   // a card of 2 1/2 in antiqued brass emblems: cross, heart, star
      const s = 2.5 * IN, M = M4(0, 0.12, 0.022, 0, -0.18), f = on(M), out = [...easel(0.2, COL.black), box(0.22, 0.15, 0.012, 0, 0.12, 0.016, COL.velvet, 0, -0.18)];
      out.push(f(box(s * 0.22, s, 0.004, -0.065, 0, 0.007, COL.brass)), f(box(s * 0.7, s * 0.22, 0.004, -0.065, s * 0.14, 0.007, COL.brass)));
      out.push(f(plate(heartShape(s, s * 0.95), 0.004, 0, -s * 0.48, 0.005, COL.brass)), f(plate(starShape(s / 2, s / 4.5), 0.004, 0.065, 0, 0.005, COL.brass)));
      return out; }
    if (/remembertag/.test(id)) {   // a 2 in QR medallion on a display card
      const s = 2 * IN, M = M4(0, 0.12, 0.024, 0, -0.18), f = on(M), out = [...easel(0.2, COL.black), box(0.14, 0.17, 0.012, 0, 0.12, 0.016, COL.card, 0, -0.18)];
      out.push(f(plate(rectShape(s * 1.12, s * 1.12, 0.006), 0.004, 0, -s * 0.56 + 0.02, 0.004, COL.silver)), f(pic(rectShape(s, s), R.qr, M4(0, -s / 2 + 0.02, 0.0085))));
      out.push(f(box(0.09, 0.012, 0.002, 0, -0.05, 0.007, COL.navy)), f(box(0.06, 0.008, 0.002, 0, -0.064, 0.007, COL.granite)));
      return out; }
  }
  if (cat === 'metalcraft') return [box(0.13, 0.02, 0.13, 0, 0.01, 0, COL.dbronze), ...uprightVase(10 * IN, 3.5 * IN, COL.bronze, 'classic').slice(1).map(on(M4(0, 0.01, 0)))];
  if (cat === 'urns') {
    const body = /pearl/.test(id) ? COL.pearl : /cloisonne|blue/.test(id) ? COL.blue : /legacy/.test(id) ? COL.granite : COL.bronze;
    const band = /legacy/.test(id) ? COL.silver : COL.gold, out = [urnBody(body), ring(0.072, 0.006, 0, 0.07, 0, band, Math.PI / 2, 24), ring(0.064, 0.006, 0, 0.226, 0, band, Math.PI / 2, 24)];
    if (/cloisonne|floral/.test(id)) for (let k = 0; k < 10; k++) { const a = k * 0.628; out.push(ball(0.014, Math.cos(a) * 0.097, 0.135, Math.sin(a) * 0.097, k % 2 ? COL.pink : COL.white, 1, 1, 0.5, 6)); }
    if (/tree/.test(id)) { out.push(box(0.008, 0.06, 0.006, 0, 0.115, 0.093, COL.dbronze, 0, -0.25));
      for (let k = 0; k < 9; k++) { const a = -0.3 + k * 0.4; out.push(ball(0.016, Math.sin(a) * 0.035, 0.155 + Math.cos(a * 0.8) * 0.02, 0.095 - Math.abs(Math.sin(a)) * 0.012, k % 2 ? COL.gold : COL.leaf, 1, 0.8, 0.35, 6)); } }
    return out;
  }
  const gift = [box(0.18, 0.14, 0.14, 0, 0.07, 0, COL.cream), box(0.185, 0.02, 0.145, 0, 0.07, 0, COL.gold), box(0.02, 0.145, 0.145, 0, 0.07, 0, COL.gold)];   // a gift box
  gift.fallback = true; return gift;
}
/** Pure: an item's size as modelled (Vector3, metres), for checks. */
export function itemSize(p) { const bb = new THREE.Box3(), t = new THREE.Box3();
  for (const q of itemParts(p)) { q.g.computeBoundingBox(); t.copy(q.g.boundingBox).applyMatrix4(q.m); bb.union(t); q.g.dispose(); } return bb.getSize(new THREE.Vector3()); }

// a potted plant for the back corners (not for sale): a charcoal pot and broad leaves
function plantParts() {
  const out = [lathe([[0.001, 0], [0.15, 0], [0.19, 0.38], [0.2, 0.42], [0.18, 0.42], [0.17, 0.4], [0.001, 0.4]], COL.pot, 20), cyl(0.17, 0.17, 0.01, 0, 0.388, 0, COL.soil, 16)], rnd = mulberry(3);
  for (let k = 0; k < 3; k++) out.push(cyl(0.008, 0.012, 0.9, (k - 1) * 0.04, 0.85, (k % 2) * 0.03, COL.stem, 5, (k - 1) * 0.08));
  for (let k = 0; k < 22; k++) { const a = k * 2.4, y = 0.62 + (k / 22) * 0.75, r = 0.1 + rnd() * 0.12;
    out.push(blade(0.12 + rnd() * 0.04, Math.cos(a) * r, y, Math.sin(a) * r, k % 3 ? COL.leaf : COL.dleaf, -a + Math.PI / 2, -0.5 + rnd() * 0.3, 0.7, 0.1, 1)); }
  return out;
}

// ---------- one lodge ----------
// spot lights in the ceiling, two over each tall unit and one over each counter (painted into the inside's vertex light, no live lights)
const SPOTS = BAYS.flatMap((b) => {
  const f = [Math.sin(b.yaw), Math.cos(b.yaw)], v = (x, y, z) => new THREE.Vector3(x, y, z);
  const aim = (pos, at) => ({ pos, dir: at.clone().sub(pos).normalize() });
  if (b.kind === 'unit') { const side = [Math.cos(b.yaw), -Math.sin(b.yaw)];
    return [-0.6, 0.6].map((s) => aim(v(b.x + f[0] * 1.15 + side[0] * s, LODGE.CEIL - 0.03, b.z + f[1] * 1.15 + side[1] * s), v(b.x + side[0] * s, LODGE.FLOOR + 1.05, b.z + side[1] * s))); }
  return [-1, 1].map((sx) => aim(v(sx * LODGE.COUNTER.x, LODGE.CEIL - 0.03, b.z - 0.75), v(sx * LODGE.COUNTER.x, LODGE.FLOOR + LODGE.COUNTER.h + 0.15, b.z)));
});
const BAY_INV = BAYS.map((b) => new THREE.Matrix4().compose(new THREE.Vector3(b.x, LODGE.FLOOR, b.z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), b.yaw), new THREE.Vector3(1, 1, 1)).invert());
const PANEL = (2 * I) / 8;   // wainscot panel width

/** Pure-ish (no DOM unless ctx.doc): builds one lodge for a shop row and its catalog. Returns { group, items: [{ product, box }], meshes, stats, pick, inside }.
 *  ctx: { doc (document or null), anisotropy, mats: { brick(), lime() }, lite }. */
export function buildLodge(row, cat, ctx = {}) {
  const S = shared(ctx), L = LODGE, W = L.W, D = L.D, T = L.T, yaw = lodgeYaw(row);
  const world = new THREE.Matrix4().compose(new THREE.Vector3(row.center[0], 0, -row.center[1]), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw), new THREE.Vector3(1, 1, 1));
  const brick = new Bag(world, { uv: true }), lime = new Bag(world, { uv: true }), roof = new Bag(world, { uv: true }), glass = new Bag(world);
  const inner = new Bag(world, { uv: true, color: true }), items = new Bag(world, { color: true }), metal = new Bag(world, { color: true });
  const PH = ctx.photos && ctx.photos.items ? ctx.photos : null, ph = { P: [], U: [], O: [], F: [], B: [] };   // the product photos: position, uv, offset, front, billboard
  const BR = boxUV(1.2), LI = boxUV(1.4);

  // painted-in light for the inside: ceiling bounce, two pendants, the ceiling spots on the shelves, LED strips under the shelf boards,
  // daylight from the front windows, and soft darkening into the corners and toward the floor
  const lamps = [new THREE.Vector3(0, 2.55, -1.1), new THREE.Vector3(0, 2.55, 1.0)], _d = new THREE.Vector3(), _q = new THREE.Vector3(), U = L.UNIT;
  const light = (p, n) => {
    let l = 0.5 + 0.1 * n.y;
    for (const q of lamps) { _d.subVectors(q, p); const r2 = _d.lengthSq(); l += 0.34 * Math.max(0, n.dot(_d.normalize())) / (1 + r2 * 0.25); }
    for (const s of SPOTS) { _d.subVectors(s.pos, p); const r2 = _d.lengthSq(); _d.normalize();
      const cone = THREE.MathUtils.smoothstep(-_d.dot(s.dir), 0.86, 0.965); if (cone > 0) l += 0.8 * cone * Math.max(0, n.dot(_d)) / (1 + r2 * 0.1); }
    for (let b = 0; b < 4; b++) { _q.copy(p).applyMatrix4(BAY_INV[b]);
      if (Math.abs(_q.x) > U.w / 2 || _q.z < -U.d / 2 - 0.02 || _q.z > U.d / 2 + 0.35) continue;
      const above = [U.boards[3], U.h].find((y) => y - 0.03 > _q.y + 0.005);
      if (above != null && _q.y > U.boards[2] - 0.02) l += 0.42 * Math.exp(-(above - 0.03 - _q.y) / 0.2) * (_q.z > U.d / 2 ? Math.exp(-(_q.z - U.d / 2) / 0.12) : 1); }
    l += 0.14 * Math.max(0, n.z) * Math.exp(-(I - p.z) / 2.5);
    const ds = [I - Math.abs(p.x), I - Math.abs(p.z), L.CEIL - p.y].sort((a, b) => a - b);
    const ao = (0.8 + 0.2 * THREE.MathUtils.smoothstep(p.y - L.FLOOR, 0, 0.45)) * (0.84 + 0.16 * THREE.MathUtils.smoothstep(ds[1], 0, 0.7));
    return 0.9 * Math.min(1.4, l * ao);
  };
  const WHITE = atPoint(R.white), plaster = (g, M, c = [0.98, 0.96, 0.91]) => inner.add(g, M, { uv: WHITE, color: c, light });

  // walls: brick outside; inside, a fine grid of wainscot panels (cells skip the openings) so the painted light shows its pools and falloff
  const wall = (len, holes, circ, M) => {
    const s = new THREE.Shape(); s.moveTo(-len / 2, 0); s.lineTo(len / 2, 0); s.lineTo(len / 2, L.EAVE); s.lineTo(-len / 2, L.EAVE); s.lineTo(-len / 2, 0);
    for (const [x0, y0, x1, y1] of holes) { const h = new THREE.Path(); h.moveTo(x0, y0); h.lineTo(x0, y1); h.lineTo(x1, y1); h.lineTo(x1, y0); h.lineTo(x0, y0); s.holes.push(h); }
    if (circ) { const h = new THREE.Path(); h.absarc(0, circ[1], circ[2], 0, 2 * Math.PI, true); s.holes.push(h); }
    const g = new THREE.ExtrudeGeometry(s, { depth: T, bevelEnabled: false, curveSegments: 20 });
    const pos = g.attributes.position, nor = g.attributes.normal, caps = g.groups[0], keep = [];
    for (let t = 0; t < pos.count / 3; t++) { const i0 = 3 * t; const isCap = i0 >= caps.start && i0 < caps.start + caps.count; if (!isCap || nor.getZ(i0) > 0) keep.push(i0, i0 + 1, i0 + 2); }
    const q = new THREE.BufferGeometry(); for (const k of ['position', 'normal', 'uv']) { const a = g.attributes[k], arr = new Float32Array(keep.length * a.itemSize);
      keep.forEach((v, j) => { for (let c = 0; c < a.itemSize; c++) arr[j * a.itemSize + c] = a.array[v * a.itemSize + c]; }); q.setAttribute(k, new THREE.BufferAttribute(arr, a.itemSize)); }
    brick.add(q, M, { uv: BR }); g.dispose();
    // the inside face (z = 0, facing -z), from the floor to the ceiling
    const sq = circ ? [-circ[2] - 0.12, circ[1] - circ[2] - 0.12, circ[2] + 0.12, circ[1] + circ[2] + 0.12] : null, rects = sq ? [...holes, sq] : holes;
    const xs = new Set(), ys = new Set([L.FLOOR, L.CEIL]);
    for (let k = 0; k <= 16; k++) xs.add(+(-I + k * PANEL / 2).toFixed(4));
    for (let y = 0.3; y < L.CEIL; y += 0.3) ys.add(+y.toFixed(4));
    for (const [x0, y0, x1, y1] of rects) { if (x0 > -I) xs.add(x0); if (x1 < I) xs.add(x1); if (y0 > L.FLOOR) ys.add(y0); if (y1 < L.CEIL) ys.add(y1); }
    const X = [...xs].sort((a, b) => a - b), Y = [...ys].filter((y) => y >= L.FLOOR && y <= L.CEIL).sort((a, b) => a - b), Pp = [], Nn = [], Uu = [];
    for (let i = 0; i + 1 < X.length; i++) for (let j = 0; j + 1 < Y.length; j++) {
      const x0 = X[i], x1 = X[i + 1], y0 = Y[j], y1 = Y[j + 1], cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
      if (rects.some(([a, b, c, d]) => cx > a && cx < c && cy > b && cy < d)) continue;
      const base = -I + Math.floor((cx + I) / PANEL) * PANEL, u = (x) => (x - base) / PANEL, v = (y) => y / L.EAVE;
      for (const [x, y] of [[x0, y0], [x0, y1], [x1, y0], [x1, y0], [x0, y1], [x1, y1]]) { Pp.push(x, y, 0); Nn.push(0, 0, -1); Uu.push(u(x), v(y)); }
    }
    const ig = new THREE.BufferGeometry(); ig.setAttribute('position', new THREE.Float32BufferAttribute(Pp, 3)); ig.setAttribute('normal', new THREE.Float32BufferAttribute(Nn, 3)); ig.setAttribute('uv', new THREE.Float32BufferAttribute(Uu, 2));
    inner.add(ig, M, { uv: inBox(R.wall), color: [1, 1, 1], light });
    if (circ) {   // fill between the skipped square and the round window
      const f = new THREE.Shape(); f.moveTo(sq[0], sq[1]); f.lineTo(sq[2], sq[1]); f.lineTo(sq[2], sq[3]); f.lineTo(sq[0], sq[3]); f.lineTo(sq[0], sq[1]);
      const h = new THREE.Path(); h.absarc(0, circ[1], circ[2], 0, 2 * Math.PI, true); f.holes.push(h);
      const fg = new THREE.ShapeGeometry(f, 20).rotateY(Math.PI), fu = fg.attributes.uv, fp = fg.attributes.position;
      for (let i = 0; i < fu.count; i++) fu.setXY(i, 0.5, fp.getY(i) / L.EAVE);
      inner.add(fg, M, { uv: inBox(R.wall), color: [1, 1, 1], light });
    }
    // plaster linings in the openings, and a window board under each window
    for (const [x0, y0, x1, y1] of holes) { const d = y0 <= L.FLOOR + 1e-6 ? T : T * 0.48, B = (w, h, dd, x, y, z) => plaster(new THREE.BoxGeometry(w, h, dd), M.clone().multiply(M4(x, y, z)));
      B(0.012, y1 - y0, d, x0 + 0.006, (y0 + y1) / 2, d / 2); B(0.012, y1 - y0, d, x1 - 0.006, (y0 + y1) / 2, d / 2); B(x1 - x0, 0.012, d, (x0 + x1) / 2, y1 - 0.006, d / 2);
      if (y0 > L.FLOOR + 0.1) plaster(new THREE.BoxGeometry(x1 - x0 + 0.12, 0.038, 0.13 + d), M.clone().multiply(M4((x0 + x1) / 2, y0 - 0.016, d / 2 - 0.065)), [0.93, 0.9, 0.84]); }   // window board: 3 mm proud of the opening's own sill (the two tops were one plane) }
  };
  const WI = L.WIN, dw = L.DOOR.w / 2;
  const frontHoles = [[-dw, L.FLOOR, dw, L.FLOOR + L.DOOR.h], [-WI.x - WI.w / 2, WI.sill, -WI.x + WI.w / 2, WI.sill + WI.h], [WI.x - WI.w / 2, WI.sill, WI.x + WI.w / 2, WI.sill + WI.h]];
  const oc = [0, L.OCULUS.y, L.OCULUS.r];
  wall(W, frontHoles, null, M4(0, 0, D / 2 - T));
  wall(W, [], null, M4(0, 0, 0, Math.PI).multiply(M4(0, 0, D / 2 - T)));
  wall(D - 2 * T, [], oc, M4(0, 0, 0, Math.PI / 2).multiply(M4(0, 0, W / 2 - T)));
  wall(D - 2 * T, [], oc, M4(0, 0, 0, -Math.PI / 2).multiply(M4(0, 0, W / 2 - T)));

  // stone dressings: plinth, cornice, corner quoins, window and door surrounds with sills and a keystone, the oculus rings, the step and the paving
  const stone = (w, h, d, x, y, z, ry = 0) => lime.add(new THREE.BoxGeometry(w, h, d), M4(x, y, z, ry), { uv: LI });
  for (const [ry, len] of [[0, W], [Math.PI, W], [Math.PI / 2, D], [-Math.PI / 2, D]]) {
    const R0 = M4(0, 0, 0, ry), at = (w, h, d, x, y, z) => lime.add(new THREE.BoxGeometry(w, h, d), R0.clone().multiply(M4(x, y, z)), { uv: LI });
    const front = ry === 0;
    if (front) { at(len / 2 - dw + 0.06, 0.45, 0.08, -(len / 2 + dw) / 2 - 0.03, 0.225, len / 2 + 0.02); at(len / 2 - dw + 0.06, 0.45, 0.08, (len / 2 + dw) / 2 + 0.03, 0.225, len / 2 + 0.02); }
    else at(len + 0.08, 0.45, 0.08, 0, 0.225, (ry === Math.PI ? D : W) / 2 - 0.02);
    at(len + 0.2, 0.16, 0.2, 0, L.EAVE - 0.08, (ry === 0 || ry === Math.PI ? D : W) / 2 + 0.02);
    at(len + 0.12, 0.08, 0.13, 0, L.EAVE - 0.22, (ry === 0 || ry === Math.PI ? D : W) / 2 + 0.0);
    for (let k = 0; k < 7; k++) { const y = 0.55 + k * 0.36, wq = k % 2 ? 0.28 : 0.42;   // quoins on both corners of this face
      for (const sx of [-1, 1]) at(wq, 0.3, 0.05, sx * (len / 2 - wq / 2 + 0.01), y + 0.15, (ry === 0 || ry === Math.PI ? D : W) / 2 + 0.02); }
  }
  const z0 = D / 2 + 0.02;
  for (const sx of [-1, 1]) {   // windows: surround, sill, a white sash with glazing bars
    const cx = sx * WI.x, y0 = WI.sill, y1 = WI.sill + WI.h;
    stone(WI.w + 0.32, 0.164, 0.06, cx, y1 + 0.078, z0); stone(0.16, WI.h, 0.05, cx - WI.w / 2 - 0.08, (y0 + y1) / 2, z0 + 0.005); stone(0.16, WI.h, 0.05, cx + WI.w / 2 + 0.08, (y0 + y1) / 2, z0 + 0.005);   // start at the wall face (z = D / 2): their inner faces used to lie in the wall's own reveals
    stone(WI.w + 0.4, 0.074, 0.2, cx, y0 - 0.033, D / 2 + 0.06); stone(0.18, 0.2, 0.08, cx, y1 + 0.17, z0 + 0.01);
    const sash = (w, h, x, y) => inner.add(new THREE.BoxGeometry(w, h, 0.05), M4(x, y, D / 2 - T / 2), { uv: atPoint(R.white), color: [0.97, 0.96, 0.92], light: () => 1 });
    sash(WI.w, 0.06, cx, y0 + 0.03); sash(WI.w, 0.06, cx, y1 - 0.03); sash(0.06, WI.h, cx - WI.w / 2 + 0.03, (y0 + y1) / 2); sash(0.06, WI.h, cx + WI.w / 2 - 0.03, (y0 + y1) / 2);
    sash(0.04, WI.h, cx, (y0 + y1) / 2); sash(WI.w, 0.04, cx, y0 + WI.h * 0.62);
    glass.add(new THREE.PlaneGeometry(WI.w, WI.h), M4(cx, (y0 + y1) / 2, D / 2 - T / 2));
  }
  stone(L.DOOR.w + 0.36, 0.2, 0.07, 0, L.FLOOR + L.DOOR.h + 0.1, z0); stone(0.18, L.DOOR.h, 0.05, -dw - 0.09, L.FLOOR + L.DOOR.h / 2, z0 + 0.005); stone(0.18, L.DOOR.h, 0.05, dw + 0.09, L.FLOOR + L.DOOR.h / 2, z0 + 0.005);
  stone(0.24, 0.28, 0.1, 0, L.FLOOR + L.DOOR.h + 0.2, z0 + 0.02);
  for (const sx of [-1, 1]) {   // oculus surround (a stone ring) and its glass, both side walls
    const M = M4(0, 0, 0, sx * Math.PI / 2).multiply(M4(0, L.OCULUS.y, W / 2 + 0.02));
    const sh = new THREE.Shape(); sh.absarc(0, 0, L.OCULUS.r + 0.14, 0, 2 * Math.PI, false); const hl = new THREE.Path(); hl.absarc(0, 0, L.OCULUS.r, 0, 2 * Math.PI, true); sh.holes.push(hl);
    lime.add(new THREE.ExtrudeGeometry(sh, { depth: 0.05, bevelEnabled: false, curveSegments: 18 }), M, { uv: LI });
    glass.add(new THREE.CircleGeometry(L.OCULUS.r, 20), M4(0, 0, 0, sx * Math.PI / 2).multiply(M4(0, L.OCULUS.y, W / 2 - T / 2)));
  }
  stone(L.DOOR.w + 0.5, L.FLOOR + 0.004, 0.45, 0, (L.FLOOR + 0.004) / 2, D / 2 + 0.2);   // door step
  stone(L.APRON.w, 0.03, L.APRON.len, 0, 0.015, D / 2 + L.APRON.len / 2);   // paving to the path

  // the sign board over the door (painted, so it reads in any light)
  inner.add(new THREE.PlaneGeometry(2.3, 0.29), M4(0, L.FLOOR + L.DOOR.h + 0.52, D / 2 + 0.035), { uv: inBox(R.sign), color: [1, 1, 1], light: () => 1 });
  inner.add(new THREE.BoxGeometry(2.42, 0.37, 0.04), M4(0, L.FLOOR + L.DOOR.h + 0.52, D / 2 + 0.012), { uv: atPoint(R.dark), color: [0.9, 0.9, 0.9], light: () => 1 });
  // a lantern either side of the door
  for (const sx of [-1, 1]) { const x = sx * (dw + 0.42), y = L.FLOOR + 2.05;
    inner.add(new THREE.BoxGeometry(0.05, 0.05, 0.22), M4(x, y + 0.2, D / 2 + 0.11), { uv: atPoint(R.white), color: [0.12, 0.12, 0.12], light: () => 1 });
    inner.add(new THREE.CylinderGeometry(0.07, 0.06, 0.2, 6), M4(x, y, D / 2 + 0.2), { uv: atPoint(R.white), color: [1, 0.86, 0.55], light: () => 1 });
    inner.add(new THREE.ConeGeometry(0.11, 0.1, 6), M4(x, y + 0.15, D / 2 + 0.2), { uv: atPoint(R.white), color: [0.12, 0.12, 0.12], light: () => 1 }); }

  // roof: slate pyramid with an overhang, stone fascia, a soffit, and a finial
  { const e = W / 2 + L.OVER, y0 = L.EAVE + 0.06, apex = new THREE.Vector3(0, y0 + L.ROOF, 0), cs = [[-e, e], [e, e], [e, -e], [-e, -e]].map(([x, z]) => new THREE.Vector3(x, y0, z));
    const P0 = [], N0 = [], U0 = [];
    for (let k = 0; k < 4; k++) { const a = cs[k], b = cs[(k + 1) % 4], n = new THREE.Vector3().subVectors(b, a).cross(new THREE.Vector3().subVectors(apex, a)).normalize();
      const len = a.distanceTo(b), sl = Math.hypot(e, L.ROOF);
      for (const [v, u, w] of [[a, 0, 0], [b, len, 0], [apex, len / 2, sl]]) { P0.push(v.x, v.y, v.z); N0.push(n.x, n.y, n.z); U0.push(u / 2.2, w / 2.2); } }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P0, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N0, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(U0, 2));
    roof.add(g, new THREE.Matrix4());
    const soffit = new THREE.PlaneGeometry(2 * e, 2 * e).rotateX(Math.PI / 2); lime.add(soffit, M4(0, y0 - 0.005, 0), { uv: LI });
    for (const [ry, ext] of [[0, e], [Math.PI, e], [Math.PI / 2, e], [-Math.PI / 2, e]]) lime.add(new THREE.BoxGeometry(2 * ext + 0.04, 0.16, 0.04), M4(0, 0, 0, ry).multiply(M4(0, y0 - 0.02, ext)), { uv: LI });
    lime.add(new THREE.SphereGeometry(0.09, 10, 8), M4(0, apex.y + 0.12, 0), { uv: LI }); lime.add(new THREE.CylinderGeometry(0.03, 0.06, 0.22, 8), M4(0, apex.y + 0.04, 0), { uv: LI }); }

  // inside: oak floor and a wool rug, a beamed ceiling with crown moulding, the spots and pendants, skirting, the open door leaves, two plants
  { const [u0, v0, u1, v1] = uvBox(R.floor), step = 1.2;
    for (let x = -I; x < I - 1e-6; x += step) for (let z = -I; z < I - 1e-6; z += step) {
      const x1 = Math.min(I, x + step), z1 = Math.min(I, z + step);
      const q = new THREE.PlaneGeometry(x1 - x, z1 - z, 4, 4).rotateX(-Math.PI / 2); const fx = (x1 - x) / step, fz = (z1 - z) / step;
      inner.add(q, M4((x + x1) / 2, L.FLOOR, (z + z1) / 2), { uv: (p, n, wp, wn, i, a) => [u0 + a.getX(i) * fx * (u1 - u0), v0 + a.getY(i) * fz * (v1 - v0)], color: [1, 1, 1], light }); }
    inner.add(new THREE.PlaneGeometry(2.0, 3.0, 5, 8).rotateX(-Math.PI / 2), M4(0, L.FLOOR + 0.006, 0.35), { uv: inBox(R.rug), color: [1, 1, 1], light });
    plaster(new THREE.PlaneGeometry(2 * I, 2 * I, 12, 12).rotateX(Math.PI / 2), M4(0, L.CEIL, 0), [0.97, 0.95, 0.9]);
    const WOOD = inBox(R.wood), woodBox = (w, h, d, M, c = [1, 1, 1]) => inner.add(new THREE.BoxGeometry(w, h, d), M, { uv: WOOD, color: c, light });
    for (const z of [-1.95, 0.1, 2.15]) woodBox(2 * I, 0.17, 0.15, M4(0, L.CEIL - 0.085, z), [0.82, 0.82, 0.82]);
    // skirting: each wall 2 mm taller than the last, so the corner squares where two meet are no longer one plane
    [0, Math.PI, Math.PI / 2, -Math.PI / 2].forEach((ry, wi) => { const R0 = M4(0, 0, 0, ry);
      plaster(new THREE.BoxGeometry(2 * I, 0.1, 0.1), R0.clone().multiply(M4(0, L.CEIL - 0.05, -I + 0.05)));
      plaster(new THREE.BoxGeometry(2 * I, 0.05, 0.17), R0.clone().multiply(M4(0, L.CEIL - 0.025, -I + 0.085)), [1, 0.99, 0.95]);
      const segs = ry === Math.PI ? [[-I, -dw - 0.1], [dw + 0.1, I]] : [[-I, I]];
      for (const [a, b] of segs) woodBox(b - a, 0.16 + 0.002 * wi, 0.025, R0.clone().multiply(M4((a + b) / 2 * (ry === Math.PI ? -1 : 1), L.FLOOR + 0.08 + 0.001 * wi, -I + 0.0125)), [0.6, 0.6, 0.6]); });
    for (const s of SPOTS) { inner.add(new THREE.CylinderGeometry(0.055, 0.055, 0.012, 14), M4(s.pos.x, L.CEIL - 0.006, s.pos.z), { uv: WHITE, color: [1, 0.96, 0.86], light: () => 1.6 });
      inner.add(new THREE.TorusGeometry(0.062, 0.008, 4, 14).rotateX(Math.PI / 2), M4(s.pos.x, L.CEIL - 0.004, s.pos.z), { uv: atPoint(R.brass), color: [1, 1, 1], light: () => 1 }); }
    for (const q of lamps) {   // brass rods, deep green shades with a brass rim, warm bulbs
      metal.add(new THREE.CylinderGeometry(0.007, 0.007, L.CEIL - q.y - 0.12, 6), M4(q.x, (L.CEIL + q.y) / 2 + 0.06, q.z), { color: COL.brass });
      inner.add(new THREE.CylinderGeometry(0.06, 0.26, 0.22, 20, 1, true), M4(q.x, q.y + 0.08, q.z), { uv: atPoint(R.dark), color: [1, 1, 1], light: () => 1 });
      metal.add(new THREE.TorusGeometry(0.26, 0.008, 4, 24).rotateX(Math.PI / 2), M4(q.x, q.y - 0.03, q.z), { color: COL.brass });
      inner.add(new THREE.CylinderGeometry(0.24, 0.24, 0.004, 20), M4(q.x, q.y - 0.025, q.z), { uv: WHITE, color: [1, 0.93, 0.78], light: () => 1.45 }); }
    for (const sx of [-1, 1]) inner.add(new THREE.BoxGeometry(0.05, L.DOOR.h - 0.02, 0.74), M4(sx * (dw + 0.03), L.FLOOR + L.DOOR.h / 2, I - 0.4), { uv: atPoint(R.dark), color: [1.1, 1.1, 1.1], light });
    for (const sx of [-1, 1]) for (const q of plantParts()) { items.add(q.g, M4(sx * 2.82, L.FLOOR, -2.3, sx * 0.7).multiply(q.m), { color: q.c }); q.g.dispose(); } }

  // shelves, counters, headers, tags and the items on them
  const products = Array.isArray(cat?.products) ? cat.products : [], cats = Array.isArray(cat?.categories) ? cat.categories : [];
  const priced = cat?.mode === 'preview' || cat?.mode === 'test';
  const money = (c) => '$' + (c / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const labels = { sign: row.title || 'Shop', headers: [], tags: [] }, picks = [];
  const woodUV = inBox(R.wood), wood = (w, h, d, M, c = [1, 1, 1]) => inner.add(new THREE.BoxGeometry(w, h, d), M, { uv: woodUV, color: c, light });
  const dark = (w, h, d, M) => inner.add(new THREE.BoxGeometry(w, h, d), M, { uv: woodUV, color: [0.45, 0.45, 0.45], light });
  const strip = (w, M) => inner.add(new THREE.BoxGeometry(w, 0.008, 0.014), M, { uv: WHITE, color: [1, 0.93, 0.78], light: () => 1.5 });
  const _o = new THREE.Vector3(), _f = new THREE.Vector3();
  const photoQuad = (base, front, w, h, uv) => {   // a standing photo: 6 vertices at the base point, spread out on the GPU
    const [u0, v0, u1, v1] = uv;
    for (const [ox, oy, u, v] of [[-w / 2, 0, u0, v0], [w / 2, 0, u1, v0], [w / 2, h, u1, v1], [-w / 2, 0, u0, v0], [w / 2, h, u1, v1], [-w / 2, h, u0, v1]]) {
      ph.P.push(base.x, base.y, base.z); ph.U.push(u, v); ph.O.push(ox, oy); ph.F.push(front.x, front.z); ph.B.push(1); } };
  const photoFlat = (M, w, d, uv) => {   // a flat quad on the shelf (the soft shadow), fixed
    const [u0, v0, u1, v1] = uv, W2 = M.clone().premultiply(world);
    for (const [x, z, u, v] of [[-w / 2, d / 2, u0, v0], [w / 2, d / 2, u1, v0], [w / 2, -d / 2, u1, v1], [-w / 2, d / 2, u0, v0], [w / 2, -d / 2, u1, v1], [-w / 2, -d / 2, u0, v1]]) {
      _o.set(x, 0.006, z).applyMatrix4(W2); ph.P.push(_o.x, _o.y, _o.z); ph.U.push(u, v); ph.O.push(0, 0); ph.F.push(0, 1); ph.B.push(0); } };
  const placePhoto = (p, e, M, maxW, maxH) => {
    const stand = !!e.stand, lift = stand ? 0.05 : 0;
    const s = Math.min(1, maxW / Math.max(e.w, 1e-3), (maxH - lift) / Math.max(e.h, 1e-3)), w = e.w * s, h = e.h * s;
    if (PH.shadow) photoFlat(M, Math.min(maxW, w * 1.15 + 0.04), Math.min(0.34, Math.max(0.08, w * 0.55)), PH.shadow);
    if (stand) for (const q of easel(h * 0.95 + lift)) { items.add(q.g, M.clone().multiply(M4(0, 0, -0.04)).multiply(q.m), { color: COL.black }); q.g.dispose(); }
    const W2 = M.clone().premultiply(world);
    _o.set(0, lift, stand ? 0.012 : 0).applyMatrix4(W2); _f.set(0, 0, 1).transformDirection(W2).setY(0).normalize();
    photoQuad(_o, _f, w, h, e.uv);
    const half = new THREE.Vector3(w / 2, h / 2, w / 2), c = _o.clone().add(new THREE.Vector3(0, h / 2, 0));
    picks.push({ product: p, box: new THREE.Box3(c.clone().sub(half), c.clone().add(half)).expandByScalar(0.03) });
  };
  const photoOf = (p) => { const e = PH && PH.items[p.id]; return e && Array.isArray(e.uv) && e.w > 0 && e.h > 0 ? e : null; };
  const model = (p) => { const e = photoOf(p); if (e) return { p, photo: e, size: new THREE.Vector3(e.w, e.h + (e.stand ? 0.05 : 0), e.w) };
    const parts = itemParts(p), bb = new THREE.Box3(), tmp = new THREE.Box3();
    for (const q of parts) { q.g.computeBoundingBox(); tmp.copy(q.g.boundingBox).applyMatrix4(q.m); bb.union(tmp); } return { p, parts, bb, size: bb.getSize(new THREE.Vector3()) }; };
  const placeItem = (it, M, maxW, maxH) => {   // fit the model into its space (only ever smaller), keep a pick box
    if (it.photo) return placePhoto(it.p, it.photo, M, maxW, maxH);
    const { p, parts, bb, size: sz } = it, s = Math.min(1, maxW / Math.max(sz.x, sz.z, 1e-3), maxH / Math.max(sz.y, 1e-3));
    const Mi = M.clone().multiply(M4(0, -bb.min.y * s, 0, 0, 0, 0, s)), wb = new THREE.Box3(), tmp = new THREE.Box3(), Wm = new THREE.Matrix4();
    for (const q of parts) { const Mq = Mi.clone().multiply(q.m);
      if (q.a) inner.add(q.g, Mq, { uv: inBox(q.a), color: [1, 1, 1], light }); else (METAL.has(q.c) ? metal : items).add(q.g, Mq, { color: q.c });
      wb.union(tmp.copy(q.g.boundingBox).applyMatrix4(Wm.multiplyMatrices(world, Mq))); q.g.dispose(); }
    picks.push({ product: p, box: wb.expandByScalar(0.03) });
  };
  const decals = [];   // label cards: where their vertices sit in the inside mesh (tools/zfight_check.mjs checks each stands clear of the surface behind it)
  let tagK = 0;
  const tag = (p, M) => { if (tagK >= 20) return; const k = tagK++;
    labels.tags[k] = { top: priced && Number.isFinite(p.cents) ? money(p.cents) : 'See details', bottom: p.name || '' };
    const v0 = inner.count; inner.add(new THREE.PlaneGeometry(0.2, 0.054), M, { uv: inBox(R.tag(k)), color: [1, 1, 1], light: () => 1 }); decals.push({ mesh: 'SHOP_inside', from: v0, to: inner.count }); };
  const header = (bi, c, M) => { labels.headers[bi] = c.name || c.id;
    inner.add(new THREE.PlaneGeometry(1.3, 0.25), M.clone().multiply(M4(0, 0, 0.02)), { uv: inBox(R.header(bi)), color: [1, 1, 1], light: () => 1 });
    metal.add(new THREE.BoxGeometry(1.38, 0.33, 0.02), M, { color: COL.brass }); };
  cats.slice(0, BAYS.length).forEach((c, bi) => {
    const bay = BAYS[bi], list = products.filter((p) => p.category === c.id).slice(0, 4), BM = M4(bay.x, L.FLOOR, bay.z, bay.yaw);
    if (bay.kind === 'unit') {
      const F = (x, y, z) => BM.clone().multiply(M4(x, y, z));
      // walnut gables and display shelves over closed cupboards, a painted back panel (fine grid, so the shelf lights show), a dark plinth, a two-step cornice, LED strips
      const b2 = U.boards[2];
      inner.add(new THREE.PlaneGeometry(U.w - 0.06, U.h - b2, 12, 9), F(0, (b2 + U.h) / 2, -U.d / 2 + 0.012), { uv: atPoint(R.paint), color: [1, 1, 1], light });
      for (const x of [-U.w / 2 + 0.025, U.w / 2 - 0.025]) wood(0.05, U.h, U.d + 0.02, F(x, U.h / 2, 0.01));
      wood(0.03, U.h - 0.1, U.d - 0.02, F(0, (U.h + 0.09) / 2, 0));
      U.boards.forEach((y, k) => { if (k < 2) return; wood(U.w - 0.05, 0.03, U.d, F(0, y - 0.015, 0)); if (k > 2) strip(U.w - 0.12, F(0, y - 0.034, U.d / 2 - 0.035)); });
      const dh = b2 - 0.135, dy = 0.095 + dh / 2, dwid = (U.w - 0.1) / 4;   // four panelled cupboard doors with brass knobs
      for (let k = 0; k < 4; k++) { const x = -U.w / 2 + 0.05 + (k + 0.5) * dwid;
        wood(dwid - 0.012, dh, 0.022, F(x, dy, U.d / 2 - 0.011), [0.92, 0.92, 0.92]); wood(dwid - 0.11, dh - 0.12, 0.01, F(x, dy, U.d / 2 + 0.004), [0.66, 0.66, 0.66]);
        metal.add(new THREE.CylinderGeometry(0.013, 0.009, 0.026, 6).rotateX(Math.PI / 2), F(x + (k % 2 ? -1 : 1) * (dwid / 2 - 0.05), dy + 0.12, U.d / 2 + 0.018), { color: COL.brass }); }
      strip(U.w - 0.12, F(0, U.h - 0.034, U.d / 2 - 0.035));
      dark(U.w - 0.08, 0.085, U.d - 0.06, F(0, 0.0425, -0.02));
      wood(U.w + 0.08, 0.05, U.d + 0.06, F(0, U.h + 0.025, 0.01)); wood(U.w + 0.14, 0.035, U.d + 0.1, F(0, U.h + 0.0675, 0.02), [0.85, 0.85, 0.85]);
      header(bi, c, F(0, U.h + 0.27, 0.05));
      list.forEach((p, k) => {
        placeItem(model(p), F(SLOTS_X[k], U.boards[3], 0.02), 0.5, 0.55);                       // the eye-level row
        tag(p, F(SLOTS_X[k], U.boards[3] - 0.045, U.d / 2 + TAG_OFF).multiply(M4(0, 0, 0, 0, -0.15)));
        placeItem(model(p), F(SLOTS_X[k], U.boards[2], 0.02), 0.5, 0.4);                        // a second one below
      });
    } else {
      const C = L.COUNTER, models = list.map(model);
      for (const [si, sx] of [[0, -1], [1, 1]]) {   // local +z faces the room
        const F = (x, y, z) => BM.clone().multiply(M4(sx * C.x + x, y, z)), here = models.slice(si * 2, si * 2 + 2);
        wood(C.w, C.h - 0.06, C.d - 0.06, F(0, (C.h - 0.06) / 2 + 0.04, 0)); dark(C.w - 0.06, 0.08, C.d - 0.1, F(0, 0.04, -0.01));   // the body ends 2 cm inside the top slab (its top face used to sit exactly on the slab's: the walnut and the white top fought under the glass case)
        for (const x of [-C.w * 0.24, C.w * 0.24]) wood(C.w * 0.4, C.h * 0.58, 0.012, F(x, C.h * 0.5, (C.d - 0.06) / 2 + 0.006), [0.72, 0.72, 0.72]);
        inner.add(new THREE.BoxGeometry(C.w + 0.06, 0.04, C.d + 0.04), F(0, C.h - 0.02, 0), { uv: WHITE, color: [0.9, 0.89, 0.86], light });
        const vitrine = here.length && here.every((m) => m.size.y <= 0.5), VH = 0.52, VW = C.w - 0.08, VD = C.d - 0.06;
        if (vitrine) {   // a glass case with brass edges and a light inside
          for (const [g, M] of [[new THREE.PlaneGeometry(VW, VH), F(0, C.h + VH / 2, VD / 2)], [new THREE.PlaneGeometry(VW, VH), F(0, C.h + VH / 2, -VD / 2)], [new THREE.PlaneGeometry(VD, VH), F(-VW / 2, C.h + VH / 2, 0).multiply(M4(0, 0, 0, Math.PI / 2))],
            [new THREE.PlaneGeometry(VD, VH), F(VW / 2, C.h + VH / 2, 0).multiply(M4(0, 0, 0, Math.PI / 2))], [new THREE.PlaneGeometry(VW, VD).rotateX(-Math.PI / 2), F(0, C.h + VH, 0)]]) glass.add(g, M);
          for (const y of [C.h + 0.006, C.h + VH]) for (const z of [-VD / 2, VD / 2]) metal.add(new THREE.BoxGeometry(VW + 0.012, 0.012, 0.012), F(0, y, z), { color: COL.brass });
          for (const y of [C.h + 0.006, C.h + VH]) for (const x of [-VW / 2, VW / 2]) metal.add(new THREE.BoxGeometry(0.012, 0.012, VD), F(x, y, 0), { color: COL.brass });
          for (const x of [-VW / 2, VW / 2]) for (const z of [-VD / 2, VD / 2]) metal.add(new THREE.BoxGeometry(0.012, VH, 0.012), F(x, C.h + VH / 2, z), { color: COL.brass });
          strip(VW - 0.06, F(0, C.h + VH - 0.012, VD / 2 - 0.03));
        }
        here.forEach((m, k) => { const x = k ? 0.45 : -0.45;
          placeItem(m, F(x, C.h, -0.02), vitrine ? 0.5 : 0.6, vitrine ? 0.46 : 1.35);
          tag(m.p, F(x, (C.h * 0.79 + C.h - 0.04) / 2, (C.d - 0.06) / 2 + TAG_OFF).multiply(M4(0, 0, 0, 0, -0.1))); });   // on the cabinet front between the doors and the top slab's lip
      }
      header(bi, c, BM.clone().multiply(M4(0, 2.72, 0.25)));
    }
  });

  // ---------- meshes ----------
  let atlasCanvas = ctx.doc ? paintAtlas(ctx.doc, { ...labels, headers: Array.from({ length: 6 }, (_, k) => labels.headers[k] || ''), tags: Array.from({ length: 20 }, (_, k) => labels.tags[k] || null) }) : null;
  const size = atlasSize(ctx);
  if (atlasCanvas && size < AT) {   // lite: draw it down to a quarter of the memory
    const c2 = ctx.doc.createElement('canvas'); c2.width = c2.height = size; const x2 = c2.getContext('2d'); x2.imageSmoothingQuality = 'high'; x2.drawImage(atlasCanvas, 0, 0, size, size);
    atlasCanvas.width = 1; atlasCanvas = c2; }
  const atlas = S.canvasTex(atlasCanvas);
  const innerMat = new THREE.MeshBasicMaterial({ map: atlas, vertexColors: true, toneMapped: false, name: 'lodge_inside_' + row.id });
  const group = new THREE.Group(); group.name = 'SHOP_' + row.id;
  const meshes = [];
  const mesh = (bag, mat, name) => { if (!bag.count) return null; const m = new THREE.Mesh(bag.build(), mat); m.name = name; m.matrixAutoUpdate = false; group.add(m); meshes.push(m); return m; };
  mesh(brick, S.brick, 'SHOP_brick'); mesh(lime, S.lime, 'SHOP_stone'); mesh(roof, S.roof, 'SHOP_roof'); mesh(inner, innerMat, 'SHOP_inside');
  const itemsMesh = mesh(items, S.items, 'SHOP_items'), metalMesh = mesh(metal, S.metal, 'SHOP_metal'); const glassMesh = mesh(glass, S.glass, 'SHOP_glass'); if (glassMesh) glassMesh.renderOrder = 2;
  const photosMesh = ph.P.length ? photoMesh(ph, PH, ctx, row) : null;
  if (photosMesh) { group.add(photosMesh); meshes.push(photosMesh); }
  const shadow = shadowMesh(row, ctx); if (shadow) { group.add(shadow); meshes.push(shadow); }

  // ---------- picking: a ray from the camera to the boxes of the items (only from inside the lodge) ----------
  const inv = world.clone().invert(), _lp = new THREE.Vector3(), _hit = new THREE.Vector3();
  const inside = (camPos) => { _lp.copy(camPos).applyMatrix4(inv); return Math.abs(_lp.x) < I && Math.abs(_lp.z) < I && _lp.y < L.CEIL; };
  const pick = (ray, camPos) => {
    if (!inside(camPos)) return null; let best = null, bd = 6;
    for (const it of picks) { const h = ray.intersectBox(it.box, _hit); if (!h) continue; const d = h.distanceTo(ray.origin); if (d < bd) { bd = d; best = it; } }
    return best && { product: best.product, box: best.box, distance: bd };
  };
  let tris = 0; for (const m of meshes) tris += m.geometry.attributes.position.count / 3;
  return { group, row, decals, items: picks, meshes, pick, inside, itemsMesh, metalMesh, photosMesh, atlas, stats: { drawCalls: meshes.length, triangles: Math.round(tris), items: picks.length, shown: new Set(picks.map((x) => x.product.id)).size, atlas: size } };
}

// ---------- the product photos: one mesh, each photo turned on the GPU toward the camera (within PHOTO_TURN of its shelf's front) ----------
export const PHOTO_TURN = 0.85;   // radians, about 50 degrees: enough to read the item from every stand point, never into the shelf behind
function photoMesh(ph, PH, ctx, row) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(ph.P, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(ph.U, 2));
  g.setAttribute('aOff', new THREE.Float32BufferAttribute(ph.O, 2)); g.setAttribute('aFront', new THREE.Float32BufferAttribute(ph.F, 2));
  g.setAttribute('aBb', new THREE.Float32BufferAttribute(ph.B, 1)); g.computeBoundingSphere();
  let map = null;
  if (ctx.doc && PH.url) { map = new THREE.TextureLoader().load(PH.url); map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = ctx.anisotropy || 1; }
  const mat = new THREE.MeshBasicMaterial({ map, color: 0xf3ede4, transparent: true, alphaTest: 0.04, side: THREE.DoubleSide, toneMapped: false, name: 'lodge_photos_' + row.id,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });   // pulled a hair toward the camera, so the soft shadows and the photos win against the shelf under them at any depth precision
  mat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 aOff;\nattribute vec2 aFront;\nattribute float aBb;')
      .replace('#include <begin_vertex>', `vec3 transformed = vec3( position );
if ( aBb > 0.5 ) {
  vec2 toC = cameraPosition.xz - position.xz; float len = length( toC ); vec2 d = len > 1e-4 ? toC / len : aFront;
  float a = clamp( atan( aFront.x * d.y - aFront.y * d.x, dot( aFront, d ) ), -${PHOTO_TURN.toFixed(3)}, ${PHOTO_TURN.toFixed(3)} );
  float c = cos( a ), s = sin( a ); vec2 f = vec2( aFront.x * c - aFront.y * s, aFront.x * s + aFront.y * c );
  transformed += vec3( f.y, 0.0, -f.x ) * aOff.x + vec3( 0.0, aOff.y, 0.0 );
}`);
  };
  mat.customProgramCacheKey = () => 'lodge_photos';
  const m = new THREE.Mesh(g, mat); m.name = 'SHOP_photos'; m.matrixAutoUpdate = false; m.frustumCulled = false; m.renderOrder = 1;
  return m;
}


// the lodge's shadow on the ground: the sun's outline of walls and roof (same sun as the garden bake), soft edged, stopping at the garden wall
const SUN = [0.8365, 0.2241, -0.5];   // direction the light travels (data/showroom.json sun), Blender
function shadowMesh(row, ctx) {
  const L = LODGE, sx = SUN[0] / -SUN[2], sy = SUN[1] / -SUN[2], e = L.W / 2 + L.OVER, w = L.W / 2;
  const pts = [];
  for (const [lx, lz, h] of [[-w, -w, 0], [w, -w, 0], [w, w, 0], [-w, w, 0], [-e, -e, L.EAVE], [e, -e, L.EAVE], [e, e, L.EAVE], [-e, e, L.EAVE], [0, 0, L.EAVE + L.ROOF + 0.3]]) {
    const b = toBlender(row, lx, lz); pts.push([b[0] + h * sx, b[1] + h * sy]); }
  const hull = convexHull(pts), xs = hull.map((p) => p[0]), ys = hull.map((p) => p[1]);
  const x0 = Math.min(...xs) - 1, x1 = Math.max(...xs) + 1, y0 = Math.min(...ys) - 1, y1 = Math.min(Math.max(...ys) + 1, row.shadowStopY ?? Infinity);
  if (!(x1 > x0 && y1 > y0)) return null;
  let alpha = null;
  if (ctx.doc) {
    const ppm = 8, cw = Math.ceil((x1 - x0) * ppm), ch = Math.ceil((y1 - y0) * ppm), c = ctx.doc.createElement('canvas'); c.width = cw; c.height = ch;
    const x = c.getContext('2d'); x.fillStyle = '#000'; x.fillRect(0, 0, cw, ch); x.fillStyle = '#fff'; x.beginPath();
    hull.forEach(([px, py], k) => { const u = (px - x0) * ppm, v = (y1 - py) * ppm; if (k) x.lineTo(u, v); else x.moveTo(u, v); }); x.closePath(); x.fill();
    blurAlpha(x, cw, ch, 3);
    alpha = new THREE.CanvasTexture(c);
  }
  const m = new THREE.Mesh(new THREE.PlaneGeometry(x1 - x0, y1 - y0).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: 0x000000, alphaMap: alpha, transparent: true, opacity: alpha ? 0.42 : 0, depthWrite: false, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }));
  m.position.set((x0 + x1) / 2, 0.04, -(y0 + y1) / 2); m.name = 'SHOP_shadow'; m.renderOrder = 1; m.updateMatrix(); m.matrixAutoUpdate = false;
  return m;
}
function blurAlpha(x, w, h, r) {   // two box-blur passes on the red channel (alphaMap reads green; all three are written)
  const im = x.getImageData(0, 0, w, h), d = im.data, a = new Float32Array(w * h), b = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) a[i] = d[4 * i];
  for (let pass = 0; pass < 2; pass++) {
    for (let y = 0; y < h; y++) for (let xx = 0; xx < w; xx++) { let s = 0, n = 0; for (let k = -r; k <= r; k++) { const q = xx + k; if (q >= 0 && q < w) { s += a[y * w + q]; n++; } } b[y * w + xx] = s / n; }
    for (let y = 0; y < h; y++) for (let xx = 0; xx < w; xx++) { let s = 0, n = 0; for (let k = -r; k <= r; k++) { const q = y + k; if (q >= 0 && q < h) { s += b[q * w + xx]; n++; } } a[y * w + xx] = s / n; }
  }
  for (let i = 0; i < w * h; i++) { d[4 * i] = d[4 * i + 1] = d[4 * i + 2] = a[i]; d[4 * i + 3] = 255; }
  x.putImageData(im, 0, 0);
}
/** Pure: convex hull (monotone chain) of [x, y] points. */
export function convexHull(pts) {
  const p = [...pts].sort((a, b) => a[0] - b[0] || a[1] - b[1]), cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo = [], up = [];
  for (const q of p) { while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop(); lo.push(q); }
  for (const q of p.reverse()) { while (up.length >= 2 && cr(up[up.length - 2], up[up.length - 1], q) <= 0) up.pop(); up.push(q); }
  return lo.slice(0, -1).concat(up.slice(0, -1));
}

/** The gold ring shown under the item the mouse is over (one for all lodges). */
export function makeHalo(ctx = {}) {
  const S = shared(ctx), m = new THREE.Mesh(new THREE.RingGeometry(0.86, 1, 40).rotateX(-Math.PI / 2), S.halo);
  m.visible = false; m.renderOrder = 6; m.name = 'SHOP_halo';
  m.showAt = (box) => { if (!box) { m.visible = false; return; } const c = box.getCenter(new THREE.Vector3()), s = box.getSize(new THREE.Vector3());
    m.position.set(c.x, box.min.y + 0.035, c.z); m.scale.setScalar(Math.max(0.09, Math.max(s.x, s.z) / 2 + 0.02)); m.visible = true; };
  return m;
}
