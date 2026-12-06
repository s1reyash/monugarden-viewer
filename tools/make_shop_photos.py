# Builds the product photos for the two shop lodges (viewer/shops3d.js) from The Monument Store's own product photos.
#
#   python3 viewer/tools/make_shop_photos.py /path/to/the-monument-store
#
# Reads each photo from that checkout's public/images folder (the same pictures themonumentstore.com shows), cuts the
# plain backdrop away, and packs one picture per store: viewer/assets/shop/<store>.webp (2048 x 2304: 20 product cells
# of 409 x 512, then a strip with the soft contact shadow). Writes viewer/data/shop_photos.json with each item's place in
# the picture and its shelf size, which shops3d.js reads. tests/shops3d.test.mjs checks every catalog item has a photo.
#
# To add a product: add its catalog entry (api/_lib/shop/catalog.mjs or accessories.mjs), add a line below with its TMS
# photo and its real height (h) or width (w) in metres, run this, and commit the two outputs.
import json, os, sys
import numpy as np
from PIL import Image, ImageDraw, ImageFilter
from scipy import ndimage

HERE = os.path.dirname(os.path.abspath(__file__))
VIEWER = os.path.dirname(HERE)

# store -> [(catalog id, TMS photo under public/images, size)]   size: {"h": m} or {"w": m}; "stand": shown on a little easel;
# "ellipse": [cx, cy, rx, ry] (parts of the photo) keeps only that oval (a ceramic photo shot lying on a stone);
# "holes": also clears backdrop that shows through the middle of the item (a wreath, a wire stand).
# Sizes are display sizes: about life size, small pieces (medallions, ceramic photos) a little larger so they read on the shelf.
STORES = {
    "shop": [
        ("sunflower-mix-cemetery-saddle", "flowers/flowers-sd2222.jpg", {"w": 0.55}),
        ("sunflower-saddle-and-bouquet", "flowers/flowers-1sd2222-1md2223.webp", {"h": 0.6}),
        ("wildflower-mix-bouquet", "flowers/flowers-md2320.jpg", {"h": 0.55}),
        ("poinsettia-pinecone-wreath", "flowers/flowers-1wr2806-1ac2880.webp", {"h": 0.6, "holes": 1}),
        ("herringbone-cross-medallion", "medallions/herringbone-cross.webp", {"h": 0.2, "stand": 1}),
        ("praying-hands-medallion", "medallions/praying-hands-left.webp", {"h": 0.2, "stand": 1}),
        ("faith-of-our-fathers-medallion", "medallions/faith-of-our-fathers.webp", {"h": 0.2, "stand": 1}),
        ("mothers-love-medallion", "medallions/mothers-gaze.webp", {"h": 0.2, "stand": 1}),
        ("ceramic-photo-oval-ov101", "porcelains-unlimited/oval.png", {"h": 0.24, "stand": 1, "ellipse": [0.462, 0.483, 0.448, 0.478]}),
        ("ceramic-photo-round-ro131", "porcelains-unlimited/round.png", {"h": 0.22, "stand": 1, "ellipse": [0.488, 0.466, 0.471, 0.46]}),
        ("ceramic-photo-heart-he200", "porcelains-unlimited/heart.png", {"h": 0.2, "stand": 1}),
        ("ceramic-photo-rectangle-re120", "porcelains-unlimited/rectangle.png", {"h": 0.26, "stand": 1}),
        ("metal-upright-memorial-vase-classic", "metal/metal-upright-memorial-vase-classic.jpg", {"h": 0.3}),
        ("metal-upright-memorial-vase-regal-cross", "metal/metal-upright-memorial-vase-regal-cross.jpg", {"h": 0.3}),
        ("metal-lawn-flush-ground-vase-crown-ground", "metal/metal-lawn-flush-ground-vase-crown-ground.jpg", {"h": 0.36}),
        ("metal-memorial-light-latin-cross", "metal/metal-memorial-light-latin-cross.jpg", {"h": 0.42}),
        ("metal-eternity-urn-pearl", "metal/metal-eternity-urn-pearl.jpg", {"h": 0.28}),
        ("metal-aria-urn-tree-of-life", "metal/metal-aria-urn-tree-of-life.jpg", {"h": 0.3}),
        ("metal-cloisonne-urn-floral-blue", "metal/metal-cloisonne-urn-floral-blue.jpg", {"h": 0.28}),
        ("metal-legacy-urn-legacy-200", "metal/metal-legacy-urn-legacy-200.jpg", {"h": 0.27}),
    ],
    "acc": [
        ("metal-wall-mount-vase-tribute", "metal/metal-wall-mount-vase-tribute.jpg", {"h": 0.36}),
        ("metal-wall-mount-vase-small-patriot", "metal/metal-wall-mount-vase-small-patriot.jpg", {"h": 0.36}),
        ("metal-wall-mount-vase-monarch", "metal/metal-wall-mount-vase-monarch.jpg", {"h": 0.36}),
        ("metal-upright-memorial-vase-gem", "metal/metal-upright-memorial-vase-gem.jpg", {"h": 0.34}),
        ("metal-memorial-light-dome", "metal/metal-memorial-light-dome.jpg", {"h": 0.4}),
        ("metal-memorial-light-greek-cross", "metal/metal-memorial-light-greek-cross.jpg", {"h": 0.42}),
        ("metal-memorial-light-orthodox-cross", "metal/metal-memorial-light-orthodox-cross.jpg", {"h": 0.42}),
        ("metal-memorial-light-star-of-david", "metal/metal-memorial-light-star-of-david.jpg", {"h": 0.42}),
        ("metal-keepsake-red-heart", "metal/metal-keepsake-red-heart.jpg", {"h": 0.18}),
        ("metal-keepsake-rose-stems", "metal/metal-keepsake-rose-stems.jpg", {"w": 0.36, "stand": 1}),
        ("metal-keepsake-urn-pendant-oval", "metal/metal-keepsake-urn-pendant-oval.jpg", {"h": 0.24}),
        ("metal-keepsake-heart-stands", "metal/metal-keepsake-heart-stands.jpg", {"h": 0.16, "holes": 1}),
        ("metal-star-flag-holder", "metal/metal-star-flag-holder.jpg", {"h": 0.5}),
        ("metal-emblem-antiqued-brass", "metal/metal-emblem-antiqued-brass.jpg", {"w": 0.32, "stand": 1}),
        ("metal-cremation-core-hole-cover-with-vase-mount", "metal/metal-cremation-core-hole-cover-with-vase-mount.jpg", {"h": 0.4}),
        ("metal-lawn-flush-ground-vase-classic-ground", "metal/metal-lawn-flush-ground-vase-classic-ground.jpg", {"h": 0.36}),
        ("metal-sundance-urn-cherry-blossom", "metal/metal-sundance-urn-cherry-blossom.jpg", {"h": 0.28}),
        ("metal-glenwood-urn-blue-marble", "metal/metal-glenwood-urn-blue-marble.jpg", {"h": 0.28}),
        ("metal-elite-urn-onyx", "metal/metal-elite-urn-onyx.jpg", {"h": 0.28}),
        ("metal-companion-life-canvas-left", "metal/metal-companion-life-canvas-left.jpg", {"h": 0.26}),
    ],
}
FILES = {"shop": "giftshop.webp", "acc": "accessories.webp"}
AW, CW, CH, COLS = 2048, 409, 512, 5
STRIP = 256                 # the shadow strip under the 4 rows of cells
AH = 4 * CH + STRIP
PAD = 6


