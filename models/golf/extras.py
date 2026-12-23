# ball, tee and flag
import math

import bmesh
import numpy as np

from .materials import image, make
from .shapes import Shell, circle, lathe
from .specs import (BALL_RADIUS, DIMPLE_DEPTH, DIMPLE_DIAMETER, DIMPLES, FLAG_HEIGHT, HOLE_DEPTH,
                    TEE_ABOVE_GROUND, TEE_LENGTH)


def dimple_centers():
    # spreads points over a ball using a 20 sided dice as the starting shape, the way real balls are laid out
    h, k = DIMPLES
    g = (1 + 5 ** 0.5) / 2
    ico = np.array([(-1, g, 0), (1, g, 0), (-1, -g, 0), (1, -g, 0), (0, -1, g), (0, 1, g), (0, -1, -g), (0, 1, -g),
                    (g, 0, -1), (g, 0, 1), (-g, 0, -1), (-g, 0, 1)]) / math.hypot(1, g)
    tris = [(0, 11, 5), (0, 5, 1), (0, 1, 7), (0, 7, 10), (0, 10, 11), (1, 5, 9), (5, 11, 4), (11, 10, 2), (10, 7, 6),
            (7, 1, 8), (3, 9, 4), (3, 4, 2), (3, 2, 6), (3, 6, 8), (3, 8, 9), (4, 9, 5), (2, 4, 11), (6, 2, 10), (8, 6, 7), (9, 8, 1)]
    # lay a triangle grid over each side and keep the grid points that land inside it
    T = h * h + h * k + k * k
    u, w = np.array([1.0, 0]), np.array([0.5, 3 ** 0.5 / 2])
    A, B = np.zeros(2), h * u + k * w
    C = np.array([[0.5, -3 ** 0.5 / 2], [3 ** 0.5 / 2, 0.5]]) @ B
    M = np.linalg.inv(np.column_stack([B - A, C - A]))
    seen = {}
    for i in range(-12, 13):
        for j in range(-12, 13):
            b, c = M @ (i * u + j * w)
            a = 1 - b - c
            if min(a, b, c) < -1e-6:
                continue
            for t in tris:
                p = a * ico[t[0]] + b * ico[t[1]] + c * ico[t[2]]
                p /= np.linalg.norm(p)
                seen.setdefault(tuple(np.round(p, 4) + 0.0), p)
    pts = np.array(list(seen.values()))
    assert len(pts) == 10 * T + 2, len(pts)
    # let the points push each other apart a little so the gaps even out
    for _ in range(120):
        d = pts[:, None] - pts[None]
        q = np.linalg.norm(d, axis=2) + np.eye(len(pts))
        pts = pts + (d / q[..., None] ** 7).sum(axis=1) * 2e-7
        pts /= np.linalg.norm(pts, axis=1)[:, None]
    d = np.linalg.norm(pts[:, None] - pts[None], axis=2) + 9 * np.eye(len(pts))
    # neighbours must not touch or the land between them has nowhere to go
    assert d.min() * BALL_RADIUS > DIMPLE_DIAMETER, d.min() * BALL_RADIUS
    return pts


def dimple_depth(dist):
    # how deep the surface is at some distance from a dimple's middle: a shallow bowl with a soft rim
    r = DIMPLE_DIAMETER / 2
    f = np.clip(dist / r, 0, 1)
    # the last bit eases out so the rim catches light instead of looking cut
    return np.where(f < 0.92, DIMPLE_DEPTH * (1 - 0.92 * f ** 2), DIMPLE_DEPTH * 0.2213 * ((1 - f) / 0.08) ** 1.6)


def build_ball_high(mats, coll):
    # every dimple is real geometry here. used for close ups
    s = Shell()
    centers = dimple_centers()
    r = DIMPLE_DIAMETER / 2
    n = 14
    rims = []
    for c in centers:
        a = np.cross(c, [0.3, 0.5, 0.81])
        a /= np.linalg.norm(a)
        b = np.cross(c, a)
        rows = []
        for f in (1.0, 0.92, 0.62):
            ang = f * r / BALL_RADIUS
            ring = circle(c * math.cos(ang), math.sin(ang), a, b, n)
            rows.append(ring * (BALL_RADIUS - dimple_depth(np.array(f * r))))
        s.grid(rows, "ball", closed=True)
        inner = rows[-1][::2]
        mid = c * (BALL_RADIUS - DIMPLE_DEPTH)
        s.patch(np.vstack([rows[-1], mid[None]]), [(i, (i + 1) % n, n) for i in range(n)], "ball")
        rims.append(rows[0])
    # the land between the dimples: wrap a skin around all the rims, then drop the lids
    bm = bmesh.new()
    owner = {}
    for i, rim in enumerate(rims):
        for p in rim:
            v = bm.verts.new(p)
            owner[v] = i
    bmesh.ops.convex_hull(bm, input=bm.verts)
    bm.verts.index_update()
    pts = np.array([v.co[:] for v in bm.verts])
    faces = [[v.index for v in f.verts] for f in bm.faces if len({owner[v] for v in f.verts}) > 1]
    bm.free()
    s.patch(pts, faces, "ball")
    return [s.build("ball", mats, coll, crease=80)]


