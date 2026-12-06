#!/usr/bin/env python3
"""Ground patch under a real upright display (tools/display_ground.json lists the pieces; the viewer's builds.js draws the patch over the tile's ground bake).

    cd viewer
    node tools/piece_solids.mjs > /tmp/piece_solids.json
    python3 tools/make_display_ground.py angel_wing_scan assets/tiles/W2/ground.webp /tmp/piece_solids.json assets/displays/horseshoe
    # prints {"ground": [xMin, xMax, yMin, yMax], ...}: put that in the piece's `build.ground` in data/showroom.json

The tile ground bake (175.5 px per metre) still holds the placeholder scan this piece replaces: a flat near-black footprint (the scan's
own 8,8,8) and its long shadow cast by the baked sun. This cuts a piece of the bake on the same pixel grid, paints the old footprint
(and, on the lit side, the old shadow) out with gravel taken from a shifted spot of the same bake, then lays the new stone's shadow
(same sun, same shadow/lit ratios as the bake) and a little contact shade at its base. Shadow already in the bake (a tree or wall) is left alone.
The config per piece (display_ground.json): tile extents, patch box, the old scan's height, the gravel circle, `oldShadow` ("full": the whole shadow of the old scan is painted out, "end": only the shadow of its far end, where the rest
falls in shade that something else casts) and `litFrac` (a pixel brighter than that fraction of the lit gravel is lit).
"""
import json
import math
import sys

import numpy as np
from PIL import Image, ImageDraw

IN = 0.0254
SUN = np.array([0.8365, 0.2241, -0.5])           # showroom.json sun.directionBlender (same sun as the bake)
RATIO_GRAVEL = np.array([0.113, 0.138, 0.181])   # shadow / lit, measured in the E1 bake (linear)
RATIO_LAWN = np.array([0.151, 0.170, 0.263])


def lin(a): a = a / 255.0; return np.where(a <= 0.04045, a / 12.92, ((a + 0.055) / 1.055) ** 2.4)
def srgb(a): a = np.clip(a, 0, 1); return np.where(a <= 0.0031308, a * 12.92, 1.055 * a ** (1 / 2.4) - 0.055) * 255.0


def gauss(img, sig):
    if sig <= 0: return img
    r = int(3 * sig + 1); k = np.exp(-0.5 * (np.arange(-r, r + 1) / sig) ** 2); k /= k.sum()
    out = img
    for ax in (0, 1):
        p = np.pad(out, [(r, r) if a == ax else (0, 0) for a in (0, 1)], mode="edge")
        out = sum(k[i] * np.take(p, np.arange(i, i + out.shape[ax]), axis=ax) for i in range(2 * r + 1))
    return out


def dilate(m, n):
    return gauss(m.astype(float), n / 2.0) > 0.04


def hull_sweep(points, vec):
    """Convex hull of a convex polygon's corners and the same corners moved by vec (the area swept = a shadow of a prism)."""
    pts = [tuple(p) for p in points] + [(p[0] + vec[0], p[1] + vec[1]) for p in points]
    pts = sorted(set(pts))
    def cross(o, a, b): return (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])
    lo, up = [], []
    for p in pts:
        while len(lo) >= 2 and cross(lo[-2], lo[-1], p) <= 0: lo.pop()
        lo.append(p)
    for p in reversed(pts):
        while len(up) >= 2 and cross(up[-2], up[-1], p) <= 0: up.pop()
        up.append(p)
    return lo[:-1] + up[:-1]


def to_world(P, pos, rot):
    """stone local inches (x right, y up, z to the front) -> Blender metres (x east, y north, z up); group.rotation.y = rot (builds.js)."""
    c, s = math.cos(rot), math.sin(rot)
    return (pos[0] + (P[0] * c + P[2] * s) * IN, pos[1] + (P[0] * s - P[2] * c) * IN, P[1] * IN)


