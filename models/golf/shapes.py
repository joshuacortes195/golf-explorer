# the mesh toolbox. every club part is made with these helpers
import math

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector
from mathutils.geometry import delaunay_2d_cdt

MM = 0.001


def smoothstep(a, b, x):
    # soft ramp from 0 to 1 between a and b
    s = np.clip((np.asarray(x, float) - a) / (b - a), 0, 1)
    return s * s * (3 - 2 * s)


def spline(points, count):
    # smooth curve through a few control points, resampled so the steps are even
    p = np.asarray(points, float)
    p = np.vstack([2 * p[0] - p[1], p, 2 * p[-1] - p[-2]])
    out = []
    for i in range(1, len(p) - 2):
        a, b, c, d = p[i - 1:i + 3]
        t1 = np.linalg.norm(b - a) ** 0.5
        t2 = t1 + np.linalg.norm(c - b) ** 0.5
        t3 = t2 + np.linalg.norm(d - c) ** 0.5
        for t in np.linspace(t1, t2, 40, endpoint=False):
            q1 = a * (t1 - t) / t1 + b * t / t1
            q2 = b * (t2 - t) / (t2 - t1) + c * (t - t1) / (t2 - t1)
            q3 = c * (t3 - t) / (t3 - t2) + d * (t - t2) / (t3 - t2)
            r1 = q1 * (t2 - t) / t2 + q2 * t / t2
            r2 = q2 * (t3 - t) / (t3 - t1) + q3 * (t - t1) / (t3 - t1)
            out.append(r1 * (t2 - t) / (t2 - t1) + r2 * (t - t1) / (t2 - t1))
    out.append(p[-2])
    return resample(np.array(out), count)


def resample(line, count):
    # evenly spaced points along a line
    s = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(line, axis=0), axis=1))])
    want = np.linspace(0, s[-1], count)
    return np.stack([np.interp(want, s, line[:, k]) for k in range(line.shape[1])], axis=1)


def rounded_poly(corners, radii, steps=6, inset=0.0, between=0):
    # polygon with rounded corners, listed counter clockwise. inset shrinks it evenly
    # between adds that many extra points along each straight side
    c = np.asarray(corners, float)
    n = len(c)
    radii = [radii] * n if np.isscalar(radii) else radii
    edge = np.roll(c, -1, axis=0) - c
    edge /= np.linalg.norm(edge, axis=1)[:, None]
    inward = np.stack([-edge[:, 1], edge[:, 0]], axis=1)
    out = []
    for i in range(n):
        e0, e1, n0, n1 = edge[i - 1], edge[i], inward[i - 1], inward[i]
        turn = math.acos(np.clip(e0 @ e1, -1, 1))
        corner = c[i] + inset * (n0 + n1) / (1 + n0 @ n1)
        r = max(radii[i] - inset, 0.15)
        reach = r * math.tan(turn / 2)
        middle = corner - e0 * reach + n0 * r
        for k in range(steps + 1):
            a = turn * k / steps
            out.append(middle - r * (n0 * math.cos(a) - e0 * math.sin(a)))
    out = np.array(out)
    if between:
        filled = []
        for i in range(n):
            filled.append(out[i * (steps + 1):(i + 1) * (steps + 1)])
            a, b = filled[-1][-1], out[(i + 1) * (steps + 1) % len(out)]
            filled.append([a + (b - a) * k / (between + 1) for k in range(1, between + 1)])
        out = np.vstack(filled)
    return out


def inside(poly, pts):
    # which points sit inside a polygon
    x, y = pts[:, 0], pts[:, 1]
    hit = np.zeros(len(pts), bool)
    for (x0, y0), (x1, y1) in zip(poly, np.roll(poly, -1, axis=0)):
        cross = (y0 > y) != (y1 > y)
        with np.errstate(divide="ignore", invalid="ignore"):
            hit ^= cross & (x < (x1 - x0) * (y - y0) / (y1 - y0) + x0)
    return hit


def gap_to(loop, p):
    # distance from a point to the nearest spot on a closed outline
    a, b = loop, np.roll(loop, -1, axis=0)
    d = b - a
    s = np.clip(((p - a) * d).sum(axis=1) / np.maximum((d * d).sum(axis=1), 1e-12), 0, 1)
    return np.linalg.norm(a + d * s[:, None] - p, axis=1).min()


