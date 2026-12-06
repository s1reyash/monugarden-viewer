// CRUZ companion upright (issue: real displays replace placeholders). Pure numbers and outlines, no three.js, no DOM,
// so tests and the asset tools read the same shape as the viewer. Units: inches. Source: the shop drawing
// (72 x 14 x 8 base, 28" die to the top of the cross, 8" thick, 22.06" tablet stepped up 2.82", 16.97" shoulders,
// 9" tapered vases 5" across the top) and the to-scale front rendering (11.625 px per inch) for the curves and the cross.
export const IN = 0.0254;   // metres per inch
export const CRUZ = {
  base: { w: 72, d: 14, h: 8, margin: 2 },             // PTPM base: polished top and 2" polished margin, rock pitch below
  die: { w: 56, d: 8, side: 18.06, shoulder: 20.65, tablet: 22.06, step: 2.82, crown: 1.2, top: 28 },
  cross: { shaft: 1.72, span: 5.25, armTop: 26.24, armBot: 24.86, bottom: 20.75 },   // outer edge of the cut cross
  vase: { top: 5, bottom: 4, d: 4, h: 9, x: 32.1 },     // centre 32.1" from the middle, centred front to back
};
const smooth = (t) => { t = Math.min(1, Math.max(0, t)); return t * t * (3 - 2 * t); };
// Top edge of the die (no cross) at x, measured from the die centre. Even in x.
export function dieTop(x, D = CRUZ.die) {
  const a = Math.abs(x), half = D.w / 2, tab = D.tablet / 2, sh = half - tab;   // sh = 16.97
  if (a > half + 1e-9) return NaN;
  if (a > tab) return D.side + (D.shoulder - D.side) * smooth((half - a) / (sh * 0.913));   // rises over 15.5", flat for the last 1.5"
  return D.shoulder + D.step + D.crown * smooth((tab - a) / (tab * 0.9));
}
// Front outline of the die as a closed counter-clockwise polygon [[x, y], ...] (x from the centre, y up from the base top).
// The cross is cut from the same stone and stands above the tablet crown.
export function dieOutline(stepIn = 0.25, D = CRUZ.die, C = CRUZ.cross) {
  const half = D.w / 2, tab = D.tablet / 2, cs = C.shaft / 2, ca = C.span / 2;
  const pts = [[-half, 0], [half, 0]];
  const run = (x0, x1) => { const n = Math.max(1, Math.ceil(Math.abs(x1 - x0) / stepIn)); for (let i = 0; i <= n; i++) { const x = x0 + (x1 - x0) * i / n; pts.push([x, dieTop(x, D)]); } };
  // right side up, along the top from right to left
  run(half, tab + 1e-9);
  pts.push([tab, D.shoulder + D.step]);
  const tb = (x) => D.shoulder + D.step + D.crown * smooth((tab - Math.abs(x)) / (tab * 0.9));
  { const n = Math.ceil((tab - ca) / stepIn); for (let i = 1; i <= n; i++) { const x = tab - (tab - ca) * i / n; pts.push([x, tb(x)]); } }
  pts.push([ca, C.armBot], [ca, C.armTop], [cs, C.armTop], [cs, D.top], [-cs, D.top], [-cs, C.armTop], [-ca, C.armTop], [-ca, C.armBot]);
  { const n = Math.ceil((tab - ca) / stepIn); for (let i = 0; i < n; i++) { const x = -ca - (tab - ca) * i / n; pts.push([x, tb(x)]); } }
  pts.push([-tab, D.shoulder + D.step], [-tab, D.shoulder]);
  run(-tab - 1e-9, -half);
  // drop repeats
  const out = [];
  for (const p of pts) { const q = out[out.length - 1]; if (!q || Math.hypot(p[0] - q[0], p[1] - q[1]) > 1e-6) out.push(p); }
  if (Math.hypot(out[0][0] - out[out.length - 1][0], out[0][1] - out[out.length - 1][1]) < 1e-6) out.pop();
  return out;
}
export function area(poly) { let s = 0; for (let i = 0; i < poly.length; i++) { const [x0, y0] = poly[i], [x1, y1] = poly[(i + 1) % poly.length]; s += x0 * y1 - x1 * y0; } return s / 2; }
// Shrink a simple polygon by d (inside), with mitred corners clamped to 3 d. Used so a bevelled extrusion keeps the drawn outline.
export function inset(poly, d) {
  const n = poly.length, ccw = area(poly) > 0, out = [];
  for (let i = 0; i < n; i++) {
    const p = poly[(i - 1 + n) % n], c = poly[i], q = poly[(i + 1) % n];
    const e1 = norm([c[0] - p[0], c[1] - p[1]]), e2 = norm([q[0] - c[0], q[1] - c[1]]);
    const n1 = ccw ? [-e1[1], e1[0]] : [e1[1], -e1[0]], n2 = ccw ? [-e2[1], e2[0]] : [e2[1], -e2[0]];   // inward normals
    const m = norm([n1[0] + n2[0], n1[1] + n2[1]]), cosh = Math.max(m[0] * n1[0] + m[1] * n1[1], 1 / 3);
    out.push([c[0] + m[0] * d / cosh, c[1] + m[1] * d / cosh]);
  }
  return out;
}
function norm(v) { const l = Math.hypot(v[0], v[1]) || 1; return [v[0] / l, v[1] / l]; }
// Overall size in metres: [width, depth, height] (base width, base depth, base + die to the top of the cross)
export function sizeM() { return [CRUZ.base.w * IN, CRUZ.base.d * IN, (CRUZ.base.h + CRUZ.die.top) * IN]; }
