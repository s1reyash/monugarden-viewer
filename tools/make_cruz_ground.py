#!/usr/bin/env python3
"""Ground patch under the CRUZ display (South Court, where the MERCER placeholder stood).

    node -e "import('./cruz.js').then(m => console.log(JSON.stringify(m.dieOutline(0.25))))" > /tmp/cruz_outline.json   # from viewer/
    python3 tools/make_cruz_ground.py assets/tiles/E1/ground.webp /tmp/cruz_outline.json assets/displays/cruz

The E1 ground bake still holds the old stone: a black footprint (0.8 x 2.2 m) and its long shadow east across the gravel
circle and the lawn. This cuts a piece of that bake on the same pixel grid (175.5 px per metre), paints the old footprint and
shadow out with gravel / lawn taken from unshadowed parts of the same bake (mirrored across the circle, or shifted north), then
darkens it where the new stone's shadow falls (same sun as the bake, same shadow-to-lit ratios measured in the bake) and adds a
little contact shade at the base. Writes ground.webp and prints the patch bounds (Blender metres) for showroom.json.
"""
import json
import sys

import numpy as np
from PIL import Image, ImageDraw

# ---- the E1 ground bake (assets/tiles/E1/tile.json) ----
GX0, GX1, GY0, GY1 = 0.0, 17.5, -30.0, -14.45
# ---- patch box (Blender metres, snapped to the bake's pixel grid below); its east edge is the foot of the wall (x 16.145) ----
BOX = (12.55, 16.14, -25.98, -22.86)
# ---- old stone (tools/walkmask_displays.json mercer bbox) and the gravel circle it stands in ----
OLD = (12.799, 13.603, -25.602, -23.399)
CX, CY, R = 13.25, -24.50, 1.89
# ---- new stone placement (showroom.json mercer row) and the bake's sun (showroom.json sun.directionBlender) ----
POS = (13.2, -24.5)
SUN = np.array([0.8365, 0.2241, -0.5])
IN = 0.0254
# shadow / lit ratios measured in this bake (linear), gravel and lawn
RATIO_GRAVEL = np.array([0.113, 0.138, 0.181])
RATIO_LAWN = np.array([0.151, 0.170, 0.263])


def lin(a): a = a / 255.0; return np.where(a <= 0.04045, a / 12.92, ((a + 0.055) / 1.055) ** 2.4)
def srgb(a): a = np.clip(a, 0, 1); return np.where(a <= 0.0031308, a * 12.92, 1.055 * a ** (1 / 2.4) - 0.055) * 255.0


def gauss(img, sig):
    """Separable gaussian blur of a 2-D float array (edge-clamped)."""
    if sig <= 0: return img
    r = int(3 * sig + 1); k = np.exp(-0.5 * (np.arange(-r, r + 1) / sig) ** 2); k /= k.sum()
    out = img
    for ax in (0, 1):
        p = np.pad(out, [(r, r) if a == ax else (0, 0) for a in (0, 1)], mode="edge")
        out = sum(k[i] * np.take(p, np.arange(i, i + out.shape[ax]), axis=ax) for i in range(2 * r + 1))
    return out


def solids(outline):
    """New stone as lists of 3-D polygons (Blender metres, z up): base box, die (front/back caps and side quads), vases."""
    def world(lx, ly, lz):   # stone local inches (x right, y up, z toward the front) -> Blender; front faces west (rotZ -90)
        return (POS[0] - lz * IN, POS[1] - lx * IN, ly * IN)
    def box(x0, x1, y0, y1, z0, z1, top_scale=1.0):
        cx, cz = (x0 + x1) / 2, (z0 + z1) / 2
        b = [(x, y0, z) for x in (x0, x1) for z in (z0, z1)]
        t = [(cx + (x - cx) * top_scale, y1, cz + (z - cz) * top_scale) for x in (x0, x1) for z in (z0, z1)]
        P = b + t
        faces = [(0, 1, 3, 2), (4, 5, 7, 6), (0, 1, 5, 4), (2, 3, 7, 6), (0, 2, 6, 4), (1, 3, 7, 5)]
        return [[world(*P[i]) for i in f] for f in faces]
    polys = box(-36, 36, 0, 8, -7, 7)
    front = [world(x, 8 + y, 4) for x, y in outline]
    back = [world(x, 8 + y, -4) for x, y in outline]
    polys += [front, back]
    n = len(outline)
    polys += [[front[i], front[(i + 1) % n], back[(i + 1) % n], back[i]] for i in range(n)]
    for sx in (-1, 1):
        polys += box(sx * 32.1 - 2, sx * 32.1 + 2, 8, 17, -2, 2, top_scale=1.25)
    return polys


