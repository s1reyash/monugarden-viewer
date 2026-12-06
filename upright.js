// Pure numbers and outlines of the data-driven upright (no three.js, no DOM), so tests and the asset tools read the same shape as
// the viewer. The drawing itself is stone.js buildUpright. A `build` object with kind "upright" (data/showroom.json), sizes in inches, W x D x H:
//   { kind: 'upright', dir: 'assets/displays/<piece>/', granite: 'georgia_grey',
//     die:  { w, d, h, top: { shape: 'horseshoe', spring: 25 } | { shape: 'serpentine', end: 18, flat: 8 } | { shape: 'flat' } },
//     base: { w, d, h, finish: 'rockpitch' | 'ptpm', margin: 2 },       // rockpitch: all four sides pitched, sawn top; ptpm: polished top and margin, pitch below
//     foundation: { w, d, h },                                          // below ground: not drawn, checked against the base
//     vases: [{ shape: 'tapered' | 'round', x, bottom, top, h }],        // x from the middle (negative = left as you face the stone), sitting on the base
//     front: 'front.webp', back: 'back.webp',                            // optional etch pictures in `dir`: a string, or { file, mode: 'art' | 'render' }
//     dropNodes: ['T_W2_angel_wing_scan'], clear, ground }               // the scan node it replaces; clear/ground as for CRUZ (builds.js)
// granite swatches are 12 in squares (TMS samples): one repeat per 12 in of stone, never stretched
export const GRANITE_TILE_IN = 12;
const smooth01 = (t) => { t = Math.min(1, Math.max(0, t)); return t * t * (3 - 2 * t); };

/** Closed counter-clockwise front outline of a die [[x, y], ...], x from the middle, y up from the die's bottom. */
export function uprightOutline(die, stepIn = 0.25) {
  const { w, h } = die, half = w / 2, top = die.top?.shape || 'flat', pts = [];
  if (top === 'horseshoe') {   // a horseshoe arch: a round head of radius w / 2 whose sides curve in below the widest point, then straight legs
    const R = half, yc = h - R, th = (die.top.spring ?? 25) * Math.PI / 180, b = R * Math.cos(th), n = Math.max(24, Math.ceil(Math.PI * R * (1 + th / Math.PI) / stepIn));
    pts.push([-b, 0], [b, 0]);
    // three runs so the widest point (angle 0 and pi) and the crown are exact points of the outline
    const run = (a0, a1) => { const k = Math.max(2, Math.ceil(n * Math.abs(a1 - a0) / (Math.PI + 2 * th))); for (let i = 0; i <= k; i++) { const a = a0 + (a1 - a0) * i / k; pts.push([R * Math.cos(a), yc + R * Math.sin(a)]); } };
    run(-th, 0); run(0, Math.PI / 2); run(Math.PI / 2, Math.PI); run(Math.PI, Math.PI + th);
  } else if (top === 'serpentine') {   // ends rise over an S curve (smoothstep) to a flat crest `flat` wide
    const end = die.top.end ?? 0.65 * h, flatHalf = (die.top.flat ?? 8) / 2, n = Math.max(2, Math.ceil((half - flatHalf) / stepIn));
    const y = (x) => end + (h - end) * smooth01((half - Math.abs(x)) / (half - flatHalf));
    pts.push([-half, 0], [half, 0]);
    for (let i = 0; i <= n; i++) { const x = half - (half - flatHalf) * i / n; pts.push([x, y(x)]); }
    for (let i = 0; i <= n; i++) { const x = -flatHalf - (half - flatHalf) * i / n; pts.push([x, y(x)]); }
  } else pts.push([-half, 0], [half, 0], [half, h], [-half, h]);
  const out = []; for (const p of pts) { const q = out[out.length - 1]; if (!q || Math.hypot(p[0] - q[0], p[1] - q[1]) > 1e-6) out.push(p); }
  if (Math.hypot(out[0][0] - out[out.length - 1][0], out[0][1] - out[out.length - 1][1]) < 1e-6) out.pop();
  return out;
}

