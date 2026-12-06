# Cuts a lawn tile from an open-lawn area of the ground bake (east side, outside the wall, away from tree shadows)
from PIL import Image
import json
m = json.load(open("assets/bake_meta.json"))["ground"]; im = Image.open("assets/" + m["file"])
W, H = im.size; ppm = W / (m["xMax"] - m["xMin"])
def px(x, y): return int((x - m["xMin"]) * ppm), int((m["yMax"] - y) * ppm)
x0, y0 = px(32, -32); x1, y1 = px(40, -40)          # 8 m x 8 m, bare open lawn
tile = im.crop((x0, y0, x1, y1)).resize((512, 512), Image.LANCZOS); tile.save("assets/lawn_tile.jpg", quality=88)
print("tile", (x0, y0, x1, y1))
# hedge tile: 0.78 m square crop of the leafy band of the Cycles hedge render
Image.open("assets/hedge_side.jpg").crop((300, 280, 700, 680)).resize((512, 512), Image.LANCZOS).save("assets/hedge_tile.jpg", quality=88)
