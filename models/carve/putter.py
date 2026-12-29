# putters. x runs from the heel to the toe, y up, z back from the face
import math
import sys

import numpy as np
from scipy import ndimage

from bake import bake, save
from paint import Art, Grain
from solid import Block, Sheet, both, join, ramp, rod, rounded

grain = Grain(9)
LOFT = math.tan(math.radians(3.5))


# a flat shape with height: d is the drawing seen from above, low and high are its floor and roof
def slab(d, y, low, high, edge):
    return both(both(d, y - high, edge), low - y, edge)


class Putter:
    def __init__(self, low, high, lie=70, foot=(-34.0, -6.0), top=75.0, step=0.34):
        lie = math.radians(lie)
        self.up = np.array([-math.cos(lie), math.sin(lie), 0.0])
        self.foot = np.array([foot[0], 0.0, foot[1]])
        self.rim = self.foot + self.up * top
        self.block = Block(low, (high[0], max(high[1], self.rim[1] + 4), high[2]), step)
        self.sheet = Sheet((low[0] - 4, low[2] - 6), (high[0] + 4, high[2] + 4), 0.2)

    def base(self, p, color, rough, metal):
        n = len(p)
        return {"color": np.tile(np.asarray(color, np.float32), (n, 1)), "metal": np.full(n, metal, np.float32), "rough": np.full(n, rough, np.float32), "coat": np.zeros(n, np.float32), "height": np.zeros(n, np.float32)}

    @staticmethod
    def over(paint, ink, color=None, rough=None, metal=None, height=0.0):
        ink = np.clip(np.asarray(ink, np.float32), 0, 1)
        if color is not None:
            paint["color"] += (np.asarray(color, np.float32) - paint["color"]) * ink[:, None]
        for k, v in (("rough", rough), ("metal", metal)):
            if v is not None:
                paint[k] += (v - paint[k]) * ink
        paint["height"] += height * ink

    def move(self):
        front = np.array([0.0, 0, -1])
        turn = np.stack([front, self.up, np.cross(front, self.up)]) * 0.001
        return turn, -turn @ self.rim

    def finish(self, name, field, look, out, count=30000):
        part = bake(self.block, ndimage.gaussian_filter(field.astype(np.float32), 0.45), look, count, 2048, weights={0: 0.7, 3: 0.7})
        print(name, save(f"{out}/{name}.glb", {"head": part}, self.move()) // 1024, "KB")


def newport2(out):
    k = Putter((-64, -2, -14), (63, 30, 32), foot=(-26.0, -4.5), top=74)
    b, s = k.block, k.sheet
    x2, z2 = np.broadcast_arrays(b.x[:, 0, :], b.z[:, 0, :])
    flat = lambda pts, r: s.read(s.outline(rounded(pts, r)), x2, z2)[:, None, :]
    W = 60.0
    # seen from above: a long bar that narrows a touch to the back, with crisp corners
    whole = flat([(-W, -3), (W, -3), (W, 13), (W - 3.5, 27.5), (-W + 3.5, 27.5), (-W, 13)], [0.8, 0.8, 3, 2.5, 2.5, 3])
    face = -(b.z - b.y * LOFT)
    rail = flat([(-W, -3), (W, -3), (W, 8.6), (-W, 8.6)], [0.8, 0.8, 0.8, 0.8])
    # the sole is a bit round from heel to toe and front to back
    sole = 0.0016 * b.x ** 2 / 2 + 0.006 * (b.z - 12) ** 2 / 2
    body = slab(rail, b.y, sole, 25.2, 0.7)
    body = np.minimum(body, slab(whole, b.y, sole, 6.0, 0.6))
    # heel and toe blocks in two steps, with a slope between the steps
    for sx in (1, -1):
        low = flat([(sx * 27, 4), (sx * W, 4), (sx * W, 13), (sx * (W - 3.5), 27.5), (sx * 31, 27.5), (sx * 27, 23)][::sx], 2.0)
        high = flat([(sx * 33.5, 4), (sx * W, 4), (sx * W, 13), (sx * (W - 1.6), 19.4), (sx * 36, 19.4), (sx * 33.5, 17)][::sx], 1.6)
        body = join(body, slab(low, b.y, 1.0, 11.6, 0.8), 0.6)
        body = join(body, slab(high, b.y, 1.0, 17.0, 0.8), 0.6)
    body = both(body, face, 0.5)
    # the weights in the sole
    spots = [(-44.0, 13.5), (44.0, 13.5)]
    # plumber's neck: a square post, a step to the front, then a round collar on the shaft's line
    post_x = -43.0
    y0 = 58.0
    sx_line = lambda y: k.foot[0] + k.up[0] / k.up[1] * y
    post = np.maximum(np.maximum(np.abs(b.x - (post_x + 0.0 * b.y)) - 4.6, np.abs(b.z - 6.6) - 4.4), np.maximum(20.0 - b.y, b.y - y0))
    post = both(np.maximum(np.abs(b.x - post_x) - 4.6, 18.0 - b.y), both(np.abs(b.z - 6.6) - 4.4, b.y - y0, 1.2), 1.2)
    step = both(np.abs(b.x - post_x - 1.0) - 4.8, both(np.abs(b.z - 1.0) - 9.2, np.abs(b.y - 53.5) - 4.7, 1.4), 1.4)
    collar = rod(b.x, b.y, b.z, k.foot + k.up * 53, k.rim, 6.1, 5.9)
    neck = join(join(post, step, 1.0), collar, 3.0)
    body = join(body, neck, 2.6)

    art = lambda: Art((-64, -8), (64, 34), 24)
    word = art().words("SCOTTY CAMERON", (0, 6.4), 2.5, "Arial.ttf", turn=0, wide=1.1, track=0.08).words("STYLE", (0, 17.8), 2.3, "Arial.ttf", wide=1.2, track=0.1).words("NEWPORT 2", (0, 22.4), 2.1, "Arial.ttf", wide=1.2, track=0.1)
    red = art().words("Studio", (0, 12.6), 3.5, FONT, index=2, outline=0.05)
    Wd, Rd = word.sheet(0.02), red.sheet(0.02)
    neck_art = Art((-60, 15), (-25, 62), 24).words("CAMERON", (post_x, 38.5), 3.2, "Arial.ttf", turn=90, track=0.05)
    Nk = neck_art.sheet(0.02)
    face_sheet = Sheet((-64, -2), (64, 30), 0.12)
    insert = face_sheet.outline(np.array([(-33, 8.5), (-28, 4.4), (28, 4.4), (33, 8.5), (33, 17), (28, 21), (-28, 21), (-33, 17)]))

    def look(p, n, side):
        x, y, z = p.T
        # misted steel: blasted, so it's soft and even
        paint = k.base(p, (0.60, 0.605, 0.61), 0.34, 1.0)
        paint["rough"] += 0.012 * grain.read(x + z, y + z, 0.2)
        paint["height"] += 0.0035 * grain.read(x + z * 0.7, y + z * 0.7, 0.16)
        # cutter marks on the flat tops
        flat_top = (n[:, 1] > 0.9) & (y > 5) & (y < 27)
        paint["height"] += 0.0035 * np.sin(z * 2 * np.pi / 0.55) * flat_top
        front = (z - y * LOFT < 0.25) & (y < 26)
        paint["height"] += 0.0035 * np.sin(y * 2 * np.pi / 0.6) * front
        # the insert, full of little linked cuts
        d = face_sheet.read(insert, x, y)
        ins = np.clip(-d / 0.15, 0, 1) * front
        k.over(paint, np.clip(1 - np.abs(d) / 0.22, 0, 1) * front, (0.10, 0.10, 0.10), rough=0.5, height=-0.1)
        row = np.floor(y / 1.75)
        u, v = (x + (row % 2) * 1.75) / 3.5 % 1 - 0.5, y / 1.75 % 1 - 0.5
        ring = np.abs(np.hypot(u * 1.9, v * 1.25) - 0.52)
        k.over(paint, np.clip((0.16 - ring) / 0.06, 0, 1) * ins, (0.20, 0.20, 0.205), rough=0.45, height=-0.07)
        # three red cups on the back of the rail
        wall = (n[:, 2] > 0.8) & (z > 7) & (z < 10) & (y > 6)
        for at in (-10.5, 0, 10.5):
            r = np.hypot(x - at, y - 14.6)
            k.over(paint, np.clip((4.1 - r) / 0.12, 0, 1) * wall, (0.45, 0.45, 0.45), rough=0.2)
            k.over(paint, np.clip((3.7 - r) / 0.12, 0, 1) * wall, (0.52, 0.006, 0.010), rough=0.16, metal=0, height=-0.5)
        # the sight line across the flange
        k.over(paint, (np.abs(x) < 0.62) & (n[:, 1] > 0.5) & (z > 9.5) & (y < 9), (0.006, 0.006, 0.006), rough=0.6, metal=0, height=-0.2)
        under = n[:, 1] < -0.6
        k.over(paint, word.read(Wd, x, z) * under, (0.02, 0.02, 0.02), rough=0.5, metal=0, height=-0.1)
        k.over(paint, red.read(Rd, x, z) * under, (0.50, 0.008, 0.012), rough=0.4, metal=0, height=-0.1)
        for at in spots:
            dx, dz = x - at[0], z - at[1]
            r, t = np.hypot(dx, dz), np.arctan2(dz, dx)
            k.over(paint, np.clip((8.6 - r) / 0.12, 0, 1) * under, (0.70, 0.70, 0.70), rough=0.16 + 0.05 * np.sin(r * 14))
            k.over(paint, np.clip(1 - np.abs(r - 8.6) / 0.25, 0, 1) * under, (0.03, 0.03, 0.03), rough=0.6, height=-0.25)
            hole = np.abs((t / (2 * np.pi) * 5) % 1 - 0.5) * 2 * np.pi / 5 * 5.6
            k.over(paint, np.clip((0.75 - np.hypot(hole, r - 5.6)) / 0.1, 0, 1) * under, (0.004, 0.004, 0.004), rough=0.8, height=-0.6)
        k.over(paint, neck_art.read(Nk, x, y) * (n[:, 2] > 0.8) * (y > 18), (0.30, 0.30, 0.305), rough=0.5, height=-0.12)
        return paint
    k.finish("newport2", body, look, out)


def spider(out):
    k = Putter((-54, -2, -12), (54, 30, 94), foot=(-24.5, 5.0), top=64, step=0.4)
    b, s = k.block, k.sheet
    x2, z2 = np.broadcast_arrays(b.x[:, 0, :], b.z[:, 0, :])
    mirror = lambda half: [*half, *[(-x, z) for x, z in reversed(half)]]
    read = lambda f: s.read(f, x2, z2)[:, None, :]
    shell = s.outline(rounded(mirror([(43.5, -3), (46, 2), (48.8, 14), (49.0, 26), (46, 42), (37, 61), (24, 87.5), (23.5, 89.7)]), [1, 6, 14, 14, 20, 20, 2, 2, 2, 2, 20, 20, 14, 14, 6, 1]))
    weights = [s.outline(rounded([(sx * 36.0, 62), (sx * 43.8, 68.5), (sx * 34.6, 88.2), (sx * 24.8, 88.2), (sx * 22, 80)][::sx], 1.2)) for sx in (1, -1)]
    side = [s.outline(rounded([(sx * 25, 14), (sx * 25, 45.5), (sx * 31.6, 54.2), (sx * 38.2, 35), (sx * 42.4, 17.5), (sx * 42.0, 14)][::sx], [1.5, 2, 1.5, 9, 4, 1.5][::sx])) for sx in (1, -1)]
    arc = [(20.4 * math.cos(a) * 1.0, 85.6 - 17.6 * math.sin(a)) for a in np.linspace(0.42, math.pi - 0.42, 24)]
    back = s.outline(np.vstack([arc, [(-17.4, 84.6), (17.4, 84.6)]]))
    path = s.outline(rounded(mirror([(11.4, -6), (11.4, 43.5), (25.8, 61.4), (20.2, 76)]), [0.5, 5, 1, 1, 1, 1, 5, 0.5]))
    roof = 24.5 - 0.05 * b.z
    sole = 0.0010 * b.x ** 2 / 2 + 8.0 * ramp(30, 95, b.z)
    body = slab(read(shell), b.y, sole, roof, 1.6)
    # the open frame: two windows at the sides and one at the back, and the wings a step lower than the middle
    for f in (*side, back):
        body = both(body, -read(f), 1.2)
    wing = 4.0 * ramp(-0.2, 2.6, read(path)) * ramp(6, 16, b.z)
    body = both(body, b.y - (roof - wing), 1.0)
    for f in weights:
        body = join(body, slab(read(f), b.y, sole + 0.6, 19.5, 1.0), 0.4)
    body = both(body, -(b.z - b.y * LOFT), 0.7)
    # a short slanted neck near the face
    bend = np.array([-27.0, 25.0, 8.0])
    neck = join(rod(b.x, b.y, b.z, np.array([-26.0, 12.0, 9.0]), bend, 5.6, 5.4, flat=False), rod(b.x, b.y, b.z, bend, k.foot + k.up * 42, 5.4, 5.6, flat=False), 3.0)
    neck = join(neck, rod(b.x, b.y, b.z, k.foot + k.up * 41.5, k.rim, 5.9), 1.0)
    body = join(body, neck, 2.0)

    art = lambda: Art((-54, -8), (54, 96), 16)
    word = art().words("SPIDER", (0, 24), 4.6, "Futura.ttc", index=2, wide=1.5, track=0.1).words("TOUR X", (0, 31.5), 2.8, "Futura.ttc", index=2, wide=1.4, track=0.12).words("TaylorMade", (0, 44), 2.6, "Futura.ttc", index=2, slant=-0.12)
    Wd = word.sheet(0.02)
    face_sheet = Sheet((-56, -2), (56, 30), 0.12)
    insert = face_sheet.outline(rounded([(-33, 4.0), (33, 4.0), (33, 20.5), (-33, 20.5)], 7.5))

    def look(p, n, side_of):
        x, y, z = p.T
        paint = k.base(p, (0.115, 0.115, 0.118), 0.36, 0.85)
        paint["rough"] += 0.015 * grain.read(x, z, 0.25)
        up = (n[:, 1] > 0.45) & (y > 8)
        # the wide white road down the middle, split by one black line
        w = np.clip(-s.read(path, x, z) / 0.15, 0, 1) * up * (y < 27)
        k.over(paint, w, (0.80, 0.80, 0.79), rough=0.34, metal=0)
        k.over(paint, w * np.clip((0.75 - np.abs(x)) / 0.12, 0, 1), (0.005, 0.005, 0.005), rough=0.5)
        for f in weights:
            d = s.read(f, x, z)
            on = np.clip(-d / 0.15, 0, 1) * (z > 60)
            k.over(paint, on, (0.095, 0.095, 0.098), rough=0.42)
            rib = np.clip((0.22 - np.abs((x * np.sign(x) * 0.42 - z * 0.9) / 1.0 % 1 - 0.5)) / 0.08, 0, 1)
            k.over(paint, rib * np.clip((-d - 1.3) / 0.2, 0, 1) * up, (0.055, 0.055, 0.057), rough=0.5, height=-0.12)
        # white grooved insert
        front = z - y * LOFT < 0.3
        d = face_sheet.read(insert, x, y)
        k.over(paint, np.clip(-d / 0.15, 0, 1) * front, (0.78, 0.78, 0.77), rough=0.45, metal=0)
        cut = np.clip((0.26 - np.abs(y / 1.9 % 1 - 0.5)) / 0.08, 0, 1) * np.clip((-d - 1.6) / 0.2, 0, 1) * front
        k.over(paint, cut, (0.42, 0.42, 0.43), rough=0.4, metal=0.6, height=-0.14)
        # blue plate underneath
        under = (n[:, 1] < -0.5) & (y < 16)
        k.over(paint, under * 1.0, (0.012, 0.055, 0.19), rough=0.30, metal=0.7)
        k.over(paint, word.read(Wd, x, z) * under, (0.78, 0.78, 0.77), rough=0.35, metal=0)
        # the neck is black like the shaft
        q = p - k.foot
        far = q @ k.up
        off = np.linalg.norm(q - far[:, None] * k.up, axis=1)
        k.over(paint, ((off < 9) & (y > 25.4)) * 1.0, (0.012, 0.012, 0.013), rough=0.22, metal=0.3)
        return paint
    k.finish("spider-tour-x", body, look, out)


def df3(out):
    k = Putter((-55, -2, -8), (55, 30, 100), lie=69, foot=(5.8, 33.0), top=44, step=0.42)
    b, s = k.block, k.sheet
    x2, z2 = np.broadcast_arrays(b.x[:, 0, :], b.z[:, 0, :])
    read = lambda f: s.read(f, x2, z2)[:, None, :]
    # a bar at the face, a waist, then a round body with a big hole through it
    bar = s.outline(rounded([(-39.5, -3), (39.5, -3), (39.5, 1), (50, 11.5), (50, 17), (38, 19.5), (-38, 19.5), (-50, 17), (-50, 11.5), (-39.5, 1)], [1, 1, 1, 3, 2.5, 3, 3, 2.5, 3, 1]))
    arc = [(46.5 * math.sin(a), 48.5 + 46.5 * math.cos(a)) for a in np.linspace(-1.15, 1.15, 40)]
    body2 = s.outline(rounded([(-23, 10), (-21.5, 26), *arc, (21.5, 26), (23, 10)], [1, 9] + [0.5] * 40 + [9, 1]))
    hole = np.hypot(b.x, b.z - 63.0) - 19.2
    sole = 0.0012 * b.x ** 2 / 2 + 0.0016 * (b.z - 40) ** 2 / 2
    face = -(b.z - b.y * LOFT)
    tail = 15.5 - 0.055 * np.clip(b.z - 20, 0, None)
    # a crescent step behind the hole
    moon = np.hypot(b.x, b.z - 53.0)
    tail = tail - 1.6 * ramp(33.4, 34.2, moon) * ramp(40, 52, b.z)
    solid = join(slab(read(bar), b.y, sole, 24.0 - 0.10 * b.z, 0.9), slab(read(body2), b.y, sole, tail, 0.9), 5.0)
    solid = both(solid, -hole, 1.0)
    solid = both(solid, face, 0.5)
    # the shaft goes straight into the waist on a small riser
    solid = join(solid, rod(b.x, b.y, b.z, k.foot + k.up * 8, k.rim, 5.4, 4.9), 4.0)
    art = lambda: Art((-55, -8), (55, 100), 16)
    word = art().words("DF3", (0, 31), 5.4, "Futura.ttc", index=2, wide=1.2).words("L.A.B. GOLF", (0, 9), 2.6, "Futura.ttc", index=0, wide=1.2, track=0.08)
    Wd = word.sheet(0.02)
    spots = [(sx * a, c) for sx in (1, -1) for a, c in ((42, 10.5), (30.5, 10.5), (28, 53.5), (29.5, 71))]

    def look(p, n, side):
        x, y, z = p.T
        # fine blasted black anodizing
        paint = k.base(p, (0.020, 0.0195, 0.019), 0.46, 0.35)
        paint["rough"] += 0.015 * grain.read(x + z, y + z, 0.2)
        paint["height"] += 0.003 * grain.read(x + z * 0.7, y + z * 0.7, 0.16)
        up = (n[:, 1] > 0.6) & (y > 14)
        bar_line = (np.abs(z - 2.6) < 0.75) & (np.abs(x) < 19)
        stem = (np.abs(x) < 0.75) & (z > 2.6) & (z < 20.5)
        k.over(paint, (bar_line | stem) & up, (0.84, 0.84, 0.83), rough=0.45, metal=0, height=-0.06)
        front = (z - y * LOFT < 0.25) & (y < 24)
        paint["height"] += 0.010 * np.sin(y * 2 * np.pi / 1.1) * front
        under = n[:, 1] < -0.6
        k.over(paint, word.read(Wd, x, z) * under, (0.70, 0.70, 0.70), rough=0.4, metal=0)
        for at in spots:
            r, t = np.hypot(x - at[0], z - at[1]), np.arctan2(z - at[1], x - at[0])
            k.over(paint, np.clip((5.2 - r) / 0.12, 0, 1) * under, (0.62, 0.62, 0.62), rough=0.2, metal=1)
            k.over(paint, np.clip(1 - np.abs(r - 5.2) / 0.25, 0, 1) * under, (0.01, 0.01, 0.01), rough=0.6, metal=0, height=-0.2)
            k.over(paint, np.clip((1.7 + 0.35 * np.cos(6 * t) - r) / 0.12, 0, 1) * under, (0.004, 0.004, 0.004), rough=0.8, metal=0, height=-0.5)
        return paint
    k.finish("df3", solid, look, out)


# the bar shape blade putters share: a tall rail behind the face, a low shelf, heel and toe blocks in two steps, and a post that steps the shaft forward
def bar(k, W=60.0, soft=1.0, back=27.5):
    b, s = k.block, k.sheet
    x2, z2 = np.broadcast_arrays(b.x[:, 0, :], b.z[:, 0, :])
    flat = lambda pts, r: s.read(s.outline(rounded(pts, r)), x2, z2)[:, None, :]
    whole = flat([(-W, -3), (W, -3), (W, 13), (W - 1.5, back), (-W + 1.5, back), (-W, 13)], [0.8, 0.8, 3, 6 * soft, 6 * soft, 3])
    rail = flat([(-W, -3), (W, -3), (W, 9.4), (-W, 9.4)], 0.8)
    sole = 0.0016 * b.x ** 2 / 2 + 0.006 * (b.z - 12) ** 2 / 2
    body = slab(rail, b.y, sole, 25.6, 0.9 * soft)
    body = np.minimum(body, slab(whole, b.y, sole, 6.4, 1.2 * soft))
    for sx in (1, -1):
        low = flat([(sx * 31, 4), (sx * W, 4), (sx * W, 13), (sx * (W - 1.5), back), (sx * 36, back), (sx * 31, 21)][::sx], [2, 0.8, 3, 6 * soft, 3, 2][::sx])
        high = flat([(sx * 30.5, 4), (sx * W, 4), (sx * W, 13), (sx * (W - 0.6), 18.6), (sx * 33, 18.6), (sx * 30.5, 15)][::sx], 1.6)
        body = join(body, slab(low, b.y, 1.0, 10.6, 1.8 * soft), 1.4)
        body = join(body, slab(high, b.y, 1.0, 17.6, 1.6 * soft), 2.4)
    return both(body, -(b.z - b.y * LOFT), 0.5)


def pld_anser(out):
    k = Putter((-64, -2, -14), (63, 30, 32), foot=(-26.0, -4.5), top=76)
    b = k.block
    body = bar(k, W=59.0, soft=1.25)
    # the neck: a slim post, a step, and a fat collar on the shaft's line
    post_x = -41.5
    post = both(np.maximum(np.abs(b.x - post_x) - 4.3, 18.0 - b.y), both(np.abs(b.z - 7.0) - 4.4, b.y - 59, 1.4), 1.6)
    step = both(np.abs(b.x - post_x - 1.0) - 4.6, both(np.abs(b.z - 1.4) - 9.4, np.abs(b.y - 54.6) - 4.4, 1.6), 1.6)
    collar = rod(b.x, b.y, b.z, k.foot + k.up * 53, k.rim, 6.6, 6.4)
    body = join(body, join(join(post, step, 1.4), collar, 3.4), 3.0)

    pld = Art((-64, -2), (64, 30), 24).words("PLD", (-48.5, 14.5), 4.6, "Futura.ttc", turn=0, wide=1.35)
    back = Art((-64, -2), (64, 30), 24).words("PING", (0, 18.2), 6.0, "Arial Black.ttf", turn=0, wide=1.12)
    tiny = Art((-64, -2), (64, 30), 24).words("PUTTING LAB DESIGN", (0, 11.6), 1.7, "Arial.ttf", turn=0, wide=1.2, track=0.2)
    under = Art((-64, -8), (64, 34), 24).words("ANSER", (47, 22), 2.7, "Futura.ttc", turn=0, wide=1.5, track=0.12)
    P, B, T, U = (a.sheet(0.02) for a in (pld, back, tiny, under))
    white = (0.80, 0.80, 0.78)

    def look(p, n, side):
        x, y, z = p.T
        # a dark matte finish over milled steel
        paint = k.base(p, (0.040, 0.041, 0.040), 0.42, 0.85)
        paint["rough"] += 0.02 * grain.read(x + z, y + z, 0.2)
        paint["height"] += 0.0025 * grain.read(x + z * 0.7, y + z * 0.7, 0.16)
        flat_top = (n[:, 1] > 0.9) & (y > 5) & (y < 27)
        paint["height"] += 0.003 * np.sin(z * 2 * np.pi / 0.55) * flat_top
        # deep milling: two sets of arcs that cross into little diamonds
        front = (z - y * LOFT < 0.3) & (y < 26)
        plain = np.clip((np.abs(x + 48.5) - 8.6) / 0.2, 0, 1)
        for sx in (1, -1):
            arc = np.hypot(x - sx * 95, y + 40) * 2 * np.pi / 1.45
            paint["height"] -= 0.055 * np.clip(np.sin(arc), 0, 1) * front * plain
        cut = np.clip(np.sin(np.hypot(x - 95, y + 40) * 2 * np.pi / 1.45), 0, 1) * np.clip(np.sin(np.hypot(x + 95, y + 40) * 2 * np.pi / 1.45), 0, 1)
        paint["color"] *= (1 - 0.45 * cut * front * plain)[:, None]
        # the letters are mirrored for whoever looks at the face, since that's from the other side
        k.over(paint, pld.read(P, -97 - x, y) * front, white, rough=0.5, metal=0, height=-0.1)
        wall = (n[:, 2] > 0.8) & (z > 8) & (z < 11) & (y > 6)
        k.over(paint, back.read(B, x, y) * wall, white, rough=0.5, metal=0, height=-0.12)
        k.over(paint, tiny.read(T, x, y) * wall, (0.012, 0.012, 0.012), rough=0.6, height=-0.1)
        k.over(paint, (np.abs(x) < 0.75) & (n[:, 1] > 0.5) & (z > 10.4) & (y < 9), white, rough=0.55, metal=0, height=-0.15)
        k.over(paint, under.read(U, x, z) * (n[:, 1] < -0.6), white, rough=0.5, metal=0, height=-0.1)
        return paint
    k.finish("pld-anser", body, look, out)


FONT = "/System/Library/Fonts/Supplemental/SnellRoundhand.ttc"
HEADS = {"newport2": newport2, "spider-tour-x": spider, "df3": df3, "pld-anser": pld_anser}

if __name__ == "__main__":
    # a folder, then the names to carve. all of them without any
    for name in sys.argv[2:] or HEADS:
        HEADS[name](sys.argv[1])
