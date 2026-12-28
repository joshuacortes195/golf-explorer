# makes the picture every tree's leaves come from: two sprays of leaves and two needle branches, modeled leaf by leaf and ray traced.
# red is how much light a spot gets, green is how warm its color is. the page adds the real color. run it with:
# blender -b -P models/leaves.py -- web/src/render/leaves.webp
import math
import os
import random
import sys

import bpy
import numpy as np
from mathutils import Matrix, Vector

out = os.path.abspath(sys.argv[sys.argv.index("--") + 1])
SIZE = 512
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene


# a pile of little shapes in one mesh, each with a random number of its own
class Pile:
    def __init__(self):
        self.spots, self.faces, self.tone = [], [], []

    # a leaf folded along its middle with its tip bent down, from its stem outward
    def leaf(self, at, along, up, long, wide, tone):
        side = along.cross(up).normalized()
        up = side.cross(along).normalized()
        n = len(self.spots)
        for t, w in ((0, 0), (0.32, 0.5), (0.68, 0.40), (1, 0)):
            mid = at + along * long * t - up * long * 0.22 * t * t
            for s in (-1, 0, 1):
                self.spots.append(mid + side * s * w * wide + up * abs(s) * w * wide * 0.45)
                self.tone.append(tone)
        for r in range(3):
            for s in range(2):
                a = n + r * 3 + s
                self.faces.append((a, a + 1, a + 4, a + 3))

    # a twig, thinner at its end
    def twig(self, a, b, ra, rb, tone=0.0):
        along = (b - a).normalized()
        x = along.cross(Vector((0.3, 0.2, 1))).normalized()
        y = along.cross(x)
        n = len(self.spots)
        for i in range(5):
            t = i / 5 * math.tau
            d = x * math.cos(t) + y * math.sin(t)
            self.spots += [a + d * ra, b + d * rb]
            self.tone += [tone, tone]
        for i in range(5):
            p, q = n + i * 2, n + (i + 1) % 5 * 2
            self.faces.append((p, q, q + 1, p + 1))

    def done(self, material):
        m = bpy.data.meshes.new("pile")
        m.from_pydata(self.spots, [], self.faces)
        c = m.attributes.new("tone", "FLOAT", "POINT")
        c.data.foreach_set("value", self.tone)
        m.materials.append(material)
        o = bpy.data.objects.new("pile", m)
        scene.collection.objects.link(o)
        return o


rand = random.random
some = lambda k: Vector(((rand() - 0.5) * k, (rand() - 0.5) * k, (rand() - 0.5) * k))


# the end of a branch seen from outside the tree: twigs fan out from the middle toward the eye, leaves sit along them
def spray(seed):
    random.seed(seed)
    p = Pile()
    for k in range(46):
        turn, far = k * 2.4 + rand() * 0.5, 0.92 * math.sqrt((k + 0.6) / 46) * (0.72 + 0.32 * rand())
        end = Vector((math.cos(turn) * far, math.sin(turn) * far, 0.55 * (1 - far * far) + 0.25 * (rand() - 0.5)))
        start = end * 0.18 + Vector((0, 0, -0.35))
        bend = (start + end) / 2 + some(0.16)
        p.twig(start, bend, 0.010, 0.007)
        p.twig(bend, end, 0.007, 0.003)
        for j in range(7):
            # side shoots
            t = 0.25 + 0.75 * j / 6
            root = start.lerp(bend, t * 2) if t < 0.5 else bend.lerp(end, t * 2 - 1)
            tip = root + ((end - start).normalized() + some(1.9)).normalized() * (0.14 + 0.12 * rand())
            p.twig(root, tip, 0.004, 0.002)
            many = 13
            for i in range(many):
                at = root.lerp(tip, (i + 0.5) / many)
                along = ((tip - root).normalized() * 0.7 + some(2.0)).normalized()
                p.leaf(at, along, (Vector((0, 0.45, 1)) + some(1.1)).normalized(), 0.052 + 0.030 * rand(), 0.033 + 0.012 * rand(), 0.15 + 0.85 * rand() * rand())
    return p


# a needle branch: one stem from the bottom to the top, shorter side branches toward the tip, bundles of needles all along
def needles(seed):
    random.seed(seed)
    p = Pile()
    p.twig(Vector((0, -1, 0)), Vector((0, 0.9, 0)), 0.016, 0.004)
    for k in range(34):
        t = k / 33
        side = 1 if k % 2 else -1
        root = Vector((0, -0.95 + 1.8 * t, 0))
        long = (0.84 * math.sin(min(1, t * 1.6 + 0.16) * 1.57) * (1 - 0.74 * t)) * (0.78 + 0.3 * rand())
        way = Vector((side, 0.52 + 0.4 * t, (rand() - 0.5) * 0.7)).normalized()
        tip = root + way * long
        p.twig(root, tip, 0.007, 0.003)
        for i in range(int(40 + 260 * long)):
            at = root.lerp(tip, 0.06 + 0.94 * rand())
            along = (way * 0.9 + some(2.0)).normalized()
            p.leaf(at, along, (Vector((0, 0, 1)) + some(0.6)).normalized(), 0.105 + 0.05 * rand(), 0.0115, 0.1 + 0.75 * rand())
    for i in range(160):
        p.leaf(Vector((0, 0.3 + 0.6 * rand(), 0)), (Vector((0, 0.9, 0.1)) + some(1.6)).normalized(), Vector((0, 0, 1)), 0.10, 0.0105, 0.1 + 0.75 * rand())
    return p