def fill(outer, holes=(), extra=None, lines=()):
    # fills a flat outline with triangles, leaving the holes open
    pts, edges = [], []
    for loop in [outer, *holes]:
        base = len(pts)
        pts += [tuple(p) for p in loop]
        edges += [(base + i, base + (i + 1) % len(loop)) for i in range(len(loop))]
    for a, b in lines:
        edges.append((len(pts), len(pts) + 1))
        pts += [tuple(a), tuple(b)]
    if extra is not None and len(extra):
        extra = np.asarray(extra)
        keep = inside(np.asarray(outer), extra)
        for h in holes:
            keep &= ~inside(np.asarray(h), extra)
        pts += [tuple(p) for p in extra[keep]]
    v, e, f, _, from_edge, _ = delaunay_2d_cdt([Vector(p) for p in pts], edges, [], 0, 1e-5)
    v = np.array([tuple(p) for p in v])
    f = np.array(f)
    walls = {frozenset(k) for k, src in zip(e, from_edge) if src}
    # group triangles that touch without a wall between them, then keep or drop each group as a whole
    side = {}
    for i, t in enumerate(f):
        for k in range(3):
            side.setdefault(frozenset((t[k], t[(k + 1) % 3])), []).append(i)
    group = np.full(len(f), -1)
    for start in range(len(f)):
        if group[start] >= 0:
            continue
        todo, group[start] = [start], start
        while todo:
            t = f[todo.pop()]
            for k in range(3):
                edge = frozenset((t[k], t[(k + 1) % 3]))
                for other in side[edge] if edge not in walls else ():
                    if group[other] < 0:
                        group[other] = start
                        todo.append(other)
    a, b, c = v[f[:, 0]], v[f[:, 1]], v[f[:, 2]]
    area = np.abs((b[:, 0] - a[:, 0]) * (c[:, 1] - a[:, 1]) - (b[:, 1] - a[:, 1]) * (c[:, 0] - a[:, 0]))
    mid = (a + b + c) / 3
    good = inside(np.asarray(outer), mid)
    for h in holes:
        good &= ~inside(np.asarray(h), mid)
    keep = np.zeros(len(f), bool)
    for g in np.unique(group):
        mine = group == g
        keep[mine] = area[mine].sum() > 0.01 and (area[mine] * good[mine]).sum() > area[mine].sum() / 2
    return v, f[keep]


class Shell:
    # collects patches of surface, then welds them into one clean blender object
    # points are (x toward the target, t toward the toe, z up) in millimetres
    def __init__(self):
        self.v, self.f, self.m, self.fixed, self.flat = [], [], [], {}, []

    def patch(self, pts, faces, mat, normals=None, flat=False):
        base = len(self.v)
        pts = np.asarray(pts, float).reshape(-1, 3)
        self.v += pts.tolist()
        mats = mat if isinstance(mat, (list, np.ndarray)) else [mat] * len(faces)
        for face, name in zip(faces, mats):
            self.f.append([base + int(i) for i in face])
            self.m.append(str(name))
            self.flat.append(flat)
        if normals is not None:
            for p, n in zip(pts, np.asarray(normals, float)):
                self.fixed[self.key(p)] = n

    def grid(self, rows, mat, closed=False, flat=False):
        # skins a list of rows of points. mat can be a function of (row, column)
        rows = np.asarray(rows, float)
        a, b = rows.shape[:2]
        faces, mats = [], []
        for i in range(a - 1):
            for j in range(b if closed else b - 1):
                k = (j + 1) % b
                faces.append((i * b + j, i * b + k, (i + 1) * b + k, (i + 1) * b + j))
                mats.append(mat(i, j) if callable(mat) else mat)
        self.patch(rows.reshape(-1, 3), faces, mats, flat=flat)

    def cap(self, ring, mat):
        # closes a ring with a fan around its middle
        ring = np.asarray(ring)
        n = len(ring)
        self.patch(np.vstack([ring, ring.mean(axis=0)]), [(i, (i + 1) % n, n) for i in range(n)], mat)

    @staticmethod
    def key(p):
        return tuple(int(round(c * 500)) for c in p)

    def build(self, name, mats, collection, uv=None, crease=42):
        # turns the patches into a blender object
        used = list(dict.fromkeys(self.m))
        bm = bmesh.new()
        layer = bm.faces.layers.int.new("flat")
        seen, vmap = {}, []
        for p in self.v:
            k = self.key(p)
            if k not in seen:
                seen[k] = bm.verts.new((p[0], -p[1], p[2]))
            vmap.append(seen[k])
        for face, m, fl in zip(self.f, self.m, self.flat):
            vs = list(dict.fromkeys(vmap[i] for i in face))
            if len(vs) < 3:
                continue
            try:
                bf = bm.faces.new(vs)
            except ValueError:
                continue
            bf.material_index = used.index(m)
            bf[layer] = int(fl)
        # catches the odd pair of matching points that rounded to different sides
        bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=0.003)
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        if bm.calc_volume(signed=True) < 0:
            bmesh.ops.reverse_faces(bm, faces=bm.faces)
        # quads that are badly twisted get split, so the shading matches the real surface
        def twist(f):
            a, b, c, d = (v.co for v in f.verts)
            return (b - a).cross(c - a).angle((c - a).cross(d - a), 0)
        bent = [f for f in bm.faces if len(f.verts) == 4 and twist(f) > 0.25]
        bmesh.ops.triangulate(bm, faces=bent)
        bm.normal_update()

        # smooth shading: average the faces around a corner, but not across a hard crease
        limit = math.cos(math.radians(crease))
        uvl = bm.loops.layers.uv.new("UVMap") if uv else None
        fixed = {self.key(k): Vector((n[0], -n[1], n[2])).normalized()
                 for k, n in ((tuple(c / 500 for c in key), v) for key, v in self.fixed.items())}
        normals = []
        for f in bm.faces:
            corner = []
            for loop in f.loops:
                co = loop.vert.co
                n = f.normal.copy()
                if not f[layer]:
                    given = fixed.get(self.key((co.x, -co.y, co.z)))
                    if given is not None and abs(given.dot(f.normal)) > limit:
                        n = given if given.dot(f.normal) > 0 else -given
                    else:
                        n = Vector()
                        for other in loop.vert.link_loops:
                            of = other.face
                            if not of[layer] and of.normal.dot(f.normal) > limit:
                                n += of.normal * of.calc_area() ** 0.5 * other.calc_angle()
                        n = n.normalized() if n.length > 1e-9 else f.normal.copy()
                corner.append(n)
            if uv:
                for loop, c in zip(f.loops, uv(f, used[f.material_index])):
                    loop[uvl].uv = c
            f.smooth = True
            normals += corner
        mesh = bpy.data.meshes.new(name)
        bm.faces.layers.int.remove(layer)
        for v in bm.verts:
            v.co *= MM
        bm.to_mesh(mesh)
        bm.free()
        for m in used:
            mesh.materials.append(mats[m])
        mesh.normals_split_custom_set([tuple(n) for n in normals])
        obj = bpy.data.objects.new(name, mesh)
        collection.objects.link(obj)
        return obj