def main(ground_path, outline_path, out):
    g = Image.open(ground_path).convert("RGB"); W, H = g.size
    sx, sy = W / (GX1 - GX0), H / (GY1 - GY0)
    px0, px1 = int(round((BOX[0] - GX0) * sx)), int(round((BOX[1] - GX0) * sx))
    py0, py1 = int(round((GY1 - BOX[3]) * sy)), int(round((GY1 - BOX[2]) * sy))   # row 0 = north
    full = np.asarray(g).astype(np.float64)
    # world coords of a pixel centre
    wx = lambda c: GX0 + (c + 0.5) / sx
    wy = lambda r: GY1 - (r + 0.5) / sy
    cols, rows = np.arange(px0, px1), np.arange(py0, py1)
    X, Y = np.meshgrid(wx(cols), wy(rows))
    patch = full[py0:py1, px0:px1].copy()
    rad = np.hypot(X - CX, Y - CY)
    gravel = rad < R - 0.03

    # ---- what to paint out: the old footprint (+ 4 cm) and everything dark east of it (its shadow) ----
    lum = gauss(patch.mean(2), 3.0)
    foot = (X > OLD[0] - 0.05) & (X < OLD[1] + 0.05) & (Y > OLD[2] - 0.05) & (Y < OLD[3] + 0.05)
    zone = (X > OLD[0] - 0.05) & (Y > OLD[2] - 0.12) & (Y < OLD[3] + 0.25)
    dark = zone & np.where(gravel, lum < 50, lum < 36)
    mask = foot | dark
    mask = gauss(mask.astype(float), 2.0) > 0.08                  # grow ~4 px over the soft shadow edge

    # ---- sources: footprint -> gravel 1.0 m west; shadowed gravel -> mirror across the circle (keeps its rim);
    #      shadowed lawn -> 1.5 m north ----
    def sample(xs, ys):
        c = np.clip(((xs - GX0) * sx - 0.5).round().astype(int), 0, W - 1)
        r = np.clip(((GY1 - ys) * sy - 0.5).round().astype(int), 0, H - 1)
        return full[r, c]
    inner = (X > OLD[0] - 0.14) & (X < OLD[1] + 0.14) & (Y > OLD[2] - 0.14) & (Y < OLD[3] + 0.14)
    src = np.where(inner[..., None], sample(X - 1.0, Y),
          np.where((rad < R + 0.06)[..., None], sample(2 * CX - X, Y), sample(X, Y + 1.5)))
    # match the low-frequency level of the copy to its surroundings (normalised blur of the difference on a ring outside the mask)
    ring = (~mask) & (gauss(mask.astype(float), 6.0) > 0.01)
    fill = src.copy()
    for k in range(3):
        d = (patch[..., k] - src[..., k]) * ring
        off = gauss(d, 18.0) / np.maximum(gauss(ring.astype(float), 18.0), 1e-3)
        fill[..., k] = src[..., k] + np.clip(off, -25, 25)
    soft = gauss(mask.astype(float), 1.5)
    clean = patch * (1 - soft[..., None]) + fill * soft[..., None]

    # ---- the new stone's shadow (polygons projected along the sun onto z = 0), 3x supersampled ----
    S = 3
    sh = Image.new("L", ((px1 - px0) * S, (py1 - py0) * S), 0); dr = ImageDraw.Draw(sh)
    t = -1.0 / SUN[2]
    for poly in solids(json.load(open(outline_path))):
        pts = []
        for (bx, by, bz) in poly:
            gx, gy = bx + SUN[0] * bz * t, by + SUN[1] * bz * t
            pts.append((((gx - GX0) * sx - px0) * S, ((GY1 - gy) * sy - py0) * S))
        dr.polygon(pts, fill=255)
    sh = np.asarray(sh.resize((px1 - px0, py1 - py0), Image.BOX)).astype(float) / 255.0
    sh = gauss(sh, 1.6)
    # contact shade: a few cm round the base footprint (base 72" x 14", long side north-south)
    bw, bd = 36 * IN, 7 * IN
    dx = np.maximum(np.abs(X - POS[0]) - bd, 0); dy = np.maximum(np.abs(Y - POS[1]) - bw, 0)
    ao = 1 - 0.45 * np.exp(-np.hypot(dx, dy) / 0.035)
    ratio = np.where(gravel[..., None], RATIO_GRAVEL, RATIO_LAWN)
    L = lin(clean) * (1 - sh[..., None] * (1 - ratio)) * ao[..., None]
    outimg = srgb(L).round().clip(0, 255).astype(np.uint8)
    # alpha: fades in over 14 px on the north, south and west edges (the content there is the bake itself, so the join can't
    # show); the east edge stays solid against the wall, where the old shadow ran right up to it
    h, w = outimg.shape[:2]; F = 14.0
    e = np.minimum.reduce([np.arange(h)[:, None] + 0.5 + 0 * np.arange(w)[None, :], (h - 0.5 - np.arange(h))[:, None] + 0 * np.arange(w)[None, :],
                           np.arange(w)[None, :] + 0.5 + 0 * np.arange(h)[:, None]])
    a = (np.clip(e / F, 0, 1) * 255).round().astype(np.uint8)
    assert not (mask & (e < F + 2)).any() and not ((sh > 0.01) & (e < F + 2)).any(), "the change reaches the faded edge"
    Image.fromarray(np.dstack([outimg, a]), "RGBA").save(out + "/ground.webp", quality=90, method=6)
    bounds = [GX0 + px0 / sx, GX0 + px1 / sx, GY1 - py1 / sy, GY1 - py0 / sy]
    print(json.dumps({"ground": [round(v, 5) for v in bounds], "px": [px1 - px0, py1 - py0], "masked": int(mask.sum())}))


if __name__ == "__main__":
    main(*sys.argv[1:4])
