"""Builds data/showroom.json: displays (hotspots + viewing poses) and the walkable path graph.
All coordinates are Blender world metres, Z up (same as the .blend / Unreal-after-conversion; see README).
Every edge is sampled every 5 cm against tools/walkmask.npy (top-down raycast of the rev9 .blend):
it must stay on paths/plaza/forecourt/gravel aprons/conservatory floor with >= CLEAR m from any stone,
planter, wall or plant footprint. Edges that fail are dropped and reported.

Regen keeps the committed data (issue #20): when data/showroom.json exists, its `displays` array is written back
unchanged (byte-stable: same objects, keys, order and values; families new in walkmask_displays.json are appended),
existing node coordinates win over regenerated ones, existing edges are all kept (in their order; new validated edges
are appended), and entryNode / eyeHeight / walkSpeed / overview / sun / version stay as committed. A committed edge
that no longer passes the mask is reported, not dropped. `python3 tools/build_graph.py --fresh` rebuilds from scratch.
Edge shapes: [a, b] = two-way; {"from": a, "to": b, "oneWay": true} = one-way (kept as is; CI: tools/validate_graph.mjs)."""
import json, math, os, sys, numpy as np
from scipy import ndimage
OUT = "data/showroom.json"
FRESH = "--fresh" in sys.argv[1:]
OLD = None if FRESH or not os.path.exists(OUT) else json.load(open(OUT))
M = np.load("tools/walkmask.npy"); meta = json.load(open("tools/walkmask.json")); dd = json.load(open("tools/walkmask_displays.json"))
X0, Y0, R = meta["x0"], meta["y0"], meta["res"]
CLEAR = 0.30
dist_obst = ndimage.distance_transform_edt(M != 2) * R          # metres to nearest obstacle cell
def cell(x, y):
    i, j = int((x - X0) / R), int((y - Y0) / R)
    if not (0 <= j < M.shape[0] and 0 <= i < M.shape[1]): return 0, 0
    return M[j, i], dist_obst[j, i]
CLEAR_IN = 0.1   # conservatory: plant footprints are generous leaf bounding boxes; aisle between pots and planter ~0.6 m
def seg_ok(a, b, clear=CLEAR):
    if a[1] > 21.2 and b[1] > 21.2: clear = CLEAR_IN
    L = math.dist(a, b); n = max(2, int(L / 0.05))
    worst = 9
    for k in range(n + 1):
        t = k / n; x, y = a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t
        c, d = cell(x, y)
        if c != 1: return False, 0
        worst = min(worst, d)
    return worst >= clear, worst
nodes, edges = {}, set()
def N(name, x, y): nodes[name] = [round(x, 3), round(y, 3)]; return name
def E(a, b): edges.add(tuple(sorted((a, b))))
C = (0.0, 4.0)                                   # parterre centre (Kurz)
# --- main axis (gate -> conservatory door) and cross axis
for y in (-12.6, -9.5, -7.0, -2.3, -0.4, 8.4, 10.6, 13.0, 14.8, 16.5): N(f"main_{y:g}", 0, y)
N("gate", 0, -13.4)
# --- plaza octagon around Kurz (clears the 4 topiary planters and the stone)
for k in range(8):
    a = math.radians(-90 + 45 * k); r = 2.3 if k % 2 == 0 else 2.15
    N(f"plaza_{k}", C[0] + r * math.cos(a), C[1] + r * math.sin(a))
for k in range(8): E(f"plaza_{k}", f"plaza_{(k + 1) % 8}")
for x in (-6.0, -3.9, 3.9, 6.0): N(f"cross_{x:g}", x, 4.0)
# --- ring r=9 and outer ring r=15 (every 15 / 10 deg), aprons handled below
def ring(prefix, r, step, skip=()):
    out = []
    for k in range(int(360 / step)):
        a = -90 + step * k
        if any(abs(((a - s + 180) % 360) - 180) < 1e-6 for s in skip): continue
        out.append((a, N(f"{prefix}_{a:g}", C[0] + r * math.cos(math.radians(a)), C[1] + r * math.sin(math.radians(a)))))
    return out
ring9 = ring("ring", 9.0, 15, skip=(45, 135, -45, -135, 225, 315))
ring15 = ring("outer", 15.0, 10)
# --- rev10 South Court (y -46..-14): axis, fountain ring, HARRINGTON plaza loop, pool walks, loop + cross paths, south gate
for y in (-15.0, -24.8): N(f"court_axis_{y:g}", 0, y)
N("sgate", 0, -45.6); N("sgate_out", 0, -47.3); N("sfore", 0, -49.5)
FO = (0.0, -19.5)
for k in range(12):
    a = math.radians(-90 + 30 * k); N(f"fount_{k}", FO[0] + 3.3 * math.cos(a), FO[1] + 3.3 * math.sin(a))
