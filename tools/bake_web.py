"""Cycles bakes for the web viewer, from estate_garden_showroom_rev9.blend (never saved back).
usage: blender -b rev9.blend -P bake_web.py -- OUTDIR [ground,pano,trees,hedge,env] [spp]
 ground : orthographic top-down render of the flat garden (lawn, paths, beds, flowers, aprons) with every object that is
          3D in the viewer hidden from the camera but still casting shadows -> ground_bake.jpg (unlit texture in three.js)
 pano   : equirectangular 360 from the garden centre at eye height, showing only the far horizon (ridges, tree belts,
          distant lawn, sky + clouds + aerial perspective) -> horizon_pano.jpg (scene background)
 trees  : one transparent orthographic side render per tree type -> trees/<type>.png + trees.json (instances)
 hedge  : side + top render of a sprig-covered hedge -> hedge_side.jpg / hedge_top.jpg
 env    : 1k copy of the CC0 HDRI for PBR reflections -> env_1k.hdr"""
import bpy, sys, os, math, json
from mathutils import Vector
argv = sys.argv[sys.argv.index("--") + 1:]
OUT = argv[0]; WHAT = argv[1].split(",") if len(argv) > 1 else ["ground", "pano", "trees", "hedge", "env"]
SPP = int(argv[2]) if len(argv) > 2 else 32
os.makedirs(OUT, exist_ok=True)
S = bpy.context.scene; D = bpy.data
for m in S.timeline_markers: m.camera = None          # in memory only, never saved
S.cycles.samples = SPP; S.cycles.use_denoising = True; S.render.use_persistent_data = False
S.render.resolution_percentage = 100
GROUND = ("ENV_ground_lawn", "GARDEN_path_", "GARDEN_plaza", "GARDEN_conservatory_forecourt", "GARDEN_bed_soil", "GARDEN_court_paths", "GARDEN_court_plaza", "GARDEN_court_bed_soil", "GARDEN_court_flowers_",
          "GARDEN_flowers_", "LAWN_grass", "SHRUB_wall_understory", "GARDEN_stone_edging")
def is_ground(o): return o.name.startswith(GROUND) or o.name.endswith("_gravel_pad")
def cam(name, typ="ORTHO"):
    c = D.cameras.new(name); c.type = typ; c.clip_start = 0.05; c.clip_end = 30000
    o = D.objects.new(name, c); S.collection.objects.link(o); return o
def render(path, w, h, fmt="JPEG", alpha=False, comp=False):
    S.render.resolution_x, S.render.resolution_y = w, h
    S.render.film_transparent = alpha; S.render.use_compositing = comp
    S.render.image_settings.file_format = fmt
    S.render.image_settings.color_mode = "RGBA" if alpha else "RGB"
    if fmt == "JPEG": S.render.image_settings.quality = 88
    S.render.filepath = path; bpy.ops.render.render(write_still=True); print("BAKED", path, flush=True)
# only toggle objects placed in the scene; the ASSET_LIB source objects (instanced by GN / collection instances) keep their flags
LIBSET = set(D.collections["ASSET_LIB"].all_objects) if "ASSET_LIB" in D.collections else set()
objs = [o for o in S.objects if o.type in ("MESH", "EMPTY", "CURVES", "CURVE") and o not in LIBSET]
saved = {o.name: (o.visible_camera, o.hide_render) for o in objs}
def restore():
    for o in objs: o.visible_camera, o.hide_render = saved[o.name]
meta = {}
if "ground" in WHAT:
    X0, X1, Y0, Y1 = -40.0, 40.0, -56.0, 56.0
    for o in objs: o.visible_camera = is_ground(o) and saved[o.name][0]
    c = cam("BAKE_ground"); c.location = ((X0 + X1) / 2, (Y0 + Y1) / 2, 60); c.rotation_euler = (0, 0, 0)
    c.data.ortho_scale = max(X1 - X0, Y1 - Y0); S.camera = c
    W = 2900; H = int(W * (Y1 - Y0) / (X1 - X0))   # ortho_scale applies to the larger dimension (H)
    render(os.path.join(OUT, "ground_bake.jpg"), W, H)
    meta["ground"] = {"file": "ground_bake.jpg", "xMin": X0, "xMax": X1, "yMin": Y0, "yMax": Y1}
    restore()
