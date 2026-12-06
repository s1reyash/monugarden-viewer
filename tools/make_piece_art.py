"""Placeholder etch art for the showroom pieces (white = etched, black = polished). Replace with the real artwork: see docs/ADDING-A-PIECE.md."""
import sys, math
from PIL import Image, ImageDraw, ImageFont, ImageFilter
import os
FONT = os.environ.get('MODIFIED_ROMAN_TTF', 'MLCModifiedRomanSR-Regular.ttf')   # the Modified Roman font file
PXIN = 50  # pixels per inch

def chaikin(pts, n=3, closed=True):
    for _ in range(n):
        out = []
        m = len(pts)
        for i in range(m if closed else m - 1):
            p, q = pts[i], pts[(i + 1) % m]
            out += [(0.75 * p[0] + 0.25 * q[0], 0.75 * p[1] + 0.25 * q[1]), (0.25 * p[0] + 0.75 * q[0], 0.25 * p[1] + 0.75 * q[1])]
        pts = out
    return pts

def poly(d, pts, sx, sy, ox, oy, fill=255, smooth=3):
    P = chaikin(pts, smooth) if smooth else pts
    d.polygon([(ox + x * sx, oy + y * sy) for x, y in P], fill=fill)

# cowboy on a walking horse, facing right. Box 100 x 80 units, y down.
HORSE = [(10,24),(22,19),(40,19),(52,17),(58,15),(63,8),(68,3),(70,-3),(73,2),(76,1),(80,5),(86,14),(93,24),(94,29),(89,30),(84,25),(78,22),(72,24),(70,31),
         (66,38),(64,44),(65,52),(63,58),(62,66),(63,73),(65,79),(57,79),(56,73),(56,66),(55,58),(53,50),(50,45),(40,45),(34,48),(32,56),(33,64),(35,72),(37,79),(29,79),(28,72),(26,64),(23,55),
         (21,48),(18,42),(14,38),(9,40),(5,50),(3,62),(2,72),(0,78),(-2,66),(0,50),(2,38),(5,30)]
def horse(d, sx, sy, ox, oy):
    poly(d, HORSE, sx, sy, ox, oy, smooth=2)
    # near hind leg and far legs as separate shapes for a legible gait
    poly(d, [(16,40),(24,44),(26,56),(24,66),(26,76),(18,79),(18,70),(17,60),(13,48)], sx, sy, ox, oy, smooth=2)
    poly(d, [(55,45),(60,48),(60,60),(62,72),(63,79),(58,79),(54,66),(52,52)], sx, sy, ox, oy, smooth=2)
def rider(d, sx, sy, ox, oy):
    k = lambda pts, sm=2: poly(d, pts, sx, sy, ox, oy, smooth=sm)
    k([(31,21),(34,6),(40,-12),(46,-20),(52,-20),(55,-12),(52,-2),(50,8),(52,18),(46,22),(40,24)])     # torso
    k([(38,18),(48,20),(58,30),(60,44),(56,46),(50,34),(40,28)])                                     # thigh and shin
    k([(55,40),(61,42),(63,52),(57,52)], 1)                                                           # boot
    k([(50,-6),(58,2),(64,8),(62,11),(55,8),(48,2)])                                                  # arm to reins
    k([(44,-20),(44,-26),(47,-30),(51,-30),(54,-26),(54,-20)])                                        # head
    k([(36,-26),(46,-29),(60,-27),(64,-25),(56,-23),(44,-22)], 1)                                     # hat brim
    k([(44,-26),(46,-36),(52,-36),(54,-26)], 1)                                                       # crown
    d.line([(ox + 70 * sx, oy + 1 * sy), (ox + 62 * sx, oy + 10 * sy)], fill=255, width=2)             # rein

def brand(d, cx, cy, size, font_path=FONT):
    """Placeholder ranch brand: a rocking R (R on a curved rocker) in a heavy line."""
    f = ImageFont.truetype(font_path, int(size))
    d.text((cx, cy - size * 0.1), 'R', font=f, fill=255, anchor='mm')
    w = size * 0.75
    d.arc([cx - w, cy + size * 0.2 - w * 0.55, cx + w, cy + size * 0.2 + w * 0.55], 25, 155, fill=255, width=int(size * 0.12))

