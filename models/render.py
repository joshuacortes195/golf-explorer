# takes studio photos of the exported .glb files, so what you see is what the website gets
#   ~/Applications/Blender.app/Contents/MacOS/Blender --background --python render.py            (everything)
#   ... --python render.py -- iron7 driver                                                       (just those)
#   ... --python render.py -- group                                                              (the whole bag)
import json
import math
import os
import sys

import bpy
from mathutils import Matrix, Vector

HERE = os.path.dirname(os.path.abspath(__file__))
WEB = os.path.join(HERE, "..", "web", "public", "models")
OUT = os.environ.get("RENDER_DIR", os.path.join(HERE, "renders"))
SAMPLES = int(os.environ.get("SAMPLES", 24))
SCALE = float(os.environ.get("SCALE", 1))
INFO = {m["name"]: m for m in json.load(open(os.path.join(WEB, "models.json")))}


def studio(size=1.0):
    # empty scene, a few big soft lights and a grey sweep to stand things on
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sc = bpy.context.scene
    sc.render.engine = "CYCLES"
    sc.cycles.samples = SAMPLES
    sc.cycles.use_denoising = True
    sc.cycles.denoiser = "OPENIMAGEDENOISE"
    sc.cycles.max_bounces = 6
    sc.render.image_settings.file_format = "JPEG"
    sc.render.image_settings.quality = 92
    sc.view_settings.view_transform = "AgX"
    sc.view_settings.look = "AgX - Medium High Contrast"
    w = bpy.data.worlds.new("room")
    sc.world = w
    w.use_nodes = True
    w.node_tree.nodes["Background"].inputs[0].default_value = (0.30, 0.32, 0.35, 1)
    w.node_tree.nodes["Background"].inputs[1].default_value = 0.55

    def light(where, look, sx, sy, watts):
        # one soft box
        d = bpy.data.lights.new("softbox", "AREA")
        d.shape, d.size, d.size_y, d.energy = "RECTANGLE", sx * size, sy * size, watts * size * size
        o = bpy.data.objects.new("softbox", d)
        o.location = Vector(where) * size
        o.rotation_euler = (Vector(look) * size - o.location).to_track_quat("-Z", "Y").to_euler()
        sc.collection.objects.link(o)

    light((0.1, 0.1, 1.0), (0, 0, 0), 0.9, 0.5, 9)
    light((0.9, -0.5, 0.45), (0, 0, 0.05), 0.35, 0.9, 7)
    light((-0.9, -0.3, 0.5), (0, 0, 0.05), 0.25, 0.9, 6)
    light((0.3, 1.0, 0.5), (0, 0, 0.05), 0.8, 0.3, 5)
    # round studio with a wall that curves up out of the floor, so there's no hard horizon
    prof = [(0, 0), (1.0, 0), (1.6, 0)] + [(1.6 + 1.2 * math.sin(a), 1.2 - 1.2 * math.cos(a)) for a in [k * math.pi / 32 for k in range(1, 17)]] + [(2.8, 3.0)]
    n = 64
    pts = [(r * size * math.cos(k * 2 * math.pi / n), r * size * math.sin(k * 2 * math.pi / n), z * size) for r, z in prof for k in range(n)]
    quads = [(i * n + k, i * n + (k + 1) % n, (i + 1) * n + (k + 1) % n, (i + 1) * n + k) for i in range(len(prof) - 1) for k in range(n)]
    me = bpy.data.meshes.new("studio floor")
    me.from_pydata(pts, [], quads)
    me.shade_smooth()
    fl = bpy.data.objects.new("studio floor", me)
    sc.collection.objects.link(fl)
    m = bpy.data.materials.new("floor")
    m.use_nodes = True
    m.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (0.24, 0.255, 0.27, 1)
    m.node_tree.nodes["Principled BSDF"].inputs["Roughness"].default_value = 0.55
    me.materials.append(m)
    return sc


def load(name):
    # brings a glb in and hangs it from one handle
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=os.path.join(WEB, f"{name}.glb"))
    new = [o for o in bpy.data.objects if o not in before]
    handle = bpy.data.objects.new(name, None)
    bpy.context.scene.collection.objects.link(handle)
    for o in new:
        if o.parent is None:
            o.parent = handle
    return handle


def stand(handle, name):
    # tips a club to the angle a golfer holds it, with the sole on the floor under the origin
    a = INFO[name]
    lie, length = math.radians(a["lie"]), a["length"]
    up = Vector((0, math.cos(lie), math.sin(lie)))
    handle.matrix_world = Matrix.Translation(up * length) @ Matrix.Rotation(lie - math.pi / 2, 4, "X")


def shoot(sc, eye, target, lens, file, w=960, h=640, fstop=None):
    cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
    cam.location = eye
    cam.rotation_euler = (Vector(target) - Vector(eye)).to_track_quat("-Z", "Y").to_euler()
    cam.data.lens = lens
    cam.data.clip_start = 0.01
    sc.collection.objects.link(cam)
    sc.camera = cam
    sc.render.resolution_x, sc.render.resolution_y = int(w * SCALE), int(h * SCALE)
    sc.render.filepath = os.path.join(OUT, file)
    bpy.ops.render.render(write_still=True)
    print("SAVED", file)


