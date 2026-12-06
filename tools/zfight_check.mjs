// Finds surfaces that z-fight in the walk-in shops (viewer/shops3d.js): two triangles that face the same way, lie in (almost) the same
// plane and overlap. Used by tests/shops3d.test.mjs and runnable alone:  node viewer/tools/zfight_check.mjs [minGapMm]
// Gap rule: opaque-on-opaque must be 0 (exact overlap = flicker) or more than MIN_GAP apart; labels and decals must stand at least DECAL_GAP off the surface.
import { readFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { join } from 'node:path';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const V = (...p) => join(ROOT, 'viewer', ...p);
const threeURL = pathToFileURL(V('vendor', 'three', 'three.module.js')).href;
const S3 = await import('data:text/javascript,' + encodeURIComponent(readFileSync(V('shops3d.js'), 'utf8').replace(/from 'three'/g, `from '${threeURL}'`)));
const THREE = await import(threeURL);
const { publicCatalog } = await import(pathToFileURL(join(ROOT, 'api/_lib/shop/catalog.mjs')).href);
const { publicAccessories } = await import(pathToFileURL(join(ROOT, 'api/_lib/shop/accessories.mjs')).href);
const DATA = JSON.parse(readFileSync(V('data', 'showroom.json'), 'utf8'));

export const MIN_GAP = 0.0015;   // m: two same-facing surfaces closer than this (and not exactly merged) are a flicker risk at 6 m
const AREA_MIN = 2e-6;           // m2 overlap that counts

function tris(mesh) {
  const g = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry, p = g.attributes.position, out = [];
  for (let i = 0; i + 2 < p.count; i += 3) {
    const a = new THREE.Vector3().fromBufferAttribute(p, i), b = new THREE.Vector3().fromBufferAttribute(p, i + 1), c = new THREE.Vector3().fromBufferAttribute(p, i + 2);
    const n = new THREE.Vector3().crossVectors(b.clone().sub(a), c.clone().sub(a)); const area2 = n.length(); if (area2 < 1e-9) continue; n.divideScalar(area2);
    const at = (attr, k) => (attr ? Array.from({ length: attr.itemSize }, (_, j) => attr.array[(i + k) * attr.itemSize + j]) : null), col = g.attributes.color, uv = g.attributes.uv;
    out.push({ a, b, c, n, d: n.dot(a), mesh: mesh.name, area: area2 / 2, col: col && [0, 1, 2].map((k) => at(col, k)), uv: uv && [0, 1, 2].map((k) => at(uv, k)) });
  }
  return out;
}
function clipArea(t1, t2, n) {   // overlap area of two coplanar-ish triangles projected along n (Sutherland-Hodgman)
  const ax = Math.abs(n.x) > Math.abs(n.y) && Math.abs(n.x) > Math.abs(n.z) ? 0 : Math.abs(n.y) > Math.abs(n.z) ? 1 : 2;
  const pr = (v) => (ax === 0 ? [v.y, v.z] : ax === 1 ? [v.x, v.z] : [v.x, v.y]);
  let poly = [pr(t1.a), pr(t1.b), pr(t1.c)]; const clip = [pr(t2.a), pr(t2.b), pr(t2.c)];
  const sa = (q) => (q[0][0] - q[2][0]) * (q[1][1] - q[2][1]) - (q[1][0] - q[2][0]) * (q[0][1] - q[2][1]);
  const sgn = sa(clip) > 0 ? 1 : -1;
  for (let i = 0; i < 3 && poly.length; i++) {
    const A = clip[i], B = clip[(i + 1) % 3], inside = (P) => sgn * ((B[0] - A[0]) * (P[1] - A[1]) - (B[1] - A[1]) * (P[0] - A[0])) >= 0, next = [];
    for (let j = 0; j < poly.length; j++) {
      const P = poly[j], Q = poly[(j + 1) % poly.length], ip = inside(P), iq = inside(Q);
      const hit = () => { const d1 = (B[0] - A[0]) * (P[1] - A[1]) - (B[1] - A[1]) * (P[0] - A[0]), d2 = (B[0] - A[0]) * (Q[1] - A[1]) - (B[1] - A[1]) * (Q[0] - A[0]), t = d1 / (d1 - d2); return [P[0] + t * (Q[0] - P[0]), P[1] + t * (Q[1] - P[1])]; };
      if (ip) { next.push(P); if (!iq) next.push(hit()); } else if (iq) next.push(hit());
    }
    poly = next;
  }
  let s = 0; for (let i = 0; i < poly.length; i++) { const P = poly[i], Q = poly[(i + 1) % poly.length]; s += P[0] * Q[1] - Q[0] * P[1]; }
  const area = Math.abs(s) / 2; if (!poly.length) return { area: 0 };
  const cx = poly.reduce((u, P) => u + P[0], 0) / poly.length, cy = poly.reduce((u, P) => u + P[1], 0) / poly.length;   // vertex mean: inside a convex polygon
  const pt = new THREE.Vector3(); if (ax === 0) pt.set((n.dot(t1.a) - n.y * cx - n.z * cy) / n.x, cx, cy); else if (ax === 1) pt.set(cx, (n.dot(t1.a) - n.x * cx - n.z * cy) / n.y, cy); else pt.set(cx, cy, (n.dot(t1.a) - n.x * cx - n.y * cy) / n.z);
  return { area, point: pt };
}
// the value of a per-vertex attribute (colour or uv) of triangle t at point p (barycentric)
function sampleAttr(t, key, p) {
  if (!t[key]) return null; const v0 = t.b.clone().sub(t.a), v1 = t.c.clone().sub(t.a), v2 = p.clone().sub(t.a), d00 = v0.dot(v0), d01 = v0.dot(v1), d11 = v1.dot(v1), d20 = v2.dot(v0), d21 = v2.dot(v1), den = d00 * d11 - d01 * d01;
  const v = (d11 * d20 - d01 * d21) / den, w = (d00 * d21 - d01 * d20) / den, u = 1 - v - w; return t[key][0].map((_, j) => u * t[key][0][j] + v * t[key][1][j] + w * t[key][2][j]);
}
function looksSame(p, q, pt) {   // same mesh (so same material) and the same colour and picture position here: a fight would not show
  if (p.mesh !== q.mesh) return false;
  const near = (x, y, e) => !x || !y || x.every((v, j) => Math.abs(v - y[j]) < e);
  return near(sampleAttr(p, 'col', pt), sampleAttr(q, 'col', pt), 0.01) && near(sampleAttr(p, 'uv', pt), sampleAttr(q, 'uv', pt), 0.002);
}

// ---- visibility: a fight only matters when somebody can see it. Brute BVH over every opaque triangle, any-hit segment test. ----
function bvh(T) {
  const lo = T.map((t) => [Math.min(t.a.x, t.b.x, t.c.x), Math.min(t.a.y, t.b.y, t.c.y), Math.min(t.a.z, t.b.z, t.c.z)]), hi = T.map((t) => [Math.max(t.a.x, t.b.x, t.c.x), Math.max(t.a.y, t.b.y, t.c.y), Math.max(t.a.z, t.b.z, t.c.z)]);
  const build = (ids) => {
    const mn = [1e9, 1e9, 1e9], mx = [-1e9, -1e9, -1e9]; for (const i of ids) for (let k = 0; k < 3; k++) { mn[k] = Math.min(mn[k], lo[i][k]); mx[k] = Math.max(mx[k], hi[i][k]); }
    if (ids.length <= 6) return { mn, mx, ids };
    const k = mx[0] - mn[0] > mx[1] - mn[1] && mx[0] - mn[0] > mx[2] - mn[2] ? 0 : mx[1] - mn[1] > mx[2] - mn[2] ? 1 : 2;
    ids.sort((p, q) => lo[p][k] + hi[p][k] - lo[q][k] - hi[q][k]); const h = ids.length >> 1;
    return { mn, mx, l: build(ids.slice(0, h)), r: build(ids.slice(h)) };
  };
  return { root: build(T.map((_, i) => i)), T };
}
const _e1 = new THREE.Vector3(), _e2 = new THREE.Vector3(), _h = new THREE.Vector3(), _s = new THREE.Vector3(), _q = new THREE.Vector3();
function segHitsBox(o, d, len, mn, mx) { let t0 = 0, t1 = len; for (let k = 0; k < 3; k++) { const ok = k === 0 ? o.x : k === 1 ? o.y : o.z, dk = k === 0 ? d.x : k === 1 ? d.y : d.z;
  if (Math.abs(dk) < 1e-12) { if (ok < mn[k] || ok > mx[k]) return false; } else { let a = (mn[k] - ok) / dk, b = (mx[k] - ok) / dk; if (a > b) [a, b] = [b, a]; t0 = Math.max(t0, a); t1 = Math.min(t1, b); if (t0 > t1) return false; } } return true; }
function blocked(B, o, to, minT) {   // any opaque triangle between o and to (t > minT)?
  const d = to.clone().sub(o), len = d.length(); d.divideScalar(len);
  const rec = (n) => { if (!segHitsBox(o, d, len, n.mn, n.mx)) return false;
    if (n.ids) { for (const i of n.ids) { const t = B.T[i]; _e1.subVectors(t.b, t.a); _e2.subVectors(t.c, t.a); _h.crossVectors(d, _e2); const det = _e1.dot(_h); if (Math.abs(det) < 1e-12) continue;
      _s.subVectors(o, t.a); const u = _s.dot(_h) / det; if (u < 0 || u > 1) continue; _q.crossVectors(_s, _e1); const v = d.dot(_q) / det; if (v < 0 || u + v > 1) continue; const tt = _e2.dot(_q) / det; if (tt > minT && tt < len) return true; } return false; }
    return rec(n.l) || rec(n.r); };
  return rec(B.root);
}
/** Eye positions a visitor can have: the room's floor grid at eye height and a lower one, the door and the apron (lodge world frame). */
export function eyes(row) {
  const t = S3.lodgeYaw(row), M = new THREE.Matrix4().compose(new THREE.Vector3(row.center[0], 0, -row.center[1]), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), t), new THREE.Vector3(1, 1, 1)), out = [];
  for (const x of [-2.2, -1.1, 0, 1.1, 2.2]) for (const z of [-2.2, -1, 0.2, 1.4, 2.2]) for (const y of [S3.LODGE.EYE_IN, 1.1]) out.push(new THREE.Vector3(x, y, z).applyMatrix4(M));
  for (const z of [3.2, 4.5, 6]) out.push(new THREE.Vector3(0, 1.75, z).applyMatrix4(M));
  return out;
}

