#!/usr/bin/env python3
"""CRUZ display textures from Nick's to-scale front rendering (11.625 px per inch).

    node -e "import('./cruz.js').then(m => console.log(JSON.stringify(m.dieOutline(0.25))))" > /tmp/cruz_outline.json   # from viewer/
    python3 tools/make_cruz_assets.py RENDER_FRONT.png /tmp/cruz_outline.json assets/displays/cruz

Writes (all sRGB WebP):
  face.webp     1024 x 512  die front, 56" x 28" (u = x / 56 from the left edge, v = y / 28 up from the base top).
                Background and anything outside the drawn outline is polished black, so no white shows at the edge.
  rock.webp     1024 x 128  rock-pitch face of the base (the 6" under the 2" polished margin), 72" wide.
  flowers.webp   256 x 256  the two silk bouquets (left half, right half), alpha cut out of the white background.
The rendering is the only source: nothing is invented, only cropped, cleaned and resampled.
"""
import json
import sys
from collections import deque

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

S = 11.625            # rendering pixels per inch (56" die = 651 px)
CX, BY = 436.5, 336.0  # die centre x and base top y in the rendering
BLACK = (6, 6, 6)      # polished black in the art


def flood_bg(rgb, thr=235):
    """Near-white pixels connected to the image border = background."""
    lum = rgb.mean(2)
    h, w = lum.shape
    bg = np.zeros((h, w), bool)
    q = deque()
    for x in range(w):
        for y in (0, h - 1):
            if lum[y, x] > thr and not bg[y, x]:
                bg[y, x] = True; q.append((y, x))
    for y in range(h):
        for x in (0, w - 1):
            if lum[y, x] > thr and not bg[y, x]:
                bg[y, x] = True; q.append((y, x))
    while q:
        y, x = q.popleft()
        for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            yy, xx = y + dy, x + dx
            if 0 <= yy < h and 0 <= xx < w and not bg[yy, xx] and lum[yy, xx] > thr:
                bg[yy, xx] = True; q.append((yy, xx))
    return bg


def face(src, outline, out):
    W, H = 1024, 512
    x0, x1, y1 = CX - 28 * S, CX + 28 * S, BY
    y0 = y1 - 28 * S
    crop = src.crop((int(np.floor(x0)), int(np.floor(y0)), int(np.ceil(x1)), int(np.ceil(y1))))
    rgb = np.asarray(crop.convert("RGB")).astype(np.float32)
    bg = flood_bg(rgb)
    # one pixel of the anti-aliased silhouette edge also goes black (it would read as a pale rim on the stone)
    edge = np.asarray(Image.fromarray((bg * 255).astype(np.uint8)).filter(ImageFilter.MaxFilter(3))) > 0
    # silk flowers that overlap the die's outer edges in the rendering: coloured pixels within 8 px of either side
    sat = rgb.max(2) - rgb.min(2)
    side = np.zeros(bg.shape, bool); side[:, :8] = True; side[:, -8:] = True
    kill = edge | (side & (sat > 25))
    rgb[kill] = BLACK
    big = Image.fromarray(rgb.clip(0, 255).astype(np.uint8)).resize((W, H), Image.LANCZOS)
    big = big.filter(ImageFilter.UnsharpMask(radius=1.2, percent=60, threshold=2))
    # outside the drawn outline (geometry) = polished black; the 3 px band inside it keeps the art
    m = Image.new("L", (W, H), 0)
    ImageDraw.Draw(m).polygon([((x + 28) / 56 * W, (28 - y) / 28 * H) for x, y in outline], fill=255)
    a = np.asarray(big).astype(np.float32)
    inside = np.asarray(m) > 0
    a[~inside] = BLACK
    Image.fromarray(a.astype(np.uint8)).save(out + "/face.webp", quality=88, method=6)


def rock(src, out):
    x0, x1 = CX - 36 * S, CX + 36 * S
    c = src.crop((int(round(x0)), int(BY + 24), int(round(x1)), int(BY + 94))).convert("RGB")   # 6" of rock under the 2" margin
    c.resize((1024, 128), Image.LANCZOS).save(out + "/rock.webp", quality=84, method=6)


def flowers(src, out):
    tiles = []
    for (a, b) in ((14, 109), (764, 858)):
        c = src.crop((a, 128, b, 236)).convert("RGB")         # bouquet above the vase top (vase top at y 232)
        rgb = np.asarray(c).astype(np.float32)
        bg = flood_bg(rgb, 228)
        lum = rgb.mean(2)
        bg |= (lum < 30) & (np.arange(rgb.shape[0])[:, None] > rgb.shape[0] - 8)   # the vase rim
        al = (~bg).astype(np.uint8) * 255
        al = np.asarray(Image.fromarray(al).filter(ImageFilter.MinFilter(3)).filter(ImageFilter.GaussianBlur(0.6)))
        # pull white fringes toward the inner colour
        rgba = np.dstack([rgb, al.astype(np.float32)])
        t = Image.fromarray(rgba.clip(0, 255).astype(np.uint8), "RGBA").resize((128, 140), Image.LANCZOS)
        tiles.append(t)
    sheet = Image.new("RGBA", (256, 256), (40, 50, 30, 0))
    sheet.paste(tiles[0], (0, 256 - 140)); sheet.paste(tiles[1], (128, 256 - 140))
    sheet.save(out + "/flowers.webp", quality=86, method=6)


if __name__ == "__main__":
    src = Image.open(sys.argv[1])
    outline = json.load(open(sys.argv[2]))
    out = sys.argv[3]
    face(src, outline, out); rock(src, out); flowers(src, out)