def main(pid, ground_path, solids_path, out_dir):
    cfg = json.load(open(sys.argv[0].rsplit("/", 1)[0] + "/display_ground.json"))[pid]
    row = next(r for r in json.load(open("data/showroom.json"))["displays"] if r["id"] == pid)
    pos, rot = (row["position"][0], row["position"][1]), math.radians(row.get("rotZdeg", 0))
    solids = json.load(open(solids_path))[pid]
    GX0, GX1, GY0, GY1 = cfg["tile"]
    BOX = cfg["box"]; CX, CY, R = cfg["circle"]
    g = Image.open(ground_path).convert("RGB"); W, H = g.size
    sx, sy = W / (GX1 - GX0), H / (GY1 - GY0)
    px0, px1 = int(round((BOX[0] - GX0) * sx)), int(round((BOX[1] - GX0) * sx))
    py0, py1 = int(round((GY1 - BOX[3]) * sy)), int(round((GY1 - BOX[2]) * sy))
    full = np.asarray(g).astype(np.float64)
    wx = lambda c: GX0 + (c + 0.5) / sx
    wy = lambda r: GY1 - (r + 0.5) / sy
    cols, rows = np.arange(px0, px1), np.arange(py0, py1)
    X, Y = np.meshgrid(wx(cols), wy(rows))
    patch = full[py0:py1, px0:px1].copy()
    rad = np.hypot(X - CX, Y - CY); gravel = rad < R - 0.03

    # ---- the old scan's footprint: the flat neutral near-black (8,8,8) within 1.3 m of the position, grown 6 px ----
    neutral = (patch.max(2) - patch.min(2) <= 1.5) & (patch.mean(2) < 12.5) & (np.hypot(X - pos[0], Y - pos[1]) < 1.3)
    foot = dilate(neutral, 18)
    ys, xs = np.nonzero(foot)
    fx, fy = X[ys, xs], Y[ys, xs]
    # oriented rectangle of the footprint (long axis from its covariance) for the shadow sweep
    pts = np.stack([fx - fx.mean(), fy - fy.mean()]); w_, v_ = np.linalg.eigh(np.cov(pts)); a1, a2 = v_[:, 1], v_[:, 0]
    pr1, pr2 = a1 @ pts, a2 @ pts
    rect = [(fx.mean() + a1[0] * u + a2[0] * v, fy.mean() + a1[1] * u + a2[1] * v) for u, v in ((pr1.min(), pr2.min()), (pr1.max(), pr2.min()), (pr1.max(), pr2.max()), (pr1.min(), pr2.max()))]
    # ---- the old shadow: the footprint swept along the sun by the old height (+15%), 12 cm wider ----
    t = -1.0 / SUN[2]
    src_pts = rect
    if cfg.get("oldShadow") == "end":   # only the shadow of the short end that faces away from the sun (the rest falls on ground shaded by something else)
        down = (a1[0] * SUN[0] + a1[1] * SUN[1]) > 0
        src_pts = [rect[1], rect[2]] if down else [rect[0], rect[3]]
    sweep = hull_sweep(src_pts, (SUN[0] * cfg["oldHeight"] * 1.15 * t, SUN[1] * cfg["oldHeight"] * 1.15 * t))
    zone_img = Image.new("L", (px1 - px0, py1 - py0), 0)
    ImageDraw.Draw(zone_img).polygon([((x - GX0) * sx - px0, (GY1 - y) * sy - py0) for x, y in sweep], fill=255)
    zone = dilate(np.asarray(zone_img) > 0, 20)
    lum = gauss(patch.mean(2), 2.0)
    litlevel = np.percentile(lum[gravel & ~dilate(zone, 10) & ~foot], 95)
    dark = zone & gravel & (lum < cfg.get("darkFrac", 0.6) * litlevel)
    mask = foot | dark
    mask = gauss(mask.astype(float), 2.0) > 0.08

    # ---- fill: flat lighting by class (lit or shaded: the colour of the clean gravel of that class), the gravel grain
    #      (high frequencies) from a clean block of the same bake, tiled; the lit/dark edge of the old shadow is the mask's own edge ----
    LP = lin(patch)
    md = dilate(mask, 8)
    base_low = np.stack([gauss(LP[..., k], 6.0) for k in range(3)], -1)
    detail = LP / np.maximum(base_low, 1e-4)                        # grain: pixel over its own surroundings
    bl = gauss(patch.mean(2), 3.0); p95 = np.percentile(bl[gravel & ~md], 95)
    is_lit = bl > cfg.get("litFrac", 0.6) * p95
    ref = ~md                                                         # clean pixels: their class (lit / shaded) is known
    from scipy.ndimage import distance_transform_edt
    _, (ir, ic) = distance_transform_edt(~ref, return_indices=True)   # each masked pixel takes the class of the nearest clean pixel:
    lit_here = is_lit[ir, ic]                                           # the old shadow (lit ground on both sides) comes out lit, the footprint
    fill = np.zeros_like(LP)                                            # takes the light of its surroundings, shade that was only shade stays shade
    S_ = 96
    for cls in (True, False):
        w = (gravel & ref & (is_lit == cls)).astype(float)
        med = np.median(LP[w > 0], axis=0) if (w > 0).sum() > 200 else np.median(LP[gravel & ref], axis=0)
        low_c = np.stack([gauss(LP[..., k] * w, 22.0) / np.maximum(gauss(w, 22.0), 1e-6) for k in range(3)], -1)
        low_c = np.where(gauss(w, 22.0)[..., None] > 0.03, low_c, med)
        # grain: the clean block of this class with the most gravel in it
        okb = gravel & ref & (is_lit == cls) & ~dilate(mask | (zone & ~gravel), 24)
        best = None
        for r0 in range(0, mask.shape[0] - S_, 16):
            for c0 in range(0, mask.shape[1] - S_, 16):
                if okb[r0:r0 + S_, c0:c0 + S_].all():
                    best = (r0, c0); break
            if best: break
        if best is None: best = next(((r0, c0) for r0 in range(0, mask.shape[0] - S_, 16) for c0 in range(0, mask.shape[1] - S_, 16)
                                      if (gravel & ref)[r0:r0 + S_, c0:c0 + S_].all()), None)
        assert best, "no clean gravel block for the grain: widen the box or the circle"
        blk = detail[best[0]:best[0] + S_, best[1]:best[1] + S_]
        blk = blk / blk.mean((0, 1))                                    # grain has mean 1: the level comes from low_c
        tile = np.concatenate([np.concatenate([blk, blk[:, ::-1]], 1), np.concatenate([blk[::-1], blk[::-1, ::-1]], 1)], 0)   # mirrored: no seam
        gr = np.tile(tile, (mask.shape[0] // tile.shape[0] + 1, mask.shape[1] // tile.shape[1] + 1, 1))[:mask.shape[0], :mask.shape[1]]
        fill = np.where((lit_here == cls)[..., None], low_c * gr, fill)
    soft = gauss(mask.astype(float), 1.5)
    clean_lin = LP * (1 - soft[..., None]) + fill * soft[..., None]
    clean = srgb(clean_lin)

    # ---- the new stone's shadow, 3x supersampled, only where the bake is lit there (a tree or wall shadow stays as it was) ----
    S = 3
    sh = Image.new("L", ((px1 - px0) * S, (py1 - py0) * S), 0); dr = ImageDraw.Draw(sh)
    for poly in solids:
        pw = [to_world(p, pos, rot) for p in poly]
        dr.polygon([(((bx + SUN[0] * bz * t) - GX0) * sx * S - px0 * S, (GY1 - (by + SUN[1] * bz * t)) * sy * S - py0 * S) for bx, by, bz in pw], fill=255)
    sh = gauss(np.asarray(sh.resize((px1 - px0, py1 - py0), Image.BOX)).astype(float) / 255.0, 1.6)
    cl = gauss(clean.mean(2), 5.0)
    gl = np.percentile(cl[gravel & (~mask)], 90)
    litness = np.clip((cl - 0.35 * gl) / (0.75 * gl - 0.35 * gl), 0, 1) if cfg.get("shadowOnLitOnly", True) else np.ones_like(cl)
    # contact shade: a few cm round the base footprint (oriented rectangle)
    B = (row["build"]["base"]["w"], row["build"]["base"]["d"]); c_, s_ = math.cos(rot), math.sin(rot)
    lx = ((X - pos[0]) * c_ + (Y - pos[1]) * s_); lz = ((X - pos[0]) * s_ - (Y - pos[1]) * c_)   # inverse of to_world on the ground plane
    dx = np.maximum(np.abs(lx) - B[0] / 2 * IN, 0); dz = np.maximum(np.abs(-lz) - B[1] / 2 * IN, 0)
    ao = 1 - 0.45 * np.exp(-np.hypot(dx, dz) / 0.035)
    ratio = np.where(gravel[..., None], RATIO_GRAVEL, RATIO_LAWN)
    k_sh = (sh * litness)[..., None]
    L = clean_lin * (1 - k_sh * (1 - ratio)) * ao[..., None]
    outimg = srgb(L).round().clip(0, 255).astype(np.uint8)
    h, w = outimg.shape[:2]; F = 14.0
    e = np.minimum.reduce([np.arange(h)[:, None] + 0.5 + 0 * np.arange(w)[None, :], (h - 0.5 - np.arange(h))[:, None] + 0 * np.arange(w)[None, :],
                           np.arange(w)[None, :] + 0.5 + 0 * np.arange(h)[:, None], (w - 0.5 - np.arange(w))[None, :] + 0 * np.arange(h)[:, None]])
    a = (np.clip(e / F, 0, 1) * 255).round().astype(np.uint8)
    reach = (mask & (e < F + 2)).any() or ((sh * litness > 0.01) & (e < F + 2)).any()
    Image.fromarray(np.dstack([outimg, a]), "RGBA").save(out_dir + "/ground.webp", quality=88, method=6)
    bounds = [GX0 + px0 / sx, GX0 + px1 / sx, GY1 - py1 / sy, GY1 - py0 / sy]
    print(json.dumps({"ground": [round(v, 5) for v in bounds], "px": [px1 - px0, py1 - py0], "masked": int(mask.sum()), "footprintPx": int(foot.sum()), "reachesFadedEdge": bool(reach)}))


if __name__ == "__main__":
    main(*sys.argv[1:5])
