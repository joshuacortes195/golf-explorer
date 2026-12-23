# builds every model, saves an editable .blend and exports the .glb the website loads
# run it from the models folder:
#   ~/Applications/Blender.app/Contents/MacOS/Blender --background --python build.py
# add names after -- to build only some of them:
#   ... --python build.py -- iron7 driver
import json
import os
import sys

import bpy
from mathutils import Vector

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
sys.dont_write_bytecode = True

from golf.extras import build_ball_high, build_ball_light, build_flag, build_tee
from golf.iron import build_iron
from golf.materials import library
from golf.putter import build_putter
from golf.shapes import to_club_space
from golf.specs import BALL_RADIUS, CLUBS, FLAG_HEIGHT, INCH, TEE_ABOVE_GROUND, TEE_LENGTH
from golf.wood import build_wood

OUT = os.path.join(HERE, "..", "web", "public", "models")
MAKERS = {"wood": build_wood, "iron": build_iron, "putter": build_putter}
OTHERS = {"ball": build_ball_light, "ball_high": build_ball_high, "tee": build_tee, "flag": build_flag}


def clean_slate(name):
    # empty file with one collection named after the model
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.unit_settings.system = "METRIC"
    scene.unit_settings.length_unit = "MILLIMETERS"
    coll = bpy.data.collections.new(name)
    scene.collection.children.link(coll)
    return coll


def tidy():
    # throw out materials and textures this model doesn't use
    for m in list(bpy.data.materials):
        if m.users == 0:
            bpy.data.materials.remove(m)
    for i in list(bpy.data.images):
        if i.users == 0:
            bpy.data.images.remove(i)


def make_model(name):
    coll = clean_slate(name)
    mats = library()
    info = {"name": name, "file": f"{name}.glb"}
    if name in CLUBS:
        spec = CLUBS[name]
        parts, foot, sweet = MAKERS[spec["kind"]](spec, mats, coll)
        m = to_club_space(parts, spec["lie"], spec["length"] * INCH, foot)
        p = m @ (Vector((sweet[0], -sweet[1], sweet[2])) * 0.001)
        info.update(loft=spec["loft"], lie=spec["lie"], length=round(spec["length"] * INCH / 1000, 4),
                    faceCenter=[round(p.x, 4), round(p.z, 4), round(-p.y, 4)])
    else:
        parts = OTHERS[name](mats, coll)
        size = {"ball": 2 * BALL_RADIUS, "ball_high": 2 * BALL_RADIUS, "tee": TEE_LENGTH, "flag": FLAG_HEIGHT}[name]
        info.update(loft=None, lie=None, length=round(size / 1000, 4))
        if name == "tee":
            info["top"] = round(TEE_ABOVE_GROUND / 1000, 4)
    tidy()
    info["triangles"] = sum(len(f.vertices) - 2 for o in parts for f in o.data.polygons)

    os.makedirs(OUT, exist_ok=True)
    bpy.ops.export_scene.gltf(filepath=os.path.join(OUT, f"{name}.glb"), export_format="GLB", export_yup=True,
                              export_apply=True, export_animations=False, export_image_format="AUTO",
                              export_cameras=False, export_lights=False, export_extras=False)
    os.makedirs(os.path.join(HERE, "blend"), exist_ok=True)
    bpy.context.preferences.filepaths.save_version = 0
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(HERE, "blend", f"{name}.blend"), compress=True)
    info["bytes"] = os.path.getsize(os.path.join(OUT, f"{name}.glb"))
    return info


def main():
    every = [*CLUBS, *OTHERS]
    asked = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else every
    listing = os.path.join(OUT, "models.json")
    known = {}
    if os.path.exists(listing):
        known = {m["name"]: m for m in json.load(open(listing))}
    for name in asked:
        known[name] = make_model(name)
        print("BUILT", known[name])
    with open(listing, "w") as f:
        json.dump([known[n] for n in every if n in known], f, indent=2)
        f.write("\n")


main()
