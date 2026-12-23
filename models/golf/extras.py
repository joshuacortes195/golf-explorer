# ball, tee and flag
import math

import bmesh
import numpy as np

from .materials import image, make
from .shapes import Shell, circle, lathe
from .specs import (BALL_RADIUS, DIMPLE_DEPTH, DIMPLE_DIAMETER, DIMPLES, FLAG_HEIGHT, HOLE_DEPTH, HOLE_WIDTH,
                    LINER_DROP, TEE_ABOVE_GROUND, TEE_LENGTH)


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
    # cloth in a light breeze. each row is walked along step by step so the fabric bends without stretching
    long, tall = 510.0, 355.0
    hem = 15.0
    # rows and columns bunch up at the hem so the fold and the stitching have real edges
    ins = [0, 2, hem - 3.0, hem - 1.6, hem]
    us = np.concatenate([[0, 6, 14, 16], np.linspace(28, long - hem - 9, 38), [long - i for i in ins[::-1]]])
    vs = np.concatenate([ins, np.linspace(hem + 14, tall - hem - 14, 15), [tall - i for i in ins[::-1]]])
    u, v = np.meshgrid(us, vs)
    a, b = u / long, v / tall
    wave = (np.sin(a * 8.6 - b * 1.5 + 0.3) * 40 * a ** 0.75 + np.sin(a * 15.5 + b * 2.6) * 8 * a
            + np.sin((a * 0.8 + b) * 11.0) * 5.5 * a * (1.2 - a) + 10 * a * (b - 0.4))
    dy = np.diff(wave, axis=1)
    dx = np.sqrt(np.maximum(np.diff(u, axis=1) ** 2 - dy ** 2, (np.diff(u, axis=1) * 0.35) ** 2))
    x = np.concatenate([np.zeros((len(vs), 1)), np.cumsum(dx, axis=1)], axis=1)
    # weight pulls the loose end down, and the lower corner curls in a little
    sag = 78 * a ** 1.9 + 9 * np.sin(a * 7 + b * 2) * a
    x = x + 9.5 - 34 * a ** 2 * b ** 2
    z = top - 45 - v - sag
    mid = np.dstack([x, wave, z])
    # the hem is folded over, so it's thicker than the rest and rounded at the very edge
    edge_gap = np.minimum(np.minimum(v, tall - v), long - u)
    half = np.where(edge_gap < 1, 0.35, np.where(edge_gap < hem - 1, 1.15, 0.5))
    along, down = np.gradient(mid, axis=1), np.gradient(mid, axis=0)
    n = np.cross(along, down)
    n /= np.linalg.norm(n, axis=2, keepdims=True)
    front, back = mid + n * half[..., None], mid - n * half[..., None]

    def fabric(i, j):
        # which part of the cloth a square belongs to: plain, hem or the stitch line
        g = min(vs[i] + vs[i + 1], 2 * tall - vs[i] - vs[i + 1], 2 * long - us[j] - us[j + 1]) / 2
        return "cloth" if g > hem - 1 else "white" if hem - 3 < g < hem - 1.6 else "hem"

    s = Shell()
    s.grid(front, fabric)
    s.grid(back, fabric)
    rim = lambda g: np.vstack([g[0], g[1:, -1], g[-1, ::-1][1:], g[::-1, 0][1:-1]])
    s.grid([rim(front), rim(back)], "hem", closed=True)
    cloth = s.build("cloth", mats, coll, crease=65)
    # sleeve that slides over the stick
    s = Shell()
    z0, z1 = top - 45 - tall + 1, top - 46
    prof = [(z0, 7.3), (z0 + 0.6, 9.0), (z0 + 12, 9.6), (z0 + 14, 9.2), (z1 - 14, 9.2), (z1 - 12, 9.6), (z1 - 0.6, 9.0), (z1, 7.3)]
    lathe(s, [0, 0, 0], [0, 0, 1.0], prof, "hem", 20)
    return [pole, cloth, s.build("sleeve", mats, coll)]


def build_cup(mats, coll):
    # the hole. zero is the grass, an inch of bare soil shows first and then the white liner
    r = HOLE_WIDTH / 2
    s = Shell()
    # soil ring, a closed band so it looks right from inside and out
    ring = lambda rad, z: circle([0, 0, z], rad, [1, 0, 0], [0, 1, 0], 64)
    s.grid([ring(r, 0), ring(r, -LINER_DROP - 1), ring(r + 4, -LINER_DROP - 1), ring(r + 4, -1.5), ring(r, 0)], "soil", closed=True)
    soil = s.build("soil", mats, coll, crease=40)
    # liner: rounded lip, straight wall, floor with a raised collar that holds the stick
    s = Shell()
    lip, floor, wall = -LINER_DROP, -HOLE_DEPTH, 2.4
    out = r - 0.2
    prof = [(out, lip - 1.2), (out - 0.4, lip - 0.35), (out - 1.2, lip), (out - wall + 0.4, lip - 0.35), (out - wall, lip - 1.2),
            (out - wall - 0.5, floor + 4), (out - wall - 1.8, floor + 1.2), (out - wall - 4.5, floor),
            (22, floor), (17, floor + 1), (13.5, floor + 7), (12.6, floor + 8), (11, floor + 8), (10.2, floor + 7.2), (10.0, floor),
            (0.01, floor), (0.01, floor - 3), (out - 2, floor - 3), (out, floor - 1), (out, lip - 1.2)]
    s.grid([ring(a, z) for a, z in prof], "liner", closed=True)
    return [soil, s.build("liner", mats, coll, crease=50)]