def build_ball_light(mats, coll):
    # plain smooth ball, the dimples are drawn in a normal map
    w, h = 1024, 512
    lon = (np.arange(w) + 0.5) / w * 2 * np.pi
    lat = (np.arange(h) + 0.5) / h * np.pi - np.pi / 2
    centers = dimple_centers()

    def height(lon, lat):
        d = np.stack([np.cos(lat) * np.cos(lon), np.cos(lat) * np.sin(lon), np.sin(lat)], axis=-1)
        near = np.full(d.shape[:-1], -1.0)
        for c in centers:
            near = np.maximum(near, d @ c)
        return -dimple_depth(np.arccos(np.clip(near, -1, 1)) * BALL_RADIUS)

    lon, lat = np.meshgrid(lon, lat)
    e = 0.004
    dlat = (height(lon, lat + e) - height(lon, lat - e)) / (2 * e * BALL_RADIUS)
    step = e / np.maximum(np.cos(lat), 0.02)
    dlon = (height(lon + step, lat) - height(lon - step, lat)) / (2 * e * BALL_RADIUS)
    n = np.dstack([-dlon, -dlat, np.ones_like(dlat)])
    n = n / np.linalg.norm(n, axis=2, keepdims=True) * 0.5 + 0.5
    mats = dict(mats)
    mats["ball map"] = make("ball paint mapped", (0.88, 0.88, 0.87), 0, 0.28, coat=0.6, normal=image("dimples", n, True))
    s = Shell()
    seg, rows = 48, []
    for a in np.linspace(-np.pi / 2, np.pi / 2, 25)[1:-1]:
        rows.append(circle([0, 0, BALL_RADIUS * math.sin(a)], BALL_RADIUS * math.cos(a), [1, 0, 0], [0, -1, 0], seg))
    s.grid(rows, "ball map", closed=True)
    for ring, z in ((rows[0], -BALL_RADIUS), (rows[-1], BALL_RADIUS)):
        s.patch(np.vstack([ring, [[0, 0, z]]]), [(i, (i + 1) % seg, seg) for i in range(seg)], "ball map")

    def globe(face, mat):
        # longitude and latitude, like a world map
        mid = face.calc_center_median()
        m = math.atan2(mid.y, mid.x) % (2 * math.pi)
        out = []
        for l in face.loops:
            p = l.vert.co
            pole = math.hypot(p.x, p.y) < 1e-6
            a = m if pole else math.atan2(p.y, p.x)
            a += round((m - a) / (2 * math.pi)) * 2 * math.pi
            out.append((a / (2 * math.pi), math.asin(max(-1, min(1, p.z / BALL_RADIUS))) / math.pi + 0.5))
        return out

    return [s.build("ball", mats, coll, uv=globe, crease=80)]


def build_tee(mats, coll):
    # wooden tee. zero is ground level so the point sits below it
    s = Shell()
    top = TEE_ABOVE_GROUND
    tip = top - TEE_LENGTH
    prof = [(tip, 0.25), (tip + 2, 0.8), (tip + 7, 1.8), (tip + 12, 2.25), (top - 16, 2.45), (top - 11, 2.8), (top - 7, 3.7),
            (top - 4, 5.0), (top - 1.8, 6.0), (top - 0.8, 6.2), (top - 0.2, 6.05), (top, 5.7), (top - 0.3, 5.2), (top - 1.0, 3.6), (top - 1.5, 1.6)]
    # painted band so it's easy to spot in the grass
    lathe(s, [0, 0, 0], [0, 0, 1.0], prof, lambda i: "white" if i >= 5 else "wood", 28)
    return [s.build("tee", mats, coll)]


def build_flag(mats, coll):
    # zero is the green, the stick carries on down to the bottom of the hole
    s = Shell()
    top = FLAG_HEIGHT - HOLE_DEPTH
    prof = [(-HOLE_DEPTH, 8.5), (-HOLE_DEPTH + 1, 9.2), (90, 9.2), (92, 7.2), (top - 30, 6.0), (top - 28, 6.0), (top - 27, 8.0),
            (top - 20, 10.2), (top - 11, 11.5), (top - 3, 8.8), (top, 3.0)]
    lathe(s, [0, 0, 0], [0, 0, 1.0], prof, lambda i: "white" if i < 5 else "gloss", 20)
    pole = s.build("pole", mats, coll)
    # cloth with a breeze in it. it's thin but has two sides
    s = Shell()
    long, tall, thick = 500.0, 350.0, 1.2
    cols, lines = 31, 9
    u, v = np.meshgrid(np.linspace(0, 1, cols), np.linspace(0, 1, lines))
    x = 6.0 + u * long * (1 - 0.09 * u)
    z = top - 45 - v * tall - u ** 1.6 * 62 + np.sin(u * 9 + v * 1.5) * 13 * u
    y = np.sin(u * 9.5 - v * 1.6) * 46 * u ** 0.8 + np.sin(u * 15 + v * 2.4) * 7 * u
    front = np.dstack([x, y + thick / 2, z])
    back = np.dstack([x, y - thick / 2, z])
    s.grid(front, "cloth")
    s.grid(back, "cloth")
    edge = lambda g: np.vstack([g[0], g[1:, -1], g[-1, ::-1][1:], g[::-1, 0][1:-1]])
    s.grid([edge(front), edge(back)], "cloth", closed=True)
    return [pole, s.build("cloth", mats, coll, crease=60)]