function lodgeLocal(lodge, pt) { const inv = lodge.group.userData.inv ?? (lodge.group.userData.inv = (() => { const r = lodge.row, t = S3.lodgeYaw(r); return new THREE.Matrix4().compose(new THREE.Vector3(r.center[0], 0, -r.center[1]), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), t), new THREE.Vector3(1, 1, 1)).invert(); })()); return pt.clone().applyMatrix4(inv).toArray().map((v) => +v.toFixed(3)); }

/** Same-facing, overlapping, (almost) coplanar triangle pairs of one lodge. gap = distance between the two planes (m); 0 = exactly coplanar. */
export function findFights(lodge, { maxGap = MIN_GAP, row = null } = {}) {
  const opaque = lodge.meshes.filter((m) => m.name !== 'SHOP_photos' && m.name !== 'SHOP_shadow' && m.name !== 'SHOP_glass'), all = opaque.flatMap(tris);
  const B = row ? bvh(all) : null, E = row ? eyes(row) : null;
  const buckets = new Map();
  for (const t of all) { const k = [t.n.x, t.n.y, t.n.z].map((v) => Math.round(v * 100)).join(','); (buckets.get(k) ?? buckets.set(k, []).get(k)).push(t); }
  const found = new Map();
  for (const list of buckets.values()) {
    list.sort((p, q) => p.d - q.d);
    for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length && list[j].d - list[i].d <= maxGap; j++) {
      const p = list[i], q = list[j]; if (p.n.dot(q.n) < 0.9995) continue;
      const { area, point } = clipArea(p, q, p.n); if (area < AREA_MIN) continue;
      if (B && (looksSame(p, q, point) || !visible(B, E, p, q, point))) continue;
      const gap = Math.abs(p.d - q.d), key = `${p.mesh}|${q.mesh}|n${p.n.toArray().map((v) => v.toFixed(1))}|d${Math.round(p.d * 1000)}|${Math.round(q.d * 1000)}`;
      const f = found.get(key) ?? { meshes: [p.mesh, q.mesh], gap, normal: p.n.toArray(), at: p.a.toArray().map((v) => +v.toFixed(3)), local: point && lodgeLocal(lodge, point), tri: process.env.ZF_DEBUG ? [p, q].map((t) => [t.a, t.b, t.c].map((v) => lodgeLocal(lodge, v))) : null, area: 0, count: 0 };
      f.area += area; f.count++; found.set(key, f);
    }
  }
  return [...found.values()].sort((x, y) => y.area - x.area);
}

