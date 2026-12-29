# drivers, fairways and hybrids. x runs from the heel to the toe, y up, z back from the face
import math
import sys

import numpy as np
from scipy import ndimage, sparse
from scipy.sparse.linalg import spsolve

from bake import bake, save
from paint import Art, Grain, weave
from solid import Block, Sheet, both, curve, join, ramp, rod, rounded

grain = Grain(5)
BLACK = np.array([0.012, 0.012, 0.013])


# a dome over any outline: 0 at the edge and 1 at the peak, round like a soap film, so there's never a ridge
def dome(d, step):
    inside = d < 0
    n = np.full(d.shape, -1)
    n[inside] = np.arange(inside.sum())
    me = n[inside]
    rows, cols, vals = [me], [me], [np.full(len(me), 4.0)]
    for ax, by in ((0, 1), (0, -1), (1, 1), (1, -1)):
        other = np.roll(n, -by, axis=ax)[inside]
        ok = other >= 0
        rows.append(me[ok]); cols.append(other[ok]); vals.append(np.full(ok.sum(), -1.0))
    a = sparse.csr_matrix((np.concatenate(vals), (np.concatenate(rows), np.concatenate(cols))), shape=(len(me), len(me)))
    out = np.zeros(d.shape, np.float32)
    out[inside] = spsolve(a.tocsc(), np.ones(len(me)))
    # keeps going down outside, so the edge has a slope to read
    peak = out.max()
    edge = -d[~inside] * step * 0.0
    out[~inside] = edge
    return out / peak


