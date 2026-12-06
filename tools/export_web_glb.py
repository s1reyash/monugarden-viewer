# Web GLB for the viewer: only what is 3D in three.js (walls, caps, hedges, edging, topiary, arbor, conservatory +
# interior planting, monuments). Flat ground (lawn, paths, beds, flowers, aprons), trees and the far horizon come from
# Cycles bakes (bake_web.py). Never saves the .blend.
import bpy, sys
out = sys.argv[sys.argv.index("--") + 1]
D = bpy.data
GROUND = ("ENV_", "GARDEN_path_", "GARDEN_plaza", "GARDEN_conservatory_forecourt", "GARDEN_bed_soil", "GARDEN_court_paths", "GARDEN_court_plaza", "GARDEN_court_bed_soil", "GARDEN_court_flowers_", "GARDEN_flowers_",
          "LAWN_", "SHRUB_wall_understory", "GARDEN_stone_edging", "TREE_", "BACK_", "PRB_", "LGT_", "GARDEN_arbor_rose_blooms")
for o in list(bpy.context.scene.objects):
    if o.name.startswith(GROUND) or o.name.endswith("_gravel_pad"): D.objects.remove(o, do_unlink=True)
for o in D.objects:
    for md in list(o.modifiers):
        if md.type == 'NODES' and md.node_group and md.node_group.name.startswith("GN_surface_scatter"): o.modifiers.remove(md)
        elif md.type == 'SUBSURF' and md.name == "AdaptiveSubdiv": o.modifiers.remove(md)
bpy.ops.export_scene.gltf(filepath=out, export_format='GLB', use_visible=True, export_apply=True, export_cameras=False,
                          export_lights=False, export_yup=True, export_extras=False, export_draco_mesh_compression_enable=False,
                          export_image_format="JPEG", export_image_quality=85)
print("GLB_DONE", out)
