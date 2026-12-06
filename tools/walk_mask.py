# Top-down walkability mask (0.1 m cells) from the rev9 .blend, used to validate the viewer path graph.
# 1 = walkable path/plaza/forecourt/conservatory floor, 2 = obstacle footprint (stones, pads, planters, beds, walls, plants), 0 = lawn/bed.
import bpy, numpy as np, json, sys
from mathutils import Vector
from mathutils.bvhtree import BVHTree
S = bpy.context.scene; dg = bpy.context.evaluated_depsgraph_get()
WALK = ("GARDEN_path_", "GARDEN_plaza", "GARDEN_conservatory_forecourt", "CONS_floor", "GARDEN_court_paths", "GARDEN_court_plaza")
PAD = "_gravel_pad"
OBST = ("MON_", "GARDEN_topiary_planter", "CONS_raised_bed", "CONS_centre_planter", "GARDEN_gate", "GARDEN_wall", "GARDEN_wall_plinth", "CONS_stone_base",
        "GARDEN_fountain_basin", "GARDEN_pool_coping", "GARDEN_court_wall", "GARDEN_court_gate", "GARDEN_court_hedge", "GARDEN_court_boxwood")
def mon_root(o):
    while o.parent: o = o.parent
    return o if o.name.startswith("MON_") else None
def bvh(objs):
    vs, fs = [], []
    for o in objs:
        e = o.evaluated_get(dg); m = e.to_mesh(); mw = o.matrix_world; b = len(vs)
        vs += [mw @ v.co for v in m.vertices]; fs += [[b + i for i in p.vertices] for p in m.polygons]; e.to_mesh_clear()
    return BVHTree.FromPolygons(vs, fs)
walk = bvh([o for o in S.objects if o.type == "MESH" and (o.name.startswith(WALK) or o.name.endswith(PAD))])
X0, X1, Y0, Y1, R = -17.0, 17.0, -52.0, 34.0, 0.1
nx, ny = int((X1 - X0) / R), int((Y1 - Y0) / R)
cls = np.zeros((ny, nx), np.uint8)
for j in range(ny):
    for i in range(nx):
        x, y = X0 + (i + .5) * R, Y0 + (j + .5) * R
        if walk.ray_cast(Vector((x, y, 2)), Vector((0, 0, -1)), 3)[0] is not None: cls[j, i] = 1
def foot(o, pad=0.0):
    if o.type == "EMPTY" and o.instance_collection:
        cs = [o.matrix_world @ (Vector(c)) for ob in o.instance_collection.all_objects if ob.type == "MESH" for c in ob.bound_box]
    elif o.type == "MESH": cs = [o.matrix_world @ Vector(c) for c in o.bound_box]
    else: return
    if not cs: return
    a = (min(c.x for c in cs) - pad, min(c.y for c in cs) - pad, max(c.x for c in cs) + pad, max(c.y for c in cs) + pad)
    i0, i1 = max(0, int((a[0] - X0) / R)), min(nx, int((a[2] - X0) / R) + 1); j0, j1 = max(0, int((a[1] - Y0) / R)), min(ny, int((a[3] - Y0) / R) + 1)
    cls[j0:j1, i0:i1] = 2
obst = [o for o in S.objects if o.type == "MESH" and (o.name.startswith(OBST) or mon_root(o)) and not o.name.endswith(PAD) and not o.name.startswith("GARDEN_fountain_water")]
ob = bvh(obst)
for j in range(ny):
    for i in range(nx):
        x, y = X0 + (i + .5) * R, Y0 + (j + .5) * R
        if ob.ray_cast(Vector((x, y, 9)), Vector((0, 0, -1)), 10)[0] is not None: cls[j, i] = 2
obst = [o.name for o in obst]
for o in S.objects:
    if o.name.startswith("CI_") and o.type == "EMPTY": foot(o, 0.05); obst.append(o.name)
out = sys.argv[sys.argv.index("--") + 1]
np.save(out + ".npy", cls)
json.dump({"x0": X0, "y0": Y0, "res": R, "nx": nx, "ny": ny, "legend": {"0": "lawn/bed", "1": "walkable", "2": "obstacle"}}, open(out + ".json", "w"))
print("MASK done", round((cls == 1).mean(), 3), round((cls == 2).mean(), 3), len(obst))

# display dims: per family, world bbox of stone meshes (excluding pads)
disp = {}
def famkey(e):
    n = e.name[4:]
    return n.split("_")[-1].lower() if n.startswith("rev10_") else n.split("_")[0]
for o in S.objects:
    r = mon_root(o) if o.type == "MESH" else None
    if r is None or o.name.endswith(PAD): continue
    fam = famkey(r); cs = [o.matrix_world @ Vector(c) for c in o.bound_box]
    d = disp.setdefault(fam, [1e9, 1e9, 1e9, -1e9, -1e9, -1e9])
    for c in cs:
        for k in range(3): d[k] = min(d[k], c[k]); d[k + 3] = max(d[k + 3], c[k])
for o in S.objects:
    if o.type == "EMPTY" and o.name.startswith("MON_") and not o.parent:
        fam = famkey(o)
        if fam not in disp: continue
        disp[fam] = {"empty": o.name, "bbox": [round(v, 3) for v in disp[fam]],
            "pos": [round(v, 3) for v in o.matrix_world.translation], "rotZdeg": round(__import__("math").degrees(o.matrix_world.to_euler().z), 2)}
sun = S.objects["LGT_key_sun"]; dv = sun.matrix_world.to_quaternion() @ Vector((0, 0, -1))
json.dump({"displays": disp, "sunDirBlender": [round(v, 4) for v in dv], "sunStrength": sun.data.energy, "sunColor": list(sun.data.color)}, open(out + "_displays.json", "w"), indent=1)
print("DISPLAYS", len(disp))