/** Problems with an upright spec (empty list = fine): the die stands on the base, the vases on the base clear of the die, the base on the foundation. */
export function uprightProblems(b) {
  const out = [], num = (v) => Number.isFinite(v) && v > 0;
  for (const [k, o, keys] of [['die', b.die, ['w', 'd', 'h']], ['base', b.base, ['w', 'd', 'h']], ['foundation', b.foundation, ['w', 'd', 'h']]]) {
    if (!o) { if (k !== 'foundation') out.push(`${k} missing`); continue; }
    for (const q of keys) if (!num(o[q])) out.push(`${k}.${q} must be a number above 0`);
  }
  if (out.length) return out;
  if (b.die.w > b.base.w || b.die.d > b.base.d) out.push('the die is wider or deeper than the base');
  if (b.foundation && (b.foundation.w < b.base.w || b.foundation.d < b.base.d)) out.push('the foundation is smaller than the base');
  if (!['horseshoe', 'serpentine', 'flat'].includes(b.die.top?.shape || 'flat')) out.push(`unknown die top ${b.die.top?.shape}`);
  if (!['rockpitch', 'ptpm'].includes(b.base.finish)) out.push('base.finish must be rockpitch or ptpm');
  (b.vases || []).forEach((v, i) => {
    const wTop = Math.max(v.top ?? v.w ?? 0, v.bottom ?? v.w ?? 0);
    if (!num(v.h) || !num(wTop)) out.push(`vase ${i}: size`);
    if (Math.abs(v.x) + wTop / 2 > b.base.w / 2) out.push(`vase ${i} hangs over the base end`);
    if (Math.abs(v.x) - wTop / 2 < b.die.w / 2) out.push(`vase ${i} touches the die`);
    if (wTop > b.base.d) out.push(`vase ${i} is deeper than the base`);
  });
  return out;
}
/** Overall size in inches [w, d, h] above ground (the base's width and depth, base + die height; vases and the die stay inside). */
export function uprightSize(b) { return [b.base.w, b.base.d, b.base.h + b.die.h]; }

/** The face-picture setting of a spec side: { file, mode } or null. `front: 'front.webp'` means the etch mode ('art': light = etched, dark = polished). */
export function artOf(v) { if (!v) return null; const o = typeof v === 'string' ? { file: v } : v; return o.file ? { file: o.file, mode: o.mode === 'render' ? 'render' : 'art' } : null; }

/** Texture file names an upright needs (urls): the three swatches and the etch pictures. Granite swatches are shared: assets/granite/<name>/. */
export function uprightFiles(b) {
  const f = { g_polish: `assets/granite/${b.granite}/polish.webp`, g_frost: `assets/granite/${b.granite}/frost.webp`, g_rough: `assets/granite/${b.granite}/rough.webp` };
  const fr = artOf(b.front), bk = artOf(b.back); if (fr) f.front = b.dir + fr.file; if (bk) f.back = b.dir + bk.file;
  return f;
}

/** The solids of an upright as polygons in stone inches (x right, y up, z front) for the ground shadow tool: [[x, y, z], ...] each. */
export function uprightSolids(b) {
  const out = [], box = (x0, x1, y0, y1, z0, z1, ts = 1) => {
    const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, P = [], bt = [[x0, z0], [x1, z0], [x0, z1], [x1, z1]];
    for (const [x, z] of bt) P.push([x, y0, z]); for (const [x, z] of bt) P.push([cx + (x - cx) * ts, y1, cz + (z - cz) * ts]);
    for (const f of [[0, 1, 3, 2], [4, 5, 7, 6], [0, 1, 5, 4], [2, 3, 7, 6], [0, 2, 6, 4], [1, 3, 7, 5]]) out.push(f.map((i) => P[i]));
  };
  const B = b.base, D = b.die; box(-B.w / 2, B.w / 2, 0, B.h, -B.d / 2, B.d / 2);
  const o = uprightOutline(D), n = o.length;
  const f = o.map(([x, y]) => [x, B.h + y, D.d / 2]), k = o.map(([x, y]) => [x, B.h + y, -D.d / 2]);
  out.push(f, k); for (let i = 0; i < n; i++) out.push([f[i], f[(i + 1) % n], k[(i + 1) % n], k[i]]);
  for (const v of b.vases || []) { const t = v.top ?? v.w, bo = v.bottom ?? v.w, w = Math.max(t, bo); box(v.x - bo / 2, v.x + bo / 2, B.h, B.h + v.h, -bo / 2, bo / 2, t / bo); void w; }
  return out;
}