def ellipse_clip(im, e):
    rgba = im.convert("RGBA"); w, h = rgba.size
    m = Image.new("L", (w * 4, h * 4), 0)
    cx, cy, rx, ry = e[0] * w * 4, e[1] * h * 4, e[2] * w * 4, e[3] * h * 4
    ImageDraw.Draw(m).ellipse((cx - rx, cy - ry, cx + rx, cy + ry), fill=255)
    rgba.putalpha(m.resize((w, h), Image.LANCZOS))
    return rgba


def cutout(im, holes=False):
    """RGBA with the plain backdrop (white, light grey or black, whatever runs round the edge) made clear, cropped tight."""
    if im.mode in ("RGBA", "LA") and np.asarray(im.convert("RGBA"))[..., 3].min() < 250:
        rgba = im.convert("RGBA")
    else:
        rgb = np.asarray(im.convert("RGB")).astype(np.int16)
        edge = np.concatenate([rgb[0], rgb[-1], rgb[:, 0], rgb[:, -1]])
        bg = np.median(edge, axis=0)
        near = np.abs(rgb - bg).max(axis=2) <= 22
        lab, _ = ndimage.label(near)
        border = set(np.unique(np.concatenate([lab[0], lab[-1], lab[:, 0], lab[:, -1]]))) - {0}
        back = np.isin(lab, list(border))
        if holes:   # backdrop showing through the middle of the item (a wreath, a wire stand): big enclosed backdrop patches go too
            areas = ndimage.sum(np.ones(near.shape), lab, range(1, lab.max() + 1))
            back |= np.isin(lab, [i + 1 for i, a in enumerate(areas) if a > 0.002 * near.size])
        back = ndimage.binary_opening(back, iterations=1)
        a = (~back).astype(np.float32)
        a = ndimage.gaussian_filter(a, 0.8)                        # soft, not jagged, edge
        a = np.clip((a - 0.15) / 0.7, 0, 1)
        rgba = Image.fromarray(np.dstack([rgb.astype(np.uint8), (a * 255).astype(np.uint8)]), "RGBA")
    # drop crumbs: bits of backdrop or catalogue page left over, under 3% of the biggest piece
    al = np.asarray(rgba)[..., 3]
    lab, n = ndimage.label(al > 128)
    if n > 1:
        areas = ndimage.sum(np.ones_like(al), lab, range(1, n + 1))
        keep = np.isin(lab, [i + 1 for i, a in enumerate(areas) if a >= 0.03 * areas.max()])
        keep = ndimage.binary_dilation(keep, iterations=3)
        arr = np.asarray(rgba).copy(); arr[..., 3] = np.where(keep, arr[..., 3], 0); rgba = Image.fromarray(arr, "RGBA")
    bbox = rgba.getchannel("A").point(lambda v: 255 if v > 24 else 0).getbbox()
    return rgba.crop(bbox) if bbox else rgba


