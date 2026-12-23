# builds every model, saves an editable .blend and exports the .glb the website loads
# run it from the models folder:
#   ~/Applications/Blender.app/Contents/MacOS/Blender --background --python build.py
# add names after -- to build only some of them:
#   ... --python build.py -- iron7 driver
import json
import os
import pwd
import re
import subprocess
import sys

import bpy
import zstandard
from mathutils import Vector

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
sys.dont_write_bytecode = True

from golf.extras import build_ball_high, build_ball_light, build_cup, build_flag, build_tee
from golf.iron import build_iron
from golf.materials import library
from golf.putter import build_putter
from golf.shapes import to_club_space
from golf.specs import BALL_RADIUS, CLUBS, FLAG_HEIGHT, HOLE_DEPTH, INCH, TEE_ABOVE_GROUND, TEE_LENGTH
from golf.wood import build_wood

ROOM = "/tmp/golf"
OUT = os.path.join(HERE, "..", "web", "public", "models")
MAKERS = {"wood": build_wood, "iron": build_iron, "putter": build_putter}
OTHERS = {"ball": build_ball_light, "ball_high": build_ball_high, "tee": build_tee, "flag": build_flag, "cup": build_cup}


def in_a_clean_room():
    # blender writes the home folder, and sometimes bits of the terminal's settings, into the files it saves.
    # so the build runs itself again with none of that around
    if os.environ.get("GOLF_CLEAN"):
        return True
    os.makedirs(ROOM, exist_ok=True)
    env = {"GOLF_CLEAN": "1", "HOME": ROOM, "TMPDIR": ROOM, "PATH": "/usr/bin:/bin", "USER": "golf", "LANG": "en_US.UTF-8"}
    names = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    done = subprocess.run([bpy.app.binary_path, "--background", "--python-exit-code", "1", "--python", os.path.abspath(__file__), "--", *names],
                          env=env, cwd=ROOM)
    if done.returncode:
        raise SystemExit(done.returncode)
    return False


def save_blend(name):
    # saves in the clean room, blanks out anything personal that's left, then packs it into the blend folder
    rough = os.path.join(ROOM, f"{name}.blend")
    bpy.context.preferences.filepaths.save_version = 0
    bpy.ops.wm.save_as_mainfile(filepath=rough, compress=False)
    data = open(rough, "rb").read()
    os.remove(rough)
    # every swap keeps the same length, so the file still reads fine
    data = re.sub(rb"/(Users|home)/[\w.-]*", lambda m: b"/tmp/" + b"x" * (len(m[0]) - 5), data)
    who = pwd.getpwuid(os.getuid()).pw_name.encode()
    data = re.sub(re.escape(who), b"x" * len(who), data, flags=re.I)
    os.makedirs(os.path.join(HERE, "blend"), exist_ok=True)
    with open(os.path.join(HERE, "blend", f"{name}.blend"), "wb") as f:
        f.write(zstandard.ZstdCompressor(level=12).compress(data))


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
        size = {"ball": 2 * BALL_RADIUS, "ball_high": 2 * BALL_RADIUS, "tee": TEE_LENGTH, "flag": FLAG_HEIGHT, "cup": HOLE_DEPTH + 3}[name]
        info.update(loft=None, lie=None, length=round(size / 1000, 4))
        if name == "tee":
            info["top"] = round(TEE_ABOVE_GROUND / 1000, 4)
    tidy()
    info["triangles"] = sum(len(f.vertices) - 2 for o in parts for f in o.data.polygons)

    os.makedirs(OUT, exist_ok=True)
    bpy.ops.export_scene.gltf(filepath=os.path.join(OUT, f"{name}.glb"), export_format="GLB", export_yup=True,
                              export_apply=True, export_animations=False, export_image_format="AUTO",
                              export_cameras=False, export_lights=False, export_extras=False)
    save_blend(name)
    info["bytes"] = os.path.getsize(os.path.join(OUT, f"{name}.glb"))
    return info


def main():
    every = [*CLUBS, *OTHERS]
    asked = (sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []) or every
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


if in_a_clean_room():
    main()