def circle(center, radius, a, b, count, start=0.0):
    # ring of points around a centre, a and b are the two directions it lies in
    t = start + np.arange(count) * 2 * np.pi / count
    return np.asarray(center) + radius * (np.cos(t)[:, None] * np.asarray(a) + np.sin(t)[:, None] * np.asarray(b))


def lathe(shell, base, axis, profile, mat, count=24, caps=(True, True)):
    # spins a profile of (distance along the axis, radius) into a round part
    # give a radius of 0 at an end to close it to a point
    axis = np.asarray(axis, float)
    a = np.array([1.0, 0, 0])
    b = np.cross(axis, a)
    rows = [circle(np.asarray(base) + axis * d, r, a, b, count) for d, r in profile]
    shell.grid(rows, (lambda i, j: mat(i)) if callable(mat) else mat, closed=True)
    if caps[0]:
        shell.cap(rows[0], mat(0) if callable(mat) else mat)
    if caps[1]:
        shell.cap(rows[-1], mat(len(rows) - 2) if callable(mat) else mat)
    return rows


def round_corner(a, corner, b, steps):
    # little curve from a to b that bends around the corner point
    s = np.linspace(0, 1, steps + 1)[:, None]
    return (1 - s) ** 2 * a + 2 * s * (1 - s) * corner + s ** 2 * b


def slab(shell, outline, z0, z1, mat, radius=1.0, steps=3, shape=None, top=None, holes=()):
    # flat plate with softly rounded edges. outline goes counter clockwise in (x, t)
    # shape is an optional last tweak that moves the points, handy for loft or a curved sole
    move = shape or (lambda p: p)
    edge = np.roll(outline, -1, axis=0) - np.roll(outline, 1, axis=0)
    edge /= np.linalg.norm(edge, axis=1)[:, None]
    inward = np.stack([-edge[:, 1], edge[:, 0]], axis=1)
    rows = []
    for a in np.linspace(0, np.pi / 2, steps + 1):
        rows.append((radius * (1 - np.sin(a)), z0 + radius * (1 - np.cos(a))))
    for a in np.linspace(np.pi / 2, 0, steps + 1):
        rows.append((radius * (1 - np.sin(a)), z1 - radius * (1 - np.cos(a))))
    rings = [np.column_stack([outline + inward * i, np.full(len(outline), z)]) for i, z in rows]
    shell.grid([move(r) for r in rings], mat, closed=True)
    for ring, m in ((rings[0], mat), (rings[-1], top or mat)):
        v, f = fill(ring[:, :2])
        shell.patch(move(np.column_stack([v, np.full(len(v), ring[0, 2])])), f, m)


def to_club_space(objects, lie, length, foot):
    # clubs get modeled standing on the ground like a golfer would hold them
    # this turns them so the grip end is at zero and the shaft hangs straight down
    up = math.radians(lie)
    foot = Vector((foot[0], -foot[1], foot[2])) * MM
    grip = foot + Vector((0, math.cos(up), math.sin(up))) * length * MM
    m = Matrix.Rotation(math.pi / 2 - up, 4, "X") @ Matrix.Translation(-grip)
    for o in objects:
        o.data.transform(m)
    return m