def shadow_blob():
    s = Image.new("L", (STRIP, STRIP), 0)
    ImageDraw.Draw(s).ellipse((40, 70, STRIP - 40, STRIP - 70), fill=255)
    s = s.filter(ImageFilter.GaussianBlur(26))
    out = Image.new("RGBA", (STRIP, STRIP), (24, 16, 10, 0))
    out.putalpha(s.point(lambda v: int(v * 0.62)))
    return out


def build(tms, store, rows):
    atlas = Image.new("RGBA", (AW, AH), (255, 255, 255, 0))
    items = {}
    for k, (pid, rel, size) in enumerate(rows):
        src = os.path.join(tms, "public", "images", rel)
        im = Image.open(src)
        im = cutout(ellipse_clip(im, size["ellipse"]) if "ellipse" in size else im, holes=bool(size.get("holes")))
        w, h = im.size
        f = min((CW - 2 * PAD) / w, (CH - 2 * PAD) / h)
        im = im.resize((max(1, round(w * f)), max(1, round(h * f))), Image.LANCZOS)
        c, r = k % COLS, k // COLS
        x0 = c * CW + (CW - im.width) // 2
        y0 = r * CH + (CH - im.height)  - PAD           # sits on the cell floor
        atlas.alpha_composite(im, (x0, y0))
        aspect = im.width / im.height
        hm = size["h"] if "h" in size else size["w"] / aspect
        items[pid] = {
            "uv": [round(x0 / AW, 5), round(1 - (y0 + im.height) / AH, 5), round((x0 + im.width) / AW, 5), round(1 - y0 / AH, 5)],
            "h": round(hm, 3), "w": round(hm * aspect, 3), "stand": bool(size.get("stand")), "tms": "/images/" + rel,
        }
    atlas.alpha_composite(shadow_blob(), (0, 4 * CH))
    out = os.path.join(VIEWER, "assets", "shop", FILES[store])
    os.makedirs(os.path.dirname(out), exist_ok=True)
    # colour that shows through the clear parts at the soft edges: spread the photo colours out, so no white fringe
    a = np.asarray(atlas).copy()
    rgb = a[..., :3].astype(np.float32); al = a[..., 3:4].astype(np.float32) / 255
    blur = lambda x: ndimage.uniform_filter(x, size=(9, 9, 1))
    num, den = blur(rgb * al), blur(al)
    fill = np.where(den > 1e-3, num / np.maximum(den, 1e-3), 128)
    a[..., :3] = np.where(al > 0.98, rgb, fill).astype(np.uint8)
    Image.fromarray(a, "RGBA").save(out, "WEBP", quality=86, method=6, exact=True)
    return {"file": "assets/shop/" + FILES[store], "size": [AW, AH], "shadow": [0, round(1 - AH / AH, 5), round(STRIP / AW, 5), round(1 - 4 * CH / AH, 5)], "items": items}


def main():
    if len(sys.argv) != 2:
        sys.exit("usage: make_shop_photos.py /path/to/the-monument-store")
    tms = sys.argv[1]
    data = {"source": "The Monument Store public/images (the photos on themonumentstore.com)", "stores": {}}
    for store, rows in STORES.items():
        assert len(rows) <= 20, store
        data["stores"][store] = build(tms, store, rows)
        print(store, "->", data["stores"][store]["file"], os.path.getsize(os.path.join(VIEWER, data["stores"][store]["file"])) // 1024, "KB")
    with open(os.path.join(VIEWER, "data", "shop_photos.json"), "w") as f:
        json.dump(data, f, indent=1)
        f.write("\n")


if __name__ == "__main__":
    main()