# ---- two ways to look at the same leaves: how they're lit, and each one's own number ----
def paint(name, lit):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    t = m.node_tree
    t.nodes.clear()
    end = t.nodes.new("ShaderNodeOutputMaterial")
    if lit:
        # leaves bounce light and let some of it through
        a, b, mix = (t.nodes.new("ShaderNode" + n) for n in ("BsdfDiffuse", "BsdfTranslucent", "MixShader"))
        a.inputs[0].default_value = b.inputs[0].default_value = (0.42, 0.42, 0.42, 1)
        mix.inputs[0].default_value = 0.35
        t.links.new(a.outputs[0], mix.inputs[1])
        t.links.new(b.outputs[0], mix.inputs[2])
        t.links.new(mix.outputs[0], end.inputs[0])
    else:
        a, b = t.nodes.new("ShaderNodeAttribute"), t.nodes.new("ShaderNodeEmission")
        a.attribute_name = "tone"
        t.links.new(a.outputs["Fac"], b.inputs[0])
        t.links.new(b.outputs[0], end.inputs[0])
    return m


LIT, TONE = paint("lit", True), paint("tone", False)
cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
cam.data.type, cam.data.ortho_scale, cam.location = "ORTHO", 2.0, (0, 0, 5)
sun = bpy.data.objects.new("sun", bpy.data.lights.new("sun", "SUN"))
sun.data.energy, sun.data.angle = 2.2, 0.35
sun.rotation_euler = (math.radians(-34), math.radians(10), 0)
for o in (cam, sun):
    scene.collection.objects.link(o)
scene.camera = cam
scene.world = bpy.data.worlds.new("sky")
scene.world.use_nodes = True
scene.world.node_tree.nodes["Background"].inputs[0].default_value = (1, 1, 1, 1)
r = scene.render
r.engine, r.film_transparent, r.resolution_x, r.resolution_y = "CYCLES", True, SIZE, SIZE
r.image_settings.file_format, r.image_settings.color_mode, r.image_settings.color_depth = "OPEN_EXR", "RGBA", "32"
scene.view_settings.view_transform = "Raw"


def shoot(o, material, samples):
    o.data.materials[0] = material
    scene.cycles.samples, scene.cycles.use_denoising = samples, False
    r.filepath = os.path.join(bpy.app.tempdir, "leaf.exr")
    bpy.ops.render.render(write_still=True)
    i = bpy.data.images.load(r.filepath, check_existing=False)
    a = np.empty(SIZE * SIZE * 4, np.float32)
    i.pixels.foreach_get(a)
    bpy.data.images.remove(i)
    # rows come bottom first, and that's how the page wants them: a branch starts at the picture's first row
    return a.reshape(SIZE, SIZE, 4)


# the average of what's around every pixel
def soft(v, r=34):
    for x in (0, 1):
        s = np.cumsum(np.concatenate((np.zeros_like(np.take(v, [0], x)), v), x), x, dtype=np.float64)
        n, at = v.shape[x], np.arange(v.shape[x])
        v = np.take(s, np.minimum(at + r, n), x) - np.take(s, np.maximum(at - r, 0), x)
    return v


sheet = np.zeros((SIZE * 2, SIZE * 2, 4), np.float32)
for k, pile in enumerate((spray(3), spray(8), needles(5), needles(12))):
    o = pile.done(LIT)
    light, tone = shoot(o, LIT, 96), shoot(o, TONE, 16)
    o.hide_render = True
    a = np.clip(light[:, :, 3], 0, 1)
    solid = a > 0.5
    grey, warm = light[:, :, 0] / np.maximum(a, 0.02), tone[:, :, 0] / np.maximum(a, 0.02)
    # a spray is brighter at its tips than in its middle, and over a whole tree that would draw a net. only the leaf by leaf light stays
    grey /= np.maximum(soft(np.where(solid, grey, 0)) / np.maximum(soft(solid.astype(np.float32)), 1), 0.05)
    # the page expects a middle grey on average
    grey = np.clip(grey / grey[solid].mean() * 0.52, 0, 1)
    warm = 0.34 + 0.5 * np.clip(warm, 0, 1)
    # leaf colors run on into the empty space around them, or dark edges creep in from far away
    for v in (grey, warm):
        full, have = np.where(solid, v, 0), solid.astype(np.float32)
        for _ in range(24):
            around = sum(np.roll(full, s, x) for x in (0, 1) for s in (1, -1))
            count = sum(np.roll(have, s, x) for x in (0, 1) for s in (1, -1))
            fill = (have == 0) & (count > 0)
            full[fill], have[fill] = (around / np.maximum(count, 1))[fill], 1
        v[:] = np.where(solid, v, np.where(have > 0, full, 0.50))
    y, x = k // 2 * SIZE, k % 2 * SIZE
    sheet[y:y + SIZE, x:x + SIZE] = np.dstack((grey, warm, np.zeros_like(a), a))
    print("TILE", k, "covers", round(float(solid.mean()), 3))
# blender writes the first row at the bottom of a file, so it's turned over once more here
i = bpy.data.images.new("sheet", SIZE * 2, SIZE * 2, alpha=True, float_buffer=False)
i.colorspace_settings.name = "Non-Color"
i.alpha_mode = "CHANNEL_PACKED"
i.pixels.foreach_set(sheet[::-1].ravel())
i.filepath_raw, i.file_format = out, "WEBP"
i.save(quality=88)
