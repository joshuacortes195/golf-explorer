# a compact mallet putter: milled face bar, a lower D shaped body behind it, and one white aiming line
import math

import numpy as np

from .shaft import add_shaft, frame
from .shapes import Shell, circle, fill, rounded_poly, slab, spline
from .specs import INCH


def build_putter(spec, mats, coll):
    tilt = math.tan(math.radians(spec["loft"]))
    half = 50.0            # half the face length, heel to toe
    front = 9.0            # where the face sits compared to the shaft line
    tall = 26.0
    parts = []

    def loft_and_sole(p):
        # leans the face back a little and rounds the sole so it doesn't sit dead flat
        p = np.array(p, float)
        p[:, 0] -= np.clip(p[:, 2], 0, None) * tilt * np.clip((p[:, 0] - front + 13) / 13, 0, 1)
        lift = (p[:, 1] / half) ** 2 * 1.6 + np.clip((front - 20 - p[:, 0]) / 60, 0, 1) ** 2 * 2.0
        p[:, 2] += lift * np.clip(1 - p[:, 2] / tall, 0, 1)
        return p

    # face bar, corners listed counter clockwise in (x, t)
    bar = rounded_poly([(front, -half), (front, half), (front - 13, half), (front - 13, -half)], [2.0, 2.0, 5, 5], 5)
    s = Shell()
    slab(s, bar, 0, tall, "dark", 1.2, 4, loft_and_sole)
    parts.append(s.build("face bar", mats, coll))

    # body plate, a wide D that is lower than the face
    arc = [(front - 11 - 66 * math.sin(a), 46.5 * math.copysign(abs(math.cos(a)) ** 0.75, -math.cos(a)))
           for a in np.linspace(0.0, math.pi, 41)]
    # runs from heel round the back to the toe, so flip it to go counter clockwise
    d_shape = np.array(arc)[::-1]
    s = Shell()
    slab(s, d_shape, 0.6, 13.5, "dark", 2.6, 5, loft_and_sole)
    parts.append(s.build("body", mats, coll))

    # raised centre rail with the aiming line on it
    rail = rounded_poly([(front - 12, -11.5), (front - 12, 11.5), (front - 72, 8.0), (front - 72, -8.0)], [2.0, 2.0, 6, 6], 6)
    s = Shell()
    slab(s, rail, 5, tall - 5.0, "dark", 1.6, 4, lambda p: p - np.outer(np.clip((front - 14 - p[:, 0]) / 60, 0, 1) * 4.5 * np.clip((p[:, 2] - 6) / 6, 0, 1), [0, 0, 1]))
    parts.append(s.build("rail", mats, coll))
    line = rounded_poly([(front - 15, -0.9), (front - 15, 0.9), (front - 68, 0.9), (front - 68, -0.9)], 0.6, 3)
    s = Shell()
    slab(s, line, tall - 6.5, tall - 4.85, "white", 0.1, 1, lambda p: p - np.outer(np.clip((front - 14 - p[:, 0]) / 60, 0, 1) * 4.5, [0, 0, 1]))
    parts.append(s.build("aim line", mats, coll))

    # milled insert: fills a shallow frame on the face
    ins = rounded_poly([(-36, 4.2), (36, 4.2), (36, 21.8), (-36, 21.8)], 3.0, 6)
    ins2 = rounded_poly([(-36, 4.2), (36, 4.2), (36, 21.8), (-36, 21.8)], 3.0, 6, 0.3)
    s = Shell()
    at = lambda q, d: np.column_stack([front + d - q[:, 1] * tilt, q])
    s.grid([at(ins, -1.0), at(ins, 0.10), at(ins2, 0.32)], "milled", closed=True)
    v, f = fill(ins2)
    n = np.tile([1, 0, tilt], (len(v), 1)) / math.hypot(1, tilt)
    s.patch(at(v, 0.32), f, "milled", normals=n)
    v, f = fill(ins)
    s.patch(at(v, -1.0), f, "milled", flat=True)
    uv = lambda face, m: [(-l.vert.co.y / 12, l.vert.co.z / 12) for l in face.loops]
    parts.append(s.build("face", mats, coll, uv=uv))

    # two sole weights
    for k, t in enumerate((-33, 33)):
        s = Shell()
        x = front - 33
        z = (t / half) ** 2 * 1.6 + 0.6
        ring = lambda r, d: circle([x, t, z - d], r, [1, 0, 0], [0, 1, 0], 24)
        rows = [ring(7, -3), ring(7, 0.25), ring(6.7, 0.5), ring(2.6, 0.5), ring(2.3, -1.2)]
        s.grid(rows, lambda i, j: "chrome" if i < 3 else "groove", closed=True)
        s.cap(rows[-1], "groove")
        s.cap(rows[0], "groove")
        parts.append(s.build(f"sole weight {k + 1}", mats, coll))

    # single bend shaft: straight down from the hands, then a gentle bend into the head
    foot = np.array([0.0, -4.0, 0.0])
    base, up = frame(spec["lie"], foot)
    r = 0.370 * INCH / 2
    enter = np.array([front - 7.5, -24.0, tall - 3])
    start = 118.0
    path = np.array(spline([enter, enter + [0, -1.2, 16], base + up * 62 + [0.4, 0.4, 0], base + up * 90, base + up * start], 22))
    path[-1] = base + up * start
    tan = np.gradient(path, axis=0)
    tan[-1] = up
    s = Shell()
    rows = []
    for p, d in zip(path, tan):
        d = d / np.linalg.norm(d)
        a = np.array([1.0, 0, 0]) - d * d[0]
        a /= np.linalg.norm(a)
        rows.append(circle(p, r, a, np.cross(d, a), 20))
    s.grid(rows, "chrome", closed=True)
    s.cap(rows[0], "chrome")
    s.cap(rows[-1], "chrome")
    parts.append(s.build("shaft bend", mats, coll))
    # thin collar where the shaft enters the head
    s = Shell()
    c = [circle(enter + [0, 0, z], q, [1, 0, 0], [0, 1, 0], 24) for z, q in ((2.0, 6.4), (3.6, 6.4), (4.2, 5.9), (4.3, 4.4))]
    s.grid(c, "chrome", closed=True)
    s.cap(c[0], "chrome")
    s.cap(c[-1], "chrome")
    parts.append(s.build("collar", mats, coll))

    parts += add_shaft(mats, coll, spec["lie"], foot, spec["length"] * INCH, start, spec["shaft"], r)
    sweet = np.array([front + 0.32 - 13 * tilt, 0.0, 13.0])
    return parts, foot, sweet