class Wood:
    # width and depth of the head, how tall, where the widest seam runs front and back, and how the face curves
    def __init__(self, width=123, depth=117, tall=62, face_wide=112, loft=10.5, lie=58, seam=(27, 25), front=13, step=0.42, bulge=305, roll=280, hosel=(-45, 15, 78), hosel_r=6.4, skew=0.0):
        self.__dict__.update(width=width, depth=depth, tall=tall, loft=math.radians(loft), lie=math.radians(lie), seam=seam, step=step, bulge=bulge, roll=roll, hosel_r=hosel_r)
        w, d = width / 2, depth
        self.w = w
        # a skewed pear: toe bulges, heel runs in a flatter line back
        self.edge = curve([(-w * 0.66, -front * 0.95), (0, -front * 1.12), (w * 0.62, -front), (w * 0.94, 8), (w * 1.02, d * 0.30), (w * 0.93, d * 0.56), (w * 0.66, d * 0.82),
                           (w * 0.26, d * 0.975), (-w * 0.14, d * 0.985), (-w * 0.52, d * 0.86), (-w * 0.82, d * 0.62), (-w * 0.97, d * 0.34), (-w * 0.97, d * 0.08)], 400)
        self.sheet = Sheet((-w - 12, -front - 12), (w + 12, d + 10), 0.5)
        self.out = self.sheet.outline(self.edge)
        self.dome = dome(self.out, 0.5)
        hx, hz, top = hosel
        self.up = np.array([-math.cos(self.lie), math.sin(self.lie), 0.0])
        self.foot = np.array([hx, 0.0, hz])
        self.rim = self.foot + self.up * top
        self.block = Block((min(-w - 4, self.rim[0] - 9), -6, -8), (w + 4, max(tall + 4, self.rim[1] + 6), d + 4), step)

    # where the face is at each spot, leaned back and curved both ways
    def face(self, x, y):
        m = self.tall * 0.5
        return (y - m) * math.tan(self.loft) + x ** 2 / (2 * self.bulge) + (y - m) ** 2 / (2 * self.roll)

    def round(self, x, z):
        return np.sqrt(np.clip(self.sheet.read(self.dome, x, z), 0, 1))

    def seam_at(self, z):
        return self.seam[0] + (self.seam[1] - self.seam[0]) * ramp(0, self.depth, z)

    # the crown and the sole as two height maps that meet at the seam
    def crown(self, x, z):
        r = self.round(x, z)
        up = (self.tall - self.seam_at(z)) * (1 - 0.10 * ramp(self.depth * 0.3, self.depth, z))
        return self.seam_at(z) + up * 1.0 * np.clip(r, 0, 1) ** 0.94 + 2.2 * (x / self.w) * r

    def sole(self, x, z):
        r = self.round(x, z)
        # flatter than the crown: it gets down fast and then stays there, and lifts at the back
        fall = np.clip(r * 1.28, 0, None)
        fall = fall / (1 + fall ** 5) ** 0.2
        return self.seam_at(z) * (1 - fall * 1.035) + 5.0 * ramp(self.depth * 0.45, self.depth * 1.0, z) * fall

    def carve(self, lift=None, dip=None, seam_round=2.0, face_round=1.5, melt=13.0, extra=None):
        b = self.block
        x2, z2 = np.broadcast_arrays(b.x[:, 0, :], b.z[:, 0, :])
        top, low = self.crown(x2, z2), self.sole(x2, z2)
        # lift adds to the crown, dip pushes the sole in
        top = top + (lift(x2, z2) if lift else 0)
        low = low + (dip(x2, z2) if dip else 0)
        inside = self.sheet.read(self.out, x2, z2)

        def field(h, sign):
            gx, gz = np.gradient(h, b.step)
            return ((b.y - h[:, None, :]) * sign / np.sqrt(1 + np.clip(gx ** 2 + gz ** 2, 0, 30))[:, None, :]).astype(np.float32)
        body = both(field(top, 1), field(low, -1), seam_round)
        body = np.maximum(body, inside[:, None, :])
        face = self.face(b.x, b.y) - b.z
        body = both(body, face, face_round)
        # the hosel goes on after the face is cut, it sits a bit behind it and melts into the crown
        hosel = rod(b.x, b.y, b.z, self.foot + self.up * (30 if self.tall > 50 else 15), self.rim, self.hosel_r)
        body = join(body, hosel, melt)
        if extra:
            body = extra(body)
        # a last light blur takes the stairs out of the height maps
        return ndimage.gaussian_filter(body.astype(np.float32), 0.8)

    def blank(self, p, color=BLACK, rough=0.3, coat=0.0, metal=0.0):
        n = len(p)
        return {"color": np.tile(color, (n, 1)).astype(np.float32), "metal": np.full(n, metal, np.float32), "rough": np.full(n, rough, np.float32), "coat": np.full(n, coat, np.float32), "height": np.zeros(n, np.float32)}

    @staticmethod
    def over(paint, ink, color=None, rough=None, metal=None, coat=None, height=0.0):
        ink = np.clip(np.asarray(ink, np.float32), 0, 1)
        if color is not None:
            c = np.asarray(color, np.float32)
            paint["color"] += (c - paint["color"]) * ink[:, None]
        for k, v in (("rough", rough), ("metal", metal), ("coat", coat)):
            if v is not None:
                paint[k] += (v - paint[k]) * ink
        paint["height"] += height * ink

    # carbon cloth under a satin or gloss coat
    def carbon(self, paint, ink, a, b, cell, dark, light, rough=0.42, coat=0.0, twill=False):
        over, high = weave(a, b, cell, twill)
        c = np.where(over[:, None], light, dark) * (0.62 + 0.38 * high)[:, None]
        self.over(paint, ink, c, rough=np.where(over, rough, rough + 0.12), metal=0.35, coat=coat)
        paint["height"] += 0.012 * high * ink * (1 - coat)

    # the spots that belong to the hosel
    def neck(self, p, fat=1.35):
        q = p - self.foot
        d = q @ self.up
        return (np.linalg.norm(q - d[:, None] * self.up, axis=1) < self.hosel_r * fat) & (d > min(38, self.tall * 0.72))

    def move(self):
        front = np.array([0.0, 0, -1])
        toe = np.cross(front, self.up)
        turn = np.stack([front, self.up, toe]) * 0.001
        return turn, -turn @ self.rim

    def finish(self, name, field, look, out, count=30000, size=2048):
        part = bake(self.block, field, look, count, size, front=(0.9, 1.25, 1.0), weights={0: 0.6, 3: 0.6, 2: 0.6, 5: 1.25})
        print(name, save(f"{out}/{name}.glb", {"head": part}, self.move()) // 1024, "KB")


# a round weight with a star socket, drawn from its middle: d is how far out, turn is which way
def screw(w, paint, x, z, at, r, ring=(0.03, 0.03, 0.032), face=(0.10, 0.10, 0.105), text=True):
    dx, dz = x - at[0], z - at[1]
    d, t = np.hypot(dx, dz), np.arctan2(dz, dx)
    edge = lambda a, b=0.12: np.clip((a - d) / b + 0.5, 0, 1)
    w.over(paint, edge(r), ring, rough=0.35, metal=0.6, coat=0)
    w.over(paint, edge(r - 0.7) * (1 - edge(r - 1.0)), (0.005, 0.005, 0.005), rough=0.7)
    w.over(paint, edge(r - 1.0), face, rough=0.28, metal=1)
    w.over(paint, edge(r * 0.56) * (1 - edge(r * 0.52)), (0.02, 0.02, 0.02), rough=0.5)
    # three thin marks round the rim
    arc = (np.abs((t / (2 * np.pi) * 3) % 1 - 0.5) > 0.36) & (np.abs(d - r * 0.72) < 0.13)
    if text:
        w.over(paint, arc * 1.0, (0.75, 0.75, 0.74), rough=0.5, metal=0)
    star = r * (0.27 + 0.055 * np.cos(6 * t))
    hole = np.clip((star - d) / 0.15 + 0.5, 0, 1)
    w.over(paint, hole, (0.004, 0.004, 0.004), rough=0.8, metal=0.3, height=-0.9)


def qi4d(out):
    w = Wood(width=124, depth=117, tall=62, loft=10.5, lie=58)
    s, D = w.sheet, w.depth
    x0 = 3.0
    # the blue ring round the tail, wide in the middle where two weights sit side by side
    ring_in = np.vstack([[(w.w * 0.96, 30)], [(w.w * 0.93, 40), (w.w * 0.78, 62), (w.w * 0.50, 84), (24 + x0, 95), (19 + x0, 87.0), (12 + x0, 82.0), (-12 + x0, 82.0), (-19 + x0, 87.0), (-24 + x0, 95), (-w.w * 0.52, 80), (-w.w * 0.78, 58), (-w.w * 0.92, 36)], [(-w.w * 0.95, 28)], [(-90, 28), (-90, -40), (90, -40), (90, 30)]])
    inner = s.outline(rounded(ring_in, 3.0))
    bar = s.outline(rounded([(-90, -40), (90, -40), (90, 15), (43, 17), (27, 21), (14, 24), (-10, 24), (-22, 21), (-36, 17), (-90, 15)], 5.0))
    shield = s.outline(rounded([(-10 + x0, 35), (10 + x0, 35), (16.5 + x0, 41), (13 + x0, 60), (4 + x0, 68), (-4 + x0, 68), (-13 + x0, 60), (-16.5 + x0, 41)], 3.0))
    fins = [s.outline(rounded([(sx * 13.5 + x0, 79), (sx * 24 + x0, 92), (sx * 42 + x0, 80), (sx * 23.5 + x0, 57)], 1.5)) for sx in (1, -1)]
    tips = [s.outline(np.array([(sx * 22.8 + x0, 55.6), (sx * 26.4 + x0, 61.0), (sx * 22.2 + x0, 46.5)])) for sx in (1, -1)]
    ribs = [s.outline(rounded([(sx * 32 + x0, 34), (sx * 40 + x0, 38), (sx * 46 + x0, 62), (sx * 40 + x0, 66)], 3.0)) for sx in (1, -1)]
    weights = [((-7.6 + x0, 92.5), 6.4), ((7.6 + x0, 92.5), 6.4), ((-31, 17.5), 5.6), ((37, 17.5), 5.6)]

    def dip(x, z):
        ring = s.read(inner, x, z)
        h = -1.5 * ramp(-0.4, 1.6, ring)
        h = h - 0.9 * ramp(0.4, -1.6, s.read(bar, x, z))
        h = h + 1.3 * ramp(0.2, -1.8, s.read(shield, x, z))
        for f in fins:
            h = h + 1.5 * ramp(0.3, -7.0, s.read(f, x, z))
        for r in ribs:
            h = h + 1.4 * ramp(0.4, -5.0, s.read(r, x, z))
        for at, r in weights:
            d = np.hypot(x - at[0], z - at[1])
            h = h + 0.7 * ramp(r + 0.7, r + 0.2, d)
        return h.astype(np.float32)

    def extra(f):
        b = w.block
        # the slot behind the face
        slot = np.maximum(np.abs(b.z - 12.5 - b.x ** 2 / 500) - 1.15, np.maximum(np.abs(b.x - 2) - 27, b.y - 9))
        return np.maximum(f, -slot)
    field = w.carve(dip=dip, extra=extra)

    art = lambda flip=False: Art((-66, -14), (66, 120), 16, flip)
    # the sole reads right when you hold the club upside down, face away from you
    big = art().words("Qi4D", (-30, 37), 5.6, "Futura.ttc", turn=212, wide=1.45, slant=0.12, index=2)
    brand = art().words("TaylorMade", (x0, 46), 2.7, "Futura.ttc", turn=180, index=2, slant=0.15)
    tiny = art().words("SPEED POCKET", (2, 19.5), 1.7, "Arial Bold.ttf", turn=180, wide=1.3, track=0.12).words("CARBON TWIST FACE", (x0, 74.5), 1.35, "Arial.ttf", turn=180, track=0.15)
    big_i, brand_i, tiny_i = big.sheet(0.02), brand.sheet(0.02), tiny.sheet(0.02)
    loft = Art((-66, -5), (66, 60), 16).words("10.5", (0, 0), 1, "Arial.ttf")
    crown_mark = art().words("Qi4D", (2, 4.4), 1.6, "Futura.ttc", index=2, wide=1.35, turn=180)
    crown_i = crown_mark.sheet(0.02)
    mid = 31.0
    dark, light, blue = np.array([0.012, 0.0105, 0.009]), np.array([0.046, 0.041, 0.035]), np.array([0.022, 0.052, 0.078])

    def look(p, n, side):
        x, y, z = p.T
        paint = w.blank(p, BLACK, 0.18, 0.0)
        paint["rough"] += 0.015 * grain.read(x, z + y, 0.5)
        out_d = -s.read(w.out, x, z)
        face = (z - w.face(x, y) < 1.1) & ~w.neck(p, 2.2)
        neck = w.neck(p)
        above = y > w.seam_at(z) + 0.4
        top = above & ~face & ~neck
        under = ~above & ~face
        # crown: brown black satin carbon from a line behind the face to the tail
        line = 7.0 + x ** 2 / 420
        body = np.clip((z - line) / 0.25, 0, 1) * top
        w.carbon(paint, body, x, z, 1.15, dark, light)
        w.over(paint, np.clip(1 - np.abs(z - line) / 0.16, 0, 1) * top * body * 0 + 0, None)
        # fine white ticks along the back edge
        around = np.arctan2(z - D * 0.42, x) * 62
        band = np.clip(1 - np.abs(out_d - 3.0) / 1.0, 0, 1) > 0.05
        ticks = band & (np.abs(around / 0.85 % 1 - 0.5) < 0.17) & top & (z > 34)
        w.over(paint, ticks * 0.8, (0.42, 0.42, 0.41), rough=0.5, metal=0, coat=0)
        w.over(paint, crown_mark.read(crown_i, x, z) * top * (z < 12), (0.6, 0.6, 0.6), rough=0.3, metal=0.8)

        # sole
        ring = s.read(inner, x, z)
        w.carbon(paint, np.clip(-ring / 0.2, 0, 1) * under, x, z, 1.25, dark, light, rough=0.40)
        w.over(paint, np.clip(ring / 0.2, 0, 1) * under, blue, rough=0.34, metal=0.55, coat=0)
        w.over(paint, np.clip(-s.read(bar, x, z) / 0.2, 0, 1) * under, BLACK * 0.8, rough=0.13, metal=0, coat=0)
        for f, t in zip(fins, tips):
            d = s.read(f, x, z)
            w.over(paint, np.clip(-d / 0.2, 0, 1) * under, (0.022, 0.022, 0.024), rough=0.4, metal=0.2)
            lines = np.clip((0.20 - np.abs(((x * 0.94 + z * 0.34) / 1.02) % 1 - 0.5)) / 0.08, 0, 1)
            w.over(paint, lines * np.clip((-d - 0.8) / 0.2, 0, 1) * under, (0.30, 0.31, 0.32), rough=0.35, metal=0.7, height=0.05)
            w.over(paint, np.clip(-s.read(t, x, z) / 0.15, 0, 1) * under, (0.86, 0.22, 0.012), rough=0.35, metal=0)
        w.over(paint, big.read(big_i, x, z) * under, (0.72, 0.72, 0.72), rough=0.22, metal=0.9, height=0.05)
        w.over(paint, brand.read(brand_i, x, z) * under, (0.72, 0.72, 0.72), rough=0.2, metal=0.9, height=0.05)
        w.over(paint, tiny.read(tiny_i, x, z) * under, (0.20, 0.20, 0.205), rough=0.3, metal=0.4)
        for at, r in weights:
            near = under & (np.hypot(x - at[0], z - at[1]) < r + 1)
            part = {k: v[near] for k, v in paint.items()}
            screw(w, part, x[near], z[near], at, r)
            for k in paint:
                paint[k][near] = part[k]

        # face: a satin black skin, a brick pattern in the middle, three short white lines each side
        w.over(paint, face * 1.0, (0.017, 0.017, 0.018), rough=0.36, metal=0.3, coat=0)
        f = y - mid
        half = 21.0 - 0.10 * f
        rim = np.clip((-s.read(w.out, x, z * 0) ) / 5, 0, 1)
        center = np.clip((half - np.abs(x)) / 0.2, 0, 1) * face * np.clip((19.5 - np.abs(f + 1)) / 0.2, 0, 1)
        row = np.floor(f / 0.9)
        brick = (np.abs(f / 0.9 % 1 - 0.5) < 0.40) & (np.abs(((x + (row % 2) * 1.1) / 2.2) % 1 - 0.5) < 0.45)
        w.over(paint, center, np.where(brick[:, None], 0.030, 0.012) * np.ones(3), rough=np.where(brick, 0.30, 0.6), metal=0.5)
        paint["height"] += 0.02 * brick * center
        edge = np.clip(1 - np.abs(np.abs(x) - half) / 0.28, 0, 1) * (np.abs(f + 1) < 19.5) * face
        w.over(paint, edge * 0.7, (0.30, 0.30, 0.30), rough=0.4, metal=0.4)
        for k in (-1, 0, 1):
            stub = (np.abs(f - k * 8.0) < 0.42) & (np.abs(x) > half + 1.5) & (np.abs(x) < half + 13 - 2.0 * abs(k)) & face
            w.over(paint, stub * 1.0, (0.70, 0.70, 0.68), rough=0.5, metal=0, height=-0.08)
        return paint

    w.finish("qi4d", field, look, out)


def gts3(out):
    w = Wood(width=120, depth=114, tall=64, loft=10, lie=58.5, seam=(28, 27))
    s, D = w.sheet, w.depth
    c = 1.5
    # a raised spine that opens toward the tail, and a flat plate across the front with the weight track in it
    spine = s.outline(np.array([(c - 9, 30), (c + 9, 30), (c + 27, D + 6), (c - 27, D + 6)]))
    wings = [s.outline(np.array([(c + sx * 17, 36), (c + sx * 30, 40), (c + sx * 52, D + 6), (c + sx * 35, D + 6)])) for sx in (1, -1)]
    plate = s.outline(rounded([(-31, 11), (33, 11), (36, 15), (30, 30), (12, 34.5), (-9, 34.5), (-27, 30), (-34, 15)], 2.0))
    track = s.outline(rounded([(-25, 14), (27, 14), (27, 24.5), (-25, 24.5)], 2.5))
    badge = s.outline(np.array([(c - 9.6, 56), (c + 8.4, 56), (c + 9.6, 50.5), (c - 8.4, 50.5)]))
    tail = s.outline(rounded([(c - 10, D - 9), (c + 10, D - 9), (c + 13, D + 6), (c - 13, D + 6)], 1.5))
    bolt = ((13.5, 19.2), 4.6)

    def dip(x, z):
        h = -1.5 * ramp(0.6, -4.0, s.read(spine, x, z)) * ramp(28, 44, z)
        for g in wings:
            h = h + 1.3 * ramp(0.5, -5.5, s.read(g, x, z))
        h = h + 0.7 * ramp(0.3, -1.3, s.read(plate, x, z)) + 0.8 * ramp(0.2, -1.0, s.read(track, x, z))
        d = np.hypot(x - bolt[0][0], z - bolt[0][1])
        return (h - 0.5 * ramp(bolt[1] + 0.6, bolt[1] + 0.1, d)).astype(np.float32)
    field = w.carve(dip=dip, seam_round=2.4)
    art = lambda: Art((-66, -14), (66, 120), 16)
    name = art().words("GTS", (c + 2.6, 53.2), 3.1, "Futura.ttc", turn=180, index=2, wide=1.4, slant=0.12)
    three = art().words("3", (c - 6.6, 53.2), 3.1, "Futura.ttc", turn=180, index=2, wide=1.4, slant=0.12)
    faint = art().words("TITLEIST DESIGN", (c, 36.6), 1.6, "Arial.ttf", turn=180, track=0.35, wide=1.2).words("H", (-2, 21.5), 1.3, "Arial.ttf", turn=180).words("N", (-10, 21.5), 1.3, "Arial.ttf", turn=180).words("T", (-18, 21.5), 1.3, "Arial.ttf", turn=180)
    loft = art().words("10.0", (-44, 24), 3.0, "Futura.ttc", turn=235, wide=1.3)
    top_mark = art().words("GTS", (2, 5.5), 1.5, "Futura.ttc", turn=180, index=2, wide=1.5, slant=0.12)
    N, T, F, L, M = (a.sheet(0.02) for a in (name, three, faint, loft, top_mark))
    pale = (0.62, 0.61, 0.58)

    def look(p, n, side):
        x, y, z = p.T
        paint = w.blank(p, BLACK * 0.75, 0.07, 0.0)
        face = (z - w.face(x, y) < 1.1) & ~w.neck(p, 2.2)
        above = y > w.seam_at(z) + 0.4
        under = ~above & ~face
        top = above & ~face & ~w.neck(p)
        w.over(paint, top_mark.read(M, x, z) * top * (z < 12), (0.34, 0.34, 0.34), rough=0.3, metal=0.6)
        w.over(paint, np.clip(-s.read(plate, x, z) / 0.2, 0, 1) * under, (0.016, 0.016, 0.017), rough=0.32)
        w.over(paint, np.clip(-s.read(track, x, z) / 0.2, 0, 1) * under, (0.010, 0.010, 0.011), rough=0.45)
        w.over(paint, np.clip(-s.read(tail, x, z) / 0.2, 0, 1) * under, (0.55, 0.55, 0.54), rough=0.24, metal=1)
        # the badge: a pale frame, silver letters and a red number
        b = s.read(badge, x, z)
        w.over(paint, np.clip(-b / 0.15, 0, 1) * under, (0.55, 0.55, 0.54), rough=0.25, metal=0.9, height=0.12)
        w.over(paint, np.clip((-b - 0.45) / 0.12, 0, 1) * under * (x > c - 4.2), (0.03, 0.03, 0.032), rough=0.3)
        w.over(paint, np.clip((-b - 0.45) / 0.12, 0, 1) * under * (x <= c - 4.2), (0.46, 0.012, 0.016), rough=0.3)
        w.over(paint, name.read(N, x, z) * under, (0.75, 0.75, 0.74), rough=0.2, metal=0.9)
        w.over(paint, three.read(T, x, z) * under, (0.85, 0.84, 0.82), rough=0.3)
        line = (np.abs(x - c) < 0.32) & (z > 59) & (z < 80) & under
        w.over(paint, line * 1.0, pale, rough=0.3, metal=0.6)
        w.over(paint, faint.read(F, x, z) * under, (0.16, 0.16, 0.165), rough=0.3, metal=0.4)
        w.over(paint, loft.read(L, x, z) * under, pale, rough=0.35)
        # the spots the weight can go to, one of them red
        for i, at in enumerate((5.0, -2.5, -10.0, -17.5)):
            hole = (np.abs(x - at) < 1.0) & (np.abs(z - 18.2) < 1.0) & under
            w.over(paint, hole * 1.0, (0.36, 0.010, 0.014) if i == 0 else (0.002, 0.002, 0.002), rough=0.6, height=-0.2)
        near = under & (np.hypot(x - bolt[0][0], z - bolt[0][1]) < bolt[1] + 1)
        part = {k: v[near] for k, v in paint.items()}
        screw(w, part, x[near], z[near], *bolt, face=(0.03, 0.03, 0.031), text=False)
        for k in paint:
            paint[k][near] = part[k]

        # face: brushed gunmetal in the middle, two tall pale lines that lean in, three ticks outside each
        f = y - 32
        w.over(paint, face * 1.0, (0.030, 0.029, 0.028), rough=0.36, metal=0.6)
        half = 24.0 - 0.09 * f
        mid = np.clip((half - np.abs(x)) / 0.2, 0, 1) * face
        w.over(paint, mid, (0.042, 0.041, 0.040), rough=0.34 + 0.05 * grain.read(x, y, 9.0, 0.12), metal=0.8)
        paint["height"] += 0.001 * grain.read(x, y, 8.0, 0.16) * mid
        inside = (f > -23) & (f < 25) & face
        w.over(paint, np.clip(1 - np.abs(np.abs(x) - half) / 0.45, 0, 1) * inside * 1.6, pale, rough=0.5, metal=0, height=-0.06)
        for q in (-1, 0, 1):
            far = np.abs(x) - half
            reach = 13.5 - 3.0 * (q == 1) - 5.0 * (q == -1)
            tick = np.clip((0.75 * (1 - far / (reach + 3)) - np.abs(f - 1 - q * 10.5)) / 0.12, 0, 1) * (far > 0) * (far < reach) * face
            w.over(paint, tick, pale, rough=0.5, metal=0, height=-0.06)
        return paint

    w.finish("gts3", field, look, out)


# the parts of a head every wood paints: which spots are the face, the crown and the sole
def parts_of(w, p):
    x, y, z = p.T
    neck = w.neck(p)
    face = (z - w.face(x, y) < 1.1) & ~w.neck(p, 2.2)
    above = y > w.seam_at(z) + 0.4
    return face, above & ~face & ~neck, ~above & ~face


# paints one weight without touching the rest of the head
def bolt_on(w, paint, x, z, under, at, r, **kw):
    near = under & (np.hypot(x - at[0], z - at[1]) < r + 1)
    part = {k: v[near] for k, v in paint.items()}
    screw(w, part, x[near], z[near], at, r, **kw)
    for k in paint:
        paint[k][near] = part[k]


def qi4d_fairway(out):
    w = Wood(width=108, depth=88, tall=41, loft=15, lie=58, seam=(19, 16), front=11, hosel=(-34, 13, 74), bulge=260, roll=280, step=0.38)
    s, D = w.sheet, w.depth
    c = 2.0
    slot = s.outline(rounded([(-24, 9.5), (28, 9.5), (28, 15.5), (22, 17), (-18, 17), (-24, 15.5)], 1.5))
    front = s.outline(rounded([(-70, -30), (70, -30), (70, 20), (34, 30), (c + 9, 36), (c - 7, 36), (-30, 28), (-70, 14)], 4.0))
    fans = [s.outline(np.array([(c + sx * 16, D + 8), (c + sx * 27, D + 6), (c + sx * 20, 46)])) for sx in (1, -1)]
    sides = [s.outline(rounded([(c + sx * 25, 42), (c + sx * 45, 34), (c + sx * 62, 50), (c + sx * 34, D + 4)], 2.0)) for sx in (1, -1)]
    bolt = ((c + 1, 25.5), 5.6)

    def dip(x, z):
        h = -0.8 * ramp(0.4, -1.4, s.read(front, x, z)) + 1.7 * ramp(0.3, -1.1, s.read(slot, x, z))
        for g in fans:
            h = h + 1.2 * ramp(0.4, -3.0, s.read(g, x, z))
        for g in sides:
            h = h + 1.0 * ramp(0.4, -2.0, s.read(g, x, z))
        return (h + 0.7 * ramp(bolt[1] + 0.7, bolt[1] + 0.2, np.hypot(x - bolt[0][0], z - bolt[0][1]))).astype(np.float32)
    field = w.carve(dip=dip, melt=11.0)
    art = lambda: Art((-60, -14), (60, 95), 18)
    name = art().words("Qi4D", (c + 39, 53), 4.0, "Futura.ttc", turn=143, wide=1.45, slant=0.12, index=2)
    brand = art().words("TaylorMade", (c, 46), 2.4, "Futura.ttc", turn=180, index=2, slant=0.15)
    small = art().words("SPEED POCKET", (c, 13.2), 1.5, "Arial Bold.ttf", turn=180, wide=1.3, track=0.12)
    loft = art().words("3  15°", (-37, 27), 3.0, "Futura.ttc", turn=225, wide=1.3)
    N, B, Q, L = (a.sheet(0.02) for a in (name, brand, small, loft))
    dark, light = np.array([0.012, 0.0105, 0.009]), np.array([0.046, 0.041, 0.035])
    silver, orange = (0.62, 0.62, 0.61), (0.86, 0.22, 0.012)

    def look(p, n, side):
        x, y, z = p.T
        paint = w.blank(p, BLACK, 0.2)
        face, top, under = parts_of(w, p)
        line = 7.0 + x ** 2 / 380
        w.carbon(paint, np.clip((z - line) / 0.25, 0, 1) * top, x, z, 1.15, dark, light)
        out_d = -s.read(w.out, x, z)
        around = np.arctan2(z - D * 0.42, x) * 50
        ticks = (np.abs(out_d - 2.6) < 0.9) & (np.abs(around / 0.85 % 1 - 0.5) < 0.17) & top & (z > 28)
        w.over(paint, ticks * 0.8, (0.42, 0.42, 0.41), rough=0.5, coat=0)
        # sole: satin black steel, darker lined panels, small orange corners
        w.over(paint, under * 1.0, (0.030, 0.030, 0.031), rough=0.34 + 0.02 * grain.read(x, z, 7.0, 0.12), metal=0.6)
        w.over(paint, np.clip(-s.read(front, x, z) / 0.2, 0, 1) * under, (0.022, 0.022, 0.023), rough=0.27, metal=0.6)
        w.over(paint, np.clip(-s.read(slot, x, z) / 0.2, 0, 1) * under, (0.006, 0.006, 0.006), rough=0.5, metal=0)
        for g in (*fans, *sides):
            d = s.read(g, x, z)
            w.over(paint, np.clip(-d / 0.2, 0, 1) * under, (0.010, 0.010, 0.011), rough=0.4, metal=0.2)
            rows = np.clip((0.2 - np.abs((x * 0.35 + z * 0.94) / 0.9 % 1 - 0.5)) / 0.08, 0, 1)
            w.over(paint, rows * np.clip((-d - 0.6) / 0.2, 0, 1) * under * 0.6, (0.05, 0.05, 0.052), rough=0.35, metal=0.5, height=0.04)
        for sx in (1, -1):
            tip = (np.hypot(x - c - sx * 20.4, (z - 48.5) / 2.2) < 1.0) & under
            w.over(paint, tip * 1.0, orange, rough=0.35, metal=0)
        w.over(paint, name.read(N, x, z) * under, silver, rough=0.24, metal=0.9)
        w.over(paint, brand.read(B, x, z) * under, silver, rough=0.24, metal=0.9)
        w.over(paint, small.read(Q, x, z) * under, (0.22, 0.22, 0.22), rough=0.4, metal=0.3)
        w.over(paint, loft.read(L, x, z) * under, (0.45, 0.45, 0.44), rough=0.4)
        bolt_on(w, paint, x, z, under, *bolt)
        # face: brushed dark steel with short white lines each side
        f = y - 20
        w.over(paint, face * 1.0, (0.030, 0.030, 0.031), rough=0.34, metal=0.6)
        half = 19 - 0.12 * f
        w.over(paint, np.clip(1 - np.abs(np.abs(x) - half) / 0.28, 0, 1) * (np.abs(f) < 13) * face * 0.8, (0.35, 0.35, 0.35), rough=0.4)
        for q in range(-2, 3):
            stub = (np.abs(f - q * 4.6) < 0.36) & (np.abs(x) > half + 1.2) & (np.abs(x) < half + 15 - 2.2 * abs(q)) & face
            w.over(paint, stub * 1.0, (0.70, 0.70, 0.68), rough=0.5, metal=0, height=-0.08)
        return paint
    w.finish("qi4d-fairway", field, look, out, count=28000)


def quantum_hybrid(out):
    w = Wood(width=102, depth=60, tall=38, loft=19, lie=58.75, seam=(17, 14), front=11, hosel=(-31, 11.5, 72), bulge=300, roll=400, step=0.34)
    s, D = w.sheet, w.depth
    c = 3.0
    # the dark center plate is an hourglass, the pale frame shows on both sides of it and round the back
    center = s.outline(rounded([(-70, -30), (70, -30), (70, 7), (46, 13), (c + 15, 33), (c + 13, 47), (c + 10, 54), (c - 10, 54), (c - 13, 47), (c - 15, 33), (-34, 13), (-70, 5)], 2.0))
    pods = [s.outline(rounded([(c + sx * 20, 34), (c + sx * 34, 24), (c + sx * 42, 27), (c + sx * 38, 42), (c + sx * 25, 52), (c + sx * 18.5, 49)], 2.0)) for sx in (1, -1)]
    gem = s.outline(rounded([(c - 14, 7), (c + 14, 7), (c + 18, 11), (c + 11, 19), (c - 11, 19), (c - 18, 11)], 1.2))
    gem_in = s.outline(rounded([(c - 11, 8.6), (c + 11, 8.6), (c + 14, 11.4), (c + 9, 17), (c - 9, 17), (c - 14, 11.4)], 1.0))
    bolts = [((c + 30, 37.5), 4.0), ((c - 30, 37.5), 4.0)]

    def dip(x, z):
        h = 0.9 * ramp(-0.4, 1.0, s.read(center, x, z)) - 0.9
        for g in pods:
            h = h + 1.0 * ramp(0.4, -1.2, s.read(g, x, z))
        return (h + 0.7 * ramp(0.3, -0.9, s.read(gem, x, z)) - 0.5 * ramp(0.3, -0.9, s.read(gem_in, x, z))).astype(np.float32)
    field = w.carve(dip=dip, melt=11.0, seam_round=1.6)
    art = lambda: Art((-58, -14), (58, 68), 20)
    name = art().words("QUANTUM", (c, 42.5), 2.1, "Futura.ttc", turn=180, wide=1.3, index=2, track=0.12)
    sub = art().words("MAX", (c, 38.0), 1.7, "Futura.ttc", turn=180, wide=1.4, index=2, slant=0.15).words("SPEED WAVE 2.0", (c, 10.8), 1.15, "Arial.ttf", turn=180, track=0.15)
    brand = art().words("Callaway", (c + 38, 47), 2.6, "Futura.ttc", turn=128, index=2)
    N, M, B = (a.sheet(0.02) for a in (name, sub, brand))
    frame = np.array([0.24, 0.265, 0.30])

    def look(p, n, side):
        x, y, z = p.T
        paint = w.blank(p, BLACK * 0.8, 0.09)
        face, top, under = parts_of(w, p)
        mid = s.read(center, x, z)
        w.over(paint, np.clip(mid / 0.2, 0, 1) * under, frame, rough=0.30, metal=0.7)
        w.over(paint, np.clip(-mid / 0.2, 0, 1) * under, (0.034, 0.034, 0.035), rough=0.30 + 0.03 * grain.read(x, z, 9.0, 0.12), metal=0.75)
        for g in pods:
            d = s.read(g, x, z)
            w.over(paint, np.clip(-d / 0.2, 0, 1) * under, (0.012, 0.012, 0.013), rough=0.35, metal=0.3)
            rows = np.clip((0.2 - np.abs(z / 0.9 % 1 - 0.5)) / 0.08, 0, 1)
            w.over(paint, rows * np.clip((-d - 0.8) / 0.2, 0, 1) * under * 0.7, (0.05, 0.05, 0.052), rough=0.35, metal=0.5, height=0.04)
        w.over(paint, np.clip(1 - np.abs(s.read(gem, x, z) + 0.4) / 0.3, 0, 1) * under, (0.004, 0.004, 0.004), rough=0.5)
        red = (np.abs(x - c) < 1.6) & (np.abs(z - 15.0) < 0.45) & under
        w.over(paint, red * 1.0, (0.55, 0.012, 0.016), rough=0.35, metal=0)
        w.over(paint, name.read(N, x, z) * under, (0.78, 0.78, 0.77), rough=0.35)
        w.over(paint, sub.read(M, x, z) * under, (0.28, 0.28, 0.28), rough=0.4)
        w.over(paint, brand.read(B, x, z) * under, (0.09, 0.10, 0.115), rough=0.4, metal=0.5)
        for b in bolts:
            bolt_on(w, paint, x, z, under, *b, face=(0.035, 0.035, 0.036), text=False)
        # face: dark brushed steel, two pale lines, five pale grooves
        f = y - 18
        w.over(paint, face * 1.0, (0.045, 0.045, 0.046), rough=0.34 + 0.05 * grain.read(x, y, 9.0, 0.12), metal=0.85)
        half = 17 - 0.1 * f
        w.over(paint, np.clip(1 - np.abs(np.abs(x) - half) / 0.3, 0, 1) * (np.abs(f) < 11) * face, (0.60, 0.59, 0.56), rough=0.5, metal=0)
        for q in range(-2, 3):
            line = (np.abs(f - q * 4.2) < 0.36) & (np.abs(x) < half + 14 - 2.4 * abs(q)) & (np.abs(x) > half + 1.2) & face
            thin = (np.abs(f - q * 4.2) < 0.22) & (np.abs(x) < 11 - 2 * abs(q)) & (abs(q) < 2) & face
            w.over(paint, line | thin, (0.68, 0.67, 0.64), rough=0.5, metal=0, height=-0.08)
        return paint
    w.finish("quantum-hybrid", field, look, out, count=28000)


# straight score lines each side of the middle. rows is how many, reach how long, from the edge of the middle panel outward
def score(w, paint, face, x, f, half, rows, gap, reach, color, tall=0.36, start=1.2, shorten=1.6):
    for q in range(-(rows // 2), rows - rows // 2):
        far = np.abs(x) - half
        line = (np.abs(f - q * gap) < tall) & (far > start) & (far < reach - shorten * abs(q)) & face
        w.over(paint, line * 1.0, color, rough=0.5, metal=0, height=-0.08)


def g440k(out):
    w = Wood(width=126, depth=120, tall=61, loft=10.5, lie=58.5)
    s, D = w.sheet, w.depth
    c = 1.5
    # a black frame of ribs runs round woven panels. the back has a notch with a bright weight in it
    middle = s.outline(rounded([(c - 24, 34), (c + 24, 34), (c + 30, 44), (c + 21, 58), (c + 22, D - 8), (c - 22, D - 8), (c - 21, 58), (c - 30, 44)], 3.0))
    sides = [s.outline(rounded([(c + sx * 34, 38), (c + sx * 49, 32), (c + sx * 56, 46), (c + sx * 45, 78), (c + sx * 29, 92), (c + sx * 27, 64)], 3.0)) for sx in (1, -1)]
    notch = s.outline(rounded([(c - 20, D - 9), (c + 20, D - 9), (c + 22, D + 9), (c - 22, D + 9)], 2.0))
    weight = s.outline(rounded([(c - 9, D - 7.5), (c + 9, D - 7.5), (c + 10, D + 9), (c - 10, D + 9)], 1.5))

    def dip(x, z):
        h = 0.9 * ramp(0.3, -1.4, s.read(middle, x, z))
        for g in sides:
            h = h + 1.1 * ramp(0.3, -1.4, s.read(g, x, z))
        return (h + 1.8 * ramp(0.3, -1.0, s.read(notch, x, z)) - 1.5 * ramp(0.3, -0.7, s.read(weight, x, z))).astype(np.float32)

    # six slanted ridges on the front of the crown
    fins = [(sx * (13 + 13.5 * i), sx) for sx in (1, -1) for i in range(3)]

    def lift(x, z):
        h = np.zeros_like(x)
        for at, sx in fins:
            along = (z - 9) / 15.0
            off = x - (at - sx * 7.0 * (along - 0.5))
            h = h + 1.5 * np.clip(1 - np.abs(off) / 1.9, 0, 1) * ramp(0, 0.35, along) * ramp(1.05, 0.55, along)
        return h.astype(np.float32)
    field = w.carve(lift=lift, dip=dip)
    art = lambda: Art((-68, -14), (68, 124), 16)
    name = art().words("PING", (c, 74), 11.0, "Arial Black.ttf", turn=254, wide=1.15)
    blue = art().words("G", (c + 37, 70), 3.6, "Futura.ttc", turn=268, index=2, wide=1.4).words("K", (c - 37, 60), 4.6, "Futura.ttc", turn=268, index=2, wide=1.2)
    grey = art().words("440", (c + 36.7, 60), 3.6, "Futura.ttc", turn=268, index=2, wide=1.4).words("10.5", (-46, 26), 2.8, "Futura.ttc", turn=268, wide=1.3)
    N, B, G = (a.sheet(0.02) for a in (name, blue, grey))
    dark, light = np.array([0.012, 0.012, 0.012]), np.array([0.075, 0.073, 0.068])
    sky = (0.006, 0.25, 0.62)

    def look(p, n, side):
        x, y, z = p.T
        paint = w.blank(p, BLACK, 0.30)
        face, top, under = parts_of(w, p)
        # matte paint in front, then a straight seam and matte cloth
        w.over(paint, top * 1.0, (0.014, 0.014, 0.014), rough=0.44)
        paint["height"] += 0.004 * grain.read(x, z, 0.16) * top
        seam = 33.0
        w.carbon(paint, np.clip((z - seam) / 0.2, 0, 1) * top, x, z, 1.5, np.array([0.010, 0.0095, 0.008]), np.array([0.030, 0.028, 0.022]), rough=0.46)
        w.over(paint, under * 1.0, (0.014, 0.014, 0.015), rough=0.16)
        for g in (middle, *sides):
            d = s.read(g, x, z)
            w.carbon(paint, np.clip((-d - 0.9) / 0.2, 0, 1) * under, x, z, 1.35, dark, light, rough=0.3)
            w.over(paint, np.clip(1 - np.abs(d + 0.5) / 0.3, 0, 1) * under, (0.30, 0.30, 0.30), rough=0.25, metal=0.9)
        for sx, g in zip((1, -1), sides):
            bars = (np.abs((x * 0.45 * sx + z * 0.9) / 2.6 % 1 - 0.5) < 0.14) & (s.read(g, x, z) < -2.4) & (np.abs(x - c) > 42.5) & under
            w.over(paint, bars * 1.0, sky, rough=0.35, metal=0.2)
        w.over(paint, np.clip(-s.read(notch, x, z) / 0.2, 0, 1) * under, (0.010, 0.010, 0.010), rough=0.4)
        w.over(paint, np.clip(-s.read(weight, x, z) / 0.2, 0, 1) * under, (0.66, 0.66, 0.65), rough=0.22, metal=1)
        w.over(paint, name.read(N, x, z) * under, (0.66, 0.66, 0.65), rough=0.2, metal=0.95, height=0.12)
        w.over(paint, blue.read(B, x, z) * under, sky, rough=0.3, metal=0.2)
        w.over(paint, grey.read(G, x, z) * under, (0.45, 0.45, 0.45), rough=0.3, metal=0.4)
        f = y - 31
        w.over(paint, face * 1.0, (0.020, 0.020, 0.021), rough=0.36, metal=0.5)
        half = 19 + 0.16 * f
        mid = np.clip((half - np.abs(x)) / 0.2, 0, 1) * face
        w.over(paint, mid, (0.034, 0.034, 0.035), rough=0.33 + 0.05 * grain.read(x, y, 0.12, 9.0), metal=0.8)
        for q in range(-3, 4):
            a = 23 + 1.3 * q + 1.2 * abs(q)
            line = (np.abs(f - q * 5.2) < 0.36) & (np.abs(x) > a) & (np.abs(x) < a + 14 - 1.5 * abs(q)) & face
            w.over(paint, line * 1.0, (0.66, 0.66, 0.64), rough=0.5, metal=0, height=-0.08)
        return paint
    w.finish("g440k", field, look, out)


def zxi_rkt(out):
    w = Wood(width=122, depth=115, tall=62, loft=10.5, lie=59)
    s, D = w.sheet, w.depth
    c = 1.0
    keel = s.outline(rounded([(30, 45), (20, 66), (6, 72), (-7, 67), (-46, 33), (-46, -30), (18, -30), (18, 4)], 2.0))
    front = s.outline(rounded([(-80, -30), (80, -30), (80, 24), (40, 24), (24, 15), (-34, 15), (-46, 24), (-80, 24)], 3.0))
    spots = [(44, 53), (-19, 87)]
    plates = [s.outline(rounded([(a - 3.5, b + 11), (a + 3.5, b + 11), (a + 6.5, b + 3), (a + 5.5, b - 9), (a - 1, b - 11), (a - 6.5, b - 3)], 1.6)) for a, b in spots]
    bolts = [(p, 4.2) for p in spots]

    def dip(x, z):
        h = -1.3 * ramp(0.4, -4.0, s.read(keel, x, z)) * ramp(6, 26, z)
        for g in plates:
            h = h + 0.9 * ramp(0.3, -1.0, s.read(g, x, z))
        return h.astype(np.float32)
    field = w.carve(dip=dip)
    art = lambda: Art((-66, -14), (66, 120), 16)
    grey = art().words("ZXi", (31.4, 79), 4.8, "Futura.ttc", turn=262, index=2, wide=1.7, slant=0.2)
    white = art().words("RKT", (28.6, 59), 4.0, "Futura.ttc", turn=262, index=2, wide=1.7, slant=0.2).words("SRIXON", (40, 24), 3.8, "Futura.ttc", turn=196, index=2, slant=0.1).words("10.5", (-49, 42), 2.8, "Futura.ttc", turn=275, wide=1.3)
    G, W = grey.sheet(0.02), white.sheet(0.02)
    dark, light = np.array([0.011, 0.011, 0.011]), np.array([0.030, 0.030, 0.031])

    def look(p, n, side):
        x, y, z = p.T
        paint = w.blank(p, (0.013, 0.013, 0.0135), 0.45)
        face, top, under = parts_of(w, p)
        paint["height"] += 0.003 * grain.read(x, z, 0.16)
        w.carbon(paint, top * ramp(44, 22, z) * 0.9 * (z > 6), x, z, 1.4, dark, light, rough=0.45)
        out_k = s.read(keel, x, z)
        w.carbon(paint, np.clip(out_k / 0.2, 0, 1) * under * (s.read(front, x, z) > 0), x, z, 1.0, dark, light * 1.1, rough=0.42)
        w.over(paint, np.clip(-out_k / 0.2, 0, 1) * under, (0.021, 0.021, 0.022), rough=0.36, metal=0.4)
        w.over(paint, np.clip(1 - np.abs(out_k) / 0.35, 0, 1) * under, (0.006, 0.006, 0.006), rough=0.5)
        for g, b in zip(plates, bolts):
            d = s.read(g, x, z)
            w.over(paint, np.clip(-d / 0.2, 0, 1) * under, (0.016, 0.016, 0.017), rough=0.4)
            w.over(paint, np.clip(1 - np.abs(d + 0.5) / 0.32, 0, 1) * under, (0.40, 0.012, 0.014), rough=0.35)
            bolt_on(w, paint, x, z, under, *b, ring=(0.02, 0.02, 0.021), face=(0.20, 0.20, 0.205), text=False)
        w.over(paint, grey.read(G, x, z) * under, (0.13, 0.13, 0.135), rough=0.35, metal=0.3)
        w.over(paint, white.read(W, x, z) * under, (0.74, 0.74, 0.73), rough=0.4)
        rkt_face(w, paint, face, x, y - 31)
        return paint
    w.finish("zxi-rkt", field, look, out)


def jpx_one(out):
    w = Wood(width=123, depth=116, tall=61, loft=10.5, lie=60, seam=(26, 25))
    s, D = w.sheet, w.depth
    c = 1.0
    fin = s.outline(np.array([(c - 14, 32), (c + 14, 32), (c + 30, D + 6), (c - 30, D + 6)]))
    pod = s.outline(rounded([(c - 13, D - 20), (c + 13, D - 20), (c + 16, D - 6), (c + 12, D + 6), (c - 12, D + 6), (c - 16, D - 6)], 3.0))
    bolt = ((c, D - 11.5), 6.2)

    def dip(x, z):
        h = -1.2 * ramp(0.4, -5.0, s.read(fin, x, z)) - 0.6 * ramp(0.4, -1.5, s.read(pod, x, z))
        return (h + 0.6 * ramp(bolt[1] + 0.7, bolt[1] + 0.2, np.hypot(x - bolt[0][0], z - bolt[0][1]))).astype(np.float32)
    field = w.carve(dip=dip, seam_round=2.4)
    art = lambda: Art((-66, -14), (66, 120), 16)
    name = art().words("MIZUNO", (c, 58), 3.7, "Futura.ttc", turn=180, index=2, wide=1.35, slant=0.1).words("JPX ONE", (c, 72), 3.8, "Futura.ttc", turn=180, index=2, wide=1.5, slant=0.12)
    N = name.sheet(0.02)
    # the face is looked at from the front, so its words run the other way
    tag = Art((-60, 0), (60, 64), 16, flip=True).words("NANOALLOY", (25, 48.6), 1.7, "Futura.ttc", index=2, wide=1.3, slant=0.12)
    T = tag.sheet(0.02)
    navy, bright = np.array([0.004, 0.018, 0.075]), np.array([0.010, 0.075, 0.30])

    def look(p, n, side):
        x, y, z = p.T
        paint = w.blank(p, BLACK * 0.8, 0.08)
        face, top, under = parts_of(w, p)
        # blue cloth under gloss that fades to black toward the back
        back = ramp(20, D - 6, z)
        w.carbon(paint, top * 1.0, x, z, 1.3, navy * 0.5, bright * 0.62, rough=0.12, coat=1.0)
        w.over(paint, top * back, BLACK * 0.7, rough=0.08, metal=0, coat=0)
        w.over(paint, np.clip(1 - np.abs(s.read(fin, x, z)) / 0.4, 0, 1) * under * (z > 34), bright, rough=0.2, metal=0.7)
        w.over(paint, name.read(N, x, z) * under, (0.72, 0.72, 0.72), rough=0.15, metal=0.95, height=0.08)
        bolt_on(w, paint, x, z, under, *bolt, ring=(0.015, 0.05, 0.19))
        f = y - 31
        w.over(paint, face * 1.0, (0.004, 0.028, 0.135), rough=0.28, metal=0.7)
        half = 23 - 0.14 * f
        inside = (np.abs(f + 0.5) < 21) & face
        # rows of little diamonds across the middle
        row = np.floor(f / 2.6)
        gem = np.abs(((x + (row % 2) * 1.6) / 3.2 % 1) - 0.5) * 2.4 + np.abs(f / 2.6 % 1 - 0.5) * 2.4
        w.over(paint, np.clip((0.62 - gem) / 0.12, 0, 1) * inside * (np.abs(x) < half), (0.002, 0.010, 0.050), rough=0.5, height=-0.03)
        for q in range(-3, 4):
            w.over(paint, (np.abs(f - q * 5.4) < 0.2) & (np.abs(x) < half - 1) & inside, (0.02, 0.10, 0.34), rough=0.3, metal=0.6, height=0.04)
        for q in range(-2, 3):
            far = np.abs(x) - half
            band = (np.abs(f + 1 - q * 6.6) < 1.0 - 0.25 * ramp(3, 9, far)) & (far > 1.0) & (far < 16 - 1.8 * abs(q)) & inside & (np.abs(f + 1 - q * 6.6) > 0.26)
            w.over(paint, band * 1.0, (0.05, 0.30, 0.78), rough=0.3, metal=0.4)
        w.over(paint, tag.read(T, x, y) * face, (0.60, 0.72, 0.85), rough=0.4, metal=0)
        return paint
    w.finish("jpx-one", field, look, out)


def quantum_max(out):
    w = Wood(width=125, depth=118, tall=61, loft=10.5, lie=57.5)
    s, D = w.sheet, w.depth
    c = 1.5
    # a black Y on the sole, with pale wings on each side at the back
    wye = s.outline(rounded([(-80, -30), (80, -30), (80, 40), (c + 44, 46), (c + 20, 66), (c + 13, D - 16), (c + 24, D - 7), (c + 24, D + 8), (c - 24, D + 8), (c - 24, D - 7), (c - 13, D - 16), (c - 20, 66), (c - 44, 46), (-80, 40)], 3.0))
    stem = s.outline(np.array([(c - 6, 46), (c + 6, 46), (c + 9, D - 14), (c - 9, D - 14)]))
    cup = s.outline(rounded([(c - 25, 18), (c + 25, 18), (c + 30, 24), (c + 21, 37), (c - 21, 37), (c - 30, 24)], 2.5))
    shield = s.outline(rounded([(c - 18, 26.5), (c - 9, 21), (c + 9, 21), (c + 18, 26.5), (c + 8, 34.5), (c - 8, 34.5)], 1.5))
    bolt = ((c, 27.7), 5.4)

    def dip(x, z):
        h = 0.9 * ramp(-0.4, 1.0, s.read(wye, x, z)) - 0.9 - 1.0 * ramp(1.0, -4.0, s.read(stem, x, z))
        h = h + 1.1 * ramp(0.3, -1.2, s.read(cup, x, z)) - 0.8 * ramp(0.3, -0.9, s.read(shield, x, z))
        return (h + 0.6 * ramp(bolt[1] + 0.7, bolt[1] + 0.2, np.hypot(x - bolt[0][0], z - bolt[0][1]))).astype(np.float32)
    field = w.carve(dip=dip)
    art = lambda: Art((-68, -14), (68, 124), 16)
    name = art().words("QUANTUM", (c - 38, 76), 3.2, "Futura.ttc", turn=242, index=2, wide=1.3, track=0.08)
    sub = art().words("MAX", (c - 32.5, 84), 1.9, "Futura.ttc", turn=242, index=2, wide=1.3, slant=0.12)
    brand = art().words("Callaway", (c + 37, 80), 5.6, "Futura.ttc", turn=318, index=2)
    red = art().words("TRI-FORCE", (c, 20.0), 1.4, "Futura.ttc", turn=180, index=2, wide=1.4, track=0.12)
    N, M, B, R = (a.sheet(0.02) for a in (name, sub, brand, red))
    pale = np.array([0.36, 0.39, 0.43])

    def look(p, n, side):
        x, y, z = p.T
        paint = w.blank(p, BLACK * 0.8, 0.08)
        face, top, under = parts_of(w, p)
        w.carbon(paint, top * (z > 8), x, z, 1.4, np.array([0.006, 0.006, 0.006]), np.array([0.020, 0.020, 0.021]), rough=0.16, coat=1.0)
        d = s.read(wye, x, z)
        w.over(paint, np.clip(d / 0.2, 0, 1) * under, pale, rough=0.33, metal=0.6)
        w.over(paint, np.clip(-d / 0.2, 0, 1) * under * (z > 40), (0.026, 0.026, 0.027), rough=0.28 + 0.03 * grain.read(x, z, 0.12, 9.0), metal=0.7)
        w.over(paint, np.clip(-s.read(cup, x, z) / 0.2, 0, 1) * under, (0.012, 0.012, 0.012), rough=0.4)
        q = s.read(shield, x, z)
        w.over(paint, np.clip(-q / 0.15, 0, 1) * under, (0.55, 0.55, 0.55), rough=0.2, metal=0.95)
        w.over(paint, np.clip((-q - 0.9) / 0.15, 0, 1) * under, (0.022, 0.022, 0.023), rough=0.4)
        bolt_on(w, paint, x, z, under, *bolt, ring=(0.42, 0.010, 0.014), face=(0.03, 0.03, 0.031), text=False)
        w.over(paint, name.read(N, x, z) * under, (0.02, 0.02, 0.022), rough=0.3)
        w.over(paint, sub.read(M, x, z) * under, (0.74, 0.74, 0.73), rough=0.4)
        w.over(paint, brand.read(B, x, z) * under, (0.12, 0.135, 0.155), rough=0.4)
        w.over(paint, red.read(R, x, z) * under, (0.50, 0.012, 0.016), rough=0.4)
        f = y - 31
        w.over(paint, face * 1.0, (0.050, 0.049, 0.047), rough=0.38, metal=0.75)
        half = 20.5 + 0.10 * f
        mid = np.clip((half - np.abs(x)) / 0.2, 0, 1) * face
        w.over(paint, mid, (0.085, 0.083, 0.080), rough=0.35 + 0.05 * grain.read(x, y, 9.0, 0.12), metal=0.85)
        cream = (0.62, 0.58, 0.50)
        w.over(paint, np.clip(1 - np.abs(np.abs(x) - half) / 0.32, 0, 1) * (np.abs(f) < 23) * face, cream, rough=0.5, metal=0)
        score(w, paint, face, x, f, half, 9, 4.6, 24, cream, tall=0.3, start=0.4, shorten=2.2)
        for q2, long in ((-1, 7), (0, 11.5), (1, 7)):
            w.over(paint, (np.abs(f - q2 * 5.2) < 0.26) & (np.abs(x) < long) & face, cream, rough=0.5, metal=0)
        return paint
    w.finish("quantum-max", field, look, out)


def quantum_fairway(out):
    w = Wood(width=106, depth=86, tall=39, loft=15, lie=57, seam=(18, 15), front=11, hosel=(-33, 12.5, 74), bulge=260, roll=300, step=0.38)
    s, D = w.sheet, w.depth
    c = 2.0
    # the same black Y as the driver with pale wings behind it, and two small weights up front
    wye = s.outline(rounded([(-80, -30), (80, -30), (80, 27), (c + 38, 32), (c + 17, 47), (c + 11, D - 14), (c + 19, D - 6), (c + 19, D + 8), (c - 19, D + 8), (c - 19, D - 6), (c - 11, D - 14), (c - 17, 47), (c - 38, 32), (-80, 27)], 2.5))
    stem = s.outline(np.array([(c - 5, 33), (c + 5, 33), (c + 7.5, D - 12), (c - 7.5, D - 12)]))
    bolts = [((c + sx * 17, 20.5), 4.2) for sx in (1, -1)]

    def dip(x, z):
        h = 0.8 * ramp(-0.4, 1.0, s.read(wye, x, z)) - 0.8 - 0.8 * ramp(1.0, -3.0, s.read(stem, x, z))
        for at, r in bolts:
            h = h + 0.6 * ramp(r + 0.7, r + 0.2, np.hypot(x - at[0], z - at[1]))
        return h.astype(np.float32)
    field = w.carve(dip=dip, melt=11.0, seam_round=1.8)
    art = lambda: Art((-60, -14), (60, 95), 18)
    name = art().words("QUANTUM", (c - 33, 55), 2.7, "Futura.ttc", turn=242, index=2, wide=1.3, track=0.06)
    sub = art().words("MAX", (c - 27.5, 61), 1.6, "Futura.ttc", turn=242, index=2, wide=1.3, slant=0.12)
    brand = art().words("Callaway", (c + 32, 56), 4.2, "Futura.ttc", turn=314, index=2)
    N, M, B = (a.sheet(0.02) for a in (name, sub, brand))

    def look(p, n, side):
        x, y, z = p.T
        paint = w.blank(p, BLACK * 0.8, 0.08)
        face, top, under = parts_of(w, p)
        w.carbon(paint, top * (z > 8), x, z, 1.3, np.array([0.006, 0.006, 0.006]), np.array([0.018, 0.018, 0.019]), rough=0.16, coat=1.0)
        d = s.read(wye, x, z)
        w.over(paint, np.clip(-d / 0.2, 0, 1) * under, (0.030, 0.030, 0.031), rough=0.28 + 0.03 * grain.read(x, z, 9.0, 0.12), metal=0.75)
        w.over(paint, np.clip(d / 0.2, 0, 1) * under, (0.36, 0.39, 0.43), rough=0.33, metal=0.6)
        w.over(paint, name.read(N, x, z) * under, (0.02, 0.02, 0.022), rough=0.3)
        w.over(paint, sub.read(M, x, z) * under, (0.74, 0.74, 0.73), rough=0.4)
        w.over(paint, brand.read(B, x, z) * under, (0.12, 0.135, 0.155), rough=0.4)
        for q in bolts:
            bolt_on(w, paint, x, z, under, *q, face=(0.035, 0.035, 0.036), text=False)
        # face: brushed grey steel, a tall cream line each side, thin rows behind longer ones
        f = y - 19
        w.over(paint, face * 1.0, (0.085, 0.084, 0.083), rough=0.33 + 0.05 * grain.read(x, y, 9.0, 0.12), metal=0.9)
        half = 21 + 0.22 * f
        inside = (np.abs(f) < 14) & face
        thin = (np.abs(f / 1.5 % 1 - 0.5) < 0.12) & (np.abs(x) > half + 1) & (np.abs(x) < 39 - 0.030 * f ** 2) & inside
        w.over(paint, thin * 0.7, (0.30, 0.30, 0.30), rough=0.5)
        cream = (0.62, 0.58, 0.50)
        w.over(paint, np.clip(1 - np.abs(np.abs(x) - half) / 0.42, 0, 1) * 1.5 * inside, cream, rough=0.5, metal=0, height=-0.06)
        for q in (-1.5, -0.5, 0.5, 1.5):
            line = (np.abs(f - q * 5.6) < 0.3) & (np.abs(x) > half + 0.6) & (np.abs(x) < half + 13 - 2 * abs(q)) & inside
            w.over(paint, line * 1.0, cream, rough=0.5, metal=0, height=-0.06)
        for q, long in ((-1, 6.5), (0, 10), (1, 6.5)):
            w.over(paint, (np.abs(f - q * 5.2) < 0.3) & (np.abs(x) < long) & face, (0.42, 0.42, 0.41), rough=0.5, metal=0)
        return paint
    w.finish("quantum-fairway", field, look, out, count=28000)


def g440_hybrid(out):
    w = Wood(width=101, depth=62, tall=37, loft=20, lie=57.5, seam=(16, 14), front=11, hosel=(-31, 11.5, 72), bulge=320, roll=420, step=0.34)
    s, D = w.sheet, w.depth
    c = 3.0
    plate = s.outline(rounded([(c - 17, 26), (c + 17, 26), (c + 24, 33), (c + 17, D - 6), (c - 17, D - 6), (c - 24, 33)], 2.5))
    field = w.carve(dip=lambda x, z: (0.8 * ramp(0.3, -1.3, s.read(plate, x, z))).astype(np.float32), melt=11.0, seam_round=1.8)
    name = Art((-58, -14), (58, 68), 20).words("PING", (c, 44), 6.4, "Arial Black.ttf", turn=180, wide=1.1)
    tag = Art((-58, -14), (58, 68), 20).words("G440", (c, 33), 3.0, "Futura.ttc", turn=180, index=2, wide=1.4)
    N, G = name.sheet(0.02), tag.sheet(0.02)

    def look(p, n, side):
        x, y, z = p.T
        paint = w.blank(p, (0.014, 0.014, 0.014), 0.42)
        face, top, under = parts_of(w, p)
        # matte paint up front, then a seam and a big flat weave that fades toward the edge
        out_d = -s.read(w.out, x, z)
        w.carbon(paint, np.clip((z - 13.5) / 0.2, 0, 1) * np.clip((out_d - 4.5) / 0.3, 0, 1) * top, x * 0.72 + z * 0.69, z * 0.72 - x * 0.69, 2.6, np.array([0.010, 0.0098, 0.009]), np.array([0.034, 0.033, 0.030]), rough=0.42)
        dot = np.hypot(x - 2.0, z - 9.0) < 1.0
        w.over(paint, dot * top * 1.0, (0.11, 0.13, 0.15), rough=0.4)
        w.over(paint, under * 1.0, (0.020, 0.020, 0.021), rough=0.30, metal=0.5)
        d = s.read(plate, x, z)
        w.over(paint, np.clip(-d / 0.2, 0, 1) * under, (0.012, 0.012, 0.013), rough=0.4, metal=0.2)
        w.over(paint, name.read(N, x, z) * under, (0.66, 0.66, 0.65), rough=0.2, metal=0.95, height=0.1)
        w.over(paint, tag.read(G, x, z) * under, (0.006, 0.25, 0.62), rough=0.3, metal=0.2)
        f = y - 18
        w.over(paint, face * 1.0, (0.026, 0.026, 0.027), rough=0.36, metal=0.7)
        paint["height"] += 0.01 * np.sin(y * 2 * np.pi / 0.9) * face * (np.abs(x) < 20)
        for q in range(-2, 3):
            a = 17 + 1.6 * abs(q)
            line = (np.abs(f - q * 4.6) < 0.34) & (np.abs(x) > a) & (np.abs(x) < a + 15 - 2.6 * abs(q)) & face
            w.over(paint, line * 1.0, (0.66, 0.66, 0.64), rough=0.5, metal=0, height=-0.08)
        return paint
    w.finish("g440-hybrid", field, look, out, count=28000)


def optm_ls(out):
    w = Wood(width=121, depth=115, tall=62, loft=10.5, lie=57)
    s, D = w.sheet, w.depth
    # the back is one big carbon panel. in front of it: two ribbed panels, a pocket by the heel and a weight at each end
    back = s.outline(rounded([(-90, 128), (-24, 99), (-6.5, 62), (8, 54), (30, 41), (52, 45), (90, 45), (90, 160), (-90, 160)], [1, 4, 6, 10, 8, 4, 1, 1, 1]))
    toe = s.outline(rounded([(40, 24.5), (40, 11.5), (20, 11), (10.5, 39.5)], [1.5, 4, 3, 1]))
    heel = s.outline(rounded([(-43, 66), (-23, 32.5), (-52, 46)], [1.2, 1.5, 1.2]))
    pocket = s.outline(rounded([(-14, 21), (-27, 11), (-47, 13), (-46, 34)], [2, 4, 3, 2]))
    chip = s.outline(rounded([(-9.6, 41), (-3.6, 38), (-2.4, 47), (-8.4, 52)], [1, 2.5, 1, 2.5]))
    bolts = [((-30.5, 77), 6.4), ((46, 29.5), 6.2)]

    def dip(x, z):
        h = 0.9 * ramp(0.3, -1.6, s.read(back, x, z)) + 1.0 * ramp(0.3, -1.6, s.read(toe, x, z)) + 1.0 * ramp(0.3, -1.6, s.read(heel, x, z)) + 2.4 * ramp(0.3, -3.0, s.read(pocket, x, z))
        for at, r in bolts:
            h = h + 0.7 * ramp(r + 0.8, r + 0.2, np.hypot(x - at[0], z - at[1]))
        return h.astype(np.float32)
    field = w.carve(dip=dip)
    art = lambda: Art((-66, -14), (66, 120), 16)
    white = art().words("cobra", (-14.5, 80), 5.6, "Futura.ttc", turn=291, index=2, wide=1.75).words("OPTM", (41, 52), 6.6, "Futura.ttc", turn=182, index=3, wide=1.0)
    small = art().words("ACCURACY", (-22.4, 71.6), 1.3, "Futura.ttc", turn=235, index=2, wide=1.3).words("FADE", (36.8, 28), 1.4, "Futura.ttc", turn=180, index=2, wide=1.3).words("10.5", (-50, 38), 2.6, "Futura.ttc", turn=180, wide=1.2)
    gold = art().words("LS", (-1.0, 29), 4.2, "Futura.ttc", turn=284, index=2, wide=1.6)
    W, S, G = (a.sheet(0.02) for a in (white, small, gold))
    dark, light = np.array([0.010, 0.010, 0.0105]), np.array([0.034, 0.034, 0.036])

    def look(p, n, side):
        x, y, z = p.T
        paint = w.blank(p, (0.013, 0.013, 0.0135), 0.36)
        face, top, under = parts_of(w, p)
        w.carbon(paint, top * (z > 10), x, z, 1.3, dark * 0.7, light * 0.8, rough=0.2, coat=1.0)
        # gloss paint between the parts, satin toward the face
        w.over(paint, under * (z > 24) * 1.0, (0.012, 0.012, 0.0125), rough=0.13)
        d = s.read(back, x, z)
        w.carbon(paint, np.clip(-d / 0.2, 0, 1) * under, x, z, 1.1, dark, light, rough=0.18, coat=1.0)
        w.over(paint, np.clip(1 - np.abs(d + 0.4) / 0.4, 0, 1) * under * (x > -20), (0.42, 0.42, 0.43), rough=0.25, metal=0.9)
        for g in (toe, heel):
            q = s.read(g, x, z)
            w.over(paint, np.clip(-q / 0.2, 0, 1) * under, (0.016, 0.016, 0.017), rough=0.3, metal=0.4)
            slant = (z * 0.86 + x * 0.5) / 3.3 % 1
            rib = np.clip((0.26 - np.abs(slant - 0.5)) / 0.08, 0, 1)
            w.over(paint, rib * np.clip((-q - 1.4) / 0.2, 0, 1) * under, (0.075, 0.075, 0.078), rough=0.28, metal=0.7, height=0.25)
        w.over(paint, np.clip(-s.read(pocket, x, z) / 0.2, 0, 1) * under, (0.008, 0.008, 0.008), rough=0.4)
        w.over(paint, np.clip(1 - np.abs(s.read(chip, x, z) + 0.4) / 0.35, 0, 1) * under, (0.50, 0.50, 0.50), rough=0.25, metal=0.9)
        w.over(paint, np.clip((-s.read(chip, x, z) - 0.8) / 0.15, 0, 1) * under, (0.20, 0.20, 0.205), rough=0.3, metal=0.8)
        for at, r in bolts:
            bolt_on(w, paint, x, z, under, at, r, ring=(0.015, 0.015, 0.016), face=(0.035, 0.035, 0.036), text=False)
            edge = np.clip(1 - np.abs(np.hypot(x - at[0], z - at[1]) - r + 0.3) / 0.35, 0, 1) * under
            w.over(paint, edge, (0.62, 0.62, 0.61), rough=0.35, metal=0.2)
        bolt_on(w, paint, x, z, under, (-38.5, 21), 3.3, ring=(0.55, 0.55, 0.54), face=(0.62, 0.62, 0.61), text=False)
        w.over(paint, white.read(W, x, z) * under, (0.80, 0.80, 0.79), rough=0.35)
        w.over(paint, small.read(S, x, z) * under, (0.60, 0.60, 0.59), rough=0.4)
        w.over(paint, gold.read(G, x, z) * under, (0.62, 0.47, 0.31), rough=0.3, metal=0.7)
        f = y - 31
        w.over(paint, face * 1.0, (0.020, 0.020, 0.021), rough=0.38, metal=0.6)
        w.over(paint, np.clip((21 - np.abs(x)) / 0.2, 0, 1) * face, (0.034, 0.034, 0.035), rough=0.34 + 0.05 * grain.read(x, y, 9.0, 0.12), metal=0.8)
        score(w, paint, face, x, f, 21, 7, 5.4, 18, (0.55, 0.55, 0.54), tall=0.28, start=1.0, shorten=2.0)
        return paint
    w.finish("optm-ls", field, look, out)


def gts2(out):
    w = Wood(width=122, depth=117, tall=62, loft=10, lie=58.5, seam=(27, 26))
    s, D = w.sheet, w.depth
    c = 0.0
    # a spine that narrows toward the tail with a hollow on each side, and a long plate along the front that holds the weight
    spine = s.outline(np.array([(c - 19, 38), (c + 19, 38), (c + 8.5, D + 8), (c - 8.5, D + 8)]))
    wings = [s.outline(np.array([(c + sx * 22, 38), (c + sx * 47, 38), (c + sx * 20, D + 8), (c + sx * 10.5, D + 8)])) for sx in (1, -1)]
    plate = s.outline(rounded([(-48, 40), (-25, 34), (-17, 24), (-14, 12), (14, 12), (17, 24), (25, 34), (48, 40), (25, 38), (0, 37.4), (-25, 38)], 0.8))
    hexed = s.outline(rounded([(-9, 11), (9, 11), (13.5, 15.5), (12, 24), (-12, 24), (-13.5, 15.5)], 1.6))
    badge = s.outline(np.array([(c - 4.4, 77), (c + 2.6, 75), (c + 4.4, 101), (c - 2.6, 103)]))
    tail = s.outline(rounded([(c - 14, D - 8), (c + 14, D - 8), (c + 20, D + 8), (c - 20, D + 8)], 1.5))
    bolt = ((0.0, 17.6), 4.9)

    def dip(x, z):
        h = -1.1 * ramp(0.6, -3.0, s.read(spine, x, z)) * ramp(36, 46, z)
        for g in wings:
            h = h + 1.5 * ramp(0.5, -6.0, s.read(g, x, z))
        h = h + 0.6 * ramp(0.3, -1.2, s.read(plate, x, z)) + 0.8 * ramp(0.2, -1.0, s.read(hexed, x, z))
        return (h - 0.5 * ramp(bolt[1] + 0.6, bolt[1] + 0.1, np.hypot(x - bolt[0][0], z - bolt[0][1]))).astype(np.float32)
    field = w.carve(dip=dip, seam_round=2.4)
    art = lambda: Art((-66, -14), (66, 120), 16)
    name = art().words("GTS", (c + 0.2, 92.0), 3.6, "Futura.ttc", turn=270, index=2, wide=1.45, slant=0.12)
    two = art().words("2", (c + 0.2, 80.4), 3.6, "Futura.ttc", turn=270, index=2, wide=1.4, slant=0.12)
    faint = art().words("TITLEIST DESIGN", (c, 35.6), 1.5, "Arial.ttf", turn=180, track=0.35, wide=1.2)
    loft = art().words("10.0", (-44, 24), 3.0, "Futura.ttc", turn=235, wide=1.3)
    script = art().words("Titleist", (43, 45), 5.0, "SnellRoundhand.ttc", turn=250, index=2, outline=0.03)
    N, T, F, L, Q = (a.sheet(0.02) for a in (name, two, faint, loft, script))
    pale = (0.62, 0.61, 0.58)

    def look(p, n, side):
        x, y, z = p.T
        paint = w.blank(p, BLACK * 0.75, 0.07)
        face, top, under = parts_of(w, p)
        w.over(paint, np.clip(-s.read(spine, x, z) / 0.3, 0, 1) * under * (z > 38), (0.020, 0.020, 0.021), rough=0.24, metal=0.3)
        w.over(paint, np.clip(-s.read(plate, x, z) / 0.2, 0, 1) * under, (0.026, 0.026, 0.027), rough=0.34, metal=0.4)
        w.over(paint, np.clip(-s.read(hexed, x, z) / 0.2, 0, 1) * under, (0.010, 0.010, 0.011), rough=0.4)
        w.over(paint, np.clip(1 - np.abs(s.read(hexed, x, z)) / 0.35, 0, 1) * under, (0.07, 0.07, 0.072), rough=0.3, metal=0.6)
        w.over(paint, np.clip(-s.read(tail, x, z) / 0.2, 0, 1) * (y < w.seam_at(z) + 1) * ~face, (0.55, 0.55, 0.54), rough=0.22, metal=1)
        b = s.read(badge, x, z)
        w.over(paint, np.clip(-b / 0.15, 0, 1) * under, (0.55, 0.55, 0.54), rough=0.25, metal=0.9, height=0.12)
        w.over(paint, np.clip((-b - 0.5) / 0.12, 0, 1) * under * (z > 84.4), (0.03, 0.03, 0.032), rough=0.3)
        w.over(paint, np.clip((-b - 0.5) / 0.12, 0, 1) * under * (z <= 84.4), (0.46, 0.012, 0.016), rough=0.3)
        w.over(paint, name.read(N, x, z) * under, (0.75, 0.75, 0.74), rough=0.2, metal=0.9)
        w.over(paint, two.read(T, x, z) * under, (0.85, 0.84, 0.82), rough=0.3)
        w.over(paint, ((np.abs(x - c) < 0.34) & (z > 44) & (z < 73) & under) * 1.0, pale, rough=0.3, metal=0.6)
        w.over(paint, faint.read(F, x, z) * under, (0.16, 0.16, 0.165), rough=0.3, metal=0.4)
        w.over(paint, loft.read(L, x, z) * under, pale, rough=0.35)
        w.over(paint, script.read(Q, x, z) * under, pale, rough=0.35)
        bolt_on(w, paint, x, z, under, *bolt, face=(0.03, 0.03, 0.031), text=False)
        # the face has the same lines as its smaller brother
        f = y - 31
        w.over(paint, face * 1.0, (0.030, 0.029, 0.028), rough=0.36, metal=0.6)
        half = 24.0 - 0.09 * f
        w.over(paint, np.clip((half - np.abs(x)) / 0.2, 0, 1) * face, (0.042, 0.041, 0.040), rough=0.34 + 0.05 * grain.read(x, y, 9.0, 0.12), metal=0.8)
        inside = (f > -22) & (f < 24) & face
        w.over(paint, np.clip(1 - np.abs(np.abs(x) - half) / 0.45, 0, 1) * inside * 1.6, pale, rough=0.5, metal=0, height=-0.06)
        for q in (-1, 0, 1):
            far = np.abs(x) - half
            reach = 14.0 - 3.0 * (q == 1) - 5.0 * (q == -1)
            w.over(paint, np.clip((0.75 * (1 - far / (reach + 3)) - np.abs(f - 1 - q * 10.5)) / 0.12, 0, 1) * (far > 0) * (far < reach) * face, pale, rough=0.5, metal=0, height=-0.06)
        return paint
    w.finish("gts2", field, look, out)


def gts2_fairway(out):
    w = Wood(width=106, depth=87, tall=39, loft=15, lie=57.5, seam=(18, 15), front=11, hosel=(-33, 13, 73), bulge=260, roll=280, step=0.38)
    s, D = w.sheet, w.depth
    c = 0.0
    spine = s.outline(np.array([(c - 15, 24), (c + 15, 24), (c + 7.5, D + 8), (c - 7.5, D + 8)]))
    wings = [s.outline(np.array([(c + sx * 14, 40), (c + sx * 29, 36), (c + sx * 24, D + 8), (c + sx * 10, D + 8)])) for sx in (1, -1)]
    # two weights in arrow shaped wells, joined by a silver window at the front
    wells = [s.outline(rounded([(sx * 14.5, 17), (sx * 28.5, 14.5), (sx * 31.5, 21), (sx * 29, 33), (sx * 20, 44), (sx * 17, 31)], 1.4)) for sx in (1, -1)]
    window = s.outline(rounded([(-11.5, 14.6), (11.5, 14.6), (9.4, 19.8), (-9.4, 19.8)], 0.8))
    badge = s.outline(np.array([(c - 3.8, 53), (c + 2.2, 51.4), (c + 3.8, 73), (c - 2.2, 74.6)]))
    bolts = [((22.6, 23.0), 4.5), ((-22.6, 23.0), 4.5)]

    def dip(x, z):
        h = -0.8 * ramp(0.6, -3.0, s.read(spine, x, z)) * ramp(20, 28, z)
        for g in wings:
            h = h + 1.1 * ramp(0.5, -4.0, s.read(g, x, z))
        for g in wells:
            h = h + 0.8 * ramp(0.3, -1.1, s.read(g, x, z))
        return (h + 0.4 * ramp(0.2, -0.7, s.read(window, x, z))).astype(np.float32)
    field = w.carve(dip=dip, melt=11.0)
    art = lambda: Art((-60, -14), (60, 95), 18)
    name = art().words("GTS", (c + 0.2, 65.6), 3.0, "Futura.ttc", turn=270, index=2, wide=1.45, slant=0.12)
    two = art().words("2", (c + 0.2, 56.0), 3.0, "Futura.ttc", turn=270, index=2, wide=1.4, slant=0.12)
    loft = art().words("15.0", (-39, 22), 2.6, "Futura.ttc", turn=230, wide=1.3)
    script = art().words("Titleist", (40, 32), 4.0, "SnellRoundhand.ttc", turn=250, index=2, outline=0.03)
    N, T, L, Q = (a.sheet(0.02) for a in (name, two, loft, script))
    pale = (0.62, 0.61, 0.58)

    def look(p, n, side):
        x, y, z = p.T
        paint = w.blank(p, BLACK * 0.75, 0.07)
        face, top, under = parts_of(w, p)
        w.over(paint, np.clip(-s.read(spine, x, z) / 0.3, 0, 1) * under, (0.030, 0.030, 0.031), rough=0.28, metal=0.5)
        for g in wells:
            d = s.read(g, x, z)
            w.over(paint, np.clip(-d / 0.2, 0, 1) * under, (0.014, 0.014, 0.015), rough=0.36, metal=0.2)
            w.over(paint, np.clip(1 - np.abs(d) / 0.35, 0, 1) * under, (0.07, 0.07, 0.072), rough=0.3, metal=0.6)
        w.over(paint, np.clip(-s.read(window, x, z) / 0.2, 0, 1) * under, (0.60, 0.60, 0.59), rough=0.22, metal=1)
        b = s.read(badge, x, z)
        w.over(paint, np.clip(-b / 0.15, 0, 1) * under, (0.55, 0.55, 0.54), rough=0.25, metal=0.9, height=0.1)
        w.over(paint, np.clip((-b - 0.45) / 0.12, 0, 1) * under * (z > 59.4), (0.03, 0.03, 0.032), rough=0.3)
        w.over(paint, np.clip((-b - 0.45) / 0.12, 0, 1) * under * (z <= 59.4), (0.46, 0.012, 0.016), rough=0.3)
        w.over(paint, name.read(N, x, z) * under, (0.75, 0.75, 0.74), rough=0.2, metal=0.9)
        w.over(paint, two.read(T, x, z) * under, (0.85, 0.84, 0.82), rough=0.3)
        w.over(paint, ((np.abs(x - c) < 0.28) & (z > 23) & (z < 49) & under) * 1.0, (0.30, 0.30, 0.29), rough=0.3, metal=0.6)
        w.over(paint, loft.read(L, x, z) * under, pale, rough=0.35)
        w.over(paint, script.read(Q, x, z) * under, pale, rough=0.35)
        for b in bolts:
            bolt_on(w, paint, x, z, under, *b, face=(0.03, 0.03, 0.031), text=False)
        # a silver face with thin lines that get shorter on the way down
        f = y - 19
        shape = np.clip((38 - 0.012 * f ** 2 - np.abs(x + 0.25 * f)) / 0.3, 0, 1) * np.clip((14.5 - np.abs(f)) / 0.3, 0, 1) * face
        w.over(paint, face * 1.0, (0.020, 0.020, 0.021), rough=0.3, metal=0.4)
        w.over(paint, shape, (0.40, 0.40, 0.395), rough=0.34 + 0.05 * grain.read(x, y, 9.0, 0.12), metal=0.95)
        for q in range(-2, 3):
            line = (np.abs(f - q * 4.2) < 0.24) & (np.abs(x + 1.5) < 27 + 3.2 * q) & face
            w.over(paint, line * 1.0, (0.12, 0.12, 0.12), rough=0.5, metal=0.4, height=-0.1)
        return paint
    w.finish("gts2-fairway", field, look, out, count=28000)


def rkt_hybrid(out):
    w = Wood(width=100, depth=62, tall=38, loft=19, lie=59, seam=(17, 14), front=11, hosel=(-31, 11.5, 72), bulge=300, roll=400, step=0.34)
    s, D = w.sheet, w.depth
    # a wedge of grey carbon toward the toe, an arrow behind the weight, and the weight's long red plate near the front
    toe = s.outline(rounded([(38, 26), (56, 40), (34, 72), (8, 74), (3, 53), (14, 38)], 2.0))
    heel = s.outline(rounded([(-22, 46), (-40, 24), (-52, 34), (-34, 60), (-18, 66)], 2.0))
    arrow = s.outline(rounded([(9.5, 45), (0, 50), (-11, 47), (-12, 41), (0, 43.4), (9, 38.6)], 1.0))
    plate = s.outline(rounded([(-4, 15), (13, 12.5), (18, 16.5), (10, 25.5), (-3, 27), (-14.5, 23), (-16.5, 18.5)], 1.6))
    bolt = ((0.4, 20.0), 4.4)

    def dip(x, z):
        h = 0.0
        for g in (toe, heel):
            h = h + 0.9 * ramp(0.4, -2.0, s.read(g, x, z))
        return (h + 0.7 * ramp(0.3, -1.2, s.read(arrow, x, z)) + 0.9 * ramp(0.3, -1.0, s.read(plate, x, z))).astype(np.float32)
    field = w.carve(dip=dip, melt=11.0, seam_round=1.8)
    art = lambda: Art((-58, -14), (58, 72), 20)
    grey = art().words("ZXi", (14.6, 52.6), 2.7, "Futura.ttc", turn=242, index=2, wide=1.6, slant=0.2)
    white = art().words("RKT", (25.4, 41.6), 2.7, "Futura.ttc", turn=236, index=2, wide=1.6, slant=0.2).words("SRIXON", (39, 19), 2.7, "Futura.ttc", turn=200, index=2, slant=0.1).words("3", (-25.6, 38), 2.8, "Futura.ttc", turn=195, index=2, wide=1.4).words("19", (-29.8, 36.4), 1.6, "Futura.ttc", turn=195, wide=1.3)
    G, W = grey.sheet(0.02), white.sheet(0.02)
    dark, light = np.array([0.011, 0.011, 0.011]), np.array([0.034, 0.034, 0.035])

    def look(p, n, side):
        x, y, z = p.T
        paint = w.blank(p, (0.013, 0.013, 0.0135), 0.42)
        face, top, under = parts_of(w, p)
        paint["height"] += 0.003 * grain.read(x, z, 0.16)
        w.over(paint, under * 1.0, (0.018, 0.018, 0.019), rough=0.36, metal=0.4)
        for g in (toe, heel):
            d = s.read(g, x, z)
            w.carbon(paint, np.clip(-d / 0.2, 0, 1) * under, x, z, 1.0, dark, light, rough=0.42)
            w.over(paint, np.clip(1 - np.abs(d) / 0.35, 0, 1) * under, (0.005, 0.005, 0.005), rough=0.5)
        w.over(paint, np.clip(-s.read(arrow, x, z) / 0.2, 0, 1) * under, (0.007, 0.007, 0.007), rough=0.45)
        d = s.read(plate, x, z)
        w.over(paint, np.clip(-d / 0.2, 0, 1) * under, (0.016, 0.016, 0.017), rough=0.4)
        w.over(paint, np.clip(1 - np.abs(d + 0.6) / 0.36, 0, 1) * under, (0.42, 0.030, 0.026), rough=0.35)
        bolt_on(w, paint, x, z, under, *bolt, ring=(0.02, 0.02, 0.021), face=(0.20, 0.20, 0.205), text=False)
        w.over(paint, grey.read(G, x, z) * under, (0.13, 0.13, 0.135), rough=0.35, metal=0.3)
        w.over(paint, white.read(W, x, z) * under, (0.74, 0.74, 0.73), rough=0.4)
        f = y - 18
        w.over(paint, face * 1.0, (0.020, 0.020, 0.021), rough=0.38 + 0.04 * grain.read(x, y, 9.0, 0.12), metal=0.5)
        for q in range(-2, 3):
            line = (np.abs(f - q * 4.0) < 0.26) & (np.abs(x) < 26 + 3.4 * q) & face
            w.over(paint, line * 1.0, (0.24, 0.24, 0.24), rough=0.5, metal=0, height=-0.08)
        return paint
    w.finish("zxi-rkt-hybrid", field, look, out, count=28000)


def rkt_max(out):
    w = Wood(width=125, depth=121, tall=62, loft=10.5, lie=59, seam=(26, 25))
    s, D = w.sheet, w.depth
    # one weight at the very back, and a keel that opens up toward the face
    keel = s.outline(rounded([(11, D + 10), (24, 62), (34, 34), (38, -30), (-40, -30), (-38, 30), (-30, 52), (-12, D + 10)], 3.0))
    front = s.outline(rounded([(-80, -30), (80, -30), (80, 24), (44, 26), (34, 20), (-34, 20), (-46, 30), (-80, 24)], 3.0))
    arrow = [(27, 32), (8, 76), (-9, 76), (-28, 44)]
    plate = s.outline(rounded([(-15, D - 13), (-8, D - 17), (8, D - 17), (15, D - 13), (12, D - 4), (-12, D - 4)], 1.6))
    bolt = ((0.0, D - 10.6), 4.4)

    def dip(x, z):
        h = -1.2 * ramp(0.4, -4.0, s.read(keel, x, z)) * ramp(10, 30, z)
        return (h + 1.0 * ramp(0.3, -1.0, s.read(plate, x, z))).astype(np.float32)
    field = w.carve(dip=dip)
    art = lambda: Art((-66, -14), (66, 126), 16)
    drawn = art().line(arrow, 1.3)
    grey = art().words("ZXi", (28.6, 86), 4.8, "Futura.ttc", turn=258, index=2, wide=1.7, slant=0.2)
    white = art().words("RKT", (33.4, 63), 4.2, "Futura.ttc", turn=258, index=2, wide=1.7, slant=0.2).words("SRIXON", (47, 28), 3.8, "Futura.ttc", turn=212, index=2, slant=0.1).words("10.5", (-49, 42), 3.0, "Futura.ttc", turn=205, wide=1.35)
    mid = art().words("MAX", (-34, 62), 2.8, "Futura.ttc", turn=310, wide=1.7, slant=0.15)
    G, W, M, A = (a.sheet(0.02) for a in (grey, white, mid, drawn))
    dark, light = np.array([0.011, 0.011, 0.011]), np.array([0.030, 0.030, 0.031])

    def look(p, n, side):
        x, y, z = p.T
        paint = w.blank(p, (0.013, 0.013, 0.0135), 0.45)
        face, top, under = parts_of(w, p)
        paint["height"] += 0.003 * grain.read(x, z, 0.16)
        w.carbon(paint, top * ramp(44, 22, z) * 0.9 * (z > 6), x, z, 1.4, dark, light, rough=0.45)
        edge = s.read(keel, x, z)
        w.carbon(paint, np.clip(edge / 0.2, 0, 1) * under * (s.read(front, x, z) > 0), x, z, 1.0, dark, light * 1.1, rough=0.42)
        w.over(paint, np.clip(-edge / 0.2, 0, 1) * under * (s.read(front, x, z) > 0), (0.024, 0.024, 0.025), rough=0.36, metal=0.4)
        w.over(paint, np.clip(1 - np.abs(edge) / 0.35, 0, 1) * under, (0.006, 0.006, 0.006), rough=0.5)
        w.over(paint, drawn.read(A, x, z) * under, (0.005, 0.005, 0.005), rough=0.5, height=-0.3)
        d = s.read(plate, x, z)
        w.over(paint, np.clip(-d / 0.2, 0, 1) * under, (0.016, 0.016, 0.017), rough=0.4)
        w.over(paint, np.clip(1 - np.abs(d + 0.6) / 0.4, 0, 1) * under, (0.42, 0.030, 0.026), rough=0.35)
        bolt_on(w, paint, x, z, under, *bolt, ring=(0.02, 0.02, 0.021), face=(0.20, 0.20, 0.205), text=False)
        w.over(paint, grey.read(G, x, z) * under, (0.13, 0.13, 0.135), rough=0.35, metal=0.3)
        w.over(paint, white.read(W, x, z) * under, (0.74, 0.74, 0.73), rough=0.4)
        w.over(paint, mid.read(M, x, z) * under, (0.36, 0.36, 0.36), rough=0.4)
        rkt_face(w, paint, face, x, y - 31)
        return paint
    w.finish("zxi-rkt-max", field, look, out)


# the face both rkt drivers share: thin lines across the middle and broken grey hatching on both sides
def rkt_face(w, paint, face, x, f):
    w.over(paint, face * 1.0, (0.018, 0.018, 0.019), rough=0.38, metal=0.5)
    half = 21 - 0.05 * f
    inside = (np.abs(f) < 20) & face
    w.over(paint, ((np.abs(f / 2.4 % 1 - 0.5) < 0.07) & (np.abs(x) < half - 1.5) & inside) * 0.8, (0.12, 0.12, 0.12), rough=0.5)
    far = np.abs(x) - half
    row = np.floor(f / 1.5)
    dash = (np.abs(f / 1.5 % 1 - 0.5) < 0.27) & (((x + row * 1.37) / 2.3 % 1) < 0.80) & (far > 0) & (far < 15 - 0.018 * f ** 2) & inside
    w.over(paint, dash * 0.85, (0.42, 0.42, 0.42), rough=0.5, metal=0)


HEADS = {"qi4d": qi4d, "gts3": gts3, "qi4d-fairway": qi4d_fairway, "quantum-hybrid": quantum_hybrid,
         "g440k": g440k, "zxi-rkt": zxi_rkt, "jpx-one": jpx_one, "quantum-max": quantum_max,
         "quantum-fairway": quantum_fairway, "g440-hybrid": g440_hybrid, "optm-ls": optm_ls,
         "gts2": gts2, "gts2-fairway": gts2_fairway, "zxi-rkt-hybrid": rkt_hybrid, "zxi-rkt-max": rkt_max}

if __name__ == "__main__":
    # a folder, then the names to carve. all of them without any
    for name in sys.argv[2:] or HEADS:
        HEADS[name](sys.argv[1])
