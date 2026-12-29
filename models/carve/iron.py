# irons and wedges. the head is carved lying on its face: x runs from the heel to the toe, y up the face, z back from the face
import math

import numpy as np

from bake import bake, save
from paint import Art, Grain, weave
from solid import Block, Sheet, both, curve, join, ramp, rod, rounded

STEEL = np.array([0.62, 0.61, 0.59])
BRIGHT = np.array([0.74, 0.735, 0.725])
grain = Grain(3)


class Iron:
    heel_x, hosel_r, hosel_top = -36.0, 6.45, 62.0

    def __init__(self, blade=77, heel=27, toe=54, sole=17.5, top=4.6, loft=33, lie=62, offset=2.6, camber=1.2, bounce=6, step=0.32, wedge=False):
        self.__dict__.update(blade=blade, heel=heel, toe=toe, sole=sole, top=top, loft=math.radians(loft), lie=math.radians(lie), offset=offset, camber=camber, step=step, wedge=wedge)
        self.tip = self.heel_x + blade
        self.tilt = math.tan(self.loft - math.radians(bounce))
        k, h, t = self.tip, heel, toe
        e = self.heel_x
        if wedge:
            pts = [(e - 11, h * 0.92), (e, h * 0.99), (e + 14, h + (t - h) * 0.20), (e + 32, h + (t - h) * 0.55), (k - 25, h + (t - h) * 0.88), (k - 14, t - 0.4), (k - 6, t - 4.4), (k - 1.2, t * 0.77),
                   (k, t * 0.55), (k - 3.0, t * 0.32), (k - 11, t * 0.125), (k - 24, 2.0), (k - 40, 0.2), (k - 56, 0.6), (e + 8, 2.8), (e - 3, 6.4), (e - 10, 14.0)]
        else:
            pts = [(e - 11, h * 0.93), (e, h * 0.985), (e + 14, h + (t - h) * 0.16), (e + 32, h + (t - h) * 0.46), (k - 26, h + (t - h) * 0.80), (k - 13, t - 0.5), (k - 6.2, t - 2.6), (k - 1.4, t * 0.80),
                   (k, t * 0.58), (k - 2.2, t * 0.33), (k - 8, t * 0.13), (k - 19, 1.4), (k - 38, 0.0), (k - 56, 0.25), (e + 8, 1.6), (e - 3, 5.2), (e - 10, 13.0)]
        self.edge = curve(pts, 420)
        # the shaft's line, in the carving's own directions
        up = np.array([-math.cos(self.lie), math.sin(self.lie) * math.cos(self.loft), -math.sin(self.lie) * math.sin(self.loft)])
        lead = self.hosel_r - offset
        foot = np.array([self.heel_x - 9.5 + 14 / math.tan(self.lie), lead * math.sin(self.loft), lead * math.cos(self.loft)])
        self.up, self.foot = up, foot
        self.rim = foot + up * self.hosel_top
        self.block = Block((self.rim[0] - 9, -2.5, self.rim[2] - 9), (self.tip + 2.5, max(self.rim[1] + 6, toe + 3), sole * 1.05 + 9), step)
        self.sheet = Sheet((self.rim[0] - 12, -40), (self.tip + 6, 90), 0.2)
        self.rimline = self.sheet.outline(self.edge)

    # how far a spot is inside the head's outline. the sole leans back under the head, so the outline slides up with depth
    def slide(self, y, z):
        low = 1 - ramp(6, 30, y)
        z = np.clip(z, 0, 40)
        return y - (z * self.tilt + self.camber * 4 * (z / self.sole - 0.5) ** 2 - self.camber) * low * (z > 0)

    # how thick it is without any features: a wedge shape, thin on top
    def plain(self, x, y, power=1.2):
        top = self.heel + np.clip(x - self.heel_x, 0, self.blade - 12) * (self.toe - self.heel) / (self.blade - 16)
        q = np.clip(y / top, 0, 1)
        deep = self.sole * (0.97 - 0.30 * ramp(self.tip - 34, self.tip + 4, x))
        return self.top + (deep - self.top) * (1 - q) ** power

    def carve(self, back, round_front=1.2, round_back=1.5, melt=14.0):
        b = self.block
        x2, y2 = b.x[:, :, 0], b.y[:, :, 0]
        x2, y2 = np.broadcast_arrays(x2, y2)
        rim = self.sheet.read(self.rimline, np.broadcast_to(b.x, b.shape), self.slide(b.y, b.z) * np.ones(b.shape, np.float32))
        thick = back(x2, y2).astype(np.float32)[:, :, None]
        slab = both(rim, -b.z, round_front)
        # the back is steep in places, so its distance has to be scaled by how steep it is
        gx, gy = np.gradient(thick[:, :, 0], b.step)
        slab = both(slab, (b.z - thick) / np.sqrt(1 + gx ** 2 + gy ** 2)[:, :, None], round_back)
        # the neck: starts inside the heel, bends, then goes straight up the shaft's line. a chain of balls close enough to look like one sweep
        start, bend, end = np.array([self.heel_x + 5, self.heel * 0.46, 5.0]), self.foot + self.up * 17, self.foot + self.up * 36
        neck = rod(b.x, b.y, b.z, end - self.up * 0.5, self.rim, self.hosel_r)
        spots = [(1 - t) ** 2 * start + 2 * t * (1 - t) * bend + t ** 2 * end for t in np.linspace(0, 1, 13)]
        sizes = self.hosel_r * (0.74 + 0.26 * ramp(0, 0.75, np.linspace(0, 1, 13)))
        for p, q, ra, rb in zip(spots, spots[1:], sizes, sizes[1:]):
            neck = np.minimum(neck, rod(b.x, b.y, b.z, p, q, ra, rb, flat=False))
        return join(slab, neck, melt).astype(np.float32), rim

    # up along the shaft: how far, and how far round
    def along(self, p):
        q = p - self.foot
        d = q @ self.up
        return d, np.linalg.norm(q - d[:, None] * self.up, axis=1)

    # what every steel head shares: the face with its grooves, a blasted hitting area, the brushed body and the hosel
    def steel(self, p, n, side, grooves=13, low=5.2, pitch=3.45, sand=(None, None), rough=0.33, color=STEEL):
        x, y, z = p.T
        count = len(p)
        paint = {"color": np.tile(color, (count, 1)).astype(np.float32), "metal": np.ones(count, np.float32), "rough": np.full(count, rough, np.float32),
                 "coat": np.zeros(count, np.float32), "height": np.zeros(count, np.float32)}
        # brushed along the blade, long thin scratches
        paint["rough"] += 0.035 * grain.read(x, y + z, 6.0, 0.11) + 0.02 * grain.read(x, y, 9.0, 9.0)
        paint["color"] *= (1 + 0.025 * grain.read(x + 40, y + z, 9.0, 0.10))[:, None]
        paint["height"] += 0.0011 * grain.read(x, y + z, 7.0, 0.16)
        face = (n[:, 2] < -0.95) & (z < 0.6)
        x0, x1 = sand[0] if sand[0] is not None else self.heel_x + 3.5, sand[1] if sand[1] is not None else self.heel_x + 57
        blast = face & (x > x0 - 1.4) & (x < x1 + 1.4)
        paint["rough"] = np.where(blast, 0.46 + 0.03 * grain.read(x, y, 0.12), paint["rough"])
        paint["color"] = np.where(blast[:, None], color * 0.80, paint["color"])
        paint["height"] = np.where(blast, 0.004 * grain.read(x, y, 0.14), paint["height"])
        # the grooves, cut short where the top of the blade comes down
        top = np.interp(x, *self.topline())
        for i in range(grooves):
            v = low + i * pitch
            start = max(x0, float(np.interp(v + 3.6, self.topline()[1], self.topline()[0])) if v + 3.6 > self.topline()[1][0] else x0)
            off = np.hypot(np.clip(np.maximum(start - x, x - x1), 0, None), y - v)
            inside = np.clip((0.42 - off) / 0.10, 0, 1) * face
            paint["height"] -= 0.30 * np.clip(1 - off / 0.46, 0, 1) * face
            paint["color"] *= (1 - 0.86 * inside)[:, None]
            paint["rough"] = paint["rough"] + (0.6 - paint["rough"]) * inside
        d, r = self.along(p)
        return paint, d

    def topline(self):
        e = self.edge
        up = e[(e[:, 1] > self.heel * 0.9) & (e[:, 0] < self.tip - 13) & (e[:, 0] > self.heel_x - 14)]
        up = up[np.argsort(up[:, 0])]
        return up[:, 0], np.maximum.accumulate(up[:, 1])

    # engraved and filled with paint
    @staticmethod
    def engrave(paint, ink, color, depth=0.12, rough=0.45, metal=0.0):
        ink = np.clip(ink, 0, 1)
        paint["height"] -= depth * ink
        paint["color"] += (np.asarray(color) - paint["color"]) * ink[:, None]
        paint["rough"] += (rough - paint["rough"]) * ink
        paint["metal"] += (metal - paint["metal"]) * ink

    # onto the page's directions: shaft straight up, face toward +x, toe toward +z, zero at the top of the hosel
    def move(self):
        front = np.array([0, -math.sin(self.loft), -math.cos(self.loft)])
        toe = np.cross(front, self.up)
        assert abs(front @ self.up) < 1e-6
        turn = np.stack([front, self.up, toe]) * 0.001
        return turn, -turn @ self.rim

    def finish(self, name, field, look, out, count=26000, size=2048):
        part = bake(self.block, field, look, count, size, front=(1, 1, 1.5), weights={0: 0.7, 3: 0.7, 1: 0.7, 4: 0.7, 5: 0.8})
        print(name, save(f"{out}/{name}.glb", {"head": part}, self.move()) // 1024, "KB")


def t100(out):
    k = Iron(blade=77.5, heel=27, toe=53.5, sole=17, top=4.4, offset=2.2)
    s = k.sheet
    e, t = k.heel_x, k.tip
    # the shelf runs from the toe down to the heel, and the pocket above it tapers to a point
    pocket = s.outline(np.vstack([curve([(t - 5.2, 27.0), (t - 4.6, 36), (t - 6.8, 43.5), (t - 12.5, 47.4), (t - 24, 44.8), (e + 32, 36.8), (e + 14, 29.6), (e + 9.5, 27.0)], 200, closed=False),
                                     [(e + 9, 25.8), (e + 11, 24.6), (e + 30, 23.6), (t - 25, 23.4), (t - 9, 24.0)]]))
    line = Sheet(s.low, s.low + (np.array(s.shape) - 1) * s.step, s.step)

    def back(x, y):
        # one flat back, thick at the sole and thin on top
        thick = 12.4 - 0.160 * (y - 8)
        thick = thick - 4.0 * ramp(e + 26, e - 8, x)
        inside = s.read(pocket, x, y)
        floor = 3.0
        return thick + (floor - thick) * ramp(0.0, -2.1, inside)

    field, _ = k.carve(back, round_back=1.3)
    art = Art((e - 5, 0), (t + 5, 60), 26)
    art.words("Titleist", (e + 41, 14.8), 4.7, "SnellRoundhand.ttc" if False else "/System/Library/Fonts/Supplemental/SnellRoundhand.ttc", turn=180, index=2, outline=0.05)
    small = Art((e - 5, 0), (t + 5, 60), 26).words("T100", (t - 12.4, 27.6), 1.9, "Arial Bold.ttf", turn=180, wide=1.35)
    name, tag = art.sheet(0.02), small.sheet(0.02)
    sole = Art((e, -2), (t, 24), 26).words("7", (t - 17, 9.0), 5.2, "Arial.ttf", turn=180)
    number = sole.sheet(0.02)

    def look(p, n, side):
        paint, d = k.steel(p, n, side)
        x, y, z = p.T
        rear = n[:, 2] > 0.45
        inside = s.read(pocket, x, y)
        # the pocket's floor is blasted, a shade darker
        floor = np.clip((-inside - 2.0) / 0.3, 0, 1) * rear
        paint["rough"] += (0.42 - paint["rough"]) * floor
        paint["color"] *= (1 - 0.16 * floor)[:, None]
        k.engrave(paint, art.read(name, x, y) * rear, (0.012, 0.012, 0.013))
        k.engrave(paint, small.read(tag, x, y) * rear, (0.012, 0.012, 0.013))
        # a bright line cut along the shelf
        flash = np.clip(1 - np.abs(y - (26.9 - 0.012 * (x - e))) / 0.42, 0, 1) * rear * ramp(e + 12, e + 13, x) * (x < t - 18)
        paint["rough"] += (0.10 - paint["rough"]) * np.clip(flash * 2, 0, 1)
        paint["color"] += (BRIGHT * 1.1 - paint["color"]) * np.clip(flash * 2, 0, 1)[:, None]
        under = n[:, 1] < -0.5
        k.engrave(paint, sole.read(number, x, z) * under, (0.012, 0.012, 0.013))
        return paint

    k.finish("t100", field, look, out)


def sm11(out):
    k = Iron(blade=76, heel=31, toe=63, sole=22, top=3.6, loft=54, lie=64, offset=1.0, bounce=10, camber=1.6, wedge=True, step=0.36)
    e, t = k.heel_x, k.tip
    # where the thick lower part steps down to the flat blade, a soft arch from heel to toe
    step = lambda x: 25.0 + 0.10 * (x - e) - 0.0016 * (x - (e + 40)) ** 2

    def back(x, y):
        s0 = step(x)
        blade = 5.3 - 0.034 * (y - 20)
        thick = 15.5 - 0.27 * (y - 8)
        thick = blade + np.maximum(thick - blade, 0) * ramp(s0 + 2.4, s0 - 2.6, y)
        return thick - 3.0 * ramp(e + 22, e - 8, x)

    field, _ = k.carve(back, round_front=1.5, round_back=2.2, melt=15.0)
    bar = k.sheet
    turn = 176
    mid = np.array([e + 44, 35.4])
    a = math.radians(turn - 180)
    spin = np.array([[math.cos(a), -math.sin(a)], [math.sin(a), math.cos(a)]])
    place = lambda pts: np.asarray(pts, float) @ spin.T + mid
    outer = bar.outline(place([(-25, 2.0), (21, 2.0), (25, -2.0), (-21, -2.0)]))
    inner = bar.outline(place([(-17.5, 1.25), (16, 1.25), (18.5, -1.25), (-15, -1.25)]))
    art = lambda: Art((e - 5, 0), (t + 5, 66), 26)
    words = art().words("VOKEY DESIGN", mid, 1.45, "Arial.ttf", turn=turn, wide=1.5, track=0.28)
    title = art().words("SM11", (e + 42, 18.0), 3.4, "Futura.ttc", turn=180, wide=1.4, index=2, track=0.08)
    under = Art((e, -2), (t, 34), 26).words("54", (t - 13, 10.5), 4.6, "Futura.ttc", turn=180, slant=0.12).words("10S", (t - 14, 16.5), 2.7, "Futura.ttc", turn=180, slant=0.12)
    w, h, u = words.sheet(0.02), title.sheet(0.02), under.sheet(0.02)
    ink = (0.012, 0.012, 0.013)

    def look(p, n, side):
        paint, d = k.steel(p, n, side, grooves=17, low=5.6, pitch=3.15, sand=(e + 4, e + 56), rough=0.30)
        x, y, z = p.T
        rear = n[:, 2] > 0.45
        q = np.clip(-bar.read(outer, x, y) / 0.12, 0, 1) * rear
        paint["rough"] += (0.12 - paint["rough"]) * q
        paint["color"] += (BRIGHT * 1.08 - paint["color"]) * q[:, None]
        paint["height"] += 0.10 * q
        k.engrave(paint, np.clip(-bar.read(inner, x, y) / 0.12, 0, 1) * rear, ink, depth=0.08)
        words_ink = words.read(w, x, y) * rear
        paint["color"] += (np.array([0.62, 0.62, 0.61]) - paint["color"]) * words_ink[:, None]
        k.engrave(paint, title.read(h, x, y) * rear, ink)
        k.engrave(paint, under.read(u, x, z) * (n[:, 1] < -0.35), ink)
        # machined rings under the collar
        for at in (52.5, 57.0):
            ring = np.clip(1 - np.abs(d - at) / 0.32, 0, 1) * (np.abs(d - at) < 0.32)
            paint["height"] -= 0.14 * ring
            paint["color"] *= (1 - 0.55 * ring)[:, None]
        bright = (d > 52.8) & (d < 56.7) & (y > 30) & (x < e)
        paint["rough"] = np.where(bright, 0.10, paint["rough"])
        return paint

    k.finish("sm11", field, look, out)


INK = (0.012, 0.012, 0.013)


# how much of a shape covers a spot, 1 inside and 0 outside with a thin soft edge
def fill(sheet, field, x, y, soft=0.12):
    return np.clip(-sheet.read(field, x, y) / soft + 0.5, 0, 1)


# a small screw in the toe, flush with the steel
def toe_screw(paint, k, p, n, at, r=3.0, dark=False):
    x, y, z = p.T
    near = (n[:, 0] > 0.35) & (x > k.tip - 22)
    d, t = np.hypot(y - at[0], z - at[1]), np.arctan2(y - at[0], z - at[1])
    disc = np.clip((r - d) / 0.12, 0, 1) * near
    paint["color"] += (np.full(3, 0.02 if dark else 0.55) - paint["color"]) * disc[:, None]
    paint["rough"] += (0.3 - paint["rough"]) * disc
    paint["height"] -= 0.12 * np.clip(1 - np.abs(d - r) / 0.2, 0, 1) * near
    star = np.clip((r * (0.42 + 0.09 * np.cos(6 * t)) - d) / 0.12, 0, 1) * near
    Iron.engrave(paint, star, (0.004, 0.004, 0.004), depth=0.5, rough=0.8)


def sole_number(k, text="7", tall=4.8, font="Arial.ttf"):
    art = Art((k.heel_x, -2), (k.tip, 26), 26).words(text, (k.tip - 17, 9.0), tall, font, turn=180)
    return art, art.sheet(0.02)


def i240(out):
    k = Iron(blade=78, heel=27.5, toe=54.5, sole=18.5, top=5.4, loft=33, offset=2.3)
    s, e, t = k.sheet, k.heel_x, k.tip
    # the cavity takes up most of the back. a long silver badge sits in it, with woven carbon along its top edge
    pocket = s.outline(rounded([(t - 5.6, 15), (t - 5.0, 46), (t - 14, 49.8), (e + 30, 34.6), (e + 9, 26.5), (e + 7, 20), (e + 22, 14.4), (t - 34, 12.2)], [6, 7, 7, 10, 4, 5, 8, 10]))
    badge = s.outline(rounded([(t - 7.4, 22), (t - 7.0, 45), (t - 14.6, 47.6), (e + 30, 32.6), (e + 12, 25.2), (e + 26, 21.6)], [3, 6, 6, 9, 2, 5]))
    slot = s.outline(rounded([(t - 16, 15.2), (t - 20, 20.4), (e + 17, 21.0), (e + 14, 18.6), (e + 26, 15.8)], 1.5))
    cloth = lambda x: 38.6 - 0.150 * (t - 8 - x)

    def back(x, y):
        thick = 13.0 - 0.165 * (y - 8) - 3.5 * ramp(e + 22, e - 8, x)
        into = s.read(pocket, x, y)
        floor = 5.0 - 0.02 * (y - 20)
        thick = thick + (floor - thick) * ramp(0.0, -1.8, into)
        thick = thick + 0.9 * ramp(0.3, -0.5, s.read(badge, x, y))
        return thick - 0.9 * ramp(0.2, -0.6, s.read(slot, x, y))
    field, _ = k.carve(back, round_back=1.5)
    art = lambda: Art((e - 5, 0), (t + 5, 60), 26)
    name = art().words("PING", (t - 17, 28.2), 3.5, "Arial Black.ttf", turn=180, wide=1.05)
    model = art().words("240", (e + 22.4, 26.2), 2.3, "Futura.ttc", turn=180, wide=1.35, slant=0.12, index=2)
    red = art().words("i", (e + 27.9, 26.2), 2.5, "Futura.ttc", turn=180, wide=1.3, slant=0.12, index=2)
    N, M, R = (a.sheet(0.02) for a in (name, model, red))
    num, num_i = sole_number(k)

    def look(p, n, side):
        paint, d = k.steel(p, n, side, rough=0.24)
        x, y, z = p.T
        rear = n[:, 2] > 0.45
        inside = np.clip((-s.read(pocket, x, y) - 1.7) / 0.2, 0, 1) * rear
        paint["rough"] += (0.46 - paint["rough"]) * inside
        paint["height"] += 0.006 * grain.read(x, y, 0.13) * inside
        b = fill(s, badge, x, y) * rear
        paint["rough"] += (0.30 - paint["rough"]) * b
        paint["color"] += (np.array([0.66, 0.66, 0.655]) - paint["color"]) * b[:, None]
        # the carbon strip under a clear skin
        c = b * np.clip((y - cloth(x)) / 0.15, 0, 1) * np.clip((-s.read(badge, x, y) - 0.7) / 0.15, 0, 1)
        over, high = weave(x * 0.98 + y * 0.2, y * 0.98 - x * 0.2, 1.7)
        thread = np.where(over, 0.10, 0.018)[:, None] * (0.55 + 0.45 * high)[:, None] * np.ones(3)
        paint["color"] += (thread - paint["color"]) * c[:, None]
        paint["metal"] += (0.3 - paint["metal"]) * c
        paint["rough"] += (0.22 - paint["rough"]) * c
        seam = np.clip(1 - np.abs(y - cloth(x) + 11.4) / 0.16, 0, 1) * b
        paint["height"] -= 0.05 * seam
        paint["color"] *= (1 - 0.5 * seam)[:, None]
        k.engrave(paint, name.read(N, x, y) * rear, (0.03, 0.03, 0.033), depth=0.05)
        k.engrave(paint, model.read(M, x, y) * rear, (0.03, 0.03, 0.033), depth=0.05)
        k.engrave(paint, red.read(R, x, y) * rear, (0.62, 0.014, 0.018), depth=0.05)
        k.engrave(paint, num.read(num_i, x, z) * (n[:, 1] < -0.5), INK)
        toe_screw(paint, k, p, n, (17.5, 8.0))
        return paint
    k.finish("i240", field, look, out)


def zxi7(out):
    k = Iron(blade=77.5, heel=27, toe=54, sole=18, top=4.8, loft=32, offset=2.8, camber=1.9)
    s, e, t = k.sheet, k.heel_x, k.tip
    # a many sided cavity with chamfered walls, and a second small step inside it
    pocket = s.outline(rounded([(t - 11, 16.5), (t - 5.4, 24), (t - 5.0, 41), (t - 13, 49.0), (e + 30, 34.8), (e + 10, 26.8), (e + 9, 23.6), (e + 14, 18.8), (e + 32, 17.4)], 1.6))
    ledge = s.outline(rounded([(t - 14, 20.5), (t - 20, 24.5), (e + 38, 26.5), (e + 32, 24.6), (e + 18, 23.6), (e + 16, 20.6), (e + 32, 19.4)], 1.0))

    def back(x, y):
        thick = 13.2 - 0.175 * (y - 8) - 3.5 * ramp(e + 22, e - 8, x)
        into = s.read(pocket, x, y)
        floor = 5.4 - 0.05 * (y - 20)
        thick = thick + (floor - thick) * np.clip(-into / 3.2, 0, 1)
        return thick + 1.8 * np.clip(-s.read(ledge, x, y) / 2.2, 0, 1)
    field, _ = k.carve(back, round_back=1.1)
    art = lambda: Art((e - 5, 0), (t + 5, 60), 26)
    name = art().words("ZXi7", (t - 28, 12.6), 3.5, "Futura.ttc", turn=180, wide=1.3, slant=0.12, index=2)
    brand = art().words("SRIXON", (t - 18, 32.0), 2.7, "Futura.ttc", turn=192, wide=1.1, slant=0.12, index=2)
    small = art().words("PUREFRAME", (e + 27, 28.4), 1.05, "Arial.ttf", turn=190, wide=1.4, track=0.25)
    N, B, Q = (a.sheet(0.02) for a in (name, brand, small))
    num, num_i = sole_number(k)

    def look(p, n, side):
        paint, d = k.steel(p, n, side, rough=0.27)
        x, y, z = p.T
        rear = n[:, 2] > 0.45
        into = s.read(pocket, x, y)
        floor = np.clip((-into - 3.0) / 0.3, 0, 1) * rear
        paint["rough"] += (0.40 - paint["rough"]) * floor
        paint["height"] += 0.004 * grain.read(x, y, 0.13) * floor
        # the chamfer round the cavity and the toe end are polished
        shine = np.clip(np.minimum(-into / 0.2, (into + 3.0) / 0.2), 0, 1) * rear
        paint["rough"] += (0.11 - paint["rough"]) * shine
        paint["color"] += (BRIGHT - paint["color"]) * shine[:, None] * 0.8
        k.engrave(paint, name.read(N, x, y) * rear, INK)
        k.engrave(paint, brand.read(B, x, y) * rear, INK, depth=0.08)
        k.engrave(paint, small.read(Q, x, y) * rear, (0.36, 0.36, 0.355), depth=0.05, metal=0.8)
        k.engrave(paint, num.read(num_i, x, z) * (n[:, 1] < -0.5), INK)
        return paint
    k.finish("zxi7", field, look, out)


def p770(out):
    k = Iron(blade=77.5, heel=27, toe=54, sole=19.5, top=4.6, loft=33, offset=2.4)
    s, e, t = k.sheet, k.heel_x, k.tip
    # a hollow head: full in the lower half, then one crisp crease and a thin flat top
    crease = lambda x: 24.5 + 0.155 * (x - e)

    def back(x, y):
        c = crease(x)
        low = 15.0 - 0.13 * (y - 8)
        top = 6.3 - 0.030 * (y - 30)
        thick = top + (low - top) * ramp(c + 2.6, c - 0.4, y)
        return thick - 4.0 * ramp(e + 22, e - 8, x)
    field, _ = k.carve(back, round_back=1.7)
    art = lambda: Art((e - 5, 0), (t + 5, 60), 26)
    brand = art().words("TaylorMade", (e + 40, 19.0), 2.9, "Futura.ttc", turn=180, wide=1.15, slant=0.12, index=2)
    name = art().words("P770", (t - 15.5, 38.5), 2.2, "Futura.ttc", turn=189, wide=1.35, index=2)
    B, N = brand.sheet(0.02), name.sheet(0.02)
    num, num_i = sole_number(k)

    def look(p, n, side):
        paint, d = k.steel(p, n, side, rough=0.34)
        x, y, z = p.T
        rear = n[:, 2] > 0.3
        # the slope of the crease is polished
        c = crease(x)
        shine = np.clip(np.minimum((c + 2.3 - y) / 0.25, (y - c - 0.1) / 0.25), 0, 1) * rear * ramp(e + 6, e + 10, x)
        paint["rough"] += (0.13 - paint["rough"]) * shine
        paint["color"] += (BRIGHT - paint["color"]) * shine[:, None] * 0.7
        k.engrave(paint, brand.read(B, x, y) * rear, INK)
        k.engrave(paint, name.read(N, x, y) * rear, INK)
        k.engrave(paint, num.read(num_i, x, z) * (n[:, 1] < -0.5), INK)
        toe_screw(paint, k, p, n, (19.0, 8.6), r=2.6, dark=True)
        return paint
    k.finish("p770", field, look, out)


def rtz2(out):
    k = Iron(blade=74, heel=32, toe=67, sole=22.5, top=3.6, loft=56, lie=64, offset=0.8, bounce=10, camber=1.6, wedge=True, step=0.36)
    e, t = k.heel_x, k.tip

    # one smooth back with a soft swell that runs up toward the toe
    def back(x, y):
        s0 = 27.0 + 0.10 * (x - e) + 0.0075 * np.clip(x - e - 36, 0, None) ** 2
        blade = 5.4 - 0.030 * (y - 20)
        thick = 15.5 - 0.26 * (y - 8)
        thick = blade + np.maximum(thick - blade, 0) * ramp(s0 + 9, s0 - 5, y)
        return thick - 3.0 * ramp(e + 22, e - 8, x)
    field, _ = k.carve(back, round_front=1.5, round_back=2.4, melt=15.0)
    art = lambda: Art((e - 5, 0), (t + 5, 68), 26)
    name = art().words("Cleveland", (e + 47, 17.5), 3.7, "Brush Script.ttf", turn=183, wide=1.15, outline=0.03)
    model = art().words("RTZ", (e + 17.5, 25.5), 2.9, "Futura.ttc", turn=192, wide=1.45, index=2, slant=0.1).words("2", (e + 11.6, 23.0), 1.7, "Futura.ttc", turn=192, wide=1.3, index=2, slant=0.1)
    under = Art((e, -2), (t, 36), 26).words("56", (t - 13, 10.0), 4.0, "Futura.ttc", turn=180, wide=1.2).words("MID", (t - 13.5, 15.4), 2.2, "Futura.ttc", turn=180, slant=0.15).words("10", (t - 13.5, 19.6), 2.6, "Futura.ttc", turn=180)
    N, M, U = (a.sheet(0.02) for a in (name, model, under))

    def look(p, n, side):
        paint, d = k.steel(p, n, side, grooves=17, low=5.6, pitch=3.15, sand=(e + 4, e + 56), rough=0.36, color=STEEL * 0.98)
        x, y, z = p.T
        rear = n[:, 2] > 0.45
        # round milling left on the toe of the face
        toe = (n[:, 2] < -0.95) & (z < 0.6) & (x > e + 57.5)
        paint["height"] += 0.006 * np.sin(np.hypot(x - e - 20, y - 20) * 2 * np.pi / 0.8) * toe
        k.engrave(paint, name.read(N, x, y) * rear, INK)
        k.engrave(paint, model.read(M, x, y) * rear, INK)
        k.engrave(paint, under.read(U, x, z) * (n[:, 1] < -0.35), INK)
        return paint
    k.finish("rtz2", field, look, out)


def quantum_iron(out):
    k = Iron(blade=80, heel=28, toe=57, sole=21.5, top=6.2, loft=29, lie=62.25, offset=3.71)
    s, e, t = k.sheet, k.heel_x, k.tip
    # a deep cavity with a dark step at the bottom, and a silver plate on its floor
    pocket = s.outline(rounded([(t - 5.6, 21), (t - 6.0, 44), (t - 14, 49.6), (e + 30, 34.0), (e + 10, 26.8), (e + 9, 22.4), (e + 22, 17.0), (e + 38, 13.6), (t - 22, 14.8)], [4, 7, 7, 10, 3, 4, 8, 6, 6]))
    plate = s.outline(rounded([(t - 8.0, 26.0), (t - 8.4, 43.4), (t - 14.8, 47.2), (e + 30, 31.8), (e + 14.5, 26.0), (e + 22, 22.8), (e + 41, 20.2), (t - 26, 25.0)], [2, 5, 5, 8, 2, 2, 3, 3]))
    gem = s.outline(rounded([(e + 18.5, 25.9), (e + 25, 23.6), (e + 41, 22.5), (e + 46.5, 26.6), (e + 42.5, 32.6), (e + 32, 30.6)], 0.9))

    def back(x, y):
        thick = 16.0 - 0.21 * (y - 8) - 4.5 * ramp(e + 22, e - 8, x)
        into = s.read(pocket, x, y)
        floor = 5.2 - 0.02 * (y - 20)
        thick = thick + (floor - thick) * ramp(0.0, -3.0, into)
        thick = thick + 1.0 * ramp(0.3, -0.5, s.read(plate, x, y))
        return thick + 0.6 * ramp(0.2, -0.4, s.read(gem, x, y))
    field, _ = k.carve(back, round_back=1.9)
    art = lambda: Art((e - 5, 0), (t + 5, 60), 26)
    name = art().words("QUANTUM", (e + 33.2, 25.6), 1.75, "Futura.ttc", turn=186, wide=1.35, index=2, track=0.05)
    small = art().words("MAX", (e + 34.4, 28.5), 1.3, "Futura.ttc", turn=186, wide=1.35, index=2)
    dash = art().line([(e + 28.4, 28.0), (e + 30.8, 28.2)], 0.5).line([(e + 38.0, 28.8), (e + 40.4, 29.0)], 0.5)
    brand = art().words("Callaway", (t - 20.0, 33.2), 3.5, "Futura.ttc", turn=190, index=2)
    N, M, R, B = (a.sheet(0.02) for a in (name, small, dash, brand))
    num, num_i = sole_number(k)

    def look(p, n, side):
        # polished chrome everywhere but the face and the cavity
        paint, d = k.steel(p, n, side, rough=0.13)
        x, y, z = p.T
        rear = n[:, 2] > 0.25
        inside = np.clip((-s.read(pocket, x, y) - 0.5) / 0.2, 0, 1) * rear * (z > 2)
        low = inside * np.clip(-s.read(plate, x, y) * -1 / 0.2, 0, 1)
        dark = low * ramp(35, 29, y - 0.13 * (x - e - 30))
        paint["color"] += (np.array([0.045, 0.047, 0.052]) - paint["color"]) * dark[:, None]
        paint["rough"] += (0.34 - paint["rough"]) * dark
        paint["metal"] += (0.6 - paint["metal"]) * dark
        b = fill(s, plate, x, y) * inside
        paint["rough"] += (0.36 - paint["rough"]) * b
        paint["height"] += 0.005 * grain.read(x, y, 0.13) * b
        g = s.read(gem, x, y)
        rim = np.clip(1 - np.abs(g + 0.2) / 0.35, 0, 1) * b
        paint["color"] += (np.array([0.03, 0.03, 0.034]) - paint["color"]) * rim[:, None]
        paint["metal"] += (0.2 - paint["metal"]) * rim
        paint["rough"] += (0.22 - paint["rough"]) * np.clip((-g - 0.6) / 0.15, 0, 1) * b
        # the maker's name is only pressed in, no paint
        k.engrave(paint, brand.read(B, x, y) * b, np.array([0.40, 0.40, 0.40]), depth=0.16, rough=0.3, metal=1)
        k.engrave(paint, name.read(N, x, y) * b, (0.02, 0.02, 0.023), depth=0.04)
        k.engrave(paint, small.read(M, x, y) * b, (0.02, 0.02, 0.023), depth=0.04)
        k.engrave(paint, dash.read(R, x, y) * b, (0.62, 0.014, 0.018), depth=0.04)
        k.engrave(paint, num.read(num_i, x, z) * (n[:, 1] < -0.5), INK)
        return paint
    k.finish("quantum-iron", field, look, out)


def p790(out):
    k = Iron(blade=78, heel=27.5, toe=55.5, sole=20.5, top=5.0, loft=30, lie=62.5, offset=2.8)
    s, e, t = k.sheet, k.heel_x, k.tip
    # full at the bottom, a wide polished slope across the middle, then a flat brushed plate
    slope = lambda x: 18.5 + 0.13 * (x - e)
    strip = s.outline(rounded([(e + 13, 27.6), (e + 18, 23.9), (e + 50, 28.0), (e + 55, 32.6)], 0.5))

    def back(x, y):
        c = slope(x)
        low = 15.5 - 0.12 * (y - 8)
        top = 6.4 - 0.030 * (y - 30)
        thick = top + (low - top) * ramp(c + 8.5, c - 1.0, y)
        thick = thick - 0.5 * ramp(0.15, -0.3, s.read(strip, x, y))
        return thick - 4.0 * ramp(e + 22, e - 8, x)
    field, _ = k.carve(back, round_back=1.7)
    art = lambda: Art((e - 5, 0), (t + 5, 60), 26)
    name = art().words("P\u00b7790", (e + 34.5, 28.0), 2.3, "Futura.ttc", turn=187, wide=1.6, index=2, track=0.05)
    N = name.sheet(0.02)
    num, num_i = sole_number(k)

    def look(p, n, side):
        paint, d = k.steel(p, n, side, rough=0.32)
        x, y, z = p.T
        rear = n[:, 2] > 0.2
        c = slope(x)
        shine = np.clip(np.minimum((c + 7.4 - y) / 0.4, (y - c - 0.4) / 0.4), 0, 1) * rear * ramp(e + 4, e + 9, x) * (z > 3)
        paint["rough"] += (0.11 - paint["rough"]) * shine
        paint["color"] += (BRIGHT - paint["color"]) * shine[:, None] * 0.8
        g = fill(s, strip, x, y) * rear * (z > 3)
        paint["color"] += (np.array([0.24, 0.24, 0.245]) - paint["color"]) * g[:, None]
        paint["rough"] += (0.34 - paint["rough"]) * g
        k.engrave(paint, name.read(N, x, y) * rear, (0.012, 0.012, 0.013), depth=0.05)
        k.engrave(paint, num.read(num_i, x, z) * (n[:, 1] < -0.5), INK)
        toe_screw(paint, k, p, n, (18.0, 8.8), r=2.6, dark=True)
        return paint
    k.finish("p790", field, look, out)


def p7cb(out):
    k = Iron(blade=77, heel=27, toe=54.5, sole=18.5, top=4.6, loft=33, lie=62.5, offset=2.2)
    s, e, t = k.sheet, k.heel_x, k.tip
    # one block of steel: a folded muscle, then two ribbed pockets with a bridge between them
    fold = lambda x: 19.0 + 0.125 * (x - e)
    cave = s.outline(rounded([(t - 6.4, 27), (t - 6.8, 44.5), (t - 14.5, 48.4), (e + 30, 34.6), (e + 9.5, 26.6), (e + 9.5, 23.4), (e + 16, 22.6), (e + 42, 26.2), (t - 17, 24.6)], [3, 7, 7, 10, 2, 2, 3, 3, 3]))
    toe = s.outline(rounded([(t - 8.0, 28.4), (t - 8.4, 43.4), (t - 14.8, 46.6), (t - 27.5, 41.6), (t - 25.0, 29.4), (t - 16.6, 26.2)], [2, 5, 5, 0.8, 0.8, 1.5]))
    heel = s.outline(rounded([(e + 11.4, 26.0), (e + 14.4, 24.2), (e + 26.0, 25.8), (e + 30.6, 33.6), (e + 26, 32.2)], [1, 1, 0.8, 0.8, 4]))

    def back(x, y):
        c = fold(x)
        low = 13.6 - 0.15 * (y - 8)
        # a crease runs the length of the muscle and catches the light
        low = low + 0.8 * np.clip(1 - np.abs(y - c + 4.4) / 4.0, 0, 1)
        thick = low - 3.6 * ramp(e + 22, e - 8, x)
        thick = thick + (6.4 - 0.02 * (y - 20) - thick) * ramp(0.2, -1.7, s.read(cave, x, y))
        for g in (toe, heel):
            thick = thick - 1.0 * ramp(0.1, -0.6, s.read(g, x, y))
        return thick
    field, _ = k.carve(back, round_back=1.5)
    name = Art((e - 5, 0), (t + 5, 60), 26).words("P\u00b77CB", (e + 33.5, 20.0), 2.5, "Futura.ttc", turn=187, wide=1.55, index=2, track=0.05)
    N = name.sheet(0.02)
    num, num_i = sole_number(k)

    def look(p, n, side):
        paint, d = k.steel(p, n, side, rough=0.30)
        x, y, z = p.T
        rear = n[:, 2] > 0.3
        for g in (toe, heel):
            inside = np.clip((-s.read(g, x, y) - 0.7) / 0.15, 0, 1) * rear * (z > 2)
            paint["height"] += 0.16 * np.clip(np.abs((y / 1.35) % 1 - 0.5) * 4 - 0.6, 0, 1) * inside
            paint["color"] *= (1 - 0.30 * inside * (np.abs((y / 1.35) % 1 - 0.5) < 0.17))[:, None]
        k.engrave(paint, name.read(N, x, y) * rear, INK)
        k.engrave(paint, num.read(num_i, x, z) * (n[:, 1] < -0.5), INK)
        return paint
    k.finish("p7cb", field, look, out)


def blueprint_t(out):
    k = Iron(blade=74, heel=26, toe=53.5, sole=17, top=4.0, loft=33, lie=62, offset=1.5)
    s, e, t = k.sheet, k.heel_x, k.tip
    # a small blade. the thick lower half has a bevel all round it and rolls into the thin top along one soft crease
    waist = lambda x: 26.5 + 0.055 * (x - e)
    tab = s.outline(np.array([(t - 7.0, 47.6), (t - 10.8, 45.2), (t - 34.5, 37.4), (t - 36.4, 40.6), (t - 14, 48.6)]))

    def back(x, y):
        c = waist(x)
        low = 13.4 - 0.16 * (y - 8)
        top = 6.6 - 0.10 * (y - c)
        thick = top + (np.maximum(low, top) - top) * ramp(c + 3.6, c - 2.6, y)
        bevel = -s.read(k.rimline, x, y)
        thick = thick - 1.7 * ramp(6.6, 3.8, bevel) * ramp(c + 1, c - 7, y) * ramp(e + 2, e + 16, x)
        return thick - 3.4 * ramp(e + 22, e - 8, x)
    field, _ = k.carve(back, round_back=1.5)
    name = Art((e - 5, 0), (t + 5, 60), 26).words("BLUEPRINT T", (t - 21.8, 42.9), 1.7, "Futura.ttc", turn=198, wide=1.35, index=2, track=0.03)
    N = name.sheet(0.02)
    num, num_i = sole_number(k)

    def look(p, n, side):
        paint, d = k.steel(p, n, side, rough=0.22)
        x, y, z = p.T
        rear = n[:, 2] > 0.3
        g = fill(s, tab, x, y) * rear * (z > 2)
        paint["rough"] += (0.10 - paint["rough"]) * g
        paint["height"] -= 0.05 * g
        k.engrave(paint, name.read(N, x, y) * rear, (0.10, 0.10, 0.105), depth=0.05)
        k.engrave(paint, num.read(num_i, x, z) * (n[:, 1] < -0.5), INK)
        toe_screw(paint, k, p, n, (16.5, 7.4), r=2.9)
        return paint
    k.finish("blueprint-t", field, look, out)


def mg5(out):
    k = Iron(blade=75, heel=31, toe=65, sole=22, top=3.6, loft=56, lie=64, offset=0.9, bounce=12, camber=1.7, wedge=True, step=0.36)
    s, e, t = k.sheet, k.heel_x, k.tip
    # the thick part stops at a slanted edge, with a scooped slash under it that narrows toward the heel
    edge = lambda x: 18.0 + 0.40 * (x - e)
    scoop = s.outline(rounded([(e + 9, 20.6), (e + 30, 26.6), (e + 52, 36.0), (e + 58, 40.6), (e + 40, 35.6), (e + 20, 27.0)], [1, 6, 4, 1.5, 6, 6]))

    def back(x, y):
        c = edge(x)
        blade = 5.3 - 0.030 * (y - 20)
        thick = 16.0 - 0.27 * (y - 8)
        thick = blade + np.maximum(thick - blade, 0) * ramp(c + 3.0, c - 2.0, y)
        thick = thick - 0.9 * ramp(0.4, -1.8, s.read(scoop, x, y))
        return thick - 3.0 * ramp(e + 22, e - 8, x)
    field, _ = k.carve(back, round_front=1.5, round_back=1.9, melt=15.0)
    words = Art((e - 5, 0), (t + 5, 68), 26).words("MILLED GRIND", (e + 39, 43.0), 1.7, "Futura.ttc", turn=205, wide=1.4, index=0, track=0.08)
    under = Art((e, -2), (t, 36), 26).words("56", (t - 13, 10.5), 4.4, "Futura.ttc", turn=180, wide=1.2, index=2)
    small = Art((e, -2), (t, 36), 26).words("SB 12", (t - 13, 16.4), 1.9, "Futura.ttc", turn=180, wide=1.2, index=2)
    M, U, B = (a.sheet(0.02) for a in (words, under, small))

    def look(p, n, side):
        paint, d = k.steel(p, n, side, grooves=17, low=5.6, pitch=3.15, sand=(e + 4, e + 56), rough=0.22)
        x, y, z = p.T
        rear = n[:, 2] > 0.4
        # fine cutter lines across the sole
        sole = (n[:, 1] < -0.35) & (z > 1)
        paint["height"] += 0.010 * np.sin((z + 0.004 * (x - e - 38) ** 2) * 2 * np.pi / 1.1) * sole
        # the face is left raw, so it's a bit darker
        raw = (n[:, 2] < -0.95) & (z < 0.6)
        paint["color"] *= (1 - 0.18 * raw)[:, None]
        k.engrave(paint, words.read(M, x, y) * rear, (0.20, 0.20, 0.205), depth=0.06)
        k.engrave(paint, under.read(U, x, z) * sole, INK)
        k.engrave(paint, small.read(B, x, z) * sole, (0.40, 0.012, 0.016))
        return paint
    k.finish("mg5", field, look, out)


# the makers' photos are taken from an angle. four matching spots (the crook of the neck, the top of the toe, the end of the toe, the low heel)
# line one up with my head, so I can read shapes straight off the photo
class Trace:
    def __init__(self, k, crook, peak, end, low):
        e, t = k.heel_x, k.tip
        mine = [(e + 1, k.heel), (t - 14 if k.wedge else t - 13, k.toe - 0.4), (t, k.toe * (0.55 if k.wedge else 0.58)), (e + 8, 1.6)]
        a = np.hstack([np.array([crook, peak, end, low], float), np.ones((4, 1))])
        self.m = np.linalg.lstsq(a, np.array(mine), rcond=None)[0]

    def __call__(self, pts):
        p = np.atleast_2d(np.asarray(pts, float))
        out = np.hstack([p, np.ones((len(p), 1))]) @ self.m
        return out if np.ndim(pts) > 1 else tuple(out[0])

    # which way a line in the photo runs on the head, for lettering. photos have the sole up, so words are turned over
    def turn(self, a, b):
        d = np.subtract(self(a), self(b))
        return 180 + math.degrees(math.atan2(d[1], d[0]))


# darkens and dulls an area, like a painted or rubber badge
def skin(paint, ink, color, rough=0.35, metal=0.3, height=0.0):
    ink = np.clip(np.asarray(ink, np.float32), 0, 1)
    paint["color"] += (np.asarray(color, np.float32) - paint["color"]) * ink[:, None]
    paint["rough"] += (rough - paint["rough"]) * ink
    paint["metal"] += (metal - paint["metal"]) * ink
    paint["height"] += height * ink


# small woven carbon squares
def cloth(paint, ink, x, y, cell=1.8, light=0.085):
    over, high = weave(x, y, cell)
    skin(paint, ink, (np.where(over, light, 0.014) * (0.55 + 0.45 * high))[:, None] * np.ones(3), rough=0.2, metal=0.2)


def t150(out):
    k = Iron(blade=78.5, heel=27, toe=54, sole=18.5, top=5.0, loft=32, offset=2.6)
    s, e, t = k.sheet, k.heel_x, k.tip
    # a shelf across the middle, a channel right above it, then a flat pocket that comes to a point at the heel
    pocket = s.outline(np.vstack([curve([(t - 4.4, 26.6), (t - 4.0, 36), (t - 6.2, 44.2), (t - 12.5, 48.6), (t - 24, 45.2), (e + 32, 37.0), (e + 14, 29.6), (e + 9.0, 24.8)], 200, closed=False),
                                  [(e + 9, 23.6), (e + 11, 23.0), (e + 30, 23.4), (t - 25, 24.6), (t - 5, 25.6)]]))
    shelf = lambda x: 26.2 + 0.030 * (x - e - 40)

    def back(x, y):
        thick = 13.6 - 0.165 * (y - 8) - 4.0 * ramp(e + 26, e - 8, x)
        thick = thick + (3.6 - thick) * ramp(0.0, -1.8, s.read(pocket, x, y))
        # the channel's upper wall is a second low step
        return thick + 1.0 * ramp(shelf(x) + 5.6, shelf(x) + 6.6, y) * ramp(-1.0, -2.6, s.read(pocket, x, y))
    field, _ = k.carve(back, round_back=1.3)
    art = lambda: Art((e - 5, 0), (t + 5, 60), 26)
    name = art().words("Titleist", (e + 45, 14.6), 5.0, "/System/Library/Fonts/Supplemental/SnellRoundhand.ttc", turn=180, index=2, outline=0.05)
    tag = art().words("T150", (t - 11.5, 30.6), 1.9, "Arial Bold.ttf", turn=182, wide=1.5)
    N, T = name.sheet(0.02), tag.sheet(0.02)
    num, num_i = sole_number(k)

    def look(p, n, side):
        paint, d = k.steel(p, n, side)
        x, y, z = p.T
        rear = n[:, 2] > 0.45
        floor = np.clip((-s.read(pocket, x, y) - 1.8) / 0.3, 0, 1) * rear
        paint["rough"] += (0.42 - paint["rough"]) * floor
        paint["color"] *= (1 - 0.14 * floor)[:, None]
        # a bright line down the middle of the channel
        flash = np.clip((0.55 - np.abs(y - shelf(x) - 3.4)) / 0.15, 0, 1) * floor * (x > e + 18) * (x < t - 21)
        paint["rough"] += (0.10 - paint["rough"]) * flash
        paint["color"] += (BRIGHT * 1.1 - paint["color"]) * flash[:, None]
        k.engrave(paint, name.read(N, x, y) * rear, INK)
        k.engrave(paint, tag.read(T, x, y) * rear, INK, depth=0.06)
        k.engrave(paint, num.read(num_i, x, z) * (n[:, 1] < -0.5), INK)
        return paint
    k.finish("t150", field, look, out)


def zxi5(out):
    k = Iron(blade=78.5, heel=27, toe=55, sole=19.5, top=5.2, loft=31, offset=3.2, camber=1.9)
    s, e, t = k.sheet, k.heel_x, k.tip
    at = Trace(k, (-37, 24.5), (16, 62.5), (41.5, 25), (-30, 0))
    cave = s.outline(rounded(at([(-37, 16), (-30, 12), (28, 28), (35, 39), (30, 52), (17, 57), (8, 53), (-33, 23)]), 1.6))
    plate = s.outline(rounded(at([(-28, 20.5), (-20, 18), (18, 29), (25.5, 42), (18.5, 51), (4, 48.6), (-27, 23)]), 1.2))
    step = s.outline(rounded(at([(-27, 21), (-14, 20.6), (18, 31), (20, 35), (2, 31.6), (-4, 27.4), (-26, 23.4)]), 0.8))

    def back(x, y):
        thick = 14.4 - 0.180 * (y - 8) - 3.8 * ramp(e + 22, e - 8, x)
        into = s.read(cave, x, y)
        thick = thick + (4.8 - 0.02 * (y - 20) - thick) * np.clip(-into / 2.6, 0, 1)
        thick = thick + 1.0 * ramp(0.2, -0.5, s.read(plate, x, y))
        return thick - 0.6 * ramp(0.2, -0.8, s.read(step, x, y))
    field, _ = k.carve(back, round_back=1.3)
    art = lambda: Art((e - 5, 0), (t + 5, 62), 26)
    along = at.turn((20, 47), (0, 42))
    name = art().words("ZXi5", (t - 26, 12.8), 3.5, "Futura.ttc", turn=182, wide=1.35, slant=0.12, index=2)
    brand = art().words("SRIXON", at((11.5, 44.4)), 2.6, "Futura.ttc", turn=along, wide=1.05, slant=0.12, index=2)
    N, B = name.sheet(0.02), brand.sheet(0.02)
    num, num_i = sole_number(k)

    def look(p, n, side):
        paint, d = k.steel(p, n, side, rough=0.25)
        x, y, z = p.T
        rear = n[:, 2] > 0.4
        into, on = s.read(cave, x, y), s.read(plate, x, y)
        shine = np.clip(np.minimum(-into / 0.2, (into + 2.4) / 0.2), 0, 1) * rear
        paint["rough"] += (0.12 - paint["rough"]) * shine
        paint["color"] += (BRIGHT - paint["color"]) * shine[:, None] * 0.8
        b = np.clip(-on / 0.15, 0, 1) * rear
        paint["rough"] += (0.38 - paint["rough"]) * b
        paint["height"] += 0.004 * grain.read(x, y, 0.13) * b
        # the lower step is darker, and a thin black line goes round the whole plate
        skin(paint, fill(s, step, x, y) * rear, (0.36, 0.36, 0.365), rough=0.24, metal=1)
        skin(paint, np.clip(1 - np.abs(on + 0.25) / 0.42, 0, 1) * rear * 1.5, (0.012, 0.012, 0.013), rough=0.4, metal=0)
        k.engrave(paint, name.read(N, x, y) * rear, INK)
        k.engrave(paint, brand.read(B, x, y) * rear, INK, depth=0.06)
        k.engrave(paint, num.read(num_i, x, z) * (n[:, 1] < -0.5), INK)
        return paint
    k.finish("zxi5", field, look, out)


def blueprint_s(out):
    k = Iron(blade=76.5, heel=27, toe=54, sole=18, top=4.8, loft=33, offset=2.0)
    s, e, t = k.sheet, k.heel_x, k.tip
    at = Trace(k, (-35, 25), (21, 58), (41.5, 24), (-27, 0))
    # a raised lip round the top, a long faceted slope up from the muscle, and a flat floor with cut lines
    cave = s.outline(rounded(at([(-36.4, 6.4), (-29, 2.6), (11, 12.6), (34, 31.6), (30, 40), (25, 48.6), (18, 51), (10, 48), (-26, 24), (-33, 15)]), 1.2))
    floor = s.outline(rounded(at([(-31, 14.4), (18.5, 29.4), (30, 39), (25, 48), (18, 50), (10, 47), (-25.4, 23.4)]), 1.0))
    rows = s.outline(rounded(at([(-27, 21), (5, 31), (22, 48.6), (17, 49.4), (10, 46), (-24, 23.6)]), 0.6))

    def back(x, y):
        thick = 13.4 - 0.165 * (y - 8) - 3.5 * ramp(e + 22, e - 8, x)
        thick = thick - 2.6 * ramp(0.2, -2.8, s.read(cave, x, y))
        return thick + (4.2 - 0.01 * (y - 20) - thick) * ramp(1.6, -1.6, s.read(floor, x, y))
    field, _ = k.carve(back, round_back=1.3)
    art = lambda: Art((e - 5, 0), (t + 5, 60), 26)
    model = art().words("BLUEPRINT", at((-15.5, 10.6)), 1.75, "Futura.ttc", turn=at.turn((-10, 13), (-30, 7.6)), wide=1.7, slant=0.12, index=2)
    made = art().words("FORGED", at((12.6, 39.4)), 1.7, "Futura.ttc", turn=at.turn((19, 47), (6, 33)), wide=1.5, slant=0.12)
    N, M = model.sheet(0.02), made.sheet(0.02)
    a, b = np.array(at((-27, 21))), np.array(at((5, 31)))
    run = (b - a) / np.linalg.norm(b - a)
    num, num_i = sole_number(k)

    def look(p, n, side):
        paint, d = k.steel(p, n, side, rough=0.24)
        x, y, z = p.T
        rear = n[:, 2] > 0.4
        flat = np.clip((-s.read(floor, x, y) - 1.4) / 0.3, 0, 1) * rear
        paint["rough"] += (0.40 - paint["rough"]) * flat
        paint["height"] += 0.004 * grain.read(x, y, 0.13) * flat
        slope = np.clip(-s.read(cave, x, y) / 0.3, 0, 1) * np.clip(s.read(floor, x, y) / 0.3, 0, 1) * rear
        paint["rough"] += (0.30 - paint["rough"]) * slope
        paint["color"] *= (1 - 0.10 * slope)[:, None]
        # the cut lines fan along the floor, inside a thin outline
        r, across = s.read(rows, x, y), (y - a[1]) * run[0] - (x - a[0]) * run[1]
        paint["height"] -= 0.05 * np.clip(1 - np.abs(r) / 0.2, 0, 1) * rear
        words = np.hypot(x - at((12.6, 39.4))[0], (y - at((12.6, 39.4))[1])) < 9.5
        paint["height"] -= 0.10 * np.clip(np.abs((across / 1.15) % 1 - 0.5) * 4 - 1.1, 0, 1) * np.clip(-r / 0.2, 0, 1) * rear * ~words
        k.engrave(paint, model.read(N, x, y) * rear, INK, depth=0.06)
        k.engrave(paint, made.read(M, x, y) * rear, (0.16, 0.16, 0.16), depth=0.05)
        k.engrave(paint, num.read(num_i, x, z) * (n[:, 1] < -0.5), INK)
        toe_screw(paint, k, p, n, (17.0, 8.0))
        return paint
    k.finish("blueprint-s", field, look, out)


def g740(out):
    k = Iron(blade=81.5, heel=28.5, toe=58, sole=23.5, top=6.8, loft=28, lie=63, offset=4.8)
    s, e, t = k.sheet, k.heel_x, k.tip
    at = Trace(k, (-39, 23), (24, 58), (45, 24), (-28, 0))
    ring = lambda pts, r: s.outline(rounded(at(pts), r))
    frame = s.outline(curve(at([(-41, 17), (-38, 9), (-28, 5.4), (0, 8.4), (20, 13.4), (31, 23), (35.6, 37), (34, 49), (27, 55), (17, 53.6), (-8, 40), (-34, 24.6)])))
    cave = ring([(-33, 19.5), (-25, 11), (4, 15.6), (13, 19.6), (27, 43), (24, 47.4), (13, 49.6), (6, 47), (-27, 25)], [2, 3, 6, 3, 2, 2, 2, 5, 3])
    low, high = ring([(-31, 18.6), (-24, 12), (2, 16.4), (7, 19), (-13, 30), (-30, 21)], 0.6), ring([(-2, 31.6), (6, 38), (21, 33), (13.6, 26.4)], 0.8)
    eye, strap = ring([(2, 31.4), (7, 35.6), (17.6, 31.8), (13, 28.4)], 0.6), ring([(-19, 30), (-13.6, 35.6), (16, 25.4), (12.6, 18.6), (7.4, 18)], 0.8)

    def back(x, y):
        thick = 16.6 - 0.19 * (y - 8) - 4.6 * ramp(e + 22, e - 8, x)
        thick = thick - 0.9 * ramp(0.3, -1.2, s.read(frame, x, y))
        thick = thick + (5.4 - 0.02 * (y - 20) - thick) * ramp(0.0, -2.2, s.read(cave, x, y))
        thick = thick - 0.5 * ramp(0.1, -0.4, s.read(low, x, y)) - 0.5 * ramp(0.1, -0.4, s.read(high, x, y))
        return thick + 1.5 * ramp(0.2, -0.8, s.read(strap, x, y))
    field, _ = k.carve(back, round_back=2.0)
    art = lambda: Art((e - 5, 0), (t + 5, 66), 26)
    name = art().words("PING", at((14.4, 43.0)), 2.9, "Arial Black.ttf", turn=at.turn((25, 40.6), (8, 44)), wide=1.05)
    small = art().words("PURFLEX", at((-13, 22.4)), 1.3, "Futura.ttc", turn=at.turn((-8, 24.6), (-18, 20)), wide=1.5, slant=0.12)
    N, Q = name.sheet(0.02), small.sheet(0.02)
    num, num_i = sole_number(k)

    def look(p, n, side):
        paint, d = k.steel(p, n, side, rough=0.30)
        x, y, z = p.T
        rear = (n[:, 2] > 0.3) & (z > 2)
        inside = np.clip((-s.read(cave, x, y) - 1.6) / 0.25, 0, 1) * rear
        paint["rough"] += (0.24 - paint["rough"]) * inside
        for g in (low, high):
            cloth(paint, fill(s, g, x, y) * inside, x * 0.95 + y * 0.31, y * 0.95 - x * 0.31)
        # a pale frame round the little window
        skin(paint, np.clip(1 - np.abs(s.read(eye, x, y)) / 0.45, 0, 1) * 1.6 * inside, (0.45, 0.45, 0.45), rough=0.35, metal=0.8)
        skin(paint, fill(s, strap, x, y) * rear * np.clip(-s.read(cave, x, y) / 0.3, 0, 1), (0.026, 0.026, 0.028), rough=0.5, metal=0)
        k.engrave(paint, name.read(N, x, y) * rear, (0.03, 0.03, 0.033), depth=0.08)
        k.engrave(paint, small.read(Q, x, y) * inside, (0.6, 0.6, 0.6), depth=0.0)
        k.engrave(paint, num.read(num_i, x, z) * (n[:, 1] < -0.5), INK)
        toe_screw(paint, k, p, n, (18.5, 9.4), r=3.1)
        return paint
    k.finish("g740", field, look, out)


def pro_s3(out):
    k = Iron(blade=76.6, heel=26.5, toe=53.5, sole=17.2, top=4.6, loft=34, offset=2.9)
    s, e, t = k.sheet, k.heel_x, k.tip
    # one long rounded triangle, with a sloped step along its bottom and a soft lip round it
    cave = s.outline(np.vstack([curve([(t - 8.5, 25.2), (t - 6.0, 30), (t - 5.4, 37), (t - 7.4, 43.6), (t - 12.5, 47.6), (t - 19, 46.4), (e + 38, 36.8), (e + 20, 29.2), (e + 11.4, 25.0)], 220, closed=False), curve([(e + 9.6, 23.0), (e + 11.6, 21.4), (e + 34, 21.8), (t - 24, 23.0), (t - 12, 23.8)], 120, closed=False)]))
    sill = lambda x: 27.6 + 0.045 * (x - e - 20)

    def back(x, y):
        thick = 13.0 - 0.155 * (y - 8) - 3.4 * ramp(e + 22, e - 8, x)
        into = s.read(cave, x, y)
        floor = 5.0 + 2.4 * ramp(sill(x) + 0.8, sill(x) - 3.4, y)
        return thick + (floor - thick) * ramp(0.1, -1.7, into)
    field, _ = k.carve(back, round_back=1.6)
    art = lambda: Art((e - 5, 0), (t + 5, 60), 26)
    name = art().words("Mizuno Pro", (e + 38, 15.2), 3.6, "Brush Script.ttf", turn=182, wide=1.15, outline=0.02)
    N = name.sheet(0.02)
    num, num_i = sole_number(k)

    def look(p, n, side):
        paint, d = k.steel(p, n, side, rough=0.33)
        x, y, z = p.T
        rear = n[:, 2] > 0.4
        into = s.read(cave, x, y)
        floor = np.clip((-into - 1.6) / 0.3, 0, 1) * rear
        paint["rough"] += (0.44 - paint["rough"]) * floor
        paint["height"] += 0.004 * grain.read(x, y, 0.13) * floor
        # the step catches the light, and the lip is a touch brighter
        slope = floor * np.clip(np.minimum((sill(x) + 0.6 - y) / 0.3, (y - sill(x) + 3.2) / 0.3), 0, 1)
        paint["rough"] += (0.16 - paint["rough"]) * slope
        lip = np.clip(1 - np.abs(into - 0.5) / 0.7, 0, 1) * rear
        paint["rough"] += (0.16 - paint["rough"]) * lip
        k.engrave(paint, name.read(N, x, y) * rear, (0.84, 0.84, 0.83), rough=0.4)
        k.engrave(paint, num.read(num_i, x, z) * (n[:, 1] < -0.5), (0.80, 0.80, 0.79))
        return paint
    k.finish("mizuno-s3", field, look, out)


def s259(out):
    k = Iron(blade=75, heel=31, toe=65, sole=22, top=4.0, loft=56, lie=64, offset=0.9, bounce=10, camber=1.6, wedge=True, step=0.36)
    s, e, t = k.sheet, k.heel_x, k.tip
    at = Trace(k, (-37, 33), (8, 81), (38.5, 46), (-26, 0))
    ring = lambda pts, r: s.outline(rounded(at(pts), r))
    # a flat upper blade, a black band across the middle, and a bow shaped plate under it with a long shallow slot
    band = ring([(-39.5, 24), (-38.4, 15.6), (23.4, 65.6), (18, 70.6)], 0.4)
    bow = s.outline(np.vstack([curve(at([(-37.6, 14.4), (-33, 12.0), (-24, 11.8), (-12, 15.4), (0, 22.4), (10, 32), (17.4, 43), (21.8, 54), (22.8, 63.4)]), 200, closed=False)]))
    ends = np.array(at((-23.4, 20.4))), np.array(at((10.6, 48.6)))
    a, b = np.array(at((-39, 19.8))), np.array(at((20.7, 68.1)))
    run = (b - a) / np.linalg.norm(b - a)
    up = np.array([-run[1], run[0]])

    # the long slot is a capsule, so it's just how far a spot is from a line
    def slot(x, y):
        v = ends[1] - ends[0]
        f = np.clip(((x - ends[0][0]) * v[0] + (y - ends[0][1]) * v[1]) / (v @ v), 0, 1)
        return np.hypot(x - ends[0][0] - f * v[0], y - ends[0][1] - f * v[1]) - 2.5

    def back(x, y):
        # how far a spot is above the band's middle line
        h = (x - a[0]) * up[0] + (y - a[1]) * up[1]
        blade = 5.4 - 0.028 * (y - 20)
        thick = 16.0 - 0.27 * (y - 8)
        thick = blade + np.maximum(thick - blade, 0) * ramp(1.0, -3.4, h)
        thick = thick - 1.1 * ramp(0.4, -1.4, s.read(bow, x, y))
        thick = thick - 0.7 * ramp(0.2, -0.8, slot(x, y)) + 0.35 * ramp(0.1, -0.3, s.read(band, x, y))
        return thick - 3.0 * ramp(e + 22, e - 8, x)
    field, _ = k.carve(back, round_front=1.5, round_back=1.9, melt=15.0)
    lean = at.turn((20, 67), (0, 51))
    name = Art((e - 5, 0), (t + 5, 68), 26).words("PING", at((11.6, 60.6)), 3.3, "Arial Black.ttf", turn=lean, wide=1.1)
    under = Art((e, -2), (t, 36), 26).words("56", (t - 12, 10.0), 4.2, "Futura.ttc", turn=180, wide=1.3).words("S", (t - 10.4, 15.8), 2.4, "Futura.ttc", turn=180, wide=1.4, index=2)
    pale = Art((e, -2), (t, 36), 26).words("10", (t - 14.6, 15.8), 2.4, "Futura.ttc", turn=180, wide=1.2)
    N, U, W = (q.sheet(0.02) for q in (name, under, pale))
    stop = float((np.array(at((0, 52))) - a) @ run)

    def look(p, n, side):
        paint, d = k.steel(p, n, side, grooves=17, low=5.6, pitch=3.15, sand=(e + 4, e + 56), rough=0.26)
        x, y, z = p.T
        rear = (n[:, 2] > 0.4) & (z > 2)
        g = fill(s, band, x, y) * (n[:, 2] > 0.05) * (z > 2)
        skin(paint, g, (0.030, 0.030, 0.032), rough=0.42, metal=0.1)
        # ribs on the heel half of the band
        h, l = (x - a[0]) * up[0] + (y - a[1]) * up[1], (x - a[0]) * run[0] + (y - a[1]) * run[1]
        ribs = np.clip(np.abs((h / 0.95) % 1 - 0.5) * 4 - 0.7, 0, 1) * g * (l < stop)
        paint["height"] -= 0.12 * ribs
        paint["color"] *= (1 - 0.6 * ribs)[:, None]
        q = np.clip(-slot(x, y) / 0.2, 0, 1) * rear
        paint["rough"] += (0.36 - paint["rough"]) * q
        k.engrave(paint, name.read(N, x, y) * rear, (0.62, 0.62, 0.61), depth=0.0, rough=0.3, metal=1)
        k.engrave(paint, under.read(U, x, z) * (n[:, 1] < -0.35), INK)
        k.engrave(paint, pale.read(W, x, z) * (n[:, 1] < -0.35), (0.80, 0.80, 0.79))
        return paint
    k.finish("s259", field, look, out)


def pro_t3(out):
    k = Iron(blade=76, heel=30, toe=64, sole=21.5, top=3.8, loft=56, lie=64, offset=0.9, bounce=10, camber=1.6, wedge=True, step=0.36)
    s, e, t = k.sheet, k.heel_x, k.tip
    at = Trace(k, (-36, 28), (10, 71), (38.5, 38), (-26, 1))
    ring = lambda pts, r: s.outline(rounded(at(pts), r))
    # a shallow cavity with a lip, a dark sloped ledge under it, and a bow shaped plate below
    cave = s.outline(np.vstack([curve(at([(-34.6, 18.6), (-31, 27.6), (-24, 40), (-15.6, 51.6), (-7, 60), (1, 62.6), (9, 60), (16, 54), (20.4, 47.4)]), 220, closed=False), at([(20.6, 45.4), (-28.6, 17.4)])]))
    ledge = ring([(-33, 16.4), (-28, 16.6), (27, 45), (20.6, 46.6), (-29.6, 21.4)], 0.6)
    bow = s.outline(np.vstack([curve(at([(-36, 14), (-31, 10), (-22, 8.4), (-10, 10.2), (4, 15.6), (16, 24.4), (25, 35), (29, 43)]), 200, closed=False), at([(28, 45), (-28, 16.4)])]))
    a, b = np.array(at((-30, 19))), np.array(at((20, 45)))
    run = (b - a) / np.linalg.norm(b - a)

    def back(x, y):
        h = (y - a[1]) * run[0] - (x - a[0]) * run[1]
        blade = 6.2 - 0.030 * (y - 20)
        thick = 15.6 - 0.26 * (y - 8)
        thick = blade + np.maximum(thick - blade, 0) * ramp(1.6, -2.6, h)
        thick = thick - 1.4 * ramp(0.2, -1.6, s.read(cave, x, y)) * ramp(-0.6, 1.4, h)
        thick = thick - 0.8 * ramp(0.3, -1.2, s.read(bow, x, y))
        return thick - 3.0 * ramp(e + 22, e - 8, x)
    field, _ = k.carve(back, round_front=1.5, round_back=1.9, melt=15.0)
    name = Art((e - 5, 0), (t + 5, 68), 26).words("Mizuno Pro", at((-4, 22.4)), 3.7, "Brush Script.ttf", turn=at.turn((8, 29), (-16, 16)), wide=1.15, outline=0.02)
    under = Art((e, -2), (t, 36), 26).words("56", (t - 12.5, 10.0), 4.2, "Futura.ttc", turn=180, wide=1.3).words("M", (t - 16, 15.8), 2.5, "Futura.ttc", turn=180, wide=1.4, index=2)
    pale = Art((e, -2), (t, 36), 26).words("10", (t - 10.4, 15.8), 2.5, "Futura.ttc", turn=180, wide=1.3)
    N, U, W = (q.sheet(0.02) for q in (name, under, pale))

    def look(p, n, side):
        paint, d = k.steel(p, n, side, grooves=17, low=5.6, pitch=3.15, sand=(e + 4, e + 56), rough=0.36, color=STEEL * 1.04)
        x, y, z = p.T
        rear = (n[:, 2] > 0.35) & (z > 2)
        inside = np.clip((-s.read(cave, x, y) - 1.4) / 0.3, 0, 1) * rear
        paint["rough"] += (0.46 - paint["rough"]) * inside
        paint["height"] += 0.004 * grain.read(x, y, 0.13) * inside
        g = fill(s, ledge, x, y) * rear
        paint["color"] *= (1 - 0.45 * g)[:, None]
        paint["rough"] += (0.30 - paint["rough"]) * g
        k.engrave(paint, name.read(N, x, y) * rear, (0.86, 0.86, 0.85), rough=0.3)
        k.engrave(paint, under.read(U, x, z) * (n[:, 1] < -0.35), INK)
        k.engrave(paint, pale.read(W, x, z) * (n[:, 1] < -0.35), (0.80, 0.80, 0.79))
        return paint
    k.finish("mizuno-t3", field, look, out)


HEADS = {"t100": t100, "sm11": sm11, "i240": i240, "zxi7": zxi7, "p770": p770, "rtz2": rtz2, "quantum-iron": quantum_iron,
         "p790": p790, "p7cb": p7cb, "blueprint-t": blueprint_t, "mg5": mg5,
         "t150": t150, "zxi5": zxi5, "blueprint-s": blueprint_s, "g740": g740, "mizuno-s3": pro_s3, "s259": s259, "mizuno-t3": pro_t3}

if __name__ == "__main__":
    import sys
    # a folder, then the names to carve. all of them without any
    for name in sys.argv[2:] or HEADS:
        HEADS[name](sys.argv[1])
