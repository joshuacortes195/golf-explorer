# all the surfaces: metal, paint, rubber, carbon. the small textures are drawn here with plain math
import bpy
import numpy as np


def image(name, rgb, data=False):
    # makes a blender image from a numpy picture (row 0 is the bottom)
    h, w = rgb.shape[:2]
    img = bpy.data.images.new(name, w, h, alpha=False, is_data=data)
    img.pixels.foreach_set(np.dstack([rgb, np.ones((h, w))]).astype(np.float32).ravel())
    img.pack()
    return img


def bumps_to_normals(height, strength):
    # turns a height picture that repeats into a normal map
    dx = (np.roll(height, -1, 1) - np.roll(height, 1, 1)) * strength
    dy = (np.roll(height, -1, 0) - np.roll(height, 1, 0)) * strength
    n = np.dstack([-dx, -dy, np.ones_like(height)])
    return n / np.linalg.norm(n, axis=2, keepdims=True) * 0.5 + 0.5


def grip_texture():
    # rows of small raised diamonds with a fine line between them, like a cord style grip
    n = 128
    y, x = np.mgrid[0:n, 0:n] / n
    a, b = (x + y) * 4 % 1, (x - y) * 4 % 1
    ridge = np.minimum(np.abs(a - 0.5), np.abs(b - 0.5))
    height = np.clip(ridge * 7, 0, 1)
    return bumps_to_normals(height, 0.9)


def carbon_texture():
    # over two, under two weave
    n = 64
    y, x = np.mgrid[0:n, 0:n]
    cx, cy = x // 16, y // 16
    over = (cx + cy) % 4 < 2
    across = np.where(over, (y % 16) / 16, (x % 16) / 16)
    shine = 0.55 + 0.45 * np.sin(across * np.pi)
    c = np.where(over, 0.17, 0.08) * shine
    return np.dstack([c, c, c * 1.06])


def milled_texture():
    # fine curved cutter marks like a milled putter face
    n = 128
    y, x = np.mgrid[0:n, 0:n] / n
    return bumps_to_normals(0.5 + 0.5 * np.sin((y * 10 + 0.12 * np.sin(x * 2 * np.pi)) * 2 * np.pi), 0.55)


def make(name, color, metal=0.0, rough=0.5, coat=0.0, texture=None, normal=None, strength=1.0, two_sided=False, soft=0.0):
    # one glTF friendly material
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    m.use_backface_culling = not two_sided
    tree = m.node_tree
    p = tree.nodes["Principled BSDF"]
    p.inputs["Base Color"].default_value = (*color, 1)
    p.inputs["Metallic"].default_value = metal
    p.inputs["Roughness"].default_value = rough
    p.inputs["Coat Weight"].default_value = coat
    p.inputs["Coat Roughness"].default_value = 0.06
    # soft gives cloth its slight glow at the edges
    p.inputs["Sheen Weight"].default_value = soft
    p.inputs["Sheen Roughness"].default_value = 0.5
    m.diffuse_color = (*color, 1)
    if texture:
        t = tree.nodes.new("ShaderNodeTexImage")
        t.image = texture
        t.location = (-500, 300)
        tree.links.new(t.outputs["Color"], p.inputs["Base Color"])
    if normal:
        t = tree.nodes.new("ShaderNodeTexImage")
        t.image = normal
        t.location = (-700, -200)
        nm = tree.nodes.new("ShaderNodeNormalMap")
        nm.inputs["Strength"].default_value = strength
        nm.location = (-350, -200)
        tree.links.new(t.outputs["Color"], nm.inputs["Color"])
        tree.links.new(nm.outputs["Normal"], p.inputs["Normal"])
    return m


def library():
    # the full shelf of materials. a club only keeps the ones it uses
    return {
        "chrome": make("polished steel", (0.80, 0.81, 0.82), 1, 0.12),
        "satin": make("satin steel", (0.66, 0.67, 0.68), 1, 0.30),
        "blast": make("blasted steel", (0.50, 0.51, 0.52), 1, 0.48),
        "groove": make("groove", (0.05, 0.05, 0.055), 0.6, 0.6),
        "titanium": make("brushed titanium", (0.42, 0.42, 0.43), 1, 0.36),
        "dark": make("dark metal", (0.15, 0.155, 0.165), 1, 0.33),
        "black": make("satin black", (0.016, 0.017, 0.019), 0, 0.38, coat=0.3),
        "gloss": make("gloss black", (0.010, 0.011, 0.013), 0, 0.25, coat=1.0),
        "carbon": make("carbon", (0.1, 0.1, 0.1), 0.2, 0.42, coat=1.0, texture=image("carbon", carbon_texture())),
        "graphite": make("painted graphite", (0.022, 0.024, 0.028), 0.1, 0.30, coat=0.8),
        "accent": make("accent paint", (0.02, 0.24, 0.20), 0.1, 0.35, coat=0.6),
        "white": make("white paint", (0.86, 0.86, 0.84), 0, 0.4),
        "grip": make("grip rubber", (0.022, 0.022, 0.024), 0, 0.78, normal=image("grip bumps", grip_texture(), True)),
        "rubber": make("plain rubber", (0.022, 0.022, 0.024), 0, 0.70),
        "milled": make("milled face", (0.34, 0.345, 0.36), 1, 0.36,
                       normal=image("milled lines", milled_texture(), True), strength=0.6),
        "wood": make("tee wood", (0.72, 0.50, 0.28), 0, 0.55),
        "pole": make("flagstick paint", (0.86, 0.80, 0.42), 0, 0.35, coat=0.4),
        "cloth": make("flag cloth", (0.70, 0.03, 0.027), 0, 0.95, two_sided=True, soft=0.12),
        "hem": make("flag hem", (0.50, 0.018, 0.016), 0, 0.95, two_sided=True, soft=0.12),
        "liner": make("white liner", (0.84, 0.84, 0.82), 0, 0.35, coat=0.3),
        "soil": make("soil", (0.085, 0.055, 0.032), 0, 0.95),
        "ball": make("ball paint", (0.88, 0.88, 0.87), 0, 0.28, coat=0.6),
    }