for x in (-6.2, -3.0, 0.0, 3.0, 6.2): N(f"dfront_{x:g}", x, -35.3)
for x in (-6.2, -3.0, 0.0, 3.0, 6.2): N(f"dback_{x:g}", x, -27.0)
for sx in (-1, 1):
    N(f"dside_{sx}_a", sx * 6.2, -33.0); N(f"dside_{sx}_b", sx * 6.2, -31.0); N(f"dside_{sx}_c", sx * 6.2, -29.0)
    N(f"dgap_{sx}", sx * 2.94, -31.6); N(f"dgap_{sx}_f", sx * 2.94, -33.6); N(f"dgap_{sx}_b", sx * 2.94, -28.6)
    for y in (-45.4, -44.0, -42.0, -40.0, -38.0, -36.2): N(f"pool_{sx}_{y:g}", sx * 2.35, y)
    for y in (-44.0, -42.5, -40.0, -37.0, -34.0, -31.0, -27.5, -24.5, -21.5, -18.5, -16.0): N(f"loop_{sx}_{y:g}", sx * 10.5, y)
    for x in (4.0, 6.5, 9.0): N(f"xs_{sx}_{x:g}", sx * x, -44.0)
    for x in (3.0, 5.5, 8.0): N(f"xn_{sx}_{x:g}", sx * x, -16.0)
    N(f"xd_{sx}", sx * 8.4, -31.0)
# --- displays: viewing pose = stone + standoff along its front normal (sin t, -cos t)
INFO = {  # family: (label, design, standoff m, extra)
 "kurz": ("KURZ", "Companion upright · Jet Black", 2.6), "anderson": ("ANDERSON", "Tablet · India Red", 1.55),
 "smith": ("SMITH", "Heart · Blue Pearl", 1.55), "miller": ("MILLER", "Serp top · Salisbury Pink", 1.55),
 "johnson": ("JOHNSON", "Tall upright · Barre Gray", 1.55), "williams": ("WILLIAMS", "Memorial bench · Jet Black", 1.7),
 "davis": ("DAVIS", "Slant · Salisbury Pink", 1.7), "wilson": ("WILSON", "Flat bevel marker · Jet Black", 1.7),
 "brown": ("BROWN", "Flat bevel marker · Barre Gray", 1.7), "garcia": ("GARCIA", "Serp top · India Red (conservatory)", 1.55),
 "thompson": ("THOMPSON", "Tablet · Blue Pearl (conservatory)", 1.55),
 # rev10 South Court (designs from the GMW catalog PDF where noted)
 "whitfield": ("WHITFIELD", "Weeping Angel Bench Estate · Paradiso", 2.75), "mercer": ("CRUZ", "Custom Serpentine Companion with Cross · Top Black P5 · rock-pitch base, two vases", 2.45),
 "callahan": ("CALLAHAN", "Celtic Cross 18138 Walker D · Georgia Grey", 2.6), "harrington": ("HARRINGTON", "Estate Angel Memorial · Vizag Blue & Carrara", 4.3),
 "foster": ("FOSTER", "STS004 Slant Marker with Column (GMW p.60) · Salisbury Pink", 2.45),
 "bennett": ("BENNETT", "PLU06 Designer Upright (GMW p.16) · Jet Black", 2.45),
 "hayes": ("HAYES", "BB05 Bird Bath (GMW p.52) · Salisbury Pink", 2.45),
 "reynolds": ("REYNOLDS", "Stacked Heart (GMW p.24) · Jet Black", 2.45),
 "coleman": ("COLEMAN", "HM06 Classic Upright (GMW p.39) · India Red", 2.45),
 "sullivan": ("SULLIVAN", "CD3032 Cremation Memorial (GMW p.31) · Barre Gray", 2.45),
 "parker": ("PARKER", "RUSC04 Rustic Bench (GMW p.36) · Barre Gray", 2.45)}
displays = []
for fam, d in dd["displays"].items():
    t = math.radians(d["rotZdeg"]); fx, fy = math.sin(t), -math.cos(t)
    px, py = d["pos"][:2]; lab, design, so = INFO[fam]
    v = N(f"view_{fam}", px + fx * so, py + fy * so)
    bb = d["bbox"]; top = bb[5]
    import re
    court = d["pos"][1] < -14.2
    short = re.sub(r" \(GMW p\.\d+\)", "", design.split(" · ")[0])
    title = (short + " – " + lab) if court else lab
    displays.append({"id": fam, "label": lab, "title": title, "design": design, "blenderObject": d["empty"], "position": [px, py, round(d["pos"][2], 3)],
                     "rotZdeg": d["rotZdeg"], "front": [round(fx, 4), round(fy, 4)], "topZ": round(top, 3),
                     "hotspot": [px, py, round(top + 0.55, 3)], "viewNode": v,
                     "lookAt": [px, py, round(max(0.35, top * 0.62), 3)], "inside": fam in ("garcia", "thompson"), "court": d["pos"][1] < -14.2})