def club(name):
    # three looks at each head: the face, the back or top, and the sole. then the whole club lying down
    sc = studio(0.5)
    h = load(name)
    stand(h, name)
    mid = Vector((-0.02 if INFO[name]["loft"] < 20 else -0.01, -0.012, 0.032))
    if name in ("driver", "wood3", "wood5", "hybrid4"):
        shoot(sc, (0.36, -0.20, 0.17), mid, 62, f"{name}_front.jpg")
        shoot(sc, (-0.34, -0.26, 0.26), mid + Vector((-0.015, 0, 0)), 62, f"{name}_back.jpg")
    elif name == "putter":
        shoot(sc, (0.34, -0.22, 0.17), mid, 62, f"{name}_front.jpg")
        shoot(sc, (-0.30, -0.20, 0.30), mid + Vector((-0.01, 0.01, -0.01)), 62, f"{name}_back.jpg")
    else:
        shoot(sc, (0.40, -0.09, 0.13), mid, 70, f"{name}_front.jpg")
        shoot(sc, (-0.38, -0.12, 0.11), mid, 70, f"{name}_back.jpg")
    # sole view: flip the club over
    flip = Matrix.Translation((0, 0, 0.12)) @ Matrix.Rotation(math.radians(-125), 4, "Y")
    h.matrix_world = flip @ h.matrix_world
    mid = flip @ mid
    shoot(sc, mid + Vector((0.27, -0.21, 0.17)), mid, 52, f"{name}_sole.jpg")


def grip():
    # close look at the rubber, club lying on its side
    sc = studio(0.5)
    h = load("iron7")
    h.matrix_world = Matrix.Translation((0, 0, 0.014)) @ Matrix.Rotation(math.radians(90), 4, "X") @ Matrix.Rotation(math.radians(200), 4, "Z")
    shoot(sc, (0.24, -0.02, 0.15), (0, 0.075, 0.012), 60, "grip.jpg")


def small(name):
    if name.startswith("ball"):
        sc = studio(0.18)
        load(name).location = (0, 0, INFO[name]["length"] / 2)
        shoot(sc, (0.12, -0.10, 0.07), (0, 0, 0.021), 70, f"{name}.jpg", 640, 640)
    elif name == "tee":
        sc = studio(0.18)
        load("tee").location = (0, 0, 0.032)
        load("ball").location = (0.055, 0.03, 0.02135)
        shoot(sc, (0.16, -0.20, 0.09), (0.012, 0, 0.032), 70, "tee.jpg", 640, 640)
    else:
        sc = studio(2.6)
        load("flag").location = (0, 0, 0)
        shoot(sc, (2.2, -4.2, 1.35), (0.12, 0, 1.05), 60, "flag.jpg", 640, 800)
        shoot(sc, (1.1, -1.9, 1.95), (0.24, 0, 1.78), 62, "flag_close.jpg")


def cup():
    # the hole cut into a patch of green, with the stick in and a ball next to it
    sc = studio(0.5)
    high, n = 0.15, 128
    pts = [(r * math.cos(k * 2 * math.pi / n), r * math.sin(k * 2 * math.pi / n), high) for r in (0.054, 0.62) for k in range(n)]
    me = bpy.data.meshes.new("green")
    me.from_pydata(pts, [], [(k, n + k, n + (k + 1) % n, (k + 1) % n) for k in range(n)])
    m = bpy.data.materials.new("green")
    m.use_nodes = True
    m.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (0.09, 0.20, 0.05, 1)
    m.node_tree.nodes["Principled BSDF"].inputs["Roughness"].default_value = 0.9
    me.materials.append(m)
    sc.collection.objects.link(bpy.data.objects.new("green", me))
    load("cup").location = (0, 0, high)
    load("flag").location = (0, 0, high)
    load("ball_high").location = (0.10, -0.03, high + 0.02135)
    shoot(sc, (0.16, -0.30, high + 0.27), (0.015, 0, high - 0.01), 58, "cup.jpg")


def group():
    # the full set fanned out on the floor, heads toward the camera
    sc = studio(1.3)
    order = ["driver", "wood3", "wood5", "hybrid4", "iron3", "iron4", "iron5", "iron6", "iron7", "iron8", "iron9", "wedgePW", "wedge56", "putter"]
    for i, name in enumerate(order):
        h = load(name)
        h.matrix_world = place_in_row(name, (i - 6.5) * 0.12)
    load("ball_high").location = (0.02, -0.20, 0.02135)
    load("ball_high").location = (0.085, -0.225, 0.02135)
    t = load("tee")
    t.matrix_world = Matrix.Translation((-0.05, -0.21, 0.006)) @ Matrix.Rotation(math.radians(88), 4, "Y")
    shoot(sc, (0.0, -1.75, 0.80), (0.0, 0.06, 0.07), 37, "group.jpg", 1600, 760)


def place_in_row(name, x):
    # stands a club at address, turned so the toe points at the camera a bit
    a = INFO[name]
    lie, length = math.radians(a["lie"]), a["length"]
    up = Vector((0, math.cos(lie), math.sin(lie)))
    return Matrix.Translation((x, 0, 0)) @ Matrix.Rotation(math.radians(-38), 4, "Z") @ Matrix.Translation(up * length) @ Matrix.Rotation(lie - math.pi / 2, 4, "X")


asked = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else [*INFO, "grip", "group"]
os.makedirs(OUT, exist_ok=True)
for name in asked:
    group() if name == "group" else grip() if name == "grip" else cup() if name == "cup" else club(name) if INFO[name]["lie"] else small(name)
