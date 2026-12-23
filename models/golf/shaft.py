# the parts every club shares: hosel top, ferrule, shaft and grip
import math

import numpy as np

from .shapes import Shell, lathe
from .specs import GRIP_LENGTH, INCH


def frame(lie, foot):
    # the line the shaft follows, from the spot on the ground up to the hands
    a = math.radians(lie)
    return np.asarray(foot, float), np.array([0, -math.cos(a), math.sin(a)])


def shaft_radius(d, length, tip, start, steel):
    # shafts are thin at the head and thick at the hands. steel ones widen in little steps
    butt = 0.600 * INCH / 2
    end = length - GRIP_LENGTH * 0.55
    f = np.clip((d - start) / (end - start), 0, 1)
    return tip + (butt - tip) * f


def add_shaft(mats, coll, lie, foot, length, start, kind, tip, band=True):
    foot, up = frame(lie, foot)
    grip_from = length - GRIP_LENGTH
    s = Shell()
    if kind == "steel":
        # stepped steel: flat section, tiny step, flat section
        marks = [start, start + 130] + list(np.arange(start + 170, grip_from - 60, 41.0)) + [grip_from + 6]
        prof = []
        for a, b in zip(marks[:-1], marks[1:]):
            r = shaft_radius((a + b) / 2, length, tip, start + 130, True) if a > start else tip
            prof += [(a + 0.7, r), (b - 0.7, r)]
        prof[0] = (start, prof[0][1])
        lathe(s, foot, up, prof, "chrome", 20)
    else:
        # painted graphite: one smooth taper with a colour band near the grip
        marks = np.concatenate([np.linspace(start, grip_from - 172, 7), [grip_from - 170, grip_from - 160, grip_from - 158,
                                grip_from - 40, grip_from - 38, grip_from - 34, grip_from - 32, grip_from + 6]])
        prof = [(d, shaft_radius(d, length, tip, start, False)) for d in marks]
        lathe(s, foot, up, prof, lambda i: {7: "white", 9: "accent", 11: "white"}.get(i, "graphite"), 22)
    parts = [s.build("shaft", mats, coll)]

    # grip: fat at the top, slim at the bottom, with a rounded cap
    g = Shell()
    L = GRIP_LENGTH
    prof = [(0, 7.9), (0.6, 8.5), (2, 8.9), (9, 9.0), (10, 8.7), (11, 9.05)]
    body = [(11 + (L - 24) * f, 9.05 + (12.2 - 9.05) * f ** 1.15) for f in np.linspace(0, 1, 11)[1:]]
    cap = [(L - 11.8, 11.9), (L - 10.6, 11.9), (L - 9.8, 12.5), (L - 4.2, 13.1), (L - 2.0, 12.7), (L - 0.6, 11.4), (L, 9.3)]
    prof = [(grip_from + d, r) for d, r in prof + body + cap]
    skin = lambda i: "grip" if 5 <= i < 5 + len(body) else "rubber"
    lathe(g, foot, up, prof, skin, 28, (True, True))

    def wrap(face, mat):
        # wraps the texture around the grip, taking care at the seam
        out, first = [], None
        for loop in face.loops:
            p = np.array([loop.vert.co.x, -loop.vert.co.y, loop.vert.co.z]) - foot
            d = p @ up
            q = p - up * d
            a = math.atan2(q @ np.cross(up, [1, 0, 0]), q[0]) / (2 * math.pi)
            if first is None:
                first = a
            a += round(first - a)
            out.append((a * 6, d / 12.5))
        return out

    parts.append(g.build("grip", mats, coll, uv=wrap))
    return parts


def add_ferrule(mats, coll, lie, foot, start, hosel, tip, long=22):
    # the black collar where the shaft goes into the head, with one thin bright ring
    foot, up = frame(lie, foot)
    s = Shell()
    prof = [(start - 0.6, hosel - 1.3), (start + 0.15, hosel - 1.1), (start + 0.5, hosel - 0.35), (start + 3.0, hosel - 0.35),
            (start + 4.4, hosel - 0.42), (start + long * 0.7, tip + (hosel - tip) * 0.35),
            (start + long, tip + 0.35), (start + long + 0.4, tip - 0.3)]
    lathe(s, foot, up, prof, lambda i: "chrome" if i == 3 else "gloss", 32)
    return s.build("ferrule", mats, coll)