def piece1(out):
    W, H = 22 * PXIN, 24 * PXIN
    im = Image.new('L', (W, H), 0); d = ImageDraw.Draw(im)
    # horse + rider: ~14.5 in wide, centred around y = 14 in from the die bottom (image y 10 in from the top)
    s = 13.2 * PXIN / 100
    horse(d, s, s, (W - 100 * s) / 2 + 2.0 * s, 8.4 * PXIN)
    rider(d, s, s, (W - 100 * s) / 2 + 2.0 * s, 8.4 * PXIN)
    brand(d, W / 2, 21.3 * PXIN, 3.0 * PXIN)
    im.save(out)

def wrap(d, text, font, maxw):
    words, lines, cur = text.split(), [], ''
    for w in words:
        t = (cur + ' ' + w).strip()
        if d.textlength(t, font=font) <= maxw: cur = t
        else: lines.append(cur); cur = w
    lines.append(cur); return lines

def cross(d, cx, cy, h, w):
    t = h * 0.075
    d.rectangle([cx - t, cy - h / 2, cx + t, cy + h / 2], fill=255)
    d.rectangle([cx - w / 2, cy - h * 0.28, cx + w / 2, cy - h * 0.28 + 2 * t], fill=255)

def rose(d, cx, cy, r):
    for k in range(5):
        a = k * 2 * math.pi / 5
        d.ellipse([cx + math.cos(a) * r * 0.55 - r * 0.5, cy + math.sin(a) * r * 0.55 - r * 0.5, cx + math.cos(a) * r * 0.55 + r * 0.5, cy + math.sin(a) * r * 0.55 + r * 0.5], fill=255)
    d.ellipse([cx - r * 0.3, cy - r * 0.3, cx + r * 0.3, cy + r * 0.3], fill=0)
def spray(d, cx, cy, sign, scale):
    d.arc([cx - 9 * scale, cy - 2 * scale, cx + 9 * scale, cy + 12 * scale], 200 if sign > 0 else 270, 340 if sign > 0 else 350, fill=255, width=int(scale * 0.5))
    for i, (dx, dy) in enumerate([(0, 0), (sign * 3.3, -2.6), (sign * 6.3, -5.0)]):
        rose(d, cx + dx * scale, cy + dy * scale - 0 * scale, scale * (2.0 - 0.3 * i))

def piece2_front(out):
    W, H = 48 * PXIN, 28 * PXIN
    im = Image.new('L', (W, H), 0); d = ImageDraw.Draw(im)
    f = lambda n: ImageFont.truetype(FONT, int(n * PXIN))
    cross(d, W / 2, 9.2 * PXIN, 11 * PXIN, 5.6 * PXIN)
    for sg in (-1, 1): spray(d, W / 2 + sg * 6 * PXIN, 13.5 * PXIN, sg, PXIN * 0.9)
    d.text((W / 2, H - 9.4 * PXIN), 'RODRIGUEZ', font=f(3.0), fill=255, anchor='mm')
    d.text((W / 2, H - 5.6 * PXIN), 'JUNE 14, 2003', font=f(1.5), fill=255, anchor='mm')
    im.save(out)

def piece2_back(out):
    W, H = 48 * PXIN, 28 * PXIN
    im = Image.new('L', (W, H), 0); d = ImageDraw.Draw(im)
    f = lambda n: ImageFont.truetype(FONT, int(n * PXIN))
    d.text((W / 2, 7.2 * PXIN), 'FOR GOD SO LOVED THE WORLD THAT HE', font=f(1.15), fill=255, anchor='mm')
    d.text((W / 2, 8.9 * PXIN), 'GAVE HIS ONLY BEGOTTEN SON, THAT WHOEVER', font=f(1.15), fill=255, anchor='mm')
    d.text((W / 2, 10.6 * PXIN), 'BELIEVES IN HIM SHALL NOT PERISH BUT', font=f(1.15), fill=255, anchor='mm')
    d.text((W / 2, 12.3 * PXIN), 'HAVE EVERLASTING LIFE.', font=f(1.15), fill=255, anchor='mm')
    d.text((W / 2, 14.4 * PXIN), 'JOHN 3:16', font=f(1.0), fill=255, anchor='mm')
    d.text((W / 2, 19.2 * PXIN), 'LOVING PARENTS OF', font=f(1.6), fill=255, anchor='mm')
    d.text((W / 2, 21.6 * PXIN), 'ALEXANDER, ANJELICA & ADDISON', font=f(1.6), fill=255, anchor='mm')
    im.save(out)

if __name__ == '__main__':
    o = sys.argv[1]
    piece1(o + '/p1_front.png'); piece2_front(o + '/p2_front.png'); piece2_back(o + '/p2_back.png')