function visible(B, E, p, q, c) {   // is the overlap's centre seen by any eye in front of both faces, 1 cm off the face, with nothing in the way?
  const o = c.clone().addScaledVector(p.n, 0.01);
  for (const e of E) { if (p.n.dot(e.clone().sub(c)) <= 0.02) continue; if (!blocked(B, o, e, 0.002)) return true; }
  return false;
}
export const DECAL_GAP = 0.005;   // m: a label card or soft shadow quad must stand at least this far off any surface (3 mm used to be enough for a 24-bit depth buffer at 3 m, not at 8 m)
/** Label cards and the soft shadows under the photos: any vertex or centre closer than DECAL_GAP to a surface it is not part of. */
export function findGrazingDecals(lodge, { gap = DECAL_GAP } = {}) {
  const opaque = lodge.meshes.filter((m) => m.name !== 'SHOP_photos' && m.name !== 'SHOP_shadow' && m.name !== 'SHOP_glass');
  const T = []; for (const m of opaque) { const a = m.geometry.attributes.position; for (let i = 0; i + 2 < a.count; i += 3) {
    const own = m.name === 'SHOP_inside' && lodge.decals.some((d) => i >= d.from && i < d.to); if (own) continue;
    const t = new THREE.Triangle().setFromAttributeAndIndices(a, i, i + 1, i + 2); T.push({ t, n: t.getNormal(new THREE.Vector3()), box: new THREE.Box3().setFromPoints([t.a, t.b, t.c]).expandByScalar(gap) }); } }
  const pts = [];
  const inside = lodge.meshes.find((m) => m.name === 'SHOP_inside')?.geometry.attributes.position;
  for (const d of lodge.decals) { const c = new THREE.Vector3(), n = new THREE.Triangle().setFromAttributeAndIndices(inside, d.from, d.from + 1, d.from + 2).getNormal(new THREE.Vector3()); for (let i = d.from; i < d.to; i++) { const v = new THREE.Vector3().fromBufferAttribute(inside, i); pts.push({ kind: 'label', v, n }); c.add(v); } pts.push({ kind: 'label', v: c.divideScalar(d.to - d.from), n }); }
  const ph = lodge.meshes.find((m) => m.name === 'SHOP_photos')?.geometry; if (ph) { const P = ph.attributes.position, Bb = ph.attributes.aBb; for (let i = 0; i < P.count; i++) if (Bb.getX(i) < 0.5) pts.push({ kind: 'photo shadow', v: new THREE.Vector3().fromBufferAttribute(P, i), n: new THREE.Vector3(0, 1, 0) }); }
  const out = new Map(), cp = new THREE.Vector3();
  for (const { kind, v, n } of pts) for (const { t, box, n: tn } of T) { if (!box.containsPoint(v) || Math.abs(tn.dot(n)) < 0.5) continue;   // only surfaces it lies along: an edge touching a wall at a right angle is no fight
     t.closestPointToPoint(v, cp); const d = cp.distanceTo(v); if (d >= gap) continue;
    const key = `${kind}|${Math.round(v.x * 100)},${Math.round(v.y * 100)},${Math.round(v.z * 100)}`; if (!out.has(key) || out.get(key).dist > d) out.set(key, { kind, dist: d, local: lodgeLocal(lodge, v) }); }
  return [...out.values()].sort((a, b) => a.dist - b.dist);
}