if "pano" in WHAT:
    P = Vector((0, 10, 1.6)); RFAR = 150.0
    for o in objs:
        far = o.name.startswith(("ENV_ridge_", "BACK_belt_", "ENV_ground_lawn"))
        if o.name.startswith("BACK_tree"): far = (o.matrix_world.translation - P).length > RFAR
        o.visible_camera = far and saved[o.name][0]
    c = cam("BAKE_pano", "PANO"); c.data.panorama_type = "EQUIRECTANGULAR"
    c.location = P; c.rotation_euler = (math.radians(90), 0, math.radians(-90))   # centre of the image looks +Y? see README
    S.camera = c
    render(os.path.join(OUT, "horizon_pano.jpg"), 4096, 2048, comp=True)
    meta["pano"] = {"file": "horizon_pano.jpg", "origin": list(P), "camRotEulerDeg": [90, 0, -90], "nearHiddenWithin_m": RFAR}
    restore()
if "trees" in WHAT:
    os.makedirs(os.path.join(OUT, "trees"), exist_ok=True)
    inst = [o for o in S.objects if o.type == "EMPTY" and o.instance_collection and o.name.startswith(("TREE_", "BACK_tree"))]
    types = sorted({o.instance_collection.name for o in inst})
    tj = {"types": {}, "instances": []}
    for o in objs: o.hide_render = True
    for tn in types:
        col = D.collections[tn]
        cs = [ob.matrix_world @ Vector(c) for ob in col.all_objects if ob.type == "MESH" for c in ob.bound_box]
        mn = Vector([min(c[i] for c in cs) for i in range(3)]); mx = Vector([max(c[i] for c in cs) for i in range(3)])
        e = D.objects.new("BB_" + tn, None); e.instance_type = "COLLECTION"; e.instance_collection = col; S.collection.objects.link(e)
        e.location = (0, 0, 0)
        w = max(mx.x - mn.x, mx.y - mn.y); h = mx.z - mn.z; sz = max(w, h) * 1.04
        c = cam("BAKE_tree_" + tn); c.data.ortho_scale = sz
        c.location = ((mn.x + mx.x) / 2, mn.y - 200, mn.z + sz / 2 - sz * 0.02); c.rotation_euler = (math.radians(90), 0, 0)
        S.camera = c
        f = f"trees/{tn}.png"; render(os.path.join(OUT, f), 768, 768, fmt="PNG", alpha=True)
        tj["types"][tn] = {"file": f, "size": round(sz, 3), "centerX": round((mn.x + mx.x) / 2, 3), "baseZ": round(mn.z - sz * 0.02 - (mn.z - sz * 0.02), 3),
                           "bottomOffset": round((mn.z + sz / 2 - sz * 0.02) - sz / 2, 3), "width": round(w, 3), "height": round(h, 3)}
        D.objects.remove(e)
    for o in inst:
        p = o.matrix_world.translation
        tj["instances"].append({"type": o.instance_collection.name, "pos": [round(p.x, 2), round(p.y, 2), round(p.z, 2)],
                                "scale": round(o.matrix_world.to_scale().x, 3), "rotZdeg": round(math.degrees(o.matrix_world.to_euler().z), 1)})
    json.dump(tj, open(os.path.join(OUT, "trees.json"), "w"), indent=0)
    restore()
if "hedge" in WHAT:
    h = S.objects["GARDEN_wall_hedge_W"]
    for o in objs: o.visible_camera = (o == h) and saved[o.name][0]
    c = cam("BAKE_hedge_side"); c.data.ortho_scale = 2.0; c.location = (-15.0, 3.0, 0.45); c.rotation_euler = (math.radians(90), 0, math.radians(90))   # looks -X at the hedge face
    S.camera = c; render(os.path.join(OUT, "hedge_side.jpg"), 1024, 1024)
    c2 = cam("BAKE_hedge_top"); c2.data.ortho_scale = 0.66; c2.location = (-16.4, 3.0, 20); S.camera = c2
    render(os.path.join(OUT, "hedge_top.jpg"), 512, 512)
    restore()
if "env" in WHAT:
    im = D.images.load("/workspace/showroom-assets/hdri/syferfontein_18d_clear_puresky_4k.hdr"); im.scale(1024, 512)
    im.filepath_raw = os.path.join(OUT, "env_1k.hdr"); im.file_format = "HDR"; im.save(); print("BAKED env")
    w = S.world.node_tree.nodes; mp = [n for n in w if n.type == "MAPPING"]
    meta["env"] = {"file": "env_1k.hdr", "hdriRotZdeg": round(math.degrees(mp[0].inputs["Rotation"].default_value[2]), 2) if mp else 0}
if meta:
    pth = os.path.join(OUT, "bake_meta.json"); old = json.load(open(pth)) if os.path.exists(pth) else {}
    old.update(meta); json.dump(old, open(pth, "w"), indent=1)