# --- conservatory: forecourt -> door -> aisle
N("fore_c", 0, 19.0); N("fore_door", 0, 20.6); N("door_in", 0, 21.6)
N("aisle_c", 0, 22.38)
for x in (-4.0, -2.2, 2.2, 4.0): N(f"aisle_{x:g}", x, 22.5)
# --- candidate edges: connect every pair of nodes closer than LINK m whose straight segment is clear; keep sparse
names = list(nodes); LINK = 3.2
cand = []
for i, a in enumerate(names):
    for b in names[i + 1:]:
        L = math.dist(nodes[a], nodes[b])
        if L <= LINK: cand.append((L, a, b))
ok, bad = [], []
for L, a, b in sorted(cand):
    good, w = seg_ok(nodes[a], nodes[b])
    (ok if good else bad).append((a, b, round(w, 2)))
for a, b, w in ok: E(a, b)
# --- keep the committed data (see the docstring): displays verbatim, node coordinates, edges, top-level settings
if OLD is not None:
    old_ids = {d["id"] for d in OLD["displays"]}
    displays = OLD["displays"] + [d for d in displays if d["id"] not in old_ids]   # existing rows: the same objects, untouched
    merged = dict(OLD["nodes"]); merged.update({k: v for k, v in nodes.items() if k not in merged}); nodes.clear(); nodes.update(merged)
    def ekey(e): return ("1", e["from"], e["to"]) if isinstance(e, dict) else ("2",) + tuple(sorted(e))
    have = {ekey(e) for e in OLD["edges"]}
    for e in OLD["edges"]:
        a, b = (e["from"], e["to"]) if isinstance(e, dict) else e
        if a in nodes and b in nodes and not seg_ok(nodes[a], nodes[b])[0]: print("WARNING committed edge fails the mask now (kept):", e)
    new_edges = [list(e) for e in sorted(edges) if ("2",) + tuple(sorted(e)) not in have and all(n in nodes for n in e)]
    edge_list = list(OLD["edges"]) + new_edges
else:
    edge_list = sorted([list(e) for e in edges])
# report nodes that are themselves not walkable / poorly cleared, and connectivity
probs = [(n, *cell(*p)) for n, p in nodes.items() if cell(*p)[0] != 1 or cell(*p)[1] < (0.1 if p[1] > 21.2 else CLEAR)]
import collections
adj = collections.defaultdict(list)
for e in edge_list:
    if isinstance(e, dict): adj[e["from"]].append(e["to"])   # explicit one-way link
    else: a, b = e; adj[a].append(b); adj[b].append(a)
entry = OLD["entryNode"] if OLD is not None else "sgate"
seen, st = {entry}, [entry]
while st:
    for m in adj[st.pop()]:
        if m not in seen: seen.add(m); st.append(m)
print("nodes", len(nodes), "edges", len(edge_list), "unreachable from", entry, sorted(set(nodes) - seen))
print("bad nodes", probs)
data = {
 "version": "rev11-1", "units": "metres", "coordinateSystem": "Blender world: +X east, +Y north (toward conservatory), +Z up",
 "eyeHeight": 1.6, "walkSpeed": 2.2, "entryNode": "sgate",
 "overview": {"position": [0, -80, 36], "target": [0, -8, 0]},
 "sun": {"directionBlender": dd["sunDirBlender"], "note": "direction the light travels"},
 "displays": displays,
 "nodes": nodes, "edges": edge_list,
 "validation": {"mask": "tools/walkmask.npy (0.1 m cells)", "clearance_m": CLEAR, "edgesKept": len(edge_list), "candidateEdgesRejected": len(bad)}}
if OLD is not None:   # committed top-level settings win (any extra committed keys are kept too)
    for k in ("version", "units", "coordinateSystem", "eyeHeight", "walkSpeed", "entryNode", "overview", "sun"):
        if k in OLD: data[k] = OLD[k]
    for k in OLD:
        if k not in data: data[k] = OLD[k]
json.dump(data, open(OUT, "w"), indent=1)
# debug overlay
from PIL import Image, ImageDraw
pal = np.array([[90, 140, 70], [230, 200, 140], [180, 30, 30]], np.uint8)
S = 4; im = Image.fromarray(pal[M][::-1]).resize((M.shape[1] * S, M.shape[0] * S), 0); dr = ImageDraw.Draw(im)
P = lambda p: ((p[0] - X0) / R * S, (M.shape[0] - (p[1] - Y0) / R) * S)
for e in edge_list:
    a, b = (e["from"], e["to"]) if isinstance(e, dict) else e
    dr.line([P(nodes[a]), P(nodes[b])], fill=(30, 60, 200), width=3)
for n, p in nodes.items():
    x, y = P(p); dr.ellipse([x - 5, y - 5, x + 5, y + 5], fill=(255, 255, 255) if not n.startswith("view_") else (255, 0, 255))
im.save("tools/graph_debug.png")