export function buildAll() {
  S3.resetShared();
  const CATS = { shop: publicCatalog('preview'), acc: publicAccessories('preview') };
  const PH = JSON.parse(readFileSync(V('data', 'shop_photos.json'), 'utf8')).stores;   // the real lodge: product photos on the shelves
  return ['shop', 'acc'].map((store) => ({ store, lodge: S3.buildLodge(DATA.shops.find((r) => r.store === store), CATS[store], { photos: { ...PH[store], url: PH[store].file } }) }));
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const maxGap = (Number(process.argv[2]) || MIN_GAP * 1000) / 1000; let bad = 0;
  for (const { store, lodge } of buildAll()) {
    const f = findFights(lodge, { maxGap, row: DATA.shops.find((r) => r.store === store) }); bad += f.length;
    console.log(`${store}: ${f.length} fighting surface groups`);
    const g = findGrazingDecals(lodge); bad += g.length; console.log(`${store}: ${g.length} label / shadow points closer than ${DECAL_GAP * 1000} mm to a surface`);
    for (const x of g.slice(0, 12)) console.log(`  ${x.kind} ${(x.dist * 1000).toFixed(2)} mm  local ${x.local}`);
    for (const x of f.slice(0, 30)) console.log(`  gap ${(x.gap * 1000).toFixed(2)} mm  ${x.meshes.join(' / ')}  area ${x.area.toFixed(4)} m2  x${x.count}  ${x.tri ? JSON.stringify(x.tri) : ''}  normal ${x.normal.map((v) => v.toFixed(2))}  local ${x.local}`);
  }
  process.exit(bad ? 1 : 0);
}
